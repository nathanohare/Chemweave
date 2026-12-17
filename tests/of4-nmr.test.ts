// @vitest-environment jsdom
// Outside review of PRs 1262 and 1269 (NMR report reading): one describe per Fixed line of changes/b-of4-nmr.md, in its order.
// Reports and structures are written here; no file made by another program is used.
// Chemistry sources: the formulas of the deuterated solvents (CDCl3, DMSO-d6, CD3OD, CD2Cl2, D2O); the residual and
// impurity shifts of acetone in benzene-d6 (1.55) and in DMSO-d6 (2.09) and in CDCl3 (2.17): Organometallics 2010, 29, 2176,
// doi:10.1021/om100106e, Table 1; the 18-electron rule applies to the d block, not to a main-group atom such as aluminum
// (Inorganic Chemistry, 5th ed., Pearson, 2014, chapter on organometallic chemistry).
// QM: Gaussian's route keywords (Opt, IRC, Scan) are written with or without '#' and a print level (Gaussian 16 manual, "Route Section");
// ORCA's simple input "!" line, its "#" comments and the ZORA, DKH and auxiliary basis (/J, /JK) words are in the ORCA 6.1 manual
// (https://www.faccts.de/docs/orca/6.1/manual/); ZINDO/S is ORCA's spelling and ZINDO Gaussian's (https://gaussian.com/semiempirical/).
// Electron counts are sums of atomic numbers less the charge: water 8 + 1 + 1 = 10, a hydrogen atom 1 (IUPAC periodic table).
// Densities: the 0.637 g/mL of a gas and the 1.25 of a liquid are made-up numbers for reading tests only (the clause forms are PubChem's).
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { parsePeakLists } from '../src/chem/nmr/check';
import { peakCount } from '../src/chem/nmr/peak-details';
import { reportFrequency } from '../src/chem/nmr/frequency';
import { importedPeaks, reportSolvent } from '../src/chem/nmr/known-peaks';
import { peaks, solventOf, integration, multiplicity } from '../src/si/nmr';
import { nmrConditions } from '../src/si/spectra';
import { readQmOutput } from '../src/chem/qm-output';
import { readDensity } from '../src/chem/bench';
import { densityCell } from '../src/kb/compounds';
import { Viewer3d, type ConformerTools } from '../src/ui/viewer3d';
import type { Model3d } from '../src/chem/model3d-build';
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

const gaussianLog = (route: string) => [
  ' Entering Gaussian System, Link 0=g16',
  ' ----------------------------------------------------------------------',
  ` ${route}`,
  ' ----------------------------------------------------------------------',
  ' SCF Done:  E(RHF) =  -76.0107465     A.U. after   10 cycles',
  ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.',
].join('\n');

const orcaLog = (...lines: string[]) => [
  '                                 * O   R   C   A *',
  '================================================================================',
  '                                       INPUT FILE',
  '================================================================================',
  ...lines.map((l, i) => `|  ${i + 1}> ${l}`),
  '|                                  ****END OF INPUT****',
  '---------------------------------', 'CARTESIAN COORDINATES (ANGSTROEM)', '---------------------------------',
  '  O      0.000000    0.000000    0.117000', '  H      0.000000    0.757000   -0.469000', '  H      0.000000   -0.757000   -0.469000', '',
  'FINAL SINGLE POINT ENERGY       -76.400000000',
  '                             ****ORCA TERMINATED NORMALLY****',
].join('\n');

