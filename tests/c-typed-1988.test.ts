// @vitest-environment jsdom

// What was left in labels typed as formulas: solids, a metal's anions, peroxides, benzene rings and whole molecules
// (coordinators #1852, #1988, #2022 and #2026), read by the real chemistry engine.
// One describe for each line of changes/c-typed-1988.md, in its order.

import { describe, expect, it } from 'vitest';
import { structures } from '../src/cli/ops';
import { countElectrons } from '../src/chem/electrons';
import { selectedGroup } from '../src/chem/group-smiles';
import { labelOverValent } from '../src/chem/labels';
import { labelTip } from '../src/chem/label-tip';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { Doc } from '../src/model';
import { htmlToRich } from '../src/text/html';

type Read = { smiles: string; formula: string };
const read = async (d: Doc) => (await structures(d)) as unknown as Read[];
/** The formula and SMILES of a label alone, or (`bonded`) on a methyl group. */
const label = async (text: string, bonded = false) => {
  const d = new Doc();
  d.edit('label', () => { const a = d.addAtom(0, 0, 6, { label: text }).id; if (bonded) d.addBond(a, d.addAtom(-14, 0, 6).id); });
  const got = await read(d);
  return { formula: got.map((s) => s.formula).join(' '), smiles: got.map((s) => s.smiles).join('.') };
};
/** Whether each label on a methyl reads as the drawing its other spelling makes. */
const same = async (pairs: Record<string, string>, bonded = true) => {
  for (const [a, b] of Object.entries(pairs)) {
    const want = await label(b, bonded);
    expect(want.smiles, b).toBeTruthy();
    expect(await label(a, bonded), a).toEqual(want);
  }
};
const count = (text: string) => { const d = new Doc(); let id = 0; d.edit('label', () => { id = d.addAtom(0, 0, 6, { label: text }).id; }); return countElectrons(d, id).map((c) => c.oxidation); };

/** Each label's formula, alone or on a methyl. */
const formulas = async (want: Record<string, string>, bonded = false) => {
  for (const [text, f] of Object.entries(want)) expect((await label(text, bonded)).formula, text).toBe(f);
};

describe('a halide or oxide typed as a formula', () => {
  it('has the atoms written and no hydrogens', async () => {
    // no source needed: each is the formula typed, in the order chemical formulas are written in
    await formulas({ GeCl2: 'Cl2Ge', SiF2: 'F2Si', GaCl: 'ClGa', PrCl3: 'Cl3Pr', NpCl4: 'Cl4Np', AcCl3: 'AcCl3', NpO2Cl2: 'Cl2NpO2', Np2S3: 'Np2S3', AlO: 'AlO', BiO: 'BiO', '(GeCl2)': 'Cl2Ge', '(PrCl3)': 'Cl3Pr', IrO4: 'IrO4' });
    // no source needed: propyl chloride and acetyl chloride, C3H7 + Cl and C2H3O + Cl
    await formulas({ PrCl: 'C3H7Cl', AcCl: 'C2H3ClO' });
  });
  it('shows no hydrogens in the label tip or as text either', () => {
    for (const [text, f] of [['GeCl2', 'Cl2Ge'], ['PrCl3', 'Cl3Pr'], ['NpCl4', 'Cl4Np']]) expect(labelTip(text, [0])?.formula, text).toBe(f);
  });
  it('is not read where no such compound is known without a charge', async () => {
    for (const text of ['WO4', 'CrO4', 'FeO4', 'PtO4', 'Rh2O6', 'NpO4', 'PrO3', 'SiSe3', 'PrCl4']) expect((await label(text)).smiles, text).toBe('');
    // no source needed: osmium and ruthenium tetroxide, the formulas typed
    await formulas({ OsO4: 'O4Os', RuO4: 'O4Ru' });
  });
});

