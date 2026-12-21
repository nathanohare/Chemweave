// @vitest-environment jsdom
//
// PowerPoint files, low-severity fixes (batch 832): what PowerPoint changes on things saved here
// (a bold connector's width, Hide and names), colors PowerPoint names (presets, the window's
// system color, see-through theme fill styles), what a damaged or made-up file may hold (names
// from the file, sizes, attributes in other namespaces, embedded files' names), numbered lists,
// comments' line breaks, layout artwork and pictures. Every file here is
// built in the test (simulated, not made by PowerPoint); the markup follows ECMA-376 Part 1
// (DrawingML, PresentationML), with the sections named at each test.

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc, type Arrow, type Caption, type Shape, type PictureFx } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx, type PptxRead } from '../src/io/pptx-read';
import { Package, PackageReader, NS, REL, bytesHash, hex6 } from '../src/io/ooxml';
import { effectsXml } from '../src/io/pptx-effects';
import { readOneFill } from '../src/io/pptx-background';
import { themeColorsOf } from '../src/io/office-chart';
import { readTheme } from '../src/io/xlsx';
import { readWorkbookTheme } from '../src/io/xlsx-view';
import { readDocx, type DocxDeps } from '../src/io/docx';
import type { DocText, DocObject } from '../src/document/document';
import { objectFile, SAFE_OBJECT_FILE } from '../src/ui/watch-object-file';
import { keptFrame } from '../src/io/pptx-keep';
import { readModernComments } from '../src/io/pptx-comments';
import { readPictureFx } from '../src/io/picture-xml';
import { embedFile, fileInside, objectKind, packageObject, OLE_REL } from '../src/io/ole-object';
import { writeCfb } from '../src/io/cfb';
import { cdxmlToCdx } from '../src/io/cdx';
import { dataUrl } from '../src/render/images';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
const E = 12700;
const X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;
const S = 'ppt/slides/slide1.xml';
const ELBOW: Omit<Arrow, 'id'> = { tail: { x: 50, y: 300 }, head: { x: 200, y: 360 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5, elbow: true };
const xf = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x * E}" y="${y * E}"/><a:ext cx="${w * E}" cy="${h * E}"/></a:xfrm>`;

/** A one-slide deck saved here, the slide holding `doc`. */
async function save(doc: Doc, more: Partial<PptxOptions> = {}): Promise<Uint8Array> {
  const deck = Deck.design(new Doc(), { w: 720, h: 405 });
  return writePptx({ size: deck.size, master: deck.master, slides: [{ layout: 'blank', doc, notes: '' }] }, { ...opts, ...more });
}

/** The deck with its XML parts changed by `edit`. */
function edited(bytes: Uint8Array, edit: (parts: Record<string, string>) => void): Uint8Array {
  const files = unzipSync(bytes);
  const text: Record<string, string> = {};
  for (const [n, b] of Object.entries(files)) if (/\.(xml|rels)$/.test(n)) text[n] = strFromU8(b);
  edit(text);
  for (const [n, t] of Object.entries(text)) files[n] = strToU8(t);
  return zipSync(files);
}

/** The slide's first element (p:sp, p:cxnSp, p:graphicFrame) whose name starts with `name`, changed by `fix`. */
function onElement(parts: Record<string, string>, name: string, fix: (el: string) => string): void {
  const xml = parts[S];
  const at = xml.indexOf(` name="${name}`);
  expect(at, name).toBeGreaterThan(-1);
  const start = Math.max(...['<p:sp>', '<p:cxnSp>', '<p:graphicFrame>'].map((t) => xml.lastIndexOf(t, at)));
  const tag = /^<p:(\w+)>/.exec(xml.slice(start))![1];
  const close = `</p:${tag}>`;
  const end = xml.indexOf(close, at) + close.length;
  parts[S] = xml.slice(0, start) + fix(xml.slice(start, end)) + xml.slice(end);
}

const docOf = (got: PptxRead, k = 0): Doc => {
  const d = new Doc();
  d.style = { ...got.master.drawing };
  d.restoreContents(got.slides[k].contents);
  return d;
};

const THEME_COLORS = '<a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1>';

/**
 * A one-slide deck as PowerPoint saves one: `body` in the slide's shape tree (given the ids of
 * the slide's relationships to `parts`), with the theme's colors and fill styles, the slide's and
 * layout's own markup after their shape trees, and the layout's shapes as given.
 */