describe('Energy Diagram ▸ a Gaussian route written "#opt" or an ORCA line "!Opt" is a geometry job', () => {
  it('reads #opt, #p opt, #opt,freq and an IRC as moving the atoms', () => {
    for (const route of ['#opt freq b3lyp/6-31g(d)', '#p opt freq b3lyp/6-31g(d)', '#b3lyp/6-31g(d) opt', '#b3lyp/6-31g(d),opt', '#irc=(calcfc) hf/sto-3g']) {
      expect(readQmOutput(gaussianLog(route), 'a.log')!.movesGeometry, route).toBe(true);
    }
    expect(readQmOutput(gaussianLog('#p b3lyp/6-31g(d) freq'), 'a.log')!.movesGeometry).toBeUndefined();
  });
  it('reads !Opt and "! Opt,Freq" as moving the atoms, and a "#" comment naming opt as not', () => {
    expect(readQmOutput(orcaLog('!Opt B3LYP def2-SVP', '* xyz 0 1', 'O 0 0 0', '*'), 'a.out')!.movesGeometry).toBe(true);
    expect(readQmOutput(orcaLog('! B3LYP,Opt def2-SVP', '* xyz 0 1', 'O 0 0 0', '*'), 'a.out')!.movesGeometry).toBe(true);
    expect(readQmOutput(orcaLog('! B3LYP def2-SVP SP # single point on opt', '* xyz 0 1', 'O 0 0 0', '*'), 'a.out')!.movesGeometry).toBeUndefined();
  });
});

describe('Export Gaussian or ORCA input ▸ a multiplicity of 0 or 1.4 is refused, not rounded to a singlet', () => {
  const water: Model3d = {
    atoms: [{ z: 8, charge: 0 }, { z: 1, charge: 0 }, { z: 1, charge: 0 }],
    bonds: [{ a: 0, b: 1, order: 1, aromatic: false }, { a: 0, b: 2, order: 1, aromatic: false }],
    conformers: [{ xyz: [0, 0, 0, 0.96, 0, 0, -0.24, -0.93, 0], energy: 10 }],
  };
  beforeAll(() => {
    const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
    dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
    Element.prototype.scrollIntoView ??= function () {};
    Element.prototype.setPointerCapture ??= function () {};
    HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, {
      get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0, addColorStop() {} })),
      set: (t, k: string, v) => { t[k] = v; return true; },
    })) as never;
    HTMLCanvasElement.prototype.toBlob = function (cb: BlobCallback) { cb(null); } as never;
  });
  afterEach(() => { for (const d of document.querySelectorAll('dialog, .float-box, .v3d-menu')) d.remove(); vi.restoreAllMocks(); });
  const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
  const save = async (mult: string) => {
    const flash = vi.fn();
    const v = new Viewer3d(flash);
    const saveFiles = vi.fn(async () => {});
    const prefs = { xtb: { exe: 'xtb', solvent: '', opt: true, count: 10 }, qm: {} as Record<string, unknown>, save: vi.fn() };
    v.tools = { search: vi.fn(), stop: vi.fn(), prefs, saveFiles } as unknown as ConformerTools;
    Object.defineProperty((v as unknown as { canvas: HTMLCanvasElement }).canvas, 'clientWidth', { value: 300 });
    Object.defineProperty((v as unknown as { canvas: HTMLCanvasElement }).canvas, 'clientHeight', { value: 200 });
    v.show(water, 'Water', () => {});
    void (v as unknown as { exportQm(): Promise<void> }).exportQm();
    await tick(5);
    document.querySelector<HTMLInputElement>('dialog.ask [data-field=mult] input')!.value = mult;
    document.querySelector<HTMLFormElement>('dialog.ask form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await tick(10);
    return { saveFiles, flash };
  };
  it.each(['0', '1.4', '-1'])('writes no file for a multiplicity of %s and says why', async (mult) => {
    const { saveFiles, flash } = await save(mult);
    expect(saveFiles).not.toHaveBeenCalled();
    expect(flash.mock.calls.some((c) => /whole number, 1 or more/.test(String(c[0])))).toBe(true);
  });
  it('still writes a singlet for 1', async () => {
    expect((await save('1')).saveFiles).toHaveBeenCalled();
  });
});

