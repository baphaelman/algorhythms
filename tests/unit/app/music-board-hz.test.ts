// The Music board's heads: no Hz beside the playhead unless the board's HZ toggle is on (owner,
// 2026-12-03). Draws with the board's style into a recording context.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compile } from '../../../src/core/compiler/compile';
import { parsePiece } from '../../../src/core/schema';
import { drawScore, tokensOf, type Ctx2D } from '../../../src/render';
import { boardStyle } from '../../../src/app/ui/music/score';

const r = parsePiece(
  JSON.parse(
    readFileSync(
      join(import.meta.dirname, '../../../examples/songs/kite-day.algorhythms.json'),
      'utf8',
    ),
  ),
);
if (!r.ok) throw new Error(r.errors.join('; '));
const SCORE = compile(r.piece);
const T = SCORE.duration * 0.42;

/** The texts a draw writes. */
function texts(hz: boolean, playing: boolean): string[] {
  const out: string[] = [];
  const st: Record<string, unknown> = { globalAlpha: 1 };
  const ctx = new Proxy(st, {
    get(t, p: string) {
      if (p === 'measureText') return (s: string) => ({ width: s.length * 6 });
      if (p === 'createLinearGradient') return () => ({ addColorStop() {} });
      if (p === 'fillText') return (s: string) => out.push(s);
      if (p in t) return t[p];
      return () => undefined;
    },
    set(t, p: string, v: unknown) {
      t[p] = v;
      return true;
    },
  }) as unknown as Ctx2D;
  const style = boardStyle({
    compiled: SCORE,
    cam: { start: T - 7, window: 20 },
    tokens: tokensOf('dark'),
    dark: true,
    colors: 'pitch',
    oklch: false,
    customColors: [],
    t: T,
    playing,
    futureOpacity: 1,
    hz,
  });
  drawScore(ctx, SCORE, { start: T - 7, window: 20 }, style, T, { width: 900, height: 500 }, 2);
  return out;
}
const headHz = (xs: string[]) => xs.filter((x) => /^\d+\.\d\d Hz$/.test(x)).length;

describe('the Music board’s heads', () => {
  it('playing with HZ off: no Hz beside the playhead', () => {
    expect(headHz(texts(false, true))).toBe(0);
  });
  it('playing with HZ on: the heads have their Hz', () => {
    expect(headHz(texts(true, true))).toBeGreaterThan(0);
  });
  it('stopped: no heads either way', () => {
    expect(headHz(texts(true, false))).toBe(0);
  });
});
