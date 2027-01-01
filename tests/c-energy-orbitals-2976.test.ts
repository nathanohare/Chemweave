// @vitest-environment jsdom
//
// The group of findings on coordinators #2976: a π orbital's coefficient numbers keep off the
// blended surfaces that are drawn, its own and another orbital's, which side of a structure a lobe
// is on, what a turn still means, the repeat brackets of structures laid over each other, and how
// large a ring "Place charges outside rings" counts. Every drawing is built here.
//
// CH3-[CH2]4-CH3 is hexane, C6H14 (PubChem CID 8058); with six CH2 it is octane, C8H18 (CID 356).
// Apart from those two formulas, nothing here is a chemistry value: the tests are about where
// things sit on the page.

import { readFileSync } from 'node:fs';
import { ENERGY_DEFAULTS, plotFromBox, putEnergy, type EnergyData } from '../src/design/energy';
import { POINTS } from '../src/editor/arrange';
import { repeatGroups } from '../src/chem/polymer';
import { bracketsAround, shapeBox } from '../src/objects';
import { structures } from '../src/cli/ops';
import { afterEach, describe, expect, it, onTestFinished } from 'vitest';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { DiagramPane } from '../src/ui/diagram-pane';
import { plainMeasure } from '../src/chem/reaction';
import { addPi, build, drawnOrder, editorOn, pick, piParts, shapesOf, sixRing, turn } from './orbital-kit';
import { clearCoefs, stackOf } from '../src/chem/pi-orbitals';
import { restack } from '../src/editor/stacking';
import { sheetTurn, stillMeans, type PerspectiveHost } from '../src/editor/perspective';
import { sheetOutlines } from '../src/chem/pi-labels';
import { orbitalsAmong, shapeCentre } from '../src/chem/orbitals';
import { Contents, Doc, type Shape } from '../src/model';
import { chargePrefs, labelBonds, labelSpec, layoutLabel } from '../src/chem/labels';
import { DEG, fromAngle, inPolygon } from '../src/geom';
import { arialWidth } from '../src/text-metrics';

/** The outlines of every blended surface drawn, whichever orbital's. */
const surfacesOn = (doc: Doc) => piParts(doc).filter((s) => s.orb!.pi?.sheet !== undefined).flatMap(sheetOutlines);
/** The coefficient numbers drawn, and whether each is on one of those surfaces. */
const numbersOn = (doc: Doc, polys: { x: number; y: number }[][]) =>
  piParts(doc).filter((s) => s.orb!.pi?.mark && s.text).map((s) => polys.some((p) => inPolygon(shapeCentre(s), p)));

/** Two butadienes, the second one four bond lengths to the left of the first and `dy` points down the page from it. */
function twoChains(dy: number) {
  const made = build(Array.from({ length: 8 }, () => ({})), [[0, 1, 2], [1, 2, 1], [2, 3, 2], [4, 5, 2], [5, 6, 1], [6, 7, 2]]);
  const { doc, atoms } = made;
  doc.edit('Move', () => {
    for (const i of [4, 5, 6, 7]) { const a = doc.atoms.get(atoms[i])!; doc.updateAtom(a.id, { x: a.x - 4 * doc.style.bondLength * Math.cos(Math.PI / 6), y: a.y + dy }); }
  });
  return { doc, first: [0, 1, 2, 3].map((i) => atoms[i]), second: [4, 5, 6, 7].map((i) => atoms[i]) };
}

