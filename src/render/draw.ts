/**
 * `drawScore`: the pure score painter shared by the player, the editor and export (PLAN.md §10).
 * No globals, no React: everything arrives as arguments. Layers, back to front:
 *
 *   1. background          2. octave grid (A lines labelled in Hz), pitch guides, bar grid
 *   3. moment/section markers
 *   4. glow, then the lines (past solid, future ghost, cut at the playhead; pulse hit marks)
 *   5. heads (dots, motion rings, Hz labels)
 *   6. playhead, vignette  7. HUD (chord, key, voices, time)
 *
 * The editor overlay (§11) is drawn by the app on top of this.
 */

import { activeAt, lifeAt, motionAt, pitchAt, segmentIndexAt } from '../core/query';
import { noteName } from '../core/scales';
import { hzOf } from '../core/tuning';
import type {
  CompiledScore,
  CompiledVoice,
  Life,
  MomentId,
  MomentSpan,
  Seconds,
} from '../core/types';
import { barGrid } from './bars';
import { cameraAt, cameraScore, pitchToY, timeToX } from './camera';
import { drawGhost, ghostOf, type Reach } from './ghost';
import { drawHud, hudBoxes, hudItems, hudMargin, hudRows, type HudPlacement } from './hud';
import { OPACITY_EPS, baseOpacityIn, breaksIn, opacityIn, pulseHits } from './level';
import { CutSink, outlineFrame, outlinePath } from './outline';
import { fillBackground } from './background';
import { stopsAt } from './colours';
import { blurInto, canFilter, layerFor } from './layer';
import { lineColor, pitchStops, strokeOf } from './palettes';
import { sampleInto, samples, stableScale, type Samples } from './sampling';
import { SvgContext } from './svg';
import {
  drawnLives,
  geometryAt,
  hasStrands,
  strandEvents,
  strandFrame,
  varyingRanges,
  widthUnits,
  type StrandFrame,
} from './strands';
import type { CameraState, MomentTimes, ScoreStyle, View } from './types';

/** A 2D context drawScore can paint on (a canvas, an offscreen canvas, or a test double). */
export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Default monospace stack, as in the prototype. */
export const DEFAULT_MONO = '"IBM Plex Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace';

/** Pixel spacing of glide samples. */
export const GLIDE_STEP_PX = 2;

/**
 * Chord error (semitones) allowed when sampling glides: under a third of a pixel. When the
 * paddings leave no plot (score ≲ 82 px with the HUD) px-per-semitone is ≤ 0; a negative
 * tolerance made every glide subdivide to the depth limit (≈ 4096 points per step, seconds per
 * frame). Taken on |px/semitone| (the plot is drawn mirrored then), and never below 1e-3.
 */
export function chordTolerance(view: View): number {
  const pxPerSemitone = Math.abs((view.height - view.padT - view.padB) / (view.pHi - view.pLo));
  const tol = 0.35 / pxPerSemitone;
  return tol > 1e-3 ? tol : 1e-3;
}
/** Pitches of the labelled grid lines: the A of each octave (A0 .. A7). */
const A_PITCHES = [21, 33, 45, 57, 69, 81, 93, 105];
/** Head dot and motion ring radii, px. */
const DOT_R = 2.6;
/** Opacity factor of unselected lines while a selection is highlighted. */
export const DIM_ALPHA = 0.3;
/** Line width of weight-1 lines, px. */
export const LINE_WIDTH = 1.5;
/** Line width of highlighted weight-1 segments, px. */
export const HIGHLIGHT_WIDTH = 2.75;
/** The dotted trace is checked for silence in steps of about this many px (at most 16). */
const TRACE_STEP_PX = 24;
const TRACE_STEPS_MAX = 16;
const RING_R = 6.5;

export { formatTime, keyName } from './hud';

/**
 * Where `drawScore` (or a poster) put each HUD readout for this style and view: the frame, its
 * margin and the boxes, layout px (the Export dialog's draggable overlay).
 */
export function hudPlacement(
  g: Ctx2D,
  compiled: CompiledScore,
  style: ScoreStyle,
  view: View,
): HudPlacement {
  const MONO = style.fontMono ?? DEFAULT_MONO;
  const items = hudItems(style);
  return {
    width: view.width,
    height: view.height,
    margin: hudMargin(view),
    boxes: hudBoxes(g as CanvasRenderingContext2D, compiled, style, view, MONO, items),
  };
}

/**
 * Per-frame switches read deep in the line painters (set at the top of drawScore, which is
 * synchronous): opacity by audible level and its floor (`minLineOpacity`), and the line widths scaled by `ScoreStyle.lineScale`.
 */
const F = { level: true, floor: 0, lw: LINE_WIDTH, hw: HIGHLIGHT_WIDTH, hitW: 1.75 };

interface Marker {
  id: MomentId;
  t: Seconds;
}

/** Markers in ascending time order, cached per `momentSpans` array and `markerTimes` object. */
const sortedMarkers = new WeakMap<readonly MomentSpan[], { times?: MomentTimes; out: Marker[] }>();
function markersByTime(spans: readonly MomentSpan[], times?: MomentTimes): Marker[] {
  const hit = sortedMarkers.get(spans);
  if (hit && hit.times === times) return hit.out;
  const out = spans
    .map((s) => ({ id: s.id, t: times?.[s.id] ?? s.start }))
    .sort((a, b) => a.t - b.t);
  sortedMarkers.set(spans, { times, out });
  return out;
}

/** The view `drawScore` resolves for these arguments (no drawing). */
export function scoreView(
  compiled: CompiledScore,
  camera: CameraState,
  style: ScoreStyle,
  t: Seconds,
  size: { width: number; height: number },
): View {
  const rows = hudRows(hudItems(style));
  const cv = cameraAt(
    cameraScore(compiled),
    camera,
    t,
    size,
    rows > 0 ? rows : style.reserveHud === true,
    style.hudExtra ?? 0,
  );
  return style.pads ? { ...cv, padT: style.pads.top, padB: style.pads.bottom } : cv;
}

/**
 * Paints one frame.
 *
 * @param ctx2d  context of a canvas whose pixel size is `size · dpr`
 * @param compiled the score (read through core/query only)
 * @param camera the user-controlled view (start, window); see `cameraAt` for the maths
 * @param style  theme tokens, colouring, ghost opacity, labels
 * @param t      playhead time in seconds
 * @param size   canvas size in CSS pixels
 * @param dpr    device pixel ratio; the context is set to scale by it
 * @param origin where the frame's top-left corner sits on the canvas, CSS px (poster rows). A
 *               dimmed future or a highlight composites its ghost layer there too; keep
 *               `origin · dpr` whole for a crisp composite.
 * @returns the resolved view (for hit-testing the same frame)
 */
