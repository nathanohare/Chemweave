// @vitest-environment jsdom
//
// A PowerPoint file stores a part once and any number of places may name it (ECMA-376 Part 2, relationships). What each
// place makes things of its own from is made again up to a limit, which is said; what is only shown is kept once. Built here.

import { describe, it, expect, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

const made = vi.hoisted(() => ({ urls: 0 }));
vi.mock('../src/render/images', async (actual) => {
  const real = await actual<typeof import('../src/render/images')>();
  return {
    ...real,
    dataUrl: (b: Uint8Array, m: string) => { if (b.length === 5000) made.urls++; return real.dataUrl(b, m); },
    pictureDataUrl: (b: Uint8Array, m: string, e: string | undefined) => { if (b.length === 5000) made.urls++; return real.pictureDataUrl(b, m, e); },
  };
});

import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writeCdxml } from '../src/io/cdxml-write';
import { cdxmlToCdx } from '../src/io/cdx';
import { chemdrawObject, OLE_REL, OLE_TYPE } from '../src/io/ole-object';
import { svgWithDrawing } from '../src/io/ole-kept';
import { itemsToEmf, withDrawing } from '../src/render/emf';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { NS, REL } from '../src/io/ooxml';
import { powerPointDeck, PNG, xfrm, oleFrame, SLIDE, type DeckPart } from './powerpoint-deck';

const MANY = /shown many times in this file/;
const EMU = 12700;
const SVG_BLIP = '<a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="SVG"/></a:ext></a:extLst>';
const pic = (id: number, blip: string, svg = '') => `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Picture ${id}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${blip}">${svg && SVG_BLIP.replace('"SVG"', `"${svg}"`)}</a:blip><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(20, 20, 200, 100)}</p:spPr></p:pic>`;
const times = (n: number, one: (id: number) => string) => Array.from({ length: n }, (_, k) => one(k + 10)).join('');

/** A made-up chain of `n` carbons, in rows. */
function chain(n: number, host = new Doc()): Doc {
  host.edit('x', () => {
    let last = 0;
    for (let i = 0; i < n; i++) {
      const a = host.addAtom(100 + (i % 50) * 12, 100 + Math.floor(i / 50) * 20 + (i % 2) * 6, 6).id;
      if (i % 50) host.addBond(last, a);
      last = a;
    }
  });
  return host;
}
const CDXML = writeCdxml(chain(500));
const atomsIn = (file: Uint8Array) => {
  const got = readPptx(file);
  return { atoms: got.slides[0].contents.atoms.length, pictures: got.slides[0].contents.shapes.filter((s) => s.kind === 'picture').length, said: got.warnings.some((w) => MANY.test(w)) };
};

