// Structure chemistry mediums, coordinators #1241 ([C] batch 36). Drawings are made up here in code.
// Chemistry: carbon is tetravalent, a thioether's S divalent, and an amine N gives a metal its lone
// pair as a σ-donor, an L ligand (Clayden, Organic Chemistry, 2nd ed., ch. 4; Miessler, Inorganic
// Chemistry, 5th ed., ch. 9 and 13; Green, J. Organomet. Chem. 1995, 500, 127). Stannane SnH₄,
// plumbane PbH₄ and methylstannane CH₃SnH₃ are tin(IV) and lead(IV) hydrides (Greenwood & Earnshaw,
// Chemistry of the Elements, 2nd ed., ch. 10); alane AlH₃ an aluminum(III) hydride (ch. 7); dimethyl
// sulfone CH₃SO₂CH₃ a sulfur(VI) compound (ch. 15).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import * as warnings from '../src/chem/warnings';
import * as electrons from '../src/chem/electrons';
import * as labelTip from '../src/chem/label-tip';
import { toMolfile } from '../src/chem/molfile';
import { formulaFromJson } from '../src/chem/formula';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const formulaOf = (doc: Doc): string => {
  const m = RDKit.get_mol(toMolfile(doc, [...doc.atoms.keys()]).molblock);
  expect(m).toBeTruthy();
  try { return formulaFromJson(m.get_json()).formula; } finally { m.delete(); }
};

describe('Check Structure counts a bond at a later atom of a label on that atom', () => {
  // propylamine, CH₃–CH₂CH₂NH₂, drawn as a 2-aminoethyl label NH2CH2CH2 with the line at its last CH2: every atom has its valence
  it('does not say the N of NH2CH2CH2 has 4 bonds when the line meets the far CH2', () => {
    const doc = new Doc();
    let l = 0;
    doc.edit('d', () => {
      const c = doc.addAtom(0, 0, 6), a = doc.addAtom(20, 0, 6, { label: 'NH2CH2CH2' });
      doc.addBond(c.id, a.id, 1, 'solid', { endAttach: 6 });
      l = a.id;
    });
    expect(warnings.atomWarnings(doc, doc.atoms.get(l)!).filter(warnings.isTooMany)).toEqual([]);
  });

  // two lines to that CH2 give its carbon 5 bonds (2 H, the C before it and 2): a warning on the carbon
  it('still warns when the later atom has too many bonds', () => {
    const doc = new Doc();
    let l = 0;
    doc.edit('d', () => {
      const c1 = doc.addAtom(0, 0, 6), c2 = doc.addAtom(0, 20, 6), a = doc.addAtom(20, 0, 6, { label: 'NH2CH2CH2' });
      doc.addBond(c1.id, a.id, 1, 'solid', { endAttach: 6 });
      doc.addBond(c2.id, a.id, 1, 'solid', { endAttach: 6 });
      l = a.id;
    });
    const too = warnings.atomWarnings(doc, doc.atoms.get(l)!).filter(warnings.isTooMany);
    expect(too.length).toBe(1);
    expect(too[0]).toMatch(/^C\b/);
  });
});

describe('the molfile writer keeps the hydrogens a tin or lead label states', () => {
  it('writes SnH4 as stannane and PbH4 as plumbane', () => {
    for (const [z, label, formula] of [[50, 'SnH4', 'H4Sn'], [82, 'PbH4', 'H4Pb']] as const) {
      const doc = new Doc();
      doc.edit('d', () => { doc.addAtom(0, 0, z, { label }); });
      expect(formulaOf(doc)).toBe(formula);
    }
  });

  it('writes CH3–SnH3 as methylstannane, CH₆Sn', () => {
    const doc = new Doc();
    doc.edit('d', () => {
      const c = doc.addAtom(0, 0, 6), sn = doc.addAtom(20, 0, 50, { label: 'SnH3' });
      doc.addBond(c.id, sn.id);
    });
    expect(formulaOf(doc)).toBe('CH6Sn');
  });

  // methyl on PtHCl(PPh₃)₂, a platinum(II) hydride (Chatt & Shaw, J. Chem. Soc. 1962, 5075): CH₃ + Pt, H, Cl and
  // two P(C₆H₅)₃, C₃₇H₃₄ClP₂Pt, keeping the Pt–H
  it('keeps the hydride of a bonded PtHCl(PPh3)2 label', () => {
    const doc = new Doc();
    doc.edit('d', () => {
      const c = doc.addAtom(0, 0, 6), pt = doc.addAtom(20, 0, 78, { label: 'PtHCl(PPh3)2' });
      doc.addBond(c.id, pt.id);
    });
    expect(formulaOf(doc)).toBe('C37H34ClP2Pt');
  });

  it('writes AlH3 as alane', () => {
    const doc = new Doc();
    doc.edit('d', () => { doc.addAtom(0, 0, 13, { label: 'AlH3' }); });
    expect(formulaOf(doc)).toBe('AlH3');
  });

  // a bare Sn with three methyls states no hydrogen: the trimethyltin radical, (CH₃)₃Sn, C₃H₉Sn
  it('adds no hydrogen to a bare Sn label', () => {
    const doc = new Doc();
    doc.edit('d', () => {
      const sn = doc.addAtom(0, 0, 50, { label: 'Sn' });
      for (const [x, y] of [[20, 0], [-10, 17], [-10, -17]]) doc.addBond(doc.addAtom(x, y, 6).id, sn.id);
    });
    expect(formulaOf(doc)).toBe('C3H9Sn');
  });
});

