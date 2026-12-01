import { useAudioSettingsStore } from '../../stores/useAudioSettingsStore';

// src/services/appSettings/audioSettingsRead.ts
//
// 音频设置的只读门面：service 层要「现在循环模式是什么」「缓存上限多少」时问这里，
// 而不是 `useAudioSettingsStore.getState().xxx`。
//
// 为什么不直接把值当参数传下去：这些是横切配置，跟具体那首歌、那次分析没有关系。
// 参数化会把「缓存上限」写进每个存歌的调用点（audioCache 里那段注释就是这个意思），
// 调用方被迫知道一件与它无关的事。
//
// 那这里和直接摸 store 有什么区别：
//   1. 收敛形状。store 里字段改名、从平铺改成嵌套，改动只落在本文件；service 侧
//      表达的是「我要一个循环模式」，不关心它存在哪、叫什么。
//   2. 单向依赖。service → 本文件 → store，不会反向，也不会和别的 service 成环。
//   3. 可替换。单测可以直接 mock 本模块的导出，不必搭一整套 store。
//
// 只收「两个以上地方读同一件事」的字段。单点读取留在这里没有价值 —— 那只是把一行
// getState() 换成一行函数调用，多一次跳转，属于为了对称铺函数。返回 action 的读取
// （handleSetXxx）也不进来：那是命令，不是配置。
//
// 例外是成组读取：音量和静音是同一个「输出电平」概念，外部播放器一处就要两个，
// 拆成一半门面一半直读比全直读还难读，所以整组留下。
//
// 什么时候**不该**用这里：能脱离 UI 单跑的纯算法（分轨、包络、拍点）应当收参数，
// 那几条链路（analysis/automix）现在本来就是干净的，别往回加。

/** 当前循环模式：单曲 / 列表 / 随机。播放链路决定播完这一首之后去哪。 */
export const readLoopMode = () => useAudioSettingsStore.getState().loopMode;

/** 桌面音频缓存的上限（GB）。0 表示不设上限，调用方据此换算成字节。 */
export const readMediaCacheLimitGb = () => useAudioSettingsStore.getState().mediaCacheLimitGb;

/** 是否静音。原生播放器接管时用它对齐初始音量。 */
export const readIsMuted = () => useAudioSettingsStore.getState().isMuted;

/** 现行输出音量（0..1）。外部播放器与投送各有自己的音量通道，靠这个值对齐。 */
export const readVolume = () => useAudioSettingsStore.getState().volume;
