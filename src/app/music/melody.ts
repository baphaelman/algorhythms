// Melodies (prototype v9 `music.ts`): tune notes on the time axis, Draw strokes, note edits, and
// Plays on copies (same / octave / harmony, with per-note `over`). Copies are regenerated from
// their source in derive.ts.
import type {
  CompiledScore,
  Key,
  Moment,
  Piece,
  Pitch,
  Seconds,
  TuneCopy,
  TuneCopyShift,
  TuneMoment,
  TuneNote,
  VoiceDef,
} from '../../core/types';
import {
  apply,
  applyMade,
  barSec,
  beatSec,
  clone,
  harmonyAtT,
  hasTempo,
  keyAtT,
  meter,
  momentById,
  partVoices,
  singlePart,
  type Draft,
  type Made,
  type Music,
} from './context';
import { copyFades, EDITOR_FADES } from './fades';
import { inScale, mod, tonicPc } from './theory';
import { newTuneGlide } from './role';

/** A tune note on the time axis, with its sounding pitch (NaN for rests). */
export interface TNote {
  i: number;
  t0: Seconds;
  t1: Seconds;
  p: Pitch;
  rest: boolean;
}
/** A tune's notes on the time axis (writtenIn transposes to the key at `at`). */
export function tuneNotes(score: CompiledScore, m: TuneMoment): TNote[] {
  let tr = 0;
  if (m.writtenIn) {
    const d = mod(
      tonicPc(keyAtT(score, m.at)) - tonicPc({ tonic: m.writtenIn, scale: 'major' }),
      12,
    );
    tr = d > 5 ? d - 12 : d;
  }
  let t = m.at;
  return m.notes.map((n, i) => {
    const o = { i, t0: t, t1: t + n.len, p: n.rest ? NaN : n.pitch + tr, rest: !!n.rest };
    t += n.len;
    return o;
  });
}
export const tuneEnd = (m: TuneMoment): Seconds => m.at + m.notes.reduce((s, n) => s + n.len, 0);
export const isTune = (m: Moment | undefined): m is TuneMoment => m?.type === 'tune';

export const SHIFTS: [TuneCopyShift, string][] = [
  ['same', 'Same'],
  ['up', 'Octave up'],
  ['down', 'Octave down'],
  ['above', 'Harmony above'],
  ['below', 'Harmony below'],
];
/**
 * The note a copy plays for a source pitch at t. Harmony: the nearest chord tone 2–9 semitones
 * away (without a chord there: the nearest scale tone 3–9 away).
 */
export function shiftPitch(
  score: CompiledScore | null,
  key: Key,
  p: Pitch,
  shift: TuneCopyShift,
  t: Seconds,
): Pitch {
  if (shift === 'up') return p + 12;
  if (shift === 'down') return p - 12;
  if (shift === 'above' || shift === 'below') {
    const h = score ? harmonyAtT(score, t) : null;
    const k = score ? keyAtT(score, t) : key;
    const dir = shift === 'above' ? 1 : -1;
    const pcs = h?.pcs?.length ? h.pcs : null;
    for (let d = 2; d <= 9; d++) {
      const q = p + dir * d;
      if (pcs ? pcs.includes(mod(q, 12)) : inScale(q, k) && d >= 3) return q;
    }
    return p + dir * 3;
  }
  return p;
}

// ------------------------------------------------------------------ voices
export function uniqueVoiceId(p: Piece): string {
  const ids = new Set(p.voices.map((v) => v.id));
  let i = p.voices.length + 1;
  while (ids.has('v' + i)) i++;
  return 'v' + i;
}
/** A part's voices, adding lines (copies of its first, after its last) up to n. */
export function ensureVoices(p: Piece, part: string, n: number): void {
  const vs = partVoices(p, part);
  if (!vs.length) return;
  while (vs.length < n && p.voices.length < 32) {
    const v: VoiceDef = clone(vs[0]);
    v.id = uniqueVoiceId(p);
    delete v.name;
    p.voices.splice(p.voices.indexOf(vs[vs.length - 1]) + 1, 0, v);
    vs.push(v);
  }
}

