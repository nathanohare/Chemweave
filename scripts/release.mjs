// Used by the Desktop app workflow (.github/workflows/desktop.yml, with desktop-build.yml and
// desktop-publish.yml) to publish each build of main
// as a release that the app's updater can find, with installers for Windows, macOS and Linux.
//
//   node scripts/release.mjs prepare <version> <sign: true|false>
//     Puts the version into src-tauri/tauri.conf.json and, when the signing key is there, asks
//     Tauri to sign the installers for the updater.
//   node scripts/release.mjs collect <version> <platform: windows|macos|linux> <out dir>
//     After a build: copies that platform's installers (and the updater's signatures) into
//     <out dir> with names without spaces, and on Windows makes the portable zip.
//   node scripts/release.mjs signed <version> <dir>
//     Fails unless every signature in <dir> was made with the key whose public half is in
//     src-tauri/tauri.conf.json: installed copies refuse an update signed with any other.
//   node scripts/release.mjs try-key
//     Signs a throwaway file with the key in TAURI_SIGNING_PRIVATE_KEY and makes the same check.
//   node scripts/release.mjs manifest <version> <notes file> <dir> [<earlier latest.json> [<body file> [<systems>]]]
//     Once a platform is built and collected into <dir>: writes latest.json there, the newest
//     version, what changed, and where each platform's signed installer is, with those an earlier
//     publish of the same version put in <earlier latest.json> (there may be none; or a folder
//     with it and its copy, latest-copy.json, where the one first by name wins). <body file>
//     gets the release's notes, which also say which of the <systems> ("windows macos linux" if
//     left out) are still to come, and so does latest.json's own "waiting" list. (With
//     only the command line's packages in <dir>, latest.json isn't written.)
//   node scripts/release.mjs feed <version> <system> <latest.json> <current feed> <out file>
//     Writes what the app on that system reads for the Latest channel: its own lines of
//     latest.json. Nothing is written when the current feed (there may be none) is of a newer
//     version. So each system is offered its own newest version, however late the others are.
//   node scripts/release.mjs complete <version> <latest.json>
//     Fails when installers of that version are still to come.
//   node scripts/release.mjs newest <version> <releases file>
//     Once a version is complete: prints the tag of the highest version among the releases in
//     <releases file> (a list of { tagName }) and this one, the release to mark "latest". The
//     download links go there, and apps up to 0.1.367 read its latest.json, so "latest" must never
//     go to an incomplete version, or to an older one that happened to finish publishing last.
//
// Before each release, the full undo sweep (npm run build, then npm run undo-audit) is run by
// hand and must report nothing: see "How releases are made" in docs/developers.md. (It takes
// about 25 minutes, so it is not part of this workflow.)

import { readFileSync, writeFileSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, existsSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isMain } from './is-main.mjs';

const REPO = 'nathanohare/Chemweave';
const CONF = 'src-tauri/tauri.conf.json';

/** What each platform's build leaves, and the plain name it is published under. */
export function installers(version) {
  return {
    windows: {
      bundle: 'src-tauri/target/release/bundle',
      files: [
        { dir: 'nsis', end: '-setup.exe', as: `Chemweave_${version}_x64-setup.exe`, signed: true },
        { dir: 'msi', end: '.msi', as: `Chemweave_${version}_x64.msi`, signed: true },
      ],
      // the app on its own, for portable copies: the zip to download (the app and its
      // "Chemweave Data" folder), and the bare app that portable copies update from
      portable: {
        exe: 'src-tauri/target/release/chem-illustrator.exe',
        zip: `Chemweave_${version}_x64-portable.zip`,
        update: `Chemweave_${version}_x64-portable.exe`,
      },
    },
    macos: {
      // one app for both Apple silicon and Intel Macs
      bundle: 'src-tauri/target/universal-apple-darwin/release/bundle',
      files: [
        { dir: 'dmg', end: '.dmg', as: `Chemweave_${version}_universal.dmg` },
        // made only when the updater's signing key is there
        { dir: 'macos', end: '.app.tar.gz', as: `Chemweave_${version}_universal.app.tar.gz`, signed: true, anyVersion: true, updaterOnly: true },
      ],
    },
    linux: {
      bundle: 'src-tauri/target/release/bundle',
      files: [
        { dir: 'appimage', end: '.AppImage', as: `Chemweave_${version}_amd64.AppImage`, signed: true },
        { dir: 'deb', end: '.deb', as: `Chemweave_${version}_amd64.deb`, signed: true },
        { dir: 'rpm', end: '.rpm', as: `Chemweave-${version}.x86_64.rpm`, signed: true },
      ],
    },
  };
}

