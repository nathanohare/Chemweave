// Opening and saving files. The desktop app uses the system's Open and Save dialogs and
// writes straight to the chosen file. In a browser, Chrome and Edge can also save back to
// the file that was opened; other browsers open through an upload box and save as a download.

import { rawBytes } from './raw-bytes';
import { invoke, isTauri } from '@tauri-apps/api/core';
import type { FileStamp } from '../keep/recovery';
import { wellFormed } from './xml';
import { baseName } from './path-name';
import { ANSWER_MS, inTime } from '../keep/store';
import { DOC_OPEN_ONLY } from './doc-sniff';
import { newFilename } from '../si/ids';

/** Where a drawing lives, so Save can write back to it. */
export type FileRef =
  | { kind: 'path'; path: string }
  | { kind: 'handle'; handle: FileHandle }
  /** A drawing embedded in a Word, PowerPoint or Excel document, being edited here (Windows). */
  | { kind: 'embedded'; id: number; app: string; doc: string }
  | { kind: 'none' };

/** Puts a saved drawing back in the document it is embedded in (set by the app on Windows). */
let embeddedWriter: ((ref: Extract<FileRef, { kind: 'embedded' }>, cdxml: string) => Promise<void>) | null = null;
export function setEmbeddedWriter(w: typeof embeddedWriter): void {
  embeddedWriter = w;
}

export interface FileType {
  description: string;
  extension: string;
  mime: string;
}

export const CDXML: FileType = { description: 'ChemDraw XML drawing', extension: 'cdxml', mime: 'chemical/x-cdxml' };
export const CDX: FileType = { description: 'ChemDraw drawing', extension: 'cdx', mime: 'chemical/x-cdx' };
/** ChemDraw style sheets: a drawing file (CDX or CDXML inside) kept for its settings. Opened, never saved. */
export const CDS: FileType = { description: 'ChemDraw style sheet', extension: 'cds', mime: 'chemical/x-cdx' };
export const PPTX: FileType = { description: 'PowerPoint presentation', extension: 'pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
/** PowerPoint files that open as decks but save as .pptx: macro-enabled presentations, templates and slide shows. */
export const SLIDES_OPEN_ONLY = ['pptm', 'potx', 'potm', 'ppsx', 'ppsm'];
/** What a picker for another PowerPoint file (Review ▸ Compare) offers: .pptx, and the files that open as decks. */
export const SLIDES_PICK = { label: 'PowerPoint presentations', types: [PPTX], extra: SLIDES_OPEN_ONLY };
export const XLSX: FileType = { description: 'Excel workbook', extension: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
export const XLSM: FileType = { description: 'Excel macro-enabled workbook', extension: 'xlsm', mime: 'application/vnd.ms-excel.sheet.macroEnabled.12' };
/** Spreadsheets that open as sheets but save as .xlsx: old Excel workbooks, OpenDocument spreadsheets and Excel templates. */
export const SHEET_OPEN_ONLY = ['xls', 'ods', 'xltx', 'xltm'];
export const CSV: FileType = { description: 'CSV (comma-separated values)', extension: 'csv', mime: 'text/csv' };
export const DOCX: FileType = { description: 'Word document', extension: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
export const RTF: FileType = { description: 'Rich Text Format', extension: 'rtf', mime: 'application/rtf' };
export const ODT: FileType = { description: 'OpenDocument text', extension: 'odt', mime: 'application/vnd.oasis.opendocument.text' };
/** What a picker for another Word document (Review ▸ Compare) offers: the files Document mode opens (read by `readDocumentFile`, which tells them apart), the macro-enabled files, templates and old .doc ones open only. */
export const WORD_PICK = { label: 'Documents', types: [DOCX, RTF, ODT], extra: DOC_OPEN_ONLY };
export const SDF: FileType = { description: 'SD file (structures with data)', extension: 'sdf', mime: 'chemical/x-mdl-sdfile' };
/** Text tables that open as sheets (tab-separated as well as CSV). */
export const TABLE_TEXT_EXTENSIONS = ['csv', 'tsv', 'txt'];
export const PDF: FileType = { description: 'PDF document', extension: 'pdf', mime: 'application/pdf' };
/** An SI project kept as one file: a zip of the project's folder (si/packed.ts). */
export const CHEMSI: FileType = { description: 'Chemweave SI project', extension: 'chemsi', mime: 'application/zip' };
export const PICTURE: FileType = { description: 'Picture', extension: 'png', mime: 'image/png' };
export const SVG: FileType = { description: 'SVG picture', extension: 'svg', mime: 'image/svg+xml' };
export const TIFF: FileType = { description: 'TIFF picture', extension: 'tif', mime: 'image/tiff' };
export const EMF: FileType = { description: 'Windows metafile picture', extension: 'emf', mime: 'image/emf' };
export const EPS: FileType = { description: 'EPS picture', extension: 'eps', mime: 'application/postscript' };
/** Picture files that can go on a slide. */
export const PICTURE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'svg', 'emf', 'bmp', 'webp'];
export const MOL: FileType = { description: 'MDL molfile', extension: 'mol', mime: 'chemical/x-mdl-molfile' };
export const RXN: FileType = { description: 'MDL reaction file', extension: 'rxn', mime: 'chemical/x-mdl-rxnfile' };
export const MRV: FileType = { description: 'Marvin document', extension: 'mrv', mime: 'chemical/x-mrv' };
export const KET: FileType = { description: 'Ketcher drawing', extension: 'ket', mime: 'application/json' };
export const CML: FileType = { description: 'Chemical Markup Language', extension: 'cml', mime: 'chemical/x-cml' };
export const CDJSON: FileType = { description: 'ChemDoodle JSON', extension: 'json', mime: 'application/json' };
/** Other programs' chemistry files a drawing can be saved as: structures, arrows and text only. */
export const CHEM_EXCHANGE: FileType[] = [MOL, SDF, RXN, MRV, KET, CML, CDJSON];
export const KEYMAP_FILE: FileType = { description: 'Chemweave keyboard shortcuts', extension: 'json', mime: 'application/json' };
export const SETTINGS_FILE: FileType = { description: 'Chemweave settings', extension: 'json', mime: 'application/json' };

// The parts of the File System Access API used here (Chrome and Edge only).
export interface FileHandle {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: string | Uint8Array): Promise<void>; close(): Promise<void> }>;
  isSameEntry?(other: FileHandle): Promise<boolean>;
}

