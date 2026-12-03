/** Keyboard reach on the Music board (PLAN §11.5): the cursor's moves (src/app/ui/music/nav.ts). */
import { describe, expect, it } from 'vitest';
import { music } from '../../../src/app/music';
import {
  cursorTime,
  firstCursor,
  lineNotes,
  linesAt,
  moveCursor,
  type Cursor,
  type NavStrip,
} from '../../../src/app/ui/music/nav';
import { loadExample } from './helpers';

const mu = music(loadExample('experiments/night-sleeper.algorhythms.json'));
const voices = mu.score.voices;
/** Song first, then the channels' own strips (the board's order). */
const strips: NavStrip[] = [
  ...mu.model.strips.filter((s) => s.id === 'song'),
  ...mu.model.strips.filter((s) => s.id !== 'song'),
].filter((s) => s.blocks.length);

describe('the board cursor', () => {
  it('Night Sleeper has strips with several blocks and lines to walk', () => {
    expect(strips.length).toBeGreaterThan(0);
    expect(strips[0]!.blocks.length).toBeGreaterThan(2);
    expect(voices.some((v) => lineNotes(v).length > 2)).toBe(true);
  });

  it('starts on the selection, else the block at the playhead on the first strip', () => {
    const b = strips[0]!.blocks[2]!;
    expect(firstCursor(strips, voices, b.a + 0.01)).toEqual({
      kind: 'block',
      strip: strips[0]!.id,
      id: b.ids[0],
    });
    const sel: Cursor = { kind: 'line', voice: 0, t: 5 };
    expect(firstCursor(strips, voices, 0, sel)).toBe(sel);
    expect(firstCursor([], voices, 30)?.kind).toBe('line');
  });

  it('← → walk the blocks of a strip and stop at its ends', () => {
    const s = strips[0]!;
    let c: Cursor = { kind: 'block', strip: s.id, id: s.blocks[0]!.ids[0]! };
    expect(moveCursor(strips, voices, c, 'ArrowLeft')).toEqual(c);
    for (let i = 1; i < s.blocks.length; i++) {
      c = moveCursor(strips, voices, c, 'ArrowRight');
      expect(c).toEqual({ kind: 'block', strip: s.id, id: s.blocks[i]!.ids[0] });
    }
    expect(moveCursor(strips, voices, c, 'ArrowRight')).toEqual(c);
  });

  it('↓ from the last strip lands on the top line there; ↑ from it goes back to the strips', () => {
    const last = strips[strips.length - 1]!;
    const b = last.blocks[1] ?? last.blocks[0]!;
    const c: Cursor = { kind: 'block', strip: last.id, id: b.ids[0]! };
    const down = moveCursor(strips, voices, c, 'ArrowDown');
    expect(down.kind).toBe('line');
    if (down.kind !== 'line') return;
    const t = cursorTime(strips, c);
    const top = linesAt(voices, down.t)[0];
    if (top) expect(down.voice).toBe(top.voice);
    expect(Math.abs(down.t - t)).toBeLessThan(60);
    const up = moveCursor(strips, voices, down, 'ArrowUp');
    // the top line goes up to the last strip, to the block nearest in time
    if (linesAt(voices, down.t)[0]?.voice === down.voice) {
      expect(up).toMatchObject({ kind: 'block', strip: last.id });
    }
  });

  it('↑ ↓ on the score go line by line by pitch at that time', () => {
    // a time where at least three lines hold notes
    const t = [10, 20, 30, 40, 50, 60, 70, 80].find((x) => linesAt(voices, x).length >= 3)!;
    expect(t).toBeDefined();
    const lines = linesAt(voices, t);
    let c: Cursor = { kind: 'line', voice: lines[0]!.voice, t };
    for (let i = 1; i < lines.length; i++) {
      c = moveCursor(strips, voices, c, 'ArrowDown');
      expect(c).toEqual({ kind: 'line', voice: lines[i]!.voice, t });
    }
    expect(moveCursor(strips, voices, c, 'ArrowDown')).toEqual(c);
    for (let i = lines.length - 2; i >= 0; i--) {
      c = moveCursor(strips, voices, c, 'ArrowUp');
      expect(c).toEqual({ kind: 'line', voice: lines[i]!.voice, t });
    }
    // pitches fall as the cursor goes down
    for (let i = 1; i < lines.length; i++) expect(lines[i]!.p).toBeLessThanOrEqual(lines[i - 1]!.p);
  });

  it('← → on a line go note by note', () => {
    const v = voices.find((x) => lineNotes(x).length > 2)!;
    const ns = lineNotes(v);
    let c: Cursor = { kind: 'line', voice: v.index, t: (ns[0]!.t0 + ns[0]!.t1) / 2 };
    c = moveCursor(strips, voices, c, 'ArrowRight');
    expect(c.kind === 'line' && c.t > ns[1]!.t0 && c.t < ns[1]!.t1).toBe(true);
    c = moveCursor(strips, voices, c, 'ArrowLeft');
    expect(c.kind === 'line' && c.t > ns[0]!.t0 && c.t < ns[0]!.t1).toBe(true);
    expect(moveCursor(strips, voices, c, 'ArrowLeft')).toEqual(c);
    // notes are holds: sorted, not overlapping, each one pitch
    for (let i = 1; i < ns.length; i++) expect(ns[i]!.t0).toBeGreaterThanOrEqual(ns[i - 1]!.t1);
  });
});
