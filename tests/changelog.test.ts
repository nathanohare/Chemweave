// The changelog (scripts/changelog.mjs, changes/README.md): change files are read and checked, a
// pull request that changes the app needs one, and the notes and CHANGELOG.md come out in order.
import { describe, it, expect, afterAll } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
// @ts-expect-error a plain JavaScript script
import { withoutComments, parseChangeFile, renderEntries, needsEntry, changeFiles, prOf, sortTags, renderChangelog, issuesIn, isRollUp, TYPES, fitNotes, NOTES_LIMIT, wordingProblems, parseHighlights, highlightProblems, highlightFiles, renderHighlights, appData, MAX_HIGHLIGHTS } from '../scripts/changelog.mjs';

describe('change files', () => {
  it('reads one change per line, with its type', () => {
    const { entries, errors } = parseChangeFile('Added: Slides: Summary Zoom jumps to its section.\n\nfixed: Canvas: undo removes a pasted object in one step. Fixes #123.\n<!-- Removed: a note -->\n');
    expect(errors).toEqual([]);
    expect(entries).toEqual([
      { type: 'Added', text: 'Slides: Summary Zoom jumps to its section.' },
      { type: 'Fixed', text: 'Canvas: undo removes a pasted object in one step. Fixes #123.' },
    ]);
  });
  it('takes a pull request number written at the end', () => {
    expect(parseChangeFile('Changed: Interface: clicking outside a window closes it. (#733)').entries).toEqual([{ type: 'Changed', text: 'Interface: clicking outside a window closes it.', pr: 733 }]);
  });
  it('says what is wrong with a badly written file', () => {
    expect(parseChangeFile('Improved: things').errors[0]).toMatch(/start the line with one of/);
    expect(parseChangeFile('Fixed: x').errors[0]).toMatch(/in a sentence/);
    expect(parseChangeFile('Fixed: ' + 'a'.repeat(401)).errors[0]).toMatch(/one or two sentences/);
    expect(parseChangeFile('Added: TODO write this later').errors[0]).toMatch(/finish/);
    expect(parseChangeFile('<!-- Added: only a comment -->').errors[0]).toMatch(/no entries/);
  });
  it('every change file in the repository is written right', () => {
    const files = changeFiles(readdirSync('changes').map((f) => `changes/${f}`));
    const errors = files.flatMap((f: string) => parseChangeFile(readFileSync(f, 'utf8'), f).errors);
    expect(errors).toEqual([]);
  });
  it('the README and history are not change files', () => {
    expect(changeFiles(['changes/README.md', 'changes/fix-undo.md', 'changes/history/milestones.md', 'src/a.md'])).toEqual(['changes/fix-undo.md']);
  });
  it('finds the issues an entry names, but not a pull request link', () => {
    expect(issuesIn('Fixes #12 and #340; see https://x/pull/9 or a/#7')).toEqual([12, 340]);
  });
});

describe('which pull requests need a change file', () => {
  it('a change to the app does; tests, checks and docs alone do not', () => {
    expect(needsEntry(['src/main.ts'])).toBe(true);
    expect(needsEntry(['index.html'])).toBe(true);
    expect(needsEntry(['src-tauri/src/lib.rs'])).toBe(true);
    expect(needsEntry(['tests/a.test.ts', 'docs/guide/x.md', '.github/workflows/ci.yml', 'scripts/smoke.mjs', 'README.md'])).toBe(false);
  });
});