export function drawScore(
  ctx2d: Ctx2D,
  compiled: CompiledScore,
  camera: CameraState,
  style: ScoreStyle,
  t: Seconds,
  size: { width: number; height: number },
  dpr: number,
  origin?: { x: number; y: number },
): View {
  const g = ctx2d as CanvasRenderingContext2D;
  const { width: W, height: H } = size;
  const C = style.tokens;
  const MONO = style.fontMono ?? DEFAULT_MONO;
  const items = hudItems(style);
  const rows = hudRows(items);
  const view = scoreView(compiled, camera, style, t, size);
  const { padT, padB } = view;
  const scale = style.lineScale ?? 1;
  F.level = style.levelOpacity !== false;
  F.floor = style.minLineOpacity ?? 0;
  F.lw = LINE_WIDTH * scale;
  F.hw = HIGHLIGHT_WIDTH * scale;
  F.hitW = HIT_WIDTH * scale;

  g.setTransform(dpr, 0, 0, dpr, origin ? origin.x * dpr : 0, origin ? origin.y * dpr : 0);
  DPR = dpr;
  SEAM_LAP = 2 / dpr;
  g.globalAlpha = 1;

  const P = style.paint;
  // 1. background
  fillBackground(g, C.paper, P, W, H);

  // 2. octave grid
  g.lineWidth = 1;
  g.font = `10px ${MONO}`;
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  const guideLabels = style.guideLabels !== false;
  for (const n of style.guides === false ? NO_PITCHES : A_PITCHES) {
    if (n < view.pLo || n > view.pHi) continue;
    const y = Math.round(pitchToY(view, n)) + 0.5;
    g.strokeStyle = P?.guides ?? C.rule;
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    g.stroke();
    if (!guideLabels) continue;
    g.fillStyle = P?.guides ?? C.ink2;
    g.globalAlpha = 0.75;
    g.fillText(
      `A${Math.floor(n / 12) - 1} ${hzOf(n, compiled.referenceHz).toFixed(0)} Hz`,
      6 + (style.axisInset ?? 0),
      y - 4,
    );
    g.globalAlpha = 1;
  }

  if (style.pitchGuides) drawPitchGuides(g, style, view, MONO, W);

  if (style.bars) drawBars(g, style.bars, view, C, style.aheadHidden === true, P?.beats);

  // 3. moment and section markers
  drawMarkers(g, compiled, style, view, MONO);

  // 4. lines (up to the composer's pen while Compose for me builds)
  const clip = style.reveal !== undefined && Number.isFinite(style.reveal);
  if (clip) {
    g.save();
    g.beginPath();
    g.rect(0, 0, Math.max(0, timeToX(view, style.reveal ?? 0)), H);
    g.clip();
  }
  const sf = strandFrame(compiled, view.pps, style.thickness === false);
  const glow = style.glow ?? 0;
  if (glow > 0 && style.pass !== 'lines')
    drawGlow(g, compiled, style, view, sf, dpr, Math.min(1, glow));
  if (style.pass === 'glow') {
    if (clip) g.restore();
    return view;
  }
  drawLines(g, compiled, style, view, sf, dpr);
  if (clip) g.restore();
  if (style.preview) drawPreview(g, style.preview.score, style.preview.from, style, view);

  // 5. heads
  const headA =
    style.heads === false ||
    (style.dots === false && style.rings === false && style.hzLabels === false)
      ? 0
      : 1;
  const xH = view.xHead;
  if (headA > 0.02 && xH > -RING_R && xH < W + RING_R) {
    drawHeads(g, compiled, style, view, headA, MONO, sf);
  }

  // 6. playhead (the editor layout draws a DOM one instead)
  if (style.playhead !== false) {
    g.strokeStyle = P?.playhead ?? C.rule;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(Math.round(xH) + 0.5, padT - 6);
    g.lineTo(Math.round(xH) + 0.5, H - padB + 6);
    g.stroke();
  }
  if (style.edgeFade) drawEdgeFade(g, style, C.paper, W, H);
  const vig = style.vignette ?? 0;
  if (vig > 0) drawVignette(g, W, H, Math.min(1, vig));

  // 7. HUD
  if (rows > 0) drawHud(g, compiled, style, view, MONO, items);
  return view;
}

/** Beat lines (faint) and bar lines (stronger) across the plot area; no allocation. */
function drawBars(
  g: CanvasRenderingContext2D,
  bars: { bpm?: number; meter?: number; every?: boolean },
  view: View,
  C: ScoreStyle['tokens'],
  aheadHidden: boolean,
  color?: string,
): void {
  const { beat, bar } = barGrid(bars.bpm, bars.meter, view.pps, bars.every === true);
  const { tL, padT, padB, height: H } = view;
  const tR = aheadHidden ? Math.min(view.tR, view.t) : view.tR;
  const y0 = padT - 6;
  const y1 = H - padB + 6;
  g.lineWidth = 1;
  for (let pass = 0; pass < 2; pass++) {
    const step = pass === 0 ? beat : bar;
    if (!(step > 0)) continue;
    // Beats: the faint rule; bars: the secondary ink, light.
    g.strokeStyle = color ?? (pass === 0 ? C.rule : C.ink2);
    g.globalAlpha = pass === 0 ? 0.6 : 0.3;
    g.beginPath();
    // None before 0: a camera that starts early shows blank paper there.
    for (let k = Math.max(0, Math.ceil(tL / step - 1e-9)); k * step <= tR + 1e-9; k++) {
      const t = k * step;
      // Beats under a bar line are left to the bar pass.
      if (pass === 0 && Math.abs(t / bar - Math.round(t / bar)) < 1e-6) continue;
      const x = Math.round(timeToX(view, t)) + 0.5;
      g.moveTo(x, y0);
      g.lineTo(x, y1);
    }
    g.stroke();
  }
  g.globalAlpha = 1;
}

function drawMarkers(
  g: CanvasRenderingContext2D,
  compiled: CompiledScore,
  style: ScoreStyle,
  view: View,
  MONO: string,
): void {
  const spans = compiled.momentSpans;
  const ticks = style.markers !== false;
  const sections = style.sections !== false;
  const sectionLines = style.sectionLines ?? sections;
  if (spans.length === 0 || !(ticks || sections || sectionLines)) return;
  const tMax = style.aheadHidden === true ? view.t : Infinity;
  const C = style.tokens;
  const { padT, padB, width: W, height: H } = view;
  const labels = style.labels;
  const labelY = padT * 0.45;
  g.font = `500 9.5px ${MONO}`;
  const ls = g as CanvasRenderingContext2D & { letterSpacing?: string };
  if ('letterSpacing' in g) ls.letterSpacing = '1px';
  g.lineWidth = 1;
  g.strokeStyle = style.paint?.markers ?? C.rule;
  g.fillStyle = style.paint?.labels ?? C.ink2;
  let lastEnd = -1e9;
  for (const s of markersByTime(spans, style.markerTimes)) {
    if (s.t > tMax) break;
    const x = Math.round(timeToX(view, s.t)) + 0.5;
    if (x > W + 1) break;
    if (x < -1) continue;
    const label = labels?.[s.id];
    if (label ? !(sections || sectionLines) : !ticks) continue;
    if (!label || sectionLines) {
      g.beginPath();
      if (label) {
        g.moveTo(x, labelY - 8);
        g.lineTo(x, H - padB + 6);
      } else {
        g.moveTo(x, padT - 8);
        g.lineTo(x, padT + 4);
      }
      g.stroke();
    }
    if (label && sections) {
      const text = label.toUpperCase();
      const w = g.measureText(text).width;
      if (x >= lastEnd + 8 && x + 4 + w < W) {
        g.fillText(text, x + 4, labelY);
        lastEnd = x + 4 + w;
      }
    }
  }
  if ('letterSpacing' in g) ls.letterSpacing = '0px';
}

/**
 * Stroke width of a line of weight `w` (revision 8, "Distinct notes": weight drawn as thickness):
 * `base`·√w, so area tracks loudness power; weight 1 is `base`, 8 about 2.8×. Clamped to
 * [WEIGHT_MIN, WEIGHT_MAX].
 */
export function weightWidth(w: number, base: number): number {
  return w === 1 ? base : base * widthUnits(w);
}

