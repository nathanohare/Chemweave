// @vitest-environment jsdom
//
// A PowerPoint deck saved here keeps the parts of its template and slides that it had (corpus
// check R1, on a seminar deck): the master's layouts that no slide uses (Section Header,
// Comparison, a second Title and Content), an empty notes page (PowerPoint makes one when its
// notes pane is clicked), and its ChemDraw objects in the parts they had, one part where two
// slides show the same object (as PowerPoint writes a duplicated slide's).

import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { Doc } from '../src/model';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx, type PptxRead } from '../src/io/pptx-read';
import { Package, PackageReader, NS, REL } from '../src/io/ooxml';
import { cdxmlToCdx } from '../src/io/cdx';
import { chemdrawObject, OLE_REL, CHEMDRAW_PROG } from '../src/io/ole-object';
import { deckLayouts } from '../src/deck/deck';
import { splitCanvas } from '../src/deck/canvas-export';
import { syncCamera } from '../src/deck/canvas';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = {
  async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: b } : null; },
  async svgToPng() { return PNG; },
};
const X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const E = 12700;
const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
const xf = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x * E}" y="${y * E}"/><a:ext cx="${w * E}" cy="${h * E}"/></a:xfrm>`;
const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;
const ph = (id: number, name: string, p: string, spPr = '') =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>${p}</p:nvPr></p:nvSpPr><p:spPr>${spPr}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>Click to edit Master text styles</a:t></a:r></a:p></p:txBody></p:sp>`;

// the master's layouts, in its order: [type, name, placeholders]
const LAYOUTS: [string, string, string][] = [
  ['title', 'Title Slide', ph(2, 'Title 1', '<p:ph type="ctrTitle"/>', xf(90, 120, 780, 160)) + ph(3, 'Subtitle 2', '<p:ph type="subTitle" idx="1"/>', xf(90, 300, 780, 110))],
  ['obj', 'Title and Content', ph(2, 'Title 1', '<p:ph type="title"/>') + ph(3, 'Content Placeholder 2', '<p:ph idx="1"/>')],
  ['secHead', 'Section Header', ph(2, 'Title 1', '<p:ph type="title"/>', xf(65, 130, 830, 210)) + ph(3, 'Text Placeholder 2', '<p:ph type="body" idx="1"/>', xf(65, 340, 830, 110))],
  ['twoTxTwoObj', 'Comparison', ph(2, 'Title 1', '<p:ph type="title"/>') + ph(3, 'Text Placeholder 2', '<p:ph type="body" idx="1"/>', xf(66, 130, 405, 60)) + ph(4, 'Content Placeholder 3', '<p:ph sz="half" idx="2"/>', xf(66, 190, 405, 300))],
  ['obj', '1_Title and Content', ph(2, 'Title 1', '<p:ph type="title"/>') + ph(3, 'Content Placeholder 2', '<p:ph idx="1"/>', xf(60, 200, 840, 300))],
  ['blank', 'Blank', ''],
];

/** Ethane as ChemDraw keeps it in its object (CDX). */
const ETHANE = cdxmlToCdx('<?xml version="1.0"?><CDXML BoundingBox="0 0 20 0"><page><fragment><n id="1" p="100 100"/><n id="2" p="114.4 100"/><b B="1" E="2"/></fragment></page></CDXML>');

/** A ChemDraw object on a slide, as PowerPoint writes one (its picture inside). */
const object = (id: number, ole: string, pic: string, x: number) =>
  `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Object ${id - 1}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>` +
  `<p:xfrm><a:off x="${x * E}" y="${200 * E}"/><a:ext cx="${120 * E}" cy="${60 * E}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole">` +
  `<p:oleObj name="CS ChemDraw Drawing" r:id="${ole}" imgW="${120 * E}" imgH="${60 * E}" progId="${CHEMDRAW_PROG}"><p:embed/>` +
  `<p:pic><p:nvPicPr><p:cNvPr id="0" name=""/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${pic}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
  `<p:spPr>${xf(x, 200, 120, 60)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:oleObj></a:graphicData></a:graphic></p:graphicFrame>`;

/**
 * A deck as PowerPoint saves one: six layouts, of which the slides use only the first Title and
 * Content; slide 1 with an empty notes page; slides 1 and 2 showing one ChemDraw object
 * (oleObject1.bin) and slide 3 another (oleObject2.bin).
 */
