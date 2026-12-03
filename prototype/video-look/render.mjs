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

await browser.close();
