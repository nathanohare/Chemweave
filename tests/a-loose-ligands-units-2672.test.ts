// The rules that write loosely typed metal formulas as the label reader takes them (loose-ligands.ts): what they leave alone, and their time on long labels.
// No source needed: no chemistry value is checked, only which spellings are changed.

import { expect, it } from 'vitest';
import { lacksCharge, looseLigands, paddlewheelHalves, twoCompounds } from '../src/chem/loose-ligands';

it('leaves a hydroxide\'s, an ammine\'s and an alkyl\'s own formulas', () => {
  for (const label of ['CrOH2', 'Cr(OH)2+', 'CuNH3+', 'PdMeCN', 'CpFePPh32+', 'PtBu2Me', 'TiOR4', 'PdOR42−', 'POPh3', 'PSMe3', 'BOH3', 'NaCl', 'AcOR2', 'Pd(MeCN)4(BF4)2', 'NaMn(CO)5', 'NaSR1', 'AuSR0', 'PdClSR2']) expect(looseLigands(label), label).toBe(label);
});
it('halves only a dimer of four carboxylates', () => {
  for (const label of ['Rh(OAc)4', 'Rh2(OAc)3', 'Rh2(OAc)2', 'Rh2(CO)4', 'Rh2(esp)4']) expect(paddlewheelHalves(label), label).toBeNull();
  expect(paddlewheelHalves('Rh2(OAc)4(H2O)2')).toEqual(['Rh(OAc)2(H2O)', 'Rh(OAc)2(H2O)']);
});
it('writes a label it changed the same when given it again', () => {
  for (const label of ['ClTiOR3', 'CrOH263+', 'PdPPh32Cl2', 'CuPF6(MeCN)4', 'PPh2SMe', 'PtCl3(C2H4)K', 'NaCpFe(CO)2', 'Rh2OAc4']) { const once = looseLigands(label); expect([once === label, looseLigands(once)], label).toEqual([false, once]); }
});
it('takes no long time over a long label', () => {
  const start = performance.now();
  for (const label of ['Pt(' + 'CH2=CHMe)('.repeat(3000), 'Cu' + '(MeCN)4'.repeat(4000), 'Cl'.repeat(9000), 'Fe' + '(CO)'.repeat(28) + 'N']) { looseLigands(label); paddlewheelHalves(label); lacksCharge(label); twoCompounds(label); }
  expect(performance.now() - start).toBeLessThan(500);
});
it('takes a phosphine by its place in the label as rewritten, and every ethylene', () => {
  expect(looseLigands('(Ph2PSMe)PtBu2(o-Tol)')).toBe('(P(SMe)Ph2)(P(tBu)2(o-Tol))');
  expect(looseLigands('PtClC2H4C2H4K')).toBe('KPtCl(C2H4)(C2H4)');
});
