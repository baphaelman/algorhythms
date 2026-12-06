import { describe, expect, it, vi } from 'vitest';

// The store needs a few browser globals and the audio module; stub them before importing it.
vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>;
  g.window = globalThis;
  g.document = { title: '', querySelector: () => null };
  g.location = { hash: '', pathname: '/', search: '' };
  g.history = { replaceState: () => undefined };
  g.requestAnimationFrame = (cb: (t: number) => void) => {
    cb(0);
    return 0;
  };
});
vi.mock('../../../src/app/audio', () => {
  const ok = () => Promise.resolve({});
  return {
    configureAudio: () => undefined,
    getEngine: () => null,
    loadAudio: ok,
    loopAudio: ok,
    mixAudio: ok,
    primeAudio: ok,
    resumeAudio: () => undefined,
    swapAudio: ok,
    whenReady: ok,
  };
});

// T1: the echo follows the tempo; a new Pulse starts at decay 0.5, floor 0.3.
import { edit, undo } from '../../../src/app/editor/history';
import { retimeDelay, snapDelayToBeat } from '../../../src/app/editor/mix-edit';
import { textureMoment } from '../../../src/app/editor/rows';
import { addRhythm, emptySong, music, setTempo, setTempoOn } from '../../../src/app/music';
import { loadPiece, usePlayer } from '../../../src/app/store';
import type { Piece } from '../../../src/core/types';

const withDelay = (p: Piece, time: number): Piece => ({
  ...p,
  mix: { ...p.mix, delay: { ...p.mix.delay, time } },
});

describe('retimeDelay / snapDelayToBeat', () => {
  it('keeps the beats; a note value lands exactly', () => {
    expect(retimeDelay(0.703, 64, 72)).toBe(0.625); // dotted 1/8
    expect(retimeDelay(0.5, 120, 60)).toBe(1); // 1/4
    expect(retimeDelay(0.4, 100, 80)).toBe(0.5); // off the note values: scaled
    expect(retimeDelay(0.41, 100, 80)).toBe(0.5125);
    expect(retimeDelay(0.41, 90, 90)).toBe(0.41);
  });
  it('clamps at the control range', () => {
    expect(retimeDelay(1.5, 60, 30)).toBe(2);
    expect(retimeDelay(0.03, 240, 30 * 12)).toBe(0.02);
  });
  it('snaps to the nearest note value in range', () => {
    expect(snapDelayToBeat(0.375, 84)).toBeCloseTo(0.357143, 6); // 1/8 at 84
    expect(snapDelayToBeat(0.6, 100)).toBe(0.6); // 1/4 at 100
    expect(snapDelayToBeat(1.9, 30)).toBe(2); // 1/16 … 1/2 are 0.5–4 s: only 1/16, 1/8, … ≤ 2 s
    expect(snapDelayToBeat(0.05, 30)).toBe(0.5);
  });
});

describe('song tempo edits', () => {
  it('a tempo change scales the delay; tempo on and a new song snap it', () => {
    let p = withDelay(emptySong(true), 0.703);
    p = { ...p, view: { ...p.view, gridBpm: 64 } };
    expect(setTempo(music(p), 72).mix.delay.time).toBe(0.625);
    expect(setTempo(music(p), 64).mix.delay.time).toBe(0.703);
    expect(setTempo(music(p), 30).mix.delay.time).toBe(1.5);
    const free = withDelay(emptySong(false), 0.45);
    const on = setTempoOn(music(free), true);
    expect(on.view.gridBpm).toBe(90);
    expect(on.mix.delay.time).toBeCloseTo(0.5, 6); // 3/4 beat at 90 = 0.5 s
    expect(setTempoOn(music(free), false).mix.delay.time).toBe(0.45);
    expect(emptySong(true).mix.delay.time).toBeCloseTo(30 / 84, 6);
    expect(emptySong(false).mix.delay.time).toBe(0.375);
  });
  it('tempo and delay are one undo step', () => {
    const p = emptySong(true);
    loadPiece(withDelay({ ...p, view: { ...p.view, gridBpm: 64 } }, 0.703));
    edit((p) => setTempo(music(p), 72), 'Tempo');
    const s = usePlayer.getState().piece;
    expect([s.view.gridBpm, s.mix.delay.time]).toEqual([72, 0.625]);
    undo();
    const u = usePlayer.getState().piece;
    expect([u.view.gridBpm, u.mix.delay.time]).toEqual([64, 0.703]);
  });
});

describe('new Pulse defaults', () => {
  it('decay 0.5, floor 0.3', () => {
    const { piece } = addRhythm(music(emptySong(true)), 'Pad', 0, 4);
    const m = piece.moments.find((x) => x.type === 'pulse')!;
    expect(m).toMatchObject({ decay: 0.5, floor: 0.3 });
    const t = textureMoment('pulse', { id: 'x', at: 0, until: 4 }, emptySong(true));
    expect(t).toMatchObject({ decay: 0.5, floor: 0.3 });
  });
});
