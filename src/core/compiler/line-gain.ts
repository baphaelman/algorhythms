/**
 * One line louder (M13, `Piece.lineGains`): a gain offset in dB on one line of a part, outside the
 * level timeline, so part-level moments don't overwrite it. A rule names its part and its line:
 * 'top' or 'bottom' (by pitch among the part's sounding lines, ties to the lower pool index), or
 * a note n (the part's n-th voice in pool order, from the start). The result is a per-voice trim
 * timeline (`CompiledVoice.trim`, read like the level timeline; the DSP multiplies it in): a
 * voice that becomes the top line ramps to its offset over TRIM_RAMP, the one it replaces back to
 * 0 dB; a line born as the top line starts there. Rules on one voice multiply. Lines are found on
 * a TRIM_STEP grid plus every birth and segment start, so a crossing is placed within TRIM_STEP.
 */

import { exp2 } from '../ease';
import { partOf } from '../parts';
import { pitchAt } from '../query';
import type { CompiledVoice, LevelChange, LineGain, Seconds, VoiceDef } from '../types';

/** Ramp when the top (or bottom) line passes to another voice. */
export const TRIM_RAMP = 0.05;
/** Grid on which the top and bottom lines are found. */
export const TRIM_STEP = 0.01;

/** log₂ 10 / 20: dB to a power of two. */
const DB_TO_LOG2 = 0.1660964047443681;
const gainOf = (db: number) => exp2(db * DB_TO_LOG2);

/** The valid rules (finite dB, a known line); NaN-free. */
function clean(rules: readonly LineGain[] | undefined): LineGain[] {
  if (!Array.isArray(rules)) return [];
  return rules.filter(
    (r) =>
      r &&
      typeof r.part === 'string' &&
      typeof r.db === 'number' &&
      Number.isFinite(r.db) &&
      r.db !== 0 &&
      (r.line === 'top' ||
        r.line === 'bottom' ||
        (typeof r.line === 'number' && Number.isInteger(r.line) && r.line >= 1)),
  );
}

/** Per voice (pool order): its trim timeline, or undefined when no rule touches it. */
export function lineTrims(
  defs: readonly VoiceDef[],
  voices: readonly CompiledVoice[],
  rules: readonly LineGain[] | undefined,
  end: Seconds,
): (LevelChange[] | undefined)[] {
  const out: (LevelChange[] | undefined)[] = voices.map(() => undefined);
  const list = clean(rules);
  if (list.length === 0) return out;
  // Static rules: a fixed factor per voice from t = 0.
  const fixed = voices.map(() => 1);
  const ranked: { members: number[]; top: boolean; g: number }[] = [];
  for (const r of list) {
    const members = defs.map((d, i) => (partOf(d) === r.part ? i : -1)).filter((i) => i >= 0);
    if (members.length === 0) continue;
    if (typeof r.line === 'number') {
      const v = members[r.line - 1];
      if (v !== undefined) fixed[v] *= gainOf(r.db);
    } else ranked.push({ members, top: r.line === 'top', g: gainOf(r.db) });
  }
  if (ranked.length === 0) {
    fixed.forEach((g, v) => {
      if (g !== 1) out[v] = [{ t: 0, gain: g, over: 0 }];
    });
    return out;
  }
  // Times to look: the grid, births and segment starts of the ranked parts' voices.
  const watch = new Set<number>();
  for (const r of ranked) for (const v of r.members) watch.add(v);
  const times: Seconds[] = [];
  for (let k = 0; k * TRIM_STEP < end; k++) times.push(k * TRIM_STEP);
  for (const v of watch) {
    for (const l of voices[v].lives) times.push(l.born);
    for (const s of voices[v].segments) times.push(s.t0);
  }
  times.sort((a, b) => a - b);
  const cur = fixed.slice();
  const lists: LevelChange[][] = voices.map(() => []);
  fixed.forEach((g, v) => {
    if (g !== 1) lists[v].push({ t: 0, gain: g, over: 0 });
  });
  const was = voices.map(() => false);
  let last = -Infinity;
  for (const t of times) {
    if (t === last || t >= end) continue;
    last = t;
    const want = fixed.slice();
    for (const r of ranked) {
      let pick = -1;
      let best = 0;
      for (const v of r.members) {
        const p = pitchAt(voices[v], t);
        if (p === null) continue;
        if (pick < 0 || (r.top ? p > best : p < best)) {
          pick = v;
          best = p;
        }
      }
      if (pick >= 0) want[pick] *= r.g;
    }
    for (const v of watch) {
      const sounding = pitchAt(voices[v], t) !== null;
      if (want[v] !== cur[v]) {
        // A line that only now sounds starts at its gain; one already sounding ramps.
        lists[v].push({ t, gain: want[v], over: was[v] ? TRIM_RAMP : 0 });
        cur[v] = want[v];
      }
      was[v] = sounding;
    }
  }
  lists.forEach((l, v) => {
    if (l.length > 0) out[v] = l;
  });
  return out;
}
