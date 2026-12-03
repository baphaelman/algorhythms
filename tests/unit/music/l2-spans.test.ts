// Phase 2 L2: one rule for spans (⌘D and ⌘V write over, Shift-⌘D inserts), sections never copied,
// key changes placed and moved, the ms drift after Delete span, and spelling in every key.
import { describe, expect, it } from 'vitest';
import type { Key, Moment, Piece } from '../../../src/core/types';
import {
  addChannel,
  addChordBlock,
  addKeyChange,
  addLevel,
  addRhythm,
  barIndexAt,
  barStartAt,
  channelEdges,
  edgeTime,
  clearRange,
  copyRange,
  deleteRange,
  emptySong,
  insertRange,
  layStroke,
  moveKeyChange,
  moveSection,
  music,
  nameSection,
  onGrid,
  pasteRange,
  removeSection,
  renameSection,
  repeatRange,
  sections,
  setKeyChange,
  setLength,
  setTempo,
  setChannelEdge,
  spell,
  steps7,
  tonicName,
  timelineOf,
  type Music,
} from '../../../src/app/music';

const step = (r: Piece | { piece: Piece }): Music => music('format' in r ? r : r.piece);
const BPM = 72;
const BAR = (60 / BPM) * 4;
const near = (a: number, b: number) => Math.abs(a - b) < 2e-3;
const keys = (mu: Music) =>
  mu.piece.moments
    .filter((m) => m.type === 'key')
    .map((m) => [+(m.at / BAR + 1).toFixed(3), (m as { key: Key }).key.tonic]);
const names = (mu: Music) => sections(mu).map((s) => [+(s.at / BAR + 1).toFixed(3), s.text]);
const rhythmsOn = (mu: Music, part: string) =>
  mu.piece.moments
    .filter(
      (m): m is Moment & { until: number } =>
        (m.type === 'pulse' || m.type === 'walk') &&
        m.drums === undefined &&
        (m.target as { part?: string }).part === part,
    )
    .map((m) => [+(m.at / BAR + 1).toFixed(3), +(m.until / BAR + 1).toFixed(3), m.type])
    .sort((x, y) => (x[0] as number) - (y[0] as number));
const levelsOn = (mu: Music, part: string) =>
  mu.piece.moments
    .filter((m) => m.type === 'level' && (m.target as { part?: string })?.part === part)
    .map((m) => +(m.at / BAR + 1).toFixed(3))
    .sort((a, b) => a - b);
const songChords = (mu: Music) =>
  mu.model.strips[0]!.blocks.map((b) => +(b.at / BAR + 1).toFixed(3));
const leadNotes = (mu: Music) =>
  mu.piece.moments
    .filter((m) => m.type === 'tune' && !m.copy && (m.target as { part?: string }).part === 'Lead')
    .flatMap((m) => timelineOf(mu.score, m as never))
    .map((n) => +(n.t0 / BAR + 1).toFixed(3))
    .sort((a, b) => a - b);

/**
 * G1's shape at 72 bpm, 44 bars: Song chords every 4 bars from bar 1, sections Intro 1 · A 5 · B 17
 * · A′ 29 · Outro 41, key changes D♭ at 17 and F at 29, a Keys pulse over 9–41, a Pad wander over
 * 21–41, Bass volume at 5 and 31, Pad volume at 33, and a Lead melody in bars 5–8 and 30–31.
 */
