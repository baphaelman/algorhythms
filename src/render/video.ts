/**
 * Video frames (PLAN.md §12 "Video export", revision 11): sizes, a camera that is a pure function
 * of time, the video's `ScoreStyle`, and `drawVideoFrame` for frame k at t = k / fps. No encoding
 * here; DOM-free apart from the context it is handed.
 *
 * Layout scale: a frame is drawn by `drawScore` at a fixed CSS-like layout size (`videoLayout`)
 * with the pixel ratio making up the rest, so the HUD, labels, dots and lines keep the player's
 * proportions and 720p is the same picture as 1080p, only smaller.
 */

import type {
  CameraFrame,
  CameraKey,
  CompiledScore,
  LineColors,
  MomentId,
  Piece,
  PosterCameraKey,
  RowBreak,
  Seconds,
} from '../core/types';
import {
  DEFAULT_FUTURE_OPACITY,
  MIN_WINDOW,
  followStart,
  pitchExtent,
  pitchExtentIn,
  pitchToY,
} from './camera';
import { cameraPathAt } from './camera-path';
import { backgroundColour } from './background';
import { DEFAULT_MONO, drawScore, scoreView, type Ctx2D } from './draw';
import { pitchAt } from '../core/query';
import { layerFor } from './layer';
import { DEFAULT_HUD } from './hud';
import { PLAYER_LOOK, lookStyle, type Look } from './look';
import type { PosterLayout } from './poster-layout';
import {
  drawPosterEndCard,
  drawPosterEndZoom,
  drawPosterFrame,
  drawRowTravellers,
  rowStyle,
} from './poster-video';
import type { TimeSpan } from './section';
import type { CameraState, MomentLabels, MomentTimes, ScoreStyle, View } from './types';
import {
  BLOCK_SPEC_PX,
  BLOCK_TITLE_SIZE,
  READOUT_IN,
  READOUT_TRACK,
  drawReadout,
  readoutLayout,
  roomy,
  specLine,
  type VideoChrome,
} from './video-chrome';

export type VideoAspect = '16:9' | '9:16' | '1:1';
/** The frame's short side, px (§12: 1440 and 2160 = 4K added in M11). */
export type VideoSize = '720' | '1080' | '1440' | '2160';
/**
 * `keys`: the piece's camera path (`VideoCameraOptions.keys`, M11.5); `auto`: the same, with keys
 * made from the piece (auto-camera.ts; the app's `frameOptions` passes them).
 */
export type VideoCameraMode = 'follow' | 'whole' | 'keys' | 'auto';

/**
 * Output pixel size: the short side is the size class (1080-class 1920×1080, 1080×1920, 1080×1080;
 * 720, 1440 and 2160 likewise).
 */
export function videoSize(aspect: VideoAspect, size: VideoSize): { width: number; height: number } {
  const s = Number(size);
  const long = (s * 16) / 9;
  if (aspect === '16:9') return { width: long, height: s };
  if (aspect === '9:16') return { width: s, height: long };
  return { width: s, height: s };
}

/**
 * Layout width (CSS px) per aspect: 16:9 is drawn as an 853×480 player (2.25× at 1080p), 9:16 as
 * 400×711 (2.7×) and 1:1 as 440×440 (2.45×), so text stays legible on a phone in the narrow ones.
 */
const LAYOUT_W: Record<VideoAspect, number> = { '16:9': 2560 / 3, '9:16': 400, '1:1': 440 };

/** Width / height of each aspect (a camera key's window is measured at 16:9; camera-path.ts). */
export const VIDEO_RATIO: Record<VideoAspect, number> = {
  '16:9': 16 / 9,
  '9:16': 9 / 16,
  '1:1': 1,
};

/** The layout size and pixel ratio a frame of this aspect and size is drawn at. */
export function videoLayout(
  aspect: VideoAspect,
  size: VideoSize,
): { width: number; height: number; dpr: number } {
  const px = videoSize(aspect, size);
  const dpr = px.width / LAYOUT_W[aspect];
  return { width: px.width / dpr, height: px.height / dpr, dpr };
}

/**
 * Follow window for `aspect`, from the window the user sees at 16:9: the same layout px per
 * second, so a narrower frame shows less time (9:16 ≈ 0.47×, 1:1 ≈ 0.52×), at least MIN_WINDOW.
 */
export function videoWindow(window: Seconds, aspect: VideoAspect): Seconds {
  return Math.max(MIN_WINDOW, (window * LAYOUT_W[aspect]) / LAYOUT_W['16:9']);
}

/**
 * The 16:9-equivalent window (what `videoWindow` and `VideoCameraOptions.window` take) for a
 * frame of `aspect` that shows `shown` seconds; inverse of `videoWindow` above MIN_WINDOW.
 */
export function videoWindowAt16x9(shown: Seconds, aspect: VideoAspect): Seconds {
  return (shown * LAYOUT_W['16:9']) / LAYOUT_W[aspect];
}

export interface VideoCameraOptions {
  aspect: VideoAspect;
  /** Follow: the editor's zoom window (s), as seen at 16:9; scaled by `videoWindow`. */
  window?: Seconds;
  /** Pitch range for the whole video; default the piece's used range, padded (`pitchExtent`). */
  pitchRange?: [number, number];
  /** Follow: the playhead's place across the frame, 0..1. @default SMOOTH_X (0.35) */
  followAt?: number;
  /**
   * The section the video shows (§12 rev 15); absent = the whole piece. Whole fits it; Follow
   * stays inside it, as it stays inside the piece.
   */
  section?: TimeSpan;
  /** `keys`/`auto`: the camera keys (`cameraPathAt`, windows at 16:9); none = Follow. */
  keys?: readonly CameraKey[];
}

/** The span a video shows: its section clipped to the piece, else [0, duration]. */
export function videoSpan(duration: Seconds, section?: TimeSpan): TimeSpan {
  const D = Math.max(0, duration);
  if (!section) return { start: 0, end: D };
  const start = Math.min(Math.max(0, section.start), D);
  return { start, end: Math.min(Math.max(start, section.end), D) };
}

/**
 * The camera at time t, from t alone (no state between frames). Follow: Smooth follow, the
 * playhead at `followAt` (35 %) with `start` in [0, duration − window]. Whole: the piece fitted. The vertical
 * framing is the same for every frame. Keys (and Auto): the camera path at t (`cameraPathAt`
 * at the frame's aspect; the start may be < 0; window and pitch from the keys, a `pitchRange`
 * option ignored); without keys, Follow.
 */
