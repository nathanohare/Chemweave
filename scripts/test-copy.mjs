// Runs a separate copy of the Windows app in the background for testing: scripts click, type and
// take screenshots in the real app (WebView2, the Rust side) while the person goes on using the
// computer, and their own Chemweave, without the mouse, keyboard or clipboard.
//
//   node scripts/test-copy.mjs start <Chemweave .exe> [file to open]   start it (a portable or installed .exe)
//   node scripts/test-copy.mjs run <script.mjs> [arguments]            run a test script against it
//   node scripts/test-copy.mjs shot <picture.png>                      take a screenshot
//   node scripts/test-copy.mjs status                                  whether it is running
//   node scripts/test-copy.mjs stop                                    close it
//
// A test script exports a default function: export default async ({ page, shots, step, args }) => {},
// where page is Playwright's page and shots the folder for pictures (scripts/test-copy/ has examples).
//
// How it stays apart. The .exe is copied to "Chemweave Test Copy" in your user folder (or the
// folder in CHEMWEAVE_TEST_DIR), made new at each start, with a "Chemweave Data" folder for its settings, a
// WebView2 folder of its own, and CHEMWEAVE_TEST_COPY=1, which makes the app keep to itself
// (src-tauri/src/test_copy.rs says what that covers). An app built before that switch is refused.
//
// The way in is WebView2's debugging connection, asked for by the variables this script sets for
// the one program it starts; the app itself never turns it on. While the test copy runs, any
// program on this computer can control that copy through the connection, so stop it when done. It
// listens on this computer only (checked at each start) on a port the system picks.
//
// Not covered: Windows' own windows (Open, Save, Print) open on the person's screen, so scripts
// must not call them; the clipboard and printers are refused.

import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isMain } from './is-main.mjs';

export const SWITCH = 'CHEMWEAVE_TEST_COPY';
const MARK = 'test-copy.json';
const START_WAIT = 60000;

/** Settings that keep first-start offers, tips and the update check out of the way. */
export const SETTINGS = { welcomed: true, updateCheck: false, fileTypesOffered: true, wordObjectsOffered: true };

/** WebView2's arguments: the debugging connection, and drawing at full speed when other windows cover the app. */
export const BROWSER_ARGS = [
  '--remote-debugging-port=0',
  '--remote-debugging-address=127.0.0.1',
  '--disable-features=CalculateNativeWinOcclusion',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
];

/** The places in a test copy's folder. */
export const places = (dir) => ({
  mark: join(dir, MARK),
  exe: join(dir, 'app', 'Chemweave.exe'),
  data: join(dir, 'app', 'Chemweave Data'),
  webview: join(dir, 'webview'),
  port: join(dir, 'webview', 'EBWebView', 'DevToolsActivePort'),
  shots: join(dir, 'shots'),
});

/** The environment the app is started with. */
export const environment = (dir, env = process.env) => ({
  ...env,
  [SWITCH]: '1',
  WEBVIEW2_USER_DATA_FOLDER: places(dir).webview,
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: BROWSER_ARGS.join(' '),
});

/** Whether an app was built with the switch (an older one would join the person's running copy). */
export const knowsSwitch = (bytes) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).includes(SWITCH);

/** Whether a folder may be emptied for a test copy: not there yet, empty, or one made by this script. */
export const ours = (dir) => !existsSync(dir) || readdirSync(dir).length === 0 || existsSync(places(dir).mark);

/** The port in WebView2's DevToolsActivePort file (its first line), or null. */
export function portIn(text) {
  const n = Number(/^\d+(?=\r?\n)/.exec(text)?.[0]);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : null;
}

/** The addresses `port` is listened on, from `netstat -ano -p TCP` and TCPv6 output (any language of Windows). */
export function listeningOn(netstat, port) {
  const out = [];
  for (const line of netstat.split(/\r?\n/)) {
    const [proto, local, remote] = line.trim().split(/\s+/);
    // (a listening socket's other end is 0.0.0.0:0 or [::]:0)
    if (proto !== 'TCP' || !/^(0\.0\.0\.0|\[::\]):0$/.test(remote ?? '')) continue;
    const at = local.lastIndexOf(':');
    if (local.slice(at + 1) === String(port)) out.push(local.slice(0, at));
  }
  return out;
}

