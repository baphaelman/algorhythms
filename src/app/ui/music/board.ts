/**
 * The Music board (prototype v9.3): one canvas. The ruler band (bars, the range, key markers,
 * sections) and the chord strips on top (Song, the focused channel's strip open with labels, the
 * other channels' own strips as thin colour bands), the score in the middle drawn by the app's
 * `drawScore`, the focused channel's Rhythm and Volume rows under it. Every clickable thing
 * registers a hit box while it is drawn. Ruler, sections and blocks are the shared timeline's
 * drawing (`ui/timeline`), so they look and hit the same on every screen.
 *
 * Drawn in its own animation loop outside React (PLAN §11.3a): it reads the player store, the
 * Music state and `currentTime()` each frame and redraws only while playing or after a change.
 */

import { activeAt, keyAt, pitchAt } from '../../../core/query';
import type { Moment, MomentId } from '../../../core/types';
import {
  clampStart,
  clampWindow,
  DEFAULT_FUTURE_OPACITY,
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
import { composeView } from '../../compose-view';
import { live, writeText } from '../../dom';
import { blockRamp } from '../../music';
import { useMusic, type MusicSel } from '../../music-selection';
import { useScreenSync } from '../../screen-sync';
import { currentTime, loopRegion, usePlayer } from '../../store';
import {
  DRAWN,
  beginLabels,
  drawBlocks,
  drawGutter,
  drawHeld,
  drawLabel,
  drawRuler,
  drawSections,
  layoutBlocks,
  readColors,
  sectionsOf,
  tempoOf,
  timeLabel,
  wordForms,
  type Axis,
  type Hit,
  type KeyMark,
  type LaidBlock,
  type StripColors,
  type TimelineBlock,
} from '../timeline';
import { musicModel, type MusicModel, type Strip } from './model';
import { drawBoardScore, type ScoreBox, type ScoreLight } from './score';

export type { Hit };

// ---------------------------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------------------------

/** The ruler band: bar numbers (key markers, the range), then the sections. */
export const BAND = { ruler: 13, sections: 15, h: 28 };
export const SONG_H = 18;
export const OPEN_H = 18;
export const THIN_H = 4;
/** The canvas's name in the timeline's label record (`DRAWN`). */
export const LABELS = 'music';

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
/** What a strip block's hit carries. */
export interface BlockData {
  id: MomentId;
  strip: string;
}

/** The board as last drawn (pointer handlers and hooks read it). */
export const B = {
  W: 0,
  H: 0,
  dpr: 1,
  /** Left gutter: row names, and the channel list beside the score. */
  G: 112,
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
  /** Blocks as drawn this frame: unclipped x0/x1 and the land tick. */
  drawn: [] as { key: string; ids: MomentId[]; x0: number; x1: number; tick: number | null }[],
  /** Hover key under the pointer. */
  hover: null as string | null,
};

export const X = (t: number): number => B.G + (t - B.start) * B.pps;
export const T = (x: number): number => B.start + (x - B.G) / B.pps;
export const Yp = (p: number): number => B.score.y + pitchToY(B.view!, p);
export const Py = (y: number): number => yToPitch(B.view!, y - B.score.y);
const axis = (): Axis => ({ X, T, x0: B.G, x1: B.W });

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
  return Math.max(compiled.duration, piece.end.at ?? 0, 1e-6);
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
// Drawing
// ---------------------------------------------------------------------------------------------

function selId(sel: MusicSel): MomentId | null {
  return sel?.kind === 'moment' || sel?.kind === 'note' ? sel.id : null;
}

/** A tune copy's source (the model's "Plays on" copies). */
function copyOf(m: Moment): MomentId | undefined {
  return m.type === 'tune' ? m.copy?.of : undefined;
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
    for (const x of usePlayer.getState().piece.moments) if (copyOf(x) === sel.id) ids.add(x.id);
    return { kind: 'ids', ids };
  }
  return { kind: 'none' };
}

function keyMarks(): KeyMark[] {
  const { piece, compiled } = usePlayer.getState();
  const tp = tempoOf(piece);
  const out: KeyMark[] = [];
  for (let i = 1; i < compiled.keys.length; i++) {
    const t = compiled.keys[i]!.t;
    const m = piece.moments.find((x) => x.type === 'key' && Math.abs(x.at - t) < 1e-6);
    out.push({
      t,
      id: m?.id ?? null,
      tip: `Key ${keyName(keyAt(compiled, t))} · ${timeLabel(t, tp)}`,
    });
  }
  return out;
}

function drawBand(g: CanvasRenderingContext2D, k: StripColors, sel: MusicSel): void {
  const { piece, compiled } = usePlayer.getState();
  const ax = axis();
  const tempo = tempoOf(piece);
  const end = axisEnd();
  const r = loopRegion();
  const range =
    sel?.kind === 'span'
      ? { start: sel.a, end: sel.b, live: true }
      : r
        ? { start: r.start, end: r.end }
        : null;
  B.hits.push(
    ...drawRuler(g, k, ax, 0, BAND.ruler, { end, tempo, range, keys: keyMarks(), hover: B.hover }),
  );
  B.hits.push(
    ...drawSections(g, k, ax, BAND.ruler, BAND.sections, sectionsOf(piece, compiled), {
      until: end,
      tempo,
      selected: useScreenSync.getState().section,
      hover: B.hover,
    }),
  );
}

