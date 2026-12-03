/**
 * Touch input (PLAN.md §11.3b): drag thresholds per pointer type. Pointer Events throughout, so
 * mouse input is unchanged (its slop stays). The Music board (ui/music/input.ts) and the player's
 * score (canvas-input.ts) read them.
 */

/** Finger travel (px) before a press becomes a drag. */
export const TOUCH_SLOP = 10;

/** Drag threshold for this pointer type: `mouse` px for a mouse or pen, at least TOUCH_SLOP for a finger. */
export function slopFor(pointerType: string, mouse: number): number {
  return pointerType === 'touch' ? Math.max(mouse, TOUCH_SLOP) : mouse;
}
