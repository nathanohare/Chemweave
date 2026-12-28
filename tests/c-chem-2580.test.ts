// @vitest-environment jsdom
//
// Chemistry reading, drawing and editing (coordinators #2580): reagents over an arrow, Electron Count, labels and molfiles,
// ring fusion, catalytic cycles, Arrange Scheme, Fill Rings, group copies, hidden plates and brackets, Undo and Redo of a
// caption, charges in a table's cells, gaps where bonds cross, and stacked area charts. One describe for each line of the change file.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc, type Arrow, type Atom, type Bond, type Entity, type StepRoles, type TableData } from '../src/model';
import { looksTangled } from '../src/chem/cleanup';
import { cycleCurves, fitEllipse } from '../src/chem/cycle-path';
import * as cyclePath from '../src/chem/cycle-path';
import { layoutNet, readNet, type NetLink } from '../src/chem/cycle-net';
import { countElectrons } from '../src/chem/electrons';
import { buildCycle } from '../src/chem/cycles';
import { cleanUpCycle, makeSmart, readSmart } from '../src/chem/smart-scheme';
import { fusions3d, template3d } from '../src/chem/fuse3d';
import { toMolfile, v3000Molfile } from '../src/chem/molfile';
import { followPins, makePin } from '../src/chem/pins';
import { plainMeasure, rolesOf, schemeItems } from '../src/chem/reaction';
import { fillRings } from '../src/chem/ring-fill';
import { applyArrange, planArrange, type Scope } from '../src/chem/scheme-arrange';
import { reagentSpecies, speciesFormula } from '../src/chem/species';
import { TEMPLATES, freePlacement, placeTemplate, templateById } from '../src/chem/templates';
import { countCrossings } from '../src/chem/untangle';
import { newPlate, putPlate } from '../src/design/plates';
import { Editor } from '../src/editor/editor';
import { readRows } from '../src/editor/grid-arrange';
import { freshGroups } from '../src/editor/groups';
import { refitTableFigures } from '../src/editor/table-figs';
import type { Vec } from '../src/geom';
import { drawChart } from '../src/render/chart-draw';
import { recordPicture } from '../src/render/picture';
import { Renderer } from '../src/render/renderer';
import { VectorContext, type Seg } from '../src/render/vector';
import { chartData, chartFromRange } from '../src/sheet/chart';
import { Workbook } from '../src/sheet/workbook';
import { deleteRow, emptyTable, layoutTable } from '../src/table';
import { arialWidth } from '../src/text-metrics';

beforeAll(() => {
  const g = globalThis as { Path2D?: unknown; ResizeObserver?: unknown };
  g.Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
  g.ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, {
    get: (t, k: string) => (k in t ? t[k] : () => ({ width: 10, data: new Uint8ClampedArray(16) })),
    set: (t, k: string, v) => { t[k] = v; return true; },
  })) as never;
  window.requestAnimationFrame = () => 0;
});
afterEach(() => { document.body.innerHTML = ''; });

const L = 14.4;
const all = (): Scope => ({ atoms: new Set(), captions: new Set(), shapes: new Set(), arrows: new Set() });
const none = () => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });
const ARROW: Omit<Arrow, 'id' | 'tail' | 'head'> = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 2 };
const arrow = (doc: Doc, x1: number, y1: number, x2: number, y2: number, step?: StepRoles) => doc.addArrow({ ...ARROW, tail: { x: x1, y: y1 }, head: { x: x2, y: y2 }, ...(step ? { step } : {}) }).id;
const text = (doc: Doc, t: string, x: number, y: number) => doc.addCaption({ x, y, runs: [{ text: t }], justify: 'left' }).id;
/** Two carbons round (x, y). */
const pair = (doc: Doc, x: number, y: number): number => { const a = doc.addAtom(x - 6, y), b = doc.addAtom(x + 6, y); doc.addBond(a.id, b.id); return a.id; };
const roles = (reactants: string[], products: string[], more: Partial<StepRoles> = {}): StepRoles => ({ reactants, products, above: [], below: [], ...more });
function editorOn(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  overlay.setPointerCapture = () => {};
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.setTool('select');
  return ed;
}

describe('a counted ion with its phase and another reagent after it', () => {
  const over = (t: string) => {
    const doc = new Doc();
    let c = 0;
    doc.edit('Draw', () => {
      const a = pair(doc, 0, 0), b = pair(doc, 120, 0);
      c = text(doc, t, 45, -6);
      arrow(doc, 20, 0, 100, 0, roles(['a' + a], ['a' + b], { above: ['c' + c] }));
    });
    const s = reagentSpecies(doc, doc.captions.get(c)!, plainMeasure(doc));
    return s && speciesFormula(s);
  };
  it('is not read as the ion alone', () => {
    // no source needed: two of the ion as typed, with its phase left off
    expect(over('2 Cl− (aq) in water')).toMatch(/Cl2/);
    expect(over('2 Cl− (aq) in water, K2CO3')).toBeNull();
    expect(over('2 Cl− (aq) at reflux; NaBH4')).toBeNull();
    // (conditions after it are no reagent)
    expect(over('2 Cl− (aq) at 25 °C, 2 h')).toMatch(/Cl2/);
  });
  it('is not read alone with another counted ion, a reagent with more in brackets, or an amount after it', () => {
    for (const t of ['2 Cl− (aq), 2 K+', '2 Cl− (aq) in water, NaH (60%)', '2 Cl− (aq), PdCl2 (dppf)', '2 Cl− (aq) in water (2 equiv)']) expect(over(t), t).toBeNull();
  });
});

