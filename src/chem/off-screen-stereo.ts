// R/S and E/Z labels of the drawings that are not in the window: slides not showing, figures in a
// document, structures in cells, and the copies pictures and files are made from. A drawing keeps
// only that a label is shown (Show Stereo Labels), so its text has to be worked out wherever the
// drawing is drawn. The chemistry engine answers later, so a drawing painted before its labels are
// known is painted again when they come (onStereoWorkedOut), and a file is written after waiting
// for them (stereoReady).

import { Doc, type Atom, type Bond, type Contents, type StereoInfo } from '../model';
import type { DocStyle } from '../style';
import { structureDoc } from '../sheet/structure-doc';
import { LiveStereo, STEREO_BATCH, stereoJobOf, stereoKey, type StereoJob, type StereoRunner } from './live-stereo';
import type { StereoTags } from './stereo';

const KNOWN_MAX = 20000;
/** How long a file being written waits for the engine's next answer: a stalled engine must not hold up a save. */
export const STEREO_WAIT_MS = 10000;

let run: StereoRunner | null = null;
let known = new Map<string, StereoTags>();
/** Asked, not answered yet. */
let asked = new Map<string, Promise<void>>();
/** The engine failed on these: asked again for a file, not for each repaint. */
let failed = new Set<string>();
/** How often the engine ran out of time on each: one it always does on is not asked for a repaint for ever, each time restarting the engine. */
let slow = new Map<string, number>();
const SLOW_TRIES = 3;
/** Goes up when the engine is back: what it failed on before that is asked again. */
let restarts = 0;
/** The engine kept a file waiting for the whole time: no other waits until it has answered something. */
let stalled = false;
/** Goes up with each answer: what waits looks again only then. */
let answers = 0;
let batch: { key: string; job: StereoJob }[] = [];
let batchDone: Promise<void> | null = null;
/** The keys of each batch still being asked: `ready` reads their answers only once the whole batch is in, so they are never dropped to make room. */
const running = new Set<Set<string>>();
const listeners = new Set<() => void>();

/** Work out the labels of every drawing outside the window with `runner` (null: none are, as without an engine). */
export function setStereoEngine(runner: StereoRunner | null): void {
  run = runner;
  known = new Map(); asked = new Map(); failed = new Set(); slow = new Map(); batch = []; batchDone = null; running.clear(); stalled = false; answers++;
  Doc.offScreenStereo = runner ? infoOf : null;
}

/** The engine is back after it failed or was restarted: ask again, painting again what waits. */
export function retryStereo(): void {
  stalled = false;
  restarts++;
  const again = [...failed].filter((k) => (slow.get(k) ?? 0) < SLOW_TRIES);
  if (!again.length) return;
  for (const k of again) failed.delete(k);
  answers++;
  tellStereo();
}

/** Hear when labels asked for while painting are known, to paint again. Returns how to stop. */
export function onStereoWorkedOut(f: () => void): () => void {
  listeners.add(f);
  return () => { listeners.delete(f); };
}
/** Tell them, for the window's own labels too, which change by themselves (LiveStereo.onChange). */
export function tellStereo(): void {
  for (const f of [...listeners]) f();
}

/**
 * Shows a label whose text is worked out: not one typed by hand, nor a file's own, which stands (`edited`: unless the
 * structure may have been edited since, as where the drawing it was copied from says what the rules first made of it).
 */
const wants = (x: Atom | Bond | undefined, edited = false): boolean => !!x && !x.stereoLabel?.manual && (edited || !x.stereoLabel?.fromFile) && (!!x.showStereo || !!x.stereoLabel);

export const showsStereo = (atoms: Iterable<Atom>, bonds: Iterable<Bond>, edited = false): boolean => {
  for (const a of atoms) if (wants(a, edited)) return true;
  for (const b of bonds) if (wants(b, edited)) return true;
  return false;
};

/**
 * Room for `coming` more answers, the oldest given up first: never one that is still asked for or
 * that a batch being asked will read, which would leave what waits for it with no answer at all.
 */
function makeRoom(into: Map<string, StereoTags>, coming: number): void {
  if (into.size + coming <= KNOWN_MAX) return;
  const keep = new Set(asked.keys());
  for (const s of running) for (const k of s) keep.add(k);
  for (const k of [...into.keys()]) {
    if (into.size + coming <= KNOWN_MAX) return;
    if (!keep.has(k)) into.delete(k);
  }
}

