// Type-checks the desktop shell (src-tauri) for the iPad and the Mac, on any Linux or Mac computer.
//
//   rustup target add aarch64-apple-ios aarch64-apple-darwin
//   node scripts/check-apple.mjs
//
// A type check needs no Apple tools, except that a few libraries compile a little C first. Nothing
// is linked, so programs that make empty files stand in for Apple's compiler. An app can't be built
// this way: that is ios.yml and desktop-build.yml.
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const TARGETS = ['aarch64-apple-ios', 'aarch64-apple-darwin'];

/** The programs that stand in, and the settings that have the libraries' builds use them. */
export function standIns(dir) {
  const put = (name, text) => {
    const at = path.join(dir, name);
    writeFileSync(at, `#!/bin/sh\n${text}\n`);
    chmodSync(at, 0o755);
    return at;
  };
  const sdk = path.join(dir, 'sdk');
  mkdirSync(sdk);
  // (not named cc and ar: the libraries' own build programs are really compiled, by the computer's)
  const cc = put('stand-in-cc', 'while [ $# -gt 0 ]; do [ "$1" = -o ] && : > "$2"; shift; done\nexit 0');
  const ar = put('stand-in-ar', 'for a; do case "$a" in *.a) : > "$a";; esac; done\nexit 0');
  put('xcrun', `echo '${sdk}'`);
  const env = { PATH: `${dir}${path.delimiter}${process.env.PATH ?? ''}`, SDKROOT: sdk };
  for (const t of TARGETS) {
    const name = t.replaceAll('-', '_');
    Object.assign(env, { [`CC_${name}`]: cc, [`CXX_${name}`]: cc, [`AR_${name}`]: ar });
  }
  return env;
}

function main() {
  if (!existsSync(path.join(root, 'dist', 'index.html'))) {
    console.error('Run npm run build first, or put any page at dist/index.html: the shell has it built in.');
    return 1;
  }
  const dir = mkdtempSync(path.join(tmpdir(), 'check-apple-'));
  try {
    const env = { ...process.env, ...standIns(dir) };
    const failed = TARGETS.filter((target) => {
      console.log(`\n== ${target}`);
      return spawnSync('cargo', ['check', '--lib', '--locked', '--target', target], { cwd: path.join(root, 'src-tauri'), env, stdio: 'inherit' }).status !== 0;
    });
    if (failed.length) console.error(`\nThe shell doesn't compile for ${failed.join(' and ')}. Code for the desktop only needs #[cfg(desktop)] on what calls it too.`);
    return failed.length ? 1 : 0;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main();
