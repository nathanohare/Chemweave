// @vitest-environment jsdom
//
// A part beside the main ones of a Word, Excel or PowerPoint file (notes, tags, view settings, a link to another
// workbook) that is damaged costs only what it holds, and a part that is missing from the file is said. The files are
// built here: written by Chemweave and then damaged, or in code with the element names of ECMA-376 Part 1.

import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Deck } from '../src/deck/deck';
import { writePptx } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { DAMAGED_KEPT, DEEP_KEPT } from '../src/io/kept-parts';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { readDocx } from '../src/io/docx';
import { Workbook } from '../src/sheet/workbook';

type Files = Record<string, Uint8Array>;
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rels = (xs: [id: string, type: string, target: string, external?: boolean][]) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${xs.map(([id, t, to, out]) => `<Relationship Id="${id}" Type="${t.includes(':') ? t : `${R}/${t}`}" Target="${to}"${out ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;
const zip = (f: Record<string, string | Uint8Array>) => zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v === 'string' ? strToU8(v) : new Uint8Array(v)])));
const BROKEN = strToU8('<broken><part>');
/** The file with the parts of these names damaged, or taken out of it. */
const hurt = (files: Files, which: RegExp, gone = false): Files => {
  const names = Object.keys(files).filter((n) => which.test(n));
  expect(names.length, String(which)).toBeGreaterThan(0);
  return Object.fromEntries(Object.entries(files).flatMap(([n, b]) => (!names.includes(n) ? [[n, b]] : gone ? [] : [[n, BROKEN]])));
};

describe('PowerPoint: parts beside the slides', () => {
  const deck = async (): Promise<Files> => {
    const d = new Deck();
    d.addSlide('title-content');
    d.addSlide('blank');
    d.addSlide('blank');
    d.slides.forEach((s, i) => { s.notes = `Note ${i + 1}`; });
    return unzipSync(await writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: d.docOf(i), notes: s.notes })), settings: { show: { loop: true }, view: { showGuides: true, snapToGrid: true, grid: 7.2, guides: { x: [100], y: [80] } } } as never }, { async picture() { return null; } }));
  };
  const open = (f: Files) => readPptx(zip(f));

  it('a sound one opens without a word', async () => {
    const got = open(await deck());
    expect(got.slides.map((s) => s.notes)).toEqual(['Note 1', 'Note 2', 'Note 3']);
    expect(got.warnings).toEqual([]);
  });
  it.each([
    ['speaker notes', /^ppt\/notesSlides\/notesSlide2\.xml$/, 'The speaker notes of some slides were damaged in this file or missing from it. The slides were read without them.', ['Note 1', '', 'Note 3']],
    ['show settings', /^ppt\/presProps\.xml$/, 'The Set Up Show and print settings of this file were damaged or missing, so the usual ones are used.', undefined],
    ['view settings', /^ppt\/viewProps\.xml$/, 'The view settings of this file (its guides and grid) were damaged or missing, so the usual ones are used.', undefined],
    ['tags', /^ppt\/tags\/[^/]*\.xml$/, 'Some of the data Chemweave and other programs keep beside the slides was damaged or missing and was left out; what it belongs to came in as PowerPoint shows it.', undefined],
  ])('damaged %s cost only themselves', async (_, which, said, notes) => {
    const got = open(hurt(await deck(), which));
    expect(got.slides).toHaveLength(3);
    expect(got.slides.map((s) => s.notes)).toEqual(notes ?? ['Note 1', 'Note 2', 'Note 3']);
    expect(got.warnings).toEqual([said]);
  });
  it('damaged relationships of a notes page cost its pictures and links, not its text', async () => {
    const f = await deck();
    f['ppt/notesSlides/notesSlide2.xml'] = strToU8(strFromU8(f['ppt/notesSlides/notesSlide2.xml']).replace('</p:spTree>', '<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="9" name="Line"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr/></p:cxnSp></p:spTree>'));
    expect(open(f).warnings).toEqual([]);
    const got = open(hurt(f, /^ppt\/notesSlides\/_rels\/notesSlide2\.xml\.rels$/));
    expect(got.slides.map((s) => s.notes)).toEqual(['Note 1', 'Note 2', 'Note 3']);
    expect(got.warnings).toEqual(['Some notes pages were damaged in this file: their text was read, but the pictures and links on them were left out.']);
  });
  it('a damaged notes page that many slides name is read once', async () => {
    const f = await deck(), size = 400_000;
    f['ppt/notesSlides/notesSlide1.xml'] = strToU8(`<p>${'<a/>'.repeat(size / 4)}`);
    for (const n of [2, 3]) f[`ppt/slides/_rels/slide${n}.xml.rels`] = strToU8(strFromU8(f[`ppt/slides/_rels/slide${n}.xml.rels`]).replace(/notesSlide\d/, 'notesSlide1'));
    const real = DOMParser.prototype.parseFromString;
    let read = 0;
    DOMParser.prototype.parseFromString = function (text, type) { if (text.length >= size) read++; return real.call(this, text, type); };
    try { expect(open(f).slides.map((s) => s.notes)).toEqual(['', '', '']); } finally { DOMParser.prototype.parseFromString = real; }
    expect(read).toBe(1);
  });
  it('slides and notes missing from the file are said', async () => {
    const one = open(hurt(await deck(), /^ppt\/slides\/slide2\.xml$/, true));
    expect(one.slides.map((s) => s.notes)).toEqual(['Note 1', 'Note 3']);
    expect(one.warnings).toContain('A slide is missing from this file and was left out.');
    expect(open(hurt(await deck(), /^ppt\/slides\/slide[23]\.xml$/, true)).warnings).toContain('2 slides are missing from this file and were left out.');
    expect(open(hurt(await deck(), /^ppt\/notesSlides\/notesSlide1\.xml$/, true)).warnings).toContain('The speaker notes of some slides were damaged in this file or missing from it. The slides were read without them.');
  });
});

describe('Excel: links to other workbooks, rich values and sheets', () => {
  const link = (file: string) => `<externalLink xmlns="${M}"><externalBook xmlns:r="${R}" r:id="rId1"><sheetNames><sheetName val="Sheet1"/></sheetNames><sheetDataSet><sheetData sheetId="0"><row r="1"><cell r="A1"><v>7</v></cell></row></sheetData></sheetDataSet></externalBook><!-- ${file} --></externalLink>`;
  const linked = (): Files => unzipSync(zip({
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>',
    '_rels/.rels': rels([['r1', 'officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml': `<workbook xmlns="${M}" xmlns:r="${R}"><sheets><sheet name="One" sheetId="1" r:id="s1"/><sheet name="Two" sheetId="2" r:id="s2"/></sheets><externalReferences><externalReference r:id="e1"/><externalReference r:id="e2"/></externalReferences></workbook>`,
    'xl/_rels/workbook.xml.rels': rels([['s1', 'worksheet', 'worksheets/sheet1.xml'], ['s2', 'worksheet', 'worksheets/sheet2.xml'], ['e1', 'externalLink', 'externalLinks/externalLink1.xml'], ['e2', 'externalLink', 'externalLinks/externalLink2.xml']]),
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${M}"><sheetData><row r="1"><c r="A1"><f>[2]Sheet1!A1</f><v>7</v></c></row></sheetData></worksheet>`,
    'xl/worksheets/sheet2.xml': `<worksheet xmlns="${M}"><sheetData><row r="1"><c r="A1"><v>2</v></c></row></sheetData></worksheet>`,
    'xl/externalLinks/externalLink1.xml': link('stock'), 'xl/externalLinks/_rels/externalLink1.xml.rels': rels([['rId1', 'externalLinkPath', 'Stock.xlsx', true]]),
    'xl/externalLinks/externalLink2.xml': link('prices'), 'xl/externalLinks/_rels/externalLink2.xml.rels': rels([['rId1', 'externalLinkPath', 'Prices.xlsx', true]]),
  }));
  const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
  const LINK = 'A link to another workbook was damaged in this file or missing from it. The link was kept, without the values Excel saved with it.';
  const LOST = 'A link to another workbook was damaged in this file or missing from it, so that workbook’s name is not known. The link was kept as one to "Missing workbook.xlsx", so that formulas that use the file’s other links still read the right workbooks.';
  /** The files a saved workbook links to, in the order its formulas number them. */
  const linksOf = (saved: Uint8Array): string[] => {
    const f = unzipSync(saved), book = strFromU8(f['xl/workbook.xml']), wb = strFromU8(f['xl/_rels/workbook.xml.rels']);
    return [...book.matchAll(/<externalReference r:id="([^"]+)"/g)].map(([, id]) => {
      const target = /Target="([^"]+)"/.exec(wb.split('<Relationship ').find((x) => x.includes(`Id="${id}"`))!)![1], name = target.split('/').pop()!;
      expect(() => { const d = new DOMParser().parseFromString(strFromU8(f[`xl/externalLinks/${name}`]), 'application/xml'); if (d.getElementsByTagName('parsererror').length) throw new Error('not XML'); }).not.toThrow();
      return /Target="([^"]+)"/.exec(strFromU8(f[`xl/externalLinks/_rels/${name}.rels`]))![1];
    });
  };

  it('sound links are kept as they are', async () => {
    const got = await readXlsx(zip(linked()));
    expect(got.warnings).not.toContain(LINK);
    expect(linksOf(await writeXlsx(got.book, pictures))).toEqual(['Stock.xlsx', 'Prices.xlsx']);
  });
  it.each([
    ['damaged', /externalLink1\.xml$/, false, 'Stock.xlsx'],
    ['missing', /externalLinks\/externalLink1\.xml$/, true, 'Stock.xlsx'],
    ['with damaged relationships', /externalLink1\.xml\.rels$/, false, 'Missing workbook.xlsx'],
    ['without its relationships', /externalLink1\.xml\.rels$/, true, 'Missing workbook.xlsx'],
  ] as const)('%s: a link keeps its place, so formulas still read the right workbook', async (_, which, gone, first) => {
    const got = await readXlsx(zip(hurt(linked(), which, gone)));
    expect(got.warnings.filter((w) => w.startsWith('A link to'))).toEqual([first === 'Stock.xlsx' ? LINK : LOST]);
    const saved = await writeXlsx(got.book, pictures);
    expect(linksOf(saved)).toEqual([first, 'Prices.xlsx']);
    expect(strFromU8(unzipSync(saved)['xl/worksheets/sheet1.xml'])).toContain('[2]Sheet1!A1');
  });
  it('a damaged link with only a web link among its relationships names no workbook', async () => {
    const f = hurt(linked(), /externalLink1\.xml$/);
    f['xl/externalLinks/_rels/externalLink1.xml.rels'] = strToU8(rels([['rId1', 'hyperlink', 'https://example.com/', true]]));
    const got = await readXlsx(zip(f));
    expect(got.warnings.filter((w) => w.startsWith('A link to'))).toEqual([LOST]);
    expect(linksOf(await writeXlsx(got.book, pictures))).toEqual(['Missing workbook.xlsx', 'Prices.xlsx']);
  });
  it('a damaged link with only the long path of its workbook keeps the name', async () => {
    const f = hurt(linked(), /externalLink1\.xml$/);
    f['xl/externalLinks/_rels/externalLink1.xml.rels'] = strToU8(rels([['rId1', 'externalLinkPath', 'file:///C:/Data/Stock.xlsx', true]]).replace('/externalLinkPath"', '/externalLinkLongPath"'));
    expect(linksOf(await writeXlsx((await readXlsx(zip(f))).book, pictures))).toEqual(['file:///C:/Data/Stock.xlsx', 'Prices.xlsx']);
  });
  it('a link with another one in a comment before it is sound', async () => {
    const f = linked(), at = 'xl/externalLinks/externalLink1.xml';
    f[at] = strToU8(strFromU8(f[at]).replace('<externalBook ', '<!-- <externalBook r:id="oldId"/> --><externalBook '));
    const got = await readXlsx(zip(f));
    expect(got.warnings).not.toContain(LINK);
    const saved = await writeXlsx(got.book, pictures);
    expect(linksOf(saved)).toEqual(['Stock.xlsx', 'Prices.xlsx']);
    expect(Object.entries(unzipSync(saved)).filter(([n, b]) => /externalLinks\/[^/]*\.xml$/.test(n) && strFromU8(b).includes('<v>7</v>'))).toHaveLength(2);
  });
  it('damaged content types leave sound links as they are', async () => {
    const got = await readXlsx(zip(hurt(linked(), /^\[Content_Types\]\.xml$/)));
    expect(got.warnings).not.toContain(LINK);
    const saved = unzipSync(await writeXlsx(got.book, pictures));
    expect(linksOf(zipSync(saved))).toEqual(['Stock.xlsx', 'Prices.xlsx']);
    expect(strFromU8(saved['[Content_Types].xml']).split('externalLink+xml')).toHaveLength(3);
  });
  it('content types nested too deep are left out unread, and that is said', async () => {
    const f = linked();
    f['[Content_Types].xml'] = strToU8(`${'<a>'.repeat(6000)}${'</a>'.repeat(6000)}`);
    const got = await readXlsx(zip(f));
    expect(got.warnings).toContain(DEEP_KEPT);
    expect(got.warnings).not.toContain(LINK);
    expect(linksOf(await writeXlsx(got.book, pictures))).toEqual(['Stock.xlsx', 'Prices.xlsx']);
  });
  it('a link listed twice, or to a part that is no link, keeps its place', async () => {
    const list = async (more: string, id: string, target: string, type = 'externalLink') => {
      const f = linked();
      f['xl/workbook.xml'] = strToU8(strFromU8(f['xl/workbook.xml']).replace('<externalReferences>', `<externalReferences>${more}`));
      f['xl/_rels/workbook.xml.rels'] = strToU8(strFromU8(f['xl/_rels/workbook.xml.rels']).replace('</Relationships>', `<Relationship Id="${id}" Type="${R}/${type}" Target="${target}"/></Relationships>`));
      return linksOf(await writeXlsx((await readXlsx(zip(f))).book, pictures));
    };
    const one = '<externalReference r:id="zz"/>';
    expect(await list(one, 'zz', 'externalLinks/externalLink1.xml')).toEqual(['Stock.xlsx', 'Stock.xlsx', 'Prices.xlsx']);
    expect(await list(one, 'zz', 'styles.xml')).toEqual(['Missing workbook.xlsx', 'Stock.xlsx', 'Prices.xlsx']);
    expect(await list(`<externalReference/>${one}`, 'zz', 'externalLinks/externalLink3.xml')).toEqual(['Missing workbook.xlsx', 'Missing workbook.xlsx', 'Stock.xlsx', 'Prices.xlsx']);
  });
  it('a large link listed again keeps its place without its values, and so do the links after it', async () => {
    const f = linked();
    f['xl/externalLinks/externalLink1.xml'] = strToU8(strFromU8(f['xl/externalLinks/externalLink1.xml']).replace('</externalLink>', `<!--${' '.repeat(6_000_000)}--></externalLink>`));
    f['xl/workbook.xml'] = strToU8(strFromU8(f['xl/workbook.xml']).replace(/(<externalReference [^>]*\/>)/, '$1$1'));
    const got = await readXlsx(zip(f));
    expect(got.warnings.some((w) => w.startsWith('This workbook uses the same part'))).toBe(true);
    expect(got.warnings).not.toContain(LINK);
    expect(linksOf(await writeXlsx(got.book, pictures))).toEqual(['Stock.xlsx', 'Stock.xlsx', 'Prices.xlsx']);
  });
  it('a great many links that name no part are cut, and said', async () => {
    const f = linked();
    f['xl/workbook.xml'] = strToU8(strFromU8(f['xl/workbook.xml']).replace('</externalReferences>', `${'<externalReference/>'.repeat(20_000)}</externalReferences>`));
    const got = await readXlsx(zip(f));
    expect(got.book.externalLinks).toHaveLength(1002);
    expect(got.warnings).toContain('This workbook lists more links to other workbooks than can be kept. The last ones were left out.');
  });
  it('a sheet missing from the file is said', async () => {
    const got = await readXlsx(zip(hurt(linked(), /sheet2\.xml$/, true)));
    expect(got.book.sheets.map((s) => s.cells.size)).toEqual([1, 0]);
    expect(got.warnings).toContain('Some sheets are missing from this file; they were left empty.');
  });
  it('damaged rich values are left out, not written back', async () => {
    const RD = 'http://schemas.microsoft.com/office/2017/06/relationships', files = linked();
    files['xl/_rels/workbook.xml.rels'] = strToU8(strFromU8(files['xl/_rels/workbook.xml.rels']).replace('</Relationships>', `<Relationship Id="v" Type="${RD}/rdRichValue" Target="richData/rdrichvalue.xml"/><Relationship Id="m" Type="${R}/sheetMetadata" Target="metadata.xml"/></Relationships>`));
    files['xl/metadata.xml'] = strToU8(`<metadata xmlns="${M}"><metadataTypes count="1"><metadataType name="XLRICHVALUE"/></metadataTypes><valueMetadata count="1"><bk><rc t="1" v="0"/></bk></valueMetadata></metadata>`);
    files['xl/worksheets/sheet2.xml'] = strToU8(`<worksheet xmlns="${M}"><sheetData><row r="1"><c r="A1" t="e" vm="1"><v>#VALUE!</v></c></row></sheetData></worksheet>`);
    files['xl/richData/rdrichvalue.xml'] = strToU8('<rvData xmlns="http://schemas.microsoft.com/office/spreadsheetml/2017/richdata" count="1"><rv s="0"><v>0</v></rv></rvData>');
    const parts = async (f: Files) => Object.keys(unzipSync(await writeXlsx((await readXlsx(zip(f))).book, pictures))).filter((n) => n.startsWith('xl/richData/'));
    expect(await parts(files)).toEqual(['xl/richData/rdrichvalue.xml']);
    expect(await parts(hurt(files, /rdrichvalue\.xml$/))).toEqual([]);
  });
  it('damaged document properties that no relationship names are said', async () => {
    const wb = new Workbook();
    wb.sheets[0].setInput(0, 0, '5');
    const files = hurt(unzipSync(await writeXlsx(wb, pictures)), /docProps\/app\.xml$/);
    files['_rels/.rels'] = strToU8(strFromU8(files['_rels/.rels']).replace(/<Relationship [^>]*app\.xml[^>]*\/>/, ''));
    expect((await readXlsx(zip(files))).warnings).toEqual(['Something in this file that Chemweave only keeps for other programs, such as an add-in\'s settings or the file\'s properties, was damaged or missing and was left out.']);
  });
});

