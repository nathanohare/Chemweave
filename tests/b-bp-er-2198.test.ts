// @vitest-environment jsdom
//
// Boiling points at other pressures, HRMS tables' headers, enantiomeric ratios and incomplete pictures.
//
// no source needed: the masses, ratios, yields and boiling points are made up for the readers, which copy what is printed; an
// estimate is compared with the reading it comes from, and the ee of an er is |a − b| / (a + b), its definition (IUPAC Gold Book,
// enantiomer excess).
import { beforeAll, describe, expect, it } from 'vitest';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { pubchemCard, pubchemCompound, type Fetch } from '../src/chem/pubchem';
import { tempCell } from '../src/kb/compounds';
import { compileSi } from '../src/si/compile-doc';
import { eeValue } from '../src/si/ms-check';
import { parseValues } from '../src/si/ms-parse';
import { wordTable } from '../src/si/ms-read';
import { readTableText } from '../src/si/ms-reports';
import type { Json } from '../src/si/project';
import { parseCompound, parseData } from '../src/si/si-import';
import { modalWindows, openProject } from './review-batch06-helpers';

beforeAll(modalWindows);

describe('Physical Constants boiling points at other pressures', () => {
  it('a temperature given again in brackets in another unit is at the same pressure', () => {
    // no source needed: the two readings of one text are one measurement
    expect(tempCell('bp10 248 °F (120 °C)', 'bp')).toMatchObject({ value: tempCell('bp10 120 °C', 'bp')!.value, estimate: true });
  });
  const at = (text: string): [number | undefined, boolean] => { const c = tempCell(text, 'bp'); return [c?.value ?? undefined, !!c?.estimate]; };
  it('cm Hg, inHg and microns are pressures', () => {
    // CRC Handbook of Chemistry and Physics, Vapor Pressure of Water: it boils at 50 °C under 12.35 kPa (9.26 cm Hg) and at 100 °C under 1 atm
    const water = at('50 °C at 9.26 cm Hg');
    expect(Math.abs(water[0]! - 100)).toBeLessThan(10);
    expect(water[1]).toBe(true);
    expect(at('100 °C at 2 inHg')[1]).toBe(true);
    for (const t of ['50 °C at 100 microns', '100 °C at 100 micrometers Hg']) expect(at(t)[0], t).toBeUndefined();
  });
  it('a pressure written before the temperature is its pressure', () => {
    // 120 °C at 10 mmHg by hand from Trouton's rule, as tests/kb-value-notes.test.ts has it: 247.9 °C at 1 atm
    const want = [248, true];
    for (const t of ['bp10 120 °C', 'bp₁₀ 120 °C', 'at 10 mm Hg: 120 °C']) expect(at(t), t).toEqual(want);
    expect(at('bp760 100 °C')).toEqual([100, false]);
    expect(at('760 mm Hg: 245 °C, 10 mm Hg: 118 °C')).toEqual([245, false]);
    expect(at('100 °C at 10 mm Hg, 250 °C')).toEqual([250, false]);
  });
  it('a reading above normal pressure is not carried to 1 atm', () => {
    expect(at('200 °C at 50 atm')[0]).toBeUndefined();
    expect(readBoilingPoint(['200 °C at 50 atm'])).toBeNull();
    expect(at('100 °C at 380 mm Hg')[1]).toBe(true);
  });
  it('a length is no pressure, and no estimate above where it decomposes', () => {
    // no source needed: the made-up temperature itself is what is read
    expect(at('capillary 3 mm, 100 °C')).toEqual([100, false]);
    expect(at('180 °C (dec); 100 °C at 10 mm Hg')[0]).toBeUndefined();
  });
  it('a temperature the compound only decomposes at is not its boiling point beside one under vacuum', () => {
    expect(at('119 °C at 10 mm Hg; 250 °C (decomposes)')[0]).toBeUndefined();
    expect(at('243.5 °C, decomp (760 mm Hg); 173.5 °C at 100 mm Hg')).toEqual([243.5, false]);
  });
});

