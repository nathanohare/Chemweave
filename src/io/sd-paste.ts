// Pasting an SD file's text: every record, not only the first (as File ▸ Open reads them all).

import { bracketReach } from '../objects';
import { usedStereoGroups, type Doc } from '../model';
import { addMolfile, readMolfile } from './chem-formats';
import { maxOf, minOf, pushAll } from './min-max';
import { sdRecords } from './molfile-3d';
import { moveStructure } from '../chem/move-structure';

/** At most this many structures are pasted from one SD text, side by side (File ▸ Open takes any number). */
export const MAX_PASTED_RECORDS = 100;

/**
 * The structures of pasted text: an SD file's records that can be read as molfiles (in order, at
 * most MAX_PASTED_RECORDS), or the text itself. `skipped`: records that can't be read or hold no
 * atoms; `more`: readable records past the limit.
 */
export function pastedRecords(text: string): { records: string[]; skipped: number; more: number } {
  if (!/^\$\$\$\$/m.test(text)) return { records: [text], skipped: 0, more: 0 };
  const all = sdRecords(text).filter((r) => r.trim());
  const good: string[] = [];
  let skipped = 0, more = 0;
  for (const r of all) {
    let ok = false;
    try { ok = /^M {2}END/m.test(r) && !!readMolfile(r)?.atoms.length; } catch { ok = false; }
    if (!ok) skipped++;
    else if (good.length < MAX_PASTED_RECORDS) good.push(r);
    else more++;
  }
  // (nothing readable: the text as it is, so the person hears why it can't be read)
  return good.length ? { records: good, skipped, more } : { records: [text], skipped: 0, more: 0 };
}

/** What is said after pasting an SD text's records, when some were left out. */
export function pastedRecordsNote(got: { records: string[]; skipped: number; more: number }): string | null {
  const parts: string[] = [];
  if (got.more) parts.push(`only the first ${got.records.length} of ${got.records.length + got.more} structures were pasted (open the SD file with File ▸ Open to get them all)`);
  if (got.skipped) parts.push(`${got.skipped} record${got.skipped === 1 ? '' : 's'} could not be read as a structure`);
  if (!parts.length) return null;
  const s = parts.join('; ');
  return s[0].toUpperCase() + s.slice(1) + '.';
}

/**
 * Adds each molfile to the drawing, left to right in a row centred on (cx, cy), two bond lengths
 * apart. The ids of every atom added, in order. Several molfiles always get stereo group numbers
 * of their own (two records' &1 are two groups, not one), so `keepGroups` counts for one only.
 * The repeat brackets drawn go into `opts.shapes`, each record's moved with its atoms (a repeat group
 * is the atoms its brackets enclose).
 */
export function addMolfileRow(doc: Doc, molblocks: string[], cx: number, cy: number, opts: Parameters<typeof addMolfile>[4] = {}): number[] {
  const gap = 2 * doc.style.bondLength;
  const all: number[] = [];
  const parts: { ids: number[]; brackets: number[]; x1: number; x2: number }[] = [];
  // (the drawing's AND and OR numbers read once, and kept up to date as each record is added, not read again for each)
  const each = molblocks.length > 1 ? { ...opts, keepGroups: false, usedGroups: usedStereoGroups(doc) } : opts;
  for (const mb of molblocks) {
    const brackets: number[] = [];
    const ids = addMolfile(doc, mb, cx, cy, { ...each, shapes: brackets });
    // (its repeat brackets too, which stand out past its atoms)
    const xs = ids.map((id) => doc.atoms.get(id)!.x);
    for (const id of brackets) { const s = doc.shapes.get(id)!; const out = bracketReach(s); xs.push(Math.min(s.x1, s.x2) - out, Math.max(s.x1, s.x2) + out); }
    parts.push({ ids, brackets, x1: xs.length ? minOf(xs) : cx, x2: xs.length ? maxOf(xs) : cx });
  }
  const width = parts.reduce((w, p) => w + (p.x2 - p.x1), 0) + gap * Math.max(0, parts.length - 1);
  let left = cx - width / 2;
  for (const p of parts) {
    // (every record was put down at the same place, one over the other, so which brackets are whose is
    // known only from the reading)
    if (parts.length > 1) moveStructure(doc, p.ids, p.brackets, { x: left - p.x1, y: 0 });
    left += p.x2 - p.x1 + gap;
    pushAll(all, p.ids);
    if (opts.shapes) pushAll(opts.shapes, p.brackets);
  }
  return all;
}
