// Windows High Contrast (forced-colors: active) drops box-shadow and gives every border and
// background the same color, focused or not, so keyboard focus drawn only with those can't be seen
// there. An outline is kept: even `outline: 2px solid transparent`, which can't be seen in the
// ordinary themes. This check finds
//   - a :focus, :focus-visible or :focus-within rule that takes the outline away, and
//   - an `outline: none` on something with no focus rule that gives it one back,
// in the style sheets, and an `outline: none` written into an element's own style in the app's code
// (which no focus rule can override).
//
//   node scripts/focus-outline-check.mjs            checks src/app.css, the <style> in the HTML pages and src/**/*.ts
//   node scripts/focus-outline-check.mjs file.css   checks those style sheets
//
// It compares selectors as written: `.row:focus-visible` gives `.row` its outline back, a rule for
// another selector that matches the same element does not. tests/focus-outline.test.ts runs it in CI.

import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { SHEETS, cssOf, rulesOf } from './css-order-check.mjs';
import { isMain } from './is-main.mjs';

/** Where no outline is needed, with why: what has the focus shows it another way in high contrast too. */
export const NO_OUTLINE_NEEDED = {
  '.label-input': 'typing an atom label: the caret',
  '.text-input': 'the hidden field behind a caption being typed: the caret is drawn on the drawing',
  '#notes': 'speaker notes: the caret',
  '.present': 'the slide show fills the screen',
  '.sh-scroll': 'the cells: the active cell is drawn',
  '.sh-input': 'typing in a cell: the caret',
  '.sh-object-text': 'typing in an object on a sheet: the caret',
  '.doc-scroll': 'the document: the caret',
  '.dash': 'the dashboard: the picked tile has an outline',
  '.sh-note-input': 'typing a cell note: the caret',
  '.gw-page': 'the page of the User Guide, read and scrolled',
  '.an-path-draw': 'drawing a motion path with the mouse, over the whole slide',
  '.ai-bar textarea': 'typing to the Assistant: the caret',
  '.template-window:focus': 'a whole window, focused as it opens',
  'dialog.settings-window:focus': 'a whole window, focused as it opens',
};

const FOCUS = [':focus-visible', ':focus-within', ':focus'];
/** A selector without what is inside its :not(), whose :focus is where the rule does NOT apply. */
const withoutNot = (sel) => {
  let out = '', depth = 0;
  for (let i = 0; i < sel.length; i++) {
    if (!depth && sel.startsWith(':not(', i)) { depth = 1; i += 4; continue; }
    if (depth) { if (sel[i] === '(') depth++; else if (sel[i] === ')') depth--; continue; }
    out += sel[i];
  }
  return out;
};
const hasFocus = (sel) => FOCUS.some((f) => sel.includes(f));

/** What a rule does to the outline: 'none', 'some', or null when it leaves it alone. */
function outlineOf(rule) {
  let got = null;
  for (const { prop, value } of rule.decls) {
    if (prop !== 'outline' && prop !== 'outline-style' && prop !== 'outline-width') continue;
    const v = value.replace(/!\s*important\s*$/i, '').trim().toLowerCase().split(/\s+/);
    got = v.some((x) => x === 'none' || x === 'hidden' || x === '0' || x === '0px') ? 'none' : 'some';
  }
  return got;
}

/** The problems in a style sheet, each a string naming the file, the line and the selector. */
export function focusProblems(css, name = 'style sheet', fine = NO_OUTLINE_NEEDED) {
  const rules = rulesOf(css);
  const given = rules.filter((r) => outlineOf(r) === 'some').flatMap((r) => r.selectors);
  const problems = [];
  for (const r of rules) {
    if (outlineOf(r) !== 'none') continue;
    const withFocus = r.selectors.some((s) => hasFocus(withoutNot(s)));
    for (const sel of r.selectors) {
      if (Object.hasOwn(fine, sel)) continue;
      const focused = hasFocus(withoutNot(sel));
      // (`.card:hover, .card:focus-visible`: the focus is what is said)
      if (withFocus && !focused) continue;
      // (`:focus:not(:focus-visible)`: only the mouse's focus loses its outline)
      if (focused && sel.includes(':not(:focus-visible)')) continue;
      if (focused) problems.push(`${name}:${r.line}: ${sel} takes the focus outline away: write "outline: 2px solid transparent", which high contrast shows`);
      else if (!given.some((g) => FOCUS.some((f) => g.includes(sel + f)))) problems.push(`${name}:${r.line}: ${sel} has no outline, and no focus rule gives it one: add ${sel}:focus-visible { outline: 2px solid … } (transparent when the focus is drawn another way)`);
    }
  }
  return problems;
}

/** `outline: none` in the styles the app's code writes (style: '…', style="…", .style.outline = 'none'). */
export function inlineProblems(source, name) {
  const out = [];
  source.split('\n').forEach((line, i) => {
    if (/style[^\n]*\boutline\s*[:=]\s*['"]?(?:none\b|0(?![.\d]))/.test(line)) out.push(`${name}:${i + 1}: an element's own style takes its outline away, which no focus rule can give back: put it in src/app.css`);
  });
  return out;
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The problems in the app's style sheets and code. */
export function checkApp(root = ROOT) {
  const sheets = SHEETS.flatMap((f) => focusProblems(cssOf(readFileSync(join(root, f), 'utf8'), f), f));
  const code = readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf8' }).map((f) => f.replace(/\\/g, '/')).filter((f) => f.endsWith('.ts'));
  return [...sheets, ...code.flatMap((f) => inlineProblems(readFileSync(join(root, 'src', f), 'utf8'), `src/${f}`))];
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2);
  const problems = args.length ? args.flatMap((f) => focusProblems(cssOf(readFileSync(f, 'utf8'), f), f)) : checkApp();
  for (const p of problems) console.log(p);
  console.log(problems.length ? `${problems.length} place(s) where high contrast shows no keyboard focus` : 'Every focus style keeps an outline for high contrast.');
  process.exitCode = problems.length ? 1 : 0;
}
