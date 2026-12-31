// @vitest-environment jsdom
//
// PowerPoint files and Slide Master view, small fixes of 30 December 2026. Every file here is built in the test itself: one
// saved by this program and changed as PowerPoint writes it (ECMA-376 Part 1, DrawingML and PresentationML; the sections are
// named beside each test). Nothing in it was made by PowerPoint.
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Doc, type Arrow, type Shape } from '../src/model';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx, type PptxRead } from '../src/io/pptx-read';
import { Deck } from '../src/deck/deck';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
const S1 = 'ppt/slides/slide1.xml', THEME = 'ppt/theme/theme1.xml';
type Slide = DeckData['slides'][number];

const write = (doc: Doc, master: DeckData['master'], layout: Slide['layout']) => writePptx({ size: Deck.blank(new Doc()).size, master, slides: [{ id: 1, layout, doc, notes: '' }] } as DeckData, opts);
/** A deck of one slide made by `make`. */
async function made(make: (d: Doc) => void, layout: Slide['layout'] = 'blank'): Promise<Uint8Array> {
  const d = new Doc();
  d.bulk(() => make(d));
  return write(d, Deck.blank(new Doc()).master, layout);
}
/** The file saved again after it was opened. */
async function again(got: PptxRead): Promise<Uint8Array> {
  const d = new Doc();
  d.style = { ...got.master.drawing };
  d.restoreContents(got.slides[0].contents);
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

// 20.1.2.3.29 (schemeClr), 20.1.6.2 (clrScheme): a color given as an accent is what the file's theme says it is
describe('shapes and lines in theme colors', () => {
  const RED = '#ff0000', GREEN = '#00ff00';
  const file = async (make: (d: Doc) => void) => again(readPptx(edited(foreign(await made(make)), S1, (x) => x.replaceAll('<a:srgbClr val="FF0000"/>', '<a:schemeClr val="accent1"/>').replaceAll('<a:srgbClr val="00FF00"/>', '<a:schemeClr val="accent2"/>'))));
  const recolor = (b: Uint8Array) => edited(b, THEME, (x) => x.replace(/(<a:accent1><a:srgbClr val=")[0-9A-Fa-f]{6}/, '$1123456').replace(/(<a:accent2><a:srgbClr val=")[0-9A-Fa-f]{6}/, '$1654321'));
  const shape = (more: Partial<Shape>) => (d: Doc) => { d.addShape({ kind: 'rect', x1: 60, y1: 60, x2: 160, y2: 160, filled: true, fillColor: RED, color: GREEN, lineWidth: 2, ...more } as Omit<Shape, 'id'>); };
  const read = (b: Uint8Array) => readPptx(b).slides[0].contents;

  it.each([['a box', { kind: 'rect' }], ['an oval', { kind: 'oval' }], ['a hexagon', { kind: 'geo', geo: 'hexagon' }]] as [string, Partial<Shape>][])('%s takes the other ones chosen in PowerPoint', async (_what, more) => {
    const saved = await file(shape(more)), s = read(recolor(saved)).shapes[0];
    expect([s.fillColor, s.color, s.filled]).toEqual(['#123456', '#654321', true]);
    // (and with the same theme it is the shape that was saved)
    const { id: _, ...same } = read(saved).shapes[0], { id: _2, ...had } = read(await again(readPptx(saved))).shapes[0];
    expect(same).toEqual(had);
  });
  it('a box all of one color stays so, and one with only an outline gets no fill', async () => {
    const one = read(recolor(await file(shape({ fillColor: undefined, color: RED })))).shapes[0];
    expect([one.fillColor ?? one.color, one.color]).toEqual(['#123456', '#123456']);
    // (its outline named as well)
    const both = read(recolor(await file(shape({ fillColor: RED, color: RED })))).shapes[0];
    expect([both.fillColor ?? both.color, both.color]).toEqual(['#123456', '#123456']);
    const open = read(recolor(await file(shape({ filled: undefined, fillColor: undefined })))).shapes[0];
    expect([open.color, open.filled, open.fillColor]).toEqual(['#654321', undefined, undefined]);
  });
  it('a gradient takes both of its colors', async () => {
    const s = read(recolor(await file(shape({ kind: 'geo', geo: 'hexagon', fill: 'gradient', fill2: GREEN, gradAngle: 90 })))).shapes[0];
    expect([s.fill, s.fillColor, s.fill2]).toEqual(['gradient', '#123456', '#654321']);
  });
  it('a pattern takes them over its fill', async () => {
    const got = readPptx(await file(shape({ kind: 'geo', geo: 'hexagon' }))), one = got.slides[0].contents.shapes[0];
    // (the pattern put on here: one of PowerPoint's own comes in as a plain color)
    Object.assign(one, { pattern: 'hatch', patternColor: one.fillColor, fillColor: one.color, color: '#777777' });
    const s = read(recolor(await again(got))).shapes[0];
    expect([s.pattern, s.patternColor, s.fillColor, s.color]).toEqual(['hatch', '#123456', '#654321', '#777777']);
  });
  it('a connector and the words in a shape do too', async () => {
    const saved = await file((d) => {
      const a = d.addShape({ kind: 'geo', geo: 'hexagon', x1: 60, y1: 60, x2: 160, y2: 160, filled: true, fillColor: '#ffffff', color: '#777777', text: { runs: [{ text: 'Step ' }, { text: 'one', color: RED }, { text: ' two', outline: GREEN }, { text: ' three', noFill: true, outline: GREEN }] } } as Omit<Shape, 'id'>);
      const b = d.addShape({ kind: 'geo', geo: 'hexagon', x1: 300, y1: 60, x2: 400, y2: 160, filled: true, fillColor: '#ffffff', color: '#777777' } as Omit<Shape, 'id'>);
      d.addArrow({ tail: { x: 160, y: 110 }, head: { x: 300, y: 110 }, sweep: 0, color: GREEN, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', from: { shape: a.id, port: 1 }, to: { shape: b.id, port: 3 } } as unknown as Omit<Arrow, 'id'>);
    });
    const c = read(recolor(saved));
    expect(c.arrows.map((r) => r.color)).toEqual(['#654321']);
    expect(c.shapes[0].text!.runs.map((r) => [r.text, r.color, r.outline, r.noFill])).toEqual([['Step ', undefined, undefined, undefined], ['one', '#123456', undefined, undefined], [' two', undefined, '#654321', undefined], [' three', undefined, '#654321', true]]);
  });
});

// 19.3.1.36 (ph): what a placeholder on a layout says is a prompt, which no slide shows
describe('a placeholder in a group on a layout, as another program can write it', () => {
  const grouped = async (more = '') => {
    const file = foreign(await made(() => undefined, 'title-content')), rel = part(file, 'ppt/slides/_rels/slide1.xml.rels');
    const layout = `ppt/slideLayouts/${/slideLayouts\/(slideLayout\d+\.xml)/.exec(rel)![1]}`;
    return edited(file, layout, (x) => x.replace(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*type="title"[\s\S]*?<\/p:sp>/, (sp) => '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="90" name="Group 90"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
      `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="100" cy="100"/><a:chOff x="0" y="0"/><a:chExt cx="100" cy="100"/></a:xfrm></p:grpSpPr>${sp}${more}</p:grpSp>`));
  };
  const art = (got: PptxRead) => Object.values(got.master.art?.layouts ?? {}).flatMap((l) => [...l!.contents.captions.map((c) => c.runs.map((r) => r.text).join('')), ...l!.contents.shapes.map((s) => s.kind)]);
  it('is not drawn on its slides', async () => {
    expect(art(readPptx(await grouped()))).toEqual([]);
  });
  it('nor where the group is written in two versions', async () => {
    const file = await grouped(), layout = Object.entries(unzipSync(file)).find(([p, b]) => /slideLayout\d+\.xml$/.test(p) && strFromU8(b).includes('Group 90'))![0];
    const two = edited(file, layout, (x) => x.replace(/<p:grpSp>[\s\S]*<\/p:grpSp>/, (g) => `<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" Requires="p14">${g}</mc:Choice><mc:Fallback>${g}</mc:Fallback></mc:AlternateContent>`));
    expect(art(readPptx(two))).toEqual([]);
  });
  it('and what else is in the group is', async () => {
    const box = '<p:sp><p:nvSpPr><p:cNvPr id="91" name="Bar"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1270000" cy="127000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="336699"/></a:solidFill></p:spPr></p:sp>';
    const got = readPptx(await grouped(box));
    expect(art(got)).toEqual(['rect']);
    expect(JSON.stringify(got.master.art)).not.toContain('type=\\"title\\"');
  });
});

describe('a text and an arrow hidden by themselves inside a figure that is hidden too', () => {
  it('stay hidden when the figure is shown again after saving and opening', async () => {
    const file = await made((d) => {
      const arrow = (y: number, hidden?: true) => d.addArrow({ tail: { x: 20, y }, head: { x: 80, y }, sweep: 0, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', headLength: 6, headWidth: 3, ...(hidden ? { hidden } : {}) } as unknown as Omit<Arrow, 'id'>).id;
      const text = (y: number, words: string, hidden?: true) => d.addCaption({ x: 20, y, runs: [{ text: words }], justify: 'left', ...(hidden ? { hidden } : {}) }).id;
      const arrows = [arrow(40), arrow(60, true)], captions = [text(90, 'Shown'), text(120, 'Hidden', true)];
      d.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 200, y2: 150, energy: { paths: [] } as never, hidden: true, frame: { atoms: [], captions, arrows, shapes: [], padX: 4, padY: 4, fit: false } } as never);
    });
    const c = readPptx(file).slides[0].contents;
    expect(c.captions.map((x) => [x.runs[0].text, !!x.hidden]).sort()).toEqual([['Hidden', true], ['Shown', false]]);
    expect(c.arrows.map((x) => [Math.round(x.tail.y), !!x.hidden]).sort()).toEqual([[40, false], [60, true]]);
  });
  it('a structure does too', async () => {
    const file = await made((d) => {
      // (hidden as its picture is in PowerPoint's Selection Pane)
      const pair = (y: number, hidden: boolean) => { const a = d.addAtom(20, y), b = d.addAtom(45, y); d.addBond(a.id, b.id, 1); if (hidden) for (const x of [a, b]) d.updateAtom(x.id, { ole: { id: 900, prog: '', plain: true, hidden: true } as never }); return [a.id, b.id]; };
      const atoms = [...pair(40, false), ...pair(100, true)];
      d.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 200, y2: 150, energy: { paths: [] } as never, hidden: true, frame: { atoms, captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never);
    });
    const c = readPptx(file).slides[0].contents;
    expect(c.atoms.map((x) => [Math.round(x.y), !!x.ole?.hidden]).sort((p, q) => Number(p[0]) - Number(q[0]))).toEqual([[40, false], [40, false], [100, true], [100, true]]);
  });
  it('and so does the whole of a structure the figure lists only a part of', async () => {
    const file = await made((d) => {
      const [a, b, e] = [20, 45, 70].map((x) => d.addAtom(x, 100).id);
      d.addBond(a, b, 1); d.addBond(b, e, 1);
      for (const id of [a, b, e]) d.updateAtom(id, { ole: { id: 900, prog: '', plain: true, hidden: true } as never });
      d.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 200, y2: 150, energy: { paths: [] } as never, hidden: true, frame: { atoms: [a, b], captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never);
    });
    expect(readPptx(file).slides[0].contents.atoms.map((x) => !!x.ole?.hidden)).toEqual([true, true, true]);
  });
});
