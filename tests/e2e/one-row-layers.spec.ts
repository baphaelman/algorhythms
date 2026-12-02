/**
 * Phase 1 cut 7 loose ends: One-row video follows the Layers eyes (the poster's group
 * visibility), stored Look values still apply without an eye, and the colour scheme row names
 * the theme when the lines use own colours.
 */
import { expect, test, type Page } from '@playwright/test';
import { withoutLook } from './app-hook';
import { chooseSegment } from './export-diag';
import {
  addressSettled,
  openExport,
  openPoster,
  showGroup,
  switchMode,
  videoWorkspace,
  workspace,
} from './export-open';
import type { PieceCamera, PosterDoc } from '../../src/core/types';
import type * as ExportRun from '../../src/app/export-run';

interface HookWindow {
  __algorhythms: {
    store: { getState(): { piece: Record<string, unknown> } };
    actions: { loadPiece(p: unknown): void };
    exportRun(): Promise<typeof ExportRun>;
    encodeShareLink(p: unknown): string;
  };
}

/** The video preview's last Look, once it passes `ok`. */
async function videoLook(page: Page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30))));
  return page.evaluate(async () => {
    const r = (
      await (window as unknown as HookWindow).__algorhythms.exportRun()
    ).lastPreviewRequest();
    return r?.kind === 'video' ? { frame: r.options.frame, look: r.options.look! } : null;
  });
}

/** The piece's stored camera frame and whether it has a poster. */
const stored = (page: Page) =>
  page.evaluate(() => {
    const p = (window as unknown as HookWindow).__algorhythms.store.getState().piece as {
      camera?: PieceCamera;
      poster?: unknown;
    };
    return { frame: p.camera?.frame ?? null, poster: p.poster !== undefined };
  });

const shot = (page: Page) => page.getByTestId('preview-canvas').screenshot();

/** The piece with `camera` and `poster` replaced (as a stored piece or link would carry them). */
async function reload(page: Page, camera: PieceCamera, poster?: PosterDoc): Promise<void> {
  await page.evaluate(
    ({ camera, poster }) => {
      const h = (window as unknown as HookWindow).__algorhythms;
      const p = structuredClone(h.store.getState().piece);
      p.camera = camera;
      if (poster) p.poster = poster;
      else delete p.poster;
      h.actions.loadPiece(p);
    },
    { camera, poster },
  );
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./?example=kite-day');
  await expect(page.getByTestId('time')).toHaveText(/\d\d:\d\d\.\d/);
  await withoutLook(page);
});

test('a Layers eye changes the One-row video frame', async ({ page }) => {
  // One row stored (a piece without a poster shows One row by default, but its first poster edit
  // makes Over the poster the default).
  await reload(page, { mode: 'auto', frame: 'row' });
  await openPoster(page);
  await showGroup(page, 'guideLines', false);
  await switchMode(page, 'Video');
  await expect(
    videoWorkspace(page).getByTestId('video-frame').getByLabel('One row', { exact: true }),
  ).toBeChecked();
  await expect.poll(async () => (await videoLook(page))?.frame).toBe('row');
  expect((await videoLook(page))?.look.guides).toBe(false);
  await addressSettled(page);
  const before = await shot(page);

  await switchMode(page, 'Poster');
  await showGroup(page, 'guideLines', true);
  await showGroup(page, 'momentLines', true);
  await switchMode(page, 'Video');
  await expect(
    videoWorkspace(page).getByTestId('video-frame').getByLabel('One row', { exact: true }),
  ).toBeChecked();
  await expect
    .poll(async () => {
      const l = (await videoLook(page))?.look;
      return l ? [l.guides, l.markers] : null;
    })
    .toEqual([true, true]);
  await addressSettled(page);
  expect((await shot(page)).equals(before)).toBe(false);
});

test('stored Look values still apply to One row without an eye', async ({ page }) => {
  // A piece from before O4: its poster's Look turned guides and moment marks on.
  await reload(page, { mode: 'auto', frame: 'row' }, { look: { guides: true, markers: true } });
  await openPoster(page);
  await switchMode(page, 'Video');
  await expect
    .poll(async () => {
      const o = await videoLook(page);
      return o ? [o.frame, o.look.guides, o.look.markers] : null;
    })
    .toEqual(['row', true, true]);
  // The eyes show those values, and hiding one hides it in One row too.
  await switchMode(page, 'Poster');
  await showGroup(page, 'guideLines', false);
  await switchMode(page, 'Video');
  await expect
    .poll(async () => {
      const l = (await videoLook(page))?.look;
      return l ? [l.guides, l.markers] : null;
    })
    .toEqual([false, true]);
});

test('the scheme row names the theme with own colours', async ({ page }) => {
  await openPoster(page);
  await page.getByTestId('scheme-dark').click();
  await expect(page.getByTestId('colours-scheme')).toHaveAttribute('data-value', 'dark');
  await chooseSegment(page, 'look-colors', 'One');
  const custom = page.getByTestId('scheme-custom');
  await expect(custom).toHaveText('Custom · dark');
  await expect(custom).toHaveAttribute('data-theme', 'dark');
  await page.getByTestId('scheme-light').click();
  await expect(custom).toHaveCount(0);
  await chooseSegment(page, 'look-colors', 'By pitch');
  await expect(custom).toHaveText('Custom · light');
});

test('One row picked on a piece without a poster sticks after a poster edit, reload and link', async ({
  page,
  context,
}) => {
  await openExport(page);
  if (await workspace(page).isVisible()) await switchMode(page, 'Video');
  const row = videoWorkspace(page)
    .getByTestId('video-frame')
    .getByLabel('One row', { exact: true });
  await expect(row).toBeChecked(); // the default: nothing stored yet
  expect(await stored(page)).toEqual({ frame: null, poster: false });
  await row.click();
  await expect.poll(async () => (await stored(page)).frame).toBe('row');

  await switchMode(page, 'Poster');
  await showGroup(page, 'guideLines', true); // the first poster edit makes a poster
  await expect.poll(async () => (await stored(page)).poster).toBe(true);
  await switchMode(page, 'Video');
  await expect(row).toBeChecked();
  await expect.poll(async () => (await videoLook(page))?.frame).toBe('row');

  await addressSettled(page);
  await page.reload();
  await expect(page.getByTestId('time')).toHaveText(/\d\d:\d\d\.\d/);
  expect(await stored(page)).toEqual({ frame: 'row', poster: true });
  await openExport(page);
  if (await workspace(page).isVisible()) await switchMode(page, 'Video');
  await expect(row).toBeChecked();

  const link = await page.evaluate(() => {
    const h = (window as unknown as HookWindow).__algorhythms;
    return h.encodeShareLink(h.store.getState().piece);
  });
  const other = await context.newPage();
  await other.goto(link);
  await expect(other.getByTestId('time')).toHaveText(/\d\d:\d\d\.\d/);
  expect(await stored(other)).toEqual({ frame: 'row', poster: true });
  await openExport(other);
  if (await workspace(other).isVisible()) await switchMode(other, 'Video');
  await expect(
    videoWorkspace(other).getByTestId('video-frame').getByLabel('One row', { exact: true }),
  ).toBeChecked();
  await other.close();
});
