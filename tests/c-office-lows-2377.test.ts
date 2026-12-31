// @vitest-environment jsdom
//
// Small faults in Office files (coordinators #2377): effects with one that is damaged, words of Word 2010's text effects, error amounts
// cleared in Office, overlapping whole columns, and what is said of parts outside the file or not in it. Every file is built here.

import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Deck } from '../src/deck/deck';
import { badW14, W14_NS } from '../src/io/docx-base';
import { newDocument } from '../src/document/document';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { NO_TYPES_NOTE } from '../src/io/kept-parts';
import { runKept } from '../src/io/pptx-keep';
import { readPptx } from '../src/io/pptx-read';
import { writePptx } from '../src/io/pptx-write';
import { readXlsx } from '../src/io/xlsx';
import { heldCells, type WrittenSheet } from '../src/io/xlsx-relocate';
import { Doc, type TextRun } from '../src/model';
import { boxData, newChartBox, type ChartBox } from '../src/sheet/chart-box';
import { keyOf } from '../src/sheet/refs';

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
type Files = Record<string, Uint8Array>;
const change = (f: Files, which: RegExp, to: (x: string) => string): Files => {
  expect(Object.keys(f).some((n) => which.test(n)), String(which)).toBe(true);
  return Object.fromEntries(Object.entries(f).map(([n, b]) => [n, which.test(n) ? strToU8(to(strFromU8(b))) : b]));
};
const pptx = async (d: Deck, slide: object = {}) => unzipSync(await writePptx({ size: d.size, master: d.master, slides: [{ id: 1, layout: 'blank', doc: d.docOf(0), notes: '', ...slide }] } as unknown as Parameters<typeof writePptx>[0], { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } }));

describe('a text\'s effects given as a container (a:effectDag, ECMA-376 part 1, 20.1.8.24)', () => {
  const kept = (fx: string) => runKept({ text: 'x', pfx: JSON.stringify({ fx }) } as TextRun)?.fx;
  const glow = '<a:glow rad="63500"><a:srgbClr val="FF0000"/></a:glow>', bad = '<a:softEdge rad="x"/>';
  it('lose only the one that is damaged', () => {
    expect(kept(`<a:effectDag>${glow}${bad}</a:effectDag>`)).toBe(`<a:effectDag>${glow}</a:effectDag>`);
    expect(kept(`<a:effectDag><a:cont name="one">${glow}${bad}</a:cont><a:effect ref="one"/></a:effectDag>`)).toBe(`<a:effectDag><a:cont name="one">${glow}</a:cont><a:effect ref="one"/></a:effectDag>`);
    expect(kept(`<a:effectDag><a:blend blend="over"><a:cont>${glow}${bad}</a:cont></a:blend></a:effectDag>`)).toBe(`<a:effectDag><a:blend blend="over"><a:cont>${glow}</a:cont></a:blend></a:effectDag>`);
    expect(kept(`<a:effectDag>${glow}<a:outerShdw blurRad="5pt" dist="100"><a:srgbClr val="000000"/></a:outerShdw></a:effectDag>`)).toContain('<a:outerShdw dist="100">');
  });
  it('lose the effect a damaged container is all of, and a plain list a container it can\'t have', () => {
    expect(kept(`<a:effectDag><a:blend blend="over"><a:cont bad="1" rad="x">${glow}</a:cont></a:blend>${glow}</a:effectDag>`)).toBe(`<a:effectDag>${glow}</a:effectDag>`);
    expect(kept(`<a:effectLst><a:cont>${glow}${bad}</a:cont>${glow}</a:effectLst>`)).toBe(`<a:effectLst>${glow}</a:effectLst>`);
  });
  it('are looked through once, however deep containers go', () => {
    const deep = (n: number) => `<a:effectDag>${'<a:cont>'.repeat(n)}${glow}${bad}${'</a:cont>'.repeat(n)}</a:effectDag>`;
    expect(kept(deep(1500))).toBe(deep(1500).replace(bad, ''));
  });
  it('are left out where an effect names one that went', () => {
    expect(kept(`<a:effectDag><a:fillOverlay blend="over"><a:gradFill><a:gsLst><a:gs pos="x"/></a:gsLst><a:cont name="one"/></a:gradFill></a:fillOverlay><a:effect ref="one"/>${glow}</a:effectDag>`)).toBeUndefined();
    expect(kept(`<a:effectDag><a:effect/>${glow}${bad}</a:effectDag>`)).toBeUndefined();
    expect(kept(`<a:effectDag>${bad}</a:effectDag>`)).toBeUndefined();
    expect(kept(`<a:effectDag><a:effect ref="fillLine"/>${glow}${bad}</a:effectDag>`)).toBe(`<a:effectDag><a:effect ref="fillLine"/>${glow}</a:effectDag>`);
  });
});

