// @vitest-environment jsdom
//
// Low-severity bugs of Slide Master view, the Selection Pane, Make Editable and PowerPoint shapes (batch 1726). Files are
// built in the test as PowerPoint lays them out (ECMA-376 Part 1). No chemistry values.

import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Doc, putInBox, type Arrow, type Contents, type Shape } from '../src/model';
import { Deck } from '../src/deck/deck';
import { ACS_1996, type DocStyle } from '../src/style';
import { readPptx, type PptxRead } from '../src/io/pptx-read';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { LayersPanel } from '../src/ui/layers-panel';
import { MasterPanel } from '../src/ui/master-panel';
import { powerPointDeck, PNG, xfrm } from './powerpoint-deck';
import type { Pixels } from '../src/recognise/picture';
import { readPng } from './png-pixels';
import { readFrame } from '../src/recognise/editable';
import { madeFrom, restyle } from '../src/ui/doc-make-editable';

let decoded: Pixels | null = null;
vi.mock('../src/ui/import-structures', () => ({ decodePicture: vi.fn(async () => decoded) }));

const opts: PptxOptions = {
  async picture(d) { const box = d.bounds(); return box ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box } : null; },
  async svgToPng() { return PNG; },
};
const docsOf = (got: PptxRead): Doc[] => got.slides.map((s) => { const d = new Doc(); d.style = { ...got.master.drawing }; d.restoreContents(s.contents); return d; });
const save = (doc: Doc): Promise<Uint8Array> => { const deck = Deck.blank(new Doc()); return writePptx({ size: deck.size, master: deck.master, slides: [{ id: 1, layout: 'blank', doc, notes: '' }] } as unknown as DeckData, opts); };
const S1 = 'ppt/slides/slide1.xml';
const ARROW: Omit<Arrow, 'id'> = { tail: { x: 60, y: 300 }, head: { x: 200, y: 300 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5 };

describe('Slide Master ▸ Drawing Style for new work only', () => {
  const after = (how: 'restyle' | 'new-only') => {
    const host = new Doc(), deck = Deck.blank(host);
    deck.attach();
    host.edit('Draw', () => { const a = host.addAtom(100, 100), b = host.addAtom(100 + host.style.bondLength, 100); host.addBond(a.id, b.id, 1); });
    const length = () => { const [a, b] = [...deck.docOf(0).atoms.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    const was = length();
    const next: DocStyle = { ...deck.master.drawing, bondLength: deck.master.drawing.bondLength * 2 };
    deck.openMasterView();
    deck.setDrawingStyle(next, how);
    deck.closeMasterView();
    const now = length(), style = deck.master.drawing.bondLength / next.bondLength;
    deck.undo();
    return { grew: now / was, style, undone: length() / was };
  };
  it('leaves the drawings on the slides as they are when the view closes', () => {
    const kept = after('new-only');
    expect(kept.grew).toBeCloseTo(1, 3);
    expect(kept.style).toBe(1);
    expect(kept.undone).toBeCloseTo(1, 3);
    expect(after('restyle').grew).toBeCloseTo(2, 1);
  });

  /** A slide's bond and label as drawn after `pick` in the view: bond length, line width and label size over what they were. */
  const drawn = (pick: (deck: Deck, style: (k: number) => DocStyle) => void) => {
    const host = new Doc(), deck = Deck.blank(host);
    deck.attach();
    host.edit('Draw', () => { const a = host.addAtom(100, 100), b = host.addAtom(100 + host.style.bondLength, 100, 8); host.addBond(a.id, b.id, 1); });
    const look = () => { const d = deck.docOf(0), [a, b] = [...d.atoms.values()], [bond] = d.bonds.values(); return [Math.abs(a.x - b.x), d.style.lineWidth * (bond.s ?? 1), d.style.labelSize * (b.s ?? 1)]; };
    const was = look(), first = { ...deck.master.drawing };
    deck.openMasterView();
    pick(deck, (k) => ({ ...first, bondLength: first.bondLength * k, lineWidth: first.lineWidth * k, labelSize: first.labelSize * k }));
    const saved = deck.asSaved(() => look().map((v, i) => +(v / was[i]).toFixed(2)));
    deck.closeMasterView();
    const now = look().map((v, i) => +(v / was[i]).toFixed(2));
    expect(saved).toEqual(now);
    return now;
  };
  it('keeps line widths and labels too, and each style picked goes to them as it was picked', () => {
    expect(drawn((d, style) => d.setDrawingStyle(style(2), 'new-only'))).toEqual([1, 1, 1]);
    // (redrawn in one style, then another for new work only: they are in the first)
    expect(drawn((d, style) => { d.setDrawingStyle(style(2), 'restyle'); d.setDrawingStyle(style(3), 'new-only'); })).toEqual([2, 2, 2]);
    // (and the panel's own Structures settings redraw them, before or after)
    expect(drawn((d, style) => { d.setDrawingStyle(style(3), 'new-only'); d.setMaster({ ...d.master, drawing: style(2) }); })).toEqual([2, 2, 2]);
    expect(drawn((d, style) => { d.setMaster({ ...d.master, drawing: style(2) }); d.setDrawingStyle(style(3), 'new-only'); })).toEqual([2, 2, 2]);
    // (one taken back with Undo isn't given to them)
    expect(drawn((d, style) => { d.setDrawingStyle(style(3), 'restyle'); d.undo(); })).toEqual([1, 1, 1]);
  });
  it('changes nothing when the style is the one the presentation has, and says the slides have structures', () => {
    const host = new Doc(), deck = Deck.blank(host);
    deck.attach();
    expect(deck.hasStructures()).toBe(false);
    // (a bond drawn twice the style's length)
    const long = host.style.bondLength * 2;
    host.edit('Draw', () => { const a = host.addAtom(100, 100), b = host.addAtom(100 + long, 100); host.addBond(a.id, b.id, 1); });
    deck.openMasterView();
    expect(deck.hasStructures()).toBe(true);
    deck.setDrawingStyle({ ...deck.master.drawing }, 'restyle');
    deck.closeMasterView();
    const [a, b] = [...deck.docOf(0).atoms.values()];
    expect(Math.abs(a.x - b.x)).toBeCloseTo(long, 3);
  });
});

describe('Slide Master ▸ the panel beside a placeholder being typed in', () => {
  it('keeps the focus where it is when Bold or Italic is pressed, so the click isn\'t lost', () => {
    const host = new Doc(), deck = Deck.blank(host);
    deck.attach();
    deck.openMasterView();
    const title = [...host.captions.values()].find((c) => c.ph === 'title')!;
    const el = document.createElement('div');
    new MasterPanel(el, { deck: () => deck, doc: () => host, picked: () => [title], finishTyping: () => undefined, pickPicture: async () => null }).refresh();
    for (const name of ['Bold', 'Italic']) {
      const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      el.querySelector(`button[aria-label="${name}"]`)!.dispatchEvent(press);
      expect(press.defaultPrevented).toBe(true);
    }
    // (a value typed in one of the panel's own boxes is taken first: the press goes on as usual)
    document.body.append(el);
    el.querySelector('input')!.focus();
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    el.querySelector('button[aria-label="Bold"]')!.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(false);
    el.remove();
  });
});

describe('Selection Pane ▸ an arrow hidden on its own', () => {
  const rows = (figureHidden: boolean) => {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const r = doc.addArrow({ ...ARROW, hidden: true });
      doc.addShape({ kind: 'rect', x1: 40, y1: 280, x2: 220, y2: 320, color: '#000000', ...(figureHidden ? { hidden: true } : { locked: true }), frame: { kind: 'frame', atoms: [], captions: [], arrows: [r.id], shapes: [], padX: 7, padY: 7, fit: true }, energy: {} } as unknown as Omit<Shape, 'id'>);
    });
    const section = document.createElement('section');
    section.innerHTML = '<div id="layers"></div>';
    new LayersPanel(section, { select: () => {}, selected: () => [], edit: (label: string, f: () => void) => doc.edit(label, f) }).show(doc, true);
    return [...section.querySelectorAll('.layer-name')].filter((x) => /^Arrow/.test(x.textContent ?? '')).length;
  };
  it('has a row in a figure that shows, and goes with one that is hidden', () => {
    expect(rows(false)).toBe(1);
    expect(rows(true)).toBe(0);
  });
});

describe('PowerPoint shapes', () => {
  const cube = `<p:sp><p:nvSpPr><p:cNvPr id="4" name="Cube 3"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(100, 100, 160, 120)}<a:prstGeom prst="cube"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="4472C4"/></a:solidFill></p:spPr><p:txBody><a:bodyPr anchor="ctr"/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1800"/><a:t>Step 1</a:t></a:r></a:p></p:txBody></p:sp>`;
  it('that come in as a box and its text are one group, saved again too', async () => {
    const both = (d: Doc) => [[...d.shapes.values()][0].grp, [...d.captions.values()][0].grp];
    const d = docsOf(readPptx(powerPointDeck(() => cube)))[0];
    expect([d.shapes.size, d.captions.size]).toEqual([1, 1]);
    expect(both(d)[0]).toBeDefined();
    expect(both(d)[0]).toBe(both(d)[1]);
    const again = docsOf(readPptx(await save(d)))[0];
    expect(both(again)[0]).toBeDefined();
    expect(both(again)[0]).toBe(both(again)[1]);
  });
  it('keep a see-through outline of the fill\'s own color given in PowerPoint to a box saved here', async () => {
    const doc = new Doc();
    doc.bulk(() => doc.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 200, y2: 160, color: '#4472c4', filled: true, stack: 3, z: 4, grp: 2, grpName: 'Results', locked: true }));
    const files = unzipSync(await save(doc));
    const xml = strFromU8(files[S1]);
    const line = '<a:ln w="76200"><a:solidFill><a:srgbClr val="4472C4"><a:alpha val="40000"/></a:srgbClr></a:solidFill></a:ln>';
    const at = xml.indexOf('</p:spPr>', xml.indexOf('4472', 0));
    const cut = xml.slice(0, at).replace(/<a:ln\b[^>]*(?:\/>|>(?:(?!<\/a:ln>).)*<\/a:ln>)/, '');
    const got = docsOf(readPptx(zipSync({ ...files, [S1]: strToU8(cut + line + xml.slice(at)) })))[0];
    const again = strFromU8(unzipSync(await save(got))[S1]);
    expect([...got.shapes.values()][0]).toMatchObject({ stack: 3, z: 4, grp: 2, grpName: 'Results', locked: true });
    expect(again).toMatch(/<a:ln w="76200"[^>]*>.*?<a:alpha val="40000"\/>/);
    // (a box shaded to its outline's color, see-through, is as it was)
    const shaded = new Doc();
    shaded.bulk(() => shaded.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 200, y2: 160, filled: true, fill: 'gradient', fillColor: '#ffffff', fill2: '#4472c4', color: '#4472c4', lineTransparency: 0.5 }));
    expect([...docsOf(readPptx(await save(shaded)))[0].shapes.values()][0].kind).toBe('rect');
    // (left alone, it stays the plain box it was)
    expect([...docsOf(readPptx(zipSync(files)))[0].shapes.values()][0].kind).toBe('rect');
  });
  it('that are a placeholder in a choice of contents on a layout are not kept as its artwork too', () => {
    const ph = '<p:sp><p:nvSpPr><p:cNvPr id="7" name="Text 6"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="13"/></p:nvPr></p:nvSpPr>' +
      `<p:spPr>${xfrm(100, 300, 200, 40)}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>Click to edit</a:t></a:r></a:p></p:txBody></p:sp>`;
    const choice = (x: string) => `<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" Requires="p14">${x}</mc:Choice><mc:Fallback>${x}</mc:Fallback></mc:AlternateContent>`;
    const art = (x: string) => JSON.stringify(readPptx(powerPointDeck(() => '', [], { body: () => choice(x) })).master.art ?? null);
    expect(art(ph)).not.toContain('<a:t>Click to edit');
    // (a slide's text with no place of its own takes the placeholder's)
    const on = `<p:sp><p:nvSpPr><p:cNvPr id="4" name="Text 3"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="13"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>Words</a:t></a:r></a:p></p:txBody></p:sp>`;
    const [c] = docsOf(readPptx(powerPointDeck(() => on, [], { body: () => choice(ph) })))[0].captions.values();
    expect(c.wrap!).toBeGreaterThan(150);
    expect(c.y).toBeGreaterThan(300);
    // (a choice with artwork beside the placeholder keeps its artwork)
    expect(art(ph + ph.replace('<p:ph type="body" idx="13"/>', '').replace('Click to edit', 'Example Lab'))).toContain('Example Lab');
    // (a shape that is no placeholder is)
    expect(art(ph.replace('<p:ph type="body" idx="13"/>', ''))).toContain('<a:t>Click to edit');
  });
});

