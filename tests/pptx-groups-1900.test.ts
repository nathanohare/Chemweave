// @vitest-environment jsdom
//
// PowerPoint groups whose things something else is stacked among, or that hold a ChemDraw object:
// they stay one group, with its name, after saving and opening again. Every file here is built in
// the test itself (simulated, not made by PowerPoint or ChemDraw). The markup follows ECMA-376
// Part 1 (DrawingML, PresentationML).

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc, type Shape, type Arrow } from '../src/model';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx, type PptxRead } from '../src/io/pptx-read';
import { Package, NS, REL } from '../src/io/ooxml';
import { chemdrawObject } from '../src/io/ole-object';
import { Deck } from '../src/deck/deck';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const OLE_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/oleObject';
const X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
const opts: PptxOptions = {
  async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: { x1: b.x1 - 1, y1: b.y1 - 1, x2: b.x2 + 1, y2: b.y2 + 1 } } : null; },
  async svgToPng() { return PNG; },
};
const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const E = 12700;
const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
const xf = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x * E}" y="${y * E}"/><a:ext cx="${w * E}" cy="${h * E}"/></a:xfrm>`;
const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;
const S = 'ppt/slides/slide1.xml';

/**
 * A one-slide deck as PowerPoint saves one, with `body` in the slide's shape tree; `parts` adds
 * the slide's other parts (path from the package root, relationship type, bytes, external), and
 * their relationship ids are handed to `body`.
 */
function deck(body: (rids: string[]) => string, parts: { path: string; rel: string; bytes?: Uint8Array; type?: string }[] = [], more?: (pkg: Package) => void): Uint8Array {
  const pkg = new Package();
  pkg.defaultType('png', 'image/png');
  pkg.defaultType('bin', 'application/vnd.openxmlformats-officedocument.oleObject');
  pkg.relate('', REL.officeDocument, 'ppt/presentation.xml');
  const P = 'ppt/presentation.xml';
  const mRel = pkg.relate(P, REL.slideMaster, 'slideMasters/slideMaster1.xml');
  const sRel = pkg.relate(P, REL.slide, 'slides/slide1.xml');
  pkg.add(P, `${H}<p:presentation ${X}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${mRel}"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="${sRel}"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`, ct('presentationml.presentation.main'));
  const M = 'ppt/slideMasters/slideMaster1.xml';
  pkg.relate(M, REL.theme, '../theme/theme1.xml');
  pkg.add('ppt/theme/theme1.xml', `${H}<a:theme xmlns:a="${NS.a}" name="Office Theme"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2></a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri Light"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"/></a:themeElements></a:theme>`, ct('theme'));
  const lRel = pkg.relate(M, REL.slideLayout, '../slideLayouts/slideLayout1.xml');
  pkg.add(M, `${H}<p:sldMaster ${X}><p:cSld><p:spTree>${GRP}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>` +
    `<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="${lRel}"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`, ct('presentationml.slideMaster'));
  const L = 'ppt/slideLayouts/slideLayout1.xml';
  pkg.relate(L, REL.slideMaster, '../slideMasters/slideMaster1.xml');
  pkg.add(L, `${H}<p:sldLayout ${X} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>${GRP}</p:spTree></p:cSld></p:sldLayout>`, ct('presentationml.slideLayout'));
  pkg.relate(S, REL.slideLayout, '../slideLayouts/slideLayout1.xml');
  const rids = parts.map((p) => {
    if (!p.bytes) return pkg.relate(S, p.rel, p.path, true);
    pkg.add(p.path, p.bytes, p.type);
    return pkg.relate(S, p.rel, '../' + p.path.slice('ppt/'.length));
  });
  pkg.add(S, `${H}<p:sld ${X}><p:cSld><p:spTree>${GRP}${body(rids)}</p:spTree></p:cSld></p:sld>`, ct('presentationml.slide'));
  more?.(pkg);
  return pkg.build();
}

function docOf(got: PptxRead, k = 0): Doc {
  const d = new Doc();
  d.style = { ...got.master.drawing };
  d.restoreContents(got.slides[k].contents);
  return d;
}


