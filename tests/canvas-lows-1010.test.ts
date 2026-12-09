// @vitest-environment jsdom
//
// Batch 1010: Canvas low-severity fixes (Join, Newman, Energy Diagram, highlights, Smart Scheme + buttons,
// scheme moves, radio-group keys). Drawings are built here; the functions of main.ts are taken from its
// source and run with what they use passed in (the pattern of tests/canvas-lows-937.test.ts). Energies and
// unit factors come from outside the code: 1 thermochemical kcal = 4.184 kJ (exact, by definition) and
// 1 eV = 96.485 kJ/mol (CODATA 2018: 96.48533212).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { Doc } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { joinAtoms } from '../src/chem/join';
import { frameMembers } from '../src/editor/frames';
import { plainMeasure } from '../src/chem/reaction';
import { applySchemePlan } from '../src/chem/scheme-layout';
import { applyArrange } from '../src/chem/scheme-arrange';
import { fitArrowToText } from '../src/chem/arrow-text';
import { makeSmart, readSmart, smartMarks } from '../src/chem/smart-scheme';
import { chemRuns } from '../src/text/chemtext';
import { arrowMid } from '../src/objects';
import { askEnergy, convertTypedUnit, energyNumber } from '../src/ui/energy-dialog';
import { askNewman } from '../src/ui/newman-dialog';
import type { EnergyData } from '../src/design/energy';
import { focalAtoms, setFocal, validFocalSpot } from '../src/chem/focal';
import { toMolfile } from '../src/chem/molfile';

const later = (name: string) => import(/* @vite-ignore */ '../src/' + name);

const mainText = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** The text of a top-level function of main.ts, to its closing brace. */
function mainBody(start: string): string {
  const at = mainText.indexOf(start);
  expect(at, start).toBeGreaterThan(-1);
  return mainText.slice(at, mainText.indexOf('\n}\n', at) + 2);
}
/** A function of main.ts made runnable, with what it uses from the rest of the app passed in. */
function runnable<T>(src: string, name: string, deps: Record<string, unknown>): T {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
}

beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  window.requestAnimationFrame = () => 0;
  (globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const d of document.querySelectorAll('dialog')) d.remove();
  document.body.replaceChildren();
});

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

/** Atoms in a row, bonded in a chain, one fragment: returns their ids. */
function chainOf(doc: Doc, n: number, x0 = 0, y = 0): number[] {
  const ids: number[] = [];
  for (let i = 0; i < n; i++) ids.push(doc.addAtom(x0 + i * 14.4, y, 6).id);
  for (let i = 0; i + 1 < n; i++) doc.addBond(ids[i], ids[i + 1], 1);
  return ids;
}
/** Six atoms in a ring. */
function ringOf(doc: Doc, x0: number, y0: number): number[] {
  const ids: number[] = [];
  for (let i = 0; i < 6; i++) ids.push(doc.addAtom(x0 + 14.4 * Math.cos((i * Math.PI) / 3), y0 + 14.4 * Math.sin((i * Math.PI) / 3), 6).id);
  for (let i = 0; i < 6; i++) doc.addBond(ids[i], ids[(i + 1) % 6], 1);
  return ids;
}

describe('Match Focal Points when the drawing changes meanwhile', () => {
  /** matchFocalPoints from main.ts with a fake comparison that runs `meanwhile` while it "works". */
  function setup(meanwhile: (doc: Doc) => void) {
    const doc = new Doc();
    let first: number[] = [], second: number[] = [];
    doc.edit('build', () => {
      first = chainOf(doc, 2, 0, 0);
      second = chainOf(doc, 2, 0, 100);
      setFocal(doc, first);
    });
    const flashes: string[] = [];
    let edits = 0;
    const run = runnable<() => Promise<void>>(mainBody('async function matchFocalPoints('), 'matchFocalPoints', {
      chem: { ready: true, common: async () => { meanwhile(doc); return [[[0, 0], [1, 1]]]; } },
      engineDownText: () => 'engine down', flash: (m: string) => flashes.push(m), WHY: { focalMatch: 'why' },
      editor: { sel: { atoms: new Set<number>() }, changed: () => { edits++; } },
      doc, focalAtoms, focalReference: (d: Doc, own: Set<number>[]) => own[0], toMolfile, validFocalSpot, setFocal,
      sameDrawing: () => ({ left: () => false }),
    });
    return { doc, second, flashes, run, edits: () => edits };
  }

  it('sets the focal point of the other structure when the drawing is as it was', async () => {
    const { doc, second, run, flashes, edits } = setup(() => {});
    await run();
    expect(focalAtoms(doc, second)).toEqual(expect.arrayContaining(second));
    expect(edits()).toBe(1);
    expect(flashes.join(' ')).toMatch(/now shares its focal point/);
  });

  it('does nothing and says so when the drawing was changed while the structures were compared', async () => {
    const { doc, second, run, flashes, edits } = setup((d) => { d.edit('Move', () => d.updateAtom(second0(d), { x: 500 })); });
    await run();
    expect(focalAtoms(doc, second)).toEqual([]);
    expect(edits()).toBe(0);
    expect(flashes.join(' ')).toMatch(/drawing was changed while the structures were compared/);
  });
  const second0 = (d: Doc) => [...d.atoms.keys()][3];
});

