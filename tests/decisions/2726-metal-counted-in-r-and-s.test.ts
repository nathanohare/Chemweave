// Decision (coordinators #2726, maintainer 2026-12-29): R and S at a phosphorus or sulfur bonded to a
// metal count the metal as one of the four groups, unless Settings says otherwise, and the program says so
// beside the label, with the free ligand's letter in parentheses.
import { describe, expect, it } from 'vitest';
import { donorStereo } from '../../src/chem/stereo';
import { metalCounted, metalCountedText } from '../../src/chem/held-ligand';
import { DEFAULT_SETTINGS } from '../../src/settings';
import { Doc } from '../../src/model';

describe('decision: R and S at a donor atom count the metal (coordinators #2726)', () => {
  it('is the default', () => {
    expect(DEFAULT_SETTINGS.donorStereo).toBe('metal');
    expect(donorStereo.free).toBe(false);
  });

  it('is said beside the label and where the atom is pointed at', () => {
    const doc = new Doc();
    const [p, pd] = doc.edit('Draw', () => { const a = doc.addAtom(0, 0, 15).id, b = doc.addAtom(20, 0, 46).id; doc.addBond(a, b, 1, 'dative'); return [a, b]; });
    doc.stereo = { atom: () => 'S', bond: () => null, countsMetal: () => ({ metal: pd, counted: true, free: 'R' }) } as unknown as Doc['stereo'];
    expect(metalCounted(doc, p)).toBe(' (Pd counted; free ligand R)');
    expect(metalCountedText('S', 'P', 'Pd', 'R')).toBe('S at P counts Pd as one of the four groups. The free ligand is R, with the same shape.');
  });
});
