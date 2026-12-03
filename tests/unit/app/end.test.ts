import { beforeEach, describe, expect, it, vi } from 'vitest';

// The store needs a few browser globals and the audio module; stub them before importing it.
vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>;
  g.window = globalThis;
  g.document = { title: '', querySelector: () => null };
  g.location = { hash: '', pathname: '/', search: '' };
  g.history = { replaceState: () => undefined };
  g.requestAnimationFrame = (cb: (t: number) => void) => {
    cb(0);
    return 0;
  };
});
vi.mock('../../../src/app/audio', () => {
  const ok = () => Promise.resolve({});
  return {
    configureAudio: () => undefined,
    getEngine: () => null,
    loadAudio: ok,
    loopAudio: ok,
    mixAudio: ok,
    primeAudio: ok,
    resumeAudio: () => undefined,
    swapAudio: ok,
    whenReady: ok,
  };
});

import { newPiece } from '../../../src/core/defaults';
import type { Moment, Piece } from '../../../src/core/types';
import { MIN_END, followContent, withEnd } from '../../../src/app/editor/end';
import {
  beginGesture,
  edit,
  endGesture,
  undo,
  updateGesture,
} from '../../../src/app/editor/history';
import {
  cameraOf,
  currentTime,
  fitWindow,
  loadPiece,
  panBy,
  seekTo,
  setWindow,
  usePlayer,
} from '../../../src/app/store';
import { canvasEnd } from '../../../src/render';

const uni = (id: string, at: number, length = 1): Moment =>
  ({
    id,
    type: 'unison',
    at,
    pitch: 'center',
    octaves: false,
    glide: { length, stagger: 0 },
  }) as unknown as Moment;

/** A split at 0 and a unison at 2 (1 s glide); explicit end at `end` unless undefined. */
function piece(end?: number): Piece {
  const p = newPiece({ seed: 7 });
  const moments = [
    { id: 'spl001', type: 'split', at: 0, count: 3, voicing: 'even' },
    uni('uni001', 2),
  ] as unknown as Moment[];
  const out: Piece = { ...p, moments, end: { ...p.end } };
  if (end === undefined) delete out.end.at;
  else out.end.at = end;
  return out;
}

describe('end extension (pure)', () => {
  it('followContent grows the end only for a moment placed at or past it (B4)', () => {
    const p = piece(10);
    // no tempo: 2 s after the latest start at or past the end
    const moved = { ...p, moments: [p.moments[0]!, { ...p.moments[1]!, at: 40 }] };
    expect(followContent(p, moved).end.at).toBe(42);
    expect(followContent(p, { ...p, moments: [...p.moments, uni('uni003', 10)] }).end.at).toBe(12);
    // a moment that only runs past the end, or starts before it, leaves it alone
    const long = { ...p, moments: [p.moments[0]!, uni('uni002', 9, 30)] };
    expect(followContent(p, long)).toBe(long);
    // every moment new (a deep copy, as the Music edits make), none moved: no change
    const copy = JSON.parse(JSON.stringify(p)) as Piece;
    expect(followContent(p, copy)).toBe(copy);
    // a piece with a moment already past the end is left alone by unrelated edits
    const cut = { ...p, moments: [...p.moments, uni('uni002', 50)] };
    const other = {
      ...cut,
      moments: [cut.moments[0]!, { ...cut.moments[1]!, at: 3 }, cut.moments[2]!],
    };
    expect(followContent(cut, other).end.at).toBe(10);
    // an edit that sets the end itself wins; an automatic end stays automatic
    const both = { ...moved, end: { ...moved.end, at: 12 } };
    expect(followContent(p, both).end.at).toBe(12);
    const auto = piece();
    expect(followContent(auto, { ...auto, moments: [uni('uni009', 90)] }).end.at).toBeUndefined();
  });

  it('with a tempo it grows to the next whole bar', () => {
    const p = { ...piece(8), view: { ...piece(8).view, gridBpm: 120, meter: 4 } };
    const add = (at: number) => followContent(p, { ...p, moments: [...p.moments, uni('x', at)] });
    expect(add(8).end.at).toBe(10);
    expect(add(9.5).end.at).toBe(10);
    expect(add(10).end.at).toBe(12);
    expect(add(7.9).end.at).toBe(8);
  });

  it('withEnd sets (rounded, at least MIN_END) or clears end.at', () => {
    const p = piece(10);
    expect(withEnd(p, 12.34567).end.at).toBe(12.346);
    expect(withEnd(p, -3).end.at).toBe(MIN_END);
    expect(withEnd(p, 10)).toBe(p);
    expect('at' in withEnd(p, undefined).end).toBe(false);
    expect(withEnd(piece(), undefined).end.at).toBeUndefined();
  });
});

