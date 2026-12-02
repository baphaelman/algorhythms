// Bundles a TS entry (importing the real src/core, src/render, src/dsp read-only) with the repo's rolldown.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const req = createRequire(fs.realpathSync(path.join(root, 'node_modules/vite/package.json')));
const { rolldown } = await import(req.resolve('rolldown'));

/** Bundle `entry` to one string of JS. format: 'iife' (browser) or 'esm' (node checks). */
export async function bundle(entry, format = 'iife', { minify = false } = {}) {
  const b = await rolldown({ input: path.resolve(here, entry), platform: format === 'iife' ? 'browser' : 'node', logLevel: 'warn' });
  const { output } = await b.generate({ format, minify, codeSplitting: false });
  await b.close();
  return output[0].code;
}
