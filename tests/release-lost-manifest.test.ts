// The release publish (.github/workflows/desktop-publish.yml): a latest.json lost in a failed
// upload, and a feed step that fails before the release is marked "latest"
import { describe, it, expect } from 'vitest';
import { manifest, installers } from '../scripts/release.mjs';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const flow = readFileSync('.github/workflows/desktop-publish.yml', 'utf8');
const stepAfter = (name: string) => flow.slice(flow.indexOf(`- name: ${name}`)).split('env:')[0];

describe('publishing a release', () => {
  it('keeps the other systems from latest.json and its copy, the copy first', () => {
    const dir = mkdtempSync(join(tmpdir(), 'release-'));
    try {
      const at = (...n: string[]) => join(dir, ...n);
      mkdirSync(at('before'));
      mkdirSync(at('out'));
      const windows = installers('0.1.5').windows.files[0].as;
      const mac = installers('0.1.5').macos.files[1].as;
      writeFileSync(at('before', 'latest.json'), JSON.stringify(manifest('0.1.5', 'n', { [windows]: 'old' })));
      writeFileSync(at('before', 'latest-copy.json'), JSON.stringify(manifest('0.1.5', 'n', { [windows]: 'new', [mac]: 'sig' })));
      writeFileSync(at('out', `${installers('0.1.5').linux.files[0].as}.sig`), 'sig');
      writeFileSync(at('notes.txt'), 'notes');
      const run = spawnSync(process.execPath, ['scripts/release.mjs', 'manifest', '0.1.5', at('notes.txt'), at('out'), at('before'), at('body.txt'), 'windows macos linux'], { encoding: 'utf8' });
      expect(run.status, run.stderr).toBe(0);
      const latest = JSON.parse(readFileSync(at('out', 'latest.json'), 'utf8'));
      expect(latest.waiting).toEqual([]);
      expect(latest.platforms['windows-x86_64'].signature).toBe('new');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('replaces the file that is missing first, so one of the two is always on the release', () => {
    expect(flow).toContain('pair=("$RUNNER_TEMP/latest-copy.json" out/latest.json)');
    expect(flow).toContain('! grep -qxF latest.json "$RUNNER_TEMP/assets.txt"; then pair=(out/latest.json "$RUNNER_TEMP/latest-copy.json"); fi');
  });

  it('runs the steps after the feed step even when it failed', () => {
    for (const name of ['Mark the highest complete version as latest', 'Update CHANGELOG.md']) {
      expect(stepAfter(name)).toContain("!cancelled() && steps.publish.outcome == 'success'");
    }
  });
});
