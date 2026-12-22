// Builds src/kb/compounds-data.json: physical constants and pKa values for the compounds listed in
// compounds.txt, from PubChem's records of US government sources whose terms allow reuse (HSDB,
// NIOSH, NOAA CAMEO, OSHA, DOE PAC). Sources without a reuse licence (Haz-Map, ILO cards, NITE) are
// skipped. Every value keeps the name of the source it came from.
//
//   node scripts/kb/build-compounds.mjs            fetch what isn't cached, then build
//   node scripts/kb/build-compounds.mjs --extra    build src/kb/compounds-extra.json, the big table
//   KB_CACHE=/some/dir node scripts/kb/build-compounds.mjs
//
// The big table (--extra) covers the PubChem compounds in extra-cids.txt (made by
// collect-extra-cids.mjs) that an open source gives a physical constant for. Its rows are keyed by
// PubChem CID and carry no CAS numbers: CAS's terms require a licence to publish them in bulk.
//
// PubChem asks for no more than 5 requests a second; this makes about 2 a second.

import { corrected } from './corrections.mjs';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { compoundRecordFrom, hasConstants } from '../../src/kb/pubchem-record.ts';

const here = new URL('.', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1');
const root = join(here, '..', '..');
const cache = process.env.KB_CACHE || join(tmpdir(), 'kb-pubchem-cache');
mkdirSync(cache, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, file) {
  const path = join(cache, file);
  if (existsSync(path)) return JSON.parse(readFileSync(path, 'utf8'));
  for (let i = 0; i < 4; i++) {
    await sleep(450);
    const r = await fetch(url).catch(() => null);
    if (r?.ok) { const j = await r.json(); writeFileSync(path, JSON.stringify(j)); return j; }
    if (r && r.status === 404) { writeFileSync(path, 'null'); return null; }
    await sleep(2000 * (i + 1));
  }
  throw new Error(`PubChem didn't answer: ${url}`);
}

/**
 * CAS Registry Numbers need a licence from CAS to publish or search by, so the bundled tables are
 * keyed by PubChem CID and hold none: the app looks a compound's CAS RN up live when asked. Source
 * texts sometimes quote one ("Streptomycin sulfate; 3810-74-0"); those are taken out too.
 */
const CAS_IN_TEXT = /\s*[;,(]?\s*\b(?:CAS(?: RN| No\.?)?:?\s*)?(\d{2,7})-(\d{2})-(\d)\b\)?/g;
function casCheckOk(a, b, d) {
  const digits = (a + b).split('').reverse();
  return digits.reduce((s, x, i) => s + Number(x) * (i + 1), 0) % 10 === Number(d);
}
export function withoutCas(value) {
  if (typeof value === 'string') return value.replace(CAS_IN_TEXT, (m, a, b, d) => (casCheckOk(a, b, d) ? '' : m));
  if (Array.isArray(value)) return value.map(withoutCas);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([k]) => k !== 'cas').map(([k, v]) => [k, withoutCas(v)]));
  return value;
}

function readList() {
  return readFileSync(join(here, 'compounds.txt'), 'utf8').split('\n')
    .map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    .map((l) => { const [name, ask] = l.split('|').map((s) => s.trim()); return { name, ask: ask || name }; });
}

async function main() {
  const list = readList();
  const out = [];
  for (const [n, c] of list.entries()) {
    let cid = null;
    if (/^CID:\d+$/.test(c.ask)) cid = Number(c.ask.slice(4));
    else {
      const j = await get(`https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/${encodeURIComponent(c.ask)}/cids/JSON`, `cid-${c.ask.replace(/[^a-z0-9]+/gi, '_')}.json`);
      cid = j?.IdentifierList?.CID?.[0] ?? null;
    }
    if (!cid) { console.warn(`! ${c.name}: not found on PubChem`); continue; }
    const props = await get(`https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/${cid}/property/MolecularFormula,MolecularWeight,SMILES/JSON`, `prop-${cid}.json`);
    const p = props?.PropertyTable?.Properties?.[0] ?? {};
    const view = await get(`https://pubchem.ncbi.nlm.nih.gov/rest/pug_view/data/compound/${cid}/JSON`, `view-${cid}.json`);
    const rec = view?.Record ?? {};
    out.push(corrected(compoundRecordFrom({ name: c.name, cid, formula: p.MolecularFormula, mw: p.MolecularWeight, smiles: p.SMILES, view: rec })));
    process.stdout.write(`\r${n + 1}/${list.length} ${c.name.padEnd(50)}`);
  }
  process.stdout.write('\n');
  const file = join(root, 'src', 'kb', 'compounds-data.json');
  writeFileSync(file, JSON.stringify({
    built: new Date().toISOString().slice(0, 10),
    note: 'Built by scripts/kb/build-compounds.mjs from PubChem records of HSDB, NIOSH, NOAA CAMEO, OSHA and DOE PAC (US government data, public domain). Keyed by PubChem CID; no CAS numbers.',
    compounds: withoutCas(out),
  }, null, 0).replace(/\},\{"name"/g, '},\n{"name"') + '\n');
  console.log(`Wrote ${out.length} compounds to ${file}`);
}

