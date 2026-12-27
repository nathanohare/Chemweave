// @vitest-environment jsdom
//
// Outside review of #1253 (Canvas: locked and hidden figures, electron-pushing arrows, salts, Lock Structures, chiral
// flags): what it left wrong. One top-level describe per "Fixed" line of changes/b-outside3-1253.md, in that order; every
// drawing is built here. The drawings are textbook ones (methoxide and bromomethane, a benzene ring, short carbon
// chains, typed sodium, potassium and halide ions); the tests assert drawing geometry in bond lengths of the
// document's own style, counts and messages, not chemistry values, so no source is needed.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc, type MorphStep } from '../src/model';
import { Editor } from '../src/editor/editor';
import { LOCKED_WHY } from '../src/editor/can-run';
import { Renderer, withMeasure } from '../src/render/renderer';
import { sproutDir } from '../src/chem/chemgeom';
import { planCleanUp } from '../src/chem/scheme-layout';
import { CYCLE_PRESETS, buildCycle } from '../src/chem/cycles';
import { makeSmart } from '../src/chem/smart-scheme';
import { plainMeasure } from '../src/chem/reaction';
import { counterionPartner } from '../src/chem/counterion';
import { cleanUpArrow, gapAt, pairsOn, pushArrow, pushEndAt, pushPins, type PushEnd } from '../src/chem/mechanism';
import { arrowEnd, productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { flagOwners } from '../src/chem/chiral-flag';
import { writeCdxml } from '../src/io/cdxml-write';
import { buildSteps } from '../src/morph/clip';
import { arialWidth } from '../src/text-metrics';
import { dist } from '../src/geom';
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
});
afterEach(() => { document.body.innerHTML = ''; });

const OLE = { id: 1, prog: 'Example.Document.1', hidden: true } as never;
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
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  return ed;
}
/** A hexagon of carbons (`r` from its middle) with alternate double bonds, at (cx, cy). */
function hexagon(doc: Doc, cx: number, cy: number, r: number): number[] {
  const ids: number[] = [];
  for (let i = 0; i < 6; i++) ids.push(doc.addAtom(cx + r * Math.cos((i * Math.PI) / 3), cy + r * Math.sin((i * Math.PI) / 3)).id);
  for (let i = 0; i < 6; i++) doc.addBond(ids[i], ids[(i + 1) % 6], i % 2 ? 1 : 2);
  return ids;
}
const frameOf = (atoms: number[], captions: number[] = []) => ({ atoms, captions, arrows: [] as number[], shapes: [] as number[], padX: 4, padY: 4, fit: false });
/** A locked (or hidden) figure frame round these atoms. */
const heldFrame = (doc: Doc, atoms: number[], how: 'locked' | 'hidden' = 'locked') => {
  const pts = atoms.map((id) => doc.atoms.get(id)!);
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  return doc.addShape({ kind: 'rect', x1: Math.min(...xs) - 10, y1: Math.min(...ys) - 10, x2: Math.max(...xs) + 10, y2: Math.max(...ys) + 10, energy: {} as never, [how]: true, frame: frameOf(atoms) } as never).id;
};
const ARROW = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;
const reactionArrow = (doc: Doc, x1: number, x2: number, y: number) => doc.addArrow({ tail: { x: x1, y }, head: { x: x2, y }, ...ARROW }).id;
function pushTo(doc: Doc, from: PushEnd, to: PushEnd): void {
  const p = pushArrow(doc, plainMeasure(doc), from, to)!;
  doc.edit('arrow', () => doc.addArrow({ ...ARROW, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p) }));
}

// ---------------------------------------------------------------- 1. arrow heads at a forming bond

/** An atom at (100, 100) bonded up and left, its lone pair bar 0.3 bond lengths to its right, and an atom two bond lengths right (bare, so no label is in the way). */
function pairScene() {
  const doc = new Doc();
  const L = doc.style.bondLength;
  let o = 0, bar = 0, c = 0;
  doc.edit('Draw', () => {
    o = doc.addAtom(100, 100, 6).id;
    doc.addBond(o, doc.addAtom(100 - L * 0.5, 100 - L * 0.87, 6).id, 1);
    c = doc.addAtom(100 + 2 * L, 100, 6).id;
    doc.addBond(c, doc.addAtom(100 + 3 * L, 100, 6).id, 1);
    bar = doc.addShape({ kind: 'symbol', symbol: 'LonePairBar', x1: 100 + 0.3 * L - 1.12, y1: 97, x2: 100 + 0.3 * L + 1.12, y2: 103 }).id;
  });
  return { doc, L, o, bar, c, m: plainMeasure(doc) };
}

