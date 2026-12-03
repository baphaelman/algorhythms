/**
 * Phase 2 I2 on the Music screen: a pitch jump in a Draw stroke leaves no note between; the
 * + Channel menu stays on a 1440×900 screen with 8 channels and Space works its buttons and boxes;
 * grid cells paint by dragging (Shift: soft; a loud cell goes off in one click); a kit's layered
 * lines are one row; the rhythm bars panel uses the ruler's bar numbers and says "its own" /
 * "their own"; Ramp keeps 0.05 beats; the Level slider covers a kit's loud lines; one + click adds
 * one chord. Nothing plays (no Play); WebKit is muted through a silent gain all the same.
 * Original material only.
 */

import { expect, test, type Page } from '@playwright/test';

const BEAT = 60 / 84; // the empty song: 84 bpm, 4/4
const BAR = BEAT * 4;

interface Mo {
  id: string;
  type: string;
  at: number;
  until?: number;
  target?: unknown;
  over?: number;
  copy?: unknown;
  songChord?: string;
  notes?: { pitch?: number; len: number; rest?: boolean }[];
  beat?: {
    patterns: Record<string, { name: string; rows: Record<string, number[]> }>;
    bars: (string | null)[];
  };
}
interface PieceLike {
  moments: Mo[];
  voices: { id: string; part?: string; name?: string; gain: number }[];
  drums?: Record<
    string,
    {
      patterns: Record<string, { rows: Record<string, number[]> }>;
      bars: (string | null)[];
      layers?: Record<string, string>;
    }
  >;
}
type Pt = { x: number; y: number };
type Win = {
  __music: {
    newSong(tempo: boolean, kinds: string[]): void;
    hits(kind: string): { x: number; y: number; w: number; h: number; data: unknown }[];
    at(t: number, p: number): Pt;
    xy(t: number, y: number): Pt;
    rows(): { id: string; y: number; h: number }[];
    layout(): { score: { w: number } };
    pulseBar(part: string, bar: number): Pt;
    drumCell(part: string, line: string | number, bar: number, step: number): Pt;
  };
  __algorhythms: {
    store: { getState(): { piece: PieceLike; transport: { status: string } } };
    editor: { state: { getState(): { undoLabel: string } } };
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
    (window as unknown as { __muted?: boolean }).__muted = true;
  });
});

const settle = (page: Page): Promise<void> => page.waitForTimeout(250);
const piece = (page: Page): Promise<PieceLike> =>
  page.evaluate(() => (window as unknown as Win).__algorhythms.store.getState().piece);
const status = (page: Page): Promise<string> =>
  page.evaluate(() => (window as unknown as Win).__algorhythms.store.getState().transport.status);
const undoLabel = (page: Page): Promise<string> =>
  page.evaluate(() => (window as unknown as Win).__algorhythms.editor.state.getState().undoLabel);
const at = (page: Page, t: number, p: number): Promise<Pt> =>
  page.evaluate(([tt, pp]) => (window as unknown as Win).__music.at(tt!, pp!), [t, p]);
const drumCell = (page: Page, line: string | number, bar: number, s: number): Promise<Pt> =>
  page.evaluate(
    ([l, b, st]) =>
      (window as unknown as Win).__music.drumCell('Drums', l!, b as number, st as number),
    [line, bar, s] as const,
  );