describe('a coefficient number and a blended surface', () => {
  it('is not left on another orbital’s surface when that one is drawn over it', () => {
    const { doc, first, second } = twoChains(-18);
    addPi(doc, first, { coef: 'all' });
    addPi(doc, second, { style: 'mo', size: 30 });
    const polys = surfacesOn(doc);
    expect(polys.length).toBeGreaterThan(0);
    expect(numbersOn(doc, polys)).toEqual([false, false, false, false]);
  });

  it('is not left on another orbital’s surface that was there first', () => {
    const { doc, first, second } = twoChains(-18);
    addPi(doc, second, { style: 'mo', size: 30 });
    addPi(doc, first, { coef: 'all' });
    expect(numbersOn(doc, surfacesOn(doc))).toEqual([false, false, false, false]);
  });

  it('moves off its own orbital’s surface, not only off what else is there', () => {
    const { doc, atoms } = build(Array.from({ length: 4 }, () => ({})), [[0, 1, 2], [1, 2, 1], [2, 3, 2]]);
    const ids = addPi(doc, atoms, { style: 'mo', size: 26, coef: 'all' });
    const polys = surfacesOn(doc);
    const mark = piParts(doc).filter((s) => s.orb!.pi?.mark && s.text)[1];
    // (a number that a redraw left on the surface: put there, not dragged there, so it is free to move)
    const mid = polys[0].reduce((t, p) => ({ x: t.x + p.x / polys[0].length, y: t.y + p.y / polys[0].length }), { x: 0, y: 0 });
    const c = shapeCentre(mark), dx = mid.x - c.x, dy = mid.y - c.y, a = doc.atoms.get(mark.pin!.ref[0])!;
    doc.edit('Put it there', () => doc.updateShape(mark.id, {
      x1: mark.x1 + dx, y1: mark.y1 + dy, x2: mark.x2 + dx, y2: mark.y2 + dy,
      pin: { ...mark.pin!, at: { x: mid.x - a.x, y: mid.y - a.y } }, orb: { ...mark.orb!, pi: { ...mark.orb!.pi!, at: undefined } },
    }));
    const on = () => polys.some((p) => inPolygon(shapeCentre(doc.shapes.get(mark.id)!), p));
    expect(on()).toBe(true);
    doc.edit('Follow', () => clearCoefs(doc, ids.flatMap((id): Shape[] => doc.shapes.get(id) ?? [])));
    expect(on()).toBe(false);
  });
});

describe('Settings ▸ Structure Drawing ▸ Place charges outside rings, on a large ring', () => {
  afterEach(() => { chargePrefs.outside = false; });

  /**
   * A ring of one N⁺ and `n` − 1 carbons, the N at the bottom with a methyl straight down and a
   * double bond in the ring, as an N-methylpyridinium is drawn: where the middle of its sign goes,
   * and the ring the sign is meant to stay out of.
   */
  const ringCharge = (n: number) => {
    const doc = new Doc(), L = 14.4, R = L / (2 * Math.sin(Math.PI / n));
    const ids = doc.edit('Build', () => {
      const at = Array.from({ length: n }, (_, i) => fromAngle((90 + (i * 360) / n) * DEG, R));
      const ring = at.map((p, i) => doc.addAtom(p.x, p.y, i ? 6 : 7, i ? {} : { charge: 1 }).id);
      ring.forEach((id, i) => doc.addBond(id, ring[(i + 1) % n], i % 2 || i === n - 1 ? 1 : 2));
      const m = fromAngle(90 * DEG, L);
      doc.addBond(ring[0], doc.addAtom(at[0].x + m.x, at[0].y + m.y).id, 1);
      return ring;
    });
    const a = doc.atoms.get(ids[0])!, bonds = labelBonds(doc, a);
    // (its bonds come to four, so the nitrogen carries no hydrogen: the label is N⁺ alone)
    expect(doc.valenceSum(a.id)).toBe(4);
    const lay = layoutLabel(labelSpec(7, null, 1, 0, doc.valenceSum(a.id), bonds.length)!, bonds, 10, (t, s) => arialWidth(t, s));
    const run = lay.runs[lay.charge!], m = { x: run.dx + arialWidth(run.text, run.size) / 2, y: run.dy - 0.35 * run.size };
    return { at: { x: a.x + m.x, y: a.y + m.y }, ring: ids.map((id) => doc.atoms.get(id)!) };
  };

  /** Whether the charge sits inside the ring, with the setting on and with it off. */
  const inside = (n: number) => {
    chargePrefs.outside = true;
    const on = ringCharge(n);
    chargePrefs.outside = false;
    const off = ringCharge(n);
    return { on: inPolygon(on.at, on.ring), off: inPolygon(off.at, off.ring), same: on.at.x === off.at.x && on.at.y === off.at.y };
  };

  it('counts rings of up to eight atoms, and the guide says so', () => {
    // (rings the setting works on: the charge would be inside without it and is outside with it)
    for (const n of [7, 8]) expect(inside(n), `ring of ${n}`).toMatchObject({ on: false, off: true });
    // (a six-ring leaves the charge outside either way, as there is room for it below the N)
    expect(inside(6).on).toBe(false);
    // (past eight the setting does nothing at all: the charge is where it would be without it)
    for (const n of [9, 12]) expect(inside(n).same, `ring of ${n}`).toBe(true);
    const guide = readFileSync('docs/guide/drawing.md', 'utf8');
    expect(guide).toContain('applies to rings of up to eight atoms');
  });
});

