// @vitest-environment jsdom
//
// Outside review, batch D (Spreadsheet): Remove Duplicates and Advanced Filter's unique records
// keep distinct molecules apart; the stock solution template reads a purity typed as 95% or as
// 95; workbook text can't reach the HTML or CSS of copied and printed cells; and CSV files don't
// start a text cell with a formula another program would run.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Workbook, type ChemHost, type Structure } from '../src/sheet/workbook';
import type { MolProps } from '../src/sheet/properties';
import type { Contents } from '../src/model';
import { removeDuplicates, advancedRows } from '../src/sheet/data-tools';
import { SHEET_TEMPLATES } from '../src/sheet/templates';
import { keyOf } from '../src/sheet/refs';
import { csvText } from '../src/io/sheet-files';
import { runsHtml } from '../src/text/html';
import { rig, stubBrowser } from './review-batch12-harness';

// ---------------------------------------------------------------- structures compared by SMILES

// A drawing that carries its SMILES as a caption, and a chemistry stand-in that answers with it:
// the test is about how answers are compared, so no chemistry engine is needed.
const drawn = (smiles: string): Contents => ({ atoms: [], bonds: [], arrows: [], shapes: [], captions: [{ id: 1, x: 0, y: 0, runs: [{ text: smiles }] } as never] });
const smilesOf = (st: Structure) => (st.contents.captions[0] as unknown as { runs: { text: string }[] }).runs[0].text;
const props = (smiles: string): MolProps => ({ formula: '', mw: 0, exact: 0, charge: 0, smiles, inchikey: smiles, clogp: 0, tpsa: 0, hbd: 0, hba: 0, rotb: 0 });
const host: ChemHost = { structure: (st) => props(smilesOf(st)), smiles: (t) => props(t) };

// SMILES for benzene (aromatic atoms in lowercase) and cyclohexane (aliphatic, uppercase): Daylight
// Theory Manual, section 3 (SMILES), "Aromaticity": c1ccccc1 is benzene, C1CCCCC1 cyclohexane.
const BENZENE = 'c1ccccc1', CYCLOHEXANE = 'C1CCCCC1';

function structureBook(): Workbook {
  const wb = new Workbook();
  wb.chem = host;
  const s = wb.sheet;
  wb.edit('Type', () => {
    s.setInput(0, 0, 'Compound'); s.setInput(0, 1, 'Drawn');
    s.setInput(1, 0, 'benzene'); s.setStructure(1, 1, drawn(BENZENE));
    s.setInput(2, 0, 'cyclohexane'); s.setStructure(2, 1, drawn(CYCLOHEXANE));
    s.setInput(3, 0, 'benzene again'); s.setStructure(3, 1, drawn(BENZENE));
  });
  return wb;
}

