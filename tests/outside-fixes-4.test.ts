// @vitest-environment jsdom
//
// Outside-review fixes, round 4 (PowerPoint reader and writer, canvas slides exported to PowerPoint, the command
// line's Office export, diagram outlines): one describe block for each item taken. Every file here is built in the
// test itself (simulated, not made by PowerPoint or any other program). The markup follows ECMA-376 Part 1
// (DrawingML 21.1.2 text, PresentationML 19.3, 20.1.7.6 xfrm, 21.1.2.1.1 bodyPr vert) and Part 3 (markup compatibility).

import { describe, it, expect, vi } from 'vitest';
import { crc32 } from 'node:zlib';
import { unzipSync, zipSync, zlibSync, strFromU8, strToU8 } from 'fflate';
import { Doc, type Shape, type Caption } from '../src/model';
import { Deck, WIDE } from '../src/deck/deck';
import { type Anim } from '../src/deck/animation';
import { syncCamera, type CanvasData } from '../src/deck/canvas';
import { splitCanvas } from '../src/deck/canvas-export';
import { writePptx, TAG, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { paraKept, paraSig } from '../src/io/pptx-keep';
import { groupSelection, freshGroups } from '../src/editor/groups';
import type { ParaStyle } from '../src/model';
import { Package, NS, REL } from '../src/io/ooxml';
import { writeOffice } from '../src/cli/office';
import { svgPng } from '../src/cli/png';
import { diagramParts, newDiagram } from '../src/design/diagrams';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = {
  async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: { x1: b.x1 - 1, y1: b.y1 - 1, x2: b.x2 + 1, y2: b.y2 + 1 } } : null; },
  async svgToPng() { return PNG; },
};
const E = 12700;
const X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;
const NS_A14 = 'http://schemas.microsoft.com/office/drawing/2010/main';
const NS_M = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
const NS_MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006';

const box = (x: number, extra: Partial<Shape> = {}) => ({ kind: 'geo', geo: 'rect', x1: x, y1: 50, x2: x + 80, y2: 100, color: '#000000', ...extra }) as Omit<Shape, 'id'>;

/** A deck of one extra slide (the second) made by `make`, saved here. */
async function saved(make: (d: Doc) => void, extra: Partial<PptxOptions> = {}, notes?: string[]): Promise<Record<string, Uint8Array>> {
  const host = new Doc();
  const d = Deck.blank(host);
  d.attach();
  d.addSlide('blank');
  host.edit('make', () => make(host));
  const data: DeckData = { size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: d.docOf(i), notes: s.notes })) };
  return unzipSync(await writePptx(data, { ...opts, ...extra, ...(notes ? { notes } : {}) }));
}
const SLIDE2 = 'ppt/slides/slide2.xml';
const shapesOf = (files: Record<string, Uint8Array>, k = 1) => [...readPptx(zipSync(files)).slides[k].contents.shapes.values()];

/** A one-slide deck as PowerPoint saves one, its slide holding `tree`. */
function powerPointDeck(tree: string, slideAttrs = ''): Uint8Array {
  const pkg = new Package();
  pkg.defaultType('png', 'image/png');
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
  pkg.add(L, `${H}<p:sldLayout ${X} type="titleOnly" preserve="1"><p:cSld name="Title Only"><p:spTree>${GRP}</p:spTree></p:cSld></p:sldLayout>`, ct('presentationml.slideLayout'));
  const S = 'ppt/slides/slide1.xml';
  pkg.relate(S, REL.slideLayout, '../slideLayouts/slideLayout1.xml');
  pkg.add(S, `${H}<p:sld ${X} xmlns:mc="${NS_MC}" xmlns:a14="${NS_A14}" xmlns:m="${NS_M}"${slideAttrs}><p:cSld><p:spTree>${GRP}${tree}</p:spTree></p:cSld></p:sld>`, ct('presentationml.slide'));
  return pkg.build();
}
const xf = (x: number, y: number, w: number, h: number, attrs = '') => `<a:xfrm${attrs}><a:off x="${x * E}" y="${y * E}"/><a:ext cx="${w * E}" cy="${h * E}"/></a:xfrm>`;
/** A plain rectangle PowerPoint made (no tags of ours). */
const plainRect = (id: number, x: number) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Rectangle ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(x, 50, 80, 50)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></p:spPr></p:sp>`;
/** A group of two plain rectangles, as PowerPoint writes one (ECMA-376 Part 1, 19.3.1.22 grpSp). */
const plainGroup = (id: number, x: number) => `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="Group ${id}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="${x * E}" y="${50 * E}"/><a:ext cx="${180 * E}" cy="${50 * E}"/><a:chOff x="${x * E}" y="${50 * E}"/><a:chExt cx="${180 * E}" cy="${50 * E}"/></a:xfrm></p:grpSpPr>${plainRect(id + 1, x)}${plainRect(id + 2, x + 100)}</p:grpSp>`;

