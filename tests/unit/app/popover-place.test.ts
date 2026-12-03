import { describe, expect, it } from 'vitest';
import { placePopover } from '../../../src/app/ui/popover-place';

const VIEW = { w: 1440, h: 900 };
const at = (left: number, top: number, h = 20) => ({
  left,
  top,
  right: left + 80,
  bottom: top + h,
});

describe('placePopover (I2)', () => {
  it('opens below when it fits', () => {
    expect(placePopover(at(10, 100), { w: 240, h: 269 }, VIEW)).toEqual({
      left: 10,
      top: 120,
      maxHeight: null,
    });
  });
  it('opens above when below would run off the screen (8 channels: + Channel near the bottom)', () => {
    expect(placePopover(at(10, 771), { w: 240, h: 269 }, VIEW)).toEqual({
      left: 10,
      top: 771 - 269,
      maxHeight: null,
    });
  });
  it('scrolls inside on the roomier side when neither fits; clamps its left edge', () => {
    const p = placePopover(at(1400, 300), { w: 240, h: 1000 }, VIEW);
    expect(p.left).toBe(1440 - 8 - 240);
    expect(p.top).toBe(320);
    expect(p.maxHeight).toBe(900 - 8 - 320);
    const q = placePopover(at(0, 600), { w: 240, h: 1000 }, VIEW);
    expect(q).toEqual({ left: 8, top: 8, maxHeight: 592 });
  });
});
