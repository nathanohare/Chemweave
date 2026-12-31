// R/S and E/Z labels for every structure in a drawing, kept up to date in the background.
// After an edit only the structures that changed are worked out again, and results are kept
// by molfile, so moving a structure, undoing or pasting a copy costs nothing.

import { Doc, AtomWatch, StereoInfo, firstKey } from '../model';
import { toMolfile, type Donors } from './molfile';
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

/** A question for the engine about the ligands taken off one metal, asked beside the one with it on: the letters of the atoms `at` (as the molfile numbers them) are this one's. */
interface FreeJob { key: string; job: StereoJob; at: number[] }
/** What the engine is asked for one structure: `job`, and with the letters of free ligands, `free` for those. */
export interface StereoAsk { map: number[]; key: string; job: StereoJob; free?: FreeJob[]; donors?: Donors }

/** The metals of a structure whose ligands are taken off one metal at a time, each a question of its own: with more, they are all taken off at once. */
const MOST_METALS = 12;

/**
 * What the engine is asked for one structure of `doc`, or null when it can have no R/S or E/Z; `map` gives the atom behind each atom of the molfile, `key` is the same for the same question.
 * With `freeDonors` (of the donors `asked` about, all when not given), the P, S and similar atoms on a metal have the letters of the ligand off that metal, and every other center the one it has in the complex.
 */
export function stereoJobOf(doc: Doc, frag: Set<number>, freeDonors = donorStereo.free, asked?: (id: number) => boolean): StereoAsk | null {
  // (a ring drawn as a chair or boat shows its stereo by its shape, with no wedge)
  if (!mayHaveStereo(doc, frag) && !flatStandIn(doc, frag)) return null;
  // (in the order of the ids, not of the atom it was found from: a copy asks the same question)
  const ids = [...frag].sort((a, b) => a - b), write = (free: boolean | number) => {
    const ex = toMolfile(doc, ids, '', { stereo: true, freeDonors: free }), job = { molblock: ex.molblock, skip: ex.inLabel, generic: ex.generic };
    return { ex, job, key: stereoKey(job) };
  };
  const { ex, job, key } = write(false), counted = freeDonors ? [...ex.donors ?? []].filter(([id, d]) => d.counted && (!asked || asked(id))) : [];
  const metals = [...new Set(counted.map(([, d]) => d.on))], together = metals.length > MOST_METALS;
  const free = (together ? [true] : metals).map((metal) => {
    const own = write(metal), here = new Set(counted.filter(([, d]) => together || d.on === metal).map(([id]) => id));
    return { key: own.key, job: own.job, at: own.ex.map.flatMap((id, i) => (here.has(id) ? [i] : [])) };
  });
  return { map: centreMap(ex), key, job, ...(free.length ? { free } : {}), ...(ex.donors ? { donors: ex.donors } : {}) };
}

/** Every question of `ask`, each once. */
export const questionsOf = (ask: Pick<StereoAsk, 'key' | 'job' | 'free'>): { key: string; job: StereoJob }[] => [ask, ...(ask.free ?? [])].map(({ key, job }) => ({ key, job }));

/** The answer to `ask` from those to its questions (`of`, by key); undefined while one of them has none. */
export function answerTo(ask: Pick<StereoAsk, 'key' | 'free'>, of: (key: string) => StereoTags | undefined): StereoTags | undefined {
  const main = of(ask.key), free = (ask.free ?? []).map((f) => ({ at: new Set(f.at), tags: of(f.key) }));
  if (!main || free.some((f) => !f.tags)) return undefined;
  if (!free.length) return main;
  if (main.retryable || free.some((f) => f.tags!.retryable)) return { ok: false, atoms: [], bonds: [], retryable: true };
  // (one the engine can read only without its metal still has the labels it has then)
  const base = main.ok ? main : free.find((f) => f.tags!.ok)?.tags ?? main;
  if (!base.ok) return base;
  const asFree = (i: number) => free.some((f) => f.at.has(i));
  return {
    ...base,
    atoms: [...base.atoms.filter(([i]) => !asFree(i)), ...free.flatMap((f) => f.tags!.atoms.filter(([i]) => f.at.has(i)))],
    undecided: [...(base.undecided ?? []).filter((i) => !asFree(i)), ...free.flatMap((f) => (f.tags!.ok ? (f.tags!.undecided ?? []).filter((i) => f.at.has(i)) : [...f.at]))],
  };
}
export const stereoKey = (j: StereoJob): string => j.molblock + '|' + j.skip.join(',') + '|' + j.generic.map(([i, l]) => i + ':' + l).join(',');

