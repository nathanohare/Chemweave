// @vitest-environment jsdom
//
// Notes, comments and data validation in Sheet mode: they move with their cells, are checked as
// Excel checks them, and go to Excel's own parts in .xlsx files and come back.

import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { Workbook } from '../src/sheet/workbook';
import { writeXlsx, readXlsx, XlsxPictures } from '../src/io/xlsx';
import { newValidation, passes, listItems, invalidCells, readDate, readTime, describeValidation, Validation } from '../src/sheet/validation';
import { readNotes, shownNotes, readValidations } from '../src/io/xlsx-notes';
import type { CellNote } from '../src/sheet/notes';

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
const r = (r1: number, c1: number, r2 = r1, c2 = c1) => ({ r1, c1, r2, c2 });
const parse = (s: string) => new DOMParser().parseFromString(s, 'application/xml');

const note = (text: string, author = 'Robin'): CellNote => ({ kind: 'note', author, date: '', text });
const thread = (text: string): CellNote => ({
  kind: 'comment', author: 'Robin', date: '2026-10-22T09:30:00.000Z', text,
  replies: [{ author: 'Sam', date: '2026-10-22T10:00:00.000Z', text: 'Run it again at 0 °C' }],
});

function check(wb: Workbook, v: Validation, row: number, col: number): boolean {
  const s = wb.sheet;
  return passes(v, s.value(row, col), s.shownText(row, col), s, wb.validationHost(s), row, col);
}

describe('notes on cells', () => {
  it('move with inserted and deleted rows, sorting, and cut and paste', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('fill', () => {
      ['3', '1', '2'].forEach((t, i) => s.setInput(i, 0, t));
      s.setNote(0, 0, note('three'));
      s.setNote(2, 1, thread('two'));
    });
    wb.edit('insert', () => s.insertRows(0, 2));
    expect(s.noteAt(2, 0)?.text).toBe('three');
    expect(s.noteAt(4, 1)?.text).toBe('two');
    wb.edit('sort', () => s.sort(r(2, 0, 4, 1), [{ col: 0 }]));
    // 1, 2, 3: the note on 3 goes to the bottom, the comment on 2's row to the middle
    expect(s.noteAt(4, 0)?.text).toBe('three');
    expect(s.noteAt(3, 1)?.text).toBe('two');
    wb.edit('delete', () => s.deleteRows(3, 1));
    expect(s.noteAt(3, 1)).toBeUndefined();
    expect(s.noteAt(3, 0)?.text).toBe('three');
    wb.edit('move', () => s.move(r(3, 0), { row: 10, col: 5 }));
    expect(s.noteAt(3, 0)).toBeUndefined();
    expect(s.noteAt(10, 5)?.text).toBe('three');
    // copy and paste brings the note too; Clear All takes it away, Clear Contents doesn't
    wb.edit('paste', () => s.paste({ row: 0, col: 0 }, s.copy(r(10, 5))));
    expect(s.noteAt(0, 0)?.text).toBe('three');
    wb.edit('clear', () => s.clear(r(0, 0), 'contents'));
    expect(s.noteAt(0, 0)).toBeDefined();
    wb.edit('clear', () => s.clear(r(0, 0), 'all'));
    expect(s.noteAt(0, 0)).toBeUndefined();
    wb.undo();
    expect(s.noteAt(0, 0)?.text).toBe('three');
  });
});

