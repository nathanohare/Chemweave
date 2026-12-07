// @vitest-environment jsdom
//
// Files with very many abbreviations (coordinators #659): a V3000 molfile with thousands of
// superatom groups and a Marvin file whose atoms name one contracted group thousands of times read
// in time that grows with the file, not with its square; a file naming the same nickname on every
// atom compares it with the person's own once; and a group's radical is matched atom by atom.

import { afterEach, describe, expect, it } from 'vitest';
import { readMolfile, readMrv } from '../src/io/chem-formats';
import * as labels from '../src/chem/labels';
import { addFileNicknames, addNicknames, removeNickname } from '../src/chem/labels';

/** A chain of `n` carbons, each with an OMe written out and marked as a superatom group. */
function manyMethoxy(n: number): string {
  const atoms: string[] = [], bonds: string[] = [], groups: string[] = [];
  let a = 0, b = 0;
  for (let i = 0; i < n; i++) {
    const c = ++a; atoms.push(`M  V30 ${c} C ${i * 1.5} 0 0 0`);
    const o = ++a; atoms.push(`M  V30 ${o} O ${i * 1.5} 1.5 0 0`);
    const m = ++a; atoms.push(`M  V30 ${m} C ${i * 1.5} 3 0 0`);
    if (i) bonds.push(`M  V30 ${++b} 1 ${c - 3} ${c}`);
    bonds.push(`M  V30 ${++b} 1 ${c} ${o}`);
    bonds.push(`M  V30 ${++b} 1 ${o} ${m}`);
    groups.push(`M  V30 ${i + 1} SUP 0 ATOMS=(2 ${o} ${m}) LABEL="OMe"`);
  }
  return ['', '  test', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', `M  V30 COUNTS ${a} ${b} ${n} 0 0`,
    'M  V30 BEGIN ATOM', ...atoms, 'M  V30 END ATOM', 'M  V30 BEGIN BOND', ...bonds, 'M  V30 END BOND',
    'M  V30 BEGIN SGROUP', ...groups, 'M  V30 END SGROUP', 'M  V30 END CTAB', 'M  END', ''].join('\n');
}

/** A Marvin chain of `n` carbons, each bonded to an atom naming one contracted "Me" group. */
function manyMethyl(n: number): string {
  const ids: string[] = [], el: string[] = [], ref: string[] = [], xs: string[] = [], ys: string[] = [], bonds: string[] = [];
  for (let i = 0; i < n; i++) {
    ids.push(`a${2 * i + 1}`, `a${2 * i + 2}`); el.push('C', 'R'); ref.push('0', 'sg1'); xs.push(`${i * 1.5}`, `${i * 1.5}`); ys.push('0', '1.5');
    if (i) bonds.push(`<bond atomRefs2="a${2 * i - 1} a${2 * i + 1}" order="1"/>`);
    bonds.push(`<bond atomRefs2="a${2 * i + 1} a${2 * i + 2}" order="1"/>`);
  }
  return `<cml xmlns="http://www.chemaxon.com"><MDocument><MChemicalStruct><molecule molID="m1">`
    + `<atomArray atomID="${ids.join(' ')}" elementType="${el.join(' ')}" sgroupRef="${ref.join(' ')}" x2="${xs.join(' ')}" y2="${ys.join(' ')}"/>`
    + `<bondArray>${bonds.join('')}</bondArray>`
    + `<molecule id="sg1" role="SuperatomSgroup" title="Me" molID="m2"><atomArray atomID="z1" elementType="C" x2="0" y2="1.5" sgroupAttachmentPoint="1"/></molecule>`
    + `</molecule></MChemicalStruct></MDocument></cml>`;
}

/**
 * Propane's three carbons, a methyl carbon and a "CHCH3" group, with a radical on atom `on`: on 2,
 * propan-2-yl (CH3–ĊH–CH3); on 3, propyl (CH3–CH2–ĊH2).
 */
function ethylRadical(on: 2 | 3): string {
  const rad = (k: number) => (k === on ? ' RAD=2' : '');
  return ['', '  test', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', 'M  V30 COUNTS 3 2 1 0 0', 'M  V30 BEGIN ATOM',
    'M  V30 1 C 0 0 0 0', `M  V30 2 C 1.3 0.75 0 0${rad(2)}`, `M  V30 3 C 2.6 0 0 0${rad(3)}`, 'M  V30 END ATOM',
    'M  V30 BEGIN BOND', 'M  V30 1 1 1 2', 'M  V30 2 1 2 3', 'M  V30 END BOND',
    'M  V30 BEGIN SGROUP', 'M  V30 1 SUP 0 ATOMS=(2 2 3) LABEL="CHCH3"', 'M  V30 END SGROUP', 'M  V30 END CTAB', 'M  END', ''].join('\n');
}