/** Opacity steps narrower than this count as a constant run. */
const OPACITY_FLAT = 1e-3;
/** An opacity ramp is filled in slices whose alpha differs by at most this. */
const ALPHA_STEP = 0.025;
const NO_RANGES: number[] = [];
/** The samples of the range being traced (one at a time). */
const PTS = samples();

// Scratch arrays of the outline path, grown as needed and reused across frames.
let SN = 0;
let ST = new Float64Array(0);
let SP = new Float64Array(0);
let SA = new Float64Array(0);
let SR = new Uint8Array(0);
let SX = new Float64Array(0);
let SY = new Float64Array(0);
let SU = new Float64Array(0);
let SNX = new Float64Array(0);
let SNY = new Float64Array(0);
let SH = new Float64Array(0);
// Slices of the outline: first and last point, alpha.
let LJ0 = new Int32Array(0);
let LJ1 = new Int32Array(0);
let LA = new Float64Array(0);
function grow(n: number): void {
  if (n <= ST.length) return;
  const m = Math.max(n, ST.length * 2, 256);
  const g2 = (a: Float64Array): Float64Array<ArrayBuffer> => {
    const b = new Float64Array(m);
    b.set(a);
    return b;
  };
  const r = new Uint8Array(m);
  r.set(SR);
  SR = r;
  ST = g2(ST);
  SP = g2(SP);
  SA = g2(SA);
  SX = new Float64Array(m);
  SY = new Float64Array(m);
  SU = new Float64Array(m);
  SNX = new Float64Array(m);
  SNY = new Float64Array(m);
  SH = new Float64Array(m);
  LJ0 = new Int32Array(m);
  LJ1 = new Int32Array(m);
  LA = new Float64Array(m);
}
/**
 * Appends a centre-line point (time, pitch) and the alpha of the interval ending at it, which is
 * part of an opacity ramp or not.
 */
function push(t: number, p: number, a: number, ramp: boolean): void {
  grow(SN + 1);
  ST[SN] = t;
  SP[SN] = p;
  SA[SN] = a;
  SR[SN] = ramp ? 1 : 0;
  SN++;
}

/**
 * Draws voice `v` over [a, b] at `base` width scaled by its weight and at `alpha` times its
 * audible level (revision 9, "Silent lines vanish"), with merges and splits drawn as strands and
 * ropes (strands.ts; owner 2026-11-21, "Thickness transitions"). A line whose width, place and
 * opacity never change is one stroke; any other is filled as a variable-width outline: one shape
 * per run of equal opacity, thin slices through an opacity ramp, straight ends where pieces meet
 * and round ends only at a line's true start and end (and at a and b).
 */
function traceWeighted(
  g: CanvasRenderingContext2D,
  view: View,
  v: CompiledVoice,
  a: Seconds,
  b: Seconds,
  base: number,
  alpha: number,
  maxStep: number,
  tolerance: number,
  sf: StrandFrame,
): void {
  const weighted = v.weight !== undefined && v.weight.length > 0 && !sf.flat;
  const strands = hasStrands(sf, v);
  const lives = drawnLives(sf, v);
  const O = F.level ? breaksIn(v, lives) : null;
  if (!weighted && !strands && !O) {
    g.globalAlpha = alpha * ALPHA_K;
    g.lineWidth = base;
    trace(g, view, sampleInto(PTS, v, a, b, maxStep, tolerance));
    return;
  }
  g.fillStyle = g.strokeStyle;
  const events = strandEvents(sf, v);
  const vary = weighted || strands ? varyingRanges(sf, v, a, b) : NO_RANGES;
  for (const l of lives) {
    const lo = l.born > a ? l.born : a;
    const hi = l.died !== undefined && l.died < b ? l.died : b;
    if (!(hi > lo)) continue;
    let p0 = lo;
    for (const e of events) {
      if (e <= lo + EVENT_EPS || e >= hi - EVENT_EPS) continue;
      tracePiece(g, view, v, lives, O, vary, p0, e, events, base, alpha, maxStep, tolerance, sf);
      p0 = e;
    }
    tracePiece(g, view, v, lives, O, vary, p0, hi, events, base, alpha, maxStep, tolerance, sf);
  }
}
const EVENT_EPS = 1e-6;
/** Device pixel ratio of the frame being drawn. */
let DPR = 1;
/** Multiplies every line alpha (the glow's passes drawn straight onto the target). */
let ALPHA_K = 1;
/** How far a piece reaches past a merge or split before the cut: two device px. */
let SEAM_LAP = 2;
/** Seam cuts; their round ends are flattened to within this many device px. */
const CUT = new CutSink();
const CUT_TOL = 0.05;

function isEvent(events: readonly number[], t: Seconds): boolean {
  for (const e of events) if (Math.abs(e - t) <= EVENT_EPS) return true;
  return false;
}

function inRanges(r: readonly number[], t: Seconds): boolean {
  for (let i = 0; i + 1 < r.length; i += 2) if (r[i] <= t && r[i + 1] >= t) return true;
  return false;
}

/** True when t is within `m` of one of the ranges `r`. */
function nearRanges(r: readonly number[], t: Seconds, m: Seconds): boolean {
  for (let i = 0; i + 1 < r.length; i += 2) if (r[i] - m <= t && r[i + 1] + m >= t) return true;
  return false;
}

function overlaps(r: readonly number[], t0: Seconds, t1: Seconds): boolean {
  for (let i = 0; i + 1 < r.length; i += 2) if (r[i] < t1 && r[i + 1] > t0) return true;
  return false;
}

