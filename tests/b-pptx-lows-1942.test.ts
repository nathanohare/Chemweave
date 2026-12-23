// @vitest-environment jsdom
//
// PowerPoint, Word and Excel files: small fixes of 23 December 2026. Every file here is built in the test itself
// (simulated, not made by Office). The markup follows ECMA-376 Part 1 (DrawingML, PresentationML).

import { afterEach, describe, expect, it } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc, type Caption, type Shape } from '../src/model';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx, type PptxRead } from '../src/io/pptx-read';
import { soundLevels } from '../src/io/pptx-keep';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { Workbook } from '../src/sheet/workbook';
import { NS } from '../src/io/ooxml';
import { POINTS } from '../src/editor/arrange';
import { Deck } from '../src/deck/deck';
import { newDiagram, putDiagram } from '../src/design/diagrams';
import { partsColorHex, themeSlotHex } from '../src/io/dml-color';
import { readPictureFx } from '../src/io/picture-xml';
import { MAX_PART_NESTING, setPartNesting } from '../src/io/xml';
import { cellAlign } from '../src/table';
import type { TableData } from '../src/model';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const notes: string[] = [];
const opts: PptxOptions = {
  async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: b } : null; },
  async svgToPng() { return PNG; },
  notes,
};
const S1 = 'ppt/slides/slide1.xml';
const parse = (x: string) => new DOMParser().parseFromString(`<x xmlns:a="${NS.a}" xmlns:r="${NS.r}">${x}</x>`, 'application/xml').documentElement.firstElementChild!;

/** A deck of one blank slide made by `make`, saved here. */
async function saved(make: (d: Doc) => void): Promise<Uint8Array> {
  const deck = Deck.blank(new Doc()), d = new Doc();
  d.bulk(() => make(d));
  notes.length = 0;
  return writePptx({ size: deck.size, master: deck.master, slides: [{ id: 1, layout: 'blank', doc: d, notes: '' }] } as unknown as DeckData, opts);
}
const docOf = (got: PptxRead): Doc => { const d = new Doc(); d.style = { ...got.master.drawing }; d.restoreContents(got.slides[0].contents); return d; };
/** The file with a part changed. */
function edited(bytes: Uint8Array, change: (x: string) => string, at = S1): Uint8Array {
  const files = unzipSync(bytes), was = strFromU8(files[at]), now = change(was);
  expect(now).not.toBe(was);
  return zipSync({ ...files, [at]: strToU8(now) });
}
const only = <T,>(m: Map<number, T>): T => { expect(m.size).toBe(1); return [...m.values()][0]; };
const rect = (more: Partial<Shape> = {}): Omit<Shape, 'id'> => ({ kind: 'rect', x1: 100, y1: 100, x2: 180, y2: 160, ...more });

afterEach(() => { setPartNesting(MAX_PART_NESTING); });

describe('a diagram hidden in the Selection Pane', () => {
  it('is hidden with its frame after saving and opening again, and shown once PowerPoint shows its shapes', async () => {
    const file = await saved((d) => {
      putDiagram(d, POINTS, newDiagram('cycle', 'A\nB\nC'), { x: 50, y: 40 });
      for (const s of [...d.shapes.values()]) d.updateShape(s.id, { hidden: true });
      for (const a of [...d.arrows.values()]) d.updateArrow(a.id, { hidden: true });
    });
    const frame = (b: Uint8Array) => [...docOf(readPptx(b)).shapes.values()].filter((s) => s.diagram).map((s) => !!s.hidden);
    expect(frame(file)).toEqual([true]);
    expect(frame(edited(file, (x) => x.replaceAll(' hidden="1"', '')))).toEqual([false]);
  });
});