/** Changes the value of the tag called `name` in a saved deck (the text is JSON; `edit` changes what it parsed to). */
function editTag(files: Record<string, Uint8Array>, name: string, edit: (v: Record<string, unknown>) => void): number {
  let n = 0;
  for (const path of Object.keys(files)) {
    if (!/^ppt\/tags\/tag\d+\.xml$/.test(path)) continue;
    const xml = strFromU8(files[path]);
    const out = xml.replace(/<p:tag name="([^"]*)" val="([^"]*)"\/>/g, (all, tagName: string, val: string) => {
      if (tagName !== name) return all;
      const json = val.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
      const v = JSON.parse(json) as Record<string, unknown>;
      edit(v);
      n++;
      return `<p:tag name="${tagName}" val="${JSON.stringify(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}"/>`;
    });
    files[path] = strToU8(out);
  }
  return n;
}


const run = (t: string, sz = 1800) => `<a:r><a:rPr lang="en-US" sz="${sz}"/><a:t>${t}</a:t></a:r>`;
const eq = `<a14:m><m:oMathPara><m:oMath><m:r><a:rPr lang="en-US" sz="1800"/><m:t>x</m:t></m:r></m:oMath></m:oMathPara></a14:m>`;
/** A text box (txBox) at the given place holding `paras`, with `bodyAttrs` on its a:bodyPr. */
const textBox = (paras: string, bodyAttrs = 'wrap="square"', at = xf(100, 100, 300, 100), txBox = true) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="4" name="TextBox 3"/><p:cNvSpPr${txBox ? ' txBox="1"' : ''}/><p:nvPr/></p:nvSpPr><p:spPr>${at}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${txBox ? '' : '<a:solidFill><a:srgbClr val="DDEEFF"/></a:solidFill><a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln>'}</p:spPr><p:txBody><a:bodyPr ${bodyAttrs}/><a:lstStyle/>${paras}</p:txBody></p:sp>`;

describe('PowerPoint ▸ a line break inside a list item with kept paragraph settings', () => {
  // ECMA-376 Part 1, 21.1.2.2.1 (br): a line break inside a paragraph; 21.1.2.4.2 (buChar): a bullet; marL and indent: 21.1.2.2.7 (pPr)
  const item = (inner: string) => `<a:p><a:pPr marL="342900" indent="-342900" rtl="0"><a:buFont typeface="Arial"/><a:buChar char="&#8226;"/></a:pPr>${inner}</a:p>`;

  it('is saved as a line break in one paragraph, not as two paragraphs', async () => {
    const got = readPptx(powerPointDeck(textBox(item(`${run('First')}<a:br><a:rPr lang="en-US" sz="1800"/></a:br>${run('Second')}`) + item(run('Next')))));
    const doc = new Doc();
    doc.restoreContents(got.slides[0].contents);
    const files = unzipSync(await writePptx({ size: got.size, master: got.master, slides: [{ layout: got.slides[0].layout, doc, notes: '' }] } as DeckData, opts));
    const xml = strFromU8(files['ppt/slides/slide1.xml']);
    // two items (the second has one line), the first with its break
    expect((xml.match(/<a:p>/g) ?? []).length).toBe(2);
    expect(xml).toMatch(/<a:p>.*First.*<a:br>.*Second.*<\/a:p>/);
  });

  it('still matches a signature an earlier build saved, with the line-continues slot true', () => {
    const ps = { list: 'bullet', level: 0, indent: 0 } as ParaStyle;
    const signed = (sig: string) => ({ ...ps, ppx: JSON.stringify({ marL: '342900', sig }) }) as ParaStyle;
    // (the slot after the indent held whether the line went on in its item)
    expect(paraKept(signed(JSON.stringify(['bullet', 0, 0, true, '', '', 'left'])), 'left').same).toBe(true);
    expect(paraKept(signed(paraSig(ps, 'left')), 'left').same).toBe(true);
    // (another setting changed: not the same)
    expect(paraKept(signed(JSON.stringify(['bullet', 1, 0, true, '', '', 'left'])), 'left').same).toBe(false);
  });
});

describe('PowerPoint ▸ a run with a size of 0 beside an equation', () => {
  it('opens, with the equation in its place', () => {
    const body = `<a:p>${run('Result: ', 0)}${eq}</a:p>`;
    let got: ReturnType<typeof readPptx> | undefined;
    expect(() => { got = readPptx(powerPointDeck(textBox(body))); }).not.toThrow();
    expect([...got!.slides[0].contents.shapes.values()].filter((s) => s.math)).toHaveLength(1);
  });

  it('gives every run of text a finite size of 1 to 4000 points, whatever its sz says', () => {
    // sz is in hundredths of a point, 100 to 400000 (ECMA-376 Part 1, 21.1.2.3.9): 0, text and a huge number are not sizes
    const body = `<a:p><a:r><a:rPr lang="en-US" sz="0"/><a:t>zero</a:t></a:r><a:r><a:rPr lang="en-US" sz="abc"/><a:t>text</a:t></a:r><a:r><a:rPr lang="en-US" sz="99999999"/><a:t>huge</a:t></a:r><a:r><a:rPr lang="en-US" sz="50"/><a:t>tiny</a:t></a:r></a:p>`;
    const got = readPptx(powerPointDeck(textBox(body))).slides[0].contents;
    const sizes = [...got.captions.values()].flatMap((c) => c.runs.map((r) => r.size));
    expect(sizes.length).toBeGreaterThan(0);
    for (const z of sizes) { expect(Number.isFinite(z)).toBe(true); expect(z!).toBeGreaterThanOrEqual(1); expect(z!).toBeLessThanOrEqual(4000); }
  });
});

describe('PowerPoint ▸ text in a Fallback nested in another Fallback beside an equation', () => {
  it('is the fallback of the equation, not words beside it', () => {
    // the outer Choice holds the equation; its Fallback holds a second AlternateContent whose Choice has no equation
    // (ECMA-376 Part 3, 10.1 AlternateContent): the words in the inner Fallback are the picture's, not the box's.
    // With no words beside it the equation is not turned with text running down (vert, ECMA-376 Part 1, 21.1.2.1.1)
    const inner = `<mc:AlternateContent><mc:Choice Requires="p14"><a:p><a:endParaRPr lang="en-US"/></a:p></mc:Choice><mc:Fallback><a:p>${run('Picture of x')}</a:p></mc:Fallback></mc:AlternateContent>`;
    const outer = `<mc:AlternateContent><mc:Choice Requires="a14"><a:p>${eq}</a:p></mc:Choice><mc:Fallback>${inner}</mc:Fallback></mc:AlternateContent>`;
    const got = readPptx(powerPointDeck(textBox(outer, 'wrap="square" vert="vert"', xf(100, 100, 40, 300)))).slides[0].contents;
    const maths = [...got.shapes.values()].filter((s) => s.math);
    expect(maths).toHaveLength(1);
    expect(maths[0].rot ?? 0).toBeCloseTo(0, 3);
  });
});

describe('PowerPoint ▸ text in a Choice that is not the one read, beside an equation', () => {
  it('is not words beside the equation', () => {
    // a Choice with words and no equation, beside a Fallback of one empty paragraph: the Fallback is what is read
    // (ECMA-376 Part 3, 10.1 AlternateContent), so the box holds the equation alone, and text running down (vert,
    // ECMA-376 Part 1, 21.1.2.1.1) does not turn it
    const alt = `<mc:AlternateContent><mc:Choice Requires="p14"><a:p>${run('Ghost words')}</a:p></mc:Choice><mc:Fallback><a:p><a:endParaRPr lang="en-US"/></a:p></mc:Fallback></mc:AlternateContent>`;
    const got = readPptx(powerPointDeck(textBox(alt + `<a:p>${eq}</a:p>`, 'wrap="square" vert="vert"', xf(100, 100, 40, 300)))).slides[0].contents;
    const maths = [...got.shapes.values()].filter((s) => s.math);
    expect(maths).toHaveLength(1);
    expect(maths[0].rot ?? 0).toBeCloseTo(0, 3);
    expect([...got.captions.values()].some((c) => c.runs.some((r) => r.text.includes('Ghost')))).toBe(false);
  });
});

describe('PowerPoint ▸ an equation beside text running down in a filled shape', () => {
  it('is not rotated a quarter turn, as the shape\'s text is read across', () => {
    const body = `<a:p>${run('Result: ')}${eq}</a:p>`;
    const at = xf(100, 100, 40, 300);
    const eqOf = (vert: string) => [...readPptx(powerPointDeck(textBox(body, `wrap="square" vert="${vert}"`, at, false))).slides[0].contents.shapes.values()].find((s) => s.math)!;
    const down = eqOf('vert');
    // (a filled shape that is not a text box takes its text across: the equation stays upright)
    expect(down.rot ?? 0).toBeCloseTo(0, 3);
  });
});

describe('PowerPoint ▸ group numbers handed out below the limit a tag can hold', () => {
  it('gives a native group a number the next open keeps, after a group numbered just below the limit', async () => {
    const files = await saved((d) => { d.addShape(box(50, { grp: 2 ** 30 - 1 })); d.addShape(box(150, { grp: 2 ** 30 - 1 })); });
    const slide = strFromU8(files[SLIDE2]);
    const at = slide.indexOf('</p:spTree>');
    files[SLIDE2] = strToU8(slide.slice(0, at) + plainGroup(900, 400) + plainGroup(910, 700) + slide.slice(at));
    const got = shapesOf(files);
    const groups = [(s: Shape) => s.x1 < 300, (s: Shape) => s.x1 >= 400 && s.x1 < 650, (s: Shape) => s.x1 >= 700].map((pick) => [...new Set(got.filter(pick).map((s) => s.grp))]);
    expect(groups.every((g) => g.length === 1 && Number.isInteger(g[0]) && g[0]! >= 1 && g[0]! < 2 ** 30)).toBe(true);
    expect(new Set(groups.map((g) => g[0])).size).toBe(3);
  });
});

describe('Groups ▸ numbers for new groups, kept below the limit a file can hold', () => {
  const LIMIT = 2 ** 30;
  const sel = (shapes: number[]) => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set(shapes) });

  it('gives a new group of the Group command a number a file keeps, after a group numbered just below the limit', () => {
    const doc = new Doc();
    const ids: number[] = [];
    let made: number | null = null;
    doc.edit('make', () => {
      for (const x of [50, 150]) doc.addShape(box(x, { grp: LIMIT - 1 }));
      for (const x of [250, 350]) ids.push(doc.addShape(box(x)).id);
      made = groupSelection(doc, sel(ids));
    });
    expect(made).not.toBeNull();
    expect(Number.isInteger(made!) && made! >= 1 && made! < LIMIT).toBe(true);
    expect(made).not.toBe(LIMIT - 1);
    expect(ids.map((id) => doc.shapes.get(id)!.grp)).toEqual([made, made]);
  });

  it('does the same for the groups of pasted things', () => {
    const doc = new Doc();
    const pasted: number[] = [];
    doc.edit('make', () => {
      doc.addShape(box(50, { grp: LIMIT - 1 }));
      for (const x of [250, 350]) pasted.push(doc.addShape(box(x, { grp: 5 })).id);
      freshGroups(doc, sel(pasted));
    });
    const g = pasted.map((id) => doc.shapes.get(id)!.grp!);
    expect(g[0]).toBe(g[1]);
    expect(g[0] >= 1 && g[0] < LIMIT && g[0] !== LIMIT - 1).toBe(true);
  });

  it('gives what stays of a group something was dragged out of in PowerPoint a number the next open keeps', async () => {
    const files = await saved((d) => { for (const [k, n] of ['A', 'B', 'C'].entries()) d.addShape(box(50 + 100 * k, { grp: LIMIT - 1, name: `Box ${n}` })); });
    const xml = strFromU8(files[SLIDE2]);
    const grp = /<p:grpSp>[\s\S]*<\/p:grpSp>/.exec(xml)![0];
    // the last box taken out of the group, to the front
    const last = [...grp.matchAll(/<p:sp>(?:(?!<p:sp>)[\s\S])*?<\/p:sp>/g)].map((m) => m[0]).find((sp) => sp.includes('Box C'))!;
    files[SLIDE2] = strToU8(xml.replace(grp, grp.replace(last, '') + last));
    const got = shapesOf(files);
    const of = (n: string) => got.find((x) => x.name === n)!.grp;
    expect(of('Box A')).toBe(of('Box B'));
    expect(of('Box C')).not.toBe(of('Box A'));
    expect(Number.isInteger(of('Box A')) && of('Box A')! >= 1 && of('Box A')! < LIMIT).toBe(true);
  });
});

describe('PowerPoint ▸ a video with an SVG picture keeps its crop, outline and alt text', () => {
  it('writes them as a picture\'s', async () => {
    const svg = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"/>').toString('base64')}`;
    // (an MP4's ftyp box, ISO/IEC 14496-12 4.3)
    const mp4 = `data:video/mp4;base64,${Buffer.from(new Uint8Array([0, 0, 0, 8, 0x66, 0x74, 0x79, 0x70])).toString('base64')}`;
    const files = await saved((d) => { d.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 260, y2: 190, src: svg, px: { w: 40, h: 30 }, video: { src: mp4 }, crop: { l: 0.1, t: 0.2, r: 0.1, b: 0 }, look: { round: 0.2 }, alt: 'Example poster' } as Omit<Shape, 'id'>); });
    const xml = strFromU8(files[SLIDE2]);
    expect(xml).toContain('videoFile');
    // ECMA-376 Part 1: 20.1.2.2.8 srcRect (the crop in 1/1000 of a percent), 19.3.1.40 / 20.1.2.2.8 cNvPr descr, 20.1.9.18 prstGeom roundRect
    expect(xml).toContain('<a:srcRect l="10000" t="20000" r="10000" b="0"/>');
    expect(xml).toContain('descr="Example poster"');
    expect(xml).toContain('prst="roundRect"');
  });

  it('writes its Picture Format settings as a picture\'s', async () => {
    const svg = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"/>').toString('base64')}`;
    const mp4 = `data:video/mp4;base64,${Buffer.from(new Uint8Array([0, 0, 0, 8, 0x66, 0x74, 0x79, 0x70])).toString('base64')}`;
    const files = await saved((d) => { d.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 260, y2: 190, src: svg, px: { w: 40, h: 30 }, video: { src: mp4 }, fx: { bright: 0.3, shape: 'ellipse' } } as Omit<Shape, 'id'>); });
    const xml = strFromU8(files[SLIDE2]);
    expect(xml).toContain('videoFile');
    // ECMA-376 Part 1: 20.1.8.42 lum (brightness, in 1/1000 of a percent), 20.1.9.18 prstGeom ellipse (Crop to Shape)
    expect(xml).toMatch(/<a:lum bright="30000"/);
    expect(xml).toContain('prst="ellipse"');
  });
});

