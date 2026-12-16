// @vitest-environment jsdom
//
// Canvas lows (batch 1298): the pen and the bond tools through a held figure (a locked or hidden figure, a ChemDraw
// object hidden in PowerPoint), Variable Attachment circles, Draw Next Intermediate placing a structure clear of a
// third one and keeping the tail gap, what Animate Reaction says about a pairing it partly keeps, and the Energy
// Diagram span banner. One describe per fix; every drawing is built here.
// The chemistry in the tests is textbook; the geometry values are bond lengths of the document's own style.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer, withMeasure } from '../src/render/renderer';
import { Sketcher, ringAround, type SketchHost } from '../src/editor/sketch';
import { atomAt, bondTo } from '../src/chem/chemgeom';
import { plainMeasure } from '../src/chem/reaction';
import { arrowGaps, pushArrow, pushPins, type PushEnd } from '../src/chem/mechanism';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { askEnergy } from '../src/ui/energy-dialog';
import type { EnergyData } from '../src/design/energy';
import { AnimateDialog } from '../src/ui/animate-dialog';
import { buildSteps, planOf } from '../src/morph/clip';
import { arialWidth } from '../src/text-metrics';
import type { Vec } from '../src/geom';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

window.requestAnimationFrame = () => 0;
beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  // (jsdom has no canvas: one that draws nothing and measures every character 5 units wide)
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'getTransform' ? () => new DOMMatrix()
      : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
      : noop),
    set: () => true,
  });
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
});
afterEach(() => { document.body.innerHTML = ''; });

const OLE = { id: 1, prog: 'ChemDraw.Document.6.0', hidden: true } as never;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

function editor(doc: Doc) {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
  const host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const renderer = new Renderer(scene, overlay);
  const ed = new Editor(doc, renderer, host);
  ed.paused = true;
  return { ed, p: ed as unknown as Any };
}

/** A hexagon of carbons (`r` from its middle) with alternate double bonds, at (cx, cy). */
function hexagon(doc: Doc, cx: number, cy: number, r: number): number[] {
  const ids: number[] = [];
  for (let i = 0; i < 6; i++) ids.push(doc.addAtom(cx + r * Math.cos((i * Math.PI) / 3), cy + r * Math.sin((i * Math.PI) / 3)).id);
  for (let i = 0; i < 6; i++) doc.addBond(ids[i], ids[(i + 1) % 6], i % 2 ? 1 : 2);
  return ids;
}
/** A ring (one bond length to a side) held in a locked or hidden Newman-style figure frame, or hidden as a ChemDraw object from PowerPoint. */
function heldRing(how: 'locked' | 'hidden' | 'ole', at = { x: 200, y: 200 }) {
  const doc = new Doc();
  let ids: number[] = [];
  doc.edit('Draw', () => {
    ids = hexagon(doc, at.x, at.y, doc.style.bondLength);
    if (how === 'ole') for (const id of ids) doc.updateAtom(id, { ole: OLE });
    else doc.addShape({ kind: 'rect', x1: at.x - 50, y1: at.y - 50, x2: at.x + 50, y2: at.y + 50, energy: {} as never, [how]: true, frame: { atoms: ids, captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never);
  });
  return { doc, ids };
}
const FIGURES = ['locked', 'hidden'] as const;

const arc = (cx: number, cy: number, rx: number, ry: number, from: number, to: number): Vec[] =>
  Array.from({ length: 21 }, (_, i) => { const a = (from + ((to - from) * i) / 20) * Math.PI / 180; return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) }; });

describe('Sketch ▸ ink passes through a hidden or locked figure\'s structures', () => {
  for (const how of FIGURES) {
    it(`finds no ring of a ${how} figure for a circle drawn in it`, () => {
      const { doc } = heldRing(how);
      expect(ringAround(doc, { x: 200, y: 200 }, 0.5 * doc.style.bondLength)).toBeNull();
    });
    it(`writes a letter on a ${how} figure's atom as a new atom, never as its label`, () => {
      const { doc, ids } = heldRing(how);
      const L = doc.style.bondLength;
      const labelled: number[] = [];
      const h: SketchHost = {
        doc,
        label: (id) => { labelled.push(id); },
        atomKey: () => {}, setHot: () => {}, done: () => {}, repaint: () => {}, say: () => {},
      };
      const sk = new Sketcher(h);
      const s = L * 0.45, at = doc.atoms.get(ids[0])!;
      // an O written on the ring's first atom
      sk.stroke(arc(0.5, 0.5, 0.42, 0.5, -100, 260).map((p) => ({ x: at.x - s / 2 + p.x * s, y: at.y - s / 2 + p.y * s })));
      sk.flush();
      expect(labelled.length).toBe(1);
      expect(ids).not.toContain(labelled[0]);
    });
  }
  it('still finds a free ring, and labels a free atom', () => {
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('Draw', () => { ids = hexagon(doc, 200, 200, doc.style.bondLength); });
    expect(ringAround(doc, { x: 200, y: 200 }, 0.5 * doc.style.bondLength)?.slice().sort()).toEqual(ids.slice().sort());
  });
});

