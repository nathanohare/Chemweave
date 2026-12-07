// @vitest-environment jsdom
//
// PowerPoint and Word follow-ups (coordination issues 580, 581, 582, 588): a slide on a second
// master takes that master's placeholders and text styles; an equation in a table cell comes in
// as its text; a chart follows its slide's own color map; a table named like PowerPoint's own
// ("Table 3") keeps its name; positions in universal measures ("2in") read as lengths, not 0;
// and a long numbered list in a Word table cell is numbered all the way down. Decks and documents
// are built here in code (written as PowerPoint and Word write them, not made in either).
import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc, type TableData } from '../src/model';
import { defaultMaster } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import type { Contents } from '../src/model';
import { readModernComments, readLegacyComments } from '../src/io/pptx-comments';
import { Package, NS, REL } from '../src/io/ooxml';
import { readDocx } from '../src/io/docx';
import { groupPictures } from '../src/io/docx-read';
import { listInfo } from '../src/text/paragraphs';
import { Workbook } from '../src/sheet/workbook';
import { chartFromRange, chartData } from '../src/sheet/chart';
import { chartXml, REL_CHART } from '../src/io/xlsx-chart';
import { layoutTable } from '../src/table';
import { arialWidth } from '../src/text-metrics';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };

const X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const E = 12700;
const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
const xf = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x * E}" y="${y * E}"/><a:ext cx="${w * E}" cy="${h * E}"/></a:xfrm>`;
const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;
const CLRMAP = 'bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"';
const theme = `${H}<a:theme xmlns:a="${NS.a}" name="Example"><a:themeElements><a:clrScheme name="Example"><a:dk1><a:srgbClr val="101010"/></a:dk1><a:lt1><a:srgbClr val="F0F0F0"/></a:lt1><a:dk2><a:srgbClr val="0C2340"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="E87722"/></a:accent1><a:accent2><a:srgbClr val="0C2340"/></a:accent2><a:accent3><a:srgbClr val="3A86FF"/></a:accent3><a:accent4><a:srgbClr val="8AB17D"/></a:accent4><a:accent5><a:srgbClr val="6A4C93"/></a:accent5><a:accent6><a:srgbClr val="F2A541"/></a:accent6></a:clrScheme>` +
  '<a:fontScheme name="Example"><a:majorFont><a:latin typeface="Georgia"/></a:majorFont><a:minorFont><a:latin typeface="Georgia"/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"/></a:themeElements></a:theme>';

/** A master's title placeholder, at `x`, and the title size its text style gives. */
const masterXml = (k: number, size: number, x: number, layoutRel: string, clrMap = CLRMAP) =>
  `${H}<p:sldMaster ${X}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>${GRP}` +
  `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title ${k}"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>${xf(x, 20, 600, 80)}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-US"/></a:p></p:txBody></p:sp>` +
  `</p:spTree></p:cSld><p:clrMap ${clrMap}/><p:sldLayoutIdLst><p:sldLayoutId id="${2147483649 + k * 10}" r:id="${layoutRel}"/></p:sldLayoutIdLst>` +
  `<p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="${size * 100}"><a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr><a:defRPr sz="2400"><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr></p:bodyStyle><p:otherStyle/></p:txStyles></p:sldMaster>`;

interface SlideSpec { tree: string; after?: string; master?: 1 | 2; rels?: { type: string; target: string }[] }

