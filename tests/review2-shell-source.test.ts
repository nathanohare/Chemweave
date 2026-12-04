// @vitest-environment jsdom
//
// Shell fixes from the second review round. main.ts runs the whole app when imported, so what its
// functions must do is checked by reading their source; the helpers they use are tested for real
// in their own tests (path-separators, shell-paste-*, keep-*, feedback-relay-lag).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const fn = (head: string): string => {
  const at = main.indexOf(head);
  expect(at, head).toBeGreaterThan(-1);
  return main.slice(at, main.indexOf('\n}\n', at) + 2);
};

describe('the menus\' commands by kind of tab are worked out again when menus are rebuilt', () => {
  it('after the layout menus and the toolbox menu change', () => {
    expect(fn('function showLayoutMenus(')).toContain('forgetMenuCommandModes();');
    const b = fn('function fillToolboxMenu(');
    expect(b).toContain('forgetMenuCommandModes();');
    // (an entry added or taken away is what sets it off)
    expect(b).toMatch(/menusChanged = true;[\s\S]*b = document\.createElement/);
    expect(b).toMatch(/b\.remove\(\); menusChanged = true;/);
  });
  it('the File page draws every section from the menu bar\'s own items (so none are missed)', () => {
    const backstage = readFileSync(join(__dirname, '..', 'src/ui/backstage.ts'), 'utf8');
    expect(backstage).not.toMatch(/dataset\.cmd\s*=/);
    // the sections come from the header menus, in the document the app runs in, for the mode the menus serve
    expect(main).toContain('renderFileSection(bs.pane, sec, {');
    expect(fn('function openBackstage(')).toMatch(/mode,\n\s*root: document,/);
    expect(fn('function listSections(')).toContain('fileViewSections({ developer })');
    // (that every command of every menu is reached from a section, in each kind of tab, is checked
    // for real in backstage.test.ts: 'reaches every command in every header menu')
    const pages = readFileSync(join(__dirname, '..', 'src/ui/file-view-pages.ts'), 'utf8');
    expect(pages).toContain('header .menu-wrap .menu [data-cmd="${cmd}"]');
  });
});

describe('a file reopened by another spelling of its path is the tab found', () => {
  it('Find Structure in Files and Open Compound compare with samePath', () => {
    expect(fn('async function openAt(')).toContain('!samePath(t.ref.path, path)');
    const at = main.indexOf('  openFile: async (path, c) => {');
    expect(at).toBeGreaterThan(-1);
    const b = main.slice(at, main.indexOf('\n  },', at));
    expect(b).toContain('!samePath(t.ref.path, path)');
    expect(b).not.toContain('t.ref.path !== path');
  });
});

describe('Slide Master view closes before the slide moves', () => {
  it('going to a slide (a link) and to a problem on a slide', () => {
    const g = fn('function goSlide(');
    expect(g.indexOf('closeMasterView()')).toBeGreaterThan(-1);
    expect(g.indexOf('closeMasterView()')).toBeLessThan(g.indexOf('d.go(i)'));
    expect(g.indexOf('closeMasterView()')).toBeLessThan(g.indexOf('d.slides.length'));
    const p = fn('function goToIssue(');
    expect(p.indexOf('closeMasterView()')).toBeGreaterThan(-1);
    expect(p.indexOf('closeMasterView()')).toBeLessThan(p.indexOf('deck.go(p.slide)'));
  });
});

describe('Export Molfile finishes what is being typed, as the other exports do', () => {
  it('its command calls finishTab first', () => {
    expect(main).toContain("'export-mol': () => { finishTab(); return exportMolfile(); },");
  });
});
