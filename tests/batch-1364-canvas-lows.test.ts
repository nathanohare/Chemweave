// @vitest-environment jsdom
//
// Regression tests for coordinators batch #1364 (canvas editor, diagrams, schemes, rendering,
// and chemistry UI lows).
//
// Chemistry values cited from outside sources:
// - Hartree energy conversion: 1 Eh = 627.5095 kcal/mol (CODATA 2018 recommended values, NIST).
// - Base peak relative intensity in mass spectrometry: 100% by definition (IUPAC Compendium of
//   Chemical Terminology, "base peak", 100% assigned to the most intense peak in a mass spectrum).
// - Atomic weights and nuclide masses: C = 12.011, H = 1.008 (IUPAC CIAAW 2021); ¹²C = 12 u
//   exact, ¹H = 1.00782503223 u (NIST Atomic Weights and Isotopic Compositions).

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc, type Arrow, type Shape } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { Deck } from '../src/deck/deck';
import { newAnim } from '../src/deck/animation';
import { plainMeasure, reactionSteps, schemeItems } from '../src/chem/reaction';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { circleRings, kekulize } from '../src/chem/aromatic';
import { fillFrameMembers } from '../src/editor/frames';
import { recordPicture, pictureSvg } from '../src/render/picture';
import { traceShape } from '../src/render/picture-fx';
import { fxDrawingReady } from '../src/render/fx-ready';
import { writeBatchItem } from '../src/io/batch-convert';
import { drawingSvgToShare } from '../src/io/clipboard';
import { chartItems } from '../src/render/chart-draw';
import type { Chart, SeriesData } from '../src/sheet/chart';
import { askEnergy } from '../src/ui/energy-dialog';
import type { EnergyData } from '../src/design/energy';
import { KnowledgeBaseWindow, type KnowledgeBaseHost } from '../src/ui/knowledge-base';
import { analysisHtml } from '../src/ui/analysis-panel';
import { DEFAULT_ANALYSIS, nextCalcId, parseAnalysisPrefs } from '../src/chem/analysis-prefs';
import { newCalc } from '../src/chem/bench';
import { placeCalc, removeCalc } from '../src/ui/analysis-settings';
import { StructureChecks } from '../src/chem/warnings';
import { StylePanel } from '../src/ui/style-panel';
import { newDiagram, putDiagram } from '../src/design/diagrams';
import { POINTS, units, withFrameContents } from '../src/editor/arrange';

const CUT_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEElEQVR42mP8z8AARAwMjDAGACWBAf9j6r6AAAAAAElFTkSuQmCC';

beforeAll(() => {
  (globalThis as unknown as { Path2D?: unknown }).Path2D ??= class {
    constructor() { return new Proxy(this, { get: () => () => {} }); }
  };
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
    observe() {}
    disconnect() {}
    unobserve() {}
  };
  Element.prototype.scrollIntoView ??= function () {};
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, {
    get: (t, k: string) => (k in t ? t[k] : () => ({ width: 10, data: new Uint8ClampedArray(16) })),
    set: (t, k: string, v) => { t[k] = v; return true; },
  })) as never;
  HTMLCanvasElement.prototype.toDataURL = (() => CUT_PNG) as never;
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  window.requestAnimationFrame = () => 0;
});

afterEach(() => {
  for (const d of document.querySelectorAll('dialog')) d.remove();
  vi.restoreAllMocks();
});

function setupEditor(doc: Doc): { ed: Editor; r: Renderer } {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas');
  const overlay = document.createElement('canvas');
  const host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  overlay.setPointerCapture = () => {};
  const r = new Renderer(scene, overlay);
  const ed = new Editor(doc, r, host);
  ed.paused = true;
  ed.setTool('select');
  return { ed, r };
}

const ARROW_BASE: Omit<Arrow, 'id' | 'tail' | 'head'> = {
  headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid',
  noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5,
};

describe('Editor.selBox(true) on >5000-atom selections', () => {
  it('includes drawn atom label boxes when labels=true while keeping default selBox fast', () => {
    const doc = new Doc();
    let edgeId = 0;
    doc.bulk(() => {
      for (let i = 0; i < 5001; i++) doc.addAtom(i % 100, Math.floor(i / 100), 6);
      edgeId = doc.addAtom(200, 50, 8, { label: 'OTBS' }).id;
    });
    const { ed } = setupEditor(doc);
    for (const id of doc.atoms.keys()) ed.sel.atoms.add(id);
    const fast = ed.selBox()!;
    const full = ed.selBox(true)!;
    expect(fast.x2).toBe(200);
    expect(full.x2).toBeGreaterThan(200);
    expect(doc.atoms.has(edgeId)).toBe(true);
  });
});

