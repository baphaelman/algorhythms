/**
 * The Library's logic (phase 1 scope 6): which pieces it shows, each card's line, and its
 * picture (the piece's lines drawn small by the poster renderer), drawn lazily one at a time
 * and cached for the page's life. No React; the screen is ui/Library.tsx.
 */

import { compile } from '../core/compiler/compile';
import { parsePiece } from '../core/schema';
import { EXPORT_LOOK, type Look } from '../render/look';
import { drawPosterLayout, posterLength } from '../render/poster';
import { EXPERIMENTS, SONGS, type Example } from './examples';
import { posterLayoutOf } from './poster-export';

/** The Library's shelves, in order. Originals stay out (they still open by link). */
export const SHELVES: readonly { heading: string; items: readonly Example[] }[] = [
  { heading: 'Songs', items: SONGS },
  { heading: 'Experiments', items: EXPERIMENTS },
];

/** "1 line" / "9 lines". */
export const linesText = (n: number): string => `${n} ${n === 1 ? 'line' : 'lines'}`;

/** A card's small print: "2:31 · 9 lines" (the length once known). */
export function cardMeta(lines: number, duration?: number): string {
  return duration === undefined
    ? linesText(lines)
    : `${posterLength(duration)} · ${linesText(lines)}`;
}

/** A card's picture: its image URL and the piece's length (s). */
export interface Thumb {
  url: string;
  duration: number;
}

/** The picture's pixel size (drawn at twice the card's CSS size). */
export const THUMB = { width: 480, height: 270 } as const;

/** Only the lines: no labels, guides, marks or readouts, on no paper. */
function thumbLook(dark: boolean): Look {
  return {
    ...EXPORT_LOOK,
    theme: dark ? 'dark' : 'light',
    transparent: true,
    guides: false,
    guideLabels: false,
    beats: 'off',
    markers: false,
    sections: false,
    sectionLines: false,
    momentLabels: false,
    pulseMarks: false,
    hud: [],
  };
}

/** Draws one example's picture with the poster renderer (browser only: OffscreenCanvas). */
export async function drawThumb(ex: Example, dark: boolean): Promise<Thumb> {
  const r = parsePiece(ex.json);
  if (!r.ok) throw new Error(`${ex.id} does not parse`);
  const compiled = compile(r.piece);
  const layout = posterLayoutOf(
    r.piece,
    {
      size: { ...THUMB },
      theme: dark ? 'dark' : 'light',
      transparent: true,
      title: false,
      thickness: true,
      look: thumbLook(dark),
    },
    compiled,
    { texts: [], margins: { top: 0.06, right: 0.04, bottom: 0.06, left: 0.04 } },
  );
  const canvas = new OffscreenCanvas(layout.width, layout.height);
  const g = canvas.getContext('2d');
  if (!g) throw new Error('No 2D canvas');
  drawPosterLayout(g, compiled, layout);
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return { url: URL.createObjectURL(blob), duration: compiled.duration };
}

type Draw<T> = (ex: Example, dark: boolean) => Promise<T>;

/**
 * A cache of pictures drawn one at a time, in the order asked for, each after a yield so the
 * screen stays responsive. `get` returns what is cached; `want` queues a drawing and calls back.
 */
export function thumbCache<T>(draw: Draw<T>, yieldFn: () => Promise<void> = nextTask) {
  const done = new Map<string, T>();
  const failed = new Set<string>();
  const waiting = new Map<string, { ex: Example; dark: boolean; cbs: ((t: T) => void)[] }>();
  let running = false;
  const key = (id: string, dark: boolean) => `${id}|${dark ? 'd' : 'l'}`;

  async function pump(): Promise<void> {
    if (running) return;
    running = true;
    try {
      for (;;) {
        const next = waiting.entries().next();
        if (next.done) return;
        const [k] = next.value;
        await yieldFn();
        // Cancelled during the yield: take the next one.
        const job = waiting.get(k);
        if (!job) continue;
        try {
          const t = await draw(job.ex, job.dark);
          done.set(k, t);
          waiting.delete(k);
          for (const cb of job.cbs) cb(t);
        } catch {
          failed.add(k);
          waiting.delete(k);
        }
      }
    } finally {
      running = false;
    }
  }

  return {
    get(id: string, dark: boolean): T | undefined {
      return done.get(key(id, dark));
    },
    /** Queues `ex` (once); `cb` gets the picture. Returns a cancel for `cb`. */
    want(ex: Example, dark: boolean, cb: (t: T) => void): () => void {
      const k = key(ex.id, dark);
      const hit = done.get(k);
      if (hit !== undefined) {
        cb(hit);
        return () => {};
      }
      if (failed.has(k)) return () => {};
      const job = waiting.get(k) ?? { ex, dark, cbs: [] };
      job.cbs.push(cb);
      waiting.set(k, job);
      void pump();
      return () => {
        const j = waiting.get(k);
        if (!j) return;
        j.cbs = j.cbs.filter((c) => c !== cb);
        // Nobody waits any more (the Library closed): drop it, so closing stops the drawing.
        if (j.cbs.length === 0) waiting.delete(k);
      };
    },
  };
}

function nextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** The page's picture cache. */
export const THUMBS = thumbCache(drawThumb);
