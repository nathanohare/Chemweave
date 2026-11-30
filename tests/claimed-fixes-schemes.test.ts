// @vitest-environment jsdom
//
// Claimed scheme fixes (workstream W3): Arrange Scheme keeps each step's own starting materials
// and products (a co-reactant of a later step is not an earlier step's product), lays arrows
// straight without an old Bézier curve, and a snake's next row clears the conditions under the
// row above; Clean Up Reaction leaves curved arrows to Arrange Scheme and keeps the + signs of
// each side on that side.

import { describe, expect, it } from 'vitest';
import { Doc, type Arrow } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { applyArrange, planArrange, type Scope } from '../src/chem/scheme-arrange';
import { applySchemePlan, planCleanUp } from '../src/chem/scheme-layout';
import { parseRxn, reactionCxLeftOut, rxnBlock } from '../src/chem/reaction-io';
import { formatPrefs } from '../src/chem/smart-format';

const all = (): Scope => ({ atoms: new Set(), captions: new Set(), shapes: new Set(), arrows: new Set() });
function bond(doc: Doc, x: number, y: number): number {
  const a = doc.addAtom(x - 6, y), b = doc.addAtom(x + 6, y);
  doc.addBond(a.id, b.id);
  return a.id;
}
function arrow(doc: Doc, x1: number, y1: number, x2: number, y2: number, extra: Partial<Arrow> = {}) {
  return doc.addArrow({ tail: { x: x1, y: y1 }, head: { x: x2, y: y2 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 2, ...extra }).id;
}
function caption(doc: Doc, text: string, x: number, y: number): number {
  return doc.addCaption({ x, y, runs: [{ text }], justify: 'left' }).id;
}

describe('Arrange Scheme', () => {
  it('A → B, then B + C → D: C is the second step\'s starting material, not the first step\'s product', () => {
    const doc = new Doc();
    const { a, b, c, d, r1, r2 } = doc.edit('build', () => {
      const a = bond(doc, 0, 0), b = bond(doc, 80, 0);
      const plus = caption(doc, '+', 100, -4);
      const c = bond(doc, 120, 0), d = bond(doc, 200, 0);
      const r1 = arrow(doc, 12, 0, 68, 0, { step: { reactants: [`a${0}`], products: [], above: [], below: [] } });
      const r2 = arrow(doc, 132, 0, 188, 0);
      doc.updateArrow(r1, { step: { reactants: [`a${a}`], products: [`a${b}`], above: [], below: [], manual: true } });
      doc.updateArrow(r2, { step: { reactants: [`a${b}`, `a${c}`], products: [`a${d}`], above: [], below: [], plusses: [`c${plus}`], manual: true } });
      return { a, b, c, d, r1, r2 };
    });
    const m = plainMeasure(doc);
    applyArrange(doc, m, planArrange(doc, m, all(), { kind: 'line' })!);
    expect(doc.arrows.get(r1)!.step!.reactants).toEqual([`a${a}`]);
    expect(doc.arrows.get(r1)!.step!.products).toEqual([`a${b}`]);
    expect([...doc.arrows.get(r2)!.step!.reactants].sort()).toEqual([`a${b}`, `a${c}`].sort());
    expect(doc.arrows.get(r2)!.step!.products).toEqual([`a${d}`]);
  });

  it('lays an arrow drawn as a Bézier curve straight, without its old curve', () => {
    const doc = new Doc();
    const r = doc.edit('build', () => {
      bond(doc, 0, 0); bond(doc, 80, 0); bond(doc, 160, 0);
      arrow(doc, 12, 0, 68, 0);
      return arrow(doc, 92, 0, 148, 0, { bez: [{ x: 0.3, y: 0.3 }, { x: 0.7, y: -0.3 }] });
    });
    // (a Bézier arrow is a reaction step when it has roles)
    const m = plainMeasure(doc);
    doc.edit('roles', () => doc.updateArrow(r, { step: { reactants: [`a${[...doc.atoms.keys()][2]}`], products: [`a${[...doc.atoms.keys()][4]}`], above: [], below: [], manual: true } }));
    applyArrange(doc, m, planArrange(doc, m, all(), { kind: 'line' })!);
    const after = doc.arrows.get(r)!;
    expect(after.sweep).toBe(0);
    expect(after.bez?.length ?? 0).toBe(0);
  });

  it('a snake\'s next row starts below the conditions under the row above', () => {
    const doc = new Doc();
    const tall: number[] = [];
    doc.edit('build', () => {
      for (let i = 0; i < 5; i++) bond(doc, i * 80, 0);
      for (let i = 0; i < 4; i++) {
        arrow(doc, i * 80 + 12, 0, i * 80 + 68, 0);
        // eight lines of conditions under each arrow
        for (let k = 0; k < 8; k++) tall.push(caption(doc, 'cond', i * 80 + 30, 8 + 12 * k));
      }
    });
    const m = plainMeasure(doc);
    applyArrange(doc, m, planArrange(doc, m, all(), { kind: 'snake', perRow: 2 })!);
    // the conditions under the first row's first arrow, and the structures of the second row
    const caps = tall.slice(0, 8).map((id) => m.captionBox(doc.captions.get(id)!));
    const low = Math.max(...caps.map((b) => b.y2));
    const atomsY = [...doc.atoms.values()].map((a) => a.y).sort((p, q) => p - q);
    const rowOne = atomsY[0];
    const second = atomsY.filter((y) => y > rowOne + 1);
    expect(second.length).toBeGreaterThan(0);
    expect(Math.min(...second)).toBeGreaterThan(low);
  });
});

describe('Smart Scheme format', () => {
  it('its text gap is the gap below the arrows too, over a drawing style\'s own gap below', () => {
    const doc = new Doc();
    doc.style.scheme = { textGap: 4, textGapBelow: 20 };
    expect(formatPrefs(doc, { textGap: 6 })).toMatchObject({ textGap: 6, textGapBelow: 6 });
  });
});

describe('reactions as text', () => {
  // RXN (V2000): a counts line of reactants, products and agents, then a $MOL block each (BIOVIA
  // CTfile Formats, 2020); methane as a placeholder species
  const MOL = 'methane\n  test\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\nM  END';
  it('a truncated RXN file that names an agent it doesn\'t have is not read as a smaller reaction', () => {
    const whole = rxnBlock({ reactants: [MOL], products: [MOL], agents: [MOL] });
    expect(parseRxn(whole)!.agents.length).toBe(1);
    const cut = whole.slice(0, whole.lastIndexOf('$MOL'));
    expect(parseRxn(cut)).toBeNull();
  });
  it('names the CXSMILES extras a pasted reaction leaves out (ChemAxon Extended SMILES: &1 and/or groups)', () => {
    expect(reactionCxLeftOut('C[C@H](N)C(=O)O>>C[C@H](N)C(=O)OC |&1:1,o1:9|')).toEqual(['enhanced stereo (and/or groups)']);
    expect(reactionCxLeftOut('CCO>>CC=O')).toEqual([]);
    expect(reactionCxLeftOut('CCO>>CC=O |$R1;;;$|')).toEqual(['other CXSMILES extras']);
  });
});

describe('Clean Up Reaction', () => {
  it('leaves a Bézier-curved step arrow to Arrange Scheme, as it does an arc', () => {
    const doc = new Doc();
    const r = doc.edit('build', () => {
      const a = bond(doc, 0, 0), b = bond(doc, 80, 0);
      return arrow(doc, 12, 0, 68, 0, { bez: [{ x: 0.3, y: 0.3 }, { x: 0.7, y: -0.3 }], step: { reactants: [`a${a}`], products: [`a${b}`], above: [], below: [] } });
    });
    const before = JSON.stringify(doc.arrows.get(r));
    const m = plainMeasure(doc);
    const plan = planCleanUp(doc, m);
    if (plan) applySchemePlan(doc, m, plan);
    expect(JSON.stringify(doc.arrows.get(r))).toBe(before);
  });

  it('a product-side + sign is not moved over to the starting materials', () => {
    const doc = new Doc();
    const { r, pPlus } = doc.edit('build', () => {
      const a = bond(doc, 0, 0), b = bond(doc, 30, 0);
      const c = bond(doc, 120, 0), d = bond(doc, 160, 0);
      const pPlus = caption(doc, '+', 138, -4);
      const r = arrow(doc, 50, 0, 100, 0);
      doc.updateArrow(r, { step: { reactants: [`a${a}`, `a${b}`], products: [`a${c}`, `a${d}`], above: [], below: [], plusses: [`c${pPlus}`], manual: true } });
      return { r, pPlus };
    });
    const m = plainMeasure(doc);
    applySchemePlan(doc, m, planCleanUp(doc, m)!);
    const arrowX = doc.arrows.get(r)!.head.x;
    const plusBox = m.captionBox(doc.captions.get(pPlus)!);
    // the product-side + stays after the arrow; the starting materials get a + of their own
    expect(plusBox.x1).toBeGreaterThan(arrowX);
    const before = [...doc.captions.values()].filter((c) => c.runs[0].text === '+' && m.captionBox(c).x2 < doc.arrows.get(r)!.tail.x);
    expect(before.length).toBe(1);
  });
});
