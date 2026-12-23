// Issue #1860: headings of imported shift columns, percentages over reaction arrows, solvent pairs, vapor
// pressures and the numbers on a spectrum's page. One describe for each line of changes/c-imports-1860.md, in
// its order; each has a test that fails on the code before the fix.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { readPressureAt } from '../src/chem/bench';
import { readVaporPressure } from '../src/chem/source-values';
import { stoichRows } from '../src/chem/stoich-rows';
import { explainPieces } from '../src/kb/glossary';
import { parseUserTable } from '../src/kb/tables';
import { newCompound, newPlan } from '../src/si/si-import';
import type { PdfPages } from '../src/si/si-import-pdf';
import { pdfSpectra } from '../src/si/si-import-spectra';

const shiftOf = (h: string) => parseUserTable(`Name\t${h}\nx\t1.5`, 'Mine', 'mine')!.columns[1].shift ?? null;
const all = (headings: string[], want: string | null) => { for (const h of headings) expect(shiftOf(h), h).toBe(want); };

describe('an imported shift column that says what was decoupled', () => {
  it('is the nucleus observed\'s, not the decoupled one\'s', () => {
    all(['31P shift (1H-decoupled)', '19F shift (1H-decoupled)', '³¹P shift (¹H decoupled)', '31P shift, decoupled from 1H', 'Fluorine shift (proton-decoupled)', '1H-decoupled 31P shift', '31P shift (1H dec.)', '31P shift (dec. 1H)', '31P shift (1H broadband decoupled)', '19F shift (1H and 13C decoupled)', '31P[1H] shift', '15N shift (1H-15N HMBC)'], null);
    all(['1H-decoupled 13C shift', '13C shift (1H-decoupled)', 'Proton-decoupled carbon shift', '1H broadband decoupled 13C shift', '13C decoupled (ppm)', 'Carbon decoupled shift'], '13C');
    all(['1H shift (13C-decoupled)', '31P-decoupled 1H shift', 'Proton shift (31P-decoupled)', 'shift (13C-decoupled)'], '1H');
  });
});

describe('an imported shift column of one atom', () => {
  it('is carbon\'s for a ring-fusion carbon', () => {
    all(['δC4a', 'δC8a (ppm)', 'δC1a', 'δ C-4a', 'δC10a/10b'], '13C');
    all(['δH6a', 'δH3b (ppm)', 'δ CDCl3', 'δ C6D6', 'δ CD3OD', 'δCH3', 'δ H2O'], '1H');
  });
});

describe('an imported shift column of another nucleus', () => {
  it('is no proton\'s in small letters, with an atom number or for a less common nucleus', () => {
    all(['19f shift', 'δ 31p', 'δ F1', 'δ P1', 'δ Si', 'δN-1', '2H shift', '23Na shift', 'δ29Si', 'δSi-1', 'δP2a', '119Sn (ppm)', '²H NMR shift', 'Sodium shift', 'Sodium-23 shift', 'δF (CF3)', 'δP (PPh3)'], null);
    all(['δ 13c', '13c shift'], '13C');
  });
  it('is still a proton\'s for hydrogens on another element, integrals, solvents and compounds\' labels', () => {
    all(['δ N-H (ppm)', 'δ Si-H', 'δ Si(CH3)3', 'δ Si(iPr)3', 'δ Sn(nBu)3', 'δ Si t-Bu', 'δ Si‑CH3', 'δ 2H (m)', '2h shift', '15n shift', 'δ at 39K', 'δ P (ppm)', 'δ (3H, s)', 'δ (2H, m)', 'δ 2H, d', '11b shift', 'compound 19f shift', 'Sodium salt shift', 'shift', 'δ'], '1H');
  });
});

describe('a percentage with brackets over a reaction arrow', () => {
  const rows = async (text: string, runs: Parameters<Doc['addCaption']>[0]['runs'] = [{ text }]) => {
    const doc = new Doc();
    const cap = doc.edit('cap', () => doc.addCaption({ x: 0, y: 0, runs, justify: 'left' }));
    return (await stoichRows(doc, [{ role: 'Conditions', atoms: [], cap, species: [] }], async () => ({ results: [] }))).map((r) => [r.role, r.name]);
  };
  it('is a reagent when the brackets say what it is a strength of', async () => {
    // (its digits lowered with Subscript, as Chemical Formula sets them)
    const typed = await rows('', [{ text: '98% (H' }, { text: '2', sub: true }, { text: 'SO' }, { text: '4', sub: true }, { text: ')' }]);
    expect(typed).toEqual([['Reagent', '98% (H₂SO₄)']]);
    for (const t of ['30% (aq.)', '37% (w/w)', '98% (H2SO4)', '95% (EtOH)', '30% (in water)', '30% (w/w, aq.)', '98% (conc. H2SO4)', '30% (H2O2)', '48% (aq. HBr)', '96% (ethanol)', '98% (H₂SO₄)', '30% (H₂O₂)', '50% (wt./wt.)']) expect(await rows(t), t).toEqual([['Reagent', t]]);
  });
  it('is a yield with anything else in them', async () => {
    for (const t of ['85%', '85% (3a)', '85% (S)', '92% (95:5)', '98% (ee)', '85% (2 steps)', '85% (NMR)', '85% (1.2 g)', '92% (THF)', '85% yield (EtOH)', '85% (aq. workup)', '85% (97% ee)', '85% (MeOH)', '85% (EtOH)', '92% (H2O)', '85% (K2CO3)', '85% (CDCl3)', '95% (EtOH) yield', '<5% (H2SO4)', '95% (3a) (EtOH)', '85% (crude, aq.)']) expect(await rows(t), t).toEqual([['Conditions', t]]);
  });
});

