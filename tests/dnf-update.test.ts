// A copy installed from the .rpm, on a system with dnf: the shell downloads and checks the package,
// the app puts its safety nets away, dnf installs it, and the app starts again.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const steps = vi.hoisted(() => [] as string[]);
const shell = vi.hoisted(() => ({ dnf: true, refuse: false }));
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  Channel: class { onmessage: (n: number) => void = () => {}; },
  invoke: async (cmd: string, args?: { target?: string | null }) => {
    if (cmd === 'portable_info') return null;
    if (cmd === 'updates_with_dnf') return shell.dnf;
    if (cmd === 'update_check') { expect(args?.target).toBe(null); return { rid: 1, currentVersion: '1.0.0', version: '1.0.1', rawJson: {} }; }
    if (cmd === 'portable_download_update') { steps.push('download'); return; }
    if (cmd === 'portable_install_update') {
      if (shell.refuse) throw 'the password window was closed';
      steps.push('dnf');
      return;
    }
    throw new Error('unexpected ' + cmd);
  },
}));
vi.mock('@tauri-apps/plugin-updater', () => ({
  Update: class {
    version: string;
    constructor(o: { version: string }) { this.version = o.version; }
    async download() { steps.push('updater download'); }
    async install() { steps.push('updater install'); }
  },
}));
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: async () => { steps.push('relaunch'); } }));

import { findRelease } from '../src/updates';

beforeEach(() => { steps.length = 0; shell.dnf = true; shell.refuse = false; });

describe('updating a copy installed from the .rpm', () => {
  it('has dnf install the package, then starts the new version', async () => {
    await (await findRelease('latest'))!.install(() => {}, async () => { steps.push('closing'); });
    expect(steps).toEqual(['download', 'closing', 'dnf', 'relaunch']);
  });

  it('says why when the password window is closed, and does not start again by itself', async () => {
    shell.refuse = true;
    await expect((await findRelease('latest'))!.install(() => {}, async () => { steps.push('closing'); })).rejects.toBe('the password window was closed');
    expect(steps).toEqual(['download', 'closing']);
  });

  it('every other copy keeps the updater’s own way', async () => {
    shell.dnf = false;
    await (await findRelease('latest'))!.install(() => {}, async () => { steps.push('closing'); });
    expect(steps).toEqual(['updater download', 'closing', 'updater install', 'relaunch']);
  });
});
