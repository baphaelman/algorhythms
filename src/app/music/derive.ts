// Derive passes: tune copies and drum pulses are written from their sources before every compile.
// Idempotent; a piece without copies or drums comes back as the same object.
import { compile } from '../../core/compiler/compile';
import type { CompiledScore, Piece } from '../../core/types';
import { clone, type Music } from './context';
import { deriveDrums } from './drums';
import { copyNotes, isTune } from './melody';
import { buildModel } from './model';

/** Whether a piece has anything to derive. */
export const hasDerived = (p: Piece): boolean =>
  !!p.drums || p.moments.some((m) => m.drums !== undefined || (isTune(m) && !!m.copy));

/** Copies follow their source (harmony from `score` when given); a copy whose source is gone goes. */
export function deriveCopies(p: Piece, score: CompiledScore | null): void {
  p.moments = p.moments.filter(
    (m) => !(isTune(m) && m.copy) || p.moments.some((s) => s.id === m.copy!.of && isTune(s)),
  );
  for (const c of p.moments) {
    if (!isTune(c) || !c.copy) continue;
    const src = p.moments.find((m) => m.id === c.copy!.of);
    if (isTune(src) && !src.copy) copyNotes(p, score, c, src);
  }
}

/**
 * The derived moments of a piece, rewritten (copies read the harmony of `score`, the piece's own
 * compiled score when given). Returns `p` itself when nothing changes.
 */
export function derive(p: Piece, score: CompiledScore | null = null): Piece {
  if (!hasDerived(p)) return p;
  const q = clone(p);
  deriveCopies(q, score);
  deriveDrums(q);
  return JSON.stringify(q.moments) === JSON.stringify(p.moments) ? p : q;
}

/**
 * A piece ready to play: derived, compiled, derived again against its own harmony (copies read
 * the chords) and recompiled when that moved anything. Without derived moments: one compile.
 */
export function prepare(
  piece: Piece,
  compileFn: (p: Piece) => CompiledScore = compile,
): { piece: Piece; score: CompiledScore } {
  let p = derive(piece);
  let score = compileFn(p);
  const again = derive(p, score);
  if (again !== p) {
    p = again;
    score = compileFn(p);
  }
  return { piece: p, score };
}

/** The Music of a piece and its score (the score must be the piece's, e.g. from `prepare`). */
export const musicOf = (piece: Piece, score: CompiledScore): Music => ({
  piece,
  score,
  model: buildModel(piece, score),
});
/** `prepare` + `musicOf`. */
export function music(piece: Piece, compileFn?: (p: Piece) => CompiledScore): Music {
  const r = prepare(piece, compileFn);
  return musicOf(r.piece, r.score);
}
