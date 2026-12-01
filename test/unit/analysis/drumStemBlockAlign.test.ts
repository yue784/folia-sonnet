import { describe, expect, it } from 'vitest';

// test/unit/analysis/drumStemBlockAlign.test.ts
// 原生鼓轨回传的块要对齐到已接上的位置（analysis/drumStemAlign.ts）。
//
// 鼓点与四轨包络共用同一次分离（analysis/stemRun.ts），两边的续跑起点不一定相同：
// 包络从它区间图上第一个空洞起，鼓点从缓存半成品的末尾起。谁先发起就跑谁的起点，
// 于是后加入的一方收到的块可能重复（要裁）或中间有缺口（要补零）。
//
// 以前这里「差半秒就整趟作废」（`cancelSeparation('stems')`），而那会连带取消包络那份
// 还在跑的推理 —— 真机日志 2026-12-01: `block at 0.0s does not follow 32.9s, stopping`，
// 之后整首歌的智能动感再无进展。

const { alignStemBlock } = await import('@/services/analysis/drumStemAlign');

const FPS = 50;

describe('aligning a native drum stem block to what is already joined', () => {
    it('takes a block that follows on exactly, untouched', () => {
        expect(alignStemBlock(1650, { fromSec: 33, frames: 550, fps: FPS })).toEqual({ skip: 0, gap: 0 });
    });

    it('skips a whole block that lies behind what is joined', () => {
        // 已接到 32.9s，原生这块仍是 0..11s（另一个听众从 0 发起的那趟）。
        expect(alignStemBlock(1645, { fromSec: 0, frames: 550, fps: FPS })).toEqual({ skip: 550, gap: 0 });
    });

    it('trims the part of a block already covered', () => {
        // 已接到 32.9s，这块是 30..41s：前 145 帧已经有过。
        expect(alignStemBlock(1645, { fromSec: 30, frames: 550, fps: FPS })).toEqual({ skip: 145, gap: 0 });
    });

    it('pads a gap when the block starts past what is joined', () => {
        // 已接到 32.9s，这块从 40s 起：32.9..40s 这一段没有鼓（静音补零），但不该整趟作废。
        expect(alignStemBlock(1645, { fromSec: 40, frames: 550, fps: FPS })).toEqual({ skip: 0, gap: 355 });
    });

    it('falls back to the beat fps for a block that does not carry one', () => {
        expect(alignStemBlock(500, { fromSec: 20, frames: 550, fps: 0 })).toEqual({ skip: 0, gap: 500 });
    });
});
