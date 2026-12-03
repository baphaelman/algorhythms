/**
 * Score minimum height (build-log "Score minimum height", 2026-11-21; phase 2: the Music board):
 * with the Sound drawer (Master tab) or the Channels drawer open on a short window (one drawer at
 * a time), the Music board's score keeps its minimum; the drawer gives way and scrolls inside
 * itself, below the board; the plot is never inverted (every line's first pitch lies inside the
 * score box, higher pitches higher). Chromium only.
 */

import { expect, test, type Page } from '@playwright/test';
import './app-hook';

test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium is enough here');

interface MusicHook {
  layout(): { score: { x: number; y: number; w: number; h: number }; start: number };
  at(t: number, p: number): { x: number; y: number };
  rect(): { x: number; y: number; w: number; h: number };
}
type Win = Window & { __music: MusicHook };

/** The score box (page px) and the page y of every voice's first pitch at the camera's start. */
const frame = (page: Page) =>
  page.evaluate(() => {
    const m = (window as unknown as Win).__music;
    const r = m.rect();
    const L = m.layout();
    const pitches = window
      .__algorhythms!.store.getState()
      .compiled.voices.flatMap((x) =>
        (x as unknown as { segments: { p0: number }[] }).segments.length
          ? [(x as unknown as { segments: { p0: number }[] }).segments[0]!.p0]
          : [],
      );
    return {
      box: { top: r.y + L.score.y, bottom: r.y + L.score.y + L.score.h, h: L.score.h },
      ys: pitches.map((p) => ({ p, y: m.at(L.start, p).y })),
    };
  });

const DRAWERS = {
  sound: '.sound-drawer .sd-body:not([hidden])',
  notes: '.vd-scroll',
} as const;

for (const [width, height] of [
  [1024, 600],
  [1280, 720],
] as const) {
  for (const drawer of ['sound', 'notes'] as const) {
    test(`${width}×${height}, ${drawer} drawer open: the score keeps its minimum`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto('./?example=kite-day');
      await expect(page.getByTestId('time')).toHaveText(/\d\d:\d\d\.\d/);
      if (drawer === 'sound') {
        await page.getByTestId('sound-toggle').click();
        await page.getByTestId('sound-tab-master').click();
        await expect(page.getByTestId('master')).toBeVisible();
      } else {
        await page.getByTestId('voices-toggle').click();
        await expect(page.locator('.voices-drawer')).toBeVisible();
      }
      await page.waitForTimeout(200);

      // The score box keeps its minimum (the board's 120 px floor).
      await expect.poll(async () => (await frame(page)).box.h).toBeGreaterThanOrEqual(120);

      // Nothing overlaps: the drawer starts below the board (the page scrolls when the window is
      // shorter than all the minimums); its body ends inside it.
      const sel = DRAWERS[drawer];
      const drawerSel = drawer === 'sound' ? '.sound-drawer' : '.voices-drawer';
      const [board, dr, body0] = await page.evaluate(
        ([a, b]) =>
          ['[data-testid="music-board"]', a, b].map((s) => {
            const x = document.querySelector(s)!.getBoundingClientRect();
            return { top: x.top, bottom: x.bottom, height: x.height };
          }),
        [drawerSel, sel] as const,
      );
      expect(dr!.top).toBeGreaterThanOrEqual(board!.bottom - 1);
      expect(body0!.bottom).toBeLessThanOrEqual(dr!.bottom + 1);

      // The drawer's body scrolls inside itself.
      const body = page.locator(sel).first();
      const { sh, ch } = await body.evaluate((e) => ({ sh: e.scrollHeight, ch: e.clientHeight }));
      expect(ch).toBeGreaterThan(0);
      expect(sh).toBeGreaterThan(ch + 1);
      await body.evaluate((e) => {
        e.scrollTop = 40;
      });
      expect(await body.evaluate((e) => e.scrollTop)).toBeGreaterThan(0);

      // The plot is upright: every voice's first pitch lies inside the score box.
      const { box, ys } = await frame(page);
      expect(ys.length).toBeGreaterThan(0);
      for (const { y } of ys) {
        expect(y).toBeGreaterThanOrEqual(box.top - 0.5);
        expect(y).toBeLessThanOrEqual(box.bottom + 0.5);
      }
      const hi = ys.reduce((a, b) => (b.p > a.p ? b : a));
      const lo = ys.reduce((a, b) => (b.p < a.p ? b : a));
      if (hi.p > lo.p) expect(hi.y).toBeLessThan(lo.y);
    });
  }
}
