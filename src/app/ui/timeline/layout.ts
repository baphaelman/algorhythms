/**
 * The timeline strip's pure layout (phase 2, prototype v9 `strip.ts` / `ui.ts`): the time axis,
 * ruler ticks, labels that fit (or are not drawn) and held blocks. No DOM or canvas: text width
 * comes in as a `Measure`, so it is unit-tested.
 */

/** Seconds ↔ px along a strip. `x0`..`x1` is the drawn part (after the gutter). */
export interface Axis {
  X: (t: number) => number;
  T: (x: number) => number;
  x0: number;
  x1: number;
}

/** An axis showing [0, end] seconds across [x0, x1] px. */
export function linearAxis(end: number, x0: number, x1: number): Axis {
  const pps = (x1 - x0) / Math.max(1e-6, end);
  return { X: (t) => x0 + t * pps, T: (x) => (x - x0) / pps, x0, x1 };
}

/** A piece's tempo grid; null without one (the ruler shows seconds). */
export interface Tempo {
  bpm: number;
  /** Beats per bar. */
  meter: number;
}

export const beatSec = (tp: Tempo) => 60 / tp.bpm;
export const barSec = (tp: Tempo) => (60 / tp.bpm) * tp.meter;

/** bar:beat, 1-based (beats rounded to 1/100, so 14:4.999 reads 15:1). */
export function barBeat(t: number, tp: Tempo): { bar: number; beat: number } {
  const b = Math.round((t / beatSec(tp)) * 100) / 100;
  const bar = Math.floor(b / tp.meter + 1e-9);
  return { bar: bar + 1, beat: Math.round((b - bar * tp.meter + 1) * 100) / 100 };
}

const num = (v: number, d = 2) => String(Number(v.toFixed(d)));
export const pad2 = (n: number) => String(n).padStart(2, '0');

/** "bar 5", "bar 5:3" or "12.5 s". */
export function timeLabel(t: number, tp: Tempo | null): string {
  if (!tp) return `${num(t, 1)} s`;
  const { bar, beat } = barBeat(t, tp);
  return `bar ${bar}${beat !== 1 ? `:${num(beat)}` : ''}`;
}

/** The ruler's ticks: every bar (thinned to ≥ 28 px) as "01", or seconds as "0:15" (≥ 40 px). */
export function rulerTicks(ax: Axis, end: number, tp: Tempo | null): { x: number; text: string }[] {
  const pps = ax.X(1) - ax.X(0);
  const out: { x: number; text: string }[] = [];
  if (tp) {
    const bs = barSec(tp);
    const every = Math.max(1, Math.ceil(28 / Math.max(1e-9, bs * pps)));
    for (let i = 0; i * bs <= end + 1e-9; i += every)
      out.push({ x: ax.X(i * bs), text: pad2(i + 1) });
  } else {
    const step = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300].find((s) => s * pps >= 40) ?? 600;
    for (let t = 0; t <= end + 1e-9; t += step) {
      out.push({ x: ax.X(t), text: `${Math.floor(t / 60)}:${pad2(Math.floor(t % 60))}` });
    }
  }
  return out;
}

/** Snaps a time to the bar (with a tempo) or to 0.1 s. */
export function snapTime(t: number, tp: Tempo | null): number {
  if (!tp) return Math.max(0, Math.round(t * 10) / 10);
  const bs = barSec(tp);
  return Math.max(0, Math.round(t / bs) * bs);
}

// ------------------------------------------------------------------ labels that fit

/** Text width in px for the current font. */
export type Measure = (text: string) => number;

/** The first of `forms` that fits in [x0, x1] with `pad` each side; null when none fits. */
export function fitLabel(
  measure: Measure,
  forms: readonly (string | null | undefined)[],
  x0: number,
  x1: number,
  pad = 4,
): { text: string; x: number; w: number } | null {
  for (const t of forms) {
    if (!t) continue;
    const w = measure(t);
    if (x0 + pad + w <= x1 - pad) return { text: t, x: x0 + pad, w };
  }
  return null;
}

