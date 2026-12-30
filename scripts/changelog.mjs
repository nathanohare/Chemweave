// The changelog: what changed in each version, from the small change files every pull request adds
// to changes/ (how to write one: changes/README.md).
//
//   node scripts/changelog.mjs check <base ref> [labels]
//     On a pull request (.github/workflows/changelog.yml): fails when the pull request changes what
//     people use (src/, src-tauri/, index.html, public/, opsin-js/) without adding a change file, unless it has
//     the "no changelog" label; and checks every change file it adds or edits is written right.
//   node scripts/changelog.mjs notes <out file> [<version>]
//     For the release of a build of main (.github/workflows/desktop-publish.yml): the change files added
//     since the last published version, as the release's notes (Markdown). The app's update notice
//     shows these notes. A version with no change files lists the titles of
//     the pull requests it holds instead, never an empty pull request template.
//   node scripts/changelog.mjs write [<version>]
//     Makes CHANGELOG.md again: every change file under the version it was first published in
//     (one not published yet goes under <version>, the version being published now, or under
//     "Unreleased" when no version is given), then the history from before change files
//     (changes/history/), with any milestones (changes/history/milestones.md) at the top.
//   node scripts/changelog.mjs app <out file> [<version>]
//     For a build of the app: the newest versions' changes, every one of them, as the data file
//     Help ▸ What's New reads (public/whats-new.json, src/whats-new.ts), so it needs no connection
//     and isn't cut to fit GitHub's limit. Needs the whole history and its tags (fetch-depth: 0).
//   node scripts/changelog.mjs highlights
//     On the staging-to-main pull request: fails until the maintainer has chosen the release's
//     highlights (changes/highlights/, how: changes/README.md).
//   node scripts/changelog.mjs candidates
//     Lists what was added and changed since the last release, to draft the highlights from.
//   node scripts/changelog.mjs push <version> [--dry-run]
//     After a release: makes CHANGELOG.md on the newest main, with the new version's tag fetched,
//     and commits and pushes it to main if it changed (run through scripts/retry.mjs).
//
// Only Node's own modules, so it runs without npm ci.

import { readFileSync, writeFileSync, readdirSync, existsSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { BANNED } from './ui-text-banned.mjs';
import { AREAS, NO_AREA, areaOf } from './change-areas.mjs';

export const REPO = 'nathanohare/Chemweave';
export const DIR = 'changes';
export const TYPES = ['Added', 'Changed', 'Fixed', 'Removed', 'Under the hood'];
/** Change files are every .md file in changes/ but its README; changes/history/ holds the rest. */
const NOT_ENTRIES = new Set(['README.md']);
/** What people use: a pull request that changes any of these adds a change file. */
const USER_FACING = /^(src\/|src-tauri\/|index\.html$|public\/|opsin-js\/)/;
export const SKIP_LABEL = 'no changelog';
const MAX_TEXT = 400;

/**
 * Text without HTML comments (with `spaces`, also the white space after each). Removing one can join
 * the pieces of another ("<!<!-- -->-- -->"), so this repeats until nothing changes, and a comment
 * left unclosed runs to the end.
 */
export function withoutComments(text, spaces = false) {
  const comment = spaces ? /<!--[\s\S]*?-->\s*/g : /<!--[\s\S]*?-->/g;
  let s = text;
  for (let prev = ''; prev !== s; ) { prev = s; s = s.replace(comment, ''); }
  const open = s.indexOf('<!--');
  return open < 0 ? s : s.slice(0, open);
}

/**
 * One change file: each line is "<Type>: <what changed>", such as
 * "Fixed: Slides: a video's poster frame shows again after saving. Fixes #123."
 * Blank lines and lines starting with "<!--" or "#" are skipped.
 */
export function parseChangeFile(text, name = 'change file') {
  const entries = [], errors = [];
  const src = withoutComments(text);
  src.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const type = TYPES.find((t) => line.toLowerCase().startsWith(t.toLowerCase() + ':'));
    if (!type) { errors.push(`${name}:${i + 1}: start the line with one of ${TYPES.map((t) => `"${t}:"`).join(', ')}`); return; }
    const said = line.slice(type.length + 1).trim();
    if (said.length < 10) errors.push(`${name}:${i + 1}: say what changed in a sentence`);
    else if (said.length > MAX_TEXT) errors.push(`${name}:${i + 1}: keep it to one or two sentences (${said.length} characters, at most ${MAX_TEXT})`);
    else if (/\b(TODO|TBD|lorem ipsum)\b/i.test(said)) errors.push(`${name}:${i + 1}: finish the entry`);
    else {
      // a change file written after its pull request merged can name it: "... (#717)"
      const own = /\s*\(#(\d+)\)$/.exec(said);
      entries.push(own ? { type, text: said.slice(0, own.index), pr: +own[1] } : { type, text: said });
    }
  });
  if (!entries.length && !errors.length) errors.push(`${name}: no entries (write at least one "<Type>: <what changed>" line)`);
  return { entries, errors };
}

