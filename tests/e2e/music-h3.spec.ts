/**
 * Phase 2 H3 on the Music screen: a chord channel's Pulse grid (a click on or off, I2: Shift soft; a bar
 * made its own), rolls (Alt-click) on the grid and the BEAT row, Make drums from channels, a
 * Volume point's Ramp in beats, Fade in and exact At, a melody's Re-strike switch and (S5) its
 * On the beat / After the beat switch. Nothing
 * plays (no Play), so it runs on every engine.
 */

import { expect, test, type Page } from '@playwright/test';

interface Mo {
  id: string;
  type: string;
  at: number;
  until?: number;
  target?: unknown;
  over?: number;
  from?: number;
  fromOf?: string;
  strike?: boolean;
  glide?: { land?: boolean };
  copy?: unknown;
  beat?: {
    patterns: Record<string, { rows: Record<string, number[]>; rolls?: Record<string, number[]> }>;
    bars: (string | null)[];
  };
}
interface PieceLike {
  moments: Mo[];
  voices: { id: string; part?: string; name?: string; timbre: string; drum?: string }[];
  drums?: Record<
    string,
    {
      patterns: Record<
        string,
        { rows: Record<string, number[]>; rolls?: Record<string, number[]> }
      >;
      bars: (string | null)[];
    }
  >;
}
type Pt = { x: number; y: number };
type Win = {
  __music: {
    newSong(tempo: boolean, kinds: string[]): void;
    hits(kind: string): { x: number; y: number; w: number; h: number; data: unknown }[];
    xy(t: number, y: number): Pt;
    at(t: number, p: number): Pt;
    rows(): { id: string; y: number; h: number }[];
    layout(): { score: { w: number } };
    selection(): { kind: string; a?: number; b?: number; pulse?: string } | null;
    pulseBar(part: string, bar: number): Pt;
    pulseCell(part: string, bar: number, step: number): Pt;
    beatBar(part: string, bar: number): Pt;
    drumCell(part: string, line: string | number, bar: number, step: number): Pt;
  };
  __algorhythms: {
    store: { getState(): { piece: PieceLike } };
    editor: { state: { getState(): { undoLabel: string } } };
  };
};

const BEAT = 60 / 84; // the empty song: 84 bpm, 4/4, 8 bars
const BAR = BEAT * 4;

async function newSong(page: Page, kinds: string[]): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./?example=night-sleeper');
  await page.waitForFunction(() => (window as unknown as Win).__music?.layout().score.w > 0);
  await page.evaluate((k) => (window as unknown as Win).__music.newSong(true, k), kinds);
  await page.waitForFunction(
    (n) => (window as unknown as Win).__algorhythms.store.getState().piece.voices.length >= n,
    kinds.length,
  );
  await settle(page);
}
const settle = (page: Page): Promise<void> => page.waitForTimeout(300);
const piece = (page: Page): Promise<PieceLike> =>
  page.evaluate(() => (window as unknown as Win).__algorhythms.store.getState().piece);
const undoLabel = (page: Page): Promise<string> =>
  page.evaluate(() => (window as unknown as Win).__algorhythms.editor.state.getState().undoLabel);
async function plus(page: Page): Promise<void> {
  const h = (await page.evaluate(() => (window as unknown as Win).__music.hits('addChord'))).find(
    (x) => x.data === 'song',
  );
  if (!h) throw new Error('No + on the Song strip');
  await page.mouse.click(h.x, h.y);
  await settle(page);
}
async function rowPoint(page: Page, id: string, t: number, f = 0.5): Promise<Pt> {
  const r = (await page.evaluate(() => (window as unknown as Win).__music.rows())).find(
    (x) => x.id === id,
  );
  if (!r) throw new Error('No row ' + id);
  return page.evaluate(([x, y]) => (window as unknown as Win).__music.xy(x, y), [
    t,
    r.y + r.h * f,
  ] as const);
}
const click = async (page: Page, p: Pt, alt = false): Promise<void> => {
  if (alt) await page.keyboard.down('Alt');
  await page.mouse.click(p.x, p.y);
  if (alt) await page.keyboard.up('Alt');
  await settle(page);
};
const pulse = async (page: Page): Promise<Mo> =>
  (await piece(page)).moments.find((m) => m.type === 'pulse' && m.beat)!;

