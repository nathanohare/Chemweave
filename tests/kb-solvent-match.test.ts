// @vitest-environment jsdom
//
// Coordinators #1140 (#1094): Knowledge Base's solventColumn and matchSolvent share the solvent
// name list and heading/subscript normalization of src/chem/nmr/known-peaks.ts.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KnowledgeBaseWindow, matchSolvent, type KnowledgeBaseHost } from '../src/ui/knowledge-base';
import { importedPeaks, knownPeaks, residualPeaks } from '../src/chem/nmr/known-peaks';
import type { KbTable } from '../src/kb/tables';

const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };

const NMR_SOLVENT_KEY = 'chem-illustrator.kb.nmrSolvent';

beforeEach(() => {
  try { localStorage.removeItem(NMR_SOLVENT_KEY); } catch { /* ignore */ }
});

afterEach(() => {
  document.body.replaceChildren();
  try { localStorage.removeItem(NMR_SOLVENT_KEY); } catch { /* ignore */ }
});

describe('Knowledge Base ▸ NMR solvent matching and normalization', () => {
  it('normalizes subscript digits and Unicode hyphens in matchSolvent', () => {
    const plain = ['CDCl3', 'DMSO-d6', 'CD3OD', 'CD3CN'];
    expect(matchSolvent(plain, 'CDCl₃')).toBe('CDCl3');
    expect(matchSolvent(plain, 'DMSO-d₆')).toBe('DMSO-d6');
    expect(matchSolvent(plain, 'DMSO\u2011d₆')).toBe('DMSO-d6');
    expect(matchSolvent(plain, '(CD₃)₂SO')).toBe('DMSO-d6');
    expect(matchSolvent(plain, 'CD₃OD')).toBe('CD3OD');

    const sub = ['CDCl₃', 'DMSO-d₆', 'CD₃NO₂'];
    expect(matchSolvent(sub, 'CDCl3')).toBe('CDCl₃');
    expect(matchSolvent(sub, 'Chloroform-d')).toBe('CDCl₃');
    expect(matchSolvent(sub, 'CD3NO2')).toBe('CD₃NO₂');
    expect(matchSolvent(sub, '')).toBe(null);
  });

  it('shares solvent aliases between Knowledge Base matchSolvent and Check NMR Data', async () => {
    const values = ['CDCl3', 'DMSO-d6', 'CD3OD', 'THF-d8', 'Toluene-d8', 'Pyridine-d5', 'CD2Cl2'];
    // aliases from known-peaks.ts work in Knowledge Base matchSolvent
    expect(matchSolvent(values, 'MeOD')).toBe('CD3OD');
    expect(matchSolvent(values, 'MeOD-d₄')).toBe('CD3OD');
    expect(matchSolvent(values, 'deuterochloroform')).toBe('CDCl3');
    expect(matchSolvent(values, '[D₆]DMSO')).toBe('DMSO-d6');
    expect(matchSolvent(values, 'THF')).toBe('THF-d8');
    expect(matchSolvent(values, 'toluene')).toBe('Toluene-d8');
    expect(matchSolvent(values, 'pyridine')).toBe('Pyridine-d5');
    expect(matchSolvent(values, 'methylene chloride-d₂')).toBe('CD2Cl2');

    // aliases from Knowledge Base (plain chloroform, dimethyl sulfoxide-d6, C5D5N) work in known-peaks.ts
    // (residual 1H peaks: CHCl3 in CDCl3 7.26, H2O in CDCl3 1.56, DMSO-d5 in DMSO-d6 2.50, pyridine-d4 in
    // pyridine-d5 8.74: "NMR Chemical Shifts of Common Laboratory Solvents as Trace Impurities",
    // J. Org. Chem. 1997, 62, 7512-7515, doi:10.1021/jo971176v, Table 1)
    const solventRows = JSON.stringify([{
      id: 'user-aliases',
      title: 'Example solvents',
      columns: [{ key: 'c', label: 'Compound' }, { key: 's', label: 'Solvent' }, { key: 'h', label: '1H', shift: '1H' }],
      rows: [
        { c: 'Residual', s: 'Chloroform', h: '7.26' },
        { c: 'Residual', s: 'Dimethyl sulfoxide-d₆', h: '2.50' },
        { c: 'Residual', s: 'C₅D₅N', h: '8.74' },
      ],
    }]);
    expect(importedPeaks(solventRows, 'CDCl3', '1H').map((p) => p.shift)).toEqual([7.26]);
    expect(importedPeaks(solventRows, 'DMSO-d6', '1H').map((p) => p.shift)).toEqual([2.5]);
    expect(importedPeaks(solventRows, 'pyridine-d5', '1H').map((p) => p.shift)).toEqual([8.74]);

    // a chloroform-d column label and unlisted subscripted solvent names are recognized in importedPeaks
    // (acetone CH3 in CDCl3 2.17, in DMSO-d6 2.09: J. Org. Chem. 1997, 62, 7512-7515, Table 1;
    // the third column's 1.00 is a placeholder, not a shift)
    const perSol = JSON.stringify([{
      id: 'user-cols',
      title: 'Example columns',
      columns: [
        { key: 'c', label: 'Compound' },
        { key: 'a', label: '1H chloroform-d', shift: '1H' },
        { key: 'b', label: '1H DMSO-d₆', shift: '1H' },
        { key: 'd', label: '1H CD3NO2', shift: '1H' },
      ],
      rows: [{ c: 'Acetone', a: '2.17', b: '2.09', d: '1.00' }],
    }]);
    expect(importedPeaks(perSol, 'CDCl3', '1H').map((p) => p.shift)).toEqual([2.17]);
    expect(importedPeaks(perSol, 'CDCl₃', '1H').map((p) => p.shift)).toEqual([2.17]);
    expect(importedPeaks(perSol, 'CD₃NO₂', '1H').map((p) => p.shift)).toEqual([1]);

    // knownPeaks and residualPeaks accept subscripted and alias solvent names (CHCl3 7.26, H2O 1.56: J. Org. Chem. 1997, Table 1)
    expect(await knownPeaks('CDCl₃', '1H')).toContainEqual({ name: 'Residual CDCl₃', shift: 7.26 });
    expect(await knownPeaks('Chloroform-d', '1H')).toContainEqual({ name: 'Water', shift: 1.56 });
    expect(residualPeaks('CDCl₃', '1H')).toEqual([7.26]);
  });

  it('never takes a column of impurities, or a shift column named for one, as the solvent\'s', () => {
    // (residual CHCl3 7.26, C6H6 7.36, ethyl acetate CH3CO 2.05, acetone 2.17 in CDCl3; in DMSO-d6:
    // CHCl3 8.32, C6H6 7.37, ethyl acetate 1.99: J. Org. Chem. 1997, 62, 7512-7515, Table 1)
    const impurities = JSON.stringify([{
      id: 'user-contaminants', title: 'Example impurities',
      columns: [{ key: 'e', label: 'Entry' }, { key: 'c', label: 'Contaminant' }, { key: 'h', label: '1H', shift: '1H' }],
      rows: [{ e: '1', c: 'Chloroform', h: '7.26' }, { e: '2', c: 'Benzene', h: '7.36' }, { e: '3', c: 'Ethyl acetate', h: '2.05' }, { e: '4', c: 'Acetone', h: '2.17' }],
    }]);
    // every impurity, as before: the plain names are impurities here, not solvents
    expect(importedPeaks(impurities, 'CDCl3', '1H').map((p) => p.shift)).toEqual([7.26, 7.36, 2.05, 2.17]);
    expect(importedPeaks(impurities, 'C6D6', '1H').map((p) => p.shift)).toEqual([7.26, 7.36, 2.05, 2.17]);
    const transposed = JSON.stringify([{
      id: 'user-transposed', title: 'Example by solvent',
      columns: [{ key: 's', label: 'Solvent' }, { key: 'a', label: '1H Chloroform', shift: '1H' }, { key: 'b', label: '1H Benzene', shift: '1H' }, { key: 'c', label: '1H Ethyl acetate', shift: '1H' }],
      rows: [{ s: 'CDCl3', a: '7.26', b: '7.36', c: '2.05' }, { s: 'DMSO-d6', a: '8.32', b: '7.37', c: '1.99' }],
    }]);
    // the CDCl3 row, not the chloroform column of every row
    expect(importedPeaks(transposed, 'CDCl3', '1H').map((p) => p.shift)).toEqual([7.26, 7.36, 2.05]);
    expect(importedPeaks(transposed, 'DMSO-d6', '1H').map((p) => p.shift)).toEqual([8.32, 7.37, 1.99]);
    expect(importedPeaks(transposed, 'C6D6', '1H')).toEqual([]);
  });

  it('outside round 1: a first column headed Solvent listing impurities, Medium after Solvent, impurity columns named by formula', () => {
    // (placeholder shifts: these check which rows and columns are taken, not the values)
    const firstSolventImpurities = JSON.stringify([{
      id: 'user-first-solvent', title: 'Example impurities by solvent column',
      columns: [{ key: 's', label: 'Solvent' }, { key: 'a', label: '1H CD3NO2', shift: '1H' }, { key: 'b', label: '1H C2D2Cl4', shift: '1H' }],
      rows: [{ s: 'Chloroform', a: '1.00', b: '2.00' }],
    }]);
    // (a Chloroform row of a first column is an impurity, never the CDCl3 report's solvent)
    expect(importedPeaks(firstSolventImpurities, 'CDCl3', '1H')).toEqual([]);
    const solventThenMedium = JSON.stringify([{
      id: 'user-solvent-medium', title: 'Example solvent and medium',
      columns: [{ key: 's', label: 'Solvent' }, { key: 'm', label: 'Medium' }, { key: 'h', label: '1H', shift: '1H' }],
      rows: [{ s: 'CDCl3', m: 'solution', h: '1.00' }, { s: 'DMSO-d6', m: 'solution', h: '2.00' }],
    }]);
    // (the Solvent column of NMR solvents, not the later Medium one)
    expect(importedPeaks(solventThenMedium, 'CDCl3', '1H').map((p) => p.shift)).toEqual([1]);
    const byFormula = JSON.stringify([{
      id: 'user-by-formula', title: 'Example impurities named by formula',
      columns: [{ key: 's', label: 'Solvent' }, { key: 'p', label: '13C C5D5N', shift: '13C' }, { key: 'b', label: '13C Benzene', shift: '13C' }],
      rows: [{ s: 'CDCl3', p: '1.00', b: '2.00' }, { s: 'DMSO-d6', p: '3.00', b: '4.00' }],
    }]);
    // (rows by NMR solvent: the shift columns are impurities, so the CDCl3 row is read)
    expect(importedPeaks(byFormula, 'CDCl3', '13C').map((p) => p.shift)).toEqual([1, 2]);
    // (repair check: a first column of impurities named Solvent never beats a later Medium column of
    // plain solvent names; "DMSO d6" written with a space is deuterated; a C5D5N column beside rows by
    // solvent is pyridine's, so a pyridine-d5 report reads only its own row)
    const impuritiesThenMedium = JSON.stringify([{
      id: 'user-impurity-medium', title: 'Example impurities and medium',
      columns: [{ key: 's', label: 'Solvent' }, { key: 'm', label: 'Medium' }, { key: 'h', label: '1H', shift: '1H' }],
      rows: [{ s: 'Acetone', m: 'DMSO', h: '1.00' }, { s: 'Water', m: 'Acetone', h: '2.00' }],
    }]);
    expect(importedPeaks(impuritiesThenMedium, 'acetone-d6', '1H').map((p) => p.shift)).toEqual([2]);
    expect(importedPeaks(impuritiesThenMedium, 'DMSO-d6', '1H').map((p) => p.shift)).toEqual([1]);
    const spaced = JSON.stringify([{
      id: 'user-spaced', title: 'Example spaced names',
      columns: [{ key: 's', label: 'Solvent' }, { key: 'p', label: '13C C5D5N', shift: '13C' }, { key: 't', label: '13C C7D8', shift: '13C' }],
      rows: [{ s: 'CDCl3', p: '1.00', t: '2.00' }, { s: 'DMSO d6', p: '3.00', t: '4.00' }, { s: 'Pyridine-d5', p: '5.00', t: '6.00' }],
    }]);
    expect(importedPeaks(spaced, 'DMSO-d6', '13C').map((p) => p.shift)).toEqual([3, 4]);
    expect(importedPeaks(spaced, 'pyridine-d5', '13C').map((p) => p.shift)).toEqual([5, 6]);
  });

  it('outside round 1: keeps the spelling asked for, and never squashes a mixture into one solvent', () => {
    expect(matchSolvent(['CDCl3', 'CDCl₃'], 'CDCl₃')).toBe('CDCl₃');
    expect(matchSolvent(['CDCl3/水', 'CDCl3'], 'CDCl3')).toBe('CDCl3');
    expect(matchSolvent(['CDCl3/水'], 'CDCl3')).toBe(null);
  });

  it('outside round 2: columns per solvent beside a later Solvent column, peaks named by column, formulas and mixtures', () => {
    // (acetone 1H: 2.17 in CDCl3, 2.09 in DMSO-d6; 13C carbonyl 207.07 in CDCl3: Gottlieb, Kotlyar,
    // Nudelman, J. Org. Chem. 1997, 62, 7512)
    const perSolventBesideSolvent = JSON.stringify([{
      id: 'user-per-solvent', title: 'Example per solvent',
      columns: [{ key: 'n', label: 'Compound' }, { key: 's', label: 'Solvent' }, { key: 'c', label: '1H CDCl3', shift: '1H' }, { key: 'd', label: '1H DMSO-d6', shift: '1H' }],
      rows: [{ n: 'Acetone', s: 'CDCl3', c: '2.17', d: '2.09' }],
    }]);
    expect(importedPeaks(perSolventBesideSolvent, 'CDCl3', '1H').map((p) => p.shift)).toEqual([2.17]);
    expect(importedPeaks(perSolventBesideSolvent, 'C6D6', '1H')).toEqual([]);
    // (a row per NMR solvent: each peak is named after the impurity its column names)
    const transposed = JSON.stringify([{
      id: 'user-transposed', title: 'Example transposed',
      columns: [{ key: 's', label: 'Solvent' }, { key: 'a', label: '13C Acetone', shift: '13C' }],
      rows: [{ s: 'CDCl3', a: '207.07' }],
    }]);
    expect(importedPeaks(transposed, 'CDCl3', '13C')).toEqual([{ name: 'Acetone', shift: 207.07 }]);
    // (repair check: a later Solvent column beside impurity columns is a row per solvent too; a
    // column of names beside the solvent names the peak; units and brackets leave the label)
    const laterRows = JSON.stringify([{
      id: 'user-later-rows', title: 'Example later rows',
      columns: [{ key: 'r', label: 'Source' }, { key: 's', label: 'Solvent' }, { key: 'a', label: '1H Acetone (ppm)', shift: '1H' }, { key: 't', label: '1H NMR: (Toluene)', shift: '1H' }],
      rows: [{ r: 'Ref A', s: 'CDCl3', a: '2.17', t: '2.36' }, { r: 'Ref A', s: 'DMSO-d6', a: '2.09', t: '2.30' }],
    }]);
    // (toluene CH3 2.36 in CDCl3, 2.30 in DMSO-d6: same source)
    expect(importedPeaks(laterRows, 'CDCl3', '1H')).toEqual([{ name: 'Acetone', shift: 2.17 }, { name: 'Toluene', shift: 2.36 }]);
    const nameColumn = JSON.stringify([{
      id: 'user-name-column', title: 'Example name column',
      columns: [{ key: 's', label: 'Solvent' }, { key: 'n', label: 'Impurity' }, { key: 'h', label: '1H', shift: '1H' }],
      rows: [{ s: 'CDCl3', n: 'Acetone', h: '2.17' }, { s: 'DMSO-d6', n: 'Acetone', h: '2.09' }],
    }]);
    expect(importedPeaks(nameColumn, 'CDCl3', '1H')).toEqual([{ name: 'Acetone', shift: 2.17 }]);
    // (a Formula column is never the solvent column, so every compound's row is read)
    const withFormula = JSON.stringify([{
      id: 'user-formula', title: 'Example formula',
      columns: [{ key: 'n', label: 'Compound' }, { key: 'f', label: 'Formula' }, { key: 'h', label: '13C', shift: '13C' }],
      rows: [{ n: 'Pyridine-d5', f: 'C5D5N', h: '1.00' }, { n: 'Acetone', f: 'C3H6O', h: '2.00' }],
    }]);
    expect(importedPeaks(withFormula, 'pyridine-d5', '13C').map((p) => p.shift)).toEqual([1, 2]);
    // (a mixture in the Solvent column is never this solvent)
    const mixture = JSON.stringify([{
      id: 'user-mixture', title: 'Example mixture',
      columns: [{ key: 'n', label: 'Compound' }, { key: 's', label: 'Solvent' }, { key: 'h', label: '1H', shift: '1H' }],
      rows: [{ n: 'Acetone', s: 'CDCl3/水', h: '1.00' }, { n: 'Acetone', s: 'CDCl3', h: '2.00' }],
    }]);
    expect(importedPeaks(mixture, 'CDCl3', '1H').map((p) => p.shift)).toEqual([2]);
  });

  it('outside round 2 recheck: impurity columns beside a later Solvent column, plain impurities in a first Solvent column, "Chemical shift" labels', () => {
    // (acetone 1H: 2.17 in CDCl3, 2.09 in DMSO-d6: Gottlieb, Kotlyar, Nudelman, J. Org. Chem. 1997, 62, 7512)
    // (a Solvent column after the first beside impurity columns, acetone among them: a row per
    // solvent, even with an acetone-d6 row; water 1.56 in CDCl3, 2.84 in acetone-d6, same source)
    const transposed = JSON.stringify([{
      id: 'user-transposed-water', title: 'Example transposed water',
      columns: [{ key: 'r', label: 'Source' }, { key: 's', label: 'Solvent' }, { key: 'a', label: '1H Acetone', shift: '1H' }, { key: 'w', label: '1H Water', shift: '1H' }],
      rows: [{ r: 'Ref A', s: 'CDCl3', a: '2.17', w: '1.56' }, { r: 'Ref A', s: 'Acetone-d6', a: '2.05', w: '2.84' }],
    }]);
    expect(importedPeaks(transposed, 'CDCl3', '1H')).toEqual([{ name: 'Acetone', shift: 2.17 }, { name: 'Water', shift: 1.56 }]);
    expect(importedPeaks(transposed, 'acetone-d6', '1H').map((p) => p.shift)).toEqual([2.05, 2.84]);
    // (a first column headed Solvent naming acetone and toluene lists impurities, not acetone-d6)
    const plainFirst = JSON.stringify([{
      id: 'user-plain-first', title: 'Example plain first',
      columns: [{ key: 's', label: 'Solvent' }, { key: 'a', label: '1H solvent A', shift: '1H' }],
      rows: [{ s: 'Acetone', a: '2.17' }, { s: 'Toluene', a: '2.36' }, { s: 'Acetone-d6', a: '2.05' }],
    }]);
    expect(importedPeaks(plainFirst, 'acetone-d6', '1H').map((p) => p.shift)).toEqual([2.05]);
    // (a label naming only the nucleus and unit names the peak by the row's name column, else the title)
    const chemicalShift = JSON.stringify([{
      id: 'user-chemical-shift', title: 'Example chemical shift',
      columns: [{ key: 's', label: 'Solvent' }, { key: 'n', label: 'Impurity' }, { key: 'h', label: 'Chemical shift, 1H (ppm)', shift: '1H' }],
      rows: [{ s: 'CDCl3', n: 'Acetone', h: '2.17' }],
    }]);
    expect(importedPeaks(chemicalShift, 'CDCl3', '1H')).toEqual([{ name: 'Acetone', shift: 2.17 }]);
  });

  it('matches solvent names in any script, and keeps names that differ only by a sign apart', () => {
    expect(matchSolvent(['重水', 'D2O'], '重水')).toBe('重水');
    expect(matchSolvent(['(+)-A', '(-)-A'], '(-)-A')).toBe('(-)-A');
  });

  it('recognizes normalized solvent columns in Knowledge Base and carries remembered subscripted solvents across tables', async () => {
    // (acetone CH3 in CDCl3 2.17, in DMSO-d6 2.09; ethyl acetate CH3CO in CDCl3 2.05, in CD3OD 2.01;
    // toluene CH3 in CDCl3 2.36, in DMSO-d6 2.30: J. Org. Chem. 1997, 62, 7512-7515, Table 1)
    const tables: KbTable[] = [
      {
        id: 'user-sub',
        title: 'Subscripted Table',
        about: '',
        sources: [],
        columns: [{ key: 'name', label: 'Compound' }, { key: 'sol', label: 'Solvent', filter: true }, { key: 'h', label: '1H', shift: '1H' }],
        rows: [
          { name: 'Acetone', sol: 'CDCl₃', h: '2.17' },
          { name: 'Acetone', sol: 'DMSO-d₆', h: '2.09' },
          { name: 'Toluene', sol: 'CDCl3', h: '2.36' },
        ],
      },
      {
        id: 'user-medium',
        title: 'Medium Table',
        about: '',
        sources: [],
        columns: [{ key: 'name', label: 'Compound' }, { key: 'm', label: 'Medium' }, { key: 'h', label: '1H', shift: '1H' }],
        rows: [
          { name: 'Ethyl acetate', m: 'Chloroform-d', h: '2.05' },
          { name: 'Ethyl acetate', m: 'MeOD', h: '2.01' },
        ],
      },
      {
        id: 'user-paren',
        title: 'Paren Table',
        about: '',
        sources: [],
        columns: [{ key: 'name', label: 'Compound' }, { key: 's', label: 'Solvent (NMR)', filter: true }, { key: 'h', label: '1H', shift: '1H' }],
        rows: [
          { name: 'Ethyl acetate', s: 'CDCl3', h: '2.05' },
          { name: 'Ethyl acetate', s: 'CD3OD', h: '2.01' },
        ],
      },
      {
        id: 'user-matrix',
        title: 'Matrix Table',
        about: '',
        sources: [],
        columns: [{ key: 's', label: 'Solvent', filter: true }, { key: 'a', label: '1H CDCl₃', shift: '1H' }, { key: 'b', label: '1H DMSO-d₆', shift: '1H' }],
        rows: [
          { s: 'Acetone', a: '2.17', b: '2.09' },
          { s: 'Toluene', a: '2.36', b: '2.30' },
        ],
      },
      {
        // (placeholder shifts: these check which rows are shown)
        id: 'user-solvent-medium',
        title: 'Solvent Medium Table',
        about: '',
        sources: [],
        columns: [{ key: 's', label: 'Solvent' }, { key: 'm', label: 'Medium' }, { key: 'h', label: '1H', shift: '1H' }],
        rows: [
          { s: 'CDCl3', m: 'solution', h: '1.00' },
          { s: 'DMSO-d6', m: 'solution', h: '2.00' },
        ],
      },
      {
        id: 'user-observed',
        title: 'Observed Table',
        about: '',
        sources: [],
        columns: [{ key: 's', label: 'Solvent' }, { key: 'o', label: '1H observed', shift: '1H' }, { key: 'l', label: '1H literature', shift: '1H' }],
        rows: [
          { s: 'CDCl3', o: '1.00', l: '1.01' },
          { s: 'DMSO-d6', o: '2.00', l: '2.01' },
        ],
      },
      {
        id: 'user-observed-unlisted',
        title: 'Unlisted Observed Table',
        about: '',
        sources: [],
        columns: [{ key: 's', label: 'Solvent' }, { key: 'o', label: '1H observed', shift: '1H' }, { key: 'l', label: '1H literature', shift: '1H' }],
        rows: [
          { s: 'CD3NO2', o: '1.00', l: '1.01' },
          { s: 'CD3COOD', o: '2.00', l: '2.01' },
        ],
      },
      {
        id: 'user-matrix-unknown',
        title: 'Unknown Matrix Table',
        about: '',
        sources: [],
        columns: [{ key: 's', label: 'Solvent', filter: true }, { key: 'a', label: '1H solvent A', shift: '1H' }, { key: 'b', label: '1H solvent B', shift: '1H' }],
        rows: [
          { s: 'Acetone', a: '2.17', b: '2.09' },
          { s: 'Toluene', a: '2.36', b: '2.30' },
        ],
      },
    ];
    const host: KnowledgeBaseHost = {
      flash: () => {},
      readImported: async () => JSON.stringify(tables),
      writeImported: async () => {},
      pickTable: async () => null,
      copyText: async () => {},
      openUrl: () => {},
      canonical: async () => null,
      layout: { get: () => undefined, set: () => {} },
    };
    const kb = new KnowledgeBaseWindow(host);
    await kb.open();
    const openTab = (title: string) => [...document.querySelectorAll<HTMLButtonElement>('.kb-tab')]
      .find((b) => b.firstElementChild?.textContent === title)!.click();
    const nmrSelect = () => [...document.querySelectorAll<HTMLLabelElement>('.kb-filters label')]
      .find((l) => l.querySelector('span')?.textContent === 'NMR taken in')?.querySelector('select') ?? null;
    const rowCount = () => document.querySelectorAll('.kb-table tbody tr').length;

    openTab('Subscripted Table');
    const sel1 = nmrSelect();
    expect(sel1).not.toBeNull();
    sel1!.value = 'CDCl₃';
    sel1!.dispatchEvent(new Event('change'));
    // (outside round 2: the picked CDCl₃ also shows the row written CDCl3)
    expect(rowCount()).toBe(2);

    openTab('Medium Table');
    expect(nmrSelect()?.value).toBe('Chloroform-d');
    expect(rowCount()).toBe(1);

    openTab('Paren Table');
    expect(nmrSelect()?.value).toBe('CDCl3');
    expect(rowCount()).toBe(1);

    openTab('Matrix Table');
    expect(nmrSelect()).toBeNull();
    expect(rowCount()).toBe(2);

    // (outside round 1: a later Medium column never takes the filter from the Solvent column, and two
    // shift columns of one nucleus beside a column of NMR solvents still filter by it)
    openTab('Solvent Medium Table');
    expect(nmrSelect()?.value).toBe('CDCl3');
    expect(rowCount()).toBe(1);

    openTab('Observed Table');
    expect(nmrSelect()?.value).toBe('CDCl3');
    expect(rowCount()).toBe(1);

    // (outside round 2: a Solvent column of deuterated solvents not listed still filters)
    openTab('Unlisted Observed Table');
    expect(nmrSelect()).not.toBeNull();

    openTab('Unknown Matrix Table');
    expect(nmrSelect()).toBeNull();
    expect(rowCount()).toBe(2);

    kb.close();
  }, 60000);
});
