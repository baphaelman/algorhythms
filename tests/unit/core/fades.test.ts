/**
 * M13 K4 "Fades by default" (PLAN §15 M13 Sound, compiler/fades.ts): an establishing chord or
 * unison from silence fades in over 0.5 s, tune rests fade out over 0.2 s and come back over
 * 50 ms, and a `level` with `over: 0` ramps over 30 ms. Each length is piece-wide
 * (`defaults.fades`) and per moment; `FADES_CLASSIC` is the behaviour before (all fail before M13:
 * the fields were ignored and the classic lengths were fixed).
 */
import { describe, expect, it } from 'vitest';
import { compile } from '../../../src/core/compiler/compile';
import { createIncrementalCompiler } from '../../../src/core/compiler/incremental';
import { FADE_DEFAULTS, FADES_CLASSIC, pieceFades } from '../../../src/core/compiler/fades';
import { REST_ATTACK, REST_FADE } from '../../../src/core/compiler/rests';
import type { CompiledVoice, Piece, TuneNote } from '../../../src/core/types';
import { piece, type MomentInput } from './compiler-fixtures';

const GLIDE = { length: 1, jitter: 0, stagger: 0, ease: 'smootherstep' as const };
const KEY = { tonic: 'C', scale: 'major' } as const;
const DEFAULT = {}; // `fades: {}` = the defaults (the fixture's default is classic)

/** No start chord: the piece opens on `moments` from silence. */
function make(
  moments: MomentInput[],
  fades: Piece['defaults']['fades'] = DEFAULT,
  start: number[] = [],
): Piece {
  return piece({
    pool: 6,
    start,
    glide: GLIDE,
    end: { at: 12, fade: 1 },
    moments,
    key: KEY,
    fades,
  });
}

const chordAt = (at: number, extra: Record<string, unknown> = {}): MomentInput =>
  ({
    type: 'chord',
    at,
    notes: { kind: 'pitches', pitches: [48, 55, 60] },
    ...extra,
  }) as MomentInput;

const sounding = (vs: CompiledVoice[]) => vs.filter((v) => v.lives.length > 0);

describe('pieceFades', () => {
  it('reads defaults.fades over the defaults; bad values fall back', () => {
    expect(pieceFades({ defaults: {} as Piece['defaults'] })).toEqual(FADE_DEFAULTS);
    expect(FADE_DEFAULTS).toEqual({ establish: 0.5, restOut: 0.2, restIn: 0.05, levelMin: 0.03 });
    expect(FADES_CLASSIC).toEqual({
      establish: 0,
      restOut: REST_FADE,
      restIn: REST_ATTACK,
      levelMin: 0,
    });
    expect(
      pieceFades({
        defaults: {
          glide: {} as Piece['defaults']['glide'],
          fades: { establish: 1, restOut: -1, restIn: NaN },
        },
      }),
    ).toEqual({ ...FADE_DEFAULTS, establish: 1 });
  });
});

