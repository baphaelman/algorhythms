/**
 * The Music screen's edits: the model's pure edits (`src/app/music`) applied through the history
 * (one undo entry each; derived copies and drum pulses rewritten in the same entry), with the
 * selection that follows them and an audition of the result while stopped.
 */

import type { MomentId, Piece } from '../../../core/types';
import { auditionAfterEdit } from '../../audition';
import { beginGesture, cancelGesture, edit, endGesture, updateGesture } from '../../editor/history';
import {
  blockOf,
  chordLineFewer,
  clearRange,
  copyRange,
  deleteBlock,
  deleteRange,
  derive,
  grewNotice,
  grownEnd,
  hasDerived,
  pasteRange,
  prepare,
  removeMoment,
  removeNote,
  removeTune,
  repeatRange,
  singlePart,
  stepNote,
  stripOf,
  tuneNotes,
  useBeat,
  type Clip,
  type Made,
  type Music,
} from '../../music';
import { musicNotice } from './Hints';
import { announceEdit } from './keyboard';
import { selectMusic, type MusicSel } from '../../music-selection';
import { usePlayer } from '../../store';
import { musicModel } from './model';

/** The Music of the piece as it is now. */
export function currentMusic(): Music {
  const { piece, compiled } = usePlayer.getState();
  return musicModel(piece, compiled).mu;
}

const isMade = (r: Piece | Made): r is Made => 'id' in r && 'piece' in r && !('moments' in r);

/** Derived copies and drum pulses rewritten (copies need a compile; drums alone don't). */
function derived(p: Piece): Piece {
  if (!hasDerived(p)) return p;
  return p.moments.some((m) => m.type === 'tune' && m.copy) ? prepare(p).piece : derive(p);
}

/**
 * Applies a model edit as one undo entry. Returns the id the edit made ('' when it made none),
 * or null when nothing changed.
 */
export function musicEdit(label: string, f: (mu: Music) => Piece | Made): string | null {
  let made = '';
  let before: Piece | null = null;
  const changed = edit((p) => {
    const { compiled } = usePlayer.getState();
    const r = f(musicModel(p, compiled).mu);
    let next = isMade(r) ? ((made = r.id), r.piece) : r;
    if (next === p || JSON.stringify(next) === JSON.stringify(p)) return p;
    before = p;
    next = derived(next);
    return next;
  }, label);
  if (changed) {
    announceEdit(label, made);
    if (before) noticeGrowth(before);
  }
  return changed ? made : null;
}

/**
 * The hint line says so when history grew the song past `before`'s end (a moment now starts at
 * or past it; `followContent`). An edit that set the length itself says nothing.
 */
function noticeGrowth(before: Piece, setsEnd = false): void {
  const now = usePlayer.getState().piece;
  if (setsEnd || grownEnd(before, { ...now, end: before.end }) === null) return;
  if ((now.end.at ?? 0) > (before.end.at ?? Infinity)) musicNotice(grewNotice(now));
}

/**
 * A drag as one undo entry: `update` applies a model edit to the piece as it was when the drag
 * began (each call replaces the last); `end` records it, `cancel` puts the piece back.
 */
export function musicDrag(label: string): {
  update: (f: (mu: Music) => Piece | Made) => void;
  end: () => void;
  cancel: () => void;
} {
  const mu0 = currentMusic();
  let setsEnd = false;
  beginGesture(label);
  return {
    update: (f) => {
      const r = f(mu0);
      let next = isMade(r) ? r.piece : r;
      setsEnd = next.end.at !== mu0.piece.end.at;
      next = derived(next);
      updateGesture(() => next);
    },
    end: () => {
      endGesture();
      announceEdit(label, '');
      noticeGrowth(mu0.piece, setsEnd);
    },
    cancel: cancelGesture,
  };
}

/** Plays moment `id`'s result once the edit has compiled (stopped only; the audition refuses while playing). */
export function hear(id: MomentId): void {
  auditionAfterEdit(id);
}

/** The span clipboard (Copy, then Paste on another span). */
let clip: Clip | null = null;

