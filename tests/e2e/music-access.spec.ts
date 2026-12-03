/**
 * The Music board without a mouse (PLAN §11.5) and with fingers (§11.3b): Tab into the board,
 * arrows between blocks, strips and lines, Enter selects, Delete deletes, Esc goes up, a live
 * region reads it all; Help lists the new keys. Touch: a tap selects, a drag past 10 px moves,
 * pinch zooms, two fingers pan (Chromium's real touches through CDP).
 */

import { expect, test, type Page } from '@playwright/test';
import { fingerTap, installTouch, touchDrag, twoFinger, type Pt } from './touch';

test.skip(({ browserName }) => browserName !== 'chromium', 'the board is one canvas: Chromium');

interface Cursor {
  kind: 'block' | 'line';
  id?: string;
  strip?: string;
  voice?: number;
  t?: number;
}
interface MusicHook {
  layout(): { score: { w: number } };
  blocks(strip: string): { id: string; ids: string[]; at: number }[];
  chordAt(strip: string, n: number): Pt;
  selection(): { kind: string; id?: string; voice?: number } | null;
  cursor(): { at: Cursor | null; shown: boolean };
  cam(): { start: number; window: number; fit: boolean };
  rect(): { x: number; y: number; w: number; h: number };
}
type Win = Window & {
  __music: MusicHook;
  __algorhythms: {
    store: { getState(): { piece: { moments: { id: string; at: number }[] } } };
    editor: { state: { getState(): { undoLabel: string } } };
  };
};

const M = <T>(page: Page, f: (h: MusicHook) => T): Promise<T> =>
  page.evaluate(`(${f.toString()})(window.__music)`) as Promise<T>;
const live = (page: Page) => page.getByTestId('music-live');
const board = (page: Page) => page.getByTestId('music-board');

async function open(page: Page, example = 'night-sleeper'): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`./?example=${example}`);
  await page.waitForFunction(() => (window as unknown as Win).__music?.layout().score.w > 0);
  // the whole song (pieces open on a window, J1), as these checks were written for
  await page.keyboard.press('ControlOrMeta+0');
  await expect.poll(async () => (await M(page, (h) => h.cam())).fit).toBe(true);
  await page.waitForTimeout(200);
}

/** Tabs until the board has focus (at most 60 presses). */
async function tabToBoard(page: Page): Promise<void> {
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    if (await board(page).evaluate((el) => document.activeElement === el)) return;
  }
  throw new Error('Tab never reached the board');
}

test('Tab into the board; arrows, Enter, Esc and Delete work; the live region reads them', async ({
  page,
}) => {
  await open(page);
  await tabToBoard(page);
  // the ring shows with keyboard focus, and the region says where the cursor is
  expect(await board(page).evaluate((el) => el.matches(':focus-visible'))).toBe(true);
  const c0 = await M(page, (h) => h.cursor());
  expect(c0.shown).toBe(true);
  expect(c0.at?.kind).toBe('block');
  await expect(live(page)).toContainText(/at (bar \d+|[\d.]+ s)/);
  await expect(live(page)).toContainText('Enter selects');

  // → moves along the strip, one block at a time
  const song = await M(page, (h) => h.blocks('song'));
  const i0 = song.findIndex((b) => b.ids.includes(c0.at!.id!));
  await page.keyboard.press('ArrowRight');
  const c1 = (await M(page, (h) => h.cursor())).at!;
  expect(c1).toMatchObject({ kind: 'block', strip: 'song' });
  expect(song[i0 + 1]?.ids).toContain(c1.id);
  const said = (await live(page).textContent())!.trim();
  expect(said).toMatch(/bar \d+|\d s/);

  // Enter selects it; nothing was selected before
  expect(await M(page, (h) => h.selection())).toBeNull();
  await page.keyboard.press('Enter');
  expect(await M(page, (h) => h.selection())).toMatchObject({ kind: 'moment', id: c1.id });
  await expect(live(page)).toContainText('Selected');

  // ↓ through the strips down to the score's lines; Enter picks a note there
  for (let i = 0; i < 12; i++) {
    if ((await M(page, (h) => h.cursor())).at?.kind === 'line') break;
    await page.keyboard.press('ArrowDown');
  }
  const line = (await M(page, (h) => h.cursor())).at!;
  expect(line.kind).toBe('line');
  await expect(live(page)).toContainText(' line, ');
  await page.keyboard.press('ArrowDown');
  const lower = (await M(page, (h) => h.cursor())).at!;
  expect(lower.kind).toBe('line');
  await page.keyboard.press('Enter');
  const note = await M(page, (h) => h.selection());
  expect(note).toMatchObject({ kind: 'note', voice: lower.voice });

  // Esc goes up a level: note → its moment
  await page.keyboard.press('Escape');
  expect(await M(page, (h) => h.selection())).toMatchObject({ kind: 'moment', id: note!.id });

  // back on the Song strip, Delete removes the selected chord, announced
  await page.keyboard.press('Escape');
  for (let i = 0; i < 12; i++) {
    if ((await M(page, (h) => h.cursor())).at?.kind === 'block') break;
    await page.keyboard.press('ArrowUp');
  }
  for (let i = 0; i < 12; i++) {
    if ((await M(page, (h) => h.cursor())).at?.strip === 'song') break;
    await page.keyboard.press('ArrowUp');
  }
  const target = (await M(page, (h) => h.cursor())).at!;
  expect(target.strip).toBe('song');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Delete');
  await expect(live(page)).toContainText('Deleted a chord');
  const ids = await page.evaluate(() =>
    (window as unknown as Win).__algorhythms.store.getState().piece.moments.map((m) => m.id),
  );
  expect(ids).not.toContain(target.id);
  // undo is announced too
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await expect(live(page)).toContainText('Undo: Remove chord');
});

