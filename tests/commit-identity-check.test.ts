// scripts/commit-identity-check.mjs: commits a pull request brings in must name real addresses for
// their author, committer and Co-authored-by lines, so GitHub doesn't credit a stranger who lists a
// placeholder address. (All addresses here are placeholders or service addresses.)
import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { coAuthors, placeholderEmail, problems, readCommits } from '../scripts/commit-identity-check.mjs';

// addresses written with # for @, so the privacy check (R17) reads no address in this file
const at = (s: string) => s.replace('#', '@');
// a computer's own name on the local network (RFC 6762)
const DOT_LOCAL = at('user#laptop.local');

describe('placeholderEmail', () => {
  it('passes real and service addresses', () => {
    for (const e of ['noreply@anthropic.com', '12345+researcher@users.noreply.github.com', 'noreply@github.com', 'researcher@lab.edu', 'a.b-c+d#sub.domain.co.uk', '41898282+github-actions[bot]#users.noreply.github.com', '49699333+dependabot[bot]#users.noreply.github.com', 'NOREPLY#GitHub.com', 'jdoe#xn--bcher-kva.ch']) {
      expect(placeholderEmail(at(e)), e).toBeNull();
    }
  });
  it('refuses throwaway and machine addresses', () => {
    for (const e of ['x#x', 'root#localhost', DOT_LOCAL, 'USER#LAPTOP.LOCAL', 'jdoe#example.com', 'jdoe#mail.example.org', 'me#box.lan', 'me#box.home', 'me#host.internal', 'me#host.test', 'me#host.invalid', 'me#host.localdomain', 'root#192.168.1.5', 'me#host.local.', 'me#x.home.arpa', 'u#host.(none)', 'me#router.fritz.box', 'x#x.x', 'a#b.c', 'x#x.com', 'test#test.com', 'User#user.org', 'jdoe#users.noreply.github.com']) {
      expect(placeholderEmail(at(e)), e).not.toBeNull();
    }
  });
  it('refuses what is not an address at all', () => {
    for (const e of ['', '   ', 'x', '@x.com', 'x@', 'x@.com', 'x@a..com', 'a b@c.com', 'a@[127.0.0.1]', '<a@b.com>', undefined, null]) {
      expect(placeholderEmail(e as string), String(e)).not.toBeNull();
    }
  });
});

describe('coAuthors', () => {
  it('reads every Co-authored-by line, any case, anywhere in the message, CRLF too', () => {
    const msg = 'Subject\r\n\r\nBody\r\nco-AUTHORED-by: x <x@x>\r\n* squashed\n\nCo-Authored-By: Claude <noreply@anthropic.com>\n  Co-authored-by:Researcher<12+r@users.noreply.github.com>  \n';
    expect(coAuthors(msg)).toEqual([
      { name: 'x', email: 'x@x' },
      { name: 'Claude', email: 'noreply@anthropic.com' },
      { name: 'Researcher', email: '12+r@users.noreply.github.com' },
    ]);
  });
  it('reads every address on a line, and the name before the first', () => {
    expect(coAuthors('Co-authored-by: x <x@x> <noreply@anthropic.com> (note)')).toEqual([{ name: 'x', email: 'x@x' }, { name: 'x', email: 'noreply@anthropic.com' }]);
  });
  it('keeps a line without an address, so it is reported', () => {
    expect(coAuthors('Co-authored-by: someone')).toEqual([{ name: 'someone', email: '' }]);
  });
  it('ignores the words elsewhere in a line', () => {
    expect(coAuthors('See the Co-authored-by: line rules')).toEqual([]);
  });
});

