// Closing the app while changes to the library aren't saved: its file can't be read or written (a
// shared folder gone, a full drive, a damaged file), so they are only in memory and go with the app.
// Saving is tried once more, and changes still not saved are asked about, as an unsaved tab's are.

import type { Library } from './library-store';

/** How long closing waits for the library. */
export const LIBRARY_CLOSE_MS = 10_000;

/** Save what is waiting, for `ms` at most: why changes are still not saved, or ''. */
async function stillUnsaved(lib: Pick<Library, 'flush' | 'unsavedWhy'>, ms: number): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<boolean>((r) => { timer = setTimeout(() => r(false), ms); });
  try {
    if (!(await Promise.race([lib.flush().then(() => true), late]))) return 'The place your library is kept in does not answer.';
  } finally { clearTimeout(timer); }
  return lib.unsavedWhy.replace(/([^.])$/, '$1.');
}

/**
 * Whether the app may close as far as the library goes. `choose` asks with these buttons and gives the
 * number of the one pressed (0, staying, when dismissed); `say` shows a message while it is waited for.
 */
export async function libraryMayClose(
  lib: Pick<Library, 'flush' | 'unsavedWhy'>, choose: (title: string, message: string, buttons: string[]) => Promise<number>, say: (message: string) => void, ms = LIBRARY_CLOSE_MS,
): Promise<boolean> {
  // (a save usually takes no time: only one that does is spoken of)
  const slow = setTimeout(() => say('Your library is being saved. Chemweave closes when that is done.'), Math.min(1000, ms / 2));
  const why = await stillUnsaved(lib, ms).finally(() => clearTimeout(slow));
  if (!why) return true;
  return (await choose('Close Chemweave?', `Changes to your library are not saved. ${why} If you close Chemweave now, these changes are lost.`, ['Cancel', 'Close Anyway'])) === 1;
}

/** Before an update is installed: save the library, and stop the update while changes to it can't be saved. */
export async function finishForUpdate(lib: Pick<Library, 'flush' | 'unsavedWhy'>, ms = LIBRARY_CLOSE_MS): Promise<void> {
  const why = await stillUnsaved(lib, ms);
  if (why) throw new Error(`changes to your library are not saved, and the update would lose them. ${why.replace(/\.$/, '')}`);
}
