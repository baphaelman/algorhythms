// Layout and pictures: no page scroll on desktop; the score's share of the window (≥ 50% at 1440×900,
// ≥ 40% at 1280×720, panel open); no DOM text overflowing its box and no overlapping items in the top
// bar, hint line and gutter; canvas labels only where they fit (from the drawing code's own
// measurements); screenshots at three sizes; Night Sleeper's score next to the app's own drawScore
// render of it (same size, same tokens), with a pixel diff.
// node prototype/editor-v9/checks/layout.cjs <out-dir>
const fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '../../..');
const { chromium } = require(path.join(root, 'node_modules/@playwright/test'));
// In the page: the score's share of the window, DOM text that overflows its box, overlapping items
// in the chrome, and canvas labels outside their box or over each other.
const CHECK = (scr) => {
  const problems = [];
  const vis = (el) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden' && cs.clipPath === 'none'; };
  const sel = scr === 'music' ? ['.top', '#w-music .under', '#parts', '#panel'] : scr === 'poster' ? ['.top', '#w-poster .under', '#p-layers', '#p-panel'] : ['.top', '#w-video .under', '#v-layers', '#v-panel'];
  for (const s of sel) {
    const root = document.querySelector(s);
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (!vis(el) || getComputedStyle(el).display === 'inline' || el.tagName === 'INPUT' || el.tagName === 'SELECT') continue;
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      const scroller = ['auto', 'scroll'].includes(getComputedStyle(el).overflowX);
      if ((own || el === root) && !scroller && el.scrollWidth > el.clientWidth + 1) problems.push(`text overflows in ${s}: <${el.tagName.toLowerCase()} class="${el.className}"> "${el.textContent.trim().slice(0, 40)}" ${el.scrollWidth} > ${el.clientWidth}`);
    }
  }
  // one line each: the top bar and the hint line
  const top = document.querySelector('.top').getBoundingClientRect();
  if (top.height > 36) problems.push(`top bar wraps: ${top.height}px`);
  const hint = document.querySelector(sel[1] + ' .hints');
  if (hint.getBoundingClientRect().height > 20) problems.push('hint line wraps');
  // no overlapping items in the top bar, the hint line and the gutter
  const items = [...document.querySelectorAll(`.top button, .top select, .top .readout, ${sel[1]} > *, ${sel[1]} button, ${sel[1]} select, ${sel[2]} .trk, ${sel[2]} .trk > *, ${sel[2]} .lrow, ${sel[2]} .addpart`)].filter(vis);
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i], b = items[j];
    if (a.contains(b) || b.contains(a)) continue;
    const p = a.getBoundingClientRect(), q = b.getBoundingClientRect();
    const ox = Math.min(p.right, q.right) - Math.max(p.left, q.left), oy = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
    if (ox > 1.5 && oy > 1.5) problems.push(`overlap: "${a.textContent.trim().slice(0, 20)}" and "${b.textContent.trim().slice(0, 20)}"`);
  }
  // canvas labels: inside their box, none over another on the same row
  for (const c of scr === 'music' ? ['board'] : [scr === 'poster' ? 'p-strip' : 'v-strip']) {
    const ls = window.__editor.labels(c);
    for (const l of ls) if (l.x < l.x0 - 0.5 || l.x + l.w > l.x1 + 0.5) problems.push(`${c} label "${l.text}" outside its box`);
    for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) {
      const a = ls[i], b = ls[j];
      if (Math.abs(a.y - b.y) < 6 && Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.5) problems.push(`${c} labels overlap: "${a.text}" and "${b.text}"`);
    }
    if (!ls.length) problems.push(`${c}: no labels drawn`);
  }
  const v = window.__editor.view();
  const st = scr === 'poster' ? document.getElementById('p-stage') : scr === 'video' ? document.getElementById('vcanvas') : null;
  return { problems, score: ((v.width - v.gutter) * v.scoreHeight) / (innerWidth * innerHeight) * 100, stage: st ? `${Math.round(st.getBoundingClientRect().width)}×${Math.round(st.getBoundingClientRect().height)}` : '' };
};

