/**
 * S1 on the Music screen: the editor never moves vertically (wheel and trackpad scrolls over the
 * score, the channel list, the rows, the ruler and the foot pan time only, at two window sizes,
 * and everything fits), the Melody panel's Fades numbers are not clipped, a long Song title
 * wraps whole, and a window starting mid-bar keeps the BEAT row out of the gutter.
 * Nothing plays (no Play); WebKit is muted through a silent gain all the same. Original material.
 */

import { expect, test, type Page } from '@playwright/test';

const BAR = (60 / 84) * 4; // the empty song: 84 bpm, 4/4
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

type Pt = { x: number; y: number };
type Hit = { x: number; y: number; w: number; h: number; data: unknown };
interface MusicHooks {
  newSong(tempo: boolean, kinds: string[]): void;
  hits(kind: string): Hit[];
  at(t: number, p: number): Pt;
  rows(): { id: string; y: number; h: number }[];
  rect(): { x: number; y: number; w: number; h: number };
  cam(): { start: number; window: number; fit: boolean };
  labels(): { row: string; x: number; w: number; text: string }[];
  layout(): {
    score: { x: number; y: number; w: number; h: number };
    gutter: number;
    pitch: [number, number] | null;
  };
}
type Win = { __music: MusicHooks; __algorhythms: { store: { getState(): { piece: Piece } } } };
interface Piece {
  voices: { part?: string }[];
}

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
const M = <T>(page: Page, f: (m: MusicHooks) => T): Promise<T> =>
  page.evaluate(`(${f.toString()})(window.__music)`) as Promise<T>;
const channel = (page: Page, part: string) => page.locator(`[data-part="${part}"].m-cname`).click();

async function open(page: Page, w: number, h: number): Promise<void> {
  await page.setViewportSize({ width: w, height: h });
  await page.goto('./?example=night-sleeper');
  await page.waitForFunction(() => (window as unknown as Win).__music?.layout().score.w > 0);
  await settle(page);
}
async function newSong(page: Page, kinds: string[]): Promise<void> {
  await open(page, 1440, 900);
  await page.evaluate((k) => (window as unknown as Win).__music.newSong(true, k), kinds);
  await page.waitForFunction(
    (n) => document.querySelectorAll('.m-cname').length >= n,
    kinds.length,
  );
  await settle(page);
}

/** Everything that would show a vertical move: page scroll, element tops, the score's pitches. */
const vertical = (page: Page) =>
  page.evaluate(() => {
    const top = (s: string) => document.querySelector(s)?.getBoundingClientRect().top ?? null;
    const m = (window as unknown as Win).__music;
    const scrolled: string[] = [];
    for (const el of document.querySelectorAll('body *'))
      if (el.scrollTop !== 0 && !el.closest('[data-testid="music-panel"]'))
        scrolled.push(el.className.toString());
    const l = m.layout();
    return {
      page: [window.scrollY, document.scrollingElement?.scrollTop ?? 0],
      tops: [
        '[data-testid="music-board"]',
        '[data-testid="music-panel"]',
        'canvas',
        '.m-cname',
      ].map(top),
      score: [l.score.y, l.score.h],
      pitch: l.pitch,
      scrolled,
    };
  });

