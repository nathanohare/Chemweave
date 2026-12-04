// The molfile readers outside the engine guard read only the atom and bond lines a file has, and
// V3000 bonds find their atoms by the atoms' own IDs. File layout from BIOVIA, CTfile Formats
// (2020): a V2000 counts line gives the atom count in columns 1–3 and the bond count in 4–6, the
// element symbol is in columns 32–34 of an atom line, and a V3000 bond line is "ID type atom1 atom2"
// with atom1 and atom2 the atoms' IDs, which needn't run 1, 2, 3… Structures are ethane and
// propane drawn with made-up coordinates.
import { describe, it, expect } from 'vitest';
import { v2000Lines } from '../src/chem/engine-guard';
import { genericAtoms } from '../src/si/chem';
import { molfileHeavyAtoms } from '../src/ui/nmr-panel';
import { readMol } from '../src/chem/axial';
import { readCtab } from '../src/chem/stereo';
import { is3D } from '../src/io/molfile-3d';

const atom = (x: number, sym: string) => `${x.toFixed(4).padStart(10)}${'0.0000'.padStart(10)}${'0.0000'.padStart(10)} ${sym.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`;
const bond = (a: number, b: number) => `${String(a).padStart(3)}${String(b).padStart(3)}  1  0`;
const v2000 = (counts: string, lines: string[]) => ['', '  Example', '', `${counts}  0  0  0  0  0  0  0  0999 V2000`, ...lines, 'M  END'].join('\n');

describe('V2000 readers read only the lines a file has', () => {
  // ethane, C–C, whose counts line claims 999 atoms (or 1e8, which three columns can also hold)
  const claims = (n: string) => v2000(`${n}  1`, [atom(0, 'C'), atom(1.5, 'C'), bond(1, 2)]);

  it('v2000Lines stops the atoms at "M  END" and the bonds at the first line that is not a bond', () => {
    for (const n of ['999', '1e8']) {
      const t = v2000Lines(claims(n).split('\n'))!;
      expect(t.atoms).toHaveLength(3); // the two atoms and the bond line, as the counts line says atoms come first
      expect(t.bonds).toHaveLength(0);
    }
    const ok = v2000Lines(v2000('  2  1', [atom(0, 'C'), atom(1.5, 'C'), bond(1, 2)]).split('\n'))!;
    expect(ok.atoms).toHaveLength(2);
    expect(ok.bonds).toEqual([bond(1, 2)]);
    expect(v2000Lines(['', '', '', '  0  0  0     0  0            999 V3000'])).toBeNull();
    expect(v2000Lines(['', '', '', 'abcdef'])).toBeNull();
  });

  it('molfileHeavyAtoms lists only atoms the file has', () => {
    expect(molfileHeavyAtoms(v2000('999  1', [atom(0, 'C'), atom(1.5, 'H')]))).toEqual([0]);
  });

  it('genericAtoms reads a file whose counts line claims 1e8 atoms', () => {
    expect(genericAtoms(v2000('1e8  0', [atom(0, 'C'), atom(1.5, 'R#')]))).toEqual(['R']);
  });

  it('readMol (axial chirality) takes only the atoms the file has', () => {
    // propane with its true counts, then the same atoms under a counts line claiming 999
    const lines = [atom(0, 'C'), atom(1.5, 'C'), atom(3, 'C')];
    expect(readMol(v2000('  3  2', [...lines, bond(1, 2), bond(2, 3)]))!.atoms).toHaveLength(3);
    expect(readMol(v2000('999  0', lines))!.atoms).toHaveLength(3);
  });

  it('reads a file with 100 or more atoms in full (three-column atom numbers in its bonds)', () => {
    // a 120-carbon chain: bond lines like "100101  1  0", as V2000 writes atom numbers 100 to 999
    const atoms = Array.from({ length: 120 }, (_, i) => atom(i * 1.5, 'C'));
    const bonds = Array.from({ length: 119 }, (_, i) => bond(i + 1, i + 2));
    const mb = v2000('120119', [...atoms, ...bonds]);
    const t = v2000Lines(mb.split('\n'))!;
    expect([t.atoms.length, t.bonds.length]).toEqual([120, 119]);
    const m = readMol(mb)!;
    expect([m.atoms.length, m.bonds.length]).toEqual([120, 119]);
  });

  it('readMol still reads charges after the atoms and bonds (M  CHG: count, then atom and charge pairs)', () => {
    const m = readMol(v2000('  2  1', [atom(0, 'N'), atom(1.5, 'C'), bond(1, 2), 'M  CHG  1   1   1']).replace(/\n/g, '\r\n'))!;
    expect(m.atoms.map((a) => a.charge)).toEqual([1, 0]);
  });
});