/** Whether two of the browser's file handles are for one file (false where it can't tell). */
export async function sameFile(a: FileHandle, b: FileHandle): Promise<boolean> {
  if (a === b) return true;
  try { return (await a.isSameEntry?.(b)) === true; } catch { return false; }
}
interface PickerOptions {
  multiple?: boolean;
  types?: { description: string; accept: Record<string, string[]> }[];
  suggestedName?: string;
  excludeAcceptAllOption?: boolean;
}
type PickerWindow = Window & {
  showOpenFilePicker?: (o: PickerOptions) => Promise<FileHandle[]>;
  showSaveFilePicker?: (o: PickerOptions) => Promise<FileHandle>;
};
const pw = window as PickerWindow;

const desktop = isTauri();

/**
 * The desktop app's Open dialog. On Windows it is our own, share-aware one: the system's
 * plain one refuses a file that Word or PowerPoint has open ("This file is in use") before
 * the app can open it and say where else it is open.
 */
async function pickPath(filters: { name: string; extensions: string[] }[]): Promise<string | null> {
  if (/Windows/i.test(navigator.userAgent)) {
    return invoke<string | null>('open_shared_dialog', {
      names: filters.map((f) => f.name),
      patterns: filters.map((f) => f.extensions.map((e) => '*.' + e).join(';')),
    });
  }
  const { open } = await import('@tauri-apps/plugin-dialog');
  const path = await open({ multiple: false, directory: false, filters });
  return typeof path === 'string' ? path : null;
}

/** Ask for one file of these kinds (the desktop app): its path, or null when the user cancels. */
export function pickFilePath(filters: { name: string; extensions: string[] }[]): Promise<string | null> {
  return pickPath(filters);
}

export { baseName };

/** Same name with a different extension: "Scheme 1.cdxml" → "Scheme 1.mol". */
export function withExtension(name: string, ext: string): string {
  return name.replace(/\.[^.\\/]*$/, '') + '.' + ext;
}

function isAbort(e: unknown): boolean {
  return e instanceof DOMException && e.name === 'AbortError';
}

