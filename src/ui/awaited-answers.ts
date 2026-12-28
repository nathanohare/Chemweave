/**
 * A window's OK pressed while structures asked for (a paste, a name looked up) are still being read: it is held back,
 * and says so. Once the last of them is in, the window says that too, and OK goes on when it is pressed again: never by
 * itself, as what was read may come with something to read first. Pressed again before, it goes on without them.
 */
export class AwaitedAnswers {
  private coming = 0;
  /** When OK was pressed and held back, or null when it isn't. */
  private since: number | null = null;

  /** `arrived` is called once all that OK was held back for is in. */
  constructor(private arrived: () => void) {}

  /** An answer asked for: OK is held back for it. */
  async wait<T>(answer: Promise<T>): Promise<T> {
    this.coming++;
    try { return await answer; } finally { this.coming--; }
  }

  /** OK was pressed: true when it is held back. */
  holds(): boolean {
    // (the second press of a double-click isn't a choice to go on without)
    if (this.since !== null && performance.now() - this.since < 600) return true;
    const first = this.since === null && this.coming > 0;
    this.since = first ? performance.now() : null;
    return first;
  }

  /** Put an answer in its place (`put`), and say when it was the last that OK was held back for. */
  settle(put: () => void): void {
    const held = this.since !== null;
    put();
    if (!held || this.coming) return;
    this.since = null;
    this.arrived();
  }

  /** OK is no longer held back (an answer was refused, or work in the window went on). True when it was. */
  callOff(): boolean {
    const was = this.since !== null;
    this.since = null;
    return was;
  }
}

/** What the window says while OK, named `ok`, is held back. */
export const waitingText = (ok: string): string => `A structure is still being read. Click ${ok} again to go on without it.`;
/** And once the structure is in. */
export const arrivedText = (ok: string): string => `The structure was added. Click ${ok} to go on.`;