describe('a metal\'s anions written without brackets', () => {
  it('read as they do in brackets, or as their abbreviations', async () => {
    await same({ 'PdSO4(PPh3)2': 'Pd(SO4)(PPh3)2', 'PdCO3(PPh3)2': 'Pd(CO3)(PPh3)2', 'Pd(PPh3)2SO3': 'Pd(SO3)(PPh3)2', CuHSO4: 'Cu(HSO4)', CuHCO3: 'Cu(HCO3)' }, false);
    await same({ 'Cu(MeSO3)2': 'Cu(OMs)2', 'Cu(CF3SO3)2': 'Cu(OTf)2', AgCF3SO3: 'AgOTf', CuMeSO3: 'Cu(OMs)', CuOMs: 'Cu(OMs)', CuSO3Me: 'Cu(OMs)', PdOTs: 'Pd(OTs)', NaSO3Me: 'NaOMs', KMeSO3: 'KOMs' }, false);
    await same({ CuMeSO3: 'Cu(OMs)', CuHSO4: 'Cu(HSO4)' });
  });
  it('with the organic group spelled out, in brackets or a substituted ring', async () => {
    await same({ CuOCOCH3: 'Cu(OAc)', CuOCOCF3: 'Cu(OCOCF3)', PdOCOCH3: 'Pd(OAc)', PdOCOCF3: 'Pd(OCOCF3)', 'CuSO3(CF3)': 'Cu(OTf)', 'Na(HCO3)': 'NaHCO3', 'Na(HSO4)': 'NaHSO4', 'K(MeSO3)': 'KOMs' }, false);
    // no source needed: each is the formula typed (two C6H4SO3 with a NO2 or Br), added up by hand
    await formulas({ 'Cu(4-NO2C6H4SO3)2': 'C12H8CuN2O10S2', 'Cu(4-BrC6H4SO3)2': 'C12H8Br2CuO6S2', 'Fe2(HSO4)6': 'Fe2H6O24S6' });
    expect((await label('Cu(4-NO2C6H4SO3)2')).smiles).toContain('[O][Cu][O]');
  });
  it('but not an acyl, a sulfoxide, a sulfonate ester or an alkoxide', async () => {
    await same({ PdCOMe: 'PdCOCH3', 'Mn(CO)5COMe': 'Mn(CO)5(COMe)', PdCH2COMe: 'PdCH2COCH3', CuOCOPh: 'Cu(OCOPh)', SnBu3OCOMe: 'SnBu3(OAc)' }, false);
    // no source needed: each is the formula typed, with no hydrogen added
    await formulas({ PdCH2SOMe: 'C2H5OPdS', VO3Ph: 'C6H5O3V', ReO4Me: 'CH3O4Re', CrO3Me: 'CH3CrO3', PdC6H4SO3Me: 'C7H7O3PdS' });
    expect((await label('PdC6H4SO3Me')).smiles).toContain('COS(=O)(=O)c');
  });
  it('with the hydrogens written and no others', async () => {
    // no source needed: each is the formula typed, added up by hand
    await formulas({ CuHSO4: 'CuHO4S', 'Cu(HSO4)2': 'CuH2O8S2', 'Cu(HCO3)2': 'C2H2CuO6', 'Mg(HSO3)2': 'H2MgO6S2', CuOHSO3Ph: 'C6H6CuO4S', NaHCO3: 'CHNaO3', PdOPh: 'C6H5OPd' });
    for (const text of ['NaHCO3', 'NaHSO4', 'Ca(HCO3)2', 'Cu(HSO4)2']) expect(labelOverValent(text, 0), text).toEqual([]);
  });
  it('and count as −1 or −2 ligands', () => {
    for (const [text, n] of [['AgMeSO3', 1], ['CuSO3Ph', 1], ['CuOHSO3Ph', 2], ['AgCF3SO3', 1], ['PdSO3(PPh3)2', 2], ['Pt(PPh3)2SO3Me', 1], ['CuHSO3', 1], ['CuSO3nBu', 1], ['CuSO3C6H4Me', 1], ['CuOCOPh', 1], ['CuOCOCH3', 1], ['PdOCOCF3', 1], ['PdCl2SO3Me', 3], ['PdCl(PPh3)2SO3Me', 2], ['CuOCOC6H4Me', 1], ['PdCl2OCOC6H4Me', 3], ['PdOC6H4Me', 1], ['PdOC6H4SO3Me', 1]] as const) expect(count(text), text).toEqual([n]);
  });
});

