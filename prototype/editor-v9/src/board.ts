// The board: one canvas. Ruler, key band and chord strips on top; the score in the middle, drawn by
// the app's real drawScore from the real compiled score; the focused channel's rows underneath.
// Every clickable thing registers a hit box while it is drawn.
import { drawScore, DEFAULT_MONO } from '../../../src/render/draw';
import { clampStart, clampWindow, pitchToY, yToPitch } from '../../../src/render/camera';
import { levelAt, opacityAt } from '../../../src/render/level';
import { pitchAt } from '../../../src/core/query';
import { nameChord } from '../../../src/core/harmony';
import type { View } from '../../../src/render/types';
import { S, axisEnd, beatSec, barSec, hasTempo, momentById, pName, keyAtT, chordName, parsePick, pretty, ownerAt, noteOwner, heldOf, stretchOf, songEnd, num, meter, type Strip, type Block } from './state';
import type { Moment } from '../../../src/core/types';
import { tuneNotes } from './music';
import { drawRulerBand, BAND, HOV, barBeat } from './strip';
import { MONO, fitLabel, fitRight, drawHeld, wordForms, groupForms, beginLabels } from './ui';

/** The left gutter: row names, and beside the score the channels (main.ts lays them out there). */
export let G = 112;
export interface Hit { x: number; y: number; w: number; h: number; kind: string; data?: any; cursor?: string; tip?: string; hk?: string }
export interface StripRow { id: string; y: number; h: number; open: boolean }
export const L = {
  W: 0, H: 0, dpr: 1, rulerY: 0, rulerH: BAND.tickH, secY: BAND.tickH, secH: BAND.secH,
  strips: [] as StripRow[],
  scoreY: 0, scoreH: 0, rowsY: 0, rows: [] as { id: string; label: string; y: number; h: number }[],
  view: null as View | null, start: 0, window: 30, pps: 1,
};
export let HITS: Hit[] = [];
export const X = (t: number) => G + (t - L.start) * L.pps;
export const T = (x: number) => L.start + (x - G) / L.pps;
export const Yp = (p: number) => L.scoreY + pitchToY(L.view!, p);
export const Py = (y: number) => yToPitch(L.view!, y - L.scoreY);

let canvas: HTMLCanvasElement, g: CanvasRenderingContext2D;
export const overlay = { ghost: null as null | { t: number; p: number }, stroke: null as null | { t: number; p: number }[], span: null as null | [number, number] };

function css(name: string) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
export function tokens() {
  return { paper: css('--score'), ink: css('--ink'), ink2: css('--ink-2'), rule: css('--grid'), accent: css('--accent'), panel: css('--panel'), dark: css('--is-dark') === '1' };
}
export function initBoard(c: HTMLCanvasElement) { canvas = c; g = c.getContext('2d')!; }

/** The focused channel: its strip opens with labels, its rows show under the score. */
export function focusPart(): string | null {
  const ch = S.model.channels;
  if (S.focusPart !== null && ch.some((c) => c.part === S.focusPart)) return S.focusPart;
  return ch[0]?.part ?? null;
}
/** The strips in board order: Song, then the channels' own strips in channel order. */
function stripOrder(): Strip[] {
  const by = new Map(S.model.strips.map((s) => [s.id, s]));
  const out = [by.get('song')!];
  for (const c of S.model.channels) { const s = by.get(c.part); if (s && s.id !== 'song') out.push(s); }
  return out.filter(Boolean);
}
export const SONG_H = 18, OPEN_H = 18, THIN_H = 4;

