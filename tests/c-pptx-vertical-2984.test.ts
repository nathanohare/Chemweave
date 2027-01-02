// @vitest-environment jsdom
//
// PowerPoint files and slides whose text runs down or up, January 2027 (coordinators #2984). Every file
// here is built in the test itself, as PowerPoint writes one (ECMA-376 Part 1: 21.1.2.1.1 bodyPr and its
// `vert`, 19.3.1.36 ph, 20.1.10.82 ST_TextVerticalType, named beside each test). Nothing was made by PowerPoint.
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Package, NS, REL as PREL } from '../src/io/ooxml';
import { readPptx } from '../src/io/pptx-read';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { Deck, byBox } from '../src/deck/deck';
import { Doc, type Caption } from '../src/model';
import { layoutText, PPT_SINGLE } from '../src/text/layout';

const EMU = 12700;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
const S1 = 'ppt/slides/slide1.xml';
const xf = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></a:xfrm>`;

/** A one-slide deck with one layout, each built here. */
function pptDeck(body: string, layoutTree = '', masterTree = ''): Uint8Array {
  const X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
  const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
  const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;
  const pkg = new Package();
  pkg.defaultType('png', 'image/png');
  pkg.relate('', PREL.officeDocument, 'ppt/presentation.xml');
  const P = 'ppt/presentation.xml';
  const mRel = pkg.relate(P, PREL.slideMaster, 'slideMasters/slideMaster1.xml');
  const sRel = pkg.relate(P, PREL.slide, 'slides/slide1.xml');
  pkg.add(P, `${H}<p:presentation ${X}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${mRel}"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="${sRel}"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`, ct('presentationml.presentation.main'));
  const M = 'ppt/slideMasters/slideMaster1.xml';
  pkg.relate(M, PREL.theme, '../theme/theme1.xml');
  pkg.add('ppt/theme/theme1.xml', `${H}<a:theme xmlns:a="${NS.a}" name="Office Theme"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2></a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri Light"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"/></a:themeElements></a:theme>`, ct('theme'));
  const lRel = pkg.relate(M, PREL.slideLayout, '../slideLayouts/slideLayout1.xml');
  pkg.add(M, `${H}<p:sldMaster ${X}><p:cSld><p:spTree>${GRP}${masterTree}</p:spTree></p:cSld>`
    + `<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>`
    + `<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="${lRel}"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`, ct('presentationml.slideMaster'));
  const L = 'ppt/slideLayouts/slideLayout1.xml';
  pkg.relate(L, PREL.slideMaster, '../slideMasters/slideMaster1.xml');
  pkg.add(L, `${H}<p:sldLayout ${X} type="titleOnly" preserve="1"><p:cSld name="Title Only"><p:spTree>${GRP}${layoutTree}</p:spTree></p:cSld></p:sldLayout>`, ct('presentationml.slideLayout'));
  pkg.relate(S1, PREL.slideLayout, '../slideLayouts/slideLayout1.xml');
  pkg.add(S1, `${H}<p:sld ${X}><p:cSld><p:spTree>${GRP}${body}</p:spTree></p:cSld></p:sld>`, ct('presentationml.slide'));
  return pkg.build();
}

// 21.1.2.1.1 bodyPr (vert), 19.3.1.36 ph: a placeholder with no direction of its own runs as its layout has it
describe('an equation in a placeholder whose layout runs its text down', () => {
  const eq = '<a14:m xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:oMathPara><m:oMath><m:r><a:rPr lang="en-US" sz="1800"/><m:t>x</m:t></m:r></m:oMath></m:oMathPara></a14:m>';
  const word = '<a:r><a:rPr lang="en-US" sz="1800"/><a:t>and </a:t></a:r>';
  const layoutTitle = (vert: string) => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>${xf(40, 40, 120, 300)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr vert="${vert}"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>Click to edit</a:t></a:r></a:p></p:txBody></p:sp>`;
  const slideTitle = `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Title 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p>${word}${eq}</a:p></p:txBody></p:sp>`;
  const mathIn = (vert: string) => {
    const got = readPptx(pptDeck(slideTitle, layoutTitle(vert)));
    const doc = new Doc();
    doc.style = { ...got.master.drawing };
    doc.restoreContents(got.slides[0].contents);
    return [...doc.shapes.values()].find((s) => s.math)!;
  };

  it('rotates the equation with the text, as the layout rotates it', () => {
    expect(mathIn('vert').rot).toBe(90);
    expect(mathIn('vert270').rot).toBe(-90);
  });

  it('leaves it upright where the layout runs its text across', () => {
    expect(mathIn('horz').rot ?? 0).toBe(0);
  });

  it('takes the direction from the master where the layout has none', () => {
    const got = readPptx(pptDeck(slideTitle, '', layoutTitle('vert')));
    const doc = new Doc();
    doc.style = { ...got.master.drawing };
    doc.restoreContents(got.slides[0].contents);
    expect([...doc.shapes.values()].find((s) => s.math)!.rot).toBe(90);
  });
});

// 20.1.10.82 ST_TextVerticalType: wordArtVert, wordArtVertRtl and mongolianVert stack letter under letter
describe('text stacked letter under letter', () => {
  const stacked = (vert: string) => {
    const sp = `<p:sp><p:nvSpPr><p:cNvPr id="3" name="TextBox 2"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xf(40, 40, 60, 200)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr vert="${vert}" wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1800"/><a:t>Stacked</a:t></a:r></a:p></p:txBody></p:sp>`;
    return readPptx(pptDeck(sp));
  };
  const SAID = 'Text stacked letter under letter (PowerPoint\'s Stacked text direction) is shown here running across. The direction is saved back with its shape or box, unless a text box is resized here.';

  it('says that it is shown running across', () => {
    for (const vert of ['wordArtVert', 'wordArtVertRtl']) expect([...stacked(vert).warnings], vert).toContain(SAID);
  });

  it('says nothing for the directions it can show', () => {
    for (const vert of ['horz', 'vert', 'vert270', 'eaVert', 'mongolianVert']) expect([...stacked(vert).warnings], vert).not.toContain(SAID);
  });

  it('says it for text in a shape, not only in a text box', () => {
    const sp = `<p:sp><p:nvSpPr><p:cNvPr id="4" name="Rectangle 3"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(40, 40, 120, 60)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></p:spPr><p:txBody><a:bodyPr vert="wordArtVert" wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1800"/><a:t>Stacked</a:t></a:r></a:p></p:txBody></p:sp>`;
    expect([...readPptx(pptDeck(sp)).warnings]).toContain(SAID);
  });

  it('says nothing about a shape with no text in it', () => {
    const sp = `<p:sp><p:nvSpPr><p:cNvPr id="4" name="Rectangle 3"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(40, 40, 120, 60)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></p:spPr><p:txBody><a:bodyPr vert="wordArtVert" wrap="square"/><a:lstStyle/><a:p><a:endParaRPr lang="en-US"/></a:p></p:txBody></p:sp>`;
    expect([...readPptx(pptDeck(sp)).warnings]).not.toContain(SAID);
  });

  it('keeps the direction itself in the file', async () => {
    const got = stacked('wordArtVert');
    const back = new Doc();
    back.style = { ...got.master.drawing };
    back.restoreContents(got.slides[0].contents);
    const again = await writePptx({ size: Deck.blank(new Doc()).size, master: got.master, slides: [{ id: 1, layout: got.slides[0].layout, doc: back, notes: '' }] } as DeckData, opts);
    expect(strFromU8(unzipSync(again)[S1])).toContain('vert="wordArtVert"');
  });
});

