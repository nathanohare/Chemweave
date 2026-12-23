// @vitest-environment jsdom
//
// RTF, charts, slides, percent cells and index entries: small fixes of 23 December 2026. Every file here is built in the
// test itself. The RTF words are of RTF 1.9.1 (Table Definitions, Section Formatting Properties, List Table); the slide
// markup follows ECMA-376 Part 1.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8 } from 'fflate';
import { readRtf, writeRtf } from '../src/io/rtf';
import { editParas, listInfo } from '../src/text/paragraphs';
import type { DocText } from '../src/document/document';
import type { ParaStyle, TableData } from '../src/model';
import type { Chart, SeriesData } from '../src/sheet/chart';
import { drawChart } from '../src/render/chart-draw';
import { VectorContext } from '../src/render/vector';
import { newChartBox } from '../src/sheet/chart-box';
import { readPptx } from '../src/io/pptx-read';
import { Package } from '../src/io/ooxml';
import { NS, REL as PREL } from '../src/io/ooxml';
import { expandParas, newAnim, readTiming, timingXml, type Anim } from '../src/deck/animation';
import { replaceCell } from '../src/sheet/data-tools';
import { Workbook } from '../src/sheet/workbook';
import { parseRange } from '../src/sheet/refs';
import { writeCfb } from '../src/io/cfb';
import { readFile } from '../src/si/ms-read';
import { readSiFile } from '../src/si/si-import-read';
import { CellRoom } from '../src/table';
import { copyCost } from '../src/io/docx-read';
import { rig, stubBrowser } from './review-batch12-harness';

vi.setConfig({ testTimeout: 60000 });
beforeEach(() => { stubBrowser(); });
afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const doc = (rtf: string): DocText => readRtf(strToU8(`{\\rtf1\\ansi\\paperw12240\\paperh15840 ${rtf}}`)).doc;
/** The document's paragraphs, a table as [T], one that starts a section with its width, and one that starts a page. */
const shown = (d: DocText): string[] => d.runs.map((r) => (r.obj ? '[T]' : r.text)).join('').split('\n').map((t, i) =>
  t + (d.paras[i]?.section ? ` <section ${d.paras[i].section!.page?.w ?? ''}>` : '') + (d.paras[i]?.pageBreak ? ' <page>' : ''));
const cells = (d: DocText) => Object.values(d.objects).flatMap((o) => (o.kind === 'table' ? [o.table.rows.map((r) => r.map((c) => c.runs.map((x) => x.text).join('')))] : []));

describe('RTF: a page or section break in a row\'s cell', () => {
  it('leaves the cell in the table when the row is set out in a group after it', () => {
    for (const [brk, first] of [['\\sect', ' <section >'], ['\\page', ' <page>']]) {
      const d = doc(`Before\\par\\pard\\intbl${brk}{\\pard\\trowd\\cellx2000\\cellx4000}two\\cell three\\cell\\row\\pard After\\par`);
      expect(cells(d)).toEqual([[['two', 'three']]]);
      expect(shown(d)).toEqual(['Before', `[T]${first}`, 'After']);
    }
  });
  it('does not give the paper of the section in it to the document', () => {
    const d = doc('First\\par\\trowd\\cellx2000\\pard\\intbl a\\sect\\sectd\\pgwsxn9000 b\\cell\\row\\pard After\\par');
    expect(d.page.w).toBe(612);
    expect(cells(d)).toEqual([[['a\nb']]]);
    // (one after the table is a section still)
    expect(shown(doc('First\\par\\trowd\\cellx2000\\pard\\intbl a\\sect\\sectd\\pgwsxn9000 b\\cell\\row\\pard After\\par\\sect\\sectd\\pgwsxn8000 Next\\par'))).toEqual(['First', '[T]', 'After', 'Next <section 400>']);
  });
});