describe('the compound card', () => {
  it('shows the boiling point at normal pressure, not PubChem’s first one', async () => {
    const view = (texts: string[]) => ({ Record: { Section: [{ TOCHeading: 'Boiling Point', Information: texts.map((String) => ({ Value: { StringWithMarkup: [{ String }] } })) }] } });
    const card = async (texts: string[]): Promise<string[]> => {
      const fetchFn = (async (url: string) => {
        const body = /heading=Boiling/.test(url) ? view(texts) : /property/.test(url) ? { PropertyTable: { Properties: [{ CID: 1, Title: 'Example' }] } } : null;
        return new Response(JSON.stringify(body ?? {}), { status: body ? 200 : 404 });
      }) as unknown as Fetch;
      return [JSON.stringify(await pubchemCard({ cid: 1 }, true, fetchFn)), (await pubchemCompound(1, fetchFn)).boilingPoint[0]];
    };
    const [shown, first] = await card(['118 °C at 10 mm Hg', '120 °C at 11 mm Hg', '121 °C at 12 mm Hg', '245 °C at 760 mm Hg']);
    expect(shown).toContain('245 °C at 760 mm Hg');
    expect(first).toBe('245 °C at 760 mm Hg');
    expect((await card(['118 °C at 10 mm Hg']))[0]).toContain('118 °C at 10 mm Hg');
  }, 20000);   // (each request waits its turn, a fifth of a second apart)
});

describe('HRMS table headers', () => {
  const masses = (text: string): unknown => { const r = readTableText(text); return [[...r.measured], r.calculated]; };
  // no source needed: made-up masses, only which column each is read from is checked
  const want = [[285.076], [285.0757]];
  it('"m/z exp." beside "m/z calcd" is the found mass, with tabs or spaces', () => {
    for (const gap of ['\t', '   ', ' ']) {
      expect(masses(['m/z calcd', 'm/z exp.', 'ppm'].join(gap) + '\n' + ['285.0757', '285.0760', '1.0'].join(gap)), JSON.stringify(gap)).toEqual(want);
      expect(masses(['m/z exp.', 'm/z calcd', 'ppm'].join(gap) + '\n' + ['285.0760', '285.0757', '1.0'].join(gap)), JSON.stringify(gap)).toEqual(want);
    }
    expect(masses('Meas. m/z  Calc. m/z  ppm\n285.0760  285.0757  1.0')).toEqual(want);
  });
  it('a line break in a header cell in quotes', () => {
    expect(masses('"m/z\ncalcd","m/z\r\nfound",ppm\n285.0757,285.0760,1.0\n')).toEqual(want);
  });
  it('quote marks and wide spaces inside the names', () => {
    expect(masses('"m/z ""calcd""","m/z ""found""",ppm\n285.0757,285.0760,1.0\n')).toEqual(want);
    expect(masses('m/z  calcd  m/z  exp.\n285.0757  285.0760')).toEqual(want);
  });
  it('two columns named m/z and Calculated, a wide space inside a name, and ditto marks', () => {
    expect(masses('m/z   Calculated\n285.0760   285.0757')).toEqual(want);
    expect(masses('Calculated  m/z    Found  m/z\n285.0757    285.0760')).toEqual(want);
    expect(masses('m/z\tm/z\ncalcd\tfound\n285.0757\t285.0760')).toEqual(want);
    expect((masses('Compound\tCalcd\tFound\n1a\t285.0757\t285.0760\n"\t285.0757\t285.0761\n"\t285.0757\t285.0762') as number[][])[0]).toHaveLength(3);
  });
  it('"m/z" on a row of its own over "calcd" and "found"', () => {
    expect(masses(',m/z,,\nCompound,calcd,found,ppm\n1a,285.0757,285.0760,1.0\n')).toEqual(want);
    // (Compound or Intensity named only above)
    expect(masses('Compound,m/z,m/z\n,calcd,found\n1a,285.0757,285.0760\n')).toEqual(want);
    expect(masses('Compound,m/z,m/z,Intensity\n,calcd,found,\n1a,285.0757,285.0760,1200\n')).toEqual(want);
    expect(masses('Compound,Formula,m/z,\n,,calcd,found\n1a,C17H16O2S,285.0757,285.0760\n')).toEqual(want);
  });
});

