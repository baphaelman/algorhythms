/**
 * Phase 2 H1 (B1): a tune that starts exactly where the previous tune on its part stops (its
 * trailing rest's start, as the Music editor's ⌘V, ⌘D and Draw place them) used to silence that
 * earlier tune: the rest had no room for a fade-out and `cutRests` dropped the life before it.
 */
import { describe, expect, it } from 'vitest';
import { compile } from '../../../src/core/compiler/compile';
import { pitchAt } from '../../../src/core/query';
import type { TuneNote } from '../../../src/core/types';
import { piece, type MomentInput } from './compiler-fixtures';

const BASS = { part: 'Bass' };

function bassPiece(moments: MomentInput[]) {
  const p = piece({ pool: 4, start: [], moments, end: { at: 8, fade: 1 } });
  p.voices.forEach((v, i) => (v.part = i < 2 ? 'Bass' : 'Pad'));
  return p;
}

const tune = (at: number, notes: TuneNote[], extra: Partial<MomentInput> = {}) =>
  ({ type: 'tune', at, target: BASS, notes, ...extra }) as MomentInput;

const withTail = (pitch: number): TuneNote[] => [
  { pitch, len: 1 },
  { rest: true, len: 0.25 },
];

describe('tunes that abut on one part', () => {
  it('the earlier tune sounds up to the later one, which comes in on its own note', () => {
    const s = compile(bassPiece([tune(0, withTail(43)), tune(1, withTail(41))]));
    const v = s.voices.find((x) => x.lives.length > 0)!;
    expect(pitchAt(v, 0.5)).toBe(43);
    expect(pitchAt(v, 1.5)).toBe(41);
    expect(v.lives.map((l) => [l.born, l.died])).toEqual([
      [0, 1],
      [1, expect.any(Number)],
    ]);
    expect(v.segments.filter((g) => g.momentId === 'm0').length).toBeGreaterThan(0);
  });

  it('a chain of three keeps every tune', () => {
    const s = compile(
      bassPiece([tune(0, withTail(43)), tune(1, withTail(41)), tune(2, withTail(40))]),
    );
    const v = s.voices.find((x) => x.lives.length > 0)!;
    expect([0.5, 1.5, 2.5].map((t) => pitchAt(v, t))).toEqual([43, 41, 40]);
  });

  it('a rest with no fade-out (restOut 0) still keeps the note before it', () => {
    const notes: TuneNote[] = [
      { pitch: 43, len: 1 },
      { rest: true, len: 1 },
      { pitch: 45, len: 1 },
    ];
    const s = compile(bassPiece([tune(0, notes, { restOut: 0 } as Partial<MomentInput>)]));
    const v = s.voices.find((x) => x.lives.length > 0)!;
    expect(pitchAt(v, 0.5)).toBe(43);
    expect(pitchAt(v, 1.5)).toBeNull();
    expect(pitchAt(v, 2.5)).toBe(45);
  });
});
