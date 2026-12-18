// scripts/apply-outside-patch.mjs: which files a patch touches, and which of them its findings don't name.
import { describe, expect, it } from 'vitest';
import { brokenTests, callerTests, options, outcomeChanges, outsideScope, patchChanges, testStatuses, touchedFiles, touchedReaders, unquote, wholeSuite } from '../scripts/apply-outside-patch.mjs';

const PATCH = `diff --git a/src/io/cml.ts b/src/io/cml.ts
index 1..2 100644
--- a/src/io/cml.ts
+++ b/src/io/cml.ts
@@ -1 +1 @@
-a
+b
diff --git a/src/chem/labels.ts b/src/chem/labels.ts
--- a/src/chem/labels.ts
+++ b/src/chem/labels.ts
@@ -1 +1 @@
-a
+b
diff --git a/tests/cml.test.ts b/tests/cml.test.ts
new file mode 100644
--- /dev/null
+++ b/tests/cml.test.ts
@@ -0,0 +1 @@
+x
`;

describe('apply-outside-patch', () => {
  it('lists the files a patch touches', () => {
    expect(touchedFiles(PATCH)).toEqual(['src/chem/labels.ts', 'src/io/cml.ts', 'tests/cml.test.ts']);
  });
  it('names the touched files its findings do not, allowing tests and whole folders', () => {
    const files = touchedFiles(PATCH);
    expect(outsideScope(files, ['src/io/cml.ts'])).toEqual(['src/chem/labels.ts']);
    expect(outsideScope(files, ['src/io/cml.ts', 'src/chem/'])).toEqual([]);
  });
  it('sees both names of a renamed file and paths git quotes', () => {
    const renamed = 'diff --git a/src/secret.ts b/tests/moved.ts\nsimilarity index 90%\nrename from src/secret.ts\nrename to tests/moved.ts\n';
    expect(touchedFiles(renamed)).toEqual(['src/secret.ts', 'tests/moved.ts']);
    expect(outsideScope(patchChanges(renamed), [])).toEqual(['src/secret.ts', 'tests/moved.ts (renamed)']);
    const quoted = 'diff --git "a/src/caf\\303\\251.ts" "b/src/caf\\303\\251.ts"\n--- "a/src/caf\\303\\251.ts"\n+++ "b/src/caf\\303\\251.ts"\n@@ -1 +1 @@\n-a\n+b\n';
    expect(touchedFiles(quoted)).toEqual(['src/café.ts']);
    expect(unquote('"a/x\\ty"')).toBe('a/x\ty');
    const spaced = 'diff --git a/src/a b.ts b/src/a b.ts\n--- a/src/a b.ts\n+++ b/src/a b.ts\n@@ -1 +1 @@\n-a\n+b\n';
    expect(touchedFiles(spaced)).toEqual(['src/a b.ts']);
  });
  it('lets a patch add test lines but not take test lines out or delete a test', () => {
    const adds = 'diff --git a/tests/x.test.ts b/tests/x.test.ts\n--- a/tests/x.test.ts\n+++ b/tests/x.test.ts\n@@ -1 +1,2 @@\n a\n+b\n';
    expect(outsideScope(patchChanges(adds), [])).toEqual([]);
    const loosens = "diff --git a/tests/x.test.ts b/tests/x.test.ts\n--- a/tests/x.test.ts\n+++ b/tests/x.test.ts\n@@ -1 +1 @@\n-const KNOWN = [];\n+const KNOWN = ['new problem'];\n";
    expect(outsideScope(patchChanges(loosens), [])).toEqual(['tests/x.test.ts (changes existing test lines)']);
    const gone = 'diff --git a/tests/x.test.ts b/tests/x.test.ts\ndeleted file mode 100644\n--- a/tests/x.test.ts\n+++ /dev/null\n@@ -1 +0,0 @@\n-a\n';
    expect(outsideScope(patchChanges(gone), [])).toEqual(['tests/x.test.ts (deleted)']);
    expect(patchChanges(PATCH).find((f) => f.path === 'tests/cml.test.ts')).toMatchObject({ change: 'added', removesLines: false });
  });
  it('takes --expect in either form, and needs it or --any', () => {
    expect(options(['p.patch', '--expect=src/a.ts,src/b/']).expected).toEqual(['src/a.ts', 'src/b/']);
    expect(options(['--expect', 'src/a.ts', 'p.patch'])).toMatchObject({ patch: 'p.patch', expected: ['src/a.ts'] });
    expect(options(['p.patch', '--any'])).toMatchObject({ expected: null, any: true });
    expect(() => options(['p.patch', '--expects', 'x'])).toThrow(/unknown option/);
  });
  it('reads a plain unified diff, and never takes a hunk line for a file', () => {
    const plain = '--- a/src/io/gone.ts\n+++ /dev/null\n@@ -1 +0,0 @@\n-a\n--- src/io/new.ts\n+++ b/src/io/new.ts\n@@ -1 +1 @@\n-x\n+y\n';
    expect(patchChanges(plain).map((f) => [f.path, f.change])).toEqual([['src/io/gone.ts', 'deleted'], ['src/io/new.ts', 'modified']]);
    const sly = 'diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,2 +1,2 @@\n--- b/src/evil.ts\n+++ b/src/evil.ts\n';
    expect(touchedFiles(sly)).toEqual(['src/a.ts']);
  });
  it('finds the tests that use a touched file, directly or through other files, and the touched readers', () => {
    const sources = {
      'src/io/cml.ts': '',
      'src/io/cml-more.ts': "export * from './cml';",
      'src/io/reader.ts': "import { x } from './cml-more.js';",
      'src/chem/labels.ts': '',
      'src/chem/other.ts': '',
      'tests/a.test.ts': "import { x } from '../src/io/cml';",
      'tests/b.test.ts': "import { y } from '../src/chem/other';\nconst m = await import('../src/chem/labels.ts');",
      'tests/c.test.ts': "import { z } from '../src/io/reader';",
      'tests/decisions/d.test.ts': "import { z } from '../../src/io/cml';",
      'tests/e.test.ts': "import { z } from '../src/chem/other';",
      'tests/cml.test.ts': '',
    };
    expect(callerTests(touchedFiles(PATCH), sources)).toEqual(['tests/a.test.ts', 'tests/b.test.ts', 'tests/c.test.ts', 'tests/cml.test.ts', 'tests/decisions/d.test.ts']);
    const harness = "  { entry: 'src/io/cml.ts', fn: 'readCml', sample: CML },\n  { entry: 'src/io/reader.ts', fn: 'readIt', sample: X },\n  { entry: 'src/chem/other.ts', fn: 'readOther', sample: X },";
    expect(touchedReaders(touchedFiles(PATCH), harness, sources)).toEqual([{ entry: 'src/io/cml.ts', fn: 'readCml' }, { entry: 'src/io/reader.ts', fn: 'readIt' }]);
  });

  it('lists tests that passed before the patch and not after', () => {
    const report = (statuses: Record<string, string>) => ({ testResults: [{ name: '/x/y/tests/a.test.ts', status: 'passed', assertionResults: Object.entries(statuses).map(([fullName, status]) => ({ fullName, status })) }] });
    const before = testStatuses(report({ one: 'passed', two: 'passed', three: 'failed', four: 'passed' }));
    const after = testStatuses(report({ one: 'passed', two: 'failed', three: 'failed' }));
    expect(brokenTests(before, after)).toEqual(['tests/a.test.ts > two (failed)', 'tests/a.test.ts > four (gone)']);
    const unloaded = testStatuses({ testResults: [{ name: 'tests/a.test.ts', status: 'failed', assertionResults: [] }] });
    expect(brokenTests(before, unloaded)).toHaveLength(3);
  });

  it('tells a reader made worse from one changed for the better', () => {
    const line = (o: Record<string, string>) => JSON.stringify({ reader: 'src/io/cml.ts#readCml', outcomes: Object.entries(o).map(([name, result]) => ({ name, result })) });
    const before = line({ 'the sample': 'ok', empty: 'refused: empty', 'cut mid-line': 'crashed (TypeError): x', huge: 'ok' });
    const after = line({ 'the sample': 'ok: nothing read', empty: 'refused: empty', 'cut mid-line': 'refused: cut', huge: 'still running after 4000 ms' });
    expect(outcomeChanges(before, after)).toEqual({
      problems: ['src/io/cml.ts#readCml, the sample: ok -> ok: nothing read', 'src/io/cml.ts#readCml, huge: ok -> still running after 4000 ms'],
      changes: ['src/io/cml.ts#readCml, cut mid-line: crashed (TypeError): x -> refused: cut'],
      unstable: [],
    });
    const out = (digest: string) => JSON.stringify({ reader: 'src/io/cml.ts#readCml', outcomes: [{ name: 'the sample', result: 'ok', out: digest }] });
    expect(outcomeChanges(out('aaa'), out('bbb'))).toEqual({ problems: [], changes: ['src/io/cml.ts#readCml, the sample: what it read: output aaa -> output bbb'], unstable: [] });
    // a digest that differs between two runs before the patch (fresh ids or times) isn't compared
    expect(outcomeChanges(out('aaa'), out('bbb'), out('ccc'))).toEqual({ problems: [], changes: [], unstable: ['src/io/cml.ts#readCml, the sample: what it read'] });
    expect(outcomeChanges(out('aaa'), out('bbb'), out('aaa')).changes).toHaveLength(1);
  });

  it('runs the whole suite when the callers are too many to list', () => {
    expect(wholeSuite(['tests/a.test.ts'])).toBe(false);
    expect(wholeSuite(Array.from({ length: 301 }, (_, i) => `tests/t${i}.test.ts`))).toBe(true);
    // (Windows takes a command line of 32,767 characters at most)
    expect(wholeSuite(Array.from({ length: 200 }, (_, i) => `tests/${'x'.repeat(150)}${i}.test.ts`))).toBe(true);
  });
});