function deck(body: (rids: string[]) => string, o: {
  parts?: { path: string; rel: string; bytes: Uint8Array; type?: string }[];
  colors?: string; fmt?: string; slideAfter?: string; layoutTree?: string; layoutParts?: { path: string; rel: string; bytes: Uint8Array; type?: string }[];
  more?: (pkg: Package) => void;
} = {}): Uint8Array {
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
  pkg.add('ppt/theme/theme1.xml', `${H}<a:theme xmlns:a="${NS.a}" name="Office Theme"><a:themeElements><a:clrScheme name="Office">${o.colors ?? THEME_COLORS}</a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri Light"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme><a:fmtScheme name="Office">${o.fmt ?? ''}</a:fmtScheme></a:themeElements></a:theme>`, ct('theme'));
  const lRel = pkg.relate(M, REL.slideLayout, '../slideLayouts/slideLayout1.xml');
  pkg.add(M, `${H}<p:sldMaster ${X}><p:cSld><p:spTree>${GRP}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>` +
    `<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="${lRel}"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`, ct('presentationml.slideMaster'));
  const L = 'ppt/slideLayouts/slideLayout1.xml';
  pkg.relate(L, REL.slideMaster, '../slideMasters/slideMaster1.xml');
  const lrids = (o.layoutParts ?? []).map((p) => { pkg.add(p.path, p.bytes, p.type); return pkg.relate(L, p.rel, '../' + p.path.slice('ppt/'.length)); });
  pkg.add(L, `${H}<p:sldLayout ${X} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>${GRP}${(o.layoutTree ?? '').replace(/__L(\d)__/g, (_, k: string) => lrids[Number(k)])}</p:spTree></p:cSld></p:sldLayout>`, ct('presentationml.slideLayout'));
  pkg.relate(S, REL.slideLayout, '../slideLayouts/slideLayout1.xml');
  const rids = (o.parts ?? []).map((p) => { pkg.add(p.path, p.bytes, p.type); return pkg.relate(S, p.rel, '../' + p.path.slice('ppt/'.length)); });
  pkg.add(S, `${H}<p:sld ${X}><p:cSld><p:spTree>${GRP}${body(rids)}</p:spTree></p:cSld>${o.slideAfter ?? ''}</p:sld>`, ct('presentationml.slide'));
  o.more?.(pkg);
  return pkg.build();
}

