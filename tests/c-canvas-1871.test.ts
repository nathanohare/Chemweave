// @vitest-environment jsdom
//
// Coordinators #1871 and #1622: small faults left on the Canvas. Every drawing is built here.
// (no source needed: which things are copied, moved and named, not chemistry values)

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bracketsAround } from '../src/objects';
import { Doc, type Arrow, type StepRoles } from '../src/model';
import { Editor } from '../src/editor/editor';
import type { Selection } from '../src/editor/arrange';
import { Renderer } from '../src/render/renderer';
import { emptyTable } from '../src/table';
import { makePin } from '../src/chem/pins';
import { extractDrawing, insertDrawing } from '../src/io/clipboard';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { arrowKind, plainMeasure, rolesOf, schemeItems } from '../src/chem/reaction';
import { drawnObjects } from '../src/cli/compare';
import { arrowPoints, shapePorts, turnsIn } from '../src/objects';
import { applySchemePlan, planCleanUp } from '../src/chem/scheme-layout';
import { shapesRound, textBeside } from '../src/chem/scheme-shapes';
import { makeSmart, cleanUpCycle, readSmart } from '../src/chem/smart-scheme';
import { ToolboxEditor } from '../src/ui/toolbox-editor';
import { defaultToolboxes, withGrid } from '../src/ui/toolboxes';
import { askEquation } from '../src/ui/equation-dialog';
import { ask } from '../src/ui/ask';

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
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
});
afterEach(() => { document.body.innerHTML = ''; });

const NONE = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });
const ARROW = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5 } as const;
const steps = (p: Partial<StepRoles>): StepRoles => ({ reactants: [], products: [], above: [], below: [], ...p });

function makeEditor(doc: Doc) {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
  const host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const renderer = new Renderer(scene, overlay);
  const ed = new Editor(doc, renderer, host);
  ed.paused = true;
  return { ed, renderer };
}

/** Two joined carbons with their middle at x, y: their ids. Call inside an edit. */
function ethane(doc: Doc, x: number, y: number): number[] {
  const ids = [doc.addAtom(x - 7, y, 6).id, doc.addAtom(x + 7, y, 6).id];
  doc.addBond(ids[0], ids[1], 1);
  return ids;
}

/** Drag from the atom `id` with Ctrl held, 200 to the right. */
function ctrlDrag(ed: Editor, id: number): void {
  const overlay = ed.r.overlay;
  overlay.setPointerCapture = () => {};
  ed.setTool('select');
  const from = ed.r.toScreen(ed.doc.atoms.get(id)!);
  const send = (type: string, dx: number, buttons: number) => overlay.dispatchEvent(new PointerEvent(type, { clientX: from.x + dx, clientY: from.y, button: 0, buttons, bubbles: true, ctrlKey: true }));
  send('pointermove', 0, 0);
  send('pointerdown', 0, 1);
  for (const dx of [20, 100, 200]) send('pointermove', dx, 1);
  send('pointerup', 200, 0);
}

describe('a frame round a table', () => {
  function framed() {
    const doc = new Doc(), { ed, renderer } = makeEditor(doc);
    const t = emptyTable(2, 2, 10), lay = renderer.tableLayout(t);
    let table = 0, frame = 0;
    doc.edit('Table', () => {
      table = doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }).id;
      ethane(doc, (lay.xs[1] + lay.xs[2]) / 2, (lay.ys[1] + lay.ys[2]) / 2);
      frame = doc.addShape({ kind: 'rect', x1: -10, y1: -10, x2: lay.width + 10, y2: lay.height + 10, frame: { atoms: [], captions: [], arrows: [], shapes: [table], padX: 10, padY: 10, fit: false } }).id;
    });
    return { doc, ed, table, frame };
  }

  it('is copied with the structures in the cells', () => {
    const { ed, table, frame } = framed();
    const took = ed.copyTargets({ ...NONE(), shapes: new Set([frame]) });
    expect([...took.shapes].sort()).toEqual([table, frame].sort());
    expect(took.atoms.size).toBe(2);
  });
});

