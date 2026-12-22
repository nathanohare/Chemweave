// @vitest-environment jsdom
//
// The Style panel (batch 818).
//   H-Dot / H-Dash is offered only on a fusion carbon that has a hydrogen. Naphthalene, C10H8, has
//   its eight hydrogens on C1–C8 and none on the fusion carbons C4a and C8a; decalin, C10H18, has
//   one on each fusion carbon (any organic chemistry textbook, e.g. Clayden, Greeves and Warren,
//   Organic Chemistry, 2nd ed., ch. 7 and 16).

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { StylePanel } from '../src/ui/style-panel';
import type { Selection } from '../src/editor/editor';

const sel = (atoms: Iterable<number>, bonds: Iterable<number> = []): Selection => ({ atoms: new Set(atoms), bonds: new Set(bonds), captions: new Set(), arrows: new Set(), shapes: new Set() }) as Selection;
function panel(doc: Doc, atoms: Iterable<number>, bonds: Iterable<number> = []) {
  const section = document.createElement('section'), body = document.createElement('div');
  section.append(Object.assign(document.createElement('h2'), { textContent: 'Style' }));
  document.body.replaceChildren(section, body);
  const ids = [...atoms], bs = [...bonds];
  const p = new StylePanel(section, body, doc, () => sel(ids, bs), () => p.refresh());
  p.refresh(true);
  return { p, body };
}
const rowNames = (body: HTMLElement) => [...body.querySelectorAll('.style-row')].map((r) => r.firstElementChild?.firstChild?.textContent);

/** Two fused six-membered rings; `doubles` lists the double bonds by the numbers C1…C8, 9 = C4a, 10 = C8a. Returns the doc and C4a's id. */
function fused(doubles: [number, number][]): { doc: Doc; c4a: number } {
  const doc = new Doc();
  const L = 30, h = (L * Math.sqrt(3)) / 2;
  // C8a (0, -L/2), C4a (0, L/2); right ring C1…C4, left ring C5…C8
  const at: Record<number, [number, number]> = {
    10: [0, -L / 2], 9: [0, L / 2],
    1: [h, -L], 2: [2 * h, -L / 2], 3: [2 * h, L / 2], 4: [h, L],
    5: [-h, L], 6: [-2 * h, L / 2], 7: [-2 * h, -L / 2], 8: [-h, -L],
  };
  const ring: [number, number][] = [[10, 1], [1, 2], [2, 3], [3, 4], [4, 9], [9, 10], [9, 5], [5, 6], [6, 7], [7, 8], [8, 10]];
  const id = new Map<number, number>();
  doc.edit('make', () => {
    for (const [k, [x, y]] of Object.entries(at)) id.set(Number(k), doc.addAtom(x, y, 6).id);
    for (const [a, b] of ring) {
      const dbl = doubles.some(([p, q]) => (p === a && q === b) || (p === b && q === a));
      doc.addBond(id.get(a)!, id.get(b)!, dbl ? 2 : 1);
    }
  });
  return { doc, c4a: id.get(9)! };
}

describe('H-Dot / H-Dash', () => {
  it('is offered on decalin’s fusion carbon, which has a hydrogen', () => {
    const { doc, c4a } = fused([]);
    expect(rowNames(panel(doc, [c4a]).body)).toContain('H-Dot / H-Dash');
  });
  it('is not offered on a Kekulé naphthalene’s C4a, which has none', () => {
    // C1=C2, C3=C4, C4a=C8a, C5=C6, C7=C8
    const { doc, c4a } = fused([[1, 2], [3, 4], [9, 10], [5, 6], [7, 8]]);
    expect(rowNames(panel(doc, [c4a]).body)).not.toContain('H-Dot / H-Dash');
    // nor when C4a's double bond goes into the left ring: C4a=C5, C6=C7, C8=C8a, C1=C2, C3=C4
    const other = fused([[9, 5], [6, 7], [8, 10], [1, 2], [3, 4]]);
    expect(rowNames(panel(other.doc, [other.c4a]).body)).not.toContain('H-Dot / H-Dash');
  });
  it('still shows on an atom that has one already, so it can be set back to None', () => {
    const { doc, c4a } = fused([[1, 2], [3, 4], [9, 10], [5, 6], [7, 8]]);
    doc.edit('dot', () => doc.updateAtom(c4a, { hDot: 'dot' }));
    expect(rowNames(panel(doc, [c4a]).body)).toContain('H-Dot / H-Dash');
  });
});

describe('Order on a dative bond', () => {
  const pick = (body: HTMLElement, name: string, value: string) => {
    const s = [...body.querySelectorAll('.style-row')].find((r) => r.firstElementChild?.firstChild?.textContent === name)!.querySelector('select')!;
    s.value = value;
    s.dispatchEvent(new Event('change', { bubbles: true }));
  };
  it('makes it an ordinary bond of the order chosen, in one step of Undo', () => {
    const doc = new Doc();
    const { a, b, bond } = doc.edit('make', () => {
      const a = doc.addAtom(0, 0, 6), b = doc.addAtom(30, 0, 6);
      return { a: a.id, b: b.id, bond: doc.addBond(a.id, b.id, 1, 'dative').id };
    });
    const { body } = panel(doc, [], [bond]);
    pick(body, 'Order', '2');
    expect(doc.bonds.get(bond)).toMatchObject({ order: 2, display: 'solid' });
    // now a C=C double bond: two hydrogens on each carbon, as ethene, C2H4 (Clayden, ch. 4)
    expect(doc.valenceSum(a)).toBe(2);
    expect(doc.valenceSum(b)).toBe(2);
    doc.undo();
    expect(doc.bonds.get(bond)).toMatchObject({ order: 1, display: 'dative' });
  });
  it('keeps the dashes of a partial bond as they are', () => {
    const doc = new Doc();
    const bond = doc.edit('make', () => doc.addBond(doc.addAtom(0, 0, 6).id, doc.addAtom(30, 0, 6).id, 1, 'dative').id);
    pick(panel(doc, [], [bond]).body, 'Order', '0.5');
    expect(doc.bonds.get(bond)).toMatchObject({ order: 0.5, display: 'dative' });
  });
});
