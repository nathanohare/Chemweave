// Text pasted from another program onto a sheet or into the Chart Pane is split at tabs only, as Excel's Paste
// does: a single column copied from Excel comes as lines with no tabs, and a cell holding a comma stays one cell.
// Placeholder text, not chemistry.
import { describe, it, expect } from 'vitest';
import { parsePasted } from '../src/sheet/csv';

describe('pasted text', () => {
  it('a single column from Excel with commas in its cells stays one column', () => {
    expect(parsePasted('Run 1, repeat\r\nRun 2, repeat\r\nRun 3\r\n')).toEqual([['Run 1, repeat'], ['Run 2, repeat'], ['Run 3']]);
  });
  it('semicolons do not split either', () => {
    expect(parsePasted('1,5;2,5\r\n3,5;4,5\r\n')).toEqual([['1,5;2,5'], ['3,5;4,5']]);
  });
  it('tabs split cells (a block copied from Excel)', () => {
    expect(parsePasted('x\ty, z\r\n1\t2\r\n')).toEqual([['x', 'y, z'], ['1', '2']]);
  });
});
