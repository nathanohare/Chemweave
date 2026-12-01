// Narrow windows (760 px or less): a rule in an @media (max-width: 760px) block has the same weight as the
// ordinary rule it overrides, so it only wins when it comes LATER in src/app.css. This checks every narrow
// rule, not only the chart pane's (tests/chart-pane-css.test.ts does that one).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

interface Rule { at: number; media: string | null; selector: string; decls: Map<string, string> }

function rulesOf(css: string): Rule[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, (m) => ' '.repeat(m.length));
  const out: Rule[] = [];
  const walk = (from: number, to: number, media: string | null): void => {
    let i = from;
    while (i < to) {
      const open = text.indexOf('{', i);
      if (open < 0 || open >= to) return;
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

describe('every narrow-window rule comes after the ordinary rule it overrides', () => {
  it('no ordinary rule for the same selector and property follows a narrow one', () => {
    const late: string[] = [];
    for (const n of rules.filter((r) => r.media === '(max-width: 760px)')) {
      for (const [prop, val] of n.decls) {
        if (/!important/.test(val)) continue; // (an !important beats a later ordinary rule anyway)
        for (const b of rules) if (b.media === null && b.selector === n.selector && b.decls.has(prop) && b.at > n.at && !/!important/.test(b.decls.get(prop)!)) late.push(`${n.selector} { ${prop} }`);
      }
    }
    expect([...new Set(late)]).toEqual([]);
  });

  it('nor does a heavier ordinary rule for the same element (body.split-flip #work over #work) follow it', () => {
    // (scripts/css-order-check.mjs compares selectors as written; this compares the last part of each: the element)
    const lastPart = (sel: string) => sel.split(/\s+/).at(-1)!;
    const narrow = rules.filter((r) => r.media === '(max-width: 760px)');
    const late: string[] = [];
    for (const n of narrow) {
      for (const [prop, val] of n.decls) {
        if (/!important/.test(val)) continue;
        for (const b of rules) {
          if (b.media !== null || b.at <= n.at || b.selector === n.selector || !b.decls.has(prop) || /!important/.test(b.decls.get(prop)!)) continue;
          // (a state of the element, `:hover`, `[hidden]`, `.folded`, is another case, not the element's ordinary look)
          if (rules.some((r) => r.media === '(max-width: 760px)' && r.selector === b.selector && r.decls.has(prop) && r.at > b.at)) continue; // (the heavier rule has its own narrow rule after it)
          if (lastPart(b.selector) === lastPart(n.selector) && !/[:\[]/.test(b.selector)) late.push(`${n.selector} { ${prop} } is before ${b.selector}`);
        }
      }
    }
    expect([...new Set(late)]).toEqual([]);
  });
});