describe('a table copied with a structure that is not shown in a cell', () => {
  it('leaves that structure behind', () => {
    const doc = new Doc(), { ed, renderer } = makeEditor(doc);
    const t = emptyTable(2, 2, 10), lay = renderer.tableLayout(t);
    let table = 0;
    doc.edit('Table', () => {
      table = doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }).id;
      for (const id of ethane(doc, (lay.xs[1] + lay.xs[2]) / 2, (lay.ys[1] + lay.ys[2]) / 2)) doc.updateAtom(id, { ole: { id: 1, prog: 'ChemDraw.Document.6.0', hidden: true } as never });
    });
    expect(ed.copyTargets({ ...NONE(), shapes: new Set([table]) }).atoms.size).toBe(0);
  });
});

describe('Ctrl+drag of part of a structure', () => {
  function charged() {
    const doc = new Doc(), { ed } = makeEditor(doc);
    let ids: number[] = [];
    doc.edit('Draw', () => {
      ids = [100, 114, 128].map((x) => doc.addAtom(x, 100, 6).id);
      doc.addBond(ids[0], ids[1], 1);
      doc.addBond(ids[1], ids[2], 1);
      doc.addShape({ kind: 'symbol', symbol: 'CircleMinus', x1: 96, y1: 86, x2: 104, y2: 94, pin: makePin(doc, 'atom', [ids[0]], { x: 100, y: 90 })! } as never);
    });
    return { doc, ed, ids };
  }

  it('leaves the charge sign stuck to it, as Copy does', () => {
    const { doc, ed, ids } = charged();
    ed.sel = { ...NONE(), atoms: new Set(ids.slice(0, 2)), bonds: new Set([doc.bondBetween(ids[0], ids[1])!.id]) };
    ctrlDrag(ed, ids[1]);
    expect(doc.atoms.size).toBe(5);
    expect(doc.shapes.size).toBe(1);
  });

  it('and Reaction Step takes the sign with the whole structure, but not its label', () => {
    const { doc, ed, ids } = charged();
    doc.edit('Label', () => { doc.addCaption({ x: 114, y: 120, runs: [{ text: '1' }], justify: 'center', attach: { atoms: ids, side: 'below', gap: 5, shift: 0, role: 'label' } }); });
    ed.sel = { ...NONE(), atoms: new Set(ids), bonds: new Set(doc.bonds.keys()) };
    expect(ed.reactionStep('right')).toBe(true);
    expect([doc.atoms.size, doc.shapes.size, doc.captions.size, doc.arrows.size]).toEqual([6, 2, 1, 1]);
    // (a label selected with it goes along, as before)
    ed.sel = { ...NONE(), atoms: new Set(ids), bonds: new Set(), captions: new Set(doc.captions.keys()) };
    ed.reactionStep('down');
    expect(doc.captions.size).toBe(2);
  });

  it('and Reaction Step takes lone pairs and the chiral flag, clear of the arrow', () => {
    for (const [dir, sign] of [['down', 1], ['up', -1]] as const) {
      const doc = new Doc(), { ed } = makeEditor(doc);
      let ids: number[] = [];
      doc.edit('Draw', () => {
        ids = [100, 114, 128].map((x) => doc.addAtom(x, 100, 6).id);
        doc.addBond(ids[0], ids[1], 1);
        doc.addBond(ids[1], ids[2], 1);
        doc.addShape({ kind: 'symbol', symbol: 'LonePair', x1: 96, y1: 86, x2: 104, y2: 94, pin: makePin(doc, 'atom', [ids[0]], { x: 100, y: 90 })! } as never);
        doc.addShape({ kind: 'symbol', symbol: 'ChiralAbs', x1: 104, y1: 70, x2: 124, y2: 80, pin: makePin(doc, 'atom', [ids[1]], { x: 114, y: 75 })! } as never);
      });
      ed.sel = { ...NONE(), atoms: new Set(ids), bonds: new Set(doc.bonds.keys()) };
      ed.reactionStep(dir);
      expect(doc.shapes.size).toBe(4);
      const [arrow] = [...doc.arrows.values()], ends = [arrow.tail.y, arrow.head.y].sort((a, b) => a - b);
      for (const s of doc.shapes.values()) expect(s.y2 < ends[0] || s.y1 > ends[1], `${dir} ${s.symbol}`).toBe(true);
      expect(Math.sign(arrow.head.y - arrow.tail.y)).toBe(sign);
    }
  });

  it('still takes it with the whole structure', () => {
    const { doc, ed, ids } = charged();
    ed.sel = { ...NONE(), atoms: new Set(ids), bonds: new Set(doc.bonds.keys()) };
    ctrlDrag(ed, ids[1]);
    expect(doc.atoms.size).toBe(6);
    expect(doc.shapes.size).toBe(2);
  });
});

