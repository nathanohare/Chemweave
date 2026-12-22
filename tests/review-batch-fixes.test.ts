// @vitest-environment jsdom
// Regression tests for Slides and Design code-review findings (bugs 1-6, 9-28).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { Doc, type TableData } from '../src/model';
import { Deck, WIDE, STANDARD, defaultMaster } from '../src/deck/deck';
import { buildSteps, expandParas, newAnim, pathPoints, readMediaTiming, readTiming } from '../src/deck/animation';
import { newCanvas, withCameraMoves } from '../src/deck/canvas';
import { keyframeDoc } from '../src/deck/canvas-export';
import { mediaMime } from '../src/deck/media';
import { MIME_EXT, writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { handoutMasterXml, notesMasterXml, readMasterHF } from '../src/deck/notes-pages';
import { layoutMath, mathSvg } from '../src/document/math';
import { plainMeasure } from '../src/chem/reaction';
import { newDiagram, putDiagram, refitDiagramStructures } from '../src/design/diagrams';
import { drawnPieces, putEnergy, type EnergyData } from '../src/design/energy';
import { fromAtoms, mixOf, moCounts, type MoLevel } from '../src/design/mo';
import { drawNewman, NEWMAN_LOOK } from '../src/design/newman';
import { spotRows } from '../src/design/plates';
import { POSTERS } from '../src/design/templates-posters';
import { axisMarks } from '../src/design/timescale';
import { drawTorsion, idealView, type TorsionData } from '../src/design/torsion';
import { crystalShapes, defaultView, elementColour, labelText, type CrystalSpec } from '../src/design/xray';
import { idealGroups, norm360 } from '../src/chem/newman';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
// a picture of each drawing as big as the drawing (what is read back is the CDXML kept with it)
const pptxOpts: PptxOptions = { async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: b } : null; }, async svgToPng() { return PNG; } };

const parseXml = (src: string): Element => new DOMParser().parseFromString(src, 'application/xml').documentElement;

const P_NS = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';

// one click's by-paragraph effect on paragraph `st` of shape 5, as PowerPoint writes it
const paraPar = (id: number, cls: 'entr' | 'exit', preset: number, st: number) =>
  `<p:par><p:cTn id="${id}" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst>` +
  `<p:par><p:cTn id="${id + 1}" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>` +
  `<p:par><p:cTn id="${id + 2}" presetID="${preset}" presetClass="${cls}" presetSubtype="0" fill="hold" nodeType="clickEffect">` +
  `<p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>` +
  `<p:animEffect transition="${cls === 'exit' ? 'out' : 'in'}" filter="fade"><p:cBhvr><p:cTn id="${id + 3}" dur="500"/>` +
  `<p:tgtEl><p:spTgt spid="5"><p:txEl><p:pRg st="${st}" end="${st}"/></p:txEl></p:spTgt></p:tgtEl></p:cBhvr></p:animEffect>` +
  `</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>`;
// a slide's main sequence of such clicks
const mainSeqXml = (clicks: string) => `<p:sld ${P_NS}><p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" nodeType="tmRoot"><p:childTnLst>` +
  `<p:seq><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>` + clicks +
  `</p:childTnLst></p:cTn></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst>` +
  `<p:bldLst><p:bldP spid="5" grpId="0" build="p"/></p:bldLst></p:timing></p:sld>`;

describe('Slides animation & timing fixes', () => {
  it('imports a second by-paragraph animation (exit after entrance) on the same text box', () => {
    const xml = `<p:sld ${P_NS}><p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" nodeType="tmRoot"><p:childTnLst>` +
      `<p:seq><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>` +
      paraPar(10, 'entr', 10, 0) + paraPar(20, 'entr', 10, 1) +
      paraPar(30, 'exit', 10, 0) + paraPar(40, 'exit', 10, 1) +
      `</p:childTnLst></p:cTn></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst>` +
      `<p:bldLst><p:bldP spid="5" grpId="0" build="p"/></p:bldLst></p:timing></p:sld>`;
    const anims = readTiming(parseXml(xml), (spid) => (spid === 5 ? { kind: 'caption', id: 1 } : null), () => {});
    expect(anims.length).toBe(2);
    expect(anims[0]).toMatchObject({ effect: 'fade', byPara: true });
    expect(anims[0].exit).toBeFalsy();
    expect(anims[1]).toMatchObject({ effect: 'fade', exit: true, byPara: true });
  });

  it('imports a Reverse Order by-paragraph animation as one animation, not one per paragraph', () => {
    // PowerPoint lists a Reverse Order build last paragraph first (2, 1, 0); each step must join the first
    const xml = mainSeqXml(paraPar(10, 'entr', 10, 2) + paraPar(20, 'entr', 10, 1) + paraPar(30, 'entr', 10, 0));
    const anims = readTiming(parseXml(xml), (spid) => (spid === 5 ? { kind: 'caption', id: 1 } : null), () => {});
    expect(anims.length).toBe(1);
    expect(anims[0]).toMatchObject({ effect: 'fade', byPara: true });
    // expanded for playback: one step per paragraph (three), not three for each of three
    expect(expandParas(anims, () => ['One', 'Two', 'Three']).map((a) => a.target.para)).toEqual([2, 1, 0]);
    // the same build played again (paragraphs 0, 1 then 0, 1) is two animations
    const twice = readTiming(parseXml(mainSeqXml(paraPar(10, 'entr', 10, 0) + paraPar(20, 'entr', 10, 1) + paraPar(30, 'entr', 10, 0) + paraPar(40, 'entr', 10, 1))),
      (spid) => (spid === 5 ? { kind: 'caption', id: 1 } : null), () => {});
    expect(twice.length).toBe(2);
  });

  it('parses percentage media volumes and ignores invalid values without producing NaN', () => {
    const xml = `<p:sld ${P_NS}><p:timing><p:tnLst><p:par><p:cTn id="1" nodeType="tmRoot"><p:childTnLst>` +
      `<p:video><p:cMediaNode vol="50%"><p:cTn id="2"/><p:tgtEl><p:spTgt spid="7"/></p:tgtEl></p:cMediaNode></p:video>` +
      `<p:video><p:cMediaNode vol="not-a-number"><p:cTn id="3"/><p:tgtEl><p:spTgt spid="8"/></p:tgtEl></p:cMediaNode></p:video>` +
      `</p:childTnLst></p:cTn></p:par></p:tnLst></p:timing></p:sld>`;
    const map = readMediaTiming(parseXml(xml));
    expect(map.get(7)?.vol).toBeCloseTo(0.5, 6);
    expect(map.get(8)?.vol).toBeUndefined();
  });

  it('parses motion paths containing scientific-notation coordinates', () => {
    const pts = pathPoints('M 0 0 L 1.04167E-6 0.25 L 0.5 -2.5e-3 E');
    expect(pts.length).toBe(3);
    expect(pts[1].x).toBeCloseTo(1.04167e-6, 9);
    expect(pts[1].y).toBeCloseTo(0.25, 6);
    expect(pts[2].x).toBeCloseTo(0.5, 6);
    expect(pts[2].y).toBeCloseTo(-2.5e-3, 6);
  });

  it('preserves delay across paragraphs when a by-paragraph animation starts with previous', () => {
    const a = { ...newAnim({ kind: 'caption', id: 1 }, 'fade'), start: 'with' as const, delay: 1, byPara: true };
    const expanded = expandParas([a], () => ['First', 'Second', 'Third']);
    expect(expanded.map((x) => x.delay)).toEqual([1, 1, 1]);
    expect(buildSteps(expanded)[0].items.map((it) => it.start)).toEqual([1, 1, 1]);
    // "after" still waits the delay only before the first paragraph
    const after = expandParas([{ ...a, start: 'after' as const }], () => ['First', 'Second']);
    expect(after.map((x) => x.delay)).toEqual([1, 0]);
  });
});