export function videoCamera(
  mode: VideoCameraMode,
  compiled: CompiledScore,
  t: Seconds,
  opts: VideoCameraOptions,
): CameraState {
  if ((mode === 'keys' || mode === 'auto') && opts.keys) {
    const cam = cameraPathAt(opts.keys, t, VIDEO_RATIO[opts.aspect]);
    if (cam) return cam;
  }
  const span = videoSpan(compiled.duration, opts.section);
  const a = span.start;
  const D = Math.max(span.end - a, 1e-6);
  const pitchRange = opts.pitchRange ?? pitchExtent(compiled);
  const whole = Math.max(MIN_WINDOW, D);
  if (mode === 'whole' || opts.window === undefined) return { start: a, window: whole, pitchRange };
  const window = Math.min(whole, videoWindow(opts.window, opts.aspect));
  const tc = Math.min(Math.max(t - a, 0), D);
  const f = opts.followAt;
  if (f === undefined || !Number.isFinite(f)) {
    return { start: a + followStart('smooth', 0, tc, window, D), window, pitchRange };
  }
  const x = Math.min(1, Math.max(0, f));
  const start = Math.min(Math.max(0, D - window), Math.max(0, tc - x * window));
  return { start: a + start, window, pitchRange };
}

export interface VideoStyleOptions {
  /**
   * The export Look (§12 "Export look"); replaces theme, hud, thickness, colors and
   * futureOpacity below. `transparent` is ignored (video has no alpha).
   */
  look?: Look;
  theme: 'light' | 'dark';
  /** @default true */
  hud?: boolean;
  /** Weight drawn as thickness, with strands and ropes; false: equal-width lines. @default true */
  thickness?: boolean;
  /** @default 'pitch' */
  colors?: LineColors;
  /** OKLCH colours (see `supportsOklch`). @default true */
  oklch?: boolean;
  customColors?: readonly (string | undefined)[];
  /** @default DEFAULT_FUTURE_OPACITY (0.35) */
  futureOpacity?: number;
  /** Section labels and marker times, as the player shows them (`videoMarkers`). */
  labels?: MomentLabels;
  markerTimes?: MomentTimes;
  fontMono?: string;
  /** With a Look: the piece's tempo and meter (beats) and name (the `title` readout). */
  bpm?: number;
  meter?: number;
  pieceName?: string;
}

/** The player's section labels (labelled moments) and marker times (`moment.at`) of a piece. */
export function videoMarkers(piece: Pick<Piece, 'moments'>): {
  labels: MomentLabels;
  markerTimes: MomentTimes;
} {
  const labels: Record<MomentId, string> = {};
  const markerTimes: Record<MomentId, Seconds> = {};
  for (const m of piece.moments) {
    if (m.label) labels[m.id] = m.label;
    markerTimes[m.id] = m.at;
  }
  return { labels, markerTimes };
}

/**
 * The video's ScoreStyle: a Look (default: the player's, from the options' theme, hud,
 * thickness, colors and futureOpacity), heads and the canvas playhead on, no editor overlays.
 */
export function videoStyle(o: VideoStyleOptions): ScoreStyle {
  const look: Look = o.look
    ? { ...o.look, transparent: false }
    : {
        ...PLAYER_LOOK,
        theme: o.theme,
        hud: o.hud === false ? [] : DEFAULT_HUD,
        thickness: o.thickness ?? true,
        colors: o.colors ?? 'pitch',
        futureOpacity: o.futureOpacity ?? DEFAULT_FUTURE_OPACITY,
      };
  return lookStyle(look, {
    oklch: o.oklch ?? true,
    ...(o.customColors ? { customColors: o.customColors } : {}),
    ...(o.labels ? { labels: o.labels } : {}),
    ...(o.markerTimes ? { markerTimes: o.markerTimes } : {}),
    ...(o.fontMono ? { fontMono: o.fontMono } : {}),
    ...(o.bpm !== undefined ? { bpm: o.bpm } : {}),
    ...(o.meter !== undefined ? { meter: o.meter } : {}),
    ...(o.pieceName !== undefined ? { pieceName: o.pieceName } : {}),
  });
}

/**
 * Frames in a video `durationSeconds` long (the WAV export's length, frames / sample rate):
 * enough to cover it, so the video ends within one frame after the audio. At least 1.
 */
export function videoFrameCount(durationSeconds: Seconds, fps: number): number {
  if (!(durationSeconds > 0) || !(fps > 0)) return 1;
  return Math.max(1, Math.ceil(durationSeconds * fps - 1e-6));
}

/**
 * Score time of frame k: `start` + k / fps, held at `end` (the piece's end, or the section's)
 * through the audio's ring-out (the tail shows the last frame).
 */
export function videoFrameTime(k: number, fps: number, end: Seconds, start: Seconds = 0): Seconds {
  return Math.min(start + k / fps, Math.max(start, end));
}

export interface VideoFrameOptions {
  aspect: VideoAspect;
  size: VideoSize;
  camera: VideoCameraMode;
  /** Follow window as seen at 16:9 (see `videoCamera`). */
  window?: Seconds;
  pitchRange?: [number, number];
  /** Follow: the playhead's place across the frame, 0..1 (see `videoCamera`). */
  followAt?: number;
  /** The section the video shows (see `videoCamera`); frame 0 is its start. */
  section?: TimeSpan;
  /** `keys`/`auto`: the camera keys (see `videoCamera`). */
  keys?: readonly CameraKey[];
  /** From `videoStyle`. */
  style: ScoreStyle;
  /** Opening and ending (§12 "Ready for YouTube"); absent or all off = the video as before. */
  bookends?: VideoBookends;
  /**
   * The whole video's length, s (`videoLength`: lead-in, music and its ring-out, end card), for
   * the fade to black. @default lead-in + the section + the end card
   */
  length?: Seconds;
  /**
   * M15: `poster` = Over the poster (needs `poster`), `row` = One row. Resolve a piece's with
   * `pieceVideoFrame`. @default 'row' (also without `poster`)
   */
  frame?: CameraFrame;
  /** M15, Over the poster: how the frame moves to the next row. @default 'pan' */
  rowBreak?: RowBreak;
  /**
   * M15: the playhead line (Over the poster: the slice through the row). Absent = the style's
   * (the Look's `playhead`).
   */
  playhead?: boolean;
  /**
   * M15: the poster the video plays (`layoutPoster`, built once per export). Over the poster
   * frames it; One row draws with its styles (layer colours and visibility, travelling text).
   */
  poster?: PosterLayout;
  /** M15, Over the poster with camera `keys`: the frames in poster space (none = Follow). */
  posterKeys?: readonly PosterCameraKey[];
  /**
   * The video look (V-B), One row only: room round the drawing (`roomy`), the readout, the serif
   * title block at the opening and on the end card. The style is expected from `chromeStyle`
   * (the app's `frameOptions` sets both). Absent: frames as before.
   */
  chrome?: VideoChrome;
}

