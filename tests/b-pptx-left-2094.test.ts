// @vitest-environment jsdom
//
// PowerPoint files: alt text taken off a ChemDraw object, connectors joined to plain boxes PowerPoint copied, and the
// accessibility checker's slide numbers. Every file here is built in the test itself
// (simulated, not made by PowerPoint). The markup follows ECMA-376 Part 1 (DrawingML, PresentationML).

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc, type Shape, type Arrow } from '../src/model';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx, type PptxRead } from '../src/io/pptx-read';
import { Package, NS, REL } from '../src/io/ooxml';
import { Deck } from '../src/deck/deck';
import { checkDrawing, contentsAlt, repeatedTitles } from '../src/accessibility';
import { chemdrawObject, CHEMDRAW_PROG } from '../src/io/ole-object';
import { cdxmlToCdx } from '../src/io/cdx';
import { gluePoint } from '../src/objects';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const PNG_SRC = `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`;
const opts: PptxOptions = {
  async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: { x1: b.x1 - 1, y1: b.y1 - 1, x2: b.x2 + 1, y2: b.y2 + 1 } } : null; },
  async svgToPng() { return PNG; },
};
const E = 12700;
const X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
const S1 = 'ppt/slides/slide1.xml';
const xf = (x: number, y: number, w: number, h: number, tag = 'a:xfrm') => `<${tag}><a:off x="${x * E}" y="${y * E}"/><a:ext cx="${w * E}" cy="${h * E}"/></${tag}>`;
const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;