function lantern(): Music {
  let mu = music(emptySong(true));
  mu = step(setTempo(mu, BPM));
  mu = step(setLength(mu, 44));
  for (const k of ['pad', 'bass', 'keys', 'lead']) mu = step(addChannel(mu, k));
  for (let b = 0; b < 44; b += 4) mu = step(addChordBlock(mu, 'song', b * BAR, b % 8 ? 'Dm' : 'F'));
  for (const [b, n] of [
    [0, 'Intro'],
    [4, 'A'],
    [16, 'B'],
    [28, 'A′'],
    [40, 'Outro'],
  ] as const)
    mu = step(nameSection(mu, b * BAR, n));
  const db = addKeyChange(mu, 16 * BAR);
  mu = step(db);
  mu = step(setKeyChange(mu, db.id, { tonic: 1 }));
  const f = addKeyChange(mu, 28 * BAR);
  mu = step(f);
  mu = step(setKeyChange(mu, f.id, { tonic: 5 }));
  mu = step(addRhythm(mu, 'Keys', 8 * BAR, 40 * BAR));
  mu = step(addRhythm(mu, 'Pad', 20 * BAR, 40 * BAR, 'wander'));
  mu = step(addLevel(mu, 'Bass', 4 * BAR, 0.9));
  mu = step(addLevel(mu, 'Bass', 30 * BAR, 0.5));
  mu = step(addLevel(mu, 'Pad', 32 * BAR, 0.4));
  mu = step(
    layStroke(mu, 'Lead', [
      { t0: 4 * BAR, len: BAR, pitch: 72 },
      { t0: 5 * BAR, len: BAR, pitch: 74 },
    ]),
  );
  mu = step(
    layStroke(mu, 'Lead', [
      { t0: 29 * BAR, len: BAR, pitch: 77 },
      { t0: 30 * BAR, len: BAR, pitch: 76 },
    ]),
  );
  return mu;
}