describe('Clean Up Arrow ▸ a head at the middle of two atoms points at the bond forming there, even with a lone pair of one of them in reach', () => {
  it('reads the head at the gap as the gap, not as the atom whose pair is in reach', () => {
    const { doc, m, L, o, c } = pairScene();
    expect(pushEndAt(doc, m, { x: 100 + L, y: 100 }, 'head')).toEqual({ kind: 'gap', a1: o, a2: c });
  });
  it('cleans up an arrow from the bar to that gap as one that forms the bond', () => {
    const { doc, m, L, o, c } = pairScene();
    const r = { tail: { x: 100 + 0.3 * L + 3, y: 100 - 2 }, head: { x: 100 + L, y: 100 + 1 }, sweep: 1 };
    expect(cleanUpArrow(doc, m, r)?.end).toEqual({ kind: 'gap', a1: o, a2: c });
  });
  it('reads a drawn arrow\'s head there as the gap when electron-pushing arrows are read', () => {
    const { doc, m, L, o, c } = pairScene();
    let id = 0;
    doc.edit('arrow', () => { id = doc.addArrow({ ...ARROW, tail: { x: 100 + 0.3 * L + 3, y: 100 - 2 }, head: { x: 100 + L, y: 100 + 1 }, sweep: 1 }).id; });
    expect(arrowEnd(doc, m, doc.arrows.get(id)!, 'head')).toEqual({ kind: 'gap', a1: o, a2: c });
  });
  it('reads a head that is on the bar and at the middle of its atom and another as the gap too', () => {
    // (the atom and another 1.2 bond lengths off: the middle of the two is 0.15 bond lengths from a head on the bar's side)
    const doc = new Doc();
    const L = doc.style.bondLength;
    let o = 0, c = 0;
    doc.edit('Draw', () => {
      o = doc.addAtom(100, 100, 6).id;
      c = doc.addAtom(100 + 1.2 * L, 100, 6).id;
      doc.addShape({ kind: 'symbol', symbol: 'LonePairBar', x1: 100 + 0.3 * L - 1.12, y1: 97, x2: 100 + 0.3 * L + 1.12, y2: 103 });
    });
    const m = plainMeasure(doc);
    expect(pushEndAt(doc, m, { x: 100 + 0.45 * L, y: 100 }, 'head')).toEqual({ kind: 'gap', a1: o, a2: c });
    // (a head on the bar with no atom to bond to still points at the pair)
    doc.edit('Move', () => doc.moveAtoms([c], 0, 5 * L));
    expect(pushEndAt(doc, m, { x: 100 + 0.3 * L, y: 100 }, 'head').kind).toBe('pair');
  });
  it('still reads a tail there as starting at the bar', () => {
    const { doc, m, L, bar } = pairScene();
    expect(pushEndAt(doc, m, { x: 100 + L, y: 100 }, 'tail')).toEqual({ kind: 'pair', id: bar });
  });
});

// ---------------------------------------------------------------- 2. Draw Next Intermediate and a locked figure

describe('Draw Next Intermediate ▸ the lone pairs and circled charges of a locked figure\'s atoms are kept in the next drawing', () => {
  it('keeps the oxygen\'s other lone pairs when a locked methoxide attacks bromomethane', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let o = 0, c = 0, br = 0;
    doc.edit('Draw', () => {
      o = doc.addAtom(100, 100, 8, { charge: -1 } as never).id;
      const me = doc.addAtom(100 - L, 100, 6).id;
      doc.addBond(o, me, 1);
      heldFrame(doc, [o, me]);
      for (const [dx, dy] of [[0, -0.3], [0, 0.3], [-0.2, -0.25]]) doc.addShape({ kind: 'symbol', symbol: 'LonePair', x1: 100 + dx * L - 1, y1: 100 + dy * L - 1, x2: 100 + dx * L + 1, y2: 100 + dy * L + 1 });
      c = doc.addAtom(100 + 2 * L, 100, 6).id;
      br = doc.addAtom(100 + 3 * L, 100, 35).id;
      doc.addBond(c, br, 1);
      // (the drawing shows a neutral atom's pairs, so the next one does too)
      doc.addShape({ kind: 'symbol', symbol: 'LonePair', x1: 100 + 3 * L - 1, y1: 100 - 0.3 * L - 1, x2: 100 + 3 * L + 1, y2: 100 - 0.3 * L + 1 });
    });
    pushTo(doc, { kind: 'atom', id: o }, { kind: 'gap', a1: o, a2: c });
    pushTo(doc, { kind: 'bond', id: doc.bondBetween(c, br)!.id }, { kind: 'atom', id: br });
    const out = productDrawing(doc, readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())))!;
    expect(out.bondBetween(o, c)).toBeTruthy();
    const at = out.atoms.get(o)!;
    const onO = [...out.shapes.values()].filter((s) => s.symbol === 'LonePair' && dist({ x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 }, at) < 0.7 * L);
    expect(onO.length).toBe(2);
  });
});

