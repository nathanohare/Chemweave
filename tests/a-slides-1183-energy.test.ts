// @vitest-environment jsdom
//
// Energy diagrams changed by hand, scaled and pasted, and text of slide shapes on a paste, low batch.

import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { Doc, type Contents } from '../src/model';
import { ENERGY_DEFAULTS, putEnergy, type EnergyData } from '../src/design/energy';
import { plainMeasure } from '../src/chem/reaction';
import { fitPasted } from '../src/io/fit-drawing';
import { drawingSvg, extractDrawing, nativeDrawing, nativeDrawingText } from '../src/io/clipboard';
import { applyStyle } from '../src/drawing-styles';
import { ACS_1996 } from '../src/style';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';

beforeAll(() => {
  window.requestAnimationFrame = () => 0;
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
});

const energy = (paths: EnergyData['paths']): EnergyData => ({ ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 240, h: 160, paths });

/** Ethanol's skeleton (C-C-O) with a text under it, as drawn for a species. */
const ethanol = (): Contents => {
  const t = new Doc();
  t.edit('d', () => {
    const a = t.addAtom(0, 0, 6), b = t.addAtom(14.4, -8, 6), o = t.addAtom(28.8, 0, 8);
    t.addBond(a.id, b.id, 1); t.addBond(b.id, o.id, 1);
    t.addCaption({ x: 0, y: 24, runs: [{ text: 'alcohol' }] });
  });
  return t.contents();
};
/** An energy diagram with ethanol drawn for its first level, and what redraws it. */
const diagram = (doc = new Doc()) => {
  const m = plainMeasure(doc);
  const frame = doc.edit('e', () => putEnergy(doc, m, energy([{ name: '', color: '#000000', points: [{ label: 'SM', g: 0, drawn: ethanol() }, { label: 'P', g: -5 }] }]), { x: 100, y: 100 }));
  // (as the Energy Diagram window's OK does, where its plot now is)
  const redraw = (d = doc, id = frame) => {
    const s = d.shapes.get(id)!, mg = s.energy!.margins!;
    d.edit('re', () => putEnergy(d, plainMeasure(d), s.energy!, { x: Math.min(s.x1, s.x2) + mg.l, y: Math.min(s.y1, s.y2) + mg.t }, id));
  };
  const oxygen = () => [...doc.atoms.values()].find((a) => a.z === 8)!;
  const bond = () => [...doc.bonds.values()].find((b) => [b.a1, b.a2].includes(oxygen().id))!;
  const other = () => [...doc.bonds.values()].find((b) => ![b.a1, b.a2].includes(oxygen().id))!;
  return { doc, frame, redraw, oxygen, bond, other };
};

describe('an energy diagram species restyled by hand', () => {
  it('keeps an atom\'s label, color and size through redraws, drawn once', () => {
    const { doc, redraw, oxygen } = diagram();
    doc.edit('style', () => doc.updateAtom(oxygen().id, { label: 'OTs', color: '#c00000', s: 1.5 }));
    for (let i = 0; i < 2; i++) {
      redraw();
      expect(doc.atoms.size).toBe(3);
      expect([oxygen().label, oxygen().color, oxygen().s]).toEqual(['OTs', '#c00000', 1.5]);
    }
    // (and taken off again by hand, it stays off)
    doc.edit('plain', () => doc.updateAtom(oxygen().id, { label: null, color: undefined, s: undefined }));
    redraw();
    expect([oxygen().label, oxygen().color, oxygen().s]).toEqual([null, undefined, undefined]);
  });

  it('keeps a bond\'s color, width and dashes through redraws, drawn once', () => {
    const { doc, redraw, bond, other } = diagram();
    doc.edit('style', () => doc.updateBond(bond().id, { color: '#0000c0', s: 2 }));
    for (let i = 0; i < 2; i++) {
      redraw();
      expect(doc.bonds.size).toBe(2);
      expect([bond().color, bond().s]).toEqual(['#0000c0', 2]);
      expect([other().color, other().s]).toEqual([undefined, undefined]);
    }
    // (a double bond's second line dashed and moved to its other side)
    doc.edit('double', () => doc.updateBond(other().id, { order: 2, line2: 'dash', dpos: 'left' }));
    redraw();
    doc.edit('side', () => doc.updateBond(other().id, { dpos: 'right' }));
    redraw();
    expect([other().order, other().line2, other().dpos]).toEqual([2, 'dash', 'right']);
  });

  it('keeps the words typed over a text of the structure', () => {
    const { doc, redraw } = diagram();
    const text = () => [...doc.captions.values()].map((c) => c.runs.map((r) => r.text).join(''));
    const cap = [...doc.captions.values()].find((c) => c.runs[0].text === 'alcohol')!;
    doc.edit('type', () => doc.updateCaption(cap.id, { runs: [{ text: 'ethanol' }] }));
    for (let i = 0; i < 2; i++) redraw();
    expect(text().filter((t) => t === 'ethanol').length).toBe(1);
    expect(text()).not.toContain('alcohol');
  });

  it('leaves an oxygen a file writes as OH unlabeled, as it was drawn', () => {
    const { doc, frame, redraw, oxygen } = diagram();
    doc.edit('file', () => doc.updateAtom(oxygen().id, { label: 'OH', fileLabel: true }));
    redraw();
    expect(oxygen().label).toBeNull();
    expect(doc.shapes.get(frame)!.energy!.paths[0].points[0].drawn!.atoms.find((a) => a.z === 8)!.label).toBeNull();
  });
});

