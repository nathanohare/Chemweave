// @vitest-environment jsdom
//
// Coordinators batch #805: damaged or hostile files that hang the app or exhaust its memory. Each
// file is built here, as small as the fault needs.
import { describe, expect, it } from 'vitest';
import { cfbStreams, writeCfb } from '../src/io/cfb';
import { readCmlFile, readMolfile, readMrv } from '../src/io/chem-formats';
import { zipSync, strToU8 } from 'fflate';
import { readOds } from '../src/io/ods';
import { readOdt } from '../src/io/odt';
import { hasMolfile, parseHtmlTable, parseTextTable, rowsLeftOut, rowsLeftOutNote } from '../src/io/table-clip';
import { parseNoDoctype, withoutDoctype } from '../src/io/xml';
import { readXlsx } from '../src/io/xlsx';
import { Package, REL } from '../src/io/ooxml';
import { Doc } from '../src/model';
import { writeCdxml } from '../src/io/cdxml-write';
import { drawingLabels } from '../src/si/si-import-structures';
import { dotCentres } from '../src/render/fills';
import { dashed } from '../src/render/vector';
import { readCdxml } from '../src/io/cdxml';
import { makeDoc, sprm } from './doc-binary-maker';
import { readDoc } from '../src/io/doc-binary';
import { readCtab } from '../src/chem/stereo';
import { v2000Lines } from '../src/chem/engine-guard';
import { molfileProblems } from '../src/si/live-si';
import { decodeDib } from '../src/render/emf-read';
import { emfPlusPixels, playEmfPlus } from '../src/render/emf-plus';

describe('a compound file with a damaged sector size (#523, #726)', () => {
  /** A 512-byte compound file header ([MS-CFB] 2.2) with the given sector shifts and one FAT sector, sector 0. */
  const header = (shift: number, miniShift = 6): Uint8Array => {
    const b = new Uint8Array(512);
    b.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    const dv = new DataView(b.buffer);
    dv.setUint16(0x1e, shift, true);
    dv.setUint16(0x20, miniShift, true);
    dv.setUint32(0x2c, 1, true);
    dv.setUint32(0x30, 0xfffffffe, true);
    dv.setUint32(0x3c, 0xfffffffe, true);
    dv.setUint32(0x44, 0xfffffffe, true);
    dv.setUint32(0x4c, 0, true);
    for (let i = 1; i < 109; i++) dv.setUint32(0x4c + 4 * i, 0xffffffff, true);
    return b;
  };
  it('is refused, not read with sectors of a byte or a megabyte', () => {
    for (const [shift, mini] of [[0, 6], [13, 6], [20, 6], [30, 6], [9, 0], [12, 30]]) {
      expect(() => cfbStreams(header(shift, mini)), `${shift}/${mini}`).toThrow(/Not a compound file/);
    }
  });
  it('still reads one written here', () => {
    const data = new TextEncoder().encode('x'.repeat(5000));
    expect([...cfbStreams(writeCfb([['CONTENTS', data]])).get('CONTENTS')!]).toEqual([...data]);
  });
  it('a FAT sector past the end leaves the later FAT sectors\' entries at their own sectors', () => {
    const a = new Uint8Array(70_000).fill(0x41), b = new Uint8Array(140_000).map((_, i) => i % 251);
    const file = writeCfb([['AAA', a], ['BBB', b]]);
    // (the header's first DIFAT entry, at 0x4C, now names a sector far past the file's end)
    new DataView(file.buffer, file.byteOffset).setUint32(0x4c, 0x00ffff00, true);
    const got = cfbStreams(file).get('BBB');
    expect(got && [...got]).toEqual([...b]);
  });
});

