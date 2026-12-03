/**
 * The Music screen, part 2 (phase 2 wave 2 D, prototype v9.3): step entry with + on a strip, Draw
 * and a harmony copy, the drums BEAT row (a variation and a fill bar), a Volume drag as one undo
 * entry, tempo-free placement that snaps to other moments, and a bar-range Repeat.
 * Chromium only (the board is one canvas; the cut-over's suite runs the other engines).
 */

import { expect, test, type Page } from '@playwright/test';

test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium is enough here');

interface Hit {
  x: number;
  y: number;
  w: number;
  h: number;
  data: unknown;
}
interface Mo {
  id: string;
  type: string;
  at: number;
  target?: unknown;
  notes?: { pitch?: number; len: number; rest?: boolean }[];
  copy?: { of: string; shift: string };
  gain?: number;
  over?: number;
  drums?: string;
  pattern?: number[];
  songChord?: string;
}
interface PieceLike {
  moments: Mo[];
  voices: { id: string; part?: string; name?: string }[];
  end: { at?: number };
  view: { gridBpm?: number; meter?: number };
  drums?: Record<
    string,
    { patterns: Record<string, { rows: Record<string, number[]> }>; bars: (string | null)[] }
  >;
}
type Win = {
  __music: {
    newSong(tempo: boolean, kinds: string[]): void;
    hits(kind: string): Hit[];
    blocks(strip: string): { id: string; at: number; a: number; label: string }[];
    at(t: number, p: number): { x: number; y: number };
    xy(t: number, y: number): { x: number; y: number };
    rows(): { id: string; y: number; h: number }[];
    rect(): { x: number; y: number; w: number; h: number };
    layout(): { score: { w: number } };
    selection(): { kind: string; id?: string; a?: number; b?: number } | null;
    beatBar(part: string, bar: number): { x: number; y: number };
    drumCell(
      part: string,
      line: string | number,
      bar: number,
      step: number,
    ): { x: number; y: number };
  };
  __algorhythms: {
    store: {
      getState(): {
        piece: PieceLike;
        compiled: { harmony?: { t: number; pcs: number[] }[] };
      };
    };
    editor: { state: { getState(): { undoLabel: string } }; undo(): boolean };
  };
};

const BAR = (60 / 84) * 4; // the empty song: 84 bpm, 4/4

async function newSong(page: Page, tempo: boolean, kinds: string[]): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./?example=night-sleeper');
  await page.waitForFunction(() => (window as unknown as Win).__music?.layout().score.w > 0);
  await page.evaluate(
    ([t, k]) => (window as unknown as Win).__music.newSong(t as boolean, k as string[]),
    [tempo, kinds] as const,
  );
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
const hits = (page: Page, kind: string): Promise<Hit[]> =>
  page.evaluate((k) => (window as unknown as Win).__music.hits(k), kind);
const blocks = (page: Page, strip = 'song') =>
  page.evaluate((s) => (window as unknown as Win).__music.blocks(s), strip);

async function plus(page: Page, strip = 'song'): Promise<void> {
  const h = (await hits(page, 'addChord')).find((x) => x.data === strip);
  if (!h) throw new Error('No + on ' + strip);
  await page.mouse.click(h.x, h.y);
  await settle(page);
}

test('step entry: + places chords on bars 1, 2 and 3 of an empty song', async ({ page }) => {
  await newSong(page, true, ['pad']);
  const end0 = (await piece(page)).end.at!;
  for (let i = 0; i < 3; i++) await plus(page);
  const bs = await blocks(page);
  expect(bs.map((b) => +(b.at / BAR).toFixed(3))).toEqual([0, 1, 2]);
  // the usual next chord each time (NEXT): I → IV → …
  expect(bs.map((b) => b.label).slice(0, 2)).toEqual(['D', 'G']);
  expect((await piece(page)).end.at).toBeCloseTo(end0, 3);
  expect(await undoLabel(page)).toBe('Add chord');
  // the last chord is selected
  const sel = await page.evaluate(() => (window as unknown as Win).__music.selection());
  expect(sel?.id).toBe(bs[2]!.id);
});

