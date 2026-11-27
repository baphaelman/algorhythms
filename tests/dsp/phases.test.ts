/**
 * Harmonic phases (M13 K4, `Timbre.phase`): formant timbres default to phases fitted to their
 * spectrum, lowering the crest factor of their tables by about 3 dB; other timbres keep the fixed
 * sequence bit for bit, and `phase: 'fixed'` brings the old tables back.
 */

import { describe, expect, it } from 'vitest';
import { BUILTIN_TIMBRES } from '../../src/core/timbres';
import type { Timbre } from '../../src/core/types';
import {
  buildWavetables,
  MIP_BASE_HZ,
  WAVETABLE_SIZE,
  WAVETABLE_STRIDE,
  usesLowCrest,
} from '../../src/dsp/wavetable';

const RATE = 48000;
const PITCHES = [98, 131, 196, 262, 392, 523];

/** Crest factor (dB) of the table read at `hz`. */
function crest(t: Timbre, hz: number): number {
  const set = buildWavetables(t, RATE);
  const o = Math.floor(Math.log2(hz / MIP_BASE_HZ) * set.mipsPerOctave) * WAVETABLE_STRIDE;
  let peak = 0;
  let power = 0;
  for (let i = 0; i < WAVETABLE_SIZE; i++) {
    const x = set.data[o + i];
    peak = Math.max(peak, Math.abs(x));
    power += x * x;
  }
  return 20 * Math.log10(peak / Math.sqrt(power / WAVETABLE_SIZE));
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Crease's custom syllables: every partial equal, two sung vowels. */
const FLAT_FORMANT: Timbre = {
  ...BUILTIN_TIMBRES.choir,
  harmonics: Array.from({ length: 24 }, () => 1),
  formants: [
    { hz: 500, bw: 120, gain: 1 },
    { hz: 1500, bw: 160, gain: 0.4 },
  ],
};

describe('harmonic phases', () => {
  for (const [name, t] of [
    ['choir', BUILTIN_TIMBRES.choir],
    ['flat formant', FLAT_FORMANT],
  ] as const) {
    it(`${name}: the default phases lower the crest factor by ≥ 2.5 dB on average`, () => {
      const fixed = PITCHES.map((hz) => crest({ ...t, phase: 'fixed' }, hz));
      const fitted = PITCHES.map((hz) => crest(t, hz));
      expect(mean(fixed) - mean(fitted)).toBeGreaterThan(2.5);
      for (let i = 0; i < PITCHES.length; i++) expect(fitted[i]).toBeLessThan(fixed[i] + 0.5);
    });
  }

  it('timbres without formants keep the fixed phases (bit-identical tables)', () => {
    for (const [name, t] of Object.entries(BUILTIN_TIMBRES)) {
      if (t.formants) continue;
      expect(usesLowCrest(t), name).toBe(false);
      const a = buildWavetables(t, RATE);
      const b = buildWavetables({ ...t, phase: 'fixed' }, RATE);
      expect(a.data).toEqual(b.data);
      expect(a.coherence).toEqual(b.coherence);
    }
  });

  it("'low-crest' applies to any timbre and keeps the spectrum (same RMS at middle C)", () => {
    const organ = BUILTIN_TIMBRES.organ;
    expect(usesLowCrest({ ...organ, phase: 'low-crest' })).toBe(true);
    const rms = (t: Timbre) => {
      const set = buildWavetables(t, RATE);
      const o = Math.floor(Math.log2(262 / MIP_BASE_HZ) * set.mipsPerOctave) * WAVETABLE_STRIDE;
      let p = 0;
      for (let i = 0; i < WAVETABLE_SIZE; i++) p += set.data[o + i] ** 2;
      return Math.sqrt(p / WAVETABLE_SIZE);
    };
    expect(rms({ ...organ, phase: 'low-crest' })).toBeCloseTo(rms(organ), 6);
    expect(rms(BUILTIN_TIMBRES.choir)).toBeCloseTo(
      rms({ ...BUILTIN_TIMBRES.choir, phase: 'fixed' }),
      6,
    );
  });

  it('the fit is deterministic', () => {
    expect(buildWavetables(BUILTIN_TIMBRES.choir, RATE).data).toEqual(
      buildWavetables(structuredClone(BUILTIN_TIMBRES.choir), RATE).data,
    );
  });
});
