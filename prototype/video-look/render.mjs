// node prototype/video-look/render.mjs [stills|clips|all] [--dir=luminous] [--piece=kite-day]
// Bundles src/entry.ts (the real renderer and app video pipeline), renders frames in headless
// Chromium (muted, no audio is ever played) and writes JPEGs to frames/ and silent MP4 clips
// to clips/ (frames encoded offline by the gallery's `encode` tool when it is present).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { chromium } from '@playwright/test';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '../..');
const args = process.argv.slice(2);
const mode = args.find((a) => !a.startsWith('--')) ?? 'stills';
const opt = (k) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);

export const PIECES = {
  'night-sleeper': { file: 'examples/experiments/night-sleeper', mid: [40, 52.4] },
  'kite-day': { file: 'examples/songs/kite-day', mid: [22, 62] },
  crease: { file: 'examples/experiments/crease', mid: [35, 77.2] },
};
export const DIRS = ['today', 'luminous', 'panel', 'poster', 'drive'];
const PORTRAIT = { piece: 'night-sleeper', at: 'mid2' };
const CLIP = { piece: 'night-sleeper', from: 46.5, seconds: 7, fps: 30 };
const Q = 0.85;

const out = await build({
  configFile: false,
  logLevel: 'silent',
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env.DEV': 'false' },
  build: {
    write: false,
    minify: false,
    lib: { entry: path.join(here, 'src/entry.ts'), formats: ['iife'], name: 'videoLookStudy' },
  },
});
const code = (Array.isArray(out) ? out[0] : out).output[0].code;