describe('a structure in a frame swapped for another in one change', () => {
  it('leaves the frame round the new one', () => {
    const doc = new Doc();
    let old: number[] = [], frame = 0, now: number[] = [];
    doc.edit('Draw', () => {
      old = ethane(doc, 100, 100);
      frame = doc.addShape({ kind: 'rect', x1: 60, y1: 60, x2: 140, y2: 140, frame: { atoms: old, captions: [], arrows: [], shapes: [], padX: 10, padY: 10, fit: true } }).id;
    });
    doc.edit('Swap', () => {
      for (const id of old) doc.removeAtom(id);
      now = ethane(doc, 100, 104);
      // (longer than the frame is wide)
      let last = now[1];
      for (const x of [121, 135, 149]) { const id = doc.addAtom(x, 104, 6).id; doc.addBond(last, id, 1); now.push(last = id); }
      ethane(doc, 400, 100);
    });
    const f = doc.shapes.get(frame)!.frame!;
    expect([...f.atoms].sort()).toEqual([...now].sort());
    expect(f.empty).toBeUndefined();
    doc.undo();
    expect([...doc.shapes.get(frame)!.frame!.atoms].sort()).toEqual([...old].sort());
  });

  it('holds the new one beside its other text, and when the old one was a salt with a typed ion', () => {
    for (const ion of [false, true]) {
      const doc = new Doc();
      let old: number[] = [], frame = 0, text = 0, now: number[] = [];
      doc.edit('Draw', () => {
        old = ethane(doc, 100, 100);
        text = doc.addCaption({ x: 100, y: 130, runs: [{ text: ion ? 'Cl-' : 'Example' }], justify: 'center' }).id;
        frame = doc.addShape({ kind: 'rect', x1: 60, y1: 60, x2: 140, y2: 140, frame: { atoms: old, captions: [text], arrows: [], shapes: [], padX: 10, padY: 10, fit: true } }).id;
      });
      doc.edit('Swap', () => { for (const id of old) doc.removeAtom(id); if (ion) doc.removeCaption(text); now = ethane(doc, 100, 100); });
      expect(doc.shapes.get(frame)!.frame).toMatchObject({ atoms: now, captions: ion ? [] : [text] });
      expect(doc.shapes.get(frame)!.frame!.empty).toBeUndefined();
    }
  });

  it('holds the new one beside its caption in the editor, which fits the frame first', () => {
    const doc = new Doc();
    makeEditor(doc);
    let old: number[] = [], frame = 0, text = 0, now: number[] = [];
    doc.edit('Draw', () => {
      old = ethane(doc, 100, 100);
      text = doc.addCaption({ x: 100, y: 130, runs: [{ text: 'Example' }], justify: 'center' }).id;
      frame = doc.addShape({ kind: 'rect', x1: 60, y1: 60, x2: 140, y2: 140, frame: { atoms: old, captions: [text], arrows: [], shapes: [], padX: 10, padY: 10, fit: true } }).id;
    });
    doc.edit('Swap', () => { for (const id of old) doc.removeAtom(id); now = ethane(doc, 100, 100); });
    const s = doc.shapes.get(frame)!;
    expect(s.frame).toMatchObject({ atoms: now, captions: [text] });
    expect(Math.min(s.y1, s.y2)).toBeLessThan(100);
  });

  it('still empties the frame when nothing new is in it', () => {
    const doc = new Doc();
    let old: number[] = [], frame = 0;
    doc.edit('Draw', () => {
      old = ethane(doc, 100, 100);
      frame = doc.addShape({ kind: 'rect', x1: 60, y1: 60, x2: 140, y2: 140, frame: { atoms: old, captions: [], arrows: [], shapes: [], padX: 10, padY: 10, fit: true } }).id;
    });
    doc.edit('Swap', () => { for (const id of old) doc.removeAtom(id); ethane(doc, 400, 100); });
    expect(doc.shapes.get(frame)!.frame).toMatchObject({ atoms: [], empty: true });
  });
});

