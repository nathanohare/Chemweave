// The release script: which file each platform's updater downloads.

import { describe, it, expect } from 'vitest';
// @ts-expect-error a plain JavaScript script
import { manifest, installers, portableZip, newestTag, withEarlier, waitingFor, systemFeed, releaseBody, signingKeyId } from '../scripts/release.mjs';
import { cleanNotes } from '../src/updates';
import { unzipSync, strFromU8 } from 'fflate';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('releases', () => {
  it('stops when an installer was signed with another key than the app knows', () => {
    const pubkey: string = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).plugins.updater.pubkey;
    // a signature as minisign writes it (jedisct1.github.io/minisign, "Signature format"), by a key with this ID
    const by = (id: string) => Buffer.from(`untrusted comment: x\n${Buffer.concat([Buffer.from('ED'), Buffer.from(id, 'hex'), Buffer.alloc(64)]).toString('base64')}\n`).toString('base64');
    const dir = mkdtempSync(join(tmpdir(), 'signed-'));
    const run = () => spawnSync(process.execPath, ['scripts/release.mjs', 'signed', '0.1.91', dir], { encoding: 'utf8' });
    try {
      expect([run().status, run().stderr.includes('No signatures')]).toEqual([1, true]);
      writeFileSync(join(dir, 'a.msi.sig'), by(signingKeyId(pubkey)));
      expect(run().status).toBe(0);
      writeFileSync(join(dir, 'b.exe.sig'), by('0011223344556677'));
      expect([run().status, /b\.exe\.sig: signed with another key/.test(run().stderr)]).toEqual([1, true]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('tries a key by signing a file, and stops on one the app does not know', () => {
    const dir = mkdtempSync(join(tmpdir(), 'key-'));
    try {
      const made = spawnSync(process.execPath, ['node_modules/@tauri-apps/cli/tauri.js', 'signer', 'generate', '--ci', '-w', join(dir, 'k')], { encoding: 'utf8' });
      expect(made.status, made.stderr).toBe(0);
      const run = (key: string) => spawnSync(process.execPath, ['scripts/release.mjs', 'try-key'], { encoding: 'utf8', env: { ...process.env, TAURI_SIGNING_PRIVATE_KEY: key, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: '' } });
      const other = run(readFileSync(join(dir, 'k'), 'utf8'));
      expect([other.status, /try\.txt\.sig: signed with another key/.test(other.stderr)]).toEqual([1, true]);
      const bad = run('not a key');
      expect([bad.status, /could not sign a file/.test(bad.stderr)]).toEqual([1, true]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);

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

  it('has a line for each kind of Linux package, naming that package', () => {
    const files: { as: string; dir: string; signed?: boolean }[] = installers('0.1.90').linux.files;
    const m = manifest('0.1.90', '', Object.fromEntries(files.map((f) => [f.as, f.dir.toUpperCase()])));
    // (the updater asks for linux-x86_64-<kind of package> before linux-x86_64, and refuses another kind)
    for (const f of files) {
      expect(f.signed, f.dir).toBe(true);
      expect(m.platforms[`linux-x86_64-${f.dir}`], f.dir).toEqual({ signature: f.dir.toUpperCase(), url: `https://github.com/nathanohare/Chemweave/releases/download/v0.1.90/${f.as}` });
    }
    expect(m.platforms['linux-x86_64'].signature).toBe('APPIMAGE');
    expect(Object.keys(systemFeed(m, 'linux', null).platforms)).toHaveLength(4);
  });

  it('gives a copy installed from the Windows .msi the .msi, and the other copies the setup .exe', () => {
    const [setup, msi]: { as: string; signed?: boolean }[] = installers('0.1.90').windows.files;
    const m = manifest('0.1.90', '', { [setup.as]: 'SETUP', [msi.as]: 'MSI' });
    const at = (name: string) => `https://github.com/nathanohare/Chemweave/releases/download/v0.1.90/${name}`;
    expect(msi.signed).toBe(true);
    // (the updater asks for windows-x86_64-msi first; without it, it got the setup .exe, which asks to uninstall that copy)
    expect(m.platforms['windows-x86_64-msi']).toEqual({ signature: 'MSI', url: at('Chemweave_0.1.90_x64.msi') });
    for (const k of ['windows-x86_64', 'windows-x86_64-nsis']) expect(m.platforms[k], k).toEqual({ signature: 'SETUP', url: at('Chemweave_0.1.90_x64-setup.exe') });
    expect(systemFeed(m, 'windows', null).platforms['windows-x86_64-msi'].signature).toBe('MSI');
  });

  it('stops when one of a system’s installers came without its signature', () => {
    const dir = mkdtempSync(join(tmpdir(), 'release-'));
    try {
      const [appimage, , rpm] = installers('0.1.91').linux.files;
      writeFileSync(join(dir, 'notes.txt'), 'Notes');
      writeFileSync(join(dir, appimage.as), '');
      writeFileSync(join(dir, `${appimage.as}.sig`), 'LINUX');
      writeFileSync(join(dir, rpm.as), '');
      const portable = installers('0.1.91').windows.portable.update;
      writeFileSync(join(dir, portable), '');
      const msi = installers('0.1.91').windows.files[1].as;
      writeFileSync(join(dir, msi), '');
      const run = spawnSync(process.execPath, ['scripts/release.mjs', 'manifest', '0.1.91', join(dir, 'notes.txt'), dir], { encoding: 'utf8' });
      expect(run.status).toBe(1);
      expect(run.stderr).toContain(rpm.as);
      expect(run.stderr).toContain(portable);
      expect(run.stderr).toContain(msi);
    } finally { rmSync(dir, { recursive: true, force: true }); }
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
    expect(waitingFor(both, ['windows', 'macos', 'linux'])).toEqual(['linux']);
    expect(waitingFor(both, ['windows'])).toEqual([]);
    // a job run again replaces its own lines, and another version's file is never mixed in
    expect(withEarlier(manifest('0.1.91', '', { [all.windows.files[0].as]: 'AGAIN' }), first).platforms['windows-x86_64'].signature).toBe('AGAIN');
    expect(withEarlier(later, { ...first, version: '0.1.90' })).toBe(later);
    expect(withEarlier(later, null)).toBe(later);
  });

  // Two versions close together: Linux of the newer one is out before the older one's Mac app.
  // Reading one file for every system, a Mac would be offered neither.
  it('offers each system its own newest version, whatever order the builds finish in', () => {
    const mac = (v: string) => manifest(v, '', { [installers(v).macos.files[1].as]: 'MAC' });
    const linux = (v: string) => manifest(v, '', { [installers(v).linux.files[0].as]: 'LINUX' });
    expect(systemFeed(linux('0.1.100'), 'linux', linux('0.1.99')).version).toBe('0.1.100');
    const late = systemFeed(mac('0.1.99'), 'macos', mac('0.1.98'));
    expect(late.version).toBe('0.1.99');
    expect(Object.keys(late.platforms).every((k) => k.startsWith('darwin-'))).toBe(true);
    // an older build that finishes last doesn't take a newer one's place; the same one again does
    expect(systemFeed(mac('0.1.99'), 'macos', mac('0.1.100'))).toBe(null);
    expect(systemFeed(mac('0.1.99'), 'macos', mac('0.1.99'))?.version).toBe('0.1.99');
    expect(systemFeed(linux('0.1.100'), 'macos', null)).toBe(null);
  });

  it('the app reads the files the workflow writes, and the complete version when it can not', () => {
    const rs = readFileSync('src-tauri/src/lib.rs', 'utf8');
    const conf = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
    expect(/const COMPLETE_FEED: &str = "([^"]+)"/.exec(rs)?.[1]).toBe(conf.plugins.updater.endpoints[0]);
    const feeds = [...rs.matchAll(/const LATEST_FEED: &str = "([^"]+)"/g)].map((m) => m[1]);
    expect(feeds).toEqual(['windows', 'macos', 'linux'].map((s) => `https://github.com/nathanohare/Chemweave/releases/download/latest-installers/${s}.json`));
    expect(readFileSync('.github/workflows/desktop-publish.yml', 'utf8')).toContain('gh release upload latest-installers "$RUNNER_TEMP/feed/$SYSTEM.json" --clobber');
  });

  it('leaves the line about installers still to come out of the notes the app shows', () => {
    expect(cleanNotes(releaseBody('### Fixed\n\n- Undo works.', ['macos', 'linux']))).toBe('### Fixed\n- Undo works.');
  });

  it('says on the release which installers are still to come, and nothing once all are there', () => {
    expect(releaseBody('Notes\n', ['macos'])).toMatch(/^Notes\n\nThe installer for macOS will be added here when ready\. .*releases\/latest\)/);
    expect(releaseBody('Notes', ['windows', 'macos', 'linux'])).toContain('The installers for Windows, macOS and Linux will be added');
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
      expect(JSON.parse(readFileSync(at('latest.json'), 'utf8')).waiting).toEqual(['macos']);
      expect(readFileSync(at('body.txt'), 'utf8')).toContain('The installer for macOS');
      const stable = run('complete', '0.1.91', at('latest.json'));
      expect(stable.status).toBe(1);
      expect(stable.stderr).toContain('no installer for macOS');
      // a version from before this list was only ever published complete
      expect(run('complete', '0.1.91', at('before.json')).status).toBe(0);
      expect(run('feed', '0.1.91', 'linux', at('latest.json'), at('none.json'), at('linux.json')).status).toBe(0);
      expect(Object.keys(JSON.parse(readFileSync(at('linux.json'), 'utf8')).platforms)).toEqual(['linux-x86_64', 'linux-x86_64-appimage'].filter((k) => k in JSON.parse(readFileSync(at('latest.json'), 'utf8')).platforms));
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

