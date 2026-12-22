// @vitest-environment jsdom
//
// PowerPoint reader, writer, Compare Presentations and command line low-severity fixes (batch
// PowerPoint 10). One describe block for each item taken. Every file here is built in the test
// itself (simulated, not made by PowerPoint). The markup follows ECMA-376 Part 1 (DrawingML,
// PresentationML) and Part 3 (markup compatibility).

import { describe, it, expect, beforeAll } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc, type Shape, type Caption } from '../src/model';
import { Deck, WIDE } from '../src/deck/deck';
import { type Anim } from '../src/deck/animation';
import { syncCamera, type CanvasData } from '../src/deck/canvas';
import { splitCanvas } from '../src/deck/canvas-export';
import { writePptx, TAG, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { remapField } from '../src/io/remap-refs';
import { Package, NS, REL } from '../src/io/ooxml';
import { turnAbout } from '../src/geom';
import { laidParas } from '../src/text/paragraphs';
import { applyTemplate, templateName, themeFromMaster } from '../src/deck/templates';
import { writeOffice } from '../src/cli/office';
import { blankRef } from '../src/document/references';
import { textFromShapes, diagramParts, diagramStructureLines, putDiagram, newDiagram, parseOutline, MAX_OUTLINE_DEPTH } from '../src/design/diagrams';
import { mergeDrawing } from '../src/io/ole-kept';
import { plainMeasure } from '../src/chem/reaction';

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

describe('a group read before a tagged one keeps that one\'s number', () => {
  it('numbers a group made in PowerPoint after the saved ones, not first', async () => {
    // two boxes saved here as group 1; a group PowerPoint made put before them on the slide
    const files = await saved((d) => { d.addShape(box(50, { grp: 1 })); d.addShape(box(150, { grp: 1 })); });
    const slide = strFromU8(files[SLIDE2]);
    const at = slide.indexOf('<p:grpSp>');
    expect(at).toBeGreaterThan(0);
    files[SLIDE2] = strToU8(slide.slice(0, at) + plainGroup(900, 400) + slide.slice(at));
    const got = shapesOf(files);
    const group = (pred: (s: Shape) => boolean) => [...new Set(got.filter(pred).map((s) => s.grp))];
    // (the saved boxes are the two with a tag; the new group's are at x 400 and 500)
    expect(group((s) => s.x1 < 300)).toEqual([1]);
    expect(group((s) => s.x1 >= 400)).toEqual([2]);
    // and a save and open again changes nothing
    const again = shapesOf(await (async () => {
      const host = new Doc();
      const d = Deck.blank(host);
      d.addSlide('blank');
      const first = readPptx(zipSync(files));
      const slides = first.slides.map((s, k) => { const doc = new Doc(); doc.style = { ...first.master.drawing }; doc.restoreContents(s.contents); return { layout: s.layout, doc, notes: s.notes, id: k + 1 }; });
      return unzipSync(await writePptx({ size: first.size, master: first.master, slides } as DeckData, opts));
    })());
    expect([...new Set(again.filter((s) => s.x1 < 300).map((s) => s.grp))]).toEqual([1]);
    expect([...new Set(again.filter((s) => s.x1 >= 400).map((s) => s.grp))]).toEqual([2]);
  });
});

describe('what a PowerPoint file read leaves behind', () => {
  it('takes the tie off a caption whose structure is gone (remapField)', () => {
    const at = { atoms: [5, 6], side: 'below', gap: 4, shift: 0, role: 'caption' };
    expect(remapField('c', 'attach', at, () => undefined, false)).toBeUndefined();
    // (with its structure there, it is tied to the new atoms as before)
    expect(remapField('c', 'attach', at, (_k, id) => id + 100, false)).toMatchObject({ atoms: [105, 106], side: 'below' });
    // (and with some of the atoms there, to those)
    expect(remapField('c', 'attach', at, (_k, id) => (id === 6 ? 106 : undefined), false)).toMatchObject({ atoms: [106] });
  });

  it('opens a caption whose structure was deleted in PowerPoint as a plain caption', async () => {
    let cap = 0;
    const files = await saved((d) => {
      const a = d.addAtom(100, 200), b = d.addAtom(140, 200);
      d.addBond(a.id, b.id);
      cap = d.addCaption({ x: 100, y: 260, runs: [{ text: '1a' }], justify: 'left', attach: { atoms: [a.id], side: 'below', gap: 6, shift: 0, role: 'label' } } as Omit<Caption, 'id'>).id;
    });
    expect(cap).toBeGreaterThan(0);
    // the structure's picture deleted in PowerPoint
    files[SLIDE2] = strToU8(strFromU8(files[SLIDE2]).replace(/<p:pic>[\s\S]*?<\/p:pic>/g, ''));
    const got = readPptx(zipSync(files)).slides[1].contents;
    expect(got.atoms).toHaveLength(0);
    const label = got.captions.find((c) => c.runs.some((r) => r.text === '1a'))!;
    expect(label).toBeTruthy();
    expect(label.attach?.atoms ?? []).toEqual([]);
    expect(label.attach).toBeUndefined();
  });

  it('takes no id from a design shape\'s or a connector\'s tag', async () => {
    const files = await saved((d) => {
      d.addShape({ kind: 'geo', geo: 'star5', x1: 100, y1: 100, x2: 180, y2: 180, color: '#000000' } as Omit<Shape, 'id'>);
      d.addArrow({ tail: { x: 300, y: 300 }, head: { x: 420, y: 300 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5, ppt: true } as never);
    });
    const planted = 424242;
    const geo = editTag(files, TAG.geo, (v) => { (v.s as Record<string, unknown>).id = planted; });
    const arrow = editTag(files, TAG.connector, (v) => { (v.a as Record<string, unknown>).id = planted + 1; });
    expect(geo).toBe(1);
    expect(arrow).toBe(1);
    const got = readPptx(zipSync(files)).slides[1].contents;
    expect(got.shapes.map((s) => s.id)).not.toContain(planted);
    expect(got.arrows.map((a) => a.id)).not.toContain(planted + 1);
    expect(got.shapes.some((s) => s.geo === 'star5')).toBe(true);
    expect(got.arrows).toHaveLength(1);
  });
});

describe('Compare Presentations with a PowerPoint file', () => {
  const HELPERS = '../src/deck/other-version';
  let other: typeof import('../src/deck/other-version');
  beforeAll(async () => { other = await import(/* @vite-ignore */ HELPERS); });

  it('brings a slide\'s references along when it is accepted, as an inserted slide too', async () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.addSlide('title-content');
    d.settings.refs = { list: [{ ...blankRef('article', 'r-a'), authors: ['Researcher, A.'], title: 'An example', journal: 'Example Journal', year: '2020', volume: '1', pages: '1' }] };
    d.slides[1].refs = ['r-a'];
    const bytes = await writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ layout: s.layout, doc: d.docOf(i), notes: s.notes, refs: s.refs })), settings: d.settings }, opts);
    const theirs = other.otherVersionOfFile(readPptx(bytes));
    expect(theirs.slides[1].refs).toEqual(['r-a']);
    const mine = Deck.blank(new Doc());
    mine.addSlide('title-content');
    mine.pasteSlides({ ...theirs.copySlides([1]), version: true }, false, 0);
    const brought = mine.slides[1];
    expect(brought.refs).toEqual(['r-a']);
    expect(mine.settings.refs?.list.map((r) => r.id)).toEqual(['r-a']);
  });
});

