/**
 * The one place the Music screen reads the Music model (`src/app/music`, builder A): channels,
 * strips with their held blocks, held spans and the owner of a point on a line. Everything else in
 * `ui/music` imports from here, so the model's API is wired in one file.
 */

import type { CompiledScore, Moment, MomentId, Piece } from '../../../core/types';
import { segmentIndexAt } from '../../../core/query';

export interface Channel {
  part: string;
  name: string;
  /** Pool indices of its lines. */
  voices: number[];
  drum: boolean;
  color: string;
}

/**
 * A strip moment held until the next block on its strip: drawn, hit and lit over its sounding span
 * [a, z) (prototype v9.3). `at`: the moments' time; `ids`: a Song chord's moments (one per part).
 */
export interface Block {
  strip: string;
  ids: MomentId[];
  at: number;
  a: number;
  z: number;
  m: Moment;
}

export interface Strip {
  /** 'song' or a channel's part. */
  id: string;
  label: string;
  blocks: Block[];
}

export interface Held {
  a: number;
  b: number;
  voices: Set<number>;
}

export interface MusicModel {
  channels: Channel[];
  /** Song first, then the channels' own strips. */
  strips: Strip[];
  /** A strip moment's held span and the lines it acts on; null off the strips. */
  heldOf(id: MomentId): Held | null;
  /** The moment a click on line `voice` at `t` picks (a flat part: the moment holding it). */
  noteOwner(voice: number, t: number): MomentId | undefined;
  /** A block's label ("E♭maj7", "↓4 st"). */
  blockLabel(m: Moment, t: number): string;
  /** Which row a moment shows on ('strip', 'melody', 'rhythm', 'level', …). */
  place(id: MomentId): string | undefined;
  rows(part: string): { rhythm: Moment[]; level: Moment[]; sound: Moment[] };
}

const PALETTE = ['#4fd1b5', '#6f9dff', '#ff9a6b', '#c39bff', '#f2c94c', '#ff79b0', '#5cc8f0'];

/** The moment owning line `voice`'s segment at `t`, walking back over holds without an owner. */
function ownerAt(c: CompiledScore, voice: number, t: number): MomentId | undefined {
  const v = c.voices[voice];
  if (!v) return undefined;
  let i = segmentIndexAt(v, t);
  while (i >= 0 && !v.segments[i]?.momentId) i--;
  return i >= 0 ? v.segments[i]?.momentId : undefined;
}

let cache: { piece: Piece; compiled: CompiledScore; model: MusicModel } | null = null;

/** The model of `piece` as compiled (cached per piece and score). */
export function musicModel(piece: Piece, compiled: CompiledScore): MusicModel {
  if (cache && cache.piece === piece && cache.compiled === compiled) return cache.model;
  const channels: Channel[] = [];
  piece.voices.forEach((v, i) => {
    const part = v.part ?? '';
    let c = channels.find((x) => x.part === part);
    if (!c) {
      c = { part, name: part || 'Lines', voices: [], drum: false, color: '' };
      channels.push(c);
    }
    c.voices.push(i);
  });
  channels.forEach((c, i) => {
    const lc = piece.poster?.layers?.find((l) => l.id === 'part:' + c.part)?.colour;
    c.color = lc ?? piece.voices[c.voices[0]!]?.color ?? PALETTE[i % PALETTE.length]!;
  });
  const model: MusicModel = {
    channels,
    strips: [{ id: 'song', label: 'Song', blocks: [] }],
    heldOf: () => null,
    noteOwner: (voice, t) => ownerAt(compiled, voice, t),
    blockLabel: (m) => m.type,
    place: () => undefined,
    rows: () => ({ rhythm: [], level: [], sound: [] }),
  };
  cache = { piece, compiled, model };
  return model;
}
