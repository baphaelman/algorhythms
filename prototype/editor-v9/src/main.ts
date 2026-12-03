// Editor v8: v7's interactions on the app's real engine. Boot, the top bar, the channel column,
// pointer and keyboard input, the agent hooks.
import { compile } from '../../../src/core/compiler/compile';
import { parsePiece, jsonEqual } from '../../../src/core/schema';
import { pitchAt } from '../../../src/core/query';
import { opacityAt } from '../../../src/render/level';
import { S, axisEnd, $, esc, num, pad2, clamp, change, undoRedo, recompile, momentById, singlePart, keyAtT, keyName, pName, hasTempo, beatSec, barSec, songEnd, noteOwner, heldOf, CHORD_ROW } from './state';
import type { Sel } from './state';
import { initBoard, render, hitAt, hitLine, X, T, Yp, Py, L, G, overlay, focusPart, levelY, LEVEL_MAX, timeLabel, blockLabel, LIT } from './board';
import { DRAWN, HELD, setHints, notice, showTip, hideTip, fitText } from './ui';
import { HOV, BAND } from './strip';
import { renderPanel, onAct, select, spanAct, editTuneNote } from './panel';
import * as M from './music';
import { LIBRARY, RAW, importV7 } from './songs';
import { play, stopNow, hear, audioState } from './sound';
import { P, rangeChanged } from './present';
import { initScreens, renderPoster, renderPosterPanels, renderVideo, renderVideoPanels, askName, screenHooks, SP } from './screens';
import { stripDown, stripDbl, sections, removeSection } from './strip';
import type { Screen } from './present';

// ===================================================================== loading
let lastLoaded: { raw: unknown; id: string } | null = null;
export function loadPiece(p: any, id = 'file') {
  stopNow();
  S.piece = p;
  S.undo = []; S.redo = []; S.sel = null; S.focusPart = null; S.t = 0;
  S.cam = { start: 0, window: 30, fit: true };
  S.drawPart = null; S.tool = 'select';
  overlay.ghost = null; overlay.stroke = null;
  // v9: the shared range, Section kind, poster/video selections start fresh for each piece
  P.range = p.loop ? { start: p.loop.start, end: p.loop.end } : null;
  P.secKind = p.poster?.section || p.video?.section ? 'custom' : 'whole';
  P.key = -1; P.card = null; P.sec = null;
  SP.psel = null; SP.zoom = 1; SP.cx = NaN; SP.saved = JSON.stringify(p.poster ?? null);
  recompile();
  lastLoaded = { raw: JSON.parse(JSON.stringify(p)), id };
  renderAll();
}
function openSong(i: number) {
  S.songIx = i;
  loadPiece(LIBRARY[i].make(), LIBRARY[i].id);
  toast(`Opened “${LIBRARY[i].title}”`);
}
function importText(text: string): true | string {
  let json: any;
  try { json = JSON.parse(text); } catch (e) { return 'Not JSON: ' + e; }
  if (json.format === 'algorhythms-line-editor') { loadPiece(importV7(json), 'v7'); return true; }
  const r = parsePiece(json);
  if (!r.ok) return r.errors.join('; ');
  loadPiece(json, 'file'); // the file as written: parsePiece only validates
  return true;
}
const exportText = () => JSON.stringify(S.piece, null, 1);

