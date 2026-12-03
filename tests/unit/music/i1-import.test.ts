// Phase 2 I1: Import MIDI onto a channel, Plays on from a bar, Split here.
import { describe, expect, it } from 'vitest';
import { activeAt, pitchAt } from '../../../src/core/query';
import type { Piece, TuneMoment } from '../../../src/core/types';
import {
  addChannel,
  copyLead,
  copyOn,
  emptySong,
  fitOctaves,
  importMidi,
  importNotice,
  midiStartAt,
  layStroke,
  midiChoices,
  midiLanes,
  midiTimeline,
  moveTune,
  music,
  resetCopyNote,
  setCopyShift,
  setPlaysOn,
  setPlaysOnRange,
  splitTune,
  stepNote,
  timelineOf,
  tuneNotes,
  type Music,
} from '../../../src/app/music';
import { readMidi } from '../../../src/midi/read';
import { eot, melodyTrack, smf, tempo, timeSig } from '../midi/build-smf';

const step = (r: Piece | { piece: Piece }): Music => music('format' in r ? r : r.piece);
const near = (a: number, b: number, e = 2e-3) => Math.abs(a - b) < e;

/** An empty song at `bpm` (null: no tempo) with Lead (1 line, 62–91), Keys and Bass. */
function song(bpm: number | null = 64): Music {
  const p = emptySong(bpm !== null);
  if (bpm) {
    p.view.gridBpm = bpm;
    p.end.at = (60 / bpm) * 4 * 16;
  }
  let mu = music(p);
  for (const k of ['lead', 'keys', 'bass']) mu = step(addChannel(mu, k));
  return mu;
}
const tunes = (mu: Music, part: string) =>
  mu.piece.moments.filter(
    (m): m is TuneMoment =>
      m.type === 'tune' && !m.copy && timelineOf(mu.score, m).length > 0 && partOf(mu, m) === part,
  );
const partOf = (mu: Music, m: TuneMoment): string => {
  const t = m.target as { part?: string; voices?: string[] };
  return t.part ?? mu.piece.voices.find((v) => v.id === t.voices?.[0])?.part ?? '';
};
const notesOf = (mu: Music, part: string) =>
  tunes(mu, part)
    .flatMap((m) => timelineOf(mu.score, m))
    .sort((a, b) => a.t0 - b.t0);
/** The pitches a channel sounds at t. */
const heard = (mu: Music, part: string, t: number) =>
  activeAt(mu.score, t)
    .filter((i) => (mu.piece.voices[i]!.part ?? '') === part)
    .map((i) => Math.round(pitchAt(mu.score.voices[i]!, t)!))
    .sort((a, b) => a - b);

// a small original tune, at 64 bpm, ppq 96, starting on beat 2 of the file's bar 3 (8 empty beats + 1)
const TUNE: [number | null, number][] = [
  [null, 9],
  [74, 0.5],
  [76, 0.5],
  [78, 1],
  [81, 1.5],
  [79, 0.5],
  [78, 2],
];
const tuneFile = (bpm = 64) =>
  readMidi(
    smf(1, 96, [
      [[0, ...tempo(bpm)], [0, ...timeSig(4, 4)], eot],
      melodyTrack(TUNE, 96, 0, 'Tune'),
    ]),
  );

describe('Import MIDI: timing', () => {
  it("a 64 bpm file lands on a 64 bpm piece's beats; (K1) it keeps its empty bars", () => {
    const mu = song(64);
    const B = 60 / 64;
    const ns = midiTimeline(mu.piece, tuneFile(), null, 4 * B);
    // the file's bar 1 at bar 2: its first note (bar 3 beat 2 of the file) at the song's 4:2
    expect(ns.map((n) => +((n.t0 - 4 * B) / B).toFixed(3))).toEqual([9, 9.5, 10, 11, 12.5, 13]);
    expect(ns.map((n) => +(n.len / B).toFixed(3))).toEqual([0.5, 0.5, 1, 1.5, 0.5, 2]);
  });
  it('beats map to the piece’s tempo, whatever the file’s', () => {
    const mu = song(90);
    const B = 60 / 90;
    const ns = midiTimeline(mu.piece, tuneFile(140), null, 0);
    expect(ns.map((n) => +(n.t0 / B).toFixed(3))).toEqual([9, 9.5, 10, 11, 12.5, 13]);
  });
  it('without a tempo the file’s seconds are used', () => {
    const mu = song(null);
    const ns = midiTimeline(mu.piece, tuneFile(120), null, 2);
    expect(ns.map((n) => +n.t0.toFixed(3))).toEqual([6.5, 6.75, 7, 7.5, 8.25, 8.5]);
  });
  it('(K1) the file starts at the start of the playhead’s bar', () => {
    const B = 60 / 64;
    expect(midiStartAt(song(64).piece, 4 * B)).toBeCloseTo(4 * B, 9);
    expect(midiStartAt(song(64).piece, 4 * B - 0.001)).toBeCloseTo(4 * B, 9);
    expect(midiStartAt(song(64).piece, 6.5 * B)).toBeCloseTo(4 * B, 9);
    expect(midiStartAt(song(64).piece, 3.9 * B)).toBe(0);
    expect(midiStartAt(song(null).piece, 2.3)).toBe(2.3);
  });
});