/** A deck shaped like one PowerPoint saves: master 1 (titles 40 pt at x 50) and, when a slide asks, master 2 (titles 30 pt at x 200), each with a Blank layout. */
function powerPointDeck(slides: SlideSpec[], parts: Record<string, string> = {}, o: { masterClrMap?: string } = {}): Uint8Array {
  const pkg = new Package();
  pkg.relate('', REL.officeDocument, 'ppt/presentation.xml');
  const P = 'ppt/presentation.xml';
  const masters = slides.some((s) => s.master === 2) ? [1, 2] : [1];
  const mIds = masters.map((k) => pkg.relate(P, REL.slideMaster, `slideMasters/slideMaster${k}.xml`));
  const sIds = slides.map((_, i) => pkg.relate(P, REL.slide, `slides/slide${i + 1}.xml`));
  pkg.add(P, `${H}<p:presentation ${X}><p:sldMasterIdLst>${mIds.map((r, i) => `<p:sldMasterId id="${2147483648 + i * 10}" r:id="${r}"/>`).join('')}</p:sldMasterIdLst><p:sldIdLst>${sIds.map((r, i) => `<p:sldId id="${256 + i}" r:id="${r}"/>`).join('')}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`, ct('presentationml.presentation.main'));
  for (const k of masters) {
    const M = `ppt/slideMasters/slideMaster${k}.xml`;
    pkg.relate(M, REL.theme, `../theme/theme${k}.xml`);
    pkg.add(`ppt/theme/theme${k}.xml`, theme, ct('theme'));
    const lRel = pkg.relate(M, REL.slideLayout, `../slideLayouts/slideLayout${k}.xml`);
    pkg.add(M, masterXml(k, k === 1 ? 40 : 30, k === 1 ? 50 : 200, lRel, o.masterClrMap), ct('presentationml.slideMaster'));
    pkg.relate(`ppt/slideLayouts/slideLayout${k}.xml`, REL.slideMaster, `../slideMasters/slideMaster${k}.xml`);
    pkg.add(`ppt/slideLayouts/slideLayout${k}.xml`, `${H}<p:sldLayout ${X} type="titleOnly"><p:cSld name="Title Only"><p:spTree>${GRP}</p:spTree></p:cSld></p:sldLayout>`, ct('presentationml.slideLayout'));
  }
  slides.forEach((s, i) => {
    const S = `ppt/slides/slide${i + 1}.xml`;
    pkg.relate(S, REL.slideLayout, `../slideLayouts/slideLayout${s.master ?? 1}.xml`);
    for (const r of s.rels ?? []) pkg.relate(S, r.type, r.target);
    pkg.add(S, `${H}<p:sld ${X}><p:cSld><p:spTree>${GRP}${s.tree}</p:spTree></p:cSld>${s.after ?? ''}</p:sld>`, ct('presentationml.slide'));
  });
  for (const [path, xml] of Object.entries(parts)) pkg.add(path, xml, ct('drawingml.chart'));
  return pkg.build();
}

const title = (text: string) => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title 1"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;

describe('a slide on a second master (coordination issue 580)', () => {
  it('takes the second master\'s title size and title box, not the first\'s', () => {
    const got = readPptx(powerPointDeck([{ tree: title('One') }, { tree: title('Two'), master: 2 }]));
    const cap = (k: number) => [...got.slides[k].contents.captions.values()].find((c) => c.runs.some((r) => r.text === (k ? 'Two' : 'One')))!;
    // (the deck's own title size is the master's: a run at it carries none)
    expect(cap(0).runs[0].size ?? 40).toBe(40);
    expect(cap(1).runs[0].size).toBe(30);
    // (the title box is where its own master puts it: x 200, not the first master's x 50)
    expect(cap(1).x - cap(0).x).toBeGreaterThan(100);
  });

  it('shows an equation on it in that master\'s text color', () => {
    const NS_A14 = 'http://schemas.microsoft.com/office/drawing/2010/main';
    const NS_M = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
    const eq = `<a:p><a14:m xmlns:a14="${NS_A14}"><m:oMathPara xmlns:m="${NS_M}"><m:oMath><m:r><m:t>x</m:t></m:r></m:oMath></m:oMathPara></a14:m></a:p>`;
    const sp = `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title 1"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${eq}</p:txBody></p:sp>`;
    const files = unzipSync(powerPointDeck([{ tree: sp }, { tree: sp, master: 2 }]));
    const m2 = 'ppt/slideMasters/slideMaster2.xml';
    files[m2] = new Uint8Array(strToU8(strFromU8(files[m2]).replace('<a:defRPr sz="2400">', '<a:defRPr sz="2400"><a:solidFill><a:srgbClr val="C00000"/></a:solidFill>')));
    const got = readPptx(zipSync(files));
    const color = (k: number) => got.slides[k].contents.shapes.find((s) => s.math)?.math?.color?.toLowerCase();
    expect(color(1)).toBe('#c00000');
    expect(color(0)).not.toBe('#c00000');
  });
});