// ===================================================================== rendering
function renderAll() {
  renderTop(); renderScreen();
}
/** The current screen (Music, Poster or Video); the others stay hidden and are drawn when shown. */
function renderScreen() {
  for (const x of ['music', 'poster', 'video']) $('w-' + x).hidden = P.screen !== x;
  if (P.screen === 'music') { render(); renderParts(); renderPanel(); renderHints(); }
  else if (P.screen === 'poster') { renderPosterPanels(); renderPoster(); }
  else { renderVideoPanels(); renderVideo(); }
}
/** One frame of the current screen (playing). */
function renderFrame() { if (P.screen === 'music') render(); else if (P.screen === 'poster') renderPoster(); else renderVideo(); }
function setScreen(x: Screen) { P.screen = x; document.querySelector('.secname')?.remove(); renderAll(); }
function seek(t: number) { S.t = t; if (S.playing) { stopNow(); togglePlay(); } renderAll(); }
S.hooks = [renderAll];
function fmtTime(s: number) { const m = Math.floor(s / 60); return `${pad2(m)}:${(s - m * 60).toFixed(1).padStart(4, '0')}`; }
function renderClock() {
  $('clock-time').textContent = `${fmtTime(S.t)} / ${fmtTime(songEnd())}`;
  ($('clock-meter') as HTMLElement).style.width = `${clamp((S.t / songEnd()) * 100, 0, 100)}%`;
  // the bar and the key at the playhead (key changes are markers on the ruler)
  const kn = keyName(keyAtT(S.t));
  if (hasTempo()) { const bar = Math.floor(S.t / barSec() + 1e-6); $('clock-bar').textContent = `${pad2(bar + 1)}:${Math.floor((S.t - bar * barSec()) / beatSec() + 1e-6) + 1} · ${kn}`; }
  else $('clock-bar').textContent = kn;
}
function renderTop() {
  $('play').textContent = S.playing ? 'Pause' : 'Play';
  ($('undo') as HTMLButtonElement).disabled = !S.undo.length;
  $('undo').title = S.undo.length ? `Undo: ${S.undo[S.undo.length - 1].label} (⌘Z)` : 'Nothing to undo';
  ($('redo') as HTMLButtonElement).disabled = !S.redo.length;
  $('t-select').setAttribute('aria-pressed', String(S.tool === 'select'));
  $('t-draw').setAttribute('aria-pressed', String(S.tool === 'draw'));
  ($('draw-opts') as HTMLElement).hidden = S.tool !== 'draw';
  const chs = S.model.channels.filter((c) => !c.drum);
  if (S.drawPart === null || !chs.some((c) => c.part === S.drawPart)) S.drawPart = chs.find((c) => S.piece.voices[c.voices[0]] && (S.piece.voices[c.voices[0]] as any).melody)?.part ?? chs[0]?.part ?? null;
  $('draw-part').innerHTML = chs.map((c) => `<option value="${esc(c.part)}"${c.part === S.drawPart ? ' selected' : ''}>on ${esc(c.name)}</option>`).join('');
  const lens: [number, string][] = [[0.25, '¼'], [0.5, '½'], [1, '1'], [2, '2'], [4, '4']];
  $('lens').innerHTML = lens.map(([v, l], i) => `<button data-len="${v}" aria-pressed="${S.drawLen === v}" title="key ${i + 1}">${l}</button>`).join('');
  $('lens-unit').textContent = hasTempo() ? 'beat' : '× ½ s';
  $('hear').setAttribute('aria-pressed', String(S.hear));
  $('loop').setAttribute('aria-pressed', String(S.loop));
  for (const b of document.querySelectorAll<HTMLElement>('#scr button')) b.setAttribute('aria-pressed', String(b.dataset.screen === P.screen));
  for (const el of document.querySelectorAll<HTMLElement>('.music-only')) el.hidden = P.screen !== 'music';
  $('song-pick').innerHTML = LIBRARY.map((x, i) => `<option value="${i}"${i === S.songIx ? ' selected' : ''}>${esc(x.title)}</option>`).join('');
  renderClock();
}
let addOpen = false;
/** The channels, in the board's gutter beside the score: name, lines, mute, solo; + Channel at the foot. */
function renderParts() {
  const fp = focusPart();
  let h = '';
  for (const c of S.model.channels) {
    const vs = c.voices.map((i) => S.piece.voices[i]);
    const on = (S.sel?.kind === 'channel' && S.sel.part === c.part) || c.part === fp;
    const mute = vs.every((v) => v.mute), solo = vs.some((v) => v.solo);
    const ds = `data-part="${esc(c.part)}"`;
    h += `<div class="trk${on ? ' on' : ''}" style="--c:${esc(c.color)}"><button class="cname-b" data-act="sel.channel" ${ds} title="${esc(c.name)} · ${c.voices.length} line${c.voices.length === 1 ? '' : 's'}${c.drum ? ' · drums' : ''}"><b>${esc(c.name)}</b><small>${c.voices.length}</small></button><button class="ico" data-pact="mute" ${ds} aria-pressed="${mute}" title="Mute ${esc(c.name)}">M</button><button class="ico solo" data-pact="solo" ${ds} aria-pressed="${solo}" title="Solo ${esc(c.name)}">S</button></div>`;
  }
  h += `<button class="addpart" data-pact="add" aria-expanded="${addOpen}">+ Channel</button>`;
  if (addOpen) h += `<div class="addmenu">${Object.entries(M.CHANNEL_KINDS).map(([k, d]) => `<button data-pact="addkind" data-v="${k}">${d.name}<small>${d.melody ? 'melodies' : d.lines > 1 ? 'chords, ' + d.lines + ' lines' : 'one line'} · ${d.timbre}</small></button>`).join('')}${hasTempo() ? '<button data-pact="addkind" data-v="drums">Drums<small>kick, snare, hats · BEAT row</small></button>' : ''}</div>`;
  $('parts').innerHTML = h;
  for (const b of $('parts').querySelectorAll<HTMLElement>('.trk b')) fitText(b);
}
function renderHints() {
  const k = (s: string) => s.split(' ').map((x) => `<kbd>${x}</kbd>`).join('');
  const s = S.sel;
  let lead: string, items: string[];
  if (S.tool === 'draw') { lead = '<b>DRAW</b>'; items = ['drag to write notes', `${k('⇧')}any note`, `${k('⌥')}erase`, `${k('1–5')}length`, `${k('Esc')}done`]; }
  else if (s?.kind === 'note') { lead = '<b>NOTE</b>'; items = [`${k('⌫')}${momentById(s.id)?.type === 'chord' ? 'one line fewer' : 'remove'}`, `${k('↑ ↓')}step`, `${k('Esc')}its moment`]; }
  else if (s?.kind === 'moment') {
    const m = momentById(s.id);
    if (m && CHORD_ROW.has(m.type)) { lead = '<b>CHORD</b>'; items = ['pick one in the panel', `${k('← →')}next chord`, 'drag its left edge to move it', `${k('⌫')}remove`, `${k('Esc')}back`]; }
    else if (m?.type === 'tune') { lead = '<b>MELODY</b>'; items = ['drag the first handle to move it', 'drag handles up or down', `${k('← →')}notes`, `${k('↑ ↓')}step`, `${k('⌫')}remove`]; }
    else { lead = `<b>${esc((m?.type ?? '').toUpperCase())}</b>`; items = ['settings in the panel', `${k('⌫')}remove`, `${k('Esc')}back`]; }
  } else if (s?.kind === 'span') { lead = '<b>SPAN</b>'; items = [`${k('⌘D')}repeat`, `${k('⌘C')}copy`, `${k('⌘V')}paste`, `${k('⌫')}delete`, `${k('Esc')}song`]; }
  else if (s?.kind === 'channel') { lead = '<b>CHANNEL</b>'; items = ['click a line to pick a note', 'its rows are under the score', `${k('Esc')}song`]; }
  else if (s?.kind === 'block') { lead = '<b>BEAT</b>'; items = ['click cells to add hits', 'drag across bars', `${k('Esc')}back`]; }
  else { lead = '<b>READY</b>'; items = ['click a line to pick a note', 'click a chord', 'drag the ruler for a span', `${k('D')}draw`, `${k('Space')}play`, `${k('\\')}panel`]; }
  setHints('hints', lead, items);
}
const toast = (msg: string) => { notice(msg); $('sr').textContent = msg; };
function togglePanel() { document.querySelector('.app')!.classList.toggle('nopanel'); for (const b of document.querySelectorAll('.paneltog')) b.setAttribute('aria-pressed', String(!document.querySelector('.app')!.classList.contains('nopanel'))); renderAll(); }

// ===================================================================== transport
function togglePlay() {
  if (S.playing) { stopNow(); renderAll(); return; }
  play(() => { followPlayhead(); renderFrame(); renderClock(); }, () => renderAll());
  renderTop();
}
function followPlayhead() {
  if (S.cam.fit) return;
  if (S.t > S.cam.start + S.cam.window * 0.9 || S.t < S.cam.start) S.cam.start = S.t - S.cam.window * 0.1;
}
function zoom(f: number, x = G + (L.W - G) / 2) {
  const anchor = T(x);
  const D = axisEnd();
  const win = clamp((S.cam.fit ? D : S.cam.window) / f, 2, D);
  S.cam = { fit: win >= D - 1e-6, window: win, start: anchor - (x - G) / ((L.W - G) / win) };
  render();
}