/** Whether `opts` draws the video look (One row with `chrome`). */
function chromeOn(opts: VideoFrameOptions): opts is VideoFrameOptions & { chrome: VideoChrome } {
  return opts.chrome !== undefined && !(opts.frame === 'poster' && opts.poster);
}

/** The One-row camera at t: `videoCamera`, with the video look's room. */
function rowCamera(opts: VideoFrameOptions, compiled: CompiledScore, t: Seconds): CameraState {
  const cam = videoCamera(opts.camera, compiled, t, opts);
  return chromeOn(opts) ? roomy(cam) : cam;
}

/**
 * Clears and draws frame k (t = `videoFrameTime(k, fps)`, from the section's start) on a context
 * whose canvas is `videoSize(aspect, size)` pixels. Returns the frame's view.
 */
export function drawVideoFrame(
  ctx: Ctx2D,
  compiled: CompiledScore,
  opts: VideoFrameOptions,
  k: number,
  fps: number,
): View {
  if (bookendsOn(opts.bookends) || chromeOn(opts))
    return drawVideoMoment(ctx, compiled, opts, k / fps);
  const span = videoSpan(compiled.duration, opts.section);
  return drawVideoFrameAt(ctx, compiled, opts, videoFrameTime(k, fps, span.end, span.start));
}

/**
 * Clears and draws the frame at score time t (clamped to the section) on a canvas `scale` times
 * `videoSize(aspect, size)` pixels: the same picture, smaller (the Export dialog's preview).
 */
export function drawVideoFrameAt(
  ctx: Ctx2D,
  compiled: CompiledScore,
  opts: VideoFrameOptions,
  time: Seconds,
  scale = 1,
): View {
  const span = videoSpan(compiled.duration, opts.section);
  const t = Math.min(Math.max(span.start, time), span.end);
  if (opts.frame === 'poster' && opts.poster)
    return drawPosterFrame(ctx, compiled, opts, opts.poster, t, scale);
  const { width, height, dpr } = videoLayout(opts.aspect, opts.size);
  const cam = rowCamera(opts, compiled, t);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  // drawScore leaves some state for the next frame (markers are stroked with the lines' round
  // caps); fixed here so frame k never depends on what was drawn before.
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);
  ctx.textAlign = 'left';
  const px = videoSize(opts.aspect, opts.size);
  ctx.clearRect(0, 0, Math.ceil(px.width * scale), Math.ceil(px.height * scale));
  const view = drawScore(ctx, compiled, cam, rowStyle(opts), t, { width, height }, dpr * scale);
  if (opts.poster) drawRowTravellers(ctx, opts, opts.poster, scale);
  return view;
}

// ---------------------------------------------------------------------------------------------
// Opening and ending (PLAN.md §12 "Ready for YouTube")
// ---------------------------------------------------------------------------------------------

/**
 * A video's opening and ending. Every field absent or 0 draws the video as before. Times in
 * seconds of the video (τ, from its first frame).
 */
export interface VideoBookends {
  /** Fade in from black over the first `fadeIn` s, 0..3. */
  fadeIn?: Seconds;
  /** The opening frame held, silent, before the music, 0..3 (the audio starts this late). */
  leadIn?: Seconds;
  /** Title card: the title (empty = none) and an optional subtitle, over the picture. */
  title?: { text: string; subtitle?: string };
  /** Fade to black over the last `fadeOut` s, 0..3. */
  fadeOut?: Seconds;
  /** End card, s (0 = off; the dialog offers 5, 10, 20): the whole-piece view after the music. */
  endCard?: Seconds;
  /** The end card's credit line; absent or empty = none. */
  credit?: string;
}

/** The end card's default credit line. */
export const END_CREDIT = 'Made with AlgoRhythms';
/** The end card's crossfade from the last frame, s. */
export const END_FADE = 2;
/**
 * The title card: in at TITLE_AT, fading in over TITLE_IN (ease-out, rising TITLE_RISE of the
 * frame's height into place), holding TITLE_HOLD, fading out over TITLE_OUT. Opacity only.
 */
export const TITLE_AT = 0.5;
export const TITLE_IN = 0.8;
export const TITLE_HOLD = 4;
export const TITLE_OUT = 0.6;
export const TITLE_RISE = 0.008;
/** The poster's serif (no serif ships with the app: a system serif stack). */
export const DEFAULT_SERIF =
  '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, "Times New Roman", serif';
/** Title type size as a share of the frame's shorter side (the poster title's, 0.075). */
export const TITLE_SIZE = 0.075;
/** The subtitle's: the poster's small text (its credit line, 0.024), a touch larger. */
export const SUBTITLE_SIZE = 0.027;
/** The subtitle's letter-spacing, em (it is set in capitals). */
export const SUBTITLE_TRACKING = 0.14;

const num0 = (v: number | undefined) => (v !== undefined && Number.isFinite(v) && v > 0 ? v : 0);

/** Whether any opening or ending option is on. */
export function bookendsOn(b: VideoBookends | undefined): b is VideoBookends {
  if (!b) return false;
  return (
    num0(b.fadeIn) > 0 ||
    num0(b.leadIn) > 0 ||
    num0(b.fadeOut) > 0 ||
    num0(b.endCard) > 0 ||
    (b.title !== undefined && b.title.text.trim() !== '')
  );
}

/**
 * The video's length, s: the lead-in, then the audio (the section's render, ring-out included),
 * or the end card's end if later (the card starts when the section's music ends).
 */
export function videoLength(
  b: VideoBookends | undefined,
  spanLength: Seconds,
  audioLength: Seconds,
): Seconds {
  const lead = num0(b?.leadIn);
  const card = num0(b?.endCard);
  return Math.max(lead + audioLength, card > 0 ? lead + spanLength + card : 0);
}

/** 0..1 eased (smoothstep) as x goes 0 → 1, clamped. */
function ease(x: number): number {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
}

/** 0..1 eased out (cubic: quick, then settling) as x goes 0 → 1, clamped. */
function easeOut(x: number): number {
  const k = 1 - Math.min(1, Math.max(0, x));
  return 1 - k * k * k;
}

