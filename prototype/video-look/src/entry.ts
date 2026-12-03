/**
 * Video look study (prototype, not app code). Bundled with Vite into an IIFE and injected into a
 * blank headless page by ../render.mjs. Every frame is the app's own pipeline — the piece's video
 * record → `videoOptions` → `frameOptions` → `drawVideoMoment` — with each direction's Look and
 * camera changes, plus prototype overlays (bloom, trail fade, panel chrome, opening text) drawn on
 * top where the renderer has no option yet.
 */
import { compile } from '../../../src/core/compiler/compile';
import { parsePiece } from '../../../src/core/schema';
import type { CompiledScore, Piece } from '../../../src/core/types';
import { activeAt, chordAt, keyAt, pitchAt } from '../../../src/core/query';
import { DEFAULT_EXPORT_FORM, videoOptions, type ExportForm } from '../../../src/app/export-options';
import { formForPiece, videoContextFor } from '../../../src/app/video-doc';
import { frameOptions } from '../../../src/app/video-export';
import { DEFAULT_COLOURS } from '../../../src/app/export-colours';
import {
  DEFAULT_SERIF,
  drawEndCard,
  drawVideoMoment,
  videoLayout,
  videoSize,
  videoSpan,
  type VideoAspect,
  type VideoFrameOptions,
} from '../../../src/render/video';
import { pitchToY, timeToX } from '../../../src/render/camera';
import { drawScore } from '../../../src/render/draw';
import { formatTime, keyName } from '../../../src/render/hud';
import { opacityAt, OPACITY_EPS } from '../../../src/render/level';
import type { View } from '../../../src/render/types';

type Dir = 'today' | 'luminous' | 'panel' | 'poster' | 'drive';

const MONO = 'ui-monospace, "SF Mono", Menlo, monospace';
/** The lead-in every direction gets: the title over the first frame. */
const LEAD = 2.5;
const END_CARD = 8;

/** Part colours for pieces that have none (Kite Day): warm lead, cool chords, amber bass. */
const PART_FALLBACK: Record<string, string> = {
  Melody: '#ffd27a',
  Chords: '#7fb2ff',
  Bass: '#ff8a5c',
  Sparkle: '#c9a6ff',
};

interface Loaded {
  piece: Piece;
  compiled: CompiledScore;
}
const cache = new Map<string, Loaded>();

function load(name: string, json: unknown): Loaded {
  const hit = cache.get(name);
  if (hit) return hit;
  const parsed = parsePiece(json);
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  const out = { piece: parsed.piece, compiled: compile(parsed.piece) };
  cache.set(name, out);
  return out;
}

function partsOf(piece: Piece): Record<string, string> {
  const out: Record<string, string> = {};
  for (const v of piece.voices) {
    const p = v.part ?? '';
    if (out[p]) continue;
    out[p] = v.color ?? PART_FALLBACK[p] ?? '#d8dde6';
  }
  return out;
}