/** Words from the code that people reading What's New don't know; say what they see instead. */
export const CODE_WORDS = ['null', 'callback', 'regex', 'regexp', 'boolean', 'enum', 'async', 'await', 'stdout', 'stderr', 'refactor', 'refactored'];
/** Abbreviations written with a full stop in the middle of a sentence. */
export const ABBREVIATIONS = new Set(['equiv', 'approx', 'conc', 'temp', 'resp', 'anhyd', 'cryst', 'calcd', 'satd', 'soln', 'vols', 'refl', 'ppm', 'anal', 'mins', 'hrs', 'incl', 'excl', 'ibid']);
/** Names the app gives things, for the names people tend to write instead. */
export const APP_NAMES = [[/\benergy arrows?\b/i, 'Energy Axis'], [/\bside ?bar\b/i, 'Side Panel']];

/**
 * Wording problems in one entry, the ones the same week's reviews kept finding by hand: a hyphen
 * for a minus sign, a sentence that starts with a small letter, a speed-up filed as a fix, a word
 * from the code, a name the app doesn't use, and the style guide's banned words (S26, S64, S70: caret, look,
 * work out, menu paths with >). What is quoted ("...", `...`) is the file's or the
 * app's own text and is left alone. Checked for the change files a pull request adds or changes.
 */
export function wordingProblems(text, type = '') {
  const out = [];
  const said = text.replace(/"[^"]*"|“[^”]*”|`[^`]*`/g, '""');
  if (/(?:^|[\s(])-\d/.test(said)) out.push('write a minus sign as "−" (U+2212), not a hyphen');
  // (a full stop after an abbreviation chemists write mid-sentence is no sentence end: 1.0 equiv. of base)
  const small = [...said.matchAll(/([a-z]{4}[a-z)]*)\.\s+([a-z]{2,})\b/g)].find((m) => !ABBREVIATIONS.has(m[1].replace(/\)$/, '')));
  if (small) small[1] = small[2];
  if (small) out.push(`start each sentence with a capital letter ("${small[1]}")`);
  if (/^fixed$/i.test(type) && said.length < 160 && !/\b(?:no longer|again|instead|still)\b|,/.test(said)
    && /\b(?:much |many times |far |\d+ times )?(?:faster|quicker)\b|\bspeeds? up\b|\bsped up\b/i.test(said)) out.push('a speed-up on its own is "Changed:", not "Fixed:"');
  const words = new Set(said.toLowerCase().split(/[^\w-]+/));
  // (an Under the hood line is for developers, who know these words)
  const word = /^under the hood$/i.test(type) ? undefined : CODE_WORDS.find((w) => words.has(w));
  if (word) out.push(`"${word}" is a word from the code; say what people see`);
  for (const [re, name] of APP_NAMES) if (re.test(said)) out.push(`call it "${name}", as the app does`);
  // (What's New groups the changes by area: an Under the hood line has a group of its own)
  if (type && !/^under the hood$/i.test(type) && areaOf(text).area === NO_AREA) out.push(`start with the area it is about, such as "Canvas: …" (${AREAS.map((a) => a.name).join(', ')}, or a feature listed under one in scripts/change-areas.mjs)`);
  // (the style guide's banned words, as the UI text lint finds them in the app: these lines are shown in Help ▸ What's New)
  if (!/^under the hood$/i.test(type)) for (const b of BANNED) { const m = said.match(b.re); if (m) out.push(`"${m[0]}": use ${b.use} (${b.rule}, docs/ui-style.md)`); }
  return out;
}

/** The most highlights a release has, and the folder their files are in. */
export const MAX_HIGHLIGHTS = 10;
export const HIGHLIGHTS_DIR = `${DIR}/highlights`;

/**
 * One highlights file (changes/highlights/<name>.md): a "Status:" line, then the highlights, one to
 * a line starting with "- ". The status is `draft` until the maintainer has chosen them, then
 * `chosen` (or `none`, for a release they want without any). Only chosen ones are shown to anyone.
 */
