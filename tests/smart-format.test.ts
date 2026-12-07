// @vitest-environment jsdom
//
// A Smart Scheme's own format (the gear on its species list): font and sizes of its text, its
// arrows and its spacing, kept on the scheme and given to species added later.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { CYCLE_PRESETS, buildCycle } from '../src/chem/cycles';
import { arrangeSmart, cleanSmart, formatSmart, insertSlot, makeSmart, readSmart } from '../src/chem/smart-scheme';
import { cleanFormat, formatDefaults } from '../src/chem/smart-format';
import type { Selection } from '../src/editor/arrange';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { cdxToCdxml, cdxmlToCdx } from '../src/io/cdx';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { soundContents } from '../src/io/clip-check';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const pptx: PptxOptions = { async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: b } : null; }, async svgToPng() { return PNG; } };

const sel = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });

function schemeWithResults(free = false) {
  const doc = new Doc();
  const m = plainMeasure(doc);
  return doc.edit('Draw Scheme', () => {
    const s = sel();
    const start = doc.addCaption({ x: 50, y: 100, runs: [{ text: 'Start', size: 12 }], justify: 'center' });
    const end = doc.addCaption({ x: 175, y: 100, runs: [{ text: 'End', size: 12 }], justify: 'center' });
    const condition = doc.addCaption({ x: 112, y: 83, runs: [{ text: 'Condition', size: 11 }], justify: 'center' });
    const results = doc.addCaption({ x: 112, y: 117, runs: [{ text: 'Result', size: 8 }], justify: 'center', results: true });
    const r = doc.addArrow({
      tail: { x: 80, y: 100 }, head: { x: 145, y: 100 }, sweep: 0,
      headStyle: 'full', tailStyle: 'none', headType: 'solid', headLength: 6, headWidth: 1.5,
      line: 'solid', noGo: false, equilibrium: false, lineWidth: 1,
      step: { reactants: [`c${start.id}`], products: [`c${end.id}`], above: [`c${condition.id}`], below: [`c${results.id}`], manual: true },
    });
    for (const c of [start, end, condition, results]) s.captions.add(c.id);
    s.arrows.add(r.id);
    const id = makeSmart(doc, m, s, { layout: 'line', free })!;
    return { doc, m, id, condition: condition.id, results: results.id };
  });
}

function suzuki() {
  const doc = new Doc();
  const m = plainMeasure(doc);
  let id = 0;
  doc.edit('cycle', () => {
    const made = buildCycle(doc, m, CYCLE_PRESETS.find((p) => p.id === 'suzuki')!.spec, { names: 'short', reagentArrows: false }, { x: 300, y: 300 });
    const s = sel();
    for (const c of made.captions) s.captions.add(c);
    for (const r of made.arrows) s.arrows.add(r);
    id = makeSmart(doc, m, s, { layout: 'cycle' })!;
  });
  return { doc, m, id };
}

const texts = (doc: Doc, m: ReturnType<typeof plainMeasure>, id: number) => {
  const read = readSmart(doc, m, id)!;
  const caps = (its: { caption?: number }[]) => its.flatMap((it) => (it.caption !== undefined ? [doc.captions.get(it.caption)!] : []));
  return {
    species: read.slots.flatMap((s) => (s.caption !== undefined ? [doc.captions.get(s.caption)!] : [])),
    conditions: read.links.flatMap((l) => [...caps(l.above), ...caps(l.below), ...caps(l.inside)]),
    arrows: read.links.map((l) => doc.arrows.get(l.arrow.id)!),
  };
};

