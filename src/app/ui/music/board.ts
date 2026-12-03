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
import type { CompiledScore, Moment, MomentId, Piece } from '../../../core/types';
import {
  clampStart,
  clampWindow,
  DEFAULT_FUTURE_OPACITY,
  drawLiveLines,
  formatTime,
  levelAt,
  opacityAt,
  pitchExtent,
  pitchToY,
  supportsOklch,
  tokensOf,
  yToPitch,
  type ThemeTokens,
  type View,
} from '../../../render';
import { composeView } from '../../compose-view';
import { frameStats } from '../../loop';
import { live as liveEngine } from '../../live';
import { LiveTrailBuffer } from '../../live-trail';
import { live, writeText } from '../../dom';
import {
  barPattern,
  barSec,
  blockRamp,
  drumRows,
  hasTempo,
  keyAtT,
  pName,
  PULSE_ROW,
  pulseBars,
  songEnd,
  STEPS,
  tuneNotes,
} from '../../music';
import { keyLabel } from '../../music/theory';
import { resetCam, setCam, useMusic, type MusicSel } from '../../music-selection';
import { useScreenSync } from '../../screen-sync';
import { cameraOf, currentTime, loopRegion, usePlayer } from '../../store';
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
  MONO,
} from '../timeline';
import { musicModel, type MusicModel, type Strip } from './model';
import { drawBoardScore, type ScoreBox, type ScoreLight } from './score';
import { KB } from './keyboard';
import { drawOverview, OV_GAP, OV_H } from './overview';

export type { Hit };

// ---------------------------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------------------------

/** The ruler band under the overview (`top`): bar numbers (key markers, the range), then the sections. */
export const BAND = { top: OV_H + OV_GAP, ruler: 13, sections: 15, h: OV_H + OV_GAP + 28 };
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
  id: 'rhythm' | 'level' | 'beat' | 'other';
  label: string;
  y: number;
  h: number;
}
/** What a strip block's hit carries. */
export interface BlockData {
  id: MomentId;
  strip: string;
}

/** Drawn over the score: Draw's ghost note and stroke; a note drag's frozen pitch range. */
export const O = {
  ghost: null as null | { t: number; p: number },
  stroke: null as null | { t: number; p: number }[],
  /**
   * While the board is dragged: the pitch range the score holds (S2: nothing rescales mid-drag; a
   * dragged note scrolls it past the score's top or bottom). Released, the board refits.
   */
  pitchRange: null as [number, number] | null,
};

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

/** (S4) An edge handle's width where its edge meets the board's left or right edge. */
export const EDGE_IN = 12;
/**
 * (S4) The hit span of an edge handle at board x: `w` px about x, or, where x sits at the board's
 * right edge (a block ending at the song end, or at the window's end) or its left edge (the
 * gutter), `EDGE_IN` px wholly inside the board, so the edge can always be grabbed. An edge
 * beyond the board keeps its span off the board.
 */
export function edgeSpan(x: number, w = 8): { x: number; w: number } {
  if (x >= B.W - w / 2 && x <= B.W + 1.5) return { x: B.W - EDGE_IN, w: EDGE_IN };
  if (x <= B.G + w / 2 && x >= B.G - 1.5) return { x: B.G, w: EDGE_IN };
  return { x: x - w / 2, w };
}

/** The focused channel: its strip opens with labels, its rows show under the score. */
export function focusPart(m: MusicModel, focus: string | null): string | null {
  if (focus !== null && m.channels.some((c) => c.part === focus)) return focus;
  return m.channels[0]?.part ?? null;
}

