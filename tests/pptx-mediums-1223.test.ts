// @vitest-environment jsdom
//
// PowerPoint files, a batch of medium findings (coordinators #1223, with #701 from #795):
// - pictures of a type PowerPoint's usual list lacks are saved back, not left out (#701), and in
//   an Excel file a WebP picture keeps its own type (it was saved as .png, retyping every PNG);
// - a canvas slide's keyframe slide whose background, transition or Hide Slide was changed in
//   PowerPoint counts as changed there (#710);
// - pictures and text boxes on a notes page are saved back (#712);
// - a structure picture resized in PowerPoint comes back with its labels and lines sized with it,
//   as PowerPoint showed it (#230).
// Every file here is built in the test.

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx, type PptxRead } from '../src/io/pptx-read';
import { Package, NS, REL } from '../src/io/ooxml';
import { slideSettingsPrint } from '../src/io/pptx-background';
import { Workbook } from '../src/sheet/workbook';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { newObjectId, objectSvg, pictureShown, type SheetObject } from '../src/sheet/sheet-objects';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
// A lossless WebP header, RIFF....WEBPVP8L, of a 4 x 3 picture (Google, "WebP Container Specification"
// and "WebP Lossless Bitstream Specification" §3: 0x2f signature, then 14-bit width-1 and height-1).
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 26, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c, 14, 0, 0, 0, 0x2f, 3, 0x80, 0, 0x00, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
// Bytes of a picture of a kind nothing here shows (the start of an ISO/IEC 23008-12 HEIF file: a
// box size, then "ftyp" and the brand "heic").
const HEIC = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0, 0, 0, 0, 0x6d, 0x69, 0x66, 0x31, 0x68, 0x65, 0x69, 0x63]);
const opts: PptxOptions = {
  // (a structure's picture: its drawing's bounds with a margin round them)
  async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: { x1: b.x1 - 10, y1: b.y1 - 10, x2: b.x2 + 10, y2: b.y2 + 10 } } : null; },
  async svgToPng() { return PNG; },
};
const X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const E = 12700;
const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;
const S = 'ppt/slides/slide1.xml';
// ECMA-376 Part 1, 19.3.1.37 (pic) with 20.1.8.14 (blipFill)
const picXml = (id: number, rid: string) => `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Picture ${id - 1}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
  `<p:spPr><a:xfrm><a:off x="${100 * E}" y="${100 * E}"/><a:ext cx="${80 * E}" cy="${60 * E}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;

/**
 * A one-slide deck as PowerPoint saves one. `pic`: a picture on the slide (its file's extension,
 * type in [Content_Types].xml, or none, and bytes). `notes`: a notes page with these notes, a
 * picture and a text box added in Notes Page view.
 */
function deck(more: { pic?: { ext: string; mime: string | null; bytes: Uint8Array }; notes?: string; notesShapes?: (rid: string) => string } = {}): Uint8Array {
  const pkg = new Package();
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
  let body = '';
  if (more.pic) {
    const { ext, mime, bytes } = more.pic;
    if (mime) pkg.defaultType(ext, mime);
    pkg.add(`ppt/media/image1.${ext}`, bytes, mime ?? undefined);
    body = picXml(2, pkg.relate(S, REL.image, `../media/image1.${ext}`));
  }
  pkg.add(S, `${H}<p:sld ${X}><p:cSld><p:spTree>${GRP}${body}</p:spTree></p:cSld></p:sld>`, ct('presentationml.slide'));
  if (more.notes !== undefined) {
    const N = 'ppt/notesSlides/notesSlide1.xml';
    pkg.relate(S, REL.notesSlide, '../notesSlides/notesSlide1.xml');
    pkg.relate(N, REL.slide, '../slides/slide1.xml');
    pkg.defaultType('png', 'image/png');
    pkg.add('ppt/media/note1.png', PNG);
    const rid = pkg.relate(N, REL.image, '../media/note1.png');
    // ECMA-376 Part 1, 19.3.1.26 (notes): the slide image and notes placeholders, then a picture and
    // a text box added in Notes Page view (19.3.1.43 sp, txBox="1")
    pkg.add(N, `${H}<p:notes ${X}><p:cSld><p:spTree>${GRP}` +
      '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>' +
      `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" dirty="0"/><a:t>${more.notes}</a:t></a:r></a:p></p:txBody></p:sp>` +
      (more.notesShapes ? more.notesShapes(rid) : picXml(4, rid) +
      `<p:sp><p:nvSpPr><p:cNvPr id="5" name="TextBox 4"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${20 * E}" y="${600 * E}"/><a:ext cx="${200 * E}" cy="${30 * E}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr wrap="none"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>Ask about the yield</a:t></a:r></a:p></p:txBody></p:sp>`) +
      `</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`, ct('presentationml.notesSlide'));
  }
  return pkg.build();
}

function docOf(got: PptxRead, k = 0): Doc {
  const d = new Doc();
  d.style = { ...got.master.drawing };
  d.restoreContents(got.slides[k].contents);
  return d;
}

/** The deck read, saved again here, unzipped. */
async function resave(got: PptxRead, edit: (s: DeckData['slides'][number]) => void = () => undefined): Promise<Record<string, Uint8Array>> {
  const slides = got.slides.map((s, k) => ({ layout: s.layout, doc: docOf(got, k), notes: s.notes, ...(s.notesKept ? { notesKept: s.notesKept } : {}) }));
  slides.forEach(edit);
  return unzipSync(await writePptx({ size: got.size, master: got.master, slides } as DeckData, opts));
}

