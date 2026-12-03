/**
 * Open-ended canvas (PLAN.md §11.3 revision 7): the player's view pans past the piece's end; on the Music board the ruler's song-end mark sets `end.at` (one undo
 * entry). (Phase 2: the board's axis ends at the song; the ruler click past the end, the palette
 * and the double-click back to an automatic end went with the old editor.)
 */

import { expect, test, type Page } from '@playwright/test';
import './app-hook';

test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium is enough here');

/** A split at 0, a unison at 2 s (0.5 s glide), an explicit end at 30 s, a 20 s window. */
async function open(page: Page, player = false): Promise<void> {
  await page.setViewportSize(player ? { width: 860, height: 720 } : { width: 1440, height: 900 });
  await page.goto('./?example=tidewater-hymn');
  await expect(page.getByTestId('play')).toBeVisible();
  await page.evaluate(() => {
    const h = window.__algorhythms!;
    const p = structuredClone(h.store.getState().piece) as unknown as Record<string, unknown> & {
      view: Record<string, unknown>;
      end: Record<string, unknown>;
    };
    p.view = { ...p.view, window: 20 };
    delete p.view.gridBpm;
    delete p.view.loop;
    p.end = { ...p.end, at: 30 };
    p.moments = [
      { id: 'spl001', type: 'split', at: 0, count: 4, voicing: 'even' },
      {
        id: 'uni001',
        type: 'unison',
        at: 2,
        pitch: 'center',
        octaves: false,
        glide: { length: 0.5, stagger: 0 },
      },
    ];
    h.actions.loadPiece(p);
  });
  await page.locator('body').click({ position: { x: 2, y: 2 } });
}

const state = (page: Page) =>
  page.evaluate(() => {
    const s = window.__algorhythms!.store.getState();
    const f = window.__algorhythms!.frameStats;
    return {
      duration: s.compiled.duration,
      endAt: (s.piece as unknown as { end: { at?: number } }).end.at,
      moments: s.piece.moments.length,
      start: f.start,
      window: f.window,
    };
  });

test('the player view pans past the end and keeps working', async ({ page }) => {
  await open(page, true);
  const canvas = (await page.locator('#score').boundingBox())!;
  await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
  // Horizontal scroll pans: well past the 30 s end.
  for (let i = 0; i < 12; i++) await page.mouse.wheel(400, 0);
  await expect.poll(async () => (await state(page)).start).toBeGreaterThan(32);
  const s = await state(page);
  expect(s.duration).toBeCloseTo(30, 3);
  expect(s.window).toBeCloseTo(20, 3);

  // Panning back and zooming still work out here; Fit frames the piece again.
  const before = (await state(page)).start;
  await page.mouse.wheel(-400, 0);
  await expect.poll(async () => (await state(page)).start).toBeLessThan(before);
  await page.locator('body').click({ position: { x: 3, y: 3 } });
  await page.keyboard.press('-');
  await expect.poll(async () => (await state(page)).window).toBeGreaterThan(20);
  await page.getByTestId('zoom-fit').click();
  await expect.poll(async () => state(page)).toMatchObject({ start: 0 });
  expect((await state(page)).window).toBeCloseTo(30, 3);
  // Zoom out goes past Fit (the open canvas).
  await page.locator('body').click({ position: { x: 3, y: 3 } });
  await page.keyboard.press('-');
  await expect.poll(async () => (await state(page)).window).toBeGreaterThan(30);
});

interface MusicHook {
  layout(): { score: { w: number } };
  hits(kind: string): { x: number; y: number }[];
  xy(t: number, y: number): { x: number; y: number };
}
type Win = Window & { __music: MusicHook };

test('dragging the song end on the Music ruler sets the end; undo restores', async ({ page }) => {
  await open(page);
  await page.waitForFunction(() => ((window as unknown as Win).__music?.layout().score.w ?? 0) > 0);
  // the whole song, so the end mark is in view (pieces open on a window, J1)
  await page.keyboard.press('ControlOrMeta+0');
  await page.waitForTimeout(200);
  const endAt = () =>
    page.evaluate(
      () =>
        (window.__algorhythms!.store.getState().piece as unknown as { end: { at?: number } }).end
          .at,
    );
  const time = await page.getByTestId('time').textContent();
  const mark = await page.evaluate(() => (window as unknown as Win).__music.hits('end')[0]!);
  const to = await page.evaluate(() => (window as unknown as Win).__music.xy(24, 26));
  // the mark sits on the board's right edge (the axis ends at the song)
  await page.mouse.move(mark.x - 2, mark.y);
  await page.keyboard.down('Alt'); // no snapping
  await page.mouse.down();
  await page.mouse.move(to.x, mark.y, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expect.poll(endAt).toBeLessThan(25);
  expect(await endAt()).toBeGreaterThan(23);
  const s = await state(page);
  expect(s.duration).toBeCloseTo(s.endAt!, 3);
  // The drag did not seek.
  expect(await page.getByTestId('time').textContent()).toBe(time);
  expect(await page.evaluate(() => window.__algorhythms!.editor.state.getState().undoLabel)).toBe(
    'Length',
  );
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(endAt).toBe(30);
});
