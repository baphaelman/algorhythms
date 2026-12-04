/**
 * Audible level of a compiled voice (PLAN.md §10 "Silent lines vanish"): life fades × level
 * timeline. Pure and allocation-free; render/level.ts draws from these, core/query.ts counts with
 * them.
 */

import type { CompiledVoice, Life, Seconds } from './types';

/** Life fades this short (the DSP's declick minimum) are steps. */
export const MIN_LIFE_FADE = 0.005;

/** 6x⁵ − 15x⁴ + 10x³ on [0, 1]: zero slope and curvature at both ends. */
export function smootherstep(x: number): number {
  return x * x * x * (x * (x * 6 - 15) + 10);
}

/** Life gain at t: 0 outside [born, died), smootherstep fades in and out (as the DSP). */
export function lifeLevel(life: Life, t: Seconds): number {
  const end = life.died ?? Infinity;
  if (t < life.born || t >= end) return 0;
  let w = 1;
  if (life.fadeIn > MIN_LIFE_FADE) {
    const u = (t - life.born) / life.fadeIn;
    if (u < 1) w = smootherstep(u);
  }
  const fo = life.fadeOut ?? 0;
  if (fo > MIN_LIFE_FADE) {
    const u = (end - t) / fo;
    if (u < 1) w *= smootherstep(u);
  }
  return w;
}

/** The level timeline at t: 1 before the first change; linear ramps from the level in effect. */
export function levelAt(voice: CompiledVoice, t: Seconds): number {
  const L = voice.level;
  let start = 1;
  let k = -1;
  for (let i = 0; i < L.length; i++) {
    if (L[i].t > t) break;
    if (k >= 0) start = ramp(start, k, voice, L[i].t);
    k = i;
  }
  return k < 0 ? 1 : ramp(start, k, voice, t);
}

function ramp(start: number, k: number, voice: CompiledVoice, t: Seconds): number {
  const c = voice.level[k];
  return c.over > 0 && t < c.t + c.over ? start + ((c.gain - start) * (t - c.t)) / c.over : c.gain;
}
