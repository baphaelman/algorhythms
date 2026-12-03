// Bar ranges (prototype v9 `spanAct`), on the whole song or on one channel.
// - The Song (`part` null): a range [a, b) carries every moment that starts in it (chords on every
//   strip, volume, sounds, keys, sections), its drum bars, the notes of melodies that start in it
//   and the part of each rhythm that runs over it.
// - A channel: the same, only what that channel owns (its own chords, melodies, rhythm, volume,
//   sound, drum bars).
// Repeat, copy, paste, delete (later moments move back) and clear. Paste replaces what the target
// holds in its scope: rhythms running over it are cut, melodies lose their notes there.
import type {
  Moment,
  Piece,
  PulseMoment,
  Seconds,
  TuneCopyShift,
  TuneMoment,
} from '../../core/types';
import { LAND } from './chords';
import {
  apply,
  barSec,
  beatSec,
  clone,
  hasTempo,
  singlePart,
  type Draft,
  type Music,
} from './context';
import { isTune, layNotesD, setTuneTimeline, timelineOf, type TimedNote } from './melody';
import { joinGrids, shiftGrid } from './drums';
import { CHORD_ROW } from './model';

/** A melody's notes a clip carries, with the copies (Plays on) its melody had. */
export interface ClipTune {
  /** Notes with t0 from the clip's start. */
  notes: TimedNote[];
  part: string;
  copies: { part: string; shift: TuneCopyShift; line?: TuneMoment['line'] }[];
  glide?: TuneMoment['glide'];
}
/** What Copy keeps: moments with their offset from the range's start, melody notes, drum bars. */
export interface Clip {
  len: Seconds;
  /** The channel it was copied from (null: the whole song). */
  part: string | null;
  /** 'notes': a melody's notes only (pasted at the playhead; replaces only notes). */
  kind: 'range' | 'notes';
  moments: { m: Moment; off: Seconds; len: Seconds }[];
  tunes: ClipTune[];
  drums: Record<string, (string | null)[]>;
}
/** Times are stored to the millisecond (core/canonical.ts). */
const EPS = 1e-3;
const barIx = (p: Piece, t: Seconds) => Math.round(t / (barSec(p) || 1));
const untilOf = (m: Moment): number | null =>
  'until' in m && typeof m.until === 'number' ? m.until : null;
/** A rhythm region (Pulse, Arpeggio, Wander), not a drum part's derived pulse. */
const isRhythm = (m: Moment): m is Moment & { until: Seconds } =>
  (m.type === 'pulse' || m.type === 'walk') && m.drums === undefined && untilOf(m) !== null;
/** A moment in a scope: the song (everything) or one channel (what it alone owns). */
function inScope(p: Piece, m: Moment, part: string | null): boolean {
  if (m.drums !== undefined || (isTune(m) && m.copy)) return false; // derived: follow their source
  if (part === null) return true;
  if (m.songChord) return false;
  if (m.type === 'key' || (m.type === 'shift' && m.section)) return false;
  return singlePart(p, m.target) === part;
}
/** A melody on one channel: it travels as notes (one on no single channel moves whole). */
const isPartTune = (p: Piece, m: Moment): m is TuneMoment =>
  isTune(m) && singlePart(p, m.target) !== null;
/** Moments carried as they are (by their start): not melodies or rhythms (cut to the range). */
const plain = (p: Piece, m: Moment, part: string | null) =>
  inScope(p, m, part) && !isPartTune(p, m) && !isRhythm(m);
const startsIn = (m: Moment, a: Seconds, b: Seconds) => m.at >= a - EPS && m.at < b - EPS;
/**
 * A rhythm (a copy of `m`) starting later, at t: a grid pulse's bars and cells move with it (its
 * grid counts from its start).
 */
function startAt(p: Piece, r: Moment & { until: Seconds }, t: Seconds): void {
  const dt = t - r.at;
  r.at = t;
  if (r.type !== 'pulse' || !r.beat || dt < EPS) return;
  const bs = barSec(p);
  r.beat = shiftGrid(p, r.beat, dt, bs > 0 ? Math.ceil((r.until - t) / bs - 1e-6) : 1);
}
/** The drum kits in a scope. */
const drumParts = (p: Piece, part: string | null) =>
  Object.keys(p.drums ?? {}).filter((k) => part === null || k === part);