test('Draw a melody on Lead, then a harmony copy on Pad plays chord tones', async ({ page }) => {
  await newSong(page, true, ['pad', 'lead']);
  for (let i = 0; i < 4; i++) await plus(page);
  await page.keyboard.press('d');
  await expect(page.getByTestId('music-draw-part')).toBeVisible();
  await page.getByTestId('music-draw-part').selectOption('Lead');
  // a rising stroke over the first two bars
  const pts = await page.evaluate(
    (bar) =>
      [0.1, 0.5, 0.9, 1.3, 1.7, 1.95].map((f, i) =>
        (window as unknown as Win).__music.at(f * bar, 66 + i * 2),
      ),
    BAR,
  );
  await page.mouse.move(pts[0]!.x, pts[0]!.y);
  await page.mouse.down();
  for (const q of pts.slice(1)) await page.mouse.move(q.x, q.y, { steps: 6 });
  await page.mouse.up();
  await settle(page);
  expect(await undoLabel(page)).toBe('Draw');
  let p = await piece(page);
  const tune = p.moments.find((m) => m.type === 'tune' && !m.copy)!;
  expect(tune).toBeTruthy();
  expect(tune.target).toEqual({ part: 'Lead' });
  const pitches = tune.notes!.filter((n) => !n.rest).map((n) => n.pitch!);
  expect(pitches.length).toBeGreaterThan(1);
  // D major (the key), so every drawn note is in it or in the chord there
  const dMajor = [2, 4, 6, 7, 9, 11, 1];
  for (const q of pitches) expect(dMajor).toContain(((q % 12) + 12) % 12);
  // Plays on: Pad, harmony above
  await page.keyboard.press('Escape'); // leave Draw
  await expect(page.getByTestId('plays-on')).toBeVisible();
  await page
    .locator('[data-testid="plays-on"] .m-pl[data-part="Pad"]')
    .getByRole('button', { name: 'Harm↑' })
    .click();
  await settle(page);
  expect(await undoLabel(page)).toBe('Plays on');
  p = await piece(page);
  const copy = p.moments.find((m) => m.type === 'tune' && m.copy?.of === tune.id)!;
  expect(copy.copy!.shift).toBe('above');
  expect(copy.target).toEqual({ part: 'Pad' });
  const harmony = await page.evaluate(
    () => (window as unknown as Win).__algorhythms.store.getState().compiled.harmony ?? [],
  );
  let t = copy.at;
  let checked = 0;
  for (const n of copy.notes!) {
    if (!n.rest) {
      const h = [...harmony].reverse().find((x) => x.t <= t + 1e-6);
      expect(h, `harmony at ${t}`).toBeTruthy();
      expect(h!.pcs).toContain(((n.pitch! % 12) + 12) % 12);
      checked++;
    }
    t += n.len;
  }
  expect(checked).toBe(pitches.length);
});