// ---------------------------------------------------------------- 3. chiral flags

describe('Chiral flags ▸ a loose flag is saved in CDXML with the structure the molfile gives it, and a hidden one is no structure\'s', () => {
  /** Structure A (two carbons) with a flag of its own, structure B (three carbons) below, and a loose flag just under A. */
  function twoStructures(hideLoose = false) {
    const doc = new Doc();
    let loose = 0, b = 0;
    doc.edit('Draw', () => {
      const a = doc.addAtom(100, 100, 6).id;
      doc.addBond(a, doc.addAtom(114, 100, 6).id, 1);
      // (stuck to A as it is put in)
      doc.addShape({ kind: 'symbol', symbol: 'Absolute', x1: 100, y1: 82, x2: 130, y2: 92 });
      b = doc.addAtom(100, 140, 6).id;
      const b2 = doc.addAtom(114, 140, 6).id;
      doc.addBond(b, b2, 1);
      doc.addBond(b2, doc.addAtom(128, 140, 6).id, 1);
      loose = doc.addShape({ kind: 'symbol', symbol: 'Racemic', x1: 100, y1: 105, x2: 130, y2: 115, ...(hideLoose ? { hidden: true } : {}) }).id;
    });
    // (stuck to a structure as it is put in: made loose again)
    doc.edit('Unpin', () => doc.updateShape(loose, { pin: undefined }));
    return { doc, loose, b };
  }
  it('gives the loose flag to the structure that has none, and writes it in that structure\'s fragment, not the nearer one\'s', () => {
    const { doc, loose, b } = twoStructures();
    expect(flagOwners(doc).get(Math.min(...doc.fragmentOf(b)))?.id).toBe(loose);
    const x = new DOMParser().parseFromString(writeCdxml(doc), 'text/xml');
    const g = [...x.getElementsByTagName('graphic')].find((e) => e.getAttribute('id') === String(loose) || e.getAttribute('SymbolType') === 'Racemic');
    expect(g?.parentElement?.tagName).toBe('fragment');
    expect([...g!.parentElement!.children].filter((n) => n.tagName === 'n').length).toBe(3);
  });
  it('gives a hidden flag that is stuck to an atom to no structure either', () => {
    const { doc } = twoStructures();
    const stuck = [...doc.shapes.values()].find((x) => x.symbol === 'Absolute')!;
    expect(stuck.pin?.on).toBe('atom');
    expect([...flagOwners(doc).values()].map((x) => x.symbol)).toContain('Absolute');
    doc.edit('Hide', () => doc.updateShape(stuck.id, { hidden: true }));
    expect([...flagOwners(doc).values()].map((x) => x.symbol)).not.toContain('Absolute');
  });
  it('gives a hidden loose flag to no structure', () => {
    const { doc, loose } = twoStructures(true);
    expect(doc.shapes.get(loose)?.pin).toBeUndefined();
    expect([...flagOwners(doc).values()].map((s) => s.symbol)).toEqual(['Absolute']);
  });
});

// ---------------------------------------------------------------- 4–5. salts

