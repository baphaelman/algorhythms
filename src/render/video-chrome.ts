/**
 * The video look (V-B, owner's pick 2026-12-03): One-row video frames a little brighter than
 * before, with room round the drawing, a soft halo on each sounding head, and an instrument
 * readout (a top bar: brand, title, time code; a bottom row: section, chord, key, lines). The
 * serif title block and the end card's title live in video.ts (they share the title card's type).
 * Pure layout and drawing; posters never use any of it.
 */

import { activeAt, chordAt, keyAt } from '../core/query';
import type { CompiledScore, Key, Seconds } from '../core/types';
import type { Ctx2D } from './draw';
import { DEFAULT_MONO } from './draw';
import { formatTime } from './hud';
import type { TimeSpan } from './section';
import type { CameraState, ScoreStyle } from './types';

/** What the video look needs beyond the frame options. */
export interface VideoChrome {
  /** The readout (top bar and bottom row). Off: the HUD readouts as before. */
  readout: boolean;
  /** The piece's name (top bar, end card title). */
  title: string;
  /** The piece's tempo, for the title block's spec line. */
  bpm?: number;
}

/**
 * A little brighter than the plain look (owner: "A is too bright, but you can make the existing
 * videos a little brighter"): a dimmed future lifted `ahead` of the way to full, lines `line`×
 * wider, glow (where there is some) lifted `glow` of the way to full, sounding lines at least `floor` bright, and a
 * faint halo on each sounding head. Applied over whatever the piece's Look says.
 */
export const VIDEO_LIFT = { ahead: 0.2, line: 1.25, glow: 0.25, floor: 0.35, halo: 1 } as const;

/** The camera's pitch range is this much taller, so lines never reach the readout. */
export const VIDEO_ROOM = 1.35;

/** The readout's type, layout px: small text (brand, title), time code, labels, values. */
export const READOUT_SMALL = 8.5;
export const READOUT_TIME = 10;
export const READOUT_LABEL = 7;
export const READOUT_VALUE = 10.5;
/** Letter-spacing of the tracked capitals, em. */
export const READOUT_TRACK = 0.16;
/** The readout fades in over this once the opening title has gone, s. */
export const READOUT_IN = 0.6;
/** A readout column narrower than this (layout px) puts the four readouts two by two. */
const MIN_COLUMN = 150;

/** A box, layout px. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The readout's places on a frame `W`×`H` layout px. Baselines; text is cut to its width. */
export interface ReadoutLayout {
  /** The margin in from every side. */
  m: number;
  brand: { x: number; y: number };
  /** The title: from `x`, at most `w` wide. */
  title: { x: number; y: number; w: number };
  /** The time code, right-aligned at `x`. */
  time: { x: number; y: number };
  /** The hairline under the top bar. */
  rule: number;
  /** The four readouts in order: label and value baselines, column left and width. */
  cells: { x: number; labelY: number; valueY: number; w: number }[];
  /** Two by two (narrow frames). */
  stacked: boolean;
  /** The top bar's and bottom row's extents (nothing of the plot goes there). */
  top: Box;
  bottom: Box;
}

/** The readout layout of a frame `W`×`H` layout px (`videoLayout`). */
export function readoutLayout(W: number, H: number): ReadoutLayout {
  const S = Math.min(W, H);
  const m = Math.round(0.04 * S * 10) / 10;
  const portrait = H > W;
  const y1 = m + READOUT_SMALL;
  const titleY = portrait ? y1 + 14 : y1;
  // The brand is ~11 capitals of the small type, tracked.
  const brandW = brandWidth();
  const timeW = 15 * 0.6 * READOUT_TIME;
  const titleX = portrait ? m : m + brandW + 3 * READOUT_SMALL;
  const titleW = portrait ? W - 2 * m : Math.max(0, W - m - timeW - 2 * READOUT_SMALL - titleX);
  const rule = titleY + 9;
  const colW4 = (W - 2 * m) / 4;
  const stacked = colW4 < MIN_COLUMN;
  const cols = stacked ? 2 : 4;
  const colW = (W - 2 * m) / cols;
  const lastValue = H - m - 3;
  const rowPitch = 28;
  const cells = [0, 1, 2, 3].map((i) => {
    const row = stacked ? Math.floor(i / 2) : 0;
    const valueY = stacked ? lastValue - rowPitch * (1 - row) : lastValue;
    return {
      x: m + (i % cols) * colW,
      labelY: valueY - READOUT_VALUE - 3,
      valueY,
      w: colW - READOUT_SMALL,
    };
  });
  const firstLabel = Math.min(...cells.map((c) => c.labelY));
  return {
    m,
    brand: { x: m, y: y1 },
    title: { x: titleX, y: titleY, w: titleW },
    time: { x: W - m, y: y1 + 0.5 },
    rule,
    cells,
    stacked,
    top: { x: 0, y: 0, w: W, h: rule + 1 },
    bottom: { x: 0, y: firstLabel - READOUT_LABEL, w: W, h: H - (firstLabel - READOUT_LABEL) },
  };
}

