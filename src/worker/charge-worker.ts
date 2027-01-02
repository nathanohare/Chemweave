// Background worker for the partial-charge network (src/chem/charge/charge-net.ts): the file is
// fetched and unpacked here once, and each structure takes a few to a hundred milliseconds, which
// stays off the main thread so drawing never waits for it.

import '../old-webkit';
import { PartialChargeNet, type ChargeMoleculeResult, type HeavyGraphInput } from '../chem/charge/charge-net';

export interface ChargeRequest { id: number; url: string; g: HeavyGraphInput }
export type ChargeResponse = { id: number; result: ChargeMoleculeResult | null } | { id: number; error: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;
const nets = new Map<string, Promise<PartialChargeNet | null>>();

// duplicate-ok: as the NMR network's worker loads its file, for the charge network's own file type
function load(url: string): Promise<PartialChargeNet | null> {
  let p = nets.get(url);
  if (!p) {
    p = fetch(url).then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => (b ? new PartialChargeNet(b) : null)).catch(() => null);
    nets.set(url, p);
    // a failed download isn't kept: the next request tries again
    const failed = p;
    void p.then((n) => { if (!n && nets.get(url) === failed) nets.delete(url); });
  }
  return p;
}

scope.onmessage = async (e: MessageEvent<ChargeRequest>) => {
  const { id, url, g } = e.data;
  try {
    const net = await load(url);
    scope.postMessage({ id, result: net ? net.predictDrawing(g) : null } satisfies ChargeResponse);
  } catch (err) {
    scope.postMessage({ id, error: err instanceof Error ? err.message : String(err) } satisfies ChargeResponse);
  }
};
