// The frozen prints in tests/frozen-prints.test.ts are what files saved by earlier builds hold, so
// a value there may be added to but never edited or deleted: a change to how a print is worked out
// must keep accepting the old one (a version mark) and add the new one beside it. This compares the
// file with the base and fails when a frozen value is gone, or when it can't read a frozen list.
//   node scripts/frozen-check.mjs [<base>]      (base: origin/staging)
// Run by npm run precheck and by CI's build job (it needs the typescript package).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { isMain } from './is-main.mjs';

export const FILE = 'tests/frozen-prints.test.ts';

/**
 * The values in each `frozen: [...]` list of a file's text, read with TypeScript's own parser (so a
 * comment in a list, or a bracket in a value, changes nothing), and the lines of what it can't
 * read: a list that is not written out there, or an item that is not a plain string.
 */
export function readFrozen(text) {
  const { lists, unread } = readLists(text);
  return { values: lists.flatMap((l) => l.values), unread };
}

/** The same, a list at a time, with what each is of: the `what` beside it ('' where it has none). */
function readLists(text) {
  const sf = ts.createSourceFile(FILE, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const lists = [], unread = [];
  const cannot = (node) => unread.push(sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1);
  const bare = (e) => (ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isParenthesizedExpression(e) ? bare(e.expression) : e);
  const nameOf = (list) => {
    const p = list.parent.properties?.find((q) => ts.isPropertyAssignment(q) && (ts.isIdentifier(q.name) || ts.isStringLiteral(q.name)) && q.name.text === 'what');
    return p && ts.isStringLiteralLike(p.initializer) ? p.initializer.text : '';
  };
  const visit = (node) => {
    if ((ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) && node.name.text === 'frozen') {
      const list = ts.isPropertyAssignment(node) ? bare(node.initializer) : node;
      if (!ts.isArrayLiteralExpression(list)) cannot(node);
      else {
        const values = [];
        for (const e of list.elements) if (ts.isStringLiteralLike(e)) values.push(e.text); else cannot(e);
        lists.push({ what: nameOf(node), values });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return { lists, unread };
}

/**
 * The frozen values in `before` that `after` no longer has in the same list. A value is counted: one that
 * two lists hold is lost when only one of them still has it, also when another list gains it. A list whose
 * `what` is no longer there, or that has none, is the one new or nameless list of `after` that holds the
 * most of its values (each such list stands for one of them only): one given another name.
 */
export function lostFrozen(before, after) {
  const was = readLists(before).lists, now = readLists(after).lists;
  const missing = (list, from) => {
    const left = new Map();
    for (const v of from?.values ?? []) left.set(v, (left.get(v) ?? 0) + 1);
    return list.values.filter((v) => { const n = left.get(v) ?? 0; left.set(v, n - 1); return n <= 0; });
  };
  // (lists of one name are one: their values together)
  const named = (lists) => {
    const m = new Map();
    for (const l of lists) if (l.what) m.set(l.what, { what: l.what, values: [...(m.get(l.what)?.values ?? []), ...l.values] });
    return m;
  };
  const old = named(was), cur = named(now);
  const lost = new Map(), moved = [];
  for (const l of old.values()) { if (cur.has(l.what)) lost.set(l, missing(l, cur.get(l.what))); else moved.push(l); }
  moved.push(...was.filter((l) => !l.what));
  const free = [...[...cur.values()].filter((l) => !old.has(l.what)), ...now.filter((l) => !l.what)];
  // (the pairs that lose least first, so a list is not taken for another that has some of its values too)
  const pairs = moved.flatMap((l) => free.map((f) => ({ l, f, less: missing(l, f) }))).sort((a, b) => a.less.length - b.less.length || (b.l.values.length - b.less.length) - (a.l.values.length - a.less.length));
  const taken = new Set(), found = new Map();
  for (const { l, f, less } of pairs) if (!lost.has(l) && !taken.has(f)) { lost.set(l, less); taken.add(f); found.set(l, f); }
  // (and then any two lists that lose less in all with each other's: the closest pair first is not always the best for both)
  for (let better = true; better;) {
    better = false;
    for (const a of found.keys()) for (const b of moved) {
      if (a === b) continue;
      const fa = found.get(a), fb = found.get(b), a2 = fb ? missing(a, fb) : a.values, b2 = missing(b, fa);
      if (a2.length + b2.length >= lost.get(a).length + (lost.get(b) ?? b.values).length) continue;
      lost.set(a, a2); lost.set(b, b2); found.set(b, fa);
      if (fb) found.set(a, fb); else found.delete(a);
      better = true;
    }
  }
  return [...old.values(), ...was.filter((l) => !l.what)].flatMap((l) => lost.get(l) ?? l.values);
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
  const now = readFileSync(FILE, 'utf8');
  const { unread } = readFrozen(now);
  if (unread.length) {
    console.error(`Frozen prints: this check can't read the "frozen" list at line(s) ${unread.join(', ')} of ${FILE}, so it could not tell when a value there is lost. Write each list out there, as frozen: ['…', '…'].`);
    return 1;
  }
  const lost = lostFrozen(before, now);
  if (lost.length) {
    console.error(`Frozen prints: ${lost.length} value(s) edited, deleted or moved to another list in ${FILE}: ${lost.join(', ')}. Files saved by earlier builds hold these; keep them, make the matcher still accept them, and add the new value beside them.`);
    return 1;
  }
  console.log('Frozen prints: every frozen value is still there.');
  return 0;
}

if (isMain(import.meta.url)) process.exitCode = main();