describe('which side of its structure a lobe is on', () => {
  it('is read the same way by the drawing order and by the orbital itself', () => {
    const { doc, atoms } = sixRing();
    turn(doc, [1, 0, 0], 50);
    const ids = addPi(doc, atoms);
    // (places in the stack as a file gives them: the structure between the two halves of the orbital)
    doc.edit('Places', () => {
      for (const id of atoms) doc.updateAtom(id, { stack: 100 });
      shapesOf(doc, ids).forEach((s, i) => doc.updateShape(s.id, { stack: i % 2 ? 150 : 50 }));
    });
    expect(stackOf(doc, atoms[0])).toBe(100);
    /** Whether each part is drawn over the structure, by the place it was given. */
    const drawnOver = () => {
      const order = drawnOrder(doc), structure = order.indexOf('structure');
      return shapesOf(doc, ids).map((s) => `${s.stack}${order.indexOf(`s${s.id}`) > structure ? '+' : '-'}`);
    };
    // (150 is over the structure's 100 and 50 is under it, whichever way each lobe faces)
    expect(new Set(drawnOver())).toEqual(new Set(['150+', '50-']));
    // (and a part with no place of its own goes by the side it faces)
    doc.edit('Let go', () => { for (const s of shapesOf(doc, ids)) doc.updateShape(s.id, { stack: undefined }); });
    const order = drawnOver().map((t, i) => `${shapesOf(doc, ids)[i].orb!.front ? 'F' : 'B'}${t.slice(-1)}`);
    expect(order.filter((t) => t.startsWith('F')).every((t) => t.endsWith('+'))).toBe(true);
    expect(order.filter((t) => t.startsWith('B')).every((t) => t.endsWith('-'))).toBe(true);
  });

  it('keeps the lobes of a re-ordered structure over it when it is bonded to one higher in the stack', () => {
    const { doc, atoms } = build([{}, {}, {}, {}], [[0, 1, 2], [2, 3, 2]]);
    turn(doc, [1, 0, 0], 50);
    addPi(doc, [atoms[0], atoms[1]]);
    const ed = editorOn(doc);
    pick(ed, [atoms[2], atoms[3]]);
    doc.edit('Bring to Front', () => restack(doc, ed.sel, 'front'));
    /** For each part of an orbital: whether it is toward the reader, and whether it is drawn over the structure. */
    const sides = () => {
      const order = drawnOrder(doc), structure = order.indexOf('structure');
      return piParts(doc).map((s) => `${s.orb!.front ? 'F' : 'B'}${order.indexOf(`s${s.id}`) > structure ? '+' : '-'}`);
    };
    expect(sides()).toEqual(['B-', 'B-', 'F+', 'F+']);
    doc.edit('Bond', () => { doc.addBond(atoms[1], atoms[2], 1); });
    // (the two structures keep the places they were given: every lobe toward the reader is drawn over
    //  them and every lobe away from the reader behind them, on both halves)
    expect(sides()).toEqual(['B-', 'B-', 'B-', 'B-', 'F+', 'F+', 'F+', 'F+']);
  });
});

