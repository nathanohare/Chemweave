// @vitest-environment jsdom
//
// Outside review of the Canvas lows 21 and 22 pull requests: what they left wrong. One top-level describe per
// "Fixed" line of changes/b-outside-1237-1239.md, in that order; every drawing is built here. The drawings are
// textbook ones (sodium chloride and calcium chloride, hydroxide, a benzene ring, a four-carbon chain); the tests
// assert drawing geometry in bond lengths of the document's own style, counts and messages, not chemistry
// values, so no source is needed.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { LOCKED_WHY } from '../src/editor/can-run';
import { atomPickable } from '../src/editor/frames';
import { Renderer, withMeasure } from '../src/render/renderer';
import { Sketcher, type SketchHost } from '../src/editor/sketch';
import { bondTo } from '../src/chem/chemgeom';
import { plainMeasure } from '../src/chem/reaction';
import { ringAround } from '../src/chem/hapto';
import { counterionPartner } from '../src/chem/counterion';
import { arrowGaps, cleanUpArrow, pairOwner, pushArrow, pushEndAt, pushPins, symbolShown, type PushEnd } from '../src/chem/mechanism';
import { crowdingOf, freePlacement, templateById } from '../src/chem/templates';
import { flagOwners } from '../src/chem/chiral-flag';
import { buildSteps, keptText, planOf } from '../src/morph/clip';
import { AnimateDialog } from '../src/ui/animate-dialog';
import { arialWidth } from '../src/text-metrics';
import type { MorphStep } from '../src/model';
import type { Vec } from '../src/geom';
import ts from 'typescript';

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

