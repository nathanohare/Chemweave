// @vitest-environment jsdom
//
// PowerPoint reader and writer low-severity fixes (batch PowerPoint 13). One describe block for each
// item taken. Every file here is built in the test itself (simulated, not made by PowerPoint). The
// markup follows ECMA-376 Part 1 (DrawingML, PresentationML) and Part 3 (markup compatibility); the
// pictures follow the PNG specification (ISO/IEC 15948).

import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync, zipSync, strFromU8, zlibSync } from 'fflate';
import { Doc, type Shape, type Pattern, type OleMark } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx, inChosen, unwrapAlt } from '../src/io/pptx-read';
import { bgXml } from '../src/io/pptx-background';
import { isPlaceholderPng, placeholderPng } from '../src/io/picture-placeholder';
import { Package, NS, REL, kids } from '../src/io/ooxml';
import { crc32 } from '../src/render/emf-read';
import { guideProblems } from '../scripts/lint-ui-text.mjs';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = {
  async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: { x1: b.x1 - 1, y1: b.y1 - 1, x2: b.x2 + 1, y2: b.y2 + 1 } } : null; },
  async svgToPng() { return PNG; },
};
const E = 12700;
const X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;
const NS_A14 = 'http://schemas.microsoft.com/office/drawing/2010/main';
const NS_M = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
const NS_MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
const xf = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x * E}" y="${y * E}"/><a:ext cx="${w * E}" cy="${h * E}"/></a:xfrm>`;

/**
 * A one-slide deck as PowerPoint saves one, its slide holding `tree` (and `bg` before it), its layout `layoutTree`,
 * with `media` as ppt/media/image1.png, which the slide relates to as rIdImg.
 */
function powerPointDeck(tree: string, o: { layoutTree?: string; bg?: string; media?: Uint8Array } = {}): Uint8Array {
  const pkg = new Package();
  pkg.defaultType('png', 'image/png');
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
  pkg.add(L, `${H}<p:sldLayout ${X} type="obj" preserve="1"><p:cSld name="Title and Content"><p:spTree>${GRP}${o.layoutTree ?? ''}</p:spTree></p:cSld></p:sldLayout>`, ct('presentationml.slideLayout'));
  const S = 'ppt/slides/slide1.xml';
  pkg.relate(S, REL.slideLayout, '../slideLayouts/slideLayout1.xml');
  if (o.media) {
    pkg.add('ppt/media/image1.png', o.media);
    pkg.relate(S, REL.image, '../media/image1.png', false, 'rIdImg');
  }
  pkg.add(S, `${H}<p:sld ${X} xmlns:mc="${NS_MC}" xmlns:a14="${NS_A14}" xmlns:m="${NS_M}"><p:cSld>${o.bg ?? ''}<p:spTree>${GRP}${tree}</p:spTree></p:cSld></p:sld>`, ct('presentationml.slide'));
  return pkg.build();
}
const textBox = (body: string, w = 300) => `<p:sp><p:nvSpPr><p:cNvPr id="4" name="TextBox 3"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xf(100, 100, w, 80)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/>${body}</p:txBody></p:sp>`;
const run = (t: string, sz = 1800) => `<a:r><a:rPr lang="en-US" sz="${sz}"/><a:t>${t}</a:t></a:r>`;

/** A deck of one slide made by `make`, saved here. */
async function saved(make: (d: Doc) => void, extra: Partial<PptxOptions> = {}): Promise<Record<string, Uint8Array>> {
  const host = new Doc();
  const d = Deck.blank(host);
  d.attach();
  d.setLayout('blank');
  host.edit('make', () => make(host));
  const data: DeckData = { size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: d.docOf(i), notes: s.notes })) };
  return unzipSync(await writePptx(data, { ...opts, ...extra }));
}

