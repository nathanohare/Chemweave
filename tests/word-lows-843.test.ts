// @vitest-environment jsdom
//
// Word, RTF and ODT lows (coordinators #843): one describe block for each bug fixed. Every file
// here is built in the test itself (simulated, not made by Word, LibreOffice or any other program).
// OpenDocument words are ODF 1.3 Part 3 (text:bookmark 6.2.1, dc:title 4.3.1); Word's are ECMA-376
// Part 1 (w:vanish 17.3.2.41, w:numPr 17.9.18) and its field reference (HYPERLINK, NUMPAGES); RTF's
// are RTF 1.9.1 (\page, \ansicpgN, \levelstartatN).

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readOdt, writeOdt, zipFiles } from '../src/io/odt';
import { readRtf, writeRtf } from '../src/io/rtf';
import { hyperlinkOf, readDoc } from '../src/io/doc-binary';
import { makeDoc } from './doc-binary-maker';
import { newDocument, objectRun, paraFromStyle, runStyleOf, OBJECT_CHAR, type DocObject, type DocText } from '../src/document/document';
import { listMarkers } from '../src/text/paragraphs';
import { revText } from '../src/document/revisions';
import type { ParaStyle, TableData, TextRun } from '../src/model';
import * as rt from '../src/richtext';

const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PNG_BYTES = Uint8Array.from(atob(PNG_B64), (c) => c.charCodeAt(0));
const deps: DocxDeps = { async picture() { return { png: PNG_BYTES, w: 20, h: 10 }; }, async svgToPng() { return PNG_BYTES; } };

const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
  + 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
  + 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" '
  + 'xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';

/** A Word file of this body (and the extra parts and relationships given), on a Letter page with 1-inch margins. */
function docxFile(body: string, extra: { files?: Record<string, Uint8Array>; rels?: string } = {}): Uint8Array {
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="png" ContentType="image/png"/></Types>'),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL_NS}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${extra.rels ?? ''}</Relationships>`),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W_NS}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`),
    ...(extra.files ?? {}),
  };
  return zipSync(files);
}

const partOf = (bytes: Uint8Array, name: string) => strFromU8(unzipSync(bytes)[name]);
const wellFormed = (s: string) => new DOMParser().parseFromString(s, 'application/xml').getElementsByTagName('parsererror').length === 0;
const asLatin1 = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');
const rtfBytes = (latin1: string) => Uint8Array.from(latin1, (c) => c.charCodeAt(0));

/** A document of plain paragraphs, each with the paragraph settings given. */
function docOf(paras: { text: string; ps?: Partial<ParaStyle> }[]): DocText {
  const d = newDocument();
  const N = runStyleOf(d.styles.Normal);
  const runs: TextRun[] = paras.map((p, i) => ({ ...N, text: p.text + (i < paras.length - 1 ? '\n' : '') }));
  return { ...d, runs, paras: paras.map((p) => paraFromStyle(d.styles.Normal, p.ps ?? {})) };
}

/** A document of one run holding one object. */
function docWith(objects: Record<number, DocObject>, run: Partial<TextRun> & { obj: number }): DocText {
  const d = newDocument();
  const N = runStyleOf(d.styles.Normal);
  return { ...d, objects, runs: [{ ...N, text: OBJECT_CHAR, ...run }], paras: [paraFromStyle(d.styles.Normal, {})] };
}

const AUTHOR = { author: 'Researcher', date: '2026-01-05T09:00:00Z' };

describe('RTF writer: a numbered list that starts at 0', () => {
  it('writes \\levelstartat0, and opens again counting from 0', async () => {
    const d = docOf([{ text: 'Zero', ps: { list: 'number', startAt: 0 } }, { text: 'One', ps: { list: 'number' } }]);
    expect(listMarkers(d.paras)).toEqual(['0.', '1.']);
    const out = await writeRtf(d);
    expect(asLatin1(out)).toContain('\\levelstartat0');
    const back = readRtf(out).doc;
    expect(listMarkers(back.paras)).toEqual(['0.', '1.']);
  });
});

