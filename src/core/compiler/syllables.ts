/**
 * Per-hit syllables in the timbre timeline (M13, core/syllables.ts). A pulse hit carrying a
 * syllable switches its voice's timbre there, crossfading over SYLLABLE_FADE; the voice keeps it
 * through rests until the pulse lets it go (its next record that is not a syllable hit: the pulse's
 * end, or another pulse taking it), where it goes back to the timbre the timbre moments set. Timbre
 * moments inside a syllable run are heard from the next hit (a vowel sings on the timbre in
 * effect) and after it.
 */

import { syllableTarget } from '../syllables';
import type { PulseRecord, Seconds, Timbre, TimbreChange } from '../types';
import { timbreNamed } from '../timbres';

/** Crossfade into a hit's syllable (the strike's attack covers it). */
export const SYLLABLE_FADE = 0.01;

/** `base` (a timbre timeline) with the syllable hits of `pulse` laid over it. */
export function syllableTimeline(
  base: readonly TimbreChange[],
  pulse: readonly PulseRecord[],
  timbres: Record<string, Timbre> | undefined,
): TimbreChange[] {
  if (!pulse.some((r) => r.syllable !== undefined)) return base as TimbreChange[];
  const baseAt = (t: Seconds): string => {
    let p = base[0]?.preset ?? 'sine';
    for (const c of base) if (c.t <= t) p = c.preset;
    return p;
  };
  const isTimbre = (n: string) => timbreNamed(n, timbres) !== undefined && !n.includes('~');
  const formants = (n: string) => (timbreNamed(n, timbres)?.formants?.length ?? 0) > 0;
  const over: TimbreChange[] = [];
  const runs: [Seconds, Seconds][] = [];
  let from = NaN;
  for (const r of pulse) {
    if (r.hit && r.syllable !== undefined) {
      const b = baseAt(r.t);
      const s = syllableTarget(r.syllable, b, isTimbre, formants);
      over.push({ t: r.t, preset: s.kind === 'none' ? b : s.name, fade: SYLLABLE_FADE });
      if (Number.isNaN(from)) from = r.t;
    } else if (!Number.isNaN(from)) {
      over.push({ t: r.t, preset: baseAt(r.t), fade: SYLLABLE_FADE });
      runs.push([from, r.t]);
      from = NaN;
    }
  }
  if (!Number.isNaN(from)) runs.push([from, Infinity]);
  const inRun = (t: Seconds) => runs.some(([a, b]) => t >= a && t < b);
  const all = [...base.slice(1).filter((c) => !inRun(c.t)), ...over].sort((a, b) => a.t - b.t);
  const out: TimbreChange[] = [base[0]];
  for (const c of all) {
    let last = out[out.length - 1];
    if (out.length > 1 && c.t === last.t) {
      out.pop();
      last = out[out.length - 1];
    }
    if (c.preset !== last.preset) out.push(c);
  }
  return out;
}