/** Structures sent to the chemistry engine at a time, so edits in between are picked up quickly. */
export const STEREO_BATCH = 150;
const CACHE_MAX = 20000;
/** In place of a label first worked out, where it isn't known for the setting: no label is this one. */
const NOT_KNOWN = '?';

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
  /** The P, S and similar atoms on a metal or boron: which atom that is, whether their R or S counts it, and their R or S as the free ligand's (null: none; undefined: not known). */
  private onMetal = new Map<number, { metal: number; counted: boolean; free: string | null | undefined }>();
  /** What a redo has still to bring up to date in `first`: the labels that were as first worked out, which are so again under the new rules. */
  private unedited = new Set<string>();
  private redoing = false;
  /** Which setting `first` is by (donorStereo.free), and what was first worked out for atoms on a metal by each one. */
  private byFree = donorStereo.free;
  private firstBy = { metal: new Map<string, string | null>(), free: new Map<string, string | null>() };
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
    this.firstBy = { metal: new Map(), free: new Map() };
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

  /** For an R or S at an atom on a metal or boron: that atom, whether it is one of the groups the label is read by, and what the free ligand's label is (null: none; undefined: not known). */
  countsMetal(id: number): { metal: number; counted: boolean; free: string | null | undefined } | undefined {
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
        do { this.again = false; await this.pass(); } while (this.again || this.redoing || this.watch.all || this.watch.ids.size);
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
    if (this.watch.all) return this.update();
    // (a label read from a file still stands where the structure is as it was read, and not where it was edited since: asFirst)
    const stale = this.staleAtoms(), split = (key: string): ['a' | 'b', number] => [key[0] as 'a' | 'b', parseInt(key.slice(1), 10)];
    for (const [key, was] of this.doc.firstLabels ?? []) if (!this.first.has(key)) this.first.set(key, was);
    const before = this.firstBy[this.byFree ? 'free' : 'metal'], now = this.firstBy[donorStereo.free ? 'free' : 'metal'];
    this.byFree = donorStereo.free;
    for (const [key, was] of this.first) {
      const [kind, id] = split(key), at = kind === 'a' ? id : this.doc.bonds.get(id)?.a1, onMetal = kind === 'a' && this.onMetal.has(id);
      // (not one that a change just before this one still has to bring up to date)
      if (onMetal && !this.unedited.has(key)) before.set(key, was);
      if (at !== undefined && !stale.has(at) && (kind === 'a' ? this.atom(id) : this.bond(id)) === was) this.unedited.add(key);
      // (one edited since: what it first was under the other rules says nothing under these)
      // (nor one not worked out yet, which may not have been edited)
      else if (onMetal && this.atom(id) !== undefined) { this.unedited.delete(key); this.first.set(key, now.get(key) ?? NOT_KNOWN); }
    }
    this.redoing = true;
    return this.update();
  }

  private async pass(): Promise<void> {
    const doc = this.doc, w = this.watch;
    const changedAtoms = new Set<number>(), changedBonds = new Set<number>();
    let frags: Set<number>[];
    const redo = this.redoing;
    this.redoing = false;
    if (w.all) {
      this.unedited.clear();
      this.failed.clear();
      for (const id of this.atomLabels.keys()) changedAtoms.add(id);
      for (const id of this.bondLabels.keys()) changedBonds.add(id);
      for (const id of this.undecidedAtoms) changedAtoms.add(id);
      for (const id of this.undecidedBonds) changedBonds.add(id);
      this.first.clear();
      this.firstBy = { metal: new Map(), free: new Map() };
      this.byFree = donorStereo.free;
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
        if (this.unedited.size) for (const key of this.keysOf(f)) this.unedited.delete(key);
      }
      if (redo) for (const f of doc.fragments()) if (![...f].some((x) => seen.has(x))) frags.push(f);
    }
    w.all = false;
    w.ids.clear();
    // E/Z labels of bonds that are gone
    for (const [id] of this.bondLabels) if (!doc.bonds.has(id)) { this.bondLabels.delete(id); changedBonds.add(id); }
    for (const id of this.undecidedBonds) if (!doc.bonds.has(id)) this.undecidedBonds.delete(id);

    const pending: (StereoAsk & { frag: Set<number> })[] = [];
    const donors: Set<number>[] = [];
    for (const frag of frags) {
      if (this.failed.size) for (const id of frag) this.failed.delete(id);
      const ask = stereoJobOf(doc, frag);
      if (this.onMetal.size) for (const id of frag) this.onMetal.delete(id);
      if (ask?.donors) {
        for (const [id, d] of ask.donors) this.onMetal.set(id, { metal: d.on, counted: d.counted, free: undefined });
        if (!donorStereo.free && [...ask.donors.values()].some((d) => d.counted)) donors.push(frag);
      }
      if (!ask) { this.apply(frag, [], { ok: true, atoms: [], bonds: [] }, changedAtoms, changedBonds); continue; }
      const hit = answerTo(ask, (key) => this.cache.get(key));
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
        results = await this.answers(part);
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
      part.forEach((p, k) => {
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

  /** The engine's answers for these structures, what it is asked kept but where it ran out of time. */
  private async answers(asks: readonly StereoAsk[]): Promise<StereoTags[]> {
    const open = new Map(asks.flatMap(questionsOf).filter((q) => !this.cache.has(q.key)).map((q) => [q.key, q.job]));
    const got = new Map<string, StereoTags>(), results = open.size ? await this.run([...open.values()]) : [];
    [...open.keys()].forEach((key, i) => got.set(key, results[i]));
    const all = asks.map((a) => answerTo(a, (key) => got.get(key) ?? this.cache.get(key))!);
    if (this.cache.size > CACHE_MAX) this.cache.clear();
    for (const [key, tags] of got) if (!tags.retryable) this.cache.set(key, tags);
    return all;
  }

  /** The R or S that the P, S and similar atoms of these structures have as free ligands, beside the one with their metal counted. */
  private async freeLabels(frags: readonly Set<number>[]): Promise<void> {
    const doc = this.doc, w = this.watch, changed = new Set<number>();
    // (one edited meanwhile is asked about on the next pass)
    const edited = (frag: Set<number>) => w.all || [...frag].some((id) => w.ids.has(id) || !doc.atoms.has(id));
    type Ask = StereoAsk & { frag: Set<number> };
    const take = ({ frag, map }: Ask, tags: StereoTags) => {
      if (!tags.ok || edited(frag)) return;
      const free = new Map(tags.atoms.map(([i, l]) => [map[i], l])), open = new Set((tags.undecided ?? []).map((i) => map[i]));
      for (const id of frag) {
        const at = this.onMetal.get(id), a = doc.atoms.get(id)!;
        if (!at) continue;
        // (the engine gives a P with its hydrogen not drawn no letter, which doesn't say that it has none)
        const hidden = !free.has(id) && a.z !== 16 && a.z !== 34 && a.z !== 52 && (!!a.label || (doc.adj.get(id)?.length ?? 0) < 4);
        if (!this.atomLabels.has(id)) continue;
        at.free = open.has(id) || hidden ? undefined : free.get(id) ?? null;
        changed.add(id);
      }
    };
    const asks: Ask[] = [];
    for (const frag of frags) {
      if (edited(frag) || ![...frag].some((id) => this.onMetal.has(id) && this.atomLabels.has(id))) continue;
      const ask = stereoJobOf(doc, frag, true, (id) => this.atomLabels.has(id)), hit = ask && answerTo(ask, (key) => this.cache.get(key));
      if (hit) take({ ...ask, frag }, hit); else if (ask) asks.push({ ...ask, frag });
    }
    for (let i = 0; i < asks.length; i += STEREO_BATCH) { // bounded: a fixed step through the list
      const part = asks.slice(i, i + STEREO_BATCH);
      let results: StereoTags[];
      // (without an answer the label stands alone: nothing is said of the free ligand)
      try { results = await this.answers(part); } catch { break; }
      part.forEach((x, k) => take(x, results[k]));
      this.report(changed, new Set());
    }
    this.report(changed, new Set());
  }

  /** The keys of a structure's labels in `first`. */
  private *keysOf(frag: Iterable<number>): Generator<string> {
    for (const id of frag) {
      if (!this.doc.atoms.has(id)) continue;
      yield this.key('a', id);
      for (const b of this.doc.adj.get(id) ?? []) if (this.doc.bonds.get(b)!.a1 === id) yield this.key('b', b);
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
    // (not yet with the setting changed again meanwhile: these are the answers under the one before)
    if (this.unedited.size && !this.redoing && !r.retryable) for (const key of this.keysOf(frag)) {
      if (!this.unedited.delete(key)) continue;
      const id = parseInt(key.slice(1), 10), d = key[0] === 'a' ? this.atom(id) : this.bond(id);
      if (d !== undefined) this.first.set(key, d);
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
