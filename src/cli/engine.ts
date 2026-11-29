// The chemistry engines for the command line and the MCP server, loaded in Node instead of in the
// app's background workers: RDKit (the same WebAssembly build the app uses) for SMILES, formulas
// and masses, OPSIN for names, and an XML reader (jsdom's) so the app's own CDXML, CML and Marvin
// readers run unchanged. Each loads the first time it is needed.

/* eslint-disable @typescript-eslint/no-explicit-any */
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'fflate';
import { respond } from '../worker/chem-respond';
import type { ChemRequest, ChemResponse } from '../worker/chem-worker';

const require = createRequire(import.meta.url);

let rdkit: Promise<any> | null = null;

/** RDKit, loaded once. */
export function loadRDKit(): Promise<any> {
  if (!rdkit) rdkit = (require('@rdkit/rdkit') as () => Promise<any>)();
  return rdkit;
}

let nextId = 1;
/** A chemistry request answered as the app's background worker answers it (src/worker/chem-respond.ts). */
export async function ask<T extends ChemResponse['type']>(m: Omit<Extract<ChemRequest, { type: T }>, 'id'>): Promise<Extract<ChemResponse, { type: T }>> {
  const RDKit = await loadRDKit();
  const answer = respond(RDKit, { ...m, id: nextId++ } as unknown as Exclude<ChemRequest, { type: 'init' }>, () => {});
  if (answer.type === 'error') throw new Error(answer.message);
  return answer as Extract<ChemResponse, { type: T }>;
}

/** A molfile laid out from SMILES (as pasting SMILES in the app does), or null when RDKit can't read it. */
export async function smilesToMol(smiles: string): Promise<string | null> {
  return (await ask<'smilesToMol'>({ type: 'smilesToMol', smiles })).molblock;
}

export async function molToSmiles(molblock: string): Promise<string | null> {
  return (await ask<'molToSmiles'>({ type: 'molToSmiles', molblock })).smiles;
}

/** InChI and InChIKey of a molfile, or nulls when RDKit can't read it or has no InChI. */
export async function inchiOf(molblock: string): Promise<{ inchi: string | null; inchiKey: string | null }> {
  const RDKit = await loadRDKit();
  const mol = RDKit.get_mol(molblock);
  try {
    if (!mol?.is_valid()) return { inchi: null, inchiKey: null };
    const inchi: string = mol.get_inchi?.() ?? '';
    return { inchi: inchi || null, inchiKey: inchi && RDKit.get_inchikey_for_inchi ? RDKit.get_inchikey_for_inchi(inchi) || null : null };
  } finally {
    mol?.delete();
  }
}

/** Where a file the app keeps in public/ is: beside the built command line, or in the source tree. */
export function publicFile(name: string): string {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const p of [join(here, name), join(here, 'public', name), join(here, '..', 'public', name), join(here, '..', '..', 'public', name)]) {
    if (existsSync(p)) return p;
  }
  throw new Error(`${name} was not found next to the command line`);
}

let opsinReady = false;
/** A name read by OPSIN, as its JSON reply (see src/chem/names.ts, parseReply). */
export async function parseName(name: string): Promise<string> {
  const opsin = await import('../vendor/opsin/opsin.js');
  if (!opsinReady) {
    const err = opsin.load(new Int8Array(gunzipSync(new Uint8Array(readFileSync(publicFile('opsin/opsin-data.dat')))).buffer));
    if (err) throw new Error('The name reader failed to start: ' + err);
    opsinReady = true;
  }
  try {
    return opsin.parse(name);
  } catch (e) {
    return JSON.stringify({ ok: false, message: String(e) });
  }
}

let domReady = false;
/** DOMParser and XMLSerializer for the app's XML readers and writers, which Node does not have. */
export function installDom(): void {
  if (domReady || typeof (globalThis as any).DOMParser !== 'undefined') { domReady = true; return; }
  const { JSDOM } = require('jsdom');
  const w = new JSDOM('').window;
  const g = globalThis as any;
  for (const k of ['DOMParser', 'XMLSerializer', 'Node', 'Element', 'Document', 'DOMException']) if (g[k] === undefined) g[k] = w[k];
  domReady = true;
}
