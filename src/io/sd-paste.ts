// Pasting an SD file's text: every record, not only the first (as File ▸ Open reads them all).

import type { Doc } from '../model';
import { addMolfile } from './chem-formats';
import { sdRecords } from './molfile-3d';

/** The structures of pasted text: an SD file's records that hold a molfile, or the text itself. */
export function pastedRecords(text: string): string[] {
  if (!/^\$\$\$\$/m.test(text)) return [text];
  const recs = sdRecords(text).filter((r) => /^M {2}END/m.test(r));
  return recs.length ? recs : [text];
}

/**
 * Adds each molfile to the drawing, left to right in a row centred on (cx, cy), two bond lengths
 * apart. The ids of every atom added, in order.
 */
export function addMolfileRow(doc: Doc, molblocks: string[], cx: number, cy: number, opts: Parameters<typeof addMolfile>[4] = {}): number[] {
  const gap = 2 * doc.style.bondLength;
  const all: number[] = [];
  const parts: { ids: number[]; x1: number; x2: number }[] = [];
  for (const mb of molblocks) {
    const ids = addMolfile(doc, mb, cx, cy, opts);
    const xs = ids.map((id) => doc.atoms.get(id)!.x);
    parts.push({ ids, x1: xs.length ? Math.min(...xs) : cx, x2: xs.length ? Math.max(...xs) : cx });
  }
  const width = parts.reduce((w, p) => w + (p.x2 - p.x1), 0) + gap * Math.max(0, parts.length - 1);
  let left = cx - width / 2;
  for (const p of parts) {
    if (parts.length > 1) doc.moveAtoms(p.ids, left - p.x1, 0);
    left += p.x2 - p.x1 + gap;
    all.push(...p.ids);
  }
  return all;
}
