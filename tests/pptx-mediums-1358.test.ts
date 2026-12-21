// @vitest-environment jsdom
//
// PowerPoint files, a batch of medium findings:
// - what reading a ChemDraw object's drawing has to say (an abbreviation whose stereochemistry
//   isn't kept) is said on opening the deck, as it is on opening a ChemDraw file;
// - a link changed in PowerPoint on text in a design shape or a table cell saved here, its words
//   and look unchanged, comes back changed, not as saved;
// - a box or oval made in PowerPoint with an action on a click keeps the action, and saves it back;
//   a text box, or a text box or table title saved here, given one stays what it is.
// Every file here is built in the test (ECMA-376 Part 1, the sections named at each test).

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc, type Shape, type TableData } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx, type PptxRead } from '../src/io/pptx-read';
import { Package, NS, REL } from '../src/io/ooxml';
import { cdxmlToCdx } from '../src/io/cdx';
import { addCount, readCdxml, skippedText } from '../src/io/cdxml';
import { chemdrawObject, OLE_REL } from '../src/io/ole-object';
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

describe('a ChemDraw object whose abbreviation has stereochemistry', () => {
  // A ChemDraw abbreviation (CDXML Nickname node, CDX SDK "Node_Type": Nickname) holding its group
  // as an inner fragment with a wedged bond (Bond_Display WedgeBegin) and an S centre (Atom_CIPStereochemistry "S"):
  // read by its label, its stereochemistry isn't kept, which reading a ChemDraw file says.
  const CDXML = '<?xml version="1.0"?><CDXML BoundingBox="90 75 130 105"><page><fragment><n id="1" p="100 100"/>' +
    '<n id="2" p="112.5 92.8" NodeType="Nickname"><fragment><n id="10" p="112.5 92.8" AS="S"/><n id="11" p="125 100"/><n id="12" p="120 80"/><n id="13" p="100 100" NodeType="ExternalConnectionPoint"/>' +
    '<b id="20" B="13" E="10"/><b id="21" B="10" E="11" Display="WedgeBegin"/><b id="22" B="10" E="12"/></fragment><t p="110 96"><s font="3" size="10" face="96">Xq</s></t></n>' +
    '<b id="3" B="1" E="2"/></fragment></page></CDXML>';
  /** An OLE object's frame as PowerPoint writes one (ECMA-376 Part 1, 19.3.2.4 oleObj). */
  const oleFrame = (ole: string, pic: string) =>
    `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Object 3"/><p:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>` +
    `<p:xfrm><a:off x="${300 * E}" y="${200 * E}"/><a:ext cx="${120 * E}" cy="${60 * E}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole">` +
    `<p:oleObj name="Object" r:id="${ole}" imgW="${120 * E}" imgH="${60 * E}" progId="ChemDraw.Document.6.0"><p:embed/>` +
    `<p:pic><p:nvPicPr><p:cNvPr id="0" name=""/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${pic}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
    `<p:spPr>${xf(300, 200, 120, 60)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:oleObj></a:graphicData></a:graphic></p:graphicFrame>`;

  it('says on opening that the abbreviation\'s stereochemistry isn\'t kept', () => {
    const got = readPptx(deck(([ole, pic]) => oleFrame(ole, pic), [
      { path: 'ppt/embeddings/oleObject1.bin', rel: OLE_REL, bytes: chemdrawObject(cdxmlToCdx(CDXML), 'ChemDraw.Document.6.0') },
      { path: 'ppt/media/image1.png', rel: REL.image, bytes: PNG },
    ]));
    // (read as a structure: the two atoms, the abbreviation one of them)
    expect(got.slides[0].contents.atoms.length).toBe(2);
    expect(got.warnings.some((w) => w.includes('“Xq”') && /stereochemistry in its group, which isn't kept/.test(w))).toBe(true);
  });

  it('says what the objects have that isn\'t shown yet, added up over the deck, once', () => {
    // two ChemDraw objects (their contents CDXML text, as chemdrawInObject reads either form), each
    // with a cross-reference (a CDXML crossreference element, which isn't shown here yet)
    const withRef = (x: number) => strToU8(`<?xml version="1.0"?><CDXML><page><fragment><n id="1" p="${x} 100"/><n id="2" p="${x + 14} 100"/><b id="3" B="1" E="2"/></fragment><crossreference id="9"/></page></CDXML>`);
    const frame2 = (ole: string, pic: string, id: number, x: number) => oleFrame(ole, pic).replace('id="4" name="Object 3"', `id="${id}" name="Object ${id}"`).replace(`<a:off x="${300 * E}"`, `<a:off x="${x * E}"`);
    const got = readPptx(deck(([o1, pic, o2]) => frame2(o1, pic, 4, 100) + frame2(o2, pic, 5, 400), [
      { path: 'ppt/embeddings/oleObject1.bin', rel: OLE_REL, bytes: chemdrawObject(withRef(100), 'ChemDraw.Document.6.0') },
      { path: 'ppt/media/image1.png', rel: REL.image, bytes: PNG },
      { path: 'ppt/embeddings/oleObject2.bin', rel: OLE_REL, bytes: chemdrawObject(withRef(200), 'ChemDraw.Document.6.0') },
    ]));
    expect(got.slides[0].contents.bonds.length).toBe(2);
    const said = got.warnings.filter((w) => w.startsWith('Not shown yet'));
    expect(said).toEqual(['Not shown yet from the ChemDraw objects: 2 cross-references.']);
  });

  it('counts an object on a canvas slide once, not once for each of its keyframe slides', async () => {
    // (a canvas slide is saved as a slide for each keyframe, each with the kept ChemDraw object)
    const withRef = strToU8('<?xml version="1.0"?><CDXML><page><fragment><n id="1" p="100 100"/><n id="2" p="114 100"/><b id="3" B="1" E="2"/></fragment><crossreference id="9"/></page></CDXML>');
    const got = readPptx(deck(([ole, pic]) => oleFrame(ole, pic), [
      { path: 'ppt/embeddings/oleObject1.bin', rel: OLE_REL, bytes: chemdrawObject(withRef, 'ChemDraw.Document.6.0') },
      { path: 'ppt/media/image1.png', rel: REL.image, bytes: PNG },
    ]));
    const keys = [{ id: 1, x: 0, y: 0, zoom: 1 }, { id: 2, x: 40, y: 0, zoom: 1 }, { id: 3, x: 0, y: 40, zoom: 1 }];
    const data = { size: got.size, master: got.master, oleKept: got.oleKept, slides: [{ id: 1, layout: got.slides[0].layout, doc: docOf(got), notes: '', canvas: { keys }, anims: syncCamera([], keys) }] } as DeckData;
    const files = unzipSync(await writePptx(data, opts));
    expect(Object.keys(files).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).length).toBe(3);
    const back = readPptx(rezip(files));
    expect(back.slides.length).toBe(1);
    expect(back.warnings.filter((w) => w.startsWith('Not shown yet'))).toEqual(['Not shown yet from the ChemDraw objects: 1 cross-reference.']);
    // (the first keyframe slide without the object, as edited in PowerPoint: the next one's is counted)
    const s1 = 'ppt/slides/slide1.xml';
    const xml = new TextDecoder().decode(files[s1]);
    const cut = xml.replace(/<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/, '');
    expect(cut).not.toBe(xml);
    const edited = readPptx(rezip({ ...files, [s1]: strToU8(cut) }));
    expect(edited.warnings.filter((w) => w.startsWith('Not shown yet'))).toEqual(['Not shown yet from the ChemDraw objects: 1 cross-reference.']);
  });
});

type Parts = Record<string, Uint8Array>;
const rezip = (p: Parts) => zipSync(Object.fromEntries(Object.entries(p).map(([k, v]) => [k, new Uint8Array(v)])));
const SLIDE2 = 'ppt/slides/slide2.xml';
const RELS2 = 'ppt/slides/_rels/slide2.xml.rels';

/** A deck of the slides each made by `fill` on a blank slide, unzipped. */
async function deckWith(...fill: ((doc: Doc) => void)[]): Promise<Parts> {
  const host = new Doc();
  const d = Deck.blank(host);
  d.attach();
  for (const f of fill) {
    d.addSlide('blank');
    host.edit('x', () => f(host));
  }
  const data: DeckData = { size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: d.docOf(i), notes: s.notes })) };
  return unzipSync(await writePptx(data, opts));
}

/**
 * The deck with a link's web address changed, as Edit Link in PowerPoint changes it: the run's
 * a:hlinkClick and its look are as they were, only the hyperlink relationship's target is new
 * (ECMA-376 Part 1, 21.1.2.3.5 hlinkClick, its r:id an external hyperlink relationship).
 */
const relinked = (p: Parts, from: string, to: string): Uint8Array => {
  const was = strFromU8(p[RELS2]);
  const now = was.replace(`Target="${from}"`, `Target="${to}"`);
  expect(now).not.toBe(was);
  return rezip({ ...p, [RELS2]: strToU8(now) });
};

describe('a link changed in PowerPoint on text saved here', () => {
  it('in a design shape comes back changed', async () => {
    const p = await deckWith((doc) => {
      doc.addShape({ kind: 'geo', geo: 'roundRect', x1: 100, y1: 100, x2: 300, y2: 200, color: '#000000', filled: true, fillColor: '#4472c4', text: { runs: [{ text: 'See ' }, { text: 'the page', link: 'https://example.org/a' }] } } as Omit<Shape, 'id'>);
    });
    const runs = (bytes: Uint8Array) => readPptx(bytes).slides[1].contents.shapes.find((s) => s.kind === 'geo')!.text!.runs;
    // (unchanged: as saved)
    expect(runs(rezip(p)).find((r) => r.text === 'the page')?.link).toBe('https://example.org/a');
    const now = runs(relinked(p, 'https://example.org/a', 'https://example.org/b'));
    expect(now.map((r) => r.text).join('')).toBe('See the page');
    expect(now.find((r) => r.text.includes('page'))?.link).toBe('https://example.org/b');
    expect(now.find((r) => r.text.includes('See'))?.link).toBeUndefined();
  });

  it('in a table cell comes back changed', async () => {
    const t: TableData = { cols: [100, 100], rows: [[{ runs: [{ text: 'Source' }] }, { runs: [{ text: 'site', link: 'https://example.org/a' }] }]], head: 0, lines: 'grid' };
    const p = await deckWith((doc) => { doc.addShape({ kind: 'table', x1: 100, y1: 120, x2: 300, y2: 160, table: t } as Omit<Shape, 'id'>); });
    const cell = (bytes: Uint8Array) => readPptx(bytes).slides[1].contents.shapes.find((s) => s.kind === 'table')!.table!.rows[0][1];
    expect(cell(rezip(p)).runs.find((r) => r.text === 'site')?.link).toBe('https://example.org/a');
    const now = cell(relinked(p, 'https://example.org/a', 'https://example.org/b'));
    expect(now.runs.map((r) => r.text).join('')).toBe('site');
    expect(now.runs[0].link).toBe('https://example.org/b');
  });

  it('in a table cell comes back changed, the rest of the table as saved', async () => {
    // (what PowerPoint has no place for stays: a formula run and the room kept for a structure in a cell)
    const t: TableData = { cols: [100, 100], rows: [[{ runs: [{ text: 'H2O', formula: true }], fig: { w: 40, h: 30 } }, { runs: [{ text: 'site', link: 'https://example.org/a' }] }]], head: 0, lines: 'grid' };
    const p = await deckWith((doc) => { doc.addShape({ kind: 'table', x1: 100, y1: 120, x2: 300, y2: 180, table: t } as Omit<Shape, 'id'>); });
    const row = (bytes: Uint8Array) => readPptx(bytes).slides[1].contents.shapes.find((s) => s.kind === 'table')!.table!.rows[0];
    const now = row(relinked(p, 'https://example.org/a', 'https://example.org/b'));
    expect(now[1].runs[0].link).toBe('https://example.org/b');
    expect(now[0].fig).toEqual({ w: 40, h: 30 });
    expect(now[0].runs[0].formula).toBe(true);
  });
});

describe('a box or oval made in PowerPoint with an action on a click', () => {
  // ECMA-376 Part 1, 19.3.1.12 cNvPr with 21.1.2.3.5 hlinkClick: a rectangle used as a button,
  // opening a web page, and an oval going to the next slide (a ppaction://hlinkshowjump action, 19.3.1.12)
  const box = (id: number, prst: string, x: number, click: string) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Shape ${id}">${click}</p:cNvPr><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr>${xf(x, 100, 120, 60)}<a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="4472C4"/></a:solidFill></p:spPr></p:sp>`;
  const bytes = () => deck(([web]) =>
    box(2, 'rect', 100, `<a:hlinkClick r:id="${web}"/>`) + box(3, 'ellipse', 300, '<a:hlinkClick r:id="" action="ppaction://hlinkshowjump?jump=nextslide"/>'),
  [{ path: 'https://example.org/', rel: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink' }]);

  it('keeps the action, and saves it back', async () => {
    const got = readPptx(bytes());
    const shapes = got.slides[0].contents.shapes;
    expect(shapes.length).toBe(2);
    const [rect, oval] = [...shapes].sort((a, b) => a.x1 - b.x1);
    expect(rect.link).toBe('https://example.org/');
    expect(oval.link).toBe('#next');
    // (still a filled box and oval)
    expect(rect.filled).toBe(true);
    expect(oval.filled).toBe(true);
    const again = unzipSync(await writePptx({ size: got.size, master: got.master, slides: [{ layout: got.slides[0].layout, doc: docOf(got), notes: '' }] } as DeckData, opts));
    const slide = strFromU8(again[S]);
    expect(slide).toContain('action="ppaction://hlinkshowjump?jump=nextslide"');
    expect(strFromU8(again['ppt/slides/_rels/slide1.xml.rels'])).toContain('Target="https://example.org/"');
    const back = readPptx(rezip(again)).slides[0].contents.shapes.map((s) => s.link).sort();
    expect(back).toEqual(['#next', 'https://example.org/']);
  });

  // a text box (cNvSpPr txBox="1", ECMA-376 Part 1, 19.3.1.13) with an action on a click stays a
  // text box: it isn't turned into a design shape (its action isn't kept, as before)
  const JUMP = '<a:hlinkClick r:id="" action="ppaction://hlinkshowjump?jump=nextslide"/>';
  it('a PowerPoint text box with an action stays a text box', () => {
    const tb = (click: string) => deck(() => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="TextBox 1">${click}</p:cNvPr><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
      `<p:spPr>${xf(100, 100, 200, 40)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
      '<p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>Hello</a:t></a:r></a:p></p:txBody></p:sp>');
    for (const click of ['', JUMP]) {
      const c = readPptx(tb(click)).slides[0].contents;
      expect(c.shapes.length).toBe(0);
      expect(c.captions.map((x) => x.runs.map((r) => r.text).join(''))).toEqual(['Hello']);
    }
  });

  /** The saved slide with an action added on the text box (or boxes) holding `text`, as Insert ▸ Action adds one; `bare` also drops its txBox flag. */
  const clickOn = (p: Parts, text: string, bare = false): Uint8Array => {
    const was = strFromU8(p[SLIDE2]);
    const now = was.replace(/<p:sp><p:nvSpPr><p:cNvPr ([^>]*?)\/><p:cNvSpPr txBox="1"\/>((?:(?!<\/p:sp>).)*?<a:t>[^<]*\b(?:Mine|Results)\b)/gs, (_m, attrs: string, rest: string) =>
      rest.includes(text) ? `<p:sp><p:nvSpPr><p:cNvPr ${attrs}>${JUMP}</p:cNvPr><p:cNvSpPr${bare ? '' : ' txBox="1"'}/>${rest}` : _m);
    expect(now).not.toBe(was);
    return rezip({ ...p, [SLIDE2]: strToU8(now) });
  };

  it('a text box saved here, given an action, stays a text box', async () => {
    const p = await deckWith((doc) => { doc.addCaption({ x: 100, y: 100, runs: [{ text: 'Mine' }], justify: 'left' }); });
    for (const bare of [false, true]) {
      const c = readPptx(clickOn(p, 'Mine', bare)).slides[1].contents;
      expect(c.shapes.filter((s) => s.kind === 'geo').length).toBe(0);
      expect(c.captions.map((x) => x.runs.map((r) => r.text).join(''))).toEqual(['Mine']);
    }
  });

  it('a table\'s title saved here, given an action, stays the table\'s title', async () => {
    const t: TableData = { cols: [100, 100], rows: [[{ runs: [{ text: 'a' }] }, { runs: [{ text: 'b' }] }]], head: 0, lines: 'grid', title: [{ text: 'Results' }] };
    const p = await deckWith((doc) => { doc.addShape({ kind: 'table', x1: 100, y1: 120, x2: 300, y2: 160, table: t } as Omit<Shape, 'id'>); });
    for (const bare of [false, true]) {
      const c = readPptx(clickOn(p, 'Results', bare)).slides[1].contents;
      expect(c.shapes.filter((s) => s.kind === 'geo').length).toBe(0);
      expect(c.captions.length).toBe(0);
      expect(c.shapes.find((s) => s.kind === 'table')!.table!.title?.map((r) => r.text).join('')).toBe('Results');
    }
  });
});

describe('a box or oval with an action in SmartArt', () => {
  // SmartArt's drawing part (dsp:drawing, Microsoft's diagram drawing, [MS-ODRAWXML] 2.1.1) holds
  // its shapes; their r:id attributes are the drawing part's own relationships (ECMA-376 Part 2, 9.3)
  const DGM = 'http://schemas.openxmlformats.org/drawingml/2006/diagram';
  const DSP = 'http://schemas.microsoft.com/office/drawing/2008/diagram';
  const HYPER = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink';
  it('takes its link from the drawing part\'s relationships, not the slide\'s', () => {
    let click = '';
    const bytes = deck(([dm]) => `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Diagram 3"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${100 * E}" y="${100 * E}"/><a:ext cx="${300 * E}" cy="${100 * E}"/></p:xfrm>` +
      `<a:graphic><a:graphicData uri="${DGM}"><dgm:relIds xmlns:dgm="${DGM}" r:dm="${dm}" r:lo="${dm}" r:qs="${dm}" r:cs="${dm}"/></a:graphicData></a:graphic></p:graphicFrame>`, [
      { path: 'ppt/diagrams/data1.xml', rel: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/diagramData', bytes: strToU8(`${H}<dgm:dataModel xmlns:dgm="${DGM}" xmlns:a="${NS.a}"><dgm:ptLst/></dgm:dataModel>`), type: ct('drawingml.diagramData') },
    ], (pkg) => {
      pkg.relate(S, 'http://schemas.microsoft.com/office/2007/relationships/diagramDrawing', '../diagrams/drawing1.xml');
      // (the slide's first relationship is its layout; the drawing's is the web page)
      click = pkg.relate('ppt/diagrams/drawing1.xml', HYPER, 'https://example.org/smart', true);
      pkg.add('ppt/diagrams/drawing1.xml', `${H}<dsp:drawing xmlns:dsp="${DSP}" xmlns:a="${NS.a}" xmlns:r="${NS.r}"><dsp:spTree><dsp:nvGrpSpPr><dsp:cNvPr id="0" name=""/><dsp:cNvGrpSpPr/></dsp:nvGrpSpPr><dsp:grpSpPr/>` +
        `<dsp:sp modelId="{1}"><dsp:nvSpPr><dsp:cNvPr id="0" name=""><a:hlinkClick r:id="${click}"/></dsp:cNvPr><dsp:cNvSpPr/></dsp:nvSpPr><dsp:spPr>${xf(0, 10, 120, 60)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="4472C4"/></a:solidFill></dsp:spPr></dsp:sp>` +
        '</dsp:spTree></dsp:drawing>', 'application/vnd.ms-office.drawingml.diagramDrawing+xml');
    });
    const got = readPptx(bytes);
    expect(got.warnings).toContain('SmartArt came in as shapes and text.');
    expect(got.slides[0].contents.shapes.map((x) => x.link)).toEqual(['https://example.org/smart']);
  });
});

describe('damaged files with an object\'s own key as a name', () => {
  it('a ChemDraw file\'s unknown element named constructor is counted as not shown yet', () => {
    // (CDXML elements this program doesn't know are counted by name, ReadStats.skipped)
    const { stats } = readCdxml('<?xml version="1.0"?><CDXML><page><constructor/><fragment><n id="1" p="100 100"/><n id="2" p="114 100"/><b id="3" B="1" E="2"/></fragment></page></CDXML>');
    expect(stats.skipped.constructor).toBe(1);
    expect(skippedText(stats.skipped)).toMatch(/^1 /);
  });

  it('a count under __proto__ is kept as a count', () => {
    const counts: Record<string, number> = {};
    addCount(counts, '__proto__', 2);
    addCount(counts, '__proto__', 1);
    expect(Object.hasOwn(counts, '__proto__')).toBe(true);
    expect(Object.entries(counts)).toEqual([['__proto__', 3]]);
    expect(Object.getPrototypeOf(counts)).toBe(Object.prototype);
  });

  it('a show jump named constructor or toString is no link, and the deck saves', async () => {
    // (ppaction://hlinkshowjump?jump=… names one of PowerPoint's show jumps, ECMA-376 Part 1, 19.3.1.12; these are none)
    const sp = (id: number, prst: string, x: number, jump: string) =>
      `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Shape ${id}"><a:hlinkClick r:id="" action="ppaction://hlinkshowjump?jump=${jump}"/></p:cNvPr><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
      `<p:spPr>${xf(x, 100, 120, 60)}<a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="4472C4"/></a:solidFill></p:spPr></p:sp>`;
    const got = readPptx(deck(() => sp(2, 'star5', 100, 'constructor') + sp(3, 'rect', 300, 'toString')));
    const shapes = got.slides[0].contents.shapes;
    expect(shapes.length).toBe(2);
    expect(shapes.map((x) => x.link)).toEqual([undefined, undefined]);
    await expect(writePptx({ size: got.size, master: got.master, slides: [{ layout: got.slides[0].layout, doc: docOf(got), notes: '' }] } as DeckData, opts)).resolves.toBeInstanceOf(Uint8Array);
  });

  it('a saved run whose link isn\'t text, in a tag edited by hand, doesn\'t stop the deck opening', async () => {
    const p = await deckWith((doc) => {
      doc.addShape({ kind: 'geo', geo: 'roundRect', x1: 100, y1: 100, x2: 300, y2: 200, color: '#000000', filled: true, fillColor: '#4472c4', text: { runs: [{ text: 'See ' }, { text: 'the page', link: 'https://example.org/a' }] } } as Omit<Shape, 'id'>);
    });
    const tags = Object.keys(p).filter((k) => /^ppt\/tags\/.*\.xml$/.test(k) && /example\.org\/a/.test(strFromU8(p[k])));
    expect(tags.length).toBeGreaterThan(0);
    const edited = { ...p };
    for (const k of tags) edited[k] = strToU8(strFromU8(p[k]).replace(/(&quot;|")link\1:\1https:\/\/example\.org\/a\1/g, '$1link$1:42'));
    expect(tags.some((k) => strFromU8(edited[k]).includes(':42'))).toBe(true);
    expect(() => readPptx(rezip(edited))).not.toThrow();
  });
});

describe('a link changed or taken away in PowerPoint on a text box saved here', () => {
  it('doesn\'t keep the old address on its blank lines', async () => {
    // (a link over three paragraphs, the middle one empty: PowerPoint has a link on each paragraph's words)
    const p = await deckWith((doc) => { doc.addCaption({ x: 100, y: 100, runs: [{ text: 'a\n\nb', link: 'https://example.org/a' }], justify: 'left' }); });
    const was = strFromU8(p[RELS2]);
    const now = was.split('Target="https://example.org/a"').join('Target="https://example.org/b"');
    expect(now).not.toBe(was);
    const runs = readPptx(rezip({ ...p, [RELS2]: strToU8(now) })).slides[1].contents.captions[0].runs;
    expect(runs.map((r) => r.text).join('')).toBe('a\n\nb');
    expect(runs.filter((r) => r.link === 'https://example.org/a')).toEqual([]);
    expect(runs.filter((r) => /[ab]/.test(r.text)).every((r) => r.link === 'https://example.org/b')).toBe(true);
  });

  it('a link with PowerPoint\'s own look, taken away there, takes the look away too', async () => {
    // a PowerPoint text box with a linked word and no colour or underline of its own: PowerPoint
    // shows it in the theme's link colour, underlined (ECMA-376 Part 1, 21.1.2.3.5 hlinkClick)
    const HYPER = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink';
    const got = readPptx(deck(([web]) => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="TextBox 1"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
      `<p:spPr>${xf(100, 100, 200, 40)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
      `<p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>See </a:t></a:r><a:r><a:rPr lang="en-US"><a:hlinkClick r:id="${web}"/></a:rPr><a:t>here</a:t></a:r></a:p></p:txBody></p:sp>`,
    [{ path: 'https://example.org/', rel: HYPER }]));
    const linked = got.slides[0].contents.captions[0].runs.find((r) => r.text === 'here')!;
    expect(linked.link).toBe('https://example.org/');
    expect(linked.underline).toBe(true);
    const again = unzipSync(await writePptx({ size: got.size, master: got.master, slides: [{ layout: got.slides[0].layout, doc: docOf(got), notes: '' }] } as DeckData, opts));
    const slide = strFromU8(again[S]);
    // (the link taken away in PowerPoint: Remove Link takes the run's a:hlinkClick away)
    const unlinked = slide.replace(/<a:hlinkClick [^>]*?\/>|<a:hlinkClick [^>]*?>.*?<\/a:hlinkClick>/g, '');
    expect(unlinked).not.toBe(slide);
    const back = readPptx(rezip({ ...again, [S]: strToU8(unlinked) })).slides[0].contents.captions[0].runs;
    expect(back.map((r) => r.text).join('')).toBe('See here');
    const here = back.find((r) => r.text.includes('here'))!;
    expect(here.link).toBeUndefined();
    expect(here.underline).toBeFalsy();
    expect(here.color).toBe(back.find((r) => r.text.includes('See'))!.color);
  });
});
