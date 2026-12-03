// The timeline strip: one component on all three screens. Music draws its rows inside the board
// (ruler, then sections); Poster and Video draw the same rows in their own strip canvas, with what
// the poster covers (its rows) or the video's camera keys and opening / ending cards.
// Sections are labelled moments (as the app's rows by sections, row labels and video chapters
// read them); a name where no moment starts adds a `shift` by 0 (the compiler: "no effect").
import { S, axisEnd, changeStart, change, newId, hasTempo, barSec, beatSec, pad2, num, songEnd, keyName, type Sel } from './state';
import { fitLabel, fitRight, drawHeld, wordForms, groupForms, beginLabels } from './ui';
import { P, sectionNow, clockNow, cameraKeys, posterLayoutNow, setCamera, videoFrame, rangeChanged, setSection } from './present';
import type { Moment } from '../../../src/core/types';

export type K = { paper: string; ink: string; ink2: string; rule: string; accent: string; panel: string };
export interface Axis { X: (t: number) => number; T: (x: number) => number; x0: number; x1: number }
export interface SHit { x: number; y: number; w: number; h: number; kind: string; data?: any; cursor?: string; tip?: string; hk?: string }

function gutter(g: CanvasRenderingContext2D, text: string, x0: number, y: number, h: number, color: string) {
  fitRight(g, 'gutter', [text.toUpperCase()], 2, x0 - 8, y + h / 2, color);
}

// ------------------------------------------------------------------ sections
/** `at`: the labelled moments' time; `a`: where their change really begins (a landing glide: earlier). */
export interface Section { at: number; a: number; ids: string[]; text: string; labels: string[]; marker: boolean }
/** Labelled moments, one section per time (several labels at one time read "A · B"). */
export function sections(): Section[] {
  const out: Section[] = [];
  const ms = S.piece.moments.filter((m) => typeof m.label === 'string' && m.label.trim()).sort((a, b) => a.at - b.at);
  for (const m of ms) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.at - m.at) < 1e-3) { last.ids.push(m.id); if (!last.labels.includes(m.label!)) { last.labels.push(m.label!); last.text = last.labels.join(' · '); } last.marker &&= !!(m as any).section; }
    else out.push({ at: m.at, a: m.at, ids: [m.id], text: m.label!, labels: [m.label!], marker: !!(m as any).section });
  }
  for (const x of out) x.a = changeStart(x);
  return out;
}
export const snapSection = (t: number) => (hasTempo() ? Math.max(0, Math.round(t / barSec()) * barSec()) : Math.max(0, Math.round(t * 10) / 10));
/** Names the section at t: the labelled moment there, else a moment starting there, else a marker the engine ignores. */
export function nameSection(t: number, name: string, id?: string) {
  name = name.trim();
  change(name ? 'Name section' : 'Remove section', (p) => {
    const at = (m: Moment) => Math.abs(m.at - t) < 1e-3;
    const own = id ? p.moments.find((m) => m.id === id) : p.moments.find((m) => at(m) && m.label?.trim());
    if (own) {
      if (name) own.label = name;
      else if ((own as any).section) p.moments.splice(p.moments.indexOf(own), 1);
      else delete own.label;
      return;
    }
    if (!name) return;
    const host = p.moments.find((m) => at(m) && !(m as any).followsTune && !(m as any).beatGen);
    if (host) { host.label = name; return; }
    p.moments.push({ id: newId(p), type: 'shift', at: t, by: 0, label: name, section: true } as any);
  });
  P.sec = name ? t : null;
}
export function removeSection(t: number) {
  change('Remove section', (p) => {
    for (const m of p.moments.filter((x) => Math.abs(x.at - t) < 1e-3 && x.label)) {
      if ((m as any).section) p.moments.splice(p.moments.indexOf(m), 1); else delete m.label;
    }
  });
  P.sec = null;
}