/** The title card's opacity at video time τ (0 without a title). */
export function titleAlpha(b: VideoBookends | undefined, tau: Seconds): number {
  if (!b?.title || b.title.text.trim() === '') return 0;
  const x = tau - TITLE_AT;
  if (x <= 0) return 0;
  if (x < TITLE_IN) return easeOut(x / TITLE_IN);
  if (x <= TITLE_IN + TITLE_HOLD) return 1;
  const k = 1 - (x - TITLE_IN - TITLE_HOLD) / TITLE_OUT;
  if (k < 1e-9) return 0;
  return k * k;
}

/** How far below its place the title still is at τ: 1 at its first frame, 0 once faded in. */
export function titleDrop(b: VideoBookends | undefined, tau: Seconds): number {
  if (!b?.title || b.title.text.trim() === '') return 0;
  const x = tau - TITLE_AT;
  return x <= 0 ? 1 : x < TITLE_IN ? 1 - easeOut(x / TITLE_IN) : 0;
}

/** What a frame at video time τ shows. */
export interface BookendState {
  /** Score time of the picture (the section's start through the lead-in, held at its end). */
  t: Seconds;
  /** Title card opacity. */
  title: number;
  /** Title card's way still to rise, 0..1 (`titleDrop`). */
  titleDrop: number;
  /** The end card's share of the picture (0 none, 1 the card alone). */
  end: number;
  /** Black over everything (the fades). */
  black: number;
}

/**
 * The frame at video time τ: the score time (τ − lead-in from the section's start, clamped to
 * it), the title's opacity, the end card's crossfade (over END_FADE from the section's end), and
 * the fades' black (the stronger of the two).
 */
export function bookendsAt(
  b: VideoBookends | undefined,
  span: TimeSpan,
  tau: Seconds,
  length?: Seconds,
): BookendState {
  const lead = num0(b?.leadIn);
  const music = Math.max(0, span.end - span.start);
  const card = num0(b?.endCard);
  const L = length ?? lead + music + card;
  const t = Math.min(span.end, Math.max(span.start, span.start + tau - lead));
  const end = card > 0 ? ease((tau - lead - music) / END_FADE) : 0;
  const fi = num0(b?.fadeIn);
  const fo = num0(b?.fadeOut);
  const black = Math.max(fi > 0 ? 1 - ease(tau / fi) : 0, fo > 0 ? ease((tau - (L - fo)) / fo) : 0);
  return { t, title: titleAlpha(b, tau), titleDrop: titleDrop(b, tau), end, black };
}

/**
 * The end card's ScoreStyle: the video's look drawn finished (no ghost, heads, playhead or HUD;
 * the HUD's band kept for the credit line), a section showing only its own markers.
 */
export function endCardStyle(
  style: ScoreStyle,
  compiled: CompiledScore,
  section?: TimeSpan,
): ScoreStyle {
  const s: ScoreStyle = {
    ...style,
    futureOpacity: 1,
    heads: false,
    playhead: false,
    hud: false,
    reserveHud: true,
  };
  delete s.aheadHidden;
  delete s.hudLayout;
  delete s.hudExtra;
  if (section) {
    const out: Record<string, number> = {};
    for (const m of compiled.momentSpans) {
      const t = style.markerTimes?.[m.id] ?? m.start;
      out[m.id] = t >= section.start && t <= section.end ? t : -Infinity;
    }
    s.markerTimes = out;
  }
  return s;
}

/**
 * The whole-piece camera of the end card (the poster's): the section fitted, its pitch range fit
 * to its lines unless the video sets one.
 */
export function endCardCamera(compiled: CompiledScore, opts: VideoFrameOptions): CameraState {
  const span = videoSpan(compiled.duration, opts.section);
  const whole = span.start <= 0 && span.end >= compiled.duration - 1e-9;
  const o: VideoCameraOptions = { aspect: opts.aspect };
  if (!whole) o.section = span;
  if (opts.pitchRange) o.pitchRange = opts.pitchRange;
  else if (!whole) o.pitchRange = pitchExtentIn(compiled, span.start, span.end);
  const cam = videoCamera('whole', compiled, compiled.duration, o);
  return chromeOn(opts) ? roomy(cam) : cam;
}

/** A fresh context state for a frame (drawScore inherits some state; see drawVideoFrameAt). */
function freshState(ctx: Ctx2D): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);
  ctx.textAlign = 'left';
}

/**
 * Clears and draws the end card (the whole-piece view drawn finished, and the credit line) on a
 * canvas `scale` times the video's pixels. `credit` false leaves the credit out (thumbnails).
 */
export function drawEndCard(
  ctx: Ctx2D,
  compiled: CompiledScore,
  opts: VideoFrameOptions,
  scale = 1,
  credit = true,
): View {
  if (opts.frame === 'poster' && opts.poster)
    return drawPosterEndCard(ctx, compiled, opts, opts.poster, scale, credit);
  const { width, height, dpr } = videoLayout(opts.aspect, opts.size);
  const px = videoSize(opts.aspect, opts.size);
  freshState(ctx);
  ctx.clearRect(0, 0, Math.ceil(px.width * scale), Math.ceil(px.height * scale));
  const span = videoSpan(compiled.duration, opts.section);
  const whole = span.start <= 0 && span.end >= compiled.duration - 1e-9;
  const style = endCardStyle(opts.style, compiled, whole ? undefined : span);
  const view = drawScore(
    ctx,
    compiled,
    endCardCamera(compiled, opts),
    style,
    compiled.duration,
    { width, height },
    dpr * scale,
  );
  const text = credit ? (opts.bookends?.credit ?? '').trim() : '';
  if (text) {
    const g = ctx as CanvasRenderingContext2D;
    g.globalAlpha = 1;
    g.font = `italic 12px ${DEFAULT_SERIF}`;
    g.textBaseline = 'alphabetic';
    g.fillStyle = style.paint?.end ?? style.tokens.ink2;
    if (chromeOn(opts)) {
      // The video look: bottom-right, on the title block's spec line.
      const r = readoutLayout(width, height);
      g.textAlign = 'right';
      g.fillText(text, width - r.m, r.cells[3].valueY);
    } else {
      g.textAlign = 'center';
      g.fillText(text, width / 2, height - Math.max(10, view.padB / 2 - 6));
    }
    g.textAlign = 'left';
  }
  return view;
}

// ---------------------------------------------------------------------------------------------
// Title card
// ---------------------------------------------------------------------------------------------

/** Where the title block sits: a film title's place, the frame's top-left or bottom-left. */
export type TitleSlot = 'top' | 'bottom';

