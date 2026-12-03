// The Poster and Video screens: the app's poster and video on the shared transport, timeline and
// selection, with v8's instrument-panel look. Every setting writes `piece.poster`, `piece.video` or
// `piece.camera` through present.ts (the app's own doc functions).
import { S, $, esc, num, clamp, hasTempo } from './state';
import { tokens } from './board';
import { P, editForm, editDoc, formNow, posterLayoutNow, drawPoster, drawVideo, videoPx, clockNow, setSection, setCamera, addKeyAt, cameraKeys, videoFrame, sectionItems, sectionNow, posterSvg, posterPng, snap, type SecKind } from './present';
import { drawStrip, stripDown, stripDbl, sections, nameSection, HOV, STRIP_G, type SHit, type Axis, type Section } from './strip';
import { setHints, showTip, hideTip, fitText } from './ui';
import { POSTER_SIZES, VIDEO_SIZES, VIDEO_CAMERAS, HUD_CHOICES } from '../../../src/app/export-options';
import { BUILTIN_SCHEMES } from '../../../src/app/export-colours';
import { LABEL_GROUPS, LINE_GROUPS, MARK_GROUPS } from '../../../src/render/poster-layout';
import { setLayer, setGroupStyle, setRowsBy, setRowSection, setMargins, resizeBox, layerBoxFor, textBoxFor, textsOf, putText, newTextId, groupObjects, posterTimeAt, HANDLES, type Handle } from '../../../src/render/poster-edit';
import { selectionAt, selectedBoxes, selectionFrame, resizable, GROUP_NAMES, textName, newText, type PosterSelection } from '../../../src/app/poster-select';
import type { PosterGroup, PosterText } from '../../../src/core/types';
import type { PosterLayout, Rect } from '../../../src/render/poster-layout';

export const SP = {
  psel: null as PosterSelection | null,
  zoom: 1, cx: NaN, cy: NaN, // artboard zoom (× fit) and the artboard point at the stage's centre
  saved: null as string | null, // the poster's save point (this session)
  open: { layers: true } as Record<string, boolean>,
};
let H: { renderAll: () => void; toast: (s: string) => void; selectPart: (part: string | null) => void; seek: (t: number) => void };
export function initScreens(h: typeof H) { H = h; wirePoster(); wireVideo(); }

/** The part the Music selection points at (a channel, or the owner of a note or moment). */
export function selectedPart(): string | null {
  const s = S.sel;
  if (!s) return null;
  if (s.kind === 'channel') return s.part;
  if (s.kind === 'note') return S.piece.voices[s.voice]?.part ?? '';
  if (s.kind === 'moment') { const m: any = S.piece.moments.find((x) => x.id === s.id); const t = m?.target; return t && typeof t === 'object' && typeof t.part === 'string' ? t.part : null; }
  return null;
}
const partVoices = (part: string) => S.piece.voices.map((v, i) => ((v.part ?? '') === part ? i : -1)).filter((i) => i >= 0);
/** The poster selection shown: the poster's own, else the Music channel's layer. */
function posterSel(): PosterSelection | null {
  if (SP.psel && SP.psel.kind !== 'layer') return SP.psel;
  const part = selectedPart();
  return part !== null ? { kind: 'layer', id: 'part:' + part } : SP.psel;
}

// ===================================================================== panel helpers
const sec = (title: string, body: string, extra = '') => `<section class="sec"><h3>${title}<i></i>${extra}</h3>${body}</section>`;
const seg = (act: string, opts: [string | number, string][], cur: unknown, dis = false) => `<div class="seg">${opts.map(([v, l]) => `<button data-pv="${act}" data-v="${v}" aria-pressed="${String(v) === String(cur)}"${dis ? ' disabled' : ''}>${l}</button>`).join('')}</div>`;
const row = (l: string, c: string) => `<div class="row"><label>${l}</label>${c}</div>`;
const slider = (act: string, min: number, max: number, step: number, v: number, unit = '') => `<div class="ctl"><input type="range" data-pin="${act}" min="${min}" max="${max}" step="${step}" value="${v}"><span class="exw"><input class="exact" data-pin="${act}" value="${num(v)}">${unit ? `<small>${unit}</small>` : ''}</span></div>`;
const tog = (act: string, on: boolean, l: string, v = '') => `<button class="tog" data-pv="${act}" data-v="${esc(v)}" aria-pressed="${on}"><i class="led"></i>${l}</button>`;
const text = (act: string, v: string, ph = '') => `<input class="text" data-pin="${act}" value="${esc(v)}" placeholder="${esc(ph)}">`;
const head = (kind: string, title: string, sub: string) => `<div class="ph"><div class="kind">${kind}</div><div class="title">${esc(title)}</div><div class="note">${sub}</div></div>`;
function sectionCtl(): string {
  const s = sectionNow(), r = P.range;
  return row('Section', seg('section', [['whole', 'Whole'], ['range', 'Range'], ['custom', 'Custom']], P.secKind))
    + (P.secKind === 'range' && !r ? '<p class="note">Select a range on the ruler (drag across it, on any screen).</p>' : '')
    + (s ? row('From · to', `<div class="pair"><input class="exact" data-pin="secFrom" value="${num(s.start, 1)}"><input class="exact" data-pin="secTo" value="${num(s.end, 1)}"></div>`) : '');
}
function sectionsCtl(): string {
  const ss = sections();
  if (!ss.length) return '<p class="note">No sections yet. Double-click the Sections row of the timeline to name one.</p>';
  return `<div class="seclist">${ss.map((s) => `<div class="secrow${P.sec !== null && Math.abs(P.sec - s.at) < 1e-3 ? ' on' : ''}"><span>${tLabel(s.at)}</span><input class="inline-in" data-pin="secName" data-at="${s.at}" data-id="${s.ids[0]}" value="${esc(S.piece.moments.find((m) => m.id === s.ids[0])?.label ?? '')}"></div>`).join('')}</div>`;
}
const tLabel = (t: number) => (hasTempo() ? `bar ${Math.floor(t / ((60 / S.piece.view.gridBpm!) * (S.piece.view.meter ?? 4)) + 1e-6) + 1}` : `${num(t, 1)}s`);

