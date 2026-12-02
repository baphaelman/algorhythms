// Picture fidelity: v9's artboard and video preview vs the app's own render of the same piece
// (checks/app-present.ts), pixel by pixel. node prototype/editor-v9/checks/fidelity.cjs <out-dir>
const fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '../../..');
const { chromium } = require(path.join(root, 'node_modules/@playwright/test'));
(async () => {
  const out = path.resolve(process.argv[2] || 'v9-fidelity'); fs.mkdirSync(out, { recursive: true });
  const { bundle } = await import(path.join(__dirname, '../bundle.mjs'));
  const code = await bundle('checks/app-present.ts', 'iife');
  const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('file://' + path.join(__dirname, '../index.html'));
  await page.waitForFunction(() => window.__editor);
  const app = await browser.newPage({ viewport: { width: 1600, height: 1000 }, colorScheme: 'dark' });
  await app.setContent('<body style="margin:0"></body>');
  await app.addScriptTag({ content: code });
  const diff = (a, b) => app.evaluate(async ([a, b]) => {
    const load = (s) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = s; });
    const [ia, ib] = await Promise.all([load(a), load(b)]);
    const px = (i) => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height).data; };
    const da = px(ia), db = px(ib); let n = 0, tot = 0, maxd = 0;
    for (let k = 0; k < Math.min(da.length, db.length); k += 4) { tot++; const d = Math.abs(da[k] - db[k]) + Math.abs(da[k + 1] - db[k + 1]) + Math.abs(da[k + 2] - db[k + 2]) + Math.abs(da[k + 3] - db[k + 3]); maxd = Math.max(maxd, d); if (d > 24) n++; }
    return { differing: n, pixels: tot, maxDelta: maxd, sizes: [ia.width, ia.height, ib.width, ib.height] };
  }, [a, b]);
  const save = (name, url) => fs.writeFileSync(path.join(out, name), Buffer.from(url.split(',')[1], 'base64'));
  let ok = true;
  for (const [id, file] of [['night-sleeper', 'examples/experiments/night-sleeper'], ['late-bloom', 'examples/songs/late-bloom'], ['switchyard', 'examples/experiments/switchyard']]) {
    const piece = JSON.parse(fs.readFileSync(path.join(root, file + '.algorhythms.json'), 'utf8'));
    await page.evaluate((x) => { const s = document.querySelector('#song-pick'); s.value = String(window.__editor.songs().indexOf(x)); s.dispatchEvent(new Event('change')); }, id);
    // poster: nothing selected, playhead at 0, as the app's artboard shows it
    await page.evaluate(() => { window.__editor.screen('poster'); window.__editor.setTime(0); });
    await page.waitForTimeout(150);
    const pc = await page.evaluate(() => window.__editor.posterCanvas());
    const v9p = await page.evaluate((r) => { const c = document.getElementById('artboard'); const o = document.createElement('canvas'); o.width = r.w; o.height = r.h; o.getContext('2d').drawImage(c, r.ox, r.oy, r.w, r.h, 0, 0, r.w, r.h); return o.toDataURL(); }, pc);
    const appP = await app.evaluate(([p, r]) => window.appPoster(p, r.scale, r.w, r.h), [piece, pc]);
    save(`${id}-poster-v9.png`, v9p); save(`${id}-poster-app.png`, appP);
    const dp = await diff(v9p, appP);
    console.log(`${id} poster (${pc.w}×${pc.h}, scale ${pc.scale.toFixed(4)}): ${JSON.stringify(dp)}`);
    // video: one frame at a fixed time
    await page.evaluate(() => { window.__editor.screen('video'); window.__editor.setTime(40); });
    await page.waitForTimeout(150);
    const vc = await page.evaluate(() => window.__editor.videoCanvas());
    const v9v = await page.evaluate(() => document.getElementById('vcanvas').toDataURL());
    const appV = await app.evaluate(([p, r]) => window.appVideo(p, r.t, r.scale, r.w, r.h), [piece, vc]);
    save(`${id}-video-v9.png`, v9v); save(`${id}-video-app.png`, appV);
    const dv = await diff(v9v, appV);
    console.log(`${id} video frame at ${vc.t}s (${vc.w}×${vc.h}): ${JSON.stringify(dv)}`);
    if (dp.differing / dp.pixels > 0.01 || dv.differing / dv.pixels > 0.01) ok = false;
  }
  console.log(errors.length ? 'PAGE ERRORS\n' + errors.join('\n') : 'no page errors');
  console.log(ok ? 'fidelity ok' : 'fidelity FAILED');
  await browser.close();
  process.exit(ok && !errors.length ? 0 : 1);
})();
