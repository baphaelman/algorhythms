/** Phase 2 B: the kit's number field and hint fitting, the timeline's layout and sections. */
import { describe, expect, it } from 'vitest';
import { fitCount, formatExact, parseExact, stepExact } from '../../../src/app/ui/kit/exact';
import {
  barBeat,
  fitLabel,
  groupForms,
  layoutBlocks,
  linearAxis,
  rulerTicks,
  snapTime,
  timeLabel,
  wordForms,
} from '../../../src/app/ui/timeline/layout';
import {
  moveSection,
  nameSection,
  sectionEdit,
  sectionsOf,
  tempoOf,
} from '../../../src/app/ui/timeline/sections';
import { compile } from '../../../src/core/compiler/compile';
import type { Moment, Piece } from '../../../src/core/types';
import { parsePiece } from '../../../src/core/schema';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const mono = (t: string) => t.length * 6;

describe('kit: exact field', () => {
  it('formats without trailing zeros, with a real minus', () => {
    expect(formatExact(0.5)).toBe('0.5');
    expect(formatExact(2)).toBe('2');
    expect(formatExact(-1.25)).toBe('−1.25');
    expect(formatExact(-0.0001)).toBe('0');
    // whole numbers keep their zeros (S1: a range of 40 showed "4")
    expect(formatExact(40, 0)).toBe('40');
    expect(formatExact(100, 0)).toBe('100');
    expect(formatExact(0, 0)).toBe('0');
    expect(formatExact(10, 2)).toBe('10');
    expect(formatExact(10.5, 2)).toBe('10.5');
  });
  it('parses, clamps and snaps to the step', () => {
    expect(parseExact('0,3', 0, 1, 0.1)).toBe(0.3);
    expect(parseExact('−2', -5, 5)).toBe(-2);
    expect(parseExact('12', 0, 10)).toBe(10);
    expect(parseExact('0.27', 0, 1, 0.05)).toBe(0.25);
    expect(parseExact('abc', 0, 1)).toBeNull();
    expect(parseExact('', 0, 1)).toBeNull();
  });
  it('steps by one or ten steps, clamped', () => {
    expect(stepExact(0.3, 1, 0, 1, 0.1)).toBe(0.4);
    expect(stepExact(0.3, -1, 0, 1, 0.1, true)).toBe(0);
  });
  it('fits hints from the front', () => {
    expect(fitCount(40, [30, 30, 30], 100)).toBe(2);
    expect(fitCount(40, [30, 30, 30], 130)).toBe(3);
    expect(fitCount(120, [30], 100)).toBe(0);
  });
});

describe('timeline: axis and ruler', () => {
  const ax = linearAxis(100, 76, 1076);
  it('maps seconds to px and back', () => {
    expect(ax.X(0)).toBe(76);
    expect(ax.X(100)).toBe(1076);
    expect(ax.T(576)).toBe(50);
  });
  it('reads bar:beat and labels times', () => {
    const tp = { bpm: 120, meter: 4 };
    expect(barBeat(0, tp)).toEqual({ bar: 1, beat: 1 });
    expect(barBeat(2.5, tp)).toEqual({ bar: 2, beat: 2 });
    expect(barBeat(7.9999, tp)).toEqual({ bar: 5, beat: 1 });
    expect(timeLabel(2.5, tp)).toBe('bar 2:2');
    expect(timeLabel(12.34, null)).toBe('12.3 s');
  });
  it('thins bar ticks to 28 px, seconds to 40 px', () => {
    const bars = rulerTicks(ax, 100, { bpm: 120, meter: 4 }); // 2 s bars = 20 px
    expect(bars[1].x - bars[0].x).toBeGreaterThanOrEqual(28);
    expect(bars[0].text).toBe('01');
    expect(bars[1].text).toBe('03');
    const secs = rulerTicks(ax, 100, null); // 10 px/s
    expect(secs[1].x - secs[0].x).toBeGreaterThanOrEqual(40);
    expect(secs[1].text).toBe('0:05');
  });
  it('snaps to bars, or to 0.1 s', () => {
    expect(snapTime(4.9, { bpm: 120, meter: 4 })).toBe(4);
    expect(snapTime(4.94, null)).toBe(4.9);
    expect(snapTime(-3, null)).toBe(0);
  });
});

describe('timeline: labels that fit', () => {
  it('draws the first form that fits, else nothing', () => {
    expect(fitLabel(mono, ['Up a third', 'Up a', 'Up'], 0, 70)?.text).toBe('Up a third');
    expect(fitLabel(mono, ['Up a third', 'Up a', 'Up'], 0, 40)?.text).toBe('Up a');
    expect(fitLabel(mono, ['Up a third', 'Up a', 'Up'], 0, 15)).toBeNull();
    const f = fitLabel(mono, ['ab'], 10, 30, 4)!;
    expect(f.x).toBe(14);
    expect(f.x + f.w).toBeLessThanOrEqual(30 - 4);
  });
  it('shortens on whole words and drops trailing punctuation', () => {
    expect(wordForms('Up a third, home')).toEqual(['Up a third, home', 'Up a third', 'Up a', 'Up']);
    expect(wordForms('Bloom')).toEqual(['Bloom']);
  });
  it('counts what starts together', () => {
    expect(groupForms(['Am', 'A'], 'Am · F', 2)).toEqual(['Am · F', 'Am +1', 'A +1', '×2']);
    expect(groupForms(['Am'], 'Am', 1)).toEqual(['Am']);
  });
});

