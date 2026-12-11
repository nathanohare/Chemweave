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

    // plain chloroform column label and unlisted subscripted solvent names are recognized in importedPeaks
    // (acetone CH3 in CDCl3 2.17, in DMSO-d6 2.09: J. Org. Chem. 1997, 62, 7512-7515, Table 1;
    // the third column's number is a parse input only)
    const perSol = JSON.stringify([{
      id: 'user-cols',
      title: 'Example columns',
      columns: [
        { key: 'c', label: 'Compound' },
        { key: 'a', label: '1H chloroform', shift: '1H' },
        { key: 'b', label: '1H DMSO-d₆', shift: '1H' },
        { key: 'd', label: '1H CD3NO2', shift: '1H' },
      ],
      rows: [{ c: 'Acetone', a: '2.17', b: '2.09', d: '2.11' }],
    }]);
    expect(importedPeaks(perSol, 'CDCl3', '1H').map((p) => p.shift)).toEqual([2.17]);
    expect(importedPeaks(perSol, 'CDCl₃', '1H').map((p) => p.shift)).toEqual([2.17]);
    expect(importedPeaks(perSol, 'CD₃NO₂', '1H').map((p) => p.shift)).toEqual([2.11]);

    // knownPeaks and residualPeaks accept subscripted and alias solvent names (CHCl3 7.26, H2O 1.56: J. Org. Chem. 1997, Table 1)
    expect(await knownPeaks('CDCl₃', '1H')).toContainEqual({ name: 'Residual CDCl₃', shift: 7.26 });
    expect(await knownPeaks('Chloroform-d', '1H')).toContainEqual({ name: 'Water', shift: 1.56 });
    expect(residualPeaks('CDCl₃', '1H')).toEqual([7.26]);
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
    expect(rowCount()).toBe(1);

    openTab('Medium Table');
    expect(nmrSelect()?.value).toBe('Chloroform-d');
    expect(rowCount()).toBe(1);

    openTab('Paren Table');
    expect(nmrSelect()?.value).toBe('CDCl3');
    expect(rowCount()).toBe(1);

    openTab('Matrix Table');
    expect(nmrSelect()).toBeNull();
    expect(rowCount()).toBe(2);

    openTab('Unknown Matrix Table');
    expect(nmrSelect()).toBeNull();
    expect(rowCount()).toBe(2);

    kb.close();
  }, 60000);
});
