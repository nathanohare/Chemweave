// An embedded object opened in its own program (a document's Excel sheet, say): which files open
// without asking, and the watch that brings each save there back into the document.

import { avoidDeviceName, fitName, safeFilename } from '../si/ids';
import { trimEndChars } from '../text/space-runs';

/**
 * The name an object's file is written under, from its name made safe (`safe`): cut to Windows'
 * 255 characters, keeping its extension, with no dot or space left at the end of a cut. Its
 * extension is the written name's ("notes.txt." made safe is "notes.txt"), "bin" when it has none.
 * Characters that show nothing or turn the text around are taken out first (control characters,
 * zero-width characters, line and paragraph separators, the direction marks and overrides), so
 * "report\u202Egpj.exe" is written, and asked about, as "reportgpj.exe", not shown as "reportexe.jpg".
 */
export function objectFile(safe: string): { name: string; extension: string } {
  const tidy = (t: string): string => trimEndChars(t, ' .') || 'file';
  // eslint-disable-next-line no-control-regex
  const plain = safe.replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u206f\ufeff]/g, '');
  // (a cut can leave a device name, "con      x" as "con": made safe again)
  const name = tidy(fitName(avoidDeviceName(tidy(fitName(plain)))));
  return { name, extension: /\.([^.\\/]+)$/.exec(name)?.[1] ?? 'bin' };
}

/**
 * An object's file downloaded, where it can't open in its program (a browser): under the name the desktop
 * app writes it under (objectFile), which the message says. `write` saves it.
 */
export async function downloadObjectFile(original: string, write: (name: string, extension: string) => Promise<unknown>): Promise<string> {
  const { name, extension } = objectFile(safeFilename(original));
  await write(name, extension);
  return `${name} was downloaded: in a browser it can't open in its program or bring changes back here (the desktop app does both).`;
}

/**
 * Embedded files that open in a viewer or an Office program, not as a program of their own.
 * Not SVG: a picture of that kind can hold scripts, so it is asked about like a program.
 */
export const SAFE_OBJECT_FILE = /\.(docx?|xlsx?|pptx?|odt|ods|odp|rtf|pdf|txt|csv|cdx|cdxml|mol|sdf|jdx|png|jpe?g|gif|bmp|tiff?|emf|wmf)$/i;

/**
 * Plain text files, which may be saved empty: any other kind of file that reads as empty is still
 * being written (an empty document, sheet or picture is no file at all). Only kinds that
 * SAFE_OBJECT_FILE opens: no other is watched.
 */
export const TEXT_OBJECT_FILE = /\.(txt|csv)$/i;

/**
 * How many looks in a row an empty text file must stay empty, at the same time and size, before
 * it counts as saved empty (about three seconds): an editor that empties the file and then writes
 * it slowly would otherwise empty the object first.
 */
export const EMPTY_LOOKS = 3;

/** How often the file is looked at, and for how long (a working day). */
export const WATCH_EVERY_MS = 1500;
export const WATCH_FOR_MS = 10 * 3600e3;

/** How long one look may take before it is given up and the next begins (a share that went away and came back may never answer the first). */
export const LOOK_LIMIT_MS = 30_000;

/**
 * Look at a file every couple of seconds and hand each save to `changed` once the file has stopped
 * changing (the program may still be writing). The watch ends by itself after a working day, and
 * as soon as `alive` says the document it belongs to is gone (its tab was closed): `gone` is called
 * then, once, even past the working day. Returns what ends it.
 */
export function watchObjectFile(o: {
  stamp: () => Promise<string>;
  read: () => Promise<Uint8Array | null>;
  changed: (bytes: Uint8Array) => void;
  alive: () => boolean;
  /** An empty file is a save too (a text file emptied in its editor). */
  emptyOk?: boolean;
  /** The document is gone: nobody is left to hand the file's changes to (its temporary copy can go). */
  gone?: () => void;
}, seen: string): () => void {
  let pending = '';
  // (how many looks in a row have found the stamp `pending`)
  let looks = 0;
  // (one look at a time: on a network share that has stopped answering, looks would pile up)
  // (each by a number: one given up, answering after all, changes nothing)
  let look = 0;
  let since: number | null = null;
  const until = Date.now() + WATCH_FOR_MS;
  const stop = () => clearInterval(timer);
  let ended = false;
  const end = () => { stop(); if (!ended) { ended = true; o.gone?.(); } };
  const timer = setInterval(() => {
    if (!o.alive()) { end(); return; }
    if (Date.now() > until) { if (!o.gone) stop(); return; }
    if (since !== null && Date.now() - since < LOOK_LIMIT_MS) return;
    since = Date.now();
    const mine = ++look;
    void o.stamp().then(async (now) => {
      if (mine !== look) return;
      if (!now || now === seen) { pending = ''; looks = 0; return; }
      // wait for one more look at the same stamp: the program may still be writing
      if (now !== pending) { pending = now; looks = 1; return; }
      looks++;
      const bytes = await o.read();
      if (mine !== look) return;
      if (!bytes || (!bytes.length && (!o.emptyOk || looks < EMPTY_LOOKS))) return;
      if (!o.alive()) { end(); return; }
      seen = now;
      pending = '';
      o.changed(bytes);
    }, () => { /* (looked at again at the next look) */ }).finally(() => { if (mine === look) since = null; });
  }, WATCH_EVERY_MS);
  return stop;
}