describe('Import MIDI: lanes, rests, range', () => {
  it('chords take lines lowest first; a legato sliver is trimmed, not a chord', () => {
    const legato = [
      { t0: 0, len: 1.05, pitch: 60 },
      { t0: 1, len: 1, pitch: 62 },
    ];
    expect(midiLanes(legato).lanes).toHaveLength(1);
    expect(midiLanes(legato).lanes[0]![0]!.len).toBeCloseTo(1, 9);
    const chords = [
      { t0: 0, len: 1, pitch: 67 },
      { t0: 0, len: 1, pitch: 60 },
      { t0: 0, len: 1, pitch: 64 },
      { t0: 1, len: 1, pitch: 62 },
      { t0: 1, len: 1, pitch: 65 },
      { t0: 1, len: 1, pitch: 69 },
    ].sort((a, b) => a.t0 - b.t0 || a.pitch - b.pitch);
    const { lanes } = midiLanes(chords);
    expect(lanes.map((l) => l.map((n) => n.pitch))).toEqual([
      [60, 62],
      [64, 65],
      [67, 69],
    ]);
    expect(midiLanes(chords, 2).dropped).toBe(2);
  });
  it('the whole set moves by octaves first, then single notes', () => {
    const ns = [40, 43, 47, 70].map((pitch, i) => ({ t0: i, len: 1, pitch }));
    const r = fitOctaves(ns, 52, 79);
    expect(r).toEqual({ octaves: 1, moved: 1 });
    expect(ns.map((n) => n.pitch)).toEqual([52, 55, 59, 70]);
  });
  it('lists each track and channel with its note count and range', () => {
    const f = readMidi(
      smf(1, 96, [
        [[0, ...tempo(64)], eot],
        melodyTrack(TUNE, 96, 0, 'Tune'),
        melodyTrack(
          [
            [40, 1],
            [45, 1],
          ],
          96,
          1,
          'Bass',
        ),
      ]),
    );
    expect(midiChoices(f)).toEqual([
      { track: 1, channel: 0, name: 'Tune', notes: 6, lo: 74, hi: 81 },
      { track: 2, channel: 1, name: 'Bass', notes: 2, lo: 40, hi: 45 },
    ]);
  });
});