describe('DOCX reader: reading a text box or table cell leaves the bookmark and clearing waiting for the next paragraph alone', () => {
  it('puts a bookmark that begins before a table on the paragraph after it, not on the first paragraph of a cell', async () => {
    const body = '<w:bookmarkStart w:id="1" w:name="chapter1"/>'
      + '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>Cell text</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
      + '<w:p><w:r><w:t>After the table</w:t></w:r></w:p><w:bookmarkEnd w:id="1"/>';
    const { doc } = await readDocx(docxFile(body));
    const table = Object.values(doc.objects).find((o) => o.kind === 'table');
    expect(table?.kind === 'table' && table.table.rows[0][0].paras?.[0]?.marks).toBeUndefined();
    const text = rt.plainText(doc.runs);
    const after = text.split('\n').findIndex((l) => l === 'After the table');
    expect(after).toBeGreaterThanOrEqual(0);
    expect(doc.paras[after].marks).toEqual(['chapter1']);
  });
});

describe('DOCX writer: a watermark with $ in its text', () => {
  it('keeps text such as $& and $\' as typed in a header with formatted text', async () => {
    const d = newDocument();
    const text = "A$&B$'C";
    const t: DocText = { ...d, watermark: { text, font: 'Calibri', color: '#c0c0c0', layout: 'diagonal', faded: true }, hf: { ...d.hf, bodies: { header: { runs: [{ text: 'Example Lab' }] } } } };
    const out = await writeDocx(t, deps);
    const header = partOf(out, 'word/header1.xml');
    expect(wellFormed(header)).toBe(true);
    expect(header).toContain('string="A$&amp;B$\'C"');
    expect(header.indexOf('<w:pPr>')).toBeLessThan(header.indexOf('<w:pict>'));
    expect(header.match(/<v:shape id=/g)).toHaveLength(1);
  });
});

describe('DOCX writer: a text box in deleted text', () => {
  it('leaves the text box\'s own paragraphs as text, not as deleted text', async () => {
    const box: DocObject = { kind: 'textbox', runs: [{ text: 'Inside the box' }], w: 100, float: { x: 0, y: 0, wrap: 'square' } } as never;
    const t = docWith({ 1: box }, { obj: 1, rev: revText({ kind: 'del', ...AUTHOR }) });
    const xml = partOf(await writeDocx(t, deps), 'word/document.xml');
    const inner = /<w:txbxContent>[\s\S]*<\/w:txbxContent>/.exec(xml)?.[0] ?? '';
    expect(inner).toMatch(/<w:t[^>]*>Inside the box<\/w:t>/);
    expect(inner).not.toContain('delText');
    expect(xml).toMatch(/<w:del [^>]*>/);
  });
});

describe('DOCX writer: a tracked display equation', () => {
  it('closes and opens a link round its equations outside the equation paragraph, so no tags cross', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = {
      ...d,
      objects: { 1: { kind: 'math', tex: 'x^2' }, 2: { kind: 'math', tex: 'y^2' } },
      runs: [{ ...N, text: OBJECT_CHAR, obj: 1, link: 'https://example.org/', rev: revText({ kind: 'del', ...AUTHOR }) }, { ...N, text: OBJECT_CHAR, obj: 2, rev: revText({ kind: 'ins', ...AUTHOR }) }],
      paras: [paraFromStyle(d.styles.Normal, {})],
    };
    const xml = partOf(await writeDocx(t, deps), 'word/document.xml');
    expect(wellFormed(xml)).toBe(true);
    // the link is round the first equation's paragraph; each equation is in its own equation paragraph
    expect(xml).toMatch(/<w:hyperlink [^>]*><m:oMathPara><m:oMath>.*<\/m:oMath><\/m:oMathPara><\/w:hyperlink><m:oMathPara><m:oMath>/);
  });
});