/** Text boxes holding ions, and the charge each holds by its text. */
const boxes = (doc: Doc) => (n: number) => { const c = doc.captions.get(n)!; return { x1: c.x, y1: c.y - 5, x2: c.x + 20, y2: c.y + 5 }; };
const chargeOf = (doc: Doc) => (n: number) => {
  const t = doc.captions.get(n)?.runs.map((r) => r.text).join('') ?? '';
  return t.startsWith('Na') || t.startsWith('K') ? 1 : t.endsWith('-') ? -1 : null;
};
const typed = (doc: Doc, text: string, x: number, y: number, extra: object = {}) => doc.addCaption({ x, y, runs: [{ text }], justify: 'left', ...extra } as never).id;

describe('Salt grouping ▸ a salt counts the charge of an atom added to its structure after grouping, and is left alone when a grouped arrow or shape is locked or hidden', () => {
  it('reads potassium and a structure that gained an oxide after grouping as neutral, so a chloride does not pair with the potassium', () => {
    const doc = new Doc();
    let cl = 0;
    doc.edit('Draw', () => {
      const old = doc.addAtom(300, 300, 6, { grp: 1 } as never).id;
      doc.addBond(old, doc.addAtom(314, 300, 8, { charge: -1 } as never).id, 1);
      typed(doc, 'K+', 100, 100, { grp: 1 });
      cl = typed(doc, 'Cl-', 130, 100);
    });
    expect(counterionPartner(doc, cl, -1, boxes(doc), chargeOf(doc))).toBeNull();
  });
  it('leaves a group with a locked shape in it alone', () => {
    const doc = new Doc();
    let br = 0;
    doc.edit('Draw', () => {
      typed(doc, 'Na+', 100, 100, { grp: 1 });
      doc.addShape({ kind: 'rect', x1: 300, y1: 300, x2: 320, y2: 320, locked: true, grp: 1 } as never);
      br = typed(doc, 'Br-', 130, 100);
    });
    expect(counterionPartner(doc, br, -1, boxes(doc), chargeOf(doc))).toBeNull();
  });
  it('leaves a group with a hidden arrow in it alone', () => {
    const doc = new Doc();
    let br = 0;
    doc.edit('Draw', () => {
      typed(doc, 'Na+', 100, 100, { grp: 1 });
      doc.addArrow({ tail: { x: 300, y: 300 }, head: { x: 340, y: 300 }, ...ARROW, hidden: true, grp: 1 } as never);
      br = typed(doc, 'Br-', 130, 100);
    });
    expect(counterionPartner(doc, br, -1, boxes(doc), chargeOf(doc))).toBeNull();
  });
  it('still pairs a bromide with a grouped sodium whose group holds nothing held', () => {
    const doc = new Doc();
    let br = 0, na = 0;
    doc.edit('Draw', () => {
      na = typed(doc, 'Na+', 100, 100, { grp: 1 });
      doc.addShape({ kind: 'rect', x1: 300, y1: 300, x2: 320, y2: 320, grp: 1 } as never);
      br = typed(doc, 'Br-', 130, 100);
    });
    expect(counterionPartner(doc, br, -1, boxes(doc), chargeOf(doc))?.caption).toBe(na);
  });
});

describe('Salt grouping ▸ typing an ion beside a large grouped structure looks at its group once, not once per atom', () => {
  it('visits the drawing\'s atoms a few times at most for a 400-atom grouped chain', () => {
    const doc = new Doc();
    const N = 400;
    let na = 0;
    doc.edit('Draw', () => {
      let prev = doc.addAtom(130, 100, 8, { charge: -1, grp: 2 } as never).id;
      for (let i = 1; i < N; i++) { const a = doc.addAtom(130 + 14 * i, 100, 6, { grp: 2 } as never).id; doc.addBond(prev, a, 1); prev = a; }
      na = typed(doc, 'Na+', 100, 100);
    });
    let n = 0;
    const real = doc.atoms.values.bind(doc.atoms);
    (doc.atoms as unknown as { values: () => Iterable<unknown> }).values = function* () { for (const a of real()) { n++; yield a; } };
    const got = counterionPartner(doc, na, 1, boxes(doc), chargeOf(doc));
    expect(got?.atoms.length).toBe(N);
    expect(n).toBeLessThan(5 * N);
  });
});

// ---------------------------------------------------------------- 6. scheme layout

