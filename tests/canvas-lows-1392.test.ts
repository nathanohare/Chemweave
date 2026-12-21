// @vitest-environment jsdom
//
// Coordinators batch #1392: Canvas editor, diagrams, tables, schemes, and animation pairing.
// Every test drawing and molfile is constructed in-test; chemistry values cite published sources
// or note why no chemistry fact is asserted.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { Doc, type Entity, type MorphStep, type TableData } from '../src/model';
import { ACS_1996 } from '../src/style';
import { Editor, withCompoundParts, withTiedText } from '../src/editor/editor';
import { LOCKED_WHY, WHY } from '../src/editor/can-run';
import { Renderer, withMeasure } from '../src/render/renderer';
import { Sketcher, type SketchHost } from '../src/editor/sketch';
import { freeRing, placeRing, ringAtomsAt, ringOnAtom } from '../src/chem/chemgeom';
import { fuseChair, sproutGroup } from '../src/chem/sprouts';
import { ringAround } from '../src/chem/hapto';
import { focalAtoms, focalReference, focalTarget, largestRing, setFocal, tidyFocal, validFocalSpot } from '../src/chem/focal';
import { captionReading, groupedIonFragments, groupedIons } from '../src/chem/species';
import { addChiralFlag, isChiralFlag } from '../src/chem/chiral-flag';
import { attachWhereItIs } from '../src/editor/attached';
import { refitTableFigures, tableContents } from '../src/editor/table-figs';
import { emptyTable, layoutTable } from '../src/table';
import { extractDrawing, insertDrawing, pasteDrawing } from '../src/io/clipboard';
import { flatten3D, flattenNote, is3D } from '../src/io/molfile-3d';
import { addMolfile, queryNotes, toMolfile, type QueryCounts } from '../src/io/chem-formats';
import { molfileOrSmiles } from '../src/chem/text-molfile';
import { cxLeftOutNote } from '../src/chem/reaction-io';
import { bestFit, fitMatters, fitMove } from '../src/chem/orient';
import { buildSteps, leftOut, planOf, setTurnMorph } from '../src/morph/clip';
import { plainMeasure } from '../src/chem/reaction';
import { arialWidth } from '../src/text-metrics';
import type { Vec } from '../src/geom';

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
    ed.selectAll();
    expect([...ed.sel.atoms]).toEqual([shown]);
    expect([...ed.sel.bonds]).toEqual([]);
    expect(ed.selectNextStructure(1)).toBe(false);
  });
});

describe('Sketch ▸ Lock Structures past the end of a locked bond', () => {
  function host(doc: Doc, said: string[]): SketchHost {
    return {
      doc,
      locked: () => true,
      label: (id, text) => doc.updateAtom(id, { label: text }),
      atomKey: () => undefined,
      setHot: () => undefined,
      repaint: () => undefined,
      done: () => undefined,
      say: (msg) => said.push(msg),
    };
  }

  it('allows a bond or ring sketched 0.65 L past a locked bond end, while refusing one within 0.3 L of the bond', () => {
    // (no source needed: drawing geometry in bond lengths)
    const doc = new Doc();
    const L = doc.style.bondLength;
    doc.edit('Locked', () => {
      const a = doc.addAtom(100, 100, 6).id, b = doc.addAtom(100 + L, 100, 6).id;
      doc.addBond(a, b, 1);
    });
    const said: string[] = [];
    const sk = new Sketcher(host(doc, said));
    sk.stroke([{ x: 100 + 1.65 * L, y: 100 }, { x: 100 + 1.65 * L, y: 100 + L }]);
    expect(said).toEqual([]);
    expect(doc.atoms.size).toBe(4);
    sk.stroke([{ x: 100 + 0.5 * L, y: 100 + 0.2 * L }, { x: 100 + 0.5 * L, y: 100 + 1.2 * L }]);
    expect(said).toHaveLength(1);
    expect(doc.atoms.size).toBe(4);

    const doc2 = new Doc();
    doc2.edit('Locked', () => {
      const a = doc2.addAtom(100, 100, 6).id, b = doc2.addAtom(100 + L, 100, 6).id;
      doc2.addBond(a, b, 1);
    });
    const said2: string[] = [];
    const sk2 = new Sketcher(host(doc2, said2));
    const loop: Vec[] = Array.from({ length: 25 }, (_, i) => {
      const ang = (2 * Math.PI * i) / 24;
      return { x: 100 + 2.55 * L + 0.9 * L * Math.cos(ang), y: 100 + 0.9 * L * Math.sin(ang) };
    });
    sk2.stroke(loop);
    expect(said2).toEqual([]);
    expect(doc2.atoms.size).toBe(8);
  });
});