test('the top bar spells the key as on every screen (E♭ lydian, not Eb-lydian)', async ({
  page,
}) => {
  await open(page);
  const text = (await page.getByTestId('keyvoices').textContent())!;
  expect(text).toMatch(/^[A-G][♭♯]? [a-z ]+ · \d+ \/ \d+ lines$/);
  expect(text).not.toMatch(/^[A-G]b|-/);
  expect(text.startsWith('E♭ lydian')).toBe(true);
});

test('a click focuses the board without the ring; the first arrow shows it in place', async ({
  page,
}) => {
  await open(page);
  const pt = await M(page, (h) => h.chordAt('Song', 2));
  await page.mouse.click(pt.x, pt.y);
  const sel = await M(page, (h) => h.selection());
  expect(sel?.kind).toBe('moment');
  expect((await M(page, (h) => h.cursor())).shown).toBe(false);
  await page.keyboard.press('ArrowLeft');
  const c = await M(page, (h) => h.cursor());
  expect(c.shown).toBe(true);
  expect(c.at).toMatchObject({ kind: 'block', id: sel!.id });
});

test('Help lists the Music screen keys', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: /menu/i }).first().click();
  await page.getByTestId('menu-help').locator('summary').click();
  const keys = page.getByTestId('editor-shortcuts');
  await expect(keys).toContainText('Enter');
  await expect(keys).toContainText('Up a level');
  await expect(keys).toContainText('Draw melodies');
  await expect(keys).not.toContainText('note point');
  await expect(keys).not.toContainText('at the pointer or the playhead');
});

test.describe('touch', () => {
  test.use({ hasTouch: true });

  test('a tap selects, a drag past 10 px moves, pinch zooms, two fingers pan', async ({ page }) => {
    await installTouch(page);
    await open(page);
    const moments = () =>
      page.evaluate(() =>
        JSON.stringify((window as unknown as Win).__algorhythms.store.getState().piece.moments),
      );
    const pt = await M(page, (h) => h.chordAt('Song', 3));
    const id = (await M(page, (h) => h.blocks('song')))[2]!.ids[0]!;
    await fingerTap(page, pt);
    await page.waitForTimeout(150);
    expect(await M(page, (h) => h.selection())).toMatchObject({ kind: 'moment', id });

    // a 6 px wobble is still a tap: nothing moves
    const before = await moments();
    await touchDrag(page, pt, { x: pt.x + 6, y: pt.y });
    await page.waitForTimeout(150);
    expect(await moments()).toBe(before);
    // past the slop the block moves, one undo entry
    await touchDrag(page, pt, { x: pt.x + 80, y: pt.y }, 10);
    await page.waitForTimeout(200);
    expect(await moments()).not.toBe(before);
    expect(
      await page.evaluate(
        () => (window as unknown as Win).__algorhythms.editor.state.getState().undoLabel,
      ),
    ).toBe('Move chord');

    // pinch: spreading two fingers over the score zooms in, the piece unchanged
    const r = await M(page, (h) => h.rect());
    const cy = r.y + r.h * 0.55;
    const cx = r.x + r.w * 0.55;
    expect((await M(page, (h) => h.cam())).fit).toBe(true);
    const edited = await moments();
    await twoFinger(
      page,
      { x: cx - 40, y: cy },
      { x: cx + 40, y: cy },
      { x: cx - 200, y: cy },
      { x: cx + 200, y: cy },
    );
    await page.waitForTimeout(150);
    const zoomed = await M(page, (h) => h.cam());
    expect(zoomed.fit).toBe(false);
    expect(zoomed.window).toBeLessThan(200);
    expect(await moments()).toBe(edited);

    // two fingers moving together pan: right shows earlier time
    await twoFinger(
      page,
      { x: cx - 60, y: cy },
      { x: cx + 60, y: cy },
      { x: cx + 60, y: cy },
      { x: cx + 180, y: cy },
    );
    await page.waitForTimeout(150);
    const panned = await M(page, (h) => h.cam());
    expect(panned.window).toBeCloseTo(zoomed.window, 1);
    expect(panned.start).toBeLessThan(zoomed.start);
    expect(await moments()).toBe(edited);
  });
});
