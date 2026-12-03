/**
 * The Music board (prototype v9.3): one canvas. The ruler band and the chord strips on top (Song,
 * the focused channel's strip open with labels, the other channels' as thin colour bands), the
 * score in the middle drawn by the app's `drawScore`, the focused channel's Rhythm and Volume rows
 * under it. Every clickable thing registers a hit box while it is drawn.
 *
 * Drawn in its own animation loop outside React (PLAN §11.3a): it reads the player store, the
 * Music state and `currentTime()` each frame and redraws only while playing or after a change.
 */

import { pitchAt } from '../../../core/query';
import type { Moment, MomentId } from '../../../core/types';
import {
  barGrid,
  canvasEnd,
  clampStart,
  clampWindow,
  DEFAULT_FUTURE_OPACITY,
  DEFAULT_MONO,
  formatTime,
  keyName,
  levelAt,
  opacityAt,
  pitchToY,
  supportsOklch,
  tokensOf,
  yToPitch,
  type ThemeTokens,
  type View,
} from '../../../render';
import { keyAt, activeAt } from '../../../core/query';
import { live, writeText } from '../../dom';
import { useMusic, type MusicSel } from '../../music-selection';
import { currentTime, usePlayer } from '../../store';
import { musicModel, type Block, type MusicModel, type Strip } from './model';
import { drawBoardScore, type ScoreBox, type ScoreLight } from './score';

// ---------------------------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------------------------

/** Ruler band: bar numbers, then sections (the shared timeline strip's band). */
export const BAND = { tickH: 13, secH: 15, h: 28 };
export const SONG_H = 18;
export const OPEN_H = 18;
export const THIN_H = 4;

export interface StripRow {
  id: string;
  y: number;
  h: number;
  open: boolean;
}
export interface RowBox {
  id: 'rhythm' | 'level';
  label: string;
  y: number;
  h: number;
}
export interface Hit {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: string;
  data?: { id?: MomentId; part?: string; strip?: string; row?: string };
  cursor?: string;
  tip?: string;
  /** Hover key: the block lights up while the pointer is on it. */
  hk?: string;
}

/** The board as last drawn (pointer handlers and hooks read it). */
export const B = {
  W: 0,
  H: 0,
  dpr: 1,
  /** Left gutter: row names, and the channel list beside the score. */
  G: 112,
  rulerY: 0,
  strips: [] as StripRow[],
  score: { x: 0, y: 0, w: 0, h: 0 } as ScoreBox,
  rows: [] as RowBox[],
  start: 0,
  window: 30,
  pps: 1,
  view: null as View | null,
  model: null as MusicModel | null,
  hits: [] as Hit[],
  /** The score's lit x span for the selection this frame (null: none). */
  lit: null as [number, number] | null,
  /** Blocks as drawn this frame, by hover key: unclipped x0/x1 and the land tick. */
  drawn: [] as { key: string; id: MomentId; x0: number; x1: number; tick: number | null }[],
  /** Labels drawn this frame with the box each had to fit in (no-overflow checks). */
  labels: [] as { row: string; x: number; w: number; x0: number; x1: number; text: string }[],
  /** Hover key under the pointer. */
  hover: null as string | null,
};

export const X = (t: number): number => B.G + (t - B.start) * B.pps;
export const T = (x: number): number => B.start + (x - B.G) / B.pps;
export const Yp = (p: number): number => B.score.y + pitchToY(B.view!, p);
export const Py = (y: number): number => yToPitch(B.view!, y - B.score.y);

/** The focused channel: its strip opens with labels, its rows show under the score. */
export function focusPart(m: MusicModel, focus: string | null): string | null {
  if (focus !== null && m.channels.some((c) => c.part === focus)) return focus;
  return m.channels[0]?.part ?? null;
}

/** Strips in board order: Song, then the channels' own strips in channel order. */
function stripOrder(m: MusicModel): Strip[] {
  const by = new Map(m.strips.map((s) => [s.id, s]));
  const out: Strip[] = [];
  const song = by.get('song');
  if (song) out.push(song);
  for (const c of m.channels) {
    const s = by.get(c.part);
    if (s && s.id !== 'song') out.push(s);
  }
  return out;
}

