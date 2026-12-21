// @vitest-environment jsdom
// Follow-ups to an outside recheck of merged fixes: reading a very large Marvin file quickly. Every file is built in the tests.
import { describe, expect, it } from 'vitest';
import { readMrv } from '../src/io/chem-formats';

describe('a very large Marvin file', () => {
  // (no source needed: made-up groups of two carbons joined by many copies of one bond, as a damaged
  // file may list them, and many placeholders that name each)
  const bigGroup = (id: string, title: string, bonds: number) => `<molecule id="${id}" role="SuperatomSgroup" title="${title}"><atomArray atomID="${id}a ${id}b" elementType="C C" x2="0 1" y2="0 0" sgroupAttachmentPoint="1 0"/><bondArray>${`<bond atomRefs2="${id}a ${id}b" order="1"/>`.repeat(bonds)}</bondArray></molecule>`;
  const molecule = (k: number, title: string, bonds: number, places: number) => {
    const rs = Array.from({ length: places }, (_, j) => `m${k}r${j}`);
    return `<molecule><atomArray atomID="m${k}c ${rs.join(' ')}" elementType="C ${rs.map(() => 'R').join(' ')}" sgroupRef="0 ${rs.map(() => `sg${k}`).join(' ')}" x2="0 ${rs.map((_, j) => j + 1).join(' ')}" y2="0 ${rs.map(() => 1).join(' ')}"/><bondArray>${rs.map((r) => `<bond atomRefs2="m${k}c ${r}" order="1"/>`).join('')}</bondArray>${bigGroup(`sg${k}`, title, bonds)}</molecule>`;
  };
  const file = (mols: string[]) => `<cml><MDocument>${mols.map((m) => `<MChemicalStruct>${m}</MChemicalStruct>`).join('')}</MDocument></cml>`;
  it('is read quickly when a group with very many bonds is named as a label at many placeholders', () => {
    // (a group titled with a label's name, an ethyl, whose bonds are 40,000 copies of one bond, at 600 placeholders)
    const t0 = performance.now();
    const scene = readMrv(file([molecule(0, 'Et', 40_000, 600)]))!;
    expect(performance.now() - t0).toBeLessThan(3_000);
    expect(scene.mols).toHaveLength(1);
  }, 60_000);

});
