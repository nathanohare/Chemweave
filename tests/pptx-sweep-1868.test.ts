// @vitest-environment jsdom
//
// PowerPoint reader and writer fixes from the sweep of 22 December 2026. One describe block for each
// item taken. Every file here is built in the test itself (simulated, not made by PowerPoint). The
// markup follows ECMA-376 Part 1 (DrawingML, PresentationML).

import { describe, it, expect, afterEach } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc, type Shape, type TextRun } from '../src/model';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx, type PptxRead } from '../src/io/pptx-read';
import { readDocx } from '../src/io/docx';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { Workbook } from '../src/sheet/workbook';
import { Package, NS, REL } from '../src/io/ooxml';
import { Deck } from '../src/deck/deck';
import { newDiagram, putDiagram } from '../src/design/diagrams';
import { POINTS } from '../src/editor/arrange';
import { applyColorMods, dmlDegrees } from '../src/io/dml-color';
import { pptUnderline, wordUnderline } from '../src/io/pptx-keep';
import { MAX_PART_NESTING, setPartNesting } from '../src/io/xml';
import { cellAlign } from '../src/table';
import { srcTurn, turnedSvgImage } from '../src/render/upright';
import { TURN_WITHIN } from '../src/render/image-header';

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

/** A one-slide deck as PowerPoint saves one, its slide holding `tree`, with an Office theme; `more` adds parts to it. */
function powerPointDeck(tree: string, o: { presAttrs?: string; layoutType?: string; more?: (pkg: Package) => void } = {}): Uint8Array {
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
  pkg.add(L, `${H}<p:sldLayout ${X} type="${o.layoutType ?? 'blank'}"><p:cSld name="Blank"><p:spTree>${GRP}</p:spTree></p:cSld></p:sldLayout>`, ct('presentationml.slideLayout'));
  pkg.relate(S1, REL.slideLayout, '../slideLayouts/slideLayout1.xml');
  o.more?.(pkg);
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

/** The file with the parts whose path `at` takes changed by `change` (at least one must change). */
function edited(bytes: Uint8Array, at: (path: string) => boolean, change: (x: string) => string): Uint8Array {
  const files = unzipSync(bytes);
  let n = 0;
  for (const p of Object.keys(files)) if (at(p)) { const was = strFromU8(files[p]), now = change(was); if (now !== was) { n++; files[p] = strToU8(now); } }
  expect(n).toBeGreaterThan(0);
  return zipSync(files);
}
const only = <T,>(m: Map<number, T>): T => { expect(m.size).toBe(1); return [...m.values()][0]; };
/** Every NaN, Infinity or function in a value, by where it is. */
function unsound(v: unknown, at = ''): string[] {
  if (typeof v === 'number') return Number.isFinite(v) ? [] : [at];
  if (typeof v === 'function') return [at];
  return v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => unsound(x, `${at}.${k}`)) : [];
}
/** Ethane's skeleton (no source needed: a drawing, not a chemistry answer). */
const structure = (d: Doc, x: number) => { const a = d.addAtom(x, 100), b = d.addAtom(x + 14.4, 108); d.addBond(a.id, b.id); };
const hiddenGroup = (x: string) => `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="90" name="Scheme" hidden="1"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${x}</p:grpSp>`;
/** The slide's pictures put in one hidden group. */
const grouped = (bytes: Uint8Array, deep = 1) => edited(bytes, (p) => p === S1, (x) => {
  const pics = x.match(/<p:pic>.*?<\/p:pic>/gs)!;
  let inside = pics.join('');
  for (let i = 1; i < deep; i++) inside = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${100 + i}" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${inside}</p:grpSp>`;
  return pics.slice(1).reduce((y, p) => y.replace(p, ''), x).replace(pics[0], () => hiddenGroup(inside));
});

