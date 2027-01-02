// Runs the 3-D engine in background workers (src/worker/engine3d-worker.ts): a few side by side,
// so several conformers are optimized at once. A worker that stops unexpectedly or stops
// answering fails only the requests it had (each is tried once more) and is replaced; one left
// idle for a minute is ended, to give back its memory. Where workers can't run (tests), the
// engine runs on this thread.

import type { EngineRequest, EngineResponse } from '../../worker/engine3d-worker';
import type { Engine3dNet } from './engine3d-net';

/** Energies (kcal/mol) and gradients (kcal/mol/Å) of one molecule's shapes. */
export type EngineRunner = (job: { z: number[]; charge: number; shapes: number[][] }) => Promise<{ energies: number[]; gradients: number[][] }>;

type Result = { energies: number[]; gradients: number[][] };
interface Slot { w: Worker; waiting: Map<number, { resolve: (r: Result) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>; idle: ReturnType<typeof setTimeout> | null }

/** How many workers: one less than the cores, from 1 to 4. */
const POOL = Math.max(1, Math.min(4, ((typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2) - 1));
/** The longest one request may take before its worker counts as stuck (ms); one shape of 150 atoms takes well under a second. */
const STUCK_MS = 60_000;
/** How long a worker with nothing to do is kept (ms): its buffers for a large molecule can be large. */
const IDLE_MS = 60_000;

const slots: (Slot | null)[] = [];
let next = 1;
let noWorkers = false;

/** The worker ended: its requests fail (the caller may try once more), and the next request starts a new one. */
function end(k: number, slot: Slot, why: string): void {
  for (const p of slot.waiting.values()) { clearTimeout(p.timer); p.reject(new Error(why)); }
  slot.waiting.clear();
  if (slot.idle) clearTimeout(slot.idle);
  slot.w.terminate();
  if (slots[k] === slot) slots[k] = null;
}

function newSlot(k: number): Slot | null {
  try {
    const w = import.meta.env.DEV
      ? new Worker(new URL('../../worker/engine3d-worker.ts', import.meta.url), { type: 'module' })
      : new Worker(new URL('../../worker/engine3d-worker.ts', import.meta.url));
    const slot: Slot = { w, waiting: new Map(), idle: null };
    w.onmessage = (e: MessageEvent<EngineResponse>) => {
      const m = e.data, p = slot.waiting.get(m.id);
      if (!p) return;
      clearTimeout(p.timer);
      slot.waiting.delete(m.id);
      if (!slot.waiting.size) slot.idle = setTimeout(() => { if (!slot.waiting.size) end(k, slot, 'idle'); }, IDLE_MS);
      if ('error' in m) p.reject(new Error(m.error)); else p.resolve({ energies: m.energies, gradients: m.gradients });
    };
    // (a worker that fails to load, runs out of memory or sends what can't be read: only its own requests fail)
    w.onerror = () => end(k, slot, 'The 3-D engine stopped unexpectedly.');
    w.onmessageerror = () => end(k, slot, 'The 3-D engine sent an answer that couldn’t be read.');
    return slot;
  } catch {
    return null;
  }
}

let here: Promise<Engine3dNet> | null = null;

/** The engine on this thread, for where no worker can run: one shape at a time, letting the page paint and take a click on Stop between them. */
async function onTheSpot(url: string, job: { z: number[]; charge: number; shapes: number[][] }): Promise<Result> {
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
    await new Promise((r) => setTimeout(r, 0));
    const r = n.evaluate(job.z, x, job.charge);
    energies.push(r.interactionEnergyKcal);
    gradients.push(Array.from(r.forcesKcalPerA, (f) => -f));
  }
  return { energies, gradients };
}

/** One request to a worker: the one with the fewest waiting, started if need be. */
function ask(url: string, job: { z: number[]; charge: number; shapes: number[][] }): Promise<Result> | null {
  let k = 0;
  for (let i = 0; i < POOL; i++) {
    const a = slots[i], b = slots[k];
    if (!a) { k = i; break; }
    if (b && a.waiting.size < b.waiting.size) k = i;
  }
  const slot = (slots[k] ??= newSlot(k));
  if (!slot) return null;
  if (slot.idle) { clearTimeout(slot.idle); slot.idle = null; }
  const id = next++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => end(k, slot, 'The 3-D engine stopped answering.'), STUCK_MS);
    slot.waiting.set(id, { resolve, reject, timer });
    slot.w.postMessage({ id, url, ...job } satisfies EngineRequest);
  });
}

/** The engine's runner for the weights file at `url`. A request whose worker ended is tried once more, on a new worker. */
export function engineRunner(url: string): EngineRunner {
  return async (job) => {
    if (noWorkers || typeof Worker === 'undefined') return onTheSpot(url, job);
    const first = ask(url, job);
    if (!first) { noWorkers = true; return onTheSpot(url, job); }
    try {
      return await first;
    } catch (e) {
      // (the engine's own refusal, such as a charge it doesn't take, is the same the second time)
      if (!(e instanceof Error) || !/stopped unexpectedly|stopped answering|couldn’t be read/.test(e.message)) throw e;
      const again = ask(url, job);
      if (!again) throw e;
      return again;
    }
  };
}
