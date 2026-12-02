/**
 * Shared helpers for the compiler tests: piece builders and score checks.
 */
import { FADES_CLASSIC } from '../../../src/core/compiler/fades';
import { newPiece } from '../../../src/core/defaults';
import { startChord } from '../../../src/core/migrations';
import { evalSegment } from '../../../src/core/segment';
import { pitchAt, stackAt } from '../../../src/core/query';
import type {
  CompiledScore,
  CompiledVoice,
  Moment,
  Piece,
  Pitch,
  Segment,
} from '../../../src/core/types';

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
/** A moment without its id (filled in by `piece`). */
export type MomentInput = DistributiveOmit<Moment, 'id'> & { id?: string };

/**
 * The moments of `p` behind an opening that sounds `start` from t = 0 (schema v2: the chord a v1
 * `start` migrates to, `startChord`); any earlier opening (`start…` id) is replaced. Pitches go
 * to the first pool voices in order.
 */
export function withStart(
  p: Piece,
  start: readonly Pitch[] | readonly { voice: string; pitch: Pitch }[],
  moments: readonly Moment[] = p.moments,
): Moment[] {
  const list = start.map((s, i) =>
    typeof s === 'number' ? { voice: p.voices[i].id, pitch: s } : s,
  );
  const rest = moments.filter((m) => !(m.at === 0 && /^start\d+$/.test(m.id)));
  const ids = new Set(rest.map((m) => m.id));
  const c = startChord(
    p.voices.map((v) => v.id),
    list,
    ids,
  );
  return c ? [c, ...rest] : rest;
}

/**
 * A piece with `pool` voices (range 36..96), the given start pitches and moments. Fades are the
 * classic (pre-M13) ones unless `fades` is given (`{}`: the defaults), so tests about other
 * behaviour keep their timings.
 */
export function piece(opts: {
  seed?: number;
  pool?: number;
  start?: Pitch[];
  moments?: MomentInput[];
  glide?: Partial<Piece['defaults']['glide']>;
  end?: Piece['end'];
  range?: [Pitch, Pitch];
  key?: Piece['key'];
  fades?: Piece['defaults']['fades'];
}): Piece {
  const p = newPiece({ seed: opts.seed ?? 2611, poolSize: opts.pool ?? 12 });
  for (const v of p.voices) v.range = opts.range ?? [36, 96];
  p.moments = withStart(
    p,
    opts.start ?? [57],
    (opts.moments ?? []).map((m, i) => ({ ...m, id: m.id ?? `m${i}` }) as Moment),
  );
  if (opts.glide) p.defaults.glide = { ...p.defaults.glide, ...opts.glide };
  p.defaults.fades = { ...(opts.fades ?? FADES_CLASSIC) };
  if (opts.end) p.end = opts.end;
  if (opts.key) p.key = opts.key;
  return p;
}

/** Voices with at least one life. */
export function soundingVoices(score: CompiledScore): CompiledVoice[] {
  return score.voices.filter((v) => v.lives.length > 0);
}

/** Pitch of every voice at t (null when silent). */
export function pitchesAt(score: CompiledScore, t: number): (Pitch | null)[] {
  return score.voices.map((v) => pitchAt(v, t));
}

/** Segments of a voice inside one life (by born time). */
export function lifeSegments(v: CompiledVoice, lifeIndex: number): Segment[] {
  const life = v.lives[lifeIndex];
  const end = life.died ?? Infinity;
  return v.segments.filter((s) => s.t0 >= life.born && s.t1 <= end);
}

/** Final pitch of a voice (at its last segment's end). */
export function finalPitch(v: CompiledVoice): Pitch {
  const s = v.segments[v.segments.length - 1];
  return evalSegment(s, s.t1);
}

/** Sorted final pitches of all voices alive at time t. */
export function chordAt(score: CompiledScore, t: number): Pitch[] {
  return pitchesAt(score, t)
    .filter((p): p is number => p !== null)
    .sort((a, b) => a - b);
}

/** Weight of a voice at t (revision 8; 1 without a weight timeline). */
export function weightAt(v: CompiledScore['voices'][number], t: number): number {
  let w = 1;
  for (const c of v.weight ?? []) {
    if (c.t > t) break;
    const u = c.over > 0 ? (t - c.t) / c.over : 1;
    w = u >= 1 ? c.w : w + (c.w - w) * u;
  }
  return w;
}

/**
 * Sorted pitches at t with each line repeated by the voices it stands for (`stack`, revision 8
 * "Distinct notes").
 */
export function stackedChordAt(score: CompiledScore, t: number): Pitch[] {
  const out: Pitch[] = [];
  const ps = pitchesAt(score, t);
  score.voices.forEach((v, i) => {
    const p = ps[i];
    if (p === null) return;
    for (let j = stackAt(v, t); j > 0; j--) out.push(p);
  });
  return out.sort((a, b) => a - b);
}
