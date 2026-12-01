import { clearMonetBackgroundImage } from '../../../../services/monetBackgroundImage';
import {
    uploadMonetBackgroundImage,
    type MonetBackgroundImageActions,
} from '../../../../services/monetBackgroundImageUpload';
import { setStatusMessage } from '../../../../stores/useStatusMessageStore';
import { useVisualizerAssetStore } from '../../../../stores/useVisualizerAssetStore';
import type { MonetBackgroundTuning } from '../../../../types';
import type { HeldTuning } from '../../tuningDefinition';
import i18n from '../../../../i18n/config';

// src/components/visualizer/backgrounds/monet/imageUpload.ts
// The monet background's two image actions, bound to a tuning. Clearing it while the tuning names
// it puts that tuning back on the cover; nothing is written where the tuning did not name it.
//
// 落库、store、提示都在 `services/monetBackgroundImageUpload`（背景市场也走那条路）；
// 这里只剩「和 tuning 绑在一起」这一件组件侧的事。

export type { MonetBackgroundImageActions };

export const monetBackgroundImageActions = ({ held, hold }: HeldTuning<MonetBackgroundTuning>): MonetBackgroundImageActions => ({
    handleUploadMonetBackgroundImage: uploadMonetBackgroundImage,
    handleClearMonetBackgroundImage: async () => {
        await clearMonetBackgroundImage();
        const prev = held();
        if (prev.backgroundSource === 'uploaded-global') {
            hold({ ...prev, backgroundSource: 'cover-derived' });
        }
        useVisualizerAssetStore.setState({
            storedMonetBackgroundImage: null,
            monetBackgroundImage: null,
        });
        setStatusMessage({ type: 'info', text: i18n.t('notifications.monetBgCleared') });
    },
});
