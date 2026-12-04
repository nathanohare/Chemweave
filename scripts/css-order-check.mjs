// A rule inside @media (a narrow window, dark mode, printing) has the same weight as the ordinary
// rule for the same thing, so it only wins when it comes LATER in the style sheet. Written before
// the ordinary rule, it is silently overridden: the narrow-window layout never shows. This check
// finds, for every property a @media rule sets, an ordinary rule with the same selector that sets
// the same property (or a shorthand that covers it) further down, and two width queries for the
// same thing in the wrong order (a max-width: 760px rule before a max-width: 900px one is overridden
// by it in every window narrow enough for both).
//
//   node scripts/css-order-check.mjs            checks src/app.css and the <style> in the HTML pages
//   node scripts/css-order-check.mjs file.css   checks those files
//
// It compares selectors as written: a later rule with another selector for the same element (a
// heavier one, such as `body.split-flip #work` over `#work`) is not found, so put a narrow rule for
// a heavier selector next to it. Two @media rules are compared only when both are a single
// `(max-width: Npx)` or both a single `(min-width: Npx)` (or the same condition twice); CSS
// nesting is reported rather than read. tests/css-order.test.ts runs it in CI.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { isMain } from './is-main.mjs';

/** The style sheets checked by default, relative to the repository: CSS files and HTML pages with <style>. */
export const SHEETS = ['src/app.css', 'audience.html', 'public/privacy.html', 'mockups/ribbon-toolbox-overhaul.html'];

/** Shorthands and the properties each one sets (a longhand of a longhand counts too). */
const SIDES = ['top', 'right', 'bottom', 'left'];
const SHORTHANDS = {
  margin: [...SIDES.map((s) => `margin-${s}`), 'margin-inline', 'margin-block'],
  padding: [...SIDES.map((s) => `padding-${s}`), 'padding-inline', 'padding-block'],
  inset: [...SIDES, 'inset-inline', 'inset-block'],
  // (the logical sides are the physical ones in left-to-right, top-to-bottom text, which is all the app uses)
  'margin-inline': ['margin-left', 'margin-right', 'margin-inline-start', 'margin-inline-end'],
  'margin-block': ['margin-top', 'margin-bottom', 'margin-block-start', 'margin-block-end'],
  'padding-inline': ['padding-left', 'padding-right', 'padding-inline-start', 'padding-inline-end'],
  'padding-block': ['padding-top', 'padding-bottom', 'padding-block-start', 'padding-block-end'],
  'inset-inline': ['left', 'right', 'inset-inline-start', 'inset-inline-end'],
  'inset-block': ['top', 'bottom', 'inset-block-start', 'inset-block-end'],
  border: [...SIDES.map((s) => `border-${s}`), 'border-width', 'border-style', 'border-color', 'border-image'],
  ...Object.fromEntries(SIDES.map((s) => [`border-${s}`, ['width', 'style', 'color'].map((p) => `border-${s}-${p}`)])),
  ...Object.fromEntries(['width', 'style', 'color'].map((p) => [`border-${p}`, SIDES.map((s) => `border-${s}-${p}`)])),
  'border-radius': ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((c) => `border-${c}-radius`),
  outline: ['outline-width', 'outline-style', 'outline-color'],
  background: ['background-color', 'background-image', 'background-position', 'background-size', 'background-repeat', 'background-attachment', 'background-origin', 'background-clip'],
  font: ['font-style', 'font-variant', 'font-weight', 'font-stretch', 'font-size', 'line-height', 'font-family'],
  flex: ['flex-grow', 'flex-shrink', 'flex-basis'],
  'flex-flow': ['flex-direction', 'flex-wrap'],
  grid: ['grid-template', 'grid-auto-rows', 'grid-auto-columns', 'grid-auto-flow'],
  'grid-template': ['grid-template-rows', 'grid-template-columns', 'grid-template-areas'],
  'grid-area': ['grid-row', 'grid-column'],
  'grid-row': ['grid-row-start', 'grid-row-end'],
  'grid-column': ['grid-column-start', 'grid-column-end'],
  gap: ['row-gap', 'column-gap'],
  overflow: ['overflow-x', 'overflow-y'],
  'place-items': ['align-items', 'justify-items'],
  'place-content': ['align-content', 'justify-content'],
  'place-self': ['align-self', 'justify-self'],
  'list-style': ['list-style-type', 'list-style-position', 'list-style-image'],
  'text-decoration': ['text-decoration-line', 'text-decoration-style', 'text-decoration-color', 'text-decoration-thickness'],
  transition: ['transition-property', 'transition-duration', 'transition-timing-function', 'transition-delay'],
  animation: ['animation-name', 'animation-duration', 'animation-timing-function', 'animation-delay', 'animation-iteration-count', 'animation-direction', 'animation-fill-mode', 'animation-play-state'],
  columns: ['column-width', 'column-count'],
};

