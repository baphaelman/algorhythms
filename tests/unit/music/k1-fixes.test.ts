// Phase 2 K1: F3's bugs. N11 (a Song chord in a piece with no chords plays on nothing), N12 (Chords
// from → Song strip takes the Song chords already there). Original material only.
import { describe, expect, it } from 'vitest';
import { compile } from '../../../src/core/compiler/compile';
import type { Piece } from '../../../src/core/types';
import {
  addChordBlock,
  addChordStep,
  chordsFromOf,
  emptySong,
  moveTune,
  moveTuneTo,
  music,
  setChordsFrom,
  songFallback,
  songFallbackNotice,
  tuneStep,
  type Music,
} from '../../../src/app/music';

const step = (r: Piece | { piece: Piece }): Music => music('format' in r ? r : r.piece);
const BEAT = 60 / 84;

/** A start file like F's, reduced and original: channels with lines and no moments at all. */
function bare(): Piece {
  const p = emptySong(true);
  const v = (id: string, part: string, timbre: string): Piece['voices'][number] => ({
    id,
    part,
    timbre,
    pan: 0,
    gain: 1,
    range: [40, 84],
  });
  p.voices = [
    v('a', 'Wash', 'choir'),
    v('b', 'Wash', 'choir'),
    v('c', 'Wash', 'choir'),
    v('d', 'Tune', 'flute'),
    v('e', 'Low', 'organ'),
    v('f', 'Kick', 'kick'),
    v('g', 'Clap', 'skin'),
    v('h', 'Clap', 'wires'),
    v('i', 'Hat', 'hat'),
  ];
  p.moments = [];
  return p;
}
/** The lines that sound at `t` (a finite pitch). */
const sounding = (mu: Music, t: number): string[] =>
  mu.score.voices
    .map((x, i) => ({ x, i }))
    .filter(({ x }) => x.segments.some((s) => s.t0 <= t && t < s.t1 && Number.isFinite(s.p0)))
    .map(({ i }) => mu.piece.voices[i]!.part ?? '');

