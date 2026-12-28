// Cut copies first and deletes after the copy is made. Three things can make deleting wrong: there
// was nothing the clipboard could take (only ChemDraw pictures that can't be shown here), the
// clipboard didn't take the copy (a browser that refuses it keeps what it had before), or what was
// cut changed while the copy was being made (the clipboard then holds the older objects, and the
// change would be lost with them).

import type { Doc } from '../model';
import type { Selection } from './editor';
import { copiedIds } from '../io/extract-drawing';
import { attachedAtoms } from './attached';

/** Strings longer than this (a picture's data URL) are compared as they are, not written out. */
const LONG = 1024;

/**
 * What is in the objects being cut, to tell whether any of them changed (moved, relabeled,
 * restyled, deleted): everything the copy takes (copiedIds: what a frame holds, a selected bond's
 * atoms). A long string such as a picture's data is kept aside in `long` and compared as the same
 * string, so a big picture isn't written out twice.
 */
export function cutContents(doc: Doc, took: Selection): { text: string; long: string[] } {
  const ids = copiedIds(doc, took);
  const long: string[] = [];
  const of = <T>(set: Set<number>, m: Map<number, T>) => [...set].sort((x, y) => x - y).map((id) => [id, m.get(id) ?? null]);
  // (and which text is tied to its structures: a caption linked meanwhile would go with them, uncopied)
  // (with the atoms each is linked to: with the last of the others gone, it goes with those cut; and so does a chiral flag)
  const held = (at: number) => [...doc.fragmentOf(at)].filter((id) => !ids.atoms.has(id)).sort((x, y) => x - y);
  const tied = [
    ...[...doc.captions.values()].filter((c) => !ids.captions.has(c.id) && c.attach?.atoms.some((id) => ids.atoms.has(id))).map((c) => [c.id, [...attachedAtoms(doc, c.attach!)].sort((x, y) => x - y)]),
    ...[...doc.shapes.values()].filter((s) => !ids.shapes.has(s.id) && s.pin?.on === 'atom' && ids.atoms.has(s.pin.ref[0])).map((s) => [s.id, held(s.pin!.ref[0])]),
  ];
  const text = JSON.stringify([tied, of(ids.atoms, doc.atoms), of(ids.bonds, doc.bonds), of(ids.captions, doc.captions), of(ids.arrows, doc.arrows), of(ids.shapes, doc.shapes)],
    (_k, v: unknown) => (typeof v === 'string' && v.length > LONG ? `\u0000${long.push(v) - 1}:${v.length}` : v));
  return { text, long };
}

/** Whether two cutContents are the same. */
export function sameContents(a: { text: string; long: string[] }, b: { text: string; long: string[] }): boolean {
  return a.text === b.text && a.long.length === b.long.length && a.long.every((s, i) => s === b.long[i]);
}

/** Why Cut left the objects in place, or null when it may delete them. */
export type CutKept = 'nothing' | 'not-on-clipboard' | 'changed' | null;

/** The message for a Cut that copied but deleted nothing ('nothing' says the copy's own message). */
export const CUT_KEPT_TEXT: Record<Exclude<CutKept, null | 'nothing'>, string> = {
  'not-on-clipboard': 'Not cut: this browser would not put the drawing on the clipboard, so it was left in place. Paste in this window still gives the drawing.',
  changed: 'Not cut: the selection changed while it was being copied, so it was left in place. Cut again to cut it as it is now.',
};

/**
 * Copy what is being cut with `copy`, then say whether it may be deleted: only when there was
 * something to copy, the clipboard took it, and none of the objects changed while the copy was made.
 */
export async function copyForCut(doc: Doc, took: Selection, copy: () => Promise<{ message: string; onClipboard: boolean; nothing?: boolean }>): Promise<{ message: string; kept: CutKept }> {
  const before = cutContents(doc, took);
  const got = await copy();
  if (got.nothing) return { message: got.message, kept: 'nothing' };
  if (!got.onClipboard) return { message: got.message, kept: 'not-on-clipboard' };
  if (!sameContents(cutContents(doc, took), before)) return { message: got.message, kept: 'changed' };
  return { message: got.message, kept: null };
}