describe('Join keeps what names the atom that goes', () => {
  it('a ring fill follows its ring when one of its atoms is joined away', () => {
    const doc = new Doc();
    let ring: number[] = [], chain: number[] = [], fill = 0, other = 0;
    doc.edit('build', () => {
      ring = ringOf(doc, 0, 0);
      chain = chainOf(doc, 10, 100, 100);
      fill = doc.addShape({ kind: 'ring', ring, x1: -14, y1: -14, x2: 14, y2: 14, filled: true }).id;
      const far = ringOf(doc, 300, 300);
      other = doc.addShape({ kind: 'ring', ring: far, x1: 286, y1: 286, x2: 314, y2: 314, filled: true }).id;
    });
    const was = [...doc.shapes.get(other)!.ring!];
    // the ring (6 atoms) is the smaller structure, so its atom is the one that goes
    doc.edit('Join', () => joinAtoms(doc, ring[2], chain[4]));
    const got = doc.shapes.get(fill)!.ring!;
    expect(got).toEqual([ring[0], ring[1], chain[4], ring[3], ring[4], ring[5]]);
    expect(got.every((id) => doc.atoms.has(id))).toBe(true);
    // a ring fill elsewhere is left alone
    expect(doc.shapes.get(other)!.ring).toEqual(was);
  });

  it('a ring fill is left as it is when both joined atoms are on its ring', () => {
    const doc = new Doc();
    let ring: number[] = [], fill = 0;
    doc.edit('build', () => {
      ring = ringOf(doc, 0, 0);
      fill = doc.addShape({ kind: 'ring', ring, x1: -14, y1: -14, x2: 14, y2: 14, filled: true }).id;
    });
    doc.edit('Join', () => joinAtoms(doc, ring[0], ring[3]));
    // (nothing is put in twice: the fill's ring keeps its list, which the refit drops once the ring is no longer one)
    expect(doc.shapes.get(fill)!.ring!.filter((id) => id === ring[0]).length).toBe(1);
  });

  it('a frame round a lone atom still surrounds it, in the structure it was joined onto', () => {
    const doc = new Doc();
    let lone = 0, chain: number[] = [], frame = 0;
    doc.edit('build', () => {
      lone = doc.addAtom(200, 0, 8).id;
      chain = chainOf(doc, 5, 0, 0);
      frame = doc.addShape({ kind: 'rect', x1: 190, y1: -10, x2: 210, y2: 10, frame: { atoms: [lone], captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: true } }).id;
    });
    expect(frameMembers(doc, doc.shapes.get(frame)!.frame!).atoms.size).toBe(1);
    doc.edit('Join', () => joinAtoms(doc, lone, chain[4]));
    const f = doc.shapes.get(frame)!.frame!;
    expect(f.atoms).toEqual([chain[4]]);
    expect(frameMembers(doc, f).atoms.size).toBe(5);
  });

  it('a reaction step that names the joined-away structure by its atom now names the one kept', () => {
    const doc = new Doc();
    let lone = 0, chain: number[] = [], plain = 0, stepped = 0;
    doc.edit('build', () => {
      lone = doc.addAtom(200, 0, 8).id;
      chain = chainOf(doc, 5, 0, 0);
      const cap = doc.addCaption({ x: 100, y: -30, runs: [{ text: 'THF' }], justify: 'center' });
      const look = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;
      stepped = doc.addArrow({ ...look, tail: { x: 80, y: 0 }, head: { x: 140, y: 0 }, step: { reactants: ['a' + lone, 'a' + chain[0]], products: ['c' + cap.id], above: [], below: ['a' + lone], plusses: [], manual: true } }).id;
      plain = doc.addArrow({ ...look, tail: { x: 80, y: 40 }, head: { x: 140, y: 40 } }).id;
    });
    doc.edit('Join', () => joinAtoms(doc, lone, chain[4]));
    const st = doc.arrows.get(stepped)!.step!;
    expect(st.reactants).toEqual(['a' + chain[4], 'a' + chain[0]]);
    expect(st.below).toEqual(['a' + chain[4]]);
    // other things the step names, and an arrow with no roles, are left as they were
    expect(st.products.length).toBe(1);
    expect(st.products[0].startsWith('c')).toBe(true);
    expect(doc.arrows.get(plain)!.step).toBeUndefined();
  });

  it('Join is undone in one step with everything it moved', () => {
    const doc = new Doc();
    let ring: number[] = [], chain: number[] = [], fill = 0;
    doc.edit('build', () => {
      ring = ringOf(doc, 0, 0);
      chain = chainOf(doc, 10, 100, 100);
      fill = doc.addShape({ kind: 'ring', ring, x1: -14, y1: -14, x2: 14, y2: 14, filled: true }).id;
    });
    const before = [...doc.shapes.get(fill)!.ring!];
    doc.edit('Join', () => joinAtoms(doc, ring[2], chain[4]));
    expect(doc.shapes.get(fill)!.ring).not.toEqual(before);
    doc.undo();
    expect(doc.shapes.get(fill)!.ring).toEqual(before);
    expect(doc.atoms.has(ring[2])).toBe(true);
  });
});