describe('Text and fills from PowerPoint', () => {
  const box = (y: number, runs: string, fill = '<a:noFill/>') => `<p:sp><p:nvSpPr><p:cNvPr id="${y}" name="Text ${y}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(100, y, 200, 40)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${fill}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p>${runs}</a:p></p:txBody></p:sp>`;
  const run = (text: string, inside = '') => `<a:r><a:rPr lang="en-US" sz="1800">${inside}</a:rPr><a:t>${text}</a:t></a:r>`;
  // (the characters of the Symbol font: Adobe's Symbol Encoding, 61 alpha, 62 beta, AE an arrow to the right)
  it('in the Symbol font come in as the signs they show, in the font of the text around them', () => {
    const latin = '<a:latin typeface="Symbol"/>', sym = '<a:sym typeface="Symbol"/>';
    const d = docsOf(readPptx(powerPointDeck(() => box(100, run('a', latin) + run(' and ') + run('A\uf062\uf0ae', sym) + run('a \uf062')))))[0];
    const [c] = d.captions.values();
    // (a letter in an ordinary font stays one, and so does a private character of a font that isn't named)
    expect(c.runs.map((r) => r.text).join('')).toBe('α and Aβ→a \uf062');
    expect(c.runs.some((r) => /symbol/i.test(r.font ?? ''))).toBe(false);
  });
  it('in the Symbol font keep a code it has no sign for, and one another font for signs draws', () => {
    const text = (runs: string) => [...docsOf(readPptx(powerPointDeck(() => box(100, runs))))[0].captions.values()][0].runs.map((r) => r.text).join('');
    expect(text(run('x\uf0f0\uf07f', '<a:sym typeface="Symbol"/>'))).toBe('x\uf0f0\uf07f');
    expect(text(run('a\uf0e0', '<a:latin typeface="Symbol"/><a:sym typeface="Wingdings"/>'))).toBe('α\uf0e0');
  });
  // (Adobe's Symbol Encoding: B0 the degree sign, B1 plus-minus, B4 multiply, B8 divide)
  it('in the Symbol font are saved as those signs in the font around them, the degree and plus-minus signs too', async () => {
    const latin = '<a:latin typeface="Symbol" pitchFamily="18" charset="2"/>';
    const d = docsOf(readPptx(powerPointDeck(() => box(100, run('12') + run('\uf0b8\uf0b4', latin) + run('3 25\uf0b0C \uf0b1', '<a:sym typeface="Symbol"/>')))))[0];
    const text = (x: Doc) => [...x.captions.values()][0].runs.map((r) => r.text).join('');
    expect(text(d)).toBe('12÷×3 25°C ±');
    const bytes = await save(d), xml = strFromU8(unzipSync(bytes)[S1]);
    expect(xml).toContain('÷×');
    expect(xml).not.toContain('<a:latin typeface="Symbol"');
    expect(text(docsOf(readPptx(bytes))[0])).toBe('12÷×3 25°C ±');
  });
  it('in the Symbol font in a table saved here come back as they were', async () => {
    const doc = new Doc();
    doc.bulk(() => doc.addShape({ kind: 'table', x1: 100, y1: 100, x2: 300, y2: 140, color: '#000000', table: { cols: [100, 100], rows: [[{ runs: [{ text: 'ab', font: 'Symbol' }] }, { runs: [{ text: 'c' }] }]], head: 0, lines: 'grid' } } as unknown as Omit<Shape, 'id'>));
    const [t] = docsOf(readPptx(await save(doc)))[0].shapes.values();
    expect(t.table!.rows[0].map((c) => c.runs)).toEqual([[{ text: 'ab', font: 'Symbol' }], [{ text: 'c' }]]);
  });
  it('whose gradient fades out are said to come in without the fade', () => {
    const grad = (a: string, b: string) => `<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="4472C4">${a}</a:srgbClr></a:gs><a:gs pos="100000"><a:srgbClr val="FFFFFF">${b}</a:srgbClr></a:gs></a:gsLst><a:lin ang="5400000"/></a:gradFill>`;
    const shape = (fill: string) => box(100, '', fill).replace(' txBox="1"', '').replace('prst="rect"', 'prst="triangle"');
    const said = (fill: string) => readPptx(powerPointDeck(() => shape(fill))).warnings.some((w) => /gradients that fade out/.test(w));
    expect(said(grad('', '<a:alpha val="0"/>'))).toBe(true);
    // (a shape that opens as a box too)
    expect(readPptx(powerPointDeck(() => shape(grad('', '<a:alpha val="0"/>')).replace('triangle', 'cube'))).warnings.some((w) => /gradients that fade out/.test(w))).toBe(true);
    expect(said(grad('', ''))).toBe(false);
    expect(said(grad('<a:alpha val="40000"/>', '<a:alpha val="40000"/>'))).toBe(false);
  });
  it('in the middle of a box saved here stays in its middle when the box is made narrower in PowerPoint', async () => {
    const doc = new Doc();
    doc.bulk(() => doc.addCaption(putInBox({ x: 110, y: 200, wrap: 380, boxH: 200, fit: 'fixed', justify: 'left', runs: [{ text: 'one two three four five six seven eight nine ten', size: 18 }], inBox: { l: 10, r: 10, t: 5, b: 5, anchor: 'ctr', dy: 0 } }, undefined, 18)));
    const files = unzipSync(await save(doc)), xml = strFromU8(files[S1]);
    const ext = /<a:ext cx="(\d+)" cy="(\d+)"\/>(?=<\/a:xfrm><a:prstGeom)/.exec(xml)!;
    const thin = xml.replace(ext[0], `<a:ext cx="${Math.round(Number(ext[1]) / 3)}" cy="${ext[2]}"/>`);
    const was = docsOf(readPptx(zipSync(files)))[0], now = docsOf(readPptx(zipSync({ ...files, [S1]: strToU8(thin) })))[0];
    expect([...now.captions.values()][0].wrap!).toBeLessThan([...was.captions.values()][0].wrap! / 2);
    // (on more lines, its first is higher up: half of the lines added, 1.2 sizes each, two or more here)
    expect([...now.captions.values()][0].y).toBeLessThan([...was.captions.values()][0].y - 18 * 1.2 * 0.9);
  });
});