describe('a table whose alignment alone is changed in PowerPoint', () => {
  const table: TableData = { cols: [80, 80, 80], head: 1, lines: 'grid', align: ['left', 'right', 'right'], rows: [
    [{ runs: [{ text: 'A' }] }, { runs: [] }, { runs: [{ text: 'C' }] }],
    [{ runs: [{ text: 'B' }] }, { runs: [] }, { runs: [] }],
  ] } as TableData;
  const file = () => saved((d) => { d.addShape({ kind: 'table', x1: 100, y1: 100, x2: 340, y2: 160, table } as Omit<Shape, 'id'>); });
  const aligns = (b: Uint8Array) => { const t = [...docOf(readPptx(b)).shapes.values()].find((s) => s.table)!.table!; return t.rows.map((r, k) => r.map((_, c) => cellAlign(t, k, c))); };
  /** The nth cell of the table set in the middle. */
  const middle = (n: number) => (x: string) => { let k = 0; return x.replace(/<a:tc\b.*?<\/a:tc>/gs, (tc) => (k++ === n ? tc.replace(/algn="\w+"/, 'algn="ctr"') : tc)); };
  /** Without the print of its text, as earlier versions saved it. */
  const older = (b: Uint8Array) => {
    const files = unzipSync(b);
    for (const p of Object.keys(files)) if (/tags\/tag\d+\.xml$/.test(p)) files[p] = strToU8(strFromU8(files[p]).replace(/,&quot;pt&quot;:&quot;[^&]*&quot;/, ''));
    return zipSync(files);
  };

  it('keeps it in an empty cell of a column with no words, and the others as they were', async () => {
    expect(aligns(await file())).toEqual([['left', 'right', 'right'], ['left', 'right', 'right']]);
    expect(aligns(edited(await file(), middle(4)))).toEqual([['left', 'right', 'right'], ['left', 'center', 'right']]);
  });
  it('and in a file with no print of its text', async () => {
    const b = older(await file());
    expect(aligns(b)).toEqual([['left', 'right', 'right'], ['left', 'right', 'right']]);
    expect(aligns(edited(b, middle(3)))).toEqual([['left', 'right', 'right'], ['center', 'right', 'right']]);
  });
  it('and a column with no words keeps its own when a fill is changed', async () => {
    const b = edited(await file(), (x) => x.replace('<a:noFill/></a:tcPr>', '<a:solidFill><a:srgbClr val="FFCC00"/></a:solidFill></a:tcPr>'));
    const t = [...docOf(readPptx(b)).shapes.values()].find((s) => s.table)!.table!;
    expect(t.align?.[1]).toBe('right');
  });
});

describe('a table border with an empty width', () => {
  it('has the usual one, not none', async () => {
    const b = await saved((d) => { d.addShape({ kind: 'table', x1: 100, y1: 100, x2: 260, y2: 160, table: { cols: [80, 80], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'A' }] }, { runs: [{ text: 'B' }] }]] } } as unknown as Omit<Shape, 'id'>); });
    // (read as PowerPoint's own table: with no tag of ours)
    const got = readPptx(edited(b, (x) => x.replace(/(<a:ln[LRTB]) w="\d+"/g, '$1 w=""').replace(/<p:nvPr><p:custDataLst>.*?<\/p:nvPr>/gs, '<p:nvPr/>')));
    expect([...docOf(got).shapes.values()].find((s) => s.table)!.table!.lines).toBe('grid');
  });
});

describe('a placeholder\'s text styles kept in our tag', () => {
  it('are not written back with a number out of its range or in the wrong unit', () => {
    const level = (at: string, inside = '') => soundLevels(`<a:lvl1pPr ${at}>${inside}</a:lvl1pPr>`);
    // (the ranges of dml-main.xsd: a size from 100 to 400,000, a level from 0 to 8, a space of 0 to 158,400, or a percentage)
    expect(level('marL="342900" indent="-342900" lvl="8"', '<a:lnSpc><a:spcPct val="90%"/></a:lnSpc><a:spcBef><a:spcPts val="1000"/></a:spcBef><a:buSzPct val="100000"/><a:defRPr sz="2800" kern="1200"/>')).toBe(true);
    // (an arrowhead's w is a word: 20.1.8.38 headEnd)
    expect(level('lvl="0"', '<a:defRPr><a:ln w="9525"><a:headEnd w="med" len="med"/></a:ln></a:defRPr>')).toBe(true);
    for (const bad of ['lvl="99"', 'marL="-5"', 'indent="99999999"']) expect(level(bad), bad).toBe(false);
    for (const bad of ['<a:defRPr sz="-100"/>', '<a:defRPr kern="12%"/>', '<a:spcBef><a:spcPts val="100%"/></a:spcBef>', '<a:spcBef><a:spcPct val="99999999"/></a:spcBef>', '<a:buSzPct val="5%"/>']) expect(level('lvl="0"', bad), bad).toBe(false);
  });
});