describe('Slide animations stay in step when slide objects are deleted', () => {
  it('prunes deleted targets and triggers, retargets surviving structures, and restores on undo', () => {
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    const ids = host.edit('Add objects', () => {
      const box = host.addShape({ kind: 'rect', x1: 20, y1: 20, x2: 80, y2: 60 }).id;
      const btn = host.addCaption({ x: 100, y: 40, runs: [{ text: 'Show' }], justify: 'left' }).id;
      const a1 = host.addAtom(200, 200, 6).id;
      const a2 = host.addAtom(230, 200, 6).id;
      host.addBond(a1, a2, 1);
      return { box, btn, a1, a2 };
    });
    const onBox = newAnim({ kind: 'shape', id: ids.box }, 'fade');
    const triggered = { ...newAnim({ kind: 'atom', id: ids.a1 }, 'appear'), trigger: { kind: 'caption' as const, id: ids.btn } };
    const onMol = newAnim({ kind: 'atom', id: ids.a1 }, 'wipe');
    deck.setAnims([onBox, triggered, onMol]);

    host.edit('Delete parts', () => {
      host.removeShape(ids.box);
      host.removeCaption(ids.btn);
      host.removeAtom(ids.a1);
    });

    expect(deck.current!.anims).toHaveLength(1);
    expect(deck.current!.anims![0].target).toEqual({ kind: 'atom', id: ids.a2 });

    deck.undo();
    expect(host.shapes.has(ids.box)).toBe(true);
    expect(host.captions.has(ids.btn)).toBe(true);
    expect(host.atoms.has(ids.a1)).toBe(true);
    expect(deck.current!.anims).toHaveLength(3);

    deck.redo();
    expect(deck.current!.anims).toHaveLength(1);
    expect(deck.current!.anims![0].target).toEqual({ kind: 'atom', id: ids.a2 });
  });
});

