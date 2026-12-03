// Song settings (prototype v9 panel): title, mood (mode), key note, tempo and no tempo, length.
import { newPiece } from '../../core/defaults';
import type { Key, Piece, Seconds } from '../../core/types';
import { apply, barSec, clamp, hasTempo, songEnd, type Music } from './context';
import { scaleOfMood, tonicName, tonicPc, type MoodId } from './theory';

export const setTitle = (mu: Music, title: string): Piece =>
  apply(mu, (d) => {
    d.p.meta.title = title;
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
    d.p.view.gridBpm = clamp(Math.round(bpm), 30, 240);
    d.p.view.meter ??= 4;
  });
/** Tempo on (90 bpm, 4/4 unless set) or off (seconds; no bars, no drums). */
export const setTempoOn = (mu: Music, on: boolean): Piece =>
  apply(mu, (d) => {
    if (on) {
      d.p.view.gridBpm ??= 90;
      d.p.view.meter ??= 4;
    } else delete d.p.view.gridBpm;
  });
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
  if (tempo) p.view.gridBpm = 84;
  else delete p.view.gridBpm;
  p.end = { ...p.end, at: tempo ? (60 / 84) * 4 * 8 : 24 };
  return p;
}