/** Every property `prop` sets, itself included. */
function covered(prop) {
  const out = new Set([prop]);
  const add = (p) => { for (const q of SHORTHANDS[p] ?? []) if (!out.has(q)) { out.add(q); add(q); } };
  add(prop);
  return out;
}
const COVERED = new Map();
const coverOf = (p) => { let c = COVERED.get(p); if (!c) COVERED.set(p, (c = covered(p))); return c; };

/** Whether setting `later` changes what `earlier` set: the same property, or two that set a property in common. */
export function overlaps(earlier, later) {
  if (earlier === later) return true;
  // `all` sets every property but custom properties and direction
  if (earlier === 'all' || later === 'all') return !(earlier.startsWith('--') || later.startsWith('--') || earlier === 'direction' || later === 'direction' || earlier === 'unicode-bidi' || later === 'unicode-bidi');
  const a = coverOf(earlier), b = coverOf(later);
  for (const p of a) if (b.has(p)) return true;
  return false;
}

/** Split at commas outside brackets and quotes. */
function splitList(text) {
  const out = [];
  let depth = 0, last = 0, quote = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === ',' && !depth) { out.push(text.slice(last, i)); last = i + 1; }
  }
  out.push(text.slice(last));
  return out.map((p) => p.trim()).filter(Boolean);
}

/** A selector written one way: single spaces, none around combinators. */
function normalSelector(sel) {
  return sel.replace(/\s+/g, ' ').replace(/\s*([>+~])\s*/g, '$1').trim();
}

/** A @media condition written one way. */
function normalCondition(cond) {
  return cond.replace(/\s+/g, ' ').replace(/\(\s*/g, '(').replace(/\s*\)/g, ')').replace(/\s*:\s*/g, ': ').trim().toLowerCase();
}

/**
 * The style sheet's rules in source order. Each has the 1-based line it starts on, the @media
 * conditions it is inside (outermost first; @supports and @layer are looked through), its
 * selectors and its declarations. Rules in @keyframes, @font-face and the like are left out.
 */