/** A title block, placed (layout px). Drawn with `drawTitleBlock`. */
export interface TitleBlock {
  slot: TitleSlot;
  text: string;
  /** The subtitle, in capitals ('' = none). */
  sub: string;
  /** Left edge and baselines. */
  x: number;
  y: number;
  subY: number;
  font: string;
  subFont: string;
  /** The subtitle's letter-spacing, px. */
  spacing: number;
  colour: string;
  subColour: string;
  /** Room the glyphs take (a little extra for antialiasing), at rest. */
  box: { x: number; y: number; w: number; h: number };
  /**
   * A hard knockout outline in the background's colour, when lines still pass behind the block
   * (busy pictures, thumbnails): lines stop a hair short of the glyphs. Absent where it is clear.
   */
  halo?: string;
  /** The title's and subtitle's type sizes, layout px. */
  px: number;
  subPx: number;
  /** The box with breathing room: what its place is judged on (nothing else should be there). */
  room: { x: number; y: number; w: number; h: number };
}

const FONT_RE = /^(.*?)(\d+(?:\.\d+)?)px (.+)$/;

/**
 * The title's type, the poster's: its title's face, weight and colour, and its small text's
 * (the credit line's) face for the subtitle. A poster laid out in another theme lends its faces
 * only. Without a poster: the poster's defaults (serif 400 in ink, mono in ink2).
 */
function titleType(style: ScoreStyle, poster?: PosterLayout) {
  const t = {
    pre: '',
    family: poster?.fonts.serif ?? DEFAULT_SERIF,
    colour: style.paint?.title ?? style.tokens.ink,
    subFamily: poster?.fonts.mono ?? style.fontMono ?? DEFAULT_MONO,
    subColour: style.paint?.title ?? style.tokens.ink2,
  };
  if (!poster) return t;
  const same = poster.style.tokens.paper === style.tokens.paper;
  let title = false;
  let credit = false;
  for (const o of poster.objects) {
    if (o.type !== 'text') continue;
    const m = FONT_RE.exec(o.font);
    if (!m) continue;
    if (o.kind === 'title' && !title) {
      title = true;
      t.pre = m[1];
      t.family = m[3];
      if (same) t.colour = o.colour;
    } else if (o.kind === 'credit' && !credit) {
      credit = true;
      t.subFamily = m[3];
      if (same) t.subColour = o.colour;
    }
  }
  return t;
}

/**
 * The title block in `slot` on a frame `layout` px: left-aligned at a margin of 8% of the
 * shorter side, the title at `size` × that side (shrunk to fit), the subtitle under it. The top
 * slot hangs from the margin; the bottom one sits on the plot's bottom (above the HUD) or the
 * margin. Null without a title.
 */
export function titleBlock(
  ctx: Ctx2D,
  layout: { width: number; height: number },
  style: ScoreStyle,
  title: { text: string; subtitle?: string },
  size: number,
  slot: TitleSlot,
  plotBottom?: number,
  poster?: PosterLayout,
): TitleBlock | null {
  const text = title.text.trim();
  if (!text) return null;
  const g = ctx as CanvasRenderingContext2D;
  const { width: W, height: H } = layout;
  const S = Math.min(W, H);
  const m = 0.08 * S;
  const avail = W - 2 * m;
  const type = titleType(style, poster);
  const font = (px: number) => `${type.pre}${round2(px)}px ${type.family}`;
  let px = size * S;
  g.font = font(px);
  let w = g.measureText(text).width;
  if (w > avail && w > 0) {
    px *= avail / w;
    w = avail;
  }
  const sub = (title.subtitle?.trim() ?? '').toUpperCase();
  let subPx = Math.max(9, (SUBTITLE_SIZE / TITLE_SIZE) * size * S);
  const subFont = (p: number) => `${round2(p)}px ${type.subFamily}`;
  let subW = 0;
  if (sub) {
    g.font = subFont(subPx);
    subW = g.measureText(sub).width + SUBTITLE_TRACKING * subPx * sub.length;
    if (subW > avail) {
      subPx *= avail / subW;
      subW = avail;
    }
  }
  const asc = 0.8 * px;
  const subY0 = asc + 0.42 * px + 0.95 * subPx;
  const h = sub ? subY0 + 0.25 * subPx : asc + 0.25 * px;
  const top = slot === 'top' ? m : Math.min(H - m, plotBottom ?? H - m) - h;
  return {
    slot,
    text,
    sub,
    x: m,
    y: top + asc,
    subY: top + subY0,
    font: font(px),
    subFont: subFont(subPx),
    spacing: round2(SUBTITLE_TRACKING * subPx),
    px,
    subPx,
    colour: type.colour,
    subColour: type.subColour,
    box: { x: m - 0.1 * px, y: top - 0.15 * px, w: Math.max(w, subW) + 0.2 * px, h: h + 0.3 * px },
    room: { x: m - 0.5 * px, y: top - 0.6 * px, w: Math.max(w, subW) + px, h: h + 1.2 * px },
  };
}

const round2 = (x: number): number => Math.round(x * 100) / 100;

/** Draws `b` at `alpha`, `dy` layout px below its place, on a canvas `dpr` px per layout px. */
export function drawTitleBlock(
  ctx: Ctx2D,
  b: TitleBlock,
  dpr: number,
  alpha: number,
  dy = 0,
): void {
  if (!(alpha > 0)) return;
  const g = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.globalAlpha = alpha;
  g.font = b.font;
  g.fillStyle = b.colour;
  if (b.halo) {
    g.strokeStyle = b.halo;
    g.lineJoin = 'round';
    g.lineWidth = 0.12 * b.px;
    g.strokeText(b.text, b.x, b.y + dy);
  }
  g.fillText(b.text, b.x, b.y + dy);
  if (b.sub) {
    g.font = b.subFont;
    g.fillStyle = b.subColour;
    if ('letterSpacing' in g) g.letterSpacing = `${b.spacing}px`;
    if (b.halo) {
      g.lineWidth = 0.3 * b.subPx;
      g.strokeText(b.sub, b.x, b.subY + dy);
    }
    g.fillText(b.sub, b.x, b.subY + dy);
    if ('letterSpacing' in g) g.letterSpacing = '0px';
  }
  g.globalAlpha = 1;
}

