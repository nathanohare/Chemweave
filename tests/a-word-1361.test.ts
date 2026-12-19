// @vitest-environment jsdom
//
// Word, RTF, OpenDocument and PowerPoint files: what is read when things are nested past the most
// levels kept (the text stays), and the one-pass depth check made before a part is parsed. Files are
// built here (tests/hostile-office-files.ts); nothing was made by another program.
import { describe, it, expect } from 'vitest';
import { readDocx } from '../src/io/docx-read';
import { readRtf } from '../src/io/rtf';
import { readPptx } from '../src/io/pptx-read';
import { readOdt } from '../src/io/odt';
import { flatRuns } from '../src/document/document';
import * as rt from '../src/richtext';
import type { TextRun } from '../src/model';
import { nestedDeeperThan } from '../src/io/xml';
import { odtOf, slideOf, wordOf } from './hostile-office-files';

const nest = (n: number, wrap: (inner: string) => string, core: string) => { let s = core; for (let i = 0; i < n; i++) s = wrap(s); return s; };
const text = (t: Parameters<typeof flatRuns>[0]) => rt.plainText(flatRuns(t));

describe('a part nested too deep is found before it is parsed', () => {
  it('counts start tags, not end tags, empty tags, comments, CDATA or quoted values', () => {
    expect(nestedDeeperThan('<a><b><c/></b></a>', 2)).toBe(false);
    expect(nestedDeeperThan('<a><b><c></c></b></a>', 2)).toBe(true);
    // a '>' or '/>' inside a quoted value, a comment or CDATA is no tag's end
    expect(nestedDeeperThan('<a t="x>y"><b u=\'/>\'><c v="a/"/></b></a>', 2)).toBe(false);
    expect(nestedDeeperThan('<a><!-- <b><c> --><![CDATA[<b><c>]]><?pi <b><c> ?></a>', 1)).toBe(false);
    // siblings don't add up
    expect(nestedDeeperThan('<r>' + '<a><b/></a>'.repeat(5000) + '</r>', 3)).toBe(false);
  });

  it('refuses a Word, OpenDocument or PowerPoint part nested more than 5,000 deep, with its own message', async () => {
    const deep = nest(5_001, (i) => `<w:customXml>${i}</w:customXml>`, '<w:p/>');
    await expect(readDocx(wordOf(deep))).rejects.toThrow('word/document.xml cannot be read: it has parts nested more than 5,000 levels deep.');
    expect(() => readOdt(odtOf(nest(5_001, (i) => `<text:section>${i}</text:section>`, '<text:p/>')))).toThrow('content.xml cannot be read: it has parts nested more than 5,000 levels deep.');
    expect(() => readPptx(slideOf(nest(5_001, (i) => `<p:grpSp>${i}</p:grpSp>`, '')))).toThrow('ppt/slides/slide1.xml cannot be read: it has parts nested more than 5,000 levels deep.');
  });

  it('every reader of XML text without its DOCTYPE shares the check: a parser error, before it is parsed (Supporting Information import, kept rich values)', async () => {
    const { parseNoDoctype } = await import('../src/io/xml');
    const deep = (n: number) => nest(n, (i) => `<a>${i}</a>`, 'x');
    expect(parseNoDoctype(deep(2_000)).getElementsByTagName('parsererror')).toHaveLength(0);
    expect(parseNoDoctype(deep(5_001)).getElementsByTagName('parsererror')).toHaveLength(1);
    // the Supporting Information readers say why
    const { readDocx: readSourceDocx } = await import('../src/si/ms-read');
    const { readSiDocx } = await import('../src/si/si-import-read');
    const word = wordOf(nest(5_001, (i) => `<w:customXml>${i}</w:customXml>`, '<w:p/>'));
    expect(readSourceDocx('example.docx', word).error).toBe('“example.docx” cannot be read: it has parts nested more than 5,000 levels deep.');
    expect(readSiDocx('example.docx', word).error).toBe('“example.docx” cannot be read: it has parts nested more than 5,000 levels deep.');
   }, 60_000);
});

