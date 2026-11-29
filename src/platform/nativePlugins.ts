import { registerPlugin } from '@capacitor/core';

// src/platform/nativePlugins.ts
// 原生插件的唯一注册点：插件名先在这里列一遍，业务代码按名字取代理。
//
// 以前每个用到原生能力的文件自己 `registerPlugin('X')` 一次：20 处调用、14 个插件名，
// 同一个名字在 2–3 个文件里各写一份类型（FoliaNative、FoliaPlayback、FoliaYtm、
// FoliaAutomixModels 都是）。Capacitor 内部按名字缓存，运行时拿到的其实是同一个代理，
// 所以那不算并发问题；问题是改一个原生方法要挨个文件找，加一个插件不知道还有没有别处。
//
// 现在：名字只在这个文件出现；每个功能自己那部分方法表留在功能目录里（按名字取代理时
// 由泛型给类型），platform 不会反过来依赖 services / components。
//
// 取代理不会产生副作用：Capacitor 的 registerPlugin 按名字缓存，重复取回同一个对象。

/** 本项目里全部原生插件名。加插件先加到这里。 */
export const NATIVE_PLUGIN_NAMES = [
    'FoliaPlayback',
    'FoliaNative',
    'FoliaMods',
    'FoliaColorOsLyrics',
    'FoliaLyricon',
    'FoliaQishui',
    'FoliaBilibili',
    'FoliaWallpaper',
    'FoliaLog',
    'FoliaTransition',
    'FoliaSpotify',
    'FoliaYtm',
    'FoliaAutomixModels',
    'FoliaNativePlayer',
    'FoliaLanCast',
] as const;

export type NativePluginName = typeof NATIVE_PLUGIN_NAMES[number];

const proxies = new Map<NativePluginName, unknown>();

/**
 * 取某个原生插件的代理。
 *
 * 名字来自 NATIVE_PLUGIN_NAMES，写错一个字母在编译期就报，不会等到真机上「方法不存在」。
 */
export const nativePlugin = <T>(name: NativePluginName): T => {
    const hit = proxies.get(name);
    if (hit) {
        return hit as T;
    }
    const proxy = registerPlugin<T>(name);
    proxies.set(name, proxy);
    return proxy;
};