describe('RTF: a section break in a footnote', () => {
  it('and a footnote after one in a table cell leaves the words after it the cell\'s', () => {
    for (const note of ['', '{\\footnote note}']) {
      expect(doc(`First\\par\\trowd\\cellx2000\\pard\\intbl a\\sect\\sectd${note}\\pgwsxn9000 b\\cell\\row\\pard After\\par`).page.w, note).toBe(612);
    }
  });
  it('takes only the words in the note with it', () => {
    expect(doc('First{\\footnote note\\sect\\sectd\\pgwsxn7000}\\par').page.w).toBe(612);
    expect(doc('First{\\footnote note\\sect}\\pgwsxn9000\\par').page.w).toBe(450);
  });
});

describe('RTF: a break read with \\intbl after text', () => {
  it('comes after that text, before the table', () => {
    const row = '\\trowd\\cellx2000\\pard\\intbl a\\cell\\row\\pard After\\par';
    expect(shown(doc(`First\\par Text\\intbl\\sect\\sectd\\pgwsxn10000 ${row}`))).toEqual(['First', 'Text', '[T] <section 500>', 'After']);
    expect(shown(doc(`First\\par Text\\intbl\\page ${row}`))).toEqual(['First', 'Text', '[T] <page>', 'After']);
  });
});

describe('RTF: two section breaks with nothing between them', () => {
  it('leave the text after them on the later one\'s paper', () => {
    expect(shown(doc('First\\par\\sect\\sectd\\pgwsxn10000\\sect\\sectd\\pgwsxn10000 Next\\par'))).toEqual(['First', 'Next <section 500>']);
    expect(shown(doc('First\\par\\sect\\sectd\\pgwsxn10000\\sect\\sectd\\pgwsxn9000 Next\\par'))).toEqual(['First', 'Next <section 450>']);
  });
  it('and on a new page when the first one began one', () => {
    const d = doc('First\\par\\sect\\sectd\\sbkodd\\sect\\sectd\\sbknone Next\\par');
    expect(d.paras[1].section?.kind).toBe('oddPage');
  });
});

describe('RTF: numbered lists saved and opened again', () => {
  const num = (level: number, more: Partial<ParaStyle> = {}): ParaStyle => ({ list: 'number', level, ...more }), dot = (level: number): ParaStyle => ({ list: 'bullet', level });
  const markers = (paras: ParaStyle[]) => listInfo(paras).map((x) => x.marker);
  const again = async (paras: ParaStyle[]) => {
    const rtf = await writeRtf({ ...doc('x\\par'), runs: [{ text: paras.map((_, i) => `Item ${i}`).join('\n') }], paras });
    return { rtf: strFromU8(rtf), paras: readRtf(rtf).doc.paras.slice(0, paras.length) };
  };
  it('go on with b after many bullets and numbers under a', async () => {
    const paras = [num(0), dot(1), num(1), ...Array.from({ length: 140 }, (_, i) => (i % 2 ? num(2) : dot(2))), num(1), num(0)];
    expect(markers(paras).slice(-2)).toEqual(['b.', '2.']);
    expect(markers((await again(paras)).paras)).toEqual(markers(paras));
  });
  it('keep a level numbered another way than before: 1, a, 2, 2.1, 2.2', async () => {
    for (const scheme of ['outline', 'legal', 'roman', 'paren', 'brackets']) {
      const paras = [num(0), num(1), num(0), num(1, { scheme }), num(1, { scheme }), num(0), num(1, { scheme }), num(1)];
      const back = await again(paras);
      expect(markers(back.paras), scheme).toEqual(markers(paras));
    }
    const under = [dot(0), num(1, { scheme: 'legal' }), num(1, { scheme: 'legal' }), dot(0), num(1)];
    expect(markers((await again(under)).paras)).toEqual(markers(under));
  });
  it('say in the list table which number above the level is shown', async () => {
    // (the list of 2.1 has no item at its first level: that level starts at 2, \levelstartat)
    const { rtf } = await again([num(0), num(1), num(0), num(1, { scheme: 'outline' })]);
    const starts = [...rtf.matchAll(/\\listtemplateid\d+(.*?)\\listid/gs)].map((m) => /\\levelstartat(\d+)/.exec(m[1])![1]);
    expect(starts).toEqual(['1', '2']);
  });
});

