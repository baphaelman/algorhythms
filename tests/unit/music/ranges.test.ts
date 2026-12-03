import { describe, expect, it } from 'vitest';
import type { Piece, TuneMoment } from '../../../src/core/types';
import {
  addChannel,
  addChordBlock,
  addDrums,
  addRhythm,
  clearRange,
  copyRange,
  deleteRange,
  emptySong,
  fitEnd,
  layStroke,
  music,
  pasteRange,
  insertRange,
  setLength,
  setPlaysOn,
  timelineOf,
  toggleHit,
  type Music,
} from '../../../src/app/music';

const step = (r: Piece | { piece: Piece }): Music => music('format' in r ? r : r.piece);
const BAR = (60 / 84) * 4;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;

/** Four bars: chords D G A D (one a bar, Song strip on Pad + Bass), a tune in bar 2, drums. */
function base(): Music {
  let mu = music(emptySong(true));
  mu = step(setLength(mu, 4));
  mu = step(addChannel(mu, 'pad'));
  mu = step(addChannel(mu, 'bass'));
  mu = step(addChannel(mu, 'bells'));
  mu = step(addChannel(mu, 'keys'));
  mu = step(addDrums(mu));
  ['D', 'G', 'A', 'D'].forEach((sym, i) => (mu = step(addChordBlock(mu, 'song', i * BAR, sym))));
  const r = layStroke(mu, 'Bells', [{ t0: BAR + 0.1, len: 0.5, pitch: 76 }]);
  mu = step(r);
  mu = step(setPlaysOn(mu, r.id, 'Keys', 'below'));
  mu = step(addRhythm(mu, 'Pad', 0, 4 * BAR));
  const vk = mu.piece.voices.find((v) => v.drum === 'kick')!.id;
  return step(toggleHit(mu, 'Drums', 'A', vk, 4));
}
const starts = (mu: Music) => mu.model.strips[0].blocks.map((b) => Math.round(b.at / BAR));

describe('bar ranges', () => {
  it('insert a repeat of bar 2 (Shift-⌘D): a copy after it, later bars move on', () => {
    const mu0 = base();
    expect(starts(mu0)).toEqual([0, 1, 2, 3]);
    const mu = step(fitEnd(mu0.piece, insertRange(mu0, BAR, 2 * BAR)));
    expect(starts(mu)).toEqual([0, 1, 2, 3, 4]);
    const sym = (i: number) => mu.model.strips[0].blocks[i].m;
    expect([1, 2].map((i) => JSON.stringify((sym(i) as { notes: unknown }).notes))).toEqual([
      JSON.stringify({ kind: 'chord', symbol: 'G' }),
      JSON.stringify({ kind: 'chord', symbol: 'G' }),
    ]);
    // each Song chord stays one group per time, with new ids
    expect(mu.model.strips[0].blocks.every((b) => b.ids.length === 3)).toBe(true);
    const ids = mu.piece.moments.map((m) => m.id);
    expect(ids.filter((x, i) => ids.indexOf(x) !== i)).toEqual([]);
    // the last chord now starts at the old end: the song grows to the next whole bar
    expect(mu.piece.end.at).toBeCloseTo(mu0.piece.end.at! + BAR, 2);
    // the tune's notes came along; within 2 bars of its end they extend the same melody, so its
    // copy (Plays on) follows them too
    const tunes = mu.piece.moments.filter((m) => m.type === 'tune');
    expect(tunes).toHaveLength(2);
    const src = tunes.find((t) => !t.copy)!;
    const on = timelineOf(mu.score, src as TuneMoment).map((n) => +(n.t0 / BAR).toFixed(3));
    expect(on).toEqual([+((BAR + 0.1) / BAR).toFixed(3), +((2 * BAR + 0.1) / BAR).toFixed(3)]);
    const cp = tunes.find((t) => t.copy)!;
    expect(cp.copy!.of).toBe(src.id);
    expect(timelineOf(mu.score, cp as TuneMoment)).toHaveLength(2);
    // the rhythm over all four bars now runs over five
    const rh = mu.piece.moments.find((m) => m.type === 'pulse' && !m.drums)!;
    expect(near((rh as { until: number }).until, 5 * BAR)).toBe(true);
    expect(mu.piece.drums!.Drums.bars).toHaveLength(5);
  });

  it('delete bar 2: later bars move back', () => {
    const mu0 = base();
    const mu = step(deleteRange(mu0, BAR, 2 * BAR));
    expect(starts(mu)).toEqual([0, 1, 2]);
    expect(mu.piece.moments.filter((m) => m.type === 'tune')).toHaveLength(0);
    const rh = mu.piece.moments.find((m) => m.type === 'pulse' && !m.drums)!;
    expect(near((rh as { until: number }).until, 3 * BAR)).toBe(true);
    expect(mu.piece.drums!.Drums.bars).toHaveLength(3);
    // the song loses the bar too
    expect(mu.piece.end.at).toBeCloseTo(mu0.piece.end.at! - BAR, 2);
  });

  it('delete: the end never goes before the last start plus a bar; an automatic end stays', () => {
    const mu0 = base();
    // a chord past the end (bar 6 of a 4-bar song) moves back to bar 5: the end stays at 4 bars
    const past = step(addChordBlock(mu0, 'song', 5 * BAR, 'G'));
    expect(step(deleteRange(past, 0, BAR)).piece.end.at).toBeCloseTo(4 * BAR, 2);
    // delete bars 2–4: the D at 0 is the last start, so the song keeps one bar
    expect(step(deleteRange(mu0, BAR, 4 * BAR)).piece.end.at).toBeCloseTo(BAR, 2);
    const auto = step({ ...mu0.piece, end: { ...mu0.piece.end, at: undefined } });
    expect(step(deleteRange(auto, BAR, 2 * BAR)).piece.end.at).toBeUndefined();
    // a channel span's clear keeps the length
    expect(step(clearRange(mu0, 0, BAR, 'Pad')).piece.end.at).toBe(mu0.piece.end.at);
  });

  it('copy bar 1, paste over bar 3; clear bar 4', () => {
    const mu0 = base();
    const clip = copyRange(mu0, 0, BAR);
    expect(clip.drums.Drums).toEqual(['A']);
    let mu = step(pasteRange(mu0, 2 * BAR, 3 * BAR, clip));
    const syms = () =>
      mu.model.strips[0].blocks.map((b) => (b.m as { notes: { symbol: string } }).notes.symbol);
    expect(syms()).toEqual(['D', 'G', 'D', 'D']);
    expect(starts(mu)).toEqual([0, 1, 2, 3]);
    mu = step(clearRange(mu, 3 * BAR, 4 * BAR));
    expect(syms()).toEqual(['D', 'G', 'D']);
    expect(mu.piece.drums!.Drums.bars.slice(0, 4)).toEqual(['A', 'A', 'A', null]);
  });
});