describe('an energy diagram made another size', () => {
  it('Scale keeps its structures found, so the next redraw draws no second copy', () => {
    const { doc, frame, redraw } = diagram();
    const host = document.createElement('div'), scene = document.createElement('canvas'), overlay = document.createElement('canvas');
    host.append(scene, overlay);
    document.body.append(host);
    onTestFinished(() => host.remove());
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    ed.sel.shapes = new Set([frame]);
    ed.scaleSelection(1.5);
    expect(doc.shapes.get(frame)!.energy!.w).toBeCloseTo(360, 6);
    redraw();
    expect(doc.atoms.size).toBe(3);
  });

  it('pasted at another size, the next redraw draws no second copy', () => {
    const { doc } = diagram();
    const part = extractDrawing(doc, null);
    const slide = { ...ACS_1996, bondLength: 2 * ACS_1996.bondLength, labelSize: 2 * ACS_1996.labelSize, lineWidth: 2 * ACS_1996.lineWidth };
    fitPasted(part, slide, slide.bondLength);
    const frame = [...part.shapes.values()].find((s) => s.energy)!;
    expect(part.atoms.size).toBe(3);
    const mg = frame.energy!.margins!;
    part.edit('re', () => putEnergy(part, plainMeasure(part), frame.energy!, { x: Math.min(frame.x1, frame.x2) + mg.l, y: Math.min(frame.y1, frame.y2) + mg.t }, frame.id));
    expect(part.atoms.size).toBe(3);
  });
});

describe('an energy diagram in another drawing style', () => {
  // (a drawing style with bonds and labels twice as large, on what is there and on new work only)
  it.each(['restyle', 'new-only'] as const)('%s: the next redraw draws no second copy of its structures, and keeps their size', (how) => {
    const { doc, redraw } = diagram();
    const next = { ...doc.style, bondLength: 2 * doc.style.bondLength, labelSize: 2 * doc.style.labelSize, lineWidth: 2 * doc.style.lineWidth };
    doc.edit('Drawing Style', () => applyStyle(doc, next, how));
    const long = () => Math.max(...[...doc.bonds.values()].map((b) => { const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!; return Math.hypot(p.x - q.x, p.y - q.y); }));
    const was = [long(), ...[...doc.atoms.values()].map((a) => a.s)];
    redraw();
    expect(doc.atoms.size).toBe(3);
    expect(long()).toBeCloseTo(was[0]!, 3);
    expect([...doc.atoms.values()].map((a) => a.s)).toEqual(was.slice(1));
  });
});

describe('text with no size of its own in a slide\'s shape, pasted', () => {
  /** A slide whose body text is 20 pt and captions 12, with a structure (bonds `L` long) and a box of words. */
  const slide = (L = ACS_1996.bondLength) => {
    const d = new Doc();
    d.style = { ...ACS_1996, captionSize: 12 };
    d.textStyles = { body: { size: 20 } };
    d.edit('Build', () => {
      d.addBond(d.addAtom(0, 0).id, d.addAtom(L, 0).id);
      d.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 20, x2: 80, y2: 60, text: { runs: [{ text: 'Note' }] } });
    });
    return d;
  };
  const size = (d: Doc) => [...d.shapes.values()][0].text!.runs[0].size;

  it('made smaller, goes down from the body size it showed at, not the caption size', () => {
    const src = slide(), to = slide();
    const part = extractDrawing(src, null);
    fitPasted(part, to.style, ACS_1996.bondLength / 2, to.textStyles);
    expect(size(part)).toBeCloseTo(10, 6);
    // (and through the whole-drawing copy another window reads)
    const read = nativeDrawing(nativeDrawingText(extractDrawing(src, null)))!;
    fitPasted(read, to.style, ACS_1996.bondLength / 2, to.textStyles);
    expect(size(read)).toBeCloseTo(10, 6);
  });

  it('goes on following the slide\'s body size when it comes out that size', () => {
    const to = slide();
    // (from a drawing with 10 pt captions, twice as large on the slide)
    const src = slide();
    src.style = { ...src.style, captionSize: 10 };
    src.textStyles = null;
    const part = extractDrawing(src, null);
    fitPasted(part, to.style, 2 * ACS_1996.bondLength, to.textStyles);
    expect(size(part)).toBeUndefined();
  });

  it('keeps its size on the Canvas, where the caption size is another', () => {
    const src = slide(), part = extractDrawing(src, null);
    fitPasted(part, { ...src.style });
    expect(size(part)).toBeCloseTo(20, 6);
  });

  it('is as large in a picture of the selection as on the slide', () => {
    const doc = slide();
    const all = { atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set(doc.shapes.keys()) };
    expect(drawingSvg(doc, all)).toContain('font-size="20"');
  });
});
