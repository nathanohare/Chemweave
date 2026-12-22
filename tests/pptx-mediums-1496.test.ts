// @vitest-environment jsdom
//
// PowerPoint files, medium findings of coordinators issue 1496: what a deck made in PowerPoint has
// that came in changed or was dropped without a word (picture corrections worked in already,
// background pictures' recolor, table cells' no fill, theme colors, black and not-bold text, tables
// with no lines, placeholders' fills, outline widths from the theme, a box round an equation, small
// blank lines, and the room for a structure in a table cell).
// Every file here is built in the test (ECMA-376 Part 1, the sections named at each test).

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc, type Shape, type TableData } from '../src/model';
import { defaultMaster } from '../src/deck/deck';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx, type PptxRead } from '../src/io/pptx-read';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { readDocx } from '../src/io/docx';
import { Package, NS, REL } from '../src/io/ooxml';
import { layoutTable } from '../src/table';
import { layoutText } from '../src/text/layout';
import { arialWidth } from '../src/text-metrics';
import { styledRuns, slideCellLook, withSlideStyle } from '../src/deck/table-styles';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = {
  async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: b } : null; },
  async svgToPng() { return PNG; },
};
const measure = (t: string, s: number, _f: string, st: string) => arialWidth(t, s, /bold/.test(st));
const X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const E = 12700;
const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
const xf = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x * E}" y="${y * E}"/><a:ext cx="${w * E}" cy="${h * E}"/></a:xfrm>`;
const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;
const S = 'ppt/slides/slide1.xml';
const rect = '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
const solid = (hex: string) => `<a:solidFill><a:srgbClr val="${hex}"/></a:solidFill>`;

interface More {
  parts?: { path: string; bytes: Uint8Array; type?: string }[];
  /** The theme's six accents, its fmtScheme's contents, and its text color (dk1). */
  accents?: string[]; fmt?: string; dk1?: string;
  /** The slide's background, and shapes on the layout. */
  bg?: string; layout?: string;
  /** What the color map has for bg1 and tx1, and the slide's p:timing. */
  bg1?: string; tx1?: string; timing?: string;
}

/** A one-slide deck as PowerPoint saves one, with `body` in the slide's shape tree; the ids of `parts` (pictures) are handed to it and to `bg`. */
function deck(body: (rids: string[]) => string, more: More = {}): Uint8Array {
  const pkg = new Package();
  pkg.defaultType('png', 'image/png');
  pkg.relate('', REL.officeDocument, 'ppt/presentation.xml');
  const P = 'ppt/presentation.xml';
  const mRel = pkg.relate(P, REL.slideMaster, 'slideMasters/slideMaster1.xml');
  const sRel = pkg.relate(P, REL.slide, 'slides/slide1.xml');
  pkg.add(P, `${H}<p:presentation ${X}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${mRel}"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="${sRel}"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`, ct('presentationml.presentation.main'));
  const M = 'ppt/slideMasters/slideMaster1.xml';
  pkg.relate(M, REL.theme, '../theme/theme1.xml');
  const accents = (more.accents ?? ['4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47']).map((c, i) => `<a:accent${i + 1}><a:srgbClr val="${c}"/></a:accent${i + 1}>`).join('');
  pkg.add('ppt/theme/theme1.xml', `${H}<a:theme xmlns:a="${NS.a}" name="Office Theme"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:srgbClr val="${more.dk1 ?? '000000'}"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2>${accents}</a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Arial"/></a:majorFont><a:minorFont><a:latin typeface="Arial"/></a:minorFont></a:fontScheme><a:fmtScheme name="Office">${more.fmt ?? ''}</a:fmtScheme></a:themeElements></a:theme>`, ct('theme'));
  const lRel = pkg.relate(M, REL.slideLayout, '../slideLayouts/slideLayout1.xml');
  const other = '<a:lvl1pPr><a:defRPr sz="1800"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill></a:defRPr></a:lvl1pPr>';
  pkg.add(M, `${H}<p:sldMaster ${X}><p:cSld><p:spTree>${GRP}</p:spTree></p:cSld><p:clrMap bg1="${more.bg1 ?? 'lt1'}" tx1="${more.tx1 ?? 'dk1'}" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>` +
    `<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="${lRel}"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle>${other}</p:otherStyle></p:txStyles></p:sldMaster>`, ct('presentationml.slideMaster'));
  const L = 'ppt/slideLayouts/slideLayout1.xml';
  pkg.relate(L, REL.slideMaster, '../slideMasters/slideMaster1.xml');
  pkg.add(L, `${H}<p:sldLayout ${X} type="${more.layout ? 'titleOnly' : 'blank'}" preserve="1"><p:cSld name="Layout"><p:spTree>${GRP}${more.layout ?? ''}</p:spTree></p:cSld></p:sldLayout>`, ct('presentationml.slideLayout'));
  pkg.relate(S, REL.slideLayout, '../slideLayouts/slideLayout1.xml');
  const rids = (more.parts ?? []).map((p) => { pkg.add(p.path, p.bytes, p.type); return pkg.relate(S, REL.image, '../' + p.path.slice('ppt/'.length)); });
  const bg = (more.bg ?? '').replace('RID', rids[0] ?? '');
  pkg.add(S, `${H}<p:sld ${X}><p:cSld>${bg}<p:spTree>${GRP}${body(rids)}</p:spTree></p:cSld>${more.timing ?? ''}</p:sld>`, ct('presentationml.slide'));
  return pkg.build();
}