describe('Charts: a fitted line on a stacked line chart', () => {
  const chart = (of: SeriesData[], smooth = false): Chart => {
    const c = { ...newChartBox('line').chart, stacked: true } as Chart;
    return { ...c, series: of.map((_, i) => ({ ...c.series[0], smooth, ...(i === of.length - 1 ? { fit: { kind: 'linear', forward: 0 } } : {}) })) } as Chart;
  };
  const series = (...ys: number[][]): SeriesData[] => ys.map((v, index) => ({ name: `S${index}`, xs: v.map((_, j) => j + 1), cats: v.map((_, j) => `c${j}`), ys: v, color: index ? '#ed7d31' : '#4472c4', index }));
  /** The points of each line drawn, those with these dashes (5, 3: a fitted line; none: a series). */
  const drawn = (c: Chart, of: SeriesData[], dashes = '5,3') => {
    const ctx = new VectorContext();
    const got: { dash: string; pts: [number, number][] }[] = [];
    let dash = '';
    const d = ctx.setLineDash.bind(ctx), b = ctx.beginPath.bind(ctx), m = ctx.moveTo.bind(ctx), l = ctx.lineTo.bind(ctx);
    vi.spyOn(ctx, 'setLineDash').mockImplementation((v) => { dash = v.join(','); d(v); });
    vi.spyOn(ctx, 'beginPath').mockImplementation(() => { got.push({ dash, pts: [] }); b(); });
    vi.spyOn(ctx, 'moveTo').mockImplementation((x, y) => { got[got.length - 1]?.pts.push([x, y]); m(x, y); });
    vi.spyOn(ctx, 'lineTo').mockImplementation((x, y) => { got[got.length - 1]?.pts.push([x, y]); l(x, y); });
    drawChart(ctx, c, of, c.w, c.h);
    // (not the short one of the legend)
    const wide = (g: { pts: [number, number][] }) => g.pts[g.pts.length - 1][0] - g.pts[0][0];
    return got.filter((g) => g.dash === dashes && g.pts.length > 1 && wide(g) > c.w / 4);
  };
  /** The series' line drawn last (after the grid and the axis). */
  const line = (c: Chart, of: SeriesData[]) => drawn(c, of, '').at(-1)!;
  it('sits on the longer line under it past the end of its own', () => {
    // (B is level at 1 on A, which is level at 1 and then 9: the fit goes one category on)
    const of = series([1, 1, 9], [1, 1]), c = chart(of);
    c.series[1].fit!.forward = 1;
    const [fit] = drawn(c, of), a = line(c, of);
    expect(fit.pts[fit.pts.length - 1][0]).toBeCloseTo(a.pts[2][0], 1);
    // (up to A's height there, and B's 1 above it: higher on the page than A's last point)
    expect(fit.pts[fit.pts.length - 1][1]).toBeLessThan(a.pts[2][1]);
  });
  it('curves as the smoothed line under it does', () => {
    // (B is level at 0, so its fit is A itself)
    const of = series([1, 9, 2, 7], [0, 0, 0, 0]);
    const at = (pts: [number, number][], x: number) => { const k = Math.max(1, pts.findIndex((p) => p[0] >= x)); const [p, q] = [pts[k - 1], pts[k]]; return p[1] + ((q[1] - p[1]) * (x - p[0])) / (q[0] - p[0]); };
    for (const log of [false, true]) for (const smooth of [true, false]) {
      const c = { ...chart(of, smooth), ...(log ? { y: { ...chart(of).y, log } } : {}) } as Chart;
      const [fit] = drawn(c, of), a = line(c, of);
      expect(a.pts.length > 20).toBe(smooth);
      for (const [x, y] of a.pts.slice(1, -1)) expect(Math.abs(at(fit.pts, x) - y), `log ${log}, smooth ${smooth}`).toBeLessThan(0.75);
    }
  });
  it('is straight on a smoothed series that draws only its markers', () => {
    const of = series([1, 9, 2, 7], [0, 0, 0, 0]);
    const fit = (smooth: boolean) => { const c = chart(of, smooth); c.series[0].line = false; return drawn(c, of)[0].pts; };
    expect(fit(true)).toEqual(fit(false));
  });
  it('is level on a smoothed line that ends before it, up to its end', () => {
    // (the first line is level at 1; the second is level at 10 on it and ends at the third category)
    const of = series([1, 1, 1, 1, 1, 1, 1], [10, 10, 10], [0, 0, 0, 0, 0, 0, 0]), c = chart(of, true);
    const [fit] = drawn(c, of), from = fit.pts[0][0], to = fit.pts[fit.pts.length - 1][0];
    const on = fit.pts.filter(([x]) => x <= from + (to - from) / 3 + 0.01).map(([, y]) => y);
    expect(on.length).toBeGreaterThan(10);
    expect(Math.max(...on) - Math.min(...on)).toBeLessThan(0.01);
  });
});

