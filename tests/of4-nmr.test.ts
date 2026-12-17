// Outside review of PRs 1262 and 1269 (NMR report reading): one describe per Fixed line of changes/b-of4-nmr.md, in its order.
// Reports and structures are written here; no file made by another program is used.
// Chemistry sources: the formulas of the deuterated solvents (CDCl3, DMSO-d6, CD3OD, CD2Cl2, D2O); the residual and
// impurity shifts of acetone in benzene-d6 (1.55) and in DMSO-d6 (2.09) and in CDCl3 (2.17): Organometallics 2010, 29, 2176,
// doi:10.1021/om100106e, Table 1; the 18-electron rule applies to the d block, not to a main-group atom such as aluminum
// (Inorganic Chemistry, 5th ed., Pearson, 2014, chapter on organometallic chemistry).
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { parsePeakLists } from '../src/chem/nmr/check';
import { peakCount } from '../src/chem/nmr/peak-details';
import { reportFrequency } from '../src/chem/nmr/frequency';
import { importedPeaks, reportSolvent } from '../src/chem/nmr/known-peaks';
import { peaks, solventOf, integration, multiplicity } from '../src/si/nmr';
import { nmrConditions } from '../src/si/spectra';
import { openProject } from './review-batch06-helpers';

const newDoc = () => { const d = new Doc(); d.style = { ...ACS_1996 }; return d; };
const shifts = (text: string) => parsePeakLists(text).map((l) => l.peaks.map((p) => p.value));

async function compoundWith(nucleus: string, text: string) {
  const { p } = await openProject();
  const c = p.compounds[0];
  c.data.fields = [{ key: 'nmr' }];
  c.data.values = { nmr: [{ id: 'r1', nucleus, text }] };
  return { p, c };
}

describe('SI Project ▸ the solvent of a report with no header is the first one named, not one after "in"', () => {
  it('keeps [D6]-DMSO when a later "exchanges in D2O" follows', () => {
    expect(solventOf('1H NMR [D6]-DMSO + D2O δ 7.26 (s, 1H), 5.1 (s, 1H, exchanges in D2O)')).toBe('DMSO-d6');
    expect(solventOf('1H NMR δ 7.26 (s, 1H); acetone-d6 was used, lit. in CD3OD')).toBe('acetone-d6');
  });
  it('still reads the solvent after "in" inside the header', () => {
    expect(solventOf('1H NMR (400 MHz, 10% CD3OD in CDCl3) δ 7.26 (s, 1H)')).toBe('CDCl3');
  });
});

describe('SI spectrum pages ▸ the header names the solvent after "in" when a report writes two', () => {
  it('prints CDCl₃ for "10% [D4]-methanol in CDCl3" written in the preamble', async () => {
    const { c } = await compoundWith('1H', '1H NMR 400 MHz, 10% [D4]-methanol in CDCl3: 7.26 (s, 1H)');
    expect(nmrConditions(c, '1H')).toEqual(['400 MHz', 'CDCl₃']);
  });
});

describe('Check NMR Data ▸ the label of a J between two nuclei does not give a count of H', () => {
  it('reads 2H after "J F/1H", "J F‒1H", "J {1H-19F}", "J_{F;1H}" and "J F-1H"', () => {
    for (const label of ['F/1H', 'F\u20121H', '{1H-19F}', '_{F;1H}', 'F-1H', '1H-19F', '1H,19F']) {
      expect(peakCount(`d, J ${label} = 47.4 Hz, 2H`, 'H'), label).toBe(2);
    }
    expect(peakCount('d, J_{F;1H} 7.5 Hz, 2H', 'H')).toBe(2);
    // (a coupling with no label and a count of 1H alone stay as written)
    expect(peakCount('d, J = 7.5 Hz, 1H', 'H')).toBe(1);
    expect(peakCount('s, 1H', 'H')).toBe(1);
  });
  it('gives the count in a peak list', () => {
    const l = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 7.26 (d, J F/1H 7.5 Hz, 2H), 2.10 (s, 3H)')[0];
    expect(l.peaks.map((p) => p.n)).toEqual([2, 3]);
    expect(integration({ shift: 7.26, end: null, details: 'd, J {1H-19F} = 47.4 Hz, 2H' })).toBe(2);
  });
});

