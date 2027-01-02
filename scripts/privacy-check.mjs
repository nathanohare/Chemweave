// Privacy check (standing rule R17): nothing in the repository may name a real person, an email
// address, someone's own folder, an institution or group, or the lab's own chemistry. Run it from
// the repository root: node scripts/privacy-check.mjs
//
// What it looks for, in every tracked text file, in the XML inside Office files (.docx, .xlsx,
// .pptx and their templates, .odt, .ods), in the text of PNG pictures, and in what is kept inside a
// picture or PDF (the drawing Chemweave packs in one it exports, a file attached to a PDF):
//   1. words on the private list. The list is kept as salted SHA-256 hashes (PRIVATE_HASHES below),
//      so it doesn't spell out the words it keeps out. CI can add more words from the repository
//      secret PRIVACY_TERMS (comma-separated, plain text, never committed). To add a word here,
//      print its hash with: node scripts/privacy-check.mjs --hash "word"
//   2. email addresses, except at example domains and service addresses (ALLOWED_EMAIL);
//   3. someone's own folder: C:\Users\<name>, /Users/<name>, /home/<name> (placeholder names such as
//      "you" or "jdoe" are fine, see PLACEHOLDER_USERS);
//   4. an author, last editor, company or manager filled in on an Office file's properties.
// A hash list only keeps the words out of casual reading: a short common name can be guessed by
// hashing a list of names. Keep the names of people who should not appear at all in the secret.
//
// Exit code 1 and one line per problem (file, line and what was found) when anything is found.

import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { unzipSync, strFromU8 } from 'fflate';
import { isMain } from './is-main.mjs';
import { insideOf, kindOf, pngText, textOf, unpack, unpackingLimit } from './inside-files.mjs';

export { pngText };

const SALT = 'chemweave-privacy:';

/** A word's hash as the list keeps it: the first 16 hex digits of SHA-256 of the salt and the word. */
export function hashWord(word) {
  return createHash('sha256').update(SALT + word.toLowerCase().replace(/’/g, '\'')).digest('hex').slice(0, 16);
}

/** The private words, hashed (people's names, usernames and the institution). */
export const PRIVATE_HASHES = new Set([
  '7b5412fb43d40d2a', 'ad4ac32f0b3e925c', '37650a51d7c190e6', '602c3c56baaeeef0', '671e92009af9981e',
  '40010bc6adcc649b', 'd3534cb3684f613c', '8137c20c15b08b33', '9311335f343c0da4',
]);

/**
 * Problems that were there when the check was added (file and word hash), each with why it stays
 * for now. The check fails on anything else, and says when a known one has gone (take it off then).
 */
export const KNOWN = [];

/**
 * Credit lines that keep the project owner's name, by the owner's decision (2026-11-29): the
 * package's author, the privacy page and the credits for code and permissions (file and word hash).
 * Nothing else may name anyone.
 */
export const CREDITS = [
  ['package.json', 'ad4ac32f0b3e925c'], ['package.json', '37650a51d7c190e6'],
  ['public/privacy.html', 'ad4ac32f0b3e925c'], ['public/privacy.html', '37650a51d7c190e6'],
  ['THIRD-PARTY-NOTICES.md', 'ad4ac32f0b3e925c'], ['THIRD-PARTY-NOTICES.md', '37650a51d7c190e6'],
  ['src/si/ms-parse.ts', 'ad4ac32f0b3e925c'], ['src/si/ms-parse.ts', '37650a51d7c190e6'],
];

/** Folders whose files are word lists from outside (spell check), where any word can appear. */
const SKIP_DIRS = ['public/dict/'];
/** Files that are not text and hold no metadata worth reading. */
const BINARY = /\.(gif|jpe?g|ico|icns|webp|woff2?|ttf|otf|wasm|onnx|dat|bin|em[fz]|wm[fz]|svgz|cdx|pdf|zip|gz|pkl|npy|mp4|xls|pyc)$/i;
const OFFICE = /\.(docx|dotx|docm|xlsx|xltx|xlsm|pptx|potx|pptm|odt|ods|odp)$/i;

/** Addresses that are fine: example domains (RFC 2606), GitHub's and git's no-reply addresses. */
const ALLOWED_EMAIL = /@(?:[\w.-]+\.)?(?:example\.(?:com|org|net|edu)|example|test|invalid|localhost|users\.noreply\.github\.com|anthropic\.com|university\.edu|uni\.edu|lab\.edu|evil\.com|[a-z]\.(?:org|com|net|edu))$|^(?:noreply|no-reply|git|support|security|privacy)@/i;
/** Files that must quote their authors' addresses (licence texts). */
const EMAIL_OK_FILES = /^(THIRD-PARTY-NOTICES\.md$|opsin-js\/licences\/|public\/[^/]+\/.*LICEN[CS]E)/;
/** Programs that write their own name as a file's creator. */
const PROGRAM_CREATORS = /^(openpyxl|libreoffice|chemweave|python-docx|python-pptx|apache poi|unknown|microsoft office user)$/i;
/** Names in folder paths that stand for anyone. */
export const PLACEHOLDER_USERS = new Set(['you', 'your-name', 'yourname', 'name', 'user', 'username', 'me', 'jdoe', 'jane', 'john', 'sam', 'robin', 'alex',
  'n', 'x', 'a', 'lab', 'runner', 'public', 'default', 'shared', 'all users', 'administrator', 'admin', 'test', 'tester', 'someone', 'person', 'appveyor', 'vsts', 'ubuntu', 'root', 'build', 'ci', 'node', '%username%', '$user', '${user}', '<user>', '<you>', '<name>', '…', '...', '*']);