/** The form and piece a direction exports with. */
function directionOf(
  dir: Dir,
  base: Piece,
  aspect: VideoAspect,
): { piece: Piece; form: (f: ExportForm) => ExportForm } {
  const keep = (f: ExportForm) => f;
  if (dir === 'today') return { piece: base, form: keep };
  const parts = partsOf(base);
  const bookends = (f: ExportForm): ExportForm => ({
    ...f,
    videoLeadIn: LEAD,
    videoFadeIn: 0,
    videoEndCard: END_CARD,
    videoFadeOut: 0,
    videoTitleCard: false,
    videoCredit: '',
  });
  const colours = (bg: string, extra: Partial<ExportForm['look']['colours']> = {}) => ({
    ...DEFAULT_COLOURS,
    lines: 'part' as const,
    parts,
    background: 'solid' as const,
    bg,
    ...extra,
  });
  // Row frame for everything except the poster direction.
  const rowPiece: Piece = {
    ...base,
    camera: { ...(base.camera ?? { mode: 'auto' }), frame: 'row' } as Piece['camera'],
  };
  if (dir === 'luminous') {
    const cam = rowPiece.camera;
    const roomy: Piece = cam?.keys
      ? {
          ...rowPiece,
          camera: { ...cam, keys: cam.keys.map((k) => ({ ...k, range: (k.range ?? 24) * 1.35 })) },
        }
      : rowPiece;
    return {
      piece: roomy,
      form: (f) =>
        bookends({
          ...f,
          videoHud: [],
          look: {
            ...f.look,
            theme: 'dark',
            future: 'dimmed',
            futureOpacity: 0.42,
            lineWidth: 1.7,
            glow: 1,
            vignette: 0.35,
            minLineOpacity: 0.55,
            dots: true,
            rings: false,
            hzLabels: false,
            playhead: false,
            sections: false,
            markers: false,
            guides: false,
            beats: 'off',
            pitchGuides: undefined,
            colours: colours('#05060a', { title: '#f3efe6' }),
          },
        }),
    };
  }
  if (dir === 'panel') {
    // An instrument has fixed axes: Follow, the piece's whole pitch range, no zooming.
    return {
      piece: { ...rowPiece, camera: { mode: 'follow', frame: 'row' } as Piece['camera'] },
      form: (f) =>
        bookends({
          ...f,
          videoHud: [],
          videoCamera: 'follow',
          videoWindow: aspect === '16:9' ? 16 : 8,
          videoFollowAt: 62,
          look: {
            ...f.look,
            theme: 'dark',
            future: 'dimmed',
            futureOpacity: 0.32,
            lineWidth: 1.3,
            glow: 0.3,
            vignette: 0,
            minLineOpacity: 0.65,
            dots: true,
            rings: true,
            hzLabels: false,
            playhead: true,
            sections: false,
            markers: false,
            guides: true,
            guideLabels: true,
            beats: 'auto',
            colours: colours('#0b0e12', {
              playhead: '#ff8f5a',
              guides: '#1f2630',
              beats: '#161c24',
              labels: '#5d6876',
              heads: '#ff8f5a',
            }),
          },
        }),
    };
  }
  if (dir === 'poster') {
    const camera = { ...(base.camera ?? { mode: 'auto' }), frame: 'poster' } as Piece['camera'];
    // 9:16 gets a portrait poster in three rows; Kite Day (no poster) the default layout.
    const look = base.poster?.look;
    const poster: Piece['poster'] =
      aspect === '9:16'
        ? { size: { w: 1080, h: 1920 }, rows: 3, ...(look ? { look } : {}) }
        : (base.poster ?? { size: { w: 2400, h: 1100 } });
    return {
      piece: { ...base, camera, poster },
      form: (f) =>
        bookends({
          ...f,
          videoCamera: 'whole',
          // Ahead hidden: a dimmed ahead crashes Over the poster with layers + merges (draw.ts
          // passes the layer's voices to ghostOf). The study lays the finished poster under instead.
          videoAheadPoster: 0,
          look: {
            ...f.look,
            theme: 'dark',
            glow: 0.7,
            vignette: 0.2,
            lineWidth: 1.25,
            minLineOpacity: 0.5,
            playhead: true,
            colours: colours(f.look.colours.bg ?? '#090d18', {
              title: '#ece6da',
              labels: '#868ca0',
              playhead: '#ece6da',
            }),
          },
        }),
    };
  }
  // drive
  return {
    piece: { ...rowPiece, camera: { mode: 'follow', frame: 'row' } as Piece['camera'] },
    form: (f) =>
      bookends({
        ...f,
        videoHud: [],
        videoCamera: 'follow',
        videoFollowAt: aspect === '16:9' ? 74 : 70,
        videoWindow: aspect === '16:9' ? 18 : 9,
        look: {
          ...f.look,
          theme: 'dark',
          future: 'hidden',
          lineWidth: 1.9,
          glow: 0.9,
          vignette: 0,
          minLineOpacity: 0.6,
          dots: true,
          rings: false,
          hzLabels: false,
          playhead: false,
          sections: false,
          markers: false,
          guides: false,
          beats: 'off',
          pitchGuides: undefined,
          colours: colours('#020308'),
        },
      }),
  };
}

