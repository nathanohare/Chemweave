// Runs the partial-charge network in a background worker (src/worker/charge-worker.ts). Where no
// worker can run (tests, old browsers) the network is loaded and run here instead.

import type { ChargeMoleculeResult, HeavyGraphInput, PartialChargeNet } from './charge-net';
import type { ChargeRequest, ChargeResponse } from '../../worker/charge-worker';

let worker: Worker | null | undefined;
let next = 1;
const waiting = new Map<number, { resolve: (r: ChargeMoleculeResult | null) => void; reject: (e: Error) => void }>();

// duplicate-ok: as the NMR network's client starts its worker, for this worker's own messages
function start(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    if (typeof Worker === 'undefined') return (worker = null);
    worker = import.meta.env.DEV
      ? new Worker(new URL('../../worker/charge-worker.ts', import.meta.url), { type: 'module' })
      : new Worker(new URL('../../worker/charge-worker.ts', import.meta.url));
    worker.onmessage = (e: MessageEvent<ChargeResponse>) => {
      const m = e.data, w = waiting.get(m.id);
      if (!w) return;
      waiting.delete(m.id);
      if ('error' in m) w.reject(new Error(m.error)); else w.resolve(m.result);
    };
    const w = worker;
    // (undefined, not null: the next request starts a new worker; null is for "workers can't run here")
    w.onerror = () => { for (const p of waiting.values()) p.reject(new Error('Partial charges stopped unexpectedly. Try again.')); waiting.clear(); w.terminate(); if (worker === w) worker = undefined; };
  } catch {
    worker = null;
  }
  return worker;
}

let here: Promise<PartialChargeNet | null> | null = null;

/** The network run on this thread (no worker): loaded once, and tried again after a failed download. */
async function onTheSpot(url: string, g: HeavyGraphInput): Promise<ChargeMoleculeResult | null> {
  if (!here) {
    here = Promise.all([import('./charge-net'), fetch(url).then((r) => (r.ok ? r.arrayBuffer() : null))])
      .then(([m, b]) => (b ? new m.PartialChargeNet(b) : null)).catch(() => null);
    const p = here;
    void p.then((n) => { if (!n && here === p) here = null; });
  }
  const net = await here;
  return net ? net.predictDrawing(g) : null;
}

/** Each heavy atom's predicted partial charge; null when the network file can't be loaded. */
export function predictCharges(url: string, g: HeavyGraphInput): Promise<ChargeMoleculeResult | null> {
  const w = start();
  if (!w) return onTheSpot(url, g);
  const id = next++;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    w.postMessage({ id, url, g } satisfies ChargeRequest);
  });
}