/** Whether a key press is a clipboard shortcut, which Chromium would carry out on the real clipboard. */
export function usesClipboard(keys) {
  const parts = keys.toLowerCase().split('+');
  const key = parts.pop();
  const ctrl = parts.some((p) => ['control', 'controlleft', 'controlright', 'controlormeta', 'meta'].includes(p));
  const shift = parts.some((p) => p.startsWith('shift'));
  return (ctrl && ['c', 'x', 'v', 'keyc', 'keyx', 'keyv', 'insert'].includes(key)) || (shift && ['insert', 'delete'].includes(key));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// (not in AppData: Windows gives programs started from a packaged app, such as Claude's, an AppData of their own)
const folder = () => resolve(process.env.CHEMWEAVE_TEST_DIR || join(homedir(), 'Chemweave Test Copy'));

function powershell(command) {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { encoding: 'utf8', windowsHide: true });
  return (r.stdout ?? '').trim();
}

/** The test copy that is running, { pid, port }, or null. A process with its number but another program's path is not it. */
function running(dir) {
  const p = places(dir);
  let state;
  try { state = JSON.parse(readFileSync(p.mark, 'utf8')); } catch { return null; }
  if (!Number.isInteger(state.pid)) return null;
  const path = powershell(`(Get-Process -Id ${state.pid} -ErrorAction SilentlyContinue).Path`);
  return path.toLowerCase() === p.exe.toLowerCase() ? state : null;
}

async function start(dir, exe, file) {
  if (process.platform !== 'win32') throw new Error('The test copy runs on Windows only (the Linux and Mac apps have no WebView2).');
  if (!exe || !existsSync(exe)) throw new Error('Give the Chemweave .exe to start a copy of.');
  if (file && !existsSync(file)) throw new Error(`${file} is not there.`);
  if (!knowsSwitch(readFileSync(exe))) throw new Error('This Chemweave was built before test copies: it could join a Chemweave that is open. Use a newer build.');
  if (running(dir)) throw new Error('A test copy is running already; stop it first.');
  if (!ours(dir)) throw new Error(`${dir} holds other files, so it isn't used for the test copy.`);
  const p = places(dir);
  mkdirSync(dir, { recursive: true });
  writeFileSync(p.mark, '{}');
  for (const d of ['app', 'webview']) rmSync(join(dir, d), { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  mkdirSync(p.data, { recursive: true });
  mkdirSync(p.shots, { recursive: true });
  copyFileSync(exe, p.exe);
  // (a build made on Linux with MinGW keeps WebView2's loader beside the app; the releases hold it inside)
  const loader = join(dirname(exe), 'WebView2Loader.dll');
  if (existsSync(loader)) copyFileSync(loader, join(dirname(p.exe), 'WebView2Loader.dll'));
  writeFileSync(join(p.data, 'settings.json'), JSON.stringify(SETTINGS));
  const app = spawn(p.exe, file ? [resolve(file)] : [], { cwd: dir, env: environment(dir), detached: true, stdio: 'ignore' });
  await new Promise((ok, no) => { app.once('spawn', ok); app.once('error', no); });
  app.unref();
  writeFileSync(p.mark, JSON.stringify({ pid: app.pid }));
  try {
    let port = null;
    for (const end = Date.now() + START_WAIT; !port && Date.now() < end; await sleep(200)) {
      if (app.exitCode !== null) throw new Error(`The app closed as it started (code ${app.exitCode}).`);
      try { port = portIn(readFileSync(p.port, 'utf8')); } catch { /* not yet */ }
    }
    if (!port) throw new Error('WebView2 did not open the debugging connection.');
    const heard = listeningOn(['TCP', 'TCPv6'].map((v) => spawnSync('netstat', ['-ano', '-p', v], { encoding: 'utf8', windowsHide: true }).stdout).join('\n'), port);
    if (!heard.length || heard.some((a) => a !== '127.0.0.1' && a !== '[::1]')) throw new Error(`The debugging connection is not on this computer only (${heard.join(', ') || 'not found'}).`);
    writeFileSync(p.mark, JSON.stringify({ pid: app.pid, port }));
    await use(dir, async () => {});
    return { pid: app.pid, port, listening: heard };
  } catch (e) {
    stop(dir);
    throw e;
  }
}

function stop(dir) {
  const state = running(dir);
  if (!state) return false;
  spawnSync('taskkill', ['/PID', String(state.pid), '/T', '/F'], { windowsHide: true });
  writeFileSync(places(dir).mark, '{}');
  return true;
}

/** Keeps a script off the real clipboard: the page's clipboard is a stand-in, and the shortcuts are refused. */
export async function guardClipboard(page) {
  const kb = page.keyboard, press = kb.press.bind(kb), down = kb.down.bind(kb), up = kb.up.bind(kb);
  const held = new Set();
  const check = (keys) => { if (usesClipboard([...held, keys].join('+'))) throw new Error(`${keys} would use the real clipboard.`); };
  kb.press = async (keys, o) => { check(keys); return press(keys, o); };
  kb.down = async (key) => { check(key); held.add(key); return down(key); };
  kb.up = async (key) => { held.delete(key); return up(key); };
  await page.evaluate(() => {
    if (window.__testClipboard) return;
    let text = '';
    window.__testClipboard = true;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (t) => { text = String(t); }, readText: async () => text,
      write: async () => {}, read: async () => [],
    } });
    const run = document.execCommand.bind(document);
    document.execCommand = (cmd, ...rest) => (/^(copy|cut|paste)$/i.test(cmd) ? false : run(cmd, ...rest));
  });
}