describe('notes and CHANGELOG.md', () => {
  it('lists the kinds of change in a fixed order, with the pull request and issue linked', () => {
    const md = renderEntries([
      { type: 'Fixed', text: 'Undo works. Fixes #12.', pr: 40 },
      { type: 'Added', text: 'A new tool.', pr: 41 },
      { type: 'Under the hood', text: 'Faster tests.' },
    ], { links: true });
    expect(md.split('\n').filter((l: string) => l.startsWith('###'))).toEqual(['### Added', '### Fixed', '### Under the hood']);
    expect(md).toContain('- Undo works. Fixes [#12](https://github.com/nathanohare/Chemweave/issues/12). ([#40](https://github.com/nathanohare/Chemweave/pull/40))');
    expect(md).toContain('- Faster tests.');
    expect(TYPES).toEqual(['Added', 'Changed', 'Fixed', 'Removed', 'Under the hood']);
  });
  it('release notes leave the links to GitHub', () => {
    expect(renderEntries([{ type: 'Fixed', text: 'Undo works. Fixes #12.', pr: 40 }])).toBe('### Fixed\n\n- Undo works. Fixes #12. (#40)');
  });
  it('reads the pull request from a squash merge or a merge commit', () => {
    expect(prOf('Fix a thing (#123)')).toBe(123);
    expect(prOf('Merge pull request #45 from nathanohare/x')).toBe(45);
    expect(prOf('Changelog for 0.1.300')).toBeUndefined();
  });
  it('knows a staging roll-up from the pull request that wrote a change file', () => {
    expect(isRollUp('Staging (#726)')).toBe(true);
    expect(isRollUp('Checkpoint: NMR prediction (#532)')).toBe(true);
    expect(isRollUp('Merge pull request #261 from nathanohare/staging')).toBe(true);
    expect(isRollUp('Merge pull request #260 from nathanohare/claude/project-thread-6tis11')).toBe(false);
    expect(isRollUp('Staging area for reagents (#900)')).toBe(true); // a title starting "Staging" loses its number: rare, and only the link is lost
    expect(isRollUp('Fix undo (#740)')).toBe(false);
  });
  it('orders versions by number', () => {
    expect(sortTags(['v0.1.10', 'stable', 'v0.1.9', 'v0.2.0'])).toEqual(['v0.1.9', 'v0.1.10', 'v0.2.0']);
  });
  it('puts milestones first, then the versions, then the history, and counts them', () => {
    const md = renderChangelog({
      versions: [{ version: '0.1.300', date: '2026-12-01', entries: [{ type: 'Added', text: 'A tool.', pr: 800 }] }],
      history: '## 0.1.200 (2026-11-01)\n\n### Fixed\n\n- Old fix. ([#5](https://github.com/nathanohare/Chemweave/pull/5))',
      milestones: '- **2026-10-12**: the start',
    });
    expect(md.indexOf('## Milestones')).toBeLessThan(md.indexOf('## 0.1.300'));
    expect(md.indexOf('## 0.1.300')).toBeLessThan(md.indexOf('## 0.1.200'));
    expect(md).toContain('2 versions and 2 pull requests so far');
  });
});