describe('RTF reader: \\page in a note or a table cell', () => {
  const pageBreaks = (src: string) => readRtf(rtfBytes(src)).doc.paras.filter((p) => p.pageBreak).length;

  it('does not start a page in the body for a page break inside a footnote', () => {
    const src = '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\pard Body text.{\\footnote \\pard\\plain Note one.\\page Note two.} More body.\\par Next paragraph.\\par}';
    expect(pageBreaks(src)).toBe(0);
  });

  it('does not start a page in the body for a page break inside a table cell', () => {
    const src = '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\trowd\\cellx3000\\pard\\intbl Cell one.\\page Cell two.\\cell\\row\\pard After the table.\\par}';
    expect(pageBreaks(src)).toBe(0);
  });

  it('still starts a page for a page break in the body', () => {
    expect(pageBreaks('{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\pard First.\\page Second.\\par}')).toBe(1);
  });
});

describe('RTF reader: the anchor of a note or picture', () => {
  it('takes the look of the text round a footnote, not the look set inside it', () => {
    const src = '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\fs24 Body{\\footnote\\fs16\\b\\i Note text} after.\\par}';
    const { doc } = readRtf(rtfBytes(src));
    const anchor = doc.runs.find((r) => r.obj !== undefined && doc.objects[r.obj]?.kind === 'note');
    expect(anchor).toBeDefined();
    expect(anchor?.size).toBe(12);
    expect(anchor?.bold).toBeFalsy();
    expect(anchor?.italic).toBeFalsy();
    // (the note's own text keeps its look)
    const note = Object.values(doc.objects).find((o) => o.kind === 'note');
    expect(note?.kind === 'note' && note.runs[0]).toMatchObject({ size: 8, bold: true });
  });

  it('takes the look of the text round a picture, not the look set inside its group', () => {
    const hex = Array.from(PNG_BYTES, (b) => b.toString(16).padStart(2, '0')).join('');
    const src = `{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\fs24 Before {\\pict\\fs16\\b\\pngblip\\picw1\\pich1\\picwgoal20\\pichgoal20 ${hex}} after.\\par}`;
    const { doc } = readRtf(rtfBytes(src));
    const anchor = doc.runs.find((r) => r.obj !== undefined && doc.objects[r.obj]?.kind === 'picture');
    expect(anchor).toBeDefined();
    expect(anchor?.size).toBe(12);
    expect(anchor?.bold).toBeFalsy();
  });
});