/** The deck as read, saved again. */
async function saveAgain(got: PptxRead): Promise<Uint8Array> {
  const d = new Doc();
  d.style = { ...got.master.drawing };
  d.restoreContents(got.slides[0].contents);
  const s = got.slides[0];
  return writePptx({ size: got.size, master: got.master, slides: [{ id: 1, layout: s.layout, doc: d, notes: '', ...(s.background ? { background: s.background } : {}), ...(s.anims ? { anims: s.anims } : {}) }] } as DeckData, opts);
}
const slideOf = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)[S]);
const withSlide = (bytes: Uint8Array, change: (xml: string) => string): Uint8Array => {
  const files = unzipSync(bytes);
  const was = strFromU8(files[S]), now = change(was);
  expect(now).not.toBe(was);
  return zipSync(Object.fromEntries(Object.entries({ ...files, [S]: strToU8(now) }).map(([k, v]) => [k, new Uint8Array(v)])));
};
const shapes = (got: PptxRead) => got.slides[0].contents.shapes;
const PNG_PART = { path: 'ppt/media/image1.png', bytes: PNG };

/** A PowerPoint table (21.1.3.13 tbl): each cell its text's XML and what its tcPr holds. */
const tableXml = (style: string | null, flags: string, rows: { t: string; pr?: string }[][]) => `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Table 3"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>` +
  `<p:xfrm><a:off x="${50 * E}" y="${50 * E}"/><a:ext cx="${200 * E}" cy="${90 * E}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr${flags}>${style ? `<a:tableStyleId>${style}</a:tableStyleId>` : ''}</a:tblPr>` +
  `<a:tblGrid>${rows[0].map(() => `<a:gridCol w="${100 * E}"/>`).join('')}</a:tblGrid>${rows.map((row) => `<a:tr h="${30 * E}">${row.map((c) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p>${c.t}</a:p></a:txBody><a:tcPr>${c.pr ?? ''}</a:tcPr></a:tc>`).join('')}</a:tr>`).join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
const r = (text: string, attrs = '', inner = '') => `<a:r><a:rPr lang="en-US"${attrs}>${inner}</a:rPr><a:t>${text}</a:t></a:r>`;
const plainRows = (head: { t: string; pr?: string } = { t: r('A') }) => [[head, { t: r('B') }], [{ t: r('1') }, { t: r('2') }], [{ t: r('3') }, { t: r('4') }]];
const MEDIUM2_1 = '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}';
const tableOf = (got: PptxRead): TableData => shapes(got).find((s) => s.kind === 'table')!.table!;
/** A cell's text as shown: its runs with its style's look. */
const shown = (t: TableData, row: number, col: number) => styledRuns(t.rows[row][col].runs, slideCellLook(t, row, col));
const fillShown = (t: TableData, row: number, col: number) => (t.rows[row][col].noFill ? undefined : t.rows[row][col].fill ?? slideCellLook(t, row, col)?.fill);
/** A table saved from here on a slide. */
async function saveTable(t: TableData): Promise<Uint8Array> {
  const doc = new Doc();
  doc.style = { ...defaultMaster().drawing } as Doc['style'];
  const lay = layoutTable(t, doc.style.captionSize, measure);
  doc.edit('table', () => { doc.addShape({ kind: 'table', x1: 100, y1: 120, x2: 100 + lay.width, y2: 120 + lay.height, table: t }); });
  return writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] }, opts);
}

describe('PowerPoint picture corrections that are worked into the picture already', () => {
  // [MS-ODRAWXML] 2.3.1.x: a14:imgLayer names the original, and lists the effects worked into the picture the blip shows
  const picture = (rid: string, layer: string, live = '') => `<p:pic><p:nvPicPr><p:cNvPr id="4" name="Picture 3"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}">${live}<a:extLst><a:ext uri="{BEBA8EAE-BF5A-486C-A8C5-ECC9F3942E4B}">` +
    `<a14:imgProps xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main"><a14:imgLayer r:embed="${layer}"><a14:imgEffect><a14:brightnessContrast bright="40000" contrast="-20000"/></a14:imgEffect></a14:imgLayer></a14:imgProps></a:ext></a:extLst></a:blip><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xf(100, 100, 80, 60)}${rect}</p:spPr></p:pic>`;
  const WDP = { path: 'ppt/media/hdphoto1.wdp', bytes: new Uint8Array([0x49, 0x49, 0xbc, 1, 0, 0, 0, 0]), type: 'image/vnd.ms-photo' };
  const PNG2 = { path: 'ppt/media/image2.png', bytes: new Uint8Array([...PNG, 1, 2, 3]) };

  it('are not applied again when the original is an HD Photo, which isn\'t shown here', async () => {
    const got = readPptx(deck(([a, b]) => picture(a, b), { parts: [PNG_PART, WDP] }));
    expect(shapes(got)[0].kind).toBe('picture');
    expect(shapes(got)[0].fx).toBeUndefined();
    expect(slideOf(await saveAgain(got))).not.toContain('<a:lum');
  });

  it('leave the live ones on the picture', () => {
    const got = readPptx(deck(([a, b]) => picture(a, b, '<a:lum bright="10000"/>'), { parts: [PNG_PART, WDP] }));
    expect(shapes(got)[0].fx).toEqual({ bright: 0.1 });
  });

  it('are settings again when the original comes in', () => {
    const got = readPptx(deck(([a, b]) => picture(a, b), { parts: [PNG_PART, PNG2] }));
    expect(shapes(got)[0].fx).toEqual({ bright: 0.4, contrast: -0.2 });
    expect(shapes(got)[0].src!.length).toBeGreaterThan(readPptx(deck(([a]) => picture(a, 'none'), { parts: [PNG_PART] })).slides[0].contents.shapes[0].src!.length);
  });

  it('stay worked in when the picture has live ones too, which the original would need both of', () => {
    const got = readPptx(deck(([a, b]) => picture(a, b, '<a:lum bright="10000"/>'), { parts: [PNG_PART, PNG2] }));
    expect(shapes(got)[0].fx).toEqual({ bright: 0.1 });
    const plain = readPptx(deck(([a]) => picture(a, 'none'), { parts: [PNG_PART] }));
    expect(shapes(got)[0].src).toBe(shapes(plain)[0].src);
  });

  it('are not applied again in a Word document either, and the picture stays', async () => {
    const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PKG = 'http://schemas.openxmlformats.org/package/2006';
    const word = (layer: string, live = '') => zipSync(Object.fromEntries(Object.entries({
      '[Content_Types].xml': strToU8(`${H}<Types xmlns="${PKG}/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="wdp" ContentType="image/vnd.ms-photo"/></Types>`),
      '_rels/.rels': strToU8(`${H}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`),
      'word/_rels/document.xml.rels': strToU8(`${H}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rA" Type="${R}/image" Target="media/a.png"/><Relationship Id="rB" Type="http://schemas.microsoft.com/office/2007/relationships/hdphoto" Target="media/${layer}"/></Relationships>`),
      'word/media/a.png': PNG, 'word/media/b.png': PNG2.bytes, 'word/media/b.wdp': WDP.bytes,
      'word/document.xml': strToU8(`${H}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ${X} xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body><w:p><w:r><w:drawing><wp:inline><wp:extent cx="${80 * E}" cy="${60 * E}"/><wp:docPr id="1" name="Photo"/>` +
        `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">${picture('rA', 'rB', live).replace(/<(\/?)p:/g, '<$1pic:')}</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p></w:body></w:document>`),
    }).map(([k, v]) => [k, new Uint8Array(v)])));
    const read = async (layer: string, live?: string) => { const { doc } = await readDocx(word(layer, live)); return Object.values(doc.objects).find((o) => o.kind === 'picture'); };
    const hd = await read('b.wdp');
    expect(hd).toBeDefined();
    expect(hd).not.toHaveProperty('fx');
    expect(await read('b.wdp', '<a:lum bright="10000"/>')).toMatchObject({ fx: { bright: 0.1 } });
    expect(await read('b.png')).toMatchObject({ fx: { bright: 0.4, contrast: -0.2 } });
  });
});

