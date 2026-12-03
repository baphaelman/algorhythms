/**
 * The Music window (phase 2 J1): what a piece opens on, the − / + ladder, the readout, the FIT
 * toggle's window, the window kept in the piece out of undo; a channel's Level keeps its balance.
 */
import { describe, expect, it, vi } from 'vitest';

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
    mixAudio: ok,
    primeAudio: ok,
    resumeAudio: () => undefined,
    swapAudio: ok,
    whenReady: ok,
    auditionAudio: ok,
    isLiveAudio: () => false,
    loopAudio: ok,
    endAuditionAudio: () => undefined,
  };
});

import { DEFAULT_VIEW } from '../../../src/core/defaults';
import type { Piece } from '../../../src/core/types';
import { channelGain, scaleGains, setPartGain } from '../../../src/app/editor/parts';
import { undo } from '../../../src/app/editor/history';
import { addChannel, emptySong, music, setChannel } from '../../../src/app/music';
import { useMusic } from '../../../src/app/music-selection';
import {
  defaultWindow,
  openWindow,
  stepWindow,
  storedWindow,
  unfitWindow,
  windowReadout,
  windowSteps,
} from '../../../src/app/music-window';
import { loadPiece, storeWindow, usePlayer } from '../../../src/app/store';
import { musicEdit } from '../../../src/app/ui/music/actions';
import { loadExample } from '../music/helpers';

const lateBloom = () => loadExample('songs/late-bloom.algorhythms.json');
const kiteDay = () => loadExample('songs/kite-day.algorhythms.json');
const tempoFree = (window = 20): Piece => {
  const p = emptySong(false);
  return { ...p, view: { ...p.view, window } };
};
/** Seconds per bar at 92 bpm in 4 (Late Bloom). */
const BAR92 = (60 / 92) * 4;

describe('the window a piece opens on', () => {
  it('is 8 bars with a tempo, 20 s without, when the piece stores the default', () => {
    const k = kiteDay();
    expect(k.view.window).toBe(DEFAULT_VIEW.window);
    expect(defaultWindow(k)).toBeCloseTo(8 * (60 / 100) * 4, 6);
    expect(storedWindow(k)).toBeCloseTo(19.2, 6);
    expect(storedWindow(tempoFree())).toBe(20);
  });

  it('is the stored window when the piece chose one (clamped to 2 s)', () => {
    expect(storedWindow(lateBloom())).toBe(12);
    expect(storedWindow(tempoFree(0.5))).toBe(2);
    expect(storedWindow(tempoFree(33))).toBe(33);
  });

  it('is the whole song when the song fits it', () => {
    expect(openWindow(kiteDay(), 300)).toEqual({ window: 19.2, fit: false });
    expect(openWindow(kiteDay(), 19.2).fit).toBe(true);
    expect(openWindow(tempoFree(), 15).fit).toBe(true);
  });
});