/** A one-slide deck as PowerPoint saves one, its slide holding `tree`, with an Office theme; `ole`: an Excel object's part (rIdOle) and its picture (rIdImg). */
function powerPointDeck(tree: string, o: { presAttrs?: string; ole?: boolean } = {}): Uint8Array {
  const pkg = new Package();
  pkg.defaultType('png', 'image/png');
  pkg.relate('', REL.officeDocument, 'ppt/presentation.xml');
  const P = 'ppt/presentation.xml', M = 'ppt/slideMasters/slideMaster1.xml', L = 'ppt/slideLayouts/slideLayout1.xml';
  const mRel = pkg.relate(P, REL.slideMaster, 'slideMasters/slideMaster1.xml');
  const sRel = pkg.relate(P, REL.slide, 'slides/slide1.xml');
  pkg.add(P, `${H}<p:presentation ${X}${o.presAttrs ?? ''}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${mRel}"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="${sRel}"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`, ct('presentationml.presentation.main'));
  pkg.relate(M, REL.theme, '../theme/theme1.xml');
  const accents = ['4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47'].map((c, i) => `<a:accent${i + 1}><a:srgbClr val="${c}"/></a:accent${i + 1}>`).join('');
  pkg.add('ppt/theme/theme1.xml', `${H}<a:theme xmlns:a="${NS.a}" name="Office Theme"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2>${accents}<a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri Light"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"/></a:themeElements></a:theme>`, ct('theme'));
  const lRel = pkg.relate(M, REL.slideLayout, '../slideLayouts/slideLayout1.xml');
  pkg.add(M, `${H}<p:sldMaster ${X}><p:cSld><p:spTree>${GRP}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="${lRel}"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`, ct('presentationml.slideMaster'));
  pkg.relate(L, REL.slideMaster, '../slideMasters/slideMaster1.xml');
  pkg.add(L, `${H}<p:sldLayout ${X} type="blank"><p:cSld name="Blank"><p:spTree>${GRP}</p:spTree></p:cSld></p:sldLayout>`, ct('presentationml.slideLayout'));
  pkg.relate(S1, REL.slideLayout, '../slideLayouts/slideLayout1.xml');
  if (o.ole) {
    pkg.add('ppt/media/image1.png', PNG);
    pkg.relate(S1, REL.image, '../media/image1.png', false, 'rIdImg');
    pkg.add('ppt/embeddings/Microsoft_Excel_Sheet1.xlsx', new Uint8Array([0x50, 0x4b, 5, 6, ...new Array<number>(18).fill(0)]), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    pkg.relate(S1, 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/package', '../embeddings/Microsoft_Excel_Sheet1.xlsx', false, 'rIdOle');
  }
  pkg.add(S1, `${H}<p:sld ${X}><p:cSld><p:spTree>${GRP}${tree}</p:spTree></p:cSld></p:sld>`, ct('presentationml.slide'));
  return pkg.build();
}

type Slides = ((d: Doc) => void)[];
/** A deck of blank slides made by `make`, saved here. */
async function savedDeck(make: Slides, extra: Partial<DeckData> = {}): Promise<Uint8Array> {
  const host = new Doc();
  const deck = Deck.blank(host);
  const slides = make.map((f, i) => { const d = new Doc(); d.bulk(() => f(d)); return { id: i + 1, layout: 'blank', doc: d, notes: '' }; });
  return writePptx({ size: deck.size, master: deck.master, slides, ...extra } as DeckData, opts);
}
const docsOf = (got: PptxRead): Doc[] => got.slides.map((s) => { const d = new Doc(); d.style = { ...got.master.drawing }; d.restoreContents(s.contents); return d; });
const slideXml = (bytes: Uint8Array, n = 1) => strFromU8(unzipSync(bytes)[`ppt/slides/slide${n}.xml`]);
const join2 = (d: Doc, a: number, b: number, ports: [number, number] = [1, 3]) => {
  const from = { shape: a, port: ports[0] }, to = { shape: b, port: ports[1] };
  return d.addArrow({ tail: gluePoint(d.shapes.get(a)!, from.port), head: gluePoint(d.shapes.get(b)!, to.port), headStyle: 'full', from, to } as Omit<Arrow, 'id'>);
};

const S = 'ppt/slides/slide1.xml';
/** A file with its first slide's XML changed. */
const changed = (bytes: Uint8Array, f: (xml: string) => string): Uint8Array => {
  const files = unzipSync(bytes), was = strFromU8(files[S]), now = f(was);
  expect(now).not.toBe(was);
  return zipSync({ ...files, [S]: strToU8(now) });
};

describe('PowerPoint ▸ left from the alt text and connector fixes', () => {
  it('alt text taken off a ChemDraw object there stays off', async () => {
    const CDXML = '<?xml version="1.0"?><CDXML BoundingBox="0 0 20 0"><page><fragment><n id="1" p="100 100"/><n id="2" p="114.4 100"/><b B="1" E="2"/></fragment></page></CDXML>';
    const files = unzipSync(powerPointDeck(`<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Object 3" descr="Compound 1"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${xf(300, 200, 120, 60, 'p:xfrm')}` +
      `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole"><p:oleObj name="CS ChemDraw Drawing" r:id="rIdOle" imgW="${120 * E}" imgH="${60 * E}" progId="${CHEMDRAW_PROG}"><p:embed/>` +
      `<p:pic><p:nvPicPr><p:cNvPr id="0" name=""/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rIdImg"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xf(300, 200, 120, 60)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:oleObj></a:graphicData></a:graphic></p:graphicFrame>`, { ole: true }));
    files['ppt/embeddings/Microsoft_Excel_Sheet1.xlsx'] = chemdrawObject(cdxmlToCdx(CDXML), CHEMDRAW_PROG);
    const got = readPptx(zipSync(files));
    const alt = (b: Uint8Array) => contentsAlt(docsOf(readPptx(b))[0].contents());
    // (changed here, so the object is made anew with a drawing that holds the alt text too)
    const saved = await writePptx({ size: got.size, master: got.master, settings: got.settings, oleKept: got.oleKept, slides: docsOf(got).map((doc, i) => { doc.edit('change', () => { const [a] = [...doc.atoms.values()]; doc.updateAtom(a.id, { alt: 'Ethane' }); const n = doc.addAtom(a.x - 12.5, a.y + 7.2, 8); doc.addBond(a.id, n.id); }); return { ...got.slides[i], doc }; }) } as unknown as DeckData, { ...opts, prog: CHEMDRAW_PROG } as PptxOptions);
    expect(slideXml(saved)).toMatch(/<p:cNvPr[^>]*descr="Ethane"/);
    expect(slideXml(saved)).toContain('<p:oleObj');
    expect(alt(saved)).toBe('Ethane');
    expect(alt(changed(saved, (x) => x.replace(/ descr="Ethane"/g, '')))).toBeUndefined();
  });
  it('a copy of a plain box or oval put behind the original does not take its connector', async () => {
    for (const kind of ['rect', 'oval'] as const) {
      const box = (x: number): Omit<Shape, 'id'> => ({ kind, x1: x, y1: 100, x2: x + 80, y2: 160 });
      const bytes = changed(await savedDeck([(d) => { const a = d.addShape(box(100)), b = d.addShape(box(400)); join2(d, a.id, b.id); }]), (x) => {
        const first = /<p:sp>.*?<\/p:sp>/.exec(x)![0];
        return x.replace(first, first.replace(/<a:off x="\d+" y="\d+"/, `<a:off x="${50 * E}" y="${400 * E}"`).replace(/<p:cNvPr id="\d+"/, '<p:cNvPr id="900"') + first);
      });
      const d = docsOf(readPptx(bytes))[0], [r] = [...d.arrows.values()];
      expect([r.tail.x, r.tail.y].map(Math.round)).toEqual([180, 130]);
      expect(d.shapes.get(r.from!.shape)!.x1).toBeCloseTo(100, 1);
      expect(d.shapes.get(r.to!.shape)!.x1).toBeCloseTo(400, 1);
    }
  });
  it('an arrow joined to nothing there stays where it is, by a copy of its deleted box or by another slide\'s boxes', async () => {
    const box = (x: number, y: number): Omit<Shape, 'id'> => ({ kind: 'rect', x1: x, y1: y, x2: x + 80, y2: y + 60 });
    const make = (x1: number, x2: number, y: number) => savedDeck([(d) => { const a = d.addShape(box(x1, y)), b = d.addShape(box(x2, y)); join2(d, a.id, b.id); }]);
    const ends = (b: Uint8Array) => { const [r] = [...docsOf(readPptx(b))[0].arrows.values()]; return [r.from, r.to, ...[r.tail.x, r.tail.y, r.head.x, r.head.y].map(Math.round)]; };
    const joins = /<a:(?:st|end)Cxn [^>]*\/>/g;
    // (the first box deleted, and a copy of it left elsewhere)
    const gone = changed(await make(100, 400, 100), (x) => x.replace(/(<p:sp>.*?)<a:off x="\d+" y="\d+"/, `$1<a:off x="${50 * E}" y="${400 * E}"`).replace(/<a:stCxn [^>]*\/>/, ''));
    expect(ends(gone)).toEqual([undefined, expect.objectContaining({ port: 3 }), 180, 130, 400, 130]);
    // (pasted on a slide whose boxes, elsewhere, have the same numbers)
    const line = /<p:cxnSp>.*?<\/p:cxnSp>/.exec(slideXml(await make(100, 400, 100)))![0].replace(joins, '');
    const at = /<a:xfrm.*?<\/a:xfrm>/.exec(line)![0];
    const pasted = changed(await make(600, 800, 300), (x) => x.replace(joins, '').replace(/(<p:cxnSp>.*?)<a:xfrm.*?<\/a:xfrm>/, `$1${at}`));
    expect(ends(pasted)).toEqual([undefined, undefined, 180, 130, 400, 130]);
  });
});

describe('Check Accessibility ▸ slide numbers', () => {
  it('are the ones the slides show', () => {
    expect(checkDrawing(new Doc(), { slide: 1, slideNumber: 6, slideTitle: true }).map((i) => i.where)).toEqual(['Slide 6']);
    const d = new Doc();
    d.bulk(() => d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 30, src: PNG_SRC, px: { w: 40, h: 30 } }));
    expect(checkDrawing(d, { slide: 1, slideNumber: 6 }).map((i) => i.where)).toEqual(['Picture 1 on slide 6']);
    expect(repeatedTitles(['Results', 'Methods', 'Results'], 5).map((i) => [i.where, i.detail])).toEqual([['Slide 7', 'Same title as slide 5: "Results"']]);
  });
});
