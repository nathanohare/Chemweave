// @vitest-environment jsdom

// Solids typed as a label (GeO, SiS, NpO2) with no hydrogens of their own making, and hydrides, halides and other
// labels that bridge two metals, also to an aluminum with four bonds (coordinators #1781).

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { formulaFromJson } from '../src/chem/formula';
import { labelGraph } from '../src/chem/labels';
import { toMolfile } from '../src/chem/molfile';
import { readSpecies, speciesFormula } from '../src/chem/species';
import { addMolfile } from '../src/io/chem-formats';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

function formula(doc: Doc, files = false): string {
  const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys(), '', { files }).molblock);
  try { return m?.is_valid() ? formulaFromJson(m.get_json()).formula : 'INVALID'; } finally { m?.delete(); }
}
function typed(label: string): string {
  const doc = new Doc();
  doc.edit('p', () => { doc.addAtom(0, 0, 6, { label }); });
  return formula(doc);
}

describe('solids typed as a label', () => {
  // (each formula is its own: N. N. Greenwood and A. Earnshaw, Chemistry of the Elements, 2nd ed., 1997: GeO, GeS, SiS, SiS2
  // and SiSe2 in chapters 9 and 10, PrO2 in chapter 30, NpO2, NpO3 and Am2S3 in chapter 31)
  it.each([['GeO', 'GeO'], ['GeS', 'GeS'], ['SiO', 'OSi'], ['SiS', 'SSi'], ['SiS2', 'S2Si'], ['SiSe2', 'Se2Si'], ['SiO2', 'O2Si'], ['GeO2', 'GeO2'], ['Am2S3', 'Am2S3'], ['Cm2Se3', 'Cm2Se3']])('%s has no hydrogens', (label, want) => {
    expect(typed(label)).toBe(want);
    expect(speciesFormula(readSpecies(label)!)).toBe(want);
  });
  // (no source needed: NpO2, NpO3 and PrO2 here are formulas, the atoms the label itself writes, not SMILES)
  it.each([['NpO2', 'NpO2'], ['NpO3', 'NpO3'], ['PrO2', 'O2Pr']])('%s is the oxide, not a naphthyl or propyl compound', (label, want) => {
    expect(typed(label)).toBe(want);
    expect(speciesFormula(readSpecies(label)!)).toBe(want);
  });
  it('Pr2O5, which is no oxide of praseodymium, is left unread', () => {
    // (its highest oxide is PrO2: the same, chapter 30)
    expect(labelGraph('Pr2O5', 0)).toBeNull();
    expect(readSpecies('Pr2O5')).toBeNull();
  });
  it('the organic groups with the same letters stay as they were', () => {
    // (no source needed, the atoms the letters stand for: peroxyacetyl, dipropyl ether, dipropyl trisulfide and a propoxy group)
    for (const [label, want] of [['AcO2', 'C2H3O3'], ['Pr2O', 'C6H14O'], ['Pr2S3', 'C6H14S3'], ['PrO', 'C3H7O']]) expect(typed(label), label).toBe(want);
  });
});

/** Two metals (a symbol: drawn, else a label) joined by the label `x`, and by `y` too if given. */
function bridge(x: string, metals: [string, string], y?: string, wedge = -1): Doc {
  const doc = new Doc();
  const Z: Record<string, number> = { Li: 3, Pd: 46, Ti: 22, Al: 13, Mg: 12, Sn: 50 };
  doc.edit('p', () => {
    const [a, b] = metals.map((m, k) => doc.addAtom(40 * k, 0, Z[m] ?? 6, Z[m] ? {} : { label: m }).id);
    const ends = [doc.addAtom(20, 15, 6, { label: x }).id];
    if (y !== undefined) ends.push(doc.addAtom(20, -15, 6, y ? { label: y } : {}).id);
    let k = 0;
    for (const e of ends) for (const m of [a, b]) doc.addBond(e, m, 1, k++ === wedge ? 'wedge' : 'solid');
  });
  return doc;
}

