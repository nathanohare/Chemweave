// @vitest-environment jsdom
//
// Chemistry file mediums from the outside review of [B]'s staging PR #1097 (coordinators #1141):
// Chem4Word's y axis decided per molecule, and a V2000 atom list refused for an SI structure.
import { describe, expect, it } from 'vitest';
import { readCmlFile } from '../src/io/chem-formats';
import { molfileProblems } from '../src/si/live-si';

describe('CML ▸ a plain molecule beside a Chem4Word one', () => {
  it('keeps its own y upward: only the Chem4Word molecule is turned over', () => {
    const mol = (id: string, ns: string, y: number) => `<cml:molecule id="${id}"${ns}><cml:atomArray>`
      + `<cml:atom id="${id}a1" elementType="C" x2="0" y2="0"/><cml:atom id="${id}a2" elementType="O" x2="1.5" y2="${y}"/></cml:atomArray>`
      + `<cml:bondArray><cml:bond atomRefs2="${id}a1 ${id}a2" order="S"/></cml:bondArray></cml:molecule>`;
    const text = `<?xml version="1.0"?><cml:cml xmlns:cml="http://www.xml-cml.org/schema">${mol('p', '', 1)}${mol('w', ` xmlns:c4w="http://www.chem4word.com/cml"`, 1)}</cml:cml>`;
    const scene = readCmlFile(text)!;
    // (the scene is y upward, as plain CML is: the plain molecule's O stays above its C)
    expect(scene.yDown).toBeUndefined();
    const [plain, word] = scene.mols;
    expect(plain.atoms[1].y).toBe(1);
    // (Chem4Word's y is downward: its O is below its C, read into y upward)
    expect(word.atoms[1].y).toBe(-1);
  });
  it('turns over a plain molecule whose part declares Chem4Word, as before', () => {
    const text = `<?xml version="1.0"?><cml:cml xmlns:cml="http://www.xml-cml.org/schema"><cml:molecule id="m"><cml:molecule id="w" xmlns:c4w="http://www.chem4word.com/cml"><cml:atomArray>`
      + `<cml:atom id="a1" elementType="C" x2="0" y2="0"/><cml:atom id="a2" elementType="O" x2="1.5" y2="1"/></cml:atomArray>`
      + `<cml:bondArray><cml:bond atomRefs2="a1 a2" order="S"/></cml:bondArray></cml:molecule></cml:molecule></cml:cml>`;
    expect(readCmlFile(text)!.yDown).toBe(true);
  });
});

describe('SI Structure ▸ a V2000 molfile with an atom list', () => {
  // ethanol with its O written as the list [O,S] (BIOVIA CTfile Formats 2020: the M  ALS line, atom
  // symbol L, and lll in the counts line for the old atom list block)
  const ethanol = (o: string, counts: string, more: string[]) => ['', '  example', '', `  3  2${counts}  0  0  0  0  0  0  0999 V2000`,
    '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
    '    1.2990    0.7500    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
    `    2.5981    0.0000    0.0000 ${o}   0  0  0  0  0  0  0  0  0  0  0  0`,
    '  1  2  1  0  0  0  0', '  2  3  1  0  0  0  0', ...more, 'M  END', ''].join('\n');
  it('is refused as a query, as a V3000 one is', () => {
    expect(molfileProblems(ethanol('L', '  0  0', ['M  ALS   3  2 F O   S   ']))[0]).toMatch(/atom list/);
    expect(molfileProblems(ethanol('C', '  1  0', ['  3 F    2   8  16']))[0]).toMatch(/atom list/);
    expect(molfileProblems(ethanol('O', '  0  0', []))).toEqual([]);
    // (an SD file's data after M  END is not part of the structure)
    expect(molfileProblems(ethanol('O', '  0  0', []) + '> <note>\nM  ALS is only text here\n\n$$$$\n')).toEqual([]);
  });
});
