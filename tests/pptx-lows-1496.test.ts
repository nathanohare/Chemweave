// @vitest-environment jsdom
//
// PowerPoint reader and writer low-severity fixes (batch PowerPoint 15). One describe block for each
// item taken. Every file here is built in the test itself (simulated, not made by PowerPoint). The
// markup follows ECMA-376 Part 1 (DrawingML, PresentationML).

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc, type Shape, type Arrow, type Caption } from '../src/model';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx, type PptxRead } from '../src/io/pptx-read';
import { Package, NS, REL } from '../src/io/ooxml';
import { Deck } from '../src/deck/deck';
import { deckData, deckFromData } from '../src/deck/show-link';
import { drawScreen } from '../src/deck/slide-view';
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
const textBox = (id: number, y: number, body = '<a:bodyPr wrap="square"/>') => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="TextBox ${id - 1}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xf(100, y, 300, 40)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody>${body}<a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1800"/><a:t>Text</a:t></a:r></a:p></p:txBody></p:sp>`;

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

describe('PowerPoint writer ▸ a text box that grows with its text', () => {
  const heightAfter = async (change: (d: Doc) => void) => {
    const got = readPptx(powerPointDeck(textBox(4, 100, '<a:bodyPr wrap="square"><a:spAutoFit/></a:bodyPr>').replace('</a:p>', '</a:p><a:p><a:r><a:rPr lang="en-US" sz="1800"/><a:t>More</a:t></a:r></a:p>')));
    const xml = slideXml(await resave(got, change));
    return Number(/<a:ext cx="\d+" cy="(\d+)"\/><\/a:xfrm><a:prstGeom prst="rect">/.exec(xml)![1]) / E;
  };
  const only = (d: Doc) => [...d.captions.values()][0];

  it('is made taller for wider line spacing', async () => {
    expect(await heightAfter((d) => d.updateCaption(only(d).id, { lineSpacing: 3 }))).toBeGreaterThan(60);
  });
  it('is fitted again after a change of columns, capitals, letter spacing or list level', async () => {
    const changes: Partial<Caption>[] = [{ cols: 2, colGap: 100 }, { runs: [{ text: 'Text\nMore', size: 18, allCaps: true }] as Caption['runs'] }, { runs: [{ text: 'Text\nMore', size: 18, spacing: 30 }] as Caption['runs'] }];
    for (const c of changes) expect(await heightAfter((d) => d.updateCaption(only(d).id, c)), JSON.stringify(c)).not.toBe(40);
  });
  it('keeps the height it had while nothing about its text changed, also one kept by an earlier version', async () => {
    expect(await heightAfter(() => undefined)).toBe(40);
    // (an earlier version's frame has no print of the line spacing: the box is left as it is)
    expect(await heightAfter((d) => { const c = only(d); const { t2: _, ...k } = JSON.parse(c.pbox!) as Record<string, unknown>; d.updateCaption(c.id, { pbox: JSON.stringify(k) }); })).toBe(40);
  });
});

describe('PowerPoint ▸ a table in a group', () => {
  it('stays in its group, with its name, after saving and opening again', async () => {
    const bytes = await savedDeck([(d) => { d.addShape(square(100, { grp: 1, grpName: 'Results' })); d.addShape(tableShape(200, { grp: 1, grpName: 'Results' })); d.addShape(square(400)); }]);
    const d = docsOf(readPptx(bytes))[0];
    const [box, tb] = [[...d.shapes.values()].find((s) => s.kind === 'geo' && s.x1 < 200)!, [...d.shapes.values()].find((s) => s.kind === 'table')!];
    expect(tb.grp).toBeDefined();
    expect(tb.grp).toBe(box.grp);
    expect(tb.grpName).toBe('Results');
    expect([...d.shapes.values()].find((s) => s.x1 > 300)!.grp).toBeUndefined();
  });

  it('stays in its group with something else stacked among its things', async () => {
    const bytes = await savedDeck([(d) => {
      const ids = [d.addShape(square(100)).id, d.addShape(square(200)).id];
      d.addShape(square(300));
      ids.push(d.addShape(tableShape(400)).id);
      for (const id of ids) d.updateShape(id, { grp: 1 });
    }]);
    const d = docsOf(readPptx(bytes))[0];
    const table = [...d.shapes.values()].find((x) => x.kind === 'table')!;
    expect(table.grp).toBeDefined();
    expect([...d.shapes.values()].filter((x) => x.grp === table.grp).length).toBe(3);
  });

  // (a structure in a slide's drawing: ethane drawn as two atoms and a bond, no value checked)
  const structure = (d: Doc, x: number, grp: number, y = 100) => {
    const a = d.addAtom(x, y, 6, { grp }), b = d.addAtom(x + 20, y, 6, { grp });
    d.addBond(a.id, b.id);
    return a.id;
  };
  const groupsAt = (d: Doc) => ({
    atoms: [...d.atoms.values()].sort((p, q) => p.x - q.x).filter((_, i) => i % 2 === 0).map((a) => a.grp),
    tables: [...d.shapes.values()].filter((s) => s.kind === 'table').sort((p, q) => p.x1 - q.x1).map((s) => s.grp),
  });

  it('two tables each grouped with a structure stay two groups, saved again too', async () => {
    const bytes = await savedDeck([(d) => { for (const [g, x] of [[1, 100], [2, 400]]) { structure(d, x, g); d.addShape(tableShape(x + 60, { grp: g })); } }]);
    const got = readPptx(bytes);
    for (const deck of [got, readPptx(await resave(got))]) {
      const { atoms, tables } = groupsAt(docsOf(deck)[0]);
      expect(atoms).toEqual(tables);
      expect(new Set(atoms).size).toBe(2);
      expect(atoms).not.toContain(undefined);
    }
  });

  it('structures in groups of their own stay in them, with something stacked among each group\'s things', async () => {
    const bytes = await savedDeck([(d) => {
      for (const [g, x] of [[3, 100], [7, 400]]) { d.addShape(square(x - 60, { grp: g })); d.addShape(square(x, { y1: 300, y2: 340 })); structure(d, x, g); d.addShape(tableShape(x + 60, { grp: g })); }
    }]);
    const { atoms, tables } = groupsAt(docsOf(readPptx(bytes))[0]);
    expect(atoms).toEqual(tables);
    expect(new Set(atoms).size).toBe(2);
    expect(atoms).not.toContain(undefined);
  });

  it('a table grouped with an equation or a picture stays with it when something is stacked between them', async () => {
    const math = { math: { tex: 'x^2', size: 18, color: '#000000', font: 'Arial' } } as Partial<Shape>;
    for (const what of [math, {}]) {
      const bytes = await savedDeck([(d) => { d.addShape(picture(100, { ...what, grp: 1, grpName: 'Results' })); d.addShape(square(250)); d.addShape(tableShape(400, { grp: 1, grpName: 'Results' })); }]);
      const shapes = [...docsOf(readPptx(bytes))[0].shapes.values()];
      const [pic, tb] = ['picture', 'table'].map((k) => shapes.find((s) => s.kind === k)!);
      expect(tb.grp).toBeDefined();
      expect([pic.grp, pic.grpName]).toEqual([tb.grp, 'Results']);
      expect(shapes.find((s) => s.kind === 'geo')!.grp).toBeUndefined();
    }
  });

  it('is grouped as in PowerPoint: two groups of a table and a text box, and one of two tables', () => {
    const cell = '<a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:rPr lang="en-US"/><a:t>A</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>';
    const group = (id: number, inner: string) => `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="Group ${id - 1}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${inner}</p:grpSp>`;
    const got = readPptx(powerPointDeck(group(20, textBox(4, 100) + table(cell, 5)) + group(21, textBox(6, 300) + table(cell, 7)) + group(22, table(cell, 8) + table(cell, 9))));
    const c = got.slides[0].contents;
    const tables = c.shapes.filter((s) => s.kind === 'table').map((s) => s.grp), texts = c.captions.map((x) => x.grp);
    expect(tables).toHaveLength(4);
    expect(tables.slice(0, 2)).toEqual(texts);
    expect(tables[2]).toBe(tables[3]);
    expect(new Set(tables).size).toBe(3);
    for (const g of tables) expect(g).toBeLessThan(100);
  });
});

