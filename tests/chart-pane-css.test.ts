// The chart pane's layout in a narrow window (760 px wide or less): the pane goes under the page
// (45% of the height, as wide as the page) and its folded strip lies along it. The rules that do
// this have the same weight as the pane's ordinary rules, so they only win when they come LATER in
// src/app.css; written before them (as they once were) the pane kept its side-by-side layout.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

interface Rule { at: number; media: string | null; selector: string; decls: Map<string, string> }

/** The style sheet's rules in source order, each with the @media condition it is inside (null: none). */
function rulesOf(css: string): Rule[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, (m) => ' '.repeat(m.length));
  const out: Rule[] = [];
  const walk = (from: number, to: number, media: string | null): void => {
    let i = from;
    while (i < to) {
      const open = text.indexOf('{', i);
      if (open < 0 || open >= to) return;
      // (the end of the block: braces nest in @media)
      let depth = 1, j = open + 1;
      while (j < to && depth) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++; }
      const head = text.slice(i, open).trim();
      if (head.startsWith('@media')) walk(open + 1, j - 1, head.slice(6).trim());
      else if (!head.startsWith('@')) {
        const decls = new Map<string, string>();
        for (const d of text.slice(open + 1, j - 1).split(';')) {
          const k = d.indexOf(':');
          if (k > 0) decls.set(d.slice(0, k).trim(), d.slice(k + 1).trim());
        }
        for (const sel of head.split(',')) out.push({ at: i, media: head ? media : null, selector: sel.trim().replace(/\s+/g, ' '), decls });
      }
      i = j;
    }
  };
  walk(0, text.length, null);
  return out;
}

const rules = rulesOf(readFileSync(join(__dirname, '../src/app.css'), 'utf8'));
const NARROW = '(max-width: 760px)';

describe('the chart pane in a narrow window', () => {
  const narrow = rules.filter((r) => r.media === NARROW && r.selector.startsWith('#chart-pane'));
  const base = rules.filter((r) => r.media === null && r.selector.startsWith('#chart-pane'));

  it('has narrow rules, and ordinary ones to override', () => {
    expect(narrow.length).toBeGreaterThan(0);
    expect(base.length).toBeGreaterThan(0);
  });

  it('every property a narrow rule sets comes after the ordinary rule for the same thing', () => {
    const late: string[] = [];
    for (const n of narrow) {
      for (const prop of n.decls.keys()) {
        for (const b of base) if (b.selector === n.selector && b.decls.has(prop) && b.at > n.at) late.push(`${n.selector} { ${prop} } is before the ordinary rule`);
      }
    }
    expect(late).toEqual([]);
  });

  it('the folded pane is as wide as the page (not the 22px strip), and its strip lies flat', () => {
    // (width is set on #chart-pane.folded in the ordinary rules, so the narrow rule has to set it as well)
    const last = (selector: string, prop: string) => [...rules].filter((r) => r.selector === selector && r.decls.has(prop) && (r.media === null || r.media === NARROW)).sort((a, b) => a.at - b.at).at(-1);
    expect(last('#chart-pane.folded', 'width')?.media).toBe(NARROW);
    expect(last('#chart-pane.folded', 'width')?.decls.get('width')).toBe('auto');
    expect(last('#chart-pane', 'width')?.decls.get('width')).toBe('auto');
    expect(last('#chart-pane', 'height')?.decls.get('height')).toBe('45vh');
    expect(last('#chart-pane.folded > .cpane-strip', 'writing-mode')?.decls.get('writing-mode')).toBe('horizontal-tb');
  });

  it('with the Split pane on the right (body.split-flip) the pane is still under the page, in its own row', () => {
    // (the narrow `body.split-flip #work` rule once came before the ordinary one, so the five side-by-side columns came
    // back and the pane needed its own placement; now the narrow one wins and the pane keeps `grid-area: cdata`)
    const last = (selector: string, prop: string) => rules.filter((r) => r.selector === selector && r.decls.has(prop) && (r.media === null || r.media === NARROW)).sort((a, b) => a.at - b.at).at(-1);
    expect(last('body.split-flip #work', 'grid-template-columns')?.decls.get('grid-template-columns')).toBe('minmax(0, 1fr)');
    expect(last('body.split-flip #work', 'grid-template-areas')?.decls.get('grid-template-areas')).toContain("'cdata'");
    expect(rules.filter((r) => r.selector === 'body.split-flip #chart-pane' && r.decls.has('grid-area'))).toEqual([]);
  });

  it('with the Split pane open as well, both panes share the room under the page, so the page keeps some', () => {
    // (each at 45% of the height left the page 0 px tall in a 700 x 800 window)
    const heightOf = (selector: string) => rules.find((r) => r.media === NARROW && r.selector === selector && r.decls.has('height'))?.decls.get('height');
    const split = heightOf('body:has(#chart-pane:not([hidden]):not(.folded)) #split-pane');
    const chart = heightOf('body:has(#split-pane:not([hidden])) #chart-pane:not([hidden]):not(.folded)');
    expect(split).toMatch(/^\d+vh$/);
    expect(chart).toMatch(/^\d+vh$/);
    expect(parseInt(split!) + parseInt(chart!)).toBeLessThanOrEqual(50);
    // (and with the Slide Master panel, which is up to 32vh, the Split pane gives way too)
    expect(parseInt(heightOf('body:has(#master-panel:not([hidden])) #split-pane') ?? '45')).toBeLessThanOrEqual(25);
  });

  it('low on height, the chart data and settings scroll together, so the settings never shrink to nothing', () => {
    expect(rules.find((r) => r.media === NARROW && r.selector === '#chart-pane .cpane-body')?.decls.get('overflow-y')).toBe('auto');
    expect(rules.find((r) => r.media === NARROW && r.selector === '#chart-pane .cpane-settings')?.decls.get('flex')).toBe('none');
  });

  it('the width grip, which only works sideways, is out of the way', () => {
    const grip = rules.filter((r) => r.media === NARROW && r.selector.includes('cpane-grip'));
    expect(grip.some((r) => r.decls.get('display') === 'none')).toBe(true);
  });

  it('and every pane edge takes a touch drag, instead of letting it scroll the page away', () => {
    for (const sel of ['.cpane-grip', '.si-review-grip', '.si-live-grip']) {
      expect(rules.find((r) => r.media === null && r.selector === sel)?.decls.get('touch-action'), sel).toBe('none');
    }
  });

  it('is not an aside and not inside one, so the narrow `aside { max-height: 32vh }` never clips it', () => {
    const html = readFileSync(join(__dirname, '../index.html'), 'utf8');
    // (the pane is added to <main id="work">, which is a different element from the <aside> side panel)
    expect(html).toMatch(/<main id="work">/);
    const aside = html.slice(html.indexOf('<aside'), html.indexOf('</aside>'));
    expect(aside).not.toContain('id="work"');
    expect(readFileSync(join(__dirname, '../src/ui/chart-editor.ts'), 'utf8')).toContain("document.createElement('section')");
  });
});
