// src/services/onlineMusic/lxmusic/lxCollectionIds.ts
//
// 洛雪工作台的两类集合 id：编码规则本身，不含任何取数逻辑。
//
// 放在单独一个文件，是因为界面要用它拼「点这张卡落到哪个集合页」，而这个拼法是纯字符串运算 ——
// 界面为了两个前缀去 import 整个 provider（适配层 + transport）既没必要，也被 D110 拦：
// 普通调用该走 omni，不该直连 provider。id 规则不是 provider 的私有实现，两边共用同一份。

/** 首页「推荐」页那排榜单卡点下去，落的是 Folia 自己的集合页，不是洛雪工作台。 */
export const LX_CHART_ID_PREFIX = 'lxchart:';

export const lxChartCollectionId = (platform: string, chartId: string): string => (
    `${LX_CHART_ID_PREFIX}${platform}:${chartId}`
);

/**
 * 「专辑」页里那些只存到专辑名、没存到平台专辑 id 的收藏，自己凑成一张虚拟专辑。
 * 集合 id 编成 `平台:saved:<专辑名>`——平台那侧根本没有这张专辑页可跳，只能看本机收藏。
 */
export const LX_SAVED_ALBUM_PREFIX = 'saved:';

export const lxSavedAlbumCollectionId = (platform: string, albumName: string): string => (
    `${platform}:${LX_SAVED_ALBUM_PREFIX}${encodeURIComponent(albumName)}`
);
