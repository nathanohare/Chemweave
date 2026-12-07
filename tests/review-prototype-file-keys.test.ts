// @vitest-environment jsdom
//
// Names read from a file that are also the names of an Object's own properties ("constructor",
// "__proto__", "toString") must be taken as names like any other: a lookup table keyed by what a
// file says finds nothing for them (Word's and PowerPoint's readers and Word's writer), and a
// crystal structure's label named so is a label of its own (the X-ray Structure dialog).

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, runStyleOf, type DocText } from '../src/document/document';
import { readPptx } from '../src/io/pptx-read';
import { Package, NS, REL } from '../src/io/ooxml';
import { moveLabelOffset, own, putOwn } from '../src/design/xray';

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const DML = 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
// a 2 × 1 pixel PNG (its signature is what tells its type)
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
const deps: DocxDeps = { async picture() { return null; }, async svgToPng() { return PNG; } };

/** A Word file with this body and these styles, and its one picture stored under this name. */
function wordFile(body: string, styles = '', picture = 'media/p.png'): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/></Types>'),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdS" Type="${R}styles" Target="styles.xml"/><Relationship Id="rIdP" Type="${R}image" Target="${picture}"/></Relationships>`),
    'word/styles.xml': strToU8(`<?xml version="1.0"?><w:styles ${W}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${styles}</w:styles>`),
    [`word/${picture}`]: PNG,
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W} ${DML}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`),
  });
}
const inlinePicture = '<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="914400" cy="457200"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="1" name="Picture 1"/><wp:cNvGraphicFramePr/>' +
  '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="p"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdP"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
  '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="457200"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';

describe('Word files: names from the file that are Object property names', () => {
  it('reads a paragraph alignment, tab stop and table alignment named "constructor" as none given', async () => {
    const body = '<w:p><w:pPr><w:jc w:val="constructor"/><w:tabs><w:tab w:val="constructor" w:pos="1440"/><w:tab w:val="left" w:leader="constructor" w:pos="2880"/></w:tabs></w:pPr><w:r><w:t>Text</w:t></w:r></w:p>' +
      '<w:tbl><w:tblPr><w:jc w:val="constructor"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc><w:p><w:r><w:t>Cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p/>';
    const t = (await readDocx(wordFile(body))).doc as DocText;
    const p = t.paras[0];
    expect(p.align).toBeUndefined();
    // the tab stop of no kind Word knows is left out; the one with an unknown leader has none
    expect(p.tabs).toEqual([{ pos: 144, kind: 'left' }]);
    // (and the whole file still saves)
    await expect(writeDocx(t, deps)).resolves.toBeInstanceOf(Uint8Array);
  });

  it('reads a style named "constructor" as a style of its own, not a built-in one', async () => {
    const styles = '<w:style w:type="paragraph" w:customStyle="1" w:styleId="Odd"><w:name w:val="constructor"/><w:basedOn w:val="Normal"/><w:rPr><w:b/></w:rPr></w:style>';
    const t = (await readDocx(wordFile('<w:p><w:pPr><w:pStyle w:val="Odd"/></w:pPr><w:r><w:t>Text</w:t></w:r></w:p>', styles))).doc as DocText;
    expect(t.paras[0].style).toBe('Odd');
    expect(t.styles.Odd).toMatchObject({ bold: true });
    expect(t.styles.Odd.outline).toBeUndefined();
  });

  it('tells a picture stored with the extension ".constructor" by its bytes', async () => {
    const t = (await readDocx(wordFile(inlinePicture, '', 'media/p.constructor'))).doc as DocText;
    const pic = Object.values(t.objects).find((o) => o.kind === 'picture');
    expect(pic && 'src' in pic ? pic.src : '').toMatch(/^data:image\/png;base64,/);
  });

  it('writes a picture of a type named "constructor" as no known picture type', async () => {
    const d = newDocument();
    // (a type no picture has: left out, as any type Word can't show, rather than saved under a made-up extension)
    d.objects = { 1: { kind: 'picture', src: 'data:constructor;base64,iVBORw0KGgo=', w: 40, h: 30, px: { w: 1, h: 1 } } };
    d.runs = [objectRun(1, runStyleOf(d.styles.Normal))];
    const files = Object.keys(unzipSync(await writeDocx(d, deps)));
    expect(files.filter((f) => f.startsWith('word/media/'))).toEqual([]);
    expect(files.some((f) => /function|native code/.test(f))).toBe(false);
  });

  it('reads a run and paragraph property named "constructor" as one it does not know, and saves the file without it', async () => {
    // (<w:constructor/> is no element of CT_RPr or CT_PPrBase, ECMA-376 part 1, 17.3.2.28 and 17.3.1.26)
    const body = '<w:p><w:pPr><w:constructor/><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:constructor/><w:b/></w:rPr><w:t>Text</w:t></w:r></w:p>';
    const t = (await readDocx(wordFile(body))).doc as DocText;
    expect(t.paras[0].align).toBe('center');
    expect(t.runs.some((r) => r.text.includes('Text') && r.bold)).toBe(true);
    expect(JSON.stringify(t)).not.toMatch(/native code/);
    const doc = strFromU8(unzipSync(await writeDocx(t, deps))['word/document.xml']);
    expect(doc).not.toMatch(/function|native code/);
  });

  it('writes a paragraph and a character style with the id "constructor" as styles of their own', async () => {
    const d = newDocument();
    d.styles.constructor = { ...d.styles.Normal, id: 'constructor', name: 'Odd Paragraph' };
    d.charStyles = { constructor: { id: 'constructor', name: 'Odd Character', bold: true } };
    const styles = strFromU8(unzipSync(await writeDocx(d, deps))['word/styles.xml']);
    expect(styles).not.toMatch(/function|native code/);
    // (not one of Word's built-in styles, so marked custom, ECMA-376 part 1, 17.7.4.17, with its own name)
    expect(styles).toContain('<w:style w:type="paragraph" w:customStyle="1" w:styleId="constructor"><w:name w:val="Odd Paragraph"/>');
    expect(styles).toContain('<w:style w:type="character" w:customStyle="1" w:styleId="constructor"><w:name w:val="Odd Character"/>');
  });
});

const X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const E = 12700;
const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
const xf = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x * E}" y="${y * E}"/><a:ext cx="${w * E}" cy="${h * E}"/></a:xfrm>`;

