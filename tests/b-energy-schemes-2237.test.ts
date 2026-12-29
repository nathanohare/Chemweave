// @vitest-environment jsdom
//
// Energy diagrams drawn again after changes by hand, Arrange Scheme run twice, the ring tools on a carbon with no
// room, Redo of Lock, and a Smart Scheme's text sized by hand after a resize. The structures are plain chains built
// here; there are no chemistry values but carbon's four bonds.

import { describe, expect, it, onTestFinished } from 'vitest';
import { Doc, PARTIAL, type Atom, type Contents, type Shape } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { groupSelection, ungroupSelection } from '../src/editor/groups';
import type { Selection } from '../src/editor/arrange';
import { plainMeasure } from '../src/chem/reaction';
import { TEMPLATES } from '../src/chem/templates';
import { sproutGroup } from '../src/chem/sprouts';
import { putOrbital, type OrbitalSpec } from '../src/chem/orbitals';
import { applyArrange, planArrange } from '../src/chem/scheme-arrange';
import { arrangeSmart, formatSmart, makeSmart, readSmart, resizeSmart } from '../src/chem/smart-scheme';
import { cleanFormat } from '../src/chem/smart-format';
import { plateFromBox } from '../src/design/plates';
import { ENERGY_DEFAULTS, plotFromBox, putEnergy, type EnergyData } from '../src/design/energy';

const L = 14.4;
const ed = <T,>(doc: Doc, f: () => T): T => { let r!: T; doc.edit('t', () => { r = f(); }); return r; };
const pick = (p: Partial<Selection>): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set(), ...p });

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

/** A zigzag chain of `n` carbons, with orbitals of these kinds on its first and the groups of `edit`. */
function chain(n: number, orbitals: string[] = [], edit?: (doc: Doc, ids: number[]) => void): Contents {
  const doc = new Doc();
  ed(doc, () => {
    const ids = Array.from({ length: n }, (_, i) => doc.addAtom(i * L, i % 2 ? 6 : 0, 6).id);
    ids.slice(1).forEach((a, i) => doc.addBond(ids[i], a, 1));
    for (const kind of orbitals) putOrbital(doc, { kind, look: 'outline', angle: 0, size: L } as OrbitalSpec, { x: 0, y: 0 }, ids[0]);
    edit?.(doc, ids);
  });
  return structuredClone(doc.contents());
}
/** Species far apart on one pathway, each `chain` its structure. */
function diagram(structures: Contents[]) {
  const doc = new Doc();
  const d = {
    ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', axis: false, w: 1000, h: 180,
    paths: [{ name: '', color: '#000000', points: structures.map((drawn, k) => ({ label: 'ABCDEFGH'[k], g: -5 * k, drawn })) }],
  } as EnergyData;
  const id = ed(doc, () => putEnergy(doc, plainMeasure(doc), d, { x: 0, y: 0 }));
  /** Drawn again with its first energy changed, as after typing one in its window. */
  const redraw = (g: number, change?: (e: EnergyData) => void) => ed(doc, () => {
    const s = doc.shapes.get(id)!, e = structuredClone(s.energy!), mg = e.margins!;
    e.paths[0].points[0].g = g;
    change?.(e);
    putEnergy(doc, plainMeasure(doc), e, { x: s.x1 + mg.l, y: s.y1 + mg.t }, id);
  });
  const half = (k: number): Atom[] => [...doc.atoms.values()].filter((a) => (a.x < 500) === (k === 0));
  return { doc, id, redraw, half };
}

