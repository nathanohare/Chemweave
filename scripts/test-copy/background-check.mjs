// Checks that the test copy (scripts/test-copy.mjs) stays in the background: while the Print screen
// is gone through (print-screen.mjs), it watches from outside, ten times a second, which program
// has the keyboard and how much of the test copy's window can be seen, and measures that the app
// goes on drawing, also with a plain gray window over all of it. That window is put just above the
// test copy, so behind every other window, and never takes the keyboard. It then tries what a test copy must refuse, and looks for files written to the
// settings of the person's own Chemweave.
//
//   node scripts/test-copy.mjs run scripts/test-copy/background-check.mjs

import { spawn } from 'node:child_process';
import { existsSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import printScreen from './print-screen.mjs';

const ID = 'io.github.nathanohare.chemillustrator';

/** Covers the test copy's window for as long as it runs; prints "covered" once it does. */
const cover = (pid) => `
Add-Type -ReferencedAssemblies System.Windows.Forms,System.Drawing @'
using System; using System.Runtime.InteropServices; using System.Windows.Forms;
public class Cover : Form {
  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Ri, B; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint f);
  // (never the keyboard, no taskbar button)
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams { get { CreateParams c = base.CreateParams; c.ExStyle |= 0x08000080; return c; } }
  public void Over(IntPtr h) {
    R r; GetWindowRect(h, out r);
    // (shown at the very bottom, then the test copy is put under it: HWND_BOTTOM, without activating)
    SetWindowPos(Handle, (IntPtr)1, r.L, r.T, r.Ri - r.L, r.B - r.T, 0x0050);
    SetWindowPos(h, (IntPtr)1, 0, 0, 0, 0, 0x0013);
  }
}
'@
[void][Cover]::SetProcessDPIAware()
$c = New-Object Cover
$c.FormBorderStyle = 'None'; $c.StartPosition = 'Manual'; $c.ShowInTaskbar = $false; $c.BackColor = 'Gray'
$c.Over((Get-Process -Id ${pid}).MainWindowHandle)
[Console]::Out.WriteLine('covered')
[System.Windows.Forms.Application]::Run()
`;

/** Prints, for each look, "<1 if process has the keyboard> <points of 100 on its window that show> <minimized>". */
const watcher = (pid) => `
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class W {
  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Ri, B; }
  [StructLayout(LayoutKind.Sequential)] public struct P { public int X, Y; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(P p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  public static string Look(IntPtr h, uint pid) {
    uint front; GetWindowThreadProcessId(GetForegroundWindow(), out front);
    R r; GetWindowRect(h, out r); int seen = 0;
    for (int i = 0; i < 10; i++) for (int j = 0; j < 10; j++) {
      P p; p.X = r.L + (int)((r.Ri - r.L) * (i + 0.5) / 10); p.Y = r.T + (int)((r.B - r.T) * (j + 0.5) / 10);
      if (GetAncestor(WindowFromPoint(p), 2) == h) seen++;
    }
    return (front == pid ? 1 : 0) + " " + seen + " " + (IsIconic(h) ? 1 : 0);
  }
}
'@
[void][W]::SetProcessDPIAware()
$h = [IntPtr]::Zero
for ($i = 0; $i -lt 50 -and $h -eq [IntPtr]::Zero; $i++) { $h = (Get-Process -Id ${pid}).MainWindowHandle; if ($h -eq [IntPtr]::Zero) { Start-Sleep -Milliseconds 200 } }
if ($h -eq [IntPtr]::Zero) { [Console]::Out.WriteLine('no window'); exit }
while ($true) { [Console]::Out.WriteLine([W]::Look($h, ${pid})); Start-Sleep -Milliseconds 100 }
`;

/** The watcher's looks: how many had the keyboard in the test copy, how much of it showed, whether it was minimized. */
export function summarize(text) {
  const looks = text.split(/\r?\n/).filter((l) => /^[01] \d+ [01]$/.test(l)).map((l) => l.split(' ').map(Number));
  const seen = looks.map((l) => l[1]);
  return { looks: looks.length, keyboard: looks.filter((l) => l[0]).length, showed: seen.length ? { least: Math.min(...seen), most: Math.max(...seen) } : null, minimized: looks.filter((l) => l[2]).length };
}

/** Files under a folder changed at or after `since` (ms), by their path in it. */
export function changedSince(folder, since) {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { recursive: true }).map(String).filter((f) => {
    try { const s = statSync(join(folder, f)); return s.isFile() && s.mtimeMs >= since; } catch { return false; }
  });
}