describe('L2: one rule for spans', () => {
  it('the fixture reads as G1 built it', () => {
    const mu = lantern();
    expect(names(mu)).toEqual([
      [1, 'Intro'],
      [5, 'A'],
      [17, 'B'],
      [29, 'A′'],
      [41, 'Outro'],
    ]);
    expect(keys(mu)).toEqual([
      [17, 'Db'],
      [29, 'F'],
    ]);
    expect(rhythmsOn(mu, 'Keys')).toEqual([[9, 41, 'pulse']]);
    expect(rhythmsOn(mu, 'Pad')).toEqual([[21, 41, 'walk']]);
  });

  it('Song ⌘D writes over the bars after the span: nothing later moves, nothing structural is copied (G1-1)', () => {
    const mu0 = lantern();
    const mu = step(repeatRange(mu0, 16 * BAR, 20 * BAR));
    expect(keys(mu)).toEqual(keys(mu0));
    expect(names(mu)).toEqual(names(mu0));
    expect(songChords(mu)).toEqual(songChords(mu0));
    expect(mu.piece.end.at).toBeCloseTo(mu0.piece.end.at!, 3);
  });

  it('Shift-⌘D inserts: later bars, sections and key changes move on; the copy carries none', () => {
    const mu0 = lantern();
    const mu = step(insertRange(mu0, 16 * BAR, 20 * BAR));
    expect(keys(mu)).toEqual([
      [17, 'Db'],
      [33, 'F'],
    ]);
    expect(names(mu)).toEqual([
      [1, 'Intro'],
      [5, 'A'],
      [17, 'B'],
      [33, 'A′'],
      [45, 'Outro'],
    ]);
    // the Keys pulse runs through the inserted bars, the wander too (its part over 17–21 is copied)
    expect(rhythmsOn(mu, 'Keys')).toEqual([[9, 45, 'pulse']]);
    expect(rhythmsOn(mu, 'Pad')).toEqual([[25, 45, 'walk']]);
  });

  it('Song ⌘V writes over the span; parts that started earlier keep running unless the copy has their kind (G1-2)', () => {
    const mu0 = lantern();
    const clip = copyRange(mu0, 4 * BAR, 16 * BAR);
    const mu = step(pasteRange(mu0, 28 * BAR, 40 * BAR, clip));
    // the copy brings a Keys pulse (from bar 9): the old one ends at the span; the paste lays 33–41
    expect(rhythmsOn(mu, 'Keys')).toEqual([
      [9, 29, 'pulse'],
      [33, 41, 'pulse'],
    ]);
    // no Pad rhythm in the copy: the wander over 21–41 keeps running
    expect(rhythmsOn(mu, 'Pad')).toEqual([[21, 41, 'walk']]);
    // Bass volume: the copy has a point (bar 5), so bar 31's goes and bar 29 gets the copy's
    expect(levelsOn(mu, 'Bass')).toEqual([5, 29]);
    // Pad volume: the copy brings none, so bar 33's stays
    expect(levelsOn(mu, 'Pad')).toEqual([33]);
    // sections and key changes are neither copied nor removed
    expect(names(mu)).toEqual(names(mu0));
    expect(keys(mu)).toEqual(keys(mu0));
    // the Lead's notes in the span are replaced by the copy's
    expect(leadNotes(mu)).toEqual([5, 6, 29, 30]);
  });

  it('a paste keeps a melody that started earlier when the copy has no melody on its channel', () => {
    const mu0 = lantern();
    const clip = copyRange(mu0, 8 * BAR, 9 * BAR); // Song chord at 9, the Keys pulse: no Lead notes
    const mu = step(pasteRange(mu0, 29 * BAR, 30 * BAR, clip));
    expect(leadNotes(mu)).toEqual(leadNotes(mu0));
  });

  it('a channel ⌘D and ⌘V follow the same rule', () => {
    const mu0 = lantern();
    // Keys' pulse over bars 9–12 repeated over 13–16: one pulse, nothing else touched
    const mu = step(repeatRange(mu0, 8 * BAR, 12 * BAR, 'Keys'));
    expect(rhythmsOn(mu, 'Keys')).toEqual([[9, 41, 'pulse']]);
    expect(levelsOn(mu, 'Bass')).toEqual(levelsOn(mu0, 'Bass'));
    // a Bass clip with only a volume point pasted on 29–33: Bass's own point there goes
    const clip = copyRange(mu0, 4 * BAR, 8 * BAR, 'Bass');
    expect(clip.tunes).toEqual([]);
    const mu2 = step(pasteRange(mu0, 28 * BAR, 32 * BAR, clip));
    expect(levelsOn(mu2, 'Bass')).toEqual([5, 29]);
    expect(levelsOn(mu2, 'Pad')).toEqual([33]);
    // Shift-⌘D on a channel makes room in the whole song
    const mu3 = step(insertRange(mu0, 8 * BAR, 12 * BAR, 'Keys'));
    expect(keys(mu3)).toEqual([
      [21, 'Db'],
      [33, 'F'],
    ]);
    expect(rhythmsOn(mu3, 'Keys')).toEqual([[9, 45, 'pulse']]);
  });

  it('Song Delete still removes time; the key and section in effect at its end stay', () => {
    const mu0 = lantern();
    // delete bars 17–20: B and the D♭ change start the span, so they move to its end's place
    const mu = step(deleteRange(mu0, 16 * BAR, 20 * BAR));
    expect(keys(mu)).toEqual([
      [17, 'Db'],
      [25, 'F'],
    ]);
    expect(names(mu)).toEqual([
      [1, 'Intro'],
      [5, 'A'],
      [17, 'B'],
      [25, 'A′'],
      [37, 'Outro'],
    ]);
    // deleting all of B: its key change and name go with it
    const mu2 = step(deleteRange(mu0, 16 * BAR, 28 * BAR));
    expect(keys(mu2)).toEqual([[17, 'F']]);
    expect(names(mu2).map((x) => x[1])).toEqual(['Intro', 'A', 'A′', 'Outro']);
  });

  it('Clear keeps sections and key changes', () => {
    const mu0 = lantern();
    const mu = step(clearRange(mu0, 16 * BAR, 32 * BAR));
    expect(keys(mu)).toEqual(keys(mu0));
    expect(names(mu)).toEqual(names(mu0));
  });
});

