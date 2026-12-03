/**
 * Pure piece recipes for parts in the Lines drawer and inspector (PLAN.md §11.3 revision 9).
 * A part exists while some voice names it (`VoiceDef.part`); `partOf` gives '' for none. Each
 * recipe returns the same piece when nothing changes (so `edit` records no entry).
 */

import { inPartScope, partOf, partScope, renamePartIn, type PartScope } from '../../core/parts';
import type { LineGain, Moment, Piece, Pitch, VoiceDef, VoiceId } from '../../core/types';
import { normalizeRange, patchVoice, setVoiceSend, type SendKey, type VoicePatch } from './voices';

/** Part names in order of first appearance in the pool ('' excluded). */
export function partNames(piece: Piece): string[] {
  const out: string[] = [];
  for (const v of piece.voices) {
    const p = partOf(v);
    if (p !== '' && !out.includes(p)) out.push(p);
  }
  return out;
}

export const hasParts = (piece: Piece): boolean => piece.voices.some((v) => partOf(v) !== '');

/** Voices of `part` ('' = unassigned), in pool order. */
export function partVoices(piece: Piece, part: string): VoiceDef[] {
  return piece.voices.filter((v) => partOf(v) === part);
}

/** "Channel n" (a part's default name, phase 2) with the smallest n ≥ 1 not in use. */
export function freePartName(piece: Piece): string {
  const used = new Set(partNames(piece));
  let n = 1;
  while (used.has(`Channel ${n}`)) n++;
  return `Channel ${n}`;
}

/** A short label for a part scope: "Melody", "Melody, Bass", "all but Melody". */
export function scopeLabel(scope: PartScope): string {
  const names = scope.names.map((n) => (n === '' ? 'Unassigned' : n)).join(', ');
  return scope.except ? `all but ${names}` : names;
}

/** Moments whose target names `part` (`{ part }`, or in `{ parts }` / `{ exceptParts }`). */
export function momentsTargeting(piece: Piece, part: string): Moment[] {
  return piece.moments.filter((m) => partScope(m.target)?.names.includes(part) === true);
}

/** Moves a voice into `part` ('' or undefined: unassigned). */
export function assignPart(piece: Piece, id: VoiceId, part: string | undefined): Piece {
  const name = part?.trim() ?? '';
  const v = piece.voices.find((x) => x.id === id);
  if (!v || partOf(v) === name) return piece;
  const voices = piece.voices.map((x) => {
    if (x.id !== id) return x;
    const next: VoiceDef = { ...x };
    if (name === '') delete next.part;
    else next.part = name;
    return next;
  });
  return { ...piece, voices };
}

/** Why `to` can't rename `from`, or null when it can. */
export function renameError(piece: Piece, from: string, to: string): string | null {
  const name = to.trim();
  if (name === '') return 'A channel needs a name';
  if (name !== from && partNames(piece).includes(name)) return `A channel named ${name} exists`;
  return null;
}

/** Renames a part: its voices and every target naming it (`part`, `parts`, `exceptParts`). */
export function renamePart(piece: Piece, from: string, to: string): Piece {
  const name = to.trim();
  if (from === '' || name === from || renameError(piece, from, name)) return piece;
  const voices = piece.voices.map((v) => (partOf(v) === from ? { ...v, part: name } : v));
  const moments = piece.moments.map((m) => {
    const target = renamePartIn(m.target, from, name);
    return target === m.target ? m : { ...m, target };
  });
  const out = { ...piece, voices, moments };
  if (piece.lineGains?.some((r) => r.part === from))
    out.lineGains = piece.lineGains.map((r) => (r.part === from ? { ...r, part: name } : r));
  return out;
}

/**
 * Deletes a part: its voices become unassigned, and a moment whose target names it targets the
 * voices that target picked by pick instead (the same notes; none left means the default target).
 */
