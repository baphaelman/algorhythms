const { assert, layout } = require('./lib.cjs');
module.exports = async (page, ed) => {
  const phone = page.viewportSize().width < 600;
  const check = async label => {
    const r = await layout(page, label);
    if (phone) assert(r.dw <= r.ww, `${label}: no horizontal page scroll (${r.dw} ≤ ${r.ww})`);
    else assert(r.dh === r.wh && r.dw <= r.ww, `${label}: no page scroll (${r.dh} = ${r.wh})`);
  };
  await page.waitForTimeout(3200);   // let the load toast go (run with --size WxH)
  await check('song');
  await ed.shot('song');
  await ed.click(await ed.where('noteAt', 'Bells', 1, 5));
  await check('note'); await ed.shot('note');
  await ed.click(await ed.where('chordAt', 'Song', 7));
  await check('moment'); await ed.shot('moment');
  await ed.drag([await ed.where('ruler', '5:2'), await ed.where('ruler', '8:2')]);
  await check('bars'); await ed.shot('bars');
  await ed.drag([await ed.where('beatRow', 9), await ed.where('beatRow', 12)]);
  await check('beat'); await ed.shot('beat');
  await ed.click('#z-in'); await ed.click('#z-in'); await ed.click('#z-in');
  await ed.click(await ed.where('noteAt', 'Bells', 2, 12));
  await check('zoomed'); await ed.shot('zoomed');
  await ed.click('#about-btn'); await ed.shot('manual'); await page.keyboard.press('Escape');
};