describe('Remove Duplicates and unique records tell molecules apart', () => {
  it('keeps benzene and cyclohexane drawn in cells, removing only the real repeat', () => {
    const wb = structureBook();
    let got = { removed: 0, kept: 0 };
    wb.edit('Remove', () => { got = removeDuplicates(wb.sheet, { r1: 0, c1: 0, r2: 3, c2: 1 }, [1], true); });
    expect(got).toEqual({ removed: 1, kept: 2 });
    expect(wb.sheet.value(1, 0)).toBe('benzene');
    expect(wb.sheet.value(2, 0)).toBe('cyclohexane');
  });

  it('compares SMILES typed as text with capitals, under a SMILES heading or with no heading', () => {
    // with a heading: the formulas Co (cobalt) and CO (carbon monoxide) are different compounds
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Type', () => {
      s.setInput(0, 0, 'Formula'); s.setInput(1, 0, 'Co'); s.setInput(2, 0, 'CO'); s.setInput(3, 0, 'Co');
      s.setInput(0, 2, 'SMILES'); s.setInput(1, 2, BENZENE); s.setInput(2, 2, CYCLOHEXANE); s.setInput(3, 2, BENZENE);
    });
    expect(removeDuplicates(s, { r1: 0, c1: 0, r2: 3, c2: 0 }, [0], true)).toEqual({ removed: 1, kept: 2 });
    expect([s.value(1, 0), s.value(2, 0), s.value(3, 0)]).toEqual(['Co', 'CO', null]);
    wb.undo();
    expect(removeDuplicates(s, { r1: 0, c1: 2, r2: 3, c2: 2 }, [2], true)).toEqual({ removed: 1, kept: 2 });
    // no heading: a column whose every entry reads as SMILES
    const w2 = new Workbook();
    w2.edit('Type', () => { w2.sheet.setInput(0, 0, BENZENE); w2.sheet.setInput(1, 0, CYCLOHEXANE); });
    expect(removeDuplicates(w2.sheet, { r1: 0, c1: 0, r2: 1, c2: 0 }, [0], false)).toEqual({ removed: 0, kept: 2 });
  });

  it('still ignores capitals in ordinary text, as Excel does', () => {
    // Microsoft Support, "Filter for unique values or remove duplicate values"
    // (https://support.microsoft.com/en-us/excel/get-started/filter-for-unique-values-or-remove-duplicate-values):
    // "A comparison of duplicate values depends on what appears in the cell—not the underlying
    // value stored in the cell." That page doesn't speak of capitals; Excel's Remove Duplicates
    // ignores them (as this sheet's existing Remove Duplicates test already has it), so ordinary
    // text that differs only in capitals is still a repeat
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Type', () => { s.setInput(0, 0, 'Solvent'); s.setInput(1, 0, 'Toluene'); s.setInput(2, 0, 'TOLUENE'); s.setInput(3, 0, 'THF'); });
    expect(removeDuplicates(s, { r1: 0, c1: 0, r2: 3, c2: 0 }, [0], true)).toEqual({ removed: 1, kept: 2 });
  });

  it('decides for each pair of entries, so a column mixing molecules and words still tells molecules apart', () => {
    // CoCl2 is cobalt(II) chloride and COCl2 phosgene; Co is cobalt and CO carbon monoxide (IUPAC,
    // Nomenclature of Inorganic Chemistry 2005, IR-3.1: element symbols begin with a capital and a
    // second letter is lower case). CCO is ethanol in SMILES (Daylight Theory Manual, section 3).
    const wb = new Workbook();
    const s = wb.sheet;
    const col = (vals: string[], c: number) => vals.forEach((v, i) => s.setInput(i, c, v));
    wb.edit('Type', () => {
      // no heading, molecules mixed with "not available" written two ways
      col([BENZENE, 'n/a', CYCLOHEXANE, 'CCO', 'N/A', 'cco'], 0);
      // a heading that names formulas, over formulas and words
      col(['Reagent formula', 'CoCl2', 'COCl2', 'Co', 'CO', 'Apple', 'apple', 'Yes', 'yes', 'No', 'no'], 2);
    });
    expect(removeDuplicates(s, { r1: 0, c1: 0, r2: 5, c2: 0 }, [0], false)).toEqual({ removed: 1, kept: 5 });
    expect([0, 1, 2, 3, 4].map((r) => s.value(r, 0))).toEqual([BENZENE, 'n/a', CYCLOHEXANE, 'CCO', 'cco']);
    expect(removeDuplicates(s, { r1: 0, c1: 2, r2: 10, c2: 2 }, [2], true)).toEqual({ removed: 3, kept: 7 });
    expect([1, 2, 3, 4, 5, 6, 7].map((r) => s.value(r, 2))).toEqual(['CoCl2', 'COCl2', 'Co', 'CO', 'Apple', 'Yes', 'No']);
    // Advanced Filter's unique records, with a heading that says nothing about chemistry
    const w2 = new Workbook();
    w2.edit('Type', () => ['Compound', BENZENE, CYCLOHEXANE, 'CCO', 'Ethanol', 'ETHANOL'].forEach((v, i) => w2.sheet.setInput(i, 0, v)));
    expect(advancedRows(w2.sheet, { list: { r1: 0, c1: 0, r2: 5, c2: 0 }, criteria: null, unique: true })).toEqual([1, 2, 3, 4]);
  });

  it('needs strong evidence before capitals count: IDs, words and single letters still match as in Excel', () => {
    // Excel's Remove Duplicates ignores capitals (Microsoft Support, "Filter for unique values or
    // remove duplicate values"); only a column that clearly holds molecules compares exactly
    const pairs = [['Sample1', 'sample1'], ['run2', 'RUN2'], ['jd1-045', 'JD1-045'], ['jdoe@example.org', 'JDOE@example.org'],
      ['Lot3', 'LOT3'], ['BOOK', 'book'], ['Tube(a)', 'tube(a)'], ['PI', 'Pi'], ['Y', 'y'], ['T', 't'], ['N', 'n'], ['F', 'f'],
      ['5a', '5A'], ['10min', '10MIN'], ['h2o', 'H2O']];
    const flat = pairs.flat();
    for (const head of ['Sample', null]) {
      const wb = new Workbook();
      const s = wb.sheet;
      const at = head ? 1 : 0;
      wb.edit('Type', () => { if (head) s.setInput(0, 0, head); flat.forEach((v, i) => s.setInput(at + i, 0, v)); });
      const R = { r1: 0, c1: 0, r2: at + flat.length - 1, c2: 0 };
      if (head) expect(advancedRows(s, { list: R, criteria: null, unique: true }).length).toBe(pairs.length);
      expect(removeDuplicates(s, R, [0], !!head)).toEqual({ removed: pairs.length, kept: pairs.length });
    }
    // in a column that does hold SMILES, IDs, words and single letters still ignore capitals
    const wb = new Workbook();
    const s = wb.sheet;
    const inChem = [['Sample1', 'sample1'], ['jd1-045', 'JD1-045'], ['Lot3', 'LOT3'], ['BOOK', 'book'], ['Tube(a)', 'tube(a)'], ['Y', 'y'], ['N', 'n'], ['jdoe@example.org', 'JDOE@example.org']];
    const vals = ['SMILES', BENZENE, CYCLOHEXANE, ...inChem.flat()];
    wb.edit('Type', () => vals.forEach((v, i) => s.setInput(i, 0, v)));
    expect(removeDuplicates(s, { r1: 0, c1: 0, r2: vals.length - 1, c2: 0 }, [0], true)).toEqual({ removed: inChem.length, kept: 2 + inChem.length });
    expect(s.value(1, 0)).toBe(BENZENE);
    expect(s.value(2, 0)).toBe(CYCLOHEXANE);
  });

  it('formulas typed with no heading and no SMILES beside them are compared as text', () => {
    // CoCl2 / COCl2 could be cobalt(II) chloride and phosgene, but with nothing to say the column
    // holds chemistry, capitals are ignored as in Excel
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Type', () => ['Item', 'CoCl2', 'COCl2', 'PI', 'Pi'].forEach((v, i) => s.setInput(i, 0, v)));
    expect(removeDuplicates(s, { r1: 0, c1: 0, r2: 4, c2: 0 }, [0], true)).toEqual({ removed: 2, kept: 2 });
  });

  it('Advanced Filter\'s unique records keep both molecules', () => {
    const wb = structureBook();
    expect(advancedRows(wb.sheet, { list: { r1: 0, c1: 1, r2: 3, c2: 1 }, criteria: null, unique: true })).toEqual([1, 2]);
    const w2 = new Workbook();
    const s = w2.sheet;
    w2.edit('Type', () => { s.setInput(0, 0, 'SMILES'); s.setInput(1, 0, BENZENE); s.setInput(2, 0, CYCLOHEXANE); });
    expect(advancedRows(s, { list: { r1: 0, c1: 0, r2: 2, c2: 0 }, criteria: null, unique: true })).toEqual([1, 2]);
  });
});

