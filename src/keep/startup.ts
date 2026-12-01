// The order of things as the app starts: the tabs kept over an update open again first, and only
// then do the safety nets start (the offer of copies left by a run that stopped, the lock files,
// AutoSave). Started together, the offer could come up while the kept tabs were still opening,
// for the same tabs, and the two could open over each other.

/** Something that happens once, which other things wait for. */
export interface Gate<T> {
  /** Resolved with the first value passed to open() (later ones are ignored). */
  readonly opened: Promise<T>;
  open(value: T): void;
}

export function gate<T>(): Gate<T> {
  let open: (value: T) => void = () => {};
  const opened = new Promise<T>((resolve) => { open = resolve; });
  return { opened, open: (v) => open(v) };
}

/**
 * Start the safety nets once the kept tabs are open again (`reopened` gives when they were kept,
 * or null when there were none). A reopening that failed doesn't stop them starting.
 */
export async function startAfterReopen(reopened: Promise<number | null>, start: (restartMade?: number) => Promise<void>): Promise<void> {
  const made = await reopened.catch(() => null);
  await start(made ?? undefined);
}
