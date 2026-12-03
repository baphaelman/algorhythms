// Small shared UI pieces: labels that fit (or are not drawn), held blocks, the hover tip, and the
// one-line hint line that also carries notices (so nothing pops up over the work).
import type { K } from './strip';

export const MONO = `ui-monospace, 'SF Mono', Menlo, Consolas, monospace`;

// ------------------------------------------------------------------ labels that fit
/** Every label drawn on a canvas this frame, with the box it had to fit in (read by the checks). */
export interface Drawn { row: string; x: number; y: number; w: number; x0: number; x1: number; text: string }
export const DRAWN: Record<string, Drawn[]> = {};
let cur = 'board';
export function beginLabels(canvas: string) { cur = canvas; DRAWN[canvas] = []; HELD[canvas] = []; }
/** Every held block drawn on a canvas this frame (unclipped x, the land tick's x), by its hover key (checks). */
export const HELD: Record<string, { key: string; a: number; z: number; tick: number | null }[]> = {};

/** Draws the first of `forms` that fits in [x0, x1] with padding; draws nothing when none fits. */
export function fitLabel(g: CanvasRenderingContext2D, row: string, forms: (string | null | undefined)[], x0: number, x1: number, y: number, color: string, font = '10px', pad = 4): string | null {
  g.font = `${font} ${MONO}`;
  for (const t of forms) {
    if (!t) continue;
    const w = g.measureText(t).width;
    if (x0 + pad + w <= x1 - pad) {
      g.fillStyle = color; g.textAlign = 'left'; g.textBaseline = 'middle';
      g.fillText(t, x0 + pad, y);
      (DRAWN[cur] ??= []).push({ row, x: x0 + pad, y, w, x0, x1, text: t });
      return t;
    }
  }
  return null;
}
/** A right-aligned gutter label that must fit in [x0, x1]. */
export function fitRight(g: CanvasRenderingContext2D, row: string, forms: string[], x0: number, x1: number, y: number, color: string, font = '9.5px'): string | null {
  g.font = `${font} ${MONO}`;
  for (const t of forms) {
    const w = g.measureText(t).width;
    if (x1 - w >= x0) {
      g.fillStyle = color; g.textAlign = 'right'; g.textBaseline = 'middle';
      g.fillText(t, x1, y);
      (DRAWN[cur] ??= []).push({ row, x: x1 - w, y, w, x0, x1, text: t });
      return t;
    }
  }
  return null;
}
/** Shorter forms of a label, whole words only: "Up a third, home" → "Up a third", "Up a", "Up". */
export function wordForms(s: string): string[] {
  const w = s.split(/\s+/).filter(Boolean), out = [s];
  for (let n = w.length - 1; n >= 1; n--) out.push(w.slice(0, n).join(' ').replace(/[,·:;–-]+$/, ''));
  return out;
}
/** Label forms for `n` moments at one time: all of them, the first with a count, then the count. */
export function groupForms(first: string[], all: string, n: number): string[] {
  if (n <= 1) return first;
  return [all, ...first.map((f) => `${f} +${n - 1}`), `×${n}`];
}

