/**
 * M4.5-37 (PLAN.md "Space always plays and pauses"): after clicking any control, Space toggles
 * playback and the control does not act; text fields type the space. Chromium and Firefox (they
 * activate buttons and selects on Space differently).
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import { seek } from './app-hook';

test.skip(({ browserName }) => browserName === 'webkit', 'Chromium and Firefox are enough here');

/** "Drift", a degrees chord in Tidewater Hymn. */
const CHORD = 'Zd0uQh';

const status = (page: Page): Promise<string> =>
  page.evaluate(() => window.__algorhythms!.store.getState().transport.status);
const pieceJson = (page: Page): Promise<string> =>
  page.evaluate(() => JSON.stringify(window.__algorhythms!.store.getState().piece));

/** Presses Space twice: it plays then pauses, and the piece is unchanged by either press. */
async function spaceToggles(page: Page, check?: () => Promise<void>): Promise<void> {
  const before = await pieceJson(page);
  expect(await status(page)).not.toBe('playing');
  await page.keyboard.press('Space');
  await expect.poll(() => status(page)).toBe('playing');
  await check?.();
  await page.keyboard.press('Space');
  await expect.poll(() => status(page)).not.toBe('playing');
  await check?.();
  expect(await pieceJson(page)).toBe(before);
}

const pressed = (l: Locator, v: string) => async () => {
  await expect(l).toHaveAttribute('aria-pressed', v);
};

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('./?example=tidewater-hymn');
  await expect(page.getByTestId('time')).toHaveText(/\d\d:\d\d\.\d/);
  await seek(page, 10);
});

test('Space toggles playback after clicking any control, and the control does not act', async ({
  page,
}) => {
  test.setTimeout(120_000); // many controls, each played and paused
  // Transport: a click would toggle a second time.
  const play = page.getByTestId('play');
  await play.click();
  await expect.poll(() => status(page)).toBe('playing');
  await play.click();
  await expect.poll(() => status(page)).not.toBe('playing');
  await spaceToggles(page);

  // A chord pick in the Music panel's matrix: a click changes the chord; Space must not pick again.
  await page.evaluate((id) => window.__algorhythms!.actions.select([id]), CHORD);
  const cell = page.locator('[data-testid=chord-matrix] .m-cell').nth(2);
  const before = await pieceJson(page);
  await cell.click();
  await expect(cell).toHaveAttribute('aria-pressed', 'true');
  expect(await pieceJson(page)).not.toBe(before);
  await spaceToggles(page, pressed(cell, 'true'));

  // A toggle button (Hz on the board's guides) and a checkbox (Sound → Master's fades).
  const hz = page.getByTestId('music-hz');
  const hzWas = (await hz.getAttribute('aria-pressed')) === 'true';
  await hz.click();
  await expect(hz).toHaveAttribute('aria-pressed', String(!hzWas));
  await spaceToggles(page, pressed(hz, String(!hzWas)));
  await page.getByTestId('sound-toggle').click();
  await page.getByTestId('sound-tab-master').click();
  const fades = page.getByTestId('mx-fades');
  await fades.click();
  await expect(fades).not.toBeChecked();
  await spaceToggles(page, async () => expect(fades).not.toBeChecked());
  // Enter toggles the checkbox now that Space does not.
  await page.keyboard.press('Enter');
  await expect(fades).toBeChecked();
  await page.getByTestId('sound-toggle').click();

  // The Channels drawer's toggle, a mute chip inside it and a group's Sound select.
  const toggle = page.getByTestId('voices-toggle');
  await toggle.click();
  const drawer = page.getByTestId('voices-drawer');
  await expect(drawer).toBeVisible();
  await spaceToggles(page, async () => expect(drawer).toBeVisible());
  const first = await page.evaluate(
    () => (window.__algorhythms!.store.getState().piece.voices[0] as { id: string }).id,
  );
  const vmute = page.getByTestId(`mute-${first}`);
  await vmute.click();
  await expect(vmute).toHaveAttribute('aria-pressed', 'true');
  await spaceToggles(page, pressed(vmute, 'true'));
  // A slider (a line's gain).
  const slider = drawer.locator(`tr[data-voice="${first}"] input[type="range"]`);
  await slider.focus();
  const gain = await slider.inputValue();
  await spaceToggles(page, async () => expect(await slider.inputValue()).toBe(gain));
  const sel = drawer.getByTestId('part-timbre').first();
  const opts = await sel
    .locator('option:not([disabled])')
    .evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value));
  await sel.selectOption(opts[opts.length - 1]);
  await sel.focus();
  const tv = await sel.inputValue();
  await spaceToggles(page, async () => expect(await sel.inputValue()).toBe(tv));

  // The app menu.
  const menuButton = page.getByTestId('menu-button');
  await menuButton.click();
  await expect(page.getByTestId('menu-panel')).toBeVisible();
  await spaceToggles(page, async () => expect(page.getByTestId('menu-panel')).toBeVisible());
});

test('Space types in text fields and does not play', async ({ page }) => {
  await page.locator('.m-cname').first().click();
  const name = page.getByTestId('channel-name');
  await name.click();
  await name.fill('');
  await page.keyboard.type('a b');
  await page.keyboard.press('Space');
  await expect(name).toHaveValue('a b ');
  await page.waitForTimeout(200);
  expect(await status(page)).not.toBe('playing');
});

test('Enter on the board selects; Space plays and does not select', async ({ page }) => {
  const sel = () =>
    page.evaluate(() =>
      (window as unknown as { __music: { selection(): unknown } }).__music.selection(),
    );
  const board = page.getByTestId('music-board');
  await board.focus();
  await page.keyboard.press('ArrowRight');
  expect(await sel()).toBeNull();
  await spaceToggles(page);
  expect(await sel()).toBeNull();
  await page.keyboard.press('Enter');
  await expect.poll(sel).not.toBeNull();
});