describe('Word 2010\'s text effects with a word they can\'t have', () => {
  const bad = (x: string) => badW14(new DOMParser().parseFromString(`<r xmlns:w14="${W14_NS}">${x}</r>`, 'application/xml').documentElement.firstElementChild!);
  // (the words of [MS-DOCX] 2.6.4's simple types: ST_Ligatures, ST_NumForm, ST_PresetMaterialType, ST_BevelPresetType, ST_LightRigDirection, ST_RectAlignment, ST_PresetLineDashVal)
  const one: [string, string, string][] = [
    ['ligatures', 'standardContextual', 'some'], ['numForm', 'oldStyle', 'old'], ['numSpacing', 'tabular', 'wide'], ['cntxtAlts', '1', 'maybe'],
  ];
  it('are told from sound ones', () => {
    for (const [name, ok, no] of one) expect([bad(`<w14:${name} w14:val="${ok}"/>`), bad(`<w14:${name} w14:val="${no}"/>`)], name).toEqual([false, true]);
    const props = (m: string, b: string) => `<w14:props3d w14:prstMaterial="${m}"><w14:bevelT w14:w="38100" w14:h="38100" w14:prst="${b}"/></w14:props3d>`;
    expect([bad(props('warmMatte', 'circle')), bad(props('gold', 'circle')), bad(props('warmMatte', 'round'))]).toEqual([false, true, true]);
    const scene = (c: string, r: string, d: string) => `<w14:scene3d><w14:camera w14:prst="${c}"/><w14:lightRig w14:rig="${r}" w14:dir="${d}"/></w14:scene3d>`;
    expect([bad(scene('perspectiveFront', 'threePt', 't')), bad(scene('front', 'threePt', 't')), bad(scene('perspectiveFront', 'threePt', '90'))]).toEqual([false, true, true]);
    const line = (a: string, dash: string) => `<w14:textOutline w14:w="9525" ${a}><w14:solidFill><w14:schemeClr w14:val="accent1"/></w14:solidFill><w14:prstDash w14:val="${dash}"/><w14:round/></w14:textOutline>`;
    expect([bad(line('w14:cap="flat" w14:cmpd="sng" w14:algn="ctr"', 'solid')), bad(line('w14:cap="flat" w14:algn="tl"', 'solid')), bad(line('w14:cap="flat"', 'dots'))]).toEqual([false, true, true]);
    expect([bad('<w14:shadow w14:algn="tl"/>'), bad('<w14:shadow w14:algn="in"/>'), bad('<w14:glow w14:rad="1"><w14:schemeClr w14:val="accent7"/></w14:glow>')]).toEqual([false, true, true]);
  });
});

describe('a text effect kept in a document with a word it can\'t have', () => {
  it('is not written to a Word file', async () => {
    const file = async (wfx: string) => { const d = newDocument(); d.runs = [{ text: 'x', wfx }]; d.paras = [{}]; return strFromU8(unzipSync(await writeDocx(d, { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } } as unknown as DocxDeps))['word/document.xml']); };
    expect(await file('<w14:ligatures w14:val="standard"/>')).toContain('<w14:ligatures w14:val="standard"/>');
    expect(await file('<w14:ligatures w14:val="some"/>')).not.toContain('w14:ligatures');
  });
});

