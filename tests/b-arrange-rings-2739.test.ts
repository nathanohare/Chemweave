// @vitest-environment jsdom
//
// Arrange Scheme run twice on loops and cycles, the ring tools and chair templates on atoms with no room for them, and
// other small Canvas faults. The structures are plain chains built here; the valences are the elements' usual ones
// (carbon 4, nitrogen 3, oxygen and sulfur 2: IUPAC Gold Book, "valence").

import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { Doc, type Atom, type Contents } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Viewer3d } from '../src/ui/viewer3d';
import { drawnHands, type Model3d } from '../src/chem/model3d-build';
import { DiagramPane } from '../src/ui/diagram-pane';
import { Renderer } from '../src/render/renderer';
import { plainMeasure } from '../src/chem/reaction';
import { sproutGroup, type SproutKind } from '../src/chem/sprouts';
import { groupSelection } from '../src/editor/groups';
import { makeSmart, resizeSmart } from '../src/chem/smart-scheme';
import { ENERGY_DEFAULTS, plotFromBox, putEnergy, type EnergyData } from '../src/design/energy';
import { applyArrange, planArrange, type ArrangeKind } from '../src/chem/scheme-arrange';

const L = 14.4;
const ed = <T,>(doc: Doc, f: () => T): T => { let r!: T; doc.edit('t', () => { r = f(); }); return r; };

function editor(): { doc: Doc; ed: any } {
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'getTransform' ? () => new DOMMatrix()
      : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
      : noop),
    set: () => true,
  });
  const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => unknown };
  const was = proto.getContext;
  proto.getContext = () => ctx;
  window.requestAnimationFrame = () => 0;
  const doc = new Doc();
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  onTestFinished(() => { proto.getContext = was; host.remove(); });
  return { doc, ed: new Editor(doc, new Renderer(scene, overlay), host) };
}

/** A made-up scheme of `n` chains, some upright, with text at its arrows; a loop is drawn round a circle. */
function scheme(n: number, loop: boolean, seed: number): Doc {
  const rnd = (k: number) => { seed = (seed * 48271) % 2147483647; return seed % k; };
  const doc = new Doc();
  ed(doc, () => {
    const at = Array.from({ length: n }, (_, i) => (loop ? { x: 300 + 150 * Math.sin((2 * Math.PI * i) / n), y: 300 - 150 * Math.cos((2 * Math.PI * i) / n) } : { x: 100 + 130 * i, y: 200 }));
    const first = at.map((p) => {
      const up = rnd(5) < 2, ids = Array.from({ length: 2 + rnd(5) }, (_, k) => doc.addAtom(p.x + (up ? (k % 2) * 8 : k * 12), p.y + (up ? -k * 12 : (k % 2) * 7), 6).id);
      ids.slice(1).forEach((a, k) => doc.addBond(ids[k], a, 1));
      return ids[0];
    });
    const text = (x: number, y: number, t: string) => 'c' + doc.addCaption({ x, y, runs: [{ text: t }], justify: 'center' }).id;
    for (let i = 0; i < (loop ? n : n - 1); i++) {
      const a = at[i], b = at[(i + 1) % n], on = (f: number) => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }), mid = on(0.6);
      doc.addArrow({
        tail: on(0.5), head: on(0.7), headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5,
        step: { reactants: [`a${first[i]}`], products: [`a${first[(i + 1) % n]}`], above: rnd(10) < 7 ? [text(mid.x, mid.y - 12, 'heat '.repeat(1 + rnd(5)).trim())] : [], below: rnd(10) < 4 ? [text(mid.x, mid.y + 14, 'THF')] : [], manual: true },
      });
    }
  });
  return doc;
}
const none = () => ({ atoms: new Set<number>(), captions: new Set<number>(), shapes: new Set<number>(), arrows: new Set<number>() });
const places = (doc: Doc): number[] => [...[...doc.atoms.values(), ...doc.captions.values()].flatMap((a) => [a.x, a.y]), ...[...doc.arrows.values()].flatMap((r) => [r.tail.x, r.tail.y, r.head.x, r.head.y])];
const arrange = (doc: Doc, kind: ArrangeKind): number[] => { const m = plainMeasure(doc); ed(doc, () => applyArrange(doc, m, planArrange(doc, m, none(), { kind, perRow: 2 })!)); return places(doc); };
const moved = (a: number[], b: number[]) => (a.length === b.length ? Math.max(...a.map((v, i) => Math.abs(v - b[i]))) : Infinity);