export default async function backgroundCheck({ page, pid, shots, step }) {
  // (when the test copy's page began, just after the copy started)
  const since = await page.evaluate(() => performance.timeOrigin);
  const powershell = (script) => {
    const run = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] });
    const said = { text: '', stop: () => run.kill() };
    run.stdout.on('data', (d) => { said.text += d; });
    return said;
  };
  const until = async (ready) => { for (const end = Date.now() + 15000; !ready() && Date.now() < end;) await new Promise((r) => setTimeout(r, 100)); };
  const frames = () => page.evaluate(() => new Promise((done) => {
    const t0 = performance.now();
    let n = 0;
    const next = (t) => { n++; if (t - t0 < 2000) requestAnimationFrame(next); else done({ framesPerSecond: Math.round(n / (t - t0) * 1000), visibility: document.visibilityState }); };
    requestAnimationFrame(next);
    setTimeout(() => done({ framesPerSecond: Math.round(n / 5), visibility: document.visibilityState }), 5000);
  }));
  const watch = powershell(watcher(pid));
  await until(() => watch.text);
  let drawing, over, open, covered, drawingCovered;
  try {
    drawing = await frames();
    open = watch.text;
    over = powershell(cover(pid));
    await until(() => over.text.includes('covered'));
    await new Promise((r) => setTimeout(r, 500));
    const from = watch.text.length;
    await printScreen({ page, shots, step });
    drawingCovered = await frames();
    covered = watch.text.slice(from);
  } finally {
    over?.stop();
    watch.stop();
  }
  const refused = await page.evaluate(async () => {
    const calls = {
      clipboard_formats: {}, clipboard_read: { names: ['CF_UNICODETEXT'] },
      // (no such printer, so nothing would print even if this were let through)
      print_page: { printer: 'no such printer', w: 612, h: 792, copies: 1, pages: '' },
      zotero_post: { endpoint: 'ping', body: '{}' }, xtb_version: { exe: 'xtb.exe' }, open_inspector: {},
      'plugin:window|set_focus': { label: 'main' }, 'plugin:window|set_fullscreen': { label: 'main', value: false },
    };
    const said = {};
    for (const [name, args] of Object.entries(calls)) said[name] = await window.__TAURI_INTERNALS__.invoke(name, args).then(() => 'let through', (e) => String(e));
    return said;
  });
  const report = {
    watched: summarize(watch.text),
    asOpened: { ...summarize(open).showed, ...drawing },
    covered: { ...summarize(covered).showed, ...drawingCovered },
    refused,
    // (Windows' own windows and the browser: the plugins that would open them aren't there)
    plugins: await page.evaluate(async () => {
      const said = {};
      for (const name of ['plugin:dialog|open', 'plugin:opener|open_url', 'plugin:process|restart', 'plugin:updater|check']) {
        said[name] = await window.__TAURI_INTERNALS__.invoke(name, {}).then(() => 'let through', (e) => String(e));
      }
      return said;
    }),
    settings: await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('settings_path')),
    changedInOwnSettings: [process.env.APPDATA, process.env.LOCALAPPDATA].flatMap((d) => (d ? changedSince(join(d, ID), since) : [])),
  };
  const problems = [];
  if (!report.watched.looks) problems.push('the windows could not be watched');
  if (report.watched.keyboard) problems.push(`the test copy had the keyboard in ${report.watched.keyboard} of ${report.watched.looks} looks`);
  if (report.covered.most !== 0) problems.push(`the test copy's window was not covered (${report.covered.most ?? 'unknown'} of 100 points showed)`);
  for (const [when, d] of [['as opened', drawing], ['covered', drawingCovered]]) if (d.framesPerSecond < 10) problems.push(`${when}, the app drew only ${d.framesPerSecond} frames a second`);
  for (const [name, said] of Object.entries(refused)) if (!/test copy/.test(said)) problems.push(`${name} was not refused: ${said}`);
  for (const [name, said] of Object.entries(report.plugins)) if (!/plugin .*not found/i.test(said)) problems.push(`${name} is there: ${said}`);
  if (!/Chemweave Test Copy|app[\\/]Chemweave Data/.test(report.settings)) problems.push(`the settings are ${report.settings}`);
  if (report.changedInOwnSettings.length) step(`Changed in your own Chemweave's folders meanwhile (expected if it is open): ${report.changedInOwnSettings.length} files`);
  writeFileSync(join(shots, 'background-check.json'), JSON.stringify({ ...report, problems }, null, 2));
  step(JSON.stringify(report));
  if (problems.length) throw new Error(problems.join('; '));
  step('The test copy stayed in the background.');
}
