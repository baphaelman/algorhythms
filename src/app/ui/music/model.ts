/**
 * The one place the Music screen reads the Music model (`src/app/music`): channels, strips with
 * their held blocks, held spans and the owner of a point on a line, cached per piece and score.
 * Block labels (a UI word, not the model's) are made here too.
 */

import { nameChord } from '../../../core/harmony';
import type { CompiledScore, Moment, MomentId, Piece } from '../../../core/types';
import {
  chordName,
  blockOf,
  heldOf,
  keyAtT,
  landsOn,
  musicOf,
  noteOwner,
  parsePick,
  pName,
  pretty,
  type Block,
  type Channel,
  type ChannelRows,
  type Held,
  type Music,
  type Strip,
} from '../../music';

export type { Block, Channel, Held, Music, Strip };

export interface MusicModel {
  /** The model's own context (edits take it). */
  mu: Music;
  channels: Channel[];
  /** Song first, then the channels' own strips. */
  strips: Strip[];
  /** A strip moment's held span and the lines it acts on; null off the strips. */
  heldOf(id: MomentId): Held | null;
  /** The moment a click on line `voice` at `t` picks (a flat part: the moment holding it). */
  noteOwner(voice: number, t: number): MomentId | undefined;
  /** A block's label ("E♭maj7"; a shift or spread: the chord it lands on, "Am"). */
  blockLabel(m: Moment, t: number): string;
  /** A block's hover tip: its label, and what a shift or spread does ("Am · ↓1 step"). */
  blockTip(m: Moment, t: number): string;
  /** Which row a moment shows on ('strip', 'melody', 'rhythm', 'level', …). */
  place(id: MomentId): string | undefined;
  rows(part: string): ChannelRows;
}

const num = (v: number, d = 2): string => String(Math.round(v * 10 ** d) / 10 ** d);

/** What a relative block does ("↓1 step", "↑4 st", "wider ×1.5"); null for any other moment. */
export function shapeWords(m: Moment): string | null {
  if (m.type === 'shift' && !m.seq?.length) {
    const n = Math.abs(m.by);
    const unit = m.unit === 'semitones' ? 'st' : n === 1 ? 'step' : 'steps';
    return `${m.by > 0 ? '↑' : '↓'}${n} ${unit}`;
  }
  if (m.type === 'spread')
    return m.factor < 0
      ? 'upside down'
      : m.factor > 1
        ? `wider ×${num(m.factor)}`
        : `closer ×${num(m.factor)}`;
  return null;
}

/**
 * A strip moment's label: the chord's name, else what it does. A shift or spread (a relative
 * block) is named by the chord it lands on (`landsOn`; `ids`: the block's moments).
 */
export function blockLabel(
  score: CompiledScore,
  m: Moment,
  t: number,
  ids: readonly string[] = [m.id],
): string {
  if ((m.type === 'shift' && !m.seq?.length) || m.type === 'spread') {
    const on = landsOn(score, ids, m.at);
    if (on) return on;
  }
  const key = keyAtT(score, t);
  switch (m.type) {
    case 'chord': {
      const n = m.notes;
      if (n.kind === 'chord') {
        const pk = parsePick(n.symbol);
        return pk ? chordName(pk, key) : pretty(n.symbol);
      }
      if (n.kind === 'pitches') {
        return n.pitches.length === 1
          ? pName(n.pitches[0]!, key)
          : pretty(nameChord(n.pitches, Math.min(...n.pitches), key));
      }
      if (n.kind === 'degrees') return 'deg ' + n.degrees.map((d) => d + 1).join(' ');
      return 'same notes';
    }
    case 'unison':
      return typeof m.pitch === 'number' ? pName(m.pitch, key) + ' unison' : 'unison';
    case 'shift':
      return m.seq?.length
        ? 'steps'
        : `${m.by > 0 ? '↑' : '↓'}${Math.abs(m.by)}${m.unit === 'semitones' ? ' st' : ''}`;
    case 'spread':
      return m.factor < 0
        ? 'upside down'
        : m.factor > 1
          ? `wider ×${num(m.factor)}`
          : `closer ×${num(m.factor)}`;
    case 'split':
      return `split +${m.count ?? ''}`;
    case 'merge':
      return `merge −${m.count ?? ''}`;
    case 'progression':
      return m.chords.map((c) => pretty(c.notes)).join(' ');
  }
  return m.type;
}

let cache: { piece: Piece; compiled: CompiledScore; model: MusicModel } | null = null;
const NO_ROWS: ChannelRows = { rhythm: [], level: [], sound: [], melody: [] };

/** The model of `piece` as compiled (cached per piece and score). */
export function musicModel(piece: Piece, compiled: CompiledScore): MusicModel {
  if (cache && cache.piece === piece && cache.compiled === compiled) return cache.model;
  const mu = musicOf(piece, compiled);
  const held = new Map<MomentId, Held | null>();
  const model: MusicModel = {
    mu,
    channels: mu.model.channels,
    strips: mu.model.strips,
    heldOf: (id) => {
      if (!held.has(id)) held.set(id, heldOf(mu, id));
      return held.get(id)!;
    },
    noteOwner: (voice, t) => noteOwner(mu, voice, t),
    blockLabel: (m, t) => blockLabel(compiled, m, t, blockOf(mu, m.id)?.ids),
    blockTip: (m, t) => {
      const label = blockLabel(compiled, m, t, blockOf(mu, m.id)?.ids);
      const shape = shapeWords(m);
      return shape && shape !== label ? `${label} · ${shape}` : label;
    },
    place: (id) => mu.model.place.get(id),
    rows: (part) => mu.model.rows.get(part) ?? NO_ROWS,
  };
  cache = { piece, compiled, model };
  return model;
}
