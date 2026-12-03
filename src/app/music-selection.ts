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
import { selectChannel, selectSection, useScreenSync } from './screen-sync';
import { openWindow } from './music-window';
import { currentTime, onLoadPiece, storeWindow, usePlayer } from './store';

export type MusicSel =
  | null
  | { kind: 'channel'; part: string }
  /** A point on a line: `voice` (pool index) at `t`, owned by moment `id`. */
  | { kind: 'note'; voice: number; id: MomentId; t: number }
  /** A moment; on a melody, `note` is the selected note's index (its handle). */
  | { kind: 'moment'; id: MomentId; note?: number }
  /** A ruler range; `part`: the channel its Repeat, Copy and Paste act on (absent: the song). */
  | { kind: 'span'; a: number; b: number; part?: string | null }
  /**
   * Bars `a`…`b` (0-based) on a drum channel's BEAT row, or (`pulse`) of a grid pulse's bars on
   * the Rhythm row, counted from the pulse's start.
   */
  | { kind: 'beat'; part: string; a: number; b: number; pulse?: MomentId }
  /** A section on the Sections band, by its time (L2). */
  | { kind: 'section'; at: number };

/** The board's tool: Select, or Draw (melodies, D). */
export type MusicTool = 'select' | 'draw';

export interface MusicCam {
  start: number;
  window: number;
  /** The whole song fits the board (zoom FIT). */
  fit: boolean;
  /** The window FIT goes back to when pressed again (J1); absent: the widest step under the song. */
  last?: number;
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
  tool: MusicTool;
  /** The channel Draw writes on (null: the focused channel's, or the first melody channel). */
  drawPart: string | null;
  /** Draw's note length: beats with a tempo, else half-seconds. */
  drawLen: number;
  /**
   * The score's pitch window [low, high] after a vertical pan (null: the lines that sound, and in
   * Draw the drawn channel's range too). ⌘0 and opening a piece go back to null.
   */
  pitchView: [number, number] | null;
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
  cam: openCam(),
  hz: storedHz(),
  panel: true,
  tool: 'select',
  drawPart: null,
  drawLen: 1,
  pitchView: null,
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
  if (sel?.kind === 'channel' || sel?.kind === 'beat') focus = sel.part;
  if (sel?.kind === 'moment' || sel?.kind === 'note') focus = partOf(sel.id) ?? focus;
  const prev = useMusic.getState().sel;
  useMusic.setState({ sel, focus });
  // the shared selected channel (Poster's layer, Video's highlight)
  syncing = true;
  selectChannel(sel?.kind === 'channel' ? sel.part : sel && sel.kind !== 'section' ? focus : null);
  // a section picked on the band is the shared selected section; picking anything else clears it
  if (sel?.kind === 'section') selectSection(sel.at);
  else if (prev?.kind === 'section') selectSection(null);
  syncing = false;
  const ids = sel?.kind === 'moment' || sel?.kind === 'note' ? [sel.id] : [];
  mirroring = true;
  selectIds(ids);
  mirroring = false;
}

export function setTool(tool: MusicTool): void {
  useMusic.setState({ tool });
}

export function setDraw(patch: { drawPart?: string | null; drawLen?: number }): void {
  useMusic.setState(patch);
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

export function setPitchView(pitchView: [number, number] | null): void {
  useMusic.setState({ pitchView });
}

let mirroring = false;
let syncing = false;

// A channel selected on another screen (a poster layer) selects it here.
useScreenSync.subscribe((s, prev) => {
  if (syncing || s.channel === prev.channel) return;
  const cur = useMusic.getState().sel;
  if (s.channel === null) {
    if (cur?.kind === 'channel') useMusic.setState({ sel: null });
    return;
  }
  if (cur?.kind === 'channel' && cur.part === s.channel) return;
  useMusic.setState({ sel: { kind: 'channel', part: s.channel }, focus: s.channel });
});

// Undo and redo restore the history's selection: a moment that is no longer the selected one
// comes back here as that moment; a selection the piece lost clears.
useEditor.subscribe((s, prev) => {
  if (mirroring || s.selection === prev.selection) return;
  const cur = useMusic.getState().sel;
  const id = s.selection.at(-1);
  const curId = cur?.kind === 'moment' || cur?.kind === 'note' ? cur.id : undefined;
  if (id === curId) return;
  if (id !== undefined) {
    useMusic.setState({
      sel: { kind: 'moment', id },
      focus: partOf(id) ?? useMusic.getState().focus,
    });
  } else if (curId !== undefined) useMusic.setState({ sel: null });
});

// A channel that is gone (renamed, removed, undone) is no longer selected or focused.
usePlayer.subscribe((s, prev) => {
  if (s.piece === prev.piece) return;
  const { sel, focus } = useMusic.getState();
  const parts = new Set(s.piece.voices.map((v) => v.part ?? ''));
  const patch: Partial<MusicState> = {};
  if ((sel?.kind === 'channel' || sel?.kind === 'beat') && !parts.has(sel.part)) patch.sel = null;
  if (sel?.kind === 'span' && typeof sel.part === 'string' && !parts.has(sel.part)) {
    patch.sel = { ...sel, part: null };
  }
  if (
    sel?.kind === 'beat' &&
    sel.pulse !== undefined &&
    !s.piece.moments.some((m) => m.id === sel.pulse && m.type === 'pulse' && m.beat)
  ) {
    patch.sel = null;
  }
  if (
    (sel?.kind === 'moment' || sel?.kind === 'note') &&
    !s.piece.moments.some((m) => m.id === sel.id)
  ) {
    patch.sel = null;
  }
  if (focus !== null && !parts.has(focus)) patch.focus = null;
  if (Object.keys(patch).length) useMusic.setState(patch);
});

/** The board's axis length for the open piece: the score, or the song's end when later. */
function songAxis(): number {
  const { piece, compiled } = usePlayer.getState();
  return Math.max(compiled.duration, piece.end.at ?? 0, 1e-6);
}

/**
 * The camera a piece opens with (J1): its window (`music-window.ts openWindow`), at the page that
 * holds the playhead; whole (FIT) when the song fits the window.
 */
export function openCam(): MusicCam {
  const { piece } = usePlayer.getState();
  const D = songAxis();
  const { window, fit } = openWindow(piece, D);
  if (fit) return { start: 0, window, fit: true };
  const t = currentTime();
  return { start: Math.max(0, Math.floor(t / window) * window), window, fit: false, last: window };
}

/** Re-opens the board's window by the open rule (Compose's finished piece). */
export function resetCam(): void {
  useMusic.setState({ cam: openCam() });
}

// The window is the piece's (`view.window`, out of undo): written a moment after it settles.
// FIT stores the whole song's length, so the piece reopens whole.
let windowTimer: ReturnType<typeof setTimeout> | null = null;
let loading = false;
useMusic.subscribe((s, prev) => {
  if (loading || (s.cam.fit === prev.cam.fit && s.cam.window === prev.cam.window)) return;
  if (windowTimer !== null) clearTimeout(windowTimer);
  windowTimer = setTimeout(() => {
    windowTimer = null;
    const c = useMusic.getState().cam;
    storeWindow(c.fit ? songAxis() : c.window);
  }, 400);
});

onLoadPiece(() => {
  if (windowTimer !== null) clearTimeout(windowTimer);
  windowTimer = null;
  loading = true;
  useMusic.setState({
    sel: null,
    focus: null,
    cam: openCam(),
    tool: 'select',
    drawPart: null,
    pitchView: null,
  });
  loading = false;
});