describe('Command line ▸ the picture of a video made from an SVG', () => {
  it('is drawn within the box it goes in, on both sides', async () => {
    // a tall SVG (100 × 1000) in a 200 × 200 pt box: its PNG must not be taller than the box's picture
    const svg = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="1000" viewBox="0 0 100 1000"><rect width="100" height="1000" fill="#336699"/></svg>').toString('base64')}`;
    const mp4 = `data:video/mp4;base64,${Buffer.from(new Uint8Array([0, 0, 0, 8, 0x66, 0x74, 0x79, 0x70])).toString('base64')}`;
    const doc = new Doc();
    doc.bulk(() => doc.addShape({ kind: 'picture', x1: 20, y1: 30, x2: 220, y2: 230, src: svg, px: { w: 100, h: 1000 }, video: { src: mp4 } } as Omit<Shape, 'id'>));
    const files = unzipSync((await writeOffice({ name: 'Example', doc }, 'pptx')).data);
    const dims = Object.keys(files).filter((k) => /^ppt\/media\/.*\.png$/.test(k)).map((k) => {
      // (a PNG's IHDR: width and height as 4-byte big-endian numbers at bytes 16 and 20, PNG specification 11.2.2)
      const v = new DataView(files[k].buffer, files[k].byteOffset);
      return [v.getUint32(16), v.getUint32(20)];
    });
    expect(dims.length).toBeGreaterThan(0);
    // (the box is 200 pt, drawn at 300 dots per inch: 833 pixels a side at most)
    for (const [w, h] of dims) { expect(w).toBeLessThanOrEqual(834); expect(h).toBeLessThanOrEqual(834); }
  }, 60000);

  // (a PNG's IHDR: width and height as 4-byte big-endian numbers at bytes 16 and 20, PNG specification 11.2.2)
  const sizeOf = (png: Uint8Array) => { const v = new DataView(png.buffer, png.byteOffset); return { w: v.getUint32(16), h: v.getUint32(20) }; };
  const svgOf = (w: number, h: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#336699"/></svg>`;

  it('keeps the width of a wide flat picture whose height fits within a pixel', async () => {
    // 100 × 2.9 at 417 wide is 12.09 high, within the 12 asked for and a pixel: not turned down to 413 wide
    expect(sizeOf(await svgPng(svgOf(100, 2.9), 417, 12)).w).toBe(417);
  }, 60000);

  it('keeps the height within the box when the picture is too tall for even one pixel of width', async () => {
    // (10 × 1000 asked for 70 high: one pixel wide would be 100 high)
    const got = sizeOf(await svgPng(svgOf(10, 1000), 50, 70));
    expect(got.h).toBeLessThanOrEqual(70);
    expect(got.h).toBeGreaterThanOrEqual(1);
  }, 60000);
});

describe('Command line ▸ the note for a picture with a removed background in a Word file', () => {
  // a real 2 × 2 red PNG (the chunks and their checksums as the PNG specification, section 5, has them)
  const chunk = (type: string, data: Uint8Array) => {
    const body = new Uint8Array(4 + data.length);
    body.set(strToU8(type)); body.set(data, 4);
    const out = new Uint8Array(12 + data.length), v = new DataView(out.buffer);
    v.setUint32(0, data.length); out.set(body, 4); v.setUint32(8 + data.length, crc32(body));
    return out;
  };
  const ihdr = new Uint8Array(13); new DataView(ihdr.buffer).setUint32(0, 2); new DataView(ihdr.buffer).setUint32(4, 2); ihdr[8] = 8; ihdr[9] = 2;
  const rows = new Uint8Array(2 * (1 + 6)); for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) rows.set([255, 0, 0], r * 7 + 1 + c * 3);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', ihdr), ...chunk('IDAT', zlibSync(rows)), ...chunk('IEND', new Uint8Array(0))]);
  const src = `data:image/png;base64,${Buffer.from(png).toString('base64')}`;
  // a rectangle with a picture inside its box (so the drawing's size is the same with or without the picture)
  const made = (fx?: Record<string, unknown>, rect = true) => {
    const doc = new Doc();
    doc.bulk(() => {
      if (rect) doc.addShape(box(100, { x2: 200, y2: 120 }));
      if (fx !== undefined) doc.addShape({ kind: 'picture', x1: 120, y1: 60, x2: 180, y2: 100, src, px: { w: 2, h: 2 }, ...(Object.keys(fx).length ? { fx } : {}) } as Omit<Shape, 'id'>);
    });
    return doc;
  };
  const word = async (doc: Doc) => {
    const out = await writeOffice({ name: 'Example', doc }, 'docx');
    const files = unzipSync(out.data);
    return { notes: out.notes ?? [], png: files['word/media/image1.png'] };
  };
  const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

  it('says Word leaves it out, and says the original photo only for PowerPoint', async () => {
    const ppt = (await writeOffice({ name: 'Example', doc: made({ bg: { tol: 0.3 } }, false) }, 'pptx')).notes?.join(' ') ?? '';
    expect(ppt).toMatch(/original photo/);
    // a picture alone in the drawing: one note, which says the gray box too, and the file holds the gray stand-in
    const lone = await word(made({ bg: { tol: 0.3 } }, false));
    expect(lone.notes).toHaveLength(1);
    expect(lone.notes[0]).toMatch(/left out of the Word file/);
    expect(lone.notes[0]).toMatch(/gray box/);
    expect(lone.notes[0]).not.toMatch(/original photo/);
  }, 60000);

  it('leaves out Crop to Shape, a removed background and a Transparent Color, with sharpening beside them, and says so', async () => {
    const bare = await word(made());
    const cases: Record<string, Record<string, unknown>> = { shape: { shape: 'ellipse' }, clear: { clear: '#ffffff' }, bg: { bg: { tol: 0.3 } }, both: { sharpen: 0.5, shape: 'ellipse' } };
    for (const [name, fx] of Object.entries(cases)) {
      const got = await word(made(fx));
      expect(got.notes.join(' '), name).toMatch(/left out of the Word file/);
      expect(got.notes.join(' '), name).not.toMatch(/plain photo|gray box/);
      // (the file's picture is the drawing without the picture)
      expect(same(got.png, bare.png), name).toBe(true);
    }
  }, 120000);

  it('saves the other settings as the plain photo, and says they are not applied', async () => {
    const bare = await word(made());
    const plain = await word(made({}));
    const got = await word(made({ bright: 0.3, contrast: 0.2, recolor: { kind: 'grey', level: 0 } }));
    expect(got.notes).toHaveLength(1);
    expect(got.notes[0]).toMatch(/saved as the plain photo/);
    expect(got.notes[0]).not.toMatch(/left out/);
    expect(same(got.png, plain.png)).toBe(true);
    expect(same(got.png, bare.png)).toBe(false);
  }, 60000);
});