describe('Word: parts missing from the file', () => {
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const word = (more: [string, string, string][], body: string, parts: Record<string, string> = {}) => zip({
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
    '_rels/.rels': rels([['r1', 'officeDocument', 'word/document.xml']]),
    'word/_rels/document.xml.rels': rels(more),
    'word/document.xml': `<w:document xmlns:w="${W}" xmlns:r="${R}"><w:body>${body}</w:body></w:document>`,
    ...parts,
  });
  const text = '<w:p><w:r><w:t>Text</w:t></w:r></w:p>';
  const footed = `${text}<w:sectPr><w:footerReference w:type="default" r:id="f"/></w:sectPr>`;
  const FOOTER = 'A header or footer is missing from this file; the rest was read.';
  it('a footer, or the footnotes, are said', async () => {
    const footer = await readDocx(word([['f', 'footer', 'footer1.xml']], footed));
    expect(footer.warnings).toEqual([FOOTER]);
    expect((await readDocx(word([['f', 'footer', 'footer1.xml']], footed, { 'word/footer1.xml': `<w:ftr xmlns:w="${W}">${text}</w:ftr>` }))).warnings).toEqual([]);
    // (one for a first page the section has none of is no loss)
    expect((await readDocx(word([['f', 'footer', 'footer1.xml']], footed.replace('default', 'first')))).warnings).toEqual([]);
    // (a damaged one two sections name is damaged both times, not missing)
    const twice = `<w:p><w:pPr><w:sectPr><w:footerReference w:type="default" r:id="f"/></w:sectPr></w:pPr></w:p>${footed}`;
    expect((await readDocx(word([['f', 'footer', 'footer1.xml']], twice, { 'word/footer1.xml': '<broken>' }))).warnings).toEqual(['A header or footer of this file was damaged and was left out; the text was read.']);
    const noted = await readDocx(word([['n', 'footnotes', 'footnotes.xml']], '<w:p><w:r><w:t>Text</w:t></w:r><w:r><w:footnoteReference w:id="2"/></w:r></w:p>'));
    expect(noted.warnings).toContain('The footnotes or endnotes of this file were damaged or missing and were left out; the text was read.');
  });
});