describe('a species of an energy diagram grouped by hand', () => {
  it('stays in its group with a text box when the diagram is drawn again', () => {
    const { doc, redraw, half } = diagram([chain(4), chain(6)]);
    const text = ed(doc, () => {
      const c = doc.addCaption({ x: 900, y: 400, runs: [{ text: 'mine' }] });
      groupSelection(doc, pick({ atoms: new Set(half(0).map((a) => a.id)), captions: new Set([c.id]) }));
      return c.id;
    });
    const grp = doc.captions.get(text)!.grp;
    expect(grp).toBeDefined();
    for (const g of [1, 2]) {
      redraw(g);
      expect(half(0).map((a) => a.grp)).toEqual([grp, grp, grp, grp]);
      expect(doc.captions.get(text)!.grp).toBe(grp);
      expect(half(1).every((a) => a.grp === undefined)).toBe(true);
    }
  });
  it('gives a structure added since a group of its own', () => {
    const grouped = chain(3, [], (doc, ids) => groupSelection(doc, pick({ atoms: new Set([...ids, doc.addAtom(0, 2 * L, 8).id]) })));
    const { doc, redraw, half } = diagram([chain(4), chain(6)]);
    ed(doc, () => { const c = doc.addCaption({ x: 900, y: 400, runs: [{ text: 'mine' }] }); groupSelection(doc, pick({ atoms: new Set(half(0).map((a) => a.id)), captions: new Set([c.id]) })); });
    const grp = half(0)[0].grp;
    redraw(1, (e) => { e.paths[0].points[1].drawn = grouped; });
    const now = new Set(half(1).map((a) => a.grp));
    expect(now.size).toBe(1);
    expect([...now][0]).toBeDefined();
    expect(now.has(grp)).toBe(false);
  });
});

describe('a structure with a group inside its group', () => {
  it('is renumbered whole where a group made by hand has its numbers', () => {
    const nested = chain(3, [], (doc, ids) => { ids.forEach((a) => doc.updateAtom(a, { grp: 1, grpPath: [1, 2] })); });
    const { doc, redraw, half } = diagram([chain(4), chain(6)]);
    ed(doc, () => { for (const a of half(0)) doc.updateAtom(a.id, { grp: 1 }); });
    redraw(1, (e) => { e.paths[0].points[1].drawn = nested; });
    expect(half(0).every((a) => a.grp === 1)).toBe(true);
    for (const a of half(1)) { expect(a.grp).not.toBe(1); expect(a.grpPath).toContain(a.grp); expect(a.grpPath).not.toContain(1); }
  });
});

describe('a structure given new groups in the Structure editor', () => {
  it('has the groups it was given there, not the ones it had on the diagram', () => {
    const two = (doc: Doc, ids: number[]) => doc.addAtom(ids.length * L, 3 * L, 8).id;
    const grouped = chain(3, [], (doc, ids) => { groupSelection(doc, pick({ atoms: new Set([...ids, two(doc, ids)]) })); });
    const plain = structuredClone(grouped);
    for (const a of plain.atoms) delete a.grp;
    for (const [was, now] of [[plain, grouped], [grouped, plain]]) {
      const { redraw, half } = diagram([chain(4), was]);
      redraw(1, (e) => { e.paths[0].points[1].drawn = structuredClone(now); });
      expect(half(1).map((a) => a.grp !== undefined)).toEqual(half(1).map(() => now === grouped));
    }
  });
});

describe('one AND group given by hand to two species', () => {
  it('stays one group when the diagram is drawn again', () => {
    const { doc, redraw, half } = diagram([chain(4), chain(6)]);
    ed(doc, () => { for (const k of [0, 1]) doc.updateAtom(half(k)[1].id, { enhStereo: { type: 'and', group: 1 } }); });
    const groups = () => [0, 1].map((k) => half(k).flatMap((a) => a.enhStereo?.group ?? []));
    for (const g of [1, 2]) { redraw(g); expect(groups()).toEqual([[1], [1]]); }
  });
});

describe('a copy of a species put in before it', () => {
  it('has a stereo group of its own', () => {
    const one = chain(4, [], (doc, ids) => doc.updateAtom(ids[1], { enhStereo: { type: 'and', group: 1 } }));
    const { doc, id } = diagram([one, chain(6)]);
    ed(doc, () => {
      const s = doc.shapes.get(id)!, mg = s.energy!.margins!, was = s.energy!, q = was.paths[0].points;
      putEnergy(doc, plainMeasure(doc), { ...was, paths: [{ ...was.paths[0], points: [{ ...q[0], drawn: structuredClone(q[0].drawn!) }, ...q] }] }, { x: s.x1 + mg.l, y: s.y1 + mg.t }, id);
    });
    const groups = [...doc.atoms.values()].flatMap((a) => a.enhStereo?.group ?? []);
    expect(groups).toHaveLength(2);
    expect(new Set(groups).size).toBe(2);
    expect(groups).toContain(1);
  });
});