// ------------------------------------------------------------------ held blocks
export interface Held {
  /** start and end x of the block (unclipped) */
  a: number; z: number;
  /** the glide or arrival ramp, x from → to (the wedge rises towards `to`) */
  ramp?: [number, number] | null;
  on?: boolean; hover?: boolean; color?: string; alpha?: number; dim?: boolean;
  /** x of the moment's own time when its block starts earlier (a landing glide): a small tick */
  tick?: number | null;
  /** its hover key, recorded in HELD */
  key?: string;
}
/** A moment held from its start until the next one on its row; its glide a ramp at the left edge. */
export function drawHeld(g: CanvasRenderingContext2D, k: K, x0: number, x1: number, y: number, h: number, b: Held) {
  if (b.key) (HELD[cur] ??= []).push({ key: b.key, a: b.a, z: b.z, tick: b.tick ?? null });
  const a = Math.max(x0, b.a), z = Math.min(x1, b.z - 1);
  if (z <= a) return;
  const col = b.color ?? k.ink2, base = b.alpha ?? 0.12;
  g.fillStyle = col; g.globalAlpha = b.dim ? base * 0.5 : b.hover ? Math.min(1, base * 1.9) : base; g.fillRect(a, y, z - a, h);
  if (b.ramp) {
    const r0 = b.ramp[0], r1 = Math.min(b.ramp[1], b.z - 1);
    g.save(); g.beginPath(); g.rect(a, y, z - a, h); g.clip();
    g.globalAlpha = b.dim ? 0.15 : 0.3; g.beginPath(); g.moveTo(r0, y + h); g.lineTo(r1, y); g.lineTo(r1, y + h); g.closePath(); g.fill();
    g.restore();
  }
  if (b.a >= x0 - 0.5) { g.globalAlpha = b.dim ? 0.4 : 0.85; g.fillRect(Math.round(b.a), y, 1, h); }
  if (b.tick != null && b.tick >= a && b.tick <= z) {
    const t = Math.round(b.tick), th = Math.min(5, Math.round(h / 3));
    g.globalAlpha = b.dim ? 0.4 : 0.85; g.fillRect(t, y, 1, th); g.fillRect(t, y + h - th, 1, th);
  }
  g.globalAlpha = 1;
  if (b.on) { g.fillStyle = k.accent; g.globalAlpha = 0.16; g.fillRect(a, y, z - a, h); g.globalAlpha = 1; g.strokeStyle = k.accent; g.lineWidth = 1; g.strokeRect(a + 0.5, y + 0.5, z - a - 1, h - 1); }
  else if (b.hover) { g.strokeStyle = k.ink2; g.lineWidth = 1; g.strokeRect(a + 0.5, y + 0.5, z - a - 1, h - 1); }
}

// ------------------------------------------------------------------ hover tip
let tipEl: HTMLDivElement | null = null;
export function showTip(text: string, cx: number, cy: number) {
  if (!tipEl) { tipEl = document.createElement('div'); tipEl.className = 'tip'; document.body.appendChild(tipEl); }
  tipEl.textContent = text; tipEl.hidden = false;
  const r = tipEl.getBoundingClientRect();
  tipEl.style.left = Math.max(4, Math.min(innerWidth - r.width - 4, cx + 12)) + 'px';
  tipEl.style.top = (cy - r.height - 10 < 4 ? cy + 18 : cy - r.height - 10) + 'px';
}
export function hideTip() { if (tipEl) tipEl.hidden = true; }

// ------------------------------------------------------------------ the hint line (one line) and notices
const pending = new Map<string, { lead: string; items: string[] }>();
let note: { text: string; until: number } | null = null, noteT = 0;
/** Fills a hint line: the lead, then as many items as fit on one line (most useful first). */
export function setHints(id: string, lead: string, items: string[]) {
  pending.set(id, { lead, items });
  if (note && Date.now() < note.until) return showNotice(id);
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.remove('notice');
  let n = items.length;
  const put = () => { el.innerHTML = lead + (n ? '  ' + items.slice(0, n).join(' · ') : ''); };
  put();
  while (n > 0 && el.scrollWidth > el.clientWidth + 1) { n--; put(); }
}
function showNotice(id: string) {
  const el = document.getElementById(id);
  if (!el || !note) return;
  el.classList.add('notice');
  el.textContent = note.text;
  if (el.scrollWidth > el.clientWidth + 1) el.title = note.text;
}
/** A short notice in the visible hint line, for two seconds; the hints come back after. */
export function notice(text: string) {
  note = { text, until: Date.now() + 2200 };
  for (const id of ['hints', 'p-hints', 'v-hints']) if (document.getElementById(id)?.offsetParent) showNotice(id);
  clearTimeout(noteT);
  noteT = window.setTimeout(() => { note = null; for (const [id, h] of pending) setHints(id, h.lead, h.items); }, 2200);
}
/** Shortens an element's text with an ellipsis until it fits its box (full text in the title). */
export function fitText(el: HTMLElement) {
  const full = el.textContent ?? '';
  if (el.scrollWidth <= el.clientWidth + 1) return;
  el.title ||= full;
  let t = full;
  while (t.length > 2 && el.scrollWidth > el.clientWidth + 1) { t = t.slice(0, -1); el.textContent = t.trimEnd() + '…'; }
}