describe('Torsional energy chart names from older files', () => {
  const torsion = { a: 0, d: 0 } as never;
  it('an old name is the chart name once the shape is on the drawing', () => {
    const doc = new Doc();
    const old = doc.edit('add', () => doc.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 0, x2: 10, y2: 10, torsion, name: 'Torsional energy diagram' }).id);
    expect(doc.shapes.get(old)!.name).toBe('Torsional energy chart');
    // and a name put back by an update (a file's own settings read after the shape was added)
    const other = doc.edit('add', () => doc.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 0, x2: 10, y2: 10, torsion }).id);
    doc.edit('name', () => doc.updateShape(other, { name: 'Torsional energy diagram' }));
    expect(doc.shapes.get(other)!.name).toBe('Torsional energy chart');
  });
  it('a name the person chose, and other shapes, keep their names', () => {
    const doc = new Doc();
    const mine = doc.edit('add', () => doc.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 0, x2: 10, y2: 10, torsion, name: 'Butane scan' }).id);
    const box = doc.edit('add', () => doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 10, y2: 10, name: 'Torsional energy diagram' }).id);
    expect(doc.shapes.get(mine)!.name).toBe('Butane scan');
    expect(doc.shapes.get(box)!.name).toBe('Torsional energy diagram');
  });
});

