/**
 * The Music board without a mouse (PLAN §11.5): Tab focuses the board, the arrows move a cursor
 * (./nav.ts) drawn as a focus ring, Enter selects what it is on, Delete and Esc work on the
 * selection (./input.ts). The polite live region (`data-live-region`, ../../announce) reads where
 * the cursor goes and what each edit made.
 */

import { pitchAt } from '../../../core/query';
import type { Moment, MomentId } from '../../../core/types';
import { announce } from '../../announce';
import { barSec, hasTempo, keyAtT, pName } from '../../music';
import { selectMusic, setCam, useMusic, type MusicSel } from '../../music-selection';
import { currentTime, usePlayer } from '../../store';
import { B, X, redraw, stripOrder } from './board';
import { musicModel, type MusicModel } from './model';
import {
  cursorTime,
  firstCursor,
  moveCursor,
  type Cursor,
  type NavKey,
  type NavStrip,
} from './nav';

/** The cursor, and whether it shows (keyboard focus on the board). */
export const KB = { cursor: null as Cursor | null, shown: false };

function model(): MusicModel {
  const { piece, compiled } = usePlayer.getState();
  return musicModel(piece, compiled);
}

/** The strips in board order. */
export function navStrips(m: MusicModel): NavStrip[] {
  return stripOrder(m);
}

/** Where `t` is, in words: a bar with a tempo, else seconds. */
export function whereAt(t: number): string {
  const p = usePlayer.getState().piece;
  if (hasTempo(p)) return `bar ${Math.floor(t / barSec(p) + 1e-6) + 1}`;
  return `${(Math.round(t * 10) / 10).toFixed(1)} s`;
}

const WORD: Partial<Record<Moment['type'], string>> = {
  tune: 'Melody',
  pulse: 'Rhythm',
  walk: 'Wander',
  level: 'Volume',
  timbre: 'Sound change',
  key: 'Key',
};

/** A moment in words: "Chord E♭ at bar 34", "Melody at bar 2, Lead". */
export function describeMoment(id: MomentId): string | null {
  const m = model();
  const mo = m.mu.piece.moments.find((x) => x.id === id);
  if (!mo) return null;
  const strip = m.strips.find((s) => s.blocks.some((b) => b.ids.includes(id)));
  const block = strip?.blocks.find((b) => b.ids.includes(id));
  const t = block ? Math.max(block.a, block.at) : mo.at;
  const where = whereAt(t);
  if (block && strip) {
    const label = m.blockLabel(block.m, t);
    const what = block.m.type === 'chord' || block.m.type === 'progression' ? 'Chord ' : '';
    const on = strip.id === 'song' ? 'Song' : strip.label;
    return `${what}${label} at ${where}, ${on}`;
  }
  if (mo.label && m.place(id) === 'section') return `Section ${mo.label} at ${where}`;
  if (mo.type === 'level') return `Volume ${Math.round(mo.gain * 100)}% at ${where}`;
  if (mo.type === 'key') return `Key ${mo.key.tonic} ${mo.key.scale} at ${where}`;
  return `${WORD[mo.type] ?? mo.type} at ${where}`;
}

/** The cursor in words. */
export function describeCursor(cur: Cursor): string {
  if (cur.kind === 'block') return describeMoment(cur.id) ?? '';
  const { compiled, piece } = usePlayer.getState();
  const v = compiled.voices[cur.voice];
  const p = v ? pitchAt(v, cur.t) : null;
  const m = model();
  const ch = m.channels.find((c) => c.voices.includes(cur.voice));
  const name = ch?.name ?? piece.voices[cur.voice]?.name ?? 'A';
  const note = p === null ? 'silent' : pName(p, keyAtT(compiled, cur.t));
  return `${name} line, ${note} at ${whereAt(cur.t)}`;
}

/** The cursor that stands on `sel` (a strip moment or a note), else null. */
export function cursorOf(sel: MusicSel): Cursor | null {
  if (sel?.kind === 'note') return { kind: 'line', voice: sel.voice, t: sel.t };
  if (sel?.kind !== 'moment') return null;
  const strip = model().strips.find((s) => s.blocks.some((b) => b.ids.includes(sel.id)));
  return strip ? { kind: 'block', strip: strip.id, id: sel.id } : null;
}