// ===================================================================== layers (left column, Poster and Video)
function layersHtml(which: 'poster' | 'video'): string {
  const doc = S.piece.poster, L = posterLayoutNow(), sel = posterSel(), part = selectedPart();
  let h = `<h2>Channels</h2>`;
  for (const c of S.model.channels) {
    const id = 'part:' + c.part, lay = doc?.layers?.find((l) => l.id === id);
    const on = part === c.part;
    h += `<div class="trk${on ? ' on' : ''}" style="--c:${esc(c.color)}"><button class="cname-b" data-pv="lsel" data-v="${esc(c.part)}" title="${esc(c.name)} · ${c.voices.length} line${c.voices.length === 1 ? '' : 's'}${c.drum ? ' · drums' : ''}"><b>${esc(c.name)}</b><small>${c.voices.length}</small></button>${which === 'poster' ? `<button class="ico eye" data-pv="leye" data-v="${esc(id)}" aria-pressed="${!lay?.hidden}" title="Show on the poster">${lay?.hidden ? '–' : '●'}</button>` : ''}</div>`;
  }
  if (which === 'video') return h;
  h += `<h2>Groups</h2>`;
  for (const g of [...LABEL_GROUPS, ...LINE_GROUPS, ...MARK_GROUPS] as PosterGroup[]) {
    const n = groupObjects(L, g).length, st = doc?.groups?.[g]?.visible;
    const shown = st ?? n > 0;
    const on = (sel?.kind === 'group' || sel?.kind === 'member') && sel.group === g;
    h += `<div class="lrow${on ? ' on' : ''}"><button class="lname" data-pv="gsel" data-v="${g}">${esc(GROUP_NAMES[g])}<small>${n || ''}</small></button><button class="ico eye" data-pv="geye" data-v="${g}" aria-pressed="${shown}" title="Show">${shown ? '●' : '–'}</button></div>`;
  }
  h += `<h2>Text</h2>`;
  for (const t of textsOf(doc)) {
    const on = sel?.kind === 'text' && sel.id === t.id;
    h += `<div class="lrow${on ? ' on' : ''}"><button class="lname" data-pv="tsel" data-v="${esc(t.id)}">${esc(textName(t))}</button><button class="ico eye" data-pv="teye" data-v="${esc(t.id)}" aria-pressed="${!t.hidden}">${t.hidden ? '–' : '●'}</button></div>`;
  }
  h += `<button class="addpart" data-pv="addText">+ Text box</button>`;
  return h;
}

