// v9 sync checks through the UI: switching screens keeps time and selection; a section named in
// Music becomes a poster row label (rows by sections) and a video chapter, and back; the Music range
// sets the poster/video Section under Range; selecting a channel syncs; a Music edit changes the poster.
const assert = require('assert');
module.exports = async (page, ed) => {
  const E = (f, ...a) => page.evaluate(([f, a]) => window.__editor[f](...a), [f, a]);
  const piece = () => E('piece');
  const scr = async (x) => { await page.click(`#scr button[data-screen="${x}"]`); await page.waitForTimeout(120); };
  const art = () => page.evaluate(() => document.getElementById('artboard').toDataURL().length + ':' + document.getElementById('artboard').toDataURL().slice(-200));
  await ed.song('night-sleeper');
  const bar = 60 / 108 * 4;
  // 1. time and selection survive screen switches
  await ed.click(await ed.where('ruler', '13:1'));
  await ed.click(await ed.where('channel', 'Box'));
  const t0 = await E('time');
  assert(Math.abs(t0 - 12 * bar) < 0.3, 'seek ' + t0);
  for (const x of ['poster', 'video', 'music', 'video']) {
    await scr(x);
    assert.equal(await E('time'), t0, 'time kept on ' + x);
    assert.deepEqual(await E('selection'), { kind: 'channel', part: 'Box' }, 'selection kept on ' + x);
  }
  assert(await page.$eval('#v-layers', (e) => e.querySelector('.trk.on')?.innerText.includes('BOX') || e.querySelector('.trk.on')?.innerText.includes('Box')), 'video channels show Box');
  await ed.shot('video-box-selected');
  await scr('poster');
  assert.deepEqual(await E('posterSelection'), { kind: 'layer', id: 'part:Box' }, 'poster selects the Box layer');
  await ed.shot('poster-box-selected');
  // 2. selecting a channel's layer on the poster focuses it in Music
  await ed.click('#p-layers button[data-pv="lsel"][data-v="Toll"]');
  assert.deepEqual(await E('selection'), { kind: 'channel', part: 'Toll' });
  const L = await E('posterLayout');
  const bass = L.layers.find((l) => l.id === 'part:Bass');
  await ed.click(await E('artboard', (bass.bounds.x + bass.bounds.w * 0.3) / L.width, (bass.bounds.y + bass.bounds.h / 2) / L.height));
  const s2 = await E('selection');
  console.log('artboard click selects', JSON.stringify(s2));
  assert.equal(s2.kind, 'channel', 'an artboard layer click selects a channel');
  await scr('music');
  assert(await page.$eval('#parts', (e) => !!e.querySelector('.trk.on')), 'Music gutter shows the channel');
  // 3. name a section in Music (no moment at bar 20): a marker the engine ignores
  const hostAt = (await piece()).moments.find((m) => Math.abs(m.at - 12 * bar) < 1e-3 && !m.followsTune && !m.beatGen);
  await ed.dblclick(await E('sectionAt', '13:1'));
  await page.keyboard.type('Bridge'); await page.keyboard.press('Enter'); await page.waitForTimeout(100);
  let p = await piece();
  const mk = p.moments.find((m) => m.label === 'Bridge');
  assert(mk && Math.abs(mk.at - 12 * bar) < 1e-6, 'section at bar 13 ' + JSON.stringify(mk));
  if (hostAt) assert.equal(mk.id, hostAt.id, 'a moment starting there takes the name');
  else assert(mk.type === 'shift' && mk.by === 0 && mk.section === true, 'marker ' + JSON.stringify(mk));
  console.log('named on', hostAt ? 'the moment there (' + hostAt.type + ')' : 'a marker');
  const diags = (await page.evaluate(() => window.__editor.compiled().diagnostics)).filter((d) => d.momentId === mk.id);
  assert(diags.every((d) => d.level === 'info'), 'the engine ignores it: ' + JSON.stringify(diags));
  // a name where a moment starts labels that moment (bar 9: no label there? find an unlabelled moment start)
  await ed.shot('music-section-named');
  await scr('poster');
  await ed.click('#p-panel button[data-pv="rowsBy"]');
  p = await piece();
  assert.equal(p.poster.rowsBy, 'sections');
  // Night Sleeper has 23 sections: the app caps rows at 8 (short rows join), so read the Organize list
  const items = await page.$$eval('#p-panel input[data-pin="rowLabel"]', (xs) => xs.map((x) => x.value));
  assert(items.includes('Bridge'), 'poster rows list: ' + JSON.stringify(items));
  await ed.shot('poster-rows-by-sections');
  await scr('video');
  const chapters = await page.$$eval('#v-panel .seclist input', (xs) => xs.map((x) => x.value));
  assert(chapters.includes('Bridge'), 'video chapter: ' + JSON.stringify(chapters));
  // and the other way: rename the row label on the poster → the section everywhere
  await scr('poster');
  const inp = await page.$(`#p-panel input[data-pin="rowLabel"][data-id="${mk.id}"]`);
  await inp.click({ clickCount: 3 }); await page.keyboard.type('Middle'); await page.keyboard.press('Enter'); await page.waitForTimeout(100);
  p = await piece();
  assert.equal(p.moments.find((m) => m.id === mk.id).label, 'Middle');
  assert((await E('sections')).some((s) => s.text === 'Middle'));
  assert((await page.$$eval('#p-panel input[data-pin="rowLabel"]', (xs) => xs.map((x) => x.value))).includes('Middle'));
  // 4. the Music range sets the Section under Range
  await scr('music');
  await ed.drag([await ed.where('ruler', '9:1'), await ed.where('ruler', '13:1'), await ed.where('ruler', '17:1')]);
  const r = await E('range');
  assert(r && Math.abs(r.start - 8 * bar) < 0.05 && Math.abs(r.end - 16 * bar) < 0.05, 'range ' + JSON.stringify(r));
  await scr('poster');
  await ed.click('#p-panel button[data-pv="section"][data-v="range"]');
  p = await piece();
  assert(p.poster.section && Math.abs(p.poster.section.start - r.start) < 0.01 && Math.abs(p.poster.section.end - r.end) < 0.01, 'poster section ' + JSON.stringify(p.poster.section));
  assert(p.video.section && Math.abs(p.video.section.start - r.start) < 0.01, 'video section ' + JSON.stringify(p.video.section));
  await ed.shot('poster-range');
  await scr('music');
  await ed.drag([await ed.where('ruler', '21:1'), await ed.where('ruler', '23:1'), await ed.where('ruler', '25:1')]);
  p = await piece();
  assert(Math.abs(p.poster.section.start - 20 * bar) < 0.05 && Math.abs(p.video.section.end - 24 * bar) < 0.05, 'Range follows: ' + JSON.stringify(p.poster.section));
  await scr('video'); await ed.shot('video-range');
  assert.equal(await page.$eval('#v-panel button[data-pv="section"][aria-pressed="true"]', (b) => b.dataset.v), 'range');
  await ed.click('#v-panel button[data-pv="section"][data-v="whole"]');
  p = await piece();
  assert(!p.poster.section && !p.video.section, 'whole again');
  // 5. an edit in Music changes the poster at once
  await scr('poster');
  const before = await art();
  await scr('music');
  await ed.click(await ed.where('chordAt', 'Choir', 2));
  await ed.click('button[data-act="chord.countv"][data-v="1"]');
  await scr('poster');
  assert.notEqual(await art(), before, 'the poster changed');
  await ed.shot('poster-after-music-edit');
  // 6. a new song: a name where no moment starts adds a marker the engine ignores
  await ed.song('new');
  await scr('music');
  await ed.dblclick(await E('sectionAt', '3:1'));
  await page.keyboard.type('Intro'); await page.keyboard.press('Enter'); await page.waitForTimeout(100);
  p = await piece();
  const m2 = p.moments.find((m) => m.label === 'Intro');
  assert(m2 && m2.type === 'shift' && m2.by === 0 && m2.section === true, 'marker ' + JSON.stringify(m2));
  assert.equal(JSON.stringify(await E('placements')), JSON.stringify({ [m2.id]: 'section' }), 'placed on the sections row only');
  // 7. Switchyard (no poster yet): a named section becomes a poster row label and a video chapter
  await ed.song('switchyard');
  await scr('music');
  await ed.dblclick(await E('sectionAt', 40));
  await page.keyboard.type('Middle eight'); await page.keyboard.press('Enter'); await page.waitForTimeout(100);
  await scr('poster');
  await ed.click('#p-panel button[data-pv="rowsBy"]');
  const rl = await E('rowLabels');
  assert(rl.includes('Middle eight'), 'row labels on the poster: ' + JSON.stringify(rl));
  await ed.shot('switchyard-poster-rows');
  await scr('video');
  const ch = await page.$$eval('#v-panel .seclist input', (xs) => xs.map((x) => x.value));
  assert(ch.includes('Middle eight'), 'chapters ' + JSON.stringify(ch));
  await ed.shot('switchyard-video');
  console.log('screens checks ok');
};