/** A rectangle PowerPoint made, filled with the color element `fill` and with no outline. */
const filledRect = (id: number, fill: string) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Rectangle ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(100, 100, 80, 50)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill>${fill}</a:solidFill><a:ln><a:noFill/></a:ln></p:spPr></p:sp>`;

/** A ChemDraw object's frame as PowerPoint writes one (ECMA-376 Part 1, 19.3.2.4 oleObj). */
const oleFrame = (ole: string, pic: string, prog = 'ChemDraw.Document.6.0') =>
  `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Object 3"/><p:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>` +
  `<p:xfrm><a:off x="${300 * E}" y="${200 * E}"/><a:ext cx="${120 * E}" cy="${60 * E}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole">` +
  `<p:oleObj name="Object" r:id="${ole}" imgW="${120 * E}" imgH="${60 * E}" progId="${prog}"><p:embed/>` +
  `<p:pic><p:nvPicPr><p:cNvPr id="0" name=""/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${pic}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
  `<p:spPr>${xf(300, 200, 120, 60)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:oleObj></a:graphicData></a:graphic></p:graphicFrame>`;
/** Ethane as a ChemDraw drawing: two carbons and a bond (CDXML, as ChemDraw's format documents it). */
const ETHANE = '<?xml version="1.0"?><CDXML><page><fragment><n id="1" p="100 100"/><n id="2" p="114 100"/><b id="3" B="1" E="2"/></fragment></page></CDXML>';

/** Every tag value in the saved deck called `name`. */
function tagValues(files: Record<string, Uint8Array>, name: string): string[] {
  const out: string[] = [];
  for (const [path, b] of Object.entries(files)) {
    if (!/^ppt\/tags\/tag\d+\.xml$/.test(path)) continue;
    for (const m of strFromU8(b).matchAll(/<p:tag name="([^"]*)" val="([^"]*)"\/>/g)) if (m[1] === name) out.push(m[2].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));
  }
  return out;
}

const wellFormed = (xml: string) => !new DOMParser().parseFromString(xml, 'application/xml').getElementsByTagName('parsererror').length;

describe('a bold connector recolored in PowerPoint', () => {
  it('keeps its width: read back as the width that writes it, not 2.5 times wider each save', async () => {
    const d = new Doc();
    d.bulk(() => { d.addArrow({ ...ELBOW, line: 'bold' }); });
    const first = await save(d);
    const w0 = /<p:cxnSp>[\s\S]*?<a:ln w="(\d+)"/.exec(strFromU8(unzipSync(first)[S]))![1];
    // its line recolored there (ECMA-376 Part 1, 20.1.2.2.24 ln), the width as written
    const file = edited(first, (parts) => onElement(parts, 'Elbow Connector', (el) => el.replace(/(<a:ln w="\d+"><a:solidFill>)<a:srgbClr val="000000"\/>/, '$1<a:srgbClr val="C00000"/>')));
    const got = readPptx(file);
    const r = got.slides[0].contents.arrows[0];
    expect(r.color?.toLowerCase()).toBe('#c00000');
    expect(r.line).toBe('bold');
    expect(r.lineWidth).toBeUndefined();
    // (saved again: the same width as first written)
    const again = strFromU8(unzipSync(await save(docOf(got)))[S]);
    expect(/<p:cxnSp>[\s\S]*?<a:ln w="(\d+)"/.exec(again)![1]).toBe(w0);
  });
});

describe('Hide and a name changed in PowerPoint\'s Selection Pane on things saved here', () => {
  it('a design shape shown or renamed there stays so', async () => {
    const d = new Doc();
    d.bulk(() => { d.addShape({ kind: 'geo', geo: 'rect', x1: 100, y1: 100, x2: 200, y2: 160, color: '#000000', hidden: true, name: 'Mine' } as Omit<Shape, 'id'>); });
    const file = edited(await save(d), (parts) => onElement(parts, 'Mine', (el) => el.replace(' name="Mine" hidden="1"', ' name="Theirs"')));
    const s = readPptx(file).slides[0].contents.shapes.find((x) => x.kind === 'geo')!;
    expect(s.hidden).toBeFalsy();
    expect(s.name).toBe('Theirs');
  });

  it('a text box shown or renamed there stays so', async () => {
    const d = new Doc();
    d.bulk(() => { d.addCaption({ x: 100, y: 100, runs: [{ text: 'Note' }], justify: 'left', hidden: true, name: 'Mine' } as Omit<Caption, 'id'>); });
    const file = edited(await save(d), (parts) => onElement(parts, 'Mine', (el) => el.replace(' name="Mine" hidden="1"', ' name="Theirs"')));
    const c = readPptx(file).slides[0].contents.captions.find((x) => x.runs.some((r) => r.text === 'Note'))!;
    expect(c.hidden).toBeFalsy();
    expect(c.name).toBe('Theirs');
  });

  it('still hidden and named as saved while PowerPoint left them so', async () => {
    const d = new Doc();
    d.bulk(() => { d.addShape({ kind: 'geo', geo: 'rect', x1: 100, y1: 100, x2: 200, y2: 160, color: '#000000', hidden: true, name: 'Mine' } as Omit<Shape, 'id'>); });
    const s = readPptx(await save(d)).slides[0].contents.shapes.find((x) => x.kind === 'geo')!;
    expect(s.hidden).toBe(true);
    expect(s.name).toBe('Mine');
  });
});

describe('an embedded file named like one of JavaScript\'s own names', () => {
  it('is a file in a package, not an Office file: "constructor" names no Office kind', () => {
    const e = embedFile('notes.constructor', strToU8('hello'));
    expect(e.prog).toBe('Package');
    expect(e.part).toBe('ole');
    expect(objectKind({ ...e, part: 'package', ext: 'toString' })).toBe('Office file');
  });
});

describe('a shape\'s effects and a run\'s kern size as written', () => {
  it('writes a short color (#abc) in full, and only a bevel kind PowerPoint has', () => {
    // ECMA-376 Part 1, 20.1.2.3.32 srgbClr: six hex digits (ST_HexColorRGB); 20.1.5.1 bevelT prst (ST_BevelPresetType)
    const xml = effectsXml({ glow: { color: '#abc', size: 5, transparency: 0 }, bevel: { kind: 'circle"/><a:x y="' as never, w: 4, h: 4 } } as Shape, '');
    expect(xml).toContain('<a:srgbClr val="AABBCC">');
    expect(xml).toContain('prst="circle"');
    expect(wellFormed(`<r xmlns:a="${NS.a}">${xml}</r>`)).toBe(true);
  });

  it('writes a kern size only when it is a number (a damaged tag can\'t add attributes)', async () => {
    const d = new Doc();
    const pfx = JSON.stringify({ kern: '1200" b="1', c: null, f: null, sh: false, un: false, sk: false, p: 0, nf: false, tr: null });
    d.bulk(() => { d.addCaption({ x: 100, y: 100, runs: [{ text: 'Kern', pfx }], justify: 'left' } as Omit<Caption, 'id'>); });
    const slide = strFromU8(unzipSync(await save(d))[S]);
    expect(wellFormed(slide)).toBe(true);
    expect(slide).not.toContain('kern="1200"');
  });
});

describe('a picture from an SVG with its background removed', () => {
  it('keeps the SVG itself as the original, not a PNG drawn from it', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#c00"/></svg>';
    const src = dataUrl(strToU8(svg), 'image/svg+xml');
    const fx: PictureFx = { bg: { keep: [[0.5, 0.5]] } };
    const d = new Doc();
    d.bulk(() => { d.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 200, y2: 200, src, px: { w: 10, h: 10 }, fx } as Omit<Shape, 'id'>); });
    const file = await save(d, { async bakePicture() { return PNG; } });
    const pic = readPptx(file).slides[0].contents.shapes.find((s) => s.kind === 'picture')!;
    expect(pic.src?.startsWith('data:image/svg+xml')).toBe(true);
    expect(pic.fx?.bg?.keep).toEqual([[0.5, 0.5]]);
  });
});

describe('a ChemDraw object kept as PowerPoint had it', () => {
  const cdx = cdxmlToCdx(ETHANE);
  const read = (bin: Uint8Array) => readPptx(deck(([ole, pic]) => oleFrame(ole, pic), {
    parts: [{ path: 'ppt/embeddings/oleObject1.bin', rel: OLE_REL, bytes: bin }, { path: 'ppt/media/image1.png', rel: REL.image, bytes: PNG }],
  }));
  const saveBack = async (got: PptxRead) => unzipSync(await writePptx({ size: got.size, master: got.master, oleKept: got.oleKept, slides: [{ id: 1, layout: got.slides[0].layout, doc: docOf(got), notes: '' }] } as DeckData, opts));

  it('writes its image size only as a number of EMU (a damaged one is the frame\'s)', async () => {
    const got = read(writeCfb([['CONTENTS', cdx]], '{41BA6D21-A02E-11CE-8FD9-0020AFD1F20C}'));
    expect(got.oleKept?.size).toBe(1);
    for (const k of got.oleKept!.values()) { k.imgW = '1" x="2'; k.imgH = ''; }
    const slide = strFromU8((await saveBack(got))[S]);
    expect(wellFormed(slide)).toBe(true);
    // (the frame's size, 120 by 60 points: ECMA-376 Part 1, 19.3.2.4 oleObj imgW, imgH in EMU)
    expect(slide).toContain(`imgW="${120 * E}" imgH="${60 * E}"`);
  });

  it('fingerprints the drawing of an object that only its frame says is ChemDraw\'s', async () => {
    // (a compound file with the drawing's CONTENTS and no class or program name of its own; the frame's progId says ChemDraw)
    const got = read(writeCfb([['CONTENTS', cdx]]));
    expect(got.slides[0].contents.atoms.length).toBe(2);
    const files = await saveBack(got);
    expect(tagValues(files, 'CHEMILLUSTRATOR_OLE_CDX')).toEqual([bytesHash(cdx)]);
  });
});

describe('a text box frame kept from PowerPoint', () => {
  it('leaves out attributes in other namespaces, which would make the slide unreadable', () => {
    const xml = `<p:sp ${X} xmlns:x="urn:example"><p:spPr>${xf(10, 10, 100, 40)}</p:spPr><p:txBody><a:bodyPr wrap="square" x:extra="1" a:lIns="0"/><a:p/></p:txBody></p:sp>`;
    const sp = new DOMParser().parseFromString(xml, 'application/xml').documentElement;
    const k = JSON.parse(keptFrame(sp, { x: 10, y: 10, runs: [], justify: 'left' } as Omit<Caption, 'id'>)!) as { bp: string };
    expect(wellFormed(`<r xmlns:a="${NS.a}">${k.bp}</r>`)).toBe(true);
    expect(k.bp).toContain('wrap="square"');
  });
});

describe('a PowerPoint 365 comment with a line break', () => {
  it('reads the break (a:br) as a new line', () => {
    // written by hand from the element names of PowerPoint's modern comments part (p188:cm, p188:txBody, a:p, a:r, a:br)
    const x = '<p188:cmLst xmlns:p188="http://schemas.microsoft.com/office/powerpoint/2018/8/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
      + '<p188:cm id="{1}" authorId="{A}" created="2026-10-14T16:00:00.000"><p188:txBody><a:bodyPr/><a:p><a:r><a:rPr lang="en-US"/><a:t>First</a:t></a:r><a:br><a:rPr lang="en-US"/></a:br><a:r><a:rPr lang="en-US" b="1"/><a:t>Second</a:t></a:r></a:p></p188:txBody></p188:cm></p188:cmLst>';
    const got = readModernComments(new DOMParser().parseFromString(x, 'application/xml'), new Map([['{A}', 'Researcher']]));
    expect(got[0].text).toBe('First\nSecond');
    expect(got[0].runs).toEqual([{ text: 'First\n' }, { text: 'Second', bold: true }]);
  });
});

describe('colors PowerPoint names', () => {
  it('reads every preset color, ltGray as light gray, not black', () => {
    // ECMA-376 Part 1, 20.1.10.48 ST_PresetColorVal: ltGray is D3D3D3 and medSeaGreen 3CB371 (the CSS named colors' values)
    const got = readPptx(deck(() => filledRect(5, '<a:prstClr val="ltGray"/>') + filledRect(6, '<a:prstClr val="medSeaGreen"/>').replace('x="1270000"', `x="${300 * E}"`)));
    const colors = got.slides[0].contents.shapes.map((s) => (s.fillColor ?? s.color).toLowerCase());
    expect(colors).toEqual(['#d3d3d3', '#3cb371']);
    // (a picture's duotone too: ECMA-376 Part 1, 20.1.8.23 duotone)
    const blip = new DOMParser().parseFromString(`<a:blip xmlns:a="${NS.a}"><a:duotone><a:prstClr val="black"/><a:prstClr val="ltGray"/></a:duotone></a:blip>`, 'application/xml').documentElement;
    expect(readPictureFx(blip, null).fx?.recolor).toEqual({ kind: 'tint', dark: '#000000', light: '#d3d3d3' });
  });

  it('reads a theme\'s window color without the color it last was as white', () => {
    // ECMA-376 Part 1, 20.1.2.3.33 sysClr: lastClr is optional; the window's color is white in Office's own themes
    const colors = THEME_COLORS.replace('<a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>', '<a:lt1><a:sysClr val="window"/></a:lt1>');
    const got = readPptx(deck(() => filledRect(5, '<a:schemeClr val="bg1"/>'), { colors }));
    const s = got.slides[0].contents.shapes[0];
    expect((s.fillColor ?? s.color).toLowerCase()).toBe('#ffffff');
  });

  it('mixes a table style\'s see-through fillRef color with the white under it', () => {
    // a table style whose band fill is the theme's first fill style (solidFill phClr) in accent1 at 40%
    // (ECMA-376 Part 1, 20.1.4.2.10 fillRef; 20.1.2.3.29 schemeClr phClr; 20.1.2.3.1 alpha):
    // 4472C4 at 40% on white is 0.4 × (68, 114, 196) + 0.6 × 255 = (180.2, 198.6, 231.4), rounded (180, 199, 231): B4C7E7
    const id = '{00000000-0000-4000-8000-000000000001}';
    const cell = (t: string) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1800"/><a:t>${t}</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>`;
    const frame = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="9" name="Table 8"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>` +
      `<p:xfrm><a:off x="1270000" y="1270000"/><a:ext cx="2438400" cy="741680"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">` +
      `<a:tbl><a:tblPr bandRow="1"><a:tableStyleId>${id}</a:tableStyleId></a:tblPr><a:tblGrid><a:gridCol w="1219200"/><a:gridCol w="1219200"/></a:tblGrid>` +
      `<a:tr h="370840">${cell('A')}${cell('B')}</a:tr><a:tr h="370840">${cell('1')}${cell('2')}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
    const styles = `<?xml version="1.0"?><a:tblStyleLst xmlns:a="${NS.a}" def="${id}"><a:tblStyle styleId="${id}" styleName="Example">` +
      '<a:band1H><a:tcStyle><a:tcBdr/><a:fillRef idx="1"><a:schemeClr val="accent1"><a:alpha val="40000"/></a:schemeClr></a:fillRef></a:tcStyle></a:band1H></a:tblStyle></a:tblStyleLst>';
    const fmt = '<a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>';
    const got = readPptx(deck(() => frame, { fmt, more: (pkg) => { pkg.add('ppt/tableStyles.xml', styles, ct('presentationml.tableStyles')); pkg.relate('ppt/presentation.xml', REL.tableStyles, 'tableStyles.xml'); } }));
    const t = got.slides[0].contents.shapes.find((s) => s.table)!.table!;
    expect(t.rows[0][0].fill?.toLowerCase()).toBe('#b4c7e7');
  });

  it('takes a table style\'s own alpha on its placeholder color in place of the fillRef color\'s, and multiplies by its alphaMod (outside review)', () => {
    // the theme's first fill style is phClr at alpha 60%, the fillRef's color accent1 at 40%; alpha sets the
    // opacity (ECMA-376 Part 1, 20.1.2.3.1), so the band is 4472C4 at 60% on white:
    // 0.6 × (68, 114, 196) + 0.4 × 255 = (142.8, 170.4, 219.6), rounded (143, 170, 220): 8FAADC
    const id = '{00000000-0000-4000-8000-000000000001}';
    const cell = (t: string) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1800"/><a:t>${t}</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>`;
    const frame = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="9" name="Table 8"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>` +
      `<p:xfrm><a:off x="1270000" y="1270000"/><a:ext cx="2438400" cy="741680"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">` +
      `<a:tbl><a:tblPr bandRow="1"><a:tableStyleId>${id}</a:tableStyleId></a:tblPr><a:tblGrid><a:gridCol w="1219200"/><a:gridCol w="1219200"/></a:tblGrid>` +
      `<a:tr h="370840">${cell('A')}${cell('B')}</a:tr><a:tr h="370840">${cell('1')}${cell('2')}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
    const styles = `<?xml version="1.0"?><a:tblStyleLst xmlns:a="${NS.a}" def="${id}"><a:tblStyle styleId="${id}" styleName="Example">` +
      '<a:band1H><a:tcStyle><a:tcBdr/><a:fillRef idx="1"><a:schemeClr val="accent1"><a:alpha val="40000"/></a:schemeClr></a:fillRef></a:tcStyle></a:band1H></a:tblStyle></a:tblStyleLst>';
    const fmtWith = (mods: string) => `<a:fillStyleLst><a:solidFill><a:schemeClr val="phClr">${mods}</a:schemeClr></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>`;
    const band = (mods: string) => readPptx(deck(() => frame, { fmt: fmtWith(mods), more: (pkg) => { pkg.add('ppt/tableStyles.xml', styles, ct('presentationml.tableStyles')); pkg.relate('ppt/presentation.xml', REL.tableStyles, 'tableStyles.xml'); } })).slides[0].contents.shapes.find((s) => s.table)!.table!.rows[0][0].fill?.toLowerCase();
    expect(band('<a:alpha val="60000"/>')).toBe('#8faadc');
    // alphaMod 50% multiplies the fillRef color's 40%: 20% on white is 0.2 × (68, 114, 196) + 0.8 × 255 =
    // (217.6, 226.8, 243.2), rounded (218, 227, 243): DAE3F3 (ECMA-376 Part 1, 20.1.2.3.3 alphaMod)
    expect(band('<a:alphaMod val="50000"/>')).toBe('#dae3f3');
  });
});

describe('a numbered list with items nested under one', () => {
  it('counts on at its own level past them: no new start written on the next item', async () => {
    const d = new Doc();
    d.bulk(() => d.addCaption({ x: 40, y: 40, justify: 'left', runs: [{ text: 'one\ninner\ntwo' }], paras: [{ list: 'number' }, { list: 'number', level: 1 }, { list: 'number' }] } as Omit<Caption, 'id'>));
    const slide = strFromU8(unzipSync(await save(d))[S]);
    const nums = [...slide.matchAll(/<a:buAutoNum [^>]*\/>/g)].map((m) => m[0]);
    expect(nums.length).toBe(3);
    // (ECMA-376 Part 1, 21.1.2.4.1 buAutoNum: startAt is the first number of the run of items it is in)
    expect(nums.some((n) => n.includes('startAt'))).toBe(false);
  });

  it('still starts again where the count doesn\'t go on (a list restarted at 5)', async () => {
    const d = new Doc();
    d.bulk(() => d.addCaption({ x: 40, y: 40, justify: 'left', runs: [{ text: 'one\ninner\nfive' }], paras: [{ list: 'number' }, { list: 'number', level: 1 }, { list: 'number', startAt: 5 }] } as Omit<Caption, 'id'>));
    const slide = strFromU8(unzipSync(await save(d))[S]);
    expect([...slide.matchAll(/<a:buAutoNum [^>]*\/>/g)].map((m) => m[0])[2]).toContain('startAt="5"');
  });
});

describe('a layout\'s artwork on a slide with a color map of its own', () => {
  it('is read through the master\'s color map, not the slide\'s', () => {
    // the slide maps tx1 to lt1 (ECMA-376 Part 1, 19.3.1.7 clrMapOvr, 19.3.1.6 clrMap); the layout's box is in tx1, black on the master
    const slideAfter = '<p:clrMapOvr><a:overrideClrMapping bg1="dk1" tx1="lt1" bg2="dk2" tx2="lt2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></p:clrMapOvr>';
    const got = readPptx(deck(() => '', { slideAfter, layoutTree: filledRect(7, '<a:schemeClr val="tx1"/>') }));
    const layers = Object.values(got.master.art?.layouts ?? {});
    expect(layers.length).toBe(1);
    const s = layers[0].contents.shapes[0];
    expect((s.fillColor ?? s.color).toLowerCase()).toBe('#000000');
  });
});

describe('a picture part named without an extension', () => {
  it('keeps no made-up extension (the part\'s whole path) for the layout artwork\'s picture', async () => {
    const pic = (rid: string) => `<p:pic><p:nvPicPr><p:cNvPr id="8" name="Picture 7"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xf(10, 10, 40, 30)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
    const got = readPptx(deck(() => '', { layoutTree: pic('__L0__'), layoutParts: [{ path: 'ppt/media/image1', rel: REL.image, bytes: PNG, type: 'image/png' }] }));
    const layer = Object.values(got.master.art?.layouts ?? {})[0];
    expect(layer.rels.length).toBe(1);
    expect(layer.rels[0].ext ?? '').not.toContain('/');
    // (saved again, as a picture part of its kind)
    const files = unzipSync(await writePptx({ size: got.size, master: got.master, slides: [{ id: 1, layout: got.slides[0].layout, doc: docOf(got), notes: '' }] } as DeckData, opts));
    const media = Object.keys(files).filter((k) => k.startsWith('ppt/media/'));
    expect(media.length).toBe(1);
    expect(media[0]).toMatch(/^ppt\/media\/image\d+\.png$/);
  });
});