// ===================================================================== poster screen
let pHits: SHit[] = [], pAx: Axis | null = null;
function posterView(L: PosterLayout) {
  const st = $('p-stage'), W = st.clientWidth, Hh = st.clientHeight;
  const fit = Math.min((W - 48) / L.width, (Hh - 48) / L.height);
  const s = fit * SP.zoom;
  if (!Number.isFinite(SP.cx)) { SP.cx = L.width / 2; SP.cy = L.height / 2; }
  return { W, H: Hh, s, ox: Math.round(W / 2 - SP.cx * s), oy: Math.round(Hh / 2 - SP.cy * s) };
}
export function renderPoster() {
  if (P.screen !== 'poster') return;
  const L = posterLayoutNow(), cv = $('artboard') as HTMLCanvasElement, v = posterView(L), dpr = window.devicePixelRatio || 1;
  if (cv.width !== Math.round(v.W * dpr) || cv.height !== Math.round(v.H * dpr)) { cv.width = Math.round(v.W * dpr); cv.height = Math.round(v.H * dpr); cv.style.width = v.W + 'px'; cv.style.height = v.H + 'px'; }
  const g = cv.getContext('2d')!;
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
  drawPoster(g, v.s * dpr, { x: v.ox * dpr, y: v.oy * dpr });
  // overlays, in css px
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const k = tokens(), map = (r: Rect) => ({ x: v.ox + r.x * v.s, y: v.oy + r.y * v.s, w: r.w * v.s, h: r.h * v.s });
  g.strokeStyle = k.rule; g.lineWidth = 1; g.strokeRect(v.ox - 0.5, v.oy - 0.5, L.width * v.s + 1, L.height * v.s + 1);
  const sel = posterSel();
  g.strokeStyle = k.accent;
  for (const b of selectedBoxes(L, sel)) { const r = map(b); g.strokeRect(Math.round(r.x) + 0.5, Math.round(r.y) + 0.5, Math.round(r.w), Math.round(r.h)); }
  const f = sel && resizable(sel) && sel.kind !== 'row' ? selectionFrame(L, sel) : null;
  if (f) for (const hd of HANDLES) { const p = handlePt(map(f), hd); g.fillStyle = k.paper; g.fillRect(p.x - 3.5, p.y - 3.5, 7, 7); g.strokeRect(p.x - 3.5, p.y - 3.5, 7, 7); }
  if (drag?.ghost) { const r = map(drag.ghost); g.setLineDash([4, 3]); g.strokeRect(r.x + 0.5, r.y + 0.5, r.w, r.h); g.setLineDash([]); }
  // the playhead through the poster
  if (S.playing || S.t > 0) {
    const sl = posterTimeAt(L, S.t);
    if (sl) { g.fillStyle = k.accent; g.globalAlpha = 0.9; g.fillRect(Math.round(v.ox + sl.x * v.s), v.oy + sl.y0 * v.s, 1, (sl.y1 - sl.y0) * v.s); g.globalAlpha = 1; }
  }
  $('p-zoom').textContent = `${Math.round(v.s * 100)}%`;
  const r = drawStrip($('p-strip') as HTMLCanvasElement, 'poster', k, STRIP_G, sel);
  pHits = r.hits; pAx = r.ax;
}
export function renderPosterPanels() {
  if (P.screen !== 'poster') return;
  $('p-layers').innerHTML = layersHtml('poster');
  for (const b of $('p-layers').querySelectorAll<HTMLElement>('.trk b, .lname')) fitText(b);
  const f = formNow(), doc = S.piece.poster, L = posterLayoutNow(), sel = posterSel();
  let h = head('Poster', S.piece.meta.title || 'Untitled', `${f.posterWidth} × ${f.posterHeight} px · ${L.rows.length} row${L.rows.length === 1 ? '' : 's'}${S.piece.poster ? '' : ' · defaults (no poster in the piece yet)'}`);
  h += selectionPanel(sel, L);
  const size = POSTER_SIZES.find((x) => x.width === f.posterWidth && x.height === f.posterHeight)?.id ?? 'custom';
  h += sec('Size', seg('psize', [...POSTER_SIZES.map((x) => [x.id, x.id === '16:9' ? '16:9 4K' : x.id === 'a4' ? 'A4' : x.label] as [string, string]), ['custom', 'Custom']], size)
    + row('W × H px', `<div class="pair"><input class="exact" data-pin="pw" value="${f.posterWidth}"><input class="exact" data-pin="ph" value="${f.posterHeight}"></div>`));
  const bySec = doc?.rowsBy === 'sections';
  let rows = row('Count', `<div class="stepper"><button data-pv="rows" data-v="-1">−</button><span>${bySec ? L.rows.length : f.posterRows}</span><button data-pv="rows" data-v="1">+</button></div>`) + tog('rowsBy', bySec, 'Rows by sections');
  if (bySec) {
    rows += `<div class="seclist">${sectionItems().map((it) => `<div class="secrow"><span>${tLabel(it.t)}</span><input class="inline-in" data-pin="rowLabel" data-id="${esc(it.id)}" data-at="${it.t}" value="${esc(it.id === 'start' ? it.label : (S.piece.moments.find((m) => m.id === it.id)?.label ?? it.label))}" placeholder="${it.id === 'start' ? 'name the start' : ''}">${it.canJoin ? `<button class="ico" data-pv="rowNew" data-v="${esc(it.id)}" aria-pressed="${it.newRow}" title="New row">↵</button>` : '<i></i>'}</div>`).join('')}</div><p class="note">A row label is its section's name: renaming it renames the section everywhere.</p>`;
  } else rows += L.rows.length > 1 ? `<p class="note">Row times: ${L.rows.map((r) => num(r.start, 1) + 's').join(' · ')}</p>` : '';
  h += sec('Rows', rows);
  h += sec('Section', sectionCtl());
  const m = doc?.margins?.top ?? 0.06;
  h += sec('Margins', slider('margin', 0, 0.2, 0.005, m));
  const lk = f.look as any;
  const scheme = BUILTIN_SCHEMES.find((s) => JSON.stringify(s.colours) === JSON.stringify(lk.colours))?.id ?? 'piece';
  h += sec('Look', row('Theme', seg('theme', [['current', 'Page'], ['light', 'Light'], ['dark', 'Dark']], lk.theme))
    + row('Colours', seg('scheme', [['piece', 'Piece'], ...BUILTIN_SCHEMES.map((s) => [s.id, s.name] as [string, string])], scheme))
    + row('Lines', seg('lines', [['app', 'As app'], ['pitch', 'Pitch'], ['part', 'Channel'], ['one', 'One']], lk.colours.lines))
    + row('Glow', slider('glow', 0, 1, 0.01, lk.glow ?? 0)) + row('Vignette', slider('vignette', 0, 1, 0.01, lk.vignette ?? 0))
    + row('Beat lines', seg('beats', [['off', 'Off'], ['auto', 'Bars'], ['every', 'Every']], lk.beats === true ? 'auto' : lk.beats || 'off'))
    + `<div class="acts">${tog('guides', !!lk.guides, 'Guides')}${tog('pulseMarks', !!lk.pulseMarks, 'Pulse marks')}</div>`);
  const atSave = SP.saved !== null && SP.saved === JSON.stringify(doc ?? null);
  h += sec('Save point', `<div class="acts"><button class="btn" data-pv="save"${atSave ? ' disabled' : ''}>Save</button><button class="btn" data-pv="revert"${SP.saved === null || atSave ? ' disabled' : ''}>Revert</button><button class="btn" data-pv="reset"${doc ? '' : ' disabled'}>Reset</button></div>`);
  h += sec('Export', `<div class="acts"><button class="btn" data-pv="png">Export PNG</button><button class="btn" data-pv="svg">Export SVG</button></div><p class="note">Opens a preview here; the app saves the file with the piece inside.</p>`);
  $('p-panel').innerHTML = h;
  setHints('p-hints', '<b>POSTER</b>', ['click a layer to select it', 'drag to move', 'handles resize', '<kbd>⌘</kbd>wheel zoom', 'wheel to pan', 'double-click Sections to name one']);
}
function selectionPanel(sel: PosterSelection | null, L: PosterLayout): string {
  if (!sel) return '';
  if (sel.kind === 'layer') {
    const id = sel.id, part = id.startsWith('part:') ? id.slice(5) : null, c = S.model.channels.find((x) => x.part === part);
    const lay = S.piece.poster?.layers?.find((l) => l.id === id);
    return sec('Selected · channel', `<div class="selname"><i class="sw" style="background:${esc(c?.color ?? '')}"></i><b>${esc(c?.name ?? id)}</b></div>`
      + row('Colour', `<input type="color" data-pin="lcolour" data-v="${esc(id)}" value="${esc(toHex(c?.color ?? '#888888'))}">`)
      + `<div class="acts">${tog('leye', !lay?.hidden, 'Shown', id)}${lay?.box ? `<button class="btn" data-pv="lreset" data-v="${esc(id)}">Reset place</button>` : ''}</div>`);
  }
  if (sel.kind === 'text') {
    const t = textsOf(S.piece.poster).find((x) => x.id === sel.id);
    if (!t) return '';
    return sec('Selected · text', `<textarea class="text" rows="3" data-pin="ttext" data-v="${esc(t.id)}">${esc(t.text)}</textarea><p class="note">Tokens: {name} {key} {length} {section} {tempo}</p><div class="acts"><button class="btn warn" data-pv="tdel" data-v="${esc(t.id)}">Delete text</button></div>`);
  }
  if (sel.kind === 'group' || sel.kind === 'member') return sec('Selected · ' + GROUP_NAMES[sel.group], `<p class="note">${groupObjects(L, sel.group).length} on the poster. Its eye in Layers shows or hides it.</p>`);
  if (sel.kind === 'row') return sec(`Selected · row ${sel.row + 1}`, `<p class="note">${num(L.rows[sel.row]?.start ?? 0, 1)}s to ${num(L.rows[sel.row]?.end ?? 0, 1)}s</p>`);
  return '';
}
const toHex = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c : '#888888');

