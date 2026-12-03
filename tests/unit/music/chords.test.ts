import { describe, expect, it } from 'vitest';
import { activeAt, pitchAt } from '../../../src/core/query';
import type { ChordMoment, Piece } from '../../../src/core/types';
import {
  addChannel,
  addChordAfter,
  addChordBlock,
  addChordStep,
  barSec,
  addDrums,
  arriveOf,
  chordLineFewer,
  chordsFromOf,
  deleteBlock,
  emptySong,
  fitEnd,
  music,
  pickChord,
  setArrive,
  setChordsFrom,
  setCount,
  setGlide,
  shapeStep,
  type Music,
} from '../../../src/app/music';

/** Chain edits, preparing the piece after each (as the store will). */
const step = (mu: Music, f: (mu: Music) => Piece | { piece: Piece }): Music => {
  const r = f(mu);
  return music('piece' in r && !('format' in r) ? r.piece : (r as Piece));
};
const song = (...kinds: string[]): Music =>
  kinds.reduce(
    (mu, k) => step(mu, (x) => (k === 'drums' ? addDrums(x) : addChannel(x, k))),
    music(emptySong(true)),
  );
const partPitches = (mu: Music, part: string, t: number) =>
  mu.piece.voices
    .map((v, i) => ((v.part ?? '') === part ? pitchAt(mu.score.voices[i], t) : null))
    .filter((p): p is number => p !== null && activeAt(mu.score, t).length > 0);
const sounding = (mu: Music, part: string, t: number) =>
  activeAt(mu.score, t).filter((i) => (mu.piece.voices[i].part ?? '') === part).length;

describe('Song chords', () => {
  it('write one moment per following channel, grouped in one block', () => {
    let mu = song('pad', 'keys', 'bass', 'lead', 'drums');
    expect(mu.model.strips[0].follows).toEqual(['Pad', 'Keys', 'Bass']);
    const r = addChordBlock(mu, 'song', 0, 'Am');
    mu = music(r.piece);
    const ms = mu.piece.moments.filter((m) => m.songChord) as ChordMoment[];
    expect(ms).toHaveLength(3);
    expect(new Set(ms.map((m) => m.songChord)).size).toBe(1);
    expect(ms.map((m) => m.target)).toEqual([{ part: 'Pad' }, { part: 'Keys' }, { part: 'Bass' }]);
    expect(ms.map((m) => m.count)).toEqual([4, 3, 1]);
    const blocks = mu.model.strips[0].blocks;
    expect(blocks).toHaveLength(1);
    expect(blocks[0].ids).toEqual(ms.map((m) => m.id));
    expect(r.id).toBe(ms[0].id);
    // every channel sounds it
    for (const part of ['Pad', 'Keys', 'Bass']) expect(sounding(mu, part, 1)).toBeGreaterThan(0);
    expect(sounding(mu, 'Lead', 1)).toBe(0);
  });

  it('a new chord channel joins every Song chord', () => {
    let mu = song('pad');
    mu = step(mu, (x) => addChordBlock(x, 'song', 0, 'D'));
    mu = step(mu, (x) => addChordAfter(x, x.model.strips[0].blocks[0].ids[0]));
    mu = step(mu, (x) => addChannel(x, 'keys'));
    for (const b of mu.model.strips[0].blocks) expect(b.ids).toHaveLength(2);
  });

  it('+ Chord after picks the usual next chord one bar after it', () => {
    let mu = song('pad');
    mu = step(mu, (x) => addChordBlock(x, 'song', 0, 'D'));
    const end0 = mu.piece.end.at!;
    const id = mu.model.strips[0].blocks[0].ids[0];
    const r = addChordAfter(mu, id);
    mu = music(r.piece);
    const m = mu.piece.moments.find((x) => x.id === r.id) as ChordMoment;
    expect(m.notes).toEqual({ kind: 'chord', symbol: 'G' });
    expect(m.at).toBeCloseTo(barSec(mu.piece), 3);
    expect(mu.piece.end.at).toBe(end0);
  });

  it('+ Chord is step entry: bars 1, 2, 3; the song grows only past its end', () => {
    let mu = song('pad');
    const bar = barSec(mu.piece);
    for (let i = 0; i < 3; i++) mu = step(mu, (x) => addChordStep(x, 'song'));
    expect(mu.model.strips[0].blocks.map((b) => +(b.at / bar).toFixed(3))).toEqual([0, 1, 2]);
    expect(mu.piece.end.at).toBeCloseTo(8 * bar, 3);
    // a two-bar song: the third chord grows it by a bar
    // (history grows the song: `fitEnd`, as `followContent` applies it to every edit)
    let short = song('pad');
    short = music({ ...short.piece, end: { ...short.piece.end, at: 2 * bar } });
    for (let i = 0; i < 3; i++)
      short = music(fitEnd(short.piece, addChordStep(short, 'song').piece));
    expect(short.model.strips[0].blocks.map((b) => +(b.at / bar).toFixed(3))).toEqual([0, 1, 2]);
    expect(short.piece.end.at).toBeCloseTo(3 * bar, 3);
    // no tempo: 2 s apart
    let free = music(emptySong(false));
    free = step(free, (x) => addChannel(x, 'pad'));
    for (let i = 0; i < 3; i++) free = step(free, (x) => addChordStep(x, 'song'));
    expect(free.model.strips[0].blocks.map((b) => b.at)).toEqual([0, 2, 4]);
  });
});

