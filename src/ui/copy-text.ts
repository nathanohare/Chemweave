// Copying text to the clipboard and saying what happened: that it was copied, or that the clipboard
// couldn't be used, never "Copied" when nothing was.

/** What is said (to the person, or to the Assistant) when the clipboard couldn't be used. */
export const CLIPBOARD_REFUSED = 'The clipboard couldn’t be used, so nothing was copied.';

/** Copy text, then say `done`, or that the clipboard couldn't be used; true when it was copied. */
export function copyTextSaying(text: string, done: string, say: (msg: string) => void, clip: Pick<Clipboard, 'writeText'> | undefined = globalThis.navigator?.clipboard): Promise<boolean> {
  if (!clip) { say('Could not use the clipboard.'); return Promise.resolve(false); }
  return clip.writeText(text).then(() => { say(done); return true; }, () => { say('Could not use the clipboard.'); return false; });
}

/** Copy text for the Assistant: `said` when it was copied (the person is told `done`), else CLIPBOARD_REFUSED. */
export async function copiedFor(text: string, done: string, said: string, say: (msg: string) => void, clip?: Pick<Clipboard, 'writeText'>): Promise<string> {
  return (await copyTextSaying(text, done, say, clip ?? globalThis.navigator?.clipboard)) ? said : CLIPBOARD_REFUSED;
}