/** Line ink inside `r` (geometry, no pixels): drawn lines' samples every 2 px across. */
function inkIn(
  compiled: CompiledScore,
  view: View,
  style: ScoreStyle,
  r: TitleBlock['box'],
): number {
  const ahead = style.aheadHidden === true ? 0 : style.futureOpacity;
  let n = 0;
  for (let x = Math.max(0, r.x); x <= r.x + r.w; x += 2) {
    const t = view.start + x / view.pps;
    if (t < 0 || t > compiled.duration) continue;
    const wt = t <= view.t ? 1 : ahead;
    if (!(wt > 0)) continue;
    for (const voice of compiled.voices) {
      if (style.voices && !style.voices.has(voice.index)) continue;
      const p = pitchAt(voice, t);
      if (p === null) continue;
      const y = pitchToY(view, p);
      if (y >= r.y && y <= r.y + r.h) n += wt;
    }
  }
  return n / Math.max(1, r.w / 2);
}

/** Whether the title's place is judged on pixels for `target` (a raster canvas, not SVG). */
function raster(target: Ctx2D): boolean {
  return (
    typeof (target as Partial<CanvasRenderingContext2D>).getImageData === 'function' &&
    typeof OffscreenCanvas !== 'undefined'
  );
}

/** One canvas, one layout px per px, the title's places are judged on (CPU raster everywhere). */
let probe: CanvasRenderingContext2D | null | undefined;
function probeFor(target: Ctx2D, w: number, h: number): CanvasRenderingContext2D | null {
  if (!raster(target)) return null;
  if (probe === undefined) {
    try {
      probe =
        typeof OffscreenCanvas === 'undefined'
          ? null
          : (new OffscreenCanvas(w, h).getContext('2d', {
              willReadFrequently: true,
            }) as unknown as CanvasRenderingContext2D | null);
    } catch {
      probe = null;
    }
  }
  if (!probe) return null;
  const c = probe.canvas;
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  return probe;
}

/**
 * Ink inside `r` on the probe: its pixels more than 14 levels of luminance off the box's median
 * (lines, labels, HUD text, pictures; a smooth background is none), weighted by how far off (a
 * bright readout counts more than a dim line), per pixel.
 */
function inkPx(g: CanvasRenderingContext2D, r: TitleBlock['box']): number {
  const x0 = Math.max(0, Math.floor(r.x));
  const y0 = Math.max(0, Math.floor(r.y));
  const x1 = Math.min(g.canvas.width, Math.ceil(r.x + r.w));
  const y1 = Math.min(g.canvas.height, Math.ceil(r.y + r.h));
  if (x1 <= x0 || y1 <= y0) return 0;
  const d = g.getImageData(x0, y0, x1 - x0, y1 - y0).data;
  const n = d.length / 4;
  const lum = new Uint8Array(n);
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) {
    const l = (d[i * 4] * 54 + d[i * 4 + 1] * 183 + d[i * 4 + 2] * 19) >> 8;
    lum[i] = l;
    hist[l]++;
  }
  let med = 0;
  for (let acc = 0; med < 255 && (acc += hist[med]) < n / 2; med++);
  let ink = 0;
  for (let i = 0; i < n; i++) {
    const dl = Math.abs(lum[i] - med);
    if (dl > 14) ink += dl / 64;
  }
  return ink / n;
}

/** A picture the title goes over: a score time of the video, or the end card's whole piece. */
type Shot = Seconds | 'whole';

/**
 * The title block over `shots`: in the slot with less ink behind it (the bottom one only when
 * clearly so; the top one when even). Judged on small renders of the pictures where the target is
 * a raster canvas, else (SVG, test doubles) from One row's line geometry; Over the poster without
 * pixels, the top slot.
 */
function placeTitle(
  ctx: Ctx2D,
  compiled: CompiledScore,
  opts: VideoFrameOptions,
  title: { text: string; subtitle?: string },
  size: number,
  shots: readonly Shot[],
): TitleBlock | null {
  const lay = videoLayout(opts.aspect, opts.size);
  const overPoster = opts.frame === 'poster' && opts.poster !== undefined;
  const g = shots.length > 0 ? probeFor(ctx, Math.ceil(lay.width), Math.ceil(lay.height)) : null;
  const style = rowStyle(opts);
  const viewOf = (at: Shot): View =>
    at === 'whole'
      ? scoreView(
          compiled,
          endCardCamera(compiled, opts),
          endCardStyle(opts.style, compiled),
          compiled.duration,
          lay,
        )
      : scoreView(compiled, rowCamera(opts, compiled, at), style, at, lay);
  const draw = (at: Shot): View =>
    at === 'whole'
      ? drawEndCard(g!, compiled, opts, 1 / lay.dpr, false)
      : drawVideoFrameAt(g!, compiled, opts, at, 1 / lay.dpr);
  if (!g && (overPoster || shots.length === 0))
    return titleBlock(ctx, lay, opts.style, title, size, 'top', undefined, opts.poster);
  let top: TitleBlock | null = null;
  let bottom: TitleBlock | null = null;
  let a = 0;
  let b = 0;
  for (const at of shots) {
    const view = g ? draw(at) : viewOf(at);
    if (!top) {
      const plotBottom = lay.height - view.padB;
      top = titleBlock(ctx, lay, opts.style, title, size, 'top', plotBottom, opts.poster);
      bottom = titleBlock(ctx, lay, opts.style, title, size, 'bottom', plotBottom, opts.poster);
      if (!top || !bottom) return null;
    }
    if (g) {
      a += inkPx(g, top.room);
      b += inkPx(g, bottom!.room);
    } else {
      const st = at === 'whole' ? endCardStyle(opts.style, compiled) : style;
      a += inkIn(compiled, view, st, top.room);
      b += inkIn(compiled, view, st, bottom!.room);
    }
  }
  const pick = b < a * 0.8 - 0.002 * shots.length ? bottom! : top!;
  // Lines behind the type on average (pixels: over 0.3% of its room; geometry: any): outlined.
  const ink = (pick === top ? a : b) / shots.length;
  if (ink > (g ? 0.003 : 0)) {
    const paint = opts.style.paint?.background;
    pick.halo = backgroundColour(paint, opts.style.tokens.paper);
  }
  return pick;
}

/** Times through the title card (from half its fade-in to its fade-out) its place is judged at. */
const TITLE_SAMPLES = 7;

/** A stable id per object (the poster layout is kept per piece; the style is rebuilt per call). */
const objectIds = new WeakMap<object, number>();
let nextObjectId = 1;
function idOf(o: object | undefined): number {
  if (!o) return 0;
  let id = objectIds.get(o);
  if (id === undefined) objectIds.set(o, (id = nextObjectId++));
  return id;
}

