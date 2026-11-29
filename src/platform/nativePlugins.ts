import { Capacitor, registerPlugin } from '@capacitor/core';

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

/**
 * 取代理，但只在「这一端真的装了它」时给。
 *
 * 给那些「插件不在就静默降级」的调用点用：直接换成 nativePlugin 会让代理永远非空，
 * 原来 `if (!plugin)` 的降级分支变成死代码，老 APK / 没装插件的设备上会从静默跳过
 * 变成调用后抛错。这里用 Capacitor.isPluginAvailable 把「插件级」的存在性交回给原生清单。
 *
 * 注意它只说「插件在」，不说「方法在」：老版本 APK 少了某个方法时，调用仍会抛，
 * 调用点保留 try/catch 或 .catch 才能兜住。
 */
export const nativePluginIfAvailable = <T>(name: NativePluginName): T | null => {
    // 先看全局那一份：单测与极老的容器会把插件直接挂在 window.Capacitor.Plugins 上，
    // 那里有就给那一份（也顺手保留「装了个假实现」的测试用法）。
    const globalShape = typeof window === 'undefined'
        ? null
        : (window as unknown as {
            Capacitor?: {
                isNativePlatform?: () => boolean;
                Plugins?: Record<string, unknown>;
            };
        }).Capacitor;
    const fromGlobal = globalShape?.Plugins?.[name];
    if (fromGlobal) return fromGlobal as T;
    if (!(globalShape?.isNativePlatform?.() ?? Capacitor.isNativePlatform())) return null;
    if (!Capacitor.isPluginAvailable(name)) return null;
    return nativePlugin<T>(name);
};
