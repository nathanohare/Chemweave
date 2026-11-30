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
import { chemdrawObject, OLE_REL, PACKAGE_REL } from '../src/io/ole-object';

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
});
