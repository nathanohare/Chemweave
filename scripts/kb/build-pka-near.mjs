// The measured compounds of each group the pKa model leaves out (src/kb/pka-near.json), so that a
// left-out site can name the most similar compound with a measured value, as a comparison.
//
// Each water compound of the Knowledge Base's pKa tables is run through predictPka itself: each
// measured water value it shows is filed under the group the network gives that site, so the
// comparison is always one the app would show for that compound. [name, SMILES, the site's atom in
// that SMILES, 0 acid | 1 base, value, its sources' index in papers].
//
// Run after the pKa data, the network file or src/chem/pka/pka-model.ts changes:
//   node scripts/kb/build-pka-near.mjs
import { createRequire } from 'module';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(path.join(ROOT, 'package.json'));
const { build } = require('esbuild');
const RD = await require('@rdkit/rdkit')();

// (the app's own code, bundled for node; pka-near.json itself is left out, as it is being made)
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pka-near-'));
const entry = path.join(dir, 'entry.ts');
fs.writeFileSync(entry, `export { predictPka, usePkaModel } from ${JSON.stringify(path.join(ROOT, 'src/chem/pka/pka-model'))};
export { PKA_VALUES } from ${JSON.stringify(path.join(ROOT, 'src/kb/pka'))};\n`);
const out = path.join(dir, 'lib.mjs');
await build({
  entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'warning',
  plugins: [{ name: 'no-near', setup(b) { b.onLoad({ filter: /pka-near\.json$/ }, () => ({ contents: '{"papers":[],"groups":{}}', loader: 'json' })); } }],
});
const lib = await import(pathToFileURL(out).href);
const bytes = fs.readFileSync(path.join(ROOT, 'public/pka/pka-net-clean.dat'));
lib.usePkaModel(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

const groups = {};
const papers = [], paperAt = new Map();
const seen = new Set();
let n = 0;
const noNear = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'src/kb/pka-sites.json'), 'utf8')).rows.filter((e) => e.near === false).map((e) => e.name));
for (const v of lib.PKA_VALUES) { // bounded: one pass over the table
  if (v.solvent !== 'Water') continue;
  const mol = RD.get_mol(v.smiles);
  if (!mol) continue;
  try {
    const key = mol.get_smiles();
    if (seen.has(key)) continue;
    seen.add(key);
    const answer = lib.predictPka(mol.get_json(), RD);
    for (const s of answer?.sites ?? []) { // bounded: the compound's sites
      if (s.solvent !== 'water' || s.from.how !== 'measured') continue;
      // (a curated value that overlaps another site's, or belongs to an ion, is no comparison)
      if (s.from.coupled || noNear.has(s.from.name)) continue;
      if (!paperAt.has(s.from.paper)) { paperAt.set(s.from.paper, papers.length); papers.push(s.from.paper); }
      (groups[s.group] ??= []).push([s.from.name, v.smiles, s.atom, s.kind === 'base' ? 1 : 0, Math.round(s.value * 100) / 100, paperAt.get(s.from.paper)]);
      n++;
    }
  } finally { mol.delete(); }
}
fs.rmSync(dir, { recursive: true, force: true });
fs.writeFileSync(path.join(ROOT, 'src/kb/pka-near.json'), JSON.stringify({ papers, groups }) + '\n');
console.log('compounds', n, 'groups', Object.keys(groups).length);
