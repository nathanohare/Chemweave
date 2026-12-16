// @vitest-environment jsdom
// Outside review of PRs 1225 (chemistry file formats) and 1231 (NMR). Every file and drawing is built
// in the tests. Chemistry: carbon dioxide O=C=O, carbon disulfide S=C=S and sulfur trioxide are neutral
// molecules whose atoms keep their own bonds when one gives a metal a lone pair (PubChem CIDs 280, 6348,
// 24682); an amine's N gives a lone pair to a metal as a sigma donor and aluminum takes it as a Lewis
// acid (Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., ch. 9). Molfile bond type 9 is a
// coordination bond (BIOVIA CTfile Formats, 2020).
import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { toMolfile } from '../src/chem/molfile';
import { readMolfile, readMrv, readScene, writeMolFile, writeMrvFile } from '../src/io/chem-formats';

const newDoc = () => { const d = new Doc(); d.style = { ...ACS_1996 }; return d; };

describe('Marvin groups: many placeholders for one big group', () => {
  it('does not list the big group’s atoms again for each placeholder', () => {
    const K = 8100, M = 30;
    const ids = Array.from({ length: K }, (_, k) => `g${k}`);
    const group = `<molecule id="sg1" role="SuperatomSgroup" title="Big"><atomArray atomID="${ids.join(' ')}" elementType="${ids.map(() => 'C').join(' ')}" sgroupAttachmentPoint="1 ${Array(K - 1).fill(0).join(' ')}" x2="${ids.map((_, k) => k).join(' ')}" y2="${ids.map(() => 0).join(' ')}"/><bondArray>${ids.slice(1).map((id, k) => `<bond atomRefs2="${ids[k]} ${id}" order="1"/>`).join('')}</bondArray></molecule>`;
    const rs = Array.from({ length: M }, (_, k) => `r${k}`);
    const mrv = `<cml><MDocument><MChemicalStruct><molecule><atomArray atomID="c ${rs.join(' ')}" elementType="C ${rs.map(() => 'R').join(' ')}" sgroupRef="0 ${rs.map(() => 'sg1').join(' ')}" x2="0 ${rs.map((_, k) => k + 1).join(' ')}" y2="0 ${rs.map(() => 1).join(' ')}"/><bondArray>${rs.map((r) => `<bond atomRefs2="c ${r}" order="1"/>`).join('')}</bondArray>${group}</molecule></MChemicalStruct></MDocument></cml>`;
    let big = 0;
    const real = { map: Array.prototype.map, indexOf: Array.prototype.indexOf };
    const spy = (name: 'map' | 'indexOf') => vi.spyOn(Array.prototype, name).mockImplementation(function (this: unknown[], ...a: unknown[]) {
      if (this.length >= K) { big++; if (big > 200) throw new Error('too many passes over the group'); }
      return (real[name] as (...x: unknown[]) => unknown).apply(this, a);
    } as never);
    const s1 = spy('map'), s2 = spy('indexOf');
    try { readMrv(mrv); } finally { s1.mockRestore(); s2.mockRestore(); }
    fs.appendFileSync('/tmp/probe/big.txt', `big=${big}\n`);
    // (one pass or two to read the group, not one for each of the 30 placeholders)
    expect(big).toBeLessThan(M);
  });
});

/** A label joined to a palladium by a dative bond, the label's first atom giving the pair. */
const onPd = (label: string, extra: Record<string, unknown> = {}) => {
  const d = newDoc();
  d.edit('Draw', () => { const pd = d.addAtom(0, 0, 46).id; const lab = d.addAtom(30, 0, 6, { label, ...extra }).id; d.addBond(lab, pd, 1, 'dative'); });
  return d;
};

describe('a bond from a metal-first label to a later atom of a donor label', () => {
  it('stays a coordination bond at that atom in a molfile, with no charge on the label’s first atom', () => {
    // the label AlCl3 accepting the pair of the N of CH2NH2: a plain line drawn to its N (character 3)
    const d = newDoc();
    d.edit('Draw', () => {
      const al = d.addAtom(0, 0, 6, { label: 'AlCl3' }), l = d.addAtom(30, 0, 6, { label: 'CH2NH2' });
      d.addBond(al.id, l.id, 1, 'solid', { endAttach: 3 });
    });
    const lines = toMolfile(d, [...d.atoms.keys()]).molblock.split('\n');
    const nAtoms = +lines[3].slice(0, 3), nBonds = +lines[3].slice(3, 6);
    const symOf = (k: number) => lines[3 + k].slice(31, 34).trim();
    const bonds = lines.slice(4 + nAtoms, 4 + nAtoms + nBonds).map((l) => [+l.slice(0, 3), +l.slice(3, 6), +l.slice(6, 9)]);
    // the bond to Al (atom 1) that isn't one of its chlorines: from the N, type 9
    const toAl = bonds.filter(([a, b]) => (a === 1 || b === 1) && symOf(a === 1 ? b : a) !== 'Cl');
    expect(toAl.map(([a, b, t]) => [symOf(a === 1 ? b : a), t])).toEqual([['N', 9]]);
    expect(lines.some((l) => l.startsWith('M  CHG'))).toBe(false);
  });
});

