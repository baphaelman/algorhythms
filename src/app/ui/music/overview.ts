/**
 * The Music board's overview strip (phase 2 J1): the whole song small, above the ruler. Each
 * channel is a thin band in its colour, brighter where more of its lines sound; the sections are
 * alternate tints with their names; a box marks the board's window. Drag the box to move the view,
 * press outside it to centre the view there, drag its edges to zoom (input.ts).
 *
 * The song's picture is drawn once into an offscreen canvas and redrawn only when the piece, the
 * size or the theme changes; each frame blits it and draws the range, the box and the playhead.
 */

import type { CompiledScore } from '../../../core/types';
import type { Section } from '../../music/sections';
import { MONO, type Hit, type StripColors } from '../timeline';
import type { MusicModel } from './model';

/** The strip's height, board px; the ruler starts `OV_GAP` under it. */
export const OV_H = 18;
export const OV_GAP = 2;
/** The section names' row at the strip's top. */
const LABEL_H = 7;
/** Edge hit width either side of the box's edges, board px. */
const EDGE = 5;

/** The strip as last drawn (input and hooks read it), board px. */
export const OV = {
  x0: 0,
  x1: 0,
  y: 0,
  h: OV_H,
  /** Seconds the strip spans (the board's axis). */
  D: 1,
  /** The box: the board's window, board px. */
  bx0: 0,
  bx1: 0,
};

/** Board x of song time t on the strip. */
export const ovX = (t: number): number => OV.x0 + (t / OV.D) * (OV.x1 - OV.x0);
/** Song time at board x on the strip. */
export const ovT = (x: number): number => ((x - OV.x0) / Math.max(1, OV.x1 - OV.x0)) * OV.D;

interface Cache {
  key: unknown[];
  canvas: HTMLCanvasElement | null;
}
const cache: Cache = { key: [], canvas: null };

const sameKey = (a: unknown[], b: unknown[]): boolean =>
  a.length === b.length && a.every((x, i) => x === b[i]);

/** Fraction of each channel's lines that sound in each column (lives, not levels). */
function activity(m: MusicModel, compiled: CompiledScore, cols: number, D: number): Float32Array[] {
  return m.channels.map((ch) => {
    const a = new Float32Array(cols);
    const n = Math.max(1, ch.voices.length);
    for (const i of ch.voices) {
      const v = compiled.voices[i];
      if (!v) continue;
      for (const life of v.lives) {
        const c0 = Math.max(0, Math.floor((life.born / D) * cols));
        const c1 = Math.min(cols, Math.ceil(((life.died ?? D) / D) * cols));
        for (let c = c0; c < c1; c++) a[c]! += 1 / n;
      }
    }
    return a;
  });
}

/** The song's picture: sections' tints and names, the channels' bands. */
function picture(
  w: number,
  dpr: number,
  k: StripColors,
  m: MusicModel,
  compiled: CompiledScore,
  sections: readonly Section[],
  D: number,
): HTMLCanvasElement {
  const c = cache.canvas ?? document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * dpr));
  c.height = Math.round(OV_H * dpr);
  const g = c.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, OV_H);
  g.fillStyle = k.paper;
  g.fillRect(0, 0, w, OV_H);
  const x = (t: number): number => (t / D) * w;
  // sections: every other one tinted, a tick at each start, the name if it fits
  g.font = `8px ${MONO}`;
  g.textAlign = 'left';
  g.textBaseline = 'top';
  sections.forEach((s, i) => {
    const a = x(s.a);
    const z = x(s.z);
    if (i % 2 === 1) {
      g.fillStyle = k.rule;
      g.globalAlpha = 0.5;
      g.fillRect(a, 0, z - a, OV_H);
      g.globalAlpha = 1;
    }
    g.fillStyle = k.ink2;
    g.fillRect(Math.round(a), 0, 1, LABEL_H);
    const text = s.text.toUpperCase();
    const room = z - a - 5;
    if (room > 10) {
      let t = text;
      while (t.length > 1 && g.measureText(t).width > room) t = t.slice(0, -1);
      if (g.measureText(t).width <= room) g.fillText(t, a + 3, 0.5);
    }
  });
  // channels: one band each under the names, brighter where more of its lines sound
  const n = m.channels.length;
  if (n) {
    const top = LABEL_H + 1;
    const bh = (OV_H - top - 1) / n;
    const cols = Math.max(1, Math.round(w));
    const act = activity(m, compiled, cols, D);
    m.channels.forEach((ch, j) => {
      const y = top + j * bh;
      const a = act[j]!;
      g.fillStyle = ch.color;
      let c0 = 0;
      while (c0 < cols) {
        const v = a[c0]!;
        let c1 = c0 + 1;
        while (c1 < cols && Math.abs(a[c1]! - v) < 1e-6) c1++;
        if (v > 0) {
          g.globalAlpha = 0.45 + 0.55 * Math.min(1, v);
          g.fillRect(c0, y, c1 - c0, Math.max(1, bh - (bh > 2 ? 0.5 : 0)));
        }
        c0 = c1;
      }
    });
    g.globalAlpha = 1;
  }
  return c;
}