describe('PowerPoint ▸ alt text of an embedded object', () => {
  it('comes in with its picture and is saved again', async () => {
    const got = readPptx(powerPointDeck(`<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Object 3" descr="A table of yields"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${xf(300, 200, 120, 60, 'p:xfrm')}` +
      `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole"><p:oleObj name="Worksheet" r:id="rIdOle" imgW="${120 * E}" imgH="${60 * E}" progId="Excel.Sheet.12"><p:embed/>` +
      `<p:pic><p:nvPicPr><p:cNvPr id="0" name=""/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rIdImg"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xf(300, 200, 120, 60)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:oleObj></a:graphicData></a:graphic></p:graphicFrame>`, { ole: true }));
    expect(got.slides[0].contents.shapes[0]).toMatchObject({ kind: 'picture', alt: 'A table of yields' });
    expect(slideXml(await resave(got))).toContain('descr="A table of yields"');
  });
});

describe('PowerPoint ▸ alt text of an equation', () => {
  it('is saved on the equation and its picture, and comes back', async () => {
    const equation = (alt?: string) => (d: Doc) => { d.addShape(picture(100, { math: { tex: 'x^2', size: 18, color: '#000000', font: 'Arial' }, ...(alt ? { alt } : {}) })); };
    const bytes = await savedDeck([equation('The square of x'), equation()]);
    expect(slideXml(bytes).match(/descr="The square of x"/g)).toHaveLength(2);
    const [one, two] = docsOf(readPptx(bytes)).map((d) => [...d.shapes.values()][0]);
    expect(one.math?.tex).toBe('x^2');
    expect(one.alt).toBe('The square of x');
    // (one with no alt text has none: not the formula its picture is described by)
    expect(two.alt).toBeUndefined();
  });
});

