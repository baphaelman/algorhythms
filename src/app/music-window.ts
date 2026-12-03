/**
 * The Music board's window (phase 2 J1, owner's "Music editor window"): what the board opens on,
 * the − / + steps, and the foot's readout. Pure.
 *
 * - A piece opens on its stored `view.window`, or, when it stores the schema's default (20 s, which
 *   says nothing), on about 8 bars with a tempo, else 20 s. A song that fits stays whole (Fit).
 * - − / + step along bars (1, 2, 4, 8 … with a tempo) or seconds (2, 5, 10, 20 …), never under 2 s;
 *   stepping out past the song shows it whole.
 */

import { DEFAULT_VIEW } from '../core/defaults';
import type { Piece, Seconds } from '../core/types';
import { barSec } from './music/context';

/** The board's narrowest window, s (the zoom floor). */
export const MIN_WINDOW: Seconds = 2;
/** Bars a piece with a tempo opens on. */
export const OPEN_BARS = 8;
/** Seconds a piece without a tempo opens on. */
export const OPEN_SECONDS: Seconds = 20;

const BAR_STEPS = [1, 2, 4, 8, 16, 32, 64, 128, 256];
const SECOND_STEPS = [2, 5, 10, 20, 40, 80, 160, 320, 640];

/** The window a piece opens on when it stores none of its own: 8 bars, or 20 s. */
export function defaultWindow(piece: Piece): Seconds {
  const bar = barSec(piece);
  return Math.max(MIN_WINDOW, bar > 0 ? OPEN_BARS * bar : OPEN_SECONDS);
}

/** The window the piece stores, or its default when it stores the schema's (see above). */
export function storedWindow(piece: Piece): Seconds {
  const w = piece.view.window;
  return Number.isFinite(w) && w > 0 && w !== DEFAULT_VIEW.window
    ? Math.max(MIN_WINDOW, w)
    : defaultWindow(piece);
}

/** What the board opens on for a song `D` s long: `fit` when the window covers it. */
export function openWindow(piece: Piece, D: Seconds): { window: Seconds; fit: boolean } {
  const window = storedWindow(piece);
  return { window, fit: window >= D - 1e-6 };
}

/** The step ladder in seconds (bars × bar length with a tempo), each at least 2 s, ascending. The
 * wheel and a pinch still reach 2 s between them. */
export function windowSteps(piece: Piece): Seconds[] {
  const bar = barSec(piece);
  const raw = bar > 0 ? BAR_STEPS.map((n) => n * bar) : SECOND_STEPS;
  const out: Seconds[] = [];
  for (const w of raw) if (w >= MIN_WINDOW - 1e-9) out.push(w);
  if (!out.length) out.push(MIN_WINDOW);
  return out;
}

/**
 * The next window from `w` in direction `dir` (+1 zooms in: a narrower window; −1 zooms out).
 * Returns Infinity when stepping out reaches the whole song (`D`): show it whole.
 */
export function stepWindow(piece: Piece, w: Seconds, dir: 1 | -1, D: Seconds): Seconds {
  const steps = windowSteps(piece);
  const eps = 1e-6 * Math.max(1, w);
  if (dir > 0) {
    let next = steps[0]!;
    for (const s of steps) if (s < w - eps) next = s;
    return Math.min(next, w);
  }
  const next = steps.find((s) => s > w + eps);
  return next === undefined || next >= D - 1e-6 ? Infinity : next;
}

/**
 * The window a FIT toggle returns to: the last window, or (none, or the song fits it) the widest
 * step under the song. Null when no step is under the song (a song of 2 s or less).
 */
export function unfitWindow(piece: Piece, last: Seconds | null, D: Seconds): Seconds | null {
  if (last !== null && last < D - 1e-6) return last;
  const under = windowSteps(piece).filter((s) => s < D - 1e-6);
  return under.length ? under[under.length - 1]! : null;
}

const trim = (n: number): string => String(Number(n.toFixed(1)));

/** The foot's readout: "8 bars", "1 bar", "1.5 bars" with a tempo; else "20 s". */
export function windowReadout(piece: Piece, w: Seconds): string {
  const bar = barSec(piece);
  if (bar > 0) {
    const n = w / bar;
    const s = n >= 2 ? String(Math.round(n)) : trim(n);
    return `${s} ${s === '1' ? 'bar' : 'bars'}`;
  }
  return `${w >= 10 ? String(Math.round(w)) : trim(w)} s`;
}
