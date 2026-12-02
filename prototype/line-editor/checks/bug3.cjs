// A step on a harmony (copy) note never moves the melody; the melody steps in key.
const { song, assert } = require('./lib.cjs');
module.exports = async (page, ed) => {
  const s0 = await song(page), m0 = s0.melodies.find(x => x.part === 'u68');
  await ed.click('.lchip[aria-label="Bells line 2"]');   // the harmony shares pitches with the pad: pick the line first
  await ed.click(await ed.where('noteAt', 'Bells', 2, 6));
  let sel = await page.evaluate(() => window.__editor.selection());
  assert(sel?.line === 1, 'selected an L2 note');
  await ed.key('ArrowDown');
  let m = (await song(page)).melodies.find(x => x.part === 'u68');
  assert(JSON.stringify(m.notes) === JSON.stringify(m0.notes), 'melody unchanged after ↓ on the copy');
  assert(Object.keys(m.plays[1].over || {}).length === 1, 'the copy got an override');
  assert(await page.locator('button[data-act="note.reset"]').count() === 1, 'panel offers Back to harmony');
  await ed.click('button[data-act="note.source"]');
  sel = await page.evaluate(() => window.__editor.selection());
  assert(sel.line === 0, 'Edit the melody note selects L1');
  await ed.click('.lchip[aria-label="Bells line 2"]');
  await ed.click(await ed.where('noteAt', 'Bells', 2, 7));
  await ed.key('Backspace');
  m = (await song(page)).melodies.find(x => x.part === 'u68');
  assert(m.notes.length === m0.notes.length && Object.keys(m.plays[1].out || {}).length === 1, '⌫ on a copy rests it on L2 only');
  assert((await page.evaluate(() => window.__editor.selection())).kind === 'moment', 'selection falls back to the moment');
  const scale = new Set([0, 2, 4, 5, 7, 9, 11].map(x => (x + s0.tonic) % 12));
  // now a melody note: ↓ moves it by a scale step, staying in key
  await ed.click(await ed.where('noteAt', 'Bells', 1, 6));
  sel = await page.evaluate(() => window.__editor.selection());
  const before = m.notes.find(n => n.id === sel.nid).p;
  await ed.key('ArrowDown');
  m = (await song(page)).melodies.find(x => x.part === 'u68');
  const after = m.notes.find(n => n.id === sel.nid).p;
  assert(after < before && scale.has(after % 12), `melody note stepped in key ${before} → ${after}`);
};
