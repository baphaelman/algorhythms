// Phase 2 I2: owning a cycling bar, pattern names, painting, Shift for soft, layered drum rows,
// melody-only channels of any line count, the Level slider's top. Original material only.
import { describe, expect, it } from 'vitest';
import { compile } from '../../../src/core/compiler/compile';
import type { Piece, PulseMoment } from '../../../src/core/types';
import {
  addChannel,
  addChordBlock,
  addRhythm,
  barPattern,
  clickedLevel,
  copyName,
  cycleHit,
  drumRows,
  emptySong,
  makeDrums,
  music,
  ownBeat,
  paintHits,
  PULSE_ROW,
  rollHit,
  setRhythmUntil,
  SOFT,
  LOUD,
  type Music,
} from '../../../src/app/music';
import { levelMax } from '../../../src/app/ui/music/RowPanels';

const step = (r: Piece | { piece: Piece }): Music => music('format' in r ? r : r.piece);
const BAR = (60 / 84) * 4;
const pulseOf = (mu: Music, id: string) => mu.piece.moments.find((m) => m.id === id) as PulseMoment;

/** An 84 bpm song: a Pad with a D chord and a grid rhythm over 8 bars. */
function padGrid(): { mu: Music; id: string; ref: { part: string; pulse: string } } {
  let mu = music(emptySong(true));
  mu = step(addChannel(mu, 'pad'));
  mu = step(addChordBlock(mu, 'song', 0, 'D'));
  const r = addRhythm(mu, 'Pad', 0, 2 * BAR);
  mu = step(r);
  mu = step(setRhythmUntil(mu, r.id, 8 * BAR));
  return { mu, id: r.id, ref: { part: 'Pad', pulse: r.id } };
}
/** The pattern each of a grid pulse's bars plays, by content (ids can be reused). */
const bars = (mu: Music, id: string): string[] => {
  const beat = pulseOf(mu, id).beat!;
  return Array.from({ length: 8 }, (_, i) => {
    const pid = barPattern(beat, i, true);
    return pid === null ? '-' : JSON.stringify(beat.patterns[pid]!.rows[PULSE_ROW]);
  });
};

describe('Make this bar its own (N3)', () => {
  it('owning a bar of a cycling pulse changes no other bar', () => {
    const g = padGrid();
    const { id, ref } = g;
    let { mu } = g;
    expect(pulseOf(mu, id).beat!.bars).toHaveLength(1);
    // F2's state: 4 bars stored (A B C D), then the pulse runs to 8 bars, so 5–8 cycle A B C D
    mu = step(setRhythmUntil(mu, id, 4 * BAR));
    // bars 2, 3, 4 of their own, each marked by a different cell: A B C D, cycling
    for (const [bar, cell] of [
      [1, 1],
      [2, 3],
      [3, 5],
    ] as const) {
      const own = ownBeat(mu, ref, bar, bar);
      mu = step(own);
      mu = step(cycleHit(mu, ref, own.id, '', cell));
    }
    mu = step(setRhythmUntil(mu, id, 8 * BAR));
    expect(pulseOf(mu, id).beat!.bars).toEqual(['A', 'B', 'C', 'D']);
    const before = bars(mu, id);
    expect(before.slice(4)).toEqual(before.slice(0, 4));
    // own bar 6 (it plays bar 2's pattern): only bar 6 may change, and only once edited
    const own = ownBeat(mu, ref, 5, 5);
    mu = step(own);
    expect(bars(mu, id)).toEqual(before);
    mu = step(cycleHit(mu, ref, own.id, '', 7));
    const after = bars(mu, id);
    after.forEach((b, i) => (i === 5 ? expect(b).not.toBe(before[i]) : expect(b).toBe(before[i])));
    // bars 7 and 8 still play the patterns of bars 3 and 4
    expect(after[6]).toBe(before[2]);
    expect(after[7]).toBe(before[3]);
  });

  it('copies are named after their source with the next free number', () => {
    expect(copyName('Main', ['Main'])).toBe('Main 2');
    expect(copyName('Main 4', ['Main', 'Main 2', 'Main 4'])).toBe('Main 3');
    expect(copyName('Main 4 5', ['Main'])).toBe('Main 2');
    expect(copyName('', [])).toBe('Beat 2');
    const g = padGrid();
    const { ref } = g;
    let { mu } = g;
    const a = ownBeat(mu, ref, 1, 1);
    mu = step(a);
    const b = ownBeat(mu, ref, 2, 2);
    mu = step(b);
    const pats = pulseOf(mu, ref.pulse).beat!.patterns;
    expect([a.id, b.id]).toEqual(['B', 'C']);
    expect(pats[b.id]!.name).not.toMatch(/\d+ \d+/);
    expect(new Set(Object.values(pats).map((p) => p.name)).size).toBe(3);
  });
});

