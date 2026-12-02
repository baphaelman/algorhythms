import { compile } from '../../../src/core/compiler/compile';
import fs from 'node:fs';
const p = JSON.parse(fs.readFileSync(process.env.SONG!, 'utf8'));
const s = compile(p);
console.log(s.diagnostics.map(d => `${d.code} ${d.momentId} ${d.message}`).join('\n'));
s.voices.forEach((v, i) => console.log(p.voices[i].id, p.voices[i].part, v.segments.length, v.lives.length));
console.log(JSON.stringify(p.moments.filter((m: any) => m.beatGen && m.type === 'chord')));
