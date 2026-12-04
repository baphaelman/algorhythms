/** audibleAt: the "lines" readouts count lines you can hear, held 150 ms so they don't flicker. */

import { describe, expect, it } from 'vitest';
import { compile } from '../../../src/core/compiler/compile';
import { pulseGainAt } from '../../../src/core/pulse';
import { AUDIBLE_HOLD, activeAt, audibleAt } from '../../../src/core/query';
import type { CompiledScore, CompiledVoice, LevelChange, Life } from '../../../src/core/types';
import { pulseGatePiece } from './pulse-fixtures';

function voice(index: number, level: LevelChange[], lives: Life[]): CompiledVoice {
  return {
    id: `v${index}`,
    index,
    lives,
    segments: [{ t0: 0, t1: 40, p0: 60, p1: 60, ease: 'linear', momentId: `m${index}` }],
    timbre: [{ t: 0, preset: 'sine', fade: 0 }],
    level,
    gain: 0.2,
    pan: 0,
    mute: false,
    solo: false,
    sends: {},
  };
}

function score(voices: CompiledVoice[]): CompiledScore {
  return {
    duration: 40,
    voices,
    walkSteps: [],
    momentSpans: [],
    diagnostics: [],
    keys: [{ t: 0, key: { tonic: 'C', scale: 'major' } }],
    referenceHz: 440,
    seed: 1,
  };
}

const lv = (t: number, gain: number, over = 0): LevelChange => ({ t, gain, over });

describe('audibleAt', () => {
  // Four voices alive all piece long: one always on, one silent until it fades in at 4 s,
  // one fading out at 8 s, one born at 10 s and dead at 14 s.
  const s = score([
    voice(0, [], [{ born: 0, fadeIn: 0 }]),
    voice(1, [lv(0, 0), lv(4, 1, 1)], [{ born: 0, fadeIn: 0 }]),
    voice(2, [lv(8, 0, 1)], [{ born: 0, fadeIn: 0 }]),
    voice(3, [], [{ born: 10, fadeIn: 0.5, died: 14, fadeOut: 0.5 }]),
  ]);

  it('rises and falls with entries and exits, where activeAt stays flat', () => {
    expect(audibleAt(s, 2)).toBe(2);
    expect(audibleAt(s, 6)).toBe(3);
    expect(audibleAt(s, 9.5)).toBe(2);
    expect(audibleAt(s, 12)).toBe(3);
    expect(audibleAt(s, 16)).toBe(2);
    expect(activeAt(s, 2).length).toBe(3);
    expect(activeAt(s, 9.5).length).toBe(3);
  });

  it('holds a line about 150 ms after it goes quiet', () => {
    // Voice 2's level reaches 0.05 at 8.95 s.
    expect(audibleAt(s, 8.95 + AUDIBLE_HOLD - 0.01)).toBe(3);
    expect(audibleAt(s, 8.95 + AUDIBLE_HOLD + 0.03)).toBe(2);
  });

  it('a pulsing chord does not flicker', () => {
    const c = compile(pulseGatePiece('sine', { floor: 0, step: 0.5 }));
    const n = activeAt(c, 1.2).length;
    expect(n).toBeGreaterThan(0);
    let silent = 0;
    for (let t = 1.2; t < 4.8; t += 0.01) {
      if (pulseGainAt(c.voices[activeAt(c, t)[0]], t) < 0.01) silent++;
      expect(audibleAt(c, t)).toBe(n);
    }
    expect(silent).toBeGreaterThan(0); // the envelope does reach silence between hits
  });
});