/** The big table: every CID in extra-cids.txt with an open physical constant, except the compounds above. */
async function extra() {
  const core = new Set(JSON.parse(readFileSync(join(root, 'src', 'kb', 'compounds-data.json'), 'utf8')).compounds.map((c) => c.cid));
  const cids = [...new Set(readFileSync(join(here, 'extra-cids.txt'), 'utf8').split('\n').map((l) => l.trim()).filter((l) => /^\d+$/.test(l)).map(Number))].filter((c) => !core.has(c));
  // formula, molar mass, SMILES and title, a hundred compounds a request
  const props = new Map();
  for (let i = 0; i < cids.length; i += 100) {
    const part = cids.slice(i, i + 100);
    const url = (ids) => `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/${ids.join(',')}/property/Title,MolecularFormula,MolecularWeight,SMILES,Charge/JSON`;
    // PubChem refuses a whole batch for one bad CID: then ask for each on its own, skipping any it refuses
    let got = await get(url(part), `props-${part[0]}-${part.length}.json`).catch(() => undefined);
    if (got === undefined) {
      got = { PropertyTable: { Properties: [] } };
      for (const c of part) {
        const one = await get(url([c]), `props-${c}-1.json`).catch(() => null);
        got.PropertyTable.Properties.push(...(one?.PropertyTable?.Properties ?? []));
      }
    }
    for (const p of got?.PropertyTable?.Properties ?? []) props.set(p.CID, p);
  }
  // RDKit's own SMILES (the app's search compares these), made here once rather than in the window
  const RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
  const canon = (smi) => {
    const mol = RDKit.get_mol(smi);
    try { return mol && mol.is_valid() ? mol.get_smiles() : smi; } finally { mol?.delete(); }
  };
  const out = [];
  let n = 0;
  for (const cid of cids) {
    n++;
    const p = props.get(cid);
    // single named compounds only: no title, no structure or a polymer is left out
    if (!p?.Title || !p.SMILES || !p.MolecularWeight || /\*/.test(p.SMILES)) continue;
    // one record PubChem won't serve is skipped (and tried again next run), not the whole build
    const view = await get(`https://pubchem.ncbi.nlm.nih.gov/rest/pug_view/data/compound/${cid}/JSON`, `view-${cid}.json`).catch((e) => { console.warn(`\n! ${e.message}`); return null; });
    if (!view?.Record) continue;
    const raw = compoundRecordFrom({ name: p.Title, cid, formula: p.MolecularFormula, mw: p.MolecularWeight, smiles: p.SMILES, view: view.Record });
    const r = corrected(raw);
    // (exact structure search takes the big table's structures as canonical: a corrected one too)
    if (r.smiles) r.smiles = canon(r.smiles);
    // the big table never shows pKa
    delete r.pka;
    // (one whose only constants were another compound's keeps its row, with its mass)
    if (hasConstants(raw)) out.push(r);
    if (n % 25 === 0) process.stdout.write(`\r${n}/${cids.length} kept ${out.length}   `);
  }
  process.stdout.write('\n');
  out.sort((a, b) => a.name.localeCompare(b.name));
  // empty fields left out to keep the file small
  const lean = out.map((r) => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== null && v !== false && !(Array.isArray(v) && !v.length))));
  const file = join(root, 'src', 'kb', 'compounds-extra.json');
  writeFileSync(file, JSON.stringify({
    built: new Date().toISOString().slice(0, 10),
    note: 'Built by scripts/kb/build-compounds.mjs --extra from PubChem records of HSDB, NIOSH, NOAA CAMEO, OSHA and DOE PAC (US government data, public domain). Keyed by PubChem CID; no CAS numbers.',
    compounds: withoutCas(lean),
  }).replace(/\},\{"name"/g, '},\n{"name"') + '\n');
  console.log(`Wrote ${out.length} compounds to ${file}`);
}

if (process.argv.includes('--extra')) await extra(); else await main();
