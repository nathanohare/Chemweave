// A test script for the test copy (scripts/test-copy.mjs): goes through File > Print with the
// mouse, as a person would, and takes a picture of each step. It never presses Print.
//
//   node scripts/test-copy.mjs run scripts/test-copy/print-screen.mjs

import { join } from 'node:path';

export default async function printScreen({ page, shots, step }) {
  let n = 0;
  const shot = async (name) => { const path = join(shots, `${++n}-${name}.png`); await page.screenshot({ path }); step(path); };
  const screen = page.locator('dialog.print-screen');
  const ready = () => page.waitForFunction(() => document.querySelector('dialog.print-screen .ps-frame') && !document.querySelector('dialog.print-screen .ps-status')?.textContent, null, { timeout: 60000 });
  const choose = async (label, value) => {
    await screen.locator('.ps-row', { hasText: label }).locator('select').first().selectOption(value);
    await ready();
  };

  await shot('drawing');
  await page.click('#btn-file');
  await page.locator('#file-menu').waitFor();
  await shot('file-menu');
  await page.locator('#file-menu [data-cmd="print"]:visible').first().click();
  await screen.waitFor();
  await ready();
  await shot('print');
  await screen.getByText('Show Margins').click();
  await screen.locator('.ps-bar select').selectOption('width');
  await ready();
  await shot('fit-width');
  await choose('Orientation', { index: 1 });
  await screen.locator('.ps-bar select').selectOption('page');
  await ready();
  await shot('orientation');
  await screen.locator('.ps-back').click();
  await screen.waitFor({ state: 'detached' });
  await shot('closed');
}
