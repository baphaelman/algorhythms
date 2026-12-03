import { describe, expect, it } from 'vitest';
import { emptySong } from '../../../src/app/music';
import { snapT } from '../../../src/app/ui/music/snap';
import { strokeNotes } from '../../../src/app/ui/music/stroke';

describe('Draw: a stroke to notes', () => {
  it('one note per cell at the pitch the pointer left it with; equal neighbours join', () => {
    const samples = [
      { t: 0.05, p: 60.2 },
      { t: 0.4, p: 61.6 },
      { t: 0.6, p: 62.1 },
      { t: 0.9, p: 61.9 },
      { t: 1.2, p: 64.4 },
    ];
    expect(strokeNotes(samples, 0.5, (p) => Math.round(p))).toEqual(
      [
        { t0: 0, len: 0.5, pitch: 62 },
        { t0: 0.5, len: 0.5, pitch: 62 },
        { t0: 1, len: 0.5, pitch: 64 },
      ].reduce<{ t0: number; len: number; pitch: number }[]>((out, n) => {
        const prev = out[out.length - 1];
        if (prev && prev.pitch === n.pitch) prev.len += n.len;
        else out.push({ ...n });
        return out;
      }, []),
    );
  });
  it('a click is one cell', () => {
    expect(strokeNotes([{ t: 1.3, p: 70 }], 0.5, (p) => p)).toEqual([
      { t0: 1, len: 0.5, pitch: 70 },
    ]);
  });
});

describe('snapping on the board', () => {
  it('with a tempo: to the beat, half-beats zoomed in; Alt is free', () => {
    const p = emptySong(true); // 84 bpm
    const beat = 60 / 84;
    expect(snapT(p, beat * 2.3, { pps: 20, window: 60 })).toBeCloseTo(beat * 2, 6);
    expect(snapT(p, beat * 2.4, { pps: 80, window: 10 })).toBeCloseTo(beat * 2.5, 6);
    expect(snapT(p, 1.234, { pps: 80, window: 10 }, { alt: true })).toBe(1.234);
  });
  it('without a tempo: to another moment within 8 px, else 0.05 s', () => {
    const p = emptySong(false);
    p.moments = [{ id: 'm1', type: 'level', at: 5.31, gain: 1, over: 0.5 }];
    expect(snapT(p, 5.4, { pps: 50, window: 24 })).toBe(5.31);
    expect(snapT(p, 5.6, { pps: 50, window: 24 })).toBe(5.6);
    expect(snapT(p, 5.4, { pps: 50, window: 24 }, { exclude: ['m1'] })).toBe(5.4);
    expect(snapT(p, 23.95, { pps: 50, window: 24 })).toBe(24); // the song's end
  });
});
