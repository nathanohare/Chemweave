#!/usr/bin/env node
// Starts the Linux desktop app under a headless KWin (KDE Plasma's window manager, Wayland) and
// checks where KWin puts its window:
//   - with the title bar in the menu bar (Linux's default), KWin draws no title bar of its own;
//   - with the system's title bar (View ▸ Window and Colors), KWin's title bar is there;
//   - maximized, the window fills the screen;
//   - the app is still running at the end.
// Each case also runs at 200% scale, and the menu-bar case at 150%. Why: PR #871 (2026-11-29) fixed two title bars on KDE
// Plasma under Wayland, which no check could see because CI never showed a window.
//
//   node scripts/kwin-smoke.mjs <the built app> [--out <folder for the logs>] [--keep]
//
// The app is src-tauri/target/{release,debug}/chem-illustrator, or an AppImage. Needs
// kwin_wayland and a window decoration for it (Ubuntu: kwin-wayland kwin-style-breeze; Fedora:
// kwin-wayland), dbus-run-session and gdbus. Everything runs on a private D-Bus and in a
// temporary home, so on a Plasma desktop it doesn't touch the running KWin or your settings.
// The .github/workflows/linux-desktop.yml workflow runs it; docs/release-checks.md says when to
// run it by hand.

import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, appendFileSync, openSync, closeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const TAG = 'CHEMWEAVE-KWIN-PROBE ';
// the screen in logical pixels: at 200% KWin makes it 3200 × 2000
const SCREEN = { width: 1600, height: 1000 };

/** The cases: where the title bar is, and KWin's scale. */
export const CASES = [
  { name: 'title bar in the menu bar', titleBar: 'app', scale: 1 },
  { name: 'system title bar', titleBar: 'system', scale: 1 },
  { name: 'title bar in the menu bar, 200%', titleBar: 'app', scale: 2 },
  { name: 'system title bar, 200%', titleBar: 'system', scale: 2 },
  { name: 'title bar in the menu bar, 150%', titleBar: 'app', scale: 1.5 },
];

/** The reports in KWin's log, newest last: each is the list of the app's windows. */
export function probeReports(log) {
  const out = [];
  for (const line of log.split('\n')) {
    const at = line.indexOf(TAG);
    if (at < 0) continue;
    try {
      out.push(JSON.parse(line.slice(at + TAG.length)));
    } catch {
      // a line cut short while KWin was still writing it: the next report will do
    }
  }
  return out;
}

/** The app's main window in a report: its one normal window. */
export function mainWindow(report) {
  const normal = (report ?? []).filter((w) => w.normal && w.frame && w.buffer);
  return normal.length === 1 ? normal[0] : null;
}

/**
 * Whether KWin draws a title bar on the window. KWin's frame is the window with KWin's
 * decoration; the buffer is what the app draws. KWin's title bar puts the buffer's top below the
 * frame's. With the app's own (client-side) decoration, the buffer is larger than the frame (it
 * holds the shadow) or the same.
 */
export function kwinTitleBar(w) {
  return w.buffer[1] - w.frame[1] >= 8;
}

/**
 * Whether the window fills the area a maximized window gets (to within a pixel): KWin's frame
 * does, and what the app draws reaches its left, right and bottom edges (below KWin's title bar,
 * if there is one), so an app that stays drawn at its old size doesn't pass.
 */
export function fills(w) {
  if (w.area == null) return false;
  const [ax, ay, aw, ah] = w.area;
  const [bx, by, bw, bh] = w.buffer;
  return w.frame.every((v, i) => Math.abs(v - w.area[i]) <= 1)
    && bx <= ax + 1 && bx + bw >= ax + aw - 1 && by + bh >= ay + ah - 1;
}

/**
 * What is wrong with a window for a case and a step ('open' or 'maximized'), or null. The window
 * opens with the title in the app's settings (`startTitle`), decorated by KWin; the page names it
 * after the open file once it has started and read its settings, and only then moves the title bar.
 */
export function problem(w, kase, step, startTitle) {
  if (!w) return 'no single main window from the app';
  if (w.caption === startTitle) return `the page hasn't started (the window's title is still "${startTitle}")`;
  const bar = kwinTitleBar(w);
  if (kase.titleBar === 'app' && bar) return `KWin draws its own title bar too (frame ${w.frame}, app ${w.buffer})`;
  if (kase.titleBar === 'system' && !bar) return `KWin draws no title bar (frame ${w.frame}, app ${w.buffer})`;
  if (step === 'maximized' && !fills(w)) return `maximized, the window is ${w.frame} (the app draws ${w.buffer}), not the screen's ${w.area}`;
  return null;
}

