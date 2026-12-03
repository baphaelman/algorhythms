/**
 * Space always plays and pauses (PLAN.md §11.5, owner 2026-11-21 and 2026-12-01): one decision for
 * every Space keydown and keyup, whatever has focus, on every surface and in every dialog. Focused
 * controls never act on Space (the caller cancels the event in the capture phase); only a field
 * that types text takes it (number fields don't: they take no spaces). In the editor layout and
 * on the workspace artboards Space-drag pans (rev 7), so play/pause waits for the release and is
 * skipped if the press panned. The Video workspace registers its own play/pause
 * (`setSurfaceSpace`: its title and end cards play silently), which then takes Space the same way.
 * A checkbox, radio, button or menu item inside an open popover or picker (`[role=menu]`,
 * `[data-popover]`) works on Space as usual (phase 2 I2): there Space belongs to the control.
 */

import { takesText } from './dom';

/** Space held (editor layout): a drag pans, and the release plays/pauses only if none did. */
export interface SpaceHeld {
  down: boolean;
  panned: boolean;
}

export interface SpaceEvent {
  type: string;
  target: unknown;
  repeat: boolean;
}

export interface SpaceContext {
  /** The wide (editor) layout is shown. */
  editor: boolean;
  /** A modal dialog or the export workspace is open: no Space-drag pan unless `pan`. */
  dialog: boolean;
  /** Space-drag pans here too (the poster workspace's artboard), as in the editor layout. */
  pan?: boolean;
}

export interface SpaceOutcome {
  /** Cancel the event (preventDefault and stop it reaching any other handler). */
  consume: boolean;
  toggle: boolean;
}

const PASS: SpaceOutcome = { consume: false, toggle: false };

/** True if `target` types a space itself: text-like inputs, textarea, contenteditable. */
export function typesSpace(target: unknown): boolean {
  if (!takesText(target)) return false;
  const el = target as { tagName?: unknown; type?: unknown };
  const tag = typeof el.tagName === 'string' ? el.tagName.toLowerCase() : '';
  return tag !== 'select' && !(tag === 'input' && el.type === 'number');
}

/** The containers whose controls keep Space: menus, pickers and popovers. */
const POPOVER = '[role="menu"], [role="listbox"], [data-popover]';
const CONTROL_ROLES = ['menuitem', 'menuitemcheckbox', 'menuitemradio', 'option'];

/**
 * True if `target` is a checkbox, radio, button or menu item inside an open popover or picker:
 * Space works it instead of playing.
 */
export function popoverControl(target: unknown): boolean {
  const el = target as {
    tagName?: unknown;
    type?: unknown;
    getAttribute?: (n: string) => string | null;
    closest?: (s: string) => unknown;
  } | null;
  if (!el || typeof el.closest !== 'function' || typeof el.tagName !== 'string') return false;
  if (!el.closest(POPOVER)) return false;
  const tag = el.tagName.toLowerCase();
  if (tag === 'button') return true;
  if (tag === 'input') return el.type === 'checkbox' || el.type === 'radio';
  const role = el.getAttribute?.('role') ?? '';
  return CONTROL_ROLES.includes(role);
}

/** True for a Space key event. */
export function isSpace(e: { key: string; code?: string }): boolean {
  return e.code === 'Space' || e.key === ' ';
}

/** The one Space hold (canvas-input keeps it; the poster artboard pans while it is down). */
export const spaceHold: SpaceHeld = { down: false, panned: false };

let surfaceToggle: (() => void) | null = null;

/**
 * Registers the open surface's own play/pause for Space (the Video workspace); returns the
 * unregister function. Only one at a time.
 */
export function setSurfaceSpace(toggle: () => void): () => void {
  surfaceToggle = toggle;
  return () => {
    if (surfaceToggle === toggle) surfaceToggle = null;
  };
}

/** The surface's play/pause for Space, if one is registered (else the player's). */
export function surfaceSpace(): (() => void) | null {
  return surfaceToggle;
}

/** Decides one Space keydown or keyup; updates `held`. */
export function spaceKey(e: SpaceEvent, held: SpaceHeld, ctx: SpaceContext): SpaceOutcome {
  if (popoverControl(e.target) && !held.down) return PASS;
  if (e.type === 'keyup') {
    if (held.down) {
      held.down = false;
      return { consume: true, toggle: !held.panned && (!ctx.dialog || ctx.pan === true) };
    }
    return typesSpace(e.target) ? PASS : { consume: true, toggle: false };
  }
  if (typesSpace(e.target)) return PASS;
  if (e.repeat || held.down) return { consume: true, toggle: false };
  // A dialog has no Space-drag pan: it toggles on the press.
  if (!ctx.pan && (!ctx.editor || ctx.dialog)) return { consume: true, toggle: true };
  held.down = true;
  held.panned = false;
  return { consume: true, toggle: false };
}
