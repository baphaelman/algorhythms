// Phase 2 H1: new chords land and plane, the Lines choices, shift labels, and the song's length
// (it grows only when the user sets it or a moment now starts at or past the end).
import { describe, expect, it } from 'vitest';
import { pitchAt } from '../../../src/core/query';
import type { ChordMoment, Piece } from '../../../src/core/types';
import {
  LAND,
  addChannel,
  addChordBlock,
  addChordStep,
  addDrums,
  addRhythm,
  arriveOf,
  barSec,
  blockLabel,
  clearRange,
  copyRange,
  deleteRange,
  emptySong,
  fitEnd,
  grewNotice,
  layStroke,
  lineChoices,
  music,
  pasteRange,
  pickChord,
  repeatRange,
  insertRange,
  setChannelLines,
  setChordsFrom,
  setLength,
  setRhythmUntil,
  shapeStep,
  type Music,
} from '../../../src/app/music';

/** An edit as history applies it: `fitEnd` (history's `followContent`), then prepared. */
const edit = (mu: Music, f: (mu: Music) => Piece | { piece: Piece }): Music => {
  const r = f(mu);
  return music(fitEnd(mu.piece, 'format' in r ? r : r.piece));
};
const chords = (mu: Music) => mu.piece.moments.filter((m) => m.type === 'chord') as ChordMoment[];
/** A song with a tempo (84 bpm, 4 bars) and one chord channel, Pad (4 lines). */
function padSong(bars = 4): Music {
  let mu = music(emptySong(true));
  mu = edit(mu, (x) => setLength(x, bars));
  return edit(mu, (x) => addChannel(x, 'pad'));
}
const padPitches = (mu: Music, t: number) =>
  mu.piece.voices
    .map((v, i) => (v.part === 'Pad' ? pitchAt(mu.score.voices[i], t) : null))
    .filter((p): p is number => p !== null)
    .sort((a, b) => a - b);

describe('new chords land (blocker 5)', () => {
  it('+ on a strip, Own chords and Chords from Song give an explicit Land, 0.35 s, no stagger', () => {
    let mu = padSong();
    // a piece whose default glide would drift for seconds
    mu = music({
      ...mu.piece,
      defaults: {
        ...mu.piece.defaults,
        glide: { ...mu.piece.defaults.glide, length: 3, stagger: 0.8, land: false },
      },
    });
    mu = edit(mu, (x) => addChordStep(x, 'song'));
    mu = edit(mu, (x) => addChordStep(x, 'song'));
    for (const m of chords(mu)) {
      expect(m.glide).toEqual(LAND);
      expect(arriveOf(mu.piece, m)).toBe('land');
    }
    // the matrix keeps it
    const id = mu.model.strips[0].blocks[1].ids[0];
    mu = edit(mu, (x) => pickChord(x, id, 'Am'));
    expect(chords(mu).find((m) => m.id === id)!.glide).toEqual(LAND);
    // Own chords on an empty song starts with a landing tonic
    let o = padSong();
    o = edit(o, (x) => setChordsFrom(x, 'Pad', 'own'));
    expect(chords(o)[0].glide).toEqual(LAND);
    o = edit(o, (x) => addChordStep(x, 'Pad'));
    expect(chords(o).map((m) => m.glide)).toEqual([LAND, LAND]);
  });

  it('existing moments are never changed; a channel joining a Song chord takes its glide', () => {
    let mu = padSong();
    mu = edit(mu, (x) => addChordBlock(x, 'song', 0, 'D'));
    const old = { ...chords(mu)[0], glide: { length: 2, stagger: 1 } };
    mu = music({ ...mu.piece, moments: [old] });
    mu = edit(mu, (x) => addChordStep(x, 'song'));
    expect(chords(mu)[0].glide).toEqual({ length: 2, stagger: 1 });
    mu = edit(mu, (x) => addChannel(x, 'keys'));
    const keys = chords(mu).filter((m) => (m.target as { part: string }).part === 'Keys');
    expect(keys.map((m) => m.glide)).toEqual([{ length: 2, stagger: 1 }, LAND]);
  });

  it('a chord pasted into an empty strip lands', () => {
    let mu = padSong();
    mu = edit(mu, (x) => addChordBlock(x, 'song', 0, 'G'));
    mu = music({ ...mu.piece, moments: chords(mu).map((m) => ({ ...m, glide: { length: 3 } })) });
    const bar = barSec(mu.piece);
    const clip = copyRange(mu, 0, bar);
    mu = edit(mu, (x) => clearRange(x, 0, bar));
    expect(chords(mu)).toHaveLength(0);
    mu = edit(mu, (x) => pasteRange(x, 2 * bar, 3 * bar, clip));
    expect(chords(mu)[0].glide).toEqual(LAND);
    // a strip that has chords keeps the copy's own arrival
    mu = edit(mu, (x) => pasteRange(x, 0, bar, clip));
    expect(chords(mu).find((m) => m.at === 0)!.glide).toEqual({ length: 3 });
  });
});

