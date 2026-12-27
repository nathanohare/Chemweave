// @vitest-environment jsdom
// Small leftovers in Import SI, Manuscript Check, melting points, typed complexes, borders and charts.
//
// Outside facts used:
// - m/z of C7H5O2− (benzoate), 121.0295: IUPAC/CIAAW monoisotopic masses with the electron's 0.00055.
// - Ferrocene is Fe(II), d6, 18 electrons, [Fe(Cp)2]+ Fe(III), 17 electrons; PdCl2(PPh3)2 and [PtCl4]2− are d8, 16 electrons:
//   Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed. (Pearson, 2014), chapters 13 and 14.
// - A glass transition is not a melting: IUPAC Compendium of Chemical Terminology, "glass-transition temperature"; TG there is thermogravimetry.
// The other temperatures, ratios and yields are made up for the readers, which copy what is printed.
import { describe, expect, it } from 'vitest';
import { readMeltingPoint } from '../src/chem/bench';
import { countElectrons } from '../src/chem/electrons';
import { type Fetch, pubchemCard, pubchemCompound } from '../src/chem/pubchem';
import { readChartXml, chartXml } from '../src/io/xlsx-chart';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { tempCell } from '../src/kb/compounds';
import { Doc } from '../src/model';
import { boxData, newChartBox } from '../src/sheet/chart-box';
import { MAX_COLS, MAX_ROWS } from '../src/sheet/refs';
import { type Sheet, Workbook } from '../src/sheet/workbook';
import { parseValues } from '../src/si/ms-parse';
import { newCompound, parseData } from '../src/si/si-import';

const NO_PICTURES: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
/** What Import SI reads of a compound's data. */
const imported = (text: string, name = 'benzoic acid') => {
  const into = { ...newCompound(), name };
  parseData(text, into);
  return into;
};
const count = (label: string, bondTo?: string) => {
  const doc = new Doc();
  const id = doc.edit('Draw', () => {
    const a = doc.addAtom(0, 0, 6, { label });
    if (bondTo) doc.addBond(a.id, doc.addAtom(20, 0, 6, { label: bondTo }).id);
    return a.id;
  });
  return countElectrons(doc, id)[0];
};
const read = (label: string) => { const c = count(label); return c && [c.symbol, c.oxidation, c.dn, c.electrons, c.charge]; };