function layout() {
  const wrap = canvas.parentElement!;
  const W = wrap.clientWidth, H = wrap.clientHeight;
  L.dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(W * L.dpr) || canvas.height !== Math.round(H * L.dpr)) {
    canvas.width = Math.round(W * L.dpr); canvas.height = Math.round(H * L.dpr);
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  }
  L.W = W; L.H = H;
  G = W < 640 ? 92 : 112;
  const fp = focusPart();
  let y = BAND.h + 3;
  L.strips = stripOrder().map((s) => {
    const open = s.id === 'song' || s.id === fp, h = s.id === 'song' ? (s.blocks.length ? SONG_H : 14) : open ? OPEN_H : THIN_H;
    const r = { id: s.id, y, h, open };
    y += h + (open ? 2 : 1);
    return r;
  });
  const top = y + 2;
  const ch = S.model.channels.find((c) => c.part === fp);
  const rows: { id: string; label: string; h: number }[] = [];
  if (ch) {
    rows.push({ id: 'rhythm', label: 'Rhythm', h: 14 });
    rows.push({ id: 'level', label: 'Volume', h: 24 });
    if (ch.drum && hasTempo()) rows.push({ id: 'beat', label: 'Beat', h: 16 + ch.voices.length * 9 });
  }
  if (S.model.other.length) rows.push({ id: 'other', label: 'Other', h: 14 });
  const rowsH = rows.reduce((a, r) => a + r.h + 2, 0);
  L.scoreY = top; L.scoreH = Math.max(120, H - top - rowsH - 2);
  y = L.scoreY + L.scoreH + 2;
  L.rows = rows.map((r) => { const o = { ...r, y }; y += r.h + 2; return o; });
  const D = Math.max(axisEnd(), 1e-6);
  const win = S.cam.fit ? D : clampWindow(S.cam.window, D);
  const st = S.cam.fit ? 0 : clampStart(S.cam.start, win, D);
  S.cam.window = win; S.cam.start = st;
  L.start = st; L.window = win; L.pps = (W - G) / win;
}

export function render() {
  if (!canvas || !S.compiled) return;
  layout();
  HITS = [];
  beginLabels('board');
  const parts = document.getElementById('parts');
  if (parts) { parts.style.top = L.scoreY + 'px'; parts.style.height = L.scoreH + 'px'; parts.style.width = G - 8 + 'px'; }
  const k = tokens();
  const { W, H, dpr } = L;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = css('--panel'); g.fillRect(0, 0, W, H);
  g.fillStyle = k.paper; g.fillRect(G, L.scoreY, W - G, L.scoreH);
  drawTheScore(k);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawRuler(k);
  drawStrips(k);
  drawRows(k);
  drawOverlays(k);
  drawPlayhead(k);
}

// ----------------------------------------------------------------------------- the score
type Hl = { ids?: Set<string>; voices?: Set<number> };
/** The renderer's own highlight: melodies (with their copies), a channel's lines. */
function highlightOf(): Hl {
  const s = S.sel;
  if (!s) return {};
  if (s.kind === 'note') return { ids: new Set([s.id]) };
  if (s.kind === 'moment') {
    const m = momentById(s.id);
    const blk = S.model.strips.flatMap((x) => x.blocks).find((b) => b.ids.includes(s.id));
    const ids = new Set(blk ? blk.ids : [s.id]);
    // a melody's copies light up with it
    if (m?.type === 'tune') for (const c of S.piece.moments) if ((c as any).followsTune === m.id) ids.add(c.id);
    return { ids };
  }
  if (s.kind === 'channel') {
    const ch = S.model.channels.find((c) => c.part === s.part);
    return { voices: new Set(ch?.voices ?? []) };
  }
  return {};
}
/**
 * A strip moment (or a note in one) lights its lines over its held span: the glide and the flat
 * part after it. `full` at full brightness, `half` (the note's moment's other lines) a step dimmer.
 */
