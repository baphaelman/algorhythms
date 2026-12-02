/**
 * Export colours (PLAN.md §12 "Exports you can shape" → Colours, §15 M11): schemes, a swatch
 * edit shows Custom, save / reapply / delete a scheme (remembered), the contrast warning, and a
 * gradient background in the preview, an exported video frame and a downloaded poster PNG.
 * M15: the colours are the poster's (Poster mode); the video reads them.
 * $COLOURS_SHOTS_DIR gets two screenshots of the workspace for review.
 */

import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { addressSettled, openExport, surface, switchMode } from './export-open';
import { chooseSegment, clickExportForDownload, tap } from './export-diag';
import type * as ExportRun from '../../src/app/export-run';
import type * as VideoExport from '../../src/app/video-export';

interface HookWindow {
  __algorhythms: {
    store: { getState(): { piece: unknown } };
    exportRun(): Promise<typeof ExportRun>;
    videoExport(): Promise<typeof VideoExport>;
  };
}

const dialog = surface;

/** Types a swatch's hex (applied once valid). */
async function setHex(page: Page, swatch: string, hex: string): Promise<void> {
  const f = page.getByTestId(`${swatch}-hex`);
  await f.fill(hex);
  await f.press('Enter');
  await expect(page.getByTestId(swatch)).toHaveAttribute('data-set', 'yes');
}

const scheme = (page: Page) => page.getByTestId('colours-scheme');

type RGB = [number, number, number];
/** Mean colours of 5×5 patches near the top-left and bottom-left corners, read in the page. */
interface Ends {
  top: RGB;
  bottom: RGB;
}
/** In-page: the two patches of an RGBA image (passed as a function's source). */
const ENDS = `(d, W, H) => {
  const at = (fx, fy) => {
    const cx = Math.round(fx * (W - 1)), cy = Math.round(fy * (H - 1));
    const s = [0, 0, 0]; let n = 0;
    for (let y = Math.max(0, cy - 2); y <= Math.min(H - 1, cy + 2); y++)
      for (let x = Math.max(0, cx - 2); x <= Math.min(W - 1, cx + 2); x++) {
        const i = (y * W + x) * 4; s[0] += d[i]; s[1] += d[i + 1]; s[2] += d[i + 2]; n++;
      }
    return s.map((v) => Math.round(v / n));
  };
  return { top: at(0.01, 0.005), bottom: at(0.01, 0.995) };
}`;

/** Red at the top, blue at the bottom (the vertical gradient set below), within 40. */
function expectRedToBlue({ top, bottom }: Ends, what: string) {
  expect(top[0], `${what} top ${top}`).toBeGreaterThan(215);
  expect(top[2], `${what} top ${top}`).toBeLessThan(40);
  expect(bottom[2], `${what} bottom ${bottom}`).toBeGreaterThan(215);
  expect(bottom[0], `${what} bottom ${bottom}`).toBeLessThan(40);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('./?example=tidewater-hymn');
  await expect(page.getByTestId('time')).toHaveText(/\d\d:\d\d\.\d/);
  await openExport(page);
  await switchMode(page, 'Poster');
});

type Look = NonNullable<
  NonNullable<ReturnType<typeof ExportRun.lastPreviewRequest>>['options']['look']
>;

/**
 * Switches to Video, waits until its preview has drawn with a Look that passes `ok`, and
 * switches back to Poster: the video reads the poster's colours.
 */
async function videoLook(page: Page, ok: (l: Look) => boolean): Promise<void> {
  await switchMode(page, 'Video');
  const read = () =>
    page.evaluate(async () => {
      const r = await (window as unknown as HookWindow).__algorhythms.exportRun();
      const req = r.lastPreviewRequest();
      return req?.kind === 'video' ? req.options.look! : null;
    });
  await expect
    .poll(async () => {
      const l = await read();
      return l !== null && ok(l);
    })
    .toBe(true);
  await switchMode(page, 'Poster');
}

