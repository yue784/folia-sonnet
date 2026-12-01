import { useLyricSettingsStore, type LyricSettingsState } from '../../stores/useLyricSettingsStore';

// src/services/appSettings/lyricSettingsRead.ts
//
// 歌词设置的只读门面。和 audioSettingsRead 同一个理由：service 要的是「现在选词的规矩是什么」，
// 不是「哪个 store 的第几个字段」。
//
// 这里刻意不铺成一字段一个函数。预取、在线播放、本地匹配三处判断的是同一件事 ——
// 「这首要不要去别的平台找更好的歌词、找到了留谁的词级时间轴」。把这条判据做成一整块
// 返回出去，调用方拿到的是策略，不是五个散装布尔值；将来加一个字段（比如某个平台豁免），
// 也只在本文件里加。

/**
  * 自动选词策略。字段子集直接取自 store 的类型，store 改名/改类型这里会跟着编译报错，
  * 不需要手工维护一份平行的 interface。
  */
export type LyricMatchPolicy = Pick<
    LyricSettingsState,
    | 'autoUseBestLyric'
    | 'preferredAlternativeLyricSource'
    | 'localLyricProviderSource'
    | 'keepProviderWordTiming'
    | 'localLyricsPriority'
>;

export const readLyricMatchPolicy = (): LyricMatchPolicy => {
    const settings = useLyricSettingsStore.getState();
    return {
        autoUseBestLyric: settings.autoUseBestLyric,
        preferredAlternativeLyricSource: settings.preferredAlternativeLyricSource,
        localLyricProviderSource: settings.localLyricProviderSource,
        keepProviderWordTiming: settings.keepProviderWordTiming,
        localLyricsPriority: settings.localLyricsPriority,
    };
};

/** 本地歌词文件的格式扫描顺序（优先 lrc 还是逐字等）。导入与补扫共用同一次判定。 */
export const readLocalLyricFormatOrder = () =>
    useLyricSettingsStore.getState().localLyricFormatOrder;