/** Shorter forms of a label, whole words only: "Up a third, home" → "Up a third", "Up a", "Up". */
export function wordForms(s: string): string[] {
  const w = s.split(/\s+/).filter(Boolean);
  const out = [s];
  for (let n = w.length - 1; n >= 1; n--) {
    const f = w
      .slice(0, n)
      .join(' ')
      .replace(/[,·:;–-]+$/, '');
    if (f && f !== out[out.length - 1]) out.push(f);
  }
  return out;
}

/** Forms for `n` items at one place: all of them, the first with a count, then the count. */
export function groupForms(first: readonly string[], all: string, n: number): string[] {
  if (n <= 1) return [...first];
  return [all, ...first.map((f) => `${f} +${n - 1}`), `×${n}`];
}

// ------------------------------------------------------------------ held blocks

/**
 * A block on a strip row (sections, chord strips, poster rows, the video section): held from
 * `start` until `end` (default: the next block's start; the last one to the row's end).
 */
export interface TimelineBlock {
  /** Identity for hover and selection. */
  key: string;
  /** Where its sound starts (a landing chord: before its own time). */
  start: number;
  end?: number;
  /** The glide or arrival: a ramp from `start` to here. */
  arrive?: number;
  /** The moment's own time when the block starts earlier (a landing): a small tick. */
  land?: number;
  /** The full label (also the hover tip). */
  label: string;
  /** Shorter forms of the label, longest first (default: `wordForms(label)`). */
  forms?: readonly string[];
  /** Moments this block stands for (counts as `+n` / `×n`), default 1. */
  count?: number;
  color?: string;
  alpha?: number;
  on?: boolean;
  dim?: boolean;
  /** Anything the row's handlers want back from a hit. */
  data?: unknown;
}

/** A block laid out in px; blocks starting within `joinPx` of each other are joined. */
export interface LaidBlock {
  /** The first block of the join; its key is the laid block's key. */
  block: TimelineBlock;
  keys: string[];
  /** Start and end x (unclipped). */
  a: number;
  z: number;
  ramp: [number, number] | null;
  tick: number | null;
  /** Label forms to try, longest first. */
  forms: string[];
  /** The hover tip. */
  tip: string;
  on: boolean;
}

/** Lays blocks out on an axis: sorted, joined when closer than `joinPx`, held to the next. */
export function layoutBlocks(
  blocks: readonly TimelineBlock[],
  ax: Axis,
  until: number,
  joinPx = 4,
): LaidBlock[] {
  const sorted = [...blocks].sort((p, q) => p.start - q.start);
  const groups: { bs: TimelineBlock[]; a: number }[] = [];
  for (const b of sorted) {
    const a = ax.X(b.start);
    const last = groups[groups.length - 1];
    if (last && a - last.a < joinPx) last.bs.push(b);
    else groups.push({ bs: [b], a });
  }
  return groups.map((g, i) => {
    const b = g.bs[0];
    const next = groups[i + 1];
    const ownEnd = g.bs.reduce<number | null>(
      (m, x) => (x.end === undefined ? m : Math.max(m ?? -Infinity, x.end)),
      null,
    );
    const z =
      ownEnd !== null
        ? Math.max(g.a, ax.X(ownEnd))
        : next
          ? Math.max(g.a, next.a)
          : Math.max(ax.X(until), g.a + 6);
    const labels: string[] = [];
    let n = 0;
    for (const x of g.bs) {
      n += x.count ?? 1;
      if (!labels.includes(x.label)) labels.push(x.label);
    }
    const first = b.forms ? [...b.forms] : wordForms(b.label);
    const forms = n > 1 || labels.length > 1 ? groupForms(first, labels.join(' · '), n) : first;
    return {
      block: b,
      keys: g.bs.map((x) => x.key),
      a: g.a,
      z,
      ramp: b.arrive !== undefined && b.arrive > b.start ? [g.a, ax.X(b.arrive)] : null,
      tick: b.land !== undefined && b.land > b.start + 1e-6 ? ax.X(b.land) : null,
      forms,
      tip: labels.join(' · '),
      on: g.bs.some((x) => x.on),
    };
  });
}
