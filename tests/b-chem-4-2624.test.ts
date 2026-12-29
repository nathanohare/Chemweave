// Small faults in checks, repeat brackets, hints and Smart Schemes (coordinators #2624). Each of the first eight failed before its fix;
// the last ones are the drawings that took long, compared with the same ones read the plain way.
import { describe, expect, it } from 'vitest';
import { Doc, type Atom, type Shape } from '../src/model';
import { StructureChecks } from '../src/chem/warnings';
import { removableHydrogens } from '../src/chem/hydrogens';
import { bracketRegions, expandNumbered, leftUnitsProblem, unpairedRepeats, visibleRepeatGroups } from '../src/chem/polymer';
import { rowMolfiles } from '../src/chem/rgroup';
import { addChiralFlag } from '../src/chem/chiral-flag';
import { bracketsAround } from '../src/objects';
import { plainMeasure } from '../src/chem/reaction';
import { polymerForm } from '../src/chem/polymer-smiles';
import { pinSymbols } from '../src/chem/pins';
import { arrowsBetween, resonanceOf } from '../src/chem/resonance';
import { drawHint } from '../src/editor/resonance-place';
import { formatDefaults } from '../src/chem/smart-format';
import { formatSmart, makeSmart } from '../src/chem/smart-scheme';

const L = 14.4;
/** Atoms at these places, in bond lengths, with these bonds, each by the two atoms' places in the list. */
function drawing(atoms: [x: number, y: number, z?: number, more?: Partial<Atom>][], bonds: [a: number, b: number, order?: number, color?: string][], doc = new Doc()) {
  const ids: number[] = [];
  doc.edit('Draw', () => {
    for (const [x, y, z, more] of atoms) ids.push(doc.addAtom(x * L, y * L, z ?? 6, more ?? {}).id);
    for (const [a, b, order, color] of bonds) { const id = doc.addBond(ids[a], ids[b], order ?? 1).id; if (color) doc.updateBond(id, { color }); }
  });
  return { doc, ids };
}
/** A ring of `n` atoms of radius `r` round (x, y). */
const ring = (n: number, r: number, x = 0, y = 0) => Array.from({ length: n }, (_, k): [number, number] => [x + r * Math.cos((2 * Math.PI * k) / n + 0.3), y + r * Math.sin((2 * Math.PI * k) / n + 0.3)]);
const round = (n: number, from = 0) => Array.from({ length: n }, (_, k): [number, number] => [from + k, from + ((k + 1) % n)]);
const pair = (doc: Doc, box: [number, number, number, number], repeat: string) => {
  const [l, r] = bracketsAround({ x1: box[0] * L, y1: box[1] * L, x2: box[2] * L, y2: box[3] * L }, 'square');
  let made: Shape[] = [];
  doc.edit('Brackets', () => { made = [doc.addShape(l), doc.addShape({ ...r, repeat })]; });
  return made;
};

describe('Remove Hydrogens', () => {
  it('keeps a hydrogen that a free curved arrow starts from, on a short bond as on a long one', () => {
    /** The hydrogen that goes from a C–H bond of `long` bond lengths with an arrow starting `along` it. */
    const goes = (long: number, along: number) => {
      const { doc, ids } = drawing([[0, 0], [-1, 0], [0, long, 1]], [[0, 1], [0, 2]]);
      doc.edit('Arrow', () => { doc.addArrow({ tail: { x: 0, y: along * long * L }, head: { x: 40, y: 10 }, headStyle: 'full', tailStyle: 'none', sweep: 90 } as never); });
      return [...removableHydrogens(doc, doc.atoms.keys())].includes(ids[2]);
    };
    // (at the middle of the bond, held; at its carbon, not)
    expect([1, 0.5, 0.3].map((l) => goes(l, 0.45))).toEqual([false, false, false]);
    expect([1, 0.5, 0.2].map((l) => goes(l, 0))).toEqual([true, true, true]);
    // (nor on the far side of its carbon, a fifth of a bond length away)
    expect([1, 0.93, 0.5].map((l) => goes(l, -0.2 / l))).toEqual([true, true, true]);
  });
  it('keeps the hydrogen of a very long bond that an arrow starts from', () => {
    const { doc, ids } = drawing([[0, 0], [-1, 0], [0, 12, 1], [5, 0], [6, 0], [5, 1, 1]], [[0, 1], [0, 2], [3, 4], [3, 5]]);
    doc.edit('Arrow', () => { doc.addArrow({ tail: { x: 0, y: 7 * L }, head: { x: 40, y: 10 }, headStyle: 'full', tailStyle: 'none', sweep: 90 } as never); });
    const gone = [...removableHydrogens(doc, doc.atoms.keys())];
    expect([gone.includes(ids[2]), gone.includes(ids[5])]).toEqual([false, true]);
  });
});