/** One piece of one life with continuous geometry, [p0, p1]: sampled, then filled in slices. */
function tracePiece(
  g: CanvasRenderingContext2D,
  view: View,
  v: CompiledVoice,
  lives: readonly Life[],
  O: Float64Array | null,
  vary: readonly number[],
  p0: Seconds,
  p1: Seconds,
  events: readonly number[],
  base: number,
  alpha: number,
  maxStep: number,
  tolerance: number,
  sf: StrandFrame,
): void {
  SN = 0;
  // Sub-intervals between opacity breaks: constant opacity, or a ramp sampled densely.
  let c0 = p0;
  let i = O ? lowerBound(O, p0) : 0;
  for (;;) {
    let c1 = p1;
    while (O && i < O.length && O[i] <= c0) i++;
    if (O && i < O.length && O[i] < p1) c1 = O[i];
    let ramp = false;
    let o = alpha;
    if (O) {
      const e = (c1 - c0) * 1e-3;
      const o0 = opacityIn(v, lives, c0 + e, F.floor);
      ramp =
        Math.abs(opacityIn(v, lives, c1 - e, F.floor) - o0) > OPACITY_FLAT ||
        Math.abs(opacityIn(v, lives, (c0 + c1) / 2, F.floor) - o0) > OPACITY_FLAT;
      o = alpha * (ramp ? o0 : opacityIn(v, lives, (c0 + c1) / 2, F.floor));
    }
    const dense = ramp || overlaps(vary, c0, c1);
    const pts = sampleInto(PTS, v, c0, c1, maxStep, tolerance);
    let lastO = o;
    for (let k = 0; k < pts.n; k++) {
      const t = pts.t[k];
      const p = pts.p[k];
      if (p !== p) continue;
      if (SN > 0 && t <= ST[SN - 1]) continue; // the shared end of the previous sub-interval
      // Outside the varying ranges (and an opacity ramp) the dense points would be collinear,
      // at a constant width and alpha: the shape is the same without them.
      if (SN > 0 && dense && (ramp || overlaps(vary, ST[SN - 1] - maxStep, t + maxStep))) {
        const ta = ST[SN - 1];
        const pa = SP[SN - 1];
        const n = Math.ceil((t - ta) / maxStep);
        for (let j = 1; j < n; j++) {
          const tj = ta + ((t - ta) * j) / n;
          if (!ramp && !nearRanges(vary, tj, maxStep)) continue;
          const oj = ramp ? alpha * opacityIn(v, lives, tj, F.floor) : o;
          push(tj, pa + ((p - pa) * j) / n, ramp ? (lastO + oj) / 2 : o, ramp);
          lastO = oj;
        }
      }
      const ok = ramp
        ? alpha * opacityIn(v, lives, t < c1 ? t : c1 - (c1 - c0) * 1e-3, F.floor)
        : o;
      push(t, p, ramp ? (lastO + ok) / 2 : o, ramp);
      lastO = ok;
    }
    if (c1 >= p1) break;
    c0 = c1;
  }
  const n = SN;
  if (n < 2) return;
  const shaped = (v.weight !== undefined && !sf.flat) || hasStrands(sf, v);
  // Between varying ranges the geometry is constant (weights step only at piece ends): it is
  // evaluated once per such stretch.
  let cu = NaN;
  let coff = 0;
  for (let k = 0; k < n; k++) {
    const t = ST[k];
    let u = 1;
    let off = 0;
    if (shaped) {
      const side = k === 0 ? 1 : k === n - 1 ? -1 : 0;
      if (side !== 0 || inRanges(vary, t)) {
        const q = geometryAt(sf, v, t, side);
        u = q.u;
        off = q.off;
        cu = NaN; // a constant stretch after a varying one may differ from the one before
      } else {
        if (cu !== cu) {
          const q = geometryAt(sf, v, t);
          cu = q.u;
          coff = q.off;
        }
        u = cu;
        off = coff;
      }
    }
    SX[k] = timeToX(view, t);
    SY[k] = pitchToY(view, SP[k]) + off * base;
    SU[k] = u * base;
  }
  outlineFrame(SX, SY, SU, n, SNX, SNY, SH);
  const capStart = !isEvent(events, p0);
  const capEnd = !isEvent(events, p1);
  const minA = OPACITY_EPS * alpha;
  // Slices of near-equal alpha; SA[k] is the alpha of the interval ending at point k.
  let ns = 0;
  let j0 = 0;
  let sum = 0;
  let cnt = 0;
  for (let j = 1; j < n; j++) {
    sum += SA[j];
    cnt++;
    if (j < n - 1 && SR[j + 1] === SR[j0 + 1]) {
      const d = Math.abs(SA[j + 1] - SA[j0 + 1]);
      if (SR[j + 1] ? d <= ALPHA_STEP : d === 0) continue;
    }
    LJ0[ns] = j0;
    LJ1[ns] = j;
    LA[ns] = sum / cnt;
    ns++;
    j0 = j;
    sum = 0;
    cnt = 0;
  }
  // How far past a seam the shape is traced before the cut: beyond its half-width.
  let maxU = 0;
  for (let k = 0; k < n; k++) if (SU[k] > maxU) maxU = SU[k];
  const margin = maxU + 1;
  for (let i = 0; i < ns; i++) {
    const al = LA[i];
    if (al < minA) continue;
    const a0 = LJ0[i];
    const a1 = LJ1[i];
    const first = a0 === 0;
    const last = a1 === n - 1;
    // A seam: this slice meets a drawn neighbour slice, or the next piece at a merge or split.
    const seamL = first ? !capStart : LA[i - 1] >= minA;
    const seamR = last ? !capEnd : LA[i + 1] >= minA;
    g.globalAlpha = al * ALPHA_K;
    g.beginPath();
    if (!seamL && !seamR) {
      outlinePath(g, SX, SY, SNX, SNY, SH, a0, a1, capStart && first, capEnd && last);
      g.fill();
      continue;
    }
    // Seams are cut along device-pixel columns, the shape traced past them and cut there, so
    // neighbours tile exactly: anti-aliased ends side by side would leave hairline gaps. The cut
    // is the path's own edge, not a clip (see CutSink).
    const xa = seamL ? snap(SX[a0]) : -Infinity;
    const xb = seamR ? snap(SX[a1]) : Infinity;
    let k0 = a0;
    if (seamL) while (k0 > 0 && SX[k0] > xa - margin) k0--;
    let k1 = a1;
    if (seamR) while (k1 < n - 1 && SX[k1] < xb + margin) k1++;
    const e0 = seamL && k0 === 0 && !capStart ? SEAM_LAP : 0;
    const e1 = seamR && k1 === n - 1 && !capEnd ? SEAM_LAP : 0;
    CUT.reset(xa, xb, CUT_TOL / DPR);
    outlinePath(
      CUT,
      SX,
      SY,
      SNX,
      SNY,
      SH,
      k0,
      k1,
      capStart && k0 === 0,
      capEnd && k1 === n - 1,
      e0,
      e1,
    );
    CUT.emit(g);
    g.fill();
  }
}

/**
 * Saves `g` and, when x ∈ [x0, x1] leaves part of the view out, clips it to that (the view's
 * height); the caller restores.
 */
function clipX(g: CanvasRenderingContext2D, view: View, x0: number, x1: number): void {
  g.save();
  const a = Math.max(x0, 0);
  const b = Math.min(x1, view.width);
  if (a <= 0 && b >= view.width) return;
  g.beginPath();
  g.rect(a, 0, Math.max(0, b - a), view.height);
  g.clip();
}

/** x rounded to the device-pixel grid. */
function snap(x: number): number {
  return Math.round(x * DPR) / DPR;
}

