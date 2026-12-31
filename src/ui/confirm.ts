// A yes-or-no question before something that can't be taken back or may not be safe. The one way to
// ask it: the desktop app's window.confirm gives a promise, not an answer, so a test of what it
// returns is always "yes" (tests/system-questions-lint.test.ts keeps it out of the rest of src).

import { isTauri } from '@tauri-apps/api/core';
import { askChoice } from './ask';
import { SAFE_OBJECT_FILE } from './watch-object-file';

const desktop = (): boolean => isTauri() || (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window);

/**
 * Ask, and wait for the answer: true only when the person picked `ok`. Cancel, Esc, closing the
 * window and a question that couldn't be shown are all no.
 */
export async function askConfirm(message: string, ok = 'OK'): Promise<boolean> {
  if (!desktop()) return window.confirm(message);
  try {
    const { ask } = await import('@tauri-apps/plugin-dialog');
    return await ask(message, { title: 'Chemweave', kind: 'warning', okLabel: ok, cancelLabel: 'Cancel' }) === true;
  } catch (e) {
    console.error('The question could not be shown:', e);
    return false;
  }
}

/**
 * Ask before opening a file that came from someone else's document. In the desktop app Cancel is
 * the button Enter presses (the system's own window has Open there), so a stray key opens nothing. `ok`: the other button's name.
 */
export async function askOpen(title: string, message: string, ok = 'Open'): Promise<boolean> {
  if (!desktop()) return window.confirm(message);
  return await askChoice(title, message, [{ value: 'cancel', label: 'Cancel', focus: true }, { value: 'open', label: ok, careful: true }], 'cancel') === 'open';
}

/** Whether an embedded object's file may open: a document or picture may, anything else only once the person says so. */
export async function mayOpenObject(name: string): Promise<boolean> {
  return SAFE_OBJECT_FILE.test(name)
    || askOpen('Open This Object?', `This object is a file named "${shownPath(name)}". Files like this can run programs on your computer. Open it only if you trust the document's source.`);
}

/**
 * A file's path as a question shows it: characters that show as nothing, turn the text around or
 * start a new line are drawn as \uFFFD, so report\u202Efdp.exe doesn't read as reportexe.pdf.
 */
export function shownPath(path: string): string {
  return path.replace(/[\p{Cc}\p{Cf}\p{DI}\p{Zl}\p{Zp}\u2800]/gu, '\uFFFD');
}
