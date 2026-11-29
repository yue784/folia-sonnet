import { nativePlugin } from './nativePlugins';

// src/platform/foliaPlayback.ts
// FoliaPlayback 原生插件的唯一 Web 侧声明：一个插件名、一份完整方法表、一个代理。
//
// 播放桥（hooks/useCapacitorPlaybackBridge）、后台保活（platform/keepAlive）、队列桥
// （services/nativeQueueBridge）原来各自 registerPlugin 一次。Capacitor 按名字缓存，
// 运行时是同一个代理，但类型各写一份、改原生方法时要挨个找；统一到这里之后，
// 加一个原生方法只改这个文件一处。

/** 播放三态；与原生前台服务的 state 取值一一对应。 */
export type PlaybackSnapshot = 'playing' | 'paused' | 'stopped';

/**
 * 原生补写的红心记录（WebView 冻结期间通知栏那颗心在服务器上写成功的）。
 *
 * 与 services/onlineMusic 的 NativeLikeOverrideInput 字段相同；platform 不依赖 services，
 * 所以这里按结构写一份，调用方按自己的类型拿走。
 */
export interface NativeLikeOverride {
    providerId: string;
    serverSongId: string;
    liked: boolean;
}

/** 后台保活要跳去的那一页。 */
export type KeepAliveTarget = 'autostart' | 'battery' | 'details';

/** 原生读到的保活状态：系统白名单、ROM、API 级别、前台服务在不在。 */
export interface KeepAliveStatus {
    /** 已被排除在电池优化之外。AOSP 唯一可读的那一条。 */
    ignoringBatteryOptimizations: boolean;
    /** ROM 标签（"MIUI" / "ColorOS" / "OriginOS"…）；判断不出来是空串。 */
    rom: string;
    /** Android API 级别。14+ 的前台服务收紧，提示语里要分开说。 */
    sdkInt: number;
    /** 前台服务当前在不在。服务没起来时谈保活没有意义。 */
    serviceRunning: boolean;
}

