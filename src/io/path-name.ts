// File names from paths, with no window, Tauri or DOM imports, so any module (and any test) can use it.

/** True when a path uses Windows separators: a drive letter or \\server, or any path on Windows. */
export function windowsPath(path: string): boolean {
  return /^[A-Za-z]:|^\\\\/.test(path) || (typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent));
}

/**
 * File name without folders. A Windows path (a drive letter or \\server, or any path on Windows) breaks
 * at either slash; on Mac and Linux only / separates, and a backslash is part of a file's name.
 */
export function baseName(path: string): string {
  return path.split(windowsPath(path) ? /[\\/]/ : '/').pop() || path;
}
