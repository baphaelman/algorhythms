// Sections (prototype v9 `strip.ts`): labelled moments, as poster rows by sections, row labels and
// video chapters read them. A new name goes on a section marker (a shift by 0 with
// `section: true`) that changes no line (L2: sections are their own thing; older pieces' names on
// musical moments still read as sections, and spans never copy either).
import type { CompiledScore, Moment, Piece, Seconds, ShiftMoment } from '../../core/types';
import { apply, barSec, hasTempo, type Music } from './context';
import { changeStart } from './model';

/** One section: the labelled moments at one time ("A · B" when several labels). */
export interface Section {
  /** The moments' time. */
  at: Seconds;
  /** Where their change really begins (a landing glide: earlier). Sections are held from here. */
  a: Seconds;
  /** Where the next section's change begins (the last: the song's end or the sound's). */
  z: Seconds;
  ids: string[];
  text: string;
  labels: string[];
  /** Only markers (a drag moves them; a label on a musical moment stays with its moment). */
  marker: boolean;
}
const TOL = 1e-3;
const isMarker = (m: Moment): boolean => m.type === 'shift' && !!m.section;

/** The sections of a piece, in time order. */
export function sectionsOf(p: Piece, score: CompiledScore): Section[] {
  const out: Section[] = [];
  const ms = p.moments
    .filter((m) => typeof m.label === 'string' && m.label.trim())
    .sort((a, b) => a.at - b.at);
  for (const m of ms) {
    const label = m.label!;
    const last = out[out.length - 1];
    if (last && Math.abs(last.at - m.at) < TOL) {
      last.ids.push(m.id);
      if (!last.labels.includes(label)) {
        last.labels.push(label);
        last.text = last.labels.join(' · ');
      }
      last.marker &&= isMarker(m);
    } else
      out.push({
        at: m.at,
        a: m.at,
        z: 0,
        ids: [m.id],
        text: label,
        labels: [label],
        marker: isMarker(m),
      });
  }
  for (const x of out) x.a = changeStart(score, x);
  const end = Math.max(typeof p.end.at === 'number' ? p.end.at : 0, score.duration);
  out.forEach(
    (x, i) => (x.z = out[i + 1] ? Math.max(x.a, out[i + 1].a) : Math.max(end, x.at + 0.5)),
  );
  return out;
}
export const sections = (mu: Music): Section[] => sectionsOf(mu.piece, mu.score);
/** A section's time snapped: to the bar with a tempo, else to 0.1 s. */
export const snapSection = (p: Piece, t: Seconds): Seconds =>
  hasTempo(p)
    ? Math.max(0, Math.round(t / barSec(p)) * barSec(p))
    : Math.max(0, Math.round(t * 10) / 10);

/**
 * Name the section at t (`id`: the labelled moment to rename): the labelled moment there, else a
 * new marker. An empty name removes the section.
 */
export const nameSection = (mu: Music, t: Seconds, name: string, id?: string): Piece =>
  apply(mu, (d) => {
    const p = d.p;
    const nm = name.trim();
    const at = (m: Moment) => Math.abs(m.at - t) < TOL;
    const own = id
      ? p.moments.find((m) => m.id === id)
      : p.moments.find((m) => at(m) && m.label?.trim());
    if (own) {
      if (nm) own.label = nm;
      else if (isMarker(own)) p.moments.splice(p.moments.indexOf(own), 1);
      else delete own.label;
      return;
    }
    if (!nm) return;
    const marker: ShiftMoment = {
      id: d.id(),
      type: 'shift',
      at: t,
      by: 0,
      unit: 'semitones',
      label: nm,
      section: true,
    };
    p.moments.push(marker);
  });
/** Remove the section at t: markers go, other moments lose their label. */
export const removeSection = (mu: Music, t: Seconds): Piece =>
  apply(mu, (d) => {
    const p = d.p;
    for (const m of p.moments.filter((x) => Math.abs(x.at - t) < TOL && x.label)) {
      if (isMarker(m)) p.moments.splice(p.moments.indexOf(m), 1);
      else delete m.label;
    }
  });
/**
 * Move the section at t to `at`: its markers move; a name on a musical moment leaves it for a
 * marker at `at` (the moment stays where it is).
 */
export const moveSection = (mu: Music, t: Seconds, at: Seconds): Piece =>
  apply(mu, (d) => {
    const p = d.p;
    const to = Math.max(0, at);
    const names: string[] = [];
    for (const m of p.moments.filter((x) => Math.abs(x.at - t) < TOL && x.label?.trim())) {
      if (isMarker(m)) {
        m.at = to;
        names.push(m.label!.trim());
      } else if (!names.includes(m.label!.trim())) {
        names.push(m.label!.trim());
        p.moments.push({
          id: d.id(),
          type: 'shift',
          at: to,
          by: 0,
          unit: 'semitones',
          label: m.label!.trim(),
          section: true,
        });
        delete m.label;
      } else delete m.label;
    }
  });
/** Rename the section at t: its first name becomes `name`, other names at t go. */
export const renameSection = (mu: Music, t: Seconds, name: string): Piece =>
  apply(mu, (d) => {
    const p = d.p;
    const nm = name.trim();
    if (!nm) return;
    const ms = p.moments.filter((x) => Math.abs(x.at - t) < TOL && x.label?.trim());
    ms.forEach((m, i) => {
      if (i === 0) m.label = nm;
      else if (isMarker(m)) p.moments.splice(p.moments.indexOf(m), 1);
      else delete m.label;
    });
  });
/** The section starting at t (within 1 ms), or undefined. */
export const sectionAt = (mu: Music, t: Seconds): Section | undefined =>
  sections(mu).find((s) => Math.abs(s.at - t) < TOL);