describe('Clean Up Reaction ▸ a structure shared with a step that has a locked structure stays where it is, the steps after it are still laid out, and a step left as it is is said so', () => {
  it('leaves the middle structure of A → B → C put when C is in a locked figure', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let b: number[] = [];
    doc.edit('Draw', () => {
      const a1 = doc.addAtom(0, 100).id, a2 = doc.addAtom(L, 100).id;
      doc.addBond(a1, a2, 1);
      reactionArrow(doc, 35, 72, 100);
      // (B drawn off the line, where Clean Up Reaction would bring it in)
      b = hexagon(doc, 110, 125, L);
      reactionArrow(doc, 150, 190, 100);
      const c = hexagon(doc, 230, 100, L);
      heldFrame(doc, c);
    });
    const where = () => JSON.stringify(b.map((id) => { const a = doc.atoms.get(id)!; return [a.x, a.y]; }));
    const before = where();
    const ed = editor(doc);
    arial(() => ed.cleanUpReaction());
    expect(where()).toBe(before);
  });
  /** A → B → C, the one at `held` ('A' or 'C') in a locked figure, B drawn off the line of the arrows, each a hexagon. */
  function chain(held: 'A' | 'C') {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let a: number[] = [], b: number[] = [], c: number[] = [], arrow1 = 0;
    doc.edit('Draw', () => {
      a = hexagon(doc, 20, 100, L);
      arrow1 = reactionArrow(doc, 45, 80, 100);
      b = hexagon(doc, 120, 125, L);
      reactionArrow(doc, 155, 205, 100);
      c = hexagon(doc, 240, 100, L);
      heldFrame(doc, held === 'A' ? a : c);
    });
    const where = (ids: number[]) => JSON.stringify(ids.map((id) => { const p = doc.atoms.get(id)!; return [p.x, p.y]; }));
    const midY = (ids: number[]) => ids.reduce((t, id) => t + doc.atoms.get(id)!.y, 0) / ids.length;
    return { doc, a, b, c, arrow1, where, midY };
  }
  it('leaves the middle structure put when only the first arrow of A → B → C is selected and C is locked', () => {
    const { doc, b, arrow1, where } = chain('C');
    const before = where(b);
    const ed = editor(doc);
    ed.sel = { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set([arrow1]), shapes: new Set() };
    arial(() => ed.cleanUpReaction());
    expect(where(b)).toBe(before);
  });
  it('lays out the step after a locked first structure round the structure they share', () => {
    const { doc, a, b, c, where, midY } = chain('A');
    const keptA = where(a), keptB = where(b);
    const ed = editor(doc);
    expect(arial(() => ed.cleanUpReaction())).not.toBe(false);
    expect(where(a)).toBe(keptA);
    expect(where(b)).toBe(keptB);
    // (B, drawn 25 points below the arrow's line, stays and the second arrow goes on from it; C, drawn on the old line, is brought onto the arrow's)
    const arrow2 = [...doc.arrows.values()][1];
    expect(Math.abs(arrow2.head.y - arrow2.tail.y)).toBeLessThan(1e-6);
    expect(Math.abs(midY(c) - arrow2.head.y)).toBeLessThan(1);
  });
  it('says a step was left as it is for a locked figure when nothing else changed', () => {
    const { doc } = chain('C');
    const ed = editor(doc);
    expect(arial(() => ed.cleanUpReaction())).toBe(false);
    expect(ed.reactionHeld).toBe(true);
    const at = mainText.indexOf("'clean-up-reaction': () =>");
    expect(mainText.slice(at, at + 400)).toContain('LOCKED_FIG_WHY');
  });
});

// ---------------------------------------------------------------- 7. Smart Clean on a cycle

