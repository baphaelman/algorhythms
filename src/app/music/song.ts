// Song settings (prototype v9 panel): title, mood (mode), key note, tempo and no tempo, length.
import { newPiece } from '../../core/defaults';
import { retimeDelay, snapDelayToBeat } from '../editor/mix-edit';
import type { Key, Piece, Seconds } from '../../core/types';
import { apply, barSec, clamp, hasTempo, songEnd, type Music } from './context';
import { scaleOfMood, tonicName, tonicPc, type MoodId } from './theory';

/** The title (trimmed, at most 200 characters; empty keeps it). */
export const setTitle = (mu: Music, title: string): Piece =>
  apply(mu, (d) => {
    const t = title.trim().slice(0, 200);
    if (t) d.p.meta.title = t;
  });
/** The song's mood: its key's scale. */
export const setMood = (mu: Music, mood: MoodId): Piece => setScale(mu, scaleOfMood(mood));
export const setScale = (mu: Music, scale: Key['scale']): Piece =>
  apply(mu, (d) => {
    d.p.key = { ...d.p.key, scale, tonic: tonicName(tonicPc(d.p.key), scale) };
  });
/** The key note, as a pitch class (spelled by the key's kind). */
export const setTonic = (mu: Music, pc: number): Piece =>
  apply(mu, (d) => {
    d.p.key = { ...d.p.key, tonic: tonicName(pc, d.p.key.scale) };
  });
/** Tempo in bpm (30–240). */
export const setTempo = (mu: Music, bpm: number): Piece =>
  apply(mu, (d) => {
    const was = d.p.view.gridBpm;
    d.p.view.gridBpm = clamp(Math.round(bpm), 30, 240);
    d.p.view.meter ??= 4;
    retimeEcho(d.p, was);
  });
/** Tempo on (90 bpm, 4/4 unless set) or off (seconds; no bars, no drums). */
export const setTempoOn = (mu: Music, on: boolean): Piece =>
  apply(mu, (d) => {
    if (on) {
      const was = d.p.view.gridBpm;
      d.p.view.gridBpm ??= 90;
      d.p.view.meter ??= 4;
      retimeEcho(d.p, was);
    } else delete d.p.view.gridBpm;
  });
/**
 * The echo follows the tempo (phase 2 T1): from tempo `was` to the piece's, the master delay keeps
 * its length in beats; switched on from no tempo, it lands on the nearest note value.
 */
export function retimeEcho(p: Piece, was: number | undefined): void {
  const bpm = p.view.gridBpm;
  if (!bpm || bpm === was) return;
  const time = p.mix.delay.time;
  const t = was ? retimeDelay(time, was, bpm) : snapDelayToBeat(time, bpm);
  if (t !== time) p.mix = { ...p.mix, delay: { ...p.mix.delay, time: t } };
}
/** The song's length in bars (with a tempo) or seconds. */
export const setLength = (mu: Music, n: number): Piece =>
  apply(mu, (d) => {
    d.p.end = { ...d.p.end, at: Math.max(0.5, n * (hasTempo(d.p) ? barSec(d.p) : 1)) };
  });
/** Grow or shrink the song by n bars (or n × 2 s without a tempo); at least one bar (1 s). */
export const addLength = (mu: Music, n: number): Piece =>
  apply(mu, (d) => {
    const unit = hasTempo(d.p) ? barSec(d.p) : 2;
    const min = hasTempo(d.p) ? barSec(d.p) : 1;
    d.p.end = { ...d.p.end, at: Math.max(min, songEnd(d.p, d.score) + n * unit) };
  });
/** The song's end at a time (dragged). */
export const setEnd = (mu: Music, at: Seconds): Piece =>
  apply(mu, (d) => {
    d.p.end = { ...d.p.end, at: Math.max(0.5, at) };
  });
/** Times are stored to the millisecond (core/canonical.ts). */
const EPS = 1e-3;
const round3 = (t: Seconds): Seconds => Math.round(t * 1000) / 1000;
/** Derived moments follow their source (drum pulses, melody copies, fade-in jumps): they never place time. */
const derivedMoment = (m: Piece['moments'][number]): boolean =>
  m.drums !== undefined ||
  (m.type === 'tune' && !!m.copy) ||
  (m.type === 'level' && m.fromOf !== undefined);

/**
 * The end an edit grows the song to (phase 2 H1, B4): the length changes only when the user sets
 * it, or when the edit puts a moment's start (a new moment, or one it moved) at or past the end.
 * Then the song runs to the next whole bar after the latest such start (2 s after it without a
 * tempo). Moments that only run past the end never extend it. Null when the end stays: an
 * automatic end, an edit that set `end.at` itself, or no moment placed at the end.
 */
export function grownEnd(before: Piece, after: Piece): Seconds | null {
  const e = before.end.at;
  const e1 = after.end.at;
  // (an edit returns its piece canonical: an end it kept may come back rounded to the ms)
  if (typeof e !== 'number' || typeof e1 !== 'number' || Math.abs(e1 - e) > EPS) return null;
  if (after === before) return null;
  const was = new Map(before.moments.map((m) => [m.id, m.at]));
  let last = -Infinity;
  for (const m of after.moments) {
    if (derivedMoment(m) || m.at < e - EPS) continue;
    const at0 = was.get(m.id);
    if (at0 !== undefined && Math.abs(at0 - m.at) < EPS) continue;
    last = Math.max(last, m.at);
  }
  if (last === -Infinity) return null;
  const bar = hasTempo(after) ? barSec(after) : 0;
  // (a start on a bar line is stored to the ms, so it may sit just under it)
  const to = bar > 0 ? (Math.floor((last + EPS) / bar) + 1) * bar : last + 2;
  return Math.max(e1, round3(to));
}
/** `after` with its end grown as `grownEnd` says (the same object when it stays). */
export function fitEnd(before: Piece, after: Piece): Piece {
  const to = grownEnd(before, after);
  return to === null || to <= (after.end.at ?? 0)
    ? after
    : { ...after, end: { ...after.end, at: to } };
}
/** The notice for a song an edit grew: "Song now 20 bars: a moment starts at its end". */
export function grewNotice(p: Piece): string {
  const e = typeof p.end.at === 'number' ? p.end.at : 0;
  const len = hasTempo(p) ? `${Math.round(e / barSec(p))} bars` : `${Math.round(e * 10) / 10} s`;
  return `Song now ${len}: a moment starts at its end`;
}

/** The song's length in bars (rounded) or seconds. */
export function lengthOf(mu: Music): number {
  const e = songEnd(mu.piece, mu.score);
  return hasTempo(mu.piece) ? Math.round(e / barSec(mu.piece)) : e;
}

/**
 * A new empty song (prototype v9): no lines, no moments, D major, 4/4 at 84 bpm and 8 bars, or
 * no tempo and 24 s.
 */
export function emptySong(tempo: boolean, seed = 20261202, now?: string): Piece {
  const p = newPiece({
    seed,
    title: 'Untitled',
    poolSize: 1,
    key: { tonic: 'D', scale: 'major' },
    now,
  });
  p.voices = [];
  p.moments = [];
  p.timbres = {};
  p.view = { ...p.view, meter: 4, colors: 'custom', window: 20 };
  if (tempo) {
    p.view.gridBpm = 84;
    retimeEcho(p, undefined);
  } else delete p.view.gridBpm;
  p.end = { ...p.end, at: tempo ? (60 / 84) * 4 * 8 : 24 };
  return p;
}
