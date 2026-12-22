// @vitest-environment jsdom
//
// Opened PowerPoint files keep their own slide master, layouts and text places (coordinators
// #1575, L4-01, 02, 09, 10, 11): the layouts' and master's title and text boxes, margins,
// alignment and looks are read, used by new slides, Slide Master view and templates, and saved
// back where they were. The files are made here.

import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { Doc, applyBase, type Caption } from '../src/model';
import { Deck, decorShapes, layoutDef, placeholderRect, phFmt, textStyles, type LayoutId } from '../src/deck/deck';
import { MASTER_PAGE } from '../src/deck/master-view';
import { SLIDE_TEMPLATES, applyTemplate } from '../src/deck/templates';
import { layoutText, PPT_SINGLE } from '../src/text/layout';
import { arialMeasure, writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { Package, NS, REL } from '../src/io/ooxml';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
const X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;
type Box = [number, number, number, number];
/** A placeholder: `at` its place in EMU (none: its layout's or master's). */
const ph = (id: number, p: string, at: Box | null, text = 'Prompt', o: { body?: string; lst?: string } = {}) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Placeholder ${id}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>${p}</p:nvPr></p:nvSpPr>` +
  `<p:spPr>${at ? `<a:xfrm><a:off x="${at[0]}" y="${at[1]}"/><a:ext cx="${at[2]}" cy="${at[3]}"/></a:xfrm>` : ''}</p:spPr>` +
  `<p:txBody>${o.body ?? '<a:bodyPr/>'}<a:lstStyle>${o.lst ?? ''}</a:lstStyle>${text.split('\n').map((t) => `<a:p><a:r><a:rPr lang="en-US"/><a:t>${t}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sp>`;
const TITLE = '<p:ph type="title"/>', BODY = '<p:ph type="body" idx="1"/>';

interface MasterSpec { title: Box; body: Box; algn: string; anchor: string; layouts: { type?: string; name: string; xml: string }[] }
// the places PowerPoint's 4:3 Office Theme gives its title and text
const M_TITLE: Box = [457200, 274638, 8229600, 1143000], M_BODY: Box = [457200, 1600200, 8229600, 4525963];
const HALF_L: Box = [457200, 1600200, 4038600, 4525963], HALF_R: Box = [4648200, 1600200, 4038600, 4525963];
const OFFICE: MasterSpec = {
  title: M_TITLE, body: M_BODY, algn: 'ctr', anchor: 'ctr',
  layouts: [
    { type: 'title', name: 'Title Slide', xml: ph(2, '<p:ph type="ctrTitle"/>', [685800, 2130425, 7772400, 1470025]) + ph(3, '<p:ph type="subTitle" idx="1"/>', [1371600, 3886200, 6400800, 1752600], 'Prompt', { lst: '<a:lvl1pPr marL="0" indent="0" algn="ctr"><a:buNone/><a:defRPr><a:solidFill><a:srgbClr val="898989"/></a:solidFill></a:defRPr></a:lvl1pPr>' }) },
    { type: 'obj', name: 'Title and Content', xml: ph(2, TITLE, null) + ph(3, '<p:ph idx="1"/>', null) },
    { type: 'twoObj', name: 'Two Content', xml: ph(2, TITLE, null) + ph(3, '<p:ph sz="half" idx="1"/>', HALF_L) + ph(4, '<p:ph sz="half" idx="2"/>', HALF_R) },
    { type: 'titleOnly', name: 'Title Only', xml: ph(2, TITLE, null) },
    { type: 'blank', name: 'Blank', xml: '' },
    { type: 'secHead', name: 'Section Header', xml: ph(2, TITLE, [722313, 4406900, 7772400, 1362075], 'Prompt', { body: '<a:bodyPr anchor="t"/>', lst: '<a:lvl1pPr algn="l"><a:defRPr sz="4000" b="1" cap="all"/></a:lvl1pPr>' }) + ph(3, BODY, [722313, 2906713, 7772400, 1500187], 'Prompt', { body: '<a:bodyPr anchor="b"/>' }) },
  ],
};

/** A presentation as PowerPoint saves one; each slide names its master and layout by number. */
function file(slides: { master?: number; layout: number; xml: string }[], masters: MasterSpec[] = [OFFICE]): Uint8Array {
  const pkg = new Package();
  pkg.relate('', REL.officeDocument, 'ppt/presentation.xml');
  const P = 'ppt/presentation.xml';
  const mRels = masters.map((_, i) => pkg.relate(P, REL.slideMaster, `slideMasters/slideMaster${i + 1}.xml`));
  const sRels = slides.map((_, i) => pkg.relate(P, REL.slide, `slides/slide${i + 1}.xml`));
  pkg.add(P, `${H}<p:presentation ${X}><p:sldMasterIdLst>${mRels.map((r, i) => `<p:sldMasterId id="${2147483648 + i * 100}" r:id="${r}"/>`).join('')}</p:sldMasterIdLst><p:sldIdLst>${sRels.map((r, i) => `<p:sldId id="${256 + i}" r:id="${r}"/>`).join('')}</p:sldIdLst><p:sldSz cx="9144000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`, ct('presentationml.presentation.main'));
  let n = 0;
  const place: string[][] = [];
  masters.forEach((m, i) => {
    const part = `ppt/slideMasters/slideMaster${i + 1}.xml`;
    pkg.relate(part, REL.theme, `../theme/theme${i + 1}.xml`);
    pkg.add(`ppt/theme/theme${i + 1}.xml`, `${H}<a:theme xmlns:a="${NS.a}" name="Office Theme"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2></a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Arial"/></a:majorFont><a:minorFont><a:latin typeface="Arial"/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"/></a:themeElements></a:theme>`, ct('theme'));
    const names = m.layouts.map(() => `slideLayout${++n}.xml`);
    place.push(names);
    const rels = names.map((x) => pkg.relate(part, REL.slideLayout, `../slideLayouts/${x}`));
    pkg.add(part, `${H}<p:sldMaster ${X}><p:cSld><p:spTree>${GRP}` +
      ph(2, TITLE, m.title, 'Prompt', { body: `<a:bodyPr lIns="91440" tIns="45720" rIns="91440" bIns="45720" anchor="${m.anchor}"><a:normAutofit/></a:bodyPr>` }) + ph(3, BODY, m.body, 'Prompt', { body: '<a:bodyPr><a:normAutofit/></a:bodyPr>' }) +
      `</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>` +
      `<p:sldLayoutIdLst>${rels.map((r, k) => `<p:sldLayoutId id="${2147483649 + i * 100 + k}" r:id="${r}"/>`).join('')}</p:sldLayoutIdLst>` +
      `<p:txStyles><p:titleStyle><a:lvl1pPr algn="${m.algn}"><a:spcBef><a:spcPct val="0"/></a:spcBef><a:buNone/><a:defRPr sz="4400"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill></a:defRPr></a:lvl1pPr></p:titleStyle>` +
      `<p:bodyStyle><a:lvl1pPr marL="342900" indent="-342900" algn="l"><a:spcBef><a:spcPct val="20000"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="&#8226;"/><a:defRPr sz="3200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill></a:defRPr></a:lvl1pPr></p:bodyStyle><p:otherStyle/></p:txStyles></p:sldMaster>`, ct('presentationml.slideMaster'));
    m.layouts.forEach((l, k) => {
      pkg.relate(`ppt/slideLayouts/${names[k]}`, REL.slideMaster, `../slideMasters/slideMaster${i + 1}.xml`);
      pkg.add(`ppt/slideLayouts/${names[k]}`, `${H}<p:sldLayout ${X}${l.type ? ` type="${l.type}"` : ''} preserve="1"><p:cSld name="${l.name}"><p:spTree>${GRP}${l.xml}</p:spTree></p:cSld></p:sldLayout>`, ct('presentationml.slideLayout'));
    });
  });
  slides.forEach((s, i) => {
    pkg.relate(`ppt/slides/slide${i + 1}.xml`, REL.slideLayout, `../slideLayouts/${place[s.master ?? 0][s.layout]}`);
    pkg.add(`ppt/slides/slide${i + 1}.xml`, `${H}<p:sld ${X}><p:cSld><p:spTree>${GRP}${s.xml}</p:spTree></p:cSld></p:sld>`, ct('presentationml.slide'));
  });
  return pkg.build();
}

const LONG = 'A Rather Longer Title About Conversion and Water Removal in Esters';
const content = (title: string, at: Box | null = null) => ({ layout: 1, xml: ph(2, TITLE, at, title) + ph(3, '<p:ph idx="1"/>', null, 'Mix the acid\nHeat at reflux') });
const MOVED: Box = [914400, 4572000, 5486400, 914400];
const usual = () => file([
  { layout: 0, xml: ph(2, '<p:ph type="ctrTitle"/>', null, 'Esterification') + ph(3, '<p:ph type="subTitle" idx="1"/>', null, 'Researcher') },
  content('Water Removal'), content(LONG), content('Moved Title', MOVED),
  { layout: 2, xml: ph(2, TITLE, null, 'Comparison') + ph(3, '<p:ph sz="half" idx="1"/>', null, 'Left') + ph(4, '<p:ph sz="half" idx="2"/>', null, 'Right') },
]);

function open(bytes: Uint8Array): Deck {
  const got = readPptx(bytes);
  const d = new Deck(new Doc());
  d.load(got.slides.map((s) => d.makeSlide(s.layout, s.contents, s.notes, s, got.master)), got.size, got.master, got.sections, got.settings);
  d.attach();
  return d;
}
const save = (d: Deck) => writePptx({ size: d.size, master: d.master, settings: d.settings, slides: d.slides.map((s, i) => ({ id: s.id, layout: s.layout, doc: d.docOf(i), notes: s.notes })) }, opts);
const cap = (d: Deck, i: number, kind: Caption['ph'], k = 0) => [...d.docOf(i).captions.values()].filter((c) => c.ph === kind).sort((a, b) => a.x - b.x)[k];
/** Where every slide's title and text is, how wide, and lined up which way, to a hundredth of a point. */
const places = (d: Deck) => d.slides.map((_, i) => [...d.docOf(i).captions.values()].map((c) => [c.ph, c.x.toFixed(2), c.y.toFixed(2), c.wrap?.toFixed(2), c.boxH?.toFixed(2), c.justify]));
const rectOf = (d: Deck, i: number, kind: Caption['ph'], k = 0) => { const c = cap(d, i, kind, k); return placeholderRect(c, textStyles(d.master, d.slides[i].layout)[c.ph!]); };
/** The title and text boxes on a saved file's master (none named) or layout: kind, place, anchor and left margin. */
function saved(bytes: Uint8Array, layout?: string): (string | null)[][] {
  const files = unzipSync(bytes);
  const xml = Object.entries(files).filter(([n]) => (layout ? /slideLayouts\/[^/]+\.xml$/ : /slideMasters\/[^/]+\.xml$/).test(n)).map(([, b]) => strFromU8(b)).find((x) => !layout || x.includes(`<p:cSld name="${layout}"`))!;
  return [...new DOMParser().parseFromString(xml, 'application/xml').getElementsByTagNameNS(NS.p, 'sp')].map((sp) => {
    const p = sp.getElementsByTagNameNS(NS.p, 'ph')[0], off = sp.getElementsByTagNameNS(NS.a, 'off')[0], ext = sp.getElementsByTagNameNS(NS.a, 'ext')[0], b = sp.getElementsByTagNameNS(NS.a, 'bodyPr')[0];
    return [p?.getAttribute('type') ?? 'obj', `${off?.getAttribute('x')},${off?.getAttribute('y')},${ext?.getAttribute('cx')},${ext?.getAttribute('cy')}`, b?.getAttribute('anchor') ?? null, b?.getAttribute('lIns') ?? null];
  }).filter((x) => !['dt', 'ftr', 'sldNum'].includes(x[0]!));
}
/** Text typed in place of a box's, in its look. */
const type = (d: Deck, c: Caption, text: string) => d.host.edit('Edit Text', () => d.host.updateCaption(c.id, { runs: [{ ...c.runs[0], text }] }));
const STEEL = SLIDE_TEMPLATES.find((t) => t.name === 'Steel Band')!;

/** Italic on the master's title, as its panel sets it, and Close Master View. */
function italicTitles(d: Deck): void {
  d.openMasterView(MASTER_PAGE);
  const c = [...d.host.captions.values()].find((x) => x.ph === 'title')!;
  d.host.edit('Italic', () => d.host.updateCaption(c.id, { runs: c.runs.map((r) => ({ ...r, italic: true })) }));
  d.closeMasterView();
}

describe('the slide master of an opened PowerPoint file', () => {
  it('changing the master title to italic moves no slide\'s title or text', () => {
    const d = open(usual());
    const was = places(d);
    italicTitles(d);
    expect(textStyles(d.master, 'title-content').title.italic).toBe(true);
    expect(places(d)).toEqual(was);
    expect(cap(d, 1, 'title').justify).toBe('center');
    d.undo();
    expect(textStyles(d.master, 'title-content').title.italic).toBeFalsy();
    expect(places(d)).toEqual(was);
    d.redo();
    expect(places(d)).toEqual(was);
  });

  it('slides of a second master keep their own places when the first is changed', () => {
    const OTHER: MasterSpec = { ...OFFICE, title: [457200, 5486400, 8229600, 914400], body: [457200, 457200, 8229600, 4572000], algn: 'r', anchor: 'b' };
    const d = open(file([content('First'), { ...content('Second'), master: 1 }, content('Third')], [OFFICE, OTHER]));
    const was = places(d);
    expect(d.slides[1].layout).not.toBe(d.slides[0].layout);
    italicTitles(d);
    expect(places(d)).toEqual(was);
    expect(cap(d, 1, 'title').justify).toBe('right');
  });

  it('moving the master\'s title box moves the titles that stand in it, and no others', () => {
    const d = open(usual());
    const was = places(d);
    d.openMasterView(MASTER_PAGE);
    const c = [...d.host.captions.values()].find((x) => x.ph === 'title')!;
    d.host.edit('Move', () => d.host.updateCaption(c.id, { y: c.y + 20 }));
    d.closeMasterView();
    expect(cap(d, 1, 'title').y - Number(was[1][0][2])).toBeCloseTo(20, 1);
    expect(places(d)[3][0]).toEqual(was[3][0]); // moved on the slide
    expect(places(d)[0]).toEqual(was[0]); // the title slide's layout has a box of its own
    expect(places(d)[1][1]).toEqual(was[1][1]);
  });

  it('opening and closing Slide Master view changes nothing', () => {
    const d = open(usual());
    const was = structuredClone(d.master), at = places(d);
    d.openMasterView();
    d.closeMasterView();
    expect(d.master).toEqual(was);
    expect(places(d)).toEqual(at);
  });
});

describe('new slides and saving in an opened PowerPoint file', () => {
  it('a new slide has its title and text where the file\'s layout has them', () => {
    const d = open(usual());
    d.go(1);
    d.addSlide('title-content');
    const i = d.index;
    type(d, cap(d, i, 'title'), 'Water Removal');
    const [a, b] = [cap(d, i, 'title'), cap(d, 1, 'title')];
    expect([a.x, a.y, a.wrap, a.boxH].map((v) => v!.toFixed(2))).toEqual([b.x, b.y, b.wrap, b.boxH].map((v) => v!.toFixed(2)));
    expect(a.justify).toBe('center');
    // (EMU to points: 12700 to one, ECMA-376 Part 1, 20.1.10.16)
    const r = rectOf(d, i, 'body');
    [r.x1, r.y1, r.x2, r.y2].forEach((v, k) => expect(v).toBeCloseTo([457200, 1600200, 8686800, 6126163][k] / 12700, 2));
  });

  it('saving keeps the master\'s and layouts\' boxes, anchors and margins to the EMU, and again after reopening', async () => {
    const one = await save(open(usual()));
    for (const bytes of [one, await save(open(one))]) {
      expect(saved(bytes)).toEqual([['title', M_TITLE.join(), 'ctr', '91440'], ['body', M_BODY.join(), 't', '91440']]);
      expect(saved(bytes, 'Title Slide')).toEqual([['ctrTitle', '685800,2130425,7772400,1470025', 'ctr', '91440'], ['subTitle', '1371600,3886200,6400800,1752600', 't', '91440']]);
      expect(saved(bytes, 'Two Content').map((x) => x[1])).toEqual([M_TITLE.join(), HALF_L.join(), HALF_R.join()]);
      expect(saved(bytes, 'Section Header').map((x) => [x[1], x[2]])).toEqual([['722313,4406900,7772400,1362075', 't'], ['722313,2906713,7772400,1500187', 'b']]);
    }
  });

  it('a file without one of the usual layouts gets its title and text from the master\'s boxes', () => {
    const d = open(file([{ layout: 0, xml: ph(2, TITLE, null, 'Only') }], [{ ...OFFICE, layouts: [OFFICE.layouts[3]] }]));
    d.addSlide('title-content');
    const r = rectOf(d, d.index, 'body');
    expect([r.x1, r.y1]).toEqual([expect.closeTo(36, 2), expect.closeTo(126, 2)]);
    const two = layoutDef(d.master, 'two-content').boxes;
    expect(two[1].x + two[1].w).toBeLessThan(two[2].x);
    expect(two[2].x + two[2].w).toBeCloseTo((457200 + 8229600) / 9144000, 5);
  });

  it('Change Layout puts the title and text in the file\'s boxes for that layout', () => {
    const d = open(usual());
    d.setLayout('two-content', 1);
    const [l, r] = [rectOf(d, 1, 'body', 0), rectOf(d, 1, 'body', 1)];
    expect(l.x2).toBeCloseTo((457200 + 4038600) / 12700, 2);
    expect(r.x1).toBeCloseTo(4648200 / 12700, 2);
    const id = d.master.layouts!.find((x) => x.name === 'Section Header')!.id as LayoutId;
    expect(phFmt(d.master, id, 'title')).toMatchObject({ size: 40, bold: true });
  });

  it('a presentation made and saved here opens with nothing of a PowerPoint file\'s', async () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.addSlide('title-content');
    type(d, cap(d, d.index, 'title'), LONG);
    const was = places(d), back = open(await save(d));
    expect(places(back)).toEqual(was);
    expect(back.master.layouts).toBeUndefined();
    expect([...back.docOf(1).captions.values()].some((c) => 'inBox' in c)).toBe(false);
  });
});

/** The band behind a slide's title, and whether the title's text is inside it. */
function onBand(d: Deck, i: number): boolean {
  const band = decorShapes(d.size, d.master, d.slides[i].layout)[0] as { y1: number; y2: number };
  const c = cap(d, i, 'title'), base = textStyles(d.master, d.slides[i].layout).title;
  const lay = layoutText({ ...c, runs: applyBase(c.runs, base), single: PPT_SINGLE }, base.size!, arialMeasure);
  return c.y + lay.box.y1 >= band.y1 - 0.5 && c.y + lay.box.y2 <= band.y2 + 0.5;
}

describe('a design template with a band behind the titles', () => {
  it('puts every title of an opened file on the band, and undo puts them back', () => {
    const d = open(usual());
    const was = places(d);
    d.setMaster(applyTemplate(d.master, STEEL));
    for (let i = 0; i < d.slides.length; i++) expect(onBand(d, i), `slide ${i + 1}`).toBe(true);
    // (the subtitle takes the template's color, not the file's gray)
    expect(textStyles(d.master, 'title').subtitle.color).toBe(d.master.titleSlide?.textColor ?? d.master.textColor);
    d.undo();
    expect(places(d)).toEqual(was);
    expect([...d.docOf(1).captions.values()].some((c) => c.fit)).toBe(false);
  });

  it('a long title is made smaller to stay on the band, and is saved so', async () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.setMaster(applyTemplate(d.master, STEEL));
    d.addSlide('title-content');
    type(d, cap(d, d.index, 'title'), `${LONG} and Other Things`);
    expect(onBand(d, d.index)).toBe(true);
    const slide = strFromU8(unzipSync(await save(d))[`ppt/slides/slide${d.index + 1}.xml`]);
    expect(slide).toMatch(/<a:normAutofit fontScale="\d+"\/>/);
    // back at its own size without the band
    d.setMaster(applyTemplate(d.master, SLIDE_TEMPLATES.find((t) => t.decor !== 'title-band')!));
    expect(cap(d, d.index, 'title').fit).toBeUndefined();
  });

  it('a long title pasted from a deck without the band is made smaller on it, and one elsewhere is moved onto it', () => {
    const plain = Deck.blank(new Doc());
    plain.attach();
    plain.addSlide('title-content');
    type(plain, cap(plain, plain.index, 'title'), `${LONG} and Other Things`);
    const first = plain.index;
    plain.addSlide('title-content');
    type(plain, cap(plain, plain.index, 'title'), 'Moved');
    const low = cap(plain, plain.index, 'title');
    plain.host.edit('Move', () => plain.host.updateCaption(low.id, { y: low.y + 200 }));
    const d = Deck.blank(new Doc());
    d.attach();
    d.setMaster(applyTemplate(d.master, STEEL));
    d.pasteSlides(plain.copySlides([first, first + 1]), false, 0);
    expect(d.slides).toHaveLength(3);
    for (const i of [1, 2]) {
      expect(cap(d, i, 'title').fit).toBe('shrink');
      expect(onBand(d, i)).toBe(true);
    }
    // and off the band again it is its own size
    const back = Deck.blank(new Doc());
    back.attach();
    back.pasteSlides(d.copySlides([1]), false, 0);
    expect(cap(back, back.index, 'title').fit).toBeUndefined();
  });
});

describe('text in a PowerPoint shape that opens as a box', () => {
  const cube = (anchor: string) => file([{ layout: 4, xml: `<p:sp><p:nvSpPr><p:cNvPr id="5" name="Cube 4"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="2540000" y="2540000"/><a:ext cx="2540000" cy="2540000"/></a:xfrm><a:prstGeom prst="cube"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="4472C4"/></a:solidFill></p:spPr><p:txBody><a:bodyPr anchor="${anchor}"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1800"/><a:t>Reflux</a:t></a:r></a:p></p:txBody></p:sp>` }]);
  const LINES = 'A long sentence about mixing the acid with the alcohol and heating at reflux until no more water comes over';
  /** Where the text's top and bottom are in PowerPoint, whose lines reach 0.905 of the size above the baseline (Arial's ascent, its hhea table), not 0.8. */
  const ends = (c: Caption) => { const b = layoutText({ ...c, single: PPT_SINGLE }, 18, arialMeasure).box; const up = 0.105 * 18; return [c.y + b.y1 - up, c.y + b.y2 - up]; };

  it('longer text stays in the middle of the box, and the box is saved where it was', async () => {
    const d = open(cube('ctr'));
    const c = [...d.host.captions.values()][0];
    type(d, c, LINES);
    const [top, bottom] = ends(d.host.captions.get(c.id)!);
    expect(bottom - top).toBeGreaterThan(60);
    expect((top + bottom) / 2).toBeCloseTo(300, 0); // the box: 200 pt to 400 pt down
    const slide = strFromU8(unzipSync(await save(d))['ppt/slides/slide1.xml']);
    expect(slide).toMatch(/<a:off x="2540000" y="2540000"\/><a:ext cx="2540000" cy="2540000"\/><\/a:xfrm>.*anchor="ctr"/);
    d.host.undo();
    expect(d.host.captions.get(c.id)).toEqual(c);
  });

  it('text at the bottom of its box grows upward', () => {
    const d = open(cube('b'));
    const c = [...d.host.captions.values()][0];
    const was = ends(c)[1];
    type(d, c, LINES);
    expect(ends(d.host.captions.get(c.id)!)[1]).toBeCloseTo(was, 1);
  });
});

describe('text placed otherwise on a slide, and layouts in the file\'s own order', () => {
  // PowerPoint's Content with Caption: the content on the right comes before the caption on the left
  const CAPTION_LEFT: Box = [457200, 1435100, 3008313, 4691063], CONTENT_RIGHT: Box = [3575050, 273050, 5111750, 5853113];
  const rightFirst: MasterSpec = { ...OFFICE, layouts: [...OFFICE.layouts, { type: 'objTx', name: 'Content with Caption', xml: ph(2, TITLE, [457200, 273050, 3008313, 1162050]) + ph(3, '<p:ph idx="1"/>', CONTENT_RIGHT) + ph(4, '<p:ph type="body" sz="half" idx="2"/>', CAPTION_LEFT) }] };
  const captioned = () => open(file([{ layout: 6, xml: ph(2, TITLE, null, 'Yield') + ph(3, '<p:ph idx="1"/>', null, 'Content') + ph(4, '<p:ph type="body" sz="half" idx="2"/>', null, 'Caption') }], [rightFirst]));
  const own = () => open(file([content('Plain'), { layout: 1, xml: ph(2, TITLE, null, 'Own Title', { body: '<a:bodyPr anchor="b"/>' }) + ph(3, '<p:ph idx="1"/>', null, 'Own text', { body: '<a:bodyPr anchor="ctr" lIns="182880"/>' }) }]));
  const inBox = (d: Deck, i: number) => (['title', 'body'] as const).map((k) => [cap(d, i, k).inBox?.anchor, cap(d, i, k).inBox?.l.toFixed(1)]);

  it('Slide Master view leaves the columns of a layout whose right one comes first', () => {
    const d = captioned();
    const before = places(d);
    d.openMasterView();
    d.closeMasterView();
    expect(places(d)).toEqual(before);
    italicTitles(d);
    expect(places(d)).toEqual(before);
    expect(cap(d, 0, 'body', 0).runs[0].text).toBe('Caption');
  });

  it('opening and closing the view is no step to undo, whichever layout the slides use first', () => {
    const d = open(file([content('One'), { layout: 0, xml: ph(2, '<p:ph type="ctrTitle"/>', null, 'Two') }]));
    d.openMasterView();
    d.closeMasterView();
    expect(d.canUndo()).toBe(false);
  });

  it('a slide pasted beside itself keeps its own margins and alignment, exactly where they were', () => {
    const d = own();
    const [, was] = places(d);
    d.pasteSlides(d.copySlides([1]), false, 1);
    expect(d.slides).toHaveLength(3);
    expect(places(d)[2]).toEqual(was);
    expect(inBox(d, 2)).toEqual(inBox(d, 1));
  });

  it('they stay when the master title changes size, and with Change Layout and Slide Size', () => {
    const d = own();
    const was = inBox(d, 1);
    expect(was).toEqual([['b', '7.2'], ['ctr', '14.4']]);
    d.openMasterView(MASTER_PAGE);
    const c = [...d.host.captions.values()].find((x) => x.ph === 'title')!;
    d.host.edit('Size', () => d.host.updateCaption(c.id, { runs: c.runs.map((r) => ({ ...r, size: 32 })) }));
    d.closeMasterView();
    expect(inBox(d, 1)).toEqual(was);
    d.setLayout('two-content', 1);
    expect(inBox(d, 1)).toEqual(was);
    d.setSize({ w: 960, h: 540 });
    expect(inBox(d, 1)).toEqual(was);
    // (and a slide with nothing of its own takes the layout's)
    expect(cap(d, 0, 'title').inBox?.anchor).toBe('ctr');
  });
});