test('drums: a bar made its own with a variation and a fill bar give the expected pulse hits', async ({
  page,
}) => {
  await newSong(page, true, ['drums']);
  const bar = async (i: number): Promise<Hit> =>
    (await hits(page, 'beatBar')).find((h) => (h.data as { bar: number }).bar === i)!;
  // bar 3: its own pattern with an extra kick on step 3 (the 4th sixteenth)
  let b3 = await bar(2);
  await page.mouse.click(b3.x, b3.y);
  await page.getByTestId('beat-own').click();
  await settle(page);
  const kick = (await hits(page, 'drumCell')).find(
    (h) => (h.data as { bar: number; voice: string }).bar === 2,
  )!;
  const kickVoice = (kick.data as { voice: string }).voice;
  b3 = await bar(2);
  // the agent hooks point at the same bar and cell (bars and steps from 1)
  const bb = await page.evaluate(() => (window as unknown as Win).__music.beatBar('Drums', 3));
  expect([bb.x, bb.y]).toEqual([b3.x, b3.y]);
  const cell = await page.evaluate(() =>
    (window as unknown as Win).__music.drumCell('Drums', 'Kick', 3, 4),
  );
  expect(Math.abs(cell.x - (b3.x - b3.w / 2 + (3.5 / 16) * b3.w))).toBeLessThanOrEqual(1);
  expect(cell.y).toBe(kick.y);
  await page.mouse.click(cell.x, cell.y);
  await settle(page);
  expect(await undoLabel(page)).toBe('Hit');
  // bar 8: a fill (Breakbeat in a pattern of its own)
  const b8 = await bar(7);
  await page.mouse.click(b8.x, b8.y);
  await page.getByTestId('beat-own').click();
  await page.getByTestId('beat-preset-Breakbeat').click();
  await settle(page);
  const p = await piece(page);
  const dp = p.drums!['Drums']!;
  expect(dp.bars[0]).toBe('A');
  expect(dp.bars[2]).not.toBe('A');
  expect(dp.bars[7]).not.toBe('A');
  expect(dp.bars[7]).not.toBe(dp.bars[2]);
  expect(dp.bars.filter((x) => x === 'A')).toHaveLength(6);
  // the derived pulses play each bar's pattern
  for (const v of p.voices.filter((x) => x.part === 'Drums')) {
    const pulse = p.moments.find(
      (m) => m.drums === 'Drums' && JSON.stringify(m.target) === JSON.stringify({ voices: [v.id] }),
    )!;
    expect(pulse.pattern).toHaveLength(16 * dp.bars.length);
    dp.bars.forEach((pid, i) => {
      const want = (pid ? dp.patterns[pid]!.rows[v.id] : undefined) ?? [];
      const got = pulse.pattern!.slice(i * 16, i * 16 + 16);
      expect(got, `${v.name} bar ${i + 1}`).toEqual(
        Array.from({ length: 16 }, (_, s) => want[s] ?? 0),
      );
    });
  }
  const kickA = dp.patterns['A']!.rows[kickVoice]!;
  const kick3 = dp.patterns[dp.bars[2]!]!.rows[kickVoice]!;
  expect(kick3[3]).toBeGreaterThan(0);
  expect(kickA[3] ?? 0).toBe(0);
  expect(kick3.filter((x, i) => i !== 3 && x !== (kickA[i] ?? 0))).toHaveLength(0);
});