describe('a slide background picture with corrections or a new color', () => {
  // 20.1.8.13 blip: its effects, in a background's blipFill (20.1.8.14)
  const bg = (fx: string) => `<p:bg><p:bgPr><a:blipFill dpi="0" rotWithShape="1"><a:blip r:embed="RID">${fx}</a:blip><a:srcRect/><a:stretch><a:fillRect/></a:stretch></a:blipFill><a:effectLst/></p:bgPr></p:bg>`;
  const read = (fx: string) => readPptx(deck(() => '', { parts: [PNG_PART], bg: bg(fx) }));

  it('keeps them, and saves them back', async () => {
    const wash = read('<a:lum bright="70000" contrast="-70000"/>');
    expect(wash.slides[0].background).toMatchObject({ kind: 'picture', fx: { recolor: { kind: 'washout' } } });
    const grey = read('<a:alphaModFix amt="60000"/><a:grayscl/>');
    expect(grey.slides[0].background).toMatchObject({ kind: 'picture', transparency: 0.4, fx: { recolor: { kind: 'grey' } } });
    const saved = await saveAgain(grey);
    expect(slideOf(saved)).toContain('<a:grayscl/>');
    expect(slideOf(saved).match(/alphaModFix/g)).toHaveLength(1);
    expect(readPptx(saved).slides[0].background).toEqual(grey.slides[0].background);
  });

  it('keeps a theme background picture\'s tint, in the color it is used with (phClr)', () => {
    const got = read('<a:duotone><a:schemeClr val="accent1"/><a:srgbClr val="FFFFFF"/></a:duotone>');
    expect(got.slides[0].background).toMatchObject({ fx: { recolor: { kind: 'tint', dark: '#4472c4', light: '#ffffff' } } });
    const pkg = unzipSync(deck(() => '', { parts: [PNG_PART], bg: '<p:bg><p:bgRef idx="1001"><a:schemeClr val="accent2"/></p:bgRef></p:bg>', fmt: '<a:bgFillStyleLst><a:blipFill><a:blip r:embed="rId1"><a:duotone><a:schemeClr val="phClr"/><a:prstClr val="white"/></a:duotone></a:blip><a:stretch/></a:blipFill></a:bgFillStyleLst>' }));
    pkg['ppt/theme/_rels/theme1.xml.rels'] = strToU8(`${H}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL.image}" Target="../media/image1.png"/></Relationships>`);
    pkg['ppt/theme/theme1.xml'] = strToU8(strFromU8(pkg['ppt/theme/theme1.xml']).replace('<a:theme ', `<a:theme xmlns:r="${NS.r}" `));
    const theme = readPptx(zipSync(Object.fromEntries(Object.entries(pkg).map(([k, v]) => [k, new Uint8Array(v)]))));
    expect(theme.slides[0].background).toMatchObject({ kind: 'picture', fx: { recolor: { kind: 'tint', dark: '#ed7d31', light: '#ffffff' } } });
  });

  it('says when it has one that isn\'t kept, and takes damaged ones without failing', () => {
    expect(read('<a:hsl hue="0" sat="50000" lum="0"/>').warnings.some((w) => /background picture/.test(w))).toBe(true);
    expect(read('<a:lum bright="x"/><a:duotone/>').slides[0].background).toMatchObject({ kind: 'picture' });
  });
});