describe('Check Structure', () => {
  const said = (doc: Doc, c: StructureChecks, id: number) => (c.forAtom(doc.atoms.get(id)!) ?? []).join(' ');
  const all = (doc: Doc) => { const c = new StructureChecks(doc); c.update(); return c; };
  it('finds a loose atom in a ring with a colored bond in a smaller one inside it', () => {
    const inside = (color?: string) => {
      // (cyclopropane drawn in the middle of a cyclooctane, and an oxygen in both)
      const { doc, ids } = drawing([...ring(8, 1.5), ...ring(3, 0.75), [0, 0, 8]], [...round(8), ...round(3, 8).map(([a, b], k): [number, number, number, string | undefined] => [a > 10 ? 8 : a, k === 2 ? 8 : b, 1, k === 0 ? color : undefined])]);
      return said(doc, all(doc), ids[11]);
    };
    expect(inside()).toMatch(/inside a ring/);
    expect(inside('#ff0000')).toMatch(/inside a ring/);
  });
  it('drops the note on an atom beside a loose one once a ring closes round that', () => {
    const { doc, ids } = drawing([...ring(8, 1.4), [0.3, 0, 8], [-0.2, 0], [-0.3, 4]], [...round(8).slice(0, 7), [9, 10]]);
    const c = all(doc);
    const fresh = () => said(doc, all(doc), ids[9]);
    expect(said(doc, c, ids[9])).toBe(fresh());
    expect(fresh()).not.toBe('');
    doc.edit('Close', () => { doc.addBond(ids[7], ids[0], 1); });
    c.update();
    expect(said(doc, c, ids[8])).toMatch(/inside a ring/);
    expect(said(doc, c, ids[9])).toBe(fresh());
  });
});

describe('repeat brackets', () => {
  it('drawn on another structure are no partner of a lone one', () => {
    // no source needed: which brackets make a pair is asked, no chemistry value
    const chain = (y: number) => Array.from({ length: 6 }, (_, k): [number, number] => [k, y + (k % 2) * 0.5]);
    const { doc } = drawing([...chain(0), ...chain(20)], [0, 1, 2, 3, 4, 6, 7, 8, 9, 10].map((k): [number, number] => [k, k + 1]));
    const [l, r] = bracketsAround({ x1: 1.5 * L, y1: -0.7 * L, x2: 3.5 * L, y2: 1.2 * L }, 'square'), far = bracketsAround({ x1: 1.5 * L, y1: 19.3 * L, x2: 3.5 * L, y2: 21.2 * L }, 'square')[1];
    let lone!: Shape;
    doc.edit('Bracket', () => { lone = doc.addShape({ ...l, repeat: 'n' }); });
    expect(unpairedRepeats(doc)).toHaveLength(1);
    doc.edit('Another', () => { doc.addShape(far); });
    expect(unpairedRepeats(doc).map((s) => s.id)).toEqual([lone.id]);
    expect(visibleRepeatGroups(doc)).toHaveLength(0);
    // (its own other half, put in, is its partner)
    doc.edit('Half', () => { doc.addShape(r); });
    expect(unpairedRepeats(doc)).toHaveLength(0);
    expect(visibleRepeatGroups(doc)[0].inner).toHaveLength(2);
  });
  it('of more units than one atom can hold give no formula', () => {
    const problem = (repeat: string, label?: string) => {
      const { doc, ids } = drawing([[0, 0, 6, label ? { label } : {}], [-1, 0], [1, 0]], [[0, 1], [0, 2]]);
      pair(doc, [0.5, -0.6, 1.5, 0.6], repeat);
      const groups = visibleRepeatGroups(doc);
      expect(groups[0].crossing).toHaveLength(1);
      // (as the Analysis panel asks: what is drawn out, and what of the rest can't be counted)
      return leftUnitsProblem(groups, expandNumbered(doc, ids, groups)?.left ?? groups, new Set(ids), true, doc);
    };
    for (const t of ['13', '1500', '2000']) expect(problem(t), t).toMatch(/more units on one atom than it can hold/);
    for (const t of ['n', '3', '4']) expect(problem(t), t).toBeNull();
    // (a label there, a dendrimer's core, may hold them)
    expect(problem('24', 'Core')).toBeNull();
  });
  it('labeled ‡, • or 2+ on their own leave an R-Group Table its formulas', () => {
    const row = (repeat: string) => {
      const { doc, ids } = drawing([[0, 0], [1, 0], [2, 0, 0, { label: 'R1' }]], [[0, 1], [1, 2]]);
      const [, r] = bracketsAround({ x1: -1 * L, y1: -L, x2: 1.5 * L, y2: L }, 'square');
      doc.edit('Bracket', () => { doc.addShape({ ...r, repeat }); });
      return rowMolfiles(doc, ids, ['R1'], [{ values: ['Me'] }])[0];
    };
    for (const t of ['‡', '•', '2+']) expect(row(t), t).not.toBeNull();
    // (how often a lone half labeled n repeats isn't known)
    expect(row('n')).toBeNull();
  });
});

