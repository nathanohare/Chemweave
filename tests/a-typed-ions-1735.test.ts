// @vitest-environment jsdom
//
// Ions typed as plain text, the charge's digit straight after a count: SO42- is sulfate, SO₄²⁻. The
// formulas and charges are the ions' own, by name, from Greenwood and Earnshaw, Chemistry of the
// Elements, 2nd ed. (sulfate ch. 15, tetrachloroplatinate and hexacyanoferrates ch. 25 to 27, mercury(I)
// ch. 29), written in Hill order by hand; the structures are read by the chemistry engine (RDKit).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { formulaFromJson } from '../src/chem/formula';
import { countElectrons } from '../src/chem/electrons';
import { atomWarnings } from '../src/chem/warnings';
import { elementNumber } from '../src/chem/elements';
import { labelGraph, labelPieces, tokenize } from '../src/chem/labels';
import { readSpecies, splitCharge } from '../src/chem/species';
import { labelWithoutCharge } from '../src/chem/hydrogen-count';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const drawn = (label: string) => { const doc = new Doc(); return { doc, id: doc.edit('Draw', () => doc.addAtom(0, 0, 6, { label }).id) }; };
/** A label's formula and charge, and what the app warns of. */
function read(label: string): [string, number, string[]] {
  const { doc, id } = drawn(label), m = RDKit.get_mol(toMolfile(doc, [id]).molblock);
  const f = formulaFromJson(m.get_json());
  m.delete();
  return [f.formula.split(' ')[0].replace(/[+−]$/, ''), f.charge, atomWarnings(doc, doc.atoms.get(id)!)];
}

/** Typed, Hill formula, charge. */
const IONS: [string, string, number][] = [
  ['SO42-', 'O4S', -2], ['SO42−', 'O4S', -2], ['SO32-', 'O3S', -2], ['S2O32-', 'O3S2', -2], ['CO32-', 'CO3', -2], ['PO43-', 'O4P', -3], ['HPO42-', 'HO4P', -2],
  ['SiO44-', 'O4Si', -4], ['SiO32-', 'O3Si', -2], ['BO33-', 'BO3', -3], ['AsO43-', 'AsO4', -3], ['SeO42-', 'O4Se', -2],
  ['CrO42-', 'CrO4', -2], ['Cr2O72-', 'Cr2O7', -2], ['MnO42-', 'MnO4', -2], ['UO22+', 'O2U', 2],
  ['PtCl42-', 'Cl4Pt', -2], ['CuCl42-', 'Cl4Cu', -2], ['ZnCl42-', 'Cl4Zn', -2], ['HgI42-', 'HgI4', -2], ['SiF62-', 'F6Si', -2], ['BeF42-', 'BeF4', -2],
  ['Fe(CN)63-', 'C6FeN6', -3], ['Fe(CN)64-', 'C6FeN6', -4], ['Fe(CO)42-', 'C4FeO4', -2], ['Co(NH3)63+', 'CoH18N6', 3], ['Cu(H2O)62+', 'CuH12O6', 2],
  ['Hg22+', 'Hg2', 2], ['S22-', 'S2', -2], ['S42-', 'S4', -2], ['Se22-', 'Se2', -2], ['O22-', 'O2', -2], ['C22-', 'C2', -2],
];