// ------------------------------------------------------------------ the notes as a timeline
export interface TimedNote {
  t0: Seconds;
  len: Seconds;
  pitch?: Pitch;
}
/** Rebuild a tune from absolute notes; a short rest at the end stops the line after the last. */
export function setTuneTimeline(m: TuneMoment, list: TimedNote[]): void {
  list.sort((a, b) => a.t0 - b.t0);
  const notes: TuneNote[] = [];
  let t = list[0].t0;
  m.at = t;
  for (const n of list) {
    if (n.t0 > t + 1e-3) notes.push({ rest: true, len: n.t0 - t });
    const len = Math.max(0.05, n.len - Math.max(0, t - n.t0));
    notes.push(n.pitch === undefined ? { rest: true, len } : { pitch: n.pitch, len });
    t = Math.max(t, n.t0) + len;
  }
  notes.push({ rest: true, len: 0.25 }); // the trailing rest: the line stops instead of holding
  m.notes = notes;
  delete m.writtenIn;
  delete m.fit;
}
/** A tune's sounding notes as absolute times and pitches. */
export function timelineOf(score: CompiledScore, m: TuneMoment): TimedNote[] {
  return tuneNotes(score, m)
    .filter((n) => !n.rest)
    .map((n) => ({ t0: n.t0, len: n.t1 - n.t0, pitch: n.p }));
}

// ------------------------------------------------------------------ Draw
/** A drawing this close after a melody's last note (on the same channel) extends that melody. */
export const joinGap = (p: Piece): Seconds => (hasTempo(p) ? 2 * barSec(p) : 4);
/** The end of a tune's last sounding note (its trailing rest left out). */
export function lastNoteEnd(m: TuneMoment): Seconds {
  let t = m.at;
  let end = m.at;
  for (const n of m.notes) {
    t += n.len;
    if (!n.rest) end = t;
  }
  return end;
}
/** A channel's own melodies (not copies). */
export const ownTunes = (p: Piece, part: string): TuneMoment[] =>
  p.moments.filter(
    (m): m is TuneMoment => m.type === 'tune' && !m.copy && singlePart(p, m.target) === part,
  );
/**
 * Lays notes on a channel's melody: spliced into a melody they overlap (its notes under them go),
 * else added to a melody that ends at most `joinGap` before them (a rest between), else a new
 * melody. Returns the melody's id and whether it is new.
 */
export function layNotesD(
  d: Draft,
  part: string,
  notes: TimedNote[],
): { id: string; made: boolean } {
  const p = d.p;
  const a = notes[0].t0;
  const last = notes[notes.length - 1];
  const z = last.t0 + last.len;
  const own = ownTunes(p, part);
  const E = 1e-3; // times are stored to the millisecond
  let hit = own.find((m) => m.at < z - E && tuneEnd(m) > a + E);
  if (!hit) {
    const gap = joinGap(p);
    hit = own
      .filter((m) => lastNoteEnd(m) <= a + E && a - lastNoteEnd(m) <= gap + E)
      .sort((x, y) => lastNoteEnd(y) - lastNoteEnd(x))[0];
  }
  if (hit) {
    // notes before the new ones stay (cut where they start), notes under them go, later ones stay
    const keep = timelineOf(d.score, hit)
      .filter((n) => n.t0 < a - E || n.t0 >= z - E)
      .map((n) => (n.t0 < a && n.t0 + n.len > a ? { ...n, len: a - n.t0 } : n));
    setTuneTimeline(hit, [...keep, ...notes]);
    return { id: hit.id, made: false };
  }
  ensureVoices(p, part, 1);
  const m: TuneMoment = {
    id: d.id(),
    type: 'tune',
    at: a,
    target: { part },
    notes: [],
    ...EDITOR_FADES,
  };
  const g = newTuneGlide(p, part);
  if (g) m.glide = g;
  setTuneTimeline(m, notes);
  p.moments.push(m);
  return { id: m.id, made: true };
}
function layStrokeD(d: Draft, part: string, notes: TimedNote[]): string {
  return layNotesD(d, part, notes).id;
}
/** Draw: lay a stroke's notes on a channel's melody (a new tune, or spliced into one it overlaps). */
export const layStroke = (mu: Music, part: string, notes: TimedNote[]): Made =>
  applyMade(mu, (d) => (notes.length ? layStrokeD(d, part, clone(notes)) : ''));