// poster pointer
type Drag = { kind: 'move' | 'resize' | 'pan'; ghost?: Rect; from?: Rect; handle?: Handle; sel?: PosterSelection; x0: number; y0: number; cx?: number; cy?: number };
let drag: Drag | null = null;
function handlePt(r: Rect, h: Handle) {
  return { x: r.x + (h.includes('w') ? 0 : h.includes('e') ? r.w : r.w / 2), y: r.y + (h.includes('n') ? 0 : h.includes('s') ? r.h : r.h / 2) };
}
function commitBox(sel: PosterSelection, r: Rect) {
  const L = posterLayoutNow();
  if (sel.kind === 'layer') { const box = layerBoxFor(L, sel.id, r); if (box) editDoc('Move layer', (d) => setLayer(d, sel.id, { box })); }
  else if (sel.kind === 'text') {
    const t = textsOf(S.piece.poster).find((x) => x.id === sel.id);
    if (t) editDoc('Move text', (d) => putText(d, { ...t, box: textBoxFor(L, r) }));
  }
}
function selectPoster(sel: PosterSelection | null) {
  if (sel?.kind === 'layer') {
    const id = sel.id;
    const part = id.startsWith('part:') ? id.slice(5) : S.piece.voices.find((v) => 'line:' + v.id === id)?.part ?? '';
    SP.psel = { kind: 'layer', id: 'part:' + part };
    H.selectPart(part);
    return;
  }
  SP.psel = sel;
  H.renderAll();
}
function wirePoster() {
  const cv = $('artboard') as HTMLCanvasElement;
  cv.addEventListener('pointerdown', (e) => {
    const L = posterLayoutNow(), v = posterView(L);
    const px = e.offsetX, py = e.offsetY, ax = (px - v.ox) / v.s, ay = (py - v.oy) / v.s;
    cv.setPointerCapture(e.pointerId);
    const cur = posterSel();
    const f = cur && resizable(cur) && cur.kind !== 'row' ? selectionFrame(L, cur) : null;
    if (e.button === 1 || spaceDown) drag = { kind: 'pan', x0: px, y0: py, cx: SP.cx, cy: SP.cy };
    else {
      const hd = f ? HANDLES.find((h) => { const p = handlePt({ x: v.ox + f.x * v.s, y: v.oy + f.y * v.s, w: f.w * v.s, h: f.h * v.s }, h); return Math.abs(p.x - px) < 6 && Math.abs(p.y - py) < 6; }) : undefined;
      if (hd && cur) drag = { kind: 'resize', handle: hd, from: f!, sel: cur, x0: px, y0: py };
      else {
        const inside = ax >= 0 && ay >= 0 && ax <= L.width && ay <= L.height;
        let sel = inside ? selectionAt(L, ax, ay, e.altKey) : null;
        if (sel?.kind === 'layer') sel = { kind: 'layer', id: sel.id };
        if (sel?.kind === 'background') sel = null;
        selectPoster(sel);
        const fr = sel && (sel.kind === 'layer' || sel.kind === 'text') ? selectionFrame(posterLayoutNow(), sel) : null;
        drag = fr && sel ? { kind: 'move', from: fr, sel, x0: px, y0: py } : { kind: 'pan', x0: px, y0: py, cx: SP.cx, cy: SP.cy };
      }
    }
  });
  cv.addEventListener('pointermove', (e) => {
    if (!drag) { const L = posterLayoutNow(), v = posterView(L), ax = (e.offsetX - v.ox) / v.s, ay = (e.offsetY - v.oy) / v.s; cv.style.cursor = ax >= 0 && ay >= 0 && ax <= L.width && ay <= L.height && selectionAt(L, ax, ay, false)?.kind !== 'background' ? 'pointer' : 'grab'; return; }
    const L = posterLayoutNow(), v = posterView(L), dx = (e.offsetX - drag.x0) / v.s, dy = (e.offsetY - drag.y0) / v.s;
    if (drag.kind === 'pan') { SP.cx = drag.cx! - dx; SP.cy = drag.cy! - dy; }
    else if (drag.kind === 'move') drag.ghost = { ...drag.from!, x: drag.from!.x + dx, y: drag.from!.y + dy };
    else drag.ghost = resizeBox(drag.from!, drag.handle!, { dx, dy }, { keepAspect: e.shiftKey } as any);
    renderPoster();
  });
  cv.addEventListener('pointerup', () => {
    const d = drag; drag = null;
    if (d?.ghost && d.sel && (Math.abs(d.ghost.x - d.from!.x) > 0.5 || Math.abs(d.ghost.y - d.from!.y) > 0.5 || Math.abs(d.ghost.w - d.from!.w) > 0.5 || Math.abs(d.ghost.h - d.from!.h) > 0.5)) commitBox(d.sel, d.ghost);
    else renderPoster();
  });
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const L = posterLayoutNow(), v = posterView(L);
    if (e.metaKey || e.ctrlKey) zoomPoster(Math.exp(-e.deltaY * 0.004), e.offsetX, e.offsetY);
    else { SP.cx += e.deltaX / v.s; SP.cy += e.deltaY / v.s; renderPoster(); }
  }, { passive: false });
  $('p-zin').onclick = () => zoomPoster(1.5);
  $('p-zout').onclick = () => zoomPoster(1 / 1.5);
  $('p-zfit').onclick = () => { SP.zoom = 1; SP.cx = NaN; renderPoster(); };
  wireStrip($('p-strip') as HTMLCanvasElement, () => pHits, () => pAx, (h) => { if (h.kind === 'posterRow') { SP.psel = { kind: 'row', row: h.data }; H.renderAll(); return true; } return false; });
  wirePanel($('p-panel')); wirePanel($('p-layers'));
}
export function zoomPoster(f: number, x?: number, y?: number) {
  const L = posterLayoutNow(), v = posterView(L);
  const px = x ?? v.W / 2, py = y ?? v.H / 2, ax = (px - v.ox) / v.s, ay = (py - v.oy) / v.s;
  SP.zoom = clamp(SP.zoom * f, 0.25, 16);
  const s = (v.s / (SP.zoom / f)) * SP.zoom; // new scale
  SP.cx = ax - (px - v.W / 2) / s; SP.cy = ay - (py - v.H / 2) / s;
  renderPoster();
}
let spaceDown = false;
addEventListener('keydown', (e) => { if (e.key === ' ' && P.screen === 'poster' && (e.target as HTMLElement).tagName !== 'INPUT') spaceDown = true; });
addEventListener('keyup', (e) => { if (e.key === ' ') spaceDown = false; });

