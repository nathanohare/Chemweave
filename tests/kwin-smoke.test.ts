// scripts/kwin-smoke.mjs: how it reads KWin's reports and judges the window, and when CI runs it.
//
// The geometry below was measured in a headless KWin 5.27.11 (Ubuntu 24.04, Breeze decoration,
// `kwin_wayland --virtual`) with a small GTK 3 window of 800 × 600, the toolkit the Linux app's
// window is made with: a plain window, the same window made undecorated (the bug in #871: KWin
// still draws its title bar), and the window with an empty GTK title-bar widget (the fix).

import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
// @ts-expect-error a plain JavaScript script
import { probeReports, mainWindow, kwinTitleBar, fills, problem, family, CASES } from '../scripts/kwin-smoke.mjs';

type Rect = [number, number, number, number];
const win = (frame: Rect, buffer: Rect, area: Rect = [0, 0, 1600, 1000]) => ({ caption: 'Chemweave', normal: true, frame, buffer, area });

// measured (see the top)
// a plain window and the same window made undecorated measured the same: KWin's title bar on both
const UNDECORATED = win([560, 222, 800, 636], [560, 258, 800, 600]);
const PLAIN = UNDECORATED;
const OWN_TITLE_BAR = win([560, 217, 800, 646], [534, 194, 852, 698]);
// a window with neither KWin's title bar nor a shadow: frame and buffer are the same
const BARE = win([0, 0, 1600, 1000], [0, 0, 1600, 1000]);

const APP = { name: 'app', titleBar: 'app', scale: 1 };
const SYSTEM = { name: 'system', titleBar: 'system', scale: 1 };

describe('reading the probe', () => {
  it('takes each report from KWin\'s log, whatever comes before it on the line', () => {
    const log = [
      'kwin_core: something else',
      'js: CHEMWEAVE-KWIN-PROBE [{"caption":"a","normal":true,"frame":[0,0,1,1],"buffer":[0,0,1,1],"area":[0,0,1,1]}]',
      'js: CHEMWEAVE-KWIN-PROBE [{"cap', // cut short
      'CHEMWEAVE-KWIN-PROBE []',
    ].join('\n');
    const r = probeReports(log);
    expect(r).toHaveLength(2);
    expect(r[0][0].caption).toBe('a');
    expect(r[1]).toEqual([]);
  });

  it('picks the one normal window, and none when there are two or none', () => {
    const popup = { ...BARE, normal: false };
    expect(mainWindow([popup, PLAIN])).toBe(PLAIN);
    expect(mainWindow([PLAIN, OWN_TITLE_BAR])).toBeNull();
    expect(mainWindow([popup])).toBeNull();
    expect(mainWindow(undefined)).toBeNull();
  });

  it('follows an AppImage\'s runtime to the app it starts', () => {
    const parents: [number, number][] = [[10, 1], [11, 10], [12, 11], [20, 1], [13, 10]];
    expect(family(10, parents).sort()).toEqual([10, 11, 12, 13]);
    expect(family(99, parents)).toEqual([99]);
  });
});