async function newSong(page: Page, kinds: string[]): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./?example=night-sleeper');
  await page.waitForFunction(() => (window as unknown as Win).__music?.layout().score.w > 0);
  expect(await page.evaluate(() => (window as unknown as { __muted?: boolean }).__muted)).toBe(
    true,
  );
  await page.evaluate((k) => (window as unknown as Win).__music.newSong(true, k), kinds);
  await page.waitForFunction(
    (n) => document.querySelectorAll('.m-cname').length >= n,
    new Set(kinds).size,
  );
  await settle(page);
}
async function plus(page: Page): Promise<void> {
  const h = (await page.evaluate(() => (window as unknown as Win).__music.hits('addChord'))).find(
    (x) => x.data === 'song',
  )!;
  await page.mouse.click(h.x, h.y);
  await settle(page);
}
/** A drag through page points (each leg in `steps` moves), with keys held. */
async function drag(page: Page, pts: Pt[], steps = 8, key?: string): Promise<void> {
  if (key) await page.keyboard.down(key);
  await page.mouse.move(pts[0]!.x, pts[0]!.y);
  await page.mouse.down();
  for (const q of pts.slice(1)) await page.mouse.move(q.x, q.y, { steps });
  await page.mouse.up();
  if (key) await page.keyboard.up(key);
  await settle(page);
}
const inView = async (page: Page, testId: string) => {
  const b = (await page.getByTestId(testId).boundingBox())!;
  expect(b.y).toBeGreaterThanOrEqual(0);
  expect(b.y + b.height).toBeLessThanOrEqual(900);
  expect(b.x + b.width).toBeLessThanOrEqual(1440);
};

test('Draw: a pitch jump inside a stroke leaves no note between (blocker 2)', async ({ page }) => {
  await newSong(page, ['pad', 'lead']);
  await page.locator('[data-part="Lead"].m-cname').click();
  await page.keyboard.press('d');
  await page.keyboard.press('2'); // ½ beat
  await settle(page);
  // Shift: any semitone, so every pitch on the way down is a note the old rule could write
  const pts = [
    await at(page, 0.1 * BEAT, 76),
    await at(page, 1.3 * BEAT, 76),
    await at(page, 1.6 * BEAT, 69),
    await at(page, 1.9 * BEAT, 69),
  ];
  await drag(page, pts, 10, 'Shift');
  expect(await undoLabel(page)).toBe('Draw');
  const tune = (await piece(page)).moments.find((m) => m.type === 'tune' && !m.copy)!;
  const notes = tune.notes!.filter((n) => !n.rest);
  expect(notes.map((n) => n.pitch)).toEqual([76, 69]);
  expect(notes[0]!.len).toBeCloseTo(1.5 * BEAT, 2);
  expect(notes[1]!.len).toBeCloseTo(0.5 * BEAT, 2);
});

test('+ Channel with 8 channels: the menu stays on screen; Space works its buttons and boxes (blocker 3)', async ({
  page,
}) => {
  await newSong(page, ['pad', 'bass', 'bells', 'keys', 'lead', 'pad', 'bass', 'lead']);
  expect(await page.locator('.m-cname').count()).toBe(8);
  await page.getByRole('button', { name: '+ Channel' }).click();
  await expect(page.getByTestId('music-add-menu')).toBeVisible();
  await inView(page, 'music-add-menu');
  await inView(page, 'music-make-drums');
  // Space on a focused menu button works it, and doesn't play
  await page.getByTestId('music-make-drums').focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('make-drums-pick')).toBeVisible();
  await inView(page, 'make-drums-go');
  const box = page.getByTestId('make-drums-Bass');
  await box.focus();
  await page.keyboard.press('Space');
  await expect(box).toBeChecked();
  await page.keyboard.press('Space');
  await expect(box).not.toBeChecked();
  expect(await status(page)).not.toBe('playing');
  // Tab moves through it without shifting the board
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.querySelector('.m-wrap')!.scrollTop)).toBe(0);
  // the picker's Make drums works from the keyboard too
  await box.focus();
  await page.keyboard.press('Space');
  await page.getByTestId('make-drums-go').focus();
  await page.keyboard.press('Space');
  await settle(page);
  expect(await undoLabel(page)).toBe('Make drums');
  expect(await status(page)).not.toBe('playing');
  // Escape closes the menu
  await page.getByRole('button', { name: '+ Channel' }).click();
  await expect(page.getByTestId('music-add-menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('music-add-menu')).toBeHidden();
});

