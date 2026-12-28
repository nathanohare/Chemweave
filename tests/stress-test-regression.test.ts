// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { labelInk, ownInk } from '../src/chem/label-ink';
import { labelSpec, layoutLabel } from '../src/chem/labels';
import { haptoJoins, toMolfile } from '../src/chem/molfile';
import { StructureChecks } from '../src/chem/warnings';
import { readMolfile } from '../src/io/chem-formats';
import { Doc } from '../src/model';

afterEach(() => vi.restoreAllMocks());

it.each([[false, false], [true, false], [false, true], [true, true]])('counts drawn pairs only inside the molfile (reversed arrow: %s, other bridge made first: %s)', (reversed, lowerFirst) => {
  const doc = new Doc();
  const { ids, left, right, upper, lower, arrow } = doc.edit('Draw', () => {
    // Chemistry of the Elements, 2nd ed., ch. 7, shows Al2Cl6 with two bridging chlorides.
    const left = doc.addAtom(-15, 0, 13).id, right = doc.addAtom(15, 0, 13).id;
    // With the unlabeled bridge made first, only a count made before the labels keeps the left Al from being filled twice.
    const makeUpper = () => doc.addAtom(0, -12, 17, { label: 'Cl' }).id, makeLower = () => doc.addAtom(0, 12, 17).id;
    const early = lowerFirst ? makeLower() : 0;
    const upper = makeUpper(), lower = early || makeLower();
    const arrow = reversed ? doc.addBond(left, upper, 1, 'dative') : doc.addBond(upper, left, 1, 'dative');
    doc.addBond(upper, right);
    doc.addBond(lower, right);
    doc.addBond(lower, left);
    for (const [metal, x] of [[left, -30], [right, 30]]) {
      for (const y of [-12, 12]) doc.addBond(metal, doc.addAtom(x, y, 17).id);
    }
    return { ids: [...doc.atoms.keys()], left, right, upper, lower, arrow };
  });
  doc.edit('Draw', () => {
    // Unrelated hydrogen molecules, H2 (PubChem CID 783).
    for (const y of [60, 100]) doc.addBond(doc.addAtom(60, y, 1).id, doc.addAtom(74, y, 1).id);
  });

  const scan = vi.spyOn(doc.bonds, 'values');
  const exported = (selected: number[]) => toMolfile(doc, selected, '', { stereo: true, coordination: true, v3000: true });
  const full = exported(ids);
  const mol = readMolfile(full.molblock, { keepSup: true })!;
  const index = (id: number) => full.map.indexOf(id);
  const a = index(reversed ? left : upper), b = index(reversed ? upper : left);
  expect(mol.bonds.find((edge) => edge.a === a && edge.b === b)).toMatchObject({ order: 1 });
  expect(mol.bonds.filter((edge) => edge.dative).map((edge) => [edge.a, edge.b])).toEqual(reversed ? [[a, b]] : []);
  // The drawn donor-to-metal pair fills the left Al first. The other bridge then gives to the right Al.
  // A reversed arrow is kept as CTfile V3000 bond type 9 and contributes no pair to this count.
  const charges = [left, right, upper, lower].map((id) => mol.atoms[index(id)].charge ?? 0);
  expect(charges).toEqual(reversed ? [-1, 0, 0, 1] : [-1, -1, 1, 1]);

  for (const omitted of [upper, left]) {
    const part = exported(ids.filter((id) => id !== omitted));
    expect(part.map).toEqual(ids.filter((id) => id !== omitted));
    expect(part.bondAt.has(arrow.id)).toBe(false);
    const read = readMolfile(part.molblock, { keepSup: true })!;
    expect(read.atoms[part.map.indexOf(right)].charge ?? 0).toBe(0);
    expect(read.bonds.some((edge) => edge.dative)).toBe(false);
  }
  expect(scan).not.toHaveBeenCalled();
});

it('skips looking for multicenter joins in an ordinary export', () => {
  const doc = new Doc();
  const scan = vi.spyOn(doc.atoms, 'values');
  expect(haptoJoins(doc, { map: [] })).toEqual([]);
  expect(scan).not.toHaveBeenCalled();
});

it('keeps loose-atom warnings and skips searching for loose atoms in a fully bonded drawing', () => {
  const doc = new Doc(), length = doc.style.bondLength;
  const ring = doc.edit('Draw', () => {
    // A cyclohexane ring (PubChem CID 8078), drawn as a regular hexagon.
    const ids = Array.from({ length: 6 }, (_, i) => {
      const angle = i * Math.PI / 3;
      return doc.addAtom(length * Math.cos(angle), length * Math.sin(angle)).id;
    });
    ids.forEach((id, i) => doc.addBond(id, ids[(i + 1) % ids.length]));
    return ids;
  });
  const checks = new StructureChecks(doc);
  checks.update();
  const nearby = vi.spyOn(doc, 'atomsNear');
  checks.recheck(ring);
  expect(checks.update()).toEqual([]);
  expect(nearby.mock.calls.every(([, radius]) => radius <= length)).toBe(true);

  // An extra carbon is a placeholder for a mark inside the ring.
  const loose = doc.edit('Draw', () => doc.addAtom(0, 0));
  checks.update();
  expect(checks.forAtom(loose)).toContain('This atom is inside a ring and not joined to it.');
});

it('uses the same outline for label placement and bond trimming', () => {
  // A is sample text for geometry.
  const layout = layoutLabel(labelSpec(6, 'A', 0, 0, 1, 1)!, [], 10, () => 6);
  const outlines = labelInk(layout);
  const own = ownInk(layout, 1, outlines);
  expect(own).toHaveLength(1);
  expect(own[0]).toBe(outlines[0]);
  expect(own).toEqual(ownInk(layout, 1));
});

it('skips the orbital bond scan and still clears a stored flag in one undoable edit', () => {
  const doc = new Doc();
  // Ethene, PubChem CID 6325. The sigma flag represents drawing style.
  const bond = doc.edit('Draw', () => doc.addBond(doc.addAtom(0, 0).id, doc.addAtom(14, 0).id, 2));
  const scan = vi.spyOn(doc.bonds, 'values');
  doc.edit('Move', () => doc.updateAtom(bond.a1, { y: 1 }));
  expect(scan).not.toHaveBeenCalled();

  doc.bulk(() => doc.updateBond(bond.id, { sigma: true }));
  const other = new Doc();
  other.swap(doc);
  other.edit('Move', () => other.updateAtom(bond.a1, { y: 2 }));
  expect(other.bonds.get(bond.id)?.sigma).toBeUndefined();
  expect(other.undo()).toBe(true);
  expect(other.atoms.get(bond.a1)?.y).toBe(1);
  expect(other.bonds.get(bond.id)?.sigma).toBe(true);
  expect(other.redo()).toBe(true);
  expect(other.bonds.get(bond.id)?.sigma).toBeUndefined();
});