/** Strips in board order: Song, then the channels' own strips in channel order. */
export function stripOrder(m: MusicModel): Strip[] {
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

/** The board's shortest vertical range, semitones: room to draw an octave either side of a lone note. */
export const BOARD_MIN_SPAN = 24;
let fitMemo: { compiled: CompiledScore; voices: Piece['voices']; range: [number, number] } | null =
  null;
/**
 * The board's vertical range (S2): every line over the whole song, padded as the renderer pads
 * (`pitchExtent`), at least BOARD_MIN_SPAN tall about its middle. With nothing sounding yet, the
 * song's melodic channels' ranges (nothing to fit; a first note can go on any channel). It
 * depends only on the song, so time, playback, paging and Select/Draw never move it; an edit that
 * changes the music's pitch range does.
 */
export function boardPitchRange(piece: Piece, compiled: CompiledScore): [number, number] {
  if (fitMemo && fitMemo.compiled === compiled && fitMemo.voices === piece.voices)
    return fitMemo.range;
  let [lo, hi] = pitchExtent(compiled);
  if (!compiled.voices.some((v) => v.segments.length > 0)) {
    const vs = piece.voices.filter((v) => !v.drum);
    if (vs.length) {
      lo = Math.min(...vs.map((v) => v.range[0])) - 1.5;
      hi = Math.max(...vs.map((v) => v.range[1])) + 1.5;
    }
  }
  if (hi - lo < BOARD_MIN_SPAN) {
    const mid = (lo + hi) / 2;
    lo = mid - BOARD_MIN_SPAN / 2;
    hi = mid + BOARD_MIN_SPAN / 2;
  }
  const range: [number, number] = [lo, hi];
  fitMemo = { compiled, voices: piece.voices, range };
  return range;
}
/** The pitch window the score draws: a drag's held or scrolled range, else the board's fit. */
function pitchWindow(): [number, number] {
  if (O.pitchRange) return O.pitchRange;
  const { piece, compiled } = usePlayer.getState();
  return boardPitchRange(piece, compiled);
}

/** While the song's end drags, the axis holds this length (0: not held), so the end stays under the pointer. */
export const AXIS = { hold: 0 };

/** The time the board's axis runs to: the score, or the song's end when later. */
export function axisEnd(): number {
  const { piece, compiled } = usePlayer.getState();
  // an automatic end with nothing in the song is its 1 s (songEnd), not 0
  return Math.max(compiled.duration, songEnd(piece, compiled), AXIS.hold, 1e-6);
}

/**
 * The view the camera asks for now, clamped as drawn: the window stays within the song (J1: the
 * overview's box never leaves it). Input reads this, not `B`, which is a frame behind.
 */
export function camView(): { start: number; window: number; fit: boolean } {
  const D = axisEnd();
  const cam = useMusic.getState().cam;
  const win = cam.fit ? D : Math.min(D, clampWindow(cam.window, D));
  const start = cam.fit ? 0 : Math.min(clampStart(cam.start, win, D), Math.max(0, D - win));
  return { start, window: win, fit: cam.fit };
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
  const ch = m.channels.find((c) => c.part === fp);
  if (ch) {
    // a grid pulse adds its bars and cells under the rhythm blocks
    const grid = hasTempo(m.mu.piece) && m.rows(ch.part).rhythm.some((x) => isGridPulse(x));
    rows.push({ id: 'rhythm', label: 'Rhythm', h: grid ? 14 + GRID_H : 14 });
    rows.push({ id: 'level', label: 'Volume', h: 24 });
    if (ch.drum && hasTempo(m.mu.piece)) {
      rows.push({ id: 'beat', label: 'Beat', h: 16 + beatLines(ch).length * BEAT_LINE_H });
    }
  }
  if (m.mu.model.other.length) rows.push({ id: 'other', label: 'Other', h: 14 });
  const rowsH = rows.reduce((a, r) => a + r.h + 2, 0);
  B.score = { x: B.G, y: top, w: Math.max(1, W - B.G), h: Math.max(120, H - top - rowsH - 2) };
  y = B.score.y + B.score.h + 2;
  B.rows = rows.map((r) => {
    const o = { ...r, y };
    y += r.h + 2;
    return o;
  });
  const v = camView();
  B.window = v.window;
  B.start = v.start;
  B.pps = B.score.w / v.window;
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
  // Compose: the moment a detail step places flashes with the selection
  const flash = composeView.flash;
  if (flash) {
    const id = selId(sel);
    return { kind: 'ids', ids: new Set(id ? [flash, id] : [flash]) };
  }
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
      tip: `Key ${keyLabel(keyAt(compiled, t))} · ${timeLabel(t, tp)} · click to pick; drag it once picked`,
    });
  }
  return out;
}

