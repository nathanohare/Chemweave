// @vitest-environment jsdom
// The default color is called Automatic; the figure commands are named Convert Structure to Figure,
// Convert Figure to Structure and Convert All Structures to Figures…, in the right-click menu and in
// Keyboard Shortcuts and Search; the all-structures command is a Document ribbon command (Insert ▸
// Chemistry), not a right-click one.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Doc } from '../src/model';
import { colourButton } from '../src/ui/colour-picker';
import { COMMAND_NAMES } from '../src/editor/keymap';

const read = (f: string): string => readFileSync(join(__dirname, '..', f), 'utf8');

describe('Automatic color', () => {
  it('is the first color choice\'s name unless a menu names it otherwise', () => {
    const b = colourButton(new Doc(), undefined, () => {});
    expect(b.textContent).toBe('Automatic');
    document.body.append(b);
    b.click();
    expect(document.querySelector('.colour-pop')!.textContent).toContain('Automatic');
    expect(document.querySelector('.colour-pop')!.textContent).not.toContain('Auto (black)');
    b.click();
    b.remove();
    expect(colourButton(new Doc(), undefined, () => {}, { autoLabel: 'None' }).textContent).toBe('None');
  });
});

describe('figure commands', () => {
  it('are named alike in Keyboard Shortcuts and Search', () => {
    expect(COMMAND_NAMES['make-figure']).toBe('Convert Structure to Figure');
    expect(COMMAND_NAMES['remove-figure']).toBe('Convert Figure to Structure');
    expect(COMMAND_NAMES['make-figures']).toBe('Convert All Structures to Figures…');
  });
  it('are named alike in the right-click menu, which no longer has the document-wide one', () => {
    const src = read('src/ui/doc-mode.ts');
    expect(src).toContain("cmd('Convert Structure to Figure', 'make-figure'");
    expect(src).toContain("cmd('Convert Figure to Structure', 'remove-figure'");
    expect(src).not.toContain("'make-figures', '");
    expect(src).not.toMatch(/cmd\('[^']*', 'make-figures'/);
    expect(src).not.toContain("cmd('Make Figure'");
    expect(src).not.toContain("cmd('Remove Figure'");
  });
  it('has the all-structures command on the Insert tab, in the Chemistry group', () => {
    const html = read('index.html');
    const at = html.indexOf('data-doc="make-figures"');
    expect(at).toBeGreaterThan(0);
    expect(html.indexOf('data-doc="make-figures"', at + 1)).toBe(-1);
    const group = html.slice(html.lastIndexOf('<div class="rb-group">', at), html.indexOf('<div class="rb-label">', at));
    expect(group).toContain('data-doc="insert-structure"');
    expect(group).toContain('data-doc="insert-figure"');
    expect(html.slice(html.indexOf('<div class="rb-label">', at), at + 3000)).toMatch(/^<div class="rb-label">Chemistry</);
    // the label people see (no ellipsis on a ribbon button, S90), and the full command name in its tooltip
    const button = html.slice(at, html.indexOf('</button>', at));
    // (read as HTML, not by stripping tags with a pattern: the button's text without its icon)
    const shown = new DOMParser().parseFromString(html.slice(html.lastIndexOf('<button', at), html.indexOf('</button>', at) + 9), 'text/html').body;
    shown.querySelectorAll('svg').forEach((s) => s.remove());
    expect(shown.textContent).toContain('All Structures to Figures');
    expect(button).toMatch(/<\/span>All Structures to Figures$/);
    expect(button).toContain('title="Convert All Structures to Figures…:');
  });
  it('the command still runs from the ribbon', () => {
    expect(read('src/ui/doc-mode.ts')).toContain("case 'make-figures': this.figureOffer.start(f); break;");
  });
  it('the messages that point to the command name the button people see', () => {
    for (const f of ['src/ui/doc-figure-offer.ts', 'src/ui/file-types-page.ts', 'src/settings.ts']) expect(read(f), f).toContain('All Structures to Figures on the Insert tab');
    expect(read('docs/guide/documents.md')).toContain('**All Structures to Figures**');
  });
  it('no screen or guide page still uses the old names', () => {
    for (const f of ['src/ui/doc-mode.ts', 'src/ui/doc-figure-offer.ts', 'src/ui/file-types-page.ts', 'src/settings.ts', 'src/editor/keymap.ts', 'index.html', 'docs/guide/documents.md']) {
      const s = read(f);
      expect(s, f).not.toContain('Make All Structures Figures');
      expect(s, f).not.toMatch(/Right-click a structure ▸ \*{0,2}Make Figure/);
    }
  });
});
