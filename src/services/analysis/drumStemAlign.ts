import { BEAT_THIS_FPS } from './beatThis';

// src/services/analysis/drumStemAlign.ts
// 原生鼓轨回传的块，对齐到鼓点这边已经接上的位置。
//
// 为什么需要对齐：鼓点（drumHits.ts）与四轨包络（musicEnvelope.ts）共用同一次分离
// （stemRun.ts）—— 两边各跑一遍 htdemucs 就是把满核几分钟的活翻倍，而模型本来就一次吐四轨。
// 但两边的**续跑起点不一定相同**：包络从它区间图上第一个空洞起，鼓点从缓存那份半成品的
// 末尾起。`joinStemRun` 只按发起者的起点跑，后加入的一方收到的块于是可能：
//
//   · 比自己的末尾靠前 —— 这段已经接过，裁掉已经覆盖的帧（`skip`）；
//   · 比自己的末尾靠后 —— 中间缺了一段，补零帧（`gap`），那一段鼓点静音。
//
// 以前 drumHits 把「差半秒以上」当成断链，直接 `cancelSeparation('stems')` —— 而它取消的
// 是**整趟**，连同包络那份还在跑的推理一起带走。真机日志 2026-12-01 就是这样：
//
//   [AutomixModels] drum stem drove 1 blocks to 11s
//   [DrumHits] online:kugou:CA69…: drum stem block at 0.0s does not follow 32.9s, stopping
//
// 包络从 0 发起（它的第一个空洞），鼓点带着 32.9s 的缓存加入，收到 0.0s 那块就判死，
// 于是整首歌的鼓点与包络一起停在断点 —— 智能动感从此不再前进。
//
// 对齐之后接得上就继续，真接不上（例如原生一直吐同一块）也只是这一块被裁掉，不拖累别人。

/**
 * 一块从 `block.fromSec` 起、长 `block.frames` 帧的频带，对上「已接 `frames` 帧」时要做的处理。
 *
 * `skip`：块内开头有多少帧已经覆盖（要跳过）；`gap`：块起点之前缺多少帧（要补零）。
 */
export const alignStemBlock = (
    frames: number,
    block: { fromSec: number; frames: number; fps: number },
): { skip: number; gap: number } => {
    const blockFps = block.fps || BEAT_THIS_FPS;
    const start = Math.round(block.fromSec * blockFps);
    if (start < frames) return { skip: Math.min(block.frames, frames - start), gap: 0 };
    return { skip: 0, gap: start - frames };
};
