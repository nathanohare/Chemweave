// The compound records whose formula, molar mass or structure was not the named compound's: stray charges,
// radicals, bare metal atoms, isomers added up and mixtures (coordinators #1688).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { COMPOUND_RECORDS, constantsRow, type CompoundRecord } from '../src/kb/compounds';
import { EXTRA_RECORDS } from '../src/kb/compounds-extra';
import { readFlashPoint } from '../src/chem/bench';
import { withoutSolutions } from '../src/chem/source-values';

const ALL: CompoundRecord[] = [...COMPOUND_RECORDS, ...EXTRA_RECORDS];
const byCid = (cid: number): CompoundRecord => ALL.find((r) => r.cid === cid)!;
const is = (cid: number) => { const r = byCid(cid); return [r.formula, r.mw]; };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);

// (molar masses from the IUPAC abridged standard atomic weights, CIAAW 2021)
describe('compound records', () => {
  it('Oxone is the triple salt that is sold, 2KHSO5·KHSO4·K2SO4', () => {
    // (K 5 × 39.098, H 3 × 1.008, O 18 × 15.999, S 4 × 32.06)
    expect(is(23712892)).toEqual(['H3K5O18S4', 614.74]);
  });
  it('salts have no charge left over', () => {
    // lead tetraacetate, (NH4)6Mo7O24, Cu2CO3(OH)2, HCo(CO)4, ZnO2
    expect([11025, 485454, 156614043, 76958330, 14809].map(is)).toEqual([
      ['C8H12O8Pb', 443.38], ['H24Mo7N6O24', 1163.86], ['CH2Cu2O5', 221.11], ['C4HCoO4', 171.98], ['O2Zn', 97.38],
    ]);
  });
  it('isomers sold together are not added up', () => {
    // butenes, propyne with propadiene, demeton-O and -S, demeton-methyl, dinocap, the propene trimers and tetramers
    expect([6435908, 62152, 24722, 24692, 156614068, 26374, 22833307].map(is)).toEqual([
      ['C4H8', 56.11], ['C3H4', 40.06], ['C8H19O3PS2', 258.33], ['C6H15O3PS2', 230.28], ['C18H24N2O6', 364.4], ['C9H18', 126.24], ['C12H24', 168.32],
    ]);
    // alitame: one molecule, not the hydrate's two with five of water
    expect(is(20055408)).toEqual(['C14H25N3O4S', 331.43]);
  });
  it('a mixture of different compounds has no formula or molar mass, and its row still opens', () => {
    for (const cid of [73422990, 24670, 60202781, 127053480, 56841539, 16212386, 61565]) expect(constantsRow(byCid(cid)), byCid(cid).name).toMatchObject({ formula: null, mw: null, smiles: null });
  });
  it('a commercial product\'s flash point is not the compound\'s, in Physical Constants and the Analysis panel', () => {
    // (HSDB: diacetone alcohol 66 °C open cup, 8 °C for the commercial grade; vernolate "252 °F 0C", open cup, 122 °C)
    for (const [cid, c] of [[31256, 66], [25246088, 122]] as const) {
      const r = byCid(cid);
      expect(Number(constantsRow(r).flash), r.name).toBeCloseTo(c, 0);
      expect(readFlashPoint([withoutSolutions(r.flash!.text)]), r.name).toBeCloseTo(c, 0);
    }
    // endrin and the 2,4-D salt are solids sold in flammable solvents; 1,3-propanediol's source gives two values that disagree
    for (const cid of [12358480, 16180, 10442]) expect(constantsRow(byCid(cid)).flash, byCid(cid).name).toBeNull();
    // a product named after the value leaves it, as the only one there is
    expect(withoutSolutions('149 °C (OPEN CUP) /TECHNICAL PRODUCT/')).toBe('149 °C (OPEN CUP) /TECHNICAL PRODUCT/');
  });
  it('lead compounds have their molar mass to two decimals', () => {
    // (Pb 207.2; basic lead acetate, lead phosphate and lead acetate: PubChem CID 5284406, 24009, 9317)
    expect([5284406, 24009, 9317].map(is)).toEqual([['C4H10O8Pb3', 807.72], ['O8P2Pb3', 811.54], ['C4H6O4Pb', 325.29]]);
  });

  it('no record has a charge left over, a radical or a bare metal atom beside other parts, but the ones reviewed here', () => {
    // ions by name; a chromium complex sold as a solution, whose structure is not published
    const IONS = [15939 /* paraquat */, 1130 /* thiamine */, 6000 /* tubocurarine */, 3723261 /* stearatochromium chloride */];
    // stable radicals: TEMPO, nitrogen dioxide, nitric oxide, chlorine dioxide
    const RADICALS = [2724126, 3032552, 145068, 24870];
    // metals in oxidation state 0 with their ligands: Pd(PPh3)4, Ni(cod)2, Fe(CO)5, Ni(CO)4
    const ZERO = [11979704, 6433264, 26040, 26039];
    const metal = (z: number) => !(z <= 2 || (z >= 5 && z <= 10) || (z >= 14 && z <= 18) || (z >= 32 && z <= 36) || (z >= 52 && z <= 54) || z === 85);
    const wrong: string[] = [];
    for (const r of ALL) {
      if (/[-+]\d*$/.test(r.formula ?? '') && !IONS.includes(r.cid)) wrong.push(`${r.name}: ${r.formula}`);
      const m = r.smiles ? RDKit.get_mol(r.smiles) : null;
      if (!m) continue;
      let atoms: { z?: number; chg?: number; nRad?: number }[], bonds: { atoms: number[] }[];
      // (the engine's own defaults: carbon, no charge, no unpaired electron)
      try { ({ atoms, bonds = [] } = JSON.parse(m.get_json()).molecules[0]); } finally { m.delete(); }
      const z = (i: number) => atoms[i].z ?? 6;
      if (atoms.reduce((q, a) => q + (a.chg ?? 0), 0) && !IONS.includes(r.cid)) wrong.push(`${r.name}: charged`);
      if (atoms.length < 2) continue; // (an element)
      const bonded = new Set(bonds.flatMap((b) => b.atoms));
      if (atoms.some((a, i) => a.nRad && !metal(z(i)) && !([15, 33].includes(z(i)) && a.chg)) && !RADICALS.includes(r.cid)) wrong.push(`${r.name}: a radical`);
      if (atoms.some((a, i) => metal(z(i)) && !a.chg && !bonded.has(i)) && !ZERO.includes(r.cid)) wrong.push(`${r.name}: a bare metal atom`);
    }
    expect(wrong).toEqual([]);
  });
});
