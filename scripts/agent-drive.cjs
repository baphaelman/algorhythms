// Drives the real app's Music editor in headless, muted Chromium, one batch of steps at a time
// (the app's counterpart of prototype/line-editor/drive.cjs, for agent runs and specs).
//
//   node scripts/agent-drive.cjs <run-dir> <steps.cjs> [--build] [--size 1440x900] [--light] [--stop]
//
// Serves a production build (dist-f, built when missing or with --build) with `vite preview` on
// port 4210 (AGENT_PORT to change it), started in the background when nothing answers there and
// left running for the next call (--stop kills it after the run). Each call:
//   1. opens <run-dir>/piece.algorhythms.json through Menu's file input, like a person opening a file;
//   2. runs the steps file;
//   3. saves the piece back to piece.algorhythms.json, a screenshot to <run-dir>/shots/, the
//      person-actions to <run-dir>/actions.log, and prints a short state.
// A steps file exports one async function:
//
//   module.exports = async (page, ed) => {
//     await ed.click(await ed.where('chordAt', 'Song', 1));   // window.__music says where things are
//     await ed.btn('Bm');                                     // a panel button by its name
//     await ed.key('ArrowRight');
//     await ed.shot('first-chord');
//   };
//
// Steps use only what a person has: mouse, keyboard, the panel's controls. `ed.where` asks
// window.__music (src/app/ui/music/hooks.ts) for page points; `ed.t(bar, beat)` turns a bar
// (1-based, as the ruler shows it) and beat (1-based) into seconds for those hooks. Never build the
// song through the store or the JSON: the store is only read, for the state and the save.
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn, execFileSync } = require('child_process');
const root = path.resolve(__dirname, '..');
const { chromium } = require(path.join(root, 'node_modules/@playwright/test'));

const PORT = Number(process.env.AGENT_PORT ?? 4210);
const OUT = process.env.AGENT_OUT ?? 'dist-f';
const BASE = process.env.ALGORHYTHMS_BASE ?? '/algorhythms/';
const APP_URL = `http://localhost:${PORT}${BASE}`;

const up = () =>
  new Promise((res) => {
    const r = http.get(APP_URL, (x) => {
      x.resume();
      res(x.statusCode === 200);
    });
    r.on('error', () => res(false));
    r.setTimeout(1500, () => {
      r.destroy();
      res(false);
    });
  });