describe('Check NMR Data ▸ two lists of whole numbers with no δ stay two lists', () => {
  it('keeps each list its own frequency and solvent', () => {
    const lists = parsePeakLists('1H NMR (400 MHz, CDCl3) 7 (s, 1H). 1H NMR (500 MHz, DMSO-d6) 8 (s, 2H).');
    expect(lists.map((l) => [l.sf, l.solvent, l.peaks.length])).toEqual([[400, 'CDCl3', 1], [500, 'DMSO-d6', 1]]);
  });
});

describe('Check NMR Data ▸ a temperature or a ratio in the heading does not split it from its list', () => {
  it('keeps the frequency and solvent with a decimal temperature before "δH"', () => {
    const l = parsePeakLists('1H NMR of 3 (major isomer), 25.0 °C, 400 MHz, CDCl3 δH 7.26 (s, 1H), 2.10 (s, 3H)');
    expect(l).toHaveLength(1);
    expect([l[0].sf, l[0].solvent, l[0].peaks.length]).toEqual([400, 'CDCl3', 2]);
  });
  it('keeps them with a colon in a ratio before "of 3 (major isomer) δH"', () => {
    const l = parsePeakLists('1H NMR (400 MHz, CDCl3), dr 3:1, of 3 (major isomer) δH 7.26 (s, 1H), 2.10 (s, 3H)');
    expect(l).toHaveLength(1);
    expect([l[0].sf, l[0].solvent, l[0].peaks.length]).toEqual([400, 'CDCl3', 2]);
  });
});

describe('Check NMR Data ▸ "of 3 (major isomer)" after a decimal temperature is no peak', () => {
  it('reads only the shifts of "25.0 °C, of 3 (major isomer): 7.26 (s, 1H), 2.10 (s, 3H)"', () => {
    expect(shifts('1H NMR (400 MHz, CDCl3, 25.0 °C, of 3 (major isomer): 7.26 (s, 1H), 2.10 (s, 3H).')).toEqual([[7.26, 2.1]]);
    expect(shifts('1H NMR 400 MHz, CDCl3, 25.0 °C, of 3 (major isomer): 7.26 (s, 1H), 2.10 (s, 3H).')).toEqual([[7.26, 2.1]]);
  });
});