describe('an orbital on a species of an energy diagram', () => {
  const lobes = (doc: Doc): Shape[] => [...doc.shapes.values()].filter((s) => s.orb);
  it('stays taken apart, and grouped again, when the diagram is drawn again', () => {
    const { doc, redraw } = diagram([chain(4, ['p']), chain(6)]);
    const ids = () => new Set(lobes(doc).map((s) => s.id));
    ed(doc, () => ungroupSelection(doc, pick({ shapes: ids() })));
    redraw(1);
    expect(lobes(doc).length).toBeGreaterThan(1);
    expect(lobes(doc).map((s) => s.grp)).toEqual(lobes(doc).map(() => undefined));
    ed(doc, () => { groupSelection(doc, pick({ shapes: ids() })); doc.updateShape(lobes(doc)[0].id, { color: '#ff0000' }); });
    redraw(2);
    const grp = lobes(doc)[0].grp;
    expect(grp).toBeDefined();
    expect(lobes(doc).map((s) => s.grp)).toEqual(lobes(doc).map(() => grp));
  });
});

describe('species at one level of an energy diagram', () => {
  /** The box of each species' atoms, for structures drawn one after another at the same level. */
  function boxes(structures: Contents[]) {
    const doc = new Doc();
    const d = { ...ENERGY_DEFAULTS, axis: false, w: 300, h: 180, paths: structures.map((drawn, k) => ({ name: `p${k}`, color: '#000000', points: [{ label: `X${k}`, g: 0, drawn }] })) } as unknown as EnergyData;
    ed(doc, () => putEnergy(doc, plainMeasure(doc), d, { x: 0, y: 0 }));
    const all = [...doc.atoms.values()];
    let at = 0;
    return structures.map((c) => { const mine = all.slice(at, at += c.atoms.length); return { y1: Math.min(...mine.map((a) => a.y)), y2: Math.max(...mine.map((a) => a.y)) }; }).sort((p, q) => p.y1 - q.y1);
  }
  it('are drawn on the other side of the level where there is no more room on one', () => {
    const at = boxes(Array.from({ length: 9 }, () => chain(5)));
    at.slice(1).forEach((b, i) => expect(b.y1).toBeGreaterThan(at[i].y2));
  });
});

describe('a structure drawn far out from its level', () => {
  it('does not take in a chain drawn on an atom dragged far below the diagram', () => {
    const { doc, id, redraw } = diagram([chain(4, [], (doc) => { doc.addAtom(0, 3 * L, 8); }), chain(6)]);
    const o = [...doc.atoms.values()].find((a) => a.z === 8)!.id, low = doc.shapes.get(id)!.y2;
    ed(doc, () => doc.moveAtoms([o], 0, low + 14 * L - doc.atoms.get(o)!.y));
    redraw(1);
    const ox = () => [...doc.atoms.values()].find((a) => a.z === 8)!;
    ed(doc, () => { const f = { ...ox() }; doc.moveAtoms([f.id], 0, doc.shapes.get(id)!.y2 + 14 * L - f.y); let from = f.id; for (let i = 1; i <= 6; i++) { const a = doc.addAtom(f.x + i * L, ox().y, 6).id; doc.addBond(from, a, 1); from = a; } });
    const at = ox().y;
    redraw(2);
    redraw(3);
    expect(ox().y).toBeCloseTo(at, 5);
    expect(doc.shapes.get(id)!.energy!.paths[0].points[0].drawn!.atoms.length).toBeLessThanOrEqual(5);
  });
  it('is found again after atoms are added to it by hand', () => {
    const doc = new Doc();
    const d = { ...ENERGY_DEFAULTS, axis: false, w: 300, h: 180, paths: Array.from({ length: 9 }, (_, k) => ({ name: `p${k}`, color: '#000000', points: [{ label: `X${k}`, g: 0, drawn: chain(5) }] })) } as unknown as EnergyData;
    const id = ed(doc, () => putEnergy(doc, plainMeasure(doc), d, { x: 0, y: 0 }));
    const top = [...doc.atoms.values()].reduce((p, a) => (a.y < p.y ? a : p));
    ed(doc, () => { let from = top.id; for (let i = 1; i <= 6; i++) { const a = doc.addAtom(top.x + (i % 2) * 6, top.y - i * L, 8).id; doc.addBond(from, a, 1); from = a; } });
    expect(doc.atoms.size).toBe(51);
    ed(doc, () => { const s = doc.shapes.get(id)!, e = structuredClone(s.energy!), mg = e.margins!; e.paths[0].name = 'other'; putEnergy(doc, plainMeasure(doc), e, { x: s.x1 + mg.l, y: s.y1 + mg.t }, id); });
    expect(doc.atoms.size).toBe(51);
  });
});

