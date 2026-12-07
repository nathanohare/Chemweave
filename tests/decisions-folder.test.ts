// The decisions folder (tests/decisions/): one pinned test per maintainer decision that changes how
// the program behaves, so a fixer who never saw the decision can't undo it without a test failing.
// Decisions that lived only in notes and issues were broken again and again ("Spec unclear or
// missing": Ar as aryl #1028, salt counter-ions #1016, who owns a charge sign #987).
//
// A file is named after the issue or pull request that made the decision, `<number>-<what>.test.ts`,
// and starts with a "// Decision (...)" comment that says the decision in plain words and names that
// number (#<number>). To change a decision, change its test in the same pull request and say so; to
// add one, add a file. See docs/developers.md, Rules for changes ("Decisions").
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(__dirname, 'decisions');

/** What is wrong with a decision file's name or header. */
export function decisionProblems(name: string, code: string): string[] {
  const m = /^(\d+)-[a-z0-9]+(?:-[a-z0-9]+)*\.test\.ts$/.exec(name);
  if (!m) return [`${name}: name it <issue number>-<what>.test.ts (lower case, hyphens)`];
  // the comment block at the top of the file, after any test pragmas (// @vitest-environment …)
  const lines = code.split('\n');
  while (lines.length && /^\/\/\s*(?:@\S.*)?$/.test(lines[0])) lines.shift();
  const top = lines.slice(0, Math.max(0, lines.findIndex((l) => !l.startsWith('//')))).join('\n') || (lines.every((l) => l.startsWith('//')) ? lines.join('\n') : '');
  const out: string[] = [];
  if (!top.startsWith('// Decision (')) out.push(`${name}: start with a "// Decision (...)" comment saying the decision`);
  else if (![...top.matchAll(/#(\d+)/g)].some((x) => x[1] === m[1])) out.push(`${name}: its "// Decision" comment names #${m[1]}`);
  if (!/\bdescribe\(\s*['"`]decision: /.test(code)) out.push(`${name}: its describe block starts with "decision: "`);
  if (/\b(?:it|test|describe)\.(?:skip|todo)\b|\bx(?:it|describe)\(/.test(code)) out.push(`${name}: a decision test is never skipped or left to do`);
  if (!/\bexpect\(/.test(code)) out.push(`${name}: it checks something (an expect)`);
  return out;
}

describe('the decisions folder', () => {
  const entries = readdirSync(DIR).filter((n) => !n.startsWith('.'));
  const files = entries.filter((n) => !statSync(join(DIR, n)).isDirectory());

  it('holds files only (no folders)', () => {
    expect(entries.filter((n) => !files.includes(n))).toEqual([]);
  });

  it('holds decisions', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it('each file is named after its issue and says the decision', () => {
    expect(files.flatMap((n) => decisionProblems(n, readFileSync(join(DIR, n), 'utf8')))).toEqual([]);
  });

  it('refuses a file without a number, a header or the number in its header', () => {
    expect(decisionProblems('ar-aryl.test.ts', '')).toHaveLength(1);
    expect(decisionProblems('466-ar.test.ts', "describe('x', () => { expect(1); });")).toHaveLength(2);
    const ok = "// Decision (coordinators #466): x\nimport { it } from 'vitest';\ndescribe('decision: x', () => { it('y', () => expect(1).toBe(1)); });";
    expect(decisionProblems('466-ar.test.ts', ok)).toEqual([]);
    expect(decisionProblems('466-ar.test.ts', `// @vitest-environment jsdom\n//\n${ok}`)).toEqual([]);
    // the Decision comment opens the file, and the number is in that comment
    expect(decisionProblems('466-ar.test.ts', `import x from 'y';\n${ok}`)).toHaveLength(1);
    expect(decisionProblems('466-ar.test.ts', ok.replace('#466', '#46') + '\n// see #466')).toEqual(['466-ar.test.ts: its "// Decision" comment names #466']);
    expect(decisionProblems('466-ar.test.ts', ok.replace("it('y'", "it.skip('y'"))).toEqual(['466-ar.test.ts: a decision test is never skipped or left to do']);
    expect(decisionProblems('466-ar.test.ts', ok.replace('expect(1).toBe(1)', ''))).toEqual(['466-ar.test.ts: it checks something (an expect)']);
  });
});
