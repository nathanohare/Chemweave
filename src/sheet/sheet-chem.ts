// The chemistry a workbook asks for, worked out in the background and kept. A formula that
// needs a structure's properties gets #BUSY! the first time; the question goes to the chemistry
// engine with any others asked at the same moment, and when the answers come back the sheets
// are worked out again. Answers are kept by structure (a structure is never changed in place,
// so its id stands for its drawing), by SMILES text, and by query for substructure searches.

import type { Contents } from '../model';
import type { ChemistryInputError } from '../chem/client';
import { CellError, ChemistryEngineError, ERR } from './values';
import { engineDownText } from '../chem/engine-down';
import type { MolProps } from './properties';
import type { HammettResult } from '../chem/hammett-match';
import type { ChemHost, Structure } from './workbook';
import type { DocStyle } from '../style';

/** The chemistry engine (the worker), or a stand-in for tests. */
export interface ChemEngine {
  readonly ready: boolean;
  /** Why the engine failed to load or stopped for good (empty while it works or is loading, or restarts). */
  readonly error?: string;
  /** How many times the engine has come up (one more after each restart), when it counts. */
  readonly generation?: number;
  props(mols: string[]): Promise<(MolProps | ChemistryInputError)[]>;
  substructure(query: string, mols: string[]): Promise<{ results: (boolean | null)[]; error?: string }>;
  /** The Hammett groups at a core's marked positions in each molecule (SMILES). */
  hammett?(core: string, mols: string[]): Promise<(HammettResult | ChemistryInputError)[]>;
}

type Answer = MolProps | CellError;

/** How long building inputs may hold the window before letting it paint and take input, in ms. */
const SLICE_MS = 40;
/** How soon settled() first looks whether a loading engine has come up or failed, in ms (then less often, to ENGINE_LOOK_MAX_MS). */
const ENGINE_LOOK_MS = 100;
const ENGINE_LOOK_MAX_MS = 1000;
/**
 * Answers kept at most (the least recently used go first; they're worked out again if needed).
 * An answer read since the last answers arrived is never dropped, however many there are: the
 * sheets worked out again then still need it, and dropping it would ask for it again for ever.
 */
const KEEP = 20000;

/** An answer kept, with the round of answers (epoch) in which it was last read or stored. */
interface Kept<V> { v: V; at: number; /** Its name in SheetChem's failures, where it is the engine's failure. */ failure?: string }

export class SheetChem implements ChemHost {
  /** Called when answers have arrived: work the sheets out again. */
  onAnswers: () => void = () => {};
  private byStructure = new Map<number, Kept<Answer>>();
  private bySmiles = new Map<string, Kept<Answer>>();
  /** Substructure answers by query and structure; null when the engine could not tell (see matchErrors). */
  private matches = new Map<string, Kept<boolean | null>>();
  /** Why the engine could not answer a substructure query, by query id. */
  private matchErrors = new Map<number, string>();
  private hammetts = new Map<string, Kept<HammettResult | CellError>>();
  /** Counts the rounds of answers: the sheets are worked out again after each. */
  private epoch = 0;
  /** Hammett questions not sent yet, by reference: the molecules asked about, by key. */
  private wantHammett = new Map<string, Map<string, () => string | null>>();
  private queryIds = new WeakMap<Contents, number>();
  private nextQuery = 1;
  /** Questions not sent yet. */
  private wantProps = new Map<string, { input: () => string | null; store: (a: Answer, asked: number) => void }>();
  private wantMatch = new Map<number, { qid: number; query: Contents; items: Map<string, { input: () => { molblock: string | null; problem?: string; empty?: boolean }; key: string }> }>();
  private scheduled = false;
  /** Questions were answered with the engine's failure (so they are asked again if it comes up after all). */
  private answeredFailure = false;
  /**
   * Answers that are the engine's own failure rather than anything about the molecule: the generation of the
   * engine that was asked, and how to forget the answer. Once the engine has come up again they are asked
   * again (retryFailures).
   */
  private failures = new Map<string, { asked: number; forget: () => void }>();
  /** The answers asked again once already: a molecule that fails every engine isn't asked for ever. */
  private retried = new Set<string>();
  /** The engine every failure kept has been compared with already (retryFailures), or -1. */
  private failuresSeen = -1;
  private inFlight = 0;
  private waiters: (() => void)[] = [];