describe('Import SI', () => {
  it('lists "Stored at rt." after an ee, and takes Rt for a retention time', () => {
    for (const t of ['Stored at rt.', 'Dissolved at rt overnight.']) expect(imported(`94% ee. ${t}`).unrecognised, t).toEqual([t]);
    for (const t of ['Rt = 8 min and 10 min.', 'RT = 8.2 and 10.1.']) expect(imported(`94% ee. ${t}`).unrecognised, t).toEqual([]);
  });
  it('takes the [M−H]− of a neutral compound whose name has an element and ends in -amide or -ate', () => {
    const ion = (name: string, formula = 'C7H5O2') => imported(`HRMS (ESI, −) m/z calcd for ${formula} 121.0295, found 121.0290.`, name).values.hrms?.adduct;
    for (const name of ['selenium-containing amide', 'iridium(III) complex of an amide', 'deuterium-labeled benzoate', 'iridium complex of an amide', 'iridium(III) complex of ethyl benzoate', 'iridium ethyl acetate complex', 'selenium-containing acetate', 'iridium(III) complex of ethyl acetate', 'palladium(II) complex of allyl chloride', 'copper(II) complex of ethyl acetate', 'nickel-catalyzed amide', 'copper complex 5', 'tributyltin chloride', 'phenyl zinc bromide', 'copper complex with ethyl acetate', 'copper complexes of ethyl acetate', 'copper mediated aryl fluoride', 'gold nanoparticles acetate', 'iridium(III) complex with ethyl acetate', 'iridium complex with ethyl acetate', 'palladium mediated aryl fluoride', 'ruthenium catalyzed vinyl acetate', 'cobalt hexacarbonyl propargyl acetate']) expect(ion(name), name).toBe('[M−H]−');
    for (const name of ['tris(bipyridine)ruthenium(II) benzoate', 'iridium(III) hexafluorophosphate', 'cadmium benzoate', 'ruthenium(II) trisbipyridine dichloride', 'ruthenium(II) tris(2,2′-bipyridine) acetate', 'cadmium 4,4′-biphenyldicarboxylate', 'triethylammonium benzoate', 'ruthenium(II) tris(2,2′-bipyridine) bis((trifluoromethyl)sulfonyl)imide', 'ruthenium(II) tris(2,2′-bipyridine) bistriflimide', 'iridium(III) tris(2,2′-bipyridine) triflimide', 'ruthenium tris(bipyridine) chloride', 'ruthenium tris(2,2′-bipyridine) acetate', 'ruthenium(II) complex with bipyridine dichloride', 'ruthenium(II) tris(2,2′-bipyridine) dichloride.', 'ruthenium tris(bipyridine) dichloride hexahydrate', 'ruthenium tris(bipyridine) thiocyanate', 'ruthenium tris(bipyridine) tetraphenylborate', 'cobalt hexaammine chloride', 'copper(I) tetrakis(acetonitrile) hexafluorophosphate', 'zinc acetate dihydrate', 'copper sulfate·5H2O', 'copper(II) bis(phenanthroline) chloride (3a)']) expect(ion(name), name).toBe('[M]−');
  });
  it('takes the [M−H]− of an "iridium complex" with the charge printed too', () => {
    const ion = (name: string) => imported('HRMS (ESI) m/z calcd for C7H5O2− 121.0295, found 121.0290.', name).values.hrms?.adduct;
    for (const name of ['iridium complex 3', 'selenium derivative', 'benzoic acid']) expect(ion(name), name).toBe('[M−H]−');
    for (const name of ['sodium benzoate', 'benzoic acid lithium salt', 'cadmium benzoate']) expect(ion(name), name).toBe('[M]−');
  });
  it('takes no melting point from water lost or a temperature nothing happens at', () => {
    for (const t of ['mp: loses 2H2O at 120 °C.', 'mp: does not melt or decompose below 300 °C.', 'mp: no decomposition from 100 °C to 150 °C.']) {
      const c = imported(t);
      expect(c.values.mp, t).toBeUndefined();
      expect(c.unrecognised.join(' '), t).toContain(t.slice(4, -1));
    }
    const later = imported('mp: loses 2H2O at 120 °C, melts at 210–212 °C.');
    expect([later.values.mp?.value, later.unrecognised]).toEqual(['210–212', ['loses 2H2O at 120 °C']]);
    expect(imported('mp 105 °C (Tg) (10 °C/min).').values.mp).toBeUndefined();
    expect(imported('mp: stable to 150 °C, 200 °C (dec.).').values.mp?.value).toBe('200');
    // (what is said of a temperature after it, and numbers of water in words)
    for (const [t, v] of [['mp: white solid, 105 °C (Tg), 210–212 °C.', '210–212'], ['mp: 120 °C (loses H2O), 210 °C.', '210'], ['mp: loses 2 molecules of water at 120 °C, melts at 210–212 °C.', '210–212'], ['mp: loses 1/2 H2O at 120 °C, melts at 210 °C.', '210'],
      ['mp: 2H2O lost at 100 °C, melts at 200 °C.', '200'], ['mp: loses 2H2O at 80 °C, loses 2H2O at 120 °C, loses 2H2O at 150 °C, melts at 210 °C.', '210'], ['mp: no decomposition below 150 °C (302 °F), melts at 210 °C.', '210'],
      ['mp: loses H2O between 100 and 120 °C, melts at 205–207 °C.', '205–207'], ['mp: loses 0.5 equiv of H2O at 110 °C, melts at 205–207 °C.', '205–207'], ['mp: water loss at 110 °C, melts at 205 °C.', '205'], ['mp: loses water at 110–120 °C (1 h), 205–207 °C.', '205–207']]) expect(imported(t).values.mp?.value, t).toBe(v);
    // (how much water before "lost", a heating rate, and words of another temperature in an earlier bracket)
    for (const [t, v, left] of [['mp: 1/2 H2O lost at 120 °C, melts at 210 °C.', '210', '1/2 H2O lost at 120 °C'], ['mp: 2 equiv H2O lost at 120 °C, melts at 210 °C.', '210', '2 equiv H2O lost at 120 °C'], ['mp: 2 molecules of water lost at 120 °C, melts at 210 °C.', '210', '2 molecules of water lost at 120 °C'],
      ['mp: loses 2H2O at 120 °C (DSC, 10 °C/min), melts at 210–212 °C.', '210–212', 'loses 2H2O at 120 °C (DSC, 10 °C/min)'], ['mp: loses 2H2O at 120 °C (248 °F), melts at 210 °C.', '210', 'loses 2H2O at 120 °C (248 °F)'], ['mp: 120 °C (248 °F) (loses H2O), 210 °C.', '210', '120 °C (248 °F) (loses H2O)']]) {
      const c = imported(t);
      expect([t, c.values.mp?.value, c.unrecognised]).toEqual([t, v, [left]]);
    }
    // (a bracket after the temperature passed says nothing of the next, and a literature value after the melting point leaves it)
    for (const t of ['mp: 2 molecules of water are lost at 120 °C, melts at 210 °C.', 'mp: 2H2O loss at 120 °C, melts at 210 °C.', 'mp: loses 2H2O at 120 °C (DSC, 10 °C/min), 210 °C.', 'mp: loses H2O at 120 °C (DSC), 210 °C.', 'mp: loses H2O at 120 °C (ref. 5), 210 °C.', 'mp: loses H2O at 120 °C, 210 °C (lit. 211 °C).', 'mp: 120 °C (loses H2O), 210 °C (lit. 209–211 °C).', 'mp: loses H2O at 120 °C, 210 °C (ref. 5, 211 °C).']) expect(imported(t).values.mp?.value, t).toBe('210');
    for (const t of ['mp: 110 °C (−H2O), 10 °C min⁻¹.', 'mp: 110 °C (loses H2O), 10 °C min-1.', 'mp: 110 °C (loses H2O), 112 °C (lit.).', 'mp: 110 °C (loses H2O), 112 °C (ref 12).']) expect(imported(t).values.mp?.value, t).toBe('110');
    // (in a bracket before it, and with how it was measured, which is no solvent)
    for (const [t, v, left] of [['mp: (loses 2H2O at 120 °C), 210 °C.', '210', '(loses 2H2O at 120 °C)'], ['mp: (loses H2O at 120 °C) 210–212 °C.', '210–212', '(loses H2O at 120 °C)'], ['mp: (−H2O at 120 °C) 210 °C.', '210', '(−H2O at 120 °C)'], ['mp: 120 °C (loses H2O) (DSC), 210 °C.', '210', '120 °C (loses H2O) (DSC)'],
      ['mp: 120 °C (loses H2O, DSC), 210 °C.', '210', '120 °C (loses H2O, DSC)'], ['mp: 105 °C (Tg, DSC), 210 °C.', '210', '105 °C (Tg, DSC)'], ['mp: loses H2O at 120 °C (DSC), melts at 210 °C.', '210', 'loses H2O at 120 °C (DSC)'], ['mp 210 °C (DSC).', '210', '(DSC)']]) {
      const c = imported(t);
      expect([t, c.values.mp, c.unrecognised]).toEqual([t, { value: v }, [left]]);
    }
    // (a solvent with water and a temperature in the bracket before it is not water lost, and what a glass transition or a literature value is said of stays)
    for (const [t, v] of [['mp (from H2O at 4 °C) 120–122 °C.', '120–122'], ['mp (EtOH–H2O at 4 °C) 120–122 °C.', '120–122'], ['mp: (−H2O at ca. 120 °C) 210 °C.', '210'], ['mp 210 °C (Tg, 105 °C), 180 °C (polymorph II).', '210'], ['mp 210 °C (Tg, not observed), 150 °C (dec.).', '210'],
      ['mp 120–122 °C (−H2O) (reported), 118 °C.', '120–122'], ['mp 120–122 °C (−H2O) (from ref. 5), 118 °C.', '120–122']]) expect(imported(t).values.mp?.value, t).toBe(v);
    expect(readMeltingPoint(['210 °C (Tg, 105 °C)'])?.c).toBe(210);
    expect(imported('mp: dehydrates at 100–105 °C, melts at 210–212 °C (DSC).').unrecognised).toEqual(['dehydrates at 100–105 °C; (DSC)']);
    // (alone, or beside a literature value, a temperature with water lost at it stays the melting point)
    for (const [t, v] of [['mp 150 °C (−H2O).', '150'], ['mp: white solid, 210 °C, loses H2O.', '210'], ['mp 120 °C (loses H2O), lit. 118 °C.', '120'], ['mp 135–137 °C (loses H2O) (reported 134–136 °C).', '135–137'], ['mp 100–102 °C (−H2O) (ref 12, 101–103 °C).', '100–102'], ['mp 80–82 °C (−H2O) [Ref. 12: 81–82 °C].', '80–82'],
      ['mp 120–122 °C (−H2O), DSC 10 °C/min.', '120–122'], ['mp 135 °C (−H2O), bp 210 °C.', '135'], ['mp 210 °C (glass transition not observed).', '210'], ['mp 85–87 H2O/MeOH.', '85–87'], ['mp 85 water.', '85'], ['mp 100–101 °C water.', '100–101'], ['mp 120–122 °C (EtOH/H2O).', '120–122'], ['mp >300 °C.', '>300'], ['mp-85 °C.', '85'], ['mp −20 °C.', '−20'], ['m.p. 99 °C, lit. 101 °C.', '99']]) expect(imported(t).values.mp?.value, t).toBe(v);
  });
});

