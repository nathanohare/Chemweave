// @vitest-environment jsdom
//
// Links to a place in another file (a cell of another workbook, a bookmark of another document):
// kept through .xlsx, .docx, .rtf and .pptx, while a # in a file's own name stays part of the name.

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { newDocument, type DocText } from '../src/document/document';
import { readDocx } from '../src/io/docx-read';
import { writeDocx } from '../src/io/docx-write';
import { readPptx } from '../src/io/pptx-read';
import { writePptx } from '../src/io/pptx-write';
import { hyperlinkOf, readRtf, writeRtf } from '../src/io/rtf';
import { hyperlinkOf as docHyperlinkOf } from '../src/io/doc-binary';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { linkFromTarget, officeTarget } from '../src/links';
import { Workbook } from '../src/sheet/workbook';
import { askLink, followLink, setLinkHost } from '../src/ui/links-ui';

const PICTURES = { box: () => ({ w: 60, h: 40 }), async picture() { return null; }, async svgToPng() { return null; } };

/** [the link here, the address the file holds, the place it holds] */
const PLACES: [string, string, string][] = [
  ['Book2.xlsx#Sheet1!A1', 'Book2.xlsx', 'Sheet1!A1'],
  ["data/Run 1.xlsx#'My Sheet'!B2:C4", 'data/Run%201.xlsx', "'My Sheet'!B2:C4"],
  ['report.docx#Results', 'report.docx', 'Results'],
  ['C# notes.docx#Results', 'C%23%20notes.docx', 'Results'],
  ['Book2.xlsx#Total.all', 'Book2.xlsx', 'Total.all'],
  ['Book2.xlsx#Table1[#All]', 'Book2.xlsx', 'Table1[#All]'],
  ['README#Sheet1!A1', 'README', 'Sheet1!A1'],
];
/** Files whose own names have a #: no place. */
const NAMES: [string, string][] = [
  ['spectra/run #4.pdf', 'spectra/run%20%234.pdf'],
  ['a#b.docx', 'a%23b.docx'],
  ['notes.old#2.docx', 'notes.old%232.docx'],
  ['v1.2#3', 'v1.2%233'],
  ['set.a#1/run.pdf', 'set.a%231/run.pdf'],
  ['spectra/1.0eq#2.spc', 'spectra/1.0eq%232.spc'],
  ['SI v2.1a#3.chemsi', 'SI%20v2.1a%233.chemsi'],
  ['Sample.C#1.fid', 'Sample.C%231.fid'],
  ['Sample.C#1', 'Sample.C%231'],
];

async function xlsx(link: string) {
  const wb = new Workbook();
  wb.edit('Link', () => { wb.sheet.setInput(0, 0, 'x'); wb.sheet.setLink(0, 0, link); });
  return writeXlsx(wb, PICTURES as never);
}
const xlsxLink = async (bytes: Uint8Array) => { const { book } = await readXlsx(bytes, PICTURES as never); return (book.sheet as unknown as { cell(r: number, c: number): { link?: string } | undefined }).cell(0, 0)?.link; };
const linked = (link: string): DocText => ({ ...newDocument(), runs: [{ text: 'see here', link }] });
const docLink = (doc: DocText) => doc.runs.find((r) => r.link)?.link;
async function pptx(link: string, mark = '') {
  const deck = new Deck(new Doc());
  const slide = new Doc();
  slide.edit('Text', () => { slide.addCaption({ x: 20, y: 40, justify: 'left', runs: [{ text: 'see here', link: link + mark }] }); });
  return writePptx({ size: deck.size, master: deck.master, slides: [{ layout: 'blank', doc: slide, notes: '' }] }, PICTURES as never);
}
const pptxLink = (bytes: Uint8Array) => readPptx(bytes).slides[0].contents.captions.flatMap((c) => c.runs).find((r) => r.link)?.link;
const part = (bytes: Uint8Array, name: string) => strFromU8(unzipSync(bytes)[name]);
/** The same file with one of its parts changed. */
const changed = (bytes: Uint8Array, name: string, f: (xml: string) => string) => { const z = unzipSync(bytes); const now = f(strFromU8(z[name])); expect(now).not.toBe(strFromU8(z[name])); z[name] = strToU8(now); return zipSync(z); };
const plain = (t: string) => t.split('&apos;').join("'").split('&#39;').join("'");

