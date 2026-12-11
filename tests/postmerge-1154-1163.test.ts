// The findings of the outside rechecks after #1154 and #1163 merged into staging: a ring segment
// with a huge angle, and a contracted counterion's charge in a grouped salt.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';

describe('Ring segment ▸ a damaged angle', () => {
  it('a start angle too big to step by a quarter turn opens at once, not looping forever', async () => {
    const { sectorBox, sectorDef, sectorId } = await import('../src/design/geo');
    const def = sectorDef(sectorId(1e19, 1e19 + 90, 0.5));
    expect(def).toBeTruthy();
    const b = sectorBox(1e19, 1e19 + 1, 0.5);
    for (const v of [b.x1, b.y1, b.x2, b.y2]) expect(Number.isFinite(v)).toBe(true);
    // (a plain segment still bulges at each quarter turn it crosses: 0° to 180° reaches the bottom, y = 1)
    expect(sectorBox(0, Math.PI, 0).y2).toBeCloseTo(1);
  });
});

describe('Salts ▸ a contracted counterion grouped with its cation', () => {
  it('counts the charge its group holds, so the tetrafluoroborate stays in the salt', async () => {
    const { groupedIonFragments } = await import('../src/chem/species');
    // sodium tetrafluoroborate, Na+ BF4− (Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed.,
    // boron: tetrafluoroborate salts), the BF4 contracted with its charge in the group, as Contract Label and a CDXML read keep it
    const doc = new Doc();
    let na = 0, bf4 = 0;
    doc.edit('d', () => {
      na = doc.addAtom(0, 0, 11, { charge: 1, grp: 1 } as never).id;
      bf4 = doc.addAtom(60, 0, 5, { label: 'BF4', group: '[B-](F)(F)(F)F', grp: 1 } as never).id;
    });
    const out = groupedIonFragments(doc, doc.fragmentOf(na));
    expect(out.map((f) => [...f])).toEqual([[bf4]]);
  });
});