describe('Scheme moves carry a shape\'s outline points', () => {
  const outline = [{ x: 100, y: 100 }, { x: 115, y: 90 }, { x: 130, y: 100 }];
  /** A holder shape (an item of a scheme) with outline points, and the plan's reference to it. */
  function holder(doc: Doc): number {
    return doc.addShape({ kind: 'rect', x1: 100, y1: 90, x2: 130, y2: 100, holder: {}, poly: outline.map((p) => ({ ...p })) }).id;
  }
  const expectMoved = (doc: Doc, id: number, dx: number) => {
    const s = doc.shapes.get(id)!;
    expect([s.x1, s.x2]).toEqual([100 + dx, 130 + dx]);
    expect(s.poly).toEqual(outline.map((p) => ({ x: p.x + dx, y: p.y })));
  };

  it('Clean Up Reaction moves them with the box', () => {
    const doc = new Doc();
    const id = doc.edit('build', () => holder(doc));
    doc.edit('x', () => {});
    applySchemePlan(doc, plainMeasure(doc), { shifts: new Map([['s' + id, { x: 30, y: 0 }]]), arrows: new Map(), plusses: [] });
    expectMoved(doc, id, 30);
  });

  it('Arrange Scheme moves them with the box', () => {
    const doc = new Doc();
    const id = doc.edit('build', () => holder(doc));
    applyArrange(doc, plainMeasure(doc), { shifts: new Map([['s' + id, { x: 30, y: 0 }]]), arrows: new Map(), added: [], removed: [] });
    expectMoved(doc, id, 30);
  });

  it('fitting an arrow to its text carries the product shape\'s points along with it', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    let id = 0, arrow = 0;
    doc.edit('build', () => {
      id = holder(doc);
      const cap = doc.addCaption({ x: 60, y: -14, runs: [{ text: 'a long condition written over the arrow, to make it grow' }], justify: 'center' });
      arrow = doc.addArrow({
        headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5,
        tail: { x: 40, y: 95 }, head: { x: 90, y: 95 }, step: { reactants: [], products: ['s' + id], above: ['c' + cap.id], below: [], manual: true },
      }).id;
    });
    doc.edit('fit', () => fitArrowToText(doc, m, doc.arrows.get(arrow)!));
    const s = doc.shapes.get(id)!;
    const dx = s.x1 - 100;
    expect(dx).toBeGreaterThan(1);
    expect(s.poly).toEqual(outline.map((p) => ({ x: p.x + dx, y: p.y })));
  });

  it('a shape with no outline points gets none', () => {
    const doc = new Doc();
    const id = doc.edit('build', () => doc.addShape({ kind: 'rect', x1: 100, y1: 90, x2: 130, y2: 100, holder: {} }).id);
    applyArrange(doc, plainMeasure(doc), { shifts: new Map([['s' + id, { x: 30, y: 0 }]]), arrows: new Map(), added: [], removed: [] });
    expect(doc.shapes.get(id)!.poly).toBeUndefined();
    expect(doc.shapes.get(id)!.x1).toBe(130);
  });
});

describe('Smart Scheme + buttons beside a step', () => {
  const sel = () => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });
  /** Three species in a line, the first step's condition above or below its arrow. */
  function line(where: 'above' | 'below') {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const s = sel();
    let id = 0;
    doc.edit('make', () => {
      const caps = ['ArBr', 'ArAr′', 'ArCHO'].map((t, i) => doc.addCaption({ x: i * 150, y: 0, runs: [{ text: t }], justify: 'center' }));
      for (const c of caps) s.captions.add(c.id);
      const cond = doc.addCaption({ x: 75, y: where === 'above' ? -30 : 30, runs: chemRuns('Pd(PPh3)4'), justify: 'center' });
      s.captions.add(cond.id);
      for (let i = 0; i < 2; i++) {
        const r = doc.addArrow({
          headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5,
          tail: { x: i * 150 + 35, y: 0 }, head: { x: i * 150 + 115, y: 0 },
          step: { reactants: ['c' + caps[i].id], products: ['c' + caps[i + 1].id], above: i === 0 && where === 'above' ? ['c' + cond.id] : [], below: i === 0 && where === 'below' ? ['c' + cond.id] : [], manual: true },
        });
        s.arrows.add(r.id);
      }
      id = makeSmart(doc, m, s)!;
    });
    return { doc, m, id };
  }
  const gap = (doc: Doc, m: ReturnType<typeof plainMeasure>, id: number) => {
    const read = readSmart(doc, m, id)!;
    const p = arrowMid(read.links[0].arrow);
    const add = smartMarks(doc, m, id)!.adds.find((a) => a.after === 0 && !a.lead)!;
    return { dy: add.at.y - p.y, dx: add.at.x - p.x };
  };

  it('goes to the arrow\'s other side when the conditions are on the side it would take, instead of far past them', () => {
    const { doc, m, id } = line('below');
    const L = doc.style.bondLength;
    const g = gap(doc, m, id);
    // (within a bond length of its arrow, above it: the conditions are below)
    expect(Math.abs(g.dy)).toBeLessThan(1.2 * L);
    expect(g.dy).toBeLessThan(0);
    expect(g.dx).toBe(0);
  });

  it('still goes where it always did when the conditions are on the other side', () => {
    const { doc, m, id } = line('above');
    const L = doc.style.bondLength;
    const g = gap(doc, m, id);
    expect(g.dy).toBeGreaterThan(0.5 * L);
    expect(g.dy).toBeLessThan(1.2 * L);
  });
});

