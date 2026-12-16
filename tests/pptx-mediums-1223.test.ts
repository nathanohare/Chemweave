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
import { Workbook } from '../src/sheet/workbook';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { newObjectId, type SheetObject } from '../src/sheet/sheet-objects';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
// A lossless WebP header, RIFF....WEBPVP8L, of a 4 x 3 picture (Google, "WebP Container Specification"
// and "WebP Lossless Bitstream Specification" §3: 0x2f signature, then 14-bit width-1 and height-1).
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 26, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c, 14, 0, 0, 0, 0x2f, 3, 0x80, 0, 0x00, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
// Bytes of a picture of a kind nothing here reads (the start of an ISO/IEC 23008-12 HEIF file: a
// box size, then "ftyp" and the brand "heic"); only its type in [Content_Types].xml names it.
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
function deck(more: { pic?: { ext: string; mime: string | null; bytes: Uint8Array }; notes?: string } = {}): Uint8Array {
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
      picXml(4, rid) +
      `<p:sp><p:nvSpPr><p:cNvPr id="5" name="TextBox 4"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${20 * E}" y="${600 * E}"/><a:ext cx="${200 * E}" cy="${30 * E}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr wrap="none"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>Ask about the yield</a:t></a:r></a:p></p:txBody></p:sp>` +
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
    expect(strFromU8(files['[Content_Types].xml'])).toMatch(/Extension="heic" ContentType="image\/heic"/);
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