/** Draw's time grid: `len` beats with a tempo, else `len` half-seconds. */
export const drawStep = (p: Piece, len: number): Seconds =>
  hasTempo(p) ? len * beatSec(p) : len * 0.5;
/** The pitch a stroke snaps to at t: the key plus the chord's notes there (`free`: semitones). */
export function snapDrawPitch(score: CompiledScore, p: Pitch, t: Seconds, free: boolean): Pitch {
  if (free) return Math.round(p);
  const k = keyAtT(score, t);
  const pcs = harmonyAtT(score, t)?.pcs ?? [];
  let best = Math.round(p);
  let bd = Infinity;
  for (let q = Math.floor(p) - 3; q <= Math.ceil(p) + 3; q++) {
    if (!inScale(q, k) && !pcs.includes(mod(q, 12))) continue;
    const dd = Math.abs(q - p);
    if (dd < bd) {
      bd = dd;
      best = q;
    }
  }
  return best;
}
/** k scale steps from p in the key at t. */
export function stepInKey(score: CompiledScore, p: Pitch, k: number, t: Seconds): Pitch {
  let q = p;
  let n = Math.abs(k);
  const key = keyAtT(score, t);
  while (n > 0) {
    q += Math.sign(k);
    if (inScale(q, key)) n--;
  }
  return q;
}

// ------------------------------------------------------------------ note edits
const tuneIn = (d: Draft, id: string): TuneMoment | null => {
  const m = momentById(d.p, id);
  return isTune(m) ? m : null;
};
/** Edit note i of a tune; on a copy the edit stays on that line (`copy.over`). */
export function editTuneNoteD(
  d: Draft,
  m: TuneMoment,
  i: number,
  f: (p: Pitch, t: Seconds) => Pitch,
): void {
  const n = tuneNotes(d.score, m)[i];
  const src = m.notes[i];
  if (!n || n.rest || src.rest) return;
  const tr = n.p - src.pitch; // writtenIn: sounding − written
  if (m.copy) {
    m.copy.over = { ...m.copy.over, [i + copyLead(d.p, m)]: f(n.p, n.t0) - tr };
    return;
  }
  m.notes[i] = { ...src, pitch: f(n.p, n.t0) - tr };
  delete m.fit;
}
/** Note i of a tune by k scale steps (or `octaves` octaves). */
export const stepNote = (mu: Music, id: string, i: number, k: number, octaves = 0): Piece =>
  apply(mu, (d) => {
    const m = tuneIn(d, id);
    if (m)
      editTuneNoteD(d, m, i, (p, t) => (octaves ? p + 12 * octaves : stepInKey(d.score, p, k, t)));
  });
/** Note i of a tune to an exact pitch. */
export const setNotePitch = (mu: Music, id: string, i: number, pitch: Pitch): Piece =>
  apply(mu, (d) => {
    const m = tuneIn(d, id);
    if (m) editTuneNoteD(d, m, i, () => pitch);
  });
/** A copy's note i back to what the copy plays (drops its `over`). */
export const resetCopyNote = (mu: Music, id: string, i: number): Piece =>
  apply(mu, (d) => {
    const m = tuneIn(d, id);
    if (m?.copy?.over) {
      delete m.copy.over[i + copyLead(d.p, m)];
      if (!Object.keys(m.copy.over).length) delete m.copy.over;
    }
  });
/** Note i's length in beats (with a tempo) or half-seconds; later notes move to follow. */
export const setNoteLength = (mu: Music, id: string, i: number, len: number): Piece =>
  apply(mu, (d) => {
    const m = tuneIn(d, id);
    if (!m) return;
    const unit = hasTempo(d.p) ? beatSec(d.p) : 0.5;
    const tl = timelineOf(d.score, m);
    const n = tuneNotes(d.score, m)
      .filter((x) => !x.rest)
      .findIndex((x) => x.i === i);
    if (n < 0) return;
    tl[n].len = len * unit;
    for (let j = n + 1; j < tl.length; j++)
      tl[j].t0 = Math.max(tl[j].t0, tl[j - 1].t0 + tl[j - 1].len);
    setTuneTimeline(m, tl);
  });