describe('Deck & Slide Master fixes', () => {
  it('keeps edited table copies and edited-in-place arrows when locking layout items', () => {
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    const table: TableData = {
      cols: [60, 60],
      rows: [[{ runs: [{ text: 'Col 1' }] }, { runs: [{ text: 'Col 2' }] }]],
      head: 1,
      lines: 'acs',
    };
    const itemsDoc = new Doc();
    itemsDoc.bulk(() => {
      itemsDoc.addShape({ kind: 'table', x1: 40, y1: 40, x2: 160, y2: 80, color: '#000000', table });
      itemsDoc.addArrow({
        tail: { x: 40, y: 120 }, head: { x: 140, y: 120 },
        headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid',
        noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 3,
      });
    });
    deck.setMaster({ ...deck.master, items: itemsDoc.contents() });
    deck.setOwnItems([0], true);
    const tabShape = [...host.shapes.values()].find((s) => s.kind === 'table')!;
    const arrow = [...host.arrows.values()][0]!;
    host.edit('Edit copies', () => {
      host.updateShape(tabShape.id, {
        table: { ...tabShape.table!, rows: [[{ runs: [{ text: 'Changed' }] }, { runs: [{ text: 'Col 2' }] }]] },
      });
      host.updateArrow(arrow.id, { line: 'dashed' });
    });
    deck.setOwnItems([0], false);
    expect([...host.shapes.values()].some((s) => s.id === tabShape.id)).toBe(true);
    expect([...host.arrows.values()].some((r) => r.id === arrow.id)).toBe(true);
  });

  it('keeps recolored table and arrow copies but still removes untouched ones when locking layout items', () => {
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    const table: TableData = {
      cols: [60, 60],
      rows: [[{ runs: [{ text: 'Col 1' }] }, { runs: [{ text: 'Col 2' }] }]],
      head: 1,
      lines: 'acs',
    };
    const arrowAt = (y: number) => ({
      tail: { x: 40, y }, head: { x: 140, y },
      headStyle: 'full' as const, tailStyle: 'none' as const, headType: 'solid' as const, line: 'solid' as const,
      noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 3,
    });
    const itemsDoc = new Doc();
    itemsDoc.bulk(() => {
      itemsDoc.addShape({ kind: 'table', x1: 40, y1: 40, x2: 160, y2: 80, color: '#000000', table });
      itemsDoc.addShape({ kind: 'table', x1: 200, y1: 40, x2: 320, y2: 80, color: '#000000', table: structuredClone(table) });
      itemsDoc.addArrow(arrowAt(120));
      itemsDoc.addArrow(arrowAt(160));
      itemsDoc.addArrow(arrowAt(200));
    });
    deck.setMaster({ ...deck.master, items: itemsDoc.contents() });
    deck.setOwnItems([0], true);
    const [tabFilled, tabPlain] = [...host.shapes.values()].filter((s) => s.kind === 'table').sort((a, b) => a.x1 - b.x1);
    const [recolored, widened, plain] = [...host.arrows.values()].sort((a, b) => a.tail.y - b.tail.y);
    host.edit('Restyle copies', () => {
      const t = tabFilled.table!;
      host.updateShape(tabFilled.id, { table: { ...t, rows: [[{ ...t.rows[0][0], fill: '#ffcc00' }, t.rows[0][1]]] } });
      host.updateArrow(recolored.id, { color: '#c00000' });
      host.updateArrow(widened.id, { lineWidth: 3, headLength: 12 });
    });
    deck.setOwnItems([0], false);
    // changed by hand on the slide: the slide's own, kept
    expect(host.shapes.has(tabFilled.id)).toBe(true);
    expect(host.arrows.has(recolored.id)).toBe(true);
    expect(host.arrows.has(widened.id)).toBe(true);
    // untouched copies are still the layout's, taken off
    expect(host.shapes.has(tabPlain.id)).toBe(false);
    expect(host.arrows.has(plain.id)).toBe(false);
  });

  it('keeps a layout table copy whose column was widened or whose cell was made bold when locking layout items', () => {
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    const table: TableData = { cols: [60, 60], rows: [[{ runs: [{ text: 'Col 1' }] }, { runs: [{ text: 'Col 2' }] }]], head: 1, lines: 'acs' };
    const itemsDoc = new Doc();
    itemsDoc.bulk(() => {
      for (const y of [40, 100, 160]) itemsDoc.addShape({ kind: 'table', x1: 40, y1: y, x2: 160, y2: y + 40, table: structuredClone(table) });
    });
    deck.setMaster({ ...deck.master, items: itemsDoc.contents() });
    deck.setOwnItems([0], true);
    const [widened, bolded, plain] = [...host.shapes.values()].filter((s) => s.kind === 'table').sort((a, b) => a.y1 - b.y1);
    host.edit('Format copies', () => {
      // (the table's box kept where it was, so only the table itself tells the copy apart)
      host.updateShape(widened.id, { table: { ...widened.table!, cols: [80, 60] } });
      const t = bolded.table!;
      host.updateShape(bolded.id, { table: { ...t, rows: [[{ runs: [{ text: 'Col 1', bold: true }] }, t.rows[0][1]]] } });
    });
    deck.setOwnItems([0], false);
    expect(host.shapes.has(widened.id)).toBe(true);
    expect(host.shapes.has(bolded.id)).toBe(true);
    expect(host.shapes.has(plain.id)).toBe(false);
  });

  it('still takes off untouched layout arrow and table copies after the presentation is saved and opened again', async () => {
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    deck.setLayout('blank');
    // head sizes that are not whole hundredths of the line width (the file keeps them to 1%), a bold
    // and a dashed shaft with the drawing style's own width and spacing (the file writes them out)
    const arrow = (y: number, line: 'bold' | 'dashed' | 'solid') => ({
      tail: { x: 40, y }, head: { x: 140, y: y + 20 }, line,
      headStyle: 'full' as const, tailStyle: 'none' as const, headType: 'solid' as const,
      noGo: false, equilibrium: false, sweep: 0, headLength: 6.13, headWidth: 2.71,
    });
    const table: TableData = {
      cols: [60.3, 70.7], head: 1, lines: 'grid', style: 'pp-medium2-1', align: ['left', 'right'], size: 14,
      rows: [[{ runs: [{ text: 'Col 1', bold: true }] }, { runs: [{ text: 'Col 2' }] }], [{ runs: [{ text: 'a' }], fill: '#ffcc00' }, { runs: [{ text: 'b', italic: true }] }]],
    };
    const itemsDoc = new Doc();
    itemsDoc.bulk(() => {
      itemsDoc.addArrow(arrow(120, 'bold'));
      itemsDoc.addArrow(arrow(160, 'dashed'));
      itemsDoc.addArrow(arrow(200, 'solid'));
      itemsDoc.addShape({ kind: 'table', x1: 300, y1: 40, x2: 431, y2: 80, table });
    });
    deck.setMaster({ ...deck.master, items: itemsDoc.contents() });
    deck.setOwnItems([0], true);
    // the table's box as the slide lays it out (the file gives it its laid-out height)
    const own = [...host.shapes.values()].find((s) => s.kind === 'table')!;
    const bytes = await writePptx({ size: deck.size, master: deck.master, slides: deck.slides.map((s, i) => ({ layout: s.layout, doc: deck.docOf(i), notes: s.notes, ownItems: s.ownItems })) }, pptxOpts);
    const got = readPptx(bytes);
    const read = got.slides[0].contents;
    const back = read.shapes.find((s) => s.kind === 'table')!;
    // (the master's own table at the box the slide's copy came back with, as one made on the slide has)
    const master = { ...got.master, items: { ...got.master.items!, shapes: got.master.items!.shapes.map((s) => (s.kind === 'table' ? { ...s, y2: back.y2 } : s)) } };
    expect(own.y1).toBe(back.y1);
    const host2 = new Doc();
    const d2 = new Deck(host2);
    d2.load(got.slides.map((s) => d2.makeSlide(s.layout, s.contents, s.notes, s, master)), got.size, master);
    d2.attach();
    expect(host2.arrows.size).toBe(3);
    expect(host2.shapes.size).toBe(1);
    d2.setOwnItems([0], false);
    // each copy is the layout's still, and goes: none is left to show twice under the layout's own
    expect(host2.arrows.size).toBe(0);
    expect(host2.shapes.size).toBe(0);
  });

  it('keeps a layout table copy whose cell was filled black or whose text was made black when locking layout items', () => {
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    const table: TableData = { cols: [60, 60], rows: [[{ runs: [{ text: 'Col 1' }] }, { runs: [{ text: 'Col 2' }] }]], head: 1, lines: 'acs' };
    const itemsDoc = new Doc();
    itemsDoc.bulk(() => {
      for (const y of [40, 100, 160]) itemsDoc.addShape({ kind: 'table', x1: 40, y1: y, x2: 160, y2: y + 40, table: structuredClone(table) });
    });
    deck.setMaster({ ...deck.master, items: itemsDoc.contents() });
    deck.setOwnItems([0], true);
    const [filled, inked, plain] = [...host.shapes.values()].filter((s) => s.kind === 'table').sort((a, b) => a.y1 - b.y1);
    host.edit('Format copies', () => {
      // (black is a color like any other: a black cell is not one with no fill)
      const f = filled.table!;
      host.updateShape(filled.id, { table: { ...f, rows: [[{ ...f.rows[0][0], fill: '#000000' }, f.rows[0][1]]] } });
      const t = inked.table!;
      host.updateShape(inked.id, { table: { ...t, rows: [[{ runs: [{ text: 'Col 1', color: '#000000' }] }, t.rows[0][1]]] } });
    });
    deck.setOwnItems([0], false);
    expect(host.shapes.has(filled.id)).toBe(true);
    expect(host.shapes.has(inked.id)).toBe(true);
    expect(host.shapes.has(plain.id)).toBe(false);
  });

  it('still takes off an untouched layout arrow with no notch in its head after the presentation is saved and opened again', async () => {
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    deck.setLayout('blank');
    // Head center 0: written as ArrowheadCenterSize 0, which ChemDraw (and the reader) take as 7/8 of the head
    const itemsDoc = new Doc();
    itemsDoc.bulk(() => itemsDoc.addArrow({
      tail: { x: 40, y: 120 }, head: { x: 140, y: 140 }, line: 'solid', headCenter: 0,
      headStyle: 'full', tailStyle: 'none', headType: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 3,
    }));
    deck.setMaster({ ...deck.master, items: itemsDoc.contents() });
    deck.setOwnItems([0], true);
    const bytes = await writePptx({ size: deck.size, master: deck.master, slides: deck.slides.map((s, i) => ({ layout: s.layout, doc: deck.docOf(i), notes: s.notes, ownItems: s.ownItems })) }, pptxOpts);
    const got = readPptx(bytes);
    const host2 = new Doc();
    const d2 = new Deck(host2);
    d2.load(got.slides.map((s) => d2.makeSlide(s.layout, s.contents, s.notes, s, got.master)), got.size, got.master);
    d2.attach();
    expect(host2.arrows.size).toBe(1);
    d2.setOwnItems([0], false);
    expect(host2.arrows.size).toBe(0);
  });

  it('scales Keyframe.spot when resizing slides', () => {
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    // setCanvas only changes a canvas slide: add one (it becomes the current slide)
    deck.addCanvasSlide();
    const c = newCanvas();
    c.keys[0].spot = { x1: 100, y1: 100, x2: 300, y2: 200 };
    deck.setCanvas(c);
    expect(deck.slides[deck.index].canvas!.keys[0].spot).toEqual({ x1: 100, y1: 100, x2: 300, y2: 200 });
    // WIDE (960x540) -> STANDARD (720x540) with 'fit' gives k = 0.75; worked by hand:
    // x' = 720/2 + (x - 960/2) * 0.75, y' = 540/2 + (y - 540/2) * 0.75
    deck.setSize(STANDARD, 'fit');
    const spot = deck.slides[deck.index].canvas!.keys[0].spot!;
    expect(spot.x1).toBeCloseTo(75, 5);
    expect(spot.y1).toBeCloseTo(142.5, 5);
    expect(spot.x2).toBeCloseTo(225, 5);
    expect(spot.y2).toBeCloseTo(217.5, 5);
  });

  it('closes Master View before resizing slides so real slides are resized', () => {
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    let atomId = 0;
    host.edit('Atom', () => { atomId = host.addAtom(480, 270, 6).id; });
    deck.openMasterView();
    expect(deck.inMasterView).toBe(true);
    deck.setSize(STANDARD, 'centre');
    expect(deck.inMasterView).toBe(false);
    expect(deck.size).toEqual(STANDARD);
    expect(deck.docOf(0).atoms.get(atomId)!.x).toBeCloseTo(360, 5);
    expect(deck.docOf(0).atoms.get(atomId)!.y).toBeCloseTo(270, 5);
  });

  it('makes Slide Size in Slide Master view, with the master changed there, one undo step', () => {
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    const before = deck.historyLength;
    deck.openMasterView();
    // a change on the master page: closing the view applies it to the slides
    host.edit('Master atom', () => { host.addAtom(100, 100, 6); });
    deck.setSize(STANDARD, 'centre');
    expect(deck.inMasterView).toBe(false);
    expect(deck.size).toEqual(STANDARD);
    expect(deck.historyLength).toBe(before + 1);
    // one Undo takes back both the size and the master change
    expect(deck.undo()).toBe(true);
    expect(deck.size).toEqual(WIDE);
    expect(deck.master.items?.atoms.length ?? 0).toBe(0);
    expect(deck.historyLength).toBe(before);
  });

  it('leaves closing Slide Master view to Deck.setSize on every Slide Size path in the app, so its one Undo step is reached', () => {
    // main.ts runs the whole app when imported: what its Slide Size path does is read from its source
    const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
    const fn = (head: string) => { const at = main.indexOf(head); expect(at, head).toBeGreaterThan(-1); return main.slice(at, main.indexOf('\n}\n', at) + 2); };
    const set = fn('function setSlideSize(');
    // the view is not closed (as a step of its own) before the deck resizes; its UI is put away after
    expect(set).not.toContain('closeMasterView()');
    expect(set).toMatch(/d\.setSize\(size, fit\);[\s\S]*showMasterView\(\)/);
    // the ribbon's commands don't close it first either (the rest of the slide commands do)
    const ok = main.slice(main.indexOf('const MASTER_VIEW_OK = new Set(['), main.indexOf(']);', main.indexOf('const MASTER_VIEW_OK = new Set([')));
    for (const cmd of ['size-wide', 'size-standard', 'size-custom']) expect(ok).toContain(`'${cmd}'`);
  });

  it('clears deck redoList when the slide drawing amends its top undo step', () => {
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    let a1 = 0;
    host.edit('First', () => { a1 = host.addAtom(50, 50, 6).id; });
    host.edit('Second', () => { host.addAtom(100, 50, 6); });
    expect(deck.undo()).toBe(true);
    expect(deck.canRedo()).toBe(true);
    host.amend('Move', () => { host.updateAtom(a1, { x: 80 }); });
    expect(deck.canRedo()).toBe(false);
    expect(deck.redo()).toBe(false);
  });

  it('does not reset moved placeholders or re-add deleted ones on a drawing-style-only applyMaster', () => {
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    const title = [...host.captions.values()].find((c) => c.ph === 'title')!;
    const sub = [...host.captions.values()].find((c) => c.ph === 'subtitle')!;
    const movedX = title.x + 55, movedY = title.y + 30;
    host.edit('Move title & delete subtitle', () => {
      host.updateCaption(title.id, { x: movedX, y: movedY });
      host.removeCaption(sub.id);
    });
    deck.applyMaster({ ...deck.master, drawing: { ...deck.master.drawing, bondLength: 24 } });
    expect(host.captions.get(title.id)!.x).toBeCloseTo(movedX, 5);
    expect(host.captions.get(title.id)!.y).toBeCloseTo(movedY, 5);
    expect([...host.captions.values()].some((c) => c.ph === 'subtitle')).toBe(false);
  });

  it('keeps captions whose anchor is outside a keyframe view when their text extends into it', () => {
    const doc = new Doc();
    doc.bulk(() => {
      doc.addCaption({
        x: -60, y: 100,
        runs: [{ text: 'Long caption extending well inside the keyframe', size: 18 }],
        justify: 'left',
      });
    });
    const out = keyframeDoc(doc, { x1: 0, y1: 0, x2: 400, y2: 300 }, { w: 400, h: 300 });
    expect(out.captions.size).toBe(1);
  });

  it('handles non-array moves in a crafted canvas tag without throwing', () => {
    expect(() => withCameraMoves([], '{"moves":{}}')).not.toThrow();
    expect(withCameraMoves([], '{"moves":{}}')).toEqual([]);
    expect(withCameraMoves([], '{"moves":"bad"}')).toEqual([]);
  });
});

