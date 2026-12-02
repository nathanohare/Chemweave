// Library Location (an outside review's follow-up): whether a PDF is in the library's folder is
// asked so that a folder that can't be looked at (a network share gone, a folder it may not read)
// is an error, never "no file", and the move stops rather than leaving that PDF behind. Tauri's
// invoke is stood in for, as the desktop app answers.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const answers = vi.hoisted(() => ({ tauri: false, invoke: async (_cmd: string, _args?: unknown): Promise<unknown> => null }));
vi.mock('@tauri-apps/api/core', async (orig) => ({ ...(await orig<object>()), isTauri: () => answers.tauri, invoke: (cmd: string, args?: unknown) => answers.invoke(cmd, args) }));

import { folderPlace, storePlace } from '../src/library/library-store';
import { memoryStore } from '../src/keep/store';

beforeEach(() => { answers.tauri = false; answers.invoke = async () => null; });

describe('a PDF in a folder that can\'t be looked at is not taken for one not there', () => {
  it('a library folder: the look itself failing throws', async () => {
    answers.tauri = true;
    answers.invoke = async (cmd) => { if (cmd === 'path_found') throw new Error('/share/Library PDFs/r-1.pdf could not be looked at: Permission denied'); return null; };
    await expect(folderPlace('/share').findFile!('r-1.pdf')).rejects.toThrow(/could not be looked at/);
  });
  it('a library folder: not there is null, there is its bytes', async () => {
    answers.tauri = true;
    answers.invoke = async (cmd, args) => (cmd === 'path_found' ? (args as { path: string }).path.endsWith('r-1.pdf') : cmd === 'read_binary_file' ? new Uint8Array([1, 2]).buffer : null);
    expect(await folderPlace('/share').findFile!('r-2.pdf')).toBeNull();
    expect([...(await folderPlace('/share').findFile!('r-1.pdf'))!]).toEqual([1, 2]);
  });
  it('the app\'s own folder: a PDF there that the store can\'t read throws, rather than reading as missing', async () => {
    answers.tauri = true;
    answers.invoke = async (cmd) => (cmd === 'path_found' ? true : null);
    // (the desktop store answers null for a file it can't read)
    const store = { ...memoryStore(), get: async () => null, where: async () => '/data' };
    await expect(storePlace(store).findFile!('r-1.pdf')).rejects.toThrow(/could not be read/);
    answers.invoke = async (cmd) => (cmd === 'path_found' ? false : null);
    expect(await storePlace(store).findFile!('r-1.pdf')).toBeNull();
  });
});