// 20.1.10.82 ST_TextVerticalType: mongolianVert is eaVert with its lines going left to right, so it
// rotates the text rather than stacking it (LibreOffice maps it to TB_LR, Apache POI to VERTICAL)
describe('text set to run down in Mongolian order', () => {
  it('comes in running down, like the other rotated directions', () => {
    const box = (vert: string) => {
      const sp = `<p:sp><p:nvSpPr><p:cNvPr id="3" name="TextBox 2"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xf(40, 40, 60, 200)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr vert="${vert}" wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1800"/><a:t>Down</a:t></a:r></a:p></p:txBody></p:sp>`;
      const got = readPptx(pptDeck(sp));
      const doc = new Doc();
      doc.style = { ...got.master.drawing };
      doc.restoreContents(got.slides[0].contents);
      const c = [...doc.captions.values()][0];
      return [c.dir, c.rot];
    };
    expect(box('mongolianVert')).toEqual(box('eaVert'));
    expect(box('mongolianVert')).toEqual(['vert', 90]);
  });
});

describe('placeholders in reading order', () => {
  const at = (x: number, y: number, ph: Caption['ph']): Caption => ({ id: 0, x, y, runs: [{ text: 'A' }], ph, boxH: 20, wrap: 100 } as Caption);
  const order = (cs: Caption[]) => byBox(cs, {} as Doc['textStyles']).map((c) => c.ph);

  it('reads two boxes a quarter of a point apart top to bottom, whichever came first', () => {
    const up = at(100, 20, 'title'), down = at(100.25, 200, 'body');
    expect(order([up, down])).toEqual(['title', 'body']);
    expect(order([down, up])).toEqual(['title', 'body']);
  });

  it('reads a column of boxes each a little right of the one above top to bottom, in any order', () => {
    // (each is four tenths of a point right of the one above it, so each is within a column of the next)
    const a = at(100, 300, 'title'), b = at(100.4, 200, 'body'), c = at(100.8, 100, 'subtitle');
    const every = [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]];
    for (const cs of every) expect(order(cs), cs.map((x) => x.ph).join(' ')).toEqual(['subtitle', 'body', 'title']);
  });

  it('still reads columns left to right', () => {
    const left = at(40, 300, 'body'), right = at(400, 20, 'subtitle');
    expect(order([right, left])).toEqual(['body', 'subtitle']);
  });
});

describe('a word longer than its line in text that runs down', () => {
  const measure = (t: string, size: number) => t.length * size * 0.5;
  const lines = (ph: string | undefined) => layoutText({ runs: [{ text: 'Tetrahydrocannabinolic' }], wrap: 60, boxH: 200, single: PPT_SINGLE, dir: 'vert', ...(ph ? { ph } : {}) } as never, 18, measure).lines.length;

  it('is cut in a text box of its own, as in a placeholder', () => {
    expect(lines('title')).toBeGreaterThan(1);
    expect(lines(undefined)).toBe(lines('title'));
  });

  it('is left whole where the text runs across', () => {
    expect(layoutText({ runs: [{ text: 'Tetrahydrocannabinolic' }], wrap: 60, boxH: 200, single: PPT_SINGLE } as never, 18, measure).lines.length).toBe(1);
  });
});