describe('Gone parts, reagentFor, bulk deletes, incomplete steps, and emptied frames', () => {
  it('clears Arrow.reagentFor when its target arrow is deleted outside Smart Scheme, undone in one step', () => {
    const doc = new Doc();
    const { main, sub } = doc.edit('Draw', () => {
      const main = doc.addArrow({ ...ARROW_BASE, tail: { x: 0, y: 0 }, head: { x: 80, y: 0 } }).id;
      const sub = doc.addArrow({ ...ARROW_BASE, tail: { x: 20, y: -30 }, head: { x: 40, y: 0 }, sweep: 0.6, reagentFor: main }).id;
      return { main, sub };
    });
    doc.edit('Delete main arrow', () => doc.removeArrow(main));
    expect(doc.arrows.get(sub)!.reagentFor).toBeUndefined();
    expect('reagentFor' in doc.arrows.get(sub)!).toBe(false);
    doc.undo();
    expect(doc.arrows.get(sub)!.reagentFor).toBe(main);
  });

  it('drops parts created and deleted in the same edit, and parts deleted inside Doc.bulk', () => {
    const doc = new Doc();
    let frame = 0;
    let arrow = 0;
    let bulkCap = 0;
    doc.edit('Create and delete in one edit', () => {
      const keepAtom = doc.addAtom(10, 10, 6).id;
      const tempAtom = doc.addAtom(50, 10, 6).id;
      const tempCap = doc.addCaption({ x: 20, y: 20, runs: [{ text: 'cat.' }], justify: 'left' }).id;
      bulkCap = doc.addCaption({ x: 20, y: 40, runs: [{ text: 'heat' }], justify: 'left' }).id;
      arrow = doc.addArrow({
        ...ARROW_BASE, tail: { x: 30, y: 10 }, head: { x: 90, y: 10 },
        step: { reactants: ['a' + keepAtom, 'a' + tempAtom], products: ['c' + bulkCap], above: ['c' + tempCap], below: [] },
      }).id;
      frame = doc.addShape({
        kind: 'rect', x1: 0, y1: 0, x2: 120, y2: 60,
        frame: { atoms: [keepAtom, tempAtom], captions: [tempCap, bulkCap], arrows: [arrow], shapes: [], padX: 4, padY: 4, fit: false },
      }).id;
      doc.removeAtom(tempAtom);
      doc.removeCaption(tempCap);
    });
    expect(doc.shapes.get(frame)!.frame!.atoms).toHaveLength(1);
    expect(doc.shapes.get(frame)!.frame!.captions).toEqual([bulkCap]);
    expect(doc.arrows.get(arrow)!.step!.above).toEqual([]);

    doc.bulk(() => {
      doc.removeCaption(bulkCap);
    });
    expect(doc.shapes.get(frame)!.frame!.captions).toEqual([]);
    expect(doc.arrows.get(arrow)!.step).toBeUndefined();
  });

  it('omits an automatic step left without products from reactionSteps/CDXML and reconciles curved steps', () => {
    const doc = new Doc();
    const { b, rStraight, rCurved } = doc.edit('Build scheme', () => {
      const a = doc.addAtom(0, 0, 6).id;
      const b = doc.addAtom(120, 0, 6).id;
      const c = doc.addCaption({ x: 60, y: -12, runs: [{ text: 'HCl' }], justify: 'center' }).id;
      const rStraight = doc.addArrow({
        ...ARROW_BASE, tail: { x: 30, y: 0 }, head: { x: 90, y: 0 },
        step: { reactants: ['a' + a], products: ['a' + b], above: ['c' + c], below: [] },
      }).id;
      const c1 = doc.addAtom(0, 200, 6).id;
      const c2 = doc.addAtom(120, 200, 6).id;
      const rCurved = doc.addArrow({
        ...ARROW_BASE, tail: { x: 25, y: 200 }, head: { x: 95, y: 200 }, sweep: 0.7,
        step: { reactants: ['a' + c1], products: ['a' + c2], above: [], below: [] },
      }).id;
      return { b, rStraight, rCurved };
    });

    doc.edit('Delete straight product', () => doc.removeAtom(b));
    expect(reactionSteps(doc, schemeItems(doc, plainMeasure(doc))).map((s) => s.arrow.id)).toEqual([rCurved]);
    expect(writeCdxml(doc)).not.toContain(`ReactionStepArrows="${rStraight}"`);

    doc.edit('Add condition on curved step', () => {
      const cat = doc.addCaption({ x: 60, y: 170, runs: [{ text: 'Pd' }], justify: 'center' }).id;
      const st = doc.arrows.get(rCurved)!.step!;
      doc.updateArrow(rCurved, { step: { ...st, above: ['c' + cat] } });
    });
    const oldProd = Number(doc.arrows.get(rCurved)!.step!.products[0].slice(1));
    doc.edit('Delete curved product', () => doc.removeAtom(oldProd));
    expect(reactionSteps(doc, schemeItems(doc, plainMeasure(doc)))).toEqual([]);

    let replacement = 0;
    doc.edit('Draw new product at curved arrow head', () => {
      replacement = doc.addAtom(115, 200, 6).id;
    });
    const steps = reactionSteps(doc, schemeItems(doc, plainMeasure(doc)));
    expect(steps).toHaveLength(1);
    expect(steps[0].roles.products).toEqual(['a' + replacement]);
  });

  it('keeps an emptied frame empty across CDXML reopen until Fit Frame is run', () => {
    const doc = new Doc();
    const { atom, frame } = doc.edit('Frame structure', () => {
      const atom = doc.addAtom(50, 50, 6).id;
      const frame = doc.addShape({
        kind: 'rect', x1: 20, y1: 20, x2: 100, y2: 100, color: '#000000',
        frame: { atoms: [atom], captions: [], arrows: [], shapes: [], padX: 6, padY: 6, fit: true },
      }).id;
      return { atom, frame };
    });
    doc.edit('Delete framed structure', () => doc.removeAtom(atom));
    expect(doc.shapes.get(frame)!.frame!.empty).toBe(true);

    doc.edit('Draw inside box', () => doc.addAtom(60, 60, 7));
    const reopened = readCdxml(writeCdxml(doc)).doc;
    fillFrameMembers(reopened, plainMeasure(reopened));
    const reopenedFrame = [...reopened.shapes.values()].find((s) => s.frame)!;
    expect(reopenedFrame.frame!.atoms).toEqual([]);
    expect(reopenedFrame.frame!.empty).toBe(true);

    const { ed } = setupEditor(reopened);
    ed.fitFrame(reopenedFrame.id);
    expect(reopened.shapes.get(reopenedFrame.id)!.frame!.atoms).toHaveLength(1);
    expect(reopened.shapes.get(reopenedFrame.id)!.frame!.empty).toBeUndefined();
  });
});

