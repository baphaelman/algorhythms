/**
 * The video look (V-B): the readout's layout clear of itself and of the plot at every aspect, the
 * title block and the readout never shown together, keys spelled with ♭ and ♯, the brightness
 * lift, and the frames it draws (One row only; Over the poster unchanged).
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_EXPORT_FORM, videoOptions } from '../../../src/app/export-options';
import { formWithRecord, recordFromForm } from '../../../src/app/video-doc';
import { frameOptions, type VideoOptions } from '../../../src/app/video-export';
import { compile } from '../../../src/core/compiler/compile';
import { parsePiece } from '../../../src/core/schema';
import type { Piece } from '../../../src/core/types';
import { SvgContext, asCtx2D } from '../../../src/render/svg';
import type { ScoreStyle } from '../../../src/render/types';
import {
  END_FADE,
  TITLE_AT,
  bookendsAt,
  chromeTitleBlock,
  drawVideoMoment,
  endTitleAlpha,
  readoutAlpha,
  titleAlpha,
  videoLayout,
  videoSize,
  type VideoAspect,
} from '../../../src/render/video';
import {
  READOUT_LABEL,
  READOUT_SMALL,
  READOUT_TIME,
  READOUT_TRACK,
  READOUT_VALUE,
  VIDEO_LIFT,
  chromePads,
  chromeStyle,
  keySpelled,
  readoutLayout,
  type Box,
} from '../../../src/render/video-chrome';

const load = (f: string): Piece => {
  const r = parsePiece(readFileSync(join(import.meta.dirname, '../../../examples', f), 'utf8'));
  if (!r.ok) throw new Error(r.errors.join('; '));
  return r.piece;
};
const KITE = load('songs/kite-day.algorhythms.json');
const KITE_C = compile(KITE);
const ASPECTS: VideoAspect[] = ['16:9', '9:16', '1:1'];

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (a: Box, W: number, H: number) =>
  a.x >= 0 && a.y >= 0 && a.x + a.w <= W + 1e-9 && a.y + a.h <= H + 1e-9;
/** Mono capitals' box from a baseline (cap height 0.75 em, descent 0.25 em). */
const textBox = (x: number, y: number, chars: number, px: number, track = 0): Box => ({
  x,
  y: y - 0.75 * px,
  w: chars * (0.6 * px + track),
  h: px,
});

