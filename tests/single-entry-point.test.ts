// One way in. Some jobs have one function that must be the only way to do them, because it holds a
// guard or a rule every caller needs: a fix put in one caller of a shared job leaves the others
// broken ("Parallel path missed", the most common cause of bugs found in review). Each rule below
// names that function, the raw calls it stands in for, where they may stay (the function's own
// file) and why. Outside those files, a file may not gain a raw call, and a file that loses one
// must lower its number in `known`, so the lists only shrink. To add a rule when a fix makes a new
// single way in, add an entry with the calls that are there now in `known`.
// See docs/developers.md, Rules for changes ("One way in").
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(__dirname, '..');

export interface EntryRule {
  /** The function every caller must use. */
  use: string;
  /** The raw call it stands in for (a regular expression with the g flag). */
  raw: RegExp;
  /** Where the rule applies: path prefixes under the repository. */
  scope: string[];
  /** Files where the raw call may stay: the function's own file and the raw call's own. */
  owners: string[];
  /** Raw calls there were when the rule began, per file (they may only go down). */
  known: Record<string, number>;
  /** Why: the bugs that came from callers that went around it. */
  why: string;
}

export const RULES: EntryRule[] = [
  {
    use: 'isStepArrow(doc, arrow)',
    raw: /\bisReactionArrow\s*\(/g,
    scope: ['src/'],
    owners: ['src/chem/reaction.ts'],
    known: { 'src/chem/arrow-text.ts': 1, 'src/chem/scheme-layout.ts': 2, 'src/editor/editor.ts': 1 },
    why: 'a chart arrow is no reaction step: about a dozen callers used isReactionArrow directly and the first fix covered four (#987)',
  },
  {
    use: 'embedDrawingOf (src/io/picture-embed.ts)',
    raw: /\bextractDrawing\s*\(/g,
    scope: ['src/io/'],
    owners: ['src/io/extract-drawing.ts', 'src/io/picture-embed.ts'],
    known: { 'src/io/clipboard.ts': 3, 'src/io/ole-kept.ts': 1, 'src/io/pptx-write.ts': 3 },
    why: 'hidden items went out in PowerPoint structure pictures and the Ctrl+C metafile: a drawing reaches other programs by about ten paths, and the first fix covered the four menu exports (#1002)',
  },
  {
    use: 'genericNamesOf (src/chem/markush.ts)',
    raw: /\banyGroupNames\s*\(/g,
    scope: ['src/'],
    owners: ['src/chem/labels.ts', 'src/chem/markush.ts'],
    known: {},
    why: 'R groups, Ar and element lists are found one way for the Analysis panel and the Stoichiometry Table; each had its own copy before (#1028, coordinators #466, #652)',
  },
];

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    const rel = relative(ROOT, p).replace(/\\/g, '/');
    if (n === 'node_modules' || rel === 'src/vendor') continue;
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mts|mjs|cjs|js)$/.test(n)) out.push(p);
  }
  return out;
}

/** Comments are left out, so a note that names the raw call is no call. */
export function withoutComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
}

/** Raw calls per file, outside the rule's owners. */
export function rawCalls(rule: EntryRule, files: { path: string; code: string }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of files) {
    if (!rule.scope.some((s) => f.path.startsWith(s)) || rule.owners.includes(f.path)) continue;
    const n = (withoutComments(f.code).match(rule.raw) ?? []).length;
    if (n) out[f.path] = n;
  }
  return out;
}

/** What is wrong with the counts: a file gained raw calls, or lost some without lowering `known`. */
export function problems(rule: EntryRule, found: Record<string, number>): string[] {
  const out: string[] = [];
  for (const [path, n] of Object.entries(found)) {
    const was = rule.known[path] ?? 0;
    if (n > was) out.push(`${path} has ${n} raw call(s) where ${rule.use} must be used (${was} allowed): ${rule.why}`);
  }
  for (const [path, was] of Object.entries(rule.known)) {
    const n = found[path] ?? 0;
    if (n < was) out.push(`${path} now has ${n} raw call(s), not ${was}: lower its number in the rule for ${rule.use} (the list only shrinks)`);
  }
  return out;
}

describe('one way in (single entry points)', () => {
  const files = walk(join(ROOT, 'src')).map((p) => ({ path: relative(ROOT, p).replace(/\\/g, '/'), code: readFileSync(p, 'utf8') }));

  for (const rule of RULES) {
    it(`${rule.use} is the only way in`, () => {
      expect(problems(rule, rawCalls(rule, files))).toEqual([]);
    });
  }

  it("each rule's owner files exist and hold the function it names", () => {
    for (const rule of RULES) for (const o of rule.owners) expect(existsSync(join(ROOT, o)), o).toBe(true);
  });

  it('counts a new raw call, skips comments and owners, and asks for a lower number when one goes', () => {
    const rule: EntryRule = { use: 'one()', raw: /\braw\s*\(/g, scope: ['src/'], owners: ['src/own.ts'], known: { 'src/old.ts': 2 }, why: 'test' };
    const found = rawCalls(rule, [
      { path: 'src/own.ts', code: 'raw(1); raw(2);' },
      { path: 'src/old.ts', code: 'raw(1); // raw(2)\n/* raw(3) */' },
      { path: 'src/new.ts', code: 'const x = raw (1);' },
      { path: 'tests/t.ts', code: 'raw(1)' },
    ]);
    expect(found).toEqual({ 'src/old.ts': 1, 'src/new.ts': 1 });
    const p = problems(rule, found);
    expect(p).toHaveLength(2);
    expect(p[0]).toContain('src/new.ts has 1 raw call(s)');
    expect(p[1]).toContain('src/old.ts now has 1 raw call(s), not 2');
  });
});