test('schemes: pick, edit a swatch → Custom, save, reapply, delete; remembered', async ({
  page,
}) => {
  test.setTimeout(60_000);
  // Light and Dark are the theme's own colours (the scheme row is where the theme is picked).
  await expect(scheme(page)).toHaveAttribute('data-value', /^(light|dark)$/);
  await tap(page, 'scheme-night');
  await expect(scheme(page)).toHaveAttribute('data-value', 'night');
  await expect(page.getByTestId('scheme-night')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('look-bg')).toHaveAttribute('data-value', 'gradient');
  await expect(page.getByTestId('look-colors')).toHaveAttribute('data-value', 'pitch');
  const shots = process.env.COLOURS_SHOTS_DIR;
  if (shots) {
    mkdirSync(shots, { recursive: true });
    await dialog(page).screenshot({ path: join(shots, 'export-colours-scheme.png') });
  }
  // The scheme reaches the video's Look.
  await videoLook(page, (l) => l.colours?.hud === '#c8d2e8');

  await setHex(page, 'swatch-low', '#ffffff');
  await expect(scheme(page)).toHaveAttribute('data-value', 'custom');
  await expect(page.getByTestId('scheme-custom')).toHaveText(/^Custom · (light|dark)$/);
  await videoLook(
    page,
    (l) => l.colours?.lines?.kind === 'pitch' && l.colours.lines.stops?.[0] === '#ffffff',
  );

  await page.getByTestId('colours-scheme-name').fill('Moonlit');
  await tap(page, 'colours-scheme-save');
  await expect(scheme(page)).toHaveAttribute('data-value', 'saved:Moonlit');

  await tap(page, 'scheme-paper');
  await expect(scheme(page)).toHaveAttribute('data-value', 'paper');
  await expect(page.getByTestId('look-bg')).toHaveAttribute('data-value', 'solid');
  await tap(page, 'scheme-saved-Moonlit');
  await expect(scheme(page)).toHaveAttribute('data-value', 'saved:Moonlit');
  await expect(page.getByTestId('swatch-low-hex')).toHaveValue('#ffffff');

  // Remembered (saved schemes per viewer; the colours in the piece).
  await addressSettled(page);
  await page.reload();
  await expect(page.getByTestId('time')).toHaveText(/\d\d:\d\d\.\d/);
  await openExport(page);
  await switchMode(page, 'Poster');
  await expect(scheme(page)).toHaveAttribute('data-value', 'saved:Moonlit');
  await tap(page, 'scheme-delete-Moonlit');
  await expect(page.getByTestId('scheme-saved-Moonlit')).toHaveCount(0);
  await expect(scheme(page)).toHaveAttribute('data-value', 'custom');
  // A swatch's Default button and Dark restore the theme's colours (and set the theme).
  await tap(page, 'swatch-low-reset');
  await expect(page.getByTestId('swatch-low')).toHaveAttribute('data-set', 'no');
  await tap(page, 'scheme-dark');
  await expect(scheme(page)).toHaveAttribute('data-value', 'dark');
  await expect(page.getByTestId('scheme-dark')).toHaveAttribute('aria-pressed', 'true');
  await videoLook(page, (l) => l.colours === undefined);
  await tap(page, 'scheme-light');
  await expect(scheme(page)).toHaveAttribute('data-value', 'light');
});

