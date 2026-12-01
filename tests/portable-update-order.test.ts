// The portable Windows app updates itself in place: it downloads and checks the new app first,
// with the progress showing, and only then puts its safety nets away (closing) and swaps the new
// app in. A download that fails (offline, say) leaves the app working as it was: nothing was put
// away, so nothing restarts.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const steps = vi.hoisted(() => [] as string[]);
const fail = vi.hoisted(() => ({ download: false }));
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  Channel: class { onmessage: (n: number) => void = () => {}; },
  invoke: async (cmd: string, args?: { onProgress?: { onmessage(n: number): void } }) => {
    if (cmd === 'portable_info') return { folder: 'X:/Chemweave', writable: true, updatesInPlace: true };
    if (cmd === 'update_check') return { rid: 1, currentVersion: '1.0.0', version: '1.0.1', rawJson: {} };
    if (cmd === 'portable_download_update') {
      if (fail.download) throw new Error('offline');
      args?.onProgress?.onmessage(0.5);
      steps.push('download');
      return;
    }
    if (cmd === 'portable_install_update') { steps.push('swap'); return; }
    if (cmd === 'portable_forget_download') { steps.push('forget'); return; }
    throw new Error('unexpected ' + cmd);
  },
}));
vi.mock('@tauri-apps/plugin-updater', () => ({
  Update: class {
    version: string;
    constructor(o: { version: string }) { this.version = o.version; }
    async download() { throw new Error('the installed app’s updater is not used here'); }
  },
}));

import { findRelease } from '../src/updates';

beforeEach(() => { steps.length = 0; fail.download = false; });

describe('updating the portable Windows app in place', () => {
  it('downloads and checks first, then puts the safety nets away, then swaps the app in', async () => {
    const r = (await findRelease('latest'))!;
    const seen: (number | null)[] = [];
    await r.install((d) => seen.push(d), async () => { steps.push('closing'); });
    expect(steps).toEqual(['download', 'closing', 'swap']);
    expect(seen).toEqual([0.5, 1]);
  });

  it('a download that fails leaves the app as it was (closing never ran)', async () => {
    fail.download = true;
    const r = (await findRelease('latest'))!;
    await expect(r.install(() => {}, async () => { steps.push('closing'); })).rejects.toThrow('offline');
    expect(steps).toEqual([]);
  });
});

describe('an update given up after it was downloaded', () => {
  it('drops the downloaded app from memory when the app could not tidy up (closing threw)', async () => {
    const r = (await findRelease('latest'))!;
    await expect(r.install(() => {}, async () => { steps.push('closing'); throw new Error('could not keep the tabs'); })).rejects.toThrow('could not keep the tabs');
    expect(steps).toEqual(['download', 'closing', 'forget']);
  });
});