describe('List numbers: starting at 0, and lists that start one after another', () => {
  it('DOCX reader: a list whose first number is 0 shows 0', async () => {
    const numbering = `<?xml version="1.0"?><w:numbering ${W_NS}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>`
      + '<w:lvl w:ilvl="0"><w:start w:val="0"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>'
      + '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>';
    const item = (t: string) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>${t}</w:t></w:r></w:p>`;
    const file = docxFile(item('Zeroth') + item('First'), { files: { 'word/numbering.xml': strToU8(numbering) }, rels: `<Relationship Id="rIdN" Type="${REL_NS}numbering" Target="numbering.xml"/>` });
    const { doc } = await readDocx(file);
    expect(listMarkers(doc.paras)).toEqual(['0.', '1.']);
  });

  it('RTF reader: a second list that starts at the same number straight after the first starts its count again', () => {
    const level = '{\\listlevel\\levelnfc0\\levelnfcn0\\leveljc0\\levelstartat3{\\leveltext\\\'02\\\'00.;}{\\levelnumbers\\\'01;}\\fi-360\\li720}';
    const src = `{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}{\\*\\listtable{\\list\\listid1${level}}{\\list\\listid2${level}}}`
      + '{\\*\\listoverridetable{\\listoverride\\listid1\\listoverridecount0\\ls1}{\\listoverride\\listid2\\listoverridecount0\\ls2}}'
      + '\\pard\\ls1\\ilvl0 First list.\\par\\pard\\ls2\\ilvl0 Second list.\\par}';
    const { doc } = readRtf(rtfBytes(src));
    expect(listMarkers(doc.paras)).toEqual(['3.', '3.']);
  });

  it('DOCX writer: a list that begins at a level further in is a Word list of its own', async () => {
    const d = docOf([
      { text: 'Outer', ps: { list: 'number' } },
      { text: 'Inner', ps: { list: 'number', level: 1 } },
      { text: 'Plain text between' },
      { text: 'Inner again', ps: { list: 'number', level: 1 } },
    ]);
    expect(listMarkers(d.paras)).toEqual(['1.', 'a.', null, 'a.']);
    const out = await writeDocx(d, deps);
    const xml = partOf(out, 'word/document.xml');
    const ids = [...xml.matchAll(/<w:numId w:val="(\d+)"\/>/g)].map((m) => m[1]);
    expect(ids).toHaveLength(3);
    // (the second inner item is not in the list the first is: Word would go on counting there, as b.)
    expect(ids[2]).not.toBe(ids[1]);
    // and it opens counting as written here
    expect(listMarkers((await readDocx(out)).doc.paras)).toEqual(['1.', 'a.', null, 'a.']);
  });
});

describe('.doc reader: a damaged piece table', () => {
  it('reads the pieces the table holds when its size is not a whole number of them', () => {
    const bytes = makeDoc([{ text: 'Textbook ethanol, C2H5OH.\r' }], [], undefined, { pieceSize: 22 });
    expect(rt.plainText(readDoc(bytes).doc.runs)).toBe('Textbook ethanol, C2H5OH.');
  });
});

describe('HYPERLINK fields: switches in any order', () => {
  it('.doc: reads the address after a switch with no word of its own', () => {
    expect(hyperlinkOf(' HYPERLINK \\h "https://example.org/a" ')).toBe('https://example.org/a');
    expect(hyperlinkOf(' HYPERLINK \\n \\o "A tip" \\l "Results" "https://example.org/a" ')).toBe('https://example.org/a#Results');
    expect(hyperlinkOf(' HYPERLINK \\l Results ')).toBe('#Results');
  });

  it('.docx: reads an older Word\'s link whose tip comes before its address', async () => {
    const field = (instr: string, text: string) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>${text}</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`;
    const { doc } = await readDocx(docxFile(`<w:p>${field('HYPERLINK \\o "A tip" "https://example.org/a"', 'Link one')}<w:r><w:t> and </w:t></w:r>${field('HYPERLINK \\h \\l "Results"', 'Link two')}</w:p>`));
    expect(doc.runs.find((r) => r.text === 'Link one')?.link).toBe('https://example.org/a');
    expect(doc.runs.find((r) => r.text === 'Link two')?.link).toBe('#Results');
  });
});

describe('DOCX writer: pictures in notes', () => {
  it('says so when a picture in a footnote is left out, once', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = {
      ...d,
      objects: { 1: { kind: 'note', runs: [{ text: 'See ' }, { text: OBJECT_CHAR, obj: 2 }, { text: ' here.' }] }, 2: { kind: 'picture', src: `data:image/png;base64,${PNG_B64}`, w: 20, h: 10 } },
      runs: [{ ...N, text: 'Body' }, objectRun(1, N)],
      paras: [paraFromStyle(d.styles.Normal, {})],
    };
    const notes: string[] = [];
    const out = await writeDocx(t, { ...deps, warn: (n) => notes.push(n) });
    expect(notes).toEqual(['1 picture or object was in footnotes or endnotes left out: Word notes keep only text and citations here.']);
    expect(partOf(out, 'word/footnotes.xml')).toContain('See ');
  });
});

