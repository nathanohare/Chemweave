// @vitest-environment jsdom
//
// Coordinators batch #1392: hidden and locked objects, picking, Copy and Cut on the Canvas. Every
// drawing is built here.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { Doc, type MorphStep } from '../src/model';
import { Editor } from '../src/editor/editor';
import type { Selection } from '../src/editor/arrange';
import { LOCKED_WHY, WHY } from '../src/editor/can-run';
import { Renderer, withMeasure } from '../src/render/renderer';
import { freeRing } from '../src/chem/chemgeom';
import { ringAround } from '../src/chem/hapto';
import { fillRings } from '../src/chem/ring-fill';
import { focalAtoms, focalReference, focalTarget, largestRing, setFocal, tidyFocal, validFocalSpot } from '../src/chem/focal';
import { groupedIonFragments, groupedIons } from '../src/chem/species';
import { factIndexOfSets } from '../src/cli/ops';
import { addChiralFlag, isChiralFlag } from '../src/chem/chiral-flag';
import { emptyTable } from '../src/table';
import { copyDrawing, extractDrawing, insertDrawing, pasteDrawing, soleTable } from '../src/io/clipboard';
import { addMolfile, drawingSpecies, queryNoteText, type QueryCounts } from '../src/io/chem-formats';
import { plainMeasure } from '../src/chem/reaction';
import { makePin } from '../src/chem/pins';
import { pushArrow } from '../src/chem/mechanism';
import { toMolfile } from '../src/chem/molfile';
import { bestFit, fitMatters, fitMove } from '../src/chem/orient';
import { buildSteps, leftOut, planOf, setTurnMorph } from '../src/morph/clip';
import { arialWidth } from '../src/text-metrics';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

window.requestAnimationFrame = () => 0;
beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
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
const arial = <T>(fn: () => T): T => withMeasure((s, size, _f, st) => arialWidth(s, size, /bold/.test(st)), fn);
const mainText = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');

function mainBody(start: string): string {
  const at = mainText.indexOf(start);
  expect(at, start).toBeGreaterThan(-1);
  return mainText.slice(at, mainText.indexOf('\n}\n', at) + 2);
}

function runnable<T>(src: string, name: string, deps: Record<string, unknown>): T {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
}

function makeEditor(doc: Doc) {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
  const host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const renderer = new Renderer(scene, overlay);
  const ed = new Editor(doc, renderer, host);
  ed.paused = true;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { ed, renderer, p: ed as any };
}

function regularRing(doc: Doc, cx: number, cy: number, n: number): number[] {
  const L = doc.style.bondLength;
  const pts = freeRing({ x: cx, y: cy }, n, L);
  const ids = pts.map((pt) => doc.addAtom(pt.x, pt.y, 6).id);
  for (let i = 0; i < n; i++) doc.addBond(ids[i], ids[(i + 1) % n], 1);
  return ids;
}

describe('Mixed shown and hidden or locked structures ▸ fragment selection', () => {
  it('selects only pickable atoms and bonds when expanding a mixed structure', () => {
    // (no source needed: synthetic two-atom drawing geometry)
    const doc = new Doc();
    const L = doc.style.bondLength;
    let shown = 0, hidden = 0;
    doc.edit('Draw', () => {
      shown = doc.addAtom(100, 100, 6).id;
      hidden = doc.addAtom(100 + L, 100, 6, { ole: OLE }).id;
      doc.addBond(shown, hidden, 1);
    });
    const { ed, p } = makeEditor(doc);
    p.selectFragment(shown, false);
    expect([...ed.sel.atoms]).toEqual([shown]);
    expect([...ed.sel.bonds]).toEqual([]);
    // (all there is to pick: Space does what else it is for)
    expect((ed as unknown as { partOfOne(): number | null }).partOfOne()).toBeNull();
    ed.selectAll();
    expect([...ed.sel.atoms]).toEqual([shown]);
    expect([...ed.sel.bonds]).toEqual([]);
    expect(ed.selectNextStructure(1)).toBe(false);
  });
});

