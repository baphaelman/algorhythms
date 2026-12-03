/**
 * Draw's stroke to notes (prototype v9): the stroke's time span is cut into cells of `step`
 * seconds; each cell takes the pitch the pointer had when it left the cell (snapped by `snap`),
 * and neighbouring cells at one pitch join into one note.
 */

import type { TimedNote } from '../../music';

export function strokeNotes(
  samples: readonly { t: number; p: number }[],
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
    const inCell = samples.filter((s) => s.t >= c * step && s.t < (c + 1) * step);
    const mid = (c + 0.5) * step;
    const last = inCell.length
      ? inCell[inCell.length - 1]!
      : samples.reduce((a, b) => (Math.abs(b.t - mid) < Math.abs(a.t - mid) ? b : a));
    const pitch = snap(last.p, c * step);
    const prev = out[out.length - 1];
    if (prev && prev.pitch === pitch) prev.len += step;
    else out.push({ t0: c * step, len: step, pitch });
  }
  return out;
}
