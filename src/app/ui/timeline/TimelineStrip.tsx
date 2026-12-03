/**
 * The timeline strip (phase 2, prototype v9): one component on every screen. A canvas draws the
 * ruler band (bars or seconds, the range, key markers, then the sections held as blocks) and the
 * screen's own rows; DOM rows (`dom`) lie over their band for controls that need focus and labels.
 * The static picture is redrawn only when its inputs change; each frame blits it and draws the
 * playhead, reading the store directly (PLAN §11.3a: React stays off the per-frame path).
 *
 * Input shared by every screen: click the ruler to seek, drag across it to set the range (the
 * piece's loop region); click a section to seek to it and select it, drag a marker section to move
 * it; double-click the Sections row to name (or rename) a section there; hover shows a block's
 * full label in a tip.
 */

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { keyAt } from '../../../core/query';
import { keyLabel } from '../../music/theory';
import { edit } from '../../editor/history';
import { selectSection, useScreenSync } from '../../screen-sync';
import { currentTime, loopDraft, loopRegion, seekTo, setLoop, usePlayer } from '../../store';
import { hideTip, showTip } from '../kit';
import {
  beginLabels,
  drawGutter,
  drawPlayhead,
  drawRuler,
  drawSections,
  hitAt,
  readColors,
  type Hit,
  type KeyMark,
  type StripColors,
} from './draw';
import { linearAxis, snapTime, timeLabel, type Axis, type Tempo } from './layout';
import {
  moveSection,
  nameSection,
  sectionEdit,
  sectionsOf,
  tempoOf,
  type Section,
} from './sections';
import './timeline.css';

/** What a row draws with. */
export interface RowCtx {
  g: CanvasRenderingContext2D;
  k: StripColors;
  ax: Axis;
  y: number;
  h: number;
  hover: string | null;
  /** The axis end (seconds). */
  until: number;
  tempo: Tempo | null;
}

/** What a row's pointer handlers can do. */
export interface StripApi {
  ax: Axis;
  tempo: Tempo | null;
  seek: (t: number) => void;
  /** Follows the pointer until release (`moved`: past 3 px). x is canvas px. */
  capture: (move: (x: number) => void, up: (x: number, moved: boolean) => void) => void;
  redraw: () => void;
}

/** A screen's own row under the ruler band. */
export interface StripRow {
  id: string;
  height: number;
  /** Gutter label forms (drawn right-aligned in the gutter). */
  gutter?: readonly string[];
  /** Draws the row on the canvas; returns its hits. */
  draw?: (c: RowCtx) => Hit[];
  /** Controls over the row (DOM), placed on the axis. */
  dom?: (ax: Axis) => ReactNode;
  /** A pointer down on one of this row's hits; true when handled. */
  down?: (hit: Hit, e: PointerEvent, api: StripApi) => boolean;
}

/** The current compiled score (section edits read it for the Music model). */
const scoreNow = () => usePlayer.getState().compiled;

/** Ruler band heights (px): the ruler line and the sections row. */
export const BAND = { ruler: 13, sections: 15 } as const;
export const GUTTER = 76;
const GAP = 2;

/** The strip's own (canvas) state, for tests and agents: hits and axis as last drawn. */
export interface StripState {
  hits: Hit[];
  ax: Axis | null;
  rows: { id: string; y: number; h: number }[];
}
export const STRIPS: Record<string, StripState> = {};
// Tests and agents read where things are drawn (`window.__strips.poster.ax.X(t)`).
if (typeof window !== 'undefined')
  (window as unknown as { __strips: typeof STRIPS }).__strips = STRIPS;

function keyMarks(): KeyMark[] {
  const { piece, compiled } = usePlayer.getState();
  const tp = tempoOf(piece);
  const out: KeyMark[] = [];
  for (let i = 1; i < compiled.keys.length; i++) {
    const { t } = compiled.keys[i];
    const m = piece.moments.find((x) => x.type === 'key' && Math.abs(x.at - t) < 1e-6);
    out.push({
      t,
      id: m?.id ?? null,
      tip: `Key ${keyLabel(keyAt(compiled, t))} · ${timeLabel(t, tp)}`,
    });
  }
  return out;
}