describe('a group hidden in the Selection Pane', () => {
  const two = () => savedDeck([(d) => { structure(d, 100); structure(d, 300); }]);

  it('hides the structures in it, each by itself', async () => {
    const d = docsOf(readPptx(grouped(await two())))[0];
    expect([...d.atoms.values()].map((a) => !!a.ole?.hidden)).toEqual([true, true, true, true]);
    expect(new Set([...d.atoms.values()].map((a) => a.ole!.id)).size).toBe(2);
  });

  it('is saved with them hidden', async () => {
    const xml = slideXml(await resave(readPptx(grouped(await two()))));
    const pics = xml.match(/<p:pic>.*?<\/p:pic>/gs)!;
    expect(pics).toHaveLength(2);
    for (const p of pics) expect(p).toMatch(/<p:cNvPr [^>]*hidden="1"/);
  });

  it('hides a structure many groups down, and nothing after the group', async () => {
    const bytes = edited(grouped(await two(), 80), (p) => p === S1, (x) => x.replace('</p:spTree>', `${textBox(95, 300)}</p:spTree>`));
    const d = docsOf(readPptx(bytes))[0];
    expect([...d.atoms.values()].every((a) => a.ole?.hidden)).toBe(true);
    expect(d.captions.size).toBe(1);
    expect(only(d.captions).hidden).toBeUndefined();
  });

  it('hides its shapes, text and tables by their own Hide', () => {
    const sp = `<p:sp><p:nvSpPr><p:cNvPr id="6" name="Rectangle 5"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(20, 20, 50, 50)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></p:spPr></p:sp>`;
    const d = docsOf(readPptx(powerPointDeck(hiddenGroup(sp + textBox(7, 100) + table('<a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:t>Entry</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>', 8)))))[0];
    expect([...d.shapes.values()].map((s) => [s.kind, s.hidden])).toEqual([['rect', true], ['table', true]]);
    expect(only(d.captions).hidden).toBe(true);
  });
});

describe('a group hidden in the Selection Pane: a diagram, and shapes with no name', () => {
  it('hides a diagram\'s own frame with its shapes', async () => {
    const saved = edited(await savedDeck([(d) => { putDiagram(d, POINTS, newDiagram('process', 'A\nB\nC'), { x: 50, y: 40 }); }]), (p) => p === S1, (x) => x.replace(/(<p:grpSp><p:nvGrpSpPr><p:cNvPr )/, '$1hidden="1" '));
    const shapes = [...docsOf(readPptx(saved))[0].shapes.values()];
    expect(shapes.some((s) => s.diagram)).toBe(true);
    expect(shapes.filter((s) => !s.hidden)).toEqual([]);
  });

  it('hides a shape that has no name or id', () => {
    const bare = `<p:sp><p:nvSpPr><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(100, 100, 80, 60)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></p:spPr></p:sp>`;
    expect(only(docsOf(readPptx(powerPointDeck(hiddenGroup(bare))))[0].shapes).hidden).toBe(true);
  });
});

describe('a table line, column or empty cell of PowerPoint\'s', () => {
  const cell = (words: string, more = '') => `<a:tc><a:txBody><a:bodyPr/><a:p>${words}</a:p></a:txBody><a:tcPr>${more}</a:tcPr></a:tc>`;
  const line = (side: string) => `<a:${side}><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:${side}>`;

  it('is drawn where the line gives no width', () => {
    const got = only(docsOf(readPptx(powerPointDeck(table(cell('<a:r><a:t>Entry</a:t></a:r>', ['lnL', 'lnR', 'lnT', 'lnB'].map(line).join(''))))))[0].shapes);
    expect(got.table!.lines).not.toBe('none');
  });

  it('has no width below none', () => {
    const got = only(docsOf(readPptx(powerPointDeck(table(cell('<a:r><a:t>Entry</a:t></a:r>')).replace(/gridCol w="\d+"/, 'gridCol w="-2540000"'))))[0].shapes);
    expect(got.table!.cols).toEqual([200]);
  });

  it('keeps the alignment of a cell with no words', () => {
    const file = powerPointDeck(table(cell('<a:pPr algn="r"/>')));
    const t = only(docsOf(readPptx(file))[0].shapes).table!;
    expect(cellAlign(t, 0, 0)).toBe('right');
  });
});

