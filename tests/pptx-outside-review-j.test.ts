// @vitest-environment jsdom
//
// PowerPoint reading and saving, outside review batch J: objects from other programs kept when a
// deck is saved again, and decks built here as PowerPoint writes them (ECMA-376 Part 1, the
// sections named at each test).

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc } from '../src/model';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx, type PptxRead } from '../src/io/pptx-read';
import { Package, NS, REL } from '../src/io/ooxml';
import { cdxmlToCdx } from '../src/io/cdx';
import { chemdrawInObject, chemdrawObject, fileInside, packageObject, OLE_REL, PACKAGE_REL } from '../src/io/ole-object';
import { writeCfb } from '../src/io/cfb';
import { defaultMaster } from '../src/deck/deck';
import { dataUrl } from '../src/render/images';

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
/** Propane, C3H8 (three carbons, two bonds), as ChemDraw keeps it in its object (CDX). */
const PROPANE = cdxmlToCdx('<?xml version="1.0"?><CDXML BoundingBox="0 0 30 10"><page><fragment><n id="1" p="100 100"/><n id="2" p="112.5 92.8"/><n id="3" p="125 100"/><b B="1" E="2"/><b B="2" E="3"/></fragment></page></CDXML>');

/**
 * A one-slide deck as PowerPoint saves one, with `body` in the slide's shape tree; `parts` adds
 * the slide's other parts (path from the package root, relationship type, bytes), and their
 * relationship ids are handed to `body`.
 */
function deck(body: (rids: string[]) => string, parts: { path: string; rel: string; bytes: Uint8Array; type?: string }[] = []): Uint8Array {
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
    pkg.add(p.path, p.bytes, p.type);
    return pkg.relate(S, p.rel, '../' + p.path.slice('ppt/'.length));
  });
  pkg.add(S, `${H}<p:sld ${X}><p:cSld><p:spTree>${GRP}${body(rids)}</p:spTree></p:cSld></p:sld>`, ct('presentationml.slide'));
  return pkg.build();
}

