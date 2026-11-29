import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useLyricReadHead } from '@/components/app/playback/bridges/useLyricReadHead';

// test/unit/playback/lyricReadHead.test.ts
//
// Locks the read-head reset's single-source-of-truth invariant. The bug this guards against is
// documented in useLyricReadHead.ts: upstream grew its own copy of the reset keyed on `currentSong`,
// the merge kept both, and the live-keyed one fired on every blend ARM — snapping the read-head to
// the top of the song still on screen, which read as "it changes song, then changes song again".
//
// The reset effect must therefore be keyed on the DISPLAYED song only, and a blend that hands over
// must keep the read-head where it is (the visualizer bridge already moved it onto the incoming track).

const env = vi.hoisted(() => ({
    effects: [] as Array<{ fn: () => unknown; deps?: unknown[] }>,
    lyricSet: vi.fn(),
    readOffset: vi.fn(),
    setLyricTimelineOffsetMs: vi.fn(),
    tailRef: null as { current: boolean } | null,
    state: {} as any,
}));

vi.mock('react', async importOriginal => ({
    ...(await importOriginal<typeof import('react')>()),
    useMemo: (fn: () => unknown) => fn(),
    useRef: (value: unknown) => {
        if (env.tailRef === null) env.tailRef = { current: value as boolean };
        return env.tailRef;
    },
    useEffect: (fn: () => unknown, deps?: unknown[]) => { env.effects.push({ fn, deps }); },
}));
vi.mock('@/stores/usePlaybackStore', () => ({
    usePlaybackStore: Object.assign(
        (selector: (state: any) => unknown) => selector(env.state),
        { getState: () => env.state },
    ),
    selectDisplaySong: (state: any) => state.transitionDisplay?.song ?? state.currentSong,
    selectIsShowingTail: (state: any) => state.transitionDisplay !== null,
}));
vi.mock('@/stores/motionSignals', () => ({ lyricCurrentTime: { set: env.lyricSet, get: () => 0 } }));
vi.mock('@/utils/lyrics/lyricOffsetMemory', () => ({ readLyricOffset: env.readOffset }));

const song = (id: string) => ({ id, name: id.toUpperCase(), durationMs: 1000, artists: [], album: { id: '', name: '' } });
const songA = song('outgoing');
const songB = song('incoming');

/** Render the hook once; returns the effects captured in declaration order (reset first, tail-ref write second). */
const renderReadHead = (globalOffsetMs = 0) => {
    env.effects = [];
    const result = useLyricReadHead(globalOffsetMs);
    return { result, effects: [...env.effects] };
};

beforeEach(() => {
    env.lyricSet.mockClear();
    env.readOffset.mockReset().mockReturnValue(0);
    env.setLyricTimelineOffsetMs.mockClear();
    env.tailRef = null;
    env.state = {
        currentSong: songA,
        transitionDisplay: null,
        transitionEnd: null,
        lyricTimelineOffsetMs: 0,
        setLyricTimelineOffsetMs: env.setLyricTimelineOffsetMs,
    };
});

describe('useLyricReadHead 读头重置的单一真相', () => {
    it('读头重置 effect 依赖 displaySong，而不是 currentSong', () => {
        // Blend 正在显示 outgoing、而 live 已经是 incoming：两份 id 不同，
        // 正是 upstream 那份 currentSong-keyed 版本会误触发的情形。
        env.state.currentSong = songB;
        env.state.transitionDisplay = { song: songA, lyrics: null, coverUrl: null, duration: 1000 };
        const { effects } = renderReadHead(0);
        // effects[0] 是读头重置，effects[1] 是 tail-ref 回写。
        expect(effects[0]?.deps).toEqual(['outgoing']);
        expect(effects[1]?.deps).toEqual([true]);
    });

    it('普通切歌把读头拨回歌首（含每曲偏移与设备偏移）', () => {
        env.readOffset.mockReturnValue(500);
        const { effects } = renderReadHead(100);
        effects[0].fn();
        expect(env.setLyricTimelineOffsetMs).toHaveBeenCalledWith(500);
        expect(env.lyricSet).toHaveBeenCalledWith(-(500 + 100) / 1000);
    });

    it('handedOver 时保持读头，不拨回歌首', () => {
        // 模拟一次 blend 已经 arm 过：tail-ref 停留在「上一拍正在显示旧歌」。
        env.tailRef = { current: true };
        env.state.currentSong = songB;
        env.state.transitionEnd = 'handedOver';
        const { effects } = renderReadHead(0);
        effects[0].fn();
        expect(env.setLyricTimelineOffsetMs).toHaveBeenCalledWith(0);
        expect(env.lyricSet).not.toHaveBeenCalled();
    });

    it.each(['cancelled', 'dropped'] as const)('blend %s（未交接）仍按新歌从头开始', end => {
        env.tailRef = { current: true };
        env.state.currentSong = songB;
        env.state.transitionEnd = end;
        const { effects } = renderReadHead(0);
        effects[0].fn();
        expect(env.lyricSet).toHaveBeenCalledWith(-0);
    });
});
