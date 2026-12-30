/**
 * Saving something other than a tab to a file the person picks: an export, a picture, settings, a list.
 * The file may be open in a tab. On the desktop another tab's is refused, as Save As refuses it. A browser has
 * emptied the file by the time the app hears which one it is (files.ts saveFileDialog), so there the tab
 * keeps its contents, counts as unsaved, and is asked about once the copy is saved.
 */
import { saveFileDialog, showError, type FileRef, type FileType } from './files';

/** What the open tabs do about a file saved over. */
export interface OpenFiles {
  /**
   * A file is about to be saved over: null when it can't be, being open in another tab (desktop app). What it
   * gives is called once the copy is written, or wasn't: it marks or asks about the tabs that had the file.
   */
  take(ref: FileRef): Promise<(() => Promise<void>) | null>;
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
  let over: (() => Promise<void>) | null | undefined;
  try { over = await openFiles?.take(target.ref); } catch (e) { await showError(`Could not save ${target.name}: ${e instanceof Error ? e.message : String(e)}`); return null; }
  if (over === null) {
    await showError(`${target.name} is open in another tab: close it first, or choose another name.`);
    return null;
  }
  try { return await write(target); } finally { await over?.(); }
}
