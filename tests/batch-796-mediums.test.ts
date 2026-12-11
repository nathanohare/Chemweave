// @vitest-environment jsdom
//
// Canvas mediums, coordinators batch #796 (picked up from [B]). Element symbols are IUPAC's
// (IUPAC Periodic Table of the Elements, 2022): Li 3, Ge 32, Al 13, Fe 26, Pd 46, Te 52.
// Bromomethane is CH3Br (C–Br), as in the energy-diagram tests (IUPAC 2013, P-61.3).

import { describe, expect, it } from 'vitest';
import { Doc, type Arrow, type Contents, type Shape } from '../src/model';
import { applyArrange, planArrange, readScheme, type Scope } from '../src/chem/scheme-arrange';
import { interpretArrow, isStepArrow, itemFinder, plainMeasure, rolesOf, schemeItems } from '../src/chem/reaction';
import { ENERGY_DEFAULTS, putEnergy, type EnergyData } from '../src/design/energy';
import { elementSymbol } from '../src/chem/newman';
import { orbitalParts, putOrbital, redrawOrbital } from '../src/chem/orbitals';
import { Editor, withCompoundParts } from '../src/editor/editor';
import { POINTS } from '../src/editor/arrange';
import { heldLines, newDiagram, putDiagram, refitDiagramStructures, refitDiagrams } from '../src/design/diagrams';
import { copiedIds, extractDrawing } from '../src/io/extract-drawing';
import { insertDrawing, notCopied } from '../src/io/clipboard';
import { makePin } from '../src/chem/pins';
import { Renderer, withMeasure } from '../src/render/renderer';
import { planOf } from '../src/morph/clip';
import { schemeCopy } from '../src/morph/scheme-clip';
import { arialWidth } from '../src/text-metrics';

const arial = (fn: () => void) => () => withMeasure((t, s) => arialWidth(t, s), fn);
// (a canvas that draws nothing: the editor's frames run without a real one)
const noop = () => undefined;
const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 2 }) : k === 'getTransform' ? () => new DOMMatrix() : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : noop), set: () => true });
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;

const energy = (paths: EnergyData['paths']): EnergyData => ({ ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 240, h: 160, paths });
const bromomethane = (dx = 0): Contents => {
  const t = new Doc();
  t.edit('d', () => { const c = t.addAtom(dx, 0, 6), br = t.addAtom(dx + 26, 0, 35); t.addBond(c.id, br.id, 1); });
  return t.contents();
};

describe('a Newman projection names every element (#796, from #523)', () => {
  it('prints Li, Ge, Al, Fe, Pd and Te, not *', () => {
    expect([3, 32, 13, 26, 46, 52].map(elementSymbol)).toEqual(['Li', 'Ge', 'Al', 'Fe', 'Pd', 'Te']);
  });
});

describe('a copy of a species put on an energy diagram by hand stays through a redraw (#796, from #339)', () => {
  it('keeps the hand-placed copy through redraws and draws the species once', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const d = energy([{ name: '', color: '#000000', points: [{ label: 'SM', g: 0, drawn: bromomethane() }, { label: 'TS', g: 20 }, { label: 'P', g: -5 }] }]);
    const frame = doc.edit('e', () => putEnergy(doc, m, d, { x: 100, y: 100 }));
    expect(doc.atoms.size).toBe(2);
    // the same structure, the same shape, put on the diagram by hand
    const copy = doc.edit('copy', () => { const c = doc.addAtom(400, 400, 6), br = doc.addAtom(426, 400, 35); doc.addBond(c.id, br.id, 1); return [c.id, br.id]; });
    doc.edit('in', () => { const f = doc.shapes.get(frame)!.frame!; doc.updateShape(frame, { frame: { ...f, atoms: [...f.atoms, copy[0]] } }); });
    // (redrawn again and again: each redraw keeps it, and draws the species once)
    for (let i = 0; i < 3; i++) {
      doc.edit('re', () => putEnergy(doc, m, doc.shapes.get(frame)!.energy!, { x: 100, y: 100 }, frame));
      expect(copy.every((id) => doc.atoms.has(id)), `redraw ${i + 1}`).toBe(true);
      expect(doc.atoms.size, `redraw ${i + 1}`).toBe(4);
    }
  });
});

