// Phase 2 H3: the Pulse grid, rolls, channel roles (melody-only, Make drums), volume fades and
// Re-strike. Original material only.
import { describe, expect, it } from 'vitest';
import { compile } from '../../../src/core/compiler/compile';
import { jsonEqual } from '../../../src/core/schema';
import type { LevelMoment, Piece, PulseMoment, TuneMoment } from '../../../src/core/types';
import { levelAt } from '../../../src/render/level';
import {
  addChannel,
  addChordBlock,
  addDrums,
  addLevel,
  addRhythm,
  barPattern,
  beatUses,
  chordsFromOf,
  clearRange,
  copyRange,
  cycleHit,
  derive,
  emptySong,
  grownEnd,
  makeDrums,
  music,
  ownBeat,
  pasteRange,
  prepare,
  presetBeat,
  PULSE_ROW,
  removeMoment,
  repeatRange,
  rollHit,
  setChordsFrom,
  setLevel,
  setPulse,
  setPulseGrid,
  setRhythmUntil,
  setTuneStrike,
  useBeat,
  type Music,
} from '../../../src/app/music';
import { EXAMPLES, loadExample } from './helpers';

const step = (r: Piece | { piece: Piece }): Music => music('format' in r ? r : r.piece);
const BEAT = 60 / 84;
const BAR = BEAT * 4;
const S16 = BAR / 16;
const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** Hit times (in 16ths, from 0) of pool voice i. */
function hits(mu: Music, i: number): number[] {
  return (mu.score.voices[i].pulse ?? []).filter((r) => r.hit).map((r) => r3(r.t / S16));
}
const pulseOf = (mu: Music, id: string) => mu.piece.moments.find((m) => m.id === id) as PulseMoment;

/** An empty 84 bpm song with a Pad (3 lines… its kind's) following a D chord over 8 bars. */
function padSong(): Music {
  let mu = music(emptySong(true));
  mu = step(addChannel(mu, 'pad'));
  return step(addChordBlock(mu, 'song', 0, 'D'));
}

