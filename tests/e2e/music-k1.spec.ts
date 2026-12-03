/**
 * Phase 2 K1 on the Music screen, F3's bugs: + on the Song strip in a piece with no chords sounds
 * on its chord channel (N11), Chords from → Song strip takes the Song chords already there (N12),
 * Import MIDI keeps a file's empty bars from the playhead's bar (N13), 14 px drum rows whose names
 * don't overlap (N14), moving a melody by a bar (Shift, At, Alt+arrows) and Shift-click extending
 * a ruler span or BEAT bars past the view. Nothing plays (no Play); WebKit is muted through a
 * silent gain all the same. Original material only.
 */

import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { eot, melodyTrack, smf, tempo, timeSig } from '../unit/midi/build-smf';

const BEAT = 60 / 84; // the empty song: 84 bpm, 4/4
const BAR = BEAT * 4;
const DRUM_TIMBRES = JSON.parse(readFileSync('src/app/music/drum-timbres.json', 'utf8')) as Record<
  string,
  unknown
>;

interface Mo {
  id: string;
  type: string;
  at: number;
  target?: unknown;
  songChord?: string;
  copy?: unknown;
  notes?: { pitch?: number; len: number; rest?: boolean }[];
}
interface Voice {
  id: string;
  part?: string;
  name?: string;
  timbre: string;
  pan: number;
  gain: number;
  range: [number, number];
  melody?: boolean;
}
interface PieceLike {
  moments: Mo[];
  voices: Voice[];
  timbres?: Record<string, unknown>;
  end: { at?: number };
}
type Pt = { x: number; y: number };
type Seg = { t0: number; t1: number; p0: number };
type Win = {
  __music: {
    newSong(tempo: boolean, kinds: string[]): void;
    hits(kind: string): { x: number; y: number; w: number; h: number; data: unknown }[];
    xy(t: number, y: number): Pt;
    rect(): { x: number; y: number; w: number; h: number };
    rows(): { id: string; y: number; h: number }[];
    layout(): { score: { w: number } };
    labels(): { row: string; y: number; text: string }[];
    selection(): { kind: string; id?: string; a?: number; b?: number; part?: string } | null;
    cam(): { start: number; window: number; fit: boolean };
    overview(): { x: number; y: number; w: number; h: number; duration: number; window: number };
    beatBar(part: string, bar: number): Pt;
  };
  __algorhythms: {
    store: {
      getState(): { piece: PieceLike; compiled: { voices: { segments: Seg[] }[] } };
    };
    editor: { state: { getState(): { undoLabel: string } } };
    actions: { loadPiece(p: unknown): void; seek(t: number): void };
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
const piece = (page: Page): Promise<PieceLike> =>
  page.evaluate(() => (window as unknown as Win).__algorhythms.store.getState().piece);
const undoLabel = (page: Page): Promise<string> =>
  page.evaluate(() => (window as unknown as Win).__algorhythms.editor.state.getState().undoLabel);
const hints = (page: Page) => page.getByTestId('music-hints');
const channel = (page: Page, part: string) => page.locator(`[data-part="${part}"].m-cname`).click();

async function newSong(page: Page, kinds: string[], bars?: number): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./?example=night-sleeper');
  await page.waitForFunction(() => (window as unknown as Win).__music?.layout().score.w > 0);
  await page.evaluate((k) => (window as unknown as Win).__music.newSong(true, k), kinds);
  await page.waitForFunction(
    (n) => document.querySelectorAll('.m-cname').length >= n,
    kinds.length,
  );
  await settle(page);
  if (bars) {
    await page.getByTestId('song-length-exact').fill(String(bars));
    await page.getByTestId('song-length-exact').press('Enter');
    await settle(page);
  }
}

/** The parts of the lines sounding at t. */
const sounding = (page: Page, t: number): Promise<string[]> =>
  page.evaluate((t) => {
    const s = (window as unknown as Win).__algorhythms.store.getState();
    return s.compiled.voices
      .map((v, i) => ({ v, i }))
      .filter(({ v }) => v.segments.some((g) => g.t0 <= t && t < g.t1 && Number.isFinite(g.p0)))
      .map(({ i }) => s.piece.voices[i]!.part ?? '');
  }, t);

/**
 * A start piece like F's, reduced and original: a 3-line Wash, one-line Tune and Low, a Kick,
 * a 2-line Clap and a Hat, no moments at all. `edit` changes it before it loads.
 */
async function bare(page: Page, edit?: string): Promise<void> {
  await newSong(page, ['pad']);
  await page.evaluate(
    ({ drums, edit }) => {
      const h = (window as unknown as Win).__algorhythms;
      const p = structuredClone(h.store.getState().piece);
      const v = (id: string, part: string, timbre: string): Voice => ({
        id,
        part,
        timbre,
        pan: 0,
        gain: 0.8,
        range: [40, 84],
      });
      p.timbres = { ...p.timbres, ...drums };
      p.voices = [
        v('a', 'Wash', 'choir'),
        v('b', 'Wash', 'choir'),
        v('c', 'Wash', 'choir'),
        v('d', 'Tune', 'flute'),
        v('e', 'Low', 'organ'),
        v('f', 'Kick', 'kick'),
        v('g', 'Clap', 'skin'),
        v('h', 'Clap', 'skin'),
        v('i', 'Hat', 'hat'),
      ];
      p.moments = [];
      if (edit) new Function('p', edit)(p);
      h.actions.loadPiece(p);
    },
    { drums: DRUM_TIMBRES, edit },
  );
  await page.waitForFunction(() => document.querySelectorAll('.m-cname').length >= 6);
  await settle(page);
}
async function plusSong(page: Page): Promise<void> {
  const h = (await M(page, (m) => m.hits('addChord'))).find((x) => x.data === 'song')!;
  await page.mouse.click(h.x, h.y);
  await settle(page);
}

test('N11: + on the Song strip in a piece with no chords sounds on the Wash', async ({ page }) => {
  await bare(page);
  await plusSong(page);
  const chords = (await piece(page)).moments.filter((m) => m.type === 'chord');
  expect(chords.map((m) => m.target)).toEqual([{ part: 'Wash' }]);
  expect((await sounding(page, 1)).sort()).toEqual(['Wash', 'Wash', 'Wash']);
  // a second + joins the strip; the Wash still plays it
  await plusSong(page);
  expect((await sounding(page, BAR + 0.5)).filter((x) => x === 'Wash')).toHaveLength(3);
  await channel(page, 'Wash');
  await expect(page.getByTestId('channel-chords-from')).toContainText('Song strip');
});

test('N11: with nothing following, the chord takes the free channels and the hint says so', async ({
  page,
}) => {
  await bare(page, `for (const v of p.voices) if (v.part === 'Wash') v.melody = true;`);
  await plusSong(page);
  await expect(hints(page)).toContainText('No channel followed the Song');
  await expect(hints(page)).toContainText('Tune, Low');
  expect((await sounding(page, 1)).sort()).toEqual(['Low', 'Tune']);
});

test('N12: Chords from → Song strip takes the Song chord already there', async ({ page }) => {
  // F3's state: a Song chord on every channel but these, the Wash set to None
  await bare(
    page,
    `for (const v of p.voices) if (v.part === 'Wash') v.melody = true;
     p.moments.push({ id: 'ch0001', type: 'chord', at: 0,
       target: { exceptParts: ['Wash', 'Tune', 'Low', 'Kick', 'Clap', 'Hat'] },
       notes: { kind: 'chord', symbol: 'vi' } });`,
  );
  expect(await sounding(page, 1)).toEqual([]);
  await channel(page, 'Wash');
  await page.getByTestId('channel-chords-from').getByRole('button', { name: 'Song strip' }).click();
  await settle(page);
  expect(await undoLabel(page)).toBe('Chords from');
  expect((await sounding(page, 1)).sort()).toEqual(['Wash', 'Wash', 'Wash']);
});

/** A small original tune whose file starts with an empty bar: the first note at bar 2 beat 4.5. */
function lateTune(): Buffer {
  const notes: [number | null, number][] = [
    [null, 7.5],
    [69, 0.5],
    [71, 1],
    [74, 1],
    [72, 2],
  ];
  const bytes = smf(1, 96, [
    [[0, ...tempo(84)], [0, ...timeSig(4, 4)], eot],
    melodyTrack(notes, 96, 0, 'Late'),
  ]);
  return Buffer.from(bytes);
}
const firstAt = (p: PieceLike, part: string): number =>
  Math.min(
    ...p.moments
      .filter((m) => m.type === 'tune' && !m.copy && (m.target as { part?: string })?.part === part)
      .map((m) => {
        let t = m.at;
        for (const n of m.notes ?? []) {
          if (!n.rest) return t;
          t += n.len;
        }
        return t;
      }),
  );

test('N13: Import MIDI keeps the file’s empty bars from the playhead’s bar', async ({ page }) => {
  await newSong(page, ['pad', 'lead'], 12);
  await channel(page, 'Lead');
  const file = { name: 'late.mid', mimeType: 'audio/midi', buffer: lateTune() };
  await page.getByTestId('midi-input').setInputFiles(file);
  await expect(hints(page)).toContainText('Imported 4 notes on Lead from bar 2:4.5');
  expect(firstAt(await piece(page), 'Lead') / BEAT).toBeCloseTo(7.5, 2);
  await page.getByTestId('music-board').focus();
  await page.keyboard.press('ControlOrMeta+z');
  await settle(page);
  // the playhead inside bar 3: the file's bar 1 goes to bar 3
  await page.evaluate(
    (t) => (window as unknown as Win).__algorhythms.actions.seek(t),
    2 * BAR + 1.5 * BEAT,
  );
  await channel(page, 'Lead');
  await page.getByTestId('midi-input').setInputFiles(file);
  await expect(hints(page)).toContainText('Imported 4 notes on Lead from bar 4:4.5');
  expect(firstAt(await piece(page), 'Lead') / BEAT).toBeCloseTo(15.5, 2);
  // I1's tune (no empty bars) with the playhead in bar 2: it starts at bar 2
  await page.keyboard.press('ControlOrMeta+z');
  await settle(page);
  await page.evaluate(
    (t) => (window as unknown as Win).__algorhythms.actions.seek(t),
    BAR + 2 * BEAT,
  );
  await channel(page, 'Lead');
  await page.getByTestId('midi-input').setInputFiles('tests/e2e/fixtures/i1-tune.mid');
  await expect(hints(page)).toContainText('Imported 7 notes on Lead from bar 2:1');
  expect(firstAt(await piece(page), 'Lead') / BEAT).toBeCloseTo(4, 2);
});

test('N14: a selected kit’s rows are 14 px; their names don’t overlap', async ({ page }) => {
  await newSong(page, ['drums']);
  const part = (await piece(page)).voices[0]!.part!;
  await channel(page, part);
  const beat = (await M(page, (m) => m.rows())).find((r) => r.id === 'beat')!;
  const cells = (await M(page, (m) => m.hits('drumCell'))).filter(
    (h) => (h.data as { bar: number }).bar === 0,
  );
  expect(cells.length).toBeGreaterThanOrEqual(3);
  for (const c of cells) expect(c.h).toBeGreaterThanOrEqual(14);
  // hits give their centres, page px; rows are board px
  const rect = await M(page, (m) => m.rect());
  for (const c of cells) expect(c.y + c.h / 2 - rect.y).toBeLessThanOrEqual(beat.y + beat.h + 1);
  // the gutter's names under the BEAT label: one per row, at least a row apart
  const names = (await M(page, (m) => m.labels()))
    .filter(
      (l) => l.row === 'gutter' && l.y > beat.y - rect.y + 12 && l.y < beat.y - rect.y + beat.h,
    )
    .map((l) => l.y)
    .sort((a, b) => a - b);
  expect(names.length).toBe(cells.length);
  for (let i = 1; i < names.length; i++)
    expect(names[i]! - names[i - 1]!).toBeGreaterThanOrEqual(12);
});

test('a melody moves by a bar: Shift-click Later, a typed At, Alt+Shift+arrows', async ({
  page,
}) => {
  await newSong(page, ['lead'], 12);
  await channel(page, 'Lead');
  await page.getByTestId('midi-input').setInputFiles('tests/e2e/fixtures/i1-tune.mid');
  await expect(hints(page)).toContainText('Imported 7 notes');
  const at = async () =>
    ((await piece(page)).moments.find((m) => m.type === 'tune' && !m.copy)!.at / BEAT).toFixed(2);
  expect(await at()).toBe('0.00');
  await page.getByTestId('tune-later').click({ modifiers: ['Shift'] });
  await settle(page);
  expect(await at()).toBe('4.00');
  await page.getByTestId('tune-later').click();
  await settle(page);
  expect(await at()).toBe('5.00');
  await page.getByTestId('tune-earlier').click({ modifiers: ['Shift'] });
  await settle(page);
  expect(await at()).toBe('1.00');
  const field = page.getByTestId('tune-at');
  await expect(field).toHaveValue('1:2');
  await field.fill('3:2.5');
  await field.press('Enter');
  await settle(page);
  expect(await at()).toBe('9.50');
  expect(await undoLabel(page)).toBe('Move melody');
  // the keys, on the selected melody
  await page.getByTestId('music-board').focus();
  await page.keyboard.press('Alt+Shift+ArrowRight');
  await settle(page);
  expect(await at()).toBe('13.50');
  await page.keyboard.press('Alt+ArrowLeft');
  await settle(page);
  expect(await at()).toBe('12.50');
  // the plain arrows still step into its notes
  await page.keyboard.press('ArrowRight');
  expect((await M(page, (m) => m.selection())) as { note?: number }).toMatchObject({ note: 0 });
});

/** A click with Shift held (`mouse.click` takes no modifiers). */
async function shiftClick(page: Page, x: number, y: number): Promise<void> {
  await page.keyboard.down('Shift');
  await page.mouse.click(x, y);
  await page.keyboard.up('Shift');
}

/** Centres the view at t by a press on the overview. */
async function viewAt(page: Page, t: number): Promise<void> {
  const o = await M(page, (m) => m.overview());
  const x = o.x + (t / o.duration) * o.w;
  await page.mouse.move(x, o.y + o.h / 2);
  await page.mouse.down();
  await page.mouse.up();
  await settle(page);
}

test('Shift-click extends a ruler span and BEAT bars past the view', async ({ page }) => {
  await newSong(page, ['pad', 'drums'], 18);
  // the song grew past the window it opened at (FIT): an 8-bar window
  for (let i = 0; i < 4 && (await page.getByTestId('music-window').textContent()) !== '8 bars'; i++)
    await page.getByTestId('music-window-in').click();
  await expect(page.getByTestId('music-window')).toHaveText('8 bars');
  expect((await M(page, (m) => m.cam())).fit).toBe(false);
  // `xy` maps through the last drawn frame: wait until the board has drawn the 8-bar window
  await page.waitForFunction(() => {
    const m = (window as unknown as Win).__music;
    return Math.abs(m.overview().window - m.cam().window) < 1e-6;
  });
  // a ruler span over bars 2–3, by a drag
  const r = await M(page, (m) => m.rect());
  const xy = (t: number) =>
    page.evaluate(([t, y]) => (window as unknown as Win).__music.xy(t!, y!), [t, 26]);
  const a = await xy(BAR);
  const b = await xy(3 * BAR);
  await page.mouse.move(a.x, r.y + 26);
  await page.mouse.down();
  await page.mouse.move(b.x, r.y + 26, { steps: 6 });
  await page.mouse.up();
  await settle(page);
  let sel = await M(page, (m) => m.selection());
  expect(sel?.kind).toBe('span');
  expect(sel!.a! / BAR).toBeCloseTo(1, 2);
  expect(sel!.b! / BAR).toBeCloseTo(3, 2);
  // the view moves to the song's end; Shift-click bar 16's line extends the span
  await viewAt(page, 14 * BAR);
  expect((await M(page, (m) => m.cam())).start).toBeGreaterThan(5 * BAR);
  const c = await xy(15 * BAR);
  await shiftClick(page, c.x, r.y + 26);
  await settle(page);
  sel = await M(page, (m) => m.selection());
  expect(sel?.kind).toBe('span');
  expect(sel!.a! / BAR).toBeCloseTo(1, 2);
  expect(sel!.b! / BAR).toBeCloseTo(15, 2);

  // BEAT bars: bar 2 picked at the start, then Shift-click bar 14 after the view moves
  const kit = (await piece(page)).voices.find((v) => v.part !== 'Pad')!.part!;
  await channel(page, kit);
  await viewAt(page, 0);
  const b2 = await page.evaluate(([k]) => (window as unknown as Win).__music.beatBar(k!, 2), [kit]);
  await page.mouse.click(b2.x, b2.y);
  await settle(page);
  await viewAt(page, 14 * BAR);
  const b14 = await page.evaluate(
    ([k]) => (window as unknown as Win).__music.beatBar(k!, 14),
    [kit],
  );
  await shiftClick(page, b14.x, b14.y);
  await settle(page);
  expect(await M(page, (m) => m.selection())).toMatchObject({
    kind: 'beat',
    part: kit,
    a: 1,
    b: 13,
  });
});