describe('PowerPoint writer ▸ the same video on several slides', () => {
  it('is stored once, and another one beside it', async () => {
    const video = (bytes: number[]) => (d: Doc) => { d.addShape(picture(100, { video: { src: `data:video/mp4;base64,${btoa(String.fromCharCode(...bytes))}`, start: 'click', once: true } as Shape['video'] })); };
    const bytes = await savedDeck([video([1, 2, 3, 4]), video([1, 2, 3, 4]), video([1, 2, 3, 5])]);
    expect(Object.keys(unzipSync(bytes)).filter((n) => /\.mp4$/.test(n))).toHaveLength(2);
    const back = docsOf(readPptx(bytes)).map((d) => [...d.shapes.values()][0].video?.src);
    expect(back[0]).toBeTruthy();
    expect(back[1]).toBe(back[0]);
    expect(back[2]).not.toBe(back[0]);
  });
});

describe('PowerPoint writer ▸ a connector on a flipped shape', () => {
  it('is stuck to the side it is on: PowerPoint flips a shape\'s connection sites with it', async () => {
    const sites = async (flip: Partial<Shape>, ports: [number, number]) => {
      const bytes = await savedDeck([(d) => { const a = d.addShape(square(100, flip)), b = d.addShape(square(300)); join2(d, a.id, b.id, ports); }]);
      const xml = slideXml(bytes);
      return [/<a:stCxn id="\d+" idx="(\d)"/.exec(xml)?.[1], /<a:endCxn id="\d+" idx="(\d)"/.exec(xml)?.[1]];
    };
    // (a rectangle's sites are its top, left, bottom and right, 0 to 3: presetShapeDefinitions.xml, ECMA-376 Part 1 Annex)
    expect(await sites({}, [1, 3])).toEqual(['3', '1']);
    expect(await sites({ flipH: true }, [1, 3])).toEqual(['1', '1']);
    expect(await sites({ flipV: true }, [1, 3])).toEqual(['3', '1']);
    expect(await sites({ flipV: true }, [0, 3])).toEqual(['2', '1']);
    expect(await sites({ flipH: true }, [0, 3])).toEqual(['0', '1']);
  });
});

