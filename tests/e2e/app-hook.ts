import type { Page } from '@playwright/test';

/**
 * The slice of `window.__algorhythms` (src/app/debug.ts) that the app e2e specs use. Importing this
 * file declares the global for TypeScript; `seek` is a helper.
 */

export interface Hook {
  store: {
    getState(): {
      piece: { meta: { title: string }; voices: unknown[]; moments: { id: string; at: number }[] };
      compiled: { duration: number };
      view: { window: number; colors: string; theme: string; follow: string; hud: boolean };
      transport: { status: string; scrubbing: boolean; audio: string };
      notices: { kind: string; title: string; lines: string[] }[];
    };
  };
  engine(): { currentTime(): number; isPlaying: boolean } | null;
  analyser(): AnalyserNode | null;
  frameStats: {
    enabled: boolean;
    work: number[];
    interval: number[];
    drawn: number;
    start: number;
    window: number;
    head: number;
    ghost: number;
    /** Start time of the preview ghost in the last drawn frame; NaN: none. */
    preview: number;
    /** The whole line highlighted in the last drawn frame (Melody on hover); -1: none. */
    highlightVoice: number;
    reset(): void;
  };
  actions: {
    loadPiece(piece: unknown): void;
    setPiece(piece: unknown): void;
    recompileNow(): unknown;
    select(ids: string[]): void;
    seek(t: number): void;
    zoomTo(x: number): void;
  };
  encodeShareLink(piece: unknown, base?: string): Promise<string>;
  editor: {
    state: { getState(): { canUndo: boolean; undoLabel: string; selection: string[] } };
  };
  /** Compose for me's pen (NaN when idle) and whether the detail sweep is on. */
  compose: { pen: number; detail: boolean };
  /** The brief of the last Compose for me build (M12). */
  composeBrief(): unknown;
  composeSeed(seed: number): void;
}

/** Moves the playhead to `t` s (the editor layout has no scrubber; the ruler seeks by pointer). */
export async function seek(page: Page, t: number): Promise<void> {
  await page.evaluate((to) => window.__algorhythms!.actions.seek(to), t);
}

/**
 * Reopens the current piece without its stored look (`camera`, `video`, `poster`): the bundled
 * songs carry their gallery looks (O3), and specs of the default video or poster use them plain.
 */
export async function withoutLook(page: Page): Promise<void> {
  await page.evaluate(() => {
    const h = window.__algorhythms!;
    const p = structuredClone(h.store.getState().piece) as Record<string, unknown>;
    delete p.camera;
    delete p.video;
    delete p.poster;
    h.actions.loadPiece(p);
  });
}

/**
 * Zooms as the view bar's old slider did at `pos` (0..1000, log between 2 s and the open canvas);
 * the slider went on 2026-12-01 (pinch, scroll and keys zoom).
 */
export async function zoomTo(page: Page, pos: number): Promise<void> {
  await page.evaluate((x) => window.__algorhythms!.actions.zoomTo(x / 1000), pos);
}

declare global {
  interface Window {
    __algorhythms?: Hook;
  }
}
