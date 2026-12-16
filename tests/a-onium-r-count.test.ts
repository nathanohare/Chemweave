// Follow-up to coordinators #1242 ([C] batch 39, outside review on #321): a label with no bond builds as
// many R groups as it shows. Chemistry: a phosphonium P⁺ carries four groups, a phosphine P three, an
// amine N three (Clayden, Organic Chemistry, 2nd ed., ch. 8 and 27).
import { describe, expect, it } from 'vitest';
import { labelGraph } from '../src/chem/labels';
import { rNumberDigits } from '../src/chem/r-numbers';
import { rGroupsOf } from '../src/chem/rgroup';
import { Doc } from '../src/model';

const rGroups = (label: string): number => labelGraph(label, 0)!.atoms.filter((a) => a.generic).length;

describe('R groups after a named group on an atom, in a label with no bond', () => {
  it('builds three R groups for PhPR3+ and PPhR3+, a phosphonium', () => {
    expect(rNumberDigits('PhPR3+')).toEqual([]);
    expect(rGroups('PhPR3+')).toBe(3);
    expect(rGroups('PPhR3+')).toBe(3);
  });

  it('builds two R groups for PhPR2, MePhPR2+ and NMeR2', () => {
    expect(rGroups('PhPR2')).toBe(2);
    expect(rGroups('MePhPR2+')).toBe(2);
    expect(rGroups('NMeR2')).toBe(2);
  });

  it('builds two R groups for NHPhR2+ and NHMeR2+, an ammonium with its H written first', () => {
    expect(rGroups('NHPhR2+')).toBe(2);
    expect(rGroups('NHMeR2+')).toBe(2);
  });

  it('lists the R of NMeR2 in the R-group table as one group R, counted twice, not R²', () => {
    const doc = new Doc();
    let id = 0;
    doc.edit('d', () => { id = doc.addAtom(0, 0, 7, { label: 'NMeR2' }).id; });
    expect(rGroupsOf(doc, [id], true).map((g) => g.label)).toEqual(['R']);
  });

  it('still reads a numbered R after a group as one R: PhPR3 and CH2PhR2 (shown R³, R²)', () => {
    expect(rNumberDigits('PhPR3')).toEqual([4]);
    expect(rGroups('PhPR3')).toBe(1);
    expect(rGroups('CH2PhR2')).toBe(1);
  });

  it('reads R2 and R3 as numbered when counting them would put too many bonds on the atom (outside review of PR #1205)', () => {
    // (a neutral amine N or phosphine P makes three bonds, a silane Si four, one of them to the drawing)
    expect(rNumberDigits('NHMeR2')).toEqual([5]);
    expect(rGroups('NHMeR2')).toBe(1);
    expect(rGroups('PPhR3')).toBe(1);
    expect(rGroups('SiMeR3')).toBe(1);
    expect(rGroups('SiMe2R3')).toBe(1);
    expect(rGroups('SiMeR2')).toBe(2);
    // (the H written first, HNMeR2, and an amide's N written without brackets, CONMeR2, as C(O)NMeR2)
    expect(rGroups('HNMeR2')).toBe(1);
    expect(rGroups('CONMeR2')).toBe(1);
    expect(rGroups('HNMeR2+')).toBe(2);
  });
});

