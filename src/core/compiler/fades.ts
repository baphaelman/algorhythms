/**
 * Fades by default (M13, `Piece.defaults.fades`): an establishing chord or unison from silence
 * fades in (FADE_DEFAULTS.establish), a tune rest fades out over `restOut` and the line comes back
 * over `restIn` instead of cutting, and a level ramp is never shorter than `levelMin` (a `level`
 * with `over: 0` included). Each piece-wide length is overridden per moment: a chord's or
 * unison's `fadeIn`, a tune's `restOut` / `restIn` (its rests and the comebacks into its notes),
 * a level's `minOver`. `FADES_CLASSIC` is the behaviour before M13. A struck timbre keeps its
 * strike: the piece-wide establish and comeback fades don't apply to it (an explicit one does).
 */

import type { Piece, Seconds } from '../types';
import { REST_ATTACK, REST_FADE } from './rests';

export interface Fades {
  establish: Seconds;
  restOut: Seconds;
  restIn: Seconds;
  levelMin: Seconds;
}

/** The defaults (owner's fade rule; M13). */
export const FADE_DEFAULTS: Readonly<Fades> = {
  establish: 0.5,
  restOut: 0.2,
  restIn: 0.05,
  levelMin: 0.03,
};

/** Before M13: no establishing fade, 20 ms rest fade-out, 10 ms comeback, level steps. */
export const FADES_CLASSIC: Readonly<Fades> = {
  establish: 0,
  restOut: REST_FADE,
  restIn: REST_ATTACK,
  levelMin: 0,
};

/** A non-negative finite length, else `fallback`. */
export function fadeLength(x: unknown, fallback: Seconds): Seconds {
  return typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : fallback;
}

/** The piece's fades: its `defaults.fades` over FADE_DEFAULTS. */
export function pieceFades(piece: Pick<Piece, 'defaults'>): Fades {
  const f = piece.defaults?.fades;
  return {
    establish: fadeLength(f?.establish, FADE_DEFAULTS.establish),
    restOut: fadeLength(f?.restOut, FADE_DEFAULTS.restOut),
    restIn: fadeLength(f?.restIn, FADE_DEFAULTS.restIn),
    levelMin: fadeLength(f?.levelMin, FADE_DEFAULTS.levelMin),
  };
}
