// Chord strips (prototype v9 `music.ts`): chords written in close voicing in the part's range,
// Song chords (one moment per following channel, grouped by `songChord`), Lines, Delete a note,
// shapes, Arrive, and where a channel's chords come from.
import type { ChordMoment, Glide, Moment, Piece, Pitch, Seconds } from '../../core/types';
import {
  apply,
  applyMade,
  barSec,
  clamp,
  hasTempo,
  keyAtT,
  momentById,
  partVoices,
  partsOf,
  singlePart,
  type Draft,
  type Made,
  type Music,
} from './context';
import { ensureVoices } from './melody';
import { CHORD_ROW, blockOf, songFallback, stripOf } from './model';
import { nextSymbolAfter, parsePick, symbolOf, type ChordPick } from './theory';

/** A part's range: the lowest low and highest high of its lines. */
export function partRange(p: Piece, part: string): [Pitch, Pitch] {
  const vs = partVoices(p, part);
  if (!vs.length) return [48, 72];
  return [Math.min(...vs.map((v) => v.range[0])), Math.max(...vs.map((v) => v.range[1]))];
}
/** How many lines a part has. */
export const poolOf = (p: Piece, part: string): number => partVoices(p, part).length;

/**
 * How every chord the editor makes arrives (phase 2 H1): Land, a 0.35 s glide with no stagger or
 * jitter, whatever the piece's glide defaults are.
 */
export const LAND: Partial<Glide> = { land: true, length: 0.35, stagger: 0, jitter: 0 };

export interface NewChord {
  count?: number;
  /** Its Song chord group. */
  gid?: string;
  /**
   * A chord before it on its strip: voiced nearest to it (every chord tone kept), so Bm → Am
   * slides down a step. Without one: close in the part's range.
   */
  after?: boolean;
  /** Its glide (default LAND): a channel joining a Song chord takes the group's. */
  glide?: Partial<Glide>;
}
/** A new chord moment in the part's range (so the register can't drift), landing (LAND). */
export function chordMoment(
  p: Piece,
  id: string,
  at: Seconds,
  part: string | null,
  symbol: string,
  o: NewChord = {},
): ChordMoment {
  const m: ChordMoment = {
    id,
    type: 'chord',
    at,
    notes: { kind: 'chord', symbol },
    voicing: o.after ? 'nearest' : 'close',
    assign: 'ordered',
  };
  if (part !== null) {
    m.target = { part };
    m.register = partRange(p, part);
  }
  if (o.count) m.count = o.count;
  if (o.gid) m.songChord = o.gid;
  if (o.glide) {
    if (Object.keys(o.glide).length) m.glide = { ...o.glide };
  } else m.glide = { ...LAND };
  return m;
}
/** The count a new chord gets on a part: its lines. */
export const newCount = (p: Piece, part: string): number => Math.max(1, poolOf(p, part));
/** True when strip `strip` (of the model before the edit) has a block before `at`. */
const hasBefore = (d: Draft, strip: string, at: Seconds): boolean =>
  !!d.model.strips.find((s) => s.id === strip)?.blocks.some((b) => b.at < at - 1e-3);

function addChordBlockD(d: Draft, strip: string, at: Seconds, symbol: string): string {
  const p = d.p;
  if (strip === 'song') {
    let follows = d.model.strips.find((s) => s.id === 'song')?.follows ?? [];
    const after = hasBefore(d, 'song', at);
    // (K1) never onto no channel: when none follows, the fallback's channels do
    if (!follows.length) follows = songFallback(p, d.model.channels).parts;
    if (!follows.length) {
      const m = chordMoment(p, d.id(), at, null, symbol, { after });
      p.moments.push(m);
      return m.id;
    }
    const gid = d.id();
    let first = '';
    for (const part of follows) {
      const m = chordMoment(p, d.id(), at, part, symbol, { count: newCount(p, part), gid, after });
      p.moments.push(m);
      first ||= m.id;
    }
    return first;
  }
  const m = chordMoment(p, d.id(), at, strip, symbol, {
    count: newCount(p, strip),
    after: hasBefore(d, strip, at),
  });
  p.moments.push(m);
  return m.id;
}
/**
 * A channel's moment joining Song chord `m`'s group (block `i` of the Song strip): the group's
 * glide (one block arrives one way), nearest after the first block, the channel's line count.
 */