// ---------------------------------------------------------------- the stock solution template

describe('Stock solution template: purity', () => {
  // Volume of a neat liquid = mass / (density × purity as a fraction): 100 mg of a liquid of
  // density 1.000 g/mL at 95% purity is 100 / (1.000 × 0.95) = 105.26 µL (the definition of
  // density, IUPAC Gold Book, "mass density", https://doi.org/10.1351/goldbook.M03718).
  // The purity cell is formatted as a percentage, and typing into it follows Excel's automatic
  // percent entry (Microsoft Support, "Format numbers as percentages", "Formatting empty cells"):
  // "Numbers equal to and larger than 1 are converted to percentages by default; and numbers
  // smaller than 1 are multiplied by 100 to convert them to percentages."
  const make = (purity: string) => {
    const wb = SHEET_TEMPLATES.find((t) => t.id === 'stock-solution')!.make();
    const s = wb.sheets[0];
    // MW 100 g/mol, 0.1 M, 10 mL: 100 mg to weigh; density 1 g/mL
    wb.edit('Type', () => { s.setInput(2, 1, '100'); s.setInput(4, 1, '0.1'); s.setInput(5, 1, '10'); s.setInput(9, 1, '1'); s.typeInput(10, 1, purity); });
    return s;
  };
  const volume = (s: ReturnType<typeof make>) => s.values.get(keyOf(11, 1)) as number;

  it('reads 95% and 95 alike, and shows both as 95.0%', () => {
    for (const typed of ['95', '95%']) {
      const s = make(typed);
      expect(s.values.get(keyOf(6, 1))).toBe(100);
      expect(volume(s)).toBeCloseTo(105.263, 2);
      expect(s.shownText(10, 1)).toBe('95.0%');
    }
  });

  it('reads a purity of 95 written without typing (paste, the command line, an AI assistant) as 95%, not 9500%', () => {
    // (a number over 1 can't be a fraction of the whole: read as a percentage, as the template says)
    const wb = SHEET_TEMPLATES.find((t) => t.id === 'stock-solution')!.make();
    const s = wb.sheets[0];
    wb.edit('Set', () => { s.setInput(2, 1, '100'); s.setInput(4, 1, '0.1'); s.setInput(5, 1, '10'); s.setInput(9, 1, '1'); s.setInput(10, 1, '95'); });
    expect(s.values.get(keyOf(10, 1))).toBe(95);
    expect(volume(s)).toBeCloseTo(105.263, 2);
    // typed: 95 and 95% as before; 0.5% is half a percent, 50% a half
    expect(volume(make('95'))).toBeCloseTo(105.263, 2);
    expect(volume(make('0.5%'))).toBeCloseTo(20000, 6);
    expect(volume(make('50%'))).toBeCloseTo(200, 6);
  });

  it('keeps 100% as the starting purity', () => {
    const wb = SHEET_TEMPLATES.find((t) => t.id === 'stock-solution')!.make();
    const s = wb.sheets[0];
    expect(s.values.get(keyOf(10, 1))).toBe(1);
    expect(s.shownText(10, 1)).toBe('100.0%');
    expect(volume(make('100'))).toBeCloseTo(100, 6);
  });

  it('reads 1 as 1% and 0.5% as half a percent, and shows 99.5% without rounding it to 100%', () => {
    // 100 mg at 1%: 100 / 0.01 = 10000 µL; at 0.5%: 100 / 0.005 = 20000 µL; at 99.5%: 100 / 0.995 = 100.503 µL
    expect(volume(make('1'))).toBeCloseTo(10000, 6);
    expect(make('1').shownText(10, 1)).toBe('1.0%');
    expect(volume(make('0.5%'))).toBeCloseTo(20000, 6);
    expect(make('0.5%').shownText(10, 1)).toBe('0.5%');
    expect(volume(make('99.5'))).toBeCloseTo(100.503, 2);
    expect(make('99.5').shownText(10, 1)).toBe('99.5%');
    // as in Excel, a number below 1 is a fraction already: 0.5 is 50%, and shows as 50%
    expect(make('0.5').shownText(10, 1)).toBe('50.0%');
    expect(volume(make('0.5'))).toBeCloseTo(200, 6);
  });

  it('is typed like any other cell: a formula or text stays as typed', () => {
    expect(make('=19/20').shownText(10, 1)).toBe('95.0%');
    expect(volume(make('=19/20'))).toBeCloseTo(105.263, 2);
    expect(make('=95').values.get(keyOf(10, 1))).toBe(95); // a formula's answer is not rewritten
    expect(make('high').value(10, 1)).toBe('high');
  });

  it('applies only to typing into a cell formatted as a percentage', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Type', () => {
      s.typeInput(0, 0, '95');
      s.patchStyle({ r1: 1, c1: 0, r2: 1, c2: 0 }, { numFmt: '0 "%"' }); // a percent sign in quotes is only text
      s.typeInput(1, 0, '95');
      s.patchStyle({ r1: 2, c1: 0, r2: 2, c2: 0 }, { numFmt: '0%' });
      s.setInput(2, 0, '95'); // pasted or filled, not typed
    });
    expect([s.value(0, 0), s.value(1, 0), s.value(2, 0)]).toEqual([95, 95, 95]);
  });
});

