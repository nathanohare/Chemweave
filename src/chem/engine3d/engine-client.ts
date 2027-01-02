// Runs the 3-D engine in background workers (src/worker/engine3d-worker.ts): a few side by side,
// so several conformers are optimized at once. A worker that stops unexpectedly fails only the
// requests it had, and is replaced for the next ones. Where workers can't run (tests), the engine
// runs on this thread.

import type { EngineRequest, EngineResponse } from '../../worker/engine3d-worker';
import type { Engine3dNet } from './engine3d-net';

/** Energies (kcal/mol) and gradients (kcal/mol/Å) of one molecule's shapes. */
export type EngineRunner = (job: { z: number[]; charge: number; shapes: number[][] }) => Promise<{ energies: number[]; gradients: number[][] }>;

interface Slot { w: Worker; waiting: Map<number, { resolve: (r: { energies: number[]; gradients: number[][] }) => void; reject: (e: Error) => void }> }

/** How many workers: one less than the cores, from 1 to 4. */
const POOL = Math.max(1, Math.min(4, ((typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2) - 1));

const slots: (Slot | null)[] = [];
let next = 1, turn = 0;
let noWorkers = false;

function newSlot(k: number): Slot | null {
  try {
    const w = import.meta.env.DEV
      ? new Worker(new URL('../../worker/engine3d-worker.ts', import.meta.url), { type: 'module' })
      : new Worker(new URL('../../worker/engine3d-worker.ts', import.meta.url));
    const slot: Slot = { w, waiting: new Map() };
    w.onmessage = (e: MessageEvent<EngineResponse>) => {
      const m = e.data, p = slot.waiting.get(m.id);
      if (!p) return;
      slot.waiting.delete(m.id);
      if ('error' in m) p.reject(new Error(m.error)); else p.resolve({ energies: m.energies, gradients: m.gradients });
    };
    // (only this worker's requests fail; the slot is emptied, so the next request starts a new worker)
    w.onerror = () => {
      for (const p of slot.waiting.values()) p.reject(new Error('The 3-D engine stopped unexpectedly. Try again.'));
      slot.waiting.clear();
      w.terminate();
      if (slots[k] === slot) slots[k] = null;
    };
    return slot;
  } catch {
    return null;
  }
}

let here: Promise<Engine3dNet> | null = null;

/** The engine on this thread, for where no worker can run. */
async function onTheSpot(url: string, job: { z: number[]; charge: number; shapes: number[][] }): Promise<{ energies: number[]; gradients: number[][] }> {
  if (!here) {
    const p = Promise.all([import('./engine3d-net'), fetch(url).then((r) => {
      if (!r.ok) throw new Error('The 3-D engine\'s file couldn\'t be downloaded.');
      return r.arrayBuffer();
    })]).then(([m, b]) => new m.Engine3dNet(b));
    here = p;
    p.catch(() => { if (here === p) here = null; });
  }
  const n = await here;
  const energies: number[] = [], gradients: number[][] = [];
  for (const x of job.shapes) {
    const r = n.evaluate(job.z, x, job.charge);
    energies.push(r.interactionEnergyKcal);
    gradients.push(Array.from(r.forcesKcalPerA, (f) => -f));
  }
  return { energies, gradients };
}

/** The engine's runner for the weights file at `url`. */
export function engineRunner(url: string): EngineRunner {
  return (job) => {
    if (noWorkers || typeof Worker === 'undefined') return onTheSpot(url, job);
    const k = turn++ % POOL;
    const slot = (slots[k] ??= newSlot(k));
    if (!slot) { noWorkers = true; return onTheSpot(url, job); }
    const id = next++;
    return new Promise((resolve, reject) => {
      slot.waiting.set(id, { resolve, reject });
      slot.w.postMessage({ id, url, ...job } satisfies EngineRequest);
    });
  };
}