interface Prepared {
  dir: Dir;
  name: string;
  piece: Piece;
  compiled: CompiledScore;
  fo: VideoFrameOptions;
  music: number;
  lead: number;
  length: number;
  parts: Record<string, string>;
  minimap?: HTMLCanvasElement;
  /** The background colour (bloom subtracts it). */
  bg: string;
}
const prepCache = new Map<string, Prepared>();

function prepare(name: string, json: unknown, dir: Dir, aspect: VideoAspect, size: '720' | '1080'): Prepared {
  const key = `${name}|${dir}|${aspect}|${size}`;
  const hit = prepCache.get(key);
  if (hit) return hit;
  const { piece: base, compiled } = load(name, json);
  const d = directionOf(dir, base, aspect);
  const piece = d.piece;
  const live = {
    dark: true,
    colors: piece.view.colors,
    window: piece.view.window,
    duration: compiled.duration,
    loop: null,
  };
  const ctx = videoContextFor(piece, live);
  let form = formForPiece({ ...DEFAULT_EXPORT_FORM }, piece);
  form = d.form({ ...form, videoAspect: aspect, videoSize: size });
  const vo = videoOptions(form, piece, ctx);
  const fo = frameOptions(piece, vo, compiled);
  if (dir === 'panel') {
    const portrait = aspect === '9:16';
    const H = videoLayout(aspect, size).height;
    const m = portrait ? 14 : 16;
    const topY = portrait ? m + 32 : m + 18;
    const stripH = portrait ? 34 : 26;
    const botY = H - m - stripH - (portrait ? 54 : 26);
    fo.style = { ...fo.style, pads: { top: topY + 22, bottom: H - botY + 22 } };
  }
  if (dir === 'luminous' || dir === 'drive') {
    // Generous margins (and room for the title on the end card).
    const H = videoLayout(aspect, size).height;
    const portrait = aspect === '9:16';
    const top = dir === 'drive' ? (portrait ? 0.22 : 0.17) : portrait ? 0.24 : 0.1;
    const bottom = dir === 'drive' ? 0.1 : portrait ? 0.12 : 0.27;
    fo.style = { ...fo.style, pads: { top: H * top, bottom: H * bottom } };
  }
  if (dir === 'drive') {
    // Transparent paper: the trail fade cuts the lines, then the sky goes underneath.
    fo.style = { ...fo.style, tokens: { ...fo.style.tokens, paper: 'transparent' } };
    if (fo.style.paint) {
      const { background: _b, ...rest } = fo.style.paint;
      fo.style.paint = rest;
    }
  }
  const span = videoSpan(compiled.duration, fo.section);
  const music = span.end - span.start;
  const lead = dir === 'today' ? 0 : LEAD;
  const p: Prepared = {
    dir,
    name,
    piece,
    compiled,
    fo,
    music,
    lead,
    length: fo.length ?? music,
    parts: partsOf(base),
    bg: form.look.colours.bg ?? '#0f1217',
  };
  prepCache.set(key, p);
  return p;
}

/** Score time at video time τ. */
function scoreTime(p: Prepared, tau: number): number {
  return Math.min(p.music, Math.max(0, tau - p.lead));
}

// ---------------------------------------------------------------------------------------------
// Post effects
// ---------------------------------------------------------------------------------------------

let scratch: HTMLCanvasElement | null = null;
let scratch2: HTMLCanvasElement | null = null;
function scratchOf(w: number, h: number): CanvasRenderingContext2D {
  scratch ??= document.createElement('canvas');
  if (scratch.width !== w || scratch.height !== h) {
    scratch.width = w;
    scratch.height = h;
  }
  const g = scratch.getContext('2d')!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  g.filter = 'none';
  g.clearRect(0, 0, w, h);
  return g;
}

/**
 * Additive bloom: the frame minus its background (so only light blooms), blurred at three radii
 * and added back ("lighter"). `bg` null: the frame is already lines on transparent.
 */