export interface FoliaPlaybackPlugin {
  /** 启动前台服务并更新媒体元数据。封面由原生按 artworkUrl 自己下载，不经 JS。 */
  update(options: {
    title?: string;
    artist?: string;
    album?: string;
    /** 封面地址。原生会自己下载，用来绕开 WebView 的 CORS 限制。 */
    artworkUrl?: string | null;
    durationMs?: number;
    /** 通知栏封面角标用哪颗图标（当前播放来源的平台，本地等自家人传 'folia'）。 */
    providerBadge?: string | null;
    /**
     * 当前这首歌的身份。
     *
     * 原生拿它跟上一首比：不一样就是换歌了，先把上一首的封面丢掉。没有它就分不清
     * 「这首歌没有封面」和「还没拿到封面」——后一种情况下旧封面会被一直挂着，
     * 通知栏于是先画出上一首的图，等原生按 URL 下载完才换成当前的。
     */
    songKey?: string | null;
    /**
     * 这首歌是不是「已喜欢」：通知栏那颗心画实心还是空心就看它。
     * 不传 = 这次不改（原生保留上一个值）。
     */
    liked?: boolean | null;
    /**
     * 「喜欢」这个动作现在能不能用。false 时通知栏干脆不画那颗心 —— 通知按钮没有置灰，
     * 画出来点了没反应比不画更让人困惑。不传 = 这次不改。
     */
    canLike?: boolean | null;
    /**
     * 红心的原生兜底：当前歌来自哪个平台、平台侧的歌曲 id。
     * WebView 冻结时通知栏那颗心按它直接对各平台补写收藏（kugou 等没有原生通道会跳过）。
     */
    providerId?: string | null;
    serverSongId?: string | null;
  }): Promise<void>;
  /** 更新播放状态。playing=true 时服务会真正进入前台。 */
  setState(options: {
    state: PlaybackSnapshot;
    positionMs?: number;
    speed?: number;
  }): Promise<void>;
  /** 停止播放时收掉前台服务与通知。 */
  stop(): Promise<void>;
  /**
   * 队列快照：WebView 冻结后通知栏切歌的原生兜底数据源。
   * 推**全量队列**（每条带平台身份，不带地址 —— 地址由原生平台网关按需解析，
   * 也有预取缓存），index 是当前歌的下标。队列本体只在队列真的变了时才推。
   */
  setQueueMirror(options: { queueJson: string; index: number }): Promise<void>;
  /** 队列没变、只是换了一首正播的：轻量推游标，不过大 JSON。 */
  setQueueMirrorIndex(options: { index: number }): Promise<void>;
  /**
   * 问原生要当前的状态（原生是播放的真源）。
   * WebView 冻结期间通知栏的镜像换源、原生补写红心都发生在原生侧，JS 醒来后
   * 第一件事是拉这份快照对齐自己的队列 / 位置 / 红心，而不是推旧状态过去。
   *
   * **返回的是快照本身，不是 `{ snapshot }`**：原生那边 `getPlaybackSnapshot`
   * 直接 `call.resolve(snapshotJson())`（FoliaPlaybackPlugin.kt）。这里以前写成
   * `{ snapshot: {...} }`，于是调用方 `const { snapshot } = ...` 拿到 undefined、
   * 第一轮就 `return true` 退出 —— 整个「启动时认领原生正在放的那首」的 effect
   * 一次都没真正跑过。
   */
  getPlaybackSnapshot(): Promise<{
    hasSong: boolean;
    songKey: string;
    title: string;
    artist: string;
    album: string;
    durationMs: number;
    positionMs: number;
    playing: boolean;
    liked: boolean;
    canLike: boolean;
    providerId: string;
    serverSongId: string;
    artworkUrl: string;
  }>;
  /**
   * 两轨合一：App 内点歌 / 切歌全走原生桥执行。
   * 原生先把调用者手里最新的队列落进镜像，再找这首歌：地址有缓存直接放，
   * 没有就按需解析后放。回 ok=false（原生没激活 / 定位不到）时调用方回退 Web 全流程。
   */
  playFromQueue(options: { songKey: string; queueJson: string; index: number }): Promise<{ ok: boolean }>;
  /**
   * 上下首分流：原生在镜像里定位当前首的相邻一首直接放。
   * skipped=false 表示定位不到相邻首（队列到头 / FM / 原生没激活），调用方回退 Web 逻辑。
   */
  requestSkip(options: { direction: number }): Promise<{ skipped: boolean }>;
  /**
   * 原生补写过的红心（WebView 冻结期间通知栏那颗心在服务器上写成功的）。
   * App 启动时取走一次，对齐进账号缓存，App 里的心才不会与通知栏打架。
   */
  consumeLikeOverrides(): Promise<{ overrides: NativeLikeOverride[] }>;
  /**
   * 原生在用户点击通知栏/锁屏/耳机按键时派发的事件。
   *
   * 返回的是 Capacitor 的监听句柄对象 `{ remove }`，**不是函数** —— 当成函数调用会
   * 抛 `xxx is not a function`，而它发生在 effect 的清理里，React 会因此卸载整棵树，
   * 表现为一进播放器就黑屏。
   */
  addListener(
    eventName: 'foliaPlaybackCommand',
    listener: (payload: { command: string; positionMs?: number; songKey?: string }) => void,
  ): Promise<{ remove: () => Promise<void> | void }>;
  /**
   * 原生拉到的歌词。**歌词的拉取归原生**：它知道当前该是哪首（队列在它手里），
   * 拉到就推过来，播放页只按 songKey 认领并渲染。
   *
   * 以前歌词是 JS 自己按 currentSong 的 effect 拉的，而原生派发的点歌绕过那个 effect，
   * 于是「切了歌单，歌词还停在上一个歌单那首」。
   */
  addListener(
    eventName: 'foliaPlaybackLyrics',
    listener: (payload: { songKey: string; lrc?: string; translated?: string }) => void,
  ): Promise<{ remove: () => Promise<void> | void }>;
  /** 后台保活：读系统与前台服务状态（老版本 APK 没有这三个方法）。 */
  getKeepAliveStatus(): Promise<KeepAliveStatus>;
  requestBatteryOptimizationExemption(): Promise<{ opened: boolean; granted: boolean }>;
  openKeepAliveSettings(options: { target: KeepAliveTarget }): Promise<{ landed: KeepAliveTarget }>;
  /**
   * 原生队列快照。
   *
   * 返回的是 NativeQueueState（services/nativeQueueBridge.ts 的宿主类型）。platform 不依赖
   * services，所以这里按 unknown 交出，由调用方按自己的类型认领。
   */
  getQueueState(): Promise<unknown>;
  /** 下发循环模式；原生落盘后自己按它行事。 */
  setLoopMode(options: { mode?: string; shuffle?: boolean }): Promise<Record<string, unknown>>;
}

export const foliaPlayback = nativePlugin<FoliaPlaybackPlugin>('FoliaPlayback');