const OLE = { id: 1, prog: 'Example.Document.1', hidden: true } as never;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const mainText = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const mainBody = (start: string): string => {
  const at = mainText.indexOf(start);
  expect(at, start).toBeGreaterThan(-1);
  return mainText.slice(at, mainText.indexOf('\n}\n', at) + 2);
};
const runnable = <T>(src: string, name: string, deps: Record<string, unknown>): T => {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
};
const arial = <T>(f: () => T) => withMeasure((t, z) => arialWidth(t, z), f);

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
/** A ring held in a locked or hidden Newman-style figure frame. */
function heldRing(how: 'locked' | 'hidden', at = { x: 200, y: 200 }) {
  const doc = new Doc();
  let ids: number[] = [];
  doc.edit('Draw', () => {
    ids = hexagon(doc, at.x, at.y, doc.style.bondLength);
    doc.addShape({ kind: 'rect', x1: at.x - 50, y1: at.y - 50, x2: at.x + 50, y2: at.y + 50, energy: {} as never, [how]: true, frame: { atoms: ids, captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never);
  });
  return { doc, ids };
}
const frameOf = (atoms: number[], captions: number[] = []) => ({ atoms, captions, arrows: [] as number[], shapes: [] as number[], padX: 4, padY: 4, fit: false });

// ---------------------------------------------------------------- salts

/** Sodium (+1), calcium (+2) and bromide or chloride (−1) typed as text boxes: the charge each box holds, by its text. */
const boxes = (doc: Doc) => (n: number) => { const c = doc.captions.get(n)!; return { x1: c.x, y1: c.y - 5, x2: c.x + 20, y2: c.y + 5 }; };
const chargeOf = (doc: Doc) => (n: number) => {
  const t = doc.captions.get(n)?.runs.map((r) => r.text).join('') ?? '';
  return t.startsWith('Na') ? 1 : t.startsWith('Ca') ? 2 : t.endsWith('-') ? -1 : null;
};
const typed = (doc: Doc, text: string, x: number, y: number, extra: object = {}) => doc.addCaption({ x, y, runs: [{ text }], justify: 'left', ...extra } as never).id;

describe('Salt grouping ▸ a group with a hidden or locked member is left alone and its whole charge counts', () => {
  it('does not pair a bromide with the sodium of a salt whose chloride is hidden', () => {
    const doc = new Doc();
    let br = 0;
    doc.edit('Draw', () => {
      doc.addAtom(300, 300, 17, { charge: -1, grp: 1, ole: OLE } as never);
      typed(doc, 'Na+', 100, 100, { grp: 1 });
      br = typed(doc, 'Br-', 130, 100);
    });
    expect(counterionPartner(doc, br, -1, boxes(doc), chargeOf(doc))).toBeNull();
  });
  it('does not pair a bromide with a salt held in a locked figure', () => {
    const doc = new Doc();
    let br = 0;
    doc.edit('Draw', () => {
      const cl = doc.addAtom(300, 300, 17, { charge: -1, grp: 1 } as never).id;
      doc.addShape({ kind: 'rect', x1: 280, y1: 280, x2: 320, y2: 320, energy: {} as never, locked: true, frame: frameOf([cl]) } as never);
      typed(doc, 'Na+', 100, 100, { grp: 1 });
      br = typed(doc, 'Br-', 130, 100);
    });
    expect(counterionPartner(doc, br, -1, boxes(doc), chargeOf(doc))).toBeNull();
  });
  it('reads a neutral drawn chloride and typed sodium as neutral under Lock Structures, so a bromide pairs with neither', () => {
    const doc = new Doc();
    let br = 0;
    doc.edit('Draw', () => {
      doc.addAtom(300, 300, 17, { charge: -1, grp: 1 } as never);
      typed(doc, 'Na+', 100, 100, { grp: 1 });
      br = typed(doc, 'Br-', 130, 100);
    });
    expect(counterionPartner(doc, br, -1, boxes(doc), chargeOf(doc), () => false)).toBeNull();
  });
  it('still pairs a bromide with a free sodium box', () => {
    const doc = new Doc();
    let br = 0, na = 0;
    doc.edit('Draw', () => { na = typed(doc, 'Na+', 100, 100); br = typed(doc, 'Br-', 130, 100); });
    expect(counterionPartner(doc, br, -1, boxes(doc), chargeOf(doc))?.caption).toBe(na);
  });
});

describe('Salt grouping ▸ a second chloride still completes calcium chloride when the first one is nearer', () => {
  it('pairs a re-typed calcium box with the loose chloride, not the chloride it is grouped with already', () => {
    const doc = new Doc();
    let ca = 0, grouped = 0, loose = 0;
    doc.edit('Draw', () => {
      ca = typed(doc, 'Ca2+', 100, 100, { grp: 1 });
      grouped = doc.addAtom(90, 100, 17, { charge: -1, grp: 1 } as never).id;
      loose = doc.addAtom(140, 100, 17, { charge: -1 } as never).id;
    });
    expect(counterionPartner(doc, ca, 2, boxes(doc), chargeOf(doc))?.atoms).toEqual([loose]);
    expect(grouped).not.toBe(loose);
  });
});

describe('Salt grouping ▸ the whole structure\'s group is read, not the group of the atom met first', () => {
  it('does not pair a sodium box with a structure of a salt group that has an atom added later', () => {
    const doc = new Doc();
    let na = 0;
    doc.edit('Draw', () => {
      // (an oxide drawn nearer the box, added to the structure after it was grouped: no group of its own, bonded to a grouped atom)
      const added = doc.addAtom(130, 100, 8, { charge: -1 } as never).id;
      const old = doc.addAtom(170, 100, 6, { grp: 1 } as never).id;
      doc.addBond(added, old, 1);
      typed(doc, 'K+', 400, 400, { grp: 1 });
      na = typed(doc, 'Na+', 100, 100);
    });
    expect(counterionPartner(doc, na, 1, boxes(doc), (n) => (n === na ? 1 : doc.captions.get(n)?.runs[0].text === 'K+' ? 1 : null))).toBeNull();
  });
});

// ---------------------------------------------------------------- Clean Up and Lock Structures

describe('Clean Up Reaction and Smart Clean ▸ a locked figure\'s structure and every structure under Lock Structures stay put', () => {
  /** A free two-atom reactant, a reaction arrow, and a ring product in a locked figure (far to the right, unevenly spaced). */
  function scheme() {
    const doc = new Doc();
    let ring: number[] = [];
    doc.edit('Draw', () => {
      const a = doc.addAtom(0, 100).id, b = doc.addAtom(14, 100).id;
      doc.addBond(a, b, 1);
      ring = hexagon(doc, 400, 100, doc.style.bondLength);
      doc.addArrow({ step: { reactants: ['a' + a], products: ['a' + ring[0]], above: [], below: [] }, tail: { x: 90, y: 100 }, head: { x: 130, y: 100 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 });
      doc.addShape({ kind: 'rect', x1: 350, y1: 50, x2: 450, y2: 150, energy: {} as never, locked: true, frame: frameOf(ring) } as never);
    });
    const where = () => ring.map((id) => { const a = doc.atoms.get(id)!; return [a.x, a.y]; });
    return { doc, ring, where };
  }
  it('leaves the atoms of a locked figure where they are', () => {
    const { doc, where } = scheme();
    const before = where();
    const { ed } = editor(doc);
    arial(() => ed.cleanUpReaction());
    expect(where()).toEqual(before);
  });
  it('does nothing under Lock Structures', () => {
    const { doc } = scheme();
    const before = JSON.stringify([...doc.atoms.values()].map((a) => [a.x, a.y]));
    const { ed } = editor(doc);
    ed.structuresLocked = true;
    expect(arial(() => ed.cleanUpReaction())).toBe(false);
    expect(arial(() => ed.cleanUpAndOrient([]))).toBe(false);
    expect(JSON.stringify([...doc.atoms.values()].map((a) => [a.x, a.y]))).toBe(before);
  });
});

// ---------------------------------------------------------------- lock messages

describe('Lock messages ▸ commands that work on structures say that they are locked', () => {
  const lockedCommand = (locked: boolean, selected: number, anything = false) => runnable<(n: string) => boolean>(mainBody('function lockedCommand('), 'lockedCommand', {
    editor: { structuresLocked: locked, sel: { atoms: { size: selected } }, hasSelection: () => anything || selected > 0 },
  });
  it('knows the commands that need atoms selected and would have said something else first', () => {
    const f = lockedCommand(true, 0);
    for (const name of ['match-focal-points', 'orient-like', 'clean-up', 'next-structure', 'prev-structure', 'smart-clean', 'clean-up-reaction', 'clean-up-reaction-orient']) expect(f(name), name).toBe(true);
    expect(f('copy')).toBe(false);
  });
  it('lets a command run when atoms are selected, but never a scheme layout', () => {
    const f = lockedCommand(true, 2);
    expect(f('clean-up')).toBe(false);
    expect(f('clean-up-reaction')).toBe(true);
  });
  it('command() asks before it gives a command\'s own reason', () => {
    const at = mainText.indexOf('function command(name: string)');
    const body = mainText.slice(at, at + 20000);
    expect(body.indexOf('lockedCommand(name)')).toBeGreaterThan(-1);
    expect(body.indexOf('lockedCommand(name)')).toBeLessThan(body.indexOf('whyCannotRun(name)'));
    expect(body).toContain('LOCKED_WHY');
    expect(LOCKED_WHY).toContain('locked');
  });
});

describe('Aromatic Rings ▸ with nothing selected under Lock Structures it says the structures are locked', () => {
  it('answers with the lock message, not "No aromatic rings here"', () => {
    const doc = new Doc();
    doc.edit('Draw', () => { hexagon(doc, 200, 200, doc.style.bondLength); });
    const { ed } = editor(doc);
    ed.structuresLocked = true;
    expect(ed.toggleAromaticCircles()).toBe(LOCKED_WHY);
  });
});

// ---------------------------------------------------------------- Check Figure for Journal

describe('Check Figure for Journal ▸ the Select message depends on what the issue touches', () => {
  /** A locked Newman-style figure holding only text (no atoms), and a free caption elsewhere. */
  function figure() {
    const doc = new Doc();
    let held = 0, free = 0;
    doc.edit('Draw', () => {
      held = typed(doc, 'Newman', 100, 100);
      free = typed(doc, 'Free', 400, 400);
      doc.addShape({ kind: 'rect', x1: 80, y1: 70, x2: 160, y2: 120, energy: {} as never, locked: true, frame: frameOf([], [held]) } as never);
      doc.addAtom(600, 600);
    });
    return { doc, held, free };
  }
  it('finds that an issue over a locked atom-free figure touches something held', () => {
    const { doc } = figure();
    const { ed } = editor(doc);
    expect(ed.touchesHeld([{ x1: 90, y1: 80, x2: 120, y2: 110 }])).toBe(true);
  });
  it('finds nothing held where a free picture part or caption is, even with a locked figure elsewhere', () => {
    const { doc } = figure();
    const { ed } = editor(doc);
    expect(ed.touchesHeld([{ x1: 395, y1: 380, x2: 440, y2: 410 }])).toBe(false);
  });
  it('counts a hidden atom and Lock Structures as held', () => {
    const doc = new Doc();
    doc.edit('Draw', () => { doc.addAtom(50, 50, 6, { ole: OLE } as never); doc.addAtom(300, 300); });
    const { ed } = editor(doc);
    expect(ed.touchesHeld([{ x1: 40, y1: 40, x2: 60, y2: 60 }])).toBe(true);
    expect(ed.touchesHeld([{ x1: 290, y1: 290, x2: 310, y2: 310 }])).toBe(false);
    ed.structuresLocked = true;
    expect(ed.touchesHeld([{ x1: 290, y1: 290, x2: 310, y2: 310 }])).toBe(true);
  });
  it('is what main.ts asks', () => {
    const at = mainText.indexOf('select: (where) => {');
    expect(mainText.slice(at, at + 1500)).toContain('editor.touchesHeld(where)');
  });
});

// ---------------------------------------------------------------- bonds under Lock Structures

describe('Bond and Chain tools ▸ a bond drawn near a locked structure under Lock Structures makes a new atom', () => {
  it('bondTo does not join an atom the caller refuses', () => {
    const doc = new Doc();
    let from!: ReturnType<Doc['addAtom']>, locked = 0;
    doc.edit('Draw', () => { from = doc.addAtom(0, 0); locked = doc.addAtom(14.4, 0).id; });
    const refuse = (id: number) => id !== locked;
    let to!: ReturnType<Doc['addAtom']>;
    doc.edit('Bond', () => { to = bondTo(doc, from, { x: 14.4, y: 0.5 }, 1, 'solid', 6, false, refuse); });
    expect(to.id).not.toBe(locked);
    expect(doc.degree(locked)).toBe(0);
  });
  it('the editor passes what Lock Structures holds to every bond it draws to a point', () => {
    const src = readFileSync(join(__dirname, '..', 'src/editor/editor.ts'), 'utf8');
    expect(src.split('this.pickableAtom);').length - 1).toBeGreaterThanOrEqual(4);
  });
});

// ---------------------------------------------------------------- ring pick

describe('Right-click ring pick ▸ a hidden atom inside a visible ring does not hide it', () => {
  it('picks the six-membered ring when a hidden shortcut atom is bonded to alternate vertices', () => {
    const doc = new Doc();
    let ring: number[] = [];
    doc.edit('Draw', () => {
      ring = hexagon(doc, 200, 200, doc.style.bondLength);
      const hub = doc.addAtom(200, 200, 6, { ole: OLE } as never).id;
      for (const i of [0, 2, 4]) doc.addBond(hub, ring[i], 1);
    });
    const got = ringAround(doc, { x: 200 + 5, y: 200 + 1 }, (id) => atomPickable(doc, id));
    expect(got && [...got].sort((a, b) => a - b)).toEqual([...ring].sort((a, b) => a - b));
  });
});

// ---------------------------------------------------------------- arrows

/** A bare atom (no label to hit) with a bar lone pair 0.3 bond lengths out to the right, and an unbonded carbon two bonds on. */
function pairScene(extra: (doc: Doc, o: number) => void = () => undefined) {
  const doc = new Doc();
  const L = doc.style.bondLength;
  let o = 0, bar = 0, c = 0;
  doc.edit('Draw', () => {
    o = doc.addAtom(100, 100, 6).id;
    doc.addBond(o, doc.addAtom(100 - L * 0.5, 100 - L * 0.87, 6).id, 1);
    c = doc.addAtom(100 + 2 * L, 100, 6).id;
    doc.addBond(c, doc.addAtom(100 + 3 * L, 100, 6).id, 1);
    bar = doc.addShape({ kind: 'symbol', symbol: 'LonePairBar', x1: 100 + 0.3 * L - 1.12, y1: 97, x2: 100 + 0.3 * L + 1.12, y2: 103 }).id;
    extra(doc, o);
  });
  return { doc, L, o, bar, c, m: plainMeasure(doc) };
}

describe('Clean Up Arrow ▸ the wide search is for tails, for electrons, on the outer side of their atom', () => {
  it('does not take a head 12 points from a circled plus for the atom the plus sits on', () => {
    const doc = new Doc();
    doc.edit('Draw', () => {
      doc.addBond(doc.addAtom(100, 100, 6).id, doc.addAtom(86, 100, 6).id, 1);
      doc.addShape({ kind: 'symbol', symbol: 'CirclePlus', x1: 93, y1: 92, x2: 99, y2: 98 });
    });
    const m = plainMeasure(doc);
    const r = { tail: { x: 86, y: 100 }, head: { x: 108, y: 84 }, sweep: 1 };
    expect(cleanUpArrow(doc, m, r)?.end).toMatchObject({ kind: 'point' });
    // (and as a tail it is not electrons to start from)
    expect(pushEndAt(doc, m, { x: 108, y: 84 }, true).kind).toBe('point');
  });
  it('does not take a point on the far side of the atom from its lone pair for a tail from it', () => {
    const { doc, m, L } = pairScene();
    expect(pushEndAt(doc, m, { x: 100 - 0.3 * L - 12, y: 100 }, true)).toMatchObject({ kind: 'point' });
  });
  it('still takes a tail beyond the pair, on its outer side', () => {
    const { doc, m, L, bar } = pairScene();
    expect(pushEndAt(doc, m, { x: 100 + 0.3 * L + 12, y: 100 }, true)).toEqual({ kind: 'pair', id: bar });
  });
});

describe('Clean Up Arrow ▸ a wide-gap tail near the middle of two atoms still finds its lone pair', () => {
  it('reads a tail that lands near the midpoint of oxygen and a carbon two bonds away as starting at the bar', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let bar = 0;
    doc.edit('Draw', () => {
      doc.addBond(doc.addAtom(100, 100, 6).id, doc.addAtom(100 - L, 100, 6).id, 1);
      doc.addBond(doc.addAtom(100 + 2 * L, 100, 6).id, doc.addAtom(100 + 3 * L, 100, 6).id, 1);
      bar = doc.addShape({ kind: 'symbol', symbol: 'LonePairBar', x1: 100 + 4.32 - 1.12, y1: 97, x2: 100 + 4.32 + 1.12, y2: 103 }).id;
    });
    // (a tail drawn with a 10-point gap: 1 point from the middle of the two atoms, 11 from the bar)
    expect(pushEndAt(doc, plainMeasure(doc), { x: 100 + L + 1.04, y: 100 }, true)).toEqual({ kind: 'pair', id: bar });
  });
});

describe('Clean Up Arrow ▸ a lone pair or dot of a hidden or locked figure is not an arrow\'s tail', () => {
  it('passes over a hidden lone pair, in the narrow and the wide reach', () => {
    const { doc, m, L } = pairScene((d) => { d.addShape({ kind: 'symbol', symbol: 'LonePair', x1: 100 - 1.12, y1: 100 - 0.3 * 14.4 - 1, x2: 100 + 1.12, y2: 100 - 0.3 * 14.4 + 1, hidden: true }); });
    const [first] = [...doc.shapes.values()];
    doc.edit('hide the bar', () => doc.updateShape(first.id, { hidden: true }));
    expect(pushEndAt(doc, m, { x: 100 + 0.3 * L, y: 100 }, true).kind).not.toBe('pair');
    expect(pushEndAt(doc, m, { x: 100 + 0.3 * L + 12, y: 100 }, true).kind).not.toBe('pair');
  });
  it('passes over a lone pair on an atom of a locked figure', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    doc.edit('Draw', () => {
      const o = doc.addAtom(100, 100, 6).id;
      const n = doc.addAtom(100 - L, 100, 6).id;
      doc.addBond(o, n, 1);
      doc.addShape({ kind: 'rect', x1: 60, y1: 60, x2: 140, y2: 140, energy: {} as never, locked: true, frame: frameOf([o, n]) } as never);
      doc.addShape({ kind: 'symbol', symbol: 'LonePairBar', x1: 100 + 0.3 * L - 1.12, y1: 97, x2: 100 + 0.3 * L + 1.12, y2: 103 });
    });
    const bar = [...doc.shapes.values()].find((s) => s.symbol === 'LonePairBar')!;
    expect(symbolShown(doc, bar)).toBe(false);
    expect(pushEndAt(doc, plainMeasure(doc), { x: 100 + 0.3 * L + 12, y: 100 }, true).kind).toBe('point');
  });
});

describe('Make S-Shaped Arrow and Attach to Structure ▸ an arrow tail drawn with a wide gap is stuck to its lone pair\'s atom', () => {
  /** An arrow from oxygen's bar to the carbon, drawn with a 10-point gap and then read with the automatic one. */
  function wide() {
    const was = arrowGaps.start;
    const s = pairScene();
    try {
      arrowGaps.start = 10;
      const p = pushArrow(s.doc, s.m, { kind: 'pair', id: s.bar } as PushEnd, { kind: 'atom', id: s.c } as PushEnd)!;
      s.doc.edit('arrow', () => s.doc.addArrow({
        tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}),
        headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5,
      }));
    } finally { arrowGaps.start = was; }
    arrowGaps.start = null;
    return { ...s, arrow: [...s.doc.arrows.values()][0] };
  }
  it('Attach to Structure pins the tail to the oxygen', () => {
    const w = wide();
    const { ed } = editor(w.doc);
    ed.selectOnly({ kind: 'arrow', id: w.arrow.id });
    expect(ed.attachArrows()).toBe(1);
    // (read as no pair, the tail near the middle of two atoms was taken for a gap between them)
    expect(w.doc.arrows.get(w.arrow.id)!.pin?.tail).toMatchObject({ on: 'atom' });
    expect(w.doc.arrows.get(w.arrow.id)!.pin?.tail?.ref[0]).toBe(w.o);
  });
  it('the editor asks for a drawn tail in both commands, not in the live drag snap', () => {
    const src = readFileSync(join(__dirname, '..', 'src/editor/editor.ts'), 'utf8');
    expect(src).toContain('const from = tailEnd(doc, pushEndAt(doc, m, r.tail, true), r.tail);');
    expect(src).toContain('start: tailEnd(doc, pushEndAt(doc, m, r.tail, true), r.tail)');
    expect(pushPins).toBeDefined();
  });
});

