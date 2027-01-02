// What the Analysis panel lists from the real model for drawn ions: no value of another step or of the neutral compound on an atom.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { beforeAll, expect, it } from 'vitest';
import { predictPka, usePkaModel } from '../src/chem/pka/pka-model';
import { panelProps } from '../src/chem/props';
import { pkaTip } from '../src/ui/analysis-panel';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
  const b = readFileSync('public/pka/pka-net-clean.dat');
  usePkaModel(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
}, 30000);
const shown = (smiles: string) => { const m = RDKit.get_mol(smiles); try { return panelProps(RDKit, m, (json) => predictPka(json, RDKit)); } finally { m.delete(); } };

it('gives bicarbonate none of carbonic acid’s values as its own', () => {
  // Ref: src/kb/pka-water.json, Carbonic acid: 6.35 (apparent) and 3.58 (H₂CO₃) are the first step; the ion's own is the second
  for (const s of ['OC(=O)[O-].[Na+]', '[O-]C(=O)O']) expect(shown(s).pka.filter((x) => x.kind === 'acid' && x.value < 9)).toEqual([]);
});
it('gives an anilinium no N–H value of the neutral aniline’s', () => {
  // Ref: src/kb/pka-key.json, Bordwell et al., J. Org. Chem. 1977, 42, 1817: aniline's N–H is 30.6 in DMSO, so its conjugate acid's H⁺ can't be near it
  for (const s of ['[NH3+]c1ccc(F)cc1.[Cl-]', '[NH3+]c1ccc([N+](=O)[O-])cc1', '[NH3+]c1ccccc1']) {
    const { pka } = shown(s);
    expect(pka.map((x) => x.kind)).toEqual(['base']);
    expect(pka.every((x) => x.value < 15 && (x.dmso?.value ?? 0) < 15)).toBe(true);
  }
});
it.each([
  // Ref: Hall, J. Am. Chem. Soc. 1957, 79, 5441: ethylenediamine's conjugate acid loses its first H⁺ at 7.52 and its second at 9.98
  // Ref: Bjerrum et al., Stability Constants, Chemical Society, London, 1958: piperazine's, 5.68 and 9.82
  ['NCCN', '[NH3+]CCN', '[NH3+]CC[NH3+].[Cl-].[Cl-]', 7.52, 9.98], ['C1CNCCN1', 'C1C[NH2+]CCN1', 'C1C[NH2+]CC[NH2+]1', 5.68, 9.82],
])('tells the steps of %s in the order its drawn form goes through them', (neutral, one, two, low, high) => {
  const steps = (s: string) => shown(s).pka.map((x) => [x.kind, x.value, ...(x.from.how === 'measured' ? x.from.later ?? [] : [])]);
  expect([steps(neutral), steps(one), steps(two)]).toEqual([[['base', high, low]], [['base', high], ['base', low]], [['base', low, high]]]);
  // (the neutral one takes them; the salt, whose preview has lost one, loses them)
  expect(pkaTip(shown(neutral).pka[0])).toContain(`This is for the first H⁺ it takes. Once it has that one, the next has ${low}.`);
  expect(pkaTip(shown(two).pka[0])).toContain(`This is for losing the first H⁺. Once it is gone, the next has ${high}.`);
  // (the other nitrogen still has its H⁺ at the lower one, and not at the higher)
  const why = (s: string, v: number) => [...shown(s).pka.find((x) => x.value === v)!.known!.reasons, ...shown(s).pka.find((x) => x.value === v)!.known!.against].map((f) => f.cls);
  for (const s of [one, two]) expect([s, why(s, low)]).toEqual([s, ['charge']]);
  for (const s of [neutral, one]) expect([s, why(s, high)]).toEqual([s, ['induction']]);
});
it('keeps the reasons of an amino acid’s ammoniums as they are however it is drawn', () => {
  // no source needed: which effect only. Lysine's side chain has its H⁺ when the α-nitrogen loses its own, too far away to count
  for (const s of ['[NH3+]CCCCC([NH3+])C(=O)O', '[NH3+]CCCCC([NH3+])C(=O)[O-]']) expect(shown(s).pka.find((x) => x.value === 8.95)!.known!.reasons.map((f) => f.cls)).toEqual(['induction']);
});
