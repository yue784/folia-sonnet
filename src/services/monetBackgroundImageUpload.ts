import i18n from '../i18n/config';
import { setStatusMessage } from '../stores/useStatusMessageStore';
import { useVisualizerAssetStore } from '../stores/useVisualizerAssetStore';
import {
    buildStoredMonetBackgroundImage,
    isSupportedMonetBackgroundFile,
    saveMonetBackgroundImage,
} from './monetBackgroundImage';

// src/services/monetBackgroundImageUpload.ts
//
// 自选背景图的**唯一**写入口：本地文件 → 存 IndexedDB → 更新 store → 提示。
//
// 为什么在 services 而不在背景那套组件目录里：背景市场（services/backgroundMarket/apply.ts）
// 也要走这条写路径（先把网络图下载成 File 再交给这里）。写在组件目录里，等于让一个 service
// 反过来 import 组件的实现 —— 层就通了，D190 就是这么报出来的。这里不含任何 React 东西。

export interface MonetBackgroundImageActions {
    handleUploadMonetBackgroundImage: (files: File[]) => Promise<{ ok: boolean; error?: string }>;
    handleClearMonetBackgroundImage: () => Promise<void>;
}

/**
 * 上传一张自选背景图。
 *
 * 只有这一条：设置页与背景市场都走它，不另开一条写库的路 ——
 * 两条路各写各的，迟早会出现「设置里看得见、可视化里看不见」这种对不上的情况。
 */
export const uploadMonetBackgroundImage = async (files: File[]): Promise<{ ok: boolean; error?: string }> => {
    const file = files[0];
    if (!file) {
        return { ok: false, error: i18n.t('notifications.selectImageFile') };
    }
    if (!isSupportedMonetBackgroundFile(file)) {
        return { ok: false, error: i18n.t('notifications.unsupportedImageFormat') };
    }
    try {
        const image = buildStoredMonetBackgroundImage(file);
        await saveMonetBackgroundImage(image);
        useVisualizerAssetStore.setState({ storedMonetBackgroundImage: image });
        setStatusMessage({ type: 'success', text: i18n.t('notifications.monetBgUpdated') });
        return { ok: true };
    } catch (error) {
        return { ok: false, error: (error as Error)?.message ?? 'upload failed' };
    }
};
