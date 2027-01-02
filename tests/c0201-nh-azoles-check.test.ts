// @vitest-environment jsdom
//
// Check NMR Data: the ¹³C list of an NH azole or an amidinium salt, whose alike carbons the drawing makes differ.
import { createRequire } from 'node:module';
import { beforeAll, expect, it } from 'vitest';
import { parsePeakReport } from '../src/chem/nmr/check';
import { namerGraph } from '../src/chem/namer-graph';
import * as panel from '../src/ui/nmr-panel';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
/** What the check says but for "ok" of a ¹³C list, the carbons predicted at `c13` in atom order (made-up shifts; the count is by symmetry). */
function check(smiles: string, c13: number[], list: string) {
  const m = RDKit.get_mol(smiles), g = namerGraph(m);
  m.delete();
  let k = 0;
  const shifts = g.atoms.map((a) => ({ c13: a.el === 'C' ? { value: c13[k++], spread: 1, n: 1, radius: 3 } : null, h1: null }));
  return panel.checkMeasured({ rows: panel.nmrRows(g, shifts as never), graph: g as never }, parsePeakReport(`13C NMR (101 MHz, DMSO-d6) δ ${list}.`).lists[0], 'DMSO-d6', []);
}
const faults = (r: ReturnType<typeof check>) => r.res.findings.filter((f) => f.severity === 'bad' || f.severity === 'warn').map((f) => f.text);
const BENZIMIDAZOLE: [string, number[]] = ['c1ccc2[nH]cnc2c1', [122, 121, 112, 134, 142, 143, 119]];

it('takes the signal two carbons share by exchange or by a shared charge', () => {
  const r = check(...BENZIMIDAZOLE, '142.3, 138.0, 122.0, 115.6');
  expect(faults(r)).toEqual([]);
  expect(r.pred.map((p) => p.shift)).toEqual([121.5, 115.5, 138.5, 142]);
  expect(r.rowIdx).toHaveLength(4);
  expect(r.res.findings.at(-1)!.text).toContain('are compared as one signal, at their mean');
  expect(faults(check('Cc1cc(C)[nH]n1', [13, 148, 104, 140, 11], '144.0, 104.0, 12.1'))).toEqual([]);
  expect(check('C[n+]1ccn(C)c1', [36, 123, 123, 36, 137], '137.0, 123.4, 35.7').res.findings.filter((f) => /different carbons/.test(f.text))).toEqual([]);
});
it('compares them as drawn where the list has both, and still finds a wrong peak', () => {
  const slow = check(...BENZIMIDAZOLE, '143.2, 142.3, 134.0, 122.5, 121.6, 119.0, 112.1');
  expect(faults(slow)).toEqual([]);
  expect(slow.pred).toHaveLength(7);
  expect(faults(check(...BENZIMIDAZOLE, '142.3, 138.0, 122.0, 55.6')).some((t) => t.startsWith('55.6 has no match'))).toBe(true);
});