describe('a V2000 counts line whose bond count is damaged reads the same in every reader (#671)', () => {
  /** Hexane (PubChem CID 8058), six carbons and five bonds, with `counts` in place of the counts. */
  const hexane = (counts: string) => [
    '', '  test', '', `${counts}  0  0  0  0  0  0  0  0999 V2000`,
    ...Array.from({ length: 6 }, (_, i) => `${(i * 1.3).toFixed(4).padStart(10)}${(i % 2 ? 0.75 : 0).toFixed(4).padStart(10)}    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0`),
    ...Array.from({ length: 5 }, (_, i) => `${String(i + 1).padStart(3)}${String(i + 2).padStart(3)}  1  0`),
    'M  END',
  ].join('\n');
  it('opening and pasting read every bond line, as the engine guard and the stereo reader do', () => {
    for (const counts of ['  6  5', '  61x ', '  630x1', '  6???']) {
      const mol = readMolfile(hexane(counts));
      expect(mol?.bonds.length, counts).toBe(5);
      expect(readCtab(hexane(counts))?.bonds.length, counts).toBe(5);
      expect(v2000Lines(hexane(counts).split('\n'))?.bonds.length, counts).toBe(5);
    }
  });
  it('the SI Project check says the counts line is damaged, not that it can be read', () => {
    for (const counts of ['  631e0', '  620x1']) expect(molfileProblems(hexane(counts)).join(' '), counts).toMatch(/isn't a whole number/);
    expect(molfileProblems(hexane('  6  5'))).toEqual([]);
  });
});

describe('a bitmap in an EMF with 0 bits per pixel (#715)', () => {
  it('is not decoded, in a classic EMF record or in EMF+', () => {
    // a BITMAPINFOHEADER ([MS-WMF] 2.2.2.3) of 2000 × 2000 pixels and 0 bits per pixel, with no pixel data
    const bmi = new Uint8Array(40);
    const dv = new DataView(bmi.buffer);
    dv.setUint32(0, 40, true); dv.setInt32(4, 2000, true); dv.setInt32(8, 2000, true); dv.setUint16(12, 1, true); dv.setUint16(14, 0, true);
    expect(decodeDib(bmi, new Uint8Array(0))).toBeNull();
    // EMF+ PixelFormat with the indexed flag and a depth of 0 ([MS-EMFPLUS] 2.1.1.25)
    expect(emfPlusPixels(0x00010000, 2000, 2000, 0, new Uint8Array(0), [])).toBeNull();
    expect(emfPlusPixels(0x00000000, 2000, 2000, 0, new Uint8Array(0), [])).toBeNull();
  });
  it('still decodes a 24-bit one', () => {
    const bmi = new Uint8Array(40);
    const dv = new DataView(bmi.buffer);
    dv.setUint32(0, 40, true); dv.setInt32(4, 1, true); dv.setInt32(8, 1, true); dv.setUint16(12, 1, true); dv.setUint16(14, 24, true);
    expect(decodeDib(bmi, new Uint8Array([10, 20, 30, 0]))).not.toBeNull();
    expect(emfPlusPixels(0x00021808, 1, 1, 4, new Uint8Array([10, 20, 30, 0]), [])).not.toBeNull();
  });
});

describe('an EMF+ picture drawn many times (#721)', () => {
  /** An EMF+ record ([MS-EMFPLUS] 2.3): type, flags, size, data size, then its data (padded to 4 bytes). */
  const rec = (type: number, flags: number, d: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + d.length + ((4 - (d.length % 4)) % 4));
    const dv = new DataView(out.buffer);
    dv.setUint16(0, type, true); dv.setUint16(2, flags, true);
    dv.setUint32(4, out.length, true); dv.setUint32(8, d.length, true);
    out.set(d, 12);
    return out;
  };
  const le = (...v: [('u32' | 'i32' | 'f32'), number][]) => {
    const b = new DataView(new ArrayBuffer(v.length * 4));
    v.forEach(([k, x], i) => (k === 'f32' ? b.setFloat32(i * 4, x, true) : k === 'i32' ? b.setInt32(i * 4, x, true) : b.setUint32(i * 4, x, true)));
    return new Uint8Array(b.buffer);
  };
  const cat = (...p: Uint8Array[]) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of p) { o.set(x, at); at += x.length; } return o; };
  it('holds the picture\'s data once, however often it is drawn', () => {
    // a 2 × 1 pixel 32-bit ARGB bitmap object, then 500 DrawImage records of it
    const image = cat(le(['u32', 0xdbc01002], ['u32', 1], ['i32', 2], ['i32', 1], ['i32', 8], ['u32', 0x0026200a], ['u32', 0]), new Uint8Array([0, 0, 255, 255, 255, 0, 0, 255]));
    const draws = Array.from({ length: 500 }, (_, k) => rec(0x401a, 1, le(['u32', 0], ['i32', 2], ['f32', 0], ['f32', 0], ['f32', 2], ['f32', 1], ['f32', k], ['f32', 0], ['f32', 2], ['f32', 1])));
    const stream = cat(rec(0x4001, 1, le(['u32', 0xdbc01002], ['u32', 1], ['u32', 96], ['u32', 96])), rec(0x4008, 0x0500 | 1, image), ...draws, rec(0x4002, 0, new Uint8Array(0)));
    const help = { png: () => new Uint8Array(100).fill(7), base64: (b: Uint8Array) => btoa(String.fromCharCode(...b)), metafile: () => null };
    const got = playEmfPlus([stream], [0, 0, 600, 10], help);
    expect(got.images).toBe(500);
    const svg = got.defs.join('') + got.body.join('');
    expect(svg.split('data:image/png;base64,').length - 1).toBe(1);
  });
});