describe('Manuscript Check: the ee of an er', () => {
  it('an er in brackets, after "of", with "to" or with how it was measured', () => {
    for (const t of ['er [97/3]', 'er of 97/3', 'e.r. of 97/3', 'er 97 to 3', 'er (HPLC) 97/3', 'er (S/R) 97/3', '(97/3) er', 'enantiomeric ratio 97/3', '(97/3)', 'e.r. (S/R = 3/97)']) expect(eeValue(t), t).toEqual(['', 94, true]);
    for (const t of ['er of 97/3', '(97:3) er', 'enantiomeric ratio of 97:3']) expect(parseValues(t).er, t).toBe('97:3');
    expect(eeValue('94% ee')).toEqual(['', 94, false]);
  });
  it('the eluent in brackets after the label is not the er, and Er(III) is erbium', () => {
    for (const t of ['97/3 er (90:10, hexanes/iPrOH)', '97/3 er (90:10 hexanes:iPrOH)', '97 to 3 er (90:10, hexane/EtOH)']) expect(parseValues(t).er, t).toBe('97:3');
    expect(parseValues('Er(III) 90:10').er).toBeUndefined();
  });
  it('an eluent, a range, a catalyst or another label’s ratio is no er', () => {
    for (const t of ['er (hexanes:iPrOH) 90:10', 'er (hexanes) 90:10', '(hexanes/EtOAc 10:1) er was determined', 'Er(OTf)3 (10:1)', 'er 90 to 95 (3 runs)']) expect(parseValues(t).er, t).toBeUndefined();
    for (const t of ['97:3 er (90:10, hexanes/iPrOH)', '10:1 dr (NMR) 97:3 er', 'dr (10:1) er (97:3)', 'er 97/3 by HPLC']) expect(parseValues(t).er, t).toBe('97:3');
    for (const t of ['10:1 dr (NMR) 97:3 er', 'dr (10:1) er (97:3)', '10:1 dr (1:1, CDCl3)']) expect(parseValues(t).dr, t).toBe('10:1');
  });
});

describe('Manuscript Check: tables in two halves', () => {
  it('a half with a result the other lacks has rows of its own', () => {
    const rows = wordTable([['Product', 'Yield (%)', 'ee (%)', 'Product', 'Yield (%)', 'dr'], ['3a', '90', '95', '3d', '70', '10:1']])!.rows.map((r) => r.fields);
    expect(rows).toEqual([{ product_id: '3a', yield: '90', ee: '95' }, { product_id: '3d', yield: '70', dr: '10:1' }]);
  });
  it('two groups of the same columns are told apart by the names over them', () => {
    const [row] = wordTable([['', 'Ligand L1', '', 'Ligand L2', ''], ['Entry', 'Yield', 'ee', 'Yield', 'ee'], ['1', '90', '95', '80', '70']])!.rows;
    expect(Object.values(row.cells)).toEqual(['1', '90', '95', '80', '70']);
    expect(row.fields).toEqual({ entry: '1' });
  });
  it('isolated beside NMR or crude, and after beside before, give the product’s own', () => {
    const fields = (rows: string[][]): unknown => wordTable(rows)!.rows[0].fields;
    expect(fields([['', 'Isolated', 'NMR'], ['Entry', 'Yield', 'Yield'], ['1', '80%', '90%']])).toEqual({ entry: '1', yield: '80', yield_nmr: '90' });
    expect(fields([['', 'Crude', '', 'Isolated', ''], ['Entry', 'Yield', 'dr', 'Yield', 'dr'], ['1', '90%', '5:1', '80%', '10:1']])).toEqual({ entry: '1', yield: '80', dr: '10:1' });
    expect(fields([['', 'Before', 'After'], ['Entry', 'ee', 'ee'], ['1', '80%', '99%']])).toEqual({ entry: '1', ee: '99' });
    // (columns named for the ee and the er both; a row of group names shorter than the columns)
    expect(fields([['', 'Before', 'After'], ['Entry', 'ee / er', 'ee / er'], ['1', '90:10', '97:3']])).toEqual({ entry: '1', er: '97:3' });
    expect(fields([['', 'Ligand L1', 'Ligand L2'], ['Entry', 'ee / er', 'ee / er'], ['1', '90:10', '97:3']])).toEqual({ entry: '1' });
    expect(fields([['', 'Ligand L1', '', 'Ligand L2'], ['Entry', 'Yield', 'ee', 'Yield', 'ee'], ['1', '90', '95', '80', '70']])).toEqual({ entry: '1' });
  });
});