/** A block's label forms: its name, whole-word prefixes, then the chord's root. */
function blockForms(full: string): string[] {
  const root = /^[A-G][♭♯#b]?/.exec(full)?.[0];
  return [...new Set([...wordForms(full), ...(root ? [root] : [])])];
}

function drawStrips(
  g: CanvasRenderingContext2D,
  k: StripColors,
  m: MusicModel,
  sel: MusicSel,
): void {
  const { piece } = usePlayer.getState();
  const byId = new Map(m.strips.map((s) => [s.id, s]));
  const on = selId(sel);
  const ax = axis();
  for (const r of B.strips) {
    const s = byId.get(r.id);
    if (!s) continue;
    const { y, h } = r;
    const ch = m.channels.find((c) => c.part === s.id);
    const col = ch ? ch.color : k.ink2;
    if (!ch) drawGutter(g, ['SONG'], 4, B.G - 8, y + h / 2, k.ink);
    else if (r.open) {
      g.fillStyle = col;
      g.fillRect(B.G - 5, y, 2, h);
      const n = ch.name.toUpperCase();
      drawGutter(g, [n, n.slice(0, 7)], 4, B.G - 10, y + h / 2, k.ink);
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
        data: ch.part,
        cursor: 'pointer',
        tip: `${ch.name} · its own chords`,
      });
    }
    g.fillStyle = k.paper;
    g.fillRect(B.G, y, B.W - B.G, h);
    const blocks: TimelineBlock[] = s.blocks.map((b) => {
      const ramp = blockRamp(piece, b);
      const label = m.blockLabel(b.m, b.at);
      return {
        key: b.ids[0]!,
        start: b.a,
        end: b.z,
        arrive: ramp.arrive,
        land: ramp.tick ?? undefined,
        label,
        forms: r.open ? blockForms(label) : [],
        color: col,
        alpha: ch ? (r.open ? 0.2 : 0.42) : 0.13,
        on: on !== null && b.ids.includes(on),
        dim: b.ids.every((id) => piece.moments.find((x) => x.id === id)?.muted === true),
        data: { id: b.ids[0]!, strip: s.id } satisfies BlockData,
      };
    });
    const until = Math.max(axisEnd(), ...s.blocks.map((b) => b.z));
    let hits: Hit[];
    if (r.open) {
      hits = drawBlocks(g, k, ax, y, h, blocks, {
        row: 'strip:' + s.id,
        until,
        hover: B.hover,
        font: '500 10.5px',
      });
    } else {
      // a thin band: the blocks, no labels
      hits = [];
      for (const L of layoutBlocks(blocks, ax, until)) {
        if (L.z < ax.x0 || L.a > ax.x1) continue;
        const hk = `strip:${s.id}:${L.block.key}`;
        drawHeld(g, k, ax.x0, ax.x1, y, h, {
          a: L.a,
          z: L.z,
          on: L.on,
          hover: B.hover === hk,
          color: col,
          alpha: 0.42,
          dim: L.block.dim,
        });
        const xa = Math.max(ax.x0, L.a);
        hits.push({
          x: xa,
          y: y - 1,
          w: Math.min(ax.x1, L.z) - xa,
          h: h + 2,
          kind: 'block',
          data: L,
          cursor: 'pointer',
          tip: L.tip,
          hk,
        });
      }
    }
    for (const hit of hits) {
      const L = hit.data as LaidBlock;
      const ids = s.blocks.filter((b) => L.keys.includes(b.ids[0]!)).flatMap((b) => b.ids);
      B.drawn.push({ key: L.block.key, ids, x0: L.a, x1: L.z, tick: L.tick });
      hit.data = L.block.data as BlockData;
      hit.tip = `${s.label} · ${L.tip}`;
    }
    B.hits.push(...hits);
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

function drawRows(
  g: CanvasRenderingContext2D,
  k: StripColors,
  m: MusicModel,
  fp: string | null,
  sel: MusicSel,
): void {
  const ch = m.channels.find((c) => c.part === fp);
  const { compiled } = usePlayer.getState();
  const on = selId(sel);
  for (const r of B.rows) {
    g.fillStyle = k.paper;
    g.fillRect(B.G, r.y, B.W - B.G, r.h);
    const lab = r.label.toUpperCase();
    drawGutter(g, [lab, lab.slice(0, 4)], 4, B.G - 8, r.y + r.h / 2, k.ink2);
    if (!ch) continue;
    const rows = m.rows(ch.part);
    if (r.id === 'rhythm') {
      if (!rows.rhythm.length)
        drawLabel(g, 'rhythm', ['Hold'], B.G, B.W, r.y + r.h / 2, k.ink2, '9.5px');
      for (const mo of rows.rhythm) {
        const until = 'until' in mo && typeof mo.until === 'number' ? mo.until : mo.at;
        const a = X(mo.at);
        const z = X(until);
        if (z < B.G || a > B.W) continue;
        const hk = 'reg:' + mo.id;
        drawHeld(g, k, B.G, B.W, r.y + 1, r.h - 2, {
          a,
          z: z + 1,
          on: on === mo.id,
          hover: B.hover === hk,
          alpha: 0.14,
        });
        const xa = Math.max(B.G, a);
        drawLabel(
          g,
          'rhythm',
          wordForms(regionLabel(mo)),
          xa,
          Math.min(B.W, z),
          r.y + r.h / 2,
          on === mo.id ? k.accent : k.ink,
          '9.5px',
        );
        B.hits.push({
          x: xa,
          y: r.y,
          w: z - xa,
          h: r.h,
          kind: 'region',
          data: { id: mo.id },
          tip: regionLabel(mo),
          hk,
          cursor: 'pointer',
        });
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
        B.hits.push({
          x: x1 - 6,
          y: y - 6,
          w: 12,
          h: 12,
          kind: 'levelPt',
          data: { id: mo.id },
          cursor: 'pointer',
        });
      }
    }
  }
}

function drawOverlays(
  g: CanvasRenderingContext2D,
  k: StripColors,
  m: MusicModel,
  sel: MusicSel,
): void {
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

function drawPlayhead(g: CanvasRenderingContext2D, k: StripColors, t: number): void {
  const x = X(t);
  if (x < B.G || x > B.W) return;
  g.fillStyle = k.accent;
  g.fillRect(Math.round(x), 0, 1, B.H);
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
export function hitLine(
  x: number,
  y: number,
): { voice: number; t: number; p: number; id: MomentId | undefined } | null {
  const m = B.model;
  if (!B.view || !m) return null;
  const { compiled, piece } = usePlayer.getState();
  const sel = useMusic.getState().sel;
  const selVoice = sel?.kind === 'note' ? sel.voice : -1;
  const copies = new Set(piece.moments.filter((x) => copyOf(x) !== undefined).map((x) => x.id));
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

/** Labels drawn on the board this frame with their boxes (no-overflow checks). */
export const boardLabels = (): (typeof DRAWN)[string] => DRAWN[LABELS] ?? [];

/**
 * Starts the board's loop on `canvas` (its parent sizes it); `parts`, the channel list laid over
 * the gutter beside the score, is moved to the score's rows. Returns the stop function.
 */
export function startBoard(canvas: HTMLCanvasElement, parts: HTMLElement | null): () => void {
  const g = canvas.getContext('2d');
  if (!g) return () => undefined;
  const oklch = supportsOklch();
  const darkQuery = matchMedia('(prefers-color-scheme: dark)');
  let colors: StripColors | null = null;
  const onTheme = (): void => {
    colors = null;
    dirty = true;
  };
  const unsubs = [
    usePlayer.subscribe(() => (dirty = true)),
    useMusic.subscribe(() => (dirty = true)),
    useScreenSync.subscribe(() => (dirty = true)),
  ];
  darkQuery.addEventListener('change', onTheme);
  const themeWatcher = new MutationObserver(onTheme);
  themeWatcher.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });
  const ro = new ResizeObserver(() => (dirty = true));
  ro.observe(canvas.parentElement ?? canvas);
  let lastT = NaN;
  let lastReveal: number | undefined;
  let raf = 0;

  const frame = (): void => {
    raf = requestAnimationFrame(frame);
    const { piece, compiled, view, transport } = usePlayer.getState();
    const t = currentTime();
    const playing = transport.status === 'playing';
    if (t !== lastT || composeView.reveal !== lastReveal) {
      lastT = t;
      lastReveal = composeView.reveal;
      dirty = true;
    }
    // the transport's readouts (the old score loop wrote them)
    writeText(live.time, formatTime(t));
    writeText(live.duration, formatTime(compiled.duration));
    if (live.status) {
      writeText(
        live.status,
        `${keyName(keyAt(compiled, t))} · ${activeAt(compiled, t).length} / ${compiled.voices.length} lines`,
      );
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
    beginLabels(LABELS);
    if (parts) {
      parts.style.top = B.score.y + 'px';
      parts.style.height = B.score.h + 'px';
      parts.style.width = B.G - 8 + 'px';
    }
    colors ??= readColors(canvas);
    const k = colors;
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
        futureOpacity:
          transport.status === 'idle' ? 1 : (piece.view.futureOpacity ?? DEFAULT_FUTURE_OPACITY),
        bars: piece.view.gridBpm ? { bpm: piece.view.gridBpm, meter: piece.view.meter } : undefined,
        hz: ms.hz,
        reveal: composeView.reveal,
      },
      light,
    );
    B.hits.push({ ...B.score, kind: 'score' });
    drawBand(g, k, ms.sel);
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