describe('a resonance hint', () => {
  it('leaves a lone pair it drew that was dragged round its atom', () => {
    // acetate, with one C=O and one C–O−
    const { doc } = drawing([[0, 0], [0.87, 0.5], [0.87, 1.5, 8], [1.73, 0, 8, { charge: -1 }]], [[0, 1], [1, 2, 2], [1, 3]]);
    const r = resonanceOf(doc, doc.atoms.keys());
    if (typeof r === 'string') throw new Error(r);
    const flows = arrowsBetween(r.frame, r.list[0], r.list[1])!, pairs = () => [...doc.shapes.values()].filter((x) => x.symbol === 'LonePair');
    const first = drawHint(doc, flows, plainMeasure), s = doc.shapes.get(first.pairs[0].id)!, o = doc.atoms.get([...doc.atoms.keys()][3])!;
    // (a quarter turn round the oxygen, as dragging it does)
    const turn = (x: number, y: number) => ({ x: o.x - (y - o.y), y: o.y + (x - o.x) }), p = turn(s.x1, s.y1), q = turn(s.x2, s.y2);
    doc.edit('Drag', () => { doc.updateShape(s.id, { x1: p.x, y1: p.y, x2: q.x, y2: q.y }); });
    const second = drawHint(doc, flows, plainMeasure, [first]);
    expect(doc.shapes.has(s.id)).toBe(true);
    // (one left as it was drawn goes, as before)
    const other = drawing([[0, 0], [0.87, 0.5], [0.87, 1.5, 8], [1.73, 0, 8, { charge: -1 }]], [[0, 1], [1, 2, 2], [1, 3]]).doc;
    const one = drawHint(other, flows, plainMeasure);
    drawHint(other, flows, plainMeasure, [one]);
    expect([...other.shapes.values()].filter((x) => x.symbol === 'LonePair')).toHaveLength(1);
    expect(other.shapes.has(one.pairs[0].id)).toBe(false);
    // (an arrow moved to another place is left too)
    const moved = drawHint(other, flows, plainMeasure, [one]), a = other.arrows.get(moved.arrows[0].id)!;
    other.edit('Move', () => { other.updateArrow(a.id, { tail: { x: a.tail.x, y: a.tail.y + 9 }, head: { x: a.head.x, y: a.head.y + 9 } }); });
    drawHint(other, flows, plainMeasure, [moved]);
    expect(other.arrows.has(a.id)).toBe(true);
    expect([pairs().length, second.arrows.length]).toEqual([1 + second.pairs.length, first.arrows.length]);
  });
});

describe('a Smart Scheme', () => {
  it('sizes an arrowhead by the width of its own arrow once its head length is cleared', () => {
    const doc = new Doc(), m = plainMeasure(doc);
    doc.style.arrowWidth = 2;
    const [id, arrow] = doc.edit('Draw', () => {
      const [a, b] = [50, 175].map((x) => doc.addCaption({ x, y: 100, runs: [{ text: x === 50 ? 'Start' : 'End', size: 12 }], justify: 'center' }));
      const r = doc.addArrow({ tail: { x: 80, y: 100 }, head: { x: 145, y: 100 }, sweep: 0, headStyle: 'full', tailStyle: 'none', headType: 'solid', headLength: 6, headWidth: 1.5, line: 'solid', noGo: false, equilibrium: false, lineWidth: 0.6, step: { reactants: [`c${a.id}`], products: [`c${b.id}`], above: [], below: [], manual: true } });
      return [makeSmart(doc, m, { atoms: new Set(), bonds: new Set(), captions: new Set([a.id, b.id]), arrows: new Set([r.id]), shapes: new Set() }, { layout: 'line' })!, r.id];
    });
    doc.edit('Set', () => formatSmart(doc, m, id, { headLength: 15 }));
    doc.edit('Clear', () => formatSmart(doc, m, id, undefined));
    // (ten line widths, as a new arrow's: newArrowSizes)
    expect(doc.arrows.get(arrow)!.headLength).toBeCloseTo(6, 6);
    // (a scheme's own width sets no head, as the window shows it: formatDefaults)
    doc.edit('Set', () => formatSmart(doc, m, id, { arrowWidth: 3, headLength: 15 }));
    doc.edit('Clear', () => formatSmart(doc, m, id, { arrowWidth: 3 }));
    expect(doc.arrows.get(arrow)!.headLength).toBeCloseTo(formatDefaults(doc).headLength!, 6);
  });
});

