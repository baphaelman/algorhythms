/**
 * The Music board's score: the app's own `drawScore`, clipped into the board's score box. With
 * nothing selected it is exactly the app's picture (same style as the player's editor layout,
 * without HUD, markers or section labels: the board draws those itself). A strip moment, or a note
 * in one, lights its lines over its held span (prototype v9.2): the dimmed score, then inside the
 * span the picture with those lines highlighted; a note's other lines a step dimmer.
 */

import type { CompiledScore, LineColors, MomentId } from '../../../core/types';
import {
  DEFAULT_MONO,
  drawScore,
  pitchToY,
  type ScoreStyle,
  type ThemeTokens,
  type View,
} from '../../../render';

/** The other lines of a selected note's moment: this much of the way from dimmed to full. */
export const HALF_STEP = 0.5;

/** A highlight that matches nothing: the renderer dims every line. */
const NOTHING: ReadonlySet<MomentId> = new Set(['\u0000']);

export interface ScoreBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What the score lights: the renderer's own highlight, or a held span. */
export type ScoreLight =
  | { kind: 'none' }
  | { kind: 'ids'; ids: ReadonlySet<MomentId> }
  | { kind: 'voices'; voices: ReadonlySet<number> }
  | {
      kind: 'span';
      /** Board x of the span's start and end (unclipped). */
      xa: number;
      xb: number;
      full: ReadonlySet<number>;
      half: ReadonlySet<number>;
    };

export interface ScoreInput {
  compiled: CompiledScore;
  cam: { start: number; window: number; pitchRange?: [number, number] };
  tokens: ThemeTokens;
  dark: boolean;
  colors: LineColors;
  oklch: boolean;
  customColors: readonly (string | undefined)[];
  /** Playhead time. */
  t: number;
  playing: boolean;
  futureOpacity: number;
  bars?: { bpm?: number; meter?: number };
  /**
   * Hz on the guides (the renderer's labels; off: the board writes "A4" itself) and beside the
   * heads at the playhead while playing (owner, 2026-12-03: none by default).
   */
  hz: boolean;
  /** Compose's pen: lines drawn only up to this time (watching the composer). */
  reveal?: number;
}

/** The style the board draws with (the e2e compares it with a plain `drawScore`). */
export function boardStyle(s: ScoreInput): ScoreStyle {
  return {
    tokens: s.tokens,
    dark: s.dark,
    colors: s.colors,
    oklch: s.oklch,
    customColors: s.customColors,
    futureOpacity: s.futureOpacity,
    hud: false,
    guideLabels: s.hz,
    playhead: false,
    heads: s.playing,
    hzLabels: s.hz,
    traces: true,
    bars: s.bars,
    markers: false,
    sections: false,
    reveal: s.reveal,
  };
}

let off: HTMLCanvasElement | null = null;

/**
 * Draws the score into `box` of `g` (a board canvas at `dpr`) and returns the renderer's view.
 * Leaves the context's transform at `dpr` scale with no clip.
 */
export function drawBoardScore(
  g: CanvasRenderingContext2D,
  box: ScoreBox,
  dpr: number,
  s: ScoreInput,
  light: ScoreLight,
): View {
  const base = boardStyle(s);
  const draw = (
    ctx: CanvasRenderingContext2D,
    hl: { ids?: ReadonlySet<MomentId>; voices?: ReadonlySet<number> },
  ): View =>
    drawScore(
      ctx,
      s.compiled,
      s.cam,
      { ...base, highlight: hl.ids, highlightVoices: hl.voices },
      s.t,
      { width: box.w, height: box.h },
      dpr,
      { x: box.x, y: box.y },
    );
  g.save();
  g.beginPath();
  g.rect(box.x, box.y, box.w, box.h);
  g.clip();
  let view: View;
  if (light.kind === 'none') view = draw(g, {});
  else if (light.kind === 'ids') view = draw(g, { ids: light.ids });
  else if (light.kind === 'voices') view = draw(g, { voices: light.voices });
  else {
    view = draw(g, { ids: NOTHING });
    const xa = Math.max(box.x, light.xa);
    const xb = Math.min(box.x + box.w, light.xb);
    if (xb > xa) {
      // drawScore leaves its offset on the transform: reset before clipping again
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.beginPath();
      g.rect(xa, box.y, xb - xa, box.h);
      g.clip();
      draw(g, { voices: light.full });
      if (light.half.size > 0) {
        off ??= document.createElement('canvas');
        const cw = g.canvas.width;
        const ch = g.canvas.height;
        if (off.width !== cw || off.height !== ch) {
          off.width = cw;
          off.height = ch;
        }
        const o = off.getContext('2d');
        if (o) {
          o.setTransform(dpr, 0, 0, dpr, 0, 0);
          draw(o, { voices: new Set([...light.full, ...light.half]) });
          g.setTransform(1, 0, 0, 1, 0, 0);
          g.globalAlpha = HALF_STEP;
          g.drawImage(off, 0, 0);
          g.globalAlpha = 1;
        }
      }
    }
  }
  g.restore();
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (!s.hz) guideNames(g, box, view, s.tokens.ink2);
  return view;
}

/** The octave guides' names without Hz ("A4"), where the renderer writes "A4 440 Hz". */
function guideNames(g: CanvasRenderingContext2D, box: ScoreBox, view: View, ink2: string): void {
  g.save();
  g.beginPath();
  g.rect(box.x, box.y, box.w, box.h);
  g.clip();
  g.font = `10px ${DEFAULT_MONO}`;
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  g.fillStyle = ink2;
  g.globalAlpha = 0.75;
  for (let n = 21; n <= 105; n += 12) {
    if (n < view.pLo || n > view.pHi) continue;
    g.fillText(
      `A${Math.floor(n / 12) - 1}`,
      box.x + 6,
      box.y + Math.round(pitchToY(view, n)) + 0.5 - 4,
    );
  }
  g.restore();
}