describe('the ladder and the readout', () => {
  it('steps along bars with a tempo, seconds without, never under 2 s', () => {
    const lb = lateBloom();
    expect(windowSteps(lb).map((w) => Math.round((w / BAR92) * 100) / 100)).toEqual([
      1, 2, 4, 8, 16, 32, 64, 128, 256,
    ]);
    expect(windowSteps(tempoFree())).toEqual([2, 5, 10, 20, 40, 80, 160, 320, 640]);
    const fast = { ...lb, view: { ...lb.view, gridBpm: 200 } };
    expect(windowSteps(fast)[0]).toBeCloseTo(2.4, 6); // 2 bars: 1 bar (1.2 s) is under 2 s
  });

  it('+ narrows to the next step, − widens; past the song is the whole song', () => {
    const lb = lateBloom();
    const D = 52 * BAR92;
    expect(stepWindow(lb, 8 * BAR92, 1, D)).toBeCloseTo(4 * BAR92, 6);
    expect(stepWindow(lb, 8 * BAR92, -1, D)).toBeCloseTo(16 * BAR92, 6);
    // from between steps: the next one in that direction
    expect(stepWindow(lb, 12, 1, D)).toBeCloseTo(4 * BAR92, 6);
    expect(stepWindow(lb, 12, -1, D)).toBeCloseTo(8 * BAR92, 6);
    expect(stepWindow(lb, 32 * BAR92, -1, D)).toBe(Infinity);
    expect(stepWindow(lb, BAR92, 1, D)).toBeCloseTo(BAR92, 6);
    expect(stepWindow(tempoFree(), 2, 1, 100)).toBe(2);
  });

  it('reads bars with a tempo, seconds without', () => {
    const lb = lateBloom();
    expect(windowReadout(lb, 8 * BAR92)).toBe('8 bars');
    expect(windowReadout(lb, BAR92)).toBe('1 bar');
    expect(windowReadout(lb, 1.5 * BAR92)).toBe('1.5 bars');
    expect(windowReadout(lb, 12)).toBe('5 bars');
    expect(windowReadout(tempoFree(), 20)).toBe('20 s');
    expect(windowReadout(tempoFree(), 4.25)).toBe('4.3 s');
  });

  it('FIT pressed again goes back to the last window, or the widest step under the song', () => {
    const lb = lateBloom();
    expect(unfitWindow(lb, 12, 100)).toBe(12);
    expect(unfitWindow(lb, null, 100)).toBeCloseTo(32 * BAR92, 6);
    expect(unfitWindow(lb, 200, 100)).toBeCloseTo(32 * BAR92, 6);
    expect(unfitWindow(tempoFree(), null, 1.5)).toBeNull();
  });
});

describe('the board on open and the stored window', () => {
  it('opens Late Bloom on its window and a short song whole', () => {
    loadPiece(lateBloom());
    expect(useMusic.getState().cam).toMatchObject({ fit: false, window: 12, start: 0 });
    loadPiece(emptySong(true));
    expect(useMusic.getState().cam.fit).toBe(true);
  });

  it('holds a window on an untouched piece until its first edit, and keeps it out of undo', () => {
    loadPiece(lateBloom());
    const opened = usePlayer.getState().piece;
    storeWindow(4 * BAR92);
    expect(usePlayer.getState().piece).toBe(opened);
    musicEdit('Add channel', (mu) => addChannel(mu, 'pad'));
    expect(usePlayer.getState().piece.view.window).toBeCloseTo(4 * BAR92, 3);
    storeWindow(16 * BAR92);
    expect(usePlayer.getState().piece.view.window).toBeCloseTo(16 * BAR92, 3);
    undo();
    expect(usePlayer.getState().piece.view.window).toBeCloseTo(16 * BAR92, 3);
  });

  it('a new song is saved anyway: its window goes straight into it', () => {
    loadPiece(emptySong(true), { source: 'new' });
    storeWindow(4);
    expect(usePlayer.getState().piece.view.window).toBe(4);
  });
});

describe("a channel's Level", () => {
  it('scales every line together, the loudest to the value', () => {
    expect(scaleGains([1, 0.5, 0.25], 0.5)).toEqual([0.5, 0.25, 0.125]);
    expect(scaleGains([0, 0], 0.7)).toEqual([0.7, 0.7]);
    expect(channelGain([0.4, 0.9])).toBe(0.9);
  });

  it('keeps a kit balanced in the panel and the Channels drawer', () => {
    let p = emptySong(true);
    p = { ...p, voices: [] };
    const mu = music(addChannel(music(p), 'pad').piece);
    const part = mu.model.channels[0]!.part;
    const ids = mu.piece.voices.map((v) => v.id);
    const kit: Piece = {
      ...mu.piece,
      voices: mu.piece.voices.map((v, i) => ({ ...v, gain: [1, 0.5, 0.25, 0.25][i] ?? 0.25 })),
    };
    const a = setChannel(music(kit), part, { gain: 0.5 });
    expect(a.voices.map((v) => v.gain)).toEqual(ids.map((_, i) => [0.5, 0.25, 0.125, 0.125][i]));
    const b = setPartGain(kit, part, 2);
    expect(b.voices.map((v) => v.gain)).toEqual(ids.map((_, i) => [2, 1, 0.5, 0.5][i]));
  });
});