describe('Manuscript Check', () => {
  it('takes no yield from "Purity 98% by GC" after an ee', () => {
    for (const t of ['3a, 94% ee. Purity 98% by GC', '94% ee; purity: 98%', '94% ee; purity (HPLC) 98%', '94% ee. Purity by GC: 98%', '94% ee. Purity by 1H NMR: 98%', '94% ee. Purity by GC-MS: 98%', '94% ee. Purity by HPLC-UV: 98%', '94% ee. Conversion by 19F NMR: 98%', '94% ee. Purity by chiral HPLC: 98%', '94% ee. Purity by 31P{1H} NMR: 98%', '94% ee. Purity by ³¹P{¹H} NMR: 98%', '94% ee. Purity by 11B NMR: 98%', '94% ee. Purity by ²H NMR: 98%', '94% ee. Purity by LC/MS: 98%', '94% ee. Purity by reversed-phase HPLC: 98%', '94% ee. Purity of 3a: 98%', '94% ee; purity (LC-MS, 254 nm) 98%', '3a, 94% ee, conversion of >98%']) {
      expect(parseValues(t).yield, t).toBeUndefined();
      expect(parseValues(t).other_percent, t).toHaveLength(1);
    }
    expect(parseValues('3a, 98%, 94% ee').yield).toBe('98');
  });
});

