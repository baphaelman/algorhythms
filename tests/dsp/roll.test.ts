/**
 * Roll (M13 K4, `Glide.roll`): a struck line re-strikes every `roll` s while it glides, at the
 * gliding pitch. Counted in the compiled pulse records and in an offline render (onsets: the
 * envelope jumping up), never by ear. Not for sustained timbres, nor under a pulse.
 */

import { describe, expect, it, vi } from 'vitest';
import { DRY_MIX } from '../../src/audio/fixtures/scores';
import { renderOffline } from '../../src/audio/offline';
import { compile } from '../../src/core/compiler/compile';
import type { CompiledScore, Piece } from '../../src/core/types';
import { BLOCK_FRAMES, LIMITER_LOOKAHEAD } from '../../src/dsp/constants';
import { piece, type MomentInput } from '../unit/core/compiler-fixtures';
import { RATE } from './helpers';

vi.setConfig({ testTimeout: 60_000 });

/** One line on A3, gliding up a fifth over 4–6 s (roll `roll`), timbre `timbre`. */
function rollPiece(timbre: string, roll?: number, extra: MomentInput[] = []): Piece {
  const p = piece({
    pool: 2,
    start: [57],
    glide: { stagger: 0, jitter: 0 },
    moments: [
      {
        type: 'chord',
        at: 4,
        notes: { kind: 'pitches', pitches: [64] },
        voicing: 'nearest',
        assign: 'ordered',
        glide: { length: 2, ...(roll !== undefined ? { roll } : {}) },
      } as MomentInput,
      ...extra,
    ],
    end: { at: 8, fade: 0.5 },
  });
  for (const v of p.voices) v.timbre = timbre;
  return p;
}

const strikes = (s: CompiledScore, a: number, b: number) =>
  s.voices[0].pulse?.filter((r) => r.hit && r.strike && r.t > a && r.t < b).map((r) => r.t) ?? [];

/** Onsets in [a, b] s: 5 ms RMS frames rising ≥ 6 dB over the frame 20 ms before. */
function onsets(score: CompiledScore, a: number, b: number): number {
  const frames = Math.ceil((8.5 * RATE) / BLOCK_FRAMES) * BLOCK_FRAMES;
  const out = renderOffline({ score, mix: DRY_MIX, sampleRate: RATE }, frames).left;
  const lag = Math.round(LIMITER_LOOKAHEAD * RATE);
  const W = Math.round(0.005 * RATE);
  const rms = (i: number) => {
    let s = 0;
    for (let k = i; k < i + W; k++) s += out[k] * out[k];
    return Math.sqrt(s / W);
  };
  let n = 0;
  let last = -Infinity;
  for (let t = a; t < b; t += 0.005) {
    const i = Math.floor(t * RATE) + lag;
    if (rms(i) > 2 * rms(i - 4 * W) && t - last > 0.05) {
      n++;
      last = t;
    }
  }
  return n;
}

describe('roll', () => {
  it('a struck line re-strikes every roll seconds while it glides', () => {
    const s = compile(rollPiece('pluck', 0.25));
    const t = strikes(s, 4, 6.01);
    expect(t.length).toBe(7);
    t.forEach((x, k) => expect(x).toBeCloseTo(4.25 + 0.25 * k, 9));
    // Without a roll: none.
    expect(strikes(compile(rollPiece('pluck')), 4, 6.01)).toEqual([]);
  });

  it('the re-strikes sound, riding the glide', () => {
    expect(onsets(compile(rollPiece('pluck')), 4.1, 5.9)).toBe(0);
    expect(onsets(compile(rollPiece('pluck', 0.25)), 4.1, 5.9)).toBe(7);
  });

  it('only for struck timbres, not under a pulse, and roll 0 turns a default off', () => {
    expect(strikes(compile(rollPiece('choir', 0.25)), 4, 6.01)).toEqual([]);
    const pulsed = compile(
      rollPiece('pluck', 0.25, [
        {
          type: 'pulse',
          at: 3,
          until: 7,
          step: 0.5,
          pattern: [1],
          decay: 0.2,
          floor: 0.3,
          mode: 'together',
        } as MomentInput,
      ]),
    );
    expect(strikes(pulsed, 4, 6.01).every((t) => Math.abs(((t - 3) / 0.5) % 1) < 1e-9)).toBe(true);
    const p = rollPiece('pluck', 0);
    p.defaults.glide.roll = 0.25;
    expect(strikes(compile(p), 4, 6.01)).toEqual([]);
  });
});