describe('PowerPoint ▸ a connector between pictures, a table and an equation', () => {
  const EQ: Partial<Shape> = { math: { tex: 'x^2', size: 18, color: '#000000', font: 'Arial' } };
  const things: [string, () => Omit<Shape, 'id'>][] = [['picture', () => picture(100)], ['table', () => tableShape(100)], ['equation', () => picture(100, EQ)]];
  for (const [what, make] of things) {
    it(`stays stuck to a ${what}`, async () => {
      const bytes = await savedDeck([(d) => { d.addShape(square(600)); const a = d.addShape(make()), b = d.addShape(picture(400)); join2(d, a.id, b.id); }]);
      const d = docsOf(readPptx(bytes))[0];
      const r = [...d.arrows.values()][0];
      const kind = what === 'table' ? 'table' : 'picture';
      expect(r.from).toBeDefined();
      expect(d.shapes.get(r.from!.shape)).toMatchObject({ kind });
      expect(d.shapes.get(r.from!.shape)!.x1).toBeCloseTo(100, 1);
      expect(d.shapes.get(r.to!.shape)!.x1).toBeCloseTo(400, 1);
      expect([r.from!.port, r.to!.port]).toEqual([1, 3]);
    });
  }

  it('lets go of an end moved away in PowerPoint, and follows a picture moved there', async () => {
    const files = unzipSync(await savedDeck([(d) => { const a = d.addShape(picture(100)), b = d.addShape(picture(400)); join2(d, a.id, b.id); }]));
    const name = 'ppt/slides/slide1.xml', xml = strFromU8(files[name]);
    const reread = (from: RegExp, dy: number) => {
      const now = xml.replace(from, (all) => all.replace(/<a:off x="(-?\d+)" y="(-?\d+)"/, (_, x: string, y: string) => `<a:off x="${x}" y="${Number(y) + dy * 12700}"`));
      expect(now).not.toBe(xml);
      return docsOf(readPptx(zipSync({ ...files, [name]: strToU8(now) })))[0];
    };
    const was = [...docsOf(readPptx(zipSync(files)))[0].arrows.values()][0];
    // the connector dragged 200 pt down: it stays there, stuck to nothing
    const r = [...reread(/<p:cxnSp>.*?<\/p:cxnSp>/, 200).arrows.values()][0];
    expect([r.tail.y, r.head.y].map((y) => Math.round(y))).toEqual([was.tail.y + 200, was.head.y + 200].map((y) => Math.round(y)));
    expect([r.from, r.to]).toEqual([undefined, undefined]);
    // the first picture dragged 50 pt down: the end stuck to it goes with it
    const p = [...reread(/<p:pic>.*?<\/p:pic>/, 50).arrows.values()][0];
    expect(p.from).toBeDefined();
    expect(p.tail.y).toBeCloseTo(was.tail.y + 50, 0);
    expect(p.head.y).toBeCloseTo(was.head.y, 0);
  });

  it('opens with an end whose saved side is missing or no side, stuck to nothing', async () => {
    const files = unzipSync(await savedDeck([(d) => { const a = d.addShape(picture(100)), b = d.addShape(picture(400)); join2(d, a.id, b.id); }]));
    // (the side is in the connector's own tag and in the slide's list of what names what)
    const tags = Object.keys(files).filter((n) => n.startsWith('ppt/tags/') && strFromU8(files[n]).includes('&quot;port&quot;:1'));
    expect(tags.length).toBeGreaterThan(1);
    for (const port of ['&quot;port&quot;:0.5', '&quot;ports&quot;:1']) {
      const bad = Object.fromEntries(tags.map((n) => [n, strToU8(strFromU8(files[n]).replaceAll('&quot;port&quot;:1', port))]));
      const got = readPptx(zipSync({ ...files, ...bad }));
      const r = [...docsOf(got)[0].arrows.values()][0];
      expect([r.from, r.to?.port]).toEqual([undefined, 3]);
      expect(Number.isFinite(r.tail.x)).toBe(true);
      expect((await resave(got)).length).toBeGreaterThan(0);
    }
  });

  it('tags only the pictures something is stuck to', async () => {
    const files = unzipSync(await savedDeck([(d) => { const a = d.addShape(picture(100)), b = d.addShape(picture(400)); d.addShape(picture(600)); join2(d, a.id, b.id); }]));
    const tags = Object.entries(files).filter(([n]) => n.startsWith('ppt/tags/')).map(([, b]) => strFromU8(b)).filter((x) => x.includes('CHEMILLUSTRATOR_THING_ID'));
    expect(tags).toHaveLength(2);
  });
});

describe('PowerPoint ▸ Number Slides From', () => {
  it('is kept, saved again and shown as the slide number', async () => {
    const got = readPptx(powerPointDeck(textBox(4, 100), { presAttrs: ' firstSlideNum="12"' }));
    expect(got.settings?.firstNumber).toBe(12);
    expect(strFromU8(unzipSync(await resave(got))['ppt/presentation.xml'])).toMatch(/<p:presentation [^>]*firstSlideNum="12"/);
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.settings = { firstNumber: 12 };
    const said: string[] = [];
    const ctx = new Proxy({}, { get: (_, k) => (k === 'fillText' ? (t: string) => said.push(t) : k === 'measureText' ? () => ({ width: 10 }) : () => undefined), set: () => true }) as unknown as CanvasRenderingContext2D;
    drawScreen(ctx, { ...deck.page(0), hf: { number: true } });
    expect(said).toContain('12');
  });

  it('goes with the deck to the audience\'s window of Presenter view', () => {
    const deck = Deck.blank(new Doc());
    deck.settings = { firstNumber: 12 };
    expect(deckFromData(JSON.parse(JSON.stringify(deckData(deck)))).settings.firstNumber).toBe(12);
  });

  it('is 1 where the file says nothing or a number PowerPoint doesn\'t take', async () => {
    for (const a of ['', ' firstSlideNum="1"', ' firstSlideNum="-3"', ' firstSlideNum="99999999999"', ' firstSlideNum="two"']) {
      const got = readPptx(powerPointDeck(textBox(4, 100), { presAttrs: a }));
      expect(got.settings?.firstNumber).toBeUndefined();
      expect(strFromU8(unzipSync(await resave(got))['ppt/presentation.xml'])).not.toContain('firstSlideNum');
    }
    expect(readPptx(powerPointDeck(textBox(4, 100), { presAttrs: ' firstSlideNum="0"' })).settings?.firstNumber).toBe(0);
  });
});