/** Remove note i of a tune (the last note removes the tune and its copies). */
export const removeNote = (mu: Music, id: string, i: number): Piece =>
  apply(mu, (d) => {
    const m = tuneIn(d, id);
    if (!m) return;
    const tl = timelineOf(d.score, m);
    const n = tuneNotes(d.score, m)
      .filter((x) => !x.rest)
      .findIndex((x) => x.i === i);
    if (n < 0) return;
    tl.splice(n, 1);
    if (tl.length) setTuneTimeline(m, tl);
    else d.p.moments = d.p.moments.filter((x) => x.id !== id);
  });
/** Move a tune by `beats` (half-seconds without a tempo). */
/** (K1) What a melody move steps, in `moveTune`'s beats: one, or a bar (`bar`). */
export const tuneStep = (mu: Music, bar: boolean): number => (bar ? meter(mu.piece) : 1);
export const moveTune = (mu: Music, id: string, beats: number): Piece =>
  apply(mu, (d) => {
    const m = tuneIn(d, id);
    if (!m) return;
    const at = Math.max(0, m.at + beats * (hasTempo(d.p) ? beatSec(d.p) : 0.5));
    moveCopyRanges(d.p, id, at - m.at);
    m.at = at;
  });
/** Every note of a tune by k scale steps. */
export const transposeTune = (mu: Music, id: string, k: number): Piece =>
  apply(mu, (d) => {
    const m = tuneIn(d, id);
    if (!m) return;
    const t = m.at;
    m.notes = m.notes.map((n) => (n.rest ? n : { ...n, pitch: stepInKey(d.score, n.pitch, k, t) }));
    delete m.fit;
  });
/** How a tune glides in to each note (seconds). */
export const setTuneGlide = (mu: Music, id: string, length: Seconds): Piece =>
  apply(mu, (d) => {
    const m = tuneIn(d, id);
    if (m) m.glide = { stagger: 0, jitter: 0, ...m.glide, length };
  });
/** On the beat (`land`: each note arrives on its start) or after it (the glide starts there). */
export const setTuneLand = (mu: Music, id: string, land: boolean): Piece =>
  apply(mu, (d) => {
    const m = tuneIn(d, id);
    if (m) m.glide = { ...m.glide, land };
  });
/**
 * Re-strike (on: the default, `strike` absent): a note at the pitch of the note before it
 * re-attacks. Off (`strike: false`) holds repeats as one sound. Copies follow their melody.
 */
export const setTuneStrike = (mu: Music, id: string, on: boolean): Piece =>
  apply(mu, (d) => {
    const m = tuneIn(d, id);
    if (!m) return;
    if (on) delete m.strike;
    else m.strike = false;
  });
/** Remove a tune and its copies. */
export const removeTune = (mu: Music, id: string): Piece =>
  apply(mu, (d) => {
    d.p.moments = d.p.moments.filter((x) => x.id !== id && !(isTune(x) && x.copy?.of === id));
  });

// ------------------------------------------------------------------ Plays on
/** The copy of tune `srcId` on `part`, if any. */
export const copyOn = (p: Piece, srcId: string, part: string): TuneMoment | undefined =>
  p.moments.find(
    (m): m is TuneMoment => isTune(m) && m.copy?.of === srcId && singlePart(p, m.target) === part,
  );
/**
 * Plays on: tune `srcId` also plays on `part` as a copy (`shift`), or stops (null). A changed
 * shift drops the copy's own notes. On a part that plays chords the copy takes its high line.
 */
export const setPlaysOn = (
  mu: Music,
  srcId: string,
  part: string,
  shift: TuneCopyShift | null,
): Piece =>
  apply(mu, (d) => {
    const p = d.p;
    const c = copyOn(p, srcId, part);
    if (shift === null) {
      if (c) p.moments.splice(p.moments.indexOf(c), 1);
      return;
    }
    if (c) {
      c.copy = { of: srcId, shift, ...(c.copy ? rangeOf(c.copy) : {}) };
      return;
    }
    const src = momentById(p, srcId);
    if (!isTune(src)) return;
    const m: TuneMoment = {
      id: d.id(),
      type: 'tune',
      at: src.at,
      target: { part },
      notes: [],
      copy: { of: srcId, shift },
    };
    const g = newTuneGlide(p, part);
    if (g) m.glide = g;
    if (!p.voices.some((x) => (x.part ?? '') === part && x.melody)) m.line = 'high';
    p.moments.splice(p.moments.indexOf(src) + 1, 0, m);
    copyNotes(p, d.score, m, src);
  });
