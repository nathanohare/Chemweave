// Whether two paths name the same file, as the computer's own file system compares them: Windows
// and macOS (as they are set up out of the box) don't tell capital letters from small ones, and
// Windows takes \ and / alike (on Mac and Linux a \ is a letter of a name); Linux tells every letter apart. A file opened by two spellings of
// its path is then one tab, not two (each saving over the other).

import type { FileRef } from './files';
import { windowsPath } from './path-name';

/**
 * Whether file names on this computer ignore case: Windows and macOS do, Linux doesn't. (macOS is
 * taken as case-insensitive because that is how its default file system, APFS, is set up; a disk
 * formatted case-sensitive there would treat two spellings as two files, which is the rarer case.
 * Two spellings counted as one file only ever errs toward opening the tab already there.)
 */
export function pathsIgnoreCase(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent): boolean {
  return !/linux|android/i.test(userAgent);
}

/** A full path (separators as /) without its "." and empty pieces, and with each ".." taken together with the folder before it: a/./b, a//b and a/c/../b are a/b. The start of a server's path (//server) stays. */
function plainPath(p: string): string {
  if (!/^(?:\/|[a-z]:\/)/i.test(p) || !/\/(?:\.{0,2}\/|\.{1,2}$)/.test(p)) return p;
  const start = /^(?:\/\/?|[a-z]:\/)/i.exec(p)![0], out: string[] = [];
  for (const x of p.slice(start.length).split('/')) {
    if (x === '..') out.pop();
    else if (x && x !== '.') out.push(x);
  }
  return start + out.join('/');
}

/** A path in the form two names of the same file share. */
export function pathKey(path: string, ignoreCase = pathsIgnoreCase()): string {
  // (a backslash is a separator only in a Windows path; on Mac and Linux it is a letter of a name)
  const p = plainPath((windowsPath(path) ? path.replace(/\\/g, '/') : path).replace(/(.)\/+$/, '$1'));
  // (a Windows drive letter is never told by case, whatever the app runs on)
  return ignoreCase || /^[a-z]:\//i.test(p) ? p.toLowerCase() : p;
}

/** Whether two paths name the same file. */
export function samePath(a: string, b: string, ignoreCase = pathsIgnoreCase()): boolean {
  return a === b || pathKey(a, ignoreCase) === pathKey(b, ignoreCase);
}

/**
 * A Map by path in which two spellings of one file's path (as samePath compares them) are one
 * key: what is kept for C:\SI\Project is found again from c:/si/project. Its keys are the paths
 * as pathKey gives them.
 */
export class PathMap<V> extends Map<string, V> {
  constructor(private ignoreCase?: boolean) { super(); }
  private k(path: string): string { return pathKey(path, this.ignoreCase ?? pathsIgnoreCase()); }
  override get(path: string): V | undefined { return super.get(this.k(path)); }
  override set(path: string, value: V): this { return super.set(this.k(path), value); }
  override has(path: string): boolean { return super.has(this.k(path)); }
  override delete(path: string): boolean { return super.delete(this.k(path)); }
}

/** Whether two tabs' files are one: the same path as it is written, or the same file of the browser's. */
export function sameRef(a: FileRef, b: FileRef): boolean {
  if (a.kind === 'path' && b.kind === 'path') return a.path === b.path;
  if (a.kind === 'handle' && b.kind === 'handle') return a.handle === b.handle;
  return false;
}