describe('a layout\'s text styles with numbers out of their range', () => {
  it('are not written back', async () => {
    const b = await saved((d) => { d.addCaption({ x: 100, y: 100, runs: [{ text: 'Here' }], justify: 'left' } as Omit<Caption, 'id'>); });
    const files = unzipSync(b);
    const at = Object.keys(files).filter((p) => /slideLayouts\/slideLayout\d+\.xml$/.test(p));
    let put = 0;
    for (const p of at) files[p] = strToU8(strFromU8(files[p]).replace(/<a:lstStyle(?:\/>|>.*?<\/a:lstStyle>)/gs, () => { put++; return '<a:lstStyle><a:lvl1pPr marL="-5" lvl="99" indent="0"><a:defRPr sz="-100" b="1"/></a:lvl1pPr></a:lstStyle>'; }).replace(/<p:custDataLst>.*?<\/p:custDataLst>/gs, ''));
    expect(put).toBeGreaterThan(0);
    // (as a file made in PowerPoint, with none of our tags)
    for (const p of Object.keys(files)) if (/^ppt\/(presentation|slideMasters\/\w+|slides\/\w+)\.xml$/.test(p)) files[p] = strToU8(strFromU8(files[p]).replace(/<p:custDataLst>.*?<\/p:custDataLst>/gs, ''));
    const got = readPptx(zipSync(files));
    const kept = JSON.stringify(got.master);
    expect(kept).toContain('lvl1pPr');
    for (const bad of ['-100', 'lvl=\\"99', 'marL=\\"-5']) expect(kept, bad).not.toContain(bad);
  });
});

describe('a color given by its parts', () => {
  const el = (x: string) => parse(x) as Element;
  it('is not black for a part that is no number', () => {
    // (hue 0, full saturation and half luminance is pure red: ECMA-376 Part 1, 20.1.2.3.13)
    expect(partsColorHex(el('<a:hslClr hue="0" sat="x" lum="x"/>'))).toBe('FF0000');
    expect(partsColorHex(el('<a:scrgbClr r="x" g="x" b="x"/>'))).not.toBe('000000');
    expect(partsColorHex(el('<a:scrgbClr r="100000" g="0" b="0"/>'))).toBe('FF0000');
    expect(partsColorHex(el('<a:srgbClr val="FF0000"/>'))).toBeNull();
  });
  it('recolors a picture, in Word and Excel too', () => {
    const blip = (c: string) => readPictureFx(parse(`<a:blip><a:duotone><a:prstClr val="black"/>${c}</a:duotone></a:blip>`), null);
    expect(JSON.stringify(blip('<a:hslClr hue="0" sat="100000" lum="50000"/>'))).toBe(JSON.stringify(blip('<a:srgbClr val="FF0000"/>')));
    expect(JSON.stringify(blip('<a:scrgbClr r="100000" g="0" b="0"/>'))).toBe(JSON.stringify(blip('<a:srgbClr val="FF0000"/>')));
  });
});

describe('a theme color given by its parts', () => {
  it('is that color, not black', () => {
    expect(themeSlotHex(parse('<a:hslClr hue="0" sat="100000" lum="50000"/>') as Element)).toBe('FF0000');
    expect(themeSlotHex(parse('<a:scrgbClr r="0" g="0" b="100000"/>') as Element)).toBe('0000FF');
    expect(themeSlotHex(parse('<a:prstClr val="red"/>') as Element)?.toUpperCase()).toBe('FF0000');
    expect(themeSlotHex(parse('<a:srgbClr val="123456"/>') as Element)).toBe('123456');
  });
});