const EMU = 12700;
const xf = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></a:xfrm>`;
function pptDeck(body: string | ((rids: string[]) => string), layoutTree = '', masterTree = '', layoutType = 'blank', parts: { path: string; rel: string; bytes: Uint8Array }[] = []): Uint8Array {
  const X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
  const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
  const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;
  const S = 'ppt/slides/slide1.xml';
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
  pkg.add(M, `${H}<p:sldMaster ${X}><p:cSld><p:spTree>${GRP}${masterTree}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>`
    + `<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="${lRel}"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`, ct('presentationml.slideMaster'));
  const L = 'ppt/slideLayouts/slideLayout1.xml';
  pkg.relate(L, PREL.slideMaster, '../slideMasters/slideMaster1.xml');
  pkg.add(L, `${H}<p:sldLayout ${X} type="${layoutType}" preserve="1"><p:cSld name="Blank"><p:spTree>${GRP}${layoutTree}</p:spTree></p:cSld></p:sldLayout>`, ct('presentationml.slideLayout'));
  pkg.relate(S, PREL.slideLayout, '../slideLayouts/slideLayout1.xml');
  const rids = parts.map((q) => { pkg.add(q.path, q.bytes); return pkg.relate(S, q.rel, '../' + q.path.slice('ppt/'.length)); });
  pkg.add(S, `${H}<p:sld ${X}><p:cSld><p:spTree>${GRP}${typeof body === 'string' ? body : body(rids)}</p:spTree></p:cSld></p:sld>`, ct('presentationml.slide'));
  return pkg.build();
}

const pic = (id: number, idx: number, rid: string) => `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Picture ${id}"/><p:cNvPicPr/><p:nvPr><p:ph type="pic" idx="${idx}"/></p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/></p:blipFill><p:spPr>${xf(10 * id, 10, 50, 40)}</p:spPr></p:pic>`;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const image = [{ path: 'ppt/media/image1.png', rel: PREL.image, bytes: PNG }];

describe('PowerPoint: a layout\'s picture placeholders', () => {
  const ph = (id: number, idx: number, own: string) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Picture Placeholder ${id}"/><p:cNvSpPr/><p:nvPr><p:ph type="pic" idx="${idx}"/></p:nvPr></p:nvSpPr><p:spPr>${own}</p:spPr></p:sp>`;
  const slots = (layout: string, master = '') => readPptx(pptDeck((r) => pic(8, 1, r[0]) + pic(9, 2, r[0]), layout, master, 'picTx', image)).slides[0].contents.shapes.filter((s) => s.kind === 'picture').map((s) => s.phPic);
  it('one with no place takes no other\'s picture', () => {
    expect(slots(ph(2, 1, '') + ph(3, 2, xf(500, 100, 200, 150)))).toEqual([undefined, 0]);
    expect(slots(ph(2, 1, xf(20, 100, 200, 150)) + ph(3, 2, xf(500, 100, 200, 150)))).toEqual([0, 1]);
  });
  it('a master\'s with half a place gives none', () => {
    const body = `<p:sp><p:nvSpPr><p:cNvPr id="6" name="Text"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr>${xf(10, 20, 300, 200)}</p:spPr><p:txBody><a:bodyPr/><a:p/></p:txBody></p:sp>`;
    for (const half of ['<a:xfrm/>', '<a:xfrm><a:off x="0" y="0"/></a:xfrm>']) {
      const got = readPptx(pptDeck((r) => pic(8, 1, r[0]), ph(2, 1, ''), ph(3, 1, half) + body, 'picTx', image));
      const p = got.master.layouts!.flatMap((l) => l.pics ?? [])[0];
      expect([p.x * 960, p.y * 540, p.w * 960, p.h * 540].map(Math.round)).toEqual([10, 20, 300, 200]);
    }
  });
});

