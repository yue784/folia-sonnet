import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAutoLyricCalibration } from '@/components/app/playback/useAutoLyricCalibration';

// test/unit/playback/autoLyricCalibration.test.ts
//
// 锁定换歌时「作废旧估计器偏移」的双写一致性问题（D-1）。
//
// 背景：v2 及以前的自动校准把偏移方向写反了，useAutoLyricCalibration 在换歌时会把这类
// 旧记录判为失效，并把对应歌曲的偏移清 0。以前这里只写了 lyricOffsetMemory（persist 层），
// 没同步 usePlaybackStore 里正在生效的 lyricTimelineOffsetMs —— 而切歌时 useLyricReadHead
// 已经把 memory 里的旧偏移恢复进了 store，结果歌词时间轴仍按旧估计器的错误偏移走。
//
// 修复（D-1）：清 memory 的同时，当 store 里正在生效的偏移确实就是这份旧记录（未被用户手动
// 改动）时一并清 0。用户手动调过的值绝不能被覆盖。

const env = vi.hoisted(() => ({
    effects: [] as Array<{ fn: () => unknown; deps?: unknown[] }>,
    playback: {} as any,
    calibration: {} as any,
    readOffset: vi.fn(),
    writeOffset: vi.fn(),
    readRecord: vi.fn(),
    forgetRecord: vi.fn(),
}));

vi.mock('react', async importOriginal => ({
    ...(await importOriginal<typeof import('react')>()),
    useRef: (value: unknown) => ({ current: value }),
    useEffect: (fn: () => unknown, deps?: unknown[]) => { env.effects.push({ fn, deps }); },
}));

vi.mock('@/stores/usePlaybackStore', () => ({
    usePlaybackStore: Object.assign(
        (selector: (state: any) => unknown) => selector(env.playback),
        { getState: () => env.playback },
    ),
}));

vi.mock('@/stores/useLyricCalibrationStore', () => ({
    useLyricCalibrationStore: Object.assign(
        (selector: (state: any) => unknown) => selector(env.calibration),
        { getState: () => env.calibration },
    ),
}));

vi.mock('@/utils/lyrics/lyricOffsetMemory', () => ({
    readLyricOffset: env.readOffset,
    writeLyricOffset: env.writeOffset,
}));

vi.mock('@/utils/lyrics/lyricCalibrationMemory', () => ({
    readCalibrationRecord: env.readRecord,
    writeCalibrationRecord: vi.fn(),
    forgetCalibrationRecord: env.forgetRecord,
    CALIBRATION_VERSION: 3,
}));

vi.mock('@/services/lyrics/autoLyricCalibration', () => ({
    calibrateLyricsForSong: vi.fn(),
}));

vi.mock('@/services/audioCache', () => ({
    onAudioCached: () => () => {},
}));

vi.mock('@/services/onlineMusic/resourceCache', () => ({
    hasCachedSongAudio: vi.fn(),
}));

vi.mock('@/services/onlineMusic/resourceKeys', () => ({
    getSongResourceCacheKey: () => 'audio-key',
}));

const SONG_ID = 'song-1';

/** 一份旧估计器（v2）写下的自动偏移记录：version 落后于当前 CALIBRATION_VERSION=3。 */
const oldRecord = {
    phase: 'applied' as const,
    offsetMs: 400,
    reason: null,
    version: 2,
    at: 1,
};

beforeEach(() => {
    env.effects = [];
    env.readOffset.mockReset().mockReturnValue(0);
    env.writeOffset.mockReset();
    env.readRecord.mockReset().mockReturnValue(null);
    env.forgetRecord.mockReset();
    env.playback = {
        currentSong: { id: SONG_ID },
        playerState: 0,
        lyrics: { lines: [] },
        lyricTimelineOffsetMs: 0,
        setLyricTimelineOffsetMs: vi.fn(),
    };
    env.calibration = {
        autoEnabled: true,
        phase: 'idle',
        runToken: 0,
        setResult: vi.fn(),
        reset: vi.fn(),
    };
});

/** 渲染 hook 一次，返回按声明顺序捕获的 effects（effects[0] 是换歌重置 effect）。 */
const render = () => {
    env.effects = [];
    useAutoLyricCalibration();
    return [...env.effects];
};

describe('useAutoLyricCalibration 作废旧估计器偏移（D-1）', () => {
    it('旧记录 + store 偏移等于记录值：清 memory 的同时清 store 偏移', () => {
        env.readRecord.mockReturnValue(oldRecord);
        env.readOffset.mockReturnValue(400);
        env.playback.lyricTimelineOffsetMs = 400;

        const effects = render();
        effects[0].fn();

        expect(env.writeOffset).toHaveBeenCalledWith(SONG_ID, 0);
        expect(env.playback.setLyricTimelineOffsetMs).toHaveBeenCalledWith(0);
        expect(env.forgetRecord).toHaveBeenCalledWith(SONG_ID);
    });

    it('store 偏移已被用户改成别的值：只清 memory，不覆盖手动偏移', () => {
        env.readRecord.mockReturnValue(oldRecord);
        env.readOffset.mockReturnValue(400);
        env.playback.lyricTimelineOffsetMs = 999; // 用户已手动调过

        const effects = render();
        effects[0].fn();

        expect(env.writeOffset).toHaveBeenCalledWith(SONG_ID, 0);
        expect(env.playback.setLyricTimelineOffsetMs).not.toHaveBeenCalled();
        expect(env.forgetRecord).toHaveBeenCalledWith(SONG_ID);
    });

    it('当前偏移已是 0：不清理偏移，仅作废记录', () => {
        env.readRecord.mockReturnValue(oldRecord);
        env.readOffset.mockReturnValue(0); // currentOffset === 0，无自动偏移可清

        const effects = render();
        effects[0].fn();

        expect(env.writeOffset).not.toHaveBeenCalled();
        expect(env.playback.setLyricTimelineOffsetMs).not.toHaveBeenCalled();
        expect(env.forgetRecord).toHaveBeenCalledWith(SONG_ID);
    });
});