/** The copies (Plays on) of a melody, as a clip keeps them. */
function copiesOf(p: Piece, id: string): ClipTune['copies'] {
  return p.moments
    .filter((m): m is TuneMoment => isTune(m) && m.copy?.of === id)
    .map((c) => ({
      part: singlePart(p, c.target) ?? '',
      shift: c.copy!.shift,
      ...(c.line ? { line: c.line } : {}),
    }));
}
/** The notes of a channel's melodies that start in [a, b), cut at b, from a. */
function tunesIn(
  d: { p: Piece; score: Music['score'] },
  part: string | null,
  a: Seconds,
  b: Seconds,
) {
  const out: ClipTune[] = [];
  for (const m of d.p.moments) {
    if (!isPartTune(d.p, m) || !inScope(d.p, m, part)) continue;
    const tp = singlePart(d.p, m.target)!;
    const notes = timelineOf(d.score, m)
      .filter((n) => n.t0 >= a - EPS && n.t0 < b - EPS)
      .map((n) => ({ ...n, t0: n.t0 - a, len: Math.min(n.t0 + n.len, b) - n.t0 }));
    if (!notes.length) continue;
    out.push({
      notes,
      part: tp,
      copies: copiesOf(d.p, m.id),
      ...(m.glide ? { glide: clone(m.glide) } : {}),
    });
  }
  return out;
}

/** Copy [a, b) of the song, or of one channel (`part`). */
export function copyRange(mu: Music, a: Seconds, b: Seconds, part: string | null = null): Clip {
  const p = mu.piece;
  const moments: Clip['moments'] = [];
  for (const m of p.moments) {
    if (m.type === 'level' && m.fromOf !== undefined) continue; // a fade's jump: derived
    if (plain(p, m, part) && startsIn(m, a, b))
      moments.push({ m: clone(m), off: m.at - a, len: 0 });
    else if (isRhythm(m) && inScope(p, m, part) && m.at < b - EPS && m.until > a + EPS) {
      // the part of a rhythm that runs over the range (a grid pulse's grid from there)
      const s = Math.max(m.at, a);
      const c = clone(m);
      c.until = Math.min(m.until, b);
      startAt(p, c, s);
      c.until = m.until;
      moments.push({ m: c, off: s - a, len: Math.min(m.until, b) - s });
    }
  }
  return {
    len: b - a,
    part,
    kind: 'range',
    moments,
    tunes: tunesIn({ p, score: mu.score }, part, a, b),
    drums: hasTempo(p)
      ? Object.fromEntries(
          drumParts(p, part).map((k) => [k, p.drums![k]!.bars.slice(barIx(p, a), barIx(p, b))]),
        )
      : {},
  };
}

/**
 * Copy a melody's notes (note `i` only, or all): from the beat the first starts in, to the beat
 * after the last ends (exact times without a tempo). Pasted at the playhead on its channel.
 */
export function copyMelodyNotes(mu: Music, id: string, i?: number): Clip | null {
  const p = mu.piece;
  const m = p.moments.find((x) => x.id === id);
  if (!isTune(m)) return null;
  const src = m.copy ? p.moments.find((x) => x.id === m.copy!.of) : m;
  if (!isTune(src)) return null;
  const part = singlePart(p, m.target);
  if (part === null) return null;
  let notes = timelineOf(mu.score, m);
  if (i !== undefined) {
    const t = m.notes.slice(0, i).reduce((s, n) => s + n.len, m.at);
    notes = notes.filter((n) => Math.abs(n.t0 - t) < EPS);
  }
  if (!notes.length) return null;
  const beat = beatSec(p);
  const first = notes[0]!.t0;
  const lastEnd = Math.max(...notes.map((n) => n.t0 + n.len));
  const a = beat ? Math.floor(first / beat + 1e-6) * beat : first;
  const b = beat ? Math.max(a + beat, Math.ceil(lastEnd / beat - 1e-6) * beat) : lastEnd;
  return {
    len: b - a,
    part,
    kind: 'notes',
    moments: [],
    tunes: [
      {
        notes: notes.map((n) => ({ ...n, t0: n.t0 - a })),
        part,
        copies: m.copy ? [] : copiesOf(p, m.id),
        ...(src.glide ? { glide: clone(src.glide) } : {}),
      },
    ],
    drums: {},
  };
}