/** Ask for a file and read it. Null when the user cancels. */
export async function openFileDialog(types: FileType[]): Promise<{ name: string; text: string; ref: FileRef } | null> {
  if (desktop) {
    const path = await pickPath(types.map((t) => ({ name: t.description, extensions: [t.extension] })));
    if (!path) return null;
    const text = await invoke<string>('read_text_file', { path });
    return { name: baseName(path), text, ref: { kind: 'path', path } };
  }
  if (pw.showOpenFilePicker) {
    try {
      const [handle] = await pw.showOpenFilePicker({ types: types.map((t) => ({ description: t.description, accept: { [t.mime]: ['.' + t.extension] } })) });
      const file = await handle.getFile();
      return { name: file.name, text: await file.text(), ref: { kind: 'handle', handle } };
    } catch (e) {
      if (isAbort(e)) return null;
      throw e;
    }
  }
  const file = await uploadBox(types);
  return file ? { name: file.name, text: await file.text(), ref: { kind: 'none' } } : null;
}

/** Ask for a file of any kind and read its bytes (Insert > Document > Object). Null when the user cancels. */
export async function openAnyBytesDialog(): Promise<{ name: string; bytes: Uint8Array } | null> {
  if (desktop) {
    const path = await pickPath(/Windows/i.test(navigator.userAgent) ? [{ name: 'All files', extensions: ['*'] }] : []);
    if (!path) return null;
    return { name: baseName(path), bytes: new Uint8Array(await invoke<ArrayBuffer>('read_binary_file', { path })) };
  }
  if (pw.showOpenFilePicker) {
    try {
      const [handle] = await pw.showOpenFilePicker({});
      const file = await handle.getFile();
      return { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
    } catch (e) {
      if (isAbort(e)) return null;
      throw e;
    }
  }
  const file = await uploadBox([]);
  return file ? { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) } : null;
}

/** The extension of a file name, in lower case ("" if none). */
export function extensionOf(name: string): string {
  const m = /\.([^.\\/]+)$/.exec(name);
  return m ? m[1].toLowerCase() : '';
}

/**
 * Ask for a file and read its bytes. `extensions` lists what may be picked (the first group
 * named `label` holds them all, for "any file this can open"). Null when the user cancels.
 * One of more than `most` bytes is not read: `tooLarge` says so.
 */
export async function openBytesDialog(label: string, types: FileType[], extra: string[] = [], pathOnly: readonly string[] = [], most = Infinity): Promise<{ name: string; bytes: Uint8Array; ref: FileRef; stamp?: FileStamp | null; tooLarge?: true } | null> {
  const exts = [...new Set([...types.map((t) => t.extension), ...extra])];
  if (desktop) {
    const path = await pickPath([{ name: label, extensions: exts }, ...types.map((t) => ({ name: t.description, extensions: [t.extension] }))]);
    if (!path) return null;
    if (most < Infinity && ((await stampOf({ kind: 'path', path }))?.size ?? 0) > most) return { name: baseName(path), bytes: new Uint8Array(0), ref: { kind: 'path', path }, tooLarge: true };
    return readOpenedPath(path, pathOnly);
  }
  if (pw.showOpenFilePicker) {
    try {
      const accept: Record<string, string[]> = { 'application/octet-stream': exts.map((e) => '.' + e) };
      const [handle] = await pw.showOpenFilePicker({ types: [{ description: label, accept }] });
      const file = await handle.getFile();
      if (file.size > most) return { name: file.name, bytes: new Uint8Array(0), ref: { kind: 'handle', handle }, tooLarge: true };
      // (the stamp of the same snapshot of the file as the bytes)
      return { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()), ref: { kind: 'handle', handle }, stamp: { modified: file.lastModified, size: file.size } };
    } catch (e) {
      if (isAbort(e)) return null;
      throw e;
    }
  }
  const file = await uploadBox(exts.map((e) => ({ description: e, extension: e, mime: '' })));
  if (file && file.size > most) return { name: file.name, bytes: new Uint8Array(0), ref: { kind: 'none' }, tooLarge: true };
  return file ? { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()), ref: { kind: 'none' } } : null;
}

/**
 * A file to open from where it is on disk (the desktop app: picked in File ▸ Open, or dropped on the
 * window), with that place as its ref so Save writes back to it. Files with an extension in
 * `pathOnly` are opened by where they are and not read here (an SI project file, which can be large).
 */
