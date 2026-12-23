// @vitest-environment jsdom
//
// Fixes found by the outside reviews of three earlier pull requests: stacked line charts, a layout's picture placeholders in
// PowerPoint files, and breaks and lists in RTF files. Every file here is built in the test itself (not made by any other program).
// RTF is the 1.9.1 specification (Section Formatting Properties; Tables: \intbl, \trowd, \cell; List Table); PowerPoint's
// placeholders are ECMA-376 Part 1, 19.3.1.36 (p:ph).

import { describe, it, expect, vi } from 'vitest';
import { strToU8 } from 'fflate';
import { readRtf, writeRtf } from '../src/io/rtf';
import { readPptx } from '../src/io/pptx-read';
import { Package, NS, REL as PREL } from '../src/io/ooxml';
import { newDocument, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { sectionsOf } from '../src/document/sections';
import { listInfo } from '../src/text/paragraphs';
import type { ParaStyle, TableData, TextRun } from '../src/model';
import { newChartBox } from '../src/sheet/chart-box';
import type { Chart, SeriesData } from '../src/sheet/chart';
import { VectorContext } from '../src/render/vector';
import { drawChart } from '../src/render/chart-draw';
import { withKind } from '../src/ui/sheet-chart-ui';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);

// ---------------------------------------------------------------- charts

describe('Charts ▸ a straight fitted line on a stacked line chart', () => {
  // (B is level at 1, so its fit is level too; it sits on A, which goes up to 9 in the middle and back)
  const data: SeriesData[] = [
    { name: 'A', xs: [1, 2, 3], cats: ['x', 'y', 'z'], ys: [1, 9, 1], color: '#4472c4', index: 0 },
    { name: 'B', xs: [1, 2, 3], cats: ['x', 'y', 'z'], ys: [1, 1, 1], color: '#ed7d31', index: 1 },
  ];
  const chart = (fitOn: number, stacked: boolean): Chart => {
    const c = { ...newChartBox('line').chart, ...(stacked ? { stacked: true } : {}) } as Chart;
    return { ...c, series: data.map((_, i) => ({ ...c.series[0], ...(i === fitOn ? { fit: { kind: 'linear' } } : {}) })) } as Chart;
  };
  /** The points of each line drawn, by its dashes: a fitted line is the one with dashes 5, 3. */
  const lines = (c: Chart, of = data) => {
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
    return got.filter((g) => g.dash === '5,3' && g.pts.length > 1 && wide(g) > c.w / 4);
  };

  it('follows what it sits on, up at the middle category and back down', () => {
    const [fit] = lines(chart(1, true));
    const ys = fit.pts.map((p) => p[1]);
    // (up the page is a smaller y; the ends are level with each other)
    expect(ys[0]).toBeCloseTo(ys[ys.length - 1], 3);
    expect(ys[0] - Math.min(...ys)).toBeGreaterThan(20);
    const mid = (fit.pts[0][0] + fit.pts[fit.pts.length - 1][0]) / 2;
    expect(fit.pts[ys.indexOf(Math.min(...ys))][0]).toBeCloseTo(mid, 3);
  });

  it('is still two points where the lines are not stacked', () => {
    expect(lines(chart(1, false))[0].pts).toHaveLength(2);
  });

  it('the value axis makes room for it at the categories between its ends', () => {
    // (with B's middle value missing the lines go no higher than 9.5 there, but B's fit, level at 5, sits on A's 9.5: 14.5)
    const of: SeriesData[] = [{ ...data[0], ys: [1, 9.5, 1] }, { ...data[1], ys: [5, NaN, 5] }];
    const c = chart(1, true);
    const top = drawChart(new VectorContext(), c, of, c.w, c.h).plot.y;
    expect(Math.min(...lines(c, of)[0].pts.map((p) => p[1]))).toBeGreaterThan(top + 1);
  });
});

