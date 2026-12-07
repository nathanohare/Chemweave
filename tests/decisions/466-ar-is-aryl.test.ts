// Decision (coordinators #466; enforced in code by #1028): a typed "Ar" on an atom is a generic aryl
// group, never argon. A structure with Ar stands for many compounds, so it has no formula or weight
// of its own, like R1 (see 656-r-groups-no-mass.test.ts).
import { describe, expect, it } from 'vitest';
import { Doc } from '../../src/model';
import { anyGroupNames } from '../../src/chem/labels';
import { genericNamesOf } from '../../src/chem/markush';

describe('decision: Ar is a generic aryl, not argon (coordinators #466)', () => {
  it('a label of Ar, or OAr, counts as a generic group', () => {
    expect(anyGroupNames({ label: 'Ar' })).toEqual(['Ar']);
    expect(anyGroupNames({ label: 'OAr' })).toEqual(['Ar']);
  });

  it('a structure with an Ar atom is generic', () => {
    const doc = new Doc();
    const ids = doc.edit('build', () => {
      const a = doc.addAtom(0, 0, 6), b = doc.addAtom(20, 0, 6, { label: 'Ar' } as never);
      doc.addBond(a.id, b.id, 1);
      return [a.id, b.id];
    });
    expect(genericNamesOf(doc, ids)).toEqual(['Ar']);
  });
});