describe('the count of a repeat unit on an energy diagram', () => {
  it('is given room, clear of the structure under it', () => {
    const size = 18;
    for (let down = 12; down < 17; down++) {
      const repeated = chain(5, [], (doc) => {
        doc.addShape({ kind: 'bracket', x1: 0.5 * L, y1: down, x2: 0.5 * L, y2: -8, bracketPair: 1 });
        doc.addShape({ kind: 'bracket', x1: 3.5 * L, y1: -8, x2: 3.5 * L, y2: down, bracketPair: 1, repeat: 'n', repeatLook: { size } });
      });
      const doc = new Doc();
      const d = { ...ENERGY_DEFAULTS, axis: false, w: 300, h: 180, paths: [chain(12), repeated].map((c, k) => ({ name: `p${k}`, color: '#000000', points: [{ label: `X${k}`, g: 0, drawn: c }] })) } as unknown as EnergyData;
      ed(doc, () => putEnergy(doc, plainMeasure(doc), d, { x: 0, y: 0 }));
      const label = [...doc.shapes.values()].find((s) => s.repeat)!, under = Math.min(...[...doc.atoms.values()].slice(0, 12).map((a) => a.y));
      const foot = Math.max(label.y1, label.y2);
      expect(foot).toBeLessThan(under);
      // (the count hangs below the foot of its bracket: its baseline 0.31 of its size under it, plus what hangs lower)
      expect(under - foot, `${down}`).toBeGreaterThan(0.52 * size);
    }
  });
});

describe('an energy diagram made very small', () => {
  it('keeps its size when it is drawn again', () => {
    const { doc, ed: e } = editor();
    const d = { ...ENERGY_DEFAULTS, axis: false, w: 240, h: 150, paths: [{ name: '', color: '#000000', points: [{ label: 'A', g: 0 }, { label: 'B', g: -5 }] }] } as unknown as EnergyData;
    const id = ed(doc, () => putEnergy(doc, plainMeasure(doc), d, { x: 0, y: 0 }));
    e.sel = pick({ shapes: new Set([id]) });
    e.scaleSelection(0.15);
    const plot = () => { const x = doc.shapes.get(id)!.energy!; return [x.w, x.h]; };
    expect(plot()[0]).toBeCloseTo(36, 5);
    e.energyInsertAt(id, 0, 0);
    expect(doc.shapes.get(id)!.energy!.paths[0].points).toHaveLength(3);
    expect(plot()[0]).toBeCloseTo(36, 5);
    expect(plot()[1]).toBeCloseTo(22.5, 1);
  });
});

