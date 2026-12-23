// @vitest-environment jsdom
//
// More low-severity bugs of Excel files in the Spreadsheet (batch 1856, second part). Every file is built here: written by
// Chemweave and changed as Excel or LibreOffice changes it, laid out as ECMA-376 Part 1 describes. The numbers are made up.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { newCondFormat, type CondFormat } from '../src/sheet/conditional';
import { newDashboard, type Dashboard } from '../src/sheet/dashboard';
import { newTable, tableColumnNames } from '../src/sheet/table-styles';
import { moveSheetKept } from '../src/sheet/excel-kept';
import { MAX_ROWS } from '../src/sheet/refs';
import { SheetFormatting } from '../src/ui/sheet-format-ui';
import { SheetPage } from '../src/ui/sheet-page-ui';
import type { Field } from '../src/ui/ask';

/** The windows asked for, and what is answered: the fields as they open, with these changed. */
const asked = vi.hoisted(() => ({ fields: [] as { name: string; value: string }[], change: {} as Record<string, string> }));
vi.mock('../src/ui/ask', async (real) => ({
  ...(await real<object>()),
  ask: async (_title: string, fields: Field[]) => { asked.fields = fields; return { ...Object.fromEntries(fields.map((f) => [f.name, f.value])), ...asked.change }; },
}));
beforeEach(() => { asked.fields = []; asked.change = {}; });

const R = (r1: number, c1: number, r2 = r1, c2 = c1) => ({ r1, c1, r2, c2 });
type Files = Record<string, Uint8Array>;
const S1 = 'xl/worksheets/sheet1.xml', WB = 'xl/workbook.xml', STYLES = 'xl/styles.xml';
const text = (f: Files, name: string) => strFromU8(f[name]);
const saved = async (wb: Workbook): Promise<Files> => unzipSync(await writeXlsx(wb, {} as XlsxPictures));
const edit = (f: Files, name: string, fn: (t: string) => string) => { const was = text(f, name), now = fn(was); expect(now, name).not.toBe(was); f[name] = strToU8(now); };
const reopen = (f: Files) => readXlsx(zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, Uint8Array.from(v)]))));
/** As a program that has never heard of Chemweave writes it. */
const foreign = (f: Files) => edit(f, 'customXml/item1.xml', () => '<other/>');

/** An average rule on A1:A5 (1, 2, 3, 4, 10) with these attributes and this look, as another program wrote it. */
async function ruleFile(dxf: string, attrs = ''): Promise<Files> {
  const wb = new Workbook(['Data']);
  wb.build(() => { [1, 2, 3, 4, 10].forEach((v, r) => wb.sheet.setInput(r, 0, String(v))); wb.sheet.setCondFormats([newCondFormat([R(0, 0, 4, 0)], { kind: 'average', look: { bold: true } })]); });
  const f = await saved(wb);
  edit(f, S1, (t) => t.replace(/<cfRule [^>]*?(\/>|>.*?<\/cfRule>)/, `<cfRule type="aboveAverage" dxfId="0" priority="1"${attrs}/>`));
  edit(f, STYLES, (t) => t.replace(/<dxfs.*<\/dxfs>/, `<dxfs count="1"><dxf>${dxf}</dxf></dxfs>`));
  foreign(f);
  return f;
}
/** The windows' host for a workbook. */
const hostOf = (book: Workbook) => ({
  view: { wb: book, sheet: book.sheet, sel: { active: { r: 0, c: 0 }, range: R(0, 0) }, areas: () => [R(0, 0)], refresh() {}, draw() {}, focus() {} },
  edit: (l: string, fn: (s: Sheet) => void) => { book.edit(l, () => fn(book.sheet)); return true; },
  editSheet: (s: Sheet, l: string, fn: (s: Sheet) => void) => { book.edit(l, () => fn(s)); return true; }, flash() {},
});
const STRIPES = '<fill><patternFill patternType="lightUp"><fgColor rgb="FFFF0000"/><bgColor rgb="FFFFFF00"/></patternFill></fill>';
const FADE = '<fill><gradientFill degree="90"><stop position="0"><color rgb="FFFFFFFF"/></stop><stop position="1"><color theme="4"/></stop></gradientFill></fill>';

