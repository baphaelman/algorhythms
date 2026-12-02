/**
 * One transport (phase 1 O1): the app's player is the video's clock. Switching surfaces never
 * pauses or seeks; play started in Video stops at the section's end and runs the cards silently;
 * music playing on from another surface doesn't stop; leaving Video mid lead-in hands over to the
 * music. The player's transport is faked (a wall clock), the rest is the app's own.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({
  now: 0,
  pos: 0,
  at: 0,
  playing: false,
  seeks: [] as number[],
  pauses: 0,
}));

vi.mock('../../../src/app/store', async (orig) => {
  const real = await orig<typeof import('../../../src/app/store')>();
  const status = (s: 'playing' | 'paused') =>
    real.usePlayer.setState((p) => ({ transport: { ...p.transport, status: s } }));
  const currentTime = () => (fake.playing ? fake.pos + (fake.now - fake.at) / 1000 : fake.pos);
  return {
    ...real,
    currentTime,
    play: () => {
      if (fake.playing) return;
      fake.playing = true;
      fake.at = fake.now;
      status('playing');
    },
    pause: () => {
      if (!fake.playing) return;
      fake.pos = currentTime();
      fake.playing = false;
      fake.pauses++;
      status('paused');
    },
    seekTo: (t: number) => {
      fake.seeks.push(t);
      fake.pos = t;
      fake.at = fake.now;
    },
  };
});

import * as store from '../../../src/app/store';
import {
  closeSurface,
  openSurface,
  pausePreview,
  playPreview,
  scrubPreview,
  switchMode,
  tickVideo,
  useExportUi,
  videoNow,
  videoPlaying,
  type Runtime,
} from '../../../src/app/ui/export-state';
import { useExportSurface } from '../../../src/app/export-surface';

/** The video's clock: a 3 s lead-in before the section 10–20 s and a 4 s end card after it. */
const CLOCK = { from: 7, to: 24, lead: 3, span: { start: 10, end: 20 } };

/** Advances the wall clock by `s` seconds, a frame at a time. */
function run(s: number): void {
  for (let i = 0; i < Math.round(s * 60); i++) {
    fake.now += 1000 / 60;
    tickVideo();
  }
}

beforeEach(() => {
  Object.assign(fake, { now: 0, pos: 0, at: 0, playing: false, seeks: [], pauses: 0 });
  vi.spyOn(performance, 'now').mockImplementation(() => fake.now);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  store.usePlayer.setState((p) => ({ transport: { ...p.transport, status: 'paused' } }));
  useExportSurface.setState({ surface: null, watch: false });
  openSurface('video');
  useExportUi.setState((s) => ({
    runtime: { previewClock: () => CLOCK } as unknown as Runtime,
    form: { ...s.form, format: 'video' },
  }));
  fake.seeks = [];
});

afterEach(() => {
  closeSurface();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('one transport', () => {
  it('switching surfaces never pauses or moves the playhead', () => {
    closeSurface();
    fake.pos = 3;
    store.play();
    for (const go of [
      () => openSurface('poster'),
      () => switchMode('video'),
      () => switchMode('poster'),
      () => openSurface('video'),
      () => closeSurface(),
    ]) {
      go();
      run(0.5);
      expect(videoPlaying()).toBe(true);
    }
    expect(fake.seeks).toEqual([]);
    expect(fake.pauses).toBe(0);
    expect(store.currentTime()).toBeCloseTo(5.5, 1);
  });

  it('music playing on from another surface plays past the section end', () => {
    fake.pos = 18;
    store.play();
    run(4);
    expect(videoPlaying()).toBe(true);
    expect(videoNow()).toBeCloseTo(22, 1);
  });

  it('play started in Video stops at the section end, then runs the end card silently', () => {
    scrubPreview(18);
    playPreview();
    run(2.1);
    expect(fake.playing).toBe(false);
    expect(store.currentTime()).toBeCloseTo(20, 1);
    // The end card: the video plays on with the music paused.
    expect(videoPlaying()).toBe(true);
    run(2);
    expect(videoNow()).toBeGreaterThan(21.5);
    run(3);
    expect(videoPlaying()).toBe(false);
    expect(videoNow()).toBe(24);
    // Play again: from the video's start (the lead-in).
    playPreview();
    expect(videoNow()).toBe(7);
  });

  it('the lead-in hands over to the music at the section start', () => {
    scrubPreview(7);
    expect(videoNow()).toBe(7);
    expect(store.currentTime()).toBe(10);
    playPreview();
    expect(fake.playing).toBe(false);
    run(2);
    expect(videoNow()).toBeCloseTo(9, 1);
    run(1.5);
    expect(fake.playing).toBe(true);
    expect(store.currentTime()).toBeCloseTo(10.5, 1);
  });

  it('pausing in a card holds its time until the player moves', () => {
    scrubPreview(7);
    playPreview();
    run(1);
    pausePreview();
    expect(videoPlaying()).toBe(false);
    expect(videoNow()).toBeCloseTo(8, 1);
    // A seek from elsewhere (the editor's ruler) drops the card's time.
    store.seekTo(12);
    expect(videoNow()).toBe(12);
  });

  it('leaving Video during the lead-in starts the music at the section start', () => {
    scrubPreview(7);
    playPreview();
    run(1);
    closeSurface();
    expect(fake.playing).toBe(true);
    expect(store.currentTime()).toBe(10);
  });

  it('leaving Video while it plays keeps the music playing past the section end', () => {
    scrubPreview(18);
    playPreview();
    run(1);
    switchMode('poster');
    run(3);
    expect(fake.playing).toBe(true);
    expect(store.currentTime()).toBeCloseTo(22, 1);
  });

  it('a loop that wraps to before the section stops play started in Video', () => {
    scrubPreview(15);
    playPreview();
    run(0.5);
    store.seekTo(2); // the loop's wrap
    run(0.1);
    expect(fake.playing).toBe(false);
  });
});