  /**
   * @param engine the chemistry engine
   * @param molfile a structure's drawing as a molfile, or null (with the reason) when it has no structure in it;
   * `style` is the drawing style of its workbook, when known
   */
  constructor(private engine: ChemEngine, private readMolfile: (c: Contents, opts?: { attachKinds?: boolean; molecule?: boolean }, style?: DocStyle) => { molblock: string | null; problem?: string; empty?: boolean; isomer?: string }) {}

  /** The structure's molfile; one that can't be read says so in its own cell, and the others are still worked out. */
  private molfile: typeof this.readMolfile = (c, opts, style) => {
    try { return this.readMolfile(c, opts, style); } catch { return { molblock: null, problem: 'The structure could not be read.' }; }
  };

  structure(s: Structure, style?: DocStyle): Answer {
    const got = this.got(this.byStructure, s.id);
    if (got) return got;
    const key = `s${s.id}`;
    if (!this.wantProps.has(key)) {
      let isomer: string | undefined;
      this.wantProps.set(key, {
        input: () => {
          const m = this.molfile(s.contents, { molecule: true }, style);
          isomer = m.isomer;
          if (!m.molblock) { this.keep(this.byStructure, s.id, ERR.value(m.problem ?? 'There is no structure in this cell')); return null; }
          return m.molblock;
        },
        store: (a, asked) => { this.keep(this.byStructure, s.id, isomer !== undefined && !(a instanceof CellError) ? { ...a, isomer } : a); this.noteFailure(a instanceof ChemistryEngineError, key, asked, this.byStructure, s.id); },
      });
      this.schedule();
    }
    return ERR.busy();
  }

  smiles(text: string): Answer {
    const got = this.got(this.bySmiles, text);
    if (got) return got;
    const key = `t${text}`;
    if (!this.wantProps.has(key)) {
      this.wantProps.set(key, { input: () => text, store: (a, asked) => { this.keep(this.bySmiles, text, a); this.noteFailure(a instanceof ChemistryEngineError, key, asked, this.bySmiles, text); } });
      this.schedule();
    }
    return ERR.busy();
  }

  substructure(s: Structure, query: Contents): boolean | null {
    let qid = this.queryIds.get(query);
    if (!qid) { qid = this.nextQuery++; this.queryIds.set(query, qid); }
    const key = `${qid}|${s.id}`;
    const got = this.got(this.matches, key);
    if (got !== undefined) return got;
    let q = this.wantMatch.get(qid);
    if (!q) { q = { qid, query, items: new Map() }; this.wantMatch.set(qid, q); }
    if (!q.items.has(key)) {
      q.items.set(key, { key, input: () => this.molfile(s.contents) });
      this.schedule();
    }
    return null;
  }

  /**
   * The Hammett groups on a molecule's ring, counted from the reference (an attachment point kind,
   * or a core in SMILES; see src/chem/hammett-match.ts). The molecule is a cell's structure (its
   * attachment points written with their kinds) or SMILES text. #BUSY! while being worked out.
   */
  hammett(mol: Structure | string, ref: string, style?: DocStyle): HammettResult | CellError {
    const id = typeof mol === 'string' ? `t${mol}` : `s${mol.id}`;
    const key = `${ref}\n${id}`;
    const got = this.got(this.hammetts, key);
    if (got) return got;
    // (an engine that failed says why, as commands that need it do)
    if (!this.engine.hammett) return ERR.na(this.failure() ? engineDownText(this.engine) : 'Hammett constants need the chemistry engine');
    let want = this.wantHammett.get(ref);
    if (!want) { want = new Map(); this.wantHammett.set(ref, want); }
    if (!want.has(id)) {
      want.set(id, typeof mol === 'string' ? () => mol : () => {
        const m = this.molfile(mol.contents, { attachKinds: true }, style);
        if (!m.molblock) { this.keep(this.hammetts, key, { error: m.problem ?? 'There is no structure in this cell' }); return null; }
        return m.molblock;
      });
      this.schedule();
    }
    return ERR.busy();
  }