// ------------------------------------------------------------------ the ruler band: bar numbers, key changes, sections
/** The ruler band: a line of bar numbers (key changes as markers on it), then the sections held as blocks. */
export const BAND = { tickH: 13, secH: 15, h: 28 };
/** Hover: the key of the block under the pointer (any canvas), for its highlight. */
export const HOV = { key: null as string | null };
/** bar:beat (beats rounded, so 14:4.999 reads 15) or seconds. */
export const barBeat = (t: number) => {
  const b = Math.round((t / beatSec()) * 100) / 100, n = barSec() / beatSec(), bar = Math.floor(b / n + 1e-9);
  return { bar: bar + 1, beat: Math.round((b - bar * n + 1) * 100) / 100 };
};
const tLabel = (t: number) => {
  if (!hasTempo()) return `${num(t, 1)} s`;
  const { bar, beat } = barBeat(t);
  return `bar ${bar}${beat !== 1 ? ':' + num(beat) : ''}`;
};
export function drawRulerBand(g: CanvasRenderingContext2D, k: K, ax: Axis, y: number, hits: SHit[]) {
  drawRuler(g, k, ax, y, BAND.tickH, hits);
  drawSections(g, k, ax, y + BAND.tickH, BAND.secH, hits);
}
export function drawRuler(g: CanvasRenderingContext2D, k: K, ax: Axis, y: number, h: number, hits: SHit[]) {
  g.fillStyle = k.panel; g.fillRect(ax.x0, y, ax.x1 - ax.x0, h);
  fitRight(g, 'gutter', [hasTempo() ? 'BAR' : 'TIME'], 2, ax.x0 - 8, y + h / 2, k.ink2);
  const end = axisEnd();
  const ticks: [number, string][] = [];
  const pps = (ax.X(10) - ax.X(0)) / 10;
  if (hasTempo()) {
    const bs = barSec(), every = Math.max(1, Math.ceil(28 / (bs * pps)));
    for (let i = 0; i * bs <= end; i += every) ticks.push([ax.X(i * bs), pad2(i + 1)]);
  } else {
    const step = [0.5, 1, 2, 5, 10, 15, 30, 60].find((s) => s * pps >= 40) ?? 60;
    for (let t = 0; t <= end; t += step) ticks.push([ax.X(t), `${Math.floor(t / 60)}:${pad2(Math.floor(t % 60))}`]);
  }
  ticks.forEach(([x, text], i) => {
    if (x < ax.x0 - 1 || x > ax.x1) return;
    g.fillStyle = k.ink2; g.globalAlpha = 0.5; g.fillRect(Math.round(x), y + 3, 1, h - 3); g.globalAlpha = 1;
    fitLabel(g, 'ruler', [text], x, Math.min(ax.x1, ticks[i + 1]?.[0] ?? ax.x1), y + h / 2, k.ink2, '9.5px', 2);
  });
  // the shared range: the Music span selection (live) or the last range
  const span = S.sel?.kind === 'span' ? S.sel : P.range;
  if (span) {
    const a = ax.X(span.a ?? (span as any).start), b = ax.X(span.b ?? (span as any).end);
    g.fillStyle = k.accent; g.globalAlpha = S.sel?.kind === 'span' ? 0.28 : 0.16; g.fillRect(a, y, b - a, h); g.globalAlpha = 1;
    g.fillRect(a, y + h - 2, b - a, 2);
  }
  hits.push({ x: ax.x0, y, w: ax.x1 - ax.x0, h, kind: 'ruler', cursor: 'col-resize' });
  // key changes: markers on the ruler (the key at the playhead is in the top bar)
  const ks = S.compiled.keys;
  for (let i = 1; i < ks.length; i++) {
    const x = ax.X(ks[i].t);
    if (x < ax.x0 || x > ax.x1) continue;
    const km = S.model.keys.find((m) => Math.abs(m.at - ks[i].t) < 1e-6);
    const hk = 'key:' + (km?.id ?? i), on = S.sel?.kind === 'moment' && !!km && S.sel.id === km.id;
    g.fillStyle = on ? k.accent : HOV.key === hk ? k.ink : k.ink2;
    g.beginPath(); g.moveTo(x - 4, y + h - 5); g.lineTo(x + 4, y + h - 5); g.lineTo(x, y + h); g.closePath(); g.fill();
    hits.push({ x: x - 5, y: y + h - 7, w: 10, h: 7, kind: 'key', data: km ? km.id : null, cursor: 'pointer', tip: `Key ${keyName(ks[i].key)} · ${tLabel(ks[i].t)}`, hk });
  }
}
export function drawSections(g: CanvasRenderingContext2D, k: K, ax: Axis, y: number, h: number, hits: SHit[]) {
  g.fillStyle = k.paper; g.fillRect(ax.x0, y, ax.x1 - ax.x0, h);
  fitRight(g, 'gutter', ['SECTIONS', 'SECT'], 2, ax.x0 - 8, y + h / 2, k.ink2);
  const ss = sections();
  hits.push({ x: ax.x0, y, w: ax.x1 - ax.x0, h, kind: 'sections', cursor: 'copy' });
  if (!ss.length) fitLabel(g, 'sections', ['double-click to name a section', 'double-click to name'], ax.x0, ax.x1, y + h / 2, k.ink2, '9.5px');
  const endX = ax.X(Math.max(songEnd(), ss.length ? ss[ss.length - 1].at + 0.5 : 0));
  // sections that start (almost) together show as one block with a count
  const gs: Section[] = [];
  for (const s of ss) {
    const last = gs[gs.length - 1];
    if (last && ax.X(s.a) - ax.X(last.a) < 4) { last.ids = [...last.ids, ...s.ids]; last.labels = [...last.labels, ...s.labels.filter((l) => !last.labels.includes(l))]; last.marker &&= s.marker; }
    else gs.push({ ...s, ids: [...s.ids], labels: [...s.labels] });
  }
  gs.forEach((s, i, ss) => {
    // held, as the strips' blocks, from where its change begins to where the next one's begins
    const a = ax.X(s.a), z = i + 1 < ss.length ? Math.max(a, ax.X(ss[i + 1].a)) : Math.max(endX, a + 6);
    if (z < ax.x0 || a > ax.x1) return;
    const on = P.sec !== null && Math.abs(P.sec - s.at) < 1e-3, hk = 'sec:' + s.at;
    drawHeld(g, k, ax.x0, ax.x1, y + 1, h - 2, { a, z, tick: s.a < s.at - 1e-6 ? ax.X(s.at) : null, on, hover: HOV.key === hk, key: hk, color: k.ink, alpha: 0.07 });
    const xa = Math.max(ax.x0, a), xz = Math.min(ax.x1, z);
    const lab = fitLabel(g, 'sections', groupForms(wordForms(s.labels[0]), s.labels.join(' · '), s.labels.length), xa, xz, y + h / 2, on ? k.accent : s.marker ? k.ink2 : k.ink, '500 10px');
    const lw = lab ? g.measureText(lab).width + 8 : 8;
    hits.push({ x: xa, y, w: xz - xa, h, kind: 'section', data: { ...s, labelEnd: xa + lw }, cursor: 'pointer', tip: `${s.labels.join(' · ')} · ${tLabel(s.at)}`, hk });
  });
}
/** Poster: its rows, held from their start to their end. */
function drawPosterRows(g: CanvasRenderingContext2D, k: K, ax: Axis, y: number, h: number, hits: SHit[], psel: any) {
  g.fillStyle = k.paper; g.fillRect(ax.x0, y, ax.x1 - ax.x0, h);
  gutter(g, 'Poster', ax.x0, y, h, k.ink2);
  const L = posterLayoutNow();
  L.rows.forEach((r, i) => {
    const a = ax.X(r.start), z = ax.X(r.end) + 1, on = psel?.kind === 'row' && psel.row === i, hk = 'prow:' + i;
    drawHeld(g, k, ax.x0, ax.x1, y + 1, h - 2, { a, z, on, hover: HOV.key === hk, alpha: 0.1 });
    const full = `ROW ${i + 1}${r.name ? ' · ' + r.name : ''}`;
    fitLabel(g, 'poster', [full, ...(r.name ? wordForms(r.name).map((n) => `${i + 1} · ${n}`) : []), `ROW ${i + 1}`, `${i + 1}`], Math.max(ax.x0, a), Math.min(ax.x1, z), y + h / 2, on ? k.accent : k.ink, '9.5px');
    hits.push({ x: a, y, w: z - a, h, kind: 'posterRow', data: i, tip: full, hk });
  });
}
/** Video: the section with its opening and ending cards, and the camera keys. */
function drawVideoRows(g: CanvasRenderingContext2D, k: K, ax: Axis, y: number, h: number, hits: SHit[]) {
  const c = clockNow(), sp = c.span;
  g.fillStyle = k.paper; g.fillRect(ax.x0, y, ax.x1 - ax.x0, h);
  gutter(g, 'Video', ax.x0, y, h, k.ink2);
  const a = ax.X(sp.start), z = ax.X(sp.end);
  drawHeld(g, k, ax.x0, ax.x1, y + 1, h - 2, { a, z: z + 1, color: k.accent, alpha: 0.1 });
  g.strokeStyle = k.accent; g.strokeRect(a + 0.5, y + 1.5, z - a - 1, h - 3);
  const f = S.piece.video ?? {};
  const open = [f.fadeIn ? `fade ${num(f.fadeIn)}s` : '', f.leadIn ? `lead ${num(f.leadIn)}s` : '', f.titleCard ? 'title' : ''].filter(Boolean).join(' · ') || 'none';
  const end = [f.fadeOut ? `fade ${num(f.fadeOut)}s` : '', f.endCard ? `card ${f.endCard}s` : ''].filter(Boolean).join(' · ') || 'none';
  const card = (x: number, w: number, text: string, kind: 'open' | 'end') => {
    const on = P.card === kind, hk = 'card:' + kind, name = kind === 'open' ? 'OPEN' : 'END';
    g.fillStyle = on ? k.accent : k.panel; g.fillRect(x, y + 2, w, h - 4);
    g.strokeStyle = on ? k.accent : HOV.key === hk ? k.ink : k.ink2; g.strokeRect(x + 0.5, y + 2.5, w - 1, h - 5);
    fitLabel(g, 'video', [`${name} · ${text}`, name], x, x + w, y + h / 2, on ? k.paper : k.ink, '9px');
    hits.push({ x, y, w, h, kind: 'card', data: kind, cursor: 'pointer', tip: `${kind === 'open' ? 'Opening' : 'Ending'}: ${text}`, hk });
  };
  const cw = Math.min(118, Math.max(40, (z - a) / 3));
  card(a + 3, cw, open, 'open');
  card(z - cw - 3, cw, end, 'end');
  hits.push({ x: a - 4, y, w: 8, h, kind: 'secEdge', data: 'start', cursor: 'ew-resize' });
  hits.push({ x: z - 4, y, w: 8, h, kind: 'secEdge', data: 'end', cursor: 'ew-resize' });
  // camera keys
  const y2 = y + h + 2, h2 = h;
  g.fillStyle = k.paper; g.fillRect(ax.x0, y2, ax.x1 - ax.x0, h2);
  const mode = S.piece.camera?.mode ?? 'auto';
  gutter(g, 'Camera', ax.x0, y2, h2, k.ink2);
  hits.push({ x: ax.x0, y: y2, w: ax.x1 - ax.x0, h: h2, kind: 'keysRow' });
  const keys = cameraKeys();
  const where = videoFrame() === 'poster' ? 'over the poster' : 'one row';
  if (mode !== 'keys') fitLabel(g, 'camera', [`${mode.toUpperCase()} · ${where}${keys.length ? ` · ${keys.length} keys kept` : ''}`, `${mode.toUpperCase()} · ${where}`, mode.toUpperCase()], ax.x0, ax.x1, y2 + h2 / 2, k.ink2, '9.5px');
  keys.forEach((kk, i) => {
    const x = ax.X(kk.at), on = P.key === i && mode === 'keys', cy = y2 + h2 / 2;
    g.fillStyle = mode === 'keys' ? (on ? k.accent : k.ink) : k.ink2;
    g.beginPath(); g.moveTo(x, cy - 5); g.lineTo(x + 5, cy); g.lineTo(x, cy + 5); g.lineTo(x - 5, cy); g.closePath(); g.fill();
    if (on) { g.strokeStyle = k.accent; g.strokeRect(x - 7.5, cy - 7.5, 15, 15); }
    if (mode === 'keys') hits.push({ x: x - 7, y: y2, w: 14, h: h2, kind: 'key', data: i, cursor: 'ew-resize', tip: `Camera key ${i + 1} · ${num(kk.at, 1)} s` });
  });
}

