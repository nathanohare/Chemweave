// @vitest-environment jsdom
// Coordinators batch #1238 (chemistry file formats, medium): η-bonded anions on chalcogen ends and
// labelled carbons, and Chem4Word hydrogen counts for a carbon labelled C.
// Chemistry: cyclopentadienyl is C5H5⁻, allyl C3H5⁻, methylcyclopentadienyl C6H7⁻ and
// phenylcyclopentadienyl C11H9⁻, so ferrocene is C10H10Fe, (allyl)(Cp)Fe C8H10Fe, methylferrocene
// C11H12Fe and phenylferrocene C16H14Fe; 1,3-dimethylallyl is C5H9⁻ (Elschenbroich, Organometallics, 3rd ed., Wiley-VCH 2006,
// ch. 15). Formate is HCO2⁻ and dithioformate HCS2⁻ (IUPAC, Nomenclature of Inorganic Chemistry,
// 2005, IR-8 and Table IX), so CpFe(HCO2) is C6H6FeO2 and CpFe(HCS2) C6H6FeS2. Structures are made up here in code.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { writeMolFile } from '../src/io/chem-formats';
import { bondHapto } from '../src/chem/hapto';
import { formulaFromJson } from '../src/chem/formula';
import * as cml from '../src/io/cml';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const formulaOf = (molblock: string) => {
  const m = RDKit.get_mol(molblock);
  try { return m && m.is_valid() ? formulaFromJson(m.get_json()).formula : null; } finally { m?.delete(); }
};
/** The formula the engine's molfile and a saved molfile each read back as. */
const formulas = (d: Doc) => [formulaOf(toMolfile(d, d.atoms.keys()).molblock), formulaOf(writeMolFile(d).text)];
/** A circled Cp bonded η⁵ to `metal`, its five carbons returned. */
const cp = (d: Doc, metal: number, dy: number) => {
  const L = d.style.bondLength;
  const r = Array.from({ length: 5 }, (_, i) => { const t = (-90 + i * 72) * Math.PI / 180; return d.addAtom(Math.cos(t) * L * 0.85, Math.sin(t) * L * 0.34 + dy).id; });
  r.forEach((a, i) => d.addBond(a, r[(i + 1) % 5], 1.5, 'solid', { circle: true }));
  bondHapto(d, metal, r);
  return r;
};

describe('η³ chains whose ends are O or S', () => {
  it('give CpFe(η³-formate) C6H6FeO2 and its dithioformate C6H6FeS2, not one H on each O or S', () => {
    for (const [z, want] of [[8, 'C6H6FeO2'], [16, 'C6H6FeS2']] as const) {
      const d = new Doc();
      d.edit('a', () => {
        const fe = d.addAtom(0, 0, 26).id;
        cp(d, fe, 30);
        const o1 = d.addAtom(-14, -30, z).id, c = d.addAtom(0, -38).id, o2 = d.addAtom(14, -30, z).id;
        d.addBond(o1, c, 1);
        d.addBond(c, o2, 1);
        bondHapto(d, fe, [o1, c, o2]);
      });
      expect(formulas(d)).toEqual([want, want]);
    }
  });
});

describe('labelled carbons as the η-bonded anion', () => {
  it('gives an allyl whose ends are labelled CH2, with Cp on Fe, C8H10Fe', () => {
    const d = new Doc();
    d.edit('a', () => {
      const fe = d.addAtom(0, 0, 26).id;
      cp(d, fe, 30);
      const a = d.addAtom(-14, -30, 6, { label: 'CH2' }).id, c = d.addAtom(0, -38).id, b = d.addAtom(14, -30, 6, { label: 'CH2' }).id;
      d.addBond(a, c, 1.5);
      d.addBond(c, b, 1.5);
      bondHapto(d, fe, [a, c, b]);
    });
    expect(formulas(d)).toEqual(['C8H10Fe', 'C8H10Fe']);
  });

  it('gives an allyl drawn with single bonds and labelled CH2–CH–CH2, or with CMe ends, its hydrogens in both molfiles', () => {
    // (allyl C3H5 and 1,3-dimethylallyl C5H9 on CpFe: C8H10Fe and C10H14Fe)
    for (const [labels, order, want] of [[['CH2', 'CH', 'CH2'], 1, 'C8H10Fe'], [['CMe', null, 'CMe'], 1.5, 'C10H14Fe']] as const) {
      const d = new Doc();
      d.edit('a', () => {
        const fe = d.addAtom(0, 0, 26).id;
        cp(d, fe, 30);
        const ids = [-14, 0, 14].map((x, i) => d.addAtom(x, i === 1 ? -38 : -30, 6, labels[i] ? { label: labels[i]! } : {}).id);
        d.addBond(ids[0], ids[1], order);
        d.addBond(ids[1], ids[2], order);
        bondHapto(d, fe, ids);
      });
      expect(formulas(d)).toEqual([want, want]);
    }
  });

  it('gives ferrocene with one Cp carbon labelled CMe or CPh C11H12Fe and C16H14Fe', () => {
    for (const [label, want] of [['CMe', 'C11H12Fe'], ['CPh', 'C16H14Fe']] as const) {
      const d = new Doc();
      d.edit('a', () => {
        const fe = d.addAtom(0, 0, 26).id;
        cp(d, fe, 30);
        const r = cp(d, fe, -30);
        d.updateAtom(r[0], { label });
      });
      expect(formulas(d)).toEqual([want, want]);
    }
  });
});