function deck(layouts = LAYOUTS, relOrder = layouts.map((_, i) => i)): { bytes: Uint8Array; ole1: Uint8Array; ole2: Uint8Array } {
  const pkg = new Package();
  pkg.defaultType('png', 'image/png');
  pkg.defaultType('bin', 'application/vnd.openxmlformats-officedocument.oleObject');
  pkg.relate('', REL.officeDocument, 'ppt/presentation.xml');
  const P = 'ppt/presentation.xml';
  const mRel = pkg.relate(P, REL.slideMaster, 'slideMasters/slideMaster1.xml');
  const sRels = [1, 2, 3].map((n) => pkg.relate(P, REL.slide, `slides/slide${n}.xml`));
  pkg.add(P, `${H}<p:presentation ${X}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${mRel}"/></p:sldMasterIdLst><p:sldIdLst>${sRels.map((r, i) => `<p:sldId id="${256 + i}" r:id="${r}"/>`).join('')}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`, ct('presentationml.presentation.main'));
  const M = 'ppt/slideMasters/slideMaster1.xml';
  pkg.relate(M, REL.theme, '../theme/theme1.xml');
  pkg.add('ppt/theme/theme1.xml', `${H}<a:theme xmlns:a="${NS.a}" name="Office Theme"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2></a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri Light"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"/></a:themeElements></a:theme>`, ct('theme'));
  // (the master's relationships in relOrder, its list of layouts in their order)
  const lRels: string[] = [];
  for (const i of relOrder) lRels[i] = pkg.relate(M, REL.slideLayout, `../slideLayouts/slideLayout${i + 1}.xml`);
  pkg.add(M, `${H}<p:sldMaster ${X}><p:cSld><p:spTree>${GRP}` +
    ph(2, 'Title Placeholder 1', '<p:ph type="title"/>', xf(60, 30, 840, 110)) + ph(3, 'Text Placeholder 2', '<p:ph type="body" idx="1"/>', xf(60, 150, 840, 350)) +
    `</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>` +
    `<p:sldLayoutIdLst>${lRels.map((r, i) => `<p:sldLayoutId id="${2147483649 + i}" r:id="${r}"/>`).join('')}</p:sldLayoutIdLst>` +
    `<p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="4400"/></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr><a:defRPr sz="2800"/></a:lvl1pPr></p:bodyStyle><p:otherStyle/></p:txStyles></p:sldMaster>`, ct('presentationml.slideMaster'));
  layouts.forEach(([type, name, shapes], i) => {
    const L = `ppt/slideLayouts/slideLayout${i + 1}.xml`;
    pkg.relate(L, REL.slideMaster, '../slideMasters/slideMaster1.xml');
    pkg.add(L, `${H}<p:sldLayout ${X} type="${type}" preserve="1"><p:cSld name="${name}"><p:spTree>${GRP}${shapes}</p:spTree></p:cSld></p:sldLayout>`, ct('presentationml.slideLayout'));
  });
  pkg.add('ppt/media/image1.png', PNG);
  const ole1 = chemdrawObject(ETHANE, CHEMDRAW_PROG);
  const ole2 = chemdrawObject(ETHANE, CHEMDRAW_PROG, null, [['Extra', new Uint8Array([1, 2, 3])]]);
  pkg.add('ppt/embeddings/oleObject1.bin', ole1);
  pkg.add('ppt/embeddings/oleObject2.bin', ole2);
  [1, 1, 2].forEach((o, i) => {
    const S = `ppt/slides/slide${i + 1}.xml`;
    pkg.relate(S, REL.slideLayout, '../slideLayouts/slideLayout2.xml');
    const ole = pkg.relate(S, OLE_REL, `../embeddings/oleObject${o}.bin`);
    const pic = pkg.relate(S, REL.image, '../media/image1.png');
    pkg.add(S, `${H}<p:sld ${X}><p:cSld><p:spTree>${GRP}` +
      `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title 1"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" dirty="0"/><a:t>Ethane ${i + 1}</a:t></a:r></a:p></p:txBody></p:sp>` +
      object(3, ole, pic, 300) + `</p:spTree></p:cSld></p:sld>`, ct('presentationml.slide'));
  });
  // slide 1's notes page, with nothing typed on it (the slide number only)
  const N = 'ppt/notesSlides/notesSlide1.xml';
  pkg.relate('ppt/slides/slide1.xml', REL.notesSlide, '../notesSlides/notesSlide1.xml');
  pkg.relate(N, REL.slide, '../slides/slide1.xml');
  pkg.add(N, `${H}<p:notes ${X}><p:cSld><p:spTree>${GRP}` +
    '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>' +
    '<p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-US" dirty="0"/></a:p></p:txBody></p:sp>' +
    '<p:sp><p:nvSpPr><p:cNvPr id="4" name="Slide Number Placeholder 3"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldNum" sz="quarter" idx="5"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:fld id="{3D525C25-4742-4ADE-8A97-16A67605FC70}" type="slidenum"><a:rPr lang="en-US"/><a:t>1</a:t></a:fld><a:endParaRPr lang="en-US"/></a:p></p:txBody></p:sp>' +
    '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>', ct('presentationml.notesSlide'));
  return { bytes: pkg.build(), ole1, ole2 };
}

