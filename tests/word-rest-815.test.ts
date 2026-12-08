// @vitest-environment jsdom
//
// Word files (coordinators #815, the rest of the Word batch): a structure pasted into Word as a
// picture comes back turned and flipped as Word shows it; tracked changes inside an equation keep
// a structure with no text (an empty fraction) and each run's own author and time, take a marked
// structure away whole, and drop what was deleted inside an inserted equation as Word does; a
// table inside a table cell takes its percent widths from the cell, not the page. Word files are
// built here in code, the way Word writes them (simulated, not made in Word).
import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc } from '../src/model';
import { itemsToEmf, withDrawing } from '../src/render/emf';
import { VecPath } from '../src/render/vector';
import { dataUrl } from '../src/render/images';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { writeDocx, readDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, paraFromStyle, runStyleOf, OBJECT_CHAR, type DocText, type DocObject } from '../src/document/document';
import { decideEverywhere, parseRev, revText } from '../src/document/revisions';
import type { ParaStyle, TableData } from '../src/model';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const deps: DocxDeps = { async picture() { return { png: PNG, w: 80, h: 40 }; }, async svgToPng() { return new Uint8Array(); } };
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';

/** A Word file of this body, on a Letter page with 1-inch margins (468 pt of text across). */
function wordFile(body: string): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>'),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`),
  });
}

const docXml = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['word/document.xml']);

// ---------------------------------------------------------------- 1. a structure pasted as a picture

/** Ethanol, C2H6O (PubChem CID 702): its three heavy atoms, C, C and O, as CDXML. */
function ethanol(): string {
  const doc = new Doc();
  doc.bulk(() => {
    const c1 = doc.addAtom(100, 100), c2 = doc.addAtom(112.5, 92.8), o = doc.addAtom(125, 100, 8);
    doc.addBond(c1.id, c2.id);
    doc.addBond(c2.id, o.id);
  });
  return writeCdxml(doc, { name: 'Clipboard.cdxml' });
}

/** The picture copied from here with the drawing inside it (a line, as a metafile). */
function pastedPicture(): Uint8Array {
  const p = new VecPath();
  p.moveTo(10, 10); p.lineTo(40, 10);
  return withDrawing(itemsToEmf([{ kind: 'path', segs: p.segs, stroke: { color: '#000000', width: 0.6, cap: 'round', join: 'round' } }], { x1: 0, y1: 0, x2: 60, y2: 20 }), ethanol());
}

describe('a structure pasted into Word as a picture', () => {
  it('comes back turned and flipped as Word shows the picture', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    d.objects = { 1: { kind: 'picture', src: dataUrl(pastedPicture(), 'image/x-emf'), w: 60, h: 20, px: { w: 80, h: 27 }, rot: 90, flipH: true } };
    d.runs = [objectRun(1, n)];
    d.paras = [paraFromStyle(d.styles.Normal, {})];
    const bytes = await writeDocx(d, deps);
    // (Word's a:xfrm on the picture: the turn and the flip)
    expect(docXml(bytes)).toMatch(/<a:xfrm rot="5400000" flipH="1">/);
    const { doc } = await readDocx(bytes, { cdxml: (text) => readCdxml(text).doc.contents() });
    const o = Object.values(doc.objects)[0];
    expect(o.kind).toBe('drawing');
    if (o.kind !== 'drawing') return;
    // (ethanol's heavy atoms, two carbons and an oxygen: PubChem CID 702, C2H6O)
    expect(o.contents.atoms.length).toBe(3);
    expect([o.rot, o.flipH ?? false, o.flipV ?? false]).toEqual([90, true, false]);
  });
});

// ---------------------------------------------------------------- 2. tracked changes in an equation

const A = { author: 'Researcher', date: '2026-01-05T10:00:00Z' }, B = { author: 'Reviewer', date: '2026-01-06T11:00:00Z' };
const mark = (kind: 'ins' | 'del', who: typeof A, id: number) => `<w:${kind} w:id="${id}" w:author="${who.author}" w:date="${who.date}"/>`;
const mathRuns = (d: DocText) => d.runs.filter((r) => r.obj !== undefined && d.objects[r.obj]?.kind === 'math');
const mathsOf = (d: DocText) => mathRuns(d).map((r) => [(d.objects[r.obj!] as { tex: string }).tex, parseRev(r.rev)?.kind, parseRev(r.rev)?.author]);