describe('a label bridging two metals', () => {
  it.each([['F', 'FLi2'], ['H', 'HLi2']])('%s between two lithiums has no hydrogen more, in the engine or a file', (x, want) => {
    for (const files of [false, true]) expect(formula(bridge(x, ['Li', 'Li']), files), String(files)).toBe(want);
  });
  // (dimers of R2AlX, each bridge an X ligand to one aluminum and an L ligand to the other: C. Elschenbroich,
  // Organometallics, 3rd ed., 2006, section 7.2; the formulas are two of Me2AlX)
  it.each([['Cl', 'C4H12Al2Cl2'], ['F', 'C4H12Al2F2'], ['H', 'C4H14Al2'], ['NMe2', 'C8H24Al2N2'], ['OMe', 'C6H18Al2O2'], ['SPh', 'C16H22Al2S2']])('(Me2Al%s)2 is a ring of four-coordinate aluminums', (x, want) => {
    for (const al of ['AlMe2', 'Me2Al']) for (const wedge of [-1, 0, 3]) {
      const doc = bridge(x, [al, al], x, wedge);
      expect(formula(doc), `${al} ${wedge}`).toBe(want);
      // (and once saved as a MOL file and opened)
      const back = new Doc();
      back.edit('o', () => { addMolfile(back, toMolfile(doc, doc.atoms.keys(), '', { files: true }).molblock, 0, 0); });
      expect(formula(back), `${al} ${wedge} opened`).toBe(want);
    }
  });
  it('between a transition metal and AlMe2 gives its pair to the aluminum, whichever line was drawn first', () => {
    // (the ring of the Tebbe reagent, Cp2Ti(CH2)(Cl)AlMe2, without its Cp: F. N. Tebbe et al., J. Am. Chem. Soc. 1978, 100, 3611)
    for (const [x, want] of [['Cl', 'C3H8AlClTi'], ['SMe', 'C4H11AlSTi'], ['OMe', 'C4H11AlOTi']]) {
      for (const metals of [['Ti', 'AlMe2'], ['AlMe2', 'Ti'], ['Ti', 'Me2Al'], ['Me2Al', 'Ti']] as [string, string][]) expect(formula(bridge(x, metals, '')), `${x} ${metals}`).toBe(want);
    }
  });
  it('two bridges between AlMe2 and another metal give the aluminum one pair, not two', () => {
    // (each formula is the atoms drawn; an aluminum with four bonds takes one lone pair, Elschenbroich, as above)
    for (const [x, y, want] of [['SPh', 'SPh', 'C14H16AlLiS2'], ['OMe', 'OMe', 'C4H12AlLiO2'], ['Cl', 'Cl', 'C2H6AlCl2Li'], ['Cl', 'H', 'C2H7AlClLi']]) {
      for (const metals of [['Li', 'AlMe2'], ['Me2Al', 'Li']] as [string, string][]) expect(formula(bridge(x, metals, y)), `${x} ${y} ${metals}`).toBe(want);
    }
    // (one of the pairs drawn as an arrow already, on either bridge, and one bridge drawn as an atom)
    for (const k of [0, 1, 2, 3]) {
      const doc = bridge('Cl', ['AlMe2', 'AlMe2'], 'Cl');
      const b = [...doc.bonds.values()][k];
      doc.edit('arrow', () => { doc.updateBond(b.id, { display: 'dative' }); });
      expect(formula(doc), `arrow ${k}`).toBe('C4H12Al2Cl2');
    }
    for (const first of [0, 1]) {
      const doc = bridge('Cl', ['Ti', 'AlMe2'], 'Cl');
      const cl = [...doc.atoms.values()].filter((a) => a.label === 'Cl')[first];
      doc.edit('atom', () => { doc.updateAtom(cl.id, { label: undefined, z: 17 }); });
      expect(formula(doc), `atom ${first}`).toBe('C2H6AlCl2Ti');
    }
  });
  it('a hydride of aluminum keeps the hydrogens in its label, and a drawn charge stands for the pair (two chlorides on two Me2Al−, 2− in all)', () => {
    expect(formula(bridge('H', ['AlH2', 'AlH2'], 'H'))).toBe('Al2H6');
    const doc = bridge('Cl', ['AlMe2', 'AlMe2'], 'Cl');
    doc.edit('charge', () => { for (const a of doc.atoms.values()) if (a.label === 'AlMe2') doc.updateAtom(a.id, { charge: -1 }); });
    expect(formula(doc)).toBe('C4H12Al2Cl2 2−');
  });
  // (the atoms drawn, no hydrogen more, and the charge drawn: two of Me2AlX, Elschenbroich, as above)
  it.each([['F', 'C4H12Al2F2'], ['H', 'C4H14Al2'], ['I', 'C4H12Al2I2'], ['SPh', 'C16H22Al2S2'], ['SMe', 'C6H18Al2S2'], ['OH', 'C4H14Al2O2'], ['NH2', 'C4H16Al2N2'], ['PPh2', 'C28H32Al2P2'], ['OMe', 'C6H18Al2O2'], ['Br', 'C4H12Al2Br2']])('two %s on AlMe2 with the − charge drawn on one aluminum or both have no hydrogen more', (x, want) => {
    for (const charged of [1, 2]) {
      const doc = bridge(x, ['AlMe2', 'AlMe2'], x);
      doc.edit('charge', () => { for (const a of [...doc.atoms.values()].filter((b) => b.label === 'AlMe2').slice(0, charged)) doc.updateAtom(a.id, { charge: -1 }); });
      expect(formula(doc), String(charged)).toBe(want + (charged === 1 ? '−' : ' 2−'));
    }
  });
  it('gives the same structure whichever line was drawn first', () => {
    const smiles = (doc: Doc) => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); try { return m.get_smiles() as string; } finally { m.delete(); } };
    for (const x of ['F', 'H', 'Cl', 'OMe', 'SPh']) expect(smiles(bridge(x, ['Ti', 'Pd'])), x).toBe(smiles(bridge(x, ['Pd', 'Ti'])));
  });
  it('between metals without a fourth bond, OMe keeps the hydrogens of tin, and a file opens with the same formula', () => {
    // (H3Sn-OMe-SnH3 as drawn: three hydrogens on each tin)
    expect(formula(bridge('OMe', ['Sn', 'Sn']))).toBe('CH9OSn2');
    for (const m of ['Mg', 'Al'] as const) {
      const doc = bridge('OMe', [m, m]), back = new Doc();
      back.edit('o', () => { addMolfile(back, toMolfile(doc, doc.atoms.keys(), '', { files: true }).molblock, 0, 0); });
      expect(formula(back), m).toBe(formula(doc));
    }
  });
});