test('a Pulse grid on a chord channel: a click on or off, Shift soft; Alt-click rolls; a bar of its own', async ({
  page,
}) => {
  await newSong(page, ['pad']);
  await plus(page);
  // a click on the Rhythm row: a two-bar Pulse on a grid
  await click(page, await rowPoint(page, 'rhythm', 0.5 * BAR, 0.25));
  expect(await undoLabel(page)).toBe('Add rhythm');
  let p = await pulse(page);
  expect(p.beat!.bars).toEqual(['A']);
  await expect(page.getByTestId('rhythm-grid')).toHaveAttribute('aria-pressed', 'true');
  const cell = (bar: number, s: number) =>
    page.evaluate(([b, st]) => (window as unknown as Win).__music.pulseCell('Pad', b, st), [
      bar,
      s,
    ] as const);
  const row = async (pid = 'A') => (await pulse(page)).beat!.patterns[pid]!.rows['*']!;
  // step 2 (the second 16th): off → loud → off (I2); Shift-click: soft
  await click(page, await cell(1, 2));
  expect(await undoLabel(page)).toBe('Hit');
  expect((await row())[1]).toBe(1);
  await click(page, await cell(1, 2));
  expect((await row())[1]).toBe(0);
  const c2 = await cell(1, 2);
  await page.keyboard.down('Shift');
  await page.mouse.click(c2.x, c2.y);
  await page.keyboard.up('Shift');
  await settle(page);
  expect((await row())[1]).toBe(0.6);
  await click(page, await cell(1, 2));
  expect((await row())[1]).toBe(0);
  // Alt-click: a roll of 2 on step 4, then 3
  await click(page, await cell(1, 4), true);
  expect(await undoLabel(page)).toBe('Roll');
  expect((await pulse(page)).beat!.patterns.A!.rolls!['*']![3]).toBe(2);
  await click(page, await cell(1, 4), true);
  expect((await pulse(page)).beat!.patterns.A!.rolls!['*']![3]).toBe(3);
  // bar 2 shares pattern A until it is made its own
  await click(
    page,
    await page.evaluate(() => (window as unknown as Win).__music.pulseBar('Pad', 2)),
  );
  const sel = await page.evaluate(() => (window as unknown as Win).__music.selection());
  expect(sel).toMatchObject({ kind: 'beat', a: 1, b: 1 });
  expect(sel!.pulse).toBe(p.id);
  await page.getByTestId('beat-own').click();
  await settle(page);
  p = await pulse(page);
  expect(p.beat!.bars).toEqual(['A', 'B']);
  await click(page, await cell(2, 16));
  expect((await row('B'))[15]).toBe(1);
  expect((await row('A'))[15]).toBe(0);
});

test('rolls on the BEAT row: Alt-click splits a hats cell', async ({ page }) => {
  await newSong(page, ['drums']);
  const pt = await page.evaluate(() =>
    (window as unknown as Win).__music.drumCell('Drums', 'Hats', 1, 3),
  );
  await click(page, pt, true);
  expect(await undoLabel(page)).toBe('Roll');
  const p = await piece(page);
  const dp = p.drums!.Drums!;
  const hats = p.voices.find((v) => v.drum === 'hats')!.id;
  expect(dp.patterns.A!.rolls![hats]![2]).toBe(2);
  // the hats' pulse now steps in 32nds
  const hp = p.moments.find(
    (m) => m.type === 'pulse' && JSON.stringify(m.target) === JSON.stringify({ voices: [hats] }),
  ) as Mo & { step: number };
  expect(hp.step).toBeCloseTo(BAR / 32, 4);
});

test('Make drums: picked channels become the lines of one kit, keeping their sounds and names', async ({
  page,
}) => {
  await newSong(page, ['pad', 'bass', 'lead']);
  await page.getByRole('button', { name: '+ Channel' }).click();
  await page.getByTestId('music-make-drums').click();
  await page.getByTestId('make-drums-Bass').check();
  await page.getByTestId('make-drums-Lead').check();
  await page.getByTestId('make-drums-go').click();
  await settle(page);
  expect(await undoLabel(page)).toBe('Make drums');
  const p = await piece(page);
  const kit = p.voices.filter((v) => v.part === 'Drums');
  expect(kit.map((v) => [v.name, v.timbre])).toEqual([
    ['Bass', 'organ'],
    ['Lead', 'flute'],
  ]);
  expect(p.voices.some((v) => v.part === 'Bass' || v.part === 'Lead')).toBe(false);
  expect(p.drums!.Drums!.bars.every((b) => b === 'A')).toBe(true);
  // its BEAT row takes clicks
  await click(
    page,
    await page.evaluate(() => (window as unknown as Win).__music.drumCell('Drums', 'Bass', 1, 1)),
  );
  expect((await piece(page)).drums!.Drums!.patterns.A!.rows[kit[0]!.id]![0]).toBeGreaterThan(0);
});