describe('a gradient outline', () => {
  const grad = '<a:gradFill><a:gsLst><a:gs pos="100000"><a:srgbClr val="CC0000"/></a:gs><a:gs pos="0"><a:srgbClr val="FFFFFF"/></a:gs></a:gsLst><a:lin ang="0"/></a:gradFill>';
  it('of a picture or a table comes in as one color too', async () => {
    const pic = await saved((d) => { d.addShape({ ...rect(), kind: 'picture', src: `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`, look: { line: 2, lineColor: '#112233' } } as Omit<Shape, 'id'>); });
    const p = readPptx(edited(pic, (x) => x.replace(/(<a:ln\b[^>]*>)<a:solidFill>.*?<\/a:solidFill>/s, `$1${grad}`)));
    expect(only(docOf(p).shapes).look).toMatchObject({ line: 2, lineColor: '#cc0000' });
    expect(p.warnings.join()).toContain('Gradient outlines');
    const tab = await saved((d) => { d.addShape({ kind: 'table', x1: 100, y1: 100, x2: 260, y2: 160, table: { cols: [80, 80], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'A' }] }, { runs: [{ text: 'B' }] }]] } } as unknown as Omit<Shape, 'id'>); });
    const t = readPptx(edited(tab, (x) => x.replace(/(<a:ln[LRTB] [^>]*>)<a:solidFill>.*?<\/a:solidFill>/gs, `$1${grad}`).replace(/<p:nvPr><p:custDataLst>.*?<\/p:nvPr>/gs, '<p:nvPr/>')));
    const s = [...docOf(t).shapes.values()].find((k) => k.table)!;
    expect([s.table!.lines, s.color]).toEqual(['grid', '#cc0000']);
  });
  it('comes in as one color, said so, not as none', async () => {
    const b = await saved((d) => { d.addShape({ ...rect(), kind: 'geo', geo: 'rect', filled: true, fillColor: '#ffffff', color: '#112233', lineWidth: 3 } as Omit<Shape, 'id'>); });
    const got = readPptx(edited(b, (x) => x.replace(/(<a:ln w="38100">)<a:solidFill>.*?<\/a:solidFill>/, '$1<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="FFFFFF"><a:alpha val="0"/></a:srgbClr></a:gs><a:gs pos="100000"><a:srgbClr val="CC0000"/></a:gs></a:gsLst><a:lin ang="0"/></a:gradFill>').replace(/<p:nvPr><p:custDataLst>.*?<\/p:nvPr>/gs, '<p:nvPr/>')));
    const s = only(docOf(got).shapes);
    expect([s.color, s.lineWidth]).toEqual(['#cc0000', 3]);
    expect(got.warnings.join()).toContain('Gradient outlines');
  });
  it('and a see-through outline in a gradient box\'s first color, given in PowerPoint, stays when saved', async () => {
    const b = await saved((d) => { d.addShape(rect({ filled: true, fill: 'gradient', fillColor: '#3366cc', fill2: '#ffffff', color: '#000000', lineWidth: 4 })); });
    const got = readPptx(edited(b, (x) => x.replace(/<a:ln w="\d+">.*?<\/a:ln>/s, '<a:ln w="50800"><a:solidFill><a:srgbClr val="3366CC"><a:alpha val="50000"/></a:srgbClr></a:solidFill></a:ln>')));
    const d = docOf(got);
    const deck = Deck.blank(new Doc());
    const again = strFromU8(unzipSync(await writePptx({ size: deck.size, master: deck.master, slides: [{ id: 1, layout: 'blank', doc: d, notes: '' }] } as unknown as DeckData, opts))[S1]);
    expect(again).toMatch(/<a:ln w="50800"><a:solidFill><a:srgbClr val="3366CC"><a:alpha val="50000"\/>/i);
  });
});

describe('a shaded box with an outline in its lightest color, saved here', () => {
  it('comes back as the box it was', async () => {
    const b = await saved((d) => { d.addShape(rect({ filled: true, fill: 'shaded', fillColor: '#3366cc', color: '#e0e8f7', lineWidth: 2 })); });
    expect(strFromU8(unzipSync(b)[S1]).toLowerCase().split('e0e8f7').length).toBe(3);
    expect(only(docOf(readPptx(b)).shapes)).toMatchObject({ kind: 'rect', fill: 'shaded', fillColor: '#3366cc', color: '#e0e8f7' });
  });
});

describe('text in the Symbol font', () => {
  it('that has it from its list style shows the signs it does', async () => {
    const b = await saved((d) => { d.addCaption({ x: 100, y: 100, runs: [{ text: 'abc' }], justify: 'left' } as Omit<Caption, 'id'>); });
    const got = readPptx(edited(b, (x) => x.replace(/<p:nvPr><p:custDataLst>.*?<\/p:nvPr>/gs, '<p:nvPr/>').replace(/<a:latin [^>]*\/>/g, '').replace('<a:lstStyle/>', '<a:lstStyle><a:lvl1pPr><a:defRPr><a:latin typeface="Symbol"/></a:defRPr></a:lvl1pPr></a:lstStyle>')));
    const c = only(docOf(got).captions);
    expect(c.runs.map((r) => r.text).join('')).toBe('\u03b1\u03b2\u03c7');
    expect(c.runs.some((r) => /symbol/i.test(r.font ?? ''))).toBe(false);
  });
});

