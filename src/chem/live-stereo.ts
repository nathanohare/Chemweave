// R/S and E/Z labels for every structure in a drawing, kept up to date in the background.
// After an edit only the structures that changed are worked out again, and results are kept
// by molfile, so moving a structure, undoing or pasting a copy costs nothing.

import { Doc, AtomWatch, StereoInfo, firstKey } from '../model';
import { toMolfile } from './molfile';
import { donorStereo, mayHaveStereo, StereoTags } from './stereo';
import { flatStandIn } from './ring-views';

/** The atom of the drawing that shows the R or S of each atom of the molfile: a stereocentre written later in a label, the CH(OH) of CH2CH(OH), is that label's. */
export function centreMap(ex: { map: number[]; owners: number[]; inLabel: number[] }): number[] {
  const hidden = new Set(ex.inLabel);
  return ex.map.map((id, i) => (id >= 0 || hidden.has(i) ? id : ex.owners[i]));
}

export interface StereoJob { molblock: string; skip: number[]; generic: [number, string][] }
/** Works out labels for some molfiles (the chemistry worker, or RDKit directly in tests). */
export type StereoRunner = (jobs: StereoJob[]) => Promise<StereoTags[]>;

/** What the engine is asked for one structure of `doc`, or null when it can have no R/S or E/Z; `map` gives the atom behind each atom of the molfile, `key` is the same for the same question. */
export function stereoJobOf(doc: Doc, frag: Set<number>, freeDonors?: boolean): { map: number[]; key: string; job: StereoJob; donors?: Map<number, number> } | null {
  // (a ring drawn as a chair or boat shows its stereo by its shape, with no wedge)
  if (!mayHaveStereo(doc, frag) && !flatStandIn(doc, frag)) return null;
  // (in the order of the ids, not of the atom it was found from: a copy asks the same question)
  const ex = toMolfile(doc, [...frag].sort((a, b) => a - b), '', { stereo: true, ...(freeDonors === undefined ? {} : { freeDonors }) });
  const job = { molblock: ex.molblock, skip: ex.inLabel, generic: ex.generic };
  return { map: centreMap(ex), key: stereoKey(job), job, ...(ex.donors ? { donors: ex.donors } : {}) };
}
export const stereoKey = (j: StereoJob): string => j.molblock + '|' + j.skip.join(',') + '|' + j.generic.map(([i, l]) => i + ':' + l).join(',');

/** Structures sent to the chemistry engine at a time, so edits in between are picked up quickly. */
export const STEREO_BATCH = 150;
const CACHE_MAX = 20000;

export class LiveStereo implements StereoInfo {
  /** Called with the atoms and bonds whose labels changed (to repaint around them). */
  onChange: (atoms: number[], bonds: number[]) => void = () => {};
  /** Incremented whenever a label changes. */
  version = 0;
  private atomLabels = new Map<number, string>();
  private bondLabels = new Map<number, { label: string; a1: number }>();
  /** Atoms whose structure has been worked out (no label there means "not a stereocentre"). */
  private known = new Set<number>();
  /** Atoms and bonds whose label the rules can't decide (an R group sets the order). */
  private undecidedAtoms = new Set<number>();
  private undecidedBonds = new Set<number>();
  /** What the rules first worked out for each thing asked about (asFirst). */
  private first = new Map<string, string | null>();
  private cache = new Map<string, StereoTags>();
  private watch: AtomWatch;
  private running: Promise<void> | null = null;
  private again = false;
  /** Atoms of structures the engine failed on (it stopped or was restarted): worked out again by retry(). */
  private failed = new Set<number>();
  /** Atoms of structures the engine is being asked about now: their labels are the ones they had before. */
  private working = new Set<number>();
  private restarts = 0;
  /** The P, S and similar atoms on a metal or boron: which atom that is, and their R or S as the free ligand's (null: none; undefined: not known yet). */
  private onMetal = new Map<number, { metal: number; free: string | null | undefined }>();
  /** Atoms of structures the engine can't read (a carbon with five bonds): their labels can't be worked out until they are edited. */
  readonly unreadable = new Set<number>();

  constructor(private doc: Doc, private run: StereoRunner) {
    this.watch = doc.watchAtoms();
  }

  atom(id: number): string | null | undefined {
    const l = this.atomLabels.get(id);
    if (l) return l;
    return this.known.has(id) ? null : undefined;
  }