describe('one large structure shown by a great many shapes', () => {
  const cases: Record<string, (n: number) => Uint8Array> = {
    "in its picture's SVG": (n) => powerPointDeck(([png, svg]) => times(n, (id) => pic(id, png, svg)), [
      { path: 'ppt/media/image1.png', rel: REL.image, bytes: PNG },
      { path: 'ppt/media/image2.svg', rel: REL.image, bytes: new Uint8Array(strToU8(svgWithDrawing('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"></svg>', CDXML, '100 100 700 300'))), type: 'image/svg+xml' }]),
    'in its metafile': (n) => powerPointDeck(([emf]) => times(n, (id) => pic(id, emf)), [
      { path: 'ppt/media/image1.emf', rel: REL.image, bytes: withDrawing(itemsToEmf([], { x1: 0, y1: 0, x2: 200, y2: 100 }), CDXML), type: 'image/x-emf' }]),
  };
  for (const [where, file] of Object.entries(cases)) {
    it(`${where} is a structure for the first ones, then the picture, said so`, () => {
      expect(atomsIn(file(8))).toEqual({ atoms: 4000, pictures: 0, said: false });
      const many = atomsIn(file(90));
      expect(many.said).toBe(true);
      expect(many.atoms % 500).toBe(0);
      expect(many.atoms / 500 + many.pictures).toBe(90);
      expect(many.atoms).toBeLessThan(40_000);
    }, 120_000);
  }

  it('in one ChemDraw object is a structure for the first ones, then the picture', () => {
    const file = (n: number) => powerPointDeck(([png, ole]) => times(n, (id) => oleFrame(ole, png, id)), [
      { path: 'ppt/media/image1.png', rel: REL.image, bytes: PNG }, { path: 'ppt/embeddings/oleObject1.bin', rel: OLE_REL, bytes: chemdrawObject(cdxmlToCdx(CDXML)!, 'ChemDraw.Document.6.0', null), type: OLE_TYPE }]);
    expect(atomsIn(file(8))).toEqual({ atoms: 4000, pictures: 0, said: false });
    const many = atomsIn(file(100));
    expect(many.said).toBe(true);
    expect(many.atoms / 500 + many.pictures).toBe(100);
    expect(many.atoms).toBeLessThan(50_000);
  }, 120_000);

  it('in one tags part, however its name is spelled, is a structure for the first ones, then the picture', async () => {
    const d = Deck.blank(new Doc()), host = new Doc(), deck = Deck.blank(host);
    expect(d.slides).toHaveLength(1);
    deck.attach();
    chain(500, host);
    const opts: PptxOptions = { async picture(x) { return { svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', png: PNG, box: x.bounds()! }; }, async svgToPng() { return PNG; } };
    const data: DeckData = { size: deck.size, master: deck.master, slides: deck.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: deck.docOf(i), notes: s.notes })) };
    const files = unzipSync(await writePptx(data, opts)), RELS = 'ppt/slides/_rels/slide1.xml.rels';
    const slide = strFromU8(files[SLIDE]), rels = strFromU8(files[RELS]);
    const one = /<p:pic>.*?<\/p:pic>/s.exec(slide)![0], id = /<p:tags r:id="([^"]+)"/.exec(one)![1];
    const target = rels.match(/<Relationship [^>]*>/g)!.find((r) => r.includes(`Id="${id}"`))!;
    const file = (n: number) => {
      let shapes = '', more = '';
      for (let k = 1; k < n; k++) {
        // (part names are the same whatever the case of their letters: ECMA-376 Part 2, 6.3.5)
        const spelled = [...'tags'].map((c, i) => ((k >> i) & 1 ? c.toUpperCase() : c)).join('');
        shapes += one.replace(`<p:tags r:id="${id}"`, `<p:tags r:id="rX${k}"`);
        more += target.replace(`Id="${id}"`, `Id="rX${k}"`).replace('/tags/', `/${spelled}/`);
      }
      return zipSync({ ...files, [SLIDE]: new Uint8Array(strToU8(slide.replace('</p:spTree>', () => `${shapes}</p:spTree>`))), [RELS]: new Uint8Array(strToU8(rels.replace('</Relationships>', () => `${more}</Relationships>`))) });
    };
    expect(atomsIn(file(8))).toEqual({ atoms: 4000, pictures: 0, said: false });
    const many = atomsIn(file(90));
    expect(many.said).toBe(true);
    expect(many.atoms / 500 + many.pictures).toBe(90);
    expect(many.atoms).toBeLessThan(40_000);
  }, 120_000);
});

