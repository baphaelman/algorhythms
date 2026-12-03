/**
 * Phase 2 L2 on the Music screen, G1's span and structure blockers: Song ⌘D writes over the bars
 * after a span and Shift-⌘D inserts; ⌘V keeps a rhythm that started earlier; spans never copy
 * section names; the section panel renames, moves and removes; + Key change lands on the playhead's
 * bar in the key there, moves by its At field and by dragging its ▼ once picked; a ruler drag from
 * a ▼ selects a span. Nothing plays (no Play); WebKit is muted through a silent gain all the same.
 */

import { expect, test, type Page } from '@playwright/test';

const BEAT = 60 / 84; // the empty song: 84 bpm, 4/4
const BAR = BEAT * 4;
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

interface Mo {
  id: string;
  type: string;
  at: number;
  until?: number;
  label?: string;
  section?: boolean;
  drums?: unknown;
  target?: { part?: string };
  key?: { tonic: string; scale: string };
}
type Pt = { x: number; y: number };
type Win = {
  __music: {
    newSong(tempo: boolean, kinds: string[]): void;
    hits(kind: string): { x: number; y: number; w: number; h: number; data: unknown }[];
    xy(t: number, y: number): Pt;
    rect(): { x: number; y: number; w: number; h: number };
    rows(): { id: string; y: number; h: number }[];
    layout(): { score: { w: number } };
    selection(): { kind: string; id?: string; a?: number; b?: number; at?: number } | null;
  };
  __algorhythms: {
    store: { getState(): { piece: { moments: Mo[]; key: { tonic: string } } } };
    editor: { state: { getState(): { undoLabel: string } }; undo(): boolean };
    actions: { seek(t: number): void };
  };
};

// WebKit can't be muted locally: the page's sound goes through a silent gain (auditions too).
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
const moments = (page: Page): Promise<Mo[]> =>
  page.evaluate(() => (window as unknown as Win).__algorhythms.store.getState().piece.moments);
const undoLabel = (page: Page): Promise<string> =>
  page.evaluate(() => (window as unknown as Win).__algorhythms.editor.state.getState().undoLabel);
const bar = (t: number) => +(t / BAR + 1).toFixed(3);
/** Song chord bars (1-based), one per time. */
const chordBars = async (page: Page) =>
  [...new Set((await moments(page)).filter((m) => m.type === 'chord').map((m) => bar(m.at)))].sort(
    (a, b) => a - b,
  );
const keyBars = async (page: Page) =>
  (await moments(page)).filter((m) => m.type === 'key').map((m) => bar(m.at));
const named = async (page: Page) =>
  (await moments(page))
    .filter((m) => m.label)
    .map((m) => [bar(m.at), m.label])
    .sort((a, b) => (a[0] as number) - (b[0] as number));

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
async function plus(page: Page, n = 1): Promise<void> {
  for (let i = 0; i < n; i++) {
    const h = (await M(page, (m) => m.hits('addChord'))).find((x) => x.data === 'song')!;
    await page.mouse.click(h.x, h.y);
    await settle(page);
  }
}
const at = (page: Page, t: number, y: number): Promise<Pt> =>
  page.evaluate(([t, y]) => (window as unknown as Win).__music.xy(t!, y!), [t, y]);
/** Drag the ruler from time a to time b (a span). */
async function span(page: Page, a: number, b: number): Promise<void> {
  const r = await M(page, (m) => m.rect());
  const xa = (await at(page, a, 26)).x;
  const xb = (await at(page, b, 26)).x;
  await page.mouse.move(xa + 1, r.y + 26);
  await page.mouse.down();
  await page.mouse.move(xb, r.y + 26, { steps: 8 });
  await page.mouse.up();
  await settle(page);
}
/** Name a section by double-clicking the Sections band at time t. */
async function nameAt(page: Page, t: number, name: string): Promise<void> {
  const r = await M(page, (m) => m.rect());
  const x = (await at(page, t, 40)).x;
  await page.mouse.dblclick(x + 2, r.y + 40);
  const inp = page.locator('input.tl-secname');
  await inp.fill(name);
  await inp.press('Enter');
  await settle(page);
}
async function toSong(page: Page): Promise<void> {
  for (let i = 0; i < 3; i++) await page.keyboard.press('Escape');
  await settle(page);
}