describe('a reagent arrow pasted without the arrow of its step', () => {
  it('stays plain, not a reaction step', () => {
    const doc = new Doc();
    let main = 0, reagent = 0;
    doc.edit('Draw', () => {
      main = doc.addArrow({ ...ARROW, tail: { x: 0, y: 0 }, head: { x: 100, y: 0 } }).id;
      reagent = doc.addArrow({ ...ARROW, tail: { x: 20, y: 40 }, head: { x: 50, y: 5 }, reagentFor: main }).id;
    });
    const to = new Doc();
    const alone = insertDrawing(to, extractDrawing(doc, { ...NONE(), arrows: new Set([reagent]) }), { x: 0, y: 0 });
    const copy = to.arrows.get([...alone.arrows][0])!;
    expect(copy.reagentFor).toBeUndefined();
    expect(arrowKind(copy)).toBe('plain');
    // (by way of a ChemDraw file too, as a paste in another window comes)
    const other = readCdxml(writeCdxml(extractDrawing(doc, { ...NONE(), arrows: new Set([reagent]) }), { name: 't.cdxml' })).doc;
    expect([...other.arrows.values()].map(arrowKind)).toEqual(['plain']);
    // (with its main arrow it is that arrow's again, and has no kind of its own)
    const both = insertDrawing(to, extractDrawing(doc, { ...NONE(), arrows: new Set([main, reagent]) }), { x: 0, y: 200 });
    const own = [...both.arrows].map((id) => to.arrows.get(id)!).find((r) => r.reagentFor !== undefined)!;
    expect(own.kind).toBeUndefined();
  });
});

describe('a curved step whose product was deleted', () => {
  it('takes the structure drawn there, though a hidden arrow names it too', () => {
    const doc = new Doc();
    let a: number[] = [], b: number[] = [], step = 0, other = 0;
    doc.edit('Draw', () => {
      a = ethane(doc, 0, 0);
      b = ethane(doc, 100, 0);
      step = doc.addArrow({ ...ARROW, sweep: 0.6, tail: { x: 20, y: 0 }, head: { x: 80, y: 0 }, step: steps({ reactants: ['a' + a[0]] }) }).id;
      other = doc.addArrow({ ...ARROW, tail: { x: 180, y: 0 }, head: { x: 120, y: 0 }, hidden: true, step: steps({ products: ['a' + b[0]] }) }).id;
    });
    const roles = () => rolesOf(doc.arrows.get(step)!, schemeItems(doc, plainMeasure(doc)), doc.style.bondLength, doc, doc);
    expect(roles().products).toHaveLength(1);
    // (one that is shown and makes it keeps it; one that uses it doesn't: tests/b-chem-1-2621.test.ts)
    doc.edit('Show', () => { doc.updateArrow(other, { hidden: undefined }); });
    expect(roles().products).toHaveLength(0);
  });
});

describe('an elbow stuck to a turned shape in a comparison of two files', () => {
  it('has the box of the line as drawn', async () => {
    const doc = new Doc();
    let r!: Arrow;
    doc.edit('Draw', () => {
      const s = doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 60, y2: 40, rot: 90 });
      const at = shapePorts(s)![1];
      r = doc.addArrow({ ...ARROW, elbow: true, tail: at, head: { x: 200, y: 20 }, from: { shape: s.id, port: 1 } });
    });
    const drawn = arrowPoints(r, 96, turnsIn(doc.shapes)), plain = arrowPoints(r, 96);
    const low = (ps: { y: number }[]) => Math.max(...ps.map((p) => p.y));
    expect(low(drawn)).toBeGreaterThan(low(plain) + 5);
    const got = (await drawnObjects(doc)).find((o) => o.kind === 'arrow')!;
    expect(got.box.y2).toBeCloseTo(low(drawn), 0);
  });
});

