// A yes-or-no question before something that can't be taken back or isn't sure to be safe. The one
// way to ask it: the desktop app's window.confirm gives a promise, not an answer, so a test of what
// it returns is always "yes" (tests/system-questions-lint.test.ts keeps it out of the rest of src).

import { isTauri } from '@tauri-apps/api/core';

/**
 * Ask, and wait for the answer: true only when the person picked `ok`. Cancel, Esc, closing the
 * window and a question that couldn't be shown are all no.
 */
export async function askConfirm(message: string, ok = 'OK'): Promise<boolean> {
  if (isTauri() || (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window)) {
    try {
      const { ask } = await import('@tauri-apps/plugin-dialog');
      return await ask(message, { title: 'Chemweave', kind: 'warning', okLabel: ok, cancelLabel: 'Cancel' }) === true;
    } catch (e) {
      console.error('The question could not be shown:', e);
      return false;
    }
  }
  return window.confirm(message);
}
