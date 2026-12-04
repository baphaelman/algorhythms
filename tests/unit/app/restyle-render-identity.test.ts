/**
 * Phase 2 B: the Poster and Video restyle must not change the picture. The poster export (its SVG,
 * the same layout and drawing as the PNG) and a video frame for Night Sleeper and Late Bloom hash
 * to the values pinned at origin/main 76f27b6, before the restyle.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compile } from '../../../src/core/compiler/compile';
import { parsePiece } from '../../../src/core/schema';
import type { Piece } from '../../../src/core/types';
import { DEFAULT_EXPORT_FORM, posterOptions, videoOptions } from '../../../src/app/export-options';
import { renderPosterLayoutSvg } from '../../../src/app/poster-export';
import { formForPiece, videoContextFor } from '../../../src/app/video-doc';
import { frameOptions } from '../../../src/app/video-export';
import { drawVideoFrame } from '../../../src/render';
import { SvgContext, asCtx2D } from '../../../src/render/svg';

const ROOT = join(import.meta.dirname, '../../../examples');
const load = (f: string): Piece => {
  const r = parsePiece(readFileSync(join(ROOT, f), 'utf8'));
  if (!r.ok) throw new Error(r.errors.join('; '));
  return r.piece;
};
const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16);

const SONGS = {
  'night-sleeper': 'experiments/night-sleeper.algorhythms.json',
  'late-bloom': 'songs/late-bloom.algorhythms.json',
} as const;

function pictures(file: string): { poster: string; frame: string } {
  const piece = load(file);
  const compiled = compile(piece);
  const app = { dark: true, colors: 'pitch' as const, window: 20, duration: compiled.duration };
  const form = formForPiece(DEFAULT_EXPORT_FORM, piece);
  const poster = renderPosterLayoutSvg(piece, posterOptions(form, piece, app), compiled);
  const ctx = videoContextFor(piece, app);
  const o = videoOptions(form, piece, ctx);
  const svg = new SvgContext(1280, 720);
  drawVideoFrame(asCtx2D(svg), compiled, frameOptions(piece, o, compiled), 40, 30);
  return { poster: hash(poster), frame: hash(svg.toSvg()) };
}

/** Posters pinned at 76f27b6 (before the restyle); frames re-pinned for the video look (V-B) and the audible line count. */
const PINNED: Record<keyof typeof SONGS, { poster: string; frame: string }> = {
  'night-sleeper': { poster: 'a32c13650dc2b82d', frame: '4244dfc70bcb0f5d' },
  'late-bloom': { poster: '3d7fc61a4923f59e', frame: '8059a674a75807a4' },
};

describe('the restyle keeps the pictures', () => {
  for (const [id, file] of Object.entries(SONGS) as [keyof typeof SONGS, string][]) {
    it(`${id}: poster export and a video frame are unchanged`, () => {
      expect(pictures(file)).toEqual(PINNED[id]);
    });
  }
});
