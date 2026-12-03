// Phase 2 L1: a melody's fades (in, out, ring) and a channel's entry and exit (Volume points).
import { pieceFades } from '../../core/compiler/fades';
import { ringsOut, timbreNamed } from '../../core/timbres';
import type { LevelMoment, Piece, Seconds, TuneMoment } from '../../core/types';
import {
  apply,
  barSec,
  beatSec,
  clamp,
  hasTempo,
  momentById,
  partVoices,
  type Music,
} from './context';

/**
 * What every melody the editor makes stores (owner's fade rule): phrase ends fade out over
 * 0.2 s, notes come in over 60 ms, and a struck sound rings for up to 3 s at a rest or the end.
 */
export const EDITOR_FADES = { restOut: 0.2, restIn: 0.06, ring: 3 } as const;

type FadeKey = keyof typeof EDITOR_FADES;
const KEYS: readonly FadeKey[] = ['restOut', 'restIn', 'ring'];

/** A copy's fades follow its source's (absent stays absent). */
export function copyFades(c: TuneMoment, src: TuneMoment): void {
  for (const k of KEYS) {
    if (src[k] !== undefined) c[k] = src[k];
    else delete c[k];
  }
}

/** A melody's fades as the compiler reads them (its own, else the piece's), and whether stored. */
export interface TuneFades {
  restOut: Seconds;
  restIn: Seconds;
  ring: Seconds;
  /** The melody stores its own (an editor-made melody); else these are the piece's defaults. */
  own: boolean;
}
export function tuneFades(p: Piece, m: TuneMoment): TuneFades {
  const f = pieceFades(p);
  return {
    restOut: m.restOut ?? f.restOut,
    restIn: m.restIn ?? f.restIn,
    ring: m.ring ?? 0,
    own: m.restOut !== undefined || m.restIn !== undefined || m.ring !== undefined,
  };
}

/**
 * Set a melody's fades. Changing one on a melody without its own writes all three (the others
 * at their current values, so it sounds the same but for the change).
 */
export const setTuneFades = (mu: Music, id: string, f: Partial<Record<FadeKey, Seconds>>): Piece =>
  apply(mu, (d) => {
    const m = momentById(d.p, id);
    if (m?.type !== 'tune' || m.copy) return;
    const cur = tuneFades(d.p, m);
    m.restOut ??= cur.restOut;
    m.restIn ??= cur.restIn;
    m.ring ??= cur.ring;
    for (const k of KEYS) {
      const v = f[k];
      if (v !== undefined) m[k] = clamp(Math.round(v * 1000) / 1000, 0, k === 'ring' ? 10 : 4);
    }
  });

/** Whether a channel's first line sounds struck and dies away (bells, plucks): its melodies ring. */
export function struckChannel(p: Piece, part: string): boolean {
  const v = partVoices(p, part)[0];
  return !!v && ringsOut(timbreNamed(v.timbre, p.timbres));
}

// ------------------------------------------------------------------ entry and exit

/** A channel's entry and exit points (the first of each). */
export function channelEdges(
  p: Piece,
  part: string,
): { enter: LevelMoment | null; leave: LevelMoment | null } {
  let enter: LevelMoment | null = null;
  let leave: LevelMoment | null = null;
  for (const m of p.moments) {
    if (m.type !== 'level' || !m.edge || m.fromOf !== undefined) continue;
    if (!m.target || typeof m.target !== 'object' || !('part' in m.target)) continue;
    if (m.target.part !== part) continue;
    if (m.edge === 'enter') enter ??= m;
    else leave ??= m;
  }
  return { enter, leave };
}

/** The default fade of an entry or exit: a beat (half a second without a tempo). */
export const edgeFadeDefault = (p: Piece): Seconds => (hasTempo(p) ? beatSec(p) : 0.5);

/** The time of an entry (its ramp's start) or an exit (its ramp's end). */
export const edgeTime = (m: LevelMoment): Seconds => (m.edge === 'leave' ? m.at + m.over : m.at);

/**
 * "Enters at" (t: the ramp starts there) or "Leaves at" (t: silent from there): writes, moves or
 * (t null) removes the channel's point. `fade` (default: the point's, else a beat) is the ramp.
 * Times are stored to the ms; an exit's ramp never starts before 0.
 */
export const setChannelEdge = (
  mu: Music,
  part: string,
  edge: 'enter' | 'leave',
  t: Seconds | null,
  fade?: Seconds,
): Piece =>
  apply(mu, (d) => {
    const p = d.p;
    const cur = channelEdges(p, part)[edge];
    if (t === null) {
      if (cur) p.moments.splice(p.moments.indexOf(cur), 1);
      return;
    }
    const time = Math.max(0, t);
    let over = Math.max(0, fade ?? cur?.over ?? edgeFadeDefault(p));
    if (edge === 'leave') over = Math.min(over, time);
    const r3 = (x: number) => Math.round(x * 1000) / 1000;
    const m: LevelMoment = cur ?? {
      id: d.id(),
      type: 'level',
      at: 0,
      target: { part },
      gain: edge === 'enter' ? 1 : 0,
      over: 0,
      edge,
    };
    m.over = r3(over);
    m.at = r3(edge === 'enter' ? time : time - over);
    if (edge === 'enter') m.from = 0;
    if (!cur) p.moments.push(m);
  });

/** Bar number (1-based) of a time with a tempo, else the time in seconds; 2 ms tolerance. */
export function edgeWords(p: Piece, t: Seconds): number {
  const bar = barSec(p);
  return bar > 0 ? Math.floor((t + 0.002) / bar) + 1 : Math.round(t * 1000) / 1000;
}
