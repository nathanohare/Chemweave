// How much work one command may do on what a file holds: counted where the work is done, in steps
// (pixels looked at, characters compared), so the same file always stops at the same place, on a
// slow computer and a fast one. What a file asks for isn't known from its size: a few kilobytes
// can name one long header thirty thousand times.

/** There was more to do than the budget has: whoever made the budget catches it, and keeps what it has or says so. */
export class TooMuchWork extends Error {
  constructor() { super('This has too much in it to go through.'); this.name = 'TooMuchWork'; }
}

export class WorkBudget {
  private left: number;
  /** `within`: a larger budget this one is a share of, which pays for the same work. */
  constructor(steps: number, private readonly within?: WorkBudget) { this.left = steps; }

  /** Throws TooMuchWork at once when there aren't `steps` left, for work that can be counted before any of it is done. */
  need(steps: number): void {
    if (!(steps <= this.left)) this.spend(Infinity);
    this.within?.need(steps);
  }

  /** Takes `steps` off, before the work is done; throws TooMuchWork when there aren't so many (then and from then on). */
  spend(steps: number): void {
    // (written so that NaN is too much)
    if (!(steps <= this.left)) { this.left = -1; throw new TooMuchWork(); }
    this.left -= steps;
    this.within?.spend(steps);
  }
}
