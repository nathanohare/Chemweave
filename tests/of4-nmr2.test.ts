// Outside review of #1273 (the NMR header and solvent readers of Check NMR Data and the SI Project, Copy As with
// nothing selected, real subscripts in spectrum headers and captions): one describe per line of
// changes/b-of4-nmr2.md, in its order. Each has a test that fails on the code before the fix.
// Reports are written here; no file made by another program is used.
// Chemistry sources: the formulas of the deuterated solvents, CDCl3 (chloroform-d), CD3OD (methanol-d4),
// (CD3)2SO and [D6]DMSO (DMSO-d6) and D2O, and of the protiated solvents CHCl3 (chloroform), CH2Cl2
// (dichloromethane) and (CH3)2SO (dimethyl sulfoxide): IUPAC, "Nomenclature of Organic Chemistry", Section H
// (isotopically modified compounds), doi:10.1515/iupac.51.0015. The shifts in the reports (7.26, 2.05, 170.5,
// 128.4, 21.0) are made-up examples, not readings of a compound.
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { parsePeakLists } from '../src/chem/nmr/check';
import { reportFrequency, reportHeaders } from '../src/chem/nmr/frequency';
import * as knownPeaks from '../src/chem/nmr/known-peaks';
import { headerSolventOf, reportSolvent } from '../src/chem/nmr/known-peaks';
import * as siNmr from '../src/si/nmr';
import { allWarnings } from '../src/si/checks';
import { nmrConditions } from '../src/si/spectra';
import { R, formatNmr, scriptCharacters } from '../src/si/format';
import * as canRun from '../src/editor/can-run';
import { WHY } from '../src/editor/can-run';
import { openProject } from './review-batch06-helpers';

// (how often a report's markup is read, for the caption's reading of reports)
const markupReads = vi.hoisted(() => ({ n: 0 }));
vi.mock('../src/si/markup', async (importOriginal) => {
  const m = await importOriginal<typeof import('../src/si/markup')>();
  return { ...m, parseMarkup: (...a: Parameters<typeof m.parseMarkup>) => { markupReads.n++; return m.parseMarkup(...a); } };
});

const shifts1H = (text: string) => parsePeakLists(text)[0]?.peaks.map((p) => p.value) ?? [];
const siShifts = (text: string) => siNmr.peaks(text).map((p) => p.shift);

async function compoundWith(reports: { nucleus: string; text: string }[], spectra?: { type: string; file: string }[]) {
  const { p } = await openProject();
  const c = p.compounds[0];
  c.data.fields = [{ key: 'nmr' }, ...(spectra ? [{ key: 'spectra' }] : [])];
  c.data.values = { nmr: reports.map((r, i) => ({ id: `r${i + 1}`, ...r })), ...(spectra ? { spectra } : {}) };
  return { p, c };
}

