// @vitest-environment jsdom
//
// #989 (#603 item 7): a drop-down list item with a comma in it. Excel's typed list (formula1
// "a,b") splits at every comma, so Excel keeps such a list on a hidden sheet, the rule's source a
// reference to its cells (Microsoft Support, "Create a drop-down list": "you can also type the
// values directly ... separated by commas"; a source longer than 255 characters, or with commas in
// its items, is a range). Here such an item is typed in double quotes, and goes to Excel that way.

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8 } from 'fflate';
import { Workbook } from '../src/sheet/workbook';
import { newValidation, listItems, typedListItems, typedListText, describeValidation, fromExcelTypedList } from '../src/sheet/validation';
import { readLimit } from '../src/io/xlsx-notes';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
type Files = Record<string, Uint8Array>;
const saved = async (wb: Workbook): Promise<Files> => unzipSync(await writeXlsx(wb, pictures));
const sheetNames = (f: Files) => [...strFromU8(f['xl/workbook.xml']).matchAll(/<sheet [^>]*name="([^"]+)"[^>]*>/g)].map((m) => m[0]);

describe('drop-down list items with commas (#989)', () => {
  it('reads an item in double quotes as one item, commas and all', () => {
    expect(typedListItems('THF, Toluene')).toEqual(['THF', 'Toluene']);
    expect(typedListItems('"Run 1, repeat", Run 2')).toEqual(['Run 1, repeat', 'Run 2']);
    expect(typedListItems('"say ""hi""", x')).toEqual(['say "hi"', 'x']);
    // a quote inside an item, or one never closed, is an ordinary character
    expect(typedListItems('5" tube, 6" tube')).toEqual(['5" tube', '6" tube']);
    expect(typedListItems('"open, shut')).toEqual(['"open', 'shut']);
    expect(typedListItems('Pd(OAc)2,"Pd" black')).toEqual(['Pd(OAc)2', '"Pd" black']);
    const wb = new Workbook(['Sheet1']);
    const v = newValidation([{ r1: 0, c1: 0, r2: 9, c2: 0 }], { kind: 'list', value1: '"Run 1, repeat", Run 2' });
    expect(listItems(v, wb.sheet, wb.validationHost(wb.sheet))).toEqual(['Run 1, repeat', 'Run 2']);
    expect(describeValidation(v)).toBe('one of: Run 1, repeat; Run 2');
  });

  it('goes to Excel on a hidden sheet, comes back as typed, and stays one hidden sheet saved again', async () => {
    const wb = new Workbook(['Sheet1']);
    const typed = '"Run 1, repeat", Run 2, Run 3';
    wb.edit('v', () => wb.sheet.setValidations([newValidation([{ r1: 0, c1: 0, r2: 9, c2: 0 }], { kind: 'list', value1: typed })]));
    const f = await saved(wb);
    const sheets = sheetNames(f);
    expect(sheets).toHaveLength(2);
    expect(sheets[1]).toContain('name="Lists"');
    expect(sheets[1]).toContain('state="hidden"');
    expect(strFromU8(f['xl/worksheets/sheet1.xml'])).toContain('<formula1>Lists!$A$1:$A$3</formula1>');
    expect(strFromU8(f['xl/sharedStrings.xml'])).toContain('<t>Run 1, repeat</t>');
    const back = (await readXlsx(zipSync(f))).book;
    // the hidden sheet is not one of the workbook's tabs
    expect(back.sheets.map((s) => s.name)).toEqual(['Sheet1']);
    expect(back.sheet.validations[0].value1).toBe(typed);
    // saved and opened again: still one hidden sheet, the same list
    const f2 = await saved(back);
    expect(sheetNames(f2)).toHaveLength(2);
    const again = (await readXlsx(zipSync(f2))).book;
    expect(again.sheets).toHaveLength(1);
    expect(listItems(again.sheet.validations[0], again.sheet, again.validationHost(again.sheet))).toEqual(['Run 1, repeat', 'Run 2', 'Run 3']);
  });

  it('keeps an item with a comma that was typed on the hidden sheet in Excel', async () => {
    const wb = new Workbook(['Sheet1']);
    wb.edit('v', () => wb.sheet.setValidations([newValidation([{ r1: 0, c1: 0, r2: 9, c2: 0 }], { kind: 'list', value1: '"A, 1", B' })]));
    const f = await saved(wb);
    // Excel: the second item changed to "B, 2" on the Lists sheet
    const sst = strFromU8(f['xl/sharedStrings.xml']);
    f['xl/sharedStrings.xml'] = new TextEncoder().encode(sst.replace('<t>B</t>', '<t>B, 2</t>'));
    const back = (await readXlsx(zipSync(f))).book;
    expect(listItems(back.sheet.validations[0], back.sheet, back.validationHost(back.sheet))).toEqual(['A, 1', 'B, 2']);
  });

  it('a list typed in Excel keeps an item that starts with a quote as it is', () => {
    // Excel's formula1 "x",y in XML is """x"",y" (quotes doubled): the items "x" (with its quotes) and y
    const t = readLimit('list', '"""x"",y"')!;
    expect(typedListItems(t)).toEqual(['"x"', 'y']);
    // and a plain one is unchanged, spaces and all, quotes inside an item too
    expect(readLimit('list', '"THF, Toluene"')).toBe('THF, Toluene');
    expect(readLimit('list', '"Pd(OAc)2,""Pd"" black"')).toBe('Pd(OAc)2,"Pd" black');
  });
  it('a list typed in Excel with quotes round a comma keeps its items as Excel has them', () => {
    // in Excel every comma separates: "Run 1, repeat" is the two items "Run 1 and repeat"
    const t = readLimit('list', '"""Run 1, repeat"",Run 2"')!;
    expect(typedListItems(t)).toEqual(['"Run 1', 'repeat"', 'Run 2']);
  });

  it('typed items that start or end with a quote read back as themselves', () => {
    for (const items of [['"a', 'b"'], ['"x"', 'y'], ['Run 1, repeat', '5" tube'], ['"Pd" black', 'THF']]) {
      expect(typedListItems(typedListText(items))).toEqual(items);
    }
  });

  it('a first item that starts with = is put in quotes, so the list stays a list, not a reference', () => {
    const wb = new Workbook(['Sheet1']);
    const text = typedListText(['=A1', 'Run 3']);
    wb.edit('v', () => wb.sheet.setValidations([newValidation([{ r1: 0, c1: 0, r2: 9, c2: 0 }], { kind: 'list', value1: text })]));
    expect(listItems(wb.sheet.validations[0], wb.sheet, wb.validationHost(wb.sheet))).toEqual(['=A1', 'Run 3']);
  });
});

