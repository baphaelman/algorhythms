/**
 * S3: the rhythm grid you can find and hit. A grid pulse's cells are 16 px on a Rhythm row that
 * grows only for it; empty cells and beats drawn; Rate → Grid flashes the row; clicks land at 4,
 * 8 and 16 bars. The panel's Hits grid (Pulse and Drums) edits the same pattern as the board. A
 * sideways swipe never turns the browser's page. Nothing plays (no Play); audio muted all the same.
 */

import { expect, test, type Page } from '@playwright/test';

const BEAT = 60 / 84; // the empty song: 84 bpm, 4/4
const BAR = BEAT * 4;

type Pt = { x: number; y: number };
interface Pat {
  name: string;
  rows: Record<string, number[]>;
  rolls?: Record<string, number[]>;
}
interface Grid {
  patterns: Record<string, Pat>;
  bars: (string | null)[];
}
interface Mo {
  id: string;
  type: string;
  at: number;
  beat?: Grid;
}
interface PieceLike {
  moments: Mo[];
  voices: { id: string; part?: string; name?: string }[];
  drums?: Record<string, Grid>;
}
type Hit = { x: number; y: number; w: number; h: number; data: unknown };
type Win = {
  __music: {
    newSong(tempo: boolean, kinds: string[]): void;
    hits(kind: string): Hit[];
    xy(t: number, y: number): Pt;
    rect(): { x: number; y: number; w: number; h: number };
    rows(): { id: string; y: number; h: number }[];
    layout(): { score: { x: number; y: number; w: number; h: number } };
    cam(): { start: number; window: number; fit: boolean };
    pulseBar(part: string, bar: number): Pt;
    pulseCell(part: string, bar: number, step: number): Pt;
    beatBar(part: string, bar: number): Pt;
    drumCell(part: string, line: string | number, bar: number, step: number): Pt;
    flash(): string;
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
const channel = (page: Page, part: string) => page.locator(`[data-part="${part}"].m-cname`).click();
const row = async (page: Page, id: string) =>
  (await M(page, (m) => m.rows())).find((r) => r.id === id);

async function newSong(page: Page, kinds: string[], bars?: number): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./?example=night-sleeper');
  await page.waitForFunction(() => (window as unknown as Win).__music?.layout().score.w > 0);
  await page.evaluate((k) => (window as unknown as Win).__music.newSong(true, k), kinds);
  await page.waitForFunction(
    (n) => document.querySelectorAll('.m-cname').length >= n,
    kinds.length,
  );
  await settle(page);
  if (bars) {
    await page.getByTestId('song-length-exact').fill(String(bars));
    await page.getByTestId('song-length-exact').press('Enter');
    await settle(page);
  }
}

async function plus(page: Page): Promise<void> {
  const h = (await M(page, (m) => m.hits('addChord'))).find((x) => x.data === 'song')!;
  await page.mouse.click(h.x, h.y);
  await settle(page);
}

/** A Pad song with a grid pulse added by a click on the Rhythm row at bar 3. */
async function padGrid(page: Page, kinds = ['pad'], bars = 24): Promise<void> {
  await newSong(page, kinds, bars);
  await plus(page);
  await channel(page, 'Pad');
  await settle(page);
  const r = (await row(page, 'rhythm'))!;
  const q = await page.evaluate(
    ([t, y]) => (window as unknown as Win).__music.xy(t!, y!),
    [2.5 * BAR, r.y + 5],
  );
  await page.mouse.click(q.x, q.y);
  await settle(page);
}

const pulseRow = async (page: Page): Promise<number[]> => {
  const p = (await piece(page)).moments.find((m) => m.type === 'pulse' && m.beat)!;
  return p.beat!.patterns[p.beat!.bars[0]!]!.rows['*']!;
};
const pulseRolls = async (page: Page): Promise<number[]> => {
  const p = (await piece(page)).moments.find((m) => m.type === 'pulse' && m.beat)!;
  return p.beat!.patterns[p.beat!.bars[0]!]!.rolls?.['*'] ?? [];
};

/** The board canvas's pixel (RGB) at a page point. */
const pixel = (page: Page, p: Pt): Promise<number[]> =>
  page.evaluate(({ x, y }) => {
    const c = document.querySelector<HTMLCanvasElement>('.m-canvas')!;
    const r = c.getBoundingClientRect();
    const s = c.width / r.width;
    const d = c
      .getContext('2d')!
      .getImageData(Math.round((x - r.left) * s), Math.round((y - r.top) * s), 1, 1).data;
    return [d[0]!, d[1]!, d[2]!];
  }, p);
const lum = (c: number[]): number => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;

/** Zooms with − / + until the window reads `bars` bars. */
async function windowBars(page: Page, bars: number): Promise<void> {
  const read = page.getByTestId('music-window');
  for (let i = 0; i < 8; i++) {
    const t = (await read.textContent()) ?? '';
    const n = Number(/(\d+)\s*bar/i.exec(t)?.[1] ?? NaN);
    if (n === bars) break;
    await page.getByTestId(n > bars ? 'music-window-in' : 'music-window-out').click();
    await settle(page);
  }
  await expect(read).toContainText(`${bars} bar`, { ignoreCase: true });
  // the pulse (bars 3–4) in view
  await page.evaluate((t) => {
    const h = (window as unknown as { __algorhythms: { actions: { seek(t: number): void } } })
      .__algorhythms;
    h.actions.seek(t);
  }, 2 * BAR);
  await settle(page);
}

test('a grid pulse: 16 px cells, a taller Rhythm row only for its channel, empty cells drawn', async ({
  page,
}) => {
  await padGrid(page, ['pad', 'lead']);
  const cells = await M(page, (m) => m.hits('pulseCell'));
  expect(cells.length).toBeGreaterThanOrEqual(2);
  for (const c of cells) expect(c.h).toBeGreaterThanOrEqual(16);
  const rh = (await row(page, 'rhythm'))!;
  const padScore = (await M(page, (m) => m.layout())).score;
  expect(rh.h).toBeGreaterThanOrEqual(48);
  // the cells sit inside the row
  const rect = await M(page, (m) => m.rect());
  expect(cells[0]!.y - rect.y + cells[0]!.h / 2).toBeLessThanOrEqual(rh.y + rh.h);
  // empty cells are drawn (a faint well), the beats brighter; loud and soft differ
  const steps = await pulseRow(page);
  expect(steps.slice(0, 4)).toEqual([1, 0, 0.6, 0]);
  const pt = (st: number): Promise<Pt> =>
    page.evaluate((s) => (window as unknown as Win).__music.pulseCell('Pad', 3, s), st);
  // cell 5 (a beat, loud by default) off, so an empty beat cell can be seen
  const p5 = await pt(5);
  await page.mouse.click(p5.x, p5.y);
  await settle(page);
  // the row's own paper: left of the pulse, at the cells' height
  const paper = lum(await pixel(page, { x: (await pt(1)).x - 60, y: (await pt(1)).y }));
  const empty = lum(await pixel(page, await pt(2)));
  const beatEmpty = lum(await pixel(page, await pt(5)));
  const loud = lum(await pixel(page, await pt(1)));
  const softTop = lum(await pixel(page, { x: (await pt(3)).x, y: (await pt(3)).y - 5 }));
  const softLow = lum(await pixel(page, { x: (await pt(3)).x, y: (await pt(3)).y + 5 }));
  expect(Math.abs(empty - paper)).toBeGreaterThan(4);
  expect(Math.abs(loud - empty)).toBeGreaterThan(30);
  expect(Math.abs(softLow - softTop)).toBeGreaterThan(15);
  expect(Math.abs(beatEmpty - paper)).toBeGreaterThan(Math.abs(empty - paper) + 3);
  // another channel keeps the slim row, and its score is taller
  await channel(page, 'Lead');
  await settle(page);
  expect((await row(page, 'rhythm'))!.h).toBe(14);
  expect((await M(page, (m) => m.layout())).score.h).toBeGreaterThan(padScore.h + 30);
});

for (const bars of [4, 8, 16]) {
  test(`clicks land on cells 1, 7 and 16 at ${bars} bars (Shift soft, Alt roll, drag paints)`, async ({
    page,
  }) => {
    await padGrid(page);
    await windowBars(page, bars);
    const pt = (st: number): Promise<Pt> =>
      page.evaluate((s) => (window as unknown as Win).__music.pulseCell('Pad', 3, s), st);
    const before = await pulseRow(page);
    for (const st of [1, 7, 16]) {
      const p = await pt(st);
      await page.mouse.click(p.x, p.y);
      await settle(page);
    }
    const after = await pulseRow(page);
    const want = before.map((v, i) => ([0, 6, 15].includes(i) ? (v > 0 ? 0 : 1) : v));
    expect(after).toEqual(want);
    // Shift: soft on an empty cell (2)
    await page.keyboard.down('Shift');
    let p = await pt(2);
    await page.mouse.click(p.x, p.y);
    await page.keyboard.up('Shift');
    await settle(page);
    expect((await pulseRow(page))[1]).toBe(0.6);
    // Alt: a roll of 2 on cell 5
    await page.keyboard.down('Alt');
    p = await pt(5);
    await page.mouse.click(p.x, p.y);
    await page.keyboard.up('Alt');
    await settle(page);
    expect((await pulseRolls(page))[4]).toBe(2);
    // a drag from 9 (loud → off) to 12 paints them all off
    const a = await pt(9);
    const b = await pt(12);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 8 });
    await page.mouse.up();
    await settle(page);
    expect((await pulseRow(page)).slice(8, 12)).toEqual([0, 0, 0, 0]);
  });
}

