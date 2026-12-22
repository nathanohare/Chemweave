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
// The clipboard, printers, Windows' own windows (Open, Save, message boxes), full screen, other
// windows and other programs are off in a test copy, so what needs them can't be tested this way.
// Inside the page the clipboard is a stand-in (src-tauri/src/test_copy.js).

import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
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
  // (the first three are the ones Tauri turns off itself: of two such lists only one counts)
  '--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
];

/** The places in a test copy's folder. */
export const places = (dir) => ({
  mark: join(dir, MARK),
  exe: join(dir, 'app', 'Chemweave.exe'),
  data: join(dir, 'app', 'Chemweave Data'),
  webview: join(dir, 'webview'),
  // (WebView2 keeps its files in an EBWebView folder inside the one it is given)
  ports: [join(dir, 'webview', 'EBWebView', 'DevToolsActivePort'), join(dir, 'webview', 'DevToolsActivePort')],
  // (inside the app's folder, the only place a test copy changes files in)
  files: join(dir, 'app', 'files'),
  shots: join(dir, 'shots'),
});

/** The environment the app is started with. */
export const environment = (dir, { CHEM_ILLUSTRATOR_SELFTEST: _, ...env } = process.env) => ({
  // (without the self-test's variable, which names a file to write its report to)
  ...env,
  [SWITCH]: '1',
  WEBVIEW2_USER_DATA_FOLDER: places(dir).webview,
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: BROWSER_ARGS.join(' '),
});

/** Whether an app was built with the switch (an older one would join the person's running copy). */
export const knowsSwitch = (bytes) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).includes(SWITCH);

const MADE_BY = 'Chemweave scripts/test-copy.mjs';

/** Writes the file that says this script made the folder, and what runs in it. */
export const mark = (dir, state = {}) => writeFileSync(places(dir).mark, JSON.stringify({ madeBy: MADE_BY, ...state }));

/** Whether a folder may be used, and its app and webview folders deleted: not there yet, empty, or one this script says it made. */
export function ours(dir) {
  if (!existsSync(dir) || readdirSync(dir).length === 0) return true;
  // (another program's file of the same name is not enough)
  try { return JSON.parse(readFileSync(places(dir).mark, 'utf8'))?.madeBy === MADE_BY; } catch { return false; }
}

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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// (not in AppData: Windows gives programs started from a packaged app, such as Claude's, an AppData of their own)
const folder = () => resolve(process.env.CHEMWEAVE_TEST_DIR || join(homedir(), 'Chemweave Test Copy'));

function powershell(command) {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { encoding: 'utf8', windowsHide: true });
  return (r.stdout ?? '').trim();
}

/** A path as Windows itself spells it (short names, links and letter case resolved), to compare. */
export function realPath(path) {
  try { path = realpathSync.native(path); } catch { /* as given */ }
  return resolve(path).toLowerCase();
}

/** The test copy that is running, { pid, port }, or null. A process with its number but another program's path is not it. */
function running(dir) {
  const p = places(dir);
  let state;
  try { state = JSON.parse(readFileSync(p.mark, 'utf8')); } catch { return null; }
  if (!Number.isInteger(state.pid)) return null;
  const path = powershell(`[Console]::OutputEncoding = [Text.Encoding]::UTF8; (Get-Process -Id ${state.pid} -ErrorAction SilentlyContinue).Path`);
  return path && realPath(path) === realPath(p.exe) ? state : null;
}