describe('Arrange Scheme run again on a cycle', () => {
  it('leaves the cycle where it is', () => {
    for (const loop of [false, true]) for (let seed = 1; seed < 25; seed++) {
      const doc = scheme(2 + (seed % 5), loop, seed * 7919), was = arrange(doc, 'cycle');
      expect(moved(was, arrange(doc, 'cycle')), `${loop} ${seed}`).toBeLessThan(0.05);
    }
  });
});

describe('Arrange Scheme run again on a closed loop', () => {
  it('starts with the same species and leaves the scheme where it is', () => {
    for (const kind of ['line', 'rows', 'snake', 'down'] as const) for (let seed = 1; seed < 25; seed++) {
      const doc = scheme(2 + (seed % 6), true, seed * 7919), was = arrange(doc, kind);
      expect(moved(was, arrange(doc, kind)), `${kind} ${seed}`).toBeLessThan(0.05);
    }
  });
});

describe('Arrange Scheme on loops drawn by hand', () => {
  const caption = (doc: Doc, x: number, y: number, t: string) => doc.addCaption({ x, y, runs: [{ text: t }], justify: 'center' }).id;
  const step = (doc: Doc, a: number, b: number, tail: { x: number; y: number }, head: { x: number; y: number }) => doc.addArrow({
    tail, head, sweep: 0, headStyle: 'full', tailStyle: 'none', headType: 'solid', headLength: 6, headWidth: 1.5, line: 'solid', noGo: false, equilibrium: false,
    step: { reactants: [`c${a}`], products: [`c${b}`], above: [], below: [], manual: true } });
  it('starts with the first species where a step is drawn low, between two species', () => {
    for (const kind of ['line', 'rows'] as const) {
      const doc = new Doc();
      const [a, b] = ed(doc, () => { const [s, e] = [caption(doc, 100, 100, 'Start'), caption(doc, 300, 100, 'End')]; step(doc, s, e, { x: 140, y: 125 }, { x: 260, y: 125 }); step(doc, e, s, { x: 260, y: 75 }, { x: 140, y: 75 }); return [s, e]; });
      arrange(doc, kind);
      expect(doc.captions.get(a)!.x, kind).toBeLessThan(doc.captions.get(b)!.x);
    }
  });
  it('knows its return arrow with the head at the end drawn first', () => {
    const doc = scheme(4, true, 7919);
    arrange(doc, 'line');
    const low = [...doc.arrows.values()].reduce((a, b) => (Math.min(b.tail.y, b.head.y) > Math.min(a.tail.y, a.head.y) ? b : a));
    ed(doc, () => { doc.updateArrow(low.id, { tail: low.head, head: low.tail, headStyle: 'none', tailStyle: 'full' }); });
    const was = [...doc.atoms.values()].map((a) => a.x);
    arrange(doc, 'line');
    [...doc.atoms.values()].forEach((a, i) => expect(a.x).toBeCloseTo(was[i], 1));
  });
  it('leaves two loops that share a species where they are the second time', () => {
    const doc = new Doc();
    ed(doc, () => {
      const at = [[300, 300], [200, 230], [200, 370], [400, 230], [400, 370]], c = at.map(([x, y], i) => caption(doc, x, y, 'ABCDE'[i]));
      for (const [i, j] of [[0, 1], [1, 2], [2, 0], [0, 3], [3, 4], [4, 0]]) {
        const on = (f: number) => ({ x: at[i][0] + (at[j][0] - at[i][0]) * f, y: at[i][1] + (at[j][1] - at[i][1]) * f });
        step(doc, c[i], c[j], on(0.3), on(0.7));
      }
    });
    arrange(doc, 'cycle');
    const was = arrange(doc, 'cycle');
    expect(moved(was, arrange(doc, 'cycle'))).toBeLessThan(0.05);
  });
});

describe('the return arrow of a loop whose last species is under its first', () => {
  it('goes up the left side, long enough to see', () => {
    for (const kind of ['rows', 'snake'] as const) for (let seed = 1; seed < 25; seed++) {
      const doc = scheme(6, true, seed * 7919);
      arrange(doc, kind);
      for (const r of doc.arrows.values()) expect(Math.hypot(r.head.x - r.tail.x, r.head.y - r.tail.y), `${kind} ${seed}`).toBeGreaterThan(L);
    }
  });
});

const bonds = (doc: Doc, id: number) => (doc.adj.get(id) ?? []).reduce((n, b) => n + doc.bonds.get(b)!.order, 0);
/** A carbon chain with this element in it: at its end, between two carbons, or double bonded to one of them. */
function withAtom(doc: Doc, z: number, how: 'end' | 'middle' | 'double', extra: Partial<Atom> = {}): number {
  return ed(doc, () => {
    const c = [6, 6, z, ...(how === 'end' ? [] : [6])].map((x, i) => doc.addAtom(i * L, i % 2 ? 6 : 0, x, x === z ? extra : {}).id);
    c.slice(1).forEach((a, i) => doc.addBond(c[i], a, how === 'double' && i === 1 ? 2 : 1));
    return c[2];
  });
}