/** What the title's place depends on, as text (frame options rebuilt per preview frame match). */
function titleKey(opts: VideoFrameOptions, extra: string): string {
  const { style, poster, ...rest } = opts;
  const sets = (_k: string, v: unknown): unknown => (v instanceof Set ? [...v] : v);
  return `${extra}\n${idOf(poster)}\n${JSON.stringify(rest, sets)}\n${JSON.stringify(style, sets)}`;
}

/** Title places by score and key (a few each: the preview's and the export's). */
const titleCache = new WeakMap<CompiledScore, Map<string, TitleBlock | null>>();
function cachedTitle(
  compiled: CompiledScore,
  key: string,
  make: () => TitleBlock | null,
): TitleBlock | null {
  let m = titleCache.get(compiled);
  if (!m) titleCache.set(compiled, (m = new Map()));
  if (m.has(key)) return m.get(key)!;
  const block = make();
  if (m.size >= 8) m.delete(m.keys().next().value!);
  m.set(key, block);
  return block;
}

/**
 * The video's title block, one place for the whole card: judged from the pictures through the
 * card's time (cached, so preview, export and every frame agree).
 */
export function videoTitleBlock(
  ctx: Ctx2D,
  compiled: CompiledScore,
  opts: VideoFrameOptions,
): TitleBlock | null {
  const b = opts.bookends;
  if (!b?.title || b.title.text.trim() === '') return null;
  return cachedTitle(compiled, titleKey(opts, `video ${raster(ctx)}`), () => {
    const span = videoSpan(compiled.duration, opts.section);
    const shots: Shot[] = [];
    for (let i = 0; i < TITLE_SAMPLES; i++) {
      const tau = TITLE_AT + TITLE_IN / 2 + ((TITLE_IN / 2 + TITLE_HOLD) * i) / (TITLE_SAMPLES - 1);
      const st = bookendsAt(b, span, tau, opts.length);
      if (st.end > 0) break;
      shots.push(st.t);
    }
    return placeTitle(ctx, compiled, opts, b.title!, TITLE_SIZE, shots);
  });
}

/**
 * The title (and subtitle) as a film title at `alpha`, in the slot given (top by default), on a
 * canvas `dpr` px per layout px. No backdrop: the place keeps it readable.
 */
export function drawTitleText(
  ctx: Ctx2D,
  style: ScoreStyle,
  layout: { width: number; height: number },
  dpr: number,
  title: { text: string; subtitle?: string },
  alpha: number,
  size = TITLE_SIZE,
  slot: TitleSlot = 'top',
): void {
  const b = titleBlock(ctx, layout, style, title, size, slot);
  if (b) drawTitleBlock(ctx, b, dpr, alpha);
}

// ---------------------------------------------------------------------------------------------
// The video look's title block (V-B)
// ---------------------------------------------------------------------------------------------

/**
 * The video look's title block: the title in the poster's serif with a mono spec line in tracked
 * capitals under it, bottom-left in the readout's place (the spec line on the bottom readouts'
 * last baseline). `size` is the title's share of the shorter side (shrunk to fit). Null without
 * a title.
 */
export function chromeTitleBlock(
  ctx: Ctx2D,
  layout: { width: number; height: number },
  style: ScoreStyle,
  title: { text: string; subtitle?: string },
  size = BLOCK_TITLE_SIZE,
  poster?: PosterLayout,
): TitleBlock | null {
  const text = title.text.trim();
  if (!text) return null;
  const g = ctx as CanvasRenderingContext2D;
  const { width: W, height: H } = layout;
  const S = Math.min(W, H);
  const r = readoutLayout(W, H);
  const m = r.m;
  const avail = W - 2 * m;
  const type = titleType(style, poster);
  const font = (px: number) => `${type.pre}${round2(px)}px ${type.family}`;
  let px = size * S;
  g.font = font(px);
  let w = g.measureText(text).width;
  if (w > avail && w > 0) {
    px *= avail / w;
    w = avail;
  }
  const sub = (title.subtitle?.trim() ?? '').toUpperCase();
  // The spec line grows with a larger title (the thumbnail's), from BLOCK_SPEC_PX.
  let subPx = BLOCK_SPEC_PX * Math.max(1, size / BLOCK_TITLE_SIZE);
  const subFont = (p: number) => `500 ${round2(p)}px ${type.subFamily}`;
  let subW = 0;
  if (sub) {
    g.font = subFont(subPx);
    subW = g.measureText(sub).width + READOUT_TRACK * subPx * sub.length;
    if (subW > avail) {
      subPx *= avail / subW;
      subW = avail;
    }
  }
  const subY = r.cells[3].valueY - (size > BLOCK_TITLE_SIZE ? subPx : 0);
  const y = sub ? subY - 0.42 * px - 0.95 * subPx : subY;
  const top = y - 0.8 * px;
  const h = (sub ? subY + 0.25 * subPx : y + 0.25 * px) - top;
  return {
    slot: 'bottom',
    text,
    sub,
    x: m,
    y,
    subY,
    font: font(px),
    subFont: subFont(subPx),
    spacing: round2(READOUT_TRACK * subPx),
    px,
    subPx,
    colour: type.colour,
    // The spec line in the readout labels' colour.
    subColour: style.paint?.labels ?? style.tokens.ink2,
    box: { x: m - 0.1 * px, y: top - 0.15 * px, w: Math.max(w, subW) + 0.2 * px, h: h + 0.3 * px },
    room: { x: m - 0.5 * px, y: top - 0.6 * px, w: Math.max(w, subW) + px, h: h + 1.2 * px },
  };
}

/** The video look's title: the title card's text (else the piece's) over its spec line. */
function chromeTitle(
  compiled: CompiledScore,
  opts: VideoFrameOptions & { chrome: VideoChrome },
): { text: string; subtitle: string } {
  const span = videoSpan(compiled.duration, opts.section);
  const card = opts.bookends?.title;
  const text = card && card.text.trim() ? card.text : opts.chrome.title;
  const own = card?.subtitle?.trim();
  return { text, subtitle: own || specLine(compiled, span, opts.chrome.bpm) };
}

/**
 * The readout's opacity at video time τ: hidden while the opening title shows, in over
 * READOUT_IN once it has gone; out over the first half of the end card's crossfade (the end
 * card's title comes in over the second). So the title never shows twice at once.
 */
export function readoutAlpha(
  b: VideoBookends | undefined,
  span: TimeSpan,
  tau: Seconds,
  length?: Seconds,
): number {
  let a = 1;
  if (b?.title && b.title.text.trim() !== '') {
    const gone = TITLE_AT + TITLE_IN + TITLE_HOLD + TITLE_OUT;
    a = ease((tau - gone) / READOUT_IN);
  }
  const end = bookendsAt(b, span, tau, length).end;
  return Math.min(a, 1 - ease(end * 2));
}