describe('a line break in PowerPoint text', () => {
  const para = (inner: string, pPr = '<a:pPr><a:spcBef><a:spcPts val="1200"/></a:spcBef><a:spcAft><a:spcPts val="600"/></a:spcAft></a:pPr>') => `<a:p>${pPr}${inner}</a:p>`;
  const run = (t: string) => `<a:r><a:rPr lang="en-US" sz="1800"/><a:t>${t}</a:t></a:r>`;
  // ECMA-376 Part 1, 21.1.2.2.1 (br): a line break inside a paragraph
  const textBox = (paras: string) => `<p:sp><p:nvSpPr><p:cNvPr id="4" name="TextBox 3"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xf(100, 100, 300, 100)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/>${paras}</p:txBody></p:sp>`;

  it('is a line of its paragraph, with no space of the paragraph\'s between the lines', () => {
    const got = readPptx(powerPointDeck(textBox(para(`${run('First')}<a:br><a:rPr lang="en-US" sz="1800"/></a:br>${run('Second')}`) + para(run('Next')))));
    const c = [...got.slides[0].contents.captions.values()][0];
    expect(c.runs.map((r) => r.text).join('')).toBe('First\nSecond\nNext');
    expect(c.paras!.map((p) => !!p.soft)).toEqual([false, true, false]);
    const laid = laidParas(c.paras!);
    // the space before the paragraph sits above its first line only, after it below its last
    expect(laid[0].spaceBefore).toBe(12);
    expect(laid[0].spaceAfter ?? 0).toBe(0);
    expect(laid[1].spaceBefore ?? 0).toBe(0);
    expect(laid[1].spaceAfter).toBe(6);
  });

  it('is written back as a line break in one paragraph, not as two paragraphs', async () => {
    const got = readPptx(powerPointDeck(textBox(para(`${run('First')}<a:br><a:rPr lang="en-US" sz="1800"/></a:br>${run('Second')}`) + para(run('Next')))));
    const doc = new Doc();
    doc.restoreContents(got.slides[0].contents);
    const files = unzipSync(await writePptx({ size: got.size, master: got.master, slides: [{ layout: got.slides[0].layout, doc, notes: '' }] } as DeckData, opts));
    const xml = strFromU8(files['ppt/slides/slide1.xml']);
    // two paragraphs (the second has one line), the first with its break
    expect((xml.match(/<a:p>/g) ?? []).length).toBe(2);
    expect(xml).toMatch(/<a:p>.*First.*<a:br>.*Second.*<\/a:p>/);
    // (and the space before and after is written once for it)
    expect((xml.match(/<a:spcBef>/g) ?? []).length).toBe(2);
    const back = [...readPptx(zipSync(files)).slides[0].contents.captions.values()][0];
    expect(back.runs.map((r) => r.text).join('')).toBe('First\nSecond\nNext');
    expect(back.paras!.map((p) => !!p.soft)).toEqual([false, true, false]);
  });
});

describe('motion paths on a canvas slide\'s later keyframe slides', () => {
  it('draws an object where its path left it, not back at its start', () => {
    const doc = new Doc();
    let id = 0;
    doc.edit('x', () => { id = doc.addCaption({ x: 100, y: 100, runs: [{ text: 'A' }], justify: 'left' }).id; });
    const keys: CanvasData['keys'] = [{ id: 1, x: 0, y: 0, zoom: 1 }, { id: 2, x: 480, y: 0, zoom: 1 }];
    // a path half a slide to the right (a motion path is in fractions of the slide: its a:animMotion path, ECMA-376 Part 1, 19.5.4)
    const path: Anim = { target: { kind: 'caption', id }, effect: 'path', start: 'click', dur: 1, delay: 0, path: 'M 0 0 L 0.5 0 E' } as Anim;
    const [move] = syncCamera([], keys);
    const master = Deck.blank(new Doc()).master;
    const out = splitCanvas({ id: 7, layout: 'blank', doc, notes: '', anims: [path, move], canvas: { keys } }, master, WIDE);
    expect(out).toHaveLength(2);
    // the first slide: where it starts
    expect([...out[0].doc.captions.values()].map((c) => Math.round(c.x))).toEqual([100]);
    // the second, a window from x 480: it went to 580 on the canvas, 100 in the window
    const later = [...out[1].doc.captions.values()];
    expect(later).toHaveLength(1);
    expect(later[0].x).toBeCloseTo(100, 3);
  });
});