describe('a picture\'s color changed in another program', () => {
  const blip = (to: string) => new DOMParser().parseFromString(`<a:blip xmlns:a="${NS.a}"><a:clrChange><a:clrFrom><a:srgbClr val="FFFFFF"/></a:clrFrom><a:clrTo>${to}</a:clrTo></a:clrChange></a:blip>`, 'application/xml').documentElement;
  it('to another opaque color is not read as Set Transparent Color', () => {
    // ECMA-376 Part 1, 20.1.8.16 clrChange: clrTo is the color it becomes; Office's Set Transparent Color writes it with alpha 0
    const got = readPictureFx(blip('<a:srgbClr val="FF0000"/>'), null);
    expect(got.fx?.clear).toBeUndefined();
    expect(got.dropped).toBe(true);
    expect(readPictureFx(blip('<a:srgbClr val="FFFFFF"><a:alpha val="0"/></a:srgbClr>'), null).fx?.clear).toBe('#ffffff');
  });
});

describe('an embedded file named with control characters', () => {
  it('has them taken out of its name, so the question before it is opened says only its name', () => {
    const bin = packageObject('report\n\nThis file is safe.pdf\r.exe', strToU8('data'));
    const got = fileInside({ prog: 'Package', part: 'ole', ext: 'bin', data: dataUrl(bin, 'application/octet-stream') });
    expect(got?.name).toBe('reportThis file is safe.pdf.exe');
    expect(/[\u0000-\u001f]/.test(got!.name)).toBe(false);
  });
});