describe('Check NMR Data ▸ a peak whose bracket is never closed keeps its multiplicity and ends there', () => {
  it('reads the s after "J(H,P) = 12 Hz" and not a pentet, with the next peak apart', () => {
    const l = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 7.26 (2H, J(H,P) = 12 Hz, s (broad), 1.20 (s, 3H)')[0];
    expect(l.peaks.map((p) => [p.value, p.mult, p.n])).toEqual([[7.26, 's', 2], [1.2, 's', 3]]);
    expect(l.peaks[0].j).toEqual([12]);
  });
  it('adds no phantom 13C peak at the value of "J(C,P) = 245.0 Hz" at the end of the text', () => {
    expect(shifts('13C NMR (101 MHz, CDCl3) δ 162.3 (d, J(C,P) = 245.0 Hz')).toEqual([[162.3]]);
  });
});

describe('SI Project ▸ a peak whose bracket is never closed keeps its multiplicity and count', () => {
  it('reads "d" and 2H from "7.26 (d, J = 8 Hz, 2H" and stops at the next peak', () => {
    const got = peaks('1H NMR (400 MHz, CDCl3) δ 7.26 (d, J = 8 Hz, 2H, 1.25 (s, 3H)');
    expect(got.map((p) => p.shift)).toEqual([7.26, 1.25]);
    expect(multiplicity(got[0])).toBe('d');
    expect(integration(got[0])).toBe(2);
    expect(integration(got[1])).toBe(3);
  });
});

describe('Knowledge Base ▸ impurity columns headed "1H benzene (d6)" give their peaks for C6D6', () => {
  it('reads the column of a table of impurities in benzene-d6', () => {
    const tables = JSON.stringify([{
      id: 't1', title: 'Example impurities',
      columns: [{ key: 'c', label: 'Compound' }, { key: 'a', label: '1H benzene (d6)', shift: '1H' }],
      rows: [{ c: 'Acetone', a: '1.55' }],
    }]);
    expect(importedPeaks(tables, 'C6D6', '1H').map((p) => [p.name, p.shift])).toEqual([['Acetone', 1.55]]);
    expect(importedPeaks(tables, 'CDCl3', '1H')).toEqual([]);
  });
});

describe('Knowledge Base ▸ a Solvent cell written "d-DMSO" or "d-acetone" gives its rows', () => {
  it('takes the rows of the cells for DMSO-d6 and acetone-d6 only', () => {
    const tables = JSON.stringify([{
      id: 't2', title: 'Example impurities',
      columns: [{ key: 'c', label: 'Compound' }, { key: 's', label: 'Solvent' }, { key: 'h', label: '1H', shift: '1H' }],
      rows: [{ c: 'Acetone', s: 'd-DMSO', h: '2.09' }, { c: 'Acetone', s: 'CDCl3', h: '2.17' }],
    }]);
    expect(importedPeaks(tables, 'DMSO-d6', '1H').map((p) => p.shift)).toEqual([2.09]);
    expect(importedPeaks(tables, 'CDCl3', '1H').map((p) => p.shift)).toEqual([2.17]);
  });
});

describe('Check NMR Data ▸ a header solvent written "d-MeOH" or "d-DCM" is read', () => {
  it('reads CD3OD and CD2Cl2 from the header', () => {
    expect(reportSolvent('1H NMR (400 MHz, d-MeOH) δ 7.2 (s, 1H)')?.solvent).toBe('CD3OD');
    expect(reportSolvent('1H NMR (400 MHz, d-DCM) δ 7.2 (s, 1H)')?.solvent).toBe('CD2Cl2');
    expect(parsePeakLists('1H NMR (400 MHz, d-MeOH) δ 7.2 (s, 1H)')[0].solvent).toBe('CD3OD');
  });
});

describe('NMR frequency ▸ "600 MHzs" in a bracketed header is no frequency', () => {
  it('reads none from the header', () => {
    expect(reportFrequency('1H NMR (600 MHzs, CDCl3) δ 7.2 (s, 1H)')).toBeNull();
    expect(parsePeakLists('1H NMR (600 MHzs, CDCl3) δ 7.2 (s, 1H)')[0].sf).toBeUndefined();
    expect(reportFrequency('1H NMR (600 MHz, CDCl3) δ 7.2 (s, 1H)')).toBe('600');
  });
});

describe('Analysis ▸ the electron count of a grouped salt lists only d-block metals with ligands', () => {
  it('gives no count for the aluminum of [AlCl4]- nor the sodium of its counterion', async () => {
    const at = '../src/chem/electrons';
    const { countSaltElectrons } = await import(/* @vite-ignore */ at) as typeof import('../src/chem/electrons');
    const d = newDoc();
    const ids: number[] = [];
    d.edit('Draw', () => {
      const al = d.addAtom(0, 0, 13, { charge: -1 }).id;
      ids.push(al);
      for (const [x, y] of [[20, 0], [-20, 0], [0, 20], [0, -20]] as const) { const cl = d.addAtom(x, y, 17).id; d.addBond(al, cl, 1); ids.push(cl); }
      ids.push(d.addAtom(80, 0, 11, { charge: 1 }).id);
    });
    expect(countSaltElectrons(d, ids)).toEqual([]);
  });
});
