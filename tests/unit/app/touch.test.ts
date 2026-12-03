import { describe, expect, it } from 'vitest';
import { TOUCH_SLOP, slopFor } from '../../../src/app/touch';

describe('touch input (§11.3b)', () => {
  it('a finger needs more travel before a drag; mouse and pen keep theirs', () => {
    expect(slopFor('mouse', 3)).toBe(3);
    expect(slopFor('pen', 3)).toBe(3);
    expect(slopFor('touch', 3)).toBe(TOUCH_SLOP);
    expect(slopFor('touch', 20)).toBe(20);
  });
});
