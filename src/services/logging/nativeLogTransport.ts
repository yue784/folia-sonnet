import { Capacitor } from '@capacitor/core';
import { nativePlugin } from '../../platform/nativePlugins';
import { isAndroidAppShell } from '../../platform/runtime';
import { addConsoleLogSink, type ConsoleLogEntry } from '../../utils/consoleLogBuffer';

// src/services/logging/nativeLogTransport.ts
//
// 安卓端把 WebView 里的 console 日志落盘的那条 transport。
//
// 为什么需要它：桌面上 console 日志有两条出路 —— 内存环形缓冲（consoleLogBuffer）和
// 主进程写的运行日志文件（debugModule 通过 window.electron 把行发过去）。安卓 WebView 里
// 没有 window.electron，于是那些日志只活在内存缓冲里：App 一关，排障的唯一线索就没了。
// 而真机上最典型的问题（歌词不同步、切歌融合 bug、某家音源拉不到歌）几乎都发生在 Web
// 层，靠 Native 崩溃处理器（FoliaCrashHandler）根本抓不到 —— 那是给 Kotlin 崩溃用的。
//
// 这一层做的事情很简单：把自己注册成 consoleLogBuffer 的一个 sink（那个缓冲已经全局捕获了
// console + window.onerror + unhandledrejection），再把收到的行**批量**通过 Capacitor 桥
// 交给原生的 FoliaLog 插件写进文件。批量而不是逐条，是因为走桥的每条消息都要序列化成
// JSON，一次 prefetch 突发几十行时逐条发会在桥线程上排队 —— 诊断基础设施不该成为开销来源。
//
// 松散解耦的关键点：这里**不 import** consoleLogBuffer 之外的东西，也不让业务代码知道它的
// 存在。它只是多注册了一个 sink。以后想换成远程上报（Sentry / 自建服务），再写一个
// transport 用同样的 addConsoleLogSink 接上即可，这一份和 debugModule 那份都不用动。

/** 一条要写给原生落盘的日志行。level 用 string：桥那边只需要原样写进文件。 */
export interface NativeLogLine {
    at: number;
    level: string;
    text: string;
}

interface FoliaLogPlugin {
    /** 追加写一批日志行。原生侧自己负责开文件、加锁、滚动。 */
    append(options: { lines: NativeLogLine[] }): Promise<void>;
    /** 手动刷盘（正常追加是即写的，这里是给 pagehide 前兜底用的显式入口）。 */
    flush(): Promise<void>;
    /** 返回日志根目录与文件清单，供崩溃报告 / 导出 UI 引用。 */
    export(): Promise<{ root: string; files: string[] }>;
}

const FoliaLog = nativePlugin<FoliaLogPlugin>('FoliaLog');

/**
 * 桥起来了没有，以「FoliaLog 插件真的注册了」为准。
 *
 * 不能用 `typeof FoliaLog.append === 'function'`：registerPlugin 给回来的是代理，任何方法名
 * 问过去都是 function，原生一行没写时也返回 true。`Capacitor.isPluginAvailable` 查的是原生
 * 上报的 pluginHeaders，那才是真的（项目里已有一条同样的注释，见 nativePluginAccess.ts）。
 */
const pluginReady = (): boolean => {
    try {
        return Capacitor.isPluginAvailable('FoliaLog');
    } catch {
        return false;
    }
};

/**
 * 一行等多久才凑成一批发出去。
 *
 * 与 debugModule 的节奏一致（1s / 200 条）：一秒的延迟对「没人 tail 的文件」是免费的，
 * 却能把突发的一串 console 合并成一条桥消息。
 */
const BATCH_MS = 1000;
const BATCH_MAX = 200;

/**
 * 桥起来之前允许攒多少条。
 *
 * 冷启动头几秒桥还没起来（isPluginAvailable 返回 false），这时 flush 会白跑。攒在这里，
 * 桥一好就整批发出去。设上限是防「桥永远不来」时内存被日志无限占用。
 */
const STARTUP_MAX = 2000;

let queue: NativeLogLine[] = [];
let batchTimer: ReturnType<typeof setTimeout> | null = null;

const flush = async () => {
    if (batchTimer) {
        clearTimeout(batchTimer);
        batchTimer = null;
    }
    if (!queue.length) return;
    // 桥还没好就保留缓冲，等下一批：丢掉会让「启动阶段那几行」永远缺失，而那正是
    // 会话恢复失败、曲库读不到这类问题留下的唯一痕迹。
    if (!pluginReady()) return;
    const lines = queue;
    queue = [];
    try {
        await FoliaLog.append({ lines });
    } catch {
        // 写失败（文件系统问题、桥正在销毁）：丢弃本批而不是塞回队列 —— 塞回去会在
        // 桥反复失败时把这批行无限重发，且顺序全乱。日志是尽力而为的取证，不是事务。
    }
};

const enqueue = (entry: ConsoleLogEntry) => {
    const line: NativeLogLine = { at: entry.at, level: entry.level, text: entry.text };
    if (queue.length >= STARTUP_MAX) {
        // 丢最旧的：FIFO 队列里最旧的是最早那批，宁可丢它也不能让内存无界增长。
        queue.shift();
    }
    queue.push(line);
    if (queue.length >= BATCH_MAX) {
        void flush();
        return;
    }
    if (batchTimer) return;
    batchTimer = setTimeout(() => void flush(), BATCH_MS);
};

let installed = false;

/**
 * 装上这个 transport。幂等；非安卓壳（web / electron）直接 no-op。
 *
 * 必须在 installConsoleLogCapture() **之后**调用（sink 挂在那个缓冲上），越早越好 ——
 * 值得要的正是启动那几行。装在 bootstrap 而不是某个组件里，理由同 debugModule：等设置页
 * 首次渲染才打开就错过了所有启动日志。
 */
export const installNativeLogTransport = () => {
    if (installed || typeof window === 'undefined') return;
    if (!isAndroidAppShell()) return;
    installed = true;
    addConsoleLogSink(enqueue);
    // 退后台 / 页面被冻结前把缓冲尽量刷出去。async 不保证跑完，但这是最后一搏。
    window.addEventListener('pagehide', () => void flush());
};