export function deletePart(piece: Piece, part: string): Piece {
  if (part === '') return piece;
  if (partVoices(piece, part).length === 0 && momentsTargeting(piece, part).length === 0)
    return piece;
  const voices = piece.voices.map((v) => {
    if (partOf(v) !== part) return v;
    const next = { ...v };
    delete next.part;
    return next;
  });
  const moments = piece.moments.map((m): Moment => {
    const scope = partScope(m.target);
    if (!scope?.names.includes(part)) return m;
    const ids = piece.voices.filter((v) => inPartScope(scope, partOf(v))).map((v) => v.id);
    const next = { ...m };
    if (ids.length > 0) next.target = { voices: ids };
    else delete next.target;
    return next;
  });
  return setLineGain({ ...piece, voices, moments }, part, null);
}

/** The louder line of `part` (M13 one line louder, the editor keeps one per part), or null. */
export function lineGainOf(piece: Piece, part: string): LineGain | null {
  return piece.lineGains?.find((r) => r.part === part) ?? null;
}

/** Sets (or with null removes) the louder line of `part`; `lineGains` goes when empty. */
export function setLineGain(
  piece: Piece,
  part: string,
  rule: { line: LineGain['line']; db: number } | null,
): Piece {
  const rest = (piece.lineGains ?? []).filter((r) => r.part !== part);
  const next = rule ? [...rest, { part, line: rule.line, db: rule.db }] : rest;
  const out = { ...piece };
  if (next.length > 0) out.lineGains = next;
  else delete out.lineGains;
  return rule === null && rest.length === (piece.lineGains?.length ?? 0) ? piece : out;
}

/** Applies `patch` (or a per-voice patch) to every voice of `part`, as one recipe. */
export function patchPart(
  piece: Piece,
  part: string,
  patch: VoicePatch | ((v: VoiceDef) => VoicePatch),
): Piece {
  let out = piece;
  for (const v of partVoices(piece, part)) {
    out = patchVoice(out, v.id, typeof patch === 'function' ? patch(v) : patch);
  }
  return out;
}

/**
 * A channel's line gains with the loudest at `g`, every line scaled by the same factor so a kit's
 * balance is kept (J1). All silent: every line at `g`.
 */
export function scaleGains(gains: readonly number[], g: number): number[] {
  const top = Math.max(0, ...gains);
  const v = Math.max(0, g);
  return top > 0 ? gains.map((x) => (x * v) / top) : gains.map(() => v);
}

/** The loudest line's gain: what a channel's Level shows. */
export const channelGain = (gains: readonly number[]): number => Math.max(0, ...gains);

/** Sets `part`'s Level: its loudest line to `g`, the others scaled with it (`scaleGains`). */
export function setPartGain(piece: Piece, part: string, g: number): Piece {
  const vs = partVoices(piece, part);
  const next = scaleGains(
    vs.map((v) => v.gain),
    g,
  );
  return patchPart(piece, part, (v) => ({ gain: next[vs.indexOf(v)] ?? g }));
}

/** Sets one range bound on every voice of `part`, keeping each voice's other bound. */
export function setPartRangeBound(piece: Piece, part: string, which: 0 | 1, n: Pitch): Piece {
  return patchPart(piece, part, (v) => ({
    range: which === 0 ? normalizeRange(n, v.range[1]) : normalizeRange(v.range[0], n),
  }));
}

/** Sets one effect send on every voice of `part` (the parts carry the sends, 2026-12-01). */
export function setPartSend(piece: Piece, part: string, key: SendKey, value: number): Piece {
  let out = piece;
  for (const v of partVoices(piece, part)) out = setVoiceSend(out, v.id, key, value);
  return out;
}

/** The value every voice shares, or undefined when they differ (or there are none). */
export function common<T>(voices: readonly VoiceDef[], get: (v: VoiceDef) => T): T | undefined {
  if (voices.length === 0) return undefined;
  const first = get(voices[0]);
  return voices.every((v) => get(v) === first) ? first : undefined;
}
