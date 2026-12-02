// F + bug 6: zoom with keys, wheel and the control; pan; Fit; hooks scroll into view; labels keep the quality.
const { assert } = require('./lib.cjs');
const V = page => page.evaluate(() => window.__editor.view());
module.exports = async (page, ed) => {
  let v = await V(page);
  assert(v.fit && Math.abs(v.ppb - 8) < 1, 'starts at Fit, ~8 px/beat');
  let labels = await page.evaluate(() => [...document.querySelectorAll('#score .cname')].map(t => t.textContent));
  console.log('fit labels:', labels.slice(0, 12).join(' '));
  await ed.click(await ed.where('ruler', '8:1'));         // playhead at bar 8
  await ed.key('Meta+=', 3);
  v = await V(page);
  assert(!v.fit && v.ppb > 25 && v.from <= 28 && v.to >= 28, `⌘= ×3 zooms around the playhead: ${JSON.stringify(v)}`);
  labels = await page.evaluate(() => [...document.querySelectorAll('#score .cname')].map(t => t.textContent));
  assert(labels.includes('Asus4'), 'zoomed: the split bar reads Asus4: ' + labels.join(' '));
  await ed.shot('zoomed');
  // wheel pans; ⌘-wheel zooms around the pointer
  const from0 = v.from;
  const mid = await ed.where('at', v.from + 8, 'D4');
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.wheel(0, 200);
  v = await V(page);
  assert(v.from > from0, `wheel pans right: ${from0} → ${v.from}`);
  const b = (await page.evaluate(([x]) => { const r = document.querySelector('#score').getBoundingClientRect(); return x - r.left; }, [mid.x]));
  await page.keyboard.down('Meta'); await page.mouse.wheel(0, -300); await page.keyboard.up('Meta');
  const v2 = await V(page);
  assert(v2.ppb > v.ppb, `⌘-wheel zooms in: ${v.ppb} → ${v2.ppb}`);
  // hooks scroll their target into view, and the click lands on it
  await ed.click(await ed.where('noteAt', 'Bells', 1, 40));
  v = await V(page);
  const s = await page.evaluate(() => window.__editor.selection());
  assert(s?.kind === 'note' && s.line === 0, 'noteAt scrolled to note 40 and selected it: ' + JSON.stringify(v));
  await ed.click(await ed.where('chordAt', 'Song', 1));
  v = await V(page);
  assert(v.from === 0, 'chordAt 1 scrolls back to the start');
  // the control: − and Fit
  await ed.click('#z-out');
  const v3 = await V(page);
  assert(v3.ppb < v2.ppb, 'the − button zooms out');
  await ed.click('#z-fit');
  assert((await V(page)).fit, 'Fit shows the whole song');
  await ed.key('Meta+=');
  await ed.key('Meta+0');
  assert((await V(page)).fit, '⌘0 fits');
};
