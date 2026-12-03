/**
 * S4: a block's end at the song's end (the board's right edge) can be grabbed and dragged back,
 * in the whole-song view and zoomed in; a drag past the edge stops at the song's end; the rhythm
 * panel's From and To are typed bar:beat fields. Nothing plays (no Play); audio muted all the same.
 */

import { expect, test, type Page } from '@playwright/test';

const BEAT = 60 / 84; // the empty song: 84 bpm, 4/4
const BAR = BEAT * 4;
const BARS = 8;
const END = BARS * BAR;

type Pt = { x: number; y: number };
type Hit = { x: number; y: number; w: number; h: number; data: unknown };
interface Mo {
  id: string;
  type: string;
  at: number;
  until?: number;
  over?: number;
  target?: { part?: string };
}
interface PieceLike {
  moments: Mo[];
  end: { at?: number };
}
type Win = {
  __music: {
    newSong(tempo: boolean, kinds: string[]): void;
    hits(kind: string): Hit[];
    xy(t: number, y: number): Pt;
    rect(): { x: number; y: number; w: number; h: number };
    rows(): { id: string; y: number; h: number }[];
    layout(): {
      score: { x: number; y: number; w: number; h: number };
      start: number;
      window: number;
    };
    cam(): { start: number; window: number; fit: boolean };
  };
  __algorhythms: { store: { getState(): { piece: PieceLike } } };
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
const M = <T>(page: Page, f: (h: Win['__music']) => T): Promise<T> =>
  page.evaluate(`(${f.toString()})(window.__music)`) as Promise<T>;
const piece = (page: Page): Promise<PieceLike> =>
  page.evaluate(() => (window as unknown as Win).__algorhythms.store.getState().piece);
const row = async (page: Page, id: string) =>
  (await M(page, (m) => m.rows())).find((r) => r.id === id)!;
const pulse = async (page: Page): Promise<Mo> =>
  (await piece(page)).moments.find((m) => m.type === 'pulse' || m.type === 'walk')!;
const xy = (page: Page, t: number, y: number): Promise<Pt> =>
  page.evaluate(([a, b]) => (window as unknown as Win).__music.xy(a!, b!), [t, y]);
/** The board's right edge, page x. */
const right = async (page: Page): Promise<number> => {
  const r = await M(page, (m) => m.rect());
  return r.x + r.w;
};
const cursor = (page: Page): Promise<string> =>
  page.evaluate(() => getComputedStyle(document.querySelector('.m-canvas')!).cursor);

async function drag(page: Page, from: Pt, to: Pt): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  await settle(page);
}

/** An 8-bar Pad song with a chord and a Pulse (bars 3–4) on its Rhythm row, picked. */
async function padPulse(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./?example=night-sleeper');
  await page.waitForFunction(() => (window as unknown as Win).__music?.layout().score.w > 0);
  await page.evaluate(() => (window as unknown as Win).__music.newSong(true, ['pad']));
  await page.waitForFunction(() => document.querySelectorAll('.m-cname').length >= 1);
  await settle(page);
  await page.getByTestId('song-length-exact').fill(String(BARS));
  await page.getByTestId('song-length-exact').press('Enter');
  await settle(page);
  const add = (await M(page, (m) => m.hits('addChord'))).find((x) => x.data === 'song')!;
  await page.mouse.click(add.x, add.y);
  await settle(page);
  await page.locator('[data-part="Pad"].m-cname').click();
  await settle(page);
  const r = await row(page, 'rhythm');
  const q = await xy(page, 2.5 * BAR, r.y + 5);
  await page.mouse.click(q.x, q.y);
  await settle(page);
  expect((await pulse(page)).at).toBeCloseTo(2 * BAR, 2);
}

/** Drags the rhythm's end past the board's right edge: it stops at the song's end. */
async function endToSongEnd(page: Page): Promise<void> {
  const e = (await M(page, (m) => m.hits('regionEnd')))[0]!;
  await drag(page, e, { x: (await right(page)) + 60, y: e.y });
  expect((await pulse(page)).until).toBeCloseTo(END, 2);
}

