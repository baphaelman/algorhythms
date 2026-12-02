/**
 * Phase 1 O3: a first visit (a bare `/`, nothing stored) opens Night Sleeper in the watch view,
 * paused on its first frame with the big Play and its gallery look (dark paper #090d18). A
 * returning visitor (a stored setting, or saved pieces) and every link open as before. The end
 * screen's More songs opens the Library.
 */

import { expect, test, type Page } from '@playwright/test';
import './app-hook';

const watchView = (page: Page) => page.getByTestId('watch-view');
const title = (page: Page) =>
  page.evaluate(() => window.__algorhythms!.store.getState().piece.meta.title);
const ready = (page: Page) => expect(page.getByTestId('time')).toHaveText(/\d\d:\d\d\.\d/);

/** The preview's pixel at fractions (x, y) of its size, as [r, g, b]. */
const pixel = (page: Page, x: number, y: number) =>
  page.getByTestId('preview-canvas').evaluate(
    (c: HTMLCanvasElement, [x, y]) => {
      const o = new OffscreenCanvas(c.width, c.height);
      const g = o.getContext('2d')!;
      g.drawImage(c, 0, 0);
      const d = g.getImageData(Math.round(x * c.width), Math.round(y * c.height), 1, 1).data;
      return [d[0]!, d[1]!, d[2]!];
    },
    [x, y],
  );

test('a first visit opens Night Sleeper in the watch view, paused, in its gallery look', async ({
  page,
}) => {
  await page.goto('./');
  await expect(watchView(page)).toBeVisible();
  await expect(page.getByTestId('watch-title')).toHaveText('Night Sleeper');
  await expect(page.getByTestId('watch-big-play')).toBeVisible();
  await expect(page.getByTestId('watch-play')).toHaveAttribute('data-playing', 'false');
  await expect(page.getByTestId('preview-canvas')).toHaveAttribute('data-draws', /\d+/);
  await expect(page.getByTestId('preview-canvas')).toHaveAttribute('data-t', '0.000');
  expect(await page.evaluate(() => window.__algorhythms!.engine()?.isPlaying ?? false)).toBe(false);
  // The gallery's night paper (#090d18), not the viewer's theme: the top centre is empty.
  const [r, g, b] = await pixel(page, 0.5, 0.2);
  expect(Math.abs(r - 0x09) + Math.abs(g - 0x0d) + Math.abs(b - 0x18)).toBeLessThan(24);
});

test('a returning visitor opens Kite Day in the editor, as before', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('algorhythms.keepOrder', '0'));
  await page.goto('./');
  await ready(page);
  expect(await title(page)).toBe('Kite Day');
  await expect(watchView(page)).toHaveCount(0);
});

test('a visitor with saved pieces (and no settings) opens Kite Day', async ({ page }) => {
  await page.goto('./?example=harbour-song');
  await ready(page);
  await page.evaluate(() => {
    const h = window.__algorhythms!;
    const p = structuredClone(h.store.getState().piece);
    p.meta.title = 'Harbour, mine';
    h.actions.setPiece(p);
  });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const r = indexedDB.open('algorhythms', 1);
            r.onupgradeneeded = () => r.result.createObjectStore('pieces', { keyPath: 'id' });
            r.onsuccess = () => {
              const c = r.result.transaction('pieces').objectStore('pieces').count();
              c.onsuccess = () => resolve(c.result);
            };
          }),
      ),
    )
    .toBe(1);
  await page.evaluate(() => localStorage.clear());
  await page.goto('about:blank');
  await page.goto('./');
  await ready(page);
  expect(await title(page)).toBe('Kite Day');
  await expect(watchView(page)).toHaveCount(0);
});

test('links open as named: #crease in the editor, #w&crease in the watch view', async ({
  page,
}) => {
  await page.goto('./#crease');
  await ready(page);
  expect(await title(page)).toBe('Crease');
  await expect(watchView(page)).toHaveCount(0);
  await page.goto('about:blank');
  await page.goto('./#w&crease');
  await expect(page.getByTestId('watch-title')).toHaveText('Crease');
});

test("the end screen's More songs opens the Library", async ({ page }) => {
  await page.goto('./');
  // The end screen shows once the video has played (headless browsers here are muted).
  await page.getByTestId('watch-big-play').click();
  await expect(page.getByTestId('watch-play')).toHaveAttribute('data-playing', 'true');
  await page.keyboard.press('Space');
  await expect(page.getByTestId('watch-play')).toHaveAttribute('data-playing', 'false');
  const seek = page.getByTestId('watch-seek');
  await seek.fill((await seek.getAttribute('max'))!);
  await expect(page.getByTestId('watch-end')).toBeVisible();
  await page.getByTestId('watch-more-songs').click();
  await expect(page.getByTestId('library')).toBeVisible();
  await expect(page.getByTestId('example-night-sleeper')).toBeVisible();
});