describe('a dative-joined CO2 label with an isotope or radical', () => {
  it('reopens as its label, keeping the isotope, from a molfile', () => {
    const d = onPd('CO2', { isotope: 13 });
    const m = readMolfile(writeMolFile(d).text)!;
    expect(m.atoms.map((a) => a.sym)).toEqual(['Pd', 'CO2']);
    expect(m.atoms[1].iso).toBe(13);
  });
});

describe('a contracted dative-joined label keeps atom-map numbers', () => {
  // (a V3000 file with CO2 as a group on Pd, from the C by a coordination bond; the last number of an atom line is its atom-atom map)
  const v3 = (maps: [number, number, number]) => [
    'CO2 on Pd', '  Other   2D', '',
    '  0  0  0     0  0            999 V3000',
    'M  V30 BEGIN CTAB', 'M  V30 COUNTS 4 3 1 0 0', 'M  V30 BEGIN ATOM',
    'M  V30 1 Pd 0 0 0 0', `M  V30 2 C 2 0 0 ${maps[0]}`, `M  V30 3 O 2.5 -0.866 0 ${maps[1]}`, `M  V30 4 O 2.5 0.866 0 ${maps[2]}`,
    'M  V30 END ATOM', 'M  V30 BEGIN BOND', 'M  V30 1 2 2 3', 'M  V30 2 2 2 4', 'M  V30 3 9 2 1', 'M  V30 END BOND',
    'M  V30 BEGIN SGROUP', 'M  V30 1 SUP 0 ATOMS=(3 2 3 4) XBONDS=(1 3) LABEL=CO2', 'M  V30 END SGROUP',
    'M  V30 END CTAB', 'M  END', '',
  ].join('\n');
  it('a map number on the label’s first atom stays on the label', () => {
    const m = readMolfile(v3([5, 0, 0]))!;
    expect(m.atoms.map((a) => a.sym)).toEqual(['Pd', 'CO2']);
    expect(m.atoms[1].map).toBe(5);
  });
  it('a map number on another atom of the group keeps the group drawn out', () => {
    const m = readMolfile(v3([0, 7, 0]))!;
    expect(m.atoms.map((a) => a.sym)).toEqual(['Pd', 'C', 'O', 'O']);
    expect(m.atoms[2].map).toBe(7);
  });
  it('a Marvin document gives the label the map number of the group’s first atom', () => {
    const d = onPd('CO2');
    d.edit('Map', () => { for (const a of d.atoms.values()) if (a.label) a.mapNo = 4; });
    const m = readMrv(writeMrvFile(d, { maps: true } as never).text)!.mols[0];
    expect(m.atoms.find((a) => a.sym === 'CO2')?.map).toBe(4);
  });
});

describe('a contracted dative-joined label does not swallow query atoms or bonds', () => {
  // (the CO2 group on Pd of the map test, an oxygen written as the atom list [O,S]: BIOVIA CTfile Formats
  // 2020, V3000 atom lists; or the C=O bond written as a query bond type 5, "single or double")
  const v3 = (oxygen: string, bondType: number) => [
    'CO2 on Pd', '  Other   2D', '',
    '  0  0  0     0  0            999 V3000',
    'M  V30 BEGIN CTAB', 'M  V30 COUNTS 4 3 1 0 0', 'M  V30 BEGIN ATOM',
    'M  V30 1 Pd 0 0 0 0', 'M  V30 2 C 2 0 0 0', `M  V30 3 ${oxygen} 2.5 -0.866 0 0`, 'M  V30 4 O 2.5 0.866 0 0',
    'M  V30 END ATOM', 'M  V30 BEGIN BOND', `M  V30 1 ${bondType} 2 3`, 'M  V30 2 2 2 4', 'M  V30 3 9 2 1', 'M  V30 END BOND',
    'M  V30 BEGIN SGROUP', 'M  V30 1 SUP 0 ATOMS=(3 2 3 4) XBONDS=(1 3) LABEL=CO2', 'M  V30 END SGROUP',
    'M  V30 END CTAB', 'M  END', '',
  ].join('\n');
  it('keeps a group with an atom list drawn out, and says the list was narrowed', () => {
    const s = readScene('mol', v3('[O,S]', 2))!;
    expect(s.mols[0].atoms.map((a) => a.sym)).toEqual(['Pd', 'C', 'O', 'O']);
    expect(s.queryAtoms).toBe(1);
  });
  it('keeps a group with a query bond drawn out, and says the bond was narrowed', () => {
    const s = readScene('mol', v3('O', 5))!;
    expect(s.mols[0].atoms.map((a) => a.sym)).toEqual(['Pd', 'C', 'O', 'O']);
    expect(s.queryBonds).toBe(1);
  });
  it('still contracts the same group with plain atoms and bonds', () => {
    expect(readScene('mol', v3('O', 2))!.mols[0].atoms.map((a) => a.sym)).toEqual(['Pd', 'CO2']);
  });
});

