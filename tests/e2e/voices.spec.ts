/**
 * The Lines drawer (PLAN.md §11.3; was Notes / Voices, phase 1 2026-12-01): open it, change the
 * line count, mute a line, change the lines' sound, and undo restores each change. Lines keep only
 * colour, gain, mute, solo and part; the group header has the rest. Chromium only.
 */

import { expect, test, type Page } from '@playwright/test';
import './app-hook';

test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium is enough here');

interface VoiceLite {
  id: string;
  timbre: string;
  mute?: boolean;
  sends?: { reverb?: number; delay?: number };
}

const voices = (page: Page) =>
  page.evaluate(
    () => window.__algorhythms!.store.getState().piece.voices as unknown as VoiceLite[],
  );

const blurAndUndo = async (page: Page): Promise<void> => {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('ControlOrMeta+z');
};

test('lines drawer edits the line count, mute and sound, and undo restores them', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('./?example=tidewater-hymn');
  await expect(page.getByTestId('play')).toBeVisible();

  const before = await voices(page);
  const n = before.length;
  const second = before[1];

  await expect(page.getByTestId('voices-toggle')).toHaveText('Channels');
  await page.getByTestId('voices-toggle').click();
  const drawer = page.getByTestId('voices-drawer');
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole('heading', { name: 'Channels' })).toBeVisible();
  const rows = drawer.locator('tr[data-voice]');
  await expect(rows).toHaveCount(n);
  // A line row: colour, gain, mute, solo (no parts: no Part column); no sound, pan, sends, range.
  const row = rows.first();
  await expect(row.locator('input[type="color"]')).toHaveCount(1);
  await expect(row.locator('input[type="range"]')).toHaveCount(1);
  await expect(row.locator('select, input[type="number"]')).toHaveCount(0);
  await expect(drawer.getByTestId('pool-size')).toHaveCount(0);
  await expect(drawer.getByTestId('timbre-all')).toHaveCount(0);

  // Line count (no parts: the one group of all lines), typed and committed with Enter.
  const count = drawer.getByTestId('line-count');
  await count.fill(String(n + 2));
  await count.press('Enter');
  await expect(rows).toHaveCount(n + 2);
  expect((await voices(page)).length).toBe(n + 2);

  // Mute during playback: playback keeps going, and the compiled score carries the mute.
  await page.getByTestId('play').click();
  await page.getByTestId(`mute-${second.id}`).click();
  await expect(page.getByTestId(`mute-${second.id}`)).toHaveAttribute('aria-pressed', 'true');
  await page.waitForFunction((id) => {
    const c = window.__algorhythms!.store.getState().compiled as unknown as {
      voices: { id: string; mute: boolean }[];
    };
    return c.voices.some((v) => v.id === id && v.mute);
  }, second.id);
  expect(await page.evaluate(() => window.__algorhythms!.store.getState().transport.status)).toBe(
    'playing',
  );
  await page.getByTestId('play').click();

  // The group's sound: every line at once, one undo entry.
  const sound = drawer.getByTestId('part-timbre');
  const other = before[0].timbre === 'organ' ? 'reed' : 'organ';
  await sound.selectOption(other);
  expect((await voices(page)).every((v) => v.timbre === other)).toBe(true);

  // Undo, newest first.
  await blurAndUndo(page);
  await expect(sound).toHaveValue(before[0].timbre);
  await blurAndUndo(page);
  await expect(page.getByTestId(`mute-${second.id}`)).toHaveAttribute('aria-pressed', 'false');
  expect((await voices(page))[1].mute).toBeFalsy();
  await blurAndUndo(page);
  await expect(rows).toHaveCount(n);
  expect(await voices(page)).toEqual(before);

  // Close.
  await page.getByTestId('voices-toggle').click();
  await expect(drawer).toHaveCount(0);
});

test("a part's line count and sends act on that part only", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('./?example=tidewater-hymn');
  await expect(page.getByTestId('play')).toBeVisible();
  await page.getByTestId('voices-toggle').click();
  const drawer = page.getByTestId('voices-drawer');

  // Channel 1 holds every line; the last line moves to Channel 2.
  const before = await voices(page);
  const last = before.at(-1)!.id;
  await drawer.getByTestId('new-part').click();
  await drawer.getByTestId(`part-${last}`).selectOption({ label: 'New channel…' });
  const p2 = drawer.locator('[data-testid="part-group"][data-part="Channel 2"]');
  await expect(p2.locator('tr[data-voice]')).toHaveCount(1);

  // Three lines in Channel 2: two new lines at the end of the pool, in Channel 2, with its sound.
  await p2.getByTestId('line-count').fill('3');
  await p2.getByTestId('line-count').press('Enter');
  await expect(p2.locator('tr[data-voice]')).toHaveCount(3);
  const grown = await voices(page);
  expect(grown).toHaveLength(before.length + 2);
  expect(grown.slice(-2).every((v) => v.timbre === before.at(-1)!.timbre)).toBe(true);

  // Its reverb send: Channel 2's lines only.
  const send = p2.getByTestId('part-send-reverb');
  await send.focus();
  await page.keyboard.press('ArrowRight');
  const sent = await voices(page);
  const r = sent.at(-1)!.sends?.reverb;
  expect(r).toBeDefined();
  expect(sent.slice(-3).every((v) => v.sends?.reverb === r)).toBe(true);
  expect(sent.slice(0, -3).every((v) => v.sends?.reverb === undefined)).toBe(true);

  // Back to one line: the part's last lines go.
  await blurAndUndo(page);
  await p2.getByTestId('line-count').fill('1');
  await p2.getByTestId('line-count').press('Enter');
  await expect(p2.locator('tr[data-voice]')).toHaveCount(1);
  expect((await voices(page)).map((v) => v.id)).toEqual(before.map((v) => v.id));
});
