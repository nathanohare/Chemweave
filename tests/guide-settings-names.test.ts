// Getting started has a table of the pages of the Settings window. This checks that the table lists the
// pages the window has, in its order. (That every other path in the guide and the README leads to a
// real page is scripts/lint-ui-text.mjs's check, and tests/shell-lows-935.test.ts that its list is right.)
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
// @ts-ignore the wording check, plain JavaScript
import { SETTINGS_PAGE_NAMES, guideFiles } from '../scripts/lint-ui-text.mjs';

const root = join(__dirname, '..');

describe('Settings pages in the guide', () => {
  it('Getting started lists every page once, and no others', () => {
    const table = readFileSync(join(root, 'docs/guide/getting-started.md'), 'utf8').split('| Page | What it holds |')[1].split('\n\n')[0];
    expect([...table.matchAll(/^\| \*\*(.+?)\*\*/gm)].map((m) => m[1])).toEqual(SETTINGS_PAGE_NAMES);
  });

  it('the wording check reads the README as well as the guide', () => {
    expect(guideFiles()).toEqual(expect.arrayContaining(['README.md', 'docs/README.md', 'docs/guide/drawing.md']));
  });
});