describe('melting points', () => {
  it('reads what the compound decomposes at after a temperature it loses water at', () => {
    for (const t of ['Loses H2O at 120 °C; decomposes at 650 °C', 'Loses water at 120 °C and decomposes at 650 °C', 'Glass transition 105 °C. Decomposes at 650 °C', 'Lost 2H2O at 120 °C; decomposes at 650 °C', '2H2O lost at 120 °C; decomposes at 650 °C', 'Dehydrated at 120 °C; decomposes at 650 °C']) expect([readMeltingPoint([t]), tempCell(t)?.value], t).toEqual([{ c: 650, how: 'decomposes' }, 650]);
    // (what is said beside the water does not make it melt there)
    for (const t of ['Loses half a molecule of water at 120 °C; decomposes at 650 °C', 'Loses 0.5 equiv. H2O at 120 °C; decomposes at 650 °C', '2H2O are lost at 120 °C; decomposes at 650 °C', '120 °C (loses H2O and does not melt); decomposes at 650 °C', '120 °C (loses water with no color change); decomposes at 650 °C']) expect(readMeltingPoint([t]), t).toEqual({ c: 650, how: 'decomposes' });
    expect([readMeltingPoint(['110 °C (dehydrates), bp 240 °C']), readMeltingPoint(['210 °C (glass transition not observed)'])?.c]).toEqual([null, 210]);
    // (a later temperature that says nothing of melting is still none)
    expect(readMeltingPoint(['Loses H2O at 120 °C; density 1.2 at 20 °C'])).toBeNull();
    expect(readMeltingPoint(['Loses H2O at 100 °C; to the oxide which melts at 2000 °C with decomposition'])).toBeNull();
  });
  it('tells TG, thermogravimetry, from Tg', () => {
    expect([readMeltingPoint(['120 °C (TG)'])?.c, tempCell('120 °C (TG)')?.value]).toEqual([120, 120]);
    expect([readMeltingPoint(['120 °C (Tg)']), tempCell('120 °C (Tg)')?.value]).toEqual([null, null]);
  });
  it('in brackets after a semicolon are not a glass transition in another unit', () => {
    expect(tempCell('Tg 105 °C; (962 °C)')?.value).toBe(962);
    expect(tempCell('Tg 105 °C; (105-106 °C)')?.value).toBe('105–106');
    for (const t of ['Tg 105 °C (221 °F)', '105 °C (Tg); (221 °F)', 'Tg 105 °C; (221 °F)']) expect([tempCell(t)?.value, readMeltingPoint([t])], t).toEqual([null, null]);
  });
  it('from PubChem start with one it melts at, not where it loses its water', async () => {
    const texts = ['Loses 2H2O at 120 °C', '962 °C', '960-964 °C', '1763 °F'];
    const record = { Record: { Section: [{ TOCHeading: 'Melting Point', Information: texts.map((String) => ({ Value: { StringWithMarkup: [{ String }] } })) }] } };
    const fetchFn = (async (url: string) => {
      const body = /property/.test(url) ? { PropertyTable: { Properties: [{ CID: 1, Title: 'Example' }] } } : /heading=Melting/.test(url) ? record : null;
      return new Response(JSON.stringify(body ?? {}), { status: body ? 200 : 404 });
    }) as unknown as Fetch;
    expect((await pubchemCompound(1, fetchFn)).meltingPoint).toEqual(['962 °C', '960-964 °C', '1763 °F']);
    texts.splice(0, 1, 'Loses 2H2O at 393 K', 'Loses 2H2O at 120 deg C', 'Loses 2H2O at 120 deg. C', 'Loses 2H2O at 120 degrees Celsius', 'Loses 2H2O at 120 C', 'Glass transition 221 deg F');
    record.Record.Section[0].Information = texts.map((String) => ({ Value: { StringWithMarkup: [{ String }] } }));
    expect((await pubchemCompound(1, fetchFn)).meltingPoint).toEqual(['962 °C', '960-964 °C', '1763 °F']);
    texts.splice(0, 9, 'Loses 2H2O at 120 °C', 'mp 212-214', 'Decomposes at 300 °C');
    record.Record.Section[0].Information = texts.map((String) => ({ Value: { StringWithMarkup: [{ String }] } }));
    expect((await pubchemCard({ cid: 1 }, true, fetchFn))?.fields['Melting point']).toBe('mp 212-214');
  });
});

