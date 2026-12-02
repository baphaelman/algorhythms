// F: while playing, the zoomed view pages along with the playhead (muted, headless).
const { assert } = require('./lib.cjs');
const V = page => page.evaluate(() => window.__editor.view());
module.exports = async (page, ed) => {
  await ed.key('Meta+=', 3);
  let v = await V(page);
  await ed.click(await ed.where('ruler', v.to - 0.6));
  await ed.key(' ');
  await page.waitForTimeout(1600);
  await ed.key(' ');
  const v2 = await V(page);
  assert(v2.from > v.from + 5, `the view paged with the playhead: ${v.from.toFixed(1)} → ${v2.from.toFixed(1)}`);
  for (const i of [0, 1]) { await ed.pick('#song-pick', String(i)); await ed.key('Meta+='); await ed.key(' '); await page.waitForTimeout(300); await ed.key(' '); }
};