/** First index i with xs[i] >= t. */
function lowerBound(xs: Float64Array, t: number): number {
  let lo = 0;
  let hi = xs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Opacity factor under which a selected or hovered line gets its dotted trace (editor). */
export const TRACE_BELOW = 0.25;
/** Opacity, width and dash of the dotted trace. */
export const TRACE_ALPHA = 0.55;
const TRACE_WIDTH = 1.25;
const TRACE_DASH = [1, 4];

/**
 * The editor's dotted trace (revision 9): where voice `v` is (nearly) silent over [a, b], a faint
 * dotted line, so a vanished line can still be found and selected.
 */
function traceSilent(
  g: CanvasRenderingContext2D,
  view: View,
  v: CompiledVoice,
  a: Seconds,
  b: Seconds,
  alpha: number,
  maxStep: number,
  tolerance: number,
  sf: StrandFrame,
): void {
  const lives = drawnLives(sf, v);
  const O = breaksIn(v, lives);
  if (!O || !(b > a)) return;
  const cuts = [a];
  for (let i = lowerBound(O, a); i < O.length && O[i] < b; i++) if (O[i] > a) cuts.push(O[i]);
  cuts.push(b);
  g.globalAlpha = alpha;
  g.lineWidth = TRACE_WIDTH;
  g.setLineDash(TRACE_DASH);
  for (let i = 0; i + 1 < cuts.length; i++) {
    const t0 = cuts[i];
    const t1 = cuts[i + 1];
    if (!(t1 > t0)) continue;
    // A ramp is split where it crosses TRACE_BELOW, in steps.
    const n = Math.min(
      TRACE_STEPS_MAX,
      Math.max(1, Math.ceil(((t1 - t0) * view.pps) / TRACE_STEP_PX)),
    );
    let runA = NaN;
    for (let k = 0; k <= n; k++) {
      const u0 = t0 + ((t1 - t0) * k) / n;
      const u1 = t0 + ((t1 - t0) * (k + 1)) / n;
      const silent = k < n && lifeSilent(v, lives, (u0 + u1) / 2);
      if (silent && runA !== runA) runA = u0;
      if (!silent && runA === runA) {
        trace(g, view, sampleInto(PTS, v, runA, u0, maxStep, tolerance), sf, v);
        runA = NaN;
      }
    }
  }
  g.setLineDash(NO_DASH);
}
const NO_DASH: number[] = [];

/** The voices a style draws: all, or those in `style.voices` (cached per set). */
const voiceLists = new WeakMap<ReadonlySet<number>, { of: CompiledScore; out: CompiledVoice[] }>();
function voicesOf(compiled: CompiledScore, style: ScoreStyle): readonly CompiledVoice[] {
  const only = style.voices;
  if (!only) return compiled.voices;
  const hit = voiceLists.get(only);
  if (hit && hit.of === compiled) return hit.out;
  const out = compiled.voices.filter((v) => only.has(v.index));
  voiceLists.set(only, { of: compiled, out });
  return out;
}
const NO_VOICES: readonly CompiledVoice[] = [];
const NO_PITCHES: readonly number[] = [];

/** True when v is alive at t but drawn below TRACE_BELOW. */
function lifeSilent(v: CompiledVoice, lives: readonly Life[], t: Seconds): boolean {
  if (!lifeAt(v, t)) return false;
  if (lives !== v.lives && !lives.some((l) => t >= l.born && (l.died === undefined || t < l.died)))
    return false;
  return opacityIn(v, lives, t) < TRACE_BELOW;
}

/**
 * Level changes of a selected level moment (it adds no segments): `v`'s first change that matches
 * a selected moment's span (start t, end t + over), or NaN. Level changes carry no moment id.
 */
function selectedLevelFrom(
  v: CompiledVoice,
  spans: readonly MomentSpan[],
  ids: ReadonlySet<MomentId>,
): Seconds {
  if (v.level.length === 0) return NaN;
  for (const s of spans) {
    if (!ids.has(s.id)) continue;
    for (const c of v.level) {
      if (Math.abs(c.t - s.start) < 1e-9 && Math.abs(c.t + c.over - s.end) < 1e-9) return c.t;
    }
  }
  return NaN;
}

/** The pitch colouring's vertical gradient on `g`, or null for the other colourings. */
function pitchGradient(g: Ctx2D, style: ScoreStyle, view: View): CanvasGradient | null {
  if (style.colors !== 'pitch') return null;
  const y0 = pitchToY(view, view.pLo);
  const y1 = pitchToY(view, view.pHi);
  const own = style.paint?.pitchStops;
  const hit = gradients.get(g);
  if (
    hit &&
    hit.y0 === y0 &&
    hit.y1 === y1 &&
    hit.dark === style.dark &&
    hit.oklch === style.oklch &&
    hit.own === own
  )
    return hit.gradient;
  const gradient = g.createLinearGradient(0, y0, 0, y1);
  if (own) own.forEach((c, i) => gradient.addColorStop(i / (own.length - 1), c));
  else for (const s of pitchStops(style.dark, style.oklch)) gradient.addColorStop(s.at, s.color);
  gradients.set(g, { y0, y1, dark: style.dark, oklch: style.oklch, own, gradient });
  return gradient;
}
/** The last pitch gradient made on each context (constant while the camera follows). */
const gradients = new WeakMap<
  Ctx2D,
  {
    y0: number;
    y1: number;
    dark: boolean;
    oklch: boolean;
    own: readonly string[] | undefined;
    gradient: CanvasGradient;
  }
>();

function drawLines(
  g: CanvasRenderingContext2D,
  compiled: CompiledScore,
  style: ScoreStyle,
  view: View,
  sf: StrandFrame,
  dpr: number,
): void {
  const { t, tL, tR, pps } = view;
  const maxStep = GLIDE_STEP_PX / pps;
  const tolerance = chordTolerance(view);
  stableScale(maxStep, tolerance);
  const ghost = style.futureOpacity > 0.01;
  const LW = F.lw;
  const HW = F.hw;
  g.lineWidth = LW;
  g.lineJoin = 'round';
  g.lineCap = 'round';

  const gradient = pitchGradient(g, style, view);

  const past = t > tL;
  const future = ghost && t < tR;
  const ids = style.highlight && style.highlight.size > 0 ? style.highlight : null;
  const lines =
    style.highlightVoices && style.highlightVoices.size > 0 ? style.highlightVoices : null;
  const hl: Highlight | null = ids || lines ? { ids: ids ?? NO_IDS, voices: lines } : null;
  const dim = hl ? DIM_ALPHA : 1;
  const voices = voicesOf(compiled, style);
  // A translucent future where strands overlap goes through the ghost layer.
  // (No layer for a hidden future, unless a highlight shows it.)
  const gh =
    t < tR && style.futureOpacity < 1 && (ghost || hl)
      ? // The whole pool: bundles index their members by pool index (a layer's subset crashed).
        ghostOf(g, compiled.voices, view, sf, hl ? HW : LW, dpr)
      : null;
  const ghGradient = gh ? pitchGradient(gh.layer.g, style, view) : null;
  const futureA = style.futureOpacity * dim;
  // The past and the future are cut at the playhead on a device-pixel edge, so no cap or seam
  // shows there: at the left edge of the canvas rule, or under the editor's DOM one (centred).
  const xHead = style.playhead === false ? view.xHead : Math.round(view.xHead);
  const xc = Math.round(xHead * dpr) / dpr;
  if (past) {
    clipX(g, view, -Infinity, xc);
    for (const v of voices) {
      if (v.segments.length === 0) continue;
      g.strokeStyle = strokeOf(style, gradient, v.index);
      traceWeighted(g, view, v, tL, Math.min(t, tR), LW, dim, maxStep, tolerance, sf);
    }
    g.restore();
  }
  if (future && !gh) {
    clipX(g, view, xc, Infinity);
    const a = Math.max(t, tL);
    for (const v of voices) {
      if (v.segments.length === 0) continue;
      g.strokeStyle = strokeOf(style, gradient, v.index);
      traceWeighted(g, view, v, a, tR, LW, futureA, maxStep, tolerance, sf);
    }
    g.restore();
  }
  if (future && gh) {
    const a0 = Math.max(t, tL);
    drawGhost(
      g,
      gh,
      voices,
      style,
      view,
      dpr,
      gradient,
      ghGradient,
      futureA,
      (ctx, v, al, lo, hi) => {
        const a = Math.max(a0, lo);
        const b = Math.min(tR, hi);
        if (b > a) traceWeighted(ctx, view, v, a, b, LW, al, maxStep, tolerance, sf);
      },
      reachOf(view, LW, maxStep, tolerance),
      xc,
    );
  }
  if (hl) {
    // Selected segments on top, thicker; the future part stays visible even with no ghost.
    const hlA = Math.max(style.futureOpacity, 0.6);
    const hg = hlA < 1 ? gh : null;
    clipX(g, view, -Infinity, xc);
    for (const v of voices) {
      if (v.segments.length === 0) continue;
      g.strokeStyle = strokeOf(style, gradient, v.index);
      forHighlighted(v, hl, tL, tR, (a, b) => {
        if (a < t) traceWeighted(g, view, v, a, Math.min(t, b), HW, 1, maxStep, tolerance, sf);
      });
    }
    g.restore();
    if (!hg) {
      clipX(g, view, xc, Infinity);
      for (const v of voices) {
        if (v.segments.length === 0) continue;
        g.strokeStyle = strokeOf(style, gradient, v.index);
        forHighlighted(v, hl, tL, tR, (a, b) => {
          if (b > t) traceWeighted(g, view, v, Math.max(t, a), b, HW, hlA, maxStep, tolerance, sf);
        });
      }
      g.restore();
    } else {
      drawGhost(
        g,
        hg,
        voices,
        style,
        view,
        dpr,
        gradient,
        ghGradient,
        hlA,
        (ctx, v, al, lo, hi) =>
          forHighlighted(v, hl, tL, tR, (a, b) => {
            const a1 = Math.max(t, a, lo);
            const b1 = Math.min(b, hi);
            if (b1 > a1) traceWeighted(ctx, view, v, a1, b1, HW, al, maxStep, tolerance, sf);
          }),
        reachOf(view, HW, maxStep, tolerance),
        xc,
      );
    }
  }
  // Pulse hit marks (revision 10), past at full strength, future at the ghost opacity.
  const ps = style.pulseStyle;
  for (const v of style.pulseMarks === false ? NO_VOICES : voices) {
    if (v.segments.length === 0 || !v.pulse) continue;
    g.strokeStyle = ps?.colour ?? strokeOf(style, gradient, v.index);
    if (past) drawHits(g, view, v, tL, Math.min(t, tR), dim, sf, ps);
    if (ghost && t < tR) drawHits(g, view, v, Math.max(t, tL), tR, futureA, sf, ps);
  }
  // Dotted traces of silent lines (editor): the selection's and the hovered voice's.
  const hv = style.traceVoice;
  if (style.traces && (hl || hv !== undefined)) {
    for (const v of compiled.voices) {
      if (v.segments.length === 0 || !breaksIn(v, drawnLives(sf, v))) continue;
      g.strokeStyle = strokeOf(style, gradient, v.index);
      if (v.index === hv || hl?.voices?.has(v.index)) {
        traceSilent(g, view, v, tL, tR, TRACE_ALPHA, maxStep, tolerance, sf);
        continue;
      }
      if (!hl) continue;
      const from = selectedLevelFrom(v, compiled.momentSpans, hl.ids);
      if (from === from)
        traceSilent(g, view, v, Math.max(from, tL), tR, TRACE_ALPHA, maxStep, tolerance, sf);
      forHighlighted(v, hl, tL, tR, (a, b) => {
        if (!(from <= a)) traceSilent(g, view, v, a, b, TRACE_ALPHA, maxStep, tolerance, sf);
      });
    }
  }
  g.globalAlpha = 1;
}

/** Hit mark (revision 10): a tick across the line, this many px each side of it at accent 1. */
export const HIT_HALF_PX = 5;
/** Hit mark stroke width, px. */
export const HIT_WIDTH = 1.75;
/** Hits closer than this (px) to the last mark drawn are skipped: dense pulses at Fit. */
const HIT_MIN_PX = 4;
/** A mark's alpha at accent 0 and 1, times the line's level and life. */
const HIT_ALPHA_LO = 0.4;

/**
 * Marks each pulse hit of `v` in [a, b) with a short tick across the line (PLAN.md §10,
 * revision 10): its length and alpha grow with the accent, its alpha follows the line's level and
 * life fades, and it widens with the line's weight. Hits come from a per-compile cache
 * (level.ts `pulseHits`); marks of equal alpha share one stroke.
 */
function drawHits(
  g: CanvasRenderingContext2D,
  view: View,
  v: CompiledVoice,
  a: Seconds,
  b: Seconds,
  alpha: number,
  sf: StrandFrame,
  ps?: ScoreStyle['pulseStyle'],
): void {
  const H = pulseHits(v);
  if (!H || !(b > a)) return;
  const n = H.length >> 1;
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (H[mid * 2] < a) lo = mid + 1;
    else hi = mid;
  }
  if (lo >= n || H[lo * 2] >= b) return;
  const lives = drawnLives(sf, v);
  const shaped = (v.weight !== undefined && v.weight.length > 0 && !sf.flat) || hasStrands(sf, v);
  const size = ps?.size ?? 1;
  const op = ps?.opacity ?? 1;
  g.lineWidth = F.hitW * (ps?.width ?? 1);
  g.lineCap = 'butt';
  let lastX = -Infinity;
  let pathA = -1;
  for (let i = lo; i < n; i++) {
    const t = H[i * 2];
    if (t >= b) break;
    const x = timeToX(view, t);
    if (x - lastX < HIT_MIN_PX) continue;
    const base = F.level ? baseOpacityIn(v, lives, t) : 1;
    const acc = H[i * 2 + 1];
    const al = alpha * base * (HIT_ALPHA_LO + (1 - HIT_ALPHA_LO) * acc) * op;
    if (al < OPACITY_EPS) continue;
    const p = pitchAt(v, t);
    if (p === null) continue;
    let y = pitchToY(view, p);
    let u = 1;
    if (shaped) {
      const q = geometryAt(sf, v, t, 1);
      y += q.off * F.lw;
      u = q.u;
    }
    const h = (HIT_HALF_PX * (0.6 + 0.4 * acc) + (u - 1) * F.lw * 0.5) * size;
    const qa = Math.round(al * 32) / 32;
    if (qa !== pathA) {
      if (pathA >= 0) g.stroke();
      g.globalAlpha = qa * ALPHA_K;
      g.beginPath();
      pathA = qa;
    }
    g.moveTo(x, y - h);
    g.lineTo(x, y + h);
    lastX = x;
  }
  if (pathA >= 0) g.stroke();
  g.lineCap = 'round';
}