describe('pictures of other types in a PowerPoint deck are saved back (#701)', () => {
  it('keeps a picture whose type only [Content_Types].xml gives', async () => {
    const got = readPptx(deck({ pic: { ext: 'heic', mime: 'image/heic', bytes: HEIC } }));
    const pics = got.slides[0].contents.shapes.filter((s) => s.kind === 'picture');
    expect(pics.length).toBe(1);
    expect(pics[0].src?.startsWith('data:image/heic;')).toBe(true);
    const files = await resave(got);
    const media = Object.keys(files).filter((k) => k.startsWith('ppt/media/') && k.endsWith('.heic'));
    expect(media.length).toBe(1);
    expect(files[media[0]]).toEqual(HEIC);
    // (typed by an override of its own, which can't retype any other part)
    expect(strFromU8(files['[Content_Types].xml'])).toContain(`<Override PartName="/${media[0]}" ContentType="image/heic"/>`);
    expect(strFromU8(files[S])).toContain('<p:pic>');
  });

  it('knows a WebP picture by its bytes when its name and the package say nothing', async () => {
    const got = readPptx(deck({ pic: { ext: 'img', mime: null, bytes: WEBP } }));
    const pics = got.slides[0].contents.shapes.filter((s) => s.kind === 'picture');
    expect(pics[0].src?.startsWith('data:image/webp;')).toBe(true);
    const files = await resave(got);
    const webp = Object.keys(files).filter((k) => k.startsWith('ppt/media/') && k.endsWith('.webp'));
    expect(webp.length).toBe(1);
    expect(files[webp[0]]).toEqual(WEBP);
  });

  it('saves a WebP picture on an Excel sheet as .webp, and every PNG keeps its own type', async () => {
    const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
    const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
    const pic = (src: string, col: number): SheetObject => ({ id: newObjectId(), kind: 'picture', at: { row: 1, col, dx: 0, dy: 0 }, w: 40, h: 30, src });
    const wb = new Workbook();
    wb.edit('add', () => { wb.sheet.setInput(0, 0, 'x'); wb.sheet.setObjects([pic(`data:image/png;base64,${b64(PNG)}`, 1), pic(`data:image/webp;base64,${b64(WEBP)}`, 4)]); });
    const bytes = await writeXlsx(wb, pictures);
    const files = unzipSync(bytes);
    const types = strFromU8(files['[Content_Types].xml']);
    expect(types).toMatch(/Extension="png" ContentType="image\/png"/);
    expect(types).toMatch(/Extension="webp" ContentType="image\/webp"/);
    const webp = Object.keys(files).filter((k) => k.startsWith('xl/media/') && k.endsWith('.webp'));
    expect(webp.length).toBe(1);
    expect(files[webp[0]]).toEqual(WEBP);
    // and it opens again as a WebP picture
    const { book } = await readXlsx(bytes);
    expect(book.sheet.objects.filter((o) => o.kind === 'picture').map((o) => o.src?.slice(0, 15))).toEqual(['data:image/png;', 'data:image/webp']);
  });
});

describe('a canvas keyframe slide changed in PowerPoint (#710)', () => {
  async function canvasDeck(own: Record<string, unknown> = {}): Promise<Record<string, Uint8Array>> {
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    d.addCanvasSlide();
    host.edit('Text', () => { host.addCaption({ x: 1200, y: 100, runs: [{ text: 'Step two' }], justify: 'left' }); });
    d.setCanvas({ keys: [{ id: 1, x: 0, y: 0, zoom: 1 }, { id: 2, x: 960, y: 0, zoom: 1 }] });
    const data = { size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ id: s.id, layout: s.layout, doc: d.docOf(i), notes: s.notes, canvas: s.canvas, anims: s.anims, ...(s.canvas ? own : {}) })) };
    return unzipSync(await writePptx(data, { async picture() { return null; }, async svgToPng() { return PNG; } }));
  }
  const edited = (files: Record<string, Uint8Array>, path: string, f: (x: string) => string) => zipSync({ ...files, [path]: strToU8(f(strFromU8(files[path]))) });

  it('opens as the canvas, unchanged, when nothing was changed', async () => {
    const files = await canvasDeck();
    expect(readPptx(zipSync(files)).canvasEdited).toBeUndefined();
    // (also with a background, a transition and Hide Slide of its own, and a picture background)
    const own = await canvasDeck({ background: { kind: 'solid', color: '#ffc000' }, transition: { kind: 'push', dir: 'up', dur: 0.8, advanceAfter: 3 }, hidden: true });
    const back = readPptx(zipSync(own));
    expect(back.canvasEdited).toBeUndefined();
    expect(back.slides[1]).toMatchObject({ background: { kind: 'solid', color: '#ffc000' }, hidden: true });
    const src = `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`;
    const pic = await canvasDeck({ background: { kind: 'picture', src, px: { w: 40, h: 30 }, fit: 'stretch' } });
    expect(readPptx(zipSync(pic)).canvasEdited).toBeUndefined();
  });

  it('counts a background given in PowerPoint (Format Background) as a change', async () => {
    const files = await canvasDeck();
    // ECMA-376 Part 1, 19.3.1.1 (bg) and 19.3.1.2 (bgPr): a solid fill
    const got = readPptx(edited(files, 'ppt/slides/slide3.xml', (x) => x.replace('<p:cSld>', '<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFC000"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>')));
    expect(got.canvasEdited).toBe(1);
    // and, asked for as PowerPoint's slides, comes back with that background
    const slides = readPptx(edited(files, 'ppt/slides/slide3.xml', (x) => x.replace('<p:cSld>', '<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFC000"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>')), { edited: 'slides' });
    expect(slides.slides.length).toBe(3);
    expect(slides.slides[2].background).toMatchObject({ kind: 'solid', color: '#ffc000' });
  });

  it('counts a transition, or Hide Slide, set in PowerPoint as a change', async () => {
    const files = await canvasDeck();
    // ECMA-376 Part 1, 19.3.1.50 (transition) and 19.3.1.40 (sld show="0")
    const fade = readPptx(edited(files, 'ppt/slides/slide2.xml', (x) => x.replace('</p:clrMapOvr>', '</p:clrMapOvr><p:transition spd="slow"><p:fade/></p:transition>')));
    expect(fade.canvasEdited).toBe(1);
    const hidden = readPptx(edited(files, 'ppt/slides/slide3.xml', (x) => x.replace('<p:sld ', '<p:sld show="0" ')));
    expect(hidden.canvasEdited).toBe(1);
  });
});