describe('a table saved here, its columns aligned in PowerPoint', () => {
  const cell = (text: string): { runs: TextRun[] } => ({ runs: text ? [{ text }] : [] });
  const file = (align?: ('left' | 'center' | 'right')[]) => savedDeck([(d) => {
    d.addShape({ kind: 'table', x1: 100, y1: 100, x2: 400, y2: 160, table: { cols: [100, 100, 100], rows: [[cell('Entry'), cell('Yield'), cell('')], [cell('1'), cell('85'), cell('')]], head: 1, lines: 'acs', ...(align ? { align } : {}) } });
  }]);
  /** The alignment every cell shows, after `algn` is given to the cells of column `col` (all of them without). */
  const shown = (bytes: Uint8Array) => { const t = [...docsOf(readPptx(bytes))[0].shapes.values()].find((s) => s.kind === 'table')!.table!; return t.rows.map((r, i) => r.map((_, c) => cellAlign(t, i, c))); };
  const aligned = (bytes: Uint8Array, col: number, algn: string) => edited(bytes, (p) => p === S1, (x) => {
    let c = 0;
    return x.replace(/<a:tc>.*?<\/a:tc>/gs, (tc) => (c++ % 3 === col ? tc.replace(/algn="\w+"/, `algn="${algn}"`) : tc));
  });

  it('keeps the alignment PowerPoint gave them', async () => {
    expect(shown(aligned(await file(), 1, 'r'))).toEqual([['left', 'right', 'center'], ['left', 'right', 'center']]);
    expect(shown(aligned(await file(['right', 'right', 'right']), 1, 'l'))).toEqual([['right', 'left', 'right'], ['right', 'left', 'right']]);
  });

  it('back to the usual ones too, an empty column staying as it was', async () => {
    const back = aligned(aligned(await file(['right', 'right', 'right']), 0, 'l'), 1, 'ctr');
    expect(shown(back)).toEqual([['left', 'center', 'right'], ['left', 'center', 'right']]);
  });

  it('and keeps it through another save', async () => {
    expect(shown(await resave(readPptx(aligned(await file(), 1, 'r'))))).toEqual([['left', 'right', 'center'], ['left', 'right', 'center']]);
  });
});

const pic = (blip: string, geom = '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>', more = '') => `<p:pic><p:nvPicPr><p:cNvPr id="4" name="Picture 3"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rIdImg">${blip}</a:blip><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xf(100, 100, 80, 60)}${geom}${more}</p:spPr></p:pic>`;
const withPicture = (tree: string) => powerPointDeck(tree, { more: (pkg) => { pkg.add('ppt/media/image1.png', PNG); pkg.relate(S1, REL.image, '../media/image1.png', false, 'rIdImg'); } });

describe('a picture recolored with a theme color', () => {
  // (Color ▸ Recolor ▸ Blue, Accent color 1 Dark, as the standard's duotone holds it: 20.1.8.23)
  const recolored = withPicture(pic('<a:duotone><a:prstClr val="black"/><a:schemeClr val="accent1"><a:tint val="45000"/><a:satMod val="400000"/></a:schemeClr></a:duotone>'));

  it('keeps its recolor, in the theme\'s color', () => {
    const got = readPptx(recolored), fx = only(docsOf(got)[0].shapes).fx;
    // (accent1 is 4472C4 in the theme built above)
    const light = applyColorMods('4472C4', [['tint', '45000'], ['satMod', '400000']].map(([localName, v]) => ({ localName, getAttribute: () => v })));
    expect(fx?.recolor).toEqual({ kind: 'tint', dark: '#000000', light });
    expect(got.warnings.join(' ')).not.toContain('picture effects');
  });

  it('and saves it', async () => {
    expect(slideXml(await resave(readPptx(recolored)))).toContain('<a:duotone>');
  });
});