/** Connect to the running test copy, wait until it is ready, and hand its page to `fn`. */
async function use(dir, fn) {
  const state = running(dir);
  if (!state?.port) throw new Error('No test copy is running; start one first.');
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${state.port}`);
  try {
    let page;
    for (const end = Date.now() + START_WAIT; !page && Date.now() < end; await sleep(200)) page = browser.contexts()[0]?.pages().find((x) => /tauri\.localhost/.test(x.url()));
    if (!page) throw new Error('The app has no page to test.');
    await page.waitForFunction(() => window.__app?.chem?.ready || window.__app?.chem?.error, null, { timeout: START_WAIT });
    await guardClipboard(page);
    return await fn(page, state);
  } finally {
    // (only lets go of the connection: the app goes on)
    await browser.close();
  }
}

async function main([command, ...rest]) {
  const dir = folder();
  const { shots } = places(dir);
  switch (command) {
    case 'start': { const r = await start(dir, rest[0], rest[1]); console.log(`Started (process ${r.pid}), listening on ${r.listening.join(', ')} port ${r.port}.`); break; }
    case 'run': {
      if (!rest[0]) throw new Error('Give the script to run.');
      const script = (await import(pathToFileURL(resolve(rest[0])).href)).default;
      await use(dir, (page, state) => script({ page, pid: state.pid, shots, args: rest.slice(1), step: (m) => console.log(`- ${m}`) }));
      break;
    }
    case 'shot': { const to = rest[0] ? resolve(rest[0]) : join(shots, 'shot.png'); await use(dir, (page) => page.screenshot({ path: to })); console.log(to); break; }
    case 'status': { const s = running(dir); console.log(s ? `Running (process ${s.pid}).` : 'Not running.'); break; }
    case 'stop': console.log(stop(dir) ? 'Stopped.' : 'Not running.'); break;
    default: throw new Error(`Usage: node scripts/${basename(import.meta.url)} start|run|shot|status|stop (see the top of the script)`);
  }
}

if (isMain(import.meta.url)) main(process.argv.slice(2)).catch((e) => { console.error(String(e?.message ?? e)); process.exitCode = 1; });
