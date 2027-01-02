// Where the 3-D Model window gets its shapes. The window asks one source for everything, so a better
// engine takes the place of the one built in here (main.ts, shapes3d). NMR prediction, Newman projections
// and 3-D Perspective have the built-in builder itself (main.ts, model3d). A source that
// only improves shapes and can't make them (a neural network's forces) goes over one that can, with
// `refinedBy`: what it doesn't cover keeps the shapes it was given, and the model says why.

import type { Model3d } from './model3d-build';
import type { SearchOptions } from './conformer-rank';

export interface ShapeSource {
  /** A structure's likely shapes (a molfile), lowest energy first; `first` is given one early, to show meanwhile, and `progress` says what is being done after that. Rejects with a readable reason, or 'stopped'. */
  build(molblock: string, count?: number, seed?: number, first?: (m: Model3d) => void, progress?: (text: string) => void): Promise<Model3d>;
  /** A wider search. Rejects as build does. */
  search(molblock: string, opts: Omit<SearchOptions, 'progress'>, progress?: (done: number, total: number, what?: string) => void): Promise<Model3d>;
  /** Stop what is being built: what waits for it is told 'stopped'. It starts again when next asked. */
  stop(): void;
  /** Finish what is being built now with the shapes there are (Stop pressed while a refiner works), where that is possible. */
  skip?(): void;
}

/** An engine that re-optimizes shapes made by another. */
export interface ShapeRefiner {
  /** Why it can't be used for this molecule, in a few words a person can read ("it has a metal atom"), or null when it can. */
  outside(m: Model3d): string | null;
  refine(m: Model3d, progress?: (done: number, total: number) => void): Promise<Model3d>;
  stop(): void;
  /** Finish the refining under way now, giving back the shapes it was given, with a note. */
  skip?(): void;
  name: string;
}

/**
 * `start`'s shapes refined by `engine`, or as they are, with a note, where the engine doesn't cover
 * the molecule. `use`: whether to refine at all (the 3-D Model window's 3-D Engine button), so the
 * force field's own shapes and ranking are one click away.
 */
export function refinedBy(start: ShapeSource, engine: ShapeRefiner, use: () => boolean = () => true): ShapeSource {
  const better = async (m: Model3d, say?: (done: number, total: number) => void): Promise<Model3d> => {
    if (!use()) return m;
    const why = engine.outside(m);
    if (why !== null) return { ...m, unrefined: `${engine.name} wasn’t used: ${why}. The shapes shown are from ${m.method ?? 'the force field'}.` };
    refining++;
    try { return await engine.refine(m, say); } finally { refining--; }
  };
  let refining = 0;
  const optimizing = (progress?: (text: string) => void) => progress && ((done: number, total: number) => progress(`Optimizing with ${engine.name.replace(/^The /, 'the ')}: ${done} of ${total}…`));
  return {
    build: async (molblock, count, seed, first, progress) => {
      const m = await start.build(molblock, count, seed, first, progress);
      // (the force field's lowest shape, shown while the engine works on them all)
      if (use() && m.conformers.length && engine.outside(m) === null) first?.(m);
      return better(m, optimizing(progress));
    },
    search: async (molblock, opts, progress) => better(await start.search(molblock, opts, progress), progress && ((done, total) => progress(done, total, `Optimizing with ${engine.name.replace(/^The /, 'the ')}: ${done} of ${total}…`))),
    // (Stop while the engine works keeps the shapes it started from, a search's hundreds included, where the engine can give them back)
    stop: () => { if (refining && engine.skip) engine.skip(); else { start.stop(); engine.stop(); } },
    skip: () => engine.skip?.(),
  };
}

/** A molfile's text without where on the page it is, so a structure only moved is the same: its atoms' places counted from the first atom's. */
export function unplaced(molblock: string): string {
  const lines = molblock.split('\n');
  if (/V3000\s*$/.test(lines[3] ?? '')) {
    // (its atoms: M  V30 number symbol x y z …)
    let x0: number | null = null, y0 = 0, atoms = false;
    return lines.slice(3).map((l) => {
      if (/^M {2}V30 (BEGIN|END) ATOM/.test(l)) { atoms = l.includes('BEGIN'); return l; }
      if (!atoms) return l;
      const w = l.trim().split(/\s+/), x = parseFloat(w[4]), y = parseFloat(w[5]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return l;
      if (x0 === null) { x0 = x; y0 = y; }
      w[4] = String(Math.round((x - x0) * 100) || 0);
      w[5] = String(Math.round((y - y0) * 100) || 0);
      return w.join(' ');
    }).join('\n');
  }
  const n = /V2000\s*$/.test(lines[3] ?? '') ? parseInt(lines[3].slice(0, 3), 10) : NaN;
  if (!(n > 0)) return molblock;
  const at = (l: string) => [parseFloat(l.slice(0, 10)), parseFloat(l.slice(10, 20))];
  const [x0, y0] = at(lines[4] ?? '');
  return lines.slice(3).map((l, i) => {
    if (i < 1 || i > n) return l;
    const [x, y] = at(l);
    return `${Math.round((x - x0) * 100) || 0},${Math.round((y - y0) * 100) || 0}${l.slice(20)}`;
  }).join('\n');
}

/** How many structures' shapes are kept to go back to. */
const KEPT = 24;

/** A source that remembers the shapes of the last structures, and builds one structure at a time: asking for another stops the one still being built. */
export class KeptShapes implements ShapeSource {
  private kept = new Map<string, Model3d>();
  private building = 0;
  /** `variant`: what else the shapes depend on (whether the 3-D engine refines them), kept apart. */
  constructor(private from: ShapeSource, private variant: () => string = () => '') {}

  async build(molblock: string, count = 12, seed = 1, first?: (m: Model3d) => void, progress?: (text: string) => void): Promise<Model3d> {
    const key = `${this.variant()}|${unplaced(molblock)}`, got = this.kept.get(key);
    if (this.building) this.from.stop();
    if (got) { this.kept.delete(key); this.kept.set(key, got); return got; }
    this.building++;
    try {
      const m = await this.from.build(molblock, count, seed, first, progress);
      // (a failure that may not happen again, or a Stop, isn't kept: asking again tries again)
      if (m.transient) return m;
      this.kept.set(key, m);
      while (this.kept.size > KEPT) this.kept.delete(this.kept.keys().next().value!);
      return m;
    } finally {
      this.building--;
    }
  }

  search(molblock: string, opts: Omit<SearchOptions, 'progress'>, progress?: (done: number, total: number, what?: string) => void): Promise<Model3d> {
    return this.from.search(molblock, opts, progress);
  }

  stop(): void {
    this.from.stop();
  }

  skip(): void {
    this.from.skip?.();
  }
}
