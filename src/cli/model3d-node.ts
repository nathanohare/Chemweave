// The command line's side of its 3-D model worker (model3d-worker.ts): each job runs in a worker
// thread of its own with a time limit, so a long conformer search or bond scan never holds up the
// MCP server (it still answers pings and other calls) and is stopped, with a plain message, when
// it takes too long.

import { Worker } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Model3d } from '../chem/model3d-build';
import type { ScanResult } from '../chem/torsion-scan';
import type { Model3dJob, Model3dAnswer } from './model3d-worker';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));

/** How long one structure's 3-D work may take, in milliseconds. */
export const MODEL3D_LIMIT_MS = 60_000;

/** The most atoms other than hydrogen a structure may have for 3-D work here (the search grows quickly with size). */
export const MODEL3D_MAX_HEAVY = 40;

/** OpenChemLib's force field tables: beside the built command line, or from its package. */
function resourcesFile(): string {
  const beside = join(here, 'ocl-resources.json');
  if (existsSync(beside)) return beside;
  const file = join(dirname(require.resolve('openchemlib')), 'resources.json');
  if (!existsSync(file)) throw new Error('The 3-D model builder\'s force field tables were not found next to the command line; reinstall Chemweave\'s command line.');
  return file;
}

let built: Promise<string> | null = null;

/**
 * The worker's script: model3d-worker.mjs beside the built command line; run from the source code
 * (the tests), the worker's source is built once with esbuild into the system's temporary folder.
 */
function workerFile(): Promise<string> {
  const beside = join(here, 'model3d-worker.mjs');
  if (existsSync(beside)) return Promise.resolve(beside);
  built ??= (async () => {
    const dir = join(tmpdir(), `chemweave-model3d-${process.pid}`);
    mkdirSync(dir, { recursive: true });
    const out = join(dir, 'model3d-worker.mjs');
    const name = 'esbuild';
    const esbuild = await import(/* @vite-ignore */ name) as typeof import('esbuild');
    await esbuild.build(model3dWorkerBuild(join(here, 'model3d-worker.ts'), out));
    return out;
  })();
  return built;
}

/** How the worker is built (by vite.cli.config.ts beside the command line, and here from the source code). */
export function model3dWorkerBuild(entry: string, outfile: string) {
  return {
    entryPoints: [entry], outfile, bundle: true, platform: 'node' as const, format: 'esm' as const, target: 'node20', logLevel: 'silent' as const,
    // (OpenChemLib asks for Node's own modules with require)
    banner: { js: 'import { createRequire as __cwRequire } from "node:module"; const require = __cwRequire(import.meta.url);' },
  };
}

/** Run one job in a worker thread, stopped after `limit` ms. */
async function run(job: Model3dJob, limit: number): Promise<Model3dAnswer & { ok: true }> {
  const resources = resourcesFile();
  const w = new Worker(await workerFile(), { workerData: { resources, job } });
  try {
    const answer = await new Promise<Model3dAnswer>((resolve, reject) => {
      // (the whole structure's limit is named: `limit` is what was left of it for this step)
      const timer = setTimeout(() => reject(new Error(`The 3-D model took longer than ${Math.round(MODEL3D_LIMIT_MS / 1000)} s and was stopped. Try a smaller structure, a larger "step", or give the energies as "points".`)), limit);
      w.once('message', (m: Model3dAnswer) => { clearTimeout(timer); resolve(m); });
      w.once('error', (e: Error) => { clearTimeout(timer); reject(new Error(`The 3-D model builder failed: ${e.message}`)); });
      w.once('exit', (code) => { clearTimeout(timer); reject(new Error(`The 3-D model builder stopped (exit code ${code}).`)); });
    });
    if (!answer.ok) throw new Error(`The 3-D model builder failed: ${answer.message}`);
    return answer;
  } finally {
    void w.terminate();
  }
}

/** A deadline for one structure's 3-D work, shared by its steps. */
export const deadline = (limit = MODEL3D_LIMIT_MS) => { const end = Date.now() + limit; return () => Math.max(1, end - Date.now()); };

/** The conformers of a structure (a molfile), with the bond fi–bi's other rotamers added; null when none could be built. */
export async function modelInWorker(molblock: string, fi: number, bi: number, left: () => number): Promise<Model3d | null> {
  return (await run({ kind: 'model', molblock, fi, bi }, left())).model ?? null;
}

/** A relaxed scan of the torsion t from conformer `xyz`, in `step` degree steps; null when the bond can't turn. */
export async function scanInWorker(molblock: string, xyz: number[], t: [number, number, number, number], step: number, left: () => number): Promise<ScanResult | null> {
  return (await run({ kind: 'scan', molblock, xyz, t, step }, left())).scan ?? null;
}
