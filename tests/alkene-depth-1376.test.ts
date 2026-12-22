// @vitest-environment jsdom

import { expect, it } from 'vitest';
import { cisTrans3d, type V3 } from '../src/chem/perspective';
import { readMolfile, writeMolFile } from '../src/io/chem-formats';
import { Doc } from '../src/model';

// But-2-ene with a horizontal double bond. All coordinates are constructed in bond lengths.
function alkene(left: V3, right: V3) {
  const doc = new Doc();
  const L = doc.style.bondLength;
  const atom = ([x, y, z]: V3) => doc.addAtom(x * L, y * L, 6, { depth: z * L, xyz: [x * L, y * L, -z * L] }).id;
  return doc.edit('Draw', () => {
    const r = atom(left), p = atom([0, 0, 0]), q = atom([1, 0, 0]), t = atom(right);
    doc.addBond(r, p);
    doc.addBond(p, q, 2);
    doc.addBond(q, t);
    return { doc, L, r, t };
  });
}

it('ignores rounding at either end of a coplanar double bond', () => {
  const p: V3 = [0, 0, 0], q: V3 = [1, 0, 0];
  // IUPAC 2013 recommendations P-93.4.2.1. A straight substituent gives no side.
  for (const y of [-1e-4, 1e-4]) {
    expect(cisTrans3d(p, q, [-1, y, 0], [1.5, 1, 0])).toBe('');
    expect(cisTrans3d(p, q, [-0.5, 1, 0], [2, y, 0], 0)).toBe('');
  }
  expect(cisTrans3d(p, q, [-1, 0.02, 0], [1.5, 1, 0])).toBe('c');
});

it('leaves a rounded straight bond in place in both molfile formats', () => {
  // Tilt the plane so the writer consults the depths. Molfile y increases upwards.
  const { doc } = alkene([-1, 1e-4, 1e-4], [1.5, 0.6, 0.6]);
  for (const v3000 of [false, true]) {
    const mol = readMolfile(writeMolFile(doc, '', { v3000 }).text)!;
    expect(mol.atoms[0].y).toBeCloseTo(-0.0001, 5);
  }
});

it('rejects a plane intersection hundreds of bonds away', () => {
  // The plane is z = 1000y. Moving to y = 0.5 would put the atom at z = 500.
  const { doc, L, r } = alkene([-0.5, -0.002, -2], [1.5, 0.001, 1]);
  doc.edit('Move', () => doc.moveAtoms([r], 0, 0.502 * L));
  expect(doc.atoms.get(r)!.depth).toBeUndefined();
  expect(doc.atoms.get(r)!.xyz).toBeUndefined();
});

it('keeps a bounded plane intersection beyond the nearby samples', () => {
  // The plane is z = 10y, tilted enough for the picture to show each side.
  const { doc, L, r } = alkene([-0.5, -0.2, -2], [1.5, 0.15, 1.5]);
  doc.edit('Move', () => doc.moveAtoms([r], 0, 0.35 * L));
  const a = doc.atoms.get(r)!;
  expect(a.depth).toBeCloseTo(1.5 * L);
  expect(a.xyz?.[2]).toBeCloseTo(-1.5 * L);
});

it('leaves the depths alone when an atom is nudged on a bond seen edge-on', () => {
  // Neither side shows in the picture before or after, so E and Z are not the hand's to change.
  const { doc, L, r } = alkene([-0.5, -0.008, -0.8], [1.5, 0.008, 0.8]);
  doc.edit('Move', () => doc.moveAtoms([r], 0, 0.04 * L));
  expect(doc.atoms.get(r)!.depth).toBe(-0.8 * L);
});

it('drops a contradictory depth when no candidate matches and restores it on undo', () => {
  // The plane is effectively vertical. All nearby depths are on the old side or unreadable.
  const { doc, L, t } = alkene([-0.5, 1e-10, 1], [1.5, -2e-10, -2]);
  const before = doc.atoms.get(t)!;
  doc.edit('Move', () => doc.moveAtoms([t], 0, 0.5 * L));
  expect(doc.atoms.get(t)!.depth).toBeUndefined();
  expect(doc.atoms.get(t)!.xyz).toBeUndefined();
  expect(doc.undo()).toBe(true);
  expect(doc.atoms.get(t)).toEqual(before);
});
