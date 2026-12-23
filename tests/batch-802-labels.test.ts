// @vitest-environment jsdom
// Coordinators batch #802 (chemistry file formats, 3 of 5): labels and stereo in molfiles (#683).
// Molfile syntax follows BIOVIA CTfile Formats (2020): bond stereo 3 is "cis or trans (either)";
// V3000 MDLV30/STERACn collections are and (racemic) groups, which RDKit writes as CXSMILES "&1:".
// Drawings are built here in code and the molfiles read with RDKit (an independent reader).
// Expected molecule: 1-chloro-2-fluoroethane, FCCCl (its name gives the structure: IUPAC 2013
// recommendations, substitutive nomenclature).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { smilesMolfile, toMolfile } from '../src/chem/molfile';
import { ACS_1996 } from '../src/style';

let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
const canon = (text: string): string => { const m = RDKit.get_mol(text); try { return m.get_smiles(); } finally { m.delete(); } };
const L = 30;

describe('molfile: a label with two bonds (#683)', () => {
  it('Copy as SMILES BeginAttach F-CH2CH2-Cl: the Cl goes to the carbon its bond meets', () => {
    const d = new Doc();
    d.bulk(() => {
      const f = d.addAtom(0, 0, 9), c = d.addAtom(L, 0, 6), cl = d.addAtom(2 * L, 0, 17);
      d.updateAtom(c.id, { label: 'CH2CH2' });
      d.addBond(f.id, c.id);
      // (character 3 is the second C of CH2CH2)
      d.addBond(c.id, cl.id, 1, 'solid', { beginAttach: 3 });
    });
    const ids = new Set(d.atoms.keys());
    expect(canon(toMolfile(d, ids).molblock)).toBe(canon('FCCCl'));
    expect(canon(toMolfile(d, ids, '', { files: true }).molblock)).toBe(canon('FCCCl'));
  });
});

describe('molfile: a double bond inside a label (#683)', () => {
  it('CH=CHCH3 on a carbon is written "either" (3), so no E or Z is made up', () => {
    const d = new Doc();
    d.bulk(() => { const a = d.addAtom(0, 0, 6), b = d.addAtom(L, 0, 6); d.updateAtom(b.id, { label: 'CH=CHCH3' }); d.addBond(a.id, b.id); });
    const mb = toMolfile(d, new Set(d.atoms.keys())).molblock;
    expect(mb).toMatch(/^ +\d+ +\d+ +2 +3$/m);
    expect(canon(mb)).not.toMatch(/[/\\]/);
  });
});

describe('Copy as SMILES: a Rac chiral flag (#683)', () => {
  it('keeps the racemate as an and group, not one enantiomer', () => {
    const d = new Doc();
    d.style = { ...ACS_1996 };
    d.bulk(() => {
      const ca = d.addAtom(0, 0), me = d.addAtom(-L * 0.87, L / 2), n = d.addAtom(0, -L, 7), c = d.addAtom(L * 0.87, L / 2), o1 = d.addAtom(L * 1.73, 0, 8), o2 = d.addAtom(L * 0.87, L * 1.5, 8);
      d.addBond(ca.id, me.id, 1, 'hashWedge'); d.addBond(ca.id, n.id); d.addBond(ca.id, c.id); d.addBond(c.id, o1.id, 2); d.addBond(c.id, o2.id);
      d.addShape({ kind: 'symbol', symbol: 'Racemic', x1: L, y1: L * 2, x2: L * 2, y2: L * 2.8 });
    });
    const m = RDKit.get_mol(smilesMolfile(d, d.atoms.keys()).molblock);
    try { expect(m.get_cxsmiles()).toMatch(/&1:/); } finally { m.delete(); }
  });
});

describe('molfile: a CH=CH label between two atoms (#683)', () => {
  it('F-CH=CH-Cl with the Cl on the second carbon is written "either", with no E or Z made up', () => {
    const d = new Doc();
    d.bulk(() => {
      const f = d.addAtom(0, 0, 9), c = d.addAtom(L, 0, 6), cl = d.addAtom(2 * L, 0, 17);
      d.updateAtom(c.id, { label: 'CH=CH' });
      d.addBond(f.id, c.id);
      d.addBond(c.id, cl.id, 1, 'solid', { beginAttach: 3 });
    });
    const mb = toMolfile(d, new Set(d.atoms.keys())).molblock;
    expect(canon(mb)).toBe(canon('FC=CCl'));
  });
  it('an azide or isocyanate label gets no "either" bond, and a bond index past the label\'s end tells no atom', () => {
    for (const label of ['N3', 'NCO']) {
      const d = new Doc();
      d.bulk(() => { const a = d.addAtom(0, 0, 6), b = d.addAtom(L, 0, 7); d.updateAtom(b.id, { label }); d.addBond(a.id, b.id); });
      expect(toMolfile(d, new Set(d.atoms.keys())).molblock, label).not.toMatch(/^ +\d+ +\d+ +2 +3$/m);
    }
    const d = new Doc();
    d.bulk(() => {
      const f = d.addAtom(0, 0, 9), c = d.addAtom(L, 0, 6), cl = d.addAtom(2 * L, 0, 17);
      d.updateAtom(c.id, { label: 'CH2CH2' });
      d.addBond(f.id, c.id);
      d.addBond(c.id, cl.id, 1, 'solid', { beginAttach: 50 });
    });
    expect(canon(toMolfile(d, new Set(d.atoms.keys())).molblock)).toBe(canon('FCCCl')); // (an ethane-1,2-diyl, IUPAC Blue Book 2013, P-29.3.2.2, joined by its place on the page)
  });
});
