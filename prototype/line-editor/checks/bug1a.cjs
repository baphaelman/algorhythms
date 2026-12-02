// New song → 16 bars → chord 4 set to "1 bar": the song must stay 16 bars.
const { song, assert } = require('./lib.cjs');
module.exports = async (page, ed) => {
  await ed.pick('#song-pick', 'new');
  for (let i = 0; i < 12; i++) await ed.click('button[data-act="song.bars"][data-v="1"]');
  assert((await song(page)).bars === 16, 'song is 16 bars after Length +');
  await ed.click(await ed.where('chordAt', 'Song', 4));
  await ed.click('button[data-act="chord.len"][data-v="4"]');
  const s = await song(page);
  assert(s.bars === 16, `song stays 16 bars (got ${s.bars})`);
  const tr = s.tracks[0].chords, end = tr[tr.length - 1].at + tr[tr.length - 1].len;
  assert(end === 64, `song strip covers 16 bars (ends at ${end})`);
};