async function serve(build) {
  if (build || !fs.existsSync(path.join(root, OUT, 'index.html'))) {
    execFileSync('pnpm', ['exec', 'vite', 'build', '--outDir', OUT], {
      cwd: root,
      stdio: 'ignore',
    });
  }
  if (await up()) return null;
  const log = fs.openSync(path.join(root, OUT, '.preview.log'), 'a');
  const child = spawn(
    'pnpm',
    ['exec', 'vite', 'preview', '--outDir', OUT, '--port', String(PORT), '--strictPort'],
    { cwd: root, detached: true, stdio: ['ignore', log, log] },
  );
  child.unref();
  fs.writeFileSync(path.join(root, OUT, '.preview.pid'), String(child.pid));
  for (let i = 0; i < 60; i++) {
    if (await up()) return child.pid;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('vite preview did not answer on ' + APP_URL);
}

(async () => {
  const args = process.argv.slice(2);
  const runDir = path.resolve(args[0] || '');
  const stepsFile = args[1];
  if (!args[0] || !stepsFile) {
    console.error(
      'usage: node scripts/agent-drive.cjs <run-dir> <steps.cjs> [--build] [--size WxH] [--light] [--stop]',
    );
    process.exit(2);
  }
  const opt = (f) => args.includes(f);
  const [width, height] = opt('--size')
    ? args[args.indexOf('--size') + 1].split('x').map(Number)
    : [1440, 900];
  await serve(opt('--build'));

  const shotsDir = path.join(runDir, 'shots');
  fs.mkdirSync(shotsDir, { recursive: true });
  let n = fs.readdirSync(shotsDir).filter((f) => f.endsWith('.png')).length;
  const pieceFile = path.join(runDir, 'piece.algorhythms.json');

  // Never play audio out loud: headless and muted.
  const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] });
  const page = await browser.newPage({
    viewport: { width, height },
    colorScheme: opt('--light') ? 'light' : 'dark',
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push('page error: ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push('console: ' + m.text());
  });
  await page.goto(APP_URL);
  await page.waitForFunction(() => window.__algorhythms?.store);

  // Open the run's piece like a person: Menu's file input. Then make sure the Music screen shows.
  if (fs.existsSync(pieceFile)) {
    await page.setInputFiles('[data-testid="file-input"]', pieceFile);
    await page.waitForTimeout(400);
  }
  const toMusic = page.getByRole('button', { name: /^music$/i }).first();
  if (
    !(await page
      .locator('[data-testid="music-board"]')
      .isVisible()
      .catch(() => false))
  ) {
    if (await toMusic.isVisible().catch(() => false)) await toMusic.click();
    else {
      const edit = page.getByRole('button', { name: /edit/i }).first();
      if (await edit.isVisible().catch(() => false)) await edit.click();
    }
  }
  await page.waitForFunction(() => window.__music, null, { timeout: 10000 });
  await page.waitForTimeout(300);

  const actions = [];
  const act = (what) => actions.push(what);
  const pause = (ms) => page.waitForTimeout(ms ?? 80);
  const bpm = () =>
    page.evaluate(() => window.__algorhythms.store.getState().piece.view.gridBpm ?? 0);
  const ed = {
    /** window.__music[name](...args): a page point or a layout fact. */
    where: (name, ...a) => page.evaluate(([f, x]) => window.__music[f](...x), [name, a]),
    /** Seconds at bar (1-based, as the ruler numbers it) and beat (1-based; 3.5 = the and of 3). */
    t: async (bar, beat = 1) => {
      const b = 60 / (await bpm());
      return ((bar - 1) * 4 + (beat - 1)) * b;
    },
    /** A point on the score at bar:beat and a MIDI pitch. */
    at: async (bar, beat, pitch) => ed.where('at', await ed.t(bar, beat), pitch),
    state: () => page.evaluate(stateOf),
    /** Click a point {x, y} or a Playwright selector. */
    click: async (target, opts = {}) => {
      act('click ' + (typeof target === 'string' ? target : `${target.x},${target.y}`));
      if (typeof target === 'string') await page.click(target, opts);
      else await page.mouse.click(target.x, target.y, opts);
      await pause();
    },
    /** A button by its accessible name (string: exact; RegExp), optionally inside a selector. */
    btn: async (name, within) => {
      act('click "' + name + '"');
      const scope = within ? page.locator(within) : page;
      await scope
        .getByRole('button', { name, exact: typeof name === 'string' })
        .first()
        .click();
      await pause();
    },
    dblclick: async (p) => {
      act(`dblclick ${p.x},${p.y}`);
      await page.mouse.dblclick(p.x, p.y);
      await pause();
    },
    /** Press, move through the points, release. */
    drag: async (points, { steps = 6, alt = false, shift = false, meta = false } = {}) => {
      act(`drag ${points.length} pts${alt ? ' alt' : ''}${shift ? ' shift' : ''}`);
      if (alt) await page.keyboard.down('Alt');
      if (shift) await page.keyboard.down('Shift');
      if (meta) await page.keyboard.down('Meta');
      await page.mouse.move(points[0].x, points[0].y);
      await page.mouse.down();
      for (const p of points.slice(1)) await page.mouse.move(p.x, p.y, { steps });
      await page.mouse.up();
      if (meta) await page.keyboard.up('Meta');
      if (shift) await page.keyboard.up('Shift');
      if (alt) await page.keyboard.up('Alt');
      await pause();
    },
    wheel: async (p, dy, { dx = 0, meta = false } = {}) => {
      act('wheel');
      await page.mouse.move(p.x, p.y);
      if (meta) await page.keyboard.down('Meta');
      await page.mouse.wheel(dx, dy);
      if (meta) await page.keyboard.up('Meta');
      await pause();
    },
    key: async (k, times = 1) => {
      for (let i = 0; i < times; i++) {
        act('key ' + k);
        await page.keyboard.press(k);
      }
      await pause();
    },
    /** Fill a field and press Enter (one action per field). */
    type: async (selector, text) => {
      act(`type ${selector} "${text}"`);
      await page.fill(selector, text);
      await page.press(selector, 'Enter');
      await pause();
    },
    pick: async (selector, value) => {
      act(`pick ${selector} ${value}`);
      await page.selectOption(selector, value);
      await pause(150);
    },
    /** Visible text of a selector (reading, not an action). */
    text: (selector) =>
      page
        .locator(selector)
        .first()
        .innerText()
        .catch(() => ''),
    shot: async (label) => {
      n++;
      const f = path.join(shotsDir, `${String(n).padStart(3, '0')}-${label}.png`);
      await page.screenshot({ path: f });
      return f;
    },
    /** Mark a step in actions.log (not an action). */
    note: (s) => actions.push('# ' + s),
    pause,
  };

  const steps = require(path.resolve(stepsFile));
  const t0 = Date.now();
  let failed = null;
  try {
    await steps(page, ed);
  } catch (e) {
    failed = e;
  }
  const wall = (Date.now() - t0) / 1000;

  const json = await page.evaluate(() =>
    JSON.stringify(window.__algorhythms.store.getState().piece, null, 1),
  );
  fs.writeFileSync(pieceFile, json);
  const last = await ed.shot(failed ? 'failed' : 'end');
  const count = actions.filter((a) => !a.startsWith('#')).length;
  fs.appendFileSync(
    path.join(runDir, 'actions.log'),
    `\n## ${new Date().toISOString()} ${path.basename(stepsFile)} (${count} actions, ${wall.toFixed(1)} s)\n` +
      actions.join('\n') +
      '\n',
  );
  console.log(await ed.state());
  console.log(`\n${count} actions · saved ${pieceFile}\nscreenshot ${last}`);
  if (errors.length) console.log('\nPAGE ERRORS\n' + errors.join('\n'));
  await browser.close();
  if (opt('--stop')) {
    const pidFile = path.join(root, OUT, '.preview.pid');
    if (fs.existsSync(pidFile)) {
      try {
        process.kill(-Number(fs.readFileSync(pidFile, 'utf8')));
      } catch {
        // already gone
      }
      fs.rmSync(pidFile);
    }
  }
  if (failed) {
    console.error('\nSTEP FAILED: ' + (failed.stack || failed));
    process.exit(1);
  }
})();