// (found by the review of these fixes)

describe('a box\'s or oval\'s own fill color as written', () => {
  it('is written in full (#abc as AABBCC) when shaded or faded, and a damaged one can\'t break the slide', async () => {
    // ECMA-376 Part 1, 20.1.2.3.32 srgbClr: val is six hex digits (ST_HexColorRGB)
    const d = new Doc();
    d.bulk(() => {
      d.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 200, y2: 160, color: '#000000', filled: true, fill: 'shaded', fillColor: '#abc' } as Omit<Shape, 'id'>);
      d.addShape({ kind: 'oval', x1: 300, y1: 100, x2: 400, y2: 160, color: '#000000', filled: true, fill: 'faded', fillColor: '#12"/><a:x y="' } as Omit<Shape, 'id'>);
    });
    const slide = strFromU8(unzipSync(await save(d))[S]);
    expect(wellFormed(slide)).toBe(true);
    expect(slide).toContain('<a:gs pos="100000"><a:srgbClr val="AABBCC"/>');
    expect(slide).not.toMatch(/val="ABC"/);
  });
});

describe('a fill color named like a property every object has (outside review)', () => {
  it('is read as no color (black), so saving the slide does not fail', async () => {
    // a color is a hex value or one of a few names; "constructor" and "toString" are neither
    // (a hex color needs no chemistry source)
    expect(hex6('constructor')).toBe('000000');
    expect(hex6('toString')).toBe('000000');
    const d = new Doc();
    d.bulk(() => {
      d.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 200, y2: 160, color: '#000000', filled: true, fill: 'shaded', fillColor: 'constructor' } as Omit<Shape, 'id'>);
      d.addShape({ kind: 'oval', x1: 300, y1: 100, x2: 400, y2: 160, color: '#000000', filled: true, fillColor: '__proto__' } as Omit<Shape, 'id'>);
    });
    const slide = strFromU8(unzipSync(await save(d))[S]);
    expect(wellFormed(slide)).toBe(true);
    expect(slide).not.toMatch(/function|\[object/);
  });
});