function spanOf(): { a: number; b: number; full: Set<number>; half: Set<number> } | null {
  const s = S.sel;
  if (s?.kind !== 'moment' && s?.kind !== 'note') return null;
  const h = heldOf(s.id);
  if (!h) return null;
  if (s.kind === 'moment') return { a: h.a, b: h.b, full: h.voices, half: new Set() };
  const half = new Set(h.voices); half.delete(s.voice);
  return { a: h.a, b: h.b, full: new Set([s.voice]), half };
}
/** The other lines of a selected note's moment: this much of the way from dimmed to full. */
export const HALF_STEP = 0.5;
/** The x span the score lit for the selection this frame (unclipped; checks). */
export const LIT: { span: [number, number] | null } = { span: null };
const NOTHING = new Set(['\u0000']); // a highlight that matches nothing: the dimmed score
let off: HTMLCanvasElement | null = null;
function drawTheScore(k: ReturnType<typeof tokens>) {
  const base = {
    tokens: { paper: k.paper, ink: k.ink, ink2: k.ink2, rule: k.rule, accent: k.accent, panel: k.panel },
    dark: k.dark,
    colors: S.piece.view.colors ?? 'pitch',
    oklch: true,
    customColors: S.piece.voices.map((v) => v.color),
    futureOpacity: S.playing ? 0.55 : 1,
    hud: false,
    guideLabels: S.hz,
    playhead: false,
    heads: S.playing,
    traces: true,
    bars: hasTempo() ? { bpm: S.piece.view.gridBpm, meter: S.piece.view.meter } : undefined,
    markers: false,
    sections: false,
  };
  const draw = (ctx: CanvasRenderingContext2D, hl: Hl) => drawScore(
    ctx as any, S.compiled, { start: L.start, window: L.window },
    { ...base, highlight: hl.ids, highlightVoices: hl.voices } as any,
    S.t, { width: L.W - G, height: L.scoreH }, L.dpr, { x: G, y: L.scoreY },
  );
  const sp = spanOf();
  LIT.span = sp ? [X(sp.a), X(sp.b)] : null;
  g.save();
  g.beginPath(); g.rect(G, L.scoreY, L.W - G, L.scoreH); g.clip();
  let view: View;
  if (!sp) view = draw(g, highlightOf());
  else {
    // the dimmed score, then inside the held span the picture with its lines highlighted
    view = draw(g, { ids: NOTHING });
    const xa = Math.max(G, X(sp.a)), xb = Math.min(L.W, X(sp.b));
    if (xb > xa) {
      g.setTransform(L.dpr, 0, 0, L.dpr, 0, 0); // drawScore leaves its offset on the transform
      g.beginPath(); g.rect(xa, L.scoreY, xb - xa, L.scoreH); g.clip();
      draw(g, { voices: sp.full });
      if (sp.half.size) {
        // a step dimmer: the picture with them highlighted too, laid over at part strength
        off ??= document.createElement('canvas');
        if (off.width !== canvas.width || off.height !== canvas.height) { off.width = canvas.width; off.height = canvas.height; }
        const o = off.getContext('2d')!;
        o.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
        draw(o, { voices: new Set([...sp.full, ...sp.half]) });
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.globalAlpha = HALF_STEP; g.drawImage(off, 0, 0); g.globalAlpha = 1;
        g.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
      }
    }
  }
  g.restore();
  L.view = view;
  if (!S.hz) guideNames(k, view);
  HITS.push({ x: G, y: L.scoreY, w: L.W - G, h: L.scoreH, kind: 'score' });
}
/** The octave guides' names without Hz ("A6"), where the renderer puts its "A6 1760 Hz". */
function guideNames(k: ReturnType<typeof tokens>, view: View) {
  g.save();
  g.beginPath(); g.rect(G, L.scoreY, L.W - G, L.scoreH); g.clip();
  g.font = `10px ${DEFAULT_MONO}`; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  g.fillStyle = k.ink2; g.globalAlpha = 0.75;
  for (let n = 21; n <= 105; n += 12) {
    if (n < view.pLo || n > view.pHi) continue;
    g.fillText(`A${Math.floor(n / 12) - 1}`, G + 6, L.scoreY + Math.round(pitchToY(view, n)) + 0.5 - 4);
  }
  g.restore();
}

/** The line under (x, y): the nearest drawn pitch within 8 px; ties to the selected line, then originals. */
export function hitLine(x: number, y: number): { voice: number; t: number; p: number; id: string | undefined } | null {
  if (!L.view) return null;
  const selVoice = S.sel?.kind === 'note' ? S.sel.voice : -1;
  let best: { voice: number; t: number; p: number; d: number; rank: number } | null = null;
  for (const v of S.compiled.voices) {
    for (let j = -2; j <= 2; j++) {
      const t = T(x + j * 3);
      const p = pitchAt(v, t);
      if (p === null) continue;
      if (opacityAt(v, t) < 0.02 && v.index !== selVoice) continue;
      const d = Math.hypot(j * 3, Yp(p) - y);
      if (d > 8) continue;
      const own = ownerAt(v.index, T(x)).id;
      const copy = own ? !!(momentById(own) as any)?.followsTune : false;
      const rank = (v.index === selVoice ? 0 : 2) + (copy ? 1 : 0);
      if (!best || d < best.d - 1 || (Math.abs(d - best.d) <= 1 && rank < best.rank)) best = { voice: v.index, t: T(x), p, d, rank };
    }
  }
  if (!best) return null;
  return { voice: best.voice, t: best.t, p: best.p, id: noteOwner(best.voice, best.t) };
}

