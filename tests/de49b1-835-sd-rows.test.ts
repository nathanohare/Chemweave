// An SD file with more records than a sheet has rows: the records that fit are opened, and the
// rest are said to be left out (as a CSV file's extra rows are). The sheet's last row is made
// small here, so the test needs a handful of records rather than a million.

import { describe, it, expect, vi } from 'vitest';

vi.mock('../src/sheet/refs', async (orig) => ({ ...(await orig<typeof import('../src/sheet/refs')>()), MAX_ROWS: 4 }));

const { readSdf } = await import('../src/io/sheet-files');

/** A molfile for methane (one carbon, no bonds), titled `name`, with a data item. */
const record = (name: string) => `${name}\n  Example\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\nM  END\n> <Code>\n${name}\n\n$$$$\n`;

describe('An SD file read into a sheet', () => {
  it('stops at the sheet’s last row and says how many records were left out', () => {
    const text = ['m1', 'm2', 'm3', 'm4', 'm5'].map(record).join('');
    const { book, warnings } = readSdf(text, 'Sheet1');
    const s = book.sheets[0];
    // a header row and three records fill the four rows
    expect(s.lastRow).toBe(3);
    expect(s.value(3, 1)).toBe('m3');
    expect(warnings.some((w) => /2 records were not opened/.test(w))).toBe(true);
  });
  it('says "1 record was" for one record left out, and nothing when every record fits', () => {
    expect(readSdf(['m1', 'm2', 'm3', 'm4'].map(record).join(''), 'Sheet1').warnings.some((w) => /1 record was not opened/.test(w))).toBe(true);
    const fits = readSdf(['m1', 'm2', 'm3'].map(record).join(''), 'Sheet1');
    expect(fits.book.sheets[0].value(3, 1)).toBe('m3');
    expect(fits.warnings.some((w) => /not opened/.test(w))).toBe(false);
  });
});