describe('a ring put on an oxygen, a nitrogen or a sulfur', () => {
  const click = (z: number, how: 'end' | 'middle' | 'double', extra?: Partial<Atom>) => {
    const { doc, ed: e } = editor(), at = withAtom(doc, z, how, extra), n = doc.atoms.size;
    ed(doc, () => e.ringClick({ kind: 'atom', id: at }, { x: 0, y: 0 }, 6, false, false, false));
    return { bonds: bonds(doc, at), added: doc.atoms.size - n };
  };
  it('hangs on a new bond where the atom has no room to be in the ring', () => {
    expect(click(8, 'end')).toEqual({ bonds: 2, added: 6 });
    expect(click(16, 'end')).toEqual({ bonds: 2, added: 6 });
    expect(click(7, 'middle')).toEqual({ bonds: 3, added: 6 });
    // (an imine's N, and an ether's O, get one bond too many, not two; the valence check marks them)
    expect(click(7, 'double')).toEqual({ bonds: 4, added: 6 });
    expect(click(8, 'end', { label: 'O' })).toEqual({ bonds: 2, added: 6 });
  });
  it('does so for a template, and for an atom labeled with its hydrogens', () => {
    for (const [z, name] of [[8, 'pyridine'], [8, 'chair'], [16, 'furan'], [8, 'naphthalene']] as const) {
      const { doc, ed: e } = editor(), at = withAtom(doc, z, 'end'), a = doc.atoms.get(at)!;
      ed(doc, () => e.placeTemplateAt(name, { kind: 'atom', id: at }, { x: a.x, y: a.y }, null, false));
      expect(bonds(doc, at), name).toBe(2);
      expect(doc.fragmentOf(at).size).toBe(doc.atoms.size);
    }
    expect(click(8, 'end', { label: 'OH' })).toEqual({ bonds: 2, added: 6 });
    // (a CH with a double bond and a single one has room for one bond more)
    expect(click(6, 'double', { label: 'CH' }).bonds).toBeLessThanOrEqual(4);
  });
  it('shares an amino group\'s nitrogen, and an ammonium one between two carbons', () => {
    expect(click(7, 'end')).toEqual({ bonds: 3, added: 5 });
    expect(click(7, 'middle', { charge: 1 })).toEqual({ bonds: 4, added: 5 });
  });
});

describe('the C=O key on an O or N between two carbons', () => {
  it('grows a new carbon for it: an amide\'s, and no O with four bonds', () => {
    for (const [z, most] of [[7, 3], [8, 3]] as const) {
      const doc = new Doc(), at = withAtom(doc, z, 'middle');
      ed(doc, () => sproutGroup(doc, at, 'carbonyl'));
      expect(bonds(doc, at), `${z}`).toBe(most);
    }
    // (a sulfide still becomes a sulfoxide)
    const doc = new Doc(), at = withAtom(doc, 16, 'middle');
    ed(doc, () => sproutGroup(doc, at, 'carbonyl'));
    expect([bonds(doc, at), doc.atoms.size]).toEqual([4, 5]);
  });
});

describe('the number keys on an oxygen', () => {
  it('put the ring or the two methyls on a new bond', () => {
    for (const kind of ['cyclohexyl', 'cyclopentyl', 'phenyl', 'dimethyl'] as SproutKind[]) {
      const doc = new Doc(), at = withAtom(doc, 8, 'end');
      ed(doc, () => sproutGroup(doc, at, kind));
      expect(bonds(doc, at), kind).toBe(2);
    }
    // (an ester's C=O, a methylidene's carbon and a wedged methyl too)
    for (const kind of ['carbonyl', 'methylidene', 'wedge'] as SproutKind[]) {
      const doc = new Doc(), at = withAtom(doc, 8, 'end');
      ed(doc, () => sproutGroup(doc, at, kind));
      expect(bonds(doc, at), kind).toBe(2);
      expect(Math.max(...[...doc.atoms.values()].filter((a) => a.z === 6).map((a) => bonds(doc, a.id))), kind).toBeLessThanOrEqual(4);
    }
    const doc = new Doc(), at = withAtom(doc, 7, 'end');
    ed(doc, () => sproutGroup(doc, at, 'cyclohexyl'));
    expect(bonds(doc, at)).toBe(3);
  });
});

