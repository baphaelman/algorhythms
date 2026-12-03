// The rows under the score (prototype v9): Rhythm (Pulse, Arpeggio, Wander), Volume (level),
// Sound (timbre) and key changes.
import { hash32 } from '../../core/rng';
import type {
  Key,
  KeyMoment,
  LevelMoment,
  Moment,
  Piece,
  PulseMoment,
  PulseMode,
  Seconds,
  TimbreMoment,
  WalkMoment,
} from '../../core/types';
import {
  apply,
  applyMade,
  barSec,
  beatSec,
  clamp,
  hasTempo,
  keyAtT,
  momentById,
  partVoices,
  singlePart,
  type Draft,
  type Made,
  type Music,
} from './context';
import { tonicName, tonicPc } from './theory';

export type RhythmKind = 'pulse' | 'arp' | 'wander';
/** A rhythm's kind: Wander (walk), Arpeggio (a pulse that moves through the lines) or Pulse. */
export function rhythmKind(m: Moment): RhythmKind | null {
  if (m.type === 'walk') return 'wander';
  if (m.type === 'pulse') return m.mode === 'together' ? 'pulse' : 'arp';
  return null;
}

/** A new rhythm moment over [at, until) on a part. */
export function rhythmMoment(
  d: Draft,
  part: string,
  at: Seconds,
  until: Seconds,
  kind: RhythmKind,
): PulseMoment | WalkMoment {
  const p = d.p;
  const tempo = hasTempo(p);
  if (kind === 'wander') {
    return {
      id: d.id(),
      type: 'walk',
      at,
      until,
      target: { part },
      grid: tempo ? beatSec(p) : 0.5,
      density: 0.5,
      steps: [-2, -1, 1, 2],
      stepGlide: 0.12,
      over: 'chord',
    };
  }
  const m: PulseMoment = {
    id: d.id(),
    type: 'pulse',
    at,
    until,
    target: { part },
    step: tempo ? beatSec(p) / 2 : 0.25,
    pattern: [1, 0.6],
    decay: 0.25,
    floor: 0.08,
    mode: kind === 'arp' ? 'up' : 'together',
  };
  if (kind === 'arp' && tempo) m.restart = barSec(p);
  return m;
}
/** A rhythm on a part over [at, until). */
export const addRhythm = (
  mu: Music,
  part: string,
  at: Seconds,
  until: Seconds,
  kind: RhythmKind = 'pulse',
): Made =>
  applyMade(mu, (d) => {
    const m = rhythmMoment(d, part, at, Math.max(at + 0.1, until), kind);
    d.p.moments.push(m);
    return m.id;
  });
/** Change a rhythm's kind (keeping its span, step and accents), or 'hold' to remove it. */
export const setRhythmKind = (mu: Music, id: string, kind: RhythmKind | 'hold'): Piece =>
  apply(mu, (d) => {
    const p = d.p;
    const m = momentById(p, id);
    if (!m || (m.type !== 'pulse' && m.type !== 'walk')) return;
    const i = p.moments.indexOf(m);
    if (kind === 'hold') {
      p.moments.splice(i, 1);
      return;
    }
    const part = singlePart(p, m.target) ?? '';
    const n = rhythmMoment(d, part, m.at, m.until, kind);
    n.id = m.id;
    n.target = m.target;
    if (n.type === 'pulse' && m.type === 'pulse') {
      Object.assign(n, { step: m.step, pattern: m.pattern, decay: m.decay, floor: m.floor });
      n.mode = kind === 'arp' ? (m.mode === 'together' ? 'up' : m.mode) : 'together';
    }
    p.moments[i] = n;
  });
/** A rhythm's end (dragged edge). */
export const setRhythmUntil = (mu: Music, id: string, until: Seconds): Piece =>
  apply(mu, (d) => {
    const m = momentById(d.p, id);
    if (m && (m.type === 'pulse' || m.type === 'walk')) m.until = Math.max(m.at + 0.1, until);
  });
/** Pulse fields the panel edits. */
export const setPulse = (
  mu: Music,
  id: string,
  f: Partial<Pick<PulseMoment, 'step' | 'pattern' | 'decay' | 'floor' | 'order'>> & {
    mode?: PulseMode;
  },
): Piece =>
  apply(mu, (d) => {
    const m = momentById(d.p, id);
    if (m?.type !== 'pulse') return;
    Object.assign(m, f);
    if (m.mode === 'order' && !m.order) m.order = [1, 2, 3];
  });
