// A copy installed from the .rpm or .deb: the shell downloads and checks the package, the system's
// package manager installs it, and only then does the app put its safety nets away and start again.
// A closed password window leaves the app as it was.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const steps = vi.hoisted(() => [] as string[]);
const shell = vi.hoisted(() => ({ package: true, refuse: false, stuck: false }));
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  Channel: class { onmessage: (n: number) => void = () => {}; },
  invoke: async (cmd: string, args?: { target?: string | null }) => {
    if (cmd === 'portable_info') return null;
    if (cmd === 'updates_as_package') return shell.package;
    if (cmd === 'update_check') { expect(args?.target).toBe(null); return { rid: 1, currentVersion: '1.0.0', version: '1.0.1', rawJson: {} }; }
    if (cmd === 'portable_download_update') { steps.push('download'); return; }
    if (cmd === 'portable_install_update') {
      if (shell.refuse) throw 'the password window was closed';
      steps.push('package manager');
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
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: async () => { if (shell.stuck) throw new Error('no restart'); steps.push('relaunch'); } }));

import { findRelease, InstalledNotRestarted } from '../src/updates';

beforeEach(() => { steps.length = 0; shell.package = true; shell.refuse = false; shell.stuck = false; });

describe('updating a copy installed from a Linux package', () => {
  it('installs the package first, then closes the tabs and starts the new version', async () => {
    await (await findRelease('latest'))!.install(() => {}, async () => { steps.push('closing'); });
    expect(steps).toEqual(['download', 'package manager', 'closing', 'relaunch']);
  });

  it('says why when the password window is closed, with nothing put away', async () => {
    shell.refuse = true;
    await expect((await findRelease('latest'))!.install(() => {}, async () => { steps.push('closing'); })).rejects.toBe('the password window was closed');
    expect(steps).toEqual(['download']);
  });

  it('says the new version is installed when the app could not close to start it', async () => {
    const stopped = (await findRelease('latest'))!.install(() => {}, async () => { throw new Error('a tab could not be kept'); });
    await expect(stopped).rejects.toThrow(InstalledNotRestarted);
    await expect(stopped).rejects.toThrow(/is installed and starts the next time .*a tab could not be kept/);
    expect(steps).toEqual(['download', 'package manager']);
  });

  it('says the same when the restart itself fails', async () => {
    shell.stuck = true;
    await expect((await findRelease('latest'))!.install(() => {}, async () => { steps.push('closing'); })).rejects.toThrow(InstalledNotRestarted);
    expect(steps).toEqual(['download', 'package manager', 'closing']);
  });

  it('every other copy keeps the updater’s own way', async () => {
    shell.package = false;
    await (await findRelease('latest'))!.install(() => {}, async () => { steps.push('closing'); });
    expect(steps).toEqual(['updater download', 'closing', 'updater install', 'relaunch']);
  });
});