// ---------------------------------------------------------------- HTML and CSS from workbook text

describe('Copied and printed cells: a file\'s fonts and colors stay inside their CSS', () => {
  beforeEach(() => stubBrowser());
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  // a font name made to end the style attribute and start an element, and one made to end the
  // CSS string and add a rule of its own
  const BREAK_OUT = 'Calibri"><img src=x onerror=alert(1)>';
  const CSS_OUT = "Calibri';background:url(https://example.com/x);x:'";
  /** Does any element's style, as the browser reads it, have a background picture (a fetch)? */
  const fetches = (root: Element) => [root, ...root.querySelectorAll('[style]')].some((e) => /url\(/.test((e as HTMLElement).style.backgroundImage + (e as HTMLElement).style.background));

  it('a cell\'s font and color reach neither the HTML nor a CSS rule of their own', () => {
    const { wb, priv } = rig();
    const s = wb.sheet;
    wb.edit('Type', () => {
      s.setInput(0, 0, 'a');
      s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { font: BREAK_OUT, color: 'red;background:url(https://example.com/y)', fill: '#ff0000"><b>x</b>' });
      s.setInput(1, 0, 'b');
      s.patchStyle({ r1: 1, c1: 0, r2: 1, c2: 0 }, { font: CSS_OUT });
    });
    for (const fit of [undefined, { w: 64, h: 20 }]) {
      for (const r of [0, 1]) {
        const cell = priv.cellHtml(s, r, 0, false, fit) as { attrs: string; body: string };
        const td = document.createElement('tr');
        td.innerHTML = `<td${cell.attrs}>${cell.body}</td>`;
        const el = td.querySelector('td')!;
        expect(td.querySelector('img, b')).toBeNull();
        expect(el.textContent).toBe(r === 0 ? 'a' : 'b');
        // the font name stays inside its CSS string: no background of its own is fetched
        expect(fetches(td)).toBe(false);
      }
    }
  });

  it('rich text in a cell: a run\'s font name with a line break in it stays inside its CSS string', () => {
    // CSS 2.1, section 4.3.7 (Strings): "A string cannot directly contain a newline"; a line
    // break ends the string, and what follows it would be read as CSS of its own. Written as \a.
    const html = runsHtml([{ text: 'a', font: 'Calibri\n;background:url(https://example.com/z);x:' }, { text: 'b', font: "O'Brien\r\nSans" }]);
    expect(html).not.toMatch(/[\r\n]/);
    expect(html).toContain("font-family:'Calibri\\a ;background:url(https://example.com/z);x:'");
    expect(html).toContain("font-family:'O\\'Brien\\a Sans'");
  });

  it('Print Preview: header fonts and shape fonts and colors stay in their CSS', () => {
    const { wb, priv } = rig();
    const s = wb.sheet;
    wb.edit('Type', () => {
      s.setInput(0, 0, 'a');
      s.pageSetup = { header: { left: `&"${CSS_OUT},Bold"Title`, center: '', right: '' } } as never;
      s.objects.push({ id: 1, kind: 'text', at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 100, h: 40, text: 'note', font: BREAK_OUT, color: '#000"><b>x</b>', fill: '#fff"/><b>y</b><x x="' } as never);
    });
    const printed = priv.printedSheet({ selection: false, ignoreArea: false, file: 'Book' }) as { pages: string[] };
    const page = document.createElement('div');
    page.innerHTML = printed.pages[0];
    expect(page.querySelector('b, img')).toBeNull();
    expect(fetches(page)).toBe(false);
    expect(page.textContent).toContain('Title');
    expect(page.textContent).toContain('note');
  });
});

