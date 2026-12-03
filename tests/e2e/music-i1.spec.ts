/**
 * Phase 2 I1 on the Music screen: Import MIDI through the channel panel (one undo), a `.mid`
 * dropped on a channel's strip (K1: its bar 1 at the bar it lands in), Menu → Open file with
 * a two-track file (choose the track and channel), and Plays on from a bar with Split here (S).
 * Nothing plays (no Play); the page's sound goes through a silent gain (WebKit can't be muted).
 */

import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const BEAT = 60 / 84; // the empty song: 84 bpm, 4/4, 8 bars
const BAR = BEAT * 4;
const FIX = 'tests/e2e/fixtures/';
const TUNE = [74, 76, 78, 81, 83, 81, 78];

interface Mo {
  id: string;
  type: string;
  at: number;
  target?: { part?: string };
  notes?: { pitch?: number; len: number; rest?: boolean }[];
  copy?: { of: string; shift: string; from?: number; until?: number };
}
interface PieceLike {
  moments: Mo[];
  voices: { part?: string }[];
}
type Win = {
  __music: {
    newSong(tempo: boolean, kinds: string[]): void;
    layout(): {
      score: { y: number; h: number; w: number };
      strips: { id: string; y: number; h: number }[];
    };
    rect(): { x: number; y: number; w: number; h: number };
    xy(t: number, y: number): { x: number; y: number };
    selection(): { kind: string; id?: string } | null;
  };
  __algorhythms: {
    store: { getState(): { piece: PieceLike } };
    editor: { state: { getState(): { undoLabel: string } } };
  };
  __muted?: boolean;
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
    (window as unknown as { __muted?: boolean }).__muted = true;
  });
});

async function newSong(page: Page, kinds: string[]): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./?example=night-sleeper');
  await page.waitForFunction(() => (window as unknown as Win).__music?.layout().score.w > 0);
  expect(await page.evaluate(() => (window as unknown as Win).__muted)).toBe(true);
  await page.evaluate((k) => (window as unknown as Win).__music.newSong(true, k), kinds);
  await page.waitForFunction(
    (n) => document.querySelectorAll('.m-cname').length >= n,
    kinds.length,
  );
  await settle(page);
}
const settle = (page: Page): Promise<void> => page.waitForTimeout(250);
const piece = (page: Page): Promise<PieceLike> =>
  page.evaluate(() => (window as unknown as Win).__algorhythms.store.getState().piece);
const undoLabel = (page: Page): Promise<string> =>
  page.evaluate(() => (window as unknown as Win).__algorhythms.editor.state.getState().undoLabel);
const channel = (page: Page, part: string) => page.locator(`[data-part="${part}"].m-cname`).click();
const hints = (page: Page) => page.getByTestId('music-hints');
const own = (p: PieceLike, part: string) =>
  p.moments.filter((m) => m.type === 'tune' && !m.copy && m.target?.part === part);
/** A channel's own melody notes: [start in beats, pitch]. */
function notesOn(p: PieceLike, part: string): [number, number][] {
  const out: [number, number][] = [];
  for (const m of own(p, part)) {
    let t = m.at;
    for (const n of m.notes ?? []) {
      if (!n.rest) out.push([Math.round((t / BEAT) * 100) / 100, n.pitch!]);
      t += n.len;
    }
  }
  return out.sort((a, b) => a[0] - b[0]);
}

test('Import MIDI… on a channel: the file’s notes from the playhead, one undo', async ({
  page,
}) => {
  await newSong(page, ['pad', 'lead']);
  await channel(page, 'Lead');
  await page.getByTestId('midi-input').setInputFiles(FIX + 'i1-tune.mid');
  await expect(hints(page)).toContainText('Imported 7 notes on Lead');
  await expect(page.getByTestId('music-live')).toContainText('Imported 7 notes on Lead');
  expect(await undoLabel(page)).toBe('Import MIDI');
  const p = await piece(page);
  expect(notesOn(p, 'Lead')).toEqual(
    [0, 1, 2, 3, 4.5, 6, 7].map((b, i) => [b, TUNE[i]] as [number, number]),
  );
  expect(own(p, 'Pad')).toHaveLength(0);
  // the melody is selected: its panel shows
  expect(await page.evaluate(() => (window as unknown as Win).__music.selection()?.kind)).toBe(
    'moment',
  );
  await expect(page.getByTestId('plays-on')).toBeVisible();
  // one undo takes it all back
  await page.getByTestId('music-board').focus();
  await page.keyboard.press('ControlOrMeta+z');
  await settle(page);
  expect(own(await piece(page), 'Lead')).toHaveLength(0);
});

/** Drops a fixture at a page point, as a person dragging it from the Finder would. */
async function drop(page: Page, file: string, pt: { x: number; y: number }): Promise<void> {
  const bytes = [...readFileSync(FIX + file)];
  await page.evaluate(
    ({ x, y, bytes }) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(bytes)], 'tune.mid', { type: 'audio/midi' }));
      const el = document.elementFromPoint(x, y)!;
      const o = { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true };
      el.dispatchEvent(new DragEvent('dragover', o));
      el.dispatchEvent(new DragEvent('drop', o));
    },
    { ...pt, bytes },
  );
}

