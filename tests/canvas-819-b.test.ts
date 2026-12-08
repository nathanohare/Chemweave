// Fixes for batch 819 (B): each test fails on the code before its fix.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { writeMolFile, writeSdfFile, writeCmlFile } from '../src/io/chem-formats';

describe('MOL export of ionic and partial bonds', () => {
  // Sodium chloride drawn with an ionic bond (Na⁺ Cl⁻, textbook) and a partial bond in an SN2
  // transition state drawn on chloromethane. A molfile has bond types 1 to 10 only (BIOVIA CTfile
  // Formats, bond block), none for an ionic or partial bond, so the save must say it left them out.
  const salt = () => {
    const d = new Doc();
    d.edit('build', () => {
      const na = d.addAtom(0, 0, 11, { charge: 1 }).id;
      const cl = d.addAtom(20, 0, 17, { charge: -1 }).id;
      d.addBond(na, cl, 1, 'ionic');
    });
    return d;
  };
  const partial = () => {
    const d = new Doc();
    d.edit('build', () => {
      const c = d.addAtom(0, 0, 6).id;
      const cl = d.addAtom(20, 0, 17).id;
      d.addBond(c, cl, 0.5, 'dash');
    });
    return d;
  };
  it('a MOL file says ionic and partial bonds were left out', () => {
    expect(writeMolFile(salt()).notes?.join(' ')).toMatch(/ionic and partial bonds left out/);
    expect(writeMolFile(partial()).notes?.join(' ')).toMatch(/ionic and partial bonds left out/);
  });
  it('SD and CML files say so too', () => {
    expect(writeSdfFile(salt()).notes?.join(' ')).toMatch(/ionic and partial bonds left out/);
    expect(writeCmlFile(partial()).notes?.join(' ')).toMatch(/ionic and partial bonds left out/);
  });
  it('a dative bond, which a molfile keeps, gives no such note', () => {
    const d = new Doc();
    d.edit('build', () => {
      const n = d.addAtom(0, 0, 7).id, b = d.addAtom(20, 0, 5).id;
      d.addBond(n, b, 1, 'dative');
    });
    expect((writeMolFile(d).notes ?? []).join(' ')).not.toMatch(/ionic and partial/);
  });
});