/** One paragraph with an equation in it, tracked as `rev`. */
function withEquation(tex: string, rev: string): DocText {
  const d = newDocument();
  const n = runStyleOf(d.styles.Normal);
  const objects: Record<number, DocObject> = { 1: { kind: 'math', tex } };
  return { ...d, objects, runs: [{ ...n, text: OBJECT_CHAR, obj: 1, rev }], paras: [paraFromStyle(d.styles.Normal, {}) as ParaStyle] };
}

describe('tracked changes inside an equation', () => {
  it('keep an inserted equation with no text of its own (an empty fraction) inserted when saved', async () => {
    const t = withEquation('\\frac{}{}', revText({ kind: 'ins', ...A }));
    const out = await writeDocx(t, deps);
    // Word marks a structure in its properties' control character (ECMA-376 Part 1, 22.1.2.23 ctrlPr)
    expect(docXml(out)).toMatch(/<m:fPr><m:ctrlPr><w:ins [^>]*w:author="Researcher"[^>]*><w:rPr\/><\/w:ins><\/m:ctrlPr><\/m:fPr>/);
    const { doc } = await readDocx(out);
    expect(mathsOf(doc)).toEqual([['\\frac{}{}', 'ins', 'Researcher']]);
  });

  it('read a structure Word marks as inserted in its m:ctrlPr as inserted', async () => {
    const f = `<m:f><m:fPr><m:ctrlPr><w:ins w:id="1" w:author="Researcher" w:date="${A.date}"><w:rPr/></w:ins></m:ctrlPr></m:fPr><m:num/><m:den/></m:f>`;
    const { doc } = await readDocx(wordFile(`<w:p><m:oMath><m:r><m:t>x=</m:t></m:r>${f}</m:oMath></w:p>`));
    expect(mathsOf(doc)).toEqual([['x=', 'del', 'Researcher'], ['x=\\frac{}{}', 'ins', 'Researcher']]);
  });

  it('keep each run\'s own author and time when several people changed one equation, and save them so', async () => {
    const eq = `<w:p><m:oMath><m:r><m:t>x=</m:t></m:r><m:r><w:rPr>${mark('ins', A, 1)}</w:rPr><m:t>a</m:t></m:r><m:r><w:rPr>${mark('ins', B, 2)}</w:rPr><m:t>b</m:t></m:r></m:oMath></w:p>`;
    const { doc } = await readDocx(wordFile(eq));
    expect(mathsOf(doc)).toEqual([['x=', 'del', 'Researcher'], ['x=ab', 'ins', 'Researcher']]);
    const out = await writeDocx(doc, deps);
    const xml = docXml(out);
    // the a by Researcher, the b by Reviewer, each at its own time
    const runOf = (who: typeof A, ch: string) => `w:author="${who.author}" w:date="${who.date}"/></w:rPr><m:t xml:space="preserve">${ch}</m:t>`;
    expect(xml).toContain(runOf(A, 'a'));
    expect(xml).toContain(runOf(B, 'b'));
    // and the same again when read back
    const { doc: back } = await readDocx(out);
    expect(mathsOf(back)).toEqual(mathsOf(doc));
    const again = docXml(await writeDocx(back, deps));
    expect(again).toContain(runOf(B, 'b'));
  });

  it('inside an inserted stretch, drop what was deleted in it, so Reject All leaves nothing and Accept All the accepted equation, as in Word', async () => {
    // (text inserted and then deleted is in neither view, ECMA-376 Part 1, 17.13.5)
    const insWrap = `<w:ins w:id="9" w:author="Researcher" w:date="${A.date}">`;
    const eq = `<w:p>${insWrap}<m:oMath><m:r><m:t>x=</m:t></m:r><m:r><w:rPr>${mark('del', B, 3)}</w:rPr><m:t>1</m:t></m:r><m:r><m:t>2</m:t></m:r></m:oMath></w:ins></w:p>`;
    const { doc } = await readDocx(wordFile(eq));
    expect(mathsOf(doc)).toEqual([['x=2', 'ins', 'Researcher']]);
    expect(mathsOf(decideEverywhere(doc, false))).toEqual([]);
    expect(mathsOf(decideEverywhere(doc, true)).map((m) => m[0])).toEqual(['x=2']);
  });

  it('take a structure marked in its m:ctrlPr away with all it holds in the view it is not in', async () => {
    // a fraction inserted round text not marked itself: Reject All gives "x=", not "x=ab"
    const f = (ctrl: string) => `<m:f><m:fPr><m:ctrlPr>${ctrl}</m:ctrlPr></m:fPr><m:num><m:r><m:t>a</m:t></m:r></m:num><m:den><m:r><m:t>b</m:t></m:r></m:den></m:f>`;
    const eq = (ctrl: string) => wordFile(`<w:p><m:oMath><m:r><m:t>x=</m:t></m:r>${f(ctrl)}</m:oMath></w:p>`);
    const ins = `<w:ins w:id="1" w:author="Researcher" w:date="${A.date}"><w:rPr/></w:ins>`;
    const { doc } = await readDocx(eq(ins));
    expect(mathsOf(doc)).toEqual([['x=', 'del', 'Researcher'], ['x=\\frac{a}{b}', 'ins', 'Researcher']]);
    expect(mathsOf(decideEverywhere(doc, false)).map((m) => m[0])).toEqual(['x=']);
    expect(mathsOf(decideEverywhere(doc, true)).map((m) => m[0])).toEqual(['x=\\frac{a}{b}']);
    // and one inserted and then deleted (w:del inside the w:ins) is in neither view
    const both = `<w:ins w:id="1" w:author="Researcher" w:date="${A.date}"><w:del w:id="2" w:author="Reviewer" w:date="${B.date}"><w:rPr/></w:del></w:ins>`;
    const { doc: gone } = await readDocx(eq(both));
    expect(mathsOf(gone)).toEqual([['x=', undefined, undefined]]);
  });

  it('read many structures marked in their m:ctrlPr without slowing down', async () => {
    // (each marked structure found in the copy once, not by a search of the whole equation)
    const f = `<m:f><m:fPr><m:ctrlPr><w:ins w:id="1" w:author="Researcher" w:date="${A.date}"><w:rPr/></w:ins></m:ctrlPr></m:fPr><m:num><m:r><m:t>a</m:t></m:r></m:num><m:den><m:r><m:t>b</m:t></m:r></m:den></m:f>`;
    const file = wordFile(`<w:p><m:oMath><m:r><m:t>x=</m:t></m:r>${f.repeat(1500)}</m:oMath></w:p>`);
    const start = performance.now();
    const { doc } = await readDocx(file);
    expect(performance.now() - start).toBeLessThan(4000);
    expect(mathsOf(doc).map((m) => m[0].length > 2)).toEqual([false, true]);
  }, 60_000);
});