describe('Canvas: Copy as Molfile Text copies a selected text box read as chemistry', () => {
  // The command of main.ts made runnable with what it uses passed in (as tests/outside3-1254.test.ts does).
  const mainSrc = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const runnable = (deps: Record<string, unknown>): (() => Promise<void>) => {
    const start = 'function copyMolfile(): Promise<void> {';
    const at = mainSrc.indexOf(start);
    expect(at).toBeGreaterThan(-1);
    const js = ts.transpileModule(mainSrc.slice(at, mainSrc.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    return new Function(...Object.keys(deps), `${js}; return copyMolfile;`)(...Object.values(deps)) as () => Promise<void>;
  };
  it('writes the text box with the molfile instead of saying there is nothing to copy', async () => {
    const said: string[] = [], copied: string[] = [], asked: unknown[] = [];
    const species = [{ caption: 7 }];
    await runnable({
      editor: { hasSelection: () => true, sel: { atoms: new Set() } }, WHY, NOTHING_TO_COPY: canRun.NOTHING_TO_COPY, SELECT_STRUCTURE_TO_COPY: canRun.SELECT_STRUCTURE_TO_COPY,
      flash: (m: string) => said.push(m), doc: {}, selectionHoldsStructure: () => true, loneAtomStructure: () => null,
      chemistryInSelection: () => ({ atoms: [], species }),
      molfileToSave: (_d: unknown, ids: number[], _n: string, o: unknown) => { asked.push([ids, o]); return { molblock: 'MOL' }; },
      molfileNote: () => 'Copied as molfile text', copyText: async (t: string) => { copied.push(t); },
    })();
    expect([said, copied]).toEqual([[], ['MOL']]);
    expect(asked).toEqual([[[], { species }]]);
  });
});

describe('Check NMR Data: a temperature after a header that follows the shifts keeps the shifts', () => {
  it('reads the header as late and keeps every shift before it', () => {
    for (const t of ['1H NMR 7 (ArH), 2 (CH3) (400 MHz, CDCl3), 25 °C', '1H NMR 7 (ArH), 2 (CH3) (400 MHz, CDCl3), 2019']) {
      expect([t, reportHeaders(t).map((h) => h.late)]).toEqual([t, [true]]);
      expect([t, shifts1H(t)]).toEqual([t, [7, 2]]);
    }
  });
});

describe('SI Project: the first shift after a header is counted when it is a whole number or a label\'s', () => {
  it('reads 170 in "170, 128.4" and the shift of "C1 (170.5)"', () => {
    expect(siShifts('13C NMR (101 MHz, CDCl3) 170, 128.4, 21.0')).toEqual([170, 128.4, 21]);
    expect(siShifts('13C NMR (101 MHz, CDCl3) C1 (170.5), C2 (128.4)')).toEqual([170.5, 128.4]);
    // (a temperature between the header and the colon is still no shift)
    expect(siShifts('13C NMR (101 MHz, CDCl3), 25 °C: 170.5, 128.4')).toEqual([170.5, 128.4]);
  });
});

describe('SI Project: a 2H report\'s solvent formula in a bracket of its own keeps its own brackets', () => {
  it('reads "((CH3)2SO)" as (CH3)2SO, not CH3', () => {
    expect(siNmr.headerWritten('2H NMR ((CH3)2SO) δ 2.50 (s)')).toBe('(CH3)2SO');
  });
});

describe('SI Project: the nucleus in a 2H report\'s header is not its solvent', () => {
  it('skips "2H" and "2H{1H}" in the header', () => {
    expect(siNmr.headerWritten('2H NMR (2H, 61 MHz, CHCl3) δ 7.26 (s)')).toBe('CHCl3');
    expect(siNmr.headerWritten('2H NMR (2H{1H}, 61 MHz, CHCl3) δ 7.26 (s)')).toBe('CHCl3');
  });
});

describe('SI Project: "δ/ppm" in a 2H report\'s header is not its solvent', () => {
  it('skips δ/ppm, δ ppm and δ (ppm)', () => {
    for (const unit of ['δ/ppm', 'δ ppm', 'δ (ppm)', 'ppm']) expect([unit, siNmr.headerWritten(`2H NMR (61 MHz, ${unit}, CHCl3) δ 7.26 (s)`)]).toEqual([unit, 'CHCl3']);
  });
});

describe('SI Project: a plain solvent name in a 2H report\'s bracket with no frequency is read', () => {
  it('reads chloroform and MeOH as written', () => {
    expect(siNmr.headerWritten('2H NMR (chloroform, CDCl3) δ 7.26 (s)')).toBe('chloroform');
    expect(siNmr.headerWritten('2H NMR (MeOH) δ 3.31 (s)')).toBe('MeOH');
  });
});

describe('SI Project: long solvent names, [D6]DMSO and protiated formulas keep real subscripts', () => {
  it('subscripts a solvent name of several words and a 2H report\'s protiated formula', async () => {
    const { c } = await compoundWith([{ nucleus: '1H', text: '1H NMR (400 MHz, dimethyl sulfoxide-d6) δ 2.50 (s, 3H)' }]);
    expect(nmrConditions(c, '1H')).toEqual(['400 MHz', 'dimethyl sulfoxide-d₆']);
    const { c: d } = await compoundWith([{ nucleus: '2H', text: '2H NMR (61 MHz, CH2Cl2) δ 5.32 (s)' }]);
    expect(nmrConditions(d, '2H')).toEqual(['61 MHz', 'CH₂Cl₂']);
  });
  it('keeps the subscripts of a name the chemistry formatting does not know in a compiled document', async () => {
    const at = '../src/si/format';
    const f = await import(/* @vite-ignore */ at) as typeof import('../src/si/format');
    expect(typeof f.plainWhereFormatted).toBe('function');
    const runs = (t: string) => scriptCharacters(formatNmr([R(f.plainWhereFormatted(t))]));
    for (const t of ['2H NMR ([D₆]DMSO)', '2H NMR (tetrahydrofuran-d₈)', '2H NMR (CH₂Cl₂)']) {
      expect([t, runs(t).some((r) => r.valign === 'sub' && /^\d+$/.test(r.text))]).toEqual([t, true]);
    }
    // (a name it writes with an italic d is formatted from plain digits, as typed text is)
    expect(f.plainWhereFormatted('1H NMR (DMSO-d₆, CDCl₃)')).toBe('1H NMR (DMSO-d6, CDCl₃)');
  });
});

describe('Check NMR Data and SI Project: CHCl3 beside another deuterated solvent is not read as CDCl3', () => {
  it('reads CD3OD in "CD3OD + CHCl3" and keeps the mixture as written', () => {
    expect(reportSolvent('1H NMR (400 MHz, CD3OD + CHCl3) δ 3.31 (s)')).toMatchObject({ solvent: 'CD3OD', written: 'CD3OD + CHCl3', note: null });
  });
  it('keeps the co-solvent of CHCl3 with D2O in the caption', async () => {
    const { c } = await compoundWith([{ nucleus: '1H', text: '1H NMR (400 MHz, CHCl3 + D2O) δ 7.26 (s, 1H)' }]);
    expect(nmrConditions(c, '1H')).toEqual(['400 MHz', 'CDCl₃ + D₂O']);
  });
});

describe('Check NMR Data and SI Project: a deuterated reference in the header is not the solvent', () => {
  it('reads acetone, with its note, in "(400 MHz, acetone, external reference CDCl3)"', () => {
    for (const ref of ['external reference CDCl3', 'ref. CDCl3', 'internal CDCl3']) {
      expect([ref, reportSolvent(`1H NMR (400 MHz, acetone, ${ref}) δ 2.05 (s)`)]).toEqual([ref, expect.objectContaining({ solvent: 'acetone-d6', note: knownPeaks.ACETONE_NOTE })]);
    }
  });
});

describe('Check NMR Data and SI Project: the header goes on past a semicolon, a line break, "ref." and locants', () => {
  it('reads the solvent and frequency after them', () => {
    expect(reportSolvent('1H NMR, 400 MHz; acetone; δ 2.05 (s)')?.solvent).toBe('acetone-d6');
    expect(reportSolvent('1H NMR, ref. TMS, 400 MHz, CDCl3, δ 7.26 (s)')?.solvent).toBe('CDCl3');
    expect(reportSolvent('1H NMR\n400 MHz, CDCl3, δ 7.26 (s)')?.solvent).toBe('CDCl3');
  });
  it('reads no compound number or locant as a shift', () => {
    expect(siShifts('1H NMR of compound 1.2 (400 MHz, CDCl3): 7.26 (s, 1H)')).toEqual([7.26]);
    expect(siShifts('13C NMR, 101 MHz, 1,2-dichloroethane: 170.5, 128.4')).toEqual([170.5, 128.4]);
  });
});

describe('SI Project: a 13C{1H} or 31P{1H} report counts as a report of its nucleus', () => {
  it('gives no warning that a 13C spectrum has no report', async () => {
    const { p, c } = await compoundWith([{ nucleus: '13C{1H}', text: '13C NMR (101 MHz, CDCl3) δ 170.5, 128.4' }], [{ type: '13C', file: 'c.pdf' }]);
    const got = allWarnings(p, c, p.idReport(), null).filter((w) => w.check === 'spectra').map((w) => w.message);
    expect(got.filter((m) => /no ¹³C NMR report|no 13C NMR report/.test(m))).toEqual([]);
  });
  it('labels an assumed-solvent note of a report whose nucleus is written ¹³C', async () => {
    const { p, c } = await compoundWith([{ nucleus: '¹³C', text: '13C NMR (101 MHz, acetone) δ 170.5' }]);
    const got = allWarnings(p, c, p.idReport(), null).filter((w) => w.check === 'impurity').map((w) => w.message);
    expect(got.some((m) => /NMR: The solvent is given as acetone/.test(m))).toBe(true);
  });
});

describe('Check NMR Data and SI Project: a long literature note is never the report\'s header', () => {
  it('reads no frequency from a nested header far after "cf. lit." or two brackets in', () => {
    expect(reportFrequency(`1H NMR δ 7.26 (s, 1H) (cf. lit. ${'a long note on the sample '.repeat(12)}(300 MHz, acetone))`)).toBeNull();
    expect(reportFrequency('1H NMR δ 7.26 (s, 1H) (cf. lit. (a) (b (300 MHz, acetone)))')).toBeNull();
  });
});

describe('SI Project: a temperature in a header with a δ and no frequency is no 13C signal', () => {
  it('counts only the shifts', () => {
    expect(siShifts('13C NMR (δ, ppm, DMSO, 25 °C): 170.5, 128.4')).toEqual([170.5, 128.4]);
  });
});

describe('Check NMR Data and SI Project: deeply nested brackets around a solvent are read at once', () => {
  it('reads 30,000 nested brackets in well under a second', () => {
    const n = 30000;
    const part = `${'('.repeat(n)}CDCl3${')'.repeat(n)}`;
    const t0 = performance.now();
    const got = headerSolventOf('400 MHz', part, true);
    expect(performance.now() - t0).toBeLessThan(300);
    expect(got?.solvent).toBe('CDCl3');
  });
});

describe('SI Project: spectrum captions read only the reports of the nucleus asked for', () => {
  it('reads one report\'s markup for a 13C caption, and none when no report is of the nucleus', async () => {
    const { c } = await compoundWith([
      { nucleus: '1H', text: '1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H)' }, { nucleus: '19F', text: '19F NMR (376 MHz, CDCl3) δ -63.0 (s)' },
      { nucleus: '31P', text: '31P NMR (162 MHz, CDCl3) δ 20.1 (s)' }, { nucleus: '13C', text: '13C NMR (101 MHz, CDCl3) δ 170.5' },
    ]);
    markupReads.n = 0;
    expect(nmrConditions(c, '13C')).toEqual(['101 MHz', 'CDCl₃']);
    expect(markupReads.n).toBe(1);
    markupReads.n = 0;
    expect(nmrConditions(c, '2H')).toEqual(['', '']);
    expect(markupReads.n).toBe(0);
  });
});

describe('Canvas: the tooltips of Copy Reaction as SMILES and as RXN say the same', () => {
  it('both say "the only step"', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    for (const cmd of ['copy-reaction-smiles', 'copy-rxn']) {
      const at = html.indexOf(`data-cmd="${cmd}" title="`) + `data-cmd="${cmd}" title="`.length;
      const title = html.slice(at, html.indexOf('"', at));
      expect([cmd, title]).toEqual([cmd, expect.stringContaining('(or, with something else selected, the only step)')]);
    }
  });
});

describe('Check NMR Data and SI Project: the notes for CHCl3 and CHCl3-d say what was written', () => {
  it('gives CHCl3-d a note of its own, and words the CHCl3 note plainly', () => {
    expect(knownPeaks.CHCL3_NOTE).not.toMatch(/the formula of chloroform that is not deuterated/);
    expect(knownPeaks.CHCL3_NOTE).toMatch(/CHCl₃ \(undeuterated chloroform\)/);
    const dNote = (knownPeaks as Record<string, unknown>).CHCL3_D_NOTE;
    expect(dNote).toMatch(/CHCl₃-d/);
    expect(parsePeakLists('1H NMR (400 MHz, CHCl3-d) δ 7.26 (s, 1H)')[0]).toMatchObject({ solvent: 'CDCl3', solventNote: dNote });
  });
});
