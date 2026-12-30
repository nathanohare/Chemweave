// Telling the other word processors' files apart, and the note after saving one, without
// loading their readers and writers (which load the first time a document is opened or saved).

import { cfbPeek, isCfb } from './cfb';
import { odfMimetype } from './odf-mime';

const MIME = 'application/vnd.oasis.opendocument.text';
const extOf = (name: string) => /\.([^.\\/]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';

/** Extensions of documents that open but save as .docx (old Word documents, Word templates and macro-enabled files). */
export const DOC_OPEN_ONLY = ['doc', 'docm', 'dotx', 'dotm'];

/** Is this an RTF file? (Line breaks mean nothing in one, so there can be some before and after its first brace, as after a UTF-8 mark: RTF 1.9.1, Conventions of an RTF Reader.) */
export const isRtf = (b: Uint8Array): boolean => b.length > 5 && RTF_START.test(String.fromCharCode(...b.slice(0, 32)));
export const RTF_START = /^(?:\u00ef\u00bb\u00bf)?\s{0,12}\{\s{0,12}\\rtf/;

/** Is this an OpenDocument text? (Its first file, `mimetype`, says so, uncompressed.) */
export function isOdt(bytes: Uint8Array): boolean {
  const m = odfMimetype(bytes);
  return !!m && m.startsWith(MIME) && !m.startsWith(`${MIME}-`);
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
    ? ' (as RTF: any structures are kept as pictures, and live fields and citations as their text, but comments are left out; tracked insertions and deletions of text and tables stay tracked, so deleted text is still in the file, marked as deleted; save as .docx to keep everything)'
    : ' (as RTF: any structures are kept as pictures, and live fields and citations as their text, but comments are left out; save as .docx to keep everything)';
  if (ext === 'odt') return ' (as OpenDocument: any structures are kept as pictures, and live fields and citations as their text, but comments are left out; save as .docx to keep everything)';
  return '';
}