/** Wander fields the panel edits. */
export const setWander = (
  mu: Music,
  id: string,
  f: Partial<Pick<WalkMoment, 'density' | 'over' | 'grid' | 'steps' | 'stepGlide'>>,
): Piece =>
  apply(mu, (d) => {
    const m = momentById(d.p, id);
    if (m?.type === 'walk') Object.assign(m, f);
  });
/** Re-roll: a new seed (from the old one, so the same click gives the same new path). */
export const reroll = (mu: Music, id: string): Piece =>
  apply(mu, (d) => {
    const m = momentById(d.p, id);
    if (m) m.seed = hash32(m.seed ?? 0, m.id, 'reroll') & 0x7fffffff;
  });
/** Remove any moment. */
export const removeMoment = (mu: Music, id: string): Piece =>
  apply(mu, (d) => {
    d.p.moments = d.p.moments.filter((m) => m.id !== id);
  });
/** Move any moment to `at`. */
export const moveMoment = (mu: Music, id: string, at: Seconds): Piece =>
  apply(mu, (d) => {
    const m = momentById(d.p, id);
    if (!m) return;
    if ('until' in m && typeof m.until === 'number') m.until = Math.max(0, at) + (m.until - m.at);
    m.at = Math.max(0, at);
  });

// ------------------------------------------------------------------ Volume
/** A volume point on a part: its lines go to `gain` over one beat (half a second). */
export const addLevel = (mu: Music, part: string, at: Seconds, gain: number): Made =>
  applyMade(mu, (d) => {
    const m: LevelMoment = {
      id: d.id(),
      type: 'level',
      at,
      target: { part },
      gain: clamp(gain, 0, 1.5),
      over: hasTempo(d.p) ? beatSec(d.p) : 0.5,
    };
    d.p.moments.push(m);
    return m.id;
  });
export const setLevel = (
  mu: Music,
  id: string,
  f: Partial<Pick<LevelMoment, 'gain' | 'over' | 'at'>>,
): Piece =>
  apply(mu, (d) => {
    const m = momentById(d.p, id);
    if (m?.type !== 'level') return;
    if (f.gain !== undefined) m.gain = clamp(f.gain, 0, 1.5);
    if (f.over !== undefined) m.over = Math.max(0, f.over);
    if (f.at !== undefined) m.at = Math.max(0, f.at);
  });

// ------------------------------------------------------------------ Sound
/** A sound change on a part at `at` (default: bell, or glass on a bell part). */
export const addSound = (mu: Music, part: string, at: Seconds, preset?: string): Made =>
  applyMade(mu, (d) => {
    const cur = partVoices(d.p, part)[0]?.timbre;
    const m: TimbreMoment = {
      id: d.id(),
      type: 'timbre',
      at,
      target: { part },
      preset: preset ?? (cur === 'bell' ? 'glass' : 'bell'),
      fade: 1,
    };
    d.p.moments.push(m);
    return m.id;
  });
export const setSound = (
  mu: Music,
  id: string,
  f: Partial<Pick<TimbreMoment, 'preset' | 'fade'>>,
): Piece =>
  apply(mu, (d) => {
    const m = momentById(d.p, id);
    if (m?.type !== 'timbre') return;
    if (f.preset !== undefined) m.preset = f.preset;
    if (f.fade !== undefined) m.fade = Math.max(0, f.fade);
  });

// ------------------------------------------------------------------ Key
/** A key change at `at` (default: up a fourth, the same scale). */
export const addKeyChange = (mu: Music, at: Seconds, key?: Key): Made =>
  applyMade(mu, (d) => {
    const k = keyAtT(d.score, at);
    const m: KeyMoment = {
      id: d.id(),
      type: 'key',
      at,
      key: key ?? { tonic: tonicName(tonicPc(k) + 5, k.scale), scale: k.scale },
    };
    d.p.moments.push(m);
    return m.id;
  });
/** A key change's tonic (pitch class) or scale. */
export const setKeyChange = (
  mu: Music,
  id: string,
  f: { tonic?: number; scale?: Key['scale'] },
): Piece =>
  apply(mu, (d) => {
    const m = momentById(d.p, id);
    if (m?.type !== 'key') return;
    const scale = f.scale ?? m.key.scale;
    m.key = { ...m.key, scale, tonic: tonicName(f.tonic ?? tonicPc(m.key), scale) };
  });
