// Which files an SI project's folder holds, by size and when each last changed: how a document linked
// to the project knows that something printed from a file of its own (a section's text, a table, a
// spectrum's PDF, a picture) changed since the project was last read.

import { PROJECT_FILE, TRASH_DIR } from './project';
import { SNAPSHOTS_DIR } from './snapshot';
import type { SiFolder } from './folder';

/** Folders at the project's top that nothing printed comes from. */
const APART = new Set(['build', TRASH_DIR, SNAPSHOTS_DIR]);

/**
 * One line for each file of the project (hidden ones, and the Trash, snapshots and build folders,
 * apart). project.json isn't among them: it is written for things that change no page, and what it
 * holds is compared by itself. Nor is a link, which is never read through.
 */
export async function folderMarks(folder: SiFolder): Promise<string[]> {
  const out: string[] = [];
  const read = async (rel: string): Promise<void> => {
    for (const e of await folder.entries(rel)) {
      if (e.link || (!rel && (APART.has(e.name) || e.name === PROJECT_FILE))) continue;
      const path = rel ? `${rel}/${e.name}` : e.name;
      if (e.folder) await read(path);
      else out.push(`${path}|${e.size ?? ''}|${e.modified ?? ''}`);
    }
  };
  await read('');
  return out;
}
