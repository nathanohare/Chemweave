// Knowledge Base records whose name didn't say what their formula and molar mass were for (coordinators #1695).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { COMPOUND_RECORDS, constantsRow, type CompoundRecord } from '../src/kb/compounds';
import { readFlashPoint } from '../src/chem/bench';
import { ownFlash } from '../src/chem/source-values';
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
    expect([byCid(14817).name, byCid(38078).name]).toEqual(['Phosphorus pentasulfide (P4S10)', 'Glyphosate isopropylammonium (Roundup)']);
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
    // nonylphenol, two chloronaphthalenes, two more brominated ones and dipropylene glycol monomethyl ether
    for (const cid of [638011, 5363265, 6537506, 36159, 67296, 524223, 114878, 11028658, 3032840, 25484]) { expect(byCid(cid).smiles, byCid(cid).name).toBeNull(); expect(byCid(cid).mw).toBeGreaterThan(100); }
  });
  it('no value belongs to another compound, and no ignition temperature is a flash point', () => {
    // 1,5-diisopropylnaphthalene (the 2,6 isomer's), zinc acetate (zinc sulfide's), emamectin (the benzoate's), ammonium molybdate (the tetrahydrate's)
    expect(constantsRow(byCid(117971))).toMatchObject({ mp: null, flash: null });
    expect(constantsRow(byCid(11192)).density).toBeNull();
    expect(constantsRow(byCid(46893156))).toMatchObject({ mp: null, density: null });
    expect(constantsRow(byCid(485454))).toMatchObject({ mp: null, density: null });
    // dithianon and nickel hydroxide: "Ignition temperature >300 °C", "Ignites in air at about 752.0 °F"
    for (const cid of [18771, 61534]) { const row = constantsRow(byCid(cid)); expect(row.flash).toBeNull(); expect(String(row.flashNote)).toMatch(/ignit/i); }
    for (const t of ['Autoignition temperature: 500 °C', 'Ignition point 300 °C', 'AUTO-IGNITION: 867 °F']) expect(readFlashPoint([ownFlash(t)]), t).toBeNull();
    // the real one beside it is kept
    for (const [t, c] of [['55 °C (closed cup), ignition temperature 300 °C', 55], ['Flash point 55 °C. Ignition temperature 400 °C', 55], ['Ignition temperature 300 °C, flash point 45 °C', 45], ['40 °C (closed cup). Vapor ignites readily', 40]] as const) expect(readFlashPoint([ownFlash(t)]), t).toBe(c);
    // (a record left with a mass alone still has its row)
    expect(extraConstantRows().length).toBe(EXTRA_RECORDS.length);
  });
  it('lithium and its small compounds have their molar mass to two decimals', () => {
    const W: Record<string, number> = { Li: 6.94, H: 1.008, B: 10.81, C: 12.011, N: 14.007, O: 15.999, F: 18.998, Al: 26.982, Si: 28.085, S: 32.06, Cl: 35.45, Cr: 51.996, Br: 79.904, I: 126.9, Mg: 24.305, P: 30.974, As: 74.922, Na: 22.99, K: 39.098 };
    const small = ALL.filter((r) => /Li(?![a-z])/.test(r.formula ?? ''));
    expect(small.length).toBeGreaterThan(20);
    for (const r of small) {
      const mass = [...r.formula!.matchAll(/([A-Z][a-z]?)(\d*)/g)].reduce((s, [, el, n]) => s + W[el] * Number(n || 1), 0);
      // (no source needed: 0.0051 is the rounding to two decimals)
      expect(Math.abs(r.mw! - mass), `${r.name} ${r.mw} ${mass}`).toBeLessThan(0.0051);
    }
  });
  it('a structure search finds mercury(I) salts, PCC and PDC in the form they are drawn', () => {
    const has = (cid: number, query: string): boolean => {
      const m = RDKit.get_mol(byCid(cid).smiles!), q = RDKit.get_qmol(query);
      try { return m.get_substruct_match(q) !== '{}'; } finally { m.delete(); q.delete(); }
    };
    for (const cid of [24829, 24545, 24956, 25247, 16683011]) expect(has(cid, '[Hg]~[Hg]'), byCid(cid).name).toBe(true);
    for (const cid of [46846327, 159879]) expect(has(cid, '[nH+]1ccccc1') && has(cid, '[O-][Cr](=O)=O'), byCid(cid).name).toBe(true);
  });
  it('an exact structure search finds a corrected record of the big table', () => {
    // (its rows' structures are taken as the engine writes them: calcium silicate, the others changed here)
    for (const cid of [73415800, 25247, 24180708, 24829, 24545, 24956, 16683011]) {
      const m = RDKit.get_mol(byCid(cid).smiles!);
      try { expect(byCid(cid).smiles, byCid(cid).name).toBe(m.get_smiles()); } finally { m.delete(); }
    }
  });
  it('each compound is in the table once', () => {
    const cids = ALL.map((r) => r.cid);
    expect(cids.filter((c, i) => cids.indexOf(c) !== i)).toEqual([]);
    expect(byCid(8071).name).toBe('1,2-Dimethoxyethane (ethylene glycol dimethyl ether)');
  });
});

describe('flash points written in two units', () => {
  // (butyronitrile 24 °C open cup: the °C of its own source text, HSDB as PubChem CID 8008 quotes it)
  it('butyronitrile is 24 °C, its °F written after the bracketed °C, in the table and in Analysis', () => {
    const r = byCid(8008);
    expect(Number(constantsRow(r).flash)).toBeCloseTo(24.4, 0);
    expect(readFlashPoint([ownFlash(r.flash!.text)])).toBeCloseTo(24.4, 0);
  });
  it('one whose °F and °C disagree after "below" or a comma isn\'t read', () => {
    for (const t of ['BELOW -20 °F (BELOW -7 °C) (CLOSED CUP)', '92 °F, -12 °C']) expect(readFlashPoint([ownFlash(t)])).toBeNull();
    // (the same reading twice is read)
    expect(readFlashPoint([ownFlash('92 °F, 33 °C')])).toBeCloseTo(33.3, 1);
    // (nor an explosion's temperature, or one for the impurities)
    for (const t of ['Flash point: explodes in air at 187C', 'FLASH POINT AT 120-160 °C UNTIL FLAMMABLE IMPURITIES ARE REMOVED']) expect(readFlashPoint([ownFlash(t)])).toBeNull();
  });
  it('every bundled flash point is the same in the table and in Analysis', () => {
    const differ: string[] = [];
    for (const r of ALL) {
      if (!r.flash?.text) continue;
      const shown = String(constantsRow(r).flash ?? '').replace(/−/g, '-').match(/^[<>~≈ ]*(-?\d+(?:\.\d+)?)(?:–(-?\d+(?:\.\d+)?))?/);
      const read = readFlashPoint([ownFlash(r.flash.text)]);
      // (one source's °F and °C are up to 5 °C apart)
      if (!shown !== (read === null) || (shown && read !== null && (read < Number(shown[1]) - 5 || read > Number(shown[2] ?? shown[1]) + 5))) differ.push(`${r.name}: ${shown?.[0]} and ${read}`);
    }
    expect(differ).toEqual([]);
  });
});
