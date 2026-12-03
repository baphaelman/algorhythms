/**
 * The Music screen (phase 2, prototype v9.3): the held-span highlight and its block, notes on flat
 * parts, Delete on a chord note, chord picks from the matrix and the grid, Arrive, the score-area
 * targets, no text overflow, Hz off by default, and the unselected score = the app's `drawScore`.
 * Chromium only (the board is one canvas; Firefox and WebKit run the cut-over's suite).
 */

import { expect, test, type Page } from '@playwright/test';

test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium is enough here');

interface Block {
  id: string;
  ids: string[];
  at: number;
  a: number;
  z: number;
  x0: number | null;
  x1: number | null;
  tick: number | null;
  xAt: number;
  label: string;
}
interface Sel {
  kind: string;
  id?: string;
  voice?: number;
  part?: string;
}
interface MusicHook {
  layout(): {
    score: { x: number; y: number; w: number; h: number };
    gutter: number;
    strips: { id: string; y: number; h: number; open: boolean }[];
  };
  blocks(strip: string): Block[];
  held(id: string): { a: number; b: number; voices: number[] } | null;
  voicesAt(t: number): { voice: number; x: number; y: number; op: number }[];
  lit(): [number, number] | null;
  labels(): { row: string; x: number; w: number; x0: number; x1: number; text: string }[];
  chordAt(strip: string, n: number): { x: number; y: number };
  selection(): Sel | null;
  hz(): boolean;
  rect(): { x: number; y: number; w: number; h: number };
  scoreStyle(): {
    style: Record<string, unknown>;
    cam: { start: number; window: number };
    box: { x: number; y: number; w: number; h: number };
    dpr: number;
  };
}
type Win = Window & {
  __music: MusicHook;
  __algorhythms: {
    store: {
      getState(): {
        compiled: unknown;
        piece: { moments: { id: string; type: string; count?: number }[] };
      };
    };
    editor: { state: { getState(): { undoLabel: string } } };
  };
  __texts?: string[];
};

async function open(
  page: Page,
  example: string,
  size = { width: 1440, height: 900 },
): Promise<void> {
  await page.setViewportSize(size);
  await page.goto(`./?example=${example}`);
  await page.waitForFunction(() => (window as unknown as Win).__music?.layout().score.w > 0);
  // the whole song (pieces open on a window, J1), as these checks were written for
  await page.keyboard.press('ControlOrMeta+0');
  await page.waitForTimeout(200);
}
const M = <T>(page: Page, f: (h: MusicHook) => T): Promise<T> =>
  page.evaluate(`(${f.toString()})(window.__music)`) as Promise<T>;
const sel = (page: Page): Promise<Sel | null> => M(page, (h) => h.selection());
const settle = (page: Page): Promise<void> => page.waitForTimeout(250);

/** Selects a channel (opens its strip) and the block with `label` on it; returns the block. */
async function pickBlock(page: Page, channel: string, label: string): Promise<Block> {
  await page.click(`.m-cname[data-part="${channel}"]`);
  await settle(page);
  const bs = await page.evaluate((c) => (window as unknown as Win).__music.blocks(c), channel);
  const n = bs.findIndex((b) => b.label === label) + 1;
  expect(
    n,
    `${channel} has a "${label}" block (${bs.map((b) => b.label).join(' | ')})`,
  ).toBeGreaterThan(0);
  const pt = await page.evaluate(
    ([c, i]) => (window as unknown as Win).__music.chordAt(c as string, i as number),
    [channel, n],
  );
  await page.mouse.click(pt.x, pt.y);
  await page.mouse.move(2, 2);
  await settle(page);
  return (await page.evaluate((c) => (window as unknown as Win).__music.blocks(c), channel))[
    n - 1
  ]!;
}

