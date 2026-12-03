/**
 * S2 on the Music screen: the board's vertical range never changes with time, playback, page
 * turns or Select/Draw; only an edit that changes the music's pitch range does. A ¼ Pulse with
 * the last Accents (■▪▪) plays for a few seconds, zoomed in so the pages turn, and the pitch
 * mapping holds every frame; Select → Draw → Select keeps it; an empty song shows its channels'
 * ranges and a lone note gets two octaves. Plays only in Chromium (muted); WebKit and Firefox
 * check the rest. Original material.
 */

import { expect, test, type Page } from '@playwright/test';

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const BAR = (60 / 84) * 4; // the empty song: 84 bpm, 4/4

type Pitch = [number, number];
interface MusicHooks {
  newSong(tempo: boolean, kinds: string[]): void;
  hits(kind: string): { x: number; y: number; data: unknown }[];
  rows(): { id: string; y: number; h: number }[];
  xy(t: number, y: number): { x: number; y: number };
  at(t: number, p: number): { x: number; y: number };
  cam(): { start: number; window: number; fit: boolean };
  layout(): { score: { x: number; y: number; w: number; h: number }; pitch: Pitch | null };
  rect(): { x: number; y: number; w: number; h: number };
}
type Win = {
  __music: MusicHooks;
  __algorhythms: {
    store: {
      getState(): {
        piece: { moments: { type: string; step?: number; pattern?: number[] }[] };
        transport: { status: string };
      };
    };
  };
  __s2?: { log: string[]; starts: number[] };
};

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

const settle = (page: Page): Promise<void> => page.waitForTimeout(250);
const pitch = (page: Page): Promise<Pitch> =>
  page.evaluate(() => (window as unknown as Win).__music.layout().pitch!);

async function newSong(page: Page, kinds: string[]): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./?example=night-sleeper');
  await page.waitForFunction(() => (window as unknown as Win).__music?.layout().score.w > 0);
  await page.evaluate((k) => (window as unknown as Win).__music.newSong(true, k), kinds);
  await page.waitForFunction(
    (n) => document.querySelectorAll('.m-cname').length >= n,
    kinds.length,
  );
  await settle(page);
}
async function plus(page: Page): Promise<void> {
  const h = (await page.evaluate(() => (window as unknown as Win).__music.hits('addChord'))).find(
    (x) => x.data === 'song',
  )!;
  await page.mouse.click(h.x, h.y);
  await settle(page);
}
const channel = (page: Page, part: string) => page.locator(`[data-part="${part}"].m-cname`).click();

test('a ¼ Pulse with accents ■▪▪ plays, pages turning, and the board’s pitch mapping never moves', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'plays: Chromium only (muted)');
  await newSong(page, ['pad']);
  for (let i = 0; i < 4; i++) await plus(page);
  // the Pad's Rhythm row: a Pulse, Rate ¼, the last Accents
  const r = (await page.evaluate(() => (window as unknown as Win).__music.rows())).find(
    (x) => x.id === 'rhythm',
  )!;
  const pt = await page.evaluate(
    ([t, y]) => (window as unknown as Win).__music.xy(t!, y!),
    [0.5 * BAR, r.y + r.h * 0.25],
  );
  await page.mouse.click(pt.x, pt.y);
  await settle(page);
  await page.getByRole('group', { name: 'Rate' }).getByRole('button', { name: '¼' }).click();
  await page.getByRole('group', { name: 'Accents' }).getByRole('button').last().click();
  await settle(page);
  const pulse = (
    await page.evaluate(() => (window as unknown as Win).__algorhythms.store.getState().piece)
  ).moments.find((m) => m.type === 'pulse')!;
  expect(pulse.pattern).toEqual([1, 0.4, 0.4]);
  expect(pulse.step).toBeCloseTo(60 / 84 / 4, 4);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  // zoomed in, so pages turn while it plays
  for (let i = 0; i < 4; i++) await page.keyboard.press(`${MOD}+=`);
  await settle(page);
  const cam = await page.evaluate(() => (window as unknown as Win).__music.cam());
  expect(cam.window).toBeLessThan(3);
  const p0 = await pitch(page);
  // every frame: the pitch mapping and the score box
  await page.evaluate(() => {
    const w = window as unknown as Win;
    const s2 = { log: [] as string[], starts: [] as number[] };
    w.__s2 = s2;
    const f = (): void => {
      const l = w.__music.layout();
      const k = JSON.stringify([l.pitch, l.score]);
      if (s2.log.at(-1) !== k) s2.log.push(k);
      const st = w.__music.cam().start;
      if (s2.starts.at(-1) !== st) s2.starts.push(st);
      requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  });
  await page.keyboard.press('Space');
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as Win).__algorhythms.store.getState().transport.status,
      ),
    )
    .toBe('playing');
  await page.waitForTimeout(4000);
  const s2 = await page.evaluate(() => (window as unknown as Win).__s2!);
  await page.keyboard.press('Space');
  expect(s2.starts.length, 'pages turned while playing').toBeGreaterThan(1);
  expect(s2.log).toHaveLength(1);
  expect(JSON.parse(s2.log[0]!)[0]).toEqual(p0);
});