describe('reading files with very many abbreviations (coordinators #659)', () => {
  it('reads a V3000 molfile with 12,000 superatom groups in linear time', () => {
    // (before: each group went through every bond of the molecule, about 17 s here)
    const text = manyMethoxy(12000);
    const t = performance.now();
    const m = readMolfile(text)!;
    const took = performance.now() - t;
    expect(m.atoms.filter((a) => a.sym === 'OMe')).toHaveLength(12000);
    expect(m.atoms).toHaveLength(24000);
    expect(took).toBeLessThan(5000);
  });

  it('reads a Marvin file naming one contracted group 8,000 times in linear time', () => {
    // (before: going through each element's children by index under the command line's XML reader,
    // and each placeholder's bonds through every bond, about 16 s here)
    const text = manyMethyl(8000);
    const t = performance.now();
    const m = readMrv(text)!.mols[0];
    const took = performance.now() - t;
    expect(m.atoms.filter((a) => a.sym === 'Me' && a.label)).toHaveLength(8000);
    expect(m.atoms).toHaveLength(16000);
    expect(took).toBeLessThan(5000);
  });
});

describe("a file's nickname compared with the person's own (coordinators #659)", () => {
  afterEach(() => removeNickname('Zz'));

  it('compares the same pair once, however many atoms name it', () => {
    // the person's "Zz" a chain of 300 benzene rings written aromatic, the file's the same chain in
    // its Kekulé structure: the same group (about 0.1 s to compare)
    addNicknames({ Zz: 'c1ccc(cc1)'.repeat(299) + 'c1ccccc1' });
    const file = 'C1=CC=C(C=C1)'.repeat(299) + 'C1=CC=CC=C1';
    let t = performance.now();
    expect(addFileNicknames({ Zz: file }).kept).toEqual([]);
    const first = performance.now() - t;
    t = performance.now();
    for (let i = 0; i < 30; i++) expect(addFileNicknames({ Zz: file }).kept).toEqual([]);
    const again = performance.now() - t;
    // (before: each of the 30 compared the two from the start)
    expect(again).toBeLessThan(5 * first + 50);
  });

  it("leaves the nicknames as they are when a file names its own group again on another atom", () => {
    // (a CDXML file brings its group once per atom that carries it: the first adds it, the rest change nothing)
    removeNickname('Zz');
    expect(addFileNicknames({ Zz: 'CCO' }).added).toEqual(['Zz']);
    const version = labels.nicknameVersion;
    for (let i = 0; i < 5; i++) expect(addFileNicknames({ Zz: 'CCO' })).toEqual({ added: [], kept: [] });
    expect(labels.nicknameVersion).toBe(version);
    // (another group under the name, or the person taking the name as their own, still changes it)
    expect(addFileNicknames({ Zz: 'CCN' }).added).toEqual(['Zz']);
    expect(labels.nicknameVersion).toBe(version + 1);
    expect(addNicknames({ Zz: 'CCN' })).toEqual(['Zz']);
    expect(labels.nicknameVersion).toBe(version + 2);
  });

  it('tells groups of other elements apart before comparing their structures', () => {
    addNicknames({ Zz: 'CCO' });
    expect(addFileNicknames({ Zz: 'CCN' }).kept).toEqual(['Zz']);
    expect(addFileNicknames({ Zz: 'OCC' }).kept).toEqual(['Zz']);
    expect(addFileNicknames({ Zz: 'C(CO)' }).kept).toEqual([]);
  });
});

describe("an abbreviation's radical matched atom by atom (coordinators #659)", () => {
  // "CHCH3" on a carbon: its CH, bonded to the carbon and to CH3, has one hydrogen fewer than its
  // valence gives, so the radical is on that carbon (R–ĊH–CH3); on the CH3's carbon it is another group.
  // (A carbon radical has three bonds and one unpaired electron: Clayden, Greeves and Warren, Organic
  // Chemistry, 2nd ed., chapter 37, Radical reactions.)
  it('contracts the group when its radical is on the label\'s radical carbon', () => {
    expect(readMolfile(ethylRadical(2))!.atoms.map((a) => a.sym)).toEqual(['C', 'CHCH3']);
  });

  it('keeps the atoms when the radical is on the other carbon', () => {
    const m = readMolfile(ethylRadical(3))!;
    expect(m.atoms.map((a) => a.sym)).toEqual(['C', 'C', 'C']);
    expect(m.atoms[2].rad).toBe(2);
  });
});