describe('a contact to the middle of a ring', () => {
  it('is no ligand in Electron Count', () => {
    const eta = (display: Bond['display']) => {
      const doc = new Doc();
      let fe = 0;
      doc.edit('Draw', () => {
        const ring = Array.from({ length: 5 }, (_, i) => doc.addAtom(100 + 12 * Math.cos(i * 1.2566), 100 + 12 * Math.sin(i * 1.2566)).id);
        ring.forEach((id, i) => doc.addBond(id, ring[(i + 1) % 5], i === 0 || i === 2 ? 2 : 1));
        const mid = doc.addAtom(100, 100, 6, { multi: ring }).id;
        fe = doc.addAtom(100, 140, 26).id;
        doc.addBond(mid, fe, 1, display);
      });
      return countElectrons(doc, fe)[0].ligands.filter((l) => l.name.startsWith('η')).length;
    };
    // no source needed: the bond's kind alone decides whether the ring is counted at all
    expect([eta('solid'), eta('dative')]).toEqual([1, 1]);
    expect([eta('ionic'), eta('hydrogen')]).toEqual([0, 0]);
  });
  it('leaves the metal it touches as it is, the ring charged or not, and counts on the one it is bonded to', () => {
    const count = (bonds: [Bond['display'], number][], charge = -1) => {
      const doc = new Doc(), fes: number[] = [];
      doc.edit('Draw', () => {
        const ring = Array.from({ length: 5 }, (_, i) => doc.addAtom(100 + 12 * Math.cos(i * 1.2566), 100 + 12 * Math.sin(i * 1.2566), 6, i === 4 ? { charge } : {}).id);
        ring.forEach((id, i) => doc.addBond(id, ring[(i + 1) % 5], i === 0 || i === 2 ? 2 : 1));
        const mid = doc.addAtom(100, 100, 6, { multi: ring }).id;
        for (const [display, y] of bonds) { fes.push(doc.addAtom(100, y, 26).id); doc.addBond(mid, fes[fes.length - 1], 1, display); }
      });
      const got = countElectrons(doc, fes[0]);
      drawn = fes.map((id) => got.find((x) => x.metal === id)!.charge);
      return fes.map((id) => { const c = got.find((x) => x.metal === id)!; return [c.oxidation, c.electrons]; });
    };
    let drawn: number[] = [];
    // iron(0) has 8 valence electrons, and Cp⁻ gives 6 to iron(0): Hartwig, Organotransition Metal Chemistry, 2010, ch. 1
    expect(count([['ionic', 140]])).toEqual([[0, 8]]);
    expect(count([['hydrogen', 140]])).toEqual([[0, 8]]);
    expect(count([['ionic', 140], ['solid', 60]])).toEqual([[0, 8], [0, 14]]);
    // (and the charge box shows the ring's − on the same metal)
    expect(drawn).toEqual([0, -1]);
    expect(count([['solid', 60], ['ionic', 140]])).toEqual([[0, 14], [0, 8]]);
    expect(drawn).toEqual([-1, 0]);
  });
});

describe('a label of thousands of atoms with a double bond, on a metal', () => {
  it('is left unread, and the drawing still written', () => {
    const doc = new Doc();
    doc.edit('Draw', () => { const a = doc.addAtom(0, 0, 6, { label: 'Me2001C=O' }), m = doc.addAtom(20, 0, 26); doc.addBond(a.id, m.id, 1); });
    expect(toMolfile(doc, doc.atoms.keys()).molblock).toContain('M  END');
  });
});

describe('a V3000 molfile with characters outside the basic plane', () => {
  it('keeps them whole where a long line is broken', () => {
    const atoms = [{ sym: 'C', x: 0, y: 0 }] as unknown as Parameters<typeof v3000Molfile>[1];
    for (let n = 1; n < 80; n++) {
      const label = 'a'.repeat(n) + '\u{1F9EA}' + 'b'.repeat(20);
      const out = v3000Molfile(['', '', ''], atoms, [], { sgroups: [{ atoms: [0], label }] } as unknown as Parameters<typeof v3000Molfile>[3]);
      const lines = out.split('\n').filter((l) => l.startsWith('M  V30'));
      expect(lines.join('')).toMatch(/\uD83E/);
      for (const l of lines) { expect(l.length).toBeLessThanOrEqual(80); expect(l).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/); }
    }
  });
});