describe('Smart Clean ▸ a catalytic cycle, and the Smart pane\'s Arrange, Format and Clean Up Cycle, do not move a Smart Scheme under Lock Structures', () => {
  /** A Suzuki-style cycle as a Smart Scheme, its text boxes' places. */
  function cycle() {
    const doc = new Doc();
    const m = plainMeasure(doc);
    let id = 0;
    doc.edit('cycle', () => {
      const made = buildCycle(doc, m, CYCLE_PRESETS.find((p) => p.id === 'suzuki')!.spec, { names: 'short', reagentArrows: false }, { x: 300, y: 300 });
      const s = { atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set(made.captions), arrows: new Set(made.arrows), shapes: new Set<number>() };
      id = makeSmart(doc, m, s, { layout: 'cycle' })!;
    });
    // (a structure in the scheme: one of text alone has none for Lock Structures to hold)
    doc.edit('structure', () => { const k = doc.addAtom(300, 300, 6).id; doc.updateShape(id, { frame: { ...doc.shapes.get(id)!.frame!, atoms: [k] } }); });
    const where = () => JSON.stringify([...doc.captions.values()].map((c) => [c.x, c.y]));
    return { doc, id, where };
  }
  it('leaves the scheme as it is for Arrange, Format and Clean Up Cycle', () => {
    const { doc, id, where } = cycle();
    const ed = editor(doc);
    const before = where();
    ed.structuresLocked = true;
    expect(ed.smartArrange(id, { layout: 'line' })).toBe(false);
    expect(ed.smartFormat(id, { speciesSize: 20 })).toBe(false);
    expect(ed.smartCleanUpCycle(id)).toBe(false);
    expect(where()).toBe(before);
    // (and the Smart pane says why, as Clean Up Cycle's command does)
    const at = mainText.indexOf('cleanUpCycle: (id) =>');
    expect(mainText.slice(at, at + 200)).toContain('smartLocked(id)');
    expect(mainBody('function smartLocked(')).toContain('LOCKED_WHY');
    ed.structuresLocked = false;
    expect(ed.smartArrange(id, { layout: 'line' })).toBe(true);
    expect(where()).not.toBe(before);
  });

  const run = (locked: boolean) => {
    const said: string[] = [], calls: string[] = [];
    const smartClean = runnable<() => Promise<void>>(mainBody('async function smartClean('), 'smartClean', {
      finishTyping: () => undefined, smartIsCycle: () => true, editor: { structuresLocked: locked, selectedSmart: () => 1 }, smartLocked: () => { if (locked) said.push(LOCKED_WHY); return locked; }, doc: {}, isCurved: () => false,
      COMMANDS: { 'clean-up-cycle': () => { calls.push('cycle'); } }, flash: (m: string) => said.push(m), LOCKED_WHY,
      cleanUpStructures: async () => undefined, sameDrawing: () => ({ left: () => false }), engineLayouts: async () => [],
    });
    return smartClean().then(() => ({ said, calls }));
  };
  it('says the structures are locked and leaves the cycle as it is', async () => {
    expect(await run(true)).toEqual({ said: [LOCKED_WHY], calls: [] });
  });
  it('still cleans up the cycle when the structures are not locked', async () => {
    expect(await run(false)).toEqual({ said: [], calls: ['cycle'] });
  });
  it('Clean Up Cycle itself is a command that Lock Structures holds', () => {
    const lockedCommand = runnable<(n: string) => boolean>(mainBody('function lockedCommand('), 'lockedCommand', {
      editor: { structuresLocked: true, sel: { atoms: { size: 0 } }, hasSelection: () => true, selectedSmart: () => 1, smartHoldsStructures: () => true }, doc: { atoms: { size: 6 } },
    });
    expect(lockedCommand('clean-up-cycle')).toBe(true);
  });
});

// ---------------------------------------------------------------- 8. Clean Up Structure under Lock Structures

describe('Clean Up Structure ▸ a structure Alt+clicked under Lock Structures is cleaned up without moving the others, and the arrow and text of its step are fitted between them', () => {
  it('draws the arrow from the structure to the product it points at, which stay where they are', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let a: number[] = [], b: number[] = [], arrow = 0;
    doc.edit('Draw', () => {
      a = hexagon(doc, 0, 100, L);
      arrow = reactionArrow(doc, 25, 60, 100);
      b = hexagon(doc, 112, 115, L);
    });
    const where = (ids: number[]) => JSON.stringify(ids.map((id) => { const p = doc.atoms.get(id)!; return [p.x, p.y]; }));
    const kept = where(b);
    const ed = editor(doc);
    ed.structuresLocked = true;
    ed.sel = { atoms: new Set(a), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() };
    arial(() => ed.cleanUp());
    expect(where(b)).toBe(kept);
    // (the head was 37 points short of the product's near edge; it now ends just before it)
    const head = doc.arrows.get(arrow)!.head;
    expect(head.x).toBeGreaterThan(60 + 20);
    expect(head.x).toBeLessThan(112 - L);
  });
  it('leaves the product of its step where it is', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let a: number[] = [], b: number[] = [];
    doc.edit('Draw', () => {
      const a1 = doc.addAtom(0, 100).id, a2 = doc.addAtom(L, 100).id;
      doc.addBond(a1, a2, 1);
      a = [a1, a2];
      reactionArrow(doc, 35, 72, 100);
      b = hexagon(doc, 110, 125, L);
    });
    const where = () => JSON.stringify(b.map((id) => { const p = doc.atoms.get(id)!; return [p.x, p.y]; }));
    const before = where();
    const ed = editor(doc);
    ed.structuresLocked = true;
    ed.sel = { atoms: new Set(a), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() };
    arial(() => ed.cleanUp());
    expect(where()).toBe(before);
  });
});

