/**
 * Saving something other than a tab to a file the person picks: an export, a picture, settings, a list.
 * The file may be open in a tab. On the desktop it is then refused, as Save As refuses it. A browser has
 * emptied the file by the time the app hears which one it is (files.ts saveFileDialog), so there the tab
 * keeps its contents, counts as unsaved, and is asked about once the copy is saved.
 */
import { saveFileDialog, showError, type FileHandle, type FileRef, type FileType } from './files';

/** What the open tabs do about a file saved over. */
export interface OpenFiles {
  /** Whether a tab other than the one being worked in has this file open (desktop app). */
  elsewhere(path: string): boolean;
  /** Take the file from the tabs that have it open (a browser). What it gives is called once the copy is written, or wasn't: it asks about those tabs. */
  take(handle: FileHandle): Promise<() => Promise<void>>;
}
let openFiles: OpenFiles | null = null;
/** Set once, as the app starts. */
export function setOpenFiles(o: OpenFiles | null): void { openFiles = o; }

/**
 * Ask where to save a copy, and write it with `write`. Null when the person cancels, or the file can't be
 * used. `failed`: what is said when the Save window itself fails (an error message otherwise).
 */
export async function saveCopy<T>(suggested: string, type: FileType | FileType[], write: (target: { name: string; ref: FileRef }) => Promise<T>, failed: (e: unknown) => unknown = (e) => showError(String(e))): Promise<T | null> {
  let target: { name: string; ref: FileRef } | null;
  try { target = await saveFileDialog(suggested, type); } catch (e) { await failed(e); return null; }
  if (!target) return null;
  const { ref, name } = target;
  if (ref.kind === 'path' && openFiles?.elsewhere(ref.path)) {
    await showError(`${name} is open in another tab: close it first, or choose another name.`);
    return null;
  }
  const over = ref.kind === 'handle' ? await openFiles?.take(ref.handle) : undefined;
  try { return await write(target); } finally { await over?.(); }
}
