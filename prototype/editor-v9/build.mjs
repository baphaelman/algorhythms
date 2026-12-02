// node prototype/editor-v9/build.mjs : bundles src/main.ts (with the real src/core, src/render and pure src/app modules) into index.html.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundle } from './bundle.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
const js = await bundle('src/main.ts', 'iife', { minify: true });
const html = fs.readFileSync(path.join(here, 'template.html'), 'utf8').replace('/*__SCRIPT__*/', () => js.replace(/<\/script/gi, '<\\/script'));
fs.writeFileSync(path.join(here, 'index.html'), html);
console.log('index.html', (html.length / 1024).toFixed(0) + ' KB');
