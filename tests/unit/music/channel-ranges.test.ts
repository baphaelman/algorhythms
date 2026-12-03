// Phase 2 H2: ranges on one channel (copy, paste, repeat, clear), pastes that replace a running
// rhythm (B3), a melody's notes copied to the playhead, and drawing that extends a melody.
import { describe, expect, it } from 'vitest';
import type { Moment, Piece, TuneMoment } from '../../../src/core/types';
import {
  addChannel,
  addChordBlock,
  addDrums,
  addRhythm,
  clearRange,
  copyMelodyNotes,
  copyRange,
  emptySong,
  fitEnd,
  layStroke,
  music,
  pasteRange,
  pastedSpan,
  repeatRange,
  insertRange,
  setLength,
  setPlaysOn,
  timelineOf,
  toggleHit,
  type Music,
} from '../../../src/app/music';
import { strokeNotes } from '../../../src/app/ui/music/stroke';

const step = (r: Piece | { piece: Piece }): Music => music('format' in r ? r : r.piece);
const BAR = (60 / 84) * 4;
const BEAT = 60 / 84;
const near = (a: number, b: number) => Math.abs(a - b) < 2e-3;
const tunesOn = (mu: Music, part: string) =>
  mu.piece.moments.filter(
    (m): m is TuneMoment =>
      m.type === 'tune' && !m.copy && (m.target as { part?: string }).part === part,
  );
/** Sounding notes of a channel's own melodies: [bar position, pitch]. */
const notesOn = (mu: Music, part: string) =>
  tunesOn(mu, part)
    .flatMap((m) => timelineOf(mu.score, m))
    .map((n) => [+(n.t0 / BEAT).toFixed(2), n.pitch])
    .sort((x, y) => (x[0] as number) - (y[0] as number));
const rhythms = (mu: Music) =>
  mu.piece.moments.filter((m) => m.type === 'pulse' && m.drums === undefined) as (Moment & {
    until: number;
  })[];

/** 8 bars: Song chords D G (bars 1, 2), Bass and Bells melodies, a Pad pulse over bars 1–8. */
function base(): Music {
  let mu = music(emptySong(true));
  mu = step(setLength(mu, 8));
  mu = step(addChannel(mu, 'pad'));
  mu = step(addChannel(mu, 'bass'));
  mu = step(addChannel(mu, 'bells'));
  mu = step(addChannel(mu, 'keys'));
  mu = step(addChordBlock(mu, 'song', 0, 'D'));
  mu = step(addChordBlock(mu, 'song', BAR, 'G'));
  // Bass: one note a beat over bars 1–2 and a long note from beat 7 into bar 3
  const bass = [38, 38, 45, 38, 43, 43, 43].map((pitch, i) => ({ t0: i * BEAT, len: BEAT, pitch }));
  bass.push({ t0: 7 * BEAT, len: 3 * BEAT, pitch: 40 });
  mu = step(layStroke(mu, 'Bass', bass));
  // Bells over bars 1–2, played on Keys an octave down
  const r = layStroke(mu, 'Bells', [
    { t0: 0, len: 2 * BEAT, pitch: 74 },
    { t0: 4 * BEAT, len: 2 * BEAT, pitch: 78 },
  ]);
  mu = step(r);
  mu = step(setPlaysOn(mu, r.id, 'Keys', 'down'));
  return step(addRhythm(mu, 'Pad', 0, 8 * BAR));
}