describe('PowerPoint: a layout\'s placeholder with half a place', () => {
  const body = `<p:sp><p:nvSpPr><p:cNvPr id="6" name="Text"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr>${xf(100, 100, 300, 200)}</p:spPr><p:txBody><a:bodyPr/><a:p/></p:txBody></p:sp>`;
  it('puts a picture and a text where the master says', () => {
    for (const half of ['<a:xfrm/>', '<a:xfrm><a:off x="0" y="0"/></a:xfrm>']) {
      const layout = body.replace(/<a:xfrm>.*<\/a:xfrm>/, half);
      const p = readPptx(pptDeck((r) => pic(8, 1, r[0]).replace(/<a:xfrm>.*<\/a:xfrm>/, ''), layout, body, 'obj', image)).slides[0].contents.shapes.find((q) => q.kind === 'picture')!;
      const text = body.replace(/<a:xfrm>.*<\/a:xfrm>/, '').replace('<a:p/>', '<a:p><a:r><a:t>Words</a:t></a:r></a:p>');
      const t = readPptx(pptDeck(text, layout, body, 'obj')).slides[0].contents.captions[0];
      expect([p.x1, p.y1, p.x2, p.y2].map(Math.round), half).toEqual([100, 100, 400, 300]);
      // (the text within the box's usual margins)
      expect([t.x, t.wrap!].map(Math.round), half).toEqual([107, 286]);
    }
  });
});

describe('PowerPoint: two animations of a one-paragraph text box, one in Reverse Order', () => {
  it('each keeps its own order', () => {
    const target = { kind: 'caption', id: 1 } as const, of = () => [{ at: [0], text: true }];
    for (const reversed of [0, 1]) {
      const anims: Anim[] = (['fade', 'wipe'] as const).map((e, k) => ({ ...newAnim(target, e), byPara: true, ...(k === reversed ? { lastFirst: true } : {}) }));
      const xml = timingXml(expandParas(anims, () => ['One'], (_id, k) => k), () => [5], [], () => undefined, of);
      const sld = new DOMParser().parseFromString(`<p:sld xmlns:p="${NS.p}">${xml}</p:sld>`, 'application/xml').documentElement;
      expect(readTiming(sld, () => target, () => undefined, of).map((a) => !!a.lastFirst)).toEqual([reversed === 0, reversed === 1]);
    }
  });
});