/** The deck read saved again, as the app saves it (each slide's drawing, notes and kept objects). */
async function resave(got: PptxRead): Promise<Uint8Array> {
  const slides = got.slides.map((s) => {
    const d = new Doc();
    d.style = { ...got.master.drawing };
    d.restoreContents(s.contents);
    return { layout: s.layout, doc: d, notes: s.notes, notesKept: s.notesKept };
  });
  return writePptx({ size: got.size, master: got.master, slides, oleKept: got.oleKept } as DeckData, opts);
}

/** The layouts a saved deck's master lists, in order: their kind and name. */
function layoutsOf(bytes: Uint8Array): string[] {
  const r = new PackageReader(bytes);
  const M = 'ppt/slideMasters/slideMaster1.xml';
  const rels = r.rels(M);
  return Array.from(r.xml(M)!.getElementsByTagNameNS(NS.p, 'sldLayoutId')).map((x) => {
    const target = rels.get(x.getAttributeNS(NS.r, 'id') ?? '')!.target;
    const root = r.xml(target)!.documentElement;
    return `${root.getAttribute('type') ?? 'cust'}: ${root.getElementsByTagNameNS(NS.p, 'cSld')[0].getAttribute('name')}`;
  });
}

describe('a PowerPoint deck saved here keeps its template and slide parts', () => {
  it('keeps the layouts no slide uses, as layouts of the deck', async () => {
    const got = readPptx(deck().bytes);
    // (the deck has the five layouts every deck has, then the file's others in the master's order)
    const names = deckLayouts(got.master).map((l) => l.name);
    expect(names).toEqual(['Title Slide', 'Title and Content', 'Two Content', 'Title Only', 'Blank', 'Section Header', 'Comparison', '1_Title and Content']);
    const saved = await resave(got);
    const kinds = layoutsOf(saved);
    expect(kinds).toHaveLength(names.length);
    expect(kinds).toEqual(expect.arrayContaining(['title: Title Slide', 'obj: Title and Content', 'secHead: Section Header', 'twoTxTwoObj: Comparison', 'blank: Blank']));
    // the second Title and Content is a layout of its own, by its name and of its kind
    expect(kinds).toContain('obj: 1_Title and Content');
    // and saved again, still all of them
    expect(layoutsOf(await resave(readPptx(saved)))).toEqual(kinds);
  });

  it('keeps a layout of a kind other than the five that slides use as itself, and the one of the five of its look too', async () => {
    // (slides use layout 2: Section Header here)
    const own: [string, string, string][] = [LAYOUTS[0], LAYOUTS[2], LAYOUTS[1], LAYOUTS[3], LAYOUTS[5]];
    const got = readPptx(deck(own).bytes);
    const sec = deckLayouts(got.master).find((l) => l.name === 'Section Header')!;
    expect(got.slides.map((s) => s.layout)).toEqual([sec.id, sec.id, sec.id]);
    const kinds = layoutsOf(await resave(got));
    expect(kinds).toEqual(expect.arrayContaining(['title: Title Slide', 'secHead: Section Header', 'twoTxTwoObj: Comparison']));
    expect(kinds.filter((k) => k.endsWith('Title Slide'))).toHaveLength(1);
  });

  it('gives one of the five a layout of its kind with its own artwork, whatever order the master relates them in', () => {
    // two Title and Content layouts no slide uses: a plain one listed first, and one with a bar on it, related first
    const bar = '<p:sp><p:nvSpPr><p:cNvPr id="9" name="Rectangle 8"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>' + xf(0, 0, 960, 20) +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="1F4E79"/></a:solidFill></p:spPr></p:sp>';
    const layouts: [string, string, string][] = [LAYOUTS[0], LAYOUTS[1], ['blank', 'Blank', ''], ['obj', '1_Title and Content', LAYOUTS[4][2] + bar]];
    // (slides use layout 2, so make it the blank one here)
    const own: [string, string, string][] = [layouts[0], layouts[2], layouts[1], layouts[3]];
    const got = readPptx(deck(own, [3, 2, 1, 0]).bytes);
    const art = got.master.art?.layouts ?? {};
    const barred = deckLayouts(got.master).find((l) => l.name === '1_Title and Content')!;
    expect(barred).toBeDefined();
    expect(art[barred.id]?.xml.join('')).toContain('1F4E79');
    expect(art['title-content']?.xml.join('') ?? '').not.toContain('1F4E79');
  });

  it('keeps an empty notes page, and makes none for a slide that had none', async () => {
    const got = readPptx(deck().bytes);
    expect(got.slides.map((s) => s.notes)).toEqual(['', '', '']);
    const saved = await resave(got);
    const r = new PackageReader(saved);
    expect(r.relOfType('ppt/slides/slide1.xml', REL.notesSlide)).toBe('ppt/notesSlides/notesSlide1.xml');
    expect(r.relOfType('ppt/slides/slide2.xml', REL.notesSlide)).toBeNull();
    expect(Object.keys(unzipSync(saved)).filter((p) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(p))).toEqual(['ppt/notesSlides/notesSlide1.xml']);
    expect(strFromU8(unzipSync(saved)['ppt/notesSlides/notesSlide1.xml'])).toMatch(/<p:ph type="body" idx="1"\/><\/p:nvPr><\/p:nvSpPr><p:spPr\/><p:txBody>/);
    // read back: still no notes, and still the page
    const again = readPptx(saved);
    expect(again.slides[0].notes).toBe('');
    expect(new PackageReader(await resave(again)).relOfType('ppt/slides/slide1.xml', REL.notesSlide)).toBe('ppt/notesSlides/notesSlide1.xml');
  });

  it('makes no notes page for notes deleted here, or for a canvas slide\'s keyframe slides', async () => {
    const got = readPptx(deck().bytes);
    const slides = got.slides.map((s) => {
      const d = new Doc();
      d.style = { ...got.master.drawing };
      d.restoreContents(s.contents);
      return { layout: s.layout, doc: d, notes: s.notes, notesKept: s.notesKept };
    });
    // notes PowerPoint had (bold, so kept as it had them), deleted here
    slides[1] = { ...slides[1], notes: '', notesKept: { text: 'Say this', xml: '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" b="1"/><a:t>Say this</a:t></a:r></a:p></p:txBody>', rels: [] } };
    const saved = await writePptx({ size: got.size, master: got.master, slides, oleKept: got.oleKept } as DeckData, opts);
    expect(new PackageReader(saved).relOfType('ppt/slides/slide2.xml', REL.notesSlide)).toBeNull();
    // a canvas slide's keyframes after the first have no notes, and nothing kept of them
    const keys = [{ id: 1, x: 0, y: 0, zoom: 1 }, { id: 2, x: 960, y: 0, zoom: 1 }];
    const out = splitCanvas({ layout: 'blank', doc: new Doc(), notes: 'Say this', notesKept: slides[1].notesKept, anims: syncCamera([], keys), canvas: { keys } }, got.master, got.size);
    expect(out.length).toBeGreaterThan(1);
    expect(out[0].notesKept).toBeDefined();
    expect(out.slice(1).every((s) => s.notes === '' && s.notesKept === undefined)).toBe(true);
  });

  it('keeps ChemDraw objects in the parts they had, one part for two slides showing the same object', async () => {
    const { bytes, ole1, ole2 } = deck();
    const got = readPptx(bytes);
    expect(got.oleKept?.size).toBe(3);
    const saved = await resave(got);
    const files = unzipSync(saved);
    expect(Object.keys(files).filter((p) => p.startsWith('ppt/embeddings/')).sort()).toEqual(['ppt/embeddings/oleObject1.bin', 'ppt/embeddings/oleObject2.bin']);
    expect(files['ppt/embeddings/oleObject1.bin']).toEqual(ole1);
    expect(files['ppt/embeddings/oleObject2.bin']).toEqual(ole2);
    const r = new PackageReader(saved);
    const oleOf = (n: number) => [...r.rels(`ppt/slides/slide${n}.xml`).values()].find((x) => x.type === OLE_REL)?.target;
    expect([1, 2, 3].map(oleOf)).toEqual(['ppt/embeddings/oleObject1.bin', 'ppt/embeddings/oleObject1.bin', 'ppt/embeddings/oleObject2.bin']);
  });

  it('gives a structure saved as a new ChemDraw object a part no object from the file had', async () => {
    const got = readPptx(deck().bytes);
    const slides = got.slides.map((s) => {
      const d = new Doc();
      d.style = { ...got.master.drawing };
      d.restoreContents(s.contents);
      return { layout: s.layout, doc: d, notes: s.notes, notesKept: s.notesKept };
    });
    // a structure drawn here on slide 1, saved as a ChemDraw object by the setting
    const d = slides[0].doc;
    d.bulk(() => { const a = d.addAtom(40, 40, 6), b = d.addAtom(54.4, 40, 8); d.addBond(a.id, b.id, 1); });
    const saved = await writePptx({ size: got.size, master: got.master, slides, oleKept: got.oleKept } as DeckData, { ...opts, chemdrawObjects: true });
    const files = unzipSync(saved);
    const parts = Object.keys(files).filter((p) => p.startsWith('ppt/embeddings/')).sort();
    expect(parts).toHaveLength(3);
    expect(parts).toEqual(expect.arrayContaining(['ppt/embeddings/oleObject1.bin', 'ppt/embeddings/oleObject2.bin']));
    expect(files['ppt/embeddings/oleObject1.bin']).toEqual(deck().ole1);
    expect(files['ppt/embeddings/oleObject2.bin']).toEqual(deck().ole2);
  });
});