// ---------------------------------------------------------------- 9. Animate Reaction

describe('Animate Reaction ▸ a 3-D rotation step that keeps part of a "your pairs only" pairing says the other atoms stay unpaired', () => {
  it('marks the kept pairing as exact', () => {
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
    const plan = { groups, arrows: [null], kinds: ['turn' as const], poses: [null, null] };
    // (three pairs the turn can use, and one naming an atom that is not in the product)
    const morph: MorphStep = { exact: true, pairs: [[groups[0][0], groups[1][0]], [groups[0][1], groups[1][1]], [groups[0][2], groups[1][2]], [groups[0][3], stray]] };
    const [step] = arial(() => buildSteps(doc, plan, new Renderer(document.createElement('canvas'), document.createElement('canvas')), [morph]));
    expect(step.error).toContain('is not in the product');
    expect(step.kind).toBe('turn');
    expect(step.kept).toBe(true);
    expect(step.keptExact).toBe(true);
  });
});

// ---------------------------------------------------------------- 10. Check Figure for Journal

describe('Check Figure for Journal ▸ an issue over the middle of a bond held by Lock Structures says it is locked or hidden', () => {
  it('finds the held bond by its middle, as Select does for a bond that is not held', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let ring: number[] = [];
    doc.edit('Draw', () => { ring = hexagon(doc, 200, 200, L); });
    const p = doc.atoms.get(ring[0])!, q = doc.atoms.get(ring[1])!;
    const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    const ed = editor(doc);
    // (held by Lock Structures: no locked figure frame over it that would be found first)
    ed.structuresLocked = true;
    expect(ed.touchesHeld([{ x1: mid.x - 2, y1: mid.y - 2, x2: mid.x + 2, y2: mid.y + 2 }])).toBe(true);
    expect(ed.touchesHeld([{ x1: 500, y1: 500, x2: 510, y2: 510 }])).toBe(false);
  });
  it('words the message for anything held, not only structures', () => {
    const at = mainText.indexOf('select: (where) => {');
    const body = mainText.slice(at, at + 1500);
    expect(body).toContain("'That is locked or hidden: unlock it or show it to change it.'");
  });
});

// ---------------------------------------------------------------- 11. hidden lone pairs

describe('Mechanism arrows ▸ an arrow drawn from an atom does not start at a lone pair of it that is hidden', () => {
  it('leaves a hidden lone pair out of the pairs on the atom', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let o = 0, shown = 0;
    doc.edit('Draw', () => {
      o = doc.addAtom(100, 100, 8).id;
      doc.addShape({ kind: 'symbol', symbol: 'LonePair', x1: 100 - 1, y1: 100 - 0.3 * L - 1, x2: 100 + 1, y2: 100 - 0.3 * L + 1, hidden: true });
      shown = doc.addShape({ kind: 'symbol', symbol: 'LonePair', x1: 100 - 1, y1: 100 + 0.3 * L - 1, x2: 100 + 1, y2: 100 + 0.3 * L + 1 }).id;
    });
    expect(pairsOn(doc, o).map((s) => s.id)).toEqual([shown]);
  });
});

// ---------------------------------------------------------------- 12. gaps and hidden atoms

describe('Mechanism arrows ▸ an atom of a hidden object between two atoms does not block the gap of the bond forming there', () => {
  it('finds the gap with a hidden atom at its middle', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let a = 0, b = 0;
    doc.edit('Draw', () => {
      a = doc.addAtom(100, 100, 6).id;
      b = doc.addAtom(100 + 2 * L, 100, 6).id;
      doc.addAtom(100 + L, 100 + 0.1 * L, 6, { ole: OLE } as never);
    });
    expect(gapAt(doc, { x: 100 + L, y: 100 })).toEqual({ kind: 'gap', a1: a, a2: b });
  });
  it('is still blocked by a drawn atom there', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    doc.edit('Draw', () => {
      doc.addAtom(100, 100, 6);
      doc.addAtom(100 + 2 * L, 100, 6);
      doc.addAtom(100 + L, 100 + 0.1 * L, 6);
    });
    expect(gapAt(doc, { x: 100 + L, y: 100 })).toBeNull();
  });
});

