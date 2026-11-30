import { beforeEach, describe, expect, it, vi } from 'vitest';

// test/unit/automix/nativeSeparation.test.ts
// 推理门面的契约：同一份音频只跑一次、失败不留表、换音频各算一次、上限内留最近用过的两条、
// 取消按类透传。
//
// 这几个行为直接决定「全效果一起打开时同一首歌解码/频谱被算几遍」——门面退化成直通，
// 负载就回到每个消费者各跑一遍的旧状态，而界面上看不出任何差别。

const calls = { mix: 0, envelopes: 0, drumStem: 0, cancel: 0 };
const cancels: string[] = [];
const answers: { mix: (string | null)[]; envelopes: (string | null)[] } = { mix: [], envelopes: [] };

const drumBands = (seconds = 240) => ({
    bands: [new Float32Array(10), new Float32Array(10), new Float32Array(10)] as [Float32Array, Float32Array, Float32Array],
    frames: 10,
    fps: 50,
    seconds,
});

const musicEnvelopes = (seconds = 240) => ({
    fps: 20,
    bass: new Float32Array(10),
    vocals: new Float32Array(10),
    other: new Float32Array(10),
    energy: new Float32Array(10),
    frames: 10,
    seconds,
    fromSec: 0,
    untilSec: seconds,
});

vi.mock('@/services/automix/nativeModels', () => ({
    isNativeModelsAvailable: () => true,
    analyzeDrumBandsNativeFromUrl: vi.fn(async (_url: string) => {
        calls.mix += 1;
        const next = answers.mix.shift();
        if (next === null) return null;
        return next ? drumBands(Number(next)) : drumBands();
    }),
    analyzeMusicEnvelopesNativeFromUrl: vi.fn(async (_url: string) => {
        calls.envelopes += 1;
        const next = answers.envelopes.shift();
        if (next === null) return null;
        return next ? musicEnvelopes(Number(next)) : musicEnvelopes();
    }),
    separateDrumBandsNativeFromUrl: vi.fn(async (
        _url: string,
        _onBlock: (block: unknown) => void,
        _options: unknown,
    ) => {
        calls.drumStem += 1;
        return { seconds: 11, cancelled: false, done: false };
    }),
    cancelNativeSeparation: vi.fn(async (scope = 'all') => {
        calls.cancel += 1;
        cancels.push(scope);
    }),
}));

const {
    cancelSeparation,
    requestDrumStemBands,
    requestMixDrumBands,
    requestMusicEnvelopes,
    resetSeparationCache,
    separationAvailable,
} = await import('@/services/automix/nativeSeparation');

describe('推理门面', () => {
    beforeEach(() => {
        calls.mix = 0;
        calls.envelopes = 0;
        calls.cancel = 0;
        cancels.length = 0;
        answers.mix = [];
        answers.envelopes = [];
        resetSeparationCache();
    });

    it('可用性只由门面回答', () => {
        expect(separationAvailable()).toBe(true);
    });

    it('同一地址的并发请求只跑一次，后来的拿到同一份结果', async () => {
        const [first, second] = await Promise.all([
            requestMixDrumBands('/media/a.mp3'),
            requestMixDrumBands('/media/a.mp3'),
        ]);
        expect(calls.mix).toBe(1);
        expect(first).toBe(second);
    });

    it('算完之后同地址直接命中，不再问原生', async () => {
        const first = await requestMixDrumBands('/media/a.mp3');
        const again = await requestMixDrumBands('/media/a.mp3');
        expect(calls.mix).toBe(1);
        expect(again).toBe(first);
    });

    it('换地址各算一次', async () => {
        await requestMixDrumBands('/media/a.mp3');
        await requestMixDrumBands('/media/b.mp3');
        expect(calls.mix).toBe(2);
    });

    it('同一份音频换了签名/时效参数，仍然命中同一次结果', async () => {
        // 直链每次重新解析都换 `expires` / `sign`，路径与音质档位不变 —— 这是同一个音频。
        await requestMixDrumBands('https://cdn.example/song/42.m4s?level=2&expires=100&sign=aaa');
        await requestMixDrumBands('https://cdn.example/song/42.m4s?level=2&expires=999&sign=bbb');
        expect(calls.mix).toBe(1);
    });

    it('音质档位变了就是另一份音频，要重算', async () => {
        await requestMixDrumBands('https://cdn.example/song/42.m4s?level=2&sign=aaa');
        await requestMixDrumBands('https://cdn.example/song/42.m4s?level=3&sign=aaa');
        expect(calls.mix).toBe(2);
    });

    it('失败不留在表里：下一次还要再试', async () => {
        answers.mix = [null, '180'];
        expect(await requestMixDrumBands('/media/broken.mp3')).toBeNull();
        expect(await requestMixDrumBands('/media/broken.mp3')).not.toBeNull();
        expect(calls.mix).toBe(2);
    });

    it('空地址不问原生', async () => {
        expect(await requestMixDrumBands('')).toBeNull();
        expect(await requestMusicEnvelopes('')).toBeNull();
        expect(calls.mix + calls.envelopes).toBe(0);
    });

    it('只留最近用过的两条，淘汰最久没用的那条', async () => {
        await requestMixDrumBands('/media/1.mp3');
        await requestMixDrumBands('/media/2.mp3');
        await requestMixDrumBands('/media/3.mp3');
        expect(calls.mix).toBe(3);
        // 三条都算过；现在只有 2、3 还在表里，1 要重算。
        await requestMixDrumBands('/media/1.mp3');
        expect(calls.mix).toBe(4);
        await requestMixDrumBands('/media/3.mp3');
        expect(calls.mix).toBe(4);
    });

    it('整曲包络同样单飞并命中', async () => {
        const [first, second] = await Promise.all([
            requestMusicEnvelopes('/media/c.mp3'),
            requestMusicEnvelopes('/media/c.mp3'),
        ]);
        expect(calls.envelopes).toBe(1);
        expect(second).toBe(first);
    });

    it('鼓轨分块是流式的，不经过缓存（复用由 stemRun 的听众模型负责）', async () => {
        const blocks: unknown[] = [];
        const outcome = await requestDrumStemBands('/media/e.mp3', (block) => blocks.push(block), { chunkSeconds: 11 });
        expect(outcome).toEqual({ seconds: 11, cancelled: false, done: false });
        expect(calls.drumStem).toBe(1);
        expect(blocks).toEqual([]);
    });

    it('取消按类透传：说停哪一类就只传哪一类', async () => {
        await cancelSeparation();
        await cancelSeparation('stems');
        await cancelSeparation('analyses');
        expect(cancels).toEqual(['all', 'stems', 'analyses']);
    });

    it('清分析缓存后，同一份音频要重算', async () => {
        await requestMixDrumBands('/media/f.mp3');
        resetSeparationCache();
        await requestMixDrumBands('/media/f.mp3');
        expect(calls.mix).toBe(2);
    });
});
