import type { PlaybackRoute } from '../../types/hifi';
import { usePlaybackStore } from '../../stores/usePlaybackStore';

// src/services/playback/routeRead.ts
//
// 「这首歌现在归谁放」的唯一读口。
//
// 路线不是界面状态，是引擎仲裁的结果：HiFi 守卫生成它、外部播放桥生成它、Web 引擎在
// 退出时把它改回 'web'。读的人（媒体观察者、原生控制台、外部播放判定）各自去摸
// `usePlaybackStore.getState().playbackRoute` 的话，route 一旦多一条（比如离线解码车道），
// 每个 switch 都要被找出来改一遍，而且漏掉的那个不会报错 —— 只会静默走 default 分支。
//
// 写路线不走这里：那是命令，属于各个引擎自己的入口（setPlaybackRoute / withoutRouteGuard）。
// 门面只管读，读写混在一起就又变成一个能绕过守卫的后门。

export const readPlaybackRoute = (): PlaybackRoute =>
    usePlaybackStore.getState().playbackRoute;
