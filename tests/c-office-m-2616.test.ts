// @vitest-environment jsdom
//
// Word, PowerPoint and RTF files and the Document: what a review of the merged fixes found on 28 December 2026. Every file
// is built here (simulated, not made by Word or PowerPoint): WordprocessingML, PresentationML and DrawingML as ECMA-376
// part 1, control words as Rich Text Format 1.9.1 (Drawing Object Properties) and [MS-ODRAW] 2.3 describe them.

import { checkedOwn } from '../src/document/own-clip';
import { describe, it, expect, vi } from 'vitest';
import { docMode } from './doc-mode-harness';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { contentsAlt } from '../src/accessibility';
import { newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { cdxmlToCdx } from '../src/io/cdx';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import * as kept from '../src/io/kept-parts';
import { chemdrawObject, CHEMDRAW_PROG } from '../src/io/ole-object';
import { NS, PackageReader, isMadeAlt, structureAltText } from '../src/io/ooxml';
import { readPptx, type PptxRead } from '../src/io/pptx-read';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { RepeatRoom } from '../src/io/repeat-room';
import { readRtf } from '../src/io/rtf';
import { withDrawing } from '../src/render/emf';
import { cellsPicture } from '../src/render/object-picture';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { Workbook } from '../src/sheet/workbook';
import { dimerUnit } from '../src/text/charge-digits';
import * as rt from '../src/richtext';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"/>';
const deps: DocxDeps = { async picture() { return { png: PNG, svg: SVG, w: 40, h: 30 }; }, async svgToPng() { return PNG; }} as unknown as DocxDeps;
const opts: PptxOptions = {
  async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: SVG, box: { x1: b.x1 - 1, y1: b.y1 - 1, x2: b.x2 + 1, y2: b.y2 + 1 } } : null; },
  async svgToPng() { return PNG; },
};
const ethane = (alt?: string) => { const d = new Doc(); d.bulk(() => { const a = d.addAtom(100, 100), b = d.addAtom(112.5, 107.2); d.addBond(a.id, b.id); if (alt) d.updateAtom(a.id, { alt }); }); return d; };
const S1 = 'ppt/slides/slide1.xml';
const docsOf = (got: PptxRead): Doc[] => got.slides.map((s) => { const d = new Doc(); d.style = { ...got.master.drawing }; d.restoreContents(s.contents); return d; });
const saveDeck = (doc: Doc, extra: Partial<DeckData> = {}) => { const deck = Deck.blank(new Doc()); return writePptx({ size: deck.size, master: deck.master, slides: [{ id: 1, layout: 'blank', doc, notes: '' }], ...extra } as DeckData, opts); };
const saveRead = (got: PptxRead) => writePptx({ size: got.size, master: got.master, settings: got.settings, oleKept: got.oleKept, slides: docsOf(got).map((doc, i) => ({ ...got.slides[i], doc })) } as unknown as DeckData, { ...opts, prog: CHEMDRAW_PROG } as PptxOptions);
const descrs = (b: Uint8Array) => [...strFromU8(unzipSync(b)[S1]).matchAll(/<p:cNvPr[^>]*? descr="([^"]*)"/g)].map((m) => m[1]);
const withPart = (b: Uint8Array, path: string, f: (xml: string) => string): Uint8Array => {
  const files = unzipSync(b), was = strFromU8(files[path]), now = f(was);
  expect(now).not.toBe(was);
  return zipSync({ ...files, [path]: strToU8(now) });
};

