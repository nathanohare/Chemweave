// @vitest-environment jsdom
// Atomic numbers throughout follow the IUPAC periodic table of the elements.
import { expect, it } from 'vitest';
import { Doc } from '../src/model';
import { bondHapto } from '../src/chem/hapto';
import { toMolfile } from '../src/chem/molfile';
import { countElectrons } from '../src/chem/electrons';
import { atomWarnings } from '../src/chem/warnings';
import { captionReading } from '../src/chem/species';
import { docToScene, readKet, readMolfile, readMrv, sceneToDoc, writeKetFile, writeMolFile, writeMrvFile } from '../src/io/chem-formats';

function arrow(d: Doc, hidden = false) {
  return d.addArrow({ tail: { x: 60, y: 0 }, head: { x: 180, y: 0 }, headStyle: 'full', tailStyle: 'none',
    headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5, hidden });
}

it('keeps a hidden molecule without assigning it to the shown reaction', () => {
  const d = new Doc();
  d.bulk(() => {
    d.addAtom(30, 0);
    d.addAtom(210, 0);
    d.addAtom(48, 0, 8, { ole: { id: 1, prog: 'ChemDraw.Document.6.0', hidden: true } });
    arrow(d);
  });
  const { scene } = docToScene(d);
  expect(scene.mols).toHaveLength(3);
  expect(scene.mols.filter((m) => m.role === 'reactant')).toHaveLength(1);
  expect(scene.mols.find((m) => m.atoms[0].sym === 'O')?.role).toBeUndefined();
});

it('keeps a hidden reaction condition out of the list of molecules', () => {
  const d = new Doc();
  const c = d.edit('Reaction', () => {
    d.addAtom(30, 0);
    d.addAtom(210, 0);
    arrow(d, true);
    return d.addCaption({ x: 105, y: -10, runs: [{ text: 'NaCl' }],
      ole: { id: 1, prog: 'ChemDraw.Document.6.0', hidden: true } });
  });
  expect(captionReading(d, c)).toMatchObject({ species: null, why: 'arrow' });
  expect(docToScene(d).scene.mols).toHaveLength(2);
});

it('does not turn a hidden note into visible MRV or KET text', () => {
  const d = new Doc();
  d.bulk(() => {
    d.addAtom(0, 0);
    d.addCaption({ x: 30, y: 0, runs: [{ text: 'Hidden note' }], hidden: true });
    d.addCaption({ x: 30, y: 30, runs: [{ text: 'Shown note' }] });
  });
  for (const file of [writeKetFile(d), writeMrvFile(d)]) {
    expect(file.text).not.toContain('Hidden note');
    expect(file.text).toContain('Shown note');
  }
});

it('opens the ionic representation of a propargyl complex in MRV and KET', () => {
  const d = new Doc();
  d.bulk(() => {
    const pd = d.addAtom(0, 20, 46).id;
    const c = [-20, 0, 20].map((x) => d.addAtom(x, -10).id);
    d.addBond(c[0], c[1], 1);
    d.addBond(c[1], c[2], 3);
    bondHapto(d, pd, c);
  });
  // PubChem, propyne, C3H4. Removing H+ gives the propargyl anion, C3H3−.
  for (const scene of [readMrv(writeMrvFile(d).text), readKet(writeKetFile(d).text)]) {
    const back = sceneToDoc(scene!, d.style).doc;
    expect([...back.atoms.values()].map((a) => a.charge).filter(Boolean).sort()).toEqual([-1, 1]);
    expect([...back.bonds.values()].map((b) => b.order).sort()).toEqual([1, 3]);
  }
});

it('respects the zero hydrogens of a bare N label at a hapto chain end', () => {
  // BIOVIA CTfile Formats, stated valence and hydrogen count. The input N is neutral.
  const d = new Doc();
  const n = d.edit('Chain', () => {
    const fe = d.addAtom(0, 20, 26).id;
    const a = d.addAtom(-20, 0, 7, { label: 'N' }).id;
    const b = d.addAtom(0, -10).id;
    const c = d.addAtom(20, 0, 7, { label: 'NH' }).id;
    d.addBond(a, b, 1.5);
    d.addBond(b, c, 1.5);
    bondHapto(d, fe, [a, b, c]);
    return a;
  });
  const ex = toMolfile(d, d.atoms.keys());
  expect(readMolfile(ex.molblock)!.atoms[ex.map.indexOf(n)].charge ?? 0).toBe(0);
});

it.each([['N2', 7, 3], ['O2', 8, 2], ['P2', 15, 3], ['S2', 16, 2]] as const)('writes the diatomic bond of %s', (label, z, order) => {
  // Chemistry of the Elements, 2nd ed., chapters 11, 12, 14 and 15, diatomic molecules.
  const d = new Doc();
  d.bulk(() => d.addBond(d.addAtom(0, 0, z, { label }).id, d.addAtom(30, 0, 46).id, 1, 'dative'));
  const m = readMolfile(writeMolFile(d).text, { keepSup: true })!;
  expect(m.bonds.find((b) => !b.dative)?.order).toBe(order);
});

it('keeps both nitrogen-15 atoms and the mass on the contracted label', () => {
  // IUPAC Red Book 2005, IR-3.2, mass-number notation. NIST, nitrogen isotopes.
  const d = new Doc();
  d.bulk(() => d.addBond(d.addAtom(0, 0, 7, { label: 'N2', isotope: 15 }).id, d.addAtom(30, 0, 46).id, 1, 'dative'));
  const saved = writeMolFile(d).text;
  expect(readMolfile(saved, { keepSup: true })!.atoms.filter((a) => a.sym === 'N').map((a) => a.iso)).toEqual([15, 15]);
  expect(readMolfile(saved)!.atoms.find((a) => a.sym === 'N2')?.iso).toBe(15);
});

it.each([['PdCl2', 'Cl2Pd', 'Pd'], ['NiBr2', 'Br2Ni', 'Ni']])('counts ligands in %s and %s', (first, last, symbol) => {
  // Inorganic Chemistry, 5th ed., section 13.3.1, Method B. Group 10 plus two X ligands gives 12 electrons.
  for (const label of [first, last]) {
    const d = new Doc();
    const a = d.edit('Label', () => d.addAtom(0, 0, 6, { label }));
    expect(countElectrons(d, a.id)[0]).toMatchObject({ symbol, electrons: 12, x: 2 });
  }
});

it('warns about an additional bond on a four-ligand aluminum label', () => {
  const d = new Doc();
  const a = d.edit('Label', () => d.addAtom(0, 0, 13, { label: 'Me2AlCl2' }));
  expect(atomWarnings(d, a).join(' ')).not.toContain('Al already has four bonds');
  d.edit('Bond', () => {
    const cl = d.addAtom(20, 0, 17);
    d.addBond(a.id, cl.id);
    d.addBond(cl.id, d.addAtom(40, 0, 22).id);
  });
  expect(atomWarnings(d, a).join(' ')).toContain('Al already has four bonds');
});