describe('large drawings', () => {
  const quick = (f: () => void) => { const t = performance.now(); f(); return performance.now() - t; };
  it('are read the same, and quickly', () => {
    // no source needed: times, and counts of what was drawn
    // (4,000 free curved arrows beside one very long C–H bond)
    const { doc, ids } = drawing([[0, 0], [0, 200, 1]], [[0, 1]]);
    const rows = drawing(Array.from({ length: 4000 }, (_, k): [number, number] => [(k % 80) * 2, 3 + Math.floor(k / 80) * 2]), [], doc);
    doc.edit('Arrows', () => { for (const id of rows.ids) { const a = doc.atoms.get(id)!; doc.addArrow({ tail: { x: a.x, y: a.y }, head: { x: a.x + 9, y: a.y }, headStyle: 'full', tailStyle: 'none', sweep: 90 } as never); } });
    expect(quick(() => removableHydrogens(doc, ids))).toBeLessThan(3000);
    // (200 pairs of brackets with 200 loose ones)
    const many = new Doc();
    for (let k = 0; k < 200; k++) pair(many, [(k % 20) * 5, Math.floor(k / 20) * 4, (k % 20) * 5 + 2, Math.floor(k / 20) * 4 + 2], '');
    many.edit('Loose', () => { for (let k = 0; k < 200; k++) many.addShape({ ...bracketsAround({ x1: (k % 20) * 72, y1: 900 + Math.floor(k / 20) * 60, x2: (k % 20) * 72 + 20, y2: 930 + Math.floor(k / 20) * 60 }, 'square')[0] }); });
    let got = 0;
    expect(quick(() => { got = bracketRegions(many).length; })).toBeLessThan(700);
    expect(got).toBe(200);
  });
  it('give each polymer the molfiles it has on a page of its own', () => {
    const chain = (doc: Doc, y: number) => {
      const got = drawing(Array.from({ length: 6 }, (_, k): [number, number, number] => [k, y + (k % 2) * 0.5, k === 3 ? 8 : 6]), [0, 1, 2, 3, 4].map((k): [number, number] => [k, k + 1]), doc);
      pair(doc, [1.5, y - 0.7, 3.5, y + 1.2], 'n');
      return got.ids;
    };
    const plain = (m: string) => m.split('\n').slice(4).join('\n');
    const one = new Doc(), form = polymerForm(one, chain(one, 0))!;
    const page = new Doc(), all = [0, 5, 10, 15, 20].map((y) => chain(page, y));
    for (const [k, ids] of all.entries()) {
      const f = polymerForm(page, ids)!;
      if (k === 0) expect([...f.units, f.ends].map(plain)).toEqual([...form.units, form.ends].map(plain));
      expect(f.units[0].match(/ [CO] /g), String(k)).toHaveLength(2);
      expect([f.units.length, f.groups]).toEqual([form.units.length, form.groups]);
    }
  });
  it('keep the stereo groups of two polymers apart in their units, one by its flag', () => {
    // no source needed: which atoms are in one group is asked, no chemistry value
    const doc = new Doc(), chain = (y: number) => {
      const got = drawing([[0, y], [1, y + 0.5], [2, y, 6], [3, y + 0.5], [4, y], [2, y - 1, 9]], [[0, 1], [1, 2], [2, 3], [3, 4]], doc);
      doc.edit('Wedge', () => { doc.addBond(got.ids[2], got.ids[5], 1, 'wedge'); });
      pair(doc, [1.5, y - 1.4, 3.5, y + 1.2], 'n');
      return got.ids;
    };
    const a = chain(0), b = chain(10);
    doc.edit('Groups', () => { doc.updateAtom(a[2], { enhStereo: { type: 'and', group: 1 } }); addChiralFlag(doc, b, 'Racemic' as never); });
    const group = (ids: number[]) => /STERAC(\d+)/.exec(polymerForm(doc, ids)!.units[0])?.[1];
    expect(group(a)).toBeTruthy();
    expect(group(b)).toBeTruthy();
    expect(group(b)).not.toBe(group(a));
  });
  it('stick each charge sign of a file to its atom, but not a spare one', () => {
    const { doc, ids } = drawing([[0, 0, 7, { charge: 1, hideCharge: true }], [9, 0, 7, { charge: 1, hideCharge: true }]], []);
    const signs: number[] = [];
    doc.edit('Signs', () => { for (const x of [0, 9 * L, 9 * L + 2]) signs.push(doc.addShape({ kind: 'symbol', symbol: 'CirclePlus', x1: x + 5, y1: -8, x2: x + 9, y2: -4 } as never).id); });
    for (const s of doc.shapes.values()) s.pin = undefined;
    pinSymbols(doc);
    expect(signs.map((id) => doc.shapes.get(id)!.pin?.ref[0])).toEqual([ids[0], ids[1], undefined]);
  });
});
