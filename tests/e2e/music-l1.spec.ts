/**
 * Phase 2 L1 on the Music screen: a drawn melody's fades (stored, shown in beats, typed, one undo;
 * Rings up to on a struck channel), a channel's Enters at / Leaves at (its Volume points, silent
 * before, moved by the bar, removed when cleared, one undo each), the Song title and a typed
 * tempo, and the small bugs (Empty's window readout, the Chords from note, the Volume row's top).
 * Nothing plays (no Play); WebKit is muted through a silent gain all the same. Original material.
 */

import { expect, test, type Page } from '@playwright/test';

const BEAT = 60 / 84; // the empty song: 84 bpm, 4/4
const BAR = BEAT * 4;

interface Mo {
  id: string;
  type: string;
  at: number;
  over?: number;
  gain?: number;
  edge?: string;
  fromOf?: string;
  copy?: unknown;
  target?: { part?: string };
  restOut?: number;
  restIn?: number;
  ring?: number;
}
interface PieceLike {
  moments: Mo[];
  voices: { part?: string }[];
  meta: { title: string };
  view: { gridBpm?: number };
  mix: { delay: { time: number } };
}
type Pt = { x: number; y: number };
type Win = {
  __music: {
    newSong(tempo: boolean, kinds: string[]): void;
    hits(
      kind: string,
    ): { x: number; y: number; w: number; h: number; data: unknown; tip?: string }[];
    xy(t: number, y: number): Pt;
    at(t: number, p: number): Pt;
    rows(): { id: string; y: number; h: number }[];
    layout(): { score: { w: number } };
  };
  __algorhythms: {
    store: {
      getState(): {
        piece: PieceLike;
        compiled: { voices: { level: { t: number; gain: number; over: number }[] }[] };
      };
    };
    editor: { state: { getState(): { undoLabel: string } }; undo(): void };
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
const piece = (page: Page): Promise<PieceLike> =>
  page.evaluate(() => (window as unknown as Win).__algorhythms.store.getState().piece);
const undoLabel = (page: Page): Promise<string> =>
  page.evaluate(() => (window as unknown as Win).__algorhythms.editor.state.getState().undoLabel);
const undo = async (page: Page): Promise<void> => {
  await page.evaluate(() => (window as unknown as Win).__algorhythms.editor.undo());
  await settle(page);
};
const channel = (page: Page, part: string) => page.locator(`[data-part="${part}"].m-cname`).click();
const type = async (page: Page, id: string, v: string): Promise<void> => {
  await page.getByTestId(id).fill(v);
  await page.getByTestId(id).press('Enter');
  await settle(page);
};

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
async function plusSong(page: Page): Promise<void> {
  const h = (await page.evaluate(() => (window as unknown as Win).__music.hits('addChord'))).find(
    (x) => x.data === 'song',
  )!;
  await page.mouse.click(h.x, h.y);
  await settle(page);
}
async function drawOn(page: Page, part: string): Promise<void> {
  await page.keyboard.press('d');
  await page.getByTestId('music-draw-part').selectOption(part);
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
}
const tuneOf = async (page: Page, part: string): Promise<Mo> =>
  (await piece(page)).moments.find((m) => m.type === 'tune' && !m.copy && m.target?.part === part)!;
/** The level of `part`'s first line at t (1 before its first change). */
const levelAt = (page: Page, part: string, t: number): Promise<number> =>
  page.evaluate(
    ({ part, t }) => {
      const s = (window as unknown as Win).__algorhythms.store.getState();
      const i = s.piece.voices.findIndex((v) => v.part === part);
      let v = 1;
      for (const c of s.compiled.voices[i]!.level) {
        if (c.t > t) break;
        const from = v;
        v = c.over > 0 && t < c.t + c.over ? from + ((c.gain - from) * (t - c.t)) / c.over : c.gain;
      }
      return v;
    },
    { part, t },
  );

test('a drawn melody stores its fades; the panel shows them in beats and types one, one undo', async ({
  page,
}) => {
  await newSong(page, ['pad', 'lead', 'bells']);
  await plusSong(page);
  await drawOn(page, 'Lead');
  const m = await tuneOf(page, 'Lead');
  expect([m.restOut, m.restIn, m.ring]).toEqual([0.2, 0.06, 3]);
  const fades = page.getByTestId('tune-fades');
  await expect(fades).toBeVisible();
  await expect(page.getByTestId('tune-fade-out')).toHaveValue('0.28'); // 0.2 s at 84 bpm
  await expect(page.getByTestId('tune-fade-in')).toHaveValue('0.08'); // 60 ms
  await expect(fades.getByText('beats').first()).toBeVisible();
  // the flute isn't struck: no ring field
  await expect(page.getByTestId('tune-ring')).toHaveCount(0);
  await type(page, 'tune-fade-out', '0.5');
  expect(await undoLabel(page)).toBe('Fade out');
  expect((await tuneOf(page, 'Lead')).restOut).toBeCloseTo(0.5 * BEAT, 3);
  await undo(page);
  expect((await tuneOf(page, 'Lead')).restOut).toBe(0.2);
  // a bell melody rings, and says so
  await drawOn(page, 'Bells');
  await expect(page.getByTestId('tune-ring')).toBeVisible();
  await expect(page.getByTestId('tune-fades')).toContainText('ring out');
  expect((await tuneOf(page, 'Bells')).ring).toBe(3);
});

test('Enters at bar 3 and Leaves at bar 6 write the Volume points; the bar moves them', async ({
  page,
}) => {
  await newSong(page, ['pad']);
  await plusSong(page);
  await channel(page, 'Pad');
  await expect(page.getByTestId('channel-edges')).toContainText('Plays from the start');
  await type(page, 'channel-enter', '3');
  expect(await undoLabel(page)).toBe('Enters');
  const edge = async (k: string) =>
    (await piece(page)).moments.find((m) => m.type === 'level' && m.edge === k && !m.fromOf);
  expect((await edge('enter'))!.at).toBeCloseTo(2 * BAR, 2);
  expect(await levelAt(page, 'Pad', 1)).toBe(0);
  expect(await levelAt(page, 'Pad', 2 * BAR + BEAT + 0.05)).toBe(1);
  // it shows on the Volume row, marked
  const tips = (await page.evaluate(() => (window as unknown as Win).__music.hits('levelPt'))).map(
    (h) => h.tip ?? '',
  );
  expect(tips.some((t) => t.startsWith('Enters'))).toBe(true);
  // a 2-beat fade, then bar 4: one undo each
  await type(page, 'channel-enter-fade', '2');
  expect((await edge('enter'))!.over).toBeCloseTo(2 * BEAT, 2);
  await type(page, 'channel-enter', '4');
  expect((await edge('enter'))!.at).toBeCloseTo(3 * BAR, 2);
  expect((await edge('enter'))!.over).toBeCloseTo(2 * BEAT, 2);
  await undo(page);
  expect((await edge('enter'))!.at).toBeCloseTo(2 * BAR, 2);
  // Leaves at bar 6: silent from there
  await type(page, 'channel-leave', '6');
  expect(await undoLabel(page)).toBe('Leaves');
  const lv = (await edge('leave'))!;
  expect(lv.at + lv.over!).toBeCloseTo(5 * BAR, 2);
  expect(await levelAt(page, 'Pad', 5 * BAR + 0.05)).toBe(0);
  expect(await levelAt(page, 'Pad', 4 * BAR)).toBe(1);
  // cleared: gone
  await type(page, 'channel-leave', '');
  expect(await edge('leave')).toBeUndefined();
  await type(page, 'channel-enter', '');
  expect((await piece(page)).moments.filter((m) => m.type === 'level')).toHaveLength(0);
});

test('the Song title and a typed tempo, one undo each', async ({ page }) => {
  await newSong(page, ['pad']);
  await page.getByTestId('music-board').focus();
  await page.keyboard.press('Escape');
  await type(page, 'song-title', 'Lantern Tide');
  expect((await piece(page)).meta.title).toBe('Lantern Tide');
  expect(await undoLabel(page)).toBe('Title');
  // a new song's echo is an eighth (T1); it stays an eighth at the new tempo, in the same undo
  expect((await piece(page)).mix.delay.time).toBeCloseTo(30 / 84, 6);
  await type(page, 'song-tempo-exact', '72');
  expect((await piece(page)).view.gridBpm).toBe(72);
  expect((await piece(page)).mix.delay.time).toBeCloseTo(30 / 72, 6);
  expect(await undoLabel(page)).toBe('Tempo');
  await undo(page);
  expect((await piece(page)).view.gridBpm).toBe(84);
  expect((await piece(page)).mix.delay.time).toBeCloseTo(30 / 84, 6);
  expect((await piece(page)).meta.title).toBe('Lantern Tide');
});

test('small bugs: Empty’s window readout, the Chords from note, the Volume row’s top', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./?example=night-sleeper');
  await page.waitForFunction(() => (window as unknown as Win).__music?.layout().score.w > 0);
  await page.getByTestId('menu-button').click();
  await page.getByTestId('new-piece').click();
  await settle(page);
  await expect(page.getByTestId('music-window')).not.toHaveText(/^0 s$/i);
  await expect(page.getByTestId('music-window')).toHaveText('1 s');

  await newSong(page, ['pad']);
  await plusSong(page);
  await channel(page, 'Pad');
  const from = page.getByTestId('channel-chords-from');
  await expect(from).toContainText('plays the Song strip');
  await from.getByRole('button', { name: 'None' }).click();
  await settle(page);
  await expect(from).toContainText('melodies only');
  await from.getByRole('button', { name: 'Song strip' }).click();
  await settle(page);

  const row = (await page.evaluate(() => (window as unknown as Win).__music.rows())).find(
    (r) => r.id === 'level',
  )!;
  const top = await page.evaluate(([t, y]) => (window as unknown as Win).__music.xy(t, y), [
    BAR * 1.5,
    row.y + 1,
  ] as const);
  await page.mouse.click(top.x, top.y);
  await settle(page);
  const lv = (await piece(page)).moments.find((m) => m.type === 'level')!;
  expect(lv.gain).toBe(1);
});
