// Clean Up of a drawing whose bonds are far too short to see: it finishes instead of running for
// ever. Clean Up runs in a worker with a time limit, so a hang fails instead of stalling the run.

import { expect, it } from 'vitest';
import type { CleanAtom, CleanBond } from '../src/chem/cleanup';
import { runWithin } from './hang-guard';

it('finishes Clean Up when the axis of a possible reflection is very short', async () => {
  // A crowded synthetic layout graph. The dimensions are page coordinates.
  const L = 1e-160;
  const atoms: CleanAtom[] = [{ x: 0, y: 0 }];
  const bonds: CleanBond[] = [];
  for (let k = 0; k < 6; k++) {
    const angle = Math.PI / 6 + k * Math.PI / 3;
    atoms.push({ x: L * Math.cos(angle), y: L * Math.sin(angle), labelled: true });
    bonds.push([0, k + 1, 1]);
  }
  expect(await runWithin('src/chem/cleanup.ts', 'cleanUp', atoms, 3000, bonds, L)).toBe('done');
}, 20_000);
