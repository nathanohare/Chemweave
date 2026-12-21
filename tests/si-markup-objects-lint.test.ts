// A line of an SI text that places a figure, table or picture is found one way: read with parseMarkup
// (src/si/markup.ts), which knows an alignment may come before the marker and that an escaped one is
// text. Code that looked for "!figure{" at the start of the line on its own missed every aligned one:
// deleting such a figure left its line in the text, to print as a missing picture. This fails when a
// file under src/ looks for a marker by hand: startsWith('!figure{') and the like, a comparison with
// a string that starts with one, or a regular expression with one in it. ALLOWED says where that is right, and why.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

const ROOT = join(__dirname, '..');
const ALLOWED: Record<string, number> = {
  // the reader itself: OBJECT
  'src/si/markup.ts': 1,
  // PLACEHOLDER: the lines Import SI has just written for itself, before they are a section's text
  'src/si/si-import-apply.ts': 1,
  // every ID named anywhere in the texts, in text that only looks like a marker too, so a restored figure's new ID is none of them
  'src/si/trash.ts': 1,
};

const LOOKS = new Set(['startsWith', 'endsWith', 'includes', 'indexOf', 'lastIndexOf', 'split', 'search', 'match']);

const EQUALS = new Set([ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken]);
/** A string's or template's source that starts with an object's marker. */
const MARKER = /^.!(?:image|figure|table)\{/;

/** The lines of `code` that look for an object's marker by hand. */
export function markerLooks(path: string, code: string): number[] {
  if (!/figure|table|image/.test(code) || !code.includes('!')) return [];
  const sf = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true);
  const out: number[] = [];
  const at = (n: ts.Node): void => { out.push(sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1); };
  const visit = (n: ts.Node): void => {
    if (n.kind === ts.SyntaxKind.RegularExpressionLiteral && /!(?:\((?:\?:|\?<\w+>)?)?(?:image|figure|table)[^{]*\\?\{/.test(n.getText(sf))) at(n);
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && LOOKS.has(n.expression.name.text)
      && n.arguments[0] && (ts.isStringLiteral(n.arguments[0]) || ts.isNoSubstitutionTemplateLiteral(n.arguments[0]) || ts.isTemplateExpression(n.arguments[0]))
      && MARKER.test(n.arguments[0].getText(sf))) at(n);
    if (ts.isBinaryExpression(n) && EQUALS.has(n.operatorToken.kind) && [n.left, n.right].some((x) => (ts.isStringLiteral(x) || ts.isNoSubstitutionTemplateLiteral(x) || ts.isTemplateExpression(x)) && MARKER.test(x.getText(sf)))) at(n);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (n === 'vendor') continue;
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.ts$/.test(n) && !/\.d\.ts$/.test(n)) out.push(p);
  }
  return out;
}

describe('the figures and tables of an SI text', () => {
  it('are found with parseMarkup, never by their marker', () => {
    const problems: string[] = [];
    const left = { ...ALLOWED };
    for (const p of walk(join(ROOT, 'src'))) {
      const path = relative(ROOT, p).replace(/\\/g, '/');
      const lines = markerLooks(path, readFileSync(p, 'utf8'));
      if (lines.length !== (left[path] ?? 0)) problems.push(`${path}: ${lines.length} place(s) look for a figure's or table's marker by hand (${left[path] ?? 0} allowed), at line(s) ${lines.join(', ')}: read the line with parseMarkup (src/si/markup.ts)`);
      delete left[path];
    }
    expect([...problems, ...Object.keys(left).map((k) => `${k} is gone: take it off ALLOWED`)]).toEqual([]);
  }, 60_000);

  it('the check finds the ways to look for one by hand', () => {
    expect(markerLooks('a.ts', "const a = line.startsWith('!figure{');\nconst b = t.includes(`!table{${id}}`);\nconst c = /^!(?:figure|table)\\{([^}]*)\\}/;\nconst d = /!image\\{/;")).toEqual([1, 2, 3, 4]);
    expect(markerLooks('a.ts', "const a = line.slice(0, 8) === '!figure{';\nconst b = `!table{${id}}` !== line;\nconst c = line == '!image{x}';\nconst d = kind === 'figure';")).toEqual([1, 2, 3]);
    expect(markerLooks('a.ts', "const a = `!figure{${id}}`;\nconst b = parseMarkup(line)[0].figure;\nif (!figure) { x(); }")).toEqual([]);
  });
});