describe('a picture recolored with a theme color in Word', () => {
  it('keeps its recolor too', async () => {
    const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main', D = 'word/document.xml';
    const pkg = new Package();
    pkg.defaultType('png', 'image/png');
    pkg.relate('', REL.officeDocument, D);
    pkg.add('word/media/image1.png', PNG);
    pkg.relate(D, REL.image, 'media/image1.png', false, 'rIdImg');
    pkg.relate(D, REL.theme, 'theme/theme1.xml');
    // (an accent of its own, not one of Office's)
    pkg.add('word/theme/theme1.xml', `${H}<a:theme xmlns:a="${NS.a}" name="Own"><a:themeElements><a:clrScheme name="Own"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:accent1><a:srgbClr val="AA3311"/></a:accent1></a:clrScheme></a:themeElements></a:theme>`, ct('theme'));
    const blip = '<a:blip r:embed="rIdImg"><a:duotone><a:prstClr val="black"/><a:schemeClr val="accent1"/></a:duotone></a:blip>';
    const PIC = 'http://schemas.openxmlformats.org/drawingml/2006/picture';
    pkg.add(D, `${H}<w:document xmlns:w="${W}" xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:pic="${PIC}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body><w:p><w:r><w:drawing><wp:inline><wp:extent cx="${80 * E}" cy="${60 * E}"/><wp:docPr id="1" name="Picture 1"/><a:graphic><a:graphicData uri="${PIC}"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name=""/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill>${blip}<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr>${xf(0, 0, 80, 60)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p><w:sectPr/></w:body></w:document>`, ct('wordprocessingml.document.main'));
    const o = Object.values((await readDocx(pkg.build())).doc.objects);
    expect(o).toHaveLength(1);
    expect(o[0]).toMatchObject({ kind: 'picture', fx: { recolor: { kind: 'tint', dark: '#000000', light: '#aa3311' } } });
  });
});

describe('a master tag changed by hand', () => {
  const LST = '<a:lvl1pPr algn="r"><a:defRPr sz="2400"/></a:lvl1pPr>';
  /** A deck saved here whose tag gives a layout's box the text styles `lst`, opened and saved again: its master and layouts. */
  const through = async (lst: unknown, more: object = {}, art: object | null = null) => {
    const bytes = edited(await savedDeck([() => undefined]), (p) => p.startsWith('ppt/tags/'), (x) => x.replace(/(name="CHEMILLUSTRATOR_MASTER" val=")([^"]*)"/, (_, head: string, v: string) => {
      const un = v.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
      const m = JSON.parse(un) as Record<string, unknown>;
      const b = { x: 0.1, y: 0.1, w: 0.5, h: 0.2, justify: 'left', lst, ...more };
      if (art) m.art = { size: { w: 960, h: 540 }, ...art };
      m.phBoxes = [{ ph: 'title', ...b }, { ph: 'body', ...b }];
      m.layouts = [{ id: 'own-1', name: 'Mine', boxes: [{ ph: 'title', ...b }], pics: [{ x: 0.1, y: 0.5, w: 0.2, h: 0.2, lst }] }];
      return `${head}${JSON.stringify(m).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}"`;
    }));
    const got = readPptx(bytes), files = unzipSync(await resave(got));
    return { got, xml: Object.keys(files).filter((p) => /slide(Master|Layout)s\/[^/]*\.xml$/.test(p)).map((p) => strFromU8(files[p])) };
  };

  it('can\'t put anything but text styles into the slide master', async () => {
    for (const bad of ['<a:lvl1pPr>', '</a:lstStyle><p:bad/>', '<a:blip r:embed="rId9"/>', '<a:lvl1pPr><a:buBlip><a:blip r:embed="rId9"/></a:buBlip></a:lvl1pPr>', 'text', 7]) {
      const { got, xml } = await through(bad);
      expect(got.master.layouts?.map((l) => l.name), String(bad)).toContain('Mine');
      for (const x of xml) {
        expect(new DOMParser().parseFromString(x, 'application/xml').getElementsByTagName('parsererror'), String(bad)).toHaveLength(0);
        expect(x).not.toContain('p:bad');
        expect(x).not.toContain('rId9');
        expect(x).not.toContain('<a:lstStyle>text');
      }
    }
  });

  it('nor styles that hold what PowerPoint calls damaged', async () => {
    for (const bad of ['<a:lvl1pPr marL="wide"/>', '<a:lvl1pPr algn="bogus"/>', '<a:lvl1pPr><a:bogus/></a:lvl1pPr>', '<a:lvl2pPr/><a:lvl1pPr/>', '<a:lvl1pPr/><a:lvl1pPr/>', '<a:lvl1pPr><a:defRPr sz="wide"/></a:lvl1pPr>', '<a:lvl1pPr><a:defRPr/><a:lnSpc><a:spcPct val="100000"/></a:lnSpc></a:lvl1pPr>', '<a:lvl1pPr><a:defRPr><a:solidFill><a:srgbClr val="red"/></a:solidFill></a:defRPr></a:lvl1pPr>'])
      expect((await through(bad)).xml.join(''), bad).not.toContain(bad);
  });

  it('nor margins, anchors or color maps of its own', async () => {
    const { xml } = await through(LST, { text: { l: 'x', t: 0, r: 0, b: 0 } }, { clrMap: { bg1: 'dk1', tx1: 'bogus', 'q="1" bad': 'lt1' } });
    const more = await through(LST, { text: { l: 0, t: 0, r: 0, b: 0, anchor: 't"/><p:bad/>' } });
    for (const x of [...xml, ...more.xml]) expect(x).not.toMatch(/NaN|bogus|bad/);
  });

  it('keeps sound ones', async () => {
    expect((await through(LST)).xml.join('')).toContain(LST);
  });
});