test('swatches are labelled and keyboard reachable; low contrast warns', async ({
  page,
  browserName,
}) => {
  await expect(page.getByTestId('colours-warning')).toHaveCount(0);
  await tap(page, 'scheme-light');
  await chooseSegment(page, 'look-bg', 'Solid');
  const pick = dialog(page).getByLabel('Background colour', { exact: true });
  await expect(pick).toHaveAttribute('type', 'color');
  const hex = dialog(page).getByLabel('Background colour hex');
  await hex.focus();
  // WebKit's Tab skips colour inputs (even with Option), so only check the tab order elsewhere.
  if (browserName === 'webkit') await pick.focus();
  else await page.keyboard.press('Shift+Tab');
  await expect(pick).toBeFocused();
  await setHex(page, 'swatch-bg', '#000000');
  await expect(page.getByTestId('colours-warning')).toContainText('Low contrast');
  await setHex(page, 'swatch-bg', '#f0f0f0');
  await expect(page.getByTestId('colours-warning')).toHaveCount(0);
  // Escape in a half-typed hex field reverts it, and leaves the dialog open.
  await hex.fill('#12');
  await hex.press('Escape');
  await expect(hex).toHaveValue('#f0f0f0');
  await expect(dialog(page)).toBeVisible();
});

test('a gradient background: in the preview, a video frame and the poster PNG', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await chooseSegment(page, 'look-bg', 'Gradient');
  // The stops (M14 P5): the first at the top, the last at the bottom (Linear, 180°).
  for (const [i, c] of [
    [0, '#ff0000'],
    [1, '#0000ff'],
  ] as const) {
    const f = page.getByTestId(`bg-stop-${i}-hex`);
    await f.fill(c);
    await f.press('Enter');
    await expect(page.getByTestId(`bg-stop-${i}-pick`)).toHaveValue(c);
  }
  await expect(page.getByTestId('bg-shape')).toHaveAttribute('data-value', 'linear');
  await expect(page.getByTestId('bg-angle')).toHaveValue('180');
  const shots = process.env.COLOURS_SHOTS_DIR;
  if (shots) {
    mkdirSync(shots, { recursive: true });
    await dialog(page).screenshot({ path: join(shots, 'export-colours-gradient.png') });
  }
  // The video reads the poster's background (One row: the poster's top is the frame's).
  await switchMode(page, 'Video');
  const row = page.getByTestId('video-frame').getByLabel('One row', { exact: true });
  await row.click();
  await expect(row).toBeChecked();
  const preview = () =>
    page.evaluate((src) => {
      const c = document.querySelector<HTMLCanvasElement>('[data-testid=preview-canvas]')!;
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
      return (0, eval)(src)(d.data, c.width, c.height) as Ends;
    }, ENDS);
  await expect.poll(async () => (await preview()).top[0]).toBeGreaterThan(215);
  expectRedToBlue(await preview(), 'preview');

  const frame = await page.evaluate(async (src) => {
    const h = (window as unknown as HookWindow).__algorhythms;
    const req = (await h.exportRun()).lastPreviewRequest()!;
    if (req.kind !== 'video') throw new Error('not video');
    const piece = h.store.getState().piece as never;
    const f = (await h.videoExport()).referenceFrame(piece, req.options, 30);
    return (0, eval)(src)(f.data, f.width, f.height) as Ends;
  }, ENDS);
  expectRedToBlue(frame, 'video frame');

  await switchMode(page, 'Poster');
  await expect(page.getByTestId('look-bg')).toHaveAttribute('data-value', 'gradient');
  const dl = await clickExportForDownload(page);
  const png = readFileSync(await dl.path()).toString('base64');
  const poster = await page.evaluate(
    async ({ b64, src }) => {
      const blob = await (await fetch(`data:image/png;base64,${b64}`)).blob();
      const bmp = await createImageBitmap(blob);
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      const g = c.getContext('2d')!;
      g.drawImage(bmp, 0, 0);
      const d = g.getImageData(0, 0, bmp.width, bmp.height);
      return (0, eval)(src)(d.data, bmp.width, bmp.height) as Ends;
    },
    { b64: png, src: ENDS },
  );
  expectRedToBlue(poster, 'poster PNG');
  // Transparent is a poster-only fourth choice: the video keeps the gradient.
  await chooseSegment(page, 'look-bg', 'Transparent');
  await videoLook(
    page,
    (l) =>
      !l.transparent &&
      ['gradient', 'linear', 'radial'].includes(l.colours?.background?.kind ?? 'none'),
  );
});