describe('Ring picks and focal points ▸ a nine-membered ring', () => {
  it('is found round a point with a hidden ring inside it, and can hold a focal point', () => {
    // (no source needed: polygon ring sizes and focal marks)
    const doc = new Doc();
    let inner: number[] = [], nine: number[] = [];
    doc.edit('Rings', () => {
      inner = regularRing(doc, 200, 200, 6);
      for (const id of inner) doc.updateAtom(id, { ole: OLE });
      nine = regularRing(doc, 200, 200, 9);
    });
    const ok = (id: number) => !doc.atoms.get(id)?.ole?.hidden;
    expect(ringAround(doc, { x: 200, y: 200 }, ok)?.sort((a, b) => a - b)).toEqual([...nine].sort((a, b) => a - b));

    const free = new Doc();
    let ids: number[] = [];
    free.edit('Nine', () => { ids = regularRing(free, 300, 300, 9); });
    expect(focalTarget(free, { atoms: new Set(ids), bonds: new Set() })?.length).toBe(9);
    free.edit('Focal', () => setFocal(free, ids));
    // (an edit elsewhere in the structure leaves the focal point on its ring: tidyFocal)
    const { ed } = makeEditor(free);
    free.edit('Element', () => { free.updateAtom(ids[0], { z: 7 }); tidyFocal(free, new Map([['a' + ids[0], { ...free.atoms.get(ids[0])!, z: 6 }]])); });
    expect(ed.doc.atoms.size).toBe(9);
    expect(validFocalSpot(free, ids)).toBe(true);
    expect(focalAtoms(free, ids)).toHaveLength(9);
  });

  it('is the largest ring that Default focal point lines up by, and two fused smaller rings are not one', () => {
    // (no source needed: ring sizes)
    const doc = new Doc();
    let nine: number[] = [], indane: number[] = [];
    doc.edit('Rings', () => {
      nine = regularRing(doc, 100, 100, 9);
      // (a six- and a five-membered ring sharing a bond, nine atoms in all, as in indane)
      const six = regularRing(doc, 400, 100, 6), L = doc.style.bondLength;
      const rest = [0, 1, 2].map((i) => doc.addAtom(400 + (2 + i) * L, 100, 6).id);
      [six[0], ...rest, six[1]].forEach((id, i, all) => { if (i) doc.addBond(all[i - 1], id, 1); });
      indane = [...six, ...rest];
    });
    expect(largestRing(doc, nine, { x: 100, y: 100 })).toHaveLength(9);
    expect(largestRing(doc, indane, { x: 400, y: 100 })).toHaveLength(6);
  });
});

describe('Species reading ▸ hidden counterions', () => {
  it('a hidden ion grouped with a shown one is not counted with it, and an all-hidden salt keeps its ions', () => {
    // (no source needed: Na+, Br-, Cl-, BF4- and PF6- are only charged things to count)
    const doc = new Doc();
    let na = 0, shownCap = 0, shownCl = 0, hiddenNa = 0, hiddenCl = 0;
    doc.edit('Salt', () => {
      na = doc.addAtom(50, 50, 11, { charge: 1, grp: 1 }).id;
      doc.addCaption({ x: 90, y: 50, runs: [{ text: 'BF4-' }], justify: 'left', hidden: true, chem: true, grp: 1 });
      doc.addCaption({ x: 90, y: 70, runs: [{ text: 'BF4-' }], justify: 'left', ole: OLE, grp: 1 });
      shownCap = doc.addCaption({ x: 90, y: 90, runs: [{ text: 'PF6-' }], justify: 'left', grp: 1 }).id;
      doc.addAtom(120, 50, 35, { charge: -1, grp: 1, ole: OLE });
      shownCl = doc.addAtom(120, 90, 17, { charge: -1, grp: 1 }).id;
      hiddenNa = doc.addAtom(50, 200, 11, { charge: 1, grp: 2, ole: OLE }).id;
      hiddenCl = doc.addAtom(90, 200, 17, { charge: -1, grp: 2, ole: OLE }).id;
    });
    expect(groupedIons(doc, [na]).map((c) => c.id)).toEqual([shownCap]);
    expect(groupedIonFragments(doc, new Set([na])).map((f) => [...f])).toEqual([[shownCl]]);
    expect(groupedIonFragments(doc, new Set([hiddenNa])).map((f) => [...f])).toEqual([[hiddenCl]]);
  });

  it('a shown ion grouped with a hidden one is listed once, whichever was drawn first', () => {
    // (no source needed: Na+ and Br- are only charged things to count)
    for (const hiddenFirst of [true, false]) {
      const doc = new Doc();
      let shown = 0, hidden = 0;
      const na = () => { shown = doc.addAtom(50, 50, 11, { charge: 1, grp: 1 }).id; };
      const br = () => { hidden = doc.addAtom(90, 50, 35, { charge: -1, grp: 1, ole: OLE }).id; };
      doc.edit('Salt', () => { if (hiddenFirst) { br(); na(); } else { na(); br(); } doc.addCaption({ x: 90, y: 90, runs: [{ text: 'PF6-' }], justify: 'left', grp: 1 }); });
      expect(groupedIonFragments(doc, new Set([hidden]))).toEqual([]);
      expect(groupedIons(doc, [hidden])).toEqual([]);
      expect(groupedIons(doc, [shown])).toHaveLength(1);
      expect(factIndexOfSets(doc)).toEqual([0, 1]);
    }
  });

  it('a hidden ion typed as text is not written with a shown structure in a whole-drawing molfile', () => {
    // (no source needed: Na+, BF4- and PF6- are only charged things to count)
    const hiddenBox: Record<string, unknown>[] = [{ hidden: true, chem: true, grp: 1 }, { ole: OLE, grp: 1 }, { ole: OLE, chem: true }, { hidden: true }];
    for (const as of hiddenBox) {
      const doc = new Doc();
      doc.edit('Salt', () => {
        doc.addAtom(50, 50, 11, { charge: 1, grp: 1 });
        doc.addCaption({ x: 90, y: 50, runs: [{ text: 'BF4-' }], justify: 'left', ...as } as never);
      });
      expect(drawingSpecies(doc), JSON.stringify(as)).toEqual([]);
      doc.edit('Shown ion', () => { doc.addCaption({ x: 90, y: 70, runs: [{ text: 'PF6-' }], justify: 'left', grp: 1 }); });
      expect(drawingSpecies(doc).map((s) => s.text)).toEqual(['PF6']);
    }
  });
});