describe('O2 in brackets in a metal label', () => {
  it('is a peroxide on the metal by both its oxygens', async () => {
    // no source needed: the formulas typed (PPh3 is C18H15P)
    await formulas({ 'Pt(O2)(PPh3)2': 'C36H30O2P2Pt', 'CrO(O2)2': 'CrO5' });
    // no source needed: a ring of the metal and its two oxygens, as the label says
    expect((await label('Ti(O2)')).smiles).toBe('[O]1[O][Ti]1');
    // (after a halide too, as in the dioxygen complex of Vaska's compound)
    await same({ 'IrCl(O2)(CO)(PPh3)2': 'Ir(O2)Cl(CO)(PPh3)2' }, false);
  });
  it('and counts as one, two −1 bonds', () => {
    // L. Vaska, Science 1963, 140, 809: the O2 adduct of IrCl(CO)(PPh3)2 is a peroxide of iridium(III)
    for (const [text, n] of [['Ti(O2)', 2], ['Pt(O2)(PPh3)2', 2], ['IrCl(O2)(CO)(PPh3)2', 3]] as const) expect(count(text), text).toEqual([n]);
  });
});

describe('a benzene ring with its group first or its position last', () => {
  it('is read, with the group at that position', async () => {
    await same({ '4-NO2C6H4': 'C6H4NO2', NO2C6H4: 'C6H4NO2', '4-NO2-C6H4': 'C6H4NO2', '4-CNC6H4': 'C6H4CN', OHCC6H4: 'C6H4CHO', '4-OHCC6H4': 'C6H4CHO', '4-Me-C6H4': 'C6H4Me', 'C6H4Me-4': 'C6H4Me', 'C6H4NO2-2': 'C6H4-2-NO2', 'C6H4OMe-3': '3-MeOC6H4', '4-NO2C6H4CH2': 'CH2C6H4NO2', 'C6H4CHO-4': 'C6H4CHO' });
    // (nor a position after an atom that still has bonds to make, or a very long run of dashes)
    for (const text of ['C6H4O-4', 'C6H4NC-4', `4-NO2${'-'.repeat(20000)}C6H4`]) expect((await label(text)).smiles, text.slice(0, 9)).toBe('');
    await same({ 'P(4-NO2-C6H4)3': 'P(C6H4NO2)3', 'Pd(4-OHC-C6H4)Cl': 'Pd(C6H4CHO)Cl', 'Pd(4-CNC6H4)Cl': 'Pd(C6H4CN)Cl' }, false);
    // (an aryl isocyanide spelled out is no nitrile: not read)
    expect((await label('Ni(CNC6H4Me)4')).smiles).toBe('');
    await same({ 'P(CF3C6H4)3': 'P(C6H4CF3)3', '4-NO2C6H4Me': 'MeC6H4NO2' }, false);
  });
});

describe('a ligand with two acid hydrogens on its own', () => {
  it('has both', async () => {
    // C16H16N2O2 and C31H30O4: PubChem, N,N'-bis(salicylidene)ethylenediamine and TADDOL
    await formulas({ H2salen: 'C16H16N2O2', TADDOL: 'C31H30O4' });
  });
});

describe('a whole aldehyde on a structure', () => {
  it('is flagged, and an aldehyde group is not', async () => {
    for (const text of ['PhCHO', 'MeCHO', '4-MeC6H4CHO']) expect([labelOverValent(text, 1).length > 0, labelOverValent(text, 0)], text).toEqual([true, []]);
    // (flagged, or not read)
    for (const text of ['ClCH2CHO', 'HOCHO', '4-HOC6H4CHO']) expect(labelOverValent(text, 1).length > 0 || (await label(text, true)).smiles === '', text).toBe(true);
    for (const text of ['CHO', 'CH2CHO', 'C6H4CHO', 'NHCHO']) expect(labelOverValent(text, 1), text).toEqual([]);
  });
});

