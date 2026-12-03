/**
 * One row is today's video (PLAN.md §15 M15 *Accept when*): with no poster, frames drawn after M15
 * are exactly the frames drawn before it. The hashes were taken from the SVG of each frame at the
 * M15 V1 contract commit (a3a68ec), before the poster renderer.
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { frameOptions, type VideoOptions } from '../../../src/app/video-export';
import { compile } from '../../../src/core/compiler/compile';
import { FADES_CLASSIC } from '../../../src/core/compiler/fades';
import { parsePiece } from '../../../src/core/schema';
import type { Piece } from '../../../src/core/types';
import { EXPORT_LOOK } from '../../../src/render/look';
import { SvgContext, asCtx2D } from '../../../src/render/svg';
import {
  drawThumbnail,
  drawVideoFrame,
  drawVideoMoment,
  videoSize,
} from '../../../src/render/video';

const SONGS = join(import.meta.dirname, '../../../examples/songs');
function song(name: string): Piece {
  const r = parsePiece(JSON.parse(readFileSync(join(SONGS, `${name}.algorhythms.json`), 'utf8')));
  if (!r.ok) throw new Error(r.errors.join('; '));
  return r.piece;
}
// Classic fades (M13 K4): the hashes predate fades by default, which change the drawn fade-ins.
const KITE = song('kite-day');
KITE.defaults.fades = { ...FADES_CLASSIC };
const KITE_C = compile(KITE);

const BASE: VideoOptions = {
  aspect: '16:9',
  size: '720',
  fps: 30,
  theme: 'dark',
  hud: true,
  thickness: true,
  camera: 'follow',
  window: 20,
};

const CASES: Record<string, VideoOptions> = {
  follow: BASE,
  whole: { ...BASE, camera: 'whole' },
  auto: { ...BASE, camera: 'auto' },
  portrait: { ...BASE, aspect: '9:16', theme: 'light' },
  square: { ...BASE, aspect: '1:1', followAt: 0.5 },
  keys: {
    ...BASE,
    camera: 'keys',
    keys: [
      { at: 0, window: 10, place: 0.3, pitch: 60, range: 30 },
      { at: 40, window: 30, place: 0.5, pitch: 64, range: 40 },
    ],
  },
  section: { ...BASE, section: { start: 20, end: 60 } },
  look: { ...BASE, look: { ...EXPORT_LOOK, glow: 0.5, vignette: 0.4, future: 'dimmed' } },
  bookends: {
    ...BASE,
    bookends: { fadeIn: 1, leadIn: 1, title: { text: 'Kite Day' }, endCard: 5, credit: 'Made' },
  },
};

const hash = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 16);

function frameHash(o: VideoOptions, k: number): string {
  const px = videoSize(o.aspect, o.size);
  const svg = new SvgContext(px.width, px.height);
  drawVideoFrame(asCtx2D(svg), KITE_C, frameOptions(KITE, o, KITE_C), k, o.fps);
  return hash(svg.toSvg());
}

const FRAMES = [0, 900, 2400, 5000];

/** SVG hashes at a3a68ec, per case, for FRAMES; re-pinned in phase 1 O5 for the HUD's "notes" → "lines" only. */
const GOLDEN: Record<string, string[]> = {
  follow: ['54ddd3270d0516f0', '2b83cc516afcbe1b', 'b897553db59efd4f', '7071503038052a29'],
  whole: ['1a14b1400e7c997c', '87f76cda0fcbd25b', '7a66937663a43d93', '30f5e90a22bec856'],
  auto: ['50416568d5b068fe', '26c7267cce93988d', '0fc60d4e25088081', '30f5e90a22bec856'],
  portrait: ['c9fd0e6061632a9f', 'de8da611140f7d4b', 'a1aadc00b885d2e1', 'c2e847e79c1a4890'],
  square: ['a5a77e70ddc7c3ba', '57f7c634d153d86f', 'a0dd04101ce845bf', 'cad1fe57a22d06d8'],
  keys: ['0547581949b988d6', '5ca82503570dd9b5', '81a8f62a0a4e43c0', '7a9bb4ab645b1cdf'],
  section: ['d1e9e2bf3b2f95df', 'b2ec7e6174ac6fc0', 'acd5113afd5e9ba2', 'acd5113afd5e9ba2'],
  look: ['6cde4645707848cf', 'e0fd7f38a33f94ba', '59c37c1d0359e3cc', '0411bdc3480e1324'],
  bookends: ['bc9780d9748fa9db', 'c289289184191455', 'a54e381e7ced79f5', 'cc6efe3725360e6a'],
};
/** The thumbnail, re-pinned for the clean title (a film title, no scrim, outlined over lines; build log 2026-12-03). */
const THUMB = '3e5a35d70261f124';
const END = 'cc6efe3725360e6a';

describe('One row draws today’s frames', () => {
  it('with no poster, every case is the same SVG as before M15', () => {
    for (const [name, o] of Object.entries(CASES))
      expect(
        FRAMES.map((k) => frameHash(o, k)),
        name,
      ).toEqual(GOLDEN[name]);
  });

  it('frame row, set or by default, on a piece without a poster', () => {
    for (const name of ['follow', 'bookends'])
      expect(FRAMES.map((k) => frameHash({ ...CASES[name], frame: 'row' }, k))).toEqual(
        GOLDEN[name],
      );
  });

  it('the thumbnail and the end card', () => {
    const fo = frameOptions(KITE, BASE, KITE_C);
    const svg = new SvgContext(1280, 720);
    drawThumbnail(asCtx2D(svg), KITE_C, fo, { at: 'whole', title: { text: 'Kite' } });
    expect(hash(svg.toSvg())).toBe(THUMB);
    const b = frameOptions(KITE, CASES.bookends, KITE_C);
    const svg2 = new SvgContext(1280, 720);
    drawVideoMoment(asCtx2D(svg2), KITE_C, b, (b.length ?? 0) - 1);
    expect(hash(svg2.toSvg())).toBe(END);
  });
});