describe('Whole-drawing commands ▸ locked figures and Lock Structures', () => {
  it('skips locked figures and Lock Structures in orientLikeFirst, matchFocalPoints, and toggleTerminalMethyls', async () => {
    // (no source needed: command-level filtering of locked figures and Lock Structures)
    const doc = new Doc();
    const L = doc.style.bondLength;
    let s1: number[] = [], s2: number[] = [], lockedFrag: number[] = [];
    doc.edit('Three', () => {
      const chain = (x: number) => {
        const a = doc.addAtom(x, 100, 6).id, b = doc.addAtom(x + L, 100, 6).id, c = doc.addAtom(x + 2 * L, 100 + 5, 8).id;
        doc.addBond(a, b, 1); doc.addBond(b, c, 1);
        return [a, b, c];
      };
      s1 = chain(50);
      s2 = chain(200);
      lockedFrag = chain(350);
      setFocal(doc, [s1[0]]);
      doc.addShape({ kind: 'rect', x1: 340, y1: 80, x2: 410, y2: 130, energy: {} as never, locked: true, frame: { atoms: lockedFrag, captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never);
    });
    const { ed } = makeEditor(doc);
    const flashes: string[] = [];
    let compared: string[][] = [];
    const orientLikeFirst = runnable<(scheme?: boolean) => Promise<unknown>>(mainBody('async function orientLikeFirst('), 'orientLikeFirst', {
      chem: { ready: true, common: async (_ref: string, others: string[]) => { compared.push(others); return others.map(() => [[0, 0], [1, 1], [2, 2]]); } },
      flash: (m: string) => flashes.push(m), engineDownText: () => 'down', editor: ed, doc, focalReference, toMolfile,
      sameDrawing: () => ({ left: () => false }), bestFit, fitMatters, fitMove,
    });
    await orientLikeFirst(true);
    expect(compared).toHaveLength(1);
    expect(compared[0]).toHaveLength(1);

    const matchFocalPoints = runnable<() => Promise<void>>(mainBody('async function matchFocalPoints('), 'matchFocalPoints', {
      chem: { ready: true, common: async (_ref: string, others: string[]) => others.map(() => [[0, 0]]) },
      flash: (m: string) => flashes.push(m), engineDownText: () => 'down', editor: ed, doc,
      focalAtoms, focalReference, validFocalSpot, setFocal, LOCKED_WHY, WHY, toMolfile,
      sameDrawing: () => ({ left: () => false }),
    });
    await matchFocalPoints();
    expect(focalAtoms(doc, s2)).toEqual([s2[0]]);
    expect(focalAtoms(doc, lockedFrag)).toEqual([]);

    flashes.length = 0;
    ed.structuresLocked = true;
    await matchFocalPoints();
    expect(flashes).toEqual([LOCKED_WHY]);
    expect(await orientLikeFirst(true)).toBeNull();

    let asked = 0;
    const toggleTerminalMethyls = runnable<() => Promise<void>>(mainBody('async function toggleTerminalMethyls('), 'toggleTerminalMethyls', {
      editor: ed, askWholeDrawing: true, ask: async () => { asked++; return { again: 'false' }; }, storeSettings: () => undefined, flash: (m: string) => flashes.push(m),
      sameDrawing: () => ({ left: () => false }),
    });
    flashes.length = 0;
    await toggleTerminalMethyls();
    expect(asked).toBe(0);
    expect(flashes).toEqual([LOCKED_WHY]);
    ed.structuresLocked = false;
    await toggleTerminalMethyls();
    expect(asked).toBe(1);
    expect(doc.atoms.get(s1[0])?.label).toBe('Me');
    expect(doc.atoms.get(s2[0])?.label).toBe('Me');
    expect(doc.atoms.get(lockedFrag[0])?.label ?? null).toBeNull();
    doc.edit('Remove second', () => { for (const id of s2) doc.removeAtom(id); });
    await toggleTerminalMethyls();
    expect(asked).toBe(1);
    expect(doc.atoms.get(lockedFrag[0])?.label ?? null).toBeNull();
  });
});

describe('Homolysis Arrows ▸ hidden atoms do not flip fishhook side', () => {
  it('places fishhook arrows on the same open side whether or not hidden atoms sit there', () => {
    // (no source needed: fishhook arrow geometry relative to drawn vs hidden atoms)
    const build = (withHidden: boolean) => {
      const doc = new Doc();
      const L = doc.style.bondLength;
      let bid = 0;
      doc.edit('Draw', () => {
        const a1 = doc.addAtom(100, 100, 6).id, a2 = doc.addAtom(100 + L, 100, 6).id, sub = doc.addAtom(100, 100 + L, 6).id;
        bid = doc.addBond(a1, a2, 1).id;
        doc.addBond(a1, sub, 1);
        if (withHidden) {
          for (let i = 0; i < 3; i++) doc.addAtom(100 + 0.3 * i * L, 100 - 0.8 * L, 6, { ole: OLE });
        }
      });
      const { ed } = makeEditor(doc);
      ed.sel.bonds.add(bid);
      expect(ed.addHomolysisArrows()).toBe(1);
      return [...doc.arrows.values()].map((r) => ({ sw: Math.sign(r.sweep), ty: Math.round(r.tail.y * 10), hy: Math.round(r.head.y * 10) }));
    };
    expect(build(true)).toEqual(build(false));
    // (and an electron-pushing arrow that finds its own side bends away from what is drawn only)
    const push = (withHidden: boolean) => {
      const doc = new Doc(), L = doc.style.bondLength;
      let bid = 0;
      doc.edit('Draw', () => {
        bid = doc.addBond(doc.addAtom(100, 100, 6).id, doc.addAtom(100 + L, 100, 6).id, 2).id;
        doc.addAtom(100 + L, 100 + L, 6);
        if (withHidden) for (let i = 0; i < 4; i++) doc.addAtom(100 + (0.6 + 0.3 * i) * L, 100 - 0.8 * L, 6, { ole: OLE });
      });
      const r = pushArrow(doc, plainMeasure(doc), { kind: 'bond', id: bid }, { kind: 'point', p: { x: 100 + 2 * L, y: 100 } })!;
      return [r.tail, r.head, r.sweep];
    };
    expect(push(true)).toEqual(push(false));
  });
});

describe('Animate Reaction ▸ multiple stray entries and 2-D turn stray pairing', () => {
  const renderer = () => { const c = { getContext: () => null } as unknown as HTMLCanvasElement; return new Renderer(c, c); };

  it('lists every stray pair, shift, and slide in leftOut and reports a stray entry on a 2-D turn step', () => arial(() => {
    // (no source needed: atom pairing indices across two 3-atom chains and an equivalency sign)
    const doc = new Doc();
    const L = doc.style.bondLength;
    const left: number[] = [], right: number[] = [];
    doc.edit('Turn scheme', () => {
      const chain = (x0: number, dir: number, out: number[]) => {
        [6, 6, 8].forEach((z, i) => out.push(doc.addAtom(x0 + dir * i * L * 0.87, i % 2 ? -L / 2 : 0, z).id));
        doc.addBond(out[0], out[1], 1); doc.addBond(out[1], out[2], 1);
      };
      chain(0, 1, left);
      chain(200, -1, right);
      doc.addShape({ kind: 'line', x1: 90, y1: -6, x2: 110, y2: -6 } as never);
      doc.addShape({ kind: 'line', x1: 90, y1: 0, x2: 110, y2: 0 } as never);
    });
    const plan = planOf(doc);
    expect(plan.kinds).toEqual(['turn']);
    const morph: MorphStep = {
      pairs: [[left[0], right[0]], [right[1], right[2]]],
      shifts: [[left[0], left[1], right[2]]],
      slides: [[[left[0], left[1]], [left[1], right[0]]]],
    };
    doc.edit('Save turn pairing', () => setTurnMorph(doc, plan.groups[1], morph));
    const [step] = buildSteps(doc, planOf(doc), renderer());
    expect(step.kind).toBe('turn');
    expect(step.solid).toBeUndefined();
    expect(step.kept).toBe(true);
    expect(step.error).toContain('Pair ');
    expect(step.error).toContain('Shift ');
    expect(step.error).toContain('Slide ');
    const direct = leftOut(morph, step.A, step.B, (id) => doc.atoms.has(id));
    expect(direct).toBe(step.error);
    // (many of them: the first three named, the rest counted)
    const many: MorphStep = { shifts: Array.from({ length: 200 }, () => [left[0], left[1], right[2]] as [number, number, number]) };
    const text = leftOut(many, step.A, step.B, (id) => doc.atoms.has(id))!;
    expect(text.match(/Shift /g)).toHaveLength(3);
    expect(text).toContain('197 more are left out the same way.');
  }));
});

const NONE = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });

/** Copy (main.ts) of the editor's selection: the drawing that goes on the clipboard. */
async function copied(doc: Doc, ed: Editor): Promise<Doc> {
  let part: Doc | null = null;
  const copy = runnable<() => Promise<void>>(mainBody('function copy('), 'copy', {
    editor: ed, doc, WHY, flash: () => undefined,
    copyDrawing: async (d: Doc, s: Selection) => { part = extractDrawing(d, s); return 'Copied'; },
  });
  await copy();
  return part!;
}

describe('Copy and Cut of a whole structure', () => {
  /** A structure with a compound label and a chiral flag. (no source needed: what is tied to it, no chemistry value) */
  function flagged() {
    const doc = new Doc(), L = doc.style.bondLength;
    let ids: number[] = [], label = 0, flag = 0;
    doc.edit('Flagged structure', () => {
      ids = [doc.addAtom(100, 100, 6).id, doc.addAtom(100 + L, 100, 6).id, doc.addAtom(100 + L, 100 + L, 8).id];
      doc.addBond(ids[0], ids[1], 1, 'wedge'); doc.addBond(ids[1], ids[2], 1);
      label = doc.addCaption({ x: 100, y: 140, runs: [{ text: '1a' }], justify: 'center', attach: { atoms: [...ids], side: 'below', gap: 5, shift: 0, role: 'label' } }).id;
      flag = addChiralFlag(doc, ids, 'Absolute')!;
    });
    const { ed } = makeEditor(doc);
    return { doc, ed, ids, label, flag };
  }

  it('Copy takes the label and chiral flag tied to it, and leaves the label of a structure copied in part', async () => {
    const { doc, ed, ids } = flagged();
    ed.sel = { ...NONE(), atoms: new Set(ids), bonds: new Set(doc.bonds.keys()) };
    const whole = await copied(doc, ed);
    expect(whole.captions.size).toBe(1);
    expect([...whole.shapes.values()].filter(isChiralFlag)).toHaveLength(1);
    ed.sel = { ...NONE(), atoms: new Set(ids.slice(0, 2)) };
    const some = await copied(doc, ed);
    expect(some.atoms.size).toBe(2);
    expect(some.captions.size).toBe(0);
    expect(some.shapes.size).toBe(0);
  });

  it('Cut takes its chiral flag, which Delete takes with it, and Paste brings it back stuck to the copy', () => {
    const { doc, ed, ids, flag } = flagged();
    ed.sel = { ...NONE(), atoms: new Set(ids), bonds: new Set(doc.bonds.keys()) };
    const { took } = ed.cutTargets();
    expect([...took.shapes]).toEqual([flag]);
    const part = extractDrawing(doc, took);
    ed.sel = took;
    ed.deleteSelection({ asIs: true, whole: true });
    expect(doc.shapes.size + doc.atoms.size + doc.captions.size).toBe(0);
    const back = insertDrawing(doc, part, { x: 220, y: 220 });
    const s = doc.shapes.get([...back.shapes][0])!;
    expect(isChiralFlag(s)).toBe(true);
    expect(back.atoms.has(s.pin!.ref[0])).toBe(true);
  });

  it('Copy and Cut take the circled charge stuck to it, and leave that of a structure copied in part', () => {
    const { doc, ed, ids, flag } = flagged();
    const sign = doc.edit('Charge', () => doc.addShape({ kind: 'symbol', symbol: 'CircleMinus', x1: 96, y1: 86, x2: 104, y2: 94, pin: makePin(doc, 'atom', [ids[0]], { x: 100, y: 90 })! } as never).id);
    const all = { ...NONE(), atoms: new Set(ids), bonds: new Set(doc.bonds.keys()) };
    expect([...ed.copyTargets(all).shapes].sort()).toEqual([flag, sign].sort());
    ed.sel = all;
    expect([...ed.cutTargets().took.shapes].sort()).toEqual([flag, sign].sort());
    expect(ed.copyTargets({ ...NONE(), atoms: new Set(ids.slice(0, 2)) }).shapes.size).toBe(0);
  });

  it('a ring copied without a bond Shift+clicked out of it leaves its label, flag and charge sign', () => {
    const { doc, ed, ids, flag } = flagged();
    const sign = doc.edit('Charge', () => {
      doc.addBond(ids[2], ids[0], 1);
      return doc.addShape({ kind: 'symbol', symbol: 'CircleMinus', x1: 96, y1: 86, x2: 104, y2: 94, pin: makePin(doc, 'atom', [ids[0]], { x: 100, y: 90 })! } as never).id;
    });
    const out = [...doc.bonds.values()].at(-1)!.id;
    const ring = { ...NONE(), atoms: new Set(ids), bonds: new Set(doc.bonds.keys()) };
    ed.selectWithNotes(ring, null);
    const whole = ed.copyTargets(ed.copySelection());
    expect([...whole.shapes].sort()).toEqual([flag, sign].sort());
    expect(whole.captions.size).toBe(1);
    ring.bonds.delete(out);
    ed.selectWithNotes(ring, { own: new Set(), out: new Set([out]) });
    const open = ed.copyTargets(ed.copySelection());
    expect(open.atoms.size).toBe(3);
    expect(open.bonds.has(out)).toBe(false);
    expect(open.captions.size).toBe(0);
    expect(open.shapes.size).toBe(0);
  });

  it('Cut leaves the flag of a structure that keeps some of its atoms', () => {
    const { ed, ids } = flagged();
    ed.sel = { ...NONE(), atoms: new Set(ids.slice(0, 2)) };
    expect(ed.cutTargets().took.shapes.size).toBe(0);
  });
});

