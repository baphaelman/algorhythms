import { describe, expect, it } from 'vitest';
import { keyAt } from '../../../src/core/query';
import type { Piece, PulseMoment } from '../../../src/core/types';
import {
  addChannel,
  addChordBlock,
  addDrums,
  addKeyChange,
  addLength,
  addLevel,
  addRhythm,
  addSound,
  emptySong,
  lengthOf,
  music,
  removeChannel,
  renameChannel,
  reroll,
  rhythmKind,
  setChannel,
  setChannelLines,
  setKeyChange,
  setLength,
  setMood,
  setRhythmKind,
  setTempo,
  setTempoOn,
  setTonic,
  toggleChannel,
  type Music,
} from '../../../src/app/music';

const step = (r: Piece | { piece: Piece }): Music => music('format' in r ? r : r.piece);
const BEAT = 60 / 84;

function base(): Music {
  let mu = music(emptySong(true));
  mu = step(addChannel(mu, 'pad'));
  return step(addChordBlock(mu, 'song', 0, 'D'));
}

describe('rows', () => {
  it('Rhythm: pulse, arpeggio, wander, re-roll, hold', () => {
    let mu = base();
    const r = addRhythm(mu, 'Pad', 0, 8 * BEAT);
    mu = step(r);
    const m = () => mu.piece.moments.find((x) => x.id === r.id)!;
    expect(m()).toMatchObject({ type: 'pulse', mode: 'together' });
    // with a tempo a new Pulse is a grid (H3): eighths, loud on the beats, in 16th cells
    expect((m() as PulseMoment).beat!.bars).toEqual(['A']);
    expect((m() as PulseMoment).step).toBeCloseTo(BEAT / 4, 5);
    expect((m() as PulseMoment).pattern).toEqual(
      Array.from({ length: 16 }, (_, s) => (s % 4 === 0 ? 1 : s % 2 === 0 ? 0.6 : 0)),
    );
    expect((m() as PulseMoment).until).toBeCloseTo(8 * BEAT, 2);
    expect(mu.model.place.get(r.id)).toBe('rhythm');
    expect(mu.model.rows.get('Pad')!.rhythm.map((x) => x.id)).toEqual([r.id]);
    mu = step(setRhythmKind(mu, r.id, 'arp'));
    expect(rhythmKind(m())).toBe('arp');
    expect((m() as PulseMoment).restart).toBeCloseTo(4 * BEAT, 3);
    mu = step(setRhythmKind(mu, r.id, 'wander'));
    expect(m()).toMatchObject({ type: 'walk', over: 'chord' });
    mu = step(reroll(mu, r.id));
    const s1 = m().seed;
    expect(s1).toBeDefined();
    mu = step(reroll(mu, r.id));
    expect(m().seed).not.toBe(s1);
    mu = step(setRhythmKind(mu, r.id, 'hold'));
    expect(mu.piece.moments.some((x) => x.id === r.id)).toBe(false);
  });

  it('Volume, Sound and key changes', () => {
    let mu = base();
    const lv = addLevel(mu, 'Pad', 2, 0.5);
    mu = step(lv);
    expect(mu.model.place.get(lv.id)).toBe('level');
    const snd = addSound(mu, 'Pad', 4);
    mu = step(snd);
    expect(mu.piece.moments.find((x) => x.id === snd.id)).toMatchObject({
      type: 'timbre',
      preset: 'bell',
    });
    expect(mu.model.rows.get('Pad')!.sound).toHaveLength(1);
    const k = addKeyChange(mu, 6);
    mu = step(k);
    // a new key change starts in the key there (L2), to be changed in its panel
    expect(keyAt(mu.score, 7)).toEqual({ tonic: 'D', scale: 'major' });
    mu = step(setKeyChange(mu, k.id, { tonic: 7, scale: 'minor' }));
    expect(keyAt(mu.score, 7)).toEqual({ tonic: 'G', scale: 'minor' });
    expect(mu.model.keys.map((x) => x.id)).toEqual([k.id]);
  });
});

describe('song', () => {
  it('mood, key note, tempo, no tempo, length', () => {
    let mu = base();
    mu = step(setMood(mu, 'sad'));
    expect(mu.piece.key).toEqual({ tonic: 'D', scale: 'minor' });
    mu = step(setTonic(mu, 1));
    expect(mu.piece.key.tonic).toBe('C#');
    mu = step(setTempo(mu, 300));
    expect(mu.piece.view.gridBpm).toBe(240);
    mu = step(setTempo(mu, 84));
    expect(lengthOf(mu)).toBe(8);
    mu = step(addLength(mu, 2));
    expect(lengthOf(mu)).toBe(10);
    mu = step(setLength(mu, 4));
    expect(lengthOf(mu)).toBe(4);
    mu = step(setTempoOn(mu, false));
    expect(mu.piece.view.gridBpm).toBeUndefined();
    expect(lengthOf(mu)).toBeCloseTo(4 * 4 * BEAT, 2);
    mu = step(setTempoOn(mu, true));
    expect(mu.piece.view.gridBpm).toBe(90);
  });
});

describe('channels', () => {
  it('rename, lines, settings, mute and solo, remove', () => {
    let mu = step(addDrums(base()));
    mu = step(renameChannel(mu, 'Pad', 'Choir'));
    expect(mu.model.channels.map((c) => c.name)).toEqual(['Choir', 'Drums']);
    expect(mu.model.strips[0].blocks[0].m.target).toEqual({ part: 'Choir' });
    mu = step(renameChannel(mu, 'Drums', 'Kit'));
    expect(Object.keys(mu.piece.drums!)).toEqual(['Kit']);
    expect(mu.model.beats.every((m) => m.drums === 'Kit')).toBe(true);
    mu = step(renameChannel(mu, 'Kit', 'Choir'));
    expect(mu.model.channels.map((c) => c.name)).toEqual(['Choir', 'Kit']);
    mu = step(setChannelLines(mu, 'Choir', 1));
    expect(mu.model.channels[0].voices).toHaveLength(5);
    mu = step(setChannelLines(mu, 'Choir', -1));
    expect(mu.model.channels[0].voices).toHaveLength(4);
    mu = step(setChannel(mu, 'Choir', { timbre: 'glass', gain: 0.5, low: 55 }));
    for (const v of mu.piece.voices.filter((x) => x.part === 'Choir'))
      expect([v.timbre, v.gain, v.range]).toEqual(['glass', 0.5, [55, 79]]);
    mu = step(toggleChannel(mu, 'Choir', 'mute'));
    expect(mu.piece.voices.filter((x) => x.mute)).toHaveLength(4);
    mu = step(toggleChannel(mu, 'Choir', 'mute'));
    expect(mu.piece.voices.some((x) => x.mute)).toBe(false);
    mu = step(removeChannel(mu, 'Kit'));
    expect(mu.piece.drums).toBeUndefined();
    expect(mu.piece.moments.every((m) => m.drums === undefined)).toBe(true);
    mu = step(removeChannel(mu, 'Choir'));
    expect(mu.piece.voices).toEqual([]);
    expect(mu.piece.moments).toEqual([]);
  });
});