describe('Import MIDI onto a channel', () => {
  it('a melody on Lead from the playhead, sounding the file’s notes', () => {
    const mu = song(64);
    const B = 60 / 64;
    const r = importMidi(mu, tuneFile(), { track: 1, channel: 0 }, 'Lead', 0);
    expect(r.info).toMatchObject({ notes: 6, melodies: 1, octaves: 0, moved: 0, lines: [] });
    expect(importNotice(r.info, 'Lead')).toBe('Imported 6 notes on Lead');
    expect(importNotice(r.info, 'Lead', mu.piece)).toBe('Imported 6 notes on Lead from bar 3:2');
    const after = step(r);
    const ns = notesOf(after, 'Lead');
    expect(ns.map((n) => n.pitch)).toEqual([74, 76, 78, 81, 79, 78]);
    expect(near(ns[0]!.t0, 9 * B)).toBe(true);
    expect(heard(after, 'Lead', 11.5 * B + 0.2)).toEqual([81]);
  });
  it('a long rest starts a new melody (2 bars, as Draw joins)', () => {
    const mu = song(64);
    const f = readMidi(
      smf(0, 96, [
        melodyTrack(
          [
            [74, 1],
            [null, 8], // 2 bars: still one melody
            [76, 1],
            [null, 9], // over 2 bars: a new one
            [78, 1],
          ],
          96,
        ),
      ]),
    );
    const r = importMidi(mu, f, null, 'Lead', 0);
    expect(r.info.melodies).toBe(2);
    expect(tunes(step(r), 'Lead')).toHaveLength(2);
  });
  it('joins a melody it lands just after; out-of-range notes move by octaves and the notice says so', () => {
    let mu = song(64);
    const B = 60 / 64;
    mu = step(layStroke(mu, 'Lead', [{ t0: 0, len: B, pitch: 74 }]));
    const f = readMidi(
      smf(0, 96, [
        melodyTrack(
          [
            [50, 1],
            [52, 1],
            [55, 1],
            [74, 1],
          ],
          96,
        ),
      ]),
    );
    const r = importMidi(mu, f, null, 'Lead', 2 * B);
    expect(r.info.octaves).toBe(1);
    expect(r.info.moved).toBe(0);
    expect(importNotice(r.info, 'Lead')).toMatch(/moved up an octave to fit its range/);
    const after = step(r);
    expect(tunes(after, 'Lead')).toHaveLength(1);
    expect(notesOf(after, 'Lead').every((n) => n.pitch! >= 62 && n.pitch! <= 91)).toBe(true);
  });
  it('chords: the lowest notes on the channel, the others on new lines (Lead 2, Lead 3)', () => {
    const mu = song(64);
    const f = readMidi(
      smf(0, 96, [
        [
          [0, 0x90, 62, 90],
          [0, 0x90, 66, 90],
          [0, 0x90, 69, 90],
          [192, 0x80, 62, 0],
          [0, 0x80, 66, 0],
          [0, 0x80, 69, 0],
          [0, 0x90, 64, 90],
          [0, 0x90, 67, 90],
          [0, 0x90, 71, 90],
          [192, 0x80, 64, 0],
          [0, 0x80, 67, 0],
          [0, 0x80, 71, 0],
          eot,
        ],
      ]),
    );
    const r = importMidi(mu, f, null, 'Lead', 0);
    expect(r.info).toMatchObject({ notes: 6, lines: ['Lead 2', 'Lead 3'], melodies: 3 });
    expect(importNotice(r.info, 'Lead')).toBe(
      'Imported 6 notes on Lead · 3 melodies · chord notes on Lead 2, Lead 3',
    );
    const after = step(r);
    const B = 60 / 64;
    const at = (t: number) => ['Lead', 'Lead 2', 'Lead 3'].map((c) => heard(after, c, t));
    expect(at(B)).toEqual([[62], [66], [69]]);
    expect(at(3 * B)).toEqual([[64], [67], [71]]);
    // the new lines sit after Lead, with its sound
    const parts = after.piece.voices.map((v) => v.part);
    expect(parts.indexOf('Lead 2')).toBe(parts.indexOf('Lead') + 1);
    expect(after.piece.voices.find((v) => v.part === 'Lead 3')!.timbre).toBe('flute');
  });
});

/** Lead: 8 notes, one a bar over bars 1–8 (pass 1: 1–4, pass 2: 5–8), on Keys an octave down. */
function twoPasses(): { mu: Music; id: string; bar: number } {
  let mu = song(64);
  const bar = (60 / 64) * 4;
  const r = layStroke(
    mu,
    'Lead',
    [74, 76, 78, 79, 74, 76, 78, 81].map((pitch, i) => ({ t0: i * bar, len: bar, pitch })),
  );
  mu = step(r);
  mu = step(setPlaysOn(mu, r.id, 'Keys', 'down'));
  return { mu, id: r.id, bar };
}

