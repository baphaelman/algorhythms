// The rows under the score (prototype v9): Rhythm (Pulse, Arpeggio, Wander), Volume (level),
// Sound (timbre) and key changes.
import { base62Id, hash32 } from '../../core/rng';
import type {
  DrumPart,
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
  songEnd,
  type Draft,
  type Made,
  type Music,
} from './context';
import { pulseBars, STEPS } from './drums';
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
  // with a tempo a Pulse is a grid: eighths, loud on the beats (the step and accents above)
  if (kind === 'pulse' && tempo) m.beat = gridFromPulse(p, m, 1);
  return m;
}

/**
 * A pulse's hits as a grid: 16 cells a bar from `at`, each hit in the cell nearest it, over its
 * bars (or the first `bars`); equal bars share a pattern. Exact for steps of ¼, ½, 1 … beats.
 */
export function gridFromPulse(p: Piece, m: PulseMoment, bars?: number): DrumPart {
  const bs = barSec(p);
  const nb = bars ?? pulseBars(p, m);
  const cell = bs / STEPS;
  const rows = Array.from({ length: nb }, () => Array<number>(STEPS).fill(0));
  const put = (t: Seconds, acc: number) => {
    if (!(acc > 0)) return;
    const c = Math.round(t / cell - 1e-6);
    const b = Math.floor(c / STEPS);
    if (b < nb && c >= 0) rows[b][c % STEPS] = Math.max(rows[b][c % STEPS], acc);
  };
  const len = m.pattern.length || 1;
  const end = Math.min(m.until - m.at, nb * bs);
  if (m.step > 0) {
    const r = m.restart && m.restart > 0 ? m.restart : end + 1;
    for (let c = 0; c * r < end; c++)
      for (let j = 0; j * m.step < r - 1e-9 && c * r + j * m.step < end - 1e-9; j++)
        put(c * r + j * m.step, m.pattern[j % len] ?? 0);
  }
  const patterns: DrumPart['patterns'] = {};
  const seen = new Map<string, string>();
  const ids: string[] = [];
  for (const row of rows) {
    const key = row.join(',');
    let id = seen.get(key);
    if (!id) {
      id = String.fromCharCode(65 + seen.size);
      seen.set(key, id);
      patterns[id] = { name: seen.size === 1 ? 'Main' : `Rhythm ${seen.size}`, rows: { '*': row } };
    }
    ids.push(id);
  }
  return { patterns, bars: ids };
}
/** A Pulse on a grid (`on`, with a tempo: its hits so far, in cells) or back to a Rate. */
export const setPulseGrid = (mu: Music, id: string, on: boolean): Piece =>
  apply(mu, (d) => {
    const m = momentById(d.p, id);
    if (m?.type !== 'pulse') return;
    if (!on) {
      delete m.beat;
      m.step = hasTempo(d.p) ? beatSec(d.p) / 2 : 0.25;
      m.pattern = [1, 0.6];
    } else if (hasTempo(d.p) && !m.beat) {
      m.beat = gridFromPulse(d.p, m);
      m.mode = 'together';
    }
  });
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
      if (n.beat) n.beat = m.beat ?? gridFromPulse(p, { ...m, mode: 'together' });
    }
    p.moments[i] = n;
  });
/** A rhythm's end (dragged edge, typed To): at most the song's end (S4), past its start. */
export const setRhythmUntil = (mu: Music, id: string, until: Seconds): Piece =>
  apply(mu, (d) => {
    const m = momentById(d.p, id);
    if (m && (m.type === 'pulse' || m.type === 'walk'))
      m.until = Math.max(m.at + 0.1, Math.min(until, songEnd(d.p, d.score)));
  });
/** (S4) A rhythm's start, typed: its end stays (at least 0.1 s after the start). */
export const setRhythmFrom = (mu: Music, id: string, at: Seconds): Piece =>
  apply(mu, (d) => {
    const m = momentById(d.p, id);
    if (m && (m.type === 'pulse' || m.type === 'walk'))
      m.at = Math.max(0, Math.min(at, m.until - 0.1));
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
    // a Rate or Accents choice replaces the grid
    if (f.step !== undefined || f.pattern !== undefined) delete m.beat;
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
/** A volume point's fields; `from: null` ramps from where the level is (no jump). */
export const setLevel = (
  mu: Music,
  id: string,
  f: Partial<Pick<LevelMoment, 'gain' | 'over' | 'at'>> & { from?: number | null },
): Piece =>
  apply(mu, (d) => {
    const m = momentById(d.p, id);
    if (m?.type !== 'level' || m.fromOf !== undefined) return;
    if (f.gain !== undefined) m.gain = clamp(f.gain, 0, 1.5);
    if (f.over !== undefined) m.over = Math.max(0, f.over);
    if (f.at !== undefined) m.at = Math.max(0, f.at);
    if (f.from === null) delete m.from;
    else if (f.from !== undefined) m.from = clamp(f.from, 0, 1.5);
  });

/**
 * Fades in: before each volume point with a `from`, a jump to it at the same time (over 0, so the
 * ramp starts there); jumps whose point is gone or has no `from` go. In array order, just before
 * their point (array order breaks ties at one time).
 */
export function deriveFades(p: Piece): void {
  if (!p.moments.some((m) => m.type === 'level' && (m.from !== undefined || m.fromOf || m.edge)))
    return;
  const kept = p.moments.filter((m) => !(m.type === 'level' && m.fromOf !== undefined));
  const used = new Set(kept.map((m) => m.id));
  const out: Moment[] = [];
  const tail: Moment[] = [];
  const jump = (m: LevelMoment, at: Seconds, gain: number): LevelMoment => {
    let n = 0;
    let id = base62Id(hash32(m.id, 'from'));
    while (used.has(id)) id = base62Id(hash32(m.id, 'from', ++n));
    used.add(id);
    const j: LevelMoment = { id, type: 'level', at, gain, over: 0, minOver: 0 };
    if (m.target !== undefined) j.target = JSON.parse(JSON.stringify(m.target));
    j.fromOf = m.id;
    return j;
  };
  for (const m of kept) {
    // L1: a channel's entry is silent from 0:00 (after the moments that open there) until it.
    if (m.type === 'level' && m.edge === 'enter') tail.push(jump(m, 0, 0));
    else if (m.type === 'level' && m.from !== undefined) out.push(jump(m, m.at, m.from));
    out.push(m);
  }
  p.moments = tail.length ? [...out, ...tail] : out;
}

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
/**
 * A key change at `at` (default: the key in effect there, to change in its panel; L2). A key
 * change already there is returned instead of a second one.
 */
export const addKeyChange = (mu: Music, at: Seconds, key?: Key): Made =>
  applyMade(mu, (d) => {
    const there = d.p.moments.find((m) => m.type === 'key' && Math.abs(m.at - at) < 1e-3);
    if (there) return there.id;
    const k = keyAtT(d.score, at);
    const m: KeyMoment = {
      id: d.id(),
      type: 'key',
      at,
      key: key ?? { tonic: k.tonic, scale: k.scale },
    };
    d.p.moments.push(m);
    return m.id;
  });
/** Move a key change to `at` (never to 0: the piece's key is there; nor onto another one). */
export const moveKeyChange = (mu: Music, id: string, at: Seconds): Piece =>
  apply(mu, (d) => {
    const m = momentById(d.p, id);
    if (m?.type !== 'key' || at < 1e-3) return;
    if (d.p.moments.some((x) => x !== m && x.type === 'key' && Math.abs(x.at - at) < 1e-3)) return;
    m.at = at;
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
