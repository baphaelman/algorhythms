/**
 * The Music screen's edits: the model's pure edits (`src/app/music`) applied through the history
 * (one undo entry each; derived copies and drum pulses rewritten in the same entry), with the
 * selection that follows them and an audition of the result while stopped.
 */

import type { MomentId, Piece } from '../../../core/types';
import { announce } from '../../announce';
import { auditionAfterEdit } from '../../audition';
import { beginGesture, cancelGesture, edit, endGesture, updateGesture } from '../../editor/history';
import {
  blockOf,
  chordLineFewer,
  barSec,
  beatSec,
  clearRange,
  copyMelodyNotes,
  copyRange,
  deleteBlock,
  deleteRange,
  derive,
  grewNotice,
  grownEnd,
  hasDerived,
  pasteRange,
  pastedSpan,
  prepare,
  removeMoment,
  removeNote,
  removeTune,
  repeatRange,
  insertRange,
  removeSection,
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
import { currentTime, seekTo, usePlayer } from '../../store';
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

/** The clipboard: a span (song or channel) or a melody's notes. */
let clip: Clip | null = null;

const num = (v: number): string => String(Math.round(v * 100) / 100);
/** A channel's name as the board shows it. */
function channelName(part: string): string {
  const { piece, compiled } = usePlayer.getState();
  return musicModel(piece, compiled).channels.find((c) => c.part === part)?.name ?? part;
}
/** "4 bars of 808", "1 bar of the song", "3.5 s of Pad". */
export function spanWords(a: number, b: number, part: string | null | undefined): string {
  const p = usePlayer.getState().piece;
  const bs = barSec(p);
  const n = bs ? (b - a) / bs : 0;
  const len = bs ? `${num(n)} bar${Math.abs(n - 1) < 1e-3 ? '' : 's'}` : `${num(b - a)} s`;
  return `${len} of ${typeof part === 'string' ? channelName(part) : 'the song'}`;
}
/** The song's length: "18 bars", or "24.5 s" without a tempo. */
function songLength(): string {
  const p = usePlayer.getState().piece;
  const e = p.end.at ?? 0;
  const bs = barSec(p);
  return bs ? `${Math.round(e / bs)} bars` : `${num(e)} s`;
}
/** Shows and announces what a span action did. */
function told(text: string): void {
  musicNotice(text);
  announce(text);
}

export const musicActions = {
  /**
   * Span actions on the song or one channel (`part`): Repeat (⌘D, writes over the bars after it),
   * Insert (Shift-⌘D, later moments move on), Copy (⌘C), Paste (⌘V, writes over the span), Delete
   * (later moments move back; on a channel it clears), Clear.
   */
  span(
    op: 'repeat' | 'insert' | 'copy' | 'paste' | 'delete' | 'clear',
    a: number,
    b: number,
    part: string | null = null,
  ): void {
    if (b - a < 0.01) return;
    if (op === 'copy') {
      clip = copyRange(currentMusic(), a, b, part);
      told(`Copied ${spanWords(a, b, part)}`);
      return;
    }
    if (op === 'paste') {
      const c = clip;
      if (!c) {
        musicNotice('Copy a span first (⌘C)');
        return;
      }
      const onto = c.part === null ? null : (part ?? c.part);
      if (musicEdit('Paste', (x) => pasteRange(x, a, b, c, onto)) !== null) {
        const [pa, pb] = pastedSpan(c, a, b);
        selectMusic({ kind: 'span', a: pa, b: pb, part: c.part === null ? null : onto });
        told(`Pasted ${spanWords(pa, pb, onto)}`);
      }
      return;
    }
    if (op === 'repeat' || op === 'insert') {
      const ins = op === 'insert';
      const f = ins ? insertRange : repeatRange;
      if (musicEdit(ins ? 'Insert repeat' : 'Repeat', (x) => f(x, a, b, part)) !== null) {
        selectMusic({ kind: 'span', a: b, b: b + (b - a), part });
        told(
          ins
            ? `Inserted ${spanWords(a, b, part)}; later bars moved on`
            : `Repeated ${spanWords(a, b, part)} over the bars after it`,
        );
      }
      return;
    }
    if (op === 'delete' && part === null) {
      const e0 = usePlayer.getState().piece.end.at;
      if (musicEdit('Delete span', (x) => deleteRange(x, a, b)) !== null) {
        selectMusic(null);
        const e1 = usePlayer.getState().piece.end.at;
        if (typeof e0 === 'number' && typeof e1 === 'number' && e1 < e0 - 1e-3) {
          told(`Deleted ${spanWords(a, b, null)}. Song now ${songLength()}`);
        }
      }
      return;
    }
    if (musicEdit('Clear span', (x) => clearRange(x, a, b, part)) !== null) {
      told(`Cleared ${spanWords(a, b, part)}`);
    }
  },

  /** ⌘C on a melody: its notes (the selected note only, when one is), for ⌘V at the playhead. */
  copyNotes(id: MomentId, note?: number): boolean {
    const c = copyMelodyNotes(currentMusic(), id, note);
    if (!c) return false;
    clip = c;
    const n = c.tunes[0]?.notes.length ?? 0;
    told(`Copied ${n} note${n === 1 ? '' : 's'} of ${channelName(c.part ?? '')}`);
    return true;
  },

  /**
   * ⌘V away from a span: copied notes land at the playhead (on the beat, with a tempo) on their
   * channel, and the playhead moves past them so the next ⌘V follows on. False: nothing to paste.
   */
  pasteAtPlayhead(): boolean {
    const c = clip;
    if (!c || c.kind !== 'notes' || c.part === null) {
      musicNotice(c ? 'Select a span on the ruler to paste it (⌘V)' : 'Copy something first (⌘C)');
      return false;
    }
    const p = usePlayer.getState().piece;
    const beat = beatSec(p);
    const t0 = currentTime();
    const t = beat ? Math.round(t0 / beat) * beat : t0;
    const part = c.part;
    if (musicEdit('Paste notes', (x) => pasteRange(x, t, t + c.len, c, part)) === null)
      return false;
    const mu = currentMusic();
    const m = mu.piece.moments.find(
      (x) =>
        x.type === 'tune' &&
        !x.copy &&
        singlePart(mu.piece, x.target) === part &&
        tuneNotes(mu.score, x).some(
          (n) => !n.rest && Math.abs(n.t0 - t - (c.tunes[0]?.notes[0]?.t0 ?? 0)) < 1e-3,
        ),
    );
    if (m) selectMusic({ kind: 'moment', id: m.id });
    if (usePlayer.getState().transport.status !== 'playing') seekTo(t + c.len);
    const n = c.tunes[0]?.notes.length ?? 0;
    told(`Pasted ${n} note${n === 1 ? '' : 's'} on ${channelName(part)}`);
    return true;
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
    if (s.kind === 'section') {
      if (musicEdit('Remove section', (x) => removeSection(x, s.at)) !== null) selectMusic(null);
      return;
    }
    const mu = currentMusic();
    if (s.kind === 'span') {
      musicActions.span('delete', s.a, s.b, s.part ?? null);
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
