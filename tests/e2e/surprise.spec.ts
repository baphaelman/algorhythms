/**
 * Compose setup's Surprise me (phase 1 cut 6; the old Generate, PLAN.md §11.3, M12): one click
 * composes with every answer on Surprise (`composeDirected({ seed })`) and opens the finished
 * piece in one load. Keyboard use and the phone layout.
 */

import { expect, test, type Page } from '@playwright/test';
import { composeDirectedPiece } from '../../src/core/compose-directed';
import './app-hook';

interface Snapshot {
  title: string;
  seed: number;
  scale: string;
  voices: number;
  duration: number;
  /** The piece without `meta` (which carries the creation time). */
  body: string;
}

const snapshot = (page: Page): Promise<Snapshot> =>
  page.evaluate(() => {
    const s = window.__algorhythms!.store.getState() as unknown as {
      piece: { meta: { title: string }; seed: number; key: { scale: string }; voices: unknown[] };
      compiled: { duration: number };
    };
    const { meta, ...rest } = s.piece as typeof s.piece & Record<string, unknown>;
    return {
      title: meta.title,
      seed: s.piece.seed,
      scale: s.piece.key.scale,
      voices: s.piece.voices.length,
      duration: s.compiled.duration,
      body: JSON.stringify(rest),
    };
  });

const setup = (page: Page) => page.getByTestId('compose-setup');

async function openSetup(page: Page): Promise<void> {
  await page.getByTestId('menu-button').click();
  await page.getByTestId('compose-piece').click();
  await expect(setup(page)).toBeVisible();
}

/** Menu → New → Compose for me → Surprise me. */
async function surprise(page: Page): Promise<void> {
  await openSetup(page);
  await setup(page).getByTestId('compose-surprise').click();
  await expect(setup(page)).toBeHidden();
}

test.beforeEach(async ({ page }) => {
  await page.goto('./?example=tidewater-hymn');
  await expect(page.getByTestId('time')).toHaveText(/\d\d:\d\d\.\d/);
});

test('Surprise me = Compose for me on all Surprise: the finished piece for its seed, one load', async ({
  page,
}) => {
  const before = await snapshot(page);
  expect(before.title).toBe('Tidewater Hymn');
  // Answers on screen don't count.
  await openSetup(page);
  await setup(page).getByTestId('compose-mood').getByRole('radio', { name: 'Dreamy' }).click();
  await setup(page).getByTestId('compose-surprise').click();
  await expect(setup(page)).toBeHidden();

  const a = await snapshot(page);
  const { meta, ...want } = composeDirectedPiece({ seed: a.seed });
  expect(a.title).toBe(meta.title);
  expect(JSON.parse(a.body)).toEqual(JSON.parse(JSON.stringify(want)));
  await expect(page.getByTestId('title')).toHaveText(a.title);
  // The finished piece at once: no build show, nothing to undo.
  await expect(page.getByTestId('compose-panel')).toHaveCount(0);
  const st = await page.evaluate(() => {
    const h = window.__algorhythms as unknown as {
      store: { getState(): { transport: { status: string } } };
      editor: { state: { getState(): { canUndo: boolean } } };
    };
    return { status: h.store.getState().transport.status, undo: h.editor.state.getState().canUndo };
  });
  expect(st).toEqual({ status: 'idle', undo: false });

  // Again: a new seed, a different piece.
  await surprise(page);
  const b = await snapshot(page);
  expect(b.seed).not.toBe(a.seed);
  expect(b.body).not.toBe(a.body);
  // Generate is gone from the menu.
  await page.getByTestId('menu-button').click();
  await expect(page.getByTestId('menu-panel').getByText(/Generate/)).toHaveCount(0);
});

test('is keyboard operable', async ({ page }) => {
  await openSetup(page);
  await setup(page).getByTestId('compose-surprise').focus();
  await page.keyboard.press('Enter');
  await expect(setup(page)).toBeHidden();
  expect((await snapshot(page)).title).not.toBe('Tidewater Hymn');
});

test('works in the phone layout, in both themes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme });
    const before = (await snapshot(page)).body;
    await openSetup(page);
    const box = (await setup(page).getByTestId('compose-surprise').boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(box.y).toBeGreaterThanOrEqual(0);
    // Taller than the window: only the questions scroll, Compose stays on screen too.
    const run = (await setup(page).getByTestId('compose-run').boundingBox())!;
    expect(run.y + run.height).toBeLessThanOrEqual(700);
    await setup(page).getByTestId('compose-surprise').click();
    await expect(setup(page)).toBeHidden();
    expect((await snapshot(page)).body).not.toBe(before);
  }
});

test('a short window keeps the head and Compose on screen; the questions scroll', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 420 });
  await openSetup(page);
  const head = (await setup(page).getByTestId('compose-surprise').boundingBox())!;
  const run = (await setup(page).getByTestId('compose-run').boundingBox())!;
  expect(head.y).toBeGreaterThanOrEqual(0);
  expect(run.y + run.height).toBeLessThanOrEqual(420);
  const scrolls = await setup(page)
    .locator('.setup-body')
    .evaluate((el) => el.scrollHeight > el.clientHeight);
  expect(scrolls).toBe(true);
});

test.describe('replacing an edited piece', () => {
  const title = async (page: Page) => (await snapshot(page)).title;

  async function edit(page: Page): Promise<void> {
    await page.evaluate(() => {
      const h = window.__algorhythms!;
      const ms = h.store.getState().piece.moments;
      const ids = [ms[0]!.id, ms[1]!.id];
      (h as unknown as { editor: { select(i: string[]): void } }).editor.select(ids);
    });
    await page.getByTestId('inspector').getByRole('button', { name: 'Mute all' }).click();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (
              window.__algorhythms as unknown as {
                editor: { state: { getState(): { canUndo: boolean } } };
              }
            ).editor.state.getState().canUndo,
        ),
      )
      .toBe(true);
  }

  test('an unedited piece is replaced without asking', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await surprise(page);
    expect(await title(page)).not.toBe('Tidewater Hymn');
    // A fresh surprise is unedited too.
    await surprise(page);
  });

  test('an edited piece is replaced without a warning (autosaved; naming asks only if unnamed)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await edit(page);
    const before = await snapshot(page);
    await surprise(page);
    await expect(page.getByTestId('name-prompt')).toBeHidden();
    expect((await snapshot(page)).body).not.toBe(before.body);
    expect(await title(page)).not.toBe('Tidewater Hymn');
  });
});
