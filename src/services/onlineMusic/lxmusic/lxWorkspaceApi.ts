// src/services/onlineMusic/lxmusic/lxWorkspaceApi.ts
//
// 洛雪工作台（歌单广场 / 榜单 / 专辑 / 电台 / 搜索）的**读接口**，界面只该引这里。
//
// 这个子系统的 provider 是适配层（`lxmusicProvider.ts`）：它同时握着 id 编码、跨平台聚合、
// 曲目映射与 transport 兜底。界面直接 import 它会带来两个后果 ——
//   1) 适配层一改（换聚合方式、换映射字段），一堆组件跟着改；
//   2) D110 那条边界（普通调用走 omni，不直连 provider adapter）当场破掉。
//
// 所以这里只做一件事：把「界面要用的那几个入口」摊平成一份契约。
// 不含逻辑、不做缓存 —— 不是又一层抽象，是把出口从适配层挪到它外面。

import type { UnifiedSong } from '../../../types';
import type { ProviderPage } from '../../../types/onlineMusic';
import { lxBrowse, lxmusicProvider } from './lxmusicProvider';

export { lxBrowse };
export { lxChartCollectionId, lxSavedAlbumCollectionId } from './lxCollectionIds';

/** 工作台搜索的一页。limit 是「每个平台各取多少」，所以一页最多是它的平台数倍。 */
export type LxWorkspaceSearchPage = ProviderPage<UnifiedSong>;

/**
 * 跨平台搜歌。
 *
 * 这个构建里没有搜索能力时返回 `null`（而不是空页）：界面据此区分「这家不支持搜」与
 * 「搜了但没结果」，两者的提示不一样。
 */
export const lxSearchSongs = (
    keyword: string,
    limit: number,
    offset: number,
): Promise<LxWorkspaceSearchPage> | null => (
    // 方法留在原对象上调用：适配层的 search 实现可能读自己的字段，摘出来单调用会丢 `this`。
    lxmusicProvider.search?.searchSongs?.(keyword, limit, offset) ?? null
);
