/**
 * Draw's stroke to notes: the stroke's time span is cut into cells of `step` seconds; each cell
 * takes the pitch the pointer had when it crossed the cell's centre (the last crossing; of the
 * two samples either side, the one nearer the centre), so a pitch jump on the way out of a cell
 * never leaves an in-between note. A cell whose centre the stroke never crosses (where it starts
 * or ends, or a stroke that stays in one cell) takes its last sample there, so a vertical move
 * inside one cell changes that cell's pitch. Neighbouring cells at one pitch join into one note.
 */

import type { TimedNote } from '../../music';

type Sample = { t: number; p: number };

/** The pitch the pointer had at the cell's centre `mid`, or null when it never crossed it. */
function atCentre(samples: readonly Sample[], mid: number): number | null {
  for (let i = samples.length - 1; i > 0; i--) {
    const a = samples[i - 1]!;
    const b = samples[i]!;
    if (a.t < mid !== b.t < mid) return Math.abs(b.t - mid) < Math.abs(a.t - mid) ? b.p : a.p;
  }
  return null;
}

export function strokeNotes(
  samples: readonly Sample[],
  step: number,
  snap: (p: number, t: number) => number,
): (TimedNote & { pitch: number })[] {
  if (!samples.length || !(step > 0)) return [];
  const ts = samples.map((s) => s.t);
  const t0 = Math.min(...ts);
  const t1 = Math.max(...ts);
  const c0 = Math.floor(Math.max(0, t0) / step + 1e-6);
  const c1 = Math.max(c0 + 1, Math.ceil(t1 / step - 1e-6));
  const out: (TimedNote & { pitch: number })[] = [];
  for (let c = c0; c < c1; c++) {
    const mid = (c + 0.5) * step;
    let p = atCentre(samples, mid);
    if (p === null) {
      const inCell = samples.filter((s) => s.t >= c * step && s.t < (c + 1) * step);
      p = inCell.length
        ? inCell[inCell.length - 1]!.p
        : samples.reduce((a, b) => (Math.abs(b.t - mid) < Math.abs(a.t - mid) ? b : a)).p;
    }
    const pitch = snap(p, c * step);
    const prev = out[out.length - 1];
    if (prev && prev.pitch === pitch) prev.len += step;
    else out.push({ t0: c * step, len: step, pitch });
  }
  return out;
}