describe('nested past the most levels kept, the text is read', () => {
  it('Word: tables more than 64 deep in table cells are read as their paragraphs', async () => {
    const P = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
    let body = P('deepest');
    for (let i = 70; i >= 1; i--) body = `<w:tbl><w:tr><w:tc>${P(`level ${i}`)}${body}</w:tc></w:tr></w:tbl>`;
    const { doc, warnings } = await readDocx(wordOf(body));
    const got = text(doc);
    for (const t of ['level 1', 'level 64', 'level 65', 'level 70', 'deepest']) expect(got).toContain(t);
    expect(warnings).toContain('Tables nested more than 64 levels deep were read as paragraphs: their text is kept, their cells are not.');
    // a few tables deep are tables, with no such note
    const shallow = await readDocx(wordOf(nest(3, (i) => `<w:tbl><w:tr><w:tc>${i}</w:tc></w:tr></w:tbl>`, P('x'))));
    expect(shallow.warnings.join(' ')).not.toContain('64 levels');
  });

  it('Word: text in links, content controls and tracked changes more than 200 deep is read as plain text', async () => {
    const run = (t: string) => `<w:r><w:t>${t}</w:t></w:r>`;
    let inner = run('deepest');
    for (let i = 300; i >= 1; i--) inner = i % 3 === 0 ? `<w:hyperlink w:anchor="a">${run(`l${i}`)}${inner}</w:hyperlink>` : i % 3 === 1 ? `<w:sdt><w:sdtContent>${run(`c${i}`)}${inner}</w:sdtContent></w:sdt>` : `<w:ins w:id="${i}" w:author="Researcher">${run(`i${i}`)}${inner}</w:ins>`;
    const { doc, warnings } = await readDocx(wordOf(`<w:p>${inner}</w:p>`));
    const got = text(doc);
    for (const t of ['c1', 'i2', 'l3', 'l201', 'c298', 'deepest']) expect(got).toContain(t);
    expect(warnings).toContain('Text nested more than 200 levels deep (in content controls, links, tracked changes or text boxes) was read as plain text.');
  });

  it('Word: past the most levels, a choice of contents is read once (its fallback), and a deleted table row is left out', async () => {
    const P = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
    const alt = (choice: string, fallback: string) => `<mc:AlternateContent><mc:Choice Requires="w14">${choice}</mc:Choice><mc:Fallback>${fallback}</mc:Fallback></mc:AlternateContent>`;
    // tables 70 deep, the deepest holding a choice between paragraphs and a row deleted with tracked changes on
    const deleted = `<w:tr><w:trPr><w:del w:id="9" w:author="Researcher" w:date="2026-01-01T00:00:00Z"/></w:trPr><w:tc>${P('gone row')}</w:tc></w:tr>`;
    let body = `<w:tbl><w:tr><w:tc>${alt(P('choice para'), P('fallback para'))}</w:tc></w:tr>${deleted}</w:tbl>`;
    for (let i = 70; i >= 1; i--) body = `<w:tbl><w:tr><w:tc>${P(`level ${i}`)}${body}</w:tc></w:tr></w:tbl>`;
    const tables = text((await readDocx(wordOf(body))).doc);
    expect(tables.split('fallback para')).toHaveLength(2);
    expect(tables).not.toContain('choice para');
    expect(tables).not.toContain('gone row');
    // runs in content controls 210 deep: past 200 they are plain text, and a choice in them is read once
    const run = (t: string) => `<w:r><w:t>${t}</w:t></w:r>`;
    const runs = text((await readDocx(wordOf(`<w:p>${nest(210, (i) => `<w:sdt><w:sdtContent>${i}</w:sdtContent></w:sdt>`, alt(run('choice run'), run('fallback run')))}</w:p>`))).doc);
    expect(runs.split('fallback run')).toHaveLength(2);
    expect(runs).not.toContain('choice run');
    // a run's choices nested 300 deep, text beside each: every level's text, once, past 200 as plain text
    const chain = nest(300, (i) => `<mc:AlternateContent><mc:Fallback><w:t>a</w:t>${i}</mc:Fallback></mc:AlternateContent>`, '<w:t>end</w:t>');
    const { doc, warnings } = await readDocx(wordOf(`<w:p><w:r>${chain}</w:r></w:p>`));
    expect(text(doc).replace(/\s/g, '')).toBe(`${'a'.repeat(300)}end`);
    expect(warnings).toContain('Text nested more than 200 levels deep (in content controls, links, tracked changes or text boxes) was read as plain text.');
  });

  it('Word and PowerPoint: an equation nested past the most levels is read, the deepest part as its text', async () => {
    const { ommlToTex, MAX_MATH_NESTING } = await import('../src/document/math');
    const M = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
    const omath = (n: number) => new DOMParser().parseFromString(`<m:oMath xmlns:m="${M}">${nest(n, (i) => `<m:d><m:e>${i}</m:e></m:d>`, '<m:r><m:t>x</m:t></m:r>')}</m:oMath>`, 'application/xml').documentElement;
    // a few brackets deep: all of them
    expect(ommlToTex(omath(3))).toBe('\\left(\\left(\\left(x\\right)\\right)\\right)');
    // 1,000 deep: brackets for the first levels, then the text inside
    const deep = ommlToTex(omath(1_000));
    expect(deep.split('\\left(')).toHaveLength(MAX_MATH_NESTING + 1);
    expect(deep).toContain('x');
  }, 30_000);

  it('PowerPoint: what is in groups more than 32 deep is kept, in the group round them', () => {
    const SP = '<p:sp><p:nvSpPr><p:cNvPr id="3" name="t"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="127000" cy="127000"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:p><a:r><a:t>deepest</a:t></a:r></a:p></p:txBody></p:sp>';
    const read = readPptx(slideOf(nest(40, (i) => `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="2" name="g"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${i}</p:grpSp>`, SP)));
    expect(JSON.stringify(read.slides[0].contents)).toContain('deepest');
    expect(read.warnings.join(' ')).toContain('Groups nested more than 32 levels deep were read as one group');
  });

  it('RTF: footnotes and text boxes more than 8 deep are read as the text of the one round them', () => {
    const notes = Array.from({ length: 12 }, (_, i) => `{\\footnote note${i + 1} `).join('') + '}'.repeat(12);
    const { doc, warnings } = readRtf(new TextEncoder().encode(`{\\rtf1\\ansi body${notes}\\par}`));
    const got = text(doc);
    for (let i = 1; i <= 12; i++) expect(got).toContain(`note${i}`);
    expect(warnings).toContain('Notes and text boxes nested more than 8 levels deep were read as the text of the one round them.');
  });
});

