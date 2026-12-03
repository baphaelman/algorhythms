/**
 * The Music screen's view state (phase 2, prototype v9): what is selected, which channel is
 * focused, the board's zoom, Hz on the guides and whether the panel shows. React reads it for the
 * panel and the channel list; the board's animation loop reads `useMusic.getState()` directly.
 *
 * The selection is richer than the history's moment ids (a note on a line, a channel, a span), so
 * it lives here; a moment or note selection is mirrored into `useEditor`'s selection so undo and
 * redo keep it, and an undo that changes that selection comes back here as a moment.
 */

import { create } from 'zustand';
import type { MomentId } from '../core/types';
import { select as selectIds, useEditor } from './editor/history';
import { onLoadPiece, usePlayer } from './store';

export type MusicSel =
  | null
  | { kind: 'channel'; part: string }
  /** A point on a line: `voice` (pool index) at `t`, owned by moment `id`. */
  | { kind: 'note'; voice: number; id: MomentId; t: number }
  | { kind: 'moment'; id: MomentId }
  | { kind: 'span'; a: number; b: number };

export interface MusicCam {
  start: number;
  window: number;
  /** The whole song fits the board (zoom FIT). */
  fit: boolean;
}

export interface MusicState {
  sel: MusicSel;
  /** The channel whose strip opens and whose rows show under the score (null: the first). */
  focus: string | null;
  cam: MusicCam;
  /** Hz on the score's octave guides (off by default; remembered for the session). */
  hz: boolean;
  /** The panel shows (`\` toggles). */
  panel: boolean;
}

const HZ_KEY = 'algorhythms.music.hz';
function storedHz(): boolean {
  try {
    return sessionStorage.getItem(HZ_KEY) === '1';
  } catch {
    return false;
  }
}

export const useMusic = create<MusicState>()(() => ({
  sel: null,
  focus: null,
  cam: { start: 0, window: 30, fit: true },
  hz: storedHz(),
  panel: true,
}));

/** The single part a moment's target names, or null (all, several parts, odd selectors). */
function partOf(id: MomentId): string | null {
  const m = usePlayer.getState().piece.moments.find((x) => x.id === id);
  const t = m?.target as { part?: unknown; parts?: unknown } | undefined;
  if (t && typeof t === 'object') {
    if (typeof t.part === 'string') return t.part;
    if (Array.isArray(t.parts) && t.parts.length === 1 && typeof t.parts[0] === 'string') {
      return t.parts[0];
    }
  }
  return null;
}

/** Selects; a channel, or a moment or note on one channel, focuses that channel. */
export function selectMusic(sel: MusicSel): void {
  let focus = useMusic.getState().focus;
  if (sel?.kind === 'channel') focus = sel.part;
  if (sel?.kind === 'moment' || sel?.kind === 'note') focus = partOf(sel.id) ?? focus;
  useMusic.setState({ sel, focus });
  const ids = sel?.kind === 'moment' || sel?.kind === 'note' ? [sel.id] : [];
  mirroring = true;
  selectIds(ids);
  mirroring = false;
}

export function setFocus(part: string | null): void {
  useMusic.setState({ focus: part });
}

export function setHz(on: boolean): void {
  useMusic.setState({ hz: on });
  try {
    sessionStorage.setItem(HZ_KEY, on ? '1' : '0');
  } catch {
    /* private mode: session only */
  }
}

export function togglePanel(): void {
  useMusic.setState((s) => ({ panel: !s.panel }));
}

export function setCam(cam: MusicCam): void {
  useMusic.setState({ cam });
}

let mirroring = false;

// Undo and redo restore the history's selection: a moment that is no longer the selected one
// comes back here as that moment; a selection the piece lost clears.
useEditor.subscribe((s, prev) => {
  if (mirroring || s.selection === prev.selection) return;
  const cur = useMusic.getState().sel;
  const id = s.selection.at(-1);
  const curId = cur?.kind === 'moment' || cur?.kind === 'note' ? cur.id : undefined;
  if (id === curId) return;
  if (id !== undefined) useMusic.setState({ sel: { kind: 'moment', id } });
  else if (curId !== undefined) useMusic.setState({ sel: null });
});

// A channel that is gone (renamed, removed, undone) is no longer selected or focused.
usePlayer.subscribe((s, prev) => {
  if (s.piece === prev.piece) return;
  const { sel, focus } = useMusic.getState();
  const parts = new Set(s.piece.voices.map((v) => v.part ?? ''));
  const patch: Partial<MusicState> = {};
  if (sel?.kind === 'channel' && !parts.has(sel.part)) patch.sel = null;
  if (
    (sel?.kind === 'moment' || sel?.kind === 'note') &&
    !s.piece.moments.some((m) => m.id === sel.id)
  ) {
    patch.sel = null;
  }
  if (focus !== null && !parts.has(focus)) patch.focus = null;
  if (Object.keys(patch).length) useMusic.setState(patch);
});

onLoadPiece(() => {
  useMusic.setState({ sel: null, focus: null, cam: { start: 0, window: 30, fit: true } });
});
