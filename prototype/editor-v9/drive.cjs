// Drives editor v9 in headless, muted Chromium, one batch of steps at a time.
//
//   node prototype/editor-v9/drive.cjs <run-dir> <steps.cjs> [--light] [--size 1440x900]
//
// Opens index.html, loads <run-dir>/song.json if it exists (your song so far), runs the steps file,
// then saves the song back to <run-dir>/song.json, a screenshot to <run-dir>/shots/, and prints the
// song's state. A steps file exports one async function:
//
//   module.exports = async (page, ed) => {
//     await ed.song('new');                              // start a new empty song (first run only)
//     await ed.click(await ed.where('chordAt', 'Song', 1));
//     await ed.click('.anygrid button[data-root="0"][data-q="m"]');
//     await ed.shot('first-chord');
//   };
//
// The song is a real .algorhythms.json piece. --song <id> opens a bundled song instead of song.json.
//
// ed.where(name, ...args) asks window.__editor for a point to click (see index.html, "hooks for agents").
// Use the page like a person: mouse, keyboard, buttons. The hooks only say where things are.
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '../..');
const { chromium } = require(path.join(root, 'node_modules/@playwright/test'));

(async () => {
  const args = process.argv.slice(2);
  const runDir = path.resolve(args[0] || ''), stepsFile = args[1];
  if (!args[0] || !stepsFile) { console.error('usage: node drive.cjs <run-dir> <steps.cjs> [--light] [--size WxH]'); process.exit(2); }
  const light = args.includes('--light');
  const songId = args.includes('--song') ? args[args.indexOf('--song') + 1] : null;
  const sizeArg = args[args.indexOf('--size') + 1];
  const [width, height] = args.includes('--size') ? sizeArg.split('x').map(Number) : [1440, 900];
  const shotsDir = path.join(runDir, 'shots');
  fs.mkdirSync(shotsDir, { recursive: true });
  let n = fs.readdirSync(shotsDir).filter(f => f.endsWith('.png')).length;

  // Never play audio out loud: headless and muted.
  const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] });
  const page = await browser.newPage({ viewport: { width, height }, colorScheme: light ? 'light' : 'dark' });
  const errors = [];
  page.on('pageerror', e => errors.push('page error: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto('file://' + path.join(__dirname, 'index.html'));
  await page.waitForFunction(() => window.__editor);

  const songFile = path.join(runDir, 'song.json');
  if (songId) await page.evaluate(id => { const s = document.querySelector('#song-pick'); s.value = String(window.__editor.songs().indexOf(id)); s.dispatchEvent(new Event('change')); }, songId);
  else if (fs.existsSync(songFile)) {
    const r = await page.evaluate(t => window.__editor.importSong(t), fs.readFileSync(songFile, 'utf8'));
    if (r !== true) throw new Error('Could not load ' + songFile + ': ' + r);
  }

  const pause = ms => page.waitForTimeout(ms ?? 80);
  const ed = {
    where: (name, ...a) => page.evaluate(([f, x]) => window.__editor[f](...x), [name, a]),
    state: () => page.evaluate(() => window.__editor.state()),
    // click a point {x, y} or a CSS selector
    click: async (target, opts = {}) => {
      if (typeof target === 'string') await page.click(target, opts);
      else await page.mouse.click(target.x, target.y, opts);
      await pause();
    },
    dblclick: async p => { await page.mouse.dblclick(p.x, p.y); await pause(); },
    // press, move through the points, release (draw a melody, drag a note or a chord edge)
    drag: async (points, { steps = 6, alt = false, shift = false } = {}) => {
      if (alt) await page.keyboard.down('Alt');
      if (shift) await page.keyboard.down('Shift');
      await page.mouse.move(points[0].x, points[0].y);
      await page.mouse.down();
      for (const p of points.slice(1)) await page.mouse.move(p.x, p.y, { steps });
      await page.mouse.up();
      if (shift) await page.keyboard.up('Shift');
      if (alt) await page.keyboard.up('Alt');
      await pause();
    },
    // wheel over a point: scrolls the score when zoomed in; with meta, zooms around the point
    wheel: async (p, dy, { dx = 0, meta = false } = {}) => {
      await page.mouse.move(p.x, p.y);
      if (meta) await page.keyboard.down('Meta');
      await page.mouse.wheel(dx, dy);
      if (meta) await page.keyboard.up('Meta');
      await pause();
    },
    key: async (k, times = 1) => { for (let i = 0; i < times; i++) await page.keyboard.press(k); await pause(); },
    type: async (selector, text) => { await page.fill(selector, text); await page.press(selector, 'Enter'); await pause(); },
    pick: async (selector, value) => { await page.selectOption(selector, value); await pause(150); },
    song: async id => { await page.evaluate(x => { const s = document.querySelector('#song-pick'); s.value = String(window.__editor.songs().indexOf(x)); s.dispatchEvent(new Event('change')); }, id); await pause(150); },
    shot: async label => { n++; const f = path.join(shotsDir, `${String(n).padStart(3, '0')}-${label}.png`); await page.screenshot({ path: f }); return f; },
    pause,
  };

  const steps = require(path.resolve(stepsFile));
  let failed = null;
  try { await steps(page, ed); } catch (e) { failed = e; }

  fs.writeFileSync(songFile, await page.evaluate(() => window.__editor.exportSong()));
  const last = await ed.shot(failed ? 'failed' : 'end');
  console.log(await ed.state());
  console.log('\nsaved ' + songFile + '\nscreenshot ' + last);
  if (errors.length) console.log('\nPAGE ERRORS (prototype bugs: note them in your report)\n' + errors.join('\n'));
  await browser.close();
  if (failed) { console.error('\nSTEP FAILED: ' + (failed.stack || failed)); process.exit(1); }
})();
