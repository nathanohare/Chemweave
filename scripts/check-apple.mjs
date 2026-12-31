// Type-checks the desktop shell (src-tauri) for the iPad and the Mac, on Linux or a Mac (not on
// Windows, whose build tools the stand-ins below don't suit).
//
//   rustup target add aarch64-apple-ios aarch64-apple-darwin
//   node scripts/check-apple.mjs
//
// A type check needs no Apple tools, except that a few libraries compile a little C first. Nothing
// is linked, so on Linux programs that make empty files stand in for Apple's compiler; a Mac uses its
// own. An app can't be built this way: that is ios.yml and desktop-build.yml.
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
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
  mkdirSync(sdk, { recursive: true });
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
  if (process.platform === 'win32') {
    console.error('This check runs on Linux or a Mac. A pull request that changes src-tauri runs it (Desktop code checks).');
    return 1;
  }
  // (always the same folder: the libraries are compiled again whenever these settings change)
  const env = { ...process.env, ...(process.platform === 'darwin' ? {} : standIns(path.join(root, 'src-tauri', 'target', 'stand-ins'))) };
  const failed = TARGETS.filter((target) => {
    console.log(`\n== ${target}`);
    const r = spawnSync('cargo', ['check', '--lib', '--locked', '--target', target], { cwd: path.join(root, 'src-tauri'), env, stdio: 'inherit' });
    if (r.error) console.error(`cargo could not be started: ${r.error.message}`);
    return r.status !== 0;
  });
  if (failed.length) console.error(`\nThe check failed for ${failed.join(' and ')}. If it says "configured out" above, code the iPad app has too calls something only the desktop has: put #[cfg(desktop)] on the caller. If it says a target may not be installed, run the rustup command at the top of this script.`);
  return failed.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main();