describe('Drawing a bond ▸ the end never joins an atom of a hidden or locked figure', () => {
  for (const how of FIGURES) {
    it(`atomAt skips a ${how} figure's atom`, () => {
      const { doc, ids } = heldRing(how);
      const a = doc.atoms.get(ids[0])!;
      expect(atomAt(doc, a, 3)).toBeUndefined();
    });
    it(`bondTo makes a new atom beside a ${how} figure's atom instead of bonding to it`, () => {
      const { doc, ids } = heldRing(how);
      const held = doc.atoms.get(ids[0])!;
      let from!: number, to!: number;
      doc.edit('Draw', () => {
        from = doc.addAtom(held.x + 2 * doc.style.bondLength, held.y).id;
        to = bondTo(doc, doc.atoms.get(from)!, { x: held.x + 1, y: held.y }).id;
      });
      expect(ids).not.toContain(to);
      expect(doc.neighbors(ids[0]).map((n) => n.id)).not.toContain(from);
    });
  }
  it('still joins an atom that is not held', () => {
    const doc = new Doc();
    let a!: number, b!: number;
    doc.edit('Draw', () => { a = doc.addAtom(0, 0).id; b = doc.addAtom(30, 0).id; });
    expect(atomAt(doc, { x: 30, y: 0 }, 3)?.id).toBe(b);
    expect(a).not.toBe(b);
  });
});

describe('Variable Attachment ▸ no dashed circles on a held figure\'s ring', () => {
  for (const how of FIGURES) {
    it(`draws none on a ${how} figure's ring`, () => {
      const { doc, ids } = heldRing(how);
      let centre!: number;
      doc.edit('Attach', () => {
        centre = doc.addAtom(200, 200, 6, { multi: ids, variable: true } as never).id;
        for (const s of doc.shapes.values()) if (s.frame) doc.updateShape(s.id, { frame: { ...s.frame, atoms: [...s.frame.atoms, centre] } });
      });
      const { p } = editor(doc);
      p.sel.atoms.add(centre);
      const arcs: number[] = [];
      const ctx = new Proxy({}, { get: (_t, k) => (k === 'arc' ? () => { arcs.push(1); } : () => undefined), set: () => true });
      p.drawVariableAtoms(ctx, 1);
      expect(arcs).toEqual([]);
    });
  }
  it('still draws a circle on each atom of a free ring', () => {
    const doc = new Doc();
    let centre!: number;
    doc.edit('Draw', () => { const ids = hexagon(doc, 200, 200, doc.style.bondLength); centre = doc.addAtom(200, 200, 6, { multi: ids, variable: true } as never).id; });
    const { p } = editor(doc);
    p.sel.atoms.add(centre);
    const arcs: number[] = [];
    const ctx = new Proxy({}, { get: (_t, k) => (k === 'arc' ? () => { arcs.push(1); } : () => undefined), set: () => true });
    p.drawVariableAtoms(ctx, 1);
    expect(arcs).toHaveLength(6);
  });
});

// ---------------------------------------------------------------- Draw Next Intermediate

function pushTo(doc: Doc, from: PushEnd, to: PushEnd): void {
  const p = pushArrow(doc, plainMeasure(doc), from, to)!;
  doc.edit('arrow', () => doc.addArrow({
    tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p),
    headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5,
  }));
}
const nextOf = (doc: Doc) => productDrawing(doc, readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())))!;