describe('Bond.fileOrder clearing and Style panel display', () => {
  it('clears fileOrder on circle/Kekulé conversions and same-order updates, and shows it in Style panel', () => {
    const doc = new Doc();
    let ringBond = 0;
    let tripleBond = 0;
    doc.edit('Ring and triple bond with kept fileOrder', () => {
      const ids: number[] = [];
      for (let k = 0; k < 6; k++) {
        const ang = (k * Math.PI) / 3;
        ids.push(doc.addAtom(100 + 30 * Math.cos(ang), 100 + 30 * Math.sin(ang), 6).id);
      }
      for (let k = 0; k < 6; k++) {
        const b = doc.addBond(ids[k], ids[(k + 1) % 6], 1.5, 'solid', k === 0 ? { fileOrder: '2.5' } : {});
        if (k === 0) ringBond = b.id;
      }
      const t1 = doc.addAtom(220, 100, 6).id;
      const t2 = doc.addAtom(250, 100, 6).id;
      tripleBond = doc.addBond(t1, t2, 3, 'solid', { fileOrder: '3.5' }).id;
    });
    doc.edit('Circle rings', () => circleRings(doc, []));
    expect(doc.bonds.get(ringBond)!.fileOrder).toBeUndefined();
    doc.edit('Kekulize', () => kekulize(doc, []));
    expect(doc.bonds.get(ringBond)!.fileOrder).toBeUndefined();
    doc.edit('Sketch over triple bond', () => doc.updateBond(tripleBond, { order: 3 }));
    expect(doc.bonds.get(tripleBond)!.fileOrder).toBeUndefined();

    let bid = 0;
    doc.edit('2.5 bond', () => {
      const a1 = doc.addAtom(0, 0, 6).id;
      const a2 = doc.addAtom(30, 0, 6).id;
      bid = doc.addBond(a1, a2, 2, 'solid', { fileOrder: '2.5' }).id;
    });
    const sec = document.createElement('section');
    const body = document.createElement('div');
    sec.appendChild(body);
    const panel = new StylePanel(sec, body, doc, () => ({
      atoms: new Set(), bonds: new Set([bid]), captions: new Set(), arrows: new Set(), shapes: new Set(),
    }), () => {});
    panel.refresh();
    const orderSel = [...body.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.textContent?.includes('2.5 (from file)')))!;
    expect(orderSel).toBeTruthy();
    expect(orderSel.value).toBe('file:2.5');

    orderSel.value = '2';
    orderSel.dispatchEvent(new Event('change', { bubbles: true }));
    expect(doc.bonds.get(bid)!.order).toBe(2);
    expect(doc.bonds.get(bid)!.fileOrder).toBeUndefined();
    doc.undo();
    expect(doc.bonds.get(bid)!.fileOrder).toBe('2.5');
  });
});