describe('Spreadsheet: percent cells', () => {
  const R = (t: string) => parseRange(t)!;
  it('Ctrl+Enter gives the cells selected the format of the one it comes from', () => {
    const o = rig(['Data']), s = o.wb.sheet, view = o.priv.view;
    o.wb.edit('type', () => { s.setInput(0, 0, '0.95'); s.patchStyle(R('A1'), { numFmt: '0.0%' }); s.setInput(0, 1, '2026-01-02 03:04:05'); s.patchStyle(R('B1'), { numFmt: 'yyyy-mm-dd hh:mm:ss' }); });
    for (const [col, block] of [[0, 'A1:A3'], [1, 'B1:B3']] as const) {
      view.select(R(block), { r: 0, c: col });
      view.editCell();
      view.input.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
      expect(s.shownText(0, col)).toBe(col ? '2026-01-02 03:04:05' : '95.0%');
      for (const r of [1, 2]) expect(s.shownText(r, col)).toBe(s.shownText(0, col));
    }
  });
  it('Replace of the number alone keeps it a percentage', () => {
    const wb = new Workbook(), s = wb.sheet;
    for (const [by, value] of [['1e-2', 0.0001], ['1,200', 12], ['90', 0.9]] as const) {
      wb.edit('type', () => { s.setInput(0, 0, '0.95'); s.patchStyle(R('A1'), { numFmt: '0%' }); });
      wb.edit('Replace', () => replaceCell(s, 0, 0, { text: '95' }, by));
      expect(s.value(0, 0), by).toBeCloseTo(value, 10);
    }
    // (a percentage in the place of the number is not one hundredth of itself, and a number too large is kept as typed)
    for (const by of ['5%', '5 %', '1e400']) {
      wb.edit('type', () => { s.setInput(0, 0, '0.95'); s.patchStyle(R('A1'), { numFmt: '0%' }); });
      wb.edit('Replace', () => replaceCell(s, 0, 0, { text: '95' }, by));
      expect(s.value(0, 0), by).toBe(`${by}%`);
    }
  });
  it('Replace of the number by an amount with a unit is no percentage', () => {
    const wb = new Workbook(), s = wb.sheet;
    for (const by of ['5 equiv', '-78 °C', '5M', '2 h', '10 mg', '$5']) {
      wb.edit('type', () => { s.setInput(0, 0, '0.95'); s.patchStyle(R('A1'), { numFmt: '0%' }); });
      wb.edit('Replace', () => replaceCell(s, 0, 0, { text: '95' }, by));
      expect(s.value(0, 0), by).toBe(`${by}%`);
    }
  });
});

describe('Index entries of paragraphs pasted over', () => {
  const xe = (main: string): ParaStyle => ({ xe: [{ main }] });
  const mains = (paras: ParaStyle[]) => paras.map((p) => (p.xe ?? []).map((x) => x.main).join());
  it('are there once after a copy that starts partway through a paragraph is pasted over itself', () => {
    expect(mains(editParas([xe('Benzene'), xe('End')], 'Benzene\nEnd', 3, 11, 'zene\nEnd', [xe('Benzene'), xe('End')]))).toEqual(['Benzene', 'End']);
  });
  it('stay on a paragraph whose text is left, when one pasted before it has the same', () => {
    expect(mains(editParas([{}, xe('Benzene')], 'Alpha\nBenzene burns.', 0, 6, 'Benzene\nNew ', [xe('Benzene'), {}]))).toEqual(['Benzene', 'Benzene']);
  });
});

describe('Word files: what our own part of the file holds', () => {
  it('counts a long name in a drawing as its text', () => {
    expect(copyCost({ ['k'.repeat(3000)]: 1 })).toBeGreaterThan(3000);
    // (the places of a list are no names)
    expect(copyCost(Array.from({ length: 1000 }, () => 1))).toBeLessThan(1000 * 12);
  });
  it('looks through a table once, however many places show it', () => {
    let looked = 0;
    const row = [{ runs: [{ text: 'x' }] }];
    const table = { cols: [10], rows: Array.from({ length: 50 }, () => new Proxy(row, { get: (t, k, r) => { if (k === 'every') looked++; return Reflect.get(t, k, r) as unknown; } })) } as unknown as TableData;
    const room = new CellRoom(new Set());
    for (let k = 0; k < 20; k++) expect(room.takes(table)).toBe(true);
    expect(looked).toBe(50);
  });
});

describe('a Word document with a password, named .doc', () => {
  it('says so in an SI project', async () => {
    // (a compound file holding EncryptionInfo and EncryptedPackage: [MS-OFFCRYPTO] 2.3.4.4)
    const locked = writeCfb([['EncryptionInfo', new Uint8Array(8)], ['EncryptedPackage', new Uint8Array(16)]]);
    expect((await readFile('paper.doc', locked)).error).toMatch(/password/);
    expect((await readSiFile('si.doc', locked)).error).toMatch(/password/);
  });
});
