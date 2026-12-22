// Closing the app while the library is busy or unsaved: a PDF still being attached, or the library
// being moved to another place, is lost when the app closes under it, and so are changes that can't
// be saved (a shared folder gone, a full drive, a damaged file). It is waited for a while, and what
// isn't over or saved by then is asked about.

import type { Library } from './library-store';

/** How long closing waits for the library. */
export const LIBRARY_CLOSE_MS = 10_000;

type Closing = Pick<Library, 'busy' | 'finish' | 'moving' | 'unsavedWhy'>;

/** Why changes are still not saved once finish() gave `done` (false: its place didn't answer in time), or ''. */
const stillUnsaved = (lib: Closing, done: boolean): string => (done ? lib.unsavedWhy.replace(/([^.])$/, '$1.') : 'The place your library is kept in does not answer.');

/**
 * Whether the app may close as far as the library goes. `choose` asks with these buttons and gives the
 * number of the one pressed (0, staying, when dismissed); `say` shows a message while it is waited for.
 */
export async function libraryMayClose(
  lib: Closing, choose: (title: string, message: string, buttons: string[]) => Promise<number>, say: (message: string) => void, ms = LIBRARY_CLOSE_MS,
): Promise<boolean> {
  if (lib.busy) say(lib.moving ? 'Your library is being moved. Chemweave closes when that is done.' : 'A PDF is being attached in your library. Chemweave closes when that is done.');
  // (a save usually takes no time: only one that does is spoken of)
  const slow = lib.busy ? undefined : setTimeout(() => say('Your library is being saved. Chemweave closes when that is done.'), Math.min(1000, ms / 2));
  const done = await lib.finish(ms).finally(() => clearTimeout(slow));
  let what: string;
  if (lib.busy) what = lib.moving ? 'Your library is still being moved to its new place. If you close Chemweave now, it stays where it was, and a PDF waiting for the move is not attached.' : 'A PDF is still being attached in your library. If you close Chemweave now, it may not be kept.';
  else {
    const why = stillUnsaved(lib, done);
    if (!why) return true;
    what = `Changes to your library are not saved. ${why} If you close Chemweave now, these changes are lost.`;
  }
  return (await choose('Close Chemweave?', what, ['Cancel', 'Close Anyway'])) === 1;
}

/** Before an update is installed: wait for the library, for `ms` at most, and stop the update with what isn't over or saved by then. */
export async function finishForUpdate(lib: Closing, ms = LIBRARY_CLOSE_MS): Promise<void> {
  const done = await lib.finish(ms);
  if (lib.busy) throw new Error(lib.moving ? 'your library is still being moved to its new place' : 'a PDF is still being attached in your library');
  if (!done) throw new Error('your library is still being saved, and the place it is kept in does not answer');
  const why = stillUnsaved(lib, done);
  if (why) throw new Error(`changes to your library are not saved, and the update would lose them. ${why.replace(/\.$/, '')}`);
}
