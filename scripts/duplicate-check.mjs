// A second copy of code that is already there. "Parallel path missed" is the most common cause of
// bugs found in review, and one way it happens is a fix that writes its own copy of a helper or a
// word list instead of using (or fixing) the one that exists: a crop helper without the first one's
// NaN guard (#1316), a shorter list of reference words beside the full one (#1282), each Office reader
// with its own on/off and byte-order-mark code (2026-12-20). This reads the functions and string
// lists a branch adds under src/ and fails when one closely matches one already in src/:
//   - a function (or method, or arrow function) of at least MIN_TOKENS tokens whose token shingles
//     (names and literals made alike, so a renamed copy still matches) overlap another's by
//     SAME_CODE or more of both together, or lie SAME_PART or more inside it when the two are near
//     in size (a copy with a guard left out, or one added);
//   - a list of at least MIN_WORDS string literals (an array, or a Set made from one) that shares
//     at least MIN_SHARED of its strings with another list, and SAME_WORDS or more of the two
//     lists' strings together.
// Two new pieces that copy each other count too (the later one is named).
// Use or extend the one that is there. Where the copy is meant (a reader for another format that
// must not change with the first), say so on the line or the line above: `// duplicate-ok: <why>`.
//   node scripts/duplicate-check.mjs [<base>]      (base: origin/staging; run by npm run precheck)
// Only the lines the branch adds count, so code that was there before stays as it is.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { isMain } from './is-main.mjs';
import { addedLines } from './smiles-citation-check.mjs';

export const MIN_TOKENS = 60;
export const SHINGLE = 12;
export const SAME_CODE = 0.8;
export const SAME_PART = 0.9;
export const NEAR_SIZE = 0.7;
export const MIN_WORDS = 5;
export const SAME_WORDS = 0.6;
export const MIN_SHARED = 8;
const OK = /\/\/\s*duplicate-ok:\s*\S/;

/**
 * A parsed file's tokens, each with where it starts: names, strings and numbers made alike,
 * keywords and punctuation kept. The scanner alone can't tell the "}" that goes on with a template
 * string, or the "/" that starts a regular expression, from the plain ones; the parsed tree says
 * where those are.
 */
function fileTokens(sf) {
  const again = new Map();
  const visit = (node) => {
    if (node.kind === ts.SyntaxKind.RegularExpressionLiteral || node.kind === ts.SyntaxKind.TemplateMiddle || node.kind === ts.SyntaxKind.TemplateTail) again.set(node.getStart(sf), node.kind);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  const sc = ts.createScanner(ts.ScriptTarget.Latest, true, sf.languageVariant, sf.text);
  const toks = [], starts = [];
  for (let k = sc.scan(); k !== ts.SyntaxKind.EndOfFileToken; k = sc.scan()) {
    const start = sc.getTokenStart(), as = again.get(start);
    if (as !== undefined) k = as === ts.SyntaxKind.RegularExpressionLiteral ? sc.reScanSlashToken() : sc.reScanTemplateToken(false);
    starts.push(start);
    if (k === ts.SyntaxKind.Identifier || k === ts.SyntaxKind.PrivateIdentifier) toks.push('I');
    else if (k === ts.SyntaxKind.StringLiteral || k === ts.SyntaxKind.NoSubstitutionTemplateLiteral || (k >= ts.SyntaxKind.TemplateHead && k <= ts.SyntaxKind.TemplateTail)) toks.push('S');
    else if (k === ts.SyntaxKind.NumericLiteral || k === ts.SyntaxKind.BigIntLiteral) toks.push('N');
    else if (k === ts.SyntaxKind.RegularExpressionLiteral) toks.push('R');
    else toks.push(String(k));
  }
  return { toks, starts };
}

/** How many of `starts` (in order) come before `pos`. */
function before(starts, pos) {
  let lo = 0, hi = starts.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (starts[mid] < pos) lo = mid + 1; else hi = mid; }
  return lo;
}

