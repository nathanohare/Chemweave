import { readRef, stampOf, type FileHandle, type FileRef } from '../io/files';
import type { FileStamp } from './recovery';

/** What a save wrote, as its size and sum: kept instead of the file's bytes for as long as a drive is silent. */
export interface Sum { size: number; sum: string }
export async function sumOf(data: string | Uint8Array): Promise<Sum> {
  // (text as it is written: io/files.ts writeFile)
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return { size: bytes.length, sum: String(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>))) };
}

/**
 * The stamp of a file that a save has just written, asked for when its drive did not say it in time: whenever the drive
 * answers, and only while the file holds just what was written; null when it holds something else by then, or can't be read.
 * (Without it the next save has to ask whether the file was changed somewhere else, and AutoSave stops for it.)
 */
export async function stampOnceWritten(ref: FileRef, wrote: Promise<Sum>): Promise<FileStamp | null> {
  const { size, sum } = await wrote, before = await stampOf(ref);
  if (before?.size !== size) return null;
  const now = await readRef(ref);
  if (now?.length !== size || (await sumOf(now)).sum !== sum) return null;
  // (written again while it was read?)
  const after = await stampOf(ref);
  return after && after.modified === before.modified && after.size === size ? after : null;
}
/** The same of a browser's file, for a project's saves there. */
export const stillWritten = (handle: Pick<FileHandle, 'getFile'>, data: Uint8Array): Promise<FileStamp | null> => stampOnceWritten({ kind: 'handle', handle: handle as FileHandle }, sumOf(data));
