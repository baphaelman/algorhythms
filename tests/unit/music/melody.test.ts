import { describe, expect, it } from 'vitest';
import { chordAt } from '../../../src/core/query';
import type { Piece, TuneMoment } from '../../../src/core/types';
import {
  addChannel,
  addChordBlock,
  addMelodyLine,
  copyOn,
  derive,
  emptySong,
  layStroke,
  music,
  prepare,
  removeTune,
  resetCopyNote,
  setPlaysOn,
  setTonic,
  stepNote,
  tuneNotes,
  type Music,
} from '../../../src/app/music';

const step = (_mu: Music, r: Piece | { piece: Piece }): Music => music('format' in r ? r : r.piece);
const mod12 = (p: number) => ((Math.round(p) % 12) + 12) % 12;

/** A Pad holding C major over 8 bars, a Bells melody and a second chord channel (Keys). */
function base(): { mu: Music; tune: string } {
  let mu = music(emptySong(true));
  mu = step(mu, setTonic(mu, 0)); // C major
  mu = step(mu, addChannel(mu, 'pad'));
  mu = step(mu, addChannel(mu, 'bells'));
  mu = step(mu, addChannel(mu, 'keys'));
  mu = step(mu, addChordBlock(mu, 'song', 0, 'C'));
  const beat = 60 / 84;
  const notes = [72, 74, 76, 77, 79, 81].map((pitch, i) => ({
    t0: beat * (2 + i),
    len: beat,
    pitch,
  }));
  const r = layStroke(mu, 'Bells', notes);
  return { mu: step(mu, r), tune: r.id };
}

describe('melodies', () => {
  it('a stroke makes a tune with the trailing rest', () => {
    const { mu, tune } = base();
    const m = mu.piece.moments.find((x) => x.id === tune) as TuneMoment;
    expect(m.target).toEqual({ part: 'Bells' });
    expect(m.notes.at(-1)).toEqual({ rest: true, len: 0.25 });
    expect(
      tuneNotes(mu.score, m)
        .filter((n) => !n.rest)
        .map((n) => n.p),
    ).toEqual([72, 74, 76, 77, 79, 81]);
    expect(mu.model.place.get(tune)).toBe('melody');
  });

  it('a stroke over a tune splices into it', () => {
    const { mu, tune } = base();
    const beat = 60 / 84;
    const r = layStroke(mu, 'Bells', [{ t0: beat * 3, len: beat, pitch: 60 }]);
    expect(r.id).toBe(tune);
    const m = r.piece.moments.find((x) => x.id === tune) as TuneMoment;
    expect(m.notes.filter((n) => !n.rest).map((n) => n.pitch)).toEqual([72, 60, 76, 77, 79, 81]);
  });
});

describe('Plays on copies', () => {
  it('harmony above and below pick chord tones, octaves move by 12', () => {
    const { mu: mu0, tune } = base();
    let mu = step(mu0, setPlaysOn(mu0, tune, 'Keys', 'above'));
    const src = mu.piece.moments.find((x) => x.id === tune) as TuneMoment;
    const copy = copyOn(mu.piece, tune, 'Keys')!;
    expect(copy.copy).toEqual({ of: tune, shift: 'above' });
    expect(copy.line).toBe('high');
    expect(mu.model.place.get(copy.id)).toBe('copy');
    const s = src.notes.filter((n) => !n.rest);
    const c = copy.notes.filter((n) => !n.rest);
    expect(c).toHaveLength(s.length);
    let t = src.at;
    src.notes.forEach((n, i) => {
      if (!n.rest) {
        const pcs = chordAt(mu.score, t + 1e-4)!.pcs;
        const q = (copy.notes[i] as { pitch: number }).pitch;
        expect(pcs).toContain(mod12(q));
        expect(q - n.pitch).toBeGreaterThanOrEqual(2);
        expect(q - n.pitch).toBeLessThanOrEqual(9);
      }
      t += n.len;
    });
    mu = step(mu, setPlaysOn(mu, tune, 'Keys', 'below'));
    const below = copyOn(mu.piece, tune, 'Keys')!.notes.filter((n) => !n.rest);
    below.forEach((n, i) => {
      expect([0, 4, 7]).toContain(mod12(n.pitch!));
      expect(s[i].pitch! - n.pitch!).toBeGreaterThanOrEqual(2);
    });
    mu = step(mu, setPlaysOn(mu, tune, 'Keys', 'up'));
    expect(
      copyOn(mu.piece, tune, 'Keys')!
        .notes.filter((n) => !n.rest)
        .map((n) => n.pitch),
    ).toEqual(s.map((n) => n.pitch! + 12));
  });

  it('copies follow their source; an edited note stays on the copy', () => {
    const { mu: mu0, tune } = base();
    let mu = step(mu0, setPlaysOn(mu0, tune, 'Keys', 'down'));
    const cid = copyOn(mu.piece, tune, 'Keys')!.id;
    // edit the source: the copy follows
    mu = step(mu, stepNote(mu, tune, 0, 1));
    expect((copyOn(mu.piece, tune, 'Keys')!.notes[0] as { pitch: number }).pitch).toBe(74 - 12);
    // edit the copy: its own note
    mu = step(mu, stepNote(mu, cid, 1, 0, 1));
    const c = copyOn(mu.piece, tune, 'Keys')!;
    expect(c.copy!.over).toEqual({ 1: 74 });
    expect((c.notes[1] as { pitch: number }).pitch).toBe(74);
    mu = step(mu, resetCopyNote(mu, cid, 1));
    expect(copyOn(mu.piece, tune, 'Keys')!.copy!.over).toBeUndefined();
    expect((copyOn(mu.piece, tune, 'Keys')!.notes[1] as { pitch: number }).pitch).toBe(62);
    // the source goes: so does the copy
    mu = step(mu, removeTune(mu, tune));
    expect(mu.piece.moments.filter((m) => m.type === 'tune')).toHaveLength(0);
  });

  it('Add a line: a new melody channel playing a harmony below', () => {
    const { mu: mu0, tune } = base();
    const r = addMelodyLine(mu0, tune);
    const mu = music(r.piece);
    expect(mu.model.channels.map((c) => c.name)).toContain('Bells 2');
    const c = mu.piece.moments.find((m) => m.id === r.id) as TuneMoment;
    expect(c.copy).toEqual({ of: tune, shift: 'below' });
    expect(c.notes.filter((n) => !n.rest)).toHaveLength(6);
  });

  it('derive is idempotent and a copy whose source is gone goes', () => {
    const { mu: mu0, tune } = base();
    const mu = step(mu0, setPlaysOn(mu0, tune, 'Keys', 'above'));
    expect(prepare(mu.piece).piece).toBe(mu.piece);
    const once = derive(mu.piece, mu.score);
    expect(derive(once, mu.score)).toBe(once);
    expect(derive(mu.piece)).toBe(mu.piece);
    const orphan = { ...mu.piece, moments: mu.piece.moments.filter((m) => m.id !== tune) };
    expect(derive(orphan).moments.some((m) => m.type === 'tune')).toBe(false);
  });
});
