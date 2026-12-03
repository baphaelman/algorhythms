/**
 * The Music screen's edits: the model's pure edits (`src/app/music`) applied through the history
 * (one undo entry each), with the selection that follows them and an audition while stopped.
 */

import type { MomentId } from '../../../core/types';
import { edit } from '../../editor/history';
import { selectMusic, type MusicSel } from '../../music-selection';
import { usePlayer } from '../../store';
import { musicModel } from './model';

function model() {
  const { piece, compiled } = usePlayer.getState();
  return musicModel(piece, compiled);
}

function blockOf(id: MomentId) {
  for (const s of model().strips) {
    const i = s.blocks.findIndex((b) => b.ids.includes(id));
    if (i >= 0) return { strip: s, i, block: s.blocks[i]! };
  }
  return null;
}

export const musicActions = {
  /** The single part a moment's target names (null: the song, several parts). */
  partOf(id: MomentId): string | null {
    const m = usePlayer.getState().piece.moments.find((x) => x.id === id);
    const t = m?.target as { part?: unknown } | undefined;
    if (blockOf(id)?.strip.id === 'song') return null;
    return t && typeof t === 'object' && typeof t.part === 'string' ? t.part : null;
  },

  /** The next or previous block on the moment's strip. */
  neighbour(id: MomentId, d: -1 | 1): MomentId | null {
    const b = blockOf(id);
    if (!b) return null;
    const n = b.strip.blocks[b.i + d];
    return n ? (n.ids[0] ?? null) : null;
  },

  /**
   * Delete: a chord's note → one line fewer (the selection stays on the moment); a strip moment →
   * its block, the previous block selected; another moment → removed.
   */
  deleteSel(s: MusicSel): void {
    if (s?.kind === 'moment') {
      const b = blockOf(s.id);
      const ids = new Set(b ? b.block.ids : [s.id]);
      const prev = b ? b.strip.blocks[b.i - 1] : undefined;
      if (edit((p) => ({ ...p, moments: p.moments.filter((m) => !ids.has(m.id)) }), 'Remove')) {
        selectMusic(prev ? { kind: 'moment', id: prev.ids[0]! } : null);
      }
    }
  },
};
