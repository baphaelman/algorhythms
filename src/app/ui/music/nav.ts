/**
 * Keyboard reach on the Music board (PLAN §11.5): a cursor that the arrows move between the blocks
 * on a strip, from strip to strip, and between the lines on the score; Enter selects what it is
 * on. Pure: the strips in board order and the compiled voices in, the next cursor out.
 */

import { lifeAt } from '../../../core/query';
import type { CompiledVoice, MomentId } from '../../../core/types';

export type Cursor =
  | { kind: 'block'; strip: string; id: MomentId }
  /** A note on line `voice` (pool index): the one sounding at `t`. */
  | { kind: 'line'; voice: number; t: number };

export interface NavBlock {
  ids: readonly MomentId[];
  /** Where it acts: its arrival, and its held span [a, z). */
  at: number;
  a: number;
  z: number;
}
export interface NavStrip {
  id: string;
  blocks: readonly NavBlock[];
}
/** A held note on a line. */
export interface LineNote {
  t0: number;
  t1: number;
  p: number;
}
export type NavKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';

/** Shortest hold that counts as a note, seconds. */
const MIN_NOTE = 0.05;

/**
 * A line's notes: its holds (a segment that keeps its pitch, while the voice sounds), adjacent
 * holds at one pitch merged. A line that only glides gives its segments, each at its end pitch.
 */
export function lineNotes(v: CompiledVoice): LineNote[] {
  const out: LineNote[] = [];
  const alive = v.segments.filter((s) => lifeAt(v, (s.t0 + s.t1) / 2));
  for (const s of alive) {
    if (Math.abs(s.p1 - s.p0) > 1e-6 || s.t1 - s.t0 < MIN_NOTE) continue;
    const last = out[out.length - 1];
    if (last && Math.abs(last.t1 - s.t0) < 1e-6 && last.p === s.p0) last.t1 = s.t1;
    else out.push({ t0: s.t0, t1: s.t1, p: s.p0 });
  }
  if (out.length) return out;
  return alive.filter((s) => s.t1 > s.t0).map((s) => ({ t0: s.t0, t1: s.t1, p: s.p1 }));
}

/** The note of `notes` sounding at `t`, else the nearest one (-1: none). */
function noteIndex(notes: readonly LineNote[], t: number): number {
  let best = -1;
  let bd = Infinity;
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i]!;
    const d = t < n.t0 ? n.t0 - t : t >= n.t1 ? t - n.t1 : 0;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}

const mid = (n: LineNote): number => (n.t0 + n.t1) / 2;

/** The lines with a note at `t`, highest first. */
export function linesAt(
  voices: readonly CompiledVoice[],
  t: number,
): { voice: number; p: number; t: number }[] {
  const out: { voice: number; p: number; t: number }[] = [];
  for (const v of voices) {
    const n = lineNotes(v).find((x) => x.t0 <= t && t < x.t1);
    if (n) out.push({ voice: v.index, p: n.p, t });
  }
  return out.sort((a, b) => b.p - a.p || a.voice - b.voice);
}

/** The top line at `t`; with none sounding there, the line whose note is nearest in time. */
function lineNear(voices: readonly CompiledVoice[], t: number): Cursor | null {
  const at = linesAt(voices, t)[0];
  if (at) return { kind: 'line', voice: at.voice, t };
  let best: { voice: number; t: number; d: number; p: number } | null = null;
  for (const v of voices) {
    const ns = lineNotes(v);
    const i = noteIndex(ns, t);
    if (i < 0) continue;
    const n = ns[i]!;
    const d = t < n.t0 ? n.t0 - t : t >= n.t1 ? t - n.t1 : 0;
    if (!best || d < best.d - 1e-9 || (Math.abs(d - best.d) <= 1e-9 && n.p > best.p)) {
      best = { voice: v.index, t: mid(n), d, p: n.p };
    }
  }
  return best && { kind: 'line', voice: best.voice, t: best.t };
}

const usable = (strips: readonly NavStrip[]): NavStrip[] => strips.filter((s) => s.blocks.length);