describe('Import SI: er and dr', () => {
  const read = (line: string): [unknown, unknown, string[]] => { const c = parseCompound('1', 'Example', []); parseData(line, c); return [c.values.ee?.value ?? null, c.values.dr?.value ?? null, c.unrecognised]; };
  it('an er with a slash or in brackets', () => {
    for (const t of ['er (97/3)', 'er 97/3', '97/3 er', 'er (97:3)']) {
      expect(read(`Yield: 45 mg (90%), ${t}.`), t).toEqual(['97:3 er', null, []]);
      expect(read(`${t}.`), t).toEqual(['97:3 er', null, []]);
    }
  });
  it('the dr of the starting material, or before recrystallization, is not the compound’s, and is listed', () => {
    for (const t of ['Prepared from 2a (10:1 dr).', 'The starting material had 10:1 dr.', 'Yield: 45 mg (90%), starting from 10:1 dr material.', 'Yield: 45 mg (90%) using 2a of 10:1 dr.', '(10:1 dr before recrystallization)', '10:1 dr (NMR) before recrystallization.', 'dr (HPLC) 10:1 before recrystallization.', '10:1 dr (by NMR) prior to recrystallization.', 'Yield: 45 mg (90%), dr of 10:1 before recrystallization.']) {
      const [, dr, left] = read(t);
      expect(dr, t).toBeNull();
      expect(left.join(' '), t).toMatch(/10:1 dr|dr (?:of|\(HPLC\)) 10:1/);
    }
    expect(read('Yield: 45 mg (90%, 20:1 dr) (10:1 dr before recrystallization).')[1]).toBe('20:1');
    expect(read('Yield: 45 mg (90%), 10:1 dr.')).toEqual([null, '10:1', []]);
    for (const t of ['Yield: 45 mg (90%), 97:3 er (90:10, hexanes/iPrOH).', 'Yield: 45 mg (90%), 97:3 er using a Chiralcel OD-H column.']) expect(read(t)[0], t).toBe('97:3 er');
  });
  it('"10:1 d.r. and 97:3 e.r.", and D.R. and E.R. in capitals', () => {
    for (const t of ['10:1 d.r. and 97:3 e.r.', 'D.R. 10:1, E.R. 97:3', 'D.R. of 10:1, E.R. of 97:3']) expect(read(t), t).toEqual(['97:3 er', '10:1', []]);
  });
});

describe('Compile: incomplete pictures', () => {
  const be = (v: number): number[] => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const chunk = (type: string, data: number[]): number[] => [...be(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
  /** A 200 × 100 PNG's chunks (PNG 1.2, 3.2), whose file ends in its picture data. */
  const cut = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', [...be(200), ...be(100), 8, 6, 0, 0, 0]), ...chunk('IDAT', new Array(40).fill(1))]).slice(0, 60);
  const host = { drawingFiles: () => null, contentsOf: () => null, facts: async (m: string[]) => m.map(() => null), pdfPages: async () => null } as never;
  it('a spectrum whose PNG ends too soon is said in the notes', async () => {
    const { p, f } = await openProject();
    const c = p.compounds[0], spectra = (c.data.values as { spectra: Json[] }).spectra;
    spectra.splice(0, spectra.length, { file: 'one.png', type: '13C' });
    f.files.set(`${c.folder}/spectra/one.png`, cut);
    expect((await compileSi(p, host)).notes.filter((n) => n.includes('one.png is incomplete'))).toHaveLength(1);
  });
});
