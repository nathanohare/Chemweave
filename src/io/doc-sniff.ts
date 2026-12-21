// Telling the other word processors' files apart, and the note after saving one, without
// loading their readers and writers (which load the first time a document is opened or saved).

import { cfbPeek, isCfb } from './cfb';

const MIME = 'application/vnd.oasis.opendocument.text';
const extOf = (name: string) => /\.([^.\\/]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';

/** Extensions of documents that open but save as .docx (old Word documents, Word templates and macro-enabled files). */
export const DOC_OPEN_ONLY = ['doc', 'docm', 'dotx', 'dotm'];

/** Is this an RTF file? */
export const isRtf = (b: Uint8Array): boolean => b.length > 5 && String.fromCharCode(...b.slice(0, 5)) === '{\\rtf';

/** Is this an OpenDocument text? (Its first file, `mimetype`, says so, uncompressed.) */
export function isOdt(bytes: Uint8Array): boolean {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return false;
  const head = String.fromCharCode(...bytes.subarray(30, 120));
  return head.startsWith(`mimetype${MIME}`) && !head.startsWith(`mimetype${MIME}-`);
}

/** Is this an old Word document (a compound file with a WordDocument stream)? */
export function isDoc(bytes: Uint8Array): boolean {
  if (!isCfb(bytes)) return false;
  try {
    return cfbPeek(bytes, { WordDocument: 1 }).has('WordDocument');
  } catch {
    return false;
  }
}

/** Is this one of the other word processors' files (not Word's .docx)? */
export function isOtherDocument(bytes: Uint8Array, name: string): boolean {
  const ext = extOf(name);
  return ext === 'rtf' || ext === 'odt' || ext === 'doc' || isRtf(bytes) || isOdt(bytes) || isDoc(bytes);
}

/** A note after saving in a format that keeps less than .docx; what it says of tracked changes only when the document has some (`tracked`). */
export function documentSaveNote(name: string, tracked: boolean): string {
  const ext = extOf(name);
  // (RTF keeps tracked insertions and deletions of text as revision marks, rtf.ts writeRtf: deleted text is still in the file.
  // Tracked changes accepted in the writing, other changes in RTF and all of them in OpenDocument, are said by the
  // writer's own note, RTF_CHANGES_NOTE and ODT_CHANGES_NOTE, only when there are some: not said twice here)
  if (ext === 'rtf') return tracked
    ? ' (as RTF: any structures are kept as pictures, and live fields and citations as their text, but comments are left out; tracked insertions and deletions of text stay tracked, so deleted text is still in the file, marked as deleted; save as .docx to keep everything)'
    : ' (as RTF: any structures are kept as pictures, and live fields and citations as their text, but comments are left out; save as .docx to keep everything)';
  if (ext === 'odt') return ' (as OpenDocument: any structures are kept as pictures, and live fields and citations as their text, but comments are left out; save as .docx to keep everything)';
  return '';
}