// ---------------------------------------------------------------- the pen

describe('Sketch ▸ a letter bigger than a bond written over a locked figure\'s atom is refused', () => {
  const arc = (cx: number, cy: number, rx: number, ry: number, from: number, to: number): Vec[] =>
    Array.from({ length: 21 }, (_, i) => { const a = (from + ((to - from) * i) / 20) * Math.PI / 180; return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) }; });
  function write(how: 'locked' | 'free', size: number) {
    const { doc, ids } = how === 'locked' ? heldRing('locked') : (() => { const d = new Doc(); let i: number[] = []; d.edit('Draw', () => { i = hexagon(d, 200, 200, d.style.bondLength); }); return { doc: d, ids: i }; })();
    const said: string[] = [], labelled: number[] = [];
    const h: SketchHost = { doc, label: (id) => { labelled.push(id); }, atomKey: () => {}, setHot: () => {}, done: () => {}, repaint: () => {}, say: (m) => { said.push(m); }, locked: () => false };
    const sk = new Sketcher(h);
    const at = doc.atoms.get(ids[0])!;
    const before = doc.atoms.size;
    sk.stroke(arc(0.5, 0.5, 0.42, 0.5, -100, 260).map((p) => ({ x: at.x - size / 2 + p.x * size, y: at.y - size / 2 + p.y * size })));
    sk.flush();
    return { doc, said, labelled, grew: doc.atoms.size - before };
  }
  it('says the figure is locked and draws nothing', () => {
    const r = write('locked', 1.2 * 14.4);
    expect(r.said.join(' ')).toContain('locked figure');
    expect(r.grew).toBe(0);
  });
});