describe('whether a turn still means the same compound', () => {
  /** A chain of two carbons and an oxygen, enough of a structure for the engine to be asked about. */
  const oneStructure = () => {
    const doc = new Doc(), L = 14.4;
    doc.edit('Build', () => {
      const a = doc.addAtom(0, 0), b = doc.addAtom(L, 0), o = doc.addAtom(2 * L, 0, 8);
      doc.addBond(a.id, b.id);
      doc.addBond(b.id, o.id);
    });
    return doc;
  };

  it('can’t tell when the chemistry engine doesn’t answer for the drawing as it is now', async () => {
    const doc = oneStructure();
    const host: PerspectiveHost = { pose: () => Promise.reject(new Error('unused')), smiles: () => Promise.reject(new Error('the engine isn’t running')) };
    const turn = sheetTurn(doc, [...doc.atoms.keys()]);
    turn.before = Promise.resolve(['CCO']);
    expect(await stillMeans(doc, turn, host)).toBe(null);
  });

  it('still says no when one structure changed and another couldn’t be read', async () => {
    const doc = oneStructure(), L = 14.4;
    // (a second structure, well away from the first)
    doc.edit('Build', () => { const a = doc.addAtom(10 * L, 5 * L), b = doc.addAtom(11 * L, 5 * L); doc.addBond(a.id, b.id); });
    // (the engine reads the second one as another compound after the turn, and can't read the first at all)
    let asked = 0;
    // (the drawing as it is now: nothing for the first structure, another compound for the second, and
    //  every reading after that one of its own, so the two are not one compound however they are read)
    const host: PerspectiveHost = { pose: () => Promise.reject(new Error('unused')), smiles: async () => { asked += 1; return asked === 1 ? null : asked === 2 ? 'C=C' : `read ${asked}`; } };
    const turn = sheetTurn(doc, [...doc.atoms.keys()]);
    expect(turn.pieces).toHaveLength(2);
    turn.before = Promise.resolve([null, 'CC']);
    expect(await stillMeans(doc, turn, host)).toBe(false);
  });

  it('can’t tell when it couldn’t read the drawing before the turn either', async () => {
    const doc = oneStructure();
    const host: PerspectiveHost = { pose: () => Promise.reject(new Error('unused')), smiles: async () => 'CCO' };
    const turn = sheetTurn(doc, [...doc.atoms.keys()]);
    turn.before = Promise.resolve([null]);
    expect(await stillMeans(doc, turn, host)).toBe(null);
  });
});

