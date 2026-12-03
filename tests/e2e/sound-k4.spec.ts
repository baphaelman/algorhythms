/**
 * M13 K4 "Sound" (PLAN.md "Composer's toolkit"): one line louder in the Channels drawer's part
 * settings, and the fade options. (The old inspector's Roll and per-hit syllables went with the
 * old editor; phase 2 build log.) Chromium only.
 */

import { expect, test, type Page } from '@playwright/test';

test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium is enough here');

type Json = Record<string, unknown>;
interface Hook {
  editor: { select(ids: string[]): void; undo(): boolean };
  store: {
    getState(): {
      piece: { moments: (Json & { id: string })[]; defaults: Json; voices: Json[] } & Json;
      compiled: { voices: { pulse?: { t: number; hit?: true; strike: boolean }[] }[] };
    };
  };
}
const select = (page: Page, ids: string[]) =>
  page.evaluate((i) => (window.__algorhythms as unknown as Hook).editor.select(i), ids);
const undo = (page: Page) =>
  page.evaluate(() => (window.__algorhythms as unknown as Hook).editor.undo());

/** C major at 60 bpm: an opening chord on four lines of `timbre`, then `more`. */
async function open(page: Page, timbre: string, more: object[] = []): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./?example=tidewater-hymn');
  await expect(page.getByTestId('time')).toHaveText(/\d\d:\d\d\.\d/);
  await page.evaluate(
    ({ timbre, more }) => {
      const h = window.__algorhythms!;
      const p = structuredClone(h.store.getState().piece) as unknown as {
        moments: unknown[];
        key: unknown;
        voices: { part?: string; timbre: string }[];
        view: Record<string, unknown>;
      };
      p.key = { tonic: 'C', scale: 'major' };
      for (const v of p.voices) {
        delete v.part;
        v.timbre = timbre;
      }
      p.moments = [
        {
          id: 'open',
          type: 'chord',
          at: 0,
          notes: { kind: 'chord', symbol: 'I' },
          voicing: 'even',
          assign: 'ordered',
          count: 4,
        },
        ...more,
      ];
      p.view = { ...p.view, gridBpm: 60, meter: 4 };
      h.actions.setPiece(p);
    },
    { timbre, more },
  );
}

test('One line louder: no parts and per part, dB, kept on rename, undo', async ({ page }) => {
  await open(page, 'organ');
  const lineGains = () =>
    page.evaluate(
      () => (window.__algorhythms as unknown as Hook).store.getState().piece.lineGains ?? null,
    );
  await page.getByTestId('voices-toggle').click();
  const drawer = page.getByTestId('voices-drawer');
  // No parts: one control, in the header of the one group (all lines).
  const top = drawer.getByTestId('part-louder');
  await expect(top).toHaveCount(1);
  await top.selectOption('top');
  expect(await lineGains()).toEqual([{ part: '', line: 'top', db: 3 }]);
  const db = drawer.getByTestId('part-louder-db');
  await db.fill('5');
  await db.press('Enter');
  expect(await lineGains()).toEqual([{ part: '', line: 'top', db: 5 }]);
  const trims = await page.evaluate(
    () =>
      (
        window.__algorhythms as unknown as {
          store: { getState(): { compiled: { voices: { trim?: unknown[] }[] } } };
        }
      ).store
        .getState()
        .compiled.voices.filter((v) => v.trim).length,
  );
  expect(trims).toBeGreaterThan(0);
  await top.selectOption('');
  expect(await lineGains()).toBeNull();
  await undo(page);
  expect(await lineGains()).toEqual([{ part: '', line: 'top', db: 5 }]);
  await undo(page);
  await undo(page);
  expect(await lineGains()).toBeNull();

  // With parts: one per part header; a rename carries it.
  await drawer.getByTestId('new-part').click();
  const group = drawer.locator('[data-testid="part-group"][data-part="Channel 1"]');
  await group.getByTestId('part-louder').selectOption('bottom');
  expect(await lineGains()).toEqual([{ part: 'Channel 1', line: 'bottom', db: 3 }]);
  const name = group.getByTestId('part-name');
  await name.fill('Bass');
  await name.press('Enter');
  expect(await lineGains()).toEqual([{ part: 'Bass', line: 'bottom', db: 3 }]);
});

test('Fades: one piece-wide switch in Sound → Master, on by default, off = classic, undo', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./?example=tidewater-hymn');
  await expect(page.getByTestId('play')).toBeVisible();
  const fades = () =>
    page.evaluate(
      () => (window.__algorhythms as unknown as Hook).store.getState().piece.defaults.fades ?? null,
    );
  await page.getByTestId('sound-toggle').click();
  await page.getByTestId('sound-tab-master').click();
  const sw = page.getByTestId('mx-fades');
  await expect(sw).toBeChecked();
  expect(await fades()).toBeNull();
  await sw.uncheck();
  await expect(sw).not.toBeChecked();
  expect(await fades()).toEqual({ establish: 0, restOut: 0.02, restIn: 0.01, levelMin: 0 });
  await sw.check();
  expect(await fades()).toBeNull();
  expect(await undo(page)).toBe(true);
  await expect(sw).not.toBeChecked();
  expect(await undo(page)).toBe(true);
  await expect(sw).toBeChecked();
  // No per-moment fade fields in the inspector (integrator, 2026-12-01).
  const first = await page.evaluate(
    () => (window.__algorhythms as unknown as Hook).store.getState().piece.moments[0]!.id,
  );
  await select(page, [first]);
  await expect(page.getByTestId('music-panel')).toBeVisible();
  await expect(page.getByLabel(/fade in|rest out|rest in|shortest ramp/i)).toHaveCount(0);
});
