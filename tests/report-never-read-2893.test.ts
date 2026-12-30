// A compound's report file on a drive that stopped answering (coordinators #2893): what waits for its reports goes on without
// it, and the file is there once it has been read. Made-up files.
import { describe, expect, it, vi } from 'vitest';
import type { SiFolder } from '../src/si/folder';
import { forgetReports, readReportFile } from '../src/si/report-files';

describe('a report file that is never read', () => {
  it('does not keep the others waiting for good, and is used once it has been read', async () => {
    forgetReports();
    vi.useFakeTimers();
    try {
      let go = (): void => {};
      const folder = {
        where: 'x', entries: async () => ['a.csv', 'b.csv'].map((name) => ({ name, folder: false, size: 30, modified: '1' })),
        readBytes: (path: string) => new Promise<Uint8Array>((done) => { const give = (): void => done(new TextEncoder().encode('m/z,intensity\n100.1,5\n')); if (path.endsWith('a.csv')) go = give; else give(); }),
      } as unknown as SiFolder;
      const all = Promise.all(['a.csv', 'b.csv'].map((n) => readReportFile(folder, 'hrms', n)));
      let ended = false;
      void all.then(() => { ended = true; });
      await vi.advanceTimersByTimeAsync(61_000);
      expect(ended).toBe(true);
      const [a, b] = await all;
      expect([a.readable, b.readable]).toEqual([false, true]);
      expect(a.message).toContain('a.csv could not be opened just now');
      go();
      await vi.advanceTimersByTimeAsync(10);
      folder.readBytes = () => new Promise(() => {});
      expect((await readReportFile(folder, 'hrms', 'a.csv')).readable).toBe(true);
    } finally { vi.useRealTimers(); }
  });
  it('is not waited for a minute each time, and a large one has longer', async () => {
    forgetReports();
    vi.useFakeTimers();
    try {
      const dead = { where: 'dead', entries: () => new Promise(() => {}), readBytes: () => new Promise(() => {}) } as unknown as SiFolder;
      const t0 = Date.now(), all = (async () => { for (const n of ['a.csv', 'b.csv', 'c.csv']) await readReportFile(dead, 'hrms', n); return Date.now() - t0; })();
      await vi.advanceTimersByTimeAsync(400_000);
      expect(await all).toBeLessThan(80_000);
      // (whatever size it gives)
      for (const size of [NaN, Infinity, 1e15, -5]) {
        const odd = { where: `odd ${size}`, entries: async () => [{ name: 'a.csv', folder: false, size, modified: '1' }], readBytes: () => new Promise((done) => { setTimeout(() => done(new TextEncoder().encode('m/z,intensity\n100.1,5\n')), 10_000); }) } as unknown as SiFolder;
        const one = readReportFile(odd, 'hrms', 'a.csv');
        await vi.advanceTimersByTimeAsync(11_000);
        expect((await one).readable, String(size)).toBe(true);
      }
      const slow = { where: 'slow', entries: async () => [{ name: 'a.csv', folder: false, size: 60_000_000, modified: '1' }], readBytes: () => new Promise((done) => { setTimeout(() => done(new TextEncoder().encode('m/z,intensity\n100.1,5\n')), 100_000); }) } as unknown as SiFolder;
      const got = readReportFile(slow, 'hrms', 'a.csv');
      await vi.advanceTimersByTimeAsync(110_000);
      expect((await got).readable).toBe(true);
    } finally { vi.useRealTimers(); }
  });
  it('nor does a folder that never lists its files', async () => {
    vi.useFakeTimers();
    try {
      const folder = { where: 'y', entries: () => new Promise(() => {}), readBytes: async () => null } as unknown as SiFolder;
      let ended = false;
      void readReportFile(folder, 'hrms', 'c.csv').then(() => { ended = true; });
      await vi.advanceTimersByTimeAsync(61_000);
      expect(ended).toBe(true);
    } finally { vi.useRealTimers(); }
  });
});
