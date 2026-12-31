import { KEPT_CLOSE_MS, within } from '../keep/store';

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
