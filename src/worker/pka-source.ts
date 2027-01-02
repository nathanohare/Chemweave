// The Analysis panel's pKa values, in the chemistry worker: from the trained model with its measured
// compounds (src/chem/pka/pka-model.ts). The model's file is fetched the first time the panel asks.
// The panel never waits for either: what isn't ready is said to be on its way, and `told` is called
// once it is, so the panel can ask again.

/* eslint-disable @typescript-eslint/no-explicit-any */
import { loadPkaModel, predictPka } from '../chem/pka/pka-model';
import { estimatePka } from '../chem/pka';
import { answerFromRules, type PkaAnswer, type PkaSource } from '../chem/pka-answer';

export const PKA_LOADING = 'The pKa values are being calculated.';
export const PKA_FAILED = 'The pKa model could not be loaded, so these are rough, rule-based estimates.';
export const PKA_TOO_BIG = 'This structure is too big for the pKa model, so these are rough, rule-based estimates.';

/** More atoms than this take the model over 2 s, and the engine can't write the SMILES of a very long chain (src/chem/engine-guard.ts). */
const MOST_ATOMS = 200;
/** One request is held up for this much work at most: the rest follows after it. (Most atoms take 2 to 5 ms, those of a big fused ring system up to 30.) */
const ATOMS_AT_ONCE = 40, MS_AT_ONCE = 150;
/** More than the panel ever shows at once (main.ts, ANALYZED_AT_ONCE), or it would ask for ever. */
const MOST_KEPT = 200;
const TRY_AGAIN_MS = 60_000;

const rough = (json: string, note: string): PkaAnswer => ({ ...answerFromRules(estimatePka(json)), note });
const size = (json: string): number => JSON.parse(json).molecules[0].atoms.length;

/** The values for the panel's requests. `predict`: the model, once `load` has fetched it. */
export class PanelPka {
  private loaded = false;
  private failed = 0;
  private loading = false;
  /** Answers by structure as RDKit writes it, the last used last: an unchanged one isn't worked out again at every edit beside it. */
  private kept = new Map<string, PkaAnswer>();
  private waiting: string[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private load: () => Promise<void>, private predict: (json: string) => PkaAnswer | null, private told: () => void) {}

  /** The values for the structures of one request. */
  request(): PkaSource {
    this.fetch();
    // (what an earlier request still waited for is asked for again by this one, if it is still shown)
    this.waiting = [];
    let left = ATOMS_AT_ONCE;
    const until = Date.now() + MS_AT_ONCE;
    return (json) => {
      const n = size(json);
      if (n > MOST_ATOMS) return rough(json, PKA_TOO_BIG);
      if (!this.loaded) return this.failed ? rough(json, PKA_FAILED) : { sites: [], leftOut: [], note: PKA_LOADING };
      const had = this.kept.get(json);
      if (had) { this.kept.delete(json); this.kept.set(json, had); return had; }
      if (n <= left && Date.now() < until) { left -= n; return this.work(json); }
      this.waiting.push(json);
      this.goOn();
      return { sites: [], leftOut: [], note: PKA_LOADING };
    };
  }

  private fetch(): void {
    if (this.loaded || this.loading || (this.failed && Date.now() - this.failed < TRY_AGAIN_MS)) return;
    this.loading = true;
    this.load().then(() => { this.loaded = true; }, () => { this.failed = Date.now(); }).finally(() => { this.loading = false; this.told(); });
  }

  private work(json: string): PkaAnswer {
    let got: PkaAnswer | null = null;
    try { got = this.predict(json); } catch (e) { if (e instanceof WebAssembly.RuntimeError) throw e; }
    got ??= answerFromRules(estimatePka(json));
    this.kept.set(json, got);
    if (this.kept.size > MOST_KEPT) this.kept.delete(this.kept.keys().next().value!);
    return got;
  }

  /** One waiting structure at a time, so that other requests get their turn between them. */
  private goOn(): void {
    this.timer ??= setTimeout(() => {
      this.timer = null;
      const json = this.waiting.shift();
      if (json === undefined) return;
      try { this.work(json); } catch { this.kept.set(json, answerFromRules(estimatePka(json))); }
      if (this.waiting.length) this.goOn(); else this.told();
    }, 0);
  }
}

/** The worker's, with the model's file at `url`. */
export const panelPka = (RDKit: any, url: string, told: () => void): PanelPka => new PanelPka(async () => {
  await loadPkaModel(url);
  // (the first answer is slow, as the measured compounds are read for it: done now, not when a structure waits)
  const m = RDKit.get_mol('CO');
  try { predictPka(m.get_json(), RDKit); } catch { /* said where it is asked for */ } finally { m?.delete?.(); }
}, (json) => predictPka(json, RDKit), told);

/** For requests other than the panel's, which show no pKa. */
export const noPka: PkaSource = () => ({ sites: [], leftOut: [] });
