// Whether a file is on another computer, asked of the desktop app where the path alone can't say.

import { invoke } from '@tauri-apps/api/core';
import { networkPath } from './path-name';

const isTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** How long the desktop app has to answer before the path is taken to be on another computer. */
const ANSWER_MS = 5000;

/**
 * Whether reading `path` may ask another computer: a network path as written (`networkPath`), or, in
 * the Windows app, one on a mapped network drive (Z:) or reached through a junction or symbolic link
 * to a share (on macOS and Linux, a symbolic link to such a path). Nothing on the other computer is
 * read to find out. True when the desktop app can't say, so the person is asked rather than not; in
 * a browser, by the path alone.
 */
export async function onAnotherComputer(path: string): Promise<boolean> {
  if (networkPath(path)) return true;
  if (!isTauri()) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<boolean>((r) => { timer = setTimeout(() => r(true), ANSWER_MS); });
  const asked = invoke<boolean>('path_on_network', { path }).then((far) => far !== false, () => true);
  try { return await Promise.race([asked, late]); } finally { clearTimeout(timer); }
}