describe('an ion typed with its charge straight after a count', () => {
  it('has the formula and charge of the ion, with no warning', () => {
    for (const [label, formula, charge] of IONS) expect([label, ...read(label)]).toEqual([label, formula, charge, []]);
  });

  it('is drawn with the count lowered and the charge raised', () => {
    const { doc, id } = drawn('SO42-');
    expect(labelPieces(doc.atoms.get(id)!.label!, undefined).map((p) => [p.text, p.sub ? 'sub' : p.sup ? 'sup' : ''])).toEqual([['S', ''], ['O', ''], ['4', 'sub'], ['2−', 'sup']]);
  });

  it('has the same body and charge in text and for the hydrogen count', () => {
    for (const [label, , charge] of IONS) {
      const body = label.slice(0, -2);
      expect(splitCharge(label), label).toEqual({ body, charge });
      expect(labelWithoutCharge(label, tokenize(label).map((t) => elementNumber(t.text)).find((z) => z !== undefined && z > 1)!), label).toBe(body);
    }
    for (const [text, , charge] of IONS.filter(([t]) => /^(SO4|CO3|PO4|HPO4|PtCl4|Hg2|S4)/.test(t))) expect(readSpecies(text), text).toMatchObject({ charge });
  });

  it('on a structure is a phosphate or arsenate ester with both charges on its own oxygens', () => {
    for (const [label, smiles] of [['OPO32-', 'COP(=O)([O-])[O-]'], ['OAsO32-', 'CO[As](=O)([O-])[O-]'], ['PO32-', 'CP(=O)([O-])[O-]']]) {
      const doc = new Doc();
      const id = doc.edit('Draw', () => { const c = doc.addAtom(0, 0), x = doc.addAtom(20, 0, 6, { label }); doc.addBond(c.id, x.id, 1); return x.id; });
      const canon = (t: string) => { const m = RDKit.get_mol(t); const out = m?.get_smiles(); m?.delete(); return out; };
      expect([label, canon(toMolfile(doc, [...doc.atoms.keys()]).molblock), atomWarnings(doc, doc.atoms.get(id)!)]).toEqual([label, canon(smiles), []]);
    }
  });

  it('puts the charge on an atom that can have it: no halogen or oxygen has 2−', () => {
    for (const label of ['SiF62-', 'BeF42-', 'SiO44-', 'SiO32-', 'SeO42-']) {
      // no source needed: fluorine and oxygen in one bond, of 7 and 6 electrons, take at most one more
      for (const a of labelGraph(label)!.atoms) if (a.z === 8 || a.z === 9) expect([label, a.charge >= -1]).toEqual([label, true]);
    }
  });

  it('gives the metal its charge in the electron count', () => {
    const count = (label: string) => { const { doc, id } = drawn(label); return countElectrons(doc, id)[0]; };
    // tetrachloroplatinate(II) is d8, hexacyanoferrate(III) d5 and hexacyanoferrate(II) d6 (ibid., ch. 27 and 25)
    expect(count('PtCl42-')).toMatchObject({ charge: -2, oxidation: 2, dn: 8 });
    expect(count('Fe(CN)63-')).toMatchObject({ charge: -3, oxidation: 3, dn: 5 });
    expect(count('Fe(CN)64-')).toMatchObject({ charge: -4, oxidation: 2, dn: 6 });
    // the same ion in brackets
    expect(count('[PtCl4]2−')).toMatchObject({ charge: -2, oxidation: 2, dn: 8 });
    expect(count('[Fe(CN)6]4-')).toMatchObject({ charge: -4, oxidation: 2, dn: 6 });
    // tetracarbonylferrate is Fe(−2), d10 (ch. 25 and 19), the bis(phosphine) and bipyridine cations Pd(II), d8, and
    // Cu(II), d9, tetraamminecopper too (ch. 27 and 28), and tris(oxalato)ferrate(III) d5 (ch. 25)
    expect(count('Fe(CO)42−')).toMatchObject({ charge: -2, oxidation: -2, dn: 10 });
    expect(count('Pd(PPh3)22+')).toMatchObject({ charge: 2, oxidation: 2, dn: 8 });
    for (const label of ['Cu(bpy)22+', '[Cu(NH3)4]2+']) expect(count(label), label).toMatchObject({ charge: 2, oxidation: 2, dn: 9 });
    expect(count('Fe(C2O4)33-')).toMatchObject({ charge: -3, oxidation: 3, dn: 5 });
  });
});

describe('digits before a sign that count atoms', () => {
  it('stay a count', () => {
    // no source needed: a count of 1 is not written, nor a charge of 1 with its number
    for (const [label, count, charge] of [['NH4+', 4, '+'], ['NO3-', 3, '-'], ['C10H22+', 22, '+'], ['C5H12+', 12, '+'], ['C30H52O26-', 26, '-'], ['NBu4+', 4, '+'], ['C60-', 60, '-'], ['Fe(CO)12-', 12, '-'], ['N3-', 3, '-']] as const) {
      const last = tokenize(label).at(-1)!;
      expect([label, last.count, last.charge]).toEqual([label, count, charge]);
    }
    expect(tokenize('Fe3+')).toMatchObject([{ text: 'Fe', count: 1, charge: '3+' }]);
  });

  it('stay the fluorines of the BArF anion', () => {
    // tetrakis[3,5-bis(trifluoromethyl)phenyl]borate, C32H12BF24−: four C8H3F6 on boron
    expect(read('BArF24-').slice(0, 2)).toEqual(['C32H12BF24', -1]);
    expect(readSpecies('BArF24-')).toMatchObject({ charge: -1 });
  });

  it('are said to be unread in a cluster, not read as so many atoms', () => {
    for (const label of ['Sn94-', 'Bi53+', 'I42+', 'C602-', 'B12H122-', 'ReH92-']) { const { doc, id } = drawn(label); expect(atomWarnings(doc, doc.atoms.get(id)!).join(), label).toContain('can\'t be read as chemistry'); }
  });
});