/**
 * What the portable zip holds: the app, the folder that makes it keep its settings beside it, and
 * `ort` (name → bytes), native ONNX Runtime for the structure reader (scripts/fetch-onnxruntime.mjs),
 * in ort/ where the app looks for it.
 */
export async function portableZip(exe, ort = {}) {
  // loaded here, not at the top: the publish job runs this script without installing packages
  const { zipSync, strToU8 } = await import('fflate');
  const files = {
    'Chemweave/Chemweave.exe': [exe, { level: 6 }],
    'Chemweave/Chemweave Data/About this folder.txt': strToU8(PORTABLE_NOTE.replace(/\n/g, '\r\n')),
  };
  for (const [name, bytes] of Object.entries(ort)) files[`Chemweave/ort/${name}`] = [bytes, { level: 6 }];
  return zipSync(files);
}

const PORTABLE_NOTE = `This folder makes Chemweave a portable copy. While it sits next to
Chemweave.exe, the app keeps your settings (hotkeys, preferences, styles, templates,
recent files) here instead of on the computer, so you can run it from a flash drive or any
folder without installing it.

Keep this folder and the app together. Copy both to move your copy, settings and all.
Delete this folder and the app keeps its settings on the computer, as an installed copy does.

Help > Check for Updates replaces Chemweave.exe with the newer version in place.

Windows needs the Microsoft Edge WebView2 Runtime, which Windows 10 and 11 already have.
`;

/** latest.json: for each of the updater's platform names, the signed installer it downloads. */
export function manifest(version, notes, signatures, date = new Date()) {
  const url = (name) => `https://github.com/${REPO}/releases/download/v${version}/${name}`;
  const all = installers(version);
  const platforms = {};
  const add = (keys, file) => {
    const sig = signatures[file];
    if (sig) for (const k of keys) platforms[k] = { signature: sig, url: url(file) };
  };
  add(['windows-x86_64', 'windows-x86_64-nsis'], all.windows.files[0].as);
  // (a copy installed from the .msi needs the .msi: the setup .exe, which it would find under
  // windows-x86_64, asks to uninstall that copy and installs one in the person's own folder)
  add(['windows-x86_64-msi'], all.windows.files[1].as);
  add(['windows-x86_64-portable'], all.windows.portable.update);
  add(['darwin-aarch64', 'darwin-x86_64', 'darwin-aarch64-app', 'darwin-x86_64-app'], all.macos.files[1].as);
  add(['linux-x86_64', 'linux-x86_64-appimage'], all.linux.files[0].as);
  // (each kind of package needs its own line: the updater asks for that one first, and refuses the
  // AppImage it would find under linux-x86_64)
  add(['linux-x86_64-deb'], all.linux.files[1].as);
  add(['linux-x86_64-rpm'], all.linux.files[2].as);
  return { version, notes: notes.trim(), pub_date: date.toISOString(), platforms };
}

/** The systems a release can be for: the installer latest.json must have for each, and the names of its other lines. */
const SYSTEMS = {
  windows: { name: 'Windows', key: 'windows-x86_64', all: 'windows-' },
  macos: { name: 'macOS', key: 'darwin-aarch64', all: 'darwin-' },
  linux: { name: 'Linux', key: 'linux-x86_64', all: 'linux-' },
};

/** Those of the systems `planned` for this version that latest.json has no installer for yet. */
export function waitingFor(latest, planned) {
  for (const s of planned) if (!Object.hasOwn(SYSTEMS, s)) throw new Error(`Not a system: ${s}`);
  return planned.filter((s) => !Object.hasOwn(latest.platforms, SYSTEMS[s].key));
}

/** latest.json with the installers an earlier publish of the same version put in `before` as well. */
export function withEarlier(latest, before) {
  if (before?.version !== latest.version) return latest;
  return { ...latest, pub_date: before.pub_date ?? latest.pub_date, platforms: { ...before.platforms, ...latest.platforms } };
}

/** The files that say what earlier publishes put on a release: `path` itself, or a folder's .json files. */
function earlierFiles(path) {
  if (!path || !existsSync(path)) return [];
  return statSync(path).isDirectory() ? readdirSync(path).filter((n) => n.endsWith('.json')).sort().map((n) => join(path, n)) : [path];
}

/**
 * What the app on one system reads for the Latest channel: latest.json with that system's lines
 * only. Null when the one it reads now (`current`) is of a newer version, or there is nothing to list.
 */
