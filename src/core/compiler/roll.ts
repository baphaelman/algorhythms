/**
 * Roll (M13, `Glide.roll`): a struck line re-strikes every `roll` seconds while it glides, so a
 * marimba or bell sounds through a glide instead of only its quiet sustain. Applied to the
 * finished lines (`finish`): each moving segment of a moment with a roll gets strikes at
 * t0 + k·roll (k ≥ 1) while they fall at least roll/2 before the segment's end (its arrival
 * strikes there). A strike is a pulse hit at accent 1, floor 1, decay 0 (as a tune's re-struck
 * note), so it changes no level. Strikes land only where no pulse drives the line (the record in
 * force is neutral: accent 1, floor 1) and while its timbre is struck (`isStruck`).
 */

import type { PulseRecord, Seconds, Segment } from '../types';

/** Strikes closer than this to an existing record are dropped. */
const ROLL_GUARD = 1e-3;

const moving = (s: Segment): boolean => s.p0 !== s.p1 || s.curve !== undefined || !!s.m0;

/**
 * The pulse records with the roll strikes merged in, or `pulse` itself when none land.
 * `rollOf` gives a segment's roll interval (0: none); `struckAt` whether the timbre is struck.
 */
export function withRolls(
  pulse: readonly PulseRecord[],
  segments: readonly Segment[],
  rollOf: (momentId: string | undefined) => number,
  struckAt: (t: Seconds) => boolean,
): readonly PulseRecord[] {
  const times: Seconds[] = [];
  for (const s of segments) {
    if (!moving(s)) continue;
    const r = rollOf(s.momentId);
    if (!(r > 0)) continue;
    for (let k = 1; ; k++) {
      const t = s.t0 + k * r;
      if (t > s.t1 - r / 2) break;
      times.push(t);
    }
  }
  if (times.length === 0) return pulse;
  times.sort((a, b) => a - b);
  const out: PulseRecord[] = [];
  let j = 0;
  let added = 0;
  for (const t of times) {
    while (j < pulse.length && pulse[j].t <= t + ROLL_GUARD) out.push(pulse[j++]);
    const last = out[out.length - 1];
    if (last && Math.abs(last.t - t) <= ROLL_GUARD) continue;
    if (last && !(last.accent === 1 && last.floor === 1)) continue;
    if (!struckAt(t)) continue;
    out.push({ t, accent: 1, decay: 0, floor: 1, strike: true, hit: true });
    added++;
  }
  if (added === 0) return pulse;
  while (j < pulse.length) out.push(pulse[j++]);
  return out;
}