describe('Charts ▸ Change Chart Type from a stacked chart to Line', () => {
  const stacked = (kind: 'column' | 'bar' | 'area', percent = false) => ({ ...newChartBox(kind).chart, stacked: true, ...(percent ? { percent: true } : {}) }) as Chart;
  it('makes plain lines, each at its own values', () => {
    for (const kind of ['column', 'bar', 'area'] as const) {
      for (const percent of [false, true]) {
        const got = withKind(stacked(kind, percent), 'line');
        expect([got.kind, got.stacked, got.percent]).toEqual(['line', undefined, undefined]);
      }
    }
  });
  it('a stacked line chart stays stacked, and columns made bars or areas do too', () => {
    expect(withKind({ ...newChartBox('line').chart, stacked: true } as Chart, 'line').stacked).toBe(true);
    expect(withKind(stacked('column'), 'bar').stacked).toBe(true);
    expect(withKind(stacked('column', true), 'area').percent).toBe(true);
  });
});

// ---------------------------------------------------------------- PowerPoint
const EMU = 12700;
const BOX_NOTE = 'Some slide items had a position or size that could not be read, so a default was used.';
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

describe('PowerPoint reader ▸ a layout\'s picture placeholder with no place of its own', () => {
  const ph = (id: number, idx: number, own: string) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Picture Placeholder ${id}"/><p:cNvSpPr/><p:nvPr><p:ph type="pic" idx="${idx}"/></p:nvPr></p:nvSpPr><p:spPr>${own}</p:spPr></p:sp>`;
  const masterBody = `<p:sp><p:nvSpPr><p:cNvPr id="6" name="Text"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr>${xf(10, 20, 300, 200)}</p:spPr><p:txBody><a:bodyPr/><a:p/></p:txBody></p:sp>`;
  const slidePic = (idx: number) => (rids: string[]) => `<p:pic><p:nvPicPr><p:cNvPr id="9" name="Picture 8"/><p:cNvPicPr/><p:nvPr><p:ph type="pic" idx="${idx}"/></p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed="${rids[0]}"/></p:blipFill><p:spPr/></p:pic>`;
  const read = (layout: string, master: string, idx = 1) => readPptx(pptDeck(slidePic(idx), layout, master, 'picTx', [{ path: 'ppt/media/image1.png', rel: PREL.image, bytes: PNG }]));
  /** The layouts' picture placeholders, in points on the 960 by 540 pt slide. */
  const pics = (d: ReturnType<typeof readPptx>) => (d.master.layouts ?? []).flatMap((l) => l.pics ?? []).map((p) => [p.x * 960, p.y * 540, p.w * 960, p.h * 540].map((v) => Math.round(v)));
  const picture = (d: ReturnType<typeof readPptx>) => { const s = d.slides[0].contents.shapes.find((x) => x.kind === 'picture')!; return [s.x1, s.y1, s.x2, s.y2].map((v) => Math.round(v)); };

  it('is where the master\'s picture placeholder is, with no note about a place that could not be read', () => {
    const got = read(ph(2, 1, ''), ph(3, 1, xf(96, 54, 480, 270)) + masterBody);
    expect(pics(got)).toEqual([[96, 54, 480, 270]]);
    expect(got.warnings).not.toContain(BOX_NOTE);
    expect(picture(got)[0]).toBeGreaterThanOrEqual(96);
  });
  it('takes the one with its idx where the master has several', () => {
    const got = read(ph(2, 7, ''), ph(3, 1, xf(96, 54, 480, 270)) + ph(4, 7, xf(500, 100, 200, 150)), 7);
    expect(pics(got)).toEqual([[500, 100, 200, 150]]);
  });
  it('is where the master\'s text is when the master has no picture placeholder, as before', () => {
    expect(pics(read(ph(2, 1, ''), masterBody))).toEqual([[10, 20, 300, 200]]);
  });
  it('passes over a master\'s picture placeholder that has no place itself', () => {
    expect(pics(read(ph(2, 1, ''), ph(3, 1, '') + masterBody))).toEqual([[10, 20, 300, 200]]);
    expect(pics(read(ph(2, 1, ''), ph(3, 1, '') + ph(4, 7, xf(500, 100, 200, 150)) + masterBody))).toEqual([[500, 100, 200, 150]]);
  });
  it('is no placeholder of the layout where neither has a place, rather than an inch at the corner', () => {
    expect(pics(read(ph(2, 1, '') + ph(5, 2, xf(500, 100, 200, 150)), '', 2))).toEqual([[500, 100, 200, 150]]);
  });
});