export function joinGroup(p: Piece, part: string, m: Moment, gid: string, i: number): NewChord {
  return { count: newCount(p, part), gid, after: i > 0, glide: m.glide ?? {} };
}
/**
 * (K1) The hint line's words when a chord added to `strip` plays on the fallback's channels
 * (no channel follows the Song yet), else null.
 */
export function songFallbackNotice(mu: Music, strip: string): string | null {
  if (strip !== 'song' || mu.model.strips[0]?.follows.length) return null;
  const { parts, why } = songFallback(mu.piece, mu.model.channels);
  if (!parts.length) return null;
  const names = parts.map((x) => mu.model.channels.find((c) => c.part === x)?.name ?? x);
  const list =
    names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3}` : names.join(', ');
  const rule =
    why === 'free'
      ? 'the channels without melodies or drums'
      : why === 'multi'
        ? 'every channel of 2+ lines'
        : 'every channel';
  return `No channel followed the Song, so its chords play on ${rule}: ${list}`;
}
/** Add a chord block to a strip at `at` (Song: one moment per following channel, grouped). */
export const addChordBlock = (mu: Music, strip: string, at: Seconds, symbol: string): Made =>
  applyMade(mu, (d) => addChordBlockD(d, strip, at, symbol));
/** The step for + Chord: a bar with a tempo, else 2 s. */
export const chordStep = (p: Piece): Seconds => (hasTempo(p) ? barSec(p) : 2);
/**
 * Where + Chord puts a chord after block `b`: one step after its start, or halfway to the next
 * block when that comes sooner. Null `b` (an empty strip): 0.
 */
function stepAfter(p: Piece, strip: { blocks: { at: Seconds }[] }, b: { at: Seconds } | null) {
  if (!b) return 0;
  const step = chordStep(p);
  const next = strip.blocks[strip.blocks.indexOf(b) + 1];
  // on the bar grid: stored times are rounded to the ms, so adding a bar to one drifts
  let t = b.at + step;
  if (hasTempo(p) && Math.abs(t / step - Math.round(t / step)) * step < 0.002)
    t = Math.round(t / step) * step;
  if (!next || t < next.at - 1e-3) return t;
  return (b.at + next.at) / 2;
}
function addAfterD(d: Draft, mu: Music, stripId: string, after: string | null): string {
  const strip = mu.model.strips.find((s) => s.id === stripId);
  if (!strip) return '';
  const b = after ? (blockOf(mu, after) ?? null) : (strip.blocks[strip.blocks.length - 1] ?? null);
  const t = stepAfter(d.p, strip, b);
  const sym = b?.m.type === 'chord' && b.m.notes.kind === 'chord' ? b.m.notes.symbol : null;
  return addChordBlockD(d, strip.id, t, nextSymbolAfter(sym, keyAtT(d.score, t)));
}
/**
 * + Chord on a strip (step entry): after its last chord, one bar after that chord's start (no
 * tempo: 2 s), with the usual next chord (NEXT); the song grows (history's `followContent`) only
 * when that is at or past its end.
 * An empty strip starts at 0.
 */
export const addChordStep = (mu: Music, strip: string): Made =>
  applyMade(mu, (d) => addAfterD(d, mu, strip, null));
/** + Chord after `id`: as step entry, after that block (halfway to the next when it is closer). */
export const addChordAfter = (mu: Music, id: string): Made =>
  applyMade(mu, (d) => {
    const strip = stripOf(mu, id);
    return strip ? addAfterD(d, mu, strip.id, id) : '';
  });

/** The moments of the block holding `id` (a Song chord: one per channel), in the draft. */
export function blockMoments(d: Draft, id: string): Moment[] {
  const b = blockOf({ piece: d.p, score: d.score, model: d.model }, id);
  return (b ? b.ids : [id]).map((x) => momentById(d.p, x)).filter((m): m is Moment => !!m);
}
/** Strip a moment down to `keep` and return it as a loose record to rebuild. */
function strip(m: Moment, keep: readonly string[]): Record<string, unknown> {
  const r = m as unknown as Record<string, unknown>;
  for (const k of Object.keys(r)) if (!keep.includes(k)) delete r[k];
  return r;
}
const KEEP = ['id', 'at', 'target', 'glide', 'seed', 'label', 'muted', 'songChord'] as const;

/**
 * A chord the editor writes sounds close in its part's range ('even' over a wide range leaps), or
 * nearest to the chord before it when it already is (a new chord after another).
 */
function closeVoicing(p: Piece, m: Moment): void {
  if (m.type !== 'chord' || m.notes.kind !== 'chord') return;
  const part = singlePart(p, m.target);
  if (m.voicing !== 'nearest') m.voicing = 'close';
  if (part !== null && !m.register) m.register = partRange(p, part);
}
/** Pick a chord for a block: chord notes by symbol; shapes become chords again. */
export const pickChord = (mu: Music, id: string, symbol: string): Piece =>
  apply(mu, (d) => {
    for (const m of blockMoments(d, id)) {
      let c: ChordMoment;
      if (m.type !== 'chord') {
        // a shape follows the block before it: as a chord it is voiced nearest to that one
        const r = strip(m, KEEP);
        Object.assign(r, { type: 'chord', voicing: 'nearest', assign: 'ordered' });
        c = r as unknown as ChordMoment;
        const part = singlePart(d.p, c.target);
        if (part !== null) c.register = partRange(d.p, part);
      } else c = m;
      c.notes = { kind: 'chord', symbol };
      delete c.frozenFrom;
      closeVoicing(d.p, c);
    }
  });
/** Pick a chord by root, quality and bass, spelled in the key at the block. */
export function pickChordOf(mu: Music, id: string, pick: ChordPick): Piece {
  const m = momentById(mu.piece, id);
  if (!m) return mu.piece;
  return pickChord(mu, id, symbolOf(pick, keyAtT(mu.score, m.at)));
}
/** The pick a block's chord moment holds (null: not a named chord). */
export function pickOf(m: Moment | undefined): ChordPick | null {
  return m?.type === 'chord' && m.notes.kind === 'chord' ? parsePick(m.notes.symbol) : null;
}
/** The bass of a block's chord (the root: no slash). */
export function setBass(mu: Music, id: string, bass: number): Piece {
  const pk = pickOf(momentById(mu.piece, id));
  if (!pk) return mu.piece;
  return pickChordOf(mu, id, { ...pk, bass: bass === pk.root ? null : bass });
}

/** Whole-shape moves: the block becomes a shift (moved) or a spread (wider, closer, upside down). */
export type Shape = { kind: 'moved'; by: number } | { kind: 'spread'; factor: number };
export const setShape = (mu: Music, id: string, shape: Shape): Piece =>
  apply(mu, (d) => {
    for (const m of blockMoments(d, id)) {
      const r = strip(m, [...KEEP, 'overrides']);
      if (shape.kind === 'moved')
        Object.assign(r, { type: 'shift', by: shape.by, unit: 'scaleSteps' });
      else
        Object.assign(r, { type: 'spread', factor: shape.factor, around: 'mean', snap: 'scale' });
    }
  });
/** The panel's shape buttons: step up / down (a moved block steps further), wider, closer, flip. */
export function shapeStep(
  mu: Music,
  id: string,
  v: 'up' | 'down' | 'wider' | 'closer' | 'flip',
): Piece {
  const m = momentById(mu.piece, id);
  if (!m) return mu.piece;
  if (v === 'up' || v === 'down') {
    const dir = v === 'up' ? 1 : -1;
    let by = dir;
    if (m.type === 'shift') {
      const next = m.by + dir;
      by = next === 0 ? dir : next;
    }
    return setShape(mu, id, { kind: 'moved', by });
  }
  return setShape(mu, id, {
    kind: 'spread',
    factor: v === 'wider' ? 1.5 : v === 'closer' ? 0.67 : -1,
  });
}
/** The shape a block has now, in words. */
export function shapeOf(m: Moment): string {
  if (m.type === 'shift') return `moved ${m.by > 0 ? 'up' : 'down'} ${Math.abs(m.by)}`;
  if (m.type === 'spread') return m.factor < 0 ? 'upside down' : m.factor > 1 ? 'wider' : 'closer';
  return 'a named chord';
}

// ------------------------------------------------------------------ Arrive
/** Float: a slow, staggered drift from the marker. */
export const FLOAT: Partial<Glide> = {
  land: false,
  length: 2.4,
  stagger: 1,
  jitter: 0.15,
  arrive: 'spread',
  order: 'random',
  ease: 'smootherstep',
};
export type Arrive = 'land' | 'float' | 'custom';
/** How a moment arrives: Land (on its time), Float (FLOAT exactly) or Custom. */
export function arriveOf(p: Piece, m: Moment): Arrive {
  const g = (m.glide ?? {}) as Record<string, unknown>;
  if (Object.entries(FLOAT).every(([k, v]) => g[k] === v)) return 'float';
  return { ...p.defaults.glide, ...m.glide }.land === true ? 'land' : 'custom';
}
export const setArrive = (mu: Music, id: string, a: Arrive): Piece =>
  apply(mu, (d) => {
    for (const m of blockMoments(d, id)) {
      if (a === 'float') {
        m.glide = { ...FLOAT };
        continue;
      }
      const g: Partial<Glide> = { ...m.glide };
      if (arriveOf(d.p, m) === 'float')
        for (const k of Object.keys(FLOAT)) delete g[k as keyof Glide];
      g.land = a === 'land';
      if (a === 'land' && g.length === undefined) g.length = 0.35;
      m.glide = g;
    }
  });
/** Custom's fields: length (s), stagger (s), order. A Float block stays unlanded. */
export function setGlide<K extends 'length' | 'stagger' | 'order'>(
  mu: Music,
  id: string,
  field: K,
  v: Glide[K],
): Piece {
  return apply(mu, (d) => {
    for (const m of blockMoments(d, id)) {
      const wasFloat = arriveOf(d.p, m) === 'float';
      m.glide = { ...m.glide, [field]: v };
      if (wasFloat) m.glide.land = false;
    }
  });
}

// ------------------------------------------------------------------ Lines
/** Lines sounding a chord moment's part just after its time. */
export function linesAt(mu: Music, m: Moment): number {
  const part = singlePart(mu.piece, m.target);
  const t = m.at + 0.3;
  return (
    mu.score.voices.filter(
      (v, i) =>
        (part === null || (mu.piece.voices[i]?.part ?? '') === part) &&
        v.lives.some((l) => l.born <= t && (l.died === undefined || l.died > t)),
    ).length || 1
  );
}
/** The most lines the Lines buttons offer. */
export const MAX_LINES = 8;
/**
 * The Lines buttons for block `id`: 1 to 8, or to its channel's line count when lower (a Song
 * block: its largest channel's; no single channel: every line).
 */
export function lineChoices(mu: Music, id: string): number[] {
  const b = blockOf(mu, id);
  let most = 0;
  for (const x of b ? b.ids : [id]) {
    const m = momentById(mu.piece, x);
    if (!m) continue;
    const part = singlePart(mu.piece, m.target);
    most = Math.max(most, part !== null ? poolOf(mu.piece, part) : mu.piece.voices.length);
  }
  const n = Math.max(1, Math.min(MAX_LINES, most));
  return Array.from({ length: n }, (_, i) => i + 1);
}
/** Lines: how many lines sound the block's chord (a channel's own strip adds lines as needed). */
export const setCount = (mu: Music, id: string, n: number): Piece =>
  apply(mu, (d) => {
    for (const m of blockMoments(d, id)) {
      const part = singlePart(d.p, m.target);
      if (part !== null && poolOf(d.p, part) < n && d.model.strips.some((s) => s.id === part))
        ensureVoices(d.p, part, n);
      const pool = part !== null ? poolOf(d.p, part) : d.p.voices.length;
      if (m.type === 'chord' || m.type === 'progression') m.count = clamp(n, 1, Math.max(1, pool));
      closeVoicing(d.p, m);
    }
  });
/** Delete a chord note: one line fewer (count − 1), so the line merges away. */
export const chordLineFewer = (mu: Music, id: string): Piece =>
  apply(mu, (d) => {
    for (const m of blockMoments(d, id)) {
      if (m.type !== 'chord') continue;
      const part = singlePart(d.p, m.target);
      const t = m.at + 0.5;
      const sounding = d.score.voices.filter(
        (v, i) =>
          (part === null || (d.p.voices[i]?.part ?? '') === part) &&
          v.lives.some((l) => l.born <= t && (l.died === undefined || l.died > t)),
      ).length;
      m.count = Math.max(1, (m.count ?? Math.max(1, sounding)) - 1);
    }
  });

// ------------------------------------------------------------------ blocks
export const moveBlock = (mu: Music, id: string, at: Seconds): Piece =>
  apply(mu, (d) => {
    for (const m of blockMoments(d, id)) m.at = Math.max(0, at);
  });
/** Move a block by its drawn edge: the edge follows `edge`, keeping the landing lead (at − a). */
export function moveBlockEdge(mu: Music, id: string, edge: Seconds): Piece {
  const b = blockOf(mu, id);
  return moveBlock(mu, id, edge + (b ? b.at - b.a : 0));
}
export const deleteBlock = (mu: Music, id: string): Piece =>
  apply(mu, (d) => {
    const ids = new Set(blockMoments(d, id).map((m) => m.id));
    d.p.moments = d.p.moments.filter((m) => !ids.has(m.id));
  });

// ------------------------------------------------------------------ where a channel's chords come from
export type ChordsFrom = 'own' | 'song' | 'none';
/** What a channel plays: its own strip, the Song strip, or melodies only (none). */
export function chordsFromOf(mu: Music, part: string): ChordsFrom {
  if (mu.model.strips.some((s) => s.id === part)) return 'own';
  if (mu.model.strips.find((s) => s.id === 'song')?.follows.includes(part)) return 'song';
  return 'none';
}
/**
 * Chords from: 'own' turns the Song's chords on this channel into its own strip (or starts it
 * with the tonic); 'song' drops its own chords and follows the Song strip; 'none' plays melodies.
 */
export const setChordsFrom = (mu: Music, part: string, how: ChordsFrom): Piece =>
  apply(mu, (d) => {
    const p = d.p;
    const isChord = (x: Moment) => CHORD_ROW.has(x.type) && singlePart(p, x.target) === part;
    const own = p.moments.filter((x) => isChord(x) && !x.songChord && x.drums === undefined);
    const mine = p.moments.filter((x) => isChord(x) && !!x.songChord);
    const voices = partVoices(p, part);
    if (how === 'own') {
      if (own.length) return;
      for (const x of mine) delete x.songChord; // the Song's chords become this channel's own
      if (!mine.length)
        p.moments.push(
          chordMoment(p, d.id(), 0, part, nextSymbolAfter(null, keyAtT(d.score, 0)), {
            count: newCount(p, part),
          }),
        );
      for (const v of voices) v.melody = false;
    } else if (how === 'song') {
      p.moments = p.moments.filter((x) => !own.includes(x));
      for (const v of voices) v.melody = false;
      const song = d.model.strips.find((s) => s.id === 'song');
      const all = d.model.channels.map((c) => c.part);
      for (const [i, b] of (song?.blocks ?? []).entries()) {
        let gid = b.m.songChord;
        const sym = b.m.type === 'chord' && b.m.notes.kind === 'chord' ? b.m.notes.symbol : null;
        if (!sym) continue;
        if (!gid) {
          // (K1, N12) a Song chord on several channels that skips this one: it joins as a group
          if (partsOf(p, b.m.target, all).includes(part)) continue;
          gid = d.id();
          for (const x of p.moments) if (b.ids.includes(x.id)) x.songChord = gid;
        } else if (mine.some((x) => x.songChord === gid)) continue;
        p.moments.push(chordMoment(p, d.id(), b.at, part, sym, joinGroup(p, part, b.m, gid, i)));
      }
    } else {
      p.moments = p.moments.filter((x) => !own.includes(x) && !mine.includes(x));
      for (const v of voices) v.melody = true;
    }
  });
