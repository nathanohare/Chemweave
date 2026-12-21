// scripts/test-copy.mjs (and scripts/test-copy/): what the test copy of the Windows app is started
// with, and what keeps it apart from the person's own copy, their clipboard and the network. The
// running itself needs Windows: scripts/test-copy/background-check.mjs checks it there.

import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error a plain JavaScript script
import { SWITCH, SETTINGS, BROWSER_ARGS, environment, guardClipboard, knowsSwitch, listeningOn, ours, places, portIn, usesClipboard } from '../scripts/test-copy.mjs';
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

  it('refuses an app built before the switch', () => {
    expect(knowsSwitch(Buffer.from(`\0\0abc${SWITCH}def`))).toBe(true);
    expect(knowsSwitch(Buffer.from('\0\0abc'))).toBe(false);
  });

  it('never empties a folder that holds other files', () => inFolder((dir) => {
    expect(ours(join(dir, 'none'))).toBe(true);
    expect(ours(dir)).toBe(true);
    writeFileSync(join(dir, 'notes.txt'), 'x');
    expect(ours(dir)).toBe(false);
    writeFileSync(places(dir).mark, '{}');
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

describe('the clipboard', () => {
  it('knows its shortcuts', () => {
    for (const k of ['Control+C', 'Control+c', 'ControlOrMeta+KeyV', 'Control+Shift+V', 'Shift+Insert', 'Control+Insert', 'Shift+Delete', 'ControlLeft+x']) expect(usesClipboard(k), k).toBe(true);
    for (const k of ['c', 'Control+P', 'Shift+C', 'Delete', 'Control+Z', 'Insert', 'Escape']) expect(usesClipboard(k), k).toBe(false);
  });

  it('refuses them however they are pressed, and lets the rest through', async () => {
    const sent: string[] = [];
    const key = (how: string) => async (k: string) => { sent.push(`${how} ${k}`); };
    const page = { keyboard: { press: key('press'), down: key('down'), up: key('up') }, evaluate: async () => {} };
    await guardClipboard(page);
    await expect(page.keyboard.press('Control+c')).rejects.toThrow('real clipboard');
    await page.keyboard.down('Control');
    await expect(page.keyboard.down('v')).rejects.toThrow('real clipboard');
    await expect(page.keyboard.press('x')).rejects.toThrow('real clipboard');
    await page.keyboard.up('Control');
    await page.keyboard.press('x');
    expect(sent).toEqual(['down Control', 'up Control', 'press x']);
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