describe('Slides ▸ a motion path on one paragraph of a text box, on later keyframe slides', () => {
  const master = () => Deck.blank(new Doc()).master;

  it('leaves the text box where it is, as the show moves one paragraph only', () => {
    const doc = new Doc();
    let id = 0;
    doc.edit('x', () => { id = doc.addCaption({ x: 100, y: 100, runs: [{ text: 'A\nB' }], justify: 'left' }).id; });
    const keys: CanvasData['keys'] = [{ id: 1, x: 0, y: 0, zoom: 1 }, { id: 2, x: 0, y: 0, zoom: 1 }];
    // a path 0.1 of the slide to the right on the second paragraph (ECMA-376 Part 1, 19.5.4 animMotion path: fractions of the slide)
    const path: Anim = { target: { kind: 'caption', id, para: 1 }, effect: 'path', start: 'click', dur: 1, delay: 0, path: 'M 0 0 L 0.1 0 E' } as Anim;
    const [move] = syncCamera([], keys);
    const out = splitCanvas({ id: 7, layout: 'blank', doc, notes: '', anims: [path, move], canvas: { keys } }, master(), WIDE);
    const later = [...out[out.length - 1].doc.captions.values()];
    expect(later).toHaveLength(1);
    expect(later[0].x).toBeCloseTo(100, 3);
  });

  it('still moves the text box by a path on the whole box when a paragraph has an animation too', () => {
    const doc = new Doc();
    let id = 0;
    doc.edit('x', () => { id = doc.addCaption({ x: 100, y: 100, runs: [{ text: 'A\nB' }], justify: 'left' }).id; });
    const keys: CanvasData['keys'] = [{ id: 1, x: 0, y: 0, zoom: 1 }, { id: 2, x: 0, y: 0, zoom: 1 }];
    const whole: Anim = { target: { kind: 'caption', id }, effect: 'path', start: 'click', dur: 1, delay: 0, path: 'M 0 0 L 0.1 0 E' } as Anim;
    const fade: Anim = { target: { kind: 'caption', id, para: 1 }, effect: 'fade', start: 'click', dur: 1, delay: 0 } as Anim;
    const [move] = syncCamera([], keys);
    const out = splitCanvas({ id: 7, layout: 'blank', doc, notes: '', anims: [whole, fade, move], canvas: { keys } }, master(), WIDE);
    const later = [...out[out.length - 1].doc.captions.values()];
    expect(later).toHaveLength(1);
    // (0.1 of the slide's width to the right)
    expect(later[0].x).toBeCloseTo(100 + 0.1 * WIDE.w, 3);
  });
});