/** A one-slide PowerPoint file with these shapes on its slide, its one picture stored under this name. */
function slidesFile(slideTree: string, picture = '../media/image1.png'): Uint8Array {
  const pkg = new Package();
  const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;
  pkg.defaultType('png', 'image/png');
  pkg.relate('', REL.officeDocument, 'ppt/presentation.xml');
  const P = 'ppt/presentation.xml';
  const mRel = pkg.relate(P, REL.slideMaster, 'slideMasters/slideMaster1.xml');
  const sRel = pkg.relate(P, REL.slide, 'slides/slide1.xml');
  pkg.add(P, `${H}<p:presentation ${X}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${mRel}"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="${sRel}"/></p:sldIdLst><p:sldSz cx="9144000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`, ct('presentationml.presentation.main'));
  pkg.relate('ppt/slideMasters/slideMaster1.xml', REL.theme, '../theme/theme1.xml');
  pkg.add('ppt/theme/theme1.xml', `${H}<a:theme xmlns:a="${NS.a}" name="Office Theme"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1></a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri Light"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>`, ct('theme'));
  const lRel = pkg.relate('ppt/slideMasters/slideMaster1.xml', REL.slideLayout, '../slideLayouts/slideLayout1.xml');
  pkg.add('ppt/slideMasters/slideMaster1.xml', `${H}<p:sldMaster ${X}><p:cSld><p:spTree>${GRP}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="${lRel}"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`, ct('presentationml.slideMaster'));
  pkg.relate('ppt/slideLayouts/slideLayout1.xml', REL.slideMaster, '../slideMasters/slideMaster1.xml');
  pkg.add('ppt/slideLayouts/slideLayout1.xml', `${H}<p:sldLayout ${X} type="blank"><p:cSld name="Blank"><p:spTree>${GRP}</p:spTree></p:cSld></p:sldLayout>`, ct('presentationml.slideLayout'));
  const S = 'ppt/slides/slide1.xml';
  pkg.relate(S, REL.slideLayout, '../slideLayouts/slideLayout1.xml');
  const img = pkg.relate(S, REL.image, picture);
  pkg.add(`ppt/media/${picture.split('/').pop()}`, PNG);
  pkg.add(S, `${H}<p:sld ${X}><p:cSld><p:spTree>${GRP}${slideTree.replace(/IMG/g, img)}</p:spTree></p:cSld></p:sld>`, ct('presentationml.slide'));
  return pkg.build();
}