describe('an equation in a PowerPoint table cell (coordination issue 582)', () => {
  const NS_A14 = 'http://schemas.microsoft.com/office/drawing/2010/main';
  const NS_M = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
  const cell = (inner: string) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p>${inner}</a:p></a:txBody><a:tcPr/></a:tc>`;
  const eq = `<a14:m xmlns:a14="${NS_A14}"><m:oMathPara xmlns:m="${NS_M}"><m:oMath><m:r><a:rPr sz="1800"/><m:t>E=mc</m:t></m:r></m:oMath></m:oMathPara></a14:m>`;
  const table = (cells: string) => `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Content 3"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${100 * E}" y="${100 * E}"/><a:ext cx="${300 * E}" cy="${40 * E}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="${150 * E}"/><a:gridCol w="${150 * E}"/></a:tblGrid><a:tr h="${40 * E}">${cells}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;

  it('keeps the equation as text in its cell, and says so', () => {
    const got = readPptx(powerPointDeck([{ tree: table(cell('<a:r><a:rPr lang="en-US"/><a:t>Energy </a:t></a:r>' + eq) + cell('<a:r><a:rPr lang="en-US"/><a:t>plain</a:t></a:r>')) }]));
    const t = got.slides[0].contents.shapes.find((s) => s.kind === 'table')!.table!;
    const words = (c: number) => t.rows[0][c].runs.map((r) => r.text).join('');
    expect(words(0)).toContain('Energy');
    expect(words(0).replace(/\s+/g, '')).toContain('E=mc');
    expect(words(1)).toBe('plain');
    expect(got.warnings.some((w) => /equations in .*table cells/i.test(w))).toBe(true);
  });

  const NS_MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
  const wrapped = (choice: string, fallback: string) => `<mc:AlternateContent xmlns:mc="${NS_MC}" xmlns:a14="${NS_A14}"><mc:Choice Requires="a14">${choice}</mc:Choice><mc:Fallback>${fallback}</mc:Fallback></mc:AlternateContent>`;
  const tcWith = (inBody: string) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${inBody}</a:txBody><a:tcPr/></a:tc>`;

  it('reads PowerPoint\'s own markup, a paragraph with the equation inside mc:AlternateContent', () => {
    const para = `<a:p><a:r><a:rPr lang="en-US"/><a:t>Energy </a:t></a:r>${eq}</a:p>`;
    const got = readPptx(powerPointDeck([{ tree: table(
      tcWith(wrapped(para, '<a:p><a:r><a:rPr lang="en-US"/><a:t>Energy picture</a:t></a:r></a:p>')) +
      // (a choice with no equation: its fallback, which is the cell's text)
      tcWith(`<mc:AlternateContent xmlns:mc="${NS_MC}"><mc:Choice Requires="p14"><a:p><a:r><a:t>newer</a:t></a:r></a:p></mc:Choice><mc:Fallback><a:p><a:r><a:t>older</a:t></a:r></a:p></mc:Fallback></mc:AlternateContent>`)) }]));
    const t = got.slides[0].contents.shapes.find((s) => s.kind === 'table')!.table!;
    const words = (c: number) => t.rows[0][c].runs.map((r) => r.text).join('').replace(/\s+/g, '');
    expect(words(0)).toBe('EnergyE=mc');
    expect(words(1)).toBe('older');
    expect(got.warnings.some((w) => /equations in .*table cells/i.test(w))).toBe(true);
  });

  it('reads an equation wrapped in mc:AlternateContent inside a paragraph', () => {
    const got = readPptx(powerPointDeck([{ tree: table(tcWith(`<a:p><a:r><a:rPr lang="en-US"/><a:t>x </a:t></a:r>${wrapped(eq, '<a:r><a:t>picture</a:t></a:r>')}</a:p>`) + tcWith('<a:p><a:r><a:t>y</a:t></a:r></a:p>')) }]));
    const t = got.slides[0].contents.shapes.find((s) => s.kind === 'table')!.table!;
    expect(t.rows[0][0].runs.map((r) => r.text).join('').replace(/\s+/g, '')).toBe('xE=mc');
  });

  it('takes a cell\'s line spacing from the equation\'s own size when it comes first', () => {
    // 100% of a line before the paragraph: a line is 1.2 sizes, the size 24 pt from the equation's runs (not 18)
    const para = `<a:p><a:pPr><a:spcBef><a:spcPct val="100000"/></a:spcBef></a:pPr>${eq.replace('sz="1800"', 'sz="2400"')}</a:p>`;
    const got = readPptx(powerPointDeck([{ tree: table(tcWith(para) + tcWith('<a:p><a:r><a:t>y</a:t></a:r></a:p>')) }]));
    const t = got.slides[0].contents.shapes.find((s) => s.kind === 'table')!.table!;
    expect(t.rows[0][0].paras?.[0].spaceBefore).toBeCloseTo(28.8, 5);
  });

  it('keeps the equation of a title with no box of its own as an equation, not as text', () => {
    // the slide's title has no frame: it takes its master's, as a title's text does
    const sp = `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title 1"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p>${eq}</a:p></p:txBody></p:sp>`;
    const got = readPptx(powerPointDeck([{ tree: sp }]));
    const maths = got.slides[0].contents.shapes.filter((s) => s.math);
    expect(maths.map((s) => s.math!.tex)).toEqual(['E=mc']);
    expect(got.warnings.filter((w) => /plain text/.test(w))).toEqual([]);
  });
});