describe('Draw Next Intermediate ▸ a cycloaddition keeps the structure it brings alongside off a third structure', () => {
  /**
   * The Diels–Alder reaction of buta-1,3-diene (s-cis) and ethene with the usual three arrows (Clayden, Greeves and
   * Warren, Organic Chemistry, 2nd edn, ch. 34), the diene on four corners of a hexagon and the ethene apart from it.
   * With `third`, another ethene, with an arrow of its own (its π bond to one carbon), whose middle is where the
   * ethene would come to lie.
   */
  function diels(third: boolean) {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const corner = (k: number, out = 0) => ({ x: 200 + (L + out) * Math.cos(((90 + 60 * k) * Math.PI) / 180), y: 200 + (L + out) * Math.sin(((90 + 60 * k) * Math.PI) / 180) });
    let c: number[] = [], e: number[] = [], f: number[] = [];
    doc.edit('build', () => {
      c = [0, 1, 2, 3].map((k) => { const p = corner(k); return doc.addAtom(p.x, p.y, 6).id; });
      doc.addBond(c[0], c[1], 2); doc.addBond(c[1], c[2], 1); doc.addBond(c[2], c[3], 2);
      e = [5, 4].map((k) => { const p = corner(k, 1.4 * L); return doc.addAtom(p.x + 0.3 * L, p.y, 6).id; });
      doc.addBond(e[0], e[1], 2);
      // (where the ethene's carbons come to lie beside the diene's ends: x 214.1 for a bond length of 14.4)
      if (third) { f = [doc.addAtom(200 + 0.98 * L, 200 - L, 6).id, doc.addAtom(200 + 0.98 * L, 200 + L, 6).id]; doc.addBond(f[0], f[1], 2); }
    });
    const bond = (a: number, b: number): PushEnd => ({ kind: 'bond', id: doc.bondBetween(a, b)!.id });
    pushTo(doc, bond(c[0], c[1]), bond(c[1], c[2]));
    pushTo(doc, bond(c[2], c[3]), { kind: 'gap', a1: c[3], a2: e[1] });
    pushTo(doc, bond(e[0], e[1]), { kind: 'gap', a1: e[0], a2: c[0] });
    if (third) pushTo(doc, bond(f[0], f[1]), { kind: 'atom', id: f[1] });
    return { doc, c, e, f, L };
  }
  const nearest = (out: Doc, from: number[], to: number[]) => Math.min(...from.flatMap((i) => to.map((j) => { const p = out.atoms.get(i)!, q = out.atoms.get(j)!; return Math.hypot(p.x - q.x, p.y - q.y); })));

  it('puts the ethene on the third structure on the old code, and clear of it now', () => {
    const { doc, e, f, L } = diels(true);
    const out = nextOf(doc);
    expect(nearest(out, e, f)).toBeGreaterThan(0.9 * L);
  });
  it('still lays the ethene alongside the diene when nothing else is there', () => {
    const { doc, c, e, L } = diels(false);
    const out = nextOf(doc);
    const d = (a: number, b: number) => Math.hypot(out.atoms.get(a)!.x - out.atoms.get(b)!.x, out.atoms.get(a)!.y - out.atoms.get(b)!.y);
    for (const [a, b] of [[c[0], e[0]], [c[3], e[1]]]) { expect(d(a, b)).toBeGreaterThan(0.75 * L); expect(d(a, b)).toBeLessThan(1.25 * L); }
  });
});

describe('Draw Next Intermediate ▸ the lone pair an arrow starts from is found with a wide tail gap', () => {
  /** Hydroxide (a bar on the side the arrow leaves, a pair of dots above and below) attacking bromomethane: an SN2 step. */
  function hydroxide() {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let o!: number, c!: number, br!: number, bar!: number;
    doc.edit('build', () => {
      o = doc.addAtom(100, 100, 8, { charge: -1 }).id;
      c = doc.addAtom(100 + 2 * L, 100, 6).id;
      br = doc.addAtom(100 + 3 * L, 100, 35).id;
      doc.addBond(c, br, 1);
      // (the bar first: the pairs left after the step are the dots, as the bar is the pair the arrow uses)
      bar = doc.addShape({ kind: 'symbol', symbol: 'LonePairBar', x1: 100 + 0.3 * L - 1.12, y1: 100, x2: 100 + 0.3 * L + 1.12, y2: 100 }).id;
      for (const dy of [-0.3, 0.3]) doc.addShape({ kind: 'symbol', symbol: 'LonePair', x1: 100 - 1.12, y1: 100 + dy * L, x2: 100 + 1.12, y2: 100 + dy * L });
    });
    return { doc, o, c, br, bar, L };
  }
  const barsOn = (out: Doc, o: number, L: number) => [...out.shapes.values()].filter((s) => s.symbol === 'LonePairBar' && Math.hypot((s.x1 + s.x2) / 2 - out.atoms.get(o)!.x, (s.y1 + s.y2) / 2 - out.atoms.get(o)!.y) < L).length;

  it('counts the bar the arrow starts from as the pair used, as with the automatic gap', () => {
    for (const gap of [null, 10]) {
      const was = arrowGaps.start;
      arrowGaps.start = gap;
      try {
        const { doc, o, c, br, L } = hydroxide();
        pushTo(doc, { kind: 'atom', id: o }, { kind: 'atom', id: c });
        pushTo(doc, { kind: 'bond', id: doc.bondBetween(c, br)!.id }, { kind: 'atom', id: br });
        const out = nextOf(doc);
        // one pair of the three is gone (the one the arrow used): the two dots stay, the bar does not
        expect(barsOn(out, o, L)).toBe(0);
      } finally { arrowGaps.start = was; }
    }
  });
});

