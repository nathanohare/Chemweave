// File names from paths, with no window, Tauri or DOM imports, so any module (and any test) can use it.

import { trimEndChars } from '../text/space-runs';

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

/** Where the last separator of a path is (-1 when it has none). */
function lastSep(path: string): number {
  if (!windowsPath(path)) return path.lastIndexOf('/');
  return Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
}

/** A path split into its folder (kept with its separator) and file name. */
export function splitPath(path: string): { folder: string; name: string } {
  const i = lastSep(path);
  return { folder: path.slice(0, i + 1), name: path.slice(i + 1) };
}

/**
 * The folder a file is in, without the closing separator ("C:\Work\a.cdxml" → "C:\Work"). A file in
 * the root keeps the root ("/a.cdxml" → "/"), and a bare name has no folder ("").
 */
export function dirName(path: string): string {
  const i = lastSep(path);
  return i <= 0 ? path.slice(0, i + 1) : path.slice(0, i);
}

/** The separator a folder's own paths use: \ for a Windows folder written with it, otherwise /. */
export function sepOf(folder: string): '\\' | '/' {
  return windowsPath(folder) && folder.includes('\\') ? '\\' : '/';
}

/** A file in a folder, joined with the folder's own kind of slash. */
export function joinPath(folder: string, name: string): string {
  const sep = sepOf(folder);
  return folder.endsWith(sep) ? folder + name : folder + sep + name;
}

/** A path without its closing separator(s); on Mac and Linux a trailing backslash is part of the name. */
export function trimEndSep(path: string): string {
  return trimEndChars(path, windowsPath(path) ? '\\/' : '/');
}

/**
 * A path on another computer: \\server\share, //server/share, or the \??\UNC\ form (with spaces
 * before it). Reading one asks that computer, which may ask this one to sign in to it. By the path
 * alone: `onAnotherComputer` (network-place.ts) also knows a mapped drive, a folder a share is
 * mounted on, and a link to either.
 */
export const networkPath = (p: string): boolean => /^\s*(?:[\\/]{2}|[\\/]\?\?[\\/])/.test(p);

/**
 * The computer a share's path names, in lower case (\\server\share, //server/share, \\?\UNC\server\share),
 * or null for any other path, a device's (\\?\, \\.\) included.
 */
export function shareHost(path: string): string | null {
  const p = path.trimStart().replace(/\//g, '\\').replace(/^\\(?:\\[?.]|\?\?)\\UNC\\/i, '\\\\');
  const m = /^\\\\([^\\]+)\\/.exec(p);
  return m && !/^[?.]$/.test(m[1]) ? m[1].toLowerCase() : null;
}

/** A path with its "." and ".." parts followed ("/Volumes/A/../B/f" is "/Volumes/B/f"), as written: no link on the way is looked up. */
export function foldDots(path: string): string {
  const parts: string[] = [];
  // (a backslash is a separator only in a Windows path; what comes before the first name, a drive or "/", stays)
  const all = path.split(windowsPath(path) ? /([\\/])/ : /(\/)/);
  // (names are at the even places, each with the separator before it)
  for (let i = 0; i < all.length; i += 2) {
    const part = (all[i - 1] ?? '') + all[i];
    if (all[i] === '.' && parts.length) continue;
    if (all[i] !== '..') parts.push(part);
    else if (parts.length > 1) parts.pop();
  }
  return parts.join('');
}

/** The place a path starts from when it is no share's own path: its drive ("z:\"), or the folder in /Volumes a share is mounted on. */
export function mountOf(path: string): string | null {
  if (networkPath(path)) return null;
  return /^[A-Za-z]:/.test(path) ? `${path[0].toLowerCase()}:\\` : /^\/Volumes\/[^/]+(?=\/)/.exec(path)?.[0] ?? null;
}