describe('a chart on a slide with its own color map (coordination issue 581)', () => {
  const MAP = (m: Record<string, string>) => `bg1="${m.bg1}" tx1="${m.tx1}" bg2="${m.bg2}" tx2="${m.tx2}" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"`;
  const LIGHT = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' };
  const DARK = { bg1: 'dk1', tx1: 'lt1', bg2: 'dk2', tx2: 'lt2' };
  const ovr = (m: Record<string, string>) => `<p:clrMapOvr><a:overrideClrMapping ${MAP(m)}/></p:clrMapOvr>`;
  const frame = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Chart 3"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${100 * E}" y="${100 * E}"/><a:ext cx="${300 * E}" cy="${200 * E}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rIdChart"/></a:graphicData></a:graphic></p:graphicFrame>`;

  /** A column chart whose series is in the theme's Text 1 color (tx1); `own` is a color map of the chart's own. */
  function chartPart(own?: Record<string, string>): string {
    const wb = new Workbook();
    [['', 'A'], ['x', 1], ['y', 3]].forEach((row, i) => row.forEach((v, j) => wb.sheet.setInput(i, j, String(v))));
    const c = chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: 2, c2: 1 }, 'column');
    const xml = chartXml(c, chartData(wb, wb.sheet, c)).replace(/<c:ser>([\s\S]*?)<c:spPr>[\s\S]*?<\/c:spPr>/, '<c:ser>$1<c:spPr><a:solidFill><a:schemeClr val="tx1"/></a:solidFill></c:spPr>');
    return own ? xml.replace('<c:chart>', `<c:clrMapOvr><a:overrideClrMapping ${MAP(own)}/></c:clrMapOvr><c:chart>`) : xml;
  }
  /** The deck with its chart's relationship id the frame names. */
  function deck(o: { after?: string; masterMap?: string; own?: Record<string, string>; tree?: string } = {}): Uint8Array {
    const bytes = powerPointDeck([{ tree: (o.tree ?? '') + frame, after: o.after, rels: [{ type: REL_CHART, target: '../charts/chart1.xml' }] }], { 'ppt/charts/chart1.xml': chartPart(o.own) }, { masterClrMap: o.masterMap });
    const files = unzipSync(bytes);
    const rels = strFromU8(files['ppt/slides/_rels/slide1.xml.rels']).replace(/Id="rId\d+"( [^>]*chart1\.xml)/, 'Id="rIdChart"$1');
    files['ppt/slides/_rels/slide1.xml.rels'] = new Uint8Array(strToU8(rels));
    return zipSync(files);
  }
  const seriesColor = (bytes: Uint8Array) => readPptx(bytes).slides[0].contents.shapes.find((s) => s.chart)?.chart?.chart.series[0].themeColor;

  it('shows a series in Text 1 in the light color a dark variant maps it to', () => {
    expect(seriesColor(deck())).toBe('#101010');
    expect(seriesColor(deck({ after: ovr(DARK) }))).toBe('#f0f0f0');
  });

  it('leaves the master\'s own color map to the theme\'s usual one, as only a slide\'s or layout\'s own override changes a chart', () => {
    // a master that maps Text 1 to Light 1, and a slide with no color map of its own
    expect(seriesColor(deck({ masterMap: MAP(DARK) }))).toBe('#101010');
  });

  it('opens a deck whose color maps name something that is no theme color ("constructor")', () => {
    const hostile = `<p:clrMapOvr><a:overrideClrMapping bg1="__proto__" tx1="constructor" bg2="toString" tx2="hasOwnProperty" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="constructor" folHlink="folHlink"/></p:clrMapOvr>`;
    const boxes = ['tx1', 'constructor', 'toString'].map((v, i) => `<p:sp><p:nvSpPr><p:cNvPr id="${10 + i}" name="Box ${i}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(10 + i * 50, 10, 40, 40)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:schemeClr val="${v}"/></a:solidFill></p:spPr></p:sp>`).join('');
    const bytes = deck({ after: hostile, tree: boxes, masterMap: MAP({ bg1: 'constructor', tx1: 'toString', bg2: 'lt2', tx2: 'dk2' }) });
    expect(() => readPptx(bytes)).not.toThrow();
    // (a name that is no theme color maps to the usual one: Text 1 is Dark 1)
    expect(seriesColor(bytes)).toBe('#101010');
  });

  it('shows a chart through its own color map, which wins over its slide\'s', () => {
    expect(seriesColor(deck({ own: DARK }))).toBe('#f0f0f0');
    expect(seriesColor(deck({ own: LIGHT, after: ovr(DARK) }))).toBe('#101010');
  });

  it('still saves a dark variant\'s chart in Text 1, so it follows the theme', async () => {
    const back = readPptx(deck({ after: ovr(DARK) }));
    const doc = new Doc();
    doc.restoreContents(back.slides[0].contents as Contents);
    const out = unzipSync(await writePptx({ size: back.size, master: back.master, slides: [{ layout: back.slides[0].layout, doc, notes: '' }] }, opts));
    const part = Object.keys(out).find((n) => /^ppt\/charts\/chart\d+\.xml$/.test(n))!;
    expect(strFromU8(out[part])).toContain('<a:schemeClr val="tx1"/>');
  });
});

