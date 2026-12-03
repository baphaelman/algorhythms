/**
 * Nearest voicing keeps every chord tone (phase 2 bug "Nearest drops chord tones"): each voice
 * moves as little as it can, but no chord tone is dropped while another is doubled; with fewer
 * voices than tones, the root and the third come first.
 */
import { describe, expect, it } from 'vitest';
import type { Key } from '../../../src/core/types';
import { voiceNotes } from '../../../src/core/voicing';

const key: Key = { tonic: 'C', scale: 'major' };
const pc = (p: number): number => ((p % 12) + 12) % 12;

function nearest(symbol: string, voices: number[], register: [number, number] = [36, 84]) {
  const r = voiceNotes({
    notes: { kind: 'chord', symbol },
    k: voices.length,
    mode: 'nearest',
    register,
    key,
    current: voices,
    voices,
  });
  if (!r.ok) throw new Error(r.message);
  return r;
}

describe('nearest voicing keeps chord tones', () => {
  it('Bm → Am with 3 lines has A, C and E (not C C E)', () => {
    // Bm as B2 D3 F♯3.
    const r = nearest('Am', [47, 50, 54]);
    expect(new Set(r.targets.map(pc))).toEqual(new Set([9, 0, 4]));
    // Each line still moves by a step or less.
    const moves = r.targets.map((q, i) => Math.abs(q - [47, 50, 54][i]!));
    expect(Math.max(...moves)).toBeLessThanOrEqual(2);
    expect(r.perVoice).toBe(true);
  });

  it('keeps the tones the nearest pick already covers (C → F, common tone C)', () => {
    // C4 E4 G4 → F: C stays, E → F, G → A.
    expect(nearest('F', [60, 64, 67]).targets).toEqual([60, 65, 69]);
  });

  it('two lines on a triad take the root and the third', () => {
    // G3 B3 → C: nearest alone gives G and C (a fifth); the third comes first.
    const r = nearest('C', [55, 59]);
    expect(new Set(r.targets.map(pc))).toEqual(new Set([0, 4]));
  });

  it('three lines on a seventh chord keep the root and the third', () => {
    const r = nearest('Cmaj7', [67, 71, 74]);
    const pcs = new Set(r.targets.map(pc));
    expect(pcs.has(0)).toBe(true);
    expect(pcs.has(4)).toBe(true);
    expect(pcs.size).toBe(3);
  });

  it('more lines than tones: every tone, then doubles', () => {
    const r = nearest('Am', [47, 50, 54, 59, 62]);
    expect(new Set(r.targets.map(pc))).toEqual(new Set([9, 0, 4]));
    expect(r.targets).toHaveLength(5);
  });

  it('a slash chord keeps its bass and the other tones above it', () => {
    const r = nearest('C/E', [50, 55, 59]);
    expect(Math.min(...r.targets) % 12).toBe(4);
    expect(new Set(r.targets.map(pc))).toEqual(new Set([4, 0, 7]));
  });
});
