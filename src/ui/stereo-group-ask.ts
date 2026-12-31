// Before a structure is pasted or inserted: when its AND or OR group number is already used in the
// drawing, ask whether to renumber it or keep the number; and when its compound label is already
// used there by a different compound, say so (the maintainer's choices, 2026-12-01 and 2026-12-02).
// Each window can be told not to ask again for the file, and Settings has the answers for the app
// and for the file (2026-12-23).

import type { Atom, Doc } from '../model';
import { sharedStereoGroups } from '../io/ole-kept';
import type { StyleMode } from '../drawing-styles';
import type { GroupAnswer, PasteAnswers } from '../style';
import { askChoice } from './ask';
import { isStepArrow } from '../chem/reaction';

/** What Settings answers, and the file worked in; main.ts fills in the parts about the file. */
export const pasteQuestions: {
  groups: GroupAnswer;
  labels: Record<StyleMode, boolean>;
  /** A pasted label is compared with every slide of a presentation or design, not only the one showing. */
  allSlides: boolean;
  /** The kind of file worked in. */
  mode: () => StyleMode;
  /** The file itself: an answer isn't kept in another one brought to the front while the window was open. */
  at: () => object | null;
  /** Its own answers; null where a file can't keep any (a structure being drawn for a cell or figure). */
  file: () => PasteAnswers | null;
  remember: (own: PasteAnswers) => void;
} = {
  groups: 'ask',
  labels: { drawing: true, slides: true, design: true, document: true, sheet: true },
  allSlides: false,
  mode: () => 'drawing',
  at: () => null,
  file: () => null,
  remember: () => {},
};

/** What each kind of file is called in these windows. */
const FILE_WORD: Record<StyleMode, string> = { drawing: 'drawing', slides: 'presentation', design: 'design', document: 'document', sheet: 'spreadsheet' };

/** The answer to a stereo group number already used: the file's own, else the one in Settings. */
export const groupAnswer = (): GroupAnswer => pasteQuestions.file()?.groups ?? pasteQuestions.groups;

/** Whether a compound label already used is warned about in this kind of file and this file. */
export const labelsWarned = (): boolean => pasteQuestions.labels[pasteQuestions.mode()] && pasteQuestions.file()?.labels !== false;

/** The checkbox that keeps an answer for the file, where it can keep one; `ticked` is called when it was on as a choice was picked. */
function forFile(label: (file: string) => string, ticked: () => void): { label: string; set: (on: boolean) => void } | undefined {
  const at = pasteQuestions.at();
  return pasteQuestions.file() ? { label: label(FILE_WORD[pasteQuestions.mode()]), set: (on) => { if (on && pasteQuestions.at() === at) ticked(); } } : undefined;
}

/** Keep one more answer with the file. */
const remember = (own: PasteAnswers): void => pasteQuestions.remember({ ...pasteQuestions.file(), ...own });

/** "x", "x and y", "x, y and z" (a long list cut short: the window stays a window). */
function listed(items: string[]): string {
  const shown = items.length > 6 ? [...items.slice(0, 5), `${items.length - 5} more`] : items;
  return shown.length === 1 ? shown[0] : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
}

/**
 * Ask about the stereo groups of `src` (a drawing, or the atoms of a structure about to be put in)
 * that `doc` already uses, if any: 'renumber' (also when nothing is shared: renumbering is what
 * insertDrawing and addMolfile do anyway), 'keep' (the caller passes them `keepGroups`), or
 * 'cancel' (the window closed with Esc: nothing is pasted).
 */
export async function askStereoGroups(doc: Doc, src: Doc | Iterable<Atom>, what = 'pasted'): Promise<'renumber' | 'keep' | 'cancel'> {
  const shared = sharedStereoGroups(doc, src);
  if (!shared.length) return 'renumber';
  const always = groupAnswer();
  if (always !== 'ask') return always;
  // (a reaction pasted or inserted as a drawing is one too)
  const one = shared.length === 1, whole = what === 'reaction' || ('arrows' in src && [...src.arrows.values()].some((r) => isStepArrow(src, r)));
  // (kept for the file once the answer is known: the box is read as the window closes)
  let keepIt = false;
  const pick = await askChoice<'renumber' | 'keep' | 'cancel'>(
    'Stereo Group Already Used',
    `A structure in this drawing already uses stereo ${one ? 'group' : 'groups'} ${listed(shared)}. Renumber the ${whole ? `${what === 'reaction' ? 'pasted' : what} reaction’s` : `${what} structure’s`} ${one ? 'group' : 'groups'}, or keep the same ${one ? 'number' : 'numbers'}?`,
    [{ value: 'renumber', label: 'Renumber', primary: true }, { value: 'keep', label: 'Keep Same Number' }, { value: 'cancel', label: 'Cancel' }],
    'cancel',
    'AND (&) and OR groups with the same number are one group, whatever structure they are in: Renumber keeps the two apart (each its own mixture); Keep Same Number makes them one group. Either can be changed afterward with Chemistry ▸ Stereo ▸ Stereo Group (abs, &, or)….',
    forFile((file) => `Always do this in this ${file}, without asking`, () => { keepIt = true; }),
  );
  if (keepIt && pick !== 'cancel') remember({ groups: pick });
  return pick;
}

/**
 * Say that the compound labels `texts` (pastedLabelClashes) are already used in this drawing by
 * different compounds: true to paste (or insert, or keep what was drawn) anyway, false to cancel (also Esc). Nothing asked for none.
 */
export async function askLabelClash(texts: string[], what = 'pasted'): Promise<boolean> {
  if (!texts.length) return true;
  if (!labelsWarned()) return true;
  const verb = what === 'pasted' ? 'Paste' : what === 'kept' ? 'Keep' : 'Insert';
  const one = texts.length === 1, mode = pasteQuestions.mode(), here = mode === 'document' || mode === 'sheet' || (pasteQuestions.allSlides && (mode === 'slides' || mode === 'design')) ? FILE_WORD[mode] : 'drawing';
  const pick = await askChoice<'paste' | 'cancel'>(
    'Compound Label Already Used',
    `${one ? `A different compound in this ${here} is already labeled` : `Different compounds in this ${here} already have the labels`} ${listed(texts.map((t) => `“${t}”`))}. ${verb} ${what === 'kept' ? 'it ' : ''}anyway?`,
    [{ value: 'paste', label: `${verb} Anyway`, primary: true }, { value: 'cancel', label: 'Cancel' }],
    'cancel',
    `The same compound may share a label; different compounds shouldn’t. ${one ? 'The label' : 'Each label'} can be changed afterward ${mode !== 'document' && mode !== 'sheet' ? 'by double-clicking it, or the structures numbered again with Number Compounds' : 'in the structure: double-click the structure, then its label'}.`,
    forFile((file) => `Don’t ask again for this ${file}`, () => remember({ labels: false })),
  );
  return pick === 'paste';
}
