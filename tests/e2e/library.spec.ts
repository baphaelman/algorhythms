/**
 * The Library (phase 1 scope 6): Menu → Library… shows the Songs and Experiments as cards (a
 * small picture of the lines, the title, the length and lines) and My pieces. A card opens the
 * piece in the watch view; Open the music edits it. The Originals stay out but open by link.
 * Keyboard reachable; Escape closes it.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import './app-hook';

const ROOT = join(import.meta.dirname, '../..');

function titlesIn(dir: string): string[] {
  return readdirSync(join(ROOT, dir))
    .filter((f) => f.endsWith('.algorhythms.json'))
    .map((f) => JSON.parse(readFileSync(join(ROOT, dir, f), 'utf8')).meta.title as string);
}

const library = (page: Page) => page.getByTestId('library');

async function openLibrary(page: Page): Promise<void> {
  await page.getByTestId('menu-button').click();
  await page.getByTestId('open-library').click();
  await expect(page.getByRole('dialog', { name: 'Library' })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.goto('./?example=tidewater-hymn');
  await expect(page.getByTestId('time')).toHaveText(/\d\d:\d\d\.\d/);
});

test('lists every Song and Experiment with a picture, length and lines, then My pieces', async ({
  page,
}) => {
  await openLibrary(page);
  const songs = library(page).getByRole('list', { name: 'Songs' }).getByRole('button');
  const exps = library(page).getByRole('list', { name: 'Experiments' }).getByRole('button');
  const songTitles = titlesIn('examples/songs');
  await expect(songs).toHaveCount(songTitles.length);
  await expect(exps).toHaveCount(titlesIn('examples/experiments').length);
  for (const t of songTitles) await expect(songs.filter({ hasText: t })).toHaveCount(1);
  // Pinned at the top (owner, 2026-11-23).
  await expect(exps.first()).toContainText('Crease');
  await expect(exps.nth(1)).toContainText('Night Sleeper');
  // No Originals.
  for (const t of titlesIn('examples')) await expect(library(page).getByText(t)).toHaveCount(0);

  // Pictures draw lazily; each card ends with its length and lines ("9 lines", never "notes").
  const pics = library(page).getByTestId('library-pic');
  await expect(pics).toHaveCount(songTitles.length + 4, { timeout: 20_000 });
  const kite = library(page).getByTestId('example-kite-day');
  await expect(kite).toContainText(/\d:\d\d · \d+ lines/);
  await expect(library(page).getByText(/notes\b/)).toHaveCount(0);
  const drawn = await kite.locator('img').evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i]! > 0) n++;
    return n;
  });
  expect(drawn).toBeGreaterThan(500);

  // My pieces: empty, then an edit shows there.
  await expect(library(page).getByTestId('my-pieces-empty')).toBeVisible();
  await page.getByTestId('library-close').click();
  await page.evaluate(() => {
    const h = window.__algorhythms!;
    const p = structuredClone(h.store.getState().piece);
    p.meta.title = 'Tide, kept';
    h.actions.setPiece(p);
  });
  await expect
    .poll(async () => {
      await openLibrary(page);
      const n = await library(page)
        .getByTestId('my-piece')
        .filter({ hasText: 'Tide, kept' })
        .count();
      await page.getByTestId('library-close').click();
      return n;
    })
    .toBe(1);

  // Reopening is quick: the pictures come from the cache at once.
  await openLibrary(page);
  await expect(pics).toHaveCount(songTitles.length + 4, { timeout: 1000 });
});

test('a card opens the piece in the watch view; Open the music edits it', async ({ page }) => {
  await openLibrary(page);
  await library(page).getByTestId('example-night-ferry').click();
  await expect(library(page)).toBeHidden();
  await expect(page.getByTestId('watch-view')).toBeVisible();
  await expect(page.getByTestId('watch-title')).toContainText('Night Ferry');
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#night-ferry');
  await page.getByTestId('watch-open-music').click();
  await expect(page.getByTestId('watch-view')).toBeHidden();
  await expect(page.getByTestId('title')).toHaveText('Night Ferry');
});

test('the Originals still open by link', async ({ page }) => {
  for (const [id, title] of [
    ['clockwork-heron', 'Clockwork Heron'],
    ['seven-doors-in-fog', 'Seven Doors in Fog'],
  ] as const) {
    await page.evaluate((h) => (location.hash = h), id);
    await expect(page.getByTestId('title')).toHaveText(title);
  }
  await page.goto('./?example=lanterns-over-salt-flats');
  await expect(page.getByTestId('title')).toHaveText('Lanterns Over Salt Flats');
});

test('keyboard: open by keys, a card opens with Enter, Escape closes', async ({ page }) => {
  await page.getByTestId('menu-button').focus();
  await page.keyboard.press('Enter');
  await page.getByTestId('open-library').focus();
  await page.keyboard.press('Enter');
  await expect(library(page)).toBeVisible();
  // Focus is inside the Library (a modal dialog); Escape closes it, focus back on the menu.
  expect(await library(page).evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(library(page)).toBeHidden();
  await expect(page.getByTestId('menu-button')).toBeFocused();

  await openLibrary(page);
  await library(page).getByTestId('example-harbour-song').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('watch-view')).toBeVisible();
  await expect(page.getByTestId('watch-title')).toContainText('Harbour Song');
});