describe('a table cell set to No Fill in PowerPoint', () => {
  // 21.1.3.17 tcPr: an a:noFill of its own is over the table style's fill
  it('stays without a fill in a default-style table, here and saved', async () => {
    const got = readPptx(deck(() => tableXml(MEDIUM2_1, ' firstRow="1" bandRow="1"', plainRows({ t: r('A'), pr: '<a:noFill/>' }))));
    const t = tableOf(got);
    expect(t.style).toBe('pp-medium2-1');
    expect(fillShown(t, 0, 0)).toBeUndefined();
    expect(fillShown(t, 0, 1)).toBe('#4472c4');
    const saved = await saveAgain(got);
    expect(/<a:tcPr[^>]*>(?:(?!<\/a:tcPr>).)*<a:noFill\/><\/a:tcPr>/.test(slideOf(saved))).toBe(true);
    expect(fillShown(tableOf(readPptx(saved)), 0, 0)).toBeUndefined();
    // (and with its words changed in PowerPoint)
    const edited = tableOf(readPptx(withSlide(saved, (x) => x.replace('<a:t>4</a:t>', '<a:t>5</a:t>'))));
    expect(edited.rows[2][1].runs[0].text).toBe('5');
    expect(fillShown(edited, 0, 0)).toBeUndefined();
    expect(fillShown(edited, 0, 1)).toBe('#4472c4');
  });

  it('is no mark on a cell its style leaves unfilled', () => {
    const t = tableOf(readPptx(deck(() => tableXml('{5940675A-B579-460E-94D1-54222C63F5DA}', '', plainRows({ t: r('A'), pr: '<a:noFill/>' })))));
    expect(t.rows[0][0].noFill).toBeUndefined();
  });

  it('stays so in a ChemDraw file saved here', () => {
    const doc = new Doc();
    doc.edit('table', () => { doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: 100, y2: 40, table: { cols: [50, 50], rows: [[{ runs: [{ text: 'A' }], noFill: true }, { runs: [{ text: 'B' }] }], [{ runs: [{ text: '1' }] }, { runs: [{ text: '2' }] }]], head: 1, lines: 'acs', style: 'pp-medium2-1' } }); });
    const back = [...readCdxml(writeCdxml(doc)).doc.shapes.values()].find((s) => s.kind === 'table')!.table!;
    expect(back.style).toBe('pp-medium2-1');
    expect(back.rows.map((row) => row.map((c) => !!c.noFill))).toEqual([[true, false], [false, false]]);
  });
});

describe('PowerPoint\'s default table style in a deck with its own theme colors', () => {
  // the accents of the theme Office has had since 2023: its accent 1 is 156082
  const accents = ['156082', 'E97132', '196B24', '0F9ED5', 'A02B93', '4EA72E'];
  const xml = tableXml(MEDIUM2_1, ' firstRow="1" bandRow="1"', plainRows());

  it('comes in and is saved in the theme\'s accent, its header text white and bold', async () => {
    const got = readPptx(deck(() => xml, { accents }));
    const t = tableOf(got);
    expect(fillShown(t, 0, 0)).toBe('#156082');
    expect(shown(t, 0, 0)[0]).toMatchObject({ color: '#ffffff', bold: true });
    expect(fillShown(t, 1, 0)).toBeDefined();
    expect(fillShown(t, 1, 0)).not.toBe(fillShown(t, 2, 0));
    expect(t).toMatchObject({ style: 'pp-medium2-1', styleColor: '#156082', look: { bandRows: true } });
    expect(got.warnings.filter((w) => /table/i.test(w))).toEqual([]);
    const saved = await saveAgain(got);
    expect(slideOf(saved)).toContain('156082');
    expect(slideOf(saved)).not.toContain('4472C4');
    expect(slideOf(saved)).toContain(MEDIUM2_1);
    expect(tableOf(readPptx(saved))).toEqual(t);
  });

  it('keeps the style itself where the theme\'s colors are the style\'s', () => {
    expect(tableOf(readPptx(deck(() => xml))).style).toBe('pp-medium2-1');
  });

  it('keeps the style of a table saved here when one cell\'s fill was changed in PowerPoint', async () => {
    const saved = await saveTable({ cols: [60, 60], rows: [[{ runs: [{ text: 'A' }] }, { runs: [{ text: 'B' }] }], [{ runs: [{ text: '1' }] }, { runs: [{ text: '2' }] }]], head: 1, lines: 'acs', style: 'pp-medium2-1' });
    const t = tableOf(readPptx(withSlide(saved, (x) => x.replace(/<a:solidFill><a:srgbClr val="4472C4"\/><\/a:solidFill><\/a:tcPr>/, `${solid('00B050')}</a:tcPr>`))));
    expect(t.style).toBe('pp-medium2-1');
    expect(t.rows[0][0].fill?.toLowerCase()).toBe('#00b050');
  });

  it('keeps the theme\'s color through copying as CDXML, and in another style of the same accent', () => {
    const t = tableOf(readPptx(deck(() => xml, { accents })));
    const doc = new Doc();
    doc.edit('table', () => { doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: 100, y2: 50, table: t }); });
    const again = [...readCdxml(writeCdxml(doc)).doc.shapes.values()].find((s) => s.table)?.table;
    expect(again).toMatchObject({ style: 'pp-medium2-1', styleColor: '#156082' });
    expect(slideCellLook(withSlideStyle(t, 'pp-light1-1'), 0, 0)?.lines.top?.color).toBe('#156082');
    expect(withSlideStyle(t, 'pp-light1-2').styleColor).toBeUndefined();
  });

  it('is black in a deck with black for the style with no accent, and its dark text color in another', () => {
    const plain = tableXml('{073A0DAA-6AF3-43AB-8588-CEC1D06C72B9}', ' firstRow="1"', plainRows());
    expect(fillShown(tableOf(readPptx(deck(() => plain))), 0, 0)).toBe('#000000');
    expect(fillShown(tableOf(readPptx(deck(() => plain, { dk1: '1B2A3C' }))), 0, 0)).toBe('#1b2a3c');
  });
});