describe('DOCX writer: an OpenDocument table\'s title and notes', () => {
  it('writes them as a paragraph above the table and one below it', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const table: TableData = { cols: [60, 60], head: 1, lines: 'acs', title: [{ text: 'Table 1. Yields' }], notes: [{ text: 'Isolated yields.' }], rows: [[{ runs: [{ text: 'A' }] }, { runs: [{ text: 'B' }] }], [{ runs: [{ text: '1' }] }, { runs: [{ text: '2' }] }]] };
    const odt: DocText = { ...d, runs: [objectRun(1, N)], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'table', table } } };
    // saved as OpenDocument and opened again, as a file from another program is
    const imported = readOdt(await writeOdt(odt)).doc;
    const inTable = Object.values(imported.objects).find((o) => o.kind === 'table');
    expect(inTable?.kind === 'table' && rt.plainText(inTable.table.title ?? [])).toBe('Table 1. Yields');
    const xml = partOf(await writeDocx(imported, deps), 'word/document.xml');
    const at = (s: string) => xml.indexOf(s);
    expect(at('Table 1. Yields')).toBeGreaterThanOrEqual(0);
    expect(at('Table 1. Yields')).toBeLessThan(at('<w:tbl>'));
    expect(at('Isolated yields.')).toBeGreaterThan(at('</w:tbl>'));
    expect(wellFormed(xml)).toBe(true);
    // (and they are paragraphs on opening it: not lost, not twice)
    const back = (await readDocx(await writeDocx(imported, deps))).doc;
    expect(rt.plainText(back.runs).split('\n').filter((l) => l.includes('Yields') || l.includes('Isolated'))).toEqual(['Table 1. Yields', 'Isolated yields.']);
  });
});

describe('DOCX: a drawn table\'s title and notes of more than one line', () => {
  it('opens again with the title and notes in the table, not again as paragraphs', async () => {
    const table: TableData = {
      cols: [60, 40], head: 1, lines: 'acs',
      rows: [[{ runs: [{ text: 'Entry' }] }, { runs: [{ text: 'Yield' }] }], [{ runs: [{ text: '1' }] }, { runs: [{ text: '95%' }] }]],
      title: [{ text: 'Table 1. Optimization\nof the coupling' }], notes: [{ text: 'Isolated yield.\nAverage of two runs.' }],
    };
    const contents = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table', x1: 0, y1: 0, x2: 100, y2: 40, table }] } as never;
    const t = docWith({ 1: { kind: 'drawing', contents, scale: 0.5 } }, { obj: 1 });
    const out = await writeDocx(t, deps);
    const { doc } = await readDocx(out);
    const lines = rt.plainText(doc.runs).split('\n').filter((l) => l !== OBJECT_CHAR && l !== '');
    expect(lines).toEqual([]);
    const drawing = Object.values(doc.objects).find((o) => o.kind === 'drawing');
    const shape = drawing?.kind === 'drawing' ? (drawing.contents.shapes as { table?: TableData }[]).find((s) => s.table)?.table : undefined;
    expect(rt.plainText(shape?.title ?? [])).toBe('Table 1. Optimization\nof the coupling');
    expect(rt.plainText(shape?.notes ?? [])).toBe('Isolated yield.\nAverage of two runs.');
  });
});