// ------------------------------------------------------------------ cutting a target
/** A rhythm's settings without its place (two that match join into one). */
const rhythmKey = (m: Moment): string => {
  const o = { ...(m as unknown as Record<string, unknown>) };
  delete o.id;
  delete o.at;
  delete o.until;
  delete o.seed;
  if (m.type === 'pulse' && m.beat) {
    // a grid pulse's step and pattern follow its grid; grids join (`joinGrids`)
    delete o.step;
    delete o.pattern;
    o.beat = true;
  }
  return JSON.stringify(o);
};
/** Rhythms in scope over [a, z) lose that part (one that ran past z goes on after it). */
function cutRhythms(d: Draft, part: string | null, a: Seconds, z: Seconds): void {
  const p = d.p;
  const add: Moment[] = [];
  p.moments = p.moments.filter((m) => {
    if (!isRhythm(m) || !inScope(p, m, part) || m.at >= z - EPS || m.until <= a + EPS) return true;
    if (m.until > z + EPS) {
      const tail = clone(m);
      tail.id = d.id();
      startAt(p, tail, z);
      delete tail.seed;
      add.push(tail);
    }
    if (m.at < a - EPS) {
      m.until = a;
      return true;
    }
    return false;
  });
  p.moments.push(...add);
}
/** Neighbouring pulses with the same settings on the same lines join into one. */
function joinPulses(d: Draft): void {
  const p = d.p;
  const ps = p.moments
    .filter((m): m is PulseMoment => m.type === 'pulse' && isRhythm(m))
    .sort((x, y) => x.at - y.at);
  const gone = new Set<string>();
  for (let i = 0; i < ps.length; i++) {
    const m = ps[i]!;
    if (gone.has(m.id)) continue;
    for (let j = i + 1; j < ps.length; j++) {
      const n = ps[j]!;
      if (gone.has(n.id) || Math.abs(n.at - m.until) > EPS || rhythmKey(n) !== rhythmKey(m))
        continue;
      if (m.beat) {
        const g = joinGrids(p, m, n);
        if (!g) continue;
        m.beat = g;
      }
      m.until = n.until;
      gone.add(n.id);
    }
  }
  if (gone.size) p.moments = p.moments.filter((m) => !gone.has(m.id));
}
/** Melodies in scope lose their notes that start in [a, z) (a note running into it is cut). */
function cutTunes(d: Draft, part: string | null, a: Seconds, z: Seconds): void {
  const p = d.p;
  for (const m of p.moments.filter(
    (x): x is TuneMoment => isPartTune(p, x) && inScope(p, x, part),
  )) {
    const tl = timelineOf(d.score, m);
    if (!tl.some((n) => n.t0 < z - EPS && n.t0 + n.len > a + EPS)) continue;
    const keep = tl
      .filter((n) => n.t0 < a - EPS || n.t0 >= z - EPS)
      .map((n) => (n.t0 < a && n.t0 + n.len > a ? { ...n, len: a - n.t0 } : n));
    if (keep.length) setTuneTimeline(m, keep);
    else p.moments = p.moments.filter((x) => x.id !== m.id && !(isTune(x) && x.copy?.of === m.id));
  }
}
/** What a target [a, z) holds in a scope goes: moments starting in it, notes, rhythm over it. */
function cutOut(d: Draft, part: string | null, a: Seconds, z: Seconds, notesOnly = false): void {
  cutTunes(d, part, a, z);
  if (notesOnly) return;
  cutRhythms(d, part, a, z);
  const p = d.p;
  p.moments = p.moments.filter((m) => !(plain(p, m, part) && startsIn(m, a, z)));
}

// ------------------------------------------------------------------ moving time
/** Rhythms running across t end there and go on in a second region from t. */
function splitRhythmsAt(d: Draft, t: Seconds): void {
  for (const m of [...d.p.moments]) {
    if (!isRhythm(m) || m.at >= t - EPS || m.until <= t + EPS) continue;
    const tail = clone(m);
    tail.id = d.id();
    startAt(d.p, tail, t);
    delete tail.seed;
    m.until = t;
    d.p.moments.push(tail);
  }
}
/**
 * Everything from t on moves by dt (drum bars are inserted or removed with a tempo). The song's
 * length stays: history's `followContent` grows it when a moment now starts at or past the end.
 */