describe('the other readers of a V2000 file', () => {
  it('stereo labels can\'t read a file with fewer lines than its counts line says, or a bond to an atom it hasn\'t got', () => {
    const lines = [atom(0, 'C'), atom(1.5, 'C'), bond(1, 2)];
    expect(readCtab(v2000('  2  1', lines))!.bonds).toEqual([{ a: 0, b: 1, order: 1 }]);
    expect(readCtab(v2000('999  1', lines))).toBeNull();
    expect(readCtab(v2000('  2  1', [atom(0, 'C'), atom(1.5, 'C'), bond(1, 3)]))).toBeNull();
  });

  it('is3D reads no atoms after "M  END" (an SD record\'s data fields)', () => {
    // two flat atoms under a counts line claiming 999, then a data field whose value has a number in
    // the z columns (21–30) of an atom line
    const field = `${''.padEnd(20)}    5.0000`;
    expect(is3D(`${v2000('999  0', [atom(0, 'C'), atom(1.5, 'C')])}\n> <NOTE>\n${field}\n\n$$$$`)).toBe(false);
  });
});

describe('V3000 bonds find their atoms by ID', () => {
  // propane with atom IDs 2, 5 and 9
  const gapped = (bonds: string[]) => ['', '  Example', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', `M  V30 COUNTS 3 ${bonds.length} 0 0 0`, 'M  V30 BEGIN ATOM',
    'M  V30 2 C 0 0 0 0', 'M  V30 5 C 1.5 0 0 0', 'M  V30 9 C 3 0 0 0', 'M  V30 END ATOM', 'M  V30 BEGIN BOND', ...bonds.map((b) => `M  V30 ${b}`), 'M  V30 END BOND', 'M  V30 END CTAB', 'M  END'].join('\n');

  it('reads bonds between atoms whose IDs skip numbers', () => {
    const t = readCtab(gapped(['1 1 2 5', '2 1 5 9']))!;
    expect(t.bonds.map((b) => [b.a, b.b])).toEqual([[0, 1], [1, 2]]);
  });

  it("can't read a bond to an atom ID the file hasn't got", () => {
    expect(readCtab(gapped(['1 1 2 5', '2 1 5 6']))).toBeNull();
  });

  it("can't read a file that gives two atoms the same ID", () => {
    expect(readCtab(gapped(['1 1 2 5']).replace('M  V30 9 C', 'M  V30 5 C'))).toBeNull();
  });

  it('reads a file with Windows line ends', () => {
    expect(readCtab(gapped(['1 1 2 5', '2 1 5 9']).replace(/\n/g, '\r\n'))!.bonds).toHaveLength(2);
  });

  it('writes added atoms and bonds with IDs the file does not use', () => {
    const t = readCtab(gapped(['1 1 2 5', '2 1 5 9']))!;
    const out = t.write(new Map([[2, 'N']]), [{ x: 0, y: 1, sym: 'Og', to: 0 }]);
    expect(out).toContain('M  V30 10 Og 0.0000 1.0000 0 0');
    expect(out).toContain('M  V30 3 1 2 10');
    expect(out).toContain('M  V30 9 N 3 0 0 0');
    expect(out).toContain('M  V30 COUNTS 4 3 0 0 0');
  });
});
