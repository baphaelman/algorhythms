// Derive passes: tune copies and drum pulses are written from their sources before every compile.
// Idempotent; a piece without copies or drums comes back as the same object.
import { canonicalPiece } from '../../core/canonical';
import { compile } from '../../core/compiler/compile';
import { jsonEqual } from '../../core/schema';
import type { CompiledScore, Piece } from '../../core/types';
import { clone, type Music } from './context';
import { deriveDrums, derivePulseGrids } from './drums';
import { copyNotes, isTune } from './melody';
import { buildModel } from './model';
import { deriveFades } from './rows';

/** Whether a piece has anything to derive. */
export const hasDerived = (p: Piece): boolean =>
  !!p.drums ||
  p.moments.some(
    (m) =>
      m.drums !== undefined ||
      (isTune(m) && !!m.copy) ||
      (m.type === 'pulse' && !!m.beat) ||
      (m.type === 'level' && (m.from !== undefined || m.fromOf !== undefined || !!m.edge)),
  );

/**
 * A copy whose source is gone goes; with a score (`prepare`: the piece without copies), copies
 * are rewritten from their source, reading its harmony.
 */
export function deriveCopies(p: Piece, score: CompiledScore | null): void {
  p.moments = p.moments.filter(
    (m) => !(isTune(m) && m.copy) || p.moments.some((s) => s.id === m.copy!.of && isTune(s)),
  );
  if (!score) return;
  for (const c of p.moments) {
    if (!isTune(c) || !c.copy) continue;
    const src = p.moments.find((m) => m.id === c.copy!.of);
    if (isTune(src) && !src.copy) copyNotes(p, score, c, src);
  }
}

/**
 * The derived moments of a piece, rewritten: drum pulses, grid pulses' steps, fade-in jumps,
 * orphan copies removed and, given the
 * score of the piece without copies, the copies' notes. Returns `p` itself when nothing changes.
 */
export function derive(p: Piece, score: CompiledScore | null = null): Piece {
  if (!hasDerived(p)) return p;
  const q = clone(p);
  deriveCopies(q, score);
  deriveDrums(q);
  derivePulseGrids(q);
  deriveFades(q);
  const c = canonicalPiece(q);
  return jsonEqual(c.moments, p.moments) ? p : c;
}

/** The piece with every copy silent (its notes empty): the harmony copies are read against. */
export function withoutCopies(p: Piece): Piece {
  if (!p.moments.some((m) => isTune(m) && m.copy)) return p;
  return { ...p, moments: p.moments.map((m) => (isTune(m) && m.copy ? { ...m, notes: [] } : m)) };
}

/**
 * A piece ready to play: derived and compiled. Copies read the harmony of the piece without
 * copies (so a harmony copy never chases itself): one extra compile when there are copies.
 * `prepare(prepare(p).piece).piece` is that same object.
 */
export function prepare(
  piece: Piece,
  compileFn: (p: Piece) => CompiledScore = compile,
): { piece: Piece; score: CompiledScore } {
  let p = derive(piece);
  if (p.moments.some((m) => isTune(m) && m.copy)) p = derive(p, compileFn(withoutCopies(p)));
  return { piece: p, score: compileFn(p) };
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