describe('a line to the S of CH2SCH3 joins the first carbon, as a thioether S has no room', () => {
  // CH₃–CH₂SCH₃, ethyl methyl sulfide, C₃H₈S: not a sulfonium with an H more
  it('writes ethyl methyl sulfide', () => {
    const doc = new Doc();
    doc.edit('d', () => {
      const c = doc.addAtom(0, 0, 6), a = doc.addAtom(20, 0, 6, { label: 'CH2SCH3' });
      doc.addBond(c.id, a.id, 1, 'solid', { endAttach: 3 });
    });
    expect(formulaOf(doc)).toBe('C3H8S');
  });

  // CH₃–SO₂CH₃ drawn as CH3SO2 with the line at its S: dimethyl sulfone, C₂H₆O₂S, the S already past its lowest valence
  it('still joins a line to the S of a sulfone label at the S', () => {
    const doc = new Doc();
    doc.edit('d', () => {
      const c = doc.addAtom(0, 0, 6), a = doc.addAtom(20, 0, 6, { label: 'CH3SO2' });
      doc.addBond(c.id, a.id, 1, 'solid', { endAttach: 3 });
    });
    expect(formulaOf(doc)).toBe('C2H6O2S');
  });
});

describe('Electron Count and the label tip read a metal line to the N of CH2NH2 as an L ligand', () => {
  // Pt with a plain line to the amine N of CH2NH2, as the molfile writer saves it (N→Pt): a neutral
  // L ligand, Pt(0), d¹⁰, 10 + 2 = 12 electrons, not an X ligand (Pt(I), 11)
  it('counts Pt–N of CH2NH2 as ML, Pt(0), 12 electrons', () => {
    const doc = new Doc();
    let pt = 0;
    doc.edit('d', () => {
      const l = doc.addAtom(14, 0, 6, { label: 'CH2NH2' }), p = doc.addAtom(50, 0, 78);
      doc.addBond(l.id, p.id, 1, 'solid', { beginAttach: 3 });
      pt = p.id;
    });
    const [c] = electrons.countElectrons(doc, pt);
    expect([c.l, c.x, c.oxidation, c.electrons]).toEqual([1, 0, 0, 12]);
  });

  // 2-aminoethyl chelating Pt by its C (X) and its N (L), with a chloride (X): the N's line takes none
  // of the label's valence in the tooltip, as in the count (Pt(II), MLX₂, 14 electrons)
  it('gives the N line of a C,N-chelating CH2CH2NH2 no valence in the label tip', () => {
    const doc = new Doc();
    let pt = 0, lab = 0;
    doc.edit('d', () => {
      const l = doc.addAtom(14, 0, 6, { label: 'CH2CH2NH2' }), p = doc.addAtom(50, 0, 78), cl = doc.addAtom(70, 0, 17);
      doc.addBond(p.id, cl.id);
      doc.addBond(l.id, p.id, 1, 'solid', { beginAttach: 0 });
      doc.addBond(l.id, p.id, 1, 'solid', { beginAttach: 6 });
      pt = p.id; lab = l.id;
    });
    const [c] = electrons.countElectrons(doc, pt);
    expect([c.l, c.x, c.oxidation, c.electrons]).toEqual([1, 2, 2, 14]);
    expect(labelTip.labelTipBonds(doc, doc.atoms.get(lab)!)).toEqual([1, 0]);
  });
});