test('Song ⌘D writes over the bars after a span; Shift-⌘D inserts and moves sections and keys on', async ({
  page,
}) => {
  await newSong(page, ['pad']);
  await plus(page, 4);
  expect(await chordBars(page)).toEqual([1, 2, 3, 4]);
  await nameAt(page, 3 * BAR, 'Out');
  await page.evaluate((t) => (window as unknown as Win).__algorhythms.actions.seek(t), 2.6 * BAR);
  await toSong(page);
  await page.getByTestId('song-add-key').click();
  await settle(page);
  expect(await keyBars(page)).toEqual([3]);
  // the chord at each time (a Song chord may be several moments, one per channel)
  const labels = async () => {
    const by = new Map<number, string>();
    for (const m of (await moments(page)).filter((x) => x.type === 'chord'))
      by.set(bar(m.at), JSON.stringify((m as unknown as { notes: unknown }).notes));
    return [...by.entries()].sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  };
  const l = await labels();

  await span(page, 0, 2 * BAR);
  await page.keyboard.press(`${MOD}+d`);
  await settle(page);
  expect(await undoLabel(page)).toBe('Repeat');
  expect(await chordBars(page)).toEqual([1, 2, 3, 4]);
  expect(await labels()).toEqual([l[0], l[1], l[0], l[1]]);
  expect(await keyBars(page)).toEqual([3]);
  expect(await named(page)).toEqual([[4, 'Out']]);
  await expect(page.getByTestId('music-hints')).toContainText('repeat over the next bars');

  await page.evaluate(() => (window as unknown as Win).__algorhythms.editor.undo());
  await settle(page);
  await span(page, 0, 2 * BAR);
  await page.keyboard.press(`Shift+${MOD}+d`);
  await settle(page);
  expect(await undoLabel(page)).toBe('Insert repeat');
  expect(await chordBars(page)).toEqual([1, 2, 3, 4, 5, 6]);
  expect(await keyBars(page)).toEqual([5]);
  expect(await named(page)).toEqual([[6, 'Out']]);
});

test('⌘V writes over a span: a rhythm that started earlier keeps running, a section stays', async ({
  page,
}) => {
  await newSong(page, ['pad', 'keys']);
  await plus(page, 4);
  await nameAt(page, 2 * BAR, 'B');
  await page.locator('[data-part="Keys"].m-cname').click();
  // a Keys rhythm over bars 3–4 (a click on the empty Rhythm row)
  const row = (await M(page, (m) => m.rows())).find((r) => r.id === 'rhythm')!;
  const q = await at(page, 2.3 * BAR, row.y + row.h / 2);
  await page.mouse.click(q.x, q.y);
  await settle(page);
  expect(await undoLabel(page)).toBe('Add rhythm');
  const rhythms = async () =>
    (await moments(page))
      .filter((m) => m.type === 'pulse' && m.drums === undefined)
      .map((m) => [bar(m.at), bar(m.until!)]);
  expect(await rhythms()).toEqual([[3, 5]]);
  await toSong(page);
  // bar 1 of the song (a chord, no Keys rhythm) over bar 3
  await span(page, 0, BAR);
  await page.keyboard.press(`${MOD}+c`);
  await span(page, 2 * BAR, 3 * BAR);
  await page.keyboard.press(`${MOD}+v`);
  await settle(page);
  expect(await undoLabel(page)).toBe('Paste');
  expect(await rhythms()).toEqual([[3, 5]]);
  expect(await named(page)).toEqual([[3, 'B']]);
  expect(await chordBars(page)).toEqual([1, 2, 3, 4]);
});