describe('Export Gaussian or ORCA input ▸ ZINDO/S kept through Gaussian comes back as ZINDO/S for ORCA', () => {
  it('writes ZINDO/S, not the bare ZINDO, when ORCA is chosen again', async () => {
    const at = '../src/chem/qm-input';
    const { methodFor } = await import(/* @vite-ignore */ at) as typeof import('../src/chem/qm-input');
    const forGaussian = methodFor('gaussian', 'ZINDO/S');
    expect(forGaussian).toBe('ZINDO');
    expect(methodFor('orca', forGaussian)).toBe('ZINDO/S');
    expect(methodFor('orca', 'ZINDO')).toBe('ZINDO/S');
    expect(methodFor('orca', 'ZINDO/S')).toBe('ZINDO/S');
  });
});

describe('Energy Diagram ▸ an ORCA auxiliary basis is no orbital basis, and ZORA or DKH is no method', () => {
  const theory = (kw: string) => readQmOutput(orcaLog(`! ${kw}`, '* xyz 0 1', 'O 0 0 0', '*'), 'a.out')!.theory;
  it('skips /J, /JK and /C words wherever they come', () => {
    expect(theory('B3LYP def2-SVP jun-cc-pVTZ/JK')).toBe('B3LYP/def2-SVP');
    expect(theory('B3LYP pc-2/J def2-SVP')).toBe('B3LYP/def2-SVP');
    expect(theory('B3LYP SARC/J def2-SVP')).toBe('B3LYP/def2-SVP');
  });
  it('reads ZORA and DKH as relativistic keywords', () => {
    expect(theory('ZORA B3LYP ZORA-def2-TZVP')).toBe('B3LYP/ZORA-def2-TZVP');
    expect(theory('DKH2 B3LYP DKH-def2-SVP')).toBe('B3LYP/DKH-def2-SVP');
  });
});

describe('Export Gaussian or ORCA input ▸ the charge message says "1 electron" and prints a real minus sign', () => {
  it('words the three messages alike', async () => {
    const at = '../src/chem/qm-input';
    const { chargeProblem } = await import(/* @vite-ignore */ at) as typeof import('../src/chem/qm-input');
    const h: Model3d = { atoms: [{ z: 1, charge: 0 }], bonds: [], conformers: [{ xyz: [0, 0, 0], energy: 0 }] };
    expect(chargeProblem(h, 0, 3)).toBe('A multiplicity of 3 needs 2 unpaired electrons, and there is only 1 electron.');
    expect(chargeProblem(h, 0, 1)).toBe('A charge of 0 leaves 1 electron, which cannot have a multiplicity of 1: use an even multiplicity.');
    expect(chargeProblem(h, 1, 1)).toBe('A charge of 1 leaves 0 electrons.');
    expect(chargeProblem(h, 3, 1)).toBe('A charge of 3 leaves \u22122 electrons.');
    expect(chargeProblem(h, -2, 1)).toBe('A charge of \u22122 leaves 3 electrons, which cannot have a multiplicity of 1: use an even multiplicity.');
  });
});

describe('Lab Calculator ▸ a gas density written "0.637,20 °C (GAS)" is not read as a liquid density', () => {
  it('skips the gas clause and keeps a liquid one', () => {
    expect(readDensity(['0.637,20 °C (GAS)'])).toBeNull();
    expect(readDensity(['0.637,20 °C (GAS); 1.434 @ 20 °C (LIQ)'])).toBe(1.434);
    expect(readDensity(['0.98,20 °C'])).toBe(0.98);
    expect(readDensity(['1.434 @ 20 °C (LIQ), 0.637 (GAS)'])).toBe(1.434);
  });
});

describe('Knowledge Base ▸ a density written "1.25,293 K" or "0.98,100 °C" is read', () => {
  it('reads the number before a comma and a temperature, and still not a thousands group', () => {
    expect(densityCell('1.25,293 K')?.value).toBe(1.25);
    expect(densityCell('0.98,100 °C')?.value).toBe(0.98);
    expect(densityCell('1.25,293')?.value ?? null).toBeNull();
  });
});