// ===================================================================== video screen
let vHits: SHit[] = [], vAx: Axis | null = null;
export function videoTime(): number { const c = clockNow(); return clamp(S.t, c.from, c.to); }
export function renderVideo() {
  if (P.screen !== 'video') return;
  const st = $('v-stage'), cv = $('vcanvas') as HTMLCanvasElement, px = videoPx(), dpr = window.devicePixelRatio || 1;
  const aw = st.clientWidth - 24, ah = st.clientHeight - 24, r = px.width / px.height;
  const w = Math.max(40, Math.floor(Math.min(aw, ah * r))), hh = Math.round(w / r);
  const pxW = Math.round(w * dpr), pxH = Math.max(1, Math.round((px.height * pxW) / px.width));
  if (cv.width !== pxW || cv.height !== pxH) { cv.width = pxW; cv.height = pxH; }
  cv.style.width = w + 'px'; cv.style.height = hh + 'px';
  const part = selectedPart(), s = S.sel;
  const hl = s?.kind === 'note' || (s?.kind === 'moment') ? { ids: new Set([s.id]) } : part !== null ? { voices: new Set(partVoices(part)) } : undefined;
  drawVideo(cv.getContext('2d')!, videoTime(), pxW / px.width, hl);
  const c = clockNow();
  $('v-time').textContent = `${fmt(videoTime() - c.from)} / ${fmt(c.to - c.from)} · ${formNow().videoAspect} · ${videoFrame() === 'poster' ? 'over the poster' : 'one row'} · camera ${(formNow().videoCamera).toUpperCase()}`;
  const k = tokens();
  const rr = drawStrip($('v-strip') as HTMLCanvasElement, 'video', k, STRIP_G, null);
  vHits = rr.hits; vAx = rr.ax;
}
const fmt = (s: number) => { const m = Math.floor(Math.max(0, s) / 60); return `${String(m).padStart(2, '0')}:${(Math.max(0, s) - m * 60).toFixed(1).padStart(4, '0')}`; };
export function renderVideoPanels() {
  if (P.screen !== 'video') return;
  $('v-layers').innerHTML = layersHtml('video');
  for (const b of $('v-layers').querySelectorAll<HTMLElement>('.trk b')) fitText(b);
  const f = formNow(), rec: any = S.piece.video ?? {}, cam = S.piece.camera, mode = f.videoCamera;
  let h = head('Video', S.piece.meta.title || 'Untitled', `${f.videoAspect} · ${f.videoSize}p · ${f.videoFps} fps${S.piece.video ? '' : ' · defaults (no video in the piece yet)'}`);
  h += sec('Preset', seg('preset', [['youtube', 'YouTube'], ['shorts', 'Shorts'], ['custom', 'Custom']], P.preset)
    + (P.preset === 'custom' ? row('Aspect', seg('aspect', [['16:9', '16:9'], ['9:16', '9:16'], ['1:1', '1:1']], f.videoAspect)) + row('Size', seg('vsize', VIDEO_SIZES.map((x) => [x.id, x.id + 'p'] as [string, string]), f.videoSize)) + row('Frame rate', seg('fps', [[30, '30'], [60, '60']], f.videoFps)) + row('Quality', seg('quality', [['standard', 'Std'], ['high', 'High'], ['max', 'Max']], f.videoQuality)) + row('Loudness', seg('loudness', [['off', 'Off'], [-14, '−14'], [-16, '−16']], f.loudness)) : ''));
  h += sec('Frame', seg('frame', [['poster', 'Over the poster'], ['row', 'One row']], videoFrame()));
  const keys = cameraKeys();
  let camH = seg('camera', VIDEO_CAMERAS.map((c) => [c.id, c.label] as [string, string]), mode) + `<p class="note">${esc(VIDEO_CAMERAS.find((c) => c.id === mode)?.hint ?? '')}</p>`;
  if (mode === 'follow') camH += row('Window', slider('vwindow', 2, 60, 0.5, f.videoWindow ?? (videoFrame() === 'poster' ? 10 : S.piece.view.window ?? 20), 's')) + row('Playhead at', slider('followAt', 10, 90, 1, f.videoFollowAt ?? 35, '%'));
  if (mode === 'keys') camH += `<div class="acts"><button class="btn" data-pv="addKey">+ Key at playhead</button><button class="btn warn" data-pv="delKey"${P.key >= 0 && P.key < keys.length ? '' : ' disabled'}>Delete key</button></div><p class="note">${keys.length} key${keys.length === 1 ? '' : 's'} on the Camera row of the timeline: click to select, drag to move.${P.key >= 0 && keys[P.key] ? ` Selected: key ${P.key + 1} at ${num(keys[P.key].at, 2)}s.` : ''}</p>`;
  h += sec('Camera', camH);
  h += sec('Ahead of the playhead', videoFrame() === 'poster' ? slider('ahead', 0, 100, 1, f.videoAheadPoster, '%') : row('Lines ahead', seg('future', [['full', 'Full'], ['dimmed', 'Dimmed'], ['hidden', 'Hidden']], (f.look as any).future)));
  h += sec('HUD', `<div class="acts">${HUD_CHOICES.map((c) => tog('hud', f.videoHud.includes(c.id), c.label, c.id)).join('')}</div>`);
  h += sec('Section', sectionCtl());
  h += sec('Opening', row('Fade in', slider('fadeIn', 0, 3, 0.1, f.videoFadeIn, 's')) + row('Lead-in', slider('leadIn', 0, 3, 0.1, f.videoLeadIn, 's')) + tog('titleCard', f.videoTitleCard, 'Title card') + (f.videoTitleCard ? row('Title', text('vtitle', f.videoTitle ?? '', S.piece.meta.title)) + row('Subtitle', text('vsub', f.videoSubtitle)) : ''), P.card === 'open' ? '<small>selected</small>' : '');
  h += sec('Ending', row('Fade out', slider('fadeOut', 0, 3, 0.1, f.videoFadeOut, 's')) + row('End card', seg('endCard', [[0, 'Off'], [5, '5 s'], [10, '10 s'], [20, '20 s']], f.videoEndCard)) + (f.videoEndCard ? row('Credit', text('credit', f.videoCredit)) : ''), P.card === 'end' ? '<small>selected</small>' : '');
  h += sec('Chapters', sectionsCtl() + '<p class="note">Chapters are the sections: the description lists them, the poster rows by sections use them.</p>');
  h += sec('Export', `<div class="acts"><button class="btn" data-pv="mp4" title="Runs in the app">Export MP4 · in the app</button></div><p class="note">MP4 export (H.264 + AAC, frames rendered offline) runs in the app, from this same piece.</p>`);
  $('v-panel').innerHTML = h;
  void rec; void cam;
  setHints('v-hints', '<b>VIDEO</b>', ['select a channel to light it up', "drag the video's ends", 'click OPEN or END for the cards', 'Keys mode: drag camera keys']);
}
function wireVideo() {
  wireStrip($('v-strip') as HTMLCanvasElement, () => vHits, () => vAx, () => false);
  wirePanel($('v-panel')); wirePanel($('v-layers'));
}