describe('error amounts of a chart cleared in PowerPoint', () => {
  const b = newChartBox('line', 360, 216, [['Time', 'Signal'], ['a', '5'], ['b', '6'], ['c', '7']]);
  const box = { ...b, cells: [['Time', 'Signal', 'Up', 'Down'], ['a', '5', '0.5', '1'], ['b', '6', '1', '2'], ['c', '7', '1.5', '3']], chart: { ...b.chart, series: [{ ...b.chart.series[0], errors: { kind: 'cells', plus: '=Sheet1!$C$2:$C$4', minus: '=Sheet1!$D$2:$D$4' } }] } } as ChartBox;
  const back = async (to: (x: string) => string) => {
    const d = Deck.blank(new Doc());
    d.docOf(0).bulk(() => { d.docOf(0).addShape({ kind: 'picture', x1: 100, y1: 100, x2: 460, y2: 316, src: `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg"/>')}`, chart: box }); });
    return readPptx(zipSync(change(await pptx(d), /charts\/chart\d+\.xml$/, to))).slides[0].contents.shapes.find((s) => s.chart)!.chart!;
  };
  it('stay cleared', async () => {
    const plus = (x: string) => x.replace(/(<c:plus>.*?)<c:pt idx.*?(<\/c:numCache>)/, '$1$2'), minus = (x: string) => x.replace(/(<c:minus>.*?)<c:pt idx.*?(<\/c:numCache>)/, '$1$2');
    expect(boxData(await back(plus))[0]).toMatchObject({ minus: [1, 2, 3] });
    expect(boxData(await back(plus))[0].plus?.some(Number.isFinite) ?? false).toBe(false);
    expect(boxData(await back((x) => minus(plus(x))))[0].minus?.some(Number.isFinite) ?? false).toBe(false);
    expect((await back((x) => x)).cells).toEqual(box.cells);
  });
  it.each([['empty', '<c:v/>'], ['an error', '<c:v>#N/A</c:v>'], ['blank', '<c:v> </c:v>']])('stay cleared where each entry is %s', async (_n, v) => {
    const plus = (x: string) => x.replace(/<c:plus>.*?<\/c:plus>/, (all) => all.replace(/<c:v>[^<]*<\/c:v>/g, v));
    const [s] = boxData(await back(plus));
    expect(s.plus?.some(Number.isFinite) ?? false).toBe(false);
    expect(s.minus).toEqual([1, 2, 3]);
  });
});

describe('whole columns that chemistry formulas read, one inside another', () => {
  it('count each cell once toward the limit of cells looked after', () => {
    // (70,000 cells in A and 10 in B, read as A:A and as A:B: 70,010 of the 100,000 in all)
    const keys = [...Array.from({ length: 70_000 }, (_, r) => keyOf(r, 0)), ...Array.from({ length: 10 }, (_, r) => keyOf(r, 1))];
    const ms = { cells: [{ r: 0, c: 3, formula: '=SUM(A:A)' }, { r: 1, c: 3, formula: '=SUM(A:B)' }] } as unknown as WrittenSheet['ms'];
    heldCells([{ ms, name: 'Data', keys, at: (k) => k + 1 }]);
    expect(ms.held?.filter(([, c]) => c === 1).length).toBe(10);
    expect(ms.held?.length).toBe(70_010);
  });
  it('are looked after where one before them doesn\'t fit, and however many there are', () => {
    // (A:A, 60,000; C:C, 60,005, doesn't fit; A:B adds 10; and A1:A60000, A1:A59999... by name, which add none)
    const column = (c: number, n: number) => Array.from({ length: n }, (_, r) => keyOf(r, c));
    const names = Array.from({ length: 1500 }, (_, i) => ({ name: `Part${i}x`, formula: `=Data!$A$1:$A$${60_000 - i}` }));
    const ms = { cells: ['=SUM(A:A)', '=SUM(C:C)', '=SUM(A:B)', ...names.map((n) => `=SUM(${n.name})`)].map((formula, r) => ({ r, c: 5, formula })) } as unknown as WrittenSheet['ms'];
    heldCells([{ ms, name: 'Data', keys: [...column(0, 60_000), ...column(1, 10), ...column(2, 60_005)], at: (k) => k + 1 }], names);
    expect([0, 1, 2].map((c) => ms.held?.filter((x) => x[1] === c).length)).toEqual([60_000, 10, 0]);
  });
});

