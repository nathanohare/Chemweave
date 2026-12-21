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

/** The problems in the lines a diff of changes/ (`git diff -U0`) adds: [{ file, text, rule, found, use }]. */
export function addedWordingProblems(diff) {
  const out = [];
  let file = '', header = true;
  for (const l of diff.split('\n')) {
    if (l.startsWith('diff --git ')) { header = true; file = ''; continue; }
    if (header && l.startsWith('+++ ')) { file = l.slice(4).replace(/^b\//, ''); continue; }
    if (l.startsWith('@@')) { header = false; continue; }
    if (header || !l.startsWith('+') || !/^changes\/[^/]+\.md$/.test(file) || file === 'changes/README.md') continue;
    for (const e of parseChangeFile(l.slice(1), file).entries) {
      if (e.type === 'Under the hood') continue;
      for (const p of checkText(e.text.replace(/\*+/g, ''))) if (p.rule !== 'S27') out.push({ file, text: e.text, ...p });
    }
  }
  return out;
}

export function main(base = 'origin/staging') {
  const bad = addedWordingProblems(execFileSync('git', ['diff', '-U0', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', `${base}...HEAD`, '--', 'changes/'], { encoding: 'utf8', maxBuffer: 64 << 20 }));
  for (const p of bad) console.error(`${p.file}: ${p.rule}: "${p.found}" (use ${p.use})  in: ${p.text.length > 100 ? p.text.slice(0, 97) + '…' : p.text}`);
  if (!bad.length) console.log('The wording of the added change-file lines is fine.');
  return bad.length ? 1 : 0;
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv[2]);
