import { afterEach, describe, expect, it } from 'vitest';
import {
    beginBeatFxTrack,
    getBeatFxEvents,
    getBeatFxTrackScale,
    isBeatFxReady,
    setBeatFxEvents,
    stopBeatFx,
    updateBeatFxEvents,
} from '../../../src/services/beatFx/beatFxLive';

// 拍点表的覆盖语义：同一首歌已装上的表只增不减。
//
// 这张表有四个来源（缓存里的半份、原生按块续写的累积表、整曲结果、以及「这首没有拍点」
// 的结论），到达顺序不由调用方决定。以前两个入口各自整份覆盖，短表和空表能把装好的表
// 打回空的，isBeatFxReady() 随之为 false，商籁 / 花火 / 镜台这些样式当场退回原始帧 ——
// 真机上就是「开头一小段有动感，其余变回正常」。这组用例把那条不变量钉住。

const beats = (count: number, stepSec = 0.5) =>
    Array.from({ length: count }, (_, index) => ({ t: index * stepSec, kind: 'beat' as const }));

describe('拍点表只增不减', () => {
    afterEach(() => stopBeatFx());

    it('空表不覆盖已装上的表：一次失败的查询不再把画面打回原始帧', () => {
        beginBeatFxTrack('track-a');
        setBeatFxEvents('track-a', beats(20), 'beat_this');
        expect(isBeatFxReady()).toBe(true);

        setBeatFxEvents('track-a', [], 'none', 'beat lookup failed');

        expect(getBeatFxEvents()).toHaveLength(20);
        expect(isBeatFxReady()).toBe(true);
    });

    it('短表不覆盖长表：半份缓存或乱序分块不会让表退回去', () => {
        beginBeatFxTrack('track-a');
        updateBeatFxEvents('track-a', beats(60));
        expect(getBeatFxEvents()).toHaveLength(60);

        setBeatFxEvents('track-a', beats(18), 'beat_this');

        expect(getBeatFxEvents()).toHaveLength(60);
    });

    it('等长替换照常放行：同一批拍点带了更准的强弱', () => {
        beginBeatFxTrack('track-a');
        setBeatFxEvents('track-a', beats(30), 'beat_this', undefined, 1);
        expect(getBeatFxTrackScale()).toBe(1);

        setBeatFxEvents('track-a', beats(30), 'beat_this', undefined, 0.6);

        expect(getBeatFxEvents()).toHaveLength(30);
        expect(getBeatFxTrackScale()).toBe(0.6);
    });

    it('更长的表接得上：分块续写一路到整曲', () => {
        beginBeatFxTrack('track-a');
        updateBeatFxEvents('track-a', beats(24));
        updateBeatFxEvents('track-a', beats(96));

        expect(getBeatFxEvents()).toHaveLength(96);
    });

    it('同一首歌重新 begin 不清表：重载不该闪一下原始帧', () => {
        beginBeatFxTrack('track-a');
        setBeatFxEvents('track-a', beats(40), 'beat_this');

        beginBeatFxTrack('track-a');

        expect(getBeatFxEvents()).toHaveLength(40);
        expect(isBeatFxReady()).toBe(true);
    });

    it('换歌照常清表：上一首的拍点不落到新的歌上', () => {
        beginBeatFxTrack('track-a');
        setBeatFxEvents('track-a', beats(40), 'beat_this');

        beginBeatFxTrack('track-b');

        // 表清空；ready 还留在切歌的 1.5 秒保持窗内（READY_HOLD_MS），那是另一条设计。
        expect(getBeatFxEvents()).toHaveLength(0);
    });
});
