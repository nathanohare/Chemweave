// Predicted 1H spectrum of one structure (shifts as the app predicts them, spectrum as the app
// simulates it at Balanced quality), as JSON for mockups and checks.
//   node spectrum_demo.mjs TABLE NET SMILES [MHz] > out.json
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { namerGraph } from '../../src/chem/namer-graph';
import { envCodes } from '../../src/chem/nmr/env';
import { ShiftTable } from '../../src/chem/nmr/lookup';
import { ShiftNet } from '../../src/chem/nmr/net';
import { protonGroups } from '../../src/chem/nmr/coupling';
import { exchangeRange } from '../../src/chem/nmr/exchange';
import { predictSpectrum, predictedGaps, sampleSpectrum } from '../../src/chem/nmr/spectrum';

const require = createRequire(import.meta.url);
const RDKit = await require(process.cwd() + '/node_modules/@rdkit/rdkit/dist/RDKit_minimal.js')();
const [tablePath, netPath, smiles, mhzArg] = process.argv.slice(2);
const sf = Number(mhzArg ?? 400);
const read = (p: string) => { const b = readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const table = new ShiftTable(read(tablePath));
const net = new ShiftNet(read(netPath));
const mol = RDKit.get_mol(smiles);
const g = namerGraph(mol);
mol.delete();
const shifts = table.predictAll(g, 'CDCl3');
net.apply(g, shifts, 'CDCl3');
const h1 = g.atoms.map(() => NaN);
for (const s of shifts) if (s.hCount && s.h1) h1[s.atom] = s.h1.value;
const codes = envCodes(g).map((c) => c[c.length - 1]);
const groups = protonGroups(g, h1, codes);
// exchanging N-H and O-H are left out of the plot, as the NMR panel leaves them out
g.atoms.forEach((_, i) => { if (exchangeRange(g, i, 'CDCl3')) h1[i] = NaN; });
// the app's own simulation (spectrum.ts): H-F couplings, terminal =CH2 cis/trans, the predicted
// CH2 gaps (as the NMR panel passes them) and the quality's cluster limits, so this stays in step
// with the app
const spec = predictSpectrum(g, h1, codes, sf, 'balanced', undefined, undefined, predictedGaps(g, shifts, h1));
const lo = -0.5, hi = 10.5, N = 8000;
const { ppm, y } = sampleSpectrum(spec, hi, lo, N);
console.log(JSON.stringify({ smiles, sf, el: g.atoms.map((a) => a.el), hcount: g.atoms.map((a) => a.h), groups, lines: spec.lines.hz.length, ppm: [...ppm].map((p) => +p.toFixed(4)), y: [...y].map((v) => +v.toFixed(5)) }));
