/**
 * Where a drag on the Music board lands in time (prototype v9 `snapT`): with a tempo, to the beat
 * (half-beats when zoomed in to under 24 beats); with no tempo, to another moment's start or end
 * within 8 px, else to 0.05 s. Alt places freely.
 */

import type { Piece } from '../../../core/types';

export interface SnapView {
  /** Pixels per second on the board. */
  pps: number;
  /** The board's time window, seconds. */
  window: number;
}

export function snapT(
  piece: Piece,
  t: number,
  v: SnapView,
  opts: { alt?: boolean; exclude?: readonly string[] } = {},
): number {
  if (opts.alt) return Math.max(0, t);
  const bpm = piece.view.gridBpm;
  if (bpm) {
    const beat = 60 / bpm;
    const b = beat / (v.window / beat < 24 ? 2 : 1);
    return Math.max(0, Math.round(t / b) * b);
  }
  const tol = 8 / Math.max(1e-6, v.pps);
  let best = Math.round(t * 20) / 20;
  let bd = tol;
  for (const m of piece.moments) {
    if (opts.exclude?.includes(m.id)) continue;
    const until = (m as { until?: unknown }).until;
    for (const c of [m.at, typeof until === 'number' ? until : NaN]) {
      if (Math.abs(c - t) < bd) {
        bd = Math.abs(c - t);
        best = c;
      }
    }
  }
  const end = piece.end.at;
  if (typeof end === 'number' && Math.abs(end - t) < bd) best = end;
  return Math.max(0, best);
}

/**
 * Where a key change's ▼ lands when dragged (L2): on a bar line (Alt: a beat), never at 0 (the
 * piece's key). Without a tempo: `free` (Alt: unsnapped).
 */
export function snapKeyChange(
  piece: Piece,
  t: number,
  alt: boolean,
  free: (t: number) => number,
): number {
  const bpm = piece.view.gridBpm;
  if (!bpm) return Math.max(0.05, alt ? t : free(t));
  const beat = 60 / bpm;
  const u = alt ? beat : beat * (piece.view.meter ?? 4);
  return Math.max(u, Math.round(t / u) * u);
}
