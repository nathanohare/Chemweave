// @vitest-environment jsdom
//
// How PowerPoint files are read and saved (coordinators #2231). Every file is built here: one saved by this program, its own
// marks taken out so it reads as another program's, and changed as PowerPoint writes it (ECMA-376 Part 1, DrawingML and
// PresentationML; the sections are named beside each test). Nothing in it was made by PowerPoint.
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Doc, type Shape, type TableData } from '../src/model';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx, type PptxRead } from '../src/io/pptx-read';
import { shapeMathPicture } from '../src/deck/equation';
import { Deck, type Master } from '../src/deck/deck';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
const S1 = 'ppt/slides/slide1.xml';
type Slide = DeckData['slides'][number];

const write = (doc: Doc, master: Master, layout: Slide['layout'] = 'blank') => writePptx({ size: Deck.blank(new Doc()).size, master, slides: [{ id: 1, layout, doc, notes: '' }] } as DeckData, opts);
/** A deck of one slide made by `make`. */
async function made(make: (d: Doc) => void, layout: Slide['layout'] = 'blank', more: Partial<Master> = {}): Promise<Uint8Array> {
  const d = new Doc();
  d.bulk(() => make(d));
  return write(d, { ...Deck.blank(new Doc()).master, ...more }, layout);
}
/** The file saved again after it was opened. */
async function again(got: PptxRead, change?: (d: Doc) => void): Promise<Uint8Array> {
  const d = new Doc();
  d.style = { ...got.master.drawing };
  d.restoreContents(got.slides[0].contents);
  if (change) d.edit('change', () => change(d));
  return write(d, got.master, got.slides[0].layout);
}
/** The file with one of its parts changed. */
function edited(bytes: Uint8Array, path: string, change: (x: string) => string): Uint8Array {
  const files = unzipSync(bytes), was = strFromU8(files[path]), now = change(was);
  expect(now, path).not.toBe(was);
  return zipSync({ ...files, [path]: strToU8(now) });
}
/** The file as one another program made: none of this program's own marks in it. */
const foreign = (bytes: Uint8Array): Uint8Array => zipSync(Object.fromEntries(Object.entries(unzipSync(bytes)).map(([p, b]) => [p, /\.xml$/.test(p) ? strToU8(strFromU8(b).replace(/<p:custDataLst>.*?<\/p:custDataLst>/gs, '')) : b])));
const part = (b: Uint8Array, path = S1) => strFromU8(unzipSync(b)[path]);
const table = (): Omit<Shape, 'id'> => ({ kind: 'table', x1: 60, y1: 60, x2: 260, y2: 120, table: { cols: [100, 100], rows: [[{ runs: [{ text: 'Entry' }] }, { runs: [{ text: 'Yield', color: '#ff0000' }] }], [{ runs: [{ text: '1' }], fill: '#00ff00' }, { runs: [{ text: '90' }] }]], head: 1, lines: 'grid' } as TableData });
const tableIn = (got: PptxRead) => got.slides[0].contents.shapes.find((s) => s.table)!.table!;

// 20.1.2.3.1 (alpha): 15% of black on white is D9D9D9
describe('a see-through fill of a table cell', () => {
  it('looks as it does on the slide', async () => {
    const file = edited(foreign(await made((d) => { d.addShape(table()); })), S1, (x) => x.replace('<a:srgbClr val="00FF00"/>', '<a:srgbClr val="000000"><a:alpha val="15000"/></a:srgbClr>'));
    expect(tableIn(readPptx(file)).rows[1][0].fill?.toLowerCase()).toBe('#d9d9d9');
    // (an opaque one is as it was)
    expect(tableIn(readPptx(foreign(await made((d) => { d.addShape(table()); })))).rows[1][0].fill?.toLowerCase()).toBe('#00ff00');
    // (on a black slide 15% of white is 262626, and one all see-through is No Fill)
    const dark = async (alpha: number) => tableIn(readPptx(edited(foreign(await made((d) => { d.addShape(table()); }, 'blank', { background: '#000000' })), S1, (x) => x.replace('<a:srgbClr val="00FF00"/>', `<a:srgbClr val="FFFFFF"><a:alpha val="${alpha}"/></a:srgbClr>`)))).rows[1][0].fill?.toLowerCase();
    expect(await dark(15000)).toBe('#262626');
    expect(await dark(0)).toBeUndefined();
  });
});