describe('Whole-highlight repaint reaches the rest of a highlight that lost an atom', () => {
  /** Two lone atoms far apart with the same highlight (one group); `hl` is its look. */
  function pair(hl: object) {
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('build', () => {
      ids.push(doc.addAtom(0, 0, 6, { highlight: '#ffcc00', hl }).id, doc.addAtom(500, 0, 6, { highlight: '#ffcc00', hl }).id, doc.addAtom(250, 300, 6).id);
    });
    const r = new Renderer(document.createElement('canvas'), document.createElement('canvas'));
    const priv = r as unknown as { wholeHighlights(d: Doc): unknown; dropTiles(d: Doc, rects: { x1: number; x2: number }[]): void };
    // (as painted once: the groups as they were)
    priv.wholeHighlights(doc);
    r.invalidate(doc);
    const spans: { x1: number; x2: number }[] = [];
    vi.spyOn(priv, 'dropTiles').mockImplementation((_d, rects) => { spans.push(...rects); });
    return { doc, r, ids, spans };
  }
  const covers = (spans: { x1: number; x2: number }[], x: number) => spans.some((s) => s.x1 <= x && x <= s.x2);

  it('paints again the area of a gradient highlight when one of its atoms is switched off', () => {
    const { doc, r, ids, spans } = pair({ fill: 'linear' });
    doc.edit('Clear', () => doc.updateAtom(ids[0], { highlight: undefined }));
    r.invalidate(doc);
    // the gradient ran across both atoms, so the one still lit changes too
    expect(covers(spans, 500)).toBe(true);
  });

  it('paints again the area of a gradient highlight when one of its atoms moves to another color', () => {
    const { doc, r, ids, spans } = pair({ fill: 'linear' });
    doc.edit('Recolor', () => doc.updateAtom(ids[0], { highlight: '#33aa33' }));
    r.invalidate(doc);
    expect(covers(spans, 500)).toBe(true);
  });

  it('paints only near the change for a plain highlight, and for a change elsewhere', () => {
    const plain = pair({});
    plain.doc.edit('Clear', () => plain.doc.updateAtom(plain.ids[0], { highlight: undefined }));
    plain.r.invalidate(plain.doc);
    expect(covers(plain.spans, 500)).toBe(false);
    const fx = pair({ fill: 'linear' });
    fx.doc.edit('Move', () => fx.doc.updateAtom(fx.ids[2], { y: 310 }));
    fx.r.invalidate(fx.doc);
    expect(covers(fx.spans, 500)).toBe(false);
  });
});

describe('A charged carbon whose label is being typed', () => {
  it('draws no charge of its own beside the typing box, bare or labelled', () => {
    const doc = new Doc();
    let bare = 0, other = 0;
    doc.edit('Atoms', () => {
      bare = doc.addAtom(100, 100, 6, { charge: 1 }).id;
      other = doc.addAtom(200, 100, 6, { charge: -1 }).id;
      // (bonded, so that each is a bare carbon, not a lone atom drawn with its symbol)
      doc.addBond(bare, doc.addAtom(100, 114, 6).id, 1);
      doc.addBond(other, doc.addAtom(200, 114, 6).id, 1);
    });
    const r = new Renderer(document.createElement('canvas'), document.createElement('canvas'));
    const priv = r as unknown as { drawStructures(...a: unknown[]): boolean; drawCarbonCharge(...a: unknown[]): string };
    const spy = vi.spyOn(priv, 'drawCarbonCharge');
    // (no canvas in the test page: text is measured as five points a character)
    const noop = () => undefined;
    const g = new Proxy({}, {
      get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
        : k === 'getTransform' ? () => new DOMMatrix() : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : noop),
      set: () => true,
    });
    const draw = () => priv.drawStructures(g, doc, { x1: 0, y1: 0, x2: 300, y2: 300 }, [...doc.atoms.values()], [], null);
    r.hiddenLabel = bare;
    draw();
    // the other charged carbon, which is not being typed, still shows its charge
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][2]).toMatchObject({ id: other });
    spy.mockClear();
    r.hiddenLabel = null;
    draw();
    expect(spy).toHaveBeenCalledTimes(2);
  });
});