function shiftAfter(d: Draft, t: Seconds, dt: Seconds): void {
  const p = d.p;
  for (const m of p.moments) {
    if (m.drums !== undefined) continue;
    if (isTune(m) && !m.copy && m.at < t - EPS) {
      // a melody running across t: its later notes move
      const tl = timelineOf(d.score, m);
      if (tl.some((n) => n.t0 >= t - EPS)) {
        setTuneTimeline(
          m,
          tl.map((n) => (n.t0 >= t - EPS ? { ...n, t0: Math.max(0, n.t0 + dt) } : n)),
        );
      }
      continue;
    }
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

// ------------------------------------------------------------------ pasting
/** The strip a chord-row moment shows on (as `buildModel`): 'song' or its channel's. */
function stripIdOf(p: Piece, m: Moment): string | null {
  if (!CHORD_ROW.has(m.type) || m.drums !== undefined || (m.type === 'shift' && m.section))
    return null;
  if (m.songChord) return 'song';
  const part = singlePart(p, m.target);
  return part !== null && p.voices.some((v) => (v.part ?? '') === part) ? part : 'song';
}
/**
 * Paste a clip's moments and notes at t, with new ids (Song chord groups and copies re-keyed).
 * `onto`: the channel a channel clip lands on (its own when null).
 */
function pasteAt(d: Draft, clip: Clip, t: Seconds, onto: string | null): void {
  const p = d.p;
  const groups = new Map<string, string>();
  const target = clip.part === null ? null : (onto ?? clip.part);
  const retarget = target !== null && target !== clip.part;
  // a chord pasted into an empty strip lands (LAND) unless it says how it arrives itself (H1)
  const empty = new Set<string>();
  for (const c of clip.moments) {
    const s = stripIdOf(p, retarget ? { ...c.m, target: { part: target } } : c.m);
    if (s !== null && !p.moments.some((x) => stripIdOf(p, x) === s)) empty.add(s);
  }
  for (const c of clip.moments) {
    const m = clone(c.m);
    m.id = d.id();
    m.at = t + c.off;
    if ('until' in m && typeof m.until === 'number') m.until = m.at + c.len;
    delete m.seed;
    if (m.songChord) {
      if (!groups.has(m.songChord)) groups.set(m.songChord, d.id());
      m.songChord = groups.get(m.songChord);
    }
    if (retarget) m.target = { part: target };
    const s = stripIdOf(p, m);
    if (m.type === 'chord' && s !== null && empty.has(s) && m.glide?.land === undefined)
      m.glide = { ...m.glide, ...LAND };
    p.moments.push(m);
  }
  for (const ct of clip.tunes) {
    const part = target ?? ct.part;
    if (!p.voices.some((v) => (v.part ?? '') === part)) continue;
    const r = layNotesD(
      d,
      part,
      ct.notes.map((n) => ({ ...n, t0: t + n.t0 })),
    );
    if (!r.made) continue; // added to a melody: its own Plays on apply
    const m = p.moments.find((x) => x.id === r.id) as TuneMoment;
    if (ct.glide) m.glide = clone(ct.glide);
    for (const c of ct.copies) {
      if (c.part === part || !p.voices.some((v) => (v.part ?? '') === c.part)) continue;
      const cm: TuneMoment = {
        id: d.id(),
        type: 'tune',
        at: m.at,
        target: { part: c.part },
        notes: [],
        copy: { of: m.id, shift: c.shift },
        ...(c.line ? { line: c.line } : {}),
      };
      p.moments.splice(p.moments.indexOf(m) + 1, 0, cm);
    }
  }
  if (!hasTempo(p)) return;
  const b0 = barIx(p, t);
  for (const [k, bars] of Object.entries(clip.drums)) {
    if (target !== null && k !== target) continue; // drum bars only on their own kit
    const dp = p.drums?.[k];
    if (!dp) continue;
    bars.forEach((x, i) => (dp.bars[b0 + i] = x));
    for (let i = 0; i < dp.bars.length; i++) dp.bars[i] ??= null;
  }
}
/** How many times a channel clip fills [a, b) (at least once). */
const tiles = (clip: Clip, a: Seconds, b: Seconds) =>
  clip.len < EPS ? 1 : Math.max(1, Math.floor((b - a) / clip.len + 1e-6));
/** A channel paste: what [a, a + n·len) holds on the channel goes, the clip fills it n times. */
function pasteOnChannel(d: Draft, clip: Clip, part: string, a: Seconds, n: number) {
  const z = a + n * clip.len;
  cutOut(d, part, a, z, clip.kind === 'notes');
  for (let k = 0; k < n; k++) pasteAt(d, clip, a + k * clip.len, part);
  joinPulses(d);
}

/** Repeat [a, b) of the song (later moments move on) or of a channel (over what follows it). */
export const repeatRange = (mu: Music, a: Seconds, b: Seconds, part: string | null = null): Piece =>
  apply(mu, (d) => {
    const clip = copyRange(mu, a, b, part);
    if (part !== null) {
      pasteOnChannel(d, clip, part, b, 1);
      return;
    }
    splitRhythmsAt(d, b);
    shiftAfter(d, b, b - a);
    pasteAt(d, clip, b, null);
    joinPulses(d);
  });
/**
 * Paste a clip over [a, b). A Song clip: what [a, b) carried goes and a longer clip moves later
 * moments on. A channel clip (on `onto`, else its own channel) fills [a, b) as many whole times
 * as fit (at least once), replacing what the channel held there; a notes clip replaces only notes.
 */
export const pasteRange = (
  mu: Music,
  a: Seconds,
  b: Seconds,
  clip: Clip,
  onto: string | null = null,
): Piece =>
  apply(mu, (d) => {
    if (clip.part !== null) {
      const part = clip.drums[clip.part] ? clip.part : (onto ?? clip.part);
      pasteOnChannel(d, clip, part, a, clip.kind === 'notes' ? 1 : tiles(clip, a, b));
      return;
    }
    cutOut(d, null, a, b);
    if (clip.len > b - a + EPS) {
      splitRhythmsAt(d, b);
      shiftAfter(d, b, clip.len - (b - a));
    }
    pasteAt(d, clip, a, null);
    joinPulses(d);
  });
/** The span a paste of `clip` over [a, b) fills (what to select after it). */
export function pastedSpan(clip: Clip, a: Seconds, b: Seconds): [Seconds, Seconds] {
  if (clip.part === null || clip.kind === 'notes') return [a, a + clip.len];
  return [a, a + tiles(clip, a, b) * clip.len];
}

/** Remove the moments [a, b) carries (melodies lose their notes there; whole rhythms starting in it go). */
function removeIn(d: Draft, a: Seconds, b: Seconds): void {
  cutTunes(d, null, a, b);
  const p = d.p;
  const gone = new Set(
    p.moments.filter((m) => inScope(p, m, null) && startsIn(m, a, b)).map((m) => m.id),
  );
  p.moments = p.moments.filter(
    (m) => !gone.has(m.id) && !(isTune(m) && m.copy && gone.has(m.copy.of)),
  );
}
/**
 * Delete [a, b) of the song: its moments go, rhythms over it shorten, later moments move back. An
 * explicit song end moves back by the span too, but never before the bar line after the last
 * moment's start (2 s after it without a tempo); an automatic end stays automatic.
 */
export const deleteRange = (mu: Music, a: Seconds, b: Seconds): Piece =>
  apply(mu, (d) => {
    const len = b - a;
    removeIn(d, a, b);
    for (const m of d.p.moments)
      if ('until' in m && typeof m.until === 'number' && m.at < a && m.until > a && m.until <= b)
        m.until = a; // ends inside: cut at a (ending later: shiftAfter moves its end back)
    shiftAfter(d, b, -len);
    const e = d.p.end.at;
    if (typeof e !== 'number' || e <= a + EPS) return;
    const starts = d.p.moments
      .filter((m) => m.drums === undefined && !(isTune(m) && m.copy))
      .map((m) => m.at);
    // the bar line after the last start (as a moment placed at the end grows the song)
    const last = starts.length ? Math.max(...starts) : -Infinity;
    const bar = barSec(d.p);
    const floor =
      last === -Infinity ? 0 : bar ? (Math.floor((last + EPS) / bar) + 1) * bar : last + 2;
    d.p.end = { ...d.p.end, at: Math.min(e, Math.max(e - Math.min(len, e - a), floor, 0.5)) };
  });
/**
 * Clear [a, b) of the song (its moments go and its drum bars fall silent; nothing moves) or of a
 * channel (what the channel holds there goes: notes, rhythm, chords, volume, sound, drum bars).
 */
export const clearRange = (mu: Music, a: Seconds, b: Seconds, part: string | null = null): Piece =>
  apply(mu, (d) => {
    if (part === null) removeIn(d, a, b);
    else cutOut(d, part, a, b);
    if (!hasTempo(d.p)) return;
    for (const k of drumParts(d.p, part)) {
      const dp = d.p.drums![k]!;
      for (let i = barIx(d.p, a); i < barIx(d.p, b); i++) if (i < dp.bars.length) dp.bars[i] = null;
    }
  });
