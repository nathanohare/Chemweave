// @vitest-environment jsdom
//
// PowerPoint files: alt text of shapes, lines, tables and structures; connectors joined to pictures, to copies PowerPoint
// made and to shapes of a group flipped there; Outline View's slide numbers. Every file here is built in the test itself
// (simulated, not made by PowerPoint). The markup follows ECMA-376 Part 1 (DrawingML, PresentationML).

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc, type Shape, type Arrow } from '../src/model';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx, type PptxRead } from '../src/io/pptx-read';
import { Package, NS, REL } from '../src/io/ooxml';
import { Deck } from '../src/deck/deck';
import { NotesPageView } from '../src/ui/notes-page-view';
import { OutlineView } from '../src/ui/outline-view';
import { contentsAlt } from '../src/accessibility';
import { chemdrawObject, CHEMDRAW_PROG } from '../src/io/ole-object';
import { cdxmlToCdx } from '../src/io/cdx';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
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
const table = (cells: string, id = 5) => `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Table ${id - 1}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${xf(100, 200, 200, 40, 'p:xfrm')}` +
  `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="${200 * E}"/></a:tblGrid><a:tr h="${40 * E}">${cells}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;

type Slides = ((d: Doc) => void)[];
/** A deck of blank slides made by `make`, saved here. */
async function savedDeck(make: Slides, extra: Partial<DeckData> = {}): Promise<Uint8Array> {
  const host = new Doc();
  const deck = Deck.blank(host);
  const slides = make.map((f, i) => { const d = new Doc(); d.bulk(() => f(d)); return { id: i + 1, layout: 'blank', doc: d, notes: '' }; });
  return writePptx({ size: deck.size, master: deck.master, slides, ...extra } as DeckData, opts);
}
const docsOf = (got: PptxRead): Doc[] => got.slides.map((s) => { const d = new Doc(); d.style = { ...got.master.drawing }; d.restoreContents(s.contents); return d; });
const resave = (got: PptxRead, change?: (d: Doc) => void) => writePptx({ size: got.size, master: got.master, settings: got.settings, slides: docsOf(got).map((doc, i) => { if (change) doc.edit('change', () => change(doc)); return { layout: got.slides[i].layout, doc, notes: '' }; }) } as DeckData, opts);
const slideXml = (bytes: Uint8Array, n = 1) => strFromU8(unzipSync(bytes)[`ppt/slides/slide${n}.xml`]);
const picture = (x: number, more: Partial<Shape> = {}): Omit<Shape, 'id'> => ({ kind: 'picture', x1: x, y1: 100, x2: x + 80, y2: 160, src: PNG_SRC, px: { w: 40, h: 30 }, ...more });
const square = (x: number, more: Partial<Shape> = {}): Omit<Shape, 'id'> => ({ kind: 'geo', geo: 'rect', x1: x, y1: 100, x2: x + 80, y2: 160, ...more });
const tableShape = (y: number, more: Partial<Shape> = {}): Omit<Shape, 'id'> => ({ kind: 'table', x1: 100, y1: y, x2: 200, y2: y + 40, table: { cols: [100], rows: [[{ runs: [{ text: 'Entry' }] }], [{ runs: [{ text: '1' }] }]], head: 1, lines: 'acs' }, ...more });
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
const shapesOf = (bytes: Uint8Array) => [...docsOf(readPptx(bytes))[0].shapes.values()];

describe('PowerPoint ▸ alt text of shapes, lines and tables', () => {
  const things: [string, Omit<Shape, 'id'>][] = [
    ['design shape', square(100)], ['box', { kind: 'rect', x1: 100, y1: 100, x2: 180, y2: 160 }], ['oval', { kind: 'oval', x1: 100, y1: 100, x2: 180, y2: 160 }],
    ['line', { kind: 'line', x1: 100, y1: 100, x2: 180, y2: 160 }], ['table', tableShape(100)]];
  for (const [what, sh] of things) {
    it(`a ${what} keeps it, with a change made in PowerPoint`, async () => {
      const bytes = await savedDeck([(d) => { d.addShape({ ...sh, alt: 'Step 1 & "2"' }); d.addShape({ ...sh, x1: sh.x1 + 300, x2: sh.x2 + 300 }); }]);
      expect(slideXml(bytes)).toContain('descr="Step 1 &amp; &quot;2&quot;"');
      expect(shapesOf(bytes).map((s) => s.alt)).toEqual(['Step 1 & "2"', undefined]);
      expect(shapesOf(changed(bytes, (x) => x.replace(/ descr="Step[^"]*"/, ' descr="The first step"'))).map((s) => s.alt)).toEqual(['The first step', undefined]);
      expect(shapesOf(changed(bytes, (x) => x.replace(/ descr="Step[^"]*"/, ''))).map((s) => s.alt)).toEqual([undefined, undefined]);
    });
  }
  it('a shape made in PowerPoint brings it, and saves it again', async () => {
    const got = readPptx(powerPointDeck(`<p:sp><p:nvSpPr><p:cNvPr id="4" name="Star 3" descr="A gold star"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(100, 100, 80, 80)}<a:prstGeom prst="star5"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FFC000"/></a:solidFill></p:spPr></p:sp>`));
    expect(docsOf(got)[0].shapes.values().next().value).toMatchObject({ kind: 'geo', alt: 'A gold star' });
    expect(slideXml(await resave(got))).toContain('descr="A gold star"');
  });
});

