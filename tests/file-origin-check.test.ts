// @vitest-environment jsdom
//
// The file origin check (scripts/file-origin-check.mjs): a drawing, Office file, molfile, PDF or
// metafile that names a commercial program as its maker is found, on its own or packed inside
// another file; one of ours, or one that names no program, is not.
import { describe, expect, it } from 'vitest';
import { deflateSync, gzipSync } from 'node:zlib';
import { strToU8, zipSync } from 'fflate';
import { cdxCreators, isRead, originProblems } from '../scripts/file-origin-check.mjs';
import { Doc } from '../src/model';
import { cdxmlToCdx } from '../src/io/cdx';
import { writeCdxml } from '../src/io/cdxml-write';
import { writeMrvFile } from '../src/io/chem-formats';
import { writePdf } from '../src/io/pdf';
import { PDF_FILE_NAME, pngWithDrawing, svgWithDrawing } from '../src/io/picture-drawing';
import { itemsToEmf, withDrawing } from '../src/render/emf';

const made = (bytes: Uint8Array, name: string): string[] => originProblems(bytes, name);
// (named in pieces: nothing here is a file one of these programs made)
const DRAW = ['Chem', 'Draw'].join(''), WORD = ['Microsoft', 'Office', 'Word'].join(' ');
const cdxml = (by: string | null) => `<?xml version="1.0"?><CDXML${by === null ? '' : ` CreationProgram="${by}"`}><page/></CDXML>`;

/** A small CDX: the header, the document and its CreationProgram, with other properties before it. */
function cdx(by: string, long = false): Uint8Array {
  const u16 = (v: number) => [v & 255, v >> 8];
  const text = [...u16(1), ...Array(10).fill(0), ...Buffer.from(by, 'latin1')];
  const len = long ? [0xff, 0xff, ...u16(text.length), 0, 0] : u16(text.length);
  return Uint8Array.from([...Buffer.from('VjCD0100'), 4, 3, 2, 1, ...Array(10).fill(0), 0, 0x80, 1, 0, 0, 0,
    ...u16(0x0205), ...u16(4), 9, 9, 9, 9, ...u16(0x0003), ...len, ...text, 1, 0x80, 2, 0, 0, 0, 0, 0, 0, 0]);
}

