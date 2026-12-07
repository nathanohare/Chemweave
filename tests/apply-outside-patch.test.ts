// scripts/apply-outside-patch.mjs: which files a patch touches, and which of them its findings don't name.
import { describe, expect, it } from 'vitest';
import { outsideScope, touchedFiles } from '../scripts/apply-outside-patch.mjs';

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
});
