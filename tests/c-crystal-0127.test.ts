// Crystal structures (CIF files) as SHELXL and other programs write them. The files are built here; the cells and places are made up.
import { describe, expect, it } from 'vitest';
import { readCif } from '../src/chem/cif';
import { crystalTable, elementOf, grow, spaceGroupMarked, structureFromCif, thresholdMarked } from '../src/chem/crystal';
import { qmBonds } from '../src/chem/qm-bonds';

const cif = (sum: string, sites: string[], more = ''): string => `data_x
_cell_length_a 20
_cell_length_b 20
_cell_length_c 20
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
_space_group_name_H-M_alt 'P 1'
${sum ? `_chemical_formula_sum '${sum}'\n` : ''}${more}
loop_
_atom_site_label
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
${sites.join('\n')}
`;
const elements = (sum: string, labels: string[]): string[] => structureFromCif(readCif(cif(sum, labels.map((l, i) => `${l} ${0.1 + 0.15 * i} 0.1 0.1`)))[0]).atoms.map((a) => a.element);

describe('an atom with no type symbol', () => {
  it('is the element of the formula that its label names', () => {
    for (const el of ['Ac', 'Th', 'Pa', 'Np', 'Pu', 'Am', 'Cm', 'Cf', 'Ra', 'Po', 'Pm']) expect(elements(`${el} O2`, [el, 'O1']), el).toEqual([el, 'O']);
    expect(elements('C24 Cf4 O24', ['Cf1', 'C1', 'O1'])).toEqual(['Cf', 'C', 'O']);
    expect(elements('Np', ['Np1', 'Np2'])).toEqual(['Np', 'Np']);
  });
  it('is as before where the formula has no such element', () => {
    expect(elements('C10 H12 O2 P', ['CM1', 'PA1', 'PO1', 'CF3', 'HO1', 'OG1'])).toEqual(['C', 'P', 'P', 'C', 'H', 'O']);
    expect(['AC1', 'CM1', 'PA', 'NP1'].map((l) => elementOf(l, null))).toEqual(['C', 'C', 'P', 'N']);
    expect(elements('C10 H12 N P Pu', ['PU1', 'PA1', 'NP1', 'C1'])).toEqual(['P', 'P', 'N', 'C']);
  });
});

describe('a bond to an actinide', () => {
  it('is as long as its radius allows', () => {
    // Th–C of thorocene, 2.701 Å: Avdeef, Raymond, Hodgson and Zalkin, Inorg. Chem. 1972, 11, 1083; the radius of Th, 2.06 Å: Cordero et al., Dalton Trans. 2008, 2832.
    // (a cyclopentadienyl's are longer, about 2.8 Å)
    const at = (d: number): number => grow(structureFromCif(readCif(cif('C Th', ['Th1 0.1 0.1 0.1', `C1 ${0.1 + d / 20} 0.1 0.1`]))[0])).bonds.length;
    expect([at(2.701), at(2.8), at(3.5)]).toEqual([1, 1, 0]);
  });
  it('is not to the nitrogen of a nitrate, nor to a hydrogen of a tetrahydroborate', () => {
    // Th–N of a nitrate bound by two oxygens about 3.0 Å, Th–O about 2.5 Å; Th–H of Th(BH4)4's bridges about 2.4 Å, of a hydride about 2.1 Å
    // (no source needed: round distances on either side of the limit)
    const at = (el: string, d: number): number[] => [grow(structureFromCif(readCif(cif(`${el} Th`, ['Th1 0.1 0.1 0.1', `${el}1 ${0.1 + d / 20} 0.1 0.1`]))[0])).bonds.length, qmBonds([{ el: 'Th', x: 0, y: 0, z: 0 }, { el, x: d, y: 0, z: 0 }]).length];
    expect([at('N', 3.0), at('N', 2.6), at('O', 2.5), at('H', 2.4), at('H', 2.1), at('C', 2.8)]).toEqual([[0, 0], [1, 1], [1, 1], [0, 0], [1, 1], [1, 1]]);
  });
});

describe('a space group in the table', () => {
  it('has the screw axes that SHELXL writes in brackets', () => {
    for (const [t, want] of [['P2(1)/c', '*P*2_{1}/*c*'], ['P2(1)2(1)2(1)', '*P*2_{1}2_{1}2_{1}'], ['P2(1)', '*P*2_{1}'], ['Pna2(1)', '*Pna*2_{1}'], ['Cmc2(1)', '*Cmc*2_{1}'], ['I4(1)/a', '*I*4_{1}/*a*'], ['P4(3)2(1)2', '*P*4_{3}2_{1}2'], ['P3(1)21', '*P*3_{1}21'], ['P6(3)/mmc', '*P*6_{3}/*mmc*'], ['P12(1)/c1', '*P*2_{1}/*c*']]) expect(spaceGroupMarked(t), t).toBe(want);
  });
  it('is the short symbol of a full one written with no spaces', () => {
    for (const [t, want] of [['P121/c1', '*P*2_{1}/*c*'], ['P1211', '*P*2_{1}'], ['C12/c1', '*C*2/*c*'], ['C1c1', '*Cc*'], ['P121', '*P*2'], ['C2(5)', '*C*2(5)'], ['P1', '*P*1'], ['P112', '*P*112']]) expect(spaceGroupMarked(t), t).toBe(want);
    expect([spaceGroupMarked('R -3 c H'), spaceGroupMarked('R -3 c :H'), spaceGroupMarked('R 3 2')]).toEqual(['*R*3̅*c*:*H*', '*R*3̅*c*:*H*', '*R*32']);
  });
});

describe('the criterion for an observed reflection', () => {
  it('has its quantity where SHELXL-97 leaves it out', () => {
    expect([thresholdMarked('>2sigma(I)'), thresholdMarked('>2\\s(I)'), thresholdMarked('>4sigma(F)'), thresholdMarked('>2')]).toEqual(['*I* > 2σ(*I*)', '*I* > 2σ(*I*)', '*F* > 4σ(*F*)', '>2']);
    expect(crystalTable(readCif(cif('C', ['C1 0 0 0'], '_reflns_threshold_expression >2sigma(I)\n_refine_ls_R_factor_gt 0.03'))[0]).find(([k]) => k === 'r_gt')?.[1]).toBe('Final *R* indexes [*I* > 2σ(*I*)]');
  });
});
