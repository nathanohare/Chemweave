// The word processors' files Document mode opens and saves: Word's .docx (its own), and RTF,
// OpenDocument text (.odt) and old Word documents (.doc, opened only), each chosen by the file's
// contents or, failing that, its name.

import type { DocText } from '../document/document';
import { relinkMoved, saysEndsDeleted } from '../document/revisions';
// Word's reader and writer load the first time a document is opened or saved
import type { DocxDeps } from './docx-write';
import type { DocxReadDeps } from './docx-read';
import { readRtf, writeRtf } from './rtf';
import { readOdt, writeOdt } from './odt';
import { readDoc } from './doc-binary';
import { PASSWORD_NOTE, passwordKind, odfWithPassword, zipHas } from './ooxml';
import { ODF_PASSWORD_NOTE } from './sheet-sniff';
import { isRtf, isOdt, isDoc } from './doc-sniff';
export { DOC_OPEN_ONLY, isOtherDocument, documentSaveNote } from './doc-sniff';

const extOf = (name: string) => /\.([^.\\/]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';

/** Open a document file of any of these kinds. */
export async function readDocumentFile(bytes: Uint8Array, name: string, deps: DocxReadDeps = {}): Promise<{ doc: DocText; warnings: string[] }> {
  const got = await readAnyKind(bytes, name, deps);
  // (text moved or copied with Track Changes on is known as such again)
  return { ...got, doc: relinkMoved(got.doc, !isRtf(bytes) || saysEndsDeleted(got.doc)) };
}

async function readAnyKind(bytes: Uint8Array, name: string, deps: DocxReadDeps): Promise<{ doc: DocText; warnings: string[] }> {
  // (a file with a password to open is a compound file whatever its name says)
  // (a legacy Word or Excel file with a password too, before the name is looked at)
  if (passwordKind(bytes) !== null) throw new Error(PASSWORD_NOTE);
  // (an OpenDocument file with a password, under any name: a spreadsheet or a text named .docx too)
  if (odfWithPassword(bytes)) throw new Error(ODF_PASSWORD_NOTE);
  if (isRtf(bytes)) return readRtf(bytes);
  if (isOdt(bytes)) return readOdt(bytes);
  if (isDoc(bytes)) return readDoc(bytes);
  // (a Word package under another name, as some programs save one as .doc: every Office package has this part, and Word's reader finds its text, or says it is no Word document)
  if (zipHas(bytes, '[Content_Types].xml')) return (await import('./docx-read')).readDocx(bytes, deps);
  const ext = extOf(name);
  if (ext === 'rtf') return readRtf(bytes);
  if (ext === 'odt') return readOdt(bytes);
  if (ext === 'doc') return readDoc(bytes);
  return (await import('./docx-read')).readDocx(bytes, deps);
}

/** Save a document as its name says: .rtf, .odt, else .docx; what was left out goes in `notes` (each once). */
export async function writeDocumentFile(t: DocText, name: string, deps: DocxDeps, notes?: string[]): Promise<Uint8Array> {
  const ext = extOf(name);
  const warn = (n: string) => { if (notes && !notes.includes(n)) notes.push(n); };
  if (ext === 'rtf') return writeRtf(t, { effectsPicture: deps.effectsPicture, picture: deps.picture, pictureToPng: deps.pictureToPng, svgToPng: deps.svgToPng, svgToJpeg: deps.svgToJpeg, cropPicture: deps.cropPicture, pages: deps.pages?.(t), innerPages: deps.innerPages?.(t), pageCount: deps.pageCount?.(t), gone: deps.gone?.(t), warn });
  if (ext === 'odt') return writeOdt(t, { effectsPicture: deps.effectsPicture, picture: deps.picture, pictureToPng: deps.pictureToPng, cropPicture: deps.cropPicture, svgToPng: deps.svgToPng, pages: deps.pages?.(t), innerPages: deps.innerPages?.(t), pageCount: deps.pageCount?.(t), warn });
  return (await import('./docx-write')).writeDocx(t, { ...deps, warn });
}

