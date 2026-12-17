// Commit identity check: every commit a pull request brings in names a real, owned email address
// for its author, its committer and each "Co-authored-by:" line.
//
// GitHub credits a commit to whichever account lists the commit's email, and a squash merge turns
// the authors of a branch's commits into "Co-authored-by:" lines on the one commit that lands. So a
// commit made under a throwaway identity such as "x <x@x>", or a computer's default such as
// user@<computer name>.local, credits a stranger who happens to list that address, and the stranger
// then shows on the repository's Contributors list and graph for good: taking them off means
// rewriting the history of main. This happened once (a merge made with x@x on a pull request's
// branch, squashed into staging and then main), so this check refuses such addresses before merge.
//
//   node scripts/commit-identity-check.mjs <base> [<head>]
//
// reads the commits in <base>..<head> (<head> is HEAD unless given). The pull request workflow runs it
// on HEAD^1..HEAD^2 (the base and the branch of the merge it checks out); npm run precheck on
// origin/staging..HEAD. To fix a commit it names, give git your real identity
// (git config user.email <address>) and remake the commit on your own branch: for the last one,
// git commit --amend --reset-author --no-edit; for an older one, a rebase with --exec
// "git commit --amend --reset-author --no-edit"; for a Co-authored-by line, edit the message.
import { execFileSync } from 'node:child_process';
import { isMain } from './is-main.mjs';

/**
 * Domains nobody can own or verify on GitHub: the reserved top-level names (RFC 2606, RFC 6761,
 * RFC 6762 for .local, RFC 8375 for home.arpa, RFC 9476 for .alt), the usual names of home and
 * office networks and routers, and .onion.
 */
const RESERVED_TLDS = new Set(['local', 'localdomain', 'localhost', 'lan', 'home', 'internal', 'intranet', 'corp', 'private', 'invalid', 'test', 'example', 'arpa', 'alt', 'onion', 'box', 'router', 'workgroup']);
/** The second-level example domains (RFC 2606). */
const EXAMPLE_DOMAINS = new Set(['example.com', 'example.net', 'example.org', 'example.edu']);
/** GitHub's no-reply form: an account number, then its name (a bot's with [bot]). */
const GITHUB_NOREPLY = /^\d+\+[A-Za-z0-9-]+(?:\[bot\])?@users\.noreply\.github\.com$/i;

/** Why `email` isn't a real address a person or service owns, or null when it looks like one. */
export function placeholderEmail(email) {
  const e = String(email ?? '').trim();
  if (!e) return 'no email address';
  const at = e.lastIndexOf('@');
  if (at <= 0 || at === e.length - 1) return 'not an email address';
  const local = e.slice(0, at), domain = e.slice(at + 1).toLowerCase().replace(/\.$/, '');
  if (/[\s<>@]/.test(local) || /[^a-z0-9.-]/.test(domain)) return 'not an email address';
  if (domain === 'users.noreply.github.com') {
    return GITHUB_NOREPLY.test(e) ? null : 'a GitHub no-reply address without the account number (<number>+<name>@users.noreply.github.com), so GitHub credits whoever has that name';
  }
  const labels = domain.split('.');
  if (labels.length < 2 || labels.some((l) => !l)) return 'a placeholder (the domain has no dot)';
  const tld = labels[labels.length - 1];
  if (RESERVED_TLDS.has(tld)) return `a computer's or network's own name (.${tld}), not an address anyone owns`;
  if (EXAMPLE_DOMAINS.has(labels.slice(-2).join('.'))) return 'an example address nobody owns';
  if (/^\d+$/.test(tld)) return 'an IP address, not an email domain';
  if (!/^[a-z]{2,}$/.test(tld) && !/^xn--[a-z0-9-]+$/.test(tld)) return 'a placeholder (no real top-level domain)';
  // throwaways on real domains: a one-letter domain, or the name repeated as the domain
  const first = labels[labels.length - 2];
  if (first.length === 1) return 'a placeholder (a one-letter domain)';
  if (first === local.toLowerCase()) return 'a placeholder (the name repeated as the domain)';
  return null;
}

