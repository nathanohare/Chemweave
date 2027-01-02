import { FAR_NOTE } from './far-places';
import { MOST_UNPACKED_IN_ALL } from './inflate-capped';

/** What reading a ChemDraw drawing counted or named that its notes tell of (ReadStats.told). */
export interface ReadFacts {
  /** Variable attachments shown at the middle of their atoms, away from where the file has them. */
  movedVariable?: number;
  /** Places farther from the page than is read (far-places.ts), brought closer. */
  farPlaces?: number;
  /** Pictures not unpacked, past the most a file's pictures may unpack to together. */
  overPictures?: number;
  /** Bonds of an order there is no bond for here (2.5 to 6). */
  highOrders?: number;
  /** Element lists kept as a label, and those with no label, read as a plain atom. */
  elementLists?: number;
  unlabelledLists?: number;
  /** Repeat units joined head-to-head or either way around, which a drawing's brackets don't say. */
  otherJoins?: number;
  /** Abbreviations whose group has stereochemistry: kept with the label, and not kept. */
  stereoNicknames?: string[];
  lostStereoNicknames?: string[];
  /** Abbreviations the file uses for another group than the person's own. */
  keptNicknames?: string[];
  /** Labels read the other way round from how earlier versions of this program opened them, and those whose atoms in the file fit neither way. */
  turnedNow?: string[];
  unsureLabels?: string[];
}

/** Two drawings' facts together: counts added up, each abbreviation named once. */
export function joinFacts(a: ReadFacts, b: ReadFacts): ReadFacts {
  const out: ReadFacts = {};
  for (const k of ['movedVariable', 'farPlaces', 'overPictures', 'highOrders', 'elementLists', 'unlabelledLists', 'otherJoins'] as const) {
    const n = (a[k] ?? 0) + (b[k] ?? 0);
    if (n) out[k] = n;
  }
  for (const k of ['stereoNicknames', 'lostStereoNicknames', 'keptNicknames', 'turnedNow', 'unsureLabels'] as const) {
    const names = [...new Set([...(a[k] ?? []), ...(b[k] ?? [])])];
    if (names.length) out[k] = names;
  }
  return out;
}

/** How many ChemDraw objects each counted fact came from. */
export type FactObjects = Partial<Record<keyof ReadFacts, number>>;

/**
 * The facts in words, a note each: of a ChemDraw file opened here ('file'), or of the ChemDraw
 * objects in an Office file or a copy from one ('objects'), where "this file" would be the deck or
 * the document, or in a Supporting Information imported ('si'), which keeps a structure as a
 * molfile. `from`: how many objects each fact came from (as many as there are of it, when not given).
 */