/**
 * How far a line's drawing can reach from its centre line's pitch, in base widths: its strand
 * offset (|off| ≤ about 4.2) plus its half width at a mitred bend (≤ 2 × 2.2), with room to spare.
 */
const REACH_UNITS = 12;

/**
 * `Reach` for the ghost layer: voice v over [lo, hi] can reach y0..y1 when its sampled pitches,
 * widened by REACH_UNITS base widths and a pixel, overlap that band.
 */
function reachOf(view: View, base: number, maxStep: number, tolerance: number): Reach {
  const m = REACH_UNITS * base + 1;
  return (v, lo, hi, y0, y1) => {
    const pts = sampleInto(PTS, v, lo, hi, maxStep, tolerance);
    let pMin = Infinity;
    let pMax = -Infinity;
    for (let k = 0; k < pts.n; k++) {
      const p = pts.p[k];
      if (p !== p) continue;
      if (p < pMin) pMin = p;
      if (p > pMax) pMax = p;
    }
    if (!(pMax >= pMin)) return false;
    // Widened by the sampling tolerance (in pitch); a mirrored plot swaps the ends.
    const ya = pitchToY(view, pMax + tolerance);
    const yb = pitchToY(view, pMin - tolerance);
    return Math.max(ya, yb) + m >= y0 && Math.min(ya, yb) - m <= y1;
  };
}

/** Opacity of the preview's dashed lines. */
export const PREVIEW_ALPHA = 0.9;
/** Dash pattern of the preview's lines, px. */
const PREVIEW_DASH = [5, 4];