(async () => {
  const out = path.resolve(process.argv[2] || 'v8-layout'); fs.mkdirSync(out, { recursive: true });
  const code = await (async () => { const { bundle } = await import(path.join(__dirname, '../bundle.mjs')); return bundle('checks/app-render.ts', 'iife'); })();
  const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] });
  const errors = [], area = []; let ok = true;
  for (const [w, h, scheme] of [[1440, 900, 'dark'], [1280, 720, 'light'], [400, 860, 'dark']]) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, colorScheme: scheme });
    page.on('pageerror', e => errors.push(`${w}: ${e.message}`));
    page.on('console', m => { if (m.type() === 'error') errors.push(`${w}: ${m.text()}`); });
    await page.goto('file://' + path.join(__dirname, '../index.html'));
    await page.waitForFunction(() => window.__editor);
    for (const id of ['night-sleeper', 'late-bloom', 'crease', 'switchyard', 'harbour-lights']) {
      await page.evaluate(x => { window.__editor.screen('music'); const s = document.querySelector('#song-pick'); s.value = String(window.__editor.songs().indexOf(x)); s.dispatchEvent(new Event('change')); }, id);
      await page.waitForTimeout(150);
      // all three screens for every song
      for (const scr of ['music', 'poster', 'video']) {
        await page.evaluate(([x, t]) => { window.__editor.screen(x); window.__editor.setTime(t); }, [scr, scr === 'video' ? 40 : 0]);
        await page.waitForTimeout(150);
        const dh = await page.evaluate(() => document.documentElement.scrollHeight);
        if (w > 980 && dh !== h) { ok = false; console.log(`FAIL ${w}x${h} ${scr}: document height ${dh}`); }
        const fail = (m) => { ok = false; console.log(`FAIL ${id} ${scr} ${w}x${h}: ${m}`); };
        if (w > 980) {
          const r = await page.evaluate(CHECK, scr);
          for (const m of r.problems) fail(m);
          if (scr === 'music') {
            const need = w >= 1440 ? 50 : 40;
            area.push(`${id} ${w}x${h} ${r.score.toFixed(1)}%`);
            if (r.score < need) fail(`score area ${r.score.toFixed(1)}% < ${need}%`);
          } else area.push(`${id} ${scr} ${w}x${h} stage ${r.stage}`);
        }
        await page.screenshot({ path: path.join(out, `${id}-${scr}-${w}x${h}-${scheme}.png`) });
      }
    }
    await page.evaluate(() => window.__editor.screen('music'));
    // Music with something selected: a chord, a channel, a melody, Draw mode (the panel and hint line change)
    if (w > 980) for (const id of ['night-sleeper', 'late-bloom']) {
      await page.evaluate(x => { const s = document.querySelector('#song-pick'); s.value = String(window.__editor.songs().indexOf(x)); s.dispatchEvent(new Event('change')); }, id);
      await page.waitForTimeout(100);
      const strips = await page.evaluate(() => window.__editor.layout().strips);
      const steps = [
        ['chord', async () => { await page.mouse.click(...Object.values(await page.evaluate((ls) => { for (const l of ls) { try { return window.__editor.chordAt(l, 2); } catch {} } return window.__editor.chordAt(ls[0], 1); }, strips.map((r) => r.label).reverse()))); }],
        ['channel', async () => { await page.mouse.click(...Object.values(await page.evaluate(() => window.__editor.channel(window.__editor.layout().strips[1]?.label ?? 'Bass')))); }],
        ['draw', async () => { await page.keyboard.press('Escape'); await page.keyboard.press('d'); }],
      ];
      for (const [name, act] of steps) {
        await act(); await page.waitForTimeout(120);
        const r = await page.evaluate(CHECK, 'music');
        for (const m of r.problems) { ok = false; console.log(`FAIL ${id} music+${name} ${w}x${h}: ${m}`); }
        await page.screenshot({ path: path.join(out, `${id}-music-${name}-${w}x${h}-${scheme}.png`) });
      }
      await page.keyboard.press('Escape');
    }
    if (w === 1440) {
      await page.evaluate(x => { const s = document.querySelector('#song-pick'); s.value = '0'; s.dispatchEvent(new Event('change')); });
      await page.waitForTimeout(150);
      const r = await page.evaluate(() => { const b = document.querySelector('#board').getBoundingClientRect(); const v = window.__editor.view(); return { x: b.left + v.gutter, y: b.top + v.scoreTop, width: b.width - v.gutter, height: v.scoreHeight }; });
      // the app's drawScore labels its guides with Hz: compare with v9's Hz toggle on
      await page.click('#hz'); await page.waitForTimeout(80);
      await page.screenshot({ path: path.join(out, 'compare-v9.png'), clip: r });
      await page.click('#hz');
      const tokens = await page.evaluate(() => { const c = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim(); return { paper: c('--score'), ink: c('--ink'), ink2: c('--ink-2'), rule: c('--grid'), accent: c('--accent'), panel: c('--panel') }; });
      const piece = JSON.parse(fs.readFileSync(path.join(root, 'examples/experiments/night-sleeper.algorhythms.json'), 'utf8'));
      const app = await browser.newPage({ viewport: { width: Math.ceil(r.width), height: Math.ceil(r.height) }, colorScheme: 'dark' });
      await app.setContent('<body style="margin:0;background:#000"></body>');
      await app.addScriptTag({ content: code });
      await app.evaluate(([p, t, w2, h2]) => window.appRender(p, t, true, w2, h2), [piece, tokens, r.width, r.height]);
      await app.screenshot({ path: path.join(out, 'compare-app.png'), clip: { x: 0, y: 0, width: r.width, height: r.height } });
      // pixel diff of the two pictures, then both side by side
      const a = fs.readFileSync(path.join(out, 'compare-v9.png')).toString('base64'), b = fs.readFileSync(path.join(out, 'compare-app.png')).toString('base64');
      const diff = await app.evaluate(async ([a, b]) => {
        const load = s => new Promise(res => { const i = new Image(); i.onload = () => res(i); i.src = 'data:image/png;base64,' + s; });
        const [ia, ib] = await Promise.all([load(a), load(b)]);
        const px = i => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height).data; };
        const da = px(ia), db = px(ib); let n = 0, tot = 0;
        for (let k = 0; k < Math.min(da.length, db.length); k += 4) { tot++; if (Math.abs(da[k] - db[k]) + Math.abs(da[k + 1] - db[k + 1]) + Math.abs(da[k + 2] - db[k + 2]) > 24) n++; }
        document.body.innerHTML = `<div style="display:flex;gap:12px;background:#222;padding:12px;font:12px monospace;color:#ccc"><div>editor v9<br><img src="data:image/png;base64,${a}" width="${ia.width / 2}"></div><div>app drawScore<br><img src="data:image/png;base64,${b}" width="${ib.width / 2}"></div></div>`;
        return { differing: n, pixels: tot, size: [ia.width, ia.height, ib.width, ib.height] };
      }, [a, b]);
      await app.setViewportSize({ width: Math.ceil(r.width) + 40, height: Math.ceil(r.height / 2) + 60 });
      await app.screenshot({ path: path.join(out, 'compare-side-by-side.png'), fullPage: true });
      console.log('Night Sleeper, v9 vs app drawScore:', JSON.stringify(diff));
    }
    await page.close();
  }
  console.log('score area (Music) and stage sizes (Poster, Video):\n  ' + area.join('\n  '));
  console.log(errors.length ? 'PAGE ERRORS\n' + errors.join('\n') : 'no page errors');
  console.log(ok ? 'layout ok' : 'layout FAILED');
  await browser.close();
  process.exit(ok && !errors.length ? 0 : 1);
})();