describe('a ring closed only by a hydrogen bond', () => {
  it('is offered no 3-D ring fusion', () => {
    const doc = new Doc();
    doc.bulk(() => { placeTemplate(doc, templateById('chair')!, freePlacement({ x: 100, y: 100 }, L)); });
    const three = TEMPLATES.filter((t) => template3d(t)), ring = [...doc.bonds.values()].filter((b) => doc.ringThroughBond(b.id));
    const offered = () => ring.reduce((n, b) => n + three.reduce((k, t) => k + (fusions3d(doc, t, b.id)?.length ?? 0), 0), 0);
    expect(offered()).toBeGreaterThan(0);
    doc.edit('Hydrogen bond', () => doc.updateBond(ring[0].id, { display: 'hydrogen' }));
    expect(offered()).toBe(0);
    // (a dative bond closes a chelate's ring)
    doc.edit('Dative', () => doc.updateBond(ring[0].id, { display: 'dative' }));
    expect(offered()).toBeGreaterThan(0);
  });
});

describe('Clean Up Cycle with species out of order', () => {
  it('puts them round the ellipse in the order of the steps', () => {
    const at = (deg: number): Vec => ({ x: 100 * Math.cos(deg * Math.PI / 180), y: 80 * Math.sin(deg * Math.PI / 180) });
    const pts = [at(0), at(180), at(90), at(270)], e = fitEllipse(pts)!;
    const box = (p: Vec) => ({ x1: p.x - 8, y1: p.y - 8, x2: p.x + 8, y2: p.y + 8 });
    const through = (ps: Vec[]) => cycleCurves(ps, ps.map(box), e).filter((c, k) => c!.some((q, i) => i % 3 === 0 && ps.some((p, j) => j !== k && j !== (k + 1) % ps.length && Math.hypot(q.x - p.x, q.y - p.y) < 40))).length;
    const placed = cyclePath.placesOn(e, pts);
    expect(through(placed)).toBe(0);
    expect(placed[0]).toEqual(pts[0]);
    // (the same four places, one species each)
    expect(new Set(placed.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`)).size).toBe(4);
    // in order already, one way round or the other, each stays
    // (with one step more than half way round too)
    for (const q of [[at(10), at(60), at(200), at(300)], [at(300), at(200), at(60), at(10)], [at(20), at(80), at(150)], [at(150), at(80), at(20)], [at(200), at(260), at(330)], [at(330), at(260), at(200)]]) cyclePath.placesOn(e, q).forEach((p, k) => { expect(p.x).toBeCloseTo(q[k].x, 3); expect(p.y).toBeCloseTo(q[k].y, 3); });
  });
});

describe('Clean Up Cycle on a drawn cycle with two species swapped', () => {
  it('gives each its place in the order of the steps', () => {
    const doc = new Doc(), m = plainMeasure(doc), step = { short: '', name: '', inn: '', out: '' };
    let id = 0;
    doc.edit('cycle', () => {
      const made = buildCycle(doc, m, { loops: [{ stations: ['A', 'B', 'C', 'D', 'E'], steps: [step, step, step, step, step], middle: '' }], joins: [] } as Parameters<typeof buildCycle>[2], { names: 'short' } as Parameters<typeof buildCycle>[3], { x: 400, y: 400 });
      id = makeSmart(doc, m, { ...none(), captions: new Set(made.captions), arrows: new Set(made.arrows) }, { layout: 'cycle' })!;
    });
    const mids = () => readSmart(doc, m, id)!.slots.map((sl) => ({ x: (sl.box.x1 + sl.box.x2) / 2, y: (sl.box.y1 + sl.box.y2) / 2 }));
    /** How far each species is round from the one before it, in degrees. */
    const turns = () => { const p = mids(), t = p.map((q) => Math.atan2(q.y - 400, q.x - 400) * 180 / Math.PI); return t.map((x, k) => Math.round((t[(k + 1) % t.length] - x + 720) % 360)); };
    const was = turns(), p = mids(), [b, c] = readSmart(doc, m, id)!.slots.slice(1, 3).map((sl) => sl.items[0].caption!);
    const go = (cap: number, d: Vec) => { const x = doc.captions.get(cap)!; doc.updateCaption(cap, { x: x.x + d.x, y: x.y + d.y }); };
    doc.edit('Swap', () => { go(b, { x: p[2].x - p[1].x, y: p[2].y - p[1].y }); go(c, { x: p[1].x - p[2].x, y: p[1].y - p[2].y }); });
    expect(turns()).not.toEqual(was);
    doc.edit('Clean Up Cycle', () => { expect(cleanUpCycle(doc, m, id)).toBe(true); });
    for (const [k, t] of turns().entries()) expect(Math.abs(t - was[k])).toBeLessThan(5);
  });
  it('leaves room between species too wide for each other\'s places', () => {
    const doc = new Doc(), m = plainMeasure(doc), step = { short: '', name: '', inn: '', out: '' };
    let id = 0;
    doc.edit('cycle', () => {
      const made = buildCycle(doc, m, { loops: [{ stations: ['A', 'B', 'C', 'D', 'E', 'F'], steps: Array(6).fill(step), middle: '' }], joins: [] } as Parameters<typeof buildCycle>[2], { names: 'short' } as Parameters<typeof buildCycle>[3], { x: 400, y: 400 });
      id = makeSmart(doc, m, { ...none(), captions: new Set(made.captions), arrows: new Set(made.arrows) }, { layout: 'cycle' })!;
    });
    const slots = () => readSmart(doc, m, id)!.slots, cap = (k: number) => slots()[k].items[0].caption!;
    const [b, c] = [cap(1), cap(2)], p = slots().map((sl) => sl.box);
    doc.edit('Swap', () => {
      const go = (x: number, from: number, to: number) => { const at = doc.captions.get(x)!; doc.updateCaption(x, { x: at.x + p[to].x1 - p[from].x1, y: at.y + p[to].y1 - p[from].y1 }); };
      go(b, 1, 2); go(c, 2, 1);
    });
    doc.edit('Longer', () => { for (const x of [b, c]) {
      const at = doc.captions.get(x)!, was = m.captionBox(at), runs = [{ text: 'a species with a very, very long name, longer than its cycle is wide' }], now = m.captionBox({ ...at, runs });
      doc.updateCaption(x, { runs, x: at.x + (was.x1 + was.x2 - now.x1 - now.x2) / 2 });
    } });
    doc.edit('Clean Up Cycle', () => { expect(cleanUpCycle(doc, m, id)).toBe(true); });
    const boxes = slots().map((sl) => sl.box);
    boxes.forEach((x, i) => boxes.slice(i + 1).forEach((y, j) => expect(x.x1 < y.x2 && y.x1 < x.x2 && x.y1 < y.y2 && y.y1 < x.y2, `${i} ${i + 1 + j}`).toBe(false)));
  });
});

describe('a loop that shares more than half of another', () => {
  it('bulges away from the other loop\'s own species', () => {
    const ring = (ids: number[]): NetLink[] => ids.map((a, k) => ({ from: a, to: ids[(k + 1) % ids.length] }));
    // (0 → 1 → 2 → 3 shared, 4 the first loop's own, 5 and 6 the second's; either way round)
    const links = [...ring([0, 1, 2, 3, 4]), { from: 3, to: 5 }, { from: 5, to: 6 }, { from: 6, to: 0 }], net = readNet(7, links)!;
    const j = net.joins[0] as { kind: string; path: number[]; parent: number };
    expect(j.kind).toBe('fused');
    const p = layoutNet(net, links, { boxes: Array.from({ length: 7 }, () => ({ w: 20, h: 14 })), need: links.map(() => 40) }, { bond: L, gap: 5 });
    const a = p.at[j.path[0]], b = p.at[j.path[j.path.length - 1]];
    const side = (q: Vec) => Math.sign((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x));
    const own = (li: number) => net.loops[li].nodes.filter((n) => !j.path.includes(n)).map((n) => side(p.at[n]));
    expect(new Set(own(0)).size).toBe(1);
    expect(new Set(own(1)).size).toBe(1);
    expect(own(0)[0]).toBe(-own(1)[0]);
  });
});

describe('Arrange Scheme with roles set by hand', () => {
  it('keeps them when one thing they name is gone', () => {
    const doc = new Doc();
    let r = 0, far = 0, gone = 0, b = 0;
    doc.edit('Draw', () => {
      // (the starting material set by hand is far from the arrow, and another structure stands beside its tail)
      far = pair(doc, 0, 200); pair(doc, 0, 0); b = pair(doc, 120, 0); gone = pair(doc, 300, 300);
      r = arrow(doc, 20, 0, 100, 0, roles(['a' + far], ['a' + b, 'a' + gone], { manual: true }));
    });
    const lost = (ids: number[]) => doc.edit('Delete', () => { for (const id of ids) for (const x of doc.fragmentOf(id)) doc.removeAtom(x); });
    // (as an earlier version left them: the roles still name what is gone)
    const step = doc.arrows.get(r)!.step!;
    lost([gone]);
    doc.edit('Roles', () => doc.updateArrow(r, { step }));
    const m = plainMeasure(doc);
    applyArrange(doc, m, planArrange(doc, m, all(), { kind: 'line' })!);
    expect(doc.arrows.get(r)!.step).toMatchObject({ reactants: ['a' + far], products: ['a' + b], manual: true });
  });
  it('keeps the other side when its only product is deleted, and roles that name a structure by another of its atoms', () => {
    const doc = new Doc(), m = plainMeasure(doc);
    let r = 0, far = 0, b = 0, near = 0;
    doc.edit('Draw', () => {
      far = pair(doc, 0, 200); pair(doc, 0, 0); near = pair(doc, 120, 0); b = pair(doc, 300, 300);
      // (each by its second atom)
      r = arrow(doc, 20, 0, 100, 0, roles(['a' + (far + 1)], ['a' + (b + 1)], { manual: true }));
    });
    const lay = () => applyArrange(doc, m, planArrange(doc, m, all(), { kind: 'line' })!);
    lay();
    expect(doc.arrows.get(r)!.step).toMatchObject({ manual: true });
    doc.undo();
    doc.edit('Delete', () => { for (const x of doc.fragmentOf(b)) doc.removeAtom(x); });
    expect(doc.arrows.get(r)!.step!.products).toEqual([]);
    lay();
    const st = doc.arrows.get(r)!.step!;
    expect(doc.fragmentOf(Number(st.reactants[0].slice(1)))).toContain(far);
    expect([st.reactants.length, st.products, st.manual]).toEqual([1, ['a' + near], true]);
  });
});

describe('Arrange Scheme with conditions two steps share', () => {
  it('puts them on one of the arrows', () => {
    const doc = new Doc();
    let c = 0;
    const rs: number[] = [];
    doc.edit('Draw', () => {
      const [a, b, d] = [0, 200, 400].map((x) => pair(doc, x, 0));
      c = text(doc, 'heat', 90, -40);
      rs.push(arrow(doc, 20, 0, 180, 0, roles(['a' + a], ['a' + b], { above: ['c' + c], manual: true })), arrow(doc, 220, 0, 380, 0, roles(['a' + b], ['a' + d], { above: ['c' + c], manual: true })));
    });
    const m = plainMeasure(doc);
    applyArrange(doc, m, planArrange(doc, m, all(), { kind: 'line' })!);
    const at = doc.captions.get(c)!, r = doc.arrows.get(rs[0])!;
    expect(at.x).toBeGreaterThan(r.tail.x);
    expect(at.x).toBeLessThan(r.head.x);
    expect(Math.abs(at.y - r.head.y)).toBeLessThan(25);
  });
});

describe('Arrange Scheme as a tree with a direct step past another structure', () => {
  it('takes that step round underneath', () => {
    const doc = new Doc();
    let direct = 0, b = 0;
    doc.edit('Draw', () => {
      const a = pair(doc, 0, 0), d = pair(doc, 200, 0);
      b = pair(doc, 100, 60);
      arrow(doc, 10, 10, 90, 55, roles(['a' + a], ['a' + b], { manual: true }));
      arrow(doc, 110, 55, 190, 10, roles(['a' + b], ['a' + d], { manual: true }));
      direct = arrow(doc, 20, 0, 180, 0, roles(['a' + a], ['a' + d], { manual: true }));
    });
    const m = plainMeasure(doc);
    applyArrange(doc, m, planArrange(doc, m, all(), { kind: 'tree' })!);
    const r = doc.arrows.get(direct)!, y = doc.atoms.get(b)!.y;
    expect(Math.min(r.tail.y, r.head.y)).toBeGreaterThan(y + 5);
    expect(r.head.x).toBeGreaterThan(r.tail.x);
  });
  it('keeps that step\'s starting material and product, not set by hand, with nothing over the arrow', () => {
    const doc = new Doc();
    let direct = 0, a = 0, d = 0;
    doc.edit('Draw', () => {
      a = pair(doc, 0, 0); d = pair(doc, 200, 0);
      const b = pair(doc, 100, 60);
      arrow(doc, 10, 10, 90, 55, roles(['a' + a], ['a' + b]));
      arrow(doc, 110, 55, 190, 10, roles(['a' + b], ['a' + d]));
      direct = arrow(doc, 20, 0, 180, 0, roles(['a' + a], ['a' + d]));
    });
    const m = plainMeasure(doc);
    applyArrange(doc, m, planArrange(doc, m, all(), { kind: 'tree' })!);
    expect(doc.arrows.get(direct)!.tail.y).toBeGreaterThan(doc.atoms.get(a)!.y + 5);
    expect(rolesOf(doc.arrows.get(direct)!, schemeItems(doc, m), L, doc)).toMatchObject({ reactants: ['a' + a], products: ['a' + d], above: [], below: [] });
  });
  it('leaves the arrows of a fork going to their own products', () => {
    const doc = new Doc(), tops: number[] = [], rs: number[] = [];
    doc.edit('Draw', () => {
      const a = pair(doc, 0, 0);
      for (const [y, n] of [[-100, 2], [0, 11], [100, 2]]) {
        const ids = Array.from({ length: n }, (_, i) => doc.addAtom(300 + i * 12.47, y + (i % 2) * (n > 2 ? 60 : 7)).id);
        ids.slice(1).forEach((id, i) => doc.addBond(ids[i], id));
        tops.push(ids[0]);
        rs.push(arrow(doc, 20, 0, 280, y, roles(['a' + a], ['a' + ids[0]], { manual: true })));
      }
    });
    const m = plainMeasure(doc);
    applyArrange(doc, m, planArrange(doc, m, all(), { kind: 'tree' })!);
    rs.forEach((r, k) => expect(Math.abs(doc.arrows.get(r)!.head.y - doc.atoms.get(tops[k])!.y), String(k)).toBeLessThan(35));
  });
});

describe('Fill Rings on a cage of three bridges', () => {
  it('fills the rings side by side, whatever order the bonds were drawn in', () => {
    // no source needed: three bridges of one atom between the same two, as drawn
    for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
      const doc = new Doc();
      let ids: number[] = [];
      doc.edit('Draw', () => {
        const top = doc.addAtom(0, -15).id, low = doc.addAtom(0, 15).id;
        ids = [-20, 2, 20].map((x) => doc.addAtom(x, 0).id);
        for (const k of order) { doc.addBond(top, ids[k]); doc.addBond(low, ids[k]); }
        fillRings(doc, []);
      });
      const rings = [...doc.shapes.values()].filter((s) => s.kind === 'ring').map((s) => s.ring!);
      expect(rings.length).toBe(2);
      for (const r of rings) expect(r.includes(ids[1]), order.join()).toBe(true);
    }
  });
  it('fills each hexagon of a large fused system once', () => {
    // no source needed: a hexagon with one on each of five of its sides, six hexagons as drawn
    const doc = new Doc(), at = new Map<string, number>(), joined = new Set<string>();
    doc.edit('Draw', () => {
      const w = L * Math.sqrt(3);
      for (const [cx, cy] of [[0, 0], ...[0, 1, 2, 3, 4].map((k) => [w * Math.cos(k * Math.PI / 3), w * Math.sin(k * Math.PI / 3)])]) {
        const ids = Array.from({ length: 6 }, (_, k) => {
          const x = cx + L * Math.cos((k + 0.5) * Math.PI / 3), y = cy + L * Math.sin((k + 0.5) * Math.PI / 3), key = `${Math.round(x)},${Math.round(y)}`;
          if (!at.has(key)) at.set(key, doc.addAtom(x, y).id);
          return at.get(key)!;
        });
        ids.forEach((a, k) => { const b = ids[(k + 1) % 6], key = [a, b].sort((p, q) => p - q).join(); if (!joined.has(key)) { joined.add(key); doc.addBond(a, b); } });
      }
      fillRings(doc, []);
    });
    expect([...doc.shapes.values()].map((s) => s.ring!.length)).toEqual([6, 6, 6, 6, 6, 6]);
  });
});

describe('a copy of groups inside a group', () => {
  it('keeps them, with numbers of their own', () => {
    const doc = new Doc();
    const add = none();
    doc.edit('Draw', () => {
      doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 5, y2: 5, grp: 5, grpPath: [5, 7] });
      for (const path of [[5, 7], [5, 7], [5, 8]]) add.shapes.add(doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 5, y2: 5, grp: 5, grpPath: path }).id);
      add.atoms.add(doc.addAtom(0, 0, 6, { grp: 5, grpPath: [5, 8] }).id);
      freshGroups(doc, add);
    });
    const got = [...add.shapes].map((id) => doc.shapes.get(id)!), a = doc.atoms.get([...add.atoms][0])!;
    for (const x of [...got, a]) { expect(x.grp).not.toBe(5); expect(x.grpPath![0]).toBe(x.grp); }
    expect(got[0].grpPath).toEqual(got[1].grpPath);
    expect(got[2].grpPath).toEqual(a.grpPath);
    const inner = [got[0].grpPath![1], got[2].grpPath![1]];
    expect(new Set([...inner, 5, 7, got[0].grp]).size).toBe(5);
  });
});

describe('Redo of a step that only moved an empty caption', () => {
  it('leaves it closed, so closing it undoes nothing', () => {
    const doc = new Doc();
    let a = 0, c = 0;
    doc.bulk(() => { a = doc.addAtom(0, 0).id; c = doc.addCaption({ x: 50, y: 50, runs: [], justify: 'left' }).id; });
    const ed = editorOn(doc);
    doc.edit('Move', () => { doc.updateAtom(a, { x: 30 }); doc.updateCaption(c, { x: 80 }); });
    ed.undo();
    ed.redo();
    ed.closeCaption();
    expect(doc.atoms.get(a)!.x).toBe(30);
    // one that Add Caption made is still open for typing after Redo, and goes when left empty
    doc.edit('Add Caption', () => { doc.addCaption({ x: 10, y: 10, runs: [], justify: 'left' }); });
    ed.undo();
    ed.redo();
    ed.closeCaption();
    expect(doc.captions.size).toBe(1);
    expect(doc.atoms.get(a)!.x).toBe(30);
  });
});

describe('a hidden or locked TLC plate', () => {
  it('keeps its Rf values when a drag passes over it', () => {
    const rfAfter = (more: Record<string, unknown>) => {
      const doc = new Doc(), plate = newPlate('tlc', L);
      let id = 0;
      doc.bulk(() => { id = putPlate(doc, plainMeasure(doc), { ...plate, lanes: [{ label: 'A', marks: '0.5' }] } as typeof plate, { x: 100, y: 100 }); doc.updateShape(id, more); });
      const ed = editorOn(doc) as unknown as { tlcSpotUnder(p: Vec, hit: null): unknown };
      const s = doc.shapes.get(id)!;
      let found = 0;
      for (let x = s.x1; x < s.x2; x += 2) for (let y = s.y1; y < s.y2; y += 2) if (ed.tlcSpotUnder({ x, y }, null)) found++;
      return found > 0;
    };
    expect(rfAfter({})).toBe(true);
    for (const more of [{ hidden: true }, { locked: true }, { ole: { hidden: true } }]) expect(rfAfter(more), JSON.stringify(more)).toBe(false);
  });
});

describe('Select Partner with the other bracket hidden or locked', () => {
  it('is not offered, and does not pick it', () => {
    for (const more of [{ hidden: true }, { locked: true }, { ole: { hidden: true } }]) {
      const doc = new Doc();
      let one = 0, two = 0;
      doc.bulk(() => {
        [one, two] = [0, 50].map((x) => doc.addShape({ kind: 'bracket', x1: x, y1: 0, x2: x + 5, y2: 40, bracketPair: 1 }).id);
        doc.updateShape(two, more as never);
      });
      const ed = editorOn(doc);
      ed.sel = { ...none(), shapes: new Set([one]) };
      expect(ed.bracketPartnerState()).toBeNull();
      ed.toggleBracketPartner();
      expect([...ed.sel.shapes]).toEqual([one]);
      doc.edit('Show', () => doc.updateShape(two, { hidden: undefined, locked: undefined, ole: undefined }));
      ed.toggleBracketPartner();
      expect(ed.sel.shapes.size).toBe(2);
    }
  });
});

describe('a table row deleted with a charged structure in it', () => {
  it('takes the sign of the charge with it', () => {
    const doc = new Doc(), layoutOf = (t: TableData) => layoutTable(t, 10, (s, size) => arialWidth(s, size));
    const change = (f: () => void) => doc.edit('change', () => {
      f();
      refitTableFigures(doc, new Map<string, Entity | null>((doc as unknown as { tx: { before: Map<string, Entity | null> } }).tx.before), plainMeasure(doc), layoutOf);
    });
    const t = emptyTable(2, 1, 10), lay = layoutOf(t);
    let tid = 0, sign = 0;
    doc.edit('build', () => { tid = doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }).id; });
    change(() => {
      const x = lay.xs[1] / 2, y = (lay.ys[1] + lay.ys[2]) / 2;
      const a = doc.addAtom(x, y, 7, { charge: 1, hideCharge: true } as Partial<Atom>);
      sign = doc.addShape({ kind: 'symbol', symbol: 'CirclePlus', x1: x + 30, y1: y - 30, x2: x + 30, y2: y - 30, pin: makePin(doc, 'atom', [a.id], { x: x + 30, y: y - 30 })! }).id;
    });
    expect(doc.atoms.size).toBe(1);
    change(() => { const s = doc.shapes.get(tid)!; doc.updateShape(tid, { table: deleteRow(s.table!, 1) }); });
    followPins(doc);
    expect(doc.atoms.size).toBe(0);
    expect(doc.shapes.has(sign)).toBe(false);
  });
});

/** A long bond behind (its id) and one across it in front, 10 points a bond. */
function crossed(display: Bond['display'], order: Bond['order'] = 1): { doc: Doc; back: number; front: number[] } {
  const doc = new Doc();
  let back = 0;
  const front: number[] = [];
  doc.bulk(() => {
    const p = doc.addAtom(100, 100).id, q = doc.addAtom(160, 100).id, r = doc.addAtom(130, 70).id, s = doc.addAtom(130, 130).id;
    back = doc.addBond(p, q, order, display)!.id;
    front.push(r, s);
    doc.updateBond(doc.addBond(r, s)!.id, { z: 1000 } as Partial<Bond>);
  });
  return { doc, back, front };
}
/** Where ink is near the middle of the bond behind, left and right of the one in front (which is at x = 130). */
const inkAt = (doc: Doc): boolean => recordPicture(doc)!.items.some((it) => {
  if (it.kind !== 'path') return false;
  const segs: Seg[] = it.segs;
  let at = { x: 0, y: 0 };
  return segs.some((s) => {
    if (s.k === 'Z') return false;
    const from = at;
    at = { x: s.x, y: s.y };
    if (s.k === 'M') return false;
    // (a line, a curve or a dot there: not the bond in front itself, straight up and down, nor its ends)
    return Math.abs(at.x - from.x) > 0.2 && from.y > 85 && from.y < 115 && Math.min(from.x, at.x) < 130.7 && Math.max(from.x, at.x) > 129.3;
  });
});

describe('a bond crossed in front by a hidden structure', () => {
  it('has no gap', () => {
    const { doc, front } = crossed('solid');
    expect(inkAt(doc)).toBe(false);
    doc.edit('Hide', () => { for (const id of front) doc.updateAtom(id, { ole: { hidden: true } } as unknown as Partial<Atom>); });
    expect(inkAt(doc)).toBe(true);
    doc.edit('Show', () => { for (const id of front) doc.updateAtom(id, { ole: undefined }); });
    expect(inkAt(doc)).toBe(false);
  });
});

describe('a hydrogen, wavy or hollow wedged bond crossed in front', () => {
  it('has a gap there, as a plain bond has', () => {
    for (const display of ['solid', 'hydrogen', 'wavy', 'hollowWedge', 'wavyWedge'] as const) expect(inkAt(crossed(display).doc), display).toBe(false);
    for (const display of ['hollowWedge', 'wavyWedge'] as const) expect(inkAt(crossed(display, 2).doc), `double ${display}`).toBe(false);
  });
  it('has one at each of two bonds that cross it', () => {
    const doc = new Doc();
    doc.bulk(() => {
      doc.addBond(doc.addAtom(100, 100).id, doc.addAtom(160, 100).id, 1, 'hollowWedge');
      for (const x of [120, 145]) doc.updateBond(doc.addBond(doc.addAtom(x, 70).id, doc.addAtom(x, 130).id)!.id, { z: 1000 } as Partial<Bond>);
    });
    /** Is a line along the bond drawn over x? */
    const over = (x: number) => recordPicture(doc)!.items.some((it) => {
      if (it.kind !== 'path') return false;
      let at = { x: 0, y: 0 };
      return (it.segs as Seg[]).some((s) => {
        if (s.k === 'Z') return false;
        const from = at;
        at = { x: s.x, y: s.y };
        return s.k !== 'M' && Math.abs(at.x - from.x) > 1 && Math.min(from.x, at.x) < x && Math.max(from.x, at.x) > x;
      });
    });
    expect([110, 120, 132, 145, 155].map(over)).toEqual([true, false, true, false, true]);
  });
  it('is drawn on both sides of it', () => {
    for (const display of ['hydrogen', 'wavy', 'hollowWedge', 'wavyWedge'] as const) {
      const xs = recordPicture(crossed(display).doc)!.items.flatMap((it) => (it.kind === 'path' ? it.segs.flatMap((s) => (s.k === 'Z' ? [] : [s.x])) : []));
      expect([Math.min(...xs) < 105, Math.max(...xs) > 155], display).toEqual([true, true]);
    }
  });
});

describe('a stacked area chart on a logarithmic axis with values of both signs', () => {
  it('has an axis that reaches down to its lowest edge', () => {
    const wb = new Workbook();
    wb.build(() => { [['x', 'a', 'b'], ['p', '100', '-99.5'], ['q', '100', '50']].forEach((r, i) => r.forEach((v, j) => wb.sheet.setInput(i, j, v))); });
    const c = chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: 2, c2: 2 } as Parameters<typeof chartFromRange>[1], 'area');
    c.stacked = true;
    c.y.log = true;
    const v = new VectorContext();
    drawChart(v, c, chartData(wb, wb.sheet, c), 400, 300);
    // (the second edge is at 0.5 over p: the axis starts at 0.1, not at 100)
    expect(v.items.flatMap((it) => (it.kind === 'text' ? [it.text] : []))).toContain('0.1');
    // on a plain axis too: the edges are at 100, 50 and 0.5, so it has no part below zero
    c.y.log = false;
    const w = new VectorContext();
    drawChart(w, c, chartData(wb, wb.sheet, c), 400, 300);
    expect(w.items.flatMap((it) => (it.kind === 'text' && /^[-−]\d/.test(it.text) ? [it.text] : []))).toEqual([]);
  });
});

describe('large drawings', () => {
  it('are looked at once for each thing, with the same answers', () => {
    // countCrossings from left to right finds what comparing every two finds
    let seed = 7;
    const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
    const pos = new Map<number, Vec>(), edges: [number, number][] = [];
    for (let i = 0; i < 300; i++) { pos.set(2 * i, { x: rnd() * 40, y: rnd() * 40 }); pos.set(2 * i + 1, { x: pos.get(2 * i)!.x + rnd() * 4 - 2, y: pos.get(2 * i)!.y + rnd() * 4 - 2 }); edges.push([2 * i, 2 * i + 1]); }
    let every = 0;
    for (let i = 0; i < 300; i++) for (let j = i + 1; j < 300; j++) every += countCrossings([edges[i], edges[j]], pos);
    expect(every).toBeGreaterThan(20);
    expect(countCrossings(edges, pos)).toBe(every);
    // rows are read as they were
    const box = (x: number, y: number, h: number) => ({ x1: x, y1: y - h / 2, x2: x + 10, y2: y + h / 2 });
    expect(readRows([box(0, 0, 10), box(20, 1, 4), box(40, 4, 10), box(0, 40, 10)])).toEqual([[0, 1, 2], [3]]);
    // two atoms on one another are still found, wherever they are in the drawing
    const doc = new Doc();
    let first = 0;
    doc.bulk(() => { let was = 0; for (let i = 0; i < 40; i++) { const a = doc.addAtom(i * 12, (i % 2) * 8).id; if (was) doc.addBond(was, a); else first = a; was = a; } });
    expect(looksTangled(doc, doc.fragmentOf(first))).toBe(false);
    doc.edit('Branch', () => { const on = [...doc.atoms.keys()][20], a = doc.atoms.get(on)!; doc.addBond(on, doc.addAtom(a.x + 0.5, a.y).id); });
    expect(looksTangled(doc, doc.fragmentOf(first))).toBe(true);
    // a group's structure is walked once when its handle is pressed
    const ed = editorOn(doc), walked = vi.spyOn(doc, 'fragmentOf');
    ed.sel = { ...none(), atoms: new Set(doc.atoms.keys()) };
    doc.bulk(() => { for (const id of doc.atoms.keys()) doc.updateAtom(id, { grp: 1 }); });
    (ed as unknown as { startGroupScale(d: object, g: number): void }).startGroupScale({}, 1);
    expect(walked.mock.calls.length).toBeLessThan(5);
  });
});
