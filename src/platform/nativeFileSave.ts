import { registerPlugin } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { isCapacitorAndroid } from './runtime';

// src/platform/nativeFileSave.ts
// 安卓上「存到哪儿」这一问。
//
// WebView 里导出文件一直走 `<a download>`：安卓上它要么静默丢进 Download、要么干脆没有反应，
// 用户点「导出歌词」从头到尾看不到任何「保存到哪儿」的界面。原生侧加了
// FoliaNativePlugin.saveFile（系统的 ACTION_CREATE_DOCUMENT，即 Storage Access Framework），
// 由系统弹一张保存位置选择器，选完原生把字节写进用户给的那个 URI。
//
// 文本走 content（原生按 UTF-8 编码），二进制走 contentBase64（批量导出那个 zip）。
// 桌面 / 网页端拿不到这个插件时返回 'unavailable'，调用方照旧回落到 Blob 下载。

type SaveFileResponse = {
    saved?: boolean;
    cancelled?: boolean;
    uri?: string;
    name?: string;
};

type SaveFilePayload = {
    fileName: string;
    mimeType?: string;
    content?: string;
    contentBase64?: string;
};

type SaveFileFromPathPayload = {
    fileName: string;
    /** 应用缓存目录里的相对路径；原生只收这种形状（H3），绝对 file:// 会被拒。 */
    sourcePath: string;
    mimeType: string;
};

type SaveFilePlugin = {
    saveFile?: (options: SaveFilePayload) => Promise<SaveFileResponse>;
    /**
     * 按缓存文件路径保存：原生弹保存位置选择器，选完从路径读字节写过去。
     *
     * 大文件导出走它而不是 saveFile：Capacitor 会把整个 call 临时存进 activity 的
     * savedInstanceState，几十 MB 的 base64 直接撞 Binder 1MB 上限（TransactionTooLargeException）。
     */
    saveFileFromPath?: (options: SaveFileFromPathPayload) => Promise<{ saved: boolean; cancelled?: boolean; uri?: string }>;
};

/** 'saved' 存好了 / 'cancelled' 用户自己关掉了选择器 / 'unavailable' 这一端没有这个能力。 */
export type SaveFileOutcome = 'saved' | 'cancelled' | 'unavailable';

// ⚠️ 不能用 `window.Capacitor?.Plugins?.FoliaNative`：那口袋只有先被 registerPlugin 过才会有条目，
// 而且依赖「这个页面加载过别的注册方」。registerPlugin 给的是代理，按名字调就是一次 native 调用；
// 这个文件是 platform 层，插件声明就该留在这里。
const FoliaNative = registerPlugin<SaveFilePlugin>('FoliaNative');

const getPlugin = (): SaveFilePlugin | null => (isCapacitorAndroid() ? FoliaNative : null);

/** Blob → base64（不带 data: 前缀）。二进制那条路要用：桥上只能传字符串。 */
const blobToBase64 = (blob: Blob): Promise<string> => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
        const result = String(reader.result ?? '');
        const comma = result.indexOf(',');
        resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Cannot read blob'));
    reader.readAsDataURL(blob);
});

/**
 * 弹系统的保存位置选择器并把内容写进去。
 *
 * 只有安卓会真的弹；别的一端（桌面、网页）一律 'unavailable'，好让调用方自己回落。
 */
export const saveFileWithSystemPicker = async (options: {
    fileName: string;
    mimeType?: string;
    /** 文本：直接给字符串，原生按 UTF-8 写（中文歌词走这条路）。 */
    content?: string;
    /** 二进制：给 Blob，这里转成 base64。与 content 二选一。 */
    blob?: Blob;
}): Promise<SaveFileOutcome> => {
    if (!isCapacitorAndroid()) return 'unavailable';
    const plugin = getPlugin();
    if (!plugin?.saveFile) return 'unavailable';
    try {
        const payload: SaveFilePayload = { fileName: options.fileName };
        if (options.mimeType) payload.mimeType = options.mimeType;
        if (options.blob) {
            payload.contentBase64 = await blobToBase64(options.blob);
        } else {
            payload.content = options.content ?? '';
        }
        const response = await plugin.saveFile(payload);
        return response?.saved === true ? 'saved' : 'cancelled';
    } catch (error) {
        console.warn('[nativeFileSave] 保存失败', error);
        // 写失败也算「这一趟没存成」，但不该冒成「没有歌词」：调用方据此不弹错误提示。
        return 'cancelled';
    }
};

/** 导出用的缓存子目录：和音频缓存分开，方便单独清理。 */
const EXPORT_CACHE_DIR = 'kinetic-export';

/**
 * 大文件导出落盘：先把 base64 写进应用缓存，再让原生按路径弹保存位置选择器，最后删掉缓存副本。
 *
 * 组件不直接碰 Capacitor 插件与 Filesystem：插件接入、缓存目录都留在 platform 这一层。
 * 只交出「存了 / 取消了 / 这一端没有能力」三种结果，原生失败照旧抛出，让调用方决定提示。
 */
export const saveExportFileWithSystemPicker = async (options: {
    fileName: string;
    base64: string;
    mimeType: string;
}): Promise<SaveFileOutcome> => {
    if (!isCapacitorAndroid()) return 'unavailable';
    const plugin = getPlugin();
    if (!plugin?.saveFileFromPath) return 'unavailable';
    const cachePath = `${EXPORT_CACHE_DIR}/${options.fileName}`;
    await Filesystem.mkdir({ directory: Directory.Cache, path: EXPORT_CACHE_DIR, recursive: true }).catch(() => undefined);
    await Filesystem.writeFile({
        path: cachePath,
        data: options.base64,
        directory: Directory.Cache,
        recursive: true,
    });
    try {
        const response = await plugin.saveFileFromPath({
            fileName: options.fileName,
            // 只交相对路径：它本来就相对于 cacheDir，绝对 file:// 形状原生一律拒绝（H3）。
            sourcePath: cachePath,
            mimeType: options.mimeType,
        });
        return response?.saved === true && response.cancelled !== true ? 'saved' : 'cancelled';
    } finally {
        // 缓存里的副本用完就删：导出文件可能几十 MB，不该一直占着。
        void Filesystem.deleteFile({ directory: Directory.Cache, path: cachePath }).catch(() => undefined);
    }
};
