// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest';
import { toMolfile } from '../src/chem/molfile';
import { Doc } from '../src/model';

describe('toMolfile in a large drawing', () => {
  // (one structure is written for each molecule of a drawing, so a look through the whole drawing
  // for each made 5,000 molecules take over 30 seconds)
  it('looks through the atoms it was given, not every bond of the drawing', () => {
    const doc = new Doc();
    const a = doc.addAtom(0, 0), b = doc.addAtom(14.4, 0, 8);
    doc.addBond(a.id, b.id);
    for (let i = 1; i <= 100; i++) doc.addBond(doc.addAtom(0, i * 40).id, doc.addAtom(14.4, i * 40).id);
    const all = vi.spyOn(doc.bonds, 'values');
    expect(toMolfile(doc, [a.id, b.id]).molblock).toContain('M  END');
    expect(all).not.toHaveBeenCalled();
  });
});
