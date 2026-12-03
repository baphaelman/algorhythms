// v9.2 checks, run by drive.cjs: (1) the score's pitch guides read "A4" by default and "A4 440 Hz"
// with the Hz toggle; (2) a selected strip moment lights its lines over its whole held span (glide
// and flat part alike) and a note its own line, the moment's other lines a step dimmer, the rest dim.
// Brightness = the line's contrast against the paper, as a ratio of the same point with the line's
// whole channel selected (the renderer's own full highlight). (3, v9.3) a block on its strip covers
// exactly the span the score lights: a landing chord's block starts at its glide, with a tick at its time.
module.exports = async (page, ed) => {
  const fails = [];
  const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails.push(msg); };

  // ---- Hz labels: record the score's texts while it draws
  await ed.song('night-sleeper');
  await page.evaluate(() => {
    const f = CanvasRenderingContext2D.prototype.fillText;
    window.__texts = [];
    CanvasRenderingContext2D.prototype.fillText = function (t, ...r) { if (this.canvas.id === 'board') window.__texts.push(String(t)); return f.call(this, t, ...r); };
  });
  const texts = async () => page.evaluate(() => { window.__texts = []; window.__editor.setTime(0); return window.__texts; });
  let tx = await texts();
  check(!(await page.evaluate(() => window.__editor.hz())) && tx.some((t) => /^A\d$/.test(t)) && !tx.some((t) => /Hz$/.test(t)), `Hz off by default: guides read ${tx.filter((t) => /^A\d/.test(t)).join(', ')}`);
  await ed.click('#hz');
  tx = await texts();
  check(tx.some((t) => /^A\d \d+ Hz$/.test(t)) && !tx.some((t) => /^A\d$/.test(t)), `Hz on: ${tx.filter((t) => /Hz$/.test(t)).join(', ')}`);
  await ed.click('#hz');
  check(!(await texts()).some((t) => /Hz$/.test(t)), 'Hz off again');

  // ---- held-span highlight
  const SEL = /^(chord|spread|shift)$/;
  for (const id of ['night-sleeper', 'crease']) {
    await ed.song(id);
    await page.keyboard.press('Escape');
    // a strip moment with a long flat part after its glide on a line that is clear of the others
    const c = await page.evaluate((selRe) => {
      const E = window.__editor, C = E.compiled(), re = new RegExp(selRe);
      // the line's point at t when no other line is within `gap` px (its opacity, for ranking)
      const clear = (t, vi, gap = 9) => { const vs = E.voicesAt(t); const me = vs.find((x) => x.voice === vi); return me && me.op > 0.05 && vs.every((x) => x.voice === vi || Math.abs(x.y - me.y) > gap) ? me : null; };
      let best = null;
      for (const m of E.piece().moments) {
        if (!re.test(m.type)) continue;
        const h = E.held(m.id); if (!h) continue;
        for (const vi of h.voices) {
          const g = C.voices[vi].segments.find((s) => s.momentId === m.id && s.p0 !== s.p1 && s.t1 - s.t0 > 0.6);
          if (!g || h.b - g.t1 < 3) continue;
          const tg = (g.t0 + g.t1) / 2, tf = (g.t1 + Math.min(h.b, g.t1 + 8)) / 2;
          const to = h.b + 1.5 < C.duration - 1 ? h.b + 1.5 : h.a - 1.5;
          const pts = [clear(tg, vi), clear(tf, vi), clear(to, vi)];
          if (pts.some((x) => !x)) continue;
          if (C.voices[vi].segments.some((s) => s.t0 <= tf && s.t1 > tf && s.momentId)) continue; // a real flat part
          for (const sib of h.voices) {
            const q = sib !== vi && clear(tf, sib);
            if (!q) continue;
            const score = Math.min(...pts.map((x) => x.op), q.op) + (m.type === "chord" ? 1 : 0); // chords first
            if (!best || score > best.score) best = { id: m.id, type: m.type, ...h, vi, sib, tg, tf, to, score };
          }
        }
      }
      return best;
    }, SEL.source);
    if (!c) { check(false, `${id}: no strip moment with a clear flat part`); continue; }
    console.log(`${id}: ${c.type} ${c.id} on ${c.strip} #${c.n}, held ${c.a.toFixed(2)}–${c.b.toFixed(2)} s, line ${c.vi} (sibling ${c.sib}, score ${c.score.toFixed(2)}); glide ${c.tg.toFixed(2)}, flat ${c.tf.toFixed(2)}, outside ${c.to.toFixed(2)}`);
    // the strongest contrast against the paper in a small window around each line point
    const probe = () => page.evaluate(([pts]) => {
      const cv = document.getElementById('board'), g = cv.getContext('2d'), d = window.devicePixelRatio || 1;
      const E = window.__editor;
      const at = (t, vi) => E.voicesAt(t).find((x) => x.voice === vi);
      const paper = g.getImageData(Math.round(E.view().gutter * d) + 3, Math.round((E.view().scoreTop + 2) * d), 1, 1).data;
      return pts.map(([t, vi]) => {
        const p = at(t, vi); let best = 0;
        for (let dy = -3; dy <= 3; dy++) for (let dx = -1; dx <= 1; dx++) {
          const px = g.getImageData(Math.round((p.x + dx) * d), Math.round((p.y + dy) * d), 1, 1).data;
          best = Math.max(best, Math.abs(px[0] - paper[0]) + Math.abs(px[1] - paper[1]) + Math.abs(px[2] - paper[2]));
        }
        return best;
      });
    }, [[[c.tg, c.vi], [c.tf, c.vi], [c.to, c.vi], [c.tf, c.sib]]]);
    const c0 = await probe();
    // full brightness at each point: the renderer's own highlight of the line's whole channel
    const chan = async (vi) => { const part = await page.evaluate((v) => window.__editor.piece().voices[v].part, vi); await ed.click(await ed.where('channel', part)); return probe(); };
    const rv = await chan(c.vi), rs = await chan(c.sib);
    const ref = [rv[0], rv[1], rv[2], rs[3]];
    await page.keyboard.press('Escape');
    const r = (cs) => cs.map((x, i) => x / Math.max(1, ref[i]));
    const f = (xs) => xs.map((x) => x.toFixed(2)).join(' ');

    // the moment, from its block on the strip
    await ed.click(await ed.where('chordAt', c.strip, c.n));
    const sel = await page.evaluate(() => window.__editor.selection());
    check(sel?.kind === 'moment' && sel.id === c.id, `${id}: the block selects ${c.id} (got ${JSON.stringify(sel)})`);
    const m = r(await probe());
    await ed.shot(`${id}-moment`);
    console.log(`  moment: glide ${f([m[0]])}, flat ${f([m[1]])}, outside ${f([m[2]])}, other line in span ${f([m[3]])}`);
    check(m[0] > 0.9 && m[1] > 0.9 && Math.abs(m[0] - m[1]) < 0.1, `${id}: moment: glide and flat part both at full highlight`);
    check(m[3] > 0.9, `${id}: moment: its other line lit in the flat part`);
    check(m[2] < 0.5, `${id}: moment: the line outside the span stays dimmed`);

    // a note, clicked on the flat part
    await page.keyboard.press('Escape');
    const pt = await page.evaluate(([t, vi]) => { const p = window.__editor.voicesAt(t).find((x) => x.voice === vi); const b = document.getElementById('board').getBoundingClientRect(); return { x: b.left + p.x, y: b.top + p.y }; }, [c.tf, c.vi]);
    await ed.click(pt);
    const ns = await page.evaluate(() => window.__editor.selection());
    check(ns?.kind === 'note' && ns.voice === c.vi && ns.id === c.id, `${id}: a click on the flat part picks a note of ${c.id} (got ${JSON.stringify(ns)})`);
    const n = r(await probe());
    await ed.shot(`${id}-note`);
    console.log(`  note: glide ${f([n[0]])}, flat ${f([n[1]])}, outside ${f([n[2]])}, sibling ${f([n[3]])}`);
    check(n[0] > 0.9 && n[1] > 0.9 && Math.abs(n[0] - n[1]) < 0.1, `${id}: note: its line at full highlight in glide and flat part`);
    check(n[3] < m[3] - 0.15 && n[3] > m[2] + 0.15, `${id}: note: the moment's other line a step dimmer (${f([n[3]])}; lit ${f([m[3]])}, dimmed ~${f([m[2]])})`);
    check(n[2] < 0.5, `${id}: note: the line outside the span stays dimmed`);
    for (let i = 0; i < 3 && (await page.evaluate(() => window.__editor.selection())); i++) await page.keyboard.press('Escape');
    if (await page.evaluate(() => window.__editor.selection())) await page.evaluate(() => window.__editor.setTime(0));
    const back = await probe();
    check(back.every((x, i) => Math.abs(x - c0[i]) <= 3), `${id}: unselected picture back as it was`);
  }

  // ---- v9.3: blocks follow the sound (block = lit span; land tick at the moment's time; Float from its time)
  for (const [id, name] of [['night-sleeper', 'E♭ G A B♭ D'], ['crease', 'Em']]) {
    await ed.song(id);
    for (let i = 0; i < 3 && (await page.evaluate(() => window.__editor.selection())); i++) await page.keyboard.press('Escape');
    await ed.click(await ed.where('channel', 'Choir'));
    const n = (await page.evaluate(() => window.__editor.blocks('Choir'))).find((b) => b.label === name)?.n;
    if (!n) { check(false, `${id}: no Choir block "${name}"`); continue; }
    await ed.click(await ed.where('chordAt', 'Choir', n));
    await page.mouse.move(2, 2);
    const b = (await page.evaluate(() => window.__editor.blocks('Choir')))[n - 1];
    const sel = await page.evaluate(() => window.__editor.selection());
    const lit = await page.evaluate(() => window.__editor.lit());
    check(sel?.kind === 'moment' && sel.id === b.id, `${id}: the "${name}" block selects it`);
    console.log(`${id}: "${name}" at ${b.at.toFixed(2)} s, sounds ${b.a.toFixed(2)}–${b.z.toFixed(2)} s; block x ${b.x0.toFixed(1)}–${b.x1.toFixed(1)}, lit x ${lit?.map((x) => x.toFixed(1)).join('–')}, tick ${b.tick?.toFixed(1)} (time x ${b.xAt.toFixed(1)})`);
    check(!!lit && Math.abs(b.x0 - lit[0]) <= 2 && Math.abs(b.x1 - lit[1]) <= 2, `${id}: "${name}" block = lit span within 2 px (${(b.x0 - lit[0]).toFixed(1)}, ${(b.x1 - lit[1]).toFixed(1)})`);
    check(b.a < b.at - 0.1 && b.tick !== null && Math.abs(b.tick - b.xAt) <= 1 && b.tick > b.x0 + 4, `${id}: "${name}" lands: block starts before its time, tick at its time`);
    // the drawn outline: on the strip's top border, the selected block's outline spans the block
    const r = (await page.evaluate(() => window.__editor.layout())).strips.find((x) => x.label === 'Choir');
    const row = () => page.evaluate((y) => { const cv = document.getElementById('board'), d = window.devicePixelRatio || 1; return Array.from(cv.getContext('2d').getImageData(0, Math.round(y * d), cv.width, 1).data); }, r.y + 0.5);
    const on = await row();
    await page.keyboard.press('Escape');
    const off = await row(), d = await page.evaluate(() => window.devicePixelRatio || 1);
    const xs = []; for (let i = 0; i < on.length; i += 4) if (Math.abs(on[i] - off[i]) + Math.abs(on[i + 1] - off[i + 1]) + Math.abs(on[i + 2] - off[i + 2]) > 30) xs.push(i / 4 / d);
    const ox0 = Math.min(...xs), ox1 = Math.max(...xs);
    check(xs.length > 0 && Math.abs(ox0 - lit[0]) <= 2 && Math.abs(ox1 + 1 - lit[1]) <= 2, `${id}: "${name}" drawn outline ${ox0.toFixed(1)}–${(ox1 + 1).toFixed(1)} = lit span`);
    await ed.click(await ed.where('chordAt', 'Choir', n));
    await page.mouse.move(2, 2);
    await ed.shot(`${id}-block-follows-sound`);
    // set it to Float: its block starts at its time again, no tick
    await ed.click(`button[data-act="chord.arrive"][data-v="float"]`);
    const f = (await page.evaluate(() => window.__editor.blocks('Choir')))[n - 1], fl = await page.evaluate(() => window.__editor.lit());
    check(f.id === b.id && Math.abs(f.a - f.at) < 1e-6 && Math.abs(f.x0 - f.xAt) <= 1 && f.tick === null && !!fl && Math.abs(fl[0] - f.x0) <= 2 && Math.abs(fl[1] - f.x1) <= 2, `${id}: "${name}" on Float: block from its time (${f.x0.toFixed(1)} vs ${f.xAt.toFixed(1)}), no tick, = lit span`);
  }
  if (fails.length) throw new Error(fails.length + ' highlight check(s) failed');
};