// ---------------------------------------------------------------- templates

describe('Templates ▸ a vertex that lands on a locked figure\'s atom counts as crowding', () => {
  it('scores a placement on a locked atom as crowded, and one on a free atom as shared', () => {
    const t = templateById('cyclohexane') ?? templateById('benzene');
    expect(t).toBeDefined();
    const place = (how: 'locked' | 'free') => {
      const doc = new Doc();
      const L = doc.style.bondLength;
      const pl = freePlacement({ x: 100, y: 100 }, L);
      const first = { x: 100 + t!.atoms[0][0] * L, y: 100 + t!.atoms[0][1] * L };
      doc.edit('Draw', () => {
        const a = doc.addAtom(first.x, first.y).id;
        if (how === 'locked') doc.addShape({ kind: 'rect', x1: first.x - 20, y1: first.y - 20, x2: first.x + 20, y2: first.y + 20, energy: {} as never, locked: true, frame: frameOf([a]) } as never);
      });
      return crowdingOf(doc, t!, pl, new Set());
    };
    expect(place('locked')).toBeGreaterThan(place('free'));
  });
});

// ---------------------------------------------------------------- Animate Reaction

describe('Animate Reaction ▸ a pairing of "your pairs only" says the other atoms stay unpaired', () => {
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
  it('marks an exact step that kept some of its pairing', () => arial(() => {
    const { doc, A, B } = twoChains();
    const [step] = buildSteps(doc, planOf(doc), renderer(), [{ exact: true, pairs: [[A[0], B[0]]], shifts: [[A[0], A[1], B[2]]] }]);
    expect(step.kept).toBe(true);
    expect(step.keptExact).toBe(true);
    expect(keptText(step)).toContain('the other atoms stay unpaired');
  }));
  it('keeps the old wording for a pairing that is not exact', () => arial(() => {
    const { doc, A, B } = twoChains();
    const [step] = buildSteps(doc, planOf(doc), renderer(), [{ pairs: [[A[0], B[0]]], shifts: [[A[0], A[1], B[2]]] }]);
    expect(step.keptExact).toBeUndefined();
    expect(keptText(step)).toContain('the other atoms are paired automatically');
  }));
  it('says so in the window', () => arial(() => {
    const { doc, A, B } = twoChains();
    const morph: MorphStep = { exact: true, pairs: [[A[0], B[0]]], shifts: [[A[0], A[1], B[2]]] };
    doc.edit('Pairing', () => { const arrow = [...doc.arrows.values()][0]; doc.updateArrow(arrow.id, { morph }); });
    const hooks = { doc: () => doc, renderer, selectedAtoms: () => new Set<number>(), setMorph: () => { throw new Error('no arrow'); }, name: () => 'scheme', flash: () => undefined, onSlide: () => false, putOnSlide: () => undefined };
    const dlg = new AnimateDialog(hooks as never);
    dlg.open();
    const text = [...document.querySelectorAll('.animate-error')].map((n) => n.textContent).join(' ');
    dlg.close();
    expect(text).toContain('the other atoms stay unpaired');
    expect(text).not.toContain('are paired automatically');
  }));
});