function drawBand(
  g: CanvasRenderingContext2D,
  k: StripColors,
  sel: MusicSel,
  m: MusicModel,
  t: number,
  dark: boolean,
): void {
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
  const sections = sectionsOf(piece, compiled);
  const cam = useMusic.getState().cam;
  drawOverview(
    g,
    k,
    {
      x0: B.G,
      x1: B.W,
      y: 0,
      gutter: B.G,
      dpr: B.dpr,
      D: end,
      start: B.start,
      window: B.window,
      fit: cam.fit,
      t,
      m,
      compiled,
      sections,
      range,
      dark,
    },
    B.hits,
  );
  const y0 = BAND.top;
  B.hits.push(
    ...drawRuler(g, k, ax, y0, BAND.ruler, { end, tempo, range, keys: keyMarks(), hover: B.hover }),
  );
  B.hits.push(
    ...drawSections(g, k, ax, y0 + BAND.ruler, BAND.sections, sections, {
      until: end,
      tempo,
      selected: useScreenSync.getState().section,
      hover: B.hover,
    }),
  );
  // the song's end: drag to change the length
  const se = X(songEnd(piece, compiled));
  if (se >= B.G - 1 && se <= B.W + 1) {
    g.fillStyle = k.accent;
    g.fillRect(se - 1, y0, 2, BAND.ruler);
    B.hits.push({
      ...edgeSpan(se),
      y: y0,
      h: BAND.ruler,
      kind: 'end',
      cursor: 'ew-resize',
      tip: 'Song end · drag',
    });
  }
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
    // + (step entry) sits after the last block of an open strip; the last block stops short of it
    const lastZ = s.blocks.length ? s.blocks[s.blocks.length - 1]!.z : 0;
    const px = r.open ? Math.min(B.W - 22, X(lastZ) + 4) : Infinity;
    const blocks: TimelineBlock[] = s.blocks.map((b) => {
      const ramp = blockRamp(piece, b);
      const label = m.blockLabel(b.m, b.at);
      return {
        key: b.ids[0]!,
        start: b.a,
        end: b.z,
        arrive: ramp.arrive,
        land: ramp.tick ?? undefined,
        // the tip: a shift or spread also says what it does ("Am · ↓1 step")
        label: m.blockTip(b.m, b.at),
        forms: r.open ? blockForms(label) : [],
        color: col,
        alpha: ch ? (r.open ? 0.2 : 0.42) : 0.13,
        on: on !== null && b.ids.includes(on),
        dim: b.ids.every((id) => piece.moments.find((x) => x.id === id)?.muted === true),
        data: { id: b.ids[0]!, strip: s.id } satisfies BlockData,
      };
    });
    const lastB = blocks[blocks.length - 1];
    if (lastB && r.open && lastB.end !== undefined && X(lastB.end) > px - 2) {
      lastB.end = Math.max(lastB.start + 1e-3, T(px - 2));
    }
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
      hit.cursor = r.open ? 'grab' : 'pointer';
    }
    B.hits.push(...hits);
    if (r.open) {
      // every block but the first: its left edge moves its start (the one before it gets longer)
      hits.forEach((hit, i) => {
        if (i === 0) return;
        const L = B.drawn[B.drawn.length - hits.length + i]!;
        B.hits.push({
          ...edgeSpan(L.x0),
          y,
          h,
          kind: 'blockEdge',
          data: hit.data,
          cursor: 'ew-resize',
        });
      });
      g.fillStyle = k.paper;
      g.fillRect(px, y + 1, 17, h - 2);
      g.strokeStyle = k.rule;
      g.lineWidth = 1;
      g.strokeRect(px + 0.5, y + 1.5, 16, h - 3);
      g.font = `12px ${MONO}`;
      g.fillStyle = k.ink2;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('+', px + 8.5, y + h / 2);
      g.textAlign = 'left';
      B.hits.push({
        x: px,
        y,
        w: 18,
        h,
        kind: 'addChord',
        data: s.id,
        cursor: 'pointer',
        tip: 'Add a chord (one bar after the last)',
        hk: 'add:' + s.id,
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

/**
 * The Volume row's top (L1): 100 %. A click or drag sets at most this; a louder point (typed in
 * its panel, up to 150 %) draws at the top.
 */
export const LEVEL_MAX = 1;

function drawRows(
  g: CanvasRenderingContext2D,
  k: StripColors,
  m: MusicModel,
  fp: string | null,
  sel: MusicSel,
): void {
  const ch = m.channels.find((c) => c.part === fp);
  for (const r of B.rows) {
    g.fillStyle = k.paper;
    g.fillRect(B.G, r.y, B.W - B.G, r.h);
    const lab = r.label.toUpperCase();
    if (r.id === 'beat') drawGutter(g, [lab], 4, B.G - 8, r.y + 7, k.ink2);
    else drawGutter(g, [lab, lab.slice(0, 4)], 4, B.G - 8, r.y + r.h / 2, k.ink2);
    B.hits.push({
      x: B.G,
      y: r.y,
      w: B.W - B.G,
      h: r.h,
      kind: 'row',
      data: { row: r.id, part: fp },
    });
    // a row's content stays right of the gutter, its hits too (S1: a window starting mid-bar)
    const n0 = B.hits.length;
    g.save();
    g.beginPath();
    g.rect(B.G, r.y, B.W - B.G, r.h);
    g.clip();
    if (r.id === 'other') drawOtherRow(g, k, m, r, sel);
    else if (ch && r.id === 'rhythm') drawRhythmRow(g, k, m, r, ch, sel);
    else if (ch && r.id === 'level') drawLevelRow(g, k, m, r, ch, sel);
    else if (ch && r.id === 'beat') drawBeatRow(g, k, r, ch, sel);
    g.restore();
    clipHits(n0);
    if (ch && r.id === 'beat') drawBeatNames(g, k, r, ch);
    if (FLASH.row === r.id) drawFlash(g, k, r);
  }
}

/**
 * (S3) A row flashed to show where its cells are (Rate → Grid, a new grid pulse): the row's
 * gutter name and an accent box around it, pulsing twice and fading out.
 */
export const FLASH = { row: '', from: 0, ms: 1600 };
export function flashRow(id: RowBox['id']): void {
  FLASH.row = id;
  FLASH.from = performance.now();
  redraw();
}
function drawFlash(g: CanvasRenderingContext2D, k: StripColors, r: RowBox): void {
  const p = (performance.now() - FLASH.from) / FLASH.ms;
  if (!(p >= 0 && p < 1)) {
    FLASH.row = '';
    return;
  }
  dirty = true;
  const a = (1 - p) * (0.55 + 0.45 * Math.cos(p * 4 * Math.PI));
  g.save();
  g.globalAlpha = 0.14 * a;
  g.fillStyle = k.accent;
  g.fillRect(2, r.y, B.W - 4, r.h);
  g.globalAlpha = a;
  g.strokeStyle = k.accent;
  g.lineWidth = 2;
  g.strokeRect(3, r.y + 1, B.W - 6, r.h - 2);
  g.restore();
}

/** Hits from index n0 on, cut at the gutter's edge (those wholly under it dropped). */
function clipHits(n0: number): void {
  let j = n0;
  for (let i = n0; i < B.hits.length; i++) {
    const h = B.hits[i]!;
    if (h.x < B.G) {
      const w = h.w - (B.G - h.x);
      if (w <= 0) continue;
      B.hits[i] = { ...h, x: B.G, w };
    }
    B.hits[j++] = B.hits[i]!;
  }
  B.hits.length = j;
}

/**
 * A grid pulse's bars and cells under the Rhythm row's blocks (S3: the bar names, then cells
 * `PULSE_CELL_H` tall, so they can be found and hit).
 */
export const PULSE_CELL_H = 16;
export const GRID_H = 14 + 2 + PULSE_CELL_H + 3;
/** (K1, N14) A BEAT row line's height: a 14 px target, room for its gutter name. */
export const BEAT_LINE_H = 14;
/** (S3) A hit at or above this level draws loud (full cell); below it soft (a low bar). */
export const LOUD_AT = 0.7;
const isGridPulse = (x: Moment): x is Extract<Moment, { type: 'pulse' }> =>
  x.type === 'pulse' && !!x.beat;

function drawRhythmRow(
  g: CanvasRenderingContext2D,
  k: StripColors,
  m: MusicModel,
  r0: RowBox,
  ch: { part: string; color: string },
  sel: MusicSel,
): void {
  const part = ch.part;
  const on = selId(sel);
  const list = m.rows(part).rhythm;
  const r = { ...r0, h: 14 };
  if (r0.h > 14) for (const mo of list) if (isGridPulse(mo)) drawPulseGrid(g, k, r0, ch, mo, sel);
  if (!list.length) {
    drawLabel(
      g,
      'rhythm',
      ['Hold · click to add a rhythm', 'Hold'],
      B.G,
      B.W,
      r.y + r.h / 2,
      k.ink2,
      '9.5px',
    );
  }
  // (S4) a rhythm stored past the song's end draws (and grabs) its end at the song's end
  const { piece, compiled } = usePlayer.getState();
  const se = songEnd(piece, compiled);
  for (const mo of list) {
    const stored = 'until' in mo && typeof mo.until === 'number' ? mo.until : mo.at;
    const until = Math.max(mo.at, Math.min(stored, se));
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
      tip: `${regionLabel(mo)} · ${timeLabel(mo.at, tempoOf(m.mu.piece))}`,
      hk,
      cursor: 'grab',
    });
    // (S4) its end: inside the block where the end meets the board's edge; on a grid pulse it
    // also covers the bar names under the block (not the cells), so it can be found there too
    const grid = r0.h > 14 && isGridPulse(mo);
    const eh = grid ? 14 + 13 : r.h;
    const es = edgeSpan(z);
    if (z <= B.W + 1.5 && (on === mo.id || B.hover === hk)) {
      g.fillStyle = on === mo.id ? k.accent : k.ink;
      g.fillRect(Math.min(z, B.W) - 3, r.y + 2, 2, eh - 4);
    }
    B.hits.push({
      ...es,
      y: r.y,
      h: eh,
      kind: 'regionEnd',
      data: { id: mo.id },
      cursor: 'ew-resize',
      tip: `${regionLabel(mo)} · ends ${timeLabel(until, tempoOf(m.mu.piece))} · drag`,
      hk,
    });
  }
}

export function levelY(r: { y: number; h: number }, v: number): number {
  return r.y + r.h - 3 - (Math.min(v, LEVEL_MAX) / LEVEL_MAX) * (r.h - 6);
}

function drawLevelRow(
  g: CanvasRenderingContext2D,
  k: StripColors,
  m: MusicModel,
  r: RowBox,
  ch: { part: string; voices: number[]; color: string },
  sel: MusicSel,
): void {
  const { compiled } = usePlayer.getState();
  const on = selId(sel);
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
  const tp = tempoOf(m.mu.piece);
  const rows = m.rows(ch.part);
  for (const mo of rows.level) {
    if (mo.type !== 'level') continue;
    const x0 = X(mo.at);
    const x1 = X(mo.at + mo.over);
    const y = levelY(r, mo.gain);
    g.fillStyle = on === mo.id ? k.accent : k.ink;
    g.fillRect(x1 - 3, y - 3, 6, 6);
    g.globalAlpha = 0.5;
    g.fillRect(x0 - 0.5, y - 4, 1, 8);
    g.globalAlpha = 1;
    // L1: the channel's entry and exit, marked IN / OUT beside their point
    const edge = mo.edge === 'enter' ? 'IN' : mo.edge === 'leave' ? 'OUT' : '';
    if (edge) {
      g.font = `600 8px ${MONO}`;
      g.textBaseline = 'middle';
      g.textAlign = mo.edge === 'enter' ? 'left' : 'right';
      g.fillText(edge, mo.edge === 'enter' ? x1 + 5 : x0 - 4, Math.max(r.y + 5, y - 1));
      g.textAlign = 'left';
    }
    B.hits.push({
      ...edgeSpan(x1, 12),
      y: y - 6,
      h: 12,
      kind: 'levelPt',
      data: { id: mo.id },
      cursor: 'move',
      tip: `${mo.edge === 'enter' ? 'Enters · ' : mo.edge === 'leave' ? 'Leaves · ' : ''}Volume ${Math.round(mo.gain * 100)}% · ${timeLabel(mo.edge === 'leave' ? mo.at + mo.over : mo.at, tp)}`,
    });
  }
  // sound changes: a diamond and the sound's name
  const snd = rows.sound;
  snd.forEach((mo, i) => {
    if (mo.type !== 'timbre') return;
    const x = X(mo.at);
    if (x < B.G - 60 || x > B.W) return;
    const sOn = on === mo.id;
    g.fillStyle = sOn ? k.accent : k.ink2;
    g.beginPath();
    g.moveTo(x, r.y + 2);
    g.lineTo(x + 4, r.y + 6);
    g.lineTo(x, r.y + 10);
    g.lineTo(x - 4, r.y + 6);
    g.fill();
    const nx = snd[i + 1];
    const right = Math.min(B.W, nx ? X(nx.at) - 4 : B.W);
    const text = drawLabel(
      g,
      'sound',
      [mo.preset],
      x + 4,
      right,
      r.y + 7,
      sOn ? k.accent : k.ink2,
      '9px',
      2,
    );
    g.font = `9px ${MONO}`;
    B.hits.push({
      x: x - 6,
      y: r.y,
      w: text ? g.measureText(text).width + 14 : 12,
      h: 12,
      kind: 'sound',
      data: { id: mo.id },
      cursor: 'pointer',
      tip: `Sound · ${mo.preset} · ${timeLabel(mo.at, tp)}`,
    });
  });
}

/**
 * (S3) One bar's 16 cells on a grid (a grid pulse's, a BEAT line's): every cell drawn as a faint
 * well, the beats' cells (1, 5, 9, 13) brighter with a mark at their left edge; a loud hit fills
 * its cell, a soft one fills its lower part in a fainter box; a roll splits its fill in 2–3.
 */
function drawLane(
  g: CanvasRenderingContext2D,
  k: StripColors,
  col: string,
  bar: { t0: number; bs: number; until: number },
  y: number,
  h: number,
  steps: readonly number[],
  rolls: readonly number[],
): void {
  const cw = (bar.bs / STEPS) * B.pps;
  const gap = cw >= 8 ? 2 : 1;
  const w = Math.max(1, cw - gap);
  for (let st = 0; st < STEPS; st++) {
    const t = bar.t0 + (st * bar.bs) / STEPS;
    if (t >= bar.until - 1e-6) break;
    const x = X(t) + gap / 2;
    if (x + cw < B.G || x > B.W) continue;
    const beat = st % 4 === 0;
    g.fillStyle = k.ink;
    g.globalAlpha = beat ? 0.18 : 0.08;
    g.fillRect(x, y, w, h);
    if (beat) {
      g.globalAlpha = st === 0 ? 0.75 : 0.45;
      g.fillRect(x - gap / 2, y, 1, h);
    }
    const acc = steps[st] ?? 0;
    if (!(acc > 0)) continue;
    const loud = acc >= LOUD_AT;
    const fh = loud ? h : Math.max(3, Math.round(h * 0.45));
    g.fillStyle = col;
    if (!loud && w >= 4) {
      g.globalAlpha = 0.6;
      g.strokeStyle = col;
      g.lineWidth = 1;
      g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    }
    g.globalAlpha = loud ? 1 : 0.6;
    const roll = rolls[st] ?? 1;
    if (roll > 1 && w >= roll * 2) {
      const sw = w / roll;
      for (let j = 0; j < roll; j++) g.fillRect(x + j * sw, y + h - fh, Math.max(1, sw - 1), fh);
    } else g.fillRect(x, y + h - fh, w, fh);
  }
  g.globalAlpha = 1;
}

/** A grid pulse on the Rhythm row: each bar's pattern (from the pulse's start), then its cells. */
function drawPulseGrid(
  g: CanvasRenderingContext2D,
  k: StripColors,
  r: RowBox,
  ch: { part: string; color: string },
  mo: Extract<Moment, { type: 'pulse' }>,
  sel: MusicSel,
): void {
  const { piece } = usePlayer.getState();
  const dp = mo.beat;
  const bs = barSec(piece);
  if (!dp || !(bs > 0)) return;
  const nb = pulseBars(piece, mo);
  const selBars = sel?.kind === 'beat' && sel.pulse === mo.id ? sel : null;
  const col = ch.color || k.accent;
  const y0 = r.y + 14;
  const cy = y0 + 16;
  for (let i = 0; i < nb; i++) {
    const t0 = mo.at + i * bs;
    const a = X(t0);
    const z = X(Math.min(mo.until, t0 + bs));
    if (z < B.G || a > B.W) continue;
    const pid = barPattern(dp, i, true);
    const pat = pid !== null ? dp.patterns[pid] : undefined;
    const lit = selBars !== null && i >= selBars.a && i <= selBars.b;
    g.strokeStyle = lit ? k.accent : k.rule;
    g.lineWidth = 1;
    g.strokeRect(a + 1.5, y0 + 0.5, Math.max(1, z - a - 3), 12);
    drawLabel(
      g,
      'rhythm',
      pat ? [`${pid} · ${pat.name}`, pid!] : ['–'],
      Math.max(a, B.G) + 1,
      z - 1,
      y0 + 7,
      pat ? k.ink : k.ink2,
      '9px',
      3,
    );
    B.hits.push({
      x: a,
      y: y0,
      w: z - a,
      h: 13,
      kind: 'pulseBar',
      data: { part: ch.part, id: mo.id, bar: i, t: t0 },
      cursor: 'pointer',
      // the ruler's bar number
      tip: `Bar ${Math.floor((t0 + 0.002) / bs) + 1} · ${pat ? `${pid} · ${pat.name}` : 'silent'}`,
    });
    if (!pat) continue;
    const steps = pat.rows[PULSE_ROW] ?? [];
    const rolls = pat.rolls?.[PULSE_ROW] ?? [];
    drawLane(g, k, col, { t0, bs, until: mo.until }, cy, PULSE_CELL_H, steps, rolls);
    B.hits.push({
      x: a,
      y: cy - 1,
      w: z - a,
      h: PULSE_CELL_H + 2,
      kind: 'pulseCell',
      data: { part: ch.part, id: mo.id, bar: i, t: t0 },
      cursor: 'pointer',
    });
  }
}

/** The BEAT row's lines: each a lead line and its layers (one row while they hit together). */
function beatLines(ch: { part: string; voices: number[] }): string[][] {
  const { piece } = usePlayer.getState();
  const ids = ch.voices.map((vi) => piece.voices[vi]?.id ?? '');
  return drumRows(piece.drums?.[ch.part], ids);
}

/**
 * The BEAT row: each bar's pattern, and under it the hits of each drum line (a click turns a cell
 * on or off, Shift soft; a drag paints). Layered lines share one row.
 */
function drawBeatRow(
  g: CanvasRenderingContext2D,
  k: StripColors,
  r: RowBox,
  ch: { part: string; voices: number[]; color: string },
  sel: MusicSel,
): void {
  const { piece, compiled } = usePlayer.getState();
  const d = piece.drums?.[ch.part];
  const bs = barSec(piece);
  if (!(bs > 0)) return;
  const nb = Math.max(
    d?.bars.length ?? 0,
    Math.ceil((piece.end.at ?? songEnd(piece, compiled)) / bs - 1e-6),
  );
  const selBars = sel?.kind === 'beat' && sel.part === ch.part ? sel : null;
  const col = ch.color || k.accent;
  const lines = beatLines(ch);
  for (let i = 0; i < nb; i++) {
    const a = X(i * bs);
    const z = X((i + 1) * bs);
    if (z < B.G || a > B.W) continue;
    const pid = d?.bars[i] ?? null;
    const pat = pid !== null ? d?.patterns[pid] : undefined;
    const on = selBars !== null && i >= selBars.a && i <= selBars.b;
    g.strokeStyle = on ? k.accent : k.rule;
    g.lineWidth = 1;
    g.strokeRect(a + 1.5, r.y + 1.5, Math.max(1, z - a - 3), 12);
    if (pat) {
      g.fillStyle = col;
      g.globalAlpha = 0.18;
      g.fillRect(a + 2, r.y + 2, Math.max(1, z - a - 4), 11);
      g.globalAlpha = 1;
    }
    drawLabel(
      g,
      'beat',
      pat ? [`${pid} · ${pat.name}`, pid!] : ['–'],
      Math.max(a, B.G) + 1,
      z - 1,
      r.y + 8,
      pat ? k.ink : k.ink2,
      '9px',
      3,
    );
    B.hits.push({
      x: a,
      y: r.y,
      w: z - a,
      h: 14,
      kind: 'beatBar',
      data: { part: ch.part, bar: i },
      cursor: 'pointer',
      tip: pat ? `Bar ${i + 1} · ${pid} · ${pat.name}` : `Bar ${i + 1} · no beat`,
    });
    if (!pat) continue;
    lines.forEach(([vid = ''], j) => {
      const steps = pat.rows[vid] ?? [];
      const rolls = pat.rolls?.[vid] ?? [];
      const y = r.y + 16 + j * BEAT_LINE_H;
      const bar = { t0: i * bs, bs, until: Infinity };
      drawLane(g, k, col, bar, y + 1, BEAT_LINE_H - 2, steps, rolls);
      B.hits.push({
        x: a,
        y,
        w: z - a,
        h: BEAT_LINE_H,
        kind: 'drumCell',
        data: { part: ch.part, bar: i, voice: vid },
        cursor: 'pointer',
      });
    });
  }
}

/** The BEAT row's line names in the gutter: one per line, centred on it. */
function drawBeatNames(
  g: CanvasRenderingContext2D,
  k: StripColors,
  r: RowBox,
  ch: { part: string; voices: number[] },
): void {
  const { piece } = usePlayer.getState();
  // a name with no room (a short board) is left out
  beatLines(ch).forEach((ids, j) => {
    const y = r.y + 16 + j * BEAT_LINE_H + BEAT_LINE_H / 2;
    if (y + 5 > r.y + r.h || y > B.H - 4) return;
    const n = piece.voices.find((v) => v.id === ids[0])?.name ?? 'drum';
    const lab =
      ids.length > 1
        ? [`${n} · layers: ${ids.length}`, `${n} ×${ids.length}`, n.slice(0, 5)]
        : [n, n.slice(0, 5)];
    drawGutter(g, lab, 4, B.G - 8, y, k.ink2, '8.5px');
  });
}

/** Moments this editor shows but can't edit (read-only fields in the panel). */
function drawOtherRow(
  g: CanvasRenderingContext2D,
  k: StripColors,
  m: MusicModel,
  r: RowBox,
  sel: MusicSel,
): void {
  const os = m.mu.model.other;
  const on = selId(sel);
  const tp = tempoOf(m.mu.piece);
  os.forEach((mo, i) => {
    const x = X(mo.at);
    if (x < B.G - 40 || x > B.W) return;
    const c = on === mo.id ? k.accent : k.ink2;
    g.fillStyle = c;
    g.fillRect(x, r.y + 2, 1.5, r.h - 4);
    const nx = os[i + 1];
    drawLabel(
      g,
      'other',
      [mo.type],
      x,
      Math.min(B.W, nx ? X(nx.at) : B.W),
      r.y + r.h / 2,
      c,
      '9px',
      3,
    );
    B.hits.push({
      x: x - 3,
      y: r.y,
      w: 44,
      h: r.h,
      kind: 'other',
      data: { id: mo.id },
      cursor: 'pointer',
      tip: `${mo.type} · ${timeLabel(mo.at, tp)} · read only here`,
    });
  });
}

function drawOverlays(
  g: CanvasRenderingContext2D,
  k: StripColors,
  m: MusicModel,
  sel: MusicSel,
): void {
  const { compiled, piece } = usePlayer.getState();
  const sc = B.score;
  g.save();
  g.beginPath();
  g.rect(sc.x, sc.y, sc.w, sc.h);
  g.clip();
  if (sel?.kind === 'note') {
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
  }
  // a selected melody: its note handles (the first moves the whole melody; a copy's only pitch)
  const id = selId(sel);
  const mo = id ? piece.moments.find((x) => x.id === id) : undefined;
  if (mo?.type === 'tune' && B.view) {
    const copy = !!mo.copy;
    // in Draw a press always draws: the handles show but don't take the pointer
    const drawing = useMusic.getState().tool === 'draw';
    const ends: Hit[] = [];
    const noteSel = sel?.kind === 'moment' ? sel.note : undefined;
    for (const n of tuneNotes(compiled, mo)) {
      if (n.rest) continue;
      const x = X(n.t0);
      const x1 = X(n.t1);
      const y = Yp(n.p);
      if (x1 < sc.x - 8 || x > sc.x + sc.w + 8) continue;
      const on = noteSel === n.i;
      g.fillStyle = n.i === 0 && !copy ? k.accent : k.ink;
      g.strokeStyle = k.paper;
      g.lineWidth = 1;
      g.fillRect(x - 3.5, y - 3.5, 7, 7);
      g.strokeRect(x - 3.5, y - 3.5, 7, 7);
      if (on) {
        g.strokeStyle = k.accent;
        g.strokeRect(x - 6, y - 6, 12, 12);
      }
      if (!drawing)
        B.hits.push({
          x: x - 6,
          y: y - 6,
          w: 12,
          h: 12,
          kind: 'tuneNote',
          data: { id: mo.id, i: n.i },
          cursor: copy ? 'ns-resize' : 'move',
          tip: `${pName(n.p, keyAtT(compiled, n.t0))} · drag: pitch${copy ? '' : ' and time'}`,
        });
      if (!copy && x1 - x > 14) {
        // the note's end: drag for its length
        g.fillStyle = k.ink2;
        g.fillRect(x1 - 2, y - 3, 2, 6);
        // inside the note's end, and after every start handle: it wins where the next note's
        // start handle (right after it) overlaps
        if (!drawing)
          ends.push({
            x: x1 - 7,
            y: y - 5,
            w: 7,
            h: 10,
            kind: 'tuneLen',
            data: { id: mo.id, i: n.i },
            cursor: 'ew-resize',
            tip: 'Drag for the note’s length',
          });
      }
    }
    B.hits.push(...ends);
  }
  if (O.ghost && B.view) {
    const { t, p } = O.ghost;
    g.fillStyle = k.accent;
    g.globalAlpha = 0.5;
    g.fillRect(X(t) - 1, Yp(p) - 3, 10, 6);
    g.globalAlpha = 1;
    g.font = `10px ${MONO}`;
    g.textBaseline = 'middle';
    g.fillText(pName(p, keyAtT(compiled, t)), X(t) + 12, Yp(p));
  }
  if (O.stroke?.length && B.view) {
    g.strokeStyle = k.accent;
    g.lineWidth = 3;
    g.globalAlpha = 0.7;
    g.beginPath();
    O.stroke.forEach((q, i) => {
      if (i) g.lineTo(X(q.t), Yp(q.p));
      else g.moveTo(X(q.t), Yp(q.p));
    });
    g.stroke();
    g.globalAlpha = 1;
    g.lineWidth = 1;
  }
  g.restore();
}

/** The keyboard cursor (./keyboard.ts): a focus ring round its block or note, while it shows. */
function drawCursor(g: CanvasRenderingContext2D, k: StripColors, canvas: HTMLCanvasElement): void {
  const cur = KB.cursor;
  if (!cur || !KB.shown || document.activeElement !== canvas) return;
  const { compiled } = usePlayer.getState();
  g.save();
  g.strokeStyle = k.accent;
  g.lineWidth = 2;
  g.setLineDash([4, 2]);
  if (cur.kind === 'block') {
    const row = B.strips.find((r) => r.id === cur.strip);
    const b = B.model?.strips
      .find((x) => x.id === cur.strip)
      ?.blocks.find((x) => x.ids.includes(cur.id));
    if (row && b) {
      const x0 = Math.max(B.G, X(b.a));
      const x1 = Math.min(B.W - 1, Math.max(x0 + 6, X(b.z)));
      const h = Math.max(row.h, 8);
      g.strokeRect(x0 - 2, row.y - 2, x1 - x0 + 4, h + 4);
    }
  } else if (B.view) {
    const v = compiled.voices[cur.voice];
    const p = v ? pitchAt(v, cur.t) : null;
    if (p !== null) {
      g.beginPath();
      g.arc(X(cur.t), Yp(p), 9, 0, Math.PI * 2);
      g.stroke();
    }
  }
  g.restore();
}

function drawPlayhead(g: CanvasRenderingContext2D, k: StripColors, t: number): void {
  const x = X(t);
  if (x < B.G || x > B.W) return;
  const y = BAND.top;
  g.fillStyle = k.accent;
  g.fillRect(Math.round(x), y, 1, B.H - y);
  g.beginPath();
  g.moveTo(x - 4, y);
  g.lineTo(x + 5, y);
  g.lineTo(x + 0.5, y + 6);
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
/** Where in the window the playhead turns the page while playing (share of the window). */
export const PAGE_AT = 0.9;
/** composeView.fits last seen (compose's "whole piece in view" moments). */
let seenFits = composeView.fits;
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
  const trail = new LiveTrailBuffer();
  let wasLive = false;
  let lastFlash: string | null = null;
  let lastT = NaN;
  let lastReveal: number | undefined;
  let raf = 0;
  /** The playhead's time at the last frame, and whether it played (page turns). */
  let followT = 0;
  let wasPlaying = false;

  /** One frame; false when nothing needed drawing. */
  const draw = (): boolean => {
    const { piece, compiled, view, transport } = usePlayer.getState();
    const t = currentTime();
    const playing = transport.status === 'playing';
    if (t !== lastT || composeView.reveal !== lastReveal || composeView.flash !== lastFlash) {
      lastT = t;
      lastReveal = composeView.reveal;
      lastFlash = composeView.flash;
      dirty = true;
    }
    // the live instrument: a new trail per session; while live every frame samples and redraws
    const liveOn = liveEngine.active;
    if (liveOn !== wasLive) {
      wasLive = liveOn;
      if (liveOn) {
        const ids = liveEngine.voiceIds;
        trail.reset(
          ids.length,
          ids.map((id) =>
            Math.max(
              0,
              piece.voices.findIndex((v) => v.id === id),
            ),
          ),
        );
      }
      dirty = true;
    }
    if (liveOn && trail.sample(liveEngine)) dirty = true;
    frameStats.liveSamples = liveOn ? trail.count : 0;
    // the transport's readouts (the old score loop wrote them)
    writeText(live.time, formatTime(t));
    // the song's length (an explicit end: Song → Length, also before anything sounds)
    writeText(live.duration, formatTime(piece.end.at ?? compiled.duration));
    if (live.status) {
      writeText(
        live.status,
        `${keyLabel(keyAt(compiled, t))} · ${activeAt(compiled, t).length} / ${compiled.voices.length} lines`,
      );
    }
    // Compose for me, watched: the board follows the composer's pen as compose.ts steers the
    // player's camera; its detail sweep and its finish show the whole piece.
    if (composeView.fits !== seenFits) {
      seenFits = composeView.fits;
      // the detail sweep shows the whole piece; the finished piece opens as any piece does
      const c = useMusic.getState().cam;
      if (!composeView.detail || !Number.isFinite(composeView.pen)) resetCam();
      else if (!c.fit) setCam({ ...c, fit: true, start: 0 });
      dirty = true;
    } else if (Number.isFinite(composeView.pen) && !composeView.detail && !playing) {
      const c = useMusic.getState().cam;
      const pc = cameraOf();
      if (c.fit || c.window !== pc.window)
        setCam({ fit: false, window: pc.window, start: pc.start });
      else c.start = pc.start;
      dirty = true;
    }
    if (!dirty && !playing) return false;
    dirty = false;
    const wrap = canvas.parentElement;
    if (!wrap) return false;
    const W = wrap.clientWidth;
    const H = wrap.clientHeight;
    if (W <= 0 || H <= 0) return false;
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
    // Pages turn while playing (zoomed in): when the playhead, last seen in the window, nears its
    // right edge or leaves it (a loop's wrap, a seek), the window jumps to put it near the left.
    // A view moved away from the playhead by hand stays where it was put.
    if (playing && !ms.cam.fit) {
      const a = B.start;
      const z = B.start + B.window;
      const seen = !wasPlaying || (followT >= a && followT <= z);
      if (seen && (t >= a + B.window * PAGE_AT || t < a)) {
        ms.cam.start = Math.max(0, t - B.window * 0.1);
      }
    }
    wasPlaying = playing;
    followT = t;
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
        cam: { start: B.start, window: B.window, pitchRange: pitchWindow() },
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
    if (liveOn && B.view) {
      g.save();
      g.beginPath();
      g.rect(B.score.x, B.score.y, B.score.w, B.score.h);
      g.clip();
      g.translate(B.score.x, B.score.y);
      drawLiveLines(g, B.view, trail, {
        tokens,
        dark,
        colors: view.colors,
        oklch,
        customColors: piece.voices.map((v) => v.color),
      });
      g.restore();
    }
    B.hits.push({ ...B.score, kind: 'score' });
    drawBand(g, k, ms.sel, m, t, dark);
    drawStrips(g, k, m, ms.sel);
    drawRows(g, k, m, focusPart(m, ms.focus), ms.sel);
    drawOverlays(g, k, m, ms.sel);
    drawCursor(g, k, canvas);
    drawPlayhead(g, k, t);
    frameStats.start = B.start;
    frameStats.window = B.window;
    frameStats.head = (t - B.start) / B.window;
    frameStats.drawn++;
    return true;
  };
  // The performance e2e's timings (app-perf.spec), as the player's loop records them.
  let lastFrame = 0;
  const frame = (now: number): void => {
    raf = requestAnimationFrame(frame);
    const w0 = frameStats.enabled ? performance.now() : 0;
    draw();
    if (frameStats.enabled) {
      frameStats.work.push(performance.now() - w0);
      if (lastFrame > 0) frameStats.interval.push(now - lastFrame);
    }
    lastFrame = now;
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
