// S5: groove channels (bass, 808, drums) land new melodies on the beat; melodic ones glide after.
import { describe, expect, it } from 'vitest';
import { pitchAt, activeAt } from '../../../src/core/query';
import type { Piece, TuneMoment } from '../../../src/core/types';
import {
  addChannel,
  addDrums,
  emptySong,
  importMidi,
  layStroke,
  music,
  renameChannel,
  setPlaysOn,
  setTuneLand,
  type Music,
} from '../../../src/app/music';
import { channelRole } from '../../../src/app/music/role';
import { readMidi } from '../../../src/midi/read';
import { eot, melodyTrack, smf, tempo, timeSig } from '../midi/build-smf';

const step = (r: Piece | { piece: Piece }): Music => music('format' in r ? r : r.piece);
const B = 60 / 84;

/** Lead (flute), Bass renamed 808, Pad, Bells, Keys. */
function song(): Music {
  let mu = music(emptySong(true));
  for (const k of ['lead', 'bass', 'pad', 'bells', 'keys']) mu = step(addChannel(mu, k));
  return step(renameChannel(mu, 'Bass', '808'));
}
const tune = (mu: Music, id: string) => mu.piece.moments.find((m) => m.id === id) as TuneMoment;
/** The sounding pitch of a channel at t. */
const heard = (mu: Music, part: string, t: number) => {
  const i = activeAt(mu.score, t).find((k) => (mu.piece.voices[k]!.part ?? '') === part)!;
  return pitchAt(mu.score.voices[i]!, t)!;
};
const stroke = (lo: number) => [0, 2].map((k, i) => ({ t0: B * (4 + i), len: B, pitch: lo + k }));

describe('S5 channel roles', () => {
  it('the role rule: bass, 808, sub, drums and low ranges groove; the rest is melodic', () => {
    let mu = song();
    mu = step(addDrums(mu));
    const p = mu.piece;
    expect(channelRole(p, '808')).toBe('groove');
    expect(channelRole(p, 'Lead')).toBe('melodic');
    expect(channelRole(p, 'Pad')).toBe('melodic');
    expect(channelRole(p, 'Bells')).toBe('melodic');
    expect(channelRole(p, 'Keys')).toBe('melodic');
    const drums = [...new Set(p.voices.filter((v) => v.drum).map((v) => v.part ?? ''))];
    expect(drums.length).toBeGreaterThan(0);
    for (const d of drums) expect(channelRole(p, d)).toBe('groove');
    // by name alone (range high) and by range alone (name plain)
    const q = structuredClone(p);
    for (const v of q.voices) if (v.part === 'Keys') v.part = 'Sub';
    expect(channelRole(q, 'Sub')).toBe('groove');
    for (const v of q.voices) if (v.part === 'Pad') v.range = [28, 55];
    expect(channelRole(q, 'Pad')).toBe('groove');
    for (const v of q.voices) if (v.part === 'Pad') v.range = [28, 56];
    expect(channelRole(q, 'Pad')).toBe('melodic');
    expect(channelRole(q, 'Nope')).toBe('melodic');
  });

  it('a melody drawn on an 808 lands; one drawn on a flute starts', () => {
    let mu = song();
    const r1 = layStroke(mu, '808', stroke(36));
    mu = step(r1);
    const r2 = layStroke(mu, 'Lead', stroke(72));
    mu = step(r2);
    expect(tune(mu, r1.id).glide?.land).toBe(true);
    expect(tune(mu, r2.id).glide?.land).toBeUndefined();
    // the second note's pitch is there on its beat on the 808, still sliding on the flute
    const t = B * 5 + 0.01;
    expect(heard(mu, '808', t)).toBeCloseTo(38, 1);
    expect(heard(mu, 'Lead', t)).toBeLessThan(73.9);
  });

  it('Plays on copies and MIDI imports take the role too; the panel switch flips it', () => {
    let mu = song();
    const r = layStroke(mu, 'Lead', stroke(72));
    mu = step(r);
    mu = step(setPlaysOn(mu, r.id, '808', 'same'));
    const copy = mu.piece.moments.find(
      (m): m is TuneMoment =>
        m.type === 'tune' && !!m.copy && JSON.stringify(m.target) === '{"part":"808"}',
    )!;
    expect(copy.glide?.land).toBe(true);
    // the source switching on the beat / after reaches the copy
    mu = step(setTuneLand(mu, r.id, true));
    expect(tune(mu, r.id).glide?.land).toBe(true);
    mu = step(setTuneLand(mu, r.id, false));
    expect(tune(mu, r.id).glide?.land).toBe(false);
    const f = readMidi(
      smf(1, 96, [
        [[0, ...tempo(84)], [0, ...timeSig(4, 4)], eot],
        melodyTrack(
          [
            [40, 1],
            [43, 1],
          ],
          96,
          0,
          'T',
        ),
      ]),
    );
    const m = step(importMidi(mu, f, null, '808', 0));
    const imported = m.piece.moments.filter(
      (x): x is TuneMoment =>
        x.type === 'tune' && !x.copy && JSON.stringify(x.target) === '{"part":"808"}',
    );
    expect(imported.length).toBe(1);
    expect(imported[0]!.glide?.land).toBe(true);
  });
});