const save = (got: PptxRead, change?: (d: Doc) => void) => writePptx({ size: got.size, master: got.master, settings: got.settings, oleKept: got.oleKept, slides: got.slides.map((s, k) => { const doc = docOf(got, k); if (change) doc.edit('change', () => change(doc)); return { layout: s.layout, doc, notes: '' }; }) } as DeckData, opts);
const resave = async (got: PptxRead, change?: (d: Doc) => void) => readPptx(await save(got, change));
const textBox = (id: number, y: number) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="TextBox ${id - 1}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xf(100, y, 300, 40)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1800"/><a:t>Text</a:t></a:r></a:p></p:txBody></p:sp>`;
/** An OLE object's frame as PowerPoint writes one (ECMA-376 Part 1, 19.3.2.4 oleObj). */
const oleFrame = (ole: string, pic: string, id: number, x: number) =>
  `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Object ${id - 1}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>` +
  `<p:xfrm><a:off x="${x * E}" y="${200 * E}"/><a:ext cx="${120 * E}" cy="${60 * E}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole">` +
  `<p:oleObj name="Object" r:id="${ole}" imgW="${120 * E}" imgH="${60 * E}" progId="ChemDraw.Document.6.0"><p:embed/>` +
  `<p:pic><p:nvPicPr><p:cNvPr id="0" name=""/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${pic}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
  `<p:spPr>${xf(x, 200, 120, 60)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:oleObj></a:graphicData></a:graphic></p:graphicFrame>`;