describe('damaged or hostile OpenDocument spreadsheets (#769, #864)', () => {
  // laid out as the OpenDocument 1.3 standard (OASIS, Part 3) describes: text:s with text:c
  // (6.1.3), table:number-columns-repeated and table:number-rows-repeated (9.1.3, 9.1.12)
  const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"';
  const ods = (tables: string[], auto = '', doctype = ''): Uint8Array => {
    const content = `<?xml version="1.0" encoding="UTF-8"?>${doctype}<office:document-content ${NS}><office:automatic-styles>${auto}</office:automatic-styles><office:body><office:spreadsheet>${tables.map((rows, i) => `<table:table table:name="Sheet${i + 1}"><table:table-column/>${rows}</table:table>`).join('')}</office:spreadsheet></office:body></office:document-content>`;
    return zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.spreadsheet'), 'content.xml': strToU8(content) });
  };
  const text = (p: string) => `<table:table-row><table:table-cell office:value-type="string"><text:p>${p}</text:p></table:table-cell></table:table-row>`;
  it('a huge or negative run of spaces opens, held to what a cell holds', () => {
    const s = readOds(ods([text('a<text:s text:c="500000000"/>b') + text('a<text:s text:c="-1"/>b')])).book.sheets[0];
    // (the spaces stop at 32,767 characters; the b after them is the file's own text)
    expect(s.cell(0, 0)!.input!.length).toBe(32768);
    expect(s.cell(1, 0)?.input).toBe('a b');
    // (the room is the cell's, shared by its paragraphs and spans)
    const many = '<table:table-row><table:table-cell office:value-type="string">' + '<text:p><text:span><text:s text:c="32767"/></text:span><text:s text:c="32767"/></text:p>'.repeat(50) + '</table:table-cell></table:table-row>';
    expect(readOds(ods([many])).book.sheets[0].cell(0, 0)!.input!.replace(/\n/g, '').length).toBeLessThanOrEqual(32767);
  });
  it('values repeated across 16,384 columns in rows not repeated count against the repeat budget', () => {
    const row = '<table:table-row><table:table-cell office:value-type="float" office:value="1" table:number-columns-repeated="16384"/></table:table-row>';
    const got = readOds(ods([row.repeat(200)]));
    const s = got.book.sheets[0];
    expect(s.cell(0, 16383)?.input).toBe('1');
    expect(s.cell(199, 16383)).toBeUndefined();
    expect(got.warnings.join(' ')).toMatch(/repeated cells of values were left out/);
  }, 15_000); // (up to 2.5 s on a slow Checks machine, near the 5 s default; kept at 15 s, as the limit is this test's only check that the work stays bounded)
  it('and in rows the file repeats, however few times', () => {
    const row = '<table:table-row table:number-rows-repeated="2"><table:table-cell office:value-type="float" office:value="1" table:number-columns-repeated="16384"/></table:table-row>';
    const s = readOds(ods([row.repeat(130)])).book.sheets[0];
    expect(s.cell(0, 16383)?.input).toBe('1');
    expect(s.cell(259, 16383)).toBeUndefined();
  }, 60000);
  it('and cells with a look alone, repeated across the columns', () => {
    const auto = '<style:style style:name="ce1" style:family="table-cell"><style:table-cell-properties fo:background-color="#ff0000"/></style:style>';
    const cells = '<table:table-cell table:style-name="ce1" table:number-columns-repeated="256"/>'.repeat(16);
    const s = readOds(ods([`<table:table-row>${cells}</table:table-row>`.repeat(600)], auto)).book.sheets[0];
    expect(s.cell(0, 4095)?.style).toBeDefined();
    expect(s.cell(599, 4095)).toBeUndefined();
  }, 60000);
  it('heights on runs of empty rows in sheet after sheet count against it too', () => {
    const auto = '<style:style style:name="ro2" style:family="table-row"><style:table-row-properties style:row-height="40pt" style:use-optimal-row-height="false"/></style:style>';
    const sheet = '<table:table-row table:style-name="ro2" table:number-rows-repeated="1000000"><table:table-cell/></table:table-row>' + text('end');
    const book = readOds(ods([sheet, sheet, sheet], auto)).book;
    const set = book.sheets.reduce((n, s) => n + s.rowHeights.size, 0);
    expect(set).toBeLessThanOrEqual(2_000_010);
    expect(readOds(ods([sheet, sheet, sheet], auto)).warnings.join(' ')).toMatch(/Heights or hiding on [\d,]+ empty rows were left out/);
  }, 120000);
  it('one whose content declares entities is refused (#762)', () => {
    expect(() => readOds(ods([text('&e;')], '', '<!DOCTYPE office:document-content [<!ENTITY e "x">]>'))).toThrow();
  });
});