describe('PowerPoint writer ▸ a shape pattern with no fill of ours', () => {
  const patterned = (pattern: string) => saved((d) => { d.addShape({ kind: 'geo', geo: 'rect', x1: 100, y1: 100, x2: 200, y2: 160, color: '#000000', filled: true, fillColor: '#ff0000', pattern: pattern as Pattern } as Omit<Shape, 'id'>); });

  it('writes a PowerPoint preset kept from a file by its own name, and never prst="undefined"', async () => {
    // (dkDnDiag is one of PowerPoint's preset patterns: ECMA-376 Part 1, ST_PresetPatternVal)
    const xml = strFromU8((await patterned('dkDnDiag'))['ppt/slides/slide1.xml']);
    expect(xml).toContain('<a:pattFill prst="dkDnDiag">');
    expect(xml).not.toContain('undefined');
  });

  it('writes a word that is no pattern at all as the plain fill', async () => {
    const xml = strFromU8((await patterned('notAPattern'))['ppt/slides/slide1.xml']);
    expect(xml).not.toContain('pattFill');
    expect(xml).not.toContain('undefined');
    expect(xml).toContain('<a:srgbClr val="FF0000"');
  });
});

describe('PowerPoint reader ▸ a line break written as _x000B_ inside a run', () => {
  it('reads it as a line break of the same paragraph, and _x005F_x000B_ as the typed text', () => {
    const got = readPptx(powerPointDeck(textBox(`<a:p>${run('First line_x000B_Second line')}</a:p><a:p>${run('Typed _x005F_x000B_ here')}</a:p>`)));
    const cap = [...got.slides[0].contents.captions.values()][0];
    const text = cap.runs.map((r) => r.text).join('');
    expect(text).toBe('First line\nSecond line\nTyped _x000B_ here');
    // (three lines: the second a line of the first paragraph, as an a:br makes one: ECMA-376 Part 1, 21.1.2.2.1)
    expect(cap.paras?.[1]?.soft).toBe(true);
    expect(cap.paras?.[2]?.soft).toBeFalsy();
  });
});

describe('PowerPoint reader ▸ room beside an equation wider than 10,000 en spaces of the text', () => {
  it('is as wide as the equation', () => {
    // a 1 pt run, then an equation of 300 letters at 40 pt (well over 5,000 pt wide)
    const eq = `<a14:m><m:oMathPara><m:oMath><m:r><a:rPr lang="en-US" sz="4000"/><m:t>${'W'.repeat(300)}</m:t></m:r></m:oMath></m:oMathPara></a14:m>`;
    const got = readPptx(powerPointDeck(textBox(`<a:p>${run('a', 100)}${eq}</a:p>`, 9000))).slides[0].contents;
    const math = [...got.shapes.values()].find((s) => s.math)!;
    const width = Math.abs(math.x2 - math.x1);
    expect(width).toBeGreaterThan(5000);
    const room = [...got.captions.values()].flatMap((c) => c.runs).filter((r) => r.text.startsWith('\u2002'));
    expect(room).toHaveLength(1);
    // (an en space is half its size wide)
    expect(room[0].text.length * (room[0].size ?? 0) / 2).toBeGreaterThanOrEqual(width - 1);
  });
});

describe('PowerPoint reader ▸ mc:AlternateContent nested past the levels read', () => {
  const parse = (depth: number) => {
    const open = '<mc:AlternateContent><mc:Fallback>'.repeat(depth), close = '</mc:Fallback></mc:AlternateContent>'.repeat(depth);
    const xml = `<p:txBody xmlns:p="${NS.p}" xmlns:a="${NS.a}" xmlns:mc="${NS_MC}"><a:p>${open}<a:r><a:t>Deep</a:t></a:r>${close}</a:p></p:txBody>`;
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const p = doc.getElementsByTagNameNS(NS.a, 'p')[0];
    return { read: unwrapAlt(kids(p)).some((k) => k.localName === 'r'), counted: inChosen(doc.getElementsByTagNameNS(NS.a, 't')[0]) };
  };

  it('counts the words the reader reads, nine levels deep and ten', () => {
    expect(parse(9)).toEqual({ read: true, counted: true });
    // (ten deep the reader reads nothing there, and the words check counts nothing)
    expect(parse(10)).toEqual({ read: false, counted: false });
  });
});

