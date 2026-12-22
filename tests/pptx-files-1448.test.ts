// @vitest-environment jsdom
//
// PowerPoint files (batch 1448): a layout, master or theme that can't be read costs only itself; fills taken from a
// table style, the theme or a group are said when they can't be kept; zooms with SVG pictures; pictures with their
// effects worked in; and Chemweave's own text tags, damaged. The decks are built here in code with PowerPoint's
// element names (ECMA-376 Part 1); none is a file saved by PowerPoint.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc, type Caption } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { readPictureFx } from '../src/io/picture-xml';
import { drawingColour } from '../src/io/xlsx-print';
import { themeSlotHex } from '../src/io/xlsx-view';
import { Package, PackageReader, NS, REL } from '../src/io/ooxml';
import { PartRefused } from '../src/io/xml';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
const X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const E = 12700;
const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
const xf = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x * E}" y="${y * E}"/><a:ext cx="${w * E}" cy="${h * E}"/></a:xfrm>`;
const SVG = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="20" height="10"/></svg>');
const GRAD = '<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="FFFFFF"/></a:gs><a:gs pos="100000"><a:srgbClr val="112233"/></a:gs></a:gsLst><a:lin ang="0"/></a:gradFill>';
const SOLID_PH = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';

interface Parts { slide?: string; layout?: string; layoutType?: string; unused?: string; master?: string; dk1?: string; fills?: string; tableStyles?: string }