/** The preview score's lines from `from` to the right edge: dashed, in each voice's colour. */
function drawPreview(
  g: CanvasRenderingContext2D,
  score: CompiledScore,
  from: Seconds,
  style: ScoreStyle,
  view: View,
): void {
  const a = Math.max(from, view.tL);
  if (!(a < view.tR)) return;
  const maxStep = GLIDE_STEP_PX / view.pps;
  const tolerance = chordTolerance(view);
  const gradient = pitchGradient(g, style, view);
  g.save();
  g.setLineDash(PREVIEW_DASH);
  g.lineWidth = 2;
  g.globalAlpha = PREVIEW_ALPHA;
  for (const v of score.voices) {
    if (v.segments.length === 0) continue;
    g.strokeStyle = strokeOf(style, gradient, v.index);
    trace(g, view, sampleInto(PTS, v, a, view.tR, maxStep, tolerance));
  }
  g.restore();
}

/** What is highlighted: moments' segments, and whole lines (pool indices). */
interface Highlight {
  ids: ReadonlySet<MomentId>;
  voices: ReadonlySet<number> | null;
}
const NO_IDS: ReadonlySet<MomentId> = new Set();

/**
 * Calls `fn(a, b)` for each run of contiguous segments in `hl.ids` (every segment of a line in
 * `hl.voices`), clipped to [tL, tR].
 */
function forHighlighted(
  v: CompiledVoice,
  hl: Highlight,
  tL: Seconds,
  tR: Seconds,
  fn: (a: Seconds, b: Seconds) => void,
): void {
  const segs = v.segments;
  const whole = hl.voices?.has(v.index) ?? false;
  const ids = hl.ids;
  let a = NaN;
  let b = NaN;
  for (let i = Math.max(0, segmentIndexAt(v, tL)); i < segs.length; i++) {
    const s = segs[i];
    if (s.t0 >= tR) break;
    if (s.t1 <= tL) continue;
    if (!whole && (s.momentId === undefined || !ids.has(s.momentId))) continue;
    if (a === a && s.t0 === b) {
      b = s.t1;
      continue;
    }
    if (a === a) fn(Math.max(a, tL), Math.min(b, tR));
    a = s.t0;
    b = s.t1;
  }
  if (a === a) fn(Math.max(a, tL), Math.min(b, tR));
}

/**
 * Strokes sampled points as one path; a NaN pitch lifts the pen (gap between lives). With `sf` and
 * `v`, the points follow v's strand offsets (at the base line width).
 */
function trace(
  g: CanvasRenderingContext2D,
  view: View,
  pts: Samples,
  sf?: StrandFrame,
  v?: CompiledVoice,
): void {
  if (pts.n === 0) return;
  const shift = sf !== undefined && v !== undefined && hasStrands(sf, v);
  g.beginPath();
  let pen = false;
  for (let i = 0; i < pts.n; i++) {
    const p = pts.p[i];
    if (p !== p) {
      pen = false;
      continue;
    }
    const x = timeToX(view, pts.t[i]);
    let y = pitchToY(view, p);
    if (shift) y += geometryAt(sf, v, pts.t[i]).off * F.lw;
    if (pen) g.lineTo(x, y);
    else g.moveTo(x, y);
    pen = true;
  }
  g.stroke();
}

/** A head's halo (`ScoreStyle.halo`): discs of these radii × HALO_R, each at HALO_ALPHA. */
export const HALO_R = 9;
const HALO_DISCS = [1, 0.8, 0.62, 0.46, 0.32, 0.2] as const;
const HALO_ALPHA = 0.04;

function drawHeads(
  g: CanvasRenderingContext2D,
  compiled: CompiledScore,
  style: ScoreStyle,
  view: View,
  headA: number,
  MONO: string,
  sf: StrandFrame,
): void {
  const { t, xHead: x } = view;
  const P = style.paint;
  const own = P?.pitchStops;
  const stops = style.colors === 'pitch' ? pitchStops(style.dark, style.oklch) : null;
  const groups = new Map<number, { p: number; y: number }>();
  const dots = style.dots !== false;
  const rings = style.rings !== false;
  const halo = Math.min(1, Math.max(0, style.halo ?? 0));
  const only = style.voices;
  for (const i of activeAt(compiled, t)) {
    const v = compiled.voices[i];
    if (only && !only.has(i)) continue;
    const p = pitchAt(v, t);
    if (p === null) continue;
    const lives = drawnLives(sf, v);
    const op = F.level && breaksIn(v, lives) ? opacityIn(v, lives, t, F.floor) : 1;
    if (op < OPACITY_EPS) continue;
    let y = pitchToY(view, p);
    if (hasStrands(sf, v)) y += geometryAt(sf, v, t).off * F.lw;
    const mv = motionAt(v, t);
    let color =
      style.voiceColors?.[i] || (P?.voiceFirst && style.customColors?.[i]) || lineColor(style, i);
    if (color === null && stops) {
      const f = Math.min(1, Math.max(0, (p - view.pLo) / (view.pHi - view.pLo)));
      color = own ? stopsAt(own, f) : stops[Math.round(f * (stops.length - 1))].color;
    }
    color ??= style.tokens.ink;
    if (P?.heads) color = P.heads;
    if (halo > 0) {
      g.fillStyle = color;
      g.globalAlpha = HALO_ALPHA * halo * headA * Math.min(1, op);
      for (const k of HALO_DISCS) {
        g.beginPath();
        g.arc(x, y, HALO_R * k, 0, Math.PI * 2);
        g.fill();
      }
    }
    if (rings && mv > 0.03) {
      g.globalAlpha = headA * mv * op;
      g.strokeStyle = style.colors === 'ink' && !P?.heads ? style.tokens.accent : color;
      g.lineWidth = 1.2;
      g.beginPath();
      g.arc(x, y, RING_R, 0, Math.PI * 2);
      g.stroke();
    }
    if (dots) {
      g.globalAlpha = headA * op;
      g.fillStyle = color;
      g.beginPath();
      g.arc(x, y, DOT_R, 0, Math.PI * 2);
      g.fill();
    }
    const key = Math.round(p * 20);
    if (!groups.has(key)) groups.set(key, { p, y });
  }
  if (style.hzLabels === false) {
    g.globalAlpha = 1;
    return;
  }
  g.font = `10px ${MONO}`;
  g.fillStyle = P?.heads ?? style.tokens.ink2;
  g.globalAlpha = headA;
  g.textAlign = 'left';
  let lastY = -99;
  for (const gr of [...groups.values()].sort((a, b) => a.y - b.y)) {
    if (gr.y - lastY < 11) continue;
    const hz = hzOf(gr.p, compiled.referenceHz).toFixed(2);
    g.fillText(`${hz} Hz`, x + 11, gr.y + 3.5);
    lastY = gr.y;
  }
  g.globalAlpha = 1;
}

// ---------------------------------------------------------------------------------------------
// Ready for YouTube: pitch guides, glow, vignette (PLAN.md §12)
// ---------------------------------------------------------------------------------------------

/** Opacity of a pitch guide line and its label. */
export const PITCH_GUIDE_ALPHA = 0.55;

/** The name a pitch guide is labelled with: "E4", or "E4+25" off the semitone (cents). */
export function pitchGuideLabel(p: number): string {
  const n = Math.round(p);
  const cents = Math.round((p - n) * 100);
  return cents === 0 ? noteName(n) : `${noteName(n)}${cents > 0 ? '+' : ''}${cents}`;
}

