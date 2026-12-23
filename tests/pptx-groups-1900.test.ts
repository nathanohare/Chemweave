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

  it('are two groups in the saved file for PowerPoint too', async () => {
    const slide = strFromU8(unzipSync(await save(readPptx(file())))[S]);
    expect(slide.split('<p:grpSp>').length - 1).toBe(2);
    expect(slide).toContain('name="First"');
    expect(slide).toContain('name="Second"');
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
  /** One that is over the group's first thing and under its others, whatever is put next to what. */
  const wide = (): Omit<Shape, 'id'> => square(120, { x2: 700 });
  const g = { grp: 1, grpName: 'Mine' };
  const written = async (...makes: ((d: Doc) => void)[]) => {
    const base = Deck.blank(new Doc());
    return writePptx({ size: base.size, master: base.master, slides: makes.map((make, k) => { const d = new Doc(); d.bulk(() => make(d)); return { id: k + 1, layout: 'blank', doc: d, notes: '' }; }) } as DeckData, opts);
  };
  const saved = async (...makes: ((d: Doc) => void)[]) => readPptx(await written(...makes));
  /** A file with its slides' shape trees changed, as PowerPoint would. */
  const changed = (file: Uint8Array, change: (slides: string[]) => string[]) => {
    const files = unzipSync(file), names = Object.keys(files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).sort();
    change(names.map((f) => strFromU8(files[f]))).forEach((x, k) => { files[names[k]] = strToU8(x); });
    return readPptx(zipSync(files));
  };
  const SP = /<p:sp>.*?<\/p:sp>/gs;
  const three = (d: Doc) => { d.addShape(square(100, g)); d.addShape(wide()); d.addShape(square(300, g)); d.addShape(square(450, g)); };

  it('stays one group of shapes and a table', async () => {
    for (const make of [square, plain]) {
      const got = await saved((d) => { d.addShape(make(100, g)); d.addShape(wide()); d.addShape(tableShape(300, g)); d.addShape(make(450, g)); });
      expect(groups(docOf(got)), make(0).kind).toEqual({ none: 's', in: ['Mine:sst'] });
      expect(groups(docOf(await resave(got)))).toEqual({ none: 's', in: ['Mine:sst'] });
    }
  });

  it('stays one group of a line, shapes and text', async () => {
    const got = await saved((d) => {
      d.addShape(square(100, g));
      d.addShape(square(120, { x2: 700, y2: 500 }));
      d.addShape(tableShape(300, g));
      d.addArrow({ tail: { x: 130, y: 300 }, head: { x: 200, y: 300 }, headStyle: 'full', ...g } as Omit<Arrow, 'id'>);
      d.addCaption({ x: 130, y: 400, runs: [{ text: 'Text' }], justify: 'left', ...g });
    });
    expect(groups(docOf(got))).toEqual({ none: 's', in: ['Mine:crst'] });
  });

  it('is one group in the file when that changes nothing on the slide', async () => {
    // (the ungrouped one covers only the first: it can stand in front of the whole group)
    const file = await written((d) => { d.addShape(square(100, g)); d.addShape(square(150, { name: 'Other' })); d.addShape(square(300, g)); d.addShape(square(450, g)); });
    const slide = strFromU8(unzipSync(file)[S]);
    const group = /<p:grpSp>.*<\/p:grpSp>/s.exec(slide)![0];
    expect(group.match(SP)).toHaveLength(3);
    expect(slide.indexOf('name="Other"')).toBeGreaterThan(slide.indexOf('</p:grpSp>'));
    expect(groups(docOf(readPptx(file)))).toEqual({ none: 's', in: ['Mine:sss'] });
  });

  it('is left in pieces, each in its place, where the other thing is between two of them', async () => {
    const slide = strFromU8(unzipSync(await written(three))[S]);
    expect(slide.replace(/<p:nvGrpSpPr>.*?<\/p:grpSpPr>|<p:nvGrpSpPr>.*?<p:grpSpPr\/>/gs, '').match(/<p:sp>|<p:grpSp>|<\/p:grpSp>/g)!.slice(0, 6)).toEqual(['<p:sp>', '<p:sp>', '<p:grpSp>', '<p:sp>', '<p:sp>', '</p:grpSp>']);
  });

  it('keeps a line after the shapes it is stuck to when its group is put together', async () => {
    const got = await saved((d) => {
      d.addShape(square(700, g));
      const a = d.addShape(square(100)), b = d.addShape(square(400));
      d.addArrow({ tail: { x: 180, y: 130 }, head: { x: 400, y: 130 }, headStyle: 'full', from: { shape: a.id, port: 1 }, to: { shape: b.id, port: 3 }, ...g } as Omit<Arrow, 'id'>);
    });
    const d = docOf(got), r = [...d.arrows.values()][0];
    expect(groups(d)).toEqual({ none: 'ss', in: ['Mine:rs'] });
    expect([r.from?.shape, r.to?.shape].every((x) => x !== undefined && d.shapes.has(x))).toBe(true);
  });

  it('does not take in a copy of one of its things, on its slide or another', async () => {
    const file = await written(three, (d) => { d.addShape(square(100, { grp: 1, grpName: 'Other' })); d.addShape(square(300, { grp: 1, grpName: 'Other' })); });
    // (a copy keeps the tags: their relationship is copied to the other slide with it)
    const files = unzipSync(file), rels = (k: number) => `ppt/slides/_rels/slide${k}.xml.rels`;
    const one = strFromU8(files[S]).match(SP)![0], rids = [...one.matchAll(/r:id="([^"]+)"/g)].map((m) => m[1]);
    const kept = rids.map((id) => strFromU8(files[rels(1)]).match(/<Relationship [^>]*>/g)!.find((x) => x.includes(`Id="${id}"`))!.replace(`Id="${id}"`, `Id="c${id}"`));
    files[rels(2)] = strToU8(strFromU8(files[rels(2)]).replace('</Relationships>', `${kept.join('')}</Relationships>`));
    const got = changed(zipSync(files), ([a, b]) => [a.replace('</p:spTree>', `${one}</p:spTree>`), b.replace('</p:spTree>', `${one.replace(/r:id="/g, 'r:id="c')}</p:spTree>`)]);
    expect(groups(docOf(got, 0))).toEqual({ none: 'ss', in: ['Mine:sss'] });
    expect(groups(docOf(got, 1))).toEqual({ none: 's', in: ['Other:ss'] });
  });

  it('is two groups when PowerPoint made a copy of all of it', async () => {
    const got = changed(await written(three), ([x]) => {
      const piece = /<p:grpSp>.*<\/p:grpSp>/s.exec(x)![0];
      return [x.replace('</p:spTree>', `${piece}</p:spTree>`)];
    });
    expect(groups(docOf(got))).toEqual({ none: 's', in: ['Mine:ss', 'Mine:sss'] });
  });

  it('does not take in a shape PowerPoint grouped with one of its things', async () => {
    const got = changed(await written(three), ([x]) => {
      // (the first of the group and the one over it, grouped)
      const sp = x.match(SP)!;
      return [x.replace(sp[0] + sp[1], `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="90" name="New"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${sp[0]}${sp[1]}</p:grpSp>`)];
    });
    expect(groups(docOf(got))).toEqual({ none: '', in: ['Mine:ss', 'New:ss'] });
  });

  it('has the name one of its pieces was given in PowerPoint', async () => {
    const got = changed(await written(three), ([x]) => [x.replace('name="Mine"', 'name="Renamed"')]);
    expect(groups(docOf(got))).toEqual({ none: 's', in: ['Renamed:sss'] });
    expect(groups(docOf(await resave(got)))).toEqual({ none: 's', in: ['Renamed:sss'] });
  });

  it('is no group when only one of its things is left', async () => {
    const got = changed(await written(three), ([x]) => [x.replace(/<p:grpSp>.*<\/p:grpSp>/s, '')]);
    expect(groups(docOf(got))).toEqual({ none: 'ss', in: [] });
  });

  it('stays one group in a file saved before the notes said which slide and thing they are for', async () => {
    // (only tables and pictures had a note then, with no slide or thing in it)
    const files = unzipSync(await written((d) => { [square(100, g), tableShape(200, g), wide(), tableShape(400, g)].forEach((x, i) => d.addShape({ ...x, stack: i + 1 })); }));
    let shapes = 0, tables = 0;
    for (const f of Object.keys(files).filter((x) => x.startsWith('ppt/tags/'))) {
      const x = strFromU8(files[f]), note = /<p:tag [^>]*name="CHEMILLUSTRATOR_TABLE_GROUP"[^>]*\/>/;
      if (!note.test(x)) continue;
      if (x.includes('name="CHEMILLUSTRATOR_TABLE"')) { tables++; files[f] = strToU8(x.replace(/,&quot;on&quot;:\d+,&quot;n&quot;:\d+/, '')); } else { shapes++; files[f] = strToU8(x.replace(note, '')); }
      expect(strFromU8(files[f])).not.toContain('&quot;on&quot;');
    }
    expect([shapes, tables]).toEqual([1, 2]);
    expect(groups(docOf(readPptx(zipSync(files))))).toEqual({ none: 's', in: ['Mine:stt'] });
  });

  it('is not put together over what a thing paints past its box', async () => {
    const turned = (d: Doc) => d.addCaption({ x: 140, y: 40, rot: 90, runs: [{ text: 'A long line of text' }], justify: 'left' });
    const glow = (d: Doc) => d.addShape(square(190, { glow: { color: '#FF0000', size: 20, transparency: 0 } }));
    const line = (d: Doc) => d.addShape({ kind: 'line', x1: 90, y1: 160, x2: 200, y2: 160, lineWidth: 6 });
    for (const over of [turned, glow, line]) {
      const file = await written((d) => { d.addShape(square(100, { ...g, name: 'Under', stack: 1 })); d.updateShape(d.addShape(square(600, { ...g, name: 'Last' })).id, { stack: 3 }); const o = over(d); if (d.captions.has(o.id)) d.updateCaption(o.id, { stack: 2 }); else d.updateShape(o.id, { stack: 2 }); });
      const slide = strFromU8(unzipSync(file)[S]);
      const names = [...slide.matchAll(/<p:cNvPr id="\d+" name="([^"]*)"/g)].map((m) => m[1]);
      const at = names.findIndex((n) => n !== 'Under' && n !== 'Last' && n !== 'Mine' && n !== '');
      expect(at, names.join()).toBeGreaterThan(names.indexOf('Under'));
    }
  });

  it('keeps out a shape copied from a whole group of another slide', async () => {
    const files = unzipSync(await written((d) => { d.addShape(square(100, { grp: 1, grpName: 'Other' })); d.addShape(square(300, { grp: 1, grpName: 'Other' })); }, three)), rels = (k: number) => `ppt/slides/_rels/slide${k}.xml.rels`;
    const one = strFromU8(files[S]).match(SP)![0], rids = [...one.matchAll(/r:id="([^"]+)"/g)].map((m) => m[1]);
    const kept = rids.map((id) => strFromU8(files[rels(1)]).match(/<Relationship [^>]*>/g)!.find((x) => x.includes(`Id="${id}"`))!.replace(`Id="${id}"`, `Id="c${id}"`));
    files[rels(2)] = strToU8(strFromU8(files[rels(2)]).replace('</Relationships>', `${kept.join('')}</Relationships>`));
    const got = changed(zipSync(files), ([a, b]) => [a, b.replace('</p:spTree>', `${one.replace(/r:id="/g, 'r:id="c')}</p:spTree>`)]);
    expect(groups(docOf(got, 1))).toEqual({ none: 'ss', in: ['Mine:sss'] });
  });

  it('keeps the slide\'s title in it', async () => {
    const got = await saved((d) => { three(d); d.addCaption({ x: 100, y: 40, ph: 'title', runs: [{ text: 'Title' }], justify: 'left', ...g }); });
    expect(groups(docOf(got))).toEqual({ none: 's', in: ['Mine:csss'] });
  });

  it('is saved and read again with a note of far too many groups inside one another', async () => {
    const files = unzipSync(await save(readPptx(withObjects((a, _b, pic) => oleFrame(a, pic, 4, 100))), (d) => { for (const a of [...d.atoms.values()]) d.updateAtom(a.id, { grp: 1 }); }));
    let found = 0;
    for (const f of Object.keys(files).filter((x) => x.startsWith('ppt/tags/'))) {
      const x = strFromU8(files[f]), p = Array.from({ length: 30000 }, (_, i) => i + 1).join(',');
      const y = x.replace(/&quot;p&quot;:\[1\]/, `&quot;p&quot;:[${p}],&quot;apart&quot;:1,&quot;on&quot;:0,&quot;all&quot;:1`);
      if (y !== x) { found++; files[f] = strToU8(y); }
    }
    expect(found).toBe(1);
    const got = readPptx(zipSync(files));
    expect(docOf(got).atoms.size).toBe(2);
    expect(docOf(await resave(got)).atoms.size).toBe(2);
  });

  it('keeps a ChemDraw object in it, also one whose drawing has a group of its own', async () => {
    const box = (id: number, x: number, w: number) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Box ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(x, 200, w, 60)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="DDDDDD"/></a:solidFill></p:spPr></p:sp>`;
    const own = strToU8('<?xml version="1.0"?><CDXML><page><group><fragment><n id="1" p="100 100"/><n id="2" p="114 100"/><b id="3" B="1" E="2"/></fragment></group><fragment><n id="4" p="150 100"/><n id="5" p="164 100"/><b id="6" B="4" E="5"/></fragment></page></CDXML>');
    for (const bytes of [drawing(true), own]) {
      const got = readPptx(deck(([a, pic]) => box(4, 100, 100) + box(5, 150, 300) + oleFrame(a, pic, 6, 300), [
        { path: 'ppt/embeddings/oleObject1.bin', rel: OLE_REL, bytes: chemdrawObject(bytes, 'ChemDraw.Document.6.0') },
        { path: 'ppt/media/image1.png', rel: REL.image, bytes: PNG },
      ]));
      const back = await resave(got, (d) => {
        for (const a of [...d.atoms.values()]) d.updateAtom(a.id, { grp: 9, grpPath: undefined, grpName: 'First' });
        const first = [...d.shapes.values()].sort((p, q) => p.x1 - q.x1)[0];
        d.updateShape(first.id, { grp: 9, grpName: 'First' });
      });
      expect(groups(docOf(back))).toEqual({ none: 's', in: ['First:aaaas'] });
      expect(groups(docOf(await resave(back)))).toEqual({ none: 's', in: ['First:aaaas'] });
    }
  });
});

describe('a group with an animated thing in it', () => {
  it('keeps its ChemDraw object, though it is not a group in PowerPoint', async () => {
    const got = readPptx(withObjects((a, _b, pic) => group(20, 'First', oleFrame(a, pic, 4, 100) + textBox(5, 400))));
    const doc = docOf(got), text = [...doc.captions.values()][0];
    const file = await writePptx({ size: got.size, master: got.master, settings: got.settings, oleKept: got.oleKept, slides: [{ layout: got.slides[0].layout, doc, notes: '', anims: [{ target: { kind: 'caption', id: text.id }, effect: 'fade', start: 'click', dur: 0.5, delay: 0 }] }] } as DeckData, opts);
    expect(strFromU8(unzipSync(file)[S])).not.toContain('<p:grpSp>');
    expect(groups(docOf(readPptx(file)))).toEqual({ none: '', in: ['First:aac'] });
  });
});
