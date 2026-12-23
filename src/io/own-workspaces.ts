// The workspaces the person saved on this computer, or said yes to opening in full: opened again just
// as they were, they don't ask about the files they list on another computer (workspace.ts).

import { sha } from '../sha';
import { pathKey } from './same-path';

const KEY = 'chem-illustrator.workspaces.own';
/** How many are kept, the latest first. */
const MOST = 40;

/** Each with its place (pathKey) and its text's SHA-256, so one put in its place by someone else is not taken for it. */
type Own = [place: string, print: string];

const printOf = (text: string): string => Array.from(sha('SHA-256', new TextEncoder().encode(text)), (b) => b.toString(16).padStart(2, '0')).join('');

function read(): Own[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is Own => Array.isArray(x) && x.length === 2 && x.every((s) => typeof s === 'string')) : [];
  } catch { return []; }
}

/** The workspace at `path` is the person's own as `text` has it now. */
export function rememberOwnWorkspace(path: string, text: string): void {
  const place = pathKey(path);
  try { localStorage.setItem(KEY, JSON.stringify([[place, printOf(text)] satisfies Own, ...read().filter(([p]) => p !== place)].slice(0, MOST))); } catch { /* not kept: it asks again */ }
}

/** Is the workspace at `path` one the person saved here or said yes to, unchanged since? */
export function isOwnWorkspace(path: string, text: string): boolean {
  const place = pathKey(path), kept = read().find(([p]) => p === place);
  return !!kept && kept[1] === printOf(text);
}