describe('a grid Pulse on a chord channel', () => {
  it('a rhythm of 1½, ½ and 2 beats, varied over 8 bars with 4 patterns', () => {
    let mu = padSong();
    const r = addRhythm(mu, 'Pad', 0, 2 * BAR);
    mu = step(r);
    const id = r.id;
    const ref = { part: 'Pad', pulse: id };
    mu = step(setRhythmUntil(mu, id, 8 * BAR));
    // pattern A: clear the default eighths, then cells 1, 7, 9 (1½ + ½ + 2 beats)
    for (const c of [0, 2, 4, 6, 8, 10, 12, 14]) mu = step(cycleHit(mu, ref, 'A', '', c)); // → off
    expect(pulseOf(mu, id).beat!.patterns.A.rows[PULSE_ROW].every((x) => x === 0)).toBe(true);
    for (const c of [0, 6, 8]) mu = step(cycleHit(mu, ref, 'A', '', c));
    // the bars cycle: 1 stored bar plays over all 8
    const pad = mu.piece.voices.findIndex((v) => v.part === 'Pad');
    expect(hits(mu, pad).slice(0, 6)).toEqual([0, 6, 8, 16, 22, 24]);
    // bars 3, 5 and 8 of their own, each changed
    const b = ownBeat(mu, ref, 2, 2);
    mu = step(b);
    mu = step(cycleHit(mu, ref, b.id, '', 12));
    const c = ownBeat(mu, ref, 4, 4);
    mu = step(c);
    mu = step(cycleHit(mu, ref, c.id, '', 14));
    const d = ownBeat(mu, ref, 7, 7);
    mu = step(d);
    mu = step(presetBeat(mu, ref, d.id, 'Eighths'));
    const beat = pulseOf(mu, id).beat!;
    expect(beat.bars).toEqual(['A', 'A', b.id, 'A', c.id, 'A', 'A', d.id]);
    expect(Object.keys(beatUses(beat, 8))).toHaveLength(4);
    const all = hits(mu, pad);
    const inBar = (n: number) =>
      all.filter((x) => x >= n * 16 && x < n * 16 + 16).map((x) => x - n * 16);
    expect(inBar(0)).toEqual([0, 6, 8]);
    expect(inBar(2)).toEqual([0, 6, 8, 12]);
    expect(inBar(4)).toEqual([0, 6, 8, 14]);
    expect(inBar(7)).toEqual([0, 2, 4, 6, 8, 10, 12, 14]);
    // accents: loud (1) on a click; the pulse plays them
    expect(pulseOf(mu, id).pattern[0]).toBe(1);
    // derive is idempotent; the song's length doesn't move
    expect(derive(mu.piece)).toBe(mu.piece);
    expect(mu.piece.end.at).toBeCloseTo(8 * BAR, 2);
  });

  it('a click turns a cell on (loud) or off, Shift-click soft; a bar can go silent', () => {
    let mu = padSong();
    const r = addRhythm(mu, 'Pad', 0, 2 * BAR);
    mu = step(r);
    const ref = { part: 'Pad', pulse: r.id };
    const row = () => pulseOf(mu, r.id).beat!.patterns.A.rows[PULSE_ROW];
    mu = step(cycleHit(mu, ref, 'A', '', 1));
    expect(row()[1]).toBe(1);
    mu = step(cycleHit(mu, ref, 'A', '', 1));
    expect(row()[1]).toBe(0);
    mu = step(cycleHit(mu, ref, 'A', '', 1, true));
    expect(row()[1]).toBe(0.6);
    mu = step(cycleHit(mu, ref, 'A', '', 1, true));
    expect(row()[1]).toBe(0);
    mu = step(cycleHit(mu, ref, 'A', '', 1, true));
    mu = step(cycleHit(mu, ref, 'A', '', 1));
    expect(row()[1]).toBe(0);
    mu = step(useBeat(mu, ref, 1, 1, null));
    expect(pulseOf(mu, r.id).beat!.bars).toEqual(['A', null]);
    const pad = mu.piece.voices.findIndex((v) => v.part === 'Pad');
    expect(hits(mu, pad).every((x) => x < 16)).toBe(true);
  });

  it('an old pulse plays unchanged; Grid turns its hits into cells, a Rate turns it back', () => {
    let mu = padSong();
    // an old-style pulse: half-beat steps, accents [1, 0.6], no grid
    const r = addRhythm(mu, 'Pad', 0, 2 * BAR);
    mu = step(r);
    mu = step(setPulse(mu, r.id, { step: BEAT / 2, pattern: [1, 0.6] }));
    expect(pulseOf(mu, r.id).beat).toBeUndefined();
    const before = mu.score;
    expect(derive(mu.piece)).toBe(mu.piece);
    mu = step(setPulseGrid(mu, r.id, true));
    const pm = pulseOf(mu, r.id);
    expect(pm.beat!.bars).toEqual(['A', 'A']);
    expect(pm.beat!.patterns.A.rows[PULSE_ROW]).toEqual(
      Array.from({ length: 16 }, (_, s) => (s % 4 === 0 ? 1 : s % 2 === 0 ? 0.6 : 0)),
    );
    const pad = mu.piece.voices.findIndex((v) => v.part === 'Pad');
    const t = (s: typeof before, i: number) =>
      (s.voices[i].pulse ?? []).filter((x) => x.hit).map((x) => [r3(x.t), x.accent]);
    expect(t(mu.score, pad)).toEqual(t(before, pad));
    mu = step(setPulse(mu, r.id, { step: BEAT }));
    expect(pulseOf(mu, r.id).beat).toBeUndefined();
  });
});