export function rulesOf(css, nested = []) {
  // comments and the insides of strings become spaces, so braces and semicolons in them don't count
  const text = css.replace(/\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, (m) => (m.startsWith('/*') ? m.replace(/[^\n]/g, ' ') : m[0] + m.slice(1, -1).replace(/[^\n]/g, ' ') + m[0]));
  const lineStarts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') lineStarts.push(i + 1);
  const lineOf = (at) => { let lo = 0, hi = lineStarts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lineStarts[mid] <= at) lo = mid; else hi = mid - 1; } return lo + 1; };
  const out = [];
  const walk = (from, to, media) => {
    let i = from;
    while (i < to) {
      const open = text.indexOf('{', i);
      // a statement at-rule (@import, @charset) before the next block
      const semi = text.indexOf(';', i);
      if (semi >= 0 && semi < to && (open < 0 || semi < open) && text.slice(i, semi).trim().startsWith('@')) { i = semi + 1; continue; }
      if (open < 0 || open >= to) return;
      let depth = 1, j = open + 1;
      while (j < to && depth) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++; }
      const head = text.slice(i, open).trim();
      const startAt = i + (text.slice(i, open).length - text.slice(i, open).trimStart().length);
      const at = /^@([\w-]+)\s*([\s\S]*)$/.exec(head);
      if (at) {
        const name = at[1].toLowerCase();
        if (name === 'media') walk(open + 1, j - 1, [...media, normalCondition(at[2])]);
        else if (name === 'supports' || name === 'layer' || name === 'scope') walk(open + 1, j - 1, media);
        else if (name === 'container') walk(open + 1, j - 1, [...media, `container ${normalCondition(at[2])}`]);
        // @keyframes, @font-face, @page, @property: not rules for elements
      } else if (head) {
        const body = text.slice(open + 1, j - 1);
        if (body.includes('{')) nested.push(lineOf(startAt));
        const decls = [];
        for (const d of body.split(';')) {
          const k = d.indexOf(':');
          if (k <= 0) continue;
          const prop = d.slice(0, k).trim();
          if (!/^(?:--[\w-]+|-?[a-z][a-z0-9-]*)$/i.test(prop)) continue;
          const value = d.slice(k + 1).trim();
          // (a custom property's name keeps its case: --Bg and --bg are two properties)
          decls.push({ prop: prop.startsWith('--') ? prop : prop.toLowerCase(), important: /!\s*important\s*$/i.test(value) });
        }
        // selectors from the text as written, so quoted values in them ([data-k="a"]) still differ
        out.push({ line: lineOf(startAt), media, selectors: splitList(css.slice(startAt, open).replace(/\/\*[\s\S]*?\*\//g, ' ')).map(normalSelector), decls });
      }
      i = j;
    }
  };
  walk(0, text.length, []);
  return out;
}

/** A condition that is only a window width, as [kind, px]: (max-width: 760px) gives ['max', 760]. */
function widthOnly(media) {
  if (media.length !== 1) return null;
  const m = /^(?:screen and )?\((max|min)-width: (\d+(?:\.\d+)?)px\)$/.exec(media[0]);
  return m ? [m[1], Number(m[2])] : null;
}

/**
 * Every declaration in a @media rule that a later rule overrides whenever both apply. Each problem
 * is a string naming the file, both lines, the selector and the property.
 */
export function orderProblems(css, name = 'style sheet') {
  const nested = [];
  const rules = rulesOf(css, nested);
  const problems = nested.map((line) => `${name}:${line}: a rule inside a rule (CSS nesting), which this check can't read: write it out as its own rule`);
  // selector -> the rules that use it, in source order
  const bySelector = new Map();
  rules.forEach((r, index) => { for (const s of r.selectors) { let list = bySelector.get(s); if (!list) bySelector.set(s, (list = [])); list.push({ r, index }); } });
  const seen = new Set();
  for (const list of bySelector.values()) {
    for (let a = 0; a < list.length; a++) {
      const early = list[a].r;
      if (!early.media.length) continue;
      const earlyWidth = widthOnly(early.media);
      for (let b = a + 1; b < list.length; b++) {
        const late = list[b].r;
        if (late === early) continue;
        let why;
        if (!late.media.length) why = 'the ordinary rule';
        else if (late.media.join(' and ') === early.media.join(' and ')) why = 'a later rule under the same condition';
        else if (earlyWidth) {
          // two width queries for the same thing: the one that applies to fewer windows must come later
          const lateWidth = widthOnly(late.media);
          if (!lateWidth || lateWidth[0] !== earlyWidth[0]) continue;
          const narrower = earlyWidth[0] === 'max' ? earlyWidth[1] < lateWidth[1] : earlyWidth[1] > lateWidth[1];
          if (!narrower) continue;
          why = `the @media ${late.media[0]} rule`;
        } else continue;
        const sel = early.selectors.find((s) => late.selectors.includes(s));
        for (const e of early.decls) {
          for (const l of late.decls) {
            if (!overlaps(e.prop, l.prop) || (e.important && !l.important)) continue;
            const text = `${name}:${early.line}: @media ${early.media.join(' and ')} { ${sel} { ${e.prop} } } is overridden by ${why} at line ${late.line} (${sel} { ${l.prop} }): move it after that rule`;
            if (!seen.has(text)) { seen.add(text); problems.push(text); }
          }
        }
      }
    }
  }
  return problems;
}

/** The CSS of a file: a style sheet as it is, an HTML page's <style> elements (other text blanked, so lines match). */
export function cssOf(source, file) {
  if (!/\.html?$/i.test(file)) return source;
  let out = source.replace(/[^\n]/g, ' ');
  for (const m of source.matchAll(/(<style[^>]*>)([\s\S]*?)<\/style>/gi)) {
    const start = m.index + m[1].length;
    out = out.slice(0, start) + m[2] + out.slice(start + m[2].length);
  }
  return out;
}

/** The problems in the files given (paths relative to the repository). */
export function checkFiles(files = SHEETS, root = join(dirname(fileURLToPath(import.meta.url)), '..')) {
  return files.flatMap((f) => orderProblems(cssOf(readFileSync(join(root, f), 'utf8'), f), f));
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2);
  const problems = args.length ? args.flatMap((f) => orderProblems(cssOf(readFileSync(f, 'utf8'), f), f)) : checkFiles();
  for (const p of problems) console.log(p);
  console.log(problems.length ? `${problems.length} @media rule(s) overridden by a later rule` : 'No @media rule is overridden by a later rule.');
  process.exitCode = problems.length ? 1 : 0;
}