export function systemFeed(latest, system, current) {
  const platforms = Object.fromEntries(Object.entries(latest.platforms).filter(([k]) => k.startsWith(SYSTEMS[system].all)));
  if (!Object.hasOwn(platforms, SYSTEMS[system].key)) return null;
  if (current && newestTag([`v${current.version}`, `v${latest.version}`]) !== `v${latest.version}`) return null;
  const { waiting: _, ...rest } = latest;
  return { ...rest, platforms };
}

/** The release's notes, with the systems whose installers are still to come, for whoever is there to download one (src/updates.ts leaves that line out of What's New). */
export function releaseBody(notes, waiting) {
  if (!waiting.length) return `${notes.trim()}\n`;
  const names = waiting.map((s) => SYSTEMS[s].name);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
  return `${notes.trim()}\n\nThe ${names.length > 1 ? 'installers' : 'installer'} for ${list} will be added here when ready. Until then, [the latest complete version](https://github.com/${REPO}/releases/latest) has one for every system.\n`;
}

/** The tag with the highest x.y.z version, compared number by number (0.1.100 is above 0.1.99). */
export function newestTag(tags) {
  const parse = (t) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(t)?.slice(1).map(Number);
  const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  let best = null;
  for (const t of tags) {
    const v = parse(t);
    if (v && (!best || compare(v, parse(best)) > 0)) best = t;
  }
  return best;
}

/**
 * The ID of the key of an updater signature or public key, both as Tauri writes them: minisign's text
 * in base64, whose second line is base64 again, two letters for the kind and then the key's 8-byte ID
 * (jedisct1.github.io/minisign, "Signature format" and "Public key format").
 */
export function signingKeyId(text) {
  const bytes = Buffer.from(Buffer.from(text.trim(), 'base64').toString('utf8').split('\n')[1] ?? '', 'base64');
  if (bytes.length < 10) throw new Error('Not a signature or public key of the updater');
  return bytes.subarray(2, 10).toString('hex');
}

/** Fails unless every signature in `dir` was made with the key the app knows. */
function checkSigned(dir) {
  const key = signingKeyId(JSON.parse(readFileSync(CONF, 'utf8')).plugins.updater.pubkey);
  const names = readdirSync(dir).filter((n) => n.endsWith('.sig'));
  if (!names.length) throw new Error(`No signatures in ${dir}`);
  const wrong = names.filter((n) => signingKeyId(readFileSync(join(dir, n), 'utf8')) !== key);
  if (wrong.length) throw new Error(`${wrong.join(', ')}: signed with another key than the one in ${CONF}, so installed copies would refuse the update. Check the TAURI_SIGNING_PRIVATE_KEY secret of the release environment.`);
  console.log(`Signed with the app's key: ${names.join(', ')}`);
}

const [cmd, version, ...rest] = process.argv.slice(2);
const run = isMain(import.meta.url);
if (run && cmd !== 'try-key' && !/^\d+\.\d+\.\d+$/.test(version ?? '')) throw new Error(`Not a version: ${version}`);