describe('file origin check', () => {
  it('finds a CDXML file by its CreationProgram, in either kind of quotes and either encoding', () => {
    expect(made(strToU8(cdxml(`${DRAW} 20.1.1.125`)), 'a.cdxml')).toEqual([`a.cdxml: made by "${DRAW} 20.1.1.125" (CreationProgram)`]);
    expect(made(strToU8(cdxml('x').replace('"x"', `'${DRAW} JS 2.0'`)), 'a.cdxml')).toHaveLength(1);
    expect(made(Uint8Array.from([0xff, 0xfe, ...Buffer.from(cdxml(`${DRAW} 20.1`), 'utf16le')]), 'a.cdxml')).toHaveLength(1);
    expect(made(strToU8(cdxml('Chemweave')), 'a.cdxml')).toEqual([]);
    expect(made(strToU8(cdxml(null)), 'a.cdxml')).toEqual([]);
  });

  it('finds a CDX file by its CreationProgram property', () => {
    for (const long of [false, true]) {
      expect(cdxCreators(cdx(`${DRAW} Pro`, long))).toEqual([`${DRAW} Pro`]);
      expect(made(cdx(`${DRAW} Pro`, long), 'a.cdx')).toEqual([`a.cdx: made by "${DRAW} Pro" (CreationProgram)`]);
    }
    expect(made(cdx('Chemweave'), 'a.cdx')).toEqual([]);
    // cut short anywhere, it ends quietly
    const whole = cdx(`${DRAW} Pro`, true);
    for (let n = 0; n < whole.length; n++) expect(() => made(whole.subarray(0, n), 'a.cdx')).not.toThrow();
  });

  it('passes a CDX file of ours', () => {
    const doc = new Doc();
    doc.edit('Draw', () => { doc.addBond(doc.addAtom(0, 0).id, doc.addAtom(14, 0).id); });
    const bytes = cdxmlToCdx(writeCdxml(doc));
    expect(cdxCreators(bytes)).toEqual(['Chemweave']);
    expect(made(bytes, 'a.cdx')).toEqual([]);
  });

  it('finds an Office file by its Application, and a drawing embedded in one of ours', () => {
    const app = (by: string) => strToU8(`<Properties><Application>${by}</Application></Properties>`);
    expect(made(zipSync({ 'docProps/app.xml': app(WORD) }), 'a.docx')).toEqual([`a.docx!docProps/app.xml: made by "${WORD}" (Application)`]);
    const object = Uint8Array.from([...Array(2112).fill(0), ...cdx(`${DRAW} 20.1`)]);
    const ours = { 'docProps/app.xml': app('Chemweave'), 'word/document.xml': strToU8(`<o:OLEObject ProgID="${DRAW}.Document.6.0"/>`) };
    expect(made(zipSync({ ...ours, 'word/embeddings/oleObject1.bin': object }), 'a.docx')[0]).toContain('a.docx!word/embeddings/oleObject1.bin: made by');
    expect(made(zipSync(ours), 'a.docx')).toEqual([]);
    // a file in a file
    expect(made(zipSync({ 'si/a.docx': zipSync({ 'docProps/app.xml': app(WORD) }) }), 'a.chemsi')).toHaveLength(1);
  });

  it('leaves the name an object is opened with alone, and finds a program with its version in a metafile', () => {
    expect(made(strToU8(`\0\0${DRAW}.Document.6.0\0`), 'o.bin')).toEqual([]);
    for (const shift of [0, 1]) expect(made(Uint8Array.from([...Array(shift).fill(0), ...Buffer.from(`${DRAW} Professional 20.1\0Drawing`, 'utf16le')]), 'p.emf')).toHaveLength(1);
  });

  it('finds an old Excel file by the application in its properties, not one LibreOffice wrote', () => {
    const EXCEL = WORD.replace('Office Word', 'Excel');
    expect(made(strToU8(`\x1e\0\0\0\x10\0\0\0${EXCEL}\0\0`), 'a.xls')).toHaveLength(1);
    expect(made(strToU8(`\0${EXCEL} 2003 Worksheet\0`), 'a.xls')).toHaveLength(1);
    // the type LibreOffice gives an .xls file (its CompObj stream)
    expect(made(strToU8(`\0${EXCEL} 97-Tabelle\0\x06\0\0\0Biff8\0`), 'a.xls')).toEqual([]);
  });

  it('reads the program on each record of an SD or reaction file, and no other line', () => {
    const rec = (by: string, note = '') => `drug\n  ${by}\n\n  0  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n${note}$$$$\n`;
    const plain = 'RDKit          2D';
    // (the header lines as these programs' formats describe them: initials, program, date)
    for (const by of ['Mrv2211 01012600002D', '-ISIS-  01012600002D', 'ACCLDraw01012600002D', 'SMMXDraw01012600002D', 'ACD/Labs01012600002D']) {
      expect(made(strToU8(rec(plain) + rec(by)), 'a.sdf'), by).toHaveLength(1);
      expect(made(strToU8(`$RXN\n\n  ${by}\n\n  1  1\n$MOL\n${rec(plain)}`), 'a.rxn'), by).toHaveLength(1);
    }
    expect(made(strToU8(rec(plain, '> <note>\nshown in the keynote lecture, drawn in Marvin\n\n')), 'a.sdf')).toEqual([]);
    expect(made(strToU8('<cml version="ChemAxon file format v20"><MDocument/></cml>'), 'a.mrv')).toHaveLength(1);
  });

  it('reads a PDF\'s maker however it is written', () => {
    const by = ['Adobe', 'InDesign 19.0 (Macintosh)'].join(' '), pdf = (s: string) => strToU8(`%PDF-1.7\n${s}`, true);
    const utf16 = `FEFF${[...by].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('')}`;
    for (const s of [`<</Creator (${by})>>`, `<</Creator <${utf16}>>>`, `<</Creator (${by.replace('19.0', '19\\0560').replace('A', '\\101')})>>`,
      `<</Creator 7 0 R>>\n7 0 obj\n(${by})\nendobj`, `<xmp:CreatorTool>${by}</xmp:CreatorTool>`]) expect(made(pdf(s), 'a.pdf'), s).toHaveLength(1);
    const packed = deflateSync(Buffer.from(`<</Producer (${by})>>`));
    expect(made(Uint8Array.from([...pdf('1 0 obj <</Type/ObjStm>>stream\n'), ...packed, ...strToU8('\nendstream')]), 'a.pdf')).toHaveLength(1);
    expect(made(strToU8(`%!PS-Adobe-3.0 EPSF-3.0\n%%Creator: ${by}\n`), 'a.eps')).toHaveLength(1);
    // words on the page are not a maker
    expect(made(pdf(`BT (${WORD} 2016 Help) Tj ET`), 'a.pdf')).toEqual([]);
  });

  it('reads a zipped metafile, a PNG\'s text, big-endian text and a file kept whole in an object', () => {
    const by = `${DRAW} 20.1`;
    expect(made(gzipSync(Buffer.from(by, 'utf16le')), 'a.emz')).toHaveLength(1);
    const body = Buffer.from(`Software\0${by}`, 'latin1');
    expect(made(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, body.length, ...Buffer.from('tEXt'), ...body, 0, 0, 0, 0]), 'a.png')).toHaveLength(1);
    expect(made(Uint8Array.from([0xfe, 0xff, ...Buffer.from(cdxml(by), 'utf16le').swap16()]), 'a.cdxml')).toHaveLength(1);
    const inner = zipSync({ 'docProps/app.xml': strToU8(`<Properties><Application>${WORD}</Application></Properties>`) });
    expect(made(Uint8Array.from([1, 2, 3, ...inner]), 'oleObject1.bin')).toHaveLength(1);
  });

  it('reads a name with letters written as numbers, and drawings kept as JSON text in a project', () => {
    expect(made(strToU8(cdxml(DRAW.replace('D', '&#68;'))), 'a.cdxml')).toHaveLength(1);
    expect(made(zipSync({ 'project.json': strToU8(JSON.stringify({ drawing: cdxml(DRAW) })) }), 'a.chemsi')).toHaveLength(1);
    expect(made(zipSync({ 'docProps/app.xml': strToU8(`<Properties><Application xml:space="preserve">${WORD}</Application></Properties>`) }), 'a.docx')).toHaveLength(1);
  });

  it('passes a Marvin file Chemweave wrote, and finds one Marvin wrote', () => {
    const doc = new Doc();
    doc.edit('Draw', () => { doc.addBond(doc.addAtom(0, 0).id, doc.addAtom(14, 0).id); });
    const ours = writeMrvFile(doc).text;
    expect(ours).toContain('ChemAxon file format');
    expect(made(strToU8(ours), 'a.mrv')).toEqual([]);
    expect(made(strToU8(ours.replace(', generated by Chemweave', ', generated by v22.11.0')), 'a.mrv')).toHaveLength(1);
    // as text in a project, and a real one that has our words in another attribute
    expect(made(zipSync({ 'project.json': strToU8(JSON.stringify({ m: ours })) }), 'a.chemsi')).toEqual([]);
    expect(made(strToU8('<cml title="ChemAxon, generated by Chemweave" version="ChemAxon file format v20.20.0, generated by v22.11.0"/>'), 'a.mrv')).toHaveLength(1);
  });

  it('reads the drawing kept inside an exported PNG, SVG, PDF or EMF', async () => {
    const chunk = (type: string, body: Uint8Array | number[]) => [body.length >> 24 & 255, body.length >> 16 & 255, body.length >> 8 & 255, body.length & 255, ...Buffer.from(type), ...body, 0, 0, 0, 0];
    const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], size = chunk('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0]);
    const png = Uint8Array.from([...signature, ...size, ...chunk('IEND', [])]);
    const emf = itemsToEmf([], { x1: 0, y1: 0, x2: 20, y2: 20 });
    const pictures = async (drawing: string): Promise<[string, Uint8Array][]> => [
      ['a.png', pngWithDrawing(png, drawing)],
      ['a.svg', strToU8(svgWithDrawing('<svg xmlns="http://www.w3.org/2000/svg"></svg>', drawing))],
      ['a.emf', withDrawing(emf, drawing)],
      ['a.pdf', await writePdf([{ w: 20, h: 20, items: [], origin: { x: 0, y: 0 } }], { title: 'a', attachments: [{ name: PDF_FILE_NAME, mime: 'application/xml', data: strToU8(drawing) }] })],
    ];
    for (const [name, bytes] of await pictures(cdxml(`${DRAW} 20.1`))) {
      expect(made(bytes, name), name).toEqual([`${name}!inside.cdxml: made by "${DRAW} 20.1" (CreationProgram)`]);
      // and in a file the picture is part of
      expect(made(zipSync({ [`word/media/${name}`]: bytes }), 'a.docx'), name).toHaveLength(1);
    }
    for (const [name, bytes] of await pictures(cdxml('Chemweave'))) expect(made(bytes, name), name).toEqual([]);
    // an SVG kept as text in a project
    const svg = svgWithDrawing('<svg xmlns="http://www.w3.org/2000/svg"></svg>', cdxml(DRAW));
    expect(made(zipSync({ 'project.json': strToU8(JSON.stringify({ picture: svg })) }), 'a.chemsi')).toHaveLength(1);
    // a packed text of a PNG that is no drawing
    const text = [...Buffer.from('Software\0\0', 'latin1'), ...deflateSync(Buffer.from(`${DRAW} 20.1`))];
    expect(made(Uint8Array.from([...signature, ...size, ...chunk('zTXt', text), ...chunk('IEND', [])]), 'a.png')).toHaveLength(1);
    // an Office file attached to a PDF
    const office = zipSync({ 'docProps/app.xml': strToU8(`<Properties><Application>${WORD}</Application></Properties>`) });
    const pdf = await writePdf([{ w: 20, h: 20, items: [], origin: { x: 0, y: 0 } }], { title: 'a', attachments: [{ name: 'a.docx', mime: 'application/zip', data: office }] });
    expect(made(pdf, 'a.pdf')).toHaveLength(1);
    // attached under another type, with none, as a molfile, as an EMF; and text with a name in it is no maker
    const attached = async (mime: string, data: Uint8Array) => made(await writePdf([{ w: 20, h: 20, items: [], origin: { x: 0, y: 0 } }], { title: 'a', attachments: [{ name: 'a', mime, data }] }), 'a.pdf');
    expect(await attached('application/octet-stream', strToU8(cdxml(`${DRAW} 20.1`)))).toHaveLength(1);
    expect(made(strToU8(`%PDF-1.7\n1 0 obj\n<</Length 9>>\nstream\n${cdxml(DRAW)}\nendstream`), 'a.pdf')).toHaveLength(1);
    expect(await attached('chemical/x-mdl-molfile', strToU8('water\n  Mrv2211 01012600002D\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n'))).toHaveLength(1);
    expect(await attached('image/emf', withDrawing(emf, cdxml(DRAW)))).toHaveLength(1);
    expect(await attached('text/csv', strToU8('name,talk\nMarvin,keynote\n'))).toEqual([]);
    // the real writer's text, with blank lines before it, and a drawing kept escaped in a slide's tags
    expect(await attached('application/xml', strToU8(`${'\n'.repeat(20)}${writeCdxml(new Doc())}`))).toEqual([]);
    expect(made(zipSync({ 'ppt/tags/tag1.xml': strToU8(`<p:tag val="${cdxml(DRAW).replace(/</g, '&lt;').replace(/"/g, '&quot;')}"/>`) }), 'a.pptx')).toHaveLength(1);
    // a PDF of large pictures passes
    const page = Buffer.concat([Buffer.from('1 0 obj\n<<>>\nstream\n'), deflateSync(Buffer.alloc(30 << 20)), Buffer.from('\nendstream\n')]);
    expect(made(Buffer.concat([Buffer.from('%PDF-1.7\n'), page, page, page]), 'a.pdf')).toEqual([]);
    // too much packed in one picture is said, not passed over
    const zeros = [...Buffer.from('Comment\0\0', 'latin1'), ...deflateSync(Buffer.alloc(65 << 20))];
    expect(made(Uint8Array.from([...signature, ...size, ...chunk('zTXt', zeros), ...chunk('IEND', [])]), 'a.png')[0]).toContain('too large to be read');
  });

  it('reads damaged pictures quietly and soon', async () => {
    const svg = strToU8(svgWithDrawing('<svg xmlns="http://www.w3.org/2000/svg"></svg>', cdxml(`${DRAW} 20.1`)));
    for (let n = 0; n < svg.length; n += 7) expect(() => made(svg.subarray(0, n), 'a.svg')).not.toThrow();
    const from = performance.now();
    for (const [name, text] of [['a.svg', 'chemweave-drawing" '.repeat(50_000)], ['a.svg', '<d id="chemweave-drawing">AAAA'.repeat(10_000)], ['a.pdf', '/EmbeddedFile>>stream\n'.repeat(50_000)], ['a.emf', 'ChemIllustrator CDXML'.repeat(5_000)], ['a.png', '\x89PNG\r\n\x1a\n' + '\0\0\0\0zTXt\0\0\0\0'.repeat(50_000)]]) expect(made(strToU8(text, true), name)).toEqual([]);
    expect(performance.now() - from).toBeLessThan(5000);
  });

  it('reads pictures written out as hex or as a data: address in a text file', () => {
    const emf = withDrawing(itemsToEmf([], { x1: 0, y1: 0, x2: 20, y2: 20 }), cdxml(`${DRAW} 20.1`)), hex = Buffer.from(emf).toString('hex');
    const wmf = Uint8Array.from([1, 0, 9, 0, 0, 3, ...Array(60).fill(0), ...Buffer.from(`${DRAW} 20.1`, 'latin1')]);
    const rtf = (kind: string, of: string) => strToU8(`{\\rtf1{\\pict\\picw100\\pich200\\${kind} ${of.replace(/(.{100})/g, '$1\r\n')}}}`);
    expect(made(rtf('emfblip', hex), 'a.rtf')).toHaveLength(1);
    expect(made(rtf('wmetafile8', Buffer.from(wmf).toString('hex').toUpperCase()), 'a.rtf')).toHaveLength(1);
    for (const of of [hex, deflateSync(emf).toString('hex')]) expect(made(strToU8(`<CDXML><page><embeddedobject EnhancedMetafile="${of}"/></page></CDXML>`), 'a.cdxml')).toHaveLength(1);
    const data = Buffer.from(emf).toString('base64').replace(/(.{76})/g, '$1&#10;');
    for (const q of ['"', "'"]) expect(made(strToU8(`<svg><image href=${q}data:image/emf;base64,${data}${q}/></svg>`), 'a.svg')).toHaveLength(1);
    // a picture of some MB, and an object
    const large = Buffer.concat([Buffer.from(hex, 'hex'), Buffer.alloc(4 << 20)]).toString('hex');
    expect(made(rtf('emfblip', large), 'a.rtf')).toHaveLength(1);
    const ole = Buffer.concat([Buffer.from([1, 5, 0, 0, 2, 0, 0, 0]), Buffer.alloc(40), cdx(DRAW)]).toString('hex');
    expect(made(strToU8(`{\\rtf1{\\object\\objemb{\\*\\objdata ${ole}}}}`), 'a.rtf')).toHaveLength(1);
    // one of ours, and digits that are no picture
    const ours = withDrawing(itemsToEmf([], { x1: 0, y1: 0, x2: 20, y2: 20 }), cdxml('Chemweave'));
    expect(made(rtf('emfblip', Buffer.from(ours).toString('hex')), 'a.rtf')).toEqual([]);
    expect(made(rtf('emfblip', '0123456789abcdef'.repeat(40)), 'a.rtf')).toEqual([]);
  });

  it('knows a packed metafile, Rich Text, WMF and PostScript file attached to a PDF, and reads one that has the word endstream in it', () => {
    const by = `${DRAW} 20.1`, pdf = (data: Uint8Array, length: string | number = data.length) => Buffer.concat([Buffer.from(`%PDF-1.7\n1 0 obj\n<</Type/EmbeddedFile/Length ${length}>>\nstream\n`), data, Buffer.from('\nendstream\nendobj')]);
    const emf = withDrawing(itemsToEmf([], { x1: 0, y1: 0, x2: 20, y2: 20 }), cdxml(by));
    for (const data of [gzipSync(emf), strToU8(`{\\rtf1{\\*\\generator ${WORD} 16;}}`), deflateSync(Buffer.from(`%!PS-Adobe-3.0\n%%Creator: ${by}\n`)),
      Uint8Array.from([0xd7, 0xcd, 0xc6, 0x9a, ...Array(60).fill(0), ...Buffer.from(by, 'latin1')]), strToU8(`<a>endstream</a>${cdxml(by)}`)]) expect(made(pdf(data), 'a.pdf')).toHaveLength(1);
    // a length kept in another object, or a wrong one
    for (const length of ['7 0 R', 3, 999999]) expect(made(pdf(strToU8(cdxml(by)), length), 'a.pdf')).toHaveLength(1);
    expect(made(gzipSync(strToU8(cdxml(by))), 'a.cdxml.gz')).toHaveLength(1);
    // an attached file too large to read is said
    expect(made(pdf(deflateSync(Buffer.alloc(65 << 20))), 'a.pdf')[0]).toContain('too large to be read');
  });

  it('stops at a limit in a file made to unpack without end, and reads a long run of backslashes soon', () => {
    const from = performance.now();
    expect(made(strToU8(`<svg><metadata id="chemweave-drawing">${'\\'.repeat(300_000)}</metadata></svg>`), 'a.svg')).toEqual([]);
    expect(performance.now() - from).toBeLessThan(2000);
    // each layer holds 20 copies of the one inside it
    const stream = (data: Uint8Array) => Buffer.concat([Buffer.from('1 0 obj\n<<>>\nstream\n'), data, Buffer.from('\nendstream\n')]);
    let layer: Uint8Array = deflateSync(Buffer.alloc(8 << 20));
    for (let i = 0; i < 3; i++) layer = deflateSync(Buffer.concat([Buffer.from('%PDF-1.7\n'), ...Array.from({ length: 20 }, () => stream(layer))]));
    expect(made(Buffer.concat([Buffer.from('%PDF-1.7\n'), stream(layer)]), 'a.pdf').join()).toContain('too large to be read');
  });

  it('passes a page printed to PDF on a Mac', () => {
    expect(made(strToU8('%PDF-1.3\n<</Creator (Chemweave)/Producer (macOS Version 12.7 \\(Build 21G\\) Quartz PDFContext)>>'), 'a.pdf')).toEqual([]);
  });

  it('says so when files are packed too deep to read, and reads damaged ones quietly', () => {
    let bytes = zipSync({ 'a.txt': strToU8('x') });
    for (let i = 0; i < 6; i++) bytes = zipSync({ 'a.zip': bytes });
    expect(made(bytes, 'a.zip')[0]).toContain('too many other files');
    expect(made(strToU8('not a zip'), 'a.docx')).toEqual([]);
    // a hostile comment takes no time
    const from = performance.now();
    expect(made(strToU8(`<!-- Generator:${' '.repeat(200_000)}`), 'a.svg')).toEqual([]);
    expect(performance.now() - from).toBeLessThan(1000);
  });

  it('finds molfiles and PDFs by the program they name', () => {
    expect(made(strToU8(`water\n  ${DRAW}01012600002D\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n`), 'a.mol')).toHaveLength(1);
    expect(made(strToU8('water\n     RDKit          2D\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n'), 'a.mol')).toEqual([]);
    expect(made(strToU8(`%PDF-1.7\n1 0 obj <</Creator (${WORD}) /Producer (${WORD})>>`), 'a.pdf')).toHaveLength(2);
    expect(made(strToU8('%PDF-1.7\n1 0 obj <</Registry(Adobe)/Ordering(Identity)>>'), 'a.pdf')).toEqual([]);
  });

  it('reads drawings, Office files, PDFs and metafiles, not source files', () => {
    for (const f of ['a.cdxml', 'b.CDX', 'c.docx', 'd.pptx', 'e.pdf', 'f.emf', 'g.mol', 'h.chemsi', 'i.png', 'j.emz', 'k.rtf']) expect(isRead(f)).toBe(true);
    for (const f of ['a.ts', 'b.md', 'c.jpg']) expect(isRead(f)).toBe(false);
  });
});