describe('CDXML ▸ alt text of shapes, lines and tables', () => {
  it('is kept in the file, changed and taken off', () => {
    const d = new Doc();
    d.bulk(() => { for (const [i, sh] of [square(100), { kind: 'rect', x1: 100, y1: 200, x2: 180, y2: 260 }, { kind: 'oval', x1: 100, y1: 300, x2: 180, y2: 360 }, { kind: 'line', x1: 100, y1: 400, x2: 180, y2: 460 }, tableShape(500)].entries()) d.addShape({ ...sh, alt: `Part ${i} & "more"` } as Omit<Shape, 'id'>); });
    const alts = (x: Doc) => [...x.shapes.values()].map((s) => s.alt).sort();
    const xml = writeCdxml(d), back = readCdxml(xml).doc;
    expect(alts(back)).toEqual([0, 1, 2, 3, 4].map((i) => `Part ${i} & "more"`));
    back.edit('Alt Text', () => { for (const s of [...back.shapes.values()]) back.updateShape(s.id, { alt: s.kind === 'oval' ? undefined : 'New' }); });
    expect(alts(readCdxml(writeCdxml(back)).doc)).toEqual(['New', 'New', 'New', 'New', undefined]);
  });
});

describe('PowerPoint ▸ alt text of a structure', () => {
  const ethane = (d: Doc, x: number, alt?: string) => { const a = d.addAtom(x, 100, 6, alt ? { alt } : {}), b = d.addAtom(x + 14.4, 100); d.addBond(a.id, b.id); };
  const altOf = (d: Doc) => contentsAlt({ atoms: [...d.atoms.values()] });
  it('written in PowerPoint is kept when the structure is changed here', async () => {
    const bytes = changed(await savedDeck([(d) => ethane(d, 100)]), (x) => x.replace(/descr="Chemical structure[^"]*"/, 'descr="The starting material"'));
    const got = readPptx(bytes);
    expect(altOf(docsOf(got)[0])).toBe('The starting material');
    const later = await resave(got, (d) => { const [a] = [...d.atoms.values()]; const n = d.addAtom(a.x - 12.5, a.y + 7.2, 8); d.addBond(a.id, n.id); });
    expect(slideXml(later)).toContain('descr="The starting material"');
  });
  it('made from its SMILES is not taken for one', async () => {
    const bytes = await savedDeck([(d) => ethane(d, 100)]);
    expect(slideXml(bytes)).toContain('descr="Chemical structure or scheme"');
    expect(altOf(docsOf(readPptx(bytes))[0])).toBeUndefined();
  });
  it('of two structures in one picture stays with each', async () => {
    const d = docsOf(readPptx(await savedDeck([(x) => { ethane(x, 100, 'Reactant'); ethane(x, 118, 'Product'); }])))[0];
    expect([...d.atoms.values()].filter((a) => a.alt).sort((a, b) => a.x - b.x).map((a) => a.alt)).toEqual(['Reactant', 'Product']);
  });
  it('of a ChemDraw object is its structures\' own, and can be changed and taken off here', async () => {
    const CDXML = '<?xml version="1.0"?><CDXML BoundingBox="0 0 20 0"><page><fragment><n id="1" p="100 100"/><n id="2" p="114.4 100"/><b B="1" E="2"/></fragment></page></CDXML>';
    const files = unzipSync(powerPointDeck(`<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Object 3" descr="Compound 1"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${xf(300, 200, 120, 60, 'p:xfrm')}` +
      `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole"><p:oleObj name="CS ChemDraw Drawing" r:id="rIdOle" imgW="${120 * E}" imgH="${60 * E}" progId="${CHEMDRAW_PROG}"><p:embed/>` +
      `<p:pic><p:nvPicPr><p:cNvPr id="0" name=""/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rIdImg"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xf(300, 200, 120, 60)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:oleObj></a:graphicData></a:graphic></p:graphicFrame>`, { ole: true }));
    files['ppt/embeddings/Microsoft_Excel_Sheet1.xlsx'] = chemdrawObject(cdxmlToCdx(CDXML), CHEMDRAW_PROG);
    const got = readPptx(zipSync(files));
    expect(altOf(docsOf(got)[0])).toBe('Compound 1');
    const kept = { oleKept: got.oleKept };
    const save = (change?: (d: Doc) => void) => resave({ ...got, ...kept } as PptxRead, change);
    const set = (alt?: string) => (d: Doc) => { for (const a of [...d.atoms.values()]) if (a.alt) d.updateAtom(a.id, { alt }); };
    expect(slideXml(await save())).toContain('descr="Compound 1"');
    expect(slideXml(await save(set('Ethane')))).toContain('descr="Ethane"');
    expect(slideXml(await save(set(undefined)))).not.toContain('Compound 1');
  });
});

describe('PowerPoint ▸ connectors and what they are joined to', () => {
  it('a connector is joined to a picture\'s sides in PowerPoint too', async () => {
    const xml = slideXml(await savedDeck([(d) => { const a = d.addShape(picture(100)), b = d.addShape(picture(400)); join2(d, a.id, b.id); }]));
    const ids = [...xml.matchAll(/<p:pic>.*?<p:cNvPr id="(\d+)"/g)].map((m) => m[1]);
    // (a rectangle's sites are its top, left, bottom and right, 0 to 3: presetShapeDefinitions.xml, ECMA-376 Part 1 Annex)
    expect(xml).toContain(`<a:stCxn id="${ids[0]}" idx="3"/><a:endCxn id="${ids[1]}" idx="1"/>`);
  });
  it('a copy PowerPoint put behind the original does not take its connector', async () => {
    for (const [make, el] of [[picture, /<p:pic>.*?<\/p:pic>/], [square, /<p:sp>.*?<\/p:sp>/]] as const) {
      const bytes = changed(await savedDeck([(d) => { const a = d.addShape(make(100)), b = d.addShape(make(400)); join2(d, a.id, b.id); }]), (x) => {
        const first = el.exec(x)![0];
        return x.replace(first, first.replace(/<a:off x="\d+" y="\d+"/, `<a:off x="${50 * E}" y="${400 * E}"`).replace(/<p:cNvPr id="\d+"/, '<p:cNvPr id="900"') + first);
      });
      const d = docsOf(readPptx(bytes))[0], [r] = [...d.arrows.values()];
      expect(r.tail.x).toBeCloseTo(180, 1);
      expect(r.tail.y).toBeCloseTo(130, 1);
      expect(d.shapes.get(r.from!.shape)!.x1).toBeCloseTo(100, 1);
    }
  });
  it('an end on a shape of a group flipped in PowerPoint is on the side it shows on', async () => {
    const bytes = changed(await savedDeck([(d) => { const a = d.addShape(square(100, { grp: 1 })), b = d.addShape(square(300, { grp: 1 })); const r = join2(d, a.id, b.id); d.updateArrow(r.id, { grp: 1 }); }]),
      (x) => x.replace(/(<p:grpSpPr>)<a:xfrm>(?=<a:off x="[1-9])/, '$1<a:xfrm flipH="1">'));
    const d = docsOf(readPptx(bytes))[0], [r] = [...d.arrows.values()];
    // (the first square is on the right now, joined at its left side; the second on the left, at its right side)
    expect([r.from?.port, r.to?.port]).toEqual([3, 1]);
    expect(d.shapes.get(r.from!.shape)!.x1).toBeCloseTo(300, 1);
    expect([r.tail.x, r.head.x].map(Math.round)).toEqual([300, 180]);
  });
});

describe('PowerPoint ▸ ends moved, copied and flipped there', () => {
  /** Two squares and the connector from the first's right side to the second's left, as elements of the slide's tree. */
  const parts = (xml: string) => { const [a, b] = [...xml.matchAll(/<p:sp>.*?<\/p:sp>/g)].map((m) => m[0]); return { a, b, c: /<p:cxnSp>.*?<\/p:cxnSp>/.exec(xml)![0] }; };
  const joined = (grp?: number) => savedDeck([(d) => { const more = grp ? { grp } : {}; const a = d.addShape(square(100, more)), b = d.addShape(square(300, more)); const r = join2(d, a.id, b.id); if (grp) d.updateArrow(r.id, { grp }); }]);
  const flip = (x: string) => x.replace(/(<p:grpSpPr>)<a:xfrm>(?=<a:off x="[1-9])/, '$1<a:xfrm flipH="1">');
  const moveLine = (x: string) => { const { c } = parts(x); return x.replace(c, c.replace(/<a:off x="\d+" y="\d+"/, `<a:off x="${220 * E}" y="${300 * E}"`)); };
  const read = (bytes: Uint8Array) => { const d = docsOf(readPptx(bytes))[0]; return { d, r: [...d.arrows.values()][0] }; };

  it('an end taken off its shape there stays where it was put, in a flipped group too', async () => {
    const plain = read(changed(await joined(1), moveLine)).r;
    const { r } = read(changed(await joined(1), (x) => flip(moveLine(x))));
    expect([plain.from, plain.to, r.from, r.to]).toEqual([undefined, undefined, undefined, undefined]);
    // (the group's middle is at 240: its flip puts an end at 220 at 260, and one at 340 at 140)
    expect(r.tail.x).toBeGreaterThan(r.head.x);
    expect(r.tail.y).toBeCloseTo(300, 0);
  });
  it('a connector outside a flipped group is on the side its shape shows', async () => {
    const bytes = await savedDeck([(d) => { const a = d.addShape(square(100, { grp: 1 })), b = d.addShape(square(300, { grp: 1 })); join2(d, a.id, b.id); }]);
    const { r } = read(changed(bytes, flip));
    expect([r.from?.port, r.to?.port]).toEqual([3, 1]);
    expect([r.tail.x, r.head.x].map(Math.round)).toEqual([300, 180]);
  });
  it('a connector sent behind its shapes stays on the original, not on its copy', async () => {
    for (const order of ['kcab', 'kbca', 'bkca', 'kabc', 'ckab']) {
      const { d, r } = read(changed(await joined(), (x) => {
        const p = parts(x), k = p.a.replace(/<a:off x="\d+" y="\d+"/, `<a:off x="${50 * E}" y="${400 * E}"`).replace(/<p:cNvPr id="\d+"/, '<p:cNvPr id="900"');
        const rest = x.replace(p.a, '@').replace(p.b, '').replace(p.c, '');
        return rest.replace('@', () => [...order].map((o) => ({ ...p, k })[o as 'a']).join(''));
      }));
      expect([order, Math.round(r.tail.x), Math.round(r.tail.y), r.from && Math.round(d.shapes.get(r.from.shape)!.x1), r.to && Math.round(d.shapes.get(r.to.shape)!.x1)]).toEqual([order, 180, 130, 100, 300]);
    }
  });
});

describe('PowerPoint ▸ alt text of other things', () => {
  it('a bracket, symbol or orbital keeps its own, changed or taken off in PowerPoint', async () => {
    for (const sh of [{ kind: 'bracket', bracket: 'square' }, { kind: 'symbol', symbol: 'Plus' }] as Partial<Shape>[]) {
      const bytes = await savedDeck([(d) => { d.addShape({ x1: 100, y1: 100, x2: 110, y2: 160, ...sh, alt: 'Repeat unit' } as Omit<Shape, 'id'>); }]);
      expect(slideXml(bytes)).toContain('descr="Repeat unit"');
      expect(shapesOf(changed(bytes, (x) => x.replace('descr="Repeat unit"', 'descr="Monomer"'))).map((s) => s.alt)).toEqual(['Monomer']);
      expect(shapesOf(changed(bytes, (x) => x.replace(' descr="Repeat unit"', ''))).map((s) => s.alt)).toEqual([undefined]);
    }
  });
  it('a structure\'s own is taken off, and put in another order, as in PowerPoint', async () => {
    const bytes = await savedDeck([(d) => { const a = d.addAtom(100, 100, 6, { alt: 'A gives B' }), b = d.addAtom(114.4, 100); d.addBond(a.id, b.id); }]);
    const alts = (b: Uint8Array) => contentsAlt(docsOf(readPptx(b))[0].contents());
    expect(alts(changed(bytes, (x) => x.replace(' descr="A gives B"', '')))).toBeUndefined();
    expect(alts(changed(bytes, (x) => x.replace('descr="A gives B"', 'descr="B gives A"')))).toBe('B gives A');
  });
  it('an equation in a filled box has it once', async () => {
    const bytes = await savedDeck([(d) => { d.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 160, y2: 130, src: PNG_SRC, px: { w: 60, h: 30 }, math: { tex: 'x^2', size: 18 }, alt: 'x squared' } as Omit<Shape, 'id'>); }]);
    const got = shapesOf(changed(bytes, (x) => x.replace(/(<\/a:prstGeom>)(<a:noFill\/>)?/, '$1<a:solidFill><a:srgbClr val="FFFF00"/></a:solidFill>')));
    expect(got.map((s) => s.alt).filter(Boolean)).toEqual(['x squared']);
    expect(got).toHaveLength(2);
  });
});

describe('Outline View ▸ slide numbers', () => {
  it('count from the first slide number the file sets', () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.settings = { ...d.settings, firstNumber: 5 };
    const host = document.createElement('div');
    document.body.append(host);
    const v = new OutlineView(host, { deck: () => d, go: () => undefined, focusSlide: () => undefined });
    v.show(true);
    expect(host.querySelector('.ol-num')!.textContent).toBe('5');
    expect(host.querySelector<HTMLElement>('.ol-num')!.title).toBe('Edit slide 5');
  });
  it('the Notes Page view counts from it too', () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.settings = { ...d.settings, firstNumber: 5 };
    const host = document.createElement('div');
    const v = new NotesPageView(host, { deck: () => d, open: () => undefined });
    v.show(true);
    expect(host.querySelector('.np-label')!.textContent).toBe('Slide 5');
    expect(host.querySelector('.np-notes')!.getAttribute('aria-label')).toBe('Notes for slide 5');
    v.show(false);
  });
});
