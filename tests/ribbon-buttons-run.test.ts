// Every ribbon with buttons that name a menu command (data-cmd) runs it on a click. The Document and
// Spreadsheet ribbons had none of these run (Check Accessibility and Alt Text on their Review tabs).

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const html = readFileSync('index.html', 'utf8'), main = readFileSync('src/main.ts', 'utf8');

describe('ribbon buttons', () => {
  const ribbons = [...html.matchAll(/<div id="([\w-]*ribbon)"[\s\S]*?(?=<div id="[\w-]*ribbon"|$)/g)].filter((m) => /<button[^>]*data-cmd=/.test(m[0])).map((m) => `#${m[1]}`);

  it('are found in the page', () => {
    for (const id of ['#ribbon', '#doc-ribbon', '#sheet-ribbon', '#design-ribbon']) expect(ribbons).toContain(id);
  });

  it.each(['#ribbon', '#doc-ribbon', '#sheet-ribbon', '#design-ribbon'])('%s runs the command of the button clicked', (id) => {
    const at = main.indexOf('// the ribbon\'s buttons run the same commands as the menus');
    const list = /for \(const id of \[([^\]]*)\]\)/.exec(main.slice(at))![1];
    expect(list).toContain(`'${id}'`);
  });
});
