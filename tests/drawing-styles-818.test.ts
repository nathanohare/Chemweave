// A new drawing style for new work only (Drawing Style ▸ "Keep their formatting"): what is drawn
// already keeps its look, its wedges' width, hash spacing and label font too, not only its line
// width and label size (batch 818). (Plumbing test: the style numbers are invented.)

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { applyStyle } from '../src/drawing-styles';
import { ACS_1996, bondWidths, type DocStyle } from '../src/style';
import { labelLookOf } from '../src/editor/label-font';

const NEXT: DocStyle = { ...ACS_1996, name: 'Other', lineWidth: 1, boldWidth: 4, hashSpacing: 3.5, marginWidth: 2.5, bondLength: 20, labelSize: 12, labelFont: 'Times New Roman' };

describe('a new style for new work only', () => {
  it('keeps a wedge’s width, the hash spacing and the label font of what is there', () => {
    const d = new Doc();
    d.style = { ...ACS_1996 };
    const { n, wedge, hash } = d.edit('make', () => {
      const c = d.addAtom(0, 0, 6), n = d.addAtom(14.4, 0, 7), o = d.addAtom(-7, 12, 8);
      return { n: n.id, wedge: d.addBond(c.id, n.id, 1, 'wedge').id, hash: d.addBond(c.id, o.id, 1, 'hashWedge').id };
    });
    const before = [wedge, hash].map((id) => bondWidths(d.style, d.bonds.get(id)!));
    d.edit('style', () => applyStyle(d, NEXT, 'new-only'));
    expect(d.style.name).toBe('Other');
    [wedge, hash].forEach((id, i) => {
      const now = bondWidths(d.style, d.bonds.get(id)!);
      for (const k of ['lineWidth', 'boldWidth', 'hashSpacing', 'marginWidth', 'bondLength'] as const) expect(now[k], k).toBeCloseTo(before[i][k], 6);
    });
    expect(labelLookOf(d, [d.atoms.get(n)!]).font).toBe(ACS_1996.labelFont);
    // and undone in one step
    d.undo();
    expect(d.bonds.get(wedge)!.boldWidth).toBeUndefined();
    expect(d.atoms.get(n)!.font).toBeUndefined();
  });
});