describe('readout layout', () => {
  for (const aspect of ASPECTS) {
    it(`${aspect}: nothing overlaps, everything is in the frame and clear of the plot`, () => {
      const { width: W, height: H } = videoLayout(aspect, '1080');
      const L = readoutLayout(W, H);
      expect(L.stacked).toBe(aspect !== '16:9');
      const brand = textBox(L.brand.x, L.brand.y, 11, READOUT_SMALL, READOUT_TRACK * READOUT_SMALL);
      const time = textBox(0, L.time.y, 17, READOUT_TIME);
      time.x = L.time.x - time.w;
      const title: Box = {
        x: L.title.x,
        y: L.title.y - 0.75 * READOUT_SMALL,
        w: L.title.w,
        h: READOUT_SMALL,
      };
      const top = [brand, title, time];
      for (let i = 0; i < top.length; i++) {
        expect(inside(top[i], W, H), `top ${i}`).toBe(true);
        for (let j = i + 1; j < top.length; j++)
          expect(overlaps(top[i], top[j]), `top ${i}/${j}`).toBe(false);
        expect(top[i].y + top[i].h).toBeLessThanOrEqual(L.rule);
      }
      // Each readout: its label over its value, in its own column.
      const cells = L.cells.map((c) => ({
        x: c.x,
        y: c.labelY - 0.75 * READOUT_LABEL,
        w: c.w,
        h: c.valueY + 0.25 * READOUT_VALUE - (c.labelY - 0.75 * READOUT_LABEL),
      }));
      for (let i = 0; i < cells.length; i++) {
        expect(inside(cells[i], W, H), `cell ${i}`).toBe(true);
        expect(L.cells[i].labelY).toBeLessThan(L.cells[i].valueY - READOUT_VALUE * 0.75);
        for (let j = i + 1; j < cells.length; j++)
          expect(overlaps(cells[i], cells[j]), `cells ${i}/${j}`).toBe(false);
        expect(overlaps(cells[i], L.top)).toBe(false);
      }
      // The plot (between the pads) is clear of the top bar and the bottom row.
      const pads = chromePads(W, H, true);
      const plot: Box = { x: 0, y: pads.top, w: W, h: H - pads.top - pads.bottom };
      expect(plot.h).toBeGreaterThan(0.5 * H);
      expect(overlaps(plot, L.top)).toBe(false);
      expect(overlaps(plot, L.bottom)).toBe(false);
      for (const c of cells) expect(overlaps(plot, c)).toBe(false);
      // The title block sits in the bottom room, clear of the plot and the top bar.
      const svg = new SvgContext(1920, 1080);
      const style = chromeStyle(frameOptions(KITE, plainOpts(aspect), KITE_C).style, W, H, true);
      const block = chromeTitleBlock(asCtx2D(svg), { width: W, height: H }, style, {
        text: 'A Rather Long Piece Title',
        subtitle: 'E♭ LYDIAN · 108 BPM · 26 LINES · 01:53',
      })!;
      expect(inside(block.box, W, H)).toBe(true);
      expect(block.box.y).toBeGreaterThanOrEqual(H - pads.bottom - 0.02 * H);
      expect(overlaps(block.box, L.top)).toBe(false);
    });
  }

  it('a long title or value is cut to its column with an ellipsis', () => {
    const piece = { ...KITE, meta: { ...KITE.meta, title: 'An Extremely Long Title '.repeat(6) } };
    const svg = new SvgContext(1080, 1920);
    const o = { ...plainOpts('9:16'), size: '1080' as const };
    const fo = frameOptions(piece, o, KITE_C);
    drawVideoMoment(asCtx2D(svg), KITE_C, fo, 30);
    expect(svg.toSvg()).toMatch(/AN EXTREMELY LONG[^<]*…</);
  });
});

function plainOpts(aspect: VideoAspect): VideoOptions {
  return {
    aspect,
    size: '720',
    fps: 30,
    theme: 'dark',
    hud: true,
    thickness: true,
    camera: 'follow',
    window: 20,
    frame: 'row',
  };
}

describe('title and readout timing', () => {
  const span = { start: 0, end: 60 };
  const titled = { title: { text: 'Kite Day' }, endCard: 10 };
  it('never at once: the readout comes in after the opening title, goes before the end title', () => {
    for (let tau = 0; tau <= 75; tau += 0.05) {
      const r = readoutAlpha(titled, span, tau, 70);
      const st = bookendsAt(titled, span, tau, 70);
      const title = Math.max(titleAlpha(titled, tau), endTitleAlpha(st.end));
      expect(r * title, `τ ${tau.toFixed(2)}`).toBe(0);
    }
    expect(readoutAlpha(titled, span, TITLE_AT + 0.1, 70)).toBe(0);
    expect(readoutAlpha(titled, span, 8, 70)).toBe(1);
    expect(readoutAlpha(titled, span, 60 + END_FADE, 70)).toBe(0);
    expect(endTitleAlpha(1)).toBe(1);
  });
  it('without a title card the readout shows from the first frame', () => {
    expect(readoutAlpha(undefined, span, 0)).toBe(1);
    expect(readoutAlpha({ fadeIn: 1 }, span, 0)).toBe(1);
  });
  it('frames: the readout in the music, the title block at the opening and on the end card', () => {
    const o: VideoOptions = { ...plainOpts('16:9'), bookends: titled };
    const fo = frameOptions(KITE, o, KITE_C);
    const at = (tau: number) => {
      const px = videoSize('16:9', '720');
      const svg = new SvgContext(px.width, px.height);
      drawVideoMoment(asCtx2D(svg), KITE_C, fo, tau);
      return svg.toSvg();
    };
    const open = at(2);
    expect(open).toContain('>Kite Day<');
    expect(open).toMatch(/C PENTATONIC MAJOR · 100 BPM · 9 LINES · 01:4\d/);
    expect(open).not.toContain('ALGORHYTHMS');
    const mid = at(30);
    expect(mid).toContain('ALGORHYTHMS');
    expect(mid).toContain('KITE DAY');
    expect(mid).toMatch(/00:30\.0 \/ 01:4\d\.\d/);
    for (const label of ['SECTION', 'CHORD', 'KEY', 'LINES']) expect(mid).toContain(`>${label}<`);
    expect(mid).not.toContain('>Kite Day<');
    const end = at((fo.length ?? 0) - 1);
    expect(end).toContain('>Kite Day<');
    expect(end).not.toContain('ALGORHYTHMS');
  });
  it('the Readout switch off: the HUD readouts as before, no readout', () => {
    const fo = frameOptions(KITE, { ...plainOpts('16:9'), readout: false, hud: true }, KITE_C);
    expect(fo.chrome?.readout).toBe(false);
    expect(fo.style.hud).toBe(true);
    const svg = new SvgContext(1280, 720);
    drawVideoMoment(asCtx2D(svg), KITE_C, fo, 30);
    expect(svg.toSvg()).not.toContain('ALGORHYTHMS');
    const on = frameOptions(KITE, plainOpts('16:9'), KITE_C);
    expect(on.style.hud).toBe(false);
  });
});

