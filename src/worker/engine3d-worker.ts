// Background worker for the built-in 3-D engine (src/chem/engine3d/engine3d-net.ts): gives the
// energy and the pull on each atom for shapes of one molecule. The weights file is fetched and
// unpacked here once. Several of these run side by side, one shape at a time each
// (src/chem/engine3d/engine-client.ts).

import '../old-webkit';
import { Engine3dNet } from '../chem/engine3d/engine3d-net';

export interface EngineRequest { id: number; url: string; z: number[]; charge: number; shapes: number[][] }
export type EngineResponse = { id: number; energies: number[]; gradients: number[][] } | { id: number; error: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;
let net: Promise<Engine3dNet> | null = null;

function load(url: string): Promise<Engine3dNet> {
  if (!net) {
    const p = fetch(url).then((r) => {
      if (!r.ok) throw new Error('The 3-D engine\'s file couldn\'t be downloaded.');
      return r.arrayBuffer();
    }).then((b) => new Engine3dNet(b));
    net = p;
    // (a failed download isn't kept: the next request tries again)
    p.catch(() => { if (net === p) net = null; });
  }
  return net;
}

scope.onmessage = async (e: MessageEvent<EngineRequest>) => {
  const { id, url, z, charge, shapes } = e.data;
  try {
    const n = await load(url);
    const energies: number[] = [], gradients: number[][] = [];
    for (const x of shapes) {
      const r = n.evaluate(z, x, charge);
      energies.push(r.interactionEnergyKcal);
      // (the gradient is minus the force)
      gradients.push(Array.from(r.forcesKcalPerA, (f) => -f));
    }
    scope.postMessage({ id, energies, gradients } satisfies EngineResponse);
  } catch (err) {
    scope.postMessage({ id, error: err instanceof Error ? err.message : String(err) } satisfies EngineResponse);
  }
};