describe('Excel rules in the Spreadsheet', () => {
  it('a pattern or a gradient of a rule is kept in the file, until its fill is changed here', async () => {
    for (const [fill, shown] of [[STRIPES, '#ffff00'], [FADE, undefined]] as const) {
      const { book, warnings } = await reopen(await ruleFile(fill));
      const cf = book.sheet.condFormats[0] as CondFormat & { rule: { look: { fill?: string } } };
      expect(cf.rule.look.fill).toBe(shown);
      expect(warnings.join(' ')).toContain('some formatting of conditional formatting rules');
      expect(text(await saved(book), STYLES)).toContain(fill);
      book.edit('Fill', () => book.sheet.setCondFormats([{ ...cf, rule: { ...cf.rule, look: { ...cf.rule.look, fill: '#00ff00' } } } as CondFormat]));
      const after = text(await saved(book), STYLES);
      expect(after).not.toContain(fill);
      expect(after).toContain('<bgColor rgb="FF00FF00"/>');
      book.undo();
      expect(text(await saved(book), STYLES)).toContain(fill);
    }
    // (a plain fill has nothing more to keep)
    const plain = await reopen(await ruleFile('<fill><patternFill patternType="solid"><fgColor rgb="FFFF0000"/><bgColor rgb="FFFFFF00"/></patternFill></fill>'));
    expect(plain.warnings.join(' ')).not.toContain('some formatting of conditional');
  });
  it('an average rule with both a deviation and "equal to" keeps both', async () => {
    const { book } = await reopen(await ruleFile('<font><i/></font>', ' stdDev="1" equalAverage="1"'));
    const both = async () => expect(text(await saved(book), S1)).toMatch(/type="aboveAverage"[^>]* equalAverage="1" stdDev="1"/);
    await both();
    const cf = book.sheet.condFormats[0];
    await new SheetFormatting(hostOf(book) as never).ruleDialog(cf.rule, cf);
    await both();
  });
  it('the formatting a rule keeps from the file can be taken off in its window', async () => {
    const { book } = await reopen(await ruleFile(`<font><b/><strike/></font>${STRIPES}`));
    const host = hostOf(book);
    const change = async () => { const cf = book.sheet.condFormats[0]; await new SheetFormatting(host as never).ruleDialog(cf.rule, cf); };
    await change();
    expect(asked.fields.find((x) => x.name === 'more')?.value).toBe('true');
    expect(text(await saved(book), STYLES)).toContain(STRIPES);
    expect(text(await saved(book), STYLES)).toContain('<strike/>');
    asked.change = { more: 'false' };
    await change();
    const after = text(await saved(book), STYLES);
    expect(/<dxfs.*<\/dxfs>/.exec(after)![0]).not.toMatch(/strike|lightUp/);
    expect(after).toContain('<bgColor rgb="FFFFFF00"/>');
    // (a rule made here has nothing of a file's, and isn't asked)
    asked.change = {};
    await change();
    expect(asked.fields.some((x) => x.name === 'more')).toBe(false);
  });
});