// ===================================================================== strip input (Poster, Video)
function wireStrip(cv: HTMLCanvasElement, hits: () => SHit[], ax: () => Axis | null, own: (h: SHit) => boolean) {
  const at = (x: number, y: number) => { const hs = hits(); for (let i = hs.length - 1; i >= 0; i--) { const h = hs[i]; if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h; } return null; };
  cv.addEventListener('pointerdown', (e) => {
    const h = at(e.offsetX, e.offsetY), a = ax();
    if (!h || !a) return;
    if (own(h)) return;
    cv.setPointerCapture(e.pointerId);
    const cap = (move: (x: number) => void, up: (x: number, moved: boolean) => void) => {
      let moved = false;
      const mv = (ev: PointerEvent) => { if (Math.abs(ev.clientX - e.clientX) > 3) moved = true; if (moved) move(ev.offsetX); };
      const u = (ev: PointerEvent) => { cv.removeEventListener('pointermove', mv); cv.removeEventListener('pointerup', u); up(ev.offsetX, moved); H.renderAll(); };
      cv.addEventListener('pointermove', mv); cv.addEventListener('pointerup', u);
    };
    stripDown(h, e, a, cap, () => (P.screen === 'poster' ? renderPoster() : renderVideo()), (t, s) => askName(cv, a.X(t), t, s), H.seek);
    H.renderAll();
  });
  cv.addEventListener('pointermove', (e) => {
    if (e.buttons) { hideTip(); return; }
    const h = at(e.offsetX, e.offsetY);
    cv.style.cursor = h?.cursor ?? '';
    if (h?.tip) showTip(h.tip, e.clientX, e.clientY); else hideTip();
    if ((h?.hk ?? null) !== HOV.key) { HOV.key = h?.hk ?? null; if (P.screen === 'poster') renderPoster(); else renderVideo(); }
  });
  cv.addEventListener('pointerleave', () => { hideTip(); if (HOV.key) { HOV.key = null; if (P.screen === 'poster') renderPoster(); else renderVideo(); } });
  cv.addEventListener('dblclick', (e) => { const h = at(e.offsetX, e.offsetY), a = ax(); if (h && a) stripDbl(h, e.offsetX, a, e.altKey, (t, s) => askName(cv, a.X(t), t, s)); });
}
/** The inline name field for a section (on any strip, or the board). */
export function askName(host: HTMLElement, x: number, t: number, s?: Section) {
  document.querySelector('.secname')?.remove();
  const r = host.getBoundingClientRect(), inp = document.createElement('input');
  inp.className = 'secname text';
  inp.value = s ? S.piece.moments.find((m) => m.id === s.ids[0])?.label ?? '' : '';
  inp.placeholder = 'Section name';
  inp.style.left = Math.min(innerWidth - 200, r.left + x) + 'px'; inp.style.top = r.top + 18 + 'px';
  document.body.appendChild(inp); inp.focus(); inp.select();
  let done = false;
  const finish = (ok: boolean) => { if (done) return; done = true; const v = inp.value; inp.remove(); if (ok) nameSection(t, v, s?.ids[0]); H.renderAll(); };
  inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); });
  inp.addEventListener('blur', () => finish(true));
}

