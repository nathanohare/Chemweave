// Builds `cdx-oracle`, a small program that reads and writes CDX and CDXML with Revvity's own
// ChemDraw file-format library, for tests/revvity-oracle.test.ts, which uses it as an outside
// reader of the CDX and CDXML files Chemweave writes. Usage:
//   node scripts/revvity-oracle/build.mjs --fetch   download the library only (CI runs this through scripts/retry.mjs)
//   node scripts/revvity-oracle/build.mjs           download if needed, then build
// The program lands in .cache/revvity-chemdraw/cdx-oracle; a second run with nothing changed
// does nothing.
//
// The library: github.com/Glysade/chemdraw, tag v1.0.14, the ChemDraw CDX/CDXML object model that
// Revvity released under the BSD 3-Clause licence (it is what RDKit reads ChemDraw files with).
// It is downloaded here, never kept in the repository, and nothing of it goes into the app. Only
// its chemdraw/ folder (BSD 3-Clause) is built. Its expatpp/ folder, a C++ wrapper for the expat
// XML parser under the Mozilla Public License (not compatible with GPL 3), is never used:
// expatpp.h beside this script stands in for it on plain libexpat (MIT). UTF8Iterator.h beside
// this script replaces Glysade's own version of that header, which garbles every text attribute
// the library writes (the header says how).
//
// Needs git, a C++17 compiler (c++, g++ or clang++; or set CXX), libexpat and the Boost headers
// (the library's code includes Boost.Locale's; nothing of Boost is linked):
//   Ubuntu/Debian: sudo apt-get install g++ libexpat1-dev libboost-locale-dev
//   macOS:         brew install boost expat   (with Xcode's command line tools)
//   Windows:       run it in WSL (Ubuntu); the test then needs to run in WSL too.
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = 'https://github.com/Glysade/chemdraw.git';
const TAG = 'v1.0.14';
// the commit TAG pointed at when this was written; a commit id names its contents exactly
const COMMIT = '5dd743230d75ecacacdf8dcd0b0e022f13173b9c';

const HERE = dirname(fileURLToPath(import.meta.url));
export const OUT = join(HERE, '..', '..', '.cache', 'revvity-chemdraw');
export const ORACLE = join(OUT, 'cdx-oracle');
const SRC = join(OUT, 'src');
const BUILD = join(OUT, 'build');
const OURS = ['cdx-oracle.cpp', 'expatpp.h', 'UTF8Iterator.h', 'build.mjs'];
// the definitions the library's own CMakeLists.txt gives a non-Windows build, plus NDEBUG so its
// debugging checks are off, as in the ChemDraw people use
const FLAGS = ['-std=c++17', '-O2', '-w', '-DNDEBUG', '-DTARGET_API_LIB', '-D__linux', '-DPLATFORM_LITTLEENDIAN'];

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', ...opts });
  if (r.error) throw new Error(`${cmd} could not be started: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} stopped with exit code ${r.status}`);
}
const headOf = (dir) => spawnSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout?.trim();

function fetchLibrary() {
  if (existsSync(join(SRC, '.git')) && headOf(SRC) === COMMIT && !existsSync(join(SRC, 'expatpp'))) return;
  rmSync(SRC, { recursive: true, force: true });
  mkdirSync(SRC, { recursive: true });
  run('git', ['-C', SRC, 'init', '-q']);
  // only chemdraw/ and CMakeLists.txt, and only their files are downloaded (a partial clone):
  // the library's expatpp/ folder (Mozilla Public License) never reaches this computer
  run('git', ['-C', SRC, 'sparse-checkout', 'set', '--no-cone', '/chemdraw/', '/CMakeLists.txt']);
  run('git', ['-C', SRC, 'fetch', '-q', '--depth', '1', '--filter=blob:none', REPO, COMMIT]);
  run('git', ['-C', SRC, 'checkout', '-q', '--detach', 'FETCH_HEAD']);
  const head = headOf(SRC);
  if (head !== COMMIT) throw new Error(`${REPO} gave commit ${head}, not ${COMMIT} (${TAG})`);
  if (existsSync(join(SRC, 'expatpp'))) throw new Error(`${SRC}/expatpp was checked out; it must not be`);
}

/** The .cpp files the library's CMakeLists.txt builds into its ChemDraw library. */
function librarySources() {
  const cmake = readFileSync(join(SRC, 'CMakeLists.txt'), 'utf8');
  const block = cmake.slice(cmake.indexOf('add_library(ChemDraw'));
  const list = block.slice(0, block.indexOf(')')).split(/\s+/).filter((w) => w.startsWith('chemdraw/') && w.endsWith('.cpp'));
  if (list.length < 40) throw new Error(`found only ${list.length} sources in ${SRC}/CMakeLists.txt`);
  return list;
}