/** The end card's title opacity for its share `end` of the picture (the second half). */
export function endTitleAlpha(end: number): number {
  return ease(end * 2 - 1);
}

/**
 * Clears and draws the frame at video time τ with its opening and ending: the picture at the
 * score time `bookendsAt` gives, crossfaded into the end card, the title card over it, then the
 * fades' black. Canvas `scale` times the video's pixels (the dialog's preview).
 */
export function drawVideoMoment(
  ctx: Ctx2D,
  compiled: CompiledScore,
  opts: VideoFrameOptions,
  tau: Seconds,
  scale = 1,
): View {
  const b = opts.bookends;
  const span = videoSpan(compiled.duration, opts.section);
  const st = bookendsAt(b, span, tau, opts.length);
  const px = videoSize(opts.aspect, opts.size);
  const cw = Math.ceil(px.width * scale);
  const ch = Math.ceil(px.height * scale);
  let view: View;
  if (st.end >= 1) view = drawEndCard(ctx, compiled, opts, scale);
  else if (st.end > 0 && opts.frame === 'poster' && opts.poster) {
    // Over the poster the ending zooms out from the last frame to the finished poster.
    view = drawPosterEndZoom(ctx, compiled, opts, opts.poster, st.t, st.end, scale);
  } else {
    view = drawVideoFrameAt(ctx, compiled, opts, st.t, scale);
    if (st.end > 0) {
      const layer = layerFor(ctx, 'end-card', cw, ch);
      if (layer) {
        drawEndCard(layer.g, compiled, opts, scale);
        const g = ctx as CanvasRenderingContext2D;
        g.save();
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.globalAlpha = st.end;
        g.drawImage(layer.canvas, 0, 0, cw, ch, 0, 0, cw, ch);
        g.restore();
      } else if (st.end >= 0.5) view = drawEndCard(ctx, compiled, opts, scale);
    }
  }
  if (chromeOn(opts)) {
    const lay = videoLayout(opts.aspect, opts.size);
    const dpr = lay.dpr * scale;
    const endA = endTitleAlpha(st.end);
    const a = Math.max(st.title, endA);
    if (a > 0) {
      const block = chromeTitleBlock(
        ctx,
        lay,
        opts.style,
        chromeTitle(compiled, opts),
        BLOCK_TITLE_SIZE,
        opts.poster,
      );
      const dy = st.title > endA ? st.titleDrop * TITLE_RISE * lay.height : 0;
      if (block) drawTitleBlock(ctx, block, dpr, a, dy);
    }
    if (opts.chrome.readout) {
      const ra = readoutAlpha(b, span, tau, opts.length);
      drawReadout(ctx, compiled, opts.style, lay, dpr, opts.chrome, span, st.t, ra);
    }
  } else if (st.title > 0) {
    const block = videoTitleBlock(ctx, compiled, opts);
    const lay = videoLayout(opts.aspect, opts.size);
    const dy = st.titleDrop * TITLE_RISE * lay.height;
    if (block) drawTitleBlock(ctx, block, lay.dpr * scale, st.title, dy);
  }
  if (st.black > 0) {
    const g = ctx as CanvasRenderingContext2D;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = Math.min(1, st.black);
    g.fillStyle = '#000000';
    g.fillRect(0, 0, cw, ch);
    g.globalAlpha = 1;
  }
  return view;
}

// ---------------------------------------------------------------------------------------------
// Thumbnail (PLAN.md §12 "Ready for YouTube")
// ---------------------------------------------------------------------------------------------

/** A thumbnail's pixels: YouTube's 1280×720 at 16:9, 720×1280 at 9:16, 1080×1080 at 1:1. */
export function thumbnailSize(aspect: VideoAspect): { width: number; height: number } {
  if (aspect === '16:9') return { width: 1280, height: 720 };
  if (aspect === '9:16') return { width: 720, height: 1280 };
  return { width: 1080, height: 1080 };
}

/** The thumbnail title's type, a share of the frame's shorter side (shrunk to fit). */
export const THUMB_TITLE_SIZE = 0.125;
/** The video look's thumbnail title block (V-B), likewise. */
export const THUMB_BLOCK_SIZE = 0.11;

export interface ThumbnailOptions {
  /** The picture: the frame at this score time (clamped to the section), or the whole piece. */
  at: Seconds | 'whole';
  /** Drawn large over the picture; empty = none. */
  title: { text: string; subtitle?: string };
}

/**
 * Clears and draws a thumbnail on a canvas `thumbnailSize(opts.aspect)` pixels: the video's
 * frame at a time, or the end card's whole-piece view (no credit), with the title large.
 */
export function drawThumbnail(
  ctx: Ctx2D,
  compiled: CompiledScore,
  opts: VideoFrameOptions,
  thumb: ThumbnailOptions,
): void {
  const px = videoSize(opts.aspect, opts.size);
  const scale = thumbnailSize(opts.aspect).width / px.width;
  const lay = videoLayout(opts.aspect, opts.size);
  if (thumb.at === 'whole') drawEndCard(ctx, compiled, opts, scale, false);
  else drawVideoFrameAt(ctx, compiled, opts, thumb.at, scale);
  const span = videoSpan(compiled.duration, opts.section);
  if (chromeOn(opts)) {
    // The video look: its title block, larger, outlined in the background's colour.
    const own = thumb.title.subtitle?.trim();
    const block = chromeTitleBlock(
      ctx,
      lay,
      opts.style,
      {
        text: thumb.title.text,
        subtitle: own || specLine(compiled, span, opts.chrome.bpm),
      },
      THUMB_BLOCK_SIZE,
      opts.poster,
    );
    if (block) {
      block.halo = backgroundColour(opts.style.paint?.background, opts.style.tokens.paper);
      drawTitleBlock(ctx, block, lay.dpr * scale, 1);
    }
    return;
  }
  const at: Shot =
    thumb.at === 'whole' ? 'whole' : Math.min(Math.max(span.start, thumb.at), span.end);
  const key = `thumb ${raster(ctx)} ${at} ${thumb.title.text}\n${thumb.title.subtitle ?? ''}`;
  const block = cachedTitle(compiled, titleKey(opts, key), () =>
    placeTitle(ctx, compiled, opts, thumb.title, THUMB_TITLE_SIZE, [at]),
  );
  if (block) drawTitleBlock(ctx, block, lay.dpr * scale, 1);
}