describe('a placeholder\'s fill and outline', () => {
  const nv = '<p:nvSpPr><p:cNvPr id="2" name="Title 1"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>';
  const text = `<p:txBody><a:bodyPr/><a:lstStyle/><a:p>${r('Results', '', solid('FFFFFF'))}</a:p></p:txBody>`;
  const title = (spPr: string, body = text) => `<p:sp>${nv}<p:spPr>${spPr}</p:spPr>${body}</p:sp>`;
  const box = (got: PptxRead) => shapes(got).filter((s) => s.kind === 'rect' || s.kind === 'geo');

  it('comes in as a box behind its text, once, and is saved', async () => {
    const got = readPptx(deck(() => title(`${xf(40, 20, 400, 60)}${solid('1F3864')}<a:ln w="25400">${solid('FF0000')}</a:ln>`), { layout: title(xf(40, 20, 400, 60)) }));
    expect(box(got)).toHaveLength(1);
    const b = box(got)[0];
    expect(b).toMatchObject({ x1: 40, y1: 20, x2: 440, y2: 80, filled: true, fillColor: '#1f3864', color: '#ff0000', lineWidth: 2 });
    const c = got.slides[0].contents.captions;
    expect(c).toHaveLength(1);
    expect(c[0].ph).toBe('title');
    expect(c[0].runs[0].color?.toLowerCase()).toBe('#ffffff');
    expect(b.stack ?? 0).toBeLessThanOrEqual(c[0].stack ?? 0);
    const saved = await saveAgain(got);
    expect(slideOf(saved)).toContain('1F3864');
    const again = readPptx(saved);
    expect(box(again)).toHaveLength(1);
    expect(again.slides[0].contents.captions).toHaveLength(1);
  });

  it('is its layout\'s where it has none of its own, and none where it says so', () => {
    const layout = title(`${xf(40, 20, 400, 60)}${solid('1F3864')}`);
    const got = readPptx(deck(() => title(''), { layout }));
    expect(box(got)).toHaveLength(1);
    expect(box(got)[0]).toMatchObject({ x1: 40, y1: 20, x2: 440, y2: 80, filled: true, color: '#1f3864' });
    expect(box(readPptx(deck(() => title('<a:noFill/>'), { layout })))).toHaveLength(0);
  });

  it('keeps a gradient', () => {
    const grad = '<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="112233"/></a:gs><a:gs pos="100000"><a:srgbClr val="445566"/></a:gs></a:gsLst><a:lin ang="0"/></a:gradFill>';
    const got = readPptx(deck(() => title(`${xf(40, 20, 400, 60)}${grad}`), { layout: title(xf(40, 20, 400, 60)) }));
    expect(box(got)).toHaveLength(1);
    expect(box(got)[0]).toMatchObject({ fill: 'gradient', fillColor: '#112233', fill2: '#445566' });
    expect(box(got)[0].text).toBeUndefined();
  });

  it('puts its outline together from its own and its layout\'s, and keeps one behind text saved here', async () => {
    const layout = title(`${xf(40, 20, 400, 60)}<a:ln w="63500">${solid('FF0000')}<a:prstDash val="dash"/></a:ln>`);
    const got = readPptx(deck(() => title(`<a:ln>${solid('00B050')}</a:ln>`), { layout }));
    expect(box(got)).toHaveLength(1);
    expect(box(got)[0]).toMatchObject({ color: '#00b050', lineWidth: 5, dashed: true });
    expect(box(got)[0].filled).toBeUndefined();
    // a fill given in PowerPoint to a title saved here
    const saved = await saveAgain(readPptx(deck(() => title(''), { layout: title(xf(40, 20, 400, 60)) })));
    const filled = withSlide(saved, (x) => x.replace(/(<p:ph type="title"[\s\S]*?<p:spPr>(?:<a:xfrm.*?<\/a:xfrm>)?)/, `$1${solid('1F3864')}`).replace(/(<p:ph type="title"[\s\S]*?)<p:spPr\/>/, `$1<p:spPr>${solid('1F3864')}</p:spPr>`));
    expect(box(readPptx(filled)).map((b) => b.color)).toEqual(['#1f3864']);
  });

  it('stays behind the placeholder while that has no text, here and saved', async () => {
    const none = '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-US"/></a:p></p:txBody>';
    const got = readPptx(deck(() => title(`${xf(40, 20, 400, 60)}${solid('1F3864')}`, none), { layout: title(xf(40, 20, 400, 60)) }));
    expect(box(got)).toHaveLength(1);
    const xml = slideOf(await saveAgain(got));
    expect(xml.indexOf('1F3864')).toBeGreaterThan(0);
    expect(xml.indexOf('<p:ph type="title"')).toBeGreaterThan(xml.indexOf('1F3864'));
  });

  it('adds nothing to a plain one', () => {
    expect(shapes(readPptx(deck(() => title(''), { layout: title(xf(40, 20, 400, 60)) })))).toHaveLength(0);
  });
});

describe('an animation of a filled title or equation box', () => {
  // 19.5 timing: effects of the shape 2, with what the target holds beside it (`inner`: a paragraph, or p:bg)
  const effect = (id: number, node: string, inner = '') => `<p:par><p:cTn id="${id}" presetID="10" presetClass="entr" presetSubtype="0" fill="hold" grpId="0" nodeType="${node}"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>` +
    `<p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="${id + 1}" dur="700"/><p:tgtEl><p:spTgt spid="2">${inner}</p:spTgt></p:tgtEl></p:cBhvr></p:animEffect></p:childTnLst></p:cTn></p:par>`;
  const timing = (effects: string, build = '') => `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>` +
    `<p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="4" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>${effects}</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>` +
    `</p:childTnLst></p:cTn></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst><p:bldLst><p:bldP spid="2" grpId="0"${build}/></p:bldLst></p:timing>`;
  const title = `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title 1"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>${xf(40, 20, 400, 60)}${solid('1F3864')}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p>${r('Results')}</a:p></p:txBody></p:sp>`;
  const M = 'http://schemas.openxmlformats.org/officeDocument/2006/math', A14 = 'http://schemas.microsoft.com/office/drawing/2010/main';
  const equation = `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Rectangle 1"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(50, 50, 200, 80)}${rect}${solid('FFE699')}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a14:m xmlns:a14="${A14}"><m:oMathPara xmlns:m="${M}"><m:oMath><m:r><a:rPr lang="en-US" sz="2000"/><m:t>x+y</m:t></m:r></m:oMath></m:oMathPara></a14:m></a:p></p:txBody></p:sp>`;
  /** Each animation: what it is of (the box, the text or the equation), how it starts and how long it takes. */
  const played = (got: PptxRead) => (got.slides[0].anims ?? []).map((a) => {
    const sh = a.target.kind === 'shape' ? shapes(got).find((s) => s.id === a.target.id) : undefined;
    return [a.target.kind === 'caption' ? 'text' : sh?.math ? 'equation' : sh?.kind, a.start, a.dur, a.effect];
  });

  it('brings the box in with its text, also when saved again', async () => {
    const got = readPptx(deck(() => title, { timing: timing(effect(5, 'clickEffect')) }));
    const both = [['text', 'click', 0.7, 'fade'], ['rect', 'with', 0.7, 'fade']];
    expect(played(got)).toEqual(both);
    expect(played(readPptx(await saveAgain(got)))).toEqual(both);
  });

  it('brings the box in with its equation', () => {
    expect(played(readPptx(deck(() => equation, { timing: timing(effect(5, 'clickEffect')) })))).toEqual([['equation', 'click', 0.7, 'fade'], ['rect', 'with', 0.7, 'fade']]);
  });

  it('moves the box where the box itself is animated, and leaves it where only its text is', () => {
    const para = '<p:txEl><p:pRg st="0" end="0"/></p:txEl>';
    const bg = readPptx(deck(() => title, { timing: timing(effect(5, 'clickEffect', '<p:bg/>') + effect(7, 'withEffect', para), ' build="p" animBg="1"') }));
    expect(played(bg).map((a) => a[0])).toEqual(['rect', 'text']);
    expect(played(readPptx(deck(() => title, { timing: timing(effect(5, 'clickEffect', para), ' build="p"') }))).map((a) => a[0])).toEqual(['text']);
  });

  it('adds nothing for a title without a box', () => {
    expect(played(readPptx(deck(() => title.replace(solid('1F3864'), ''), { timing: timing(effect(5, 'clickEffect')) })))).toEqual([['text', 'click', 0.7, 'fade']]);
  });
});

