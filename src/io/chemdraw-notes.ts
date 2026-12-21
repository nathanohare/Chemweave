import { MOST_UNPACKED_IN_ALL } from './inflate-capped';

/** What reading a ChemDraw drawing counted or named that its notes tell of (ReadStats.told). */
export interface ReadFacts {
  /** Variable attachments shown at the middle of their atoms, away from where the file has them. */
  movedVariable?: number;
  /** Pictures not unpacked, past the most a file's pictures may unpack to together. */
  overPictures?: number;
  /** Bonds of an order there is no bond for here (2.5 to 6). */
  highOrders?: number;
  /** Element lists kept as a label, and those with no label, read as a plain atom. */
  elementLists?: number;
  unlabelledLists?: number;
  /** Abbreviations whose group has stereochemistry: kept with the label, and not kept. */
  stereoNicknames?: string[];
  lostStereoNicknames?: string[];
  /** Abbreviations the file uses for another group than the person's own. */
  keptNicknames?: string[];
}

/** Two drawings' facts together: counts added up, each abbreviation named once. */
export function joinFacts(a: ReadFacts, b: ReadFacts): ReadFacts {
  const out: ReadFacts = {};
  for (const k of ['movedVariable', 'overPictures', 'highOrders', 'elementLists', 'unlabelledLists'] as const) {
    const n = (a[k] ?? 0) + (b[k] ?? 0);
    if (n) out[k] = n;
  }
  for (const k of ['stereoNicknames', 'lostStereoNicknames', 'keptNicknames'] as const) {
    const names = [...new Set([...(a[k] ?? []), ...(b[k] ?? [])])];
    if (names.length) out[k] = names;
  }
  return out;
}

/**
 * The facts in words, a note each: of a ChemDraw file opened here ('file'), or of the ChemDraw
 * objects in an Office file or a copy from one ('objects'), where "this file" would be the deck or
 * the document.
 */
export function factNotes(f: ReadFacts, of: 'file' | 'objects' = 'file'): string[] {
  const out: string[] = [];
  const file = of === 'file';
  const at = (n: number) => (file ? 'in this file' : n === 1 ? 'in a ChemDraw object' : 'in the ChemDraw objects');
  const its = (n: number) => (file ? 'the file' : n === 1 ? 'its ChemDraw object' : 'their ChemDraw objects');
  const v = f.movedVariable ?? 0, p = f.overPictures ?? 0, h = f.highOrders ?? 0, e = f.elementLists ?? 0, u = f.unlabelledLists ?? 0;
  if (v) out.push(`${v === 1 ? 'A variable attachment' : `${v} variable attachments`}${file ? '' : ` ${at(v)}`} ${v === 1 ? 'is' : 'are'} shown at the middle of ${v === 1 ? 'its atoms' : 'their atoms'}, which is where this program keeps ${v === 1 ? 'it' : 'them'}; ${file ? 'the file' : 'ChemDraw'} has ${v === 1 ? 'it' : 'them'} somewhere else.`);
  if (p) out.push(`${p === 1 ? 'A picture' : `${p} pictures`} ${at(p)} ${p === 1 ? 'was' : 'were'} not unpacked: ${file ? "the file's" : p === 1 ? "the object's" : "an object's"} pictures together unpack to more than ${MOST_UNPACKED_IN_ALL / 1024 / 1024} MB. A smaller copy is shown where ${file ? 'the file' : 'the object'} has one.`);
  if (h) out.push(`${h === 1 ? 'A bond' : `${h} bonds`} ${at(h)} ${h === 1 ? 'has an order' : 'have orders'} Chemweave has no bond for (2.5 to 6): ${h === 1 ? 'it is' : 'they are'} shown as the nearest order it has, and saved back as ${its(h)} had ${h === 1 ? 'it' : 'them'} while unchanged.`);
  if (e) out.push(`${e === 1 ? 'An element list' : `${e} element lists`} ${at(e)} ${e === 1 ? 'is' : 'are'} kept as ${e === 1 ? 'a plain label' : 'plain labels'} (a drawing has no list of elements for an atom).`);
  if (u) out.push(`${u === 1 ? 'An element list' : `${u} element lists`} ${at(u)} ${u === 1 ? 'has no label and is' : 'have no labels and are'} read as ${u === 1 ? 'a plain atom' : 'plain atoms'} (a drawing has no list of elements for an atom).`);
  for (const k of f.stereoNicknames ?? []) out.push(`The abbreviation “${k}” ${at(1)} has stereochemistry in its group. Expand Label draws it out with its R/S and E/Z. While it stays a label, CDXML files keep it, but other saved and exported files (MOL, SDF, SMILES and the like), copied SMILES and the chemistry checks leave it out.`);
  for (const k of f.lostStereoNicknames ?? []) out.push(`The abbreviation “${k}” ${at(1)} has stereochemistry in its group, which isn't kept: it is read without its R/S or E/Z. Draw the group out to show its stereochemistry.`);
  for (const k of f.keptNicknames ?? []) {
    out.push(file
      ? `This file uses “${k}” for a different group from your abbreviation “${k}”. The file's labels keep the file's group; “${k}” typed as a label is still yours.`
      : `A ChemDraw object uses “${k}” for a different group from your abbreviation “${k}”. Its labels keep its group; “${k}” typed as a label is still yours.`);
  }
  return out;
}
