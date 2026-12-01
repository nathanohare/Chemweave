// Every Analysis panel estimate over a spread of textbook molecules, small to very large: each
// number is finite or left out (null), never Infinity, NaN, zero or negative where that makes no
// sense, and Joback's points keep their order (melting below boiling below critical). These are
// sanity bounds, not measured values; the estimates themselves are checked against cited data in
// tests/analysis.test.ts and tests/chem-estimate-fixes.test.ts.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { panelProps } from '../src/chem/props';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

const MOLS = [
  'CC', 'CCO', 'OC=O', 'CC(=O)O', 'CC(C)=O', 'CCOC(C)=O', 'c1ccccc1', 'Oc1ccccc1', 'Nc1ccccc1', 'c1ccncc1',
  'C=Cc1ccccc1', 'C#C', 'CC#N', 'ClC(Cl)Cl', 'FC(F)F', 'OCC(F)(F)F', 'C1CCCCC1', 'O=C1CCCCC1', 'CN(C)C=O',
  'NCCO', 'CCN(CC)CC', 'CCSCC', 'OO', 'CC(=O)Oc1ccccc1C(=O)O', 'OCC(O)CO', 'OC(=O)CC(O)(CC(=O)O)C(=O)O',
  'c1ccc2cc3ccccc3cc2c1', 'C[C@H](N)C(=O)O', 'OC1C(O)C(O)C(O)C(O)C1O', 'N#CNC(N)=N', 'CN=C=NC',
  'FC(F)(F)C(F)(F)C(F)(F)C(F)(F)C(F)(F)C(F)(F)CCO',
  // long chains and big rings, past the vapor pressure method's range
  'C'.repeat(16), 'C'.repeat(40), 'C'.repeat(120), 'OC(=O)' + 'C'.repeat(60) + 'C(=O)O',
  'c1ccc2c(c1)ccc1c2ccc2c1ccc1c2ccc2c1ccc1c2ccc2ccccc12',
  // no Joback groups (left out, with a reason)
  'C', 'O', 'N', 'C[Si](C)(C)C', 'CS(C)=O', '[NH4+]',
];

const POSITIVE = ['vp', 'henry', 'density', 'tb', 'tm', 'tc', 'pc', 'vc', 'cp', 'hvap'];

describe('Analysis panel estimates stay sane', () => {
  for (const smi of MOLS) {
    it(smi.length > 40 ? `${smi.slice(0, 40)}…` : smi, () => {
      const m = RDKit.get_mol(smi);
      const p = (() => { try { return panelProps(RDKit, m); } finally { m.delete(); } })();
      const j = p.joback;
      const nums: [string, number | null | undefined][] = [
        ['clogp', p.clogp], ['logS', p.logS], ['vp', p.vp], ['henry', p.henry], ['density', p.density],
        ['tb', j.tb], ['tm', j.tm], ['tc', j.tc], ['pc', j.pc], ['vc', j.vc], ['hf', j.hf], ['gf', j.gf], ['cp', j.cp], ['hvap', j.hvap], ['hfus', j.hfus],
        ...p.pka.map((s): [string, number] => [`pKa ${s.group}`, s.pka]),
      ];
      for (const [k, v] of nums) {
        if (v === null || v === undefined) continue;
        expect(Number.isFinite(v), `${k} = ${v}`).toBe(true);
        if (POSITIVE.includes(k)) expect(v, k).toBeGreaterThan(0);
      }
      if (j.tb !== null && j.tc) expect(j.tc).toBeGreaterThan(j.tb);
      if (j.tb !== null && j.tm !== null) expect(j.tm).toBeLessThan(j.tb);
      if (j.tb === null) expect(j.missing).toBeTruthy();
      if (p.density !== null) { expect(p.density).toBeGreaterThan(0.3); expect(p.density).toBeLessThan(4); }
      for (const s of p.pka) { expect(s.pka).toBeGreaterThan(-15); expect(s.pka).toBeLessThan(60); }
    });
  }
});
