// Closing the app while the library is busy: a PDF still being attached, or the library being moved
// to another place, is lost when the app closes under it. It is waited for a while, and one that
// isn't over by then is asked about.

import type { Library } from './library-store';

/** How long closing waits for the library. */
export const LIBRARY_CLOSE_MS = 10_000;

/**
 * Whether the app may close as far as the library goes. `choose` asks with these buttons and gives the
 * number of the one pressed (0, staying, when dismissed); `say` shows a message while it is waited for.
 */
export async function libraryMayClose(
  lib: Pick<Library, 'busy' | 'finish' | 'moving'>, choose: (title: string, message: string, buttons: string[]) => Promise<number>, say: (message: string) => void, ms = LIBRARY_CLOSE_MS,
): Promise<boolean> {
  const busy = lib.busy;
  if (busy) say(lib.moving ? 'Your library is being moved. Chemweave closes when that is done.' : 'A PDF is being attached in your library. Chemweave closes when that is done.');
  if (await lib.finish(ms)) return true;
  // (nothing being moved or attached, only a save its place doesn't answer: that doesn't keep the window open)
  if (!lib.busy) return true;
  const what = lib.moving ? 'Your library is still being moved to its new place. If you close Chemweave now, it stays where it was, and a PDF waiting for the move is not attached.' : 'A PDF is still being attached in your library. If you close Chemweave now, it may not be kept.';
  return (await choose('Close Chemweave?', what, ['Cancel', 'Close Anyway'])) === 1;
}

/** Before an update is installed: wait for the library, for `ms` at most, and stop the update with what isn't over by then. */
export async function finishForUpdate(lib: Pick<Library, 'busy' | 'finish' | 'moving'>, ms = LIBRARY_CLOSE_MS): Promise<void> {
  if (await lib.finish(ms)) return;
  if (!lib.busy) throw new Error('your library is still being saved, and the place it is kept in does not answer');
  throw new Error(lib.moving ? 'your library is still being moved to its new place' : 'a PDF is still being attached in your library');
}