/** A copy's shift (drops its own notes). */
export const setCopyShift = (mu: Music, id: string, shift: TuneCopyShift): Piece =>
  apply(mu, (d) => {
    const m = tuneIn(d, id);
    if (m?.copy) m.copy = { of: m.copy.of, shift, ...rangeOf(m.copy) };
  });
/**
 * Add a line: a new melody channel ("<part> 2") after the tune's part, playing a copy of the tune
 * a harmony below. Returns the copy's id.
 */
export const addMelodyLine = (mu: Music, id: string): Made =>
  applyMade(mu, (d) => {
    const p = d.p;
    const m = tuneIn(d, id);
    if (!m) return '';
    const part0 = singlePart(p, m.target) ?? '';
    let name = part0 + ' 2';
    let k = 3;
    while (p.voices.some((x) => x.part === name)) name = `${part0} ${k++}`;
    const v0 = p.voices.find((x) => (x.part ?? '') === part0);
    if (!v0 || p.voices.length >= 32) return '';
    const v: VoiceDef = { ...clone(v0), id: uniqueVoiceId(p), part: name, melody: true };
    delete v.name;
    p.voices.splice(p.voices.indexOf(v0) + 1, 0, v);
    const c: TuneMoment = {
      id: d.id(),
      type: 'tune',
      at: m.at,
      target: { part: name },
      notes: [],
      copy: { of: id, shift: 'below' },
    };
    const g = newTuneGlide(p, name);
    if (g) c.glide = g;
    p.moments.splice(p.moments.indexOf(m) + 1, 0, c);
    copyNotes(p, d.score, c, m);
    return c.id;
  });

/** Writes a copy's at, glide, writtenIn, strike and notes from its source (harmony from `score`). */
export function copyNotes(p: Piece, score: CompiledScore | null, c: TuneMoment, src: TuneMoment) {
  if (!c.copy) return;
  c.at = src.at;
  // a copy keeps its own land (its channel's role, S5) unless its source sets one
  const land = c.glide?.land;
  if (src.glide) c.glide = clone(src.glide);
  else delete c.glide;
  if (land !== undefined && src.glide?.land === undefined) c.glide = { ...c.glide, land };
  if (src.writtenIn) c.writtenIn = src.writtenIn;
  else delete c.writtenIn;
  if (src.strike === false) c.strike = false;
  else delete c.strike;
  copyFades(c, src);
  const shift = c.copy.shift;
  const over = c.copy.over;
  // harmony is read at the sounding pitch (writtenIn moves the tune to the key at `at`)
  const sounding = score ? tuneNotes(score, src) : null;
  let t = src.at;
  const inside = copyInside(c.copy);
  c.notes = src.notes.map((n, i): TuneNote => {
    const tr = sounding && !n.rest ? sounding[i].p - n.pitch : 0;
    const o: TuneNote =
      n.rest || !inside(t)
        ? { rest: true, len: n.len }
        : {
            pitch: over?.[i] ?? shiftPitch(score, p.key, n.pitch + tr, shift, t + 1e-4) - tr,
            len: n.len,
          };
    t += n.len;
    return o;
  });
  if (c.copy.from === undefined && c.copy.until === undefined) return;
  // a range: start at its first note, stop after its last (a short rest)
  const lead = copyLeadOf(src, c.copy);
  const last = c.notes.reduce((z, n, i) => (n.rest ? z : i), -1);
  if (last < 0) {
    c.notes = [];
    return;
  }
  c.at = src.at + src.notes.slice(0, lead).reduce((s, n) => s + n.len, 0);
  const tail = last + 1 < c.notes.length ? [{ rest: true as const, len: 0.25 }] : [];
  c.notes = [...c.notes.slice(lead, last + 1), ...tail];
}

/** A copy's range, as stored (for edits that rewrite `copy`). */
const rangeOf = (c: TuneCopy): Pick<TuneCopy, 'from' | 'until'> => ({
  ...(c.from !== undefined ? { from: c.from } : {}),
  ...(c.until !== undefined ? { until: c.until } : {}),
});
/** Whether a source note starting at t plays on a copy with this range. */
const copyInside =
  (c: TuneCopy) =>
  (t: Seconds): boolean =>
    (c.from === undefined || t >= c.from - 1e-3) && (c.until === undefined || t < c.until - 1e-3);