describe('Smart Scheme format', () => {
  it('gives its text, arrows and spacing the look asked for, and keeps it on the scheme', () => {
    const { doc, m, id } = suzuki();
    doc.edit('format', () => formatSmart(doc, m, id, { font: 'Source Serif 4', speciesSize: 12, textSize: 9, arrowWidth: 1.5, headType: 'angle', headLength: 8 }));
    const t = texts(doc, m, id);
    expect(t.species.length).toBeGreaterThan(0);
    expect(t.conditions.length).toBeGreaterThan(0);
    for (const c of t.species) for (const r of c.runs) expect(r).toMatchObject({ font: 'Source Serif 4', size: 12 });
    for (const c of t.conditions) for (const r of c.runs) expect(r).toMatchObject({ font: 'Source Serif 4', size: 9 });
    for (const a of t.arrows) expect(a).toMatchObject({ lineWidth: 1.5, headType: 'angle', headLength: 8 });
    expect(doc.shapes.get(id)!.smart!.fmt).toEqual({ font: 'Source Serif 4', speciesSize: 12, textSize: 9, arrowWidth: 1.5, headType: 'angle', headLength: 8 });
  });

  it('gives a species added later the same look', () => {
    const { doc, m, id } = suzuki();
    doc.edit('format', () => formatSmart(doc, m, id, { font: 'Lato', speciesSize: 14 }));
    let cap: number | null = null;
    doc.edit('add', () => { cap = insertSlot(doc, m, id, 0); });
    expect(cap).not.toBeNull();
    for (const r of doc.captions.get(cap!)!.runs) expect(r).toMatchObject({ font: 'Lato', size: 14 });
  });

  it('goes back to the drawing style when cleared, and undoes in one step', () => {
    const { doc, m, id } = suzuki();
    doc.edit('format', () => formatSmart(doc, m, id, { arrowWidth: 2 }));
    doc.edit('clear', () => formatSmart(doc, m, id, undefined));
    expect(doc.shapes.get(id)!.smart!.fmt).toBeUndefined();
    for (const a of texts(doc, m, id).arrows) expect(a.lineWidth).toBe(doc.style.lineWidth);
    doc.undo();
    expect(doc.shapes.get(id)!.smart!.fmt).toEqual({ arrowWidth: 2 });
  });

  it.each([false, true])('restores a zero-length arrowhead from a saved scheme (CDX: %s)', (binary) => {
    const { doc, id } = schemeWithResults(binary);
    doc.edit('Set File Data', () => {
      const frame = doc.shapes.get(id)!;
      doc.updateShape(id, { smart: { ...frame.smart!, fmt: { headLength: 0 } } });
      doc.updateArrow(frame.frame!.arrows[0], { headLength: 0, headWidth: 0 });
    });
    const xml = writeCdxml(doc);
    const back = readCdxml(binary ? cdxToCdxml(cdxmlToCdx(xml)) : xml).doc;
    const frame = [...back.shapes.values()].find((s) => s.smart)!;
    const arrow = frame.frame!.arrows[0];
    expect(frame.smart!.fmt).toBeUndefined();
    expect(back.arrows.get(arrow)).toMatchObject({ headStyle: 'full', headLength: 0 });
    back.edit('Use Drawing Style', () => { expect(formatSmart(back, plainMeasure(back), frame.id, undefined)).toBe(true); });
    expect(back.arrows.get(arrow)).toMatchObject({ headLength: back.style.lineWidth * 10, headWidth: back.style.lineWidth * 2.5 });
    back.undo();
    expect(back.arrows.get(arrow)?.headLength).toBe(0);
  });

  it('restores a zero-length arrowhead kept beside other format settings, with the drawing style\'s head', () => {
    // (the head length of 0 is dropped from the format as read, the text size stays: the arrow
    // still gets the drawing style's head back, its own length and width as set in the style)
    const { doc, id } = schemeWithResults();
    doc.edit('Set File Data', () => {
      const frame = doc.shapes.get(id)!;
      doc.updateShape(id, { smart: { ...frame.smart!, fmt: { headLength: 0, textSize: 9 } } });
      doc.updateArrow(frame.frame!.arrows[0], { headLength: 0, headWidth: 0 });
    });
    const back = readCdxml(writeCdxml(doc)).doc;
    const frame = [...back.shapes.values()].find((s) => s.smart)!;
    const arrow = frame.frame!.arrows[0];
    expect(frame.smart!.fmt).toEqual({ textSize: 9 });
    back.edit('Drawing Style', () => { back.style = { ...back.style, arrowHeadLength: 8, arrowHeadWidth: 3 }; });
    back.edit('Format Smart Scheme', () => { expect(formatSmart(back, plainMeasure(back), frame.id, { textSize: 10 })).toBe(true); });
    expect(back.arrows.get(arrow)).toMatchObject({ headLength: 8, headWidth: 3 });
    back.undo();
    expect(back.arrows.get(arrow)?.headLength).toBe(0);
  });

  it.each([false, true])('restores the Results text size when clearing the scheme size (free: %s)', (free) => {
    const { doc, m, id, condition, results } = schemeWithResults(free);
    doc.edit('Drawing Style', () => { doc.style = { ...doc.style, arrowTextSize: 11, resultsTextSize: 8 }; });
    doc.edit('Format Smart Scheme', () => { expect(formatSmart(doc, m, id, { textSize: 15 })).toBe(true); });
    const size = (c: number) => doc.captions.get(c)?.runs[0].size;
    expect(size(condition)).toBe(15);
    expect(size(results)).toBe(15);

    doc.edit('Clear Text Size', () => { expect(formatSmart(doc, m, id, undefined)).toBe(true); });
    expect(size(condition)).toBe(11);
    expect(size(results)).toBe(8);
    doc.undo();
    expect(size(condition)).toBe(15);
    expect(size(results)).toBe(15);
  });

  it.each([false, true])('discards zero text sizes and arrow width from a saved scheme (CDX: %s)', (binary) => {
    const { doc, id } = schemeWithResults();
    doc.edit('Set File Data', () => {
      doc.updateShape(id, { smart: { layout: 'line', fmt: { speciesSize: 0, textSize: 0, arrowWidth: 0, textGap: 0 } } });
    });
    const xml = writeCdxml(doc);
    const back = readCdxml(binary ? cdxToCdxml(cdxmlToCdx(xml)) : xml).doc;
    const frame = [...back.shapes.values()].find((s) => s.smart)!;
    expect(frame.smart?.fmt).toEqual({ textGap: 0 });
    const m = plainMeasure(back);
    back.edit('Arrange Smart Scheme', () => { expect(arrangeSmart(back, m, frame.id)).toBe(true); });
    const t = texts(back, m, frame.id);
    expect(t.species).toHaveLength(2);
    expect(t.conditions).toHaveLength(2);
    expect(t.arrows).toHaveLength(1);
    for (const c of [...t.species, ...t.conditions]) for (const r of c.runs) expect(r.size ?? back.style.captionSize).toBeGreaterThan(0);
    expect(t.arrows[0].lineWidth ?? back.style.lineWidth).toBeGreaterThan(0);
  });

  it('discards zero text sizes and arrow width from a scheme copied as drawing data', () => {
    const { doc, id } = schemeWithResults();
    doc.edit('Set File Data', () => {
      doc.updateShape(id, { smart: { layout: 'line', fmt: { speciesSize: 0, textSize: 0, arrowWidth: 0, textGap: 0 } } });
    });
    const contents = soundContents(JSON.parse(JSON.stringify(doc.contents())))!;
    expect(contents.shapes.find((s) => s.id === id)?.smart?.fmt).toEqual({ textGap: 0 });
  });

  it('discards zero text sizes and arrow width from a box saved in PowerPoint with a scheme format', async () => {
    // (a box's own tag, as an older file or one changed outside could have it: a Smart Scheme's
    // frame is otherwise saved inside its scheme's picture, which is read as CDXML)
    const d = Deck.design(new Doc(), { w: 720, h: 405 });
    const slide = d.docOf(0);
    slide.edit('Draw Box', () => { slide.addShape({ kind: 'rect', x1: 10, y1: 10, x2: 100, y2: 60, color: '#ff0000' }); });
    const files = unzipSync(await writePptx({ size: d.size, master: d.master, slides: [{ layout: 'blank', doc: slide, notes: '' }] }, pptx));
    let tagged = 0;
    for (const [path, bytes] of Object.entries(files)) {
      if (!/tags\/tag\d+\.xml$/.test(path)) continue;
      const xml = strFromU8(bytes);
      const m = /val="(\{&quot;v&quot;:1,&quot;s&quot;:\{)/.exec(xml);
      if (!m) continue;
      const smart = '&quot;smart&quot;:{&quot;layout&quot;:&quot;line&quot;,&quot;fmt&quot;:{&quot;speciesSize&quot;:0,&quot;textSize&quot;:0,&quot;arrowWidth&quot;:0,&quot;textGap&quot;:0}},';
      files[path] = strToU8(xml.replace(m[1], m[1] + smart));
      tagged++;
    }
    expect(tagged).toBe(1);
    const box = readPptx(zipSync(files)).slides[0].contents.shapes.find((s) => s.kind === 'rect')!;
    expect(box.smart?.fmt).toEqual({ textGap: 0 });
  });

  it('a wider gap to the species makes the cycle larger', () => {
    const a = suzuki(), b = suzuki();
    const g = formatDefaults(b.doc).structGap;
    b.doc.edit('format', () => formatSmart(b.doc, b.m, b.id, { structGap: g * 3 }));
    const size = (x: typeof a) => { const s = x.doc.shapes.get(x.id)!; return s.x2 - s.x1; };
    expect(size(b)).toBeGreaterThan(size(a));
  });

  it('reads back from a file only what makes sense', () => {
    expect(cleanFormat({ font: ' Inter ', speciesSize: 11, headType: 'zigzag', textGap: -3, structGap: 'x' })).toEqual({ font: 'Inter', speciesSize: 11 });
    expect(cleanFormat({})).toBeUndefined();
    expect(cleanSmart({ layout: 'line', fmt: { arrowWidth: 1 } })).toEqual({ layout: 'line', fmt: { arrowWidth: 1 } });
  });
});

describe('the Smart Scheme Line field back at its default', () => {
  it('shows the reaction-arrow width, not the bond line width', () => {
    // (a style setting, not chemistry: reaction arrows drawn 1.5 pt wide while bonds are 0.6 pt)
    const doc = new Doc();
    doc.style = { ...doc.style, lineWidth: 0.6, arrowWidth: 1.5 };
    expect(formatDefaults(doc).arrowWidth).toBe(1.5);
  });
});
