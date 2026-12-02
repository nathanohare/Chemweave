import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { addMolfileRow, pastedRecords } from '../src/io/sd-paste';

// V2000 molfiles written by hand for the test (BIOVIA CTfile Formats: counts line, atom block, bond
// block, M  END); an SD file is records each ending in a $$$$ line, with data items after M  END.
// Methanol (CH4O) and ethanol (C2H6O): heavy atoms and bonds as in their structural formulas.
const mol = (name: string, atoms: [number, number, string][], bonds: [number, number][]) => [
  name, '  test', '',
  `${String(atoms.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`,
  ...atoms.map(([x, y, el]) => `${x.toFixed(4).padStart(10)}${y.toFixed(4).padStart(10)}    0.0000 ${el.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
  ...bonds.map(([a, b]) => `${String(a).padStart(3)}${String(b).padStart(3)}  1  0`),
  'M  END',
].join('\n');
const methanol = mol('Methanol', [[0, 0, 'C'], [1.3, 0.75, 'O']], [[1, 2]]);
const ethanol = mol('Ethanol', [[0, 0, 'C'], [1.3, 0.75, 'C'], [2.6, 0, 'O']], [[1, 2], [2, 3]]);
const sd = `${methanol}\n> <ID>\n1\n\n$$$$\n${ethanol}\n> <ID>\n2\n\n$$$$\n`;

describe('pasting an SD file (coordinators #450)', () => {
  it('pastes every record, side by side, not only the first', () => {
    expect(pastedRecords(sd)).toHaveLength(2);
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('Paste', () => { ids = addMolfileRow(doc, pastedRecords(sd), 100, 100); });
    expect(ids).toHaveLength(5);
    expect(doc.atoms.size).toBe(5);
    expect(doc.bonds.size).toBe(3);
    const first = ids.slice(0, 2).map((id) => doc.atoms.get(id)!.x);
    const second = ids.slice(2).map((id) => doc.atoms.get(id)!.x);
    // the second structure starts to the right of the first, with a gap, and the row is centred
    expect(Math.min(...second)).toBeGreaterThan(Math.max(...first) + doc.style.bondLength);
    const xs = [...first, ...second];
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(100, 6);
    // one step undoes the whole paste
    doc.undo();
    expect(doc.atoms.size).toBe(0);
  });
  it('a single molfile, or an SD file of one record, is one structure', () => {
    expect(pastedRecords(methanol)).toEqual([methanol]);
    expect(pastedRecords(`${methanol}\n$$$$\n`)).toHaveLength(1);
  });
});