describe('a theme of the person\'s own named like a former built-in one', () => {
  const PICK = '../src/ui/slide-templates';
  let pick: typeof import('../src/ui/slide-templates');
  beforeAll(async () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };
    Element.prototype.scrollIntoView ??= () => {};
    pick = await import(/* @vite-ignore */ PICK);
  });

  /** A deck whose master has this template name and no templateCustom (as saved before the file said), written and read. */
  async function legacy(name: string, custom: boolean | undefined) {
    const deck = Deck.blank(new Doc());
    deck.attach();
    const t = themeFromMaster(deck.master, name, 'mine-1');
    deck.setMaster({ ...applyTemplate(deck.master, t), templateCustom: custom });
    const bytes = await writePptx({ size: deck.size, master: deck.master, slides: deck.slides.map((s, i) => ({ layout: s.layout, doc: deck.docOf(i), notes: s.notes })) }, opts);
    return { got: readPptx(bytes), t, size: deck.size };
  }

  it('keeps the former name beside the current one for a file that does not say whether the theme is the person\'s own', async () => {
    const old = (await legacy('Oxford', undefined)).got.master;
    expect(old.template).toBe('Academic Navy');
    expect(old.formerTemplate).toBe('Oxford');
    // (a file that says it is built in, or the person's own: nothing to settle)
    expect((await legacy('Oxford', false)).got.master.formerTemplate).toBeUndefined();
    const own = (await legacy('Oxford', true)).got.master;
    expect(own.template).toBe('Oxford');
    expect(own.formerTemplate).toBeUndefined();
  });

  it('knows the former name for a person\'s own theme only when they have none of that name', () => {
    expect(templateName('Oxford', undefined, ['Oxford'])).toBe('Oxford');
    expect(templateName('Oxford', undefined, ['Other'])).toBe('Academic Navy');
    expect(templateName('Oxford')).toBe('Academic Navy');
    expect(templateName('Cambridge Blue', false, ['Cambridge Blue'])).toBe('Sage Green');
  });

  it.each([['Oxford', 'Oxford'], ['Cambridge Blue', 'Cambridge Blue']])('marks the person\'s own %s as the one in use in the Slide Templates window', async (name) => {
    const { got, t, size } = await legacy(name, undefined);
    const mark = async (mine: typeof t[]) => {
      const choice = pick.pickSlideTemplate(got.master, size, null, mine);
      const dialog = document.querySelector<HTMLDialogElement>('dialog.slide-templates')!;
      const marked = [...dialog.querySelectorAll('.tg-card.current strong')].map((e) => e.textContent);
      dialog.close();
      await choice;
      dialog.remove();
      return marked;
    };
    expect(await mark([t])).toEqual([`${name} (in use)`]);
    // (with no theme of the person's with that name, the built-in one it was renamed to)
    expect(await mark([])).toEqual([`${name === 'Oxford' ? 'Academic Navy' : 'Sage Green'} (in use)`]);
  });
});

describe('an equation beside text in a paragraph PowerPoint wrapped in mc:AlternateContent', () => {
  const eq = `<a14:m><m:oMathPara><m:oMath><m:r><a:rPr lang="en-US" sz="1800"/><m:t>x</m:t></m:r></m:oMath></m:oMathPara></a14:m>`;
  const textRun = (t: string) => `<a:r><a:rPr lang="en-US" sz="1800"/><a:t>${t}</a:t></a:r>`;
  const wrapped = `<mc:AlternateContent><mc:Choice Requires="a14"><a:p>${textRun('Result: ')}${eq}</a:p></mc:Choice><mc:Fallback><a:p>${textRun('Result: picture')}</a:p></mc:Fallback></mc:AlternateContent>`;
  const textBox = (body: string, rot = 0) => `<p:sp><p:nvSpPr><p:cNvPr id="4" name="TextBox 3"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xf(100, 100, 300, 40, rot ? ` rot="${rot * 60000}"` : '')}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/>${body}</p:txBody></p:sp>`;

  it('keeps the words beside the equation', () => {
    const got = readPptx(powerPointDeck(textBox(wrapped))).slides[0].contents;
    expect([...got.captions.values()].map((c) => c.runs.map((r) => r.text).join('').replace(/\s+/g, ''))).toContain('Result:');
    expect([...got.shapes.values()].filter((s) => s.math)).toHaveLength(1);
  });

  it('puts an equation beside text where the turned box shows it', () => {
    const plain = `<a:p>${textRun('Result: ')}${eq}</a:p>`;
    const mid = (rot: number) => {
      const s = [...readPptx(powerPointDeck(textBox(plain, rot))).slides[0].contents.shapes.values()].find((x) => x.math)!;
      return { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
    };
    const flat = mid(0), turned = mid(90);
    // the box's middle is (250, 120); its text, and the equation in it, turn about it (ECMA-376 Part 1, 20.1.7.6 xfrm)
    const want = turnAbout(flat, { x: 250, y: 120 }, 90);
    expect(turned.x).toBeCloseTo(want.x, 1);
    expect(turned.y).toBeCloseTo(want.y, 1);
    expect(Math.abs(turned.x - flat.x) + Math.abs(turned.y - flat.y)).toBeGreaterThan(20);
  });
});

describe('a video with an SVG poster', () => {
  it('is saved as a video, its poster drawn as a PNG', async () => {
    const svg = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"/>').toString('base64')}`;
    // (an MP4's ftyp box, ISO/IEC 14496-12 4.3)
    const mp4 = `data:video/mp4;base64,${Buffer.from(new Uint8Array([0, 0, 0, 8, 0x66, 0x74, 0x79, 0x70])).toString('base64')}`;
    const files = await saved((d) => { d.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 260, y2: 190, src: svg, px: { w: 40, h: 30 }, video: { src: mp4 } } as Omit<Shape, 'id'>); });
    const xml = strFromU8(files[SLIDE2]);
    expect(xml).toContain('videoFile');
    expect(Object.keys(files).some((k) => /^ppt\/media\/.*\.mp4$/.test(k))).toBe(true);
    // the poster is a PNG, with the SVG beside it as a picture's is (svgBlip), so it comes back as the SVG
    expect(xml).toContain('svgBlip');
    expect(Object.keys(files).some((k) => /^ppt\/media\/.*\.png$/.test(k))).toBe(true);
    const back = shapesOf(files).find((s) => s.video);
    expect(back?.video?.src.startsWith('data:video/mp4')).toBe(true);
    expect(back?.src?.startsWith('data:image/svg+xml')).toBe(true);
  });
});