test('Select → Draw → Select leaves the board’s range as it was, on any channel', async ({
  page,
}) => {
  await newSong(page, ['pad', 'lead', 'bass']);
  await plus(page);
  await plus(page);
  const fit = await pitch(page);
  for (const part of ['Lead', 'Bass', 'Pad']) {
    await channel(page, part);
    await settle(page);
    expect(await pitch(page)).toEqual(fit);
    await page.keyboard.press('d');
    await settle(page);
    expect(await pitch(page), `Draw on ${part}`).toEqual(fit);
    await page.keyboard.press('v');
    await settle(page);
    expect(await pitch(page), `back from Draw on ${part}`).toEqual(fit);
  }
  // a Draw stroke on the Bass dragged past the bottom scrolls down while drawing
  await channel(page, 'Bass');
  await page.keyboard.press('d');
  await settle(page);
  const { score: sc } = await page.evaluate(() => (window as unknown as Win).__music.layout());
  const rb = await page.evaluate(() => (window as unknown as Win).__music.rect());
  const x0 = rb.x + sc.x + sc.w * 0.3;
  await page.mouse.move(x0, rb.y + sc.y + sc.h - 20);
  await page.mouse.down();
  await page.mouse.move(x0 + 10, rb.y + sc.y + sc.h + 14, { steps: 3 });
  for (let i = 0; i < 3; i++) await page.mouse.move(x0 + 12 + i, rb.y + sc.y + sc.h + 14);
  const during = await pitch(page);
  expect(during[0]).toBeLessThan(fit[0] - 2);
  await page.mouse.up();
  await settle(page);
  // released: the board fits what sounds, the stroke's notes in it
  const after = await pitch(page);
  expect(after[0]).toBeLessThan(fit[0]);
  expect(after[1]).toBeLessThanOrEqual(fit[1] + 1e-6);
});

test('the board’s range: an empty song shows its channels’ ranges; a lone note gets two octaves', async ({
  page,
}) => {
  await newSong(page, ['pad', 'bass']);
  // nothing sounds: Pad (50–79) and Bass (31–52), padded 1.5
  expect(await pitch(page)).toEqual([29.5, 80.5]);
  // one note on the bass (Draw keeps the view); the board then fits it, two octaves tall
  await channel(page, 'Bass');
  await page.keyboard.press('d');
  await page.keyboard.press('3');
  await settle(page);
  const q = await page.evaluate(() => (window as unknown as Win).__music.at(0.2, 40));
  await page.mouse.click(q.x, q.y);
  await settle(page);
  const p = await pitch(page);
  expect(p[1] - p[0]).toBeCloseTo(24, 6);
  expect(p[0]).toBeLessThan(40);
  expect(p[1]).toBeGreaterThan(40);
});
