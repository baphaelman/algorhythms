/**
 * Loop region (PLAN.md §11.3 revision 6; phase 2): dragging the Music board's ruler selects a span
 * and sets the shared range (the loop region) without seeking; Shift extends it; the transport's
 * Loop toggle turns looping on and off without losing it; playback wraps inside it; it is saved
 * with the piece and survives undo. (The old ruler's loop band, its edge drags, double-click clear
 * and `\` went with the old editor; `\` now shows or hides the Music panel.)
 */

import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { seek } from './app-hook';

interface Region {
  start: number;
  end: number;
  on?: boolean;
}
interface MusicHook {
  layout(): { score: { w: number } };
  xy(t: number, y: number): { x: number; y: number };
}
type Win = Window & { __music: MusicHook };

async function openApp(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./?example=tidewater-hymn');
  await expect(page.getByTestId('play')).toBeVisible();
  await expect(page.getByTestId('time')).toHaveText(/\d\d:\d\d\.\d/);
  await page.waitForFunction(
    () => ((window as unknown as Partial<Win>).__music?.layout().score.w ?? 0) > 0,
  );
}

const region = (page: Page) =>
  page.evaluate(
    () =>
      (
        window.__algorhythms!.store.getState().piece as unknown as {
          view: { loop?: { start: number; end: number; on?: boolean } };
        }
      ).view.loop ?? null,
  );

/** Client point of piece time `t` on the ruler (board y 6). */
const onRuler = (page: Page, t: number) =>
  page.evaluate((tt) => (window as unknown as Win).__music.xy(tt, 6), t);

/** Drags out [a, b] seconds on the ruler, Alt held (no snapping); Shift-clicks extend. */
async function dragRegion(page: Page, a: number, b: number): Promise<void> {
  const p0 = await onRuler(page, a);
  const p1 = await onRuler(page, b);
  await page.mouse.move(p0.x, p0.y);
  await page.keyboard.down('Alt');
  await page.mouse.down();
  await page.mouse.move(p1.x, p1.y, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
}

const near = (r: Region | null, start: number, end: number) => {
  expect(r).not.toBeNull();
  expect(r!.start).toBeCloseTo(start, 0);
  expect(r!.end).toBeCloseTo(end, 0);
};

test('dragging the ruler sets the range without seeking; Shift-click extends it; Loop turns it on', async ({
  page,
}) => {
  await openApp(page);
  await expect(page.getByTestId('loop-toggle')).toBeDisabled();
  await seek(page, 20);
  await dragRegion(page, 3, 8);
  const r = await region(page);
  near(r, 3, 8);
  // A new range does not start looping, and the drag did not seek.
  expect(r!.on).toBe(false);
  await expect(page.getByTestId('time')).toHaveText('00:20.0');
  expect(
    await page.evaluate(() => window.__algorhythms!.store.getState().transport.status),
  ).not.toBe('playing');
  const toggle = page.getByTestId('loop-toggle');
  await expect(toggle).toBeEnabled();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');

  // Shift-click past the end extends the span and the range.
  const p = await onRuler(page, 11);
  await page.keyboard.down('Shift');
  await page.mouse.click(p.x, p.y);
  await page.keyboard.up('Shift');
  near(await region(page), 3, 11);

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  expect((await region(page))!.on).toBe(true);

  // A plain click on the ruler moves the playhead and keeps the range.
  const q = await onRuler(page, 15);
  await page.mouse.click(q.x, q.y);
  await expect.poll(async () => (await page.getByTestId('time').textContent()) ?? '').toMatch(
    /^00:1[45]\.\d$/,
  );
  near(await region(page), 3, 11);
});

test('a looping range: playback wraps inside it', async ({ page }) => {
  await openApp(page);
  await dragRegion(page, 4, 6);
  await page.getByTestId('loop-toggle').click();
  const r = (await region(page))!;
  near(r, 4, 6);
  expect(r.on).toBe(true);
  await seek(page, r.start);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForFunction(() => window.__algorhythms?.engine()?.isPlaying === true, null, {
    timeout: 10_000,
  });
  // Sample the playhead for about two and a half loops.
  const samples = await page.evaluate(
    () =>
      new Promise<number[]>((resolve) => {
        const out: number[] = [];
        const t0 = performance.now();
        const tick = (): void => {
          out.push(window.__algorhythms!.engine()?.currentTime() ?? -1);
          if (performance.now() - t0 < 5500) setTimeout(tick, 40);
          else resolve(out);
        };
        tick();
      }),
  );
  const shown = samples.slice(5);
  expect(Math.min(...shown)).toBeGreaterThanOrEqual(r.start - 0.05);
  expect(Math.max(...shown)).toBeLessThanOrEqual(r.end + 0.05);
  let wraps = 0;
  for (let i = 1; i < shown.length; i++) if (shown[i]! < shown[i - 1]! - 0.5) wraps++;
  expect(wraps).toBeGreaterThanOrEqual(2);
  expect(await page.evaluate(() => window.__algorhythms!.store.getState().transport.status)).toBe(
    'playing',
  );
});

test('the Loop toggle turns looping off and on, keeping the region', async ({ page }) => {
  await openApp(page);
  await dragRegion(page, 2, 5);
  const toggle = page.getByTestId('loop-toggle');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  let r = await region(page);
  near(r, 2, 5);
  expect(r!.on).toBe(true);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  r = await region(page);
  near(r, 2, 5);
  expect(r!.on).toBe(false);
  // Off: playback runs past the region's end.
  await seek(page, 4);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.__algorhythms!.engine()?.currentTime() ?? 0), {
      timeout: 10_000,
    })
    .toBeGreaterThan(5.5);
});

test('the region is saved with the piece and reopened', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Chromium is enough here');
  await openApp(page);
  await dragRegion(page, 6, 9);
  const saved = (await region(page))!;
  await page.getByTestId('menu-button').click();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('save-file').click(),
  ]);
  const text = readFileSync(await file.path()).toString('utf8');
  expect(JSON.parse(text).view.loop).toEqual(saved);

  await page.evaluate(() => {
    const h = window.__algorhythms!;
    const p = structuredClone(h.store.getState().piece) as unknown as { view: { loop?: unknown } };
    delete p.view.loop;
    h.actions.loadPiece(p);
  });
  expect(await region(page)).toBeNull();
  await page.getByTestId('file-input').setInputFiles({
    name: 'looped.algorhythms.json',
    mimeType: 'application/json',
    buffer: Buffer.from(text),
  });
  await expect.poll(() => region(page)).toEqual(saved);
  await expect(page.getByTestId('loop-toggle')).toHaveAttribute('aria-pressed', 'false');
});

test('undo of an edit keeps the loop region', async ({ page }) => {
  await openApp(page);
  const count = () =>
    page.evaluate(() => window.__algorhythms!.store.getState().piece.moments.length);
  const before = await count();
  // An edit: select a strip's second chord and delete it.
  const pt = await page.evaluate(() => {
    const m = (window as unknown as { __music: MusicHook & {
      layout(): { strips: { id: string }[] };
      chordAt(strip: string, n: number): { x: number; y: number };
    } }).__music;
    return m.chordAt(m.layout().strips[0]!.id, 2);
  });
  await page.mouse.click(pt.x, pt.y);
  await page.keyboard.press('Delete');
  await expect.poll(count).toBeLessThan(before);
  await dragRegion(page, 13, 15);
  near(await region(page), 13, 15);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(count).toBe(before);
  near(await region(page), 13, 15);
});
