// π orbitals as they are first drawn: Lobes and Blended Surface show the orbital on the same atoms.

import { expect, it } from 'vitest';
import { PI_START, readPi } from '../src/chem/pi-orbitals';
import { lobeLength } from '../src/chem/lobe-3d';
import { piSurface } from '../src/chem/pi-surface';
import { addPi, build, piParts } from './orbital-kit';

/** Nitrobenzene: atoms 0 to 5 are the ring (the nitro group is on 0), then N and the two O. */
function nitrobenzene() {
  const got = build([...Array.from({ length: 6 }, () => ({})), { z: 7, charge: 1 }, { z: 8 }, { z: 8, charge: -1 }],
    [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1], [0, 6, 1], [6, 7, 2], [6, 8, 1]], 6);
  const { doc, atoms } = got, L = doc.style.bondLength, n = doc.atoms.get(atoms[6])!;
  doc.edit('Place', () => [7, 8].forEach((k, i) => Object.assign(doc.atoms.get(atoms[k])!, { x: n.x + (i ? -1 : 1) * L * Math.cos(Math.PI / 6), y: n.y - L / 2 })));
  return got;
}

it('sizes the lobes of a new π orbital by coefficient, so weak atoms get small lobes', () => {
  const { doc, atoms } = nitrobenzene(), L = doc.style.bondLength;
  addPi(doc, atoms, { ...PI_START, size: PI_START.size * L, level: 0 });
  const o = readPi(piParts(doc))!, top = Math.max(...o.c.map(Math.abs));
  const long = new Map(o.parts.filter((s) => s.orb!.part % 2 === 0).map((s) => [atoms.indexOf(s.pin!.ref[0]), lobeLength(s)]));
  // (the lowest orbital is mostly on the nitro group's N: every other lobe is shorter, in proportion)
  expect(Math.max(...long.values())).toBe(long.get(6));
  o.atoms.forEach((id, i) => {
    const share = Math.abs(o.c[i]) / top;
    if (share > 0.02) expect(long.get(atoms.indexOf(id!))! / long.get(6)!).toBeCloseTo(share, 2);
  });
  // the para carbon has less than a tenth of N's
  expect(long.get(3)! / long.get(6)!).toBeLessThan(0.1);
});

it('leaves an atom with less than about a third of the largest coefficient out of a blended surface, as its description says', () => {
  const at = (c: number) => piSurface([{ at: [0, 0, 0], up: [0, 0, 1], c: 1 }, { at: [100, 0, 0], up: [0, 0, 1], c }], 15, [0]).flatMap((s) => s.edges[0]).length;
  expect(at(0.3)).toBe(1);
  expect(at(0.45)).toBe(2);
});