describe('Clean Up Reaction with text beside brackets or a box', () => {
  function scheme(kind: 'bracket' | 'rect', text: string, dx = 0) {
    const doc = new Doc();
    let ids: number[] = [], shape = 0, text1 = 0;
    doc.edit('Draw', () => {
      ethane(doc, 7, 0);
      doc.addArrow({ ...ARROW, tail: { x: 30, y: 0 }, head: { x: 90, y: 0 } });
      ids = ethane(doc, 127, 9);
      if (kind === 'rect') shape = doc.addShape({ kind, x1: 114, y1: -6, x2: 140, y2: 24 }).id;
      else { shape = doc.addShape({ kind, x1: 114, y1: 24, x2: 114, y2: -6 }).id; doc.addShape({ kind, x1: 140, y1: -6, x2: 140, y2: 24 }); }
      text1 = doc.addCaption({ x: 142 + dx, y: -1, runs: [{ text }], justify: 'left' }).id;
    });
    const at = () => [doc.atoms.get(ids[0])!.x, doc.shapes.get(shape)!.x1, doc.captions.get(text1)!.x];
    const was = at(), m = plainMeasure(doc);
    applySchemePlan(doc, m, planCleanUp(doc, m)!);
    return at().map((x, i) => x - was[i]);
  }

  it('moves the ‡ of a transition state, a charge or a name with them', () => {
    for (const kind of ['bracket', 'rect'] as const) for (const text of ['‡', '+', '2+', 'TS-1']) {
      const [atom, shape, words] = scheme(kind, text);
      expect(Math.abs(atom)).toBeGreaterThan(1);
      expect(shape).toBeCloseTo(atom, 6);
      expect(words, `${kind} ${text}`).toBeCloseTo(atom, 6);
    }
  });

  it('leaves text further away where it is', () => {
    expect(scheme('bracket', 'see the text', 60)[2]).toBe(0);
  });
});

describe('Clean Up Reaction with text beside a box that belongs to something else', () => {
  function scheme(add: (doc: Doc, text: number) => void, x = 142, y = -1, text = '2') {
    const doc = new Doc();
    let ids: number[] = [], words = 0;
    doc.edit('Draw', () => {
      ethane(doc, 7, 0);
      doc.addArrow({ ...ARROW, tail: { x: 30, y: 0 }, head: { x: 90, y: 0 } });
      ids = ethane(doc, 127, 9);
      doc.addShape({ kind: 'rect', x1: 114, y1: -6, x2: 140, y2: 24 });
      words = doc.addCaption({ x, y, runs: [{ text }], justify: 'left' }).id;
      add(doc, words);
    });
    const m = plainMeasure(doc), items = schemeItems(doc, m), beside = textBeside(doc, items, shapesRound(doc, items));
    return [...beside].some(([ref, l]) => ref === 'a' + ids[0] && l.includes(words));
  }

  it('leaves a number under the structure next to it, text in a frame of its own and text over another arrow', () => {
    expect(scheme(() => {})).toBe(true);
    expect(scheme((doc) => { ethane(doc, 150, -25); })).toBe(false);
    expect(scheme((doc, c) => { doc.addShape({ kind: 'rect', x1: 141, y1: -20, x2: 200, y2: 20, frame: { atoms: [], captions: [c], arrows: [], shapes: [], padX: 5, padY: 5, fit: false } }); })).toBe(false);
    expect(scheme((doc) => { doc.addArrow({ ...ARROW, tail: { x: 141, y: 8 }, head: { x: 200, y: 8 } }); }, 160, -4, 'heat')).toBe(false);
  });

  it('takes text in a frame that holds the structure too', () => {
    expect(scheme((doc, c) => { doc.addShape({ kind: 'rect', x1: 100, y1: -20, x2: 200, y2: 30, frame: { atoms: [...doc.atoms.values()].filter((a) => a.x > 100).map((a) => a.id), captions: [c], arrows: [], shapes: [], padX: 5, padY: 5, fit: false } }); })).toBe(true);
  });
});