describe('what is said of an Office file\'s parts', () => {
  const zip = (f: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, strToU8(v)])));
  const rels = (xs: string) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${xs}</Relationships>`;
  const rel = (id: string, type: string, target: string, more = '') => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"${more}/>`;
  const TYPES = '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>';
  const book = (sheet: string, types = true) => readXlsx(zip({
    ...(types ? { '[Content_Types].xml': TYPES } : {}), '_rels/.rels': rels(rel('r1', 'officeDocument', 'xl/workbook.xml')),
    'xl/workbook.xml': `<workbook xmlns="${M}" xmlns:r="${REL}"><sheets><sheet name="One" sheetId="1" r:id="s1"/></sheets></workbook>`, 'xl/_rels/workbook.xml.rels': rels(sheet),
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${M}"><sheetData><row r="1"><c r="A1"><v>7</v></c></row></sheetData></worksheet>`,
  }));
  const deck = async (slide: object = {}) => {
    const d = Deck.blank(new Doc());
    d.docOf(0).bulk(() => { d.docOf(0).addShape({ kind: 'geo', geo: 'rect', x1: 100, y1: 100, x2: 180, y2: 140 }); });
    return pptx(d, slide);
  };

  it('a sheet that leads out of the file is not called missing from it', async () => {
    expect((await book(rel('s1', 'worksheet', 'https://example.com/sheet1.xml', ' TargetMode="External"'))).warnings).toEqual(['This file doesn\'t say which of its parts some sheets are in; they were left empty here, and saving over the file leaves out what they held.']);
  });
  it('a file with no list of its parts\' types says so', async () => {
    const got = await book(rel('s1', 'worksheet', 'worksheets/sheet1.xml'), false);
    expect([got.warnings, got.book.sheets[0].value(0, 0)]).toEqual([[NO_TYPES_NOTE], 7]);
    expect((await readDocx(zip({ '_rels/.rels': rels(rel('r1', 'officeDocument', 'word/document.xml')), 'word/document.xml': `<w:document xmlns:w="${W}"><w:body><w:p><w:r><w:t>Text</w:t></w:r></w:p></w:body></w:document>` }))).warnings).toEqual([NO_TYPES_NOTE]);
    const { '[Content_Types].xml': _, ...rest } = await deck();
    expect(readPptx(zipSync(rest)).warnings).toEqual([NO_TYPES_NOTE]);
  });
  it('a link to slide data outside the file is not called missing', async () => {
    const f = await deck();
    const linked = change(change(f, /^ppt\/slides\/_rels\/slide1\.xml\.rels$/, (x) => x.replace('</Relationships>', `${rel('far1', 'tags', 'https://example.com/tag.xml', ' TargetMode="External"')}</Relationships>`)),
      /^ppt\/slides\/slide1\.xml$/, (x) => x.replace('<p:custDataLst>', '<p:custDataLst><p:tags r:id="far1"/>'));
    expect(strFromU8(linked['ppt/slides/slide1.xml'])).toContain('r:id="far1"');
    expect(readPptx(zipSync(linked)).warnings).toEqual([]);
  });
  it('comments that can\'t be read are said once, without a word on their authors', async () => {
    const f = await deck({ comments: [{ id: 1, author: 'Researcher', date: '2026-01-02T03:04:05Z', text: 'Look here', x: 10, y: 10 }] });
    const got = readPptx(zipSync(change(change(f, /^ppt\/(?:commentAuthors|authors)\.xml$/, () => '<broken>'), /^ppt\/(?:modernC|c)omments\//, () => '<broken>')));
    expect(got.warnings).toEqual(['Some comments could not be read and were left out.']);
    // (nor where the authors are lost but there is no comment)
    const none = readPptx(zipSync(change(change(f, /^ppt\/(?:commentAuthors|authors)\.xml$/, () => '<broken>'), /^ppt\/(?:modernC|c)omments\//, (x) => x.replace(/(<p\w*:cmLst[^>]*>).*(<\/p\w*:cmLst>)/s, '$1$2'))));
    expect(none.warnings).toEqual([]);
  });
});