/**
 * The end at the board's edge is a handle inside the board (resize cursor), and a drag from
 * there back to `back` moves it: `dy` px below the handle's top (default: its middle).
 */
async function dragBack(page: Page, back: number, dy?: number): Promise<void> {
  const R = await right(page);
  const e = (await M(page, (m) => m.hits('regionEnd')))[0]!;
  // the handle's whole span is on the board
  expect(e.x + e.w / 2).toBeLessThanOrEqual(R + 0.5);
  expect(e.w).toBeGreaterThanOrEqual(10);
  const at = { x: R - 3, y: dy === undefined ? e.y : e.y - e.h / 2 + dy };
  await page.mouse.move(at.x, at.y);
  await settle(page);
  expect(await cursor(page)).toBe('ew-resize');
  await drag(page, at, await xy(page, back, at.y));
  expect((await pulse(page)).until).toBeCloseTo(back, 2);
}

/** Pans a zoomed board to the song's end (a vertical wheel pans time). */
async function toTheEnd(page: Page): Promise<void> {
  const sc = (await M(page, (m) => m.layout())).score;
  await page.mouse.move(sc.x + sc.w / 2, sc.y + sc.h / 2);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 2000);
  await settle(page);
  expect((await M(page, (m) => m.cam())).fit).toBe(false);
  const v = await M(page, (m) => m.layout());
  expect(v.window).toBeLessThan(END / 2);
  expect(v.start + v.window).toBeCloseTo(END, 2);
}

test('a Pulse ending at the song end: grabbed at the board edge and dragged back (FIT)', async ({
  page,
}) => {
  await padPulse(page);
  await page.keyboard.press('ControlOrMeta+0');
  await settle(page);
  if (!(await M(page, (m) => m.cam())).fit) {
    await page.keyboard.press('ControlOrMeta+0');
    await settle(page);
  }
  expect((await M(page, (m) => m.cam())).fit).toBe(true);
  await endToSongEnd(page);
  await dragBack(page, 6 * BAR);
  // a grid Pulse: grabbed on the bar names under its block too (the cells stay clickable)
  await endToSongEnd(page);
  const r = await row(page, 'rhythm');
  expect(r.h).toBeGreaterThan(14);
  const e = (await M(page, (m) => m.hits('regionEnd')))[0]!;
  const cell = (await M(page, (m) => m.hits('pulseCell'))).at(-1)!;
  expect(e.y + e.h / 2).toBeLessThanOrEqual(cell.y - cell.h / 2 + 0.5);
  await dragBack(page, 5 * BAR, 14 + 6);
});

test('a Pulse ending at the song end: grabbed and dragged back zoomed in', async ({ page }) => {
  await padPulse(page);
  await endToSongEnd(page);
  for (let i = 0; i < 2; i++) await page.getByTestId('music-window-in').click();
  await settle(page);
  await toTheEnd(page);
  await dragBack(page, END - 2 * BEAT);
  // dragged back out to the edge, then grabbed again
  await endToSongEnd(page);
  await dragBack(page, END - BAR);
});

test('a rhythm stored past the song end draws and grabs its end at the song end', async ({
  page,
}) => {
  await padPulse(page);
  // a shorter song leaves the pulse running past its end
  await endToSongEnd(page);
  // up to the song's panel
  for (let i = 0; i < 3 && !(await page.getByTestId('song-length-exact').isVisible()); i++) {
    await page.keyboard.press('Escape');
    await settle(page);
  }
  await page.getByTestId('song-length-exact').fill(String(BARS - 2));
  await page.getByTestId('song-length-exact').press('Enter');
  await settle(page);
  expect((await piece(page)).end.at).toBeCloseTo(END - 2 * BAR, 2);
  expect((await pulse(page)).until).toBeGreaterThan(END - 2 * BAR + 0.1);
  const R = await right(page);
  const e = (await M(page, (m) => m.hits('regionEnd')))[0]!;
  expect(e.x).toBeLessThanOrEqual(R);
  await dragBack(page, 4 * BAR);
});