/** Source notes a ranged copy leaves out before its first (none without a range or with writtenIn). */
function copyLeadOf(src: TuneMoment, c: TuneCopy): number {
  if ((c.from === undefined && c.until === undefined) || src.writtenIn) return 0;
  const inside = copyInside(c);
  let t = src.at;
  for (let i = 0; i < src.notes.length; i++) {
    if (!src.notes[i].rest && inside(t)) return i;
    t += src.notes[i].len;
  }
  return 0;
}
/** The source index of a copy's note 0 (its `over` keys are source indices). */
export function copyLead(p: Piece, c: TuneMoment): number {
  if (!c.copy) return 0;
  const src = momentById(p, c.copy.of);
  return isTune(src) ? copyLeadOf(src, c.copy) : 0;
}
/** Moves the ranges of tune `id`'s copies by dt (the melody moved). */
function moveCopyRanges(p: Piece, id: string, dt: Seconds): void {
  if (!dt) return;
  for (const c of p.moments) {
    if (!isTune(c) || c.copy?.of !== id) continue;
    if (c.copy.from !== undefined) c.copy.from = Math.max(0, c.copy.from + dt);
    if (c.copy.until !== undefined) c.copy.until = Math.max(0, c.copy.until + dt);
  }
}

/**
 * Plays on from … until …: the copy of `srcId` on `part` plays only the notes starting in
 * [from, until) (null: unbounded). Both null clears the range.
 */
export const setPlaysOnRange = (
  mu: Music,
  srcId: string,
  part: string,
  from: Seconds | null,
  until: Seconds | null,
): Piece =>
  apply(mu, (d) => {
    const c = copyOn(d.p, srcId, part);
    if (!c?.copy) return;
    const r = (x: number) => Math.round(Math.max(0, x) * 1000) / 1000;
    if (from === null) delete c.copy.from;
    else c.copy.from = r(from);
    if (until === null || (from !== null && until <= from)) delete c.copy.until;
    else c.copy.until = r(until);
  });

/**
 * Split here: tune `id` splits at t into two melodies (notes starting before t stay, the rest go
 * to a new melody with the same settings). Each copy (Plays on) is copied onto the new melody,
 * keeping its range and its own notes; a copy whose range leaves a half silent is left off it.
 * Returns the new melody's id ('' when t has no notes on both sides).
 */
export const splitTune = (mu: Music, id: string, t: Seconds): Made =>
  applyMade(mu, (d) => {
    const p = d.p;
    const m = tuneIn(d, id);
    if (!m || m.copy) return '';
    const E = 1e-3;
    const tl = timelineOf(d.score, m);
    const a = tl.filter((n) => n.t0 < t - E);
    const b = tl.filter((n) => n.t0 >= t - E);
    if (!a.length || !b.length) return '';
    // copies' own notes, by source start time, to re-key after the split
    const starts = tuneNotes(d.score, m).map((n) => n.t0);
    const n2: TuneMoment = { ...clone(m), id: d.id(), notes: [] };
    delete n2.label;
    setTuneTimeline(m, a);
    setTuneTimeline(n2, b);
    // after the melody and its copies: at the split, the first half's end comes before the second
    const copies = p.moments.filter((x): x is TuneMoment => isTune(x) && x.copy?.of === id);
    const lastOf = Math.max(p.moments.indexOf(m), ...copies.map((c) => p.moments.indexOf(c)));
    p.moments.splice(lastOf + 1, 0, n2);
    let put = lastOf + 2;
    const keyAt = (x: TuneMoment) => {
      const by = new Map<number, number>();
      tuneNotes(d.score, x).forEach((q) => !q.rest && by.set(Math.round(q.t0 * 1000), q.i));
      return by;
    };
    const ka = keyAt(m);
    const kb = keyAt(n2);
    for (const c of copies) {
      const cp = c.copy!;
      const overA: Record<string, number> = {};
      const overB: Record<string, number> = {};
      for (const [k, v] of Object.entries(cp.over ?? {})) {
        const ms = Math.round((starts[Number(k)] ?? -1) * 1000);
        if (ka.has(ms)) overA[ka.get(ms)!] = v;
        else if (kb.has(ms)) overB[kb.get(ms)!] = v;
      }
      const plays = (ns: TimedNote[]) => ns.some((n) => copyInside(cp)(n.t0));
      const nc: TuneMoment = {
        ...clone(c),
        id: d.id(),
        at: n2.at,
        copy: {
          of: n2.id,
          shift: cp.shift,
          ...rangeOf(cp),
          ...(Object.keys(overB).length ? { over: overB } : {}),
        },
      };
      if (Object.keys(overA).length) cp.over = overA;
      else delete cp.over;
      if (plays(b)) p.moments.splice(put++, 0, nc);
      if (!plays(a)) {
        p.moments.splice(p.moments.indexOf(c), 1);
        put--;
      }
    }
    return n2.id;
  });

