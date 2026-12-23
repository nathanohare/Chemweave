// @vitest-environment jsdom
//
// A Word file stores a part, or a note, once and any number of places may name it (ECMA-376 Part 2, relationships). What
// each place makes things of its own from is made again up to a limit, which is said; what is only shown is kept once.
// Built here as Word writes them.

import { describe, it, expect, vi } from 'vitest';
import { strToU8, unzipSync, zipSync } from 'fflate';

const made = vi.hoisted(() => ({ urls: 0 }));
vi.mock('../src/render/images', async (actual) => {
  const real = await actual<typeof import('../src/render/images')>();
  return { ...real, dataUrl: (b: Uint8Array, m: string) => { if (b.length === 5000) made.urls++; return real.dataUrl(b, m); } };
});

import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import type { DocxReadDeps } from '../src/io/docx-read';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocObject, type DocText } from '../src/document/document';
import { itemsToEmf, withDrawing } from '../src/render/emf';
import type { Contents } from '../src/model';
import { RepeatRoom } from '../src/io/repeat-room';
import * as rt from '../src/richtext';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS = `xmlns:w="${W}" xmlns:r="${R}" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" `
  + 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const EMU = 12700;
const MANY = /shown many times in this file/;

/** A Word file with this body and these parts besides (path, relationship type, bytes), related as rId1, rId2… in order. */
function wordFile(body: string, parts: [string, string, Uint8Array | string][] = []): Uint8Array {
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="emf" ContentType="image/x-emf"/><Default Extension="png" ContentType="image/png"/></Types>'),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${parts.map(([path, type], i) => `<Relationship Id="rId${i + 1}" Type="${R}/${type}" Target="${path}"/>`).join('')}</Relationships>`),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${NS}><w:body>${body}</w:body></w:document>`),
  };
  for (const [path, , data] of parts) files[`word/${path}`] = typeof data === 'string' ? strToU8(data) : data;
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, new Uint8Array(v)])));
}
const SECT = (refs = '') => `<w:sectPr>${refs}<w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>`;
const inline = (id: number, rid: string) => `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="${100 * EMU}" cy="${50 * EMU}"/><wp:docPr id="${id}" name="Picture ${id}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="Picture ${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${100 * EMU}" cy="${50 * EMU}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
const object = (k: number, prog: string, ole: string, png: string) => `<w:p><w:r><w:object><v:shape id="_x0000_i${1025 + k}" style="width:100pt;height:50pt"><v:imagedata r:id="${png}"/></v:shape><o:OLEObject Type="Embed" ProgID="${prog}" ShapeID="_x0000_i${1025 + k}" DrawAspect="Content" ObjectID="_${1800000000 + k}" r:id="${ole}"/></w:object></w:r></w:p>`;
const times = (n: number, one: (k: number) => string) => Array.from({ length: n }, (_, k) => one(k + 1)).join('');
const kinds = (d: DocText) => { const all = Object.values(d.objects).map((o) => o.kind); return { drawings: all.filter((k) => k === 'drawing').length, pictures: all.filter((k) => k === 'picture').length }; };

/** A drawing of 2,000 atoms, as reading one gives it. */
const large = (): Contents => ({ atoms: Array.from({ length: 2000 }, (_, i) => ({ id: i + 1, x: i, y: 0, el: 6 })), bonds: [], captions: [], arrows: [], shapes: [] }) as unknown as Contents;
const reads: DocxReadDeps = { cdxml: large, chemdraw: large, convertChemDraw: true, drawingSize: () => ({ w: 100, h: 50 }) };

describe('one large structure shown in a great many places of a Word file', () => {
  it('in a metafile is a structure for the first ones, then the picture, said so', async () => {
    const emf = withDrawing(itemsToEmf([], { x1: 0, y1: 0, x2: 100, y2: 50 }), '<CDXML></CDXML>');
    const read = async (n: number) => { const { doc, warnings } = await readDocx(wordFile(times(n, (k) => inline(k, 'rId1')) + SECT(), [['media/image1.emf', 'image', emf]]), reads); return { ...kinds(doc), said: warnings.some((w) => MANY.test(w)) }; };
    expect(await read(20)).toEqual({ drawings: 20, pictures: 0, said: false });
    const many = await read(80);
    expect([many.said, many.drawings + many.pictures]).toEqual([true, 80]);
    expect(many.drawings).toBeLessThan(55);
  }, 60_000);

  it('in a ChemDraw object is a structure for the first ones, then the object with its picture', async () => {
    const cdx = new Uint8Array(200);
    cdx.set(strToU8('VjCD0100'));
    const read = async (n: number) => { const { doc, warnings } = await readDocx(wordFile(times(n, (k) => object(k, 'ChemDraw.Document.6.0', 'rId1', 'rId2')) + SECT(), [['embeddings/oleObject1.bin', 'oleObject', cdx], ['media/image1.png', 'image', PNG]]), reads); return { ...kinds(doc), said: warnings.some((w) => MANY.test(w)) }; };
    expect(await read(20)).toEqual({ drawings: 20, pictures: 0, said: false });
    const many = await read(80);
    expect([many.said, many.drawings + many.pictures]).toEqual([true, 80]);
    expect(many.drawings).toBeLessThan(55);
  }, 60_000);
});

describe('other things many places of a Word file name', () => {
  it("a shape of many outlines gives each as much of its name as a name has room for", async () => {
    const triangle = (k: number) => `<a:path w="100" h="100"><a:moveTo><a:pt x="${k}" y="0"/></a:moveTo><a:lnTo><a:pt x="${k + 40}" y="50"/></a:lnTo><a:lnTo><a:pt x="${k}" y="50"/></a:lnTo><a:close/></a:path>`;
    const shape = (n: number, name: string) => `<w:p><w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="3" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="${100 * EMU}" cy="${100 * EMU}"/><wp:wrapNone/><wp:docPr id="7" name="${name}"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${100 * EMU}" cy="${100 * EMU}"/></a:xfrm><a:custGeom><a:avLst/><a:pathLst>${times(n, triangle)}</a:pathLst></a:custGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></wps:spPr><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>`;
    const names = async (n: number, name: string) => Object.values((await readDocx(wordFile(shape(n, name) + SECT()))).doc.objects).map((o) => (o as { float?: { name?: string } }).float?.name?.length);
    expect(await names(4, 'x'.repeat(20_000))).toEqual([1000, 1000, 1000, 1000]);
    expect(await names(4, 'Scheme')).toEqual([6, 6, 6, 6]);
    expect(await names(1, 'x'.repeat(20_000))).toEqual([20_000]);
  });

  it('a note that many marks use is read for the first ones', async () => {
    const note = `<w:footnotes ${NS}><w:footnote w:id="2"><w:p>${times(300, (k) => `<w:r><w:t>${k} </w:t></w:r>`)}</w:p></w:footnote></w:footnotes>`;
    const read = async (n: number) => { const { doc, warnings } = await readDocx(wordFile(`<w:p>${times(n, () => '<w:r><w:footnoteReference w:id="2"/></w:r>')}</w:p>${SECT()}`, [['footnotes.xml', 'footnotes', note]])); return [Object.values(doc.objects).filter((o) => o.kind === 'note').length, warnings.some((w) => /repeats were left out/.test(w))] as const; };
    expect(await read(5)).toEqual([5, false]);
    const [notes, said] = await read(400);
    expect(said).toBe(true);
    expect(notes).toBeLessThan(400);
  }, 60_000);

  it('a large header that many sections use is read for the first ones, and the others take it from the section before', async () => {
    const header = `<w:hdr ${NS}><w:p>${times(2000, (k) => `<w:r><w:rPr><w:b/></w:rPr><w:t>${k % 10}</w:t></w:r>`)}</w:p></w:hdr>`;
    const ref = SECT('<w:headerReference w:type="default" r:id="rId1"/>');
    const read = async (n: number) => { const { doc, warnings } = await readDocx(wordFile(times(n - 1, (k) => `<w:p><w:pPr>${ref}</w:pPr><w:r><w:t>Part ${k}</w:t></w:r></w:p>`) + `<w:p><w:r><w:t>Last</w:t></w:r></w:p>${ref}`, [['header1.xml', 'header', header]])); return { doc, said: warnings.some((w) => /the same large headers/.test(w)) }; };
    expect((await read(4)).said).toBe(false);
    expect((await read(60)).said).toBe(true);
  }, 120_000);

  it('a header of a great many empty paragraphs costs what it holds, not how short it is written', async () => {
    const header = `<w:hdr ${NS}>${'<w:p/>'.repeat(4000)}</w:hdr>`, ref = SECT('<w:headerReference w:type="default" r:id="rId1"/>');
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString');
    const { doc, warnings } = await readDocx(wordFile(times(199, () => `<w:p><w:pPr>${ref}</w:pPr></w:p>`) + `<w:p/>${ref}`, [['header1.xml', 'header', header]]));
    const times4000 = parse.mock.calls.filter(([x]) => x.includes('w:hdr')).length;
    parse.mockRestore();
    expect(warnings.some((w) => /the same large headers/.test(w))).toBe(true);
    expect(doc.paras.filter((p) => p?.section)).toHaveLength(199);
    // (100,000 things at most, in all)
    expect(times4000).toBeLessThan(60);
  }, 120_000);

  it('parts used together count only when there is room for all of them', () => {
    const room = new RepeatRoom(100), cost = (k: string) => (k === 'large' ? 79 : 9);
    expect([room.mayAll(['large', 'small'], cost), room.mayAll(['small'], cost), room.mayAll(['large', 'small'], cost)]).toEqual([true, true, true]);
    // (all 100 are taken: the large one again would need 80, and refused it takes nothing)
    const other = new RepeatRoom(100);
    expect([other.mayAll(['large', 'small'], cost), other.mayAll(['large'], cost), other.mayAll(['large', 'small'], cost), other.mayAll(['small'], cost)]).toEqual([true, true, false, true]);
  });

  it('an object from another program is one piece of data, however many places show it', async () => {
    made.urls = 0;
    const { doc } = await readDocx(wordFile(times(10, (k) => object(k, 'Example.Object.1', 'rId1', 'rId2')) + SECT(), [['embeddings/oleObject1.bin', 'oleObject', new Uint8Array(5000).fill(7)], ['media/image1.png', 'image', PNG]]));
    expect(Object.values(doc.objects).filter((o) => o.kind === 'picture' && o.embed?.data).length).toBe(10);
    expect(made.urls).toBe(1);
  });

  it('an object shown many times is saved with a part for each, up to a limit, and opens again everywhere', async () => {
    const deps: DocxDeps = { async picture() { return { png: PNG, w: 80, h: 40 }; }, async svgToPng() { return PNG; } };
    const save = async (n: number, size: number) => {
      const d = newDocument(), look = runStyleOf(d.styles.Normal), objects: Record<number, DocObject> = {};
      const data = `data:application/octet-stream;base64,${btoa('x'.repeat(size))}`, src = `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`;
      for (let i = 1; i <= n; i++) objects[i] = { kind: 'picture', src, w: 50, h: 25, embed: { prog: 'Example.Object.1', part: 'ole', ext: 'bin', data } } as DocObject;
      const file = await writeDocx({ ...d, runs: rt.normalizeRuns(Array.from({ length: n }, (_, i) => objectRun(i + 1, look))), paras: [paraFromStyle(d.styles.Normal, {})], objects }, deps);
      const back = Object.values((await readDocx(file)).doc.objects);
      return [Object.keys(unzipSync(file)).filter((k) => k.startsWith('word/embeddings/')).length, back.filter((o) => o.kind === 'picture' && o.embed?.data === data).length];
    };
    expect(await save(5, 1000)).toEqual([5, 5]);
    // (30 copies of 3 million bytes: sixteen fit in 50 million, beside the first)
    expect(await save(30, 3_000_000)).toEqual([17, 30]);
  }, 120_000);
});