describe('Animate Reaction ▸ a 3-D turn step says the saved pairing is kept only when a pair of it was used', () => {
  /** The same four-atom chain drawn twice with 3-D positions, as a turn step, and one more atom beside them. */
  function turn() {
    const doc = new Doc();
    const groups: number[][] = [[], []];
    let stray = 0;
    doc.edit('Draw', () => {
      groups.forEach((g, k) => {
        const xyz: [number, number, number][] = [[0, 0, 0], [1.5, 0, 0], [2, 1.4, 0], [3.5, 1.4, k ? 1 : 0.5]];
        xyz.forEach((v, i) => { const id = doc.addAtom(100 + k * 200 + i * 14, 100 + (i % 2) * 8, 6).id; doc.updateAtom(id, { xyz: v }); g.push(id); });
        for (let i = 0; i < 3; i++) doc.addBond(g[i], g[i + 1], 1);
      });
      stray = doc.addAtom(900, 900, 6).id;
    });
    return { doc, stray, plan: { groups, arrows: [null], kinds: ['turn' as const], poses: [null, null] } };
  }
  const build = (morph: MorphStep) => {
    const { doc, plan } = turn();
    return arial(() => buildSteps(doc, plan, new Renderer(document.createElement('canvas'), document.createElement('canvas')), [morph]))[0];
  };
  it('does not say it for a shift, which a 3-D turn does not read, beside a stray pair', () => {
    const { stray, plan } = turn();
    const g = plan.groups;
    const step = build({ pairs: [[g[0][0], stray]], shifts: [[g[0][0], g[0][1], g[0][2]]] });
    expect(step.error).toContain('is not in the product');
    expect(step.kind).toBe('turn');
    expect(step.kept).toBeFalsy();
  });
  it('says it when a pair of the saved pairing was used', () => {
    const { stray, plan } = turn();
    const g = plan.groups;
    const step = build({ pairs: [[g[0][0], g[1][0]], [g[0][1], stray]] });
    expect(step.error).toContain('is not in the product');
    expect(step.kept).toBe(true);
  });
});

