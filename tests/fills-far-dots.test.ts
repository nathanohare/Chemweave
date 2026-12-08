// A dotted fill far from the origin (review of PR #1085). Kept in a file of its own: on the code
// before the fix it never ends, so it can't run beside tests the fix-tests check runs on that code.
import { describe, expect, it } from 'vitest';
import { dotCentres, hatchLines } from '../src/render/fills';

describe('a dotted fill far from the origin', () => {
  it('ends where adding the gap no longer moves a coordinate (past 2^53)', () => {
    const far = 2 ** 54;
    const dots = dotCentres([[{ x: far, y: 0 }, { x: far + 64, y: 0 }, { x: far + 64, y: 64 }, { x: far, y: 64 }]], 1);
    expect(dots.length).toBeLessThan(200001);
  });
  it('a hatched fill there ends too', () => {
    const far = 2 ** 54;
    const lines = hatchLines([[{ x: 0, y: far }, { x: 64, y: far }, { x: 64, y: far + 64 }, { x: 0, y: far + 64 }]], 0, 1);
    expect(lines.length).toBeLessThan(4100);
  });
});