describe('a ring put on a cyclohexane saved with every other bond as 1½', () => {
  it('shares the carbon: a spiro ring', () => {
    const { doc, ed: e } = editor();
    const c = ed(doc, () => {
      const ids = Array.from({ length: 6 }, (_, i) => doc.addAtom(L * Math.cos((i * Math.PI) / 3), L * Math.sin((i * Math.PI) / 3), 6).id);
      ids.forEach((a, i) => doc.addBond(a, ids[(i + 1) % 6], i % 2 ? 1.5 : 1));
      return ids;
    });
    ed(doc, () => e.ringClick({ kind: 'atom', id: c[0] }, { x: 0, y: 0 }, 6, false, false, false));
    expect(doc.atoms.size).toBe(11);
  });
});

describe('a ring put on an aromatic CH beside other rings saved with 1½ bonds', () => {
  it('hangs on a new bond', () => {
    // (p-terphenyl, every ring bond 1½)
    const { doc, ed: e } = editor();
    const rings = ed(doc, () => {
      const made = [0, 1, 2].map((k) => Array.from({ length: 6 }, (_, i) => doc.addAtom(3 * L * k + L * Math.cos((i * Math.PI) / 3), L * Math.sin((i * Math.PI) / 3), 6).id));
      for (const r of made) r.forEach((a, i) => doc.addBond(a, r[(i + 1) % 6], 1.5));
      doc.addBond(made[0][0], made[1][3], 1); doc.addBond(made[1][0], made[2][3], 1);
      return made;
    });
    ed(doc, () => e.ringClick({ kind: 'atom', id: rings[1][1] }, { x: 0, y: 0 }, 6, false, false, false));
    expect(doc.degree(rings[1][1])).toBe(3);
  });
});

describe('a chair with its axial and equatorial bonds', () => {
  const chain = (doc: Doc) => ed(doc, () => { const c = [0, 1, 2].map((i) => doc.addAtom(i * L, i % 2 ? 6 : 0, 6).id); c.slice(1).forEach((a, i) => doc.addBond(c[i], a, 1)); return c; });
  it('shares the carbon of a methyl it is clicked on', () => {
    const { doc, ed: e } = editor(), c = chain(doc), a = doc.atoms.get(c[2])!;
    ed(doc, () => e.placeTemplateAt('chair-ae', { kind: 'atom', id: c[2] }, { x: a.x, y: a.y }, null, false));
    expect(bonds(doc, c[2])).toBe(4);
    expect(doc.ringThroughBond(doc.adj.get(c[2])![1], 6)?.length).toBe(6);
  });
  it('gives no fifth bond to an atom of another structure it is dropped on', () => {
    for (let k = 0; k < 24; k++) {
      const { doc, ed: e } = editor(), c = chain(doc), a = doc.atoms.get(c[1])!, way = (k * Math.PI) / 12, to = { x: a.x + L * Math.cos(way), y: a.y + L * Math.sin(way) };
      ed(doc, () => { const m = doc.addAtom(to.x, to.y, 6); doc.addBond(m.id, doc.addAtom(to.x + L * Math.cos(way), to.y + L * Math.sin(way), 6).id, 1); });
      ed(doc, () => e.placeTemplateAt('chair-ae', { kind: 'atom', id: c[1] }, { x: a.x, y: a.y }, to, true));
      for (const x of doc.atoms.values()) expect(bonds(doc, x.id), `${k}`).toBeLessThanOrEqual(4);
    }
  });
});

describe('a chair with its axial and equatorial bonds joined by a new bond', () => {
  it('gives no carbon a fifth bond, with Alt or on a branch point', () => {
    for (const name of ['chair-ae', 'boat-ae', 'cyclobutane-ae', 'cyclopropane-ae', 'half-chair-ae', 'persp6-subs']) for (const branch of [false, true]) {
      const { doc, ed: e } = editor();
      const at = ed(doc, () => {
        const c = [0, 1, 2].map((i) => doc.addAtom(i * L, i % 2 ? 6 : 0, 6).id);
        c.slice(1).forEach((a, i) => doc.addBond(c[i], a, 1));
        if (branch) doc.addBond(c[1], doc.addAtom(L, 6 + L, 6).id, 1);
        return c[1];
      });
      const n = doc.atoms.size, a = doc.atoms.get(at)!;
      ed(doc, () => e.placeTemplateAt(name, { kind: 'atom', id: at }, { x: a.x, y: a.y }, null, !branch));
      expect(doc.atoms.size, name).toBeGreaterThan(n + 3);
      expect(doc.degree(at), name).toBe(branch ? 4 : 3);
      for (const x of doc.atoms.values()) expect(bonds(doc, x.id), `${name} ${branch}`).toBeLessThanOrEqual(4);
      expect(doc.fragmentOf(at).size, name).toBe(doc.atoms.size);
    }
  });
});

