// The Newman Projection window's 3-D engine runs (one for each conformer, or each angle of a scan): the
// choice they are for can be left for another while they go on, and the window can close.

/** One calculation (many runs one after another): whether it is still waited for. */
export class WantedRun {
  /** It was told to stop: for good, even when its choice is gone back to, as part of it was left undone. */
  was = false;
  constructor(private left: () => boolean) {}
  /** Whether to start no more of its runs (asked before each, and after one that failed). A choice gone back to before this is asked goes on. */
  readonly stopped = (): boolean => (this.was ||= this.left());
}

/** Which choice's runs are still waited for. */
export class WantedRuns {
  private now: string | null = null;
  private over = false;

  /** `key` is the choice now: the runs of any other start no more. */
  want(key: string): void { this.now = key; }

  /** The window closed: no run is waited for. */
  end(): void { this.over = true; }

  /** A calculation for `key` begins. */
  run(key: string): WantedRun { return new WantedRun(() => this.over || this.now !== key); }
}

/**
 * What was worked out for each choice, once. A calculation that failed isn't kept, nor one told to
 * stop: what it has is only a part, so the choice gone back to is worked out afresh.
 */
export class KeptRuns<T> {
  private kept = new Map<string, { p: Promise<T>; run: WantedRun }>();

  /** What `key` gives, worked out by `make` when it isn't here. Rejects with 'stopped' when `run` was told to stop. */
  get(key: string, start: () => WantedRun, make: (stopped: () => boolean) => Promise<T>): Promise<T> {
    const had = this.kept.get(key);
    if (had && !had.run.was) return had.p;
    const run = start();
    const p = make(run.stopped).then((r) => { if (run.was) throw new Error('stopped'); return r; });
    const mine = { p, run };
    this.kept.set(key, mine);
    // (only itself: another may have been begun in its place)
    p.catch(() => { if (this.kept.get(key) === mine) this.kept.delete(key); });
    return p;
  }
}
