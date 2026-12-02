/**
 * The bundled examples (PLAN.md §11.1): songs, then experiments (Crease, then Night Sleeper, pinned at
 * the top, owner 2026-11-23), then the originals; the rest of each group by title.
 */
import { describe, expect, it } from 'vitest';
import {
  EXAMPLES,
  EXPERIMENTS,
  FIRST_VISIT_ID,
  ORIGINALS,
  PINNED,
  SONGS,
  hasStoredSettings,
} from '../../../src/app/examples';

describe('examples', () => {
  it('a first visit opens Night Sleeper; any algorhythms setting marks a returning visitor', () => {
    expect(EXAMPLES.find((e) => e.id === FIRST_VISIT_ID)?.title).toBe('Night Sleeper');
    const store = (keys: string[]) => ({
      length: keys.length,
      key: (i: number) => keys[i] ?? null,
    });
    expect(hasStoredSettings(store([]))).toBe(false);
    expect(hasStoredSettings(store(['other.app']))).toBe(false);
    expect(hasStoredSettings(store(['other.app', 'algorhythms.theme']))).toBe(true);
    const broken = {
      get length(): number {
        throw new Error('blocked');
      },
      key: () => null,
    };
    expect(hasStoredSettings(broken)).toBe(false);
  });

  it('pinned experiments come first, in order', () => {
    expect(EXPERIMENTS.slice(0, PINNED.length).map((e) => e.id)).toEqual([...PINNED]);
    expect(EXPERIMENTS[0].title).toBe('Crease');
    expect(EXPERIMENTS[1].title).toBe('Night Sleeper');
  });

  it('the rest of each group is sorted by title', () => {
    const titles = (xs: readonly { title: string }[]) => xs.map((e) => e.title);
    const sorted = (xs: string[]) => [...xs].sort((a, b) => a.localeCompare(b));
    const rest = EXPERIMENTS.slice(PINNED.length);
    expect(titles(rest)).toEqual(sorted(titles(rest)));
    expect(titles(SONGS)).toEqual(sorted(titles(SONGS)));
    expect(titles(ORIGINALS)).toEqual(sorted(titles(ORIGINALS)));
  });

  it('holds nine songs, four experiments, five originals', () => {
    expect([SONGS.length, EXPERIMENTS.length, ORIGINALS.length]).toEqual([9, 4, 5]);
    expect(SONGS.map((e) => e.group)).toEqual(SONGS.map(() => 'songs'));
  });

  it('the order is songs, experiments, originals', () => {
    expect(EXAMPLES).toEqual([...SONGS, ...EXPERIMENTS, ...ORIGINALS]);
  });
});
