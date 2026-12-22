// A test script for the test copy (scripts/test-copy.mjs): goes through File > Print with the
// mouse, as a person would, and takes a picture of each step. It never presses Print.
// Start the test copy with a drawing: a spreadsheet's Print screen has other choices.
//
//   node scripts/test-copy.mjs run scripts/test-copy/print-screen.mjs

import { join } from 'node:path';

export default async function printScreen({ page, shots, step }) {
  let n = 0;
  const shot = async (name) => {
    // (a menu fading in is let finish)
    await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished.catch(() => {}))));
    const path = join(shots, `${++n}-${name}.png`); await page.screenshot({ path });
    step(path);
  };
  const screen = page.locator('dialog.print-screen');
  // the preview is drawn as a new frame each time, so a frame left from before is marked
  const drawn = () => page.waitForFunction(() => document.querySelector('dialog.print-screen .ps-frame:not([data-before])'), null, { timeout: 60000 });
  const redraw = async (change) => {
    await page.evaluate(() => { document.querySelector('dialog.print-screen .ps-frame')?.setAttribute('data-before', ''); });
    await change();
    await drawn();
  };
  const choose = (label, value) => screen.locator('.ps-row', { hasText: label }).locator('select').first().selectOption(value);

  await shot('drawing');
  await page.click('#btn-file');
  await page.locator('#file-menu').waitFor();
  await shot('file-menu');
  await page.locator('#file-menu [data-cmd="print"]:visible').first().click();
  await screen.waitFor();
  await drawn();
  await shot('print');
  await redraw(() => screen.getByText('Show Margins').click());
  await redraw(() => screen.locator('.ps-bar select').selectOption('width'));
  await shot('fit-width');
  await redraw(() => choose('Orientation', { label: 'Portrait Orientation' }));
  await redraw(() => screen.locator('.ps-bar select').selectOption('page'));
  await shot('orientation');
  await screen.locator('.ps-back').click();
  await screen.waitFor({ state: 'detached' });
  await shot('closed');
}
