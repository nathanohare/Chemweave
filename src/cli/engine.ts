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
import { respond, engineWorks } from '../worker/chem-respond';
import { tooDeep } from '../chem/engine-guard';
import { STEREO_LEFT_OUT, setStereoEngine, stereoReady } from '../chem/off-screen-stereo';
import type { Doc } from '../model';
import type { ChemRequest, ChemResponse } from '../worker/chem-worker';
import { said } from '../error-text';

const require = createRequire(import.meta.url);

let rdkit: Promise<any> | null = null;
let loaded: any = null;

/** RDKit, loaded once (a load that fails is not kept: the next call loads it again). */
export function loadRDKit(): Promise<any> {
  if (!rdkit) {
    const loading = (require('@rdkit/rdkit') as () => Promise<any>)();
    rdkit = loading;
    loading.then((m) => { if (rdkit === loading) loaded = m; }, () => { if (rdkit === loading) rdkit = null; });
  }
  return rdkit;
}

/**
 * Drop RDKit if it has broken (a trap in its WebAssembly leaves the module unusable, even where the
 * error was caught), so the next call loads a fresh one, as the app's background worker restarts
 * (src/worker/chem-worker.ts); one long `chemweave mcp` session then goes on working.
 */
function dropIfBroken(RDKit: any, trapped = false): boolean {
  if (!trapped && engineWorks(RDKit)) return false;
  // (only the module this caller used is dropped: a caller that was slow to find it broken must not drop one loaded since)
  if (loaded === RDKit) { rdkit = null; loaded = null; }
  return true;
}

/** The engine broke while answering and has been dropped: the same request can be tried again. */
export class EngineBrokeError extends Error {
  constructor() { super('The chemistry engine broke while working on this; try again.'); this.name = 'EngineBrokeError'; }
}

let nextId = 1;
/** A chemistry request answered as the app's background worker answers it (src/worker/chem-respond.ts). */
export async function ask<T extends ChemResponse['type']>(m: Omit<Extract<ChemRequest, { type: T }>, 'id'>): Promise<Extract<ChemResponse, { type: T }>> {
  const RDKit = await loadRDKit();
  let answer: ChemResponse;
  try {
    answer = respond(RDKit, { ...m, id: nextId++ } as unknown as Exclude<ChemRequest, { type: 'init' }>, () => {});
  } catch (e) {
    dropIfBroken(RDKit, e instanceof WebAssembly.RuntimeError);
    throw e;
  }
  if (dropIfBroken(RDKit)) throw new EngineBrokeError();
  if (answer.type === 'error') throw new Error(answer.message);
  return answer as Extract<ChemResponse, { type: T }>;
}

// (from the start: a drawing read or measured before the first is written has its labels too)
setStereoEngine(async (mols) => (await ask<'stereo'>({ type: 'stereo', mols })).results);

/** The R/S and E/Z labels a drawing shows, worked out before it is drawn or written, as the app has them: a note when some could not be. */
export async function labelsReady(doc: Doc): Promise<string[]> {
  return await stereoReady([doc]) ? [] : [STEREO_LEFT_OUT];
}

/** A molfile laid out from SMILES (as pasting SMILES in the app does), or null when RDKit can't read it. */
export async function smilesToMol(smiles: string): Promise<string | null> {
  return (await ask<'smilesToMol'>({ type: 'smilesToMol', smiles })).molblock;
}

/** A 3-D molfile laid out flat with its stereochemistry kept (src/io/molfile-3d.ts). */
export async function flattenMol(molblock: string, keepHs?: boolean): Promise<string | null> {
  return (await ask<'flatten3D'>({ type: 'flatten3D', molblock, ...(keepHs ? { keepHs } : {}) })).molblock;
}

export async function molToSmiles(molblock: string): Promise<string | null> {
  return (await ask<'molToSmiles'>({ type: 'molToSmiles', molblock })).smiles;
}

/**
 * InChI and InChIKey of a molfile, or nulls when RDKit can't read it, has no InChI, or the
 * structure has a run of atoms too long for it (InChI can hang on big fused ring systems).
 */
export async function inchiOf(molblock: string): Promise<{ inchi: string | null; inchiKey: string | null }> {
  const none = { inchi: null, inchiKey: null };
  if (tooDeep(molblock)) return none;
  const RDKit = await loadRDKit();
  let mol: any = null;
  try {
    mol = RDKit.get_mol(molblock);
    if (!mol?.is_valid()) return none;
    const inchi: string = mol.get_inchi?.() ?? '';
    return { inchi: inchi || null, inchiKey: inchi && RDKit.get_inchikey_for_inchi ? RDKit.get_inchikey_for_inchi(inchi) || null : null };
  } catch (e) {
    dropIfBroken(RDKit, e instanceof WebAssembly.RuntimeError);
    return none;
  } finally {
    try { mol?.delete(); } catch { /* the module is gone with it */ }
  }
}

/** Where a file the app keeps in public/ is: beside the built command line, or in the source tree. */
export function publicFile(name: string): string {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const p of [join(here, name), join(here, 'public', name), join(here, '..', 'public', name), join(here, '..', '..', 'public', name)]) {
    if (existsSync(p)) return p;
  }
  throw said`${name} was not found next to the command line`;
}

let opsinReady = false;
/** A name read by OPSIN, as its JSON reply (see src/chem/names.ts, parseReply). */
export async function parseName(name: string): Promise<string> {
  const opsin = await import('../vendor/opsin/opsin.js');
  if (!opsinReady) {
    // (the unzipped bytes may sit inside a larger buffer: only their own part is given)
    const u8 = gunzipSync(new Uint8Array(readFileSync(publicFile('opsin/opsin-data.dat'))));
    const err = opsin.load(new Int8Array(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength)));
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
