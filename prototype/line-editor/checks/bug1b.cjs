// 24-bar song: the Choir strip's last chord set to "2 bars": still 24 bars, Song strip and drums untouched.
const { song, assert } = require('./lib.cjs');
module.exports = async (page, ed) => {
  const s0 = await song(page);
  const choir = s0.tracks.find(t => t.name === 'Choir');
  await ed.click(await ed.where('chordAt', 'Choir', choir.chords.length));
  await ed.click('button[data-act="chord.len"][data-v="8"]');
  const s = await song(page);
  assert(s.bars === 24, `still 24 bars (got ${s.bars})`);
  assert(JSON.stringify(s.tracks[0].chords) === JSON.stringify(s0.tracks[0].chords), 'Song strip untouched');
  const dp0 = s0.parts.find(p => p.role === 'drums'), dp = s.parts.find(p => p.role === 'drums');
  assert(JSON.stringify(dp.bars) === JSON.stringify(dp0.bars), 'drum bars untouched');
  const c = s.tracks.find(t => t.name === 'Choir').chords, last = c[c.length - 1];
  assert(last.at + last.len === 96 && c[c.length - 2].len === 8, 'Choir: last chord 2 bars, a copy fills the rest');
  await ed.click('#songchip');
  await ed.click('button[data-act="song.bars"][data-v="-1"]');
  const toastTxt = await page.evaluate(() => document.querySelector('.toast')?.textContent || '');
  assert(/bar 24/i.test(toastTxt) && /⌘Z/.test(toastTxt), 'shrinking toasts the removed bar: ' + toastTxt);
};
