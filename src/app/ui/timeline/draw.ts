/**
 * The timeline strip's canvas drawing (phase 2, prototype v9): held blocks with their ramps and
 * land ticks, labels that fit (or are not drawn), the ruler (bars or seconds, the range, key
 * markers) and the sections row. Every function draws one row and returns its hit boxes; nothing
 * here reads the store. Music's board (builder C) draws its chord strips with `drawBlocks`.
 */

import {
  fitLabel,
  layoutBlocks,
  rulerTicks,
  timeLabel,
  type Axis,
  type LaidBlock,
  type Tempo,
  type TimelineBlock,
} from './layout';
import type { Section } from './sections';

export const MONO = `ui-monospace, 'SF Mono', Menlo, Consolas, monospace`;

/** The app's colour tokens, as a strip draws with them. */
export interface StripColors {
  paper: string;
  ink: string;
  ink2: string;
  rule: string;
  accent: string;
  panel: string;
}

/** Reads the tokens from an element's computed style (light or dark follows the theme). */
export function readColors(el: Element): StripColors {
  const cs = getComputedStyle(el);
  const v = (n: string, d: string) => cs.getPropertyValue(n).trim() || d;
  return {
    paper: v('--paper', '#0f1217'),
    ink: v('--ink', '#e4e8ee'),
    ink2: v('--ink-2', '#8d97a5'),
    rule: v('--rule', '#262c36'),
    accent: v('--accent', '#ff8f5a'),
    panel: v('--panel', '#181d25'),
  };
}

/** A hit box on a strip; `kind` and `data` go back to the row's handler. */
export interface Hit {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: string;
  data?: unknown;
  cursor?: string;
  /** The hover tip (full label). */
  tip?: string;
  /** Hover key: the block under the pointer is drawn lit. */
  hk?: string;
}

/** The last hit at (x, y) (later rows and items win). */
export function hitAt(hits: readonly Hit[], x: number, y: number): Hit | null {
  for (let i = hits.length - 1; i >= 0; i--) {
    const h = hits[i];
    if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h;
  }
  return null;
}

/** Every label drawn on a canvas this frame, with the box it had to fit in (tests, checks). */
export interface Drawn {
  row: string;
  x: number;
  y: number;
  w: number;
  x0: number;
  x1: number;
  text: string;
}
export const DRAWN: Record<string, Drawn[]> = {};
let cur = '';
/** Starts recording a canvas's labels (call before drawing it). */
export function beginLabels(canvas: string): void {
  cur = canvas;
  DRAWN[canvas] = [];
}

/** Draws the first form that fits [x0, x1]; nothing when none fits. */
export function drawLabel(
  g: CanvasRenderingContext2D,
  row: string,
  forms: readonly (string | null | undefined)[],
  x0: number,
  x1: number,
  y: number,
  color: string,
  font = '10px',
  pad = 4,
): string | null {
  g.font = `${font} ${MONO}`;
  const f = fitLabel((t) => g.measureText(t).width, forms, x0, x1, pad);
  if (!f) return null;
  g.fillStyle = color;
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.fillText(f.text, f.x, y);
  (DRAWN[cur] ??= []).push({ row, x: f.x, y, w: f.w, x0, x1, text: f.text });
  return f.text;
}

/** A right-aligned gutter label ending at `x1` that must fit from `x0`. */
export function drawGutter(
  g: CanvasRenderingContext2D,
  forms: readonly string[],
  x0: number,
  x1: number,
  y: number,
  color: string,
  font = '9.5px',
): string | null {
  g.font = `${font} ${MONO}`;
  for (const t of forms) {
    const w = g.measureText(t).width;
    if (x1 - w >= x0) {
      g.fillStyle = color;
      g.textAlign = 'right';
      g.textBaseline = 'middle';
      g.fillText(t, x1, y);
      (DRAWN[cur] ??= []).push({ row: 'gutter', x: x1 - w, y, w, x0, x1, text: t });
      return t;
    }
  }
  return null;
}

/** How a held block looks. */
export interface HeldStyle {
  a: number;
  z: number;
  ramp?: [number, number] | null;
  tick?: number | null;
  on?: boolean;
  hover?: boolean;
  dim?: boolean;
  color?: string;
  alpha?: number;
}