/** A strip canvas for Poster or Video: the ruler band, then the screen's own rows. */
export const STRIP_G = 76;
export function drawStrip(canvas: HTMLCanvasElement, which: 'poster' | 'video', k: K, G: number, psel: any): { hits: SHit[]; ax: Axis } {
  const wrap = canvas.parentElement!, W = wrap.clientWidth, H = wrap.clientHeight, dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); canvas.style.width = W + 'px'; canvas.style.height = H + 'px'; }
  const g = canvas.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = k.panel; g.fillRect(0, 0, W, H);
  beginLabels(canvas.id);
  const D = Math.max(1e-6, axisEnd()), pps = (W - G - 8) / D;
  const ax: Axis = { X: (t) => G + t * pps, T: (x) => (x - G) / pps, x0: G, x1: W - 8 };
  const hits: SHit[] = [];
  drawRulerBand(g, k, ax, 0, hits);
  const y = BAND.h + 2;
  if (which === 'poster') drawPosterRows(g, k, ax, y, 18, hits, psel); else drawVideoRows(g, k, ax, y, 16, hits);
  // what the poster or video covers: the rest dimmed
  const sec = sectionNow();
  if (sec) { g.fillStyle = k.panel; g.globalAlpha = 0.55; g.fillRect(ax.x0, BAND.tickH, ax.X(sec.start) - ax.x0, H - BAND.tickH); g.fillRect(ax.X(sec.end), BAND.tickH, ax.x1 - ax.X(sec.end), H - BAND.tickH); g.globalAlpha = 1; }
  // song end and playhead
  g.fillStyle = k.accent; g.fillRect(ax.X(songEnd()) - 1, 0, 2, BAND.tickH);
  const x = ax.X(S.t);
  g.fillRect(Math.round(x), 0, 1, H);
  g.beginPath(); g.moveTo(x - 4, 0); g.lineTo(x + 5, 0); g.lineTo(x + 0.5, 6); g.fill();
  return { hits, ax };
}
export const stripHeight = (which: 'poster' | 'video') => (which === 'poster' ? BAND.h + 2 + 18 + 2 : BAND.h + 2 + 16 + 2 + 16 + 2);