describe('a wedge on a double bond', () => {
  it('does not warn that a flipped structure came in mirrored with a configuration', () => {
    // a structure picture flipped in PowerPoint whose drawing has a wedge on a double bond only (no stereo to mirror)
    const drawing = (order: number) => {
      const d = new Doc();
      d.edit('x', () => {
        const a = d.addAtom(100, 100), b = d.addAtom(140, 100), c = d.addAtom(160, 130);
        const w = d.addBond(a.id, b.id);
        d.updateBond(w.id, { order, display: 'wedge' });
        d.addBond(b.id, c.id);
      });
      return d;
    };
    const flipped = async (order: number) => {
      const host = new Doc();
      const deck = Deck.blank(host);
      deck.attach();
      deck.addSlide('blank');
      host.restoreContents(drawing(order).contents());
      const data: DeckData = { size: deck.size, master: deck.master, slides: deck.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: deck.docOf(i), notes: s.notes })) };
      const files = unzipSync(await writePptx(data, opts));
      // the structure's picture turned over in PowerPoint (a:xfrm flipH, ECMA-376 Part 1, 20.1.7.6)
      files[SLIDE2] = strToU8(strFromU8(files[SLIDE2]).replace(/(<p:pic>[\s\S]*?<a:xfrm)/, '$1 flipH="1"'));
      return readPptx(zipSync(files)).warnings;
    };
    const warned = (w: string[]) => w.some((x) => /came in mirrored/.test(x));
    return Promise.all([flipped(1), flipped(2)]).then(([single, double]) => {
      expect(warned(single)).toBe(true);
      expect(warned(double)).toBe(false);
    });
  });
});

describe('a deeply nested diagram outline', () => {
  it('is read without overflowing the stack', () => {
    // each line one level further in than the one above: a tree as deep as it has lines
    const depth = 12000;
    const lines: string[] = [];
    for (let i = 0; i < depth; i++) lines.push(`${'\t'.repeat(i)}item${i}`);
    const doc = new Doc();
    const frame = { kind: 'geo', geo: 'rect', id: 1, x1: 0, y1: 0, x2: 10, y2: 10, frame: { atoms: [], captions: [], arrows: [], shapes: [], padX: 0, padY: 0, fit: true }, diagram: { layout: 'blocks', text: lines.join('\n'), colours: 'accent', accent: '#336699', rounded: true, shadow: false, w: 400, h: 300 } } as unknown as Shape;
    expect(() => textFromShapes(doc, frame)).not.toThrow();
    expect(textFromShapes(doc, frame)).toBe(frame.diagram!.text);
  }, 120000);
});

describe('a numbered list that starts at 0', () => {
  it('is written from 1 (PowerPoint has no start below 1), said so, and keeps its 0 here', async () => {
    const notes: string[] = [];
    const files = await saved((d) => {
      d.addCaption({
        x: 100, y: 100, runs: [{ text: 'Zero\nOne' }], justify: 'left',
        paras: [{ list: 'number', startAt: 0 }, { list: 'number' }],
      } as Omit<Caption, 'id'>);
    }, {}, notes);
    const xml = strFromU8(files[SLIDE2]);
    // ECMA-376 Part 1, 21.1.2.4.1 (buAutoNum): startAt is from 1 to 32767
    expect(xml).toContain('<a:buAutoNum');
    expect(xml).not.toMatch(/startAt="(0|-\d+)"/);
    expect(notes.some((n) => /starts at 0/.test(n))).toBe(true);
    const c = [...readPptx(zipSync(files)).slides[1].contents.captions.values()].find((x) => x.runs.some((r) => r.text.includes('Zero')))!;
    expect(c.paras?.[0]?.startAt).toBe(0);
  });

  it('says nothing for a list that starts at 1', async () => {
    const notes: string[] = [];
    await saved((d) => { d.addCaption({ x: 100, y: 100, runs: [{ text: 'One\nTwo' }], justify: 'left', paras: [{ list: 'number' }, { list: 'number' }] } as Omit<Caption, 'id'>); }, {}, notes);
    expect(notes.some((n) => /starts at 0/.test(n))).toBe(false);
  });
});

describe('the command line\'s Office export of a picture with Picture Format settings', () => {
  it.each(['pptx', 'docx'] as const)('says a removed background was not worked in, in a %s file', async (format) => {
    const doc = new Doc();
    const src = `data:image/png;base64,${Buffer.from(PNG).toString('base64')}`;
    doc.bulk(() => doc.addShape({ kind: 'picture', x1: 20, y1: 30, x2: 100, y2: 80, src, px: { w: 40, h: 30 }, fx: { bg: { tol: 0.3 } } } as Omit<Shape, 'id'>));
    const written = await writeOffice({ name: 'Example', doc }, format);
    // (PowerPoint keeps the original photo with the settings; Word has no place for them and leaves a removed-background picture out)
    expect(written.notes?.join(' ')).toMatch(format === 'pptx' ? /Picture Format settings/ : /removed background/);
    expect(written.notes?.join(' ')).toMatch(format === 'pptx' ? /original photo/ : /left out of the Word file/);
    // (and a picture with none says nothing)
    const plain = new Doc();
    plain.bulk(() => plain.addShape({ kind: 'picture', x1: 20, y1: 30, x2: 100, y2: 80, src, px: { w: 40, h: 30 } } as Omit<Shape, 'id'>));
    expect((await writeOffice({ name: 'Example', doc: plain }, format)).notes?.join(' ') ?? '').not.toMatch(/Picture Format settings/);
  }, 60000);
});