if (!run) {
  // imported (by the tests): nothing to do
} else if (cmd === 'prepare') {
  const conf = JSON.parse(readFileSync(CONF, 'utf8'));
  conf.version = version;
  conf.bundle.createUpdaterArtifacts = rest[0] === 'true';
  writeFileSync(CONF, JSON.stringify(conf, null, 2) + '\n');
  console.log(`Version ${version}; updater signature ${conf.bundle.createUpdaterArtifacts ? 'on' : 'off'}`);
} else if (cmd === 'collect') {
  const [platform, out] = rest;
  const p = installers(version)[platform];
  if (!p) throw new Error(`Unknown platform: ${platform}`);
  mkdirSync(out, { recursive: true });
  for (const f of p.files) {
    const dir = join(p.bundle, f.dir);
    // the macOS update archive is named after the app, not the version
    const name = existsSync(dir) && readdirSync(dir).find((n) => n.endsWith(f.end) && (f.anyVersion || n.includes(version)));
    if (!name && f.updaterOnly) continue;
    if (!name) throw new Error(`No ${f.end} for ${version} in ${dir}`);
    copyFileSync(join(dir, name), join(out, f.as));
    if (existsSync(join(dir, name + '.sig'))) copyFileSync(join(dir, name + '.sig'), join(out, f.as + '.sig'));
    console.log(`${name} → ${f.as}`);
  }
  if (p.portable) {
    const exe = readFileSync(p.portable.exe);
    const ortDir = join(p.portable.exe, '..', 'ort');
    // a build that fetched ONNX Runtime (desktop.yml sets ORT_CONFIG) must carry it in the zip
    if (process.env.ORT_CONFIG && !existsSync(ortDir)) throw new Error(`No ${ortDir}: ONNX Runtime was not bundled`);
    const ort = existsSync(ortDir) ? Object.fromEntries(readdirSync(ortDir).map((n) => [n, readFileSync(join(ortDir, n))])) : {};
    writeFileSync(join(out, p.portable.zip), await portableZip(exe, ort));
    copyFileSync(p.portable.exe, join(out, p.portable.update));
    if (existsSync(p.portable.exe + '.sig')) copyFileSync(p.portable.exe + '.sig', join(out, p.portable.update + '.sig'));
    console.log(`${p.portable.exe} → ${p.portable.zip}, ${p.portable.update}`);
  }
} else if (cmd === 'signed') {
  checkSigned(rest[0]);
} else if (cmd === 'try-key') {
  const dir = mkdtempSync(join(tmpdir(), 'try-key-'));
  try {
    const file = join(dir, 'try.txt');
    writeFileSync(file, 'a file to sign\n');
    const r = spawnSync(process.execPath, ['node_modules/@tauri-apps/cli/tauri.js', 'signer', 'sign', file], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`The TAURI_SIGNING_PRIVATE_KEY secret could not sign a file: ${r.stderr.trim()}`);
    checkSigned(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
} else if (cmd === 'manifest') {
  const [notesFile, dir, beforeFile, bodyFile, planned = Object.keys(SYSTEMS).join(' ')] = rest;
  const signatures = {};
  for (const n of readdirSync(dir)) if (n.endsWith('.sig')) signatures[n.slice(0, -4)] = readFileSync(join(dir, n), 'utf8').trim();
  // an installer the updater downloads that came without its signature would get no line in
  // latest.json, and the copies installed from it would never update
  const unsigned = Object.values(installers(version))
    .flatMap((p) => [...p.files.filter((f) => f.signed).map((f) => f.as), ...(p.portable ? [p.portable.update] : [])])
    .filter((name) => existsSync(join(dir, name)) && !signatures[name]);
  if (unsigned.length) throw new Error(`No signed installers to list: ${unsigned.join(', ')} came without a signature`);
  const notes = readFileSync(notesFile, 'utf8');
  const own = manifest(version, notes, signatures);
  // (those of another version are passed over)
  const latest = earlierFiles(beforeFile).reduce((l, f) => withEarlier(l, JSON.parse(readFileSync(f, 'utf8'))), own);
  // (kept in the file, for `complete`; the updater passes over it)
  latest.waiting = waitingFor(latest, planned.split(' ').filter(Boolean));
  if (Object.keys(own.platforms).length) {
    writeFileSync(join(dir, 'latest.json'), JSON.stringify(latest, null, 2) + '\n');
    console.log(`Wrote latest.json for ${version}: ${Object.keys(latest.platforms).join(', ')}`);
  } else if (readdirSync(dir).some((n) => /\.(?:exe|msi|dmg|AppImage|deb|rpm)$/.test(n))) throw new Error('No signed installers to list');
  // (the command line's packages have no line in latest.json)
  if (bodyFile) writeFileSync(bodyFile, releaseBody(notes, latest.waiting));
} else if (cmd === 'feed') {
  const [system, latestFile, currentFile, out] = rest;
  const current = existsSync(currentFile) ? JSON.parse(readFileSync(currentFile, 'utf8')) : null;
  const feed = systemFeed(JSON.parse(readFileSync(latestFile, 'utf8')), system, current);
  if (feed) writeFileSync(out, JSON.stringify(feed, null, 2) + '\n');
  console.log(feed ? `${system}: ${version} is the version to offer` : `${system}: ${current?.version ?? 'nothing'} stays the version to offer`);
} else if (cmd === 'complete') {
  // (versions from before 0.1.368 don't say, and were published only when complete)
  const waiting = JSON.parse(readFileSync(rest[0], 'utf8')).waiting ?? [];
  if (waiting.length) { console.error(`Version ${version} has no installer for ${waiting.map((s) => SYSTEMS[s]?.name ?? s).join(' or ')} yet.`); process.exit(1); }
} else if (cmd === 'newest') {
  const tags = JSON.parse(readFileSync(rest[0], 'utf8')).map((r) => r.tagName);
  console.log(newestTag([...tags, `v${version}`]));
} else {
  throw new Error(`Unknown command: ${cmd}`);
}
