// An embedded object opened in its own program (a document's Excel sheet, say): which files open
// without asking, and the watch that brings each save there back into the document.

import { avoidDeviceName, newFilename, safeFilename } from '../si/ids';
import { trimEndChars } from '../text/space-runs';

/**
 * The name an object's file is written under, from its name made safe (`safe`): cut to what every
 * disk holds, 255 bytes, keeping its extension, with no dot or space left at the end of a cut. That
 * is never over Windows' 255 characters either, and shorter than Windows alone would take for a name
 * outside the Latin alphabet, which costs nothing for a temporary copy. Its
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
  const fit = (t: string): string => { const { stem, ext } = newFilename(t); return stem + ext; };
  const name = tidy(fit(avoidDeviceName(tidy(fit(plain)))));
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

/** How many looks for a file that isn't there, or can't be looked at, once its document is gone. */
const LAST_LOOKS = 5;

/** How long one look may take before it is given up and the next begins (a share that went away and came back may never answer the first). */
export const LOOK_LIMIT_MS = 30_000;

/** How long closing a tab waits for a save of its object that is being written, and how often it looks. */
export const BRING_IN_MS = 6000;
const BRING_IN_EVERY_MS = 250;
/** How long a file has been gone, before its tab closes, for closing not to wait for it: a program can delete it a while before the new one takes its name. */
const GONE_MS = 1500;

/** Office and OpenDocument files that are zips. */
export const ZIPPED_OFFICE = /\.(?:(?:doc|xls|ppt)[xm]|od[tsp])$/i;
/** The end-of-file record of a zip, which its program writes last: within its longest comment of the end. */
const ZIP_END = [0x50, 0x4b, 5, 6], ZIP_END_WITHIN = 22 + 0xffff;

/**
 * Whether an Office or OpenDocument file (`name`) is all there: one being written, or left off part of the way,
 * has no end record yet, or only zeros. A file of another kind, or an Office file that is no zip (one with a
 * password), can't be told and is taken as whole.
 */
export function wholeObjectFile(name: string, b: Uint8Array): boolean {
  if (!ZIPPED_OFFICE.test(name)) return true;
  if (b.length < 4 || (b[0] | b[1] | b[2] | b[3]) === 0) return false;
  if (b[0] !== 0x50 || b[1] !== 0x4b) return true;
  const u32 = (i: number) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
  for (let i = b.length - 22, last = Math.max(0, b.length - ZIP_END_WITHIN); i >= last; i--) {
    // (its own, and not that of a workbook inside a document only half written: its comment runs to the end of the file, and
    // the list of files is where it says: PKWARE APPNOTE 4.3.16. One of more than 4 GB says neither place nor length here)
    if (!ZIP_END.every((x, k) => b[i + k] === x) || (b[i + 20] | (b[i + 21] << 8)) !== b.length - i - 22) continue;
    const size = u32(i + 12), at = u32(i + 16);
    if (at === 0xffffffff || size === 0xffffffff || (at + size <= i && (size === 0 || (b[at] === 0x50 && b[at + 1] === 0x4b && b[at + 2] === 1 && b[at + 3] === 2)))) return true;
  }
  return false;
}

/**
 * Whether the last save of an object's file is missing from its document, with saves that can overlap: a slow one that comes in
 * after a later one failed doesn't make that good. `put` is what the watch hands each save to (false or an error: not taken).
 */