describe('Arrange Scheme as a cycle', () => {
  function boxed(locked: boolean) {
    const doc = new Doc(), { ed } = makeEditor(doc);
    let ids: number[] = [], text = 0;
    doc.edit('Draw', () => {
      ethane(doc, 7, 0);
      doc.addArrow({ ...ARROW, tail: { x: 30, y: 0 }, head: { x: 90, y: 0 } });
      ids = ethane(doc, 127, 0);
      doc.addShape({ kind: 'rect', x1: 114, y1: -15, x2: 140, y2: 15 });
      text = doc.addCaption({ x: 142, y: -10, runs: [{ text: '‡' }], justify: 'left' }).id;
      if (locked) doc.addShape({ kind: 'rect', x1: 141, y1: -20, x2: 200, y2: 20, locked: true, frame: { atoms: [], captions: [text], arrows: [], shapes: [], padX: 5, padY: 5, fit: false }, energy: {} } as never);
      doc.addArrow({ ...ARROW, tail: { x: 160, y: 0 }, head: { x: 220, y: 0 } });
      ethane(doc, 250, 0);
    });
    const at = () => [doc.atoms.get(ids[0])!, doc.captions.get(text)!].map((p) => ({ x: p.x, y: p.y }));
    const was = at();
    expect(ed.arrangeScheme({ kind: 'cycle' })).toBe(true);
    return at().map((p, i) => ({ x: p.x - was[i].x, y: p.y - was[i].y }));
  }

  it('takes the ‡ beside a box where the box goes', () => {
    const [atom, text] = boxed(false);
    expect(Math.hypot(atom.x, atom.y)).toBeGreaterThan(1);
    expect(text.x).toBeCloseTo(atom.x, 6);
    expect(text.y).toBeCloseTo(atom.y, 6);
  });

  it('leaves the text of a locked figure beside the box where it is', () => {
    const [atom, text] = boxed(true);
    expect(Math.hypot(atom.x, atom.y)).toBeGreaterThan(1);
    expect(text).toEqual({ x: 0, y: 0 });
  });
});

describe('Clean Up Cycle', () => {
  it('takes the box drawn round a structure along with it', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    let id = 0, box = 0, mark = 0, ids: number[][] = [];
    const at = [{ x: 0, y: -100 }, { x: 170, y: -20 }, { x: 70, y: 100 }, { x: -70, y: 100 }, { x: -110, y: 0 }];
    doc.edit('Draw', () => {
      ids = at.map((p) => ethane(doc, p.x, p.y));
      box = doc.addShape({ kind: 'rect', x1: 150, y1: -32, x2: 190, y2: -8 }).id;
      mark = doc.addCaption({ x: 193, y: -30, runs: [{ text: '‡' }], justify: 'left' }).id;
      const s = NONE();
      for (const x of ids.flat()) s.atoms.add(x);
      at.forEach((p, i) => {
        const q = at[(i + 1) % 5];
        s.arrows.add(doc.addArrow({ ...ARROW, sweep: 0.8, tail: { x: p.x + 0.25 * (q.x - p.x), y: p.y + 0.25 * (q.y - p.y) }, head: { x: p.x + 0.75 * (q.x - p.x), y: p.y + 0.75 * (q.y - p.y) }, step: steps({ reactants: ['a' + ids[i][0]], products: ['a' + ids[(i + 1) % 5][0]] }) }).id);
      });
      id = makeSmart(doc, m, s, { layout: 'cycle' })!;
    });
    expect(readSmart(doc, m, id)).toBeTruthy();
    const mid = () => { const a = doc.atoms.get(ids[1][0])!, s = doc.shapes.get(box)!; return { x: (s.x1 + s.x2) / 2 - a.x, y: (s.y1 + s.y2) / 2 - a.y }; };
    const c0 = doc.captions.get(mark)!, was = mid(), x0 = doc.atoms.get(ids[1][0])!.x;
    let ok = false;
    doc.edit('Clean Up Cycle', () => { ok = cleanUpCycle(doc, m, id); });
    expect(ok).toBe(true);
    expect(Math.abs(doc.atoms.get(ids[1][0])!.x - x0)).toBeGreaterThan(1);
    expect(doc.captions.get(mark)!.x - c0.x).toBeCloseTo(doc.atoms.get(ids[1][0])!.x - x0, 6);
    expect(mid().x).toBeCloseTo(was.x, 6);
    expect(mid().y).toBeCloseTo(was.y, 6);
  });
});

