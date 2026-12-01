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
import { Workbook, type CellStyle, type RangeStyle } from '../src/sheet/workbook';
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
      const index = (ref: string) => {
        const cell = [...sheet.matchAll(/<c r="([A-Z]+\d+)"[^>]*t="s"[^>]*><v>(\d+)<\/v>/g)].find((m) => m[1] === ref);
        return Number(cell![2]);
      };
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
    const styledRows = [...sheet.matchAll(/<row r="(\d+)" s="\d+" customFormat="1"><\/row>/g)].map((m) => Number(m[1]));
    for (const r of [3, 4, 5]) expect(styledRows).toContain(r);
    expect(sheet).not.toContain('<c ');
  });

  it('plans what every cell shows, for many mixes of blocks, rows and columns (checked cell by cell)', () => {
    // a small sheet, 12 rows by 10 columns, so every cell can be checked: what Excel shows from the
    // plan (the cell's own, else its row's band, else its row's own, else its column's; ECMA-376
    // part 1, 18.3.1.73 row, 18.3.1.13 col) is what shows here (the last block over the cell, else
    // its row's own, else its column's)
    const R = 12, C = 10;
    const looks: CellStyle[] = [{ fill: '#ffff00' }, { bold: true }, { italic: true }, {}];
    const xf = (st: CellStyle) => looks.indexOf(st) + 1;
    let seed = 12345;
    const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    for (let trial = 0; trial < 300; trial++) {
      const blocks: RangeStyle[] = Array.from({ length: 1 + rand(6) }, () => {
        const r1 = rand(R), c1 = rand(C), wideRows = rand(3) === 0, wideCols = rand(3) === 0;
        return { range: { r1: wideCols ? 0 : r1, c1: wideRows ? 0 : c1, r2: wideCols ? R - 1 : Math.min(R - 1, r1 + rand(5)), c2: wideRows ? C - 1 : Math.min(C - 1, c1 + rand(5)) }, style: looks[rand(4)] };
      });
      const rowStyles = new Map<number, CellStyle>(), colStyles = new Map<number, CellStyle>();
      for (let k = rand(3); k > 0; k--) rowStyles.set(rand(R), looks[rand(3)]);
      for (let k = rand(3); k > 0; k--) colStyles.set(rand(C), looks[rand(3)]);
      const plan = planBlocks(blocks, rowStyles, colStyles, xf, R, C);
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        const top = blocks.filter((b) => b.range.r1 <= r && r <= b.range.r2 && b.range.c1 <= c && c <= b.range.c2).at(-1);
        const here = top ? xf(top.style) : rowStyles.has(r) ? xf(rowStyles.get(r)!) : colStyles.has(c) ? xf(colStyles.get(c)!) : 0;
        const own = plan.cells.get(r)?.find(([a, b]) => a <= c && c <= b);
        const band = plan.rowBands.find((b) => b.r1 <= r && r <= b.r2);
        const excel = own ? own[2] : band ? band.xf : rowStyles.has(r) ? xf(rowStyles.get(r)!) : plan.cols.get(c) ?? 0;
        expect([trial, r, c, excel]).toEqual([trial, r, c, here]);
      }
    }
  });

  it('plans many blocks side by side and one under another quickly', () => {
    const xf = () => 1;
    const style = { fill: '#ffff00' };
    // 8000 one-cell blocks along a row, and 30000 two-cell blocks down two columns
    const across: RangeStyle[] = Array.from({ length: 8000 }, (_, i) => ({ range: { r1: 0, c1: 2 * i, r2: 0, c2: 2 * i }, style }));
    const down: RangeStyle[] = Array.from({ length: 30000 }, (_, i) => ({ range: { r1: 3 * i, c1: 0, r2: 3 * i + 1, c2: 1 }, style }));
    const t0 = Date.now();
    const a = planBlocks(across, new Map(), new Map(), xf, MAX_ROWS, MAX_COLS);
    const d = planBlocks(down, new Map(), new Map(), xf, MAX_ROWS, MAX_COLS);
    expect(Date.now() - t0).toBeLessThan(1500);
    expect(a.cells.get(0)?.length).toBe(8000);
    expect(d.cells.size).toBe(60000);
  }, 60000);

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
  it('wildcards match text only: not a number or a blank cell, which "does not equal" lets through', async () => {
    // Microsoft Support, "Filter by using advanced criteria" and "Using wildcard characters in
    // searches": the wildcards * and ? are criteria for text, so Begins With "1" passes the text
    // "1-propanol" but not the number 123, and Equals "*" passes text but not a blank cell
    const cells = ['<c r="A2" t="inlineStr"><is><t>1-propanol</t></is></c>', '<c r="A3"><v>123</v></c>', '', '<c r="A5" t="inlineStr"><is><t>ethanol</t></is></c>'];
    const which = async (filter: string) => {
      const rows = cells.map((c, i) => `<row r="${i + 2}">${c}</row>`).join('');
      const { book } = await readXlsx(excelBook(`<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Entry</t></is></c></row>${rows}</sheetData>` +
        `<autoFilter ref="A1:A5"><filterColumn colId="0">${filter}</filterColumn></autoFilter>`));
      const sh = book.sheet;
      return [0, 1, 2, 3].filter((i) => sh.passes(i + 1, 0, sh.filter!.conditions[0]));
    };
    expect(await which('<customFilters><customFilter val="1*"/></customFilters>')).toEqual([0]);
    expect(await which('<customFilters><customFilter val="*"/></customFilters>')).toEqual([0, 3]);
    expect(await which('<customFilters><customFilter operator="notEqual" val="*1*"/></customFilters>')).toEqual([1, 2, 3]);
  });
});