/** The words of a line, lower case, apostrophes kept inside a word (O'Neil is one word). */
function words(line) {
  return line.toLowerCase().replace(/’/g, '\'').split(/[^a-z0-9']+/).map((w) => w.replace(/^'+|'+$/g, '').replace(/'s$/, '')).filter(Boolean);
}

/**
 * The problems in one piece of text. `extra` is a set of more hashes (from the secret), `where` the
 * file name to report.
 */
export function textProblems(text, where, extra = new Set()) {
  const out = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    const at = `${where}:${i + 1}`;
    const seen = new Set();
    for (const w of words(line)) {
      if (seen.has(w)) continue;
      seen.add(w);
      const h = hashWord(w);
      // (a word from the secret is never even partly printed: CI logs are public)
      if (PRIVATE_HASHES.has(h)) out.push(`${at}: a word on the private list ("${w.slice(0, 2)}…", hash ${h})`);
      else if (extra.has(h)) out.push(`${at}: a word from PRIVACY_TERMS (hash ${h})`);
    }
    if (!EMAIL_OK_FILES.test(where)) for (const m of line.matchAll(/[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/g)) {
      if (!ALLOWED_EMAIL.test(m[0]) && !/\.(png|jpe?g|gif|svg|webp|ico)$/i.test(m[0])) out.push(`${at}: an email address (${shown(m[0], extra)})`);
    }
    for (const m of line.matchAll(/[A-Za-z]:\\{1,2}Users\\{1,2}([^\\/"'`<>|\r\n]+?)(?=\\|$|["'`<>|\s:])/gi)) check(m[1], at, out, extra);
    for (const m of line.matchAll(/(?:^|[\s"'`(=:])(?:file:\/\/)?\/(?:Users|home)\/([^/\s"'`<>)]+)(?=\/)/g)) check(m[1], at, out, extra);
  });
  return out;
}

/** What was found, as it is printed: not when it has a private word in it (CI logs are public). */
const shown = (found, extra) => (words(found).some((w) => PRIVATE_HASHES.has(hashWord(w)) || extra.has(hashWord(w))) ? 'it has a private word in it' : found);

function check(user, at, out, extra) {
  const u = user.trim().toLowerCase();
  if (u.length <= 2 || PLACEHOLDER_USERS.has(u) || /^[$%<{]/.test(u)) return;
  out.push(`${at}: someone's own folder (…${shown(user, extra)}…); use a placeholder such as "you" or "jdoe"`);
}

/** Files that can have a drawing, picture or other file kept inside them. */
const PICTURE = /\.(png|svgz?|pdf|em[fz]|cdxml|rtf)$/i;
/** What to look for inside a file of each kind (see insideOf). */
const INSIDE = { '.png': 'png', '.pdf': 'page', '.emf': 'binary', '.cdxml': 'text', '.rtf': 'text' };

/** The problems in a PNG's text and in what is kept inside a picture, PDF or drawing; a text file's own text is left to textProblems. */
export function pictureProblems(bytes, where, extra = new Set(), depth = 4, limit = unpackingLimit()) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), is = kindOf(b);
  if (is === '.gz') {
    const data = unpack(b, gunzipSync, limit);
    if (data === 'large') return [`${where}: what is packed inside is too large to be read`];
    return data ? insideProblems(data, kindOf(data), where, extra, depth, limit) : [];
  }
  const out = is === '.png' ? textProblems(pngText(b), where, extra) : [];
  if (INSIDE[is]) for (const { data, kind, attached } of insideOf(b, INSIDE[is], limit)) {
    // (a PDF's own pages, fonts and pixels are no text to read)
    if (is === '.pdf' && data !== 'large' && !kind && !attached) continue;
    if (data === 'large') out.push(`${where}: what is packed inside is too large to be read`);
    else out.push(...insideProblems(data, kind, `${where}!inside${kind}`, extra, depth - 1, limit));
  }
  return out;
}

/** The problems of one file or text found inside another. */
function insideProblems(data, kind, where, extra, depth, limit) {
  if (depth <= 0) return [`${where}: packed inside too many other files to be read`];
  if (kind === '.zip') return officeProblems(data, where, extra, depth, limit);
  // (a font or picture has zero bytes; a text does not, unless it says that it is UTF-16)
  const text = textOf(data), readable = !text.slice(0, 8000).includes('\0');
  return [...(readable && ['', '.cdxml', '.sdf', '.rtf', '.ps'].includes(kind) ? textProblems(text, where, extra) : []), ...pictureProblems(data, where, extra, depth, limit)];
}

/** The XML text of an Office file's properties and parts: problems in any of them, and filled-in authors. */
export function officeProblems(bytes, where, extra = new Set(), depth = 4, limit = unpackingLimit()) {
  let files;
  try { files = unzipSync(bytes); } catch { return []; }
  const out = [];
  for (const [name, data] of Object.entries(files)) {
    const part = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    if (PICTURE.test(name)) out.push(...insideProblems(part, kindOf(part), `${where}!${name}`, extra, depth - 1, limit));
    // (an object another program put in, with an Office file whole inside it)
    if (/\.(bin|ole)$/i.test(name)) {
      const from = part.indexOf('PK\x03\x04', 0, 'latin1'), end = part.lastIndexOf('PK\x05\x06', undefined, 'latin1');
      if (from >= 0 && end > from && depth > 0) out.push(...officeProblems(part.subarray(from, end + 22), `${where}!${name}`, extra, depth - 1, limit));
    }
    if (OFFICE.test(name) && depth > 0) out.push(...officeProblems(data, `${where}!${name}`, extra, depth - 1, limit));
    if (!/\.(xml|rels)$/i.test(name)) continue;
    const xml = strFromU8(data);
    out.push(...textProblems(xml.replace(/></g, '>\n<'), `${where}!${name}`, extra));
    if (/^docProps\/(core|app)\.xml$|^meta\.xml$/i.test(name)) {
      for (const m of xml.matchAll(/<((?:dc:creator|cp:lastModifiedBy|Company|Manager|meta:initial-creator))>([^<]+)</g)) {
        if (PROGRAM_CREATORS.test(m[2].trim())) continue;
        out.push(`${where}!${name}: ${m[1]} is filled in (${shown(m[2], extra) === m[2] ? `"${m[2].slice(0, 2)}…"` : 'it has a private word in it'}); leave a committed file's author and company empty`);
      }
    }
  }
  return out;
}

/** Hashes of the words in the PRIVACY_TERMS secret (comma-separated), if CI has it. */
export function extraHashes(env = process.env.PRIVACY_TERMS) {
  return new Set((env ?? '').split(',').map((t) => t.trim()).filter(Boolean).flatMap((t) => words(t)).map(hashWord));
}

function main(argv) {
  if (argv[0] === '--hash') { for (const w of argv.slice(1)) for (const t of words(w)) console.log(`${t}: ${hashWord(t)}`); return 0; }
  const extra = extraHashes();
  const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64 << 20 }).split('\0').filter(Boolean);
  const problems = [];
  for (const f of files) {
    if (SKIP_DIRS.some((d) => f.startsWith(d)) || f === 'package-lock.json') continue;
    let bytes;
    try { bytes = readFileSync(f); } catch { continue; }
    if (OFFICE.test(f)) problems.push(...officeProblems(bytes, f, extra));
    else if (PICTURE.test(f)) problems.push(...pictureProblems(bytes, f, extra));
    if (!OFFICE.test(f) && !/\.png$/i.test(f) && !BINARY.test(f) && !bytes.subarray(0, 8000).includes(0)) problems.push(...textProblems(bytes.toString('utf8'), f, extra));
  }
  const known = new Set(KNOWN.map(([f, h]) => `${f}|${h}`));
  const used = new Set();
  const credits = new Set(CREDITS.map(([f, h]) => `${f}|${h}`));
  const fresh = problems.filter((p) => {
    const m = /^([^:!]+)[:!].*hash ([0-9a-f]{16})\)$/.exec(p);
    const key = m && `${m[1]}|${m[2]}`;
    if (key && credits.has(key)) return false;
    if (key && known.has(key)) { used.add(key); return false; }
    return true;
  });
  for (const k of known) {
    if (used.has(k)) continue;
    // (the key is "file|hash"; a hash has no "|", so the last one splits it)
    const bar = k.lastIndexOf('|');
    fresh.push(`${k.slice(0, bar)}: known problem ${k.slice(bar + 1)} is gone: take it off KNOWN in scripts/privacy-check.mjs`);
  }
  problems.length = 0;
  problems.push(...fresh);
  for (const p of problems) console.log(p);
  console.log(problems.length ? `\n${problems.length} privacy problem(s). Use placeholders (Researcher, Example Lab, Example University, jdoe) and textbook chemistry (docs/developers.md, R17).`
    : `Privacy check: ${files.length} files, nothing found${extra.size ? ` (with ${extra.size} words from PRIVACY_TERMS)` : ''}.`);
  return problems.length ? 1 : 0;
}

if (isMain(import.meta.url)) process.exit(main(process.argv.slice(2)));