// ===================================================================== pointer
const board = $('board') as HTMLCanvasElement;
initBoard(board);
M.setPxPerSec(() => L.pps);
const pt = (e: PointerEvent | MouseEvent) => { const r = board.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
function capture(e: PointerEvent, move: (p: { x: number; y: number }, e: PointerEvent) => void, up: (p: { x: number; y: number }, e: PointerEvent) => void) {
  board.setPointerCapture(e.pointerId);
  const mv = (ev: PointerEvent) => move(pt(ev), ev);
  const u = (ev: PointerEvent) => { board.removeEventListener('pointermove', mv); board.removeEventListener('pointerup', u); up(pt(ev), ev); };
  board.addEventListener('pointermove', mv); board.addEventListener('pointerup', u);
}
board.addEventListener('pointerdown', (e) => {
  board.focus();
  const p = pt(e), h = hitAt(p.x, p.y);
  if (!h) return;
  const alt = e.altKey;
  if (h.kind !== 'section') P.sec = null;
  if (h.kind === 'sections' || h.kind === 'section') {
    stripDown(h as any, e, { X, T, x0: G, x1: L.W }, (move, up) => {
      let moved = false;
      capture(e, (q) => { if (Math.abs(q.x - p.x) > 3) moved = true; if (moved) move(q.x); }, (q) => { up(q.x, moved); renderAll(); });
    }, () => render(), (t, s) => askName(board, X(t), t, s), seek);
    renderAll();
    return;
  }
  switch (h.kind) {
    case 'score': return scoreDown(e, p);
    case 'ruler': {
      const a = M.snapT(T(p.x), alt);
      if (e.shiftKey && S.sel?.kind === 'span') { const s = S.sel; select({ kind: 'span', a: Math.min(s.a, a), b: Math.max(s.b, a) }); return; }
      let moved = false;
      capture(e, (q) => { const b = M.snapT(T(q.x), alt); if (Math.abs(q.x - p.x) > 4) { moved = true; S.sel = { kind: 'span', a: Math.min(a, b), b: Math.max(a, b) }; render(); } }, (q) => {
        if (!moved) { S.t = clamp(T(q.x), 0, S.compiled.duration); if (S.playing) { stopNow(); togglePlay(); } renderAll(); return; }
        const s = S.sel as any;
        if (s?.kind === 'span' && s.b - s.a < 0.05) S.sel = null;
        else if (s?.kind === 'span') rangeChanged({ start: s.a, end: s.b }); // the shared range (Poster, Video)
        renderAll();
      });
      return;
    }
    case 'end': capture(e, (q) => { overlay.span = null; (S.piece as any).end = { ...(S.piece as any).end, at: Math.max(0.5, M.snapT(T(q.x), alt)) }; render(); renderClock(); }, () => { const v = (S.piece as any).end.at; (S.piece as any).end.at = songEndBefore; change('Length', (pp: any) => (pp.end.at = v)); }); songEndBefore = songEnd(); return;
    case 'key': return select(h.data ? { kind: 'moment', id: h.data } : null);
    case 'stripHead': return select({ kind: 'channel', part: h.data.part });
    case 'block': { select({ kind: 'moment', id: h.data.id }); hear.chord(h.data.id); return; }
    case 'blockEdge': {
      // the edge is where the change begins (a landing glide: before the start): keep that lead
      const id = h.data.id, ms = M.blockMoments(id), orig = ms.map((m) => m.at);
      const blk = S.model.strips.flatMap((s) => s.blocks).find((b) => b.ids.includes(id)), lead = blk ? blk.at - blk.a : 0;
      capture(e, (q) => { const t = M.snapT(T(q.x) + lead, alt, id); ms.forEach((m) => (m.at = t)); recompile(); render(); }, () => {
        const t = ms[0].at; ms.forEach((m, i) => (m.at = orig[i]));
        change('Move chord', () => M.moveBlock(id, t), { kind: 'moment', id });
      });
      return;
    }
    case 'addChord': {
      const strip = S.model.strips.find((s) => s.id === h.data.strip)!;
      const last = strip.blocks[strip.blocks.length - 1];
      const len = hasTempo() ? barSec() : 2;
      const t = last ? Math.min(last.end, last.at + len) : 0;
      let nid = '';
      change('Add chord', (pp: any) => {
        if (t + 0.01 >= songEnd()) pp.end = { ...pp.end, at: t + len };
        nid = M.addChordBlock(strip.id, t, M.nextSymbolAfter((last?.m as any)?.notes?.symbol ?? null, t));
      });
      if (nid) select({ kind: 'moment', id: nid });
      return;
    }
    case 'region': return select({ kind: 'moment', id: h.data.id });
    case 'regionEnd': {
      const m = momentById(h.data.id) as any, o = m.until;
      capture(e, (q) => { m.until = Math.max(m.at + 0.1, M.snapT(T(q.x), alt)); recompile(); render(); }, () => { const v = m.until; m.until = o; change('Rhythm length', () => (m.until = v), { kind: 'moment', id: m.id }); });
      return;
    }
    case 'levelPt': {
      const m = momentById(h.data.id) as any, o = { at: m.at, gain: m.gain };
      const r = L.rows.find((x) => x.id === 'level')!;
      select({ kind: 'moment', id: m.id });
      capture(e, (q) => { m.gain = clamp(((r.y + r.h - 3 - q.y) / (r.h - 6)) * LEVEL_MAX, 0, LEVEL_MAX); m.at = Math.max(0, M.snapT(T(q.x), alt) - m.over); recompile(); render(); }, () => {
        const v = { at: m.at, gain: Math.round(m.gain * 100) / 100 }; Object.assign(m, o);
        change('Volume', () => Object.assign(m, v), { kind: 'moment', id: m.id });
      });
      return;
    }
    case 'sound': case 'other': return select({ kind: 'moment', id: h.data.id });
    case 'row': return rowDown(e, p, h.data);
    case 'beatBar': {
      const part = h.data.part, a = h.data.bar;
      select({ kind: 'block', strip: 'beat:' + part, a, b: a } as any);
      capture(e, (q) => { const b = Math.max(0, Math.floor(T(q.x) / barSec())); S.sel = { kind: 'block', strip: 'beat:' + part, a: Math.min(a, b), b: Math.max(a, b) } as any; render(); }, () => renderAll());
      return;
    }
    case 'drumCell': {
      const { part, bar, voice } = h.data;
      const d = (S.piece as any).drums[part];
      select({ kind: 'block', strip: 'beat:' + part, a: bar, b: bar } as any);
      const pid = d.bars[bar];
      if (!pid) return;
      const step = clamp(Math.floor(((T(p.x) - bar * barSec()) / barSec()) * 16), 0, 15);
      change('Hit', (pp: any) => { const r = (pp.drums[part].patterns[pid].rows[voice] ??= Array(16).fill(0)); r[step] = r[step] > 0 ? 0 : 0.8; });
      hear.drum(voice);
      return;
    }
    case 'tuneNote': return tuneNoteDown(e, p, h.data);
  }
});
let songEndBefore = 0;
function scoreDown(e: PointerEvent, p: { x: number; y: number }) {
  if (S.tool === 'draw') return drawDown(e, p);
  const hit = hitLine(p.x, p.y);
  if (hit && hit.id) {
    select({ kind: 'note', voice: hit.voice, id: hit.id, t: hit.t });
    hear.pitch(hit.p, S.piece.voices[hit.voice].part ?? '');
    return;
  }
  // empty score: pan when zoomed, else move the playhead
  const x0 = p.x, s0 = S.cam.start;
  let moved = false;
  capture(e, (q) => { if (!S.cam.fit && Math.abs(q.x - x0) > 4) { moved = true; S.cam.start = s0 - (q.x - x0) / L.pps; render(); } }, (q) => {
    if (moved) return;
    S.t = clamp(T(q.x), 0, S.compiled.duration);
    select(null);
  });
}
function rowDown(e: PointerEvent, p: { x: number; y: number }, d: { row: string; part: string }) {
  const t = T(p.x);
  if (d.row === 'rhythm') {
    const a = hasTempo() ? Math.floor(t / barSec()) * barSec() : M.snapT(t);
    const z = Math.min(songEnd(), a + (hasTempo() ? 2 * barSec() : 4));
    if (z - a < 0.1) return;
    let id = '';
    change('Add rhythm', (pp) => { const m = M.rhythmAt(d.part, a, z, 'pulse'); id = m.id; pp.moments.push(m); });
    if (id) select({ kind: 'moment', id });
  } else if (d.row === 'level') {
    const r = L.rows.find((x) => x.id === 'level')!;
    const gain = Math.round(clamp(((r.y + r.h - 3 - p.y) / (r.h - 6)) * LEVEL_MAX, 0, LEVEL_MAX) * 100) / 100;
    let id = '';
    change('Volume point', () => (id = M.addLevel(d.part, M.snapT(t), gain)));
    if (id) select({ kind: 'moment', id });
  } else if (d.row === 'beat') { /* bars handle themselves */ }
  else select(null);
  void e;
}
function tuneNoteDown(e: PointerEvent, p: { x: number; y: number }, d: { id: string; i: number }) {
  const m = momentById(d.id) as any;
  if (!m) return;
  select({ kind: 'moment', id: m.id, note: d.i });
  if (m.followsTune && d.i === 0) return;
  const before = JSON.stringify(m);
  const n0 = M.tuneNotes(m)[d.i];
  capture(e, (q, ev) => {
    Object.assign(m, JSON.parse(before));
    if (d.i === 0 && !m.followsTune && Math.abs(q.x - p.x) > Math.abs(q.y - p.y)) m.at = Math.max(0, M.snapT(m.at + (T(q.x) - T(p.x)), ev.altKey, m.id));
    else { const np = ev.shiftKey ? Math.round(Py(q.y)) : M.snapDrawPitch(Py(q.y), n0.t0, ev.altKey); editTuneNote(m, d.i, () => np); }
    recompile(); render();
  }, () => {
    const after = JSON.stringify(m);
    Object.assign(m, JSON.parse(before));
    for (const k of Object.keys(m)) if (!(k in JSON.parse(after))) delete m[k];
    change('Move melody note', () => Object.assign(m, JSON.parse(after)), { kind: 'moment', id: m.id, note: d.i });
    const nn = M.tuneNotes(m)[d.i];
    if (nn && !nn.rest) hear.pitch(nn.p, '');
  });
}
function drawDown(e: PointerEvent, p: { x: number; y: number }) {
  const part = S.drawPart;
  if (part === null) { toast('Add a channel first (+ Channel)'); return; }
  const samples: { t: number; p: number }[] = [{ t: T(p.x), p: Py(p.y) }];
  overlay.stroke = samples;
  capture(e, (q) => { samples.push({ t: T(q.x), p: Py(q.y) }); render(); }, (_q, ev) => {
    overlay.stroke = null;
    const step = M.drawStep();
    const t0 = Math.min(...samples.map((s) => s.t)), t1 = Math.max(...samples.map((s) => s.t));
    const c0 = Math.floor(Math.max(0, t0) / step + 1e-6), c1 = Math.max(c0 + 1, Math.ceil(t1 / step - 1e-6));
    if (ev.altKey || e.altKey) {
      change('Erase', () => {
        for (const m of S.piece.moments.filter((x: any) => x.type === 'tune' && !x.followsTune && singlePart(x.target) === part) as any[]) {
          const tl = M.timelineOf(m).filter((n) => n.t0 + n.len <= c0 * step + 1e-6 || n.t0 >= c1 * step - 1e-6);
          if (tl.length) M.setTuneTimeline(m, tl); else S.piece.moments.splice(S.piece.moments.indexOf(m), 1);
        }
      });
      return;
    }
    // each cell takes the pitch the pointer has when it leaves the cell
    const notes: { t0: number; len: number; pitch: number }[] = [];
    for (let c = c0; c < c1; c++) {
      const inCell = samples.filter((s) => s.t >= c * step && s.t < (c + 1) * step);
      const last = inCell.length ? inCell[inCell.length - 1] : samples.reduce((a, b) => (Math.abs(b.t - (c + 0.5) * step) < Math.abs(a.t - (c + 0.5) * step) ? b : a));
      const pitch = M.snapDrawPitch(last.p, c * step, e.shiftKey);
      const prev = notes[notes.length - 1];
      if (prev && prev.pitch === pitch) prev.len += step; else notes.push({ t0: c * step, len: step, pitch });
    }
    let id: string | undefined;
    change('Draw', (pp: any) => {
      id = M.layStroke(part, notes);
      const end = notes[notes.length - 1].t0 + notes[notes.length - 1].len;
      if (end > songEnd()) pp.end = { ...pp.end, at: end };
    });
    if (id) select({ kind: 'moment', id });
  });
}
board.addEventListener('dblclick', (e) => {
  const p = pt(e), h = hitAt(p.x, p.y);
  if (h) stripDbl(h as any, p.x, { X, T, x0: G, x1: L.W }, e.altKey, (t, s) => askName(board, X(t), t, s));
});
board.addEventListener('pointerleave', () => { hideTip(); if (HOV.key) { HOV.key = null; render(); } });
board.addEventListener('pointermove', (e) => {
  if (e.buttons) { hideTip(); return; }
  const p = pt(e), h = hitAt(p.x, p.y);
  // hover: the block under the pointer lights up; its full label shows in a tip
  if (h?.tip) showTip(h.tip, e.clientX, e.clientY); else hideTip();
  const hk = h?.hk ?? null;
  if (hk !== HOV.key) { HOV.key = hk; render(); }
  board.classList.toggle('drawing', S.tool === 'draw' && h?.kind === 'score');
  let cur = h?.cursor ?? '';
  if (h?.kind === 'score' && S.tool === 'select' && hitLine(p.x, p.y)) cur = 'pointer';
  board.style.cursor = S.tool === 'draw' && h?.kind === 'score' ? 'crosshair' : cur;
  if (S.tool === 'draw' && h?.kind === 'score') { overlay.ghost = { t: T(p.x), p: M.snapDrawPitch(Py(p.y), T(p.x), e.shiftKey) }; render(); }
  else if (overlay.ghost) { overlay.ghost = null; render(); }
});
board.addEventListener('wheel', (e) => {
  e.preventDefault();
  const p = pt(e);
  if (e.metaKey || e.ctrlKey) { zoom(Math.exp(-e.deltaY * 0.004), p.x); return; }
  if (S.cam.fit) return;
  S.cam.start += ((Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / L.pps);
  render();
}, { passive: false });

// ===================================================================== panel, top bar, column
const panel = $('panel');
panel.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
  if (!el || el.tagName === 'INPUT') return;
  if (el.dataset.act === 'file.copy') { void navigator.clipboard?.writeText(exportText()).then(() => toast('Song copied as JSON'), () => toast('Copy failed')); return; }
  if (el.dataset.act === 'file.load') { $('song-file').click(); return; }
  if (el.dataset.act === 'file.save') { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([exportText()], { type: 'application/json' })); a.download = (S.piece.meta.title || 'song').replace(/\W+/g, '-').toLowerCase() + '.algorhythms.json'; a.click(); return; }
  onAct(el);
});
panel.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.type === 'range' && el.dataset.act) { onAct(el, el.value); const x = document.getElementById(el.id + '-x') as HTMLInputElement | null; if (x) x.value = num(Number(el.value)); }
});
panel.addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.dataset.exact) onAct(el, el.value);
  else if (el.dataset.change) onAct(el, el.value);
});
panel.addEventListener('keydown', (e) => { const el = e.target as HTMLInputElement; if (e.key === 'Enter' && el.tagName === 'INPUT') el.blur(); });
$('parts').addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest('[data-act],[data-pact]') as HTMLElement | null;
  if (!el) return;
  if (el.dataset.act) { onAct(el); return; }
  const part = el.dataset.part ?? '';
  const vs = S.piece.voices.filter((v) => (v.part ?? '') === part);
  switch (el.dataset.pact) {
    case 'mute': { const on = !vs.every((v) => v.mute); change('Mute', () => vs.forEach((v) => (on ? (v.mute = true) : delete v.mute))); return; }
    case 'solo': { const on = !vs.some((v) => v.solo); change('Solo', () => vs.forEach((v) => (on ? (v.solo = true) : delete v.solo))); return; }
    case 'line': {
      const vi = Number(el.dataset.voice), v = S.compiled.voices[vi];
      // the line's first sounding note at or after the playhead
      let t = S.t;
      const seg = v.segments.find((s) => s.t1 > t && pitchAt(v, Math.max(s.t0, t)) !== null) ?? v.segments.find((s) => pitchAt(v, s.t0 + 1e-3) !== null);
      if (!seg) { toast('This line never sounds'); return; }
      t = Math.max(seg.t0, Math.min(t, seg.t1)) + 1e-3;
      const own = noteOwner(vi, t);
      if (own) select({ kind: 'note', voice: vi, id: own, t }); else select({ kind: 'channel', part });
      return;
    }
    case 'add': addOpen = !addOpen; renderParts(); return;
    case 'addkind': {
      addOpen = false;
      let name = '';
      change('Add channel', () => (name = el.dataset.v === 'drums' ? M.addDrums() : M.addChannel(el.dataset.v!)));
      if (name) { select({ kind: 'channel', part: name }); if (M.CHANNEL_KINDS[el.dataset.v!]?.melody) { S.drawPart = name; } }
      return;
    }
  }
});
$('play').onclick = togglePlay;
$('loop').onclick = () => { S.loop = !S.loop; renderTop(); };
$('undo').onclick = () => undoRedo(S.undo, S.redo);
$('redo').onclick = () => undoRedo(S.redo, S.undo);
$('t-select').onclick = () => { S.tool = 'select'; renderAll(); };
$('t-draw').onclick = () => { S.tool = 'draw'; renderAll(); };
$('hear').onclick = () => { S.hear = !S.hear; renderTop(); };
$('draw-part').onchange = (e) => { S.drawPart = (e.target as HTMLSelectElement).value; renderHints(); };
$('lens').onclick = (e) => { const b = (e.target as HTMLElement).closest('[data-len]') as HTMLElement | null; if (b) { S.drawLen = Number(b.dataset.len); renderTop(); } };
$('song-pick').onchange = (e) => openSong(Number((e.target as HTMLSelectElement).value));
$('song-file').onchange = async (e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) { const r = importText(await f.text()); toast(r === true ? `Loaded “${S.piece.meta.title}”` : 'Could not load: ' + r); } };
$('about-btn').onclick = () => ($('about') as HTMLDialogElement).showModal();
$('about-close').onclick = () => ($('about') as HTMLDialogElement).close();
$('z-in').onclick = () => zoom(1.6);
$('z-out').onclick = () => zoom(1 / 1.6);
$('z-fit').onclick = () => { S.cam.fit = true; render(); };
for (const b of document.querySelectorAll<HTMLElement>('.paneltog')) b.onclick = togglePanel;
// Hz on the pitch guides: off by default, remembered for the session
try { S.hz = sessionStorage.getItem('v9.hz') === '1'; } catch {}
const hzBtn = $('hz');
hzBtn.setAttribute('aria-pressed', String(S.hz));
hzBtn.onclick = () => {
  S.hz = !S.hz; hzBtn.setAttribute('aria-pressed', String(S.hz));
  try { sessionStorage.setItem('v9.hz', S.hz ? '1' : '0'); } catch {}
  render();
};
document.addEventListener('pointerdown', (e) => { if (addOpen && !(e.target as HTMLElement).closest('#parts')) { addOpen = false; renderParts(); } });
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', async (e) => { e.preventDefault(); const f = e.dataTransfer?.files?.[0]; if (f) { const r = importText(await f.text()); toast(r === true ? `Loaded “${S.piece.meta.title}”` : 'Could not load: ' + r); } });
window.addEventListener('resize', () => renderFrame());
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => renderAll());
$('scr').onclick = (e) => { const b = (e.target as HTMLElement).closest('[data-screen]') as HTMLElement | null; if (b) setScreen(b.dataset.screen as Screen); };
$('export-close').onclick = () => ($('export-dlg') as HTMLDialogElement).close();
initScreens({ renderAll, toast, seek, selectPart: (part) => select(part === null ? null : { kind: 'channel', part }) });