// ------------------------------------------------------------------ input shared by the strips
/** Double-click on the sections row: name a section there (or rename the one clicked). */
export function stripDbl(h: SHit, x: number, ax: Axis, alt: boolean, ask: (t: number, s?: Section) => void): boolean {
  if (h.kind === 'section') {
    const sd = h.data as Section & { labelEnd: number }, t = alt ? ax.T(x) : snapSection(ax.T(x));
    if (x <= sd.labelEnd || Math.abs(t - sd.at) < 1e-3) ask(sd.at, sd); else ask(t);
    return true;
  }
  if (h.kind === 'sections') { ask(alt ? ax.T(x) : snapSection(ax.T(x))); return true; }
  return false;
}
/** Pointer on a strip (or the board's ruler / sections rows). Returns true when handled. */
export function stripDown(h: SHit, e: PointerEvent, ax: Axis, cap: (move: (x: number) => void, up: (x: number, moved: boolean) => void) => void, redraw: () => void, ask: (t: number, s?: Section) => void, seek: (t: number) => void): boolean {
  const x0 = e.clientX;
  const snap = (t: number) => (e.altKey ? t : snapSection(t));
  switch (h.kind) {
    case 'ruler': {
      const a = snap(ax.T(e.offsetX));
      let span: Sel = null;
      cap((x) => { const b = snap(ax.T(x)); if (Math.abs(x - ax.X(a)) > 4) { span = { kind: 'span', a: Math.min(a, b), b: Math.max(a, b) }; S.sel = span; redraw(); } }, (x, moved) => {
        if (!moved || !span) { seek(Math.min(Math.max(0, ax.T(x)), S.compiled.duration)); return; }
        rangeChanged({ start: (span as any).a, end: (span as any).b });
      });
      return true;
    }
    case 'sections': P.sec = null; seek(Math.min(Math.max(0, ax.T(e.offsetX)), S.compiled.duration)); return true;
    case 'section': {
      const s = h.data as Section;
      P.sec = s.at;
      // drag moves a marker section; a label on a musical moment stays where its moment is
      if (s.marker) {
        const ms = s.ids.map((id) => S.piece.moments.find((m) => m.id === id)!);
        const o = ms.map((m) => m.at);
        cap((x) => { ms.forEach((m) => (m.at = snap(ax.T(x)))); P.sec = ms[0].at; redraw(); }, (_x, moved) => {
          if (!moved) { seek(s.at); return; }
          const v = ms[0].at; ms.forEach((m, i) => (m.at = o[i]));
          change('Move section', () => ms.forEach((m) => (m.at = v)));
          P.sec = v;
        });
      } else seek(s.at);
      redraw();
      return true;
    }
    case 'card': P.card = h.data; P.key = -1; redraw(); return true;
    case 'key': {
      P.key = h.data; P.card = null;
      const i = h.data as number;
      const f = videoFrame() === 'poster' ? 'posterKeys' : 'keys';
      const list = (S.piece.camera as any)[f] as { at: number }[], o = list[i].at;
      cap((x) => { list[i].at = Math.max(0, snap(ax.T(x))); redraw(); }, (_x, moved) => {
        if (!moved) { seek(o); return; }
        const v = list[i].at; list[i].at = o;
        setCamera('Move key', (c: any) => { c[f][i].at = v; const k = c[f][i]; c[f].sort((a: any, b: any) => a.at - b.at); P.key = c[f].indexOf(k); });
      });
      return true;
    }
    case 'secEdge': {
      const which = h.data as 'start' | 'end';
      cap(() => redraw(), (x, moved) => {
        if (!moved) return;
        const cur = clockNow().span, t = snap(ax.T(x));
        const span = which === 'start' ? { start: Math.min(t, cur.end - 2), end: cur.end } : { start: cur.start, end: Math.max(t, cur.start + 2) };
        setSection('custom', span);
      });
      return true;
    }
    case 'posterRow': return false;
    case 'keysRow': P.key = -1; seek(Math.min(Math.max(0, ax.T(e.offsetX)), S.compiled.duration)); return true;
  }
  void x0; void beatSec;
  return false;
}