/** A one-pixel PNG of the given colour type and pixel bytes (ISO/IEC 15948, 11.2.2 IHDR), with a palette when given. */
function onePixel(colourType: number, pixel: number[], plte?: number[]): Uint8Array {
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const v = new DataView(out.buffer);
    v.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13);
  new DataView(ihdr.buffer).setUint32(0, 1);
  new DataView(ihdr.buffer).setUint32(4, 1);
  ihdr[8] = 8;
  ihdr[9] = colourType;
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), ...(plte ? [chunk('PLTE', new Uint8Array(plte))] : []), chunk('IDAT', zlibSync(new Uint8Array([1, ...pixel]))), chunk('IEND', new Uint8Array(0))];
  const png = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { png.set(p, at); at += p.length; }
  return png;
}

describe('PowerPoint reader ▸ the gray stand-in written again by another program', () => {
  it('is known for the stand-in in any encoding of one light gray pixel', () => {
    expect(isPlaceholderPng(placeholderPng())).toBe(true);
    expect(isPlaceholderPng(onePixel(6, [0xee, 0xee, 0xee, 255]))).toBe(true);
    expect(isPlaceholderPng(onePixel(0, [0xee]))).toBe(true);
    expect(isPlaceholderPng(onePixel(3, [1], [0, 0, 0, 0xee, 0xee, 0xee]))).toBe(true);
    // (another colour, see-through, or a picture of its own)
    expect(isPlaceholderPng(onePixel(2, [0xee, 0xee, 0xed]))).toBe(false);
    expect(isPlaceholderPng(onePixel(6, [0xee, 0xee, 0xee, 0]))).toBe(false);
    expect(isPlaceholderPng(PNG)).toBe(false);
  });

  it('is not kept as the structure\'s picture when PowerPoint has written it again', async () => {
    const boom = async () => { throw new Error('no picture'); };
    const files = await saved((d) => { const a = d.addAtom(300, 300), b = d.addAtom(330, 300); d.addBond(a.id, b.id); }, { picture: boom, svgToPng: boom, notes: [] });
    const gray = placeholderPng();
    let n = 0;
    for (const [k, v] of Object.entries(files)) {
      if (/^ppt\/media\/.*\.png$/.test(k) && v.length === gray.length && v.every((b, i) => b === gray[i])) { files[k] = onePixel(6, [0xee, 0xee, 0xee, 255]); n++; }
    }
    expect(n).toBe(1);
    expect(readPptx(zipSync(files)).picKept?.size ?? 0).toBe(0);
  });
});

describe('PowerPoint reader ▸ fills it leaves out are said', () => {
  const cell = (fill: string) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p>${run('1a')}</a:p></a:txBody><a:tcPr>${fill}</a:tcPr></a:tc>`;
  const table = (fill: string) => `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Table 3"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${100 * E}" y="${100 * E}"/><a:ext cx="${200 * E}" cy="${40 * E}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="${200 * E}"/></a:tblGrid><a:tr h="${40 * E}">${cell(fill)}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;

  it('a table cell\'s picture fill, and its gradient fill', () => {
    const pic = readPptx(powerPointDeck(table('<a:blipFill><a:blip r:embed="rIdImg"/><a:stretch><a:fillRect/></a:stretch></a:blipFill>'), { media: PNG }));
    expect(pic.warnings).toContain('Picture fills in table cells were left out.');
    const grad = readPptx(powerPointDeck(table('<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="FF0000"/></a:gs><a:gs pos="100000"><a:srgbClr val="0000FF"/></a:gs></a:gsLst><a:lin ang="0"/></a:gradFill>')));
    expect(grad.warnings).toContain('Gradient and pattern fills in table cells came in as no fill.');
    // (a plain one says nothing)
    const plain = readPptx(powerPointDeck(table('<a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>')));
    expect(plain.warnings.filter((w) => w.includes('table cells'))).toEqual([]);
  });

  it('a placeholder\'s picture fill that it has from its layout', () => {
    // the layout's content placeholder has a picture fill; the slide's, with no fill of its own, shows it
    // (a placeholder takes the properties it doesn't set from the placeholder it matches)
    const ph = (spPr: string, text: string) => `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Content Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr><p:spPr>${spPr}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p>${text}</a:p></p:txBody></p:sp>`;
    const layoutTree = ph(`${xf(50, 100, 400, 300)}<a:blipFill><a:blip r:embed="rIdMissing"/><a:stretch><a:fillRect/></a:stretch></a:blipFill>`, '');
    const got = readPptx(powerPointDeck(ph('', run('Results')), { layoutTree }));
    expect(got.warnings).toContain('Picture fills in shapes were left out.');
    // (and one whose own fill is none shows none: nothing to say)
    const none = readPptx(powerPointDeck(ph('<a:noFill/>', run('Results')), { layoutTree }));
    expect(none.warnings).not.toContain('Picture fills in shapes were left out.');
  });
});

