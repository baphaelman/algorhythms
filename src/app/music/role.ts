// A channel's role (S5): groove channels define the beat, melodic channels play on it. Derived,
// never stored, so old pieces keep their sound; only new melodies take the role's glide default.
import type { Glide, Piece } from '../../core/types';
import { partVoices } from './context';

export type ChannelRole = 'groove' | 'melodic';

/** Names that mark a bass or drum sound (part, voice or timbre name). */
const GROOVE_NAME = /bass|\bsub\b|808|kick|drum|snare|hats?\b/i;
/** A channel whose whole range sits at or below G3 is a bass. */
export const GROOVE_TOP = 55;

/**
 * Groove: a drum line, a part, voice or timbre named like a bass or drum (bass, sub, 808, kick…),
 * or a channel whose range tops out at G3 (55) or lower. Melodic: everything else.
 */
export function channelRole(p: Piece, part: string): ChannelRole {
  const vs = partVoices(p, part);
  if (!vs.length) return 'melodic';
  if (GROOVE_NAME.test(part)) return 'groove';
  for (const v of vs) {
    if (v.drum || GROOVE_NAME.test(v.name ?? '') || GROOVE_NAME.test(v.timbre)) return 'groove';
  }
  return Math.max(...vs.map((v) => v.range[1])) <= GROOVE_TOP ? 'groove' : 'melodic';
}

/** A new melody's glide on `part`: a groove channel's notes land on the beat. */
export function newTuneGlide(p: Piece, part: string): Partial<Glide> | undefined {
  return channelRole(p, part) === 'groove' ? { land: true } : undefined;
}