test('the BEAT row: a drag paints, Shift-click is soft, one click turns a loud cell off (blocker 6)', async ({
  page,
}) => {
  await newSong(page, ['drums']);
  const kickId = async () => (await piece(page)).voices.find((v) => v.name === 'Kick')!.id;
  const kick = async () => (await piece(page)).drums!.Drums!.patterns.A!.rows[await kickId()]!;
  const was = await kick();
  expect(was.slice(0, 8)).toEqual([was[0], 0, 0, 0, 0, 0, 0, 0]);
  // a drag from the empty 2nd cell to the 7th: all on, loud; one undo step
  await drag(page, [await drumCell(page, 'Kick', 1, 2), await drumCell(page, 'Kick', 1, 7)]);
  expect(await undoLabel(page)).toBe('Hit');
  expect((await kick()).slice(1, 7)).toEqual([0.8, 0.8, 0.8, 0.8, 0.8, 0.8]);
  // a drag from a sounding cell clears what it crosses
  await drag(page, [await drumCell(page, 'Kick', 1, 3), await drumCell(page, 'Kick', 1, 5)]);
  expect((await kick()).slice(1, 7)).toEqual([0.8, 0, 0, 0, 0.8, 0.8]);
  // one click: a loud cell goes off; Shift-click: soft
  await page.mouse.click(
    ...(Object.values(await drumCell(page, 'Kick', 1, 2)) as [number, number]),
  );
  await settle(page);
  expect((await kick())[1]).toBe(0);
  const c = await drumCell(page, 'Kick', 1, 4);
  await page.keyboard.down('Shift');
  await page.mouse.click(c.x, c.y);
  await page.keyboard.up('Shift');
  await settle(page);
  expect((await kick())[3]).toBe(0.4);
  // a Shift-drag paints soft
  await drag(
    page,
    [await drumCell(page, 'Kick', 1, 6), await drumCell(page, 'Kick', 1, 7)],
    6,
    'Shift',
  );
  expect((await kick()).slice(5, 7)).toEqual([0.4, 0.4]);
});

test('Make drums keeps a channel’s lines that hit together as one row, layers: 4; a click writes all (blocker 6)', async ({
  page,
}) => {
  await newSong(page, ['pad', 'bass']);
  await page.getByRole('button', { name: '+ Channel' }).click();
  await page.getByTestId('music-make-drums').click();
  await page.getByTestId('make-drums-Pad').check();
  await page.getByTestId('make-drums-go').click();
  await settle(page);
  const p = await piece(page);
  const kit = p.voices.filter((v) => v.part === 'Drums');
  expect(kit).toHaveLength(4);
  expect(Object.keys(p.drums!.Drums!.layers ?? {})).toHaveLength(3);
  // one row of cells per bar
  const bar1 = (
    await page.evaluate(() => (window as unknown as Win).__music.hits('drumCell'))
  ).filter((h) => (h.data as { bar: number }).bar === 0);
  expect(bar1).toHaveLength(1);
  // a layer's cell is the row's cell; one click sets all four lines
  const c = await drumCell(page, 3, 1, 5);
  await page.mouse.click(c.x, c.y);
  await settle(page);
  const rows = (await piece(page)).drums!.Drums!.patterns.A!.rows;
  expect(kit.map((v) => rows[v.id]![4])).toEqual([0.8, 0.8, 0.8, 0.8]);
});

