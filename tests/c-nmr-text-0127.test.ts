// Reports with counts and labels as chemistry papers print them. The shifts are made up for the test
// and only read back (no source needed: read as printed).
import { describe, expect, it } from 'vitest';
import { parsePeakReport } from '../src/chem/nmr/check';
import { readPeaks } from '../src/si/nmr';

const C = '13C NMR (101 MHz, CDCl3) δ ', H = '1H NMR (400 MHz, CDCl3) δ ';

describe('Check NMR Data', () => {
  it('counts the carbons of “128.4 (2×)” and “128.4 (CH, ×2)”', () => {
    const counts = (t: string): unknown[] => parsePeakReport(C + t).lists[0].peaks.map((p) => [p.lo, p.n]);
    for (const two of ['(2×)', '(×2)', '(2x)', '(x2)', '(CH, 2×)', '(2×, CH)', '(CH, ×2)', '(CH ×2)', '(d, J = 8.5 Hz, 2×)']) expect(counts(`171.2, 128.4 ${two}, 21.0.`), two).toEqual([[171.2, undefined], [128.4, 2], [21, undefined]]);
    expect(counts('128.4 (d, J = 8.5 Hz), 115.0 (C-2), 60.1 (2×CH2).')).toEqual([[128.4, undefined], [115, undefined], [60.1, 2]]);
  });
});

describe('the NMR check of an SI project', () => {
  it('takes no label before a shift for a shift, in “2-H, 6-H 7.10” and “C-2, C-6 128.4”', () => {
    const shifts = (t: string): number[] => readPeaks(t).peaks.map((p) => p.shift);
    for (const t of ['2-H, 6-H 7.10', 'H-2, H-6 7.10', '2-H, 6-H: 7.10', 'H-2 and H-6: 7.10', '2-H, 6-H:7.10', 'H-2′, H-6′ 7.10', '2′-H, 6′-H 7.10']) expect(shifts(`${H}${t} (d, 2H), 2.10 (s, 3H).`), t).toEqual([7.1, 2.1]);
    for (const t of ['C-2, C-6 128.4', 'C-2, C-6: 128.4', 'C-2/C-6 128.4', 'C-2, C-4, C-6 128.4', 'C-2′,6′ 128.4']) expect(shifts(`${C}145.0, ${t}, 21.0.`), t).toEqual([145, 128.4, 21]);
    expect(shifts(`${C}C-2, C-6 128.4, 21.0.`)).toEqual([128.4, 21]);
    expect(shifts(`${C}171, 128, 21.`)).toEqual([171, 128, 21]);
  });
});