describe('command line ▸ a Word picture keeps its crop and picture corrections', () => {
  it('reads a cropped, brightened picture with its crop and corrections, as the app does', async () => {
    const { readOffice } = await import('../src/cli/office');
    const { writeDocx } = await import('../src/io/docx-write');
    const { newDocument, objectRun, paraFromStyle, runStyleOf } = await import('../src/document/document');
    // (a 1 × 1 PNG, written by hand to the PNG specification)
    const PNG1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/w8AAgMBApH3oiYAAAAASUVORK5CYII=';
    const base = newDocument();
    const crop = { l: 0.25, t: 0.1, r: 0, b: 0.2 };
    const t = { ...base, runs: [objectRun(1, runStyleOf(base.styles.Normal))], paras: [paraFromStyle(base.styles.Normal, {})], objects: { 1: { kind: 'picture' as const, src: PNG1, w: 120, h: 80, crop, fx: { bright: 0.2 } } } };
    const bytes = await writeDocx(t, { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } });
    // (as the app reads it)
    const pic = Object.values((await readDocx(bytes)).doc.objects).find((o) => o.kind === 'picture');
    expect(pic).toMatchObject({ crop, fx: { bright: 0.2 } });
    const [d] = await readOffice('example.docx', bytes, 'Example');
    const shape = [...d!.doc.shapes.values()].find((s) => s.kind === 'picture');
    expect(shape).toMatchObject({ crop, fx: { bright: 0.2 } });
    // so an SVG made from it leaves the picture out and says so, rather than squeezing the whole picture into the cropped frame
    const { writeDrawing } = await import('../src/cli/ops');
    expect((await writeDrawing(d!, 'svg')).notes.join(' ')).toContain('1 cropped picture was left out of the SVG file');
  }, 30_000);
});