/** An energy diagram's data, each species on one pathway with this structure. */
const energy = (drawn: (Contents | undefined)[], more: Partial<EnergyData> = {}): EnergyData => ({
  ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', axis: false, w: 1000, h: 180,
  paths: [{ name: '', color: '#000000', points: drawn.map((c, k) => ({ label: 'ABCDEFGH'[k], g: -5 * k, ...(c ? { drawn: c } : {}) })) }], ...more,
} as EnergyData);
const chain = (n: number): Contents => {
  const doc = new Doc();
  ed(doc, () => { const ids = Array.from({ length: n }, (_, i) => doc.addAtom(i * L, i % 2 ? 6 : 0, 6).id); ids.slice(1).forEach((a, i) => doc.addBond(ids[i], a, 1)); });
  return structuredClone(doc.contents());
};
/** Drawn again with this changed, as from its window. */
const redraw = (doc: Doc, id: number, change: (e: EnergyData) => void): void => ed(doc, () => {
  const s = doc.shapes.get(id)!, e = structuredClone(s.energy!), mg = e.margins!;
  change(e);
  putEnergy(doc, plainMeasure(doc), e, { x: s.x1 + mg.l, y: s.y1 + mg.t }, id);
});

describe('Lock in the Selection Pane', () => {
  it('takes what it locks out of the selection, a diagram\'s own texts too', () => {
    const { doc, ed: e } = editor();
    const id = ed(doc, () => doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 40, y2: 40 }).id);
    e.selectShapes([id]);
    ed(doc, () => doc.updateShape(id, { locked: true }));
    e.dropHiddenFromSelection();
    expect([...e.sel.shapes]).toEqual([]);

    const at = ed(doc, () => putEnergy(doc, plainMeasure(doc), energy([undefined, undefined]), { x: 0, y: 200 }));
    doc.edit('Lock', () => { for (const s of [at, ...doc.shapes.get(at)!.frame!.shapes]) doc.updateShape(s, { locked: true }); });
    e.undo();
    e.redo();
    expect([e.sel.shapes, e.sel.captions, e.sel.arrows].map((s: Set<number>) => s.size)).toEqual([0, 0, 0]);
  });
});

describe('many structures at one level of an energy diagram', () => {
  it('lie clear of one another with both sides of the level full', () => {
    const doc = new Doc();
    const d = energy([], { w: 300, paths: Array.from({ length: 24 }, (_, k) => ({ name: `p${k}`, color: '#000000', points: [{ label: `X${k}`, g: 0, drawn: chain(5) }] })) } as Partial<EnergyData>);
    ed(doc, () => putEnergy(doc, plainMeasure(doc), d, { x: 0, y: 0 }));
    const tops = [...doc.fragments()].map((f) => Math.min(...[...f].map((a) => doc.atoms.get(a)!.y))).sort((a, b) => a - b);
    expect(tops.length).toBe(24);
    tops.slice(1).forEach((y, i) => expect(y - tops[i]).toBeGreaterThan(6));
  });
  it('stay the species\' own when one far from its level is edited', () => {
    const doc = new Doc();
    const d = energy([], { w: 300, paths: Array.from({ length: 30 }, (_, k) => ({ name: `p${k}`, color: '#000000', points: [{ label: `X${k}`, g: 0, drawn: chain(5) }] })) } as Partial<EnergyData>);
    const id = ed(doc, () => putEnergy(doc, plainMeasure(doc), d, { x: 0, y: 0 }));
    const n = doc.atoms.size, far = [...doc.atoms.values()].reduce((a, b) => (b.y < a.y ? b : a));
    ed(doc, () => { let last = far.id; for (let i = 1; i <= 6; i++) { const x = doc.addAtom(far.x - i * L, far.y - (i % 2 ? 6 : 0), 6).id; doc.addBond(last, x, 1); last = x; } });
    redraw(doc, id, (e) => { e.style = e.style === 'levels' ? 'curve' as never : 'levels'; });
    expect(doc.atoms.size).toBe(n + 6);
  });
  it('do so for the geometries of a file too', () => {
    const doc = new Doc();
    const geom = [{ el: 'C', x: 0, y: 0, z: 0 }, { el: 'O', x: 1.2, y: 0, z: 0 }];
    const d = energy([], { w: 300, structures: '3d', paths: Array.from({ length: 12 }, (_, k) => ({ name: `p${k}`, color: '#000000', points: [{ label: `X${k}`, g: 0, geom }] })) } as unknown as Partial<EnergyData>);
    ed(doc, () => putEnergy(doc, plainMeasure(doc), d, { x: 0, y: 0 }));
    const balls = [...doc.shapes.values()].filter((s) => s.kind === 'oval').map((s) => [(s.x1 + s.x2) / 2, (s.y1 + s.y2) / 2].map((v) => v.toFixed(1)).join());
    expect(balls.length).toBe(24);
    expect(new Set(balls).size).toBe(24);
  });
});

