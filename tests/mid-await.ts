// Change it while it awaits. A command that awaits (a dialog, a file, the chemistry worker) can find
// the world changed when it resumes: the tab switched (the one shared Doc now holds another
// drawing), the target deleted, the sheet edited. Bugs of this kind kept reaching review (#1002
// export across a dialog, #979, #990, #1010). These helpers pause a command at an await the test
// controls, run a change there, and let it finish, so a test can say what the command must do then
// (stop, or finish on what it started with, never write into the wrong drawing).
//
//   const r = await changeWhileAwaiting((pause) => command({ ask: () => pause().then(() => 'OK') }), () => switchTab());
//   expect(r.error).toBeUndefined(); expect(otherDrawing.atoms.size).toBe(before);
//
// For a command that calls an awaited function on an object (a dialog module, a worker client),
// `pausingAt(obj, 'method', change)` makes that method run `change` before it answers.

/** A promise the test settles by hand. */
export function gate<T = void>(): { promise: Promise<T>; open: (v: T) => void; fail: (e: unknown) => void } {
  let open!: (v: T) => void, fail!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { open = res; fail = rej; });
  return { promise, open, fail };
}

/**
 * Runs `command`, which calls `pause()` where it would await (a dialog's answer, a file, the
 * worker); at each pause `change` runs (with the pause's number, from 0), then the command goes on.
 * Says how it ended, and how many times it paused (0 means the change never ran: the test is wrong).
 */
export async function changeWhileAwaiting<R>(
  command: (pause: () => Promise<void>) => Promise<R>,
  change: (n: number) => void | Promise<void>,
): Promise<{ result?: R; error?: unknown; pauses: number }> {
  let pauses = 0;
  const pause = async () => {
    const n = pauses++;
    // let the command's own code after the call run up to its await first, as a real dialog would
    await Promise.resolve();
    await change(n);
  };
  try { return { result: await command(pause), pauses }; } catch (error) { return { error, pauses }; }
}

/**
 * Makes `obj[method]` (an async function) run `change` after it is called and before its answer
 * reaches the caller. Returns a function that puts the method back, and a count of the calls.
 */
export function pausingAt<O extends object, K extends keyof O>(obj: O, method: K, change: (n: number) => void | Promise<void>): { restore: () => void; calls: () => number } {
  const original = obj[method] as unknown as (...a: unknown[]) => unknown;
  if (typeof original !== 'function') throw new Error(`${String(method)} is not a function`);
  let n = 0;
  (obj as Record<K, unknown>)[method] = async function (this: unknown, ...args: unknown[]) {
    const answer = await original.apply(this, args);
    await change(n++);
    return answer;
  };
  return { restore: () => { (obj as Record<K, unknown>)[method] = original; }, calls: () => n };
}
