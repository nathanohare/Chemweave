// The separate SI Assistant program is archived (docs/ui-style.md S81): the user guide, which Help
// shows and AI assistants are given, describes what Chemweave does without naming it.
// (Quoted text in src/ is checked by scripts/lint-ui-text.mjs.)

import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(__dirname, '..', 'docs', 'guide');

describe('the user guide does not name the archived SI Assistant', () => {
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.md'))) {
    it(f, () => {
      const lines = readFileSync(join(dir, f), 'utf8').split('\n');
      const hits = lines.map((l, i) => (/\bSI Assistant\b/i.test(l) ? `${f}:${i + 1}` : '')).filter(Boolean);
      expect(hits).toEqual([]);
    });
  }
});
