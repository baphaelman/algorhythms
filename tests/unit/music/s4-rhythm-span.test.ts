// S4: a rhythm's span from the panel and the board: To stops at the song's end, From keeps the end.
import { describe, expect, it } from 'vitest';
import type { Piece, PulseMoment } from '../../../src/core/types';
import {
  addChannel,
  addChordBlock,
  addRhythm,
  emptySong,
  music,
  setRhythmFrom,
  setRhythmUntil,
  songEnd,
  type Music,
} from '../../../src/app/music';

const step = (r: Piece | { piece: Piece }): Music => music('format' in r ? r : r.piece);
const BAR = (60 / 84) * 4;

function withPulse(): { mu: Music; id: string } {
  let mu = music(emptySong(true));
  mu = step(addChannel(mu, 'pad'));
  mu = step(addChordBlock(mu, 'song', 0, 'D'));
  const r = addRhythm(mu, 'Pad', 2 * BAR, 4 * BAR);
  return { mu: step(r), id: r.id };
}
const pulse = (mu: Music, id: string) => mu.piece.moments.find((m) => m.id === id) as PulseMoment;

describe('a rhythm’s span (S4)', () => {
  it('its end stops at the song’s end and stays after its start', () => {
    const { mu, id } = withPulse();
    const end = songEnd(mu.piece, mu.score);
    expect(pulse(step(setRhythmUntil(mu, id, end + 5)), id).until).toBeCloseTo(end, 2);
    expect(pulse(step(setRhythmUntil(mu, id, 6 * BAR)), id).until).toBeCloseTo(6 * BAR, 2);
    expect(pulse(step(setRhythmUntil(mu, id, 0)), id).until).toBeCloseTo(2 * BAR + 0.1, 2);
  });

  it('From moves its start and keeps its end', () => {
    const { mu, id } = withPulse();
    let p = pulse(step(setRhythmFrom(mu, id, BAR)), id);
    expect(p.at).toBeCloseTo(BAR, 2);
    expect(p.until).toBeCloseTo(4 * BAR, 2);
    p = pulse(step(setRhythmFrom(mu, id, 10 * BAR)), id);
    expect(p.at).toBeCloseTo(4 * BAR - 0.1, 2);
    expect(p.until).toBeCloseTo(4 * BAR, 2);
    expect(pulse(step(setRhythmFrom(mu, id, -3)), id).at).toBe(0);
  });
});
