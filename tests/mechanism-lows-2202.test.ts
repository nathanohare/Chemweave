// @vitest-environment jsdom
//
// Coordinators #2202: small faults of curved arrows and what is drawn beside them. Every drawing is built here.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { removableHydrogens } from '../src/chem/hydrogens';
import { pairDirs } from '../src/chem/lone-pairs';
import { SMALL_HEAD, cleanUpArrow, pushArrow, pushPins } from '../src/chem/mechanism';
import { plainMeasure } from '../src/chem/reaction';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';

const noop = () => undefined;
const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : noop), set: () => true });
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
window.requestAnimationFrame = () => 0;

const LOOK = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false } as const;

describe('Hiding hydrogens', () => {
  it('keeps one that a curved arrow drawn free of the structure starts or ends on', () => {
    const doc = new Doc(), L = doc.style.bondLength;
    let c = 0, h1 = 0, h2 = 0;
    doc.edit('Draw', () => {
      c = doc.addAtom(100, 100, 6).id; h1 = doc.addAtom(100 + L, 100, 1).id; h2 = doc.addAtom(100, 100 - L, 1).id;
      doc.addBond(c, h1, 1); doc.addBond(c, h2, 1); doc.addBond(c, doc.addAtom(100 - L, 100, 6).id, 1);
    });
    expect(removableHydrogens(doc, [c]).sort()).toEqual([h1, h2].sort());
    let arrow = 0;
    doc.edit('Arrow', () => { arrow = doc.addArrow({ ...LOOK, tail: { x: 100 + 3 * L, y: 100 }, head: { x: 100 + 1.1 * L, y: 100 }, sweep: 1 }).id; });
    expect(removableHydrogens(doc, [c])).toEqual([h2]);
    // (from the middle of the other's bond)
    doc.edit('Move', () => doc.updateArrow(arrow, { head: { x: 100, y: 100 - 0.6 * L } }));
    expect(removableHydrogens(doc, [c])).toEqual([h1]);
    // (a straight reaction arrow there holds nothing)
    doc.edit('Straight', () => doc.updateArrow(arrow, { sweep: 0 }));
    expect(removableHydrogens(doc, [c]).length).toBe(2);
  });
});

describe('Lone pairs beside a hidden diagram', () => {
  it('are not pushed aside by its text', () => {
    const place = (hidden: boolean, text: boolean) => {
      const doc = new Doc(), L = doc.style.bondLength;
      let o = 0;
      doc.edit('Draw', () => {
        o = doc.addAtom(100, 100, 8).id;
        doc.addBond(doc.addAtom(100, 100 + L, 6).id, o, 1);
        if (!text) return;
        const c = doc.addCaption({ x: 100, y: 100 - 0.55 * L, runs: [{ text: 'TS' }], justify: 'center' }).id;
        doc.addShape({ kind: 'rect', x1: 60, y1: 60, x2: 140, y2: 98, ...(hidden ? { hidden: true } : {}), energy: {}, frame: { atoms: [], captions: [c], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never);
      });
      return pairDirs(doc, plainMeasure(doc), o, 2).map((d) => [d.x.toFixed(3), d.y.toFixed(3)]);
    };
    expect(place(false, true)).not.toEqual(place(false, false));
    expect(place(true, true)).toEqual(place(true, false));
  });
});

describe('The head of a curved arrow', () => {
  const ion = () => {
    const doc = new Doc(), L = doc.style.bondLength;
    doc.edit('Draw', () => { delete doc.style.arrowHeadLength; doc.addAtom(100, 100, 8, { charge: -1 }); const c = doc.addAtom(100 + 1.3 * L, 100, 6).id; for (const [x, y] of [[1.8, 0.87], [1.8, -0.87], [2.3, 0]]) doc.addBond(c, doc.addAtom(100 + x * L, 100 + y * L, 6).id, 1); });
    return { doc };
  };
  it('is judged at the size the arrow is drawn with', () => {
    // (from a C=C onto one of its own carbons: a short arrow, a U made taller where a bigger head would hide its line)
    const doc = new Doc(), L = doc.style.bondLength;
    let a = 0, bond = 0;
    doc.edit('Draw', () => {
      delete doc.style.arrowHeadLength;
      a = doc.addAtom(100, 100, 6).id; const b = doc.addAtom(100 + L, 100, 6).id;
      bond = doc.addBond(a, b, 2).id;
      doc.addBond(a, doc.addAtom(100 - L / 2, 100 + 0.87 * L, 6).id, 1); doc.addBond(b, doc.addAtom(100 + 1.5 * L, 100 - 0.87 * L, 6).id, 1);
    });
    const m = plainMeasure(doc), at = (lineWidth?: number) => pushArrow(doc, m, { kind: 'bond', id: bond }, { kind: 'atom', id: a }, { lineWidth })!;
    const shape = (p: NonNullable<ReturnType<typeof at>>) => [p.tail, p.head, p.sweep, p.bez];
    // (the drawing's width is what counts where none is given)
    expect(shape(at(doc.style.lineWidth))).toEqual(shape(at()));
    const thick = at(3 * doc.style.lineWidth);
    expect(shape(thick)).not.toEqual(shape(at()));
    const r = { ...LOOK, tail: thick.tail, head: thick.head, sweep: thick.sweep, bez: thick.bez, pin: pushPins(doc, thick), lineWidth: 3 * doc.style.lineWidth };
    expect(shape(cleanUpArrow(doc, m, r)!)).toEqual(shape(thick));
  });
  it('of the drawing\'s own size becomes the small one in a tight loop, whatever the arrow tool is set to now', () => {
    const { doc } = ion(), scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay); document.body.append(host);
    const ed = new Editor(doc, new Renderer(scene, overlay), host) as unknown as { arrowLook: object; pushPatch(r: object, p: object): { headLength?: number } };
    Object.defineProperty(ed, 'arrowLook', { value: { headLength: 25, headWidth: 9 } });
    const lw = doc.style.lineWidth, r = { ...LOOK, tail: { x: 0, y: 0 }, head: { x: 9, y: 0 }, sweep: 1, headLength: 10 * lw, headWidth: 2.5 * lw, lineWidth: lw };
    const push = { tail: r.tail, head: r.head, sweep: 1, small: true };
    expect(ed.pushPatch(r, push).headLength).toBeCloseTo(lw * SMALL_HEAD.length, 6);
    // (one sized by hand stays)
    expect(ed.pushPatch({ ...r, headLength: 14 * lw }, push).headLength).toBeUndefined();
  });
});