describe('the room for a structure in a table saved here', () => {
  const fig = { w: 60, h: 70 };
  const t: TableData = { cols: [90, 60], rows: [[{ runs: [{ text: 'product' }] }, { runs: [{ text: 'yield' }] }], [{ runs: [], fig }, { runs: [{ text: '45' }] }]], head: 1, lines: 'grid' };

  it('is kept when a cell\'s words are changed in PowerPoint', async () => {
    const got = tableOf(readPptx(withSlide(await saveTable(t), (x) => x.replace('<a:t>45</a:t>', '<a:t>54</a:t>'))));
    expect(got.rows[1][1].runs[0].text).toBe('54');
    expect(got.rows[1][0].fig).toEqual(fig);
  });

  it('is kept when a row is added or deleted there', async () => {
    const row = (x: string, text: string) => [...x.matchAll(/<a:tr .*?<\/a:tr>/g)].map((m) => m[0]).find((tr) => tr.includes(`<a:t>${text}</a:t>`))!;
    const saved = await saveTable(t);
    const added = tableOf(readPptx(withSlide(saved, (x) => { const tr = row(x, 'product'); return x.replace(tr, tr + tr.replace('>product<', '>new<').replace('>yield<', '>7<')); })));
    expect(added.rows.map((x) => x[0].fig)).toEqual([undefined, undefined, fig]);
    const deleted = tableOf(readPptx(withSlide(saved, (x) => x.replace(row(x, 'product'), ''))));
    expect(deleted.rows.map((x) => x[0].fig)).toEqual([fig]);
  });

  it('is kept when a cell\'s fill is changed there', async () => {
    const got = tableOf(readPptx(withSlide(await saveTable(t), (x) => x.replace(/<a:noFill\/><\/a:tcPr>/, `${solid('FFFF00')}</a:tcPr>`))));
    expect(got.rows[0][0].fill?.toLowerCase()).toBe('#ffff00');
    expect(got.rows[1][0].fig).toEqual(fig);
  });
});

describe('an outline that takes its width from the theme', () => {
  // 20.1.4.2.19 lnRef: its idx names one of the theme's lines (20.1.4.1.21 lnStyleLst), counted from 1
  const fmt = `<a:lnStyleLst><a:ln w="6350">${solid('000000')}<a:prstDash val="solid"/></a:ln><a:ln w="19050">${solid('000000')}<a:prstDash val="dash"/></a:ln><a:ln>${solid('000000')}</a:ln></a:lnStyleLst>`;
  const style = (idx: string) => `<p:style><a:lnRef idx="${idx}"><a:srgbClr val="203864"/></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></p:style>`;
  const box = (idx: string, ln = '') => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Rectangle 1"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(50, 50, 100, 40)}<a:prstGeom prst="hexagon"><a:avLst/></a:prstGeom>${ln}</p:spPr>${style(idx)}</p:sp>`;
  const one = (xml: string, more: More = { fmt }) => shapes(readPptx(deck(() => xml, more)))[0];

  it('has the width and dash of the theme\'s line', () => {
    expect(one(box('2'))).toMatchObject({ lineWidth: 1.5, dashed: true });
    expect(one(box('1')).lineWidth).toBe(0.5);
    expect(one(box('1')).dashed).toBeUndefined();
  });

  it('is its own where the outline says one, and 0.75 pt where nothing does', () => {
    expect(one(box('2', '<a:ln w="38100"/>')).lineWidth).toBe(3);
    expect(one(box('2', '<a:ln><a:prstDash val="solid"/></a:ln>')).dashed).toBeUndefined();
    // (a line's w is 9525 EMU, 0.75 pt, when left out: 20.1.2.2.24)
    for (const idx of ['3', '9', 'x', '-1']) expect(one(box(idx)).lineWidth).toBe(0.75);
    expect(one(box('2'), {}).lineWidth).toBe(0.75);
  });

  it('is an arrow\'s too', () => {
    const cxn = `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="2" name="Straight Arrow Connector 1"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>${xf(50, 50, 100, 0)}<a:prstGeom prst="straightConnector1"><a:avLst/></a:prstGeom><a:ln><a:tailEnd type="triangle"/></a:ln></p:spPr>${style('1')}</p:cxnSp>`;
    const a = readPptx(deck(() => cxn, { fmt: fmt.replace('6350', '31750') })).slides[0].contents.arrows[0];
    expect(a.lineWidth).toBe(2.5);
  });
});