/** An OLE object's frame as PowerPoint writes one (ECMA-376 Part 1, 19.3.2, oleObj), its picture by `pic`. */
const oleFrame = (ole: string, pic: string, prog: string) =>
  `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Object 3"/><p:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>` +
  `<p:xfrm><a:off x="${300 * E}" y="${200 * E}"/><a:ext cx="${120 * E}" cy="${60 * E}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole">` +
  `<p:oleObj name="Object" r:id="${ole}" imgW="${120 * E}" imgH="${60 * E}" progId="${prog}"><p:embed/>` +
  `<p:pic><p:nvPicPr><p:cNvPr id="0" name=""/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${pic}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
  `<p:spPr>${xf(300, 200, 120, 60)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:oleObj></a:graphicData></a:graphic></p:graphicFrame>`;

function docOf(got: PptxRead, k = 0): Doc {
  const d = new Doc();
  d.style = { ...got.master.drawing };
  d.restoreContents(got.slides[k].contents);
  return d;
}

function resave(got: PptxRead): Promise<Uint8Array> {
  const slides = got.slides.map((s, k) => ({ layout: s.layout, doc: docOf(got, k), notes: s.notes, notesKept: s.notesKept }));
  return writePptx({ size: got.size, master: got.master, slides, oleKept: got.oleKept } as DeckData, opts);
}

/** The relationships of a part in a saved deck: id to [type, target]. */
function relsOf(files: Record<string, Uint8Array>, part: string): Map<string, [string, string]> {
  const dir = part.slice(0, part.lastIndexOf('/') + 1);
  const xml = strFromU8(files[`${dir}_rels/${part.slice(dir.length)}.rels`] ?? new Uint8Array());
  return new Map([...xml.matchAll(/<Relationship Id="([^"]+)" Type="([^"]+)" Target="([^"]+)"/g)].map((m) => [m[1], [m[2], m[3]]]));
}

describe('objects from other programs are kept when a deck is saved again', () => {
  // ECMA-376 Part 1, 19.3.2 (oleObj) with 15.2.14 (Embedded Package Part): an Office file in a
  // deck is a part of its own, which the object's r:id names.
  it('keeps an embedded workbook (and its program name), not only its picture', async () => {
    const xlsx = zipSync({ '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'), 'xl/workbook.xml': strToU8('<workbook/>') });
    const bytes = deck(([ole, pic]) => oleFrame(ole, pic, 'Excel.Sheet.12'), [
      { path: 'ppt/embeddings/Microsoft_Excel_Worksheet.xlsx', rel: PACKAGE_REL, bytes: xlsx, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
      { path: 'ppt/media/image1.png', rel: REL.image, bytes: PNG },
    ]);
    const got = readPptx(bytes);
    const again = unzipSync(await resave(got));
    const slide = strFromU8(again[S]);
    const m = /<p:oleObj[^>]* r:id="([^"]+)"[^>]*progId="Excel\.Sheet\.12"/.exec(slide);
    expect(m).not.toBeNull();
    const [type, target] = relsOf(again, S).get(m![1])!;
    expect(type).toBe(PACKAGE_REL);
    expect(again['ppt/' + target.replace(/^\.\.\//, '')]).toEqual(xlsx);
    // and once more: still one object, the same file
    const third = unzipSync(await resave(readPptx(await resave(got))));
    const parts = Object.keys(third).filter((k) => k.startsWith('ppt/embeddings/'));
    expect(parts.length).toBe(1);
    expect(third[parts[0]]).toEqual(xlsx);
  });

  it('keeps any other OLE object (an OLE compound file part)', async () => {
    // (not a compound file a program could open: the bytes are kept as they are, whatever they are)
    const bin = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const bytes = deck(([ole, pic]) => oleFrame(ole, pic, 'Equation.3'), [
      { path: 'ppt/embeddings/oleObject1.bin', rel: OLE_REL, bytes: bin },
      { path: 'ppt/media/image1.png', rel: REL.image, bytes: PNG },
    ]);
    const again = unzipSync(await resave(readPptx(bytes)));
    const m = /<p:oleObj[^>]* r:id="([^"]+)"[^>]*progId="Equation\.3"/.exec(strFromU8(again[S]));
    expect(m).not.toBeNull();
    const [type, target] = relsOf(again, S).get(m![1])!;
    expect(type).toBe(OLE_REL);
    expect(again['ppt/' + target.replace(/^\.\.\//, '')]).toEqual(bin);
  });

  it('keeps another object and a ChemDraw object on one slide in parts of their own', async () => {
    const bin = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const bytes = deck(([eq, pic, cd]) => oleFrame(eq, pic, 'Equation.3') + oleFrame(cd, pic, 'ChemDraw.Document.6.0').replace(/x="3810000"/g, `x="${600 * E}"`), [
      { path: 'ppt/embeddings/oleObject1.bin', rel: OLE_REL, bytes: bin },
      { path: 'ppt/media/image1.png', rel: REL.image, bytes: PNG },
      { path: 'ppt/embeddings/oleObject2.bin', rel: OLE_REL, bytes: chemdrawObject(PROPANE, 'ChemDraw.Document.6.0') },
    ]);
    const got = readPptx(bytes);
    // (the ChemDraw object changed, to propan-1-ol's skeleton with O for the end carbon: written afresh, in a new part)
    const doc = docOf(got);
    doc.bulk(() => { const a = [...doc.atoms.values()][0]; doc.updateAtom(a.id, { z: 8 }); });
    const again = await writePptx({ size: got.size, master: got.master, slides: [{ layout: got.slides[0].layout, doc, notes: '' }], oleKept: got.oleKept } as DeckData, opts);
    const back = readPptx(again);
    expect(back.slides[0].contents.atoms.length).toBe(3);
    const pics = back.slides[0].contents.shapes.filter((s) => s.embed);
    expect(pics.length).toBe(1);
    expect(pics[0].embed!.data).toBe('data:application/octet-stream;base64,AQIDBAUGBwg=');
  });

  it('reads a ChemDraw object whose program name is not ChemDraw\'s as its structure', () => {
    const cdx = PROPANE;
    const bytes = deck(([ole, pic]) => oleFrame(ole, pic, 'Package'), [
      { path: 'ppt/embeddings/oleObject1.bin', rel: OLE_REL, bytes: chemdrawObject(cdx, 'ChemDraw.Document.6.0') },
      { path: 'ppt/media/image1.png', rel: REL.image, bytes: PNG },
    ]);
    const got = readPptx(bytes);
    const c = got.slides[0].contents;
    expect(c.atoms.length).toBe(3);
    expect(c.bonds.length).toBe(2);
    expect(c.atoms.every((a) => a.ole && /^ChemDraw/.test(a.ole.prog))).toBe(true);
  });

  it('keeps a Word document holding a ChemDraw drawing as the Word object, not the drawing', async () => {
    // [MS-CFB]: a Word 97-2003 document object (class {00020906-0000-0000-C000-000000000046},
    // Word.Document.8) whose own objects (ObjectPool) include ChemDraw's CDX, here as one more
    // stream; built here, with a WordDocument stream that is only a placeholder.
    const WORD_CLASS = '{00020906-0000-0000-C000-000000000046}';
    const bin = writeCfb([['WordDocument', new Uint8Array(600).fill(7)], ['CONTENTS', PROPANE]], WORD_CLASS);
    expect(chemdrawInObject(bin)).toBeNull();
    const bytes = deck(([ole, pic]) => oleFrame(ole, pic, 'Word.Document.8'), [
      { path: 'ppt/embeddings/oleObject1.bin', rel: OLE_REL, bytes: bin },
      { path: 'ppt/media/image1.png', rel: REL.image, bytes: PNG },
    ]);
    const got = readPptx(bytes);
    const c = got.slides[0].contents;
    expect(c.atoms.length).toBe(0);
    const pics = c.shapes.filter((s) => s.embed);
    expect(pics.length).toBe(1);
    expect(pics[0].embed!.prog).toBe('Word.Document.8');
    const again = unzipSync(await resave(got));
    expect(strFromU8(again[S])).toMatch(/progId="Word\.Document\.8"/);
    expect(strFromU8(again[S])).not.toMatch(/progId="ChemDraw/);
  });
});

/** Every relationship id a saved part's XML uses that its relationships don't have (part: id). */
function danglingRels(files: Record<string, Uint8Array>): string[] {
  const out: string[] = [];
  for (const [part, bytes] of Object.entries(files)) {
    if (!part.endsWith('.xml') || part.includes('_rels/')) continue;
    const rels = relsOf(files, part);
    for (const m of strFromU8(bytes).matchAll(/\s\w+:(?:embed|link|id|pict|dm|lo|qs|cs)="([^"]*)"/g)) if (m[1] && !rels.has(m[1])) out.push(`${part}: ${m[1]}`);
    // (any prefix the relationships' namespace is written with: r:, or ns1: as a copy of an element may have it)
    // (and a picture's id names a picture, not some other part that took its number)
    for (const m of strFromU8(bytes).matchAll(/<a:blip\b[^>]*?\s\w+:embed="([^"]*)"/g)) if (rels.has(m[1]) && !/\/image$/.test(rels.get(m[1])![0])) out.push(`${part}: ${m[1]} is not a picture`);
  }
  return out;
}

const BMP = (() => {
  // a 1 × 1 BMP, 24 bits a pixel (Microsoft's BITMAPFILEHEADER and BITMAPINFOHEADER): 54 bytes of headers, then one row of 4 bytes
  const b = new Uint8Array(58);
  const v = new DataView(b.buffer);
  b[0] = 0x42; b[1] = 0x4d; v.setUint32(2, 58, true); v.setUint32(10, 54, true);
  v.setUint32(14, 40, true); v.setInt32(18, 1, true); v.setInt32(22, 1, true); v.setUint16(26, 1, true); v.setUint16(28, 24, true); v.setUint32(34, 4, true);
  b[56] = 255;
  return b;
})();
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="red"/></svg>');

/** A box filled with a picture (ECMA-376 Part 1, 20.1.8.14 blipFill). */
const pictureBox = (blip: string, ext = '') =>
  `<p:sp><p:nvSpPr><p:cNvPr id="5" name="Rectangle 4"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(100, 100, 200, 100)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
  `<a:blipFill dpi="0" rotWithShape="1"><a:blip r:embed="${blip}">${ext}</a:blip><a:srcRect/><a:stretch><a:fillRect/></a:stretch></a:blipFill></p:spPr></p:sp>`;

describe('XML kept from a slide never names a part that isn\'t there', () => {
  // ECMA-376 Part 1, 21.1.2.3.9 (rPr): a run's fill may be a picture (blipFill), which names its
  // picture by relationship id (r:embed, 20.1.8.13 blip): the slide's own, so it can't be kept as written.
  it('saves a run with a picture fill without a dangling relationship', async () => {
    const bytes = deck(([pic]) => `<p:sp><p:nvSpPr><p:cNvPr id="3" name="TextBox 2"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xf(60, 400, 300, 40)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
      `<p:txBody><a:bodyPr wrap="none"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="2400"><a:blipFill><a:blip r:embed="${pic}"/><a:stretch><a:fillRect/></a:stretch></a:blipFill>` +
      `<a:uFill><a:blipFill><a:blip r:embed="${pic}"/><a:stretch><a:fillRect/></a:stretch></a:blipFill></a:uFill></a:rPr><a:t>Benzene</a:t></a:r></a:p></p:txBody></p:sp>`, [
      // (the slide's relationship rId2 is the picture; the saved slide's rId2 is something else)
      { path: 'ppt/media/image1.png', rel: REL.image, bytes: PNG },
    ]);
    const got = readPptx(bytes);
    expect(got.slides[0].contents.captions.map((c) => c.runs.map((r) => r.text).join(''))).toContain('Benzene');
    const again = unzipSync(await resave(got));
    expect(danglingRels(again)).toEqual([]);
    expect(strFromU8(again[S])).toContain('Benzene');
  });

  // ECMA-376 Part 1, 20.1.8.14 (blipFill): any picture part may fill a shape; a BMP is one PowerPoint writes.
  it('keeps a shape\'s BMP picture fill', async () => {
    const bytes = deck(([pic]) => pictureBox(pic), [{ path: 'ppt/media/image1.bmp', rel: REL.image, bytes: BMP, type: 'image/bmp' }]);
    const got = readPptx(bytes);
    expect(got.slides[0].contents.shapes.some((s) => s.picFill)).toBe(true);
    const again = unzipSync(await resave(got));
    expect(danglingRels(again)).toEqual([]);
    const m = /<a:blipFill[^>]*><a:blip r:embed="([^"]+)"/.exec(strFromU8(again[S]));
    expect(m).not.toBeNull();
    const target = relsOf(again, S).get(m![1])![1];
    expect(again['ppt/' + target.replace(/^\.\.\//, '')]).toEqual(BMP);
  });

  it('keeps a shape\'s SVG picture fill, with a PNG of it for PowerPoint', async () => {
    const NSVG = 'http://schemas.microsoft.com/office/drawing/2016/SVG/main';
    const bytes = deck(([png, svg]) => pictureBox(png, `<a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="${NSVG}" r:embed="${svg}"/></a:ext></a:extLst>`), [
      { path: 'ppt/media/image1.png', rel: REL.image, bytes: PNG },
      { path: 'ppt/media/image2.svg', rel: REL.image, bytes: SVG, type: 'image/svg+xml' },
    ]);
    const got = readPptx(bytes);
    expect(got.slides[0].contents.shapes.some((s) => s.picFill)).toBe(true);
    const again = unzipSync(await resave(got));
    expect(danglingRels(again)).toEqual([]);
    const m = /<a:blipFill[^>]*><a:blip r:embed="([^"]+)">.*?svgBlip[^>]* r:embed="([^"]+)"/.exec(strFromU8(again[S]));
    expect(m).not.toBeNull();
    const rels = relsOf(again, S);
    // (the SVG as read here: its drawing the same)
    expect(strFromU8(again['ppt/' + rels.get(m![2])![1].replace(/^\.\.\//, '')])).toMatch(/<rect[^>]*fill="red"/);
    expect(rels.get(m![1])![1]).toMatch(/\.png$/);
  });
});

describe('ChemDraw objects merged into one slide keep their own stereo groups', () => {
  // CTfile Formats (BIOVIA 2020), V3000 collection block: centres with the same AND (or OR) number
  // are one group; ChemDraw numbers each drawing's groups from 1 (EnhancedStereoGroupNum, CDXML).
  // Alanine, CH3CH(NH2)COOH, with its stereocentre in AND group 1 (a racemic mixture), twice.
  const ALANINE_AND1 = cdxmlToCdx('<?xml version="1.0"?><CDXML BoundingBox="0 0 40 40"><page><fragment>' +
    '<n id="1" p="100 100" EnhancedStereoType="And" EnhancedStereoGroupNum="1"/><n id="2" p="87.5 92.8"/><n id="3" p="100 114.4" Element="7"/><n id="4" p="112.5 92.8"/>' +
    '<n id="5" p="125 100" Element="8"/><n id="6" p="112.5 78.4" Element="8"/>' +
    '<b B="1" E="2"/><b B="1" E="3" Display="WedgeBegin"/><b B="1" E="4"/><b B="4" E="5"/><b B="4" E="6" Order="2"/></fragment></page></CDXML>');

  it('gives the second structure\'s AND group a number of its own', () => {
    const second = (ole: string, pic: string) => oleFrame(ole, pic, 'ChemDraw.Document.6.0').replace(`<a:off x="${300 * E}"`, `<a:off x="${600 * E}"`).replace(`<a:off x="${300 * E}"`, `<a:off x="${600 * E}"`).replace('id="4"', 'id="5"');
    const bytes = deck(([a, pic, b]) => oleFrame(a, pic, 'ChemDraw.Document.6.0') + second(b, pic), [
      { path: 'ppt/embeddings/oleObject1.bin', rel: OLE_REL, bytes: chemdrawObject(ALANINE_AND1, 'ChemDraw.Document.6.0') },
      { path: 'ppt/media/image1.png', rel: REL.image, bytes: PNG },
      { path: 'ppt/embeddings/oleObject2.bin', rel: OLE_REL, bytes: chemdrawObject(ALANINE_AND1, 'ChemDraw.Document.6.0') },
    ]);
    const c = readPptx(bytes).slides[0].contents;
    expect(c.atoms.length).toBe(12);
    const groups = c.atoms.filter((a) => a.enhStereo).map((a) => a.enhStereo);
    expect(groups.length).toBe(2);
    expect(groups.every((g) => g!.type === 'and')).toBe(true);
    expect(new Set(groups.map((g) => g!.group)).size).toBe(2);
  });
});

describe('robustness: a damaged deck still opens', () => {
  // ECMA-376 Part 1, 19.3.3 (Programmable Tags): a tag's value is any string, so a value that is
  // JSON but not what was saved here (null, a number, an empty object) must not stop the deck opening.
  it('opens a deck whose own tags hold JSON of the wrong shape', async () => {
    const doc = new Doc();
    doc.bulk(() => {
      doc.addCaption({ x: 100, y: 100, runs: [{ text: 'Aspirin' }], justify: 'left' });
      doc.addShape({ kind: 'rect', x1: 300, y1: 100, x2: 400, y2: 160 });
    });
    const saved = unzipSync(await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] } as DeckData, opts));
    const tagParts = Object.keys(saved).filter((k) => /^ppt\/tags\/tag\d+\.xml$/.test(k));
    expect(tagParts.length).toBeGreaterThan(0);
    for (const bad of ['null', '1', '"x"', '[]', '{}', '{"c":null,"plain":""}']) {
      const files = { ...saved };
      for (const k of tagParts) files[k] = strToU8(strFromU8(saved[k]).replace(/(<p:tag name="CHEMILLUSTRATOR_[A-Z_]+" val=")[^"]*(")/g, (_m, a: string, b: string) => a + bad.replace(/"/g, '&quot;') + b));
      expect(() => readPptx(zipSync(files)), bad).not.toThrow();
    }
  });

  it('reads an embedded package whose file name runs for 300,000 bytes', () => {
    const name = 'a'.repeat(300_000) + '.txt';
    const e = { prog: 'Package', part: 'ole' as const, ext: 'bin', data: dataUrl(packageObject(name, strToU8('ethanol')), 'application/octet-stream') };
    const f = fileInside(e);
    expect(f?.name.length).toBe(name.length);
    expect(strFromU8(f!.bytes)).toBe('ethanol');
  });
});

describe('a box or oval saved here comes back as itself', () => {
  // ECMA-376 Part 1, 20.1.8.33 (gradFill) and 20.1.2.3.1 (alpha): a shaded or see-through fill is
  // written as PowerPoint's; the shape's tag still says what it is here.
  it('reads a shaded box and a see-through oval back as a box and an oval, with their saved ids', async () => {
    const doc = new Doc();
    let box = 0, oval = 0;
    doc.bulk(() => {
      box = doc.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 200, y2: 160, filled: true, fill: 'shaded', fillColor: '#3366cc' }).id;
      oval = doc.addShape({ kind: 'oval', x1: 300, y1: 100, x2: 400, y2: 160, filled: true, fillColor: '#cc3333', transparency: 0.5 }).id;
    });
    const got = readPptx(await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] } as DeckData, opts));
    const shapes = got.slides[0].contents.shapes;
    const b = shapes.find((s) => s.x1 < 250)!, o = shapes.find((s) => s.x1 > 250)!;
    expect(b.kind).toBe('rect');
    expect(b.fill).toBe('shaded');
    expect(o.kind).toBe('oval');
    expect(o.transparency).toBe(0.5);
    expect([b.id, o.id].sort()).toEqual([box, oval].sort());
  });

  it('keeps a shaded box\'s shading and a see-through oval\'s transparency when PowerPoint recolors them', async () => {
    // ECMA-376 Part 1, 20.1.8.33 (gradFill) and 20.1.2.3.1 (alpha): Shape Fill in PowerPoint changes
    // the colours and keeps the gradient and the alpha
    const doc = new Doc();
    doc.bulk(() => {
      doc.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 200, y2: 160, filled: true, fill: 'shaded', fillColor: '#3366cc' });
      doc.addShape({ kind: 'oval', x1: 300, y1: 100, x2: 400, y2: 160, filled: true, fillColor: '#cc3333', transparency: 0.5 });
      doc.addShape({ kind: 'rect', x1: 500, y1: 100, x2: 600, y2: 160, filled: true, fillColor: '#999999' });
      doc.addShape({ kind: 'rect', x1: 700, y1: 100, x2: 800, y2: 160, filled: true, color: '#888888' });
    });
    const files = unzipSync(await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] } as DeckData, opts));
    let slide = strFromU8(files[S]);
    // (recolored in PowerPoint: the shading's colours, the oval's colour with its alpha kept; the
    // third box given a two-colour gradient of PowerPoint's own)
    slide = slide.replace(/3366CC/gi, '228B22').replace(/<a:srgbClr val="[0-9A-F]{6}"\/><\/a:gs>/i, '<a:srgbClr val="DDF0DD"/></a:gs>');
    slide = slide.replace(/(<a:srgbClr val=")CC3333(">\s*<a:alpha)/i, '$1336699$2');
    expect(slide).toContain('336699');
    slide = slide.replace(/<a:solidFill><a:srgbClr val="999999"\/><\/a:solidFill>/i, '<a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:srgbClr val="FFC000"/></a:gs><a:gs pos="100000"><a:srgbClr val="0070C0"/></a:gs></a:gsLst><a:lin ang="0" scaled="1"/></a:gradFill>');
    slide = slide.replace(/<a:solidFill><a:srgbClr val="888888"\/><\/a:solidFill>/i, '<a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:srgbClr val="FF0000"/></a:gs><a:gs pos="100000"><a:srgbClr val="0000FF"/></a:gs></a:gsLst><a:path path="circle"/></a:gradFill>');
    const shapes = readPptx(zipSync({ ...files, [S]: strToU8(slide) })).slides[0].contents.shapes;
    const b = shapes.find((s) => s.x1 < 250)!, o = shapes.find((s) => s.x1 > 250 && s.x1 < 450)!, g = shapes.find((s) => s.x1 > 450 && s.x1 < 650)!;
    // (no outline: the gradient's first colour is the box's colour)
    expect(shapes.find((s) => s.x1 > 650)).toMatchObject({ kind: 'rect', filled: true, fill: 'gradient', color: '#ff0000', fill2: '#0000ff', gradRadial: true });
    expect(shapes.find((s) => s.x1 > 650)!.fillColor).toBeUndefined();
    expect(b).toMatchObject({ kind: 'rect', filled: true, fill: 'shaded' });
    expect(b.fillColor ?? b.color).toBe('#228b22');
    expect(o).toMatchObject({ kind: 'oval', filled: true, transparency: 0.5 });
    expect(o.fillColor ?? o.color).toBe('#336699');
    expect(g).toMatchObject({ kind: 'rect', filled: true, fill: 'gradient', fill2: '#0070c0', gradAngle: 0 });
    expect(g.fillColor ?? g.color).toBe('#ffc000');
  });
});

describe('DrawingML percentages written with a percent sign', () => {
  // ECMA-376 Part 1, 20.1.2.3.1 (alpha) takes ST_PositiveFixedPercentage (20.1.10.46), and 20.1.8.36
  // (gs) ST_PositiveFixedPercentage too: "50%" is the same as 50000.
  it('reads a fill\'s and a run\'s alpha given as "50%" and "25%"', () => {
    const bytes = deck(() =>
      `<p:sp><p:nvSpPr><p:cNvPr id="5" name="Rectangle 4"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(100, 100, 200, 100)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
      `<a:solidFill><a:srgbClr val="3366CC"><a:alpha val="50%"/></a:srgbClr></a:solidFill></p:spPr></p:sp>` +
      `<p:sp><p:nvSpPr><p:cNvPr id="3" name="TextBox 2"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xf(60, 400, 300, 40)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
      `<p:txBody><a:bodyPr wrap="none"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"><a:solidFill><a:srgbClr val="000000"><a:alpha val="25%"/></a:srgbClr></a:solidFill></a:rPr><a:t>Toluene</a:t></a:r></a:p></p:txBody></p:sp>`);
    const c = readPptx(bytes).slides[0].contents;
    const box = c.shapes.find((s) => s.x1 >= 90 && s.x1 <= 110)!;
    expect(box.transparency).toBeCloseTo(0.5, 3);
    const run = c.captions.flatMap((x) => x.runs).find((r) => r.text.includes('Toluene'))!;
    expect(run.transparency).toBeCloseTo(0.75, 3);
  });
});

describe('another program\'s object keeps its turn, flips and link when saved', () => {
  // ECMA-376 Part 1, 19.3.1.21 (graphicFrame) with 20.1.7.6 (xfrm: rot, flipH, flipV) and 21.1.2.3.5
  // (hlinkClick in cNvPr), as a picture's are written
  it('writes the frame turned and flipped, with its click link', async () => {
    const doc = new Doc();
    const embed = { prog: 'Package', part: 'ole' as const, ext: 'bin', data: dataUrl(packageObject('notes.txt', strToU8('ethanol')), 'application/octet-stream') };
    doc.bulk(() => { doc.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 220, y2: 160, src: dataUrl(PNG, 'image/png'), embed, rot: 30, flipH: true, link: 'https://example.com/' }); });
    const files = unzipSync(await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] } as DeckData, opts));
    const slide = strFromU8(files[S]);
    const frame = /<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/.exec(slide)![0];
    expect(frame).toMatch(/<p:xfrm rot="1800000" flipH="1">/);
    const click = /<a:hlinkClick r:id="([^"]+)"/.exec(frame);
    expect(click).not.toBeNull();
    expect(relsOf(files, S).get(click![1])![1]).toBe('https://example.com/');
    const back = readPptx(zipSync(files)).slides[0].contents.shapes.find((x) => x.embed)!;
    expect(back.rot).toBeCloseTo(30, 3);
    expect(back.link).toBe('https://example.com/');
    expect(back.flipH).toBe(true);
  });
});

