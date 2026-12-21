// The Newman Projection window's xtb runs (one for each conformer, or each angle of a scan): the
// choice they are for can be left for another while they go on, and the window can close.

/** Which choice's runs are still waited for. */
export class WantedRuns {
  private now: string | null = null;
  private over = false;

  /** `key` is the choice now: the runs of any other start no more. */
  want(key: string): void { this.now = key; }

  /** The window closed: no run is waited for. */
  end(): void { this.over = true; }

  /** For the runs of `key`: whether to start no more of them (asked before and after each). A choice gone back to meanwhile goes on. */
  stopped(key: string): () => boolean { return () => this.over || this.now !== key; }
}
