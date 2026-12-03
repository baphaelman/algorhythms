// The editor's fields are real format fields: parsed, kept, serialised and shared; the compiler
// ignores them.
import { describe, expect, it } from 'vitest';
import { compile } from '../../../src/core/compiler/compile';
import { parsePiece, serializePiece } from '../../../src/core/schema';
import type { Piece } from '../../../src/core/types';
import { decodeShareLink, encodeShareLink } from '../../../src/app/share';
import {
  addChannel,
  addChordBlock,
  addDrums,
  emptySong,
  layStroke,
  music,
  nameSection,
  setPlaysOn,
  type Music,
} from '../../../src/app/music';

const step = (r: Piece | { piece: Piece }): Music => music('format' in r ? r : r.piece);

function full(): Piece {
  let mu = music(emptySong(true));
  mu = step(addChannel(mu, 'pad'));
  mu = step(addChannel(mu, 'bells'));
  mu = step(addChannel(mu, 'keys'));
  mu = step(addDrums(mu));
  mu = step(addChordBlock(mu, 'song', 0, 'D'));
  const r = layStroke(mu, 'Bells', [{ t0: 1, len: 0.5, pitch: 74 }]);
  mu = step(r);
  mu = step(setPlaysOn(mu, r.id, 'Keys', 'above'));
  mu = step(nameSection(mu, 5, 'B'));
  return mu.piece;
}

const canon = (p: Piece): Piece => {
  const r = parsePiece(JSON.parse(serializePiece(p)));
  if (!r.ok) throw new Error(r.errors.join('; '));
  return r.piece;
};

describe('format', () => {
  const piece = full();

  it('has every editor field', () => {
    const m = piece.moments;
    expect(m.some((x) => x.songChord)).toBe(true);
    expect(m.some((x) => x.drums === 'Drums')).toBe(true);
    expect(m.some((x) => x.type === 'shift' && x.section)).toBe(true);
    expect(m.some((x) => x.type === 'tune' && x.copy?.shift === 'above')).toBe(true);
    expect(piece.voices.some((v) => v.melody)).toBe(true);
    expect(piece.voices.some((v) => v.drum === 'kick')).toBe(true);
    expect(piece.drums?.Drums.patterns.A.rows).toBeDefined();
  });

  it('parses and serialises unchanged', () => {
    // (parsing rounds times to the millisecond once)
    const once = canon(piece);
    expect(serializePiece(canon(once))).toBe(serializePiece(once));
    expect(once.drums).toEqual(piece.drums);
    expect(once.moments.map((m) => [m.songChord, m.drums, m.type === 'tune' ? m.copy : 0])).toEqual(
      piece.moments.map((m) => [m.songChord, m.drums, m.type === 'tune' ? m.copy : 0]),
    );
    expect(once.voices.map((v) => [v.melody, v.drum])).toEqual(
      piece.voices.map((v) => [v.melody, v.drum]),
    );
  });

  it('share links round-trip it', async () => {
    const link = await encodeShareLink(piece, 'https://example.test/');
    const r = parsePiece(await decodeShareLink(link));
    expect(r.ok).toBe(true);
    if (r.ok) expect(serializePiece(r.piece)).toBe(serializePiece(canon(piece)));
  });

  it('the compiler ignores the fields', () => {
    const bare = JSON.parse(JSON.stringify(piece)) as Piece;
    delete bare.drums;
    for (const v of bare.voices) {
      delete v.melody;
      delete v.drum;
    }
    for (const m of bare.moments) {
      delete m.songChord;
      delete m.drums;
      if (m.type === 'shift') delete m.section;
      if (m.type === 'tune') delete m.copy;
    }
    expect(JSON.stringify(compile(bare))).toBe(JSON.stringify(compile(piece)));
  });
});
