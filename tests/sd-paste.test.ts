import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { readMolfile, readSdfMols } from '../src/io/chem-formats';
import { addMolfileRow, MAX_PASTED_RECORDS, pastedRecords, pastedRecordsNote } from '../src/io/sd-paste';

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
    expect(pastedRecords(sd)).toEqual({ records: expect.any(Array), skipped: 0, more: 0 });
    expect(pastedRecords(sd).records).toHaveLength(2);
    expect(pastedRecordsNote(pastedRecords(sd))).toBeNull();
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('Paste', () => { ids = addMolfileRow(doc, pastedRecords(sd).records, 100, 100); });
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
    expect(pastedRecords(methanol).records).toEqual([methanol]);
    expect(pastedRecords(`${methanol}\n$$$$\n`).records).toHaveLength(1);
  });
  it('leaves out records that are not structures, and says so, before anything is added', () => {
    const bad = 'Bad\n  test\n\nnot a counts line\nM  END';
    const got = pastedRecords(`${methanol}\n$$$$\n${bad}\n$$$$\njunk with no end\n$$$$\n${ethanol}\n$$$$\n`);
    expect(got.records.map((r) => r.split('\n')[0].trim())).toEqual(['Methanol', 'Ethanol']);
    expect(got.skipped).toBe(2);
    expect(pastedRecordsNote(got)).toBe('2 records could not be read as a structure.');
  });
  it.each(['atom', 'bond'])('rejects a V2000 record with M  END inside the %s block', (block) => {
    // Methanol connectivity: PubChem CID 887. Keep the original CTfile counts after truncation.
    const lines = methanol.split('\n');
    lines[0] = 'Truncated';
    const truncated = [...lines.slice(0, block === 'atom' ? 5 : 6), 'M  END', ''].join('\n');
    const valid = `${methanol}\n$$$$\n`;
    const text = `${truncated}$$$$\n${valid}`;
    expect(readMolfile(truncated)).toBeNull();
    expect(pastedRecords(text)).toEqual({ records: [valid], skipped: 1, more: 0 });
    expect(readSdfMols(text).map((m) => m.name)).toEqual(['Methanol']);
  });
  it('rejects a V2000 record cut short in its bond block by the next record or a blank line (cross-check of the outside-review fixes)', () => {
    // Methanol with its one bond line missing and no M  END: the counts line still says 1 bond
    const cut = methanol.split('\n').slice(0, 6);
    cut[0] = 'Truncated';
    const valid = `${ethanol}\n$$$$\n`;
    expect(readMolfile([...cut, ''].join('\n'))).toBeNull();
    const text = `${cut.join('\n')}\n$$$$\n${valid}`;
    expect(readSdfMols(text).map((m) => m.name)).toEqual(['Ethanol']);
    expect(pastedRecords(text)).toEqual({ records: [valid], skipped: 1, more: 0 });
  });
  it('rejects a V3000 record cut short before END ATOM or END BOND, and keeps the next record (cross-check of the outside-review fixes)', () => {
    // V3000 connection table written by hand (BIOVIA CTfile Formats): methanol, C and O, one single bond
    const v3 = (name: string, end: number) => [
      name, '  test', '', '  0  0  0     0  0            999 V3000',
      'M  V30 BEGIN CTAB', 'M  V30 COUNTS 2 1 0 0 0', 'M  V30 BEGIN ATOM', 'M  V30 1 C 0 0 0 0', 'M  V30 2 O 1.3 0.75 0 0',
      'M  V30 END ATOM', 'M  V30 BEGIN BOND', 'M  V30 1 1 1 2', 'M  V30 END BOND', 'M  V30 END CTAB', 'M  END',
    ].slice(0, end).join('\n');
    const whole = `${v3('Methanol', 15)}\n$$$$\n`;
    for (const end of [8, 10, 12]) {
      const text = `${v3('Truncated', end)}\n$$$$\n${whole}`;
      expect(readSdfMols(text).map((m) => m.name)).toEqual(['Methanol']);
    }
    // a whole V3000 record that leaves out only its M  END line does not swallow the record after it
    expect(readSdfMols(`${v3('First', 14)}\n$$$$\n${whole}`).map((m) => m.name)).toEqual(['First', 'Methanol']);
  });
  it('pastes at most a hundred structures, and says how to get the rest', () => {
    const many = Array.from({ length: MAX_PASTED_RECORDS + 5 }, () => `${methanol}\n$$$$\n`).join('');
    const got = pastedRecords(many);
    expect(got.records).toHaveLength(MAX_PASTED_RECORDS);
    expect(got.more).toBe(5);
    expect(pastedRecordsNote(got)).toMatch(/^Only the first 100 of 105 structures were pasted \(open the SD file with File ▸ Open/);
  });
  it('two records that each have stereo group &1 stay two groups, even asked to keep numbers', () => {
    // a V3000 record (BIOVIA CTfile Formats, enhanced stereo collection MDLV30/STERAC1) of
    // 2-butanol, C2 its stereocentre, with a wedge to make it one
    const v3 = (name: string) => [name, '  test', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', 'M  V30 COUNTS 5 4 0 0 0', 'M  V30 BEGIN ATOM',
      'M  V30 1 C 0 0 0 0', 'M  V30 2 C 1.3 0.75 0 0', 'M  V30 3 O 1.3 2.25 0 0', 'M  V30 4 C 2.6 0 0 0', 'M  V30 5 C 3.9 0.75 0 0', 'M  V30 END ATOM',
      'M  V30 BEGIN BOND', 'M  V30 1 1 1 2', 'M  V30 2 1 2 3 CFG=1', 'M  V30 3 1 2 4', 'M  V30 4 1 4 5', 'M  V30 END BOND',
      'M  V30 BEGIN COLLECTION', 'M  V30 MDLV30/STERAC1 ATOMS=(1 2)', 'M  V30 END COLLECTION', 'M  V30 END CTAB', 'M  END'].join('\n');
    const doc = new Doc();
    doc.edit('Paste', () => { addMolfileRow(doc, [v3('a'), v3('b')], 0, 0, { keepGroups: true }); });
    const groups = [...doc.atoms.values()].filter((a) => a.enhStereo?.type === 'and').map((a) => a.enhStereo!.group);
    expect(groups).toHaveLength(2);
    expect(new Set(groups).size).toBe(2);
  });
});