describe('Plays on from a bar', () => {
  it('a range plays only the notes starting in it; the copy starts at its first', () => {
    const { mu: mu0, id, bar } = twoPasses();
    const mu = step(setPlaysOnRange(mu0, id, 'Keys', 4 * bar, null));
    const c = copyOn(mu.piece, id, 'Keys')!;
    expect(c.copy).toMatchObject({ from: +(4 * bar).toFixed(3) });
    expect(near(c.at, 4 * bar)).toBe(true);
    expect(
      tuneNotes(mu.score, c)
        .filter((n) => !n.rest)
        .map((n) => n.p),
    ).toEqual([62, 64, 66, 69]);
    expect(heard(mu, 'Keys', 2 * bar + 0.3)).toEqual([]);
    expect(heard(mu, 'Keys', 5 * bar + 0.3)).toEqual([64]);
    // until: only bar 6
    const mu2 = step(setPlaysOnRange(mu, id, 'Keys', 5 * bar, 6 * bar));
    const c2 = copyOn(mu2.piece, id, 'Keys')!;
    expect(c2.notes).toEqual([
      { pitch: 64, len: +bar.toFixed(6) },
      { rest: true, len: 0.25 },
    ]);
    expect(heard(mu2, 'Keys', 7 * bar + 0.3)).toEqual([]);
  });
  it('the range stays when the shift changes and moves with the melody', () => {
    const { mu: mu0, id, bar } = twoPasses();
    let mu = step(setPlaysOnRange(mu0, id, 'Keys', 4 * bar, null));
    mu = step(setPlaysOn(mu, id, 'Keys', 'same'));
    const c = copyOn(mu.piece, id, 'Keys')!;
    expect(c.copy!.from).toBeCloseTo(4 * bar, 3);
    mu = step(setCopyShift(mu, c.id, 'down'));
    expect(copyOn(mu.piece, id, 'Keys')!.copy!.from).toBeCloseTo(4 * bar, 3);
    mu = step(moveTune(mu, id, 4)); // one bar later
    expect(copyOn(mu.piece, id, 'Keys')!.copy!.from).toBeCloseTo(5 * bar, 3);
    expect(heard(mu, 'Keys', 4 * bar + 0.3)).toEqual([]);
    expect(heard(mu, 'Keys', 5 * bar + 0.3)).toEqual([62]); // 74 an octave down, from bar 6
  });
  it('an edit on a ranged copy keys its source note; Back to the copy clears it', () => {
    const { mu: mu0, id, bar } = twoPasses();
    let mu = step(setPlaysOnRange(mu0, id, 'Keys', 4 * bar, null));
    let c = copyOn(mu.piece, id, 'Keys')!;
    const lead = copyLead(mu.piece, c);
    const i = tuneNotes(mu.score, c).findIndex((n) => !n.rest && n.p === 64);
    mu = step(stepNote(mu, c.id, i, 1));
    c = copyOn(mu.piece, id, 'Keys')!;
    expect(Object.keys(c.copy!.over!)).toEqual([String(i + lead)]);
    expect(heard(mu, 'Keys', 5 * bar + 0.3)).toEqual([66]);
    mu = step(resetCopyNote(mu, c.id, i));
    expect(copyOn(mu.piece, id, 'Keys')!.copy!.over).toBeUndefined();
  });
  it('a piece without ranges keeps its copies exactly', () => {
    const { mu, id } = twoPasses();
    const c = copyOn(mu.piece, id, 'Keys')!;
    const src = mu.piece.moments.find((m) => m.id === id) as TuneMoment;
    expect(c.at).toBe(src.at);
    expect(c.notes.length).toBe(src.notes.length);
    expect(c.copy).toEqual({ of: id, shift: 'down' });
  });
});

describe('Split here', () => {
  it('splits at the playhead; the halves sound as before and both keep their Plays on', () => {
    const { mu, id, bar } = twoPasses();
    const before = [0.5, 3.5, 4.5, 7.5].map((b) => [
      heard(mu, 'Lead', b * bar),
      heard(mu, 'Keys', b * bar),
    ]);
    const r = splitTune(mu, id, 4 * bar);
    expect(r.id).not.toBe('');
    const after = step(r);
    expect(tunes(after, 'Lead')).toHaveLength(2);
    expect(copyOn(after.piece, id, 'Keys')).toBeDefined();
    expect(copyOn(after.piece, r.id, 'Keys')).toBeDefined();
    expect(
      [0.5, 3.5, 4.5, 7.5].map((b) => [
        heard(after, 'Lead', b * bar),
        heard(after, 'Keys', b * bar),
      ]),
    ).toEqual(before);
  });
  it('a copy whose range covers one half stays only on that half; its own notes follow', () => {
    const { mu: mu0, id, bar } = twoPasses();
    let mu = step(setPlaysOnRange(mu0, id, 'Keys', 4 * bar, null));
    const c = copyOn(mu.piece, id, 'Keys')!;
    const i = tuneNotes(mu.score, c).findIndex((n) => !n.rest && n.p === 69);
    mu = step(stepNote(mu, c.id, i, -1)); // 69 → 67 on Keys only
    const r = splitTune(mu, id, 4 * bar);
    const after = step(r);
    expect(copyOn(after.piece, id, 'Keys')).toBeUndefined();
    const c2 = copyOn(after.piece, r.id, 'Keys')!;
    expect(c2.copy!.from).toBeCloseTo(4 * bar, 3);
    expect(
      tuneNotes(after.score, c2)
        .filter((n) => !n.rest)
        .map((n) => n.p),
    ).toEqual([62, 64, 66, 67]);
  });
  it('does nothing where one side has no notes', () => {
    const { mu, id } = twoPasses();
    expect(splitTune(mu, id, 0).id).toBe('');
    expect(splitTune(mu, id, 100).id).toBe('');
  });
});