// ===================================================================== panel actions
function wirePanel(el: HTMLElement) {
  el.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('[data-pv]') as HTMLElement | null;
    if (b && !(b as HTMLButtonElement).disabled) act(b.dataset.pv!, b.dataset.v ?? '');
  });
  const input = (e: Event, commit: boolean) => {
    const i = e.target as HTMLInputElement;
    const a = i.dataset.pin;
    if (!a) return;
    if (i.type === 'range' && !commit) { const x = i.parentElement!.querySelector('.exact') as HTMLInputElement; if (x) x.value = num(Number(i.value)); }
    if (i.type === 'range' || commit) inp(a, i.value, i);
  };
  el.addEventListener('input', (e) => input(e, false));
  el.addEventListener('change', (e) => input(e, true));
  el.addEventListener('keydown', (e) => { const t = e.target as HTMLElement; if (e.key === 'Enter' && t.tagName === 'INPUT') (t as HTMLInputElement).blur(); });
}
const look = (label: string, patch: Record<string, unknown>, which: 'poster' | 'video' = P.screen === 'video' ? 'video' : 'poster') => editForm(label, which, (f) => ({ ...f, look: { ...f.look, ...patch } as any }));
const vform = (label: string, patch: Record<string, unknown>) => editForm(label, 'video', (f) => ({ ...f, ...patch }) as any);
function act(a: string, v: string) {
  const doc = S.piece.poster;
  switch (a) {
    case 'lsel': return selectPoster({ kind: 'layer', id: 'part:' + v });
    case 'leye': { const l = doc?.layers?.find((x) => x.id === v); editDoc(l?.hidden ? 'Show layer' : 'Hide layer', (d) => setLayer(d, v, { hidden: l?.hidden ? undefined : true })); return; }
    case 'lreset': editDoc('Reset layer', (d) => setLayer(d, v, { box: undefined })); return;
    case 'gsel': SP.psel = { kind: 'group', group: v as PosterGroup }; H.renderAll(); return;
    case 'geye': { const shown = doc?.groups?.[v as PosterGroup]?.visible ?? groupObjects(posterLayoutNow(), v as PosterGroup).length > 0; editDoc(shown ? 'Hide group' : 'Show group', (d) => setGroupStyle(d, v as PosterGroup, { visible: !shown })); return; }
    case 'tsel': SP.psel = { kind: 'text', id: v }; H.renderAll(); return;
    case 'teye': { const t = textsOf(doc).find((x) => x.id === v); if (t) editDoc('Text', (d) => putText(d, { ...t, hidden: t.hidden ? undefined : true } as PosterText)); return; }
    case 'tdel': editDoc('Delete text', (d) => ({ ...d, texts: textsOf(d).filter((x) => x.id !== v) })); SP.psel = null; return;
    case 'addText': {
      const L = posterLayoutNow(), id = newTextId(doc);
      editDoc('Add text', (d) => putText(d, newText(L, id, L.width * 0.1, L.height * 0.85)));
      SP.psel = { kind: 'text', id }; H.renderAll(); return;
    }
    case 'psize': { const s = POSTER_SIZES.find((x) => x.id === v); if (s) editForm('Poster size', 'poster', (f) => ({ ...f, posterWidth: s.width, posterHeight: s.height })); SP.cx = NaN; return; }
    case 'rows': {
      if (doc?.rowsBy === 'sections') editDoc('Rows', (d) => setRowsBy(d, 'equal'));
      editForm('Rows', 'poster', (f) => ({ ...f, posterRows: clamp(f.posterRows + Number(v), 1, 8) })); return;
    }
    case 'rowsBy': editDoc('Rows by sections', (d) => setRowsBy(d, d?.rowsBy === 'sections' ? 'equal' : 'sections')); return;
    case 'rowNew': { const it = sectionItems().find((x) => x.id === v); if (it) editDoc('New row', (d) => setRowSection(d, v, { join: it.newRow ? true : undefined })); return; }
    case 'section': return setSection(v as SecKind);
    case 'theme': return look('Theme', { theme: v });
    case 'scheme': { const s = BUILTIN_SCHEMES.find((x) => x.id === v); look('Colours', { colours: s ? s.colours : { ...(formNow().look as any).colours, ...defaultColours() } }); return; }
    case 'lines': return look('Line colours', { colours: { ...(formNow().look as any).colours, lines: v } });
    case 'beats': return look('Beat lines', { beats: v });
    case 'guides': case 'pulseMarks': return look(a, { [a]: !(formNow().look as any)[a] });
    case 'save': SP.saved = JSON.stringify(doc ?? null); H.toast('Poster save point made'); H.renderAll(); return;
    case 'revert': if (SP.saved !== null) { const d = JSON.parse(SP.saved); editDoc('Revert poster', () => d ?? undefined); } return;
    case 'reset': editDoc('Reset poster', () => undefined); return;
    case 'png': void posterPng().then((b) => preview(URL.createObjectURL(b), 'PNG')); return;
    case 'svg': preview(URL.createObjectURL(new Blob([posterSvg()], { type: 'image/svg+xml' })), 'SVG'); return;
    // video
    case 'preset': {
      P.preset = v as any;
      if (v === 'youtube') vform('Preset', { videoAspect: '16:9', videoSize: '2160', videoFps: 60 });
      else if (v === 'shorts') vform('Preset', { videoAspect: '9:16', videoSize: '1080', videoFps: 60 });
      else H.renderAll();
      return;
    }
    case 'aspect': return vform('Aspect', { videoAspect: v });
    case 'vsize': return vform('Size', { videoSize: v });
    case 'fps': return vform('Frame rate', { videoFps: Number(v) });
    case 'quality': return vform('Quality', { videoQuality: v });
    case 'loudness': return vform('Loudness', { loudness: v === 'off' ? 'off' : Number(v) });
    case 'frame': setCamera('Frame', (c) => { c.frame = v as any; }); P.key = -1; return;
    case 'camera': {
      if (v !== 'whole') setCamera('Camera', (c) => { c.mode = v as any; });
      vform('Camera', { videoCamera: v });
      return;
    }
    case 'future': return look('Ahead', { future: v }, 'video');
    case 'hud': { const cur = formNow().videoHud; return vform('HUD', { videoHud: cur.includes(v as any) ? cur.filter((x) => x !== v) : HUD_CHOICES.map((c) => c.id).filter((x) => cur.includes(x) || x === v) }); }
    case 'titleCard': return vform('Title card', { videoTitleCard: !formNow().videoTitleCard });
    case 'endCard': return vform('End card', { videoEndCard: Number(v) });
    case 'addKey': { const c = clockNow(); addKeyAt(clamp(S.t, c.span.start, c.span.end)); return; }
    case 'delKey': {
      const i = P.key, fld = videoFrame() === 'poster' ? 'posterKeys' : 'keys';
      if (i >= 0) setCamera('Delete key', (c: any) => { c[fld] = (c[fld] ?? []).filter((_: unknown, j: number) => j !== i); });
      P.key = -1; return;
    }
    case 'mp4': H.toast('MP4 export runs in the app (WebCodecs, offline frames)'); return;
  }
}
const defaultColours = () => ({ lines: 'app', background: 'theme' });
function inp(a: string, v: string, el: HTMLInputElement) {
  const n = Number(v);
  switch (a) {
    case 'pw': case 'ph': if (Number.isFinite(n)) editForm('Poster size', 'poster', (f) => ({ ...f, [a === 'pw' ? 'posterWidth' : 'posterHeight']: clamp(Math.round(n), 1000, 8000) })); SP.cx = NaN; return;
    case 'margin': editDoc('Margins', (d) => setMargins(d, { top: n, right: n, bottom: n, left: n })); return;
    case 'glow': case 'vignette': return look(a, { [a]: clamp(n, 0, 1) });
    case 'secFrom': case 'secTo': { const s = sectionNow() ?? { start: 0, end: S.compiled.duration }; if (Number.isFinite(n)) setSection('custom', a === 'secFrom' ? { start: n, end: s.end } : { start: s.start, end: n }); return; }
    case 'secName': nameSection(Number(el.dataset.at), v, el.dataset.id); H.renderAll(); return;
    case 'rowLabel': {
      const id = el.dataset.id!;
      if (id === 'start') nameSection(Number(el.dataset.at), v);
      else { nameSection(Number(el.dataset.at), v, id); editDoc('Row label', (d) => setRowSection(d, id, { label: undefined })); }
      H.renderAll(); return;
    }
    case 'lcolour': editDoc('Channel colour', (d) => setLayer(d, el.dataset.v!, { colour: v })); return;
    case 'ttext': { const t = textsOf(S.piece.poster).find((x) => x.id === el.dataset.v); if (t) editDoc('Text', (d) => putText(d, { ...t, text: v })); return; }
    case 'vwindow': return vform('Window', { videoWindow: clamp(n, 2, 120) });
    case 'followAt': return vform('Playhead place', { videoFollowAt: clamp(Math.round(n), 10, 90) });
    case 'ahead': return vform('Ahead', { videoAheadPoster: clamp(Math.round(n), 0, 100) });
    case 'fadeIn': case 'leadIn': case 'fadeOut': return vform(a, { ['video' + a[0].toUpperCase() + a.slice(1)]: clamp(n, 0, 3) });
    case 'vtitle': return vform('Title', { videoTitle: v.trim() ? v : null });
    case 'vsub': return vform('Subtitle', { videoSubtitle: v });
    case 'credit': return vform('Credit', { videoCredit: v });
  }
}
function preview(url: string, kind: string) {
  const d = $('export-dlg') as HTMLDialogElement;
  $('export-title').textContent = `Poster ${kind} · ${S.piece.meta.title}`;
  ($('export-img') as HTMLImageElement).src = url;
  ($('export-open') as HTMLAnchorElement).href = url;
  d.showModal();
}