  /** Why the engine could not answer a substructure query (its rows then can't be told), or undefined. */
  substructureError(query: Contents): string | undefined {
    const qid = this.queryIds.get(query);
    return qid ? this.matchErrors.get(qid) : undefined;
  }

  /**
   * Waits until every question asked so far has its answer (an error, once the engine has failed for
   * good). While the engine is loading it waits for it, and looks at the engine itself now and then,
   * so an engine that comes up, or fails, without flush() being called (a stand-in) is seen too.
   */
  settled(): Promise<void> {
    if (!this.busy || this.disposed) return Promise.resolve();
    const p = new Promise<void>((resolve) => this.waiters.push(resolve));
    this.watchEngine();
    return p;
  }

  /** The next look at the engine for settled() (see watchEngine), or null when none is due. */
  private watchTimer: ReturnType<typeof setTimeout> | null = null;
  /** How long until that look: from ENGINE_LOOK_MS, twice as long each time nothing changed, to ENGINE_LOOK_MAX_MS. */
  private watchDelay = ENGINE_LOOK_MS;
  private disposed = false;

  /**
   * While someone waits in settled(): sends the questions held back for a loading engine once it
   * comes up or fails. It looks for as long as someone waits, less often as time goes on, and stops
   * when no one waits (or on dispose); it starts again when questions are held back again, by an
   * engine restarted after a flush say.
   */
  private watchEngine(): void {
    if (this.watchTimer || this.disposed || !this.waiters.length) return;
    this.watchTimer = setTimeout(this.look, this.watchDelay);
  }

  private look = (): void => {
    this.watchTimer = null;
    if (this.disposed || !this.waiters.length || !this.busy) { this.watchDelay = ENGINE_LOOK_MS; return; }
    // (questions held back while the engine loaded: it is up, or has failed for good, so they go now)
    const held = !this.scheduled && this.inFlight === 0;
    if (held && (this.engine.ready || this.engine.error)) { this.watchDelay = ENGINE_LOOK_MS; this.flush(); }
    else this.watchDelay = Math.min(this.watchDelay * 2, ENGINE_LOOK_MAX_MS);
    this.watchEngine();
  };

  /** Stop looking at the engine, and let anyone waiting in settled() go (nothing more is answered). */
  dispose(): void {
    this.disposed = true;
    if (this.watchTimer) clearTimeout(this.watchTimer);
    this.watchTimer = null;
    const w = this.waiters;
    this.waiters = [];
    for (const f of w) f();
  }

  /** Why the chemistry engine cannot answer (it failed to load, or stopped for good), or undefined while it works or is still loading. */
  failure(): string | undefined {
    return !this.engine.ready && this.engine.error ? this.engine.error : undefined;
  }

  get busy(): boolean {
    return this.scheduled || this.inFlight > 0 || this.wantProps.size > 0 || this.wantMatch.size > 0 || this.wantHammett.size > 0;
  }

  /** Send what's waiting (call when the engine has just become ready). */
  flush(): void {
    this.scheduled = false;
    // (an engine that has failed for good answers every question with its error, so nothing waits for
    // ever; one still loading holds them, and settled() looks at it until it is up or has failed)
    if (!this.engine.ready && !this.engine.error) { this.watchEngine(); return; }
    if (!this.engine.ready) this.answeredFailure = true;
    else if (this.answeredFailure) {
      // the engine came up after answering with its failure (a load error, then ready): those answers are asked again
      this.answeredFailure = false;
      this.clear();
      this.onAnswers();
    } else if (this.retryFailures()) this.onAnswers();
    void this.send();
  }