describe('a PowerPoint table with no style and no lines', () => {
  it('has no lines here, nor when saved', async () => {
    for (const id of ['{2D5ABB26-0587-4C30-8999-92F81FD0307C}', null]) {
      const got = readPptx(deck(() => tableXml(id, ' firstRow="1"', plainRows())));
      expect(tableOf(got).lines).toBe('none');
      expect(/<a:ln[LRTB][^>]*><a:solidFill>/.test(slideOf(await saveAgain(got)))).toBe(false);
    }
  });

  it('keeps the lines its cells have', () => {
    const line = (k: string) => `<a:${k} w="12700">${solid('000000')}</a:${k}>`;
    const all = ['lnL', 'lnR', 'lnT', 'lnB'].map(line).join('');
    const got = readPptx(deck(() => tableXml('{2D5ABB26-0587-4C30-8999-92F81FD0307C}', '', plainRows().map((row) => row.map((c) => ({ ...c, pr: all }))))));
    expect(tableOf(got).lines).toBe('grid');
  });
});

describe('a filled PowerPoint box holding only an equation', () => {
  // [MS-ODRAWXML] a14:m: Office Math in a text box
  const M = 'http://schemas.openxmlformats.org/officeDocument/2006/math', A14 = 'http://schemas.microsoft.com/office/drawing/2010/main';
  const eq = `<a14:m xmlns:a14="${A14}"><m:oMathPara xmlns:m="${M}"><m:oMath><m:r><a:rPr lang="en-US" sz="2000"/><m:t>x+y</m:t></m:r></m:oMath></m:oMathPara></a14:m>`;
  const box = (spPr: string, words = '') => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Rectangle 1"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(50, 50, 200, 80)}${rect}${spPr}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p>${eq}${words}</a:p></p:txBody></p:sp>`;

  it('keeps the box, behind the equation', async () => {
    const got = readPptx(deck(() => box(`${solid('FFE699')}<a:ln w="25400">${solid('7F6000')}</a:ln>`)));
    expect(shapes(got).map((s) => s.kind)).toEqual(['rect', 'picture']);
    expect(shapes(got)[0]).toMatchObject({ filled: true, fillColor: '#ffe699', color: '#7f6000', lineWidth: 2, x1: 50, y1: 50, x2: 250, y2: 130 });
    expect(shapes(got)[1].math?.tex).toBeTruthy();
    expect(got.slides[0].contents.captions).toHaveLength(0);
    expect(got.warnings.filter((w) => /equation/i.test(w))).toEqual([]);
    const again = readPptx(await saveAgain(got));
    expect(shapes(again).map((s) => s.kind)).toEqual(['rect', 'picture']);
  });

  it('adds no box round one with neither fill nor outline, or with words beside it twice', () => {
    expect(shapes(readPptx(deck(() => box('<a:noFill/>')))).map((s) => s.kind)).toEqual(['picture']);
    const words = shapes(readPptx(deck(() => box(solid('FFE699'), r(' is the sum')))));
    expect(words.filter((s: Shape) => s.kind !== 'picture')).toHaveLength(1);
  });
});

