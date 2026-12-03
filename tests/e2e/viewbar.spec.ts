/**
 * Compact view bar (build-log "Compact view bar"): Add + Next on one row and the view controls on
 * a second at 1280 px (≤ 3 rows at 1024); Lines, Theme, HUD and Hover sound live in the "View ▾"
 * popover. Chromium only (layout).
 */

import { expect, test, type Page } from '@playwright/test';
import './app-hook';

test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium is enough here');

async function open(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('./?example=kite-day');
  await expect(page.getByTestId('time')).toHaveText(/\d\d:\d\d\.\d/);
}

const barHeight = (page: Page) =>
  page.locator('.viewbar').evaluate((e) => e.getBoundingClientRect().height);

for (const [w, h, max] of [
  [1280, 800, 100],
  [1024, 768, 140],
] as const) {
  test(`${w}×${h}: the bar is at most ${max} px tall and the page does not scroll`, async ({
    page,
  }) => {
    await open(page, w, h);
    expect(await barHeight(page)).toBeLessThanOrEqual(max);
    const bar = (await page.locator('.viewbar').boundingBox())!;
    // Every control stays inside the bar and the window.
    for (const id of ['palette', 'suggestions', 'zoom-fit', 'voices-toggle', 'sound-toggle']) {
      const b = (await page.getByTestId(id).boundingBox())!;
      expect(b.y, id).toBeGreaterThanOrEqual(bar.y - 1);
      expect(b.y + b.height, id).toBeLessThanOrEqual(bar.y + bar.height + 1);
      expect(b.x + b.width, id).toBeLessThanOrEqual(w);
    }
    await page.getByTestId('voices-toggle').click();
    await expect(page.locator('.voices-drawer')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(h);
  });
}

test('1280×800: Add and Next share a row; all suggestions show whole', async ({ page }) => {
  await open(page, 1280, 800);
  const a = (await page.getByTestId('palette').boundingBox())!;
  const n = (await page.getByTestId('suggestions').boundingBox())!;
  expect(Math.abs(a.y - n.y)).toBeLessThan(4);
  expect(n.x).toBeGreaterThanOrEqual(a.x + a.width);
  const hidden = () =>
    page.getByTestId('suggestions').evaluate((s) => {
      const r = s.getBoundingClientRect();
      return [...s.querySelectorAll('button')].filter(
        (b) => b.getBoundingClientRect().bottom > r.bottom,
      ).length;
    });
  expect(await hidden()).toBe(0);
  // Wider fonts (Linux CI's fallback sans is wider than macOS's) still fit: Verdana, or DejaVu
  // Sans where Verdana is missing, is ~12 % wider than the system face.
  await page.addStyleTag({
    content: `.suggestions button { font-family: Verdana, 'DejaVu Sans', sans-serif !important }`,
  });
  expect(await hidden()).toBe(0);
});

for (const w of [1280, 1920]) {
  test(`${w} px: Add and Next fill the editor column (PLAN §11.2), every card whole`, async ({
    page,
  }) => {
    await open(page, w, 900);
    const g = await page.locator('.viewbar').evaluate((bar) => {
      const r = (q: string) => document.querySelector(q)!.getBoundingClientRect();
      const add = r('[data-testid="palette"]');
      const next = r('[data-testid="suggestions"]');
      const stage = r('.stage');
      const lane = r('.timeline .slot.lane');
      const cards = [...bar.querySelectorAll<HTMLElement>('[data-testid="suggestions"] button')];
      const cut = (): number =>
        cards.filter((c) => {
          const b = c.getBoundingClientRect();
          return b.bottom > next.bottom || b.right > next.right || c.scrollWidth > c.clientWidth;
        }).length;
      return {
        // Left and right edges against the score's and the lane's (not the window's).
        edges: [
          add.left - stage.left,
          add.left - lane.left,
          next.right - stage.right,
          next.right - lane.right,
        ],
        sameRow: Math.abs(add.top - next.top),
        fill: (add.width + next.width) / stage.width,
        cut: cut(),
        cards: cards.length,
        font: parseFloat(getComputedStyle(cards[0]!).fontSize),
      };
    });
    expect(g.cards).toBeGreaterThan(0);
    for (const d of g.edges) expect(Math.abs(d)).toBeLessThanOrEqual(2);
    expect(g.sameRow).toBeLessThan(4);
    expect(g.fill).toBeGreaterThanOrEqual(0.98);
    expect(g.cut).toBe(0);
    // Compact at 1280 (the column is 944 px), growing with it.
    expect(g.font).toBeGreaterThanOrEqual(w >= 1920 ? 14 : 11);
  });
}

for (const w of [1440, 1200, 900]) {
  test(`${w} px: Next is narrow and Add takes the room; no overflow, no card clipped`, async ({
    page,
  }) => {
    await open(page, w, 900);
    const g = await page.locator('.viewbar').evaluate((bar) => {
      const r = (q: string) => document.querySelector(q)!.getBoundingClientRect();
      const add = r('[data-testid="palette"]');
      const next = r('[data-testid="suggestions"]');
      const cut = (q: string, box: DOMRect): number =>
        [...bar.querySelectorAll<HTMLElement>(q)].filter((c) => {
          const b = c.getBoundingClientRect();
          return (
            b.bottom > box.bottom || b.right > box.right + 0.5 || c.scrollWidth > c.clientWidth
          );
        }).length;
      return {
        sameRow: Math.abs(add.top - next.top) < 4,
        add: add.width,
        next: next.width,
        cut:
          cut('[data-testid="suggestions"] button', next) +
          cut('[data-testid="palette"] button', add),
        cards: bar.querySelectorAll('[data-testid="suggestions"] button').length,
        scroll: document.documentElement.scrollWidth,
      };
    });
    expect(g.cards).toBeGreaterThan(0);
    expect(g.cut).toBe(0);
    expect(g.scroll).toBeLessThanOrEqual(w);
    if (w >= 1200) expect(g.sameRow).toBe(true);
    // Add takes the room left over (at 1200 px there is none to spare).
    if (w >= 1440) expect(g.add).toBeGreaterThan(g.next);
  });
}

test('View popover: opens, toggles theme and HUD, closes on Escape and outside press', async ({
  page,
}) => {
  await open(page, 1280, 800);
  const button = page.getByTestId('view-options');
  const panel = page.getByTestId('view-options-panel');
  await expect(panel).toBeHidden();
  await expect(page.getByTestId('hud-toggle')).toBeHidden();

  // Keyboard: Enter opens, Tab reaches the panel's controls.
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expect(panel).toBeVisible();
  // The panel opens upward and stays inside the window.
  const pb = (await panel.boundingBox())!;
  expect(pb.y).toBeGreaterThanOrEqual(0);
  expect(pb.x + pb.width).toBeLessThanOrEqual(1280);
  await page.keyboard.press('Tab');
  await expect(panel.locator('[data-color="ink"]')).toBeFocused();

  await panel.getByRole('button', { name: 'Dark', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const hud = page.getByTestId('hud-toggle');
  const before = await hud.getAttribute('aria-pressed');
  await hud.click();
  await expect(hud).not.toHaveAttribute('aria-pressed', before!);
  expect(await page.evaluate(() => window.__algorhythms!.store.getState().view.hud)).toBe(
    before !== 'true',
  );

  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(button).toBeFocused();
  // A press outside closes it.
  await button.click();
  await expect(panel).toBeVisible();
  await page.locator('.stage canvas').click({ position: { x: 40, y: 40 } });
  await expect(panel).toBeHidden();
});

test('phase 1 cuts: no zoom buttons or slider, Camera, Typing, Keep lines in order or "?"', async ({
  page,
}) => {
  await open(page, 1280, 800);
  for (const id of [
    'zoom-in',
    'zoom-out',
    'window-slider',
    'camera-path-toggle',
    'typing-toggle',
    'keep-order-toggle',
    'view-help',
  ])
    await expect(page.getByTestId(id), id).toHaveCount(0);
  await expect(page.getByTestId('zoom-fit')).toBeVisible();
  await expect(page.getByTestId('voices-toggle')).toHaveText('Channels');
  await page.getByTestId('view-options').click();
  await expect(page.getByTestId('hover-sound-toggle')).toBeVisible();
});

test('390 px wide: the bar wraps without horizontal scroll', async ({ page }) => {
  await open(page, 390, 844);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByTestId('view-options').click();
  const pb = (await page.getByTestId('view-options-panel').boundingBox())!;
  expect(pb.x).toBeGreaterThanOrEqual(0);
  expect(pb.x + pb.width).toBeLessThanOrEqual(390);
});
