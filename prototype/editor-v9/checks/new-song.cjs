// Priorities 2–6 through the UI on a new song: channels, chord strip, count, shape, arrive, a drawn
// melody with a copy, rhythm, volume, drums. Asserts on the real piece after each step.
const assert = require('assert');
module.exports = async (page, ed) => {
  const piece = () => page.evaluate(() => window.__editor.piece());
  const sel = () => page.evaluate(() => window.__editor.selection());
  await ed.song('new');
  for (const k of ['pad', 'bass', 'bells']) { await ed.click('button[data-pact="add"]'); await ed.click(`button[data-pact="addkind"][data-v="${k}"]`); }
  // four chords on the Song strip: + then a pick from the matrix / Any chord grid
  for (const [root, q] of [[2, ''], [11, 'm'], [7, ''], [9, '']]) {
    await ed.click(await ed.where('addChord', 'Song'));
    await ed.click(`.anygrid button[data-root="${root}"][data-q="${q}"]`);
  }
  let p = await piece();
  const songChords = p.moments.filter(m => m.songChord);
  assert.equal(new Set(songChords.map(m => m.songChord)).size, 4, 'four song chords');
  assert(songChords.every(m => m.voicing === 'close' && m.register), 'close voicing in a register');
  assert.deepEqual([...new Set(songChords.map(m => m.target.part))].sort(), ['Bass', 'Pad']);
  await ed.shot('chords');
  // chord 2: Bm7 from the m7 row, 2 lines, then 4; Float; slash bass
  await ed.click(await ed.where('chordAt', 'Song', 2));
  await ed.click('.anygrid button[data-root="11"][data-q="m7"]');
  await ed.click('button[data-act="chord.countv"][data-v="1"]');
  p = await piece();
  assert(p.moments.filter(m => m.notes?.symbol === 'Bm7').some(m => m.count === 1));
  await ed.shot('bm7-one-line');
  await ed.click('button[data-act="chord.countv"][data-v="4"]');
  await ed.click('button[data-act="chord.arrive"][data-v="float"]');
  await ed.click('button[data-act="chord.bass"][data-v="2"]');
  p = await piece();
  assert(p.moments.some(m => m.notes?.symbol === 'Bm7/D' && m.glide?.stagger === 1));
  // chord 3: shape = step up
  await ed.click(await ed.where('chordAt', 'Song', 3));
  await ed.click('button[data-act="chord.shape"][data-v="up"]');
  p = await piece();
  assert(p.moments.filter(m => m.songChord).some(m => m.type === 'shift' && m.by === 1));
  await ed.key('ArrowRight');
  assert.equal((await sel()).kind, 'moment');
  await ed.shot('shapes');
  // a melody: draw on Bells
  await ed.key('d');
  await ed.pick('#draw-part', 'Bells');
  await ed.drag([await ed.where('at', '1:1', 'F#5'), await ed.where('at', '1:3', 'F#5'), await ed.where('at', '2:1', 'A5'), await ed.where('at', '2:4', 'G5'), await ed.where('at', '3:3', 'E5'), await ed.where('at', '4:3', 'D5')], { steps: 12 });
  await ed.key('Escape');
  p = await piece();
  const tune = p.moments.find(m => m.type === 'tune' && !m.followsTune);
  assert(tune && tune.notes.length >= 4, 'a drawn tune');
  // Plays on: Pad L4 harmony below
  assert.equal((await sel()).id, tune.id);
  await ed.click('button[data-act="tune.addLine"]');
  p = await piece();
  const copy = p.moments.find(m => m.followsTune === tune.id);
  assert(copy && copy.notes.length === tune.notes.length && copy.shift === 'below', 'a harmony copy');
  await ed.shot('melody-copy');
  // drag the first note handle sideways: the whole melody moves a beat later
  const at0 = tune.at;
  const h1 = await ed.where('tuneNote', 1);
  await ed.drag([h1, { x: h1.x + 3, y: h1.y }, { x: h1.x + (await page.evaluate(() => window.__editor.view().pps)) * 60 / 84 + 1, y: h1.y }]);
  p = await piece();
  assert(Math.abs(p.moments.find(m => m.id === tune.id).at - (at0 + 60 / 84)) < 0.02, 'melody moved a beat');
  assert(Math.abs(p.moments.find(m => m.id === copy.id).at - (at0 + 60 / 84)) < 0.02, 'copy follows');
  // rhythm on Pad: click the channel, click its Rhythm row, make it an arpeggio
  await ed.click('button[data-act="sel.channel"][data-part="Pad"]');
  await ed.click(await ed.where('row', 'rhythm', '3:1'));
  await ed.click('button[data-act="rh.kind"][data-v="arp"]');
  p = await piece();
  assert(p.moments.some(m => m.type === 'pulse' && m.target.part === 'Pad' && m.mode === 'up'));
  await ed.click('button[data-act="rh.kind"][data-v="wander"]');
  p = await piece();
  assert(p.moments.some(m => m.type === 'walk' && m.target.part === 'Pad'));
  await ed.click('button[data-act="rh.reroll"]');
  // volume: a point on the line at bar 6, 40 %
  await ed.click(await ed.where('row', 'level', '6:1', 0.4));
  p = await piece();
  assert(p.moments.some(m => m.type === 'level' && m.target.part === 'Pad' && Math.abs(m.gain - 0.4) < 0.08));
  await ed.shot('rhythm-volume');
  // a chord note: click a Pad line, Delete = one line fewer
  await ed.click(await ed.where('line', 'Pad', 1, '1:3'));
  let s = await sel();
  assert.equal(s.kind, 'note');
  const before = (await piece()).moments.find(m => m.id === s.id).count;
  await ed.key('Backspace');
  p = await piece();
  assert.equal(p.moments.find(m => m.id === s.id).count, before - 1, 'count − 1');
  assert.deepEqual(await sel(), { kind: 'moment', id: s.id }, 'falls back to the moment');
  // drums: + Channel → Drums, bar 3 its own, a fill hit
  await ed.click('button[data-pact="add"]'); await ed.click('button[data-pact="addkind"][data-v="drums"]');
  await ed.click(await ed.where('beatRow', 3));
  await ed.click('button[data-act="beat.own"]');
  await ed.click(await ed.where('drumCell', 'Snare', 3, 15));
  p = await piece();
  const d = p.drums.Drums;
  assert.equal(d.bars[2], 'B'); assert(d.patterns.B.rows[Object.keys(d.patterns.B.rows)[1]][14] > 0, 'fill hit');
  assert.equal(p.moments.filter(m => m.beatGen === 'Drums' && m.type === 'pulse').length, 3, 'one pulse per drum line');
  await ed.shot('drums');
  // the saved piece is a valid piece (parsePiece) and reopens unchanged, unknown fields included
  const text = await page.evaluate(() => window.__editor.exportSong());
  assert.equal(await page.evaluate(t => window.__editor.importSong(t), text), true);
  assert.equal(await page.evaluate(() => window.__editor.lastLoadedEqual()), true);
  assert.deepEqual(JSON.parse(await page.evaluate(() => window.__editor.exportSong())), JSON.parse(text));
};