// ---------------------------------------------------------------- fixes from the reviews of the batch

/** A deck of one extra slide (the second) made by `make`, with the animations `anims` gives, saved here. */
async function savedWith(make: (d: Doc) => void, anims: () => Anim[], extra: Partial<PptxOptions> = {}): Promise<Record<string, Uint8Array>> {
  const host = new Doc();
  const d = Deck.blank(host);
  d.attach();
  d.addSlide('blank');
  host.edit('make', () => make(host));
  const data: DeckData = { size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: d.docOf(i), notes: s.notes, ...(i === 1 ? { anims: anims() } : {}) })) };
  return unzipSync(await writePptx(data, { ...opts, ...extra }));
}

describe('animations of a paragraph with a line break', () => {
  // "A", a line after a line break "B" that goes in A's paragraph, then "C": two paragraphs in PowerPoint
  const para = [{}, { soft: true }, {}];
  const make = (d: Doc) => { d.addCaption({ x: 100, y: 100, runs: [{ text: 'A\nB\nC' }], justify: 'left', paras: para } as Omit<Caption, 'id'>); };

  it('plays the paragraph PowerPoint counts, not the one numbered here', async () => {
    let id = 0;
    const files = await savedWith((d) => { make(d); id = [...d.captions.values()][0].id; }, () => [{ target: { kind: 'caption', id, para: 2 }, effect: 'fade', start: 'click', dur: 0.5, delay: 0 } as Anim]);
    const xml = strFromU8(files[SLIDE2]);
    // C is PowerPoint's second paragraph (counted from 0: one)
    expect(xml).toContain('<p:pRg st="1" end="1"/>');
    expect(xml).not.toContain('<p:pRg st="2"');
    // (read back it is an animation of C alone, numbered as here again)
    const back = readPptx(zipSync(files)).slides[1].anims ?? [];
    expect(back).toHaveLength(1);
    expect(back[0].target.para).toBe(2);
    expect(back[0].byPara).toBeUndefined();
  });

  it('plays a paragraph at a time once for each paragraph PowerPoint has', async () => {
    let id = 0;
    const files = await savedWith((d) => { make(d); id = [...d.captions.values()][0].id; }, () => [{ target: { kind: 'caption', id }, effect: 'fade', start: 'click', dur: 0.5, delay: 0, byPara: true } as Anim]);
    const xml = strFromU8(files[SLIDE2]);
    expect([...xml.matchAll(/<p:pRg st="(\d+)" end="\d+"\/>/g)].map((m) => m[1]).filter((v, k, all) => all.indexOf(v) === k)).toEqual(['0', '1']);
    const back = readPptx(zipSync(files)).slides[1].anims ?? [];
    expect(back).toHaveLength(1);
    expect(back[0].byPara).toBe(true);
  });
});

describe('numbered lists and a line break', () => {
  const list = (n: number, extra: object = {}) => ({ list: 'number', ...extra, ...(n ? {} : {}) });

  it('numbers on after an item that has a line break, with no start of its own', async () => {
    // One (with a line after a line break), Two, Three: PowerPoint counts three items
    const files = await saved((d) => {
      d.addCaption({ x: 100, y: 100, runs: [{ text: 'One\nmore\nTwo\nThree' }], justify: 'left', paras: [list(1), list(1, { soft: true, cont: true }), list(1), list(1)] } as Omit<Caption, 'id'>);
    });
    const xml = strFromU8(files[SLIDE2]);
    expect((xml.match(/<a:br>/g) ?? []).length).toBe(1);
    expect((xml.match(/<a:buAutoNum/g) ?? []).length).toBe(3);
    expect(xml).not.toContain('startAt=');
  });

  it('holds a list start to a whole number from 1 to 32767', async () => {
    const at = async (startAt: number) => strFromU8((await saved((d) => { d.addCaption({ x: 100, y: 100, runs: [{ text: 'One\nTwo' }], justify: 'left', paras: [list(1, { startAt }), list(1)] } as Omit<Caption, 'id'>); }))[SLIDE2]);
    // ECMA-376 Part 1, 21.1.2.4.1 (buAutoNum startAt): ST_TextBulletStartAtNum, 1 to 32767
    expect(await at(40000)).toContain('startAt="32767"');
    expect(await at(40000)).not.toContain('startAt="40000"');
    expect(await at(7)).toContain('startAt="7"');
  });

  it('says a list starting below 1 is numbered from 1', async () => {
    const notes: string[] = [];
    await saved((d) => { d.addCaption({ x: 100, y: 100, runs: [{ text: 'One\nTwo' }], justify: 'left', paras: [list(1, { startAt: -3 }), list(1)] } as Omit<Caption, 'id'>); }, {}, notes);
    expect(notes.some((n) => /starts at 0/.test(n))).toBe(true);
  });
});