describe('a table named like PowerPoint\'s own (coordination issue 588)', () => {
  const measure = (t: string, s: number, _f: string, st: string) => arialWidth(t, s, /bold/.test(st));
  async function roundTrip(name: string | undefined) {
    const t: TableData = { cols: [60, 60], rows: [[{ runs: [{ text: 'a' }] }, { runs: [{ text: 'b' }] }]], head: 0, lines: 'acs', size: 14 };
    const doc = new Doc();
    doc.style = { ...defaultMaster().drawing } as Doc['style'];
    const lay = layoutTable(t, doc.style.captionSize, measure);
    doc.edit('table', () => { doc.addShape({ kind: 'table', x1: 100, y1: 120, x2: 100 + lay.width, y2: 120 + lay.height, table: t, ...(name ? { name } : {}) }); });
    const bytes = await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] }, opts);
    return readPptx(bytes).slides[0].contents.shapes.find((s) => s.kind === 'table')!.name;
  }

  it('keeps the name "Table 3" a person gave it', async () => {
    expect(await roundTrip('Table 3')).toBe('Table 3');
  });

  it('still reads a table PowerPoint named itself as having no name of its own', async () => {
    expect(await roundTrip(undefined)).toBeUndefined();
  });
});

describe('positions in a universal measure (coordination issue 588)', () => {
  const parse = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
  const P = `xmlns:p="${NS.p}" xmlns:a="${NS.a}"`;

  it('reads a modern comment placed at "2in" as 144 points across', () => {
    const doc = parse(`<p188:cmLst xmlns:p188="http://schemas.microsoft.com/office/powerpoint/2018/8/main" ${P}><p188:cm id="{1}" authorId="{2}" created="2026-01-01T00:00:00Z"><pc:sldMkLst xmlns:pc="http://schemas.microsoft.com/office/powerpoint/2013/main/command"/><ac:deMkLst xmlns:ac="http://schemas.microsoft.com/office/drawing/2013/main/command"/><p188:pos x="2in" y="1in"/><p188:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Check</a:t></a:r></a:p></p188:txBody></p188:cm></p188:cmLst>`);
    const [c] = readModernComments(doc, new Map());
    expect(c.x).toBeCloseTo(144, 5);
    expect(c.y).toBeCloseTo(72, 5);
  });

  it('reads a standard comment placed at "2in" as 144 points across, and a plain number as before', () => {
    const doc = parse(`<p:cmLst ${P}><p:cm authorId="0" dt="2026-01-01T00:00:00.000" idx="1"><p:pos x="2in" y="800"/><p:text>Check</p:text></p:cm></p:cmLst>`);
    const [c] = readLegacyComments(doc, new Map());
    expect(c.x).toBeCloseTo(144, 5);
    // (a number is in 576ths of an inch, 8 to the point)
    expect(c.y).toBeCloseTo(100, 5);
  });

  it('still reads a plain number written as "+800", "8e2" or "1e3" as a number', () => {
    const at = (v: string) => readLegacyComments(parse(`<p:cmLst ${P}><p:cm authorId="0" dt="2026-01-01T00:00:00.000" idx="1"><p:pos x="${v}" y="0"/><p:text>Check</p:text></p:cm></p:cmLst>`), new Map())[0].x;
    expect(['800', '+800', '8e2', '1e3', '2in'].map(at)).toEqual([100, 100, 100, 125, 144]);
    const modern = (v: string) => readModernComments(parse(`<p188:cmLst xmlns:p188="http://schemas.microsoft.com/office/powerpoint/2018/8/main" ${P}><p188:cm id="{1}" authorId="{2}" created="2026-01-01T00:00:00Z"><p188:pos x="${v}" y="0"/><p188:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Check</a:t></a:r></a:p></p188:txBody></p188:cm></p188:cmLst>`), new Map())[0].x;
    expect(['12700', '+12700', '1.27e4', '1in'].map(modern)).toEqual([1, 1, 1, 72]);
  });

  it('places a picture in a Word group by its "1in" offset', () => {
    const WP = 'xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:a="' + NS.a + '"';
    const g = parse(`<wpg:wgp ${WP}><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1828800" cy="914400"/><a:chOff x="0" y="0"/><a:chExt cx="1828800" cy="914400"/></a:xfrm></wpg:grpSpPr><pic:pic><pic:spPr><a:xfrm><a:off x="1in" y="0"/><a:ext cx="0.5in" cy="0.5in"/></a:xfrm></pic:spPr></pic:pic></wpg:wgp>`).documentElement;
    const { found } = groupPictures(g);
    expect(found).toHaveLength(1);
    expect(found[0].x).toBe(914400);
    expect(found[0].w).toBe(457200);
  });
});

