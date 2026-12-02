// Bundles a TS entry (importing the real src/core, src/render and pure src/app modules read-only)
// with the repo's rolldown. A few app modules that reach the React store, workers or the network
// are replaced by small stubs (stubs/): see BUILD-NOTES.md.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const req = createRequire(fs.realpathSync(path.join(root, 'node_modules/vite/package.json')));
const { rolldown } = await import(req.resolve('rolldown'));

const STUBS = {
  'src/app/store': 'stubs/store.ts',
  'src/app/poster-qr': 'stubs/poster-qr.ts',
  'src/audio/export-client': 'stubs/export-client.ts',
  'src/audio/stems-client': 'stubs/export-client.ts',
};
const stubPlugin = {
  name: 'v9-stubs',
  resolveId(source, importer) {
    if (source === 'zustand') return path.join(here, 'stubs/zustand.ts');
    if (!importer || !source.startsWith('.')) return null;
    const abs = path.resolve(path.dirname(importer), source).replace(/\.tsx?$/, '');
    const rel = path.relative(root, abs);
    return STUBS[rel] ? path.join(here, STUBS[rel]) : null;
  },
};

/** Bundle `entry` to one string of JS. format: 'iife' (browser) or 'esm' (node checks). */
export async function bundle(entry, format = 'iife', { minify = false } = {}) {
  const b = await rolldown({ input: path.resolve(here, entry), platform: format === 'iife' ? 'browser' : 'node', logLevel: 'warn', plugins: [stubPlugin] });
  const { output } = await b.generate({ format, minify, codeSplitting: false });
  await b.close();
  return output[0].code;
}