describe('end extension through history', () => {
  beforeEach(() => loadPiece(piece(10)));

  it('an edit past an explicit end moves it out; undo restores it', () => {
    edit((p) => ({ ...p, moments: [...p.moments, uni('uni003', 30)] }), 'Add');
    expect(usePlayer.getState().piece.end.at).toBe(32);
    expect(usePlayer.getState().compiled.duration).toBeCloseTo(32, 6);
    undo();
    expect(usePlayer.getState().piece.end.at).toBe(10);
  });

  it('an automatic end follows content through the compiler', () => {
    loadPiece(piece());
    const d0 = usePlayer.getState().compiled.duration;
    edit((p) => ({ ...p, moments: [...p.moments, uni('uni003', 60)] }), 'Add');
    expect(usePlayer.getState().piece.end.at).toBeUndefined();
    expect(usePlayer.getState().compiled.duration).toBeGreaterThan(Math.max(d0, 60));
  });

  it('a drag extends the end with the cumulative change, and shrinks back when dragged back', () => {
    beginGesture('Move');
    const at = (t: number) => (p: Piece) => ({
      ...p,
      moments: [p.moments[0]!, { ...p.moments[1]!, at: t }],
    });
    updateGesture(at(40));
    expect(usePlayer.getState().piece.end.at).toBe(42);
    updateGesture(at(3));
    expect(usePlayer.getState().piece.end.at).toBe(10);
    updateGesture(at(20));
    endGesture();
    expect(usePlayer.getState().piece.end.at).toBe(22);
    undo();
    expect(usePlayer.getState().piece.end.at).toBe(10);
  });

  it('the end handle gesture sets end.at as one undo entry', () => {
    beginGesture('Move the end');
    updateGesture((p) => withEnd(p, 30));
    updateGesture((p) => withEnd(p, 18));
    endGesture();
    expect(usePlayer.getState().piece.end.at).toBe(18);
    expect(usePlayer.getState().compiled.duration).toBeCloseTo(18, 6);
    undo();
    expect(usePlayer.getState().piece.end.at).toBe(10);
  });
});

describe('open canvas in the store', () => {
  beforeEach(() => loadPiece(piece(10)));

  it('pans and zooms past the end, capped at the canvas end; Fit frames the piece', () => {
    const D = usePlayer.getState().compiled.duration;
    setWindow(5);
    panBy(100);
    expect(cameraOf().start).toBeCloseTo(100, 6);
    panBy(1e6);
    expect(cameraOf().start).toBeCloseTo(canvasEnd(D) - 5, 6);
    panBy(-1e7);
    expect(cameraOf().start).toBe(0);
    setWindow(1e6);
    expect(cameraOf().window).toBeCloseTo(canvasEnd(D), 6);
    panBy(30);
    fitWindow();
    expect(cameraOf()).toEqual({ start: 0, window: D });
  });

  it('a paused seek may go past the end (up to the canvas end)', () => {
    const D = usePlayer.getState().compiled.duration;
    seekTo(D + 20);
    expect(currentTime()).toBeCloseTo(D + 20, 6);
    seekTo(1e9);
    expect(currentTime()).toBeCloseTo(canvasEnd(D), 6);
  });
});