/**
 * Draws the strip from x0 to x1 at y (board px) and pushes its hits: the strip (press: centre
 * there), the box (drag: move), its edges (drag: zoom). `range`: the ruler's range, if any.
 */
export function drawOverview(
  g: CanvasRenderingContext2D,
  k: StripColors,
  o: {
    x0: number;
    x1: number;
    y: number;
    gutter: number;
    dpr: number;
    D: number;
    start: number;
    window: number;
    fit: boolean;
    t: number;
    m: MusicModel;
    compiled: CompiledScore;
    sections: readonly Section[];
    range: { start: number; end: number } | null;
    dark: boolean;
  },
  hits: Hit[],
): void {
  const w = Math.max(1, o.x1 - o.x0);
  Object.assign(OV, { x0: o.x0, x1: o.x1, y: o.y, h: OV_H, D: Math.max(1e-6, o.D) });
  const key = [o.compiled, o.m, w, o.dpr, o.D, k, o.dark, o.sections.length];
  if (!cache.canvas || !sameKey(cache.key, key)) {
    cache.canvas = picture(w, o.dpr, k, o.m, o.compiled, o.sections, OV.D);
    cache.key = key;
  }
  g.drawImage(cache.canvas, o.x0, o.y, w, OV_H);
  g.font = `9px ${MONO}`;
  g.textAlign = 'right';
  g.textBaseline = 'middle';
  g.fillStyle = k.ink2;
  g.fillText('WHOLE SONG', o.gutter - 8, o.y + OV_H / 2);
  g.textAlign = 'left';
  // the range
  if (o.range && o.range.end > o.range.start) {
    const a = ovX(o.range.start);
    g.fillStyle = k.accent;
    g.globalAlpha = 0.22;
    g.fillRect(a, o.y, Math.max(1, ovX(o.range.end) - a), OV_H);
    g.globalAlpha = 1;
  }
  // the window's box: everything outside it dims
  const bx0 = Math.max(o.x0, ovX(o.fit ? 0 : o.start));
  const bx1 = Math.min(o.x1, ovX(o.fit ? OV.D : o.start + o.window));
  OV.bx0 = bx0;
  OV.bx1 = bx1;
  g.fillStyle = k.panel;
  g.globalAlpha = 0.55;
  g.fillRect(o.x0, o.y, bx0 - o.x0, OV_H);
  g.fillRect(bx1, o.y, o.x1 - bx1, OV_H);
  g.globalAlpha = 1;
  g.strokeStyle = k.accent;
  g.lineWidth = 1;
  g.strokeRect(Math.round(bx0) + 0.5, o.y + 0.5, Math.max(1, Math.round(bx1 - bx0) - 1), OV_H - 1);
  // the playhead
  const px = ovX(o.t);
  if (px >= o.x0 && px <= o.x1) {
    g.fillStyle = k.ink;
    g.fillRect(Math.round(px), o.y, 1, OV_H);
  }
  const tip = 'Whole song · drag the box to move, its edges to zoom; click to go there';
  hits.push({ x: o.x0, y: o.y, w, h: OV_H, kind: 'overview', cursor: 'pointer', tip });
  hits.push({
    x: bx0,
    y: o.y,
    w: Math.max(1, bx1 - bx0),
    h: OV_H,
    kind: 'ovBox',
    cursor: 'grab',
    tip,
  });
  for (const side of [0, 1] as const) {
    const ex = side ? bx1 : bx0;
    hits.push({
      x: ex - EDGE,
      y: o.y,
      w: EDGE * 2,
      h: OV_H,
      kind: 'ovEdge',
      data: { side },
      cursor: 'ew-resize',
      tip: 'Drag to zoom',
    });
  }
}
