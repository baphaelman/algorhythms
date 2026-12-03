/**
 * The piece's end (phase 2 H1, B4). An automatic end (no `end.at`) follows content: the compiler
 * ends 4 s after the last activity. An explicit `end.at` changes only when the user sets it (the
 * Length field, the ruler's end handle: `withEnd`), or when an edit puts a moment's start at or
 * past it: then it grows to the next whole bar (Music model `grownEnd`). `history.edit` and
 * `updateGesture` apply `followContent` to every edit.
 */

import type { Piece, Seconds } from '../../core/types';
import { fitEnd } from '../music/song';

/** Shortest explicit end the handle sets, seconds. */
export const MIN_END: Seconds = 0.25;

const round3 = (t: Seconds): Seconds => Math.round(t * 1000) / 1000;

/**
 * `after` with its explicit end grown to the next whole bar when the edit `before → after` put a
 * moment's start at or past it. Unchanged when the edit set `end.at` itself or the end is automatic.
 */
export function followContent(before: Piece, after: Piece): Piece {
  return fitEnd(before, after);
}

/** `piece` with `end.at` set to `at` (at least `MIN_END`, ms), or made automatic with `undefined`. */
export function withEnd(piece: Piece, at: Seconds | undefined): Piece {
  if (at === undefined) {
    if (piece.end.at === undefined) return piece;
    const { at: _old, ...rest } = piece.end;
    return { ...piece, end: rest };
  }
  const t = Math.max(MIN_END, round3(at)) + 0;
  return piece.end.at === t ? piece : { ...piece, end: { ...piece.end, at: t } };
}
