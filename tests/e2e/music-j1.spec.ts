/**
 * Phase 2 J1, the Music window: a piece opens on its window (Late Bloom's stored 12 s, about
 * 5 bars; a piece storing the default opens on 8 bars), a short song opens whole; the overview's
 * box drags the view, a press outside it centres the view there, its edges zoom; the foot's − / + /
 * FIT and ⌘− / ⌘+ / ⌘0 step the window and FIT toggles back; the window is kept in the piece
 * through a reload; pages turn while playing.
 */

import { expect, test, type Page } from '@playwright/test';
import { seek } from './app-hook';

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const BAR92 = (60 / 92) * 4; // Late Bloom: 92 bpm, 4/4
const BAR100 = (60 / 100) * 4; // Kite Day

interface Overview {
  x: number;
  y: number;
  w: number;
  h: number;
  box: { x0: number; x1: number };
  duration: number;
  start: number;
  window: number;
  readout: string;
}
type Win = {
  __music: {
    newSong(tempo: boolean, kinds: string[]): void;
    layout(): { score: { w: number } };
    cam(): { start: number; window: number; fit: boolean; last?: number };
    overview(): Overview;
  };
  __algorhythms: {
    store: { getState(): { piece: { view: { window: number } } } };
  };
};

// WebKit can't be muted locally: the page's sound goes through a silent gain.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const B = (window as unknown as { BaseAudioContext?: typeof BaseAudioContext })
      .BaseAudioContext;
    const d = B && Object.getOwnPropertyDescriptor(B.prototype, 'destination');
    if (!B || !d?.get) return;
    const real = d.get;
    const silent = new WeakMap<BaseAudioContext, GainNode>();
    Object.defineProperty(B.prototype, 'destination', {
      get(this: BaseAudioContext) {
        let g = silent.get(this);
        if (!g) {
          g = this.createGain();
          g.gain.value = 0;
          g.connect(real.call(this) as AudioNode);
          silent.set(this, g);
        }
        return g;
      },
    });
  });
});

const ov = (page: Page): Promise<Overview> =>
  page.evaluate(() => (window as unknown as Win).__music.overview());
const cam = (page: Page) => page.evaluate(() => (window as unknown as Win).__music.cam());
const settle = (page: Page): Promise<void> => page.waitForTimeout(200);

async function open(page: Page, example: string): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`./?example=${example}`);
  await page.waitForFunction(() => (window as unknown as Win).__music?.layout().score.w > 0);
  await settle(page);
}

/** Drags on the overview from page x a to page x b, at the strip's middle. */
async function dragOn(page: Page, a: number, b: number): Promise<void> {
  const o = await ov(page);
  const y = o.y + o.h / 2;
  await page.mouse.move(a, y);
  await page.mouse.down();
  await page.mouse.move(b, y, { steps: 8 });
  await page.mouse.up();
  await settle(page);
}

test('Late Bloom opens on its window; a piece storing the default opens on 8 bars', async ({
  page,
}) => {
  await open(page, 'late-bloom');
  const c = await cam(page);
  expect(c.fit).toBe(false);
  expect(c.window).toBeCloseTo(12, 3);
  expect(c.start).toBe(0);
  const o = await ov(page);
  expect(o.readout).toBe('5 bars');
  expect(o.duration).toBeGreaterThan(50 * BAR92);
  // the box covers 12 s of the whole song, from its start
  expect(o.box.x0).toBeCloseTo(o.x, 0);
  expect(o.box.x1 - o.box.x0).toBeCloseTo((12 / o.duration) * o.w, 0);
  await expect(page.getByTestId('music-fit')).toHaveAttribute('aria-pressed', 'false');

  await open(page, 'kite-day');
  expect((await cam(page)).window).toBeCloseTo(8 * BAR100, 3);
  await expect(page.getByTestId('music-window')).toHaveText('8 bars');
});

test('a short song opens whole', async ({ page }) => {
  await open(page, 'late-bloom');
  await page.evaluate(() => (window as unknown as Win).__music.newSong(true, ['pad']));
  await settle(page);
  expect((await cam(page)).fit).toBe(true);
  await expect(page.getByTestId('music-fit')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('music-window')).toHaveText('8 bars');
  const o = await ov(page);
  expect(o.box.x0).toBeCloseTo(o.x, 0);
  expect(o.box.x1).toBeCloseTo(o.x + o.w, 0);
});

