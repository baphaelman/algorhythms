// node checks/run-ts.mjs <file.ts> : bundle a TS check for node and run it.
import { bundle } from '../bundle.mjs';
import fs from 'node:fs'; import path from 'node:path';
const code = await bundle(process.argv[2], 'esm');
const out = path.join(path.dirname(new URL(import.meta.url).pathname), '.tmp-' + path.basename(process.argv[2]) + '.mjs');
fs.writeFileSync(out, code);
try { await import(out); } finally { fs.rmSync(out); }