function bloom(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  amount: number,
  scale: number,
  bg: string | null,
) {
  scratch2 ??= document.createElement('canvas');
  scratch2.width = w;
  scratch2.height = h;
  const src = scratch2.getContext('2d')!;
  src.clearRect(0, 0, w, h);
  src.drawImage(g.canvas, 0, 0);
  if (bg) {
    src.globalCompositeOperation = 'difference';
    src.fillStyle = bg;
    src.fillRect(0, 0, w, h);
    src.globalCompositeOperation = 'source-over';
  }
  const s = scratchOf(w, h);
  for (const [r, a] of [
    [3, 0.5],
    [12, 0.45],
    [36, 0.35],
  ] as const) {
    s.clearRect(0, 0, w, h);
    s.filter = `blur(${r * scale}px)`;
    s.drawImage(scratch2, 0, 0);
    s.filter = 'none';
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = amount * a;
    g.drawImage(scratch!, 0, 0);
    g.restore();
  }
}

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

function voiceColour(p: Prepared, i: number): string {
  const v = p.piece.voices[i];
  return p.parts[v?.part ?? ''] ?? '#d8dde6';
}

/** Heads: a soft halo per sounding line at the playhead. */
function heads(g: CanvasRenderingContext2D, p: Prepared, view: View, t: number, dpr: number, r0: number) {
  g.save();
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.globalCompositeOperation = 'lighter';
  for (const i of activeAt(p.compiled, t)) {
    const v = p.compiled.voices[i];
    const pitch = pitchAt(v, t);
    if (pitch === null) continue;
    const o = opacityAt(v, t);
    if (o < OPACITY_EPS) continue;
    const x = timeToX(view, t);
    const y = pitchToY(view, pitch);
    const c = voiceColour(p, i);
    const r = r0;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, hexA(c, 0.32 * Math.min(1, o)));
    grad.addColorStop(0.3, hexA(c, 0.08 * Math.min(1, o)));
    grad.addColorStop(1, hexA(c, 0));
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  g.restore();
}

/** Night drive's sky: deep blue-black, a faint horizon glow and drifting pitch rules (parallax). */
function sky(g: CanvasRenderingContext2D, W: number, H: number, dpr: number, t: number) {
  g.save();
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.globalCompositeOperation = 'destination-over';
  // Drawn back to front under what's there, so stars first, then the gradient.
  const drift = (t * 6) % 40;
  g.globalAlpha = 1;
  for (let k = 0; k < 140; k++) {
    // Deterministic scatter (golden ratio), drifting left at a sixth of the score's speed.
    const fx = (k * 0.6180339887) % 1;
    const fy = (k * 0.7548776662 + 0.13) % 1;
    const x = (((fx * (W + 40) - drift * (1 + (k % 3))) % (W + 40)) + W + 40) % (W + 40) - 20;
    const y = fy * H;
    const a = 0.05 + 0.12 * ((k * 0.381966) % 1);
    g.fillStyle = `rgba(190, 205, 255, ${a})`;
    g.fillRect(x, y, 1.1, 1.1);
  }
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#020308');
  grad.addColorStop(0.6, '#04060f');
  grad.addColorStop(1, '#080c1c');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  g.restore();
}

/** Cuts the past away with distance from the playhead (lines fade to the sky behind). */
function trailFade(g: CanvasRenderingContext2D, view: View, dpr: number, len: number) {
  const x = view.xHead;
  g.save();
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.globalCompositeOperation = 'destination-out';
  const grad = g.createLinearGradient(x - 6, 0, x - len, 0);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(0.35, 'rgba(0,0,0,0.45)');
  grad.addColorStop(1, 'rgba(0,0,0,1)');
  g.fillStyle = grad;
  g.fillRect(0, 0, Math.max(0, x - 6), view.height);
  g.restore();
}

// ---------------------------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------------------------

function spec(p: Prepared): string {
  const k = keyAt(p.compiled, 0);
  const bpm = p.piece.view.gridBpm;
  const lines = p.compiled.voices.length;
  const parts = [keyName(k)];
  if (bpm) parts.push(`${Math.round(bpm)} BPM`);
  parts.push(`${lines} LINES`, formatTime(p.music).replace(/\.\d$/, ''));
  return parts.join('  ·  ').toUpperCase();
}

function smooth(x: number): number {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
}