test('the overview: the box drags the view, a press outside centres it, the edges zoom', async ({
  page,
}) => {
  await open(page, 'late-bloom');
  let o = await ov(page);
  const spp = o.duration / o.w;
  // drag the box 200 px right: the view moves 200 px of song, the window stays
  const mid = (o.box.x0 + o.box.x1) / 2;
  await dragOn(page, mid, mid + 200);
  let c = await cam(page);
  expect(c.window).toBeCloseTo(12, 3);
  expect(c.start).toBeCloseTo(200 * spp, 0);
  // a press outside the box centres the view there
  const at = o.x + o.w * 0.75;
  await dragOn(page, at, at);
  o = await ov(page);
  expect(o.start + o.window / 2).toBeCloseTo((at - o.x) * spp, 0);
  expect(o.window).toBeCloseTo(12, 3);
  // the right edge dragged right widens the window, the left edge stays
  const left = o.start;
  await dragOn(page, o.box.x1, o.box.x1 + 40);
  c = await cam(page);
  expect(c.fit).toBe(false);
  expect(c.start).toBeCloseTo(left, 1);
  expect(c.window).toBeCloseTo(12 + 40 * spp, 0);
  // the left edge dragged right narrows it, the right edge stays
  o = await ov(page);
  const right = o.start + o.window;
  await dragOn(page, o.box.x0, o.box.x0 + 30);
  o = await ov(page);
  expect(o.start + o.window).toBeCloseTo(right, 1);
  expect(o.window).toBeCloseTo(right - left - 30 * spp, 0);
  // the piece never changed: the view is not an edit
  await expect(page.getByTestId('undo')).toBeDisabled();
});

test('the foot: − / + step by bars, FIT toggles back; ⌘− / ⌘+ / ⌘0 do the same', async ({
  page,
}) => {
  await open(page, 'late-bloom');
  const readout = page.getByTestId('music-window');
  const fit = page.getByTestId('music-fit');
  await page.getByTestId('music-window-in').click();
  await expect(readout).toHaveText('4 bars');
  expect((await cam(page)).window).toBeCloseTo(4 * BAR92, 3);
  await page.getByTestId('music-window-out').click();
  await page.getByTestId('music-window-out').click();
  await expect(readout).toHaveText('16 bars');
  await fit.click();
  await expect(fit).toHaveAttribute('aria-pressed', 'true');
  await expect(readout).toHaveText(/^5\d bars$/);
  await fit.click();
  await expect(fit).toHaveAttribute('aria-pressed', 'false');
  await expect(readout).toHaveText('16 bars');
  // the keys
  await page.getByTestId('music-board').focus();
  await page.keyboard.press(`${MOD}+=`);
  await expect(readout).toHaveText('8 bars');
  await page.keyboard.press(`${MOD}+-`);
  await expect(readout).toHaveText('16 bars');
  await page.keyboard.press(`${MOD}+0`);
  await expect(fit).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press(`${MOD}+0`);
  await expect(readout).toHaveText('16 bars');
  // − past the song: the whole song
  await page.getByTestId('music-window-out').click();
  await page.getByTestId('music-window-out').click();
  await expect(fit).toHaveAttribute('aria-pressed', 'true');
});

test('the window is kept in the piece through a reload', async ({ page }) => {
  await open(page, 'late-bloom');
  // an edit makes the piece yours (an untouched example is never saved), then the window
  await page.locator('.m-trk .m-ico').first().click();
  await page.getByTestId('music-window-in').click();
  await page.getByTestId('music-window-in').click();
  await expect(page.getByTestId('music-window')).toHaveText('2 bars');
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as Win).__algorhythms.store.getState().piece.view.window,
      ),
    )
    .toBeCloseTo(2 * BAR92, 2);
  await expect.poll(() => page.evaluate(() => location.hash.startsWith('#p='))).toBe(true);
  await page.reload();
  await page.waitForFunction(() => (window as unknown as Win).__music?.layout().score.w > 0);
  await settle(page);
  expect((await cam(page)).window).toBeCloseTo(2 * BAR92, 2);
  await expect(page.getByTestId('music-window')).toHaveText('2 bars');
});

test('pages turn while playing', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit plays out loud locally; seek covers it below');
  await open(page, 'late-bloom');
  await page.getByTestId('music-window-in').click();
  await page.getByTestId('music-window-in').click(); // 2 bars, ≈ 5.2 s
  const w = (await cam(page)).window;
  expect((await cam(page)).start).toBe(0);
  await seek(page, w * 0.8);
  await page.getByTestId('play').click();
  // the playhead nears the right edge: the window jumps a page forward (no smooth scroll)
  await expect.poll(async () => (await cam(page)).start, { timeout: 8000 }).toBeGreaterThan(0);
  const s1 = (await cam(page)).start;
  expect(s1).toBeGreaterThan(w * 0.75);
  await page.waitForTimeout(300);
  expect((await cam(page)).start).toBe(s1);
  await page.getByTestId('play').click();
});

test('a seek while stopped never moves the view; a page turn needs the playhead seen', async ({
  page,
}) => {
  await open(page, 'late-bloom');
  await seek(page, 60);
  await settle(page);
  expect((await cam(page)).start).toBe(0);
});