describe('establishing fade-in', () => {
  it('a chord from silence fades in over 0.5 s', () => {
    const s = compile(make([chordAt(1)]));
    const vs = sounding(s.voices);
    expect(vs).toHaveLength(3);
    for (const v of vs) expect(v.lives[0]).toMatchObject({ born: 1, fadeIn: 0.5 });
  });

  it('the opening chord (start) fades in too; classic fades cut in', () => {
    const on = compile(make([], DEFAULT, [48, 60]));
    for (const v of sounding(on.voices)) expect(v.lives[0]).toMatchObject({ born: 0, fadeIn: 0.5 });
    const off = compile(make([], FADES_CLASSIC, [48, 60]));
    for (const v of sounding(off.voices)) expect(v.lives[0]).toMatchObject({ born: 0, fadeIn: 0 });
  });

  it("a progression's first chord from silence fades in, as the same chord blocks do", () => {
    const prog = {
      type: 'progression',
      at: 1,
      chords: [
        { notes: 'I', len: 2 },
        { notes: 'IV', len: 2 },
      ],
    } as MomentInput;
    const s = compile(make([prog]));
    const vs = sounding(s.voices);
    expect(vs.length).toBeGreaterThan(0);
    for (const v of vs) expect(v.lives[0]).toMatchObject({ born: 1, fadeIn: 0.5 });
  });

  it('a unison from silence fades in', () => {
    const s = compile(make([{ type: 'unison', at: 1, pitch: 55, target: 'all' } as MomentInput]));
    const vs = sounding(s.voices);
    expect(vs.length).toBeGreaterThan(0);
    for (const v of vs) expect(v.lives[0].fadeIn).toBe(0.5);
  });

  it('per moment fadeIn and piece-wide establish override it', () => {
    const a = compile(make([chordAt(1, { fadeIn: 0.2 })]));
    for (const v of sounding(a.voices)) expect(v.lives[0].fadeIn).toBe(0.2);
    const b = compile(make([chordAt(1, { fadeIn: 0 })]));
    for (const v of sounding(b.voices)) expect(v.lives[0].fadeIn).toBe(0);
    const c = compile(make([chordAt(1)], { establish: 1.5 }));
    for (const v of sounding(c.voices)) expect(v.lives[0].fadeIn).toBe(1.5);
  });

  it('a struck timbre keeps its strike unless the moment asks', () => {
    const p = make([chordAt(1)]);
    for (const v of p.voices) v.timbre = 'pluck';
    for (const v of sounding(compile(p).voices)) expect(v.lives[0].fadeIn).toBe(0);
    const q = make([chordAt(1, { fadeIn: 0.3 })]);
    for (const v of q.voices) v.timbre = 'pluck';
    for (const v of sounding(compile(q).voices)) expect(v.lives[0].fadeIn).toBe(0.3);
  });

  it('a chord while lines sound is not establishing: no fade added', () => {
    const on = compile(make([chordAt(3)], DEFAULT, [48, 60]));
    const off = compile(make([chordAt(3)], { establish: 0 }, [48, 60]));
    expect(on.voices.map((v) => v.lives.slice(1))).toEqual(off.voices.map((v) => v.lives.slice(1)));
  });

  it('never longer than the life less its fade-out', () => {
    const s = compile(
      piece({
        pool: 4,
        start: [],
        glide: GLIDE,
        key: KEY,
        fades: DEFAULT,
        moments: [chordAt(1)],
        end: { at: 1.3, fade: 0.1 },
      }),
    );
    for (const v of sounding(s.voices)) {
      const l = v.lives[0];
      expect(l.fadeIn).toBeGreaterThan(0);
      expect(l.fadeIn + (l.fadeOut ?? 0)).toBeLessThanOrEqual(l.died! - l.born + 1e-12);
    }
  });
});

describe('tune rests and comebacks', () => {
  const notes: TuneNote[] = [
    { pitch: 50, len: 1 },
    { rest: true, len: 1 },
    { pitch: 53, len: 1 },
  ];
  const tune = (extra: Record<string, unknown> = {}): MomentInput =>
    ({ type: 'tune', at: 2, notes, ...extra }) as MomentInput;

  it('fade out over 0.2 s and come back over 50 ms', () => {
    const v = compile(make([tune()], DEFAULT, [48, 55, 60])).voices[0];
    expect(v.lives.map((l) => [l.born, l.died])).toEqual([
      [0, 3.2],
      [4, 12],
    ]);
    expect(v.lives[0].fadeOut).toBeCloseTo(0.2, 12);
    expect(v.lives[1].fadeIn).toBe(0.05);
  });

  it('a short rest fades over at most half of it', () => {
    const short: TuneNote[] = [
      { pitch: 50, len: 1 },
      { rest: true, len: 0.2 },
      { pitch: 53, len: 1 },
    ];
    const v = compile(
      make([{ type: 'tune', at: 2, notes: short } as MomentInput], DEFAULT, [48, 55, 60]),
    ).voices[0];
    expect(v.lives[0].fadeOut).toBeCloseTo(0.1, 12);
  });

  it("the tune's restOut / restIn and the piece's override them", () => {
    const a = compile(make([tune({ restOut: 0.4, restIn: 0.1 })], DEFAULT, [48, 55, 60])).voices[0];
    expect(a.lives[0].fadeOut).toBeCloseTo(0.4, 12);
    expect(a.lives[1].fadeIn).toBe(0.1);
    const b = compile(make([tune()], { restOut: 0.3, restIn: 0.02 }, [48, 55, 60])).voices[0];
    expect(b.lives[0].fadeOut).toBeCloseTo(0.3, 12);
    expect(b.lives[1].fadeIn).toBe(0.02);
  });

  it('classic: 20 ms out, 10 ms back', () => {
    const v = compile(make([tune()], FADES_CLASSIC, [48, 55, 60])).voices[0];
    expect(v.lives[0].fadeOut).toBeCloseTo(REST_FADE, 12);
    expect(v.lives[1].fadeIn).toBe(REST_ATTACK);
  });

  it('a struck timbre comes back with its strike', () => {
    const p = make([tune()], DEFAULT, [48, 55, 60]);
    for (const v of p.voices) v.timbre = 'pluck';
    const v = compile(p).voices[0];
    expect(v.lives[0].fadeOut).toBeCloseTo(0.2, 12);
    expect(v.lives[1].fadeIn).toBe(REST_ATTACK);
  });

  it('incremental compiles match full ones', () => {
    const inc = createIncrementalCompiler();
    const p = make([tune({ restOut: 0.4 })], DEFAULT, [48, 55, 60]);
    expect(inc.compile(p)).toEqual(compile(p));
    const q = structuredClone(p);
    q.defaults.fades = { restOut: 0.1 };
    expect(inc.compile(q)).toEqual(compile(q));
  });
});

