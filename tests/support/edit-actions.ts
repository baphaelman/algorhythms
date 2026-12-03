/**
 * Test helpers: the old editor's moment edits (deleted at the phase 2 cut-over) as one undo entry
 * each, through the app's history.
 */

import { compile } from '../../src/core/compiler/compile';
import type { MomentId, MomentType, Seconds } from '../../src/core/types';
import { edit, select } from '../../src/app/editor/history';
import {
  copyMoments,
  insertMoments,
  moveMomentsBy,
  newMomentIds,
  patchMoment,
  removeMoments,
  type MomentPatch,
} from '../../src/app/editor/ops';
import { PIECE_KEY_ID } from '../../src/app/editor/piece-key';
import { usePlayer } from '../../src/app/store';
import { addTimeIn, defaultMoment } from './new-moment';

/**
 * Adds a default moment of `type` at `at` (the first moment goes at 0), selects it and returns
 * its id. A key at 0 selects the piece key instead.
 */
export function addMoment(type: MomentType, at: Seconds): MomentId {
  const piece = usePlayer.getState().piece;
  const t = Math.max(0, addTimeIn(piece, at));
  if (type === 'key' && t === 0) {
    select([PIECE_KEY_ID]);
    return PIECE_KEY_ID;
  }
  const [id] = newMomentIds(piece, 1);
  const m = defaultMoment(type, t, id!, piece, compile(piece));
  edit((p) => insertMoments(p, [m]), `Add ${type}`);
  select([id!]);
  return id!;
}

/** Duplicates moments `dt` later (each keeps its effective seed); selects and returns the copies. */
export function duplicateMoments(ids: readonly MomentId[], dt: Seconds): MomentId[] {
  let out: MomentId[] = [];
  edit((p) => {
    const r = copyMoments(p, ids, dt);
    out = r.ids;
    return r.piece;
  }, 'Duplicate moments');
  if (out.length > 0) select(out);
  return out;
}

/** Sets fields of moment `id` (`undefined` removes an optional field). False if nothing changed. */
export function updateMoment(id: MomentId, patch: MomentPatch, label = 'Edit moment'): boolean {
  return edit((p) => patchMoment(p, id, patch), label);
}

/** Moves moments by `dt` seconds; the group is clamped so none goes before 0. */
export function moveMoments(ids: readonly MomentId[], dt: Seconds): boolean {
  return edit((p) => moveMomentsBy(p, ids, dt), 'Move moments');
}

/** Deletes moments (the selection is pruned). */
export function deleteMoments(ids: readonly MomentId[]): boolean {
  return edit((p) => removeMoments(p, ids), 'Delete moments');
}