describe('a link to a place in another file', () => {
  it.each(PLACES)('%s: Excel gets the file and its location', async (link, target, place) => {
    const bytes = await xlsx(link);
    expect(plain(part(bytes, 'xl/worksheets/_rels/sheet1.xml.rels'))).toContain(`Target="${target}"`);
    expect(plain(part(bytes, 'xl/worksheets/sheet1.xml'))).toContain(`location="${place}"`);
    expect(await xlsxLink(bytes)).toBe(link);
  });
  it.each(PLACES)('%s: Word gets the file and its w:anchor', async (link, target, place) => {
    const bytes = await writeDocx(linked(link), PICTURES as never);
    expect(plain(part(bytes, 'word/_rels/document.xml.rels'))).toContain(`Target="${target}"`);
    expect(plain(part(bytes, 'word/document.xml'))).toContain(`w:anchor="${place}"`);
    expect(docLink((await readDocx(bytes)).doc)).toBe(link);
  });
  it.each(PLACES)('%s: RTF gets the file and \\l', async (link, target, place) => {
    const bytes = await writeRtf(linked(link));
    expect(new TextDecoder().decode(bytes)).toContain(`HYPERLINK "${target}" \\\\l "${place}"`);
    expect(docLink(readRtf(bytes).doc)).toBe(link);
  });
  it.each(PLACES)('%s: PowerPoint gets the file, a # and the place', async (link, target) => {
    const bytes = await pptx(link);
    expect(part(bytes, 'ppt/slides/_rels/slide1.xml.rels')).toContain(`Target="${target}#`);
    expect(pptxLink(bytes)).toBe(link);
  });
  it('is one address with a # for a full path, whichever way it is written', () => {
    expect(officeTarget("C:\\Data\\Book 2.xlsx#'My Sheet'!A1")).toBe("file:///C:/Data/Book%202.xlsx#'My%20Sheet'!A1");
    expect(officeTarget("file:///C:/Data/Book%202.xlsx#'My%20Sheet'!A1")).toBe("file:///C:/Data/Book%202.xlsx#'My%20Sheet'!A1");
    expect(officeTarget('\\\\server\\share\\a.docx#Results')).toBe('file://server/share/a.docx#Results');
    expect(officeTarget('https://example.org/a.html#part')).toBe('https://example.org/a.html#part');
  });
  it('reads the place of an old .doc and an RTF field', () => {
    expect(docHyperlinkOf('HYPERLINK "C%23%20notes.docx" \\l "Results"')).toBe('C# notes.docx#Results');
    expect(hyperlinkOf('HYPERLINK "Book2.xlsx" \\l "Sheet1!A1"')).toBe('Book2.xlsx#Sheet1!A1');
  });
});

describe('a # in a file\'s own name', () => {
  it.each(NAMES)('%s stays part of the name in every format', async (link, target) => {
    const x = await xlsx(link), d = await writeDocx(linked(link), PICTURES as never), r = await writeRtf(linked(link)), p = await pptx(link);
    expect(part(x, 'xl/worksheets/_rels/sheet1.xml.rels')).toContain(`Target="${target}"`);
    expect(part(x, 'xl/worksheets/sheet1.xml')).not.toContain('location=');
    expect(part(d, 'word/_rels/document.xml.rels')).toContain(`Target="${target}"`);
    expect(part(p, 'ppt/slides/_rels/slide1.xml.rels')).toContain(`Target="${target}"`);
    expect([await xlsxLink(x), docLink((await readDocx(d)).doc), docLink(readRtf(r).doc), pptxLink(p)]).toEqual([link, link, link, link]);
  });
  it('is written back as it was read, even where it looks like the start of a place', () => {
    for (const target of ['Results.xlsx%23backup#Sheet1!A1', 'file:///C:/Results.xlsx%23backup#Sheet1!A1', 'report.docx%232.spc', 'file:///C:/1.0eq%232.spc', 'file:///C:/1.0eq#2.spc', 'run%25234.pdf', 'a%23b.docx#Results']) {
      expect(officeTarget(linkFromTarget(target))).toBe(target);
    }
  });
  it('is the name\'s in a full path too', () => {
    for (const [link, target] of [['C:\\Spectra\\1.0eq#2.spc', 'file:///C:/Spectra/1.0eq%232.spc'], ['\\\\srv\\share\\Sample.C#1.fid', 'file://srv/share/Sample.C%231.fid']]) expect(officeTarget(link)).toBe(target);
  });
  it('is harmless in great number, alone or in a damaged address', () => {
    const t = performance.now();
    for (const l of ['#'.repeat(300000), `a.xlsx${'#x'.repeat(200000)}`, `${'%23'.repeat(100000)}%`]) expect(typeof officeTarget(linkFromTarget(l))).toBe('string');
    expect(performance.now() - t).toBeLessThan(5000);
  });
});