describe('the changelog is part of releases and pull requests', () => {
  const wf = (f: string) => readFileSync(`.github/workflows/${f}`, 'utf8');
  it('the release notes come from change files, not the merge commit', () => {
    expect(wf('desktop-publish.yml')).toContain('node scripts/changelog.mjs notes');
    expect(wf('desktop-publish.yml')).not.toContain('head_commit.message');
    expect(wf('desktop-publish.yml')).toContain('node scripts/retry.mjs -- node scripts/changelog.mjs push');
  });
  it('the changelog commit reaches main with the deploy key main\'s ruleset lets through, and starts no build', () => {
    const step = wf('desktop-publish.yml').split('- name: Update CHANGELOG.md')[1];
    expect(step).toContain('secrets.CHANGELOG_DEPLOY_KEY');
    // GitHub's published host key (docs.github.com, GitHub's SSH key fingerprints), never trust-on-first-use
    expect(step).toContain('github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl');
    expect(step).toContain('StrictHostKeyChecking=yes');
    expect(step).toContain('GlobalKnownHostsFile=/dev/null');
    // a missing or badly pasted key fails at once, not after the retries, and leaves the environment
    expect(step).toMatch(/if \[ -z "\$DEPLOY_KEY" \]; then\n\s+echo "::error::/);
    expect(step).toContain("ssh-keygen -y -P '' -f");
    expect(step).toContain('unset DEPLOY_KEY');
    expect(step).toContain('git remote set-url --push origin');
    // a push with a deploy key starts the workflows that run on main, unlike the workflow's own token
    expect(readFileSync('scripts/changelog.mjs', 'utf8')).toContain('`Changelog for ${version} [skip ci]`');
  });
  it('every pull request is checked, and a label change runs it again', () => {
    expect(wf('changelog.yml')).toContain('node scripts/changelog.mjs check');
    expect(wf('changelog.yml')).toMatch(/types: \[.*labeled, unlabeled\]/);
  });
  it('the template and the agents\' notes ask for one', () => {
    expect(readFileSync('.github/pull_request_template.md', 'utf8')).toContain('changes/');
    expect(readFileSync('AGENTS.md', 'utf8')).toContain('changes/');
  });
});

describe('versions and notes from a real history (a throwaway git repository)', () => {
  // main gets a squashed roll-up released as 0.1.2, then a merged roll-up released as 0.1.3:
  // the way staging has reached main both ways (#726 squashed, #716 merged)
  const { execFileSync } = require('node:child_process') as typeof import('node:child_process');
  const { mkdtempSync, mkdirSync, writeFileSync, copyFileSync } = require('node:fs') as typeof import('node:fs');
  const { join } = require('node:path') as typeof import('node:path');
  const { tmpdir } = require('node:os') as typeof import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'changelog-'));
  const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: dir, encoding: 'utf8' });
  const tool = (...a: string[]) => execFileSync('node', ['scripts/changelog.mjs', ...a], { cwd: dir, encoding: 'utf8' });
  const add = (name: string, line: string, subject: string) => { writeFileSync(join(dir, 'changes', name), line + '\n'); git('add', '-A'); git('commit', '-q', '-m', subject); };
  mkdirSync(join(dir, 'scripts')); mkdirSync(join(dir, 'changes'));
  copyFileSync('scripts/changelog.mjs', join(dir, 'scripts/changelog.mjs'));
  for (const f of ['scripts/ui-text-banned.mjs', 'scripts/change-areas.mjs']) copyFileSync(f, join(dir, f));
  git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-q', '-m', 'Start'); git('tag', 'v0.1.1');
  git('checkout', '-q', '-b', 'staging');
  add('a.md', 'Added: Canvas: the first new tool here.', 'First tool (#10)');
  git('checkout', '-q', 'main'); git('merge', '-q', '--squash', 'staging'); git('commit', '-q', '-m', 'Staging (#11)'); git('tag', 'v0.1.2');
  git('checkout', '-q', 'staging'); git('merge', '-q', '-X', 'theirs', 'main', '-m', 'Merge main');
  add('b.md', 'Fixed: Slides: the second change fixes a thing.', 'Second fix (#12)');
  git('checkout', '-q', 'main'); git('merge', '-q', '--no-ff', 'staging', '-m', 'Merge pull request #13 from x/staging'); git('tag', 'v0.1.3');
  add('c.md', 'Changed: Document: a third change not released yet.', 'Third change (#14)');

  it('files each change under the version that first shipped it, squashed or merged', () => {
    tool('write');
    const md = require('node:fs').readFileSync(join(dir, 'CHANGELOG.md'), 'utf8') as string;
    const section = (v: string) => md.split(/^## /m).find((s) => s.startsWith(v)) ?? '';
    expect(section('0.1.2')).toContain('the first new tool');
    expect(section('0.1.3')).toContain('the second change');
    expect(section('0.1.3')).not.toContain('the first new tool');
    expect(section('Unreleased')).toContain('a third change');
    expect(section('Unreleased')).toContain('#14');
  });
  it('the notes are the files added since the last release, even on a re-run with this version tagged', () => {
    git('tag', 'v0.1.4');
    const out = join(dir, 'notes.md');
    tool('notes', out, '0.1.4');
    const notes = require('node:fs').readFileSync(out, 'utf8') as string;
    expect(notes).toContain('a third change not released yet. (#14)');
    expect(notes).not.toContain('second change');
  });
});

