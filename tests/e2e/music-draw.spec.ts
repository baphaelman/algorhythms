/**
 * Phase 2 H2 (the 90210 run's drawing blockers): Draw clicks place one note each, even on a note's
 * handle; ⌘+ zooms to 2 bars; Draw keeps Select's view and a note dragged past the edge scrolls
 * it (S2); a ruler span acts on one channel (copy, paste filling a span, repeat), a paste never
 * doubles a rhythm (B3); a melody's notes copy to the playhead; drawing near a melody extends it;
 * the hint line's notice fits it (B5); a note's tip follows Shift+↓ (B8).
 * Original material only.
 */

import { expect, test, type Page } from '@playwright/test';

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const BAR = (60 / 84) * 4; // the empty song: 84 bpm, 4/4
const BEAT = 60 / 84;

interface Mo {
  id: string;
  type: string;
  at: number;
  until?: number;
  target?: unknown;
  notes?: { pitch?: number; len: number; rest?: boolean }[];
  copy?: { of: string; shift: string };
  drums?: string;
  songChord?: string;
}
interface PieceLike {
  moments: Mo[];
  end: { at?: number };
}
type Win = {
  __music: {
    newSong(tempo: boolean, kinds: string[]): void;
    hits(kind: string): { x: number; y: number; w: number; h: number; data: unknown }[];
    blocks(strip: string): { id: string; at: number; label: string }[];
    at(t: number, p: number): { x: number; y: number };
    xy(t: number, y: number): { x: number; y: number };
    rows(): { id: string; y: number; h: number }[];
    rect(): { x: number; y: number; w: number; h: number };
    layout(): {
      score: { x: number; y: number; w: number; h: number };
      start: number;
      window: number;
      pitch: [number, number] | null;
    };
    selection(): { kind: string; id?: string; a?: number; b?: number; part?: string | null } | null;
    cam(): { start: number; window: number; fit: boolean };
  };
  __algorhythms: {
    store: { getState(): { piece: PieceLike; transport: { position?: number } } };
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

const M = <T>(page: Page, f: (m: Win['__music']) => T): Promise<T> =>
  page.evaluate(
    (src) => new Function('m', `return (${src})(m)`)((window as unknown as Win).__music) as T,
    f.toString(),
  );
const settle = (page: Page): Promise<void> => page.waitForTimeout(250);
const piece = (page: Page): Promise<PieceLike> =>
  page.evaluate(() => (window as unknown as Win).__algorhythms.store.getState().piece);
const undoLabel = (page: Page): Promise<string> =>
  page.evaluate(() => (window as unknown as Win).__algorhythms.editor.state.getState().undoLabel);
const partOf = (m: Mo) => (m.target as { part?: string } | undefined)?.part;
const own = (p: PieceLike, part: string) =>
  p.moments.filter((m) => m.type === 'tune' && !m.copy && partOf(m) === part);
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

async function newSong(page: Page, kinds: string[]): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./?example=night-sleeper');
  await page.waitForFunction(() => (window as unknown as Win).__music?.layout().score.w > 0);
  // no sound before a click: the page must be muted by then (WebKit)
  expect(await page.evaluate(() => (window as unknown as { __muted?: boolean }).__muted)).toBe(
    true,
  );
  await page.evaluate((k) => (window as unknown as Win).__music.newSong(true, k), kinds);
  await page.waitForFunction(
    (n) =>
      (window as unknown as Win).__algorhythms.store.getState().piece.moments !== undefined &&
      document.querySelectorAll('.m-cname').length >= n,
    kinds.length,
  );
  await settle(page);
}
async function plus(page: Page): Promise<void> {
  const h = (await M(page, (m) => m.hits('addChord'))).find((x) => x.data === 'song')!;
  await page.mouse.click(h.x, h.y);
  await settle(page);
}
const channel = (page: Page, part: string) => page.locator(`[data-part="${part}"].m-cname`).click();
/** Drag the ruler from time a to time b (a span). */
async function span(page: Page, a: number, b: number): Promise<void> {
  const r = await M(page, (m) => m.rect());
  const xa = (await page.evaluate((t) => (window as unknown as Win).__music.xy(t, 26), a)).x;
  const xb = (await page.evaluate((t) => (window as unknown as Win).__music.xy(t, 26), b)).x;
  await page.mouse.move(xa + 1, r.y + 26);
  await page.mouse.down();
  await page.mouse.move(xb, r.y + 26, { steps: 8 });
  await page.mouse.up();
  await settle(page);
}
async function clickAt(page: Page, t: number, pitch: number): Promise<void> {
  const q = await page.evaluate(
    ([tt, p]) => (window as unknown as Win).__music.at(tt!, p!),
    [t, pitch],
  );
  // the pitch must be on the score (S2: the board's range is what sounds, at least 2 octaves)
  const { score: sc } = await M(page, (m) => m.layout());
  const rb = await M(page, (m) => m.rect());
  expect(q.y, `pitch ${pitch} is on the score`).toBeGreaterThan(rb.y + sc.y);
  expect(q.y, `pitch ${pitch} is on the score`).toBeLessThan(rb.y + sc.y + sc.h);
  await page.mouse.click(q.x, q.y);
  await settle(page);
}
/** Draw (D) with a note length (keys 1–5). */
async function draw(page: Page, len: string): Promise<void> {
  await page.keyboard.press('d');
  await page.keyboard.press(len);
  await settle(page);
}
/** ⌘+ until the window stops shrinking; returns the window. */
async function zoomAllIn(page: Page): Promise<number> {
  let w = Infinity;
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press(`${MOD}+=`);
    await page.waitForTimeout(40);
    const n = (await M(page, (m) => m.cam())).window;
    if (n >= w - 1e-6) break;
    w = n;
  }
  return w;
}
/** The board's hit boxes of a kind, once there are at least n (the board draws on a frame). */
async function hitsOf(page: Page, kind: string, n: number) {
  await page.waitForFunction(
    ([k, c]) => (window as unknown as Win).__music.hits(k as string).length >= (c as number),
    [kind, n] as const,
  );
  return page.evaluate((k) => (window as unknown as Win).__music.hits(k), kind);
}
const live = (page: Page) => page.getByTestId('music-live');
const hints = (page: Page) => page.getByTestId('music-hints');