describe('Arrange Scheme run again', () => {
  const run = (kind: 'snake' | 'down', seed: number) => {
    const rnd = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    const doc = new Doc(), m = plainMeasure(doc);
    ed(doc, () => {
      const first = [0, 1, 2, 3, 4].map(() => 2 + rnd(6)).map((n, i) => { const ids = Array.from({ length: n }, (_, j) => doc.addAtom(i * 200 + j * L, (j % 2) * 7, 6).id); ids.slice(1).forEach((a, j) => doc.addBond(ids[j], a, 1)); return ids[0]; });
      first.slice(1).forEach((to, i) => {
        const above = doc.addCaption({ x: i * 200 + 130, y: -8, runs: [{ text: 'x'.repeat(1 + rnd(25)) }], justify: 'center' }).id;
        const below = doc.addCaption({ x: i * 200 + 130, y: 14, runs: [{ text: 'y'.repeat(1 + rnd(25)) }], justify: 'center' }).id;
        doc.addArrow({
          tail: { x: i * 200 + 120, y: 0 }, head: { x: i * 200 + 180, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5,
          step: { reactants: [`a${first[i]}`], products: [`a${to}`], above: [`c${above}`], below: [`c${below}`], manual: true },
        });
      });
    });
    const at = () => [...doc.atoms.values(), ...doc.captions.values()].flatMap((a) => [a.x, a.y]);
    const moves: number[] = [];
    for (let i = 0; i < 4; i++) {
      const was = at(), plan = planArrange(doc, m, { atoms: new Set(doc.atoms.keys()), captions: new Set(doc.captions.keys()), shapes: new Set(), arrows: new Set(doc.arrows.keys()) }, { kind, perRow: 2 } as Parameters<typeof planArrange>[3]);
      ed(doc, () => applyArrange(doc, m, plan!));
      moves.push(Math.max(...at().map((v, k) => Math.abs(v - was[k]))));
    }
    return moves;
  };
  it('leaves a scheme it has laid out where it is', () => {
    for (const kind of ['snake', 'down'] as const) for (let seed = 1; seed < 30; seed++) for (const by of run(kind, seed * 7919).slice(1)) expect(by, `${kind} ${seed}`).toBeLessThan(0.05);
  });
});

describe('the smallest size of a diagram\'s plot', () => {
  it('is that of a plate made smaller still, once Scale has done so', () => {
    const at = (w: number) => plateFromBox({ x1: 0, y1: 0, x2: 10, y2: 10 }, { w, h: w, margins: { l: 1, t: 1, r: 1, b: 1 } } as unknown as Parameters<typeof plateFromBox>[1], L);
    expect([at(8).w, at(8).h]).toEqual([8, 8]);
    expect([at(100).w, at(100).h]).toEqual([2 * L, 2 * L]);
  });
  it('is a sound one for a file with no size, or a bad one', () => {
    const d = { ...ENERGY_DEFAULTS, paths: [] } as unknown as EnergyData;
    for (const [w, h] of [[undefined, undefined], ['x', null], [-50, 0]]) {
      const p = plotFromBox({ x1: 0, y1: 0, x2: 20, y2: 20 }, { ...d, w, h } as unknown as EnergyData, L);
      expect([p.w, p.h]).toEqual([4 * L, 3 * L]);
    }
  });
});

describe('a ring put on a carbon with no room for it', () => {
  /** A double bond with a methyl group on one end; a six-membered ring clicked or dragged on an end of it. */
  function ring(on: 'methyl' | 'vinyl' | 'CH2', how: 'click' | 'drag' | 'template'): { doc: Doc; at: number } {
    const { doc, ed: e } = editor();
    const at = ed(doc, () => {
      const c = [doc.addAtom(0, 0, 6), doc.addAtom(L, 0, 6), doc.addAtom(1.5 * L, 0.87 * L, 6)].map((a) => a.id);
      doc.addBond(c[0], c[1], 2); doc.addBond(c[1], c[2], 1);
      return { CH2: c[0], vinyl: c[1], methyl: c[2] }[on];
    });
    const a = doc.atoms.get(at)!;
    if (how === 'click') ed(doc, () => e.ringClick({ kind: 'atom', id: at }, { x: a.x, y: a.y }, 6, false, false, false));
    else {
      e.tool = { kind: 'ring', size: 6, aromatic: false };
      e.finishDraw({ start: { x: a.x, y: a.y }, startScreen: { x: 0, y: 0 }, hit: { kind: 'atom', id: at }, button: 0, moved: true, shift: false, alt: false, ctrl: false, mode: 'draw', last: a }, { x: a.x + 5, y: a.y - 40 });
    }
    return { doc, at };
  }
  const bonds = (doc: Doc, id: number) => (doc.adj.get(id) ?? []).reduce((n, b) => n + doc.bonds.get(b)!.order, 0);
  it('hangs on a new bond where the carbon has a double bond and another', () => {
    for (const how of ['click', 'drag'] as const) {
      const { doc, at } = ring('vinyl', how);
      expect(bonds(doc, at), how).toBe(4);
      expect(doc.atoms.size, how).toBe(9);
      const end = ring('CH2', how);
      expect(bonds(end.doc, end.at), how).toBe(4);
    }
  });
  it('leaves a sugar, joined by one bond, sharing the carbon', () => {
    const { doc, ed: e } = editor();
    const t = TEMPLATES.find((x) => x.id === 'b-glc')!;
    const at = ed(doc, () => { const c = [0, 1, 2].map((i) => doc.addAtom(i * L, i % 2 ? 6 : 0, 6).id); doc.addBond(c[0], c[1], 2); doc.addBond(c[1], c[2], 1); return c[1]; });
    const a = doc.atoms.get(at)!;
    const got = e.templateChoices(t, { kind: 'atom', id: at }, { x: a.x, y: a.y }, null, false);
    expect(got.length).toBeGreaterThan(0);
    expect(got.every((c: { bondFrom?: number }) => c.bondFrom === undefined)).toBe(true);
  });
  it('leaves a chair with bonds on it as it was: no fifth bond on an end carbon or a CH2', () => {
    for (const name of ['chair-ae', 'boat-ae', 'cyclobutane-ae']) for (const n of [2, 3]) {
      const { doc, ed: e } = editor();
      const at = ed(doc, () => { const c = Array.from({ length: n }, (_, i) => doc.addAtom(i * L, i % 2 ? 6 : 0, 6).id); c.slice(1).forEach((a, i) => doc.addBond(c[i], a, 1)); return c[1]; });
      const a = doc.atoms.get(at)!;
      ed(doc, () => e.placeTemplateAt(name, { kind: 'atom', id: at }, { x: a.x, y: a.y }, null, false));
      expect(doc.atoms.size, name).toBeGreaterThan(n + 3);
      for (const x of doc.atoms.values()) expect(bonds(doc, x.id), `${name} on ${n}`).toBeLessThanOrEqual(4);
    }
  });
  it('does not count a partial bond', () => {
    const doc = new Doc();
    const id = ed(doc, () => { const c = [0, 1, 2].map((i) => doc.addAtom(i * L, i % 2 ? 6 : 0, 6).id); doc.addBond(c[0], c[1], 2); doc.addBond(c[1], c[2], PARTIAL); sproutGroup(doc, c[1], 'cyclohexyl'); return c[1]; });
    expect(doc.atoms.size).toBe(8);
    expect(doc.degree(id)).toBe(4);
  });
  it('hangs on a new bond from its key too', () => {
    for (const n of ['cyclohexyl', 'cyclopentyl', 'cyclopropyl'] as const) {
      const doc = new Doc();
      const id = ed(doc, () => { const c = [0, 1, 2].map((i) => doc.addAtom(i * L, i % 2 ? 6 : 0, 6).id); doc.addBond(c[0], c[1], 2); doc.addBond(c[1], c[2], 1); sproutGroup(doc, c[1], n); return c[1]; });
      expect(bonds(doc, id), n).toBe(4);
    }
  });
  it('hangs on a new bond where the carbon is written as C', () => {
    const { doc, ed: e } = editor();
    const at = ed(doc, () => { const c = [0, 1, 2].map((i) => doc.addAtom(i * L, i % 2 ? 6 : 0, 6).id); doc.addBond(c[0], c[1], 2); doc.addBond(c[1], c[2], 1); doc.updateAtom(c[1], { label: 'C' }); return c[1]; });
    ed(doc, () => e.ringClick({ kind: 'atom', id: at }, { x: 0, y: 0 }, 6, false, false, false));
    expect(bonds(doc, at)).toBe(4);
  });
  it('shares a carbon with room for it, as before', () => {
    for (const how of ['click', 'drag'] as const) expect(ring('methyl', how).doc.atoms.size, how).toBe(8);
  });
});

describe('Redo of Lock', () => {
  it('leaves nothing locked selected', () => {
    const { doc, ed: e } = editor();
    const id = ed(doc, () => doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 40, y2: 40 }).id);
    doc.edit('Lock', () => doc.updateShape(id, { locked: true }));
    e.undo();
    expect([...e.sel.shapes]).toEqual([id]);
    e.redo();
    expect(doc.shapes.get(id)!.locked).toBe(true);
    expect([...e.sel.shapes]).toEqual([]);
  });
});