test('a volume drag is one undo entry', async ({ page }) => {
  await newSong(page, true, ['pad']);
  for (let i = 0; i < 2; i++) await plus(page);
  await page.locator('[data-part="Pad"].m-cname').click();
  const row = (await page.evaluate(() => (window as unknown as Win).__music.rows())).find(
    (r) => r.id === 'level',
  )!;
  const at = await page.evaluate(([t, y]) => (window as unknown as Win).__music.xy(t, y), [
    BAR * 1.5,
    row.y + row.h * 0.6,
  ] as const);
  await page.mouse.click(at.x, at.y);
  await settle(page);
  expect(await undoLabel(page)).toBe('Volume point');
  const before = (await piece(page)).moments.find((m) => m.type === 'level')!;
  const pt = (await hits(page, 'levelPt'))[0]!;
  await page.mouse.move(pt.x, pt.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(pt.x + i * 8, pt.y - i, { steps: 2 });
  await page.mouse.up();
  await settle(page);
  expect(await undoLabel(page)).toBe('Volume');
  const after = (await piece(page)).moments.find((m) => m.type === 'level')!;
  expect(after.gain).toBeGreaterThan(before.gain!);
  expect(after.at).toBeGreaterThan(before.at);
  await page.evaluate(() => (window as unknown as Win).__algorhythms.editor.undo());
  await settle(page);
  const back = (await piece(page)).moments.find((m) => m.type === 'level')!;
  expect(back.gain).toBe(before.gain);
  expect(back.at).toBe(before.at);
  expect(await undoLabel(page)).toBe('Volume point');
});

test('tempo-free: + steps by 2 s, the ruler reads seconds, and a dragged chord snaps to another moment', async ({
  page,
}) => {
  await newSong(page, false, ['pad']);
  for (let i = 0; i < 3; i++) await plus(page);
  expect((await blocks(page)).map((b) => b.at)).toEqual([0, 2, 4]);
  // a volume point at about 5.3 s
  await page.locator('[data-part="Pad"].m-cname').click();
  const row = (await page.evaluate(() => (window as unknown as Win).__music.rows())).find(
    (r) => r.id === 'level',
  )!;
  const vp = await page.evaluate(([t, y]) => (window as unknown as Win).__music.xy(t, y), [
    5.31,
    row.y + row.h / 2,
  ] as const);
  await page.mouse.click(vp.x, vp.y);
  await settle(page);
  const lv = (await piece(page)).moments.find((m) => m.type === 'level')!;
  // drag the third chord's left edge so its time (new chords land: the edge leads it by the
  // glide) comes 3 px right of the volume point
  const b0 = (await blocks(page))[2]!;
  const id3 = b0.id;
  const e3 = (await hits(page, 'blockEdge')).find((h) => (h.data as { id: string }).id === id3)!;
  const to = await page.evaluate(([t, y]) => (window as unknown as Win).__music.xy(t, y), [
    lv.at - (b0.at - b0.a),
    0,
  ] as const);
  await page.mouse.move(e3.x, e3.y);
  await page.mouse.down();
  await page.mouse.move(to.x + 3, e3.y, { steps: 8 });
  await page.mouse.up();
  await settle(page);
  expect(await undoLabel(page)).toBe('Move chord');
  expect((await blocks(page))[2]!.at).toBeCloseTo(lv.at, 6);
  // the ruler reads seconds ("0:02"), not bar numbers ("01")
  const ruler = await page.evaluate(() =>
    (window as unknown as { __music: { labels(): { row: string; text: string }[] } }).__music
      .labels()
      .filter((l) => l.row === 'ruler')
      .map((l) => l.text),
  );
  expect(ruler.length).toBeGreaterThan(2);
  for (const t of ruler) expect(t).toMatch(/^\d+:\d\d$/);
});

test('a bar-range Repeat writes over the bars after it; Insert moves the rest on', async ({
  page,
}) => {
  await newSong(page, true, ['pad']);
  for (let i = 0; i < 3; i++) await plus(page);
  const before = await blocks(page);
  const r = await page.evaluate(() => (window as unknown as Win).__music.rect());
  const a = await page.evaluate((t) => (window as unknown as Win).__music.xy(t, 26), 0);
  const b = await page.evaluate((t) => (window as unknown as Win).__music.xy(t, 26), 2 * BAR);
  await page.mouse.move(a.x + 1, r.y + 26);
  await page.mouse.down();
  await page.mouse.move(b.x, r.y + 26, { steps: 10 });
  await page.mouse.up();
  await settle(page);
  const s = await page.evaluate(() => (window as unknown as Win).__music.selection());
  expect(s?.kind).toBe('span');
  expect(s!.a).toBeCloseTo(0, 3);
  expect(s!.b).toBeCloseTo(2 * BAR, 3);
  await page.getByTestId('span-repeat').click();
  await settle(page);
  expect(await undoLabel(page)).toBe('Repeat');
  const l = before.map((x) => x.label);
  const over = await blocks(page);
  expect(over.map((x) => +(x.at / BAR).toFixed(3))).toEqual([0, 1, 2, 3]);
  expect(over.map((x) => x.label)).toEqual([l[0], l[1], l[0], l[1]]);
  await page.evaluate(() => (window as unknown as Win).__algorhythms.editor.undo());
  await settle(page);
  await page.mouse.move(a.x + 1, r.y + 26);
  await page.mouse.down();
  await page.mouse.move(b.x, r.y + 26, { steps: 10 });
  await page.mouse.up();
  await settle(page);
  await page.getByTestId('span-insert').click();
  await settle(page);
  expect(await undoLabel(page)).toBe('Insert repeat');
  const after = await blocks(page);
  expect(after.map((x) => +(x.at / BAR).toFixed(3))).toEqual([0, 1, 2, 3, 4]);
  expect(after.map((x) => x.label)).toEqual([l[0], l[1], l[0], l[1], l[2]]);
});