describe('a species of an energy diagram grouped with the diagram\'s own label', () => {
  it('keeps the label in the group when the diagram is drawn again', () => {
    const doc = new Doc(), id = ed(doc, () => putEnergy(doc, plainMeasure(doc), energy([chain(4), chain(6)]), { x: 0, y: 0 }));
    const label = () => [...doc.captions.values()].find((c) => c.runs.map((r) => r.text).join('') === 'A')!;
    const line = () => [...doc.shapes.values()].filter((s) => s.kind === 'line')[0];
    ed(doc, () => groupSelection(doc, { atoms: new Set([...doc.atoms.values()].filter((a) => a.x < 500).map((a) => a.id)), bonds: new Set(), captions: new Set([label().id]), arrows: new Set(), shapes: new Set([line().id]) }));
    const grp = label().grp;
    expect(grp).toBeDefined();
    redraw(doc, id, (e) => { e.paths[0].points[1].g = -8; });
    expect([label().grp, line().grp]).toEqual([grp, grp]);
    expect([...doc.atoms.values()].filter((a) => a.grp === grp).length).toBe(4);
  });
  it('keeps the one of two labels with the same words, and takes in no label that was in no group', () => {
    const words = (c: { runs: { text: string }[] }) => c.runs.map((r) => r.text).join('');
    const doc = new Doc(), named = { ...chain(4), captions: [{ id: 900, x: 0, y: 40, runs: [{ text: 'Int' }], justify: 'left' as const }] };
    const d = energy([undefined, undefined, named]);
    d.paths[0].points.forEach((q, i) => { q.label = ['Int', 'TS', 'Int'][i]; });
    const id = ed(doc, () => putEnergy(doc, plainMeasure(doc), d, { x: 0, y: 0 }));
    const labels = () => [...doc.shapes.get(id)!.frame!.captions].map((c) => doc.captions.get(c)!).filter((c) => words(c) === 'Int');
    expect(labels().length).toBe(3);
    // the structure with its own text, and the label of the last species with a box
    const box = ed(doc, () => doc.addShape({ kind: 'rect', x1: 0, y1: 500, x2: 40, y2: 540 }).id);
    ed(doc, () => { groupSelection(doc, { atoms: new Set(doc.atoms.keys()), bonds: new Set(), captions: new Set([labels()[2].id]), arrows: new Set(), shapes: new Set() }); });
    ed(doc, () => { groupSelection(doc, { atoms: new Set(), bonds: new Set(), captions: new Set([labels()[1].id]), arrows: new Set(), shapes: new Set([box]) }); });
    const was = labels().map((c) => c.grp !== undefined);
    expect(was).toEqual([false, true, true]);
    redraw(doc, id, (e) => { e.paths[0].points[1].g = 12; });
    expect(labels().map((c) => c.grp !== undefined)).toEqual(was);
    expect(labels()[1].grp).toBe(doc.shapes.get(box)!.grp);
  });
});

describe('a text added to one of two species that share an AND group', () => {
  it('leaves both in the one group', () => {
    const doc = new Doc(), id = ed(doc, () => putEnergy(doc, plainMeasure(doc), energy([chain(4), chain(6)]), { x: 0, y: 0 }));
    ed(doc, () => { for (const f of doc.fragments()) doc.updateAtom([...f][1], { enhStereo: { type: 'and', group: 1 } }); });
    redraw(doc, id, (e) => { e.paths[0].points[0].g = 1; });
    redraw(doc, id, (e) => { const c = structuredClone(e.paths[0].points[0].drawn!); c.captions.push({ id: 900, x: 0, y: 40, runs: [{ text: 'major' }], justify: 'left' }); e.paths[0].points[0] = { ...e.paths[0].points[0], drawn: c }; });
    expect([...doc.captions.values()].some((c) => c.runs[0].text === 'major')).toBe(true);
    expect([...doc.atoms.values()].flatMap((a) => (a.enhStereo ? [a.enhStereo.group] : []))).toEqual([1, 1]);
  });
});

