// The essentials sweep of the smoke test, cut down to run on a pull request (`npm run smoke:essentials`,
// after `npx vite build`): the controls nobody can do without, swept over window sizes in the web
// app and the desktop app, with Touch Mode on, and on a screen at 250%.
//
// The whole smoke test runs only on the staging-to-main pull request, so #1091's Touch Mode break
// showed three days and 88 pull requests after it merged (found again by bisecting with this sweep).
// CI runs this on pull requests that change a style sheet, index.html or src/ui/ (.github/workflows/ci.yml,
// job "essentials"); it takes about three minutes.
import { spawn } from 'node:child_process';
import { launch } from '../bench/browser.mjs';
import { AT_250, desktopStub, SWEEP, sweepEssentials, TOUCH } from './essentials-check.mjs';

const PORT = 4180;
const URL = `http://localhost:${PORT}/`;
const failures = [];
const fail = (msg) => { failures.push(msg); console.log('  FAIL ' + msg); };
const step = (msg) => console.log('- ' + msg);

const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe' });
const up = async () => {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(URL)).ok) return; } catch { /* not yet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('the preview server did not start');
};

/** A fresh page of the app, started and with the welcome closed; `desktop` gives it the desktop app's title bar. */
async function open(browser, { desktop = false, scale = 1, size = [1366, 768] } = {}, errors) {
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: scale });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('page error: ' + e.message));
  page.on('dialog', (d) => d.dismiss());
  if (desktop) await page.addInitScript(desktopStub);
  await page.goto(URL);
  await page.waitForFunction(() => window.__app?.chem?.ready || window.__app?.chem?.error, null, { timeout: 30000 });
  await page.evaluate(() => document.querySelector('#welcome-close')?.click());
  await page.waitForTimeout(400);
  return page;
}

/** Sweep `sizes`, then again with Touch Mode on. */
async function sweepBoth(page, sizes, label) {
  for (const p of await sweepEssentials(page, sizes, label)) fail(p);
  await page.evaluate(() => window.__app.command('touch-mode-on'));
  for (const p of await sweepEssentials(page, sizes === SWEEP ? TOUCH : sizes, `${label}, Touch Mode`)) fail(p);
  await page.evaluate(() => window.__app.command('touch-mode-auto'));
}

let browser;
const errors = [];
try {
  await up();
  browser = await launch();
  step('web app: the essentials at every size, then with Touch Mode');
  await sweepBoth(await open(browser, {}, errors), SWEEP, 'web');
  step('desktop app: the same, with its own title bar');
  await sweepBoth(await open(browser, { desktop: true }, errors), SWEEP, 'desktop');
  step('a screen at 250%: web and desktop, with and without Touch Mode');
  await sweepBoth(await open(browser, { scale: 2.5, size: AT_250[0] }, errors), AT_250, 'web, 250%');
  await sweepBoth(await open(browser, { desktop: true, scale: 2.5, size: AT_250[0] }, errors), AT_250, 'desktop, 250%');
  for (const e of errors) fail(e);
} catch (e) {
  fail(String(e?.stack ?? e));
} finally {
  await browser?.close();
  server.kill();
}

if (failures.length) {
  console.log(`\n${failures.length} problem${failures.length === 1 ? '' : 's'} found. The whole smoke test: npm run smoke.`);
  process.exit(1);
}
console.log('\nEssentials sweep passed.');
