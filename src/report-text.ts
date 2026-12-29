// What a problem report says of errors: other people read it, and an error's message can repeat what
// a person typed or opened. The names of files and folders, text in quotation marks and anything
// written like a structure are taken out here. The log on the person's own computer keeps them
// (src/diagnostics.ts), without their user name.

import { notAfter } from './regex-behind';

/** The files people open and save. (The program's own, .js and .ts, stay: they say where an error was.) */
const EXT = 'cdxml?|cdx|chemsi|chemws|docx?|docm|dotx|pptx?|pptm|potx|xlsx?|xlsm|xltx|csv|tsv|odt|ods|odp|rtf|txt|md|pdf|png|jpe?g|gif|svg|emf|wmf|eps|tiff?|bmp|webp|mol|mol2|sdf|sd|rxn|rdf|cml|smi|smiles|cif|pdb|xyz|json|zip|bib|ris|log|out|gjf|com|inp|mnova|jdx|dx|fid|mp4|webm|mp3|wav';
/** The rest of a path up to a file's ending it knows, and a folder's up to the next space. */
const TO_FILE = `[^"<>|\\r\\n]{0,400}?\\.(${EXT})(?![\\w.])`, TO_SPACE = '[^\\s"<>|:,;]*';
/** Paths from a drive, a home folder or a network share, and the root, each to one of those ends. */
const paths = (rest: string): RegExp[] => [
  notAfter(new RegExp(`[A-Za-z]:[\\\\/]${rest}`, 'gi'), /[A-Za-z]/),
  new RegExp(`(?:~[\\\\/]|\\\\\\\\)${rest}`, 'gi'),
  notAfter(new RegExp(`/(?=\\w)${rest}`, 'gi'), /[\w:/.~\])]/),
];
const FILES = paths(TO_FILE), FOLDERS = paths(TO_SPACE);
/** A name with spaces in it starts somewhere after what was being done to it. */
const NAMED = new RegExp(`\\b(read|reading|open|opening|opened|save|saving|saved|write|writing|written|load|loading|loaded|find|file|delete|parse|parsing|import|importing|export|exporting|copy|keep|show|of|in|to|from|for)\\s+(?!\\[)[^"\\r\\n:]{1,200}?\\.(${EXT})(?![\\w.])`, 'gi');
const NAME = new RegExp(`[^\\s\\\\/:"<>|()[\\]]+\\.(${EXT})(?![\\w.])`, 'gi');
/** Atoms, bonds, rings and brackets with nothing between them. */
const SMILES = notAfter(/(?:Cl|Br|Si|[BCNOPSFIbcnops]|\[[^\][\s]{1,12}\]|[-=#@+/\\()%.>\d*])+(?![\w\]])/g, /[\w[]/);
/** Text in straight single quotes (an apostrophe inside a word is not one). */
const QUOTED = notAfter(/'([^']*)'(?![\p{L}\p{N}])/gu, /[\p{L}\p{N}]/u);

/** Whether text made of SMILES characters is a structure and not a word, a number or a date. */
function isStructure(m: string): boolean {
  const atoms = (m.match(/Cl|Br|Si|[BCNOPSFIbcnops]/g) ?? []).length;
  return atoms >= 3 && (/[=#()[\]@\d]/.test(m) || /^[BCNOPSFI]+$/.test(m));
}

/** A line of a stack trace: only places in the program. */
const isPlace = (line: string): boolean => /^\s*at .*:\d+:\d+\)?$/.test(line) || /^\s*[\w$.<>/]*@\S+:\d+:\d+$/.test(line);

/** Text of the log as a report may carry it. */
export function forReport(s: string): string {
  return s.split('\n').map((line) => {
    if (isPlace(line)) return line;
    let t = line
      .replace(/InChI(?:Key)?=\S+/g, '[structure]')
      // (JSON's own names stay: {"code": 3})
      .replace(/“[^”]*”|‘[^’]*’|"[^"]*"(?!\s*:)/g, '[text]')
      // (and a name in the program's code: Cannot read properties of null (reading 'length'))
      .replace(QUOTED, (m: string, q: string) => (/^[a-z_$][\w$]*$/.test(q) ? m : '[text]'));
    for (const re of FILES) t = t.replace(re, '[file].$1');
    for (const re of FOLDERS) t = t.replace(re, '[folder]');
    return t
      .replace(NAMED, '$1 [file].$2')
      .replace(NAME, (m: string, ext: string) => (m.startsWith('[') ? m : `[file].${ext}`))
      .replace(SMILES, (m: string) => (isStructure(m) ? '[structure]' : m));
  }).join('\n');
}

/**
 * A command's id with nothing of the person's in it: what follows a ":" (a label, a style's name)
 * and the ids of their own toolboxes are left off.
 */
export function commandWord(id: string): string {
  const word = id.replace(/:[\s\S]*$/, '').replace(/^toolbox-own-[\s\S]*$/, 'toolbox-own');
  return /^[a-z][a-z0-9-]{0,59}$/.test(word) ? word : 'other';
}