describe('Make Editable ▸ what is kept by hand', () => {
  it('scales freeform corners and table columns with the rest in the other style', async () => {
    // (the picture and reading of tests/fixtures/make-editable/acs-300dpi, read as if at 150 dpi: bonds twice the style's length)
    const dir = join(__dirname, 'fixtures', 'make-editable');
    const f = JSON.parse(readFileSync(join(dir, 'acs-300dpi.json'), 'utf8')) as { symbols: string[]; truth: [number, number][]; edges: number[][] };
    const px = readPng(new Uint8Array(readFileSync(join(dir, 'acs-300dpi.png'))));
    const frame = readFrame(px), ptPerPx = 72 / 150;
    const parts = [{ graph: { symbols: f.symbols, edges: f.edges, confidence: 0.95, coords: f.truth.map(([x, y]) => [(x - frame.x) / frame.w, (y - frame.y) / frame.h] as [number, number]) }, frame }];
    const d0 = madeFrom({ kind: 'picture', src: 'data:image/png;base64,iVBORw0KGgo=', w: px.width * ptPerPx, h: px.height * ptPerPx }, { p: px, ptPerPx, parts, problems: [] } as never, 'match', ACS_1996).drawing;
    const corners = [{ x: 10, y: 10 }, { x: 110, y: 10 }, { x: 60, y: 90 }];
    const shapes = [
      { id: 9001, kind: 'polygon', x1: 10, y1: 10, x2: 110, y2: 90, poly: corners },
      { id: 9002, kind: 'table', x1: 10, y1: 100, x2: 110, y2: 120, table: { cols: [60, 40], rows: [[{ runs: [{ text: 'A' }] }, { runs: [{ text: 'B' }] }]], head: 0, lines: 'grid' } },
    ] as unknown as Contents['shapes'];
    decoded = px;
    const got = (await restyle({ ...d0, contents: { ...d0.contents, shapes } }, 'default', ACS_1996))!.contents.shapes;
    const k = (got[0].x2 - got[0].x1) / 100;
    expect(k).toBeLessThan(0.8);
    expect(got[0].poly![1].x - got[0].poly![0].x).toBeCloseTo(100 * k, 3);
    expect(got[0].poly![0].x).toBeCloseTo(got[0].x1, 3);
    expect(got[1].table!.cols.map((w) => +w.toFixed(3))).toEqual([60 * k, 40 * k].map((w) => +w.toFixed(3)));
  });
});