test('the song end and a Volume point at the song end: grabbed at the board edge', async ({
  page,
}) => {
  await padPulse(page);
  const R = await right(page);
  // the song's end mark on the ruler (FIT): a handle inside the board
  const mark = (await M(page, (m) => m.hits('end')))[0]!;
  expect(mark.w).toBeGreaterThanOrEqual(10);
  expect(mark.x + mark.w / 2).toBeLessThanOrEqual(R + 0.5);
  await page.mouse.move(R - 3, mark.y);
  await settle(page);
  expect(await cursor(page)).toBe('ew-resize');
  // a Volume point added near the end, dragged past the board's edge, stops at the song's end
  const lv = await row(page, 'level');
  const q = await xy(page, END - BAR, lv.y + lv.h / 2);
  await page.mouse.click(q.x, q.y);
  await settle(page);
  const lvl = () => piece(page).then((p) => p.moments.find((m) => m.type === 'level')!);
  const p0 = (await M(page, (m) => m.hits('levelPt')))[0]!;
  await drag(page, p0, { x: R + 60, y: p0.y });
  let m = await lvl();
  expect(m.at + m.over!).toBeCloseTo(END, 2);
  // grabbed at the edge, dragged back a bar
  const p1 = (await M(page, (m) => m.hits('levelPt')))[0]!;
  expect(p1.x + p1.w / 2).toBeLessThanOrEqual(R + 0.5);
  await page.mouse.move(R - 3, p1.y);
  await settle(page);
  expect(await cursor(page)).toBe('move');
  await drag(page, { x: R - 3, y: p1.y }, await xy(page, END - BAR, p1.y));
  m = await lvl();
  expect(m.at + m.over!).toBeCloseTo(END - BAR, 2);
  // the song's end, dragged back from the edge
  await drag(page, { x: R - 3, y: mark.y }, await xy(page, END - BAR, mark.y));
  expect((await piece(page)).end.at).toBeCloseTo(END - BAR, 2);
});

test('the rhythm panel: From and To typed as bar:beat (Pulse, Arpeggio, Wander)', async ({
  page,
}) => {
  await padPulse(page);
  const from = page.getByTestId('rhythm-from');
  const to = page.getByTestId('rhythm-to');
  await expect(from).toHaveValue('3:1');
  await expect(to).toHaveValue('5:1');
  await to.fill('6:3');
  await to.press('Enter');
  await settle(page);
  expect((await pulse(page)).until).toBeCloseTo((5 * 4 + 2) * BEAT, 2);
  await expect(to).toHaveValue('6:3');
  // past the song's end: stops there
  await to.fill('40');
  await to.press('Enter');
  await settle(page);
  expect((await pulse(page)).until).toBeCloseTo(END, 2);
  // nonsense is put back
  await to.fill('soon');
  await to.press('Enter');
  await settle(page);
  await expect(to).toHaveValue('9:1');
  // From moves the start and keeps the end
  await from.fill('2:2');
  await from.press('Enter');
  await settle(page);
  let mo = await pulse(page);
  expect(mo.at).toBeCloseTo(5 * BEAT, 2);
  expect(mo.until).toBeCloseTo(END, 2);
  // undo puts the start back
  await page.keyboard.press('ControlOrMeta+z');
  await settle(page);
  expect((await pulse(page)).at).toBeCloseTo(2 * BAR, 2);
  for (const kind of ['Arpeggio', 'Wander']) {
    await page.getByTestId('rhythm-kind').getByRole('button', { name: kind }).click();
    await settle(page);
    await to.fill('7:1');
    await to.press('Enter');
    await settle(page);
    mo = await pulse(page);
    expect(mo.until, kind).toBeCloseTo(6 * BAR, 2);
    await from.fill('4');
    await from.press('Enter');
    await settle(page);
    expect((await pulse(page)).at, kind).toBeCloseTo(3 * BAR, 2);
    await from.fill('3');
    await from.press('Enter');
    await settle(page);
  }
});
