// Phase 2 L1: melody fades (stored on editor-made melodies, copies follow, the panel's edit),
// the compiler's entry fade and ring, a channel's entry and exit, the title and a typed tempo.
// Original material only.
import { describe, expect, it } from 'vitest';
import { compile } from '../../../src/core/compiler/compile';
import { createIncrementalCompiler } from '../../../src/core/compiler/incremental';
import { REST_ATTACK } from '../../../src/core/compiler/rests';
import { BUILTIN_TIMBRES, isStruck, ringsOut } from '../../../src/core/timbres';
import { moveMomentsBy } from '../../../src/app/editor/ops';
import type { LevelMoment, Piece, TuneMoment, TuneNote } from '../../../src/core/types';
import { levelAt } from '../../../src/render/level';
import {
  addChannel,
  addChordBlock,
  channelEdges,
  EDITOR_FADES,
  edgeTime,
  emptySong,
  layStroke,
  music,
  setChannelEdge,
  setPlaysOn,
  setTempo,
  setTitle,
  setTuneFades,
  struckChannel,
  tuneFades,
  type Music,
} from '../../../src/app/music';

const step = (r: Piece | { piece: Piece }): Music => music('format' in r ? r : r.piece);
const BEAT = 60 / 84;
const BAR = 4 * BEAT;

/** An empty song with channels of these kinds. */
function withChannels(...kinds: string[]): Music {
  let mu = music(emptySong(true));
  for (const k of kinds) mu = step(addChannel(mu, k));
  return mu;
}
const tunes = (mu: Music): TuneMoment[] =>
  mu.piece.moments.filter((m): m is TuneMoment => m.type === 'tune');
const phrase = (t: number) => [
  { t0: t, len: BEAT, pitch: 74 },
  { t0: t + BEAT, len: BEAT, pitch: 76 },
];

describe('melody fades', () => {
  it('a drawn melody stores the editor’s fades', () => {
    const mu = step(layStroke(withChannels('lead'), 'Lead', phrase(0)));
    const m = tunes(mu)[0]!;
    expect([m.restOut, m.restIn, m.ring]).toEqual([0.2, 0.06, 3]);
    expect(EDITOR_FADES).toEqual({ restOut: 0.2, restIn: 0.06, ring: 3 });
  });

  it('copies follow their source’s fades (and an old source’s absence)', () => {
    let mu = step(layStroke(withChannels('lead', 'bells'), 'Lead', phrase(0)));
    const id = tunes(mu)[0]!.id;
    mu = step(setPlaysOn(mu, id, 'Bells', 'up'));
    const copy = () => tunes(mu).find((m) => m.copy)!;
    expect(copy().restIn).toBe(0.06);
    mu = step(setTuneFades(mu, id, { restOut: 0.4 }));
    expect(copy().restOut).toBe(0.4);
    // an old melody (no fields): its copy has none either
    const p = structuredClone(mu.piece);
    for (const m of p.moments)
      if (m.type === 'tune') for (const k of ['restOut', 'restIn', 'ring'] as const) delete m[k];
    const old = music(p);
    expect(tunes(old).every((m) => m.restIn === undefined && m.ring === undefined)).toBe(true);
  });

  it('changing one fade on an old melody writes all three, the others as they sounded', () => {
    let mu = step(layStroke(withChannels('lead'), 'Lead', phrase(0)));
    const p = structuredClone(mu.piece);
    const m0 = p.moments.find((m) => m.type === 'tune') as TuneMoment;
    delete m0.restOut;
    delete m0.restIn;
    delete m0.ring;
    mu = music(p);
    expect(tuneFades(mu.piece, tunes(mu)[0]!)).toEqual({
      restOut: 0.2,
      restIn: 0.05,
      ring: 0,
      own: false,
    });
    mu = step(setTuneFades(mu, m0.id, { restIn: 0.08 }));
    const m = tunes(mu)[0]!;
    expect([m.restOut, m.restIn, m.ring]).toEqual([0.2, 0.08, 0]);
  });
});