describe('rolls', () => {
  it('an Alt-click splits a drum cell into 2, then 3 hits, then 1', () => {
    let mu = step(addDrums(music(emptySong(true))));
    const hats = mu.piece.voices.findIndex((v) => v.drum === 'hats');
    const vh = mu.piece.voices[hats].id;
    const own = ownBeat(mu, 'Drums', 1, 1);
    mu = step(own);
    // hats hit every eighth: roll the one on step 14 of bar 2, and add a triplet on step 15
    mu = step(rollHit(mu, 'Drums', own.id, vh, 14));
    const bar2 = () => hits(mu, hats).filter((x) => x >= 16 && x < 32);
    expect(bar2().slice(-2)).toEqual([30, 30.5]);
    mu = step(rollHit(mu, 'Drums', own.id, vh, 15));
    expect(mu.piece.drums!.Drums.patterns[own.id].rolls![vh][15]).toBe(2);
    mu = step(rollHit(mu, 'Drums', own.id, vh, 15));
    expect(bar2().slice(-5)).toEqual([30, 30.5, 31, 31.333, 31.667]);
    // bar 1 is unchanged; the pulse steps in sixths of a 16th
    expect(hits(mu, hats).filter((x) => x < 16)).toEqual([0, 2, 4, 6, 8, 10, 12, 14]);
    const p = mu.piece.moments.find(
      (m) => m.type === 'pulse' && JSON.stringify(m.target) === JSON.stringify({ voices: [vh] }),
    ) as PulseMoment;
    expect(p.step).toBeCloseTo(S16 / 6, 6);
    // back to one hit
    mu = step(rollHit(mu, 'Drums', own.id, vh, 14));
    mu = step(rollHit(mu, 'Drums', own.id, vh, 14));
    expect(bar2().filter((x) => x >= 30 && x < 31)).toEqual([30]);
    // a click that turns the cell off drops its roll
    mu = step(cycleHit(mu, 'Drums', own.id, vh, 15));
    mu = step(cycleHit(mu, 'Drums', own.id, vh, 15));
    expect(mu.piece.drums!.Drums.patterns[own.id].rolls).toBeUndefined();
  });

  it('a grid pulse rolls too; an empty cell comes in loud with 2 hits', () => {
    let mu = padSong();
    const r = addRhythm(mu, 'Pad', 0, BAR);
    mu = step(r);
    mu = step(rollHit(mu, { part: 'Pad', pulse: r.id }, 'A', '', 3));
    const pad = mu.piece.voices.findIndex((v) => v.part === 'Pad');
    expect(hits(mu, pad).filter((x) => x >= 2 && x < 5)).toEqual([2, 3, 3.5, 4]);
  });
});