describe('grid clicks and painting (blocker 6)', () => {
  it('a click turns a hit off in one click; Shift-click sets soft', () => {
    const g = padGrid();
    const { ref } = g;
    let { mu } = g;
    const row = () => pulseOf(mu, ref.pulse).beat!.patterns.A!.rows[PULSE_ROW]!;
    expect(row()[0]).toBeGreaterThan(0);
    mu = step(cycleHit(mu, ref, 'A', '', 0));
    expect(row()[0]).toBe(0);
    mu = step(cycleHit(mu, ref, 'A', '', 0, true));
    expect(row()[0]).toBe(SOFT.pulse);
    mu = step(cycleHit(mu, ref, 'A', '', 0));
    expect(row()[0]).toBe(0);
    mu = step(cycleHit(mu, ref, 'A', '', 0));
    expect(row()[0]).toBe(LOUD.pulse);
  });

  it('a drag paints the first cell’s new state over every cell it crosses', () => {
    const g = padGrid();
    const { ref } = g;
    let { mu } = g;
    const row = () => pulseOf(mu, ref.pulse).beat!.patterns.A!.rows[PULSE_ROW]!;
    // cell 1 is empty: the drag turns cells 1..6 on, loud (0, 2, 4, 6 already sounded)
    const on = clickedLevel(mu.piece, ref, 'A', '', 1);
    expect(on).toBe(LOUD.pulse);
    const cells = [1, 2, 3, 4, 5, 6].map((i) => ({ pid: 'A', i }));
    mu = step(paintHits(mu, ref, '', cells, on));
    expect(row().slice(0, 8)).toEqual([row()[0], 1, 1, 1, 1, 1, 1, 0]);
    // from a sounding cell: the drag clears; a rolled cell loses its roll
    mu = step(rollHit(mu, ref, 'A', '', 3));
    const off = clickedLevel(mu.piece, ref, 'A', '', 2);
    expect(off).toBe(0);
    mu = step(paintHits(mu, ref, '', cells, off));
    expect(row().slice(1, 7)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(pulseOf(mu, ref.pulse).beat!.patterns.A!.rolls).toBeUndefined();
    // Shift-drag paints soft
    const soft = clickedLevel(mu.piece, ref, 'A', '', 1, true);
    mu = step(paintHits(mu, ref, '', cells.slice(0, 2), soft));
    expect(row().slice(1, 3)).toEqual([SOFT.pulse, SOFT.pulse]);
  });
});

describe('layered drum lines (blocker 6)', () => {
  /** A 4-bar song: a one-line Kick and a two-line Clap (skin and wires), both on pulses. */
  function kitSong(clapSame = true): Piece {
    const p = emptySong(true);
    const v = (id: string, part: string, timbre: string): Piece['voices'][number] => ({
      id,
      part,
      timbre,
      pan: 0,
      gain: 1,
      range: [36, 80],
    });
    p.voices = [v('k', 'Kick', 'kick'), v('s', 'Clap', 'skin'), v('w', 'Clap', 'wires')];
    const pulse = (id: string, target: unknown, at: number, st: number): PulseMoment =>
      ({
        id,
        type: 'pulse',
        at,
        until: 4 * BAR,
        target,
        step: st,
        pattern: [0.8],
        decay: 0.15,
        floor: 0,
        mode: 'together',
      }) as PulseMoment;
    p.moments = [
      {
        id: 'c1',
        type: 'chord',
        at: 0,
        target: { part: 'Kick' },
        notes: { kind: 'pitches', pitches: [36] },
      },
      {
        id: 'c2',
        type: 'chord',
        at: 0,
        target: { part: 'Clap' },
        notes: { kind: 'pitches', pitches: [55, 67] },
      },
      pulse('p1', { part: 'Kick' }, 0, BAR / 4),
      clapSame
        ? pulse('p2', { part: 'Clap' }, BAR / 4, BAR / 2)
        : pulse('p2', { voices: ['s'] }, BAR / 4, BAR / 2),
    ] as Piece['moments'];
    p.end = { ...p.end, at: 4 * BAR };
    return p;
  }

  it('Make drums keeps a channel’s lines that hit together as one row; an edit writes both', () => {
    let mu = step(makeDrums(music(kitSong()), ['Kick', 'Clap']));
    const dp = () => mu.piece.drums!.Drums!;
    expect(dp().layers).toEqual({ w: 's' });
    expect(drumRows(dp(), ['k', 's', 'w'])).toEqual([['k'], ['s', 'w']]);
    const pid = dp().bars[0]!;
    // one click on the row's cell 0 (empty on the clap): both lines take it
    mu = step(cycleHit(mu, 'Drums', pid, 's', 0));
    expect([dp().patterns[pid]!.rows.s![0], dp().patterns[pid]!.rows.w![0]]).toEqual([0.8, 0.8]);
    mu = step(
      paintHits(
        mu,
        'Drums',
        'w',
        [
          { pid, i: 1 },
          { pid, i: 2 },
        ],
        SOFT.drum,
      ),
    );
    expect(dp().patterns[pid]!.rows.s!.slice(0, 3)).toEqual([0.8, 0.4, 0.4]);
    expect(dp().patterns[pid]!.rows.w!.slice(0, 3)).toEqual([0.8, 0.4, 0.4]);
    mu = step(rollHit(mu, 'Drums', pid, 's', 2));
    expect(dp().patterns[pid]!.rolls).toEqual({
      s: expect.arrayContaining([2]),
      w: expect.arrayContaining([2]),
    });
    expect(drumRows(dp(), ['k', 's', 'w'])).toEqual([['k'], ['s', 'w']]);
    // both lines sound every hit
    const hitsOf = (id: string) =>
      (mu.score.voices[mu.piece.voices.findIndex((v) => v.id === id)]!.pulse ?? []).filter(
        (h) => h.hit,
      ).length;
    expect(hitsOf('s')).toBe(hitsOf('w'));
  });

  it('lines that played differently stay rows of their own; a layer that drifted shows alone', () => {
    const mu = step(makeDrums(music(kitSong(false)), ['Kick', 'Clap']));
    const dp = mu.piece.drums!.Drums!;
    expect(dp.layers).toBeUndefined();
    expect(drumRows(dp, ['k', 's', 'w'])).toEqual([['k'], ['s'], ['w']]);
    const drift = structuredClone(dp);
    drift.layers = { w: 's' };
    drift.patterns[drift.bars[0]!]!.rows.s![0] = 0.8;
    expect(drumRows(drift, ['k', 's', 'w'])).toEqual([['k'], ['s'], ['w']]);
  });
});

describe('melody-only channels of any line count (N8)', () => {
  it('a two-line channel no chord touches doesn’t take new Song chords; old pieces compile the same', () => {
    const p = emptySong(true);
    const v = (id: string, part: string): Piece['voices'][number] => ({
      id,
      part,
      timbre: 'skin',
      pan: 0,
      gain: 1,
      range: [40, 80],
    });
    p.voices = [v('a', 'Clap'), v('b', 'Clap'), { ...v('c', 'Keys'), timbre: 'epiano' }];
    p.voices[2]!.melody = false;
    const before = JSON.stringify(compile(p).voices);
    let mu = music(p);
    expect(mu.model.channels.find((c) => c.part === 'Clap')!.melody).toBe(true);
    expect(JSON.stringify(mu.score.voices)).toBe(before);
    mu = step(addChordBlock(mu, 'song', 0, 'I'));
    const chords = mu.piece.moments.filter((m) => m.type === 'chord');
    expect(chords.length).toBeGreaterThan(0);
    for (const m of chords) expect(JSON.stringify(m.target)).not.toContain('Clap"}');
    const clap = mu.piece.voices.findIndex((x) => x.part === 'Clap');
    expect(mu.score.voices[clap]!.segments.every((s) => !Number.isFinite(s.p0))).toBe(true);
  });
});

describe('the Level slider’s top (N10)', () => {
  it('covers the loudest stored gain', () => {
    expect(levelMax([1, 0.5])).toBe(3);
    expect(levelMax([3.4, 0.6])).toBe(3.4);
    expect(levelMax([3.41])).toBe(3.45);
  });
});
