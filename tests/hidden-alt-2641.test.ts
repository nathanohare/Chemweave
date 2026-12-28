// @vitest-environment jsdom
//
// What is hidden in PowerPoint's or Word's Selection Pane is not told: not in alt text written to the file, not by the
// command line's describe.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { describe as account } from '../src/cli/ops';
import { bracketsAround } from '../src/objects';
import { repeatGroups } from '../src/chem/polymer';

describe('a hidden repeat bracket', () => {
  it('does not expand the structure it is round', async () => {
    // n-butane drawn with a hidden repeat unit (PubChem CID 7843, C4H10)
    const doc = new Doc();
    doc.edit('Draw', () => {
      const at = [0, 1, 2, 3].map((i) => doc.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100));
      for (let i = 0; i < 3; i++) doc.addBond(at[i].id, at[i + 1].id, 1);
      const [l, r] = bracketsAround({ x1: 318, y1: 84, x2: 343, y2: 108 }, 'square');
      doc.addShape({ ...l, hidden: true });
      doc.addShape({ ...r, repeat: '3', hidden: true });
    });
    const got = await account({ name: 'x', doc });
    expect(got.structures.map((s) => s.formula)).toEqual(['C4H10']);
  });
});

describe('a hidden bracket with no label', () => {
  it('does not pair with a shown repeat bracket, in any export of the structure', () => {
    // n-hexane drawn with a hidden bracket inside a repeat bracket (PubChem CID 8058, C6H14)
    const doc = new Doc();
    doc.edit('Draw', () => {
      const at = [0, 1, 2, 3, 4, 5].map((i) => doc.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100));
      for (let i = 0; i < 5; i++) doc.addBond(at[i].id, at[i + 1].id, 1);
      const [l, r] = bracketsAround({ x1: 330.5, y1: 84, x2: 355.5, y2: 108 }, 'square');
      doc.addShape({ ...l, hidden: true });
      doc.addShape({ ...r, repeat: '3', hidden: true });
    });
    expect(repeatGroups(doc)).toEqual([]);
  });
});