describe('text set not to wrap in PowerPoint', () => {
  const text = 'A line of some length in the middle';
  it('stays on one line in a box made narrower, about the box\'s middle', async () => {
    const b = await saved((d) => { d.addCaption({ x: 100, y: 100, runs: [{ text }], justify: 'center', wrap: 400 } as Omit<Caption, 'id'>); });
    const got = readPptx(edited(b, (x) => x.replace('wrap="square"', 'wrap="none"').replace(/<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="\d+"/g, (_m, l, t) => `<a:off x="${Number(l) + 180 * 12700}" y="${t}"/><a:ext cx="${40 * 12700}"`)));
    const c = only(docOf(got).captions);
    // (its box is 40 wide with its middle 200 from the old left edge, as before)
    expect(c.wrap).toBeGreaterThan(100);
    expect(c.x + c.wrap! / 2).toBeCloseTo(300, 0);
  });
  it('and wraps, where it was, once made narrower here and saved', async () => {
    const b = await saved((d) => { d.addCaption({ x: 100, y: 100, runs: [{ text }], justify: 'center', wrap: 400 } as Omit<Caption, 'id'>); });
    const c = only(docOf(readPptx(edited(b, (x) => x.replace('wrap="square"', 'wrap="none"')))).captions);
    const next = { ...c, x: 100, wrap: 90 };
    const again = only(docOf(readPptx(await saved((d) => { d.addCaption(next); }))).captions);
    expect(again.x).toBeCloseTo(100, 1);
    expect(again.wrap).toBeCloseTo(90, 1);
  });
});

describe('a picture fill that can\'t be read', () => {
  it('is said to be left out of the file', async () => {
    await saved((d) => { d.addShape({ ...rect(), kind: 'geo', geo: 'rect', filled: true, fillColor: '#ffffff', picFill: { src: 'data:image/png;base64,%%%' } } as Omit<Shape, 'id'>); });
    expect(notes.length).toBe(1);
  });
});

describe('a table styles part nested too deep', () => {
  it('costs the table its style, not the table', async () => {
    const b = await saved((d) => { d.addShape({ kind: 'table', x1: 100, y1: 100, x2: 260, y2: 160, table: { cols: [80, 80], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'Here' }] }, { runs: [{ text: 'B' }] }]] } } as unknown as Omit<Shape, 'id'>); });
    const files = unzipSync(b), path = Object.keys(files).find((p) => /tableStyles\.xml$/.test(p))!;
    files[path] = strToU8(`<a:tblStyleLst xmlns:a="${NS.a}">${'<a:x>'.repeat(MAX_PART_NESTING + 5)}${'</a:x>'.repeat(MAX_PART_NESTING + 5)}</a:tblStyleLst>`);
    files[S1] = strToU8(strFromU8(files[S1]).replace(/<a:tableStyleId>[^<]*/, '<a:tableStyleId>{00000000-1111-2222-3333-444444444444}').replace(/<p:nvPr><p:custDataLst>.*?<\/p:nvPr>/gs, '<p:nvPr/>'));
    const got = readPptx(zipSync(files));
    expect([...docOf(got).shapes.values()].find((s) => s.table)?.table?.rows[0][0].runs.map((r) => r.text).join('')).toBe('Here');
    expect(got.warnings.join()).toContain('style');
  });
});

describe('lengths with a unit in an Excel drawing', () => {
  it('are read as lengths', async () => {
    const book = new Workbook();
    book.sheets[0].objects = [{ id: 1, kind: 'shape', geo: 'rect', at: { row: 2, col: 1, dx: 12, dy: 6 }, w: 96, h: 48, line: '#112233', lineW: 2 } as never];
    const bytes = await writeXlsx(book, { box: () => ({ w: 60, h: 40 }), picture: async () => null });
    const at = Object.keys(unzipSync(bytes)).find((p) => /drawings\/drawing\d+\.xml$/.test(p))!;
    // (12 px at 96 to the inch is 9 pt)
    const got = await readXlsx(edited(bytes, (x) => { expect(x).toContain('<xdr:colOff>114300<'); expect(x).toContain('<a:ln w="25400"'); return x.replace('<xdr:colOff>114300<', '<xdr:colOff>9pt<').replace('<a:ln w="25400"', '<a:ln w="2pt"'); }, at));
    const o = got.book.sheets[0].objects![0] as unknown as { at: { dx: number }; lineW?: number };
    expect([o.at.dx, o.lineW]).toEqual([12, 2]);
  });
});

describe('ink that can\'t be read', () => {
  it('is said to be left out', async () => {
    const b = await saved((d) => { d.addShape(rect()); });
    expect(readPptx(b).warnings.join()).not.toMatch(/\bink\b/);
    // (with no picture beside it, and naming a part that isn't there)
    const got = readPptx(edited(b, (x) => x.replace('</p:spTree>', '<p14:contentPart xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" r:id="rId99"><p14:nvContentPartPr><p14:cNvPr id="90" name="Ink 1"/><p14:cNvContentPartPr/><p14:nvPr/></p14:nvContentPartPr><p14:xfrm><a:off x="0" y="0"/><a:ext cx="127000" cy="127000"/></p14:xfrm></p14:contentPart></p:spTree>')));
    expect(got.warnings.join()).toMatch(/ink could not be read/);
  });
});
