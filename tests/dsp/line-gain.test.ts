/**
 * One line louder (M13 K4, `Piece.lineGains`): a part's top line (or bottom, or note n) gets a dB
 * offset that part-level `level` moments don't overwrite; when another line becomes the top it
 * takes the offset over 50 ms. Measured offline (the soloed line's RMS against the same piece
 * without the offset), never by ear.
 */

import { describe, expect, it, vi } from 'vitest';
import { DRY_MIX } from '../../src/audio/fixtures/scores';
import { renderOffline } from '../../src/audio/offline';
import { compile } from '../../src/core/compiler/compile';
import { flatten, unflatten } from '../../src/core/flat';
import type { LineGain, Piece } from '../../src/core/types';
import { BLOCK_FRAMES } from '../../src/dsp/constants';
import { piece, type MomentInput } from '../unit/core/compiler-fixtures';
import { RATE } from './helpers';

vi.setConfig({ testTimeout: 60_000 });

/** C E G on part A; at 2 s a level moment on the part takes it to 0.5. */
function chordPiece(lineGains?: LineGain[], more: MomentInput[] = []): Piece {
  const p = piece({
    pool: 3,
    start: [60, 64, 67],
    moments: [
      { type: 'level', at: 2, gain: 0.5, over: 0.2, target: { part: 'A' } } as MomentInput,
      ...more,
    ],
    end: { at: 5, fade: 0.3 },
  });
  for (const v of p.voices) {
    v.part = 'A';
    v.timbre = 'organ';
  }
  if (lineGains) p.lineGains = lineGains;
  return p;
}

/** RMS (dB) of voice v alone over [a, b] s. */
function soloDb(p: Piece, v: number, a: number, b: number): number {
  const q = structuredClone(p);
  q.voices[v].solo = true;
  const frames = Math.ceil((5.5 * RATE) / BLOCK_FRAMES) * BLOCK_FRAMES;
  const out = renderOffline({ score: compile(q), mix: DRY_MIX, sampleRate: RATE }, frames).left;
  let s = 0;
  for (let i = Math.floor(a * RATE); i < Math.floor(b * RATE); i++) s += out[i] * out[i];
  return 10 * Math.log10(s / ((b - a) * RATE));
}

describe('one line louder', () => {
  it('the top line is +6 dB, before and after a part-level moment', () => {
    const plain = chordPiece();
    const loud = chordPiece([{ part: 'A', line: 'top', db: 6 }]);
    const s = compile(loud);
    const top = s.voices.findIndex((v) => v.segments[0]?.p0 === 67);
    expect(s.voices[top].trim).toHaveLength(1);
    expect(s.voices[top].trim![0]).toMatchObject({ t: 0, over: 0 });
    expect(s.voices[top].trim![0].gain).toBeCloseTo(10 ** (6 / 20), 12);
    expect(s.voices.filter((v) => v.trim).length).toBe(1);
    // The part-level moment still sets every line's level.
    expect(s.voices.every((v) => v.level.some((c) => c.gain === 0.5))).toBe(true);
    for (const [a, b] of [
      [0.5, 1.5],
      [3, 4.5],
    ]) {
      expect(soloDb(loud, top, a, b) - soloDb(plain, top, a, b)).toBeCloseTo(6, 1);
      const low = (top + 1) % 3;
      expect(soloDb(loud, low, a, b) - soloDb(plain, low, a, b)).toBeCloseTo(0, 3);
    }
    // Through the flat layout and back.
    expect(unflatten(flatten(s)).voices[top].trim).toEqual(s.voices[top].trim);
  });

  it('note n and bottom; rules on one voice multiply', () => {
    const s = compile(
      chordPiece([
        { part: 'A', line: 2, db: -6 },
        { part: 'A', line: 'bottom', db: 3 },
      ]),
    );
    expect(s.voices[1].trim?.[0]).toMatchObject({ t: 0, over: 0 });
    expect(s.voices[1].trim![0].gain).toBeCloseTo(10 ** (-6 / 20), 12);
    const bottom = s.voices.findIndex((v) => v.segments[0]?.p0 === 60);
    expect(s.voices[bottom].trim?.at(-1)?.gain).toBeCloseTo(
      10 ** (3 / 20) * (bottom === 1 ? 10 ** (-6 / 20) : 1),
      9,
    );
  });

  it('a new top line takes the offset over 50 ms when lines cross', () => {
    // At 2.5 s the top note glides below the others (a pin), so the E line becomes the top.
    const first = compile(chordPiece());
    const was = first.voices.findIndex((v) => v.segments[0]?.p0 === 67);
    const p = chordPiece(
      [{ part: 'A', line: 'top', db: 6 }],
      [
        {
          type: 'pin',
          at: 2.5,
          voice: first.voices[was].id,
          pitch: 55,
          glide: { length: 0.5 },
        } as MomentInput,
      ],
    );
    const s = compile(p);
    const tr = s.voices.map((v) => v.trim ?? []);
    const g = s.voices.flatMap((v) => v.trim ?? [])[0].gain;
    expect(g).toBeCloseTo(10 ** (6 / 20), 12);
    const mid = s.voices.findIndex((v) => v.segments[0]?.p0 === 64);
    expect(tr[was][0]).toEqual({ t: 0, gain: g, over: 0 });
    const down = tr[was].find((c) => c.gain === 1)!;
    const up = tr[mid].find((c) => c.gain === g)!;
    expect(down.t).toBeGreaterThan(2.5);
    expect(down.t).toBeLessThan(3);
    expect(up.t).toBe(down.t);
    expect(up.over).toBe(0.05);
  });
});
