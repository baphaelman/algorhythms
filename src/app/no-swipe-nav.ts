/**
 * (S3) A two-finger sideways swipe never turns the browser's page (macOS history navigation).
 * CSS `overscroll-behavior-x: none` stops it in Chromium and Firefox; Safari ignores that for
 * navigation, so a sideways wheel that nothing under the pointer can scroll that way is cancelled.
 * Wheels a scroller can use, and every vertical wheel, are left alone.
 */

/** True when `el` or an ancestor can still scroll by `dx` sideways. */
export function scrollsSideways(el: Element | null, dx: number): boolean {
  for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
    if (e.scrollWidth <= e.clientWidth + 1) continue;
    const ox = getComputedStyle(e).overflowX;
    if (ox !== 'auto' && ox !== 'scroll') continue;
    if (dx < 0 ? e.scrollLeft > 0 : e.scrollLeft + e.clientWidth < e.scrollWidth - 1) return true;
  }
  return false;
}

export function onSidewaysWheel(e: WheelEvent): void {
  if (e.defaultPrevented || e.ctrlKey) return;
  if (!(Math.abs(e.deltaX) > Math.abs(e.deltaY))) return;
  if (scrollsSideways(e.target instanceof Element ? e.target : null, e.deltaX)) return;
  e.preventDefault();
}

/** Installs the guard on the window; returns the uninstall. */
export function installNoSwipeNav(w: Window = window): () => void {
  w.addEventListener('wheel', onSidewaysWheel, { passive: false });
  return () => w.removeEventListener('wheel', onSidewaysWheel);
}