describe('a long numbered list in a Word table cell (coordination issue 588)', () => {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  const N = 260;
  /** `n` items, each in a list of its own that starts at 7 (Word shows 7. for every one), in one cell or in the body. */
  function wordFile(n = N, inCell = true, extra = ''): Uint8Array {
    const nums = Array.from({ length: n }, (_, i) => `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="7"/></w:lvlOverride></w:num>`).join('');
    const items = Array.from({ length: n }, (_, i) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${i + 1}"/></w:numPr></w:pPr><w:r><w:t>Item ${i}</w:t></w:r></w:p>`).join('');
    const body = !inCell ? items + '<w:p/>' : `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr>${items}</w:tc></w:tr></w:tbl><w:p/>`;
    const u = (s: string) => new Uint8Array(strToU8(s));
    return zipSync({
      '[Content_Types].xml': u('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>'),
      '_rels/.rels': u(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL_NS}officeDocument" Target="word/document.xml"/></Relationships>`),
      'word/_rels/document.xml.rels': u(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId2" Type="${REL_NS}numbering" Target="numbering.xml"/></Relationships>`),
      'word/document.xml': u(`<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`),
      'word/numbering.xml': u(`<?xml version="1.0"?><w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum>${nums}${extra}</w:numbering>`),
    });
  }

  it('numbers every item as Word does, past the 200th', async () => {
    const { doc } = await readDocx(wordFile());
    const table = Object.values(doc.objects).find((o) => o.kind === 'table');
    if (table?.kind !== 'table') throw new Error('no table');
    const markers = listInfo(table.table.rows[0][0].paras ?? []).map((x) => x.marker);
    expect(markers).toHaveLength(N);
    expect(markers.every((m) => m === '7.')).toBe(true);
  });

  it('numbers a long body list, and a list that starts again, as Word does', async () => {
    // 2,100 items that each start at 7 (more than the 2,000 changes the count used to stop at)
    const { doc } = await readDocx(wordFile(2100, false));
    const markers = listInfo(doc.paras).map((x) => x.marker);
    expect(markers.slice(0, 2100).every((m) => m === '7.')).toBe(true);
    // a list that counts on (1, 2), then another that starts again at 3 (3, 4), with text between
    const extra = '<w:num w:numId="900"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="901"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="3"/></w:lvlOverride></w:num>';
    const file = unzipSync(wordFile(0, false, extra));
    const item = (id: number, t: string) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${id}"/></w:numPr></w:pPr><w:r><w:t>${t}</w:t></w:r></w:p>`;
    const body = item(900, 'A') + item(900, 'B') + '<w:p><w:r><w:t>Between</w:t></w:r></w:p>' + item(901, 'C') + item(901, 'D');
    file['word/document.xml'] = new Uint8Array(strToU8(strFromU8(file['word/document.xml']).replace(/<w:body>[\s\S]*<w:sectPr\/>/, `<w:body>${body}<w:sectPr/>`)));
    const again = await readDocx(zipSync(file));
    expect(listInfo(again.doc.paras).map((x) => x.marker)).toEqual(['1.', '2.', null, '3.', '4.']);
  });
});
