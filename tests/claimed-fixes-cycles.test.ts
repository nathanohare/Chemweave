// @vitest-environment jsdom
//
// Claimed catalytic-cycle fixes (workstream W3): reading the loops of a scheme whose steps branch
// and join many times (without loops) ends quickly; a step apart from the loops is not read as a
// branch of them.

import { describe, expect, it } from 'vitest';
import { readNet, type NetLink } from '../src/chem/cycle-net';

const ring = (ids: number[]): NetLink[] => ids.map((a, k) => ({ from: a, to: ids[(k + 1) % ids.length] }));

describe('reading loops from steps', () => {
  it('a scheme of 30 layers, each species leading to both of the next layer\'s, is read at once (no loops: null)', () => {
    // 2^30 paths from the first layer to the last
    const links: NetLink[] = [];
    for (let k = 0; k < 29; k++) for (const a of [0, 1]) for (const b of [0, 1]) links.push({ from: 2 * k + a, to: 2 * (k + 1) + b });
    const t0 = performance.now();
    expect(readNet(60, links)).toBeNull();
    expect(performance.now() - t0).toBeLessThan(1500);
  });
  it('a step on its own beside a loop is not a branch of the loop', () => {
    expect(readNet(5, [...ring([0, 1, 2]), { from: 3, to: 4 }])).toBeNull();
    // a real branch still is
    expect(readNet(4, [...ring([0, 1, 2]), { from: 2, to: 3 }])!.tails).toEqual([{ at: 2, nodes: [3], links: [3] }]);
  });
});