describe('The Newman window stops only its own work', () => {
  const conf = {
    view: { front: [{ atom: 2, angle: 0, label: 'O', size: 0.6, order: 2 }, { atom: 3, angle: 180, label: 'H', size: 0 }], back: [{ atom: 4, angle: 60, label: 'CH3', size: 1.74 }, { atom: 5, angle: 180, label: 'H', size: 0 }, { atom: 6, angle: 300, label: 'H', size: 0 }], frontAtom: 0, backAtom: 1, dihedral: 60 },
    energy: 0, index: 0,
  };
  const start = { reversed: false, kind: 'newman', source: 'stable', index: 0, turn: 0, method: 'mmff', mark: false, linked: false, ideal: true, wedges: true, rs: false, text: { auto: true } } as never;
  const open = async (list: () => Promise<unknown[]>) => {
    const stops: boolean[] = [];
    const got = askNewman(start, { xtb: false, hasStereo: () => false, list: list as never, drawn: async () => conf as never, paint: () => {}, stop: (running: boolean) => { stops.push(running); } }, false);
    await tick();
    return { dlg: document.querySelector<HTMLDialogElement>('dialog.newman-dialog')!, stops, got };
  };

  it('leaves the shared workers alone when it closes with nothing of its own running', async () => {
    const { dlg, stops, got } = await open(async () => [conf]);
    await tick();
    dlg.querySelector<HTMLButtonElement>('[data-act=cancel]')!.click();
    expect(await got).toBeNull();
    expect(stops).toEqual([false]);
  });

  it('leaves them alone when Insert is pressed with its own search done', async () => {
    const { dlg, stops, got } = await open(async () => [conf]);
    await tick();
    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(await got).not.toBeNull();
    expect(stops).toEqual([false]);
  });

  it('stops them when its own search is still running as it closes', async () => {
    const { dlg, stops, got } = await open(() => new Promise<unknown[]>(() => {}));
    dlg.querySelector<HTMLButtonElement>('[data-act=cancel]')!.click();
    expect(await got).toBeNull();
    expect(stops).toEqual([true]);
  });
});

describe('Energy Diagram window values with their own units', () => {
  const diagram = (unit: string, labels: string[] = ['SM', 'TS', 'P']): EnergyData => ({
    quantity: 'ΔG', unit, style: 'levels', values: true, digits: 1, axis: true, barrier: false, w: 300, h: 180,
    paths: [{ name: 'R1', color: '#000000', points: labels.map((label, i) => ({ label, g: i === 1 ? 10 : -i })) }],
  });
  const openDialog = () => [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
  const submit = (d: HTMLDialogElement) => d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));

  it('turns a value typed with another unit into the new unit instead of blanking it', async () => {
    const got = askEnergy(diagram('kJ/mol'), { w: 300, h: 180 });
    await tick();
    const d = openDialog();
    const cell = d.querySelector<HTMLInputElement>('input[data-g="0"][data-g]')!;
    const cells = [...d.querySelectorAll<HTMLInputElement>('.energy-table tbody input[data-g="0"]')];
    cells[1].value = '52 kJ/mol';
    cells[1].dispatchEvent(new Event('input', { bubbles: true }));
    const unit = d.querySelector<HTMLSelectElement>('select[name=unit]')!;
    unit.value = 'kcal/mol';
    unit.dispatchEvent(new Event('change', { bubbles: true }));
    expect(cell).toBeTruthy();
    submit(d);
    const pts = (await got)!.paths[0].points;
    // 52 kJ/mol = 52 / 4.184 = 12.428 kcal/mol (the thermochemical calorie is 4.184 J)
    expect(pts[1].g).toBeCloseTo(12.428, 2);
    // values typed with no unit are kept as entered
    expect(pts[0].g).toBe(0);
    expect(pts[2].g).toBe(-2);
  });

  it('converts between the three units', () => {
    expect(convertTypedUnit('52 kJ/mol', 'kcal/mol')).toBe('12.428');
    expect(convertTypedUnit('−4.184 kJ mol⁻¹', 'kcal/mol')).toBe('-1');
    expect(convertTypedUnit('1 eV', 'kJ/mol')).toBe('96.485');
    expect(convertTypedUnit('1 kcal/mol', 'kJ/mol')).toBe('4.184');
  });

  it('leaves alone a value with no unit, one in the unit already wanted, and what is no number', () => {
    expect(convertTypedUnit('12.5', 'kcal/mol')).toBeNull();
    expect(convertTypedUnit('12.5 kcal/mol', 'kcal/mol')).toBeNull();
    expect(convertTypedUnit('kJ/mol', 'kcal/mol')).toBeNull();
    expect(convertTypedUnit('abc kJ/mol', 'kcal/mol')).toBeNull();
    expect(convertTypedUnit('', 'kcal/mol')).toBeNull();
  });

  it('reads a value in brackets, as a table gives one, as its number', () => {
    expect(energyNumber('(12.5)')).toBe(12.5);
    expect(energyNumber('(−3.1)')).toBe(-3.1);
    expect(energyNumber('(12.5 kcal/mol)')).toBe(12.5);
    expect(energyNumber('(12.5 kJ/mol)', 'kcal/mol')).toBeNull();
    for (const t of ['(12.5', '12.5)', '()', '((12.5))', '(a)']) expect(energyNumber(t)).toBeNull();
  });
});

