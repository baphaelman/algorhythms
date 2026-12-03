// Bar ranges (prototype v9 `spanAct`): a range [a, b) carries every moment that starts in it
// (chords on every strip, melodies with their copies, rhythm, volume, sounds, keys, sections) and
// its drum bars. Repeat, copy, paste, delete (later moments move back) and clear.
import type { Moment, Piece, Seconds } from '../../core/types';
import { LAND } from './chords';
import { apply, barSec, clone, hasTempo, singlePart, type Draft, type Music } from './context';
import { isTune } from './melody';
import { CHORD_ROW } from './model';

/** What Copy keeps: moments with their offset from the range's start, and drum bars per part. */
export interface Clip {
  len: Seconds;
  moments: { m: Moment; off: Seconds; len: Seconds }[];
  drums: Record<string, (string | null)[]>;
}
/** Times are stored to the millisecond (core/canonical.ts). */
const EPS = 1e-3;
/** Moments a range carries: those starting in it, not derived (drum pulses, copies follow). */
const inRange = (m: Moment, a: Seconds, b: Seconds) =>
  m.at >= a - EPS && m.at < b - EPS && m.drums === undefined && !(isTune(m) && m.copy);
const barIx = (p: Piece, t: Seconds) => Math.round(t / (barSec(p) || 1));

/** Copy [a, b): the moments starting in it (and the copies of its tunes) and its drum bars. */
export function copyRange(mu: Music, a: Seconds, b: Seconds): Clip {
  const p = mu.piece;
  const taken = p.moments.filter((m) => inRange(m, a, b));
  const ids = new Set(taken.map((m) => m.id));
  const copies = p.moments.filter((m) => isTune(m) && m.copy && ids.has(m.copy.of));
  const until = (m: Moment) => ('until' in m && typeof m.until === 'number' ? m.until : null);
  return {
    len: b - a,
    moments: [...taken, ...copies].map((m) => ({
      m: clone(m),
      off: m.at - a,
      len: until(m) !== null ? Math.min(until(m)!, b) - m.at : 0,
    })),
    drums: hasTempo(p)
      ? Object.fromEntries(
          Object.entries(p.drums ?? {}).map(([k, dp]) => [
            k,
            dp.bars.slice(barIx(p, a), barIx(p, b)),
          ]),
        )
      : {},
  };
}

/**
 * Everything from t on moves by dt (drum bars are inserted or removed with a tempo). The song's
 * length stays: history's `followContent` grows it when a moment now starts at or past the end.
 */
function shiftAfter(d: Draft, t: Seconds, dt: Seconds): void {
  const p = d.p;
  for (const m of p.moments) {
    if (m.drums !== undefined) continue;
    const u = 'until' in m && typeof m.until === 'number' ? m : null;
    if (u && u.until > t + EPS) u.until = Math.max(0, u.until + dt);
    if (m.at >= t - EPS) m.at = Math.max(0, m.at + dt);
  }
  if (!hasTempo(p)) return;
  const ba = barIx(p, t);
  const n = Math.round(dt / barSec(p));
  for (const dp of Object.values(p.drums ?? {})) {
    if (n > 0) dp.bars.splice(ba, 0, ...Array<null>(n).fill(null));
    else if (n < 0) dp.bars.splice(ba + n, -n);
  }
}
/** The strip a chord-row moment shows on (as `buildModel`): 'song' or its channel's. */
function stripIdOf(p: Piece, m: Moment): string | null {
  if (!CHORD_ROW.has(m.type) || m.drums !== undefined || (m.type === 'shift' && m.section))
    return null;
  if (m.songChord) return 'song';
  const part = singlePart(p, m.target);
  return part !== null && p.voices.some((v) => (v.part ?? '') === part) ? part : 'song';
}
/**
 * Paste a clip's moments at t, with new ids (Song chord groups and copies re-keyed too). A chord
 * pasted into an empty strip lands (LAND) unless it says how it arrives itself.
 */
function pasteAt(d: Draft, clip: Clip, t: Seconds): void {
  const p = d.p;
  const empty = new Set<string>();
  for (const c of clip.moments) {
    const s = stripIdOf(p, c.m);
    if (s !== null && !p.moments.some((x) => stripIdOf(p, x) === s)) empty.add(s);
  }
  const idmap = new Map<string, string>();
  const groups = new Map<string, string>();
  const made: Moment[] = [];
  for (const c of clip.moments) {
    const m = clone(c.m);
    const nid = d.id();
    idmap.set(m.id, nid);
    m.id = nid;
    m.at = t + c.off;
    if ('until' in m && typeof m.until === 'number') m.until = m.at + c.len;
    delete m.seed;
    const s = stripIdOf(p, m);
    if (m.type === 'chord' && s !== null && empty.has(s) && m.glide?.land === undefined)
      m.glide = { ...m.glide, ...LAND };
    if (m.songChord) {
      if (!groups.has(m.songChord)) groups.set(m.songChord, d.id());
      m.songChord = groups.get(m.songChord);
    }
    p.moments.push(m);
    made.push(m);
  }
  for (const m of made) if (isTune(m) && m.copy) m.copy.of = idmap.get(m.copy.of) ?? m.copy.of;
  if (!hasTempo(p)) return;
  const b0 = barIx(p, t);
  for (const [k, bars] of Object.entries(clip.drums)) {
    const dp = p.drums?.[k];
    if (dp) bars.forEach((x, i) => (dp.bars[b0 + i] = x));
  }
}
/** Remove the moments [a, b) carries (and the copies of its tunes). */
function removeIn(d: Draft, a: Seconds, b: Seconds): void {
  const p = d.p;
  const gone = new Set(p.moments.filter((m) => inRange(m, a, b)).map((m) => m.id));
  p.moments = p.moments.filter(
    (m) => !gone.has(m.id) && !(isTune(m) && m.copy && gone.has(m.copy.of)),
  );
}

/** Repeat [a, b): a copy right after it; everything later moves on by its length. */
export const repeatRange = (mu: Music, a: Seconds, b: Seconds): Piece =>
  apply(mu, (d) => {
    const clip = copyRange(mu, a, b);
    shiftAfter(d, b, b - a);
    pasteAt(d, clip, b);
  });
/** Paste a clip over [a, b): what [a, b) carried goes; a longer clip moves later moments on. */
export const pasteRange = (mu: Music, a: Seconds, b: Seconds, clip: Clip): Piece =>
  apply(mu, (d) => {
    removeIn(d, a, b);
    if (clip.len > b - a + EPS) shiftAfter(d, b, clip.len - (b - a));
    pasteAt(d, clip, a);
  });
/** Delete [a, b): its moments go, rhythms over it shorten, later moments move back. */
export const deleteRange = (mu: Music, a: Seconds, b: Seconds): Piece =>
  apply(mu, (d) => {
    const len = b - a;
    removeIn(d, a, b);
    for (const m of d.p.moments)
      if ('until' in m && typeof m.until === 'number' && m.at < a && m.until > a && m.until <= b)
        m.until = a; // ends inside: cut at a (ending later: shiftAfter moves its end back)
    shiftAfter(d, b, -len);
  });
/** Clear [a, b): its moments go and its drum bars fall silent; nothing moves. */
export const clearRange = (mu: Music, a: Seconds, b: Seconds): Piece =>
  apply(mu, (d) => {
    removeIn(d, a, b);
    if (!hasTempo(d.p)) return;
    for (const dp of Object.values(d.p.drums ?? {}))
      for (let i = barIx(d.p, a); i < barIx(d.p, b); i++) if (i < dp.bars.length) dp.bars[i] = null;
  });