describe("Word and PowerPoint ▸ an embedded object whose picture can't be made is still saved", () => {
  // (an Office file of its own, kept as a part: these bytes stand in for it, as the writer copies them as they are)
  const data = `data:application/octet-stream;base64,${btoa('PK example workbook bytes')}`;
  const embed = { prog: 'Excel.Sheet.12', part: 'package' as const, ext: 'xlsx', data };
  // (an SVG picture, which the writer has no converter for here)
  const SVG = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>')}`;

  it('Word: a gray stand-in shows it, its part is kept and it is said so', async () => {
    const { writeDocx } = await import('../src/io/docx-write');
    const { newDocument, objectRun, paraFromStyle, runStyleOf } = await import('../src/document/document');
    const { unzipSync } = await import('fflate');
    const base = newDocument();
    for (const src of [SVG, 'not a picture']) {
      const notes: string[] = [];
      const t = { ...base, runs: [objectRun(1, runStyleOf(base.styles.Normal))], paras: [paraFromStyle(base.styles.Normal, {})], objects: { 1: { kind: 'picture' as const, src, w: 120, h: 80, embed } } };
      const files = unzipSync(await writeDocx(t, { async picture() { return null; }, warn: (w: string) => notes.push(w) }));
      const parts = Object.keys(files);
      expect(parts.filter((k) => k.startsWith('word/embeddings/'))).toHaveLength(1);
      expect(parts.filter((k) => k.startsWith('word/media/'))).toHaveLength(1);
      expect(new TextDecoder().decode(files['word/document.xml'])).toContain('ProgID="Excel.Sheet.12"');
      expect(notes).toContain("An embedded object's picture could not be drawn, so it was saved as a gray box; the object itself is kept.");
    }
  });

  it('PowerPoint: a gray stand-in shows it, its part is kept and it is said so', async () => {
    const { writePptx } = await import('../src/io/pptx-write');
    const { Deck } = await import('../src/deck/deck');
    const { Doc } = await import('../src/model');
    const { unzipSync } = await import('fflate');
    const deck = Deck.design(new Doc(), { w: 720, h: 405 });
    const slide = new Doc();
    slide.bulk(() => { slide.addShape({ kind: 'picture', x1: 10, y1: 10, x2: 130, y2: 90, src: 'not a picture', embed }); });
    const notes: string[] = [];
    const bytes = await writePptx({ size: deck.size, master: deck.master, slides: [{ layout: 'blank', doc: slide, notes: '' }] }, { async picture() { return null; }, async svgToPng() { return null; }, notes } as never);
    const parts = Object.keys(unzipSync(bytes));
    expect(parts.filter((k) => k.startsWith('ppt/embeddings/'))).toHaveLength(1);
    expect(notes).toContain("An embedded object's picture could not be drawn, so it was saved as a gray box; the object itself is kept.");
  });

  it('PowerPoint: an SVG picture is drawn as a PNG for it, not replaced by the gray stand-in', async () => {
    const { writePptx } = await import('../src/io/pptx-write');
    const { Deck } = await import('../src/deck/deck');
    const { Doc } = await import('../src/model');
    const { unzipSync } = await import('fflate');
    const deck = Deck.design(new Doc(), { w: 720, h: 405 });
    const slide = new Doc();
    slide.bulk(() => { slide.addShape({ kind: 'picture', x1: 10, y1: 10, x2: 130, y2: 90, src: SVG, embed }); });
    const notes: string[] = [];
    // (the converter's PNG: these bytes stand in for it, as the writer copies them as they are)
    const drawn = new TextEncoder().encode('drawn png bytes');
    const sizes: number[][] = [];
    const bytes = await writePptx({ size: deck.size, master: deck.master, slides: [{ layout: 'blank', doc: slide, notes: '' }] }, { async picture() { return null; }, async svgToPng(_s: string, w: number, h: number) { sizes.push([w, h]); return drawn; }, notes } as never);
    const files = unzipSync(bytes);
    const media = Object.keys(files).filter((k) => k.startsWith('ppt/media/'));
    expect(media).toHaveLength(1);
    expect(new TextDecoder().decode(files[media[0]])).toBe('drawn png bytes');
    // (300 dots per inch: 120 × 80 points)
    expect(sizes).toEqual([[500, 333]]);
    expect(notes).toEqual([]);
  });

  it("Word and PowerPoint: an object whose own data can't be read goes in as its picture, and it is said so", async () => {
    const { writeDocx } = await import('../src/io/docx-write');
    const { writePptx } = await import('../src/io/pptx-write');
    const { newDocument, objectRun, paraFromStyle, runStyleOf } = await import('../src/document/document');
    const { Deck } = await import('../src/deck/deck');
    const { Doc } = await import('../src/model');
    const { unzipSync } = await import('fflate');
    const PNG1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/w8AAgMBApH3oiYAAAAASUVORK5CYII=';
    const damaged = { ...embed, data: 'not data' };
    const said = "An embedded object's own data could not be read, so only its picture was saved; the object itself was not kept.";
    const base = newDocument();
    const notes: string[] = [];
    const t = { ...base, runs: [objectRun(1, runStyleOf(base.styles.Normal))], paras: [paraFromStyle(base.styles.Normal, {})], objects: { 1: { kind: 'picture' as const, src: PNG1, w: 120, h: 80, embed: damaged } } };
    const word = Object.keys(unzipSync(await writeDocx(t, { async picture() { return null; }, warn: (w: string) => notes.push(w) })));
    expect(word.filter((k) => k.startsWith('word/embeddings/'))).toEqual([]);
    expect(word.filter((k) => k.startsWith('word/media/'))).toHaveLength(1);
    expect(notes).toContain(said);
    const deck = Deck.design(new Doc(), { w: 720, h: 405 });
    const slide = new Doc();
    slide.bulk(() => { slide.addShape({ kind: 'picture', x1: 10, y1: 10, x2: 130, y2: 90, src: PNG1, embed: damaged }); });
    const pNotes: string[] = [];
    const ppt = Object.keys(unzipSync(await writePptx({ size: deck.size, master: deck.master, slides: [{ layout: 'blank', doc: slide, notes: '' }] }, { async picture() { return null; }, async svgToPng() { return null; }, notes: pNotes } as never)));
    expect(ppt.filter((k) => k.startsWith('ppt/embeddings/'))).toEqual([]);
    expect(ppt.filter((k) => k.startsWith('ppt/media/'))).toHaveLength(1);
    expect(pNotes).toContain(said);
  });
});

