// @vitest-environment jsdom
//
// WebP pictures in a PowerPoint deck (coordinators #795, from #701): PowerPoint 365 inserts WebP
// pictures as ppt/media/*.webp parts, and a deck opened and saved here must keep them. The reader
// typed them by extension from the writer's table, which had no WebP, and the writer then dropped
// a picture it had no extension for.

import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { Doc } from '../src/model';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx, type PptxRead } from '../src/io/pptx-read';
import { Package, NS, REL } from '../src/io/ooxml';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
// A lossless WebP header, RIFF....WEBPVP8L, of a 4 x 3 picture (Google, "WebP Container Specification"
// and "WebP Lossless Bitstream Specification" §3: 0x2f signature, then 14-bit width-1 and height-1).
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 26, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c, 14, 0, 0, 0, 0x2f, 3, 0x80, 0, 0x00, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const opts: PptxOptions = {
  async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: b } : null; },
  async svgToPng() { return PNG; },
};
const X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const E = 12700;
const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;
const S = 'ppt/slides/slide1.xml';

/** A one-slide deck as PowerPoint saves one, holding one picture (ppt/media/image1.webp). */
function deck(ext = 'webp', mime = 'image/webp', bytes: Uint8Array = WEBP): Uint8Array {
  const pkg = new Package();
  pkg.defaultType(ext, mime);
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
  pkg.add(`ppt/media/image1.${ext}`, bytes, mime);
  const pic = pkg.relate(S, REL.image, `../media/image1.${ext}`);
  // ECMA-376 Part 1, 19.3.1.37 (pic) with 20.1.8.14 (blipFill)
  const body = `<p:pic><p:nvPicPr><p:cNvPr id="2" name="Picture 1"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${pic}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
    `<p:spPr><a:xfrm><a:off x="${100 * E}" y="${100 * E}"/><a:ext cx="${80 * E}" cy="${60 * E}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
  pkg.add(S, `${H}<p:sld ${X}><p:cSld><p:spTree>${GRP}${body}</p:spTree></p:cSld></p:sld>`, ct('presentationml.slide'));
  return pkg.build();
}

function docOf(got: PptxRead, k = 0): Doc {
  const d = new Doc();
  d.style = { ...got.master.drawing };
  d.restoreContents(got.slides[k].contents);
  return d;
}

describe('WebP pictures in PowerPoint decks (#795 / #701)', () => {
  it('reads a WebP picture as image/webp and saves it back unchanged', async () => {
    const got = readPptx(deck());
    const pics = got.slides[0].contents.shapes.filter((s) => s.kind === 'picture');
    expect(pics.length).toBe(1);
    expect(pics[0].src?.startsWith('data:image/webp;')).toBe(true);
    expect(pics[0].px).toEqual({ w: 4, h: 3 });
    // (no "can't be shown here" warning: a page shows WebP)
    expect([...got.warnings].some((w) => /can't be shown/.test(w))).toBe(false);
    const slides = got.slides.map((s, k) => ({ layout: s.layout, doc: docOf(got, k), notes: s.notes }));
    const files = unzipSync(await writePptx({ size: got.size, master: got.master, slides } as DeckData, opts));
    const media = Object.keys(files).filter((k) => k.startsWith('ppt/media/'));
    const webp = media.filter((k) => k.endsWith('.webp'));
    expect(webp.length).toBe(1);
    expect(files[webp[0]]).toEqual(WEBP);
    // the slide still shows it: a p:pic whose blip names that part
    const slide = strFromU8(files[S]);
    expect(slide).toContain('<p:pic>');
    expect(strFromU8(files['[Content_Types].xml'])).toMatch(/Extension="webp" ContentType="image\/webp"/);
  });

  it('reads a JPEG saved with a .jfif or .jpe name as a JPEG picture', () => {
    // (Windows names some JPEG files .jfif; ISO/IEC 10918-1 start-of-image marker FF D8, then JFIF APP0)
    const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
    for (const ext of ['jfif', 'jpe']) {
      const got = readPptx(deck(ext, 'image/jpeg', JPEG));
      const pics = got.slides[0].contents.shapes.filter((s) => s.kind === 'picture');
      expect(pics.length, ext).toBe(1);
      expect(pics[0].src?.startsWith('data:image/jpeg;'), ext).toBe(true);
    }
  });
});
