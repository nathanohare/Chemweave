// @vitest-environment jsdom
// Follow-ups to an outside recheck of merged fixes: Marvin groups and more. Every file is built in the tests.
import { describe, expect, it } from 'vitest';
import { readMrv } from '../src/io/chem-formats';

describe('a Marvin file whose group is drawn out at many placeholders', () => {
  // (no source needed: a made-up group of two carbons joined by B bonds, as a damaged file may list
  // them, and M placeholders that name it; the group is no label, so each placeholder is drawn out)
  const B = 4000, M = 60;
  const group = `<molecule id="sg1" role="SuperatomSgroup" title="Big"><atomArray atomID="g0 g1" elementType="C C" x2="0 1" y2="0 0" sgroupAttachmentPoint="1 0"/><bondArray>${Array.from({ length: B }, () => '<bond atomRefs2="g0 g1" order="1"/>').join('')}</bondArray></molecule>`;
  const rs = Array.from({ length: M }, (_, k) => `r${k}`);
  const mrv = `<cml><MDocument><MChemicalStruct><molecule><atomArray atomID="c ${rs.join(' ')}" elementType="C ${rs.map(() => 'R').join(' ')}" sgroupRef="0 ${rs.map(() => 'sg1').join(' ')}" x2="0 ${rs.map((_, k) => k + 1).join(' ')}" y2="0 ${rs.map(() => 1).join(' ')}"/><bondArray>${rs.map((r) => `<bond atomRefs2="c ${r}" order="1"/>`).join('')}</bondArray>${group}</molecule></MChemicalStruct></MDocument></cml>`;
  it('stops drawing out a very large group once the bonds it adds pass the limit, as for its atoms', () => {
    const scene = readMrv(mrv)!;
    const bonds = scene.mols.reduce((t, m) => t + m.bonds.length, 0);
    // (M x B is 240,000 bonds; drawing out stops near the 40,000 the groups may add)
    expect(bonds).toBeLessThanOrEqual(40_000 + B + M);
    expect(bonds).toBeGreaterThan(B);
  });
});

describe('a very large Marvin file', () => {
  // (no source needed: made-up groups of two carbons joined by many copies of one bond, as a damaged
  // file may list them, and many placeholders that name each)
  const bigGroup = (id: string, title: string, bonds: number) => `<molecule id="${id}" role="SuperatomSgroup" title="${title}"><atomArray atomID="${id}a ${id}b" elementType="C C" x2="0 1" y2="0 0" sgroupAttachmentPoint="1 0"/><bondArray>${`<bond atomRefs2="${id}a ${id}b" order="1"/>`.repeat(bonds)}</bondArray></molecule>`;
  const molecule = (k: number, title: string, bonds: number, places: number) => {
    const rs = Array.from({ length: places }, (_, j) => `m${k}r${j}`);
    return `<molecule><atomArray atomID="m${k}c ${rs.join(' ')}" elementType="C ${rs.map(() => 'R').join(' ')}" sgroupRef="0 ${rs.map(() => `sg${k}`).join(' ')}" x2="0 ${rs.map((_, j) => j + 1).join(' ')}" y2="0 ${rs.map(() => 1).join(' ')}"/><bondArray>${rs.map((r) => `<bond atomRefs2="m${k}c ${r}" order="1"/>`).join('')}</bondArray>${bigGroup(`sg${k}`, title, bonds)}</molecule>`;
  };
  const file = (mols: string[]) => `<cml><MDocument>${mols.map((m) => `<MChemicalStruct>${m}</MChemicalStruct>`).join('')}</MDocument></cml>`;
  it('stops drawing out groups once the bonds they add over the whole file pass the limit, not each structure\'s', () => {
    // (five structures, each with a group of 4,000 bonds at 20 placeholders: 400,000 bonds in all)
    const scene = readMrv(file(Array.from({ length: 5 }, (_, k) => molecule(k, 'Big', 4_000, 20))))!;
    const bonds = scene.mols.reduce((t, m) => t + m.bonds.length, 0);
    // (each structure's own 20 bonds, the groups' 4,000 bonds kept once as labels' groups, and at most 40,000 drawn out)
    expect(bonds).toBeLessThanOrEqual(40_000 + 5 * (4_000 + 20));
  }, 60_000);
});