describe('orbitals grouped together are changed one at a time (#796, from #523)', () => {
  it('redraws only the p orbital changed, leaving the other in the group', () => {
    const doc = new Doc();
    const [a, b] = doc.edit('draw', () => [putOrbital(doc, { kind: 'p', look: 'shaded', angle: 0, size: 14.4 }, { x: 0, y: 0 }), putOrbital(doc, { kind: 'p', look: 'shaded', angle: 0, size: 14.4 }, { x: 60, y: 0 })]);
    // Group puts both in one group
    doc.edit('Group', () => { for (const id of [...a, ...b]) doc.updateShape(id, { grp: 99 }); });
    const parts = orbitalParts(doc, a[0]);
    expect(parts.map((s: Shape) => s.id).sort()).toEqual([...a].sort());
    doc.edit('Change', () => redrawOrbital(doc, parts, { kind: 'p', look: 'shaded', angle: 0, size: 14.4, flip: true }));
    expect(b.every((id) => doc.shapes.has(id))).toBe(true);
  });
});

function editorOn(doc: Doc): Editor {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  return new Editor(doc, new Renderer(scene, overlay), host);
}
const only = (id: number) => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set([id]) });

describe('Delete takes a compound object whole (#796, from #350)', () => {
  const build = (compound: boolean) => {
    const doc = new Doc();
    const ids = doc.edit('b', () => {
      const cap = doc.addCaption({ x: 10, y: 10, runs: [{ text: 'TS' }] } as never).id;
      const atom = doc.addAtom(30, 30, 6).id;
      const frame = { atoms: [atom], captions: [cap], arrows: [], shapes: [], padX: 4, padY: 4, fit: true };
      const id = doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 50, y2: 50, frame, ...(compound ? { energy: energy([]) } : {}) } as never).id;
      return { cap, atom, id };
    });
    const ed = editorOn(doc);
    ed.sel = only(ids.id);
    ed.deleteSelection();
    return { doc, ...ids };
  };
  it('an energy diagram selected by its frame goes with its captions and structures, in one undo step', () => {
    const { doc, cap, atom, id } = build(true);
    expect(doc.shapes.has(id) || doc.captions.has(cap) || doc.atoms.has(atom)).toBe(false);
    doc.undo();
    expect(doc.shapes.has(id) && doc.captions.has(cap) && doc.atoms.has(atom)).toBe(true);
  });
  it('the Eraser takes an energy diagram whole by its frame', () => {
    const doc = new Doc();
    const { cap, atom, id } = doc.edit('b', () => {
      const cap = doc.addCaption({ x: 10, y: 10, runs: [{ text: 'TS' }] } as never).id;
      const atom = doc.addAtom(30, 30, 6).id;
      const id = doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 50, y2: 50, frame: { atoms: [atom], captions: [cap], arrows: [], shapes: [], padX: 4, padY: 4, fit: true }, energy: energy([]) } as never).id;
      return { cap, atom, id };
    });
    const ed = editorOn(doc);
    doc.edit('Erase', () => (ed as unknown as { erase(h: { kind: 'shape'; id: number }): void }).erase({ kind: 'shape', id }));
    expect(doc.shapes.has(id) || doc.captions.has(cap) || doc.atoms.has(atom)).toBe(false);
  });
  it('a bond Shift+clicked out of the selection stays when a compound object is deleted with it', () => {
    const doc = new Doc();
    // (a chain a–b–c: the a–b bond taken out, b is still selected through b–c, and stays for a–b)
    const { a, b, c, bond, id } = doc.edit('b', () => {
      const a = doc.addAtom(200, 0, 6).id, b = doc.addAtom(214, 0, 6).id, c = doc.addAtom(228, 0, 6).id;
      const bond = doc.addBond(a, b).id;
      doc.addBond(b, c);
      const id = doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 50, y2: 50, frame: { atoms: [], captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: true }, energy: energy([]) } as never).id;
      return { a, b, c, bond, id };
    });
    const ed = editorOn(doc);
    ed.sel = { atoms: new Set([a, b, c]), bonds: new Set([...doc.bonds.keys()]), captions: new Set(), arrows: new Set(), shapes: new Set() };
    (ed as unknown as { toggleSel(h: { kind: 'bond'; id: number }): void }).toggleSel({ kind: 'bond', id: bond });
    ed.sel.shapes.add(id);
    ed.deleteSelection();
    expect(doc.bonds.has(bond)).toBe(true);
    expect(doc.atoms.has(a) && doc.atoms.has(b)).toBe(true);
    expect(doc.atoms.has(c)).toBe(false);
    expect(doc.shapes.has(id)).toBe(false);
  });
  it('a plain frame drawn with Frame goes alone, as before', () => {
    const { doc, cap, atom, id } = build(false);
    expect(doc.shapes.has(id)).toBe(false);
    expect(doc.captions.has(cap) && doc.atoms.has(atom)).toBe(true);
  });
});

