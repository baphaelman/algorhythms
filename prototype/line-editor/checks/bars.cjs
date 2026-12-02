// A + B: typed length; ruler range: repeat, copy, paste, delete, clear; shift-click extends; click moves the playhead.
const { song, assert } = require('./lib.cjs');
const names = (s, a, b) => s.tracks[0].chords.filter(c => c.at >= a * 4 && c.at < b * 4).map(c => `${c.root}${c.q}${c.bass ?? ''}@${c.at - a * 4}:${c.len}`).join(' ');
const sel = page => page.evaluate(() => window.__editor.selection());
module.exports = async (page, ed) => {
  const s0 = await song(page);
  // A: type a length, then − and +
  await ed.click('#songchip');
  await ed.type('#song-bars', '26');
  let s = await song(page);
  assert(s.bars === 26 && names(s, 24, 26) === names(s, 23, 24).replace(/@0:4/, '@0:4') + ' ' + names(s, 23, 24).replace('@0', '@4'), 'typed 26: two new bars repeat the last chord: ' + names(s, 23, 26));
  await ed.click('button[data-act="song.bars"][data-v="-1"]');
  await ed.click('button[data-act="song.bars"][data-v="-1"]');
  assert((await song(page)).bars === 24, '− twice: back to 24');
  // B: a click on the ruler moves the playhead, selects nothing
  await ed.click(await ed.where('ruler', '5:1'));
  assert(/playhead 5:1/.test(await ed.state()) && (await sel(page)) === null, 'ruler click moves the playhead');
  // drag 17 → 24 and repeat (⌘D)
  await ed.drag([await ed.where('ruler', '17:2'), await ed.where('ruler', '20:2'), await ed.where('ruler', '24:2')]);
  let q = await sel(page);
  assert(q.kind === 'bars' && q.a === 16 && q.b === 23, 'dragged bars 17–24: ' + JSON.stringify(q));
  await ed.key('Meta+d');
  s = await song(page);
  const dp = p => p.parts.find(x => x.role === 'drums');
  assert(s.bars === 32 && names(s, 24, 32) === names(s, 16, 24), 'repeat: bars 25–32 copy 17–24 chords');
  assert(JSON.stringify(dp(s).bars.slice(24)) === JSON.stringify(dp(s).bars.slice(16, 24)), 'repeat: drum bars copied');
  const notesIn = (x, a, b) => x.melodies.flatMap(m => m.notes).filter(n => n.at >= a * 4 && n.at < b * 4).map(n => `${n.p}@${n.at - a * 4}:${n.len}`).join(' ');
  assert(notesIn(s, 24, 32) === notesIn(s, 16, 24) && notesIn(s, 16, 24).length > 0, 'repeat: melody notes copied');
  q = await sel(page);
  assert(q.a === 24 && q.b === 31, 'the copy is selected');
  const choir = x => x.tracks.find(t => t.name === 'Choir').chords;
  assert(choir(s).length === choir(s0).length + 3 && choir(s)[choir(s).length - 1].len === 16 && choir(s)[choir(s).length - 1].at === 112, 'Choir strip: its 3 chords in 17–24 repeat');
  await ed.key('Meta+z');
  assert((await song(page)).bars === 24, 'undo');
  // copy bars 1–4, paste over 21–24
  await ed.drag([await ed.where('ruler', '1:2'), await ed.where('ruler', '4:3')]);
  await ed.key('Meta+c');
  await ed.drag([await ed.where('ruler', '21:1.5'), await ed.where('ruler', '21:3')]);
  q = await sel(page);
  assert(q.a === 20 && q.b === 20, 'single bar 21 selected by a short drag');
  await ed.key('Meta+v');
  s = await song(page);
  assert(s.bars === 24 && names(s, 20, 24) === names(s, 0, 4), 'paste: 21–24 now play 1–4');
  assert(JSON.stringify(dp(s).bars.slice(20)) === JSON.stringify(dp(s).bars.slice(0, 4)), 'paste: drum bars');
  assert(notesIn(s, 20, 24) === notesIn(s, 0, 4), 'paste: melody notes');
  // paste past the end grows the song
  await ed.drag([await ed.where('ruler', '23:1.5'), await ed.where('ruler', '23:3')]);
  await ed.click('button[data-act="bars.paste"]');
  s = await song(page);
  assert(s.bars === 26 && names(s, 22, 26) === names(s, 0, 4), 'paste at 23 grows the song to 26');
  // shift-click extends; delete bars 9–16
  await ed.drag([await ed.where('ruler', '9:1.5'), await ed.where('ruler', '9:3')]);
  await ed.drag([await ed.where('ruler', '16:2')], { shift: true });
  q = await sel(page);
  assert(q.a === 8 && q.b === 15, 'shift-click extends to bar 16');
  const before = await song(page);
  await ed.key('Backspace');
  s = await song(page);
  assert(s.bars === 18 && names(s, 8, 18) === names(before, 16, 26), 'delete bars 9–16: the rest moves left');
  const ch = s.parts.find(p => p.name === 'Choir');
  assert(ch.from === 32, 'Choir still enters at bar 9 (content moved in)');
  // clear melodies in bars 1–2
  await ed.drag([await ed.where('ruler', '1:2'), await ed.where('ruler', '2:3')]);
  await ed.click('button[data-act="bars.clear"]');
  s = await song(page);
  assert(notesIn(s, 0, 2) === '' && s.bars === 18, 'clear melodies empties bars 1–2');
  await ed.shot('bars');
};