describe('planing (blocker 6)', () => {
  it('a new chord is voiced nearest the one before it: Bm → Am slides down a step', () => {
    let mu = padSong();
    mu = edit(mu, (x) => addChordBlock(x, 'song', 0, 'Bm'));
    mu = edit(mu, (x) => addChordStep(x, 'song'));
    const id = mu.model.strips[0].blocks[1].ids[0];
    mu = edit(mu, (x) => pickChord(x, id, 'Am'));
    expect(chords(mu).map((m) => m.voicing)).toEqual(['close', 'nearest']);
    const bar = barSec(mu.piece);
    const bm = padPitches(mu, bar - 0.5);
    const am = padPitches(mu, bar + 0.5);
    expect(bm).toHaveLength(4);
    expect(am).toHaveLength(4);
    // every line steps down a tone or a semitone, and every chord tone sounds
    bm.forEach((p, i) => expect([1, 2]).toContain(p - am[i]));
    expect(new Set(am.map((p) => p % 12))).toEqual(new Set([9, 0, 4]));
  });

  it('a shift block is labelled with the chord it lands on', () => {
    let mu = padSong();
    mu = edit(mu, (x) => addChordBlock(x, 'song', 0, 'Bm'));
    mu = edit(mu, (x) => addChordStep(x, 'song'));
    const id = mu.model.strips[0].blocks[1].ids[0];
    mu = edit(mu, (x) => shapeStep(x, id, 'down'));
    const b = mu.model.strips[0].blocks[1];
    expect(b.m.type).toBe('shift');
    // D major: B D F♯ a scale step down is A C♯ E (named with its lowest note, as voiced)
    expect(blockLabel(mu.score, b.m)).toMatch(/^A(\/(C♯|E))?$/);
  });
});

describe('Lines', () => {
  it('offers 1 to 8, or the channel line count when lower; a new chord sounds on every line', () => {
    let mu = padSong();
    mu = edit(mu, (x) => setChannelLines(x, 'Pad', 1));
    mu = edit(mu, (x) => addChordStep(x, 'song'));
    const id = mu.model.strips[0].blocks[0].ids[0];
    expect(lineChoices(mu, id)).toEqual([1, 2, 3, 4, 5]);
    expect(chords(mu)[0].count).toBe(5);
    expect(padPitches(mu, 1)).toHaveLength(5);
    for (let i = 0; i < 6; i++) mu = edit(mu, (x) => setChannelLines(x, 'Pad', 1));
    expect(lineChoices(mu, id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});

describe("the song's length (B4)", () => {
  /** Four bars: Song chords on bars 1–4, Pad and drums, a tune in bar 2. */
  function base(): Music {
    let mu = padSong(4);
    for (let i = 0; i < 4; i++) mu = edit(mu, (x) => addChordStep(x, 'song'));
    mu = edit(mu, (x) => addDrums(x));
    mu = edit(mu, (x) => addChannel(x, 'lead'));
    const bar = barSec(mu.piece);
    return edit(mu, (x) => layStroke(x, 'Lead', [{ t0: bar + 0.1, len: 0.5, pitch: 74 }]));
  }

  it('repeat, paste, + Drums and a rhythm to the end keep it; a Song delete takes its bars', () => {
    const mu0 = base();
    const bar = barSec(mu0.piece);
    const end = mu0.piece.end.at!;
    expect(end).toBeCloseTo(4 * bar, 3);
    const same = (mu: Music) => expect(mu.piece.end.at).toBeCloseTo(end, 3);
    // Delete span removes time from the song (integrator, 2026-12-03)
    expect(edit(mu0, (x) => deleteRange(x, bar, 2 * bar)).piece.end.at).toBeCloseTo(3 * bar, 2);
    // delete the last two bars, then insert a repeat of bar 1 twice: chords on bars 1–4 again
    let mu = edit(mu0, (x) => deleteRange(x, 2 * bar, 4 * bar));
    expect(mu.piece.end.at).toBeCloseTo(2 * bar, 2);
    mu = edit(mu, (x) => insertRange(x, 0, bar));
    mu = edit(mu, (x) => insertRange(x, 0, bar));
    same(mu);
    // a repeat writes over the bar after it: nothing moves
    expect(edit(mu0, (x) => repeatRange(x, 0, bar)).piece.end.at).toBeCloseTo(end, 3);
    same(edit(mu0, (x) => pasteRange(x, 2 * bar, 3 * bar, copyRange(mu0, 0, bar))));
    same(edit(mu0, (x) => addDrums(x)));
    let r = edit(mu0, (x) => addRhythm(x, 'Pad', 0, bar));
    const rid = r.piece.moments.find((m) => m.type === 'pulse' && m.drums === undefined)!.id;
    r = edit(r, (x) => setRhythmUntil(x, rid, end + 3));
    same(r);
    // a melody running past the end
    same(edit(mu0, (x) => layStroke(x, 'Lead', [{ t0: end - 0.5, len: 3, pitch: 74 }])));
  });

  it('a moment placed at or past the end grows it to the next whole bar, and says so', () => {
    const mu0 = base();
    const bar = barSec(mu0.piece);
    // repeat the last bar: its chord now starts at the end
    const mu = edit(mu0, (x) => repeatRange(x, 3 * bar, 4 * bar));
    expect(mu.piece.end.at).toBeCloseTo(5 * bar, 3);
    expect(grewNotice(mu.piece)).toBe('Song now 5 bars: a moment starts at its end');
    // + Chord at the end
    const plus = edit(mu0, (x) => addChordStep(x, 'song'));
    expect(plus.piece.end.at).toBeCloseTo(5 * bar, 3);
    // no tempo: 2 s after the start
    let free = music(emptySong(false));
    free = edit(free, (x) => addChannel(x, 'pad'));
    free = music({ ...free.piece, end: { ...free.piece.end, at: 4 } });
    for (let i = 0; i < 3; i++) free = edit(free, (x) => addChordStep(x, 'song'));
    expect(free.piece.end.at).toBe(6);
    expect(grewNotice(free.piece)).toBe('Song now 6 s: a moment starts at its end');
  });
});