describe('a range on one channel', () => {
  it('copies only that channel; a melody running past the range is cut at its end', () => {
    const mu = base();
    const clip = copyRange(mu, 0, 2 * BAR, 'Bass');
    expect(clip.part).toBe('Bass');
    expect(clip.moments).toEqual([]); // no Song chords, no Pad pulse
    expect(clip.tunes).toHaveLength(1);
    const ns = clip.tunes[0]!.notes;
    expect(ns).toHaveLength(8);
    expect(near(ns[7]!.t0 + ns[7]!.len, 2 * BAR)).toBe(true); // 3 beats long, cut to 1
  });

  it('paste replaces what the channel held there and leaves the rest of the song', () => {
    const mu0 = base();
    const clip = copyRange(mu0, 0, BAR, 'Bass');
    const mu = step(pasteRange(mu0, BAR, 2 * BAR, clip));
    // bar 2 now plays bar 1's notes; the long note from bar 2 into bar 3 is gone
    expect(notesOn(mu, 'Bass')).toEqual([
      [0, 38],
      [1, 38],
      [2, 45],
      [3, 38],
      [4, 38],
      [5, 38],
      [6, 45],
      [7, 38],
    ]);
    // one Bass melody (the paste extends it), the Song chords and the others unchanged
    expect(tunesOn(mu, 'Bass')).toHaveLength(1);
    expect(mu.model.strips[0]!.blocks).toHaveLength(2);
    expect(notesOn(mu, 'Bells')).toEqual(notesOn(mu0, 'Bells'));
    expect(rhythms(mu)).toHaveLength(1);
  });

  it('a one-bar clip pasted over four bars fills them; on another channel it lands there', () => {
    const mu0 = base();
    const clip = copyRange(mu0, 0, BAR, 'Bells');
    expect(pastedSpan(clip, 2 * BAR, 6 * BAR)).toEqual([2 * BAR, 6 * BAR]);
    const mu = step(pasteRange(mu0, 2 * BAR, 6 * BAR, clip));
    expect(notesOn(mu, 'Bells').map((n) => n[0])).toEqual([0, 4, 8, 12, 16, 20]);
    // the pasted notes start within 2 bars of the melody's end, so they extend it, and its Plays
    // on copy (Keys) follows every note
    expect(tunesOn(mu, 'Bells')).toHaveLength(1);
    const copy = mu.piece.moments.find((m) => m.type === 'tune' && m.copy) as TuneMoment;
    expect(timelineOf(mu.score, copy)).toHaveLength(6);
    // pasted on Bass instead
    const mu2 = step(pasteRange(mu0, 4 * BAR, 5 * BAR, clip, 'Bass'));
    const bassNotes = notesOn(mu2, 'Bass').filter((n) => (n[0] as number) >= 16);
    expect(bassNotes).toEqual([[16, 74]]); // the clip is bar 1: Bells' first note
  });

  it('repeat on a channel writes over the bars after the range; nothing else moves', () => {
    const mu0 = base();
    const end0 = mu0.piece.end.at!;
    let mu = step(repeatRange(mu0, 0, BAR, 'Bells'));
    mu = step(repeatRange(mu, BAR, 2 * BAR, 'Bells'));
    expect(notesOn(mu, 'Bells').map((n) => n[0])).toEqual([0, 4, 8]);
    expect(mu.piece.end.at).toBe(end0);
    expect(mu.model.strips[0]!.blocks.map((b) => +(b.at / BAR).toFixed(3))).toEqual([0, 1]);
    // past the song's end: the model keeps the length (history's followContent grows it, H1)
    const past = repeatRange(mu, 0, 8 * BAR, 'Bells');
    expect(past.end.at).toBe(end0);
    expect(fitEnd(mu.piece, past).end.at).toBeCloseTo(9 * BAR, 2);
  });

  it('clear on a channel empties only that channel', () => {
    const mu0 = base();
    const mu = step(clearRange(mu0, 0, BAR, 'Bass'));
    expect(notesOn(mu, 'Bass').map((n) => n[0])).toEqual([4, 5, 6, 7]);
    expect(notesOn(mu, 'Bells')).toEqual(notesOn(mu0, 'Bells'));
    expect(mu.model.strips[0]!.blocks).toHaveLength(2);
  });

  it('a drum channel carries only its own bars', () => {
    let mu = base();
    mu = step(addDrums(mu));
    const vk = mu.piece.voices.find((v) => v.drum === 'kick')!.id;
    mu = step(toggleHit(mu, 'Drums', 'A', vk, 4));
    const bars0 = mu.piece.drums!.Drums!.bars;
    const clip = copyRange(mu, 2 * BAR, 3 * BAR, 'Drums');
    expect(Object.keys(clip.drums)).toEqual(['Drums']);
    const cleared = step(clearRange(mu, 0, BAR, 'Drums'));
    expect(cleared.piece.drums!.Drums!.bars[0]).toBeNull();
    const back = step(pasteRange(cleared, 0, BAR, clip));
    expect(back.piece.drums!.Drums!.bars.slice(0, 4)).toEqual(bars0.slice(0, 4));
  });
});