describe('a deck saved here keeps its own stereo group numbers', () => {
  // CTfile Formats (BIOVIA 2020), V3000 collection block: two structures each with their own AND
  // group 1 (two separate racemic mixtures, as the slide had them) are saved as two drawings;
  // reading them back must not number the second one's group again.
  it('keeps two structures\' &1 as &1 after saving and opening again', async () => {
    const d = new Doc();
    d.bulk(() => {
      for (const ox of [100, 400]) {
        // alanine's skeleton: the stereocentre with its methyl, amino and carboxyl carbons
        const a = d.addAtom(ox, 100, 0, { enhStereo: { type: 'and', group: 1 } });
        const b = d.addAtom(ox + 20, 110, 0, {});
        const c = d.addAtom(ox - 20, 110, 0, { element: 'N' });
        const e = d.addAtom(ox, 80, 0, {});
        d.addBond(a.id, b.id); d.addBond(a.id, c.id); d.addBond(a.id, e.id);
      }
    });
    const bytes = await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc: d, notes: '' }] } as DeckData, opts);
    const once = readPptx(bytes);
    const groups = (got: PptxRead) => got.slides[0].contents.atoms.filter((a) => a.enhStereo).map((a) => `${a.enhStereo!.type}${a.enhStereo!.group ?? 1}`);
    expect(groups(once)).toEqual(['and1', 'and1']);
    expect(groups(readPptx(await resave(once)))).toEqual(['and1', 'and1']);
  });
});