// ===================================================================== agent hooks
export const screenHooks = {
  /** A point on the artboard, in page px, for an artboard point given as fractions (0..1). */
  artboard(fx: number, fy: number) { const L = posterLayoutNow(), v = posterView(L), r = $('artboard').getBoundingClientRect(); return { x: Math.round(r.left + v.ox + fx * L.width * v.s), y: Math.round(r.top + v.oy + fy * L.height * v.s) }; },
  /** The centre of a channel's layer on the artboard. */
  layer(part: string) { const L = posterLayoutNow(), l = L.layers.find((x) => x.id === 'part:' + part); if (!l?.bounds) throw new Error('No layer ' + part); const b = l.bounds; return screenHooks.artboard((b.x + b.w / 2) / L.width, (b.y + b.h / 2) / L.height); },
  /** A point on the Poster or Video strip: row 'ruler' | 'sections' | 'own' at time t. */
  strip(row: string, t: number) { const cv = $(P.screen === 'video' ? 'v-strip' : 'p-strip'), a = P.screen === 'video' ? vAx : pAx, r = cv.getBoundingClientRect(); if (!a) throw new Error('No strip'); return { x: Math.round(r.left + a.X(t)), y: Math.round(r.top + ({ ruler: 9, sections: 29, own: 50, keys: 69 } as any)[row]) }; },
  posterSelection: () => posterSel(),
  rowLabels: () => posterLayoutNow().rows.map((r) => r.name ?? ''),
  posterLayout: () => { const L = posterLayoutNow(); return { width: L.width, height: L.height, rows: L.rows.map((r) => ({ start: r.start, end: r.end, name: r.name })), layers: L.layers.map((l) => ({ id: l.id, hidden: !!l.hidden, bounds: l.bounds })) }; },
  /** The artboard as drawn (no overlays when nothing is selected and t = 0), with its scale and corner. */
  posterCanvas: () => { const L = posterLayoutNow(), v = posterView(L); return { scale: v.s, ox: v.ox, oy: v.oy, w: Math.round(L.width * v.s), h: Math.round(L.height * v.s) }; },
  videoCanvas: () => { const cv = $('vcanvas') as HTMLCanvasElement, px = videoPx(); return { w: cv.width, h: cv.height, scale: cv.width / px.width, t: videoTime() }; },
  snapPiece: () => snap(),
};
