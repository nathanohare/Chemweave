// End-anchored trims written as a regular expression: `/\s+$/`, `/\n+$/`, `/ +$/`, `/[. ]+$/`. The
// engine tries such a pattern from each character of a run and looks to the end of the text each
// time, so a run of tens of thousands of spaces or line breaks in pasted text or a file that is not at
// its end takes seconds (coordinators' batch of damaged or hostile files). Take them off with
// `trimEnd()`, or `trimEndChars`, `trimChars`, `trimEndWhere`, `trimEndNewlines` and `trimEndSpaces` from src/text/space-runs.ts,
// which read the run once. A pattern counts when any of its alternatives is such a trim (`/^\n+|\n+$/`,
// `/(?:\s|x)+$/`). KNOWN holds those there were when the check began or was widened to alternatives
// and groups, per file; every one has since been converted, so no file may have one.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

const ROOT = join(__dirname, '..');

/** End-anchored trims per file that are still to convert: none. */
export const KNOWN: Record<string, number> = {};

/** Where the atom of a pattern's source that starts at `i` ends: an escape, a bracketed set, a group, or one character. */
function atomEnd(src: string, i: number): number {
  if (src[i] === '\\') return i + (/^\\(?:[pPu]\{[^}]*\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[\s\S])/.exec(src.slice(i))?.[0].length ?? 1);
  if (src[i] === '[') {
    for (let j = i + 1; j < src.length; j++) { if (src[j] === '\\') j++; else if (src[j] === ']' && j > i + 1) return j + 1; }
    return src.length;
  }
  if (src[i] === '(') {
    let depth = 0;
    for (let j = i; j < src.length; j++) {
      if (src[j] === '\\') { j++; continue; }
      if (src[j] === '[') { j = atomEnd(src, j) - 1; continue; }
      if (src[j] === '(') depth++;
      else if (src[j] === ')' && --depth === 0) return j + 1;
    }
    return src.length;
  }
  return i + 1;
}

/** `src` split at its top-level `|`s. */
function alternatives(src: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (let i = 0; i < src.length;) {
    if (src[i] === '|') { out.push(src.slice(from, i)); from = ++i; continue; }
    i = atomEnd(src, i);
  }
  out.push(src.slice(from));
  return out;
}

/**
 * Whether `atom` matches one character: an escape (`\s`, `\.`, `\0`, `\p{L}`), a bracketed set, a plain character,
 * or a group of such alternatives (`(?:\s|x)`).
 */
function oneChar(atom: string): boolean {
  if (/^\\[^bB1-9k]/.test(atom) || (atom.length === 1 && !'()[]|^$+*?{}\\'.includes(atom)) || (atom.startsWith('[') && atomEnd(atom, 0) === atom.length)) return true;
  const g = /^\((?:\?:)?([\s\S]*)\)$/.exec(atom);
  return !!g && atomEnd(atom, 0) === atom.length && alternatives(g[1]).every((a) => a !== '' && atomEnd(a, 0) === a.length && oneChar(a));
}

/**
 * A pattern with an alternative that is one character, a bracketed set or a group of them, repeated
 * to the end: `/\s+$/`, `/[ .]*$/u`, `/^\n+|\n+$/`, `/(?:\s|x)+$/`.
 */
function isEndTrim(literal: string): boolean {
  const m = /^\/([\s\S]*)\/[a-z]*$/.exec(literal);
  if (!m) return false;
  return alternatives(m[1]).some((alt) => {
    if (!/[+*]\$$/.test(alt)) return false;
    const atom = alt.slice(0, -2);
    return atom !== '' && atomEnd(atom, 0) === atom.length && oneChar(atom);
  });
}

/** The lines (from 1) of the end-anchored trims in `code`. */
export function endTrims(path: string, code: string): number[] {
  if (!code.includes('$/')) return [];
  const sf = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: number[] = [];
  const visit = (node: ts.Node): void => {
    if (node.kind === ts.SyntaxKind.RegularExpressionLiteral && isEndTrim(node.getText(sf))) out.push(sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (n === 'vendor' || n === 'node_modules') continue;
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(n) && !/\.d\.ts$/.test(n)) out.push(p);
  }
  return out;
}

describe('end-anchored trims', () => {
  it('no file gains one, and the known list only shrinks', () => {
    const found: Record<string, number[]> = {};
    for (const p of walk(join(ROOT, 'src'))) {
      const path = relative(ROOT, p).replace(/\\/g, '/');
      const lines = endTrims(path, readFileSync(p, 'utf8'));
      if (lines.length) found[path] = lines;
    }
    const problems: string[] = [];
    for (const [path, lines] of Object.entries(found)) {
      const was = KNOWN[path] ?? 0;
      if (lines.length > was) problems.push(`${path}: ${lines.length} end-anchored trim(s) (${was} allowed), at line(s) ${lines.join(', ')}: use trimEnd() or a helper from src/text/space-runs.ts`);
    }
    for (const [path, was] of Object.entries(KNOWN)) {
      const n = found[path]?.length ?? 0;
      if (n < was) problems.push(`${path} now has ${n} end-anchored trim(s), not ${was}: lower its number in KNOWN (the list only shrinks)`);
    }
    expect(problems).toEqual([]);
    // (it parses every source file: about 10 s alone, several times that on a machine under load)
  }, 300_000);

  it('finds the trims, and not patterns that only end at the end', () => {
    const code = [
      "a.replace(/\\s+$/, '');",
      "a.replace(/\\n+$/, '');",
      "a.replace(/ *$/, '');",
      "a.replace(/[. ]+$/u, '');",
      "a.replace(/[\\]x]+$/, '');",
      "/^\\s*$/.test(a);",
      "/\\d+$/.test(a);",
      "a.replace(/x\\s+$/, '');",
      "const s = '/\\s+$/';",
      "a.replace(/^\\n+|\\n+$/g, '');",
      "a.replace(/(?:\\s|x)+$/, '');",
      "a.replace(/^\\s+|[ \\t]*$/g, '');",
      "a.replace(/(?:ab)+$/, '');",
      "a.replace(/a|\\d+$/, '');",
      "a.replace(/\\.+$/, '');",
      "a.replace(/-+$/, '');",
      "a.replace(/\\p{L}*$/u, '');",
      "/\\+$/.test(a); /\\*$/.test(a);", // one plus or star at the end, not a repeat
    ].join('\n');
    expect(endTrims('a.ts', code)).toEqual([1, 2, 3, 4, 5, 7, 10, 11, 12, 14, 15, 16, 17]);
  });
});