describe('repeat brackets on an energy diagram saved with one structure over the other', () => {
  // CH3-[CH2]4-CH3 is hexane, C6H14 (PubChem CID 8058); with six CH2 it is octane, C8H18 (PubChem CID 356).
  const L = 14.4;

  /** CH3-[CH2]n-CH3 drawn flat, with square brackets `tall` points past the CH2 above and below. */
  const chain = (label: string, tall: number): Contents => {
    const d = new Doc();
    d.edit('Draw', () => {
      const a = [0, 1, 2].map((i) => d.addAtom(i * L, 0, 6).id);
      for (let i = 1; i < 3; i++) d.addBond(a[i - 1], a[i], 1);
      const [l, r] = bracketsAround({ x1: L - 5, y1: -tall, x2: L + 5, y2: tall }, 'square');
      d.addShape(l); d.addShape({ ...r, repeat: label });
    });
    return d.contents();
  };

  /** A diagram of two pathways, each with a bracketed chain at its transition state, one laid over the other. */
  const diagram = (tall: number, second: number, over = L) => {
    const data: EnergyData = { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 260, h: 150, paths: ['4', '6'].map((n, i) => ({ name: `P${i}`, color: '#000000', points: [{ label: 'SM', g: 0 }, { label: 'Int', g: 12, drawn: chain(n, i ? second : tall) }, { label: 'P', g: -5 - i }] })) };
    const doc = new Doc();
    let id = 0;
    doc.edit('Energy', () => { id = putEnergy(doc, POINTS, data, { x: 100, y: 100 }); });
    doc.edit('Move', () => {
      const [first, second2] = doc.shapes.get(id)!.frame!.speciesAtoms!, y = (ids: number[]) => doc.atoms.get(ids[0])!.y;
      const dy = y(first) - over - y(second2);
      for (const s of [...doc.shapes.values()].filter((s2) => s2.kind === 'bracket' && Math.abs((s2.y1 + s2.y2) / 2 - y(second2)) < 1)) doc.updateShape(s.id, { y1: s.y1 + dy, y2: s.y2 + dy });
      doc.moveAtoms(second2, 0, dy);
    });
    /** Another level changed, so the whole diagram is drawn again. */
    const again = () => doc.edit('Energy', () => {
      const s = doc.shapes.get(id)!, e = structuredClone(s.energy!);
      e.paths[0].points[2].g = -9;
      putEnergy(doc, POINTS, e, plotFromBox(shapeBox(s), s.energy!, doc.style.bondLength).at, id);
    });
    return { doc, id, again };
  };

  const formulas = async (doc: Doc, id: number) => (await Promise.all(doc.shapes.get(id)!.energy!.paths.map((p) => { const d = new Doc(); d.restoreContents(structuredClone(p.points[1].drawn!)); return structures(d); }))).map((x) => x[0].formula);
  const held = (doc: Doc) => repeatGroups(doc).map((g) => `${g.label.repeat}: ${g.inner.length}`).sort();
  const shift = (doc: Doc, s: Shape, by: number) => doc.updateShape(s.id, { x1: s.x1 + by, x2: s.x2 + by });

  it('gives a nudged pair to the species whose it is, not to one whose brackets were deleted', async () => {
    const { doc, id, again } = diagram(17, 17, 3);
    doc.edit('Delete the first one’s brackets', () => { const g = repeatGroups(doc).find((x) => x.text === '4')!; doc.removeShape(g.label.id); doc.removeShape(g.other.id); });
    doc.edit('Nudge the other pair', () => { const g = repeatGroups(doc).find((x) => x.text === '6')!; for (const sh of [g.label, g.other]) shift(doc, sh, 2); });
    again();
    // (the first species has no brackets left and is the plain chain; the second keeps its own count)
    expect(await formulas(doc, id)).toEqual(['C3H8', 'C8H18']);
    expect(held(doc)).toEqual(['6: 1']);
  });

  for (const [tall, second] of [[17, 17], [17, 6], [6, 17]] as const) for (const which of ['4', '6']) for (const how of ['the brackets', 'the whole structure', 'an atom inside them'] as const) {
    it(`keeps both counts when ${how} of ${which} is moved two points by hand (brackets ${tall} and ${second} points tall)`, async () => {
      const { doc, id, again } = diagram(tall, second);
      // (laid over each other, a pair can be round atoms of both; what matters is what each species keeps)
      const g = repeatGroups(doc).find((x) => x.text === which)!;
      doc.edit('Change', () => {
        if (how === 'the whole structure') doc.moveAtoms(doc.shapes.get(id)!.frame!.speciesAtoms!.find((l) => l.includes(g.inner[0]))!, 2, 0);
        if (how === 'an atom inside them') doc.moveAtoms(g.inner, 2, 0);
        shift(doc, g.label, 2); shift(doc, g.other, 2);
      });
      for (let i = 0; i < 3; i++) {
        again();
        expect(await formulas(doc, id), `drawn again ${i + 1}`).toEqual(['C6H14', 'C8H18']);
        expect(held(doc), `drawn again ${i + 1}`).toEqual(['4: 1', '6: 1']);
      }
    }, 30_000);
  }
});

