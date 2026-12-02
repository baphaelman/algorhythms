/**
 * Noise-only timbres (M13 K4): `noise.only` turns the tone off and `noise.hz` centres the band at
 * fixed Hz, so a hi-hat needs no carrier at MIDI 109. Measured offline: the band's centre doesn't
 * move with the pitch, nothing sits at the voice's harmonics, and the level is `level` × a unit
 * sine's RMS (as for breath noise).
 */
import { describe, expect, it } from 'vitest';
import { DRY_MIX, makeScore } from '../../src/audio/fixtures/scores';
import { renderOffline } from '../../src/audio/offline';
import { BUILTIN_TIMBRES } from '../../src/core/timbres';
import type { Timbre } from '../../src/core/types';
import { BLOCK_FRAMES } from '../../src/dsp/constants';
import { RATE } from './helpers';
import { powerSpectrum } from './spectrum';

const HAT: Timbre = {
  ...BUILTIN_TIMBRES.sine,
  harmonics: [1, 0.5, 0.3],
  noise: { level: 0.5, bandwidth: 0.3, hz: 8000, only: true },
};

function held(t: Timbre, pitch: number): Float32Array {
  const frames = Math.ceil((2 * RATE) / BLOCK_FRAMES) * BLOCK_FRAMES;
  return renderOffline(
    {
      score: makeScore([{ start: pitch, timbre: 'x' }], 3),
      mix: DRY_MIX,
      timbres: { x: t },
      sampleRate: RATE,
    },
    frames,
  ).left;
}

const N = 16384;
/** Power-weighted mean frequency of the spectrum (Hz). */
function centroid(p: Float64Array): number {
  let w = 0;
  let s = 0;
  for (let k = 1; k < p.length; k++) {
    w += p[k];
    s += p[k] * ((k * RATE) / N);
  }
  return s / w;
}
/** Share of the power within ±3 bins of the first harmonics of `hz`. */
function harmonicShare(p: Float64Array, hz: number): number {
  let all = 0;
  let near = 0;
  for (let k = 1; k < p.length; k++) all += p[k];
  for (let n = 1; n <= 3; n++) {
    const b = Math.round((n * hz * N) / RATE);
    for (let k = b - 3; k <= b + 3; k++) near += p[k] ?? 0;
  }
  return near / all;
}
const hzOf = (p: number) => 440 * 2 ** ((p - 69) / 12);

describe('noise-only timbre', () => {
  it('the band stays at its own centre whatever the pitch, and the tone is off', () => {
    const lo = powerSpectrum(held(HAT, 45), RATE / 2, N);
    const hi = powerSpectrum(held(HAT, 81), RATE / 2, N);
    expect(centroid(lo)).toBeGreaterThan(7000);
    expect(centroid(lo)).toBeLessThan(9000);
    expect(Math.abs(centroid(lo) - centroid(hi))).toBeLessThan(400);
    expect(harmonicShare(lo, hzOf(45))).toBeLessThan(0.01);
    // The same timbre with the tone on puts most of its power on the harmonics.
    const toned = powerSpectrum(
      held({ ...HAT, noise: { ...HAT.noise!, only: undefined } }, 45),
      RATE / 2,
      N,
    );
    expect(harmonicShare(toned, hzOf(45))).toBeGreaterThan(0.5);
  });

  it('its RMS is level × a unit sine’s RMS', () => {
    const x = held(HAT, 60);
    let s = 0;
    for (let i = RATE / 2; i < RATE * 1.5; i++) s += x[i] * x[i];
    const sine = held(BUILTIN_TIMBRES.sine, 60);
    let q = 0;
    for (let i = RATE / 2; i < RATE * 1.5; i++) q += sine[i] * sine[i];
    const db = 10 * Math.log10(s / q);
    expect(db).toBeGreaterThan(20 * Math.log10(0.5) - 1.5);
    expect(db).toBeLessThan(20 * Math.log10(0.5) + 1.5);
  });

  it('without `hz` the band still follows the pitch', () => {
    const t: Timbre = { ...HAT, noise: { level: 0.5, bandwidth: 0.3, only: true } };
    const c45 = centroid(powerSpectrum(held(t, 57), RATE / 2, N));
    const c69 = centroid(powerSpectrum(held(t, 81), RATE / 2, N));
    expect(c69 / c45).toBeGreaterThan(2.5);
  });
});