function compiler() {
  for (const c of [process.env.CXX, 'c++', 'g++', 'clang++'].filter(Boolean)) {
    if (spawnSync(c, ['--version'], { stdio: 'ignore' }).status === 0) return c;
  }
  throw new Error('no C++ compiler found (install g++ or clang++, or set CXX)');
}

/** Include and library folders of Homebrew, where macOS keeps Boost and expat. */
function extraPaths() {
  const out = [];
  for (const p of ['/opt/homebrew', '/usr/local']) {
    if (process.platform === 'darwin' && existsSync(join(p, 'include', 'boost'))) out.push(`-I${p}/include`, `-L${p}/lib`);
  }
  for (const p of ['/opt/homebrew/opt/expat', '/usr/local/opt/expat']) {
    if (process.platform === 'darwin' && existsSync(p)) out.push(`-I${p}/include`, `-L${p}/lib`);
  }
  return out;
}

async function compileAll(cxx, sources, extra) {
  const queue = [...sources];
  const failures = [];
  const worker = async () => {
    for (let f = queue.shift(); f; f = queue.shift()) {
      const obj = join(BUILD, f.replace(/\.cpp$/, '.o'));
      const code = await new Promise((res) => {
        const p = spawn(cxx, [...FLAGS, ...extra, `-I${join(BUILD, 'chemdraw')}`, '-c', join(BUILD, f), '-o', obj], { stdio: 'inherit' });
        p.on('error', () => res(-1));
        p.on('close', res);
      });
      if (code !== 0) failures.push(f);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(cpus().length, 8)) }, worker));
  if (failures.length) throw new Error(`could not compile ${failures.join(', ')}`);
}

const hash = (files) => createHash('sha256').update([COMMIT, ...FLAGS, ...files.map((f) => readFileSync(join(HERE, f), 'utf8'))].join('\n')).digest('hex');

/** Whether cdx-oracle is built from the library and the files beside this script as they are now. */
export function isCurrent() {
  const file = join(OUT, 'stamp');
  return existsSync(ORACLE) && existsSync(file) && readFileSync(file, 'utf8') === hash(OURS);
}

async function build() {
  if (process.platform === 'win32') {
    throw new Error('building the ChemDraw library check needs Linux or macOS; on Windows run it in WSL (see the top of this file)');
  }
  const stamp = hash(OURS);
  if (isCurrent()) {
    console.log(`cdx-oracle is already built: ${ORACLE}`);
    return;
  }
  fetchLibrary();
  const sources = librarySources();
  const cxx = compiler();
  const extra = extraPaths();
  // the library's compiled files stay until the library or the two headers change
  const libStamp = hash(['expatpp.h', 'UTF8Iterator.h']);
  const libStampFile = join(BUILD, 'stamp');
  if (!(existsSync(libStampFile) && readFileSync(libStampFile, 'utf8') === libStamp)) {
    rmSync(BUILD, { recursive: true, force: true });
    mkdirSync(join(BUILD, 'chemdraw'), { recursive: true });
    for (const f of readdirSync(join(SRC, 'chemdraw'))) {
      if (/\.(cpp|h)$/.test(f)) copyFileSync(join(SRC, 'chemdraw', f), join(BUILD, 'chemdraw', f));
    }
    copyFileSync(join(HERE, 'UTF8Iterator.h'), join(BUILD, 'chemdraw', 'UTF8Iterator.h'));
    // XMLParser.h includes "expatpp.h"; XMLDoc.cpp includes it by its place in the library's tree
    copyFileSync(join(HERE, 'expatpp.h'), join(BUILD, 'chemdraw', 'expatpp.h'));
    const deep = join(BUILD, 'expatpp', 'expatpp-code-r6-trunk', 'src_pp');
    mkdirSync(deep, { recursive: true });
    copyFileSync(join(HERE, 'expatpp.h'), join(deep, 'expatpp.h'));
    console.log(`Compiling ${sources.length} files of the ChemDraw library (${TAG}) with ${cxx}...`);
    await compileAll(cxx, sources, extra);
    writeFileSync(libStampFile, libStamp);
  }
  run(cxx, [...FLAGS, ...extra, `-I${join(BUILD, 'chemdraw')}`, join(HERE, 'cdx-oracle.cpp'),
    ...sources.map((f) => join(BUILD, f.replace(/\.cpp$/, '.o'))), '-lexpat', '-o', ORACLE]);
  writeFileSync(join(OUT, 'stamp'), stamp);
  console.log(`Built ${ORACLE}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    if (process.argv.includes('--fetch')) fetchLibrary();
    else await build();
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