describe('the look', () => {
  it('spells keys with ♭ and ♯ in capitals', () => {
    expect(keySpelled({ tonic: 'Eb', scale: 'lydian' })).toBe('E♭ LYDIAN');
    expect(keySpelled({ tonic: 'F#', scale: 'pentatonic-minor' })).toBe('F♯ PENTATONIC MINOR');
    expect(keySpelled({ tonic: 'B', scale: 'major' })).toBe('B MAJOR');
  });

  it('a little brighter: ahead, width, glow and floor lifted, hidden and full kept', () => {
    const base = { tokens: {}, futureOpacity: 0.2, glow: 0.5 } as unknown as ScoreStyle;
    const s = chromeStyle(base, 853, 480, true);
    expect(s.futureOpacity).toBeCloseTo(0.2 + 0.8 * VIDEO_LIFT.ahead, 9);
    expect(s.lineScale).toBe(VIDEO_LIFT.line);
    expect(s.glow).toBeCloseTo(0.5 + 0.5 * VIDEO_LIFT.glow, 9);
    expect(s.minLineOpacity).toBe(VIDEO_LIFT.floor);
    expect(s.halo).toBeGreaterThan(0);
    expect(chromeStyle({ ...base, futureOpacity: 0 }, 853, 480, true).futureOpacity).toBe(0);
    expect(chromeStyle({ ...base, futureOpacity: 1 }, 853, 480, true).futureOpacity).toBe(1);
  });

  it('One row only: Over the poster keeps its frames', () => {
    const poster: Piece = { ...KITE, camera: { mode: 'auto', frame: 'poster' }, poster: {} };
    const fo = frameOptions(poster, { ...plainOpts('16:9'), frame: 'poster' }, KITE_C);
    expect(fo.chrome).toBeUndefined();
    expect(fo.style.halo).toBeUndefined();
  });

  it('the record stores the Readout only when off', () => {
    const ctx = {
      window: 20,
      duration: KITE_C.duration,
      dark: true,
      colors: 'pitch' as const,
      loop: null,
    };
    const on = recordFromForm(DEFAULT_EXPORT_FORM, KITE, ctx);
    expect('readout' in on).toBe(false);
    const off = recordFromForm({ ...DEFAULT_EXPORT_FORM, videoReadout: false }, KITE, ctx);
    expect(off.readout).toBe(false);
    const piece = { ...KITE, video: off };
    const form = formWithRecord(DEFAULT_EXPORT_FORM, piece);
    expect(form.videoReadout).toBe(false);
    expect(videoOptions(form, piece, ctx).readout).toBe(false);
    expect(formWithRecord(DEFAULT_EXPORT_FORM, { ...KITE, video: on }).videoReadout).toBe(true);
  });
});