describe('Kekulé rings and η-bonded ligands in files', () => {
  it('keeps the hydrogen on each bare C of Kekulé benzene', () => {
    const d = new Doc();
    d.bulk(() => {
      const r = Array.from({ length: 6 }, (_, i) => d.addAtom(15 * Math.cos(i * Math.PI / 3), 15 * Math.sin(i * Math.PI / 3), 6, { label: 'C' }).id);
      r.forEach((a, i) => d.addBond(a, r[(i + 1) % 6], i % 2 ? 1 : 2));
    });
    // Benzene, C6H6 (PubChem CID 241).
    expect(formulas(d)).toEqual(['C6H6', 'C6H6']);
    expect(cml.writeCml(d.contents(), 'g').match(/hydrogenCount="1"/g)).toHaveLength(6);
  });

  it('keeps the hydrogens on both Kekulé Cp rings labeled C', () => {
    const d = new Doc();
    d.bulk(() => {
      const fe = d.addAtom(0, 0, 26).id;
      for (const dy of [-30, 30]) {
        const r = cp(d, fe, dy);
        r.forEach((a, i) => {
          d.updateAtom(a, { label: 'C' });
          d.updateBond(d.bondBetween(a, r[(i + 1) % 5])!.id, { order: i % 2 ? 2 : 1, circle: false });
        });
      }
    });
    // Ferrocene, C10H10Fe (PubChem CID 7611).
    expect(formulas(d)).toEqual(['C10H10Fe', 'C10H10Fe']);
  });

  it('writes both terminal oxygens of carbonate without hydrogen', () => {
    const d = new Doc();
    d.bulk(() => {
      const fe = d.addAtom(0, 0, 26).id;
      cp(d, fe, 30);
      const a = d.addAtom(-15, -25, 8).id, c = d.addAtom(0, -32).id, b = d.addAtom(15, -25, 8).id;
      d.addBond(a, c);
      d.addBond(c, b);
      d.addBond(c, d.addAtom(0, -47, 8).id, 2);
      bondHapto(d, fe, [a, c, b]);
    });
    // Carbonate CO3²⁻ (IUPAC Red Book 2005, IR-8), Cp C5H5⁻ (PubChem, cyclopentadienide).
    expect(formulas(d)).toEqual(['C6H5FeO3', 'C6H5FeO3']);
    expect(writeMolFile(d).text.match(/\bVAL=1\b/g)).toHaveLength(2);
  });

  it('attaches a one-bond abbreviation to its own Cp carbon', () => {
    // Ferrocene C10H10Fe (PubChem CID 7611), replacing one H by the named group
    // (IUPAC Blue Book 2013, P-29 and P-65, substituent groups and carboxylic acids).
    for (const [label, want] of [['CO2Me', 'C12H12FeO2'], ['COMe', 'C12H12FeO'], ['CF3', 'C11H9F3Fe'], ['CN', 'C11H9FeN'], ['COOH', 'C11H10FeO2']]) {
      const d = new Doc();
      d.bulk(() => {
        const fe = d.addAtom(0, 0, 26).id;
        cp(d, fe, 30);
        d.updateAtom(cp(d, fe, -30)[0], { label });
      });
      expect([label, ...formulas(d)]).toEqual([label, want, want]);
    }
  });

  it('writes neutral η⁴ and η⁶ ligands with their double bonds', () => {
    // 1,3-Butadiene C4H6 (PubChem CID 7845), benzene C6H6 (PubChem CID 241).
    for (const [n, want] of [[4, 'C4H6Fe'], [6, 'C6H6Fe']] as const) {
      const d = new Doc();
      d.bulk(() => {
        const r = Array.from({ length: n }, (_, i) => d.addAtom(15 * Math.cos(i * Math.PI / 3), 15 * Math.sin(i * Math.PI / 3)).id);
        for (let i = 1; i < n; i++) d.addBond(r[i - 1], r[i], n === 4 ? 1.5 : 1);
        if (n === 6) d.addBond(r[5], r[0]);
        bondHapto(d, d.addAtom(20, 30, 26).id, r);
      });
      const separate = toMolfile(d, d.atoms.keys(), '', { files: true, multicentres: false }).molblock;
      expect([...formulas(d), formulaOf(separate)]).toEqual([want, want, want]);
      expect(separate).not.toMatch(/M  CHG|CHG=/);
    }
  });
});

describe('Chem4Word CML: a carbon labelled C', () => {
  it('gives every carbon of ferrocene labelled C its hydrogen, as the molfile does', () => {
    const d = new Doc();
    d.edit('a', () => {
      const fe = d.addAtom(0, 0, 26).id;
      for (const dy of [30, -30]) for (const a of cp(d, fe, dy)) d.updateAtom(a, { label: 'C' });
    });
    const counts = [...cml.writeCml(d.contents(), 'g').matchAll(/<cml:atom [^>]*elementType="C"[^>]*\/>/g)].map((m) => /hydrogenCount="(\d+)"/.exec(m[0])?.[1]);
    expect(counts).toEqual(Array(10).fill('1'));
  });

  it('writes a benzene carbon labelled C as the ring\'s other carbons, not with no hydrogens', () => {
    const d = new Doc();
    const L = d.style.bondLength;
    d.edit('a', () => {
      const r = Array.from({ length: 6 }, (_, i) => d.addAtom(Math.cos(i * Math.PI / 3) * L, Math.sin(i * Math.PI / 3) * L).id);
      r.forEach((a, i) => d.addBond(a, r[(i + 1) % 6], 1.5, 'solid', { circle: true }));
      d.updateAtom(r[0], { label: 'C' });
    });
    // (the ring's carbons, circled, are left to the reader's count: none is written for any of them)
    const atoms = [...cml.writeCml(d.contents(), 'g').matchAll(/<cml:atom [^>]*\/>/g)].map((m) => m[0]);
    expect(atoms).toHaveLength(6);
    expect(atoms.filter((a) => /hydrogenCount=/.test(a))).toEqual([]);
  });
});
