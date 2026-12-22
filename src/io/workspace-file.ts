// Workspace files (File > Workspace > Save Workspace, Open Workspace): a short list of the tabs that were
// open, in order, which one was showing and which two were side by side in split screen. Files in the workspace's own folder are listed by name, so the folder can be
// moved or copied (to OneDrive, another computer) and still open; others by their full path.

import type { FileType } from './files';
import { dirName, joinPath, sepOf, windowsPath } from './path-name';
import { isDeviceName } from '../si/ids';
import { trimEndChars } from '../text/space-runs';

export const WORKSPACE: FileType = { description: 'Chemweave workspace', extension: 'ciworkspace', mime: 'application/json' };

/**
 * A workspace file, by its name or path. Opening one (Recent, File ▸ Open, a drop) first finishes
 * what the tab showing is in the middle of, as Open Workspace does: a structure being drawn for a
 * cell or a figure is kept and its editor closed, never left paused under the tabs that open.
 */
export const isWorkspaceFile = (nameOrPath: string): boolean => nameOrPath.toLowerCase().endsWith(`.${WORKSPACE.extension}`);

export interface WorkspaceEntry {
  /** The file: a name or path relative to the workspace file's folder, or a full path. */
  file: string;
  /**
   * Split screen: the entry (by position) of the tab on this one's right. (Workspaces saved before
   * split screen named the canvas beside a document, sheet or deck this way: it was on the right.)
   */
  beside?: number;
}

export interface WorkspaceList {
  tabs: WorkspaceEntry[];
  /** The tab showing, by position. */
  active: number;
}

/** The workspace as the text saved in its file. */
export function workspaceText(w: WorkspaceList): string {
  return JSON.stringify({ app: 'Chem Illustrator', kind: 'workspace', version: 1, ...w }, null, 2) + '\n';
}

/** Read a workspace file, keeping only what makes sense. Throws when it isn't one. */
export function parseWorkspace(text: string): WorkspaceList {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error('this is not a workspace file'); }
  const r = raw as Record<string, unknown>;
  if (!r || typeof r !== 'object' || r.kind !== 'workspace' || !Array.isArray(r.tabs)) throw new Error('this is not a workspace file');
  const tabs: WorkspaceEntry[] = [];
  // each kept entry's place in the list as written, so active and beside (places in that list)
  // still name the same tabs once an entry is left out (review F604)
  const placeOf = new Map<number, number>();
  (r.tabs as unknown[]).forEach((t, i) => {
    const e = t as Record<string, unknown>;
    if (!e || typeof e.file !== 'string' || !e.file.trim()) return;
    placeOf.set(i, tabs.length);
    tabs.push({ file: e.file, ...(Number.isInteger(e.beside) ? { beside: e.beside as number } : {}) });
  });
  for (const t of tabs) {
    if (t.beside === undefined) continue;
    const to = placeOf.get(t.beside);
    if (to === undefined) delete t.beside; else t.beside = to;
  }
  const active = Number.isInteger(r.active) ? placeOf.get(r.active as number) ?? 0 : 0;
  return { tabs, active };
}

/** The folder a file is in ("C:\Work\a.cdxml" → "C:\Work"). */
export const folderOf = dirName;

/** A file in a folder, joined with the folder's own kind of slash. */
export { joinPath };

const isWindowsPath = (p: string) => /^[a-zA-Z]:[\\/]/.test(p) || p.startsWith('\\\\');

/** Whether a path is a full one rather than relative to a folder. */
export function isAbsolute(p: string): boolean {
  return p.startsWith('/') || isWindowsPath(p);
}

/** The pieces of a path; a backslash separates them only in a Windows path (on Mac and Linux it is part of a name). */
function parts(p: string, win: boolean): string[] {
  return p.split(win ? /[\\/]+/ : /\/+/).filter(Boolean);
}

/**
 * How the workspace file lists a file: relative ("Scheme 1.cdxml", "figures/Fig 2.cdxml") when
 * it is in the workspace's folder or below it, otherwise the full path.
 */
export function relativeTo(folder: string, path: string): string {
  const win = windowsPath(folder) || windowsPath(path);
  const same = (a: string, b: string) => (win ? a.toLowerCase() === b.toLowerCase() : a === b);
  const f = parts(folder, win), p = parts(path, win);
  if (p.length <= f.length || !f.every((x, i) => same(x, p[i]))) return path;
  return p.slice(f.length).join('/');
}

/** The full path of a listed file. */
export function resolveIn(folder: string, file: string): string {
  if (isAbsolute(file)) return file;
  return joinPath(folder, parts(file, windowsPath(folder)).join(sepOf(folder)));
}

/** A file name not already taken (case ignored, as on Windows): "Untitled.cdxml", "Untitled (2).cdxml"… */
export function freeName(name: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((n) => n.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  const m = /^(.*?)(\.[^.]*)?$/.exec(name)!;
  for (let n = 2; ; n++) {
    const next = `${m[1]} (${n})${m[2] ?? ''}`;
    if (!used.has(next.toLowerCase())) return next;
  }
}

/** Characters Windows doesn't allow in file names, swapped for dashes; a device's name (CON, aux.cdxml, clock$) gets a _ before it. */
export function safeFileName(name: string): string {
  const s = trimEndChars(name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-'), '. ') || 'Untitled';
  return isDeviceName(s) ? `_${s}` : s;
}
