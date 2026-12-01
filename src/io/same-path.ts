// Whether two paths name the same file, as the computer's own file system compares them: Windows
// and macOS (as they are set up out of the box) don't tell capital letters from small ones, and
// Windows takes \ and / alike; Linux tells every letter apart. A file opened by two spellings of
// its path is then one tab, not two (each saving over the other).

/**
 * Whether file names on this computer ignore case: Windows and macOS do, Linux doesn't. (macOS is
 * taken as case-insensitive because that is how its default file system, APFS, is set up; a disk
 * formatted case-sensitive there would treat two spellings as two files, which is the rarer case.
 * Two spellings counted as one file only ever errs toward opening the tab already there.)
 */
export function pathsIgnoreCase(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent): boolean {
  return !/linux|android/i.test(userAgent);
}

/** A path in the form two names of the same file share. */
export function pathKey(path: string, ignoreCase = pathsIgnoreCase()): string {
  const p = path.replace(/\\/g, '/').replace(/(.)\/+$/, '$1');
  // (a Windows drive letter is never told by case, whatever the app runs on)
  return ignoreCase || /^[a-z]:\//i.test(p) ? p.toLowerCase() : p;
}

/** Whether two paths name the same file. */
export function samePath(a: string, b: string, ignoreCase = pathsIgnoreCase()): boolean {
  return a === b || pathKey(a, ignoreCase) === pathKey(b, ignoreCase);
}
