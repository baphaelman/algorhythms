import { useLayoutEffect, type RefObject } from 'react';

/**
 * Keeps a popover on screen (phase 2 I2): below its button when it fits, else above, else on the
 * roomier side with its own scroll; its left edge clamped into the viewport.
 */

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Placed {
  left: number;
  top: number;
  /** Set when neither side holds the whole popover: it scrolls inside. */
  maxHeight: number | null;
}

export function placePopover(
  anchor: Box,
  size: { w: number; h: number },
  view: { w: number; h: number },
  margin = 8,
): Placed {
  const below = view.h - margin - anchor.bottom;
  const above = anchor.top - margin;
  const left = Math.max(margin, Math.min(anchor.left, view.w - margin - size.w));
  if (size.h <= below) return { left, top: anchor.bottom, maxHeight: null };
  if (size.h <= above) return { left, top: anchor.top - size.h, maxHeight: null };
  if (below >= above) return { left, top: anchor.bottom, maxHeight: Math.max(0, below) };
  return { left, top: margin, maxHeight: Math.max(0, above) };
}

/** Places `el` (fixed) by `anchor`'s box and the viewport. */
export function placeAt(el: HTMLElement, anchor: HTMLElement): void {
  el.style.maxHeight = '';
  const r = el.getBoundingClientRect();
  const p = placePopover(
    anchor.getBoundingClientRect(),
    { w: r.width, h: r.height },
    { w: window.innerWidth, h: window.innerHeight },
  );
  el.style.position = 'fixed';
  el.style.left = `${p.left}px`;
  el.style.top = `${p.top}px`;
  el.style.maxHeight = p.maxHeight === null ? '' : `${p.maxHeight}px`;
}

/**
 * While `open`, positions `pop` (fixed) by `anchor`'s box and the viewport, again on every render
 * (its content changed) and when the window resizes.
 */
export function usePopoverPlace(
  open: boolean,
  anchor: RefObject<HTMLElement | null>,
  pop: RefObject<HTMLElement | null>,
): void {
  useLayoutEffect(() => {
    if (!open) return;
    const el = pop.current;
    const a = anchor.current;
    if (!el || !a) return;
    const place = (): void => placeAt(el, a);
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  });
}
