// @vitest-environment jsdom
//
// Dark Gray: what a ribbon draws in one color only (the Classic icon set's drawings, a flyout's
// check mark and the ring round a turned-on command's icon) reads at 3:1 or more, WCAG 2.1 success
// criterion 1.4.11 (https://www.w3.org/TR/WCAG21/#non-text-contrast), on the ribbon's gray and on
// its hover fill, whatever the mode's accent. The ratio is WCAG's own formula, written out here.
import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync(join(__dirname, '../src/app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const channel = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const luminance = (hex: string) => { const n = parseInt(hex.slice(1), 16); return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255); };
const ratio = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

/** Every rule of the style sheet outside @media, @supports and the like, in order. */
function rules(): { selector: string; body: string }[] {
  const out: { selector: string; body: string }[] = [];
  let depth = 0, from = 0, head = '';
  for (let i = 0; i < css.length; i++) {
    if (css[i] === '{') { if (depth++ === 0) { head = css.slice(from, i).trim(); from = i + 1; } }
    else if (css[i] === '}' && --depth === 0) { if (!head.startsWith('@')) out.push({ selector: head, body: css.slice(from, i) }); from = i + 1; }
  }
  return out;
}

/** A selector's weight: classes and the like, then elements (:is() counts as its heaviest part; no ids are met here). */
function weight(selector: string): number {
  let n = 0, s = selector;
  for (let m = /:(?:is|not|has)\(([^()]*)\)/.exec(s); m; m = /:(?:is|not|has)\(([^()]*)\)/.exec(s)) {
    n += Math.max(...m[1].split(',').map(weight));
    s = s.slice(0, m.index) + s.slice(m.index + m[0].length);
  }
  s = s.replace(/:where\([^()]*\)/g, '');
  n += 1e6 * (s.match(/#[\w-]+/g) ?? []).length;
  s = s.replace(/#[\w-]+/g, '');
  n += 1000 * (s.match(/\.[\w-]+|\[[^\]]*\]|x\w-]+/g) ?? []).length;
  return n + (s.replace(/\.[\w-]+|\[[^\]]*\]|::?[\w-]+/g, ' ').match(/[a-z][\w-]*/gi) ?? []).length;
}
/** The parts of a selector list, at its own commas. */
function parts(selector: string): string[] {
  const out: string[] = [];
  let d = 0, from = 0;
  for (let i = 0; i <= selector.length; i++) {
    const c = selector[i];
    if (c === '(' || c === '[') d++;
    else if (c === ')' || c === ']') d--;
    else if (i === selector.length || (c === ',' && !d)) { out.push(selector.slice(from, i).trim()); from = i + 1; }
  }
  return out;
}

let all: { selector: string; body: string }[];
/** What the style sheet gives an element for a property, the heaviest rule winning, the later of two as heavy. */
function styled(el: Element, prop: string): string {
  let best = -1, value = '';
  for (const r of all) {
    const decl = [...r.body.matchAll(/(?:^|;)\s*([\w-]+)\s*:\s*([^;]+)/g)].filter((d) => d[1] === prop).pop();
    if (!decl) continue;
    for (const p of parts(r.selector)) {
      let hit = false;
      try { hit = el.matches(p); } catch { /* a pseudo-element or one jsdom can't read */ }
      if (hit && weight(p) >= best) { best = weight(p); value = decl[2].trim(); }
    }
  }
  return value;
}
/** The same, taken from the element's parents when nothing gives it, with var() put in. */
function shown(el: Element, prop: string): string {
  let at: Element | null = el, v = '';
  while (at && !v) { v = styled(at, prop); at = at.parentElement; }
  const m = /^(.*?)var\((--[\w-]+)(?:,\s*([^)]+))?\)(.*)$/.exec(v);
  return m ? m[1] + (shown(el, m[2]) || m[3] || '') + m[4] : v;
}

const build = (set: string): void => {
  document.documentElement.dataset.gray = '';
  document.documentElement.dataset.theme = 'light';
  document.documentElement.dataset.iconSet = set;
  document.body.innerHTML = `<div class="ribbon tabbed canvas-ribbon cr-classic"><div class="rb-panel"><div class="rb-group">
    <button class="cr-minor" id="minor"><svg></svg></button>
    <button class="cr-minor" id="minor-off" data-cant-run><svg></svg></button>
    </div><div class="rb-group cr-roomy">
    <button class="cr-minor" id="roomy" aria-label="Group"><svg></svg></button>
    <button class="cr-minor" id="roomy-off" aria-label="Ungroup" data-cant-run><svg></svg></button>
    </div><div class="rb-group">
    <button class="cr-major rb-big" id="major"><span class="rb-icon"><svg></svg></span></button>
    <button class="cr-major rb-big" id="major-off" data-cant-run><span class="rb-icon"><svg></svg></span></button>
    <div class="rb-fly"><div class="rb-fly-menu cr-fly-menu">
      <button id="fly" role="menuitemcheckbox" aria-checked="true"><span class="rb-icon"><svg></svg></span><span class="cr-check">✓</span></button>
    </div></div></div></div></div>`;
};
const at = (q: string): Element => document.querySelector(q)!;

describe('Dark Gray ribbon: what is drawn in one color', () => {
  let grounds: string[];
  beforeAll(() => { all = rules(); build('classic'); grounds = [shown(at('.rb-panel'), '--panel'), shown(at('.rb-panel'), '--accent-soft')]; });

  it('reads the ribbon’s two fills', () => {
    expect(grounds).toEqual([expect.stringMatching(/^#[0-9a-f]{6}$/), expect.stringMatching(/^#[0-9a-f]{6}$/)]);
  });

  it('Classic icons are 3:1 or more on the ribbon and its hover fill', () => {
    build('classic');
    for (const q of ['#minor svg', '#roomy svg', '#major svg', '#fly svg']) for (const g of grounds) expect(ratio(shown(at(q), 'color'), g), `${q} on ${g}`).toBeGreaterThanOrEqual(3);
  });

  it('a command that can’t run keeps its gray, apart from one that can', () => {
    build('classic');
    for (const q of ['#minor-off svg', '#roomy-off svg', '#major-off svg']) expect(shown(at(q), 'color'), q).toBe('#434956');
    expect(shown(at('#major svg'), 'color')).not.toBe('#434956');
  });

  it('a turned-on command’s check mark and the ring round its icon are 3:1 or more, in both icon sets', () => {
    for (const set of ['new', 'classic']) {
      build(set);
      const ring = /#[0-9a-f]{6}$/.exec(shown(at('#fly .rb-icon'), 'box-shadow'))![0];
      for (const g of grounds) {
        expect(ratio(shown(at('#fly .cr-check'), 'color'), g), `check on ${g}, ${set}`).toBeGreaterThanOrEqual(3);
        expect(ratio(ring, g), `ring on ${g}, ${set}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('the New icons and the light theme keep the mode’s accent', () => {
    build('new');
    expect(styled(at('#major .rb-icon'), 'color')).toBe('var(--accent)');
    build('classic');
    delete document.documentElement.dataset.gray;
    expect(styled(at('#minor'), 'color')).toBe('var(--accent)');
    expect(styled(at('#roomy svg'), 'color')).toBe('var(--accent)');
    expect(styled(at('#fly .cr-check'), 'color')).toBe('var(--accent)');
  });
});
