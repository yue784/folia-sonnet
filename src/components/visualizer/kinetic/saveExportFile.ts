// src/components/visualizer/kinetic/saveExportFile.ts
// 文字PV 导出落盘：把原版编辑器生成的 Blob（MP4 / PNG 序列 zip / AE 数据）交给安卓原生保存。
//
// WebView 里 <a download> 在安卓上要么静默丢进 Download、要么根本没反应 ——
// 用户点「导出」看不到任何「存到哪儿」的界面。安卓那一段（写缓存、弹系统保存选择器、
// 删缓存）在 src/platform/nativeFileSave.ts；这里只决定交给原生还是回落到浏览器下载。

import { saveExportFileWithSystemPicker } from '../../../platform/nativeFileSave';

export type SaveExportResult = 'saved' | 'cancelled';

/**
 * 保存导出文件，返回用户是存了还是取消了。
 *
 * 原生能接就交给它（弹系统保存位置选择器）；桌面 / 浏览器退回普通下载链接，行为与改动前一致。
 */
export const saveExportFile = async (input: {
    filename: string;
    base64: string;
    mime: string;
}): Promise<SaveExportResult> => {
    const { filename, base64, mime } = input;

    const nativeOutcome = await saveExportFileWithSystemPicker({ fileName: filename, base64, mimeType: mime });
    if (nativeOutcome !== 'unavailable') return nativeOutcome;

    // 浏览器 / Electron：普通下载。
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
    }
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    return 'saved';
};