/** The time the board's axis runs to: the score, or the song's end when later. */
export function axisEnd(): number {
  const { piece, compiled } = usePlayer.getState();
  return Math.max(compiled.duration, piece.end?.at ?? 0, 1e-6);
}

function layout(W: number, H: number, m: MusicModel, focus: string | null): void {
  B.W = W;
  B.H = H;
  B.G = W < 640 ? 92 : 112;
  const fp = focusPart(m, focus);
  let y = BAND.h + 3;
  B.strips = stripOrder(m).map((s) => {
    const open = s.id === 'song' || s.id === fp;
    const h = s.id === 'song' ? (s.blocks.length ? SONG_H : 14) : open ? OPEN_H : THIN_H;
    const r = { id: s.id, y, h, open };
    y += h + (open ? 2 : 1);
    return r;
  });
  const top = y + 2;
  const rows: { id: RowBox['id']; label: string; h: number }[] = [];
  if (fp !== null) {
    rows.push({ id: 'rhythm', label: 'Rhythm', h: 14 });
    rows.push({ id: 'level', label: 'Volume', h: 24 });
  }
  const rowsH = rows.reduce((a, r) => a + r.h + 2, 0);
  B.score = { x: B.G, y: top, w: Math.max(1, W - B.G), h: Math.max(120, H - top - rowsH - 2) };
  y = B.score.y + B.score.h + 2;
  B.rows = rows.map((r) => {
    const o = { ...r, y };
    y += r.h + 2;
    return o;
  });
  const D = axisEnd();
  const cam = useMusic.getState().cam;
  const win = cam.fit ? D : clampWindow(cam.window, D);
  B.window = win;
  B.start = cam.fit ? 0 : clampStart(cam.start, win, D);
  B.pps = B.score.w / win;
}

// ---------------------------------------------------------------------------------------------
// Chrome colours (CSS tokens of the page; the score uses the renderer's theme tokens)
// ---------------------------------------------------------------------------------------------

interface Chrome {
  panel: string;
  ink: string;
  ink2: string;
  rule: string;
  accent: string;
  paper: string;
}
let chrome: Chrome | null = null;
function readChrome(): Chrome {
  const cs = getComputedStyle(document.documentElement);
  const v = (n: string, d: string): string => cs.getPropertyValue(n).trim() || d;
  return {
    panel: v('--panel', '#181d25'),
    ink: v('--ink', '#e4e8ee'),
    ink2: v('--ink-2', '#8d97a5'),
    rule: v('--rule', '#262c36'),
    accent: v('--accent', '#ff8f5a'),
    paper: v('--paper', '#0f1217'),
  };
}

// ---------------------------------------------------------------------------------------------
// Labels that fit
// ---------------------------------------------------------------------------------------------

const MONO = DEFAULT_MONO;

/** Draws the first of `forms` that fits in [x0, x1] with padding; nothing when none fits. */
function fitLabel(
  g: CanvasRenderingContext2D,
  row: string,
  forms: (string | null | undefined)[],
  x0: number,
  x1: number,
  y: number,
  color: string,
  font = '10px',
  pad = 4,
): string | null {
  g.font = `${font} ${MONO}`;
  for (const t of forms) {
    if (!t) continue;
    const w = g.measureText(t).width;
    if (x0 + pad + w <= x1 - pad) {
      g.fillStyle = color;
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillText(t, x0 + pad, y);
      B.labels.push({ row, x: x0 + pad, w, x0, x1, text: t });
      return t;
    }
  }
  return null;
}
function fitRight(
  g: CanvasRenderingContext2D,
  row: string,
  forms: string[],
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
      B.labels.push({ row, x: x1 - w, w, x0, x1, text: t });
      return t;
    }
  }
  return null;
}
/** Shorter forms of a label, whole words only. */
export function wordForms(s: string): string[] {
  const w = s.split(/\s+/).filter(Boolean);
  const out = [s];
  for (let n = w.length - 1; n >= 1; n--) out.push(w.slice(0, n).join(' ').replace(/[,·:;–-]+$/, ''));
  return out;
}

// ---------------------------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------------------------