// ===================================================================== keyboard
document.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement).tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  const meta = e.metaKey || e.ctrlKey, s = S.sel;
  if (e.key === ' ') { e.preventDefault(); togglePlay(); return; }
  if (e.key === '\\' && !meta) { e.preventDefault(); togglePanel(); return; }
  if (meta && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) undoRedo(S.redo, S.undo); else undoRedo(S.undo, S.redo); return; }
  if (P.sec !== null && (e.key === 'Backspace' || e.key === 'Delete')) { e.preventDefault(); removeSection(P.sec); renderAll(); return; }
  if (P.screen !== 'music') {
    // Poster and Video: their own keys; the Music editor's stay on Music
    if (e.key === 'Escape') { if (SP.psel) SP.psel = null; else select(null); P.key = -1; P.card = null; P.sec = null; renderAll(); }
    if (P.screen === 'poster' && meta && (e.key === '=' || e.key === '+')) { e.preventDefault(); $('p-zin').click(); }
    if (P.screen === 'poster' && meta && e.key === '-') { e.preventDefault(); $('p-zout').click(); }
    if (P.screen === 'poster' && meta && e.key === '0') { e.preventDefault(); $('p-zfit').click(); }
    if (P.screen === 'video' && (e.key === 'Backspace' || e.key === 'Delete') && P.key >= 0) { e.preventDefault(); (document.querySelector('[data-pv="delKey"]') as HTMLElement | null)?.click(); }
    return;
  }
  if (meta && (e.key === '=' || e.key === '+')) { e.preventDefault(); zoom(1.6); return; }
  if (meta && e.key === '-') { e.preventDefault(); zoom(1 / 1.6); return; }
  if (meta && e.key === '0') { e.preventDefault(); S.cam.fit = true; render(); return; }
  if (meta && s?.kind === 'span' && ['d', 'c', 'v'].includes(e.key.toLowerCase())) { e.preventDefault(); spanAct({ d: 'span.repeat', c: 'span.copy', v: 'span.paste' }[e.key.toLowerCase()]!); if (e.key.toLowerCase() === 'c') toast('Span copied'); return; }
  if (meta) return;
  if (e.key === 'v' || e.key === 'V') { S.tool = 'select'; renderAll(); return; }
  if (e.key === 'd' || e.key === 'D') { S.tool = 'draw'; renderAll(); return; }
  if (S.tool === 'draw' && /^[1-5]$/.test(e.key)) { S.drawLen = [0.25, 0.5, 1, 2, 4][Number(e.key) - 1]; renderTop(); return; }
  if (e.key === 'Escape') {
    if (S.tool === 'draw') { S.tool = 'select'; renderAll(); return; }
    if (s?.kind === 'note') return select({ kind: 'moment', id: s.id });
    if (s?.kind === 'moment' && s.note !== undefined) return select({ kind: 'moment', id: s.id });
    if (s?.kind === 'moment' || s?.kind === 'block') { const m = s.kind === 'moment' ? momentById(s.id) : null; const part = m ? singlePart(m.target) : null; return select(part !== null ? { kind: 'channel', part } : null); }
    return select(null);
  }
  if (e.key === 'Backspace' || e.key === 'Delete') {
    e.preventDefault();
    if (s?.kind === 'span') return spanAct('span.delete');
    if (s?.kind === 'note') {
      const m = momentById(s.id) as any;
      if (m?.type === 'chord') { change('One line fewer', () => M.chordLineFewer(s.id), { kind: 'moment', id: s.id }); return; }
      if (m?.type === 'tune' && !m.followsTune) {
        const i = M.tuneNotes(m).findIndex((n) => s.t >= n.t0 - 1e-6 && s.t < n.t1);
        if (i >= 0) { const b = document.createElement('button'); b.dataset.act = 'tn.remove'; b.dataset.id = m.id; b.dataset.i = String(i); onAct(b); }
        return;
      }
      return select({ kind: 'moment', id: s.id });
    }
    if (s?.kind === 'moment') {
      const m = momentById(s.id) as any;
      if (!m) return;
      if (m.type === 'tune' && s.note !== undefined && !m.followsTune) { const b = document.createElement('button'); b.dataset.act = 'tn.remove'; b.dataset.id = m.id; b.dataset.i = String(s.note); onAct(b); return; }
      const b = document.createElement('button');
      b.dataset.act = S.model.place.get(m.id) === 'strip' ? 'chord.remove' : m.type === 'tune' ? 'tune.remove' : S.model.place.get(m.id) === 'other' ? 'noop' : 'mom.remove';
      b.dataset.id = m.id; onAct(b);
    }
    return;
  }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    const d = e.key === 'ArrowLeft' ? -1 : 1;
    if (s?.kind === 'moment') {
      const m = momentById(s.id) as any;
      if (m?.type === 'tune') { const ns = M.tuneNotes(m).filter((n) => !n.rest).map((n) => n.i); const cur = ns.indexOf(s.note ?? -1); const nx = ns[clamp(cur < 0 ? (d > 0 ? 0 : ns.length - 1) : cur + d, 0, ns.length - 1)]; select({ kind: 'moment', id: m.id, note: nx }); return; }
      const strip = S.model.strips.find((x) => x.blocks.some((b) => b.ids.includes(s.id)));
      if (strip) { const i = strip.blocks.findIndex((b) => b.ids.includes(s.id)); const b = strip.blocks[clamp(i + d, 0, strip.blocks.length - 1)]; select({ kind: 'moment', id: b.ids[0] }); hear.chord(b.ids[0]); }
    }
    return;
  }
  if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && s?.kind === 'moment' && s.note !== undefined) {
    e.preventDefault();
    const m = momentById(s.id) as any, d = e.key === 'ArrowUp' ? 1 : -1, i = s.note;
    change('Note', () => editTuneNote(m, i, (p, t) => (e.shiftKey ? p + 12 * d : e.altKey ? p + d : M.stepInKey(p, d, t))));
    const n = M.tuneNotes(m)[i]; if (n && !n.rest) hear.pitch(n.p, '');
  }
});

