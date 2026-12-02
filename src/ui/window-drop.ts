// Files dropped and clipboards pasted on the window: what the window's own listeners do with them,
// once the parts of the page that take drops and pastes themselves have had theirs.

/** Drops whose files a part of the page took (the SI Project's report boxes, manuscript and attachments). */
const taken = new WeakSet<Event>();

/**
 * A drop zone that used the files of this drop says so, so the window doesn't open or place them
 * as well. (Not `preventDefault()` alone: many parts of the page cancel every drop on them, files
 * or not, and the window must still take those files.)
 */
export function markFilesTaken(e: Event): void {
  taken.add(e);
}

/** Did a drop zone take this drop's files? */
export const filesTaken = (e: Event): boolean => taken.has(e);

/** Files that open in a tab of their own, whatever is in them (never placed as a picture). */
const OPENS_AS_FILE = /\.(cdxml|cdx|cds|mol|mdl|rxn|mrv|ket|cml|json|pptx|xlsx|xlsm|xls|ods|docx|csv|tsv|txt|sdf?)$/i;

/** Could this file be placed as a picture (going by its name; its bytes decide after)? */
export const mayBePicture = (name: string): boolean => !OPENS_AS_FILE.test(name);

/**
 * Whether a file dropped from a place on disk opens by that place, unread here, as File ▸ Open opens
 * it: a file that opens in a tab whatever is in it, or one opened only by where it is (`byPath`: an
 * SI project file). Anything else is read first, as it may be a picture to place.
 */
export const dropOpensByPath = (name: string, path: string | undefined, byPath: boolean): boolean => !!path && (!mayBePicture(name) || byPath);

/**
 * Why a dropped file could not be opened, in a few words: the desktop app's message without its own
 * "Could not read <path>: " and with the path itself as "it" (the file's name is said once, by
 * `dropFailureMessage`).
 */
export function dropFailureReason(err: unknown, path?: string): string {
  let why = (err instanceof Error ? err.message : String(err)).trim();
  if (path) {
    const own = `Could not read ${path}: `;
    if (why.startsWith(own)) why = why.slice(own.length);
    else if (why.startsWith(path + ' ')) why = 'it' + why.slice(path.length);
  }
  return why.endsWith('.') ? why.slice(0, -1) : why;
}

/** One message for all the files of a drop that could not be opened (none when there are none). */
export function dropFailureMessage(failed: { name: string; why: string }[]): string | null {
  if (!failed.length) return null;
  if (failed.length === 1) return `Could not open ${failed[0].name}: ${failed[0].why}.`;
  return `Could not open ${failed.length} of the dropped files: ${failed.map((f) => `${f.name} (${f.why})`).join('; ')}.`;
}

/** Read the files of a drop, each whole: those read, and those that couldn't be, with why (one bad file never loses the others). */
export async function readDropped(files: File[]): Promise<{ got: { name: string; bytes: Uint8Array }[]; failed: { name: string; why: string }[] }> {
  const got: { name: string; bytes: Uint8Array }[] = [];
  const failed: { name: string; why: string }[] = [];
  for (const f of files) {
    try { got.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }); }
    catch (err) { failed.push({ name: f.name, why: dropFailureReason(err) }); }
  }
  return { got, failed };
}

/** What shows where a file is dropped. */
export type DropPlace = 'sheet' | 'document' | 'si' | 'drawing';

/**
 * What the window does with one dropped file: a crystal structure goes to the crystal window, a
 * picture on the drawing, slide or page (not in a cell yet, and not on the drawing hidden behind
 * the SI Project), anything else opens in a tab.
 */
export function fileDropAction(name: string, picture: boolean, where: DropPlace): 'crystal' | 'open' | 'picture' | 'doc-picture' | 'no-cell-picture' | 'not-in-si' {
  if (/\.cif$/i.test(name) && where !== 'sheet' && where !== 'document') return where === 'si' ? 'not-in-si' : 'crystal';
  if (!picture) return 'open';
  if (where === 'sheet') return 'no-cell-picture';
  if (where === 'document') return 'doc-picture';
  if (where === 'si') return 'not-in-si';
  return 'picture';
}

/**
 * Who a paste on the window is for: nobody when it went into a text box or a window, or a part
 * of the page (the SI Project's boxes) pasted it already, or the SI Project is showing (it pastes
 * for itself, never into the drawing behind it); else the spreadsheet, the document or the drawing.
 */
export function pasteTarget(o: { typing: boolean; inDialog: boolean; taken: boolean; si: boolean; sheet: boolean; document: boolean }): 'none' | 'sheet' | 'document' | 'drawing' {
  if (o.typing || o.inDialog || o.taken || o.si) return 'none';
  return o.sheet ? 'sheet' : o.document ? 'document' : 'drawing';
}
