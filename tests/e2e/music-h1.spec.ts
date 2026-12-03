/**
 * Phase 2 H1 on the Music screen: the top bar shows the song's length before anything sounds
 * (B7), a landing chord's At is its time (B6), the Lines buttons follow the channel's line count
 * (5 included), a stepped-down block is named by the chord it lands on, and a chord placed at the
 * song's end grows it by a bar with a notice (B4).
 */

import { expect, test, type Page } from '@playwright/test';

interface PieceLike {
  moments: { id: string; type: string; at: number; glide?: Record<string, unknown> }[];
  voices: { id: string; part?: string }[];
  end: { at?: number };
}
type Win = {
  __music: {
    newSong(tempo: boolean, kinds: string[]): void;
    hits(kind: string): { x: number; y: number; data: unknown }[];
    blocks(strip: string): { id: string; at: number; label: string }[];
    chordAt(strip: string, n: number): { x: number; y: number };
    voicesAt(t: number): { voice: number }[];
    layout(): { score: { w: number } };
  };
  __algorhythms: { store: { getState(): { piece: PieceLike } } };
};

const BAR = (60 / 84) * 4; // the empty song: 84 bpm, 4/4, 8 bars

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
const blocks = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__music.blocks('song'));

async function plus(page: Page): Promise<void> {
  const h = await page.evaluate(() =>
    (window as unknown as Win).__music.hits('addChord').find((x) => x.data === 'song'),
  );
  if (!h) throw new Error('No + on the Song strip');
  await page.mouse.click(h.x, h.y);
  await settle(page);
}
async function pickBlock(page: Page, n: number): Promise<void> {
  const p = await page.evaluate((i) => (window as unknown as Win).__music.chordAt('Song', i), n);
  await page.mouse.click(p.x, p.y);
  await settle(page);
}
const kv = (page: Page, k: string) =>
  page
    .getByTestId('music-panel')
    .locator('.m-kv > div', { has: page.locator(`dt:text-is("${k}")`) })
    .locator('dd');

test('an empty song shows its length in the top bar (B7)', async ({ page }) => {
  await newSong(page, ['pad']);
  expect((await piece(page)).moments).toHaveLength(0);
  // 8 bars at 84 bpm: 22.9 s
  await expect(page.getByTestId('duration')).toHaveText('00:22.9');
});

test('a landing chord: At is its time, Lines offers the channel’s lines, a step down names its chord', async ({
  page,
}) => {
  await newSong(page, ['pad']);
  await plus(page);
  await plus(page);
  const ms = (await piece(page)).moments;
  // new chords land in 0.35 s, whatever the piece's glide defaults
  for (const m of ms) expect(m.glide).toMatchObject({ land: true, length: 0.35, stagger: 0 });
  await pickBlock(page, 2);
  await expect(kv(page, 'At')).toHaveText(/^bar 2:1 · holds/);
  const lines = page.getByTestId('chord-lines').getByRole('group', { name: 'Lines' });
  await expect(lines.getByRole('button')).toHaveText(['1', '2', '3', '4']);
  // a fifth line on the channel: Lines offers 5 and sounds it
  await page.getByTestId('music-channels').getByText('Pad', { exact: true }).first().click();
  await page.getByRole('button', { name: 'More lines' }).click();
  await settle(page);
  await pickBlock(page, 2);
  await expect(lines.getByRole('button')).toHaveText(['1', '2', '3', '4', '5']);
  await lines.getByRole('button', { name: '5' }).click();
  await settle(page);
  const n = await page.evaluate(
    (t) => (window as unknown as Win).__music.voicesAt(t).length,
    BAR * 1.5,
  );
  expect(n).toBe(5);
  // Shape → Step down: the block is named by the chord it lands on, not "↓1"
  await page.getByTestId('chord-shape').getByRole('button', { name: 'Step down' }).click();
  await settle(page);
  const b = (await blocks(page))[1]!;
  expect((await piece(page)).moments.find((m) => m.id === b.id)!.type).toBe('shift');
  expect(b.label).not.toMatch(/[↑↓]/);
  expect(b.label).toMatch(/^[A-G]/);
});

test('a chord placed at the song’s end grows it by a bar and says so (B4)', async ({ page }) => {
  await newSong(page, ['pad']);
  const end0 = (await piece(page)).end.at!;
  expect(end0).toBeCloseTo(8 * BAR, 3);
  for (let i = 0; i < 8; i++) await plus(page);
  expect((await piece(page)).end.at).toBeCloseTo(end0, 3);
  await plus(page);
  expect((await blocks(page)).at(-1)!.at).toBeCloseTo(8 * BAR, 2);
  expect((await piece(page)).end.at).toBeCloseTo(9 * BAR, 2);
  await expect(page.getByTestId('music-hints')).toContainText(
    'Song now 9 bars: a moment starts at its end',
  );
});
