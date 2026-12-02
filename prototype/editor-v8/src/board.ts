// The board: one canvas. Ruler, key band and chord strips on top; the score in the middle, drawn by
// the app's real drawScore from the real compiled score; the focused channel's rows underneath.
// Every clickable thing registers a hit box while it is drawn.
import { drawScore } from '../../../src/render/draw';
import { clampStart, clampWindow, pitchToY, yToPitch } from '../../../src/render/camera';
import { levelAt, opacityAt } from '../../../src/render/level';
import { pitchAt } from '../../../src/core/query';
import { nameChord } from '../../../src/core/harmony';
import type { View } from '../../../src/render/types';
import { S, beatSec, barSec, hasTempo, keyName, momentById, pName, keyAtT, chordName, parsePick, pretty, ownerAt, stretchOf, songEnd, num, meter, pad2 } from './state';
import type { Moment } from '../../../src/core/types';
import { tuneNotes } from './music';

export const G = 92; // gutter for row labels
export interface Hit { x: number; y: number; w: number; h: number; kind: string; data?: any; cursor?: string }
export const L = {
  W: 0, H: 0, dpr: 1, rulerY: 0, rulerH: 18, keyY: 0, keyH: 14, stripY: 0, stripH: 22,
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

/** The focused channel: its rows show under the score. */
export function focusPart(): string | null {
  const ch = S.model.channels;
  if (S.focusPart !== null && ch.some((c) => c.part === S.focusPart)) return S.focusPart;
  return ch[0]?.part ?? null;
}

function layout() {
  const wrap = canvas.parentElement!;
  const W = wrap.clientWidth, H = wrap.clientHeight;
  L.dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(W * L.dpr) || canvas.height !== Math.round(H * L.dpr)) {
    canvas.width = Math.round(W * L.dpr); canvas.height = Math.round(H * L.dpr);
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  }
  L.W = W; L.H = H;
  L.rulerY = 0; L.keyY = L.rulerH;
  const ns = S.model.strips.length;
  L.stripH = Math.max(15, Math.min(24, Math.floor((H * 0.22) / Math.max(1, ns))));
  L.stripY = L.keyY + L.keyH + 2;
  const top = L.stripY + ns * L.stripH + 6;
  const fp = focusPart();
  const ch = S.model.channels.find((c) => c.part === fp);
  const rows: { id: string; label: string; h: number }[] = [];
  if (ch) {
    rows.push({ id: 'rhythm', label: 'Rhythm', h: 18 });
    rows.push({ id: 'level', label: 'Volume', h: 34 });
    if (ch.drum && hasTempo()) rows.push({ id: 'beat', label: 'Beat', h: 16 + ch.voices.length * 9 });
  }
  if (S.model.other.length) rows.push({ id: 'other', label: 'Other', h: 16 });
  const rowsH = rows.reduce((a, r) => a + r.h + 2, 0);
  L.scoreY = top; L.scoreH = Math.max(120, H - top - rowsH - 4);
  let y = L.scoreY + L.scoreH + 4;
  L.rows = rows.map((r) => { const o = { ...r, y }; y += r.h + 2; return o; });
  const D = Math.max(S.compiled.duration, 1e-6);
  const win = S.cam.fit ? D : clampWindow(S.cam.window, D);
  const st = S.cam.fit ? 0 : clampStart(S.cam.start, win, D);
  S.cam.window = win; S.cam.start = st;
  L.start = st; L.window = win; L.pps = (W - G) / win;
}

export function render() {
  if (!canvas || !S.compiled) return;
  layout();
  HITS = [];
  const k = tokens();
  const { W, H, dpr } = L;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = css('--panel'); g.fillRect(0, 0, W, H);
  g.fillStyle = k.paper; g.fillRect(G, L.scoreY, W - G, L.scoreH);
  drawTheScore(k);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawRuler(k);
  drawKeyBand(k);
  drawStrips(k);
  drawRows(k);
  drawOverlays(k);
  drawPlayhead(k);
}