test('a Volume point: Ramp in beats, exact At, Fade in from silence', async ({ page }) => {
  await newSong(page, ['pad']);
  await plus(page);
  await click(page, await rowPoint(page, 'level', 1.5 * BAR, 0.6));
  expect(await undoLabel(page)).toBe('Volume point');
  const level = async () =>
    (await piece(page)).moments.find((m) => m.type === 'level' && !m.fromOf)!;
  await page.getByTestId('level-ramp').fill('4');
  await page.getByTestId('level-ramp').press('Enter');
  await settle(page);
  expect((await level()).over).toBeCloseTo(4 * BEAT, 3);
  await page.getByTestId('level-at').fill('2:3.5');
  await page.getByTestId('level-at').press('Enter');
  await settle(page);
  expect((await level()).at).toBeCloseTo(BAR + 2.5 * BEAT, 3);
  await page.getByTestId('level-from').getByRole('button', { name: 'Fade in' }).click();
  await settle(page);
  const lv = await level();
  expect(lv.from).toBe(0);
  const jump = (await piece(page)).moments.find((m) => m.fromOf === lv.id)!;
  expect(jump).toMatchObject({ type: 'level', gain: 0, over: 0 });
  expect(jump.at).toBeCloseTo(lv.at, 3);
});

test('a melody’s Re-strike: on by default, Hold keeps repeats as one sound', async ({ page }) => {
  await newSong(page, ['pad', 'lead']);
  await plus(page);
  await page.keyboard.press('d');
  await page.getByTestId('music-draw-part').selectOption('Lead');
  const pts = await page.evaluate(
    (bar) =>
      [0.1, 0.6, 1.1].map((f, i) => (window as unknown as Win).__music.at(f * bar, 70 + i * 2)),
    BAR,
  );
  await page.mouse.move(pts[0]!.x, pts[0]!.y);
  await page.mouse.down();
  for (const q of pts.slice(1)) await page.mouse.move(q.x, q.y, { steps: 6 });
  await page.mouse.up();
  await settle(page);
  expect(await undoLabel(page)).toBe('Draw');
  const strike = page.getByTestId('tune-strike');
  await expect(strike.getByRole('button', { name: 'Re-strike' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await strike.getByRole('button', { name: 'Hold' }).click();
  await settle(page);
  const tune = async () => (await piece(page)).moments.find((m) => m.type === 'tune' && !m.copy)!;
  expect((await tune()).strike).toBe(false);
  await strike.getByRole('button', { name: 'Re-strike' }).click();
  await settle(page);
  expect((await tune()).strike).toBeUndefined();
});

test('(S5) a melody on the bass lands on the beat; the switch moves it after', async ({ page }) => {
  await newSong(page, ['pad', 'bass']);
  await plus(page);
  await page.keyboard.press('d');
  await page.getByTestId('music-draw-part').selectOption('Bass');
  const pts = await page.evaluate(
    (bar) =>
      [0.1, 0.6, 1.1].map((f, i) => (window as unknown as Win).__music.at(f * bar, 38 + i * 2)),
    BAR,
  );
  await page.mouse.move(pts[0]!.x, pts[0]!.y);
  await page.mouse.down();
  for (const q of pts.slice(1)) await page.mouse.move(q.x, q.y, { steps: 6 });
  await page.mouse.up();
  await settle(page);
  const tune = async () => (await piece(page)).moments.find((m) => m.type === 'tune' && !m.copy)!;
  expect((await tune()).glide?.land).toBe(true);
  const land = page.getByTestId('tune-land');
  await expect(land.getByRole('button', { name: 'On the beat' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await land.getByRole('button', { name: 'After the beat' }).click();
  await settle(page);
  expect((await tune()).glide?.land).toBe(false);
  await expect(land.getByRole('button', { name: 'After the beat' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});