describe('data validation', () => {
  it('checks numbers, dates, text lengths, lists and formulas as Excel does', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('fill', () => {
      s.setInput(0, 0, '5');
      s.setInput(1, 0, '5.5');
      s.setInput(2, 0, '12');
      s.setInput(0, 1, 'pd(oac)2');
      s.setInput(1, 1, 'NiCl2');
      ['Pd(OAc)2', 'PdCl2', '', 'Pd2(dba)3'].forEach((t, i) => s.setInput(i, 7, t));
      s.setInput(0, 3, 'abcdef');
    });
    const whole = newValidation([r(0, 0, 9, 0)], { kind: 'whole', value1: '1', value2: '10' });
    expect(check(wb, whole, 0, 0)).toBe(true);
    expect(check(wb, whole, 1, 0)).toBe(false);
    expect(check(wb, whole, 2, 0)).toBe(false);
    expect(check(wb, whole, 5, 0)).toBe(true); // empty, and blanks are allowed
    expect(check(wb, { ...whole, noBlank: true }, 5, 0)).toBe(false);
    const dec = newValidation([r(0, 0, 9, 0)], { kind: 'decimal', op: 'lessThanOrEqual', value1: '=$A$1+1' });
    expect(check(wb, dec, 1, 0)).toBe(true);
    expect(check(wb, dec, 2, 0)).toBe(false);
    const list = newValidation([r(0, 1, 9, 1)], { kind: 'list', value1: 'Pd(OAc)2, PdCl2' });
    expect(listItems(list, s, wb.validationHost(s))).toEqual(['Pd(OAc)2', 'PdCl2']);
    expect(check(wb, list, 0, 1)).toBe(true); // capitals don't matter
    expect(check(wb, list, 1, 1)).toBe(false);
    const fromCells = newValidation([r(0, 1, 9, 1)], { kind: 'list', value1: '=$H$1:$H$10' });
    expect(listItems(fromCells, s, wb.validationHost(s))).toEqual(['Pd(OAc)2', 'PdCl2', 'Pd2(dba)3']);
    const len = newValidation([r(0, 3)], { kind: 'length', op: 'lessThan', value1: '5' });
    expect(check(wb, len, 0, 3)).toBe(false);
    const custom = newValidation([r(0, 0, 9, 0)], { kind: 'custom', value1: '=MOD(A1,2)=1' });
    expect(check(wb, custom, 0, 0)).toBe(true);
    expect(check(wb, custom, 2, 0)).toBe(false);
    expect(readDate('2026-01-31')).toBe(46053);
    expect(readDate('1/31/2026')).toBe(46053);
    expect(readTime('13:30')).toBeCloseTo(0.5625);
    expect(describeValidation(whole)).toBe('a whole number between 1 and 10');
    // Circle Invalid Data finds the cells that break the rules
    wb.edit('rules', () => s.setValidations([whole, list]));
    expect(invalidCells(s, wb.validationHost(s))).toEqual([{ row: 1, col: 0 }, { row: 2, col: 0 }, { row: 1, col: 1 }]);
  });

  it('moves rules and their references with inserted rows', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('rules', () => s.setValidations([newValidation([r(2, 1, 5, 1)], { kind: 'list', value1: '=$H$3:$H$6' })]));
    wb.edit('insert', () => s.insertRows(0, 1));
    expect(s.validations[0].ranges[0]).toEqual(r(3, 1, 6, 1));
    expect(s.validations[0].value1).toBe('=$H$4:$H$7');
    expect(s.validationAt(3, 1)).toBeDefined();
    expect(s.validationAt(2, 1)).toBeUndefined();
  });
});