// ---------------------------------------------------------------- symbols beside held atoms

describe('Lone pairs and signs ▸ one beside a hidden or locked atom is not credited to a visible neighbour', () => {
  it('gives a pair nearer a locked atom than a free one to neither', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let pair = 0, free = 0;
    doc.edit('Draw', () => {
      const held = doc.addAtom(100, 100, 8).id;
      doc.addShape({ kind: 'rect', x1: 60, y1: 60, x2: 140, y2: 140, energy: {} as never, locked: true, frame: frameOf([held]) } as never);
      free = doc.addAtom(100 + 0.7 * L, 100, 8).id;
      pair = doc.addShape({ kind: 'symbol', symbol: 'LonePair', x1: 100 + 0.2 * L - 1.12, y1: 100, x2: 100 + 0.2 * L + 1.12, y2: 100 }).id;
    });
    expect(pairOwner(doc, doc.shapes.get(pair)!)).toBeNull();
    expect(symbolShown(doc, doc.shapes.get(pair)!)).toBe(false);
    expect(free).toBeGreaterThan(0);
  });
  it('still gives a pair beside a free atom, with a hidden one further off, to the free one', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let pair = 0, free = 0;
    doc.edit('Draw', () => {
      doc.addAtom(100 + 0.65 * L, 100, 8, { ole: OLE } as never);
      free = doc.addAtom(100, 100, 8).id;
      pair = doc.addShape({ kind: 'symbol', symbol: 'LonePair', x1: 100 + 0.2 * L - 1.12, y1: 100, x2: 100 + 0.2 * L + 1.12, y2: 100 }).id;
    });
    expect(pairOwner(doc, doc.shapes.get(pair)!)).toBe(free);
  });
});

