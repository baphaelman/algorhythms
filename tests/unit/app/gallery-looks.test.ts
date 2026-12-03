/**
 * The gallery looks in the bundled songs (phase 1 O3): Night Sleeper, Crease, Sunday Lane, Late
 * Bloom and Kite Day store the camera, video and poster of their gallery videos
 * (scripts/compositions/looks/), so the video preview looks like the gallery's for any viewer;
 * the music is unchanged; the other pieces keep the defaults.
 */

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compile } from '../../../src/core/compiler/compile';
import { parsePiece } from '../../../src/core/schema';
import type { Piece } from '../../../src/core/types';
import {
  DEFAULT_EXPORT_FORM,
  videoOptions,
  type ExportForm,
} from '../../../src/app/export-options';
import { formForPiece, videoContextFor } from '../../../src/app/video-doc';
import { frameOptions } from '../../../src/app/video-export';
import { drawVideoFrame, layoutPoster, posterIssues } from '../../../src/render';
import { cameraPathAt } from '../../../src/render/camera-path';
import { SvgContext, asCtx2D } from '../../../src/render/svg';

const ROOT = join(import.meta.dirname, '../../../examples');
const load = (f: string): Piece => {
  const r = parsePiece(readFileSync(join(ROOT, f), 'utf8'));
  if (!r.ok) throw new Error(r.errors.join('; '));
  return r.piece;
};

/** Each look: theme, paper, the title readout, a poster, the first frame's view. */
const LOOKS = [
  {
    file: 'experiments/night-sleeper.algorhythms.json',
    theme: 'dark',
    paper: '#090d18',
    title: true,
    poster: { w: 2400, h: 1100 },
    first: { window: 14, place: 0.55, lo: 50, hi: 96 },
  },
  {
    file: 'experiments/crease.algorhythms.json',
    theme: 'dark',
    paper: '#11131a',
    title: true,
    poster: { w: 2400, h: 1100 },
    first: { window: 8, place: 0.5, lo: 55, hi: 69 },
  },
  {
    file: 'songs/sunday-lane.algorhythms.json',
    theme: 'light',
    paper: '#f6f0e3',
    title: true,
    poster: { w: 1600, h: 1800 },
    // Follow at 70 % from the start, the view held at 0 until the playhead gets there.
    first: { window: 13, place: 0, lo: 33, hi: 100 },
  },
  {
    file: 'songs/late-bloom.algorhythms.json',
    theme: 'dark',
    paper: '#0b0a12',
    title: true,
    poster: { w: 2400, h: 1100 },
    first: { window: 7, place: 0.6, lo: 26, hi: 80 },
  },
  {
    file: 'songs/kite-day.algorhythms.json',
    theme: 'dark',
    paper: '#0a0c0e',
    title: false,
    poster: null,
    first: { window: 12, place: 0, lo: 26, hi: 96 },
  },
] as const;

/** Two viewers whose remembered options and apps differ in everything a frame reads. */
const VIEWERS: {
  form: ExportForm;
  app: { dark: boolean; colors: 'pitch' | 'ink'; window: number };
}[] = [
  { form: DEFAULT_EXPORT_FORM, app: { dark: false, colors: 'pitch', window: 20 } },
  {
    form: {
      ...DEFAULT_EXPORT_FORM,
      videoAspect: '1:1',
      videoCamera: 'follow',
      videoFollowAt: 30,
      videoWindow: 5,
      videoHud: ['time', 'chord'],
      look: { ...DEFAULT_EXPORT_FORM.look, theme: 'light', glow: 0.9, future: 'full' },
    },
    app: { dark: true, colors: 'ink', window: 6 },
  },
];

function frameSvg(piece: Piece, viewer: (typeof VIEWERS)[number], k: number): string {
  const compiled = compile(piece);
  const ctx = videoContextFor(piece, { ...viewer.app, duration: compiled.duration });
  const form = formForPiece(viewer.form, piece);
  const o = videoOptions(form, piece, ctx);
  const svg = new SvgContext(1280, 720);
  drawVideoFrame(asCtx2D(svg), compiled, frameOptions(piece, o, compiled), k, 30);
  return svg.toSvg();
}

describe('gallery looks (O3)', () => {
  for (const look of LOOKS) {
    describe(look.file, () => {
      const piece = load(look.file);

      it('stores a keyed One-row camera, a video record and its poster', () => {
        expect(piece.camera?.mode).toBe('keys');
        expect(piece.camera?.frame).toBe('row');
        expect(piece.video?.look?.theme).toBe(look.theme);
        const colours = piece.video?.look?.coloursForm as Record<string, unknown>;
        expect(colours.background).toBe('solid');
        expect(colours.bg).toBe(look.paper);
        expect(piece.video?.hud).toEqual(look.title ? ['title'] : []);
        if (look.poster) {
          expect(piece.poster?.size).toEqual(look.poster);
          expect(piece.poster?.look?.theme).toBe(look.theme);
        } else expect(piece.poster).toBeUndefined();
      });

      it("the video's first frame uses it, for any viewer", () => {
        const a = frameSvg(piece, VIEWERS[0], 0);
        expect(a).toContain(look.paper);
        // The readout's top bar names every piece (V-B; it replaces the title HUD readout).
        expect(a).toContain(piece.meta.title.toUpperCase());
        void look.title;
        expect(frameSvg(piece, VIEWERS[1], 0)).toBe(a);
        expect(frameSvg(piece, VIEWERS[1], 900)).toBe(frameSvg(piece, VIEWERS[0], 900));
        const cam = cameraPathAt(piece.camera!.keys!, 0)!;
        expect(cam.window).toBeCloseTo(look.first.window, 3);
        expect(cam.start).toBeCloseTo(-look.first.place * look.first.window, 3);
        expect(cam.pitchRange).toEqual([look.first.lo, look.first.hi]);
      });

      if (look.poster) {
        it('its poster keeps the layout rules', () => {
          expect(posterIssues(layoutPoster({ compiled: compile(piece), piece }))).toEqual([]);
        });
      }

      it('the music is the same without the look', () => {
        const { camera: _c, video: _v, poster: _p, ...plain } = piece;
        const music = (p: Piece) => {
          const c = compile(p);
          return [c.duration, c.voices, c.momentSpans, c.keys, c.diagnostics];
        };
        expect(music(piece)).toEqual(music(plain as Piece));
      });
    });
  }

  it('the other pieces keep the defaults', () => {
    const looks = new Set<string>(LOOKS.map((l) => l.file));
    const files = ['', 'songs', 'experiments'].flatMap((d) =>
      readdirSync(join(ROOT, d))
        .filter((f) => f.endsWith('.algorhythms.json'))
        .map((f) => (d ? `${d}/${f}` : f)),
    );
    expect(files.length).toBe(18);
    for (const f of files.filter((f) => !looks.has(f))) {
      const p = load(f);
      expect([p.camera, p.video, p.poster], f).toEqual([undefined, undefined, undefined]);
    }
  });
});
