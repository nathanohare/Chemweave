// @vitest-environment jsdom
//
// Boxes and names in schemes and cycles, the groups of an energy diagram, animations of salts, complexes and highlights, and the
// preview of templates with a circle.
// no source needed: no chemistry values, the structures (ethane, a chain, a ring) are drawn for their shape alone

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Contents } from '../src/model';
import { Doc, type Arrow } from '../src/model';
import { ringCircle } from '../src/chem/aromatic';
import { buildCycle, blankCycle } from '../src/chem/cycles';
import { plainMeasure, reactionSteps, schemeItems } from '../src/chem/reaction';
import { applyArrange, planArrange } from '../src/chem/scheme-arrange';
import { arrangeSmart, insertSlot, makeSmart } from '../src/chem/smart-scheme';
import { TEMPLATES } from '../src/chem/templates';
import { newAnim, type AnimTarget } from '../src/deck/animation';
import { Deck, WIDE, defaultMaster } from '../src/deck/deck';
import { ENERGY_DEFAULTS, putEnergy, type EnergyData } from '../src/design/energy';
import { Editor } from '../src/editor/editor';
import { groupSelection } from '../src/editor/groups';
import { Renderer } from '../src/render/renderer';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

const LINE = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;
const words = (c: { runs: { text: string }[] }) => c.runs.map((r) => r.text).join('');
const ethane = (doc: Doc, x: number, y = 0): number => { const a = doc.addAtom(x - 7.2, y).id; doc.addBond(a, doc.addAtom(x + 7.2, y).id); return a; };