export function parseHighlights(text, name = 'highlights file') {
  const errors = [], items = [];
  let status = '';
  withoutComments(text).split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const st = /^status:\s*(\w+)$/i.exec(line);
    if (st) { status = st[1].toLowerCase(); return; }
    if (!line.startsWith('- ')) { errors.push(`${name}:${i + 1}: start each highlight with "- "`); return; }
    const said = line.slice(2).trim();
    if (said.length < 10 || said.length > MAX_TEXT) errors.push(`${name}:${i + 1}: say it in one or two sentences (at most ${MAX_TEXT} characters)`);
    else {
      items.push(said);
      for (const w of wordingProblems(said, 'Added')) errors.push(`${name}:${i + 1}: ${w}`);
    }
  });
  if (!['draft', 'chosen', 'none'].includes(status)) errors.push(`${name}: start with "Status: draft" (or "Status: chosen" once the maintainer has chosen, "Status: none" for no highlights)`);
  if (status === 'none' && items.length) errors.push(`${name}: "Status: none" goes with no highlights`);
  if (status !== 'none' && !items.length && !errors.length) errors.push(`${name}: list the highlights, one to a line`);
  if (items.length > MAX_HIGHLIGHTS) errors.push(`${name}: at most ${MAX_HIGHLIGHTS} highlights (${items.length} here)`);
  return { status, items, errors };
}

/** The highlights files among a list of paths. */
export function highlightFiles(paths) {
  return paths.filter((p) => /^changes\/highlights\/[^/]+\.md$/.test(p) && !p.endsWith('/README.md'));
}

/** What the highlights check says about a release's highlights files ([{ name, text }]): the problems, none when the maintainer has chosen. */
export function highlightProblems(files) {
  if (!files.length) return [`No highlights for this release yet. Draft 5 to ${MAX_HIGHLIGHTS} in changes/highlights/<date>.md (node scripts/changelog.mjs candidates lists what to draft from), and ask the maintainer to choose them (changes/README.md, Highlights).`];
  const out = [];
  let chosen = 0;
  for (const f of files) {
    const { status, items, errors } = parseHighlights(f.text, f.name);
    out.push(...errors);
    chosen += items.length;
    if (!errors.length && status === 'draft') out.push(`${f.name}: these highlights are a draft. Ask the maintainer to choose them, then set "Status: chosen" (changes/README.md, Highlights).`);
  }
  if (files.length > 1 && chosen > MAX_HIGHLIGHTS) out.push(`${files.map((f) => f.name).join(', ')}: at most ${MAX_HIGHLIGHTS} highlights together (${chosen} here)`);
  return out;
}

/** The highlights as Markdown, with a heading of their own ('' for none). */
export function renderHighlights(items, { level = 3 } = {}) {
  return items.length ? `${'#'.repeat(level)} Highlights\n\n${items.map((t) => `- ${t}`).join('\n')}\n\n` : '';
}