describe('The Transition State button in the Energy Diagram window', () => {
  const diagram = (labels: string[]): EnergyData => ({
    quantity: 'ΔG', unit: 'kcal/mol', style: 'levels', values: true, digits: 1, axis: true, barrier: false, w: 300, h: 180,
    paths: [{ name: 'R1', color: '#000000', points: labels.map((label, i) => ({ label, g: i === 1 ? 10 : -i })) }],
  });
  const press = async (label: string, times = 1) => {
    const got = askEnergy(diagram(['SM', label, 'P']), { w: 300, h: 180 });
    await tick();
    const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
    d.querySelectorAll<HTMLElement>('.energy-table tbody [data-l]')[1].dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    for (let i = 0; i < times; i++) d.querySelector<HTMLButtonElement>('[data-act=ddagger]')!.click();
    const pressed = d.querySelector('[data-act=ddagger]')!.getAttribute('aria-pressed');
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    return { label: (await got)!.paths[0].points[1].label, pressed };
  };

  it('takes out the mark and keeps a ‡ inside a name', async () => {
    expect(await press('TS‡')).toEqual({ label: 'TS', pressed: 'false' });
    expect(await press('TS‡ (syn)')).toEqual({ label: 'TS (syn)', pressed: 'false' });
    // a ‡ between two letters is part of the name, not a mark: the button adds one, then takes only that off
    expect(await press('a‡b')).toEqual({ label: 'a‡b‡', pressed: 'true' });
    expect(await press('a‡b', 2)).toEqual({ label: 'a‡b', pressed: 'false' });
  });

  it('takes out every mark when there are several', async () => {
    expect((await press('TS‡ (syn)‡')).label).toBe('TS (syn)');
  });

  it('adds a mark where there is none', async () => {
    expect((await press('Int')).label).toBe('Int‡');
  });
});