describe('a notes page\'s pictures and text boxes (#712)', () => {
  it('are saved back with the notes', async () => {
    const got = readPptx(deck({ notes: 'Mention the yield.' }));
    expect(got.slides[0].notes).toBe('Mention the yield.');
    const files = await resave(got);
    const notes = strFromU8(files['ppt/notesSlides/notesSlide1.xml']);
    expect(notes).toContain('Mention the yield.');
    expect(notes).toMatch(/<p:pic[\s>]/);
    expect(notes).toContain('Ask about the yield');
    // (each with an id of its own on the page)
    const ids = [...notes.matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    // the picture's file is in the package, named from the notes page
    const rels = strFromU8(files['ppt/notesSlides/_rels/notesSlide1.xml.rels']);
    const target = /Type="[^"]*\/image" Target="\.\.\/media\/([^"]+)"/.exec(rels)?.[1];
    expect(target && files[`ppt/media/${target}`]).toEqual(PNG);
  });

  it('stay when the notes are changed here, or cleared', async () => {
    const got = readPptx(deck({ notes: 'Mention the yield.' }));
    for (const text of ['Mention the solvent.', '']) {
      const files = await resave(got, (s) => { s.notes = text; });
      const notes = strFromU8(files['ppt/notesSlides/notesSlide1.xml']);
      expect(notes).toMatch(/<p:pic[\s>]/);
      expect(notes).toContain('Ask about the yield');
      if (text) expect(notes).toContain(text);
    }
  });
});

describe('a structure picture resized in PowerPoint (#230)', () => {
  it('comes back with its labels and lines sized with it, as PowerPoint showed it', async () => {
    // methanol, C-O (textbook)
    const d = new Doc();
    d.edit('make', () => { const c = d.addAtom(100, 100), o = d.addAtom(130, 100, 8); d.addBond(c.id, o.id); });
    const master = Deck.blank(new Doc()).master;
    const files = unzipSync(await writePptx({ size: { w: 960, h: 540 }, master, slides: [{ layout: 'blank', doc: d, notes: '' }] } as DeckData, opts));
    const path = Object.keys(files).find((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))!;
    const xml = strFromU8(files[path]);
    // PowerPoint makes the picture twice as big about its top left corner
    const big = xml.replace(/(<p:pic>[\s\S]*?<a:ext cx=")(\d+)(" cy=")(\d+)"/, (_m, a: string, cx: string, b: string, cy: string) => `${a}${2 * Number(cx)}${b}${2 * Number(cy)}"`);
    expect(big).not.toBe(xml);
    const same = readPptx(zipSync(files)), got = readPptx(zipSync({ ...files, [path]: strToU8(big) }));
    const len = (r: PptxRead) => { const [a, b] = r.slides[0].contents.atoms; return Math.hypot(b.x - a.x, b.y - a.y); };
    expect(len(got) / len(same)).toBeCloseTo(2, 3);
    // the label and the bond drawn twice as big too (sizes relative to the drawing's style)
    const o = got.slides[0].contents.atoms.find((a) => a.z === 8)!, o0 = same.slides[0].contents.atoms.find((a) => a.z === 8)!;
    expect((o.s ?? 1) / (o0.s ?? 1)).toBeCloseTo(2, 3);
    expect((got.slides[0].contents.bonds[0].s ?? 1) / (same.slides[0].contents.bonds[0].s ?? 1)).toBeCloseTo(2, 3);
  });
});

// ---------------------------------------------------------------- review fixes

// The start of an enhanced metafile: EMR_HEADER, record type 1 and its size, then " EMF" (0x464D4520)
// 40 bytes in (MS-EMF 2.3.4.2); the rest of the 88-byte header left as zeros.
const EMF = (() => { const b = new Uint8Array(88); b[0] = 1; b[4] = 88; b.set([0x20, 0x45, 0x4d, 0x46], 40); return b; })();
// The start of a little-endian TIFF file: "II", 42, then the first directory's offset (TIFF 6.0, section 2).
const TIFF = new Uint8Array([0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0, 0, 0, 0, 0]);
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const sheetPictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
const sheetPic = (src: string, col: number): SheetObject => ({ id: newObjectId(), kind: 'picture', at: { row: 1, col, dx: 0, dy: 0 }, w: 40, h: 30, src });
async function sheetWith(srcs: string[]): Promise<Uint8Array> {
  const wb = new Workbook();
  wb.edit('add', () => { wb.sheet.setInput(0, 0, 'x'); wb.sheet.setObjects(srcs.map((src, k) => sheetPic(src, 1 + 3 * k))); });
  return writeXlsx(wb, sheetPictures);
}
/** A one-slide deck saved here with these things on its slide. */
async function savedDeck(make: (d: Doc) => void, more: Partial<DeckData['slides'][number]>[] = []): Promise<Record<string, Uint8Array>> {
  const d = new Doc();
  d.edit('make', () => make(d));
  const master = Deck.blank(new Doc()).master;
  const slides = [{ id: 1, layout: 'blank', doc: d, notes: '' }, ...more.map((m, k) => ({ id: 2 + k, layout: 'blank', doc: new Doc(), notes: '', ...m }))];
  return unzipSync(await writePptx({ size: { w: 960, h: 540 }, master, slides } as DeckData, opts));
}

describe('review: Excel sheet pictures of other kinds open again (#701)', () => {
  it('reads an EMF or TIFF picture saved with its own extension as that kind', async () => {
    const { book } = await readXlsx(await sheetWith([`data:image/x-emf;base64,${b64(EMF)}`, `data:image/tiff;base64,${b64(TIFF)}`]));
    const pics = book.sheet.objects.filter((o) => o.kind === 'picture');
    expect(pics.map((o) => o.src?.slice(0, 16))).toEqual(['data:image/x-emf', 'data:image/tiff;']);
    expect(pics.map((o) => o.src)).toEqual([`data:image/x-emf;base64,${b64(EMF)}`, `data:image/tiff;base64,${b64(TIFF)}`]);
  });

  it('saves old names of the usual types under their own (image/x-png, image/jpg), not retyping the file\'s other pictures', async () => {
    const files = unzipSync(await sheetWith([`data:image/png;base64,${b64(PNG)}`, `data:image/x-png;base64,${b64(PNG.slice(0, 20))}`, `data:image/jpg;base64,${b64(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))}`]));
    const types = strFromU8(files['[Content_Types].xml']);
    expect(types).toContain('<Default Extension="png" ContentType="image/png"/>');
    expect(types).toContain('<Default Extension="jpeg" ContentType="image/jpeg"/>');
    expect(types).not.toMatch(/image\/x-png|image\/jpg"/);
  });
});

describe('review: a picture\'s type never retypes another part (#701)', () => {
  const pic = (src: string) => (d: Doc) => { d.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 200, y2: 180, src, px: { w: 40, h: 30 } }); };
  it('keeps the package\'s own types when a picture claims a type named like them (image/rels)', async () => {
    const files = await savedDeck(pic(`data:image/rels;base64,${b64(PNG)}`));
    const types = strFromU8(files['[Content_Types].xml']);
    // (ECMA-376 Part 2, 10.1.2.2: one Default per extension; rels stays the relationships type)
    expect(types.match(/<Default Extension="rels"[^>]*>/g)).toEqual(['<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>']);
    const media = Object.keys(files).filter((k) => k.startsWith('ppt/media/'));
    expect(media.length).toBe(1);
    expect(media[0].endsWith('.rels')).toBe(false);
    expect(types).toContain(`<Override PartName="/${media[0]}" ContentType="image/rels"/>`);
  });

  it('saves image/x-png as a PNG, every PNG keeping image/png', async () => {
    const files = await savedDeck((d) => { pic(`data:image/png;base64,${b64(PNG)}`)(d); pic(`data:image/x-png;base64,${b64(PNG.slice(0, 20))}`)(d); });
    const types = strFromU8(files['[Content_Types].xml']);
    expect(types).toContain('<Default Extension="png" ContentType="image/png"/>');
    expect(types).not.toContain('image/x-png');
  });
});

describe('review: pictures of unusual kinds in a deck are saved back (#701)', () => {
  // HD Photo as PowerPoint names it (ECMA-376 Part 1, 15.2.14 and the hdphoto relationship), bytes of no kind read here
  const ODD = new Uint8Array([0x49, 0x49, 0xbc, 0x01, 8, 0, 0, 0]);
  it('keeps a compressed metafile (.emz, .wmz) as it is, under its own extension (#1378)', async () => {
    // (a gzip file's start, RFC 1952)
    const bytes = new Uint8Array([31, 139, 8, 0, 0, 0, 0, 0, 0, 3]);
    for (const ext of ['emz', 'wmz']) {
      const files = await resave(readPptx(deck({ pic: { ext, mime: null, bytes } })));
      const path = Object.keys(files).find((p) => p.endsWith('.' + ext));
      expect(path, ext).toBeTruthy();
      expect([...files[path!]], ext).toEqual([...bytes]);
    }
  });

  it('shows a bitmap with no BMP file header (.dib) as the BMP file it is the body of (#1378)', () => {
    // (a BITMAPINFOHEADER and one 24-bit pixel: [MS-WMF] 2.2.2.9)
    const dib = new Uint8Array(44);
    dib.set([40, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 24]);
    const shape = readPptx(deck({ pic: { ext: 'dib', mime: null, bytes: dib } })).slides[0].contents.shapes.find((s) => s.kind === 'picture');
    const src = shape?.src ?? '';
    expect(src).toMatch(/^data:image\/bmp;base64,Qk/);
  });

  it('keeps a picture whose type has dots or dashes (image/vnd.ms-photo), under its own extension', async () => {
    const got = readPptx(deck({ pic: { ext: 'wdp', mime: 'image/vnd.ms-photo', bytes: ODD } }));
    const files = await resave(got);
    const media = Object.keys(files).filter((k) => k.startsWith('ppt/media/') && k.endsWith('.wdp'));
    expect(media.length).toBe(1);
    expect(files[media[0]]).toEqual(ODD);
    expect(strFromU8(files['[Content_Types].xml'])).toContain(`<Override PartName="/${media[0]}" ContentType="image/vnd.ms-photo"/>`);
  });

  it('keeps a picture of no known kind, under its own extension', async () => {
    const got = readPptx(deck({ pic: { ext: 'jxl', mime: null, bytes: ODD } }));
    const files = await resave(got);
    const media = Object.keys(files).filter((k) => k.startsWith('ppt/media/') && k.endsWith('.jxl'));
    expect(media.length).toBe(1);
    expect(files[media[0]]).toEqual(ODD);
    expect(strFromU8(files[S])).toContain('<p:pic>');
  });

  it('knows TIFF and HEIC pictures by their first bytes', async () => {
    // (a TIFF is one of the usual kinds, saved as .tiff; a HEIC keeps the name it came with, typed as HEIC)
    const tiff = await resave(readPptx(deck({ pic: { ext: 'img', mime: null, bytes: TIFF } })));
    expect(Object.keys(tiff).filter((k) => k.startsWith('ppt/media/') && k.endsWith('.tiff')).length).toBe(1);
    expect(strFromU8(tiff['[Content_Types].xml'])).toContain('<Default Extension="tiff" ContentType="image/tiff"/>');
    const heic = await resave(readPptx(deck({ pic: { ext: 'img', mime: null, bytes: HEIC } })));
    const media = Object.keys(heic).filter((k) => k.startsWith('ppt/media/'));
    expect(media.length).toBe(1);
    expect(strFromU8(heic['[Content_Types].xml'])).toContain(`<Override PartName="/${media[0]}" ContentType="image/heic"/>`);
  });

  it('keeps a Slide Zoom whose picture is of an unusual kind', async () => {
    const files = await savedDeck((d) => { d.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 260, y2: 190, src: `data:image/heic;base64,${b64(HEIC)}`, px: { w: 1, h: 1 }, link: '#slide=2', zoom: {} }); }, [{}]);
    expect(strFromU8(files[S])).toContain('sldZmObj');
    expect(Object.keys(files).some((k) => k.startsWith('ppt/media/') && k.endsWith('.heic'))).toBe(true);
  });
});

