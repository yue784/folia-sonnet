// src/services/automix/nativeSeparation.ts
//
// 推理的门面：谁要模型跑一遍，都从这里进。
//
// 以前四个消费者各自 `import { analyzeXxxNativeFromUrl } from './nativeModels'`，
// 各自判断「平台对不对」「权重装好了没」「失败了要不要重试」。问题不在于重复了几行，
// 而在于**同一份音频会被不同的消费者各算一遍**：混音鼓点要一次 mel，整曲包络要一次
// 十路带通，两者都只需要一个地址，却谁也看不见对方算过。全效果一起打开时，同一首歌
// 的整曲解码与频谱分析就跑了两遍，而它们的结果本来可以共用。
//
// 所以这层门面只做四件事：
//   1) 可用性：调用方不再自己读 `isNativeModelsAvailable`，只问 `separationAvailable()`；
//   2) 复用：整曲级的两条廉价分析（混音鼓点频带、整曲包络）按地址单飞，同一次结果
//      给所有消费者；已经算完的留在内存里，切样式、拖动进度不必重算；
//   3) 取消：一个 `cancelSeparation()` 贯通在跑的任务，不需要调用方记得原生那个方法名；
//   4) 口径：一律返回 `null` 表示「这条路走不通，请回退」，不抛错。
//
// **不在这里做的事**：鼓轨分块分离的「一次分离、多个听众」仍在 `analysis/stemRun.ts`。
// 那套逻辑要处理块广播、新听众补历史、让路与续跑，和「同地址只跑一次」不是一个问题；
// 门面只把它的下层调用收进来，不复制它的状态机。

import {
    analyzeDrumBandsNativeFromUrl,
    analyzeMusicEnvelopesNativeFromUrl,
    cancelNativeSeparation,
    isNativeModelsAvailable,
    separateDrumBandsNativeFromUrl,
    separateStemsNativeFromUrl,
    type NativeDrumBands,
    type NativeDrumStemBlock,
    type NativeMusicEnvelopes,
    type NativeStemOptions,
    type NativeStems,
} from './nativeModels';

export type {
    NativeDrumBands,
    NativeDrumStemBlock,
    NativeMusicEnvelopes,
    NativeStemEnvelopes,
    NativeStemOptions,
    NativeStems,
} from './nativeModels';

/** 鼓轨分块分离的可选参数（与原生适配层同一份形状，不另定义一套）。 */
export type DrumStemRunOptions = NonNullable<Parameters<typeof separateDrumBandsNativeFromUrl>[2]>;

/** 这两条分析一次只给一首歌留结果：切歌后就该重算，留多了只是占内存。 */
const SLOT_LIMIT = 2;

interface Slot<T> {
    promise: Promise<T | null>;
    /** 已经拿到结果。**没落定的不能淘汰**，否则「同地址只跑一次」就断了。 */
    settled: boolean;
}

const mixBands = new Map<string, Slot<NativeDrumBands>>();
const envelopes = new Map<string, Slot<NativeMusicEnvelopes>>();

/**
 * 超上限时淘汰最久没用的那条。
 *
 * 只淘汰已落定的：在跑的那条被人等着，删掉会让后来者再发一次，等于把负载翻倍。
 * 全部都在跑时不淘汰，下一次调用再说 —— 上限是内存保护，不是硬性不变量。
 */
const trim = <T>(slots: Map<string, Slot<T>>, keep: string): void => {
    for (const key of [...slots.keys()]) {
        if (slots.size <= SLOT_LIMIT) return;
        if (key === keep) continue;
        if (!slots.get(key)?.settled) continue;
        slots.delete(key);
    }
};

/**
 * 同一个地址只跑一次。
 *
 * `Map` 的迭代顺序就是「最久没用在前」，命中时删了再放回去，等于把它挪到队尾。
 */
const once = <T>(
    slots: Map<string, Slot<T>>,
    key: string,
    run: () => Promise<T | null>,
): Promise<T | null> => {
    const hit = slots.get(key);
    if (hit) {
        slots.delete(key);
        slots.set(key, hit);
        return hit.promise;
    }
    const slot: Slot<T> = { promise: Promise.resolve(null), settled: false };
    slot.promise = run().then((value) => {
        /*
         * 失败不留表。
         *
         * `null` 有两种来源：「这段地址暂时解不开」和「这个版本的插件没有这个方法」。
         * 留下来会把一次偶发失败（地址还没就绪、解码器忙）变成永久失败，用户得切歌才
         * 等得到重试；而每次都重试的代价只是一次失败调用，比卡住好。
         */
        if (value === null) {
            if (slots.get(key) === slot) slots.delete(key);
            return null;
        }
        slot.settled = true;
        trim(slots, key);
        return value;
    });
    slots.set(key, slot);
    trim(slots, key);
    return slot.promise;
};