describe('the compiler: entry fade and ring', () => {
  const NOTES: TuneNote[] = [
    { pitch: 72, len: 1 },
    { rest: true, len: 2 },
    { pitch: 74, len: 1 },
    { rest: true, len: 0.25 },
  ];
  /** A pad sounding from 0 and a one-line channel whose melody comes in at 1 s. */
  function pieceWith(timbre: string, extra: Partial<TuneMoment>): Piece {
    let mu = withChannels('pad', 'lead');
    mu = step(addChordBlock(mu, 'song', 0, 'I'));
    const p = structuredClone(mu.piece);
    for (const v of p.voices) if (v.part === 'Lead') v.timbre = timbre;
    p.moments.push({
      id: 'tt',
      type: 'tune',
      at: 1,
      target: { part: 'Lead' },
      notes: NOTES,
      ...extra,
    } as TuneMoment);
    return p;
  }
  const leadLives = (p: Piece) => {
    const s = compile(p);
    const i = p.voices.findIndex((v) => v.part === 'Lead');
    return s.voices[i]!.lives;
  };

  it('without fields: the entry is the birth’s fade (0.5 s or more), rests fade 0.2 s', () => {
    const L = leadLives(pieceWith('flute', {}));
    expect(L[0]!.born).toBe(1);
    expect(L[0]!.fadeIn).toBeGreaterThanOrEqual(0.5);
    expect(L[0]!.fadeOut).toBeCloseTo(0.2, 6);
  });

  it('an explicit restIn is the entry’s fade too', () => {
    const L = leadLives(pieceWith('flute', { restIn: 0.06, restOut: 0.2 }));
    expect(L[0]!.fadeIn).toBeCloseTo(0.06, 6);
    expect(L[1]!.fadeIn).toBeCloseTo(0.06, 6);
  });

  it('a struck line with ring rings into the rest and enters on its strike', () => {
    const L = leadLives(pieceWith('bell', { ...EDITOR_FADES }));
    expect(L[0]!.fadeIn).toBe(REST_ATTACK);
    // bell: decay 2.5 × 1.5 = 3.75, capped at 3, then by the 2 s rest (less the 5 ms gap)
    expect(L[0]!.died).toBeCloseTo(2 + 2 - 0.005, 6);
    expect(L[1]!.born).toBe(4);
    expect(L[1]!.fadeIn).toBe(REST_ATTACK);
    // the melody's end rings its full 3 s
    expect(L[1]!.fadeOut).toBeCloseTo(3, 6);
  });

  it('ring on an unstruck line changes nothing', () => {
    const a = leadLives(pieceWith('flute', { ...EDITOR_FADES }));
    const b = leadLives(pieceWith('flute', { restOut: 0.2, restIn: 0.06 }));
    expect(a).toEqual(b);
  });

  it('a crisp attack on a held tone (a moog lead) does not ring: its fades apply (S1)', () => {
    const moog = (p: Piece): Piece => ({
      ...p,
      timbres: {
        ...p.timbres,
        moog: {
          ...BUILTIN_TIMBRES.reed!,
          articulation: { amount: 0.5, attack: 0.015, decay: 0.35, crisp: true },
        },
      },
    });
    const a = leadLives(moog(pieceWith('moog', { ...EDITOR_FADES })));
    const b = leadLives(moog(pieceWith('moog', { restOut: 0.2, restIn: 0.06 })));
    expect(a).toEqual(b);
    expect(a[1]!.fadeIn).toBeCloseTo(0.06, 6);
  });

  it('which timbres ring out: plucked, piano, mallets, bells; not crisp held tones (S1)', () => {
    const rings = (n: string) => ringsOut(BUILTIN_TIMBRES[n]);
    expect(['pluck', 'epiano', 'marimba', 'bell'].filter(rings)).toHaveLength(4);
    expect(['sine', 'flute', 'reed', 'organ', 'choir', 'brass'].some(rings)).toBe(false);
    const held = {
      ...BUILTIN_TIMBRES.reed!,
      articulation: { amount: 0.5, attack: 0.01, decay: 0.35, crisp: true },
    };
    expect(isStruck(held)).toBe(true);
    expect(ringsOut(held)).toBe(false);
    const ps = (timbre: string) => {
      const p = withChannels('lead').piece;
      p.timbres = { ...p.timbres, held };
      for (const v of p.voices) v.timbre = timbre;
      return p;
    };
    expect(struckChannel(ps('held'), 'Lead')).toBe(false);
    expect(struckChannel(ps('bell'), 'Lead')).toBe(true);
  });

  it('the incremental compile resumes inside and after a ringing rest with the same result', () => {
    let p = pieceWith('bell', { ...EDITOR_FADES });
    p.moments.push(
      { id: 'u2', type: 'tune', at: 6, target: { part: 'Lead' }, notes: NOTES, ...EDITOR_FADES },
      { id: 'lv', type: 'level', at: 3, target: { part: 'Pad' }, gain: 0.5, over: 1 },
    );
    const inc = createIncrementalCompiler();
    expect(inc.compile(p)).toStrictEqual(compile(p));
    for (const [id, d] of [
      ['lv', 0.4],
      ['u2', 0.3],
      ['lv', -0.2],
    ] as const) {
      p = moveMomentsBy(p, [id], d);
      expect(inc.compile(p)).toStrictEqual(compile(p));
      expect(inc.stats.mode).toBe('resume');
    }
  });

  it('a piece opening on a melody with restIn fades it in', () => {
    const mu = withChannels('lead');
    const p = structuredClone(mu.piece);
    p.moments = [
      { id: 'a', type: 'tune', at: 0, target: { part: 'Lead' }, notes: NOTES, restIn: 0.06 },
    ];
    const L = compile(p).voices.find((v) => v.lives.length)!.lives;
    expect(L[0]!.fadeIn).toBeCloseTo(0.06, 6);
  });
});