describe('N11: a Song chord in a piece with no chords', () => {
  it('the multi-line channel with nothing in it follows; one-line, melody and drum ones don’t', () => {
    const mu = music(bare());
    const role = (part: string) => mu.model.channels.find((c) => c.part === part)!.melody;
    expect(['Wash', 'Tune', 'Low', 'Kick', 'Clap', 'Hat'].map(role)).toEqual([
      false,
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(mu.model.strips[0]!.follows).toEqual(['Wash']);
  });

  it('+ on the Song strip makes a chord that sounds on the Wash, and the strip keeps it', () => {
    let mu = music(bare());
    expect(songFallbackNotice(mu, 'song')).toBeNull();
    mu = step(addChordStep(mu, 'song'));
    const chords = mu.piece.moments.filter((m) => m.type === 'chord');
    expect(chords.map((m) => m.target)).toEqual([{ part: 'Wash' }]);
    expect(sounding(mu, 1).filter((x) => x === 'Wash')).toHaveLength(3);
    expect(mu.model.strips[0]!.follows).toEqual(['Wash']);
    mu = step(addChordStep(mu, 'song'));
    expect(mu.model.strips[0]!.blocks).toHaveLength(2);
  });

  it('a multi-line channel holding a melody is melody-only', () => {
    const p = bare();
    p.moments.push({
      id: 'tu0001',
      type: 'tune',
      at: 0,
      target: { part: 'Wash' },
      notes: [{ pitch: 64, len: BEAT }],
    });
    expect(music(p).model.channels[0]!.melody).toBe(true);
  });

  it('never on no channel: with nothing following, the free channels, else 2+ lines, else all', () => {
    const p = bare();
    // the Wash marked melody-only: the one-line channels without melodies take the chord
    for (const v of p.voices) if (v.part === 'Wash') v.melody = true;
    let mu = music(p);
    expect(mu.model.strips[0]!.follows).toEqual([]);
    expect(songFallback(mu.piece, mu.model.channels)).toEqual({
      parts: ['Tune', 'Low'],
      why: 'free',
    });
    expect(songFallbackNotice(mu, 'song')).toMatch(/No channel followed the Song.*Tune, Low/);
    mu = step(addChordBlock(mu, 'song', 0, 'I'));
    expect(mu.piece.moments.map((m) => m.target)).toEqual([{ part: 'Tune' }, { part: 'Low' }]);
    expect(sounding(mu, 1).sort()).toEqual(['Low', 'Tune']);

    // every channel holds a melody or drums: the 2+ line ones (Wash) take it
    const q = bare();
    for (const v of q.voices) if (v.part === 'Wash') v.melody = true;
    for (const part of ['Tune', 'Low'])
      q.moments.push({
        id: 'tu' + part,
        type: 'tune',
        at: 0,
        target: { part },
        notes: [{ pitch: 60, len: BEAT }],
      });
    mu = music(q);
    expect(songFallback(mu.piece, mu.model.channels).parts).toEqual(['Wash', 'Clap']);
    // only one-line melody channels: all of them
    const r = bare();
    r.voices = r.voices.filter((v) => v.part === 'Tune' || v.part === 'Low');
    r.moments = q.moments.filter((m) => m.type === 'tune');
    mu = music(r);
    expect(songFallback(mu.piece, mu.model.channels)).toEqual({
      parts: ['Tune', 'Low'],
      why: 'any',
    });
  });

  it('nothing stored by reading the roles: the bare piece compiles the same', () => {
    const p = bare();
    expect(JSON.stringify(music(p).score.voices)).toBe(JSON.stringify(compile(bare()).voices));
  });
});

describe('N12: Chords from → Song strip takes the Song chords already there', () => {
  it('an old all-channels Song chord and grouped ones both come to the channel', () => {
    const p = bare();
    // F3's bug state: a Song chord excluding every channel
    p.moments.push({
      id: 'ch0001',
      type: 'chord',
      at: 0,
      target: { exceptParts: ['Wash', 'Tune', 'Low', 'Kick', 'Clap', 'Hat'] },
      notes: { kind: 'chord', symbol: 'vi' },
      voicing: 'close',
      assign: 'ordered',
    });
    let mu = music(p);
    expect(sounding(mu, 1)).toEqual([]);
    mu = step(setChordsFrom(mu, 'Wash', 'song'));
    expect(chordsFromOf(mu, 'Wash')).toBe('song');
    // the old chord keeps its target; the Wash joins it as a group, on all 3 of its lines
    const gid = mu.piece.moments[0]!.songChord;
    expect(gid).toBeTruthy();
    expect(mu.piece.moments.filter((m) => m.songChord === gid).map((m) => m.target)).toEqual([
      { exceptParts: ['Wash', 'Tune', 'Low', 'Kick', 'Clap', 'Hat'] },
      { part: 'Wash' },
    ]);
    expect(sounding(mu, 1).filter((x) => x === 'Wash')).toHaveLength(3);
    expect(mu.model.strips[0]!.blocks).toHaveLength(1);
    // a grouped Song chord later: Low joins both
    mu = step(addChordBlock(mu, 'song', 4 * BEAT * 2, 'IV'));
    mu = step(setChordsFrom(mu, 'Low', 'song'));
    const late = mu.piece.moments.filter((m) => m.at > 1 && m.type === 'chord');
    expect(late.map((m) => m.target)).toEqual([{ part: 'Wash' }, { part: 'Low' }]);
    expect(sounding(mu, 1)).toContain('Low');
    expect(sounding(mu, 7)).toContain('Low');
    // switching again adds nothing twice
    const n = mu.piece.moments.length;
    mu = step(setChordsFrom(mu, 'Low', 'song'));
    expect(mu.piece.moments).toHaveLength(n);
  });
});

describe('moving a melody by a bar', () => {
  it('Shift steps a bar (the meter’s beats); a typed At', () => {
    const p = bare();
    p.moments.push({
      id: 'tu0001',
      type: 'tune',
      at: BEAT,
      target: { part: 'Tune' },
      notes: [{ pitch: 72, len: BEAT }],
    });
    let mu = music(p);
    expect(tuneStep(mu, false)).toBe(1);
    expect(tuneStep(mu, true)).toBe(4);
    mu = step(moveTune(mu, 'tu0001', tuneStep(mu, true)));
    expect(mu.piece.moments[0]!.at).toBeCloseTo(5 * BEAT, 2);
    mu = step(moveTuneTo(mu, 'tu0001', 8 * BEAT + 3.5 * BEAT));
    expect(mu.piece.moments[0]!.at).toBeCloseTo(11.5 * BEAT, 2);
  });
});
