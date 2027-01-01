// How names and formulas are set in text: the italics of names, and the small numbers of formulas as they are typed and checked.
import { describe, expect, it } from 'vitest';
import { nameRuns } from '../src/chem/namer';
import { chemRuns, findIssues, nameFormats, stereoLetters, typingFormats, type CharLook } from '../src/text/chemtext';
import { labelGraph } from '../src/chem/labels';
import { groupLabel, type NewmanMol } from '../src/chem/newman';

const plain = (): CharLook => ({ pos: 'base', italic: false, bold: false }) as CharLook;
/** The text with a _ before each digit the formatting check would lower. */
const lowered = (text: string): string => {
  const at = new Set(findIssues(text, plain).flatMap((i) => i.edits).filter((e) => e.pos === 'sub').flatMap((e) => Array.from({ length: e.end - e.start }, (_, k) => e.start + k)));
  return [...text].map((c, i) => (at.has(i) ? '_' + c : c)).join('');
};

describe('the italics of a name', () => {
  const shown = (name: string) => nameRuns(name).map((r) => (r.italic ? `_${r.text}_` : r.text)).join('');
  // IUPAC Recommendations 2013: added hydrogen, P-14.7.2 (quinolin-2(1H)-one), the letters of fused sides, P-25.3
  it('has the H of added hydrogen', () => {
    expect(shown('quinolin-2(1H)-one')).toBe('quinolin-2(1_H_)-one');
    expect(shown('pyrimidine-2,4(1H,3H)-dione')).toBe('pyrimidine-2,4(1_H_,3_H_)-dione');
    // (deuterium is upright)
    expect(shown('(2H)chloroform')).toBe('(2H)chloroform');
  });
  it('has the letters of a fused side longer than one bond', () => {
    expect(shown('indeno[1,2,3-cd]pyrene')).toBe('indeno[1,2,3-_cd_]pyrene');
    expect(shown('dibenzo[def,mno]chrysene')).toBe('dibenzo[_def_,_mno_]chrysene');
    expect(shown('2-[methyl]-3-[no]')).toBe('2-[methyl]-3-[_no_]');
  });
  it('has the descriptors of ring-fusion and primed locants as they are typed, and small r and s', () => {
    // IUPAC Recommendations 2013: descriptors are italic and their locants upright, P-91.2.1.1, as in (3aR,7aS) and (1r,4r)
    const typed = (text: string) => nameFormats(text + '-', text.length, { stereo: true, numbers: false }).map((e) => `${e.start}${text.slice(e.start, e.end)}`);
    expect(typed('(3aR,7aS)')).toEqual(['3R', '7S']);
    expect(typed("(1'R,2S)")).toEqual(['3R', '6S']);
    expect(typed('(3a)')).toEqual([]);
    expect(stereoLetters('(1r,4r)-4-methylcyclohexan-1-ol')).toEqual([2, 5]);
    expect(stereoLetters('stirred (2s)-long, then (1s, 2s) and N (1s)-XPS')).toEqual([]);
  });
});

describe('the small numbers of formulas', () => {
  it('are given to the water of a hydrate', () => {
    expect(['CuSO4·5H2O', 'K4[Fe(CN)6]·3H2O', 'CaSO4·0.5H2O'].map(lowered)).toEqual(['CuSO_4·5H_2O', 'K_4[Fe(CN)_6]·3H_2O', 'CaSO_4·0.5H_2O']);
    expect(chemRuns('CuSO4·5H2O').filter((r) => r.sub).map((r) => r.text)).toEqual(['4', '2']);
    expect(typingFormats('MgSO4·7H2O ', 10, plain).filter((e) => e.pos === 'sub').map((e) => e.start)).toEqual(expect.arrayContaining([4, 8]));
    expect(typingFormats('Ni(NO3)2·6H2O ', 13, plain).filter((e) => e.pos === 'sub').map((e) => e.start).sort((a, b) => a - b)).toEqual([5, 7, 11]);
  });
  it('are given to oxalyl chloride, and to tolyl phosphines', () => {
    expect(lowered('(COCl)2 (1.2 equiv), Pd[P(o-tol)3]2Cl2')).toBe('(COCl)_2 (1.2 equiv), Pd[P(o-tol)_3]_2Cl_2');
    // (a word with the number of a reference after it, and an ion whose 2 may be its charge)
    for (const text of ['(NMR)2', '(COSY)3', '(VOCs)4', '(CDK2)4', '(SNAr)3']) expect(lowered(text), text).toBe(text);
    expect(lowered('(SO4)2-(aq)')).toBe('(SO_4)2-(aq)');
    expect(typingFormats('(SO4)2-', 6, plain).map((e) => e.start)).not.toContain(5);
  });
  it('are not given to strains of influenza or the B16F10 cell line', () => {
    expect(lowered('H1N1, H5N1, H3N2, B16F10; N2H4, H4N4, B2F4')).toBe('H1N1, H5N1, H3N2, B16F10; N_2H_4, H_4N_4, B_2F_4');
  });
});

it('a Newman projection writes PPh3+, S(=O)OH and SO3H', () => {
  // (no source needed: each label counts the atoms of the group drawn)
  const group = (atoms: NewmanMol['atoms'], bonds: [number, number, number][]): string => groupLabel({ atoms: [{ z: 6 }, ...atoms], bonds: bonds.map(([a, b, order]) => ({ a, b, order })) } as NewmanMol, 1, 0);
  const ring = (at: number): [number, number, number][] => [0, 1, 2, 3, 4, 5].map((i) => [at + i, at + ((i + 1) % 6), 1.5]);
  expect(group([{ z: 15, charge: 1 }, ...Array(18).fill({ z: 6 })], [[0, 1, 1], ...[2, 8, 14].flatMap((at): [number, number, number][] => [[1, at, 1], ...ring(at)])])).toBe('PPh3+');
  expect(group([{ z: 16 }, { z: 8 }, { z: 8 }, { z: 1 }], [[0, 1, 1], [1, 2, 2], [1, 3, 1], [3, 4, 1]])).toBe('S(=O)OH');
  // (and it is read back as the acid: one double-bonded O, one O with the H)
  expect(labelGraph('S(=O)OH')!.bonds.map((b) => b.order).sort()).toEqual([1, 2]);
  expect(group([{ z: 16 }, { z: 8 }, { z: 8 }, { z: 8 }, { z: 1 }], [[0, 1, 1], [1, 2, 2], [1, 3, 2], [1, 4, 1], [4, 5, 1]])).toBe('SO3H');
});
