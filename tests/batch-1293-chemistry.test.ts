// @vitest-environment jsdom
// Atomic numbers throughout follow the IUPAC periodic table of the elements.
import { createRequire } from 'node:module';
import { expect, it } from 'vitest';
import { Doc } from '../src/model';
import { bondHapto } from '../src/chem/hapto';
import { toMolfile } from '../src/chem/molfile';
import { countElectrons } from '../src/chem/electrons';
import { atomWarnings } from '../src/chem/warnings';
import { captionReading } from '../src/chem/species';
import { writeCdxml } from '../src/io/cdxml-write';
import { docToScene, readKet, readMolfile, readMrv, sceneToDoc, writeKetFile, writeMolFile, writeMrvFile, writeSdfFile } from '../src/io/chem-formats';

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

it.each([['on its own', { hidden: true }], ['with its ChemDraw object', { ole: { id: 1, prog: 'ChemDraw.Document.6.0', hidden: true } }]])('keeps text set to Chemical and hidden %s out of an SD file', (_, hidden) => {
  const d = new Doc();
  d.bulk(() => {
    d.addAtom(0, 0);
    d.addCaption({ x: 60, y: 0, runs: [{ text: 'NaCl' }], chem: true, ...hidden });
    d.addCaption({ x: 120, y: 0, runs: [{ text: 'KBr' }], chem: true });
  });
  // (the atom and the KBr that shows)
  expect(writeSdfFile(d).text.match(/\$\$\$\$/g)).toHaveLength(2);
});

it('writes the reaction that shows, not a hidden arrow drawn before it', () => {
  const d = new Doc();
  d.bulk(() => {
    for (const [y, z, hidden] of [[0, 8, true], [300, 7, false]] as const) {
      d.addAtom(30, y, z);
      d.addAtom(210, y, z);
      const r = arrow(d, hidden);
      d.updateArrow(r.id, { tail: { x: 60, y }, head: { x: 180, y } });
    }
  });
  const { scene } = docToScene(d);
  expect(scene.mols.filter((m) => m.role).map((m) => m.atoms[0].sym)).toEqual(['N', 'N']);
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
    expect(file.notes?.join(' ')).toContain('1 hidden text box was left out');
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

it('keeps the bonds and hydrogens of a hapto chain with bare N or P ends', async () => {
  // The drawing's own atoms: a bare N or P shows no hydrogen, NH one and the middle CH one; the chain is
  // delocalized, so written out it has one double bond (IUPAC Red Book 2005, IR-10.2.5, eta ligands).
  const RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
  const hydrogens: Record<string, number> = { N: 0, NH: 1, P: 0, PH: 1 };
  for (const [a1, a2] of [['N', 'N'], ['N', 'NH'], ['NH', 'N'], ['P', 'P'], ['P', 'PH']]) for (const fromFile of [false, true]) {
    const d = new Doc();
    d.edit('Chain', () => {
      const z = a1[0] === 'N' ? 7 : 15, kept = fromFile ? { fileLabel: true } : {};
      const fe = d.addAtom(0, 20, 26).id;
      const a = d.addAtom(-20, 0, z, { label: a1, ...kept }).id, b = d.addAtom(0, -10).id, c = d.addAtom(20, 0, z, { label: a2, ...kept }).id;
      d.addBond(a, b, 1.5);
      d.addBond(b, c, 1.5);
      bondHapto(d, fe, [a, b, c]);
    });
    const name = `${a1} ${a2} from a file: ${fromFile}`, want = 1 + hydrogens[a1] + hydrogens[a2];
    for (const text of [toMolfile(d, d.atoms.keys()).molblock, writeMolFile(d).text]) {
      const file = readMolfile(text)!;
      expect(file.bonds.filter((b) => !b.endpts && !b.dative).map((b) => b.order).sort(), name).toEqual([1, 2]);
    }
    const m = RDKit.get_mol(toMolfile(d, d.atoms.keys()).molblock);
    const mh = RDKit.get_mol(m.get_molblock());
    const { atoms } = JSON.parse(mh.get_json()).molecules[0] as { atoms: { impHs?: number }[] };
    // (the chain only: iron, first, takes none)
    expect(atoms.reduce((t, x) => t + (x.impHs ?? 0), 0), name).toBe(want);
    m.delete(); mh.delete();
  }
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
  // (brackets keep a ligand whole beside a halide: Pd, two L or one, and its X)
  expect(count('Cl(Ph3P)2Rh')).toMatchObject({ symbol: 'Rh', electrons: 14, l: 2, x: 1 });
  expect(count('Cl(Ph3P)Pd')).toMatchObject({ symbol: 'Pd', electrons: 13, l: 1, x: 1 });
  expect(count('ClHPd')).toMatchObject({ symbol: 'Pd', electrons: 12, x: 2 });
  // (a methoxide or hydroxide written from its far end is that ligand, one X, not Me and O)
  for (const label of ['MeOPd', 'HOPd']) expect(count(label), label).toMatchObject({ symbol: 'Pd', electrons: 11, x: 1 });
  // (PhI may be iodobenzene, ClPh a chlorophenyl)
  for (const label of ['PhIPd', 'MeClPd', 'ClPhPd', 'PhMePd', 'F3CPd', 'Cl0Pd', 'O2Pd']) {
    expect(count(label), label).toMatchObject({ electrons: 10, ligands: [] });
    expect(count(label).notes.join(' '), label).toContain(`The label ${label} isn't read for its ligands.`);
  }
});

it('warns about an additional bond on a four-ligand aluminum label', () => {
  // Aluminum's ate complexes hold four groups, AlCl4− (Chemistry of the Elements, 2nd ed., ch. 7).
  // (a chloride bridging to titanium, and a plain carbon)
  for (const bridged of [true, false]) {
    const d = new Doc();
    const a = d.edit('Label', () => d.addAtom(0, 0, 13, { label: 'Me2AlCl2' }));
    expect(atomWarnings(d, a)).toEqual([]);
    d.edit('Bond', () => {
      const next = d.addAtom(20, 0, bridged ? 17 : 6);
      d.addBond(a.id, next.id);
      if (bridged) d.addBond(next.id, d.addAtom(40, 0, 22).id);
    });
    expect(atomWarnings(d, a)).toEqual(['Al in “Me2AlCl2” has 5 bonds (max 4)']);
  }
});