export async function readOpenedPath(path: string, pathOnly: readonly string[] = []): Promise<{ name: string; bytes: Uint8Array; ref: FileRef; stamp?: FileStamp | null }> {
  if (pathOnly.includes(extensionOf(path))) return { name: baseName(path), bytes: new Uint8Array(0), ref: { kind: 'path', path } };
  // stamped before it is read: a file another program writes just after the read then has a newer
  // stamp than this, so the next save asks instead of writing over that change
  const stamp = await stampOf({ kind: 'path', path });
  const buf = await invoke<ArrayBuffer>('read_binary_file', { path });
  return { name: baseName(path), bytes: new Uint8Array(buf), ref: { kind: 'path', path }, stamp };
}

/**
 * Ask for several files of these extensions and read their bytes (File > Export > Batch Convert).
 * Empty when the user cancels.
 */
/** Several files the user picks; on the desktop each also says where it is (`path`). */
export async function openManyBytesDialog(label: string, exts: string[]): Promise<{ name: string; bytes: Uint8Array; path?: string }[]> {
  if (desktop) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    // (no extensions: any file)
    const got = await open({ multiple: true, directory: false, ...(exts.length ? { filters: [{ name: label, extensions: exts }] } : {}) });
    const paths = Array.isArray(got) ? got : typeof got === 'string' ? [got] : [];
    const out: { name: string; bytes: Uint8Array; path?: string }[] = [];
    for (const path of paths) out.push({ name: baseName(path), path, bytes: new Uint8Array(await invoke<ArrayBuffer>('read_binary_file', { path })) });
    return out;
  }
  let files: File[];
  if (pw.showOpenFilePicker) {
    try {
      const handles = await pw.showOpenFilePicker({ multiple: true, ...(exts.length ? { types: [{ description: label, accept: { 'application/octet-stream': exts.map((e) => '.' + e) } }] } : {}) });
      files = await Promise.all(handles.map((h) => h.getFile()));
    } catch (e) {
      if (isAbort(e)) return [];
      throw e;
    }
  } else {
    files = await new Promise<File[]>((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = true;
      input.accept = exts.map((e) => '.' + e).join(',');
      input.addEventListener('change', () => resolve([...(input.files ?? [])]));
      input.addEventListener('cancel', () => resolve([]));
      input.click();
    });
  }
  return Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
}

function uploadBox(types: FileType[]): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = types.map((t) => '.' + t.extension).join(',');
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null));
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

/** A path from a Save dialog, with the first type's extension added unless it ends in one of the types offered. */
export function savedPath(path: string, types: { extension: string }[]): string {
  const name = baseName(path).toLowerCase();
  return types.some((t) => name.endsWith('.' + t.extension.toLowerCase())) ? path : path + '.' + types[0].extension;
}

/** Whether the app runs in a browser, whose Save window empties the file chosen at once (Chrome and Edge) or isn't there: the name offered is downloaded (Firefox and Safari). */
export function savesInBrowser(): boolean {
  return !desktop;
}

/**
 * Ask where to save, offering one or more file types (the first is the default). The type
 * chosen is the extension of the name returned. Null when the user cancels. In browsers
 * without a save dialog the answer is a download with the suggested name.
 */
