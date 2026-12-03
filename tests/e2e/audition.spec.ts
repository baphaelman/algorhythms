/**
 * Auditioning on the Music screen (PLAN.md §11.3, owner 2026-11-21): a chord pick in the chord
 * panel's matrix sounds while stopped, and not while playing (heard through the hot-swap instead).
 * The palette drag, palette hover and dot drag auditions went with the old editor (phase 2 Drop
 * list). Sound is read through the debug hook's analyser. Chromium only.
 */

import { expect, test, type Page } from '@playwright/test';

test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium is enough here');

interface AuditionHook {
  audition: { count: number; suppressed: number; active: boolean };
}
const hook = (page: Page) =>
  page.evaluate(() => {
    const h = window.__algorhythms as unknown as AuditionHook;
    return {
      count: h.audition.count,
      suppressed: h.audition.suppressed,
      active: h.audition.active,
    };
  });
interface MusicHook {
  blocks(strip: string): { label: string }[];
  chordAt(strip: string, n: number): { x: number; y: number };
  layout(): { score: { w: number } };
}

/** The output's highest RMS over `ms` (sampled every 25 ms). */
function peakRms(page: Page, ms: number): Promise<number> {
  return page.evaluate(async (ms) => {
    const an = window.__algorhythms!.analyser();
    if (!an) return -1;
    const buf = new Float32Array(an.fftSize);
    let peak = 0;
    const end = performance.now() + ms;
    while (performance.now() < end) {
      an.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      peak = Math.max(peak, Math.sqrt(sum / buf.length));
      await new Promise((r) => setTimeout(r, 25));
    }
    return peak;
  }, ms);
}

/** Waits up to `ms` for audible output; returns its RMS (0 if none). Generous for a loaded machine. */
function waitForSound(page: Page, ms = 20_000): Promise<number> {
  return page.evaluate(async (ms) => {
    const end = performance.now() + ms;
    while (performance.now() < end) {
      const an = window.__algorhythms!.analyser();
      if (an) {
        const buf = new Float32Array(an.fftSize);
        an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += v * v;
        const rms = Math.sqrt(sum / buf.length);
        if (rms > 0.002) return rms;
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    return 0;
  }, ms);
}

/** Waits for the output to fall silent (an FX tail may ring after the last sound). */
async function waitForSilence(page: Page): Promise<void> {
  await expect.poll(() => peakRms(page, 200), { timeout: 15_000 }).toBeLessThan(0.0005);
}

test('a chord pick sounds while stopped, and not while playing', async ({ page }) => {
  // Loading, a fresh engine and waits for silence take a while on a loaded machine.
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./?example=crease');
  await page.waitForFunction(
    () => ((window as unknown as { __music?: MusicHook }).__music?.layout().score.w ?? 0) > 0,
  );
  // the whole song in view (pieces open on 8 bars; Em is at 16 s)
  await page.getByTestId('music-fit').click();
  await expect
    .poll(() => page.evaluate(() => window.__algorhythms!.store.getState().transport.audio))
    .toBe('ready');
  // Select Choir's Em block (a click selects and auditions it).
  await page.click('.m-cname[data-part="Choir"]');
  const n = await page.evaluate(
    () =>
      (window as unknown as { __music: MusicHook }).__music
        .blocks('Choir')
        .findIndex((b) => b.label === 'Em') + 1,
  );
  expect(n).toBeGreaterThan(0);
  const pt = await page.evaluate(
    (i) => (window as unknown as { __music: MusicHook }).__music.chordAt('Choir', i),
    n,
  );
  await page.mouse.click(pt.x, pt.y);
  await page.mouse.move(2, 2);
  const cells = page.locator('[data-testid=chord-matrix] .m-cell');
  await expect(cells.first()).toBeVisible();
  await waitForSilence(page);
  const c0 = (await hook(page)).count;
  await cells.nth(3).click();
  await expect.poll(async () => (await hook(page)).count).toBe(c0 + 1);
  expect(await waitForSound(page)).toBeGreaterThan(0.002);
  // One-shot: it ends by itself.
  await expect.poll(async () => (await hook(page)).active, { timeout: 15_000 }).toBe(false);

  // While playing, picks are heard through the hot-swap, not auditioned.
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.__algorhythms!.store.getState().transport.status))
    .toBe('playing');
  const s = await hook(page);
  await cells.nth(1).click();
  await expect.poll(async () => (await hook(page)).suppressed).toBe(s.suppressed + 1);
  expect((await hook(page)).count).toBe(s.count);
});
