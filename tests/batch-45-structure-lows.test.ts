// Coordinators batch #1229 (structure chemistry and others, low): the focal reference after Align Left, a molfile whose title starts "M  END", and the cell-block
// test on a long run of spaces. Drawings are made up here in code.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { focalReference } from '../src/chem/focal';
import { molfileProblems } from '../src/si/live-si';
import { isCellBlock } from '../src/ui/paste-cells';
import { readSdRecords } from '../src/io/sheet-files';

describe('focal reference: two structures at the same x after Align Left', () => {
  it('takes the higher one, not the one drawn first', () => {
    const doc = new Doc(), L = doc.style.bondLength;
    let low = new Set<number>(), high = new Set<number>();
    doc.edit('draw', () => {
      // drawn first, a bond length lower; both start at x = 0
      const a = doc.addAtom(0, L), b = doc.addAtom(L, L); doc.addBond(a.id, b.id); low = new Set([a.id, b.id]);
      const c = doc.addAtom(0, 0), d = doc.addAtom(L, 0.5 * L); doc.addBond(c.id, d.id); high = new Set([c.id, d.id]);
    });
    expect(focalReference(doc, [low, high])).toBe(high);
    expect(focalReference(doc, [high, low])).toBe(high);
    // (and with Align Left's rounding: the higher one starting a hair to the right)
    doc.edit('nudge', () => { for (const id of high) { const a = doc.atoms.get(id)!; doc.updateAtom(id, { x: a.x + 1e-12 }); } });
    expect(focalReference(doc, [low, high])).toBe(high);
  });
});

describe('SI Structure: a molfile whose title line starts with M  END', () => {
  it('still refuses an atom list, as a query (BIOVIA CTfile Formats 2020, M  ALS)', () => {
    // two atoms, the first an atom list [C,N] written as an M  ALS line (BIOVIA CTfile Formats 2020:
    // the header block is three lines, the counts line the fourth, and M  ALS an atom list property)
    const mol = ['M  END title', '  Example', '', '  2  1  0  0  0  0  0  0  0  0999 V2000',
      '    0.0000    0.0000    0.0000 L   0  0  0  0  0  0  0  0  0  0  0  0',
      '    1.5000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
      '  1  2  1  0', 'M  ALS   1  2 F C   N   ', 'M  END'].join('\n');
    expect(molfileProblems(mol).join(' ')).toMatch(/atom list/);
    // (and one with no M  END of its own after that title is said to have none)
    expect(molfileProblems(mol.replace(/\nM {2}END$/, '').replace(/\nM {2}ALS[^\n]*/, '')).join(' ')).toMatch(/no "M {2}END" line/);
  });
});

describe('pasted text: a cell block test on a long run of spaces', () => {
  it('answers at once for 100,000 spaces between two words', () => {
    const text = `a${' '.repeat(100000)}b`;
    const t = performance.now();
    expect(isCellBlock(text)).toBe(false);
    expect(isCellBlock(`a\t${' '.repeat(100000)}\n`)).toBe(true);
    // (the end-anchored pattern took about n²/2 steps: seconds for this many)
    expect(performance.now() - t).toBeLessThan(500);
  });
});

describe('SD files: a record whose title line starts with M  END', () => {
  it('keeps the whole structure, not only its title (BIOVIA CTfile Formats 2020: a three-line header, then the counts line)', () => {
    const rec = ['M  END title', '  Example', '', '  2  1  0  0  0  0  0  0  0  0999 V2000',
      '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
      '    1.5000    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0',
      '  1  2  1  0', 'M  END', '> <ID>', 'X-1', '', '$$$$', ''].join('\n');
    const { records, truncated } = readSdRecords(rec);
    expect(truncated).toBe(0);
    expect(records[0].molblock.split('\n')).toHaveLength(8);
    expect(records[0].data).toEqual([['ID', 'X-1']]);
  });
});
