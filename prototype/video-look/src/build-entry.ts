/**
 * The V-B build's frames (prototype, not app code): a piece drawn exactly as the app's export
 * draws it (piece record → `formForPiece` → `videoOptions` → `frameOptions` → `drawVideoMoment`),
 * with the YouTube preset's opening and ending (title card on, a 10 s end card). render.mjs
 * bundles this file twice: against this tree's src (new) and the base commit's (today), so the
 * two looks come from their own code. Only APIs both trees share are used here.
 */
import { compile } from '../../../src/core/compiler/compile';
import { parsePiece } from '../../../src/core/schema';
import type { CompiledScore, Piece } from '../../../src/core/types';
import { DEFAULT_EXPORT_FORM, videoOptions } from '../../../src/app/export-options';
import { formForPiece, videoContextFor } from '../../../src/app/video-doc';
import { frameOptions } from '../../../src/app/video-export';
import {
  drawThumbnail,
  drawVideoMoment,
  videoSize,
  videoSpan,
  type VideoAspect,
  type VideoFrameOptions,
} from '../../../src/render/video';

interface Prepared {
  piece: Piece;
  compiled: CompiledScore;
  fo: VideoFrameOptions;
  music: number;
  length: number;
}
const cache = new Map<string, Prepared>();

function prepare(
  name: string,
  json: unknown,
  aspect: VideoAspect,
  size: '720' | '1080',
  readout: boolean,
): Prepared {
  const key = `${name}|${aspect}|${size}|${readout}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const parsed = parsePiece(json);
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  const piece = parsed.piece;
  const compiled = compile(piece);
  const live = {
    dark: true,
    colors: piece.view.colors,
    window: piece.view.window,
    duration: compiled.duration,
    loop: null,
  };
  const ctx = videoContextFor(piece, live);
  const form = {
    ...formForPiece({ ...DEFAULT_EXPORT_FORM }, piece),
    videoAspect: aspect,
    videoSize: size,
    videoTitleCard: true,
    videoEndCard: 10 as const,
    videoReadout: readout,
  };
  const vo = videoOptions(form, piece, ctx);
  const fo = frameOptions(piece, vo, compiled);
  const span = videoSpan(compiled.duration, fo.section);
  const p = { piece, compiled, fo, music: span.end - span.start, length: fo.length ?? 0 };
  cache.set(key, p);
  return p;
}

function frame(
  canvas: HTMLCanvasElement,
  name: string,
  json: unknown,
  aspect: VideoAspect,
  size: '720' | '1080',
  tau: number,
  readout = true,
): void {
  const p = prepare(name, json, aspect, size, readout);
  const px = videoSize(aspect, size);
  if (canvas.width !== px.width || canvas.height !== px.height) {
    canvas.width = px.width;
    canvas.height = px.height;
  }
  drawVideoMoment(canvas.getContext('2d')!, p.compiled, p.fo, tau);
}

function thumb(canvas: HTMLCanvasElement, name: string, json: unknown, at: number | 'whole'): void {
  const p = prepare(name, json, '16:9', '720', true);
  canvas.width = 1280;
  canvas.height = 720;
  drawThumbnail(canvas.getContext('2d')!, p.compiled, p.fo, {
    at,
    title: p.fo.bookends?.title ?? { text: p.piece.meta.title },
  });
}

function info(name: string, json: unknown, aspect: VideoAspect) {
  const p = prepare(name, json, aspect, '1080', true);
  return { music: p.music, length: p.length };
}

(globalThis as unknown as { build: unknown }).build = { frame, thumb, info };