// ------------------------------------------------------------------ note handles (board drags)
/** A tune's sounding-note index n (among non-rests) of note i. */
const soundingIndex = (score: CompiledScore, m: TuneMoment, i: number): number =>
  tuneNotes(score, m)
    .filter((x) => !x.rest)
    .findIndex((x) => x.i === i);
/** A tune to start at `at` (its notes keep their spacing). */
export const moveTuneTo = (mu: Music, id: string, at: Seconds): Piece =>
  apply(mu, (d) => {
    const m = tuneIn(d, id);
    if (!m || m.copy) return;
    moveCopyRanges(d.p, id, Math.max(0, at) - m.at);
    m.at = Math.max(0, at);
  });
/**
 * Note i of a tune to start at `t0`: it stays between the notes around it (at least 50 ms each)
 * and keeps its end; a note before it that ran up to it still does.
 */
export const moveNoteTime = (mu: Music, id: string, i: number, t0: Seconds): Piece =>
  apply(mu, (d) => {
    const m = tuneIn(d, id);
    if (!m || m.copy) return;
    const tl = timelineOf(d.score, m);
    const n = soundingIndex(d.score, m, i);
    if (n < 0) return;
    const prev = tl[n - 1];
    const next = tl[n + 1];
    const lo = prev ? prev.t0 + 0.05 : 0;
    const hi = next ? next.t0 - 0.05 : Infinity;
    const end = tl[n].t0 + tl[n].len;
    const t = Math.min(hi, Math.max(lo, t0));
    // the note keeps its end when it starts later (shorter) and before the next when earlier
    // a note before that ran up to it still does (the boundary slides); one that overlaps is cut
    const joined = prev ? Math.abs(prev.t0 + prev.len - tl[n].t0) < 1e-3 : false;
    tl[n] = { ...tl[n], t0: t, len: Math.max(0.05, next ? Math.min(end, next.t0) - t : end - t) };
    if (prev && (joined || prev.t0 + prev.len > t)) prev.len = t - prev.t0;
    setTuneTimeline(m, tl);
  });
/** Note i's length in seconds (the next notes move to follow when it grows into them). */
export const setNoteSeconds = (mu: Music, id: string, i: number, len: Seconds): Piece =>
  apply(mu, (d) => {
    const m = tuneIn(d, id);
    if (!m || m.copy) return;
    const tl = timelineOf(d.score, m);
    const n = soundingIndex(d.score, m, i);
    if (n < 0) return;
    tl[n].len = Math.max(0.05, len);
    for (let j = n + 1; j < tl.length; j++)
      tl[j].t0 = Math.max(tl[j].t0, tl[j - 1].t0 + tl[j - 1].len);
    setTuneTimeline(m, tl);
  });
/** Erase: the notes of a channel's own melodies inside [a, b) go (an emptied melody goes). */
export const eraseNotes = (mu: Music, part: string, a: Seconds, b: Seconds): Piece =>
  apply(mu, (d) => {
    const E = 1e-6;
    for (const m of d.p.moments.filter(
      (x): x is TuneMoment => x.type === 'tune' && !x.copy && singlePart(d.p, x.target) === part,
    )) {
      const tl = timelineOf(d.score, m).filter((n) => n.t0 + n.len <= a + E || n.t0 >= b - E);
      if (tl.length) setTuneTimeline(m, tl);
      else d.p.moments.splice(d.p.moments.indexOf(m), 1);
    }
  });