describe('DOCX writer: the number of pages a NUMPAGES field shows', () => {
  const withPagesField = (): DocText => docWith({ 1: { kind: 'field', code: 'numpages' } as DocObject }, { obj: 1 });
  const shownIn = (xml: string) => /NUMPAGES[\s\S]*?<w:fldChar w:fldCharType="separate"\/><\/w:r><w:r>(?:<w:rPr>.*?<\/w:rPr>)?<w:t[^>]*>([^<]*)<\/w:t>/.exec(xml)?.[1];

  it('is the page count the layout gives, not the largest of the page labels', async () => {
    const xml = partOf(await writeDocx(withPagesField(), { ...deps, pages: () => ['i'], pageCount: () => 7 }), 'word/document.xml');
    expect(shownIn(xml)).toBe('7');
  });

  it('counts the pages from where the labels change when the page count is not given', async () => {
    const d = docOf([{ text: 'One' }, { text: 'Two' }, { text: 'Three' }]);
    const t: DocText = { ...d, objects: { 1: { kind: 'field', code: 'numpages' } as DocObject }, runs: [...d.runs, { ...runStyleOf(d.styles.Normal), text: '\n' }, objectRun(1, runStyleOf(d.styles.Normal))], paras: [...d.paras, paraFromStyle(d.styles.Normal, {})] };
    const xml = partOf(await writeDocx(t, { ...deps, pages: () => ['S-1', 'S-2', 'S-3', 'S-3'] }), 'word/document.xml');
    expect(shownIn(xml)).toBe('3');
  });
});

describe('RTF reader: 8-bit bytes written as themselves', () => {
  it('reads them in the code page the file declares', () => {
    // "Привет" (Hello) in Windows-1251 (cp1251): P 0xcf, r 0xf0, i 0xe8, v 0xe2, e 0xe5, t 0xf2
    const src = '{\\rtf1\\ansi\\ansicpg1251{\\fonttbl{\\f0 Arial;}}\\pard \xcf\xf0\xe8\xe2\xe5\xf2\\par}';
    expect(rt.plainText(readRtf(rtfBytes(src)).doc.runs)).toBe('Привет');
  });

  it('reads them as Windows-1252 when it declares none (curly quotes at 0x93 and 0x94)', () => {
    expect(rt.plainText(readRtf(rtfBytes('{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\pard \x93quoted\x94\\par}')).doc.runs)).toBe('“quoted”');
  });
});

describe('ODT: links to a bookmark', () => {
  const ODF_NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" '
    + 'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0"';
  const odtFile = (body: string, meta = ''): Uint8Array => zipFiles([
    ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
    ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${ODF_NS} office:version="1.3"><office:body><office:text>${body}</office:text></office:body></office:document-content>`), true],
    ...(meta ? [['meta.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-meta ${ODF_NS} office:version="1.3"><office:meta>${meta}</office:meta></office:document-meta>`), true] as [string, Uint8Array, boolean]] : []),
  ]);

  it('reads a bookmark as a bookmark of its paragraph, so the link to it has its target', () => {
    const { doc } = readOdt(odtFile('<text:p><text:bookmark text:name="Intro"/>Introduction</text:p><text:p>See <text:a xlink:href="#Intro">the introduction</text:a>.</text:p>'));
    expect(doc.paras[0].marks).toEqual(['Intro']);
    expect(doc.paras[1].marks).toBeUndefined();
    expect(doc.runs.find((r) => r.text === 'the introduction')?.link).toBe('#Intro');
    expect(rt.plainText(doc.runs)).toBe('Introduction\nSee the introduction.');
  });

  it('writes a paragraph\'s bookmark and opens it again', async () => {
    const d = docOf([{ text: 'Introduction', ps: { marks: ['Intro'] } }, { text: 'Next' }]);
    const files = unzipSync(await writeOdt(d));
    expect(strFromU8(files['content.xml'])).toContain('<text:bookmark text:name="Intro"/>');
    expect(readOdt(await writeOdt(d)).doc.paras[0].marks).toEqual(['Intro']);
  });

  it('reads the document\'s title (dc:title), and keeps it on saving', async () => {
    const { doc } = readOdt(odtFile('<text:p>Body</text:p>', '<dc:title>Example Lab Report</dc:title>'));
    expect(doc.props?.title).toBe('Example Lab Report');
    expect(readOdt(await writeOdt(doc)).doc.props?.title).toBe('Example Lab Report');
  });
});