/** The engine, its answers kept for every drawing: the window's labels are worked out through it too, so a copy of what shows there has them at once. */
export const askStereo: StereoRunner = async (jobs) => {
  const into = known;
  try {
    if (!run) throw new Error('No chemistry engine');
    const got = await run(jobs);
    makeRoom(into, got.length);
    // (one the engine ran out of time on is no answer: asked again, as LiveStereo does)
    jobs.forEach((j, i) => {
      if (!got[i]) return;
      const k = stereoKey(j);
      if (!got[i].retryable) into.set(k, got[i]);
      else if (into === known) slow.set(k, (slow.get(k) ?? 0) + 1);
    });
    return got;
  } finally {
    // (a failure is an answer too: nothing is stuck)
    if (into === known) { answers++; stalled = false; }
  }
};

/** Ask the engine; what is asked in one go is sent together, some at a time, each part drawn as it comes. */
function ask(key: string, job: StereoJob): Promise<void> {
  const going = asked.get(key);
  if (going) return going;
  batch.push({ key, job });
  batchDone ??= Promise.resolve().then(async () => {
    const mine = batch, into = known, waiting = asked, broke = failed;
    batch = []; batchDone = null;
    const keys = new Set(mine.map((m) => m.key));
    running.add(keys);
    try {
      // bounded: one turn for each STEREO_BATCH (a constant) of the questions
      for (let i = 0; i < mine.length; i += STEREO_BATCH) {
        const part = mine.slice(i, i + STEREO_BATCH);
        let ok = false;
        const before = restarts;
        if (into === known) try { await askStereo(part.map((m) => m.job)); ok = true; } catch { /* said by the engine's own messages */ }
        for (const m of part) {
          waiting.delete(m.key);
          // (the answers of a batch tried one by one can come after the engine that ran out of time was replaced: asked again then)
          if (into.has(m.key) || (before !== restarts && slow.has(m.key) && slow.get(m.key)! < SLOW_TRIES)) broke.delete(m.key); else broke.add(m.key);
        }
        if (ok && into === known) tellStereo();
      }
    } finally {
      running.delete(keys);
    }
  });
  asked.set(key, batchDone);
  return batchDone;
}

class OffScreenStereo implements StereoInfo {
  private seen = -1;
  private at: object | null = null;
  private atoms = new Map<number, string | null>();
  private bonds = new Map<number, string | null>();
  /** Questions with no answer yet. */
  private open: { key: string; map: number[]; frag: Set<number>; job: StereoJob }[] = [];
  private got = 0;
  /** Fragments the engine answered but could not work out: nothing is left to ask, and yet no label can be shown. */
  private lost = 0;
  /** `answers` when the open questions were last looked at. */
  private lookedAt = -1;

  constructor(private doc: Doc) {}

  private wants(kind: 'a' | 'b', x: Atom | Bond | undefined): boolean { return !!x && wants(x, !!this.doc.firstLabels?.has(kind + x.id)); }

  /** As LiveStereo's, for a copy of its drawing; a label from a file that nothing is known of stands as it is. */
  asFirst(kind: 'a' | 'b', id: number): boolean {
    const first = this.doc.firstLabels;
    if (!first?.has(kind + id)) return true;
    const d = kind === 'a' ? this.atom(id) : this.bond(id);
    return d === undefined || d === first.get(kind + id);
  }

  firstOf(kind: 'a' | 'b', id: number): string | null | undefined { return this.doc.firstLabels?.get(kind + id); }

  atom(id: number): string | null | undefined {
    if (!this.wants('a', this.doc.atoms.get(id))) return undefined;
    this.look();
    return this.atoms.get(id);
  }

  bond(id: number): string | null | undefined {
    if (!this.wants('b', this.doc.bonds.get(id))) return undefined;
    this.look();
    return this.bonds.get(id);
  }

  get version(): number { this.look(); return this.got; }
  get settled(): boolean { this.look(); return !this.open.length; }
  /** The engine answered everything that is open, and said of some that it could not work the labels out. */
  get couldNotTell(): boolean { this.look(); return this.lost > 0; }

  /** Resolves when nothing is left to answer, asking again what failed; false when some could not be. */
  async ready(): Promise<boolean> {
    this.look();
    await Promise.all(this.open.map((o) => ask(o.key, o.job)));
    return this.settled && !this.couldNotTell;
  }