// ---------------------------------------------------------------- Draw Next Intermediate alongside

describe('Draw Next Intermediate ▸ a flip to bring a structure alongside does not stretch a third new bond', () => {
  it('keeps the flip from being chosen when it lengthens a link', () => {
    const src = readFileSync(join(__dirname, '..', 'src/chem/push-electrons.ts'), 'utf8');
    expect(src).toContain('longest(mirrored) <= longest(placed)');
  });
});

// ---------------------------------------------------------------- chiral flags

describe('Chiral flags ▸ a loose flag beside a hidden or locked figure belongs to none of its structures', () => {
  function flagged(how: 'locked' | 'free') {
    const doc = new Doc();
    let flag = 0, a = 0;
    doc.edit('Draw', () => {
      a = doc.addAtom(100, 100, 6).id;
      const b = doc.addAtom(114, 100, 6).id;
      doc.addBond(a, b, 1);
      if (how === 'locked') doc.addShape({ kind: 'rect', x1: 60, y1: 60, x2: 160, y2: 140, energy: {} as never, locked: true, frame: frameOf([a, b]) } as never);
      flag = doc.addShape({ kind: 'symbol', symbol: 'Absolute', x1: 100, y1: 120, x2: 130, y2: 130 }).id;
      doc.updateShape(flag, { pin: undefined });
    });
    return { doc, flag, a };
  }
  it('is not given to the locked figure\'s structure', () => {
    const { doc } = flagged('locked');
    expect(flagOwners(doc).size).toBe(0);
  });
  it('is still given to a free structure beside it', () => {
    const { doc, flag, a } = flagged('free');
    expect(flagOwners(doc).get(Math.min(...doc.fragmentOf(a)))?.id).toBe(flag);
  });
});
