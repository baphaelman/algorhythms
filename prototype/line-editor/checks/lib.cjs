// shared helpers for steps files
exports.song = async page => JSON.parse(await page.evaluate(() => window.__editor.exportSong())).song;
exports.assert = (ok, msg) => { if (!ok) throw new Error('ASSERT: ' + msg); console.log('ok: ' + msg); };
exports.layout = async (page, label) => {
  const r = await page.evaluate(() => ({ dh: document.documentElement.scrollHeight, wh: innerHeight, dw: document.documentElement.scrollWidth, ww: innerWidth }));
  console.log(label, JSON.stringify(r)); return r;
};