describe('group numbers from a file\'s tags', () => {
  const twoBoxes = async () => saved((d) => { d.addShape(box(50, { grp: 1 })); d.addShape(box(150, { grp: 1 })); });
  const withTwoNewGroups = (files: Record<string, Uint8Array>) => {
    const slide = strFromU8(files[SLIDE2]);
    // (after the saved group: read after it, they are numbered with its number there to be seen)
    const at = slide.indexOf('</p:spTree>');
    files[SLIDE2] = strToU8(slide.slice(0, at) + plainGroup(900, 400) + plainGroup(910, 700) + slide.slice(at));
  };
  const groupsOf = (files: Record<string, Uint8Array>) => {
    const got = shapesOf(files);
    return [(s: Shape) => s.x1 < 300, (s: Shape) => s.x1 >= 400 && s.x1 < 650, (s: Shape) => s.x1 >= 700].map((pick) => [...new Set(got.filter(pick).map((s) => s.grp))]);
  };

  it.each([[2 ** 30], [2 ** 40], [1e300], [1.5], [-4]])('does not take %s as a group\'s number', async (bad) => {
    const files = await twoBoxes();
    editTag(files, TAG.geo, (v) => { (v.s as Record<string, unknown>).grp = bad; });
    withTwoNewGroups(files);
    const groups = groupsOf(files);
    // three groups, each with a number of its own that is a whole number a tag can keep
    expect(groups.every((g) => g.length === 1 && Number.isInteger(g[0]) && g[0]! >= 1 && g[0]! < 2 ** 30)).toBe(true);
    expect(new Set(groups.map((g) => g[0])).size).toBe(3);
  });

  it('leaves a number out of a lone box\'s tag that is not a whole number a tag can keep', async () => {
    const files = await saved((d) => { d.addShape(box(50, { grp: 2 ** 31 })); });
    const got = shapesOf(files);
    expect(got).toHaveLength(1);
    expect(got[0].grp).toBeUndefined();
  });
});

describe('a deeply nested diagram outline in a PowerPoint file', () => {
  it('is opened and laid out (selecting, editing, fitting) without overflowing the stack', async () => {
    const files = await saved((d) => { d.bulk(() => { putDiagram(d, plainMeasure(d), newDiagram('org', 'A\n\tB'), { x: 100, y: 100 }); }); });
    const depth = 12000;
    const lines: string[] = [];
    for (let i = 0; i < depth; i++) lines.push(`${'\t'.repeat(i)}item${i}`);
    expect(editTag(files, TAG.diagram, (v) => { ((v.s as Record<string, unknown>).diagram as Record<string, unknown>).text = lines.join('\n'); })).toBe(1);
    const frame = shapesOf(files).find((s) => s.diagram)!;
    expect(frame.diagram!.text.split('\n')).toHaveLength(depth);
    for (const layout of ['org', 'tree-h', 'blocks', 'vertical-list']) {
      const d = { ...frame.diagram!, layout };
      expect(() => diagramParts(d), layout).not.toThrow();
      expect(() => diagramStructureLines(d), layout).not.toThrow();
    }
  }, 120000);

  it('holds an outline to the deepest a tree is made', () => {
    const lines = Array.from({ length: 200 }, (_, i) => `${'\t'.repeat(i)}item${i}`);
    let deepest = 0, items = 0;
    const walk = (list: ReturnType<typeof parseOutline>) => { for (const it of list) { items++; deepest = Math.max(deepest, it.depth); walk(it.kids); } };
    walk(parseOutline(lines.join('\n')));
    expect(deepest).toBe(MAX_OUTLINE_DEPTH - 1);
    expect(items).toBe(200);
  });
});

describe('the command line\'s note for a picture with settings Office works itself', () => {
  it.each(['pptx', 'docx'] as const)('says nothing about a brightness change in a PowerPoint file, and that it is not applied in a Word file (%s)', async (format) => {
    const doc = new Doc();
    const src = `data:image/png;base64,${Buffer.from(PNG).toString('base64')}`;
    doc.bulk(() => doc.addShape({ kind: 'picture', x1: 20, y1: 30, x2: 100, y2: 80, src, px: { w: 40, h: 30 }, fx: { bright: 0.3 } } as Omit<Shape, 'id'>));
    const notes = (await writeOffice({ name: 'Example', doc }, format)).notes?.join(' ') ?? '';
    // (PowerPoint shows it as Office's own; the picture in a Word file is drawn without Picture Format settings, which its note says)
    if (format === 'pptx') expect(notes).not.toMatch(/Picture Format settings/);
    else expect(notes).toMatch(/saved as the plain photo/);
  }, 60000);

  it('counts only the pictures with a removed background or sharpening', async () => {
    const doc = new Doc();
    const src = `data:image/png;base64,${Buffer.from(PNG).toString('base64')}`;
    const at = (fx: object) => doc.addShape({ kind: 'picture', x1: 20, y1: 30, x2: 100, y2: 80, src, px: { w: 40, h: 30 }, fx } as Omit<Shape, 'id'>);
    doc.bulk(() => { at({ bright: 0.3 }); at({ sharpen: 0.5 }); at({ bg: { tol: 0.3 } }); });
    const note = (await writeOffice({ name: 'Example', doc }, 'pptx')).notes?.join(' ') ?? '';
    expect(note).toMatch(/2 pictures have Picture Format settings/);
    expect(note).toMatch(/a removed background or sharpening/);
  }, 60000);
});

describe('a theme of the person\'s own named Oxford, saved again', () => {
  async function legacy(name: string, custom: boolean | undefined) {
    const deck = Deck.blank(new Doc());
    deck.attach();
    const t = themeFromMaster(deck.master, name, 'mine-1');
    deck.setMaster({ ...applyTemplate(deck.master, t), templateCustom: custom });
    return unzipSync(await writePptx({ size: deck.size, master: deck.master, slides: deck.slides.map((s, i) => ({ layout: s.layout, doc: deck.docOf(i), notes: s.notes })) }, opts));
  }
  const again = async (files: Record<string, Uint8Array>) => {
    const first = readPptx(zipSync(files));
    const doc = new Doc();
    return unzipSync(await writePptx({ size: first.size, master: first.master, slides: [{ layout: first.slides[0].layout, doc, notes: '' }] } as DeckData, opts));
  };

  it('keeps the name in the file, and the former name when it is opened and saved once more', async () => {
    const second = await again(await legacy('Oxford', undefined));
    expect(strFromU8(second['ppt/theme/theme1.xml'])).toContain('name="Oxford"');
    const master = readPptx(zipSync(second)).master;
    expect(master.template).toBe('Academic Navy');
    expect(master.formerTemplate).toBe('Oxford');
    // (and the built-in theme saved as it is keeps its own name)
    const built = await again(await legacy('Oxford', false));
    expect(strFromU8(built['ppt/theme/theme1.xml'])).toContain('name="Academic Navy"');
  });

  it.each([['Bogus'], [5], [{ a: 1 }], [['Oxford']]])('takes a former name of %j from a file only when it is a name that was renamed to the theme', async (bad) => {
    const files = await legacy('Academic Navy', undefined);
    editTag(files, TAG.master, (v) => { v.formerTemplate = bad; });
    expect(readPptx(zipSync(files)).master.formerTemplate).toBeUndefined();
    const ok = await legacy('Academic Navy', undefined);
    editTag(ok, TAG.master, (v) => { v.formerTemplate = 'Oxford'; });
    expect(readPptx(zipSync(ok)).master.formerTemplate).toBe('Oxford');
    // (not for a theme the file says is the person's own)
    const own = await legacy('Academic Navy', true);
    editTag(own, TAG.master, (v) => { v.formerTemplate = 'Oxford'; });
    expect(readPptx(zipSync(own)).master.formerTemplate).toBeUndefined();
  });
});