/** Faint lines at the style's pitch guides, labels right-aligned above them. */
function drawPitchGuides(
  g: CanvasRenderingContext2D,
  style: ScoreStyle,
  view: View,
  MONO: string,
  W: number,
): void {
  const pg = style.pitchGuides;
  if (!pg) return;
  const col = style.paint?.guides ?? style.tokens.rule;
  const ink = style.paint?.guides ?? style.tokens.ink2;
  g.lineWidth = 1;
  g.font = `10px ${MONO}`;
  g.textBaseline = 'alphabetic';
  g.textAlign = 'right';
  for (const p of pg.pitches) {
    if (!Number.isFinite(p) || p < view.pLo || p > view.pHi) continue;
    const y = Math.round(pitchToY(view, p)) + 0.5;
    g.globalAlpha = PITCH_GUIDE_ALPHA;
    g.strokeStyle = col;
    g.setLineDash(GUIDE_DASH);
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    g.stroke();
    g.setLineDash(NO_DASH);
    if (pg.labels) {
      g.fillStyle = ink;
      g.fillText(pitchGuideLabel(p), W - Math.max(6, view.padR), y - 4);
    }
  }
  g.globalAlpha = 1;
  g.textAlign = 'left';
}
const GUIDE_DASH = [6, 4];

/**
 * Glow passes: blur radius (layout px) and the share of the glow amount each is composited at.
 */
export const GLOW_PASSES: readonly (readonly [number, number])[] = [
  [3, 0.85],
  [10, 0.75],
];
/** Pixel ratio of the glow's layers at most: the light is soft, so it is blurred small. */
const GLOW_DPR = 1.5;
/** The glow's traces are this many times the lines' width: blurred, a thin line all but fades. */
export const GLOW_WIDTH = 3;

/** The style the glow traces the lines with: the glow colour on every line, or the lines' own. */
function glowStyle(style: ScoreStyle): ScoreStyle {
  const c = style.paint?.glow;
  if (!c) return style;
  const gs: ScoreStyle = { ...style, colors: 'ink', lineInk: c };
  delete gs.customColors;
  delete gs.paint;
  return gs;
}

/**
 * The glow under the lines: the lines traced into a small layer, blurred (canvas `filter`, else
 * ring passes) and composited at `amount`. An `SvgContext` gets the same traces with an SVG blur;
 * a context with no layer (a test double) gets wide translucent strokes.
 */
function drawGlow(
  g: CanvasRenderingContext2D,
  compiled: CompiledScore,
  style: ScoreStyle,
  view: View,
  sf: StrandFrame,
  dpr: number,
  amount: number,
): void {
  const gs = glowStyle(style);
  const lwWas = F.lw;
  F.lw = lwWas * GLOW_WIDTH;
  try {
    drawGlowAt(g, compiled, gs, view, sf, dpr, amount, lwWas);
  } finally {
    F.lw = lwWas;
    ALPHA_K = 1;
  }
}

function drawGlowAt(
  g: CanvasRenderingContext2D,
  compiled: CompiledScore,
  gs: ScoreStyle,
  view: View,
  sf: StrandFrame,
  dpr: number,
  amount: number,
  lineWidth: number,
): void {
  if ((g as unknown) instanceof SvgContext) {
    for (const [r, share] of GLOW_PASSES) {
      g.filter = `blur(${r}px)`;
      ALPHA_K = amount * share;
      drawLines(g, compiled, gs, view, sf, dpr);
    }
    g.filter = 'none';
    return;
  }
  const cw = (g.canvas as { width?: number } | undefined)?.width ?? 0;
  const ch = (g.canvas as { height?: number } | undefined)?.height ?? 0;
  const k = Math.min(dpr, GLOW_DPR) / dpr;
  const lw = Math.ceil(cw * k);
  const lh = Math.ceil(ch * k);
  const src = lw > 0 && lh > 0 ? layerFor(g, 'glow', lw, lh) : null;
  const out = src ? layerFor(g, 'glow-out', lw, lh) : null;
  if (!src || !out) {
    for (const [r, share] of GLOW_PASSES) {
      F.lw = lineWidth + r * 1.5;
      ALPHA_K = amount * share * 0.3;
      drawLines(g, compiled, gs, view, sf, dpr);
    }
    return;
  }
  const m = g.getTransform();
  const L = src.g;
  L.setTransform(1, 0, 0, 1, 0, 0);
  L.globalAlpha = 1;
  L.globalCompositeOperation = 'source-over';
  L.clearRect(0, 0, src.canvas.width, src.canvas.height);
  L.setTransform(m.a * k, 0, 0, m.d * k, m.e * k, m.f * k);
  const dprWas = DPR;
  const lapWas = SEAM_LAP;
  DPR = dpr * k;
  SEAM_LAP = 2 / DPR;
  drawLines(L, compiled, gs, view, sf, dpr * k);
  DPR = dprWas;
  SEAM_LAP = lapWas;
  const filtered = canFilter(out.g);
  const tmp = filtered ? null : layerFor(g, 'glow-tmp', lw, lh);
  for (const [r, share] of GLOW_PASSES) {
    blurInto(out, src, tmp, lw, lh, r * dpr * k, filtered);
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = Math.min(1, amount * share);
    g.globalCompositeOperation = 'source-over';
    g.imageSmoothingEnabled = true;
    g.drawImage(out.canvas, 0, 0, lw, lh, 0, 0, lw / k, lh / k);
    g.restore();
  }
}

/**
 * `ScoreStyle.edgeFade`: the background's colour over the bands, opaque from `from` to the edge
 * and clear at `to`. Only on a flat background (theme paper or a solid colour).
 */
function drawEdgeFade(
  g: CanvasRenderingContext2D,
  style: ScoreStyle,
  paper: string,
  W: number,
  H: number,
): void {
  const bg = style.paint?.background;
  if (bg && bg.kind !== 'solid') return;
  const colour = bg?.kind === 'solid' ? bg.color : paper;
  if (colour === 'transparent') return;
  const f = style.edgeFade!;
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  for (const band of [f.top, f.bottom]) {
    if (!band || band.from === band.to) continue;
    const top = band === f.top;
    const grad = g.createLinearGradient(0, band.from, 0, band.to);
    grad.addColorStop(0, colour);
    grad.addColorStop(1, withAlpha0(colour));
    g.fillStyle = grad;
    g.fillRect(0, top ? 0 : band.to, W, top ? band.to : H - band.to);
  }
}

/** A colour at zero alpha (hex or rgb[a]; else transparent black). */
function withAlpha0(c: string): string {
  const h = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
  if (h) {
    const x = h[1].length === 3 ? [...h[1]].map((d) => d + d).join('') : h[1];
    const n = parseInt(x, 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, 0)`;
  }
  const m = /^rgba?\(([^,]+),([^,]+),([^,)]+)/i.exec(c);
  return m ? `rgba(${m[1].trim()}, ${m[2].trim()}, ${m[3].trim()}, 0)` : 'rgba(0, 0, 0, 0)';
}

/** Darkest the vignette makes a corner (at 100 %). */
export const VIGNETTE_MAX = 0.7;

/** Darkens the frame's edges: a radial gradient, clear inside 35 % of the half-diagonal. */
export function drawVignette(
  g: CanvasRenderingContext2D,
  W: number,
  H: number,
  amount: number,
): void {
  const r = Math.hypot(W, H) / 2;
  const grad = g.createRadialGradient(W / 2, H / 2, r * 0.35, W / 2, H / 2, r);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
  grad.addColorStop(0.5, `rgba(0, 0, 0, ${(amount * VIGNETTE_MAX * 0.3).toFixed(4)})`);
  grad.addColorStop(1, `rgba(0, 0, 0, ${(amount * VIGNETTE_MAX).toFixed(4)})`);
  g.globalAlpha = 1;
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
}