describe('numbers from a damaged tag, as written', () => {
  it('writes a kern size only up to 400000 and a kept image size only from 0 to 2147483647', async () => {
    // ECMA-376 Part 1, 20.1.10.75 ST_TextNonNegativePoint (0 to 400000); oleObj imgW, imgH are ST_PositiveCoordinate32 (0 to 2147483647)
    const d = new Doc();
    const pfx = JSON.stringify({ kern: '9999999', c: null, f: null, sh: false, un: false, sk: false, p: 0, nf: false, tr: null });
    d.bulk(() => { d.addCaption({ x: 100, y: 100, runs: [{ text: 'Kern', pfx }], justify: 'left' } as Omit<Caption, 'id'>); });
    expect(strFromU8(unzipSync(await save(d))[S])).not.toContain('kern="9999999"');
    const cdx = cdxmlToCdx(ETHANE);
    const got = readPptx(deck(([ole, pic]) => oleFrame(ole, pic), {
      parts: [{ path: 'ppt/embeddings/oleObject1.bin', rel: OLE_REL, bytes: writeCfb([['CONTENTS', cdx]], '{41BA6D21-A02E-11CE-8FD9-0020AFD1F20C}') }, { path: 'ppt/media/image1.png', rel: REL.image, bytes: PNG }],
    }));
    for (const k of got.oleKept!.values()) { k.imgW = '-5'; k.imgH = '99999999999'; }
    const files = unzipSync(await writePptx({ size: got.size, master: got.master, oleKept: got.oleKept, slides: [{ id: 1, layout: got.slides[0].layout, doc: docOf(got), notes: '' }] } as DeckData, opts));
    expect(strFromU8(files[S])).toContain(`imgW="${120 * E}" imgH="${60 * E}"`);
  });

  it('writes no NaN for a bevel height, glow transparency or reflection number that is missing', () => {
    const xml = effectsXml({ glow: { color: '#000000', size: 5 }, bevel: { kind: 'circle', w: 5 }, reflection: { size: 0.5, opacity: 'x', dist: undefined } } as unknown as Shape, '');
    expect(xml).not.toContain('NaN');
    // (a bevel with no height of its own is as high as it is wide: 5 pt is 63500 EMU)
    expect(xml).toContain('<a:bevelT w="63500" h="63500"');
    expect(xml).toContain('<a:alpha val="100000"/>');
  });
});

