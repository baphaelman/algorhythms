/**
 * What the three screens share beyond the transport (phase 2): the selected channel (Music's
 * channel ↔ the poster's layer ↔ the video preview's highlight) and the selected section (a time
 * on the timeline's Sections row). The range is the piece's loop region (`store.loopRegion`).
 * Session state, outside undo and the piece.
 *
 * Wired: Poster (a channel's or line's layer ↔ `channel`, PosterWorkspace), Video (its Channels
 * column writes `channel`; the preview lights it, VideoPreview). Music (D): on selecting a channel
 * (or a note / moment whose owner is one) call `selectChannel(part)`, and subscribe to
 * `useScreenSync` to focus the channel another screen selected.
 */

import { create } from 'zustand';
import type { Piece } from '../core/types';

export const useScreenSync = create<{
  /** The selected channel (a part name; '' = lines without a part), or null. */
  channel: string | null;
  /** The selected section's time, or null. */
  section: number | null;
}>()(() => ({ channel: null, section: null }));

/** Selects a channel on every screen (null clears it). */
export function selectChannel(part: string | null): void {
  if (useScreenSync.getState().channel !== part) useScreenSync.setState({ channel: part });
}

/** Selects the section at time `t` on every screen's timeline (null clears it). */
export function selectSection(t: number | null): void {
  if (useScreenSync.getState().section !== t) useScreenSync.setState({ section: t });
}

/** The channel of a poster layer id (`part:<name>`; a line layer's part comes from `partOf`). */
export function layerChannel(
  id: string,
  partOf: (lineId: string) => string | undefined,
): string | null {
  if (id.startsWith('part:')) return id.slice(5);
  if (id.startsWith('line:')) return partOf(id.slice(5)) ?? '';
  return null;
}

/** The pool indices of a channel's lines (null or no lines: undefined, nothing lit). */
export function channelVoices(
  piece: Pick<Piece, 'voices'>,
  channel: string | null,
): ReadonlySet<number> | undefined {
  if (channel === null) return undefined;
  const out = new Set<number>();
  piece.voices.forEach((v, i) => {
    if ((v.part ?? '') === channel) out.add(i);
  });
  return out.size > 0 ? out : undefined;
}

/** The channel a poster selection stands for (a channel's or a line's layer), else undefined. */
export function selectionChannel(
  sel: { kind: string; id?: string } | null,
  piece: Pick<Piece, 'voices'>,
): string | null | undefined {
  if (!sel || sel.kind !== 'layer' || !sel.id) return undefined;
  return layerChannel(sel.id, (id) => piece.voices.find((v) => v.id === id)?.part ?? '');
}
