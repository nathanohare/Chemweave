// Settings ▸ Documents, Sheets and Export for spreadsheets: what separates the fields of a CSV file
// as it is saved, and which way Enter moves.

export type CsvSeparator = 'comma' | 'semicolon' | 'tab';
export const CSV_SEPARATORS: Record<CsvSeparator, ',' | ';' | '\t'> = { comma: ',', semicolon: ';', tab: '\t' };

export type EnterMove = 'down' | 'right' | 'up' | 'left' | 'none';
const STEPS: Record<EnterMove, [number, number]> = { down: [1, 0], right: [0, 1], up: [-1, 0], left: [0, -1], none: [0, 0] };

export const sheetPrefs: { csv: CsvSeparator; enter: EnterMove } = { csv: 'comma', enter: 'down' };

export const isCsvSeparator = (v: unknown): v is CsvSeparator => typeof v === 'string' && Object.hasOwn(CSV_SEPARATORS, v);
export const isEnterMove = (v: unknown): v is EnterMove => typeof v === 'string' && Object.hasOwn(STEPS, v);

/** The rows and columns Enter moves by (Shift+Enter the other way). */
export function enterStep(shift: boolean): [number, number] {
  const [r, c] = STEPS[sheetPrefs.enter];
  return shift ? [r && -r, c && -c] : [r, c];
}