describe('voicing', () => {
  it('new and picked chords sound close within the part range', () => {
    let mu = song('pad', 'bass');
    mu = step(mu, (x) => addChordBlock(x, 'song', 0, 'Am7'));
    const check = (sym: string, pcs: number[]) => {
      for (const [part, lo, hi] of [
        ['Pad', 50, 79],
        ['Bass', 31, 52],
      ] as const) {
        const ps = partPitches(mu, part, 2);
        expect(ps.length, `${sym} ${part}`).toBeGreaterThan(0);
        for (const p of ps) {
          expect(p).toBeGreaterThanOrEqual(lo);
          expect(p).toBeLessThanOrEqual(hi);
          expect(pcs).toContain(((Math.round(p) % 12) + 12) % 12);
        }
        expect(Math.max(...ps) - Math.min(...ps)).toBeLessThanOrEqual(12);
      }
    };
    check('Am7', [9, 0, 4, 7]);
    const id = mu.model.strips[0].blocks[0].ids[0];
    mu = step(mu, (x) => pickChord(x, id, 'F'));
    for (const m of mu.piece.moments) expect((m as ChordMoment).voicing).toBe('close');
    check('F', [5, 9, 0]);
  });

  it('a shape becomes a chord again when a chord is picked', () => {
    let mu = song('pad');
    mu = step(mu, (x) => addChordBlock(x, 'song', 0, 'D'));
    mu = step(mu, (x) => addChordAfter(x, x.model.strips[0].blocks[0].ids[0]));
    const id = mu.model.strips[0].blocks[1].ids[0];
    mu = step(mu, (x) => shapeStep(x, id, 'up'));
    expect(mu.piece.moments.find((m) => m.id === id)).toMatchObject({ type: 'shift', by: 1 });
    mu = step(mu, (x) => shapeStep(x, id, 'up'));
    expect(mu.piece.moments.find((m) => m.id === id)).toMatchObject({ type: 'shift', by: 2 });
    mu = step(mu, (x) => shapeStep(x, id, 'flip'));
    expect(mu.piece.moments.find((m) => m.id === id)).toMatchObject({ type: 'spread', factor: -1 });
    mu = step(mu, (x) => pickChord(x, id, 'Bm'));
    const m = mu.piece.moments.find((x) => x.id === id) as ChordMoment;
    // a shape follows the chord before it: as a chord it is voiced nearest to it
    expect(m).toMatchObject({
      type: 'chord',
      voicing: 'nearest',
      notes: { kind: 'chord', symbol: 'Bm' },
    });
    expect(m.register).toEqual([50, 79]);
    expect(m.songChord).toBeDefined();
  });
});