/** The inline name field for a section, under the strip at x. */
function askName(host: HTMLElement, x: number, t: number, s?: Section): void {
  document.querySelector('.tl-secname')?.remove();
  const r = host.getBoundingClientRect();
  const inp = document.createElement('input');
  inp.className = 'tl-secname';
  inp.dataset.testid = 'section-name';
  inp.setAttribute('aria-label', 'Section name');
  const piece = usePlayer.getState().piece;
  inp.value = s ? (piece.moments.find((m) => m.id === s.ids[0])?.label ?? '') : '';
  inp.placeholder = 'Section name';
  inp.style.left = `${Math.max(4, Math.min(innerWidth - 200, r.left + x))}px`;
  inp.style.top = `${r.top + BAND.ruler + BAND.sections + 4}px`;
  document.body.appendChild(inp);
  inp.focus();
  inp.select();
  let done = false;
  const finish = (ok: boolean) => {
    if (done) return;
    done = true;
    const v = inp.value;
    inp.remove();
    if (!ok) return;
    const changed = edit(
      (p) => sectionEdit(p, scoreNow(), (mu) => nameSection(mu, t, v, s?.ids[0])),
      v.trim() ? 'Name section' : 'Remove section',
    );
    if (changed || s) selectSection(v.trim() ? t : null);
  };
  inp.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
  inp.addEventListener('blur', () => finish(true));
}