describe('black, not-bold and theme-colored text in the cells of a styled PowerPoint table', () => {
  const head = (attrs: string, inner: string, pr = solid('DDEBF7')) => tableXml(MEDIUM2_1, ' firstRow="1" bandRow="1"', plainRows({ t: r('A', attrs, inner), pr }));

  it('keeps black text and Bold off, also saved and changed in PowerPoint', async () => {
    const got = readPptx(deck(() => head(' b="0"', solid('000000'))));
    const look = (g: PptxRead, col = 0) => shown(tableOf(g), 0, col)[0];
    expect(look(got)).toMatchObject({ color: '#000000', bold: false });
    expect(look(got, 1)).toMatchObject({ color: '#ffffff', bold: true });
    const saved = await saveAgain(got);
    expect(look(readPptx(saved))).toMatchObject({ color: '#000000', bold: false });
    const edited = readPptx(withSlide(saved, (x) => x.replace('<a:t>4</a:t>', '<a:t>5</a:t>')));
    expect(look(edited)).toMatchObject({ color: '#000000', bold: false });
    expect(look(edited, 1)).toMatchObject({ color: '#ffffff', bold: true });
  });

  it('leaves the header\'s text to its style in the saved file, not black', async () => {
    const xml = slideOf(await saveAgain(readPptx(deck(() => head('', '')))));
    const run = /<a:r><a:rPr[^>]*>((?:(?!<\/a:rPr>).)*)<\/a:rPr><a:t>B<\/a:t>/.exec(xml)![1];
    expect(run).not.toContain('000000');
  });

  it('takes a run with no color from the style, whatever the theme\'s text color is', () => {
    const got = readPptx(deck(() => head('', ''), { dk1: '222222' }));
    expect(shown(tableOf(got), 0, 0)[0].color?.toLowerCase()).toBe('#ffffff');
    expect(shown(tableOf(got), 1, 0)[0].color?.toLowerCase()).toBe('#222222');
  });

  it('keeps the theme\'s text color in a table with no style, and nothing extra on plain text', () => {
    const none = '{2D5ABB26-0587-4C30-8999-92F81FD0307C}';
    expect(tableOf(readPptx(deck(() => tableXml(none, '', plainRows()), { dk1: '222222' }))).rows[0][0].runs[0].color).toBe('#222222');
    const plain = tableOf(readPptx(deck(() => tableXml(none, '', plainRows({ t: r('A', ' b="0"', solid('000000')) }))))).rows[0][0].runs[0];
    expect(plain.color).toBeUndefined();
    expect(plain.bold).toBeUndefined();
  });

  it('gives a cell\'s text the style\'s dark color, not the light one a dark deck\'s text has', async () => {
    // (the style's text is dk1 itself, which the color map (19.3.1.6 clrMap) doesn't change: only tx1 is light here)
    const got = readPptx(deck(() => head('', '', ''), { bg1: 'dk1', tx1: 'lt1' }));
    expect(shown(tableOf(got), 1, 0)[0].color ?? '#000000').toBe('#000000');
    expect(shown(tableOf(got), 0, 0)[0].color).toBe('#ffffff');
    const again = readPptx(withSlide(await saveAgain(got), (x) => x.replace('<a:t>4</a:t>', '<a:t>5</a:t>')));
    expect(shown(tableOf(again), 1, 0)[0].color ?? '#000000').toBe('#000000');
    // a table with no style has the deck's own text color, light here
    const none = tableXml('{2D5ABB26-0587-4C30-8999-92F81FD0307C}', '', plainRows());
    expect(tableOf(readPptx(deck(() => none, { bg1: 'dk1', tx1: 'lt1' }))).rows[1][0].runs[0].color).toBe('#ffffff');
  });

  it('leaves a header\'s link in its text\'s color to the style, white', async () => {
    // (hlinkClr val="tx": the link has its text's color, as PowerPoint 2019 writes)
    const link = '<a:hlinkClick xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="" action="ppaction://hlinkshowjump?jump=nextslide"><a:extLst><a:ext uri="{A12FA001-AC4F-418D-AE19-62706E023703}"><ahyp:hlinkClr xmlns:ahyp="http://schemas.microsoft.com/office/drawing/2018/hyperlinkcolor" val="tx"/></a:ext></a:extLst></a:hlinkClick>';
    const got = readPptx(deck(() => head('', link, '')));
    const a = shown(tableOf(got), 0, 0)[0];
    expect(a).toMatchObject({ link: '#next', underline: true, color: '#ffffff' });
    const again = readPptx(withSlide(await saveAgain(got), (x) => x.replace('<a:t>4</a:t>', '<a:t>5</a:t>')));
    expect(shown(tableOf(again), 0, 0)[0]).toMatchObject({ link: '#next', underline: true, color: '#ffffff' });
    // (one with a color of its own keeps it)
    expect(shown(tableOf(readPptx(deck(() => head('', solid('FFC000') + link, '')))), 0, 0)[0].color?.toLowerCase()).toBe('#ffc000');
  });

  it('reads an older file\'s header, whose text was written black, as its style\'s', async () => {
    // (files saved before this wrote every cell's text without a color as black, and their tag has no `tc`)
    const saved = await saveTable({ cols: [60, 60], rows: [[{ runs: [{ text: 'A' }] }, { runs: [{ text: 'B' }] }], [{ runs: [{ text: '1' }] }, { runs: [{ text: '2' }] }]], head: 1, lines: 'acs', style: 'pp-medium2-1' });
    const files = unzipSync(saved);
    const tags = Object.keys(files).find((k) => /^ppt\/tags\/tag/.test(k) && strFromU8(files[k]).includes('medium2-1'))!;
    files[tags] = strToU8(strFromU8(files[tags]).replace(/&quot;tc&quot;:1,?/, ''));
    files[S] = strToU8(strFromU8(files[S]).replace(/(<a:rPr[^>]*>)(?=(?:(?!<\/a:rPr>).)*<\/a:rPr><a:t>[AB]<)/g, `$1${solid('000000')}`).replace('<a:t>2</a:t>', '<a:t>7</a:t>'));
    const t = tableOf(readPptx(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, new Uint8Array(v)])))));
    expect(t.rows[1][1].runs[0].text).toBe('7');
    expect(shown(t, 0, 0)[0].color?.toLowerCase()).toBe('#ffffff');
  });
});

describe('a blank line with a text size of its own', () => {
  // 21.1.2.2.3 endParaRPr: the size of an empty paragraph
  const box = (paras: string) => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="TextBox 1"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xf(50, 50, 300, 200)}${rect}<a:noFill/></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>${paras}</p:txBody></p:sp>`;
  const big = (t: string) => `<a:p>${r(t, ' sz="1800"')}</a:p>`;
  const gap = (sz: number) => `<a:p><a:endParaRPr lang="en-US" sz="${sz}"/></a:p>`;
  const sizes = (got: PptxRead) => {
    const c = got.slides[0].contents.captions[0];
    return layoutText(c, got.master.drawing.captionSize, measure).lines.map((l) => l.size);
  };
  const read = (paras: string) => readPptx(deck(() => box(paras)));

  it('is as tall as that, here and saved', async () => {
    const got = read(big('one') + gap(600) + big('two') + gap(600) + gap(1200) + big('three'));
    expect(sizes(got)).toEqual([18, 6, 18, 6, 12, 18]);
    const saved = await saveAgain(got);
    const sz = [...slideOf(saved).matchAll(/<a:p>(?:(?!<\/a:p>|<a:r>).)*<a:endParaRPr[^>]*sz="(\d+)"/g)].map((m) => m[1]);
    expect(sz).toEqual(['600', '600', '1200']);
    expect(sizes(readPptx(saved))).toEqual([18, 6, 18, 6, 12, 18]);
    // (with a word changed in PowerPoint, so its text is read as PowerPoint has it)
    expect(sizes(readPptx(withSlide(saved, (x) => x.replace('<a:t>two</a:t>', '<a:t>four</a:t>'))))).toEqual([18, 6, 18, 6, 12, 18]);
  });

  it('is read at the start of the box and between line breaks too', () => {
    expect(sizes(read(gap(600) + big('one')))).toEqual([6, 18]);
    const br = '<a:br><a:rPr lang="en-US" sz="600"/></a:br>';
    expect(sizes(read(`<a:p>${r('one', ' sz="1800"')}<a:br><a:rPr lang="en-US" sz="1800"/></a:br>${br}${r('two', ' sz="1800"')}</a:p>`))).toEqual([18, 6, 18]);
  });

  it('adds no run where the size is the same', () => {
    const c = read(big('one') + gap(1800) + big('two')).slides[0].contents.captions[0];
    expect(c.runs).toHaveLength(1);
  });
});
