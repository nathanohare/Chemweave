// Why a Spreadsheet window's answer has nowhere to go: its workbook, or the sheet it was opened on, is not the one showing.

import type { Sheet, Workbook } from '../sheet/workbook';

/** What of a window's host says so. */
export interface AwayHost {
  readonly view: { readonly wb: Workbook | null; readonly sheet: Sheet | null };
  /** Whether a workbook is still open, showing or not (with none, as when a document's tab is in front, only this tells). */
  isOpen?(book: Workbook): boolean;
}

/** Why the workbook, or the sheet, a window was opened on is not the one showing, for a message; null when it is. */
export function whyAway(host: AwayHost, on: Workbook | Sheet): string | null {
  const { wb, sheet } = host.view, book = 'sheets' in on ? on : on.wb;
  if (!(host.isOpen?.(book) ?? wb === book)) return 'its workbook was closed';
  if (book !== on && !book.sheets.includes(on as Sheet)) return 'its sheet was deleted';
  if (wb !== book) return wb ? 'another workbook is showing now' : 'its workbook is not showing now';
  return book === on || sheet === on ? null : 'another sheet is showing now';
}
