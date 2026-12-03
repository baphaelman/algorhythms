// Held spans (v9.3, "blocks follow the sound"): a block runs from where its change really begins
// (a landing glide: before its time) to where the next one's begins. The prototype's highlight
// check picks these two blocks.
import { describe, expect, it } from 'vitest';
import {
  blockLabel,
  groupBlocks,
  heldOf,
  music,
  noteOwner,
  setArrive,
  type Music,
} from '../../../src/app/music';
import { loadExample } from './helpers';

const CASES: [string, string, number, number, number][] = [
  // file, Choir block, its time, sounds from, to (the next block's change start)
  ['experiments/night-sleeper.algorhythms.json', 'E♭ G A B♭ D', 73.33, 69.82, 81.74],
  ['experiments/crease.algorhythms.json', 'Em', 19.5, 16.0, 24.78],
];
const choir = (mu: Music) => mu.model.strips.find((s) => s.label === 'Choir')!;

describe.each(CASES)('%s, Choir "%s"', (file, name, at, a, z) => {
  const mu = music(loadExample(file));
  const blocks = choir(mu).blocks;
  const i = blocks.findIndex((b) => blockLabel(mu.score, b.m) === name);
  const b = blocks[i];

  it('lands: its block starts where its glide does, before its time', () => {
    expect(b.at).toBeCloseTo(at, 2);
    expect(b.a).toBeCloseTo(a, 2);
    expect(b.z).toBeCloseTo(z, 2);
    // the compiled glide: the first segment it owns starts at the block's start
    const starts = mu.score.voices.flatMap((v) =>
      v.segments.filter((s) => s.momentId === b.ids[0]).map((s) => s.t0),
    );
    expect(Math.min(...starts)).toBeCloseTo(b.a, 6);
    // the block before ends where this one's change begins
    expect(blocks[i - 1].z).toBeCloseTo(b.a, 2);
  });

  it('heldOf gives the block span and its lines', () => {
    const h = heldOf(mu, b.ids[0])!;
    expect([h.a, h.b]).toEqual([b.a, b.z]);
    const choirVoices = mu.model.channels.find((c) => c.name === 'Choir')!.voices;
    for (const v of choirVoices) expect(h.voices.has(v)).toBe(true);
  });

  it('a click on its line inside the span picks it', () => {
    const v = [...heldOf(mu, b.ids[0])!.voices][0];
    expect(noteOwner(mu, v, (b.at + b.z) / 2)).toBe(b.ids[0]);
  });

  it('on Float it starts at its time again', () => {
    const f = music(setArrive(mu, b.ids[0], 'float'));
    const fb = choir(f).blocks[i];
    expect(fb.ids).toEqual(b.ids);
    expect(fb.a).toBeCloseTo(fb.at, 2);
    expect(choir(f).blocks[i - 1].z).toBeCloseTo(fb.at, 2);
    expect(heldOf(f, b.ids[0])!.a).toBeCloseTo(fb.at, 2);
  });
});

describe('groupBlocks', () => {
  it('joins blocks whose spans start within the tolerance', () => {
    const mu = music(loadExample('experiments/night-sleeper.algorhythms.json'));
    const bs = choir(mu).blocks;
    expect(groupBlocks(bs, 1e-6)).toHaveLength(bs.length);
    const g = groupBlocks(bs, 7);
    expect(g.length).toBeLessThan(bs.length);
    expect(g.flatMap((x) => x.ids)).toEqual(bs.flatMap((x) => x.ids));
    for (const x of g) expect(x.z).toBe(x.blocks[x.blocks.length - 1].z);
  });
});