// ----------------------------------------------------------------------------- ruler band, strips
function label(text: string, x: number, y: number, color: string, font = '10px', align: CanvasTextAlign = 'left') {
  g.font = `${font} ${MONO}`;
  g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle';
  g.fillText(text, x, y);
}
function gutterLabel(text: string, y: number, h: number, color: string) {
  fitRight(g, 'gutter', [text.toUpperCase(), text.toUpperCase().slice(0, 4)], 4, G - 8, y + h / 2, color);
}
export function timeLabel(t: number): string {
  if (hasTempo()) { const { bar, beat } = barBeat(t); return `${bar}:${num(beat)}`; }
  return `${num(t, 1)}s`;
}
function drawRuler(k: ReturnType<typeof tokens>) {
  // the shared ruler band (strip.ts): bar numbers with key-change markers, then the sections
  const ax = { X, T, x0: G, x1: L.W };
  drawRulerBand(g, k, ax, L.rulerY, HITS);
  const se = X(songEnd());
  g.fillStyle = k.accent; g.fillRect(se - 1, L.rulerY, 2, L.rulerH);
  HITS.push({ x: se - 4, y: L.rulerY, w: 8, h: L.rulerH, kind: 'end', cursor: 'ew-resize', tip: 'Song end · drag' });
}
export function blockLabel(m: Moment, t: number): string {
  const a = m as any, key = keyAtT(t);
  switch (m.type) {
    case 'chord': {
      const n = a.notes;
      if (n.kind === 'chord') { const pk = parsePick(n.symbol); return pk ? chordName(pk, key) : pretty(n.symbol); }
      if (n.kind === 'pitches') return n.pitches.length === 1 ? pName(n.pitches[0], key) : pretty(nameChord(n.pitches, Math.min(...n.pitches), key));
      if (n.kind === 'degrees') return 'deg ' + n.degrees.map((d: number) => d + 1).join(' ');
      return 'same notes';
    }
    case 'unison': return typeof a.pitch === 'number' ? pName(a.pitch, key) + ' unison' : 'unison ' + a.pitch;
    case 'shift': return a.steps ? 'steps' : `${a.by > 0 ? '↑' : '↓'}${Math.abs(a.by)}${a.unit === 'semitones' ? ' st' : ''}`;
    case 'spread': return a.factor === -1 ? 'upside down' : a.factor > 1 ? `wider ×${num(a.factor)}` : a.factor < 0 ? 'upside down' : `closer ×${num(a.factor)}`;
    case 'split': return `split +${a.count ?? ''}`;
    case 'merge': return `merge −${a.count ?? ''}`;
    case 'progression': return a.chords.map((c: any) => pretty(c.notes)).join(' ');
  }
  return m.type;
}
/** A block's label, then shorter forms: whole words, then the chord's root. */
function blockForms(m: Moment, t: number): string[] {
  const full = blockLabel(m, t), root = /^[A-G][♭♯#b]?/.exec(full)?.[0];
  return [...new Set([...wordForms(full), ...(root ? [root] : [])])];
}
/** A strip moment's glide as a ramp at its block's left edge: from where the change begins to arrival. */
function rampOf(m: Moment, a: number): [number, number] | null {
  const gl = { ...(S.piece.defaults as any)?.glide, ...((m as any).glide ?? {}) };
  const len = (Number(gl.length) || 0) + (Number(gl.stagger) || 0);
  if (!(len > 0)) return null;
  // a landing glide arrives on the moment's time; the rest start there and take their length
  const x = X(a), x1 = a < m.at - 1e-6 ? X(m.at) : X(a + len);
  return [x, Math.max(x + 2, x1)];
}
/** Moments whose blocks start together on a strip: one block with a count. */
function groupsOf(s: Strip) {
  const out: { at: number; a: number; z: number; blocks: Block[] }[] = [];
  for (const b of s.blocks) {
    const last = out[out.length - 1];
    if (last && X(b.a) - X(last.a) < 4) { last.blocks.push(b); last.z = Math.max(last.z, b.z); }
    else out.push({ at: b.at, a: b.a, z: b.z, blocks: [b] });
  }
  return out;
}
const isOn = (ids: string[]) => (S.sel?.kind === 'moment' || S.sel?.kind === 'note') && ids.includes(S.sel.id);
function drawStrips(k: ReturnType<typeof tokens>) {
  const byId = new Map(S.model.strips.map((s) => [s.id, s]));
  for (const r of L.strips) {
    const s = byId.get(r.id)!, y = r.y, h = r.h;
    const ch = S.model.channels.find((c) => c.part === s.id);
    const col = ch ? ch.color : k.ink2;
    // gutter: SONG, the open channel's name with its colour, or a thin band's swatch
    if (!ch) gutterLabel('Song', y, h, k.ink);
    else if (r.open) { g.fillStyle = col; g.fillRect(G - 5, y, 2, h); fitRight(g, 'gutter', [ch.name.toUpperCase(), ch.name.toUpperCase().slice(0, 7)], 4, G - 10, y + h / 2, k.ink, '9.5px'); }
    else { g.fillStyle = col; g.fillRect(G - 14, y, 9, h); }
    if (ch) HITS.push({ x: 0, y, w: G, h, kind: 'stripHead', data: { part: ch.part }, cursor: 'pointer', tip: `${ch.name} · its own chords`, hk: 'head:' + ch.part });
    g.fillStyle = k.paper; g.fillRect(G, y, L.W - G, h);
    // + adds a chord at the end of an open strip
    const lastEnd = s.blocks.length ? s.blocks[s.blocks.length - 1].z : 0;
    const px = r.open ? Math.min(L.W - 22, X(lastEnd) + 4) : Infinity;
    const grs = groupsOf(s);
    for (const gr of grs) {
      const a = X(gr.a), z = X(gr.z);
      if (z < G || a > L.W) continue;
      const ids = gr.blocks.flatMap((b) => b.ids), m = gr.blocks[0].m, on = isOn(ids), hk = 'blk:' + ids[0];
      const muted = gr.blocks.every((b) => (b.m as any).muted);
      drawHeld(g, k, G, L.W, y, h, { a, z, ramp: rampOf(m, gr.a), tick: gr.a < gr.at - 1e-6 ? X(gr.at) : null, on, hover: HOV.key === hk, key: hk, color: col, alpha: ch ? (r.open ? 0.2 : 0.42) : 0.13, dim: muted });
      const names = gr.blocks.map((b) => blockLabel(b.m, b.at));
      if (r.open) fitLabel(g, 'strip:' + s.id, groupForms(blockForms(m, gr.at), names.join(' · '), gr.blocks.length), Math.max(G, a), Math.min(L.W, z, px - 2), y + h / 2, on ? k.accent : muted ? k.ink2 : k.ink, '500 10.5px');
      const xa = Math.max(G, a);
      HITS.push({ x: xa, y, w: Math.max(4, Math.min(L.W, z) - xa), h, kind: 'block', data: { strip: s.id, id: ids[0] }, tip: `${s.label} · ${names.join(' · ')} · ${timeLabel(gr.at)}`, hk });
      if (gr !== grs[0] && r.open) HITS.push({ x: a - 4, y, w: 8, h, kind: 'blockEdge', data: { strip: s.id, id: ids[0] }, cursor: 'ew-resize' });
    }
    if (r.open) {
      g.fillStyle = k.paper; g.fillRect(px, y + 1, 17, h - 2);
      g.strokeStyle = k.rule; g.strokeRect(px + 0.5, y + 1.5, 16, h - 3);
      label('+', px + 8.5, y + h / 2, k.ink2, '12px', 'center');
      HITS.push({ x: px, y, w: 18, h, kind: 'addChord', data: { strip: s.id }, tip: 'Add a chord', cursor: 'pointer' });
    }
  }
}

// ----------------------------------------------------------------------------- rows under the score
function drawRows(k: ReturnType<typeof tokens>) {
  const fp = focusPart();
  const ch = S.model.channels.find((c) => c.part === fp);
  for (const r of L.rows) {
    g.fillStyle = k.paper; g.fillRect(G, r.y, L.W - G, r.h);
    if (r.id === 'beat') fitRight(g, 'gutter', ['BEAT'], 4, G - 8, r.y + 7, k.ink2);
    else gutterLabel(r.label, r.y, r.h, k.ink2);
    HITS.push({ x: G, y: r.y, w: L.W - G, h: r.h, kind: 'row', data: { row: r.id, part: fp } });
    if (r.id === 'rhythm' && ch) drawRhythmRow(k, r, ch.part);
    if (r.id === 'level' && ch) drawLevelRow(k, r, ch);
    if (r.id === 'beat' && ch) drawBeatRow(k, r, ch);
    if (r.id === 'other') drawOtherRow(k, r);
  }
}
export function regionLabel(m: Moment): string {
  const a = m as any;
  if (m.type === 'walk') return a.fixed ? 'Wander · fixed' : 'Wander';
  if (m.type === 'pulse') {
    if (a.mode === 'together') return 'Pulse';
    return 'Arpeggio ' + ({ up: '↑', down: '↓', updown: '↑↓', random: '?', order: a.order?.join('') ?? '' } as any)[a.mode];
  }
  return m.type;
}
function drawRhythmRow(k: ReturnType<typeof tokens>, r: { y: number; h: number }, part: string) {
  const list = S.model.rows.get(part)?.rhythm ?? [];
  if (!list.length) fitLabel(g, 'rhythm', ['Hold · click to add a rhythm', 'Hold'], G, L.W, r.y + r.h / 2, k.ink2, '9.5px');
  for (const m of list) {
    const a = X(m.at), z = X((m as any).until);
    if (z < G || a > L.W) continue;
    const on = S.sel?.kind === 'moment' && S.sel.id === m.id;
    const xa = Math.max(G, a);
    const hk = 'reg:' + m.id;
    drawHeld(g, k, G, L.W, r.y + 1, r.h - 2, { a, z: z + 1, on, hover: HOV.key === hk, alpha: 0.14 });
    fitLabel(g, 'rhythm', wordForms(regionLabel(m)), xa, Math.min(L.W, z), r.y + r.h / 2, on ? k.accent : k.ink, '9.5px');
    HITS.push({ x: xa, y: r.y, w: z - xa, h: r.h, kind: 'region', data: { id: m.id }, tip: `${regionLabel(m)} · ${timeLabel(m.at)}`, hk });
    HITS.push({ x: z - 4, y: r.y, w: 8, h: r.h, kind: 'regionEnd', data: { id: m.id }, cursor: 'ew-resize' });
  }
}
export const LEVEL_MAX = 1.5;
export function levelY(r: { y: number; h: number }, v: number) { return r.y + r.h - 3 - (Math.min(v, LEVEL_MAX) / LEVEL_MAX) * (r.h - 6); }
function drawLevelRow(k: ReturnType<typeof tokens>, r: { y: number; h: number }, ch: { part: string; voices: number[]; color: string }) {
  // the channel's level: its loudest line alive at t
  const vs = ch.voices.map((i) => S.compiled.voices[i]);
  const lvl = (t: number) => { let m = 0; for (const v of vs) if (pitchAt(v, t) !== null) m = Math.max(m, levelAt(v, t)); return m; };
  g.strokeStyle = k.rule; g.beginPath(); g.moveTo(G, levelY(r, 1) + 0.5); g.lineTo(L.W, levelY(r, 1) + 0.5); g.stroke();
  g.strokeStyle = ch.color || k.ink; g.lineWidth = 1.4; g.beginPath();
  for (let x = G; x <= L.W; x += 3) {
    const y = levelY(r, lvl(T(x)));
    if (x === G) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.stroke(); g.lineWidth = 1;
  const rows = S.model.rows.get(ch.part);
  for (const m of rows?.level ?? []) {
    const a = m as any, x0 = X(m.at), x1 = X(m.at + a.over), y = levelY(r, a.gain);
    const on = S.sel?.kind === 'moment' && S.sel.id === m.id;
    g.fillStyle = on ? k.accent : k.ink;
    g.fillRect(x1 - 3, y - 3, 6, 6);
    g.globalAlpha = 0.5; g.fillRect(x0 - 0.5, y - 4, 1, 8); g.globalAlpha = 1;
    HITS.push({ x: x1 - 6, y: y - 6, w: 12, h: 12, kind: 'levelPt', data: { id: m.id }, cursor: 'move' });
  }
  const snd = rows?.sound ?? [];
  snd.forEach((m, i) => {
    const x = X(m.at), on = S.sel?.kind === 'moment' && S.sel.id === m.id;
    g.fillStyle = on ? k.accent : k.ink2;
    g.beginPath(); g.moveTo(x, r.y + 2); g.lineTo(x + 4, r.y + 6); g.lineTo(x, r.y + 10); g.lineTo(x - 4, r.y + 6); g.fill();
    const t = fitLabel(g, 'sound', [(m as any).preset], x + 4, Math.min(L.W, snd[i + 1] ? X(snd[i + 1].at) - 4 : L.W), r.y + 7, on ? k.accent : k.ink2, '9px', 2);
    HITS.push({ x: x - 6, y: r.y, w: t ? g.measureText(t).width + 14 : 12, h: 12, kind: 'sound', data: { id: m.id }, tip: `Sound · ${(m as any).preset} · ${timeLabel(m.at)}` });
  });
}
function drawBeatRow(k: ReturnType<typeof tokens>, r: { y: number; h: number }, ch: { part: string; voices: number[] }) {
  const d = (S.piece as any).drums?.[ch.part];
  const bs = barSec();
  const nb = Math.ceil(songEnd() / bs - 1e-6);
  const selBars = S.sel?.kind === 'block' && S.sel.strip === 'beat:' + ch.part ? (S.sel as any) : null;
  for (let i = 0; i < nb; i++) {
    const a = X(i * bs), z = X((i + 1) * bs);
    if (z < G || a > L.W) continue;
    const pid = d?.bars?.[i] ?? null;
    const on = selBars && i >= selBars.a && i <= selBars.b;
    g.strokeStyle = on ? k.accent : k.rule; g.strokeRect(a + 1.5, r.y + 1.5, z - a - 3, 12);
    if (pid) { g.fillStyle = css('--c-drums'); g.globalAlpha = 0.18; g.fillRect(a + 2, r.y + 2, z - a - 4, 11); g.globalAlpha = 1; }
    fitLabel(g, 'beat', pid ? [`${pid} · ${d.patterns[pid]?.name ?? ''}`, pid] : ['–'], a + 1, z - 1, r.y + 8, pid ? k.ink : k.ink2, '9px', 3);
    HITS.push({ x: a, y: r.y, w: z - a, h: 14, kind: 'beatBar', data: { part: ch.part, bar: i }, tip: pid ? `Bar ${i + 1} · ${pid} · ${d.patterns[pid]?.name ?? ''}` : `Bar ${i + 1} · no beat` });
    if (!pid) continue;
    const pat = d.patterns[pid];
    ch.voices.forEach((vi, j) => {
      const vid = S.piece.voices[vi].id, steps = pat.rows[vid] ?? [];
      const y = r.y + 16 + j * 9;
      steps.forEach((acc: number, s: number) => {
        if (!acc) return;
        const x = X(i * bs + (s * bs) / 16);
        g.fillStyle = css('--c-drums'); g.globalAlpha = 0.4 + 0.6 * acc;
        g.fillRect(x, y, Math.max(2, (bs / 16) * L.pps - 1), 6); g.globalAlpha = 1;
      });
      HITS.push({ x: a, y, w: z - a, h: 9, kind: 'drumCell', data: { part: ch.part, bar: i, voice: vid } });
    });
  }
  ch.voices.forEach((vi, j) => { const n = S.piece.voices[vi].name ?? 'drum'; fitRight(g, 'gutter', [n, n.slice(0, 5)], 4, G - 8, r.y + 19 + j * 9, k.ink2, '8.5px'); });
}
function drawOtherRow(k: ReturnType<typeof tokens>, r: { y: number; h: number }) {
  const os = S.model.other;
  os.forEach((m, i) => {
    const x = X(m.at), on = S.sel?.kind === 'moment' && S.sel.id === m.id;
    if (x < G - 40 || x > L.W) return;
    g.fillStyle = on ? k.accent : k.ink2; g.fillRect(x, r.y + 2, 1.5, r.h - 4);
    fitLabel(g, 'other', [m.type], x, Math.min(L.W, os[i + 1] ? X(os[i + 1].at) : L.W), r.y + r.h / 2, on ? k.accent : k.ink2, '9px', 3);
    HITS.push({ x: x - 3, y: r.y, w: 44, h: r.h, kind: 'other', data: { id: m.id }, tip: `${m.type} · ${timeLabel(m.at)} · this editor can't edit it yet` });
  });
}

// ----------------------------------------------------------------------------- overlays
function drawOverlays(k: ReturnType<typeof tokens>) {
  g.save(); g.beginPath(); g.rect(G, L.scoreY, L.W - G, L.scoreH); g.clip();
  const s = S.sel;
  // the selected note's stretch: a band under it and a ring at the pointer's time
  if (s?.kind === 'note') {
    const h = heldOf(s.id);
    const [a, b] = h ? [h.a, h.b] : stretchOf(s.voice, s.id, s.t);
    const p = pitchAt(S.compiled.voices[s.voice], s.t);
    g.fillStyle = k.accent; g.globalAlpha = 0.9; g.fillRect(X(a), L.scoreY + L.scoreH - 4, Math.max(2, X(b) - X(a)), 2); g.globalAlpha = 1;
    if (p !== null) { g.strokeStyle = k.accent; g.lineWidth = 1.5; g.beginPath(); g.arc(X(s.t), Yp(p), 6, 0, Math.PI * 2); g.stroke(); g.lineWidth = 1; }
  }
  // a selected melody: its note handles (the first one moves the whole melody)
  const mid = s?.kind === 'moment' || s?.kind === 'note' ? s.id : null;
  const m = mid ? momentById(mid) : null;
  if (m?.type === 'tune') {
    const notes = tuneNotes(m);
    notes.forEach((n, i) => {
      if (n.rest) return;
      const on = s?.kind === 'moment' && s.note === i;
      const x = X(n.t0), y = Yp(n.p);
      g.fillStyle = i === 0 ? k.accent : k.ink; g.strokeStyle = k.paper;
      g.fillRect(x - 3.5, y - 3.5, 7, 7); g.strokeRect(x - 3.5, y - 3.5, 7, 7);
      if (on) { g.strokeStyle = k.accent; g.strokeRect(x - 6, y - 6, 12, 12); }
      HITS.push({ x: x - 6, y: y - 6, w: 12, h: 12, kind: 'tuneNote', data: { id: m.id, i }, cursor: i === 0 ? 'move' : 'ns-resize' });
    });
  }
  if (overlay.ghost) {
    const { t, p } = overlay.ghost;
    g.fillStyle = k.accent; g.globalAlpha = 0.5; g.fillRect(X(t) - 1, Yp(p) - 3, 10, 6); g.globalAlpha = 1;
    label(pName(p, keyAtT(t)), X(t) + 12, Yp(p), k.accent, '10px');
  }
  if (overlay.stroke && overlay.stroke.length) {
    g.strokeStyle = k.accent; g.lineWidth = 3; g.globalAlpha = 0.7; g.beginPath();
    overlay.stroke.forEach((q, i) => { const x0 = X(q.t), y = Yp(q.p); if (i) g.lineTo(x0, y); else g.moveTo(x0, y); });
    g.stroke(); g.globalAlpha = 1; g.lineWidth = 1;
  }
  g.restore();
}
function drawPlayhead(k: ReturnType<typeof tokens>) {
  const x = X(S.t);
  if (x < G || x > L.W) return;
  g.fillStyle = k.accent; g.fillRect(Math.round(x), L.rulerY, 1, L.H);
  g.beginPath(); g.moveTo(x - 4, 0); g.lineTo(x + 5, 0); g.lineTo(x + 0.5, 6); g.fill();
}

export function hitAt(x: number, y: number): Hit | null {
  for (let i = HITS.length - 1; i >= 0; i--) {
    const h = HITS[i];
    if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h;
  }
  return null;
}
export const boardCanvas = () => canvas;
export { meter };