// 20.1.2.3.29 (schemeClr)
describe('theme colors in a table', () => {
  const file = async () => edited(foreign(await made((d) => { d.addShape(table()); })), S1, (x) => x.replace('<a:srgbClr val="FF0000"/>', '<a:schemeClr val="accent1"/>').replace('<a:srgbClr val="00FF00"/>', '<a:schemeClr val="accent2"/>'));
  it('are saved as those theme colors', async () => {
    const xml = part(await again(readPptx(await file())));
    expect(xml).toContain('<a:solidFill><a:schemeClr val="accent1"/></a:solidFill>');
    expect(xml).toContain('<a:solidFill><a:schemeClr val="accent2"/></a:solidFill>');
  });
  it('follow other theme colors picked in PowerPoint', async () => {
    const saved = await again(readPptx(await file()));
    const other = edited(saved, 'ppt/theme/theme1.xml', (x) => x.replace(/(<a:accent1><a:srgbClr val=")[0-9A-Fa-f]{6}/, '$1123456').replace(/(<a:accent2><a:srgbClr val=")[0-9A-Fa-f]{6}/, '$1654321'));
    const t = tableIn(readPptx(other));
    expect(t.rows[0][1].runs[0].color?.toLowerCase()).toBe('#123456');
    expect(t.rows[1][0].fill?.toLowerCase()).toBe('#654321');
    // (with the same theme, the table as it was saved)
    expect(tableIn(readPptx(saved)).rows).toEqual(tableIn(readPptx(await file())).rows);
  });
  it('keep citations and formulas when they do', async () => {
    const recolor = (b: Uint8Array) => edited(b, 'ppt/theme/theme1.xml', (x) => x.replace(/(<a:accent1><a:srgbClr val=")[0-9A-Fa-f]{6}/, '$1123456'));
    const themed = edited(foreign(await made((d) => { d.addShape(table()); d.addCaption({ x: 60, y: 300, runs: [{ text: 'Yields', color: '#ff0000' }], justify: 'left', wrap: 200 }); })), S1, (x) => x.replaceAll('<a:srgbClr val="FF0000"/>', '<a:schemeClr val="accent1"/>'));
    const saved = await again(readPptx(themed), (d) => {
      const c = [...d.captions.values()][0], s = [...d.shapes.values()][0];
      d.updateCaption(c.id, { runs: [...c.runs, { text: ' of H2O', formula: true }] });
      d.updateShape(s.id, { table: { ...s.table!, rows: s.table!.rows.map((row, r) => row.map((x, k) => (r === 0 && k === 1 ? { ...x, runs: [...x.runs, { text: ' H2O', formula: true }] } : x))) } });
    });
    const same = readPptx(saved).slides[0].contents, now = readPptx(recolor(saved)).slides[0].contents;
    const words = (c: typeof now) => [c.captions[0].runs, c.shapes.find((s) => s.table)!.table!.rows[0][1].runs];
    for (const runs of words(same)) expect(runs.some((r) => r.formula)).toBe(true);
    words(now).forEach((runs, k) => {
      expect(runs[0].color?.toLowerCase()).toBe('#123456');
      expect(runs.slice(1)).toEqual(words(same)[k].slice(1));
    });
  });
  it('do so where the words have no color of their own', async () => {
    const own = await again(readPptx(edited(foreign(await made((d) => { d.addShape(table()); })), S1, (x) => x.replaceAll('<a:srgbClr val="000000"/>', '<a:schemeClr val="tx1"/>'))));
    expect(part(own)).toContain('<a:schemeClr val="tx1"/>');
    const other = edited(own, 'ppt/theme/theme1.xml', (x) => x.replace(/<a:dk1>.*?<\/a:dk1>/s, '<a:dk1><a:srgbClr val="2255AA"/></a:dk1>'));
    expect(tableIn(readPptx(other)).rows[0][0].runs[0].color?.toLowerCase()).toBe('#2255aa');
    expect(tableIn(readPptx(own)).rows[0][0].runs[0].color).toBeUndefined();
  });
  it('leave the colors of its style as they were', async () => {
    const styled = async () => { const t = table(); return edited(foreign(await made((d) => { d.addShape({ ...t, table: { ...t.table!, lines: 'acs', style: 'pp-medium2-1', styleColor: '#ff0000', rows: t.table!.rows.map((r) => r.map((c) => ({ runs: c.runs }))) } as TableData }); })), 'ppt/theme/theme1.xml', (x) => x.replace(/(<a:accent1><a:srgbClr val=")[0-9A-Fa-f]{6}/, '$1FF0000')); };
    const first = readPptx(await styled());
    const saved = await again(first);
    const cells = [...part(saved).matchAll(/<a:tcPr.*?<\/a:tcPr>/gs)].map((m) => m[0]).join('');
    expect(cells).toContain('<a:srgbClr');
    expect(cells).not.toContain('schemeClr');
  });
  it('do so in a text box too', async () => {
    const text = edited(foreign(await made((d) => { d.addCaption({ x: 60, y: 300, runs: [{ text: 'Yields', color: '#ff0000' }], justify: 'left', wrap: 200 }); })), S1, (x) => x.replace('<a:srgbClr val="FF0000"/>', '<a:schemeClr val="accent1"/>'));
    const saved = await again(readPptx(text));
    const other = edited(saved, 'ppt/theme/theme1.xml', (x) => x.replace(/(<a:accent1><a:srgbClr val=")[0-9A-Fa-f]{6}/, '$1123456'));
    expect(readPptx(other).slides[0].contents.captions[0].runs[0].color?.toLowerCase()).toBe('#123456');
  });

  // (the colors of two words, each an accent of the theme)
  const two = async () => again(readPptx(edited(foreign(await made((d) => {
    d.addCaption({ x: 60, y: 300, runs: [{ text: 'One ', color: '#ff0000' }, { text: 'two', color: '#00ff00' }], justify: 'left', wrap: 200 });
    const t = table();
    d.addShape({ ...t, table: { ...t.table!, rows: [[{ runs: [{ text: 'One ', color: '#ff0000' }, { text: 'two', color: '#00ff00' }] }, { runs: [{ text: 'Yield' }] }]] } as TableData });
  })), S1, (x) => x.replaceAll('<a:srgbClr val="FF0000"/>', '<a:schemeClr val="accent1"/>').replaceAll('<a:srgbClr val="00FF00"/>', '<a:schemeClr val="accent2"/>'))));
  const accents = (b: Uint8Array, one: string, other: string) => edited(b, 'ppt/theme/theme1.xml', (x) => x.replace(/(<a:accent1><a:srgbClr val=")[0-9A-Fa-f]{6}/, `$1${one}`).replace(/(<a:accent2><a:srgbClr val=")[0-9A-Fa-f]{6}/, `$1${other}`));
  const colors = (b: Uint8Array) => { const c = readPptx(b).slides[0].contents; return [c.captions[0].runs, c.shapes.find((s) => s.table)!.table!.rows[0][0].runs].map((runs) => ['One', 'two'].map((w) => runs.find((r) => r.text.includes(w))?.color?.toLowerCase())); };
  it('follow two that changed places, one like another, and black', async () => {
    const saved = await two(), was = colors(saved)[0].map((c) => c!.slice(1));
    expect(colors(accents(saved, was[1], was[0]))).toEqual(Array(2).fill([`#${was[1]}`, `#${was[0]}`]));
    expect(colors(accents(saved, was[1], was[1])).map((c) => new Set(c))).toEqual(Array(2).fill(new Set([`#${was[1]}`])));
    // (black, which words in a plain text box or table have with no color of their own)
    expect(colors(accents(saved, '000000', was[1]))).toEqual(Array(2).fill([undefined, `#${was[1]}`]));
  });

  it('stay black in a heading row whose own words are white', async () => {
    const t = table();
    const file = edited(foreign(await made((d) => { d.addShape({ ...t, table: { ...t.table!, lines: 'acs', style: 'pp-medium2-1', rows: t.table!.rows.map((r) => r.map((c) => ({ runs: c.runs }))) } as TableData }); })), S1, (x) => x.replace('<a:srgbClr val="FF0000"/>', '<a:schemeClr val="accent2"/>'));
    const saved = await again(readPptx(file));
    const head = (b: Uint8Array) => tableIn(readPptx(b)).rows[0].map((c) => c.runs[0].color?.toLowerCase());
    expect(head(saved)[0]).toBeUndefined();
    const black = edited(saved, 'ppt/theme/theme1.xml', (x) => x.replace(/(<a:accent2><a:srgbClr val=")[0-9A-Fa-f]{6}/, '$1000000'));
    expect(head(black)).toEqual([undefined, '#000000']);
  });

  it('take Bold from a table style picked in PowerPoint', async () => {
    const saved = await again(readPptx(foreign(await made((d) => { d.addShape(table()); }))), (d) => {
      const s = [...d.shapes.values()][0];
      d.updateShape(s.id, { table: { ...s.table!, rows: s.table!.rows.map((row, r) => row.map((x, k) => (r === 0 && k === 1 ? { ...x, runs: [...x.runs, { text: ' H2O', formula: true }] } : x))) } });
    });
    const id = '{11111111-2222-4333-8444-555555555555}';
    const styled = edited(edited(saved, S1, (x) => x.replace(/<a:tableStyleId>[^<]*/, `<a:tableStyleId>${id}`)), 'ppt/tableStyles.xml', (x) => x.replace(/(<a:tblStyleLst[^>]*?)\/?>(<\/a:tblStyleLst>)?/, `$1><a:tblStyle styleId="${id}" styleName="Bold heading"><a:firstRow><a:tcTxStyle b="on"/><a:tcStyle><a:tcBdr/></a:tcStyle></a:firstRow></a:tblStyle></a:tblStyleLst>`));
    const runs = tableIn(readPptx(styled)).rows[0][1].runs;
    expect(runs.some((r) => r.formula)).toBe(true);
    expect(runs.filter((r) => r.text.trim()).every((r) => r.bold)).toBe(true);
    expect(tableIn(readPptx(styled)).rows[1][1].runs[0].bold).toBeUndefined();
  });
});

// 20.1.8.21 (custDash) and 20.1.8.22 (ds: d and sp in shares of the line's width)
describe('an outline with dashes of its own lengths', () => {
  const lineOf = async (ds: string) => {
    const file = edited(foreign(await made((d) => { d.addShape({ kind: 'geo', geo: 'rect', x1: 60, y1: 60, x2: 160, y2: 120, dashed: true } as Omit<Shape, 'id'>); })), S1, (x) => x.replace('<a:prstDash val="dash"/>', `<a:custDash>${ds}</a:custDash>`));
    return readPptx(file).slides[0].contents.shapes[0];
  };
  it('is dashed or dotted, not solid', async () => {
    expect(await lineOf('<a:ds d="400000" sp="300000"/>')).toMatchObject({ dashed: true });
    expect(await lineOf('<a:ds d="400%" sp="300%"/>')).toMatchObject({ dashed: true });
    expect(await lineOf('<a:ds d="100000" sp="100000"/>')).toMatchObject({ dotted: true });
    expect((await lineOf('')).dashed).toBeFalsy();
  });
});

describe('a cropped equation on a slide', () => {
  // (no source needed: the crop is the one set in this test)
  it('is saved cropped, and is an equation again when the file is opened here', async () => {
    const math = { tex: '\\frac{a}{b}+c', size: 18, color: '#000000', font: 'Arial' }, crop = { l: 0.25, t: 0, r: 0.25, b: 0 };
    const src = shapeMathPicture(math, (t, size) => t.length * size * 0.5);
    const file = await made((d) => { d.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 160, y2: 140, src, px: { w: 120, h: 40 }, math, crop }); });
    expect(part(file)).toContain('<a:srcRect l="25000" t="0" r="25000" b="0"/>');
    expect(part(file)).not.toContain('oMathPara');
    const back = readPptx(file).slides[0].contents.shapes[0];
    expect(back.math?.tex).toBe(math.tex);
    expect(back.crop).toEqual(crop);
    // (its alt text there is the equation in words, and here it has none of its own)
    expect(part(file)).toMatch(/ descr="[^"]+"/);
    expect(back.alt).toBeUndefined();
    expect(back.x2 - back.x1).toBeCloseTo(60, 1);
    // (in a box wider than it is, it is drawn in the middle of the whole box, not stretched: its picture is as wide for its height as that box)
    const wide = await made((d) => { d.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 300, y2: 140, src, px: { w: 120, h: 40 }, math, crop }); });
    const svg = Object.entries(unzipSync(wide)).filter(([p]) => p.includes('/media/')).map(([, b]) => strFromU8(b)).join('');
    const [, w, h] = /viewBox="\S+ \S+ ([\d.]+) ([\d.]+)"/.exec(svg)!;
    expect(Number(w) / Number(h)).toBeCloseTo(400 / 40, 1);
    // (the print it goes with is of the SVG and of the PNG, as a structure's)
    const tags = Object.entries(unzipSync(wide)).filter(([p]) => p.includes('/tags/')).map(([, b]) => strFromU8(b)).join('');
    expect(tags).toMatch(/PRINT" val="[^" ]+ [^" ]+"/i);
    // (one that isn't cropped is PowerPoint's own equation)
    expect(part(await made((d) => { d.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 160, y2: 140, src, px: { w: 120, h: 40 }, math }); }))).toContain('oMathPara');
  });
});

// 19.3.1.27 (notesMaster) and 19.3.1.24 (handoutMaster): each has a theme part of its own
describe('what is drawn on the Notes Master and Handout Master', () => {
  it('keeps the theme its colors are from', async () => {
    const bar = '<p:sp><p:nvSpPr><p:cNvPr id="90" name="Bar"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="91440"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></p:spPr></p:sp>';
    let file = foreign(await made(() => undefined, 'blank', { notesHF: { header: 'Example Lab', footer: '', date: false, pageNumbers: true } } as Partial<Master>));
    for (const m of ['notesMasters/notesMaster1', 'handoutMasters/handoutMaster1']) file = edited(file, `ppt/${m}.xml`, (x) => x.replace('</p:spTree>', `${bar}</p:spTree>`));
    for (const [n, c] of [[2, 'ABCDEF'], [3, 'FEDCBA']]) file = edited(file, `ppt/theme/theme${n}.xml`, (x) => x.replace(/(<a:accent1><a:srgbClr val=")[0-9A-Fa-f]{6}/, `$1${c}`));
    let now = file;
    for (let turn = 0; turn < 2; turn++) {
      now = await again(readPptx(now));
      expect(part(now, 'ppt/theme/theme2.xml')).toContain('<a:accent1><a:srgbClr val="ABCDEF"/>');
      expect(part(now, 'ppt/theme/theme3.xml')).toContain('<a:accent1><a:srgbClr val="FEDCBA"/>');
      expect(part(now, 'ppt/theme/theme1.xml')).not.toContain('ABCDEF');
    }
  });
});

describe('what is drawn on a notes page', () => {
  it('keeps the theme its colors are from, also with nothing drawn on the Notes Master', async () => {
    const d = new Doc();
    let file = foreign(await writePptx({ size: Deck.blank(new Doc()).size, master: Deck.blank(new Doc()).master, slides: [{ id: 1, layout: 'blank', doc: d, notes: 'Example' }] } as DeckData, opts));
    const bar = '<p:sp><p:nvSpPr><p:cNvPr id="90" name="Bar"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="91440"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></p:spPr></p:sp>';
    file = edited(file, 'ppt/notesSlides/notesSlide1.xml', (x) => x.replace('</p:spTree>', `${bar}</p:spTree>`));
    file = edited(file, 'ppt/theme/theme2.xml', (x) => x.replace(/(<a:accent1><a:srgbClr val=")[0-9A-Fa-f]{6}/, '$1ABCDEF'));
    const got = readPptx(file);
    expect(got.slides[0].notesKept?.shapes).toHaveLength(1);
    expect(got.master.notesTheme?.xml).toContain('ABCDEF');
  });
});

// 21.1.2.4.13 to 21.1.2.4.21 (lvl1pPr to lvl9pPr)
describe('the sizes of the levels of a slide master\'s text', () => {
  const sizes = (b: Uint8Array) => [...part(b, 'ppt/slideMasters/slideMaster1.xml').match(/<p:bodyStyle>.*?<\/p:bodyStyle>/s)![0].matchAll(/<a:defRPr sz="(\d+)"/g)].map((m) => Number(m[1]));
  it('are saved as the file had them, and lines typed here keep their size', async () => {
    const own = await made((d) => { d.addCaption({ x: 60, y: 200, ph: 'body', runs: [{ text: 'First\nSecond' }], paras: [{ list: 'bullet' }, { list: 'bullet', level: 1 }], justify: 'left', wrap: 600, boxH: 300 }); }, 'title-content');
    let k = 0;
    const file = edited(foreign(own), 'ppt/slideMasters/slideMaster1.xml', (x) => x.replace(/<p:bodyStyle>.*?<\/p:bodyStyle>/s, (b) => b.replace(/<a:defRPr sz="\d+"/g, () => `<a:defRPr sz="${[2800, 2400, 2000, 1800][Math.min(3, k++)]}"`)));
    const got = readPptx(file);
    const size = (g: PptxRead) => g.slides[0].contents.captions[0].runs.find((r) => r.text.includes('Second'))?.size ?? g.master.bodySize;
    expect(size(got)).toBe(24);
    // (a second line with no size of its own shows at the first level's size here: it is written)
    const saved = await again(got, (d) => { const c = [...d.captions.values()][0]; d.updateCaption(c.id, { runs: [{ text: 'First\nSecond' }] }); });
    expect(sizes(saved)).toEqual([2800, 2400, 2000, 1800, 1800, 1800, 1800, 1800, 1800]);
    expect(part(saved)).toMatch(/sz="2800"[^>]*>(?:(?!<a:t>).)*<a:t>Second/);
    expect(size(readPptx(saved))).toBe(28);
    expect(sizes(await again(readPptx(saved)))).toEqual(sizes(saved));
    // (a level given another size in PowerPoint since keeps it)
    const changed = edited(saved, 'ppt/slideMasters/slideMaster1.xml', (x) => x.replace(/<a:defRPr sz="2400"/, '<a:defRPr sz="2600"'));
    expect(sizes(await again(readPptx(changed)))).toEqual([2800, 2600, 2000, 1800, 1800, 1800, 1800, 1800, 1800]);
    // (an empty line has its level's size as shown here)
    const gap = await again(got, (d) => { const c = [...d.captions.values()][0]; d.updateCaption(c.id, { runs: [{ text: 'First\n\nThird' }], paras: [{ list: 'bullet' }, { list: 'bullet', level: 1 }, { list: 'bullet', level: 1 }] }); });
    expect(part(gap)).toMatch(/<a:endParaRPr[^>]* sz="2800"/);
    // (and so has an empty first line, on a level of its own)
    const top = await again(got, (d) => { const c = [...d.captions.values()][0]; d.updateCaption(c.id, { runs: [{ text: '\nSecond' }], paras: [{ list: 'bullet', level: 1 }, { list: 'bullet' }] }); });
    expect(part(top)).toMatch(/<a:endParaRPr[^>]* sz="2800"/);
    // (a first level with no size of its own leaves the others theirs)
    const none = edited(file, 'ppt/slideMasters/slideMaster1.xml', (x) => x.replace(/<a:defRPr sz="2800"/, '<a:defRPr'));
    expect(sizes(await again(readPptx(none))).slice(1, 4)).toEqual([2400, 2000, 1800]);
    // (a master made here has one size)
    expect(new Set(sizes(own)).size).toBe(1);
  });
});
