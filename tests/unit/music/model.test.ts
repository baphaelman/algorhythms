import { describe, expect, it } from 'vitest';
import { compile } from '../../../src/core/compiler/compile';
import { derive, music, musicOf, prepare } from '../../../src/app/music';
import { EXAMPLES, loadExample } from './helpers';

describe('the Music model on every bundled piece', () => {
  it.each(EXAMPLES)('%s: every moment is placed, nothing changes', (rel) => {
    const piece = loadExample(rel);
    const before = JSON.stringify(piece);
    const r = prepare(piece);
    // no copies or drums: derive hands back the same object, one compile
    expect(r.piece).toBe(piece);
    expect(derive(piece, r.score)).toBe(piece);
    expect(JSON.stringify(r.score)).toBe(JSON.stringify(compile(piece)));
    const mu = musicOf(r.piece, r.score);
    for (const m of piece.moments) expect(mu.model.place.has(m.id), `${rel} ${m.id}`).toBe(true);
    expect(mu.model.place.size).toBe(new Set(piece.moments.map((m) => m.id)).size);
    // each strip moment is in exactly one block
    const inBlocks = mu.model.strips.flatMap((s) => s.blocks.flatMap((b) => b.ids));
    expect(new Set(inBlocks).size).toBe(inBlocks.length);
    expect(inBlocks.length).toBe([...mu.model.place.values()].filter((p) => p === 'strip').length);
    expect(JSON.stringify(piece)).toBe(before);
  });

  it('channels are parts; voices without a part are "Lines"', () => {
    const mu = music(loadExample('experiments/night-sleeper.algorhythms.json'));
    const parts = new Set(mu.piece.voices.map((v) => v.part ?? ''));
    expect(mu.model.channels.map((c) => c.part).sort()).toEqual([...parts].sort());
    for (const c of mu.model.channels) expect(c.name).toBe(c.part || 'Lines');
  });
});