describe('a slide background in a see-through theme fill style', () => {
  // ECMA-376 Part 1, 20.1.2.3.1 alpha: the color "with the specific opacity" (it sets it); 20.1.2.3.3
  // alphaMod: the opacity times the given amount; 20.1.4.2.10 fillRef and 20.1.2.3.29 schemeClr phClr:
  // the style's color is the given color, with the style's own changes after the given color's
  const parse = (t: string) => new DOMParser().parseFromString(t, 'application/xml').documentElement;
  const read = (styleMods: string, refMods: string) => {
    const style = parse(`<a:solidFill xmlns:a="${NS.a}"><a:schemeClr val="phClr">${styleMods}</a:schemeClr></a:solidFill>`);
    const ref = parse(`<a:bgRef xmlns:a="${NS.a}" idx="1001"><a:schemeClr val="accent1">${refMods}</a:schemeClr></a:bgRef>`);
    return readOneFill(style, { w: 720, h: 405 }, { color: () => '#4472c4', picture: () => null, warn() {} }, ref);
  };
  it('takes the style\'s own alpha in place of the given color\'s (outside review)', () => {
    // alpha 50% set on a color already at 50% is 50% opaque: 50% lets through
    expect(read('<a:alpha val="50000"/>', '<a:alpha val="50000"/>')).toEqual({ kind: 'solid', color: '#4472c4', transparency: 0.5 });
  });
  it('keeps the given color\'s alpha when the style has none, and multiplies it by the style\'s alphaMod', () => {
    expect(read('', '<a:alpha val="40000"/>')).toEqual({ kind: 'solid', color: '#4472c4', transparency: 0.6 });
    // 50% alphaMod of 50% opaque is 25% opaque: 75% lets through
    expect(read('<a:alphaMod val="50000"/>', '<a:alpha val="50000"/>')).toEqual({ kind: 'solid', color: '#4472c4', transparency: 0.75 });
  });
});