for (const [w, h] of [
  [1280, 720],
  [1440, 900],
] as const) {
  test(`the Music screen never moves vertically at ${w}×${h}; scrolls pan time; it all fits`, async ({
    page,
  }) => {
    await open(page, w, h);
    // a channel open (its rows under the score) and a window shorter than the song
    const part = (
      await page.evaluate(() =>
        (window as unknown as Win).__algorhythms.store.getState().piece.voices.map((v) => v.part),
      )
    )[0]!;
    await channel(page, part);
    await page.getByTestId('music-board').focus();
    await page.keyboard.press(`${MOD}+=`);
    await page.keyboard.press(`${MOD}+=`);
    await settle(page);
    expect((await M(page, (m) => m.cam())).fit).toBe(false);
    // the page fits the window: nothing to scroll, nothing cut off
    const fit = await page.evaluate(() => ({
      doc: document.documentElement.scrollHeight,
      body: document.body.scrollHeight,
      vh: window.innerHeight,
      bottoms: ['[data-testid="music-board"]', '[data-testid="music-panel"]'].map(
        (s) => document.querySelector(s)!.getBoundingClientRect().bottom,
      ),
    }));
    expect(fit.doc).toBeLessThanOrEqual(fit.vh);
    expect(fit.body).toBeLessThanOrEqual(fit.vh);
    for (const b of fit.bottoms) expect(b).toBeLessThanOrEqual(fit.vh);
    const rows = await M(page, (m) => m.rows());
    const sc = (await M(page, (m) => m.layout())).score;
    const rect = await M(page, (m) => m.rect());
    const last = rows[rows.length - 1]!;
    expect(last.y + last.h).toBeLessThanOrEqual(rect.h + 1);

    const before = await vertical(page);
    const cname = (await page.locator('.m-cname').first().boundingBox())!;
    const hints = (await page.getByTestId('music-hints').boundingBox())!;
    const spots: Pt[] = [
      { x: rect.x + sc.x + sc.w / 2, y: rect.y + sc.y + sc.h / 2 }, // the score
      { x: rect.x + sc.x + 6, y: rect.y + sc.y + sc.h / 2 }, // the score's left edge
      { x: cname.x + cname.width / 2, y: cname.y + cname.height / 2 }, // the channel list
      { x: rect.x + sc.x + 200, y: rect.y + rows[0]!.y + rows[0]!.h / 2 }, // the rows
      { x: rect.x + sc.x + 200, y: rect.y + 20 }, // the ruler
      { x: hints.x + 20, y: hints.y + hints.height / 2 }, // the foot
    ];
    let start = (await M(page, (m) => m.cam())).start;
    let panned = 0;
    for (const p of spots) {
      await page.mouse.move(p.x, p.y);
      // a mouse wheel, then a trackpad's small steps, down and up
      await page.mouse.wheel(0, 240);
      for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 30);
      await page.mouse.wheel(0, -120);
      await settle(page);
      expect(await vertical(page)).toEqual(before);
      const s = (await M(page, (m) => m.cam())).start;
      if (Math.abs(s - start) > 1e-6) panned++;
      start = s;
    }
    // a vertical scroll over the board pans time (the score, its edge, the rows, the ruler)
    expect(panned).toBeGreaterThanOrEqual(4);
  });
}

test('the Melody panel’s Fades numbers show whole', async ({ page }) => {
  await newSong(page, ['pad', 'lead']);
  const h = (await M(page, (m) => m.hits('addChord'))).find((x) => x.data === 'song')!;
  await page.mouse.click(h.x, h.y);
  await settle(page);
  await page.keyboard.press('d');
  await page.getByTestId('music-draw-part').selectOption('Lead');
  const pts = await page.evaluate(
    (bar) =>
      [0.1, 0.6, 1.1].map((f, i) => (window as unknown as Win).__music.at(f * bar, 72 + i * 2)),
    BAR,
  );
  await page.mouse.move(pts[0]!.x, pts[0]!.y);
  await page.mouse.down();
  for (const q of pts.slice(1)) await page.mouse.move(q.x, q.y, { steps: 6 });
  await page.mouse.up();
  await settle(page);
  await page.keyboard.press('v');
  for (const id of ['tune-fade-in', 'tune-fade-out']) {
    const f = page.getByTestId(id);
    await f.fill('1.25');
    await f.press('Enter');
    await settle(page);
    await expect(f).toHaveValue(/^1\.2\d$/); // stored to the ms: four characters
    const box = await f.evaluate((el: HTMLInputElement) => {
      // the text's width in the field's font, against the room it has
      const c = document.createElement('canvas').getContext('2d')!;
      const cs = getComputedStyle(el);
      c.font = `${cs.fontSize} ${cs.fontFamily}`;
      const room = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      return { text: c.measureText(el.value).width, room };
    });
    expect(box.text).toBeLessThanOrEqual(box.room);
  }
});