describe('Rendering: wavy arrows, flipped picture-filled shapes, batch picture fills, hidden highlights, area charts', () => {
  it('draws curved wave segments rather than a single straight segment for wavy arrows', () => {
    const makeArrowDoc = (line: Arrow['line'], extra: Partial<Arrow> = {}) => {
      const d = new Doc();
      d.edit('Arrow', () => d.addArrow({ ...ARROW_BASE, tail: { x: 10, y: 50 }, head: { x: 130, y: 50 }, line, ...extra }));
      return pictureSvg(recordPicture(d, 2)!);
    };
    const solidSvg = makeArrowDoc('solid');
    const wavySvg = makeArrowDoc('wavy');
    expect(wavySvg).not.toBe(solidSvg);
    expect(wavySvg).toContain('C ');

    const wavyArcSvg = makeArrowDoc('wavy', { sweep: 0.9 });
    const solidArcSvg = makeArrowDoc('solid', { sweep: 0.9 });
    expect(wavyArcSvg).not.toBe(solidArcSvg);
  });

  it('flips traceShape for flipped asymmetric shapes (right triangle)', () => {
    const collect = (flipH: boolean, flipV: boolean) => {
      const pts: [number, number][] = [];
      const ctx = {
        moveTo: (x: number, y: number) => pts.push([x, y]),
        lineTo: (x: number, y: number) => pts.push([x, y]),
        bezierCurveTo: (_a: number, _b: number, _c: number, _d: number, x: number, y: number) => pts.push([x, y]),
        closePath: () => {},
      };
      expect(traceShape(ctx, 'rtTriangle', 0, 0, 100, 60, flipH, flipV)).toBe(true);
      return pts;
    };
    const normal = collect(false, false);
    const flippedH = collect(true, false);
    expect(flippedH).not.toEqual(normal);
    expect(flippedH.map(([x, y]) => [100 - x, y])).toEqual(normal);
  });

  it('waits for design-shape picFill images in fxDrawingReady, drawingSvgToShare, and writeBatchItem', async () => {
    const d = new Doc();
    const png1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    d.edit('Pic fill', () => {
      d.addShape({ kind: 'geo', geo: 'rtTriangle', x1: 0, y1: 0, x2: 80, y2: 60, flipH: true, picFill: { src: png1 } });
    });
    const origImage = globalThis.Image;
    const seenSrcs: string[] = [];
    globalThis.Image = class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      naturalWidth = 2;
      naturalHeight = 2;
      width = 2;
      height = 2;
      complete = false;
      decode() { return Promise.resolve(); }
      set src(v: string) { seenSrcs.push(v); setTimeout(() => { this.complete = true; this.onload?.(); }, 5); }
    } as unknown as typeof Image;
    try {
      await fxDrawingReady(d);
      expect(seenSrcs).toContain(png1);
      const shared = await drawingSvgToShare(d, null);
      expect(shared?.svg).toContain(CUT_PNG);
      const svg = await writeBatchItem({ name: 'tri', doc: d }, 'svg');
      expect(typeof svg === 'string' && svg.includes(CUT_PNG)).toBe(true);
    } finally {
      globalThis.Image = origImage;
    }
  });

  it('omits effect highlights belonging to hidden ChemDraw OLE atoms', () => {
    const d = new Doc();
    d.edit('Hidden highlighted structure', () => {
      const vis = d.addAtom(10, 10, 6).id;
      const h1 = d.addAtom(100, 100, 6, { highlight: '#ffeb3b', hl: { glow: true }, ole: { id: 1, hidden: true } }).id;
      const h2 = d.addAtom(130, 100, 6, { highlight: '#ffeb3b', hl: { glow: true }, ole: { id: 1, hidden: true } }).id;
      d.addBond(h1, h2, 1, 'solid', { highlight: '#ffeb3b', hl: { glow: true } });
      expect(vis).toBeGreaterThan(0);
    });
    const pic = recordPicture(d, 2)!;
    const svg = pictureSvg(pic);
    expect(svg.toLowerCase()).not.toContain('ffeb3b');
  });

  it('ends shorter area-chart series at their last category without inventing a declining tail', () => {
    const chart: Chart = {
      id: 1, kind: 'area', stacked: true, x: {}, y: {}, legend: 'none',
      at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 400, h: 260,
      series: [{ name: 'Long', x: 'A1:A4', y: 'B1:B4' }, { name: 'Short', x: 'A1:A2', y: 'C1:C2' }],
    };
    const data: SeriesData[] = [
      { name: 'Long', cats: ['Q1', 'Q2', 'Q3', 'Q4'], xs: [1, 2, 3, 4], ys: [10, 20, 30, 40], color: '#1155aa', index: 0 },
      { name: 'Short', cats: ['Q1', 'Q2'], xs: [1, 2], ys: [15, 25], color: '#cc3311', index: 1 },
    ];
    const items = chartItems(chart, data);
    const shortFill = items.find((it) => it.kind === 'path' && it.fill?.toLowerCase() === '#cc3311')!;
    const longFill = items.find((it) => it.kind === 'path' && it.fill?.toLowerCase() === '#1155aa')!;
    expect(shortFill?.kind).toBe('path');
    expect(longFill?.kind).toBe('path');
    if (shortFill.kind === 'path' && longFill.kind === 'path') {
      const maxX = (segs: typeof shortFill.segs) => Math.max(...segs.filter((s): s is { k: 'M' | 'L'; x: number; y: number } => s.k === 'M' || s.k === 'L').map((s) => s.x));
      expect(maxX(shortFill.segs)).toBeLessThan(maxX(longFill.segs) - 20);
    }
  });
});