describe('XML chemistry files and OpenDocument text declaring entities (#727, #762)', () => {
  const dt = '<?xml version="1.0"?><!DOCTYPE cml [<!ENTITY e "Cl">]>';
  it('a .cml or .mrv file is refused, not read with its entities expanded', () => {
    expect(readCmlFile(`${dt}<cml><molecule id="m1"><atomArray><atom id="a1" elementType="C" x2="0" y2="0"/><atom id="a2" elementType="&e;" x2="1" y2="0"/></atomArray><bondArray><bond atomRefs2="a1 a2" order="1"/></bondArray></molecule></cml>`)).toBeNull();
    expect(readMrv(`${dt}<cml><MDocument><MChemicalStruct><molecule><atomArray><atom id="a1" elementType="&e;" x2="0" y2="0"/></atomArray></molecule></MChemicalStruct></MDocument></cml>`)).toBeNull();
  });
  it('an .odt file is refused', () => {
    const ns = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
    const content = `<?xml version="1.0"?><!DOCTYPE office:document-content [<!ENTITY e "x">]><office:document-content ${ns}><office:body><office:text><text:p>&e;</text:p></office:text></office:body></office:document-content>`;
    expect(() => readOdt(zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.text'), 'content.xml': strToU8(content) }))).toThrow();
  });
});

describe('a pasted ragged table (#747)', () => {
  it('is held to the cell limit counted as the table pads it, from HTML and from tab-separated text', () => {
    const wide = Array.from({ length: 1000 }, () => '<td>x</td>').join('');
    const html = `<table><tr>${wide}</tr>${'<tr><td>y</td></tr>'.repeat(5000)}</table>`;
    const fromHtml = parseHtmlTable(html)!;
    const width = (rows: { length: number }[]) => rows.reduce((n, r) => Math.max(n, r.length), 0);
    expect(fromHtml.length * width(fromHtml)).toBeLessThanOrEqual(100_000);
    const text = `${Array(1000).fill('x').join('\t')}\n${'y\n'.repeat(5000)}`;
    const fromText = parseTextTable(text)!;
    expect(fromText.length * width(fromText)).toBeLessThanOrEqual(100_000);
    expect(fromText[0].length).toBe(1000);
  });
});

describe('damaged or hostile Excel files (#777, #778)', () => {
  const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  /** An .xlsx of one sheet, laid out as ECMA-376 Part 1 (18.3.1) describes. */
  const excelFile = (sheet: string): Uint8Array => {
    const pkg = new Package();
    pkg.relate('', REL.officeDocument, 'xl/workbook.xml');
    pkg.add('xl/workbook.xml', `<workbook xmlns="${MAIN}" xmlns:r="${RNS}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml');
    pkg.relate('xl/workbook.xml', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet', 'worksheets/sheet1.xml');
    pkg.add('xl/worksheets/sheet1.xml', `<worksheet xmlns="${MAIN}" xmlns:r="${RNS}">${sheet}</worksheet>`);
    return pkg.build();
  };
  it('a link on the whole sheet of a sparse one links no more than 250,000 cells', async () => {
    // (one cell at row 2000, column 500, so "the last cell in use" spans a million cells)
    const s = (await readXlsx(excelFile('<sheetData><row r="2000"><c r="SF2000"><v>1</v></c></row></sheetData><hyperlinks><hyperlink ref="A1:XFD1048576" location="Data!A1"/></hyperlinks>'))).book.sheets[0];
    expect(s.cell(0, 0)?.link).toBe('#Data!A1');
    expect(s.cell(1999, 499)?.link).toBeUndefined();
  }, 60000);
  it('a sheet part declaring entities is never read with them expanded', async () => {
    const pkg = new Package();
    pkg.relate('', REL.officeDocument, 'xl/workbook.xml');
    pkg.add('xl/workbook.xml', `<workbook xmlns="${MAIN}" xmlns:r="${RNS}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml');
    pkg.relate('xl/workbook.xml', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet', 'worksheets/sheet1.xml');
    pkg.add('xl/worksheets/sheet1.xml', `<!DOCTYPE worksheet [<!ENTITY e "EXPANDED">]><worksheet xmlns="${MAIN}"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>&e;</t></is></c></row></sheetData></worksheet>`);
    const a1 = await readXlsx(pkg.build()).then((g) => g.book.sheets[0]?.cell(0, 0)?.input ?? '', () => 'refused');
    expect(a1).not.toContain('EXPANDED');
  });
  it('a row numbered past the end of the sheet on a sheet of hidden rows is left out', async () => {
    const got = await readXlsx(excelFile('<sheetFormatPr defaultRowHeight="15" zeroHeight="1"/><sheetData><row r="1"><c r="A1"><v>1</v></c></row><row r="2000000"><c r="A2000000"><v>2</v></c></row></sheetData>'));
    const s = got.book.sheets[0];
    expect(s.hiddenRows.size).toBe(0);
    expect(s.cell(0, 0)?.input).toBe('1');
  }, 60000);
});

describe('XML that declares entities, inside a drawing or an SI import (#850)', () => {
  const bomb = '<!DOCTYPE graphic [<!ENTITY e "EXPANDED">]><graphic id="9" GraphicType="Line" BoundingBox="0 0 10 10"><t>&e;</t></graphic>';
  it('a kept CDXML object holding it is not written out expanded', () => {
    const d = new Doc();
    d.bulk(() => { d.addAtom(0, 0, 6); });
    d.kept = [{ xml: bomb, refs: {} }];
    expect(writeCdxml(d)).not.toContain('EXPANDED');
  });
  it('the SI importer reads a CDXML file holding it as no drawing', () => {
    const file = `<?xml version="1.0"?><!-- <!DOCTYPE x> --><!DOCTYPE CDXML [<!ENTITY e "EXPANDED">]><CDXML><page><t><s>&e;</s></t></page></CDXML>`;
    expect(drawingLabels(file).join(' ')).not.toContain('EXPANDED');
  });
});

describe('a damaged hash spacing or pattern size (#850)', () => {
  it('fills a thin shape with no more than about 200,000 dots', () => {
    // (1000 long and 2e-9 high: before, its area counted as nothing, so a 0.001 gap made a million dots)
    const strip = [[{ x: 0, y: -1e-9 }, { x: 1000, y: -1e-9 }, { x: 1000, y: 1e-9 }, { x: 0, y: 1e-9 }]];
    expect(dotCentres(strip, 0.001).length).toBeLessThanOrEqual(220000);
    expect(dotCentres(strip.map((p) => p.map((q) => ({ x: q.x, y: q.y * 1e9 }))), 1e-13).length).toBeLessThanOrEqual(220000);
  });
  it('dashes a line into no more than about 100,000 pieces', () => {
    const line = [{ k: 'M' as const, x: 0, y: 0 }, { k: 'L' as const, x: 1, y: 0 }];
    expect(dashed(line, [1e-6, 1e-6]).length).toBeLessThanOrEqual(220000);
    expect(dashed(line, [1e-13, 1e-13]).length).toBeLessThanOrEqual(220000);
    // (an ordinary pattern is cut as before)
    expect(dashed(line, [0.25, 0.25]).length).toBe(4);
  });
  it('a CDXML arrow or shape dashed at 1e-13 reads at 0.1 pt', () => {
    const file = '<?xml version="1.0"?><CDXML><page><arrow id="1" Head3D="10 0 0" Tail3D="0 0 0" LineType="Dashed" HashSpacing="1e-13"/></page></CDXML>';
    const a = [...readCdxml(file).doc.arrows.values()][0];
    expect(a?.hashSpacing).toBeGreaterThanOrEqual(0.1);
  });
});

describe('a damaged .doc table (#854)', () => {
  it('is no wider than Word\'s 63 columns, and a damaged cell count reads no further than its sprm', () => {
    // (sprmPFInTable 0x2416, sprmPFTtp 0x2417, sprmTDefTable 0xD608: [MS-DOC] 2.6.2 and 2.6.3)
    const inTable = sprm(0x2416, 1);
    // a row end saying 200 cells, with the edges of only 2
    const rowEnd = [...sprm(0x2416, 1), ...sprm(0x2417, 1), ...sprm(0xd608, 8, 0, 200, 0, 0, 0x08, 0x07, 0x10, 0x0e)];
    const wide = Array.from({ length: 100 }, (_, k) => ({ text: `${k}\x07`, pap: inTable }));
    const got = readDoc(makeDoc([...wide, { text: '\x07', pap: rowEnd }, { text: 'a\x07', pap: inTable }, { text: '\x07', pap: rowEnd }]));
    const tb = Object.values(got.doc.objects).find((o) => o.kind === 'table');
    expect(tb?.kind === 'table' && tb.table.cols.length).toBe(63);
    expect(tb?.kind === 'table' && tb.table.cols.every((w) => Number.isFinite(w))).toBe(true);
    expect(got.warnings.join(' ')).toMatch(/63 columns/);
  });
  it('a damaged cell count on a table definition followed by other sprms reads none of theirs as cell edges', () => {
    const inTable = sprm(0x2416, 1);
    // 200 cells said, the edges of 2 given (0, 1800 and 3600 twips), then sprmPOutLvl and sprmPIlvl
    const rowEnd = [...sprm(0x2416, 1), ...sprm(0x2417, 1), ...sprm(0xd608, 8, 0, 200, 0, 0, 0x08, 0x07, 0x10, 0x0e), ...sprm(0x2640, 0x7f), ...sprm(0x260a, 0x7f)];
    const got = readDoc(makeDoc([{ text: 'a\x07', pap: inTable }, { text: 'b\x07', pap: inTable }, { text: '\x07', pap: rowEnd }]));
    const tb = Object.values(got.doc.objects).find((o) => o.kind === 'table');
    expect(tb?.kind === 'table' && tb.table.cols.length).toBe(2);
  });
});

// Findings of the outside review of PR #1085.
describe('outside review of batch #805: OpenDocument spreadsheets', () => {
  // laid out as the OpenDocument 1.3 standard (OASIS, Part 3) describes (9.1.3, 9.1.12; text:s, 6.1.3)
  const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"';
  const ods = (rows: string, auto = ''): Uint8Array => zipSync({
    mimetype: strToU8('application/vnd.oasis.opendocument.spreadsheet'),
    'content.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:automatic-styles>${auto}</office:automatic-styles><office:body><office:spreadsheet><table:table table:name="Sheet1"><table:table-column/>${rows}</table:table></office:spreadsheet></office:body></office:document-content>`),
  });
  const num = (v: number, cn = 1) => `<table:table-cell office:value-type="float" office:value="${v}" table:number-columns-repeated="${cn}"/>`;
  it('a negative column repeat counts as one cell, and can\'t cancel another in the repeat budget', () => {
    const row = `<table:table-row table:number-rows-repeated="200">${num(1, 16384)}${num(2, -16384)}</table:table-row>`;
    const got = readOds(ods(row));
    const s = got.book.sheets[0];
    expect(s.cell(0, 16383)?.input).toBe('1');
    expect(s.cell(199, 0)).toBeUndefined();
    expect(got.warnings.join(' ')).toMatch(/values the file repeats are read up to 2,000,000 cells in all/);
  }, 60000);
  it('empty text cells repeated across the columns use none of the budget', () => {
    const blank = '<table:table-row><table:table-cell office:value-type="string" table:number-columns-repeated="16384"><text:p></text:p></table:table-cell></table:table-row>';
    const s = readOds(ods(blank.repeat(130) + `<table:table-row>${num(7, 3)}</table:table-row>`)).book.sheets[0];
    expect(s.cell(130, 2)?.input).toBe('7');
  }, 60000);
  it('says when a run of spaces was shortened to fit a cell', () => {
    const got = readOds(ods('<table:table-row><table:table-cell office:value-type="string"><text:p>a<text:s text:c="99999"/>b</text:p></table:table-cell></table:table-row>'));
    expect(got.warnings.join(' ')).toMatch(/run of spaces was shortened/);
  });
  it('says cells with formatting only were left out in those words, and says nothing of a hidden tail kept as the sheet\'s setting', () => {
    const auto = '<style:style style:name="ce1" style:family="table-cell"><style:table-cell-properties fo:background-color="#ff0000"/></style:style>';
    const looks = `<table:table-row>${'<table:table-cell table:style-name="ce1" table:number-columns-repeated="256"/>'.repeat(16)}</table:table-row>`.repeat(600);
    const tail = '<table:table-row table:visibility="collapse" table:number-rows-repeated="1000000"><table:table-cell/></table:table-row>';
    const w = readOds(ods(looks + tail, auto)).warnings.join(' ');
    expect(w).toMatch(/cells with formatting only were left out/);
    expect(w).not.toMatch(/of values/);
    // (formatting alone has a budget of its own, apart from the values')
    expect(w).toMatch(/formatting alone that the file repeats is read up to 2,000,000 cells in all, besides the cells with values/);
    expect(w).not.toMatch(/Heights or hiding/);
  }, 60000);
  it('says rows with formatting only were left out in those words, not as rows of values', () => {
    const auto = '<style:style style:name="ce1" style:family="table-cell"><style:table-cell-properties fo:background-color="#ff0000"/></style:style>';
    const row = `<table:table-row table:number-rows-repeated="1000">${'<table:table-cell table:style-name="ce1" table:number-columns-repeated="256"/>'.repeat(16)}</table:table-row>`;
    const w = readOds(ods(row, auto)).warnings.join(' ');
    expect(w).toMatch(/repeated rows with formatting only \([\d,]+ cells\) were left out/);
    expect(w).not.toMatch(/of values/);
  }, 60000);
  it('rows with formatting only don\'t use up the room for repeated rows of values after them', () => {
    const auto = '<style:style style:name="ce1" style:family="table-cell"><style:table-cell-properties fo:background-color="#ff0000"/></style:style>';
    // eight runs of 1,000 rows of 250 formatted empty cells (2,000,000 cells of formatting only), then
    // a run of 1,000 rows of two numbers
    const looks = `<table:table-row table:number-rows-repeated="1000"><table:table-cell table:style-name="ce1" table:number-columns-repeated="250"/></table:table-row>`.repeat(8);
    const values = `<table:table-row table:number-rows-repeated="1000">${num(1)}${num(2)}</table:table-row>`;
    const got = readOds(ods(looks + values, auto));
    const s = got.book.sheets[0];
    expect(s.cell(8000, 1)?.input).toBe('2');
    expect(s.cell(8999, 1)?.input).toBe('2');
    expect(got.warnings.join(' ')).not.toMatch(/of values/);
    // (the looks themselves are all kept: 2,000,000 cells, the most the looks may take)
    expect(s.styleAt(7999, 249)?.fill).toBeTruthy();
  }, 60000);
  it('a repeated row of values is counted once against the room for values when the room for formatting alone has run out', () => {
    const auto = '<style:style style:name="ce1" style:family="table-cell"><style:table-cell-properties fo:background-color="#ff0000"/></style:style>';
    // 600 rows of 16 runs of 256 formatted empty cells: more than the 2,000,000 cells of formatting alone
    const looks = `<table:table-row>${'<table:table-cell table:style-name="ce1" table:number-columns-repeated="256"/>'.repeat(16)}</table:table-row>`.repeat(600);
    // a row repeated twice: 1,000 numbers and two formatted empty cells (2,000 cells of values)
    const twice = `<table:table-row table:number-rows-repeated="2">${num(1, 1000)}<table:table-cell table:style-name="ce1" table:number-columns-repeated="2"/></table:table-row>`;
    // then 999,000 rows of two numbers: the 1,998,000 cells of values left
    const rest = `<table:table-row table:number-rows-repeated="999000">${num(2, 2)}</table:table-row>`;
    const got = readOds(ods(looks + twice + rest, auto));
    const s = got.book.sheets[0];
    expect(s.cell(601, 999)?.input).toBe('1');
    expect(s.cell(602 + 998999, 1)?.input).toBe('2');
    expect(got.warnings.join(' ')).not.toMatch(/of values/);
  }, 120000);
  it('a damaged merge span stays inside the sheet, and a negative column repeat in the column list moves no column back', () => {
    const cols = '<table:table-column table:number-columns-repeated="-5"/><table:table-column table:visibility="collapse"/>';
    const row = '<table:table-row><table:table-cell table:number-columns-spanned="1e400" table:number-rows-spanned="2.5" office:value-type="float" office:value="1"/></table:table-row>';
    const s = readOds(ods(cols + row)).book.sheets[0];
    const m = s.merges[0];
    expect(m.c2).toBeLessThan(16384);
    expect(m.r2).toBe(1);
    expect(s.hiddenCols.has(2)).toBe(true);
  });
  it('an empty text cell with a look of its own keeps it, however long its run', () => {
    const auto = '<style:style style:name="ce1" style:family="table-cell"><style:table-cell-properties fo:background-color="#ff0000"/></style:style>';
    const row = '<table:table-row><table:table-cell table:style-name="ce1" office:value-type="string" table:number-columns-repeated="300"><text:p></text:p></table:table-cell><table:table-cell office:value-type="float" office:value="1"/></table:table-row>';
    const s = readOds(ods(row, auto)).book.sheets[0];
    expect(s.cell(0, 299)?.style).toBeDefined();
  });
});

describe('outside review of batch #805: molfiles, tables, Excel and XML', () => {
  /** Three carbons (propane, PubChem CID 6334) with `counts` and `bonds` as written. */
  const propane = (counts: string, bonds: string[]) => [
    '', '  test', '', `${counts}  0  0  0  0  0  0  0  0999 V2000`,
    ...[0, 1, 2].map((i) => `${(i * 1.3).toFixed(4).padStart(10)}${(i % 2 ? 0.75 : 0).toFixed(4).padStart(10)}    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0`),
    ...bonds, 'M  END',
  ].join('\n');
  it('a damaged bond count reads the bonds after one naming an atom past the count', () => {
    const m = readMolfile(propane('  32x', ['  1  4  1  0', '  1  2  1  0', '  2  3  1  0']));
    expect(m?.bonds.length).toBe(2);
  });
  it('with a damaged bond count, an atom count that isn\'t a whole number isn\'t read, and the SI check names the atom count', () => {
    expect(readMolfile(propane('2.52x', ['  1  2  1  0', '  2  3  1  0']))).toBeNull();
    expect(molfileProblems(propane(' 2x2x', ['  1  2  1  0']))[0]).toMatch(/atom count/);
  });
  it('a damaged record in an SD file is read without scanning the records after it', () => {
    const rec = propane('  3??', ['  1  2  1  0', '  2  3  1  0']) + '\n$$$$\n';
    const lines = rec.repeat(3000).split('\n');
    const t = performance.now();
    let at = 0, n = 0;
    const step = rec.split('\n').length - 1;
    for (; at < lines.length - 1; at += step) { if (v2000Lines(lines, at)) n++; }
    expect(n).toBe(3000);
    expect(performance.now() - t).toBeLessThan(2000);
  }, 60000);
  it('a record with a huge atom count and no M  END reads its atoms only up to the record\'s end', () => {
    // "1e8" in the atom count's three columns, and the record's "M  END" missing
    const rec = propane('1e8??', ['  1  2  1  0', '  2  3  1  0']).replace(/\nM {2}END\s*$/, '') + '\n$$$$\n';
    const lines = rec.repeat(50).split('\n');
    const got = v2000Lines(lines, 0);
    expect(got && got.atoms.length).toBeLessThan(rec.split('\n').length);
  });
  it('is pasted as a molfile with a damaged bond count', () => {
    expect(hasMolfile(propane('  32x', ['  1  2  1  0', '  2  3  1  0']))).toBe(true);
    // with no bond lines, which can't stand in for the counts line
    expect(hasMolfile(propane('  30x', []))).toBe(true);
  });
  it('a pasted table with one wide row late in it keeps the narrow rows before it', () => {
    const text = `${'a\tb\n'.repeat(99)}${Array(2000).fill('w').join('\t')}\n`;
    expect(parseTextTable(text)!.length).toBe(99);
  });
  it('a pasted table that loses rows to the cell limit says how many, from tab-separated text and from a web page', () => {
    const text = `${'a\tb\n'.repeat(99)}${Array(2000).fill('w').join('\t')}\n`;
    const fromText = parseTextTable(text)!;
    expect(rowsLeftOut(fromText)).toBe(1);
    expect(rowsLeftOutNote(fromText)).toMatch(/^1 row of the copied table was left out: a pasted table holds up to 100,000 cells\.$/);
    const html = `<table>${'<tr><td>a</td><td>b</td></tr>'.repeat(99)}<tr>${'<td>w</td>'.repeat(2000)}</tr><tr><td>c</td><td>d</td></tr></table>`;
    const fromHtml = parseHtmlTable(html)!;
    expect(fromHtml.length).toBe(99);
    expect(rowsLeftOut(fromHtml)).toBe(2);
    expect(rowsLeftOut(parseTextTable('a\tb\nc\td\n')!)).toBe(0);
  }, 60000);
  const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const excelFile = (sheet: string): Uint8Array => {
    const pkg = new Package();
    pkg.relate('', REL.officeDocument, 'xl/workbook.xml');
    pkg.add('xl/workbook.xml', `<workbook xmlns="${MAIN}" xmlns:r="${RNS}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml');
    pkg.relate('xl/workbook.xml', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet', 'worksheets/sheet1.xml');
    pkg.add('xl/worksheets/sheet1.xml', `<worksheet xmlns="${MAIN}" xmlns:r="${RNS}">${sheet}</worksheet>`);
    return pkg.build();
  };
  it('an Excel row with no number after one past the end of the sheet doesn\'t go back up the sheet', async () => {
    const s = (await readXlsx(excelFile('<sheetData><row r="1"><c r="A1"><v>1</v></c></row><row r="1048577"><c><v>2</v></c></row><row><c><v>3</v></c></row></sheetData>'))).book.sheets[0];
    expect(s.cell(1, 0)).toBeUndefined();
  });
  it('a processing instruction or an unclosed comment can\'t hide a DOCTYPE from the cut', () => {
    // the parser ends the instruction at "?>", so the DOCTYPE after it is read: it must be cut
    expect(withoutDoctype('<?x <!-- ?><!DOCTYPE a [<!ENTITY e "BOOM">]><a>&e;</a>')).toBe('<?x <!-- ?><a>&e;</a>');
    expect(() => withoutDoctype('<!-- <!DOCTYPE a [<!ENTITY e "BOOM">]><a>&e;</a>')).toThrow();
    expect(() => withoutDoctype('<?x <!DOCTYPE a [<!ENTITY e "BOOM">]><a>&e;</a>')).toThrow();
    const doc = parseNoDoctype('<?x <!-- ?><!DOCTYPE a [<!ENTITY e "BOOM">]><a>&e;</a>');
    expect(doc.documentElement?.textContent ?? '').not.toContain('BOOM');
  });
  it('a DOCTYPE or ENTITY written inside a comment or CDATA section is text, kept as it is', () => {
    const t = '<a><![CDATA[write <!DOCTYPE demo> and <!ENTITY here]]><!-- <!DOCTYPE x> --></a>';
    expect(withoutDoctype(t)).toBe(t);
    expect(withoutDoctype('<!DOCTYPE a [<!ENTITY e "x">]><a/>')).toBe('<a/>');
  });
});