describe('Whole Scheme copies chemistry brackets and orbitals (#796, from #902)', () => {
  // SN2 of methyl iodide by hydroxide, the transition state in square brackets (Clayden, Greeves
  // and Warren, Organic Chemistry, 2nd ed., 2012, ch. 15); a p orbital drawn on the carbon.
  it('keeps the brackets round a structure and an orbital on one', arial(() => {
    const doc = new Doc();
    const B = doc.style.bondLength, lw = doc.style.lineWidth;
    const { br, orb } = doc.edit('build', () => {
      const c = doc.addAtom(0, 0, 6).id, i = doc.addAtom(B, 0, 53).id;
      doc.addBond(c, i);
      doc.addArrow({ tail: { x: 2.5 * B, y: 0 }, head: { x: 5 * B, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: lw * 10, headWidth: lw * 2.5 });
      const o = doc.addAtom(7 * B, 0, 8).id, c2 = doc.addAtom(8 * B, 0, 6).id;
      doc.addBond(o, c2);
      const br = doc.addShape({ kind: 'bracket', x1: 6.5 * B, y1: -B, x2: 8.5 * B, y2: B } as never).id;
      const orb = putOrbital(doc, { kind: 'p', look: 'shaded', angle: 0, size: 14.4 }, { x: 0, y: 0 }, c);
      return { br, orb };
    });
    const copy = schemeCopy(doc, planOf(doc));
    const got = [...copy.shapes.values()];
    expect(got.filter((x) => x.kind === 'bracket').length).toBe([br].length);
    expect(got.filter((x) => x.orb).length).toBe(orb.length);
  }));

  it('keeps a bracket pair and an orbital whole, though part of either sits past the structures', arial(() => {
    const doc = new Doc();
    const B = doc.style.bondLength, lw = doc.style.lineWidth;
    const { pair, orb } = doc.edit('build', () => {
      const c = doc.addAtom(0, 0, 6).id, i = doc.addAtom(B, 0, 53).id;
      doc.addBond(c, i);
      doc.addArrow({ tail: { x: 2.5 * B, y: 0 }, head: { x: 5 * B, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: lw * 10, headWidth: lw * 2.5 });
      const o = doc.addAtom(7 * B, 0, 8).id, c2 = doc.addAtom(8 * B, 0, 6).id;
      doc.addBond(o, c2);
      // the right half of the bracket pair well past the product
      const left = doc.addShape({ kind: 'bracket', x1: 6.5 * B, y1: -B, x2: 6.7 * B, y2: B, bracketPair: 7 } as never).id;
      const right = doc.addShape({ kind: 'bracket', x1: 12 * B, y1: -B, x2: 12.2 * B, y2: B, bracketPair: 7 } as never).id;
      // a p orbital stuck to nothing, its lower lobe reaching far below
      const orb = putOrbital(doc, { kind: 'p', look: 'shaded', angle: 0, size: 14.4 }, { x: 8 * B, y: 1.2 * B });
      return { pair: [left, right], orb };
    });
    const copy = schemeCopy(doc, planOf(doc));
    // (the copy numbers its shapes afresh: counted by kind)
    const kinds = [...copy.shapes.values()];
    expect(kinds.filter((x) => x.kind === 'bracket').length).toBe(pair.length);
    expect(kinds.filter((x) => x.orb).length).toBe(orb.length);
  }));
});

describe('a stored step counts a starting material drawn in line since (#796, from #424)', () => {
  // ethanol + acetic acid → ethyl acetate (Fischer esterification), drawn as short chains
  it('adds the second reactant to the stored step', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const chain = (x: number) => doc.edit('c', () => { const a = doc.addAtom(x, 0, 6), b = doc.addAtom(x + 0.87 * L, -L / 2, 6); doc.addBond(a.id, b.id); return a.id; });
    const acid = chain(0);
    const arrow = doc.edit('a', () => doc.addArrow({ tail: { x: 2 * L, y: 0 }, head: { x: 6 * L, y: 0 }, sweep: 0, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 }).id);
    const ester = chain(7 * L);
    const items0 = schemeItems(doc, plainMeasure(doc));
    const stored = interpretArrow(doc.arrows.get(arrow)!, items0, L);
    expect(stored.reactants.length).toBe(1);
    doc.edit('store', () => doc.updateArrow(arrow, { step: stored }));
    // ethanol drawn in front, with a + between
    const ethanol = chain(-4 * L);
    doc.edit('plus', () => { doc.addCaption({ x: -1.6 * L, y: 3, runs: [{ text: '+' }], justify: 'left' }); });
    const items1 = schemeItems(doc, plainMeasure(doc));
    const roles = rolesOf(doc.arrows.get(arrow)!, items1, L);
    const find = itemFinder(items1);
    const firsts = roles.reactants.map((ref) => Math.min(...(find(ref)?.atoms ?? [NaN])));
    expect(firsts.sort()).toEqual([acid, ethanol].sort());
    expect(roles.products.map((ref) => Math.min(...(find(ref)?.atoms ?? [NaN])))).toEqual([ester]);
  });
});

describe('Arrange Scheme (#796, from #424)', () => {
  const all = (): Scope => ({ atoms: new Set(), captions: new Set(), shapes: new Set(), arrows: new Set() });
  const build = (first: Partial<Arrow>) => {
    const doc = new Doc();
    const arrow = doc.edit('b', () => {
      for (let i = 0; i < 3; i++) { const a = doc.addAtom(i * 80 - 6, 0), b = doc.addAtom(i * 80 + 6, 0); doc.addBond(a.id, b.id); }
      return doc.addArrow({ tail: { x: 12, y: 0 }, head: { x: 68, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 2, ...first }).id;
    });
    return { doc, arrow };
  };
  it("gives a new arrow the first arrow's equilibrium look", () => {
    const { doc } = build({ equilibrium: true });
    const m = plainMeasure(doc);
    const made = applyArrange(doc, m, planArrange(doc, m, all(), { kind: 'line' } as never)!);
    expect(made.length).toBe(1);
    expect(doc.arrows.get(made[0])!.equilibrium).toBe(true);
  });
  it('points a new arrow forward when the first was drawn backwards (its head at its tail end)', () => {
    const { doc } = build({ tail: { x: 68, y: 0 }, head: { x: 12, y: 0 }, headStyle: 'none', tailStyle: 'full' });
    const m = plainMeasure(doc);
    const made = applyArrange(doc, m, planArrange(doc, m, all(), { kind: 'line' } as never)!);
    const r = doc.arrows.get(made[0])!;
    expect([r.headStyle, r.tailStyle]).toEqual(['full', 'none']);
  });
  it('reads a starting material drawn in line with a stored step since as one of its starting materials', () => {
    const { doc, arrow } = build({});
    const m = plainMeasure(doc);
    doc.edit('store', () => doc.updateArrow(arrow, { step: interpretArrow(doc.arrows.get(arrow)!, schemeItems(doc, m), doc.style.bondLength) }));
    // a second starting material and a + drawn before the first
    const more = doc.edit('more', () => { const a = doc.addAtom(-86, 0), b = doc.addAtom(-74, 0); doc.addBond(a.id, b.id); doc.addCaption({ x: -40, y: 3, runs: [{ text: '+' }], justify: 'left' }); return a.id; });
    const shape = readScheme(doc, m, all());
    const firstAtoms = shape.nodes.map((n) => n.items.flatMap((it) => it.atoms));
    expect(firstAtoms.some((atoms) => atoms.includes(more) && atoms.includes(doc.atoms.get(more)!.id) && atoms.length > 2)).toBe(true);
  });
  it('moves text written over a stored step with its arrow', () => {
    const { doc, arrow } = build({});
    const m = plainMeasure(doc);
    const items = schemeItems(doc, m);
    doc.edit('store', () => doc.updateArrow(arrow, { step: interpretArrow(doc.arrows.get(arrow)!, items, doc.style.bondLength) }));
    const cap = doc.edit('t', () => doc.addCaption({ x: 30, y: -6, runs: [{ text: 'H2SO4' }], justify: 'left' }).id);
    applyArrange(doc, m, planArrange(doc, m, all(), { kind: 'down' } as never)!);
    const r = doc.arrows.get(arrow)!, c = doc.captions.get(cap)!;
    // (it was moved: the arrow turned down the page, so the text can't still be where it was)
    expect(Math.hypot(c.x - 30, c.y + 6)).toBeGreaterThan(5);
    // the arrow now runs down the page; its text sits beside its shaft, between its ends
    const lo = Math.min(r.tail.y, r.head.y), hi = Math.max(r.tail.y, r.head.y);
    expect(c.y).toBeGreaterThan(lo - 10);
    expect(c.y).toBeLessThan(hi + 10);
  });
});

describe('outside review of #796', () => {
  /** A diagram holding a two-atom structure in its second item, with an ID label linked to it, the frame not listing it (as after opening a file). */
  function heldInDiagram() {
    const doc = new Doc();
    const frame = doc.edit('d', () => putDiagram(doc, POINTS, newDiagram('arch', 'A\nB\nC'), { x: 50, y: 40 }));
    doc.beforeCommit = (b) => { refitDiagrams(doc, b, POINTS); refitDiagramStructures(doc, b, POINTS); };
    const item = [...doc.shapes.values()].find((x) => x.name === 'Item 2')!;
    const p = { x: (item.x1 + item.x2) / 2, y: (item.y1 + item.y2) / 2 };
    const first = doc.edit('Draw', () => { const a = doc.addAtom(p.x - 20, p.y, 6).id; doc.addBond(a, doc.addAtom(p.x + 20, p.y, 6).id, 1); return a; });
    doc.beforeCommit = undefined;
    const label = doc.edit('label', () => doc.addCaption({ x: p.x, y: p.y + 30, runs: [{ text: '1' }], attach: { atoms: [first], side: 'below', gap: 4, shift: 0, role: 'label' } } as never).id);
    doc.edit('unlist', () => { const f = doc.shapes.get(frame)!.frame!; doc.updateShape(frame, { frame: { ...f, atoms: [] } }); });
    return { doc, frame, first, label };
  }

  it('Cut and Copy of a diagram take the structures it holds and their linked captions, as Delete does', () => {
    const { doc, frame, first, label } = heldInDiagram();
    const ids = copiedIds(doc, only(frame));
    for (const a of doc.fragmentOf(first)) expect(ids.atoms.has(a)).toBe(true);
    expect(ids.captions.has(label)).toBe(true);
    const copy = extractDrawing(doc, only(frame));
    expect(copy.atoms.size).toBe(2);
    expect(copy.captions.has(label)).toBe(true);
    // and Delete takes no more than that
    const gone = withCompoundParts(doc, only(frame));
    for (const a of gone.atoms) expect(ids.atoms.has(a)).toBe(true);
    for (const c of gone.captions) expect(ids.captions.has(c)).toBe(true);
  });

  it('Cut leaves a ChemDraw picture inside an energy diagram in place, as it can\'t be copied', () => {
    const doc = new Doc();
    const { pic, id } = doc.edit('b', () => {
      const pic = doc.addShape({ kind: 'rect', x1: 5, y1: 5, x2: 20, y2: 20, picture: true } as never).id;
      const id = doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 50, y2: 50, frame: { atoms: [], captions: [], arrows: [], shapes: [pic], padX: 4, padY: 4, fit: true }, energy: energy([]) } as never).id;
      return { pic, id };
    });
    const took = withCompoundParts(doc, only(id));
    expect(notCopied(doc, took)).toEqual([pic]);
    took.shapes.delete(pic);
    const ed = editorOn(doc);
    ed.sel = took;
    ed.deleteSelection({ asIs: true });
    expect(doc.shapes.has(id)).toBe(false);
    expect(doc.shapes.has(pic)).toBe(true);
  });

  it('an energy diagram redraw keeps a hand-placed copy when two pathways share the species, or a point has no energy', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    // the starting material shared by two pathways (same column, energy and name), and a drawn point with no energy
    const d = energy([
      { name: 'a', color: '#000000', points: [{ label: 'SM', g: 0, drawn: bromomethane() }, { label: 'TS', g: 20 }, { label: 'P', g: -5, drawn: bromomethane() }] },
      { name: 'b', color: '#cc0000', points: [{ label: 'SM', g: 0, drawn: bromomethane() }, { label: 'TS', g: null, drawn: bromomethane() }, { label: 'P2', g: -8 }] },
    ]);
    const frame = doc.edit('e', () => putEnergy(doc, m, d, { x: 100, y: 100 }));
    // SM and P drawn once each
    expect(doc.atoms.size).toBe(4);
    const copy = doc.edit('copy', () => { const c = doc.addAtom(400, 400, 6), br = doc.addAtom(426, 400, 35); doc.addBond(c.id, br.id, 1); return [c.id, br.id]; });
    doc.edit('in', () => { const f = doc.shapes.get(frame)!.frame!; doc.updateShape(frame, { frame: { ...f, atoms: [...f.atoms, copy[0]] } }); });
    for (let i = 0; i < 2; i++) {
      doc.edit('re', () => putEnergy(doc, m, doc.shapes.get(frame)!.energy!, { x: 100, y: 100 }, frame));
      expect(copy.every((id) => doc.atoms.has(id)), `redraw ${i + 1}`).toBe(true);
      expect(doc.atoms.size, `redraw ${i + 1}`).toBe(6);
    }
  });

  it("a stored step doesn't take the next step's starting material as its product (A → B + C → D)", () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const chain = (x: number) => doc.edit('c', () => { const a = doc.addAtom(x, 0, 6), b = doc.addAtom(x + 0.87 * L, -L / 2, 6); doc.addBond(a.id, b.id); return a.id; });
    const arrowAt = (x1: number, x2: number) => doc.edit('a', () => doc.addArrow({ tail: { x: x1, y: 0 }, head: { x: x2, y: 0 }, sweep: 0, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 }).id);
    chain(0);
    const one = arrowAt(2 * L, 5 * L);
    const b = chain(6 * L);
    doc.edit('plus', () => { doc.addCaption({ x: 7.6 * L, y: 3, runs: [{ text: '+' }], justify: 'left' }); });
    const c = chain(9 * L);
    const two = arrowAt(11 * L, 14 * L);
    chain(15 * L);
    const m = plainMeasure(doc);
    const items = schemeItems(doc, m);
    const find = itemFinder(items);
    const ref = (atom: number) => items.find((it) => it.atoms.includes(atom))!.ref;
    // step 1 stored as A → B (from a file), step 2 as B + C → D
    const st1 = interpretArrow(doc.arrows.get(one)!, items, L);
    doc.edit('store', () => {
      doc.updateArrow(one, { step: { ...st1, products: [ref(b)], plusses: [] } });
      doc.updateArrow(two, { step: interpretArrow(doc.arrows.get(two)!, items, L) });
    });
    expect(doc.arrows.get(two)!.step!.reactants.map((r) => find(r)?.atoms[0])).toContain(c);
    const roles = rolesOf(doc.arrows.get(one)!, items, L, doc);
    expect(roles.products).toEqual([ref(b)]);
  });

  it('a pasted pair of grouped orbitals, copied picking the second first, still changes one at a time', () => {
    const doc = new Doc();
    const [a, b] = doc.edit('draw', () => [putOrbital(doc, { kind: 'p', look: 'shaded', angle: 0, size: 14.4 }, { x: 0, y: 0 }), putOrbital(doc, { kind: 'p', look: 'shaded', angle: 0, size: 14.4 }, { x: 60, y: 0 })]);
    doc.edit('Group', () => { for (const id of [...a, ...b]) doc.updateShape(id, { grp: 99 }); });
    // (picked in the order a click on the second lobe of the second orbital gives)
    const sel = { atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set([b[1], b[0], a[1], a[0]]) };
    const to = new Doc();
    const got = insertDrawing(to, extractDrawing(doc, sel), { x: 200, y: 200 });
    const pasted = [...got.shapes];
    expect(pasted.length).toBe(4);
    for (const id of pasted) expect(orbitalParts(to, id).length).toBe(2);
  });

  it('Whole Scheme takes only the orbital on the scheme, not another grouped with it far away', arial(() => {
    const doc = new Doc();
    const B = doc.style.bondLength, lw = doc.style.lineWidth;
    const near = doc.edit('build', () => {
      const c = doc.addAtom(0, 0, 6).id, i = doc.addAtom(B, 0, 53).id;
      doc.addBond(c, i);
      doc.addArrow({ tail: { x: 2.5 * B, y: 0 }, head: { x: 5 * B, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: lw * 10, headWidth: lw * 2.5 });
      const o = doc.addAtom(7 * B, 0, 8).id, c2 = doc.addAtom(8 * B, 0, 6).id;
      doc.addBond(o, c2);
      const near = putOrbital(doc, { kind: 'p', look: 'shaded', angle: 0, size: 14.4 }, { x: 0, y: 0 }, c);
      const far = putOrbital(doc, { kind: 'p', look: 'shaded', angle: 0, size: 14.4 }, { x: 40 * B, y: 40 * B });
      for (const id of [...near, ...far]) doc.updateShape(id, { grp: 99 });
      return near;
    });
    const copy = schemeCopy(doc, planOf(doc));
    expect([...copy.shapes.values()].filter((x) => x.orb).length).toBe(near.length);
  }));

  const arrangeFrom = (first: Partial<Arrow>, kind: string) => {
    const doc = new Doc();
    doc.edit('b', () => {
      for (let i = 0; i < 3; i++) { const a = doc.addAtom(i * 80 - 6, 0), b = doc.addAtom(i * 80 + 6, 0); doc.addBond(a.id, b.id); }
      doc.addArrow({ tail: { x: 12, y: 0 }, head: { x: 68, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 2, ...first });
    });
    const m = plainMeasure(doc);
    const made = applyArrange(doc, m, planArrange(doc, m, { atoms: new Set(), captions: new Set(), shapes: new Set(), arrows: new Set() }, { kind } as never)!);
    return { doc, made };
  };

  it("Arrange Scheme's new curved arrows get one full head, not an equilibrium's half heads", () => {
    const { doc, made } = arrangeFrom({ equilibrium: true, headStyle: 'halfLeft', tailStyle: 'halfLeft' }, 'cycle');
    const curved = made.map((id) => doc.arrows.get(id)!).filter((r) => r.sweep);
    expect(curved.length).toBeGreaterThan(0);
    for (const r of curved) expect([r.headStyle, r.tailStyle, r.equilibrium]).toEqual(['full', 'none', false]);
  });

  it('Arrange Scheme keeps a new double-shaft arrow set to Reaction a reaction step', () => {
    const { doc, made } = arrangeFrom({ shaftSpacing: 4, kind: 'reaction' }, 'line');
    expect(made.length).toBe(1);
    const r = doc.arrows.get(made[0])!;
    expect(r.shaftSpacing).toBe(4);
    expect(isStepArrow(doc, r)).toBe(true);
  });

  it("Cut and Copy of an energy diagram take a listed structure's linked label and the marks stuck to it", () => {
    const doc = new Doc();
    const { id, label, mark } = doc.edit('b', () => {
      const c = doc.addAtom(30, 30, 6).id, br = doc.addAtom(56, 30, 35).id;
      doc.addBond(c, br, 1);
      const label = doc.addCaption({ x: 40, y: 60, runs: [{ text: '1' }], attach: { atoms: [c], side: 'below', gap: 4, shift: 0, role: 'label' } } as never).id;
      const mark = doc.addShape({ kind: 'oval', x1: 54, y1: 20, x2: 58, y2: 24, pin: makePin(doc, 'atom', [br], { x: 56, y: 22 }) ?? undefined } as never).id;
      const id = doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 80, y2: 80, frame: { atoms: [c], captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: true }, energy: energy([]) } as never).id;
      return { id, label, mark };
    });
    const ids = copiedIds(doc, only(id));
    expect(ids.captions.has(label)).toBe(true);
    expect(ids.shapes.has(mark)).toBe(true);
    const gone = withCompoundParts(doc, only(id));
    expect(gone.captions.has(label) && gone.shapes.has(mark)).toBe(true);
  });

  it("a stored step doesn't take the next step's starting material when that arrow has no stored roles", () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const chain = (x: number) => doc.edit('c', () => { const a = doc.addAtom(x, 0, 6), b = doc.addAtom(x + 0.87 * L, -L / 2, 6); doc.addBond(a.id, b.id); return a.id; });
    const arrowAt = (x1: number, x2: number) => doc.edit('a', () => doc.addArrow({ tail: { x: x1, y: 0 }, head: { x: x2, y: 0 }, sweep: 0, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 }).id);
    chain(0);
    const one = arrowAt(2 * L, 5 * L);
    const b = chain(6 * L);
    const plus = doc.edit('plus', () => doc.addCaption({ x: 7.6 * L, y: 3, runs: [{ text: '+' }], justify: 'left' }).id);
    chain(9 * L);
    arrowAt(11 * L, 14 * L);
    chain(15 * L);
    const items = schemeItems(doc, plainMeasure(doc));
    const ref = (atom: number) => items.find((it) => it.atoms.includes(atom))!.ref;
    const st1 = interpretArrow(doc.arrows.get(one)!, items, L);
    doc.edit('store', () => doc.updateArrow(one, { step: { ...st1, products: [ref(b)], plusses: [] } }));
    const roles = rolesOf(doc.arrows.get(one)!, items, L, doc);
    expect(roles.products).toEqual([ref(b)]);
    expect(roles.plusses ?? []).not.toContain(`c${plus}`);
  });

  it('Arrange Scheme keeps a kind chosen by hand on new arrows, double shaft or not', () => {
    const { doc, made } = arrangeFrom({ headStyle: 'full', tailStyle: 'full', kind: 'reaction' }, 'line');
    expect(made.length).toBe(1);
    expect(isStepArrow(doc, doc.arrows.get(made[0])!)).toBe(true);
  });

  it('Arrange Scheme gives an arrow turned curved one full head, not a half head', () => {
    const { doc } = arrangeFrom({ headStyle: 'halfLeft', tailStyle: 'none' }, 'cycle');
    const curved = [...doc.arrows.values()].filter((r) => r.sweep);
    expect(curved.length).toBeGreaterThan(1);
    for (const r of curved) expect([r.headStyle, r.tailStyle]).toEqual(['full', 'none']);
  });

  it("Whole Scheme takes a ChemDraw orbital's touching lobes, not another in its group far away", arial(() => {
    const doc = new Doc();
    const B = doc.style.bondLength, lw = doc.style.lineWidth;
    const near = doc.edit('build', () => {
      const c = doc.addAtom(0, 0, 6).id, i = doc.addAtom(B, 0, 53).id;
      doc.addBond(c, i);
      doc.addArrow({ tail: { x: 2.5 * B, y: 0 }, head: { x: 5 * B, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: lw * 10, headWidth: lw * 2.5 });
      const o = doc.addAtom(7 * B, 0, 8).id, c2 = doc.addAtom(8 * B, 0, 6).id;
      doc.addBond(o, c2);
      const lobe = (y1: number, y2: number, x = 0) => doc.addShape({ kind: 'oval', x1: x - 4, y1, x2: x + 4, y2, orbital: 'p', grp: 77 } as never).id;
      const near = [lobe(-14, 0), lobe(0, 14)];
      lobe(30 * B, 30 * B + 14, 40 * B);
      lobe(30 * B + 14, 30 * B + 28, 40 * B);
      return near;
    });
    const copy = schemeCopy(doc, planOf(doc));
    expect([...copy.shapes.values()].filter((x) => x.orbital).length).toBe(near.length);
  }));

  it('a stored step still takes an intermediate drawn in later that the next step also reads (A → B → C)', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const chain = (x: number) => doc.edit('c', () => { const a = doc.addAtom(x, 0, 6), b = doc.addAtom(x + 0.87 * L, -L / 2, 6); doc.addBond(a.id, b.id); return a.id; });
    const arrowAt = (x1: number, x2: number) => doc.edit('a', () => doc.addArrow({ tail: { x: x1, y: 0 }, head: { x: x2, y: 0 }, sweep: 0, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 }).id);
    chain(0);
    const one = arrowAt(2 * L, 5 * L);
    // a by-product, "+ P", stored with step 1 from a file, before B was drawn nearer its head
    doc.edit('plus', () => { doc.addCaption({ x: 8.4 * L, y: 3, runs: [{ text: '+' }], justify: 'left' }); });
    chain(9.5 * L);
    const two = arrowAt(12 * L, 15 * L);
    chain(16 * L);
    doc.edit('store', () => doc.updateArrow(one, { step: interpretArrow(doc.arrows.get(one)!, schemeItems(doc, plainMeasure(doc)), L) }));
    const b = chain(6 * L);
    const items = schemeItems(doc, plainMeasure(doc));
    const ref = items.find((it) => it.atoms.includes(b))!.ref;
    // (the next step reads B too)
    expect(interpretArrow(doc.arrows.get(two)!, items, L).reactants).toContain(ref);
    expect(rolesOf(doc.arrows.get(one)!, items, L, doc).products).toContain(ref);
  });

  it('Arrange Scheme to a cycle keeps a backward-drawn half-headed arrow pointing from reactant to product', () => {
    const doc = new Doc();
    const { arrow, firstAtom, nextAtom } = doc.edit('b', () => {
      const ends: number[] = [];
      for (let i = 0; i < 3; i++) { const a = doc.addAtom(i * 80 - 6, 0), b = doc.addAtom(i * 80 + 6, 0); doc.addBond(a.id, b.id); ends.push(a.id); }
      // drawn backward: its head at the tail end, on the product (the second structure)
      const arrow = doc.addArrow({ tail: { x: 68, y: 0 }, head: { x: 12, y: 0 }, headStyle: 'none', tailStyle: 'halfLeft', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 2 }).id;
      return { arrow, firstAtom: ends[0], nextAtom: ends[1] };
    });
    const m = plainMeasure(doc);
    const before = interpretArrow(doc.arrows.get(arrow)!, schemeItems(doc, m), doc.style.bondLength);
    expect(before.reactants.length && before.products.length).toBeTruthy();
    applyArrange(doc, m, planArrange(doc, m, { atoms: new Set(), captions: new Set(), shapes: new Set(), arrows: new Set() }, { kind: 'cycle' } as never)!);
    const r = doc.arrows.get(arrow)!;
    expect(r.sweep).not.toBe(0);
    expect([r.headStyle, r.tailStyle]).toEqual(['full', 'none']);
    // the head (at r.head) sits by the product, not the reactant
    const at = (id: number) => doc.atoms.get(id)!;
    const d = (p: { x: number; y: number }, id: number) => Math.hypot(p.x - at(id).x, p.y - at(id).y);
    expect(d(r.head, nextAtom)).toBeLessThan(d(r.head, firstAtom));
  });

  it('a diagram item named with a huge range is read as holding no line', () => {
    expect(heldLines({ name: 'Items 1-999999999' })).toBeNull();
    expect(heldLines({ name: 'Items 2-4' })).toEqual([2, 3, 4]);
  });

  it('deleting a radical dot stuck to an atom that goes with it leaves a radical nearby alone', () => {
    const doc = new Doc();
    const { gone, stays, dot } = doc.edit('b', () => {
      const gone = doc.addAtom(0, 0, 6, { radical: 'doublet' } as never).id;
      const stays = doc.addAtom(8, 0, 6, { radical: 'doublet' } as never).id;
      const dot = doc.addShape({ kind: 'symbol', symbol: 'Electron', x1: -2, y1: -8, x2: 2, y2: -4, pin: makePin(doc, 'atom', [gone], { x: 0, y: -6 }) ?? undefined } as never).id;
      return { gone, stays, dot };
    });
    const ed = editorOn(doc);
    ed.sel = { atoms: new Set([gone]), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set([dot]) };
    ed.deleteSelection();
    expect(doc.atoms.get(stays)!.radical).toBe('doublet');
  });
});