describe('a complex typed as one label', () => {
  it('has its charge after a lowered count, the digit typed plainly and the sign raised', () => {
    for (const label of ['PtCl₄2⁻', 'PtCl₄2−', 'PtCl₄²⁻']) expect(read(label), label).toEqual(['Pt', 2, 8, 16, -2]);
    expect(count('PtCl₃⁻').charge).toBe(-1);
    // (after a plain digit the sign, raised or not, is read as typed plainly: a charge that can't be told from the count is not guessed)
    // (tetrakis(acetonitrile)copper(I), d10, 18 electrons, its charge raised before a counterion that ends in a digit and a sign: Inorg. Synth. 1990, 28, 68)
    for (const t of ['[Cu(MeCN)4]⁺PF6⁻', '[Cu(MeCN)4]⁺BF4⁻', '[Cu(MeCN)4]⁺PF6−']) expect([t, read(t)]).toEqual([t, ['Cu', 1, 10, 18, 1]]);
    for (const [raised, plain] of [['Fe(CO)12⁻', 'Fe(CO)12−'], ['Fe(CO)4⁻', 'Fe(CO)4−'], ['(PPh3)2Pd2⁺', '(PPh3)2Pd2+'], ['Cp₂Fe2⁺', 'Cp2Fe2+']]) expect([raised, count(raised)?.charge, count(raised)?.electrons]).toEqual([raised, count(plain)?.charge, count(plain)?.electrons]);
  });
  it('is counted with lowered digits and the metal after its ligands', () => {
    expect(read('Cp₂Fe')).toEqual(['Fe', 2, 6, 18, 0]);
    expect(read('Cp₂Fe⁺')).toEqual(['Fe', 3, 5, 17, 1]);
    expect(read('(PPh₃)₂PdCl₂')).toEqual(['Pd', 2, 8, 16, 0]);
    for (const label of ['H₂O', 'CO₂Me', 'P(C₆H₅)₃']) expect(count(label), label).toBeUndefined();
  });
  it('says that no ligands are read from the label, where one is drawn too', () => {
    // (a made-up one: the osmiamate ion, [OsO3(N)]−, is read for its ligands)
    const c = count('[Pt(N)O₃]⁻', 'Cl');
    expect(c.notes.join(' ')).toContain('no ligands from the label');
  });
});