/** A moment held from its start until the next one: a tinted box, its glide a rising ramp. */
export function drawHeld(
  g: CanvasRenderingContext2D,
  k: StripColors,
  x0: number,
  x1: number,
  y: number,
  h: number,
  b: HeldStyle,
): void {
  const a = Math.max(x0, b.a);
  const z = Math.min(x1, b.z - 1);
  if (z <= a) return;
  const col = b.color ?? k.ink2;
  const base = b.alpha ?? 0.12;
  g.fillStyle = col;
  g.globalAlpha = b.dim ? base * 0.5 : b.hover ? Math.min(1, base * 1.9) : base;
  g.fillRect(a, y, z - a, h);
  if (b.ramp) {
    const r0 = b.ramp[0];
    const r1 = Math.min(b.ramp[1], b.z - 1);
    g.save();
    g.beginPath();
    g.rect(a, y, z - a, h);
    g.clip();
    g.globalAlpha = b.dim ? 0.15 : 0.3;
    g.beginPath();
    g.moveTo(r0, y + h);
    g.lineTo(r1, y);
    g.lineTo(r1, y + h);
    g.closePath();
    g.fill();
    g.restore();
  }
  if (b.a >= x0 - 0.5) {
    g.globalAlpha = b.dim ? 0.4 : 0.85;
    g.fillRect(Math.round(b.a), y, 1, h);
  }
  if (b.tick != null && b.tick >= a && b.tick <= z) {
    const t = Math.round(b.tick);
    const th = Math.min(5, Math.round(h / 3));
    g.globalAlpha = b.dim ? 0.4 : 0.85;
    g.fillRect(t, y, 1, th);
    g.fillRect(t, y + h - th, 1, th);
  }
  g.globalAlpha = 1;
  if (b.on) {
    g.fillStyle = k.accent;
    g.globalAlpha = 0.16;
    g.fillRect(a, y, z - a, h);
    g.globalAlpha = 1;
    g.strokeStyle = k.accent;
    g.lineWidth = 1;
    g.strokeRect(a + 0.5, y + 0.5, z - a - 1, h - 1);
  } else if (b.hover) {
    g.strokeStyle = k.ink2;
    g.lineWidth = 1;
    g.strokeRect(a + 0.5, y + 0.5, z - a - 1, h - 1);
  }
}

/** Options for a row of blocks. */
export interface BlocksOptions {
  /** The row's name in `DRAWN` (checks). */
  row: string;
  /** Where the last block ends (seconds). */
  until: number;
  /** The hover key under the pointer. */
  hover?: string | null;
  font?: string;
  /** Label colour (default ink; a selected block's: accent). */
  text?: string;
  joinPx?: number;
  /** Hit kind (default 'block'). */
  kind?: string;
  cursor?: string;
}

/**
 * A row of held blocks (sections, chord strips, poster rows): joined when they start together,
 * labelled with the longest form that fits, the full text as the hover tip. Returns the hits,
 * each with the laid block as `data`.
 */
export function drawBlocks(
  g: CanvasRenderingContext2D,
  k: StripColors,
  ax: Axis,
  y: number,
  h: number,
  blocks: readonly TimelineBlock[],
  o: BlocksOptions,
): Hit[] {
  const hits: Hit[] = [];
  for (const L of layoutBlocks(blocks, ax, o.until, o.joinPx)) {
    if (L.z < ax.x0 || L.a > ax.x1) continue;
    const b = L.block;
    const hk = `${o.row}:${b.key}`;
    drawHeld(g, k, ax.x0, ax.x1, y + 1, h - 2, {
      a: L.a,
      z: L.z,
      ramp: L.ramp,
      tick: L.tick,
      on: L.on,
      hover: o.hover === hk,
      dim: b.dim,
      color: b.color,
      alpha: b.alpha,
    });
    const xa = Math.max(ax.x0, L.a);
    const xz = Math.min(ax.x1, L.z);
    drawLabel(
      g,
      o.row,
      L.forms,
      xa,
      xz,
      y + h / 2,
      L.on ? k.accent : (o.text ?? k.ink),
      o.font ?? '500 10px',
    );
    hits.push({
      x: xa,
      y,
      w: xz - xa,
      h,
      kind: o.kind ?? 'block',
      data: L satisfies LaidBlock,
      cursor: o.cursor ?? 'pointer',
      tip: L.tip,
      hk,
    });
  }
  return hits;
}

/** A key change on the ruler. */
export interface KeyMark {
  t: number;
  /** "Key E♭ lydian · bar 9" */
  tip: string;
  /** The key moment's id, when one makes it. */
  id: string | null;
  on?: boolean;
}

