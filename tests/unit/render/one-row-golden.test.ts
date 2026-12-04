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

/**
 * SVG hashes per case for FRAMES: pinned at a3a68ec, re-pinned in phase 1 O5 (the HUD's "notes"
 * → "lines") and for the video look (V-B, 2026-12-03: brighter, room, readout, title blocks), and for the readout's audible line
 * count (2026-12-03; frame 0 only).
 */
const GOLDEN: Record<string, string[]> = {
  follow: ['c29c99b5f4256b8f', '4e7f2d1d82de8ece', 'dfb63fdf07931687', 'bc7be7700dc173f5'],
  whole: ['b89d8894f2f08597', 'ab0d068cb70cb9e9', '1125f92c971f70e2', '32df64a95ea1296b'],
  auto: ['2d1f839ff6b9d063', 'a289431b766d9b5e', '5ec863665ad81bfc', '32df64a95ea1296b'],
  portrait: ['0dd20f0946e95887', 'a1f5e126dfc91578', 'dde0dea5138fb95c', 'd73141fb4acf7e0a'],
  square: ['a7a6b04651c870ca', '36e266dfef3608f8', 'b74aed00559e83eb', '82b9ac333be92eed'],
  keys: ['8195fcaa3fc44916', '45d40ed68c82bf6c', '38c0bb38a7c1bad7', '5d253f78c3366ac7'],
  section: ['d1267b817e2302e9', '0ede92fdc011099c', 'a710bb7590a7ac55', 'a710bb7590a7ac55'],
  look: ['8311aab79857d5ff', '0c7793600b8fffec', '294fac5821dfdfcd', '944552a948957d73'],
  bookends: ['902eb781c323cd96', 'df2b021a6ae466b4', 'ad405df72d34f4c4', 'c084d393381f35ad'],
};
/** The thumbnail: the video look's title block (V-B), outlined in the background's colour. */
const THUMB = '3ec9c4aa91031f89';
const END = 'c084d393381f35ad';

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
