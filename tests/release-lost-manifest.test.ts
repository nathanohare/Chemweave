// The release publish (.github/workflows/desktop-publish.yml): a latest.json lost in a failed
// upload, and a feed step that fails before the release is marked "latest"
import { describe, it, expect } from 'vitest';
import { manifest, installers, systemFeed } from '../scripts/release.mjs';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const flow = readFileSync('.github/workflows/desktop-publish.yml', 'utf8');

describe('publishing a release', () => {
  it('rebuilds a lost latest.json from the feeds of this version', () => {
    const dir = mkdtempSync(join(tmpdir(), 'release-'));
    try {
      const at = (...n: string[]) => join(dir, ...n);
      mkdirSync(at('before'));
      mkdirSync(at('out'));
      const feed = (version: string, system: 'windows' | 'macos', file: string) =>
        writeFileSync(at('before', `${system}.json`), JSON.stringify(systemFeed(manifest(version, 'n', { [file]: 'sig' }), system, null)));
      feed('0.1.5', 'windows', installers('0.1.5').windows.files[0].as);
      feed('0.1.4', 'macos', installers('0.1.4').macos.files[1].as);
      writeFileSync(at('out', `${installers('0.1.5').linux.files[0].as}.sig`), 'sig');
      writeFileSync(at('notes.txt'), 'notes');
      const run = spawnSync(process.execPath, ['scripts/release.mjs', 'manifest', '0.1.5', at('notes.txt'), at('out'), at('before'), at('body.txt'), 'windows macos linux'], { encoding: 'utf8' });
      expect(run.status, run.stderr).toBe(0);
      const latest = JSON.parse(readFileSync(at('out', 'latest.json'), 'utf8'));
      expect(Object.keys(latest.platforms)).toContain('windows-x86_64');
      expect(Object.keys(latest.platforms)).toContain('linux-x86_64');
      // the feed of an older version adds nothing
      expect(latest.waiting).toEqual(['macos']);
      // and the workflow fetches the feeds when the release has no latest.json
      expect(flow).toContain("gh release download latest-installers --pattern '*.json'");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('marks a complete release latest even when its feed step failed', () => {
    const step = flow.slice(flow.indexOf('- name: Mark the highest complete version as latest'));
    expect(step.split('env:')[0]).toContain("!cancelled() && steps.publish.outcome == 'success'");
    expect(flow).toContain('id: publish');
  });
});