async function start(dir, exe, file) {
  if (process.platform !== 'win32') throw new Error('The test copy runs on Windows only (the Linux and Mac apps have no WebView2).');
  if (!exe || !existsSync(exe)) throw new Error('Give the Chemweave .exe to start a copy of.');
  if (file && !existsSync(file)) throw new Error(`${file} is not there.`);
  if (!knowsSwitch(readFileSync(exe))) throw new Error('This Chemweave was built before test copies: it could join a Chemweave that is open. Use a newer build.');
  if (running(dir)) throw new Error('A test copy is running already; stop it first.');
  if (realPath(exe).startsWith(realPath(dir) + sep)) throw new Error('That .exe is inside the test copy\'s own folder, which is emptied at each start.');
  if (!ours(dir)) throw new Error(`${dir} holds other files, so it isn't used for the test copy.`);
  const p = places(dir);
  mkdirSync(dir, { recursive: true });
  mark(dir);
  // (a copy of the file is opened, so saving never changes the person's own)
  const opened = file ? readFileSync(file) : null;
  for (const d of ['app', 'webview']) rmSync(join(dir, d), { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  mkdirSync(p.data, { recursive: true });
  mkdirSync(p.shots, { recursive: true });
  copyFileSync(exe, p.exe);
  // (a build made on Linux with MinGW keeps WebView2's loader beside the app; the releases hold it inside)
  const loader = join(dirname(exe), 'WebView2Loader.dll');
  if (existsSync(loader)) copyFileSync(loader, join(dirname(p.exe), 'WebView2Loader.dll'));
  writeFileSync(join(p.data, 'settings.json'), JSON.stringify(SETTINGS));
  const copy = file && join(p.files, basename(file));
  if (copy) { mkdirSync(p.files); writeFileSync(copy, opened); }
  const app = spawn(p.exe, copy ? [copy] : [], { cwd: dir, env: environment(dir), detached: true, stdio: 'ignore' });
  await new Promise((ok, no) => { app.once('spawn', ok); app.once('error', no); });
  app.unref();
  mark(dir, { pid: app.pid });
  let port = null;
  try {
    for (const end = Date.now() + START_WAIT; !port && Date.now() < end; await sleep(200)) {
      if (app.exitCode !== null) throw new Error(`The app closed as it started (code ${app.exitCode}).`);
      for (const f of p.ports) try { port ??= portIn(readFileSync(f, 'utf8')); } catch { /* not yet */ }
    }
    if (!port) throw new Error('WebView2 did not open the debugging connection.');
    const heard = listening(port);
    if (!heard.length || heard.some((a) => a !== '127.0.0.1' && a !== '[::1]')) throw new Error(`The debugging connection is not on this computer only (${heard.join(', ') || 'not found'}).`);
    mark(dir, { pid: app.pid, port });
    await use(dir, async (page) => {
      if (!copy) return;
      const name = basename(copy).replace(/\.[^.]+$/, '');
      await page.waitForFunction((n) => document.title.includes(n), name, { timeout: START_WAIT }).catch(() => { throw new Error(`${basename(copy)} did not open.`); });
    });
    return { pid: app.pid, port, listening: heard };
  } catch (e) {
    // (by its number: it was started here a moment ago, so it is this copy)
    if (app.exitCode === null) await end({ pid: app.pid, port }).catch((left) => { throw new Error(`${e.message} ${left.message}`); });
    mark(dir);
    throw e;
  }
}

const listening = (port) => listeningOn(['TCP', 'TCPv6'].map((v) => spawnSync('netstat', ['-ano', '-p', v], { encoding: 'utf8', windowsHide: true }).stdout ?? '').join('\n'), port);

/** End a process this script started, and see that it is gone and its debugging connection closed. */
export async function end({ pid, port }, does = {
  kill: () => spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }),
  there: () => { try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; } },
  open: () => !!port && listening(port).length > 0,
  wait: 10000,
}) {
  does.kill();
  const left = () => [does.there() && `process ${pid} is still running`, does.open() && `port ${port} is still open`].filter(Boolean);
  for (const until = Date.now() + does.wait; left().length && Date.now() < until;) await sleep(250);
  const still = left();
  if (still.length) throw new Error(`The test copy did not close: ${still.join(' and ')}. Close it in Task Manager.`);
}

async function stop(dir) {
  const state = running(dir);
  if (!state) return false;
  // (if it can't be ended, the mark still names it, so status and stop still find it)
  await end(state);
  mark(dir);
  return true;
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
    if (!(await page.evaluate(() => window.__testCopy))) throw new Error('This page has no test copy guard, so it is left alone.');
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
    case 'stop': console.log(await stop(dir) ? 'Stopped.' : 'Not running.'); break;
    default: throw new Error(`Usage: node scripts/${basename(import.meta.url)} start|run|shot|status|stop (see the top of the script)`);
  }
}

if (isMain(import.meta.url)) main(process.argv.slice(2)).catch((e) => { console.error(String(e?.message ?? e)); process.exitCode = 1; });