describe('judging the window', () => {
  it('sees KWin\'s title bar on a plain or merely undecorated GTK window, and not with the app\'s own', () => {
    expect(kwinTitleBar(UNDECORATED)).toBe(true);
    expect(kwinTitleBar(OWN_TITLE_BAR)).toBe(false);
    expect(kwinTitleBar(BARE)).toBe(false);
  });

  it('fails two title bars (#871) when the title bar is in the menu bar, and none when it is the system\'s', () => {
    expect(problem(UNDECORATED, APP, 'open')).toMatch(/KWin draws its own title bar too/);
    expect(problem(OWN_TITLE_BAR, APP, 'open')).toBeNull();
    expect(problem(PLAIN, SYSTEM, 'open')).toBeNull();
    expect(problem(OWN_TITLE_BAR, SYSTEM, 'open')).toMatch(/KWin draws no title bar/);
    expect(problem(null, APP, 'open')).toMatch(/no single main window/);
  });

  it('waits for the page: the window keeps the title it opened with until the page names it', () => {
    expect(problem({ ...OWN_TITLE_BAR, caption: 'Chemweave' }, APP, 'open', 'Chemweave')).toMatch(/hasn't started/);
    expect(problem({ ...PLAIN, caption: 'Chemweave' }, SYSTEM, 'open', 'Chemweave')).toMatch(/hasn't started/);
    expect(problem({ ...PLAIN, caption: 'Canvas 1.cdxml – Chemweave' }, SYSTEM, 'open', 'Chemweave')).toBeNull();
  });

  it('wants a maximized window to fill the screen, to within a pixel', () => {
    expect(fills(BARE)).toBe(true);
    expect(fills(win([0, 0, 1599, 1000], [0, 0, 1599, 1000]))).toBe(true);
    expect(fills(win([0, 0, 1590, 1000], [0, 0, 1590, 1000]))).toBe(false);
    expect(problem(PLAIN, SYSTEM, 'maximized')).toMatch(/not the screen's/);
    expect(problem(BARE, APP, 'maximized')).toBeNull();
    // KWin sized the frame, but the app still draws at its old size
    expect(fills(win([0, 0, 1600, 1000], [100, 68, 1400, 900]))).toBe(false);
    // measured maximized in KWin 5.27 with the system's title bar (36 px) above the app
    expect(fills(win([0, 0, 1600, 1000], [0, 36, 1600, 964]))).toBe(true);
  });

  it('covers both title bar places, at 100% and at a larger scale', () => {
    for (const place of ['app', 'system']) {
      expect(CASES.some((c: typeof APP) => c.titleBar === place && c.scale === 1)).toBe(true);
      expect(CASES.some((c: typeof APP) => c.titleBar === place && c.scale > 1)).toBe(true);
    }
  });
});

describe('the probe KWin runs', () => {
  const src = readFileSync('scripts/kwin-probe.js', 'utf8');
  it('has the three values the smoke test fills in, and runs on KWin 5 and 6', () => {
    for (const v of ['%TAG%', '%PIDS%', '%ACTION%']) expect(src).toContain(`'${v}'`);
    expect(src).toContain('workspace.windowList ? workspace.windowList() : workspace.clientList()');
  });
});

// grep runs the filter, as on the runner; skipped on Windows, where CI never runs it
describe.skipIf(process.platform === 'win32')('when CI runs it (.github/workflows/linux-desktop.yml)', () => {
  const wf = readFileSync('.github/workflows/linux-desktop.yml', 'utf8');
  // the step's own script, run by bash as on the runner, with a git that names the changed file
  const step = /name: See whether this pull request needs the Linux app[^]*?run: \|\n([^]*?)\n {6}- /.exec(wf)![1].replace(/^ {10}/gm, '');
  const runs = (event: string, base: string, file: string, batch = '') => {
    const dir = mkdtempSync(join(tmpdir(), 'kwin-plan-'));
    try {
      const out = join(dir, 'out');
      writeFileSync(out, '');
      const r = spawnSync('bash', ['-e', '-c', `git() { echo "$CHANGED"; }\n${step}`], { cwd: dir, encoding: 'utf8', env: { ...process.env, CHANGED: file, GITHUB_EVENT_NAME: event, BASE: base, BATCH: batch, GITHUB_OUTPUT: out } });
      expect(r.status, r.stderr).toBe(0);
      return readFileSync(out, 'utf8').includes('run=true');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const WINDOW_CODE = ['src-tauri/src/lib.rs', 'src-tauri/src/main.rs', 'src-tauri/tauri.conf.json', 'src-tauri/tauri.linux.conf.json',
    'src-tauri/capabilities/default.json', 'src-tauri/build.rs', 'src-tauri/linux/chemweave-mime.xml', 'src/settings.ts',
    'src-tauri/Cargo.toml', 'src-tauri/Cargo.lock', 'src/ui/title-bar.ts'];
  const THE_CHECK = ['scripts/kwin-smoke.mjs', 'scripts/kwin-probe.js', 'scripts/is-main.mjs', '.github/workflows/linux-desktop.yml'];
  const OTHER = ['src/main.ts', 'docs/release-checks.md', 'src-tauri/icons/icon.png', 'tests/kwin-smoke.test.ts', 'src-tauri/build.rsx'];

  it('runs on every pull request into main, after a merge into staging that changes the Linux window code, and on a pull request into staging only when it changes the check', () => {
    expect(wf).toMatch(/pull_request:\s*\n\s*branches: \[main, staging\]/);
    expect(wf).toMatch(/push:\s*\n\s*branches: \[staging\]/);
    expect(wf).toContain("save-if: ${{ github.event_name == 'push' && !inputs.ref }}");
    expect(runs('pull_request', 'main', 'src/main.ts')).toBe(true);
    expect(runs('workflow_dispatch', '', 'src/main.ts')).toBe(true);
    // a batch of merges into staging (staging-checks.yml)
    expect(runs('push', '', 'src/main.ts', 'abc')).toBe(true);
    for (const f of WINDOW_CODE) {
      expect(runs('push', '', f), `push ${f}`).toBe(true);
      expect(runs('pull_request', 'staging', f), `pull request ${f}`).toBe(false);
    }
    for (const f of THE_CHECK) {
      expect(runs('push', '', f), `push ${f}`).toBe(true);
      expect(runs('pull_request', 'staging', f), `pull request ${f}`).toBe(true);
    }
    for (const f of OTHER) {
      expect(runs('push', '', f), `push ${f}`).toBe(false);
      expect(runs('pull_request', 'staging', f), `pull request ${f}`).toBe(false);
    }
  });

  it('a merge into staging is checked even when the next one follows at once', () => {
    // (and a batch by its run, so the nightly one can't cancel a push's on the same commit)
    expect(wf).toContain("group: linux-desktop-${{ inputs.ref && format('batch-{0}', github.run_id) || github.event.pull_request.number || github.sha }}");
  });

  it('installs KWin with a window decoration, and checks the app it built', () => {
    expect(wf).toMatch(/kwin-wayland\b/);
    expect(wf).toMatch(/kwin-style-breeze\b/);
    expect(wf).toMatch(/npx tauri build --debug --no-bundle/);
    expect(wf).toContain('node scripts/kwin-smoke.mjs src-tauri/target/debug/chem-illustrator');
  });
});