describe('a species renamed in the Diagram Quick Controls', () => {
  /** An editor on a drawing, with a canvas the test runner can measure. */
  const editorOnNew = () => {
    const noop = () => undefined;
    const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) : k === 'getTransform' ? () => new DOMMatrix() : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : noop), set: () => true });
    const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => unknown };
    const was = proto.getContext;
    proto.getContext = () => ctx;
    window.requestAnimationFrame = () => 0;
    const doc = new Doc();
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay);
    document.body.append(host);
    onTestFinished(() => { proto.getContext = was; host.remove(); });
    return { doc, editor: new Editor(doc, new Renderer(scene, overlay), host) };
  };

  it('has its lowered letter raised on the diagram itself, not only in the card', () => {
    const { doc } = editorOnNew();
    const points = [{ label: 'X_{a}', rich: [{ text: 'X', bold: true }, { text: 'a', sub: true, bold: true }], g: 0 }, { label: 'P', g: -5 }];
    const data = { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', axis: false, w: 1000, h: 180, paths: [{ name: '', color: '#000000', points }] } as unknown as EnergyData;
    let id = 0;
    doc.edit('Energy', () => { id = putEnergy(doc, plainMeasure(doc), data, { x: 0, y: 0 }); });
    const none = () => undefined;
    const pane = new DiagramPane({
      doc: () => doc, shown: () => true, selected: () => id, screenRect: (r: unknown) => r, area: () => ({ x1: 0, y1: 0, x2: 900, y2: 700 }),
      edit: none, editDiagramStructure: none, restyleNewman: none, restyleDiagram: none, restylePlate: none,
      restyleEnergy: (t: number, patch: Partial<EnergyData>) => doc.edit('Restyle', () => { putEnergy(doc, plainMeasure(doc), { ...doc.shapes.get(t)!.energy!, ...patch }, { x: 0, y: 0 }, t); }),
    } as unknown as ConstructorParameters<typeof DiagramPane>[0]);
    pane.refresh();
    /** Each text on the drawing, its runs marked ^ raised, _ lowered and b bold. */
    const drawn = () => [...doc.captions.values()].map((c) => c.runs.map((r) => `${r.text}${r.sup ? '^' : ''}${r.sub ? '_' : ''}${r.bold ? 'b' : ''}`).join('|'));
    expect(drawn()).toContain('Xb|a_b');
    const el = pane.el.querySelector<HTMLInputElement>('[data-dp-field="en-label-0"]')!;
    el.focus();
    el.value = 'X^{a}';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.blur();
    pane.refresh();
    expect(doc.shapes.get(id)!.energy!.paths[0].points[0]).toMatchObject({ label: 'X^{a}', rich: [{ text: 'X', bold: true }, { text: 'a', sup: true, bold: true }] });
    expect(drawn()).toContain('Xb|a^b');
    expect(drawn()).not.toContain('Xb|a_b');
  });
});

describe('the orbitals among a selection', () => {
  it('does not index the drawing’s orbitals for a shape that is no part of one', () => {
    const { doc, atoms } = build([{}, {}, {}, {}], [[0, 1, 2], [1, 2, 1], [2, 3, 2]]);
    addPi(doc, atoms, { coef: 'all' });
    let box = 0;
    doc.edit('Box', () => { box = doc.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 0, x2: 10, y2: 10, filled: false, lineWidth: 1 } as never).id; });
    const values = Map.prototype.values;
    let walks = 0;
    Map.prototype.values = function (this: Map<unknown, unknown>) { if (this === (doc.shapes as unknown)) walks++; return values.call(this); } as never;
    try {
      expect(orbitalsAmong(doc, [box])).toEqual([]);
      expect(walks).toBe(0);
      walks = 0;
      // (a part of one is still answered from the index, which is built once)
      expect(orbitalsAmong(doc, [piParts(doc)[0].id])).toHaveLength(1);
      expect(walks).toBeGreaterThan(0);
    } finally { Map.prototype.values = values; }
  });
});
