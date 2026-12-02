// Bug 5: spelling and colours from the key.
const { assert } = require('./lib.cjs');
module.exports = async (page, ed) => {
  let st = await ed.state();
  assert(!/A♯/.test(st) && /B♭ /.test(st), 'D major: B♭, never A♯');
  assert(/B♭ WIDE\/away/.test(st), 'B♭ (♭VI) is AWAY in D major');
  const strip = await page.evaluate(() => [...document.querySelectorAll('#score .cname')].map(t => t.textContent).join(' '));
  assert(/B♭/.test(strip) && !/A♯/.test(strip), 'strip labels: B♭');
  await ed.click(await ed.where('chordAt', 'Song', 7));
  const panel = await page.evaluate(() => document.querySelector('#panel').textContent);
  assert(/B♭ D F/.test(panel), 'panel notes: B♭ D F');
  const heads = await page.evaluate(() => [...document.querySelectorAll('.anygrid .h')].map(x => x.textContent).join(' '));
  assert(heads === 'C C♯ D E♭ E F F♯ G G♯ A B♭ B', 'any-grid headers: ' + heads);
  // minor-type key: B♭ is in the scale → HOME
  await ed.click('#songchip');
  await ed.click('button[data-act="song.mood"][data-v="sad"]');
  st = await ed.state();
  assert(/B♭ WIDE\/home/.test(st), 'B♭ (♭VI) is HOME in D minor');
  assert(/F5|F4/.test(st) && !/E♯/.test(st), 'D minor spells F');
  const keys = await page.evaluate(() => [...document.querySelectorAll('.keys button')].map(x => x.textContent).join(' '));
  assert(keys === 'C C♯ D E♭ E F F♯ G G♯ A B♭ B', 'minor key names: ' + keys);
  await ed.click('button[data-act="song.mood"][data-v="bright"]');
  await ed.click('button[data-act="song.tonic"][data-v="1"]');
  st = await ed.state();
  assert(/D♭ major/.test(st) && /G♭/.test(st) && !/C♯|F♯/.test(st.split('\n').filter(l => /^STRIP/.test(l)).join()), 'D♭ major: flats');
  // typed input still takes # and b
  await ed.click(await ed.where('noteAt', 'Bells', 1, 1));
  await ed.type('#note-pitch', 'Bb4');
  assert((await page.locator('#note-pitch').inputValue()) === 'B♭4', 'typed Bb4 reads B♭4');
  await ed.type('#note-pitch', 'C#5');
  assert((await page.locator('#note-pitch').inputValue()) === 'D♭5', 'typed C#5 spelled D♭5 in D♭ major');
};
