/**
 * Per-hit syllables (M13 K4, `PulseMoment.syllables`): each hit switches its voice's timbre, or on
 * a formant timbre sings its vowel; the voice goes back to its own timbre when the pulse ends.
 * Checked in the compiled timbre timeline and in an offline render (each hit's spectrum), never by
 * ear.
 */

import { describe, expect, it, vi } from 'vitest';
import { DRY_MIX } from '../../src/audio/fixtures/scores';
import { renderOffline } from '../../src/audio/offline';
import { compile } from '../../src/core/compiler/compile';
import { BUILTIN_TIMBRES } from '../../src/core/timbres';
import { parseSyllables, syllableVowel } from '../../src/core/syllables';
import type { CompiledScore, Piece } from '../../src/core/types';
import { BLOCK_FRAMES, LIMITER_LOOKAHEAD } from '../../src/dsp/constants';
import { piece, type MomentInput } from '../unit/core/compiler-fixtures';
import { RATE } from './helpers';
import { powerSpectrum } from './spectrum';

vi.setConfig({ testTimeout: 60_000 });

/** One line on A3 (`timbre`), pulsed every 0.5 s from 1 s to 5 s with `syllables`. */
function sylPiece(timbre: string, syllables: string[] | undefined): Piece {
  const p = piece({
    pool: 1,
    start: [57],
    moments: [
      {
        type: 'pulse',
        at: 1,
        until: 5,
        step: 0.5,
        pattern: [1],
        decay: 0.3,
        floor: 0.5,
        mode: 'together',
        ...(syllables ? { syllables } : {}),
      } as MomentInput,
    ],
    end: { at: 6, fade: 0.3 },
  });
  p.voices[0].timbre = timbre;
  p.timbres = { ...p.timbres, dm: { ...BUILTIN_TIMBRES.choir, harmonics: [1, 0.2] } };
  return p;
}

const presets = (s: CompiledScore) => s.voices[0].timbre.map((c) => [c.t, c.preset]);

describe('syllables', () => {
  it('parse and vowels', () => {
    expect(parseSyllables('dm-ba - dm, ba')).toEqual(['dm', 'ba', 'dm', 'ba']);
    expect(['ba', 'dm', 'kee', 'hoo'].map(syllableVowel)).toEqual(['a', 'm', 'e', 'o']);
  });

  it('each hit sets its timbre or vowel; the pulse end restores the voice’s timbre', () => {
    const s = compile(sylPiece('choir', ['dm', 'ba', 'ti']));
    expect(presets(s)).toEqual([
      [0, 'choir'],
      [1, 'dm'],
      [1.5, 'choir~a'],
      [2, 'choir~i'],
      [2.5, 'dm'],
      [3, 'choir~a'],
      [3.5, 'choir~i'],
      [4, 'dm'],
      [4.5, 'choir~a'],
      [5, 'choir'],
    ]);
    // No syllables, or a timbre without formants: vowels change nothing.
    expect(presets(compile(sylPiece('choir', undefined)))).toEqual([[0, 'choir']]);
    expect(presets(compile(sylPiece('glass', ['ba', 'ti'])))).toEqual([[0, 'glass']]);
  });

  it('the vowels sound: “ee” hits have a high second formant, “oo” hits none', () => {
    const score = compile(sylPiece('choir', ['ti', 'du']));
    const frames = Math.ceil((6.5 * RATE) / BLOCK_FRAMES) * BLOCK_FRAMES;
    const out = renderOffline({ score, mix: DRY_MIX, sampleRate: RATE }, frames).left;
    const lag = Math.round(LIMITER_LOOKAHEAD * RATE);
    const N = 8192;
    /** Power share between 1.9 and 2.7 kHz in the 0.17 s after the hit at t. */
    const f2 = (t: number) => {
      const p = powerSpectrum(out, Math.floor((t + 0.03) * RATE) + lag, N);
      let all = 0;
      let band = 0;
      for (let k = 1; k < p.length; k++) {
        const hz = (k * RATE) / N;
        all += p[k];
        if (hz > 1900 && hz < 2700) band += p[k];
      }
      return band / all;
    };
    for (const t of [1, 2, 3]) expect(f2(t)).toBeGreaterThan(5 * f2(t + 0.5));
  });
});