test('rhythm bars: ruler bar numbers; "its own" / "their own"; copies named shortly (N5, N7)', async ({
  page,
}) => {
  await newSong(page, ['pad']);
  await plus(page);
  // a rhythm away from the song's start (a click on the Rhythm row at bar 3)
  const r = (await page.evaluate(() => (window as unknown as Win).__music.rows())).find(
    (x) => x.id === 'rhythm',
  )!;
  const q = await page.evaluate(
    ([t, y]) => (window as unknown as Win).__music.xy(t!, y!),
    [2.5 * BAR, r.y + r.h * 0.25],
  );
  await page.mouse.click(q.x, q.y);
  await settle(page);
  const pu0 = (await piece(page)).moments.find((m) => m.type === 'pulse' && m.beat)!;
  const first = Math.floor((pu0.at + 0.002) / BAR) + 1; // the ruler bar it starts in
  expect(first).toBeGreaterThan(1);
  // the pulse's grid bars on the board (ruler bars), once the board has stopped moving
  const pulseBar = async (b: number) => {
    let last = '';
    for (;;) {
      const q = await page.evaluate(
        (n) => (window as unknown as Win).__music.pulseBar('Pad', n),
        b,
      );
      if (JSON.stringify(q) === last) return q;
      last = JSON.stringify(q);
      await page.waitForTimeout(100);
    }
  };
  const pb = await pulseBar(first + 1);
  await page.mouse.click(pb.x, pb.y);
  await settle(page);
  const panel = page.getByTestId('music-panel');
  await expect(panel).toContainText('Shared by');
  await expect(panel).toContainText(`bars ${first}, ${first + 1}`);
  await expect(page.getByTestId('beat-own')).toHaveText('Make this bar its own');
  await page.getByTestId('beat-own').click();
  await settle(page);
  const pu = (await piece(page)).moments.find((m) => m.type === 'pulse' && m.beat)!;
  const names = Object.values(pu.beat!.patterns).map((x) => x.name);
  expect(names).toEqual(['Main', 'Main 2']);
  // a drag across both bars: their own
  await drag(page, [await pulseBar(first), await pulseBar(first + 1)], 4);
  await expect(page.getByTestId('beat-own')).toHaveText('Make these bars their own');
  await expect(panel).toContainText(`${first}–${first + 1}`);
});

test('Ramp keeps 0.05 beats (stored to the ms); one + click adds one chord (N6, N9)', async ({
  page,
}) => {
  await newSong(page, ['pad']);
  // the song's Length typed, Enter, then + once
  await page.getByTestId('song-length-exact').fill('18');
  await page.getByTestId('song-length-exact').press('Enter');
  await plus(page);
  const chords = (await piece(page)).moments.filter((m) => m.type === 'chord');
  expect(new Set(chords.map((m) => m.songChord ?? m.id)).size).toBe(1);
  expect(chords.every((m) => m.at === 0)).toBe(true);
  // a Volume point; Ramp 0.05 beats
  const r = (await page.evaluate(() => (window as unknown as Win).__music.rows())).find(
    (x) => x.id === 'level',
  )!;
  const q = await page.evaluate(
    ([t, y]) => (window as unknown as Win).__music.xy(t!, y!),
    [1.5 * BAR, r.y + r.h * 0.6],
  );
  await page.mouse.click(q.x, q.y);
  await settle(page);
  await page.getByTestId('level-ramp').fill('0.05');
  await page.getByTestId('level-ramp').press('Enter');
  await settle(page);
  const lv = (await piece(page)).moments.find((m) => m.type === 'level')!;
  expect(lv.over).toBe(Math.round(0.05 * BEAT * 1000) / 1000);
  await expect(page.getByTestId('level-ramp')).toHaveValue('0.05');
});

test('the Level slider covers a kit line’s stored gain; showing it changes nothing (N10)', async ({
  page,
}) => {
  await newSong(page, ['drums']);
  // a file with a kick at 3.4, opened like a person would
  const p = await piece(page);
  const kick = p.voices.find((v) => v.part === 'Drums')!;
  kick.gain = 3.4;
  await page.getByTestId('file-input').setInputFiles({
    name: 'loud-kick.algorhythms.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(p)),
  });
  await page.waitForFunction(() =>
    (window as unknown as Win).__algorhythms.store
      .getState()
      .piece.voices.some((v) => v.gain === 3.4),
  );
  await settle(page);
  await page.locator('[data-part="Drums"].m-cname').click();
  await settle(page);
  const mix = page.getByTestId('channel-mix');
  const slider = mix.locator('input[type="range"]').first();
  expect(Number(await slider.getAttribute('max'))).toBeGreaterThanOrEqual(3.4);
  expect(Number(await slider.inputValue())).toBeCloseTo(3.4, 5);
  // focusing and leaving the exact field keeps the stored gain
  const field = mix.locator('.kit-exact input').first();
  await field.focus();
  await field.blur();
  await settle(page);
  expect((await piece(page)).voices.find((v) => v.id === kick.id)!.gain).toBe(3.4);
});
