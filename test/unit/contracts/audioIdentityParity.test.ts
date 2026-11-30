import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STABLE_QUERY_KEYS, audioIdentity } from '@/services/automix/audioIdentity';

// test/unit/contracts/audioIdentityParity.test.ts
// 「这是不是同一份音频」的规则只有一份语义：TS 的 audioIdentity 与 Kotlin 的
// InstrumentalStore.stableUrlIdentity 必须算成同一个结果，否则分离缓存会按 TS 的键存、
// 原生按 Kotlin 的键找，两边永远对不上（或者反过来串台）。
//
// 与 drumBandEdgesParity / crossLanguageNames 同一套做法：读 Kotlin 源码对账，
// 谁单独改了白名单都会红。

const storeKt = readFileSync(
    new URL('../../../android/app/src/main/java/top/izuna/foliamajor/player/dsp/InstrumentalStore.kt', import.meta.url),
    'utf8',
);

const kotlinStableKeys = (): string[] => {
    const block = /private val STABLE_QUERY_KEYS =\s*setOf\(([\s\S]*?)\)/.exec(storeKt)?.[1];
    if (block === undefined) throw new Error('没有在 InstrumentalStore.kt 里找到 STABLE_QUERY_KEYS');
    return [...block.matchAll(/"([^"]*)"/g)].map((match) => match[1]);
};

describe('音频身份：TS 与 Kotlin 同一套规则', () => {
    it('白名单两侧一致', () => {
        expect([...STABLE_QUERY_KEYS].sort()).toEqual(kotlinStableKeys().sort());
    });

    it('签名与时效参数被剔掉', () => {
        expect(audioIdentity('https://cdn.example/song/42.m4s?level=2&expires=100&sign=abc'))
            .toBe('song/42.m4s?level=2');
    });

    it('语义参数保留并按名排序', () => {
        expect(audioIdentity('https://cdn.example/a.mp3?quality=3&level=2'))
            .toBe('a.mp3?level=2&quality=3');
    });

    it('没有查询串时只留路径', () => {
        expect(audioIdentity('https://cdn.example/a.mp3')).toBe('a.mp3');
    });

    it('没有 scheme 时整条当路径', () => {
        expect(audioIdentity('/media/a.mp3')).toBe('media/a.mp3');
    });

    it('空地址给空串', () => {
        expect(audioIdentity('')).toBe('');
    });
});
