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

describe('13C NMR prediction of a carbon labeled 12C', () => {
  // Ethane with one carbon written [12C]. Natural carbon is about 1.1% 13C (IUPAC, Isotopic
  // compositions of the elements 2013, Pure Appl. Chem. 2016, 88, 293); 12C has no nuclear spin
  // (IUPAC, NMR nomenclature, Pure Appl. Chem. 2001, 73, 1795), so the labeled carbon gives no 13C
  // signal, while its hydrogens still give a 1H one.
  const ethane = {
    atoms: [{ el: 'C', q: 0, arom: false, h: 3, iso: 12 }, { el: 'C', q: 0, arom: false, h: 3 }],
    bonds: [{ u: 0, v: 1, o: 1 }],
  };
  const hit = { value: 7, spread: 1, radius: 2, n: 5 };
  it('the lookup gives the [12C] carbon no 13C shift, but keeps its 1H shift and the other carbon\'s', async () => {
    const { ShiftTable } = await import('../src/chem/nmr/lookup');
    const fake = { predict: () => hit };
    const out = ShiftTable.prototype.predictAll.call(fake as never, ethane);
    expect(out[0].c13).toBeNull();
    expect(out[0].h1).not.toBeNull();
    expect(out[1].c13).not.toBeNull();
  });
  it('the network blend adds no 13C shift to the [12C] carbon', async () => {
    const { blendNet } = await import('../src/chem/nmr/net');
    const shifts = [{ atom: 0, c13: null, h1: null, hCount: 3 }, { atom: 1, c13: null, h1: null, hCount: 3 }];
    const net = [0, 1].map(() => ({ c13: 7, c13sd: 1, h1: 0.9, h1sd: 0.1, h1gap: NaN }));
    blendNet(null, ethane, shifts as never, net as never);
    expect(shifts[0].c13).toBeNull();
    expect(shifts[1].c13).not.toBeNull();
  });
});