test('Draw: clicks place one note each, never joined, even on a handle; ⌘+ zooms to 2 bars', async ({
  page,
}) => {
  await newSong(page, ['pad', 'lead']);
  await channel(page, 'Lead');
  // ⌘+ goes past 2 bars, around the playhead (at 0)
  const w = await zoomAllIn(page);
  expect(w).toBeLessThanOrEqual(2 * BAR);
  expect((await M(page, (m) => m.cam())).start).toBeLessThan(0.5);
  await draw(page, '2'); // ½ beat
  // three clicks on the same pitch, each right at the end of the note before (its end handle)
  await clickAt(page, 0.1 * BEAT, 74);
  for (const c of [1, 2]) {
    const x = (
      await page.evaluate((t) => (window as unknown as Win).__music.xy(t, 0), c * 0.5 * BEAT)
    ).x;
    const y = (await page.evaluate(() => (window as unknown as Win).__music.at(0, 74))).y;
    await page.mouse.click(x + 1, y);
    await settle(page);
  }
  expect(await undoLabel(page)).toBe('Draw');
  let p = await piece(page);
  expect(own(p, 'Lead')).toHaveLength(1);
  expect(notesOn(p, 'Lead')).toEqual([
    [0, 74],
    [0.5, 74],
    [1, 74],
  ]);
  // Select: the length handle works there
  await page.keyboard.press('v');
  await settle(page);
  const len = (await hitsOf(page, 'tuneLen', 1))[0]!;
  await page.mouse.move(len.x, len.y);
  await page.keyboard.down('Alt'); // no snapping
  await page.mouse.down();
  await page.mouse.move(len.x - 60, len.y, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await settle(page);
  expect(await undoLabel(page)).toBe('Note length');
  p = await piece(page);
  const first = own(p, 'Lead')[0]!.notes!.find((n) => !n.rest)!;
  expect(first.len).toBeLessThan(0.5 * BEAT - 1e-3);
});

test('Draw keeps Select’s view (S2); a note dragged past the top scrolls, then the fit takes it in', async ({
  page,
}) => {
  await newSong(page, ['pad', 'lead']);
  await plus(page);
  await plus(page);
  const fit = (await M(page, (m) => m.layout())).pitch!;
  expect(fit[1]).toBeLessThan(88); // the pad's chords: the lead's high notes are off the view
  await channel(page, 'Lead');
  await page.keyboard.press('d');
  await settle(page);
  expect((await M(page, (m) => m.layout())).pitch).toEqual(fit);
  // a note in view; Select again: the view is the same
  await page.keyboard.press('3');
  const mid = Math.round((fit[0] + fit[1]) / 2);
  await clickAt(page, 0.2, mid);
  expect(notesOn(await piece(page), 'Lead')).toHaveLength(1);
  const p0 = notesOn(await piece(page), 'Lead')[0]![1];
  expect((await M(page, (m) => m.layout())).pitch).toEqual(fit);
  await page.keyboard.press('v');
  await settle(page);
  expect((await M(page, (m) => m.layout())).pitch).toEqual(fit);
  // the melody stays picked: drag its note's handle past the top; the score scrolls while dragging
  const sc = (await M(page, (m) => m.layout())).score;
  const rb = await M(page, (m) => m.rect());
  const h = (await hitsOf(page, 'tuneNote', 1))[0]!;
  await page.mouse.move(h.x, h.y);
  await page.mouse.down();
  await page.mouse.move(h.x, rb.y + sc.y + 10, { steps: 4 });
  for (let i = 0; i < 3; i++) await page.mouse.move(h.x + (i % 2), rb.y + sc.y - 14);
  const during = (await M(page, (m) => m.layout())).pitch!;
  expect(during[1]).toBeGreaterThan(fit[1] + 2);
  await page.mouse.up();
  await settle(page);
  expect(await undoLabel(page)).toBe('Note pitch');
  const p1 = notesOn(await piece(page), 'Lead')[0]![1];
  expect(p1).toBeGreaterThan(fit[1]);
  expect(p1).toBeGreaterThan(p0);
  // released: the board fits what sounds again, now with the moved note
  const after = (await M(page, (m) => m.layout())).pitch!;
  expect(after[1]).toBeGreaterThanOrEqual(p1 + 1.5 - 1e-6);
  expect(after[0]).toBeGreaterThanOrEqual(fit[0] - 1e-6);
  // the board never moves vertically: a vertical scroll over the score pans time, the pitches hold
  await page.keyboard.press(`${MOD}+=`);
  await settle(page);
  const s0 = (await M(page, (m) => m.cam())).start;
  await page.mouse.move(rb.x + sc.x + sc.w / 2, rb.y + sc.y + sc.h / 2);
  await page.mouse.wheel(0, 200);
  await settle(page);
  expect((await M(page, (m) => m.cam())).start).not.toBeCloseTo(s0, 3);
  expect((await M(page, (m) => m.layout())).pitch).toEqual(after);
  // a drag at the score's left edge moves nothing vertically either
  await page.mouse.move(rb.x + sc.x + 6, rb.y + sc.y + 100);
  await page.mouse.down();
  await page.mouse.move(rb.x + sc.x + 6, rb.y + sc.y + 220, { steps: 6 });
  await page.mouse.up();
  await settle(page);
  expect((await M(page, (m) => m.layout())).pitch).toEqual(after);
  await page.keyboard.press(`${MOD}+0`);
  await settle(page);
  expect((await M(page, (m) => m.layout())).pitch).toEqual(after);
});

test('a span on one channel: copy, paste filling a span, repeat; the rest of the song stays', async ({
  page,
}) => {
  await newSong(page, ['pad', 'bass']);
  await plus(page);
  await plus(page);
  await channel(page, 'Bass');
  await draw(page, '3'); // 1 beat
  for (const [b, pitch] of [
    [0, 38],
    [1, 45],
    [2, 38],
    [3, 43],
  ] as const)
    await clickAt(page, (b + 0.3) * BEAT, pitch);
  await page.keyboard.press('Escape'); // Draw off; the melody stays selected
  expect(notesOn(await piece(page), 'Bass')).toHaveLength(4);
  // the ruler span takes the melody's channel
  await span(page, 0, BAR);
  const sel = await M(page, (m) => m.selection());
  expect(sel).toMatchObject({ kind: 'span', part: 'Bass' });
  await expect(hints(page)).toContainText('copy 1 bar of Bass');
  await page.keyboard.press(`${MOD}+c`);
  await expect(hints(page)).toContainText('Copied 1 bar of Bass');
  await expect(live(page)).toContainText('Copied 1 bar of Bass');
  // B5: the notice is the hint line's own one line, not a page notice box
  const box = await hints(page).evaluate((el) => {
    const cs = getComputedStyle(el);
    return { h: el.getBoundingClientRect().height, border: cs.borderLeftWidth, pad: cs.paddingTop };
  });
  expect(box).toEqual({ h: 18, border: '0px', pad: '0px' });
  const songBlocks = (await M(page, (m) => m.blocks('song'))).length;
  // paste over bars 3–4: the bar fills both
  await span(page, 2 * BAR, 4 * BAR);
  await page.keyboard.press(`${MOD}+v`);
  await settle(page);
  expect(await undoLabel(page)).toBe('Paste');
  await expect(live(page)).toContainText('Pasted 2 bars of Bass');
  let p = await piece(page);
  expect(notesOn(p, 'Bass').map((n) => n[0])).toEqual([0, 1, 2, 3, 8, 9, 10, 11, 12, 13, 14, 15]);
  expect((await M(page, (m) => m.blocks('song'))).length).toBe(songBlocks);
  expect(p.moments.filter((m) => m.type === 'tune' && partOf(m) === 'Pad')).toHaveLength(0);
  // repeat the pasted two bars into bars 5–6
  const end0 = p.end.at;
  await page.keyboard.press(`${MOD}+d`);
  await settle(page);
  expect(await undoLabel(page)).toBe('Repeat');
  p = await piece(page);
  expect(
    notesOn(p, 'Bass')
      .filter((n) => n[0] >= 16)
      .map((n) => n[0]),
  ).toEqual([16, 17, 18, 19, 20, 21, 22, 23]);
  expect(p.end.at).toBe(end0);
  expect(await M(page, (m) => m.selection())).toMatchObject({ kind: 'span', part: 'Bass' });
  // the span panel can turn it to the whole song
  await page.getByTestId('span-scope-song').click();
  expect(await M(page, (m) => m.selection())).toMatchObject({ kind: 'span', part: null });
  await expect(hints(page)).toContainText('of the song');
});

test('B3: a pasted bar over a rhythm that runs across it never doubles the rhythm', async ({
  page,
}) => {
  await newSong(page, ['pad']);
  await plus(page);
  await plus(page);
  await channel(page, 'Pad');
  // a rhythm over bars 1–2 (a click on the empty Rhythm row)
  const row = (await M(page, (m) => m.rows())).find((r) => r.id === 'rhythm')!;
  const q = await page.evaluate(
    ([t, y]) => (window as unknown as Win).__music.xy(t!, y!),
    [0.3 * BAR, row.y + row.h / 2],
  );
  await page.mouse.click(q.x, q.y);
  await settle(page);
  expect(await undoLabel(page)).toBe('Add rhythm');
  const rhythms = async () =>
    (await piece(page)).moments.filter((m) => m.type === 'pulse' && m.drums === undefined);
  expect(await rhythms()).toHaveLength(1);
  await span(page, 0, BAR);
  expect(await M(page, (m) => m.selection())).toMatchObject({ kind: 'span', part: 'Pad' });
  await page.keyboard.press(`${MOD}+c`);
  await span(page, BAR, 2 * BAR);
  await page.keyboard.press(`${MOD}+v`);
  await settle(page);
  const rs = await rhythms();
  expect(rs).toHaveLength(1);
  expect(rs[0]!.at).toBeCloseTo(0, 3);
  expect(rs[0]!.until).toBeCloseTo(2 * BAR, 2);
});

test('a melody: drawing within 2 bars extends it; its notes copy to the playhead', async ({
  page,
}) => {
  await newSong(page, ['pad', 'lead']);
  await plus(page);
  await channel(page, 'Lead');
  await draw(page, '3');
  await clickAt(page, 0.2 * BEAT, 74);
  await clickAt(page, 1.2 * BEAT, 78);
  // a bar and a half after its end: the same melody, with a rest between
  await clickAt(page, 7.2 * BEAT, 76);
  let p = await piece(page);
  expect(own(p, 'Lead')).toHaveLength(1);
  expect(notesOn(p, 'Lead')).toEqual([
    [0, 74],
    [1, 78],
    [7, 76],
  ]);
  await page.keyboard.press('Escape');
  const id = own(p, 'Lead')[0]!.id;
  expect(await M(page, (m) => m.selection())).toMatchObject({ kind: 'moment', id });
  await expect(hints(page)).toContainText('copy its notes');
  await page.keyboard.press(`${MOD}+c`);
  await expect(live(page)).toContainText('Copied 3 notes of Lead');
  // the playhead to bar 5 (a ruler click), then ⌘V twice: the notes, then again after them
  const r = await M(page, (m) => m.rect());
  const x5 = (await page.evaluate((t) => (window as unknown as Win).__music.xy(t, 26), 4 * BAR)).x;
  await page.mouse.click(x5, r.y + 26);
  await settle(page);
  await page.keyboard.press(`${MOD}+v`);
  await settle(page);
  expect(await undoLabel(page)).toBe('Paste notes');
  await expect(live(page)).toContainText('Pasted 3 notes on Lead');
  await page.keyboard.press(`${MOD}+v`);
  await settle(page);
  p = await piece(page);
  expect(notesOn(p, 'Lead').map((n) => n[0])).toEqual([0, 1, 7, 16, 17, 23, 24, 25, 31]);
  // Plays on follows the whole melody it lands in
  expect(own(p, 'Lead').length).toBeLessThanOrEqual(2);
});

test('B8: a note’s tip follows Shift+↓', async ({ page }) => {
  await newSong(page, ['pad', 'lead']);
  await channel(page, 'Lead');
  await draw(page, '4'); // 2 beats
  await clickAt(page, 0.2, 74);
  await clickAt(page, 2 * BEAT + 0.2, 76);
  await page.keyboard.press('v');
  await settle(page);
  const h = (await hitsOf(page, 'tuneNote', 2))[1]!;
  await page.mouse.click(h.x, h.y);
  await settle(page);
  await page.mouse.move(h.x + 1, h.y);
  await page.mouse.move(h.x, h.y);
  const tip = page.getByTestId('hover-tip');
  await expect(tip).toContainText('E5');
  await page.keyboard.press('Shift+ArrowDown');
  await settle(page);
  // the handle moved an octave down, away from the pointer: the tip reads what is under it now
  const shown = () => tip.evaluate((el) => ((el as HTMLElement).hidden ? '' : el.textContent));
  await expect.poll(shown).not.toContain('E5');
  // on the moved handle it names the new pitch
  const h2 = (await hitsOf(page, 'tuneNote', 2))[1]!;
  await page.mouse.move(h2.x + 1, h2.y);
  await page.mouse.move(h2.x, h2.y);
  await expect.poll(shown).toContain('E4');
});

test('Delete span on the song takes its bars from the length and says so; on a channel it clears', async ({
  page,
}) => {
  await newSong(page, ['pad']);
  for (let i = 0; i < 3; i++) await plus(page);
  await page.keyboard.press('Escape'); // up to the channel
  await page.keyboard.press('Escape'); // the song
  expect(await M(page, (m) => m.selection())).toBeNull();
  await span(page, BAR, 2 * BAR);
  expect(await M(page, (m) => m.selection())).toMatchObject({ kind: 'span', part: null });
  await page.keyboard.press('Backspace');
  await settle(page);
  expect(await undoLabel(page)).toBe('Delete span');
  await expect(live(page)).toContainText('Song now 7 bars');
  expect((await piece(page)).end.at).toBeCloseTo(7 * BAR, 2);
  // a channel span: ⌫ clears that channel there (its rhythm over bars 1–2 loses bar 1); the length stays
  await channel(page, 'Pad');
  const row = (await M(page, (m) => m.rows())).find((r) => r.id === 'rhythm')!;
  const q = await page.evaluate(
    ([t, y]) => (window as unknown as Win).__music.xy(t!, y!),
    [0.3 * BAR, row.y + row.h / 2],
  );
  await page.mouse.click(q.x, q.y);
  await settle(page);
  await span(page, 0, BAR);
  expect(await M(page, (m) => m.selection())).toMatchObject({ kind: 'span', part: 'Pad' });
  await page.keyboard.press('Backspace');
  await settle(page);
  expect(await undoLabel(page)).toBe('Clear span');
  const p = await piece(page);
  const rh = p.moments.filter((m) => m.type === 'pulse' && m.drums === undefined);
  expect(rh).toHaveLength(1);
  expect(rh[0]!.at).toBeCloseTo(BAR, 2);
  expect(p.end.at).toBeCloseTo(7 * BAR, 2);
});