/** Tracked capitals' advance, px per character, at `px` (mono: 0.6 em plus the tracking). */
const tracked = (px: number) => (0.6 + READOUT_TRACK) * px;
const brandWidth = () => 'ALGORHYTHMS'.length * tracked(READOUT_SMALL);

/**
 * The title block's size (a share of the shorter side) and its spec line's, layout px. The block
 * sits bottom-left in the readout's place: its spec line on the bottom readouts' last baseline.
 */
export const BLOCK_TITLE_SIZE = 0.065;
export const BLOCK_SPEC_PX = 8.5;

/** The plot's top and bottom padding, layout px: clear of the readout and the title block. */
export function chromePads(
  W: number,
  H: number,
  readout: boolean,
): { top: number; bottom: number } {
  const r = readoutLayout(W, H);
  const gap = 0.035 * H;
  const S = Math.min(W, H);
  // The title block: from the cap top of its title to the bottom margin.
  const px = BLOCK_TITLE_SIZE * S;
  const block = r.m + 3 + 0.42 * px + 0.95 * BLOCK_SPEC_PX + 0.75 * px;
  const bottom = Math.max(r.bottom.h, block) + gap;
  const top = readout ? r.rule + gap : r.m + gap;
  return { top: round1(top), bottom: round1(bottom) };
}

const round1 = (x: number) => Math.round(x * 10) / 10;

/** `style` a little brighter (VIDEO_LIFT), with the video look's pads, halos and HUD. */
export function chromeStyle(style: ScoreStyle, W: number, H: number, readout: boolean): ScoreStyle {
  const s: ScoreStyle = { ...style };
  const fo = style.futureOpacity;
  if (fo > 0 && fo < 1) s.futureOpacity = fo + (1 - fo) * VIDEO_LIFT.ahead;
  s.lineScale = (style.lineScale ?? 1) * VIDEO_LIFT.line;
  // A touch more glow where there is some (none stays none: a glow pass on every video would
  // be a new look, and blurred pixels differ by a level or two between browser contexts).
  const g = style.glow ?? 0;
  if (g > 0) s.glow = g + (1 - g) * VIDEO_LIFT.glow;
  s.minLineOpacity = Math.max(style.minLineOpacity ?? 0, VIDEO_LIFT.floor);
  s.halo = VIDEO_LIFT.halo;
  // The playhead is the heads' line; the video look draws none (the switch still can).
  s.pads = chromePads(W, H, readout);
  // Lines that stray past the plot fade out before the readout and the title block.
  const r = readoutLayout(W, H);
  const bottomFrom = r.bottom.y - 2;
  s.edgeFade = {
    bottom: { from: bottomFrom, to: Math.min(H - s.pads.bottom, bottomFrom - 4) },
    ...(readout ? { top: { from: r.rule + 2, to: Math.max(s.pads.top, r.rule + 6) } } : {}),
  };
  // The readout replaces the HUD readouts.
  if (readout) {
    s.hud = false;
    delete s.hudLayout;
  }
  return s;
}

/** `cam` with its pitch range VIDEO_ROOM taller about its middle. */
export function roomy(cam: CameraState): CameraState {
  const r = cam.pitchRange;
  if (!r) return cam;
  const mid = (r[0] + r[1]) / 2;
  const half = ((r[1] - r[0]) / 2) * VIDEO_ROOM;
  return { ...cam, pitchRange: [mid - half, mid + half] };
}

// ---------------------------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------------------------