export function TimelineStrip({
  id,
  rows,
  time = currentTime,
  cover,
  label,
  testId,
  gutter = GUTTER,
}: {
  /** Names the strip in `STRIPS` and `DRAWN`. */
  id: string;
  rows: readonly StripRow[];
  /** The playhead's time each frame (default: the player's). */
  time?: () => number;
  /** What the screen's picture covers: the rest of the strip is dimmed. */
  cover?: { start: number; end: number } | null;
  label: string;
  testId?: string;
  gutter?: number;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const dirty = useRef(true);
  const hover = useRef<string | null>(null);
  const rowsRef = useRef(rows);
  const coverRef = useRef(cover);
  const timeRef = useRef(time);
  const state = useRef<StripState>({ hits: [], ax: null, rows: [] });
  const height = BAND.ruler + BAND.sections + rows.reduce((s, r) => s + GAP + r.height, 0) + GAP;

  // Any change to what is drawn (a render): redraw the static picture on the next frame.
  useLayoutEffect(() => {
    rowsRef.current = rows;
    coverRef.current = cover;
    timeRef.current = time;
    STRIPS[id] = state.current;
    dirty.current = true;
  });
  useEffect(() => {
    const mark = () => (dirty.current = true);
    const u1 = usePlayer.subscribe((s, p) => {
      if (s.piece !== p.piece || s.compiled !== p.compiled) mark();
    });
    const u2 = useScreenSync.subscribe(mark);
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', mark);
    const mo = new MutationObserver(mark);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      u1();
      u2();
      mq.removeEventListener('change', mark);
      mo.disconnect();
    };
  }, []);

  useLayoutEffect(() => {
    const el = wrap.current!;
    const ro = new ResizeObserver(() => {
      setWidth(el.clientWidth);
      dirty.current = true;
    });
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // The frame loop: static layer when dirty, then the playhead.
  useEffect(() => {
    const cv = canvas.current!;
    const layer = document.createElement('canvas');
    let raf = 0;
    let lastRange = '';
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const W = cv.parentElement!.clientWidth;
      const H = cv.parentElement!.clientHeight;
      const dpr = window.devicePixelRatio || 1;
      if (W < 20 || H < 4) return;
      const r = loopDraft.span ?? loopRegion();
      const rk = r ? `${r.start}|${r.end}|${loopDraft.span ? 1 : 0}` : '';
      if (rk !== lastRange) {
        lastRange = rk;
        dirty.current = true;
      }
      const pw = Math.round(W * dpr);
      const ph = Math.round(H * dpr);
      if (cv.width !== pw || cv.height !== ph) {
        cv.width = layer.width = pw;
        cv.height = layer.height = ph;
        cv.style.width = `${W}px`;
        cv.style.height = `${H}px`;
        dirty.current = true;
      }
      const g = cv.getContext('2d')!;
      if (dirty.current) {
        dirty.current = false;
        drawStatic(layer, W, H, dpr);
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, pw, ph);
      g.drawImage(layer, 0, 0);
      const ax = state.current.ax;
      if (ax) {
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        const x = ax.X(timeRef.current());
        if (x >= ax.x0 - 1 && x <= ax.x1 + 1) drawPlayhead(g, readColorsCached(cv), x, H);
      }
    };
    const drawStatic = (layer: HTMLCanvasElement, W: number, H: number, dpr: number) => {
      const { piece, compiled } = usePlayer.getState();
      const k = readColorsCached(cv, true);
      const g = layer.getContext('2d')!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = k.panel;
      g.fillRect(0, 0, W, H);
      beginLabels(id);
      const end = Math.max(1e-3, compiled.duration);
      const ax = linearAxis(end, gutter, W - 8);
      const tempo = tempoOf(piece);
      const hits: Hit[] = [];
      const range = loopDraft.span ?? loopRegion();
      hits.push(
        ...drawRuler(g, k, ax, 0, BAND.ruler, {
          end,
          tempo,
          range: range ? { start: range.start, end: range.end, live: !!loopDraft.span } : null,
          keys: keyMarks(),
          hover: hover.current,
        }),
      );
      hits.push(
        ...drawSections(g, k, ax, BAND.ruler, BAND.sections, sectionsOf(piece, compiled), {
          until: end,
          tempo,
          selected: useScreenSync.getState().section,
          hover: hover.current,
        }),
      );
      const placed: StripState['rows'] = [];
      let y = BAND.ruler + BAND.sections + GAP;
      for (const row of rowsRef.current) {
        g.fillStyle = k.paper;
        g.fillRect(ax.x0, y, ax.x1 - ax.x0, row.height);
        if (row.gutter) drawGutter(g, row.gutter, 2, ax.x0 - 8, y + row.height / 2, k.ink2);
        if (row.draw) {
          for (const h of row.draw({
            g,
            k,
            ax,
            y,
            h: row.height,
            hover: hover.current,
            until: end,
            tempo,
          })) {
            hits.push({ ...h, data: { row: row.id, hit: h.data } });
          }
        }
        placed.push({ id: row.id, y, h: row.height });
        y += row.height + GAP;
      }
      const c = coverRef.current;
      if (c) {
        g.fillStyle = k.panel;
        g.globalAlpha = 0.55;
        g.fillRect(ax.x0, BAND.ruler, Math.max(0, ax.X(c.start) - ax.x0), H - BAND.ruler);
        g.fillRect(ax.X(c.end), BAND.ruler, Math.max(0, ax.x1 - ax.X(c.end)), H - BAND.ruler);
        g.globalAlpha = 1;
      }
      // The piece's end on the ruler.
      g.fillStyle = k.accent;
      g.fillRect(ax.X(end) - 1, 0, 2, BAND.ruler);
      state.current.hits = hits;
      state.current.ax = ax;
      state.current.rows = placed;
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [id, gutter]);

  // Pointer input.
  useEffect(() => {
    const cv = canvas.current!;
    const redraw = () => (dirty.current = true);
    const seek = (t: number) =>
      seekTo(Math.max(0, Math.min(usePlayer.getState().compiled.duration, t)));
    const down = (e: PointerEvent) => {
      const { hits, ax } = state.current;
      const h = hitAt(hits, e.offsetX, e.offsetY);
      if (!h || !ax || e.button !== 0) return;
      hideTip();
      const tempo = tempoOf(usePlayer.getState().piece);
      const snap = (t: number) => (e.altKey ? Math.max(0, t) : snapTime(t, tempo));
      const capture: StripApi['capture'] = (move, up) => {
        cv.setPointerCapture(e.pointerId);
        let moved = false;
        const mv = (ev: PointerEvent) => {
          if (Math.abs(ev.clientX - e.clientX) > 3) moved = true;
          if (moved) move(ev.offsetX);
        };
        const u = (ev: PointerEvent) => {
          cv.removeEventListener('pointermove', mv);
          cv.removeEventListener('pointerup', u);
          cv.removeEventListener('pointercancel', u);
          up(ev.offsetX, moved);
          redraw();
        };
        cv.addEventListener('pointermove', mv);
        cv.addEventListener('pointerup', u);
        cv.addEventListener('pointercancel', u);
      };
      const api: StripApi = { ax, tempo, seek, capture, redraw };
      const own = h.data as { row?: string; hit?: unknown } | undefined;
      if (own?.row !== undefined) {
        const row = rowsRef.current.find((r) => r.id === own.row);
        if (row?.down?.({ ...h, data: own.hit }, e, api)) e.preventDefault();
        return;
      }
      e.preventDefault();
      switch (h.kind) {
        case 'ruler': {
          const a = snap(ax.T(e.offsetX));
          capture(
            (x) => {
              const b = snap(ax.T(x));
              loopDraft.span =
                Math.abs(x - ax.X(a)) > 4 && a !== b
                  ? { start: Math.min(a, b), end: Math.max(a, b) }
                  : null;
            },
            (x, moved) => {
              const span = loopDraft.span;
              loopDraft.span = null;
              if (!moved || !span) seek(ax.T(x));
              else setLoop(span);
            },
          );
          return;
        }
        case 'key':
          seek((h.data as KeyMark).t);
          return;
        case 'sections':
          selectSection(null);
          seek(ax.T(e.offsetX));
          return;
        case 'section': {
          const s = h.data as Section;
          selectSection(s.at);
          if (!s.marker) {
            seek(s.at);
            return;
          }
          let to = s.at;
          capture(
            (x) => {
              to = snap(ax.T(x));
              selectSection(to);
            },
            (_x, moved) => {
              if (!moved || Math.abs(to - s.at) < 1e-3) {
                selectSection(s.at);
                seek(s.at);
                return;
              }
              edit(
                (p) => sectionEdit(p, scoreNow(), (mu) => moveSection(mu, s.at, to)),
                'Move section',
              );
            },
          );
          return;
        }
      }
    };
    const move = (e: PointerEvent) => {
      if (e.buttons) {
        hideTip();
        return;
      }
      const h = hitAt(state.current.hits, e.offsetX, e.offsetY);
      cv.style.cursor = h?.cursor ?? '';
      if (h?.tip) showTip(h.tip, e.clientX, e.clientY);
      else hideTip();
      const hk = h?.hk ?? null;
      if (hk !== hover.current) {
        hover.current = hk;
        dirty.current = true;
      }
    };
    const leave = () => {
      hideTip();
      if (hover.current) {
        hover.current = null;
        dirty.current = true;
      }
    };
    const dbl = (e: MouseEvent) => {
      const { hits, ax } = state.current;
      const h = hitAt(hits, e.offsetX, e.offsetY);
      if (!h || !ax) return;
      const tempo = tempoOf(usePlayer.getState().piece);
      const t = e.altKey ? ax.T(e.offsetX) : snapTime(ax.T(e.offsetX), tempo);
      if (h.kind === 'section') {
        const s = h.data as Section & { labelEnd: number };
        if (e.offsetX <= s.labelEnd || Math.abs(t - s.at) < 1e-3) askName(cv, ax.X(s.at), s.at, s);
        else askName(cv, ax.X(t), t);
      } else if (h.kind === 'sections') askName(cv, ax.X(t), t);
    };
    cv.addEventListener('pointerdown', down);
    cv.addEventListener('pointermove', move);
    cv.addEventListener('pointerleave', leave);
    cv.addEventListener('dblclick', dbl);
    return () => {
      cv.removeEventListener('pointerdown', down);
      cv.removeEventListener('pointermove', move);
      cv.removeEventListener('pointerleave', leave);
      cv.removeEventListener('dblclick', dbl);
    };
  }, []);

  // DOM rows, laid over their bands on the same axis.
  const ax =
    width > 0
      ? linearAxis(Math.max(1e-3, usePlayer.getState().compiled.duration), gutter, width - 8)
      : null;
  usePlayer((s) => s.compiled.duration);
  let y = BAND.ruler + BAND.sections + GAP;
  const doms: ReactNode[] = [];
  for (const r of rows) {
    if (r.dom && ax) {
      doms.push(
        <div key={r.id} className="tl-dom" data-row={r.id} style={{ top: y, height: r.height }}>
          {r.dom(ax)}
        </div>,
      );
    }
    y += r.height + GAP;
  }

  return (
    <div className="tl-strip" ref={wrap} style={{ height }} data-testid={testId} data-strip={id}>
      <canvas ref={canvas} aria-label={label} role="img" />
      {doms}
    </div>
  );
}

const colorCache = new WeakMap<Element, { k: StripColors; at: number }>();
/** The tokens, re-read at most every 500 ms (or now with `fresh`): a theme change redraws. */
function readColorsCached(el: Element, fresh = false): StripColors {
  const c = colorCache.get(el);
  const now = performance.now();
  if (c && !fresh && now - c.at < 500) return c.k;
  const k = readColors(el);
  colorCache.set(el, { k, at: now });
  return k;
}
