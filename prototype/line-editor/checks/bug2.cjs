// Clicking noteAt('Bells', 1, 5) selects Bells L1 note 5 (a 1-beat note before a pitch change).
const { song, assert } = require('./lib.cjs');
module.exports = async (page, ed) => {
  const s = await song(page), m = s.melodies.find(x => x.part === 'u68'), nid = [...m.notes].sort((a, b) => a.at - b.at)[4].id;
  await ed.click(await ed.where('noteAt', 'Bells', 1, 5));
  const sel = await page.evaluate(() => window.__editor.selection());
  assert(sel && sel.kind === 'note' && sel.line === 0 && sel.nid === nid, `selected Bells L1 note 5 (${nid}); got ${JSON.stringify(sel)}`);
  // anywhere along the 1-beat note (2:4, C♯5), at ~8 px per beat
  const a = await ed.where('at', '2:4', 73), z = await ed.where('at', '3:1', 73);
  assert(z.x - a.x < 12, `fit zoom: a beat is ${z.x - a.x} px`);
  for (const f of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    await page.mouse.click(a.x + (z.x - a.x) * f, a.y + (f > 0.5 ? 3 : -3));
    const s2 = await page.evaluate(() => window.__editor.selection());
    assert(s2?.nid === nid && s2.line === 0, `click at ${f} of the note selects it`);
  }
  // every Bells L1 note is clickable at its middle
  let bad = [];
  for (let k = 1; k <= 20; k++) {
    await page.mouse.click(...Object.values(await ed.where('noteAt', 'Bells', 1, k)));
    const s2 = await page.evaluate(() => window.__editor.selection());
    const want = [...m.notes].sort((a, b) => a.at - b.at)[k - 1].id;
    if (!(s2?.line === 0 && s2?.nid === want)) bad.push(k);
  }
  assert(!bad.length, 'notes 1–20 each select themselves; wrong: ' + bad.join(','));
};
