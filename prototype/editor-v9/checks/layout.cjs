// Layout and pictures: no page scroll on desktop, screenshots at three sizes, and Night Sleeper's
// score in v8 next to the app's own drawScore render of it (same size, same tokens), with a pixel diff.
// node prototype/editor-v9/checks/layout.cjs <out-dir>
const fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '../../..');
const { chromium } = require(path.join(root, 'node_modules/@playwright/test'));
(async () => {
  const out = path.resolve(process.argv[2] || 'v8-layout'); fs.mkdirSync(out, { recursive: true });
  const code = await (async () => { const { bundle } = await import(path.join(__dirname, '../bundle.mjs')); return bundle('checks/app-render.ts', 'iife'); })();
  const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] });
  const errors = []; let ok = true;
  for (const [w, h, scheme] of [[1440, 900, 'dark'], [1280, 720, 'light'], [400, 860, 'dark']]) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, colorScheme: scheme });
    page.on('pageerror', e => errors.push(`${w}: ${e.message}`));
    page.on('console', m => { if (m.type() === 'error') errors.push(`${w}: ${m.text()}`); });
    await page.goto('file://' + path.join(__dirname, '../index.html'));
    await page.waitForFunction(() => window.__editor);
    for (const id of ['night-sleeper', 'late-bloom', 'crease', 'switchyard', 'harbour-lights']) {
      await page.evaluate(x => { window.__editor.screen('music'); const s = document.querySelector('#song-pick'); s.value = String(window.__editor.songs().indexOf(x)); s.dispatchEvent(new Event('change')); }, id);
      await page.waitForTimeout(150);
      // v9: all three screens for the songs with a poster and video; Music for the rest
      for (const scr of ['night-sleeper', 'late-bloom'].includes(id) ? ['music', 'poster', 'video'] : ['music']) {
        await page.evaluate(([x, t]) => { window.__editor.screen(x); window.__editor.setTime(t); }, [scr, scr === 'video' ? 40 : 0]);
        await page.waitForTimeout(150);
        const dh = await page.evaluate(() => document.documentElement.scrollHeight);
        if (w > 980 && dh !== h) { ok = false; console.log(`FAIL ${w}x${h} ${scr}: document height ${dh}`); }
        await page.screenshot({ path: path.join(out, `${id}-${scr}-${w}x${h}-${scheme}.png`) });
      }
    }
    await page.evaluate(() => window.__editor.screen('music'));
    if (w === 1440) {
      await page.evaluate(x => { const s = document.querySelector('#song-pick'); s.value = '0'; s.dispatchEvent(new Event('change')); });
      await page.waitForTimeout(150);
      const r = await page.evaluate(() => { const b = document.querySelector('#board').getBoundingClientRect(); const v = window.__editor.view(); return { x: b.left + 92, y: b.top + v.scoreTop, width: b.width - 92, height: v.scoreHeight }; });
      await page.screenshot({ path: path.join(out, 'compare-v9.png'), clip: r });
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
  console.log(errors.length ? 'PAGE ERRORS\n' + errors.join('\n') : 'no page errors');
  console.log(ok ? 'layout ok' : 'layout FAILED');
  await browser.close();
  process.exit(ok && !errors.length ? 0 : 1);
})();
