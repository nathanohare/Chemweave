// Whether a script was run itself (node scripts/x.mjs) rather than imported by another, from its
// import.meta.url. Both paths are resolved to the real file, so a checkout reached through a
// symlink (where Node resolves import.meta.url but not process.argv[1]) still runs the script
// instead of silently doing nothing.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Whether the module at `url` (its import.meta.url) is the script Node was started with. */
export function isMain(url) {
  const arg = process.argv[1];
  if (!arg) return false;
  const real = (p) => { try { return realpathSync(p); } catch { return p; } };
  return real(fileURLToPath(url)) === real(arg);
}