/** The "Name <email>" of each Co-authored-by line in a commit message (any case, anywhere in it); every <...> on a line counts. */
export function coAuthors(message) {
  const out = [];
  for (const line of String(message).split(/\r?\n/)) {
    const m = /^\s*co-authored-by\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const who = m[1].trim();
    const addresses = [...who.matchAll(/<([^<>]*)>/g)];
    if (!addresses.length) { out.push({ name: who, email: '' }); continue; }
    const name = who.slice(0, addresses[0].index).trim();
    for (const a of addresses) out.push({ name, email: a[1] });
  }
  return out;
}

/**
 * The problems in a list of commits: one line for each author, committer or co-author whose
 * address is a placeholder, naming the commit.
 * @param {{ sha: string, subject: string, author: {name: string, email: string}, committer: {name: string, email: string}, message: string }[]} commits
 */
export function problems(commits) {
  const out = [];
  for (const c of commits) {
    const where = `${c.sha.slice(0, 10)} "${c.subject.length > 60 ? `${c.subject.slice(0, 57)}...` : c.subject}"`;
    const people = [['author', c.author], ['committer', c.committer], ...coAuthors(c.message).map((p) => ['Co-authored-by', p])];
    for (const [role, p] of people) {
      const why = placeholderEmail(p.email);
      if (why) out.push(`${where}: ${role} ${p.name || '(no name)'} <${p.email}> is ${why}`);
    }
  }
  return out;
}

/** The fields read for each commit, in order (NUL can't be in a name, an address or a message). */
const FIELDS = 7;

/** The commits in base..head, read with git. */
export function readCommits(base, head = 'HEAD', git = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 << 20 })) {
  const raw = git(['-c', 'log.showSignature=false', 'log', '-z', '--no-color', '--format=%H%x00%an%x00%ae%x00%cn%x00%ce%x00%s%x00%B', '--end-of-options', `${base}..${head}`]);
  const parts = raw.split('\0');
  if (parts.length && parts[parts.length - 1] === '') parts.pop();
  if (parts.length % FIELDS) throw new Error(`git log gave ${parts.length} fields, not a multiple of ${FIELDS}`);
  const out = [];
  for (let i = 0; i < parts.length; i += FIELDS) {
    const [sha, an, ae, cn, ce, subject, message] = parts.slice(i, i + FIELDS);
    out.push({ sha: sha.replace(/^\n/, ''), subject, author: { name: an, email: ae }, committer: { name: cn, email: ce }, message });
  }
  return out;
}

export function main(argv = process.argv.slice(2)) {
  const [base, head = 'HEAD', ...rest] = argv;
  if (!base || rest.length) { console.error('usage: node scripts/commit-identity-check.mjs <base> [<head>]'); return 2; }
  let commits;
  try { commits = readCommits(base, head); }
  catch (e) { console.error(`Couldn't read the commits in ${base}..${head}: ${e.message.split('\n')[0]}`); return 2; }
  let bad;
  try { bad = problems(commits); }
  catch (e) { console.error(`Couldn't check the commits in ${base}..${head}: ${e.message}`); return 2; }
  if (!bad.length) {
    console.log(commits.length === 1 ? `Commit identities: the one commit in ${base}..${head} names real addresses.` : `Commit identities: all ${commits.length} commits in ${base}..${head} name real addresses.`);
    return 0;
  }
  console.log(`Commit identities: ${bad.length} placeholder address${bad.length === 1 ? '' : 'es'} in ${base}..${head}.`);
  for (const b of bad) console.log(`  ${b}`);
  console.log('\nGitHub credits a commit to whichever account lists its address, and a squash merge keeps the');
  console.log('branch\'s authors as Co-authored-by lines, so a stranger would join the Contributors list for good.');
  console.log('Set your real address (git config user.email <address>) and remake these commits on your branch:');
  console.log('git commit --amend --reset-author --no-edit for the last one, or a rebase with --exec for older ones.');
  return 1;
}

if (isMain(import.meta.url)) process.exitCode = main();