/** How much of the opening text shows at τ: in over 0.3–1.0 s, out over LEAD+2.5 → LEAD+4. */
function openAlpha(tau: number): number {
  return smooth((tau - 0.2) / 0.7) * (1 - smooth((tau - LEAD - 2.5) / 1.5));
}

function letterSpaced(g: CanvasRenderingContext2D, text: string, x: number, y: number, track: number) {
  g.letterSpacing = `${track}px`;
  g.fillText(text, x, y);
  g.letterSpacing = '0px';
}

function sectionAt(p: Prepared, t: number): string {
  let label = '';
  let at = -1;
  for (const m of p.piece.moments) {
    if (m.label && m.at <= t + 1e-6 && m.at >= at) {
      // Prefer the musical description (first label at a time).
      if (m.at > at) label = m.label;
      at = m.at;
    }
  }
  return label;
}

// ---------------------------------------------------------------------------------------------
// Per-direction overlays
// ---------------------------------------------------------------------------------------------

function luminousText(g: CanvasRenderingContext2D, p: Prepared, W: number, H: number, dpr: number, tau: number, end: number) {
  const portrait = H > W;
  g.save();
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const a = Math.max(openAlpha(tau), end);
  if (a > 0) {
    const m = portrait ? W * 0.09 : W * 0.06;
    const px = portrait ? 34 : 40;
    g.globalAlpha = a;
    g.textAlign = 'left';
    g.fillStyle = '#f3efe6';
    g.font = `400 ${px}px ${DEFAULT_SERIF}`;
    const y = portrait ? H * 0.16 : H - m;
    g.fillText(p.piece.meta.title, m, y);
    g.font = `500 ${portrait ? 8.5 : 8}px ${MONO}`;
    g.fillStyle = 'rgba(243,239,230,0.55)';
    letterSpaced(g, spec(p), m + 2, y + (portrait ? 20 : 20), 1.6);
  }
  g.restore();
}

/** A whole-piece strip (the minimap), drawn once per piece and aspect. */
function minimap(p: Prepared, w: number, h: number, dpr: number): HTMLCanvasElement {
  if (p.minimap) return p.minimap;
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * dpr);
  c.height = Math.ceil(h * dpr);
  const g = c.getContext('2d')!;
  const style = {
    ...p.fo.style,
    futureOpacity: 1,
    heads: false,
    playhead: false,
    hud: false,
    guides: false,
    bars: undefined,
    glow: 0,
    vignette: 0,
    sections: false,
    markers: false,
    lineScale: 0.6,
    pulseMarks: false,
    levelOpacity: false,
    tokens: { ...p.fo.style.tokens, paper: 'transparent' },
    paint: undefined,
    pads: { top: 2, bottom: 2 },
  };
  delete (style as { aheadHidden?: boolean }).aheadHidden;
  drawScore(g, p.compiled, { start: 0, window: p.compiled.duration }, style, p.compiled.duration, { width: w, height: h }, dpr);
  p.minimap = c;
  return c;
}