/** 原生推理这条路现在能不能走（安卓、插件在、权重在）。桌面与网页恒为 false。 */
export const separationAvailable = (): boolean => isNativeModelsAvailable();

/**
 * 整曲分离成四轨（原生自己拉流解码）。
 *
 * `options.stems` 只给鼓点时数据量降到四分之一，别的地方要人声/伴奏再要全轨。
 */
/** 演进中的任务分两类：分轨（慢、分块）与整曲分析（快、一次出结果）。 */
export type SeparationScope = 'stems' | 'analyses' | 'all';

/*
 * 正在跑的任务数，按类分开数。
 *
 * 原生那边的 `cancelAutomix` 是**全局**的：它停的是当前占着那台单线程队列的东西，
 * 不问你叫什么、属于谁。于是出现过一个真问题：整曲包络的看门狗超时叫停时，
 * 如果那一刻队列里跑的是**混音鼓点**的分析，被掐掉的是鼓点那一条 —— 鼓面从此不动，
 * 日志里只有包络自己的「no block for 120s」。分类计数之后，叫停只在自己这一类
 * 确实在跑时才下发，别的消费者的任务不会被顺手带走。
 */
let activeStemRuns = 0;
let activeAnalyses = 0;

const tracked = <T>(scope: 'stems' | 'analyses', run: Promise<T>): Promise<T> => {
    if (scope === 'stems') activeStemRuns += 1;
    else activeAnalyses += 1;
    const done = (): void => {
        if (scope === 'stems') activeStemRuns -= 1;
        else activeAnalyses -= 1;
    };
    return run.then(
        (value) => {
            done();
            return value;
        },
        (error: unknown) => {
            done();
            throw error;
        },
    );
};

/**
 * 整曲分离成四轨（原生自己拉流解码）。
 *
 * `options.stems` 只给鼓点时数据量降到四分之一，别的地方要人声/伴奏再要全轨。
 */
export const requestStems = (
    url: string,
    options: NativeStemOptions = {},
): Promise<NativeStems | null> => tracked('stems', separateStemsNativeFromUrl(url, options));

/**
 * 从**分离出的鼓轨**上分块取鼓点频带，一块一回调，由调用方驱动循环与取消。
 *
 * 这条不缓存也不单飞：它的产物是流式的一串块，复用语义由 `stemRun` 的听众模型负责。
 */
export const requestDrumStemBands = (
    url: string,
    onBlock: (block: NativeDrumStemBlock) => void,
    options: DrumStemRunOptions = {},
): ReturnType<typeof separateDrumBandsNativeFromUrl> => (
    tracked('stems', separateDrumBandsNativeFromUrl(url, onBlock, options))
);

/**
 * **混音**上直接取鼓点频带（不跑分离模型，一两秒出整曲）。
 *
 * 这是最容易被重复请求的一条：仿真鼓面、墨闪、智能动感的节奏类画面都会要它。
 * 同一地址合并成一次，算完留在内存里等下一个消费者。
 */
export const requestMixDrumBands = (url: string): Promise<NativeDrumBands | null> => (
    url
        ? once(mixBands, url, () => tracked('analyses', analyzeDrumBandsNativeFromUrl(url)))
        : Promise.resolve(null)
);

/**
 * 整曲快速包络（十路带通，不跑分离模型）。
 *
 * 和混音鼓点同样的道理：低音、人声、和声、亮度这几维的画法各自会来要一次。
 */
export const requestMusicEnvelopes = (url: string): Promise<NativeMusicEnvelopes | null> => (
    url
        ? once(envelopes, url, () => tracked('analyses', analyzeMusicEnvelopesNativeFromUrl(url)))
        : Promise.resolve(null)
);

/**
 * 让正在跑的推理在下一个窗口边界停下。
 *
 * 原生那边只有一个全局的取消，所以这里按「你自己这一类有没有在跑」来决定要不要下发：
 * 一个只关心包络的看门狗不该把别人正在跑的混音鼓点分析掐掉（见上面计数器的说明）。
 */
export const cancelSeparation = async (scope: SeparationScope = 'all'): Promise<void> => {
    if (scope === 'stems' && activeStemRuns === 0) return;
    if (scope === 'analyses' && activeAnalyses === 0) return;
    await cancelNativeSeparation();
};

/**
 * 忘掉某个地址的分析结果。
 *
 * 用在「这一版结果已知不可信」的场合：例如音频地址换了内容（同名不同歌）、
 * 或用户手动要求重算。
 */
export const forgetSeparation = (url: string): void => {
    mixBands.delete(url);
    envelopes.delete(url);
};

/** 清空全部门的缓存。切歌时不必调用：缓存按地址存，换歌自然换键。 */
export const resetSeparationCache = (): void => {
    mixBands.clear();
    envelopes.clear();
};