describe('Slides ▸ an object a motion path brings back onto the slide at a keyframe', () => {
  it('stays on that keyframe\'s slide with its animation', () => {
    const doc = new Doc();
    let id = 0;
    doc.edit('x', () => { id = doc.addCaption({ x: 100, y: 100, runs: [{ text: 'A' }], justify: 'left' }).id; });
    const keys: CanvasData['keys'] = [{ id: 1, x: 0, y: 0, zoom: 1 }, { id: 2, x: 0, y: 0, zoom: 1 }];
    // out past the right edge at the first keyframe (1.5 slides right), back at the second (ECMA-376 Part 1, 19.5.4 animMotion path)
    const away: Anim = { target: { kind: 'caption', id }, effect: 'path', start: 'click', dur: 1, delay: 0, path: 'M 0 0 L 1.5 0 E' } as Anim;
    const back: Anim = { target: { kind: 'caption', id }, effect: 'path', start: 'click', dur: 1, delay: 0, path: 'M 0 0 L -1.5 0 E' } as Anim;
    const [move] = syncCamera([], keys);
    const out = splitCanvas({ id: 7, layout: 'blank', doc, notes: '', anims: [away, move, back], canvas: { keys } }, Deck.blank(new Doc()).master, WIDE);
    const last = out[out.length - 1];
    // (it is on the slide, where the earlier path left it, and the animation that brings it back has it to move)
    expect(last.doc.captions.has(id)).toBe(true);
    expect((last.anims ?? []).filter((a) => a.effect === 'path' && a.target.kind === 'caption' && last.doc.captions.has(a.target.id))).toHaveLength(1);
  });
});

