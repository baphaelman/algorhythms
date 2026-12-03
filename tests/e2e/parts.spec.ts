/**
 * R9-6 parts UI (PLAN.md §11.3 revision 9): build parts in the Channels drawer, rename one (the
 * moments targeting it follow, one undo entry), set a whole-part sound, and delete a targeted part.
 * (Phase 2: the inspector's Part chooser and the lane's tooltips went with the old editor; on the
 * Music screen a moment's channel is its strip.)
 */

import { expect, test, type Page } from '@playwright/test';
import './app-hook';

interface V {
  id: string;
  timbre: string;
  part?: string;
}
interface Hook {
  editor: { select(ids: string[]): void; undo(): boolean };
  store: { getState(): { piece: { voices: V[]; moments: { id: string; target?: unknown }[] } } };
}

const voices = (page: Page): Promise<V[]> =>
  page.evaluate(() => (window.__algorhythms as unknown as Hook).store.getState().piece.voices);
const targetOf = (page: Page, id: string): Promise<unknown> =>
  page.evaluate(
    (i) =>
      (window.__algorhythms as unknown as Hook).store
        .getState()
        .piece.moments.find((m) => m.id === i)?.target ?? null,
    id,
  );
/** Points moment `id` at `part` (null: every line), outside the history. */
const target = (page: Page, id: string, part: string | null) =>
  page.evaluate(
    ([i, p]) => {
      const h = window.__algorhythms!;
      const piece = structuredClone(h.store.getState().piece) as unknown as {
        moments: { id: string; target?: unknown }[];
      };
      const m = piece.moments.find((x) => x.id === i)!;
      if (p === null) delete m.target;
      else m.target = { part: p };
      h.actions.setPiece(piece);
    },
    [id, part] as const,
  );
const undo = async (page: Page): Promise<void> => {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('ControlOrMeta+z');
};

/** "Drift", a degrees chord in Tidewater Hymn. */
const CHORD = 'Zd0uQh';

test('parts: build, rename, whole-part timbre, delete', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('./?example=tidewater-hymn');
  await expect(page.getByTestId('time')).toHaveText(/\d\d:\d\d\.\d/);

  // No parts: no Part column; one group of all lines with no name field.
  await page.getByTestId('voices-toggle').click();
  const drawer = page.getByTestId('voices-drawer');
  await expect(drawer.getByTestId('part-group')).toHaveCount(1);
  await expect(drawer.getByTestId('part-group')).toHaveAttribute('data-part', '');
  await expect(drawer.getByTestId('part-name')).toHaveCount(0);
  await expect(drawer.getByRole('columnheader', { name: 'Channel' })).toHaveCount(0);

  // New part puts every line in Channel 1; the last two move to a new part, Channel 2.
  const vs = await voices(page);
  const [a, b] = [vs.at(-2)!.id, vs.at(-1)!.id];
  await drawer.getByTestId('new-part').click();
  await expect(drawer.getByTestId('part-group')).toHaveCount(1);
  await drawer.getByTestId(`part-${a}`).selectOption({ label: 'New channel…' });
  await drawer.getByTestId(`part-${b}`).selectOption('Channel 2');
  const groups = drawer.getByTestId('part-group');
  await expect(groups).toHaveCount(2);
  const p2 = drawer.locator('[data-testid="part-group"][data-part="Channel 2"]');
  await expect(p2.locator('tr[data-voice]')).toHaveCount(2);
  expect((await voices(page)).filter((v) => v.part === 'Channel 2').map((v) => v.id)).toEqual([
    a,
    b,
  ]);

  // A moment targets Channel 2.
  await target(page, CHORD, 'Channel 2');
  expect(await targetOf(page, CHORD)).toEqual({ part: 'Channel 2' });

  // Rename: the target follows, and one undo restores both.
  const name = p2.getByTestId('part-name');
  await name.fill('Bass');
  await name.press('Enter');
  await expect(drawer.locator('[data-part="Bass"]').first()).toBeVisible();
  expect(await targetOf(page, CHORD)).toEqual({ part: 'Bass' });
  await undo(page);
  expect(await targetOf(page, CHORD)).toEqual({ part: 'Channel 2' });
  expect((await voices(page)).filter((v) => v.part === 'Channel 2')).toHaveLength(2);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  expect(await targetOf(page, CHORD)).toEqual({ part: 'Bass' });

  // Whole-part sound: only Bass changes.
  const bass = drawer.locator('[data-testid="part-group"][data-part="Bass"]');
  const p1 = drawer.locator('[data-testid="part-group"][data-part="Channel 1"]');
  const p1Sound = await p1.getByTestId('part-timbre').inputValue();
  const before = await voices(page);
  const other = before.at(-1)!.timbre === 'organ' ? 'reed' : 'organ';
  await bass.getByTestId('part-timbre').selectOption(other);
  const after = await voices(page);
  expect(after.filter((v) => v.part === 'Bass').every((v) => v.timbre === other)).toBe(true);
  expect(after.filter((v) => v.part !== 'Bass')).toEqual(before.filter((v) => v.part !== 'Bass'));
  await expect(p1.getByTestId('part-timbre')).toHaveValue(p1Sound);
  await undo(page);
  expect(await voices(page)).toEqual(before);

  // Deleting a targeted part asks inline, then retargets its moments by pick.
  await bass.getByTestId('part-delete').click();
  await expect(drawer.getByRole('alert')).toContainText('1 moment targets Bass');
  await drawer.getByTestId('part-delete-confirm').click();
  expect(await targetOf(page, CHORD)).toEqual({ voices: [a, b] });
  await expect(groups).toHaveCount(2); // Channel 1 and Unassigned
});