describe('DOCX writer: a picture that cannot be drawn', () => {
  it('leaves that picture out, says so, and saves the rest', async () => {
    const svg = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20"/></svg>')}`;
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, objects: { 1: { kind: 'picture', src: svg, w: 40, h: 20 } }, runs: [{ ...N, text: 'Before ' }, objectRun(1, N), { ...N, text: ' after' }], paras: [paraFromStyle(d.styles.Normal, {})] };
    const notes: string[] = [];
    const out = await writeDocx(t, { ...deps, svgToPng: async () => { throw new Error('cannot draw'); }, warn: (n) => notes.push(n) });
    expect(notes).toEqual(['A picture that could not be drawn was left out.']);
    expect(partOf(out, 'word/document.xml')).toContain('Before ');
    expect(rt.plainText((await readDocx(out)).doc.runs)).toContain(' after');
  });
});

describe('Word groups of pictures: the first one lined up on the page', () => {
  const NS_EMU = 12700;
  const groupPic = (id: number, x: number, y: number, w: number, h: number) => `<pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}" descr="trace ${id}"/><pic:cNvPicPr/></pic:nvPicPr>`
    + `<pic:blipFill><a:blip r:embed="rId5"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>`;
  const anchorOpen = (rh: number) => `<wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="${rh}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>`
    + `<wp:positionH relativeFrom="column"><wp:posOffset>${20 * NS_EMU}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>${10 * NS_EMU}</wp:posOffset></wp:positionV>`;
  const group = '<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wpg"><w:drawing>' + anchorOpen(3)
    + `<wp:extent cx="${200 * NS_EMU}" cy="${150 * NS_EMU}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapTopAndBottom/><wp:docPr id="3" name="Group 3"/><wp:cNvGraphicFramePr/>`
    + '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"><wpg:wgp><wpg:cNvGrpSpPr/>'
    + `<wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${200 * NS_EMU}" cy="${150 * NS_EMU}"/><a:chOff x="1000" y="2000"/><a:chExt cx="${400 * NS_EMU}" cy="${300 * NS_EMU}"/></a:xfrm></wpg:grpSpPr>`
    + groupPic(31, 1000, 2000, 400 * NS_EMU, 200 * NS_EMU) + groupPic(32, 1000 + 20 * NS_EMU, 2000 + 220 * NS_EMU, 360 * NS_EMU, 80 * NS_EMU)
    + '</wpg:wgp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice><mc:Fallback/></mc:AlternateContent></w:r></w:p>';
  const single = '<w:p><w:r><w:drawing>' + anchorOpen(10)
    + `<wp:extent cx="${50 * NS_EMU}" cy="${50 * NS_EMU}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapSquare wrapText="bothSides"/><wp:docPr id="9" name="Picture 9"/><wp:cNvGraphicFramePr/>`
    + `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">${groupPic(9, 0, 0, 50 * NS_EMU, 50 * NS_EMU)}</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>`;
  const media = { files: { 'word/media/image1.png': PNG_BYTES }, rels: `<Relationship Id="rId5" Type="${REL_NS}image" Target="media/image1.png"/>` };

  it('saves the pictures one by one, as a group placed by its first picture\'s alignment would put them all in one place', async () => {
    const { doc } = await readDocx(docxFile(group, media));
    const pics = Object.values(doc.objects).filter((o) => o.kind === 'picture');
    expect(pics).toHaveLength(2);
    const first = pics[0] as Extract<DocObject, { kind: 'picture' }>;
    first.float = { ...first.float!, align: 'center' };
    const xml = partOf(await writeDocx(doc, deps), 'word/document.xml');
    expect(xml).not.toContain('<wpg:wgp>');
    expect(xml.match(/<wp:anchor /g)).toHaveLength(2);
    expect(xml.match(/<wp:align>center<\/wp:align>/g)).toHaveLength(1);
  });

  it('still saves a group of pictures that are not lined up as one group', async () => {
    const { doc } = await readDocx(docxFile(group, media));
    const xml = partOf(await writeDocx(doc, deps), 'word/document.xml');
    expect(xml).toContain('<wpg:wgp>');
    expect(xml.match(/<wp:anchor /g)).toHaveLength(1);
  });

  it('leaves no place in the stack of floating figures for a group that was read twice', async () => {
    // a figure in the first paragraph above (in Word's stack) the group in the second: the stack's order differs from the text's, so figures are numbered by it
    const { doc } = await readDocx(docxFile(single + group, media));
    const zs = Object.values(doc.objects).flatMap((o) => (o.kind === 'picture' && o.float?.z !== undefined ? [o.float.z] : []));
    expect(zs.sort((a, b) => a - b)).toEqual([0, 1, 2]);
  });
});