/** Issue numbers mentioned in an entry ("Fixes #123", "reported in #45"). */
export function issuesIn(text) {
  return [...text.matchAll(/(?<![\w/])#(\d+)\b/g)].map((m) => +m[1]);
}

/**
 * A version's entries as Markdown: a heading for each kind of change, in TYPES order.
 * `links` turns #123 into links (CHANGELOG.md; GitHub links them by itself in release notes).
 */
export function renderEntries(entries, { links = false, level = 3 } = {}) {
  const h = '#'.repeat(level);
  const link = (s) => links ? s.replace(/(?<![\w/[])#(\d+)\b/g, `[#$1](https://github.com/${REPO}/issues/$1)`) : s;
  const out = [];
  for (const type of TYPES) {
    const of = entries.filter((e) => e.type === type);
    if (!of.length) continue;
    out.push(`${h} ${type}`, '');
    for (const e of of) {
      const pr = e.pr ? ` ${links ? `([#${e.pr}](https://github.com/${REPO}/pull/${e.pr}))` : `(#${e.pr})`}` : '';
      out.push(`- ${link(e.text)}${pr}`);
    }
    out.push('');
  }
  return out.join('\n').trim();
}

/**
 * The longest release notes GitHub takes is 125,000 characters (a longer body fails the release:
 * 0.1.291, 2026-11-29); this leaves room for how GitHub counts (accented letters, line ends).
 */
export const NOTES_LIMIT = 110000;

/**
 * The notes for `entries`, with `head` (the highlights) before and `footer` after them, at most `limit` characters long. A version
 * with too many changes for that keeps every kind of change, each shortened from its end in turn
 * (the longest list first) with a line saying how many more there are, which CHANGELOG.md lists.
 */
export function fitNotes(entries, footer = '', limit = NOTES_LIMIT, head = '') {
  const kept = new Map(TYPES.map((t) => [t, entries.filter((e) => e.type === t)]));
  const more = new Map(TYPES.map((t) => [t, 0]));
  const render = () => {
    const shown = [];
    for (const t of TYPES) {
      shown.push(...kept.get(t));
      // (an entry of the type's own, so it lands in the type's list)
      if (more.get(t)) shown.push({ type: t, text: `…and ${more.get(t)} more (every one is in CHANGELOG.md)` });
    }
    return head + renderEntries(shown) + footer;
  };
  // (measured in UTF-8 bytes, never fewer than characters however GitHub counts them)
  const size = (s) => Buffer.byteLength(s, 'utf8');
  let text = render();
  while (size(text) > limit) {
    // the longest list gives up entries from its end, as many as cover what is over (each counted
    // by its own length, so no more go than need to; the "more" line's own length is made up next time round)
    const t = TYPES.reduce((a, b) => (kept.get(b).length > kept.get(a).length ? b : a));
    const list = kept.get(t);
    if (!list.length) break;
    let n = 0;
    for (let freed = 0; n < list.length && freed < size(text) - limit; n++) freed += size(renderEntries([list[list.length - 1 - n]])) - size(`### ${t}\n\n`) + 1;
    list.length -= Math.max(1, n);
    more.set(t, more.get(t) + Math.max(1, n));
    text = render();
  }
  return text;
}

/** Whether a pull request's files need a change file. */
export function needsEntry(files) {
  return files.some((f) => USER_FACING.test(f));
}

/** The change files among a list of paths (changes/*.md, not the README or changes/history/). */
export function changeFiles(paths) {
  return paths.filter((p) => /^changes\/[^/]+\.md$/.test(p) && !NOT_ENTRIES.has(p.slice(DIR.length + 1)));
}

/** The pull request number in a squash merge's subject ("Fix a thing (#123)") or a merge commit's. */
export function prOf(subject) {
  const m = /\(#(\d+)\)\s*$/.exec(subject) ?? /^Merge pull request #(\d+)\b/.exec(subject);
  return m ? +m[1] : undefined;
}

/** Release tags (v0.1.123) in version order, oldest first. */
export function sortTags(tags) {
  const num = (t) => t.replace(/^v/, '').split('.').map((x) => parseInt(x, 10) || 0);
  return tags.filter((t) => /^v\d+\.\d+\.\d+$/.test(t)).sort((a, b) => {
    const x = num(a), y = num(b);
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
    return 0;
  });
}

/** The whole CHANGELOG.md from its parts (versions newest first, each { version, date, entries }). */
export function renderChangelog({ versions, history = '', milestones = '' }) {
  const prs = new Set();
  for (const v of versions) for (const e of v.entries) if (e.pr) prs.add(e.pr);
  for (const m of history.matchAll(/\/pull\/(\d+)\)/g)) prs.add(+m[1]);
  const strip = (t) => withoutComments(t, true).trim();
  history = strip(history); milestones = strip(milestones);
  const releases = versions.filter((v) => v.version !== 'Unreleased').length + (history.match(/^## \d/gm) ?? []).length;
  const out = [
    '# Changelog',
    '',
    '<!-- Made by scripts/changelog.mjs from changes/ each time a version is published. Edit the files in changes/, not this one. -->',
    '',
    `Every version of Chemweave, newest first: ${releases} versions and ${prs.size} pull requests so far. Each version's installers are on the [Releases](https://github.com/${REPO}/releases) page, and the app shows what's new in **Help ▸ What's New**. Found a problem? **Help ▸ Send Feedback**, or [open an issue](https://github.com/${REPO}/issues); the fix's entry here names the issue it fixes.`,
    '',
  ];
  if (milestones.trim()) out.push('## Milestones', '', milestones.trim(), '');
  for (const v of versions) {
    out.push(`## ${v.version}${v.date ? ` (${v.date})` : ''}`, '');
    out.push(renderHighlights(v.highlights ?? []) + renderEntries(v.entries, { links: true }), '');
  }
  if (history.trim()) out.push(history.trim(), '');
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

// ---------------------------------------------------------------------------------------------
// The parts that read git

const git = (...args) => execFileSync('git', ['-c', 'core.quotePath=false', ...args], { encoding: 'utf8', maxBuffer: 1 << 28 }).replace(/\s+$/, '');
const lines = (s) => s.split('\n').map((l) => l.replace(/\r$/, '')).filter((l) => l.trim());
/** A staging-into-main roll-up, whose pull request number is not the one that wrote a change file. */
export const isRollUp = (subject) => /^(Staging|Checkpoint|Final checkpoint|Merge pull request #\d+ from \S+\/staging)\b/i.test(subject);

/**
 * Where each change file was first added in `rev`'s history: path -> { sha, pr }, in one pass.
 * When a roll-up was squashed into main, the pull request that wrote the file is looked up in the
 * roll-up's own commits (GitHub keeps refs/pull/<n>/head after the branch is deleted).
 */
function addedMap(rev = 'HEAD', wanted = null) {
  const map = new Map();
  const out = git('log', rev, '--no-renames', '--diff-filter=A', '--name-only', '--format=%x00%H%x09%s', '--', DIR);
  for (const block of out.split('\0').filter((b) => b.trim())) {
    const [first, ...paths] = lines(block);
    const [sha, subject = ''] = first.split('\t');
    for (const p of changeFiles(paths)) map.set(p, { sha, subject, pr: prOf(subject) }); // oldest wins (log is newest first)
  }
  const rollUps = new Map();
  for (const [p, a] of map) {
    if (!isRollUp(a.subject) || !a.pr || (wanted && !wanted.has(p))) continue;
    if (!rollUps.has(a.pr)) {
      let inner = new Map();
      // tried three times; if GitHub still can't be reached the entry just has no pull request
      // number (said in the log), rather than holding up a release
      for (let i = 0; i < 3 && !inner.size; i++) {
        try {
          git('fetch', '-q', 'origin', `+refs/pull/${a.pr}/head:refs/changelog/pr-${a.pr}`);
          inner = addedMap(`refs/changelog/pr-${a.pr}`);
        } catch (e) {
          if (i === 2) console.warn(`Could not read pull request #${a.pr}'s commits, so its change files have no pull request number: ${e.message}`);
          else execFileSync('sleep', [String(5 * (i + 1))]);
        }
      }
      rollUps.set(a.pr, inner);
    }
    const inner = rollUps.get(a.pr).get(p);
    map.set(p, { ...a, pr: inner && !isRollUp(inner.subject) ? inner.pr : undefined });
  }
  return map;
}

function readEntries(path) {
  const { entries, errors } = parseChangeFile(readFileSync(path, 'utf8'), path);
  if (errors.length) console.warn(errors.join('\n'));
  return entries;
}

/** The newest release tag that is part of HEAD's history: the version before this one. */
function previousTag(version) {
  const here = new Set(lines(git('tag', '--points-at', 'HEAD', '--list', 'v*')));
  // a re-run after a release was made and removed leaves this version's tag on HEAD: skip it
  return sortTags(lines(git('tag', '--merged', 'HEAD', '--list', 'v*'))).filter((t) => t !== `v${version}` && !here.has(t)).pop();
}

/** The highlights the maintainer chose among these files (a draft is left out, said in the log). */
function chosenHighlights(files) {
  return files.flatMap((f) => {
    const { status, items, errors } = parseHighlights(readFileSync(f, 'utf8'), f);
    if (errors.length) console.warn(errors.join('\n'));
    else if (status === 'draft') console.warn(`${f}: still a draft, so left out`);
    return status === 'chosen' ? items.slice(0, MAX_HIGHLIGHTS) : [];
  });
}

/** The files `pick` chooses among those in changes/ added since the last release (all of them before the first). */
function addedSince(prev, pick) {
  const paths = lines(prev ? git('diff', '--no-renames', '--name-only', '--diff-filter=A', prev, 'HEAD', '--', DIR) : git('ls-files', DIR));
  return pick(paths).filter((f) => existsSync(f)).sort();
}

function notes(version) {
  const prev = previousTag(version);
  const range = prev ? `${prev}..HEAD` : 'HEAD';
  const added = addedSince(prev, changeFiles);
  const by = added.length ? addedMap('HEAD', new Set(added)) : new Map();
  const entries = [];
  for (const f of added) {
    for (const e of readEntries(f)) entries.push({ pr: by.get(f)?.pr, ...e });
  }
  const highlights = renderHighlights(chosenHighlights(addedSince(prev, highlightFiles)));
  if (entries.length) return fitNotes(entries, `\n\nEvery version: [CHANGELOG.md](https://github.com/${REPO}/blob/main/CHANGELOG.md)`, NOTES_LIMIT, highlights);
  // no change files: the pull requests' titles, never a merge commit's template text
  const titles = lines(git('log', '--format=%s', range)).filter((s) => prOf(s) && !isRollUp(s) && !/^Merge pull request\b/.test(s));
  if (!titles.length) return highlights.trimEnd() || 'Small changes; see the commits for this version.';
  // (held to the same limit: a line of its own says how many titles are left out)
  const shown = [];
  let size = Buffer.byteLength(highlights, 'utf8');
  for (const t of titles) {
    const line = Buffer.byteLength(`- ${t}\n`, 'utf8');
    if (size + line > NOTES_LIMIT - 60) break;
    shown.push(`- ${t}`);
    size += line;
  }
  if (shown.length < titles.length) shown.push(`- …and ${titles.length - shown.length} more`);
  return highlights + shown.join('\n');
}

/**
 * Change file -> the first release tag whose files hold it, walking the tags oldest first (one
 * tree comparison each). By the files, not the commits, so a checkpoint squashed into main and
 * one merged into it both put a file under the version that first shipped it.
 */
function firstTags(tags, pick = changeFiles) {
  const first = new Map();
  let prev;
  for (const t of tags) {
    const found = prev ? lines(git('diff', '--no-renames', '--name-only', '--diff-filter=A', prev, t, '--', DIR)) : lines(git('ls-tree', '-r', '--name-only', t, '--', DIR));
    for (const f of pick(found)) if (!first.has(f)) first.set(f, t);
    prev = t;
  }
  return first;
}

function versions(headVersion, { prs = true } = {}) {
  // (a build takes a while: a version after the one being built can have its tag already, and nothing
  // in this one is listed under that)
  const all = sortTags(lines(git('tag', '--list', 'v*')));
  const at = sortTags([...all, `v${headVersion}`]).indexOf(`v${headVersion}`);
  const tags = at < 0 ? all : sortTags([...all, `v${headVersion}`]).slice(0, at + 1).filter((t) => all.includes(t));
  const first = firstTags(tags, (paths) => [...changeFiles(paths), ...highlightFiles(paths)]);
  const by = prs ? addedMap() : new Map();
  const byVersion = new Map();
  for (const f of changeFiles(existsSync(DIR) ? readdirSync(DIR).map((n) => `${DIR}/${n}`) : []).sort()) {
    const a = by.get(f);
    const tag = first.get(f);
    const version = tag ? tag.slice(1) : headVersion;
    if (!byVersion.has(version)) byVersion.set(version, []);
    for (const e of readEntries(f)) byVersion.get(version).push({ pr: a?.pr, ...e });
  }
  const highlights = new Map();
  const folder = existsSync(HIGHLIGHTS_DIR) ? readdirSync(HIGHLIGHTS_DIR).map((n) => `${HIGHLIGHTS_DIR}/${n}`) : [];
  for (const f of highlightFiles(folder).sort()) {
    const version = first.get(f)?.slice(1) ?? headVersion;
    highlights.set(version, [...(highlights.get(version) ?? []), ...chosenHighlights([f])]);
    // (a release with highlights and no change file is listed too)
    if (highlights.get(version).length && !byVersion.has(version)) byVersion.set(version, []);
  }
  const dated = (v) => tags.includes(`v${v}`) ? git('log', '-1', '--format=%ad', '--date=short', `v${v}`) : v === 'Unreleased' ? '' : new Date().toISOString().slice(0, 10);
  const num = (v) => /^\d+\.\d+\.\d+$/.test(v) ? v.split('.').map(Number) : [Infinity, Infinity, Infinity];
  return [...byVersion.entries()]
    .map(([version, entries]) => ({ version, date: dated(version), entries, highlights: highlights.get(version) ?? [] }))
    .sort((a, b) => { const x = num(a.version), y = num(b.version); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return y[i] - x[i]; return 0; });
}

/** The most changes the app's own list holds; older versions are read from CHANGELOG.md when someone asks for them. */
export const APP_CHANGES = 5000;

/**
 * The versions (newest first) as the data the app reads (src/whats-new.ts, WhatsNewData): the newest
 * is always whole, and older ones follow, each whole, while they fit in `most` changes. A change is
 * its type's place in TYPES and its text.
 */
export function appData(list, most = APP_CHANGES) {
  const out = [];
  let n = 0;
  for (const v of list) {
    // (one with a number always comes with the web version's own list, which has none: its changes are told from the older ones by it)
    if (out.some((o) => o.version) && n + v.entries.length > most) break;
    n += v.entries.length;
    out.push({
      // (a build no version was given for, the web version's: it has no number of its own)
      version: v.version === 'Unreleased' ? '' : v.version,
      date: v.date,
      ...(v.highlights?.length ? { highlights: v.highlights } : {}),
      changes: v.entries.map((e) => [TYPES.indexOf(e.type), e.text]),
    });
  }
  return { versions: out };
}

function app(out, version) {
  // (a shallow copy has no tags to tell the versions apart by: every change would be the newest version's)
  if (git('rev-parse', '--is-shallow-repository') === 'true') throw new Error('The whole history is needed (fetch-depth: 0 in the workflow, or git fetch --unshallow --tags).');
  const here = version && sortTags([`v${version}`]).length ? version : '';
  const list = versions(here || 'Unreleased', { prs: false });
  // a build of a version that brought no change files still opens on it, not on the one before
  if (here && !list.some((v) => v.version === here)) list.unshift({ version: here, date: new Date().toISOString().slice(0, 10), entries: [], highlights: [] });
  for (const v of list) if (v.version === 'Unreleased') v.date = new Date().toISOString().slice(0, 10);
  const data = appData(list);
  writeFileSync(out, JSON.stringify(data) + '\n');
  console.log(`${out}: ${data.versions.length} versions, ${data.versions.reduce((n, v) => n + v.changes.length, 0)} changes`);
}

/**
 * The newest release there is. Staging holds none of main's merges, so the newest tag in its own
 * history is an old one; the files are compared, so which branch the tag is on doesn't matter.
 */
const newestTag = () => sortTags(lines(git('tag', '--list', 'v*'))).pop();

function checkHighlights() {
  const files = addedSince(newestTag(), highlightFiles).map((name) => ({ name, text: readFileSync(name, 'utf8') }));
  const problems = highlightProblems(files);
  if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
  console.log(`Highlights chosen: ${files.map((f) => f.name).join(', ')}`);
}

function candidates() {
  const prev = newestTag();
  const all = addedSince(prev, changeFiles).flatMap(readEntries);
  console.log(`Since ${prev ?? 'the start'}: ${TYPES.map((t) => `${all.filter((e) => e.type === t).length} ${t}`).join(', ')}\n`);
  console.log(renderEntries(all.filter((e) => e.type === 'Added' || e.type === 'Changed' || e.type === 'Removed')));
}

function readIf(path) {
  return existsSync(path) ? readFileSync(path, 'utf8') : '';
}

function write(version) {
  const text = renderChangelog({
    versions: versions(version),
    history: readIf(join(DIR, 'history', 'before-change-files.md')),
    milestones: readIf(join(DIR, 'history', 'milestones.md')),
  });
  writeFileSync('CHANGELOG.md', text);
}

/**
 * Whether HEAD's CHANGELOG.md is exactly main's own, as main had it where HEAD and main last met:
 * what merging main into staging brings (to settle a conflict on the staging-to-main pull request),
 * never an edit by hand, which would differ from it. False when there is no main to compare with.
 */
function mainsOwnChangelog() {
  try {
    const own = git('rev-parse', 'HEAD:CHANGELOG.md');
    // every place they met (more than one only in a criss-cross history)
    return lines(git('merge-base', '--all', 'HEAD', 'origin/main')).some((met) => {
      try { return git('rev-parse', `${met}:CHANGELOG.md`) === own; } catch { return false; }
    });
  } catch {
    return false;
  }
}

function check(base, labels = '') {
  const diff = (filter) => lines(git('diff', '--no-renames', '--name-only', ...(filter ? [`--diff-filter=${filter}`] : []), `${base}...HEAD`));
  const files = diff();
  const added = changeFiles(diff('A'));
  const touched = changeFiles(diff('AM'));
  const errors = [];
  for (const f of highlightFiles(diff('AM'))) errors.push(...parseHighlights(readFileSync(f, 'utf8'), f).errors);
  for (const f of touched) {
    const { entries, errors: bad } = parseChangeFile(readFileSync(f, 'utf8'), f);
    errors.push(...bad);
    // (only the lines this branch adds or changes: an older line in the same file stays as it is)
    const added = git('diff', '-U0', `${base}...HEAD`, '--', f).split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++')).map((l) => l.slice(1));
    const isNewLine = (e) => !added.length || added.some((l) => l.includes(e.text));
    for (const e of entries.filter(isNewLine)) for (const w of wordingProblems(e.text, e.type)) errors.push(`${f}: ${e.type}: "${e.text.slice(0, 60)}…": ${w}`);
  }
  if (diff('AM').includes('CHANGELOG.md') && !mainsOwnChangelog()) errors.push('CHANGELOG.md is made on main each time a version is published; change the files in changes/ instead.');
  // a change file that a release already holds stays (CHANGELOG.md is made from it); one not
  // released yet can still be taken out
  const released = (f) => !!git('log', '--tags=v*', '-1', '--format=%H', '--', f);
  const gone = diff('D'), removed = [...changeFiles(gone), ...highlightFiles(gone)].filter(released);
  if (removed.length) errors.push(`Change and highlights files are kept once released (they make CHANGELOG.md); put these back: ${removed.join(', ')}`);
  const skip = labels.split(',').map((l) => l.trim().toLowerCase()).includes(SKIP_LABEL);
  if (needsEntry(files) && !added.length && !skip) {
    errors.push(
      'This pull request changes the app but adds no change file.\n' +
      `Add changes/<short-name>.md with a line such as "Fixed: Slides: a video's poster frame shows again after saving." (how: changes/README.md).\n` +
      `If people won't notice the change at all, add the "${SKIP_LABEL}" label instead.`);
  }
  if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
  console.log(added.length ? `Change files: ${added.join(', ')}` : 'No change file needed.');
}

const BOT = ['-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com'];

/**
 * Makes CHANGELOG.md on the newest main and pushes it. It starts from origin/main each time (so a
 * merge or another release's changelog commit that reached main in the meantime is kept, and a
 * second try after a failed push starts clean, never mid-rebase), fetches the tags (so this version's new tag files
 * its change files under it), writes the file, commits it if it changed, and pushes. A push that
 * still fails exits non-zero, and scripts/retry.mjs runs it again.
 */
function push(version, dry = false) {
  // a try-out on a pull request makes it from the pull request's own files instead
  if (!dry) {
    git('fetch', '-q', '--tags', '--force', 'origin', 'main');
    git('checkout', '-q', '-f', '--detach', 'FETCH_HEAD');
  }
  write('Unreleased');
  if (!git('status', '--porcelain', '--', 'CHANGELOG.md')) { console.log('CHANGELOG.md is already up to date'); return; }
  git('add', 'CHANGELOG.md');
  // [skip ci]: the deploy key's push would otherwise start every workflow that runs on main again
  git(...BOT, 'commit', '-q', '-m', `Changelog for ${version} [skip ci]`);
  if (dry) { console.log(`Would push CHANGELOG.md for ${version} (a try-out: nothing pushed)`); return; }
  git('push', 'origin', 'HEAD:main');
  console.log(`Pushed CHANGELOG.md for ${version}`);
}

// (the real paths compared, as scripts/is-main.mjs does, inline here: this script is also copied
// on its own into a scratch repository by tests/changelog.test.ts)
const real = (p) => { try { return realpathSync(p); } catch { return p; } };
const run = !!process.argv[1] && real(fileURLToPath(import.meta.url)) === real(process.argv[1]);
if (run) {
  const [cmd, ...rest] = process.argv.slice(2);
  // (the base defaults to origin/staging, where every pull request goes, so a run without one checks something)
  if (cmd === 'check') check(rest[0] || 'origin/staging', rest[1]);
  else if (cmd === 'notes') writeFileSync(rest[0], notes(rest[1]) + '\n');
  else if (cmd === 'app') app(rest[0], rest[1]);
  else if (cmd === 'highlights') checkHighlights();
  else if (cmd === 'candidates') candidates();
  else if (cmd === 'write') write(rest[0] || 'Unreleased');
  else if (cmd === 'push') push(rest[0], rest[1] === '--dry-run');
  else { console.error('usage: node scripts/changelog.mjs check [<base>, origin/staging if left out] [labels] | notes <out> [<version>] | write [<version>] | app <out> [<version>] | highlights | candidates | push <version> [--dry-run]'); process.exit(2); }
}
