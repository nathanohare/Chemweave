// A Document linked to an SI project: whether the project could not be read when it was last asked
// for. In its own small file: the app needs it before Document mode (src/ui/doc-si.ts) is loaded.

/**
 * Update from SI: whether the SI could not be read when it was last asked for (`had`, what is kept of
 * it: a cloud folder offline, a drive not there). That answer is not kept then, so it is read afresh.
 */
export async function siWasUnread(had: { view: Promise<unknown> } | undefined): Promise<boolean> {
  return !!had && !(await had.view.catch(() => null));
}
