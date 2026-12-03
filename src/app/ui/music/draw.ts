/** Draw (D): the channel it writes on and its note lengths. */

import { useMusic } from '../../music-selection';
import { usePlayer } from '../../store';
import { musicModel } from './model';

/** Draw's note lengths (keys 1–5): beats with a tempo, else half-seconds. */
export const DRAW_LENS: [number, string][] = [
  [0.25, '¼'],
  [0.5, '½'],
  [1, '1'],
  [2, '2'],
  [4, '4'],
];

/** The channel Draw writes on: the chosen one, else the focused (not drums), else a melody channel. */
export function drawChannel(): string | null {
  const { piece, compiled } = usePlayer.getState();
  const m = musicModel(piece, compiled);
  const chs = m.channels.filter((c) => !c.drum);
  const { drawPart, focus } = useMusic.getState();
  if (drawPart !== null && chs.some((c) => c.part === drawPart)) return drawPart;
  if (focus !== null && chs.some((c) => c.part === focus)) return focus;
  return (chs.find((c) => c.melody) ?? chs[0])?.part ?? null;
}