/** A one-slide deck with these shapes on its slide, layout and master, and these theme fill styles. */
function deck(o: Parts): Uint8Array {
  const pkg = new Package();
  const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;
  const P = 'ppt/presentation.xml', M = 'ppt/slideMasters/slideMaster1.xml', S = 'ppt/slides/slide1.xml';
  pkg.relate('', REL.officeDocument, P);
  const mRel = pkg.relate(P, REL.slideMaster, 'slideMasters/slideMaster1.xml');
  const sRel = pkg.relate(P, REL.slide, 'slides/slide1.xml');
  pkg.add(P, `${H}<p:presentation ${X}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${mRel}"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="${sRel}"/></p:sldIdLst><p:sldSz cx="9144000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`, ct('presentationml.presentation.main'));
  if (o.tableStyles) {
    pkg.relate(P, REL.tableStyles, 'tableStyles.xml');
    pkg.add('ppt/tableStyles.xml', `${H}<a:tblStyleLst xmlns:a="${NS.a}" def="${STYLE}"><a:tblStyle styleId="${STYLE}" styleName="Example">${o.tableStyles}</a:tblStyle></a:tblStyleLst>`, ct('presentationml.tableStyles'));
  }
  pkg.relate(M, REL.theme, '../theme/theme1.xml');
  pkg.add('ppt/theme/theme1.xml', `${H}<a:theme xmlns:a="${NS.a}" name="Example"><a:themeElements><a:clrScheme name="Example"><a:dk1>${o.dk1 ?? '<a:srgbClr val="000000"/>'}</a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:accent1><a:srgbClr val="4472C4"/></a:accent1></a:clrScheme>` +
    `<a:fontScheme name="Example"><a:majorFont><a:latin typeface="Arial"/></a:majorFont><a:minorFont><a:latin typeface="Arial"/></a:minorFont></a:fontScheme><a:fmtScheme name="Example"><a:fillStyleLst>${o.fills ?? ''}</a:fillStyleLst></a:fmtScheme></a:themeElements></a:theme>`, ct('theme'));
  let list = '';
  const layout = (n: number, name: string, type: string, shapes: string) => {
    const L = `ppt/slideLayouts/slideLayout${n}.xml`;
    list += `<p:sldLayoutId id="${2147483648 + n}" r:id="${pkg.relate(M, REL.slideLayout, `../slideLayouts/slideLayout${n}.xml`)}"/>`;
    pkg.relate(L, REL.slideMaster, '../slideMasters/slideMaster1.xml');
    pkg.add(L, `${H}<p:sldLayout ${X}${type ? ` type="${type}"` : ''}><p:cSld name="${name}"><p:spTree>${GRP}${shapes}</p:spTree></p:cSld></p:sldLayout>`, ct('presentationml.slideLayout'));
  };
  layout(1, 'Used Layout', o.layoutType ?? '', o.layout ?? '');
  if (o.unused) layout(2, 'Unused Layout', '', o.unused);
  pkg.add(M, `${H}<p:sldMaster ${X}><p:cSld><p:spTree>${GRP}${o.master ?? ''}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1"/><p:sldLayoutIdLst>${list}</p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="4400"/></a:lvl1pPr></p:titleStyle><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`, ct('presentationml.slideMaster'));
  pkg.relate(S, REL.slideLayout, '../slideLayouts/slideLayout1.xml');
  pkg.add(S, `${H}<p:sld ${X}><p:cSld><p:spTree>${GRP}${o.slide ?? ''}</p:spTree></p:cSld></p:sld>`, ct('presentationml.slide'));
  return pkg.build();
}
const STYLE = '{9D7B26C5-4107-4FEC-AEDC-1716B250EE53}';
const box = (id: number, name: string, fill: string, style = '') => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(100, 100, 80, 60)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${fill}</p:spPr>${style}</p:sp>`;
const RED = '<a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>';
const title = (name = 'Title 1') => `<p:sp><p:nvSpPr><p:cNvPr id="9" name="${name}"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>${xf(40, 30, 200, 60)}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody></p:sp>`;
const styled = (idx: number) => `<p:style><a:lnRef idx="0"><a:schemeClr val="accent1"/></a:lnRef><a:fillRef idx="${idx}"><a:schemeClr val="accent1"/></a:fillRef></p:style>`;

/** The reader failing (as a mistake in it would) where it asks an element `at` picks for its attribute `attr`. */
function faultAt(attr: string, at: (el: Element) => boolean, make: () => Error = () => new TypeError('a fault in the reader')): void {
  const real = Element.prototype.getAttribute;
  vi.spyOn(Element.prototype, 'getAttribute').mockImplementation(function (this: Element, name: string) {
    if (name === attr && at(this)) throw make();
    return real.call(this, name);
  });
}
const named = (el: Element, tag: string, name: string) => el.localName === tag && el.attributes.getNamedItem('name')?.value === name;
afterEach(() => { vi.restoreAllMocks(); });

describe('a layout, master or theme that can\'t be read', () => {
  const slide = box(2, 'Box', RED);

  it('a used and an unused layout each cost only themselves', () => {
    for (const name of ['Used Layout', 'Unused Layout']) {
      const bytes = deck({ slide, layout: title(), unused: title() });
      faultAt('name', (el) => named(el, 'cSld', name));
      const got = readPptx(bytes);
      vi.restoreAllMocks();
      expect(got.slides[0].contents.shapes).toHaveLength(1);
      expect(got.warnings.filter((w) => /could not be read/.test(w)), name).toEqual(['A slide layout could not be read and was left out; its slides use the nearest usual layout.']);
      // the other layout is still there
      expect(got.master.layouts?.map((l) => l.name)).toEqual([name === 'Used Layout' ? 'Unused Layout' : 'Used Layout']);
    }
  });

  it('a master whose text styles or theme fail still opens the slides', () => {
    for (const [attr, tag, note] of [['sz', 'defRPr', /slide master could not be read/], ['typeface', 'latin', /theme could not be read/]] as const) {
      const bytes = deck({ slide, master: title('Master Title') });
      faultAt(attr, (el) => el.localName === tag);
      const got = readPptx(bytes);
      vi.restoreAllMocks();
      expect(got.slides, tag).toHaveLength(1);
      expect(got.slides[0].contents.shapes, tag).toHaveLength(1);
      expect(got.warnings.some((w) => note.test(w)), tag).toBe(true);
    }
  });

  it('a theme whose fonts or one color can\'t be read keeps its other colors, and the shapes filled with them', () => {
    const themed = box(3, 'Themed', '<a:solidFill><a:schemeClr val="accent1"/></a:solidFill>');
    const colorOf = (s: { look?: unknown }) => JSON.stringify(s).toLowerCase();
    for (const [attr, at] of [['typeface', (el: Element) => el.localName === 'latin'], ['val', (el: Element) => el.parentElement?.localName === 'accent1']] as const) {
      const bytes = deck({ slide: slide + themed });
      faultAt(attr, at);
      const got = readPptx(bytes);
      vi.restoreAllMocks();
      expect(got.slides[0].contents.shapes, attr).toHaveLength(2);
      expect(colorOf(got.slides[0].contents.shapes[1]), attr).toContain('4472c4');
      expect(got.warnings.some((w) => /theme could not be read/.test(w)), attr).toBe(true);
    }
  });

  it('a theme whose colors can\'t be read at all has Office\'s usual ones', () => {
    const files = unzipSync(deck({ slide: box(3, 'Themed', '<a:solidFill><a:schemeClr val="accent2"/></a:solidFill>') }));
    files['ppt/theme/theme1.xml'] = strToU8(strFromU8(files['ppt/theme/theme1.xml']).replace(/<a:clrScheme.*<\/a:clrScheme>/s, ''));
    // (Office's 2013 to 2022 theme: accent 2 is ED7D31)
    expect(JSON.stringify(readPptx(zipSync(files)).slides[0].contents.shapes).toLowerCase()).toContain('ed7d31');
  });

  it('a master whose title style can\'t be read still has the footer the slides show', () => {
    const footer = '<p:sp><p:nvSpPr><p:cNvPr id="8" name="Footer"/><p:cNvSpPr/><p:nvPr><p:ph type="ftr"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Example Lab</a:t></a:r></a:p></p:txBody></p:sp>';
    const bytes = deck({ slide: slide + footer });
    faultAt('sz', (el) => el.localName === 'defRPr');
    expect(readPptx(bytes).master.footer).toBe('Example Lab');
  });

  it('a layout that fails at its kind or its Hide Background Graphics costs only itself', () => {
    for (const attr of ['type', 'showMasterSp']) {
      for (const name of ['Used Layout', 'Unused Layout']) {
        const bytes = deck({ slide, layout: title(), unused: title(), master: box(6, 'Art', RED) });
        faultAt(attr, (el) => el.localName === 'sldLayout' && !!el.getElementsByTagNameNS(NS.p, 'cSld')[0]?.attributes.getNamedItem('name')?.value.startsWith(name));
        const got = readPptx(bytes);
        vi.restoreAllMocks();
        expect(got.slides, `${attr} ${name}`).toHaveLength(1);
        expect(got.warnings.some((w) => /could not be read/.test(w)), `${attr} ${name}`).toBe(true);
      }
    }
  });

  it('artwork that can\'t be drawn is still kept in the file, with the artwork beside it drawn', () => {
    const bytes = deck({ slide, master: box(5, 'Faulty', RED) + box(6, 'Fine', RED) });
    faultAt('prst', (el) => !!el.parentElement?.parentElement?.getElementsByTagName('p:cNvPr')[0]?.attributes.getNamedItem('name')?.value.startsWith('Faulty'));
    const got = readPptx(bytes);
    expect(got.slides[0].contents.shapes).toHaveLength(1);
    expect(got.master.art?.master?.xml).toHaveLength(2);
    expect(got.master.art?.master?.contents.shapes).toHaveLength(1);
    expect(got.warnings).toContain('Some of the template\'s artwork could not be read, so it isn\'t shown here.');
  });

  it('a file the reader refuses is still refused', () => {
    const bytes = deck({ slide, layout: title() });
    faultAt('name', (el) => named(el, 'cSld', 'Used Layout'), () => new PartRefused('a part this reader refuses'));
    expect(() => readPptx(bytes)).toThrow('a part this reader refuses');
    vi.restoreAllMocks();
    const files = unzipSync(bytes);
    files['ppt/slideLayouts/slideLayout1.xml'] = strToU8('<broken>');
    expect(() => readPptx(zipSync(files))).toThrow('is not readable XML');
  });
});

describe('fills taken from a table style, the theme or a group', () => {
  const cell = (t: string, own = '') => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1800"/><a:t>${t}</a:t></a:r></a:p></a:txBody><a:tcPr>${own}</a:tcPr></a:tc>`;
  const table = (own = '') => `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="9" name="Table 8"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="1270000" y="1270000"/><a:ext cx="2438400" cy="370840"/></p:xfrm>` +
    `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr><a:tableStyleId>${STYLE}</a:tableStyleId></a:tblPr><a:tblGrid><a:gridCol w="1219200"/><a:gridCol w="1219200"/></a:tblGrid><a:tr h="370840">${cell('A', own)}${cell('B', own)}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
  const whole = (fill: string) => `<a:wholeTbl><a:tcStyle><a:tcBdr/>${fill}</a:tcStyle></a:wholeTbl>`;
  const NOTE = 'Gradient, pattern and picture fills from table styles came in as plain colors or were left out.';
  const PATT = '<a:pattFill prst="pct10"><a:fgClr><a:srgbClr val="000000"/></a:fgClr><a:bgClr><a:srgbClr val="FFFFFF"/></a:bgClr></a:pattFill>';

  it('says a table style\'s gradient, pattern or theme gradient, and nothing where it doesn\'t show', () => {
    const ref = '<a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef>';
    const notes = (o: Parts) => readPptx(deck(o)).warnings;
    expect(notes({ slide: table(), tableStyles: whole(`<a:fill>${GRAD}</a:fill>`) })).toEqual([NOTE]);
    expect(notes({ slide: table(), tableStyles: whole(`<a:fill>${PATT}</a:fill>`) })).toEqual([NOTE]);
    expect(notes({ slide: table(), tableStyles: whole(ref), fills: GRAD })).toEqual([NOTE]);
    expect(notes({ slide: table(), tableStyles: whole(ref), fills: SOLID_PH })).toEqual([]);
    expect(notes({ slide: table(), tableStyles: whole(`<a:fill>${RED}</a:fill>`) })).toEqual([]);
    // (cells with a fill of their own don't show the style's)
    expect(notes({ slide: table(RED), tableStyles: whole(`<a:fill>${GRAD}</a:fill>`) })).toEqual([]);
    // (nor does a cell under a later part of the style with a plain one)
    expect(notes({ slide: table().replace('<a:tblPr>', '<a:tblPr bandRow="1">'), tableStyles: whole(`<a:fill>${GRAD}</a:fill>`) + whole(`<a:fill>${RED}</a:fill>`).replace(/wholeTbl/g, 'band1H') })).toEqual([]);
  });

  it('says a shape\'s fill from the theme that is no plain color, and one from its group', () => {
    const notes = (slide: string, fills = '') => readPptx(deck({ slide, fills })).warnings;
    const theme = 'Gradient, pattern and picture fills that shapes take from the theme came in as plain colors.';
    expect(notes(box(2, 'Box', '', styled(1)), GRAD)).toEqual([theme]);
    expect(notes(box(2, 'Box', '', styled(1)), SOLID_PH)).toEqual([]);
    expect(notes(box(2, 'Box', '', styled(0)), GRAD)).toEqual([]);
    expect(notes(box(2, 'Box', RED, styled(1)), GRAD)).toEqual([]);
    const group = (fill: string, inner: string) => `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="7" name="Group 6"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>${xf(100, 100, 80, 60).replace('</a:xfrm>', `<a:chOff x="${100 * E}" y="${100 * E}"/><a:chExt cx="${80 * E}" cy="${60 * E}"/></a:xfrm>`)}${fill}</p:grpSpPr>${inner}</p:grpSp>`;
    const from = 'Fills that shapes take from their group came in as plain colors or were left out.';
    const taking = box(2, 'Box', '<a:grpFill/><a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln>');
    expect(notes(group(RED, taking))).toEqual([from]);
    expect(notes(group(RED, group('<a:grpFill/>', taking)))).toEqual([from]);
    // (a group with no fill gives none)
    expect(notes(group('<a:noFill/>', taking))).toEqual([]);
    expect(notes(group('', taking))).toEqual([]);
  });
});

describe('a system color whose last color is damaged', () => {
  it('is white for the window\'s and black for the rest, in every reader', () => {
    const el = (xml: string) => new DOMParser().parseFromString(xml.replace(/^<([\w:]+)/, `<$1 xmlns:a="${NS.a}"`), 'application/xml').documentElement;
    const sys = (val: string, last: string) => `<a:sysClr val="${val}" lastClr="${last}"/>`;
    const got = readPptx(deck({
      dk1: sys('window', 'bad'),
      slide: box(2, 'Box', `<a:solidFill>${sys('window', 'zz')}</a:solidFill>`) + box(3, 'Box', `<a:solidFill>${sys('windowText', '123456')}</a:solidFill>`) + box(4, 'Box', '<a:solidFill><a:schemeClr val="tx1"/></a:solidFill>'),
    }));
    expect(got.slides[0].contents.shapes.map((s) => (s.fillColor ?? s.color)?.toLowerCase())).toEqual(['#ffffff', '#123456', '#ffffff']);
    expect(drawingColour(el(sys('window', 'bad')), [])?.toLowerCase()).toBe('#ffffff');
    // (no source needed: FFFFFF is the color white, not a structure)
    expect(themeSlotHex(el(sys('window', 'bad')))).toBe('FFFFFF');
    expect(readPictureFx(el(`<a:blip><a:duotone>${sys('windowText', 'bad')}${sys('window', 'bad')}</a:duotone></a:blip>`), null).fx?.recolor).toEqual({ kind: 'tint', dark: '#000000', light: '#ffffff' });
  });
});

describe('zooms and pictures drawn from an SVG', () => {
  const pic = { kind: 'picture' as const, x1: 20, y1: 20, x2: 100, y2: 60, px: { w: 20, h: 10 }, src: SVG };

  it('a Summary Zoom and a Slide Zoom with SVG pictures stay PowerPoint\'s zooms, and come back as the SVG', async () => {
    const [a, b, c] = [new Doc(), new Doc(), new Doc()];
    const d = Deck.design(new Doc(), { w: 720, h: 405 });
    a.bulk(() => a.addShape({ ...pic, link: '#slide=2', zoom: { summary: true, back: true } }));
    b.bulk(() => b.addShape({ ...pic, link: '#slide=3', zoom: { back: true } }));
    const bytes = await writePptx({ size: d.size, master: d.master, sections: [{ name: 'Summary', count: 1 }, { name: 'Examples', count: 2 }], slides: [a, b, c].map((doc, i) => ({ id: i + 1, doc, layout: 'blank', notes: '' })) }, opts);
    const files = unzipSync(bytes);
    expect(strFromU8(files['ppt/slides/slide1.xml'])).toContain('Requires="psuz"');
    expect(strFromU8(files['ppt/slides/slide2.xml'])).toContain('Requires="pslz"');
    const got = readPptx(bytes);
    for (const [i, zoom] of [[0, { summary: true, back: true }], [1, { back: true }]] as const) {
      expect(got.slides[i].contents.shapes).toHaveLength(1);
      expect(got.slides[i].contents.shapes[0].zoom).toMatchObject(zoom);
      expect(got.slides[i].contents.shapes[0].src).toBe(SVG);
    }
    // each picture the slides name is in the file
    const r = new PackageReader(bytes);
    for (const s of ['ppt/slides/slide1.xml', 'ppt/slides/slide2.xml']) {
      for (const m of strFromU8(files[s]).matchAll(/r:embed="([^"]+)"/g)) expect(r.bytes(r.rels(s).get(m[1])!.target)).not.toBeNull();
    }
  });

  it('a zoom keeps its picture\'s crop, turn, alt text, border, shadow and effects, in PowerPoint\'s frame too', async () => {
    const JPG = 'data:image/png;base64,' + btoa(String.fromCharCode(...PNG));
    const set = { crop: { l: 0.25, t: 0.1, r: 0, b: 0 }, rot: 30, alt: 'Alt words', look: { line: 2, lineColor: '#ff0000', shadow: 'soft' as const }, fx: { sharpen: 0.5, bright: 0.2 } };
    for (const src of [SVG, JPG]) for (const zoom of [{ back: true }, { summary: true, back: true }]) {
      const d = Deck.design(new Doc(), { w: 720, h: 405 });
      const [a, b] = [new Doc(), new Doc()];
      a.bulk(() => a.addShape({ ...pic, ...set, src, link: '#slide=2', zoom }));
      const baked = new Uint8Array([...PNG, 7]);
      const bytes = await writePptx({ size: d.size, master: d.master, sections: [{ name: 'Summary', count: 1 }, { name: 'Examples', count: 1 }], slides: [a, b].map((doc, i) => ({ id: i + 1, doc, layout: 'blank', notes: '' })) }, { ...opts, async bakePicture() { return baked; } });
      const files = unzipSync(bytes);
      const xml = strFromU8(files['ppt/slides/slide1.xml']);
      const frame = /<mc:Choice.*<\/mc:Choice>/s.exec(xml)![0];
      expect(frame).toContain('<a:srcRect l="25000" t="10000" r="0" b="0"/>');
      expect(frame).toMatch(/<a:ln w="25400"><a:solidFill><a:srgbClr val="ff0000"/i);
      expect(frame).toContain('<a:outerShdw');
      if (!zoom.summary) expect(frame).toContain('descr="Alt words"');
      // PowerPoint shows the picture with its sharpening worked in
      const shown = new PackageReader(bytes);
      expect(shown.bytes(shown.rels('ppt/slides/slide1.xml').get(/r:embed="([^"]+)"/.exec(frame)![1])!.target)).toEqual(baked);
      const got = readPptx(bytes).slides[0].contents.shapes[0];
      expect(got).toMatchObject({ ...set, src, zoom });
    }
  });

  it('a zoom with no border of its own comes back with none', async () => {
    const d = Deck.design(new Doc(), { w: 720, h: 405 });
    const [a, b] = [new Doc(), new Doc()];
    a.bulk(() => a.addShape({ ...pic, name: 'Line\nbreak', link: '#slide=2', zoom: { back: true } }));
    const got = readPptx(await writePptx({ size: d.size, master: d.master, slides: [a, b].map((doc, i) => ({ id: i + 1, doc, layout: 'blank', notes: '' })) }, opts)).slides[0].contents.shapes[0];
    expect(got.look?.line).toBeUndefined();
    expect(got.name).toBe('Line\nbreak');
  });

  it('an SVG picture with its sharpening worked in is saved though it can\'t be drawn as a PNG', async () => {
    const doc = new Doc();
    const d = Deck.design(new Doc(), { w: 720, h: 405 });
    doc.bulk(() => doc.addShape({ ...pic, fx: { sharpen: 0.5 } }));
    const svgToPng = vi.fn(async (): Promise<Uint8Array> => { throw new Error('cannot draw it'); });
    const bytes = await writePptx({ size: d.size, master: d.master, slides: [{ layout: 'blank', doc, notes: '' }] }, { ...opts, svgToPng, async bakePicture() { return PNG; } });
    expect(svgToPng).not.toHaveBeenCalled();
    const back = readPptx(bytes).slides[0].contents.shapes[0];
    expect(back?.src).toBe(SVG);
    expect(back?.fx?.sharpen).toBe(0.5);
  });
});

describe('text settings kept in Chemweave\'s own tags, damaged', () => {
  /** A slide's XML saved with a caption whose first run and paragraph keep these. */
  async function saved(set: (c: Omit<Caption, 'id'>) => void): Promise<string> {
    const doc = new Doc();
    const d = Deck.design(new Doc(), { w: 720, h: 405 });
    const c: Omit<Caption, 'id'> = { x: 40, y: 40, justify: 'left', runs: [{ text: 'Example', underline: true }], paras: [{}] };
    set(c);
    doc.bulk(() => doc.addCaption(c));
    const bytes = await writePptx({ size: d.size, master: d.master, slides: [{ layout: 'blank', doc, notes: '' }] }, opts);
    return strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']);
  }
  const ok = (xml: string) => !new DOMParser().parseFromString(xml, 'application/xml').getElementsByTagName('parsererror').length;
  const looks = { c: null, f: null, sh: false, un: true, sk: false, p: 0, nf: false, tr: null };

  it('are left out one by one, so the slide is still readable, and the good ones stay', async () => {
    const bad = ['<a:broken', '</a:rPr>', '<a:latin typeface="Arial"/><p:evil/>', '<a:sp/>', 'text', '<a:ea r:embed="rId99"/>', 7];
    for (const key of ['a', 'fill', 'fx', 'ul', 'lat', 'ea', 'sym', 'cs', 'end']) {
      for (const v of [...bad, ...(key === 'a' ? [' b="1"', ' x="1" x="2"', ' noProof="1"><a:ln/', '/><a:x '] : [])]) {
        const good = key === 'sym' ? { ea: '<a:ea typeface="Symbol"/>' } : { sym: '<a:sym typeface="Symbol"/>' };
        const xml = await saved((c) => { c.runs[0].pfx = JSON.stringify({ ...looks, ...good, [key]: v }); });
        expect(ok(xml), `${key}: ${v}`).toBe(true);
        expect(xml, `${key}: ${v}`).toContain('typeface="Symbol"');
        expect(xml).not.toMatch(/evil|broken|rId99/);
      }
    }
    for (const pfx of ['null', '7', '"text"', '[]', '{"c":5}', '{']) expect(ok(await saved((c) => { c.runs[0].pfx = pfx; })), pfx).toBe(true);
    const whole = await saved((c) => { c.runs[0].pfx = JSON.stringify({ ...looks, a: ' altLang="fr-FR" noProof="1"', fill: GRAD, ul: '<a:uFillTx/>', cs: '' }); });
    expect(whole).toContain('altLang="fr-FR" noProof="1"');
    expect(whole).toContain('<a:gradFill>');
    expect(whole).toContain('<a:uFillTx/>');
  });

  it('a paragraph\'s and a text box\'s frame too', async () => {
    const sig = JSON.stringify(['bullet', 0, 0, false, '', '', 'left']);
    for (const k of [{ a: ' x="' }, { bu: '<a:buClr>' }, { marL: '1" y="' }, { indent: '"' }, { lvl: '1"' }, { lvl: 99 }, { a: ' rtl="1"' }]) {
      const xml = await saved((c) => { c.paras = [{ list: 'bullet', ppx: JSON.stringify({ sig, ...k }) }]; });
      expect(ok(xml), JSON.stringify(k)).toBe(true);
      expect(xml).not.toContain('lvl="99"');
      if (k.a === ' rtl="1"') expect(xml).toContain('rtl="1"');
      const plain = await saved((c) => { c.paras = [{ ppx: JSON.stringify({ sig: sig.replace('bullet', ''), ...k }) }]; });
      expect(ok(plain), JSON.stringify(k)).toBe(true);
    }
    const frame = { x: 40, y: 40, wrap: null, boxH: null, fit: null, dir: null, rot: null };
    const xfrm = '<a:xfrm><a:off x="1" y="2"/><a:ext cx="3" cy="4"/></a:xfrm>';
    for (const at of [{ x: 'a' }, { y: undefined }, { wrap: 'a' }, { boxH: 'a' }, { x: 1e300 }]) {
      expect(await saved((c) => { c.wrap = 100; c.boxH = 50; c.pbox = JSON.stringify({ ...frame, xf: xfrm, bp: '<a:bodyPr/>', ...at }); }), JSON.stringify(at)).not.toMatch(/NaN|e\+|Infinity/);
    }
    for (const k of [{ xf: '<a:xfrm', bp: '<a:bodyPr/>' }, { xf: xfrm, bp: '<a:bodyPr>' }, { xf: xfrm }, null]) {
      expect(ok(await saved((c) => { c.pbox = JSON.stringify(k && { ...frame, ...k }); })), JSON.stringify(k)).toBe(true);
    }
  });
});
