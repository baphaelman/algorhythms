/**
 * Sections are labelled moments (phase 2, prototype v9): what the poster's rows by sections, row
 * labels and the video's chapters read. Naming a section at a time labels the moment starting
 * there; with none, a marker `{ type: 'shift', by: 0, section: true }` is added (the compiler
 * keeps it in `momentSpans` with an info "no effect" and the lines don't change). Pure.
 */

import type { CompiledScore, Moment, Piece } from '../../../core/types';
import type { Tempo } from './layout';

export interface Section {
  /** The labelled moments' time. */
  at: number;
  /** Where their change really begins (a landing glide starts earlier). */
  a: number;
  ids: string[];
  labels: string[];
  /** Only section markers (no musical moment): a drag moves them. */
  marker: boolean;
}

/** A moment the editor added only to carry a section name. */
export const isMarker = (m: Moment): boolean => (m as { section?: unknown }).section === true;

const near = (x: number, y: number) => Math.abs(x - y) < 1e-3;

/** The piece's sections, one per time (several labels at one time read "A · B"). */
export function sectionsOf(piece: Piece, compiled: Pick<CompiledScore, 'momentSpans'>): Section[] {
  const out: Section[] = [];
  const ms = piece.moments
    .filter((m) => typeof m.label === 'string' && m.label.trim() !== '' && !m.muted)
    .sort((p, q) => p.at - q.at);
  for (const m of ms) {
    const last = out[out.length - 1];
    const label = m.label!.trim();
    if (last && near(last.at, m.at)) {
      last.ids.push(m.id);
      if (!last.labels.includes(label)) last.labels.push(label);
      last.marker &&= isMarker(m);
    } else out.push({ at: m.at, a: m.at, ids: [m.id], labels: [label], marker: isMarker(m) });
  }
  for (const s of out) {
    let a = s.at;
    for (const sp of compiled.momentSpans) if (s.ids.includes(sp.id)) a = Math.min(a, sp.start);
    s.a = a;
  }
  return out;
}

/** The next free moment id ("m12"). */
function newId(piece: Piece): string {
  const used = new Set(piece.moments.map((m) => m.id));
  let i = piece.moments.length + 1;
  while (used.has(`m${i}`)) i++;
  return `m${i}`;
}

/**
 * Names the section at `t` (`id`: the moment to rename): renames the labelled moment there, else
 * labels a moment starting there, else adds a marker. An empty name removes the section (a
 * marker is deleted, a musical moment loses its label). Returns the same piece when nothing
 * changes.
 */
export function nameSection(piece: Piece, t: number, name: string, id?: string): Piece {
  const label = name.trim();
  const at = (m: Moment) => near(m.at, t);
  const own = id
    ? piece.moments.find((m) => m.id === id)
    : piece.moments.find((m) => at(m) && m.label?.trim());
  let moments: Moment[] | null = null;
  if (own) {
    if (label === (own.label ?? '')) return piece;
    if (label) moments = piece.moments.map((m) => (m === own ? { ...m, label } : m));
    else if (isMarker(own)) moments = piece.moments.filter((m) => m !== own);
    else
      moments = piece.moments.map((m) => {
        if (m !== own) return m;
        const { label: _gone, ...rest } = m;
        return rest as Moment;
      });
  } else if (label) {
    const host = piece.moments.find(
      (m) => at(m) && !m.muted && !(m as { followsTune?: unknown }).followsTune,
    );
    moments = host
      ? piece.moments.map((m) => (m === host ? { ...m, label } : m))
      : [
          ...piece.moments,
          {
            id: newId(piece),
            type: 'shift',
            at: t,
            by: 0,
            unit: 'semitones',
            label,
            section: true,
          } as Moment,
        ];
  }
  return moments ? { ...piece, moments } : piece;
}

/** Moves a marker section (only markers move; a label stays on its musical moment). */
export function moveSection(piece: Piece, ids: readonly string[], t: number): Piece {
  const moments = piece.moments.map((m) =>
    ids.includes(m.id) && isMarker(m) ? { ...m, at: Math.max(0, t) } : m,
  );
  return { ...piece, moments };
}

/** The piece's tempo grid, or null. */
export function tempoOf(piece: Piece): Tempo | null {
  const bpm = piece.view.gridBpm;
  return bpm && bpm > 0 ? { bpm, meter: piece.view.meter ?? 4 } : null;
}