/** A tune copy's source (the model's "Plays on" copies). */
function copyOf(m: Moment): MomentId | undefined {
  return (m as { copy?: { of?: MomentId } }).copy?.of;
}

function selId(sel: MusicSel): MomentId | null {
  return sel?.kind === 'moment' || sel?.kind === 'note' ? sel.id : null;
}

/** What the score lights for the selection. */
function lightOf(m: MusicModel, sel: MusicSel): ScoreLight {
  if (!sel) return { kind: 'none' };
  if (sel.kind === 'channel') {
    const ch = m.channels.find((c) => c.part === sel.part);
    return { kind: 'voices', voices: new Set(ch?.voices ?? []) };
  }
  if (sel.kind === 'moment' || sel.kind === 'note') {
    const h = m.heldOf(sel.id);
    if (h) {
      if (sel.kind === 'moment') {
        return { kind: 'span', xa: X(h.a), xb: X(h.b), full: h.voices, half: new Set() };
      }
      const half = new Set(h.voices);
      half.delete(sel.voice);
      return { kind: 'span', xa: X(h.a), xb: X(h.b), full: new Set([sel.voice]), half };
    }
    // melodies (with their copies) and the rest: the renderer's own highlight
    const ids = new Set<MomentId>([sel.id]);
    for (const x of usePlayer.getState().piece.moments) {
      if (x.type === 'tune' && copyOf(x) === sel.id) ids.add(x.id);
    }
    return { kind: 'ids', ids };
  }
  return { kind: 'none' };
}

function drawRuler(g: CanvasRenderingContext2D, k: Chrome): void {
  const { piece } = usePlayer.getState();
  const y = B.rulerY;
  g.fillStyle = k.paper;
  g.fillRect(B.G, y, B.W - B.G, BAND.h);
  fitRight(g, 'gutter', ['BAR'], 2, B.G - 8, y + BAND.tickH / 2, k.ink2);
  fitRight(g, 'gutter', ['SECTIONS', 'SECT'], 2, B.G - 8, y + BAND.tickH + BAND.secH / 2, k.ink2);
  g.font = `9.5px ${MONO}`;
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  if (piece.view.gridBpm) {
    const grid = barGrid(piece.view.gridBpm, piece.view.meter, B.pps);
    const one = (60 / piece.view.gridBpm) * (piece.view.meter ?? 4);
    const step = Math.max(1, Math.round(grid.bar / one));
    const lab = Math.max(step, Math.ceil(28 / (one * B.pps)));
    for (let i = Math.max(0, Math.floor(B.start / one)); i * one <= B.start + B.window; i++) {
      if (i % step) continue;
      const x = Math.round(X(i * one)) + 0.5;
      g.fillStyle = k.rule;
      g.fillRect(x, y + 2, 1, BAND.tickH - 2);
      if (i % lab === 0) {
        g.fillStyle = k.ink2;
        g.fillText(String(i + 1).padStart(2, '0'), x + 2, y + BAND.tickH / 2);
      }
    }
  } else {
    const every = [1, 2, 5, 10, 15, 30, 60].find((s) => s * B.pps >= 36) ?? 120;
    for (let s = Math.ceil(B.start / every) * every; s <= B.start + B.window; s += every) {
      const x = Math.round(X(s)) + 0.5;
      g.fillStyle = k.rule;
      g.fillRect(x, y + 2, 1, BAND.tickH - 2);
      g.fillStyle = k.ink2;
      g.fillText(`${s}s`, x + 2, y + BAND.tickH / 2);
    }
  }
  B.hits.push({ x: B.G, y, w: B.W - B.G, h: BAND.tickH, kind: 'ruler', cursor: 'text' });
  B.hits.push({ x: B.G, y: y + BAND.tickH, w: B.W - B.G, h: BAND.secH, kind: 'ruler' });
}

/** A strip moment's glide as a ramp at its block's left edge: from where the change begins to arrival. */
function rampOf(m: Moment, a: number): [number, number] | null {
  const { piece } = usePlayer.getState();
  const gl = { ...piece.defaults.glide, ...(('glide' in m && m.glide) || {}) } as {
    length?: number;
    stagger?: number;
  };
  const len = (Number(gl.length) || 0) + (Number(gl.stagger) || 0);
  if (!(len > 0)) return null;
  const x = X(a);
  const x1 = a < m.at - 1e-6 ? X(m.at) : X(a + len);
  return [x, Math.max(x + 2, x1)];
}

