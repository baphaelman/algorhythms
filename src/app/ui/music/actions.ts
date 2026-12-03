/**
 * The Music screen's edits: the model's pure edits (`src/app/music`) applied through the history
 * (one undo entry each; derived copies and drum pulses rewritten in the same entry), with the
 * selection that follows them and an audition of the result while stopped.
 */

import type { MomentId, Piece } from '../../../core/types';
import { auditionAfterEdit } from '../../audition';
import { edit } from '../../editor/history';
import {
  blockOf,
  chordLineFewer,
  deleteBlock,
  hasDerived,
  prepare,
  singlePart,
  stripOf,
  type Made,
  type Music,
} from '../../music';
import { selectMusic, type MusicSel } from '../../music-selection';
import { usePlayer } from '../../store';
import { musicModel } from './model';

/** The Music of the piece as it is now. */
export function currentMusic(): Music {
  const { piece, compiled } = usePlayer.getState();
  return musicModel(piece, compiled).mu;
}

const isMade = (r: Piece | Made): r is Made => 'id' in r && 'piece' in r && !('moments' in r);

/**
 * Applies a model edit as one undo entry. Returns the id the edit made ('' when it made none),
 * or null when nothing changed.
 */
export function musicEdit(label: string, f: (mu: Music) => Piece | Made): string | null {
  let made = '';
  const changed = edit((p) => {
    const { compiled } = usePlayer.getState();
    const r = f(musicModel(p, compiled).mu);
    let next = isMade(r) ? ((made = r.id), r.piece) : r;
    if (next === p || JSON.stringify(next) === JSON.stringify(p)) return p;
    if (hasDerived(next)) next = prepare(next).piece;
    return next;
  }, label);
  return changed ? made : null;
}

/** Plays moment `id`'s result once the edit has compiled (stopped only; the audition refuses while playing). */
export function hear(id: MomentId): void {
  auditionAfterEdit(id);
}

export const musicActions = {
  /** The single part a moment's target names (null: the Song strip, several parts). */
  partOf(id: MomentId): string | null {
    const mu = currentMusic();
    if (stripOf(mu, id)?.id === 'song') return null;
    const m = mu.piece.moments.find((x) => x.id === id);
    return m ? singlePart(mu.piece, m.target) : null;
  },

  /** The next or previous block on the moment's strip. */
  neighbour(id: MomentId, d: -1 | 1): MomentId | null {
    const mu = currentMusic();
    const s = stripOf(mu, id);
    const b = blockOf(mu, id);
    if (!s || !b) return null;
    const n = s.blocks[s.blocks.indexOf(b) + d];
    return n ? (n.ids[0] ?? null) : null;
  },

  /**
   * Delete: a chord's note → one line fewer (the selection goes to the moment); a strip moment →
   * its block, the previous block selected; another moment → removed.
   */
  deleteSel(s: MusicSel): void {
    if (!s) return;
    const mu = currentMusic();
    if (s.kind === 'note') {
      const m = mu.piece.moments.find((x) => x.id === s.id);
      if (m?.type === 'chord') {
        if (musicEdit('One line fewer', (x) => chordLineFewer(x, s.id)) !== null) {
          selectMusic({ kind: 'moment', id: s.id });
          hear(s.id);
        }
        return;
      }
      selectMusic({ kind: 'moment', id: s.id });
      return;
    }
    if (s.kind === 'moment') {
      const strip = stripOf(mu, s.id);
      const b = blockOf(mu, s.id);
      const prev = strip && b ? strip.blocks[strip.blocks.indexOf(b) - 1] : undefined;
      const ok = b
        ? musicEdit('Remove chord', (x) => deleteBlock(x, s.id))
        : musicEdit('Remove', (x) => ({
            ...x.piece,
            moments: x.piece.moments.filter((m) => m.id !== s.id),
          }));
      if (ok !== null) selectMusic(prev ? { kind: 'moment', id: prev.ids[0]! } : null);
    }
  },
};