describe('a strength after the reagent it is of', () => {
  it('is no second reagent', async () => {
    const doc = new Doc();
    const cap = doc.edit('cap', () => doc.addCaption({ x: 0, y: 0, runs: [{ text: 'H2O2, 30% (aq.)' }], justify: 'left' }));
    expect((await stoichRows(doc, [{ role: 'Conditions', atoms: [], cap, species: [] }], async () => ({ results: [] }))).map((r) => r.role)).toEqual(['Reagent', 'Conditions']);
  });
});

describe('two solvents with a hyphen between them', () => {
  const tips = (t: string) => explainPieces(t).filter((p) => p.tip).map((p) => p.text);
  it('both have their tooltip', () => {
    expect(tips('DCM-DMF')).toEqual(['DCM', 'DMF']);
    expect(tips('THF-DMF-DMSO')).toEqual(['THF', 'DMF', 'DMSO']);
    expect(tips('DMSO-d6-DMF')).toEqual(['DMSO-d6', 'DMF']);
    expect(tips('MeOH-DCM')).toEqual(['DCM']);
    expect(explainPieces('DCM-DMF').map((p) => p.text).join('')).toBe('DCM-DMF');
  });
  it('are not found in the name of one reagent, or behind another word', () => {
    expect(tips('DMF-DMA')).toEqual(['DMF']);
    expect(tips('DMA-DMA')).toEqual(['DMA']);
    expect(tips('N-DMF')).toEqual([]);
    expect(tips('DCM-MeOH')).toEqual(['DCM']);
  });
});

describe('a vapor pressure after its temperature in brackets', () => {
  it('keeps the temperature without a colon', () => {
    expect(readPressureAt(['(20 °C) 12 hPa'])?.at).toBe(20);
    // (68 °F is 20 °C: (F − 32) × 5/9)
    expect(readPressureAt(['Vapor pressure (68 °F) 12 hPa'])?.at).toBe(20);
    expect(readPressureAt(['(20 °C) 12 hPa (50 °C) 40 hPa'])?.at).toBe(20);
    expect(readPressureAt(['at 20 °C: 12 hPa'])?.at).toBe(20);
  });
  it('is not given the temperature of the pressure before it', () => {
    expect(readVaporPressure('bp 1 atm (100 °C) vapor pressure 12 hPa')).toMatchObject({ v: 12, atC: null });
    expect(readVaporPressure('mp (20 °C) 12 hPa')).toMatchObject({ v: 12, atC: null });
  });
});

describe('Import SI: compounds\' labels as evenly spaced as an axis', () => {
  type Spot = [text: string, x0: number, y: number];
  const cids = async (list: Spot[], ...ids: string[]) => {
    const spans = list.map(([text, x0, y]) => ({ text, x0, x1: x0 + 5 * text.length, y0: y - 8, y1: y + 2, size: 10, bold: false, italic: false, font: 'Helvetica' }));
    const pdf = { spans: async () => spans, size: async () => [600, 800], cut: async () => ({ data: new Uint8Array([1]), ext: '.png' }) } as unknown as PdfPages;
    return (await pdfSpectra(pdf, { ...newPlan(), compounds: ids.map((id) => newCompound(id, '')) }, [1])).map((s) => s.cid);
  };
  const head: Spot = ['1H NMR (500 MHz, CDCl3)', 60, 40];
  const three: Spot[] = [['1', 45, 200], ['2', 45, 300], ['3', 45, 400]];
  it('do not leave the next number as the spectrum\'s compound', async () => {
    expect(await cids([head, ...three, ['4', 300, 250]], '1', '2', '3', '4')).toEqual(['']);
  });
  it('leave a label that is not one of their series', async () => {
    expect(await cids([head, ...three, ['12', 300, 250]], '1', '2', '3', '12')).toEqual(['12']);
    expect(await cids([head, ...three, ['4 in CDCl3', 300, 250]], '1', '2', '3', '4')).toEqual(['4']);
    const axis = ['8', '7', '6', '5', '4', '3', '2', '1'].map((t, i): Spot => [t, 45, 200 + 50 * i]);
    expect(await cids([head, ...axis, ['9', 300, 225]], ...axis.map(([t]) => t), '9')).toEqual(['9']);
    expect(await cids([head, ...three, ['4', 300, 250]], '4')).toEqual(['4']);
  });
});
