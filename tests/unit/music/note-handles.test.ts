import { describe, expect, it } from 'vitest';
import type { Piece, TuneMoment } from '../../../src/core/types';
import {
  addChannel,
  emptySong,
  eraseNotes,
  layStroke,
  moveNoteTime,
  moveTuneTo,
  music,
  setNoteSeconds,
  timelineOf,
  type Music,
} from '../../../src/app/music';

const next = (r: Piece | { piece: Piece }): Music => music('format' in r ? r : r.piece);
/** A Lead melody: 60 at 0 s, 62 at 1 s, 64 at 2 s, each 1 s long. */
function base(): { mu: Music; id: string } {
  let mu = music(emptySong(false));
  mu = next(addChannel(mu, 'lead'));
  const r = layStroke(mu, 'Lead', [
    { t0: 0, len: 1, pitch: 60 },
    { t0: 1, len: 1, pitch: 62 },
    { t0: 2, len: 1, pitch: 64 },
  ]);
  return { mu: next(r), id: r.id };
}
const tl = (mu: Music, id: string) =>
  timelineOf(mu.score, mu.piece.moments.find((m) => m.id === id) as TuneMoment).map((n) => [
    +n.t0.toFixed(3),
    +n.len.toFixed(3),
    n.pitch,
  ]);

describe('melody note handles', () => {
  it('moving a note later shortens it and leaves the note before it ringing up to it', () => {
    const { mu, id } = base();
    const m = next(moveNoteTime(mu, id, 1, 1.5));
    expect(tl(m, id)).toEqual([
      [0, 1.5, 60],
      [1.5, 0.5, 62],
      [2, 1, 64],
    ]);
  });
  it('moving a note earlier cuts the one before; it stays between its neighbours', () => {
    const { mu, id } = base();
    expect(tl(next(moveNoteTime(mu, id, 1, 0.5)), id)).toEqual([
      [0, 0.5, 60],
      [0.5, 1.5, 62],
      [2, 1, 64],
    ]);
    const far = tl(next(moveNoteTime(mu, id, 1, 9)), id);
    expect(far[1]![0]).toBeCloseTo(1.95, 3);
    expect(far[2]).toEqual([2, 1, 64]);
  });
  it('a note’s length in seconds pushes later notes on', () => {
    const { mu, id } = base();
    expect(tl(next(setNoteSeconds(mu, id, 0, 1.5)), id)).toEqual([
      [0, 1.5, 60],
      [1.5, 1, 62],
      [2.5, 1, 64],
    ]);
  });
  it('the first handle moves the whole melody', () => {
    const { mu, id } = base();
    expect(tl(next(moveTuneTo(mu, id, 4)), id).map((n) => n[0])).toEqual([4, 5, 6]);
  });
  it('erase removes the notes under the stroke; an emptied melody goes', () => {
    const { mu, id } = base();
    expect(tl(next(eraseNotes(mu, 'Lead', 1, 2)), id)).toEqual([
      [0, 1, 60],
      [2, 1, 64],
    ]);
    const gone = next(eraseNotes(mu, 'Lead', 0, 3));
    expect(gone.piece.moments.some((m) => m.id === id)).toBe(false);
  });
});