describe('Customize Toolboxes, Undo while a button is dragged', () => {
  it('ends the drag, so letting go takes nothing out of the grid', () => {
    const keys = ['cmd:a', 'cmd:b'];
    let st = withGrid(defaultToolboxes(), 'custom', { cols: 2, rows: 2, cells: [...keys, null, null] });
    const ed = new ToolboxEditor({
      get: () => st, set: (s) => { st = s; }, catalogue: () => [], describe: (key) => ({ key, label: key }),
      title: () => 'Custom Toolbox', given: () => [], palette: () => null, flyGrid: () => ({ cols: 1, rows: 1, cells: [null] }), newPlace: () => ({ x: 0, y: 0 }),
    } as never);
    ed.open('custom');
    const q = <T extends HTMLElement>(s: string) => document.querySelector<T>(`dialog.tbe ${s}`)!;
    q('[data-act=new]').click();
    ed.open('custom');
    const before = JSON.stringify(st.grids!.custom);
    const send = (el: EventTarget, type: string, x: number) => el.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: x, button: 0, buttons: 1, bubbles: true, isPrimary: true, pointerId: 1 }));
    send(q('.tbe-cell button, .tbe-cell'), 'pointerdown', 5);
    send(window, 'pointermove', 400);
    expect(q('.tbe-ghost')).not.toBeNull();
    document.querySelector<HTMLDialogElement>('dialog.tbe')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(q('.tbe-ghost')).toBeNull();
    send(window, 'pointerup', 400);
    expect(JSON.stringify(st.grids!.custom)).toBe(before);
  });
});

describe('Customize Toolboxes, a button moved with a key while another is dragged', () => {
  it('ends the drag, so letting go takes no button out', () => {
    let st = withGrid(defaultToolboxes(), 'custom', { cols: 2, rows: 2, cells: ['cmd:a', 'cmd:b', null, null] });
    const ed = new ToolboxEditor({
      get: () => st, set: (s) => { st = s; }, catalogue: () => [], describe: (key) => ({ key, label: key }),
      title: () => 'Custom Toolbox', given: () => [], palette: () => null, flyGrid: () => ({ cols: 1, rows: 1, cells: [null] }), newPlace: () => ({ x: 0, y: 0 }),
    } as never);
    ed.open('custom');
    const cell = document.querySelector<HTMLElement>('dialog.tbe .tbe-cell')!;
    const send = (el: EventTarget, type: string, x: number) => el.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: x, button: 0, buttons: 1, bubbles: true, isPrimary: true, pointerId: 1 }));
    send(cell, 'pointerdown', 5);
    send(window, 'pointermove', 400);
    cell.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', ctrlKey: true, bubbles: true, cancelable: true }));
    send(window, 'pointerup', 400);
    expect(st.grids!.custom.cells).toEqual(['cmd:b', 'cmd:a', null, null]);
  });

  it('goes on after a new name or grid size, taken as the press leaves its box', () => {
    for (const [at, value] of [['.tbe-name input[type=text]', 'Example Tools'], ['[data-act=cols]', '3']]) {
      let st = withGrid(defaultToolboxes(), 'custom', { cols: 2, rows: 2, cells: ['cmd:a', 'cmd:b', null, null] });
      const ed = new ToolboxEditor({
        get: () => st, set: (s) => { st = s; }, catalogue: () => [], describe: (key) => ({ key, label: key }),
        title: () => 'Custom Toolbox', given: () => [], palette: () => null, flyGrid: () => ({ cols: 1, rows: 1, cells: [null] }), newPlace: () => ({ x: 0, y: 0 }),
      } as never);
      ed.open('custom');
      const dialog = [...document.querySelectorAll<HTMLElement>('dialog.tbe')].pop()!, box = dialog.querySelector<HTMLInputElement>(at)!;
      const send = (el: EventTarget, type: string, x: number) => el.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: x, button: 0, buttons: 1, bubbles: true, isPrimary: true, pointerId: 1 }));
      send(dialog.querySelector('.tbe-cell')!, 'pointerdown', 5);
      box.value = value;
      box.dispatchEvent(new Event('change', { bubbles: true }));
      send(window, 'pointermove', 400);
      send(window, 'pointerup', 400);
      expect(st.grids!.custom.cells.filter(Boolean), at).toEqual(['cmd:b']);
    }
  });

  it('ends the drag too when a fly-out is opened with Enter', () => {
    let st = withGrid(defaultToolboxes(), 'custom', { cols: 2, rows: 1, cells: ['pal:bonds', null] }), sets = 0;
    const ed = new ToolboxEditor({
      get: () => st, set: (s) => { st = s; sets++; }, catalogue: () => [], describe: (key) => ({ key, label: key }),
      title: () => 'Custom Toolbox', given: () => [], palette: () => ({ label: 'Bonds', tools: ['bond'] }), flyGrid: () => ({ cols: 2, rows: 1, cells: ['tool:bond', null] }), newPlace: () => ({ x: 0, y: 0 }),
    } as never);
    ed.open('custom');
    const dialog = [...document.querySelectorAll<HTMLElement>('dialog.tbe')].pop()!, cell = dialog.querySelector<HTMLElement>('.tbe-cell')!;
    const send = (el: EventTarget, type: string, x: number) => el.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: x, button: 0, buttons: 1, bubbles: true, isPrimary: true, pointerId: 1 }));
    send(cell, 'pointerdown', 5);
    send(window, 'pointermove', 400);
    expect(dialog.querySelector('.tbe-ghost')).not.toBeNull();
    cell.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(dialog.querySelector('.tbe-ghost')).toBeNull();
    send(window, 'pointerup', 400);
    expect(sets).toBe(0);
  });
});

