// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { parseAdduct as readAdduct, ionMz } from '../src/chem/hrms';
import { parseAdduct as readSiAdduct } from '../src/si/chem';
import { readReagent } from '../src/chem/species';
import { stoichRows } from '../src/chem/stoich-rows';
import { readQmOutput } from '../src/chem/qm-output';
import { tellStereo } from '../src/chem/off-screen-stereo';
import { cdxmlToCdx } from '../src/io/cdx';
import { Doc } from '../src/model';
import * as I from '../src/si/si-import';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { assignStructures } from '../src/si/si-import-structures';
import { cdxmlMolfile, loadCdxmlReader, readCdxml } from '../src/si/ms-read';
import { SiSchemePage } from '../src/ui/si-scheme';
import { readVaporPressure } from '../src/chem/source-values';
import { parseValues } from '../src/si/ms-parse';

const M_H = 1.00782503, ELECTRON = 0.00054858;

describe('Adducts', () => {
  // 1-Phenylethylamine, C8H11N, 121.08915, from the monoisotopic masses of C 12, H 1.00782503 and N 14.00307400 (AME2020);
  // trifluoroacetic acid, C2HF3O2, 113.99286 (O 15.99491462, F 18.99840316).
  const AMINE = 121.089149, ACID = 113.992864;
  it('of a trifluoroacetate that loses the acid and gains a proton is the free base with a proton', () => {
    expect(ionMz(AMINE + ACID, '[M-TFA+H]+')).toBeCloseTo(AMINE + M_H - ELECTRON, 3);
    expect(ionMz(AMINE + ACID, '[M-2TFA+2H]2+')).toBeCloseTo((AMINE - ACID + 2 * M_H - 2 * ELECTRON) / 2, 3);
    // (the anion taken away, as before: the salt's own cation)
    expect(ionMz(AMINE + ACID, '[M-TFA]+')).toBeCloseTo(AMINE + M_H - ELECTRON, 3);
    expect(readSiAdduct('[M-TFA+H]+').delta).toEqual(readSiAdduct('[M-C2HF3O2+H]+').delta);
    expect(readSiAdduct('[M-TFA]+').delta).toEqual(readSiAdduct('[M-C2F3O2]+').delta);
    expect(readSiAdduct('[M-TFA+H]2+').delta).toEqual(readSiAdduct('[M-C2F3O2+H]2+').delta);
  });
  it('can be typed with lowered digits', () => {
    for (const [low, plain] of [['[M+NH₄]+', '[M+NH4]+'], ['[M+H-H₂O]+', '[M+H-H2O]+'], ['[M+Na]⁺', '[M+Na]+']]) expect(readAdduct(low)).toEqual(readAdduct(plain));
  });
});

it('a reagent with a note in brackets after it is that reagent', () => {
  const same = (a: string, b: string) => { expect(readReagent(b), b).not.toBeNull(); expect(readReagent(a)?.graph, a).toEqual(readReagent(b)!.graph); };
  same('H2 (1 atm)', 'H2');
  same('O2 (balloon)', 'O2');
  same('K2CO3 (powdered)', 'K2CO3');
  same('HCl (g) (excess)', 'HCl');
  // (a bracket that says what the compound is)
  for (const s of ['CuSO4 (5 H2O)', 'FeCl3 (III)', 'NaCl (+)', 'H2 (', 'water (cold)']) expect(readReagent(s), s).toBeNull();
});

it('a vapor pressure is never read from the exponent of a number it cannot read whole', () => {
  expect(readVaporPressure('25,1.2e-3 mmHg')).toBeNull();
  expect(readVaporPressure('1.2e-3 mmHg')?.v).toBe(0.0012);
  expect(readVaporPressure('at 25 °C, 3 mmHg')?.v).toBe(3);
});

it('a dr of three parts that add up to 100 is read whole however it is spaced', () => {
  const dr = (s: string) => (parseValues(`Compound 2c was obtained in 83% yield, ${s}`) as { dr?: string }).dr?.replace(/\s/g, '');
  expect(dr('5 : 90:5 dr.')).toBe('5:90:5');
  expect(dr('5 : 90 : 5 dr.')).toBe('5:90:5');
  for (const s of ['1 : 90:10 dr.', '2: 90:10 dr.']) expect(dr(s)).toBe('90:10');
});

