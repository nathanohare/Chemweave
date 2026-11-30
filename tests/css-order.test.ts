// A @media rule (a narrow window, dark mode, printing) has the same weight as the ordinary rule for
// the same thing, so it only wins when it comes later in the style sheet. Several narrow-window
// rules (the Split pane, the Slide Master panel, the slide list) were written before their ordinary
// rules and never took effect; scripts/css-order-check.mjs finds any such rule.
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SHEETS, checkFiles, cssOf, orderProblems, overlaps, rulesOf } from '../scripts/css-order-check.mjs';

const root = join(__dirname, '..');

describe('@media rules come after the rules they override', () => {
  it('in every style sheet of the app', () => {
    expect(checkFiles()).toEqual([]);
  });

  it('the narrow slide list runs across, but the Slide Sorter (also a .sl-list) still wraps and scrolls', () => {
    // (a narrow `.sl-list { overflow-y: hidden }` once reached the Slide Sorter's list too, which then couldn't scroll)
    const narrow = rulesOf(readFileSync(join(root, 'src/app.css'), 'utf8')).filter((r) => r.media.includes('(max-width: 760px)') && r.decls.some((d) => d.prop === 'flex-direction'));
    const list = narrow.filter((r) => r.selectors.some((s) => s.includes('.sl-list')));
    expect(list.length).toBe(1);
    expect(list[0].selectors).toEqual(['.sl-list:not(.sl-grid)']);
  });

  it('checks every tracked style sheet and every HTML page with a <style>', () => {
    const tracked = execFileSync('git', ['ls-files', '*.css', '*.html'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
    const withStyle = tracked.filter((f) => f.endsWith('.css') || /<style[\s>]/i.test(readFileSync(join(root, f), 'utf8')));
    expect(withStyle.length).toBeGreaterThan(0);
    expect(withStyle.filter((f) => !SHEETS.includes(f))).toEqual([]);
  });
});

describe('the check', () => {
  it('finds a narrow rule written before the ordinary one (as the Split pane rules were)', () => {
    const css = [
      '@media (max-width: 760px) {',
      '  #split-pane, body.split-flip #split-pane { width: auto; border-left: 0; }',
      '}',
      '#split-pane { width: 50%; border-left: 1px solid gray; }',
      'body.split-flip #split-pane { border-left: 0; border-right: 1px solid gray; }',
    ].join('\n');
    const found = orderProblems(css, 'a.css');
    expect(found).toHaveLength(3);
    expect(found[0]).toContain('a.css:2:');
    expect(found[0]).toContain('#split-pane { width }');
    expect(found[0]).toContain('line 4');
    expect(found.some((p) => p.includes('body.split-flip #split-pane { border-left }') && p.includes('line 5'))).toBe(true);
  });

  it('passes the same rules in the right order', () => {
    expect(orderProblems('#a { width: 50%; }\n@media (max-width: 760px) { #a { width: auto; } }')).toEqual([]);
  });

  it('counts a shorthand and its longhands as the same property', () => {
    expect(overlaps('border-left', 'border')).toBe(true);
    expect(overlaps('border-left-width', 'border')).toBe(true);
    expect(overlaps('grid-template-columns', 'grid-template')).toBe(true);
    expect(overlaps('flex-basis', 'flex')).toBe(true);
    expect(overlaps('row-gap', 'gap')).toBe(true);
    expect(overlaps('top', 'inset')).toBe(true);
    expect(overlaps('border-top-color', 'border-color')).toBe(true);
    expect(overlaps('border-radius', 'border')).toBe(false);
    expect(overlaps('flex-direction', 'flex')).toBe(false);
    expect(overlaps('width', 'min-width')).toBe(false);
    expect(orderProblems('@media (max-width: 760px) { .x { border-left: 0; } }\n.x { border: 1px solid; }')).toHaveLength(1);
    expect(orderProblems('@media (max-width: 760px) { .x { padding: 0; } }\n.x { padding-top: 4px; }')).toHaveLength(1);
  });

  it('leaves out a narrow rule marked !important over an ordinary one that is not', () => {
    expect(orderProblems('@media (max-width: 760px) { .x { width: auto !important; } }\n.x { width: 9px; }')).toEqual([]);
    expect(orderProblems('@media (max-width: 760px) { .x { width: auto !important; } }\n.x { width: 9px !important; }')).toHaveLength(1);
  });

  it('finds a narrower width query before a wider one for the same thing', () => {
    expect(orderProblems('@media (max-width: 760px) { .x { width: 1px; } }\n@media (max-width: 900px) { .x { width: 2px; } }')).toHaveLength(1);
    expect(orderProblems('@media (max-width: 900px) { .x { width: 2px; } }\n@media (max-width: 760px) { .x { width: 1px; } }')).toEqual([]);
    expect(orderProblems('@media (min-width: 1200px) { .x { width: 1px; } }\n@media (min-width: 900px) { .x { width: 2px; } }')).toHaveLength(1);
    // (different kinds of query can both be meant to win; they are not compared)
    expect(orderProblems('@media (max-width: 760px) { .x { width: 1px; } }\n@media print { .x { width: 2px; } }')).toEqual([]);
  });

  it('checks dark mode and print rules against the ordinary ones too', () => {
    expect(orderProblems('@media (prefers-color-scheme: dark) { .x { color: white; } }\n.x { color: black; }')).toHaveLength(1);
    expect(orderProblems('@media print { .x { display: none; } }\n.x { display: block; }')).toHaveLength(1);
  });

  it('compares selectors as written, whatever the spacing, and only the same selector', () => {
    expect(orderProblems('@media (max-width: 760px) { a  >  b { width: 1px; } }\na>b { width: 2px; }')).toHaveLength(1);
    expect(orderProblems('@media (max-width: 760px) { .x { width: 1px; } }\n.y { width: 2px; }')).toEqual([]);
  });

  it('looks inside @supports and skips @keyframes, comments and strings', () => {
    expect(orderProblems('@media (max-width: 760px) { .x { width: 1px; } }\n@supports (display: grid) { .x { width: 2px; } }')).toHaveLength(1);
    expect(orderProblems('@media (max-width: 760px) { .x { opacity: 1; } }\n@keyframes x { from { opacity: 0; } }')).toEqual([]);
    expect(orderProblems('/* @media (max-width: 760px) { .x { width: 1px; } } */\n.x { width: 2px; }')).toEqual([]);
    expect(orderProblems('@media (max-width: 760px) { .x::before { content: "}"; width: 1px; } }\n.x::before { width: 2px; }')).toHaveLength(1);
  });

  it('gives the right line, nested rules included', () => {
    const rules = rulesOf('a { color: red; }\n\n@media print {\n  b { color: blue; }\n}');
    expect(rules.map((r) => [r.line, r.media, r.selectors])).toEqual([[1, [], ['a']], [4, ['print'], ['b']]]);
  });

  it('finds two shorthands that set a property in common, logical sides and `all`', () => {
    expect(overlaps('border-left', 'border-width')).toBe(true);
    expect(overlaps('border-left', 'border-color')).toBe(true);
    expect(overlaps('margin-left', 'margin-inline')).toBe(true);
    expect(overlaps('padding-top', 'padding-block')).toBe(true);
    expect(overlaps('width', 'all')).toBe(true);
    expect(overlaps('--bg', 'all')).toBe(false);
    expect(overlaps('margin-left', 'margin-block')).toBe(false);
    expect(orderProblems('@media (max-width: 760px) { .x { border-left: 0; } }\n.x { border-width: 1px; }')).toHaveLength(1);
  });

  it('checks custom properties (a dark-mode color set before the ordinary one is never used)', () => {
    expect(orderProblems('@media (prefers-color-scheme: dark) { :root { --bg: #000; } }\n:root { --bg: #fff; }')).toHaveLength(1);
    expect(orderProblems(':root { --bg: #fff; }\n@media (prefers-color-scheme: dark) { :root { --bg: #000; } }')).toEqual([]);
    expect(orderProblems('@media (prefers-color-scheme: dark) { :root { --bg: #000; } }\n:root { --Bg: #fff; }')).toEqual([]);
  });

  it('keeps quoted values in selectors apart', () => {
    expect(orderProblems('@media (max-width: 760px) { .x[data-k="a"] { width: 1px; } }\n.x[data-k="b"] { width: 2px; }')).toEqual([]);
    expect(orderProblems('@media (max-width: 760px) { .x[data-k="a"] { width: 1px; } }\n.x[data-k="a"] { width: 2px; }')).toHaveLength(1);
  });

  it('finds the same condition written twice for the same thing, the first one unused', () => {
    expect(orderProblems('@media (max-width: 760px) { .x { width: 1px; } }\n@media (max-width: 760px) { .x { width: 2px; } }')).toHaveLength(1);
  });

  it('says so for CSS nesting, which it can\'t read', () => {
    const found = orderProblems('.x {\n  width: 2px;\n  @media (max-width: 760px) { width: 1px; }\n}', 'n.css');
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('n.css:1: a rule inside a rule');
  });

  it('reads the <style> of an HTML page, keeping its line numbers', () => {
    const html = '<!doctype html>\n<style>\n@media print { p { color: red; } }\np { color: blue; }\n</style>\n<p>x</p>';
    const found = orderProblems(cssOf(html, 'page.html'), 'page.html');
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('page.html:3:');
  });
});
