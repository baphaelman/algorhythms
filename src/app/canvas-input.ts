/**
 * Pointer, wheel and keyboard input for the player's score (layouts under 900 px, PLAN.md §10,
 * §11.5; the editor is the Music screen, ui/music/input.ts):
 * - a click or tap plays or pauses; dragging pans (during playback this turns Follow off);
 * - panning: wheel/trackpad or middle-button drag; pinch and ⌘/Ctrl/Alt-scroll change the window
 *   (./pinch-zoom), two fingers also pan;
 * - touch (§11.3b, ./touch): a larger drag slop; a tap on a line also shows its readout;
 * - `−` / `=` change the window, ←/→ seek; Space plays and pauses whatever has focus, except in
 *   a text field (space-key.ts; a window capture handler, so focused controls never take it);
 * - ⌘/Ctrl+Z undoes, ⇧⌘/Ctrl+Z and Ctrl+Y redo (outside text fields, which keep their own undo).
 *
 * Handlers write the store (`zoomBy`, `panBy`); the animation loop picks the change up on its
 * next frame, so no React render sits on the pointer path.
 */

import { redo, undo } from './editor/history';
import { clearHover, setHover } from './hover';
import { slopFor } from './touch';
import { currentPps } from './loop';
import { isSpace, spaceHold, spaceKey, surfaceSpace } from './space-key';
import { workspaceShown } from './export-surface';
import { wheelIntent } from './wheel';
import { panBy, seekBy, togglePlay, usePlayer, zoomBy } from './store';

/** Pixels a pointer must travel before a press counts as a drag rather than a click. */
const DRAG_SLOP = 4;

const space = spaceHold;

interface PointerInfo {
  x: number;
  y: number;
}

/** Attaches the canvas handlers; returns a function that removes them. */
export function attachCanvasInput(canvas: HTMLCanvasElement): () => void {
  const pointers = new Map<number, PointerInfo>();
  let travelled = 0;
  let pinching = false;
  let pinchStart = 0;
  let pinchWindow = 0;
  let slop = DRAG_SLOP;
  let press: PointerInfo | null = null;

  const distance = (): number => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  const onDown = (e: PointerEvent): void => {
    const middle = e.pointerType === 'mouse' && e.button === 1;
    if (e.pointerType === 'mouse' && e.button !== 0 && !middle) return;
    if (middle) e.preventDefault(); // no autoscroll
    clearHover();
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      travelled = middle ? Infinity : 0;
      pinching = false;
      slop = slopFor(e.pointerType, DRAG_SLOP);
      const r = canvas.getBoundingClientRect();
      press = { x: e.clientX - r.left, y: e.clientY - r.top };
    } else if (pointers.size === 2) {
      pinching = true;
      pinchStart = Math.max(1, distance());
      pinchWindow = usePlayer.getState().view.window;
    }
  };

  const onMove = (e: PointerEvent): void => {
    const p = pointers.get(e.pointerId);
    if (!p) {
      // Hover readout: a mouse with no button down (not during pan or drag).
      if (e.pointerType === 'mouse' && pointers.size === 0) {
        const r = canvas.getBoundingClientRect();
        setHover(e.clientX - r.left, e.clientY - r.top);
      }
      return;
    }
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pointers.size >= 2) {
      // Spreading the fingers zooms in (a shorter window); moving them together pans (§11.3b).
      const s = usePlayer.getState();
      const target = pinchWindow * (pinchStart / Math.max(1, distance()));
      zoomBy(target / s.view.window);
      const pps = currentPps(canvas);
      if (pps > 0 && dx !== 0) panBy(-dx / pointers.size / pps);
      return;
    }
    travelled += Math.abs(dx) + Math.abs(dy);
    if (travelled <= slop) return;
    // Pan: dragging right shows earlier time.
    const pps = currentPps(canvas);
    if (pps > 0) panBy(-dx / pps);
  };

  const onUp = (e: PointerEvent): void => {
    if (!pointers.delete(e.pointerId)) return;
    const up = e.type === 'pointerup';
    if (pointers.size === 0 && !pinching && travelled <= slop && up) {
      togglePlay();
      // No hover on touch: a tap shows the line's voice, note and Hz (§11.3b).
      if (e.pointerType !== 'mouse' && press) setHover(press.x, press.y);
    }
    if (pointers.size === 0) {
      pinching = false;
      press = null;
    }
  };

  const onWheel = (e: WheelEvent): void => {
    const w = wheelIntent(e);
    if (w.kind === 'zoom') {
      e.preventDefault();
      zoomBy(w.factor);
    } else if (w.kind === 'pan') {
      // Horizontal trackpad scroll, or Shift-wheel, pans.
      e.preventDefault();
      const pps = currentPps(canvas);
      if (pps > 0) panBy(w.px / pps);
    }
  };

  // Middle-button clicks would paste or open links on some systems.
  const onAux = (e: MouseEvent): void => {
    if (e.button === 1) e.preventDefault();
  };
  // A finger leaving the canvas (after every tap) keeps the tap's readout; a mouse clears it.
  const onLeave = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch') clearHover();
  };

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('auxclick', onAux);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  return () => {
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    canvas.removeEventListener('pointercancel', onUp);
    canvas.removeEventListener('pointerleave', onLeave);
    canvas.removeEventListener('auxclick', onAux);
    clearHover();
    canvas.removeEventListener('wheel', onWheel);
  };
}