describe('in Excel files', () => {
  it('writes notes, threaded comments and validation to Excel\'s parts and reads them back', async () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('fill', () => {
      s.setInput(0, 0, 'Catalyst');
      s.setNote(0, 0, { ...note('Dried over P2O5\nfor 2 h'), shown: true });
      s.setNote(3, 2, { ...thread('Is this yield right?'), done: true });
      s.setValidations([
        newValidation([r(1, 0, 20, 0)], { kind: 'list', value1: 'Pd(OAc)2,"Pd" black', promptTitle: 'Catalyst', prompt: 'Pick one', alertStyle: 'warning', alert: 'Not one we stock' }),
        newValidation([r(1, 1, 20, 1), r(1, 3, 20, 3)], { kind: 'decimal', op: 'greaterThan', value1: '0', noBlank: true }),
        newValidation([r(1, 2, 20, 2)], { kind: 'date', value1: '2026-01-01', value2: '=TODAY()', noDropDown: true }),
        newValidation([r(1, 4, 20, 4)], { kind: 'list', value1: '=$H$1:$H$5', noDropDown: true, hidePrompt: true, noAlert: true }),
      ]);
    });
    const bytes = await writeXlsx(wb, pictures);
    const files = unzipSync(bytes);
    const sheetXml = strFromU8(files['xl/worksheets/sheet1.xml']);
    // the parts Excel needs, in the order its schema wants them
    expect(sheetXml).toMatch(/<\/sheetData>.*<dataValidations count="4">.*<\/dataValidations><pageMargins.*<legacyDrawing r:id="rId\d+"\/><\/worksheet>/);
    expect(sheetXml).toContain('<formula1>&quot;Pd(OAc)2,&quot;&quot;Pd&quot;&quot; black&quot;</formula1>');
    expect(sheetXml).toContain('sqref="B2:B21 D2:D21"');
    expect(sheetXml).toContain('showDropDown="1"');
    expect(sheetXml).toContain('<formula1>46023</formula1><formula2>TODAY()</formula2>');
    const comments = strFromU8(files['xl/comments1.xml']);
    expect(comments).toContain('<author>Robin</author>');
    expect(comments).toMatch(/<author>tc=\{[0-9A-F-]+\}<\/author>/);
    expect(strFromU8(files['xl/threadedComments/threadedComment1.xml'])).toMatch(/done="1"/);
    expect(strFromU8(files['xl/persons/person.xml'])).toContain('displayName="Sam"');
    const vml = strFromU8(files['xl/drawings/vmlDrawing1.vml']);
    expect(vml).toContain('<x:Visible/>');
    expect(strFromU8(files['[Content_Types].xml'])).toContain('Extension="vml"');

    const back = (await readXlsx(bytes)).book.sheet;
    const { xl: kept, ...n0 } = back.noteAt(0, 0)!;
    expect(n0).toEqual({ kind: 'note', author: 'Robin', date: '', text: 'Dried over P2O5\nfor 2 h', shown: true });
    // (with its text element as written, kept for saving again)
    expect(kept?.text).toBe('Dried over P2O5\nfor 2 h');
    const c = back.noteAt(3, 2)!;
    expect(c.kind).toBe('comment');
    expect(c.done).toBe(true);
    expect(c.date).toBe('2026-10-22T09:30:00.000Z');
    expect(c.replies).toEqual([{ author: 'Sam', date: '2026-10-22T10:00:00.000Z', text: 'Run it again at 0 °C' }]);
    const v = back.validations.map(({ id: _, ...rest }) => rest);
    expect(v).toEqual([
      { ranges: [r(1, 0, 20, 0)], kind: 'list', value1: 'Pd(OAc)2,"Pd" black', promptTitle: 'Catalyst', prompt: 'Pick one', alertStyle: 'warning', alert: 'Not one we stock' },
      { ranges: [r(1, 1, 20, 1), r(1, 3, 20, 3)], kind: 'decimal', op: 'greaterThan', value1: '0', noBlank: true },
      { ranges: [r(1, 2, 20, 2)], kind: 'date', value1: '2026-01-01', value2: '=TODAY()' },
      { ranges: [r(1, 4, 20, 4)], kind: 'list', value1: '=$H$1:$H$5', noDropDown: true, hidePrompt: true, noAlert: true },
    ]);
  });

  it('reads notes as Excel writes them, and Excel 2010\'s list rules', () => {
    const comments = parse(`<comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><authors><author>Jo Smith</author></authors><commentList>
      <comment ref="B3" authorId="0" shapeId="0"><text><r><rPr><b/></rPr><t>Jo Smith:</t></r><r><t xml:space="preserve">
Check the mass</t></r></text></comment></commentList></comments>`);
    // Excel's VML isn't always well-formed XML (<br> without its end)
    const vml = '<xml><v:shape id="_x0000_s1025" style="visibility:visible"><v:textbox><div><br></div></v:textbox><x:ClientData ObjectType="Note"><x:Row>2</x:Row><x:Column>1</x:Column></x:ClientData></v:shape></xml>';
    const notes = readNotes(comments, shownNotes(vml), null, null);
    expect([...notes.values()].map(({ xl: _, ...n }) => n)).toEqual([{ kind: 'note', author: 'Jo Smith', date: '', text: 'Check the mass', shown: true }]);
    const ws = parse(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main">
      <extLst><ext uri="{CCE6A557-97BC-4b89-ADB6-D9C93CAAB3DF}"><x14:dataValidations count="1"><x14:dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1">
      <x14:formula1><xm:f>Reagents!$A$2:$A$40</xm:f></x14:formula1><xm:sqref>C2:C100</xm:sqref></x14:dataValidation></x14:dataValidations></ext></extLst></worksheet>`).documentElement;
    const [rule] = readValidations(ws);
    expect(rule.kind).toBe('list');
    expect(rule.value1).toBe('=Reagents!$A$2:$A$40');
    expect(rule.ranges).toEqual([r(1, 2, 99, 2)]);
  });
});

describe('formatted notes from Excel (G3-06)', () => {
  // a note as Excel keeps one (ECMA-376 Part 1, 18.7.3 comment, 18.4.4 r, 18.4.7 rPr with
  // b, i and vertAlign): hand-written here from the standard's element names
  const RICH = `<comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><authors><author>Robin</author></authors><commentList>
    <comment ref="A1" authorId="0" shapeId="0"><text><r><rPr><b/><sz val="9"/><rFont val="Tahoma"/></rPr><t>Robin:</t></r><r><rPr><sz val="9"/><rFont val="Tahoma"/></rPr><t xml:space="preserve">
Dried over Na</t></r><r><rPr><vertAlign val="subscript"/><sz val="9"/><rFont val="Tahoma"/></rPr><t>2</t></r><r><rPr><sz val="9"/><rFont val="Tahoma"/></rPr><t>SO</t></r><r><rPr><vertAlign val="subscript"/><sz val="9"/><rFont val="Tahoma"/></rPr><t>4</t></r><r><rPr><sz val="9"/><rFont val="Tahoma"/></rPr><t xml:space="preserve"> </t></r><r><rPr><i/><sz val="9"/><rFont val="Tahoma"/></rPr><t>in vacuo</t></r></text></comment></commentList></comments>`;

  async function roundTrip(change?: (n: CellNote) => CellNote): Promise<string> {
    const notes = readNotes(parse(RICH), new Set(), null, null);
    const n = notes.values().next().value!;
    expect(n.text).toBe('Dried over Na2SO4 in vacuo');
    const wb = new Workbook();
    wb.edit('note', () => wb.sheet.setNote(0, 0, change ? change(n) : n));
    return strFromU8(unzipSync(await writeXlsx(wb, pictures))['xl/comments1.xml']);
  }

  it('an unchanged note is saved with its subscripts and italics', async () => {
    const xml = await roundTrip();
    expect(xml).toContain('<vertAlign val="subscript"/>');
    expect(xml).toContain('<i/>');
    expect(xml).toMatch(/<t>in vacuo<\/t>/);
    // the namespace is not repeated on every run
    expect(xml.match(/xmlns=/g)?.length).toBe(1);
    // and reads back the same
    const back = readNotes(parse(xml), new Set(), null, null).values().next().value!;
    expect(back.text).toBe('Dried over Na2SO4 in vacuo');
    expect(back.author).toBe('Robin');
  });

  it('words in a note that look like the namespace stay as they are (only tags lose it)', () => {
    const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const x = `<comments xmlns="${NS}"><authors><author>Robin</author></authors><commentList><comment ref="A1" authorId="0"><text><r><rPr><b/></rPr><t>see xmlns="${NS}"</t></r></text></comment></commentList></comments>`;
    const n = readNotes(parse(x), new Set(), null, null).values().next().value!;
    expect(n.xl?.xml).toContain(`<t>see xmlns="${NS}"</t>`);
    expect(n.xl?.xml.startsWith('<r>')).toBe(true);
  });

  it('reads the note\'s looks as its runs (the author line left out)', () => {
    const n = readNotes(parse(RICH), new Set(), null, null).values().next().value!;
    expect(n.runs).toEqual([{ text: 'Dried over Na' }, { text: '2', sub: true }, { text: 'SO' }, { text: '4', sub: true }, { text: ' ' }, { text: 'in vacuo', italic: true }]);
  });

  it('a look changed here (a word made bold) is saved as Excel\'s rich note text (F3 Needs Owner 5, F8b)', async () => {
    const xml = await roundTrip((n) => ({ ...n, runs: [{ text: 'Dried over ', bold: true }, ...n.runs!.slice(0).map((x, i) => (i === 0 ? { text: 'Na' } : x))] }));
    // the author line stays bold, then the words with their own looks
    expect(xml).toContain('<t>Robin:</t>');
    expect(xml).toMatch(/<r><rPr><b\/><sz val="9"\/>[^]*?<t xml:space="preserve">\nDried over <\/t><\/r>/);
    expect(xml).toContain('<vertAlign val="subscript"/>');
    expect(xml).toContain('<i/>');
    const back = readNotes(parse(xml), new Set(), null, null).values().next().value!;
    expect(back.text).toBe('Dried over Na2SO4 in vacuo');
    expect(back.runs?.[0]).toEqual({ text: 'Dried over ', bold: true });
    expect(back.runs?.find((x) => x.text === '2')).toEqual({ text: '2', sub: true });
  });

  it('a note made here with a subscript and an underline is written with them', async () => {
    const wb = new Workbook();
    wb.edit('note', () => wb.sheet.setNote(0, 0, { ...note('CH2Cl2, dry'), runs: [{ text: 'CH' }, { text: '2', sub: true }, { text: 'Cl' }, { text: '2', sub: true }, { text: ', ' }, { text: 'dry', underline: true }] }));
    const xml = strFromU8(unzipSync(await writeXlsx(wb, pictures))['xl/comments1.xml']);
    expect(xml.match(/<vertAlign val="subscript"\/>/g)).toHaveLength(2);
    expect(xml).toContain('<u/>');
    const back = readNotes(parse(xml), new Set(), null, null).values().next().value!;
    expect(back.text).toBe('CH2Cl2, dry');
    expect(back.runs?.at(-1)).toEqual({ text: 'dry', underline: true });
  });

  it('a note changed here is saved as typed (its old formatting no longer fits the words)', async () => {
    const xml = await roundTrip((n) => ({ ...n, text: 'Dried over MgSO4' }));
    expect(xml).not.toContain('vertAlign');
    expect(xml).toContain('Dried over MgSO4');
  });
});

describe('threaded comments\' ids through saves (F-X-009)', () => {
  const parts = (bytes: Uint8Array) => {
    const f = unzipSync(bytes);
    return ['xl/threadedComments/threadedComment1.xml', 'xl/persons/person.xml', 'xl/comments1.xml'].map((p) => strFromU8(f[p]));
  };
  it('keeps the ids a saved file gave its comments, replies and people, so the next save is the same', async () => {
    const wb = new Workbook();
    wb.edit('fill', () => {
      wb.sheet.setNote(0, 0, { ...thread('Is this yield right?'), replies: [{ author: 'Lab', date: '2026-01-02T00:00:00.000Z', text: 'Yes' }] });
      wb.sheet.setNote(2, 1, thread('Check the melting point'));
    });
    const first = await writeXlsx(wb, pictures);
    const second = await writeXlsx((await readXlsx(first)).book, pictures);
    expect(parts(second)).toEqual(parts(first));
  });
  it('gives a copied comment ids of its own', async () => {
    const wb = new Workbook();
    wb.edit('fill', () => wb.sheet.setNote(0, 0, thread('One')));
    const back = (await readXlsx(await writeXlsx(wb, pictures))).book;
    // the same comment, ids and all, in a second cell
    back.edit('copy', () => back.sheet.setNote(1, 0, structuredClone(back.sheet.notes.get(0)!)));
    const ids = [...parts(await writeXlsx(back, pictures))[0].matchAll(/<threadedComment [^>]*? id="([^"]+)"/g)].map((m) => m[1]);
    // (each comment and each reply its own id)
    expect(ids.length).toBeGreaterThanOrEqual(2);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('threaded comments\' ids: the review\'s cases', () => {
  const ids = (bytes: Uint8Array) => {
    const f = unzipSync(bytes);
    return [strFromU8(f['xl/threadedComments/threadedComment1.xml']), strFromU8(f['xl/persons/person.xml'])];
  };
  it('gives a comment made here the same ids on every save in a session', async () => {
    const wb = new Workbook();
    wb.edit('fill', () => wb.sheet.setNote(0, 0, thread('New here')));
    expect(ids(await writeXlsx(wb, pictures))).toEqual(ids(await writeXlsx(wb, pictures)));
  });
  it('keeps only ids shaped as Excel\'s, so one with odd characters can\'t break the file', async () => {
    const wb = new Workbook();
    wb.edit('fill', () => wb.sheet.setNote(0, 0, { ...thread('Odd'), tcIds: { id: 'a"<b', replies: ['&'] } }));
    const [t] = ids(await writeXlsx(wb, pictures));
    expect(t).not.toMatch(/a"<b|id="&"/);
    expect([...t.matchAll(/ id="([^"]+)"/g)].every((m) => /^\{[0-9A-F-]{36}\}$/.test(m[1]))).toBe(true);
  });
});