/** Scrolls the zoomed board so the cursor's time shows. */
function reveal(cur: Cursor): void {
  const cam = useMusic.getState().cam;
  if (cam.fit) return;
  const t = cursorTime(navStrips(model()), cur);
  const x = X(t);
  if (x >= B.G + 8 && x <= B.W - 8) return;
  setCam({ ...cam, start: t - B.window * 0.2 });
}

function place(cur: Cursor | null): void {
  KB.cursor = cur;
  KB.shown = true;
  redraw();
  if (!cur) {
    announce('Nothing on the board yet');
    return;
  }
  reveal(cur);
  announce(describeCursor(cur));
}

/** The board took focus: the cursor starts on the selection, else the first block. */
export function boardFocused(keyboard: boolean): void {
  const m = model();
  const sel = cursorOf(useMusic.getState().sel);
  const start = firstCursor(
    navStrips(m),
    usePlayer.getState().compiled.voices,
    currentTime(),
    sel ?? KB.cursor,
  );
  KB.cursor = start;
  KB.shown = keyboard;
  redraw();
  if (keyboard) {
    if (start) reveal(start);
    announce(
      start ? `${describeCursor(start)}. Arrows move, Enter selects.` : 'Nothing on the board yet',
    );
  }
}

/** Selects what the cursor is on (and plays it while stopped). */
function selectCursor(cur: Cursor, hear: (sel: MusicSel, pitch?: number) => void): void {
  if (cur.kind === 'block') {
    const sel: MusicSel = { kind: 'moment', id: cur.id };
    selectMusic(sel);
    hear(sel);
    announce(`Selected ${describeMoment(cur.id) ?? ''}`);
    return;
  }
  const id = model().noteOwner(cur.voice, cur.t);
  if (!id) {
    announce('No moment holds this note');
    return;
  }
  const { compiled } = usePlayer.getState();
  const v = compiled.voices[cur.voice];
  const sel: MusicSel = { kind: 'note', voice: cur.voice, id, t: cur.t };
  selectMusic(sel);
  hear(sel, v ? (pitchAt(v, cur.t) ?? undefined) : undefined);
  announce(`Selected ${describeCursor(cur)}`);
}

const ARROWS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);

/**
 * An arrow or Enter while the board has focus; true when handled. `hear` plays a selection
 * (stopped only).
 */
export function boardKey(e: KeyboardEvent, hear: (sel: MusicSel, pitch?: number) => void): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  const m = model();
  const strips = navStrips(m);
  const voices = usePlayer.getState().compiled.voices;
  if (ARROWS.has(e.key)) {
    const cur =
      KB.cursor ?? firstCursor(strips, voices, currentTime(), cursorOf(useMusic.getState().sel));
    if (!cur) {
      place(null);
      return true;
    }
    place(KB.cursor && KB.shown ? moveCursor(strips, voices, cur, e.key as NavKey) : cur);
    return true;
  }
  if (e.key === 'Enter') {
    const cur = KB.cursor;
    if (!cur) return false;
    KB.shown = true;
    selectCursor(cur, hear);
    return true;
  }
  return false;
}

/** The selection moved (a click, Enter, Delete, undo): the cursor follows it. */
export function followSelection(): () => void {
  return useMusic.subscribe((s, prev) => {
    if (s.sel === prev.sel) return;
    const cur = cursorOf(s.sel);
    if (cur) KB.cursor = cur;
  });
}

/** An edit's words for the live region: what it made or left selected, else its label. */
const DELETED: Record<string, string> = {
  'Remove note': 'Deleted a note',
  'One line fewer': 'Deleted a note: one line fewer',
  'Remove chord': 'Deleted a chord',
  'Remove melody': 'Deleted a melody',
  'Remove copy': 'Deleted a copy',
  Remove: 'Deleted',
  'Delete span': 'Deleted the span',
  'Remove section': 'Removed the section',
};

/** Announces an edit: a deletion as such, else the moment it made or the selected one. */
export function announceEdit(label: string, made: string): void {
  const del = DELETED[label];
  if (del) {
    announce(del);
    return;
  }
  const sel = useMusic.getState().sel;
  const id = made || (sel?.kind === 'moment' || sel?.kind === 'note' ? sel.id : '');
  const what = id ? describeMoment(id) : null;
  announce(what ?? label);
}
