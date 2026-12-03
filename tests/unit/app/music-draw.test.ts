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
  // a hand's path: samples every 0.05 s of board time, a held pitch, then a slide down
  const path = (pts: [number, number][], dt = 0.05) => {
    const out: { t: number; p: number }[] = [];
    for (let i = 1; i < pts.length; i++) {
      const [ta, pa] = pts[i - 1]!;
      const [tb, pb] = pts[i]!;
      for (let t = ta; t < tb - 1e-9; t += dt)
        out.push({ t, p: pa + ((pb - pa) * (t - ta)) / (tb - ta) });
    }
    const [tz, pz] = pts[pts.length - 1]!;
    out.push({ t: tz, p: pz });
    return out;
  };
  const round = (p: number) => Math.round(p);

  it('a drop after a cell’s centre leaves no in-between note (B1 ×3 cells, then F♯1)', () => {
    // B1 (35) from 0.1 to 1.3 s, sliding down through A1 (33) to F♯1 (30) inside cell 2, held to 1.9
    const s = path([
      [0.1, 35],
      [1.3, 35],
      [1.55, 30],
      [1.9, 30],
    ]);
    expect(strokeNotes(s, 0.5, round)).toEqual([
      { t0: 0, len: 1.5, pitch: 35 },
      { t0: 1.5, len: 0.5, pitch: 30 },
    ]);
  });
  it('a rise and a fall per cell: every cell has its own pitch, none between', () => {
    const s = path([
      [0.05, 60],
      [0.4, 60],
      [0.6, 67],
      [0.9, 67],
      [1.1, 62],
      [1.45, 62],
    ]);
    expect(strokeNotes(s, 0.5, round).map((n) => n.pitch)).toEqual([60, 67, 62]);
  });
  it('a fast vertical move inside one cell changes that cell, never adds a note', () => {
    // the jump before cell 0's centre: cell 0 takes the new pitch
    const before = [
      { t: 0.1, p: 60 },
      { t: 0.2, p: 60 },
      { t: 0.21, p: 64 },
      { t: 0.22, p: 67 },
      { t: 0.4, p: 67 },
      { t: 0.9, p: 67 },
    ];
    expect(strokeNotes(before, 0.5, round)).toEqual([{ t0: 0, len: 1, pitch: 67 }]);
    // after it: cell 0 keeps its pitch, cell 1 takes the new one
    const after = [
      { t: 0.1, p: 60 },
      { t: 0.3, p: 60 },
      { t: 0.31, p: 64 },
      { t: 0.32, p: 67 },
      { t: 0.9, p: 67 },
    ];
    expect(strokeNotes(after, 0.5, round)).toEqual([
      { t0: 0, len: 0.5, pitch: 60 },
      { t0: 0.5, len: 0.5, pitch: 67 },
    ]);
    // a stroke that stays in one cell: the pitch where it ends
    const still = [
      { t: 0.3, p: 60 },
      { t: 0.31, p: 64 },
      { t: 0.32, p: 67 },
    ];
    expect(strokeNotes(still, 0.5, round)).toEqual([{ t0: 0, len: 0.5, pitch: 67 }]);
  });
  it('a stroke drawn backwards takes the same centre crossings', () => {
    const s = path([
      [0.1, 35],
      [1.3, 35],
      [1.55, 30],
      [1.9, 30],
    ]).reverse();
    expect(strokeNotes(s, 0.5, round).map((n) => n.pitch)).toEqual([35, 30]);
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