describe('a file saved by an earlier version, with the place as part of the name', () => {
  it('gets a workbook\'s cell back', async () => {
    const bytes = changed(await xlsx('Book2.xlsx'), 'xl/worksheets/_rels/sheet1.xml.rels', (t) => t.replace('Target="Book2.xlsx"', 'Target="Book2.xlsx%23Sheet1!A1"'));
    expect(await xlsxLink(bytes)).toBe('Book2.xlsx#Sheet1!A1');
  });
  // (what earlier versions wrote for a link typed as a path, and as a file: address read back)
  it.each([
    ['report.docx%23Results', 'report.docx#Results'],
    ['C%23%20notes.docx%23Results', 'C# notes.docx#Results'],
    ['Deck.pptx%23Slide%204', 'Deck.pptx#Slide 4'],
    ['Book2.xlsx%23Total.all', 'Book2.xlsx%23Total.all'],
    ["file:///C:/x/Book%202.xlsx%23'My%20Sheet'!A1", "file:///C:/x/Book%202.xlsx#'My Sheet'!A1"],
    ['file:////srv/share/Book2.xlsx%23Sheet1!A1', 'file:////srv/share/Book2.xlsx#Sheet1!A1'],
    ['file:///C:/x/C%23%20notes.docx%23Results', 'file:///C:/x/C%23%20notes.docx#Results'],
  ])('%s is read as %s, and saved so', (old, now) => {
    expect(linkFromTarget(old)).toBe(now);
    expect(officeTarget(linkFromTarget(old))).toBe(old === 'Book2.xlsx%23Total.all' ? old : now.replace('C# ', 'C%23%20').replace('Slide 4', 'Slide%204').replace('My Sheet', 'My%20Sheet'));
  });
  it('gets a bookmark back in Word, RTF, old .doc and PowerPoint files', async () => {
    const word = changed(await writeDocx(linked('report.docx'), PICTURES as never), 'word/_rels/document.xml.rels', (t) => t.replace('Target="report.docx"', 'Target="report.docx%23Results"'));
    expect(docLink((await readDocx(word)).doc)).toBe('report.docx#Results');
    expect(hyperlinkOf('HYPERLINK "report.docx%23Results"')).toBe('report.docx#Results');
    expect(docHyperlinkOf('HYPERLINK "report.docx%23Results"')).toBe('report.docx#Results');
    const slides = changed(await pptx('report.docx'), 'ppt/slides/_rels/slide1.xml.rels', (t) => t.replace('Target="report.docx"', 'Target="report.docx%23Results"'));
    expect(pptxLink(slides)).toBe('report.docx#Results');
  });
  it('keeps the place of a link on a slide', async () => {
    const bytes = changed(await pptx('report.docx#Results'), 'ppt/slides/_rels/slide1.xml.rels', (t) => t.replace('report.docx#Results', 'report.docx%23Results'));
    expect(pptxLink(bytes)).toBe('report.docx#Results');
  });
});

describe('a link in a table drawn here, in a Word file', () => {
  const link = 'report.docx#Results';
  const table = { cols: [100, 100], rows: [[{ runs: [{ text: 'a' }] }, { runs: [{ text: 'b' }] }]], head: 0, lines: 'grid', title: [{ text: 'Title', link }] };
  const shape = { id: 1, kind: 'table', x1: 0, y1: 0, x2: 200, y2: 40, table };
  const doc = { ...newDocument(), runs: [{ text: '\ufffc', obj: 1 }], objects: { 1: { kind: 'drawing', contents: { atoms: [], bonds: [], captions: [], arrows: [], shapes: [shape] } } } } as unknown as DocText;
  const titleLink = async (bytes: Uint8Array) => {
    const o = Object.values((await readDocx(bytes)).doc.objects).find((x) => x.kind === 'drawing') as unknown as { contents: { shapes: { table: { title: { link?: string }[] } }[] } };
    return o.contents.shapes[0].table.title[0].link;
  };
  it('keeps its place, from a file saved by an earlier version too', async () => {
    const now = await writeDocx(doc, PICTURES as never);
    expect(await titleLink(now)).toBe(link);
    const old = changed(changed(now, 'word/_rels/document.xml.rels', (t) => t.replace('Target="report.docx"', 'Target="report.docx%23Results"')), 'word/document.xml', (t) => t.replace(' w:anchor="Results"', ''));
    expect(await titleLink(old)).toBe(link);
  });
  it('takes the place changed in Word', async () => {
    const edited = changed(await writeDocx(doc, PICTURES as never), 'word/document.xml', (t) => t.replace('w:anchor="Results"', 'w:anchor="Methods"'));
    expect(await titleLink(edited)).toBe('report.docx#Methods');
  });
});

describe('following a link to a place in a file', () => {
  it.each([
    ['/data/Book2.xlsx#Sheet1!A1', '/data/Book2.xlsx'],
    ['file:///data/Book%202.xlsx#Sheet1!A1', '/data/Book 2.xlsx'],
    ['/data/run #4.pdf', '/data/run #4.pdf'],
    ['file:///data/run%20%234.pdf', '/data/run #4.pdf'],
    ['/data/run%234.pdf', '/data/run%234.pdf'],
    ['/data/1.0eq#2.spc', '/data/1.0eq#2.spc'],
    ['file:///data/1.0eq%232.spc', '/data/1.0eq#2.spc'],
  ])('%s opens the file', async (link, file) => {
    const opened: string[] = [];
    setLinkHost({ goTo: () => false, flash: () => {}, openHere: async (p) => { opened.push(p); return true; } });
    await followLink(link);
    expect(opened).toEqual([file]);
  });
});

describe('the link window', () => {
  it.each(['Book2.xlsx#Sheet1!A1', 'Results.xlsx%23backup', 'spectra/run #4.pdf'])('leaves %s as it is when OK is pressed', async (link) => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
    const got = askLink({ link, text: 'see', places: [] } as never);
    document.querySelector('dialog form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(await got).toEqual({ link, text: 'see' });
  });
});