// ---------------------------------------------------------------- RTF

const read = (rtf: string) => readRtf(strToU8(rtf)).doc;
const cellsOf = (d: DocText) => {
  const t = Object.values(d.objects).find((o) => o.kind === 'table') as { table: TableData } | undefined;
  return t?.table.rows.map((r) => r.map((c) => c.runs.map((x) => x.text).join('').replace(/\n/g, '|')));
};

describe('RTF writer ▸ a nested numbered item after a bullet at its own level is numbered as on the page', () => {
  const docOf = (paras: Partial<ParaStyle>[]): DocText => {
    const d = newDocument(), n = runStyleOf(d.styles.Normal);
    const runs: TextRun[] = paras.map((_, i) => ({ ...n, text: `P${i}` + (i < paras.length - 1 ? '\n' : '') }));
    return { ...d, runs, paras: paras.map((p) => paraFromStyle(d.styles.Normal, p)) };
  };
  const num = (level: number, more: Partial<ParaStyle> = {}): Partial<ParaStyle> => ({ list: 'number', level, ...more });
  const dot = (level: number): Partial<ParaStyle> => ({ list: 'bullet', level, bullet: '•' });
  const same = async (paras: Partial<ParaStyle>[], shown: string[]) => {
    const d = docOf(paras);
    expect(listInfo(d.paras).map((x) => x.marker)).toEqual(shown);
    expect(listInfo((await readRtf(await writeRtf(d))).doc.paras).map((x) => x.marker)).toEqual(shown);
  };
  it('1., a., bullet, a.', () => same([num(0), num(1), dot(1), num(1), num(1), num(0)], ['1.', 'a.', '•', 'a.', 'b.', '2.']));
  it('with Restart Numbering on the item after the bullet', () => same([num(0), num(1), num(1), dot(1), num(1, { restart: true }), num(1)], ['1.', 'a.', 'b.', '•', 'a.', 'b.']));
  it('with a Start At the list before the bullet also had', () => same([num(0), num(1, { startAt: 3 }), num(1, { startAt: 3 }), dot(1), num(1, { startAt: 3 })], ['1.', 'c.', 'd.', '•', 'c.']));
  it('with a Start At of its own', () => same([num(0), num(1), dot(1), num(1, { startAt: 2 })], ['1.', 'a.', '•', 'b.']));
  it('a nested item after a higher item begins at a., not at the Start At of the nested items before', () => same([num(0), num(1, { startAt: 3 }), num(1, { startAt: 3 }), num(0), num(1), num(1)], ['1.', 'c.', 'd.', '2.', 'a.', 'b.']));
  it('a bullet one level further in still lets the numbers go on', () => same([num(0), num(1), dot(2), num(1), num(0)], ['1.', 'a.', '•', 'b.', '2.']));
});

