// The Music model's context: a piece, its compiled score and the model read from them. Edits
// are `(music, …) → piece`: they copy the piece, change the copy (a Draft) and return it. A
// Draft's score and model are the ones before the edit (as the prototype's `change()` had).
import { canonicalPiece } from '../../core/canonical';
import { keyAt, chordAt } from '../../core/query';
import { base62Id, hash32 } from '../../core/rng';
import type {
  CompiledScore,
  HarmonyChange,
  Key,
  Moment,
  MomentId,
  Piece,
  Seconds,
  VoiceSelector,
} from '../../core/types';
import type { Model } from './model';

/** A piece with its compiled score and model: what the Music screen reads. */
export interface Music {
  piece: Piece;
  score: CompiledScore;
  model: Model;
}

/** A piece being edited: a deep copy of `music.piece`, with the score and model before the edit. */
export interface Draft {
  p: Piece;
  score: CompiledScore;
  model: Model;
  /** A new moment id, unused in the draft (deterministic: the same piece gives the same ids). */
  id(): MomentId;
}

/** An edit that made something: the new piece and the id of what it made. */
export interface Made {
  piece: Piece;
  id: string;
}

export const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

/** A draft of `mu.piece`. */
export function draft(mu: Music): Draft {
  const p = clone(mu.piece);
  let n = 0;
  return {
    p,
    score: mu.score,
    model: mu.model,
    id() {
      const used = new Set(p.moments.map((m) => m.id));
      for (;;) {
        const id = base62Id(hash32(p.seed, p.moments.length, n++, 'music'));
        if (!used.has(id)) return id;
      }
    },
  };
}

/** Runs `fn` on a draft of `mu.piece` and returns the edited piece (numbers canonical, as stored). */
export function apply(mu: Music, fn: (d: Draft) => void): Piece {
  const d = draft(mu);
  fn(d);
  return canonicalPiece(d.p);
}
/** Runs `fn` on a draft and returns the edited piece with the id `fn` returned. */
export function applyMade(mu: Music, fn: (d: Draft) => string): Made {
  const d = draft(mu);
  const id = fn(d);
  return { piece: canonicalPiece(d.p), id };
}

// ------------------------------------------------------------------ time
/** Seconds per beat, or 0 without a tempo. */
export const beatSec = (p: Piece): Seconds => (p.view.gridBpm ? 60 / p.view.gridBpm : 0);
export const meter = (p: Piece): number => p.view.meter ?? 4;
/** Seconds per bar, or 0 without a tempo. */
export const barSec = (p: Piece): Seconds => beatSec(p) * meter(p);
export const hasTempo = (p: Piece): boolean => !!p.view.gridBpm;
/**
 * Stored times are rounded to the ms, so a time read as a bar or beat count takes this tolerance
 * (93.333 s is bar 29's start at 72 bpm, not inside bar 28).
 */
export const T_TOL = 0.002;
/** The 0-based bar holding t (0 without a tempo). */
export const barIndexAt = (p: Piece, t: Seconds): number => {
  const bs = barSec(p);
  return bs > 0 ? Math.floor((t + T_TOL) / bs) : 0;
};
/** The start of the bar holding t (t itself without a tempo). */
export const barStartAt = (p: Piece, t: Seconds): Seconds => {
  const bs = barSec(p);
  return bs > 0 ? barIndexAt(p, t) * bs : t;
};
/** t rounded to the nearest beat (to 0.001 s without a tempo); never below 0. */
export function snapBeat(p: Piece, t: Seconds): Seconds {
  const beat = beatSec(p);
  return Math.max(0, beat ? Math.round(t / beat) * beat : Math.round(t * 1000) / 1000);
}
/** t on the beat grid when it lies within T_TOL of a beat (unchanged otherwise or without a tempo). */
export function onGrid(p: Piece, t: Seconds): Seconds {
  const beat = beatSec(p);
  if (!beat) return t;
  const g = Math.round(t / beat) * beat;
  return Math.abs(g - t) <= T_TOL ? g : t;
}
/** The song's end: `end.at`, else the score's sound minus the 4 s tail. */
export function songEnd(p: Piece, score: CompiledScore): Seconds {
  const e = p.end.at;
  return typeof e === 'number' ? e : Math.max(1, score.duration - 4);
}
/** The timeline's length: the score, or the song's end when that is later (an empty song). */
export const axisEnd = (p: Piece, score: CompiledScore): Seconds =>
  Math.max(score.duration, songEnd(p, score));
export const keyAtT = (score: CompiledScore, t: Seconds): Key => keyAt(score, t);
export const harmonyAtT = (score: CompiledScore, t: Seconds): HarmonyChange | null =>
  chordAt(score, t);

// ------------------------------------------------------------------ parts and selectors
export const momentById = (p: Piece, id: string): Moment | undefined =>
  p.moments.find((m) => m.id === id);
export const partOfVoice = (p: Piece, i: number): string => p.voices[i]?.part ?? '';
/** The single part a selector names, or null. */
export function singlePart(p: Piece, sel: VoiceSelector | undefined): string | null {
  if (sel && typeof sel === 'object') {
    if ('part' in sel && typeof sel.part === 'string') return sel.part;
    if ('parts' in sel && Array.isArray(sel.parts) && sel.parts.length === 1) return sel.parts[0];
    if ('voices' in sel && Array.isArray(sel.voices)) {
      const ps = new Set(sel.voices.map((id) => p.voices.find((v) => v.id === id)?.part ?? ''));
      if (ps.size === 1) return [...ps][0];
    }
  }
  return null;
}
/** The parts a selector can touch (for the rows). */
export function partsOf(p: Piece, sel: VoiceSelector | undefined, all: string[]): string[] {
  if (!sel || typeof sel !== 'object') return all;
  if ('part' in sel && typeof sel.part === 'string') return [sel.part];
  if ('parts' in sel && Array.isArray(sel.parts)) return sel.parts;
  if ('exceptParts' in sel && Array.isArray(sel.exceptParts))
    return all.filter((x) => !sel.exceptParts.includes(x));
  if ('voices' in sel && Array.isArray(sel.voices))
    return [...new Set(sel.voices.map((id) => p.voices.find((v) => v.id === id)?.part ?? ''))];
  return all;
}
/** The voices of a part, in pool order. */
export const partVoices = (p: Piece, part: string) =>
  p.voices.filter((v) => (v.part ?? '') === part);
