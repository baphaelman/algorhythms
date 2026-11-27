/**
 * M13 K4 "Sound" (PLAN.md "Composer's toolkit"): the inspector's Roll (struck timbres only, in
 * the Transition), per-hit syllables in the pulse fields with their mapping, one line louder in
 * the Voices drawer's part settings, and the fade options. Chromium only.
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
const moment = (page: Page, id: string) =>
  page.evaluate(
    (i) =>
      (window.__algorhythms as unknown as Hook).store
        .getState()
        .piece.moments.find((m) => m.id === i) ?? null,
    id,
  );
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

const insp = (page: Page) => page.getByTestId('inspector');
const IV = { type: 'chord', at: 4, notes: { kind: 'chord', symbol: 'IV' }, voicing: 'nearest' };

test('Roll: only for struck sounds; on, interval, strikes compiled, undo', async ({ page }) => {
  await open(page, 'choir', [{ id: 'iv', assign: 'ordered', ...IV }]);
  await select(page, ['iv']);
  await expect(insp(page).getByTestId('insp-transition')).toBeVisible();
  await expect(insp(page).getByTestId('insp-roll')).toHaveCount(0);

  await open(page, 'marimba', [{ id: 'iv', assign: 'ordered', ...IV, glide: { length: 2 } }]);
  await select(page, ['iv']);
  const box = insp(page).getByTestId('insp-roll');
  await expect(box).not.toBeChecked();
  await box.check();
  // An eighth of a beat at 60 bpm.
  expect(((await moment(page, 'iv'))?.glide as Json).roll).toBe(0.125);
  const every = insp(page).getByTestId('insp-roll-every');
  await expect(every).toHaveValue('0.125');
  await every.fill('0.25');
  await every.press('Enter');
  await expect.poll(async () => ((await moment(page, 'iv'))?.glide as Json).roll).toBe(0.25);
  const strikes = await page.evaluate(
    () =>
      (window.__algorhythms as unknown as Hook).store
        .getState()
        .compiled.voices.flatMap((v) => v.pulse ?? [])
        .filter((r) => r.hit && r.strike).length,
  );
  expect(strikes).toBeGreaterThan(0);
  await box.uncheck();
  expect(((await moment(page, 'iv'))?.glide as Json).roll).toBeUndefined();
  await undo(page);
  expect(((await moment(page, 'iv'))?.glide as Json).roll).toBe(0.25);
});

test('Syllables: typed per hit, the mapping shown, compiled into the timbre line', async ({
  page,
}) => {
  const pulse = {
    id: 'pu',
    type: 'pulse',
    at: 1,
    until: 5,
    step: 0.5,
    pattern: [1, 0.6],
    decay: 0.3,
    floor: 0.4,
    mode: 'together',
  };
  await open(page, 'choir', [pulse]);
  await select(page, ['pu']);
  await insp(page).getByTestId('insp-texture-more').locator('summary').click();
  const field = insp(page).getByTestId('insp-pulse-syllables');
  await expect(field).toHaveValue('');
  await field.fill('dm-ba  dm,ba');
  await expect(insp(page).getByTestId('insp-pulse-syllables-feedback')).toHaveText(
    'dm → “mm” on choir · ba → “ah” on choir',
  );
  await field.press('Enter');
  await expect
    .poll(async () => (await moment(page, 'pu'))?.syllables)
    .toEqual(['dm', 'ba', 'dm', 'ba']);
  await expect(field).toHaveValue('dm-ba-dm-ba');
  const presets = await page.evaluate(() =>
    (
      window.__algorhythms as unknown as {
        store: { getState(): { compiled: { voices: { timbre: { preset: string }[] }[] } } };
      }
    ).store
      .getState()
      .compiled.voices[0].timbre.map((c) => c.preset),
  );
  expect(presets).toContain('choir~a');
  expect(presets).toContain('choir~m');
  // A timbre glass has no vowels; a syllable naming a timbre switches to it.
  await open(page, 'glass', [{ ...pulse, syllables: ['organ', 'ba'] }]);
  await select(page, ['pu']);
  await insp(page).getByTestId('insp-texture-more').locator('summary').click();
  await expect(insp(page).getByTestId('insp-pulse-syllables-feedback')).toHaveText(
    'organ → organ · ba → nothing (glass has no vowels)',
  );
  await field.fill('');
  await field.press('Enter');
  await expect.poll(async () => (await moment(page, 'pu'))?.syllables).toBeUndefined();
});