/** A process and everything it started (an AppImage's runtime starts the app as a child). */
export function family(pid, parents) {
  const out = [pid];
  for (let i = 0; i < out.length; i++) for (const [child, parent] of parents) if (parent === out[i] && !out.includes(child)) out.push(child);
  return out;
}

/** Each running process's parent, from /proc. */
function parentsNow() {
  const out = [];
  for (const d of readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    try {
      // the field after the name in brackets (which may hold spaces) is the state, then the parent
      const stat = readFileSync(`/proc/${d}/stat`, 'utf8');
      out.push([Number(d), Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1])]);
    } catch {
      // gone meanwhile
    }
  }
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function need(cmd) {
  const r = spawnSync('sh', ['-c', `command -v ${cmd}`], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${cmd} isn't installed (see the top of scripts/kwin-smoke.mjs)`);
  return r.stdout.trim();
}

function gdbus(env, ...args) {
  return spawnSync('gdbus', ['call', '--session', ...args], { env, encoding: 'utf8', timeout: 10000 });
}

async function waitFor(what, test, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (test()) return;
    await sleep(250);
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** Runs the probe once in the KWin on this bus, and returns the window it reports. */
async function probe(env, logFile, pid, action, n) {
  const file = join(env.CHEMWEAVE_SMOKE_TMP, `probe-${n}.js`);
  const src = readFileSync(join(HERE, 'kwin-probe.js'), 'utf8')
    .replace('%TAG%', TAG.trim() + ' ')
    .replace('%PIDS%', JSON.stringify(family(pid, parentsNow())))
    .replace('%ACTION%', action);
  writeFileSync(file, src);
  const before = probeReports(readFileSync(logFile, 'utf8')).length;
  const load = gdbus(env, '--dest', 'org.kde.KWin', '--object-path', '/Scripting', '--method', 'org.kde.kwin.Scripting.loadScript', file, `chemweave-probe-${n}`);
  const id = /\((-?\d+),?\)/.exec(load.stdout ?? '')?.[1];
  if (id == null || id === '-1') throw new Error(`KWin didn't load the probe: ${load.stderr || load.stdout}`);
  // KWin 6 puts a loaded script at /Scripting/Script<id>, KWin 5 at /<id>
  let run = gdbus(env, '--dest', 'org.kde.KWin', '--object-path', `/Scripting/Script${id}`, '--method', 'org.kde.kwin.Script.run');
  if (run.status !== 0) run = gdbus(env, '--dest', 'org.kde.KWin', '--object-path', `/${id}`, '--method', 'org.kde.kwin.Script.run');
  if (run.status !== 0) throw new Error(`KWin didn't run the probe: ${run.stderr}`);
  try {
    let reports = [];
    await waitFor('the probe to report', () => (reports = probeReports(readFileSync(logFile, 'utf8'))).length > before, 5000);
    return mainWindow(reports[reports.length - 1]);
  } finally {
    gdbus(env, '--dest', 'org.kde.KWin', '--object-path', '/Scripting', '--method', 'org.kde.kwin.Scripting.unloadScript', `chemweave-probe-${n}`);
  }
}

/** Probes until the window is right for the step and stays right for `hold` ms. */
async function settle(ctx, kase, step, ms, hold) {
  const end = Date.now() + ms;
  let goodSince = 0;
  let last = 'no report yet';
  let w = null;
  while (Date.now() < end) {
    if (ctx.error) throw new Error(`the app couldn't be started: ${ctx.error.message}`);
    if (ctx.app.exitCode != null || ctx.app.signalCode != null) throw new Error(`the app quit (${ctx.app.exitCode ?? ctx.app.signalCode})`);
    try {
      w = await probe(ctx.env, ctx.kwinLog, ctx.app.pid, 'report', ctx.n++);
      last = problem(w, kase, step, ctx.startTitle);
    } catch (e) {
      // a busy KWin can miss one round: try again until the time is up
      last = e instanceof Error ? e.message : String(e);
    }
    if (last) goodSince = 0;
    else if (!goodSince) goodSince = Date.now();
    else if (Date.now() - goodSince >= hold) return w;
    await sleep(500);
  }
  throw new Error(last ?? 'the window kept changing');
}

async function runCase(kase, i, app, root, out) {
  const env = { ...process.env };
  for (const k of ['XDG_RUNTIME_DIR', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME', 'HOME']) {
    env[k] = join(root, `case-${i}`, k.toLowerCase());
    mkdirSync(env[k], { recursive: true });
  }
  chmodSync(env.XDG_RUNTIME_DIR, 0o700);
  env.CHEMWEAVE_SMOKE_TMP = join(root, `case-${i}`);
  delete env.DISPLAY;
  delete env.WAYLAND_DISPLAY;
  // KWin's own settings: Breeze draws its title bars
  writeFileSync(join(env.XDG_CONFIG_HOME, 'kwinrc'), '[org.kde.kdecoration2]\nlibrary=org.kde.breeze\ntheme=Breeze\n');

  // the app's settings: only where the title bar goes, the rest stays at the defaults
  const conf = JSON.parse(readFileSync(join(HERE, '..', 'src-tauri', 'tauri.conf.json'), 'utf8'));
  const linux = JSON.parse(readFileSync(join(HERE, '..', 'src-tauri', 'tauri.linux.conf.json'), 'utf8'));
  const ident = conf.identifier;
  // (the Linux file's window list replaces the main one's)
  const startTitle = (linux.app?.windows ?? conf.app.windows)[0].title;
  mkdirSync(join(env.XDG_CONFIG_HOME, ident), { recursive: true });
  writeFileSync(join(env.XDG_CONFIG_HOME, ident, 'settings.json'), JSON.stringify({ titleBar: kase.titleBar }));

  const socket = `wayland-chemweave-${process.pid}-${i}`;
  const kwinLog = join(out, `case-${i}-kwin.log`);
  const appLog = join(out, `case-${i}-app.log`);
  const kfd = openSync(kwinLog, 'w');
  const afd = openSync(appLog, 'w');
  // (KWin's scripting log, where the probe's report lands)
  // (and on stderr even where Qt would send it to the system journal, as on Fedora)
  const kenv = { ...env, QT_LOGGING_RULES: 'kwin_scripting=true;js=true', QT_FORCE_STDERR_LOGGING: '1' };
  const kwin = spawn(env.CHEMWEAVE_KWIN, ['--virtual', '--no-lockscreen', '--no-global-shortcuts', '--socket', socket,
    '--width', String(SCREEN.width), '--height', String(SCREEN.height), '--scale', String(kase.scale)], { env: kenv, stdio: ['ignore', kfd, kfd] });
  running.kwin = kwin;
  let appProc = null;
  try {
    // (KWin takes its D-Bus name before it offers scripting: wait for both)
    await waitFor('KWin to start', () => existsSync(join(env.XDG_RUNTIME_DIR, socket))
      && spawnSync('gdbus', ['introspect', '--session', '--dest', 'org.kde.KWin', '--object-path', '/Scripting'], { env, encoding: 'utf8', timeout: 5000 })
        .stdout?.includes('org.kde.kwin.Scripting'), 60000);
    const aenv = { ...env, WAYLAND_DISPLAY: socket, GDK_BACKEND: 'wayland' };
    const appImage = /\.AppImage$/i.test(app);
    // in its own process group, so stopping it also stops what an AppImage starts
    appProc = spawn(app, appImage ? ['--appimage-extract-and-run'] : [], { env: aenv, stdio: ['ignore', afd, afd], detached: true });
    running.app = appProc;
    const ctx = { env, kwinLog, app: appProc, n: 0, startTitle, error: null };
    // (one that can't be started: say so, and still stop KWin below)
    appProc.on('error', (e) => { ctx.error = e; });
    // the window opens decorated and the page moves the title bar once its settings are read
    await settle(ctx, kase, 'open', 90000, 3000);
    await probe(env, kwinLog, appProc.pid, 'maximize', ctx.n++);
    const w = await settle(ctx, kase, 'maximized', 30000, 2000);
    return { ok: true, detail: `frame ${w.frame}, app ${w.buffer}` };
  } catch (e) {
    return { ok: false, detail: e instanceof Error ? e.message : String(e) };
  } finally {
    await stopAll(appProc, kwin);
    closeSync(kfd);
    closeSync(afd);
  }
}

/** Stops the app (its whole process group: an AppImage's runtime may be gone, its app not) and KWin. */
async function stopAll(appProc, kwin) {
  if (appProc?.pid) {
    for (const sig of ['SIGTERM', 'SIGKILL']) {
      try {
        process.kill(-appProc.pid, sig);
      } catch {
        break; // the group is gone
      }
      const t = Date.now();
      while (Date.now() - t < 5000 && groupAlive(appProc.pid)) await sleep(100);
      if (!groupAlive(appProc.pid)) break;
    }
  }
  for (const p of [kwin]) {
    if (!p || p.exitCode != null || p.signalCode != null) continue;
    p.kill('SIGTERM');
    const t = Date.now();
    while (p.exitCode == null && p.signalCode == null && Date.now() - t < 5000) await sleep(100);
    if (p.exitCode == null && p.signalCode == null) p.kill('SIGKILL');
  }
}

function groupAlive(pgid) {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch {
    return false;
  }
}

/** What runs now, so Ctrl+C stops it and removes the temporary folder. */
const running = { app: null, kwin: null, root: null };

async function main(argv) {
  const args = argv.slice(2);
  const app = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--out');
  const outAt = args.indexOf('--out');
  if (!app) {
    console.error('usage: node scripts/kwin-smoke.mjs <the built app> [--out <folder>] [--keep]');
    return 2;
  }
  // a private session bus: never the desktop's own, where a real KWin already has the name
  if (!process.env.CHEMWEAVE_KWIN_BUS) {
    need('dbus-run-session');
    const r = spawnSync('dbus-run-session', ['--', process.execPath, fileURLToPath(import.meta.url), ...args], {
      stdio: 'inherit', env: { ...process.env, CHEMWEAVE_KWIN_BUS: '1' },
    });
    return r.status ?? 1;
  }
  need('gdbus');
  if (!existsSync(resolve(app))) {
    console.error(`There is no app at ${resolve(app)}: build it first (npx tauri build --debug --no-bundle)`);
    return 2;
  }
  // a portable copy keeps its settings in a "Chemweave Data" folder beside it, not in the temporary
  // home: the check would run on (and change) those settings, so it stops instead
  if (existsSync(join(dirname(resolve(app)), 'Chemweave Data'))) {
    console.error(`${dirname(resolve(app))} has a "Chemweave Data" folder (a portable copy): copy the app to another folder and run the check there`);
    return 2;
  }
  const out = resolve(outAt >= 0 ? args[outAt + 1] : join(tmpdir(), 'kwin-smoke'));
  mkdirSync(out, { recursive: true });
  const root = mkdtempSync(join(tmpdir(), 'chemweave-kwin-'));
  running.root = args.includes('--keep') ? null : root;
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.once(sig, () => {
      void stopAll(running.app, running.kwin).finally(() => {
        if (running.root) rmSync(running.root, { recursive: true, force: true });
        process.exit(130);
      });
    });
  }
  // a copy of KWin without the file capability it is installed with: a program with one can't be
  // started inside a container (and the copy needs none of it)
  const kwin = join(root, 'kwin_wayland');
  copyFileSync(need('kwin_wayland'), kwin);
  chmodSync(kwin, 0o755);
  process.env.CHEMWEAVE_KWIN = kwin;

  const lines = [];
  let failed = 0;
  for (const [i, kase] of CASES.entries()) {
    const r = await runCase(kase, i, resolve(app), root, out);
    if (!r.ok) failed++;
    const line = `${r.ok ? 'pass' : 'FAIL'}  ${kase.name}: ${r.detail}`;
    console.log(line);
    lines.push(`| ${r.ok ? '✅' : '❌'} | ${kase.name} | ${r.detail.replace(/\|/g, '/')} |`);
  }
  if (!args.includes('--keep')) rmSync(root, { recursive: true, force: true });
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Linux app under KWin (Wayland)\n\n| | Case | Result |\n|---|---|---|\n${lines.join('\n')}\n`);
  }
  console.log(failed ? `${failed} of ${CASES.length} cases failed; KWin's and the app's logs are in ${out}` : `all ${CASES.length} cases passed`);
  return failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv).then((code) => process.exit(code), (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
