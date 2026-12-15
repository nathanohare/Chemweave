// @vitest-environment jsdom
// Coordinators batch #1239 (chemistry file formats, low): η³ ligands in molfiles (propargyl,
// allene, amidinate) and kept ChemDraw objects in a CDXML file written with single quotes.
// Structures and files are made up here in code.
// Chemistry:
// - Propargyl is C3H3 (propyne C3H4, PubChem, propyne, less one H); as an η³ ligand the anion
//   C3H3⁻, so (η³-propargyl)PdCl is C3H3ClPd. Allene, propa-1,2-diene, is C3H4 (PubChem,
//   propadiene), a neutral ligand, so allene on PdCl is C3H4ClPd.
// - Formamidine is CH4N2 (PubChem, formamidine); the amidinate HN–CH–NH⁻ is CH3N2⁻, and
//   cyclopentadienide is C5H5⁻ (PubChem, cyclopentadienide), so the made-up CpFe(amidinate) here,
//   Fe²⁺ with the two anions, is CH3N2 + C5H5 + Fe = C6H8FeN2.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { writeMolFile } from '../src/io/chem-formats';
import { bondHapto } from '../src/chem/hapto';
import { formulaFromJson } from '../src/chem/formula';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const formulaOf = (mb: string) => {
  const m = RDKit.get_mol(mb);
  try { return m && m.is_valid() ? formulaFromJson(m.get_json()).formula : null; } finally { m?.delete(); }
};
/** The formula the engine's molfile and a saved molfile each read back as. */
const formulas = (d: Doc) => [formulaOf(toMolfile(d, d.atoms.keys()).molblock), formulaOf(writeMolFile(d).text)];
/** Three carbons bonded η³ to a PdCl, drawn with these two bond orders, listed in this order. */
const onPdCl = (o1: number, o2: number, order: number[]) => {
  const d = new Doc();
  d.edit('a', () => {
    const pd = d.addAtom(0, 20, 46).id;
    d.addBond(pd, d.addAtom(-30, 20, 17).id, 1);
    const c = [d.addAtom(-20, -10).id, d.addAtom(0, -20).id, d.addAtom(20, -10).id];
    d.addBond(c[0], c[1], o1);
    d.addBond(c[1], c[2], o2);
    bondHapto(d, pd, order.map((i) => c[i]));
  });
  return d;
};

describe('an η³-propargyl in a molfile is the anion C3H3⁻', () => {
  it('gives (η³-propargyl)PdCl drawn CH2–C≡CH the formula C3H3ClPd, whichever atom is listed first', () => {
    for (const order of [[0, 1, 2], [2, 1, 0], [1, 0, 2]]) expect([order, ...formulas(onPdCl(1, 3, order))]).toEqual([order, 'C3H3ClPd', 'C3H3ClPd']);
  });
});

describe('an allene drawn C=C=C on a hapto centre is left as drawn', () => {
  it('gives allene on PdCl the formula C3H4ClPd, not an allyl\'s C3H5ClPd', () => {
    expect(formulas(onPdCl(2, 2, [0, 1, 2]))).toEqual(['C3H4ClPd', 'C3H4ClPd']);
  });
  it('still writes an allyl drawn C=C–C as the anion C3H5⁻ (allyl C3H5, propene C3H6 less one H; PubChem, propene)', () => {
    expect(formulas(onPdCl(2, 1, [0, 1, 2]))).toEqual(['C3H5ClPd', 'C3H5ClPd']);
  });
});

describe('an η³-amidinate HN–CH–NH takes an NH end as the anion', () => {
  it('gives the amidinate drawn with 1½ bonds on CpFe the formula C6H8FeN2', () => {
    for (const o of [1.5, 1]) {
      const d = new Doc();
      d.edit('a', () => {
        const L = d.style.bondLength;
        const fe = d.addAtom(0, 0, 26).id;
        const n1 = d.addAtom(-20, -30, 7).id, c = d.addAtom(0, -40).id, n2 = d.addAtom(20, -30, 7).id;
        d.updateAtom(n1, { label: 'NH' });
        d.updateAtom(n2, { label: 'NH' });
        d.addBond(n1, c, o === 1 ? 2 : o);
        d.addBond(c, n2, o);
        bondHapto(d, fe, [n1, c, n2]);
        const cp = Array.from({ length: 5 }, (_, i) => { const t = (-90 + i * 72) * Math.PI / 180; return d.addAtom(Math.cos(t) * L * 0.85, Math.sin(t) * L * 0.34 + 30).id; });
        for (let i = 0; i < 5; i++) d.addBond(cp[i], cp[(i + 1) % 5], 1.5, 'solid', { circle: true });
        bondHapto(d, fe, cp);
      });
      expect([o, ...formulas(d)]).toEqual([o, 'C6H8FeN2', 'C6H8FeN2']);
    }
  });
});

describe('CDXML written with single quotes, saved in place twice', () => {
  it('keeps the file\'s bracketed group once, not a second copy on the next save', async () => {
    const { readCdxml } = await import('../src/io/cdxml');
    const { writeCdxml } = await import('../src/io/cdxml-write');
    const { adoptSaved } = await import('../src/io/document-file');
    const file = "<?xml version='1.0'?><CDXML><page><fragment id='9'><n id='1' p='100 100'/><n id='2' p='120 100'/><b id='3' B='1' E='2'/></fragment><bracketedgroup id='20' BracketedObjectIDs='1' BracketUsage='Unspecified'/></page></CDXML>";
    const { doc } = readCdxml(file);
    const first = writeCdxml(doc);
    expect(first.match(/<bracketedgroup/g)).toHaveLength(1);
    adoptSaved(doc, first);
    expect(writeCdxml(doc).match(/<bracketedgroup/g)).toHaveLength(1);
  });
});