describe('Ring picks and focal points ▸ macrocycles and hidden inner rings', () => {
  it('finds a 9- or 12-membered ring round a point even with a hidden inner hexagon, and keeps macrocycle focal points', () => {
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

    const macro = new Doc();
    let eighteen: number[] = [];
    macro.edit('Macro', () => { eighteen = regularRing(macro, 300, 300, 18); });
    expect(ringAround(macro, { x: 300, y: 300 })?.length).toBe(18);
    expect(largestRing(macro, eighteen, { x: 300, y: 300 })?.length).toBe(18);
    expect(focalTarget(macro, { atoms: new Set(eighteen), bonds: new Set() })?.length).toBe(18);
    expect(validFocalSpot(macro, eighteen)).toBe(true);
    let before = new Map<string, unknown>();
    macro.edit('Focal', () => {
      setFocal(macro, eighteen);
      macro.updateAtom(eighteen[0], { z: 7 });
      before = new Map((macro as unknown as { tx: { before: Map<string, unknown> } }).tx.before);
      expect(tidyFocal(macro, before)).toBe(0);
    });
    expect(focalAtoms(macro, eighteen)).toHaveLength(18);
  });
});

describe('Check Figure for Journal ▸ heldTouching checks only the issue area', () => {
  it('reports held structures only where the issue rectangle touches something locked or hidden', () => {
    // (no source needed: hit-box overlap test)
    const doc = new Doc();
    doc.edit('Build', () => {
      const lockedIds = regularRing(doc, 100, 100, 6);
      doc.addShape({ kind: 'rect', x1: 60, y1: 60, x2: 140, y2: 140, energy: {} as never, locked: true, frame: { atoms: lockedIds, captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never);
      const cap = doc.addCaption({ x: 300, y: 100, runs: [{ text: ' ΔG ' }], justify: 'left' }).id;
      doc.addShape({ kind: 'rect', x1: 280, y1: 80, x2: 340, y2: 120, energy: {} as never, hidden: true, frame: { atoms: [], captions: [cap], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never);
    });
    const { ed } = makeEditor(doc);
    expect(ed.heldTouching([{ x1: 85, y1: 85, x2: 115, y2: 115 }])).toBe(true);
    expect(ed.heldTouching([{ x1: 295, y1: 90, x2: 320, y2: 110 }])).toBe(true);
    expect(ed.heldTouching([{ x1: 500, y1: 500, x2: 560, y2: 560 }])).toBe(false);
  });
});

describe('Species reading ▸ hidden counterions and hidden chemical captions', () => {
  it('excludes hidden captions and hidden ion fragments from captionReading, groupedIons, and groupedIonFragments', () => {
    // Sodium cation Na+ and bromide Br- / tetrafluoroborate BF4- (IUPAC Red Book IR-5.3).
    const doc = new Doc();
    let na = 0, hiddenCap = 0, oleCap = 0, shownCap = 0, hiddenBr = 0, shownCl = 0;
    doc.edit('Salt', () => {
      na = doc.addAtom(50, 50, 11, { charge: 1, grp: 1 }).id;
      hiddenCap = doc.addCaption({ x: 90, y: 50, runs: [{ text: 'BF4-' }], justify: 'left', hidden: true, chem: true, grp: 1 }).id;
      oleCap = doc.addCaption({ x: 90, y: 70, runs: [{ text: 'BF4-' }], justify: 'left', ole: OLE, grp: 1 }).id;
      shownCap = doc.addCaption({ x: 90, y: 90, runs: [{ text: 'PF6-' }], justify: 'left', grp: 1 }).id;
      hiddenBr = doc.addAtom(120, 50, 35, { charge: -1, grp: 1, ole: OLE }).id;
      shownCl = doc.addAtom(120, 90, 17, { charge: -1, grp: 1 }).id;
    });
    expect(captionReading(doc, doc.captions.get(hiddenCap)!).species).toBeNull();
    expect(captionReading(doc, doc.captions.get(oleCap)!).species).toBeNull();
    expect(groupedIons(doc, [na]).map((c) => c.id)).toEqual([shownCap]);
    expect(groupedIonFragments(doc, new Set([na])).map((f) => [...f])).toEqual([[shownCl]]);
    expect(hiddenBr).toBeGreaterThan(0);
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
  });
});

describe('Ring placement and one-key sprouts ▸ explicit IDs of unpickable atoms and bonds', () => {
  it('ignores unpickable explicit atom and bond IDs in ringAtomsAt, placeRing, sproutGroup, and fuseChair', () => {
    // (no source needed: guard check against mutating locked-figure or hidden atoms)
    const doc = new Doc();
    const L = doc.style.bondLength;
    let lockedIds: number[] = [], lockedBond = 0;
    doc.edit('Locked', () => {
      lockedIds = regularRing(doc, 200, 200, 6);
      lockedBond = doc.bondBetween(lockedIds[0], lockedIds[1])!.id;
      doc.addShape({ kind: 'rect', x1: 150, y1: 150, x2: 250, y2: 250, energy: {} as never, locked: true, frame: { atoms: lockedIds, captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never);
    });
    const base = doc.atoms.get(lockedIds[0])!;
    const pts = ringOnAtom(base, { x: 1, y: 0 }, 6, L);
    expect(ringAtomsAt(doc, pts, [lockedIds[0]])[0]).toBeUndefined();
    let placed: number[] = [];
    doc.edit('Try edits', () => {
      expect(sproutGroup(doc, lockedIds[0], 'bond')).toBeNull();
      expect(sproutGroup(doc, lockedIds[0], 'phenyl')).toBeNull();
      expect(fuseChair(doc, lockedBond, false)).toBeNull();
      placed = placeRing(doc, pts, { existing: [lockedIds[0]], aromatic: true });
    });
    expect(placed).not.toContain(lockedIds[0]);
    expect(doc.degree(lockedIds[0])).toBe(2);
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
  }));
});

describe('Copy, Cut, and Ctrl+drag ▸ linked labels and pinned chiral flags', () => {
  it('includes linked captions and pinned chiral flags with a whole selected structure, and leaves them on a partial selection', () => {
    // (no source needed: selection membership and pin remapping)
    const doc = new Doc();
    const L = doc.style.bondLength;
    let ids: number[] = [], capId = 0, flagId = 0, otherAtom = 0, otherCap = 0;
    doc.edit('Flagged structure', () => {
      const a = doc.addAtom(100, 100, 6).id, b = doc.addAtom(100 + L, 100, 6).id, c = doc.addAtom(100 + L, 100 + L, 8).id;
      doc.addBond(a, b, 1, 'wedge'); doc.addBond(b, c, 1);
      ids = [a, b, c];
      const cap = doc.addCaption({ x: 100, y: 140, runs: [{ text: '1a', bold: true }], justify: 'center' });
      capId = cap.id;
      doc.updateCaption(capId, { attach: attachWhereItIs(doc, cap, new Set(ids), plainMeasure(doc), 'id')! });
      flagId = addChiralFlag(doc, ids, 'Absolute')!;
      otherAtom = doc.addAtom(300, 100, 6).id;
      const cap2 = doc.addCaption({ x: 300, y: 130, runs: [{ text: '2a', bold: true }], justify: 'center' });
      otherCap = cap2.id;
      doc.updateCaption(otherCap, { attach: attachWhereItIs(doc, cap2, new Set([otherAtom]), plainMeasure(doc), 'id')! });
    });
    const partial = withTiedText(doc, { atoms: new Set([ids[0], ids[1]]), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });
    expect([...partial.captions]).toEqual([]);
    expect([...partial.shapes]).toEqual([]);

    const whole = withTiedText(doc, { atoms: new Set(ids), bonds: new Set([...doc.bonds.keys()]), captions: new Set(), arrows: new Set(), shapes: new Set() });
    expect([...whole.captions]).toEqual([capId]);
    expect([...whole.shapes]).toEqual([flagId]);

    const part = extractDrawing(doc, whole);
    const pasted = insertDrawing(doc, part, { x: 220, y: 220 }, 'Copy');
    expect(pasted.captions.size).toBe(1);
    expect(pasted.shapes.size).toBe(1);
    const newFlag = doc.shapes.get([...pasted.shapes][0])!;
    expect(isChiralFlag(newFlag)).toBe(true);
    expect(newFlag.pin?.on).toBe('atom');
    expect(pasted.atoms.has(newFlag.pin!.ref[0])).toBe(true);
    const newCap = doc.captions.get([...pasted.captions][0])!;
    expect(newCap.attach?.atoms.every((a) => pasted.atoms.has(a))).toBe(true);
  });
});

describe('3-D V2000 atom-list guard and cell query notes', () => {
  it('keeps V2000 atom-list blocks unflattened in flatten3D and reports narrowed atom lists and query bonds in textToStructure', async () => {
    // BIOVIA CTfile Formats (2020), V2000 atom-list block (counts line columns 7-9, L atom, atomic numbers 7=N, 8=O)
    // and M  ALS atom list; bond order 6 = single or aromatic query bond.
    const v2OldList3d = [
      'Query3D',
      '  Chemweave         3D',
      '',
      '  2  1  1  0  0  0  0  0  0  0999 V2000',
      '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
      '    1.5000    0.0000    1.2000 L   0  0  0  0  0  0  0  0  0  0  0  0',
      '  1  2  1  0  0  0  0',
      '  2 F    2   7   8',
      'M  END',
    ].join('\n');
    let called = false;
    const flat = await flatten3D(v2OldList3d, { flatten3D: async (m) => { called = true; return m; } });
    expect(called).toBe(false);
    expect(flat).toEqual({ molblock: v2OldList3d, flattened: false, failed: true });

    const textToStructure = runnable<(t: string, st: typeof ACS_1996, smi?: boolean) => Promise<{ contents: { atoms: { z: number }[] }; notes: string[] } | { error: string }>>(
      mainBody('async function textToStructure('),
      'textToStructure',
      {
        chem: { ready: true, smilesToMol: async () => null, flatten3D: async () => null },
        engineDownText: () => 'down',
        molfileOrSmiles,
        is3D,
        flatten3D,
        flattenNote,
        cxLeftOutNote,
        nameToMolfile: async () => ({ error: 'not a name' }),
        Doc,
        addNamed: (got: { mb: string; attach: number[]; query?: QueryCounts }, x: number, y: number, to: Doc) =>
          addMolfile(to, got.mb, x, y, got.query ? { query: got.query } : undefined),
        queryNotes,
      },
    );
    const res = await textToStructure(v2OldList3d, ACS_1996);
    expect('contents' in res).toBe(true);
    if ('contents' in res) {
      expect(res.contents.atoms.map((a) => a.z)).toEqual([6, 7]);
      expect(res.notes.join(' ')).toMatch(/1 atom list was read as its first element/);
    }

    const v2AlsQuery = [
      'AlsQuery',
      '  Chemweave         2D',
      '',
      '  2  1  0  0  0  0  0  0  0  0999 V2000',
      '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
      '    1.5000    0.0000    0.0000 L   0  0  0  0  0  0  0  0  0  0  0  0',
      '  1  2  6  0  0  0  0',
      'M  ALS   2  2 F N   O   ',
      'M  END',
    ].join('\n');
    const res2 = await textToStructure(v2AlsQuery, ACS_1996);
    expect('contents' in res2).toBe(true);
    if ('contents' in res2) {
      expect(res2.notes.join(' ')).toMatch(/1 atom list was read as its first element.*1 query bond was read as a single bond/);
    }
  });
});

describe('Tables with cell structures and paste/Ctrl+drag stay guard', () => {
  const layoutOf = (t: TableData) => layoutTable(t, 10, (s, size) => arialWidth(s, size));

  it('includes cell structures when copying or deleting a table, and keeps original atoms put when pasting over them', async () => {
    // (no source needed: table cell coordinates and selection membership)
    const doc = new Doc();
    const L = doc.style.bondLength;
    const t = emptyTable(2, 2, 10);
    const lay = layoutOf(t);
    let tid = 0, a = 0, b = 0;
    doc.edit('Table with structure', () => {
      tid = doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }).id;
      const cx = (lay.xs[1] + lay.xs[2]) / 2, cy = (lay.ys[1] + lay.ys[2]) / 2;
      a = doc.addAtom(cx - L / 2, cy, 6).id;
      b = doc.addAtom(cx + L / 2, cy, 6).id;
      doc.addBond(a, b, 1);
      const before = new Map<string, Entity | null>((doc as unknown as { tx: { before: Map<string, Entity | null> } }).tx.before);
      refitTableFigures(doc, before, plainMeasure(doc), layoutOf);
    });
    const tableOnly = { atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set([tid]) };
    const full = withCompoundParts(doc, tableOnly);
    expect([...full.atoms].sort((x, y) => x - y)).toEqual([a, b]);

    const part = extractDrawing(doc, tableOnly);
    expect(part.atoms.size).toBe(2);
    expect(part.shapes.size).toBe(1);

    const origAx = doc.atoms.get(a)!.x, origAy = doc.atoms.get(a)!.y;
    const { ed, p } = makeEditor(doc);
    const tb = doc.shapes.get(tid)!;
    const centre = { x: (tb.x1 + tb.x2) / 2, y: (tb.y1 + tb.y2) / 2 };
    const pasted = await pasteDrawing(doc, part, () => centre, (sel, stay) => { ed.sel = sel; ed.placeClear(undefined, stay); });
    expect('sel' in pasted).toBe(true);
    expect(doc.atoms.get(a)!.x).toBeCloseTo(origAx, 4);
    expect(doc.atoms.get(a)!.y).toBeCloseTo(origAy, 4);
    expect(tableContents(doc, doc.shapes.get(tid)!, layoutOf).sort((x, y) => x - y)).toEqual([a, b]);

    // Framed structure and ring fill under stay: moving a shape whose frame or ring names stay atoms leaves them put
    const d2 = new Doc();
    let ring: number[] = [], fillId = 0, frameId = 0;
    d2.edit('Framed ring', () => {
      ring = regularRing(d2, 100, 100, 6);
      fillId = d2.addShape({ kind: 'ring', x1: 80, y1: 80, x2: 120, y2: 120, ring } as never).id;
      frameId = d2.addShape({ kind: 'rect', x1: 70, y1: 70, x2: 130, y2: 130, frame: { atoms: ring, captions: [], arrows: [], shapes: [], padX: 6, padY: 6, fit: true } } as never).id;
    });
    const { ed: ed2, p: p2 } = makeEditor(d2);
    const r0 = { x: d2.atoms.get(ring[0])!.x, y: d2.atoms.get(ring[0])!.y };
    const stay2 = new Set(ring);
    ed2.sel.shapes.add(fillId);
    ed2.sel.shapes.add(frameId);
    d2.edit('Move with stay', () => p2.moveSelection(80, 0, stay2));
    expect(d2.atoms.get(ring[0])!.x).toBeCloseTo(r0.x, 4);
    expect(d2.atoms.get(ring[0])!.y).toBeCloseTo(r0.y, 4);

    // Deleting the original table removes its cell structures too
    ed.sel = tableOnly;
    p.selNotes = null;
    ed.deleteSelection();
    expect(doc.shapes.has(tid)).toBe(false);
    expect(doc.atoms.has(a)).toBe(false);
    expect(doc.atoms.has(b)).toBe(false);
  });
});
