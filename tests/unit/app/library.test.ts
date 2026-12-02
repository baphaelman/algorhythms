/** The Library's logic (phase 1 scope 6): its shelves, card text and the lazy picture cache. */
import { describe, expect, it } from 'vitest';
import { EXPERIMENTS, ORIGINALS, SONGS, type Example } from '../../../src/app/examples';
import { SHELVES, cardMeta, linesText, thumbCache } from '../../../src/app/library';

describe('Library shelves', () => {
  it('holds every Song and Experiment, in order, and no Original', () => {
    expect(SHELVES.map((s) => s.heading)).toEqual(['Songs', 'Experiments']);
    expect(SHELVES[0].items).toEqual(SONGS);
    expect(SHELVES[1].items).toEqual(EXPERIMENTS);
    const ids = SHELVES.flatMap((s) => s.items.map((e) => e.id));
    for (const o of ORIGINALS) expect(ids).not.toContain(o.id);
    expect(ORIGINALS.map((o) => o.title)).toContain('Clockwork Heron');
  });
});

describe('card text', () => {
  it('counts lines, not notes', () => {
    expect(linesText(1)).toBe('1 line');
    expect(linesText(9)).toBe('9 lines');
  });
  it('shows the length once known', () => {
    expect(cardMeta(9)).toBe('9 lines');
    expect(cardMeta(9, 151.4)).toBe('2:31 · 9 lines');
  });
});

const ex = (id: string): Example => ({ id, title: id, lines: 1, group: 'songs', json: {} });

/** A cache whose drawings resolve when the test says so. */
function harness() {
  const drawn: string[] = [];
  const cache = thumbCache<string>(
    (e, dark) => {
      drawn.push(`${e.id}${dark ? ' dark' : ''}`);
      if (e.id === 'bad') return Promise.reject(new Error('no'));
      return Promise.resolve(`pic of ${e.id}`);
    },
    () => Promise.resolve(),
  );
  return { drawn, cache };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('thumbCache', () => {
  it('draws one at a time in the order asked, then serves from the cache', async () => {
    const { drawn, cache } = harness();
    const got: string[] = [];
    cache.want(ex('a'), false, (t) => got.push(t));
    cache.want(ex('b'), false, (t) => got.push(t));
    cache.want(ex('a'), false, (t) => got.push(t)); // asked twice: drawn once
    await settle();
    expect(drawn).toEqual(['a', 'b']);
    expect(got).toEqual(['pic of a', 'pic of a', 'pic of b']);
    expect(cache.get('a', false)).toBe('pic of a');
    expect(cache.get('a', true)).toBeUndefined();
    cache.want(ex('a'), false, (t) => got.push(t));
    expect(got.at(-1)).toBe('pic of a'); // synchronously, from the cache
    expect(drawn).toEqual(['a', 'b']);
  });

  it('keeps light and dark apart', async () => {
    const { drawn, cache } = harness();
    cache.want(ex('a'), true, () => {});
    await settle();
    expect(drawn).toEqual(['a dark']);
    expect(cache.get('a', true)).toBe('pic of a');
  });

  it('a cancelled wish is never drawn (the Library closed)', async () => {
    const { drawn, cache } = harness();
    const stop = cache.want(ex('a'), false, () => {});
    stop();
    await settle();
    expect(drawn).toEqual([]);
  });

  it('a failed drawing is not retried and does not stop the queue', async () => {
    const { drawn, cache } = harness();
    let b = '';
    cache.want(ex('bad'), false, () => {});
    cache.want(ex('b'), false, (t) => (b = t));
    await settle();
    expect(b).toBe('pic of b');
    cache.want(ex('bad'), false, () => {});
    await settle();
    expect(drawn).toEqual(['bad', 'b']);
  });
});
