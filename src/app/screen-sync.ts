/**
 * What the three screens share beyond the transport (phase 2): the selected channel (Music's
 * channel ↔ the poster's layer ↔ the video preview's highlight) and the selected section (a time
 * on the timeline's Sections row). The range is the piece's loop region (`store.loopRegion`).
 * Session state, outside undo and the piece.
 */

import { create } from 'zustand';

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
