// @vitest-environment jsdom
//
// The bonds drawn to a later atom of a label (coordinators #2515). Drawings are made here.

import { describe, expect, it, vi } from 'vitest';
import { Doc, joinValence } from '../src/model';
import { takesBonds } from '../src/chem/aromatic';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
const L = new Doc().style.bondLength;

// (carbon makes four bonds)
describe('the room of a later atom of a label', () => {
  it('is for all the bonds drawn to it together', () => {
    const doc = new Doc();
    const [a, two] = doc.edit('b', () => {
      const l = doc.addAtom(0, 0, 6, { label: 'SCH' }), x = doc.addAtom(L, 0, 6), y = doc.addAtom(0, L, 6), w = doc.addAtom(-L, 0, 6);
      doc.addBond(l.id, x.id, 1, 'solid', { beginAttach: 2 });
      const q = doc.addBond(l.id, y.id, 1, 'solid', { beginAttach: 2 })!;
      doc.addBond(l.id, w.id, 1);
      return [l, q] as const;
    });
    expect(takesBonds(a, 3, doc)).toBe(true);
    // (its H, the S and two bonds: a double one would be a fifth)
    expect(takesBonds(a, 4, doc, (b) => (b.id === two.id ? 2 : joinValence(b)))).toBe(false);
  });
  it('is asked of the atom the bond is drawn to, which a double one may not move away from', () => {
    for (const [text, at] of [['SCH2', 1], ['SCH2CH2', 4]] as const) {
      const doc = new Doc();
      const [a, two] = doc.edit('b', () => {
        const l = doc.addAtom(0, 0, 6, { label: text }), q = doc.addBond(l.id, doc.addAtom(L, 0, 6).id, 1, 'solid', { beginAttach: at })!;
        doc.addBond(l.id, doc.addAtom(-L, 0, 6).id, 1);
        return [l, q] as const;
      });
      expect(takesBonds(a, 2, doc, joinValence), text).toBe(true);
      expect(takesBonds(a, 3, doc, (b) => (b.id === two.id ? 2 : joinValence(b))), text).toBe(false);
    }
  });
});