describe('a box round a structure with a name in it', () => {
  it.each([false, true])('keeps the name when a cycle is drawn with the structure in it, and when a species is added to a Smart Scheme cycle (the box in its frame: %s)', (inFrame) => {
    const doc = new Doc(), m = plainMeasure(doc);
    let a = 0, box = 0, name = 0;
    doc.edit('make', () => {
      a = ethane(doc, 0);
      box = doc.addShape({ kind: 'rect', x1: -30, y1: -30, x2: 30, y2: 30 }).id;
      name = doc.addCaption({ x: -20, y: 24, runs: [{ text: 'our favorite' }], justify: 'left' }).id;
    });
    const off = () => { const s = doc.shapes.get(box)!, c = doc.captions.get(name)!; return [c.x - s.x1, c.y - s.y1].map((v) => Math.round(v * 100) / 100); };
    const was = off();
    buildCycle(doc, m, blankCycle(4), { names: 'short', reagentArrows: true }, { x: 400, y: 400 }, [{ atoms: [...doc.fragmentOf(a)] }]);
    expect(doc.shapes.get(box)!.x1).not.toBeCloseTo(-30, 0);
    expect(off()).toEqual(was);

    const other = new Doc(), mo = plainMeasure(other);
    let id = 0, first: number[] = [], round = 0, text = 0;
    other.edit('make', () => {
      first = [0, 1, 2, 3].map((i) => ethane(other, i * 120));
      const arrows = [0, 1, 2].map((i) => other.addArrow({ ...LINE, tail: { x: i * 120 + 25, y: 0 }, head: { x: i * 120 + 95, y: 0 }, step: { reactants: ['a' + first[i]], products: ['a' + first[i + 1]], above: [], below: [], manual: true } }).id);
      id = makeSmart(other, mo, { atoms: new Set(other.atoms.keys()), bonds: new Set(), captions: new Set(), arrows: new Set(arrows), shapes: new Set() }, { layout: 'line' })!;
    });
    other.edit('cycle', () => arrangeSmart(other, mo, id, { layout: 'cycle' }));
    const at = other.atoms.get(first[1])!;
    other.edit('box', () => {
      round = other.addShape({ kind: 'rect', x1: at.x - 12, y1: at.y - 20, x2: at.x + 32, y2: at.y + 24 }).id;
      text = other.addCaption({ x: at.x - 5, y: at.y + 18, runs: [{ text: 'here' }], justify: 'left' }).id;
      if (inFrame) { const s = other.shapes.get(id)!; other.updateShape(id, { frame: { ...s.frame!, shapes: [...s.frame!.shapes, round] } }); }
    });
    const gap = () => other.captions.get(text)!.x - other.shapes.get(round)!.x1, before = gap(), x = other.shapes.get(round)!.x1;
    other.edit('add', () => insertSlot(other, mo, id, 2, 'Int'));
    expect(Math.abs(other.shapes.get(round)!.x1 - x)).toBeGreaterThan(1);
    expect(gap()).toBeCloseTo(before, 1);
  });
  it('over an arrow stays clear of the arrow when the scheme is arranged', () => {
    const doc = new Doc(), m = plainMeasure(doc);
    let over = 0, box = 0;
    doc.edit('make', () => {
      ethane(doc, 0); ethane(doc, 220);
      doc.addArrow({ ...LINE, tail: { x: 40, y: 0 }, head: { x: 180, y: 0 } } as Omit<Arrow, 'id'>);
      over = ethane(doc, 110, -18);
      box = doc.addShape({ kind: 'rect', x1: 90, y1: -28, x2: 130, y2: -8 }).id;
    });
    const all = { atoms: new Set(doc.atoms.keys()), arrows: new Set(doc.arrows.keys()), captions: new Set<number>(), shapes: new Set<number>() };
    const roles = () => reactionSteps(doc, schemeItems(doc, m)).map((s) => [s.roles.reactants, s.roles.above, s.roles.products].map((r) => r.length));
    expect(roles()).toEqual([[1, 1, 1]]);
    applyArrange(doc, m, planArrange(doc, m, all, { kind: 'line' })!);
    const arrow = [...doc.arrows.values()][0], b = doc.shapes.get(box)!;
    expect(b.y2).toBeLessThan(arrow.tail.y);
    expect(b.y1).toBeLessThan(doc.atoms.get(over)!.y);
    expect(roles()).toEqual([[1, 1, 1]]);
  });
  it.each([[2, 6], [2, 13], [3, 10], [3, 13]])('stay with the arrow when %i boxed ones with a margin of %i pt are over it', (count, margin) => {
    const doc = new Doc(), m = plainMeasure(doc);
    doc.edit('make', () => {
      ethane(doc, 0); ethane(doc, 220);
      doc.addArrow({ ...LINE, tail: { x: 40, y: 0 }, head: { x: 180, y: 0 }} as Omit<Arrow, 'id'>);
      for (let k = 0, y = -18; k < count; k++, y -= 20) {
        const id = ethane(doc, 110, y), one = schemeItems(doc, m).find((it) => it.ref === `a${id}`)!.box;
        doc.addShape({ kind: 'rect', x1: one.x1 - margin, y1: one.y1 - margin, x2: one.x2 + margin, y2: one.y2 + margin });
      }
    });
    const all = { atoms: new Set(doc.atoms.keys()), arrows: new Set(doc.arrows.keys()), captions: new Set<number>(), shapes: new Set<number>() };
    const above = () => reactionSteps(doc, schemeItems(doc, m)).map((s) => s.roles.above.length);
    expect(above()).toEqual([count]);
    applyArrange(doc, m, planArrange(doc, m, all, { kind: 'line' })!);
    expect(above()).toEqual([count]);
  });
});