function panelChrome(
  g: CanvasRenderingContext2D,
  p: Prepared,
  view: View | null,
  W: number,
  H: number,
  dpr: number,
  tau: number,
  t: number,
  end: number,
) {
  const portrait = H > W;
  const ACC = '#ff8f5a';
  const INK = '#e4e8ee';
  const INK2 = '#8d97a5';
  const RULE = '#262c36';
  const m = portrait ? 14 : 16;
  g.save();
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.globalAlpha = 1;
  const topY = portrait ? m + 32 : m + 18;
  const stripH = portrait ? 34 : 26;
  const botY = H - m - stripH - (portrait ? 54 : 26);
  g.fillStyle = p.bg;
  g.fillRect(0, 0, W, topY);
  g.fillRect(0, botY, W, H - botY);
  // Top bar: brand, title, time.
  const fs = portrait ? 8.5 : 8.5;
  g.font = `500 ${fs}px ${MONO}`;
  g.textBaseline = 'alphabetic';
  g.fillStyle = INK2;
  g.textAlign = 'left';
  letterSpaced(g, 'ALGORHYTHMS', m, m + 8, 1.4);
  g.fillStyle = INK;
  g.font = `600 ${fs}px ${MONO}`;
  const titleX = portrait ? m : m + 96;
  letterSpaced(g, p.piece.meta.title.toUpperCase(), titleX, portrait ? m + 22 : m + 8, 1.4);
  g.textAlign = 'right';
  g.font = `500 ${portrait ? 10 : 10}px ${MONO}`;
  g.fillStyle = INK;
  g.fillText(`${formatTime(t)} / ${formatTime(p.music)}`, W - m, m + 9);
  g.textAlign = 'left';
  // Rules under the top bar and above the bottom panel; the scope is clipped to between them.

  g.strokeStyle = RULE;
  g.lineWidth = 0.75;
  g.beginPath();
  g.moveTo(m, topY);
  g.lineTo(W - m, topY);
  g.moveTo(m, botY);
  g.lineTo(W - m, botY);
  g.stroke();
  // Readouts row.
  const chord = chordAt(p.compiled, t);
  const key = keyAt(p.compiled, t);
  const sounding = activeAt(p.compiled, t).length;
  const readouts: [string, string][] = [
    ['SECTION', sectionAt(p, t).toUpperCase() || '—'],
    ['CHORD', chord?.label ?? '—'],
    ['KEY', keyName(key).toUpperCase()],
    ['LINES', `${sounding} / ${p.compiled.voices.length}`],
  ];
  if (end < 1) {
    g.globalAlpha = 1 - end;
    const cols = portrait ? 2 : 4;
    const colW = (W - 2 * m) / cols;
    readouts.forEach(([k, v], i) => {
      const cx = m + (i % cols) * colW;
      const cy = botY + 12 + Math.floor(i / cols) * 26;
      g.font = `500 6.5px ${MONO}`;
      g.fillStyle = INK2;
      letterSpaced(g, k, cx, cy, 1.2);
      g.font = `500 ${portrait ? 10 : 10}px ${MONO}`;
      g.fillStyle = k === 'CHORD' ? ACC : INK;
      g.fillText(v, cx, cy + 12);
    });
    g.globalAlpha = 1;
  }
  // Minimap with the window bracket.
  const sx = m;
  const sy = H - m - stripH;
  const sw = W - 2 * m;
  g.fillStyle = '#0e1217';
  g.fillRect(sx, sy, sw, stripH);
  g.strokeStyle = RULE;
  g.strokeRect(sx + 0.5, sy + 0.5, sw - 1, stripH - 1);
  const mm = minimap(p, sw, stripH, dpr);
  g.globalAlpha = 0.85;
  g.drawImage(mm, sx, sy, sw, stripH);
  g.globalAlpha = 1;
  const D = p.compiled.duration;
  if (view && end < 1) {
    const x0 = sx + (Math.max(0, view.tL) / D) * sw;
    const x1 = sx + (Math.min(D, view.tR) / D) * sw;
    g.fillStyle = 'rgba(255,143,90,0.08)';
    g.fillRect(x0, sy, x1 - x0, stripH);
    g.strokeStyle = 'rgba(255,143,90,0.6)';
    g.strokeRect(x0 + 0.5, sy + 0.5, x1 - x0 - 1, stripH - 1);
    const xh = sx + (t / D) * sw;
    g.fillStyle = ACC;
    g.fillRect(xh - 0.5, sy - 3, 1, stripH + 6);
  }
  // Section ticks under the strip.
  g.fillStyle = INK2;
  for (const mo of p.piece.moments) {
    if (!mo.label) continue;
    const x = sx + (mo.at / D) * sw;
    g.fillRect(x, sy + stripH, 0.75, 3);
  }
  // Corner brackets round the scope.
  g.strokeStyle = '#3a4350';
  g.lineWidth = 1;
  const c = 8;
  const box = [m, topY + 6, W - m, botY - 6];
  g.beginPath();
  for (const [x, y, dx, dy] of [
    [box[0], box[1], 1, 1],
    [box[2], box[1], -1, 1],
    [box[0], box[3], 1, -1],
    [box[2], box[3], -1, -1],
  ]) {
    g.moveTo(x + dx * c, y);
    g.lineTo(x, y);
    g.lineTo(x, y + dy * c);
  }
  g.stroke();
  // End card: the spec sheet takes the readouts' place.
  if (end > 0) {
    g.globalAlpha = end;
    g.font = `600 ${portrait ? 12 : 12}px ${MONO}`;
    g.fillStyle = INK;
    letterSpaced(g, p.piece.meta.title.toUpperCase(), m, botY + 22, 2);
    g.font = `500 7px ${MONO}`;
    g.fillStyle = INK2;
    const tw = portrait ? 0 : g.measureText(p.piece.meta.title).width * 1.9 + 40;
    letterSpaced(g, spec(p), m + tw, portrait ? botY + 36 : botY + 21, 1.2);
    let lx = m;
    const ly = portrait ? botY + 50 : botY + 21;
    if (!portrait) {
      g.textAlign = 'right';
      lx = W - m;
      for (const [name, col] of Object.entries(p.parts).reverse()) {
        if (!name) continue;
        g.fillStyle = INK;
        letterSpaced(g, name.toUpperCase(), lx, ly, 1);
        const w = g.measureText(name.toUpperCase()).width + name.length;
        g.fillStyle = col;
        g.fillRect(lx - w - 6, ly - 7, 2, 8);
        lx -= w + 18;
      }
      g.textAlign = 'left';
    } else {
      for (const [name, col] of Object.entries(p.parts)) {
        if (!name) continue;
        g.fillStyle = col;
        g.fillRect(lx, ly - 7, 2, 8);
        g.fillStyle = INK;
        letterSpaced(g, name.toUpperCase(), lx + 6, ly, 1);
        lx += g.measureText(name.toUpperCase()).width + name.length + 18;
      }
    }
    g.globalAlpha = 1;
  }
  // Opening: the spec sheet over the empty scope.
  const a = openAlpha(tau) * (1 - end);
  if (a > 0) {
    g.globalAlpha = a;
    const cx = portrait ? m + 6 : m + 24;
    const cy = portrait ? H * 0.28 : H * 0.36;
    g.fillStyle = 'rgba(11,14,18,0.82)';
    g.fillRect(cx - 8, cy - 30, portrait ? W - 2 * m - 4 : 380, portrait ? 92 : 78);
    g.fillStyle = ACC;
    g.fillRect(cx - 8, cy - 30, 2, portrait ? 92 : 78);
    g.font = `600 ${portrait ? 20 : 24}px ${MONO}`;
    g.fillStyle = INK;
    letterSpaced(g, p.piece.meta.title.toUpperCase(), cx + 4, cy, portrait ? 2 : 3);
    g.font = `500 7.5px ${MONO}`;
    g.fillStyle = INK2;
    const s = spec(p);
    if (portrait) {
      const parts = s.split('  ·  ');
      letterSpaced(g, parts.slice(0, 2).join('  ·  '), cx + 5, cy + 20, 1.2);
      letterSpaced(g, parts.slice(2).join('  ·  '), cx + 5, cy + 32, 1.2);
    } else letterSpaced(g, s, cx + 5, cy + 20, 1.2);
    // Part legend: coloured ticks, as the app's channel list.
    g.font = `500 7.5px ${MONO}`;
    let lx = cx + 5;
    const ly = cy + (portrait ? 50 : 38);
    for (const [name, col] of Object.entries(p.parts)) {
      if (!name) continue;
      g.fillStyle = col;
      g.fillRect(lx, ly - 6, 2, 8);
      g.fillStyle = INK;
      letterSpaced(g, name.toUpperCase(), lx + 6, ly + 1, 1);
      lx += g.measureText(name.toUpperCase()).width + name.length * 1 + 18;
    }
  }
  g.restore();
}