describe('Chemistry UI: Energy Diagram async import target, Knowledge Base save lock, isotope base peak, nextCalcId, hidden warnings', () => {
  it('keeps async quantum output import bound to the pathway active when the read began', async () => {
    // 1 Eh = 627.5095 kcal/mol (CODATA 2018, NIST)
    const gLog = (scf: number) => [
      ' Entering Gaussian System, Link 0=g16',
      ' #p b3lyp/6-31g(d)',
      '                          Standard orientation:',
      ' ---------------------------------------------------------------------',
      ' Center     Atomic      Atomic             Coordinates (Angstroms)',
      ' Number     Number       Type             X           Y           Z',
      ' ---------------------------------------------------------------------',
      '      1          8           0        0.000000    0.000000    0.117000',
      ' ---------------------------------------------------------------------',
      ` SCF Done:  E(RB3LYP) =  ${scf.toFixed(7)}     A.U. after    9 cycles`,
      ' Normal termination of Gaussian 16.',
    ].join('\n');
    const editing: EnergyData = {
      quantity: 'ΔE', unit: 'kcal/mol', style: 'levels', values: true, digits: 1, axis: true, barrier: false, w: 300, h: 180,
      paths: [
        { name: 'Path A', color: '#000000', points: [{ label: 'A1', g: 0 }, { label: 'A2', g: 4 }] },
        { name: 'Path B', color: '#cc0000', points: [{ label: 'B1', g: 0 }, { label: 'B2', g: 9 }] },
      ],
    };
    const got = askEnergy(editing, { w: 300, h: 180 });
    await new Promise((r) => setTimeout(r, 0));
    const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
    d.querySelector<HTMLElement>('.energy-table tbody input[data-g="0"]')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    let finishRead!: (s: string) => void;
    const slowFile = new File([''], '1_sm.log');
    Object.defineProperty(slowFile, 'text', { value: () => new Promise<string>((res) => { finishRead = res; }) });
    const fastFile = new File([''], '2_p.log');
    Object.defineProperty(fastFile, 'text', { value: () => Promise.resolve(gLog(-76.49)) });

    const input = d.querySelector<HTMLInputElement>('input[name=qm]')!;
    Object.defineProperty(input, 'files', { configurable: true, value: [slowFile, fastFile] });
    input.dispatchEvent(new Event('change', { bubbles: true }));

    d.querySelector<HTMLElement>('.energy-table tbody input[data-g="1"]')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(d.querySelector<HTMLButtonElement>('[data-act=import]')!.disabled).toBe(true);

    finishRead(gLog(-76.50));
    for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const out = (await got)!;
    expect(out.paths[0].points.map((p) => p.eh)).toEqual([-76.50, -76.49]);
    expect(out.paths[1].points.map((p) => [p.label, p.g])).toEqual([['B1', 0], ['B2', 9]]);
  });

  it('serializes concurrent Knowledge Base table saves so neither table is lost', async () => {
    let stored = '[]';
    let releaseFirstRead!: () => void;
    let reads = 0;
    const makeHost = (): KnowledgeBaseHost => ({
      flash: () => {},
      canonical: async (s) => s,
      readImported: async () => {
        reads++;
        if (reads === 1) await new Promise<void>((res) => { releaseFirstRead = res; });
        return stored;
      },
      writeImported: async (json) => { stored = json; },
      pickTable: async () => null,
      copyText: async () => true,
      openUrl: () => {},
    });
    const w1 = new KnowledgeBaseWindow(makeHost());
    const w2 = new KnowledgeBaseWindow(makeHost());
    const mkTable = (id: string) => ({ id, title: id, about: '', columns: [{ key: 'n', label: 'Name' }], rows: [{ n: id }], sources: [] });
    const save1 = (w1 as unknown as { saveImported(fn: (k: unknown[]) => unknown[]): Promise<boolean> }).saveImported((k) => [...k, mkTable('user-1')]);
    const save2 = (w2 as unknown as { saveImported(fn: (k: unknown[]) => unknown[]): Promise<boolean> }).saveImported((k) => [...k, mkTable('user-2')]);
    await new Promise((r) => setTimeout(r, 0));
    releaseFirstRead();
    expect(await Promise.all([save1, save2])).toEqual([true, true]);
    const savedIds = (JSON.parse(stored) as { id: string }[]).map((t) => t.id);
    expect(savedIds).toEqual(['user-1', 'user-2']);
  });

  it('includes the 100.0% base peak in the isotope display for very large formulas', () => {
    // Source: IUPAC Gold Book, "base peak" (100% relative intensity); C = 12.011, H = 1.008 (IUPAC CIAAW 2021), ¹²C = 12 u, ¹H = 1.007825 u (NIST).
    const html = analysisHtml({
      smiles: '', formula: 'C2000H4002', exact: 28033.3158, mw: 28056.02, charge: 0,
      props: { counts: { C: 2000, H: 4002 }, weights: { C: 12.011, H: 1.008 }, countsOnly: true } as never,
    }, 0, '[M+H]+', { prefs: DEFAULT_ANALYSIS });
    expect(html).toContain('<td>100.0%</td>');
  });

  it('never reuses a deleted lab calculation id across saves', () => {
    const prefs = structuredClone(DEFAULT_ANALYSIS);
    const id2 = nextCalcId(prefs);
    expect(id2).toBe('2');
    placeCalc(prefs, { calc: newCalc(id2), panel: true, ribbon: false, descriptors: false });
    removeCalc(prefs, '2');
    const roundTripped = parseAnalysisPrefs(JSON.parse(JSON.stringify(prefs)));
    expect(nextCalcId(roundTripped)).toBe('3');
  });

  it('does not flag visible atoms overlapping hidden OLE atoms or hidden figure atoms, and updates when unhidden', () => {
    const doc = new Doc();
    const { vis, hid } = doc.edit('Overlapping visible and hidden atoms', () => {
      const vis = doc.addAtom(50, 50, 6).id;
      const vis2 = doc.addAtom(80, 50, 6).id;
      doc.addBond(vis, vis2, 1);
      const hid = doc.addAtom(50, 50, 7, { ole: { id: 1, hidden: true } }).id;
      return { vis, hid };
    });
    const checks = new StructureChecks(doc);
    checks.update();
    expect(checks.forAtom(doc.atoms.get(vis)!)).toBeUndefined();
    expect(checks.forAtom(doc.atoms.get(hid)!)).toBeUndefined();

    doc.edit('Show OLE atom', () => doc.updateAtom(hid, { ole: { id: 1, hidden: false } }));
    checks.update();
    expect(checks.forAtom(doc.atoms.get(vis)!)?.some((w) => w.includes('almost on top'))).toBe(true);
  });
});

