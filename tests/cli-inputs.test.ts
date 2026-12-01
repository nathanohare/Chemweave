// The files a command-line run reads (src/cli/files.ts inputsOf): looked up once a run, each
// file's lookup added to the run's sets rather than copied into new ones for every file.

import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inputsOf } from '../src/cli/files';

describe('a run\'s inputs', () => {
  it('are added to, not copied, for each file read', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'chemweave-inputs-'));
    const a = join(dir, 'a.mol'), b = join(dir, 'b.mol');
    writeFileSync(a, 'x');
    writeFileSync(b, 'y');
    const run = await inputsOf([a]);
    const got = await inputsOf([b], run);
    expect(got.paths).toBe(run.paths);
    expect(got.ids).toBe(run.ids);
    expect(run.paths.size).toBe(2);
    rmSync(dir, { recursive: true, force: true });
  });
});
