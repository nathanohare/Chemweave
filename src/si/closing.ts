import { ANSWER_MS, KEPT_CLOSE_MS, within } from '../keep/store';

/** A project whose file, or its drive, is being asked for something: since when. */
export interface Busy { busySince?: number }

/** `work`, on a project file's drive (nothing a person is asked meanwhile), so that what waits behind it can tell a drive that has stopped answering; `slow` is called once if it goes on too long. */
export async function onDrive<T>(st: Busy, work: Promise<T>, slow?: () => void): Promise<T> {
  const since = st.busySince = Date.now();
  const timer = slow && setTimeout(slow, ANSWER_MS);
  try { return await work; } finally { clearTimeout(timer); if (st.busySince === since) delete st.busySince; }
}

/** Whether the project's drive has not answered for so long that nothing should wait behind it. */
export const isStuck = (st: Busy | undefined): boolean => st?.busySince !== undefined && Date.now() - st.busySince >= ANSWER_MS;

/** Wait for `p`, or until `stuck` says what it waits for has stopped answering: null then. */
export async function unlessStuck<T>(p: Promise<T>, stuck: () => boolean): Promise<T | null> {
  let timer: ReturnType<typeof setInterval> | undefined;
  const late = new Promise<null>((r) => { if (stuck()) r(null); else timer = setInterval(() => { if (stuck()) r(null); }, 1000); });
  try { return await Promise.race([p, late]); } finally { clearInterval(timer); }
}

/** Said of a project whose save hasn't ended. */
export const siSlowNote = (name: string): string => `${name} is still being saved. If its drive has stopped answering, your changes are safe in Chemweave’s own copy of the project, which is offered when Chemweave next starts.`;

/**
 * Closing with SI projects open: what was typed in each is written to its folder first, but a folder on
 * a drive that has stopped answering never says it is. The names of the projects not written within
 * `ms` (one whose writing failed is over: the project says so itself).
 */
export async function stillSaving(projects: { name: string; done: Promise<unknown> }[], ms = KEPT_CLOSE_MS): Promise<string[]> {
  const left = new Set(projects);
  await within(Promise.all(projects.map((p) => p.done.then(() => {}, () => {}).then(() => { left.delete(p); }))), ms);
  return [...left].map((p) => p.name);
}

/** Whether the app may close: at once, or once closing without the changes to the projects in `late` is agreed to. */
export async function siMayClose(late: string[], choose: (title: string, message: string, buttons: string[]) => Promise<number>): Promise<boolean> {
  if (!late.length) return true;
  const one = late.length === 1;
  return (await choose('Close Chemweave?', `${late.join(', ')} ${one ? 'is' : 'are'} still being saved, and the place ${one ? 'it is' : 'they are'} kept in does not answer. If you close Chemweave now, the latest changes to ${one ? 'it' : 'them'} may be lost.`, ['Cancel', 'Close Anyway'])) === 1;
}
