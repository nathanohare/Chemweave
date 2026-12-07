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
// For a command that calls an awaited function on an object (a dialog object, a worker client),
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
 * Says how the command ended. It throws when the command paused fewer than `atLeast` times (1
 * unless given: a change that never ran tests nothing), and when `change` itself throws (a failed
 * expect there is the test's, not the command's).
 */
export async function changeWhileAwaiting<R>(
  command: (pause: () => Promise<void>) => Promise<R>,
  change: (n: number) => void | Promise<void>,
  o: { atLeast?: number } = {},
): Promise<{ result?: R; error?: unknown; pauses: number }> {
  let pauses = 0;
  let changeFailed: { e: unknown } | null = null;
  const pause = async () => {
    const n = pauses++;
    // let the command's own code after the call run up to its await first, as a real dialog would
    await Promise.resolve();
    try { await change(n); } catch (e) { changeFailed ??= { e }; throw e; }
  };
  let out: { result?: R; error?: unknown; pauses: number };
  try { out = { result: await command(pause), pauses }; } catch (error) { out = { error, pauses }; }
  if (changeFailed) throw (changeFailed as { e: unknown }).e;
  const atLeast = o.atLeast ?? 1;
  if (out.pauses < atLeast) throw new Error(`the command paused ${out.pauses} time(s), not at least ${atLeast}: the change never ran where the test meant it to`);
  return out;
}

/**
 * Makes `obj[method]` (an async function) run `change` after it is called and before its answer
 * reaches the caller. Returns a function that puts the method back, and a count of the calls. It
 * takes a plain object or a class instance; a module's exports can't be replaced from outside
 * (`import * as dialogs` is read-only), so mock such a module with vi.mock and pass the mock.
 */
export function pausingAt<O extends object, K extends keyof O>(obj: O, method: K, change: (n: number) => void | Promise<void>): { restore: () => void; calls: () => number } {
  const original = obj[method] as unknown as (...a: unknown[]) => unknown;
  if (typeof original !== 'function') throw new Error(`${String(method)} is not a function`);
  const own = Object.prototype.hasOwnProperty.call(obj, method);
  let n = 0;
  const wrapped = async function (this: unknown, ...args: unknown[]) {
    const k = n++;
    const answer = await original.apply(this, args);
    await change(k);
    return answer;
  };
  try { (obj as Record<K, unknown>)[method] = wrapped; } catch { /* checked below */ }
  if (obj[method] !== (wrapped as unknown)) throw new Error(`can't replace ${String(method)}: a module's exports are read-only; mock the module with vi.mock and pass the mock`);
  return {
    restore: () => { if (own) (obj as Record<K, unknown>)[method] = original; else delete (obj as Record<K, unknown>)[method]; },
    calls: () => n,
  };
}