function driveText(g: CanvasRenderingContext2D, p: Prepared, W: number, H: number, dpr: number, tau: number, end: number) {
  const portrait = H > W;
  const a = Math.max(openAlpha(tau), end);
  if (!(a > 0)) return;
  g.save();
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.globalAlpha = a;
  g.textAlign = 'center';
  g.fillStyle = '#eef0ff';
  g.font = `300 ${portrait ? 26 : 30}px ${DEFAULT_SERIF}`;
  g.letterSpacing = portrait ? '4px' : '6px';
  const y = portrait ? (end > 0 ? H * 0.1 : H * 0.2) : end > 0 ? H * 0.085 : H * 0.42;
  g.fillText(p.piece.meta.title.toUpperCase(), W / 2, y);
  g.letterSpacing = '0px';
  g.font = `500 7.5px ${MONO}`;
  g.fillStyle = 'rgba(200,210,255,0.5)';
  g.letterSpacing = '2px';
  g.fillText(spec(p), W / 2, y + 20);
  g.letterSpacing = '0px';
  g.restore();
}

/** The finished poster (the end card) added faintly over the frame: what's still to come. */
const finished = new Map<string, HTMLCanvasElement>();
function ahead(g: CanvasRenderingContext2D, p: Prepared, w: number, h: number, a: number) {
  const key = `${p.name}|${w}x${h}`;
  let c = finished.get(key);
  if (!c) {
    c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    drawEndCard(c.getContext('2d')!, p.compiled, p.fo, 1, false);
    finished.set(key, c);
  }
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = a;
  g.drawImage(c, 0, 0);
  g.restore();
}

