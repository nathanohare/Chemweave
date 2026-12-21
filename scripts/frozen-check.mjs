// The frozen prints in tests/frozen-prints.test.ts are what files saved by earlier builds hold, so
// a value there may be added to but never edited or deleted: a change to how a print is worked out
// must keep accepting the old one (a version mark) and add the new one beside it. This compares the
// file with the base and fails when a frozen value is gone.
//   node scripts/frozen-check.mjs [<base>]      (base: origin/staging)
// Run by npm run precheck.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { isMain } from './is-main.mjs';

export const FILE = 'tests/frozen-prints.test.ts';

/** The values in each `frozen: [...]` list of a file's text. */
export function frozenValues(text) {
  const out = [];
  // (string-aware: a value can hold brackets of its own, as a paragraph signature's '["bullet",1,…]')
  for (const m of text.matchAll(/\bfrozen\s*:\s*\[((?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|\s|,)*)\]/g)) {
    for (const v of m[1].matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)) out.push(v[1] ?? v[2]);
  }
  return out;
}

/** The frozen values in `before` that `after` no longer has. */
export function lostFrozen(before, after) {
  const now = new Set(frozenValues(after));
  return frozenValues(before).filter((v) => !now.has(v));
}

export function main(argv = process.argv.slice(2)) {
  const base = argv[0] ?? 'origin/staging';
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  let from;
  try { from = git('merge-base', base, 'HEAD').trim(); }
  catch { console.error(`No ${base} here, or no common start with it: run git fetch origin staging (or name the base).`); return 2; }
  let before;
  try { git('cat-file', '-e', `${from}:${FILE}`); before = git('show', `${from}:${FILE}`); }
  catch { console.log(`Frozen prints: ${FILE} is new on this branch (nothing to compare).`); return 0; }
  if (!existsSync(FILE)) { console.error(`Frozen prints: ${FILE} was deleted; it holds what people's files hold, so put it back.`); return 1; }
  const lost = lostFrozen(before, readFileSync(FILE, 'utf8'));
  if (lost.length) {
    console.error(`Frozen prints: ${lost.length} value(s) edited or deleted in ${FILE}: ${lost.join(', ')}. Files saved by earlier builds hold these; keep them, make the matcher still accept them, and add the new value beside them.`);
    return 1;
  }
  console.log('Frozen prints: every frozen value is still there.');
  return 0;
}

if (isMain(import.meta.url)) process.exitCode = main();