describe('outside review: nesting past the most levels kept', () => {
  const P = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
  const run = (t: string) => `<w:r><w:t>${t}</w:t></w:r>`;
  const fld = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`;
  const sdt = (i: string) => `<w:sdt><w:sdtContent>${i}</w:sdtContent></w:sdt>`;

  it('Word: a footnote referring to itself twice opens at once, its text read once and the references in it left out', async () => {
    const { zipSync, strToU8 } = await import('fflate');
    const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
    const ref = '<w:r><w:footnoteReference w:id="1"/></w:r>';
    const u8 = (s: string) => new Uint8Array(strToU8(s));
    const bytes = zipSync({
      '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
      '_rels/.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
      'word/_rels/document.xml.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}footnotes" Target="footnotes.xml"/></Relationships>`),
      'word/document.xml': u8(`<?xml version="1.0"?><w:document ${W}><w:body><w:p>${run('body')}${ref}</w:p><w:sectPr/></w:body></w:document>`),
      // (the note refers to itself twice: read each time, that doubled at each level, about 100 levels before the depth limit)
      'word/footnotes.xml': u8(`<?xml version="1.0"?><w:footnotes ${W}><w:footnote w:id="1"><w:p>${run('note text')}${ref}${ref}</w:p></w:footnote></w:footnotes>`),
    });
    const start = Date.now();
    const { doc, warnings } = await readDocx(bytes);
    expect(Date.now() - start).toBeLessThan(5_000);
    const note = Object.values(doc.objects).filter((o) => o.kind === 'note');
    expect(note).toHaveLength(1);
    expect(rt.plainText((note[0] as { runs: TextRun[] }).runs)).toBe('note text');
    expect(warnings).toContain('Some pictures, structures, equations, fields (such as page numbers and caption numbers) and other objects inside footnotes and endnotes were left out.');
  }, 20_000);

  it('Word: a field begun outside text nested past 200 levels and ended inside it ends there, the text after it kept', async () => {
    // (its result and end 210 content controls deep: read as plain text, which went past the field's separator and end)
    const body = `<w:p>${run('before')}${fld('begin')}<w:r><w:instrText> AUTHOR </w:instrText></w:r>${nest(210, sdt, `${fld('separate')}${run('shown')}${fld('end')}`)}${run('after')}</w:p>${P('next paragraph')}`;
    const got = text((await readDocx(wordOf(body))).doc);
    expect(got).toContain('after');
    expect(got).toContain('next paragraph');
  });

  it('Word: a line break in a field code nested past 200 levels does not break the paragraph', async () => {
    const plain = text((await readDocx(wordOf(`<w:p>${run('before')}${fld('begin')}<w:r><w:instrText> AUTHOR </w:instrText></w:r>${fld('end')}${run('after')}</w:p>`))).doc);
    const body = `<w:p>${run('before')}${fld('begin')}${nest(210, sdt, '<w:r><w:instrText> AUTHOR </w:instrText><w:br/></w:r>')}${fld('end')}${run('after')}</w:p>`;
    expect(text((await readDocx(wordOf(body))).doc)).toBe(plain);
  });

  it('Word: tables more than 64 deep leave out text deleted or moved away with tracked changes', async () => {
    const gone = `<w:moveFrom w:id="7" w:author="Researcher"><w:p><w:r><w:t>moved away</w:t></w:r></w:p></w:moveFrom><w:del w:id="8" w:author="Researcher"><w:p><w:r><w:t>deleted para</w:t></w:r></w:p></w:del>`;
    let body = `${P('deepest')}${gone}`;
    for (let i = 70; i >= 1; i--) body = `<w:tbl><w:tr><w:tc>${P(`level ${i}`)}${body}</w:tc></w:tr></w:tbl>`;
    const got = text((await readDocx(wordOf(body))).doc);
    expect(got).toContain('deepest');
    expect(got).not.toContain('moved away');
    expect(got).not.toContain('deleted para');
  });

  it('Word: a table cell inside two controls round it is read, as a row inside them is', async () => {
    const cell = `<w:tc>${P('wrapped cell')}</w:tc>`;
    const body = `<w:tbl><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc>${P('plain cell')}</w:tc><w:sdt><w:sdtContent><w:customXml>${cell}</w:customXml></w:sdtContent></w:sdt></w:tr></w:tbl>`;
    const { doc } = await readDocx(wordOf(body));
    expect(JSON.stringify(doc.objects)).toContain('wrapped cell');
  });

  it('Word: a table row of 60,000 cells is cut at the most columns at once, the cells past it not read', async () => {
    const tc = '<w:tc><w:p><w:r><w:t>c</w:t></w:r></w:p></w:tc>';
    const start = Date.now();
    const { warnings } = await readDocx(wordOf(`<w:tbl><w:tr>${tc.repeat(60_000)}</w:tr></w:tbl>`));
    // (each cell's column summed again from the row's start took time growing with the square of the cells)
    expect(Date.now() - start).toBeLessThan(8_000);
    expect(warnings.join(' ')).toMatch(/column/i);
  }, 60_000);

  it('Word: a table cell of 130,000 list items opens', async () => {
    const { zipSync, strToU8 } = await import('fflate');
    const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
    const u8 = (s: string) => new Uint8Array(strToU8(s));
    const item = '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>i</w:t></w:r></w:p>';
    const bytes = zipSync({
      '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
      '_rels/.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
      'word/_rels/document.xml.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}numbering" Target="numbering.xml"/></Relationships>`),
      'word/numbering.xml': u8(`<?xml version="1.0"?><w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`),
      'word/document.xml': u8(`<?xml version="1.0"?><w:document ${W}><w:body><w:tbl><w:tr><w:tc>${item.repeat(130_000)}</w:tc></w:tr></w:tbl><w:sectPr/></w:body></w:document>`),
    });
    await expect(readDocx(bytes)).resolves.toBeTruthy();
  }, 120_000);

  const SP = (t: string) => `<p:sp><p:nvSpPr><p:cNvPr id="3" name="t"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="127000" cy="127000"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:p><a:r><a:t>${t}</a:t></a:r></a:p></p:txBody></p:sp>`;
  const group = (inner: string, hidden = false) => `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="2" name="g"${hidden ? ' hidden="1"' : ''}/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${inner}</p:grpSp>`;

  it('PowerPoint: a hidden group more than 32 deep hides what is in it', () => {
    const tree = nest(35, (i) => group(i), group(nest(4, (i) => group(i), SP('deepest')), true) + SP('shown'));
    const caps = [...readPptx(slideOf(tree)).slides[0].contents.captions];
    const deepest = caps.find((c) => JSON.stringify(c).includes('deepest'));
    const shown = caps.find((c) => JSON.stringify(c).includes('shown'));
    expect(deepest?.hidden).toBe(true);
    expect(shown?.hidden).toBeFalsy();
  });

  it('PowerPoint: a choice of contents more than 32 deep is chosen as one less deep is (a newer chart from its choice)', () => {
    const chartex = '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="c"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="0" y="0"/><a:ext cx="127000" cy="127000"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/drawing/2014/chartex"/></a:graphic></p:graphicFrame>';
    const alt = `<mc:AlternateContent><mc:Choice Requires="cx1">${chartex}</mc:Choice><mc:Fallback>${SP('fallback picture')}</mc:Fallback></mc:AlternateContent>`;
    const shallow = JSON.stringify(readPptx(slideOf(nest(3, (i) => group(i), alt))).slides[0].contents);
    const deep = JSON.stringify(readPptx(slideOf(nest(40, (i) => group(i), alt))).slides[0].contents);
    expect(shallow).not.toContain('fallback picture');
    expect(deep).not.toContain('fallback picture');
  });

  it('Equations: digits read as the text of an equation nested too deep are joined in one pass, and nested m:t text is read once', async () => {
    const { ommlToTex, parseMath } = await import('../src/document/math');
    const M = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
    // 200,000 digits, one number: joined digit by digit, that took time growing with the square of its length
    const start = Date.now();
    const tree = parseMath('1'.repeat(200_000));
    expect(Date.now() - start).toBeLessThan(5_000);
    expect(tree).toMatchObject({ t: 'sym', s: '1'.repeat(200_000) });
    expect(parseMath('12.5+3')).toMatchObject({ t: 'row', kids: [{ s: '12.5' }, { s: '+' }, { s: '3' }] });
    // a malformed m:t inside m:t, past the most levels: each text once
    const deep = new DOMParser().parseFromString(`<m:oMath xmlns:m="${M}">${nest(130, (i) => `<m:d><m:e>${i}</m:e></m:d>`, `<m:r><m:t>a${nest(50, (i) => `<m:t>${i}</m:t>`, 'b')}</m:t></m:r>`)}</m:oMath>`, 'application/xml').documentElement;
    expect(ommlToTex(deep).replace(/\\left\(|\\right\)/g, '')).toBe('ab');
  }, 30_000);

  it('RTF: \\ftnalt in a footnote nested too deep does not make the one round it an endnote', () => {
    const notes = Array.from({ length: 8 }, (_, i) => `{\\footnote note${i + 1} `).join('') + '{\\footnote\\ftnalt deep }' + '}'.repeat(8);
    const { doc } = readRtf(new TextEncoder().encode(`{\\rtf1\\ansi body${notes}\\par}`));
    const ends = JSON.stringify(doc).match(/"end":true/g) ?? [];
    expect(ends).toHaveLength(0);
  });

  it('SVG text and CDXML nested more than 5,000 deep are refused before they are parsed', async () => {
    const { checkedSvgText, parseSvgText } = await import('../src/io/xml');
    const { readCdxml } = await import('../src/io/cdxml');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg">${nest(5_001, (i) => `<g>${i}</g>`, '')}</svg>`;
    expect(checkedSvgText(svg)).toBeNull();
    expect(parseSvgText(svg).getElementsByTagName('parsererror').length).toBeGreaterThan(0);
    expect(checkedSvgText(`<svg xmlns="http://www.w3.org/2000/svg">${nest(10, (i) => `<g>${i}</g>`, '')}</svg>`)).not.toBeNull();
    const start = Date.now();
    expect(() => readCdxml(`<CDXML>${nest(20_000, (i) => `<group>${i}</group>`, '')}</CDXML>`)).toThrow('nested too deeply');
    expect(Date.now() - start).toBeLessThan(2_000);
  }, 60_000);
});