describe('other parts many places name', () => {
  const sp = (id: number, tags: string) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Rectangle ${id}"/><p:cNvSpPr/><p:nvPr><p:custDataLst><p:tags r:id="${tags}"/></p:custDataLst></p:nvPr></p:nvSpPr><p:spPr>${xfrm(20, 20, 50, 50)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></p:spPr></p:sp>`;

  it('thousands of tags with nothing in them count too', () => {
    const list = Array.from({ length: 5000 }, (_, k) => `<p:tag name="T${k}" val=""/>`).join('');
    const entries = vi.spyOn(Object, 'entries');
    const got = readPptx(powerPointDeck(([tags]) => times(120, (id) => sp(id, tags)), [
      { path: 'ppt/tags/tag1.xml', rel: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/tags', type: 'application/xml', bytes: new Uint8Array(strToU8(`<p:tagLst xmlns:p="${NS.p}">${list}</p:tagLst>`)) }]));
    expect(got.slides[0].contents.shapes).toHaveLength(120);
    // (and are counted once, not again for each shape that is refused them)
    const counted = entries.mock.calls.filter(([o]) => o && typeof o === 'object' && 'T4999' in o).length;
    entries.mockRestore();
    expect(counted).toBeLessThan(10);
    expect(got.warnings.some((w) => w.includes('one large piece'))).toBe(true);
  }, 60_000);

  it("a SmartArt drawing is shapes for the first ones, and one that shows itself is read once", () => {
    const dsp = 'http://schemas.microsoft.com/office/drawing/2008/diagram', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const frame = `<p:graphicFrame xmlns:p="${NS.p}"><p:nvGraphicFramePr><p:cNvPr id="4" name="Diagram 3"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="0" y="0"/><a:ext cx="${200 * EMU}" cy="${100 * EMU}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/diagram"><dgm:relIds xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram"/></a:graphicData></a:graphic></p:graphicFrame>`;
    const box = (id: number) => `<dsp:sp modelId="{${id}}"><dsp:nvSpPr><dsp:cNvPr id="${id}" name="Box ${id}"/><dsp:cNvSpPr/></dsp:nvSpPr><dsp:spPr>${xfrm(20, 20, 50, 50)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></dsp:spPr></dsp:sp>`;
    const file = (n: number, boxes: number, inside = '') => {
      const rel = { path: 'ppt/diagrams/drawing1.xml', rel: 'http://schemas.microsoft.com/office/2007/relationships/diagramDrawing' };
      const xml = `<dsp:drawing xmlns:dsp="${dsp}" xmlns:a="${NS.a}" xmlns:r="${R}"><dsp:spTree>${times(boxes, box)}${inside}</dsp:spTree></dsp:drawing>`;
      const files = unzipSync(powerPointDeck(() => frame.repeat(n), [{ ...rel, type: 'application/xml', bytes: new Uint8Array(strToU8(xml)) } as DeckPart]));
      files['ppt/diagrams/_rels/drawing1.xml.rels'] = new Uint8Array(strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel.rel}" Target="drawing1.xml"/></Relationships>`));
      return readPptx(zipSync(files));
    };
    expect(file(3, 5).slides[0].contents.shapes).toHaveLength(15);
    expect(file(1, 5, frame).slides[0].contents.shapes).toHaveLength(5);
    const many = file(80, 500);
    expect(many.slides[0].contents.shapes.length).toBeLessThan(40_000);
    expect(many.warnings.some((w) => MANY.test(w))).toBe(true);
  }, 120_000);

  it('a slide listed again and again is read for the first ones', () => {
    const files = unzipSync(powerPointDeck(() => times(400, (id) => sp(id, 'none')))), P = 'ppt/presentation.xml', x = strFromU8(files[P]);
    const again = (n: number) => readPptx(zipSync({ ...files, [P]: new Uint8Array(strToU8(x.replace(/<p:sldId id="256"[^>]*>/, (m) => Array.from({ length: n }, (_, k) => m.replace('256', String(256 + k))).join('')))) }));
    const few = again(3), many = again(120);
    expect(few.slides).toHaveLength(3);
    expect(few.warnings.some((w) => w.includes('the repeats were left out'))).toBe(false);
    expect(many.slides.length).toBeLessThan(120);
    expect(many.warnings.some((w) => w.includes('the repeats were left out'))).toBe(true);
  }, 120_000);

  it('a video and an object from another program are one piece of data, however many places show them', () => {
    const data = new Uint8Array(5000).fill(7);
    const frame = (ole: string, png: string, id: number) => oleFrame(ole, png, id).replace(/ChemDraw\.Document\.6\.0/g, 'Example.Object.1');
    const video = (id: number, v: string, png: string) => pic(id, png).replace('<p:nvPr/>', `<p:nvPr><a:videoFile r:link="${v}"/></p:nvPr>`);
    made.urls = 0;
    const got = readPptx(powerPointDeck(([png, ole, v]) => times(10, (id) => frame(ole, png, id) + video(id + 100, v, png)), [
      { path: 'ppt/media/image1.png', rel: REL.image, bytes: PNG }, { path: 'ppt/embeddings/oleObject1.bin', rel: OLE_REL, bytes: data, type: OLE_TYPE }, { path: 'ppt/media/media1.mp4', rel: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/video', bytes: data, type: 'video/mp4' }])).slides[0].contents.shapes;
    expect([got.filter((s) => s.embed?.data).length, got.filter((s) => s.video?.src).length]).toEqual([10, 10]);
    expect(made.urls).toBe(2);
  });

  it('an object shown many times is saved with a part for each, up to a limit, and opens again everywhere', async () => {
    const save = async (n: number, size: number) => {
      const host = new Doc(), d = Deck.blank(host);
      d.attach();
      const data = `data:application/octet-stream;base64,${btoa('x'.repeat(size))}`, src = `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`;
      host.edit('x', () => { for (let i = 0; i < n; i++) host.addShape({ kind: 'picture', x1: 10, y1: 10, x2: 60, y2: 60, src, px: { w: 40, h: 30 }, embed: { prog: 'Example.Object.1', part: 'ole', ext: 'bin', data } } as never); });
      const deck: DeckData = { size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: d.docOf(i), notes: s.notes })) };
      const file = await writePptx(deck, { async picture() { return null; }, async svgToPng() { return PNG; } });
      return [Object.keys(unzipSync(file)).filter((k) => k.startsWith('ppt/embeddings/')).length, readPptx(file).slides[0].contents.shapes.filter((s) => s.embed?.data === data).length];
    };
    expect(await save(5, 1000)).toEqual([5, 5]);
    // (30 copies of 3 million bytes: sixteen fit in 50 million, beside the first)
    expect(await save(30, 3_000_000)).toEqual([17, 30]);
  }, 120_000);
});
