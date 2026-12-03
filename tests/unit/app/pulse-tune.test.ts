/** R9-7: tune note-list helpers, moving regions, and saving pulse and tune fields. */

import { describe, expect, it } from 'vitest';
import { newPiece } from '../../../src/core/defaults';
import { withOpening } from '../opened-piece';
import { parsePiece, serializePiece } from '../../../src/core/schema';
import { decodeSharePayload, encodeSharePayload } from '../../../src/app/share';
import type { Key, Piece, PulseMoment, TuneMoment } from '../../../src/core/types';
import { atPatch, moveMomentsBy } from '../../../src/app/editor/ops';
import {
  MIN_TUNE_LEN,
  addTuneNote,
  lenFromShown,
  lenShown,
  removeTuneNote,
  setTuneLen,
  stepTuneNote,
  tuneBeat,
  tuneEnd,
  tuneNoteStarts,
} from '../../../src/app/editor/tune';

const C: Key = { tonic: 'C', scale: 'major' };

const pulse = (extra: Partial<PulseMoment> = {}): PulseMoment => ({
  id: 'pls',
  type: 'pulse',
  at: 4,
  until: 8,
  step: 0.5,
  pattern: [1, 0.5],
  decay: 0.3,
  floor: 0,
  mode: 'together',
  ...extra,
});

const tune = (extra: Partial<TuneMoment> = {}): TuneMoment => ({
  id: 'tun',
  type: 'tune',
  at: 4,
  notes: [
    { pitch: 60, len: 1 },
    { pitch: 64, len: 0.5 },
    { pitch: 62, len: 1.5 },
  ],
  ...extra,
});

/** One voice on C4 from 0 and four in the pool (so tunes and pulses have something to act on). */
function sounding(extra: Piece['moments'] = []): Piece {
  const p = withOpening(newPiece({ seed: 3 }));
  return { ...p, end: { at: 20, fade: 1 }, moments: [...p.moments, ...extra] };
}

describe('tune helpers', () => {
  it('note starts and end follow the lengths', () => {
    expect(tuneNoteStarts(tune())).toEqual([4, 5, 5.5, 7]);
    expect(tuneEnd(tune())).toBe(7);
    expect(tuneEnd(tune({ notes: [] }))).toBe(4);
  });

  it('lengths show in beats with a tempo, in seconds without', () => {
    expect(tuneBeat({ gridBpm: 120 })).toBe(0.5);
    expect(tuneBeat({})).toBeNull();
    expect(tuneBeat(undefined)).toBeNull();
    expect(lenShown(0.75, 0.5)).toBe(1.5);
    expect(lenShown(0.75, null)).toBe(0.75);
    expect(lenFromShown(1.5, 0.5)).toBe(0.75);
    expect(lenFromShown(0.2, null)).toBe(0.2);
    expect(lenFromShown(0, 0.5)).toBe(MIN_TUNE_LEN);
  });

  it('▲/▼ move one note by a scale step; others stay', () => {
    const n = tune().notes;
    expect(stepTuneNote(n, 0, 1, C)?.map((x) => x.pitch)).toEqual([62, 64, 62]);
    expect(stepTuneNote(n, 1, -1, C)?.map((x) => x.pitch)).toEqual([60, 62, 62]);
    // E → F is a semitone in C major; an off-scale note goes to its nearest step first.
    expect(stepTuneNote(n, 1, 1, C)?.[1].pitch).toBe(65);
    expect(stepTuneNote([{ pitch: 61, len: 1 }], 0, 1, C)?.[0].pitch).toBe(62);
    expect(stepTuneNote([{ pitch: 61, len: 1 }], 0, -1, C)?.[0].pitch).toBe(60);
    expect(stepTuneNote(n, 5, 1, C)).toBeNull();
    expect(stepTuneNote([{ pitch: 127, len: 1 }], 0, 1, C)).toBeNull();
  });

  it('lengths, add and remove', () => {
    const n = tune().notes;
    expect(setTuneLen(n, 1, 2)?.[1].len).toBe(2);
    expect(setTuneLen(n, 1, 0.5)).toBeNull();
    expect(setTuneLen(n, 1, 0)?.[1].len).toBe(MIN_TUNE_LEN);
    expect(setTuneLen(n, 1, NaN)).toBeNull();
    const added = addTuneNote(n, C, 60, null);
    expect(added).toHaveLength(4);
    expect(added[3]).toEqual({ pitch: 64, len: 1.5 });
    expect(addTuneNote([], C, 55.2, 0.5)).toEqual([{ pitch: 55, len: 0.5 }]);
    expect(addTuneNote([], C, 60, null)).toEqual([{ pitch: 60, len: 0.5 }]);
    expect(removeTuneNote(n, 0)?.map((x) => x.pitch)).toEqual([64, 62]);
    expect(removeTuneNote(n, 3)).toBeNull();
    expect(n).toHaveLength(3); // never mutated
  });
});

describe('moving regions', () => {
  it('a lane move carries a pulse’s until; the Time field keeps the region length', () => {
    const p = sounding([pulse()]);
    const moved = moveMomentsBy(p, ['pls'], 2).moments.find((m) => m.id === 'pls') as PulseMoment;
    expect([moved.at, moved.until]).toEqual([6, 10]);
    expect(atPatch(pulse(), 1)).toEqual({ at: 1, until: 5 });
    expect(atPatch(tune(), 1)).toEqual({ at: 1 });
  });
});

describe('saving', () => {
  it('every field the inspector edits survives the file text (autosave) and a share link', async () => {
    const edited = sounding([
      pulse({ pattern: [1, 0, 0.35], mode: 'updown', strike: false, floor: 0.2, decay: 0.15 }),
      tune({ glide: { length: 0.04, land: true } }),
    ]);
    const back = parsePiece(JSON.parse(serializePiece(edited)));
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    const shared = parsePiece(await decodeSharePayload(await encodeSharePayload(edited)));
    for (const p of [back.piece, shared.ok ? shared.piece : null]) {
      expect(p?.moments.find((m) => m.id === 'pls')).toEqual(edited.moments.at(-2));
      expect(p?.moments.find((m) => m.id === 'tun')).toEqual(edited.moments.at(-1));
    }
  });
});
