import { describe, expect, it } from 'vitest';
import type { Piece, PulseMoment } from '../../../src/core/types';
import {
  addDrums,
  beatUses,
  BEATS,
  derive,
  emptySong,
  music,
  ownBeat,
  prepare,
  presetBeat,
  SOFT,
  toggleHit,
  useBeat,
  type Music,
} from '../../../src/app/music';

const step = (r: Piece | { piece: Piece }): Music => music('format' in r ? r : r.piece);
const BEAT = 60 / 84;
const BAR = BEAT * 4;
const S16 = BAR / 16;

/** Hit times of a drum line in the compiled score. */
function hits(mu: Music, drum: string): number[] {
  const i = mu.piece.voices.findIndex((v) => v.drum === drum);
  return (mu.score.voices[i].pulse ?? [])
    .filter((r) => r.hit)
    .map((r) => Math.round((r.t / S16) * 1000) / 1000);
}
const stepsOf = (bars: number[][]) => bars.flatMap((ss, b) => ss.map((s) => b * 16 + s));

describe('drums', () => {
  const mu = step(addDrums(music(emptySong(true))));

  it('+ Drums: kick, snare and hats at fixed pitches, Backbeat in every bar', () => {
    expect(mu.model.channels.map((c) => [c.name, c.drum])).toEqual([['Drums', true]]);
    expect(mu.piece.voices.map((v) => v.drum)).toEqual(['kick', 'snare', 'hats']);
    expect(mu.piece.drums!.Drums.bars).toEqual(Array(8).fill('A'));
    expect(Object.keys(mu.piece.timbres).sort()).toEqual(['hat', 'kick', 'skin']);
    for (const m of mu.piece.moments) expect(mu.model.place.get(m.id)).toBe('beat');
    expect(mu.model.strips[0].follows).toEqual([]);
  });

  it('patterns produce the pulse hits, bar by bar', () => {
    const [kick, snare, hats] = BEATS.Backbeat;
    expect(hits(mu, 'kick')).toEqual(stepsOf(Array(8).fill(kick)));
    expect(hits(mu, 'snare')).toEqual(stepsOf(Array(8).fill(snare)));
    expect(hits(mu, 'hats')).toEqual(stepsOf(Array(8).fill(hats)));
    const p = mu.piece.moments.filter((m): m is PulseMoment => m.type === 'pulse');
    expect(p).toHaveLength(3);
    expect(p[0].pattern.slice(0, 16)).toEqual(
      Array.from({ length: 16 }, (_, s) => (kick.includes(s) ? 0.9 : 0)),
    );
  });

  it('a shared pattern changes every bar; "make it its own" changes only those bars', () => {
    const vk = mu.piece.voices[0].id;
    let m2 = step(toggleHit(mu, 'Drums', 'A', vk, 4));
    expect(hits(m2, 'kick').filter((s) => s % 16 === 4)).toHaveLength(8);
    const own = ownBeat(m2, 'Drums', 2, 3);
    m2 = step(own);
    expect(m2.piece.drums!.Drums.bars).toEqual(['A', 'A', own.id, own.id, 'A', 'A', 'A', 'A']);
    expect(beatUses(m2.piece.drums!.Drums)).toEqual({ A: 6, [own.id]: 2 });
    // Shift-click sets soft; a click turns a hit off (I2)
    m2 = step(toggleHit(m2, 'Drums', own.id, vk, 4, true));
    expect(m2.piece.drums!.Drums.patterns[own.id].rows[vk][4]).toBe(SOFT.drum);
    m2 = step(toggleHit(m2, 'Drums', own.id, vk, 4));
    expect(
      hits(m2, 'kick')
        .filter((s) => s % 16 === 4)
        .map((s) => Math.floor(s / 16)),
    ).toEqual([0, 1, 4, 5, 6, 7]);
    m2 = step(presetBeat(m2, 'Drums', own.id, 'Four on the floor'));
    expect(hits(m2, 'kick').filter((s) => s >= 32 && s < 48)).toEqual([32, 36, 40, 44]);
    m2 = step(useBeat(m2, 'Drums', 0, 0, null));
    expect(hits(m2, 'snare').filter((s) => s < 16)).toEqual([]);
  });

  it('derive is idempotent and needs a tempo', () => {
    expect(derive(mu.piece)).toBe(mu.piece);
    expect(prepare(mu.piece).piece).toBe(mu.piece);
    const noTempo = { ...mu.piece, view: { ...mu.piece.view, gridBpm: undefined } };
    expect(derive(noTempo).moments).toEqual(noTempo.moments);
  });
});

describe('drums after a save and load', () => {
  it('derive changes nothing on a parsed piece', async () => {
    const { parsePiece, serializePiece } = await import('../../../src/core/schema');
    const mu = step(addDrums(music(emptySong(true))));
    const r = parsePiece(JSON.parse(serializePiece(mu.piece)));
    if (!r.ok) throw new Error(r.errors.join());
    expect(derive(r.piece)).toBe(r.piece);
  });
});