describe('DOCX writer: a footnote citation changed while tracking', () => {
  it('is inside the change, as the note\'s text is', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = {
      ...d,
      citeStyle: 'acs',
      objects: { 1: { kind: 'note', runs: [{ text: 'See ' }, { text: 'x', obj: 2, rev: revText({ kind: 'ins', ...AUTHOR }) }] }, 2: { kind: 'cite', refs: ['a'] } },
      runs: [{ ...N, text: 'Body' }, objectRun(1, N)],
      paras: [paraFromStyle(d.styles.Normal, {})],
      references: [],
    } as DocText;
    const notes = partOf(await writeDocx(t, deps), 'word/footnotes.xml');
    expect(wellFormed(notes)).toBe(true);
    expect(notes).toMatch(/<w:ins [^>]*w:author="Researcher"[^>]*>.*<\/w:ins>/);
  });
});

describe('DOCX writer: kept styles with the id of a style written here', () => {
  it('does not write a second style with the same id', async () => {
    const kept = { styles: [{ id: 'Heading1', type: 'character', xml: '<w:style w:type="character" w:styleId="Heading1"><w:name w:val="Heading 1 Kept"/></w:style>' }] };
    const styles = partOf(await writeDocx({ ...docOf([{ text: 'Body' }]), kept } as unknown as DocText, deps), 'word/styles.xml');
    expect(styles.match(/w:styleId="Heading1"/g)).toHaveLength(1);
    expect(styles).not.toContain('Heading 1 Kept');
  });
});

describe('DOCX reader: hidden text turned off', () => {
  it('counts the result of a field in the middle of a line as shown when its run says w:vanish w:val="0"', async () => {
    const field = (vanish: string) => '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> INDEX \\c "2" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>'
      + `<w:r><w:rPr>${vanish}</w:rPr><w:t>Benzene, 4</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`;
    const kinds = async (vanish: string) => {
      const { doc } = await readDocx(docxFile(`<w:p><w:r><w:t xml:space="preserve">Before </w:t></w:r>${field(vanish)}<w:r><w:t xml:space="preserve"> after.</w:t></w:r></w:p>`));
      return Object.values(doc.objects).map((o) => o.kind === 'field' ? `field:${o.code}` : o.kind);
    };
    // shown (val 0): the result stays with the paragraph, as the field Word had; hidden: the whole list field is read as an index of ours
    expect(await kinds('<w:vanish w:val="0"/>')).toEqual(['field:word']);
    expect(await kinds('<w:vanish/>')).toEqual(['index']);
  });
});

describe('.doc reader: the warning for pictures left out', () => {
  it('says "1 picture or shape was left out ... to keep it" for one', () => {
    const { warnings } = readDoc(makeDoc([{ text: 'See \x01 here.\r' }]));
    expect(warnings).toContain('1 picture or shape was left out: open the file in Word and save it as .docx to keep it.');
  });

  it('says "2 pictures or shapes were left out ... to keep them" for more', () => {
    const { warnings } = readDoc(makeDoc([{ text: 'A \x01 and B \x01 end.\r' }]));
    expect(warnings).toContain('2 pictures or shapes were left out: open the file in Word and save it as .docx to keep them.');
  });
});
