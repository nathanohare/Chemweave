// Batch 984: scripts/symbol-table.py writes src/text/symbol-table.ts (Insert ▸ Symbol's characters
// and names). Run again, it must write the table as it is, so it never undoes the fixes made to it
// (American spelling: Math, counterclockwise, liter).
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const python = spawnSync('python3', ['--version']).status === 0;

describe('Insert ▸ Symbol ▸ the script that writes its table', () => {
  it.skipIf(!python)('writes the table the app has, in American spelling', () => {
    // (run in a folder of its own: it writes beside itself, ../src/text/symbol-table.ts)
    const dir = mkdtempSync(join(tmpdir(), 'symbols-'));
    try {
      mkdirSync(join(dir, 'scripts'));
      mkdirSync(join(dir, 'src', 'text'), { recursive: true });
      copyFileSync('scripts/symbol-table.py', join(dir, 'scripts', 'symbol-table.py'));
      const r = spawnSync('python3', ['-I', join(dir, 'scripts', 'symbol-table.py')], { encoding: 'utf8', timeout: 20000 });
      expect(r.status, r.stderr).toBe(0);
      const made = readFileSync(join(dir, 'src', 'text', 'symbol-table.ts'), 'utf8');
      const app = readFileSync('src/text/symbol-table.ts', 'utf8');
      expect(made).not.toMatch(/Maths|anticlockwise|litre/);
      // (the names come from the machine's Python, whose Unicode names may be of another version than
      // the one the table was written with: the whole table is compared only when every character
      // the app has is named there; the groups and the three words the script puts in American
      // spelling are compared always)
      const groups = (t: string) => t.split('\n').find((l) => l.startsWith('export const SYMBOL_GROUPS'));
      expect(groups(made)).toBe(groups(app));
      expect(groups(made)).toContain("title: 'Math'");
      const rows = (t: string) => new Map(t.split('\n').filter((l) => l.startsWith("  ['")).map((l) => [l.slice(0, l.indexOf("', '") + 1) + l.slice(l.lastIndexOf("', '")), l] as const));
      const mine = rows(app), theirs = rows(made);
      const american = [...mine].filter(([, l]) => /\b(counterclockwise|liter)\b/.test(l));
      expect(american.length).toBeGreaterThanOrEqual(3);
      for (const [k, l] of american) expect(theirs.get(k), k).toBe(l);
      if ([...mine.keys()].every((k) => theirs.has(k)) && mine.size === theirs.size) expect(made).toBe(app);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
