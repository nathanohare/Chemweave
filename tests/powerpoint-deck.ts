// A one-slide deck as PowerPoint saves one, built here in code (ECMA-376 Part 1, PresentationML and
// DrawingML), for tests of the PowerPoint reader. Not a test itself.
import { Package, NS, REL } from '../src/io/ooxml';
import { OLE_REL } from '../src/io/ole-object';

export const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
export const EMU = 12700;
export const SLIDE = 'ppt/slides/slide1.xml';
const X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"`;
const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;

/** A place and size in points. */
export const xfrm = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></a:xfrm>`;

export interface DeckPart { path: string; rel: string; bytes?: Uint8Array; type?: string }

/** The deck, with `body` in the slide's shape tree (and `layout` in its layout's); `parts` are the slide's other parts, their relationship ids handed to `body`. One with no bytes is a web address. */
export function powerPointDeck(body: (rids: string[]) => string, parts: DeckPart[] = [], layout?: { body: (rids: string[]) => string; parts?: DeckPart[] }): Uint8Array {
  const pkg = new Package();
  pkg.defaultType('png', 'image/png');
  pkg.defaultType('bin', 'application/vnd.openxmlformats-officedocument.oleObject');
  const relate = (from: string, list: DeckPart[]) => list.map((p) => {
    if (!p.bytes) return pkg.relate(from, p.rel, p.path, true);
    pkg.add(p.path, p.bytes, p.type);
    return pkg.relate(from, p.rel, '../' + p.path.slice('ppt/'.length));
  });
  pkg.relate('', REL.officeDocument, 'ppt/presentation.xml');
  const P = 'ppt/presentation.xml', M = 'ppt/slideMasters/slideMaster1.xml', L = 'ppt/slideLayouts/slideLayout1.xml';
  const mRel = pkg.relate(P, REL.slideMaster, 'slideMasters/slideMaster1.xml');
  const sRel = pkg.relate(P, REL.slide, 'slides/slide1.xml');
  pkg.add(P, `${H}<p:presentation ${X}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${mRel}"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="${sRel}"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`, ct('presentationml.presentation.main'));
  pkg.relate(M, REL.theme, '../theme/theme1.xml');
  pkg.add('ppt/theme/theme1.xml', `${H}<a:theme xmlns:a="${NS.a}" name="Office Theme"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2></a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri Light"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"/></a:themeElements></a:theme>`, ct('theme'));
  const lRel = pkg.relate(M, REL.slideLayout, '../slideLayouts/slideLayout1.xml');
  pkg.add(M, `${H}<p:sldMaster ${X}><p:cSld><p:spTree>${GRP}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>` +
    `<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="${lRel}"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`, ct('presentationml.slideMaster'));
  pkg.relate(L, REL.slideMaster, '../slideMasters/slideMaster1.xml');
  pkg.add(L, `${H}<p:sldLayout ${X} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>${GRP}${layout ? layout.body(relate(L, layout.parts ?? [])) : ''}</p:spTree></p:cSld></p:sldLayout>`, ct('presentationml.slideLayout'));
  pkg.relate(SLIDE, REL.slideLayout, '../slideLayouts/slideLayout1.xml');
  pkg.add(SLIDE, `${H}<p:sld ${X}><p:cSld><p:spTree>${GRP}${body(relate(SLIDE, parts))}</p:spTree></p:cSld></p:sld>`, ct('presentationml.slide'));
  return pkg.build();
}

/** An OLE object's frame as PowerPoint writes one (ECMA-376 Part 1, 19.3.2.4 oleObj), its object and picture by relationship id. */
export const oleFrame = (ole: string, pic: string, id = 4, x = 300) =>
  `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Object ${id - 1}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>` +
  `<p:xfrm><a:off x="${x * EMU}" y="${200 * EMU}"/><a:ext cx="${120 * EMU}" cy="${60 * EMU}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole">` +
  `<p:oleObj name="Object" r:id="${ole}" imgW="${120 * EMU}" imgH="${60 * EMU}" progId="ChemDraw.Document.6.0"><p:embed/>` +
  `<p:pic><p:nvPicPr><p:cNvPr id="0" name=""/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${pic}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
  `<p:spPr>${xfrm(x, 200, 120, 60)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:oleObj></a:graphicData></a:graphic></p:graphicFrame>`;

/** A deck of these ChemDraw objects (each an object's bytes), side by side. */
export const deckOfObjects = (objects: Uint8Array[]): Uint8Array =>
  powerPointDeck(([pic, ...oles]) => oles.map((o, k) => oleFrame(o, pic, 4 + k, 60 + 150 * k)).join(''), [
    { path: 'ppt/media/image1.png', rel: REL.image, bytes: PNG },
    ...objects.map((bytes, k) => ({ path: `ppt/embeddings/oleObject${k + 1}.bin`, rel: OLE_REL, bytes })),
  ]);
