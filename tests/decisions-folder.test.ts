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
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(__dirname, 'decisions');

/** What is wrong with a decision file's name or header. */
export function decisionProblems(name: string, code: string): string[] {
  const m = /^(\d+)-[a-z0-9]+(?:-[a-z0-9]+)*\.test\.ts$/.exec(name);
  if (!m) return [`${name}: name it <issue number>-<what>.test.ts (lower case, hyphens)`];
  const header = code.split('\n').filter((l) => l.startsWith('//')).join('\n');
  const out: string[] = [];
  if (!/^\/\/ Decision \(/m.test(header)) out.push(`${name}: start with a "// Decision (...)" comment saying the decision`);
  else if (![...header.matchAll(/#(\d+)/g)].some((x) => x[1] === m[1])) out.push(`${name}: its "// Decision" comment names #${m[1]}`);
  if (!/\bdescribe\(\s*['"`]decision: /.test(code)) out.push(`${name}: its describe block starts with "decision: "`);
  return out;
}

describe('the decisions folder', () => {
  const files = readdirSync(DIR).filter((n) => !n.startsWith('.'));

  it('holds decisions', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it('each file is named after its issue and says the decision', () => {
    expect(files.flatMap((n) => decisionProblems(n, readFileSync(join(DIR, n), 'utf8')))).toEqual([]);
  });

  it('refuses a file without a number, a header or the number in its header', () => {
    expect(decisionProblems('ar-aryl.test.ts', '')).toHaveLength(1);
    expect(decisionProblems('466-ar.test.ts', "describe('x', () => {});")).toHaveLength(2);
    expect(decisionProblems('466-ar.test.ts', "// Decision (coordinators #46): x\ndescribe('decision: x', () => {});")).toEqual(['466-ar.test.ts: its "// Decision" comment names #466']);
    expect(decisionProblems('466-ar.test.ts', "// Decision (coordinators #466): x\ndescribe('decision: x', () => {});")).toEqual([]);
  });
});