describe('channel roles', () => {
  /** An older piece: a 3-line Keys part with a chord, a one-line Lead with a tune, a one-line Kick. */
  function older(): Piece {
    const p = emptySong(true);
    const v = (id: string, part: string, timbre: string): Piece['voices'][number] => ({
      id,
      part,
      timbre,
      pan: 0,
      gain: 1,
      range: [36, 96],
    });
    p.voices = [v('a', 'Keys', 'epiano'), v('b', 'Keys', 'epiano'), v('c', 'Keys', 'epiano')];
    p.voices.push(v('d', 'Lead', 'flute'), v('e', 'Kick', 'kick'));
    p.moments = [
      {
        id: 'ch0001',
        type: 'chord',
        at: 0,
        target: { part: 'Keys' },
        notes: { kind: 'chord', symbol: 'I' },
      },
      {
        id: 'tu0001',
        type: 'tune',
        at: 0,
        target: { part: 'Lead' },
        notes: [
          { pitch: 74, len: BEAT },
          { pitch: 74, len: BEAT },
          { pitch: 76, len: 2 * BEAT },
        ],
      },
      {
        id: 'pu0001',
        type: 'pulse',
        at: 0,
        until: 4 * BAR,
        target: { part: 'Kick' },
        step: BEAT,
        pattern: [0.9],
        decay: 0.2,
        floor: 0,
        mode: 'together',
      },
    ] as Piece['moments'];
    return p;
  }

  it('a one-line channel without chords reads as melody-only; Song chords skip it', () => {
    let mu = music(older());
    const role = (part: string) => mu.model.channels.find((c) => c.part === part)!.melody;
    expect([role('Keys'), role('Lead'), role('Kick')]).toEqual([false, true, true]);
    // nothing stored: it sounds the same
    expect(JSON.stringify(mu.score.voices)).toBe(JSON.stringify(compile(older()).voices));
    mu = step(addChordBlock(mu, 'song', 2 * BAR, 'IV'));
    const touched = mu.piece.moments.filter((m) => m.type === 'chord' && m.at > 0);
    expect(touched.every((m) => JSON.stringify(m.target) !== JSON.stringify({ part: 'Lead' })));
    expect(touched.every((m) => JSON.stringify(m.target) !== JSON.stringify({ part: 'Kick' })));
    expect(role('Lead')).toBe(true);
  });

  it('+ Channel Bass (one line, no chords yet) and Chords from Song still follow the Song', () => {
    let mu = music(emptySong(true));
    mu = step(addChannel(mu, 'bass'));
    expect(mu.model.channels[0].melody).toBe(false);
    expect(mu.model.strips[0].follows).toEqual(['Bass']);
    mu = music(older());
    mu = step(setChordsFrom(mu, 'Lead', 'song'));
    expect(chordsFromOf(mu, 'Lead')).toBe('song');
  });

  it('a chord on every line keeps a one-line channel on the chords', () => {
    const p = older();
    (p.moments[0] as { target?: unknown }).target = 'all';
    const mu = music(p);
    expect(mu.model.channels.find((c) => c.part === 'Lead')!.melody).toBe(false);
  });

  it('Make drums: Kick and a two-line Clap become one kit, each keeping its sound and name', () => {
    const p = older();
    p.voices.push(
      { id: 'f', part: 'Clap', timbre: 'skin', pan: 0, gain: 0.8, range: [40, 70] },
      { id: 'g', part: 'Clap', timbre: 'wires', pan: 0.2, gain: 0.5, range: [40, 80] },
    );
    p.moments.push(
      {
        id: 'ch0003',
        type: 'chord',
        at: 0,
        target: { part: 'Kick' },
        notes: { kind: 'pitches', pitches: [36] },
      } as Piece['moments'][number],
      {
        id: 'ch0002',
        type: 'chord',
        at: 0,
        target: { part: 'Clap' },
        notes: { kind: 'pitches', pitches: [55, 67] },
      } as Piece['moments'][number],
      {
        id: 'pu0002',
        type: 'pulse',
        at: BEAT,
        until: 4 * BAR,
        target: { part: 'Clap' },
        step: 2 * BEAT,
        pattern: [0.8],
        decay: 0.15,
        floor: 0,
        mode: 'together',
      } as PulseMoment,
      {
        id: 'lv0001',
        type: 'level',
        at: 2 * BAR,
        target: { part: 'Kick' },
        gain: 0.5,
        over: 0,
      } as LevelMoment,
    );
    p.end = { ...p.end, at: 4 * BAR };
    const mu0 = music(p);
    const was = (id: string) =>
      hits(
        mu0,
        mu0.piece.voices.findIndex((v) => v.id === id),
      );
    const made = makeDrums(mu0, ['Kick', 'Clap']);
    const mu = step(made);
    expect(made.id).toBe('Drums');
    const kit = mu.piece.voices.filter((v) => v.part === 'Drums');
    expect(kit.map((v) => [v.name, v.timbre, v.drum])).toEqual([
      ['Kick', 'kick', 'kick'],
      ['Clap', 'skin', 'snare'],
      ['Clap 2', 'wires', 'snare'],
    ]);
    expect(mu.model.channels.find((c) => c.part === 'Drums')!.drum).toBe(true);
    const now = (id: string) =>
      hits(
        mu,
        mu.piece.voices.findIndex((v) => v.id === id),
      );
    for (const id of ['e', 'f', 'g']) {
      expect(was(id).length, id).toBeGreaterThan(3);
      expect(now(id), id).toEqual(was(id));
    }
    // Kick's own decay kept; its level now targets its line
    expect(mu.piece.drums!.Drums.decay!.e).toBeCloseTo(0.2, 3);
    expect(mu.piece.moments.find((m) => m.id === 'lv0001')!.target).toEqual({ voices: ['e'] });
    // the old channels' pulses and chords are gone; every bar shares one pattern
    expect(mu.piece.moments.some((m) => ['pu0001', 'ch0002', 'ch0003'].includes(m.id))).toBe(false);
    expect(mu.piece.drums!.Drums.bars).toEqual(['A', 'A', 'A', 'A']);
    expect(derive(mu.piece)).toBe(mu.piece);
  });

  it('Make drums on empty channels: one empty pattern on every bar', () => {
    const p = older();
    p.moments = p.moments.filter((m) => m.type !== 'pulse');
    const mu = step(makeDrums(music(p), ['Kick']));
    expect(mu.piece.drums!.Drums.bars.every((b) => b === 'A')).toBe(true);
    expect(barPattern(mu.piece.drums!.Drums, 0, false)).toBe('A');
  });
});