describe('Security, escaping & prototype-key fixes', () => {
  it('escapes color in mathSvg so crafted color strings cannot break SVG XML', () => {
    const box = layoutMath('\\frac{a}{b}', 16, 'Arial', (t, s) => t.length * s * 0.5);
    const svg = mathSvg(box, 'Arial', '#000"/><script/>');
    expect(svg).not.toContain('<script');
    const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(parsed.getElementsByTagName('parsererror').length).toBe(0);
  });

  it('whitelists dateFormat in notesMasterXml, handoutMasterXml and readMasterHF', () => {
    const m = defaultMaster();
    m.notesHF = { header: '', footer: '', date: true, pageNumbers: true, dateFormat: 'datetime1"/><injected/>' as never };
    const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const ns = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
    const grp = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
    for (const xml of [notesMasterXml(m, WIDE, head, ns, grp, 'lang="en-US"'), handoutMasterXml(m, WIDE, head, ns, grp, 'lang="en-US"')]) {
      expect(xml).not.toContain('<injected');
      expect(xml).toContain('type="datetime1"');
      const parsed = new DOMParser().parseFromString(xml, 'application/xml');
      expect(parsed.getElementsByTagName('parsererror').length).toBe(0);
    }
    const badMaster = parseXml(`<p:notesMaster ${ns}><p:cSld><p:spTree><p:sp><p:nvSpPr><p:nvPr><p:ph type="dt"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:fld type="datetime99"><a:t>d</a:t></a:fld></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notesMaster>`);
    expect(readMasterHF(badMaster)?.dateFormat).toBe('datetime1');
  });

  it('rejects Object.prototype keys in mediaMime and xray lookups', () => {
    expect(mediaMime('clip.constructor')).toBeNull();
    expect(mediaMime('clip.toString')).toBeNull();
    expect(elementColour('constructor')).toBe('#b0b0b0');
    expect(typeof elementColour('valueOf')).toBe('string');
    const spec: CrystalSpec = {
      name: 'test',
      atoms: [{ label: 'toString', el: 'constructor', xyz: [0, 0, 0], u: [0.02, 0.02, 0.02, 0, 0, 0], mol: 0 }],
      bonds: [],
      view: { ...defaultView(), style: 'ball' },
    };
    const shapes = crystalShapes(spec, spec.view);
    const ball = shapes.find((s) => s.kind === 'ball')!;
    expect(ball.fill).toBe('#b0b0b0');
  });
});

