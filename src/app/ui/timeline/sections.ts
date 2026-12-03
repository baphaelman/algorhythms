/**
 * Sections on the timeline: the Music model's (`src/app/music/sections.ts`), one implementation.
 * `sectionEdit` runs one of its edits on the current piece and hands back the same piece when
 * nothing changed, so `edit()` records no empty undo entry. Pure.
 */

import { canonicalPiece } from '../../../core/canonical';
import type { CompiledScore, Moment, Piece } from '../../../core/types';
import { musicOf, type Music } from '../../music';
import type { Tempo } from './layout';

export {
  moveSection,
  nameSection,
  removeSection,
  sectionsOf,
  snapSection,
  type Section,
} from '../../music';

/** A moment the editor added only to carry a section name. */
export const isMarker = (m: Moment): boolean => m.type === 'shift' && !!m.section;

/** Runs a Music section edit on `p`; `p` itself when the moments come out the same. */
export function sectionEdit(p: Piece, score: CompiledScore, fn: (mu: Music) => Piece): Piece {
  const q = fn(musicOf(p, score));
  return JSON.stringify(q.moments) === JSON.stringify(canonicalPiece(p).moments) ? p : q;
}

/** The piece's tempo grid, or null. */
export function tempoOf(piece: Piece): Tempo | null {
  const bpm = piece.view.gridBpm;
  return bpm && bpm > 0 ? { bpm, meter: piece.view.meter ?? 4 } : null;
}
