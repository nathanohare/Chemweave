// The UI wording rules (docs/ui-style.md, scripts/lint-ui-text.mjs) on the change-file lines a branch
// adds: they become the release notes and Help ▸ What's New, which people read as they read the app.
//   node scripts/change-wording-check.mjs [<base>]     (origin/staging if left out)
// Only added lines: hundreds of older ones, released or on their way, were written before this check.
// "Under the hood" lines are for contributors and are not checked, nor are formulas' subscripts (S27):
// a change file quotes labels as they are typed (CH2CH2).
import { execFileSync } from 'node:child_process';
import { isMain } from './is-main.mjs';
import { parseChangeFile } from './changelog.mjs';
import { checkText } from './lint-ui-text.mjs';

/**
 * A change file's lines without its comments, each with the file's lines it covers ([first, last]): more than one
 * where a comment inside it runs over lines. (What is left of a comment never closed is all comment.)
 */
function linesOutsideComments(text) {
  const s = text.replace(/\0/g, '').replace(/<!--[\s\S]*?(?:-->|$)/g, (c) => c.replace(/[^\n]/g, '').replace(/\n/g, '\0'));
  let at = 1;
  return s.split('\n').map((l) => {
    const first = at, last = at + l.split('\0').length - 1;
    at = last + 1;
    return { text: l.replace(/\0/g, ''), first, last };
  });
}

/**
 * The problems in the lines a diff of changes/ (`git diff -U0`) adds: [{ file, text, rule, found, use }].
 * `textOf(file)` is the whole file with the lines added: a comment may have opened on a line above.
 */
export function addedWordingProblems(diff, textOf) {
  const out = [], added = new Map();
  let file = '', header = true, line = 0;
  for (const l of diff.split('\n')) {
    if (l.startsWith('diff --git ')) { header = true; file = ''; continue; }
    if (header && l.startsWith('+++ ')) { file = l.slice(4).replace(/^b\//, ''); continue; }
    if (l.startsWith('@@')) { header = false; line = Number(/\+(\d+)/.exec(l)?.[1] ?? 1); continue; }
    if (header || !l.startsWith('+')) continue;
    if (/^changes\/[^/]+\.md$/.test(file) && file !== 'changes/README.md') added.set(file, (added.get(file) ?? new Set()).add(line));
    line++;
  }
  for (const [file, lines] of added) for (const l of linesOutsideComments(textOf(file))) {
    if (![...lines].some((n) => n >= l.first && n <= l.last)) continue;
    for (const e of parseChangeFile(l.text, file).entries) {
      if (e.type === 'Under the hood') continue;
      for (const p of checkText(e.text.replace(/\*+/g, ''))) if (p.rule !== 'S27') out.push({ file, text: e.text, ...p });
    }
  }
  return out;
}

export function main(base = 'origin/staging') {
  const bad = addedWordingProblems(execFileSync('git', ['diff', '-U0', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', `${base}...HEAD`, '--', 'changes/'], { encoding: 'utf8', maxBuffer: 64 << 20 }),
    (file) => execFileSync('git', ['show', `HEAD:${file}`], { encoding: 'utf8', maxBuffer: 64 << 20 }));
  for (const p of bad) console.error(`${p.file}: ${p.rule}: "${p.found}" (use ${p.use})  in: ${p.text.length > 100 ? p.text.slice(0, 97) + '…' : p.text}`);
  if (!bad.length) console.log('The wording of the added change-file lines is fine.');
  return bad.length ? 1 : 0;
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv[2]);