describe('a channel’s entry and exit', () => {
  /** Pad on the Song strip (sounds from bar 1), I for 8 bars. */
  function padSong(): Music {
    let mu = withChannels('pad');
    mu = step(addChordBlock(mu, 'song', 0, 'I'));
    return mu;
  }
  const padLevel = (mu: Music, t: number): number => {
    const i = mu.piece.voices.findIndex((v) => v.part === 'Pad');
    return levelAt(mu.score.voices[i]!, t);
  };

  it('Enters at bar 3: silent before, a ramp in over a beat', () => {
    const mu = step(setChannelEdge(padSong(), 'Pad', 'enter', 2 * BAR));
    const { enter } = channelEdges(mu.piece, 'Pad');
    expect(enter).toMatchObject({ edge: 'enter', at: 5.714, over: 0.714, gain: 1, from: 0 });
    // the silence jump: at 0, after every other moment
    const last = mu.piece.moments[mu.piece.moments.length - 1] as LevelMoment;
    expect(last).toMatchObject({ at: 0, gain: 0, fromOf: enter!.id });
    expect(padLevel(mu, 0.5)).toBe(0);
    expect(padLevel(mu, 2 * BAR - 0.1)).toBe(0);
    expect(padLevel(mu, 2 * BAR + BEAT / 2)).toBeCloseTo(0.5, 1);
    expect(padLevel(mu, 2 * BAR + BEAT + 0.01)).toBe(1);
  });

  it('Leaves at bar 6: a ramp out ending there; moving the bar moves the point; null removes', () => {
    let mu = step(setChannelEdge(padSong(), 'Pad', 'leave', 5 * BAR, 2 * BEAT));
    let { leave } = channelEdges(mu.piece, 'Pad');
    expect(leave).toMatchObject({ edge: 'leave', gain: 0 });
    expect(edgeTime(leave!)).toBeCloseTo(5 * BAR, 2);
    expect(padLevel(mu, 5 * BAR - 2 * BEAT - 0.01)).toBe(1);
    expect(padLevel(mu, 5 * BAR + 0.01)).toBe(0);
    mu = step(setChannelEdge(mu, 'Pad', 'leave', 6 * BAR));
    leave = channelEdges(mu.piece, 'Pad').leave;
    expect(edgeTime(leave!)).toBeCloseTo(6 * BAR, 2);
    expect(leave!.over).toBeCloseTo(2 * BEAT, 2); // the fade kept
    expect(mu.piece.moments.filter((m) => m.type === 'level')).toHaveLength(1);
    mu = step(setChannelEdge(mu, 'Pad', 'leave', null));
    expect(channelEdges(mu.piece, 'Pad').leave).toBeNull();
    expect(mu.piece.moments.some((m) => m.type === 'level')).toBe(false);
  });

  it('removing the entry removes its silence too', () => {
    let mu = step(setChannelEdge(padSong(), 'Pad', 'enter', BAR));
    mu = step(setChannelEdge(mu, 'Pad', 'enter', null));
    expect(mu.piece.moments.some((m) => m.type === 'level')).toBe(false);
    expect(padLevel(mu, 0.5)).toBe(1);
  });

  it('a melody channel entering after its melody starts is silent until then', () => {
    let mu = withChannels('lead');
    mu = step(layStroke(mu, 'Lead', phrase(0)));
    mu = step(layStroke(mu, 'Lead', phrase(BAR)));
    mu = step(setChannelEdge(mu, 'Lead', 'enter', BAR));
    const i = mu.piece.voices.findIndex((v) => v.part === 'Lead');
    expect(levelAt(mu.score.voices[i]!, 0.3)).toBe(0);
    expect(levelAt(mu.score.voices[i]!, BAR + BEAT + 0.01)).toBe(1);
  });
});

describe('title and tempo', () => {
  it('sets the title (trimmed; empty keeps it)', () => {
    let mu = music(emptySong(true));
    mu = step(setTitle(mu, '  Lantern Tide  '));
    expect(mu.piece.meta.title).toBe('Lantern Tide');
    mu = step(setTitle(mu, '   '));
    expect(mu.piece.meta.title).toBe('Lantern Tide');
  });
  it('a typed tempo lands in one edit, clamped to 30–240', () => {
    const mu = music(emptySong(true));
    expect(step(setTempo(mu, 72)).piece.view.gridBpm).toBe(72);
    expect(step(setTempo(mu, 999)).piece.view.gridBpm).toBe(240);
  });
});