describe('Diagrams carry held structures and linked labels across units and withFrameContents even when fit is false', () => {
  it('carries a diagram structure and its attached ID label in units() and withFrameContents() when fit is false', () => {
    const doc = new Doc();
    let frameId = 0;
    let atomId = 0;
    let labelId = 0;
    doc.edit('Build diagram with held structure and attached label', () => {
      frameId = putDiagram(doc, POINTS, newDiagram('blocks', 'Step A\nStep B'), { x: 20, y: 20 });
      const itemBox = [...doc.shapes.values()].find((s) => s.id !== frameId && !s.frame)!;
      const cx = (itemBox.x1 + itemBox.x2) / 2, cy = (itemBox.y1 + itemBox.y2) / 2;
      atomId = doc.addAtom(cx, cy, 6).id;
      const atom2 = doc.addAtom(cx + 15, cy, 6).id;
      doc.addBond(atomId, atom2, 1);
      labelId = doc.addCaption({
        x: cx, y: cy + 16, runs: [{ text: '1', bold: true }], justify: 'center',
        attach: { atoms: [atomId, atom2], side: 'below', gap: 6, role: 'label' },
      }).id;
      const f = doc.shapes.get(frameId)!.frame!;
      doc.updateShape(frameId, { frame: { ...f, fit: false } as Shape['frame'] });
    });
    const sel = { atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set([frameId]) };
    const expanded = withFrameContents(doc, sel);
    expect(expanded.atoms.has(atomId)).toBe(true);
    expect(expanded.captions.has(labelId)).toBe(true);

    const us = units(doc, sel, POINTS);
    expect(us).toHaveLength(1);
    expect(us[0].atoms).toContain(atomId);
    expect(us[0].captions).toContain(labelId);
  });
});