describe('L2: a channel’s entry and exit (L1) belong to the channel, not its bars', () => {
  /** The Bass enters at bar 5 and leaves at bar 13. */
  const withEdges = () => {
    let mu = lantern();
    mu = step(setChannelEdge(mu, 'Bass', 'enter', 4 * BAR));
    return step(setChannelEdge(mu, 'Bass', 'leave', 12 * BAR));
  };
  const edges = (mu: Music) => {
    const e = channelEdges(mu.piece, 'Bass');
    return [e.enter, e.leave].map((m) => (m ? +(edgeTime(m) / BAR + 1).toFixed(3) : null));
  };
  const edgeCount = (mu: Music) =>
    mu.piece.moments.filter((m) => m.type === 'level' && m.edge && m.fromOf === undefined).length;
  /** The hidden silent jump at 0:00 an entry writes. */
  const zeroJumps = (mu: Music) =>
    mu.piece.moments.filter((m) => m.type === 'level' && m.fromOf !== undefined && m.at === 0)
      .length;

  it('channel and Song copies, pastes and repeats never carry or remove them', () => {
    const mu0 = withEdges();
    expect(edges(mu0)).toEqual([5, 13]);
    expect(zeroJumps(mu0)).toBe(1);
    for (const part of ['Bass', null]) {
      const clip = copyRange(mu0, 0, 16 * BAR, part);
      expect(clip.moments.some((c) => c.m.type === 'level' && (c.m.edge || c.m.fromOf))).toBe(
        false,
      );
      for (const mu of [
        step(repeatRange(mu0, 0, 16 * BAR, part)),
        step(pasteRange(mu0, 16 * BAR, 32 * BAR, clip)),
        step(pasteRange(mu0, 0, 16 * BAR, copyRange(mu0, 16 * BAR, 32 * BAR, part))),
        step(clearRange(mu0, 0, 16 * BAR, part)),
      ]) {
        expect(edges(mu)).toEqual([5, 13]);
        expect(edgeCount(mu)).toBe(2);
        expect(zeroJumps(mu)).toBe(1);
      }
    }
  });

  it('Shift-⌘D and Delete move them with time; one inside a deleted span stays at its start', () => {
    const mu0 = withEdges();
    expect(edges(step(insertRange(mu0, 0, 2 * BAR)))).toEqual([7, 15]);
    expect(edges(step(insertRange(mu0, 4 * BAR, 6 * BAR, 'Keys')))).toEqual([5, 15]);
    expect(edges(step(deleteRange(mu0, 0, 2 * BAR)))).toEqual([3, 11]);
    // an exit at a deleted span's start stays there; one after it moves back by its silent time
    expect(edges(step(deleteRange(mu0, 12 * BAR, 14 * BAR)))).toEqual([5, 13]);
    expect(edges(step(deleteRange(mu0, 10 * BAR, 12 * BAR)))).toEqual([5, 11]);
    const mu = step(deleteRange(mu0, 3 * BAR, 6 * BAR));
    expect(edges(mu)).toEqual([4, 10]);
    expect(zeroJumps(mu)).toBe(1);
  });
});