export async function saveFileDialog(suggestedName: string, type: FileType | FileType[]): Promise<{ name: string; ref: FileRef } | null> {
  // (a name made from a long title is cut to what a disk can hold, its extension kept: the system's window refuses a longer one, or cuts the extension off)
  const fits = newFilename(suggestedName);
  suggestedName = fits.stem + fits.ext;
  const types = Array.isArray(type) ? type : [type];
  if (desktop) {
    const { save, ask } = await import('@tauri-apps/plugin-dialog');
    let start = suggestedName;
    for (;;) {
      const path = await save({ defaultPath: start, filters: types.map((t) => ({ name: t.description, extensions: [t.extension] })) });
      if (!path) return null;
      // some systems leave off the extension when the user types a bare name (a dot inside the
      // name, "Compound 1.5", is not an extension: only the offered types' are; review F575)
      const full = savedPath(path, types);
      // the window asked about the name typed, not the one with the extension added: a file of
      // that name is asked about here, as the window would have (No asks for a name again). The
      // system's own question: window.confirm does not wait for an answer in the desktop app
      // (a drive that doesn't answer can't tell whether one is there: nothing is saved there, and a name is asked for again)
      const there = full === path ? null : await inTime(stampOf({ kind: 'path', path: full }), ANSWER_MS, '').catch(() => 'silent' as const);
      if (there === 'silent') { await showError(`${baseName(full)} was not saved: the drive it is on isn’t answering. Choose another place, or try again.`); start = baseName(full); continue; }
      if (there
        && !(await ask(`${baseName(full)} already exists. Do you want to replace it?`, { title: 'Confirm Save As', kind: 'warning', okLabel: 'Yes', cancelLabel: 'No' }))) { start = full; continue; }
      return { name: baseName(full), ref: { kind: 'path', path: full } };
    }
  }
  if (pw.showSaveFilePicker) {
    try {
      const handle = await pw.showSaveFilePicker({ suggestedName, types: types.map((t) => ({ description: t.description, accept: { [t.mime]: ['.' + t.extension] } })) });
      return { name: handle.name, ref: { kind: 'handle', handle } };
    } catch (e) {
      if (isAbort(e)) return null;
      throw e;
    }
  }
  return { name: suggestedName, ref: { kind: 'none' } };
}

/**
 * Write text or bytes to a file chosen earlier (or download it when the browser cannot write files).
 * `own`: the app named the file itself (in a folder chosen, or one of its own), so it is written in its own place. `createNew`: only as a new file.
 */