describe('PowerPoint files: names from the file that are Object property names', () => {
  it('reads a preset color named "constructor" as black', () => {
    const sp = `<p:sp><p:nvSpPr><p:cNvPr id="4" name="Rectangle 3"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(100, 100, 120, 60)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:prstClr val="constructor"/></a:solidFill></p:spPr></p:sp>`;
    const shape = readPptx(slidesFile(sp)).slides[0].contents.shapes[0];
    // (a:prstClr with a name not in ST_PresetColorVal, ECMA-376 Part 1 §20.1.10.47: none we know, black as with any other)
    expect(shape.color).toBe('#000000');
    // (as a name it knows is read)
    expect(readPptx(slidesFile(sp.replace('constructor', 'red'))).slides[0].contents.shapes[0].color).toBe('#ff0000');
  });

  it('reads an arrowhead length and width named "constructor" as medium', () => {
    const line = `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="6" name="Arrow 5"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>${xf(300, 300, 100, 0)}<a:prstGeom prst="straightConnector1"><a:avLst/></a:prstGeom><a:ln w="19050"><a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:tailEnd type="triangle" len="constructor" w="constructor"/></a:ln></p:spPr></p:cxnSp>`;
    const medium = line.replace(' len="constructor" w="constructor"', '');
    const odd = readPptx(slidesFile(line)).slides[0].contents.arrows[0];
    const med = readPptx(slidesFile(medium)).slides[0].contents.arrows[0];
    expect(Number.isFinite(odd.headLength)).toBe(true);
    expect(odd.headLength).toBe(med.headLength);
    expect(odd.headWidth).toBe(med.headWidth);
  });

  it('tells a picture stored with the extension ".constructor" as of no type it can show', () => {
    const pic = `<p:pic><p:nvPicPr><p:cNvPr id="5" name="Picture 4"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="IMG"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xf(100, 100, 80, 60)}</p:spPr></p:pic>`;
    const got = readPptx(slidesFile(pic, '../media/image1.constructor'));
    const shape = got.slides[0].contents.shapes.find((s) => s.kind === 'picture');
    expect(shape?.src ?? '').not.toMatch(/function|native code/);
  });
});

describe('X-ray Structure dialog: a label named like an Object property', () => {
  it('drags a label named "__proto__" or "constructor" as any other, without touching the object', () => {
    const offsets: Record<string, [number, number]> = {};
    moveLabelOffset(offsets, 'constructor', [1, 2], 3, 4);
    moveLabelOffset(offsets, '__proto__', [0, 0], 5, 6);
    moveLabelOffset(offsets, '__proto__', [0, 0], 1, 1);
    expect(offsets.constructor).toEqual([4, 6]);
    expect(Object.getOwnPropertyDescriptor(offsets, '__proto__')?.value).toEqual([6, 7]);
    expect(Object.getPrototypeOf(offsets)).toBe(Object.prototype);
    expect(Object.keys(offsets).sort()).toEqual(['__proto__', 'constructor']);
    const sides: Record<string, string> = {};
    putOwn(sides, '__proto__', 'left');
    expect(Object.getPrototypeOf(sides)).toBe(Object.prototype);
    expect(Object.keys(sides)).toEqual(['__proto__']);
  });

  it('finds no side or offset for a label named "constructor" that was never given one', () => {
    const sides: Record<string, string> = {};
    expect(own(sides, 'constructor')).toBeUndefined();
    expect(own(sides, 'toString')).toBeUndefined();
    putOwn(sides, 'constructor', 'right');
    expect(own(sides, 'constructor')).toBe('right');
  });
});
