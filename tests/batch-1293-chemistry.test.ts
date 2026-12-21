// @vitest-environment jsdom
// Atomic numbers throughout follow the IUPAC periodic table of the elements.
import { expect, it } from 'vitest';
import { Doc } from '../src/model';
import { bondHapto } from '../src/chem/hapto';
import { toMolfile } from '../src/chem/molfile';
import { countElectrons } from '../src/chem/electrons';
import { atomWarnings } from '../src/chem/warnings';
import { captionReading } from '../src/chem/species';
import { writeCdxml } from '../src/io/cdxml-write';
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

it('writes a shown reaction to CDXML without the hidden molecule beside its arrow', () => {
  const d = new Doc();
  let hidden = 0;
  d.bulk(() => {
    d.addAtom(30, 0);
    d.addAtom(210, 0);
    hidden = d.addAtom(48, 0, 8, { ole: { id: 1, prog: 'ChemDraw.Document.6.0', hidden: true } }).id;
    arrow(d);
  });
  const file = new DOMParser().parseFromString(writeCdxml(d), 'application/xml');
  const names = [...file.querySelectorAll('step')].map((s) => s.getAttribute('ReactionStepReactants'));
  expect(names).toHaveLength(1);
  const frag = file.getElementById(String(hidden))?.parentElement ?? [...file.querySelectorAll('n')].find((n) => n.getAttribute('Element') === '8')!.parentElement!;
  expect(names[0]!.split(' ')).toHaveLength(1);
  expect(names[0]).not.toBe(frag.getAttribute('id'));
});

it('still reads a hidden arrow with what is hidden round it', () => {
  const d = new Doc();
  d.bulk(() => {
    d.addAtom(30, 0);
    d.addAtom(210, 0, 8, { ole: { id: 1, prog: 'ChemDraw.Document.6.0', hidden: true } });
    arrow(d, true);
  });
  const { scene } = docToScene(d);
  expect(scene.mols.map((m) => m.role).sort()).toEqual(['product', 'reactant']);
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
  expect(captionReading(d, c)).toMatchObject({ species: null, why: 'tied' });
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

it.each([['PdCl2', 'Cl2Pd', 'Pd'], ['NiBr2', 'Br2Ni', 'Ni']])('counts ligands in %s and %s', (first, last, symbol) => {
  // Inorganic Chemistry, 5th ed., section 13.3.1, Method B. Group 10 plus two X ligands gives 12 electrons.
  for (const label of [first, last]) {
    const d = new Doc();
    const a = d.edit('Label', () => d.addAtom(0, 0, 6, { label }));
    expect(countElectrons(d, a.id)[0]).toMatchObject({ symbol, electrons: 12, x: 2 });
  }
});

it('reads a ligand written before its metal only where it splits whole', () => {
  // L and X ligands: Green, J. Organomet. Chem. 1995, 500, 127. Ph3P is a two-electron L ligand; group 10 d10.
  const count = (label: string) => {
    const d = new Doc();
    const a = d.edit('Label', () => d.addAtom(0, 0, 6, { label }));
    return countElectrons(d, a.id)[0];
  };
  expect(count('(Ph3P)2Pd')).toMatchObject({ symbol: 'Pd', electrons: 14, l: 2 });
  expect(count('MePd')).toMatchObject({ symbol: 'Pd', electrons: 11, x: 1 });
  // (a methoxide written from its far end isn't Me and O)
  for (const label of ['MeOPd', 'F3CPd', 'HOPd', 'Cl0Pd', 'O2Pd']) {
    expect(count(label), label).toMatchObject({ electrons: 10, ligands: [] });
    expect(count(label).notes.join(' '), label).toContain(`The label ${label} isn't read for its ligands.`);
  }
});

it('warns about an additional bond on a four-ligand aluminum label', () => {
  // Aluminum's ate complexes hold four groups, AlCl4− (Chemistry of the Elements, 2nd ed., ch. 7).
  const d = new Doc();
  const a = d.edit('Label', () => d.addAtom(0, 0, 13, { label: 'Me2AlCl2' }));
  expect(atomWarnings(d, a)).toEqual([]);
  d.edit('Bond', () => {
    const cl = d.addAtom(20, 0, 17);
    d.addBond(a.id, cl.id);
    d.addBond(cl.id, d.addAtom(40, 0, 22).id);
  });
  expect(atomWarnings(d, a)).toEqual(['Al in “Me2AlCl2” has 5 bonds (max 4)']);
});