// ----------------------------------------------------------------------------- the score
function highlightOf(): { ids?: Set<string>; voices?: Set<number> } {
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
function drawTheScore(k: ReturnType<typeof tokens>) {
  const hl = highlightOf();
  g.save();
  g.beginPath(); g.rect(G, L.scoreY, L.W - G, L.scoreH); g.clip();
  const view = drawScore(
    g as any,
    S.compiled,
    { start: L.start, window: L.window },
    {
      tokens: { paper: k.paper, ink: k.ink, ink2: k.ink2, rule: k.rule, accent: k.accent, panel: k.panel },
      dark: k.dark,
      colors: S.piece.view.colors ?? 'pitch',
      oklch: true,
      customColors: S.piece.voices.map((v) => v.color),
      futureOpacity: S.playing ? 0.55 : 1,
      hud: false,
      highlight: hl.ids,
      highlightVoices: hl.voices,
      playhead: false,
      heads: S.playing,
      traces: true,
      bars: hasTempo() ? { bpm: S.piece.view.gridBpm, meter: S.piece.view.meter } : undefined,
      markers: false,
      sections: false,
    },
    S.t,
    { width: L.W - G, height: L.scoreH },
    L.dpr,
    { x: G, y: L.scoreY },
  );
  g.restore();
  L.view = view;
  HITS.push({ x: G, y: L.scoreY, w: L.W - G, h: L.scoreH, kind: 'score' });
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
  return { voice: best.voice, t: best.t, p: best.p, id: ownerAt(best.voice, best.t).id };
}

// ----------------------------------------------------------------------------- ruler, key band, strips
function label(text: string, x: number, y: number, color: string, font = '10px', align: CanvasTextAlign = 'left') {
  g.font = `${font} ui-monospace, 'SF Mono', Menlo, Consolas, monospace`;
  g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle';
  g.fillText(text, x, y);
}
function gutterLabel(text: string, y: number, h: number, color: string, sub?: string) {
  label(text.toUpperCase(), G - 8, y + h / 2 - (sub ? 4 : 0), color, '9.5px', 'right');
  if (sub) label(sub, G - 8, y + h / 2 + 6, color, '8.5px', 'right');
}
export function timeLabel(t: number): string {
  if (hasTempo()) {
    const b = beatSec(), bar = Math.floor(t / barSec() + 1e-6), beat = (t - bar * barSec()) / b;
    return `${bar + 1}:${num(beat + 1)}`;
  }
  return `${num(t, 1)}s`;
}
function drawRuler(k: ReturnType<typeof tokens>) {
  const y = L.rulerY, h = L.rulerH;
  g.fillStyle = k.panel; g.fillRect(G, y, L.W - G, h);
  gutterLabel(hasTempo() ? 'Bar' : 'Time', y, h, k.ink2);
  const end = S.compiled.duration;
  if (hasTempo()) {
    const bs = barSec();
    const every = Math.max(1, Math.ceil(28 / (bs * L.pps)));
    for (let i = 0; i * bs <= end; i++) {
      const x = X(i * bs);
      if (x < G - 1 || x > L.W) continue;
      if (i % every) continue;
      g.fillStyle = k.ink2; g.globalAlpha = 0.5; g.fillRect(Math.round(x), y + 3, 1, h - 3); g.globalAlpha = 1;
      label(pad2(i + 1), x + 3, y + h / 2, k.ink2);
    }
  } else {
    const step = [0.5, 1, 2, 5, 10, 15, 30, 60].find((s) => s * L.pps >= 40) ?? 60;
    for (let t = 0; t <= end; t += step) {
      const x = X(t);
      if (x < G - 1 || x > L.W) continue;
      g.fillStyle = k.ink2; g.globalAlpha = 0.5; g.fillRect(Math.round(x), y + 3, 1, h - 3); g.globalAlpha = 1;
      label(`${Math.floor(t / 60)}:${pad2(Math.floor(t % 60))}`, x + 3, y + h / 2, k.ink2);
    }
  }
  const se = X(songEnd());
  g.fillStyle = k.accent; g.fillRect(se - 1, y, 2, h);
  HITS.push({ x: se - 4, y, w: 8, h, kind: 'end', cursor: 'ew-resize' });
  if (S.sel?.kind === 'span') {
    const a = X(S.sel.a), b = X(S.sel.b);
    g.fillStyle = k.accent; g.globalAlpha = 0.25; g.fillRect(a, y, b - a, h); g.globalAlpha = 1;
  }
  HITS.push({ x: G, y, w: L.W - G, h, kind: 'ruler', cursor: 'col-resize' });
}
function drawKeyBand(k: ReturnType<typeof tokens>) {
  const y = L.keyY, h = L.keyH;
  gutterLabel('Key', y, h, k.ink2);
  const ks = S.compiled.keys.length ? S.compiled.keys : [{ t: 0, key: S.piece.key }];
  ks.forEach((kc, i) => {
    const a = Math.max(G, X(kc.t)), b = Math.min(L.W, X(ks[i + 1]?.t ?? S.compiled.duration));
    if (b <= a) return;
    const km = S.model.keys.find((m) => Math.abs(m.at - kc.t) < 1e-6);
    const on = (S.sel?.kind === 'moment' && km && S.sel.id === km.id) || (!S.sel && i === 0 && false);
    g.strokeStyle = on ? k.accent : k.rule; g.strokeRect(a + 0.5, y + 0.5, b - a - 1, h - 1);
    g.save(); g.beginPath(); g.rect(a, y, b - a - 2, h); g.clip();
    label(keyName(kc.key), a + 4, y + h / 2, on ? k.accent : k.ink2, '9.5px');
    g.restore();
    HITS.push({ x: a, y, w: b - a, h, kind: 'key', data: km ? km.id : null });
  });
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
function drawStrips(k: ReturnType<typeof tokens>) {
  S.model.strips.forEach((s, si) => {
    const y = L.stripY + si * L.stripH, h = L.stripH - 3;
    gutterLabel(s.label, y, h, s.id === 'song' ? k.ink : k.ink2);
    g.fillStyle = k.paper; g.fillRect(G, y, L.W - G, h);
    for (const b of s.blocks) {
      const a = X(b.at), z = X(b.end);
      if (z < G || a > L.W) continue;
      const on = (S.sel?.kind === 'moment' && b.ids.includes(S.sel.id)) || (S.sel?.kind === 'note' && b.ids.includes(S.sel.id));
      const xa = Math.max(G, a);
      if (on) { g.fillStyle = k.accent; g.globalAlpha = 0.12; g.fillRect(xa, y, z - xa, h); g.globalAlpha = 1; }
      g.fillStyle = k.ink2; g.globalAlpha = 0.6; g.fillRect(Math.round(a), y, 1, h); g.globalAlpha = 1;
      const muted = (b.m as any).muted;
      g.save(); g.beginPath(); g.rect(xa, y, Math.max(0, z - xa - 2), h); g.clip();
      label(blockLabel(b.m, b.at), xa + 4, y + h / 2, on ? k.accent : muted ? k.ink2 : k.ink, `500 ${L.stripH > 19 ? 12 : 10}px`);
      g.restore();
      if (on) { g.strokeStyle = k.accent; g.strokeRect(xa + 0.5, y + 0.5, z - xa - 1, h - 1); }
      HITS.push({ x: xa, y, w: z - xa, h, kind: 'block', data: { strip: s.id, id: b.ids[0] } });
      if (b !== s.blocks[0]) HITS.push({ x: a - 4, y, w: 8, h, kind: 'blockEdge', data: { strip: s.id, id: b.ids[0] }, cursor: 'ew-resize' });
    }
    // + adds a chord at the end of the strip
    const lastEnd = s.blocks.length ? s.blocks[s.blocks.length - 1].end : 0;
    const ax = Math.min(L.W - 22, X(lastEnd) + 4);
    g.strokeStyle = k.rule; g.strokeRect(ax + 0.5, y + 2.5, 16, h - 5);
    label('+', ax + 8, y + h / 2, k.ink2, '12px', 'center');
    HITS.push({ x: ax, y, w: 18, h, kind: 'addChord', data: { strip: s.id } });
  });
}

// ----------------------------------------------------------------------------- rows under the score
function drawRows(k: ReturnType<typeof tokens>) {
  const fp = focusPart();
  const ch = S.model.channels.find((c) => c.part === fp);
  for (const r of L.rows) {
    g.fillStyle = k.paper; g.fillRect(G, r.y, L.W - G, r.h);
    if (r.id === 'beat') label('BEAT', G - 8, r.y + 7, k.ink2, '9.5px', 'right');
    else gutterLabel(r.label, r.y, r.h, k.ink2, r.id === 'other' ? undefined : ch?.name);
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
  if (!list.length) label('Hold · click to add a rhythm', G + 6, r.y + r.h / 2, k.ink2, '9.5px');
  for (const m of list) {
    const a = X(m.at), z = X((m as any).until);
    if (z < G || a > L.W) continue;
    const on = S.sel?.kind === 'moment' && S.sel.id === m.id;
    const xa = Math.max(G, a);
    g.fillStyle = on ? k.accent : k.ink2; g.globalAlpha = on ? 0.3 : 0.14; g.fillRect(xa, r.y + 2, z - xa, r.h - 4); g.globalAlpha = 1;
    if (on) { g.strokeStyle = k.accent; g.strokeRect(xa + 0.5, r.y + 2.5, z - xa - 1, r.h - 5); }
    g.save(); g.beginPath(); g.rect(xa, r.y, Math.max(0, z - xa), r.h); g.clip();
    label(regionLabel(m) + ((m as any).beatGen ? '' : ''), xa + 4, r.y + r.h / 2, on ? k.accent : k.ink, '9.5px');
    g.restore();
    HITS.push({ x: xa, y: r.y, w: z - xa, h: r.h, kind: 'region', data: { id: m.id } });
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
  for (const m of rows?.sound ?? []) {
    const x = X(m.at), on = S.sel?.kind === 'moment' && S.sel.id === m.id;
    g.fillStyle = on ? k.accent : k.ink2;
    g.beginPath(); g.moveTo(x, r.y + 2); g.lineTo(x + 4, r.y + 6); g.lineTo(x, r.y + 10); g.lineTo(x - 4, r.y + 6); g.fill();
    label((m as any).preset, x + 6, r.y + 7, on ? k.accent : k.ink2, '9px');
    HITS.push({ x: x - 6, y: r.y, w: 60, h: 12, kind: 'sound', data: { id: m.id } });
  }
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
    label(pid ? (z - a > 50 ? `${pid} · ${d.patterns[pid]?.name ?? ''}` : pid) : '–', a + 5, r.y + 8, pid ? k.ink : k.ink2, '9px');
    HITS.push({ x: a, y: r.y, w: z - a, h: 14, kind: 'beatBar', data: { part: ch.part, bar: i } });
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
  ch.voices.forEach((vi, j) => label(S.piece.voices[vi].name ?? 'drum', G - 8, r.y + 19 + j * 9, k.ink2, '8.5px', 'right'));
}
function drawOtherRow(k: ReturnType<typeof tokens>, r: { y: number; h: number }) {
  for (const m of S.model.other) {
    const x = X(m.at), on = S.sel?.kind === 'moment' && S.sel.id === m.id;
    if (x < G - 40 || x > L.W) continue;
    g.fillStyle = on ? k.accent : k.ink2; g.fillRect(x, r.y + 2, 1.5, r.h - 4);
    label(m.type, x + 3, r.y + r.h / 2, on ? k.accent : k.ink2, '9px');
    HITS.push({ x: x - 3, y: r.y, w: 44, h: r.h, kind: 'other', data: { id: m.id } });
  }
}

// ----------------------------------------------------------------------------- overlays
function drawOverlays(k: ReturnType<typeof tokens>) {
  g.save(); g.beginPath(); g.rect(G, L.scoreY, L.W - G, L.scoreH); g.clip();
  const s = S.sel;
  // the selected note's stretch: a band under it and a ring at the pointer's time
  if (s?.kind === 'note') {
    const [a, b] = stretchOf(s.voice, s.id, s.t);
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
