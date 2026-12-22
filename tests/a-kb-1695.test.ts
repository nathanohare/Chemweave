// Knowledge Base records whose name didn't say what their formula and molar mass were for (coordinators #1695).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { COMPOUND_RECORDS, constantsRow, type CompoundRecord } from '../src/kb/compounds';
import { EXTRA_RECORDS, extraConstantRows } from '../src/kb/compounds-extra';

const ALL: CompoundRecord[] = [...COMPOUND_RECORDS, ...EXTRA_RECORDS];
const byCid = (cid: number): CompoundRecord => ALL.find((r) => r.cid === cid)!;
const is = (cid: number) => { const r = byCid(cid); return [r.name, r.formula, r.mw]; };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);

// (molar masses from the IUPAC abridged standard atomic weights, CIAAW 2021)
describe('what a compound record is of', () => {
  it('calcium silicate, mercurous nitrate and zirconium oxychloride hexahydrate have their own formula and mass', () => {
    // CaSiO3 40.078 + 28.085 + 3 × 15.999; Hg2(NO3)2 2 × 200.59 + 2 × 62.004; ZrOCl2·6H2O 178.12 + 6 × 18.015
    expect([73415800, 25247, 24180708].map(is)).toEqual([
      ['Calcium Silicate', 'CaO3Si', 116.16], ['Mercurous nitrate', 'Hg2N2O6', 525.19], ['Zirconium oxychloride hexahydrate', 'Cl2H12O7Zr', 286.21],
    ]);
  });
  it('a hydrate or an acid salt says so in its name', () => {
    expect([53393272, 23689119, 73415808, 516881].map(is)).toEqual([
      ['Potassium osmate dihydrate', 'H4K2O6Os', 368.45], ['Monosodium glutamate monohydrate', 'C5H10NNaO5', 187.13],
      ['Antimony potassium tartrate trihydrate', 'C8H10K2O15Sb2', 667.87], ['Potassium dihydrogen arsenate', 'AsH2KO4', 180.03],
    ]);
    expect([byCid(14817).name, byCid(38078).name]).toEqual(['Phosphorus sulfide (P2S5, molecule P4S10)', 'Glyphosate isopropylammonium (Roundup)']);
  });
  it('a mixture or a material of varying composition has no formula, mass or structure', () => {
    // carbon black, palladium on carbon, aflatoxins, benzalkonium chloride, calcium polysulfide, chlorinated paraffins, copper naphthenate, gentamicin,
    // mica, perlite, toxaphene, amosite, bacillomycin, taxine, iron sorbitex, sucrose acetate isobutyrate
    for (const cid of [172866199, 23938, 14421, 3014024, 121494065, 6537497, 71586776, 3467, 131842327, 121596494, 5284469, 131633415, 3086051, 6433563, 20715017, 31339]) {
      expect(constantsRow(byCid(cid)), byCid(cid).name).toMatchObject({ formula: null, mw: null, smiles: null });
    }
    // palladium on carbon had the metal's density and melting point
    expect(constantsRow(byCid(23938))).toMatchObject({ density: null, mp: null, bp: null });
    // names for several isomers keep their mass, not one isomer's structure: citral, gossyplure, two brominated diphenyl ethers
    for (const cid of [638011, 5363265, 6537506, 36159]) { expect(byCid(cid).smiles, byCid(cid).name).toBeNull(); expect(byCid(cid).mw).toBeGreaterThan(100); }
  });
  it('no value belongs to another compound, and no ignition temperature is a flash point', () => {
    // 1,5-diisopropylnaphthalene (the 2,6 isomer's), zinc acetate (zinc sulfide's), emamectin (the benzoate's), ammonium molybdate (the tetrahydrate's)
    expect(constantsRow(byCid(117971))).toMatchObject({ mp: null, flash: null });
    expect(constantsRow(byCid(11192)).density).toBeNull();
    expect(constantsRow(byCid(46893156))).toMatchObject({ mp: null, density: null });
    expect(constantsRow(byCid(485454))).toMatchObject({ mp: null, density: null });
    // dithianon and nickel hydroxide: "Ignition temperature >300 °C", "Ignites in air at about 752.0 °F"
    for (const cid of [18771, 61534]) { const row = constantsRow(byCid(cid)); expect(row.flash).toBeNull(); expect(String(row.flashNote)).toMatch(/ignit/i); }
    // (a record left with a mass alone still has its row)
    expect(extraConstantRows().length).toBe(EXTRA_RECORDS.length);
  });
  it('lithium and its small compounds have their molar mass to two decimals', () => {
    // Li 6.94, H 1.008, O 15.999, N 14.007, Al 26.982
    expect([3028194, 3939, 168937, 62714, 10129889, 28112, 24532].map((c) => byCid(c).mw)).toEqual([6.94, 23.95, 41.96, 7.95, 68.95, 37.95, 22.96]);
  });
  it('a structure search finds mercury(I) salts, PCC and PDC in the form they are drawn', () => {
    const has = (cid: number, query: string): boolean => {
      const m = RDKit.get_mol(byCid(cid).smiles!), q = RDKit.get_qmol(query);
      try { return m.get_substruct_match(q) !== '{}'; } finally { m.delete(); q.delete(); }
    };
    for (const cid of [24829, 24545, 24956, 25247]) expect(has(cid, '[Hg]~[Hg]'), byCid(cid).name).toBe(true);
    for (const cid of [46846327, 159879]) expect(has(cid, '[nH+]1ccccc1') && has(cid, '[O-][Cr](=O)=O'), byCid(cid).name).toBe(true);
  });
  it('each compound is in the table once', () => {
    const cids = ALL.map((r) => r.cid);
    expect(cids.filter((c, i) => cids.indexOf(c) !== i)).toEqual([]);
    expect(byCid(8071).name).toBe('1,2-Dimethoxyethane (ethylene glycol dimethyl ether)');
  });
});
