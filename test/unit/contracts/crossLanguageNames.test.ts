import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STEM_MODEL, type AutomixModelName } from '@/services/automix/nativeModels';
import { STEM_NAMES } from '@/services/automix/stems';

// test/unit/contracts/crossLanguageNames.test.ts
// 跨语言的名字只有一份出处：模型名、四轨名、进度事件名。
//
// 这几组字符串两侧都写死了，而且**对不上时不会报错**：
//   · `scnet` 写成 `SCNet` → 原生按名字查表落空，界面那句「分轨模型不可用」永远亮着；
//   · 四轨名写错一个 → 原生返回的 Map 里查不到，那条轨是空数组，画面维度静默不动；
//   · 事件名写错 → 安装进度永远停在 0%，用户在设置页看不到任何进展。
// 与 `drumBandEdgesParity.test.ts` 同一套做法：读 Kotlin 源码对账，谁单独改了都会红。

const automixRoot = new URL('../../../android/app/src/main/java/top/izuna/foliamajor/automix/', import.meta.url);
const modelsKt = readFileSync(new URL('AutomixModels.kt', automixRoot), 'utf8');
const runnerKt = readFileSync(new URL('ScnetRunner.kt', automixRoot), 'utf8');
const pluginKt = readFileSync(new URL('FoliaAutomixModelsPlugin.kt', automixRoot), 'utf8');

const kotlinString = (source: string, name: string): string => {
    const match = new RegExp(`const val ${name}\\s*=\\s*"([^"]*)"`).exec(source);
    if (!match) throw new Error(`没有在 Kotlin 源码里找到 ${name}`);
    return match[1];
};

describe('跨语言常量：模型名 / 四轨名 / 进度事件', () => {
    it('模型名两侧一致', () => {
        expect(kotlinString(modelsKt, 'BEAT_THIS')).toBe('beat_this');
        expect(kotlinString(modelsKt, 'SCNET')).toBe('scnet');
        // 类型层面的清单：这里写全了，编译期就能拦住「JS 侧少一个名字」。
        const models: readonly AutomixModelName[] = ['beat_this', 'scnet'];
        expect(new Set(models)).toEqual(new Set([kotlinString(modelsKt, 'BEAT_THIS'), kotlinString(modelsKt, 'SCNET')]));
    });

    it('分轨槽位指的是 scnet 那一份', () => {
        expect(STEM_MODEL).toBe(kotlinString(modelsKt, 'SCNET'));
    });

    it('四轨名与顺序两侧一致', () => {
        const kotlinStems = /val STEMS\s*=\s*listOf\(([^)]*)\)/.exec(runnerKt)?.[1];
        if (kotlinStems === undefined) throw new Error('没有在 ScnetRunner.kt 里找到 STEMS');
        const names = [...kotlinStems.matchAll(/"([^"]*)"/g)].map(match => match[1]);
        expect(names).toEqual([...STEM_NAMES]);
    });

    it('安装进度事件名两侧一致', () => {
        const emitted = new Set([...pluginKt.matchAll(/notifyListeners\("([^"]+)"/g)].map(match => match[1]));
        expect(emitted.has('modelProgress')).toBe(true);
    });
});