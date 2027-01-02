// The window before Import SI's file picker: that the feature is a work in progress, and its known limitations.
// Everything that starts an import goes through SiMode.importSi, which asks here first.
import { ask } from './ask';
import { siPreviewPrefs } from './mode-prefs';

/**
 * What Import SI is known to leave out or read wrongly, as a chemist would say it: the one place
 * to change when a fix lands (docs/developers.md, Places that must stay in step).
 */
export const IMPORT_LIMITS: readonly string[] = [
  'Selectivity: HPLC and SFC eluents are never filled in. An ee or er can be missing or wrong.',
  'Reaction scale: often left empty. It is filled in only for compounds that share a general procedure, when the text makes it clear.',
  'Optical rotation and HRMS: left empty when the text isn’t clear. An unusual HRMS adduct can be read as another one.',
  'Large masses: a number with a space in it is cut short, so “1 426 mg” is read as 426 mg.',
  'General procedures: a compound may not be linked to its procedure, and a compound’s text can be taken for a new procedure.',
  'Structures: only ChemDraw drawings in a Word file come in as structures. From a PDF, they are pictures.',
];

/** Shows the notice unless it was turned off; false when the import was cancelled. */
export async function importNotice(): Promise<boolean> {
  if (!siPreviewPrefs.importNotice) return true;
  const r = await ask('Import SI Is a Work in Progress', [
    { name: 'never', label: 'Don’t show this again', type: 'checkbox', value: 'false', help: 'To see it again: Settings ▸ Documents, Sheets and Export ▸ SI Project.' },
  ], {
    ok: 'Continue', className: 'import-notice', showNote: true,
    note: 'Import SI can leave values out or read them wrongly. Compare every compound with the original before you use it. Known limitations:',
    points: [...IMPORT_LIMITS],
  });
  if (!r) return false;
  if (r.never === 'true') { siPreviewPrefs.importNotice = false; siPreviewPrefs.save?.(); }
  return true;
}
