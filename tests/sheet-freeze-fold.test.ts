// @vitest-environment jsdom
//
// Frozen panes from a row and column further in (Excel's Freeze Panes on a sheet scrolled down)
// and the folded state of each outline group (Hide Detail and Show Detail on groups inside
// groups), kept in .xlsx files.
//
// The file layout is ECMA-376 Part 1: §18.3.1.66 pane (with state="frozen", xSplit and ySplit are
// the numbers of columns and rows frozen, "the number of columns visible in the top pane", counted
// from the sheet view's topLeftCell; https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.spreadsheet.pane),
// §18.3.1.87 sheetView@topLeftCell, §18.3.1.73 row@collapsed and §18.3.1.13 col@collapsed (on the
// summary row or column of a collapsed group). The files read here are built in the test.

import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { Workbook } from '../src/sheet/workbook';
import { writeXlsx, readXlsx, XlsxPictures } from '../src/io/xlsx';
import { Package, REL } from '../src/io/ooxml';
import { group, outlineGroups, setCollapsed, showLevel, isFolded, setSummaryPlaces } from '../src/sheet/outline';

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
const part = (bytes: Uint8Array, name: string) => strFromU8(unzipSync(bytes)[name]);
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** A workbook of one sheet, written the way Excel writes one. */
function excelBook(body: string): Uint8Array {
  const pkg = new Package();
  pkg.relate('', REL.officeDocument, 'xl/workbook.xml');
  const id = pkg.relate('xl/workbook.xml', `${RNS}/worksheet`, 'worksheets/sheet1.xml');
  pkg.add('xl/worksheets/sheet1.xml', `<worksheet xmlns="${MAIN}" xmlns:r="${RNS}">${body}</worksheet>`);
  pkg.add('xl/workbook.xml', `<workbook xmlns="${MAIN}" xmlns:r="${RNS}"><sheets><sheet name="Sheet1" sheetId="1" r:id="${id}"/></sheets></workbook>`,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml');
  return pkg.build();
}
const sheetXml = async (wb: Workbook) => part(await writeXlsx(wb, pictures), 'xl/worksheets/sheet1.xml');
const hidden = (wb: Workbook) => [...wb.sheet.hiddenRows.keys()].sort((a, b) => a - b);

describe('frozen panes from a row and column further in', () => {
  it('keeps where the frozen part starts, in one undo step', () => {
    const wb = new Workbook();
    wb.edit('Freeze Panes', () => wb.sheet.setFrozen(204, 3, 200, 1));
    expect(wb.sheet.frozen).toEqual({ rows: 204, cols: 3, top: 200, left: 1 });
    // (from row 1 and column A, nothing more is kept)
    wb.edit('Freeze Panes', () => wb.sheet.setFrozen(3, 1, 0, 0));
    expect(wb.sheet.frozen).toEqual({ rows: 3, cols: 1 });
    // (the frozen part keeps at least a row: it can't start below where it ends)
    wb.edit('Freeze Panes', () => wb.sheet.setFrozen(3, 0, 9, 4));
    expect(wb.sheet.frozen).toEqual({ rows: 3, cols: 0, top: 2 });
    wb.undo();
    wb.undo();
    expect(wb.sheet.frozen).toEqual({ rows: 204, cols: 3, top: 200, left: 1 });
  });

  it('writes the counts from the view\'s topLeftCell, and reads them back', async () => {
    const wb = new Workbook();
    wb.edit('Freeze Panes', () => wb.sheet.setFrozen(204, 3, 200, 1));
    const bytes = await writeXlsx(wb, pictures);
    const xml = part(bytes, 'xl/worksheets/sheet1.xml');
    // rows 201 to 204 (4) and columns B and C (2) frozen; the part that scrolls starts at D205
    expect(xml).toMatch(/<sheetView [^>]*topLeftCell="B201"/);
    expect(xml).toContain('<pane xSplit="2" ySplit="4" topLeftCell="D205" activePane="bottomRight" state="frozen"/>');
    const back = (await readXlsx(bytes)).book;
    expect(back.sheet.frozen).toEqual({ rows: 204, cols: 3, top: 200, left: 1 });
  });

  it('reads a file frozen while scrolled down and across, and saves it back as it was', async () => {
    // the top left pane starts at C10; 2 rows and 1 column frozen; the part that scrolls is at D14
    const file = excelBook('<sheetViews><sheetView topLeftCell="C10" workbookViewId="0"><pane xSplit="1" ySplit="2" topLeftCell="D14" activePane="bottomRight" state="frozen"/>' +
      '<selection pane="bottomRight" activeCell="E15" sqref="E15"/></sheetView></sheetViews><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData>');
    const { book } = await readXlsx(file);
    // rows 10 and 11 and column C frozen: up to row 12 and column D
    expect(book.sheet.frozen).toEqual({ rows: 11, cols: 3, top: 9, left: 2 });
    const xml = await sheetXml(book);
    expect(xml).toMatch(/<sheetView [^>]*topLeftCell="C10"/);
    expect(xml).toContain('<pane xSplit="1" ySplit="2" topLeftCell="D14" activePane="bottomRight" state="frozen"/><selection pane="bottomRight" activeCell="E15" sqref="E15"/>');
  });

  it('keeps the place across of a sheet with only rows frozen', async () => {
    const file = excelBook('<sheetViews><sheetView topLeftCell="C1" workbookViewId="0"><pane ySplit="1" topLeftCell="C2" activePane="bottomLeft" state="frozen"/>' +
      '</sheetView></sheetViews><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData>');
    const { book } = await readXlsx(file);
    expect(book.sheet.frozen).toEqual({ rows: 1, cols: 0 });
    const xml = await sheetXml(book);
    expect(xml).toMatch(/<sheetView [^>]*topLeftCell="C1"/);
    expect(xml).toContain('<pane ySplit="1" topLeftCell="C2" activePane="bottomLeft" state="frozen"/>');
  });
});

describe('Show Detail brings inner groups back as they were', () => {
  // rows 2 to 7 (1 to 6 here) in a group, rows 3 and 4 (2 and 3) in one inside it; summaries
  // below: the inner group's is row 5 (4), the outer group's row 8 (7)
  const grouped = () => {
    const wb = new Workbook();
    wb.edit('Group', () => { group(wb.sheet, 'row', 1, 6); group(wb.sheet, 'row', 2, 3); });
    return wb;
  };
  const outer = (wb: Workbook) => outlineGroups(wb.sheet, 'row').find((g) => g.level === 1)!;
  const inner = (wb: Workbook) => outlineGroups(wb.sheet, 'row').find((g) => g.level === 2)!;

  it('an inner group open when the outer one was folded comes back open', () => {
    const wb = grouped();
    wb.edit('Hide Detail', () => setCollapsed(wb.sheet, 'row', outer(wb), true));
    expect(hidden(wb)).toEqual([1, 2, 3, 4, 5, 6]);
    wb.edit('Show Detail', () => setCollapsed(wb.sheet, 'row', outer(wb), false));
    expect(hidden(wb)).toEqual([]);
    expect(isFolded(wb.sheet, 'row', outer(wb))).toBe(false);
    // each one step
    wb.undo();
    expect(hidden(wb)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(isFolded(wb.sheet, 'row', outer(wb))).toBe(true);
    wb.undo();
    expect(hidden(wb)).toEqual([]);
    expect(isFolded(wb.sheet, 'row', outer(wb))).toBe(false);
  });

  it('an inner group folded before stays folded', () => {
    const wb = grouped();
    wb.edit('Hide Detail', () => setCollapsed(wb.sheet, 'row', inner(wb), true));
    wb.edit('Hide Detail', () => setCollapsed(wb.sheet, 'row', outer(wb), true));
    wb.edit('Show Detail', () => setCollapsed(wb.sheet, 'row', outer(wb), false));
    expect(hidden(wb)).toEqual([2, 3]);
    wb.edit('Show Detail', () => setCollapsed(wb.sheet, 'row', inner(wb), false));
    expect(hidden(wb)).toEqual([]);
  });

  it('the 1 2 3 buttons fold the groups at that level and deeper', () => {
    const wb = grouped();
    wb.edit('Level', () => showLevel(wb.sheet, 'row', 1));
    expect(isFolded(wb.sheet, 'row', outer(wb)) && isFolded(wb.sheet, 'row', inner(wb))).toBe(true);
    wb.edit('Show Detail', () => setCollapsed(wb.sheet, 'row', outer(wb), false));
    expect(hidden(wb)).toEqual([2, 3]);
    wb.edit('Level', () => showLevel(wb.sheet, 'row', 3));
    expect(hidden(wb)).toEqual([]);
    expect(wb.sheet.rowFolded.size).toBe(0);
  });

  it('the marks move with the rows', () => {
    const wb = grouped();
    wb.edit('Hide Detail', () => setCollapsed(wb.sheet, 'row', inner(wb), true));
    wb.edit('Insert', () => wb.sheet.insertRows(0, 2));
    expect([...wb.sheet.rowFolded.keys()]).toEqual([6]);
    expect(inner(wb).button).toBe(6);
    expect(isFolded(wb.sheet, 'row', inner(wb))).toBe(true);
  });

  it('two groups ending on the same row each keep their own state', () => {
    // rows 2 to 11 (1 to 10) and rows 4 to 11 (3 to 10) inside them: both summaries are row 12 (11)
    const wb = new Workbook();
    wb.edit('Group', () => { group(wb.sheet, 'row', 1, 10); group(wb.sheet, 'row', 3, 10); });
    expect(outer(wb).button).toBe(inner(wb).button);
    wb.edit('Hide Detail', () => setCollapsed(wb.sheet, 'row', inner(wb), true));
    wb.edit('Hide Detail', () => setCollapsed(wb.sheet, 'row', outer(wb), true));
    wb.edit('Show Detail', () => setCollapsed(wb.sheet, 'row', outer(wb), false));
    expect(hidden(wb)).toEqual([3, 4, 5, 6, 7, 8, 9, 10]);
    // and the other way: the inner one open
    const open = new Workbook();
    open.edit('Group', () => { group(open.sheet, 'row', 1, 10); group(open.sheet, 'row', 3, 10); });
    open.edit('Hide Detail', () => setCollapsed(open.sheet, 'row', outer(open), true));
    open.edit('Show Detail', () => setCollapsed(open.sheet, 'row', outer(open), false));
    expect(hidden(open)).toEqual([]);
  });

  it('an inner group whose rows were shown again some other way is open', () => {
    const wb = grouped();
    wb.edit('Hide Detail', () => setCollapsed(wb.sheet, 'row', inner(wb), true));
    // Unhide Rows (or a custom view) shows them
    wb.edit('Unhide', () => { wb.sheet.setRowHidden(2, false); wb.sheet.setRowHidden(3, false); });
    wb.edit('Hide Detail', () => setCollapsed(wb.sheet, 'row', outer(wb), true));
    wb.edit('Show Detail', () => setCollapsed(wb.sheet, 'row', outer(wb), false));
    expect(hidden(wb)).toEqual([]);
  });

  it('Outline Settings moves the marks to the groups\' new summary rows', () => {
    const wb = grouped();
    wb.edit('Hide Detail', () => setCollapsed(wb.sheet, 'row', inner(wb), true));
    wb.edit('Outline Settings', () => setSummaryPlaces(wb.sheet, { summaryAbove: true }));
    expect(inner(wb).button).toBe(1);
    expect(isFolded(wb.sheet, 'row', inner(wb))).toBe(true);
    expect([...wb.sheet.rowFolded.keys()]).toEqual([1]);
  });

  it('writes collapsed only on the groups folded, and reads it back', async () => {
    const wb = grouped();
    wb.edit('Hide Detail', () => setCollapsed(wb.sheet, 'row', outer(wb), true));
    const bytes = await writeXlsx(wb, pictures);
    const xml = part(bytes, 'xl/worksheets/sheet1.xml');
    expect(xml).toMatch(/<row r="8" collapsed="1"/);
    expect(xml).toMatch(/<row r="5" hidden="1" outlineLevel="1"[^>]*>/);
    expect(xml).not.toMatch(/<row r="5"[^>]*collapsed/);
    const back = (await readXlsx(bytes)).book;
    back.edit('Show Detail', () => setCollapsed(back.sheet, 'row', outer(back), false));
    expect(hidden(back)).toEqual([]);

    wb.undo();
    wb.edit('Hide Detail', () => setCollapsed(wb.sheet, 'row', inner(wb), true));
    wb.edit('Hide Detail', () => setCollapsed(wb.sheet, 'row', outer(wb), true));
    const both = await writeXlsx(wb, pictures);
    expect(part(both, 'xl/worksheets/sheet1.xml')).toMatch(/<row r="5" hidden="1" outlineLevel="1" collapsed="1"/);
    const again = (await readXlsx(both)).book;
    again.edit('Show Detail', () => setCollapsed(again.sheet, 'row', outer(again), false));
    expect(hidden(again)).toEqual([2, 3]);
  });

  it('reads which groups are folded from a file made the way Excel writes it', async () => {
    const rows = (innerCollapsed: boolean) => '<sheetData>' +
      '<row r="2" hidden="1" outlineLevel="1"/><row r="3" hidden="1" outlineLevel="2"/><row r="4" hidden="1" outlineLevel="2"/>' +
      `<row r="5" hidden="1" outlineLevel="1"${innerCollapsed ? ' collapsed="1"' : ''}/><row r="6" hidden="1" outlineLevel="1"/><row r="7" hidden="1" outlineLevel="1"/>` +
      '<row r="8" collapsed="1"><c r="A8"><v>1</v></c></row></sheetData>';
    const open = (await readXlsx(excelBook(rows(false)))).book;
    open.edit('Show Detail', () => setCollapsed(open.sheet, 'row', outer(open), false));
    expect(hidden(open)).toEqual([]);
    const folded = (await readXlsx(excelBook(rows(true)))).book;
    folded.edit('Show Detail', () => setCollapsed(folded.sheet, 'row', outer(folded), false));
    expect(hidden(folded)).toEqual([2, 3]);
  });

  it('a file that marks no group collapsed: the groups hidden under a summary that shows are folded', async () => {
    const file = excelBook('<sheetData><row r="2" hidden="1" outlineLevel="1"/><row r="3" hidden="1" outlineLevel="1"/><row r="4"><c r="A4"><v>1</v></c></row></sheetData>');
    const { book } = await readXlsx(file);
    expect(isFolded(book.sheet, 'row', outlineGroups(book.sheet, 'row')[0])).toBe(true);
    expect(await sheetXml(book)).toMatch(/<row r="4" collapsed="1"/);
  });

  it('columns the same way', async () => {
    const wb = new Workbook();
    wb.edit('Group', () => { group(wb.sheet, 'col', 1, 6); group(wb.sheet, 'col', 2, 3); });
    const g = (lv: number) => outlineGroups(wb.sheet, 'col').find((x) => x.level === lv)!;
    wb.edit('Hide Detail', () => setCollapsed(wb.sheet, 'col', g(1), true));
    const bytes = await writeXlsx(wb, pictures);
    const xml = part(bytes, 'xl/worksheets/sheet1.xml');
    expect(xml).toMatch(/<col min="8" max="8"[^>]*collapsed="1"\/>/);
    expect(xml).not.toMatch(/<col min="5" max="5"[^>]*collapsed/);
    const back = (await readXlsx(bytes)).book;
    const bg = outlineGroups(back.sheet, 'col').find((x) => x.level === 1)!;
    back.edit('Show Detail', () => setCollapsed(back.sheet, 'col', bg, false));
    expect(back.sheet.hiddenCols.size).toBe(0);
  });
});
