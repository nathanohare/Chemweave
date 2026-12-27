/**
 * A window's OK pressed while structures asked for (a paste, a name looked up) are still being read: it waits for the
 * last of them, and pressed again goes on without them. `ok` presses the button again, once they are all in.
 */
export class AwaitedAnswers {
  private coming = 0;
  /** When OK was pressed and began to wait, or null when it doesn't wait. */
  private since: number | null = null;

  constructor(private ok: () => void) {}

  /** An answer asked for: OK waits for it. */
  async wait<T>(answer: Promise<T>): Promise<T> {
    this.coming++;
    try { return await answer; } finally { this.coming--; }
  }

  /** OK was pressed: true when it is to wait. */
  holds(): boolean {
    // (the second press of a double-click isn't a choice to go on without)
    if (this.since !== null && performance.now() - this.since < 600) return true;
    const first = this.since === null && this.coming > 0;
    this.since = first ? performance.now() : null;
    return first;
  }

  /** Put an answer in its place (`put`); then OK goes on, when it waits for no other. */
  settle(put: () => void): void {
    // (the window redrawn for it isn't work going on in it)
    const since = this.since;
    put();
    this.since = since;
    if (this.since === null || this.coming) return;
    this.since = null;
    this.ok();
  }

  /** OK no longer waits (an answer was refused, or work in the window went on). True when it did. */
  callOff(): boolean {
    const was = this.since !== null;
    this.since = null;
    return was;
  }
}

/** What the window says while OK, named `ok`, waits. */
export const waitingText = (ok: string): string => `Waiting for a structure that is still being read. Click ${ok} again to go on without it.`;
