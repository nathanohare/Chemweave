// The workflows in .github/workflows: steps that call an outside service try again before they
// give up, and nothing is published from a pull request or a try-out run.
//
// Why (2026-11-24): the Web version deploy (#699) and the Windows signing step (#705)
// both failed in jobs that run only on main. Nothing tried them before the merge, and the signing
// step gave up on Azure's first refusal. So: workflow changes are tried on their pull request
// (each main-only workflow builds without publishing there), and every call to an outside service
// goes through scripts/retry.mjs, or is listed in NOT_RETRIED below with the reason.

import { describe, it, expect } from 'vitest';
// @ts-expect-error a plain JavaScript script
import { TARGETS as APPLE } from '../scripts/check-apple.mjs';
import { parseArgs, run } from '../scripts/retry.mjs';
import { readFileSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const DIR = '.github/workflows';
const workflows = readdirSync(DIR).filter((f) => f.endsWith('.yml'));
const text = (f: string) => readFileSync(join(DIR, f), 'utf8');

// Commands that reach a service outside the runner (Windows signing has its own retrying script,
// checked below). Package installs (npm ci, pip, cargo build)
// are left out: their tools already try again by themselves.
const OUTSIDE = /\b(gh (api|release \w+)|curl\b|git (push|clone)\b|cargo install\b|xcrun (altool|notarytool)\b)/;
const RETRIED = /node (\S*scripts\/retry\.mjs|"\$retry") --/;

// Outside calls that deliberately don't go through retry.mjs, each with its reason.
const NOT_RETRIED: { file: string; match: RegExp; why: string }[] = [
  { file: '*', match: /gh release create\b/, why: 'a create that fails part way can leave the release behind, and creating the same tag again then fails anyway; re-run the job' },
  { file: '*', match: /gh release view\b/, why: 'asks whether a release exists: "no" is a non-zero exit, so trying again would only wait' },
  { file: 'ci.yml', match: /curl -sf http:\/\/localhost/, why: 'the app served on this runner, not an outside service; the loop already waits for it' },
  { file: 'staging-checks.yml', match: /curl -sf http:\/\/localhost/, why: 'as in ci.yml' },
  { file: 'staging-checks.yml', match: /staging-checks\.yml\/dispatches"/, why: 'only starts the batch on staging: a failure shows as a red run on main, and the next night covers what it left (the job checks nothing out, so no retry.mjs)' },
  { file: 'staging-checks.yml', match: /gh api "repos\/\$GITHUB_REPOSITORY\/issues(\/\$open\/comments)?" /, why: 'an issue or comment written twice would be noise; when it fails, the batch is not recorded and the next one reports it' },
  { file: 'main-from-staging.yml', match: /gh api\b/, why: 'moving a pull request opened into main, and its comment: a failure leaves the check red on the pull request at once, and most failures (a fork\'s read-only token, a pull request into staging that already exists) would only fail again. Likewise the read of the release keys\' last run: re-run that job (it has no checkout, so no retry.mjs)' },
  { file: 'release-keys.yml', match: /git push --dry-run\b/, why: 'the deploy key check sends nothing and tries three times by itself (the job has no checkout, so no retry.mjs)' },
  { file: 'ci.yml', match: /gh api\b/, why: 'pull-request checks: a failure shows on the pull request at once and is re-run there (the first call runs before the checkout)' },
];

/** The lines of a workflow's run: scripts, without comment lines. */
function scriptLines(src: string): { line: string; n: number }[] {
  const out: { line: string; n: number }[] = [];
  src.split('\n').forEach((line, i) => {
    const t = line.trim();
    if (!t || t.startsWith('#')) return;
    out.push({ line: t, n: i + 1 });
  });
  return out;
}

describe('outside services are tried again (scripts/retry.mjs)', () => {
  it('every call to an outside service goes through retry.mjs or is listed with its reason', () => {
    const missing: string[] = [];
    for (const f of workflows) {
      for (const { line, n } of scriptLines(text(f))) {
        if (!OUTSIDE.test(line) || RETRIED.test(line)) continue;
        if (NOT_RETRIED.some((x) => (x.file === '*' || x.file === f) && x.match.test(line))) continue;
        missing.push(`${f}:${n}: ${line}`);
      }
    }
    expect(missing, 'wrap these in `node scripts/retry.mjs -- …`, or add them to NOT_RETRIED with the reason').toEqual([]);
  });

  it('a script that changes folder reaches retry.mjs by a full path', () => {
    const wrong: string[] = [];
    for (const f of workflows) {
      let moved = false;
      for (const { line, n } of scriptLines(text(f))) {
        if (/^(- |run:|[a-z_-]+:\s*$)/.test(line)) moved = false; // a new step or key
        if (/(^|[;&|]\s*)cd /.test(line) && !/^\(/.test(line)) moved = true;
        if (moved && /node scripts\/retry\.mjs/.test(line)) wrong.push(`${f}:${n}: ${line}`);
      }
    }
    expect(wrong, 'after a cd, use retry="$PWD/scripts/retry.mjs" before it, then node "$retry" --').toEqual([]);
  });

  it('every NOT_RETRIED entry still matches a line (so the list shrinks when a call goes)', () => {
    for (const x of NOT_RETRIED) {
      const files = x.file === '*' ? workflows : [x.file];
      const hit = files.some((f) => scriptLines(text(f)).some(({ line }) => x.match.test(line)));
      expect(hit, `${x.file} ${x.match}`).toBe(true);
    }
  });

  it('the Windows signing step goes through its own retrying script', () => {
    expect(text('desktop-build.yml')).toContain('scripts/sign-windows.mjs');
  });
});

/** What desktop.yml publishes: the job that makes it, and its artifact. */
const PUBLISHED = [['windows', 'chem-illustrator-windows'], ['macos', 'chem-illustrator-macos'], ['linux', 'chem-illustrator-linux'], ['command-line', 'chemweave-command-line']];

/** One job of a workflow, from its name to the next job's (or a comment between them). */
function jobOf(src: string, job: string): string {
  const at = src.indexOf(`\n  ${job}:\n`);
  if (at < 0) return '';
  const end = src.slice(at + 1).search(/\n {2}\S/);
  return end < 0 ? src.slice(at) : src.slice(at, at + 1 + end + 1);
}

describe('main-only workflows are tried on their pull request without publishing', () => {
  it('the Web version builds on a pull request that changes it, and deploys only from main', () => {
    const src = text('pages.yml');
    expect(src).toMatch(/pull_request:\n\s+paths: \[\.github\/workflows\/pages\.yml/);
    expect(src).toMatch(/deploy:\n\s+needs: build\n(\s+#.*\n)*\s+if: github\.ref == 'refs\/heads\/main' && github\.event_name != 'pull_request'/);
  });

  it('the npm job publishes the downloaded file and picks "latest" only for the newest version', () => {
    const src = text('desktop.yml');
    const at = src.indexOf('- name: Publish the command line to npm');
    expect(at).toBeGreaterThan(0);
    const end = src.slice(at).search(/\n {0,6}\S/);
    const step = end < 0 ? src.slice(at) : src.slice(at, at + end);
    // npm's newest is asked with retries and never guessed: a failed ask must not give "latest"
    expect(step).toContain('newest=$(node scripts/retry.mjs -- npm view chemweave version)\n');
    // every npm publish names a file path npm can't take for a GitHub "user/repo" (v0.1.308 failed so)
    const publishes = [...step.matchAll(/npm publish "([^"]+)"/g)].map((m) => m[1]);
    expect(publishes.length).toBeGreaterThan(0);
    for (const p of publishes) expect(p).toMatch(/^\.\//);
    // the "older" tag test: exit 0 (tag older) only when npm's newest is above this version
    const js = /node -e '([^']+)' "\$newest" "\$VERSION"/.exec(step)?.[1];
    expect(js).toBeTruthy();
    const older = (newest: string, version: string) =>
      spawnSync(process.execPath, ['-e', js!, newest, version]).status === 0;
    expect(older('0.1.0', '0.1.308')).toBe(false);
    expect(older('0.1.309', '0.1.308')).toBe(true);
    expect(older('0.2.0', '0.1.308')).toBe(true);
    expect(older('0.1.308', '0.2.0')).toBe(false); // a smaller minor must not count as newer
    expect(older('0.1.308', '1.0.0')).toBe(false);
    expect(older('0.1.308', '0.1.308')).toBe(false);
  });

  it('the Desktop app builds on a pull request that changes it, and publishes only from main', () => {
    const src = text('desktop.yml');
    expect(src).toMatch(/pull_request:\n\s+paths:\n\s+- \.github\/workflows\/desktop\.yml/);
    // the release flag is set only for a push to main with the updater key
    expect(src).toContain('if [ "$GITHUB_REF" = "refs/heads/main" ] && [ "$SIGNED" = "true" ]; then echo "release=true"');
    // each publish waits for the release flag and its own build only, and npm for the command line's
    for (const [job, artifact] of PUBLISHED) {
      expect(jobOf(src, `publish-${job}`), job).toContain([
        `    needs: [plan, ${job}]`,
        `    if: \${{ !cancelled() && needs.plan.outputs.release == 'true' && needs.${job}.result == 'success' }}`,
      ].join('\n'));
      expect(jobOf(src, `publish-${job}`), job).toContain(`artifact: ${artifact}\n${job === 'command-line' ? '' : `      system: ${job}\n`}      systems: `);
    }
    expect(src).toMatch(/npm:\n\s+needs: \[plan, command-line, publish-command-line\]\n(\s+#.*\n)*\s+if: \$\{\{ !cancelled\(\) && needs\.plan\.outputs\.release == 'true' && needs\.command-line\.result == 'success' && needs\.publish-command-line\.result == 'success' && vars\.NPM_PUBLISH == 'true' \}\}/);
    // code signing and notarization only on main: a pull request builds unsigned (maintainer, 2026-11-24)
    const build = text('desktop-build.yml');
    for (const step of ['Get the Windows signing tool from the cache', 'Sign the Windows app and installers', 'Sign and notarise the Mac app']) {
      const at = build.indexOf(`- name: ${step}`);
      expect(at, step).toBeGreaterThan(0);
      const body = build.slice(at, build.indexOf('\n      - ', at + 1));
      expect(body, step).toMatch(/if: inputs\.platform == '\w+' && github\.ref == 'refs\/heads\/main'/);
    }
  });

  it('the updater key is read only by jobs of the release environment, and only on main', () => {
    const KEY = 'secrets.TAURI_SIGNING_PRIVATE_KEY', ENV = "    environment: ${{ github.ref == 'refs/heads/main' && 'release' || '' }}\n";
    expect(workflows.filter((f) => text(f).includes(KEY))).toEqual(['desktop-build.yml', 'desktop.yml', 'release-keys.yml']);
    for (const [f, job] of [['desktop-build.yml', 'build'], ['desktop.yml', 'plan']]) {
      expect(jobOf(text(f), job), f).toContain(ENV);
      expect(jobOf(text(f), job).split(KEY).length, f).toBe(text(f).split(KEY).length);
    }
    expect(text('desktop.yml')).toContain(`SIGNED: \${{ github.ref == 'refs/heads/main' && ${KEY} != '' }}\n`);
    expect(text('desktop-build.yml')).toContain(`TAURI_SIGNING_PRIVATE_KEY: \${{ github.ref == 'refs/heads/main' && ${KEY} || '' }}\n`);
  });

  it('a build of main without the updater key fails, and any other build goes on unpublished', () => {
    const script = stepScript(text('desktop.yml'), 'See what to build');
    const dir = mkdtempSync(join(tmpdir(), 'plan-'));
    const plan = (ref: string, signed: string, repo = 'nathanohare/Chemweave') => {
      const out = join(dir, 'out.txt');
      writeFileSync(out, '');
      const r = spawnSync('bash', ['-e', '-c', script], { encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: out, GITHUB_REPOSITORY: repo, GITHUB_REF: ref, SIGNED: signed, PRIVATE: 'false', ALL: '' } });
      return [r.status, /release=(\w+)/.exec(readFileSync(out, 'utf8'))?.[1]];
    };
    try {
      expect(plan('refs/heads/main', 'true')).toEqual([0, 'true']);
      expect(plan('refs/heads/main', 'false')).toEqual([1, 'false']);
      expect(plan('refs/heads/main', 'false', 'someone/copy')).toEqual([0, 'false']);
      expect(plan('refs/heads/staging', 'false')).toEqual([0, 'false']);
      expect(plan('refs/pull/1/merge', 'true')).toEqual([0, 'false']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('the key is tried before anything is built or published', () => {
    const src = text('desktop.yml'), job = jobOf(src, 'plan');
    expect(job).toMatch(/- name: Try the signing key\n        if: steps\.pick\.outputs\.release == 'true'\n[\s\S]*run: node scripts\/release\.mjs try-key\n/);
    for (const p of ['windows', 'macos', 'linux', 'command-line']) expect(jobOf(src, p), p).toContain('    needs: plan\n');
  });

  // Why (2026-12-23): GitHub had no Mac to give for hours, and the finished Windows and Linux
  // installers of that version waited for it, because one job published all of them at once.
  it('each system is built and published on its own, and what is ready together is all published', () => {
    const src = text('desktop.yml');
    for (const p of ['windows', 'macos', 'linux']) {
      const job = jobOf(src, p);
      expect(job, p).toContain('    needs: plan\n');
      expect(job, p).toContain('uses: ./.github/workflows/desktop-build.yml');
      expect(job, p).toContain(`platform: ${p}\n`);
    }
    // a version still waiting for a machine must not hold up (or be dropped for) the next one
    expect(src).toContain('group: desktop-${{ github.event.pull_request.number || github.run_id }}');
    // one publish at a time, and every one of them gets its turn: without "queue: max" GitHub
    // drops the one that was waiting when another arrives (docs.github.com, Workflow syntax, concurrency)
    expect(text('desktop-publish.yml')).toMatch(/concurrency:\n\s+group: publish-release\n\s+cancel-in-progress: false\n\s+queue: max\n/);
    // the release the app reads is asked for by name: it keeps its first date, so a list of the
    // newest 100 would leave it out after a while, and every publish would stop there
    expect(text('desktop-publish.yml')).toContain('if ! gh release view latest-installers --json tagName');
    expect(text('desktop-publish.yml')).not.toContain('gh release list');
    // "latest" goes only to a complete version: the download links and older apps read it
    const mark = stepScript(text('desktop-publish.yml'), 'Mark the highest complete version as latest');
    expect(mark.indexOf('release.mjs complete "$VERSION" out/latest.json')).toBeGreaterThan(-1);
    expect(mark.indexOf('release.mjs complete')).toBeLessThan(mark.indexOf('--latest'));
  });

  it('a version is marked Stable only once every system has its installer', () => {
    const src = text('stable.yml');
    const check = src.indexOf('node "$release" complete "${TAG#v}" latest.json');
    expect(check).toBeGreaterThan(0);
    expect(src.slice(check).split('\n')[0]).toMatch(/\|\| \{ .*exit 1; \}$/);
    expect(check).toBeLessThan(src.indexOf('mv latest.json stable.json'));
  });

  it('the iPad app runs on a pull request that changes it, and never sends one to TestFlight', () => {
    const src = text('ios.yml');
    expect(src).toMatch(/pull_request:\n\s+paths: \[\.github\/workflows\/ios\.yml,/);
    const ship = src.match(/SHIP: \$\{\{(.*)\}\}/)?.[1] ?? '';
    expect(ship).toContain("github.event_name != 'pull_request'");
    expect(ship).toContain("github.ref == 'refs/heads/main'");
    // inputs.ship is empty on a push, and GitHub compares empty with false as equal, so a bare
    // `inputs.ship != false` would stop every merge from shipping
    expect(ship).not.toMatch(/inputs\.ship != false/);
    expect(ship).toContain("(github.event_name != 'workflow_dispatch' || inputs.ship)");
    expect(src.match(/if: env\.SHIP == 'true'/g)?.length).toBe(2);
  });

  it('the structure reader model and the wiki publish only from main', () => {
    expect(text('recognition-model.yml')).toMatch(/name: Publish\n(\s+#.*\n)*\s+if: github\.event_name != 'pull_request' && github\.ref == 'refs\/heads\/main'/);
    expect(text('wiki.yml')).toMatch(/if \[ "\$GITHUB_EVENT_NAME" = "pull_request" \]; then[\s\S]*?exit 0[\s\S]*?git push/);
  });

  it('a pull request never gets write access for the whole Web version or Desktop app workflow', () => {
    for (const f of ['pages.yml', 'desktop.yml', 'desktop-build.yml', 'desktop-publish.yml']) {
      const top = text(f).split('\njobs:')[0];
      expect(top, f).toMatch(/permissions:\n\s+contents: read\n/);
      expect(top, f).not.toMatch(/: write/);
    }
  });

  it('a fix\'s tests are run on the code before it, on every pull request but staging into main', () => {
    const src = text('fix-tests.yml');
    expect(src).toContain('types: [opened, synchronize, reopened, labeled, unlabeled, edited, ready_for_review]');
    // an edit runs it again only when the description changed
    expect(src).toContain("github.event.action != 'edited' || github.event.changes.body != null");
    // a changed base branch runs it again too
    expect(src).toContain('github.event.changes.base != null');
    // the concurrency group is on the job, so a skipped run never cancels a running one
    expect(src).not.toMatch(/^concurrency:/m);
    expect(src).toMatch(/\n    if: >-[\s\S]*\n    concurrency:\n      group: fix-tests-\$\{\{ github\.event\.pull_request\.number \}\}\n      cancel-in-progress: true\n    runs-on:/);
    // the description reaches the script as an environment variable, never inside a command
    expect(src.match(/PR_BODY: \$\{\{ github\.event\.pull_request\.body \}\}/g)).toHaveLength(2);
    expect(src).not.toMatch(/run:.*pull_request\.body/);
    expect(src).toContain("!(github.head_ref == 'staging' && github.event.pull_request.head.repo.full_name == github.repository)");
    expect(src).toContain("github.event.label.name == 'no failing test'");
    // the base is the merge commit's first parent, so both must be fetched
    expect(src).toContain('fetch-depth: 2');
    expect(src).toMatch(/run: node scripts\/fix-tests\.mjs plan HEAD\^1 "\$LABELS"/);
    expect(src).toMatch(/if: steps\.plan\.outputs\.run == 'true'\n\s+run: npm ci/);
    // nothing is set up or restored before the plan
    expect(src.indexOf('setup-node')).toBeGreaterThan(src.indexOf('id: plan'));
    expect(src).toMatch(/run: node scripts\/fix-tests\.mjs check HEAD\^1 "\$LABELS"/);
  });

  it('workflow files are linted on every pull request that changes them', () => {
    const src = text('workflow-lint.yml');
    expect(src).toContain("paths: ['.github/workflows/**']");
    expect(src).toMatch(/uses: docker:\/\/rhysd\/actionlint:\d+\.\d+\.\d+/);
  });
});

// a POSIX shell runs the step's script; skipped on Windows, where CI never runs it
describe.skipIf(process.platform === 'win32')('only staging merges into main (main-from-staging.yml)', () => {
  const src = text('main-from-staging.yml');
  // the script of the step named "Only staging merges into main": the lines under its "run: |"
  const lines = src.split('\n');
  const step = lines.findIndex((l) => /^\s+- name: Only staging merges into main$/.test(l));
  const at = lines.findIndex((l, i) => i > step && /^\s+run: \|$/.test(l));
  const indent = lines[at + 1].match(/^\s*/)![0].length;
  const body: string[] = [];
  for (const l of lines.slice(at + 1)) {
    if (l.trim() && l.match(/^\s*/)![0].length < indent) break;
    body.push(l.slice(indent));
  }
  const script = body.join('\n');

  /** Runs the step's script with a stand-in `gh` that logs each call; the move and the comment
   * exit with `patch` and `comment`. */
  function check(env: Record<string, string>, patch = 0, comment = 0) {
    const dir = mkdtempSync(join(tmpdir(), 'main-from-staging-'));
    const log = join(dir, 'calls.log');
    writeFileSync(join(dir, 'gh'), `#!/bin/sh\necho "$*" >> "${log}"\ncase "$*" in *PATCH*) exit ${patch};; *comments*) exit ${comment};; esac\n`, { mode: 0o755 });
    const r = spawnSync('bash', ['-e', '-c', script], {
      env: { PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'owner/app', GITHUB_RUN_ATTEMPT: '1', PR: '7', HEAD_REPO: 'owner/app', ...env },
      encoding: 'utf8',
    });
    let calls = '';
    try { calls = readFileSync(log, 'utf8'); } catch { /* no calls */ }
    rmSync(dir, { recursive: true, force: true });
    return { code: r.status, out: r.stdout, calls };
  }

  it('is a required-check-shaped job on pull requests into main', () => {
    expect(src).toMatch(/pull_request:\n\s+branches: \[main\]\n(\s+#.*\n)*\s+types: \[opened, reopened, synchronize, edited\]/);
    // the ruleset on main requires the check by this name
    expect(src).toMatch(/\n    name: staging only\n/);
    expect(src).toMatch(/\n      pull-requests: write\b/);
    expect(src).toMatch(/\n      GH_TOKEN: \$\{\{ github\.token \}\}\n/);
    // an edit just after opening must not cancel the run that moves the pull request
    expect(src).toMatch(/cancel-in-progress: false/);
    // nothing from the pull request runs, and its branch name reaches the script through env only
    expect(src).not.toMatch(/actions\/checkout/);
    expect(script).not.toContain('${{');
  });

  it('passes a pull request from this repository\'s staging, with no calls', () => {
    for (const ACTION of ['opened', 'reopened', 'synchronize', 'edited']) {
      const r = check({ HEAD_REF: 'staging', ACTION });
      expect(r.code, ACTION).toBe(0);
      expect(r.calls, ACTION).toBe('');
    }
  });

  it('fails a staging branch from a fork, or with no repository, without trying to move it', () => {
    for (const HEAD_REPO of ['someone/app', '']) {
      const r = check({ HEAD_REF: 'staging', HEAD_REPO, ACTION: 'opened' });
      expect(r.code, HEAD_REPO).toBe(1);
      expect(r.calls, HEAD_REPO).toBe('');
    }
    expect(check({ HEAD_REF: 'staging', HEAD_REPO: 'someone/app', ACTION: 'opened' }).out).toContain('someone/app:staging');
  });

  it('moves a newly opened pull request from another branch to staging, comments, and passes', () => {
    const r = check({ HEAD_REF: 'feature', ACTION: 'opened' });
    expect(r.code).toBe(0);
    expect(r.calls).toMatch(/api -X PATCH repos\/owner\/app\/pulls\/7 -f base=staging/);
    expect(r.calls).toMatch(/repos\/owner\/app\/issues\/7\/comments/);
  });

  it('still passes once moved when the comment fails', () => {
    const r = check({ HEAD_REF: 'feature', ACTION: 'opened' }, 0, 1);
    expect(r.code).toBe(0);
    expect(r.out).toContain('could not be posted');
  });

  it('stays red when the move is refused', () => {
    const r = check({ HEAD_REF: 'feature', ACTION: 'opened' }, 1);
    expect(r.code).toBe(1);
    expect(r.calls).not.toMatch(/comments/);
  });

  it('leaves the base alone on a reopen, a re-run, an edit or a push, and fails, so the merge needs the bypass box', () => {
    for (const [ACTION, GITHUB_RUN_ATTEMPT] of [['reopened', '1'], ['opened', '2'], ['edited', '1'], ['synchronize', '1']]) {
      const r = check({ HEAD_REF: 'feature', ACTION, GITHUB_RUN_ATTEMPT });
      expect(r.code, `${ACTION} ${GITHUB_RUN_ATTEMPT}`).toBe(1);
      expect(r.calls, `${ACTION} ${GITHUB_RUN_ATTEMPT}`).toBe('');
    }
  });
});

/** The script of a workflow's step: the lines under its "run: |", without their indent. */
function stepScript(src: string, name: string): string {
  const lines = src.split('\n');
  const step = lines.findIndex((l) => l.trim() === `- name: ${name}`);
  if (step < 0) throw new Error(`no step named ${name}`);
  const at = lines.findIndex((l, i) => i > step && /^\s+run: \|$/.test(l));
  const indent = lines[at + 1].match(/^\s*/)![0].length;
  const body: string[] = [];
  for (const l of lines.slice(at + 1)) {
    if (l.trim() && l.match(/^\s*/)![0].length < indent) break;
    body.push(l.slice(indent));
  }
  return body.join('\n');
}

it('the speed comparison, which builds any version asked for, does not run on main, whose caches releases use', () => {
  expect(jobOf(text('speed.yml'), 'windows')).toContain("    if: github.ref != 'refs/heads/main'\n");
});

describe.skipIf(process.platform === 'win32')('the release keys are for main only (release-keys.yml)', () => {
  it('fails unless the environment has one rule, the branch main', () => {
    const script = stepScript(text('release-keys.yml'), 'The environment is for main only').replaceAll('node scripts/retry.mjs -- ', '');
    const look = (policy: { protected_branches: boolean; custom_branch_policies: boolean } | null, rules: { name: string; type?: string }[] = []) => {
      const dir = mkdtempSync(join(tmpdir(), 'environment-'));
      writeFileSync(join(dir, 'gh'), `#!/bin/sh\ncase "$2" in *deployment-branch-policies*) echo '${JSON.stringify({ branch_policies: rules })}';; *) echo '${JSON.stringify({ deployment_branch_policy: policy })}';; esac\n`, { mode: 0o755 });
      const r = spawnSync('bash', ['-e', '-c', script], { encoding: 'utf8', env: { PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'owner/app', RUNNER_TEMP: dir } });
      rmSync(dir, { recursive: true, force: true });
      return r.status;
    };
    // the shapes of GitHub's REST API, "Get an environment" and "List deployment branch policies"
    const chosen = { protected_branches: false, custom_branch_policies: true }, main = { name: 'main', type: 'branch' };
    expect(look(chosen, [main])).toBe(0);
    for (const rules of [[], [main, { name: 'staging', type: 'branch' }], [{ name: '*', type: 'branch' }], [{ name: 'main', type: 'tag' }]]) expect(look(chosen, rules), JSON.stringify(rules)).toBe(1);
    expect(look({ protected_branches: true, custom_branch_policies: false })).toBe(1);
    expect(look(null)).toBe(1);
  });

  it('fails while a key is a secret of the whole repository, and names it', () => {
    const script = stepScript(text('release-keys.yml'), 'Neither key is a secret of the whole repository');
    const look = (SIGNING: string, CHANGELOG: string) => {
      const r = spawnSync('bash', ['-e', '-c', script], { encoding: 'utf8', env: { PATH: process.env.PATH, SIGNING, CHANGELOG } });
      return [r.status, /::error::(.*) can be read/.exec(r.stdout)?.[1] ?? ''];
    };
    expect(look('false', 'false')).toEqual([0, '']);
    expect(look('true', 'false')).toEqual([1, 'TAURI_SIGNING_PRIVATE_KEY']);
    expect(look('false', 'true')).toEqual([1, 'CHANGELOG_DEPLOY_KEY']);
    expect(look('true', 'true')).toEqual([1, 'TAURI_SIGNING_PRIVATE_KEY and CHANGELOG_DEPLOY_KEY']);
  });
});

describe.skipIf(process.platform === 'win32')('the pull request from staging asks how the release keys last did (main-from-staging.yml)', () => {
  const src = text('main-from-staging.yml');
  const script = stepScript(src, 'The release keys passed their last check on main');

  /** Runs the step with a stand-in for gh that answers with these runs, newest first, or fails with `error`. */
  function ask(runs: { status?: string; conclusion: string | null; event?: string }[], error = '') {
    const dir = mkdtempSync(join(tmpdir(), 'release-keys-'));
    writeFileSync(join(dir, 'runs.json'), JSON.stringify({ workflow_runs: runs.map((r) => ({ status: 'completed', event: 'schedule', ...r })) }));
    // (called as: gh api <address> --jq <filter>)
    writeFileSync(join(dir, 'gh'), error ? `#!/bin/sh\necho "${error}" >&2\nexit 1\n` : `#!/bin/sh\nexec jq -r "$4" "${dir}/runs.json"\n`, { mode: 0o755 });
    const r = spawnSync('bash', ['-e', '-c', script], { encoding: 'utf8', env: { PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'owner/app', GITHUB_SERVER_URL: 'https://github.com', RUNNER_TEMP: dir } });
    rmSync(dir, { recursive: true, force: true });
    return [r.status, /::(\w+)::/.exec(r.stdout)?.[1] ?? ''];
  }

  it('has no key and checks nothing out', () => {
    expect(src).not.toMatch(/secrets\.|actions\/checkout/);
    expect(src).toMatch(/\n  deploy-key:\n    name: deploy key\n(\s+#.*\n)*    if: github\.head_ref == 'staging' && github\.event\.pull_request\.head\.repo\.full_name == github\.repository\n/);
    expect(script).not.toContain('${{');
  });

  it('passes after a good run, fails after a bad one, and warns when there was none yet', () => {
    const good = { conclusion: 'success' };
    expect(ask([good, { conclusion: 'failure' }])).toEqual([0, '']);
    // an older good run says nothing about a newer one that failed, was stopped or is still going
    for (const newest of [{ conclusion: 'failure' }, { conclusion: 'cancelled' }, { conclusion: 'startup_failure' }, { status: 'in_progress', conclusion: null }, { status: 'queued', conclusion: null }]) expect(ask([newest, good]), JSON.stringify(newest)).toEqual([1, 'error']);
    // (a fork's branch named main)
    expect(ask([{ conclusion: 'success', event: 'pull_request' }, { conclusion: 'failure' }])).toEqual([1, 'error']);
    expect(ask([])).toEqual([0, 'warning']);
    // (the workflow is not on main yet)
    expect(ask([], 'gh: Not Found (HTTP 404)')).toEqual([0, 'warning']);
    expect(ask([], 'gh: Server Error (HTTP 502)')).toEqual([1, 'error']);
  });
});

// Why (2026-11-30): the CHANGELOG.md push with the deploy key (#867) runs only in the release on
// main, so a missing or read-only key would first show in a release.
describe.skipIf(process.platform === 'win32')('the deploy key is tried on main without a release (release-keys.yml)', () => {
  const src = text('release-keys.yml');
  const job = src.slice(src.indexOf('\n  deploy-key:'));
  const script = stepScript(src, 'The CHANGELOG.md push to main can authenticate');
  const release = stepScript(text('desktop-publish.yml'), 'Update CHANGELOG.md');

  /** Runs the step with stand-ins for git and ssh-keygen that log each call. `lsRemote` is what
   * `git ls-remote` prints; `push` and `keygen` are the exit codes of the push and the key check. */
  function check(env: Record<string, string>, { lsRemote = 'abc123\trefs/heads/main', push = 0, keygen = 0 } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'deploy-key-'));
    const bin = join(dir, 'bin');
    const temp = join(dir, 'temp');
    const log = join(dir, 'calls.log');
    for (const d of [bin, temp]) mkdirSync(d);
    writeFileSync(join(bin, 'git'), `#!/bin/sh\necho "git $*" >> "${log}"\ncase "$1" in ls-remote) printf '${lsRemote}\\n';; push) exit ${push};; init) mkdir -p "$3";; esac\n`, { mode: 0o755 });
    writeFileSync(join(bin, 'ssh-keygen'), `#!/bin/sh\necho "ssh-keygen $*" >> "${log}"\nexit ${keygen}\n`, { mode: 0o755 });
    const r = spawnSync('bash', ['-e', '-c', script], {
      env: { PATH: `${bin}:${process.env.PATH}`, GITHUB_REPOSITORY: 'owner/app', RUNNER_TEMP: temp, PAUSE: '0', ...env },
      encoding: 'utf8',
    });
    let calls = '';
    try { calls = readFileSync(log, 'utf8'); } catch { /* no calls */ }
    const keyLeft = existsSync(join(temp, 'changelog_key'));
    rmSync(dir, { recursive: true, force: true });
    return { code: r.status, out: r.stdout, calls, keyLeft };
  }
  const KEY = '-----BEGIN OPENSSH PRIVATE KEY-----\r\nabc\r\n-----END OPENSSH PRIVATE KEY-----';

  it('each key is read only on main, by a job of the release environment, and nothing else reads the deploy key', () => {
    expect(jobOf(src, 'only-main')).not.toMatch(/^    environment:/m);
    for (const [name, key] of [['signing-key', 'TAURI_SIGNING_PRIVATE_KEY'], ['deploy-key', 'CHANGELOG_DEPLOY_KEY']]) {
      expect(jobOf(src, name), name).toMatch(/\n    if: github\.ref == 'refs\/heads\/main'\n/);
      expect(jobOf(src, name), name).toContain('\n    environment: release\n');
      expect(jobOf(src, name), name).toContain(`: \${{ secrets.${key} }}\n`);
    }
    expect(job).not.toMatch(/actions\/checkout/);
    expect(script).not.toContain('${{');
    expect(workflows.filter((f) => text(f).includes('secrets.CHANGELOG_DEPLOY_KEY'))).toEqual(['desktop-publish.yml', 'release-keys.yml']);
    expect(jobOf(text('desktop-publish.yml'), 'publish')).toContain('\n    environment: release\n');
  });

  it('sets the key up as the release does (same checks, pinned host key and ssh options)', () => {
    const same = (s: string) => s.split('\n').filter((l) => /ssh-keygen|known_hosts|GIT_SSH_COMMAND=|umask 077|trap /.test(l)).filter((l) => !l.includes('::error::'));
    expect(same(script).length).toBe(5);
    expect(same(script)).toEqual(same(release));
  });

  it('reads main and asks for a push without sending one, then passes', () => {
    const r = check({ DEPLOY_KEY: KEY });
    expect(r.code, r.out).toBe(0);
    expect(r.calls).toContain('git ls-remote git@github.com:owner/app.git refs/heads/main');
    expect(r.calls).toContain('git fetch -q --depth 1 --filter=blob:none git@github.com:owner/app.git abc123');
    expect(r.calls).toContain('git push --dry-run git@github.com:owner/app.git abc123:refs/heads/main');
    for (const line of r.calls.split('\n').filter((l) => l.startsWith('git push'))) expect(line).toContain('--dry-run');
    expect(r.keyLeft).toBe(false);
  });

  it('fails with a clear message when the secret is missing, without calling git', () => {
    const r = check({ DEPLOY_KEY: '' });
    expect(r.code).toBe(1);
    expect(r.out).toContain('no CHANGELOG_DEPLOY_KEY secret');
    expect(r.calls).toBe('');
  });

  it('fails when the secret is not a key without a passphrase', () => {
    const r = check({ DEPLOY_KEY: KEY }, { keygen: 1 });
    expect(r.code).toBe(1);
    expect(r.out).toContain('not a private key without a passphrase');
    expect(r.calls).not.toContain('git ');
    expect(r.keyLeft).toBe(false);
  });

  it('fails when GitHub refuses the key for reading, after three tries', () => {
    const r = check({ DEPLOY_KEY: KEY }, { lsRemote: '' });
    expect(r.code).toBe(1);
    expect(r.out).toContain('GitHub refused the CHANGELOG_DEPLOY_KEY key');
    expect(r.calls.match(/git ls-remote/g)).toHaveLength(3);
    expect(r.calls).not.toContain('git push');
  });

  it('takes only main itself from the read, not a branch whose name ends the same', () => {
    const r = check({ DEPLOY_KEY: KEY }, { lsRemote: 'bad999\\trefs/heads/x/refs/heads/main\\nabc123\\trefs/heads/main' });
    expect(r.code, r.out).toBe(0);
    expect(r.calls).toContain('git push --dry-run git@github.com:owner/app.git abc123:refs/heads/main');
    expect(r.calls).not.toContain('bad999');
  });

  it('fails when GitHub would not take a push with it (a read-only key)', () => {
    const r = check({ DEPLOY_KEY: KEY }, { push: 128 });
    expect(r.code).toBe(1);
    expect(r.out).toContain('Allow write access');
    expect(r.calls.match(/git push --dry-run/g)).toHaveLength(3);
    expect(r.keyLeft).toBe(false);
  });
});

describe('the ECMA-376 schemas come from the cache before Ecma (ci.yml, ooxml-schemas.yml)', () => {
  // Ecma's site doesn't answer some Checks machines (2026-12-09 to 12-20: a test part failed after
  // four tries while the other parts of the same run downloaded at once), and a pull request's run
  // can only read caches of its own branch and the one it goes into.
  const cacheSteps = (src: string) => [...src.matchAll(/uses: ['"]?actions\/cache(\/\w+)?@[^\s'"]+['"]?\n((?: {8,}.*\n)*)/g)].map((m) => ({ kind: m[1] ?? '', body: m[2] }));
  const field = (body: string, name: string) => {
    const line = body.split('\n').map((l) => l.trim()).find((l) => l.startsWith(`${name}: `));
    return line?.slice(name.length + 2);
  };

  it('staging and main keep a copy in the cache, under the key and path the tests job reads', () => {
    const warm = text('ooxml-schemas.yml');
    expect(warm).toMatch(/push:\n +branches: \[staging, main\]/);
    expect(warm).toMatch(/schedule:/);
    const tests = cacheSteps(text('ci.yml')).filter((c) => field(c.body, 'path') === '.cache/ooxml-schemas');
    const warms = cacheSteps(warm);
    expect(tests.length).toBeGreaterThan(0);
    expect(warms.map((c) => c.kind).sort()).toEqual(['/restore', '/save']);
    for (const c of [...tests, ...warms]) {
      expect(field(c.body, 'path')).toBe('.cache/ooxml-schemas');
      expect(field(c.body, 'key')).toBe("ooxml-schemas-${{ hashFiles('scripts/fetch-ooxml-schemas.mjs') }}");
    }
    expect(warm).toContain('node scripts/retry.mjs -- node scripts/fetch-ooxml-schemas.mjs');
  });

  it('the tests job saves a new download before the tests run', () => {
    const src = text('ci.yml');
    const steps = cacheSteps(src).filter((c) => field(c.body, 'path') === '.cache/ooxml-schemas');
    expect(steps.map((c) => c.kind)).toEqual(['/restore', '/save']);
    // (only the exact key: tests/shell-lows-1363.test.ts)
    expect(field(steps[0].body, 'restore-keys')).toBeUndefined();
    // the save runs only when the exact key wasn't restored
    expect(src).toMatch(/- if: steps\.schemas\.outputs\.cache-hit != 'true'\n +uses: actions\/cache\/save@/);
    // (the order in the file is the order the steps run)
    const fetchAt = src.indexOf('node scripts/retry.mjs -- node scripts/fetch-ooxml-schemas.mjs');
    expect(src.indexOf('actions/cache/restore@')).toBeLessThan(fetchAt);
    expect(src.indexOf('actions/cache/save@')).toBeGreaterThan(fetchAt);
    expect(src.indexOf('actions/cache/save@')).toBeLessThan(src.indexOf('npx vitest run --exclude '));
  });
});

describe('scripts/retry.mjs', () => {
  it('reads the pauses and the command', () => {
    expect(parseArgs(['--', 'git', 'push'])).toEqual({ waits: [15, 45, 90], command: ['git', 'push'] });
    expect(parseArgs(['--waits', '1,2', '--', 'x'])).toEqual({ waits: [1, 2], command: ['x'] });
    expect(() => parseArgs(['git', 'push'])).toThrow(/after --/);
    expect(() => parseArgs(['--'])).toThrow(/no command/);
    expect(() => parseArgs(['--waits', 'soon', '--', 'x'])).toThrow(/seconds/);
  });

  // a command that fails until its counter reaches `succeedOn`
  function flaky(succeedOn: number) {
    const dir = mkdtempSync(join(tmpdir(), 'retry-'));
    const count = join(dir, 'n');
    writeFileSync(count, '0');
    const js = `const fs=require('fs');const n=+fs.readFileSync(${JSON.stringify(count)},'utf8')+1;fs.writeFileSync(${JSON.stringify(count)},String(n));process.exit(n>=${succeedOn}?0:7)`;
    return { command: [process.execPath, '-e', js], tries: () => Number(readFileSync(count, 'utf8')) };
  }

  it('tries again after each pause and stops at the first success', () => {
    const f = flaky(3);
    const pauses: number[] = [];
    const said: string[] = [];
    expect(run(f.command, [5, 10, 20], { say: (t: string) => said.push(t), pause: (s: number) => pauses.push(s) })).toBe(0);
    expect(f.tries()).toBe(3);
    expect(pauses).toEqual([5, 10]);
    expect(said.some((t) => t.includes('exit code 7'))).toBe(true);
  });

  it('gives up after the last pause with the command\'s own exit code', () => {
    const f = flaky(99);
    const said: string[] = [];
    expect(run(f.command, [0, 0], { say: (t: string) => said.push(t), pause: () => {} })).toBe(7);
    expect(f.tries()).toBe(3);
    expect(said.at(-1)).toMatch(/failed 3 times/);
  });

  it('stops at once on a command that cannot be started', () => {
    const said: string[] = [];
    const pauses: number[] = [];
    expect(run(['no-such-command-here'], [5, 5], { say: (t: string) => said.push(t), pause: (s: number) => pauses.push(s) })).toBe(127);
    expect(pauses).toEqual([]);
    expect(said.join('\n')).toMatch(/could not start "no-such-command-here"/);
  });
});

// Draft pull requests (2026-12-21): about 300 runs of draft pull requests filled the queue and held
// up every merge, so the pull-request workflows skip their jobs on a draft and run when it is
// marked ready (ready_for_review). A skipped required check counts as passed, so the jobs behind
// the required checks are named differently on a draft: those checks stay missing, and a draft
// marked ready with auto-merge on can't merge before its real run reports.
describe('draft pull requests', () => {
  // the checks the staging ruleset requires (GET repos/{owner}/{repo}/rules/branches/staging, 2026-12-21)
  const REQUIRED = ['changelog', 'tests (1/2)', 'tests (2/2)', 'build', 'commit identities'];
  const GATED = ['ci.yml', 'changelog.yml', 'fix-tests.yml', 'linux-desktop.yml', 'chemdraw-library.yml', 'rust.yml', 'staging-checks.yml'];

  type Job = { id: string; name?: string; cond?: string; matrix: Record<string, unknown[]> };
  /** The jobs of a workflow with their name, if and matrix lines (only what this check needs). */
  function jobs(src: string): Job[] {
    const lines = src.split('\n');
    const out: Job[] = [];
    let inJobs = false;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (/^jobs:\s*$/.test(l)) { inJobs = true; continue; }
      if (!inJobs) continue;
      const start = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(l);
      if (start) { out.push({ id: start[1], matrix: {} }); continue; }
      const job = out[out.length - 1];
      if (!job) continue;
      const name = /^ {4}name: (.*)$/.exec(l);
      if (name) job.name = name[1].trim().replace(/^(['"])(.*)\1$/, '$2');
      const cond = /^ {4}if: (.*)$/.exec(l);
      if (cond) {
        if (cond[1].trim() === '>-') {
          const parts: string[] = [];
          while (i + 1 < lines.length && /^ {6}/.test(lines[i + 1])) parts.push(lines[++i].trim());
          job.cond = parts.join(' ');
        } else job.cond = cond[1].trim();
      }
      const m = /^ {8}([a-z]+): \[(.*)\]\s*$/.exec(l);
      if (m && /^ {6}matrix:/.test(lines[i - 1] ?? '')) job.matrix[m[1]] = m[2].split(',').map((x) => Number(x.trim()));
    }
    return out;
  }

  type Ctx = { event: string; draft: boolean | null; base: string; head: string; action: string; matrix: Record<string, unknown>; slow?: { speed?: string; essentials?: string; growth?: string } };
  /** A GitHub Actions expression of the kinds these workflows use, worked out for one event. */
  function evaluate(expr: string, c: Ctx): unknown {
    const js = expr
      .replace(/^\$\{\{\s*|\s*\}\}$/g, '')
      .replace(/github\.event\.pull_request\.draft/g, 'c.draft')
      .replace(/github\.event\.pull_request\.head\.repo\.full_name/g, '"nathanohare/Chemweave"')
      .replace(/github\.repository/g, '"nathanohare/Chemweave"')
      .replace(/github\.event_name/g, 'c.event')
      .replace(/github\.base_ref/g, 'c.base')
      .replace(/github\.head_ref/g, 'c.head')
      .replace(/github\.ref\b/g, '"refs/pull/1/merge"')
      .replace(/github\.event\.action/g, 'c.action')
      .replace(/github\.event\.label\.name/g, 'null')
      .replace(/github\.event\.changes\.(body|base)/g, 'null')
      .replace(/matrix\.([a-z]+)/g, 'c.matrix.$1')
      .replace(/always\(\)/g, 'true')
      .replace(/cancelled\(\)/g, 'false')
      .replace(/inputs\.tip/g, '""')
      .replace(/needs\.batch\.outputs\.run/g, '""')
      .replace(/needs\.slow-checks\.outputs\.([a-z]+)/g, '(c.slow ?? {}).$1')
      .replace(/format\(/g, 'fmt(')
      .replace(/!=/g, '!==').replace(/([^=!])==([^=])/g, '$1===$2');
    const fmt = (f: string, ...a: unknown[]) => f.replace(/\{(\d+)\}/g, (_, k) => String(a[Number(k)]));
    return Function('c', 'fmt', `return (${js});`)(c, fmt);
  }
  /** The checks a workflow's jobs report for one event: each job's name, and whether it runs. */
  function checks(file: string, c: Omit<Ctx, 'matrix'>): { name: string; runs: boolean }[] {
    const out: { name: string; runs: boolean }[] = [];
    for (const job of jobs(text(file))) {
      const keys = Object.keys(job.matrix);
      const combos: Record<string, unknown>[] = keys.length ? (job.matrix[keys[0]] as unknown[]).map((v) => ({ [keys[0]]: v })) : [{}];
      for (const matrix of combos) {
        const ctx = { ...c, matrix };
        const raw = job.name ?? job.id;
        const name = raw.includes('${{') && raw.trim().startsWith('${{') && raw.trim().endsWith('}}') ? String(evaluate(raw, ctx))
          : raw.replace(/\$\{\{\s*matrix\.([a-z]+)\s*\}\}/g, (_, k) => String(matrix[k]));
        out.push({ name, runs: job.cond === undefined ? true : Boolean(evaluate(job.cond, ctx)) });
      }
    }
    return out;
  }
  const pr = (draft: boolean, action = 'synchronize') => ({ event: 'pull_request', draft, base: 'staging', head: 'claude/some-fix', action });

  it('starts every gated workflow when a draft is marked ready, and runs none of its jobs on a draft', () => {
    for (const f of GATED) {
      expect(text(f), f).toMatch(/pull_request:[^]*?types: \[[^\]]*\bready_for_review\b/);
      for (const action of ['opened', 'synchronize', 'reopened']) {
        expect(checks(f, pr(true, action)).filter((x) => x.runs).map((x) => x.name), `${f} ${action}`).toEqual([]);
      }
    }
  });

  it('starts no if: with a bare "!", which YAML reads as a tag (GitHub then refuses the whole file)', () => {
    for (const f of workflows) expect(text(f).match(/^\s*(?:- )?if:\s*!.*$/gm) ?? [], f).toEqual([]);
  });

  it('leaves every required check missing on a draft, so a skipped job is never read as passed', () => {
    const names = GATED.flatMap((f) => checks(f, pr(true)).map((x) => x.name));
    for (const r of REQUIRED) expect(names, r).not.toContain(r);
  });

  it('runs every required check under its own name once the draft is marked ready, and on each push after', () => {
    for (const action of ['ready_for_review', 'synchronize', 'opened']) {
      const ran = GATED.flatMap((f) => checks(f, pr(false, action)).filter((x) => x.runs).map((x) => x.name));
      for (const r of REQUIRED) expect(ran, `${r} on ${action}`).toContain(r);
    }
  });

  it('still runs the tests and build when started by hand on a draft\'s branch', () => {
    const ran = checks('ci.yml', { event: 'workflow_dispatch', draft: null, base: '', head: '', action: '' }).filter((x) => x.runs).map((x) => x.name);
    expect(ran).toEqual(expect.arrayContaining(['tests (1/10)', 'tests (10/10)', 'growth', 'tests (1/2)', 'tests (2/2)', 'build']));
    // (commit identities needs a pull request's commits: by hand it is skipped under another name,
    // so a run by hand never stands in for it)
    expect(ran).not.toContain('commit identities');
    expect(checks('ci.yml', { event: 'workflow_dispatch', draft: null, base: '', head: '', action: '' }).map((x) => x.name)).not.toContain('commit identities');
  });

  // The speed checks and the essentials sweep rarely catch anything, so they run on the pull request
  // into main (maintainer, 2026-12-23), and on one into staging only when it changes the check itself.
  const SPEED = ['speed', 'speed: start-up and redraw'];
  const SLOW = ['essentials', ...SPEED];
  /** What the slow-checks job's script, run by bash as on the runner, decides for these changed files. */
  const slowChecks = (base: string, files: string[]) => {
    const step = /- name: See what the pull request changes[^]*?run: \|\n([^]*?)\n\n/.exec(text('ci.yml'))![1].replace(/^ {10}/gm, '');
    const dir = mkdtempSync(join(tmpdir(), 'slow-checks-'));
    try {
      const out = join(dir, 'out');
      writeFileSync(out, '');
      const r = spawnSync('bash', ['-e', '-c', `gh() { echo "$CHANGED"; }\n${step}`], { cwd: dir, encoding: 'utf8', env: { ...process.env, CHANGED: files.join('\n'), BASE: base, PR: '1', GITHUB_REPOSITORY: 'o/r', GITHUB_OUTPUT: out } });
      expect(r.status, r.stderr).toBe(0);
      return Object.fromEntries(readFileSync(out, 'utf8').trim().split('\n').map((l) => l.split('='))) as { speed: string; essentials: string; growth: string };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const slowRun = (base: string, slow: { speed?: string; essentials?: string }) =>
    checks('ci.yml', { ...pr(false), base, head: base === 'main' ? 'staging' : 'claude/some-fix', slow }).filter((x) => x.runs && SLOW.includes(x.name)).map((x) => x.name);

  it.skipIf(process.platform === 'win32')('runs the speed checks and the essentials sweep on the pull request into main, not on those into staging', () => {
    const APP = ['src/main.ts', 'src/ui/ribbon.ts', 'src/styles.css', 'index.html', 'package.json', 'tests/a.test.ts'];
    expect(slowRun('main', slowChecks('main', APP))).toEqual(SLOW);
    expect(slowRun('staging', slowChecks('staging', APP))).toEqual([]);
    // only the guide, tests or other text: nothing to time or sweep, on main either
    expect(slowRun('main', slowChecks('main', ['docs/developers.md', 'tests/a.test.ts', 'README.md']))).toEqual([]);
  });

  it.skipIf(process.platform === 'win32')('tries a change to one of those checks on its own pull request into staging', () => {
    for (const f of ['bench/core.bench.ts', 'bench/startup.mjs', 'bench/redraw.mjs', 'scripts/bench-gate.mjs', 'scripts/startup-gate.mjs', 'scripts/redraw-gate.mjs', 'scripts/bench-run.mjs', 'scripts/is-main.mjs']) {
      expect(slowRun('staging', slowChecks('staging', ['src/main.ts', f])), f).toEqual(SPEED);
    }
    for (const f of ['scripts/essentials-check.mjs', 'scripts/smoke-essentials.mjs']) {
      expect(slowRun('staging', slowChecks('staging', ['src/main.ts', f])), f).toEqual(['essentials']);
    }
    for (const f of ['.github/workflows/ci.yml', 'bench/browser.mjs']) expect(slowRun('staging', slowChecks('staging', [f])), f).toEqual(SLOW);
  });

  // The growth check took a quarter of the unit tests' time (2026-12-30).
  const growthRuns = (base: string, files: string[]) =>
    checks('ci.yml', { ...pr(false), base, head: base === 'main' ? 'staging' : 'claude/some-fix', slow: slowChecks(base, files) }).some((x) => x.name === 'growth' && x.runs);

  it.skipIf(process.platform === 'win32')('runs the growth check on a change to the code that reads files, and on everything into main', () => {
    // every file the check opens files with: a read…, …To… or checked… function it imports
    const readers = [...readFileSync('tests/growth-files.ts', 'utf8').matchAll(/^import (?!type)\{([^}]*)\} from '\.\.\/(src\/[^']+)'/gm)].filter((m) => /\b(read[A-Z]|checked[A-Z]|\w+To[A-Z])/.test(m[1])).map((m) => `${m[2]}.ts`);
    expect(readers.length).toBeGreaterThan(11);
    for (const f of [...readers, 'src/io/zip-read.ts', 'src/si/ms-parse.ts', 'src/si/cdxml-brackets.ts', 'src/sheet/workbook.ts', 'src/sheet/sheet-objects.ts', 'src/document/math.ts', 'src/render/emf-read.ts', 'src/render/wmf-read.ts', 'src/chem/molfile.ts', 'tests/setup/timed-sequencer.ts', 'package.json', 'vite.config.ts', 'tests/growth-samples.ts', 'package-lock.json', '.github/workflows/ci.yml']) expect(growthRuns('staging', ['docs/a.md', f]), f).toBe(true);
    for (const f of ['src/ui/ribbon.ts', 'src/text/layout.ts', 'src/app.css', 'tests/a.test.ts', 'docs/developers.md']) expect(growthRuns('staging', [f]), f).toBe(false);
    for (const f of ['src/ui/ribbon.ts', 'tests/a.test.ts']) expect(growthRuns('main', [f]), f).toBe(true);
    // each of its files is in that job and in no part of the others; the file that tries the check itself stays with them
    expect(text('ci.yml')).toContain("npx vitest run --exclude 'tests/growth-*' --shard=");
    expect(text('ci.yml')).toContain('npx vitest run tests/growth- --shard=');
  });

  it.skipIf(process.platform === 'win32')('passes the required checks only when the parts passed, and the growth check too unless it was not needed', () => {
    const step = /- name: 'Gate: every part of the tests passed'[^]*?run: \|\n([^]*?)\n\n/.exec(text('ci.yml'))![1].replace(/^ {10}/gm, '');
    const passes = (RESULT: string, GROWTH: string, GROWTH_NEEDED: string) => spawnSync('bash', ['-e', '-c', step], { encoding: 'utf8', env: { ...process.env, RESULT, GROWTH, GROWTH_NEEDED } }).status === 0;
    expect(passes('success', 'success', 'true')).toBe(true);
    expect(passes('success', 'skipped', 'false')).toBe(true);
    for (const [r, g, needed] of [['failure', 'success', 'true'], ['cancelled', 'skipped', 'false'], ['success', 'failure', 'true'], ['success', 'failure', 'false'], ['success', 'cancelled', 'true'], ['success', 'skipped', 'true'], ['success', 'skipped', '']]) {
      expect(passes(r, g, needed), `${r}, ${g}, ${needed}`).toBe(false);
    }
  });

  it('runs them all when the job that decides failed, and passes none of them on a draft, by hand or after a merge', () => {
    // (a skipped check counts as passed, so none of these may leave one skipped under its own name)
    expect(slowRun('main', {})).toEqual(SLOW);
    // without !cancelled(), GitHub skips a job whose needs: failed whatever else its if: says
    for (const id of ['essentials', 'speed', 'speed-startup']) {
const job = text('ci.yml').split(`\n  ${id}:\n`)[1].split('\n    steps:')[0];
      expect(job, id).toContain('\n    needs: slow-checks\n');
      expect(job, id).toMatch(/\n    if: .*!cancelled\(\) && needs\.slow-checks\.outputs\./);
    }
    const byHand = checks('ci.yml', { event: 'workflow_dispatch', draft: null, base: '', head: '', action: '' }).map((x) => x.name);
    for (const n of SLOW) expect(byHand, n).not.toContain(n);
    const merged = checks('linux-desktop.yml', { event: 'push', draft: null, base: '', head: '', action: '' });
    expect(merged).toEqual([{ name: 'KWin window check (after a merge)', runs: true }]);
    const onDraft = [...checks('ci.yml', { ...pr(true), base: 'main', head: 'staging' }), ...checks('linux-desktop.yml', { ...pr(true), base: 'main', head: 'staging' })].map((x) => x.name);
    for (const n of [...SLOW, 'KWin window check']) expect(onDraft, n).not.toContain(n);
  });
});

describe('the iPad and Mac code on pull requests (rust.yml)', () => {
  it('is checked for the systems scripts/check-apple.mjs checks, the one the iPad app is built for among them', () => {
    const job = text('rust.yml').split('\n  apple-check:\n')[1] ?? '';
    expect(/targets: (.*)/.exec(job)?.[1].split(',')).toEqual(APPLE);
    expect(job).toContain('node scripts/check-apple.mjs');
    expect(APPLE).toContain(/cargo build --lib --target (\S+)/.exec(text('ios.yml'))?.[1]);
  });
});