describe('RTF reader ▸ section settings after a section break in a paragraph marked as a cell with no row', () => {
  const kinds = (d: DocText) => sectionsOf(d).map((s) => s.kind);
  const widths = (d: DocText) => sectionsOf(d).map((s) => Math.round(s.page.w));
  // (\pgwsxn is in twips, 20 to the point: 12240 is 612 pt, 15840 is 792 pt)
  it('are the new section\'s: its paper is its own, and the one before keeps its paper', () => {
    const plain = read('{\\rtf1\\paperw12240\\paperh15840\\pard One\\par\\sect\\sectd\\pgwsxn15840\\pghsxn12240\\pard Two\\par}');
    const cell = read('{\\rtf1\\paperw12240\\paperh15840\\pard\\intbl One\\sect\\sectd\\pgwsxn15840\\pghsxn12240\\pard Two\\par}');
    expect(widths(plain)).toEqual([612, 792]);
    expect(widths(cell)).toEqual([612, 792]);
  });
  it('\\sbknone keeps the new section on the same page', () => {
    expect(kinds(read('{\\rtf1\\pard\\intbl One\\sect\\sectd\\sbknone\\pard Two\\par}'))[1]).toBe('continuous');
  });
  it('two breaks in a row each keep their own', () => {
    const d = read('{\\rtf1\\paperw12240\\paperh15840\\pard\\intbl One\\sect\\sectd\\pgwsxn15840\\sbknone Two\\sect\\sectd\\sbkodd Three\\par\\pard Four\\par}');
    expect(widths(d)).toEqual([612, 792, 612]);
    expect(kinds(d).slice(1)).toEqual(['continuous', 'oddPage']);
  });
  it('a break in a cell of a real row begins no section, and changes nothing of the one it is in', () => {
    const d = read('{\\rtf1\\paperw12240\\paperh15840\\pard\\intbl A\\sect\\sectd\\pgwsxn15840\\titlepg B\\cell C\\cell\\trowd\\cellx2000\\cellx4000\\row\\pard After\\par}');
    expect(cellsOf(d)).toEqual([['A|B', 'C']]);
    expect(widths(d)).toEqual([612]);
  });
});

describe('RTF reader ▸ a break in an empty paragraph marked as a cell, before a real table', () => {
  const ROW = '\\trowd\\cellx2000\\cellx4000\\pard\\intbl A\\cell B\\cell\\row\\pard After\\par}';
  it('\\sect begins its section, and the table is still read', () => {
    const d = read(`{\\rtf1\\pard Before\\par\\pard\\intbl\\sect${ROW}`);
    expect(sectionsOf(d)).toHaveLength(2);
    expect(cellsOf(d)).toEqual([['A', 'B']]);
  });
  it('\\page starts its page as it does in an ordinary paragraph', () => {
    const at = (rtf: string) => read(rtf).paras.map((p) => !!p.pageBreak);
    const plain = at(`{\\rtf1\\pard Before\\par\\pard\\page${ROW}`);
    expect(plain).toContain(true);
    expect(at(`{\\rtf1\\pard Before\\par\\pard\\intbl\\page${ROW}`)).toEqual(plain);
  });
  it('the text after it with no \\intbl said again is still in the row', () => {
    expect(cellsOf(read('{\\rtf1\\pard\\intbl\\sect\\trowd\\cellx2000\\cellx4000 A\\cell B\\cell\\row\\pard After\\par}'))).toEqual([['A', 'B']]);
  });
  it('a \\trowd in a group of its own, with no \\intbl after it, keeps its row\'s text', () => {
    for (const word of ['sect', 'page']) {
      expect(cellsOf(read(`{\\rtf1 Before\\par\\pard\\intbl\\${word}{\\trowd\\cellx2000\\cellx4000}A\\cell B\\cell\\row\\pard After\\par}`)), word).toEqual([['A', 'B']]);
      expect(cellsOf(read(`{\\rtf1 Before\\par\\pard\\intbl\\${word}{\\trowd\\cellx2000\\cellx4000}{A\\cell }{B\\cell }{\\row}\\pard After\\par}`)), word).toEqual([['A', 'B']]);
    }
  });
  it('a space before the break is a paragraph of its own, and the row keeps its text', () => {
    expect(cellsOf(read('{\\rtf1\\pard Before\\par\\pard\\intbl  \\page\\trowd\\cellx2000\\cellx4000 A\\cell B\\cell\\row\\pard After\\par}'))).toEqual([['A', 'B']]);
  });
});

describe('RTF reader ▸ many page breaks in paragraphs marked as cells with no row', () => {
  it('take no longer for each one the more there are', () => {
    const time = (word: string) => { const s = `{\\rtf1\\pard\\intbl ${`A\\${word} `.repeat(40_000)}\\pard End\\par}`; const t = performance.now(); read(s); return performance.now() - t; };
    time('par');
    // (the same text with ordinary paragraph ends, on the same machine, is the measure)
    expect(time('page')).toBeLessThan(6 * time('par') + 200);
  }, 60_000);
});
