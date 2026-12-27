// What a pasted peak report of a drawing in a box is kept with (coordinators #2582).
import { describe, expect, it } from 'vitest';
import { BoxOwners } from '../src/ui/box-owners';

describe('a structure drawn in a box', () => {
  it('drawn in a box is kept with its cell or figure', () => {
    const owners = new BoxOwners(), tab = {}, c1 = {}, c2 = {}, drawn = {};
    const b3 = owners.open(tab, 'Structure in B3', c1);
    expect([owners.open(tab, 'Structure in B3', c2) === b3, owners.open(tab, 'Structure in B4', c1) === b3, owners.open({}, 'Structure in B3', c1) === b3]).toEqual([true, false, false]);
    // (figures share a title)
    const f1 = owners.open(tab, 'Figure', c1);
    expect([owners.open(tab, 'Figure', c1) === f1, owners.open(tab, 'Figure', c2) === f1]).toEqual([true, false]);
    owners.keep(f1, drawn);
    expect(owners.open(tab, 'Figure', drawn)).toBe(f1);
  });
});