const table = (cells: string, id: number, x: number) => `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Table ${id - 1}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${xf(x, 300, 100, 40).replace(/a:xfrm/g, 'p:xfrm')}` +
  `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="${100 * E}"/></a:tblGrid><a:tr h="${40 * E}">${cells}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
const CELL = '<a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:rPr lang="en-US"/><a:t>A</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>';
const group = (id: number, name: string, inner: string) => `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${inner}</p:grpSp>`;
/** A ChemDraw object's drawing: ethane, and with `two` another beside it (CDXML text, as such an object may hold it; two atoms and a bond, no value checked). */
const drawing = (two = false) => strToU8(`<?xml version="1.0"?><CDXML><page><fragment><n id="1" p="100 100"/><n id="2" p="114 100"/><b id="3" B="1" E="2"/></fragment>${two ? '<fragment><n id="4" p="150 100"/><n id="5" p="164 100"/><b id="6" B="4" E="5"/></fragment>' : ''}</page></CDXML>`);
/** The slide `body` makes from two ChemDraw objects' and a picture's relationship ids. */
const withObjects = (body: (a: string, b: string, pic: string) => string, two = false) => deck(([a, b, pic]) => body(a, b, pic), [
  { path: 'ppt/embeddings/oleObject1.bin', rel: OLE_REL, bytes: chemdrawObject(drawing(two), 'ChemDraw.Document.6.0') },
  { path: 'ppt/embeddings/oleObject2.bin', rel: OLE_REL, bytes: chemdrawObject(drawing(two), 'ChemDraw.Document.6.0') },
  { path: 'ppt/media/image1.png', rel: REL.image, bytes: PNG },
]);
/** Each group's name and what is in it, left to right: atoms (a), tables (t), other shapes (s), text (c), lines (r). */
const groups = (d: Doc) => {
  const out = new Map<string, string[]>();
  const add = (g: number | undefined, name: string | undefined, what: string) => { const k = g === undefined ? 'none' : `${g}`; out.set(k, [...(out.get(k) ?? [name ?? '']), what]); };
  for (const a of d.atoms.values()) add(a.grp, a.grpName, 'a');
  for (const s of d.shapes.values()) add(s.grp, s.grpName, s.kind === 'table' ? 't' : 's');
  for (const c of d.captions.values()) add(c.grp, c.grpName, 'c');
  for (const r of d.arrows.values()) add(r.grp, r.grpName, 'r');
  const none = out.get('none')?.slice(1).sort().join('') ?? '';
  out.delete('none');
  return { none, in: [...out.values()].map(([name, ...x]) => `${name}:${x.sort().join('')}`).sort() };
};

describe('PowerPoint groups that each hold a ChemDraw object and a table', () => {
  const file = () => withObjects((a, b, pic) => group(20, 'First', oleFrame(a, pic, 4, 100) + table(CELL, 5, 100)) + group(21, 'Second', oleFrame(b, pic, 6, 400) + table(CELL, 7, 400)));

  it('stay two groups with their names, saved once and again', async () => {
    let got = readPptx(file());
    for (let k = 0; k < 3; k++) {
      expect(groups(docOf(got)), `save ${k}`).toEqual({ none: '', in: ['First:aat', 'Second:aat'] });
      got = await resave(got);
    }
  });
});

describe('groups of ChemDraw objects taken apart in PowerPoint', () => {
  it('are not put back together', async () => {
    // (saved as one group here, then ungrouped in PowerPoint: its things stand by themselves)
    const got = readPptx(withObjects((a, _b, pic) => group(20, 'First', oleFrame(a, pic, 4, 100) + textBox(5, 400))));
    const files = unzipSync(await save(got)), S1 = 'ppt/slides/slide1.xml';
    files[S1] = strToU8(strFromU8(files[S1]).replace(/<p:grpSp>.*?<\/p:grpSpPr>|<p:grpSp>.*?<p:grpSpPr\/>/s, '').replace('</p:grpSp>', ''));
    expect(docOf(readPptx(zipSync(files))).atoms.size).toBe(2);
    for (const a of docOf(readPptx(zipSync(files))).atoms.values()) expect(a.grp).toBeUndefined();
  });
});

describe('a ChemDraw object partly in a group made here', () => {
  it('keeps the part in the group, and the rest out of it', async () => {
    const got = readPptx(withObjects((a, _b, pic) => oleFrame(a, pic, 4, 100), true));
    const back = await resave(got, (d) => { for (const a of [...d.atoms.values()].sort((p, q) => p.x - q.x).slice(0, 2)) d.updateAtom(a.id, { grp: 1, grpName: 'Half' }); });
    expect(groups(docOf(back))).toEqual({ none: 'aa', in: ['Half:aa'] });
  });
});

describe('a group with something else stacked among its things', () => {
  const square = (x: number, more: Partial<Shape> = {}): Omit<Shape, 'id'> => ({ kind: 'geo', geo: 'rect', x1: x, y1: 100, x2: x + 80, y2: 160, ...more });
  const plain = (x: number, more: Partial<Shape> = {}): Omit<Shape, 'id'> => ({ kind: 'rect', x1: x, y1: 100, x2: x + 80, y2: 160, ...more });
  const tableShape = (x: number, more: Partial<Shape> = {}): Omit<Shape, 'id'> => ({ kind: 'table', x1: x, y1: 100, x2: x + 100, y2: 140, table: { cols: [100], rows: [[{ runs: [{ text: 'Entry' }] }]], head: 1, lines: 'acs' }, ...more });
  const g = { grp: 1, grpName: 'Mine' };
  const saved = async (make: (d: Doc) => void) => {
    const base = Deck.blank(new Doc()), d = new Doc();
    d.bulk(() => make(d));
    return readPptx(await writePptx({ size: base.size, master: base.master, slides: [{ id: 1, layout: 'blank', doc: d, notes: '' }] } as DeckData, opts));
  };

  it('stays one group of shapes and a table', async () => {
    for (const make of [square, plain]) {
      const got = await saved((d) => { d.addShape(make(100, g)); d.addShape(square(150)); d.addShape(tableShape(300, g)); d.addShape(make(450, g)); });
      expect(groups(docOf(got)), make(0).kind).toEqual({ none: 's', in: ['Mine:sst'] });
      expect(groups(docOf(await resave(got)))).toEqual({ none: 's', in: ['Mine:sst'] });
    }
  });

  it('stays one group of a line, shapes and text', async () => {
    const got = await saved((d) => {
      d.addShape(square(100, g));
      d.addShape(square(150));
      d.addShape(tableShape(300, g));
      d.addArrow({ tail: { x: 100, y: 300 }, head: { x: 200, y: 300 }, headStyle: 'full', ...g } as Omit<Arrow, 'id'>);
      d.addCaption({ x: 100, y: 400, runs: [{ text: 'Text' }], justify: 'left', ...g });
    });
    expect(groups(docOf(got))).toEqual({ none: 's', in: ['Mine:crst'] });
  });
});