describe('Excel sheets in the Spreadsheet', () => {
  it("a paper's own width and height stay in the file until another paper is set", async () => {
    for (const [attrs, file] of [['paperSize="0" paperHeight="210mm" paperWidth="99.5mm"', true], ['paperSize="9" paperHeight="297mm" paperWidth="210mm"', false]] as const) {
      const wb = new Workbook(['Data']);
      wb.build(() => { wb.sheet.setInput(0, 0, '1'); wb.sheet.setPageSetup({ orientation: 'landscape' }); });
      const f = await saved(wb);
      edit(f, S1, (t) => t.replace(/<pageSetup [^>]*\/>/, `<pageSetup ${attrs} orientation="landscape"/>`));
      foreign(f);
      const { book, warnings } = await reopen(f);
      expect(text(await saved(book), S1)).toContain(`<pageSetup ${attrs} orientation="landscape"/>`);
      expect(/paper sizes not in the list/.test(warnings.join(' '))).toBe(file);
      const page = new SheetPage({ view: { wb: book, sheet: book.sheet, sel: { range: R(0, 0) } }, edit: (l: string, fn: (s: Sheet) => void) => { book.edit(l, () => fn(book.sheet)); return true; }, flash() {} } as never);
      page.set('Scale', { scale: 50 });
      book.edit('Insert', () => { book.sheet.insertRows(0, 1); book.sheet.insertCols(0, 1); });
      expect(text(await saved(book), S1)).toContain('paperWidth=');
      // (the window left as it opens keeps it; the same paper picked by name is that paper, without the file's size)
      asked.change = {};
      await page.pageSetupWindow();
      expect(text(await saved(book), S1)).toContain('paperWidth=');
      page.set('Paper Size', { paper: 'a4', paperOwn: undefined });
      expect(text(await saved(book), S1)).toMatch(/<pageSetup paperSize="9" scale="50" orientation="landscape"\/>/);
      book.undo();
      asked.change = { paper: 'letter' };
      await page.pageSetupWindow();
      expect(text(await saved(book), S1)).toMatch(/<pageSetup paperSize="1" scale="50" orientation="landscape"\/>/);
      book.undo();
      expect(text(await saved(book), S1)).toContain('paperWidth=');
    }
    // (not a size: left out)
    const wb = new Workbook(['Data']);
    wb.build(() => { wb.sheet.setInput(0, 0, '1'); wb.sheet.setPageSetup({ orientation: 'landscape' }); });
    const f = await saved(wb);
    edit(f, S1, (t) => t.replace('<pageSetup ', '<pageSetup paperHeight="0x9" paperWidth="wide" '));
    foreign(f);
    expect(text(await saved((await reopen(f)).book), S1)).not.toContain('paperWidth');
  });
  it('kept addresses of whole columns and rows move with their cells and stay whole', () => {
    const kept = (sqref: string) => ({ ignoredErrors: `<ignoredErrors><ignoredError sqref="${sqref}" numberStoredAsText="1"/></ignoredErrors>` });
    const addresses = (k: { ignoredErrors?: string }) => /sqref="([^"]*)"/.exec(k.ignoredErrors ?? '')?.[1];
    const wb = new Workbook(['Data']);
    wb.build(() => wb.sheet.assign('excel', kept(`C:D A1:A${MAX_ROWS} 5:6 F2:F3 $H:$H`)));
    const now = () => addresses(wb.sheet.excel as never);
    wb.edit('Insert', () => wb.sheet.insertCols(1, 2));
    expect(now()).toBe(`E:F A1:A${MAX_ROWS} 5:6 H2:H3 J:J`);
    wb.edit('Insert', () => wb.sheet.insertRows(0, 1));
    expect(now()).toBe(`E:F A1:A${MAX_ROWS} 6:7 H3:H4 J:J`);
    wb.edit('Delete', () => wb.sheet.deleteCols(4, 2));
    expect(now()).toBe(`A1:A${MAX_ROWS} 6:7 F3:F4 H:H`);
    wb.undo(); wb.undo(); wb.undo();
    expect(now()).toBe(`C:D A1:A${MAX_ROWS} 5:6 F2:F3 $H:$H`);
    // (what is no address stays as it is)
    const odd = kept('A:1 ZZZZ:A 0:3 #REF! A:B:C');
    expect(moveSheetKept(odd, () => null)).toBe(odd);
  });
  it("a new sheet given a deleted dashboard's id in Excel stays the new sheet", async () => {
    const wb = new Workbook(['Data']);
    wb.build(() => {
      [['Solvent', 'Yield'], ['THF', '72'], ['DMF', '45']].forEach((row, r) => row.forEach((t, c) => wb.sheet.setInput(r, c, t)));
      wb.sheet.setTables([{ ...newTable(R(0, 0, 2, 1), []), name: 'Runs' }]);
      const tiles = [{ id: 105, kind: 'table', x: 0, y: 0, w: 6, h: 5, source: { table: 'Runs' }, columns: ['Solvent', 'Yield'] }];
      wb.addSheet('Dashboard').setDashboard({ ...newDashboard(), tiles } as Dashboard);
    });
    const renamed = await saved(wb);
    edit(renamed, WB, (t) => t.replaceAll('Dashboard', 'Overview'));
    const moved = (await reopen(renamed)).book.sheets[1];
    expect([moved.name, moved.dashboard?.tiles.length]).toEqual(['Overview', 1]);
    // (with every cell of it changed in Excel too, which go to a sheet beside it)
    edit(renamed, 'xl/worksheets/sheet2.xml', (t) => t.replace(/<sheetData>.*<\/sheetData>/, '<sheetData><row r="1"><c r="A1"><v>7</v></c></row></sheetData>'));
    expect((await reopen(renamed)).book.sheets.map((x) => [x.name, !!x.dashboard])).toEqual([['Data', false], ['Overview', true], ['Overview (Excel)', false]]);
    // Excel gives a new sheet the highest id there is and one more, which the deleted sheet had
    const f = await saved(wb);
    edit(f, WB, (t) => t.replaceAll('Dashboard', 'Notes').replace(/<definedName name="_ChemIllustrator_Grid" localSheetId="1".*?<\/definedName>/, ''));
    f['xl/worksheets/sheet2.xml'] = strToU8('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1"><v>7</v></c><c r="B1" t="inlineStr"><is><t>Solvent</t></is></c></row></sheetData></worksheet>');
    delete f['xl/worksheets/_rels/sheet2.xml.rels'];
    f['docProps/app.xml'] = strToU8('<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Excel</Application></Properties>');
    const s = (await reopen(f)).book.sheets[1];
    expect([s.name, s.dashboard ?? null, s.value(0, 0)]).toEqual(['Notes', null, 7]);
  });
  it("a new sheet with a deleted dashboard's name and id in Excel stays the new sheet", async () => {
    const wb = new Workbook(['Data']);
    wb.build(() => {
      wb.sheet.setInput(0, 0, '1');
      const tiles = [{ id: 105, kind: 'text', x: 0, y: 0, w: 6, h: 5, text: 'Yields' }];
      for (const name of ['Dashboard', 'Overview']) wb.addSheet(name).setDashboard({ ...newDashboard(), tiles } as unknown as Dashboard);
    });
    const f = await saved(wb), shown = async () => (await reopen(f)).book.sheets.map((x) => [x.name, !!x.dashboard]);
    expect(await shown()).toEqual([['Data', false], ['Dashboard', true], ['Overview', true]]);
    // (the hidden name goes with the deleted sheet)
    edit(f, WB, (t) => t.replace(/<definedName name="_ChemIllustrator_Grid" localSheetId="1".*?<\/definedName>/, ''));
    f['xl/worksheets/sheet2.xml'] = strToU8('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1"><v>7</v></c></row></sheetData></worksheet>');
    delete f['xl/worksheets/_rels/sheet2.xml.rels'];
    expect(await shown()).toEqual([['Data', false], ['Dashboard', false], ['Overview', true]]);
    expect((await reopen(f)).book.sheets[1].value(0, 0)).toBe(7);
    // (with no such name left in the file, as a program that drops them leaves it, the sheet's name decides: one that says no sheet is no sheet's)
    edit(f, WB, (t) => t.replace(/(<definedName name="_ChemIllustrator_Grid") localSheetId="2"/, '$1'));
    expect((await shown()).slice(0, 2)).toEqual([['Data', false], ['Dashboard', true]]);
  });
  it('thousands of the same heading are named at once', () => {
    const t0 = performance.now(), names = tableColumnNames(Array(16384).fill('Yield'));
    expect(performance.now() - t0).toBeLessThan(6000);
    expect([names[0], names[1], names[16383]]).toEqual(['Yield', 'Yield2', 'Yield16384']);
    expect(tableColumnNames(['a', 'A', 'a2', 'a', '', 'Column5', 'a'])).toEqual(['a', 'A2', 'a22', 'a3', 'Column5', 'Column52', 'a4']);
  });
});