// ---------------------------------------------------------------- CSV and formulas

describe('CSV: text that another program would read as a formula', () => {
  it('puts an apostrophe before text starting with = @ tab or return, or + - and a formula, and leaves numbers alone', () => {
    // OWASP, "CSV Injection" (https://owasp.org/www-community/attacks/CSV_Injection): a field
    // starting with = + - @ tab or carriage return is prefixed with a single quote and quoted
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Type', () => {
      s.setInput(0, 0, "'=HYPERLINK(\"https://example.com\",\"x\")");
      s.setInput(1, 0, "'+1+1");
      s.setInput(2, 0, "'-2+3+cmd|' /C calc'!A0");
      s.setInput(3, 0, "'@SUM(1,1)");
      s.setInput(4, 0, "'\tTab");
      s.setInput(5, 0, '-5');
      s.setInput(6, 0, '=-2*3');
      s.setInput(7, 0, 'Ethanol');
      s.setInput(8, 0, "'\rReturn");
    });
    const lines = csvText(s).split('\r\n');
    expect(lines[0]).toBe(`"'=HYPERLINK(""https://example.com"",""x"")"`);
    expect(lines[1]).toBe(`"'+1+1"`);
    expect(lines[2]).toBe(`"'-2+3+cmd|' /C calc'!A0"`);
    expect(lines[3]).toBe(`"'@SUM(1,1)"`);
    expect(lines[4]).toBe(`"'\tTab"`);
    // numbers, and formulas' answers that are numbers, are written as they show
    expect(lines[5]).toBe('-5');
    expect(lines[6]).toBe('-6');
    expect(lines[7]).toBe('Ethanol');
    expect(lines[8]).toBe(`"'\rReturn"`);
  });

  it('leaves text that starts with + or - alone unless the rest reads as a formula', () => {
    // OWASP, "CSV Injection" (https://owasp.org/www-community/attacks/CSV_Injection): the fields
    // to guard are those a spreadsheet program would run as a formula. Text such as a lone dash,
    // "+/-" or a group like -OH is not one, and an apostrophe before it would only be in the way.
    const wb = new Workbook();
    const s = wb.sheet;
    const plain = ['-', '+/-', '++', '-OH', '-$5.00', '+/- 0.1', '--', '-CH2OH', '+ve', '- see note'];
    const guarded = ['+A1', '-B12*2', '+SUM(A1:A3)', '-1+2', '+$C$3', '-x|y', '+HYPERLINK("https://example.com")', '-a!A1', '+1=1'];
    wb.edit('Type', () => [...plain, ...guarded].forEach((t, r) => s.setInput(r, 0, `'${t}`)));
    const lines = csvText(s).split('\r\n');
    plain.forEach((t, r) => expect(lines[r].replace(/^"|"$/g, '')).toBe(t));
    guarded.forEach((t, i) => expect(lines[plain.length + i].replace(/^"|"$/g, '').replace(/""/g, '"')).toBe(`'${t}`));
  });

  it('a number whose format writes a formula is quoted too', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Type', () => {
      s.setInput(0, 0, '5');
      s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { numFmt: '"=1+"0' });
      s.setInput(1, 0, '-78');
      s.patchStyle({ r1: 1, c1: 0, r2: 1, c2: 0 }, { numFmt: '0 "°C"' });
    });
    const lines = csvText(s).split('\r\n');
    expect(lines[0]).toBe(`"'=1+5"`);
    expect(lines[1]).toBe('-78 °C');
  });
});
