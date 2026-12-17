// @vitest-environment jsdom
//
// A structure held by a diagram's item is sized and centered by its box with its labels as they are
// laid out, not by its atoms' centres alone (a lone labelled atom had no size at all). Only the
// drawing's own geometry is checked (no chemistry values).
import { describe, it, expect } from 'vitest';
import { Doc, type Contents } from '../src/model';
import { newDiagram, renderDiagramDoc } from '../src/design/diagrams';
import { selectionBox } from '../src/editor/arrange';
import { plainMeasure } from '../src/chem/reaction';

/** A methoxy group drawn as one oxygen labelled OMe (no bonds): all its size is its label's. */
function methoxy(): Contents {
  const d = new Doc();
  d.edit('Draw', () => { d.addAtom(0, 0, 8).label = 'OMe'; });
  return d.contents();
}

describe('a structure in a diagram item', () => {
  it('is sized and centered by its label as laid out', () => {
    const doc = renderDiagramDoc(newDiagram('process', 'First\nSecond'), { 1: methoxy() });
    const frame = [...doc.shapes.values()].find((s) => s.diagram)!;
    const atoms = new Set([...doc.atoms.keys()]);
    expect(atoms.size).toBe(1);
    const b = selectionBox(doc, { atoms, bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() }, plainMeasure(doc))!;
    const margin = 0.15 * doc.style.bondLength;
    // (OMe reads to the right of its oxygen: its label's middle is not the atom)
    const a = [...doc.atoms.values()][0];
    expect((b.x1 + b.x2) / 2 - a.x).toBeGreaterThan(2);
    // sized round the label, with the margin round it (to 0.01 pt, as figs are kept)
    expect(b.x2 - b.x1).toBeGreaterThan(10);
    expect(frame.diagram!.figs!['1'].w).toBeCloseTo(b.x2 - b.x1 + 2 * margin, 1);
    expect(frame.diagram!.figs!['1'].h).toBeCloseTo(b.y2 - b.y1 + 2 * margin, 1);
    // centered across its item (the first step's box): the label's middle, not the oxygen, is in its middle
    const item = [...doc.shapes.values()].find((s) => s.geo === 'roundRect' && s.x1 <= a.x && a.x <= s.x2)!;
    expect((b.x1 + b.x2) / 2).toBeCloseTo((item.x1 + item.x2) / 2, 1);
  });
});