  private look(): void {
    const doc = this.doc;
    if (this.seen !== doc.version || this.at !== doc.contentsKey) {
      this.seen = doc.version;
      this.at = doc.contentsKey;
      this.atoms.clear(); this.bonds.clear();
      this.open = [];
      this.got = 0;
      this.lost = 0;
      this.lookedAt = -1;
      const from: number[] = [];
      for (const a of doc.atoms.values()) if (this.wants('a', a)) from.push(a.id);
      for (const b of doc.bonds.values()) if (this.wants('b', b)) from.push(b.a1);
      const done = new Set<number>();
      for (const id of from) {
        if (done.has(id) || !doc.atoms.has(id)) continue;
        const frag = doc.fragmentOf(id);
        for (const x of frag) done.add(x);
        const q = stereoJobOf(doc, frag);
        if (q) this.open.push({ ...q, frag });
        // (an answer too, "nothing there", which a copy must not take for none: a file's label is gone with its wedge)
        else { this.apply(frag, [], { ok: true, atoms: [], bonds: [] }); this.got++; }
      }
    }
    // (asked for every atom and bond drawn: looked through again only once something was answered)
    if (!this.open.length || this.lookedAt === answers) return;
    this.lookedAt = answers;
    this.open = this.open.filter((o) => {
      const r = known.get(o.key);
      if (r) { if (!r.ok) this.lost++; this.apply(o.frag, o.map, r); this.got++; return false; }
      if (!failed.has(o.key)) void ask(o.key, o.job);
      return true;
    });
  }

  /** As LiveStereo's: null for "no label", left out where the rules can't tell. */
  private apply(frag: Set<number>, map: number[], r: StereoTags): void {
    if (!r.ok) return;
    const doc = this.doc;
    const bondOf = (i: number, j: number) => (map[i] >= 0 && map[j] >= 0 ? doc.bondBetween(map[i], map[j])?.id : undefined);
    const open = new Set((r.undecided ?? []).map((i) => map[i]));
    const openB = new Set((r.undecidedBonds ?? []).map(([i, j]) => bondOf(i, j)));
    for (const id of frag) {
      if (!open.has(id)) this.atoms.set(id, null);
      for (const b of doc.adj.get(id) ?? []) if (!openB.has(b) && !open.has(doc.bonds.get(b)!.a1)) this.bonds.set(b, null);
    }
    for (const [i, l] of r.atoms) if (map[i] >= 0) this.atoms.set(map[i], l);
    for (const [i, j, l] of r.bonds) { const b = bondOf(i, j); if (b !== undefined) this.bonds.set(b, l); }
  }
}

const infos = new WeakMap<Doc, OffScreenStereo>();
function infoOf(doc: Doc): OffScreenStereo {
  let i = infos.get(doc);
  if (!i) infos.set(doc, (i = new OffScreenStereo(doc)));
  return i;
}

/**
 * Wait until the labels shown in `docs` are known, for a file, a printout or a picture about to be
 * made from them. False when the engine could not say, or gave no answer to anything for
 * STEREO_WAIT_MS: they are then left out. `atMost`: wait this long in all, however it goes.
 */
export async function stereoReady(docs: Iterable<Doc>, atMost?: number): Promise<boolean> {
  if (!run) return true;
  const open: (() => Promise<boolean>)[] = [];
  for (const d of docs) {
    const i = d.stereo;
    // (an answer that could not work the labels out leaves nothing to ask and no label: said, not waited for)
    if (i instanceof OffScreenStereo) { if (!i.settled || i.couldNotTell) open.push(() => i.ready()); }
    // (the window's drawing, changed a moment ago or failed on: its own labels are worked out again)
    else if (i instanceof LiveStereo && !i.settled && showsStereo(d.atoms.values(), d.bonds.values(), true)) open.push(async () => { void i.retry(); await i.update(); return i.settled; });
  }
  if (!open.length) return true;
  if (stalled) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((r) => {
    const watch = (seen: number) => { timer = setTimeout(() => (atMost === undefined && answers !== seen ? watch(answers) : r(null)), atMost ?? STEREO_WAIT_MS); };
    watch(answers);
  });
  const got = await Promise.race([Promise.all(open.map((f) => f())), late]);
  clearTimeout(timer);
  if (!got && atMost === undefined) stalled = true;
  return !!got && got.every((x) => x);
}

/** stereoReady for a document's figures or a sheet's structures, which are kept as their contents. */
export function stereoReadyFor(list: Iterable<Contents>, style: DocStyle, atMost?: number): Promise<boolean> {
  const docs: Doc[] = [];
  if (run) for (const c of list) if (showsStereo(c.atoms, c.bonds)) docs.push(structureDoc(c, style));
  return stereoReady(docs, atMost);
}

/** Said after saving, printing or copying when stereoReady gave up. */
export const STEREO_LEFT_OUT = 'Some R/S and E/Z labels could not be calculated, so they are left out.';