describe('review: a connector between two things on a notes page (#712)', () => {
  // ECMA-376 Part 1, 19.3.1.19 (cxnSp) with 20.1.2.2.36 (stCxn) and 20.1.2.2.13 (endCxn): two boxes
  // with ids 7 and 9, joined by a connector
  const box = (id: number, x: number) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Box ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x * E}" y="${600 * E}"/><a:ext cx="${50 * E}" cy="${30 * E}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:sp>`;
  const shapes = () => box(7, 20) + box(9, 200) +
    `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="11" name="Connector 10"/><p:cNvCxnSpPr><a:stCxn id="7" idx="3"/><a:endCxn id="9" idx="1"/></p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr><p:spPr><a:xfrm><a:off x="${70 * E}" y="${615 * E}"/><a:ext cx="${130 * E}" cy="0"/></a:xfrm><a:prstGeom prst="straightConnector1"><a:avLst/></a:prstGeom></p:spPr></p:cxnSp>`;

  it('still joins them when their ids are numbered again', async () => {
    const got = readPptx(deck({ notes: 'Mention the yield.', notesShapes: shapes }));
    const notes = strFromU8((await resave(got))['ppt/notesSlides/notesSlide1.xml']);
    const named = new Map([...notes.matchAll(/<p:cNvPr id="(\d+)" name="([^"]*)"/g)].map((m) => [m[2], m[1]]));
    const idOf = (name: string) => named.get(name);
    const st = /<a:stCxn id="(\d+)"/.exec(notes)?.[1], end = /<a:endCxn id="(\d+)"/.exec(notes)?.[1];
    expect(st).toBe(idOf('Box 7'));
    expect(end).toBe(idOf('Box 9'));
    expect(st).not.toBe(end);
  });
});

describe('review: notes pages\' things kept through the deck (#712)', () => {
  it('keeps them when Deck.setNotes gives new notes or clears them, and gives them back on Undo', () => {
    const got = readPptx(deck({ notes: 'Mention the yield.' }));
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    d.slides[0].notes = got.slides[0].notes;
    d.slides[0].notesKept = got.slides[0].notesKept;
    const shapes = got.slides[0].notesKept!.shapes!;
    expect(shapes.length).toBe(2);
    d.setNotes('Mention the solvent.', 0);
    expect(d.slides[0].notesKept?.shapes).toEqual(shapes);
    d.setNotes('', 0);
    expect(d.slides[0].notesKept?.shapes).toEqual(shapes);
    d.undo();
    d.undo();
    expect(d.slides[0].notes).toBe('Mention the yield.');
    expect(d.slides[0].notesKept).toEqual(got.slides[0].notesKept);
  });
});

describe('review: a canvas keyframe slide\'s transition and animations as written (#710)', () => {
  async function canvasDeck(own: Record<string, unknown> = {}): Promise<Record<string, Uint8Array>> {
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    d.addCanvasSlide();
    host.edit('Text', () => { host.addCaption({ x: 1200, y: 100, runs: [{ text: 'Step two' }], justify: 'left' }); });
    d.setCanvas({ keys: [{ id: 1, x: 0, y: 0, zoom: 1 }, { id: 2, x: 960, y: 0, zoom: 1 }] });
    const data = { size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ id: s.id, layout: s.layout, doc: d.docOf(i), notes: s.notes, canvas: s.canvas, anims: s.anims, ...(s.canvas ? own : {}) })) };
    return unzipSync(await writePptx(data, { async picture() { return null; }, async svgToPng() { return PNG; } }));
  }
  const edited = (files: Record<string, Uint8Array>, path: string, f: (x: string) => string) => zipSync({ ...files, [path]: strToU8(f(strFromU8(files[path]))) });
  const P2 = 'ppt/slides/slide2.xml';

  it('opens unchanged with a Fade of its own', async () => {
    expect(readPptx(zipSync(await canvasDeck({ transition: { kind: 'fade', dur: 1 } }))).canvasEdited).toBeUndefined();
  });

  it('counts a transition of a kind read here as Fade (Dissolve), and On Mouse Click turned off, as changes', async () => {
    const files = await canvasDeck({ transition: { kind: 'fade', dur: 1 } });
    expect(strFromU8(files[P2])).toContain('<p:fade/>');
    // ECMA-376 Part 1, 19.5.31 (dissolve) and 19.3.1.50 (transition advClick)
    expect(readPptx(edited(files, P2, (x) => x.replaceAll('<p:fade/>', '<p:dissolve/>'))).canvasEdited).toBe(1);
    expect(readPptx(edited(files, P2, (x) => x.replaceAll('<p:transition ', '<p:transition advClick="0" '))).canvasEdited).toBe(1);
  });

  it('keeps After 0 s in its print: unchanged as written, and a change when set or taken off in PowerPoint', async () => {
    // ECMA-376 Part 1, 19.3.1.50 (transition advTm, in milliseconds): After 0 s is advTm="0", no After is no advTm
    // (the canvas slide's After goes on its last keyframe's slide, the third: the slide moves on from there)
    const P3 = 'ppt/slides/slide3.xml';
    const files = await canvasDeck({ transition: { kind: 'none', dur: 0, advanceAfter: 0 } });
    expect(strFromU8(files[P3])).toContain('advTm="0"');
    expect(readPptx(zipSync(files)).canvasEdited).toBeUndefined();
    // (After 0 s taken off in PowerPoint, or made 1 s, is a change)
    expect(readPptx(edited(files, P3, (x) => x.replaceAll(' advTm="0"', ''))).canvasEdited).toBe(1);
    expect(readPptx(edited(files, P3, (x) => x.replaceAll(' advTm="0"', ' advTm="1000"'))).canvasEdited).toBe(1);
    // and After 0 s set in PowerPoint on a slide that had no After
    const plain = await canvasDeck({ transition: { kind: 'fade', dur: 1 } });
    expect(strFromU8(plain[P3])).not.toContain('advTm');
    expect(readPptx(zipSync(plain)).canvasEdited).toBeUndefined();
    expect(readPptx(edited(plain, P3, (x) => x.replaceAll('<p:transition ', '<p:transition advTm="0" '))).canvasEdited).toBe(1);
  });

  it('counts a transition sound, or an animation added in PowerPoint, as changes', async () => {
    const files = await canvasDeck({ transition: { kind: 'fade', dur: 1 } });
    // ECMA-376 Part 1, 19.3.1.47 (sndAc) with 19.3.1.49 (stSnd): a sound whose file is a picture part here
    const rels = strFromU8(files['ppt/slides/_rels/slide2.xml.rels']);
    const withSound = { ...files, 'ppt/media/sound1.wav': new Uint8Array([0x52, 0x49, 0x46, 0x46]), 'ppt/slides/_rels/slide2.xml.rels': strToU8(rels.replace('</Relationships>', '<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/audio" Target="../media/sound1.wav"/></Relationships>')) };
    expect(readPptx(edited(withSound, P2, (x) => x.replaceAll('<p:fade/></p:transition>', '<p:fade/><p:sndAc><p:stSnd><p:snd r:embed="rId99" name="chimes.wav"/></p:stSnd></p:sndAc></p:transition>'))).canvasEdited).toBe(1);
    // ECMA-376 Part 1, 19.5.87 (timing): an Appear on the slide's first shape, as PowerPoint writes one
    const timing = '<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst><p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="4" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>' +
      '<p:par><p:cTn id="5" presetID="1" presetClass="entr" presetSubtype="0" fill="hold" nodeType="clickEffect"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:set><p:cBhvr><p:cTn id="6" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="2"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set></p:childTnLst></p:cTn></p:par>' +
      '</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>';
    expect(readPptx(edited(files, P2, (x) => x.replace(/<\/p:transition><\/mc:Fallback><\/mc:AlternateContent>/, (m) => `${m}${timing}`))).canvasEdited).toBe(1);
  });
});

describe('review 2: a canvas keyframe slide\'s animations as PowerPoint sets them (#710)', () => {
  /** A canvas slide whose second keyframe fades in its caption on a click. */
  async function animatedDeck(): Promise<Record<string, Uint8Array>> {
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    d.addCanvasSlide();
    let id = 0;
    host.edit('Text', () => { id = host.addCaption({ x: 1200, y: 100, runs: [{ text: 'Step two' }], justify: 'left' }).id; });
    d.setCanvas({ keys: [{ id: 1, x: 0, y: 0, zoom: 1 }, { id: 2, x: 960, y: 0, zoom: 1 }] });
    d.setAnims([...(d.slides[d.index].anims ?? []), { target: { kind: 'caption', id }, effect: 'fade', start: 'click', dur: 0.5, delay: 0 }]);
    const data = { size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ id: s.id, layout: s.layout, doc: d.docOf(i), notes: s.notes, canvas: s.canvas, anims: s.anims })) };
    return unzipSync(await writePptx(data, { async picture() { return null; }, async svgToPng() { return PNG; } }));
  }
  const edited = (files: Record<string, Uint8Array>, path: string, f: (x: string) => string) => zipSync({ ...files, [path]: strToU8(f(strFromU8(files[path]))) });
  const P3 = 'ppt/slides/slide3.xml';

  /**
   * The slide as PowerPoint writes the same animations again on saving it unchanged (ECMA-376 Part 1,
   * 19.5.87 timing and on): its time nodes numbered afresh, the shape given a new id (19.3.1.12 cNvPr,
   * with the spTgt naming it, 19.5.72), no build list (19.5.14 bldLst), another grpId, no nodeType,
   * fill or presetSubtype="0" (19.5.33 cTn), and no prevCondLst or nextCondLst on the sequence (19.5.65 seq).
   */
  function resavedByPowerPoint(x: string): string {
    const spid = /<p:spTgt spid="(\d+)"/.exec(x)![1];
    const fresh = String(Number(spid) + 50);
    let n = 100;
    return x
      .replaceAll(`<p:cNvPr id="${spid}"`, `<p:cNvPr id="${fresh}"`)
      .replaceAll(`spid="${spid}"`, `spid="${fresh}"`)
      .replace(/<p:cTn id="\d+"/g, () => `<p:cTn id="${++n}"`)
      .replace(/<p:bldLst>.*?<\/p:bldLst>/, '')
      .replace(/ grpId="0"/g, ' grpId="3"')
      .replace(/ nodeType="(clickEffect|withEffect|afterEffect)"/g, '')
      .replace(/ fill="hold"/g, '')
      .replace(/ presetSubtype="0"/g, '')
      .replace(/<p:prevCondLst>.*?<\/p:prevCondLst>/, '')
      .replace(/<p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt\/><\/p:tgtEl><\/p:cond><\/p:nextCondLst>/, '');
  }

  it('opens unchanged when PowerPoint wrote its animations its own way', async () => {
    const files = await animatedDeck();
    const xml = strFromU8(files[P3]);
    expect(xml).toContain('presetClass="entr"');
    expect(readPptx(zipSync(files)).canvasEdited).toBeUndefined();
    const again = resavedByPowerPoint(xml);
    expect(again).not.toContain('<p:bldLst>');
    expect(again).not.toContain('nodeType="clickEffect"');
    expect(readPptx(edited(files, P3, resavedByPowerPoint)).canvasEdited).toBeUndefined();
  });

  it('counts another effect, delay or duration set in PowerPoint as a change', async () => {
    const files = await animatedDeck();
    // (ECMA-376 Part 1, 19.5.33 cTn presetID: 10 is Fade, 2 Fly In; 19.5.25 cond delay; the behaviour's cTn dur)
    expect(readPptx(edited(files, P3, (x) => x.replace('presetID="10"', 'presetID="2"'))).canvasEdited).toBe(1);
    expect(readPptx(edited(files, P3, (x) => x.replace(/(presetClass="entr"[^>]*><p:stCondLst><p:cond delay=")0"/, '$1500"'))).canvasEdited).toBe(1);
    expect(readPptx(edited(files, P3, (x) => x.replace(/(<p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="\d+" dur=")500"/, '$11000"'))).canvasEdited).toBe(1);
    // and an effect made With Previous (its click's group joins the one before)
    expect(readPptx(edited(files, P3, (x) => x.replace(/(<p:par><p:cTn id="\d+" fill="hold"><p:stCondLst>)<p:cond delay="indefinite"\/>(<\/p:stCondLst><p:childTnLst><p:par><p:cTn id="\d+" fill="hold"><p:stCondLst><p:cond delay="0"\/><\/p:stCondLst><p:childTnLst><p:par><p:cTn id="\d+" presetID="10")/, '$1<p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond>$2'))).canvasEdited).toBe(1);
  });

  it('reads a timing tree nested thousands deep without failing', async () => {
    const files = await animatedDeck();
    // (2000 levels of par, cTn and childTnLst: past what a print made by recursion could take)
    const deep = 2000;
    const nest = `${'<p:par><p:cTn><p:childTnLst>'.repeat(deep)}${'</p:childTnLst></p:cTn></p:par>'.repeat(deep)}`;
    const xml = strFromU8(files[P3]).replace('</p:tnLst>', `${nest}</p:tnLst>`);
    const sld = new DOMParser().parseFromString(xml, 'application/xml').documentElement;
    expect(sld.localName).toBe('sld');
    expect(() => slideSettingsPrint(sld, () => undefined, () => '')).not.toThrow();
    // (a slide nested more than 5,000 levels deep, as this one is, is one the browser's own XML parser refuses, and is
    // refused with a message saying so; one 1,600 levels deep, 4,800 elements, still opens as the canvas's keyframe:
    // nothing PowerPoint's Animations tab sets was added)
    expect(() => readPptx(zipSync({ ...files, [P3]: strToU8(xml) }))).toThrow('ppt/slides/slide3.xml cannot be read: it has parts nested more than 5,000 levels deep.');
    const within = 1600;
    const xml2 = strFromU8(files[P3]).replace('</p:tnLst>', `${'<p:par><p:cTn><p:childTnLst>'.repeat(within)}${'</p:childTnLst></p:cTn></p:par>'.repeat(within)}</p:tnLst>`);
    expect(readPptx(zipSync({ ...files, [P3]: strToU8(xml2) })).canvasEdited).toBeUndefined();
  }, 120000);
});

describe('review 2: an unusual picture wherever a deck holds one (#701)', () => {
  // HD Photo bytes (ECMA-376 Part 1, 15.2.14: PowerPoint's hdphoto pictures, saved as .wdp), of no kind read here
  const ODD = new Uint8Array([0x49, 0x49, 0xbc, 0x01, 8, 0, 0, 0]);
  const wdp = `data:image/vnd.ms-photo;base64,${b64(ODD)}`;
  /** The .wdp part saved, its bytes, and whether it is typed as HD Photo. */
  const wdpOf = (files: Record<string, Uint8Array>) => {
    const media = Object.keys(files).filter((k) => k.startsWith('ppt/media/') && k.endsWith('.wdp'));
    return { media, same: media.length === 1 && files[media[0]].every((v, k) => v === ODD[k]), typed: media.length === 1 && strFromU8(files['[Content_Types].xml']).includes(`<Override PartName="/${media[0]}" ContentType="image/vnd.ms-photo"/>`) };
  };
  /** Two sections of a slide each, the first slide's Summary Zoom going to the second section. */
  async function summaryZoomDeck(): Promise<Record<string, Uint8Array>> {
    const d = new Doc();
    d.edit('make', () => { d.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 260, y2: 190, src: wdp, px: { w: 1, h: 1 }, link: '#slide=2', zoom: { summary: true } }); });
    const master = Deck.blank(new Doc()).master;
    const slides = [{ id: 1, layout: 'blank', doc: d, notes: '' }, { id: 2, layout: 'blank', doc: new Doc(), notes: '' }];
    return unzipSync(await writePptx({ size: { w: 960, h: 540 }, master, slides, sections: [{ name: 'One', count: 1 }, { name: 'Two', count: 1 }] } as DeckData, opts));
  }
  const cases: [string, () => Promise<Record<string, Uint8Array>>, string][] = [
    ['a Summary Zoom', summaryZoomDeck, 'psuz'],
    // (a video's poster: the picture PowerPoint shows until it plays; the video's bytes, an MP4's ftyp box, ISO/IEC 14496-12 4.3)
    ['a video\'s poster', () => savedDeck((d) => { d.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 260, y2: 190, src: wdp, px: { w: 1, h: 1 }, video: { src: `data:video/mp4;base64,${b64(new Uint8Array([0, 0, 0, 8, 0x66, 0x74, 0x79, 0x70]))}` } }); }), 'videoFile'],
    // (another program's object, as Word and PowerPoint keep one: an OLE package, and the picture shown for it)
    ['an embedded object\'s picture', () => savedDeck((d) => { d.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 260, y2: 190, src: wdp, px: { w: 1, h: 1 }, embed: { prog: 'Package', part: 'ole', ext: 'bin', data: `data:application/octet-stream;base64,${b64(new Uint8Array([1, 2, 3]))}` } }); }), 'oleObj'],
  ];
  it.each(cases)('keeps it as %s, under its own extension and type', async (_what, make, mark) => {
    const files = await make();
    expect(strFromU8(files[S])).toContain(mark);
    const got = wdpOf(files);
    expect(got.media.length).toBe(1);
    expect(got.same).toBe(true);
    expect(got.typed).toBe(true);
  });

  it('keeps a kept ChemDraw object\'s HD Photo preview typed as HD Photo, not as unknown bytes', async () => {
    // a structure saved as a ChemDraw object, read again without our tags (so it is kept as the file had it)
    const d = new Doc();
    d.edit('Draw', () => { const a = d.addAtom(300, 300), b = d.addAtom(330, 300); d.addBond(a.id, b.id); });
    const master = Deck.blank(new Doc()).master;
    const first = unzipSync(await writePptx({ size: { w: 960, h: 540 }, master, slides: [{ layout: 'blank', doc: d, notes: '' }] } as DeckData, { ...opts, chemdrawObjects: true }));
    first[S] = strToU8(strFromU8(first[S]).replace(/(<p:graphicFrame>.*?)<p:nvPr><p:custDataLst>.*?<\/p:custDataLst><\/p:nvPr>/, '$1<p:nvPr/>'));
    const got = readPptx(zipSync(first));
    expect(got.oleKept?.size).toBe(1);
    // (its preview read with only its file's extension to say its kind, as PowerPoint's .wdp previews are)
    for (const k of got.oleKept!.values()) { k.picture = ODD; k.pictureExt = 'wdp'; }
    const slides = got.slides.map((s, k) => ({ layout: s.layout, doc: docOf(got, k), notes: s.notes }));
    const files = unzipSync(await writePptx({ size: got.size, master: got.master, slides, oleKept: got.oleKept } as DeckData, { ...opts, chemdrawObjects: true }));
    expect(strFromU8(files[S])).toContain('oleObj');
    const out = wdpOf(files);
    expect(out.same).toBe(true);
    expect(out.typed).toBe(true);
  });
});

describe('review 2: a sheet picture of a kind no page shows (#701)', () => {
  it('is kept with its bytes, and drawn and printed as a gray box, not as a broken picture', async () => {
    const tiff = `data:image/tiff;base64,${b64(TIFF)}`;
    const { book } = await readXlsx(await sheetWith([tiff, `data:image/png;base64,${b64(PNG)}`]));
    const [t, p] = book.sheet.objects.filter((o) => o.kind === 'picture');
    // (its bytes as the file had them, to save back)
    expect(t.src).toBe(tiff);
    expect(pictureShown(t.src!)).toBeNull();
    expect(pictureShown(p.src!)).toBe(p.src);
    const svg = objectSvg(t);
    expect(svg).not.toContain('<image');
    expect(svg).toContain('fill="#f0f1f4"');
    expect(objectSvg(p)).toContain(`<image href="${p.src}"`);
  });
});

describe('review 3: outside review', () => {
  // HD Photo-like bytes of no kind read here (as above)
  const ODD = new Uint8Array([0x49, 0x49, 0xbc, 0x01, 8, 0, 0, 0]);

  it('keeps the same bytes typed two ways as two parts, each with its own type', async () => {
    const typed = readPptx(deck({ pic: { ext: 'jxl', mime: 'image/x-foo', bytes: ODD } }));
    const plain = readPptx(deck({ pic: { ext: 'jxl', mime: null, bytes: ODD } }));
    const slides = [docOf(typed), docOf(plain)].map((doc) => ({ layout: typed.slides[0].layout, doc, notes: '' }));
    const files = unzipSync(await writePptx({ size: typed.size, master: typed.master, slides } as DeckData, opts));
    const media = Object.keys(files).filter((k) => k.startsWith('ppt/media/') && k.endsWith('.jxl')).sort();
    expect(media.length).toBe(2);
    const types = strFromU8(files['[Content_Types].xml']);
    expect(media.map((p) => [...types.matchAll(/<Override PartName="\/([^"]+)" ContentType="([^"]+)"\/>/g)].find((m) => m[1] === p)?.[2]).sort()).toEqual(['application/octet-stream', 'image/x-foo']);
  });

  it('keeps "__REL_0__" typed in a notes page\'s text box as it is', async () => {
    const box = '<p:sp><p:nvSpPr><p:cNvPr id="5" name="TextBox 4"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>See __REL_0__ and r:embed="__REL_0__"</a:t></a:r></a:p></p:txBody></p:sp>';
    const got = readPptx(deck({ notes: 'Mention the yield.', notesShapes: (rid) => picXml(4, rid) + box }));
    const notes = strFromU8((await resave(got))['ppt/notesSlides/notesSlide1.xml']);
    expect(notes).toContain('See __REL_0__ and r:embed="__REL_0__"');
    // (the picture still names its file)
    expect(/<a:blip r:embed="(rId\d+)"/.exec(notes)?.[1]).toBeTruthy();
  });

  it('places a structure picture resized by under 0.1 percent on one axis where PowerPoint showed it', async () => {
    // methanol, C-O (textbook)
    const d = new Doc();
    d.edit('make', () => { const c = d.addAtom(100, 100), o = d.addAtom(130, 100, 8); d.addBond(c.id, o.id); });
    const master = Deck.blank(new Doc()).master;
    const files = unzipSync(await writePptx({ size: { w: 960, h: 540 }, master, slides: [{ layout: 'blank', doc: d, notes: '' }] } as DeckData, opts));
    const path = Object.keys(files).find((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))!;
    const xml = strFromU8(files[path]);
    const frame = /<p:pic>[\s\S]*?<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"/.exec(xml)!.slice(1).map(Number);
    // wider by 2 percent, taller by 0.05 percent, about its top left corner: k = 1.0005
    const [cx, cy] = [Math.round(frame[2] * 1.02), Math.round(frame[3] * 1.0005)];
    const k = Math.min(cx / frame[2], cy / frame[3]);
    const big = xml.replace(/(<p:pic>[\s\S]*?<a:ext cx=")(\d+)(" cy=")(\d+)"/, (_m, a: string, _x: string, b: string) => `${a}${cx}${b}${cy}"`);
    const same = readPptx(zipSync(files)), got = readPptx(zipSync({ ...files, [path]: strToU8(big) }));
    // every atom as far from the picture's middle as before, times k (EMU to points: 12700)
    const mid0 = { x: (frame[0] + frame[2] / 2) / E, y: (frame[1] + frame[3] / 2) / E }, mid = { x: (frame[0] + cx / 2) / E, y: (frame[1] + cy / 2) / E };
    same.slides[0].contents.atoms.forEach((a0, i) => {
      const a = got.slides[0].contents.atoms[i];
      expect(a.x - mid.x).toBeCloseTo((a0.x - mid0.x) * k, 3);
      expect(a.y - mid.y).toBeCloseTo((a0.y - mid0.y) * k, 3);
    });
  });
});