describe('a video\'s SVG poster drawn as a PNG', () => {
  it('is drawn no larger than a picture can be, whatever the box says', async () => {
    const svg = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"/>').toString('base64')}`;
    const mp4 = `data:video/mp4;base64,${Buffer.from(new Uint8Array([0, 0, 0, 8, 0x66, 0x74, 0x79, 0x70])).toString('base64')}`;
    const sizes: number[][] = [];
    await saved((d) => { d.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 20100, y2: 10100, src: svg, px: { w: 40, h: 30 }, video: { src: mp4 } } as Omit<Shape, 'id'>); }, {
      async svgToPng(_svg, w, h) { sizes.push([w, h]); return PNG; },
    });
    expect(sizes).toHaveLength(1);
    expect(Math.max(...sizes[0])).toBeLessThanOrEqual(4096);
    expect(Math.min(...sizes[0])).toBeGreaterThan(1000);
  });
});

describe('an equation beside text in a text box with text running down', () => {
  const eq = `<a14:m><m:oMathPara><m:oMath><m:r><a:rPr lang="en-US" sz="1800"/><m:t>x</m:t></m:r></m:oMath></m:oMathPara></a14:m>`;
  const run = (t: string) => `<a:r><a:rPr lang="en-US" sz="1800"/><a:t>${t}</a:t></a:r>`;
  const box = (vert: string, body: string) => `<p:sp><p:nvSpPr><p:cNvPr id="4" name="TextBox 3"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xf(100, 100, 40, 300)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr wrap="square" vert="${vert}"/><a:lstStyle/>${body}</p:txBody></p:sp>`;

  it('turns the equation a quarter with the text (vert is 90 degrees, ECMA-376 Part 1, 21.1.2.1.39)', () => {
    const body = `<a:p>${run('Result: ')}${eq}</a:p>`;
    const eqOf = (vert: string) => [...readPptx(powerPointDeck(box(vert, body))).slides[0].contents.shapes.values()].find((x) => x.math)!;
    const down = eqOf('vert'), up = eqOf('vert270');
    expect(down.rot).toBeCloseTo(90, 3);
    expect(up.rot).toBeCloseTo(-90, 3);
    // (in the box that holds the text: a tall one 40 wide, from 100 to 400 down)
    for (const e of [down, up]) {
      const mx = (e.x1 + e.x2) / 2, my = (e.y1 + e.y2) / 2;
      expect(mx).toBeGreaterThan(100 - 20);
      expect(mx).toBeLessThan(140 + 20);
      expect(my).toBeGreaterThan(100);
      expect(my).toBeLessThan(400);
    }
  });
});

describe('text in an mc:Fallback beside an equation', () => {
  const eq = `<a14:m><m:oMathPara><m:oMath><m:r><a:rPr lang="en-US" sz="1800"/><m:t>x</m:t></m:r></m:oMath></m:oMathPara></a14:m>`;
  const run = (t: string) => `<a:r><a:rPr lang="en-US" sz="1800"/><a:t>${t}</a:t></a:r>`;
  const box = (body: string) => `<p:sp><p:nvSpPr><p:cNvPr id="4" name="TextBox 3"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xf(100, 100, 300, 80)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/>${body}</p:txBody></p:sp>`;

  it('is counted when its Choice has no equation, and is only the Choice\'s again when it has', () => {
    // (a Choice for another feature, empty, with the words in its Fallback: they are the box's words)
    const words = `<mc:AlternateContent><mc:Choice Requires="p14"><a:p><a:endParaRPr lang="en-US"/></a:p></mc:Choice><mc:Fallback><a:p>${run('Beside')}</a:p></mc:Fallback></mc:AlternateContent>`;
    const got = readPptx(powerPointDeck(box(`<a:p>${eq}</a:p>${words}`))).slides[0].contents;
    expect([...got.captions.values()].some((c) => c.runs.some((r) => r.text.includes('Beside')))).toBe(true);
    expect([...got.shapes.values()].filter((x) => x.math)).toHaveLength(1);
  });
});