describe('borders', () => {
  const sides = (s: Sheet, row: number, col: number) => Object.entries(s.styleAt(row, col)?.borders ?? {}).filter(([, b]) => b).map(([k]) => k).sort().join();
  const rows = (r1: number, r2: number) => ({ r1, c1: 0, r2, c2: MAX_COLS - 1 });
  const sheet = () => { const s = new Workbook(['Sheet1']).sheets[0]; s.setInput(0, 3, 'x'); s.setInput(4, 1, 'y'); return s; };
  it('run along the bottom of more than 50,000 whole rows', () => {
    for (const how of ['outside', 'bottom', 'thick-bottom', 'top-bottom'] as const) {
      const s = sheet();
      s.setBorders(rows(1, 60000), how);
      expect([0, 2, 99].map((c) => sides(s, 60000, c)), how).toEqual([how === 'outside' ? 'bottom,left' : 'bottom', 'bottom', 'bottom']);
      expect([sides(s, 59999, 2), sides(s, 60001, 2)], how).toEqual(['', '']);
    }
  });
  it('round the whole sheet reach the right edge of a formatted row', async () => {
    const s = sheet();
    s.patchStyle(rows(2, 2), { bold: true });
    s.setBorders(rows(0, MAX_ROWS - 1), 'outside');
    expect([2, 3].map((r) => sides(s, r, MAX_COLS - 1))).toEqual(['right', 'right']);
    expect(s.styleAt(2, MAX_COLS - 1)?.bold).toBe(true);
    // (the sheet is in use no further than its cells, and No Border takes the edge off)
    expect(s.lastCol).toBe(3);
    const again = (await readXlsx(await writeXlsx(s.wb, NO_PICTURES))).book.sheet;
    expect([again.lastCol, sides(again, 2, MAX_COLS - 1), sides(again, 3, MAX_COLS - 1)]).toEqual([3, 'right', 'right']);
    // (also after a column was deleted, which takes the edge in with it)
    s.deleteCols(1, 1);
    expect((await readXlsx(await writeXlsx(s.wb, NO_PICTURES))).book.sheet.lastCol).toBe(2);
    s.setBorders(rows(0, MAX_ROWS - 1), 'none');
    expect([2, 3].map((r) => sides(s, r, MAX_COLS - 1))).toEqual(['', '']);
  });
});

describe('a combo chart from an Excel file', () => {
  it('takes the axis that is shown where the hidden one is written with no value', () => {
    const b = newChartBox('combo'), chart = { ...b.chart, x: { ...b.chart.x, title: 'Catalyst' } };
    const xml = chartXml(chart, boxData({ ...b, chart }));
    const axes = xml.match(/<c:catAx>.*?<\/c:catAx>/g)!;
    expect(axes).toHaveLength(2);
    // (the hidden axis first; CT_Boolean's value is true when left out: ECMA-376 Part 1, 21.2.2.40)
    const other = xml.replace(axes[1], '').replace(axes[0], axes[1].replace('<c:delete val="1"/>', '<c:delete/>') + axes[0]);
    const got = readChartXml(new DOMParser().parseFromString(other, 'application/xml'), chart.at, chart.w, chart.h, 7)!;
    expect(got.chart.x.title).toBe('Catalyst');
  });
});
