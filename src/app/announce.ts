/**
 * Screen-reader announcements (PLAN §11.5 "an ARIA live region announces edits"): writes the
 * page's polite live region (`[data-live-region]`, the Music screen's). No region, no announcement.
 */

let flip = false;

/** Announces `text` (a repeated message is still announced). */
export function announce(text: string): void {
  if (typeof document === 'undefined' || !text) return;
  const el = document.querySelector<HTMLElement>('[data-live-region]');
  if (!el) return;
  flip = !flip;
  el.textContent = flip ? text : `${text}\u00a0`;
}