describe('volume ramps', () => {
  it('Fade in: one point ramps from silence; the jump is derived and hidden', () => {
    let mu = padSong();
    const lv = addLevel(mu, 'Pad', BAR, 1);
    mu = step(lv);
    mu = step(setLevel(mu, lv.id, { over: 4 * BEAT, from: 0 }));
    const jumps = mu.piece.moments.filter((m) => m.type === 'level' && m.fromOf === lv.id);
    expect(jumps).toHaveLength(1);
    expect(mu.piece.moments.indexOf(jumps[0])).toBe(
      mu.piece.moments.findIndex((m) => m.id === lv.id) - 1,
    );
    expect(mu.model.rows.get('Pad')!.level.map((m) => m.id)).toEqual([lv.id]);
    const pad = mu.piece.voices.findIndex((v) => v.part === 'Pad');
    const v = mu.score.voices[pad];
    expect(levelAt(v, BAR - 0.1)).toBeCloseTo(1, 2);
    expect(levelAt(v, BAR + 0.01)).toBeLessThan(0.05);
    expect(levelAt(v, BAR + 2 * BEAT)).toBeGreaterThan(0.2);
    expect(levelAt(v, BAR + 2 * BEAT)).toBeLessThan(0.8);
    expect(levelAt(v, BAR + 4 * BEAT + 0.05)).toBeCloseTo(1, 2);
    expect(derive(mu.piece)).toBe(mu.piece);
    // the jump follows its point, and goes with it
    mu = step(setLevel(mu, lv.id, { at: 2 * BAR }));
    expect(mu.piece.moments.find((m) => m.type === 'level' && m.fromOf)!.at).toBeCloseTo(
      2 * BAR,
      3,
    );
    mu = step(setLevel(mu, lv.id, { from: null }));
    expect(mu.piece.moments.some((m) => m.type === 'level' && m.fromOf)).toBe(false);
    mu = step(setLevel(mu, lv.id, { from: 0.25 }));
    mu = step(removeMoment(mu, lv.id));
    expect(mu.piece.moments.some((m) => m.type === 'level')).toBe(false);
  });

  it('an exact At moves the point to the millisecond; a fade at the end never grows the song', () => {
    let mu = padSong();
    const end = mu.piece.end.at!;
    const lv = addLevel(mu, 'Pad', end - BAR, 0);
    mu = step(lv);
    const at = 7 * BAR + 3.5 * BEAT; // bar 8, beat 4.5
    mu = step(setLevel(mu, lv.id, { at }));
    expect(mu.piece.moments.find((m) => m.id === lv.id)!.at).toBeCloseTo(at, 3);
    const before = mu.piece;
    const after = derive({
      ...before,
      moments: before.moments.map((m) => (m.id === lv.id ? { ...m, from: 1 } : m)),
    } as Piece);
    expect(grownEnd(before, after)).toBeNull();
  });
});

describe('Re-strike', () => {
  it('repeated notes re-strike by default; Hold turns it off, copies follow', () => {
    const p = emptySong(true);
    p.voices = [{ id: 'm', part: 'Lead', timbre: 'pluck', pan: 0, gain: 1, range: [48, 96] }];
    p.moments = [
      {
        id: 'tu0001',
        type: 'tune',
        at: 0,
        target: { part: 'Lead' },
        notes: [
          { pitch: 72, len: BEAT },
          { pitch: 72, len: BEAT },
          { pitch: 72, len: BEAT },
        ],
      } as TuneMoment,
    ];
    let mu = music(p);
    const re = (m: Music) => (m.score.voices[0].pulse ?? []).filter((r) => r.restrike).length;
    expect(re(mu)).toBe(2);
    mu = step(setTuneStrike(mu, 'tu0001', false));
    expect((mu.piece.moments[0] as TuneMoment).strike).toBe(false);
    expect(re(mu)).toBe(0);
    mu = step(setTuneStrike(mu, 'tu0001', true));
    expect((mu.piece.moments[0] as TuneMoment).strike).toBeUndefined();
    expect(re(mu)).toBe(2);
  });
});

describe('older pieces', () => {
  it('every bundled piece derives to itself and compiles as before', () => {
    for (const rel of EXAMPLES) {
      const p = loadExample(rel);
      const q = prepare(p).piece;
      expect(jsonEqual(q.moments, p.moments), rel).toBe(true);
    }
  });
});

