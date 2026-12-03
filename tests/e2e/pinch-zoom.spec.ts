/**
 * Trackpad pinch on Mac (PLAN.md §11.4 "Zoom", owner 2026-11-24): a pinch (ctrl-wheel in Chrome
 * and Firefox) anywhere over the Music board, including the channel names laid over it and the
 * line under it, zooms the board and prevents the page zoom; outside the board it is left alone.
 * Safari's gesture events: tests/unit/app/pinch-zoom.test.ts, plus a dispatched gesturechange here.
 * (The old editor's hover dots, readout, piano ruler and lanes went in phase 2.)
 */

import { expect, test, type Page } from '@playwright/test';
import './app-hook';

/** The Music board's visible window (s). */
const viewWindow = (page: Page): Promise<number> =>
  page.evaluate(
    () =>
      (window as unknown as { __music: { layout(): { window: number } } }).__music.layout().window,
  );

/** Dispatches a pinch-out ctrl-wheel on `target` (or the element at x, y): what it hit, and prevented. */
function pinchOn(
  page: Page,
  at: { x: number; y: number } | { selector: string },
): Promise<{ target: string; prevented: boolean }> {
  return page.evaluate((at) => {
    const t =
      'selector' in at
        ? document.querySelector(at.selector)!
        : document.elementFromPoint(at.x, at.y)!;
    const r = t.getBoundingClientRect();
    const e = new WheelEvent('wheel', {
      deltaY: -30,
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
      clientX: 'x' in at ? at.x : r.left + r.width / 2,
      clientY: 'y' in at ? at.y : r.top + r.height / 2,
    });
    t.dispatchEvent(e);
    return {
      target: `${t.tagName.toLowerCase()}${t.className ? `.${String(t.className).split(' ')[0]}` : ''}`,
      prevented: e.defaultPrevented,
    };
  }, at);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('./?example=tidewater-hymn');
  await expect(page.getByTestId('time')).toHaveText(/\d\d:\d\d\.\d/);
});

test('a pinch anywhere over the Music board zooms the board, not the page', async ({ page }) => {
  await page.waitForFunction(
    () =>
      ((window as unknown as { __music?: { layout(): { score: { w: number } } } }).__music?.layout()
        .score.w ?? 0) > 0,
  );
  const box = (await page.getByTestId('music-board').boundingBox())!;
  const before = await viewWindow(page);
  const hit = await pinchOn(page, { x: box.x + box.width * 0.6, y: box.y + box.height * 0.5 });
  expect(hit.prevented, hit.target).toBe(true);
  await expect.poll(() => viewWindow(page)).toBeLessThan(before);

  // Everything laid over the board and under it zooms too, never the page.
  for (const selector of ['.m-cname', '[data-testid="music-fit"]']) {
    const w = await viewWindow(page);
    const r = await pinchOn(page, { selector });
    expect(r.prevented, selector).toBe(true);
    await expect.poll(() => viewWindow(page), { message: selector }).toBeLessThan(w);
  }

  // Safari's pinch: gesture events over the channel names zoom too (out).
  const w = await viewWindow(page);
  const gesture = await page.evaluate(() => {
    const t = document.querySelector('.m-cname')!;
    const fire = (type: string, scale: number) => {
      const e = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { scale });
      t.dispatchEvent(e);
      return e.defaultPrevented;
    };
    return [fire('gesturestart', 1), fire('gesturechange', 0.5), fire('gestureend', 0.5)];
  });
  expect(gesture).toEqual([true, true, true]);
  await expect.poll(() => viewWindow(page)).toBeGreaterThan(w * 1.6);

  // Outside the board the browser keeps its page zoom.
  const outside = await pinchOn(page, { selector: '[data-testid="music-panel"]' });
  expect(outside.prevented).toBe(false);
});