  /** Forget everything (when the way properties are worked out changes). */
  clear(): void {
    this.byStructure.clear();
    this.bySmiles.clear();
    this.matches.clear();
    this.matchErrors.clear();
    this.hammetts.clear();
    this.failures.clear();
    this.retried.clear();
  }

  /** Note whether an answer kept under `id` in a map is the engine's failure, from the engine that came up `asked`th. */
  private noteFailure<K, V>(failed: boolean, id: string, asked: number, map: Map<K, Kept<V>>, key: K, query?: number): void {
    // (and why a query couldn't tell, which is said for as long as it is kept)
    if (failed) {
      this.failures.set(id, { asked, forget: () => { map.delete(key); if (query !== undefined) this.matchErrors.delete(query); } });
      if (asked < (this.engine.generation ?? 0)) this.failuresSeen = -1;
      // (forgotten with the answer, when that is dropped)
      const e = map.get(key);
      if (e) e.failure = id;
    } else { this.failures.delete(id); this.retried.delete(id); }
  }

  /** Forget the failures of an engine that has been restarted since, so the sheets ask again (each once): whether any was. */
  private retryFailures(): boolean {
    const now = this.engine.generation ?? 0;
    if (!this.failures.size || !this.engine.ready || this.failuresSeen === now) return false;
    this.failuresSeen = now;
    let any = false;
    for (const [id, f] of [...this.failures]) {
      if (f.asked >= now || this.retried.has(id)) continue;
      this.failures.delete(id);
      this.retried.add(id);
      f.forget();
      any = true;
    }
    return any;
  }

