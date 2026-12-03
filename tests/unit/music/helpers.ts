// Shared helpers for the Music model tests: the bundled pieces, parsed.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parsePiece } from '../../../src/core/schema';
import type { Piece } from '../../../src/core/types';

const ROOT = join(import.meta.dirname, '../../../examples');
/** Every bundled piece, relative to examples/ (`songs/late-bloom.algorhythms.json`). */
export const EXAMPLES = ['', 'songs', 'experiments'].flatMap((d) =>
  readdirSync(join(ROOT, d))
    .filter((f) => f.endsWith('.algorhythms.json'))
    .map((f) => (d ? `${d}/${f}` : f)),
);
export function loadExample(rel: string): Piece {
  const r = parsePiece(JSON.parse(readFileSync(join(ROOT, rel), 'utf8')));
  if (!r.ok) throw new Error(`${rel}: ${r.errors.join('; ')}`);
  return r.piece;
}