// ---------------------------------------------------------------------------------------------
// The frame
// ---------------------------------------------------------------------------------------------

/** The share of the end card at τ (the renderer's crossfade, END_FADE = 2 s). */
function endShare(p: Prepared, tau: number): number {
  if (p.dir === 'today') return 0;
  return smooth((tau - p.lead - p.music) / 2);
}

function frame(
  canvas: HTMLCanvasElement,
  name: string,
  json: unknown,
  dir: Dir,
  aspect: VideoAspect,
  size: '720' | '1080',
  tau: number,
): { t: number; length: number } {
  const p = prepare(name, json, dir, aspect, size);
  const px = videoSize(aspect, size);
  if (canvas.width !== px.width || canvas.height !== px.height) {
    canvas.width = px.width;
    canvas.height = px.height;
  }
  const g = canvas.getContext('2d')!;
  const lay = videoLayout(aspect, size);
  const t = scoreTime(p, tau);
  const end = endShare(p, tau);
  const view: View = drawVideoMoment(g, p.compiled, p.fo, tau);
  const W = lay.width;
  const H = lay.height;
  const dpr = lay.dpr;
  const scale = dpr / 2.25;
  if (dir === 'luminous') {
    if (end < 1) heads(g, p, view, t, dpr, 16);
    bloom(g, px.width, px.height, 0.75, scale, '#05060a');
    luminousText(g, p, W, H, dpr, tau, end);
  } else if (dir === 'panel') {
    panelChrome(g, p, view, W, H, dpr, tau, t, end);
  } else if (dir === 'poster') {
    if (end < 1) ahead(g, p, px.width, px.height, 0.22 * (1 - end));
    bloom(g, px.width, px.height, 0.5, scale, p.bg);
  } else if (dir === 'drive') {
    if (end < 1) {
      trailFade(g, view, dpr, W * (aspect === '16:9' ? 0.62 : 0.6));
      heads(g, p, view, t, dpr, 22);
    }
    bloom(g, px.width, px.height, 0.7, scale, null);
    sky(g, W, H, dpr, t);
    driveText(g, p, W, H, dpr, tau, end);
  }
  // The fades, over the overlays too (the renderer's own are off for the study).
  if (dir !== 'today') {
    const fi = 1 - smooth(tau / 0.8);
    const fo = smooth((tau - (p.length - 1.5)) / 1.5);
    const black = Math.max(fi, fo);
    if (black > 0) {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = black;
      g.fillStyle = '#000';
      g.fillRect(0, 0, px.width, px.height);
      g.globalAlpha = 1;
    }
  }
  return { t, length: p.length };
}

/** Video length (s) and music start for a direction. */
function info(name: string, json: unknown, dir: Dir, aspect: VideoAspect) {
  const p = prepare(name, json, dir, aspect, '1080');
  return { length: p.length, lead: p.lead, music: p.music };
}

(globalThis as unknown as { study: unknown }).study = { frame, info };