describe('the Stoichiometry Table', () => {
  const rowsOf = (doc: Doc, member: object) => stoichRows(doc, [{ species: [], atoms: [], ...member } as never], async (mols) => ({ results: mols.map(() => ({ formula: 'X', mw: 1 })) }) as never);
  it('has a formula for a gas with its pressure or a balloon after it', async () => {
    const doc = new Doc(), cap = doc.edit('t', () => doc.addCaption({ x: 0, y: 0, runs: [{ text: 'H2 (1 atm), O2 (balloon)' }], justify: 'left' }));
    expect((await rowsOf(doc, { role: 'Conditions', cap })).map((r) => [r.name, r.formula])).toEqual([['H2 (1 atm)', 'X'], ['O2 (balloon)', 'X']]);
  });
  it('keeps a salt whose ions are typed as labels on one row', async () => {
    const doc = new Doc();
    const atoms = doc.edit('t', () => {
      const c = doc.addAtom(0, 0), n = doc.addAtom(20, 0, 7, { label: 'NMe3+' }), x = doc.addAtom(60, 0, 17, { label: 'Cl-' });
      doc.addBond(c.id, n.id, 1);
      return [c.id, n.id, x.id];
    });
    expect((await rowsOf(doc, { role: 'Reagent', atoms })).length).toBe(1);
  });
});

it('a method with brackets in its name keeps them where the log says it was not read', () => {
  const log = (route: string) => [' Entering Gaussian System, Link 0=g16', ' Gaussian, Inc.  All Rights Reserved.', ' -----', ` ${route}`, ' -----', ' SCF Done:  E(RHF) =  -76.0107465     A.U. after   10 cycles',
    ' E2(X) =    -0.1043765230D+00 E(X) =    -0.76402115870D+02', ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.'].join('\n');
  expect(readQmOutput(log('#p ccsdt(q)/def2tzvp'), 'a.log')!.missing).toBe('CCSDT(Q)');
  expect(readQmOutput(log('#p sapt(dft)/def2tzvp'), 'a.log')!.missing).toBe('SAPT(DFT)');
  expect(readQmOutput(log('#p ccsdt(maxcyc=100)/def2tzvp'), 'a.log')!.missing).toBe('CCSDT');
});

describe('a quadruple bond', () => {
  // (dirhenium, as in octachlorodirhenate(III): Cotton, F. A.; Harris, C. B. Inorg. Chem. 1965, 4, 330; ChemDraw CDXML, Order="4")
  const cdxml = (order: number) => '<?xml version="1.0"?><CDXML><page id="1">'
    + `<fragment id="2" BoundingBox="10 10 38 10"><n id="3" p="10 10" Element="75"/><n id="4" p="24 10" Element="75"/><b id="5" B="3" E="4" Order="${order}"/></fragment>`
    + '<t id="9" p="20 40" BoundingBox="18 32 30 42"><s font="3" size="10">3a</s></t></page></CDXML>';
  it('is said when Import SI and Manuscript Check read it as a single one', async () => {
    await loadCdxmlReader();
    const imported = async (order: number) => {
      const plan = I.analyse([]);
      plan.objects = [{ kind: 'chemdraw', prog: 'ChemDraw.Document.6.0', name: '', picture: null, picture_name: '', group: 0, width_in: null, cdx: cdxmlToCdx(cdxml(order)) }];
      plan.compounds = [I.newCompound('3a', 'Rhenium')];
      plan.own_objects = [[]];
      await assignStructures(plan, { facts: async (ms) => ms.map(() => null), molfileOf: cdxmlMolfile });
      return plan.warnings.join(' ');
    };
    expect(await imported(4)).toMatch(/quadruple bonds/i);
    expect(await imported(3)).not.toMatch(/quadruple/i);
    const checked = async (order: number) => (await readCdxml('a.cdxml', new TextEncoder().encode(cdxml(order)), async () => '[Re][Re]')).notes.join(' ');
    expect(await checked(4)).toMatch(/quadruple bonds were read as single bonds/);
    expect(await checked(3)).not.toMatch(/quadruple/);
  });
});

it('a scheme page in an SI project is drawn again when the R/S and E/Z labels are known', async () => {
  const p = await SiProject.create(new MemoryFolder('P'), 'P');
  const scheme = await p.addScheme((await p.addSection('data', 'Products')).id);
  const page = new SiSchemePage({
    project: p, scheme, flash: () => {}, label: (r) => r, mentionable: () => [], contentsOf: () => null, molfileOf: () => ({ molblock: null }), pictureOf: () => null,
    drawingSvg: () => null, editStructure: () => {}, readClipboard: async () => ({}) as never, idOf: () => '1', chosen: () => {}, redraw: () => {}, openCompound: () => {},
  });
  const shown = (page as unknown as { preview: HTMLElement }).preview, drawn = vi.spyOn(page, 'drawPreview');
  document.body.append(shown);
  const settled = async () => { await new Promise((r) => setTimeout(r, 20)); await Promise.all(drawn.mock.results.map((r) => r.value)); drawn.mockClear(); };
  await page.drawPreview();
  await settled();
  tellStereo();
  expect(drawn).toHaveBeenCalledTimes(1);
  await settled();
  // (a page no longer shown is left alone)
  shown.remove();
  tellStereo();
  expect(drawn).not.toHaveBeenCalled();
});
