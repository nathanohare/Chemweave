// @vitest-environment jsdom
//
// Batch 984: a file dropped on the desktop app's window is stamped before it is read, as File ▸ Open
// stamps it, so a change another program writes just after the read is seen at the next save.

import { describe, expect, it, vi } from 'vitest';

const disk = vi.hoisted(() => ({ stamp: null as { modified: number; size: number } | null }));
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string) => { if (cmd === 'file_stamp') return disk.stamp; throw new Error(`no ${cmd} here`); },
}));

describe('Files ▸ a dropped file’s stamp', () => {
  it('is taken before it is read, not after', async () => {
    const { readStamped } = await import('../src/io/files');
    disk.stamp = { modified: 5, size: 3 };
    // another program writes the file while it is read
    const got = await readStamped('/w/a.cdxml', async () => { disk.stamp = { modified: 9, size: 7 }; return new Uint8Array([1, 2, 3]); });
    expect(got.stamp).toEqual({ modified: 5, size: 3 });
    expect([...got.bytes]).toEqual([1, 2, 3]);
  });

  it('is null when it couldn’t be taken before the read (not one taken after), and none without a place on disk', async () => {
    const { readStamped } = await import('../src/io/files');
    disk.stamp = null;
    const got = await readStamped('/w/a.cdxml', async () => { disk.stamp = { modified: 9, size: 7 }; return new Uint8Array(0); });
    expect(got.stamp).toBeNull();
    expect('stamp' in (await readStamped(undefined, async () => new Uint8Array(0)))).toBe(false);
  });
});