describe('Copy of a table', () => {
  function withTable(cellStructure = true) {
    const doc = new Doc(), { ed, renderer } = makeEditor(doc);
    const t = emptyTable(2, 2, 10), lay = renderer.tableLayout(t);
    let tid = 0, ids: number[] = [];
    doc.edit('Table', () => {
      tid = doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }).id;
      if (!cellStructure) return;
      const cx = (lay.xs[1] + lay.xs[2]) / 2, cy = (lay.ys[1] + lay.ys[2]) / 2;
      ids = [doc.addAtom(cx - 7, cy, 6).id, doc.addAtom(cx + 7, cy, 6).id];
      doc.addBond(ids[0], ids[1], 1);
    });
    ed.sel = { ...NONE(), shapes: new Set([tid]) };
    return { doc, ed, ids };
  }

  it('takes the structures in its cells', async () => {
    const { doc, ed } = withTable();
    const part = await copied(doc, ed);
    expect([part.shapes.size, part.atoms.size, part.bonds.size]).toEqual([1, 2, 1]);
  });

  it('takes the circled charge stuck to a structure in a cell', async () => {
    const { doc, ed, ids } = withTable();
    doc.edit('Charge', () => {
      const a = doc.atoms.get(ids[0])!;
      doc.addShape({ kind: 'symbol', symbol: 'CirclePlus', x1: a.x + 2, y1: a.y - 10, x2: a.x + 8, y2: a.y - 4, pin: makePin(doc, 'atom', [a.id], { x: a.x + 5, y: a.y - 7 })! } as never);
    });
    const part = await copied(doc, ed);
    expect([...part.shapes.values()].map((s) => s.kind).sort()).toEqual(['symbol', 'table']);
  });

  it('with a structure in a cell still goes to Word and Excel as cells', async () => {
    const said: string[] = [];
    let wrote: Record<string, Blob> = {};
    const g = globalThis as Record<string, unknown>, had = [g.ClipboardItem, Object.getOwnPropertyDescriptor(navigator, 'clipboard')] as const;
    const path2D = g.Path2D, toBlob = HTMLCanvasElement.prototype.toBlob;
    g.Path2D = class { moveTo() {} lineTo() {} rect() {} closePath() {} bezierCurveTo() {} arc() {} addPath() {} ellipse() {} quadraticCurveTo() {} };
    HTMLCanvasElement.prototype.toBlob = (done: (b: Blob | null) => void) => done(new Blob(['png'], { type: 'image/png' }));
    g.ClipboardItem = class { static supports() { return false; } constructor(public formats: Record<string, Blob>) {} };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async ([i]: { formats: Record<string, Blob> }[]) => { wrote = i.formats; } } });
    try {
      const { doc, ed } = withTable();
      await runnable<() => Promise<void>>(mainBody('function copy('), 'copy', { editor: ed, doc, WHY, flash: (m: string) => said.push(m), copyDrawing })();
      expect(Object.keys(wrote), said.join()).toEqual(expect.arrayContaining(['image/png', 'text/html', 'text/plain']));
      const html = wrote['text/html'];
      expect(html.type).toBe('text/html');
      // (the table and its structure picked together go out as a drawing, structures and all, as before)
      wrote = {};
      ed.selectAll();
      await runnable<() => Promise<void>>(mainBody('function copy('), 'copy', { editor: ed, doc, WHY, flash: (m: string) => said.push(m), copyDrawing })();
      expect(wrote['image/png']).toBeDefined();
      expect(wrote['text/html']).toBeUndefined();
    } finally {
      g.ClipboardItem = had[0];
      g.Path2D = path2D;
      HTMLCanvasElement.prototype.toBlob = toBlob;
      if (had[1]) Object.defineProperty(navigator, 'clipboard', had[1]); else delete (navigator as unknown as Record<string, unknown>).clipboard;
    }
  });

  it('with only text in it stays a table alone, which Word and Excel paste as cells', async () => {
    const { doc, ed } = withTable(false);
    expect(soleTable(await copied(doc, ed))).not.toBeNull();
  });
});