describe('a part beside the slides nested too deep', () => {
  afterEach(() => setPartNesting(MAX_PART_NESTING));
  const deep = `<a xmlns="urn:x">${'<a>'.repeat(60)}${'</a>'.repeat(60)}</a>`;
  const smart = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Diagram 3"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${xf(50, 50, 200, 100, 'p:xfrm')}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/diagram"><dgm:relIds xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" r:dm="rIdDm"/></a:graphicData></a:graphic></p:graphicFrame>`;
  const parts: Record<string, (xml: string) => Uint8Array> = {
    comments: (xml) => powerPointDeck('', { more: (pkg) => { pkg.add('ppt/comments/comment1.xml', xml, 'application/xml'); pkg.relate(S1, 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments', '../comments/comment1.xml'); } }),
    'comment authors': (xml) => powerPointDeck('', { more: (pkg) => { pkg.add('ppt/commentAuthors.xml', xml, 'application/xml'); pkg.relate('ppt/presentation.xml', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/commentAuthors', 'commentAuthors.xml'); } }),
    'a handout master': (xml) => powerPointDeck('', { more: (pkg) => { pkg.add('ppt/handoutMasters/handoutMaster1.xml', xml, 'application/xml'); pkg.relate('ppt/presentation.xml', REL.handoutMaster, 'handoutMasters/handoutMaster1.xml'); } }),
    'SmartArt data': (xml) => powerPointDeck(smart, { more: (pkg) => { pkg.add('ppt/diagrams/data1.xml', xml, 'application/xml'); pkg.relate(S1, 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/diagramData', '../diagrams/data1.xml', false, 'rIdDm'); } }),
    'a SmartArt drawing': (xml) => powerPointDeck(smart, { more: (pkg) => { pkg.add('ppt/diagrams/drawing1.xml', xml, 'application/xml'); pkg.relate(S1, 'http://schemas.microsoft.com/office/2007/relationships/diagramDrawing', '../diagrams/drawing1.xml'); } }),
  };

  it('refuses the file, whichever part it is', () => {
    setPartNesting(40);
    for (const [what, file] of Object.entries(parts)) expect(() => readPptx(file(deep)), what).toThrow('nested more than');
  });

  it('while one that is only damaged leaves the slides readable', () => {
    for (const [what, file] of Object.entries(parts)) expect(readPptx(file('<broken')).slides, what).toHaveLength(1);
  });
});

describe('names in a file that are also JavaScript\'s own', () => {
  const NAMES = ['toString', 'constructor', 'valueOf', 'hasOwnProperty'];
  const text = (n: string, font: string) => textBox(4, 100).replace(/<a:p>.*<\/a:p>/s, () => `<a:p><a:pPr marL="342900" indent="-342900"><a:buFont typeface="${font}"/><a:buChar char="${n}"/></a:pPr><a:r><a:rPr lang="en-US" u="${n}"/><a:t>Text</a:t></a:r></a:p>`);

  it('are no bullet, underline or kind of layout', () => {
    for (const n of NAMES) for (const font of ['Wingdings', 'Symbol']) {
      const got = readPptx(powerPointDeck(text(n, font), { layoutType: n }));
      expect(unsound({ slides: got.slides.map((s) => ({ ...s, contents: s.contents })), master: got.master }), n).toEqual([]);
      expect(typeof got.slides[0].layout).toBe('string');
      expect(only(docsOf(got)[0].captions).runs[0].ukind, n).toBeUndefined();
    }
  });

  it('are no highlight in Word', async () => {
    const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main', D = 'word/document.xml';
    for (const n of NAMES) {
      const pkg = new Package();
      pkg.relate('', REL.officeDocument, D);
      pkg.add(D, `${H}<w:document xmlns:w="${W}"><w:body><w:p><w:r><w:rPr><w:highlight w:val="${n}"/></w:rPr><w:t>Text</w:t></w:r></w:p><w:sectPr/></w:body></w:document>`, ct('wordprocessingml.document.main'));
      expect(unsound((await readDocx(pkg.build())).doc.runs), n).toEqual([]);
    }
  });

  it('are no underline kind or show jump when saving', async () => {
    for (const n of NAMES) { expect(pptUnderline(n)).toBe('sng'); expect(wordUnderline(n)).toBeUndefined(); }
    const xml = slideXml(await savedDeck([(d) => { d.addCaption({ x: 100, y: 100, runs: [{ text: 'Link', link: 'toString', underline: true, ukind: 'constructor' }], justify: 'left' }); }]));
    expect(xml).not.toContain('native code');
    expect(xml).not.toContain('hlinkshowjump');
  });
});

describe('lengths with a unit, and damaged ones', () => {
  // (ST_Coordinate and ST_PositiveCoordinate take a universal measure, "2pt": 20.1.10.16, 22.9.2.15)
  const shape = (v: (dflt: string) => string, a: string) => `<p:sp><p:nvSpPr><p:cNvPr id="4" name="Rectangle 3"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm rot="${a}"><a:off x="${100 * E}" y="${100 * E}"/><a:ext cx="${80 * E}" cy="${60 * E}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
    `<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="FF0000"/></a:gs><a:gs pos="100000"><a:srgbClr val="0000FF"/></a:gs></a:gsLst><a:lin ang="${a}"/></a:gradFill><a:ln w="${v('2pt')}"><a:solidFill><a:srgbClr val="00AA00"/></a:solidFill></a:ln>` +
    `<a:effectLst><a:glow rad="${v('4pt')}"><a:srgbClr val="FFC000"/></a:glow><a:outerShdw blurRad="${v('5pt')}" dist="${v('3pt')}" dir="${a}"><a:srgbClr val="000000"/></a:outerShdw><a:reflection blurRad="${v('1pt')}" stA="50000" endPos="40000" dist="${v('6pt')}"/><a:softEdge rad="${v('7pt')}"/></a:effectLst>` +
    `<a:sp3d><a:bevelT w="${v('8pt')}" h="${v('9pt')}"/></a:sp3d></p:spPr></p:sp>`;
  const box = (v: (dflt: string) => string) => textBox(5, 200, `<a:bodyPr wrap="square" lIns="${v('10pt')}" tIns="${v('10pt')}" rIns="${v('10pt')}" bIns="${v('10pt')}" numCol="2" spcCol="${v('11pt')}"/>`)
    .replace(/<a:p>.*<\/a:p>/s, () => `<a:p><a:pPr lvl="${v('1')}" marL="${v('12pt')}" indent="${v('13pt')}"><a:tabLst><a:tab pos="${v('72pt')}" algn="l"/></a:tabLst></a:pPr><a:r><a:rPr lang="en-US" spc="${v('2pt')}"><a:ln w="${v('2pt')}"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:ln></a:rPr><a:t>Text</a:t></a:r></a:p>`);
  const grid = (v: (dflt: string) => string) => table(`<a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:t>Entry</a:t></a:r></a:p></a:txBody><a:tcPr><a:lnB w="${v('2pt')}"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:lnB></a:tcPr></a:tc>`, 6).replace(/gridCol w="\d+"/, `gridCol w="${v('150pt')}"`);
  const look = (v: (dflt: string) => string) => withPicture(pic('', undefined, `<a:ln w="${v('2pt')}"><a:solidFill><a:srgbClr val="00AA00"/></a:solidFill></a:ln><a:effectLst><a:outerShdw blurRad="${v('5pt')}"><a:srgbClr val="000000"/></a:outerShdw></a:effectLst>`));
  const same = (d: string) => d;

  it('are read as they are written', () => {
    const d = docsOf(readPptx(powerPointDeck(shape(same, '5400000') + box(same) + grid(same))))[0];
    const [s, t] = [...d.shapes.values()], c = only(d.captions);
    expect(s).toMatchObject({ lineWidth: 2, shadowBlur: 5, shadowSize: 3, shadowAngle: 90, gradAngle: 90, rot: 90, glow: { size: 4 }, softEdge: 7, reflection: { blur: 1, dist: 6 }, bevel: { w: 8, h: 9 } });
    expect(c).toMatchObject({ x: 110, colGap: 11 });
    expect(c.runs[0]).toMatchObject({ spacing: 2, outlineW: 2 });
    expect(c.paras?.[0].tabs?.[0].pos).toBe(72);
    expect(t.table!.cols).toEqual([150]);
    expect(only(docsOf(readPptx(look(same)))[0].shapes).look).toMatchObject({ line: 2, shadow: 'soft' });
  });

  it('put no NaN in the drawing or the saved file when they are damaged', async () => {
    for (const bad of ['wide', '2 furlongs', 'NaN', '1e999']) {
      const v = () => bad;
      for (const bytes of [powerPointDeck(shape(v, bad) + box(v) + grid(v)), look(v)]) {
        const got = readPptx(bytes);
        expect(unsound(got.slides), bad).toEqual([]);
        expect(slideXml(await resave(got)), bad).not.toMatch(/NaN|Infinity|undefined/);
      }
    }
  });

  it('nor write back other settings a text box or its text can\'t have', async () => {
    const body = '<a:bodyPr wrap="square" rot="abc" numCol="99" spcCol="-5" anchor="bogus" lIns="12700.5" tIns="1in"/>';
    const words = '<a:p><a:pPr defTabSz="wide"><a:buSzPts val="wide"/></a:pPr><a:r><a:rPr lang="en-US" sz="1800"><a:effectLst><a:outerShdw blurRad="wide" dist="1"><a:srgbClr val="000000"/></a:outerShdw></a:effectLst></a:rPr><a:t>Text</a:t></a:r></a:p>';
    const xml = slideXml(await resave(readPptx(powerPointDeck(textBox(5, 200, body).replace(/<a:p>.*<\/a:p>/s, () => words)))));
    expect(xml).toContain('Text');
    expect(xml).not.toMatch(/"(abc|99|-5|bogus|12700\.5|1in|wide)"/);
    expect(xml).toContain('tIns="914400"');
  });

  it('nor take a letter spacing past what one can be', () => {
    for (const spc of ['0x10', '1e2', '99999999']) expect(only(docsOf(readPptx(powerPointDeck(textBox(5, 200).replace('sz="1800"', `sz="1800" spc="${spc}"`))))[0].captions).runs[0].spacing, spc).toBeUndefined();
  });
});

describe('a master color map with another program\'s attribute', () => {
  const M = 'ppt/slideMasters/slideMaster1.xml';
  const file = () => edited(powerPointDeck(''), (p) => p === M, (x) => x.replace('<p:clrMap bg1="lt1" tx1="dk1"', '<p:clrMap xmlns:q="urn:q" q:extra="1" other="x" bg1="dk1" tx1="lt1"'));

  it('is saved with the twelve names only', async () => {
    const xml = strFromU8(unzipSync(await resave(readPptx(file())))[M]), map = /<p:clrMap [^>]*>/.exec(xml)![0];
    expect(map).toContain('bg1="dk1"');
    expect(map).not.toMatch(/q:extra|other=/);
    expect(map.match(/\w+="/g)).toHaveLength(12);
    expect(new DOMParser().parseFromString(xml, 'application/xml').getElementsByTagName('parsererror')).toHaveLength(0);
  });

  it('and each with one of the theme\'s colors', async () => {
    const bytes = edited(file(), (p) => p === M, (x) => x.replace('tx1="lt1"', 'tx1="constructor"'));
    expect(/<p:clrMap [^>]*>/.exec(strFromU8(unzipSync(await resave(readPptx(bytes)))[M]))![0]).toContain('tx1="dk1"');
  });
});

describe('a shape filled with a picture that can\'t be read', () => {
  // (a JPEG's start with an Exif orientation of 6, turned a quarter: Exif 2.32, 4.6.4, tag 0x0112; then, past what that is read from, text that is no base64)
  const exif = [0xff, 0xd8, 0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0, 0xff, 0xd9, 0, 0];
  const src = `data:image/jpeg;base64,${btoa(String.fromCharCode(...exif))}${'AAAA'.repeat(TURN_WITHIN / 3)}`;

  it('is one that is turned by its Exif orientation', () => {
    expect(srcTurn(`${src}*`)).toBe(6);
  });

  it('saves the presentation, the shape with its plain fill', async () => {
    const bytes = await savedDeck([(d) => { d.addShape(square(100, { filled: true, fillColor: '#ff0000', picFill: { src: `${src}*` } } as Partial<Shape>)); d.addShape(square(300)); }]), xml = slideXml(bytes);
    expect(docsOf(readPptx(bytes))[0].shapes.size).toBe(2);
    expect(xml).toContain('FF0000');
    expect(xml).not.toContain('<a:blipFill');
  });

  it('doesn\'t stop a picture like it from being drawn', () => {
    expect(turnedSvgImage(`${src}*`, 0, 0, 10, 10)).toBeNull();
    expect(turnedSvgImage(src, 0, 0, 10, 10)).toContain('<image');
  });

  it('nor a workbook that holds one from being saved', async () => {
    const book = new Workbook();
    book.build(() => {
      book.sheet.setInput(0, 0, 'kept');
      book.sheet.setObjects([{ id: 1, kind: 'picture', at: { row: 4, col: 4, dx: 0, dy: 0 }, w: 10, h: 10, src: `${src}*` }]);
    });
    const notes: string[] = [];
    const saved = await writeXlsx(book, { box: () => ({ w: 60, h: 40 }), picture: async () => null }, { notes });
    // (the picture left out is said)
    expect(notes).toEqual(['A picture that could not be drawn was left out.']);
    expect((await readXlsx(saved)).book.sheet.cell(0, 0)?.input).toBe('kept');
  });
});

describe('a picture cropped to a shape not drawn here', () => {
  it('is said once', () => {
    const got = readPptx(withPicture(pic('', '<a:prstGeom prst="gear6"><a:avLst/></a:prstGeom>')));
    expect(got.warnings.filter((w) => /rectangles/.test(w))).toHaveLength(1);
  });
});

describe('a hue that is no number', () => {
  const mod = (localName: string, v: string) => [{ localName, getAttribute: () => v }];

  it('leaves the color as it is', () => {
    for (const name of ['hue', 'hueOff']) for (const bad of ['blue', '', 'NaN']) expect(applyColorMods('4472C4', mod(name, bad)), `${name} ${bad}`).toBe('#4472c4');
    expect(dmlDegrees('blue', 90)).toBe(90);
  });

  it('nor is a red, green or blue that is no number', () => {
    for (const name of ['red', 'green', 'blue']) expect(applyColorMods('3366CC', mod(name, 'abc')), name).toBe('#3366cc');
  });

  it('and one that is a number still turns it', () => {
    // (120 degrees is green, ECMA-376 Part 1, 20.1.2.3.14 hue)
    expect(applyColorMods('FF0000', mod('hue', '7200000'))).toBe('#00ff00');
    expect(applyColorMods('FF0000', mod('hueOff', '7200000'))).toBe('#00ff00');
  });

  it('nor is it one in an HSL color of a shape', () => {
    const sp = `<p:sp><p:nvSpPr><p:cNvPr id="4" name="Rectangle 3"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(100, 100, 80, 60)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:hslClr hue="x" sat="100000" lum="50000"/></a:solidFill></p:spPr></p:sp>`;
    expect(only(docsOf(readPptx(powerPointDeck(sp)))[0].shapes).color).toBe('#ff0000');
  });
});