test('Rate → Grid flashes the Rhythm row and says where the cells are', async ({ page }) => {
  await padGrid(page);
  const reg = (await M(page, (m) => m.hits('region')))[0]!;
  await page.mouse.click(reg.x, reg.y);
  await settle(page);
  const rate = page.getByTestId('rhythm-rate');
  await rate.getByRole('button', { name: '¼' }).click();
  await settle(page);
  expect((await row(page, 'rhythm'))!.h).toBe(14);
  await page.getByTestId('rhythm-grid').click();
  await settle(page);
  expect(await M(page, (m) => m.flash())).toBe('rhythm');
  await expect(rate).toContainText('Rhythm row, bottom of the board');
  await expect(rate).toContainText('The cells are under Hits and on the Rhythm row');
  expect((await row(page, 'rhythm'))!.h).toBeGreaterThanOrEqual(48);
  // the flash fades
  await page.waitForTimeout(1800);
  expect(await M(page, (m) => m.flash())).toBe('');
  // the picked pulse's panel has the Hits of its first bar
  await expect(page.getByTestId('pulse-hits')).toContainText('bar 3 · A · Main · shared by 2 bars');
});

test('panel Hits on a Pulse bar: loud, soft, roll and paint; the board and the panel agree', async ({
  page,
}) => {
  await padGrid(page);
  const pb = await M(page, (m) => m.pulseBar('Pad', 3));
  await page.mouse.click(pb.x, pb.y);
  await settle(page);
  const sec = page.getByTestId('beat-hits-sec');
  await expect(sec).toContainText('A · Main · 2 bars change together');
  const cell = (st: number) => page.getByTestId(`hit-1-${st}`);
  await expect(cell(1)).toHaveAttribute('data-level', 'loud');
  await expect(cell(3)).toHaveAttribute('data-level', 'soft');
  await expect(cell(2)).toHaveAttribute('aria-pressed', 'false');
  await expect(cell(1)).toHaveAttribute('aria-label', 'Pulse step 1: loud');
  // click: loud
  await cell(2).click();
  await expect(cell(2)).toHaveAttribute('data-level', 'loud');
  expect((await pulseRow(page))[1]).toBe(1);
  await settle(page);
  // the board draws it: cell 2 lit
  const p2 = await M(page, (m) => m.pulseCell('Pad', 3, 2));
  const p4 = await M(page, (m) => m.pulseCell('Pad', 3, 4));
  expect(Math.abs(lum(await pixel(page, p2)) - lum(await pixel(page, p4)))).toBeGreaterThan(30);
  // Shift: soft
  await cell(4).click({ modifiers: ['Shift'] });
  await expect(cell(4)).toHaveAttribute('data-level', 'soft');
  expect((await pulseRow(page))[3]).toBe(0.6);
  // Alt: roll 2 → 3 → 1
  await cell(6).click({ modifiers: ['Alt'] });
  await expect(cell(6)).toHaveAttribute('data-roll', '2');
  expect((await pulseRolls(page))[5]).toBe(2);
  await cell(6).click({ modifiers: ['Alt'] });
  await expect(cell(6)).toHaveAttribute('data-roll', '3');
  await cell(6).click({ modifiers: ['Alt'] });
  await expect(cell(6)).not.toHaveAttribute('data-roll');
  await expect(cell(6)).toHaveAttribute('data-level', 'loud');
  // a drag from 9 (loud → off) across to 12 paints them off
  const a = (await cell(9).boundingBox())!;
  const b = (await cell(12).boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
  await page.mouse.up();
  await settle(page);
  expect((await pulseRow(page)).slice(8, 12)).toEqual([0, 0, 0, 0]);
  // the board → the panel: a board click on cell 16 lights the panel's
  const p16 = await M(page, (m) => m.pulseCell('Pad', 3, 16));
  await page.mouse.click(p16.x, p16.y);
  await expect(cell(16)).toHaveAttribute('data-level', 'loud');
  // the keyboard: Enter toggles a focused cell
  await cell(8).focus();
  await page.keyboard.press('Enter');
  await expect(cell(8)).toHaveAttribute('data-level', 'loud');
  expect((await pulseRow(page))[7]).toBe(1);
});

test('panel Hits on a Drums bar: one line per drum, loud and soft, the board agrees', async ({
  page,
}) => {
  await newSong(page, ['drums']);
  const p0 = await piece(page);
  const part = Object.keys(p0.drums ?? {})[0]!;
  await channel(page, part);
  await settle(page);
  const q = await page.evaluate((pt) => (window as unknown as Win).__music.beatBar(pt, 1), part);
  await page.mouse.click(q.x, q.y);
  await settle(page);
  const lines = await M(page, (m) => m.hits('drumCell'));
  const rows = page.getByTestId('beat-hits').locator('.m-hits-row:not(.m-hits-head)');
  const nLines = new Set(lines.filter((h) => (h.data as { bar: number }).bar === 0).map((h) => h.y))
    .size;
  await expect(rows).toHaveCount(nLines);
  const kick = p0.voices.find((v) => v.part === part && /kick/i.test(v.name ?? ''))!;
  const kickRow = (await rows.allTextContents()).findIndex((t) => /kick/i.test(t)) + 1;
  expect(kickRow).toBeGreaterThan(0);
  const cell = (st: number) => page.getByTestId(`hit-${kickRow}-${st}`);
  const kickSteps = async () => {
    const d = (await piece(page)).drums![part]!;
    return d.patterns[d.bars[0]!]!.rows[kick.id]!;
  };
  const s0 = await kickSteps();
  const off = s0.findIndex((v, i) => !(v > 0) && i > 0) + 1;
  await cell(off).click();
  await expect(cell(off)).toHaveAttribute('data-level', 'loud');
  expect((await kickSteps())[off - 1]).toBe(0.8);
  await settle(page);
  const dp = await page.evaluate(
    ([pt, st]) =>
      (window as unknown as Win).__music.drumCell(pt as string, 'Kick', 1, st as number),
    [part, off],
  );
  const lit = lum(await pixel(page, dp));
  await cell(off).click({ modifiers: ['Shift'] });
  await expect(cell(off)).toHaveAttribute('data-level', 'soft');
  expect((await kickSteps())[off - 1]).toBe(0.4);
  await settle(page);
  // soft draws lower: its cell's top is no longer lit
  expect(Math.abs(lit - lum(await pixel(page, { x: dp.x, y: dp.y - 4 })))).toBeGreaterThan(20);
});

test('a sideways swipe never turns the page; horizontal scroll still moves time', async ({
  page,
}) => {
  await newSong(page, ['pad'], 24);
  for (const el of ['html', 'body']) {
    expect(
      await page.evaluate(
        (s) => getComputedStyle(document.querySelector(s)!).overscrollBehaviorX,
        el,
      ),
    ).toBe('none');
  }
  const url = page.url();
  const hist = await page.evaluate(() => history.length);
  // at the board's left edge at time 0, a swipe right (back)
  await windowBars(page, 8);
  await page.evaluate(() =>
    (
      window as unknown as { __algorhythms: { actions: { seek(t: number): void } } }
    ).__algorhythms.actions.seek(0),
  );
  await page.getByTestId('music-fit').click();
  await page.getByTestId('music-fit').click();
  const cam0 = await M(page, (m) => m.cam());
  const sc = (await M(page, (m) => m.layout())).score;
  const wheel = (sel: string, dx: number, x?: number, y?: number) =>
    page.evaluate(
      ({ sel, dx, x, y }) => {
        const el = document.querySelector(sel)!;
        const r = el.getBoundingClientRect();
        const e = new WheelEvent('wheel', {
          deltaX: dx,
          deltaY: 0,
          clientX: x ?? r.left + 4,
          clientY: y ?? r.top + r.height / 2,
          bubbles: true,
          cancelable: true,
        });
        el.dispatchEvent(e);
        return e.defaultPrevented;
      },
      { sel, dx, x, y },
    );
  const rect = await M(page, (m) => m.rect());
  expect(cam0.start).toBe(0);
  expect(await wheel('.m-canvas', -120, rect.x + sc.x + 2, rect.y + sc.y + 20)).toBe(true);
  // anywhere else on the screen too (the panel, the foot)
  expect(await wheel('[data-testid="music-panel"]', -120)).toBe(true);
  expect(await wheel('body', 120)).toBe(true);
  // a vertical wheel over the panel is left to scroll it
  expect(
    await page.evaluate(() => {
      const e = new WheelEvent('wheel', { deltaY: 80, bubbles: true, cancelable: true });
      document.querySelector('[data-testid="music-panel"]')!.dispatchEvent(e);
      return e.defaultPrevented;
    }),
  ).toBe(false);
  // (the hash holds the piece and follows edits; the page itself never changes)
  expect(page.url().split('#')[0]).toBe(url.split('#')[0]);
  expect(await page.evaluate(() => history.length)).toBe(hist);
  // a real horizontal wheel over the score pans time
  await page.mouse.move(rect.x + sc.x + sc.w / 2, rect.y + sc.y + sc.h / 2);
  await page.mouse.wheel(300, 0);
  await settle(page);
  expect((await M(page, (m) => m.cam())).start).toBeGreaterThan(0);
  // the Poster and Video screens: a sideways wheel is cancelled there too
  for (const s of ['poster', 'video']) {
    await page.getByTestId(`screen-${s}`).click();
    await settle(page);
    expect(await wheel('body', -120)).toBe(true);
  }
  expect(page.url().split('#')[0]).toBe(url.split('#')[0]);
});