describe('the groups of an energy diagram drawn again', () => {
  const words = (c: { runs: { text: string }[] }) => c.runs.map((r) => r.text).join('');
  const label = (doc: Doc, t: string) => [...doc.captions.values()].find((c) => words(c) === t)!;
  const group = (doc: Doc, captions: number[], shapes: number[], atoms: number[] = []) => ed(doc, () => groupSelection(doc, { atoms: new Set(atoms), bonds: new Set(), captions: new Set(captions), arrows: new Set(), shapes: new Set(shapes) }));
  const withText = (n: number, ...texts: string[]): Contents => ({ ...chain(n), captions: texts.map((text, i) => ({ id: 900 + i, x: 0, y: 40 + 14 * i, runs: [{ text }], justify: 'left' as const })) });
  it('keep one AND group of two species when a text of one is worded anew or taken out', () => {
    for (const change of [(c: Contents) => { c.captions[0].runs = [{ text: 'minor' }]; }, (c: Contents) => { c.captions.shift(); }]) {
      const doc = new Doc(), id = ed(doc, () => putEnergy(doc, plainMeasure(doc), energy([withText(4, 'major', 'dr'), chain(6)]), { x: 0, y: 0 }));
      ed(doc, () => { for (const f of doc.fragments()) doc.updateAtom([...f][1], { enhStereo: { type: 'and', group: 1 } }); });
      // (the last text grouped with the structure stays so)
      const mine = [...doc.fragments()].map((f) => [...f]).sort((a, b) => a.length - b.length)[0];
      group(doc, [label(doc, 'dr').id], [], mine);
      redraw(doc, id, (e) => { e.paths[0].points[0].g = 1; });
      redraw(doc, id, (e) => { const c = structuredClone(e.paths[0].points[0].drawn!); change(c); e.paths[0].points[0] = { ...e.paths[0].points[0], drawn: c }; });
      expect([...doc.atoms.values()].flatMap((a) => (a.enhStereo ? [a.enhStereo.group] : []))).toEqual([1, 1]);
      const g = label(doc, 'dr').grp;
      expect(g).toBeDefined();
      expect([...doc.atoms.values()].filter((a) => a.grp === g).length).toBe(4);
      expect([label(doc, 'major')?.grp, label(doc, 'minor')?.grp]).toEqual([undefined, undefined]);
    }
  });
  it('are not joined by a grouped structure put in since with the same number', () => {
    const doc = new Doc(), id = ed(doc, () => putEnergy(doc, plainMeasure(doc), energy([undefined, undefined]), { x: 0, y: 0 }));
    group(doc, [label(doc, 'A').id], [[...doc.shapes.values()].filter((s) => s.kind === 'line')[0].id]);
    const n = label(doc, 'A').grp!, c = chain(5);
    for (const a of c.atoms) a.grp = n;
    redraw(doc, id, (e) => { e.paths[0].points[1] = { ...e.paths[0].points[1], drawn: c }; });
    expect(label(doc, 'A').grp).toBe(n);
    const of = new Set([...doc.atoms.values()].map((a) => a.grp));
    expect(of.size).toBe(1);
    expect(of.has(n)).toBe(false);
    expect(of.has(undefined)).toBe(false);
  });
  it('do not take another species\' line when the species change places', () => {
    const doc = new Doc(), id = ed(doc, () => putEnergy(doc, plainMeasure(doc), energy([undefined, undefined]), { x: 0, y: 0 }));
    group(doc, [label(doc, 'A').id], [[...doc.shapes.values()].filter((s) => s.kind === 'line')[0].id]);
    redraw(doc, id, (e) => { e.paths[0].points.reverse(); });
    expect([...doc.shapes.values()].filter((s) => s.kind === 'line' && s.grp !== undefined)).toEqual([]);
  });
});

describe('the handles of an energy diagram made very small', () => {
  it('make it smaller as well as larger', () => {
    const b = { x1: 0, y1: 0, x2: 2 * L, y2: 2 * L }, d = energy([], { w: 3 * L, h: 2.5 * L, margins: { l: 0, t: 0, r: 0, b: 0 } });
    expect(plotFromBox(b, d, L)).toMatchObject({ w: 2 * L, h: 2 * L });
    expect(plotFromBox({ ...b, x2: 1, y2: 1 }, d, L).w).toBe(L);
    expect(plotFromBox(b, { ...d, w: 20 * L }, L).w).toBe(4 * L);
  });
});

describe('a Smart Scheme made very small', () => {
  it('brings a species in at the size of the others', () => {
    const doc = new Doc(), m = plainMeasure(doc);
    const id = ed(doc, () => {
      const [a, b] = [50, 700].map((x, i) => doc.addCaption({ x, y: 100, runs: [{ text: i ? 'End' : 'Start' }], justify: 'center' }).id);
      const r = doc.addArrow({
        tail: { x: 80, y: 100 }, head: { x: 670, y: 100 }, sweep: 0, headStyle: 'full', tailStyle: 'none', headType: 'solid', headLength: 6, headWidth: 1.5, line: 'solid', noGo: false, equilibrium: false,
        step: { reactants: [`c${a}`], products: [`c${b}`], above: [], below: [], manual: true },
      });
      return makeSmart(doc, m, { atoms: new Set(), bonds: new Set(), captions: new Set([a, b]), arrows: new Set([r.id]), shapes: new Set() })!;
    });
    ed(doc, () => { const s = doc.shapes.get(id)!; resizeSmart(doc, m, id, (s.x2 - s.x1) / 10, s.y2 - s.y1); });
    const sizes = [...doc.captions.values()].map((c) => c.runs[0].size);
    expect(sizes).toEqual([2, 2]);
    expect(doc.shapes.get(id)!.smart!.fmt!.speciesSize).toBe(2);
  });
});