export function factNotes(f: ReadFacts, of: 'file' | 'objects' | 'si' = 'file', from: FactObjects = {}): string[] {
  const out: string[] = [];
  const file = of === 'file';
  const one = (k: keyof ReadFacts) => (from[k] ?? f[k] ?? 0) === 1;
  const at = (k: keyof ReadFacts) => (file ? 'in this file' : one(k) ? 'in a ChemDraw object' : 'in the ChemDraw objects');
  const v = f.movedVariable ?? 0, p = f.overPictures ?? 0, h = f.highOrders ?? 0, e = f.elementLists ?? 0, u = f.unlabelledLists ?? 0, j = f.otherJoins ?? 0;
  if (v) out.push(`${v === 1 ? 'A variable attachment' : `${v} variable attachments`}${file ? '' : ` ${at('movedVariable')}`} ${v === 1 ? 'is' : 'are'} shown at the middle of ${v === 1 ? 'its atoms' : 'their atoms'}, which is where Chemweave keeps ${v === 1 ? 'it' : 'them'}; ${file ? 'the file' : 'ChemDraw'} has ${v === 1 ? 'it' : 'them'} somewhere else.`);
  if (f.farPlaces) out.push(`Something ${at('farPlaces')} was ${FAR_NOTE}.`);
  if (p) out.push(`${p === 1 ? 'A picture' : `${p} pictures`} ${at('overPictures')} ${p === 1 ? 'was' : 'were'} not unpacked: ${file ? "the file's" : one('overPictures') ? "the object's" : "an object's"} pictures together unpack to more than ${MOST_UNPACKED_IN_ALL / 1024 / 1024} MB. A smaller copy is shown where ${file ? 'the file' : 'the object'} has one.`);
  if (h && of === 'si') out.push(`${h === 1 ? 'A bond' : `${h} bonds`} ${at('highOrders')} ${h === 1 ? 'has an order' : 'have orders'} an imported structure can't keep (2.5 to 6): ${h === 1 ? 'it comes in as a single, double or triple bond' : 'they come in as single, double or triple bonds'}. Check ${h === 1 ? 'it' : 'them'} on the compound's page.`);
  else if (h) out.push(`${h === 1 ? 'A bond' : `${h} bonds`} ${at('highOrders')} ${h === 1 ? 'has an order' : 'have orders'} Chemweave has no bond for (2.5 to 6): ${h === 1 ? 'it is' : 'they are'} shown as the nearest order it has, and saved back as ${file ? 'the file' : `${h === 1 ? 'its' : 'their'} ChemDraw object${one('highOrders') ? '' : 's'}`} had ${h === 1 ? 'it' : 'them'} while unchanged.`);
  if (e) out.push(`${e === 1 ? 'An element list' : `${e} element lists`} ${at('elementLists')} ${e === 1 ? 'is' : 'are'} kept as ${e === 1 ? 'a plain label' : 'plain labels'} (a drawing has no list of elements for an atom).`);
  if (u) out.push(`${u === 1 ? 'An element list' : `${u} element lists`} ${at('unlabelledLists')} ${u === 1 ? 'has no label and is' : 'have no labels and are'} read as ${u === 1 ? 'a plain atom' : 'plain atoms'} (a drawing has no list of elements for an atom).`);
  if (j) out.push(`${j === 1 ? 'A repeat unit' : `${j} repeat units`} ${at('otherJoins')} ${j === 1 ? 'is' : 'are'} joined head-to-head, or either way around, and read as head-to-tail (a drawing's brackets don't say which).`);
  for (const k of f.stereoNicknames ?? []) out.push(of === 'si' ? `The abbreviation “${k}” in a ChemDraw object has stereochemistry in its group, which an imported structure doesn't keep. Draw the group out to show its stereochemistry.` : `The abbreviation “${k}” ${file ? 'in this file' : 'in a ChemDraw object'} has stereochemistry in its group. CDXML files keep it, as do other saved and exported files, copied SMILES and the chemistry checks where they can show it (not a trans double bond in a ring, nor some bridged-ring stereocenters), and Expand Label draws it out with its R/S and E/Z.`);
  for (const k of f.lostStereoNicknames ?? []) out.push(`The abbreviation “${k}” ${file ? 'in this file' : 'in a ChemDraw object'} has stereochemistry in its group, which isn't kept: it is read without its R/S or E/Z. Draw the group out to show its stereochemistry.`);
  for (const k of f.keptNicknames ?? []) {
    out.push(file
      ? `This file uses “${k}” for a different group from your abbreviation “${k}”. The file's labels keep the file's group; “${k}” typed as a label is still yours.`
      : `A ChemDraw object uses “${k}” for a different group from your abbreviation “${k}”. Its labels keep its group; “${k}” typed as a label is still yours.`);
  }
  for (const k of f.turnedNow ?? []) out.push(`The label “${k}” ${file ? 'in this file' : 'in a ChemDraw object'} is read by the atoms saved with it. Earlier versions of Chemweave could open it with its two ends exchanged, so check its bonds if you changed it there.`);
  for (const k of f.unsureLabels ?? []) out.push(`The atoms saved with the label “${k}” ${file ? 'in this file' : 'in a ChemDraw object'} don't match its text. Check that its bonds are at the right ends.`);
  return out;
}