  bond(id: number): string | null | undefined {
    const l = this.bondLabels.get(id);
    if (l) return l.label;
    if (this.undecidedBonds.has(id)) return undefined;
    const b = this.doc.bonds.get(id);
    return b && this.known.has(b.a1) ? null : undefined;
  }

  asFirst(kind: 'a' | 'b', id: number): boolean {
    // (a drawing just swapped in or loaded: the labels held are still the one before's)
    if (this.watch.all) return true;
    const d = kind === 'a' ? this.atom(id) : this.bond(id);
    if (d === undefined) return true;
    const key = this.key(kind, id);
    if (!this.first.has(key)) this.first.set(key, this.doc.firstLabels?.has(key) ? this.doc.firstLabels.get(key)! : d);
    return this.first.get(key) === d;
  }

  /** (A drawing swapped in brings what was first read of it: Doc.firstLabels.) */
  firstOf(kind: 'a' | 'b', id: number): string | null | undefined {
    const key = this.key(kind, id);
    return this.first.has(key) ? this.first.get(key) : this.doc.firstLabels?.get(key);
  }

  private key(kind: 'a' | 'b', id: number): string {
    return firstKey(kind, id, kind === 'a' ? this.doc.atoms.get(id) : this.doc.bonds.get(id));
  }

  forgetFirst(): ReadonlyMap<string, string | null> {
    const had = this.first;
    this.first = new Map();
    return had;
  }

  undecided(kind: 'a' | 'b', id: number): boolean {
    return kind === 'a' ? this.undecidedAtoms.has(id) : this.undecidedBonds.has(id);
  }

  /**
   * Nothing worked out for it since the structure it is in changed, the engine failed on that
   * structure, or it is being asked about now: the label it shows is the one it showed before, which
   * may now be wrong. The whole structure of each atom edited counts, since every label in it is
   * worked out again together.
   */
  stale(kind: 'a' | 'b', id: number): boolean {
    if (this.watch.all) return true;
    const b = kind === 'b' ? this.doc.bonds.get(id) : undefined;
    if (kind === 'b' && !b) return false;
    const ids = b ? [b.a1, b.a2] : [id];
    if (ids.some((x) => this.failed.has(x) || this.working.has(x))) return true;
    if (!this.watch.ids.size) return false;
    const frag = this.doc.fragmentOf(ids[0]);
    return [...this.watch.ids].some((x) => frag.has(x));
  }

  staleAtoms(): ReadonlySet<number> {
    if (this.watch.all) return new Set(this.doc.atoms.keys());
    const out = new Set([...this.failed, ...this.working]);
    const seen = new Set<number>();
    for (const id of this.watch.ids) {
      if (seen.has(id) || !this.doc.atoms.has(id)) continue;
      for (const x of this.doc.fragmentOf(id)) { seen.add(x); out.add(x); }
    }
    return out;
  }

  /** For an R or S read with the metal or boron the atom is on as one of its groups: that atom, and what the free ligand's label is (null: none; undefined: not known yet). */
  countsMetal(id: number): { metal: number; free: string | null | undefined } | undefined {
    return donorStereo.free || !this.atomLabels.get(id) ? undefined : this.onMetal.get(id);
  }

  /** All atoms with an R/S label, and all bonds with an E/Z label. */
  atomEntries(): IterableIterator<[number, string]> { return this.atomLabels.entries(); }
  bondEntries(): [number, string][] { return [...this.bondLabels].map(([id, l]) => [id, l.label]); }

  /** False while something changed since the labels were worked out, or the engine failed on it: a copy then has its own worked out, not the old ones. */
  get settled(): boolean { return !this.running && !this.watch.all && !this.watch.ids.size && !this.failed.size; }