describe('B3: a paste over a rhythm that started earlier', () => {
  it('channel paste: the Pad pulse is cut and joined again, never doubled', () => {
    const mu0 = base();
    const clip = copyRange(mu0, 0, 2 * BAR, 'Pad');
    expect(clip.moments).toHaveLength(1); // the pulse's part over bars 1–2
    const mu = step(pasteRange(mu0, 4 * BAR, 6 * BAR, clip));
    const rs = rhythms(mu);
    expect(rs).toHaveLength(1);
    expect(near(rs[0]!.at, 0) && near(rs[0]!.until, 8 * BAR)).toBe(true);
  });

  it('Song paste and repeat: no two regions overlap on the same lines', () => {
    const mu0 = base();
    const clip = copyRange(mu0, 0, 2 * BAR);
    const check = (mu: Music) => {
      const rs = rhythms(mu).sort((a, b) => a.at - b.at);
      for (let i = 1; i < rs.length; i++)
        expect(rs[i]!.at).toBeGreaterThanOrEqual(rs[i - 1]!.until - 1e-3);
    };
    check(step(pasteRange(mu0, 4 * BAR, 6 * BAR, clip)));
    // a pulse made shorter than the range, then pasted over a longer one
    const mu1 = step(pasteRange(mu0, 3 * BAR, 7 * BAR, clip));
    check(mu1);
    const mu2 = step(repeatRange(mu0, BAR, 3 * BAR));
    check(mu2);
    expect(rhythms(mu2).at(-1)!.until).toBeCloseTo(8 * BAR, 2);
    const mu3 = step(insertRange(mu0, BAR, 3 * BAR));
    check(mu3);
    expect(rhythms(mu3).at(-1)!.until).toBeCloseTo(10 * BAR, 2);
  });
});

describe('a melody’s notes to the playhead', () => {
  it('copies a melody from the beat it starts in and pastes it on its channel', () => {
    const mu0 = base();
    const bells = tunesOn(mu0, 'Bells')[0]!;
    const clip = copyMelodyNotes(mu0, bells.id)!;
    expect(clip.kind).toBe('notes');
    expect(clip.part).toBe('Bells');
    expect(clip.len).toBeCloseTo(6 * BEAT, 3);
    const mu = step(pasteRange(mu0, 5 * BAR, 5 * BAR, clip));
    expect(notesOn(mu, 'Bells').map((n) => n[0])).toEqual([0, 4, 20, 24]);
    // only notes: the Pad pulse still runs over it
    expect(rhythms(mu)).toHaveLength(1);
    // one note (the second)
    const one = copyMelodyNotes(
      mu0,
      bells.id,
      bells.notes.findIndex((n) => n.pitch === 78),
    )!;
    expect(one.tunes[0]!.notes).toHaveLength(1);
  });
});

describe('Draw', () => {
  it('a stroke within 2 bars after a melody’s end extends it, with a rest between', () => {
    const mu0 = base();
    const id = tunesOn(mu0, 'Bells')[0]!.id;
    const mu = step(layStroke(mu0, 'Bells', [{ t0: 3 * BAR, len: BEAT, pitch: 76 }]));
    expect(tunesOn(mu, 'Bells').map((m) => m.id)).toEqual([id]);
    const m = tunesOn(mu, 'Bells')[0]!;
    expect(m.notes.some((n) => n.rest && n.len > BAR)).toBe(true);
    // its copy follows the whole melody
    const copy = mu.piece.moments.find((x) => x.type === 'tune' && x.copy) as TuneMoment;
    expect(timelineOf(mu.score, copy)).toHaveLength(3);
    // further away: a new melody
    const far = step(layStroke(mu0, 'Bells', [{ t0: 5 * BAR, len: BEAT, pitch: 76 }]));
    expect(tunesOn(far, 'Bells')).toHaveLength(2);
  });

  it('a click is one cell’s note, and one at the same pitch beside it stays a note of its own', () => {
    const snap = (p: number) => Math.round(p);
    expect(strokeNotes([{ t: 2.3 * BEAT, p: 76 }], BEAT, snap)).toEqual([
      { t0: 2 * BEAT, len: BEAT, pitch: 76 },
    ]);
    let mu = base();
    for (const b of [8, 9, 10])
      mu = step(layStroke(mu, 'Bells', [{ t0: b * BEAT, len: BEAT, pitch: 76 }]));
    expect(notesOn(mu, 'Bells').filter((n) => n[1] === 76)).toEqual([
      [8, 76],
      [9, 76],
      [10, 76],
    ]);
  });
});
