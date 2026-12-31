// A report with no number in a bracket but its header's is read without the rewrites for shifts in brackets: any other
// report, however it is spaced or labeled, is read as before.
import { describe, expect, it } from 'vitest';
import { plainReport } from '../src/chem/nmr/shift-labels';
import { readPeaks } from '../src/si/nmr';

const shifts = (text: string): number[] => (readPeaks(text, '13C').peaks as { shift?: number; ppm?: number }[]).map((p) => (p.shift ?? p.ppm)!);

describe('a shift in a bracket of a carbon report', () => {
  // (no source needed: made-up shifts)
  for (const spaces of ['', ' ', '   ', '    ', '     ', '\n    ', '\u00a0\u00a0\u00a0\u00a0']) {
    it(`is read after ${JSON.stringify(spaces)}`, () => {
      expect(shifts(`13C NMR (101 MHz, CDCl3) δ 170.5, Boc (${spaces}28.3), 14.1`)).toEqual([170.5, 28.3, 14.1]);
      expect(shifts(`13C NMR (101 MHz, CDCl3) δ 170.5, ArC (${spaces}140.2, 128.4)`)).toEqual([170.5, 140.2, 128.4]);
      expect(shifts(`13C NMR (101 MHz, CDCl3) δ 170.5, ArC [${spaces}140.2, 128.4]`)).toEqual([170.5, 140.2, 128.4]);
    });
  }

  it('is read after "ca." or "~"', () => {
    for (const about of ['~', '~  ', 'ca. ', 'ca.  ']) expect(shifts(`13C NMR (101 MHz, CDCl3) δ 170.5, Boc (${about}28.3), 14.1`)).toEqual([170.5, 28.3, 14.1]);
  });

  it('leaves a count or place before "NMR (400 MHz" out of the shifts', () => {
    expect(shifts('13C NMR (101 MHz, CDCl3) δ 170.5, 2-NMR (400.13 MHz), 128.0')).toEqual([170.5, 128]);
    expect(plainReport('Data: 2×H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H)')).toContain('Data: H NMR');
  });

  it('is not looked for in a report with none, whose text stays the same', () => {
    const plain = '13C NMR (101 MHz, CDCl3) δ 170.5, 128.4, 14.1';
    expect(plainReport(plain)).toBe(plain);
    expect(shifts(plain)).toEqual([170.5, 128.4, 14.1]);
  });
});