describe('PowerPoint background ▸ a tiled picture that is cropped', () => {
  const tiled = `<p:bg><p:bgPr><a:blipFill dpi="0" rotWithShape="1"><a:blip r:embed="rIdImg"/><a:srcRect l="10000" t="20000" r="5000" b="0"/><a:tile tx="0" ty="0" sx="100000" sy="100000" flip="none" algn="tl"/></a:blipFill><a:effectLst/></p:bgPr></p:bg>`;

  it('keeps its crop on opening, says it shows uncropped, and saves it again', () => {
    const got = readPptx(powerPointDeck('', { bg: tiled, media: PNG }));
    const bg = got.slides[0].background;
    expect(bg?.kind === 'picture' && bg.fit).toBe('tile');
    // (srcRect's sides are thousandths of a percent: ECMA-376 Part 1, 20.1.10.40 ST_Percentage)
    expect(bg?.kind === 'picture' && bg.crop).toEqual({ l: 0.1, t: 0.2, r: 0.05, b: 0 });
    expect(got.warnings.some((w) => w.includes('tiled background picture'))).toBe(true);
    const xml = bgXml(bg!, 960, 540, { id: 'rId9' });
    expect(xml).toContain('<a:srcRect l="10000" t="20000" r="5000" b="0"/>');
    expect(xml).toContain('<a:tile ');
  });
});

describe('PowerPoint writer ▸ a ChemDraw object hidden part by part, then as a whole', () => {
  it('opens again with each part\'s own Hide', async () => {
    const PROG = 'ChemDraw.Document.6.0';
    const mark: OleMark = { id: 1, prog: PROG, hidden: true };
    const textPic: Partial<PptxOptions> = {
      async picture() { return { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>', box: { x1: 190, y1: 190, x2: 260, y2: 210 } }; },
      chemdrawObjects: true,
    };
    const files = await saved((d) => { d.addCaption({ x: 200, y: 200, runs: [{ text: 'inside' }], justify: 'left', ole: mark, hidden: true }); }, textPic);
    const slide = strFromU8(files['ppt/slides/slide1.xml']);
    // (still in the file, hidden as a whole)
    expect(slide).toContain('<p:graphicFrame>');
    const cap = [...readPptx(zipSync(files)).slides[0].contents.captions.values()].find((c) => c.runs.some((r) => r.text === 'inside'));
    expect(cap?.ole?.hidden).toBe(true);
    expect(cap?.hidden).toBe(true);
  });
});

describe('UI text check ▸ the User Guide', () => {
  it('finds "worked out" for "calculated" (S26), as in the app\'s own text', () => {
    const root = mkdtempSync(join(tmpdir(), 'guide-'));
    mkdirSync(join(root, 'docs/guide'), { recursive: true });
    writeFileSync(join(root, 'docs/guide/example.md'), 'Torsion charts are worked out with a force field.\nThe mass is **calculated** from the formula.\n');
    expect(guideProblems(root).map((p: { line: number; rule: string; found: string }) => `${p.line} ${p.rule}:${p.found}`)).toEqual(['1 S26:worked out']);
  });
});