describe('L2: sections are their own thing', () => {
  it('a copied chord loses its section name; ⌘D and ⌘V never duplicate it (G1-3)', () => {
    let mu = lantern();
    // an older piece's name on a Song chord (as bundled pieces store them)
    const p = structuredClone(mu.piece);
    const ch = p.moments.find((m) => m.type === 'chord' && near(m.at, 20 * BAR))!;
    ch.label = 'B2';
    mu = step(p);
    expect(names(mu).map((x) => x[1])).toContain('B2');
    const r = step(repeatRange(mu, 20 * BAR, 24 * BAR));
    expect(names(r).filter((x) => x[1] === 'B2')).toHaveLength(1);
    const v = step(pasteRange(mu, 32 * BAR, 36 * BAR, copyRange(mu, 20 * BAR, 24 * BAR)));
    expect(names(v).filter((x) => x[1] === 'B2')).toHaveLength(1);
    // a paste that replaces the labelled chord keeps the name on a marker there
    const w = step(pasteRange(mu, 20 * BAR, 24 * BAR, copyRange(mu, 4 * BAR, 8 * BAR)));
    expect(names(w)).toContainEqual([21, 'B2']);
    expect(names(w).filter((x) => x[1] === 'A')).toHaveLength(1);
  });

  it('rename, move (markers, and a name leaving its chord) and remove', () => {
    let mu = lantern();
    mu = step(renameSection(mu, 16 * BAR, 'Bridge'));
    expect(names(mu)).toContainEqual([17, 'Bridge']);
    mu = step(moveSection(mu, 16 * BAR, 18 * BAR));
    expect(names(mu)).toContainEqual([19, 'Bridge']);
    mu = step(removeSection(mu, 18 * BAR));
    expect(names(mu).map((x) => x[1])).toEqual(['Intro', 'A', 'A′', 'Outro']);
    // a name on a chord moves onto a marker; the chord stays
    const p = structuredClone(mu.piece);
    const ch = p.moments.find((m) => m.type === 'chord' && near(m.at, 8 * BAR))!;
    ch.label = 'Verse';
    mu = step(p);
    mu = step(moveSection(mu, 8 * BAR, 10 * BAR));
    expect(names(mu)).toContainEqual([11, 'Verse']);
    expect(mu.piece.moments.find((m) => m.id === ch.id)).toMatchObject({ at: ch.at });
    expect(mu.piece.moments.find((m) => m.id === ch.id)?.label).toBeUndefined();
    // removing a name on a chord removes only the name
    const q = structuredClone(mu.piece);
    q.moments.find((m) => m.id === ch.id)!.label = 'Again';
    mu = step(q);
    const n = mu.piece.moments.length;
    mu = step(removeSection(mu, 8 * BAR));
    expect(mu.piece.moments).toHaveLength(n);
  });

  it('a name is a marker even where a chord starts; duplicate names are allowed by hand', () => {
    let mu = lantern();
    mu = step(nameSection(mu, 32 * BAR, 'A′'));
    expect(names(mu).filter((x) => x[1] === 'A′')).toHaveLength(2);
    const m = mu.piece.moments.find((x) => x.label === 'A′' && near(x.at, 32 * BAR))!;
    expect(m).toMatchObject({ type: 'shift', by: 0, section: true });
  });
});

describe('L2: key changes', () => {
  it('a new key change takes the key in effect; it moves, never to 0 or onto another', () => {
    let mu = lantern();
    const k = addKeyChange(mu, 20 * BAR);
    mu = step(k);
    expect(keys(mu)).toContainEqual([21, 'Db']);
    // one already there is returned, not doubled
    expect(addKeyChange(mu, 20 * BAR).id).toBe(k.id);
    mu = step(moveKeyChange(mu, k.id, 22 * BAR));
    expect(keys(mu)).toContainEqual([23, 'Db']);
    expect(step(moveKeyChange(mu, k.id, 0)).piece).toEqual(mu.piece);
    expect(step(moveKeyChange(mu, k.id, 28 * BAR)).piece).toEqual(mu.piece);
  });

  it('the start of the playhead’s bar, read with the ms tolerance', () => {
    const p = lantern().piece;
    expect(barStartAt(p, 16 * BAR - 0.02)).toBeCloseTo(15 * BAR, 6);
    expect(barIndexAt(p, 93.333)).toBe(28); // bar 29's start, stored to the ms
    expect(barIndexAt(p, 93.33)).toBe(27);
    expect(onGrid(p, 106.6663)).toBeCloseTo(32 * BAR, 9);
    expect(onGrid(p, 106.66)).toBe(106.66);
  });
});

describe('L2: Delete span lands later moments on their bars (G1-4)', () => {
  it('no 1 ms drift: markers and key changes sit exactly on bar lines after a delete', () => {
    let mu = lantern();
    // stored ms: a marker at 133.333 (bar 41), minus 8 bars (26.667): bar 33 is 106.667, not .666
    mu = step(deleteRange(mu, 28 * BAR, 36 * BAR));
    const outro = mu.piece.moments.find((m) => m.label === 'Outro')!;
    expect(outro.at).toBe(106.667);
    expect(barIndexAt(mu.piece, outro.at)).toBe(32);
    // a paste over 29–33 then leaves the Outro marker alone
    const v = step(pasteRange(mu, 28 * BAR, 32 * BAR, copyRange(mu, 4 * BAR, 8 * BAR)));
    expect(names(v)).toContainEqual([33, 'Outro']);
  });
});

