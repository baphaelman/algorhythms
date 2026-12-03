/**
 * Phase 2 L1: melody fades and struck sounds that ring, rendered offline and analysed in 10 ms
 * RMS windows. A bell line's phrase end and melody end decay (no step, a ringing tail); a flute's
 * phrase end fades over its restOut (no step); without the fields the old cut stays.
 */
import { describe, expect, it } from 'vitest';
import { exportFrameCount, renderOffline } from '../../../src/audio/offline';
import { compile } from '../../../src/core/compiler/compile';
import { newPiece } from '../../../src/core/defaults';
import type { Piece, TuneMoment, TuneNote } from '../../../src/core/types';

const SR = 48000;
const W = SR / 100; // 10 ms

const NOTES: TuneNote[] = [
  { pitch: 72, len: 0.5 },
  { pitch: 76, len: 0.5 },
  { rest: true, len: 1.5 },
  { pitch: 79, len: 0.5 },
  { pitch: 77, len: 0.5 },
  { rest: true, len: 0.25 },
];
// phrase 1 ends at 1 + 1 = 2.0; phrase 2 at 3.5 → 4.5 (the melody's end)
const AT = 1;

function bellPiece(timbre: string, extra: Partial<TuneMoment>): Piece {
  const p = newPiece({ seed: 3, poolSize: 2 });
  for (const v of p.voices) {
    v.range = [36, 96];
    v.timbre = timbre;
    v.part = 'Bells';
  }
  p.moments = [
    { id: 't1', type: 'tune', at: AT, target: { part: 'Bells' }, notes: NOTES, ...extra },
  ];
  p.end = { at: 9, fade: 0.5 };
  p.mix = {
    ...p.mix,
    reverb: { ...p.mix.reverb, returnLevel: 0 },
    delay: { ...p.mix.delay, returnLevel: 0 },
  };
  return p;
}

/** dB per 10 ms window (RMS, both channels). */
function envelope(p: Piece): Float64Array {
  const score = compile(p);
  const frames = exportFrameCount(score, p.mix, SR);
  const { left, right } = renderOffline({ score, mix: p.mix, sampleRate: SR }, frames);
  const n = Math.floor(frames / W);
  const e = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = i * W; j < (i + 1) * W; j++) s += left[j] * left[j] + right[j] * right[j];
    e[i] = 10 * Math.log10(s / (2 * W) + 1e-14);
  }
  return e;
}

const at = (e: Float64Array, t: number) => e[Math.round(t * 100)] ?? -140;
const amp = (db: number) => 10 ** (db / 20);
/**
 * The largest fall in 30 ms between t0 and t1, as a share of the level at `ref` (linear
 * amplitude). A cut is about 1; a 0.2 s smootherstep fade about 0.28.
 */
function steepest(e: Float64Array, t0: number, t1: number, ref: number): number {
  const held = amp(at(e, ref));
  let worst = 0;
  for (let i = Math.round(t0 * 100); i < Math.round(t1 * 100); i++) {
    const a = amp(e[i] ?? -140);
    const b = amp(e[i + 3] ?? -140);
    worst = Math.max(worst, (a - b) / held);
  }
  return worst;
}

const L1 = { restOut: 0.2, restIn: 0.06, ring: 3 };

describe('L1 ring and fades, rendered', () => {
  it('a bell rings on at a phrase end and at the melody end, decaying without a step', () => {
    const e = envelope(bellPiece('bell', L1));
    const held = at(e, 1.9);
    // still ringing well after the phrase ends (2.0) and the melody ends (4.5)
    expect(at(e, 2.4)).toBeGreaterThan(held - 24);
    expect(at(e, 4.9)).toBeGreaterThan(at(e, 4.4) - 24);
    // a decay, not a hold: lower half a second later
    expect(at(e, 2.6)).toBeLessThan(at(e, 2.1) - 3);
    // no step
    expect(steepest(e, 1.95, 3.45, 1.9)).toBeLessThan(0.3);
    expect(steepest(e, 4.45, 8, 4.4)).toBeLessThan(0.3);
    // and it does end
    expect(at(e, 8)).toBeLessThan(-80);
  });

  it('without the fields a bell is cut at the phrase end as before (old pieces unchanged)', () => {
    const e = envelope(bellPiece('bell', {}));
    expect(at(e, 2.4)).toBeLessThan(-90);
    const r = envelope(bellPiece('bell', L1));
    expect(at(r, 2.4)).toBeGreaterThan(at(e, 2.4) + 40);
  });

  it('the bell comes back on its strike after the ringing rest', () => {
    const e = envelope(bellPiece('bell', L1));
    const old = envelope(bellPiece('bell', {}));
    // phrase 2 strikes at 3.5 as loud as without the ring (a strike, not the held tone)
    expect(Math.abs(at(e, 3.55) - at(old, 3.55))).toBeLessThan(1.5);
    expect(Math.abs(at(e, 1.05) - at(old, 1.05))).toBeLessThan(1.5);
  });

  it('a flute fades over restOut at a phrase end and enters over restIn', () => {
    const e = envelope(bellPiece('flute', L1));
    expect(steepest(e, 1.95, 3.45, 1.9)).toBeLessThan(0.4);
    expect(at(e, 2.3)).toBeLessThan(-90); // a 0.2 s fade, then silence (no ring)
    expect(steepest(e, 4.45, 8, 4.4)).toBeLessThan(0.4);
    // the entry: 60 ms, so 10 ms in it is still well under the held level
    expect(at(e, 1.0)).toBeLessThan(at(e, 1.1) - 20);
    expect(at(e, 1.07)).toBeGreaterThan(at(e, 1.1) - 3);
  });
});