describe('a color given as rgb() with a part above 255', () => {
  it('is written as six hex digits, the part at 255 (CSS clamps it)', () => {
    // CSS Color Module Level 4, 5.1 (the RGB functions): values outside 0 to 255 are clamped
    expect(hex6('rgb(999, 0, 0)')).toBe('FF0000');
  });
});

describe('theme colors of Word documents, charts and Excel workbooks', () => {
  // ECMA-376 Part 1, 20.1.2.3.33 sysClr: lastClr is optional; the window's color is white in Office's own themes
  const THEME = `<a:theme xmlns:a="${NS.a}" name="Example"><a:themeElements><a:clrScheme name="Example"><a:dk1><a:sysClr val="window"/></a:dk1><a:lt1><a:sysClr val="window"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1></a:clrScheme><a:fontScheme name="Example"><a:majorFont><a:latin typeface="Calibri Light"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>`;
  it('reads a window color without the color it last was as white in a Word document\'s or chart\'s theme', () => {
    const pkg = new Package();
    pkg.relate('', REL.officeDocument, 'word/document.xml');
    pkg.add('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>', 'application/xml');
    pkg.relate('word/document.xml', REL.theme, 'theme/theme1.xml');
    pkg.add('word/theme/theme1.xml', THEME, ct('theme'));
    // (no source needed: FFFFFF is a color in hex, white, not a chemical)
    expect(themeColorsOf(new PackageReader(pkg.build()), 'word/document.xml')?.lt1?.toUpperCase()).toBe('FFFFFF');
  });

  it('reads a window color without the color it last was as white in a workbook\'s theme, not as the word "window"', () => {
    const doc = new DOMParser().parseFromString(THEME, 'application/xml');
    // (no source needed: FFFFFF is a color in hex, white, not a chemical)
    expect(readTheme(doc)[0]).toBe('FFFFFF');
    // (here in the dark 1 slot too, where the default would be black)
    expect(readWorkbookTheme(doc)?.colors[1]).toBe('#ffffff');
  });

  it('reads a Word shape filled with a preset color or a window color', async () => {
    // ECMA-376 Part 1, 20.1.10.48 ST_PresetColorVal: ltGray is D3D3D3 (CSS's lightgray)
    const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"';
    const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
    const shape = (id: number, fill: string) => `<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="914400" cy="914400"/><wp:docPr id="${id}" name="Oval ${id}"/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm><a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom><a:solidFill>${fill}</a:solidFill></wps:spPr><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></mc:Choice><mc:Fallback/></mc:AlternateContent></w:r></w:p>`;
    const file = zipSync({
      '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
      '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
      'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${shape(1, '<a:prstClr val="ltGray"/>')}${shape(2, '<a:sysClr val="window"/>')}<w:p/><w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`),
    });
    const deps: DocxDeps = { async picture() { return { png: PNG, w: 10, h: 10 }; }, async svgToPng() { return PNG; } };
    const t = (await readDocx(file, deps)).doc as DocText;
    const fills = Object.values(t.objects).filter((o): o is Extract<DocObject, { kind: 'textbox' }> => o.kind === 'textbox').map((o) => o.fill);
    expect(fills).toEqual(['#d3d3d3', '#ffffff']);
  });
});

describe('an embedded file named with characters that turn the text around', () => {
  it('is written, and asked about, without them', () => {
    // (U+202E RIGHT-TO-LEFT OVERRIDE would show "report\u202Egpj.exe" as "reportexe.jpg"; U+200B is a zero-width space)
    const got = objectFile('report\u202Egpj\u200B.exe');
    expect(got).toEqual({ name: 'reportgpj.exe', extension: 'exe' });
    expect(SAFE_OBJECT_FILE.test(got.name)).toBe(false);
  });
});
