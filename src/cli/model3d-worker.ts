// The command line's 3-D model work (Newman projections, torsion charts), run in a worker thread
// (model3d-node.ts starts it) so the MCP server keeps answering while it runs: OpenChemLib's
// conformer search and MMFF94s+ force field, as the app's own worker (src/worker/model3d-worker.ts),
// with the bond's other rotamers added as the app adds them (src/chem/bond-rotamers.ts).
// Built beside the command line as model3d-worker.mjs (vite.cli.config.ts).

import { parentPort, workerData } from 'node:worker_threads';
import { Resources } from 'openchemlib';
import { searchModel, type Model3d } from '../chem/model3d-build';
import { bondRotamers, scanTorsion, type ScanResult } from '../chem/torsion-scan';
import { withBondRotamers } from '../chem/bond-rotamers';

export type Model3dJob =
  | { kind: 'model'; molblock: string; fi: number; bi: number }
  | { kind: 'scan'; molblock: string; xyz: number[]; t: [number, number, number, number]; step: number };

export type Model3dAnswer = { ok: true; model?: Model3d | null; scan?: ScanResult | null } | { ok: false; message: string };

async function work(job: Model3dJob): Promise<Model3dAnswer> {
  if (job.kind === 'model') {
    // (the search the app's Newman window makes: src/main.ts newmanWork)
    const m = searchModel(job.molblock, { starts: 120, window: 6, rmsd: 0.3 });
    if (!m || !m.conformers.length) return { ok: true, model: null };
    return { ok: true, model: await withBondRotamers(m, job.molblock, job.fi, job.bi, async (mb, starts, t) => bondRotamers(mb, starts, t)) };
  }
  return { ok: true, scan: scanTorsion(job.molblock, job.xyz, job.t, { step: job.step }) };
}

const { resources, job } = workerData as { resources: string; job: Model3dJob };
try {
  Resources.registerFromNodejs(resources);
  parentPort!.postMessage(await work(job));
} catch (e) {
  parentPort!.postMessage({ ok: false, message: String((e as Error)?.message ?? e) } satisfies Model3dAnswer);
}
