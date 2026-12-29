// Whether a file is on another computer, asked of the desktop app where the path alone can't say.

import { invoke } from '@tauri-apps/api/core';
import { dirName, hasDots, mountOf, networkPath, shareHost } from './path-name';
import { pathKey } from './same-path';

const isTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** How long the desktop app has to answer before the path is taken to be on another computer. */
const ANSWER_MS = 5000;
/** How many paths the desktop app is asked about at once. */
const AT_ONCE = 8;

/**
 * Whether reading `path` may ask another computer: a network path as written (`networkPath`), or, in
 * the desktop app, one on a mapped network drive (Z:) or in a folder a share is mounted on (macOS and
 * Linux), or reached through a junction or symbolic link to one. Nothing on the other computer is
 * read to find out. True when the desktop app can't say, so the person is asked rather than not; in
 * a browser, by the path alone.
 */
export async function onAnotherComputer(path: string): Promise<boolean> {
  return (await askedFar(path)) !== false;
}

/** onAnotherComputer's answer, 'late' when the desktop app gave none in time. */
async function askedFar(path: string): Promise<boolean | 'late'> {
  if (networkPath(path)) return true;
  if (!isTauri()) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<'late'>((r) => { timer = setTimeout(() => r('late'), ANSWER_MS); });
  const asked = invoke<boolean>('path_on_network', { path }).then((far) => far !== false, () => true);
  try { return await Promise.race([asked, late]); } finally { clearTimeout(timer); }
}

/**
 * Which of the files a workspace lists are on a computer other than the workspace's own (`path`) and other
 * than this one. On its own computer: on the same server as written, on the same mapped drive or mounted
 * share, or in the workspace's own folder or below it, with no ".." in its path. A file that can't be told to be there counts as elsewhere.
 */
export async function onOtherComputerThan(path: string, files: readonly string[]): Promise<string[]> {
  // (a few at a time: hundreds asked at once would wait on one another past ANSWER_MS, and count as far. Where some of
  // them never answer, twice, the rest are asked at once, so a drive that is away is not waited for file by file)
  const isFar: boolean[] = [];
  let late = 0;
  // bounded: one step for each AT_ONCE files, or for all that are left
  while (isFar.length < files.length) {
    const some = files.slice(isFar.length, late < 2 ? isFar.length + AT_ONCE : undefined);
    const got = await Promise.all(some.map(askedFar));
    if (got.includes('late')) late++;
    for (const x of got) isFar.push(x !== false);
  }
  const far = files.filter((_, i) => isFar[i]);
  if (!far.length || !path || hasDots(path) || !(await onAnotherComputer(path))) return far;
  // (written with "//", it is a server's only on Windows: on Mac and Linux it is "/", so its first folder names no computer)
  const host = path.trimStart().startsWith('/') && !(typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent)) ? null : shareHost(path), mount = mountOf(path);
  // (the drive itself is on another computer: a folder of this one's drive may only link to a share, and another folder to another)
  const mounted = mount !== null && await onAnotherComputer(mount);
  // (the folder itself, as the workspace alone may be a link to a share)
  const folder = await onAnotherComputer(dirName(path)) ? pathKey(dirName(path)).replace(/[\\/]$/, '') : '';
  return far.filter((f) => {
    if (hasDots(f)) return true;
    if (host !== null && shareHost(f) === host) return false;
    if (mounted && mountOf(f) === mount) return false;
    const key = pathKey(f);
    return !folder || !key.startsWith(folder) || !/^[\\/]/.test(key.slice(folder.length));
  });
}