/** True for targets that handle the arrow keys themselves. */
function ownsArrows(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === 'textarea' || tag === 'select' || tag === 'input' || target.isContentEditable;
}

/** True for a focused checkbox or radio: Enter toggles it, since Space no longer does. */
function isToggleInput(target: EventTarget | null): target is HTMLInputElement {
  if (!(target instanceof HTMLElement) || target.tagName.toLowerCase() !== 'input') return false;
  const type = (target as HTMLInputElement).type;
  return type === 'checkbox' || type === 'radio';
}

/** True when a native text-editing control has focus (it owns its own undo). */
function ownsTextUndo(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'textarea' || target.isContentEditable) return true;
  if (tag === 'input') {
    return !['range', 'checkbox', 'radio', 'color'].includes((target as HTMLInputElement).type);
  }
  return false; // select and everything else: undo passes through
}

/** True while the wide (editor) layout is shown (PLAN.md §11.5). */
function editorLayout(): boolean {
  return document.querySelector('.app[data-layout="full"]') !== null;
}

/** Installs the player's document-level keys; returns a function that removes them. */
export function attachKeys(): () => void {
  const onKey = (e: KeyboardEvent): void => {
    if (document.querySelector('dialog[open]')) return;
    const k = e.key.toLowerCase();
    if ((e.metaKey || e.ctrlKey) && !e.altKey && (k === 'z' || (k === 'y' && e.ctrlKey))) {
      if (ownsTextUndo(e.target)) return;
      e.preventDefault();
      if (k === 'z' && !e.shiftKey) undo();
      else redo();
      return;
    }
    // The poster workspace (M14) has no editor under it: only undo and redo reach here. The
    // Music screen (phase 2) has its own keys (ui/music/input.ts).
    if (workspaceShown() || document.querySelector('.music') !== null) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '-' || e.key === '_') {
      zoomBy(1.25);
      e.preventDefault();
    } else if (e.key === '=' || e.key === '+') {
      zoomBy(0.8);
      e.preventDefault();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      if (ownsArrows(e.target)) return;
      e.preventDefault();
      seekBy((e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 15 : 5));
    }
  };
  // Window, capture phase: runs before any control, React handler or document listener sees the
  // key. Browsers activate buttons and checkboxes on Space keyup, so keyup is cancelled too.
  const onSpace = (e: KeyboardEvent): void => {
    if (e.type === 'keydown' && e.key === 'Enter' && isToggleInput(e.target)) {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      e.preventDefault();
      e.target.click();
      return;
    }
    if (!isSpace(e)) return;
    // ⌘/Ctrl/Alt+Space belong to the system; a release always ends the hold.
    if (e.type === 'keydown' && (e.metaKey || e.ctrlKey || e.altKey)) return;
    // Every surface and dialog plays and pauses on Space (owner, 2026-12-01); only text typing
    // keeps it. The Video workspace has its own toggle (its cards play silently).
    const modal = document.querySelector('dialog[open]') !== null;
    const dialog = modal || workspaceShown();
    // The poster artboard pans on Space-drag (its release plays only if it didn't pan).
    const pan = !modal && workspaceShown() && document.querySelector('.artboard') !== null;
    const out = spaceKey(e, space, { editor: editorLayout(), dialog, pan });
    if (!out.consume) return;
    e.preventDefault();
    e.stopPropagation();
    if (out.toggle) (surfaceSpace() ?? togglePlay)();
  };
  const onBlur = (): void => {
    space.down = false;
  };
  document.addEventListener('keydown', onKey);
  window.addEventListener('keydown', onSpace, true);
  window.addEventListener('keyup', onSpace, true);
  window.addEventListener('blur', onBlur);
  return () => {
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('keydown', onSpace, true);
    window.removeEventListener('keyup', onSpace, true);
    window.removeEventListener('blur', onBlur);
  };
}
