/**
 * A window's OK pressed while structures asked for (a paste, a name looked up) are still being read: it is held back,
 * and says so. Once the last of them is in, the window says that too, and OK goes on when it is pressed again: never by
 * itself, as what was read may come with something to read first. Pressed again before, it goes on without them.
 */
export class AwaitedAnswers {
  /** Answers asked for that aren't in their place yet, nor refused. */
  private coming = 0;
  /** When OK was pressed and held back, or null when it isn't. */
  private since: number | null = null;

  /** `arrived` is called once all that OK was held back for is in. */
  constructor(private arrived: () => void) {}

  /** An answer asked for: OK is held back for it, until it is put in its place (`settle`) or refused (`refuse`). */
  async wait<T>(answer: Promise<T>): Promise<T> {
    this.coming++;
    try { return await answer; } catch (err) { this.coming--; throw err; }
  }

  /** An answer that was no use (what was pasted or typed can't be read): OK is no longer held back, as the window says why. */
  refuse(): void {
    this.coming--;
    this.callOff();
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
    // (counted until now: of two that come in together, the first isn't the last)
    this.coming--;
    put();
    if (!held || this.coming) return;
    this.since = null;
    this.arrived();
  }

  /** OK is no longer held back (work in the window went on). True when it was. */
  callOff(): boolean {
    const was = this.since !== null;
    this.since = null;
    return was;
  }
}

/**
 * Call `edited` when the window is worked on: typed in (a field that keeps its typing to itself too), a choice changed,
 * something pasted, dragged or picked from a menu over it, or a button pressed other than OK and Cancel.
 */
export function onWindowEdit(form: HTMLElement, edited: () => void): void {
  // (a menu stands beside the form in the dialog, not in it)
  const all = form.closest('dialog') ?? form;
  for (const kind of ['input', 'change', 'paste', 'drop']) all.addEventListener(kind, edited, true);
  all.addEventListener('click', (e) => {
    const b = (e.target as Element | null)?.closest?.('button');
    if (b && !(b.form && b.type === 'submit') && b.dataset.act !== 'cancel') edited();
  }, true);
}

/** What the window says while OK, named `ok`, is held back. */
export const waitingText = (ok: string): string => `A structure is still being read. Click ${ok} again to go on without it.`;
/** And once the structure is in. */
export const arrivedText = (ok: string): string => `The structure was added. Click ${ok} to go on.`;
