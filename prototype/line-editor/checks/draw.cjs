// E + G + smaller items: forgiving strokes; + Line in Plays on; new-channel defaults; Note label.
const { song, assert } = require('./lib.cjs');
module.exports = async (page, ed) => {
  await ed.pick('#song-pick', 'new');
  await ed.click('button[data-act="song.addPart"][data-v="bass"]');
  await ed.click('#songchip');
  await ed.click('button[data-act="song.addPart"][data-v="chords"]');
  await ed.click('#songchip');
  await ed.click('button[data-act="song.addPart"][data-v="melody"]');
  await ed.click('#songchip');
  await ed.click('button[data-act="song.addPart"][data-v="melody"]');
  let s = await song(page);
  const [, bass, keys, mel, mel2] = s.parts;
  assert(bass.name === 'Bass' && bass.sound === 'Round bass', `new bass: ${bass.name}, ${bass.sound}`);
  assert(keys.rhythm === 'hold', 'new chords channel holds');
  const cols = s.parts.map(p => p.color);
  assert(new Set(cols).size === cols.length, 'every channel has its own colour: ' + cols.join(' '));
  await ed.key('d');
  assert(await page.locator('#draw-opts .lbl', { hasText: 'Note' }).count() === 1, 'Draw shows a Note label');
  await ed.pick('#draw-part', mel.id);
  await page.focus('#score');
  await ed.key('3');   // 1-beat cells
  // cell 2 passes A5 but ends on E5: it joins the E5 before it; cell 3 ends on G5
  const at = (b, p) => ed.where('at', b, p);
  await ed.drag([await at('1:1.2', 'E5'), await at('1:2.1', 'E5'), await at('1:2.2', 'A5'), await at('1:2.8', 'E5'), await at('1:3.1', 'E5'), await at('1:3.2', 'C6'), await at('1:3.6', 'G5'), await at('1:4.5', 'G5')]);
  s = await song(page);
  let notes = s.melodies.find(m => m.part === mel.id).notes.map(n => `${n.p}@${n.at}:${n.len}`).join(' ');
  assert(notes === '76@0:2 79@2:2', 'stroke → E5 (2 beats), G5 (2 beats): ' + notes);
  // a stroke that crosses pitches inside one cell leaves only the last
  await ed.drag([await ed.where('at', '2:1.1', 'C5'), await ed.where('at', '2:1.5', 'A5'), await ed.where('at', '2:1.9', 'D5')]);
  s = await song(page);
  notes = s.melodies.find(m => m.part === mel.id).notes.filter(n => n.at >= 4).map(n => `${n.p}@${n.at}:${n.len}`).join(' ');
  assert(notes === '74@4:1', 'one cell, three pitches → one D5: ' + notes);
  await ed.key('v');
  // G: + Line in Plays on
  await ed.click(await ed.where('noteAt', mel.name, 1, 1));
  await ed.click('button[data-act="mel.addLine"]');
  s = await song(page);
  const m = s.melodies.find(x => x.part === mel.id), p = s.parts.find(x => x.id === mel.id);
  assert(p.lines === 2 && m.plays.some(x => x.line === 1 && x.shift === 'up'), '+ Line adds L2 at Octave up');
  await ed.shot('drawn');
};
