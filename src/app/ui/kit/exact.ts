/** Pure helpers for the kit's exact number field (no DOM). */

/** A value as the field shows it: up to `digits` decimals, trailing zeros dropped, − for minus. */
export function formatExact(v: number, digits = 2): string {
  if (!Number.isFinite(v)) return '';
  const f = v.toFixed(digits);
  // trailing zeros of the decimals only (40 stays 40)
  const s = f.includes('.') ? f.replace(/\.?0+$/, '') : f;
  return (s === '-0' ? '0' : s).replace('-', '−');
}

/**
 * The typed text as a value in [min, max], snapped to `step` from `min` when given; null when
 * it isn't a number. Accepts − and a comma as the decimal mark.
 */
export function parseExact(text: string, min: number, max: number, step?: number): number | null {
  const t = text.trim().replace(/[−–]/g, '-').replace(',', '.');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  let v = Number(t);
  if (!Number.isFinite(v)) return null;
  if (step && step > 0) v = min + Math.round((v - min) / step) * step;
  v = Math.min(max, Math.max(min, v));
  // Floating noise from the snap (0.1 + 0.2): round to the step's decimals.
  const d = step ? Math.min(10, (String(step).split('.')[1] ?? '').length) : 10;
  return Number(v.toFixed(d));
}

/** One arrow-key step: `step`, ×10 with Shift; clamped. */
export function stepExact(
  v: number,
  dir: 1 | -1,
  min: number,
  max: number,
  step: number,
  big = false,
): number {
  const n = v + dir * step * (big ? 10 : 1);
  const d = Math.min(10, (String(step).split('.')[1] ?? '').length);
  return Number(Math.min(max, Math.max(min, n)).toFixed(d));
}

/**
 * How many hint items fit on one line: the lead, then the items (each width with its separator),
 * dropping from the end (the most useful come first).
 */
export function fitCount(lead: number, items: readonly number[], avail: number): number {
  let w = lead;
  for (let i = 0; i < items.length; i++) {
    w += items[i];
    if (w > avail + 0.5) return i;
  }
  return items.length;
}