describe('shortest level ramp', () => {
  const level = (at: number, extra: Record<string, unknown> = {}): MomentInput =>
    ({ type: 'level', at, gain: 0.5, over: 0, ...extra }) as MomentInput;
  const rampOf = (p: Piece) => compile(p).voices[0].level.find((c) => c.t === 3)?.over;

  it('over 0 ramps over 30 ms on a sounding line', () => {
    expect(rampOf(make([level(3)], DEFAULT, [48, 60]))).toBe(0.03);
  });

  it('minOver and the piece-wide levelMin override it; classic steps', () => {
    expect(rampOf(make([level(3, { minOver: 0 })], DEFAULT, [48, 60]))).toBe(0);
    expect(rampOf(make([level(3, { minOver: 0.1 })], DEFAULT, [48, 60]))).toBe(0.1);
    expect(rampOf(make([level(3)], { levelMin: 0.05 }, [48, 60]))).toBe(0.05);
    expect(rampOf(make([level(3)], FADES_CLASSIC, [48, 60]))).toBe(0);
    // A longer ramp is kept.
    expect(rampOf(make([level(3, { over: 1 })], DEFAULT, [48, 60]))).toBe(1);
  });

  it('a line born at the level moment, or less than the ramp before, takes the gain at once', () => {
    for (const at of [0, 0.001, 0.029]) {
      const s = compile(make([level(at)], DEFAULT, [48, 60]));
      for (const v of sounding(s.voices)) expect(v.level.find((c) => c.t === at)?.over).toBe(0);
    }
    const s = compile(make([level(0.03)], DEFAULT, [48, 60]));
    for (const v of sounding(s.voices)) expect(v.level.find((c) => c.t === 0.03)?.over).toBe(0.03);
  });

  it('a stretched ramp ends at the next level change, which ramps from the asked level', () => {
    // A duck then a swell 10 ms later (Switchyard's Break): the swell starts from the duck's 0.1.
    const duck = level(3, { gain: 0.1 });
    const swell = { type: 'level', at: 3.01, gain: 0.5, over: 2 } as MomentInput;
    const s = compile(make([duck, swell], DEFAULT, [48, 60]));
    for (const v of sounding(s.voices)) {
      const at3 = v.level.filter((c) => c.t >= 3);
      expect(at3).toEqual([
        { t: 3, gain: 0.1, over: expect.closeTo(0.01, 9) as number },
        { t: 3.01, gain: 0.5, over: 2 },
      ]);
    }
    // A longer asked ramp is not cut short; neither is a ramp the next change doesn't interrupt.
    const long = compile(
      make([level(3, { gain: 0.1, over: 0.02, minOver: 0 }), swell], DEFAULT, [48, 60]),
    );
    for (const v of sounding(long.voices)) expect(v.level.find((c) => c.t === 3)?.over).toBe(0.02);
    const later = compile(make([duck, { ...swell, at: 3.5 }], DEFAULT, [48, 60]));
    for (const v of sounding(later.voices)) expect(v.level.find((c) => c.t === 3)?.over).toBe(0.03);
    // Incremental compiles agree (the cut is made in `finish`).
    const inc = createIncrementalCompiler();
    inc.compile(make([duck, { ...swell, at: 3.5 }], DEFAULT, [48, 60]));
    expect(inc.compile(make([duck, swell], DEFAULT, [48, 60])).voices).toEqual(s.voices);
  });
});