test('a long Song title wraps and shows whole', async ({ page }) => {
  await newSong(page, ['pad']);
  await page.getByTestId('music-board').focus();
  await page.keyboard.press('Escape');
  const title = page.getByTestId('song-title');
  const long = 'A much longer song title (agent run) that has to wrap';
  await title.fill(long);
  await title.press('Enter');
  await settle(page);
  await expect(title).toHaveValue(long);
  const m = await title.evaluate((el: HTMLTextAreaElement) => ({
    sh: el.scrollHeight,
    ch: el.clientHeight,
    sw: el.scrollWidth,
    cw: el.clientWidth,
    line: parseFloat(getComputedStyle(el).fontSize),
  }));
  expect(m.ch).toBeGreaterThan(1.8 * m.line); // more than one line
  expect(m.sh).toBeLessThanOrEqual(m.ch + 1);
  expect(m.sw).toBeLessThanOrEqual(m.cw + 1);
  // Enter commits and never writes a line break
  await title.fill('Short');
  await title.press('Enter');
  await settle(page);
  await expect(title).toHaveValue('Short');
});

test('a window starting mid-bar keeps the BEAT row (and every row) out of the gutter', async ({
  page,
}) => {
  await newSong(page, ['pad', 'drums']);
  const part = (
    await page.evaluate(() =>
      (window as unknown as Win).__algorhythms.store.getState().piece.voices.map((v) => v.part),
    )
  ).find((p) => p !== 'Pad')!;
  await channel(page, part);
  await page.getByTestId('music-board').focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press(`${MOD}+=`);
  await settle(page);
  const rect = await M(page, (m) => m.rect());
  const { score, gutter } = await M(page, (m) => m.layout());
  const rows = await M(page, (m) => m.rows());
  const beatRow = rows.find((r) => r.id === 'beat')!;
  expect(beatRow).toBeTruthy();
  // the gutter's last few px beside the rows, as drawn (its names end 8 px before the board)
  const edge = () =>
    page.evaluate(
      ({ g, y0, y1 }) => {
        const c = document.querySelector('canvas')!;
        const k = c.width / c.getBoundingClientRect().width;
        const d = c
          .getContext('2d')!
          .getImageData(
            Math.round((g - 6) * k),
            Math.round(y0 * k),
            Math.round(5 * k),
            Math.round((y1 - y0) * k),
          ).data;
        return Array.from(d).join(',');
      },
      { g: gutter, y0: rows[0]!.y, y1: beatRow.y + beatRow.h },
    );
  const clean = await edge(); // the window starts on a bar: nothing reaches the gutter
  await page.mouse.move(rect.x + score.x + score.w / 2, rect.y + score.y + score.h / 2);
  const c0 = await M(page, (m) => m.cam());
  await page.mouse.wheel((0.5 * BAR * score.w) / c0.window, 0); // half a bar on
  await settle(page);
  const cam = await M(page, (m) => m.cam());
  const into = (cam.start / BAR) % 1;
  expect(into).toBeGreaterThan(0.1);
  expect(into).toBeLessThan(0.9);
  const left = rect.x + gutter;
  for (const kind of ['beatBar', 'drumCell']) {
    const hs = await page.evaluate((k) => (window as unknown as Win).__music.hits(k), kind);
    expect(hs.length).toBeGreaterThan(0);
    for (const h of hs) expect(h.x - h.w / 2).toBeGreaterThanOrEqual(left - 0.5);
  }
  const beat = (await M(page, (m) => m.labels())).filter((l) => l.row === 'beat');
  expect(beat.length).toBeGreaterThan(0);
  for (const l of beat) expect(l.x).toBeGreaterThanOrEqual(gutter);
  expect(await edge()).toBe(clean);
});