export const musicActions = {
  /** Span actions: Repeat (⌘D), Copy (⌘C), Paste (⌘V), Delete (later moments move back), Clear. */
  span(op: 'repeat' | 'copy' | 'paste' | 'delete' | 'clear', a: number, b: number): void {
    if (op === 'copy') {
      clip = copyRange(currentMusic(), a, b);
      musicNotice(`Copied ${clip.moments.length} moment${clip.moments.length === 1 ? '' : 's'}`);
      return;
    }
    if (op === 'paste') {
      const c = clip;
      if (!c) {
        musicNotice('Copy a span first (⌘C)');
        return;
      }
      if (musicEdit('Paste', (x) => pasteRange(x, a, b, c)) !== null) {
        selectMusic({ kind: 'span', a, b: a + c.len });
      }
      return;
    }
    if (op === 'repeat') {
      if (musicEdit('Repeat', (x) => repeatRange(x, a, b)) !== null) {
        selectMusic({ kind: 'span', a: b, b: b + (b - a) });
      }
      return;
    }
    if (op === 'delete') {
      if (musicEdit('Delete span', (x) => deleteRange(x, a, b)) !== null) selectMusic(null);
      return;
    }
    musicEdit('Clear span', (x) => clearRange(x, a, b));
  },

  /** A melody note up or down a step in the key (Shift: an octave). */
  stepTuneNote(id: MomentId, i: number, d: 1 | -1, octave: boolean): void {
    musicEdit('Note', (x) => stepNote(x, id, i, d, octave ? d : 0));
  },

  /** The next or previous sounding note of a melody (null: not a melody). */
  tuneNeighbour(id: MomentId, note: number | undefined, d: -1 | 1): number | null {
    const mu = currentMusic();
    const m = mu.piece.moments.find((x) => x.id === id);
    if (m?.type !== 'tune') return null;
    const ns = tuneNotes(mu.score, m)
      .filter((n) => !n.rest)
      .map((n) => n.i);
    if (!ns.length) return null;
    const cur = note === undefined ? -1 : ns.indexOf(note);
    const j = cur < 0 ? (d > 0 ? 0 : ns.length - 1) : Math.max(0, Math.min(ns.length - 1, cur + d));
    return ns[j]!;
  },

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
    if (s.kind === 'span') {
      musicActions.span('delete', s.a, s.b);
      return;
    }
    if (s.kind === 'beat') {
      musicEdit('No beat', (x) => useBeat(x, { part: s.part, pulse: s.pulse }, s.a, s.b, null));
      return;
    }
    if (s.kind === 'moment') {
      const m = mu.piece.moments.find((x) => x.id === s.id);
      if (m?.type === 'tune') {
        if (s.note !== undefined && !m.copy) {
          if (musicEdit('Remove note', (x) => removeNote(x, s.id, s.note!)) !== null) {
            const still = currentMusic().piece.moments.some((x) => x.id === s.id);
            selectMusic(still ? { kind: 'moment', id: s.id } : null);
          }
          return;
        }
        if (
          musicEdit(m.copy ? 'Remove copy' : 'Remove melody', (x) => removeTune(x, s.id)) !== null
        ) {
          const part = singlePart(mu.piece, m.target);
          selectMusic(part !== null ? { kind: 'channel', part } : null);
        }
        return;
      }
      if (m && mu.model.place.get(m.id) === 'other') {
        musicNotice('This editor can’t remove it yet');
        return;
      }
      if (m && !blockOf(mu, s.id)) {
        if (musicEdit('Remove', (x) => removeMoment(x, s.id)) !== null) {
          const part = singlePart(mu.piece, m.target);
          selectMusic(part !== null ? { kind: 'channel', part } : null);
        }
        return;
      }
    }
    if (s.kind === 'note') {
      const m = mu.piece.moments.find((x) => x.id === s.id);
      if (m?.type === 'tune' && !m.copy) {
        const n = tuneNotes(mu.score, m).find((x) => !x.rest && s.t >= x.t0 - 1e-6 && s.t < x.t1);
        if (n && musicEdit('Remove note', (x) => removeNote(x, s.id, n.i)) !== null) {
          selectMusic(null);
        }
        return;
      }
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

let slider: { key: string; drag: ReturnType<typeof musicDrag> } | null = null;
/**
 * A slider's edits as one undo entry per drag: `onInput` (while dragging) shows the change, and
 * `onChange` (release, or a typed value) records it. `key` names the slider and its target.
 */
export function sliderEdit(
  key: string,
  label: string,
  f: (mu: Music, v: number) => Piece | Made,
): { onInput: (v: number) => void; onChange: (v: number) => void } {
  return {
    onInput: (v) => {
      if (slider?.key !== key) {
        slider?.drag.end();
        slider = { key, drag: musicDrag(label) };
      }
      slider.drag.update((mu) => f(mu, v));
    },
    onChange: (v) => {
      if (slider?.key === key) {
        slider.drag.update((mu) => f(mu, v));
        slider.drag.end();
        slider = null;
        return;
      }
      musicEdit(label, (mu) => f(mu, v));
    },
  };
}