describe('timeline: held blocks', () => {
  const ax = linearAxis(10, 0, 1000); // 100 px/s
  it('holds each block to the next start, the last to the end', () => {
    const L = layoutBlocks(
      [
        { key: 'b', start: 4, label: 'B' },
        { key: 'a', start: 0, label: 'A' },
      ],
      ax,
      10,
    );
    expect(L.map((l) => [l.block.key, l.a, l.z])).toEqual([
      ['a', 0, 400],
      ['b', 400, 1000],
    ]);
  });
  it('joins blocks closer than 4 px, with a count, and never overlaps', () => {
    const L = layoutBlocks(
      [
        { key: 'a', start: 1, label: 'Am' },
        { key: 'b', start: 1.02, label: 'F' },
        { key: 'c', start: 5, label: 'G' },
      ],
      ax,
      10,
    );
    expect(L).toHaveLength(2);
    expect(L[0].keys).toEqual(['a', 'b']);
    expect(L[0].forms[0]).toBe('Am · F');
    expect(L[0].forms).toContain('×2');
    for (let i = 1; i < L.length; i++) expect(L[i].a).toBeGreaterThanOrEqual(L[i - 1].z);
  });
  it('draws the arrival ramp and the land tick', () => {
    const [l] = layoutBlocks(
      [{ key: 'a', start: 1, arrive: 2, land: 2, label: 'Am', end: 3 }],
      ax,
      10,
    );
    expect(l.ramp).toEqual([100, 200]);
    expect(l.tick).toBe(200);
    expect(l.z).toBe(300);
    const [f] = layoutBlocks([{ key: 'a', start: 1, land: 1, label: 'Am' }], ax, 10);
    expect(f.tick).toBeNull();
    expect(f.ramp).toBeNull();
  });
  it('labels never overflow their block', () => {
    const blocks = Array.from({ length: 40 }, (_, i) => ({
      key: String(i),
      start: i * 0.25,
      label: `Chord number ${i}`,
    }));
    for (const l of layoutBlocks(blocks, ax, 10)) {
      const f = fitLabel(mono, l.forms, Math.max(0, l.a), Math.min(1000, l.z));
      if (f) expect(f.x + f.w).toBeLessThanOrEqual(l.z - 4 + 1e-9);
    }
  });
});

describe('timeline: sections are labelled moments', () => {
  const piece = (): Piece => {
    const r = parsePiece(
      readFileSync(
        join(import.meta.dirname, '../../../examples/songs/late-bloom.algorhythms.json'),
        'utf8',
      ),
    );
    if (!r.ok) throw new Error('parse');
    return r.piece;
  };
  it('lists labelled moments, one section per time', () => {
    const p = piece();
    const ss = sectionsOf(p, compile(p));
    const labelled = new Set(p.moments.filter((m) => m.label?.trim() && !m.muted).map((m) => m.at));
    expect(ss.map((s) => s.at)).toEqual([...labelled].sort((a, b) => a - b));
    for (const s of ss) expect(s.a).toBeLessThanOrEqual(s.at);
  });
  it('names a time with no moment by a marker that changes no line', () => {
    const p = piece();
    const before = compile(p);
    const t = 0.37;
    expect(p.moments.some((m) => Math.abs(m.at - t) < 1e-3)).toBe(false);
    const q = sectionEdit(p, before, (mu) => nameSection(mu, t, 'Intro'));
    const added = q.moments.find((m) => m.label === 'Intro')!;
    expect(added).toMatchObject({ type: 'shift', by: 0, section: true });
    const after = compile(q);
    expect(after.voices.map((v) => v.segments)).toEqual(before.voices.map((v) => v.segments));
    expect(sectionsOf(q, after).find((s) => s.at === t)?.labels).toEqual(['Intro']);
    expect(after.momentSpans.some((s) => s.id === added.id)).toBe(true);
    // Moving and renaming it; an empty name removes the marker.
    const ed = (fn: Parameters<typeof sectionEdit>[2]) => sectionEdit(q, after, fn);
    const moved = ed((mu) => moveSection(mu, t, 2));
    expect(moved.moments.find((m) => m.id === added.id)?.at).toBe(2);
    expect(
      ed((mu) => nameSection(mu, t, 'Verse')).moments.find((m) => m.id === added.id)?.label,
    ).toBe('Verse');
    expect(ed((mu) => nameSection(mu, t, '')).moments.some((m) => m.id === added.id)).toBe(false);
  });
  it('names a section with a marker even where a moment starts; an empty name removes it (L2)', () => {
    const p = piece();
    const host = p.moments.find(
      (m) => !m.muted && !p.moments.some((o) => o.label && Math.abs(o.at - m.at) < 1e-3),
    ) as Moment;
    const sc = compile(p);
    const q = sectionEdit(p, sc, (mu) => nameSection(mu, host.at, 'Here'));
    const labelled = q.moments.filter((m) => m.label === 'Here');
    expect(labelled).toHaveLength(1);
    expect(labelled[0]).toMatchObject({ type: 'shift', by: 0, section: true, at: host.at });
    expect(q.moments).toHaveLength(p.moments.length + 1);
    expect(q.moments.find((m) => m.id === host.id)?.label).toBeUndefined();
    const r = sectionEdit(q, compile(q), (mu) => nameSection(mu, host.at, '', labelled[0].id));
    expect(r.moments).toHaveLength(p.moments.length);
    expect(sectionEdit(p, sc, (mu) => nameSection(mu, host.at, ''))).toBe(p);
  });
  it('reads the tempo grid', () => {
    const p = piece();
    expect(tempoOf({ ...p, view: { ...p.view, gridBpm: 90, meter: 3 } })).toEqual({
      bpm: 90,
      meter: 3,
    });
    expect(tempoOf({ ...p, view: { ...p.view, gridBpm: undefined } })).toBeNull();
  });
});