describe('the groups of an energy diagram', () => {
  const data = (labels: string[]): EnergyData => ({ ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', axis: false, w: 1000, h: 180, paths: [{ name: '', color: '#000000', points: labels.map((label, k) => ({ label, g: -5 * k })) }] } as EnergyData);
  /** A, B and C, B's name and line in a group, then the names changed to these: how many texts and lines are in a group, and which texts. */
  const named = (...labels: string[]) => renamed(['A', 'B', 'C'], labels);
  const renamed = (first: string[], labels: string[], word = 'B') => {
    const doc = new Doc(), m = plainMeasure(doc), id = doc.edit('Draw', () => putEnergy(doc, m, data(first), { x: 0, y: 0 }));
    const text = [...doc.captions.values()].find((c) => words(c) === word)!, line = [...doc.shapes.values()].filter((s) => s.kind === 'line')[1];
    doc.edit('Group', () => groupSelection(doc, { atoms: new Set(), bonds: new Set(), captions: new Set([text.id]), arrows: new Set(), shapes: new Set([line.id]) }));
    doc.edit('Rename', () => { const s = doc.shapes.get(id)!, e = structuredClone(s.energy!), mg = e.margins!; e.paths[0].points.forEach((p, k) => { p.label = labels[k]; }); putEnergy(doc, m, e, { x: s.x1 + mg.l, y: s.y1 + mg.t }, id); });
    return [[...doc.captions.values()].filter((c) => c.grp !== undefined).map(words), [...doc.shapes.values()].filter((s) => s.kind === 'line' && s.grp !== undefined).length];
  };
  it('stay when a species in one is renamed, or another one is', () => {
    expect(named('A', 'B2', 'C')).toEqual([['B2'], 1]);
    expect(named('Start', 'B', 'C')).toEqual([['B'], 1]);
    // (a name with a subscript, one of two alike, and one that another species has too)
    expect(renamed(['A', 'TS_{1}', 'C'], ['A', 'TS_{2}', 'C'], 'TS1')).toEqual([['TS2'], 1]);
    expect(renamed(['TS', 'I', 'TS'], ['TS1', 'I', 'TS'], 'I')).toEqual([['I'], 1]);
    expect(named('C', 'B', 'C')).toEqual([['B'], 1]);
  });
  it('are not another species\' when two change places', () => {
    expect(named('B', 'A', 'C')).toEqual([[], 0]);
  });
});

describe('an animation whose first atom is erased', () => {
  const deck = (make: (doc: Doc) => AnimTarget) => {
    const d = new Deck(new Doc()), doc = new Doc(), target = doc.edit('Make', () => make(doc));
    d.load([d.makeSlide('blank', doc.contents(), '', { anims: [newAnim(target, 'wipe')] })], { ...WIDE }, defaultMaster());
    d.attach();
    return { d, target, erase: (...ids: number[]) => d.host.edit('Delete', () => { for (const id of ids) d.host.removeAtom(id); }), on: () => d.slides[0].anims![0].target.id };
  };
  it('stays on the rest of a salt drawn as one group, or on the ring of a complex', () => {
    let rest = 0;
    const salt = deck((doc) => {
      const ion = doc.addAtom(0, 0, 11, { charge: 1 }).id;
      rest = ethane(doc, 40);
      groupSelection(doc, { atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()), captions: new Set(), arrows: new Set(), shapes: new Set() });
      return { kind: 'atom', id: ion };
    });
    salt.erase(salt.target.id);
    expect(salt.on()).toBe(rest);
    salt.d.undo();
    expect(salt.on()).toBe(salt.target.id);

    let ring: number[] = [];
    const complex = deck((doc) => {
      const metal = doc.addAtom(100, 60, 26).id;
      ring = [0, 1, 2, 3, 4].map((k) => doc.addAtom(100 + 12 * Math.sin((2 * Math.PI * k) / 5), 100 - 12 * Math.cos((2 * Math.PI * k) / 5)).id);
      ring.forEach((a, k) => doc.addBond(a, ring[(k + 1) % 5], k === 1 || k === 3 ? 2 : 1));
      doc.addBond(metal, doc.addAtom(100, 100, 0, { multi: [...ring] }).id);
      return { kind: 'atom', id: metal };
    });
    complex.erase(complex.target.id);
    expect(ring).toContain(complex.on());
  });
  it('stays on what else was in the object of an ion beside it, and goes to no other object of its group', () => {
    for (const [away, together] of [[20, false], [200, true]] as const) {
      let other = 0;
      const { on, erase, target } = deck((doc) => {
        const ion = doc.addAtom(0, 0, 11, { charge: 1 }).id;
        other = doc.addAtom(away, 0, 17, { charge: -1 }).id;
        if (together) groupSelection(doc, { atoms: new Set([ion, other]), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });
        return { kind: 'atom', id: ion };
      });
      erase(target.id);
      expect(on()).toBe(together ? target.id : other);
    }
  });
  /** A chain with bonds 1 to 4 highlighted, an animation on the highlight, known by bond `k` or by its first atom (highlighted too). */
  const chain = (k: number | 'atom', other = false) => {
    let bonds: number[] = [], atoms: number[] = [];
    const lit = deck((doc) => {
      atoms = [0, 1, 2, 3, 4, 5].map((i) => doc.addAtom(i * 12.5, i % 2 ? 7.2 : 0).id);
      bonds = atoms.slice(1).map((a, i) => doc.addBond(atoms[i], a).id);
      bonds.slice(0, 4).forEach((b, i) => doc.updateBond(b, { highlight: '#ffe680', ...(other && i ? { hl: { width: 2 } } : {}) } as object));
      if (k === 'atom') doc.updateAtom(atoms[0], { highlight: '#ffe680' });
      return k === 'atom' ? { kind: 'highlight', id: atoms[0] } : { kind: 'highlight', id: bonds[k], bond: true };
    });
    return { ...lit, atoms, bonds, now: () => { const t = lit.d.slides[0].anims![0].target; return [t.bond ?? false, t.id]; } };
  };
  it('stays on the highlight when only a bond is erased, more than one is, or it was known by an atom, but goes to no other highlight', () => {
    const bond = chain(1);
    bond.d.host.edit('Delete', () => bond.d.host.removeBond(bond.bonds[1]));
    expect(bond.now()).toEqual([true, bond.bonds[0]]);
    const two = chain(0);
    two.erase(two.atoms[0], two.atoms[1]);
    expect(two.now()).toEqual([true, two.bonds[2]]);
    const atom = chain('atom');
    atom.erase(atom.atoms[0]);
    expect(atom.now()).toEqual([true, atom.bonds[1]]);
    const other = chain(0, true);
    other.erase(other.atoms[0]);
    expect(other.now()).toEqual([true, other.bonds[0]]);
  });
  it('stays on the highlighted bonds that are left', () => {
    let bonds: number[] = [], atoms: number[] = [];
    const lit = deck((doc) => {
      atoms = [0, 1, 2, 3, 4].map((k) => doc.addAtom(k * 12.5, k % 2 ? 7.2 : 0).id);
      bonds = atoms.slice(1).map((a, k) => doc.addBond(atoms[k], a).id);
      for (const b of bonds.slice(0, 3)) doc.updateBond(b, { highlight: '#ffe680' });
      return { kind: 'highlight', id: bonds[0], bond: true };
    });
    lit.erase(atoms[0]);
    expect(lit.on()).toBe(bonds[1]);
    lit.d.undo();
    expect(lit.on()).toBe(bonds[0]);
  });
});

it('the preview of a template with a circle in its ring shows the circle as it is drawn, and no double bonds', () => {
  vi.stubGlobal('requestAnimationFrame', () => 0);
  let lines = 0;
  const rounds: number[][] = [];
  const context = new Proxy({ lineTo: () => { lines++; }, ellipse: (...at: number[]) => { rounds.push(at); }, measureText: (t: string) => ({ width: t.length * 6 }) } as Record<string, unknown>, { get: (o, k) => o[k as string] ?? (() => undefined), set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), holder = document.createElement('div');
  holder.append(scene, overlay);
  document.body.append(holder);
  overlay.setPointerCapture = () => undefined;
  const doc = new Doc(), renderer = new Renderer(scene, overlay), editor = new Editor(doc, renderer, holder), pos = renderer.toScreen({ x: 200, y: 200 });
  const circled = TEMPLATES.find((t) => t.circle?.length)!;
  const mouse = (type: string, buttons: number) => overlay.dispatchEvent(new PointerEvent(type, { clientX: pos.x, clientY: pos.y, pointerType: 'mouse', bubbles: true, buttons }));
  editor.setTool(`tpl-${circled.id}`);
  mouse('pointerdown', 1);
  const inner = editor as unknown as { drag: object | null; drawPreview(ctx: unknown, d: object): void };
  lines = rounds.length = 0;
  inner.drawPreview(context, inner.drag!);
  editor.paused = true;
  expect([lines, rounds.length]).toEqual([circled.bonds.length, 1]);
  const [x, y, radius] = rounds[0];
  mouse('pointerup', 0);
  const placed = ringCircle(doc, [...doc.atoms.keys()].slice(0, circled.circle![0].length));
  expect(radius).toBeCloseTo(placed.radius, 3);
  expect([x, y]).toEqual([expect.closeTo(placed.center.x, 3), expect.closeTo(placed.center.y, 3)]);
});