describe('L2: spelling in every key', () => {
  const LET: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const pcOf = (s: string) =>
    (LET[s[0]!]! +
      [...s.slice(1)].reduce((a, c) => a + (c === '♯' ? 1 : c === '♭' ? -1 : 0), 0) +
      12) %
    12;
  const MODES = ['major', 'minor', 'dorian', 'phrygian', 'lydian', 'mixolydian'] as const;
  const TONICS = [
    'C',
    'Db',
    'D',
    'Eb',
    'E',
    'F',
    'F#',
    'Gb',
    'G',
    'Ab',
    'A',
    'Bb',
    'B',
    'C#',
  ] as const;

  it('every name is the right pitch with at most one accidental; scale notes use seven letters', () => {
    for (let t = 0; t < 12; t++)
      for (const scale of MODES) {
        // the tonics the Key note buttons store for each mood
        const tonic = tonicName(t, scale);
        const k: Key = { tonic, scale };
        const tp = pcOf(tonic.replace('#', '♯').replace('b', '♭'));
        for (let pc = 0; pc < 12; pc++) {
          const s = spell(pc, k);
          expect(pcOf(s), `${pc} in ${tonic} ${scale}: ${s}`).toBe(pc);
          expect(s.length, `${pc} in ${tonic} ${scale}: ${s}`).toBeLessThanOrEqual(2);
        }
        const scaleNames = steps7(k).map((iv) => spell(tp + iv, k));
        expect(new Set(scaleNames.map((s) => s[0])).size, `${tonic} ${scale}`).toBe(7);
      }
    // keys spelled only in theory still get one accidental at most
    for (const tonic of TONICS)
      for (const scale of MODES)
        for (let pc = 0; pc < 12; pc++) {
          const s = spell(pc, { tonic, scale });
          expect(pcOf(s)).toBe(pc);
          expect(s.length, `${pc} in ${tonic} ${scale}: ${s}`).toBeLessThanOrEqual(2);
        }
  });

  it('D♭ major: D, E, A, B plain (G1-7); the usual borrowed names elsewhere', () => {
    const Db: Key = { tonic: 'Db', scale: 'major' };
    expect([2, 4, 9, 11].map((pc) => spell(pc, Db))).toEqual(['D', 'E', 'A', 'B']);
    expect([1, 3, 5, 6, 8, 10, 0].map((pc) => spell(pc, Db))).toEqual([
      'D♭',
      'E♭',
      'F',
      'G♭',
      'A♭',
      'B♭',
      'C',
    ]);
    expect(spell(7, Db)).toBe('G'); // ♯IV
    const Gb: Key = { tonic: 'Gb', scale: 'major' };
    expect(spell(11, Gb)).toBe('C♭'); // its own fourth
    expect([7, 9, 2, 4].map((pc) => spell(pc, Gb))).toEqual(['G', 'A', 'D', 'E']);
    const D: Key = { tonic: 'D', scale: 'major' };
    expect([10, 8, 3, 5, 0].map((pc) => spell(pc, D))).toEqual(['B♭', 'G♯', 'E♭', 'F', 'C']);
    const Am: Key = { tonic: 'A', scale: 'minor' };
    expect([1, 6, 8].map((pc) => spell(pc, Am))).toEqual(['C♯', 'F♯', 'G♯']);
    const Fm: Key = { tonic: 'F', scale: 'minor' };
    expect([9, 4, 2].map((pc) => spell(pc, Fm))).toEqual(['A', 'E', 'D']);
    const Cs: Key = { tonic: 'C#', scale: 'major' };
    expect(spell(7, Cs)).toBe('G'); // ♯IV of C♯ is F𝄪: G
    expect(spell(5, Cs)).toBe('E♯'); // its own third
  });
});