/** The block on `strip` holding `t`, else the one acting nearest to it. */
function blockNear(strip: NavStrip, t: number): Cursor {
  let best = strip.blocks[0]!;
  let bd = Infinity;
  for (const b of strip.blocks) {
    const d = t >= b.a && t < b.z ? -1 : Math.abs(b.at - t);
    if (d < bd) {
      bd = d;
      best = b;
    }
  }
  return { kind: 'block', strip: strip.id, id: best.ids[0]! };
}

/** Where the cursor is: its strip and block indices, or null when the block is gone. */
function find(
  strips: readonly NavStrip[],
  cur: Extract<Cursor, { kind: 'block' }>,
): { s: number; b: number } | null {
  for (let s = 0; s < strips.length; s++) {
    const b = strips[s]!.blocks.findIndex((x) => x.ids.includes(cur.id));
    if (b >= 0) return { s, b };
  }
  return null;
}

/** The time the cursor stands at. */
export function cursorTime(strips: readonly NavStrip[], cur: Cursor): number {
  if (cur.kind === 'line') return cur.t;
  for (const s of strips) {
    const b = s.blocks.find((x) => x.ids.includes(cur.id));
    if (b) return Math.max(b.a, b.at);
  }
  return 0;
}

/**
 * Where the cursor starts when the board takes keyboard focus: on the selection when it is a
 * block or a note, else the first block at or after `t` (the playhead) on the first strip, else
 * the top line there.
 */
export function firstCursor(
  strips: readonly NavStrip[],
  voices: readonly CompiledVoice[],
  t: number,
  sel?: Cursor | null,
): Cursor | null {
  const ss = usable(strips);
  if (sel?.kind === 'block' && find(ss, sel)) return sel;
  if (sel?.kind === 'line' && voices[sel.voice]) return sel;
  if (ss.length) return blockNear(ss[0]!, t);
  return lineNear(voices, t);
}

/**
 * The cursor after an arrow key: ← → the previous or next block on its strip, or note on its line;
 * ↑ ↓ the strip above or below (the block nearest in time), down from the last strip onto the
 * score's top line, then line by line by pitch at that time; up from the top line back to the
 * last strip. At an edge it stays.
 */
export function moveCursor(
  strips: readonly NavStrip[],
  voices: readonly CompiledVoice[],
  cur: Cursor,
  key: NavKey,
): Cursor {
  const ss = usable(strips);
  if (cur.kind === 'block') {
    const at = find(ss, cur);
    if (!at) return firstCursor(ss, voices, 0) ?? cur;
    const strip = ss[at.s]!;
    const b = strip.blocks[at.b]!;
    const t = Math.max(b.a, b.at);
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      const n = strip.blocks[at.b + (key === 'ArrowLeft' ? -1 : 1)];
      return n ? { kind: 'block', strip: strip.id, id: n.ids[0]! } : cur;
    }
    if (key === 'ArrowUp') return at.s > 0 ? blockNear(ss[at.s - 1]!, t) : cur;
    if (at.s < ss.length - 1) return blockNear(ss[at.s + 1]!, t);
    return lineNear(voices, t + 1e-3) ?? cur;
  }
  const v = voices[cur.voice];
  if (!v) return firstCursor(ss, voices, cur.t) ?? cur;
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const ns = lineNotes(v);
    const i = noteIndex(ns, cur.t);
    const n = ns[i + (key === 'ArrowLeft' ? -1 : 1)];
    return n ? { kind: 'line', voice: cur.voice, t: mid(n) } : cur;
  }
  const lines = linesAt(voices, cur.t);
  const i = lines.findIndex((l) => l.voice === cur.voice);
  if (key === 'ArrowUp') {
    if (i > 0) return { kind: 'line', voice: lines[i - 1]!.voice, t: cur.t };
    return ss.length ? blockNear(ss[ss.length - 1]!, cur.t) : cur;
  }
  if (i >= 0 && i < lines.length - 1) return { kind: 'line', voice: lines[i + 1]!.voice, t: cur.t };
  return cur;
}