describe('a metal label in round brackets', () => {
  it('is read as it is without them', async () => {
    await same({ '(FeOHSO4)': 'FeOHSO4', '(PdClSO4)': 'PdClSO4', '(PdCl2)': 'PdCl2' }, false);
    expect(count('(PdCl2)')).toEqual([2]);
    await same({ ReO3Me: 'MeReO3', ReO3CH3: 'MeReO3', 'ReO3(Me)': 'MeReO3', 'ReO3(CH3)': 'MeReO3' }, false);
    // no source needed: tri-tert-butylphosphine, P and three C4H9, not platinum
    await formulas({ '(PtBu3)': 'C12H27P' });
  });
});

describe('Contract Label on a ring of aluminums bridged by fluorides', () => {
  it('is refused with the − on the fluorides too', () => {
    const d = new Doc();
    let ids: number[] = [];
    d.edit('p', () => {
      ids = [[0, 0], [14, 10], [28, 0], [14, -10]].map(([x, y], i) => d.addAtom(x, y, i % 2 ? 9 : 6, i % 2 ? { charge: -1 } : { label: 'AlMe2' }).id);
      ids.forEach((a, i) => d.addBond(a, ids[(i + 1) % 4], 1));
    });
    expect(selectedGroup(d, ids)).toHaveProperty('error', expect.stringContaining('lone pair'));
  });
  it('is refused', () => {
    for (const [metal, out] of [['AlMe2−', false], ['AlMe2−', true], ['AlMe', true], ['AlMe', false]] as const) {
      const d = new Doc();
      let ids: number[] = [];
      d.edit('p', () => {
        ids = [[0, 0], [14, 10], [28, 0], [14, -10]].map(([x, y], i) => d.addAtom(x, y, i % 2 ? 9 : 6, i % 2 ? {} : { label: metal }).id);
        ids.forEach((a, i) => d.addBond(a, ids[(i + 1) % 4], 1));
        if (out) d.addBond(ids[0], d.addAtom(-14, 0, 6).id);
      });
      expect(selectedGroup(d, ids), `${metal} ${out}`).toHaveProperty('error', expect.stringContaining('lone pair'));
    }
  });
});

describe('H2+ and H3+ in a CDXML file', () => {
  it('are not one hydrogen with a charge', () => {
    for (const text of ['H2+', 'H3+', 'H2−', 'D2+', 'D3+', 'T2+']) {
      const d = new Doc();
      d.edit('l', () => { d.addAtom(0, 0, 1, { label: text }); });
      const file = writeCdxml(d);
      expect(file, text).not.toMatch(/<n [^>]*(?:Charge|Element)=/);
      const { doc } = readCdxml(file);
      expect(doc.atoms.size + doc.captions.size, text).toBe(1);
    }
  });
});

describe('pale text on a page dark as a whole', () => {
  const color = (html: string) => htmlToRich(html)!.runs.find((r) => r.text.includes('Yield'))!.color ?? null;
  it('takes the usual color', () => {
    const p = '<p style="color:#ffffff">Yield</p>';
    expect(color(`<html style="background:#111"><body>${p}</body></html>`)).toBeNull();
    // (the later of the two backgrounds counts, and a picture's address is no color, however long)
    expect(color(`<div style="background-color:transparent;background:#000">${p}</div>`)).toBeNull();
    expect(color(`<div style="background:url(data:image/png;base64,${'A'.repeat(900)}) #000">${p}</div>`)).toBeNull();
    expect(color(`<div style="background-color:#000 !important;background:transparent">${p}</div>`)).toBeNull();
    expect(color(`<div style="background:#000;background-color:transparent">${p}</div>`)).toBe('#ffffff');
  });
});