  /** Bring the labels up to date with the drawing; resolves when they are. */
  update(): Promise<void> {
    if (this.running) { this.again = true; return this.running; }
    this.running = (async () => {
      try {
        do { this.again = false; await this.pass(); } while (this.again || this.watch.all || this.watch.ids.size);
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  /** Work out again the structures the engine failed on, e.g. once it has restarted. */
  retry(): Promise<void> {
    this.restarts++;
    if (!this.failed.size) return this.running ?? Promise.resolve();
    for (const id of this.failed) this.watch.ids.add(id);
    this.failed.clear();
    return this.update();
  }

  /** Works every label out again: a setting that changes the rules was changed. */
  redo(): Promise<void> {
    this.watch.all = true;
    return this.update();
  }

  private async pass(): Promise<void> {
    const doc = this.doc, w = this.watch;
    const changedAtoms = new Set<number>(), changedBonds = new Set<number>();
    let frags: Set<number>[];
    if (w.all) {
      this.failed.clear();
      for (const id of this.atomLabels.keys()) changedAtoms.add(id);
      for (const id of this.bondLabels.keys()) changedBonds.add(id);
      for (const id of this.undecidedAtoms) changedAtoms.add(id);
      for (const id of this.undecidedBonds) changedBonds.add(id);
      this.first.clear();
      this.atomLabels.clear();
      this.bondLabels.clear();
      this.known.clear();
      this.unreadable.clear();
      this.undecidedAtoms.clear();
      this.undecidedBonds.clear();
      this.onMetal.clear();
      frags = doc.fragments();
    } else {
      frags = [];
      const seen = new Set<number>();
      for (const id of w.ids) {
        if (!doc.atoms.has(id)) {
          this.failed.delete(id);
          if (this.atomLabels.delete(id)) changedAtoms.add(id);
          this.known.delete(id);
          this.unreadable.delete(id);
          this.undecidedAtoms.delete(id);
          this.onMetal.delete(id);
          continue;
        }
        if (seen.has(id)) continue;
        const f = doc.fragmentOf(id);
        for (const x of f) seen.add(x);
        frags.push(f);
      }
    }
    w.all = false;
    w.ids.clear();
    // E/Z labels of bonds that are gone
    for (const [id] of this.bondLabels) if (!doc.bonds.has(id)) { this.bondLabels.delete(id); changedBonds.add(id); }
    for (const id of this.undecidedBonds) if (!doc.bonds.has(id)) this.undecidedBonds.delete(id);

    const pending: { frag: Set<number>; map: number[]; key: string; job: StereoJob }[] = [];
    const donors: Set<number>[] = [];
    for (const frag of frags) {
      if (this.failed.size) for (const id of frag) this.failed.delete(id);
      const ask = stereoJobOf(doc, frag);
      if (this.onMetal.size) for (const id of frag) this.onMetal.delete(id);
      if (ask?.donors && !donorStereo.free) {
        for (const [id, metal] of ask.donors) this.onMetal.set(id, { metal, free: undefined });
        donors.push(frag);
      }
      if (!ask) { this.apply(frag, [], { ok: true, atoms: [], bonds: [] }, changedAtoms, changedBonds); continue; }
      const hit = this.cache.get(ask.key);
      if (hit) this.apply(frag, ask.map, hit, changedAtoms, changedBonds);
      else pending.push({ frag, ...ask });
    }
    this.report(changedAtoms, changedBonds);

    for (const p of pending) for (const id of p.frag) this.working.add(id);
    for (let i = 0; i < pending.length; i += STEREO_BATCH) {
      const part = pending.slice(i, i + STEREO_BATCH);
      const generation = this.restarts;
      let results: StereoTags[];
      try {
        results = await this.run(part.map((p) => p.job));
      } catch {
        // the engine failed: these structures show what was saved with them until retry(), not labels
        // worked out before the change that was asked about, which a file would keep
        for (const p of part) for (const id of p.frag) {
          this.failed.add(id);
          if (this.atomLabels.delete(id) || this.known.has(id)) changedAtoms.add(id);
          this.known.delete(id);
          for (const b of doc.adj.get(id) ?? []) if (this.bondLabels.delete(b)) changedBonds.add(b);
        }
        for (const p of part) for (const id of p.frag) this.working.delete(id);
        this.report(changedAtoms, changedBonds);
        continue;
      }
      for (const p of part) for (const id of p.frag) this.working.delete(id);
      if (this.cache.size > CACHE_MAX) this.cache.clear();
      part.forEach((p, k) => {
        if (!results[k].retryable) this.cache.set(p.key, results[k]);
        // a structure edited meanwhile (its atoms changed or gone) is worked out again on the next
        // pass: labels from the drawing as it was are not shown on it, even for a moment
        const edited = w.all || [...p.frag].some((id) => w.ids.has(id) || !doc.atoms.has(id));
        if (!edited && results[k].retryable) {
          // A batch retried one molecule at a time can finish after the replacement worker
          // has already announced that it is ready.
          const waiting = generation === this.restarts ? this.failed : w.ids;
          for (const id of p.frag) waiting.add(id);
        }
        if (!edited) this.apply(p.frag, p.map, results[k], changedAtoms, changedBonds);
      });
      this.report(changedAtoms, changedBonds);
    }
    if (donors.length) await this.freeLabels(donors);
  }

  /** The R or S that the P, S and similar atoms of these structures have as free ligands, beside the one with their metal counted. */
  private async freeLabels(frags: readonly Set<number>[]): Promise<void> {
    const w = this.watch;
    for (const frag of frags) {
      // (one edited meanwhile is asked about on the next pass)
      const edited = () => w.all || [...frag].some((id) => w.ids.has(id) || !this.doc.atoms.has(id));
      if (edited() || ![...frag].some((id) => this.onMetal.has(id) && this.atomLabels.has(id))) continue;
      const ask = stereoJobOf(this.doc, frag, true);
      if (!ask) continue;
      let tags = this.cache.get(ask.key);
      if (!tags) {
        // (without an answer the label stands alone: nothing is said of the free ligand)
        try { [tags] = await this.run([ask.job]); } catch { continue; }
        if (!tags.retryable) this.cache.set(ask.key, tags);
      }
      if (!tags.ok || edited()) continue;
      const free = new Map(tags.atoms.map(([i, l]) => [ask.map[i], l])), open = new Set((tags.undecided ?? []).map((i) => ask.map[i])), changed = new Set<number>();
      for (const id of frag) {
        const at = this.onMetal.get(id);
        if (!at) continue;
        at.free = open.has(id) ? undefined : free.get(id) ?? null;
        changed.add(id);
      }
      this.report(changed, new Set());
    }
  }

  private apply(frag: Set<number>, map: number[], r: StereoTags, atoms: Set<number>, bonds: Set<number>): void {
    const doc = this.doc;
    const next = new Map<number, string>();
    for (const [i, l] of r.atoms) { const id = map[i]; if (id !== undefined && id >= 0) next.set(id, l); }
    const bondOf = (i: number, j: number) => (map[i] >= 0 && map[j] >= 0 ? doc.bondBetween(map[i], map[j]) : undefined);
    const nextB = new Map<number, string>();
    for (const [i, j, l] of r.bonds) {
      const b = bondOf(i, j);
      if (b) nextB.set(b.id, l);
    }
    const undA = new Set((r.undecided ?? []).map((i) => map[i]));
    const undB = new Set<number>();
    for (const [i, j] of r.undecidedBonds ?? []) { const b = bondOf(i, j); if (b) undB.add(b.id); }
    for (const id of frag) {
      // (one it ran out of time on is asked again)
      if (r.ok || r.retryable) this.unreadable.delete(id); else this.unreadable.add(id);
      const l = next.get(id);
      if (this.atomLabels.get(id) !== l) {
        if (l) this.atomLabels.set(id, l); else this.atomLabels.delete(id);
        atoms.add(id);
      }
      let knownChanged = false;
      if (r.ok && !undA.has(id)) {
        if (!this.known.has(id)) { this.known.add(id); knownChanged = true; }
      } else if (this.known.delete(id)) knownChanged = true;
      if (undA.has(id) !== this.undecidedAtoms.has(id)) {
        if (undA.has(id)) this.undecidedAtoms.add(id); else this.undecidedAtoms.delete(id);
        knownChanged = true;
      }
      if (knownChanged) atoms.add(id);
      for (const bid of doc.adj.get(id) ?? []) {
        const b = doc.bonds.get(bid)!;
        if (b.a1 !== id) continue;
        const lb = nextB.get(bid);
        const und = undB.has(bid);
        if (this.bondLabels.get(bid)?.label !== lb || und !== this.undecidedBonds.has(bid)) {
          if (lb) this.bondLabels.set(bid, { label: lb, a1: b.a1 }); else this.bondLabels.delete(bid);
          if (und) this.undecidedBonds.add(bid); else this.undecidedBonds.delete(bid);
          bonds.add(bid);
        } else if (knownChanged && (b.order === 2 || this.bondLabels.has(bid))) bonds.add(bid);
      }
    }
  }

  private report(atoms: Set<number>, bonds: Set<number>): void {
    if (!atoms.size && !bonds.size) return;
    this.version++;
    this.onChange([...atoms], [...bonds]);
    atoms.clear();
    bonds.clear();
  }
}
