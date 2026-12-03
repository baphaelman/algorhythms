// Priorities 2, 3, 7, 8 on bundled songs and a tempo-free song, through the UI.
const assert = require('assert');
module.exports = async (page, ed) => {
  const E = (f, ...a) => page.evaluate(([f, a]) => window.__editor[f](...a), [f, a]);
  const piece = () => E('piece');
  const sel = () => E('selection');
  // P2: Night Sleeper, click the Bass line at 20 s: a note owned by a moment, panel shows it
  await ed.song('night-sleeper');
  await ed.click(await ed.where('line', 'Bass', 1, 20));
  let s = await sel();
  assert.equal(s.kind, 'note'); assert.equal((await piece()).voices[s.voice].part, 'Bass');
  assert(await page.$eval('#panel', el => /Note/.test(el.textContent) && /Owned by/.test(el.textContent) && /At /.test(el.textContent)));
  await ed.shot('ns-note');
  // the stand-in sound plays from the compiled score (muted browser)
  await ed.key(' '); await ed.pause(700); await ed.key(' ');
  assert((await E('time')) > 0.3, 'playhead moved'); assert.equal(await E('audio'), 'running');
  // P3 on a real song: Crease's Marimba strip, chord 2 → the matrix, count, arrive
  await ed.song('crease');
  await ed.click(await ed.where('chordAt', 'Marimba', 2));
  s = await sel(); assert.equal(s.kind, 'moment');
  await ed.click('.matrix .cell:nth-child(4)');
  await ed.click('button[data-act="chord.countv"][data-v="2"]');
  await ed.click('button[data-act="chord.arrive"][data-v="land"]');
  let m = (await piece()).moments.find(x => x.id === s.id);
  assert(m.type === 'chord' && m.notes.kind === 'chord' && m.count === 2 && m.glide.land === true);
  await ed.shot('crease-chord');
  // P8: a sound change and a key change, then Other: a pin moment from a file goes on the Other row
  await ed.click('button[data-act="sel.channel"][data-part="Choir"]');
  await ed.click('button[data-act="snd.add"]');
  assert((await piece()).moments.some(x => x.type === 'timbre' && x.target.part === 'Choir' && x.at === 0));
  await ed.click('#panel .crumbs button[data-act="sel.song"]'); // back to the song (the Song crumb)
  await ed.click('button[data-act="key.add"]');
  s = await sel(); assert.equal((await piece()).moments.find(x => x.id === s.id).type, 'key');
  await ed.click('button[data-act="key.scale"][data-v="minor"]');
  const p0 = await piece();
  p0.moments.push({ id: 'pin001', type: 'pin', at: 12, voice: p0.voices[0].id, pitch: 64 });
  assert.equal(await E('importSong', JSON.stringify(p0)), true);
  assert.equal((await E('placements')).pin001, 'other');
  await ed.click(await ed.where('other', 1));
  assert(await page.$eval('#panel', el => /pin001/.test(el.textContent) && /read-only/.test(el.textContent)));
  await ed.shot('other-row');
  // P7: no tempo: seconds ruler, chords placed freely, no BEAT row
  await ed.song('new-free');
  await ed.click('button[data-pact="add"]'); await ed.click('button[data-pact="addkind"][data-v="pad"]');
  assert.equal(await page.$('button[data-pact="addkind"][data-v="drums"]'), null);
  for (let i = 0; i < 3; i++) await ed.click(await ed.where('addChord', 'Song'));
  let ms = (await piece()).moments.filter(x => x.songChord);
  assert.deepEqual(ms.map(x => x.at), [0, 2, 4]);
  await ed.drag([await ed.where('chordEdge', 'Song', 2), await ed.where('ruler', 2.83)]);
  ms = (await piece()).moments.filter(x => x.songChord);
  assert(Math.abs(ms[1].at - 2.83) < 0.08, 'free placement: ' + ms[1].at);
  await ed.key('d');
  await ed.drag([await ed.where('at', 1, 'A4'), await ed.where('at', 2.5, 'C5'), await ed.where('at', 4, 'E5')], { steps: 10 });
  assert((await piece()).moments.some(x => x.type === 'tune'));
  await ed.shot('no-tempo');
  // Harbour Lights through the v7 importer: compiles clean, drums, own strip, copy
  await ed.song('harbour-lights');
  const hp = await piece();
  assert(hp.moments.some(x => x.followsTune) && hp.drums && hp.moments.some(x => x.type === 'level'));
  const d = (await E('compiled')).diagnostics.filter(x => x.level !== 'info');
  assert.equal(d.length, 0, JSON.stringify(d.slice(0, 3)));
  await ed.shot('harbour-lights');
};