export function lastSave(changed: (bytes: Uint8Array) => unknown): { put: (bytes: Uint8Array) => Promise<boolean>; miss: () => void; missed: () => boolean } {
  let missed = false, saves = 0;
  return {
    put: async (bytes) => {
      const mine = ++saves;
      missed = true;
      const taken = (await changed(bytes)) !== false;
      if (mine === saves) missed = !taken;
      return taken;
    },
    miss: () => { missed = true; },
    missed: () => missed,
  };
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
  /** Puts a save in the document; false (or an error) when it couldn't. */
  changed: (bytes: Uint8Array) => unknown;
  alive: () => boolean;
  /** The tab the object is in now, whose closing brings in its last save (bringInObjectSaves). */
  owner?: () => unknown;
  /** Whether what was read is all of the file (its program may stop part of the way through a save). */
  whole?: (bytes: Uint8Array) => boolean;
  /** How long a file must stay the same before closing its tab takes it, where nothing in it says that it is all there (ms; 0 when `whole` can tell). */
  steady?: number;
  /** A save is not in the document: it was still being written when the tab closed, or the document failed to take it. `closing`: the tab waits for this before it closes; `isUnsure`: its file couldn't be read to tell. */
  missed?: (closing: boolean, isUnsure?: boolean) => unknown;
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
  let putting: Promise<boolean> = Promise.resolve(true);
  // (the save the document failed to take: closing tries it once more)
  let failed = '';
  // (since when the looks have found no file)
  let goneSince = 0;
  // (the file was found changed since what the document has)
  let newer = false;
  // (what of the file was read and is not all of it: not read again until it changes; and what closing gave up on)
  let partial = '', gaveUp = '';
  // (closing has said that the last save is missing)
  let told = false;
  const put = (now: string, bytes: Uint8Array, closing = false) => {
    seen = now;
    pending = '';
    failed = '';
    newer = false;
    told = false;
    const not = (said: boolean): boolean => {
      if (seen === now) failed = now;
      if (!closing && !said) void o.missed?.(false);
      return false;
    };
    // (false: the document didn't take it, and has said why)
    putting = (async () => o.changed(bytes))().then((r) => (r === false ? not(true) : true), () => not(false));
  };
  /** What closing the tab does: a save not seen yet is read as soon as the file stops changing. */
  const bringIn = async () => {
    if (!o.alive()) { end(); return; }
    const start = Date.now(), limit = start + BRING_IN_MS;
    let was = '', late = false, since2 = 0;
    // (when the file was found gone, and whether a save not seen yet was there before)
    let goneAt = 0, saving = newer || !!failed;
    const settle = async (): Promise<boolean> => {
      for (;;) { // bounded: by `limit`
        // (an error says nothing of the file: looked at again, and at the end not taken for finished)
        const now = await o.stamp().catch(() => null);
        if (now === null) {
          if (late || Date.now() >= limit) return late;
          await new Promise((r) => { setTimeout(r, BRING_IN_EVERY_MS); });
          continue;
        }
        if (late || (now === seen && now !== failed)) return true;
        if (now) { goneAt = 0; saving = true; } else {
          goneAt ||= Date.now();
          // (a save that was there and went is not in the document; one gone for long before has nothing to wait for, one just gone may be a slow save)
          if (Date.now() - goneAt >= GONE_MS && (saving || (goneSince && start - goneSince >= BRING_IN_MS))) return !saving;
          if (Date.now() >= limit) return !saving;
        }
        // (closing asked again, and the file is as it was left then: no waiting for it a second time)
        if (now && now === gaveUp) return false;
        if (now && now === was && now !== partial && Date.now() - since2 >= (o.steady ?? 0)) {
          const bytes = await o.read();
          if (late) return true;
          // (an empty text file must stay so as long as the looks have it: its editor may be about to write it)
          if (!o.alive()) { end(); return true; }
          if (bytes?.length && !(o.whole?.(bytes) ?? true)) partial = now;
          else if (bytes && (bytes.length || (o.emptyOk && Date.now() - since2 >= EMPTY_LOOKS * (WATCH_EVERY_MS - 500))) && (bytes.length || (o.whole?.(bytes) ?? true))) {
            // (a look under way would hand the same save over again)
            if (now !== seen || now === failed) { look++; since = null; put(now, bytes, true); }
            return true;
          }
        } else if (now !== was) since2 = Date.now();
        was = now;
        if (Date.now() >= limit) { gaveUp = now; return false; }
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
    if (!(await within(putting, LOOK_LIMIT_MS)) || !read) { told = true; await o.missed?.(true); }
  };
  const watch = { owner: o.owner, bringIn };
  watches.add(watch);
  const stop = () => { clearInterval(timer); watches.delete(watch); };
  /** The file's stamp once its document is gone, looked for a few times ('': not there; null: it can't be told). */
  const lastLook = async (): Promise<string | null> => {
    let unread = false;
    for (let n = 1; ; n++) { // bounded: LAST_LOOKS
      // (a drive that doesn't answer can't tell)
      let limit: ReturnType<typeof setTimeout> | undefined;
      const now = await Promise.race([o.stamp().catch(() => null), new Promise<null>((r) => { limit = setTimeout(() => r(null), LOOK_LIMIT_MS); })]);
      clearTimeout(limit);
      unread ||= now === null;
      if (now || n >= LAST_LOOKS) return now || (unread ? null : '');
      await new Promise((r) => { setTimeout(r, WATCH_EVERY_MS); });
    }
  };
  let ended = false;
  const end = () => {
    stop();
    if (ended) return;
    ended = true;
    if (!o.gone) return;
    // (saved in the moment the document closed: that save is nowhere else, so its file is kept, and said)
    // (one that can't be looked at may hold such a save too; one not there for a moment may be a save taking its name)
    void lastLook().then((now) => (!told && (now === null || (seen && now && now !== seen && now !== failed)) ? o.missed?.(true, now === null) : undefined)).catch(() => {}).then(() => o.gone?.());
  };
  const timer = setInterval(() => {
    if (!o.alive()) { end(); return; }
    if (Date.now() > until) { if (!o.gone) stop(); return; }
    if (since !== null && Date.now() - since < LOOK_LIMIT_MS) return;
    since = Date.now();
    const mine = ++look;
    void o.stamp().then(async (now) => {
      if (mine !== look) return;
      if (now) goneSince = 0; else goneSince ||= Date.now();
      if (!now || now === seen) { pending = ''; looks = 0; if (now) newer = false; return; }
      newer = true;
      // wait for one more look at the same stamp: the program may still be writing
      if (now !== pending) { pending = now; looks = 1; return; }
      looks++;
      if (now === partial) return;
      const bytes = await o.read();
      if (mine !== look) return;
      if (!bytes || (!bytes.length && (!o.emptyOk || looks < EMPTY_LOOKS))) return;
      if (!(o.whole?.(bytes) ?? true)) { if (bytes.length) partial = now; return; }
      if (!o.alive()) { end(); return; }
      put(now, bytes);
    }, () => { /* (looked at again at the next look) */ }).finally(() => { if (mine === look) since = null; });
  }, WATCH_EVERY_MS);
  return stop;
}
