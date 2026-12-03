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
 * → "lines") and for the video look (V-B, 2026-12-03: brighter, room, readout, title blocks).
 */
const GOLDEN: Record<string, string[]> = {
  follow: ['64d58438d09d70e5', '38070c6781bd28d7', 'ea541addaaeeb11c', '34d4fee7c6684a6d'],
  whole: ['77b11a234cdcfc54', '08f4cb2d539683ad', '8442dab419202d4f', '9e7e2ae3fca5bc6b'],
  auto: ['3e77c6fdb5a48a08', '81e30f0961c4d597', '0e763ef5db0b69e6', '9e7e2ae3fca5bc6b'],
  portrait: ['e98c12224a5d86a0', '6ae4401c87e8d70f', 'ff5c9c996dc52daa', 'a7bac1b542ed8536'],
  square: ['198bdccd8502a886', '366f6c1574942712', 'fd653ba83bd02089', 'ca687285aa33dec9'],
  keys: ['8220a0246cf838dd', '7d47c7bb508c2c51', '80d5e838488c7f26', '6e007565dc7af718'],
  section: ['c54f9bb21aa3a573', 'cdc1fdd3b0a0c30d', 'b3ffd356f4ae71a9', 'b3ffd356f4ae71a9'],
  look: ['ff5b33a13c8582de', '0c7793600b8fffec', '294fac5821dfdfcd', '944552a948957d73'],
  bookends: ['e5ef04d0dabe591f', 'e63a3414a7830977', '0d9c8278c7174f8f', '9b24010604d0853e'],
};
/** The thumbnail: the video look's title block (V-B), outlined in the background's colour. */
const THUMB = '45ec5ac6792d3751';
const END = '9b24010604d0853e';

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