/** A piece of code as tokens (fileTokens). */
export function tokens(text) {
  return fileTokens(ts.createSourceFile('a.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)).toks;
}

/** The set of SHINGLE-token runs of a token list, as strings. */
export function shingles(toks, k = SHINGLE) {
  const out = new Set();
  for (let i = 0; i + k <= toks.length; i++) out.add(toks.slice(i, i + k).join(' '));
  return out;
}

const fnName = (node, sf) => {
  if (node.name) return node.name.getText(sf);
  const p = node.parent;
  if (p && (ts.isVariableDeclaration(p) || ts.isPropertyAssignment(p) || ts.isPropertyDeclaration(p)) && p.name) return p.name.getText(sf);
  return '(anonymous)';
};

/** Functions and string lists of one file, with the line each starts on (1-based). */
export function pieces(path, code) {
  const sf = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const lines = code.split('\n');
  const lineOf = (pos) => sf.getLineAndCharacterOfPosition(pos).line + 1;
  const okAt = (line) => OK.test(lines[line - 1] ?? '') || OK.test(lines[line - 2] ?? '');
  const fns = [], lists = [];
  const { toks: all, starts } = fileTokens(sf);
  const visit = (node) => {
    if ((ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node) || ts.isArrowFunction(node) || ts.isFunctionExpression(node)) && node.body) {
      const toks = all.slice(before(starts, node.body.getStart(sf)), before(starts, node.body.end));
      if (toks.length >= MIN_TOKENS) {
        const line = lineOf(node.getStart(sf));
        // (a declaration's own line, or the line of the statement an arrow function is assigned in)
        let stmt = node;
        while (stmt.parent && !ts.isSourceFile(stmt.parent) && !ts.isBlock(stmt.parent) && !ts.isClassLike(stmt.parent)) stmt = stmt.parent;
        const stmtLine = lineOf(stmt.getStart(sf));
        fns.push({ path, name: fnName(node, sf), line, end: lineOf(node.end), size: toks.length, sh: shingles(toks), ok: okAt(line) || okAt(stmtLine) });
      }
    }
    if (ts.isArrayLiteralExpression(node) && node.elements.length >= MIN_WORDS && node.elements.every((e) => ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e))) {
      const line = lineOf(node.getStart(sf));
      let stmt = node;
      while (stmt.parent && !ts.isSourceFile(stmt.parent) && !ts.isBlock(stmt.parent) && !ts.isClassLike(stmt.parent)) stmt = stmt.parent;
      const words = new Set(node.elements.map((e) => e.text));
      if (words.size >= MIN_WORDS) lists.push({ path, line, end: lineOf(node.end), words, ok: okAt(line) || okAt(lineOf(stmt.getStart(sf))) });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return { fns, lists };
}

/** Whether a piece is new on the branch: most of its lines were added. */
export function isNew(piece, added) {
  if (!added) return false;
  let n = 0;
  for (let l = piece.line; l <= piece.end; l++) if (added.has(l)) n++;
  return n * 2 > piece.end - piece.line + 1;
}

/** The problems: each new function or list that closely matches one that is not itself new. */
export function problems(all, addedByFile) {
  const out = [];
  const newOf = (p) => isNew(p, addedByFile.get(p.path));
  const fns = all.flatMap((f) => f.fns), lists = all.flatMap((f) => f.lists);
  // (an index from shingle to the functions that have it, so each new one is compared only with those that share something)
  const index = new Map();
  fns.forEach((f, i) => { for (const s of f.sh) { let a = index.get(s); if (!a) index.set(s, (a = [])); a.push(i); } });
  // (a function and one inside it are not copies of each other)
  const nested = (a, b) => a.path === b.path && ((a.line <= b.line && a.end >= b.end) || (b.line <= a.line && b.end >= a.end));
  fns.forEach((f, i) => {
    if (f.ok || !newOf(f)) return;
    const shared = new Map();
    for (const s of f.sh) for (const j of index.get(s) ?? []) if (j !== i) shared.set(j, (shared.get(j) ?? 0) + 1);
    let best = null;
    for (const [j, n] of shared) {
      const g = fns[j];
      // (two new pieces: only the later one is named, once)
      if ((newOf(g) && j > i) || nested(f, g)) continue;
      const jac = n / (f.sh.size + g.sh.size - n);
      const small = Math.min(f.sh.size, g.sh.size), part = n / small;
      const score = jac >= SAME_CODE ? jac : part >= SAME_PART && small / Math.max(f.sh.size, g.sh.size) >= NEAR_SIZE ? part : 0;
      if (score && (!best || score > best.score)) best = { g, score };
    }
    if (best) out.push(`${f.path}:${f.line}: ${f.name} is ${Math.round(best.score * 100)}% the same as ${best.g.name} at ${best.g.path}:${best.g.line}: use or extend that one (or say why not: // duplicate-ok: <why>)`);
  });
  lists.forEach((l, i) => {
    if (l.ok || !newOf(l)) return;
    let best = null;
    lists.forEach((m, j) => {
      if (m === l || (newOf(m) && j > i)) return;
      let n = 0;
      for (const w of l.words) if (m.words.has(w)) n++;
      if (n >= MIN_SHARED && n / (l.words.size + m.words.size - n) >= SAME_WORDS && (!best || n > best.n)) best = { m, n };
    });
    if (best) out.push(`${l.path}:${l.line}: a list of ${l.words.size} words, ${best.n} of them already in the list at ${best.m.path}:${best.m.line}: use or extend that one (or say why not: // duplicate-ok: <why>)`);
  });
  return out;
}

function walk(dir, root, out = []) {
  if (!existsSync(dir)) return out;
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    const rel = relative(root, p).replace(/\\/g, '/');
    if (n === 'node_modules' || rel === 'src/vendor') continue;
    if (statSync(p).isDirectory()) walk(p, root, out);
    else if (/\.(ts|tsx)$/.test(n) && !n.endsWith('.d.ts')) out.push(rel);
  }
  return out;
}

export function main(argv = process.argv.slice(2)) {
  const base = argv[0] ?? 'origin/staging';
  const root = process.cwd();
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 256 << 20 });
  try { git('rev-parse', '--verify', '-q', base); } catch { console.error(`No ${base} here: run git fetch origin staging (or name the base).`); return 2; }
  const from = git('merge-base', base, 'HEAD').trim();
  const added = new Map([...addedLines(git('diff', '-U0', '-M', '--diff-filter=AMR', from, '--', 'src/'))].map(([p, ls]) => [p, new Set(ls)]));
  for (const p of git('ls-files', '--others', '--exclude-standard', '--', 'src/').split('\n').filter(Boolean)) {
    if (/\.(ts|tsx)$/.test(p) && existsSync(p)) added.set(p, new Set(readFileSync(p, 'utf8').split('\n').map((_, i) => i + 1)));
  }
  if (![...added.values()].some((s) => s.size)) { console.log('Duplicates: the branch adds no code under src/.'); return 0; }
  const all = walk(join(root, 'src'), root).map((p) => pieces(p, readFileSync(p, 'utf8')));
  const out = problems(all, added);
  if (out.length) {
    console.log(`Duplicates: ${out.length} new piece${out.length === 1 ? '' : 's'} of code already written elsewhere:\n  ${out.join('\n  ')}`);
    return 1;
  }
  console.log('Duplicates: nothing the branch adds under src/ copies code that is already there.');
  return 0;
}

if (isMain(import.meta.url)) process.exitCode = main();
