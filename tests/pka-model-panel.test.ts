// What the Analysis panel lists from the real model for drawn ions: no value of another step or of the neutral compound on an atom.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { beforeAll, expect, it } from 'vitest';
import { predictPka, usePkaModel } from '../src/chem/pka/pka-model';
import { panelProps } from '../src/chem/props';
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