describe('channel spans carry grid pulses, rolls and fades (with H2)', () => {
  /** Pad with a 4-bar grid Pulse: bars A, B, A, C (B: a roll on cell 5, C: cell 13). */
  function gridSong(): { mu: Music; id: string } {
    let mu = padSong();
    const r = addRhythm(mu, 'Pad', 0, 4 * BAR);
    mu = step(r);
    const ref = { part: 'Pad', pulse: r.id };
    const b = ownBeat(mu, ref, 1, 1);
    mu = step(b);
    mu = step(rollHit(mu, ref, b.id, '', 5));
    const c = ownBeat(mu, ref, 3, 3);
    mu = step(c);
    mu = step(cycleHit(mu, ref, c.id, '', 13));
    return { mu, id: r.id };
  }
  // hit times to 0.01 of a 16th (a split region's start is stored to the ms)
  const r2 = (x: number) => Math.round(x * 100) / 100;
  const padHits = (mu: Music) =>
    hits(
      mu,
      mu.piece.voices.findIndex((v) => v.part === 'Pad'),
    ).map(r2);
  const inBar = (mu: Music, n: number) =>
    padHits(mu)
      .filter((x) => x >= n * 16 - 0.01 && x < n * 16 + 16 - 0.01)
      .map((x) => r2(x - n * 16));
  const pulses = (mu: Music) =>
    mu.piece.moments.filter((m): m is PulseMoment => m.type === 'pulse' && !!m.beat);

  it('copy bar 2 of a grid Pulse on its channel and paste it over bar 4', () => {
    const { mu: mu0 } = gridSong();
    const bar2 = inBar(mu0, 1);
    expect(bar2).toContain(5.5); // the roll
    expect(inBar(mu0, 3)).toContain(13);
    const clip = copyRange(mu0, BAR, 2 * BAR, 'Pad');
    expect(clip.moments).toHaveLength(1);
    const mu = step(pasteRange(mu0, 3 * BAR, 4 * BAR, clip, 'Pad'));
    // bar 4 now plays bar 2's cells, roll included; bars 1–3 are as they were
    expect(inBar(mu, 3)).toEqual(bar2);
    for (const n of [0, 1, 2]) expect(inBar(mu, n)).toEqual(inBar(mu0, n));
    // one Pulse again, its grid joined: bars 2 and 4 share a pattern
    const ps = pulses(mu);
    expect(ps).toHaveLength(1);
    expect(ps[0]!.beat!.bars[3]).toBe(ps[0]!.beat!.bars[1]);
    expect(derive(mu.piece)).toBe(mu.piece);
  });

  it('a channel repeat and clear keep every other bar’s cells', () => {
    const { mu: mu0 } = gridSong();
    // repeat bar 2 over bar 3
    const mu = step(repeatRange(mu0, BAR, 2 * BAR, 'Pad'));
    expect(inBar(mu, 2)).toEqual(inBar(mu0, 1));
    expect(inBar(mu, 3)).toEqual(inBar(mu0, 3));
    expect(inBar(mu, 0)).toEqual(inBar(mu0, 0));
    // clear bar 2: silent there, bars 3 and 4 still right (the tail's grid moved with it)
    const cl = step(clearRange(mu, BAR, 2 * BAR, 'Pad'));
    expect(inBar(cl, 1)).toEqual([]);
    expect(inBar(cl, 2)).toEqual(inBar(mu0, 1));
    expect(inBar(cl, 3)).toEqual(inBar(mu0, 3));
  });

  it('a fade in travels with its point; a mid-bar cut keeps the cells in place', () => {
    let { mu } = gridSong();
    const lv = addLevel(mu, 'Pad', BAR, 1);
    mu = step(lv);
    mu = step(setLevel(mu, lv.id, { from: 0, over: 2 * BEAT }));
    const clip = copyRange(mu, BAR, 2 * BAR, 'Pad');
    expect(clip.moments.some((c) => c.m.type === 'level' && c.m.fromOf)).toBe(false);
    mu = step(pasteRange(mu, 2 * BAR, 3 * BAR, clip, 'Pad'));
    const levels = mu.piece.moments.filter((m): m is LevelMoment => m.type === 'level');
    const points = levels.filter((m) => m.fromOf === undefined);
    expect(points.map((m) => r3(m.at / BAR))).toEqual([1, 2]);
    expect(points.every((m) => m.from === 0)).toBe(true);
    expect(levels.filter((m) => m.fromOf !== undefined)).toHaveLength(2);
    // clearing beats 2–3 of bar 1 splits the Pulse mid-bar; later cells stay where they were
    const before = padHits(mu).filter((x) => x >= 12);
    const cut = step(clearRange(mu, BEAT, 3 * BEAT, 'Pad'));
    expect(padHits(cut).filter((x) => x >= 12)).toEqual(before);
    expect(padHits(cut).filter((x) => x >= 4 && x < 12)).toEqual([]);
  });
});