/** The ruler: bar numbers (or seconds), the range, key markers. Hit kinds 'ruler', 'key'. */
export function drawRuler(
  g: CanvasRenderingContext2D,
  k: StripColors,
  ax: Axis,
  y: number,
  h: number,
  o: {
    end: number;
    tempo: Tempo | null;
    range: { start: number; end: number; live?: boolean } | null;
    keys: readonly KeyMark[];
    hover?: string | null;
    gutter?: number;
  },
): Hit[] {
  const hits: Hit[] = [];
  g.fillStyle = k.panel;
  g.fillRect(ax.x0, y, ax.x1 - ax.x0, h);
  drawGutter(g, [o.tempo ? 'BAR' : 'TIME'], 2, ax.x0 - 8, y + h / 2, k.ink2);
  const ticks = rulerTicks(ax, o.end, o.tempo);
  ticks.forEach(({ x, text }, i) => {
    if (x < ax.x0 - 1 || x > ax.x1) return;
    g.fillStyle = k.ink2;
    g.globalAlpha = 0.5;
    g.fillRect(Math.round(x), y + 3, 1, h - 3);
    g.globalAlpha = 1;
    drawLabel(
      g,
      'ruler',
      [text],
      x,
      Math.min(ax.x1, ticks[i + 1]?.x ?? ax.x1),
      y + h / 2,
      k.ink2,
      '9.5px',
      2,
    );
  });
  if (o.range) {
    const a = ax.X(o.range.start);
    const b = ax.X(o.range.end);
    g.fillStyle = k.accent;
    g.globalAlpha = o.range.live ? 0.28 : 0.16;
    g.fillRect(a, y, b - a, h);
    g.globalAlpha = 1;
    g.fillRect(a, y + h - 2, b - a, 2);
  }
  hits.push({ x: ax.x0, y, w: ax.x1 - ax.x0, h, kind: 'ruler', cursor: 'col-resize' });
  for (const km of o.keys) {
    const x = ax.X(km.t);
    if (x < ax.x0 || x > ax.x1) continue;
    const hk = `key:${km.id ?? km.t}`;
    g.fillStyle = km.on ? k.accent : o.hover === hk ? k.ink : k.ink2;
    g.beginPath();
    g.moveTo(x - 4, y + h - 5);
    g.lineTo(x + 4, y + h - 5);
    g.lineTo(x, y + h);
    g.closePath();
    g.fill();
    hits.push({
      x: x - 5,
      y: y + h - 7,
      w: 10,
      h: 7,
      kind: 'key',
      data: km,
      cursor: 'pointer',
      tip: km.tip,
      hk,
    });
  }
  return hits;
}

/**
 * Sections as held blocks from where their change begins; a marker's label is dimmer. Hit kinds
 * 'sections' (the empty row) and 'section' (data: the Section plus `labelEnd`, the label's x end).
 */
export function drawSections(
  g: CanvasRenderingContext2D,
  k: StripColors,
  ax: Axis,
  y: number,
  h: number,
  sections: readonly Section[],
  o: { until: number; tempo: Tempo | null; selected: number | null; hover?: string | null },
): Hit[] {
  const hits: Hit[] = [];
  g.fillStyle = k.paper;
  g.fillRect(ax.x0, y, ax.x1 - ax.x0, h);
  drawGutter(g, ['SECTIONS', 'SECT'], 2, ax.x0 - 8, y + h / 2, k.ink2);
  hits.push({ x: ax.x0, y, w: ax.x1 - ax.x0, h, kind: 'sections', cursor: 'copy' });
  if (!sections.length) {
    drawLabel(
      g,
      'sections',
      ['double-click to name a section', 'double-click to name'],
      ax.x0,
      ax.x1,
      y + h / 2,
      k.ink2,
      '9.5px',
    );
    return hits;
  }
  const until = Math.max(o.until, sections[sections.length - 1].at + 0.5);
  const blocks: TimelineBlock[] = sections.map((s) => ({
    key: String(s.at),
    start: s.a,
    land: s.at,
    label: s.labels.join(' · '),
    count: s.labels.length,
    color: k.ink,
    alpha: 0.07,
    on: o.selected !== null && Math.abs(o.selected - s.at) < 1e-3,
    data: s,
  }));
  for (const L of layoutBlocks(blocks, ax, until)) {
    if (L.z < ax.x0 || L.a > ax.x1) continue;
    const s = L.block.data as Section;
    const hk = `sec:${s.at}`;
    drawHeld(g, k, ax.x0, ax.x1, y + 1, h - 2, {
      a: L.a,
      z: L.z,
      tick: L.tick,
      on: L.on,
      hover: o.hover === hk,
      color: k.ink,
      alpha: 0.07,
    });
    const xa = Math.max(ax.x0, L.a);
    const xz = Math.min(ax.x1, L.z);
    const lab = drawLabel(
      g,
      'sections',
      L.forms,
      xa,
      xz,
      y + h / 2,
      L.on ? k.accent : s.marker ? k.ink2 : k.ink,
      '500 10px',
    );
    const lw = lab ? g.measureText(lab).width + 8 : 8;
    hits.push({
      x: xa,
      y,
      w: xz - xa,
      h,
      kind: 'section',
      data: { ...s, labelEnd: xa + lw },
      cursor: 'pointer',
      tip: `${L.tip} · ${timeLabel(s.at, o.tempo)}`,
      hk,
    });
  }
  return hits;
}

/** The playhead: a line through the strip with a small head at the top. */
export function drawPlayhead(
  g: CanvasRenderingContext2D,
  k: StripColors,
  x: number,
  H: number,
): void {
  g.fillStyle = k.accent;
  g.fillRect(Math.round(x), 0, 1, H);
  g.beginPath();
  g.moveTo(x - 4, 0);
  g.lineTo(x + 5, 0);
  g.lineTo(x + 0.5, 6);
  g.fill();
}