describe('Enter in the empty box of the equation window', () => {
  it('keeps the window open', () => {
    void askEquation({ tex: '', font: 'Arial', ok: 'Insert' });
    const box = document.querySelector('textarea')!, sent = vi.fn();
    box.form!.addEventListener('submit', sent);
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(sent).not.toHaveBeenCalled();
    expect(box.isConnected).toBe(true);
  });
});

describe('Enter in the empty box of Structure from Name or SMILES', () => {
  it('keeps the window open, and sends what is typed', async () => {
    const got = ask('Structure', [{ name: 'text', label: 'Name', value: '', type: 'textarea', enterSubmits: true }]);
    const box = document.querySelector('textarea')!, sent = vi.fn();
    box.form!.addEventListener('submit', sent);
    const enter = () => box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    enter();
    expect(sent).not.toHaveBeenCalled();
    box.value = 'benzene';
    enter();
    expect(sent).toHaveBeenCalledTimes(1);
    expect(await got).toEqual({ text: 'benzene' });
  });
});

describe('Cut of a repeat group without the hydrogen drawn in it', () => {
  it('takes that hydrogen and the brackets, as Copy does', () => {
    // CH3–[CHF]3–CH3
    const doc = new Doc(), { ed } = makeEditor(doc);
    let h = 0;
    doc.edit('Draw', () => {
      const a = [0, 1, 2].map((i) => doc.addAtom(312 + i * 14, 100, 6)), f = doc.addAtom(326, 86, 9);
      h = doc.addAtom(326, 114, 1).id;
      for (const [x, y] of [[a[0].id, a[1].id], [a[1].id, a[2].id], [a[1].id, f.id], [a[1].id, h]]) doc.addBond(x, y, 1);
      const [l, r] = bracketsAround({ x1: 320, y1: 78, x2: 332, y2: 122 }, 'square');
      doc.addShape(l); doc.addShape({ ...r, repeat: '3' });
    });
    ed.sel = { ...NONE(), atoms: new Set([...doc.atoms.keys()].filter((id) => id !== h)) };
    const { took } = ed.cutTargets(), copied = ed.copyTargets(ed.copySelection());
    expect([took.atoms.size, took.shapes.size]).toEqual([5, 2]);
    expect([copied.atoms.size, copied.shapes.size]).toEqual([5, 2]);
  });
});