describe('the list the app carries, and the highlights (a throwaway git repository)', () => {
  const { execFileSync, spawnSync } = require('node:child_process') as typeof import('node:child_process');
  const { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync } = require('node:fs') as typeof import('node:fs');
  const { join } = require('node:path') as typeof import('node:path');
  const { tmpdir } = require('node:os') as typeof import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'changelog-app-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, encoding: 'utf8' });
  const tool = (...a: string[]) => spawnSync('node', ['scripts/changelog.mjs', ...a], { cwd: dir, encoding: 'utf8' });
  const put = (name: string, text: string) => { writeFileSync(join(dir, 'changes', name), text); git('add', '-A'); git('commit', '-q', '-m', name); };
  mkdirSync(join(dir, 'scripts')); mkdirSync(join(dir, 'changes/highlights'), { recursive: true });
  for (const f of ['scripts/changelog.mjs', 'scripts/ui-text-banned.mjs', 'scripts/change-areas.mjs']) copyFileSync(f, join(dir, f));
  git('init', '-q', '-b', 'main');
  put('a.md', 'Added: Canvas: the first new tool here.\n');
  put('highlights/one.md', 'Status: chosen\n\n- Canvas: the first highlight here.\n');
  git('tag', 'v0.1.1');
  put('b.md', 'Fixed: Slides: the second change fixes a thing.\n');
  const data = (...a: string[]) => { const r = tool('app', 'out.json', ...a); expect(r.stderr).toBe(''); return JSON.parse(readFileSync(join(dir, 'out.json'), 'utf8')).versions; };

  it('has every version with its changes and chosen highlights, the one being built first', () => {
    expect(data('0.1.2')).toEqual([
      { version: '0.1.2', date: expect.stringMatching(/^\d{4}-\d\d-\d\d$/), changes: [[2, 'Slides: the second change fixes a thing.']] },
      { version: '0.1.1', date: expect.any(String), highlights: ['Canvas: the first highlight here.'], changes: [[0, 'Canvas: the first new tool here.']] },
    ]);
    // (the web version is built without a number)
    expect(data()[0]).toMatchObject({ version: '', date: expect.stringMatching(/^\d{4}/) });
  });
  it('a version published while an older one is still being built takes nothing out of the older one', () => {
    git('tag', 'v0.1.3');
    try {
      expect(data('0.1.2').map((v: { version: string; changes: unknown[] }) => [v.version, v.changes.length])).toEqual([['0.1.2', 1], ['0.1.1', 1]]);
    } finally { git('tag', '-d', 'v0.1.3'); }
  });
  it('a release with highlights and no change file is listed, and its highlights file is kept once released', () => {
    const at = git('rev-parse', 'HEAD').trim();
    git('tag', 'v0.1.4');
    put('highlights/two.md', 'Status: chosen\n\n- Canvas: a highlight on its own.\n');
    git('tag', 'v0.1.5');
    try {
      expect(data('0.1.5')[0]).toMatchObject({ version: '0.1.5', highlights: ['Canvas: a highlight on its own.'], changes: [] });
      expect(tool('notes', 'notes.md', '0.1.5').status).toBe(0);
      expect(readFileSync(join(dir, 'notes.md'), 'utf8')).toMatch(/^### Highlights\n\n- Canvas: a highlight on its own\./);
      git('rm', '-q', 'changes/highlights/two.md'); git('commit', '-q', '-m', 'Take it out');
      const r = tool('check', 'HEAD^1');
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('changes/highlights/two.md');
    } finally { git('tag', '-d', 'v0.1.4'); git('tag', '-d', 'v0.1.5'); git('reset', '-q', '--hard', at); }
  });
  it('is refused in a copy without the history, where every change would seem new', () => {
    execFileSync('git', ['clone', '-q', '--depth', '1', `file://${dir}`, join(dir, 'shallow')]);
    const r = spawnSync('node', ['scripts/changelog.mjs', 'app', 'out.json'], { cwd: join(dir, 'shallow'), encoding: 'utf8' });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('fetch-depth: 0');
    rmSync(join(dir, 'shallow'), { recursive: true, force: true });
  });
  it('the check fails with no highlights since the last release, fails for a draft, and passes once chosen', () => {
    expect(tool('highlights')).toMatchObject({ status: 1, stderr: expect.stringContaining('No highlights for this release yet') });
    put('highlights/two.md', 'Status: draft\n\n- Slides: a highlight not chosen yet.\n');
    expect(tool('highlights')).toMatchObject({ status: 1, stderr: expect.stringContaining('Ask the maintainer to choose') });
    // a draft that went out anyway is shown to nobody
    tool('notes', 'notes.md', '0.1.2');
    expect(readFileSync(join(dir, 'notes.md'), 'utf8')).not.toContain('not chosen yet');
    put('highlights/two.md', 'Status: chosen\n\n- Slides: a highlight now chosen.\n');
    expect(tool('highlights').status).toBe(0);
    tool('notes', 'notes.md', '0.1.2');
    expect(readFileSync(join(dir, 'notes.md'), 'utf8')).toMatch(/^### Highlights\n\n- Slides: a highlight now chosen\.\n\n### Fixed/);
    tool('write', '0.1.2');
    expect(readFileSync(join(dir, 'CHANGELOG.md'), 'utf8')).toMatch(/## 0\.1\.2 \([\d-]+\)\n\n### Highlights\n\n- Slides: a highlight now chosen\./);
  }, 30_000);
  it('lists what to draft highlights from', () => {
    put('c.md', 'Added: Design: a third change to highlight.\n');
    const out = tool('candidates').stdout;
    expect(out).toContain('Since v0.1.1: 1 Added, 0 Changed, 1 Fixed');
    expect(out).toContain('- Design: a third change to highlight.');
    expect(out).not.toContain('second change');
  });
});

describe('highlights files and the list for the app', () => {
  it('are at most ten together, in however many files', () => {
    const file = (name: string) => ({ name, text: `Status: chosen\n${'- Canvas: a new tool.\n'.repeat(6)}` });
    expect(highlightProblems([file('a.md')])).toEqual([]);
    expect(highlightProblems([file('a.md'), file('b.md')])).toEqual(['a.md, b.md: at most 10 highlights together (12 here)']);
  });
  it('need a status, and one highlight to a line', () => {
    expect(parseHighlights('Status: chosen\n\n- Canvas: a new tool.\n')).toEqual({ status: 'chosen', items: ['Canvas: a new tool.'], errors: [] });
    expect(parseHighlights('Status: none\n').errors).toEqual([]);
    expect(parseHighlights('Status: chosen\n- A new tool works.').errors[0]).toMatch(/start with the area/);
    expect(parseHighlights('- Canvas: a new tool.').errors[0]).toMatch(/Status: draft/);
    expect(parseHighlights('Status: chosen').errors[0]).toMatch(/list the highlights/);
    expect(parseHighlights('Status: none\n- Canvas: a new tool.').errors[0]).toMatch(/no highlights/);
    expect(parseHighlights('Status: draft\nCanvas: a new tool.').errors[0]).toMatch(/start each/);
    expect(parseHighlights(`Status: draft\n${'- Canvas: a new tool.\n'.repeat(MAX_HIGHLIGHTS + 1)}`).errors[0]).toMatch(/at most 10/);
    expect(highlightProblems([])).toHaveLength(1);
    expect(highlightProblems([{ name: 'x', text: 'Status: none' }])).toEqual([]);
  });
  it('are not change files, and change files are not highlights', () => {
    const paths = ['changes/a.md', 'changes/highlights/b.md', 'changes/history/c.md', 'changes/README.md'];
    expect(changeFiles(paths)).toEqual(['changes/a.md']);
    expect(highlightFiles(paths)).toEqual(['changes/highlights/b.md']);
  });
  it('come first in notes shortened to fit, and count toward the limit', () => {
    const head = renderHighlights(['Canvas: a new tool.']);
    const text = fitNotes(Array.from({ length: 3000 }, (_, i) => ({ type: 'Fixed', text: `Canvas: change number ${i} works again.` })), '', NOTES_LIMIT, head);
    expect(text.startsWith(head)).toBe(true);
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(NOTES_LIMIT);
  });
  it('the newest version is whole however large; older ones are whole or left to CHANGELOG.md', () => {
    const v = (version: string, n: number) => ({ version, date: '', entries: Array.from({ length: n }, () => ({ type: 'Fixed', text: 'x' })) });
    expect(appData([v('3', 50), v('2', 1)], 40).versions.map((x: { changes: unknown[] }) => x.changes.length)).toEqual([50]);
    expect(appData([v('3', 10), v('2', 20), v('1', 20)], 40).versions.map((x: { changes: unknown[] }) => x.changes.length)).toEqual([10, 20]);
  });
  it('the web version, which has no number, always has the newest numbered one with it, however many changes it has', () => {
    const v = (version: string, n: number) => ({ version, date: '', entries: Array.from({ length: n }, () => ({ type: 'Fixed', text: 'x' })) });
    expect(appData([v('Unreleased', 50), v('3', 10), v('2', 1)], 40).versions.map((x: { version: string }) => x.version)).toEqual(['', '3']);
  });
  it('the staging-to-main pull request asks for the highlights', () => {
    const wf = readFileSync('.github/workflows/changelog.yml', 'utf8').split('\n  highlights:')[1];
    expect(wf).toContain("github.head_ref == 'staging' && github.base_ref == 'main'");
    expect(wf).toContain('node scripts/changelog.mjs highlights');
  });
});

describe('CHANGELOG.md in a pull request into staging (a throwaway git repository)', () => {
  // main has CHANGELOG.md (its release job makes it); staging has none. Merging main into staging,
  // to settle a conflict on the staging-to-main pull request, brings main's copy as it is: allowed.
  // Any other CHANGELOG.md, or main's copy changed by hand, still fails.
  const { execFileSync, spawnSync } = require('node:child_process') as typeof import('node:child_process');
  const { mkdtempSync, mkdirSync, writeFileSync, appendFileSync, copyFileSync } = require('node:fs') as typeof import('node:fs');
  const { join } = require('node:path') as typeof import('node:path');
  const { tmpdir } = require('node:os') as typeof import('node:os');
  const { rmSync } = require('node:fs') as typeof import('node:fs');
  const dir = mkdtempSync(join(tmpdir(), 'changelog-check-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, encoding: 'utf8' });
  // as in CI: HEAD is the pull request merged into staging, checked against its first parent
  const check = () => {
    const pr = git('rev-parse', 'HEAD').trim();
    git('checkout', '-q', '--detach', 'staging'); git('merge', '-q', '--no-ff', pr, '-m', 'Merge pull request');
    const r = spawnSync('node', ['scripts/changelog.mjs', 'check', 'HEAD^1'], { cwd: dir, encoding: 'utf8' });
    git('checkout', '-q', pr);
    return r;
  };
  mkdirSync(join(dir, 'scripts')); mkdirSync(join(dir, 'changes'));
  copyFileSync('scripts/changelog.mjs', join(dir, 'scripts/changelog.mjs'));
  for (const f of ['scripts/ui-text-banned.mjs', 'scripts/change-areas.mjs']) copyFileSync(f, join(dir, f));
  git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-q', '-m', 'Start');
  git('checkout', '-q', '-b', 'staging');
  writeFileSync(join(dir, 'CHANGELOG.md'), '# Changelog\n\n## 0.1.1\n'); git('checkout', '-q', 'main'); git('add', '-A'); git('commit', '-q', '-m', 'Changelog for 0.1.1');
  // the pull request's checkout has main as origin/main
  git('update-ref', 'refs/remotes/origin/main', 'main');
  const branch = (name: string) => { git('checkout', '-q', '-B', name, 'staging'); git('merge', '-q', '--no-ff', 'main', '-m', 'Merge main into staging'); };

  it('passes with main\'s own CHANGELOG.md, merged from main', () => {
    branch('deconflict');
    expect(check().status).toBe(0);
  });
  it('still passes once main has moved on with a newer release', () => {
    branch('later');
    git('checkout', '-q', 'main'); writeFileSync(join(dir, 'CHANGELOG.md'), '# Changelog\n\n## 0.1.2\n\n## 0.1.1\n'); git('commit', '-q', '-am', 'Changelog for 0.1.2');
    git('update-ref', 'refs/remotes/origin/main', 'main');
    git('checkout', '-q', 'later');
    expect(check().status).toBe(0);
  });
  it('fails with no main to compare with', () => {
    branch('nomain');
    git('update-ref', '-d', 'refs/remotes/origin/main');
    expect(check().status).toBe(1);
    git('update-ref', 'refs/remotes/origin/main', 'main');
  });
  it('fails when main\'s copy is then changed by hand', () => {
    branch('edited');
    appendFileSync(join(dir, 'CHANGELOG.md'), '- a line by hand\n'); git('commit', '-q', '-am', 'Edit the changelog');
    const r = check();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('CHANGELOG.md is made on main');
  });
  it('fails for a CHANGELOG.md that does not come from main', () => {
    git('checkout', '-q', '-B', 'own', 'staging');
    writeFileSync(join(dir, 'CHANGELOG.md'), '# My own changelog\n'); git('add', '-A'); git('commit', '-q', '-m', 'Own changelog');
    expect(check().status).toBe(1);
  });
});

describe('withoutComments', () => {
  it('removes a comment that removing another one puts together', () => {
    expect(withoutComments('a<!<!-- x -->-- y -->b')).toBe('ab');
    expect(withoutComments('a<!-<!-- -->- y -->b')).toBe('ab');
  });
  it('drops an unclosed comment to the end, as HTML does', () => {
    expect(withoutComments('Fixed: one.\n<!-- note')).toBe('Fixed: one.\n');
  });
  it('with spaces, also the white space after each comment', () => {
    expect(withoutComments('<!-- a -->\n\nText', true)).toBe('Text');
  });
  it('keeps no comment in a change file made of nested pieces', () => {
    const { entries, errors } = parseChangeFile('<!<!-- -->-- Fixed: hidden. -->\nFixed: Canvas: undo removes a pasted object in one step.');
    expect(errors).toEqual([]);
    expect(entries.map((e) => e.text)).toEqual(['Canvas: undo removes a pasted object in one step.']);
  });
});

describe('release notes that fit on GitHub', () => {
  const many = (type: string, n: number) => Array.from({ length: n }, (_, i) => ({ type, text: `${type} change number ${i} with some words to make it long enough.`, pr: 1000 + i }));
  it('leaves notes under the limit as they are', () => {
    const entries = [...many('Added', 3), ...many('Fixed', 3)];
    expect(fitNotes(entries, '\n\nfooter')).toBe(renderEntries(entries) + '\n\nfooter');
  });
  it('shortens a version with too many changes, keeping every kind and saying how many are left out', () => {
    // GitHub refuses release notes over 125,000 characters (the 0.1.291 release failed)
    expect(NOTES_LIMIT).toBeLessThanOrEqual(125000);
    const entries = [...many('Added', 50), ...many('Fixed', 4000), ...many('Removed', 5)];
    const text = fitNotes(entries, '\n\nfooter');
    expect(text.length).toBeLessThanOrEqual(NOTES_LIMIT);
    expect(text.endsWith('\n\nfooter')).toBe(true);
    for (const t of ['### Added', '### Fixed', '### Removed']) expect(text).toContain(t);
    // the longest list gave up its last entries; the short ones are whole
    expect(text).toContain('Added change number 49 ');
    expect(text).toContain('Removed change number 4 ');
    const more = /…and (\d+) more \(every one is in CHANGELOG\.md\)/.exec(text);
    expect(more).not.toBeNull();
    const fixedShown = text.split('\n').filter((l) => l.startsWith('- Fixed change number')).length;
    expect(fixedShown + Number(more![1])).toBe(4000);
    expect(text).toContain(`Fixed change number ${fixedShown - 1} `);
    // the "more" line sits at the end of the Fixed list, before Removed
    expect(text.indexOf(more![0])).toBeLessThan(text.indexOf('### Removed'));
  });
  it('leaves out no more than it has to, with long entries too', () => {
    // 400 characters is the longest a change file's entry may be
    const long = Array.from({ length: 1000 }, (_, i) => ({ type: 'Fixed', text: `${i} `.padEnd(400, 'x'), pr: 1000 + i }));
    const text = fitNotes(long, '\n\nfooter');
    expect(text.length).toBeLessThanOrEqual(NOTES_LIMIT);
    // one more entry would not have fit
    expect(text.length).toBeGreaterThan(NOTES_LIMIT - 420);
  });
  it('counts bytes, so text with many accented letters and dashes fits however GitHub counts', () => {
    const dashes = Array.from({ length: 1000 }, (_, i) => ({ type: 'Fixed', text: `${i} `.padEnd(400, '—'), pr: 1000 + i }));
    expect(Buffer.byteLength(fitNotes(dashes), 'utf8')).toBeLessThanOrEqual(NOTES_LIMIT);
  });
});

describe('wording of an entry', () => {
  it('finds a hyphen for a minus, a small letter after a full stop, a speed-up filed as a fix, a word from the code and a name the app does not use', () => {
    expect(wordingProblems('Document: a margin of -2 is replaced by the page\'s own.', 'Fixed')).toEqual(['write a minus sign as "−" (U+2212), not a hyphen']);
    expect(wordingProblems('Slides: the pen keeps its color. the eraser too.', 'Fixed')).toEqual(['start each sentence with a capital letter ("the")']);
    expect(wordingProblems('Slides: opening a slide with many shapes is much faster.', 'Fixed')).toEqual(['a speed-up on its own is "Changed:", not "Fixed:"']);
    expect(wordingProblems('Files: a null reference list opens.', 'Fixed')).toEqual(['"null" is a word from the code; say what people see']);
    expect(wordingProblems('the duplicate check sees async calls.', 'Under the hood')).toEqual([]);
    expect(wordingProblems('Canvas: the energy arrow keeps its label.', 'Fixed')).toEqual(['call it "Energy Axis", as the app does']);
    expect(wordingProblems('Settings: the sidebar keeps its accent.', 'Changed')).toEqual(['call it "Side Panel", as the app does']);
  });

  it('asks for the area a change is about, which What\'s New groups by', () => {
    expect(wordingProblems('Undo works in the table.', 'Fixed')[0]).toMatch(/^start with the area it is about, such as "Canvas: …"/);
    expect(wordingProblems('Energy Diagram: undo works in the table.', 'Fixed')).toEqual([]);
    expect(wordingProblems('Undo is tested in the table.', 'Under the hood')).toEqual([]);
  });

  it('finds the style guide\'s banned words, as the UI text lint does in the app (S26, S70), but not in Under the hood lines or quoted text', () => {
    // (batch 1455: these lines are shown in Help ▸ What's New)
    expect(wordingProblems('Document: the caret stays in the table.', 'Fixed')).toEqual(['"caret": use cursor (S70, docs/ui-style.md)']);
    expect(wordingProblems('Spreadsheet: a cell keeps its look after Undo.', 'Fixed')).toEqual(['"its look": use style or formatting, not look (S70, docs/ui-style.md)']);
    expect(wordingProblems('Spreadsheet: the sum is worked out again.', 'Fixed')).toEqual(['"worked out": use calculate (S26, docs/ui-style.md)']);
    expect(wordingProblems('Canvas: Edit > Settings opens.', 'Fixed')).toEqual(['"Edit > Settings": use menu paths with ▸ (S70, docs/ui-style.md)']);
    expect(wordingProblems('the caret check reads its look.', 'Under the hood')).toEqual([]);
    expect(wordingProblems('Files: a heading named "the look" is kept.', 'Fixed')).toEqual([]);
  });

  it('leaves quoted text, ranges, dates, abbreviations, chemistry and a fix that is also faster alone', () => {
    for (const ok of [
      'Knowledge Base: a range written "5 -10" keeps its hyphen.',
      'Spreadsheet: dates such as 2024-03-02 keep their time, and pages 3-5 print.',
      'Files: a sign such as `-120deg` is kept.',
      'SI Project: int. std. C₆D₆ is read as a standard, e.g. in a header.',
      'Canvas: a stereocenter with an undefined group gets no R/S label.',
      'Files: very large Chem4Word structures no longer fail, and open much faster.',
      'Slides: the slide show is now much faster.',
      'Files: 1.0 equiv. of base and approx. five drops are read as amounts.',
    ]) expect(wordingProblems(ok, ok.endsWith('faster.') && !ok.includes('no longer') ? 'Changed' : 'Fixed'), ok).toEqual([]);
  });
});