test('a .mid dropped on the board imports where it lands: the channel there, from that bar', async ({
  page,
}) => {
  await newSong(page, ['pad', 'lead']);
  await channel(page, 'Lead');
  // on the score (no line under it): the focused channel, from the start of the drop point's bar
  const L = await page.evaluate(() => (window as unknown as Win).__music.layout());
  const pt = await page.evaluate(
    ([t, y]) => (window as unknown as Win).__music.xy(t!, y!),
    [2 * BAR + 1.3 * BEAT, L.score.y + L.score.h / 2],
  );
  await drop(page, 'i1-tune.mid', pt);
  await expect(hints(page)).toContainText('Imported 7 notes on Lead from bar 3:1');
  expect(notesOn(await piece(page), 'Lead').map((n) => n[0])).toEqual([8, 9, 10, 11, 12.5, 14, 15]);
  // no new piece opened: the song's channels are still there
  expect((await piece(page)).voices.some((v) => v.part === 'Pad')).toBe(true);
  // on a channel's name in the gutter: that channel, from the playhead (0)
  const name = await page.locator('[data-part="Pad"].m-cname').boundingBox();
  await drop(page, 'i1-tune.mid', { x: name!.x + 10, y: name!.y + name!.height / 2 });
  await expect(hints(page)).toContainText('Imported 7 notes on Pad');
  expect(
    notesOn(await piece(page), 'Pad')
      .map((n) => n[0])
      .slice(0, 2),
  ).toEqual([0, 1]);
});

test('Menu → Open file with two tracks asks which track and which channel', async ({ page }) => {
  await newSong(page, ['lead', 'bass']);
  await page.getByTestId('file-input').setInputFiles(FIX + 'i1-two-tracks.mid');
  const dlg = page.getByTestId('midi-import');
  await expect(dlg).toBeVisible();
  const tracks = page.getByTestId('midi-tracks');
  await expect(tracks).toContainText('Lead');
  await expect(tracks).toContainText('7 notes');
  await expect(tracks).toContainText('Bass');
  await expect(tracks).toContainText('2 notes');
  await tracks.getByRole('radio').nth(1).check();
  await page.getByTestId('midi-onto').selectOption('Bass');
  await page.getByTestId('midi-go').click();
  await expect(dlg).toBeHidden();
  await expect(hints(page)).toContainText('Imported 2 notes on Bass');
  const p = await piece(page);
  expect(notesOn(p, 'Bass')).toEqual([
    [0, 38],
    [4, 45],
  ]);
  expect(own(p, 'Lead')).toHaveLength(0);
  // Cancel imports nothing
  await page.getByTestId('file-input').setInputFiles(FIX + 'i1-two-tracks.mid');
  await page.getByTestId('midi-cancel').click();
  await expect(dlg).toBeHidden();
  expect(notesOn(await piece(page), 'Bass')).toHaveLength(2);
});

test('Plays on from a bar; Split here (S) keeps the copy on the half it plays', async ({
  page,
}) => {
  await newSong(page, ['lead', 'keys']);
  await channel(page, 'Lead');
  await page.getByTestId('midi-input').setInputFiles(FIX + 'i1-tune.mid');
  await expect(hints(page)).toContainText('Imported 7 notes');
  const id = own(await piece(page), 'Lead')[0]!.id;
  // Plays on Keys, the same notes, from bar 2
  const row = page.locator('.m-pl[data-part="Keys"]');
  await row.getByRole('button', { name: 'Same' }).click();
  await settle(page);
  const from = page.getByTestId('plays-from-Keys');
  await expect(from).toHaveValue('1');
  await from.fill('2');
  await from.press('Enter');
  await settle(page);
  expect(await undoLabel(page)).toBe('Plays on range');
  const copy = () => piece(page).then((p) => p.moments.filter((m) => m.copy?.of !== undefined));
  let cs = await copy();
  expect(cs).toHaveLength(1);
  expect(cs[0]!.copy!.from).toBeCloseTo(BAR, 3);
  expect(cs[0]!.at).toBeCloseTo(4.5 * BEAT, 3);
  expect(cs[0]!.notes!.filter((n) => !n.rest).map((n) => n.pitch)).toEqual([83, 81, 78]);
  // the playhead to bar 2 (a click on the ruler), then S on the selected melody
  const r = await page.evaluate(() => (window as unknown as Win).__music.rect());
  const x = (await page.evaluate((t) => (window as unknown as Win).__music.xy(t, 26), BAR)).x;
  await page.mouse.click(x + 0.5, r.y + 26);
  await settle(page);
  expect(await page.evaluate(() => (window as unknown as Win).__music.selection()?.id)).toBe(id);
  await page.keyboard.press('s');
  await settle(page);
  expect(await undoLabel(page)).toBe('Split melody');
  await expect(hints(page)).toContainText('Split Lead melody at bar 2');
  const p = await piece(page);
  const tunes = own(p, 'Lead');
  expect(tunes).toHaveLength(2);
  cs = await copy();
  // the copy plays only bar 2 on: it moved onto the second half
  expect(cs).toHaveLength(1);
  expect(cs[0]!.copy!.of).toBe(tunes.find((m) => m.id !== id)!.id);
  expect(notesOn(p, 'Lead')).toEqual(
    [0, 1, 2, 3, 4.5, 6, 7].map((b, i) => [b, TUNE[i]] as [number, number]),
  );
  // Whole clears the range
  await page.getByTestId('plays-whole-Keys').click();
  await settle(page);
  expect((await copy())[0]!.copy!.from).toBeUndefined();
});