describe('Spin buttons in the diagram pane have one tab stop and arrow keys', () => {
  async function mount() {
    const { ACS_1996 } = await import('../src/style');
    const { POINTS } = await import('../src/editor/arrange');
    const { newDSplitPlate, putPlate } = await later('design/plates');
    const { DiagramPane } = await later('ui/diagram-pane');
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    let id = 0;
    doc.edit('Put', () => { id = putPlate(doc, POINTS, newDSplitPlate(ACS_1996.bondLength), { x: 100, y: 100 }); });
    const pane = new DiagramPane({
      doc: () => doc, shown: () => true, selected: () => id, screenRect: (r: unknown) => r, area: () => ({ x1: 0, y1: 0, x2: 900, y2: 700 }),
      edit: () => {}, editDiagramStructure: () => {}, restyleEnergy: () => {}, restyleNewman: () => {}, restyleDiagram: () => {},
      restylePlate: (target: number, patch: object) => {
        const cur = doc.shapes.get(target)?.plate;
        if (cur) doc.edit('Restyle Plate', () => { putPlate(doc, POINTS, { ...cur, ...patch }, { x: 100, y: 100 }, target); });
      },
    });
    pane.refresh();
    return { doc, id, pane };
  }
  const buttons = (pane: { el: HTMLElement }) => [...pane.el.querySelectorAll<HTMLButtonElement>('button[data-spin]')];
  const key = (b: HTMLElement, k: string) => b.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

  it('takes Tab at the chosen button only, and an arrow key chooses and focuses the other', async () => {
    const { doc, id, pane } = await mount();
    document.body.append(pane.el);
    const [high, low] = buttons(pane);
    expect(high.dataset.spin).toBe('high');
    expect(low.dataset.spin).toBe('low');
    const stops = () => buttons(pane).filter((b) => b.tabIndex === 0).map((b) => b.dataset.spin);
    expect(stops().length).toBe(1);
    const first = buttons(pane).find((b) => b.getAttribute('aria-checked') === 'true')!;
    expect(stops()).toEqual([first.dataset.spin]);
    const from = first.dataset.spin as 'low' | 'high', to = from === 'high' ? 'low' : 'high';
    key(first, 'ArrowRight');
    pane.refresh();
    expect(doc.shapes.get(id)!.plate!.mo!.dsplit!.spin).toBe(to);
    const now = buttons(pane).find((b) => b.getAttribute('aria-checked') === 'true')!;
    expect(now.dataset.spin).toBe(to);
    expect(stops()).toEqual([to]);
    // and back with the other arrow
    key(now, 'ArrowLeft');
    pane.refresh();
    expect(doc.shapes.get(id)!.plate!.mo!.dsplit!.spin).toBe(from);
  });

  it('ignores other keys', async () => {
    const { doc, id, pane } = await mount();
    const was = doc.shapes.get(id)!.plate!.mo!.dsplit!.spin;
    key(buttons(pane)[0], 'a');
    key(buttons(pane)[0], 'Tab');
    expect(doc.shapes.get(id)!.plate!.mo!.dsplit!.spin).toBe(was);
  });
});

describe('The shared radio-group keys', () => {
  async function group(n: number, disabled: number[] = []) {
    const { radioArrowKeys, rovingTabStop } = await later('ui/radio-keys');
    const g = document.createElement('div');
    const bs = Array.from({ length: n }, (_, i) => { const b = document.createElement('button'); b.disabled = disabled.includes(i); b.dataset.i = String(i); return b; });
    g.append(...bs);
    document.body.append(g);
    const chosen: number[] = [];
    for (const b of bs) b.addEventListener('click', () => chosen.push(Number(b.dataset.i)));
    radioArrowKeys(g, () => bs);
    return { bs, chosen, rovingTabStop };
  }
  const key = (b: HTMLElement, k: string, o: KeyboardEventInit = {}) => b.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }));

  it('moves on, wraps round and skips a button that cannot be used', async () => {
    const { bs, chosen } = await group(4, [2]);
    key(bs[1], 'ArrowRight');
    expect(chosen).toEqual([3]);
    key(bs[3], 'ArrowDown');
    expect(chosen).toEqual([3, 0]);
    key(bs[0], 'ArrowLeft');
    expect(chosen).toEqual([3, 0, 3]);
    key(bs[3], 'ArrowUp');
    expect(chosen).toEqual([3, 0, 3, 1]);
    expect(document.activeElement).toBe(bs[1]);
  });

  it('does nothing with a modifier key, another key, or when no other button can be used', async () => {
    const { bs, chosen } = await group(2, [1]);
    key(bs[0], 'ArrowRight');
    key(bs[0], 'ArrowRight', { ctrlKey: true });
    key(bs[0], 'Enter');
    expect(chosen).toEqual([]);
  });

  it('gives the tab stop to the current button, or the first usable one when there is none', async () => {
    const { bs, rovingTabStop } = await group(3, [0]);
    rovingTabStop(bs, bs[2]);
    expect(bs.map((b) => b.tabIndex)).toEqual([-1, -1, 0]);
    rovingTabStop(bs, undefined);
    expect(bs.map((b) => b.tabIndex)).toEqual([-1, 0, -1]);
    rovingTabStop(bs, bs[0]);
    expect(bs.map((b) => b.tabIndex)).toEqual([-1, 0, -1]);
  });
});
