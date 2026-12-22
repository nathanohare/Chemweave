// scripts/test-copy.mjs (and scripts/test-copy/): what the test copy of the Windows app is started
// with, and what keeps it apart from the person's own copy, their clipboard and the network. The
// running itself needs Windows: scripts/test-copy/background-check.mjs checks it there.

import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error a plain JavaScript script
import { SWITCH, SETTINGS, BROWSER_ARGS, end, environment, knowsSwitch, listeningOn, mark, ours, places, portIn, realPath } from '../scripts/test-copy.mjs';
// @ts-expect-error a plain JavaScript script
import { changedSince, summarize } from '../scripts/test-copy/background-check.mjs';
import { parseSettings } from '../src/settings';

const inFolder = (fn: (dir: string) => void) => {
  const dir = mkdtempSync(join(tmpdir(), 'test-copy-'));
  try { fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};

describe('starting a test copy', () => {
  it('has no #! line, which Vitest cannot load with the line endings Git gives files on Windows', () => {
    expect(readFileSync('scripts/test-copy.mjs', 'utf8').startsWith('#!')).toBe(false);
  });

  it('has settings and a WebView2 folder of its own, and asks for the connection on this computer only', () => {
    const env = environment('/t', { PATH: 'x' });
    expect(env).toMatchObject({ PATH: 'x', [SWITCH]: '1', WEBVIEW2_USER_DATA_FOLDER: places('/t').webview });
    expect(environment('/t', { CHEM_ILLUSTRATOR_SELFTEST: 'x.json' })).not.toHaveProperty('CHEM_ILLUSTRATOR_SELFTEST');
    expect(env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS).toBe(BROWSER_ARGS.join(' '));
    expect(BROWSER_ARGS).toContain('--remote-debugging-port=0');
    expect(BROWSER_ARGS).toContain('--remote-debugging-address=127.0.0.1');
    // (a browser page must not be let in)
    expect(BROWSER_ARGS.join(' ')).not.toContain('remote-allow-origins');
  });

  it('uses the names the app itself uses', () => {
    const rust = (f: string) => readFileSync(`src-tauri/src/${f}`, 'utf8');
    expect(rust('test_copy.rs')).toContain(`VAR: &str = "${SWITCH}"`);
    expect(places('/t').data.endsWith(/FOLDER: &str = "([^"]+)"/.exec(rust('portable.rs'))![1])).toBe(true);
    const s = parseSettings(JSON.stringify(SETTINGS)) as unknown as Record<string, unknown>;
    for (const [k, v] of Object.entries(SETTINGS)) expect(s[k], k).toBe(v);
  });

  it('compares paths as the system spells them', () => inFolder((dir) => {
    mkdirSync(join(dir, 'a'));
    expect(realPath(join(dir, 'a', '..', 'a'))).toBe(realPath(join(dir, 'a')));
    expect(realPath(join(dir, 'gone'))).not.toBe(realPath(join(dir, 'a')));
  }));

  it('keeps what Tauri turns off in WebView2 turned off', () => {
    const off = BROWSER_ARGS.filter((a: string) => a.startsWith('--disable-features='));
    expect(off).toHaveLength(1);
    for (const f of ['msWebOOUI', 'msPdfOOUI', 'msSmartScreenProtection']) expect(off[0]).toContain(f);
  });

  it('leaves the SI Project working copies of the person alone, and starts no other program', () => {
    const rust = (f: string) => readFileSync(`src-tauri/src/${f}`, 'utf8');
    const roots = rust('si_file.rs').split('fn working_roots(')[1];
    expect(roots.indexOf('test_copy::on()')).toBeGreaterThan(-1);
    expect(roots.indexOf('test_copy::on()')).toBeLessThan(roots.indexOf('app_local_data_dir'));
    // every command that reaches the rest of the computer refuses first
    for (const [file, commands] of Object.entries({
      'clipboard.rs': ['clipboard_write', 'clipboard_read', 'clipboard_formats'], 'print.rs': ['print_page'], 'xtb.rs': ['xtb_version', 'xtb_run'],
      'zotero.rs': ['zotero_post', 'zotero_activate'], 'file_types.rs': ['file_types_set', 'file_types_defaults'], 'ole.rs': ['ole_register', 'ole_refresh', 'ole_object_folder'],
      'open_dialog.rs': ['open_shared_dialog'], 'lib.rs': ['open_inspector', 'portable_download_update', 'portable_install_update'],
    })) for (const c of commands) expect(/^\s*(if )?crate::test_copy::(refuse|on)\(|^\s*(if )?test_copy::(refuse|on)\(/.test(rust(file).split(`fn ${c}(`)[1].split(/\{\r?\n/).slice(1).join('{\n')), c).toBe(true);
  });

  it('changes no files outside its own folder, whatever it opens', () => {
    const rust = (f: string) => readFileSync(`src-tauri/src/${f}`, 'utf8');
    // every command that takes a path from the page and writes, moves or deletes there
    for (const [file, commands] of Object.entries({
      'lib.rs': ['write_text_file', 'write_binary_file'], 'keep.rs': ['write_lock_file', 'remove_lock_file'], 'si_file.rs': ['si_pack'],
      'folders.rs': ['make_folder', 'si_move', 'si_copy_kept_hidden', 'si_remove_lock', 'si_remove_trash'],
    })) for (const c of commands) expect(rust(file).split(`#[tauri::command]`).find((t) => t.includes(`fn ${c}(`)), c).toContain('test_copy::may_change(');
    // the file it is given is opened from there
    expect(places('/t').files.startsWith(join('/t', 'app'))).toBe(true);
  });

  it('says it has stopped only once the app is gone and its port closed', async () => {
    let looks = 0;
    const does = { kill: () => {}, there: () => looks++ < 1, open: () => false, wait: 2000 };
    await end({ pid: 12, port: 34 }, does);
    expect(looks).toBeGreaterThan(1);
    await expect(end({ pid: 12, port: 34 }, { ...does, there: () => true, wait: 0 })).rejects.toThrow('process 12 is still running');
    await expect(end({ pid: 12, port: 34 }, { ...does, open: () => true, wait: 0 })).rejects.toThrow('port 34 is still open');
  });

  it('refuses an app built before the switch', () => {
    expect(knowsSwitch(Buffer.from(`\0\0abc${SWITCH}def`))).toBe(true);
    expect(knowsSwitch(Buffer.from('\0\0abc'))).toBe(false);
  });

  it('never empties a folder that holds other files', () => inFolder((dir) => {
    expect(ours(join(dir, 'none'))).toBe(true);
    expect(ours(dir)).toBe(true);
    writeFileSync(join(dir, 'notes.txt'), 'x');
    expect(ours(dir)).toBe(false);
    // (another program's file of the same name, or a damaged one, doesn't make it one of ours)
    for (const other of ['{}', '{"pid":12}', 'null', 'x']) {
      writeFileSync(places(dir).mark, other);
      expect(ours(dir), other).toBe(false);
    }
    mark(dir, { pid: 12 });
    expect(ours(dir)).toBe(true);
  }));
});

describe('the connection', () => {
  it('reads the port WebView2 writes, once it is written whole', () => {
    expect(portIn('51234\n/devtools/browser/abc')).toBe(51234);
    expect(portIn('51234\r\n/devtools/browser/abc')).toBe(51234);
    for (const t of ['', '512', 'x\n', '0\n', '99999\n']) expect(portIn(t), t).toBeNull();
  });

  it('finds the addresses it is listened on, whatever the language of Windows', () => {
    const out = [
      '  Proto  Local Address          Foreign Address        State           PID',
      '  TCP    127.0.0.1:51234        0.0.0.0:0              ABHÖREN         100',
      '  TCP    127.0.0.1:51234        127.0.0.1:60000        ESTABLISHED     100',
      '  TCP    0.0.0.0:5123           0.0.0.0:0              LISTENING       101',
      '  TCP    [::]:51234             [::]:0                 LISTENING       100',
    ].join('\r\n');
    expect(listeningOn(out, 51234)).toEqual(['127.0.0.1', '[::]']);
    expect(listeningOn(out, 5123)).toEqual(['0.0.0.0']);
    expect(listeningOn(out, 234)).toEqual([]);
  });
});

describe('the background check', () => {
  it('adds up what the watcher saw', () => {
    expect(summarize('0 0 0\r\n0 25 0\r\n1 100 0\r\nnoise\r\n0 0 1\r\n')).toEqual({ looks: 4, keyboard: 1, showed: { least: 0, most: 100 }, minimized: 1 });
    // (a copy whose window was never found was not watched)
    expect(summarize('no window\r\n').looks).toBe(0);
    expect(summarize('')).toEqual({ looks: 0, keyboard: 0, showed: null, minimized: 0 });
  });

  it('finds only files changed since', () => inFolder((dir) => {
    mkdirSync(join(dir, 'Kept'));
    writeFileSync(join(dir, 'old.json'), '');
    utimesSync(join(dir, 'old.json'), 1000, 1000);
    writeFileSync(join(dir, 'Kept', 'new.json'), '');
    expect(changedSince(dir, 2_000_000)).toEqual([join('Kept', 'new.json')]);
    expect(changedSince(join(dir, 'none'), 0)).toEqual([]);
  }));
});
