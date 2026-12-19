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
});
