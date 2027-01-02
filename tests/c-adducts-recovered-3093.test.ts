// HRMS adducts that lose a group by name, in Import SI and for a salt's compound, and a table's cells that tell of recovered starting material
// (coordinators #3093 and #3091). Exact masses: C 12, H 1.00783, N 14.00307, O 15.99491, less an electron's 0.00055 (IUPAC atomic masses 2016).
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { molFacts } from '../src/si/chem';
import { compoundHrms } from '../src/si/checks';
import { fitsDoubt, settleAdduct } from '../src/si/hrms-evidence';
import { rowFields } from '../src/si/ms-parse';
import type { Json } from '../src/si/project';
import * as I from '../src/si/si-import';
import { openProject } from './review-batch06-helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
const factsOf = (smiles: string) => { const m = RDKit.get_mol(smiles), f = molFacts(RDKit, m.get_molblock()); m.delete(); return f; };

/** What Import SI stores of an HRMS line of N-Boc-pyrrolidine's fragment, C5H10NO2⁺ 116.0706, once its structure is known. */
function imported(adduct: string, smiles = 'CC(C)(C)OC(=O)N1CCCC1') {
  const c = I.newCompound('1', 'Example');
  I.parseData(`HRMS (ESI) m/z: ${adduct} calcd for C5H10NO2+ 116.0706, found 116.0707.`, c);
  settleAdduct(c, factsOf(smiles));
  return { hrms: c.values.hrms as { adduct?: string; formula?: string; undecided?: { adduct?: { why: string } } }, warnings: c.warnings };
}

describe('an adduct printed with the group it loses', () => {
  it('is read with the group’s small letter', () => {
    for (const a of ['[M−tBu+2H]+', '[M−tBu+2H]⁺', '[M–t-Bu+2H]⁺', '[M − tBu + 2H]+', '[M-tert-Bu+2H]+']) {
      const { hrms, warnings } = imported(a);
      expect([hrms.adduct, hrms.formula, warnings], a).toEqual(['[M−tBu+2H]+', 'C9H17NO2', []]);
    }
    expect(imported('[M+2H−tBu]+').hrms).toMatchObject({ adduct: '[M+2H−tBu]+', formula: 'C9H17NO2' });
  });
  it('is asked about when it can’t be read, never taken for another', () => {
    // (also where the ion's mass is that of the structure's [M+H]+: proline without its stereo)
    for (const a of ['[M−isobutene+H]+', '[M−OtBu]+', '[M+nBu4N]+', '[M−(t-Bu)+2H]⁺', '(M−isobutene+H)+', '[M−t-BuOH+H]+', '[M–i-PrOH+H]+']) for (const smiles of ['CC(C)(C)OC(=O)N1CCCC1', 'OC(=O)C1CCCN1']) {
      const { hrms, warnings } = imported(a, smiles);
      expect([hrms.adduct, hrms.formula, hrms.undecided?.adduct?.why], a).toEqual([undefined, undefined, `The adduct printed, ${a}, can’t be read`]);
      expect(warnings.join(), a).toContain('left empty');
    }
    // (an isotope's peak is that ion's)
    for (const t of ['[M+H (35Cl)]+', '[M+H+2]+']) expect(I.parseHrms(`HRMS (ESI) m/z: ${t} found 116.0707`)[0].adduct, t).toBe('[M+H]+');
    // (with no charge written, and with none printed at all, as before)
    expect(I.parseHrms('HRMS (ESI) m/z: [M+H] found 116.0707')[0].adduct).toBe('[M+H]+');
  });
  it('is never filled in by Accept All, and says nothing of which drawing is the compound', () => {
    const c = I.newCompound('1', 'Example');
    I.parseData('HRMS (ESI) m/z: [M−isobutene+H]+ calcd for C5H10NO2+ 116.0706, found 116.0707.', c);
    for (const smiles of ['OC(=O)C1CCCN1', 'CC(C)(C)OC(=O)N1CCCC1']) expect(fitsDoubt(c, factsOf(smiles)), smiles).toBeNull();
    settleAdduct(c, null);
    expect((c.values.hrms as { undecided?: { adduct?: { doubtful?: boolean } } }).undecided?.adduct?.doubtful).toBe(true);
  });
  it('doesn’t take the place of an HRMS read before it', () => {
    const line = 'HRMS (ESI) m/z: [M+H]+ calcd for C9H18NO2 172.1332, found 172.1331; HRMS (ESI) m/z: [M−isobutene+H]+ calcd for C5H10NO2 116.0706, found 116.0707.';
    const c = I.newCompound('1', 'Example');
    I.parseData(line, c);
    expect(c.values.hrms).toMatchObject({ adduct: '[M+H]+', found: '172.1331' });
  });
});