describe('alt text of drawings in Word and PowerPoint files', () => {
  /** A deck with one ChemDraw object that another program put there, holding `cdxml`. */
  const chemdrawDeck = async (cdxml: string, descr: string): Promise<Uint8Array> => {
    const files = unzipSync(await saveDeck(new Doc())), E = 12700, xf = (t: string) => `<${t}><a:off x="${300 * E}" y="${200 * E}"/><a:ext cx="${120 * E}" cy="${60 * E}"/></${t}>`;
    files[S1] = strToU8(strFromU8(files[S1]).replace('</p:spTree>', `<p:graphicFrame xmlns:a="${NS.a}" xmlns:r="${NS.r}"><p:nvGraphicFramePr><p:cNvPr id="40" name="Object 3" descr="${descr}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${xf('p:xfrm')}` +
      `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole"><p:oleObj name="CS ChemDraw Drawing" r:id="rIdOle" imgW="${120 * E}" imgH="${60 * E}" progId="${CHEMDRAW_PROG}"><p:embed/>` +
      `<p:pic><p:nvPicPr><p:cNvPr id="0" name=""/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rIdImg"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xf('a:xfrm')}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:oleObj></a:graphicData></a:graphic></p:graphicFrame></p:spTree>`));
    const rels = 'ppt/slides/_rels/slide1.xml.rels', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    files[rels] = strToU8(strFromU8(files[rels]).replace('</Relationships>', `<Relationship Id="rIdOle" Type="${R}/oleObject" Target="../embeddings/oleObject9.bin"/><Relationship Id="rIdImg" Type="${R}/image" Target="../media/image99.png"/></Relationships>`));
    files['[Content_Types].xml'] = strToU8(strFromU8(files['[Content_Types].xml']).replace(/(<Types[^>]*>)/, '$1<Default Extension="bin" ContentType="application/vnd.openxmlformats-officedocument.oleObject"/>').replace(/^((?!Extension="png").)*$/s, (x) => x.replace(/(<Types[^>]*>)/, '$1<Default Extension="png" ContentType="image/png"/>')));
    files['ppt/embeddings/oleObject9.bin'] = chemdrawObject(cdxmlToCdx(cdxml), CHEMDRAW_PROG);
    files['ppt/media/image99.png'] = PNG;
    return zipSync(files);
  };
  const page = (inner: string) => `<?xml version="1.0"?><CDXML BoundingBox="0 0 200 200"><page>${inner}</page></CDXML>`;

  it('a ChemDraw object with one shape or one arrow in it keeps its own when it is saved unchanged', async () => {
    for (const inner of [
      '<graphic id="5" BoundingBox="160 140 100 100" GraphicType="Rectangle" RectangleType="Plain"/>',
      '<arrow id="6" BoundingBox="100 98 160 102" Z="6" FillType="None" ArrowheadHead="Full" ArrowheadType="Solid" Head3D="160 100 0" Tail3D="100 100 0"/>',
    ]) {
      const saved = await saveRead(readPptx(await chemdrawDeck(page(inner), 'Reactor sketch')));
      expect(descrs(saved), inner).toEqual(['Reactor sketch']);
      // (and once more, from the file saved here)
      expect(descrs(await saveRead(readPptx(saved))), inner).toEqual(['Reactor sketch']);
    }
  });
  it('words added after the description made from a structure stay, and that description alone is still none', async () => {
    const more = 'Chemical structure (SMILES): CC; batch 7, keep cold';
    for (const alt of [undefined, 'My note']) {
      const d: DocText = { ...newDocument(), runs: [objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'drawing', contents: ethane(alt).contents() } as DocObject } };
      const files = await writeDocx(d, deps), xml = 'word/document.xml';
      const got = async (b: Uint8Array) => { const [o] = Object.values((await readDocx(b)).doc.objects); return o.kind === 'drawing' ? o.alt ?? contentsAlt(o.contents) : null; };
      expect(await got(files)).toBe(alt);
      expect(await got(withPart(files, xml, (x) => x.replace(/ descr="[^"]*"/g, ` descr="${more}"`)))).toBe(more);
    }
    const deck = await saveDeck(ethane());
    expect(contentsAlt(docsOf(readPptx(deck))[0].contents())).toBeUndefined();
    expect(contentsAlt(docsOf(readPptx(withPart(deck, S1, (x) => x.replace(/ descr="[^"]*"/g, ` descr="${more}"`))))[0].contents())).toBe(more);
  });
  it('every description made from a structure is known as one', () => {
    for (const s of [null, 'CC', 'C[C@H](O)F |&1:1|', 'C[C@H](O)F |o1:1|', 'C[C@H](O)[C@H](O)F |&1:1,o2:3|', 'CC |Sg:n:0,1:n:ht|', 'CC.O |Sg:n:0,1:n:ht|', 'C[C@H](O)F |&1:1,Sg:n:0,1:n:ht|']) expect(isMadeAlt(structureAltText(s)), String(s)).toBe(true);
    // (a file of before those were said in words)
    expect(isMadeAlt('Chemical structure (SMILES): C[C@H](O)F |&1:1|')).toBe(true);
    expect(isMadeAlt('Chemical structure (SMILES): CC.O, with a polymer with each repeat unit written once')).toBe(true);
    for (const s of ['Chemical structure (SMILES): CC.', 'Chemical structure (SMILES): CC used in step 2', 'Chemical structure (SMILES): CC, racemic sample', 'Chemical structure (SMILES): CCO;batch-7']) expect(isMadeAlt(s), s).toBe(false);
  });
  it('a drawing pasted into PowerPoint as a metafile keeps the one its structure has', async () => {
    const files = unzipSync(await saveDeck(new Doc())), E = 12700;
    // (a metafile of two records, a header and an end, [MS-EMF] 2.3.4.2 and 2.3.4.1: the drawing rides in it as a copy from here puts it)
    const emf = new Uint8Array(108), v = new DataView(emf.buffer);
    v.setUint32(0, 1, true); v.setUint32(4, 88, true); [0, 0, 100, 60, 0, 0, 2646, 1588].forEach((n, i) => v.setInt32(8 + 4 * i, n, true));
    v.setUint32(40, 0x464d4520, true); v.setUint32(44, 0x10000, true); v.setUint32(48, 108, true); v.setUint32(52, 2, true); v.setUint16(56, 1, true);
    v.setInt32(72, 1000, true); v.setInt32(76, 600, true); v.setInt32(80, 265, true); v.setInt32(84, 159, true);
    v.setUint32(88, 14, true); v.setUint32(92, 20, true); v.setUint32(104, 20, true);
    const { writeCdxml } = await import('../src/io/cdxml-write');
    const d = ethane('Our ethane');
    files['ppt/media/image98.emf'] = withDrawing(emf, writeCdxml(d));
    files[S1] = strToU8(strFromU8(files[S1]).replace('</p:spTree>', `<p:pic xmlns:a="${NS.a}" xmlns:r="${NS.r}"><p:nvPicPr><p:cNvPr id="41" name="Picture 4"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rIdE"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${100 * E}" y="${100 * E}"/><a:ext cx="${15 * E}" cy="${10 * E}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:spTree>`));
    const rels = 'ppt/slides/_rels/slide1.xml.rels';
    files[rels] = strToU8(strFromU8(files[rels]).replace('</Relationships>', `<Relationship Id="rIdE" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image98.emf"/></Relationships>`));
    files['[Content_Types].xml'] = strToU8(strFromU8(files['[Content_Types].xml']).replace(/(<Types[^>]*>)/, '$1<Default Extension="emf" ContentType="image/x-emf"/>'));
    const [slide] = docsOf(readPptx(zipSync(files)));
    expect(slide.atoms.size).toBe(2);
    expect(contentsAlt(slide.contents())).toBe('Our ethane');
    // (one taken off a structure's picture saved here stays off)
    const own = await saveDeck(ethane('Our ethane'));
    expect(contentsAlt(docsOf(readPptx(own))[0].contents())).toBe('Our ethane');
    expect(contentsAlt(docsOf(readPptx(withPart(own, S1, (x) => x.replace(/ descr="[^"]*"/g, ''))))[0].contents())).toBeUndefined();
  });
});

describe('Word and RTF files', () => {
  const RT = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const wordFile = (body: string) => zipSync(Object.fromEntries(Object.entries({
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    '_rels/.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RT}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/document.xml': `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${RT}"><w:body>${body}<w:sectPr/></w:body></w:document>`,
  }).map(([k, v]) => [k, new Uint8Array(strToU8(v))])));
  const FLD = (t: string) => `<w:r><w:fldChar w:fldCharType="${t}"/></w:r>`, I = (t: string, tag = 'instrText') => `<w:r><w:${tag} xml:space="preserve">${t}</w:${tag}></w:r>`;
  const DEL = (x: string) => `<w:del w:id="5" w:author="Researcher" w:date="2026-01-02T03:04:00Z">${x}</w:del>`;

  it('a part deleted from a field\'s instruction with Track Changes is no part of it', async () => {
    const field = async (inner: string) => { const { doc } = await readDocx(wordFile(`<w:p>${inner}</w:p>`)); return Object.values(doc.objects).map((o) => (o.kind === 'field' ? [o.instr, o.text] : [o.kind])); };
    expect(await field(FLD('begin') + I('EQ \\o(A') + DEL(I(',SECRET', 'delInstrText')) + I(',B)') + FLD('end'))).toEqual([['EQ \\o(A,B)', 'AB']]);
    // (one with nothing else left, its characters not deleted, is still the field)
    expect((await field(FLD('begin') + DEL(I(' PAGE ', 'delInstrText')) + FLD('separate') + '<w:r><w:t>3</w:t></w:r>' + FLD('end')))).toHaveLength(1);
    // (a field deleted whole keeps its own)
    expect((await field(DEL(FLD('begin') + I('EQ \\o(A,B)', 'delInstrText') + FLD('end'))))[0]?.[0]).toBe('EQ \\o(A,B)');
  });
  it('a picture held only by an RTF shape\'s properties is rotated and flipped as the shape is', () => {
    const HEX = '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489';
    const sp = (n: string, v: string | number) => `{\\sp{\\sn ${n}}{\\sv ${v}}}`;
    const read = (props: string) => {
      const text = `{\\rtf1\\ansi Before {\\shp{\\*\\shpinst\\shpleft0\\shptop0\\shpright800\\shpbottom600${sp('shapeType', 75)}${sp('pib', `{\\pict\\pngblip\\picw40\\pich30\\picwgoal800\\pichgoal600 ${HEX}}`)}${props}}} after}`;
      const [o] = Object.values(readRtf(Uint8Array.from(text, (c) => c.charCodeAt(0))).doc.objects);
      return o?.kind === 'picture' ? [o.rot, o.flipH, o.flipV] : null;
    };
    expect(read('')).toEqual([undefined, undefined, undefined]);
    expect(read(sp('rotation', 90 * 65536) + sp('fFlipH', 1) + sp('fFlipV', 1))).toEqual([90, true, true]);
    expect(read(sp('rotation', -45 * 65536) + sp('fFlipH', 0))).toEqual([315, undefined, undefined]);
  });
  it('a Word file\'s text is gone through once for the ChemDraw objects of all its headers', async () => {
    const drawing = (alt: string) => ({ kind: 'drawing', contents: ethane().contents(), alt }) as DocObject;
    const bodies = { header: { runs: [objectRun(3, {})], paras: [{}] }, footer: { runs: [objectRun(4, {})], paras: [{}] }, firstHeader: { runs: [objectRun(5, {})], paras: [{}] } };
    const base = newDocument(), d = { ...base, runs: [objectRun(1, {}), objectRun(2, {})], paras: [{}], objects: Object.fromEntries([1, 2, 3, 4, 5].map((i) => [i, drawing(`Figure ${i}`)])), hf: { ...base.hf, firstPage: true, bodies } } as unknown as DocText;
    const cdx = cdxmlToCdx('<?xml version="1.0"?><CDXML BoundingBox="0 0 20 10"><page><fragment><n id="1" p="0 0"/><n id="2" p="12.5 7.2"/><b B="1" E="2"/></fragment></page></CDXML>');
    const bytes = await writeDocx(d, { ...deps, chemdrawObjects: true, cdx: () => cdx } as unknown as DocxDeps);
    expect(strFromU8(unzipSync(bytes)['word/document.xml'])).toContain('OLEObject');
    const xml = vi.spyOn(PackageReader.prototype, 'xml');
    try {
      const { doc } = await readDocx(bytes);
      expect(Object.values(doc.objects).map((o) => (o.kind === 'drawing' ? o.alt : o.kind))).toEqual(expect.arrayContaining([1, 2, 3, 4, 5].map((i) => `Figure ${i}`)));
      expect(xml.mock.calls.filter(([p]) => p === 'word/document.xml').length).toBeLessThanOrEqual(2);
    } finally { xml.mockRestore(); }
  });
});

describe('parts of Office files kept for other programs', () => {
  it('a part\'s relationships count toward how much of it is kept again', () => {
    const tree = (n: number) => ({ parts: [{ path: 'xl/charts/a.xml', xml: '<a/>' }], rels: Array.from({ length: n }, (_, i) => ({ from: 'xl/charts/a.xml', type: 't', target: 'https://example.org/', external: true, id: `r${i}` })) });
    const fits = (n: number) => { const room = new RepeatRoom(100_000), t = tree(n); let k = 0; while (k < 1000 && kept.treeFits(room, t)) k++; return k; };
    expect(fits(1)).toBe(1000);
    expect(fits(5000)).toBeLessThan(10);
  });
  it('a part\'s text is read once however many of its relationships are damaged, and one it names takes it along', () => {
    const pkg = (names: string) => new PackageReader(zipSync(Object.fromEntries(Object.entries({
      '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
      'x/a.xml': `<?xml version="1.0"?><a ${names}/>`,
      'x/_rels/a.xml.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${Array.from({ length: 50 }, (_, i) => `<Relationship Id="rId${i}" Type="t" Target="b.xml"/>`).join('')}</Relationships>`,
      'x/b.xml': '<b><c></b>',
    }).map(([k, v]) => [k, new Uint8Array(strToU8(v))]))));
    const read = (names: string) => {
      const p = pkg(names), text = vi.spyOn(p, 'text');
      const tree = kept.readTree(p, 'x/a.xml', false, () => undefined);
      return [tree && [tree.parts.length, tree.rels.length], text.mock.calls.filter(([x]) => x === 'x/a.xml').length < 6];
    };
    expect(read('n="1"')).toEqual([[1, 0], true]);
    expect(read('n="rId4x" m=\'xrId4\'')).toEqual([[1, 0], true]);
    expect(read('n="1" id="rId49"')).toEqual([null, true]);
    expect(read("n='rId3'")).toEqual([null, true]);
  });
});

describe('the Document', () => {
  type Private = { startBox(id: number): boolean; startHf(page: number, kind: 'header' | 'footer'): boolean; stopBox(): void; paste(e: unknown): Promise<void> };
  /** What a copy or cut puts on the clipboard. */
  const copied = (ta: HTMLTextAreaElement): Record<string, string> => {
    const set: Record<string, string> = {}, e = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { setData: (k: string, v: string) => { set[k] = v; }, getData: () => '', types: [], files: [] } });
    ta.dispatchEvent(e);
    return set;
  };
  const pasteOf = (set: Record<string, string>) => ({ clipboardData: { getData: (k: string) => set[k] ?? '', types: Object.keys(set), files: [], items: [] }, preventDefault: () => undefined, stopPropagation: () => undefined });

  it('a page number copied with a citation goes into another window\'s footnote as its number', async () => {
    const ref = { id: 'r-1', type: 'article', title: 'A paper', authors: [{ family: 'Author' }], year: '2020' };
    const text = { runs: [{ text: 'P=' }, objectRun(1, {}), { text: ' C=' }, objectRun(2, {})], paras: [{}], objects: { 1: { kind: 'field', code: 'page' }, 2: { kind: 'cite', refs: ['r-1'] } }, references: [ref] };
    const one = await docMode(text as never);
    one.f.ed.select(0, one.f.ed.text.length);
    const set = copied(one.ta);
    const two = await docMode({ runs: [{ text: 'Body' }, objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'note', runs: [{ text: 'N ' }] } } } as never, { readPaste: async () => ({}) });
    const p = two.dm as unknown as Private;
    p.startBox(1);
    two.f.box!.ed.setCaret(2);
    await p.paste(pasteOf(set));
    const runs = two.f.box!.ed.t.runs;
    expect(rt.plainText(runs)).toBe('N P=1 C=\ufffc');
    expect(runs.flatMap((r) => (r.obj === undefined ? [] : [two.f.t.objects[r.obj].kind]))).toEqual(['cite']);
  }, 60000);
  it('what a field shows is repeated for its copies only as far as a copy may repeat anything', () => {
    const runs = Array.from({ length: 900 }, () => objectRun(1, {}));
    const own = checkedOwn({ runs, paras: [{}], objects: { 1: { kind: 'field', code: 'page' } }, shown: { 1: 'x'.repeat(100_000) } });
    const shown = Object.values(own!.shown!).reduce((n, t) => n + t.length, 0);
    expect(own!.runs.length).toBe(900);
    expect(shown).toBeLessThanOrEqual(1_100_000);
    const few = checkedOwn({ runs: runs.slice(0, 3), paras: [{}], objects: { 1: { kind: 'field', code: 'page' } }, shown: { 1: '7' } });
    expect(Object.values(few!.shown!)).toEqual(['7', '7', '7']);
  });
  it('a drawing pasted into another document\'s header is asked about for its compound label, and stays out when that is refused', async () => {
    const hf = { bodies: { header: { runs: [{ text: 'H ' }, objectRun(1, {})], paras: [{}] } } };
    const one = await docMode({ runs: [{ text: 'Body' }], paras: [{}], objects: { 1: { kind: 'drawing', contents: ethane().contents() } }, hf } as never);
    (one.dm as unknown as Private).startHf(0, 'header');
    one.f.box!.ed.select(0, 3);
    const set = copied(one.ta);
    for (const answer of [true, false]) {
      const labelsAllow = vi.fn(async () => answer);
      const two = await docMode({ runs: [{ text: 'Other' }], paras: [{}], hf: { bodies: { header: { runs: [{ text: 'T' }], paras: [{}] } } } } as never, { readPaste: async () => ({}), labelsAllow });
      const p = two.dm as unknown as Private;
      p.startHf(0, 'header');
      two.f.box!.ed.setCaret(1);
      await p.paste(pasteOf(set));
      expect(labelsAllow).toHaveBeenCalledTimes(1);
      expect(Object.values(two.f.t.objects).map((o) => o.kind)).toEqual(answer ? ['drawing'] : []);
    }
  }, 60000);
});

describe('pictures of an embedded workbook\'s cells', () => {
  it('stay small however much raised or lowered text the cells hold, and keep it in cells of a usual length', () => {
    const picture = (rows: number, text: string) => {
      const wb = new Workbook(), s = wb.sheets[0];
      wb.edit('Fill', () => { for (let r = 0; r < rows; r++) for (let c = 0; c < 15; c++) s.setInput(r, c, text); });
      return atob(cellsPicture(wb)!.src.split('base64,')[1]);
    };
    const parts = (svg: string) => svg.split('<tspan').length - 1;
    expect(parts(picture(10, 'CH2'.repeat(300)))).toBeLessThan(21_000);
    // (150 cells of three parts each: all of them)
    expect(parts(picture(10, 'CH2Cl2 wash'))).toBeGreaterThanOrEqual(450);
    // (and a small cell beside a very long one)
    const wb = new Workbook(), s = wb.sheets[0];
    wb.edit('Fill', () => { s.setInput(0, 0, 'CH2'.repeat(10_900)); s.setInput(1, 0, 'CH2Cl2'); });
    expect(parts(atob(cellsPicture(wb)!.src.split('base64,')[1]))).toBe(4);
  });
});

describe('a complex\'s charge', () => {
  // (trifluoroacetate, one negative charge, written two ways: IUPAC Red Book 2005, IR-9 and table VII)
  it('counts TFA once, as it does O2CCF3', () => {
    expect([dimerUnit('[RuCl2(TFA)]2'), dimerUnit('[RuCl2(O2CCF3)]2')]).toEqual([true, true]);
    // (four charges on palladium(II), three on copper(I): ions)
    expect(['[Pd(OMe)(TFA)3]2-', '[Pd(SPh)(TFA)3]2-', '[CuCl(TFA)2]2-', '[CuCl2(TFA)]2-'].map(dimerUnit)).toEqual([false, false, false, false]);
    // (a hydride or another alkoxide beside it has a charge too, and Cp2 with two of any is a dianion)
    expect(['[PtHCl2(TFA)]2', '[PdCl(TFA)2(OBn)]2', '[Cp2Ti(TFA)2]2', '[RuCl(SPh)(TFA)]2'].map(dimerUnit)).toEqual([false, false, false, dimerUnit('[RuCl(SPh)(O2CCF3)]2')]);
    expect(dimerUnit('[PdCl2(TFA)2]2')).toBe(dimerUnit('[PdCl2(O2CCF3)2]2'));
  });
});
