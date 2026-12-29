// The guide and the README send people to pages of the Settings window by name (Edit ▸ Settings ▸
// Analysis). These check that each page they name is still there, so a page that is renamed or taken
// out of the window is changed in the guide too.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..');
const read = (f: string) => readFileSync(join(root, f), 'utf8');
/** The pages as the Settings window lists them (settingsPages in src/main.ts). */
const pages = [...read('src/main.ts').matchAll(/\bid: '[\w-]+', group: '[^']+',(?: \w+: true,)? title: '([^']+)'/g)].map((m) => m[1]);
const docs = ['README.md', 'docs/README.md', 'docs/developers.md', ...readdirSync(join(root, 'docs/guide')).filter((f) => f.endsWith('.md')).map((f) => `docs/guide/${f}`)];

/** What follows "Edit ▸ Settings ▸" where it isn't the name of a page. */
const wrong = (md: string) => [...md.replaceAll('**', '').matchAll(/Edit ▸ Settings…? ▸ (?=([^\n]{1,60}))/g)]
  .map((m) => m[1]).filter((rest) => !pages.some((p) => rest.startsWith(p)));

describe('Settings pages named in the guide', () => {
  it('finds the pages in the program', () => {
    expect(pages.length).toBeGreaterThan(10);
    expect(pages).toContain('Drawing Style');
  });

  it('notices a page that is not there', () => {
    expect(wrong('**Edit ▸ Settings ▸ Analysis** or **Edit ▸ Settings** ▸ **No Such Page**, say')).toHaveLength(1);
  });

  it.each(docs)('%s names only pages that are there', (f) => {
    expect(wrong(read(f))).toEqual([]);
  });

  it('Getting started lists every page once, and no others', () => {
    const table = read('docs/guide/getting-started.md').split('| Page | What it holds |')[1].split('\n\n')[0];
    expect([...table.matchAll(/^\| \*\*(.+?)\*\*/gm)].map((m) => m[1])).toEqual(pages);
  });
});