describe('a salt whose compound loses a group too', () => {
  const mz = async (smiles: string, adduct: string): Promise<string> => {
    const { p } = await openProject(), c = p.compounds[0];
    c.data.fields = [{ key: 'structure' }, { key: 'hrms' }];
    c.data.values = { hrms: { adduct, found: '101.1073' } as unknown as Json } as typeof c.data.values;
    const [got, problem] = compoundHrms(p, c, factsOf(smiles));
    return got ? got.matched!.mz.toFixed(4) : problem;
  };
  // (4-(Boc-amino)piperidine C10H20N2O2; without its Boc C5H13N2⁺ 101.1073, without its tert-butyl C6H13N2O2⁺ 145.0972, whole C10H21N2O2⁺ 201.1598)
  const AMMONIUM = 'CC(C)(C)OC(=O)NC1CC[NH2+]CC1', AMINE = 'CC(C)(C)OC(=O)NC1CCNCC1';
  it('has the counter-ion taken away once', async () => {
    // Source: added up by hand from the IUPAC atomic masses (Pure Appl. Chem. 2021, 93, 573), less an electron
    for (const salt of [`${AMMONIUM}.[O-]C(=O)C(F)(F)F`, `${AMINE}.OC(=O)C(F)(F)F`]) {
      for (const [a, m] of [['[M−TFA−Boc+2H]+', '101.1073'], ['[M−Boc−TFA+2H]+', '101.1073'], ['[M−TFA−tBu+2H]+', '145.0972'], ['[M−TFA+H]+', '201.1598'], ['[M−TFA]+', '201.1598']]) expect(await mz(salt, a), `${salt} ${a}`).toBe(m);
    }
    for (const a of ['[M−Cl−Boc+H]+', '[M−HCl−Boc+2H]+']) expect(await mz(`${AMMONIUM}.[Cl-]`, a), a).toBe('101.1073');
    expect(await mz(AMINE, '[M−TFA−Boc+2H]+')).toContain('removes atoms');
  });
  it('keeps the compound’s own chlorine or acetate when a metal is taken on, or the acid is drawn with no charge', async () => {
    // Source: added up by hand from the IUPAC atomic masses (Pure Appl. Chem. 2021, 93, 573), less an electron:
    // C3H9ClN2Na⁺ 131.0346, C5H13N2O2⁺ 133.0972
    expect(await mz('CC(C)(C)OC(=O)NC(CCl)CN.Cl', '[M−HCl−Boc+H+Na]+')).toBe('131.0346');
    expect(await mz('CCOC(=O)C(N)CNC(=O)OC(C)(C)C.CC(=O)O', '[M−OAc−Boc+H]+')).toBe('133.0972');
  });
  it('keeps the water or alcohol of a solvate for the compound to lose', async () => {
    // Source: added up by hand from the IUPAC atomic masses (Pure Appl. Chem. 2021, 93, 573), less an electron:
    // cumyl alcohol's C9H11⁺ 119.0855, benzhydryl methyl ether's C13H11⁺ 167.0855
    expect(await mz('CC(O)(C)c1ccccc1.O', '[M−H2O+H]+')).toBe('119.0855');
    expect(await mz('COC(c1ccccc1)c1ccccc1.CO', '[M−MeOH+H]+')).toBe('167.0855');
  });
});

describe('a table’s cell that tells of recovered starting material', () => {
  // (no source needed: made-up yields, read as printed)
  const cell = (text: string): [unknown, unknown] => [rowFields({ 'Yield (%)': text }).yield, rowFields({ 'ee (%)': text }).ee];
  it('has the product’s yield where that is based on it', () => {
    for (const t of ['85% (based on recovered SM)', '85 (brsm)', '85% (b.r.s.m.)', '85% based on recovered starting material', '85% (corrected for recovered SM)']) expect(cell(t)[0], t).toBe('85');
    for (const t of ['45 (85 brsm)', '45% (85% based on recovered SM)', '45 (40% recovered 1a)', '45% + 50% SM', '45, SM 50', '45, recovered SM', '45 + SM', '45% with recovered 1a', '45 (SM 50)']) expect(cell(t)[0], t).toBe('45');
  });
  it('has none where the number is the recovered material’s', () => {
    for (const t of ['90% (recovered 12a)', '90% (recovered 1a)', 'ca. 90% SM recovered', '90% SM recovered', '90% of 1a recovered', '90% ee of recovered 1a', '90% recovered SM', '90% SM recovered after 24 h', '90% recovered SM (based on crude NMR)', '90% recovery of SM based on NMR', '45 (1a recovered, after column)']) expect(cell(t), t).toEqual([undefined, undefined]);
    for (const t of ['88% ee (based on recovered SM)', '92% ee (recovered SM, after column)']) expect(cell(t)[1], t).toBeUndefined();
    expect(cell('92% ee (recovered 1a 88% ee)')[1]).toBe('92');
  });
});