describe('Design ▸ a diagram outline with a very long list at one level', () => {
  // (the number of values a call can take depends on the stack: so what is checked is that no call takes thousands)
  const most = (layout: string, lines: string[]) => {
    let widest = 0;
    const spy = (name: 'max' | 'min') => vi.spyOn(Math, name).mockImplementation((...a: number[]) => { if (a.length > widest) widest = a.length; let m = name === 'max' ? -Infinity : Infinity; for (const v of a) if (name === 'max' ? v > m : v < m) m = v; return m; });
    const spies = [spy('max'), spy('min')];
    try { diagramParts(newDiagram(layout as Parameters<typeof newDiagram>[0], lines.join('\n'))); } finally { for (const x of spies) x.mockRestore(); }
    return widest;
  };

  it('finds its depth without passing every item as an argument', () => {
    const lines = ['root'];
    for (let i = 0; i < 6000; i++) lines.push(`\tk${i}`);
    expect(most('org', lines)).toBeLessThan(1000);
  }, 20000);

  it('finds the levels of many top-level items, and lays out other kinds with many items, the same way', () => {
    const top = Array.from({ length: 6000 }, (_, i) => `k${i}`);
    expect(most('org', top)).toBeLessThan(1000);
    expect(most('tree-h', top)).toBeLessThan(1000);
    // (a Gantt chart's summary bar over many dated tasks, and a list's lines)
    expect(most('gantt', ['Project', ...Array.from({ length: 3000 }, (_, i) => `\tTask ${i}: 2024-01-${String(1 + (i % 28)).padStart(2, '0')}`)])).toBeLessThan(1000);
    expect(most('vertical-list', top.slice(0, 1500))).toBeLessThan(1000);
  }, 60000);

  it('takes time in proportion to the items, not to their square', () => {
    // (60,000 siblings took about 25 s when each added a copy of the list so far; now about 1 s)
    const lines = ['root', ...Array.from({ length: 60000 }, (_, i) => `\tk${i}`)];
    const t = Date.now();
    diagramParts(newDiagram('org', lines.join('\n')));
    expect(Date.now() - t).toBeLessThan(12000);
  }, 60000);
});
