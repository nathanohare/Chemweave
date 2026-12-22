// Convert Ink with AI in the real app, with a stand-in for the model (smoke.mjs): a result is opened
// in the drawing tools, changed and applied, and the window, the page's tool and its selected ink are
// there again; also in split screen, where the side worked in used to be lost and the reading with it.
// Run alone against a running app: node scripts/ink-review-check.mjs http://localhost:5173/
import { launch } from '../bench/browser.mjs';

const MODEL = 'http://localhost:11434';
const ANSWER = JSON.stringify({ items: [{ type: 'structure', marks: [1], smiles: 'OC1CCCCC1', sure: true }] });

/** What goes wrong, in words. */
export async function inkReviewProblems(browser, url) {
  const problems = [];
  for (const split of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } }), at = split ? 'split screen' : 'canvas';
    page.on('pageerror', (e) => problems.push(`${at}: page error: ${e.message}`));
    await page.addInitScript((base) => localStorage.setItem('chem-illustrator.settings', JSON.stringify({ ai: { provider: 'compatible', base: `${base}/v1`, model: 'reader' } })), MODEL);
    await page.route(`${MODEL}/**`, (r) => r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, contentType: 'application/json', body: JSON.stringify({ choices: [{ message: { content: ANSWER } }] }) }));
    await page.goto(url);
    await page.waitForFunction(() => window.__app?.chem?.ready, null, { timeout: 30000 });
    await page.locator('#welcome-close').click({ timeout: 2000 }).catch(() => {});
    const command = (c) => page.evaluate((c) => window.__app.command(c), c);
    const line = async (pts) => { await page.mouse.move(...pts[0]); await page.mouse.down(); for (const p of pts.slice(1)) await page.mouse.move(...p, { steps: 4 }); await page.mouse.up(); };
    const state = () => page.evaluate(() => ({ open: document.querySelector('.ink-review')?.open ?? null, tool: window.__app.editor.toolName, ink: window.__app.editor.handwriting().length, atoms: window.__app.doc.atoms.size, checked: !!document.querySelector('.ink-review .import-row input')?.checked }));
    const want = async (what, now) => { const got = await state(); for (const [k, v] of Object.entries(now)) if (got[k] !== v) problems.push(`${at}, ${what}: ${k} is ${got[k]}, not ${v}`); };
    try {
      let mid = [600, 400];
      if (split) {
        // (an empty canvas would be replaced by the document)
        await command('ink-pen');
        await line([[700, 400], [720, 420]]);
        await command('select');
        await command('new-document');
        await page.waitForTimeout(1200);
        await page.keyboard.press('Escape');
        await page.locator('.tab:visible').first().click({ button: 'right' });
        await page.getByText('Split Screen Right').first().click();
        await page.waitForTimeout(800);
        const box = await page.locator('#split-body').boundingBox();
        mid = [box.x + box.width / 2, box.y + 200];
        await page.mouse.click(mid[0], mid[1] - 120);
      }
      await command('select');
      const had = (await state()).atoms;
      await command('ink-pen');
      await line(Array.from({ length: 7 }, (_, i) => [mid[0] + 22 * Math.sin((i * Math.PI) / 3), mid[1] - 22 * Math.cos((i * Math.PI) / 3)]));
      await command('draw-lasso');
      await line([[-60, -60], [60, -60], [60, 60], [-60, 60], [-62, -50]].map(([x, y]) => [mid[0] + x, mid[1] + y]));
      await want('ink selected', { tool: 'lasso', ink: 1 });
      await command('ink-convert');
      await page.click('.ink-review .primary');
      await page.waitForFunction(() => document.querySelector('.ink-review .import-row button')?.disabled === false);
      await page.click('.ink-review .import-row button');
      // (the second click of a double-click on Edit is not a press on the drawing)
      await page.waitForTimeout(600);
      if (!(await page.locator('#structure-beside > *').isVisible())) problems.push(`${at}: the ink is not beside the result`);
      await want('changing it', { open: false, atoms: 7 });
      await page.evaluate(() => window.__app.editor.setTool('bond-single'));
      const area = await page.locator('#canvas-host').boundingBox();
      await page.mouse.click(area.x + area.width - 60, area.y + area.height - 60);
      await want('a bond drawn', { atoms: 9 });
      await page.keyboard.press('Control+Enter');
      await page.waitForTimeout(600);
      await want('applied', { open: true, tool: 'lasso', ink: 1, checked: true, atoms: had });
      await page.click('.ink-review .primary');
      await page.waitForTimeout(500);
      await want('replaced', { open: null, ink: 0, atoms: had + 9 });
      await command('undo');
      await want('undone', { atoms: had });
    } catch (e) { problems.push(`${at}: ${String(e?.message ?? e).split('\n')[0]}`); }
    await page.close();
  }
  return problems;
}

if (process.argv[1]?.endsWith('ink-review-check.mjs')) {
  const browser = await launch();
  const problems = await inkReviewProblems(browser, process.argv[2] ?? 'http://localhost:5173/');
  await browser.close();
  console.log(problems.length ? problems.join('\n') : 'Convert Ink with AI works.');
  process.exit(problems.length ? 1 : 0);
}