/** A key's name in capitals, spelled with ♭ and ♯: "E♭ LYDIAN". */
export function keySpelled(key: Key): string {
  const tonic = key.tonic[0] + key.tonic.slice(1).replace(/b/g, '♭').replace(/#/g, '♯');
  const scale = typeof key.scale === 'string' ? key.scale : (key.scale.name ?? 'custom');
  return `${tonic} ${scale.replace(/-/g, ' ').toUpperCase()}`;
}

/** The title block's spec line: "E♭ LYDIAN · 108 BPM · 26 LINES · 01:53". */
export function specLine(compiled: CompiledScore, span: TimeSpan, bpm?: number): string {
  const parts = [keySpelled(keyAt(compiled, span.start))];
  if (bpm !== undefined && Number.isFinite(bpm) && bpm > 0) parts.push(`${Math.round(bpm)} BPM`);
  const n = compiled.voices.length;
  parts.push(`${n} LINE${n === 1 ? '' : 'S'}`);
  parts.push(formatTime(span.end - span.start).replace(/\.\d$/, ''));
  return parts.join(' · ');
}

/** The section (latest labelled moment) at t, as the player labels it; '' before the first. */
export function sectionAt(compiled: CompiledScore, style: ScoreStyle, t: Seconds): string {
  const labels = style.labels;
  if (!labels) return '';
  let best = '';
  let at = -Infinity;
  for (const s of compiled.momentSpans) {
    const label = labels[s.id];
    if (!label) continue;
    const when = style.markerTimes?.[s.id] ?? s.start;
    if (when <= t + 1e-6 && when > at) {
      at = when;
      best = label;
    }
  }
  return best;
}

/** The four readouts at t: label and value. */
export function readoutValues(
  compiled: CompiledScore,
  style: ScoreStyle,
  t: Seconds,
): { label: string; value: string }[] {
  return [
    { label: 'SECTION', value: sectionAt(compiled, style, t).toUpperCase() || '—' },
    { label: 'CHORD', value: chordAt(compiled, t)?.label ?? '—' },
    { label: 'KEY', value: keySpelled(keyAt(compiled, t)) },
    { label: 'LINES', value: `${activeAt(compiled, t).length} / ${compiled.voices.length}` },
  ];
}

type G = CanvasRenderingContext2D & { letterSpacing?: string };

/** Text width with `track` px between characters. */
function widthOf(g: G, text: string, track: number): number {
  return g.measureText(text).width + track * text.length;
}

/** `text` cut with an ellipsis to fit `w` px. */
function fit(g: G, text: string, w: number, track = 0): string {
  if (widthOf(g, text, track) <= w) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (widthOf(g, text.slice(0, mid).trimEnd() + '…', track) <= w) lo = mid;
    else hi = mid - 1;
  }
  return lo === 0 ? '' : text.slice(0, lo).trimEnd() + '…';
}

function spaced(g: G, text: string, x: number, y: number, track: number): void {
  if ('letterSpacing' in g) g.letterSpacing = `${round2(track)}px`;
  g.fillText(text, x, y);
  if ('letterSpacing' in g) g.letterSpacing = '0px';
}

const round2 = (x: number) => Math.round(x * 100) / 100;

/**
 * Draws the readout at `alpha` on a canvas `dpr` px per layout px: the top bar (ALGORHYTHMS, the
 * title, the time code over the video's music), its hairline, and the four readouts. No fill:
 * the plot's pads keep the lines clear of it.
 */
export function drawReadout(
  ctx: Ctx2D,
  compiled: CompiledScore,
  style: ScoreStyle,
  layout: { width: number; height: number },
  dpr: number,
  chrome: VideoChrome,
  span: TimeSpan,
  t: Seconds,
  alpha: number,
): void {
  if (!(alpha > 0)) return;
  const g = ctx as G;
  const { width: W, height: H } = layout;
  const L = readoutLayout(W, H);
  const C = style.tokens;
  const P = style.paint;
  const mono = style.fontMono ?? DEFAULT_MONO;
  const ink = P?.hud ?? C.ink;
  const ink2 = P?.labels ?? C.ink2;
  const accent = P?.playhead ?? C.accent;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = alpha;
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  const track = (px: number) => READOUT_TRACK * px;
  // Top bar.
  g.font = `500 ${READOUT_SMALL}px ${mono}`;
  g.fillStyle = ink2;
  spaced(g, 'ALGORHYTHMS', L.brand.x, L.brand.y, track(READOUT_SMALL));
  g.font = `600 ${READOUT_SMALL}px ${mono}`;
  g.fillStyle = ink;
  const title = fit(g, chrome.title.toUpperCase(), L.title.w, track(READOUT_SMALL));
  if (title) spaced(g, title, L.title.x, L.title.y, track(READOUT_SMALL));
  g.font = `500 ${READOUT_TIME}px ${mono}`;
  g.textAlign = 'right';
  g.fillText(
    `${formatTime(t - span.start)} / ${formatTime(span.end - span.start)}`,
    L.time.x,
    L.time.y,
  );
  g.textAlign = 'left';
  g.strokeStyle = P?.guides ?? C.rule;
  g.lineWidth = 0.75;
  g.beginPath();
  g.moveTo(L.m, L.rule + 0.375);
  g.lineTo(W - L.m, L.rule + 0.375);
  g.stroke();
  // Bottom row.
  const values = readoutValues(compiled, style, t);
  values.forEach((r, i) => {
    const c = L.cells[i];
    g.font = `500 ${READOUT_LABEL}px ${mono}`;
    g.fillStyle = ink2;
    spaced(g, r.label, c.x, c.labelY, track(READOUT_LABEL));
    g.font = `500 ${READOUT_VALUE}px ${mono}`;
    g.fillStyle = r.label === 'CHORD' ? accent : ink;
    const v = fit(g, r.value, c.w);
    if (v) g.fillText(v, c.x, c.valueY);
  });
  g.globalAlpha = 1;
}