// ---------------------------------------------------------------- 13. Attachment Point

describe('Attachment Point ▸ under Lock Structures the new bond out to the point never joins a structure where it lands', () => {
  /** A three-carbon chain (its middle carbon gets the new bond) and an atom of another structure just where that bond ends. */
  function scene() {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let mid = 0, other = 0;
    doc.edit('Draw', () => {
      const a = doc.addAtom(100, 100, 6).id;
      mid = doc.addAtom(100 + 0.87 * L, 100 + 0.5 * L, 6).id;
      doc.addBond(a, mid, 1);
      doc.addBond(mid, doc.addAtom(100 + 1.73 * L, 100, 6).id, 1);
    });
    const at = doc.atoms.get(mid)!, d = sproutDir(doc, mid);
    doc.edit('Draw', () => { other = doc.addAtom(at.x + d.x * L, at.y + d.y * L, 8).id; });
    return { doc, mid, other };
  }
  it('makes a new atom beside the other structure\'s atom', () => {
    const { doc, mid, other } = scene();
    const ed = editor(doc);
    ed.structuresLocked = true;
    expect(ed.setAttachPoint(mid, 'Wavy')).toBe(true);
    expect(doc.atoms.get(other)?.attach).toBeUndefined();
    expect(doc.atoms.get(other)?.z).toBe(8);
    expect(doc.neighbors(mid).length).toBe(3);
  });
  it('makes a new atom beside a locked figure\'s atom too', () => {
    const { doc, mid, other } = scene();
    doc.edit('Lock', () => { heldFrame(doc, [other]); });
    const ed = editor(doc);
    expect(ed.setAttachPoint(mid, 'Wavy')).toBe(true);
    expect(doc.atoms.get(other)?.attach).toBeUndefined();
  });
});

// ---------------------------------------------------------------- 14. pasted reaction message

describe('Paste ▸ a reaction pasted under Lock Structures says both what was left out and that it was not cleaned up', () => {
  it('joins the two into one message', async () => {
    const at = '../src/editor/can-run';
    const { pastedReactionNote } = await import(/* @vite-ignore */ at) as typeof import('../src/editor/can-run');
    const both = pastedReactionNote(['its CXSMILES fields f were omitted'], true)!;
    expect(both).toContain('its CXSMILES fields f were omitted');
    expect(both).toContain('Lock Structures is on');
    expect(pastedReactionNote([], true)).toContain('Lock Structures is on');
    expect(pastedReactionNote(['x'], false)).toBe('Pasted the reaction; x.');
    expect(pastedReactionNote([], false)).toBeNull();
  });
  it('gives that one message once the reaction is on the page', () => {
    const body = mainBody('async function pasteReaction(');
    expect(body).not.toContain('flash(`Pasted the reaction;');
    expect(body.match(/pastedReactionNote\(/g)?.length).toBe(1);
  });
});

// ---------------------------------------------------------------- 15. tooltips

describe('Lock messages ▸ ribbon and toolbox tooltips give the reason a click gives, and an empty drawing says what is missing', () => {
  it('asks whyCannotRun, which gives the lock message, for the ribbon and toolbox buttons', () => {
    expect(mainBody('function refreshCanRun(')).toContain('whyCannotRun(c, true)');
    expect(mainText).not.toContain("paintCanRun([b], 'cmd', (c) => whyDrawingCannotRun(c))");
  });
  it('does not call a command locked when there is no structure on the page', () => {
    const lockedCommand = (atoms: number) => runnable<(n: string) => boolean>(mainBody('function lockedCommand('), 'lockedCommand', {
      editor: { structuresLocked: true, sel: { atoms: { size: 0 } }, hasSelection: () => false, wholeDrawingFragments: () => [] }, doc: { atoms: { size: atoms } },
    });
    expect(lockedCommand(0)('clean-up')).toBe(false);
    expect(lockedCommand(0)('clean-up-reaction')).toBe(false);
    expect(lockedCommand(6)('clean-up')).toBe(true);
  });
});