describe('a drop-down list item typed in quotes that starts with =', () => {
  // Microsoft Support, "Create a drop-down list": a source starting with = is a reference or a
  // formula; an item typed in quotes here is text, so it goes to Excel on the hidden sheet.
  it('goes to Excel as the text, not a reference to cell A1', async () => {
    const wb = new Workbook(['Sheet1']);
    const typed = '"=A1", Run 2';
    wb.edit('v', () => wb.sheet.setValidations([newValidation([{ r1: 0, c1: 0, r2: 9, c2: 0 }], { kind: 'list', value1: typed })]));
    const f = await saved(wb);
    const xml = strFromU8(f['xl/worksheets/sheet1.xml']);
    expect(xml).not.toContain('<formula1>A1');
    expect(xml).toContain('<formula1>Lists!$A$1:$A$2</formula1>');
    const back = (await readXlsx(zipSync(f))).book;
    expect(listItems(back.sheet.validations[0], back.sheet, back.validationHost(back.sheet))).toEqual(['=A1', 'Run 2']);
  });

  it('goes to Excel as the text also with spaces before the =', async () => {
    const wb = new Workbook(['Sheet1']);
    wb.edit('v', () => wb.sheet.setValidations([newValidation([{ r1: 0, c1: 0, r2: 9, c2: 0 }], { kind: 'list', value1: '" =A1", Run 2' })]));
    const xml = strFromU8((await saved(wb))['xl/worksheets/sheet1.xml']);
    expect(xml).not.toContain('<formula1>A1');
    expect(xml).toContain('<formula1>Lists!$A$1:$A$2</formula1>');
  });
});

describe('a list typed in Excel whose first item starts with =', () => {
  it('is quoted here, so it reads back as the same items, not as a formula', () => {
    const here = fromExcelTypedList('=A1,Run 3');
    expect(here.startsWith('=')).toBe(false);
    expect(typedListItems(here)).toEqual(['=A1', 'Run 3']);
  });
});