// ---------------------------------------------------------------- 3. a table inside a table cell

const cell = (body: string, w = '<w:tcW w:w="2000" w:type="dxa"/>') => `<w:tc><w:tcPr>${w}</w:tcPr>${body}</w:tc>`;
const p = (s: string) => `<w:p><w:r><w:t>${s}</w:t></w:r></w:p>`;
const tablesOf = (d: DocText) => Object.values(d.objects).filter((o): o is { kind: 'table'; table: TableData } => o.kind === 'table').map((o) => o.table.cols);

describe('a table inside a table cell', () => {
  it('takes its percent widths from the cell, not the page', async () => {
    // an outer table of two 100 pt columns; in its first cell a table with no grid whose two
    // cells are 50% each (w:tcW in fiftieths of a percent, ECMA-376 Part 1, 17.18.107)
    const inner = `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/></w:tblPr><w:tr>${cell(p('a'), '<w:tcW w:w="2500" w:type="pct"/>')}${cell(p('b'), '<w:tcW w:w="2500" w:type="pct"/>')}</w:tr></w:tbl>`;
    const outer = `<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid><w:tr>${cell(inner + '<w:p/>')}${cell(p('c'))}</w:tr></w:tbl>`;
    const { doc } = await readDocx(wordFile(`${outer}<w:p/>`));
    const tables = Object.values(doc.objects).filter((o): o is { kind: 'table'; table: TableData } => o.kind === 'table').map((o) => o.table.cols);
    expect(tables).toContainEqual([100, 100]);
    // half of the 100 pt cell each, not half of the page's 468 pt
    expect(tables).toContainEqual([50, 50]);
  });

  it('takes them from the cell\'s own width when its grid columns have none', async () => {
    const inner = `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/></w:tblPr><w:tr>${cell(p('a'), '<w:tcW w:w="2500" w:type="pct"/>')}${cell(p('b'), '<w:tcW w:w="2500" w:type="pct"/>')}</w:tr></w:tbl>`;
    const outer = `<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="0"/><w:gridCol w:w="0"/></w:tblGrid><w:tr>${cell(inner + '<w:p/>')}${cell(p('c'))}</w:tr></w:tbl>`;
    const { doc } = await readDocx(wordFile(`${outer}<w:p/>`));
    // half of the cell's 100 pt (w:tcW 2000 twentieths), not of the page's 468 pt
    expect(tablesOf(doc)).toContainEqual([50, 50]);
  });
});