// ===================================================================== hooks for agents
const toT = (v: number | string): number => {
  if (typeof v === 'number') return v;
  const m = /^(\d+)(?::(\d+(?:\.\d+)?))?$/.exec(String(v).trim());
  if (m && hasTempo()) return (Number(m[1]) - 1) * barSec() + (Number(m[2] ?? 1) - 1) * beatSec();
  return parseFloat(String(v));
};
const toP = (v: number | string): number => {
  if (typeof v === 'number') return v;
  const m = /^([A-Ga-g])([#♯b♭]?)(-?\d)$/.exec(String(v).trim());
  if (!m) throw new Error('Bad pitch ' + v);
  return (Number(m[3]) + 1) * 12 + ({ c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 } as any)[m[1].toLowerCase()] + (/[#♯]/.test(m[2]) ? 1 : /[b♭]/.test(m[2]) ? -1 : 0);
};
function reveal(a: number, b = a) {
  if (S.cam.fit) return;
  if (a < L.start || b > L.start + L.window) { S.cam.start = a - L.window * 0.15; render(); }
}
const client = (x: number, y: number) => { const r = board.getBoundingClientRect(); return { x: Math.round(r.left + x), y: Math.round(r.top + y) }; };
const findChannel = (name: string) => S.model.channels.find((c) => c.part.toLowerCase() === String(name).toLowerCase() || c.name.toLowerCase() === String(name).toLowerCase());
const stripRow = (id: string) => L.strips.find((r) => r.id === id)!;
const findStrip = (name: string) => S.model.strips.find((s) => s.id.toLowerCase() === String(name).toLowerCase() || s.label.toLowerCase() === String(name).toLowerCase());
function placements() {
  const out: Record<string, string> = {};
  for (const m of S.piece.moments) out[m.id] = S.model.place.get(m.id) ?? 'NOWHERE';
  return out;
}
function describe(): string {
  const p = S.piece, out: string[] = [];
  out.push(`${p.meta.title} · ${p.key.tonic} ${typeof p.key.scale === 'string' ? p.key.scale : 'custom'} · ${hasTempo() ? p.view.gridBpm + ' bpm' : 'no tempo'} · ${num(songEnd(), 2)} s · ${p.moments.length} moments`);
  for (const s of S.model.strips) out.push(`strip ${s.label}: ` + s.blocks.map((b) => `${timeLabel(b.at)} ${(b.m as any).notes?.symbol ?? b.m.type}${(b.m as any).count ? ' ×' + (b.m as any).count : ''}`).join(' | '));
  for (const c of S.model.channels) {
    const r = S.model.rows.get(c.part)!;
    out.push(`channel ${c.name}: ${c.voices.length} lines, ${S.piece.voices[c.voices[0]].timbre}; melodies ${r.melody.length}, rhythm ${r.rhythm.map((m) => m.type + (m as any).mode ? (m as any).mode ?? '' : '').length}, volume ${r.level.length}, sound ${r.sound.length}`);
  }
  for (const m of p.moments.filter((x) => x.type === 'tune') as any[]) out.push(`melody ${m.id}${m.followsTune ? ' (copy of ' + m.followsTune + ', ' + m.shift + ')' : ''} on ${JSON.stringify(m.target)}: ` + M.tuneNotes(m).map((n) => (n.rest ? `r ${num(n.t1 - n.t0)}` : `${pName(n.p, keyAtT(n.t0))} ${num(n.t1 - n.t0)}`)).join(', '));
  if (S.model.other.length) out.push('other: ' + S.model.other.map((m) => m.type + '@' + num(m.at)).join(', '));
  out.push(`diagnostics: ${S.compiled.diagnostics.filter((d) => d.level !== 'info').length}`);
  out.push(`selection: ${JSON.stringify(S.sel)}`);
  return out.join('\n');
}
(window as any).__editor = {
  version: 9,
  /** v9: switch screens ('music' | 'poster' | 'video'), and read the shared state. */
  screen: (x?: Screen) => { if (x) setScreen(x); return P.screen; },
  sections: () => sections().map((x) => ({ at: x.at, text: x.text, marker: x.marker })),
  range: () => P.range,
  section: () => ({ kind: P.secKind, poster: S.piece.poster?.section ?? null, video: S.piece.video?.section ?? null }),
  setTime: (t: number) => { S.t = t; renderAll(); },
  sectionAt: (t: number | string) => { const tt = toT(t); reveal(tt); return client(X(tt), L.secY + L.secH / 2); },
  /** Every label drawn on a canvas ('board', 'p-strip', 'v-strip') with the box it fits in. */
  labels: (c = 'board') => DRAWN[c] ?? [],
  /** A strip's blocks as drawn (board x: from, to, the land tick), with their times and label (checks). */
  blocks: (strip: string) => {
    const s = findStrip(strip); if (!s) throw new Error('No strip ' + strip);
    const drawn = HELD.board ?? [];
    return s.blocks.map((b, i) => { const d = drawn.find((x) => x.key === 'blk:' + b.ids[0]); return { n: i + 1, id: b.ids[0], at: b.at, a: b.a, z: b.z, label: blockLabel(b.m, b.at), x0: d?.a ?? null, x1: d?.z ?? null, tick: d?.tick ?? null, xAt: X(b.at) }; });
  },
  /** The x span the score lights for the selection (null: none). */
  lit: () => LIT.span,
  /** A channel's name in the gutter (click: select it). */
  channel(name: string) { const c = findChannel(name); if (!c) throw new Error('No channel ' + name); const el = document.querySelector(`#parts button.cname-b[data-part="${CSS.escape(c.part)}"]`)!; const r = el.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; },
  ...screenHooks,
  state: describe,
  piece: () => JSON.parse(JSON.stringify(S.piece)),
  compiled: () => S.compiled,
  exportSong: exportText,
  importSong: importText,
  selection: () => JSON.parse(JSON.stringify(S.sel)),
  /** A strip moment's held span, the lines it acts on, its strip and block number (checks). */
  held: (id: string) => {
    const h = heldOf(id); if (!h) return null;
    const s = S.model.strips.find((x) => x.blocks.some((b) => b.ids.includes(id)))!;
    return { a: h.a, b: h.b, voices: [...h.voices], strip: s.label, n: s.blocks.findIndex((b) => b.ids.includes(id)) + 1 };
  },
  /** Where each sounding line is at t, in board pixels (checks sample the canvas there). */
  voicesAt: (t: number) => S.compiled.voices.flatMap((v) => { const p = pitchAt(v, t); return p === null ? [] : [{ voice: v.index, x: X(t), y: Yp(p), op: opacityAt(v, t) }]; }),
  hz: () => S.hz,
  placements,
  songs: () => LIBRARY.map((x) => x.id),
  /** Loading acceptance for a bundled song: the loaded piece deep-equals the file, compiles the same, every moment placed. */
  loadCheck(id: string) {
    const i = LIBRARY.findIndex((x) => x.id === id);
    openSong(i);
    const raw = RAW[id];
    const pl = placements();
    const direct = compile(JSON.parse(JSON.stringify(raw)) as any);
    return {
      deepEqual: jsonEqual(S.piece, raw),
      compileEqual: JSON.stringify(S.compiled) === JSON.stringify(direct),
      moments: S.piece.moments.length,
      unplaced: Object.entries(pl).filter(([, v]) => v === 'NOWHERE').map(([k]) => k),
      places: Object.values(pl).reduce((a: any, v) => ((a[v] = (a[v] ?? 0) + 1), a), {}),
      savedEqual: jsonEqual(JSON.parse(exportText()), raw),
      valid: parsePiece(exportText()).ok,
    };
  },
  lastLoadedEqual: () => (lastLoaded ? jsonEqual(S.piece, lastLoaded.raw) : null),
  // points to click or drag to, in page pixels; times are seconds or 'bar:beat', pitches numbers or 'D5'
  at: (t: number | string, p: number | string) => { const tt = toT(t); reveal(tt); return client(X(tt), Yp(toP(p))); },
  empty: (t: number | string, p: number | string) => { const tt = toT(t); reveal(tt); return client(X(tt), Yp(toP(p))); },
  /** A point on line `line` (1-based) of a channel at time t, where it sounds. */
  line(channel: string, line: number, t: number | string) {
    const c = findChannel(channel); if (!c) throw new Error('No channel ' + channel);
    const vi = c.voices[line - 1], tt = toT(t), p = pitchAt(S.compiled.voices[vi], tt);
    if (p === null) throw new Error(`${channel} L${line} is silent at ${t}`);
    reveal(tt); return client(X(tt), Yp(p));
  },
  chordAt(strip: string, n: number) { const s = findStrip(strip); const b = s?.blocks[n - 1]; if (!b) throw new Error(`No chord ${n} on ${strip}`); reveal(b.a, b.z); const r = stripRow(s!.id); return client(Math.max(G + 4, X(b.a)) + Math.min(24, Math.max(2, (X(b.z) - X(b.a)) / 2)), r.y + r.h / 2); },
  chordEdge(strip: string, n: number) { const s = findStrip(strip); const b = s?.blocks[n - 1]; if (!b) throw new Error(`No chord ${n} on ${strip}`); reveal(b.a); const r = stripRow(s!.id); return client(X(b.a), r.y + r.h / 2); },
  addChord(strip: string) { const s = findStrip(strip); if (!s) throw new Error('No strip ' + strip); const r = stripRow(s.id); if (!r.open) throw new Error(`${strip}'s strip is closed: select the channel first`); const last = s.blocks[s.blocks.length - 1]; reveal(last ? last.z : 0); return client(Math.min(L.W - 22, X(last ? last.z : 0) + 4) + 8, r.y + r.h / 2); },
  tuneNote(n: number) { const s = S.sel as any; const m = s && momentById(s.id); if (m?.type !== 'tune') throw new Error('Select a melody first'); const nn = M.tuneNotes(m).filter((x) => !x.rest)[n - 1]; if (!nn) throw new Error('No note ' + n); reveal(nn.t0); return client(X(nn.t0), Yp(nn.p)); },
  row(row: string, t: number | string, level?: number) { const r = L.rows.find((x) => x.id === row); if (!r) throw new Error('No row ' + row + ' (select a channel)'); const tt = toT(t); reveal(tt); return client(X(tt), level !== undefined ? levelY(r, level) : r.y + r.h / 2); },
  beatRow(bar: number) { const r = L.rows.find((x) => x.id === 'beat'); if (!r) throw new Error('No BEAT row: select a drum channel'); const t = (bar - 1) * barSec(); reveal(t, t + barSec()); return client(X(t) + 10, r.y + 7); },
  drumCell(row: string, bar: number, step: number) {
    const r = L.rows.find((x) => x.id === 'beat'); if (!r) throw new Error('No BEAT row');
    const c = S.model.channels.find((x) => x.part === focusPart())!;
    const j = c.voices.findIndex((vi) => (S.piece.voices[vi].name ?? '').toLowerCase() === row.toLowerCase()); if (j < 0) throw new Error('No drum row ' + row);
    const t = (bar - 1) * barSec() + ((step - 1 + 0.5) * barSec()) / 16; reveal(t); return client(X(t), r.y + 16 + j * 9 + 3);
  },
  ruler: (t: number | string) => { const tt = toT(t); reveal(tt); return client(X(tt), L.rulerY + L.rulerH / 2); },
  /** A key change's marker on the ruler. */
  key: (t: number | string) => { const tt = toT(t); reveal(tt); return client(X(tt), L.rulerY + L.rulerH - 3); },
  other: (n: number) => { const m = S.model.other[n - 1]; if (!m) throw new Error('No other moment ' + n); const r = L.rows.find((x) => x.id === 'other')!; reveal(m.at); return client(X(m.at) + 6, r.y + r.h / 2); },
  view: () => ({ start: L.start, window: L.window, fit: S.cam.fit, pps: L.pps, scoreTop: L.scoreY, scoreHeight: L.scoreH, gutter: G, width: L.W }),
  layout: () => ({ rows: L.rows, strips: L.strips.map((r) => ({ ...r, label: S.model.strips.find((s) => s.id === r.id)?.label })), band: BAND }),
  audio: audioState,
  time: () => S.t,
};

// ===================================================================== boot
openSong(0);
