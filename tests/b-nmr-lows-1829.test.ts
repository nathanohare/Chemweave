// no source needed: the shifts, couplings and solvents below are made-up numbers in the shape of a report's text; the tests are of how the text is read
import { describe, expect, it } from 'vitest';
import { parsePeakLists } from '../src/chem/nmr/check';
import { couplings, peaks, solventOf } from '../src/si/nmr';

const H = '1H NMR (400 MHz, CDCl3) δ ', C = '13C NMR (101 MHz, CDCl3) δ ';
/** The shifts Check NMR Data and the SI Project read, list by list for the first. */
const checked = (t: string) => parsePeakLists(t).map((l) => l.peaks.map((p) => p.value));
const listed = (t: string) => peaks(t).map((p) => p.shift);
const both = (t: string, shifts: number[]) => { expect(checked(t), t).toEqual([shifts]); expect(listed(t), t).toEqual(shifts); };

describe('NMR report lows, 2026-12-23', () => {
  it('a whole-number shift with only its atom label starts a list', () => {
    both('13C NMR (101 MHz, CDCl3) 170 (C=O), 128 (2C)', [170, 128]);
  });
  it('a compound number with a group or solvent in brackets starts none', () => {
    for (const lead of ['of 3 (Ph)', 'for 3 (Ar)', 'of 3 (CO2Me)']) {
      const t = `1H NMR ${lead}, 400 MHz, CDCl3: 7.26 (s, 1H), 2.10 (s, 3H)`;
      both(t, [7.26, 2.1]);
      expect(parsePeakLists(t)[0].sf).toBe(400);
    }
    expect(listed('13C NMR (101 MHz, CDCl3) 12 (Ph), 170.5, 128.4')).toEqual([170.5, 128.4]);
  });
  it('the numbers of a ratio are no shifts', () => {
    both(`${H}7.26 (s, 1H), dr 3:1, 2.10 (s, 3H)`, [7.26, 2.1]);
    both('1H NMR (400 MHz, CDCl3) dr 3:1 (major) 7.26 (s, 1H), 2.10 (s, 3H)', [7.26, 2.1]);
    both('1H NMR dr 3:1 (major/minor) δH7.26 (s, 1H), 2.10 (s, 3H)', [7.26, 2.1]);
    both('13C NMR (101 MHz) δ 170.5, 9:1 CDCl3/CD3OD, 21.0', [170.5, 21]);
    both('13C NMR (101 MHz) CDCl3/CD3OD/D2O 9.5:0.5:0.1 170.5, 21.0', [170.5, 21]);
    both('13C NMR (101 MHz) CDCl₃/CD₃OD 9.5:0.5 170.5, 21.0', [170.5, 21]);
  });
  it('the first shift after a ratio and its colon is kept', () => {
    for (const ratio of ['9.5:0.5', '95.0:5.0', '9.5/0.5']) both(`13C NMR (101 MHz) CDCl3/CD3OD ${ratio}: 77.0, 49.0, 21.0`, [77, 49, 21]);
    both(`${H}7.26 (s, 1H), 2.10 (s, 3H); dr = 10:1.`, [7.26, 2.1]);
  });
  it('two shifts with a slash are no ratio, and a ratio in brackets stays in the details', () => {
    expect(listed(`${H}E/Z 7.26/7.10 (s, 1H), 2.10 (s, 3H)`)).toEqual([7.26, 7.1, 2.1]);
    expect(peaks(`${H}7.26 (s, 1H, dr = 95:5), 2.10 (s, 3H)`)[0].details).toBe('s, 1H, dr = 95:5');
  });
  it('a number too large for a carbon is passed over', () => {
    both(`${C}1234, 170, 128, 21`, [170, 128, 21]);
    both(`${C}170, 1234, 128, 21`, [170, 128, 21]);
    // (a carbene's or a metal carbonyl's stays, and so does another nucleus's)
    expect(listed(`${C}310, 171, 60`)).toEqual([310, 171, 60]);
    expect(listed('195Pt NMR (86 MHz, CDCl3) δ -4500')).toEqual([-4500]);
  });
  it('the fragments of a mass spectrum after the shifts are none', () => {
    expect(checked(`${C}171, 128, 21, 310, 105, 77`)).toEqual([[171, 128, 21]]);
    expect(checked(`${C}171.2, 128.4, 21.0, 310, 105, 77`)).toEqual([[171.2, 128.4, 21]]);
    // (a list from low to high goes on)
    expect(checked(`${C}14, 22, 280, 128, 170`)).toEqual([[14, 22, 128, 170]]);
  });
  it('atom labels before their shifts are none', () => {
    for (const [a, b] of [['C-1′:', 'C-2′:'], ['C1″:', 'C2″:'], ['C1–C3:', 'C4:'], ['C1 and C3:', 'C4:'], ['C1 –', 'C2 –'], ['Cq 1:', 'Cq 2:'], ['CH3-1:', 'CH2-2:']]) both(`${C}${a} 171.36, ${b} 60.5`, [171.36, 60.5]);
    both(`${C}C 1 171, C 2 60, C 3 21`, [171, 60, 21]);
    both(`${C}C1, C2: 128.4`, [128.4]);
    // (a range of a proton's shifts is one)
    expect(peaks('1H NMR (400 MHz, CDCl3) δH7 – 6.8 (m, 5H)')[0]).toMatchObject({ shift: 7, end: 6.8 });
    expect(peaks('13C NMR (101 MHz, CDCl3) δC77 – 76.5 (m), 21.0')[0]).toMatchObject({ shift: 77, end: 76.5 });
  });
  it('a compound number with a note after it is no peak', () => {
    for (const lead of ['of 3 (1H, 298 K)', 'of 3 (t, 2 h)', '3 (298 K)', 'of 3 (d₆-DMSO):']) both(`1H NMR (400 MHz, CDCl3) ${lead} 7.26 (s, 1H), 2.10 (s, 3H)`, [7.26, 2.1]);
  });
  it('the first peak after "major isomer" is read', () => {
    both('1H NMR (400 MHz, CDCl3) major isomer 7 (ArH, 2H, br), 2 (CH3, 3H)', [7, 2]);
    both('1H NMR (400 MHz, CDCl3) major isomer 7.26 (ArH, 2H), 2.10 (CH3, 3H)', [7.26, 2.1]);
  });
  it('two reports of whole numbers stay apart', () => {
    for (const d of [' (CO2Me)', ' (Ar)', '']) {
      const l = parsePeakLists(`13C NMR (101 MHz, CDCl3) δC170${d}, 128${d}, 52${d}. 13C NMR (126 MHz, DMSO-d6) δC171${d}, 129${d}, 53${d}`);
      expect(l.map((x) => [x.sf, x.solvent, x.peaks.map((p) => p.value)]), d).toEqual([[101, 'CDCl3', [170, 128, 52]], [126, 'DMSO-d6', [171, 129, 53]]]);
    }
    expect(checked('13C NMR (101 MHz, CDCl3) 170 (CO2Me), 52 (CO2Me). 13C NMR (126 MHz, DMSO-d6) 171 (CO2Me), 53 (CO2Me)')).toEqual([[170, 52], [171, 53]]);
  });
  it('a heading with no peaks keeps its frequency and solvent to itself', () => {
    const l = parsePeakLists('1H NMR (400 MHz, CDCl3), compound 3 (major isomer). 1H NMR (500 MHz, DMSO-d6) δ 8.1 (s, 1H)');
    expect(l.map((x) => [x.sf, x.solvent, x.peaks.length])).toEqual([[500, 'DMSO-d6', 1]]);
    // (a report it cites is no report of its own)
    for (const cited of [', in accordance with published 1H NMR (500 MHz, CD3OD) values:', ' (see also 1H NMR (500 MHz, C6D6) in the SI)']) {
      expect(parsePeakLists(`1H NMR (400 MHz, CDCl3)${cited} δ 7.26 (s, 1H)`).map((x) => [x.sf, x.solvent]), cited).toEqual([[400, 'CDCl3']]);
    }
  });
  it('after a bracket never closed, shifts are read and couplings are none', () => {
    both(`${C}171.2, 79.9 (t-Bu, 52.3, 28.4`, [171.2, 79.9, 52.3, 28.4]);
    both(`${H}3.50 (dd, J = 8.0 Hz, 2.0(1) Hz, 2H, 1.20 (s, 3H)`, [3.5, 1.2]);
    both(`${H}3.50 (dd, J = 8.0 Hz, 2.0, 2.0, 1H, 1.20 (s, 3H)`, [3.5, 1.2]);
  });
  it('D2O the sample was shaken with is not its solvent', () => {
    for (const note of ['signal disappears on D2O addition', 'exch. with D2O', 'shaken with D2O', 'signal disappears on addition of D2O']) expect(solventOf(`1H NMR (400 MHz) δ 7.26 (s, 1H), 5.1 (br s, 1H), ${note}`), note).toBe('');
    for (const head of ['DMSO, D2O exchange', 'D2O exchange, DMSO']) {
      const t = `1H NMR (400 MHz, ${head}) δ 7.26 (s, 1H)`;
      expect(solventOf(t)).toBe('DMSO-d6');
      expect(parsePeakLists(t)[0].solvent).toBe('DMSO-d6');
    }
    // (where nothing else is named, it is)
    for (const head of ['addition of TSP in D2O', '90% H2O, 10% D2O added', 'D2O exchange']) expect(solventOf(`1H NMR (400 MHz, ${head}) δ 7.26 (s, 1H)`), head).toBe('D2O');
    expect(solventOf('1H NMR (400 MHz, D2O) δ 7.26 (s, 1H), exchangeable protons not seen')).toBe('D2O');
    expect(solventOf('1H NMR (400 MHz, CDCl3 + D2O) δ 7.26 (s, 1H)')).toBe('CDCl3');
  });
  it('a literature solvent before a colon is not the solvent', () => {
    expect(solventOf('13C NMR (101 MHz) cf. lit. CDCl3: δ 170.5, 21.0')).toBe('');
  });
  it('a coupling with its uncertainty is read', () => {
    expect(parsePeakLists(`${H}7.26 (d, J = 12.0(2) Hz, 1H)`)[0].peaks[0].j).toEqual([12]);
    expect(parsePeakLists(`${H}7.26 (dd, J = 8.0(2), 3.1(1) Hz, 1H)`)[0].peaks[0].j).toEqual([8, 3.1]);
    expect(couplings('(dd, J = 8.0(2), 3.1(1) Hz, 1H)').map((c) => c.value)).toEqual([8, 3.1]);
    expect(couplings('(d, J = 245.0(5) Hz, 2C)').map((c) => c.value)).toEqual([245]);
  });
  it('a range after "δ H" and two shifts with a slash are read', () => {
    const p = parsePeakLists('1H NMR (400 MHz, CDCl3) δ H7.40-7.20 (m, 5H), 2.10 (s, 3H)')[0].peaks;
    expect(p.map((x) => [x.hi, x.lo, x.n])).toEqual([[7.4, 7.2, 5], [2.1, 2.1, 3]]);
    both('13C NMR (101 MHz, CDCl3) δC170/169', [170, 169]);
    both('13C NMR (101 MHz, CDCl3) δC171/170 (rotamers), 21', [171, 170, 21]);
    both(`${C}156/155, 80/79, 28`, [156, 155, 80, 79, 28]);
  });
  it('a whole-number shift before a labeled one is kept', () => {
    both('13C NMR (101 MHz, CDCl3) δC170, C2: 128.4, C3: 21.0', [170, 128.4, 21]);
    both('13C NMR (101 MHz, CDCl3) δC77, C2: 128.4, C3: 21.0', [77, 128.4, 21]);
  });
  it('long texts of ratios, labels and exchanges are read quickly', () => {
    const t0 = performance.now();
    for (const x of ['dr 3:1, ', 'dr (', 'C1, 171.36, ', 'C 1 171, ', '9:1 CDCl3/CD3OD, ', 'exch on D2O ', 'J = 8.0(2), ', '1:2:']) { const t = H + x.repeat(20000); checked(t); listed(t); solventOf(t); couplings(t); }
    // (with room for a slow machine)
    expect(performance.now() - t0).toBeLessThan(30000);
  }, 60000);
});