describe('Design, Diagrams & Chemistry fixes', () => {
  it('moves attached captions when refitDiagramStructures re-centers a held structure', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    let fid = 0;
    doc.edit('Diagram', () => { fid = putDiagram(doc, m, newDiagram('process', 'Step 1\nStep 2'), { x: 0, y: 0 }); });
    const frame = doc.shapes.get(fid)!;
    const itemShape = frame.frame!.shapes.map((id) => doc.shapes.get(id)!).find((s) => s.text)!;
    const cx = (itemShape.x1 + itemShape.x2) / 2, cy = (itemShape.y1 + itemShape.y2) / 2;
    let a1 = 0, a2 = 0, cid = 0;
    doc.edit('Place structure + caption', () => {
      a1 = doc.addAtom(cx + 8, cy + 6, 6).id;
      a2 = doc.addAtom(cx + 18, cy + 6, 6).id;
      doc.addBond(a1, a2, 1, 'solid');
      cid = doc.addCaption({
        x: cx + 13, y: cy + 16, runs: [{ text: '1a' }], justify: 'center',
        attach: { atoms: [a1, a2], side: 'below', gap: 6, shift: 0, role: 'label' },
      }).id;
    });
    const x0 = doc.atoms.get(a1)!.x, y0 = doc.atoms.get(a1)!.y;
    const cx0 = doc.captions.get(cid)!.x, cy0 = doc.captions.get(cid)!.y;
    doc.edit('Refit', () => refitDiagramStructures(doc, new Map([['a' + a1, null], ['a' + a2, null]]), m));
    const dx = doc.atoms.get(a1)!.x - x0, dy = doc.atoms.get(a1)!.y - y0;
    expect(Math.hypot(dx, dy)).toBeGreaterThan(1);
    expect(doc.captions.get(cid)!.x).toBeCloseTo(cx0 + dx, 4);
    expect(doc.captions.get(cid)!.y).toBeCloseTo(cy0 + dy, 4);
  });

  it('keeps decimal-comma Rf values intact in TLC spotRows', () => {
    const rows = spotRows('0,45 faint, 0,62');
    expect(rows.length).toBe(2);
    expect(rows[0]).toMatchObject({ rf: '0.45', strength: 'faint' });
    expect(rows[1]).toMatchObject({ rf: '0.62' });
  });

  it('treats multicentre complexes as a single piece and replaces them cleanly on energy redraw', () => {
    const src = new Doc();
    src.bulk(() => {
      const ring: number[] = [];
      for (let i = 0; i < 5; i++) {
        const ang = (i * 2 * Math.PI) / 5;
        ring.push(src.addAtom(Math.cos(ang) * 14, Math.sin(ang) * 14, 6).id);
      }
      for (let i = 0; i < 5; i++) src.addBond(ring[i], ring[(i + 1) % 5], 1, 'solid');
      const mid = src.addAtom(0, 0, 0, { multi: ring }).id;
      const fe = src.addAtom(0, -24, 26).id;
      src.addBond(mid, fe, 1, 'solid');
    });
    const complex = src.contents();
    expect(drawnPieces(complex).length).toBe(1);
    const doc = new Doc();
    const m = plainMeasure(doc);
    const data: EnergyData = {
      paths: [{ name: 'Path', color: '#000000', points: [{ label: 'CpFe', g: 0, drawn: complex }, { label: 'Prod', g: -5 }] }],
      quantity: 'ΔG', unit: 'kcal/mol', style: 'levels', values: true, digits: 1,
      axis: true, barrier: false, w: 200, h: 120,
    };
    let fid = 0;
    doc.edit('Draw', () => { fid = putEnergy(doc, m, data, { x: 0, y: 0 }); });
    expect(doc.atoms.size).toBe(7);
    // redraw with the same complex: no duplicate atoms
    doc.edit('Redraw', () => { putEnergy(doc, m, data, { x: 0, y: 0 }, fid); });
    expect(doc.atoms.size).toBe(7);
    // redraw with the complex removed: all 7 atoms removed cleanly
    const cleared: EnergyData = { ...data, paths: [{ name: 'Path', color: '#000000', points: [{ label: 'CpFe', g: 0 }, { label: 'Prod', g: -5 }] }] };
    doc.edit('Clear', () => { putEnergy(doc, m, cleared, { x: 0, y: 0 }, fid); });
    expect(doc.atoms.size).toBe(0);
  });

  it('does not double-idealize torsion chart Newman insets when source dihedral is off 60°', () => {
    const data: TorsionData = {
      profile: { a0: 2, a: [2], b: [0] },
      extrema: [{ phi: 180, energy: 0, kind: 'min' }],
      front: [
        { atom: 1, angle: 0, label: 'CH3', size: 3 },
        { atom: 2, angle: 120, label: 'H', size: 1 },
        { atom: 3, angle: 240, label: 'H', size: 1 },
      ],
      back: [
        { atom: 4, angle: 25, label: 'CH3', size: 3 },
        { atom: 5, angle: 145, label: 'H', size: 1 },
        { atom: 6, angle: 265, label: 'H', size: 1 },
      ],
      phi0: 25, a: 1, d: 4,
      unit: 'kcal/mol', insets: 'all', names: 'textbook', barriers: false,
      barrierColor: '#1a56db', digits: 1, w: 240, h: 120,
      look: { ...NEWMAN_LOOK, ideal: true }, sawhorse: false,
    };
    const doc = new Doc();
    let parts!: ReturnType<typeof drawTorsion>;
    doc.edit('Torsion', () => { parts = drawTorsion(doc, plainMeasure(doc), data, { x: 0, y: 0 }); });
    const circle = parts.shapes.map((id) => doc.shapes.get(id)!).find((s) => s.kind === 'oval' && s.fillColor === '#ffffff')!;
    const cx = (circle.x1 + circle.x2) / 2, cy = (circle.y1 + circle.y2) / 2, R = (circle.x2 - circle.x1) / 2;
    const backLines = parts.shapes.map((id) => doc.shapes.get(id)!)
      .filter((s) => s.kind === 'line' && Math.abs(Math.hypot(s.x1 - cx, s.y1 - cy) - R) < 1.5);
    expect(backLines.length).toBe(3);
    const angles = backLines.map((s) => norm360((Math.atan2(s.x2 - s.x1, -(s.y2 - s.y1)) * 180) / Math.PI));
    // At phi = 180° (antiperiplanar), one back bond must point straight down at 180° (not shifted by 25° to 155°)
    expect(angles.some((a) => Math.abs(a - 180) < 1)).toBe(true);
  });

  it('keeps torsion chart insets upright when the compared front group is not on a 30° position', () => {
    // front methyl at 17°: drawn with ideal off, the inset must still put it on the nearest 30° (30°),
    // its other bonds 120° on (150°, 270°), and at φ = 180° the back methyl opposite it (30 + 180 = 210°)
    const v = idealView({
      front: [{ atom: 1, angle: 17, label: 'CH3', size: 3 }, { atom: 2, angle: 137, label: 'H', size: 1 }, { atom: 3, angle: 257, label: 'H', size: 1 }],
      back: [{ atom: 4, angle: 190, label: 'CH3', size: 3 }, { atom: 5, angle: 310, label: 'H', size: 1 }, { atom: 6, angle: 70, label: 'H', size: 1 }],
      a: 1, d: 4,
    }, 180);
    expect(v.front.map((g) => g.angle)).toEqual([30, 150, 270]);
    const back = v.back.map((g) => norm360(g.angle + v.turn));
    expect(back[0]).toBeCloseTo(210, 6);
    expect(back[1]).toBeCloseTo(330, 6);
    expect(back[2]).toBeCloseTo(90, 6);
  });

  it('puts a distorted front atom upright by the same rule as a standalone Newman drawing (idealGroups)', () => {
    // front methyl at 14°, its hydrogens at 154° and 274° (each 20° past 134° and 254°, where three
    // groups 120° apart about the methyl would be): worked by hand, the atom as a whole sits
    // (0 + 20 + 20) / 3 = 13.3° past the ideal one, so it is at 14 + 13.3 = 27.3°, on the nearest
    // 30° at 30°: the methyl at 30°, the hydrogens at 150° and 270° (rounding the methyl alone, 14°,
    // would put it at 0°)
    const front = [{ atom: 1, angle: 14, label: 'CH3', size: 3 }, { atom: 2, angle: 154, label: 'H', size: 1 }, { atom: 3, angle: 274, label: 'H', size: 1 }];
    const back = [{ atom: 4, angle: 194, label: 'CH3', size: 3 }, { atom: 5, angle: 314, label: 'H', size: 1 }, { atom: 6, angle: 74, label: 'H', size: 1 }];
    const v = idealView({ front, back, a: 1, d: 4 }, 180);
    expect(v.front.map((g) => g.angle)).toEqual([30, 150, 270]);
    // the same as the Newman projection drawn on its own with Ideal on
    expect(v.front.map((g) => g.angle)).toEqual(idealGroups(front, back).front.map((g) => g.angle));
    // and at φ = 180° the back methyl opposite the front one
    expect(norm360(v.back[0].angle + v.turn)).toBeCloseTo(210, 6);
  });

  it('draws the same groups as a standalone Newman drawing when the compared front group is not the largest', () => {
    // compared groups H (atom 2) and Cl (atom 5), the methyls the largest; front distorted (14°, 154°,
    // 274° about the methyl). Worked by hand: spread about either group, the atom's best-fit place is
    // the same (the three ideal places are 120° apart, a multiple of 30°), so both put the methyl at
    // 30°, H at 150°, F at 270°; at φ = 166° (to the nearest 60°: 180°) Cl is at 150 + 180 = 330°
    const front = [{ atom: 1, angle: 14, label: 'CH3', size: 3 }, { atom: 2, angle: 154, label: 'H', size: 1 }, { atom: 3, angle: 274, label: 'F', size: 2 }];
    const back = [{ atom: 4, angle: 200, label: 'CH3', size: 3 }, { atom: 5, angle: 320, label: 'Cl', size: 2.5 }, { atom: 6, angle: 80, label: 'H', size: 1 }];
    const v = idealView({ front, back, a: 2, d: 5 }, 166);
    const g = idealGroups(front, back);
    expect(v.front.map((x) => x.angle)).toEqual([30, 150, 270]);
    expect(v.front.map((x) => x.angle)).toEqual(g.front.map((x) => x.angle));
    const drawnBack = v.back.map((x) => norm360(x.angle + v.turn));
    expect(drawnBack[1]).toBeCloseTo(330, 6);
    drawnBack.forEach((a, i) => expect(a).toBeCloseTo(g.back[i].angle, 6));
  });

  it('keeps planar 2-group centres at 180° and never merges distorted 3-group centres in idealView', () => {
    const planar = idealView({
      front: [{ atom: 1, angle: 0, label: 'O', size: 2 }, { atom: 2, angle: 180, label: 'H', size: 1 }],
      back: [{ atom: 3, angle: 0, label: 'CH3', size: 3 }, { atom: 4, angle: 120, label: 'H', size: 1 }, { atom: 5, angle: 240, label: 'H', size: 1 }],
      a: 1, d: 3,
    }, 180);
    expect(planar.front.map((g) => g.angle)).toEqual([0, 180]);
    const distorted = idealView({
      front: [{ atom: 1, angle: 0, label: 'CH3', size: 3 }, { atom: 2, angle: 170, label: 'H', size: 1 }, { atom: 3, angle: 178, label: 'H', size: 1 }],
      back: [{ atom: 4, angle: 180, label: 'CH3', size: 3 }, { atom: 5, angle: 60, label: 'H', size: 1 }, { atom: 6, angle: 300, label: 'H', size: 1 }],
      a: 1, d: 4,
    }, 180);
    expect(new Set(distorted.front.map((g) => g.angle)).size).toBe(3);
  });

  it('recognises Unicode asterisk and homonuclear parity labels (σ_u, π_g) as antibonding in mixOf', () => {
    // Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed. (Pearson, 2014), Ch. 5:
    // σ_g and π_u are bonding; σ_u and π_g (and * / ∗) are antibonding, so filled pairs give bond order 0.
    const sigmaLevels: MoLevel[] = [
      { column: 'left', label: '1s', e: 0.5, n: 1, electrons: 2 },
      { column: 'right', label: '1s', e: 0.5, n: 1, electrons: 2 },
      { column: 'middle', label: 'σ_{g}', e: 0.2, n: 1, electrons: 2, from: '1s' },
      { column: 'middle', label: 'σ_{u}', e: 0.8, n: 1, electrons: 2, from: '1s' },
    ];
    expect(mixOf(sigmaLevels, sigmaLevels[3])!.bonding).toBe(false);
    expect(moCounts(sigmaLevels).bondOrder).toBe(0);
    const piLevels: MoLevel[] = [
      { column: 'left', label: '2p', e: 0.5, n: 2, electrons: 4 },
      { column: 'right', label: '2p', e: 0.5, n: 2, electrons: 4 },
      { column: 'middle', label: 'π_{u}', e: 0.2, n: 2, electrons: 4, from: '2p' },
      { column: 'middle', label: 'π_{g}', e: 0.8, n: 2, electrons: 4, from: '2p' },
    ];
    expect(mixOf(piLevels, piLevels[3])!.bonding).toBe(false);
    expect(moCounts(piLevels).bondOrder).toBe(0);
    const unicodeStar: MoLevel = { column: 'middle', label: 'σ\u2217', e: 0.8, n: 1, electrons: 2, from: '1s' };
    expect(mixOf([sigmaLevels[0], sigmaLevels[1], unicodeStar], unicodeStar)!.bonding).toBe(false);
  });

  it('gives closed-shell noble gases (Ne, Ar) bond order 0 in heteronuclear MO diagrams', () => {
    // Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed. (Pearson, 2014), §5.2-5.3:
    // filled 2s2 2p6 (Ne) and 3s2 3p6 (Ar) shells do not form covalent bonds with Be or Na (bond order 0).
    expect(moCounts(fromAtoms('Be', 'Ne')!.levels).bondOrder).toBe(0);
    expect(moCounts(fromAtoms('Na', 'Ar')!.levels).bondOrder).toBe(0);
    expect(moCounts(fromAtoms('Ne', 'Ne')!.levels).bondOrder).toBe(0);
  });

  it('does not emit step axisMarks below axis.lo', () => {
    const marks = axisMarks({ unit: 'step', showYear: false, stepWord: 'Step', lo: 1.5, hi: 4.5 }, 10);
    expect(marks.every((mk) => mk.at >= 1.5 && mk.at < 4.5)).toBe(true);
    expect(marks.map((mk) => mk.at)).toEqual([2, 3, 4]);
  });

  it('preserves rich formatting after splitting lane or date in swimlane, Gantt and dated timeline', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const swim = newDiagram('swimlane', 'Lab: Filter H2O', {
      rich: { '1': [{ text: 'Lab: ' }, { text: 'Filter', italic: true }, { text: ' H' }, { text: '2', sub: true }, { text: 'O' }] },
    });
    let id1 = 0, id2 = 0, id3 = 0;
    doc.edit('Swim', () => { id1 = putDiagram(doc, m, swim, { x: 0, y: 0 }); });
    const swimRuns = doc.shapes.get(id1)!.frame!.shapes.map((id) => doc.shapes.get(id)!).flatMap((s) => s.text?.runs ?? []);
    expect(swimRuns.some((r) => r.text.includes('Filter') && r.italic)).toBe(true);

    const gantt = newDiagram('gantt', 'Catalyst test: Day 1 - Day 3', {
      rich: { '1': [{ text: 'Catalyst', bold: true }, { text: ' test: Day 1 - Day 3' }] },
    });
    doc.edit('Gantt', () => { id2 = putDiagram(doc, m, gantt, { x: 0, y: 200 }); });
    const ganttRuns = doc.shapes.get(id2)!.frame!.shapes.map((id) => doc.shapes.get(id)!).flatMap((s) => s.text?.runs ?? []);
    expect(ganttRuns.some((r) => r.text.includes('Catalyst') && r.bold)).toBe(true);

    const tl = newDiagram('dated-timeline', 'Synthesis: 1 Mar - 5 Mar\nMilestone: 6 Mar', {
      rich: {
        '1': [{ text: 'Synthesis', italic: true }, { text: ': 1 Mar - 5 Mar' }],
        '2': [{ text: 'Milestone', bold: true }, { text: ': 6 Mar' }],
      },
    });
    doc.edit('Timeline', () => { id3 = putDiagram(doc, m, tl, { x: 0, y: 400 }); });
    const tlRuns = doc.shapes.get(id3)!.frame!.shapes.map((id) => doc.shapes.get(id)!).flatMap((s) => s.text?.runs ?? []);
    expect(tlRuns.some((r) => r.text.includes('Synthesis') && r.italic)).toBe(true);
    expect(tlRuns.some((r) => r.text.includes('Milestone') && r.bold)).toBe(true);
  });

  it('numbers storyboard poster panels left-to-right, top-to-bottom', () => {
    const story = POSTERS.find((p) => p.id === 'poster-story')!;
    const nums = story.boxes.filter((b) => b.name?.startsWith('Number '))
      .sort((a, b) => Math.round(a.y) - Math.round(b.y) || a.x - b.x);
    expect(nums.map((b) => b.text)).toEqual(['1', '2', '3', '4', '5', '6']);
    const group = POSTERS.find((p) => p.id === 'poster-group')!;
    const quadHeadings = group.boxes.filter((b) => b.name?.startsWith('Heading: Research area'));
    const quadNums = group.boxes.filter((b) => b.name?.startsWith('Number ') && Number(b.text) <= 4);
    for (const h of quadHeadings) {
      const badge = quadNums.find((q) => Math.abs(q.y - h.y) < 5 && Math.abs(q.x - h.x) < 200)!;
      const expected = h.text!.endsWith('one') ? '1' : h.text!.endsWith('two') ? '2' : h.text!.endsWith('three') ? '3' : '4';
      expect(badge.text).toBe(expected);
    }
  });

  it('treats sawhorse substituent Ar as aryl (carbon, z=6) rather than argon (z=18)', () => {
    const doc = new Doc();
    doc.edit('Sawhorse', () => drawNewman(doc, plainMeasure(doc), {
      kind: 'sawhorse',
      front: [{ atom: 1, angle: 0, label: 'Ar', size: 6 }, { atom: 2, angle: 120, label: 'H', size: 1 }, { atom: 3, angle: 240, label: 'H', size: 1 }],
      back: [{ atom: 4, angle: 180, label: 'CH3', size: 3 }, { atom: 5, angle: 60, label: 'H', size: 1 }, { atom: 6, angle: 300, label: 'H', size: 1 }],
      turn: 0, conformer: 0, source: 'angle', look: NEWMAN_LOOK,
    }, { x: 100, y: 100 }));
    const ar = [...doc.atoms.values()].find((a) => a.label === 'Ar');
    expect(ar).toBeDefined();
    expect(ar!.z).toBe(6);
    expect([...doc.atoms.values()].some((a) => a.z === 18)).toBe(false);
  });

  it('finds no picture extension for a type named like an object property', () => {
    for (const k of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) expect(MIME_EXT[k], k).toBeUndefined();
    expect(MIME_EXT['image/png']).toBe('png');
  });

  it('splits SHELX uppercase labels using the atom element in C(1) label style', () => {
    expect(labelText('CL1', 'paren', 'Cl')).toBe('CL(1)');
    expect(labelText('BR2A', 'paren', 'Br')).toBe('BR(2A)');
    expect(labelText('CA1', 'paren', 'C')).toBe('C(A1)');
    expect(labelText('CA1', 'paren', 'Ca')).toBe('CA(1)');
    const spec: CrystalSpec = {
      name: 'shelx',
      atoms: [{ label: 'CL1', el: 'Cl', xyz: [0, 0, 0], u: [0.02, 0.02, 0.02, 0, 0, 0], mol: 0 }],
      bonds: [],
      view: { ...defaultView(), style: 'ball', labelStyle: 'paren' },
    };
    const txt = crystalShapes(spec, spec.view).find((s) => s.kind === 'text')!;
    expect(txt.text).toBe('CL(1)');
  });
});