/** In the page: a short state of the piece and the editor (read only). */
function stateOf() {
  const st = window.__algorhythms.store.getState();
  const p = st.piece;
  const bpm = p.view.gridBpm;
  const bb = (t) => {
    if (!bpm) return t.toFixed(2) + 's';
    const beats = t / (60 / bpm);
    const bar = Math.floor(beats / (p.view.meter ?? 4)) + 1;
    const beat = beats - (bar - 1) * (p.view.meter ?? 4) + 1;
    return `${bar}:${Math.round(beat * 100) / 100}`;
  };
  const tgt = (m) => {
    const t = m.target;
    if (!t) return 'all';
    if (t.part) return t.part;
    if (t.parts) return t.parts.join('+');
    if (t.voices) return 'v:' + t.voices.join('+');
    return JSON.stringify(t).slice(0, 30);
  };
  const what = (m) => {
    switch (m.type) {
      case 'chord':
        return m.notes.kind === 'chord'
          ? m.notes.symbol
          : m.notes.kind === 'pitches'
            ? 'p' + m.notes.pitches.join(',')
            : m.notes.kind;
      case 'tune':
        return `${m.notes.length} notes`;
      case 'pulse':
        return `${m.pattern.length} steps until ${bb(m.until)}`;
      case 'level':
        return `→${m.gain} over ${m.over}`;
      case 'shift':
        return `${m.by}${m.unit === 'semitones' ? 'st' : ''}`;
      default:
        return '';
    }
  };
  const byPart = {};
  for (const m of p.moments) {
    if (m.drums && m.type === 'pulse') continue;
    const k = tgt(m);
    (byPart[k] ??= []).push(
      `${m.type}@${bb(m.at)} ${what(m)}${m.copy ? ' (copy)' : ''}${m.label ? ' "' + m.label + '"' : ''}`,
    );
  }
  const lines = [];
  lines.push(
    `"${p.meta.title}" ${p.key.tonic} ${p.key.scale} · ${bpm ?? '-'} bpm · end ${bb(p.end?.at ?? 0)} (${(p.end?.at ?? 0).toFixed(2)} s) · ${p.voices.length} lines · ${p.moments.length} moments`,
  );
  for (const [k, v] of Object.entries(byPart)) {
    const head = v.slice(0, 14).join(' | ');
    lines.push(`  ${k}: ${head}${v.length > 14 ? ` … (+${v.length - 14})` : ''}`);
  }
  if (p.drums)
    for (const [k, d] of Object.entries(p.drums))
      lines.push(
        `  drums ${k}: patterns ${Object.keys(d.patterns).join(',')} bars ${d.bars.map((b) => b ?? '-').join('')}`,
      );
  const txt = (s) =>
    document.querySelector(s)?.innerText.replace(/\s+/g, ' ').trim().slice(0, 300) ?? '';
  lines.push('sel: ' + JSON.stringify(window.__music?.selection() ?? null).slice(0, 200));
  lines.push('crumbs: ' + txt('[data-testid="music-crumbs"]'));
  lines.push('panel: ' + txt('[data-testid="music-panel"]'));
  lines.push('hint: ' + txt('[data-testid="music-hints"]'));
  return lines.join('\n');
}