test('spans never copy section names; the section panel renames, moves and removes', async ({
  page,
}) => {
  await newSong(page, ['pad']);
  await plus(page, 4);
  await nameAt(page, 0, 'A');
  // naming opens its panel
  await expect(page.getByTestId('section-panel')).toBeVisible();
  // the name is a marker, not the chord's label
  expect((await moments(page)).find((m) => m.label === 'A')).toMatchObject({
    type: 'shift',
    section: true,
  });
  await toSong(page);
  await span(page, 0, BAR);
  await page.keyboard.press(`${MOD}+d`);
  await settle(page);
  await page.keyboard.press(`${MOD}+c`);
  await span(page, 2 * BAR, 3 * BAR);
  await page.keyboard.press(`${MOD}+v`);
  await settle(page);
  expect(await named(page)).toEqual([[1, 'A']]);

  // a click on the section: its panel
  await toSong(page);
  const h = (await M(page, (m) => m.hits('section')))[0]!;
  await page.mouse.click(h.x, h.y);
  await settle(page);
  expect(await M(page, (m) => m.selection())).toMatchObject({ kind: 'section', at: 0 });
  await expect(page.getByTestId('section-panel')).toBeVisible();
  await page.getByTestId('section-panel-name').fill('Verse');
  await page.getByTestId('section-panel-name').press('Enter');
  await settle(page);
  expect(await named(page)).toEqual([[1, 'Verse']]);
  await page.getByTestId('section-at').fill('2:3');
  await page.getByTestId('section-at').press('Enter');
  await settle(page);
  expect(await undoLabel(page)).toBe('Move section');
  expect(await named(page)).toEqual([[bar(BAR + 2 * BEAT), 'Verse']]);
  expect(await M(page, (m) => m.selection())).toMatchObject({ kind: 'section' });
  await page.getByRole('button', { name: 'Remove section' }).click();
  await settle(page);
  expect(await named(page)).toEqual([]);
  expect(await M(page, (m) => m.selection())).toBeNull();
});

test('a key change: at the playhead’s bar in the key there; At; drag its ▼; a ruler drag from ▼ is a span', async ({
  page,
}) => {
  await newSong(page, ['pad']);
  await plus(page, 4);
  await page.evaluate((t) => (window as unknown as Win).__algorhythms.actions.seek(t), 2.6 * BAR);
  await toSong(page);
  await expect(page.getByTestId('song-add-key')).toContainText('bar 3:1');
  await page.getByTestId('song-add-key').click();
  await settle(page);
  const key = async () => (await moments(page)).find((m) => m.type === 'key')!;
  const k0 = await key();
  expect(k0.at).toBeCloseTo(2 * BAR, 3);
  const home = await page.evaluate(
    () => (window as unknown as Win).__algorhythms.store.getState().piece.key.tonic,
  );
  expect(k0.key!.tonic).toBe(home);
  expect(await M(page, (m) => m.selection())).toMatchObject({ kind: 'moment', id: k0.id });

  // At: bar 4
  await page.getByTestId('key-at').fill('4');
  await page.getByTestId('key-at').press('Enter');
  await settle(page);
  expect(await undoLabel(page)).toBe('Move key change');
  expect((await key()).at).toBeCloseTo(3 * BAR, 3);

  // picked: its ▼ drags, snapping to bars
  const r = await M(page, (m) => m.rect());
  let mark = (await M(page, (m) => m.hits('key')))[0]!;
  const to = await at(page, 5.3 * BAR, 26);
  await page.mouse.move(mark.x, mark.y);
  await page.mouse.down();
  await page.mouse.move(to.x, mark.y, { steps: 8 });
  await page.mouse.up();
  await settle(page);
  expect(await undoLabel(page)).toBe('Move key change');
  expect((await key()).at).toBeCloseTo(5 * BAR, 3);

  // not picked: a drag from the ▼ selects a span; the key change stays
  await toSong(page);
  mark = (await M(page, (m) => m.hits('key')))[0]!;
  const end = await at(page, 7 * BAR, 26);
  await page.mouse.move(mark.x, mark.y);
  await page.mouse.down();
  await page.mouse.move(end.x, r.y + 26, { steps: 8 });
  await page.mouse.up();
  await settle(page);
  const s = await M(page, (m) => m.selection());
  expect(s).toMatchObject({ kind: 'span' });
  expect(s!.a).toBeCloseTo(5 * BAR, 2);
  expect(s!.b).toBeCloseTo(7 * BAR, 2);
  expect((await key()).at).toBeCloseTo(5 * BAR, 3);

  // a click on it without a drag picks it
  await page.mouse.click(mark.x, mark.y);
  await settle(page);
  expect(await M(page, (m) => m.selection())).toMatchObject({ kind: 'moment', id: k0.id });
  await expect(page.getByTestId('music-hints')).toContainText('drag its ▼');
});