describe('the card of an energy diagram', () => {
  type Points = EnergyData['paths'][number]['points'];
  function card(points: Points) {
    const { doc } = editor();
    const id = ed(doc, () => putEnergy(doc, plainMeasure(doc), energy([], { paths: [{ name: '', color: '#000000', points }] }), { x: 0, y: 0 }));
    const none = () => undefined;
    const pane = new DiagramPane({
      doc: () => doc, shown: () => true, selected: () => id, screenRect: (r: unknown) => r, area: () => ({ x1: 0, y1: 0, x2: 900, y2: 700 }),
      edit: none, editDiagramStructure: none, restyleNewman: none, restyleDiagram: none, restylePlate: none,
      restyleEnergy: (t: number, patch: Partial<EnergyData>) => ed(doc, () => { putEnergy(doc, plainMeasure(doc), { ...doc.shapes.get(t)!.energy!, ...patch }, { x: 0, y: 0 }, t); }),
    } as unknown as ConstructorParameters<typeof DiagramPane>[0]);
    pane.refresh();
    const type = (field: string, value: string) => {
      const el = pane.el.querySelector<HTMLInputElement>(`[data-dp-field="${field}"]`)!;
      el.focus();
      el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.blur();
      pane.refresh();
    };
    return { type, point: (k: number) => doc.shapes.get(id)!.energy!.paths[0].points[k] };
  }
  it('gives a species its raised letters as typed, with the rest of its looks', () => {
    const { type, point } = card([{ label: 'X_{a}', rich: [{ text: 'X', bold: true }, { text: 'a', sub: true, bold: true }], g: 0 }, { label: 'P', g: -5 }]);
    type('en-label-0', 'X^{a}');
    expect(point(0)).toMatchObject({ label: 'X^{a}', rich: [{ text: 'X', bold: true }, { text: 'a', sup: true, bold: true }] });
  });
  it('lets go of a lowered letter typed plain', () => {
    const { type, point } = card([{ label: 'X_{a}', rich: [{ text: 'X', bold: true }, { text: 'a', sub: true, bold: true }], g: 0 }, { label: 'P', g: -5 }]);
    type('en-label-0', 'Xa');
    expect(point(0).label).toBe('Xa');
    expect((point(0).rich ?? []).some((p) => p.sub)).toBe(false);
  });
  it('gives an energy typed back on a later visit the value from its file', () => {
    // (0.02 hartree is 12.55 kcal/mol: 627.5095 kcal/mol a hartree, CODATA 2018)
    const { type, point } = card([{ label: 'A', g: 0, eh: -1.5 }, { label: 'B', g: 12.55, eh: -1.48 }, { label: 'C', g: -12.55, eh: -1.52 }]);
    type('en-val-1', '14');
    expect(point(1)).toEqual({ label: 'B', g: 14 });
    type('en-val-1', '12.55');
    expect(point(1)).toEqual({ label: 'B', g: 12.55, eh: -1.48 });
  });
});

describe('the 3-D window with no shape that has the hand drawn', () => {
  it('says so, and says nothing where one has it', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    onTestFinished(() => { vi.unstubAllGlobals(); });
    const c = { xyz: [0, 0, 0, 1.5, 0, 0], energy: null };
    expect(drawnHands({ mirrors: false, of: () => 'mirror' }, [c])).toEqual({ shapes: [c], otherHand: true });
    expect(drawnHands({ mirrors: false, of: () => 'drawn' }, [c])).toEqual({ shapes: [c] });
    const model: Model3d = { atoms: [{ z: 6, charge: 0 }, { z: 6, charge: 0 }], bonds: [{ a: 0, b: 1, order: 1, aromatic: false }], conformers: [c] };
    const said = (m: Model3d) => { editor(); const v = new Viewer3d(() => {}); v.show(m, 'Test', () => {}); return (v as unknown as { note: HTMLElement }).note.textContent; };
    expect(said({ ...model, otherHand: true })).toContain('the axis with the hand it is drawn with');
    expect(said(model)).toBe('');
  });
});