describe('Lines', () => {
  it('Delete a note: one line fewer in the compiled score', () => {
    let mu = song('pad');
    mu = step(mu, (x) => addChordBlock(x, 'song', 0, 'Dmaj7'));
    const id = mu.model.strips[0].blocks[0].ids[0];
    expect(sounding(mu, 'Pad', 3)).toBe(4);
    mu = step(mu, (x) => chordLineFewer(x, id));
    expect(sounding(mu, 'Pad', 3)).toBe(3);
    mu = step(mu, (x) => chordLineFewer(x, id));
    expect(sounding(mu, 'Pad', 3)).toBe(2);
  });

  it('Lines on a channel strip adds lines to the part', () => {
    let mu = song('pad');
    mu = step(mu, (x) => setChordsFrom(x, 'Pad', 'own'));
    expect(chordsFromOf(mu, 'Pad')).toBe('own');
    const id = mu.model.strips.find((s) => s.id === 'Pad')!.blocks[0].ids[0];
    mu = step(mu, (x) => setCount(x, id, 6));
    expect(mu.piece.voices.filter((v) => v.part === 'Pad')).toHaveLength(6);
    expect(sounding(mu, 'Pad', 3)).toBe(6);
  });
});

describe('Arrive', () => {
  it('Land, Float and Custom', () => {
    let mu = song('pad');
    mu = step(mu, (x) => addChordBlock(x, 'song', 0, 'D'));
    const id = mu.model.strips[0].blocks[0].ids[0];
    const m = () => mu.piece.moments.find((x) => x.id === id)!;
    mu = step(mu, (x) => setArrive(x, id, 'float'));
    expect(arriveOf(mu.piece, m())).toBe('float');
    mu = step(mu, (x) => setArrive(x, id, 'land'));
    expect(arriveOf(mu.piece, m())).toBe('land');
    expect(m().glide).toEqual({ land: true, length: 0.35 });
    mu = step(mu, (x) => setGlide(x, id, 'stagger', 0.5));
    expect(arriveOf(mu.piece, m())).toBe('land');
    mu = step(mu, (x) => setArrive(x, id, 'custom'));
    expect(arriveOf(mu.piece, m())).toBe('custom');
  });

  it('Remove deletes the whole Song chord', () => {
    let mu = song('pad', 'bass');
    mu = step(mu, (x) => addChordBlock(x, 'song', 0, 'D'));
    mu = step(mu, (x) => deleteBlock(x, x.model.strips[0].blocks[0].ids[1]));
    expect(mu.piece.moments).toHaveLength(0);
  });
});

describe('Chords from', () => {
  it('own, song and none', () => {
    let mu = song('pad', 'keys');
    mu = step(mu, (x) => addChordBlock(x, 'song', 0, 'D'));
    mu = step(mu, (x) => setChordsFrom(x, 'Keys', 'own'));
    expect(chordsFromOf(mu, 'Keys')).toBe('own');
    expect(mu.model.strips[0].follows).toEqual(['Pad']);
    mu = step(mu, (x) => setChordsFrom(x, 'Keys', 'none'));
    expect(chordsFromOf(mu, 'Keys')).toBe('none');
    expect(mu.model.channels.find((c) => c.part === 'Keys')!.melody).toBe(true);
    mu = step(mu, (x) => setChordsFrom(x, 'Keys', 'song'));
    expect(chordsFromOf(mu, 'Keys')).toBe('song');
    expect(mu.model.strips[0].blocks[0].ids).toHaveLength(2);
  });
});
