// @vitest-environment jsdom
//
// Excel files, outside review batch K: pictures placed in cells keep the relationship ids their
// parts refer to; shared strings tell apart cells whose runs differ only by strike, raised or
// lowered text, or the underline's kind; a large formatted block is saved as column or row
// formatting, not a cell for each of its cells; and Excel's custom filters with wildcards (begins
// with, ends with, does not contain, two conditions) filter as Excel does.

import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { writeXlsx, readXlsx, XlsxPictures } from '../src/io/xlsx';
import { Package, REL } from '../src/io/ooxml';
import { Workbook } from '../src/sheet/workbook';
import { planBlocks } from '../src/io/xlsx-blocks';
import { MAX_COLS, MAX_ROWS } from '../src/sheet/refs';

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
const part = (bytes: Uint8Array, name: string) => strFromU8(unzipSync(bytes)[name]);

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const WS = `${R}/worksheet`;
const RD = 'http://schemas.microsoft.com/office/spreadsheetml/2017/richdata';

interface ExtraPart { path: string; xml: string | Uint8Array; type?: string; from?: string; rel?: string; target?: string; id?: string }

/** A workbook made the way Excel writes it, with other parts related by the ids given. */
function excelBook(sheetBody: string, parts: ExtraPart[] = []): Uint8Array {
  const pkg = new Package();
  pkg.relate('', REL.officeDocument, 'xl/workbook.xml');
  const list = `<sheet name="Sheet1" sheetId="1" r:id="${pkg.relate('xl/workbook.xml', WS, 'worksheets/sheet1.xml')}"/>`;
  pkg.add('xl/worksheets/sheet1.xml', `<worksheet xmlns="${MAIN}" xmlns:r="${R}">${sheetBody}</worksheet>`);
  for (const p of parts) {
    pkg.add(p.path, p.xml, p.type);
    if (p.rel) pkg.relate(p.from ?? 'xl/workbook.xml', p.rel, p.target ?? p.path.replace(/^xl\//, ''), false, p.id);
  }
  pkg.add('xl/workbook.xml', `<workbook xmlns="${MAIN}" xmlns:r="${R}"><sheets>${list}</sheets></workbook>`,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml');
  return pkg.build();
}

/** A relationships part as id → target. */
const relsOf = (text: string) => new Map([...text.matchAll(/<Relationship [^>]*?Id="([^"]+)"[^>]*?Target="([^"]+)"/g)].map((m) => [m[1], m[2]]));

describe('pictures placed in cells keep their relationship ids', () => {
  // Two pictures placed in cells, as Excel 365 writes them: richValueRel.xml lists the pictures by
  // relationship id (its rel elements' r:id), and its relationships part gives each id's picture
  // (ECMA-376 part 2, 9.3: a part refers to another by its relationship's Id). Excel numbers them
  // as it likes: here rId7 is the first picture and rId3 the second.
  const PNG = (n: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n]);
  const file = () => excelBook(
    '<sheetData><row r="1"><c r="A1" t="e" vm="1"><v>#VALUE!</v></c><c r="B1" t="e" vm="2"><v>#VALUE!</v></c></row></sheetData>',
    [
      { path: 'xl/metadata.xml', rel: `${R}/sheetMetadata`, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml',
        xml: `<metadata xmlns="${MAIN}" xmlns:xlrd="${RD}"><metadataTypes count="1"><metadataType name="XLRICHVALUE" minSupportedVersion="120000"/></metadataTypes>` +
          '<futureMetadata name="XLRICHVALUE" count="2"><bk><extLst><ext uri="{3e2802c4-a4d2-4d8b-9148-e3be6c30e623}"><xlrd:rvb i="0"/></ext></extLst></bk>' +
          '<bk><extLst><ext uri="{3e2802c4-a4d2-4d8b-9148-e3be6c30e623}"><xlrd:rvb i="1"/></ext></extLst></bk></futureMetadata>' +
          '<valueMetadata count="2"><bk><rc t="1" v="0"/></bk><bk><rc t="1" v="1"/></bk></valueMetadata></metadata>' },
      { path: 'xl/richData/rdrichvaluestructure.xml', rel: 'http://schemas.microsoft.com/office/2017/06/relationships/rdRichValueStructure', type: 'application/vnd.ms-excel.rdrichvaluestructure+xml',
        xml: `<rvStructures xmlns="${RD}" count="1"><s t="_localImage"><k n="_rvRel:LocalImageIdentifier" t="i"/><k n="CalcOrigin" t="i"/></s></rvStructures>` },
      { path: 'xl/richData/rdrichvalue.xml', rel: 'http://schemas.microsoft.com/office/2017/06/relationships/rdRichValue', type: 'application/vnd.ms-excel.rdrichvalue+xml',
        xml: `<rvData xmlns="${RD}" count="2"><rv s="0"><v>0</v><v>5</v></rv><rv s="0"><v>1</v><v>5</v></rv></rvData>` },
      { path: 'xl/richData/richValueRel.xml', rel: 'http://schemas.microsoft.com/office/2022/10/relationships/richValueRel', type: 'application/vnd.ms-excel.richvaluerel+xml',
        xml: `<richValueRels xmlns="http://schemas.microsoft.com/office/spreadsheetml/2022/richvaluerel" xmlns:r="${R}"><rel r:id="rId7"/><rel r:id="rId3"/></richValueRels>` },
      { path: 'xl/media/image2.png', xml: PNG(2), type: 'image/png', from: 'xl/richData/richValueRel.xml', rel: `${R}/image`, target: '../media/image2.png', id: 'rId3' },
      { path: 'xl/media/image1.png', xml: PNG(1), type: 'image/png', from: 'xl/richData/richValueRel.xml', rel: `${R}/image`, target: '../media/image1.png', id: 'rId7' },
    ],
  );

  it('writes each picture under the id richValueRel.xml names it by', async () => {
    const { book } = await readXlsx(file());
    const saved = await writeXlsx(book, pictures);
    const files = unzipSync(saved);
    const ids = [...part(saved, 'xl/richData/richValueRel.xml').matchAll(/r:id="([^"]+)"/g)].map((m) => m[1]);
    const rels = relsOf(part(saved, 'xl/richData/_rels/richValueRel.xml.rels'));
    const picture = (id: string) => files[`xl/${rels.get(id)!.replace(/^(\.\.\/)+/, '')}`];
    // the first picture placed in a cell is still image1's bytes, the second image2's
    expect(picture(ids[0])).toEqual(PNG(1));
    expect(picture(ids[1])).toEqual(PNG(2));
  });
});

describe('shared strings with runs (ECMA-376 part 1, 18.4.8 si, 18.4.7 rPr)', () => {
  // Two cells with the same text and the same bold run, one of them struck through, raised, or
  // with a double underline: each run's rPr carries the cell's look (strike 18.4.10, vertAlign
  // 18.4.14, u 18.4.13), so the cells can't share one string item.
  const runs = [{ text: 'Na', bold: true }, { text: 'Cl' }];
  const cases: [string, Record<string, unknown>, RegExp][] = [
    ['strike', { strike: true }, /<strike\/>/],
    ['vertical position', { pos: 'sup' }, /<vertAlign val="superscript"\/>/],
    ['underline kind', { underline: true, excel: { u: 'double' } }, /<u val="double"\/>/],
  ];
  for (const [name, look, shows] of cases) {
    it(`keeps apart cells that differ only by ${name}`, async () => {
      const book = new Workbook();
      const s = book.sheet;
      const base = name === 'underline kind' ? { underline: true } : {};
      s.setRichInput(0, 0, 'NaCl', runs);
      s.setCell(0, 0, { ...s.cell(0, 0)!, style: base });
      s.setRichInput(1, 0, 'NaCl', runs);
      s.setCell(1, 0, { ...s.cell(1, 0)!, style: { ...base, ...look } });
      const saved = await writeXlsx(book, pictures);
      const sheet = part(saved, 'xl/worksheets/sheet1.xml');
      const index = (ref: string) => Number(new RegExp(`<c r="${ref}"[^>]*t="s"[^>]*><v>(\\d+)</v>`).exec(sheet)![1]);
      expect(index('A1')).not.toBe(index('A2'));
      const items = [...part(saved, 'xl/sharedStrings.xml').matchAll(/<si>.*?<\/si>/g)].map((m) => m[0]);
      expect(items[index('A2')]).toMatch(shows);
      expect(items[index('A1')]).not.toMatch(shows);
    });
  }
});

describe('a large formatted block (ECMA-376 part 1, 18.3.1.13 col, 18.3.1.73 row, 18.3.1.4 c)', () => {
  const YELLOW = { fill: '#ffff00' };

  it('saves a block from B2 to the end of the sheet as column formatting, quickly', async () => {
    const book = new Workbook();
    const s = book.sheet;
    s.setInput(0, 0, 'Header');
    s.setRangeStyle({ r1: 1, c1: 1, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 }, YELLOW);
    const t0 = Date.now();
    const saved = await writeXlsx(book, pictures);
    expect(Date.now() - t0).toBeLessThan(20000);
    const sheet = part(saved, 'xl/worksheets/sheet1.xml');
    // columns B to XFD formatted as one col element (18.3.1.13: min and max are 1-based)
    const col = /<col min="2" max="16384"[^>]*style="(\d+)"/.exec(sheet);
    expect(col).not.toBeNull();
    // row 1 beside the block isn't formatted: its cells say so (style 0), and only row 1's
    expect(sheet).toContain('<c r="B1" s="0"/>');
    expect(sheet).toContain('<c r="XFD1" s="0"/>');
    expect(sheet).not.toContain('<row r="2"');
    expect(sheet.length).toBeLessThan(2_000_000);
    // and back: what shows in the cells is the same
    const back = (await readXlsx(saved)).book.sheet;
    expect(back.styleAt(500, 5)?.fill).toBe('#ffff00');
    expect(back.styleAt(MAX_ROWS - 1, MAX_COLS - 1)?.fill).toBe('#ffff00');
    expect(back.styleAt(0, 5)?.fill).toBeUndefined();
    expect(back.styleAt(500, 0)?.fill).toBeUndefined();
  }, 60000);

  it('saves a block across all the columns of a few rows as row formatting', async () => {
    const book = new Workbook();
    const s = book.sheet;
    s.setRangeStyle({ r1: 2, c1: 0, r2: 4, c2: MAX_COLS - 1 }, YELLOW);
    const sheet = part(await writeXlsx(book, pictures), 'xl/worksheets/sheet1.xml');
    for (const r of [3, 4, 5]) expect(sheet).toMatch(new RegExp(`<row r="${r}" s="\\d+" customFormat="1"></row>`));
    expect(sheet).not.toContain('<c ');
  });

  it('plans a small block cell by cell, over a formatted column and a formatted row', () => {
    const xf = (st: object) => (JSON.stringify(st) === '{}' ? 0 : JSON.stringify(st).length);
    const block = { fill: '#ffff00' }, column = { bold: true }, row = { italic: true };
    const plan = planBlocks([{ range: { r1: 1, c1: 1, r2: 2, c2: 2 }, style: block }], new Map([[2, row]]), new Map([[2, column]]), xf, MAX_ROWS, MAX_COLS);
    // the column keeps its own style; the block's cells are written, the row's too where the block is over it
    expect(plan.cols.get(2)).toBe(xf(column));
    expect(plan.cols.size).toBe(1);
    expect(plan.rowBands).toEqual([]);
    expect([...plan.cells].sort((a, b) => a[0] - b[0])).toEqual([[1, [[1, 2, xf(block)]]], [2, [[1, 2, xf(block)]]]]);
  });
});

describe('Excel\'s custom filters with wildcards (ECMA-376 part 1, 18.3.2.2 customFilter, 18.3.2.3 customFilters)', () => {
  // A custom filter compares with val, in which * stands for any run of characters and ? for any
  // one (Excel's Begins With writes "ab*", Ends With "*ab", Does Not Contain operator notEqual "*ab*").
  const names = ['acetone', 'benzene', 'toluene', 'acetic acid', 'ethanol'];
  const shown = async (filter: string) => {
    const rows = names.map((n, i) => `<row r="${i + 2}"><c r="A${i + 2}" t="inlineStr"><is><t>${n}</t></is></c></row>`).join('');
    const { book } = await readXlsx(excelBook(`<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Solvent</t></is></c></row>${rows}</sheetData>` +
      `<autoFilter ref="A1:A6"><filterColumn colId="0">${filter}</filterColumn></autoFilter>`));
    const s = book.sheet;
    const cond = s.filter!.conditions[0];
    return names.filter((_, i) => s.passes(i + 1, 0, cond));
  };

  it('begins with', async () => {
    expect(await shown('<customFilters><customFilter val="ace*"/></customFilters>')).toEqual(['acetone', 'acetic acid']);
  });
  it('ends with', async () => {
    expect(await shown('<customFilters><customFilter val="*ene"/></customFilters>')).toEqual(['benzene', 'toluene']);
  });
  it('does not contain', async () => {
    expect(await shown('<customFilters><customFilter operator="notEqual" val="*ace*"/></customFilters>')).toEqual(['benzene', 'toluene', 'ethanol']);
  });
  it('two conditions with contains', async () => {
    expect(await shown('<customFilters><customFilter val="*zen*"/><customFilter val="*than*"/></customFilters>')).toEqual(['benzene', 'ethanol']);
    expect(await shown('<customFilters and="1"><customFilter val="*e*"/><customFilter operator="notEqual" val="*ace*"/></customFilters>')).toEqual(['benzene', 'toluene', 'ethanol']);
  });
  it('? for one character, and ~ before a wildcard for itself', async () => {
    expect(await shown('<customFilters><customFilter val="?thanol"/></customFilters>')).toEqual(['ethanol']);
    expect(await shown('<customFilters><customFilter val="ace~*"/></customFilters>')).toEqual([]);
  });
});