interface HeldDraw {
  a: number;
  z: number;
  ramp: [number, number] | null;
  tick: number | null;
  on: boolean;
  hover: boolean;
  color: string;
  alpha: number;
  dim: boolean;
}
/** A block held from its start to the next on its strip; its glide a ramp at the left edge. */
function drawHeld(g: CanvasRenderingContext2D, k: Chrome, y: number, h: number, b: HeldDraw): void {
  const x0 = B.G;
  const x1 = B.W;
  const a = Math.max(x0, b.a);
  const z = Math.min(x1, b.z - 1);
  if (z <= a) return;
  const base = b.alpha;
  g.fillStyle = b.color;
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
  if (b.tick !== null && b.tick >= a && b.tick <= z) {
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

/** Blocks whose starts are closer than 4 px: one block with a count. */
function groupsOf(s: Strip): { at: number; a: number; z: number; blocks: Block[] }[] {
  const out: { at: number; a: number; z: number; blocks: Block[] }[] = [];
  for (const b of s.blocks) {
    const last = out[out.length - 1];
    if (last && X(b.a) - X(last.a) < 4) {
      last.blocks.push(b);
      last.z = Math.max(last.z, b.z);
    } else out.push({ at: b.at, a: b.a, z: b.z, blocks: [b] });
  }
  return out;
}

function drawStrips(g: CanvasRenderingContext2D, k: Chrome, m: MusicModel, sel: MusicSel): void {
  const byId = new Map(m.strips.map((s) => [s.id, s]));
  const on = selId(sel);
  for (const r of B.strips) {
    const s = byId.get(r.id);
    if (!s) continue;
    const { y, h } = r;
    const ch = m.channels.find((c) => c.part === s.id);
    const col = ch ? ch.color : k.ink2;
    if (!ch) fitRight(g, 'gutter', ['SONG'], 4, B.G - 8, y + h / 2, k.ink);
    else if (r.open) {
      g.fillStyle = col;
      g.fillRect(B.G - 5, y, 2, h);
      const n = ch.name.toUpperCase();
      fitRight(g, 'gutter', [n, n.slice(0, 7)], 4, B.G - 10, y + h / 2, k.ink, '9.5px');
    } else {
      g.fillStyle = col;
      g.fillRect(B.G - 14, y, 9, h);
    }
    if (ch) {
      B.hits.push({
        x: 0,
        y,
        w: B.G,
        h,
        kind: 'stripHead',
        data: { part: ch.part },
        cursor: 'pointer',
        tip: `${ch.name} · its own chords`,
      });
    }
    g.fillStyle = k.paper;
    g.fillRect(B.G, y, B.W - B.G, h);
    for (const gr of groupsOf(s)) {
      const a = X(gr.a);
      const z = X(gr.z);
      if (z < B.G || a > B.W) continue;
      const ids = gr.blocks.flatMap((b) => b.ids);
      const first = gr.blocks[0]!;
      const hk = 'blk:' + ids[0];
      const isOn = on !== null && ids.includes(on);
      const tick = gr.a < gr.at - 1e-6 ? X(gr.at) : null;
      const muted = gr.blocks.every((b) => b.m.muted === true);
      drawHeld(g, k, y, h, {
        a,
        z,
        ramp: rampOf(first.m, gr.a),
        tick,
        on: isOn,
        hover: B.hover === hk,
        color: col,
        alpha: ch ? (r.open ? 0.2 : 0.42) : 0.13,
        dim: muted,
      });
      B.drawn.push({ key: hk, id: ids[0]!, x0: a, x1: z, tick });
      const names = gr.blocks.map((b) => m.blockLabel(b.m, b.at));
      if (r.open) {
        const full = names[0] ?? '';
        const root = /^[A-G][♭♯#b]?/.exec(full)?.[0];
        const forms = [...new Set([...wordForms(full), ...(root ? [root] : [])])];
        const n = gr.blocks.length;
        const shown = n > 1 ? [names.join(' · '), ...forms.map((f) => `${f} +${n - 1}`), `×${n}`] : forms;
        fitLabel(
          g,
          'strip:' + s.id,
          shown,
          Math.max(B.G, a),
          Math.min(B.W, z),
          y + h / 2,
          isOn ? k.accent : muted ? k.ink2 : k.ink,
          '500 10.5px',
        );
      }
      const xa = Math.max(B.G, a);
      B.hits.push({
        x: xa,
        y,
        w: Math.max(4, Math.min(B.W, z) - xa),
        h,
        kind: 'block',
        data: { strip: s.id, id: ids[0] },
        tip: `${s.label} · ${names.join(' · ')}`,
        hk,
      });
    }
  }
}

function regionLabel(m: Moment): string {
  if (m.type === 'walk') return m.fixed ? 'Wander · fixed' : 'Wander';
  if (m.type === 'pulse') {
    if (m.mode === 'together') return 'Pulse';
    const o: Record<string, string> = { up: '↑', down: '↓', updown: '↑↓', random: '?' };
    return 'Arpeggio ' + (m.mode === 'order' ? (m.order ?? []).join('') : (o[m.mode] ?? ''));
  }
  return m.type;
}

export const LEVEL_MAX = 1.5;
function levelY(r: RowBox, v: number): number {
  return r.y + r.h - 3 - (Math.min(v, LEVEL_MAX) / LEVEL_MAX) * (r.h - 6);
}

function drawRows(g: CanvasRenderingContext2D, k: Chrome, m: MusicModel, fp: string | null, sel: MusicSel): void {
  const ch = m.channels.find((c) => c.part === fp);
  const { compiled } = usePlayer.getState();
  const on = selId(sel);
  for (const r of B.rows) {
    g.fillStyle = k.paper;
    g.fillRect(B.G, r.y, B.W - B.G, r.h);
    const lab = r.label.toUpperCase();
    fitRight(g, 'gutter', [lab, lab.slice(0, 4)], 4, B.G - 8, r.y + r.h / 2, k.ink2);
    if (!ch) continue;
    const rows = m.rows(ch.part);
    if (r.id === 'rhythm') {
      if (!rows.rhythm.length) {
        fitLabel(g, 'rhythm', ['Hold', 'Hold'], B.G, B.W, r.y + r.h / 2, k.ink2, '9.5px');
      }
      for (const mo of rows.rhythm) {
        const until = 'until' in mo && typeof mo.until === 'number' ? mo.until : mo.at;
        const a = X(mo.at);
        const z = X(until);
        if (z < B.G || a > B.W) continue;
        const hk = 'reg:' + mo.id;
        drawHeld(g, k, r.y + 1, r.h - 2, {
          a,
          z: z + 1,
          ramp: null,
          tick: null,
          on: on === mo.id,
          hover: B.hover === hk,
          color: k.ink2,
          alpha: 0.14,
          dim: false,
        });
        const xa = Math.max(B.G, a);
        fitLabel(g, 'rhythm', wordForms(regionLabel(mo)), xa, Math.min(B.W, z), r.y + r.h / 2, on === mo.id ? k.accent : k.ink, '9.5px');
        B.hits.push({ x: xa, y: r.y, w: z - xa, h: r.h, kind: 'region', data: { id: mo.id }, tip: regionLabel(mo), hk });
      }
    } else {
      // the channel's level: its loudest line sounding at t
      const vs = ch.voices.map((i) => compiled.voices[i]).filter((v) => v !== undefined);
      const lvl = (t: number): number => {
        let mx = 0;
        for (const v of vs) if (pitchAt(v, t) !== null) mx = Math.max(mx, levelAt(v, t));
        return mx;
      };
      g.strokeStyle = k.rule;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(B.G, levelY(r, 1) + 0.5);
      g.lineTo(B.W, levelY(r, 1) + 0.5);
      g.stroke();
      g.strokeStyle = ch.color || k.ink;
      g.lineWidth = 1.4;
      g.beginPath();
      for (let x = B.G; x <= B.W; x += 3) {
        const y = levelY(r, lvl(T(x)));
        if (x === B.G) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
      g.lineWidth = 1;
      for (const mo of rows.level) {
        if (mo.type !== 'level') continue;
        const x1 = X(mo.at + mo.over);
        const y = levelY(r, mo.gain);
        g.fillStyle = on === mo.id ? k.accent : k.ink;
        g.fillRect(x1 - 3, y - 3, 6, 6);
        B.hits.push({ x: x1 - 6, y: y - 6, w: 12, h: 12, kind: 'levelPt', data: { id: mo.id } });
      }
    }
  }
}

function drawOverlays(g: CanvasRenderingContext2D, k: Chrome, m: MusicModel, sel: MusicSel): void {
  if (sel?.kind !== 'note') return;
  const { compiled } = usePlayer.getState();
  const sc = B.score;
  g.save();
  g.beginPath();
  g.rect(sc.x, sc.y, sc.w, sc.h);
  g.clip();
  const h = m.heldOf(sel.id);
  if (h) {
    g.fillStyle = k.accent;
    g.globalAlpha = 0.9;
    g.fillRect(X(h.a), sc.y + sc.h - 4, Math.max(2, X(h.b) - X(h.a)), 2);
    g.globalAlpha = 1;
  }
  const v = compiled.voices[sel.voice];
  const p = v ? pitchAt(v, sel.t) : null;
  if (p !== null) {
    g.strokeStyle = k.accent;
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(X(sel.t), Yp(p), 6, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = 1;
  }
  g.restore();
}

function drawPlayhead(g: CanvasRenderingContext2D, k: Chrome, t: number): void {
  const x = X(t);
  if (x < B.G || x > B.W) return;
  g.fillStyle = k.accent;
  g.fillRect(Math.round(x), B.rulerY, 1, B.H);
  g.beginPath();
  g.moveTo(x - 4, 0);
  g.lineTo(x + 5, 0);
  g.lineTo(x + 0.5, 6);
  g.fill();
}

// ---------------------------------------------------------------------------------------------
// Hit-testing
// ---------------------------------------------------------------------------------------------

export function hitAt(x: number, y: number): Hit | null {
  for (let i = B.hits.length - 1; i >= 0; i--) {
    const h = B.hits[i]!;
    if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h;
  }
  return null;
}

/**
 * The line under (x, y): the nearest drawn pitch within 8 px (sampled ±6 px in time), ties to the
 * selected line, then originals over copies. Its owner is the model's: on a flat part, the moment
 * holding it.
 */
export function hitLine(x: number, y: number): { voice: number; t: number; p: number; id: MomentId | undefined } | null {
  const m = B.model;
  if (!B.view || !m) return null;
  const { compiled, piece } = usePlayer.getState();
  const sel = useMusic.getState().sel;
  const selVoice = sel?.kind === 'note' ? sel.voice : -1;
  const copies = new Set(piece.moments.filter((x) => x.type === 'tune' && copyOf(x) !== undefined).map((x) => x.id));
  let best: { voice: number; p: number; d: number; rank: number } | null = null;
  for (const v of compiled.voices) {
    for (let j = -2; j <= 2; j++) {
      const t = T(x + j * 3);
      const p = pitchAt(v, t);
      if (p === null) continue;
      if (opacityAt(v, t) < 0.02 && v.index !== selVoice) continue;
      const d = Math.hypot(j * 3, Yp(p) - y);
      if (d > 8) continue;
      const own = m.noteOwner(v.index, T(x));
      const rank = (v.index === selVoice ? 0 : 2) + (own && copies.has(own) ? 1 : 0);
      if (!best || d < best.d - 1 || (Math.abs(d - best.d) <= 1 && rank < best.rank)) {
        best = { voice: v.index, p, d, rank };
      }
    }
  }
  if (!best) return null;
  const t = T(x);
  return { voice: best.voice, t, p: best.p, id: m.noteOwner(best.voice, t) };
}

// ---------------------------------------------------------------------------------------------
// The loop
// ---------------------------------------------------------------------------------------------

let dirty = true;
/** Asks for a redraw on the next frame. */
export function redraw(): void {
  dirty = true;
}

/**
 * Starts the board's loop on `canvas` (its parent sizes it); `parts`, the channel list laid over
 * the gutter beside the score, is moved to the score's rows. Returns the stop function.
 */
export function startBoard(canvas: HTMLCanvasElement, parts: HTMLElement | null): () => void {
  const g = canvas.getContext('2d');
  if (!g) return () => undefined;
  const oklch = supportsOklch();
  const darkQuery = matchMedia('(prefers-color-scheme: dark)');
  const onTheme = (): void => {
    chrome = null;
    dirty = true;
  };
  const unsubs = [
    usePlayer.subscribe(() => (dirty = true)),
    useMusic.subscribe(() => (dirty = true)),
  ];
  darkQuery.addEventListener('change', onTheme);
  const themeWatcher = new MutationObserver(onTheme);
  themeWatcher.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const ro = new ResizeObserver(() => (dirty = true));
  ro.observe(canvas.parentElement ?? canvas);
  let lastT = NaN;
  let raf = 0;

  const frame = (): void => {
    raf = requestAnimationFrame(frame);
    const { piece, compiled, view, transport } = usePlayer.getState();
    const t = currentTime();
    const playing = transport.status === 'playing';
    if (t !== lastT) {
      lastT = t;
      dirty = true;
    }
    // readouts the transport shows (the old score loop wrote them)
    writeText(live.time, formatTime(t));
    writeText(live.duration, formatTime(compiled.duration));
    if (live.status) {
      writeText(live.status, `${keyName(keyAt(compiled, t))} · ${activeAt(compiled, t).length} / ${compiled.voices.length} lines`);
    }
    if (!dirty && !playing) return;
    dirty = false;
    const wrap = canvas.parentElement;
    if (!wrap) return;
    const W = wrap.clientWidth;
    const H = wrap.clientHeight;
    if (W <= 0 || H <= 0) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      canvas.style.width = W + 'px';
      canvas.style.height = H + 'px';
    }
    B.dpr = dpr;
    const ms = useMusic.getState();
    const m = musicModel(piece, compiled);
    B.model = m;
    // follow the playhead while playing (zoomed in)
    if (playing && !ms.cam.fit && (t > B.start + B.window * 0.9 || t < B.start)) {
      ms.cam.start = t - B.window * 0.1;
    }
    layout(W, H, m, ms.focus);
    B.hits = [];
    B.drawn = [];
    B.labels = [];
    if (parts) {
      parts.style.top = B.score.y + 'px';
      parts.style.height = B.score.h + 'px';
      parts.style.width = B.G - 8 + 'px';
    }
    chrome ??= readChrome();
    const k = chrome;
    const dark = view.theme === 'dark' || (view.theme === 'system' && darkQuery.matches);
    const tokens: ThemeTokens = tokensOf(dark ? 'dark' : 'light');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = k.panel;
    g.fillRect(0, 0, W, H);
    const light = lightOf(m, ms.sel);
    B.lit = light.kind === 'span' ? [light.xa, light.xb] : null;
    B.view = drawBoardScore(
      g,
      B.score,
      dpr,
      {
        compiled,
        cam: { start: B.start, window: B.window },
        tokens,
        dark,
        colors: view.colors,
        oklch,
        customColors: piece.voices.map((v) => v.color),
        t,
        playing,
        futureOpacity: transport.status === 'idle' ? 1 : (piece.view.futureOpacity ?? DEFAULT_FUTURE_OPACITY),
        bars: piece.view.gridBpm ? { bpm: piece.view.gridBpm, meter: piece.view.meter } : undefined,
        hz: ms.hz,
      },
      light,
    );
    B.hits.push({ ...B.score, kind: 'score' });
    drawRuler(g, k);
    drawStrips(g, k, m, ms.sel);
    drawRows(g, k, m, focusPart(m, ms.focus), ms.sel);
    drawOverlays(g, k, m, ms.sel);
    drawPlayhead(g, k, t);
  };
  raf = requestAnimationFrame(frame);
  return () => {
    cancelAnimationFrame(raf);
    for (const u of unsubs) u();
    darkQuery.removeEventListener('change', onTheme);
    themeWatcher.disconnect();
    ro.disconnect();
  };
}

/** The open canvas's end, for zoom limits. */
export function zoomLimit(): number {
  return canvasEnd(usePlayer.getState().compiled.duration);
}
