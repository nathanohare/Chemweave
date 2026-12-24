// The release script: which file each platform's updater downloads.

import { describe, it, expect } from 'vitest';
// @ts-expect-error a plain JavaScript script
import { manifest, installers, portableZip, newestTag, withEarlier, missingSystems, releaseBody } from '../scripts/release.mjs';
import { unzipSync, strFromU8 } from 'fflate';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('releases', () => {
  it('names every platform the updater asks for, with its signed installer', () => {
    const all = installers('0.1.90');
    const sigs = {
      [all.windows.files[0].as]: 'WIN',
      [all.macos.files[1].as]: 'MAC',
      [all.linux.files[0].as]: 'LINUX',
    };
    const m = manifest('0.1.90', ' Presenter view \n', sigs, new Date('2026-10-14T20:00:00Z'));
    expect(m.notes).toBe('Presenter view');
    expect(m.pub_date).toBe('2026-10-14T20:00:00.000Z');
    expect(m.platforms['windows-x86_64']).toEqual({ signature: 'WIN', url: 'https://github.com/nathanohare/Chemweave/releases/download/v0.1.90/Chemweave_0.1.90_x64-setup.exe' });
    expect(m.platforms['darwin-aarch64'].url).toMatch(/Chemweave_0\.1\.90_universal\.app\.tar\.gz$/);
    expect(m.platforms['darwin-x86_64'].signature).toBe('MAC');
    expect(m.platforms['linux-x86_64'].url).toMatch(/Chemweave_0\.1\.90_amd64\.AppImage$/);
  });

  it('points portable Windows copies at the bare app', () => {
    const all = installers('0.1.92');
    const m = manifest('0.1.92', '', { [all.windows.files[0].as]: 'WIN', [all.windows.portable.update]: 'PORTABLE' });
    expect(m.platforms['windows-x86_64-portable']).toEqual({ signature: 'PORTABLE', url: 'https://github.com/nathanohare/Chemweave/releases/download/v0.1.92/Chemweave_0.1.92_x64-portable.exe' });
    expect(m.platforms['windows-x86_64'].signature).toBe('WIN');
  });

  it('zips the portable app with the folder that keeps its settings', async () => {
    const files = unzipSync(await portableZip(new Uint8Array([77, 90, 1, 2])));
    expect(Object.keys(files).sort()).toEqual(['Chemweave/Chemweave Data/About this folder.txt', 'Chemweave/Chemweave.exe']);
    expect([...files['Chemweave/Chemweave.exe']]).toEqual([77, 90, 1, 2]);
    expect(strFromU8(files['Chemweave/Chemweave Data/About this folder.txt'])).toContain('\r\nChemweave.exe');
  });

  it('puts native ONNX Runtime in the portable zip where the app looks for it', async () => {
    const files = unzipSync(await portableZip(new Uint8Array([77, 90]), { 'onnxruntime.dll': new Uint8Array([1, 2, 3]), 'LICENSE.txt': new Uint8Array([4]) }));
    expect([...files['Chemweave/ort/onnxruntime.dll']]).toEqual([1, 2, 3]);
    expect(files['Chemweave/ort/LICENSE.txt']).toBeTruthy();
    expect(files['Chemweave/Chemweave.exe']).toBeTruthy();
  });

  it('lists only the platforms that were built', () => {
    const all = installers('0.1.91');
    const m = manifest('0.1.91', '', { [all.windows.files[0].as]: 'WIN' });
    expect(Object.keys(m.platforms)).toEqual(['windows-x86_64', 'windows-x86_64-nsis']);
  });

  it('adds a system published later to the ones already there', () => {
    const all = installers('0.1.91');
    const first = manifest('0.1.91', 'Notes', { [all.windows.files[0].as]: 'WIN' }, new Date('2026-10-14T20:00:00Z'));
    const later = manifest('0.1.91', 'Notes', { [all.macos.files[1].as]: 'MAC' }, new Date('2026-10-14T23:00:00Z'));
    const both = withEarlier(later, first);
    expect(both.platforms['windows-x86_64'].signature).toBe('WIN');
    expect(both.platforms['darwin-aarch64'].signature).toBe('MAC');
    expect(both.pub_date).toBe('2026-10-14T20:00:00.000Z');
    expect(missingSystems(both)).toEqual(['Linux']);
    // a job run again replaces its own lines, and another version's file is never mixed in
    expect(withEarlier(manifest('0.1.91', '', { [all.windows.files[0].as]: 'AGAIN' }), first).platforms['windows-x86_64'].signature).toBe('AGAIN');
    expect(withEarlier(later, { ...first, version: '0.1.90' })).toBe(later);
    expect(withEarlier(later, null)).toBe(later);
  });

  it('says on the release which installers are still to come, and nothing once all are there', () => {
    expect(releaseBody('Notes\n', ['macOS'])).toMatch(/^Notes\n\nThe installer for macOS will be added here when ready\. .*earlier version/);
    expect(releaseBody('Notes', ['Windows', 'macOS', 'Linux'])).toContain('The installers for Windows, macOS and Linux will be added');
    expect(releaseBody('Notes', [])).toBe('Notes\n');
  });

  it('writes latest.json with the earlier systems, none for the command line alone, and stops at unsigned installers', () => {
    const dir = mkdtempSync(join(tmpdir(), 'release-'));
    try {
      const at = (n: string) => join(dir, n);
      const run = (...a: string[]) => spawnSync(process.execPath, ['scripts/release.mjs', ...a], { encoding: 'utf8' });
      const make = () => run('manifest', '0.1.91', at('notes.txt'), dir, at('before.json'), at('body.txt'));
      const all = installers('0.1.91');
      writeFileSync(at('notes.txt'), 'Notes');
      writeFileSync(at('chemweave-0.1.91.tgz'), '');
      expect(make().status).toBe(0);
      expect(existsSync(at('latest.json'))).toBe(false);
      expect(readFileSync(at('body.txt'), 'utf8')).toContain('Windows, macOS and Linux');
      writeFileSync(at(all.linux.files[0].as), '');
      expect(make().stderr).toContain('No signed installers to list');
      writeFileSync(at(`${all.linux.files[0].as}.sig`), 'LINUX');
      writeFileSync(at('before.json'), JSON.stringify(manifest('0.1.91', 'Notes', { [all.windows.files[0].as]: 'WIN' })));
      expect(make().status).toBe(0);
      expect(missingSystems(JSON.parse(readFileSync(at('latest.json'), 'utf8')))).toEqual(['macOS']);
      expect(readFileSync(at('body.txt'), 'utf8')).toContain('The installer for macOS');
      const stable = run('complete', '0.1.91', at('latest.json'));
      expect(stable.status).toBe(1);
      expect(stable.stderr).toContain('no installer for macOS');
      expect(run('complete', '0.1.91', at('before.json')).status).toBe(1);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('marks the highest version latest, whichever finished publishing last', () => {
    expect(newestTag(['v0.1.91', 'v0.1.92', 'v0.1.90'])).toBe('v0.1.92');
    expect(newestTag(['v0.1.99', 'v0.1.100'])).toBe('v0.1.100');
    expect(newestTag(['v0.2.0', 'v0.1.150', 'v1.0.0-beta', 'nightly'])).toBe('v0.2.0');
    expect(newestTag([])).toBe(null);
  });

  // F8b item 11: the full undo sweep runs by hand before each release, and never in CI
  it('the release steps run the full undo sweep first, by hand and not in a workflow', () => {
    const dev = readFileSync(new URL('../docs/developers.md', import.meta.url), 'utf8');
    const rel = dev.slice(dev.indexOf('## How releases are made'), dev.indexOf('## Rules for changes'));
    expect(rel).toMatch(/\*\*Before each release\*\*[^\n]*`npm run build`, then `npm run undo-audit`/);
    const flows = readdirSync(new URL('../.github/workflows/', import.meta.url)).map((f) => readFileSync(new URL(`../.github/workflows/${f}`, import.meta.url), 'utf8'));
    // (CI keeps only the quick sweep)
    for (const w of flows) for (const line of w.split('\n').filter((l) => l.includes('undo-audit'))) expect(line).toMatch(/undo-audit -- ci\b/);
  });
});

