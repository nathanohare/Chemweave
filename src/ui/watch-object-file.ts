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

/** How long closing a tab waits for a save of its object that is being written, and how often it looks. */
export const BRING_IN_MS = 6000;
const BRING_IN_EVERY_MS = 250;

/** The end-of-file record of a zip, which its program writes last: within its longest comment of the end. */
const ZIP_END = [0x50, 0x4b, 5, 6], ZIP_END_WITHIN = 22 + 0xffff;

/**
 * Whether an Office or OpenDocument file (`name`) is all there: one being written, or left off part of the way,
 * has no end record yet, or only zeros. A file of another kind, or an Office file that is no zip (one with a
 * password), can't be told and is taken as whole.
 */
export function wholeObjectFile(name: string, b: Uint8Array): boolean {
  if (!/\.(?:(?:doc|xls|ppt)[xm]|od[tsp])$/i.test(name)) return true;
  if (b.length < 4 || (b[0] | b[1] | b[2] | b[3]) === 0) return false;
  if (b[0] !== 0x50 || b[1] !== 0x4b) return true;
  for (let i = b.length - 22, last = Math.max(0, b.length - ZIP_END_WITHIN); i >= last; i--) if (ZIP_END.every((x, k) => b[i + k] === x)) return true;
  return false;
}

/** The watches going on: the tab each is for, and what brings in a save it hasn't seen yet. */
const watches = new Set<{ owner?: () => unknown; bringIn: () => Promise<void> }>();

/** Bring in what was just saved in the programs that objects of a tab (`owner`; none: any tab) are open in, before it closes. */
export async function bringInObjectSaves(owner?: unknown): Promise<void> {
  await Promise.all([...watches].filter((w) => owner === undefined || w.owner?.() === owner).map((w) => w.bringIn()));
}

/**
 * Look at a file every couple of seconds and hand each save to `changed` once the file has stopped
 * changing (the program may still be writing). The watch ends by itself after a working day, and
 * as soon as `alive` says the document it belongs to is gone (its tab was closed): `gone` is called
 * then, once, even past the working day. Returns what ends it.
 */
export function watchObjectFile(o: {
  stamp: () => Promise<string>;
  read: () => Promise<Uint8Array | null>;
  changed: (bytes: Uint8Array) => unknown;
  alive: () => boolean;
  /** The tab the object is in now, whose closing brings in its last save (bringInObjectSaves). */
  owner?: () => unknown;
  /** Whether what was read is all of the file (its program may stop part of the way through a save). */
  whole?: (bytes: Uint8Array) => boolean;
  /** A save was still being written when the tab closed, and is not in the document. */
  missed?: () => void;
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
  // (a save being put in the document)
  let putting: Promise<unknown> = Promise.resolve();
  const put = (now: string, bytes: Uint8Array) => { seen = now; pending = ''; putting = Promise.resolve(o.changed(bytes)).catch(() => {}); };
  /** What closing the tab does: a save not seen yet is read as soon as the file stops changing. */
  const bringIn = async () => {
    const limit = Date.now() + BRING_IN_MS;
    let was = '', late = false, since2 = 0;
    const settle = async (): Promise<boolean> => {
      for (;;) { // bounded: by `limit`
        const now = await o.stamp();
        if (late || !now || now === seen) return true;
        if (now === was) {
          const bytes = await o.read();
          if (late) return true;
          // (an empty text file must stay so as long as the looks have it: its editor may be about to write it)
          if (bytes && (bytes.length || (o.emptyOk && Date.now() - since2 >= EMPTY_LOOKS * (WATCH_EVERY_MS - 500))) && (o.whole?.(bytes) ?? true)) {
            // (a look under way would hand the same save over again)
            if (now !== seen) { look++; since = null; put(now, bytes); }
            return true;
          }
        } else since2 = Date.now();
        was = now;
        if (Date.now() >= limit) return false;
        await new Promise((r) => { setTimeout(r, BRING_IN_EVERY_MS); });
      }
    };
    const within = async (p: Promise<boolean>, ms: number): Promise<boolean> => {
      let t: ReturnType<typeof setTimeout> | undefined;
      const got = await Promise.race([p.catch(() => false), new Promise<boolean>((r) => { t = setTimeout(() => r(false), ms); })]);
      clearTimeout(t);
      return got;
    };
    const read = await within(settle(), BRING_IN_MS + BRING_IN_EVERY_MS);
    late = true;
    // (its new picture may take a moment, or never come)
    if (!(await within(putting.then(() => true), LOOK_LIMIT_MS)) || !read) o.missed?.();
  };
  const watch = { owner: o.owner, bringIn };
  watches.add(watch);
  const stop = () => { clearInterval(timer); watches.delete(watch); };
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
      if (!bytes || (!bytes.length && (!o.emptyOk || looks < EMPTY_LOOKS)) || !(o.whole?.(bytes) ?? true)) return;
      if (!o.alive()) { end(); return; }
      put(now, bytes);
    }, () => { /* (looked at again at the next look) */ }).finally(() => { if (mine === look) since = null; });
  }, WATCH_EVERY_MS);
  return stop;
}