describe('a Smart Scheme sized by hand after a resize', () => {
  function scheme(doc = new Doc()) {
    const m = plainMeasure(doc);
    const id = ed(doc, () => {
      const cap = (x: number, y: number, text: string) => doc.addCaption({ x, y, runs: [{ text }], justify: 'center' }).id;
      const [a, b, over] = [cap(50, 100, 'Start'), cap(175, 100, 'End'), cap(112, 90, 'heat')];
      const r = doc.addArrow({
        tail: { x: 80, y: 100 }, head: { x: 145, y: 100 }, sweep: 0, headStyle: 'full', tailStyle: 'none', headType: 'solid', headLength: 6, headWidth: 1.5, line: 'solid', noGo: false, equilibrium: false,
        step: { reactants: [`c${a}`], products: [`c${b}`], above: [`c${over}`], below: [], manual: true },
      });
      return makeSmart(doc, m, pick({ captions: new Set([a, b, over]), arrows: new Set([r.id]) }), { layout: 'line' })!;
    });
    const s = doc.shapes.get(id)!;
    ed(doc, () => resizeSmart(doc, m, id, (s.x2 - s.x1) * 1.5, (s.y2 - s.y1) * 1.5));
    const text = (t: string) => [...doc.captions.values()].find((c) => c.runs.map((r) => r.text).join('') === t)!;
    return { doc, m, id, text, size: (t: string) => text(t).runs[0].size! };
  }
  it('keeps that size at the next layout, with the rest as resized', () => {
    const { doc, m, id, text, size } = scheme();
    const resized = size('End');
    expect(resized).toBeGreaterThan(doc.style.captionSize);
    ed(doc, () => { doc.updateCaption(text('Start').id, { runs: [{ text: 'Start', size: 30 }] }); arrangeSmart(doc, m, id); });
    expect(size('Start')).toBe(30);
    expect(size('End')).toBeCloseTo(resized, 1);
  });
  it('takes the size set for the whole scheme, and what is added comes in at the resized one', () => {
    const { doc, m, id, text, size } = scheme();
    const resized = size('End');
    ed(doc, () => { doc.updateCaption(text('End').id, { runs: [{ text: 'End', size: doc.style.captionSize }] }); arrangeSmart(doc, m, id); });
    expect(size('End')).toBeCloseTo(resized, 1);
    ed(doc, () => { doc.updateCaption(text('Start').id, { runs: [{ text: 'Start', size: 30 }] }); formatSmart(doc, m, id, { ...doc.shapes.get(id)!.smart!.fmt, speciesSize: 13, byResize: [] }); });
    expect([size('Start'), size('End')]).toEqual([13, 13]);
    expect(readSmart(doc, m, id)).toBeTruthy();
  });
  it('brings an arrow and a condition added later, at the style\'s own sizes, to the scheme\'s', () => {
    const doc = new Doc();
    doc.style = { ...doc.style, arrowHeadLength: 6.25, arrowTextSize: 8 };
    const { m, id, text } = scheme(doc);
    const fmt = doc.shapes.get(id)!.smart!.fmt!, r = [...doc.arrows.values()][0];
    ed(doc, () => { doc.updateArrow(r.id, { headLength: 6.25 }); doc.updateCaption(text('heat').id, { runs: [{ text: 'heat' }] }); arrangeSmart(doc, m, id); });
    expect(doc.arrows.get(r.id)!.headLength).toBe(fmt.headLength);
    expect(text('heat').runs[0].size).toBe(fmt.textSize);
  });
  it('reads only known sizes from a file', () => {
    expect(cleanFormat({ speciesSize: 12, byResize: ['speciesSize', 'textSize', 'x', 3] })).toEqual({ speciesSize: 12, byResize: ['speciesSize'] });
    expect(cleanFormat({ speciesSize: 12, byResize: 'speciesSize' })).toEqual({ speciesSize: 12 });
  });
});