  private schedule(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => this.flush());
  }

  /** A kept answer, marked as read in this round (and moved to the back of the line to drop). */
  private got<K, V>(map: Map<K, Kept<V>>, key: K): V | undefined {
    const e = map.get(key);
    if (!e) return undefined;
    if (e.at !== this.epoch) {
      e.at = this.epoch;
      map.delete(key);
      map.set(key, e);
    }
    return e.v;
  }

  /** Keep an answer; past KEEP, drop the least recently used ones not read in this round. */
  private keep<K, V>(map: Map<K, Kept<V>>, key: K, v: V): void {
    map.delete(key);
    map.set(key, { v, at: this.epoch });
    while (map.size > KEEP) {
      const [oldest, e] = map.entries().next().value as [K, Kept<V>];
      if (e.at === this.epoch) break;
      map.delete(oldest);
      if (e.failure !== undefined) { this.failures.delete(e.failure); this.retried.delete(e.failure); }
    }
  }

  /**
   * Each item's input (a molfile built from a drawn structure, or SMILES), in slices of about
   * SLICE_MS with the window free between them: thousands of drawn rows would otherwise hold it
   * for most of a second. A short list is read in one go, as before.
   */
  private async inputs<T, R = string | null>(items: T[], input: (t: T) => R): Promise<R[]> {
    const out: R[] = [];
    let t0 = performance.now();
    for (const it of items) {
      out.push(input(it));
      if (performance.now() - t0 > SLICE_MS) {
        await new Promise((r) => setTimeout(r, 0));
        t0 = performance.now();
      }
    }
    return out;
  }

  private engineFailure(code: string, reason: unknown): ChemistryEngineError {
    return new ChemistryEngineError(code, this.failure() ?? `The chemistry engine failed: ${String(reason)}`);
  }

  private async send(): Promise<void> {
    const props = [...this.wantProps.values()];
    const matches = [...this.wantMatch.values()];
    const hammetts = [...this.wantHammett.entries()];
    this.wantProps.clear();
    this.wantMatch.clear();
    this.wantHammett.clear();
    // busy (for settled()) from here: the inputs may be built over several tasks
    this.inFlight++;
    const jobs: Promise<void>[] = [];
    const engine = this.engine.generation ?? 0;
    try {
      if (props.length) {
        const asked: { store: (a: Answer, asked: number) => void }[] = [];
        const inputs: string[] = [];
        const got = await this.inputs(props, (p) => p.input());
        props.forEach((p, i) => { const input = got[i]; if (input !== null) { asked.push(p); inputs.push(input); } });
        if (inputs.length) {
          jobs.push(this.engine.props(inputs).then(
            (res) => res.forEach((r, i) => {
              if ('error' in r) asked[i].store(r.engineFailed ? new ChemistryEngineError('#VALUE!', r.error) : ERR.value(r.error), engine);
              else asked[i].store(r, engine);
            }),
            (e) => asked.forEach((p) => p.store(this.engineFailure('#VALUE!', e), engine)),
          ));
        }
      }
      for (const q of matches) {
        const qRes = this.molfile(q.query);
        const qm = qRes.molblock;
        const items = [...q.items.values()];
        // a part to look for that can't be written as a structure: no row can be told, and why is kept
        if (!qm) {
          for (const it of items) this.keep(this.matches, it.key, null);
          if (!this.matchErrors.has(q.qid)) this.matchErrors.set(q.qid, qRes.problem ?? 'The part to look for could not be read as a structure.');
          continue;
        }
        const asked: string[] = [];
        const inputs: string[] = [];
        const got = await this.inputs(items, (it) => it.input());
        items.forEach((it, i) => {
          const m = got[i];
          if (!m.molblock) {
            // (a drawing with no atoms at all, only a caption or an arrow, holds no part to find: not a match)
            if (m.empty) { this.keep(this.matches, it.key, false); return; }
            this.keep(this.matches, it.key, null);
            if (!this.matchErrors.has(q.qid)) this.matchErrors.set(q.qid, m.problem ?? 'A structure could not be read.');
            return;
          }
          asked.push(it.key);
          inputs.push(m.molblock);
        });
        if (!inputs.length) continue;
        // a molecule the engine could not check (a query too deep, a failed engine) is neither a
        // match nor a miss: null, with the reason kept for the query
        const failed = (why: string) => { this.matchErrors.set(q.qid, why); };
        jobs.push(this.engine.substructure(qm, inputs).then(
          (res) => {
            asked.forEach((k, i) => {
              const r = res.results[i];
              this.keep(this.matches, k, typeof r === 'boolean' ? r : null);
              if (typeof r !== 'boolean') failed(res.error ?? 'The chemistry engine could not check this structure');
              this.noteFailure(typeof r !== 'boolean', `m${k}`, engine, this.matches, k, q.qid);
            });
          },
          (e) => { asked.forEach((k) => { this.keep(this.matches, k, null); this.noteFailure(true, `m${k}`, engine, this.matches, k, q.qid); }); failed(`The chemistry engine stopped${e instanceof Error && e.message ? `: ${e.message}` : ''}.`); },
        ));
      }
      for (const [ref, want] of hammetts) {
        const ids: string[] = [], inputs: string[] = [];
        const all = [...want];
        const got = await this.inputs(all, ([, input]) => input());
        all.forEach(([id], i) => { const text = got[i]; if (text !== null) { ids.push(id); inputs.push(text); } });
        if (!inputs.length) continue;
        const keep = (i: number, r: HammettResult | CellError) => {
          const key = `${ref}\n${ids[i]}`;
          this.keep(this.hammetts, key, r);
          this.noteFailure(r instanceof ChemistryEngineError, `h${key}`, engine, this.hammetts, key);
        };
        jobs.push(this.engine.hammett!(ref, inputs).then(
          (res) => res.forEach((r, i) => {
            keep(i, 'engineFailed' in r && r.engineFailed ? new ChemistryEngineError('#N/A', r.error) : r);
          }),
          (e) => ids.forEach((_, i) => keep(i, this.engineFailure('#N/A', e))),
        ));
      }
      await Promise.all(jobs);
    } finally {
      this.inFlight--;
    }
    // a new round: the sheets are worked out again, reading (and so keeping) what they still use
    this.epoch++;
    // (an engine restarted while it was asked: what it failed on is asked again now)
    this.retryFailures();
    this.onAnswers();
    if (!this.busy) {
      const w = this.waiters;
      this.waiters = [];
      for (const f of w) f();
    }
  }
}