export async function writeFile(ref: FileRef, name: string, data: string | Uint8Array, type: FileType, o: { own?: boolean; createNew?: boolean } = {}): Promise<void> {
  // (text goes to the desktop app as JSON, which can't carry half a surrogate pair)
  if (typeof data === 'string') data = wellFormed(data);
  if (ref.kind === 'path') {
    // (createNew: only as a new file, the file system's own test; fails with FILE_THERE_ALREADY when one is there)
    if (typeof data === 'string') await invoke('write_text_file', { path: ref.path, contents: data, chosen: !o.own, ...(o.createNew ? { createNew: true } : {}) });
    else await invoke('write_binary_file', rawBytes(data), { headers: { path: encodeURIComponent(ref.path), ...(o.own ? {} : { chosen: '1' }), ...(o.createNew ? { 'create-new': '1' } : {}) } });
  } else if (ref.kind === 'embedded') {
    if (!embeddedWriter) throw new Error('drawings in other programs can only be edited in the Windows app');
    await embeddedWriter(ref, typeof data === 'string' ? data : new TextDecoder().decode(data));
  } else if (ref.kind === 'handle') {
    const w = await ref.handle.createWritable();
    await w.write(data);
    await w.close();
  } else {
    const url = URL.createObjectURL(new Blob([data as BlobPart], { type: type.mime }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
}

/** What the desktop app's create-new save says when a file of that name is there already (src-tauri/src/lib.rs FILE_THERE_ALREADY). */
export const FILE_THERE_ALREADY = 'A file of that name is there already: ';

/** Whether a save with createNew failed only because a file of that name is there already. */
export function fileThereAlready(e: unknown): boolean {
  return String(e instanceof Error ? e.message : e).startsWith(FILE_THERE_ALREADY);
}

/** The most a lock or owner file holds: another file of that name isn't read whole. */
export const LOCK_FILE_MOST = 16_384;

/** Read a file by its path (desktop app only). `max`: only so many bytes from its start. */
export async function readPath(path: string, max?: number): Promise<Uint8Array> {
  return new Uint8Array(await invoke<ArrayBuffer>('read_binary_file', max === undefined ? { path } : { path, max }));
}

/**
 * Whether the file at `path` is really not there any more (desktop app): false when it is there,
 * even as something that can't be opened (a folder, a pipe), and when where it was can't be looked
 * at just now (a network share gone, no permission), so nothing is forgotten for that.
 */
export async function fileMissing(path: string): Promise<boolean> {
  try { return !(await invoke<boolean>('path_found', { path })); } catch { return false; }
}

/** When a file was last changed, and its size (null when it isn't there or can't be checked). */
export async function stampOf(ref: FileRef): Promise<FileStamp | null> {
  try {
    if (ref.kind === 'path') return (await invoke<FileStamp | null>('file_stamp', { path: ref.path })) ?? null;
    if (ref.kind === 'handle') {
      const f = await ref.handle.getFile();
      return { modified: f.lastModified, size: f.size };
    }
  } catch { /* gone, or no way to tell */ }
  return null;
}

/** How long the desktop app has to say where a file really is. */
const REAL_PATH_MS = 3000;

/** The desktop app: where a file really is, its links and those of its folders followed. Null when it isn't there, or that can't be told (soon enough). */
export async function realPath(path: string): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((r) => { timer = setTimeout(() => r(null), REAL_PATH_MS); });
  const asked = Promise.resolve().then(() => invoke<string | null>('file_real_path', { path })).then((p) => (typeof p === 'string' ? p : null), () => null);
  try { return await Promise.race([asked, late]); } finally { clearTimeout(timer); }
}

/**
 * A file read with `read` (a dropped file's own reader, say), with its stamp taken first when it
 * has a place on disk (`path`): a file another program writes just after the read then has a newer
 * stamp than this, so the next save asks instead of writing over that change. A stamp that can't
 * be taken is null (the file is then not checked at a save), never one taken after the read.
 */
export async function readStamped(path: string | undefined, read: () => Promise<Uint8Array>): Promise<{ bytes: Uint8Array; stamp?: FileStamp | null }> {
  const stamp = path ? await stampOf({ kind: 'path', path }) : undefined;
  const bytes = await read();
  return stamp === undefined ? { bytes } : { bytes, stamp };
}

/** What a file holds on disk now (null when it can't be read). */
export async function readRef(ref: FileRef): Promise<Uint8Array | null> {
  try {
    if (ref.kind === 'path') return await readPath(ref.path);
    if (ref.kind === 'handle') return new Uint8Array(await (await ref.handle.getFile()).arrayBuffer());
  } catch { /* gone */ }
  return null;
}

/**
 * Whether a file is there already (desktop app only). A place that can't be looked at (a network
 * share gone, a folder it may not read) rejects rather than answering "not there", so a name is
 * never taken as free to write over when it couldn't be checked.
 */
export async function pathExists(path: string): Promise<boolean> {
  return invoke<boolean>('path_found', { path });
}

/** Whether a file is there: true or false when it could be looked at, null when it couldn't (desktop app only). */
export async function pathFound(path: string): Promise<boolean | null> {
  try { return await invoke<boolean>('path_found', { path }); } catch { return null; }
}

/** Can Save write back to this file without asking? */
export function canSaveInPlace(ref: FileRef): boolean {
  return ref.kind !== 'none';
}

import { holdSaveQuestion } from './save-question';
export { saveQuestionOpen, holdSaveQuestion } from './save-question';

/** Before closing or replacing a drawing with unsaved changes: save them, throw them away, or stop. */
export async function askSaveChanges(name: string): Promise<'save' | 'discard' | 'cancel'> {
  const release = holdSaveQuestion();
  try {
    if (desktop) {
      const { message } = await import('@tauri-apps/plugin-dialog');
      const r = await message(`Save changes to ${name} before closing it?`, {
        title: 'Chemweave',
        kind: 'warning',
        buttons: { yes: 'Save', no: "Don't Save", cancel: 'Cancel' },
      });
      return r === 'Save' || r === 'Yes' ? 'save' : r === "Don't Save" || r === 'No' ? 'discard' : 'cancel';
    }
    return window.confirm(`${name} has unsaved changes. Close it without saving?`) ? 'discard' : 'cancel';
  } finally {
    release();
  }
}

/**
 * Show something the person must read in the system's style: a message box, not a flash, so it is
 * not hidden behind the window they are working in (the References window, when the library moves).
 */
export async function showNote(message: string): Promise<void> {
  if (desktop) {
    const { message: show } = await import('@tauri-apps/plugin-dialog');
    await show(message, { title: 'Chemweave', kind: 'info' });
  } else window.alert(message);
}

/** Show an error in the system's style. */
export async function showError(message: string): Promise<void> {
  if (desktop) {
    const { message: show } = await import('@tauri-apps/plugin-dialog');
    await show(message, { title: 'Chemweave', kind: 'error' });
  } else window.alert(message);
}