describe('references emptied when the things they name are gone', () => {
  const gone = () => undefined;
  it('drops an atom\'s ring, a ring fill\'s atoms, a bond\'s crossings and a step none of whose things is left', () => {
    expect(remapField('a', 'ringOf', [1, 2], gone, false)).toBeUndefined();
    expect(remapField('s', 'ring', [1, 2], gone, false)).toBeUndefined();
    expect(remapField('b', 'crossing', [3], gone, false)).toBeUndefined();
    const step = { reactants: ['a1'], products: ['a2'], above: [], below: [] };
    expect(remapField('r', 'step', step, gone, false)).toBeUndefined();
    // (with some of them there, those)
    expect(remapField('a', 'ringOf', [1, 2], (_k, id) => (id === 2 ? 9 : undefined), false)).toEqual([9]);
    expect(remapField('r', 'step', step, (_k, id) => (id === 2 ? 9 : undefined), false)).toMatchObject({ reactants: [], products: ['a9'] });
  });

  it('drops a tied caption\'s tie when a drawing is merged without the structure it was tied to (ole-kept)', () => {
    const src = new Doc();
    src.edit('x', () => { src.addCaption({ x: 10, y: 10, runs: [{ text: '1a' }], justify: 'left', attach: { atoms: [999], side: 'below', gap: 6, shift: 0, role: 'label' } } as Omit<Caption, 'id'>); });
    const doc = new Doc();
    doc.edit('x', () => { mergeDrawing(doc, src, (p) => p); });
    const c = [...doc.captions.values()][0];
    expect(c.runs[0].text).toBe('1a');
    expect(c.attach).toBeUndefined();
  });
});

describe('motion paths on a zoomed keyframe', () => {
  const master = () => Deck.blank(new Doc()).master;

  it('goes as far on the canvas as the show\'s path does, on a slide that shows twice the canvas', () => {
    const doc = new Doc();
    let id = 0;
    doc.edit('x', () => { id = doc.addCaption({ x: 100, y: 100, runs: [{ text: 'A' }], justify: 'left' }).id; });
    // the second keyframe shows twice as much of the canvas (zoom 2); the third, back at zoom 1, from x 480
    const keys: CanvasData['keys'] = [{ id: 1, x: 0, y: 0, zoom: 1 }, { id: 2, x: 0, y: 0, zoom: 2 }, { id: 3, x: 480, y: 0, zoom: 1 }];
    // a path half a slide to the right (a:animMotion path: fractions of the slide, ECMA-376 Part 1, 19.5.4), played at the second keyframe
    const path: Anim = { target: { kind: 'caption', id }, effect: 'path', start: 'click', dur: 1, delay: 0, path: 'M 0 0 L 0.5 0 E' } as Anim;
    const [m1, m2] = syncCamera([], keys);
    const out = splitCanvas({ id: 7, layout: 'blank', doc, notes: '', anims: [m1, path, m2], canvas: { keys } }, master(), WIDE);
    const paths = out.flatMap((s) => (s.anims ?? []).filter((a) => a.effect === 'path'));
    expect(paths).toHaveLength(1);
    // a slide showing twice the canvas: half the fraction goes as far on the canvas (the show moves 0.5 of the 960 pt canvas, 480 pt)
    expect(paths[0].path).toBe('M 0 0 L 0.25 0 E');
    // and the keyframe after it shows it 480 pt on, as the show does (580 on the canvas, 100 in the window from 480)
    const last = out[out.length - 1];
    const cap = [...last.doc.captions.values()];
    expect(cap).toHaveLength(1);
    expect(cap[0].x).toBeCloseTo(100, 3);
  });

  it('leaves a path on a slide at zoom 1 as it is', () => {
    const doc = new Doc();
    let id = 0;
    doc.edit('x', () => { id = doc.addCaption({ x: 100, y: 100, runs: [{ text: 'A' }], justify: 'left' }).id; });
    const keys: CanvasData['keys'] = [{ id: 1, x: 0, y: 0, zoom: 1 }, { id: 2, x: 480, y: 0, zoom: 1 }];
    const path: Anim = { target: { kind: 'caption', id }, effect: 'path', start: 'click', dur: 1, delay: 0, path: 'M 0 0 L 0.5 0 E' } as Anim;
    const [move] = syncCamera([], keys);
    const out = splitCanvas({ id: 7, layout: 'blank', doc, notes: '', anims: [path, move], canvas: { keys } }, master(), WIDE);
    expect(out.flatMap((s) => (s.anims ?? []).filter((a) => a.effect === 'path')).map((a) => a.path)).toEqual(['M 0 0 L 0.5 0 E']);
  });
});

describe('a caption tied to a structure and a motion path', () => {
  const run = (animate: 'structure' | 'caption') => {
    const doc = new Doc();
    let atom = 0, cap = 0;
    doc.edit('x', () => {
      const a = doc.addAtom(100, 100), b = doc.addAtom(140, 100);
      doc.addBond(a.id, b.id);
      atom = a.id;
      cap = doc.addCaption({ x: 100, y: 140, runs: [{ text: '1a' }], justify: 'left', attach: { atoms: [a.id], side: 'below', gap: 6, shift: 0, role: 'label' } } as Omit<Caption, 'id'>).id;
    });
    const keys: CanvasData['keys'] = [{ id: 1, x: 0, y: 0, zoom: 1 }, { id: 2, x: 0, y: 0, zoom: 1 }];
    const target = animate === 'structure' ? { kind: 'atom' as const, id: atom } : { kind: 'caption' as const, id: cap };
    const path: Anim = { target, effect: 'path', start: 'click', dur: 1, delay: 0, path: 'M 0 0 L 0.1 0 E' } as Anim;
    const [move] = syncCamera([], keys);
    const out = splitCanvas({ id: 7, layout: 'blank', doc, notes: '', anims: [path, move], canvas: { keys } }, Deck.blank(new Doc()).master, WIDE);
    const later = out[out.length - 1].doc;
    return { x: later.atoms.get(atom)!.x, cx: later.captions.get(cap)!.x };
  };

  // 0.1 of the 960 pt canvas is 96 pt; the show moves only what the path is on (playback.ts), and so does the slide after it
  it('moves the structure once, and leaves the caption, which the show does not move either', () => {
    const r = run('structure');
    expect(r.x).toBeCloseTo(196, 3);
    expect(r.cx).toBeCloseTo(100, 3);
  });

  it('moves the caption once when the path is on it', () => {
    const r = run('caption');
    expect(r.x).toBeCloseTo(100, 3);
    expect(r.cx).toBeCloseTo(196, 3);
  });
});
