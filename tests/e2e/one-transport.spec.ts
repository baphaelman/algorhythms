/**
 * One transport (phase 1 O1): the app's player is the only clock. Playing, then switching Music →
 * Poster → Video and back, never pauses or moves the playhead; Poster has the transport and a
 * playtime bar; Space toggles play everywhere, dialogs and number fields included, except while
 * typing in a text field.
 */

import { expect, test, type Page } from '@playwright/test';
import {
  backToMusic,
  openAudioExport,
  openPoster,
  seekPreview,
  switchMode,
  videoWorkspace,
  workspace,
} from './export-open';

const status = (page: Page) =>
  page.evaluate(() => window.__algorhythms!.store.getState().transport.status);
const seek = (page: Page, t: number) =>
  page.evaluate((at) => window.__algorhythms!.actions.seek(at), t);
/** The time readout in the top bar (every surface shows it), in seconds. */
const shownTime = async (page: Page): Promise<number> => {
  const m = /^(\d+):(\d+(?:\.\d+)?)/.exec(await page.getByTestId('time').innerText());
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};
const playing = async (page: Page) => expect.poll(() => status(page)).toBe('playing');
const notPlaying = async (page: Page) => expect.poll(() => status(page)).not.toBe('playing');

test.beforeEach(async ({ page }) => {
  await page.goto('./?example=tidewater-hymn');
  await expect(page.getByTestId('play')).toBeVisible();
});

test('switching Music → Poster → Video → Music while playing never pauses or jumps', async ({
  page,
}) => {
  await seek(page, 5);
  await page.getByTestId('play').click();
  await playing(page);
  let last = await shownTime(page);
  const keepsGoing = async () => {
    await playing(page);
    const t = await shownTime(page);
    // Never back to where the surface opened, never a jump forward.
    expect(t).toBeGreaterThanOrEqual(last - 0.1);
    expect(t).toBeLessThan(last + 15);
    last = t;
  };
  await openPoster(page);
  await keepsGoing();
  await switchMode(page, 'Video');
  await keepsGoing();
  // The video plays from the same time: its preview follows the player.
  await expect(page.getByTestId('preview-play')).toHaveAttribute('data-playing', 'true');
  await expect
    .poll(async () => Number(await page.getByTestId('preview-canvas').getAttribute('data-t')))
    .toBeGreaterThanOrEqual(last - 0.1);
  await switchMode(page, 'Poster');
  await keepsGoing();
  await switchMode(page, 'Video');
  await keepsGoing();
  await backToMusic(page);
  await keepsGoing();
});

test('play started in Video keeps playing in Music; paused stays paused', async ({ page }) => {
  await openPoster(page);
  await switchMode(page, 'Video');
  await seekPreview(page, 30);
  await page.getByTestId('preview-play').click();
  await playing(page);
  await backToMusic(page);
  await playing(page);
  expect(await shownTime(page)).toBeGreaterThanOrEqual(29.9);
  // Paused in Music: switching leaves it paused where it is.
  await page.getByTestId('play').click();
  await notPlaying(page);
  const at = await shownTime(page);
  await openPoster(page);
  await switchMode(page, 'Video');
  await notPlaying(page);
  await expect
    .poll(async () => Number(await page.getByTestId('preview-canvas').getAttribute('data-t')))
    .toBeCloseTo(at, 0);
  await backToMusic(page);
  expect(await shownTime(page)).toBeCloseTo(at, 0);
});

test('Poster has the transport: Play, the time and a timeline that seeks', async ({ page }) => {
  await openPoster(page);
  await expect(workspace(page)).toBeVisible();
  await page.getByTestId('play').click();
  await playing(page);
  await expect(page.getByTestId('play')).toHaveText('Pause');
  await page.getByTestId('play').click();
  await notPlaying(page);
  // A click on the timeline's ruler seeks the player (and the artboard's playhead follows it).
  // Firefox and WebKit deliver whole-pixel pointer positions (a pixel is ~0.2 s here), so the
  // click lands on the whole pixel nearest 40 s and the readout shows that pixel's time.
  const strip = page.getByTestId('poster-strip');
  await expect(strip).toBeVisible();
  const ruler = await page.evaluate(() => {
    const s = (
      window as unknown as {
        __strips: Record<string, { ax: { X: (t: number) => number; T: (x: number) => number } }>;
      }
    ).__strips.poster;
    const left = document
      .querySelector('[data-testid="poster-strip"] canvas')!
      .getBoundingClientRect().left;
    const x = Math.round(left + s.ax.X(40));
    return { x, t: s.ax.T(x - left) };
  });
  await page.mouse.click(ruler.x, (await strip.locator('canvas').boundingBox())!.y + 6);
  await expect.poll(() => shownTime(page)).toBeCloseTo(40, 0);
  expect(await shownTime(page)).toBe(Math.round(ruler.t * 10) / 10);
});

test('Space toggles in a dialog and a number field, not in a text field', async ({ page }) => {
  const space = async (on: 'playing' | 'paused') => {
    await page.keyboard.press('Space');
    if (on === 'playing') await playing(page);
    else await notPlaying(page);
  };
  // A modal dialog (Export audio): a focused switch keeps its state, Space plays and pauses.
  await openAudioExport(page);
  const close = page.getByTestId('export-close');
  await close.focus();
  await space('playing');
  await space('paused');
  await expect(page.getByRole('dialog', { name: 'Export audio' })).toBeVisible();
  await close.click();

  // A number field (the poster's X of a selected text box) takes no spaces: Space plays.
  await openPoster(page);
  await page.evaluate(() =>
    (
      window.__algorhythms as unknown as { posterWorkspace: { setState(s: object): void } }
    ).posterWorkspace.setState({ selected: { kind: 'text', id: 'title' } }),
  );
  const x = page.getByTestId('sel-x');
  await x.focus();
  const before = await x.inputValue();
  await space('playing');
  await space('paused');
  expect(await x.inputValue()).toBe(before);

  // A text field types the space.
  const text = page.getByTestId('sel-text');
  const was = await text.inputValue();
  await text.focus();
  await page.keyboard.type('a b');
  await expect(text).toHaveValue(/a b/);
  await notPlaying(page);
  await text.fill(was);

  // The Video workspace: Space plays the video (and the music).
  await switchMode(page, 'Video');
  await expect(videoWorkspace(page)).toBeVisible();
  await page.getByTestId('preview-play').focus();
  await space('playing');
  await expect(page.getByTestId('preview-play')).toHaveAttribute('data-playing', 'true');
  await space('paused');
});
