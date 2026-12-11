// Version History and the restart copies: the data-loss lows from the outside review of #1117
// (coordinators #1112). Every file here is built in the test; the store is in memory.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { memoryStore } from '../src/keep/store';
import { Versions, fileKey } from '../src/keep/versions';

const bytes = (s: string) => new TextEncoder().encode(s);
const opts = { keep: 5, days: 0, ext: 'cdxml' };

describe('Version History ▸ a damaged list of versions', () => {
  it('is kept beside the new one, not written over, when a version is added', async () => {
    for (const bad of ['{"versions": [ damaged', '{"versions": {}}', '{"versions": [{"file": 5}]}']) {
      let now = 1_000_000;
      const store = memoryStore(() => now);
      const v = new Versions(store, () => now);
      const path = '/files/report.cdxml';
      await v.add(path, bytes('one'), 'saved', opts);
      const key = `versions/${fileKey(path)}/index.json`;
      await store.put(key, bytes(bad));
      now += 60_000;
      await v.add(path, bytes('two'), 'saved', opts);
      // (the damaged list kept under its own name, for the copies it names; versions are kept again)
      expect(new TextDecoder().decode((await store.get(`versions/${fileKey(path)}/index-damaged-${now}.json`))!)).toBe(bad);
      expect((await v.list(path)).length).toBe(1);
    }
  });
});

describe('Version History ▸ tidying a list that pruning empties', () => {
  it('keeps the folder when it holds a copy the list does not name', async () => {
    let now = 1_000_000;
    const store = memoryStore(() => now);
    const v = new Versions(store, () => now);
    const path = '/files/report.cdxml';
    await v.add(path, bytes('one'), 'saved', opts);
    // a recent copy whose list write failed: in the folder, not in the list
    await store.put(`versions/${fileKey(path)}/unlisted-copy.cdxml`, bytes('recent'));
    now += 40 * 86_400_000;
    await v.tidy({ keep: 5, days: 30 });
    expect(await store.get(`versions/${fileKey(path)}/unlisted-copy.cdxml`)).not.toBeNull();
  });
});

describe('Restart copies and backups ▸ what is never taken for gone', () => {
  it('reads a path whose details cannot be read as there, and keeps a copy left behind marked as not opened', () => {
    const keeper = readFileSync(join(__dirname, '..', 'src/keep/keeper.ts'), 'utf8');
    // (path_exists says false when the details can't be read; path_found tells the two apart)
    expect(keeper).toMatch(/fileMissing\(ref\.path\)\.then\(\(missing\) => !missing, \(\) => true\)/);
    const restart = readFileSync(join(__dirname, '..', 'src/keep/restart.ts'), 'utf8');
    expect(restart).toMatch(/const \{ unsecured: _, \.\.\.kept \} = t; left\.push\(kept\)/);
    // Restore Version with Version History off keeps every version there
    expect(keeper).toMatch(/: \{ keep: Number\.POSITIVE_INFINITY, days: 0 \}/);
  });
});