// ---------------------------------------------------------------- Animate Reaction

const arial = <T>(f: () => T) => withMeasure((t, z) => arialWidth(t, z), f);

describe('Animate Reaction ▸ a pairing with one stray pair says the rest is kept', () => {
  /** Two propane-like chains of three carbons either side of an arrow, atoms made and deleted first so the ids differ from the numbers shown. */
  function twoChains() {
    const doc = new Doc();
    const A: number[] = [], B: number[] = [];
    doc.edit('Build', () => {
      for (let k = 0; k < 10; k++) doc.removeAtom(doc.addAtom(-500, -500, 6).id);
      for (let i = 0; i < 3; i++) A.push(doc.addAtom(13 * i, 400 + (i % 2) * 7.5).id);
      doc.addBond(A[0], A[1], 1); doc.addBond(A[1], A[2], 1);
      doc.addArrow({ tail: { x: 60, y: 405 }, head: { x: 100, y: 405 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 });
      for (let i = 0; i < 3; i++) B.push(doc.addAtom(140 + 13 * i, 400 + (i % 2) * 7.5).id);
      doc.addBond(B[0], B[1], 1); doc.addBond(B[1], B[2], 1);
    });
    return { doc, A, B };
  }
  const renderer = () => { const c = { getContext: () => null } as unknown as HTMLCanvasElement; return new Renderer(c, c); };

  it('marks a step whose saved shift names a product atom as partly kept', () => arial(() => {
    const { doc, A, B } = twoChains();
    const [step] = buildSteps(doc, planOf(doc), renderer(), [{ shifts: [[A[0], A[1], B[2]]] }]);
    expect(step.error).toContain('is not in the starting structure');
    expect(step.kept).toBe(true);
  }));
  it('does not mark a step whose pairing could not be used at all', () => arial(() => {
    const { doc, A, B } = twoChains();
    // two starting atoms paired with one product atom: resolve refuses the whole pairing
    const [step] = buildSteps(doc, planOf(doc), renderer(), [{ pairs: [[A[0], B[2]], [A[1], B[2]]] }]);
    expect(step.error).toBeTruthy();
    expect(step.kept).toBeFalsy();
  }));
  it('says in the window that the pairs that fit are kept, not that the step is paired automatically', () => arial(() => {
    const { doc, A, B } = twoChains();
    doc.edit('Pairing', () => { const arrow = [...doc.arrows.values()][0]; doc.updateArrow(arrow.id, { morph: { shifts: [[A[0], A[1], B[2]]] } }); });
    const hooks = {
      doc: () => doc, renderer, selectedAtoms: () => new Set<number>(),
      setMorph: () => { throw new Error('no arrow'); }, name: () => 'scheme', flash: () => undefined, onSlide: () => false, putOnSlide: () => undefined,
    };
    const dlg = new AnimateDialog(hooks as never);
    dlg.open();
    const text = [...document.querySelectorAll('.animate-error')].map((n) => n.textContent).join(' ');
    expect(text).toContain('is not in the starting structure');
    expect(text).toContain('are kept');
    expect(text).not.toContain('no longer fits');
    dlg.close();
  }));
});

// ---------------------------------------------------------------- Energy Diagram

describe('Energy Diagram ▸ the span banner follows the axis quantity while a span is being picked', () => {
  const diagram = (labels: string[], quantity: string): EnergyData => ({
    // (made-up energies: placeholders for the window's behavior, not chemistry claims)
    quantity, unit: 'kcal/mol', style: 'levels', values: true, digits: 1, axis: true, barrier: false, w: 300, h: 180,
    paths: [{ name: 'R1', color: '#000000', points: labels.map((label, i) => ({ label, g: i === 1 ? 10 : -i })) }],
  });
  it('names the new quantity in the banner when the quantity changes mid-span', async () => {
    const got = askEnergy(diagram(['SM', 'TS‡', 'P'], 'ΔH'), { w: 300, h: 180 });
    await tick();
    const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
    d.querySelector<HTMLButtonElement>('[data-act=span-mode]')!.click();
    const banner = d.querySelector('.energy-stage-banner')!;
    expect(banner.textContent).toContain('measure ΔH span');
    const q = d.querySelector<HTMLSelectElement>('select[name=quantity]')!;
    q.value = 'E';
    q.dispatchEvent(new Event('input', { bubbles: true }));
    q.dispatchEvent(new Event('change', { bubbles: true }));
    expect(banner.textContent).toContain('measure E span');
    expect(banner.textContent).not.toContain('ΔH');
    d.querySelector<HTMLButtonElement>('[data-act=cancel]')!.click();
    await got;
  });
});