describe('Pasting over the original', () => {
  // (no source needed: where things sit on the page)
  it('a framed structure with its ring fill moves clear and leaves the original where it was', async () => {
    const doc = new Doc();
    let ring: number[] = [], frame = 0;
    doc.edit('Framed ring', () => {
      ring = regularRing(doc, 100, 100, 6);
      fillRings(doc, doc.bonds.keys());
      frame = doc.addShape({ kind: 'rect', x1: 70, y1: 70, x2: 130, y2: 130, frame: { atoms: [...ring], captions: [], arrows: [], shapes: [], padX: 6, padY: 6, fit: true } } as never).id;
    });
    const { ed } = makeEditor(doc);
    const was = ring.map((id) => ({ x: doc.atoms.get(id)!.x, y: doc.atoms.get(id)!.y }));
    const fill = [...doc.shapes.values()].find((s) => s.kind === 'ring')!.id;
    for (const pick of [frame, fill]) {
      const part = extractDrawing(doc, { ...NONE(), shapes: new Set([pick]) });
      const b = part.bounds()!;
      const got = await pasteDrawing(doc, part, () => ({ x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 }), (s) => { ed.sel = s; ed.placeClear(); });
      expect('sel' in got).toBe(true);
      ring.forEach((id, i) => { expect(doc.atoms.get(id)!.x).toBeCloseTo(was[i].x, 6); expect(doc.atoms.get(id)!.y).toBeCloseTo(was[i].y, 6); });
    }
  });
});