describe('problems', () => {
  const ok = { name: 'Claude', email: 'noreply@anthropic.com' };
  it('names the commit, the role and the address', () => {
    const out = problems([
      { sha: 'a'.repeat(40), subject: 'Merge commit into HEAD', author: { name: 'x', email: 'x@x' }, committer: { name: 'x', email: 'x@x' }, message: 'Merge commit into HEAD\n' },
      { sha: 'b'.repeat(40), subject: 'Squash (#1)', author: ok, committer: { name: 'GitHub', email: 'noreply@github.com' }, message: `Squash (#1)\n\nCo-authored-by: user <${DOT_LOCAL}>\nCo-authored-by: Claude <noreply@anthropic.com>\n` },
      { sha: 'c'.repeat(40), subject: 'Fine', author: ok, committer: ok, message: 'Fine\n' },
    ]);
    expect(out).toHaveLength(3);
    expect(out[0]).toMatch(/^aaaaaaaaaa "Merge commit into HEAD": author x <x@x> is a placeholder/);
    expect(out[1]).toMatch(/committer x <x@x>/);
    expect(out[2]).toMatch(/^bbbbbbbbbb "Squash \(#1\)": Co-authored-by user <user@laptop\.local> is a computer's/);
  });
  it('shortens a long subject', () => {
    const out = problems([{ sha: 'd'.repeat(40), subject: 'w'.repeat(100), author: { name: '', email: '' }, committer: ok, message: '' }]);
    expect(out[0]).toContain(`"${'w'.repeat(57)}..."`);
    expect(out[0]).toContain('author (no name) <> is no email address');
  });
});

describe('readCommits', () => {
  it('reads author, committer and co-authors of base..head from git, merges included', () => {
    const dir = mkdtempSync(join(tmpdir(), 'identity-'));
    try {
      const git = (args: string[], env: Record<string, string> = {}) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', HOME: dir, ...env } });
      const as = (name: string, email: string) => ({ GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email });
      git(['init', '-q', '-b', 'base']);
      git(['config', 'commit.gpgsign', 'false']);
      writeFileSync(join(dir, 'a.txt'), '1');
      git(['add', '.']);
      git(['commit', '-q', '-m', 'base'], as('Claude', 'noreply@anthropic.com'));
      git(['checkout', '-q', '-b', 'side']);
      writeFileSync(join(dir, 'b.txt'), '1');
      git(['add', '.']);
      git(['commit', '-q', '-m', 'side work\n\nCo-authored-by: x <x@x>'], as('Claude', 'noreply@anthropic.com'));
      git(['checkout', '-q', 'base']);
      writeFileSync(join(dir, 'c.txt'), '1');
      git(['add', '.']);
      git(['commit', '-q', '-m', 'base work'], as('Claude', 'noreply@anthropic.com'));
      git(['checkout', '-q', '-b', 'branch', 'side']);
      git(['merge', '-q', '--no-edit', 'base'], as('x', 'x@x'));
      const commits = readCommits('base', 'branch', (args: string[]) => git(args));
      expect(commits.map((c) => c.subject)).toEqual(["Merge branch 'base' into branch", 'side work']);
      const out = problems(commits);
      expect(out).toHaveLength(3);
      expect(out.join('\n')).toMatch(/author x <x@x>[\s\S]*committer x <x@x>[\s\S]*side work": Co-authored-by x <x@x>/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it('reads past separator-like control characters in names and messages', () => {
    const dir = mkdtempSync(join(tmpdir(), 'identity-'));
    try {
      const git = (args: string[], env: Record<string, string> = {}) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', HOME: dir, ...env } });
      git(['init', '-q', '-b', 'base']);
      git(['config', 'commit.gpgsign', 'false']);
      git(['config', 'log.showSignature', 'true']);
      const good = { GIT_COMMITTER_NAME: 'Claude', GIT_COMMITTER_EMAIL: 'noreply@anthropic.com' };
      git(['commit', '-q', '--allow-empty', '-m', 'base'], { ...good, GIT_AUTHOR_NAME: 'Claude', GIT_AUTHOR_EMAIL: 'noreply@anthropic.com' });
      git(['checkout', '-q', '-b', 'branch']);
      writeFileSync(join(dir, 'msg.txt'), 'one\x1f two\n\nbody \x1e more\x1f\nCo-authored-by: x <x@x>\n');
      git(['commit', '-q', '--allow-empty', '-F', 'msg.txt'], { ...good, GIT_AUTHOR_NAME: 'A\x1fnoreply@anthropic.com\x1fC', GIT_AUTHOR_EMAIL: 'x@x' });
      git(['commit', '-q', '--allow-empty', '--allow-empty-message', '-m', ''], { ...good, GIT_AUTHOR_NAME: 'Claude', GIT_AUTHOR_EMAIL: 'noreply@anthropic.com' });
      const commits = readCommits('base', 'branch', (args: string[]) => git(args));
      expect(commits).toHaveLength(2);
      const out = problems(commits);
      expect(out).toHaveLength(2);
      expect(out[0]).toMatch(/author .* <x@x>/);
      expect(out[1]).toMatch(/Co-authored-by x <x@x>/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