for (const [example, label] of [
  ['night-sleeper', 'E♭ G A B♭ D'],
  ['crease', 'Em'],
] as const) {
  test(`${example}: a chord block lights its held span, and the block matches it within 2 px`, async ({
    page,
  }) => {
    await open(page, example);
    const b = await pickBlock(page, 'Choir', label);
    expect(await sel(page)).toMatchObject({ kind: 'moment', id: b.id });
    const lit = await M(page, (h) => h.lit());
    expect(lit).not.toBeNull();
    expect(Math.abs(b.x0! - lit![0])).toBeLessThanOrEqual(2);
    expect(Math.abs(b.x1! - lit![1])).toBeLessThanOrEqual(2);
    // a landing chord: its block starts at its glide, with a tick at its time
    expect(b.a).toBeLessThan(b.at - 0.1);
    expect(Math.abs(b.tick! - b.xAt)).toBeLessThanOrEqual(1);

    // a click on a flat part of one of its lines picks a note of this chord
    const h = (await page.evaluate((id) => (window as unknown as Win).__music.held(id), b.id))!;
    const t = h.a + (h.b - h.a) * 0.8;
    const vs = (
      await page.evaluate((tt) => (window as unknown as Win).__music.voicesAt(tt), t)
    ).filter((v) => h.voices.includes(v.voice) && v.op > 0.05);
    const all = await page.evaluate((tt) => (window as unknown as Win).__music.voicesAt(tt), t);
    const clear = vs.find((v) => all.every((o) => o.voice === v.voice || Math.abs(o.y - v.y) > 9));
    expect(clear, 'a line of the chord clear of the others').toBeTruthy();
    const r = await M(page, (x) => x.rect());
    await page.keyboard.press('Escape');
    await page.mouse.click(r.x + clear!.x, r.y + clear!.y);
    await settle(page);
    expect(await sel(page)).toMatchObject({ kind: 'note', id: b.id, voice: clear!.voice });
    // the note lights the same span
    const lit2 = await M(page, (x) => x.lit());
    expect(Math.abs(lit2![0] - lit![0])).toBeLessThanOrEqual(1);

    // Arrive → Float: the block starts at its time, no tick, and still matches the lit span
    await page.keyboard.press('Escape');
    await settle(page);
    await page.click('[data-testid=arrive] button[data-value="float"]');
    await settle(page);
    const f = (
      await page.evaluate((c) => (window as unknown as Win).__music.blocks(c), 'Choir')
    ).find((x) => x.id === b.id)!;
    const fl = await M(page, (x) => x.lit());
    expect(Math.abs(f.a - f.at)).toBeLessThan(1e-6);
    expect(f.tick).toBeNull();
    expect(Math.abs(f.x0! - fl![0])).toBeLessThanOrEqual(2);
    expect(Math.abs(f.x1! - fl![1])).toBeLessThanOrEqual(2);
    await expect(page.locator('[data-testid=arrive] button[data-value="float"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
}

test('Delete on a chord note leaves one line fewer and the selection on the moment', async ({
  page,
}) => {
  await open(page, 'crease');
  const b = await pickBlock(page, 'Choir', 'Em');
  const h = (await page.evaluate((id) => (window as unknown as Win).__music.held(id), b.id))!;
  const t = h.a + (h.b - h.a) * 0.6;
  const sounding = async (): Promise<number> =>
    (await page.evaluate((tt) => (window as unknown as Win).__music.voicesAt(tt), t)).filter((v) =>
      h.voices.includes(v.voice),
    ).length;
  const before = await sounding();
  const v = (await page.evaluate((tt) => (window as unknown as Win).__music.voicesAt(tt), t)).find(
    (x) => h.voices.includes(x.voice),
  )!;
  const r = await M(page, (x) => x.rect());
  await page.mouse.click(r.x + v.x, r.y + v.y);
  await settle(page);
  expect((await sel(page))?.kind).toBe('note');
  await page.keyboard.press('Delete');
  await settle(page);
  expect(await sounding()).toBe(before - 1);
  expect(await sel(page)).toEqual({ kind: 'moment', id: b.id });
  expect(
    await page.evaluate(
      () => (window as unknown as Win).__algorhythms.editor.state.getState().undoLabel,
    ),
  ).toBe('One line fewer');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await settle(page);
  expect(await sounding()).toBe(before);
});

test('picking a chord from the matrix and from the Any chord grid', async ({ page }) => {
  await open(page, 'crease');
  const b = await pickBlock(page, 'Choir', 'Em');
  const cell = page.locator('[data-testid=chord-matrix] .m-cell').nth(3);
  const name = (await cell.locator('b').textContent())!;
  await cell.click();
  await settle(page);
  let now = (
    await page.evaluate((c) => (window as unknown as Win).__music.blocks(c), 'Choir')
  ).find((x) => x.id === b.id)!;
  expect(now.label).toBe(name);
  await expect(cell).toHaveAttribute('aria-pressed', 'true');
  expect(await sel(page)).toEqual({ kind: 'moment', id: b.id });
  // D7 from the grid (root 2, quality 7)
  await page.click('.m-anygrid button[data-root="2"][data-q="7"]');
  await settle(page);
  now = (await page.evaluate((c) => (window as unknown as Win).__music.blocks(c), 'Choir')).find(
    (x) => x.id === b.id,
  )!;
  expect(now.label).toBe('D7');
  // the Bass row: F♯ in the bass
  await page.click('.m-anygrid button[data-bass="6"]');
  await settle(page);
  now = (await page.evaluate((c) => (window as unknown as Win).__music.blocks(c), 'Choir')).find(
    (x) => x.id === b.id,
  )!;
  expect(now.label).toBe('D7/F♯');
  // one undo entry per pick
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await settle(page);
  now = (await page.evaluate((c) => (window as unknown as Win).__music.blocks(c), 'Choir')).find(
    (x) => x.id === b.id,
  )!;
  expect(now.label).toBe('D7');
});

for (const [size, share, light] of [
  [{ width: 1440, height: 900 }, 0.5, false],
  [{ width: 1280, height: 720 }, 0.4, true],
] as const) {
  test(`${size.width}×${size.height}: the score's share, no page scroll, no text overflow`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: light ? 'light' : 'dark' });
    for (const ex of ['night-sleeper', 'crease']) {
      await open(page, ex, size);
      const l = await M(page, (h) => h.layout());
      expect(l.score.w * l.score.h).toBeGreaterThanOrEqual(share * size.width * size.height);
      for (const what of ['song', 'chord'] as const) {
        if (what === 'chord') {
          const pt = await page.evaluate(() =>
            (window as unknown as Win).__music.chordAt('Song', 1),
          );
          await page.mouse.click(pt.x, pt.y);
          await page.mouse.move(2, 2);
          await settle(page);
        }
        const doc = await page.evaluate(() => [
          document.documentElement.scrollWidth,
          document.documentElement.scrollHeight,
        ]);
        expect(doc).toEqual([size.width, size.height]);
        // DOM text: no element's text clipped or spilling out of its box
        const over = await page.evaluate(() => {
          const out: string[] = [];
          for (const el of document.querySelectorAll<HTMLElement>('.music *')) {
            if (el.children.length || !el.textContent?.trim() || el.offsetParent === null) continue;
            if (el.closest('.m-cname')) continue; // channel names shorten with an ellipsis
            if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline')
              out.push(el.textContent);
          }
          return out;
        });
        expect(over).toEqual([]);
        // canvas labels: inside their boxes, none overlapping on a row
        const labels = await M(page, (h) => h.labels());
        for (const x of labels) {
          expect(x.x, x.text).toBeGreaterThanOrEqual(x.x0 - 0.5);
          expect(x.x + x.w, x.text).toBeLessThanOrEqual(x.x1 + 0.5);
        }
      }
    }
  });
}

test('Hz is off by default: the guides read "A4"; HZ brings back the renderer\'s labels', async ({
  page,
}) => {
  await open(page, 'night-sleeper');
  expect(await M(page, (h) => h.hz())).toBe(false);
  await page.evaluate(() => {
    const w = window as unknown as Win;
    const f = CanvasRenderingContext2D.prototype.fillText;
    w.__texts = [];
    CanvasRenderingContext2D.prototype.fillText = function (
      t: string,
      x: number,
      y: number,
      mw?: number,
    ) {
      if ((this.canvas as HTMLCanvasElement).dataset?.testid === 'music-board')
        w.__texts!.push(String(t));
      return mw === undefined ? f.call(this, t, x, y) : f.call(this, t, x, y, mw);
    };
  });
  const r = await M(page, (h) => h.rect());
  let x = 200;
  const texts = async (): Promise<string[]> => {
    await page.evaluate(() => ((window as unknown as Win).__texts = []));
    // a click on the ruler seeks: the board redraws
    await page.mouse.click(r.x + (x += 40), r.y + 26);
    await page.waitForTimeout(200);
    return page.evaluate(() => (window as unknown as Win).__texts!);
  };
  let tx = await texts();
  expect(tx.some((t) => /^A\d$/.test(t))).toBe(true);
  expect(tx.some((t) => /Hz$/.test(t))).toBe(false);
  await page.click('[data-testid=music-hz]');
  tx = await texts();
  expect(tx.some((t) => /^A\d \d+ Hz$/.test(t))).toBe(true);
  expect(tx.some((t) => /^A\d$/.test(t))).toBe(false);
});

test("with nothing selected the score is the app's drawScore", async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('-dev'), 'imports the renderer from the dev server');
  await open(page, 'night-sleeper');
  // Hz on: the board's guide labels are then the renderer's own
  await page.click('[data-testid=music-hz]');
  await page.mouse.move(2, 2);
  await settle(page);
  const diff = await page.evaluate(async () => {
    const w = window as unknown as Win;
    const { drawScore } = await import('/src/render/index.ts' as string);
    const s = w.__music.scoreStyle();
    const { box, dpr } = s;
    const c = document.createElement('canvas');
    c.width = Math.round(box.w * dpr);
    c.height = Math.round(box.h * dpr);
    drawScore(
      c.getContext('2d'),
      w.__algorhythms.store.getState().compiled,
      s.cam,
      s.style,
      0,
      { width: box.w, height: box.h },
      dpr,
    );
    const board = document.querySelector<HTMLCanvasElement>('[data-testid=music-board]')!;
    const x0 = Math.round(box.x * dpr);
    const y0 = Math.round(box.y * dpr);
    const a = board.getContext('2d')!.getImageData(x0, y0, c.width, c.height).data;
    const b = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    let total = 0;
    for (let y = 0; y < c.height; y++) {
      for (let x = Math.ceil(3 * dpr); x < c.width; x++) {
        // the first columns hold the playhead at 0:00
        const i = (y * c.width + x) * 4;
        total++;
        if (
          Math.abs(a[i]! - b[i]!) +
            Math.abs(a[i + 1]! - b[i + 1]!) +
            Math.abs(a[i + 2]! - b[i + 2]!) >
          24
        )
          n++;
      }
    }
    return { n, total };
  });
  expect(diff.n / diff.total).toBeLessThan(0.002);
});