describe('outside review: embedded objects and pictures', () => {
  it('an embedded object not kept is told on AutoSave too, and only once its picture is saved', async () => {
    const { isPictureNote, OBJECT_LOST_NOTE, PICTURE_LOST_NOTE } = await import('../src/io/picture-note');
    expect(isPictureNote(OBJECT_LOST_NOTE)).toBe(true);
    const { writeDocx } = await import('../src/io/docx-write');
    const { newDocument, objectRun, paraFromStyle, runStyleOf } = await import('../src/document/document');
    // (data that is no embedded object's: it can't be read)
    const embed = { prog: 'Excel.Sheet.12', part: 'package' as const, ext: 'xlsx', data: 'not data' };
    const base = newDocument();
    const notes: string[] = [];
    const t = { ...base, runs: [objectRun(1, runStyleOf(base.styles.Normal))], paras: [paraFromStyle(base.styles.Normal, {})], objects: { 1: { kind: 'picture' as const, src: 'not a picture', w: 120, h: 80, embed } } };
    await writeDocx(t, { async picture() { return null; }, warn: (w: string) => notes.push(w) });
    expect(notes).toContain(PICTURE_LOST_NOTE);
    expect(notes).not.toContain(OBJECT_LOST_NOTE);
    const { writePptx } = await import('../src/io/pptx-write');
    const { Deck } = await import('../src/deck/deck');
    const { Doc } = await import('../src/model');
    const deck = Deck.design(new Doc(), { w: 720, h: 405 });
    const slide = new Doc();
    slide.bulk(() => { slide.addShape({ kind: 'picture', x1: 10, y1: 10, x2: 130, y2: 90, src: 'not a picture', embed }); });
    const told: string[] = [];
    await writePptx({ size: deck.size, master: deck.master, slides: [{ layout: 'blank', doc: slide, notes: '' }] }, { async picture() { return null; }, async svgToPng() { return null; }, notes: told } as never);
    expect(told).toContain(PICTURE_LOST_NOTE);
    expect(told).not.toContain(OBJECT_LOST_NOTE);
    // its picture written: said the object was not kept
    // (a 1 × 1 PNG, written by hand to the PNG specification)
    const PNG1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/w8AAgMBApH3oiYAAAAASUVORK5CYII=';
    const kept: string[] = [];
    await writeDocx({ ...t, objects: { 1: { ...t.objects[1], src: PNG1 } } }, { async picture() { return null; }, warn: (w: string) => kept.push(w) });
    expect(kept).toContain(OBJECT_LOST_NOTE);
    expect(kept).not.toContain(PICTURE_LOST_NOTE);
    const slide2 = new Doc();
    slide2.bulk(() => { slide2.addShape({ kind: 'picture', x1: 10, y1: 10, x2: 130, y2: 90, src: PNG1, embed }); });
    const told2: string[] = [];
    await writePptx({ size: deck.size, master: deck.master, slides: [{ layout: 'blank', doc: slide2, notes: '' }] }, { async picture() { return null; }, async svgToPng() { return null; }, notes: told2 } as never);
    expect(told2).toContain(OBJECT_LOST_NOTE);
    expect(told2).not.toContain(PICTURE_LOST_NOTE);
  });

  it('command line: a Word picture cut to a shape is left out with its reason, and one with corrections says they are not drawn', async () => {
    const { readOffice } = await import('../src/cli/office');
    const { writeDrawing } = await import('../src/cli/ops');
    const { writeDocx } = await import('../src/io/docx-write');
    const { newDocument, objectRun, paraFromStyle, runStyleOf } = await import('../src/document/document');
    // (a 1 × 1 PNG, written by hand to the PNG specification)
    const PNG1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/w8AAgMBApH3oiYAAAAASUVORK5CYII=';
    const base = newDocument();
    const fileOf = (fx: object) => writeDocx({ ...base, runs: [objectRun(1, runStyleOf(base.styles.Normal))], paras: [paraFromStyle(base.styles.Normal, {})], objects: { 1: { kind: 'picture' as const, src: PNG1, w: 120, h: 80, fx } } }, { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } });
    const [cut] = await readOffice('example.docx', await fileOf({ shape: 'ellipse' }), 'Example');
    await expect(writeDrawing(cut!, 'png')).rejects.toThrow('1 picture cut to a shape, with a color made see-through or its background removed was left out');
    const [bright] = await readOffice('example.docx', await fileOf({ bright: 0.2 }), 'Example');
    expect((await writeDrawing(bright!, 'png')).notes.join(' ')).toContain('1 picture was drawn without its picture corrections');
  }, 30_000);
});