const browser = await chromium.launch({ args: ['--mute-audio'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('page error', e.message));
page.on('console', (m) => m.type() === 'error' && console.error('console', m.text()));
await page.setContent('<!doctype html><canvas id="c"></canvas>');
await page.addScriptTag({ content: code });
for (const [name, p] of Object.entries(PIECES)) {
  const json = JSON.parse(fs.readFileSync(path.join(ROOT, `${p.file}.algorhythms.json`), 'utf8'));
  await page.evaluate(([n, j]) => ((window.__pieces ??= {})[n] = j), [name, json]);
}

async function shot(name, dir, aspect, size, tau, file) {
  const url = await page.evaluate(
    ([n, d, a, s, tau, q]) => {
      const c = document.getElementById('c');
      const r = window.study.frame(c, n, window.__pieces[n], d, a, s, tau);
      window.__last = r;
      return c.toDataURL('image/jpeg', q);
    },
    [name, dir, aspect, size, tau, Q],
  );
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
}

const info = (name, dir, aspect) =>
  page.evaluate(([n, d, a]) => window.study.info(n, window.__pieces[n], d, a), [name, dir, aspect]);

const dirs = opt('dir') ? [opt('dir')] : DIRS;
const pieces = opt('piece') ? [opt('piece')] : Object.keys(PIECES);

if (mode === 'stills' || mode === 'all') {
  const manifest = [];
  for (const dir of dirs) {
    for (const name of pieces) {
      const p = PIECES[name];
      const inf = await info(name, dir, '16:9');
      const moments = {
        open: dir === 'today' ? 1 : 1.2,
        mid1: inf.lead + p.mid[0],
        mid2: inf.lead + p.mid[1],
        end: dir === 'today' ? inf.music : inf.lead + inf.music + 4,
      };
      for (const [k, tau] of Object.entries(moments)) {
        const file = path.join(here, 'frames', dir, `${name}-${k}.jpg`);
        await shot(name, dir, '16:9', '1080', tau, file);
        manifest.push(path.relative(here, file));
      }
      if (name === PORTRAIT.piece) {
        const tau = moments[PORTRAIT.at];
        const pinf = await info(name, dir, '9:16');
        const file = path.join(here, 'frames', dir, `${name}-portrait.jpg`);
        await shot(name, dir, '9:16', '1080', pinf.lead + p.mid[1], file);
        void tau;
        manifest.push(path.relative(here, file));
      }
    }
    console.log('stills', dir);
  }
}

if (mode === 'clips' || mode === 'all') {
  const encoder = '/Users/raps/algorhythms/gallery/source/harness/encode';
  for (const dir of dirs.filter((d) => d !== 'today' || true)) {
    const tmp = path.join(here, '.tmp', dir);
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp, { recursive: true });
    const inf = await info(CLIP.piece, dir, '16:9');
    const n = CLIP.seconds * CLIP.fps;
    for (let k = 0; k < n; k++) {
      const tau = inf.lead + CLIP.from + k / CLIP.fps;
      await shot(CLIP.piece, dir, '16:9', '720', tau, path.join(tmp, `${String(k).padStart(4, '0')}.jpg`));
    }
    fs.mkdirSync(path.join(here, 'clips'), { recursive: true });
    const mp4 = path.join(here, 'clips', `${dir}.mp4`);
    if (fs.existsSync(encoder)) execFileSync(encoder, [tmp, String(CLIP.fps), mp4, '-', '2.2']);
    fs.rmSync(tmp, { recursive: true, force: true });
    console.log('clip', dir);
  }
}

// ---------------------------------------------------------------------------------------------
// V-B build: today (the base commit's code) vs new (this tree), through the app's own pipeline.
// `node prototype/video-look/render.mjs build [--base=8e1d924]` writes to build/ (gitignored): a
// contact sheet, the frames, luminance numbers, and a 7 s silent 720p clip of the new look.
// ---------------------------------------------------------------------------------------------

if (mode === 'build') {
  const OUT = path.join(here, 'build');
  const base = opt('base') ?? '8e1d924';
  const tree = path.join(OUT, '.base');
  fs.rmSync(tree, { recursive: true, force: true });
  fs.mkdirSync(tree, { recursive: true });
  execFileSync('sh', ['-c', `git archive ${base} src examples | tar -x -C "${tree}"`], { cwd: ROOT });
  const entry = fs.readFileSync(path.join(here, 'src/build-entry.ts'), 'utf8');
  fs.writeFileSync(path.join(tree, 'build-entry.ts'), entry.replaceAll('../../../src/', './src/'));
  const bundle = async (file) => {
    const r = await build({
      configFile: false,
      logLevel: 'silent',
      define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env.DEV': 'false' },
      build: { write: false, minify: false, lib: { entry: file, formats: ['iife'], name: 'b' } },
    });
    return (Array.isArray(r) ? r[0] : r).output[0].code;
  };
  const pages = {};
  for (const [look, file] of [
    ['today', path.join(tree, 'build-entry.ts')],
    ['new', path.join(here, 'src/build-entry.ts')],
  ]) {
    const pg = await browser.newPage();
    pg.on('pageerror', (e) => console.error(look, 'page error', e.message));
    await pg.setContent('<!doctype html><canvas id="c"></canvas>');
    await pg.addScriptTag({ content: await bundle(file) });
    for (const [name, p] of Object.entries(PIECES)) {
      const json = JSON.parse(fs.readFileSync(path.join(ROOT, `${p.file}.algorhythms.json`), 'utf8'));
      await pg.evaluate(([n, j]) => ((window.__pieces ??= {})[n] = j), [name, json]);
    }
    pages[look] = pg;
  }
  const grab = (look, name, aspect, size, tau, readout = true) =>
    pages[look].evaluate(
      ([n, a, s, tau, r]) => {
        const c = document.getElementById('c');
        window.build.frame(c, n, window.__pieces[n], a, s, tau, r);
        return c.toDataURL('image/png');
      },
      [name, aspect, size, tau, readout],
    );
  const write = (file, url) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
  };
  // Frames: opening (title in), two mid moments, the end card, and Night Sleeper at 9:16.
  const tiles = [];
  for (const [name, p] of Object.entries(PIECES)) {
    const inf = await pages.new.evaluate(([n]) => window.build.info(n, window.__pieces[n], '16:9'), [name]);
    const moments = { open: 2.5, mid1: p.mid[0], mid2: p.mid[1], end: inf.music + 6 };
    for (const look of ['today', 'new']) {
      for (const [k, tau] of Object.entries(moments)) {
        const file = path.join(OUT, 'frames', look, `${name}-${k}.png`);
        write(file, await grab(look, name, '16:9', '1080', tau));
        tiles.push({ look, name, k, file });
      }
    }
  }
  for (const look of ['today', 'new']) {
    const file = path.join(OUT, 'frames', look, `night-sleeper-portrait.png`);
    write(file, await grab(look, 'night-sleeper', '9:16', '1080', PIECES['night-sleeper'].mid[1]));
    tiles.push({ look, name: 'night-sleeper', k: 'portrait', file });
  }
  // Luminance: light above the background over the band, and mean luma of lit pixels, in the plot band (12–85 % of
  // the height, clear of title, HUD and readout text), at the two mid moments. A: the study's.
  const lum = {};
  const measure = await browser.newPage();
  for (const [name, p] of Object.entries(PIECES)) {
    for (const k of ['mid1', 'mid2']) {
      const srcs = {
        today: fs.readFileSync(path.join(OUT, 'frames', 'today', `${name}-${k}.png`)).toString('base64'),
        new: fs.readFileSync(path.join(OUT, 'frames', 'new', `${name}-${k}.png`)).toString('base64'),
        A: execFileSync('git', ['show', `v-look:prototype/video-look/frames/luminous/${name}-${k}.jpg`], {
          cwd: ROOT,
          maxBuffer: 1 << 26,
        }).toString('base64'),
      };
      for (const [look, b64] of Object.entries(srcs)) {
        const mime = look === 'A' ? 'image/jpeg' : 'image/png';
        const r = await measure.evaluate(
          async ([b64, mime]) => {
            const img = new Image();
            img.src = `data:${mime};base64,${b64}`;
            await img.decode();
            const c = document.createElement('canvas');
            c.width = img.width;
            c.height = img.height;
            const g = c.getContext('2d');
            g.drawImage(img, 0, 0);
            const y0 = Math.round(img.height * 0.12);
            const y1 = Math.round(img.height * 0.85);
            const d = g.getImageData(0, y0, img.width, y1 - y0).data;
            // Light above the background (the band's median): over the band, and over lit pixels
            // (≥ 16 levels above it).
            const px = d.length / 4;
            const ls = new Float32Array(px);
            const hist = new Uint32Array(256);
            for (let i = 0; i < px; i++) {
              const l = 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2];
              ls[i] = l;
              hist[Math.min(255, Math.round(l))]++;
            }
            let med = 0;
            for (let acc = 0; med < 255 && (acc += hist[med]) < px / 2; med++);
            let all = 0;
            let lit = 0;
            let n = 0;
            for (let i = 0; i < px; i++) {
              const up = Math.max(0, ls[i] - med);
              all += up;
              if (up >= 16) {
                lit += ls[i];
                n++;
              }
            }
            return { frame: all / px, lit: n ? lit / n : 0, share: n / px };
          },
          [b64, mime],
        );
        ((lum[name] ??= {})[look] ??= []).push(r);
      }
    }
  }
  const avg = (rs, f) => rs.reduce((a, r) => a + r[f], 0) / rs.length;
  const table = {};
  for (const [name, by] of Object.entries(lum)) {
    table[name] = Object.fromEntries(
      Object.entries(by).map(([look, rs]) => [
        look,
        { frame: +avg(rs, 'frame').toFixed(2), lit: +avg(rs, 'lit').toFixed(1), litShare: +(100 * avg(rs, 'share')).toFixed(2) },
      ]),
    );
  }
  fs.writeFileSync(path.join(OUT, 'luminance.json'), JSON.stringify(table, null, 2));
  console.log(JSON.stringify(table, null, 1));
  // The contact sheet: per piece a row of today and a row of new (opening, mid, mid, end), then
  // Night Sleeper at 9:16 (today | new).
  const TW = 640;
  const TH = 360;
  const PAD = 12;
  const LABEL = 26;
  const names = Object.keys(PIECES);
  const rows = names.length * 2;
  const W = PAD + 4 * (TW + PAD) + 2 * (202 + PAD);
  const H = PAD + rows * (TH + LABEL + PAD);
  const files = Object.fromEntries(tiles.map((t) => [`${t.look}|${t.name}|${t.k}`, fs.readFileSync(t.file).toString('base64')]));
  const sheet = await measure.evaluate(
    async ([files, names, TW, TH, PAD, LABEL, W, H]) => {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const g = c.getContext('2d');
      g.fillStyle = '#16181c';
      g.fillRect(0, 0, W, H);
      g.font = '15px ui-monospace, Menlo, monospace';
      const load = async (b64) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        return img;
      };
      let row = 0;
      for (const name of names) {
        for (const look of ['today', 'new']) {
          const y = PAD + row * (TH + LABEL + PAD);
          ['open', 'mid1', 'mid2', 'end'].forEach(() => {});
          let col = 0;
          for (const k of ['open', 'mid1', 'mid2', 'end']) {
            const x = PAD + col * (TW + PAD);
            g.fillStyle = look === 'new' ? '#ffd27a' : '#9aa3ad';
            g.fillText(`${look.toUpperCase()}  ${name}  ${k}`, x, y + 17);
            g.drawImage(await load(files[`${look}|${name}|${k}`]), x, y + LABEL, TW, TH);
            col++;
          }
          row++;
        }
      }
      // Portrait pair at the right, spanning the top rows.
      const pw = 202;
      const ph = Math.round((pw * 16) / 9);
      ['today', 'new'].forEach(() => {});
      let k = 0;
      for (const look of ['today', 'new']) {
        const x = PAD + 4 * (TW + PAD) + k * (pw + PAD);
        g.fillStyle = look === 'new' ? '#ffd27a' : '#9aa3ad';
        g.fillText(`${look.toUpperCase()} 9:16`, x, PAD + 17);
        g.drawImage(await load(files[`${look}|night-sleeper|portrait`]), x, PAD + LABEL, pw, ph);
        k++;
      }
      return c.toDataURL('image/jpeg', 0.88);
    },
    [files, names, TW, TH, PAD, LABEL, W, H],
  );
  write(path.join(OUT, 'contact-sheet.jpg'), sheet);
  // Thumbnail (new), for a look.
  const th = await pages.new.evaluate(([n]) => {
    const c = document.getElementById('c');
    window.build.thumb(c, n, window.__pieces[n], 'whole');
    return c.toDataURL('image/jpeg', 0.9);
  }, ['night-sleeper']);
  write(path.join(OUT, 'frames', 'new', 'night-sleeper-thumbnail.jpg'), th);
  // The clip.
  if (!args.includes('--no-clip')) {
    const encoder = '/Users/raps/algorhythms/gallery/source/harness/encode';
    const tmp = path.join(OUT, '.tmp-clip');
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp, { recursive: true });
    for (let k = 0; k < CLIP.seconds * CLIP.fps; k++) {
      const url = await pages.new.evaluate(
        ([n, tau]) => {
          const c = document.getElementById('c');
          window.build.frame(c, n, window.__pieces[n], '16:9', '720', tau, true);
          return c.toDataURL('image/jpeg', 0.92);
        },
        [CLIP.piece, CLIP.from + k / CLIP.fps],
      );
      write(path.join(tmp, `${String(k).padStart(4, '0')}.jpg`), url);
    }
    const mp4 = path.join(OUT, 'night-sleeper-46.5-53.5.mp4');
    if (fs.existsSync(encoder)) execFileSync(encoder, [tmp, String(CLIP.fps), mp4, '-', '2.2']);
    else console.error('no encoder: frames left in', tmp);
    if (fs.existsSync(mp4)) fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log('build written to', OUT);
}

await browser.close();
