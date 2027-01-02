// A workbook of sheets, as in Excel: cells hold numbers, text, formulas or a drawn structure,
// with formatting, column widths, row heights, merged cells, a filter and frozen header rows.
// A column can be a property column (MW, formula, cLogP…): every row of the table works out
// its own value from that row's structure, unless a value has been typed over it.
//
// Every change goes through a transaction (Workbook.edit) and is recorded, so the workbook has
// one undo history across its sheets. After each change every formula is worked out again in
// the order they depend on each other; a formula that depends on itself shows #CIRC!.

import type { KeptParts, KeptTree } from '../io/kept-parts';
import type { ExcelSheetKept, ExcelBookKept } from '../io/xlsx-view';
import { moveSheetKept, moveSortKept } from './excel-kept';
import type { KeptSheetOle } from '../io/xlsx-ole';
import { shiftOle } from './ole-anchor';
import { RowMoves } from './row-moves';
import type { Contents } from '../model';
import type { DocStyle, PasteAnswers } from '../style';
import type { FileChoices } from '../warnings/control';
import { ACS_1996, ANSWERS_STEP, keepAnswers } from '../style';
import { Chart, mapChartRefs } from './chart';
import { Dashboard, mapDashboardRefs, renameTableInDashboard } from './dashboard';
import { type RefToken, Node, parseFormula, shiftFormula, adjustFormula, adjustRef, mapRefs, moveNameRef, moveNameRefWith, nameRefAt, nameTreeAt, refText, breakSheetInFormula, renameSheetInFormula, formulaRefs, SheetChange, normalizeFormula, FormulaSyntaxError, moveRefs, qualifyRefs, nameParts, tokenize, type Token } from './formula';
import { evaluatePart, resetLambdaCalls, FUNCTION_NAMES, SeveralSheets, evaluate, evaluateArg, blockOnSheet, giveRef, givenRef, refOnSheet, oneOfArray, type Given, tidyValue, EvalHost, VOLATILE_FUNCTIONS, sumRangeSized, refRange } from './evaluate';
import { Arg, isBlock, isMulti, MAX_ARRAY, MAX_BLOCK, MAX_RANGE, TooManyCells, rowsOf, rowSize } from './args';
import { BlockCache } from './block-cache';
import { anyWithin } from '../sorted';
import { type DefinedName, isRelativeName, nameFinder, qualifyNames } from './names';
import { rowLimit } from './filter-value';
import { hasWildcards, wildcardRegex, WildcardTooLong } from './fn-criteria';
import { CellError, ChemistryEngineError, ERR, Value, readTyped, compareValues, isError, percentEntry, percentToEdit } from './values';
import { unitEntry, typedAsShown, formatUnit, numberWithUnit } from './units';
import { headingUnit } from './template-units';

/** Typing that starts as a number (the only kind that can carry a unit). */
const UNIT_START = /^\s*[+\-−]?(?:\$\s?)?\.?\d/;
import { type TextRun, raisedOnly, runsOf, sameRuns } from './rich-text';
import { MolProps, molIdentity } from './properties';
import { textCellKey } from './cell-match';
import { dateKind, dateToEdit, formatValue, showsPlainZero } from './numfmt';
import { MAX_COLS, MAX_ROWS, Range, within, cellName, colOf, keyOf, normRange, rowOf, inRange, rangesOverlap, rangeName, parseRange, rangeMinus, sameRange } from './refs';
import { CondFormat, CellLook, workOutLooks, emptyCellLook, looksUpEmpties, marksEmptyCellsPastUse, type CfHost } from './conditional';
import { TableDef, tableColumnNames, tableCellLook, type TableCellLook } from './table-styles';
import { CellNote, copyNote } from './notes';
import type { BlockExtras } from './paste-extras';
import { Validation, ValidationHost, validationAt } from './validation';
import type { SheetObject } from './sheet-objects';
import { adjustRule, adjustRuleElsewhere, adjustTemplate, changeOf, followIn, followParts, moveRules, CONDITIONAL, VALIDATION, type BlockMove, type Kind, type LineMoves } from './rule-moves';
import { PageSetup, shiftSetup } from './page-setup';
import { DataTable, dataTableCell, dataTableTooBig, movedDataTable } from './what-if';
import { boundNameTokens } from './array-formulas';
import { PivotTable } from './pivot';
import { SparklineGroup, moveSparklines, newSparkId } from './sparklines';
import { foldedSpans, openShownGroups, putFoldedSpans, type OutlineSettings } from './outline';
import { type SheetViewOpts, type CustomView, renameInViews } from './views';
import type { WorkbookTheme } from './themes';
import { type CompoundCard, fieldValue } from './compound';
import type { Query } from './query';
import type { HammettResult } from '../chem/hammett-match';
import { hasWildcard } from '../chem/formula';
import { splitDigits } from '../text/digits';
import { pushAll } from '../io/min-max';

export type BorderStyle = 'thin' | 'medium' | 'thick' | 'double' | 'dashed' | 'dotted';
export interface Border { style: BorderStyle; color?: string }
export type Side = 'top' | 'right' | 'bottom' | 'left';

export interface CellStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** A line through the text (Strikethrough in the Font group). */
  strike?: boolean;
  /** The whole text lowered or raised (Subscript, Superscript in the Font group). */
  pos?: 'sub' | 'sup';
  /** Text colour, "#rrggbb". */
  color?: string;
  /** Fill colour, "#rrggbb". */
  fill?: string;
  font?: string;
  /** Font size in points. */
  size?: number;
  align?: 'left' | 'center' | 'right';
  valign?: 'top' | 'middle' | 'bottom';
  wrap?: boolean;
  /** Indent levels from the side the text is aligned to (PivotTable labels; Excel's Increase Indent). */
  indent?: number;
  /** An Excel number format ("0.00", "0%", "0.00E+00"). */
  numFmt?: string;
  borders?: Partial<Record<Side, Border>>;
  /** Shown as chemistry: the numbers of CH2Cl2 or C9H8O4 lowered, charges raised. */
  chem?: boolean;
  /**
   * Text turned (Format Cells > Alignment > Orientation): degrees anticlockwise from −90 to 90,
   * or 255 for letters stacked one above the other, as Excel numbers them.
   */
  rotate?: number;
  /** The cell style from the Cell Styles gallery (Good, Heading 1, Total…) the formatting came from. */
  cellStyle?: string;
  /** Format Cells > Protection: the cell can be changed in Excel when its sheet is protected (kept for Excel; not enforced here). */
  unlocked?: boolean;
  /** Format Cells > Protection > Hidden: Excel hides the cell's formula when its sheet is protected (kept for Excel). */
  formulaHidden?: boolean;
  /** Formatting from an Excel file that shows here as the nearest thing, or not at all, kept to write back. */
  excel?: ExcelLook;
}

/** Excel formatting this program shows another way (see CellStyle.excel). */
export interface ExcelLook {
  /** A patterned fill (darkGrid, lightUp…) and its colors: shown as its pattern color. */
  pattern?: { type: string; fg?: string; bg?: string };
  /** Border styles shown as others (hair as thin, dashDot as dashed…), by side. */
  borders?: Partial<Record<Side, string>>;
  /** Horizontal alignment shown as another (centerContinuous and distributed as center; justify and fill as general). */
  horizontal?: string;
  /** Vertical alignment shown as the middle (justify, distributed). */
  vertical?: string;
  shrinkToFit?: true;
  /** Right to left (2) or left to right (1) whatever the text. */
  readingOrder?: number;
  /** The cell's font raised or lowered (superscript, subscript), or struck through. */
  vertAlign?: string;
  strike?: true;
  /** The underline's kind while the cell is underlined: double, singleAccounting or doubleAccounting (18.18.85), shown as a single line. */
  u?: string;
  /**
   * The cell's font as the file had it, when it has more than is shown here (an outline, a shadow,
   * a family or character set, a theme colour), with the look it had (`key`): written back while
   * the cell's font still looks so.
   */
  font?: { xml: string; key: string };
}

/** Parts of an Excel file's styles kept to save back with it (see xlsx.ts). */
export interface ExcelStyles {
  /** The Normal style's font (font 0) as the file had it. */
  normalFont?: string;
  /** The Normal style's name when the file had another (Excel writes it in its own language: Standard, Normale…). */
  normalName?: string;
  /** Number formats of the file's own whose code is also a built-in format's (kept as its own, not the built-in). */
  numFmts?: string[];
  /** Built-in currency formats the file uses by their numbers alone (each in the currency of whoever opens it), as the codes they are read as. */
  moneyFmts?: Record<string, number>;
  /** Named cell styles (Home > Cell Styles: built-in ones and the file's own), in the file's order. */
  named?: NamedCellStyle[];
}

/** A named cell style as an Excel file had it (cellStyles and cellStyleXfs). */
export interface NamedCellStyle {
  /** Its name as the file had it. */
  name: string;
  /** Excel's number for a built-in style; none for a style of the file's own. */
  builtinId?: number;
  /** Other attributes of its cellStyle (customBuiltin, hidden, iLevel), as written. */
  attrs: string;
  /** Its look (its cellStyleXfs format). */
  look: CellStyle;
  /** Which parts of the look cells take from it (the apply attributes of its format), as written. */
  apply: string;
}

/** Frozen panes (see Sheet.frozen). */
export interface Frozen { rows: number; cols: number; top?: number; left?: number }

/** The macros of an .xlsm workbook, as its file held them. */
export interface Macros {
  /** xl/vbaProject.bin. */
  project: Uint8Array;
  /** Its digital signatures (vbaProjectSignature.bin and the agile and V3 ones), by file name, when signed. */
  signatures: Record<string, Uint8Array>;
  /** The workbook's own codeName (ThisWorkbook). */
  codeName?: string;
}

/** A drawing in a cell. Never changed once made: a new drawing gets a new id, so pictures and properties can be kept by id. */
export interface Structure {
  id: number;
  contents: Contents;
  /**
   * The molfile this drawing was read from (an SD file's record), with a fingerprint of the drawing
   * as read (structurePrint): saving an SD file writes the record back unchanged while the drawing
   * still matches, so 3-D coordinates, the header and anything not drawn (S-groups, query atoms)
   * are kept. A drawing edited since is written afresh.
   */
  source?: { molblock: string; print: string };
}

export interface Cell {
  /** What was typed: a number or text as typed, or a formula starting with =. */
  input?: string;
  /** A formula inserted by Data > Subtotal. Typing or pasting a formula does not set this. */
  subtotal?: true;
  /** A structure drawn in the cell. */
  structure?: Structure;
  style?: CellStyle;
  /** Where the cell links to (Insert > Link): a web page, a DOI, a file or a place (#Sheet1!A1); see links.ts. */
  link?: string;
  /** Data > Data Types > Compound: what PubChem knows about the compound named in the cell. */
  compound?: CompoundCard;
  /** Formatting on part of typed text (a bold word), over the text without its leading apostrophe; see rich-text.ts. */
  runs?: TextRun[];
  /**
   * A legacy array formula (entered with Ctrl+Shift+Enter in Excel before arrays spilled): the
   * block it fills from its own cell, `rows` × `cols`, whatever size its answer is. A smaller
   * answer is repeated (one row or column) or padded with #N/A, as Excel does. Typing a new
   * formula in the cell makes it an ordinary one.
   */
  array?: { rows: number; cols: number };
  /** A formula its Excel file marks as a dynamic array one, where nothing in its text says so here: saved as one again. Typing a new formula ends it. */
  dynamic?: true;
  /**
   * A picture placed in the cell in an Excel file (or another of Excel's rich values): the cell's
   * pointer (vm) to it in the workbook's kept rich values, and what the cell held when read
   * (`input`), saved back with the cell while it still holds that (or, read with a formula, a
   * formula). It goes with the cell as the cell moves or is formatted; anything typed, pasted or
   * filled in is a new cell without it (xlsx-rich.ts).
   */
  rich?: { vm: number; input?: string };
}

/** A property column: every row from `firstRow` down to the end of the table works out this formula. */
export interface ColumnDef {
  /** The formula for `firstRow` (e.g. =MW(B2)); each row below gets it moved down. */
  formula: string;
  /** The first row of data (the row under the header). */
  firstRow: number;
  /** Number format and chemistry look of the column's cells, unless a cell has its own. */
  style?: CellStyle;
}

export type CompareOp = '<' | '<=' | '>' | '>=' | '=' | '<>';


export type Condition =
  /** Only rows whose cell shows one of these texts ('' for empty cells). */
  | { kind: 'values'; allowed: string[] }
  /** Rows whose value passes a test (MW < 500), or two tests joined with and/or. `typed`: the first value as typed with its unit (30 min), for a column whose cells are in several. */
  | { kind: 'compare'; op: CompareOp; value: number | string; typed?: string; join?: 'and' | 'or'; op2?: CompareOp; value2?: number | string }
  /** Rows whose cell text contains this (ignoring capitals). */
  | { kind: 'contains'; text: string }
  /** Rows whose structure contains this drawn part. */
  | { kind: 'substructure'; query: Contents; smiles?: string };

type FilterWildcard = RegExp | WildcardTooLong | null;
type FilterComparison = Extract<Condition, { kind: 'compare' }>;
const filterPatterns = new WeakMap<FilterComparison, [FilterWildcard, FilterWildcard]>();

/** Compile wildcard comparisons once per condition, including invalid patterns from files. */
function filterWildcards(cond: FilterComparison): [FilterWildcard, FilterWildcard] {
  const cached = filterPatterns.get(cond);
  if (cached) return cached;
  const compile = (op: CompareOp | undefined, value: number | string | undefined): FilterWildcard => {
    if ((op !== '=' && op !== '<>') || typeof value !== 'string' || !hasWildcards(value)) return null;
    try { return wildcardRegex(value); }
    catch (e) { if (e instanceof WildcardTooLong) return e; throw e; }
  };
  const patterns: [FilterWildcard, FilterWildcard] = [
    compile(cond.op, cond.value), cond.join ? compile(cond.op2, cond.value2) : null,
  ];
  filterPatterns.set(cond, patterns);
  return patterns;
}

/** The error to show before applying a filter entered by the user. */
export function filterConditionError(cond: Condition): string | undefined {
  if (cond.kind !== 'compare') return undefined;
  return filterWildcards(cond).find((p): p is WildcardTooLong => p instanceof WildcardTooLong)?.message;
}

export interface Filter {
  /** The table filtered: its first row holds the headers. */
  range: Range;
  /** A condition for some columns (by column number). */
  conditions: Record<number, Condition>;
}

/** A block Advanced Filter copied to, with a number for what it put in each row (none in files saved before): a row changed since is someone's own. */
export type CopiedBlock = Range & { rows?: number[] };

export interface SortKey {
  /** The column sorted by (the row, when sorting left to right). */
  col: number;
  descending?: boolean;
  /** A custom order (Excel's custom lists: Mon, Tue, Wed…); values not in it go after, in the usual order. */
  custom?: string[];
}

export interface SortOptions {
  /** Capitals count: equal text sorts lowercase first, as in Excel. */
  caseSensitive?: boolean;
  /** Sort the columns of the block left to right (by rows) instead of its rows. */
  byColumns?: boolean;
  /** Sort the rows a filter hides among the others; they stay where they are otherwise, as in Excel. */
  filteredToo?: boolean;
}

/** What the sheet needs from the chemistry engine. Answers that aren't ready are #BUSY!; `ready` is called when they are. */
export interface ChemHost {
  /** Waits until every question asked so far has its answer (for a workbook read only to take its values, as a query's source). */
  settled?(): Promise<void>;
  /** Whether questions are still waiting for their answers. */
  readonly busy?: boolean;
  /** `style`: the drawing style of the structure's workbook, which its molfile is built in (the app's active one when not given). */
  structure(s: Structure, style?: DocStyle): MolProps | CellError;
  smiles(text: string): MolProps | CellError;
  /** Does the structure contain the query? Null while being worked out. */
  substructure?(s: Structure, query: Contents): boolean | null;
  /** The Hammett groups on a molecule's ring, counted from the reference (see src/chem/hammett-match.ts); #BUSY! while being worked out. */
  hammett?(mol: Structure | string, ref: string, style?: DocStyle): HammettResult | CellError;
}

/** The functions there are, in capitals. */
const BUILT_IN = new Set(FUNCTION_NAMES);

/** The functions that give an answer for any error (IFNA and ISNA only for #N/A, which a name that isn't there doesn't give). */
const CATCHES_ERRORS = new Set(['IFERROR', 'ISERROR', 'ISERR', 'ERROR.TYPE', 'AGGREGATE']);

/** The copied cells whose formula was their property column's, not their own. */
const fromColumn = new WeakSet<Cell>();
/** Was a copied cell's formula its property column's? (Kept with a copy that leaves the program: ownClipText.) */
export const isFromColumn = (c: Cell | undefined): boolean => !!c && fromColumn.has(c);
/** Marks a copied cell read back from the clipboard as one whose formula was its property column's. */
export const markFromColumn = (c: Cell | undefined): void => { if (c) fromColumn.add(c); };

/** A block of cells taken by Copy, to paste elsewhere. */
export interface CellBlock {
  rows: number;
  cols: number;
  cells: (Cell | undefined)[][];
  /** Where it was copied from (formulas move by the distance to where they're pasted); null for text from other programs. */
  origin: { row: number; col: number } | null;
  /** Cells moved (Cut and Paste), not typed or copied: what each holds goes in exactly as it was. */
  moved?: true;
  /** Text from another program (read as typing is: into a cell formatted as Text it stays text). */
  foreign?: boolean;
  /** What the formulas showed when copied, as typed text (for Paste Values). */
  shown?: (string | undefined)[][];
  /** Notes and comments on the cells (pasted with everything else, as in Excel). */
  notes?: (CellNote | undefined)[][];
  /**
   * Whole columns copied: each column's own formatting (the empty cells below the ones in use
   * take it). `cells` then holds only the rows in use; the rows past them are empty.
   */
  colStyles?: (CellStyle | undefined)[];
  /**
   * Only some of the rows and columns were copied (shown ones, or several blocks side by side):
   * the row and column each one came from, as the distance from `origin` (formulas move by the
   * distance from where each cell was). Without them, row i came from `origin.row + i`.
   */
  rowFrom?: number[];
  colFrom?: number[];
  /** Whole columns or rows copied: the formatting kept for blocks of empty cells past the cells read (relative to the block). */
  blocks?: RangeStyle[];
  /** Whole rows copied: each row's own formatting (pasted at the left edge, the rows there take it). */
  rowStyles?: (CellStyle | undefined)[];
  /** The workbook it was copied from: a picture in a cell (Cell.rich) goes only where the workbook holds the picture. */
  from?: Workbook;
  /** The merged cells, conditional formatting and data validation of the cells copied (a copy that stays in this window). */
  extras?: BlockExtras;
}

/**
 * An answer fitted to the block a legacy array formula fills, as Excel does: a single value fills
 * every cell, one row is repeated down and one column across, and cells past the answer's edge
 * show #N/A.
 */
function fillBlock(a: Arg, rows: number, cols: number): Arg {
  const src = rowsOf(a);
  const h = src.length, w = src[0]?.length ?? 0;
  const block: Value[][] = [];
  for (let i = 0; i < rows; i++) {
    const row: Value[] = [];
    for (let j = 0; j < cols; j++) {
      const si = h === 1 ? 0 : i, sj = w === 1 ? 0 : j;
      row.push(si < h && sj < w ? src[si][sj] : ERR.na('The array formula\'s result is smaller than its range'));
    }
    block.push(row);
  }
  return { block, h: rows, w: cols, array: true };
}

/** A worked-out value as text that types back in as the same value. */
export function valueInput(v: Value | CellError): string {
  if (v instanceof CellError) return v.code;
  if (v === null) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'number') return String(v);
  // text that would be read as a number or a formula is kept as text
  const t = readTyped(v);
  return t.formula || typeof t.value !== 'string' || t.value !== v ? "'" + v : v;
}

let nextStructureId = 1;
/** A new structure from a drawing. */
export function makeStructure(contents: Contents, source?: Structure['source']): Structure {
  return { id: nextStructureId++, contents, ...(source ? { source } : {}) };
}

/** Formula cells put in place of one with the same formula (when it was formatted, say), each with the first of them. */
const formulaCells = new WeakMap<Cell, Cell>();
/** The cell a formula was first in, whose formatting may have changed since: what is kept beside a formula from its file is kept by that cell. */
export const firstCell = (c: Cell): Cell => formulaCells.get(c) ?? c;

/** A cell with nothing in it and no formatting. */
const isBlankCell = (c: Cell | undefined): boolean => !c || (!c.input && !c.structure && !c.link && !c.compound && !c.rich && !hasStyle(c.style));
const hasStyle = (s: CellStyle | undefined): boolean => !!s && Object.values(s).some((v) => v !== undefined);

const sameStyle = (a: CellStyle | undefined, b: CellStyle | undefined): boolean =>
  a === b || (!hasStyle(a) && !hasStyle(b)) || JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});

/** Two cells holding the same thing, formatted the same way. */
function sameCell(a: Cell | undefined, b: Cell | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (a.input || undefined) === (b.input || undefined) && a.structure === b.structure && a.link === b.link && a.compound === b.compound && sameStyle(a.style, b.style) && sameRuns(a.runs, b.runs)
    && a.subtotal === b.subtotal
    && a.array?.rows === b.array?.rows && a.array?.cols === b.array?.cols && a.dynamic === b.dynamic && a.rich === b.rich;
}

/** Two styles merged, the second's settings winning. */
export function mergeStyle(a: CellStyle | undefined, b: CellStyle | undefined): CellStyle | undefined {
  if (!a) return b;
  if (!b) return a;
  const out: CellStyle = { ...a };
  for (const [k, v] of Object.entries(b)) if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  if (a.borders || b.borders) out.borders = { ...a.borders, ...b.borders };
  return out;
}

/** A style with some settings changed (undefined removes a setting). */
function patchStyleWith(s: CellStyle | undefined, patch: Partial<CellStyle>): CellStyle | undefined {
  const out: CellStyle = { ...s };
  for (const [k, v] of Object.entries(patch)) {
    if (k === 'borders' && v) out.borders = { ...out.borders, ...(v as CellStyle['borders']) };
    else (out as Record<string, unknown>)[k] = v;
  }
  for (const k of Object.keys(out) as (keyof CellStyle)[]) if (out[k] === undefined) delete out[k];
  // (a kind of underline kept from a file goes with the underline that is set or taken off here)
  if (out.excel?.u && 'underline' in patch && !('excel' in patch)) {
    const { u: _u, ...kept } = out.excel;
    if (Object.keys(kept).length) out.excel = kept; else delete out.excel;
  }
  // (struck through, lowered or raised, set or taken off here: what was kept of it from an Excel file goes)
  if (out.excel && (('strike' in patch && out.excel.strike) || ('pos' in patch && out.excel.vertAlign))) {
    const { strike, vertAlign, ...kept } = out.excel;
    const rest: ExcelLook = { ...kept, ...(strike && !('strike' in patch) ? { strike } : {}), ...(vertAlign && !('pos' in patch) ? { vertAlign } : {}) };
    if (Object.keys(rest).length) out.excel = rest; else delete out.excel;
  }
  if (out.borders) {
    for (const k of Object.keys(out.borders) as Side[]) if (!out.borders[k]) delete out.borders[k];
    if (!Object.keys(out.borders).length) delete out.borders;
  }
  return Object.keys(out).length ? out : undefined;
}

// ---------------------------------------------------------------- history

type MapField = 'cells' | 'colWidths' | 'rowHeights' | 'fittedRows' | 'colDefs' | 'colStyles' | 'rowStyles' | 'hiddenRows' | 'hiddenCols' | 'notes' | 'rowLevels' | 'colLevels' | 'rowFolded' | 'colFolded';
type ValueField = 'merges' | 'extracts' | 'filter' | 'frozen' | 'split' | 'name' | 'condFormats' | 'tables' | 'charts' | 'dashboard' | 'validations' | 'objects' | 'pageSetup' | 'dataTables' | 'pivots'
  | 'sparklines' | 'viewOpts' | 'outline' | 'ole' | 'excel' | 'rangeStyles' | 'lastSort' | 'fileRowHeight';
const VALUE_FIELDS = new Set<string>(['merges', 'extracts', 'filter', 'frozen', 'split', 'name', 'condFormats', 'tables', 'charts', 'dashboard', 'validations', 'objects', 'pageSetup', 'dataTables', 'pivots', 'sparklines', 'viewOpts', 'outline', 'ole', 'excel', 'rangeStyles', 'lastSort', 'fileRowHeight']);

/** A sort made: its block and the sort before it. */
export interface SortMade extends Range { /** The rows (columns, sorted left to right) that moved, all within the range. */ lines: ReadonlySet<number>; across: boolean; id: number; /** The id of the sort before it (0: none). */ before: number }
let sortsMade = 0;

interface Change {
  sheet: Sheet | null; // null: the workbook's list of sheets, its names, theme or custom views
  field: MapField | ValueField | 'sheets' | 'names' | 'theme' | 'customViews' | 'queries' | 'drawingStyle' | 'autoChem';
  key: number;
  before: unknown;
  after: unknown;
}

/** Where a block of cells is after rows or columns go in or out: stretched, shrunk or moved with its cells (null: none left). */
function rangeAfter(r: Range, { axis, at, count }: SheetChange): Range | null {
  const edge = axis === 'row' ? MAX_ROWS : MAX_COLS;
  const lo = axis === 'row' ? r.r1 : r.c1, hi = axis === 'row' ? r.r2 : r.c2;
  let nlo = lo, nhi = hi;
  if (count > 0) {
    if (lo >= at) { nlo += count; nhi += count; } else if (hi >= at) nhi += count;
    // (a block that starts past the last row or column is gone; one that reaches it stops there)
    if (nlo >= edge) return null;
    nhi = Math.min(nhi, edge - 1);
  } else {
    const n = -count, end = at + n - 1;
    if (lo > end) { nlo -= n; nhi -= n; }
    else if (hi >= at) {
      nlo = lo < at ? lo : at;
      nhi = hi > end ? hi - n : at - 1;
      if (nhi < nlo) return null;
    }
  }
  return axis === 'row' ? { ...r, r1: nlo, r2: nhi } : { ...r, c1: nlo, c2: nhi };
}

/** Where the selection was, so undo and redo can show what changed. */
export interface Place { sheet: Sheet; sel: Range }

interface Entry {
  label: string;
  changes: Change[];
  before?: Place;
  after?: Place;
  /** The rows or columns it put in or took out, for the cells followed meanwhile (Sheet.follow). */
  shifts?: Shift[];
}

type At = { row: number; col: number } | null;
/** A cell followed while a window that writes to it is open (Sheet.follow). */
interface Followed { /** Only its column is followed, whatever happens to its row. */ column?: boolean; at: At; /** Where it last was. */ last: { row: number; col: number } }
/** Rows or columns of a sheet put in or taken out, or a block of cells cut to another place: where a cell's key goes, and where each cell followed at the time was before. */
interface Shift { s: Sheet; axis: 'row' | 'col' | 'block'; to: (k: number) => number | null; /** For a block cut: where a cell now was before (rows and columns are looked for). */ from?: (k: number) => number | null; was: Map<Followed, At>; /** Where each was when this was undone, for Redo. */ then: Map<Followed, At> }

let nextSheetUid = 1;

/** A map that counts its changes (so what is worked out from it can tell when to work it out again). */
class CountedMap<K, V> extends Map<K, V> {
  changes = 0;
  override set(k: K, v: V): this { this.changes = (this.changes ?? 0) + 1; return super.set(k, v); }
  override delete(k: K): boolean { this.changes = (this.changes ?? 0) + 1; return super.delete(k); }
  override clear(): void { this.changes = (this.changes ?? 0) + 1; super.clear(); }
}

/**
 * Blocks of cells up to this many give each of their cells its own formatting, empty ones too; a
 * larger block keeps the formatting of its empty cells as one (a RangeStyle).
 */
export const SMALL_BLOCK = 50_000;

/**
 * The formatting of every empty cell of a block, kept as one for the block (as Excel keeps a format
 * on each cell of a block formatted): what an empty cell there shows, and what a cell
 * typed in there starts with. It is all of the cell's format, as a cell's own is ({} is the plain
 * look, over its column's). A cell with formatting of its own shows that instead. When blocks
 * overlap, the later one in the sheet's list is on top.
 */
export interface RangeStyle { range: Range; style: CellStyle }

/** Up to this many places where formatted rows and columns cross take a cell each; more are kept as blocks. */
const FEW_CROSSINGS = 256;

/** Up to this many formatted blocks are looked through one by one; more are found by their rows, in bands of BAND rows. */
const FEW_BLOCKS = 32, BAND = 64;
/** The places in a list of blocks by the rows they are in: of those at most BAND rows high under each band of rows they touch, and of the taller ones in one list. */
function byRowBands(blocks: readonly Range[]): { low: Map<number, number[]>; tall: number[] } {
  const low = new Map<number, number[]>(), tall: number[] = [];
  blocks.forEach(({ r1, r2 }, i) => {
    if (r2 - r1 >= BAND) { tall.push(i); return; }
    for (let b = Math.floor(r1 / BAND); b <= Math.floor(r2 / BAND); b++) { const at = low.get(b); if (at) at.push(i); else low.set(b, [i]); }
  });
  return { low, tall };
}

const span = (from: number, to: number): number[] => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

/** Rows (or columns) as runs side by side: [first, last]. */
export function runsIn(list: number[]): [number, number][] {
  const out: [number, number][] = [];
  for (const i of [...list].sort((a, b) => a - b)) {
    const last = out[out.length - 1];
    if (last && last[1] === i - 1) last[1] = i; else out.push([i, i]);
  }
  return out;
}

/** A table's first record. */
const firstRecord = (t: TableDef): number => t.range.r1 + (t.header ? 1 : 0);

/** A table's last record. */
const lastRecord = (t: TableDef): number => Math.max(firstRecord(t), t.range.r2 - (t.totals ? 1 : 0));

/**
 * A formula written once for rows `first` to `last` of a sheet (a table's calculated column) after rows of the sheet went in or
 * out, with those rows then. Its first row deleted, the first one left takes over with that row's formula; a row put in right under a
 * table's headers (`headed`) is its first: what it counts from its own row stays as it was, and only fixed rows ($2) move.
 */
function afterRows(formula: string, first: number, last: number, ch: SheetChange, headed = false): { formula: string; first: number; last: number } {
  const { at, count } = ch, end = at - count;
  if (count > 0) {
    const to = (r: number) => (r >= at ? Math.min(r + count, MAX_ROWS - 1) : r);
    if (headed && at === first) return { formula: mapRefs(formula, (r) => fixedMoved(r, adjustRef(r, ch.sheet, ch))), first, last: to(last) };
    return { formula: adjustTemplate(formula, ch.sheet, ch, first, last), first: to(first), last: to(last) };
  }
  const from = first >= at && first < end ? end : first;
  const now = from < at ? from : from + count;
  return { formula: adjustTemplate(shiftFormula(formula, from - first, 0), ch.sheet, ch, from, Math.max(from, last)), first: now, last: Math.max(now, last < at ? last : last < end ? at - 1 : last + count) };
}

/** A reference with only its fixed rows ($2) as they are after a change (`now`); a running total's, $A$2:A2, is left alone, as it starts at the new row. */
function fixedMoved(r: RefToken, now: RefToken): RefToken {
  if (now.broken) return r.a.absRow && (!r.b || r.b.absRow) ? now : r;
  const a = r.a.absRow ? now.a : r.a, b = r.b && now.b && (r.b.absRow ? now.b : r.b);
  return b && a.row > b.row && r.a.row <= r.b!.row ? r : { ...r, a, ...(b ? { b } : {}) };
}

/** A formula for new rows of a table's calculated column through `fn`; a cell that only one of its records read (a row counted from its own) leaves no #REF! for all of them when it is deleted. */
function calcThrough(f: string, fn: (f: string) => string): string {
  const now = fn(f);
  if (!now.includes('#REF!') || f.includes('#REF!')) return now;
  return mapRefs(f, (r) => {
    const got = formulaRefs(fn('=' + refText(r)))[0] ?? { ...r, broken: true };
    return got.broken && (!r.a.absRow || (r.b && !r.b.absRow)) ? r : got;
  });
}

/** A formula with what is in square brackets (a table's columns, another workbook) put away under names while `fn` changes its references. */
function besidesBrackets(f: string, fn: (f: string) => string): string {
  if (!f.includes('[')) return fn(f);
  const kept: string[] = [];
  let out = '', i = 0;
  while (i < f.length) { // bounded: i grows each time
    const from = i, ch = f[i++];
    if (ch === '"' || ch === "'") { while (i < f.length && f[i] !== ch) i++; i++; out += f.slice(from, i); continue; }
    if (ch !== '[') { out += ch; continue; }
    // (an apostrophe in a column's name takes the sign after it as it is)
    for (let deep = 1; deep > 0 && i < f.length; i++) { if (f[i] === "'") i++; else if (f[i] === '[') deep++; else if (f[i] === ']') deep--; }
    out += `_kept${kept.length}_`;
    kept.push(f.slice(from, i));
  }
  const now = fn(out);
  // (one that can't be read even so stays as it is)
  return now === out ? f : now.replace(/_kept(\d+)_/g, (_m, k: string) => kept[Number(k)] ?? '');
}

/** A calculated column's element (TableDef.columns' `calc`) with its formula, written as in the file, passed through `fn`. */
function calcMapped(calc: string, fn: (f: string) => string): string {
  const a = calc.indexOf('>') + 1, b = calc.lastIndexOf('</');
  if (!a || b < a) return calc;
  const was = calc.slice(a, b).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#10;|&#xA;/gi, '\n').replace(/&amp;/g, '&');
  const now = besidesBrackets('=' + was, fn).slice(1);
  return now === was ? calc : calc.slice(0, a) + now.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + calc.slice(b);
}

const shifted = (r: Range, dr: number, dc: number): Range => ({ r1: r.r1 + dr, c1: r.c1 + dc, r2: r.r2 + dr, c2: r.c2 + dc });

/** Does a block moved (Cut and Paste) to `at` fit on the sheet? */
export const moveFits = (from: Range, at: { row: number; col: number }): boolean =>
  at.row >= 0 && at.col >= 0 && at.row + (from.r2 - from.r1) < MAX_ROWS && at.col + (from.c2 - from.c1) < MAX_COLS;

export class Sheet {
  readonly uid = nextSheetUid++;
  /** The name a macro-enabled workbook's code knows the sheet by (Excel's codeName), kept for its macros. */
  codeName?: string;
  /** What an Excel file said about the sheet that only Excel uses (protection, its tab's colour…), kept to save back. */
  excel?: ExcelSheetKept;
  /** Objects embedded in the sheet in an Excel file (a ChemDraw structure pasted there), not shown here: kept to save back as they were. */
  ole?: KeptSheetOle[];
  /**
   * The height in points an Excel file gave rows with none of their own (set by hand when `custom`),
   * saved back with it; `zero`: rows the file doesn't list are hidden (Excel's zeroHeight, for a sheet
   * with everything below its table hidden).
   */
  // (`shownTo`: with `zero`, the last row the file listed, so rows shown there but holding nothing
  // are listed again when the sheet is saved and don't come back hidden)
  fileRowHeight?: { pt: number; custom?: true; zero?: true; shownTo?: number };
  cells = new Map<number, Cell>();
  /** Column widths and row heights set by hand, in pixels at 100% zoom. */
  colWidths = new Map<number, number>();
  rowHeights = new Map<number, number>();
  /**
   * Heights Excel fitted rows to itself (a height without customHeight: wrapped text, a bigger font),
   * in pixels, shown and saved back while nothing in the row changes and nothing here fits it.
   */
  fittedRows = new Map<number, number>();
  /** Formatting for whole columns (new cells in them start with it). */
  colStyles = new Map<number, CellStyle>();
  /** Formatting kept for blocks of empty cells, the last on top (see RangeStyle). */
  rangeStyles: RangeStyle[] = [];
  /**
   * Formatting for whole rows (Excel's row style, a row's s with customFormat): empty cells in the
   * row show it and new cells start with it, over their column's.
   */
  rowStyles = new Map<number, CellStyle>();
  /** Property columns. */
  colDefs = new Map<number, ColumnDef>();
  hiddenRows = new CountedMap<number, true | 'filter'>();
  hiddenCols = new Map<number, true>();
  merges: Range[] = [];
  /**
   * The blocks Advanced Filter copied rows to on this sheet (header and rows), one for each place
   * copied to: a later copy to the same place clears exactly that block first, so a shorter result
   * leaves nothing of a longer one and cells beside or under it stay. Kept with Undo and in .xlsx files.
   */
  extracts: CopiedBlock[] = [];
  /** The hidden rows in order, kept while hiddenRows doesn't change (for a table's stripes). */
  private hiddenSorted: { changes: number; rows: number[] } | null = null;
  filter: Filter | null = null;
  /**
   * Rows and columns that stay put while scrolling: those above row `rows` and left of column
   * `cols`, from row `top` and column `left` (unset: row 1 and column A). The rows above `top` and
   * the columns left of `left` are out of sight while the panes are frozen, as in Excel.
   */
  frozen: Frozen = { rows: 0, cols: 0 };
  /** View > Sheet > Split: the window in two or four panes that scroll on their own, split above this row and left of this column (null: none). */
  split: { rows: number; cols: number } | null = null;
  /** Conditional formatting rules, the first in the list winning. */
  condFormats: CondFormat[] = [];
  /** Temporary conditional-format overlay shown during live preview (never saved or recorded in undo). */
  private condFormatPreview: CondFormat[] | null = null;
  /** Blocks formatted as tables (Excel's Format as Table). */
  tables: TableDef[] = [];
  /** Charts floating over the cells. */
  charts: Chart[] = [];
  /** A dashboard sheet's tiles (null: an ordinary sheet of cells). */
  dashboard: Dashboard | null = null;
  /** Notes and comments, by cell. */
  notes = new Map<number, CellNote>();
  /** Data validation rules (what may be typed in some cells, and drop-down lists). */
  validations: Validation[] = [];
  /** Pictures, shapes and text boxes floating over the cells (drawn above the charts, the last on top). */
  objects: SheetObject[] = [];
  /** How the sheet prints (null: Excel's defaults). */
  pageSetup: PageSetup | null = null;
  /** What-If data tables: blocks of results worked out by trying values in an input cell. */
  dataTables: DataTable[] = [];
  /** PivotTables whose reports are in this sheet's cells. */
  pivots: PivotTable[] = [];
  /** Data > Group: the outline level of grouped rows and columns (1 to 7). */
  rowLevels = new Map<number, number>();
  colLevels = new Map<number, number>();
  /**
   * Hide Detail: the groups folded away, by their summary row (column), as bits by level (1 << level:
   * groups at two levels can share a summary row). Excel's collapsed. Kept while an outer group is
   * folded too, so Show Detail on it brings the inner groups back as they were.
   */
  rowFolded = new Map<number, number>();
  colFolded = new Map<number, number>();
  /** Where the summary rows and columns of the outline are (null: below and to the right, Excel's default). */
  outline: OutlineSettings | null = null;
  /** Insert > Sparklines: little charts in cells. */
  sparklines: SparklineGroup[] = [];
  /** View: Page Layout or Page Break Preview, gridlines and headings shown or hidden (null: Normal, both shown). */
  viewOpts: SheetViewOpts | null = null;
  /**
   * Conditional formatting worked out: `map` for the cells in use (to `lastRow`, `lastCol`) and
   * small ranges; `past`, when a rule marks empty cells on whole rows or columns, the empty cells
   * past them as they are drawn (kept until the values change).
   */
  private looks: { gen: number; rules: CondFormat[]; map: Map<number, CellLook>; lastRow: number; lastCol: number; past: Map<number, CellLook | undefined> | null; within: boolean } | null = null;
  /** Goes up each time the values are worked out again (all of them, or only those an edit changed). */
  valuesGen = 0;

  /** Worked out by Workbook.recalc: the value of every cell in use. */
  values = new Map<number, Value>();
  /** The formula each formula cell works out (its own, or its property column's). */
  formulas = new Map<number, string>();
  /** Calculated cells that read a chemistry engine failure, even when they display a fallback. */
  chemistryFailures = new Map<number, ChemistryEngineError>();
  /** The last row and column in use (−1 when the sheet is empty). */
  lastRow = -1;
  lastCol = -1;
  /** The last row with data outside property columns: property columns reach down to here. */
  lastDataRow = -1;
  /** Arrays spilled from formulas: the block each fills, by its formula's cell. */
  spills = new Map<number, Range>();
  /** The formula's cell that each spilled cell's value comes from. */
  spillOwner = new Map<number, number>();
  /** Arrays that couldn't spill (#SPILL!), and the cells they need. */
  spillWanted = new Map<number, Range>();
  /** The cells whose formula gives an array of one value (=SEQUENCE(1), a FILTER with one match): nothing spills, and A1# is the cell itself. */
  oneCellArrays = new Set<number>();

  constructor(public wb: Workbook, private named: string) {}

  get name(): string { return this.named; }
  set name(name: string) {
    this.named = name;
    this.wb.sheetRenamed();
  }

  // ---------------------------------------------------------------- reading

  cell(row: number, col: number): Cell | undefined {
    if (row < 0 || row >= MAX_ROWS || col < 0 || col >= MAX_COLS) return undefined;
    return this.cells.get(keyOf(row, col));
  }

  value(row: number, col: number): Value {
    if (row < 0 || row >= MAX_ROWS || col < 0 || col >= MAX_COLS) return null;
    return this.values.get(keyOf(row, col)) ?? null;
  }

  /** The engine failure a cell's result depends on, including cells filled by a spill. */
  chemistryFailureAt(key: number): ChemistryEngineError | undefined {
    const failure = this.chemistryFailures.get(this.spillOwner.get(key) ?? key);
    const value = this.values.get(key);
    return failure ?? (value instanceof ChemistryEngineError ? value : undefined);
  }

  /** The property column a cell is in, when it works out the column's formula (nothing typed over it). */
  defAt(row: number, col: number): ColumnDef | null {
    const def = this.colDefs.get(col);
    if (!def || row < def.firstRow || row > this.lastDataRow) return null;
    const c = this.cell(row, col);
    return c?.input || c?.structure ? null : def;
  }

  /** What the cell works out: its own input, or its property column's formula moved to its row. */
  effectiveInput(row: number, col: number): string | undefined {
    const c = this.cell(row, col);
    if (c?.input) return c.input;
    const def = this.defAt(row, col);
    return def ? shiftFormula(def.formula, row - def.firstRow, 0) : undefined;
  }

  /**
   * What a cell is edited as (the formula bar, the box in the cell, Find and Replace): its own
   * input, but a number shown as a date, as an Excel file holds one, is the date, and one shown as a
   * percentage is the percentage, as in Excel.
   */
  editInput(row: number, col: number): string | undefined {
    const input = this.effectiveInput(row, col);
    if (!input) return input;
    const fmt = this.styleAt(row, col)?.numFmt;
    const date = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(input.trim()) ? dateToEdit(Number(input), fmt) : null;
    // (a 0 is edited as 0% only where it isn't shown as a plain 0)
    return date ?? (Number(input) === 0 && showsPlainZero(fmt) ? null : percentToEdit(input, fmt)) ?? input;
  }

  /** True when a value has been typed over a property column's own formula. */
  isOverride(row: number, col: number): boolean {
    const def = this.colDefs.get(col);
    if (!def || row < def.firstRow) return false;
    const c = this.cell(row, col);
    if (!c?.input) return false;
    return normalizeFormula(c.input) !== normalizeFormula(shiftFormula(def.formula, row - def.firstRow, 0));
  }

  /**
   * The formatting that applies to a cell: its own when it has any (all of it, as a cell's format
   * is in Excel), else its column's, else the workbook's Normal style; a property column's under it.
   */
  styleAt(row: number, col: number): CellStyle | undefined {
    const def = this.colDefs.get(col);
    const defStyle = def && row >= def.firstRow ? def.style : undefined;
    const own = this.baseStyle(row, col);
    if (!defStyle || !own) return own ?? defStyle;
    // (one style object for each two, so that what is kept by a cell's look is found again)
    let by = this.propertyLooks.get(defStyle);
    if (!by) this.propertyLooks.set(defStyle, by = new WeakMap());
    let both = by.get(own);
    if (!both) by.set(own, both = mergeStyle(defStyle, own)!);
    return both;
  }
  private propertyLooks = new WeakMap<CellStyle, WeakMap<CellStyle, CellStyle>>();

  /** A cell's own formatting, or what it takes when it has none (its block's, its column's, or the Normal style). */
  baseStyle(row: number, col: number): CellStyle | undefined {
    return this.cell(row, col)?.style ?? this.rangeStyleAt(row, col) ?? this.lineStyle(row, col) ?? this.wb.normalStyle;
  }

  /** The formatting a new cell starts with outside formatted blocks: its row's, else its column's (Excel's order). */
  lineStyle(row: number, col: number): CellStyle | undefined {
    return this.rowStyles.get(row) ?? this.colStyles.get(col);
  }

  /** The formatting a formatted block keeps for a cell, when it is in one (the last block on top). */
  rangeStyleAt(row: number, col: number): CellStyle | undefined {
    const list = this.rangeStyles;
    const holds = (i: number) => inRange(list[i].range, row, col);
    if (list.length <= FEW_BLOCKS) {
      for (let i = list.length - 1; i >= 0; i--) if (holds(i)) return list[i].style;
      return undefined;
    }
    const { low, tall } = this.blocksByRow();
    let top = -1;
    for (const at of [low.get(Math.floor(row / BAND)), tall]) {
      if (at) for (let j = at.length - 1; j >= 0 && at[j] > top; j--) if (holds(at[j])) { top = at[j]; break; }
    }
    return top < 0 ? undefined : list[top].style;
  }

  /**
   * The formatted blocks by the rows they are in, for a sheet with thousands of them (one for every
   * other row of a banded table, say): the places in rangeStyles of those at most BAND rows high
   * under each band of rows they touch, and of the taller ones in one list.
   */
  private blocksByRow(): { of: RangeStyle[]; low: Map<number, number[]>; tall: number[] } {
    const of = this.rangeStyles;
    if (this.blockRows?.of === of) return this.blockRows;
    return (this.blockRows = { of, ...byRowBands(of.map((b) => b.range)) });
  }
  private blockRows: { of: RangeStyle[]; low: Map<number, number[]>; tall: number[] } | null = null;

  /** The formatted blocks a range meets. */
  private blocksOver(r: Range): RangeStyle[] {
    const list = this.rangeStyles;
    const first = Math.floor(r.r1 / BAND), last = Math.floor(r.r2 / BAND);
    if (list.length <= FEW_BLOCKS || last - first >= list.length) return list.filter((x) => rangesOverlap(x.range, r));
    const { low, tall } = this.blocksByRow();
    const at = new Set(tall);
    for (let b = first; b <= last; b++) for (const i of low.get(b) ?? []) at.add(i);
    return [...at].map((i) => list[i]).filter((x) => rangesOverlap(x.range, r));
  }

  /** What a cell typed into an empty one starts with: its block's formatting, else its row's, else its column's. */
  emptyStyle(row: number, col: number): CellStyle | undefined {
    return this.rangeStyleAt(row, col) ?? this.lineStyle(row, col);
  }

  /** The style a cell without one of its own needs to look at (row, col) as it did where it was, given what an empty cell there starts with (`look`); undefined where it needs none. */
  lookMoved(look: CellStyle | undefined, row: number, col: number): CellStyle | undefined {
    return sameStyle(look, this.emptyStyle(row, col)) ? undefined : look ?? this.plainLook;
  }

  /**
   * The style for a cell whose row (or, `across`, column) moved away with its look, or was taken out: that of an empty line in its
   * place, the look of the column it stays in or none, not that of the row filled whole here. Undefined where it needs none.
   */
  lookLeft(row: number, col: number, across = false): CellStyle | undefined {
    const filled = across ? this.colStyles.has(col) && !this.rowStyles.has(row) : this.rowStyles.has(row);
    return filled && !this.rangeStyleAt(row, col) ? (across ? undefined : this.colStyles.get(col)) ?? this.plainLook : undefined;
  }

  /** Show a temporary conditional-format preview without mutating `condFormats` (null clears it). */
  setCondFormatPreview(rules: CondFormat[] | null): void {
    this.condFormatPreview = rules;
  }

  /**
   * What conditional formatting does to a cell (worked out once per change of values or rules).
   * The empty cells past the cells in use are worked out as they are asked for (the cells drawn),
   * so a rule on whole columns that marks empty cells shades them down to the end of the sheet.
   */
  condLook(row: number, col: number): CellLook | undefined {
    const rules = this.condFormatPreview ?? this.condFormats;
    if (!rules.length) return undefined;
    if (!this.looks || this.looks.gen !== this.valuesGen || this.looks.rules !== rules) {
      const lastRow = Math.max(this.lastRow, this.lastDataRow), lastCol = this.lastCol;
      this.looks = { gen: this.valuesGen, rules, map: workOutLooks(rules, this.cfHost(), lastRow, lastCol), lastRow, lastCol, past: marksEmptyCellsPastUse(rules) ? new Map() : null, within: looksUpEmpties(rules, lastRow, lastCol) };
    }
    const k = keyOf(row, col);
    const L = this.looks;
    // (an empty cell past the cells in use, on a rule's whole rows or columns: one with only
    // formatting of its own is still empty; and one among them on a range too large to look at each cell of)
    if (L.past && (L.within || row > L.lastRow || col > L.lastCol) && this.emptyAt(row, col)) {
      if (L.past.has(k)) return L.past.get(k);
      // (a long scroll down keeps only the latest cells drawn)
      if (L.past.size > 50000) L.past.clear();
      const look = emptyCellLook(rules, this.cfHost(), row, col);
      L.past.set(k, look);
      return look;
    }
    return L.map.get(k);
  }

  /** Whether a cell holds nothing (no input, structure or value; formatting of its own may be there). */
  private emptyAt(row: number, col: number): boolean {
    const c = this.cells.get(keyOf(row, col));
    if (c?.input || c?.structure) return false;
    const v = this.values.get(keyOf(row, col));
    return v === undefined || v === null;
  }

  /** What conditional formatting reads of this sheet. */
  private cfHost(): CfHost {
    return {
      value: (r: number, c: number) => this.value(r, c),
      keyIn: (cells, over) => textCellKey(this, cells, over),
      formulaAt: (f: string, home: { row: number; col: number }, r: number, c: number) => this.wb.formulaAt(this, f, home, r, c),
      // (null where a quarter of them or more hold something: going through them all is quicker then)
      usedIn: (r: Range) => ((this.cells.size + this.values.size) * 4 > (r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1) ? null : [...new Set([...this.keysIn(r), ...[...this.values.keys()].filter((k) => inRange(r, rowOf(k), colOf(k)))])].filter((k) => !this.emptyAt(rowOf(k), colOf(k))).sort((a, b) => a - b)),
    };
  }

  /** The note or comment on a cell. */
  noteAt(row: number, col: number): CellNote | undefined {
    return this.notes.get(keyOf(row, col));
  }

  /** The data validation rule on a cell. */
  validationAt(row: number, col: number): Validation | undefined {
    return this.validations.length ? validationAt(this.validations, row, col) : undefined;
  }

  /** The table a cell is in, if any. */
  tableAt(row: number, col: number): TableDef | undefined {
    return this.tables.find((t) => inRange(t.range, row, col));
  }

  /** How many rows from `first` up to (not including) `row` are hidden. */
  private hiddenBetween(first: number, row: number): number {
    if (!this.hiddenSorted || this.hiddenSorted.changes !== this.hiddenRows.changes) {
      this.hiddenSorted = { changes: this.hiddenRows.changes, rows: [...this.hiddenRows.keys()].sort((a, b) => a - b) };
    }
    const rows = this.hiddenSorted.rows;
    const below = (x: number) => { let lo = 0, hi = rows.length; while (lo < hi) { const m = (lo + hi) >> 1; if (rows[m] < x) lo = m + 1; else hi = m; } return lo; };
    return row > first ? below(row) - below(first) : 0;
  }

  /** The look a table gives one of its cells, its stripes counted over the rows showing. */
  tableLookAt(t: TableDef, row: number, col: number): TableCellLook | null {
    return tableCellLook(t, row, col, this.hiddenRows.size ? (first, r) => this.hiddenBetween(first, r) : undefined);
  }

  /**
   * The formatting a cell shows: its table's look, then its own formatting, then conditional
   * formatting on top. (Saving uses styleAt: tables and rules are saved as themselves.)
   */
  shownStyleAt(row: number, col: number): CellStyle | undefined {
    let st = this.styleAt(row, col);
    const t = this.tables.length ? this.tableAt(row, col) : undefined;
    if (t) {
      const look = this.tableLookAt(t, row, col);
      if (look) st = mergeStyle(look as CellStyle, st);
    }
    const cf = this.condLook(row, col);
    if (cf && (cf.fill || cf.color || cf.bold !== undefined || cf.italic !== undefined || cf.underline !== undefined)) {
      st = mergeStyle(st, { fill: cf.fill, color: cf.color, bold: cf.bold, italic: cf.italic, underline: cf.underline });
    }
    return st;
  }

  /** The array a cell is part of (its formula's cell, or one it spilled into), with the block it fills. */
  spillAt(row: number, col: number): { row: number; col: number; range: Range; blocked?: true } | null {
    const k = keyOf(row, col);
    const anchor = this.spills.has(k) ? k : this.spillOwner.get(k);
    if (anchor !== undefined) return { row: rowOf(anchor), col: colOf(anchor), range: this.spills.get(anchor)! };
    const want = this.spillWanted.get(k);
    return want ? { row, col, range: want, blocked: true } : null;
  }

  /** The text a cell shows (numbers in its format). */
  shownText(row: number, col: number): string {
    return formatValue(this.value(row, col), this.styleAt(row, col)?.numFmt).text;
  }

  /** The merged block a cell belongs to, if any. */
  mergeAt(row: number, col: number): Range | null {
    const list = this.merges;
    if (list.length <= FEW_BLOCKS) {
      for (const m of list) if (inRange(m, row, col)) return m;
      return null;
    }
    if (this.mergeFind?.of !== list || this.mergeFind.count !== list.length) this.mergeFind = { of: list, count: list.length, at: mergeFinder(list) };
    return this.mergeFind.at(row, col);
  }
  /** Which merged block a cell is in (mergeFinder), for a sheet with many of them. */
  private mergeFind: { of: Range[]; count: number; at: (row: number, col: number) => Range | null } | null = null;

  /** Every cell in use within a range (keys), without visiting empty space. */
  keysIn(r: Range): number[] {
    const out: number[] = [];
    const r1 = Math.max(0, r.r1), c1 = Math.max(0, r.c1), r2 = Math.min(MAX_ROWS - 1, r.r2), c2 = Math.min(MAX_COLS - 1, r.c2);
    if (r1 > r2 || c1 > c2) return out;
    const bounded: Range = { r1, c1, r2, c2 };
    const span = (r2 - r1 + 1) * (c2 - c1 + 1);
    if (span <= this.cells.size * 2) {
      for (let row = r1; row <= r2; row++) for (let col = c1; col <= c2; col++) if (this.cells.has(keyOf(row, col))) out.push(keyOf(row, col));
    } else {
      for (const k of this.cells.keys()) if (inRange(bounded, rowOf(k), colOf(k))) out.push(k);
    }
    return out;
  }

  /** The range in use, as a block (null when empty). */
  usedRange(): Range | null {
    return this.lastRow < 0 ? null : { r1: 0, c1: 0, r2: this.lastRow, c2: this.lastCol };
  }

  /**
   * The table around a cell, as Excel's Ctrl+A and Filter find it: the block of filled cells
   * reaching it, bounded by empty rows and columns.
   */
  currentRegion(row: number, col: number): Range {
    const r: Range = { r1: row, c1: col, r2: row, c2: col };
    const filled = (rr: number, cc: number) => rr >= 0 && rr < MAX_ROWS && cc >= 0 && cc < MAX_COLS && (this.values.has(keyOf(rr, cc)) || !!this.cell(rr, cc)?.structure);
    // is anything filled on the line just outside one side (corners included)?
    const touches = (side: Side): boolean => {
      if (side === 'top' || side === 'bottom') {
        const rr = side === 'top' ? r.r1 - 1 : r.r2 + 1;
        if (rr < 0 || rr >= MAX_ROWS) return false;
        for (let cc = r.c1 - 1; cc <= r.c2 + 1; cc++) if (filled(rr, cc)) return true;
        return false;
      }
      const cc = side === 'left' ? r.c1 - 1 : r.c2 + 1;
      if (cc < 0 || cc >= MAX_COLS) return false;
      for (let rr = r.r1 - 1; rr <= r.r2 + 1; rr++) if (filled(rr, cc)) return true;
      return false;
    };
    // each side grows as far as it goes before the others are looked at: the same region as growing
    // a line at a time all round (it only ever grows), without scanning the long sides once per row
    // (a 20,000-row table took minutes; G5-28 review R01)
    for (let grew = true; grew; ) {
      grew = false;
      while (touches('bottom')) { r.r2++; grew = true; }
      while (touches('top')) { r.r1--; grew = true; }
      while (touches('right')) { r.c2++; grew = true; }
      while (touches('left')) { r.c1--; grew = true; }
    }
    return r;
  }

  // ---------------------------------------------------------------- changing (recorded for undo)

  private put<K, V>(field: MapField, map: Map<K, V>, key: K, value: V | undefined): void {
    const before = map.get(key);
    if (before === value) return;
    // (a cell above a column's remembered heading search changed: that column is searched afresh)
    if (field === 'cells' && this.headingMemo) {
      const k = key as unknown as number, m = this.headingMemo.cols.get(colOf(k));
      if (m && rowOf(k) < m.row) this.headingMemo.cols.delete(colOf(k));
    }
    if (value === undefined) map.delete(key);
    else map.set(key, value);
    this.wb.record({ sheet: this, field, key: key as unknown as number, before, after: value });
  }

  /** Edit ▸ Data Tools ▸ Remove Embedded Objects: the objects kept from Excel go (with Undo); how many there were. */
  removeOle(): number {
    const n = this.ole?.length ?? 0;
    if (n) this.assign('ole', undefined);
    return n;
  }

  /** Why Remove Embedded Objects can't run on this sheet (its menu item off, this as its tooltip), or null when it can (review F2b-R04). */
  get removeOleBlocked(): string | null {
    return this.ole?.length ? null : 'This sheet has no embedded objects';
  }

  private assign<F extends ValueField>(field: F, value: Sheet[F]): void {
    const before = this[field];
    if (before === value) return;
    (this as Record<string, unknown>)[field] = value;
    this.wb.record({ sheet: this, field, key: 0, before, after: value });
  }

  /** Replace a cell (undefined or an empty cell removes it). */
  setCell(row: number, col: number, cell: Cell | undefined): void {
    if (row < 0 || row >= MAX_ROWS || col < 0 || col >= MAX_COLS) return;
    // an empty cell set to the plain look stays where it would otherwise take its column's or the Normal style
    // (and over a formatted column, row or block, no look of its own and the plain look are not the
    // same for any cell: one shows what is under it; looked at only when it can matter)
    const old = this.cell(row, col), blank = isBlankCell(cell);
    const under = !!cell?.style !== !!old?.style || (blank && !!cell?.style)
      ? this.colStyles.has(col) || this.rowStyles.has(row) || !!this.wb.normalStyle || !!this.rangeStyleAt(row, col) : false;
    const next = blank && !(under && cell?.style) ? undefined : cell;
    if (sameCell(old, next) && !(under && !old?.style !== !next?.style)) return;
    // (the same formula with other formatting, a link…: what a file said of it still holds)
    if (old?.input?.startsWith('=') && next?.input === old.input && next.array?.rows === old.array?.rows && next.array?.cols === old.array?.cols) formulaCells.set(next, firstCell(old));
    this.put('cells', this.cells, keyOf(row, col), next);
    // Excel's fit was for what the row held: from now on the row fits what it holds here
    if (this.fittedRows.has(row)) this.put('fittedRows', this.fittedRows, row, undefined);
    // the used area grows straight away (recalc works it out exactly), so later steps of the same edit reach this cell
    if (next) { this.lastRow = Math.max(this.lastRow, row); this.lastCol = Math.max(this.lastCol, col); }
  }

  /**
   * Opening a file: put the same cells in `count` rows from `row` on (a row a file repeats, as an
   * OpenDocument table:number-rows-repeated), every copy holding the one Cell, so a row repeated a
   * million times costs a map entry per cell and nothing more. Only while a file is being built
   * (Workbook.build): nothing is recorded for undo.
   */
  loadRepeatedRows(row: number, count: number, cells: { col: number; cell: Cell }[]): void {
    if (!count || !cells.length) return;
    const list = cells.filter((x) => !isBlankCell(x.cell) || !!x.cell.style);
    for (let k = 0; k < count; k++) {
      const base = (row + k) * MAX_COLS;
      for (const { col, cell } of list) this.cells.set(base + col, cell);
    }
    if (list.length) {
      this.lastRow = Math.max(this.lastRow, row + count - 1);
      this.lastCol = Math.max(this.lastCol, ...list.map((x) => x.col));
      this.wb.loadedUnrecorded = true;
    }
  }

  /**
   * Type into a cell. The text replaces anything in it (a structure too); formatting stays, and a
   * format suggested by the typing is added. A number typed with a unit into a cell whose format
   * has another is converted to the cell's unit, or kept as text when it can't be (unitEntry).
   * `byHand`: what a person typed (typeInput), which also reads the unit of the column's heading
   * (unitEntryAt); what the program puts in (a file opened, a fill, a replace) reads only the format.
   */
  setInput(row: number, col: number, input: string, byHand = false): void {
    const old = this.cell(row, col);
    let style = old ? old.style : this.emptyStyle(row, col);
    // (only typing that starts as a number can carry a unit: anything else skips the format lookup)
    if (UNIT_START.test(input)) {
      const unit = byHand ? this.unitEntryAt(row, col, input) : unitEntry(input, this.styleAt(row, col)?.numFmt);
      input = unit.input;
      if (unit.numFmt) style = patchStyleWith(style ?? this.baseStyle(row, col), { numFmt: unit.numFmt });
    }
    const text = input.startsWith('=') ? normalizeFormula(input, this.wb.nameCase()) : input;
    this.setCell(row, col, { input: text || undefined, style: this.typedLook(row, col, text, style), link: old?.link });
  }

  /** The look `style` of a cell with the number format its typing suggests (12.5% a percentage, 2026-12-22 a date), where it has none of its own. */
  private typedLook(row: number, col: number, text: string, style: CellStyle | undefined): CellStyle | undefined {
    // (only text with a digit, or a formula, can suggest one: words are not read here)
    if (text[0] !== '=' && !/\d/.test(text)) return style;
    const { format } = readTyped(text);
    if (!format || this.styleAt(row, col)?.numFmt) return style;
    // (a pasted column of dates shares one look, rather than each cell having a copy)
    const base = style ?? this.baseStyle(row, col), last = this.lastTypedLook;
    if (last && last.base === base && last.format === format) return last.look;
    const look = patchStyleWith(base, { numFmt: format });
    this.lastTypedLook = { base, format, look };
    return look;
  }
  private lastTypedLook: { base: CellStyle | undefined; format: string; look: CellStyle | undefined } | null = null;

  /**
   * Text from another program put in a cell (by Paste Special too) is read as typing is: kept as
   * text in a cell formatted as Text, and a number with a unit converted to the unit the cell
   * shows (from its column or row too) or kept as text when it can't be (unitEntry); a date, a
   * time, a percentage or a number with a unit shows as one. Returns what the cell is to hold,
   * and its look `style` with the format that suggests.
   */
  foreignEntry(row: number, col: number, input: string, style: CellStyle | undefined): { input: string; style: CellStyle | undefined } {
    if (!input) return { input, style };
    // (text with line breaks turns Wrap Text on, as typing one with Alt+Enter does; a molfile becomes a structure)
    const asText = this.keepsText(row, col);
    if (input.trimEnd().includes('\n') && (asText || !input.startsWith('=')) && !/^M {2}END/m.test(input) && !(style ?? this.baseStyle(row, col))?.wrap) {
      style = patchStyleWith(style ?? this.baseStyle(row, col), { wrap: true });
    }
    if (asText) return { input: input.startsWith("'") ? input : `'${input}`, style };
    if (UNIT_START.test(input)) {
      const unit = this.unitEntryAt(row, col, input);
      input = unit.input;
      if (unit.numFmt) style = patchStyleWith(style ?? this.baseStyle(row, col), { numFmt: unit.numFmt });
    }
    return { input, style: this.typedLook(row, col, input, style) };
  }

  /** The heading searches of the edit in progress, by column (`headerUnit`; large pastes ask once per column, not once per cell). */
  private headingMemo: { edit: object; cols: Map<number, { row: number; unit: string | null; at: number }> } | null = null;

  /**
   * The unit named in this cell's column heading or row label, if any ("Yield (%)" → "%"): a
   * table's header; else the nearest text above it in its column, when that is a heading with a
   * label and a unit (up to 200 rows up: past that, a heading of another section could sit
   * between, so none is guessed); else a row label with its unit in brackets in the cell to its
   * left ("Target volume (mL)"); else the title of the plate it is a well of. Any other text above (a heading with no unit, a section's title,
   * a note such as "n.d.", a bare unit such as a sample called M) ends the search, so a heading
   * of a section further up is never taken; numbers, formulas and empty cells are passed.
   */
  headerUnit(row: number, col: number): string | null {
    const textOf = (inp: string | undefined): string | null => (!inp || inp.startsWith('=') ? null : inp.startsWith("'") ? inp.slice(1) : inp);
    const t = this.tableAt(row, col);
    // (with Header Row off the table keeps its columns' names: the unit is the one in the name, never that of a heading above the table)
    if (t && (t.header ? row > t.range.r1 : true)) {
      const h = t.header ? textOf(this.cell(t.range.r1, col)?.input) : t.columns?.[col - t.range.c1]?.name;
      return h ? headingUnit(h)?.unit ?? null : null;
    }
    const fromColumn = this.headingAbove(row, col);
    if (fromColumn) return fromColumn;
    // a row label: only "Label (unit)" (a bare unit to the left, such as a sample called M, is data)
    if (col > 0 && !this.styleAt(row, col - 1)?.borders?.bottom) {
      const h = textOf(this.cell(row, col - 1)?.input);
      const u = h && h.trimEnd().endsWith(')') ? headingUnit(h) : null;
      if (u && u.label) return u.unit;
    }
    return this.plateUnit(row, col);
  }

  /**
   * The unit in the title of a plate this cell is a well of ("Yield (%) in each well"): letters down its left side from A,
   * numbers across its top from 1, and the title in the corner they leave or right above it. Null for any other cell.
   */
  private plateUnit(row: number, col: number): string | null {
    const text = (r: number, c: number) => this.cell(r, c)?.input?.replace(/^'/, '').trim() ?? '';
    // (a plate has at most 48 columns and 32 rows, A to AF)
    let side = col, top = -1;
    // (a letter typed in a well, an X or an OK, is no row's: looked past)
    while (--side >= 0 && col - side <= 48) {
      const typed = text(row, side), letter = typed.toUpperCase();
      if (!/^(?:A?[A-Z]|a?[a-z])$/.test(typed)) continue;
      const nth = letter.length === 2 ? 26 + letter.charCodeAt(1) - 64 : letter.charCodeAt(0) - 64, t = row - nth;
      if (nth <= 32 && t >= 0 && text(t + 1, side).toUpperCase() === 'A' && text(t, side + 1) === '1' && text(t, col) === String(col - side)) { top = t; break; }
    }
    if (top < 0) return null;
    for (const r of [top, top - 1]) {
      const title = r < 0 ? '' : text(r, side);
      if (!title || title.length > 255 || title.startsWith('=')) continue;
      const units = [...title.matchAll(/\(([^()]+)\)/g)].map((m) => headingUnit(`x (${m[1]})`)?.unit).filter((u) => u !== undefined);
      // (a corner that names no unit, Plate 1 or Row, leaves it to the title above)
      if (units.length) return units.length === 1 ? units[0] : null;
    }
    return null;
  }

  /** The unit of the heading above a cell in its column (headerUnit), searched once per column in an edit. */
  private headingAbove(row: number, col: number): string | null {
    const REACH = 200;
    /** Rows from..to (going up): the first that ends the search, with the unit it names (null for other text). */
    const scan = (from: number, to: number): { at: number; unit: string | null } | null => {
      for (let r = Math.min(from, this.lastRow); r >= to; r--) {
        const inp = this.cell(r, col)?.input;
        if (!inp || inp.startsWith('=')) continue;
        const text = inp.startsWith("'") ? inp.slice(1) : inp;
        if (text.trimEnd().endsWith(')')) {
          const u = headingUnit(text);
          if (u?.label) return { at: r, unit: u.unit };
        }
        // a number, or a number with a unit (one kept as text because it couldn't be converted too),
        // is data; other text starting with a digit ("2. Follow-up", "2026 results") is a heading
        if (numberWithUnit(text) || (!inp.startsWith("'") && typeof readTyped(inp).value !== 'string')) continue;
        return { at: r, unit: null };
      }
      return null;
    };
    const edit = this.wb.openEdit;
    if (!edit) {
      const got = scan(row - 1, Math.max(0, row - 1 - REACH));
      return got?.unit ?? null;
    }
    if (this.headingMemo?.edit !== edit) this.headingMemo = { edit, cols: new Map() };
    const memo = this.headingMemo.cols;
    const m = memo.get(col);
    let got: { at: number; unit: string | null } | null;
    if (m && m.row < row && row - m.row <= REACH) {
      // the rows since the last search, then what that search found: one paste reads one heading
      // all the way down, however long (the reach is counted from where the edit's search began)
      got = scan(row - 1, m.row);
      if (!got && m.at >= 0) got = { at: m.at, unit: m.unit };
    } else got = scan(row - 1, Math.max(0, row - 1 - REACH));
    memo.set(col, { row, unit: got?.unit ?? null, at: got?.at ?? -1 });
    return got?.unit ?? null;
  }

  /**
   * Convert typed or pasted input with a unit to this cell's unit (from its format or, for a
   * plain number format or General, its heading). A plain number has no unit, so no heading is looked for.
   */
  unitEntryAt(row: number, col: number, input: string, numFmt = this.styleAt(row, col)?.numFmt): { input: string; numFmt?: string } {
    const plainNumber = /^\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?\s*$/.test(input);
    const own = numFmt ? formatUnit(numFmt) : null, heading = !plainNumber && (!numFmt || own === null) ? this.headerUnit(row, col) : null;
    // (a ratio, "1:10", in a cell of numbers with a unit: a time of day there would show, and count, as 0.049 M)
    if (numFmt && !/^general$/i.test(numFmt) && own !== undefined && (own ?? heading) !== null && /^\s*\d{1,4}(?::\d{1,4}){1,2}\s*$/.test(input)) return { input: `'${input}` };
    return unitEntry(typedAsShown(input, numFmt, own ?? heading), numFmt, heading);
  }

  /** Whether what is put in a cell is kept as text: the cell is formatted as Text (as Excel does, 00123 stays 00123 and a formula stays its own letters). */
  private keepsText(row: number, col: number): boolean {
    return this.styleAt(row, col)?.numFmt === '@';
  }

  /** The text for a cell, read as typing is: in a cell formatted as Text it stays what it is (an apostrophe is put before it). */
  setTyped(row: number, col: number, input: string): void {
    this.setInput(row, col, input !== '' && !input.startsWith("'") && this.keepsText(row, col) ? `'${input}` : input);
  }

  /** Type text into a cell with formatting on part of it (runs over the text, see rich-text.ts). */
  setRichInput(row: number, col: number, input: string, runs: TextRun[] | undefined, byHand = false): void {
    this.setInput(row, col, input, byHand);
    const cell = this.cell(row, col);
    const fit = runsOf({ input: cell?.input, runs });
    if (cell && fit) this.setCell(row, col, { ...cell, runs: fit });
  }

  /** What a person types into a cell: as setRichInput, with Excel's automatic percent entry in a cell formatted as a percentage (95 is 95%). */
  typeInput(row: number, col: number, input: string, runs?: TextRun[]): void {
    // a cell formatted as Text keeps what is typed as text, as in Excel (00123 stays 00123, a formula stays its own letters)
    if (input !== '' && !input.startsWith("'") && this.keepsText(row, col)) { this.setRichInput(row, col, `'${input}`, runs); return; }
    this.setRichInput(row, col, percentEntry(input, this.styleAt(row, col)?.numFmt), runs, true);
  }

  /** Link a cell somewhere (undefined takes its link off); its text and formatting stay. */
  setLink(row: number, col: number, link: string | undefined): void {
    const old = this.cell(row, col);
    this.setCell(row, col, { ...old, style: old ? old.style : this.emptyStyle(row, col), link });
  }

  /** Make a cell a compound (Data > Data Types > Compound), showing its name; undefined makes it plain text again. */
  setCompound(row: number, col: number, card: CompoundCard | undefined): void {
    const old = this.cell(row, col);
    if (card) this.setCell(row, col, { input: valueInput(card.name), style: old ? old.style : this.emptyStyle(row, col), link: old?.link, structure: old?.structure, compound: card });
    else if (old?.compound) this.setCell(row, col, { ...old, compound: undefined });
  }

  /** Put a drawing in a cell (null takes it out); `source` is the molfile it was read from, if any. */
  setStructure(row: number, col: number, contents: Contents | null, source?: Structure['source']): void {
    const old = this.cell(row, col);
    const empty = !contents || !contents.atoms.length && !contents.captions.length && !contents.arrows.length && !contents.shapes.length;
    this.setCell(row, col, { style: old ? old.style : this.emptyStyle(row, col), structure: empty ? undefined : makeStructure(contents!, source), link: old?.link });
  }

  /**
   * Change some formatting of every cell in a range, empty ones too (whole columns change the
   * column's formatting, whole rows the rows'). A block of more than SMALL_BLOCK cells keeps its empty
   * cells' formatting as one (a RangeStyle), as do whole rows any such block crosses.
   */
  patchStyle(r: Range, patch: Partial<CellStyle>): void {
    const wholeCols = r.r1 === 0 && r.r2 >= MAX_ROWS - 1, wholeRows = r.c1 === 0 && r.c2 >= MAX_COLS - 1;
    if (wholeCols) for (let c = r.c1; c <= Math.min(r.c2, MAX_COLS - 1); c++) this.put('colStyles', this.colStyles, c, this.lineLook(this.colStyles.get(c), (st) => patchStyleWith(st, patch)));
    // whole rows change the rows' formatting too
    if (wholeRows) {
      const rows = this.wholeRowsIn(r);
      // where a formatted column crosses the row, the cell keeps the column's formatting with the
      // row's change on it, as Excel does (rows over the whole sheet: the columns change themselves)
      if (!wholeCols) this.keepCrossings(rows, [...this.colStyles.keys()], (st) => patchStyleWith(st, patch), true);
      for (const row of rows) {
        this.put('rowStyles', this.rowStyles, row, this.lineLook(this.rowStyles.get(row), (st) => patchStyleWith(st, patch)));
      }
    } else if (wholeCols && this.rowStyles.size) {
      // whole columns crossing rows with their own formatting: the cells where they cross take it, as Excel does
      this.keepCrossings([...this.rowStyles.keys()], span(r.c1, Math.min(r.c2, MAX_COLS - 1)), (st) => patchStyleWith(st, patch));
    }
    // (the rows, columns and blocks change before the cells in use, which read what they show: so a
    // patch must hold values to set, never ones worked out from what is there; patchLineStyles and
    // patchEmpty take those)
    const small = this.smallBlock(r);
    if (!small) this.layRange(r, (st) => patchStyleWith(st, patch), wholeCols || wholeRows);
    const used = small ? r : this.clip(r);
    if (!used) return;
    const apply = (row: number, col: number) => {
      const c = this.cell(row, col);
      // (an empty cell shows its block's, row's or column's formatting, changed above)
      if (!c && !small && !this.defAt(row, col)) return;
      this.setCell(row, col, { ...c, style: this.ownStyle(row, col, patchStyleWith(this.baseStyle(row, col), patch)) });
    };
    const area = (used.r2 - used.r1 + 1) * (used.c2 - used.c1 + 1);
    if (!small && area > 4 * (this.cells.size + this.colDefs.size) + 1000) {
      // a wide block of a sparse sheet: only the places that hold a cell or a property column are visited, not every one
      const cols = new Set<number>();
      for (const c of this.colDefs.keys()) if (c >= used.c1 && c <= used.c2) cols.add(c);
      const at: number[] = [];
      for (const k of this.cells.keys()) { const r = rowOf(k), c = colOf(k); if (r >= used.r1 && r <= used.r2 && c >= used.c1 && c <= used.c2) at.push(k); }
      // (a property column shows something only down to the last row of data)
      for (let row = used.r1, last = Math.min(used.r2, this.lastDataRow); row <= last; row++) for (const c of cols) at.push(keyOf(row, c));
      for (const k of [...new Set(at)].sort((a, b) => a - b)) apply(rowOf(k), colOf(k));
      return;
    }
    for (let row = used.r1; row <= used.r2; row++) {
      for (let col = used.c1; col <= used.c2; col++) apply(row, col);
    }
  }

  /**
   * Whole rows crossing formatted columns (or whole columns crossing formatted rows) are about to
   * take a change in their own formatting: the empty cells where they cross keep the look they show
   * with the change on it, as Excel gives each a format of its own, since otherwise only the row's
   * look would show there. A few as cells; many (a row across a sheet formatted whole) as blocks, so
   * they don't count as cells in use out to the last column. Places in a formatted block are left
   * to what changes the block (layRange, patchEmpty). `rowsChange`: the rows are the ones changing
   * (else the columns); `few`: as cells (of a larger set of crossings, all of it counts).
   */
  private keepCrossings(rows: number[], cols: number[], change: (st: CellStyle | undefined) => CellStyle | undefined, rowsChange = false, few = rows.length * cols.length <= FEW_CROSSINGS): void {
    if (!rows.length || !cols.length) return;
    // what would show without this: the row's look after the change (the column's where the row then has none)
    const after = rowsChange ? (row: number) => this.lineLook(this.rowStyles.get(row), change) : (row: number) => this.rowStyles.get(row);
    const same = (row: number, col: number, next: CellStyle | undefined) => sameStyle(next, after(row) ?? this.colStyles.get(col));
    if (few) {
      for (const row of rows) for (const col of cols) {
        if (this.cell(row, col) || this.rangeStyleAt(row, col)) continue;
        const next = change(this.baseStyle(row, col));
        if (!same(row, col, next)) this.setCell(row, col, { style: this.ownStyle(row, col, next) });
      }
      return;
    }
    // rows alike side by side, and columns, are one block
    const alike = (list: number[], look: (i: number) => CellStyle | undefined): [number, number][] => runsIn(list).flatMap(([a, b]) => {
      const out: [number, number][] = [];
      for (let i = a, from = a; i <= b; i++) if (i === b || !sameStyle(look(i), look(i + 1))) { out.push([from, i]); from = i + 1; }
      return out;
    });
    const rowRuns = alike(rows, (row) => this.rowStyles.get(row)), colRuns = alike(cols, (col) => this.colStyles.get(col));
    // (all laid at once: each on its own reads and compares every block of the sheet)
    const lay: RangeStyle[] = [];
    for (const [r1, r2] of rowRuns) for (const [c1, c2] of colRuns) {
      const next = change(this.lineStyle(r1, c1) ?? this.wb.normalStyle);
      if (same(r1, c1, next)) continue;
      // (only the part no block is kept for yet)
      const free = this.blocksOver({ r1, c1, r2, c2 }).reduce<Range[]>((parts, x) => parts.flatMap((p) => rangeMinus(p, x.range)), [{ r1, c1, r2, c2 }]);
      for (const range of free) lay.push({ range, style: next ?? {} });
    }
    if (lay.length) this.setRangeStyles([...this.rangeStyles, ...lay]);
  }

  /**
   * Change some formatting of the empty cells of a range only (cells with formatting of their own
   * stay as they are): kept for the block as one when it is larger than SMALL_BLOCK cells. Whole
   * rows and columns change only the formatted blocks they cross (patchLineStyles changes theirs).
   */
  patchEmpty(r: Range, patch: Partial<CellStyle> | ((st: CellStyle) => Partial<CellStyle>)): void {
    // (a change worked out from what each cell or block shows, as Increase Indent's: from its own)
    const apply = (st: CellStyle | undefined) => patchStyleWith(st, typeof patch === 'function' ? patch(st ?? {}) : patch);
    if (this.smallBlock(r)) {
      for (let row = r.r1; row <= r.r2; row++) for (let col = r.c1; col <= r.c2; col++) if (!this.cell(row, col)) this.setCell(row, col, { style: this.ownStyle(row, col, apply(this.baseStyle(row, col))) });
      return;
    }
    // (whole rows and columns: only the blocks they cross; their own formatting is patchLineStyles')
    const wholeCols = r.r1 === 0 && r.r2 >= MAX_ROWS - 1, wholeRows = r.c1 === 0 && r.c2 >= MAX_COLS - 1;
    this.layRange(r, apply, wholeCols || wholeRows);
  }

  /**
   * Give every empty cell of a block this formatting, kept for the block as one, on top of what was
   * kept there (undefined: the plain look). Cells with formatting of their own keep it.
   */
  setRangeStyle(r: Range, style: CellStyle | undefined): void {
    const R: Range = { r1: r.r1, c1: r.c1, r2: Math.min(r.r2, MAX_ROWS - 1), c2: Math.min(r.c2, MAX_COLS - 1) };
    if (R.r2 < R.r1 || R.c2 < R.c1) return;
    this.cutLayer(R);
    // (the plain look where nothing lies under it is what the cells show already)
    const under = !!this.wb.normalStyle || [...this.colStyles.keys()].some((c) => c >= R.c1 && c <= R.c2) || [...this.rowStyles.keys()].some((row) => row >= R.r1 && row <= R.r2);
    if (style || under) this.setRangeStyles([...this.rangeStyles, { range: R, style: style ?? {} }]);
  }

  /**
   * A row's or column's own formatting after a change. It stands in place of the Normal style, so one with none
   * begins from that: the plain look ({}) when the change takes off all that Normal has.
   */
  private lineLook(had: CellStyle | undefined, change: (st: CellStyle | undefined) => CellStyle | undefined): CellStyle | undefined {
    const normal = this.wb.normalStyle, next = change(had ?? normal);
    return !had && sameStyle(next, normal) ? undefined : next ?? (normal ? {} : undefined);
  }

  /**
   * The formatting a cell keeps as its own after a change: the plain look ({}) when the change
   * takes everything off but a block's, its row's, its column's or the Normal style would otherwise show.
   */
  private ownStyle(row: number, col: number, st: CellStyle | undefined): CellStyle | undefined {
    return st ?? (this.rangeStyleAt(row, col) || this.lineStyle(row, col) || this.wb.normalStyle ? {} : undefined);
  }

  /**
   * Change a whole column's own formatting, and the formatting kept for blocks of empty cells in
   * it with it, so the change shows there too (the cells in use keep theirs).
   */
  patchColumn(col: number, patch: Partial<CellStyle>): void {
    this.put('colStyles', this.colStyles, col, this.lineLook(this.colStyles.get(col), (st) => patchStyleWith(st, patch)));
    // where it crosses rows with their own formatting, the cells there take the change on the row's, as in patchStyle
    this.keepCrossings([...this.rowStyles.keys()], [col], (st) => patchStyleWith(st, patch));
    this.layRange({ r1: 0, c1: col, r2: MAX_ROWS - 1, c2: col }, (st) => patchStyleWith(st, patch), true);
  }

  /** Blocks of a copied block put back at a place (relative to it, as copy keeps them), clipped to the sheet, on top. */
  private layBlocks(list: RangeStyle[] | undefined, at: { row: number; col: number }, clip?: Range): void {
    if (!list?.length) return;
    const add: RangeStyle[] = [];
    for (const b of list) {
      let R: Range = { r1: b.range.r1 + at.row, c1: b.range.c1 + at.col, r2: Math.min(b.range.r2 + at.row, MAX_ROWS - 1), c2: Math.min(b.range.c2 + at.col, MAX_COLS - 1) };
      if (clip) R = { r1: Math.max(R.r1, clip.r1), c1: Math.max(R.c1, clip.c1), r2: Math.min(R.r2, clip.r2), c2: Math.min(R.c2, clip.c2) };
      if (R.r1 <= R.r2 && R.c1 <= R.c2) add.push({ range: R, style: b.style });
    }
    if (add.length) this.setRangeStyles([...this.rangeStyles, ...add]);
  }

  /**
   * Whole columns copied (from the top), put onto columns from a row down (the Format Painter
   * clicked below the first row): each row from that one down takes the copied column's same row,
   * so a header row's look stays at the top, and the rest down to the end of the sheet takes the
   * copied column's own formatting; the rows above keep theirs. Only the rows in use are visited:
   * the column's own formatting changes, with the rows above held as they were, or (from far down)
   * the rows below keep it as a block.
   */
  pasteColumnsFrom(row: number, col: number, block: CellBlock, end = col + block.cols - 1): void {
    // (`end`: the block repeats across the columns to there, done as one batch: the blocks kept for
    // the rows above, the rows below, the copied blocks and the copied cells' own looks are gathered
    // over every column, side by side ones with the same look joined, and laid once, rather than a
    // growing list copied, or a cell made, for each of 16,384 columns)
    const n = MAX_ROWS - row;
    const last = Math.min(end, MAX_COLS - 1);
    if (!block.cols || last < col) return;
    const jOf = (C: number) => (C - col) % block.cols;
    const key = (st: CellStyle | undefined) => JSON.stringify(st ?? null);
    const nextKey = Array.from({ length: block.cols }, (_, j) => key(block.colStyles?.[j]));
    const changes = (C: number) => nextKey[jOf(C)] !== key(this.colStyles.get(C));
    // The rows above keep their look as blocks while the columns take the copied formatting, or
    // (from far down) the rows below take it as blocks while the columns keep theirs: whichever
    // needs fewer blocks (the fewer rows, unless the copied columns' looks alternate, so that the
    // blocks below can't be joined side by side)
    // (each counted in blocks: a run of columns with one look is one block for each run of rows
    // without their own formatting, as the rows with it show their own)
    const aboveRuns = this.unstyledRows({ r1: 0, c1: 0, r2: row - 1, c2: 0 });
    const belowAll = this.unstyledRows({ r1: row, c1: 0, r2: MAX_ROWS - 1, c2: 0 });
    let belowCount = 0, aboveCount = 0, prevBelow: string | null = null, prevAbove: string | null = null;
    for (let C = col; C <= last; C++) {
      const k = key(block.colStyles?.[jOf(C)] ?? this.wb.normalStyle);
      if (k !== prevBelow) { belowCount++; prevBelow = k; }
      const a = changes(C) ? key(this.colStyles.get(C) ?? this.wb.normalStyle) : null;
      if (a !== null && a !== prevAbove) aboveCount++;
      prevAbove = a;
    }
    // (a side with very many blocks, from columns whose looks alternate and many runs of rows, is laid
    // packed instead: one block a span of columns over all its rows, and each row with its own
    // formatting laid back on top across the columns, so the blocks grow with the columns plus the
    // rows, not with the columns times the rows; what shows is the same)
    const PACK_OVER = 20_000;
    const ownRowsIn = (r1: number, r2: number) => [...this.rowStyles.keys()].filter((r) => r >= r1 && r <= r2).sort((x, y) => x - y);
    const aboveOwn = ownRowsIn(0, row - 1), belowOwn = ownRowsIn(row, MAX_ROWS - 1);
    const abovePacked = aboveCount * aboveRuns.length > PACK_OVER && aboveCount + aboveOwn.length < aboveCount * aboveRuns.length;
    const belowPacked = belowCount * belowAll.length > PACK_OVER && belowCount + belowOwn.length < belowCount * belowAll.length;
    const aboveBlocks = abovePacked ? aboveCount + aboveOwn.length : aboveCount * aboveRuns.length;
    const belowBlocks = belowPacked ? belowCount + belowOwn.length : belowCount * belowAll.length;
    // (from near the top the columns take the copied formatting unless that needs more blocks; from far down, only when it needs fewer)
    const fromTop = row <= MAX_ROWS / 2 ? aboveBlocks <= belowBlocks : aboveBlocks < belowBlocks;
    const belowRuns = fromTop ? [] : belowPacked ? [{ r1: row, c1: 0, r2: MAX_ROWS - 1, c2: 0 }] : belowAll;
    const keysAbove = new Map<number, number[]>();
    if (fromTop && row > 0) for (const k of this.keysIn({ r1: 0, c1: col, r2: row - 1, c2: last })) { const c = colOf(k); const list = keysAbove.get(c); if (list) list.push(k); else keysAbove.set(c, [k]); }
    type Laid = { range: Range; style: CellStyle | undefined };
    const above: Laid[] = [], below: Laid[] = [], laid: Laid[] = [], own: Laid[] = [];
    // (a column's block beside the last one gathered, on the same rows with the same look, joins it)
    const join = (list: Laid[], r: Range, style: CellStyle | undefined) => {
      const prev = list.length ? list[list.length - 1] : undefined;
      if (prev && prev.range.r1 === r.r1 && prev.range.r2 === r.r2 && prev.range.c2 + 1 === r.c1 && (prev.style === style || JSON.stringify(prev.style) === JSON.stringify(style))) prev.range = { ...prev.range, c2: r.c2 };
      else list.push({ range: r, style });
    };
    // (the blocks for the rows above or below: side by side columns with the same look are one span,
    // laid as one block for each run of rows when the span ends, so every run joins across the
    // columns, not only the last, and each column is looked at once, not once for each run)
    const spans = (runs: Range[], list: Laid[]) => {
      let c1 = -1, c2 = -1, st: CellStyle | undefined, k = '';
      const flush = () => { if (c1 >= 0) for (const r of runs) list.push({ range: { ...r, c1, c2 }, style: st }); c1 = -1; };
      const add = (C: number, style: CellStyle | undefined) => {
        const kk = key(style);
        if (c1 >= 0 && c2 + 1 === C && kk === k) { c2 = C; return; }
        flush();
        c1 = c2 = C; st = style; k = kk;
      };
      return { add, flush };
    };
    const aboveSpans = spans(abovePacked && row > 0 ? [{ r1: 0, c1: 0, r2: row - 1, c2: 0 }] : aboveRuns, above), belowSpans = spans(belowRuns, below);
    // (the rows with their own formatting laid back on top of a packed side, runs of rows with one look as one block)
    const ownBack = (rows: number[], list: Laid[]) => {
      for (const r of rows) {
        const st = this.rowStyles.get(r);
        const prev = list.length ? list[list.length - 1] : undefined;
        if (prev?.range.r2 === r - 1 && prev.range.c1 === col && prev.range.c2 === last && key(prev.style) === key(st)) prev.range = { ...prev.range, r2: r };
        else list.push({ range: { r1: r, c1: col, r2: r, c2: last }, style: st });
      }
    };
    // each cell from the row down takes the copied column's cell's own formatting, or none: only the
    // copied cells with formatting and the cells in use are visited (found once for every column,
    // not by a search of the sheet per column)
    // (a copied cell whose formatting is just its column's, shown here by the column's formatting or
    // the block kept below, is not copied into every column: only one on a row with its own
    // formatting, or under a copied block, or that differs, is)
    const held = Math.max(0, Math.min(n, block.cells.length - row));
    const styled = Array.from({ length: block.cols }, (_, j) => {
      const out: number[] = [];
      for (let i = 0; i < held; i++) {
        const st = block.cells[row + i]?.[j]?.style;
        if (st === undefined) continue;
        const R = row + i;
        if (this.rowStyles.has(R) || block.blocks?.some((b) => b.range.c1 <= j && b.range.c2 >= j && b.range.r1 <= R && b.range.r2 >= R) || key(st) !== nextKey[j]) out.push(i);
      }
      return out;
    });
    const keeps = styled.map((list) => new Set(list));
    const keysBelow = new Map<number, number[]>();
    for (const k of this.keysIn({ r1: row, c1: col, r2: MAX_ROWS - 1, c2: last })) { const c = colOf(k); const list = keysBelow.get(c); if (list) list.push(k); else keysBelow.set(c, [k]); }
    // (the copied cells' formatting takes the place of what was kept for the empty cells there)
    this.cutLayer({ r1: row, c1: col, r2: MAX_ROWS - 1, c2: last });
    for (let C = col; C <= last; C++) {
      const j = jOf(C);
      const next = block.colStyles?.[j];
      // the rows above stay as they look (the fewer rows of the two are kept as a block)
      if (fromTop && changes(C)) {
        for (const k of keysAbove.get(C) ?? []) {
          const c = this.cells.get(k)!;
          const st = this.baseStyle(rowOf(k), C);
          if (!c.style && st) this.setCell(rowOf(k), C, { ...c, style: st });
        }
        const old = this.colStyles.get(C) ?? this.wb.normalStyle;
        // (under any blocks there, which stay on top; rows with their own formatting show it still)
        if (old || next) aboveSpans.add(C, old ?? {});
        this.setColStyle(C, next);
      }
      // (a cell in use takes the copied cell's own look, or none; the empty cells take it from the
      // blocks laid below)
      for (const k of keysBelow.get(C) ?? []) {
        const i = rowOf(k) - row;
        this.setCell(rowOf(k), C, { ...this.cells.get(k), style: keeps[j].has(i) ? block.cells[row + i][j]!.style : undefined });
      }
      if (belowRuns.length) belowSpans.add(C, next ?? this.wb.normalStyle);
      // (the copied blocks stay on their own rows, as far as they reach below the row)
      for (const b of block.blocks ?? []) {
        if (b.range.c1 > j || b.range.c2 < j) continue;
        const r1 = Math.max(b.range.r1, row), r2 = Math.min(b.range.r2, MAX_ROWS - 1);
        if (r1 <= r2) join(laid, { r1, c1: C, r2, c2: C }, b.style);
      }
    }
    aboveSpans.flush();
    belowSpans.flush();
    if (abovePacked && above.length) ownBack(aboveOwn, above);
    if (belowPacked && below.length) ownBack(belowOwn, below);
    // the copied cells' own looks, row by row, as blocks across the columns: a run of columns with
    // the same look is one block (one picked column with 300 cells formatted on their own is 300
    // blocks across the sheet, not 300 cells in each of its 16,384 columns)
    // (a row whose copied looks change from column to column is a block for each run of columns: with
    // many such rows, as rows formatted on their own under columns whose looks alternate, that is
    // millions, which no few blocks can show, so past OWN_MAX blocks in all such a row's empty cells
    // show what the row shows (its own formatting, or its column's), as other empty cells on rows with
    // formatting of their own do; its cells in use still take the copied looks above)
    const OWN_MAX = 2 * MAX_COLS;
    const ownRows = [...new Set(styled.flat())].sort((x, y) => x - y);
    for (const i of ownRows) {
      const looks = Array.from({ length: block.cols }, (_, j) => (keeps[j].has(i) ? block.cells[row + i][j]!.style : undefined));
      const keys = looks.map((st, j) => (keeps[j].has(i) ? key(st) : null));
      const R = row + i;
      // (one look in every column: one block)
      if (keys.every((k) => k !== null && k === keys[0])) { own.push({ range: { r1: R, c1: col, r2: R, c2: last }, style: looks[0] }); continue; }
      // (the runs in one repeat of the copied columns, times the repeats: about the blocks this row needs)
      let runs = 0;
      for (let j = 0; j < block.cols; j++) if (keys[j] !== null && (j === 0 || keys[j] !== keys[j - 1])) runs++;
      if (own.length + runs * Math.ceil((last - col + 1) / block.cols) > OWN_MAX) continue;
      let start = -1, at: string | null = null;
      for (let C = col; C <= last + 1; C++) {
        const k = C <= last ? keys[jOf(C)] : null;
        if (k === at && C <= last) continue;
        if (at !== null) own.push({ range: { r1: R, c1: start, r2: R, c2: C - 1 }, style: looks[jOf(start)] });
        start = C; at = k;
      }
    }
    if (above.length) this.setRangeStyles([...above.map((b) => ({ range: b.range, style: b.style ?? {} })), ...this.rangeStyles]);
    // (laid at once, as setRangeStyle lays each: the rows below were cleared of blocks above, and the
    // plain look goes only where a column's own formatting or the Normal style lies under it; the
    // runs below have no row formatting of their own)
    if (below.length) {
      const cols = [...this.colStyles.keys()];
      const under = (r: Range) => !!this.wb.normalStyle || (r.c2 - r.c1 < cols.length ? Array.from({ length: r.c2 - r.c1 + 1 }, (_, i) => r.c1 + i).some((x) => this.colStyles.has(x)) : cols.some((x) => x >= r.c1 && x <= r.c2));
      const add = below.filter((b) => b.style || under(b.range));
      if (add.length) this.setRangeStyles([...this.rangeStyles, ...add.map((b) => ({ range: b.range, style: b.style ?? {} }))]);
    }
    // (a copied cell with its own formatting, the plain look included, keeps it over a block laid on
    // it, as in paste: its own look's block goes on top)
    if (laid.length || own.length) this.setRangeStyles([...this.rangeStyles, ...laid.map((b) => ({ range: b.range, style: b.style ?? {} })), ...own.map((b) => ({ range: b.range, style: b.style ?? {} }))]);
  }


  /** A block cut into the runs of rows that have no formatting of their own (rows' own formatting shows over their columns'). */
  private unstyledRows(r: Range): Range[] {
    const styled = [...this.rowStyles.keys()].filter((row) => row >= r.r1 && row <= r.r2).sort((a, b) => a - b);
    const out: Range[] = [];
    let from = r.r1;
    for (const row of styled) { if (row > from) out.push({ ...r, r1: from, r2: row - 1 }); from = row + 1; }
    if (from <= r.r2) out.push({ ...r, r1: from });
    return out;
  }

  /** Put the formatting kept for blocks of empty cells (the last on top). */
  setRangeStyles(list: RangeStyle[]): void {
    this.assign('rangeStyles', list);
  }

  /**
   * Give the empty cells of a block the formatting `next` makes of what each shows now, kept as
   * blocks. With `onlyKept`, only where a block's formatting is already kept (whole rows and
   * columns, whose own formatting takes the rest). The block is cut where what it shows changes
   * (at the edges of other blocks and at formatted rows and columns), so each part is worked out once.
   */
  private layRange(r: Range, next: (st: CellStyle | undefined) => CellStyle | undefined, onlyKept: boolean): void {
    const R: Range = { r1: r.r1, c1: r.c1, r2: Math.min(r.r2, MAX_ROWS - 1), c2: Math.min(r.c2, MAX_COLS - 1) };
    const over = this.rangeStyles.filter((x) => rangesOverlap(x.range, R));
    if (onlyKept && !over.length) return;
    const xs = new Set([R.c1, R.c2 + 1]), ys = new Set([R.r1, R.r2 + 1]);
    const cut = (set: Set<number>, v: number, lo: number, hi: number) => { if (v > lo && v <= hi) set.add(v); };
    for (const x of over) {
      cut(xs, x.range.c1, R.c1, R.c2); cut(xs, x.range.c2 + 1, R.c1, R.c2);
      cut(ys, x.range.r1, R.r1, R.r2); cut(ys, x.range.r2 + 1, R.r1, R.r2);
    }
    if (!onlyKept) {
      // (lines side by side with the same formatting are one part: thousands of rows by thousands of columns, each with its own, made millions)
      const looks = new Map<CellStyle, string>(), look = (st: CellStyle | undefined) => { if (!st) return ''; let k = looks.get(st); if (k === undefined) looks.set(st, (k = JSON.stringify(st))); return k; };
      const lines = (set: Set<number>, styles: ReadonlyMap<number, CellStyle>, lo: number, hi: number) => {
        for (const [k, st] of styles) {
          if (k < lo || k > hi) continue;
          if (look(styles.get(k - 1)) !== look(st)) cut(set, k, lo, hi);
          if (look(styles.get(k + 1)) !== look(st)) cut(set, k + 1, lo, hi);
        }
      };
      lines(xs, this.colStyles, R.c1, R.c2);
      lines(ys, this.rowStyles, R.r1, R.r2);
    }
    const X = [...xs].sort((a, b) => a - b), Y = [...ys].sort((a, b) => a - b);
    // (each formatting worked out once, not again for each of the thousands of parts that have it)
    const known = new Map<CellStyle | undefined, { style: CellStyle; key: string; set: boolean }>();
    const after = (under: CellStyle | undefined) => {
      let got = known.get(under);
      if (!got) { const style = next(under) ?? {}; known.set(under, (got = { style, key: JSON.stringify(style), set: hasStyle(style) })); }
      return got;
    };
    // (the block on top of each part, by the blocks that start and end at each band of rows: looked up part by part, thousands of blocks took seconds)
    const atX = new Map(X.map((x, i) => [x, i])), atY = new Map(Y.map((y, j) => [y, j]));
    const spans = over.map(({ range: g }) => ({ i1: atX.get(Math.max(g.c1, R.c1))!, i2: atX.get(Math.min(g.c2, R.c2) + 1)!, j1: atY.get(Math.max(g.r1, R.r1))!, j2: atY.get(Math.min(g.r2, R.r2) + 1)! }));
    const starts = new Map<number, number[]>();
    spans.forEach((sp, k) => { const l = starts.get(sp.j1); if (l) l.push(k); else starts.set(sp.j1, [k]); });
    let here: number[] = [];
    // each part's new formatting, a band of rows at a time, parts side by side with the same joined
    const bands: { r1: number; r2: number; parts: { c1: number; c2: number; style: CellStyle; key: string }[] }[] = [];
    for (let j = 0; j < Y.length - 1; j++) {
      const parts: { c1: number; c2: number; style: CellStyle; key: string }[] = [];
      here = here.filter((k) => spans[k].j2 > j);
      const more = starts.get(j);
      if (more) here = [...here, ...more].sort((a, b) => a - b);
      const tops = new Array<CellStyle | undefined>(X.length - 1);
      for (const k of here) tops.fill(over[k].style, spans[k].i1, spans[k].i2);
      for (let i = 0; i < X.length - 1; i++) {
        const had = tops[i];
        if (!had && onlyKept) continue;
        const under = had ?? this.lineStyle(Y[j], X[i]) ?? this.wb.normalStyle;
        const { style, key, set } = after(under);
        // (nothing to keep where nothing was and nothing is set)
        if (!had && !under && !set) continue;
        const last = parts[parts.length - 1];
        if (last && last.c2 === X[i] - 1 && last.key === key) last.c2 = X[i + 1] - 1;
        else parts.push({ c1: X[i], c2: X[i + 1] - 1, style, key });
      }
      bands.push({ r1: Y[j], r2: Y[j + 1] - 1, parts });
    }
    // parts in the same columns in bands one under another are one block
    const made: { range: Range; style: CellStyle; key: string }[] = [];
    let open = new Map<string, { range: Range; style: CellStyle; key: string }>();
    for (const b of bands) {
      const next2 = new Map<string, { range: Range; style: CellStyle; key: string }>();
      for (const p of b.parts) {
        const id = `${p.c1},${p.c2},${p.key}`;
        const o = open.get(id);
        if (o && o.range.r2 === b.r1 - 1) { o.range.r2 = b.r2; next2.set(id, o); continue; }
        const m = { range: { r1: b.r1, c1: p.c1, r2: b.r2, c2: p.c2 }, style: p.style, key: p.key };
        made.push(m);
        next2.set(id, m);
      }
      open = next2;
    }
    // blocks wholly under the new ones are gone
    const list = [...this.rangeStyles.filter((x) => !within(x.range, R)), ...made.map(({ range, style }) => ({ range, style }))];
    const keys = new Map<CellStyle, string>(), text = (st: CellStyle) => { let k = keys.get(st); if (k === undefined) keys.set(st, (k = JSON.stringify(st))); return k; };
    if (list.length !== this.rangeStyles.length || list.some((x, i) => !sameRange(x.range, this.rangeStyles[i].range) || text(x.style) !== text(this.rangeStyles[i].style))) this.setRangeStyles(list);
  }

  /** Take the kept formatting of empty cells off a block (what is outside it stays). */
  private cutLayer(r: Range): void {
    if (!this.rangeStyles.some((x) => rangesOverlap(x.range, r))) return;
    const out: RangeStyle[] = [];
    for (const x of this.rangeStyles) for (const part of rangeMinus(x.range, r)) out.push(part === x.range ? x : { range: part, style: x.style });
    this.setRangeStyles(out);
  }

  /**
   * The rows of a block of whole rows that take its formatting as their own: every one, but for the
   * whole sheet only those with their own already (the columns take the rest), and for a run of more
   * than SMALL_BLOCK rows (rows 2 to the foot of the sheet) those down to the last in use and those
   * with their own, so no million rows are formatted one by one.
   */
  wholeRowsIn(r: Range): number[] {
    const r2 = Math.min(r.r2, MAX_ROWS - 1);
    const own = () => [...this.rowStyles.keys()].filter((row) => row >= r.r1 && row <= r2).sort((a, b) => a - b);
    if (r.r1 === 0 && r.r2 >= MAX_ROWS - 1) return own();
    if (r2 - r.r1 + 1 <= SMALL_BLOCK) return Array.from({ length: r2 - r.r1 + 1 }, (_, i) => r.r1 + i);
    const last = Math.min(r2, Math.max(this.lastRow, this.lastDataRow));
    const rows = new Set<number>(own());
    for (let row = r.r1; row <= last; row++) rows.add(row);
    return [...rows].sort((a, b) => a - b);
  }

  /**
   * A change worked out from each line's own formatting (Increase Indent: one more than each has),
   * for the whole rows and whole columns of a block: their own formatting changes, as patchStyle
   * changes it for a fixed change. (patchEmpty first: it changes the blocks kept already, and the
   * ones made here where rows and columns cross have the change.)
   */
  patchLineStyles(r: Range, change: (st: CellStyle) => Partial<CellStyle>): void {
    const wholeCols = r.r1 === 0 && r.r2 >= MAX_ROWS - 1, wholeRows = r.c1 === 0 && r.c2 >= MAX_COLS - 1;
    const next = (st: CellStyle | undefined) => patchStyleWith(st, change(st ?? {}));
    if (wholeRows && !wholeCols) this.keepCrossings(this.wholeRowsIn(r), [...this.colStyles.keys()], next, true);
    else if (wholeCols && !wholeRows) this.keepCrossings([...this.rowStyles.keys()], span(r.c1, Math.min(r.c2, MAX_COLS - 1)), next);
    if (r.r1 === 0 && r.r2 >= MAX_ROWS - 1) {
      for (let c = r.c1; c <= Math.min(r.c2, MAX_COLS - 1); c++) this.put('colStyles', this.colStyles, c, this.lineLook(this.colStyles.get(c), next));
    }
    if (r.c1 === 0 && r.c2 >= MAX_COLS - 1) {
      for (const row of this.wholeRowsIn(r)) this.put('rowStyles', this.rowStyles, row, this.lineLook(this.rowStyles.get(row), next));
    }
  }

  /** A block small enough that each of its cells takes formatting of its own, empty ones too (not whole rows or columns). */
  private smallBlock(r: Range): boolean {
    const wholeCols = r.r1 === 0 && r.r2 >= MAX_ROWS - 1, wholeRows = r.c1 === 0 && r.c2 >= MAX_COLS - 1;
    return !wholeCols && !wholeRows && (r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1) <= SMALL_BLOCK;
  }

  /** Borders round and inside a range, as Excel's border button sets them. */
  setBorders(r: Range, how: 'all' | 'outside' | 'none' | 'bottom' | 'top' | 'thick-bottom' | 'top-bottom', style: BorderStyle = 'thin'): void {
    const b: Border = { style };
    // the whole of a block, empty cells too, as patchStyle formats it; along whole rows or columns
    // only as far as the cells in use, but always the block's own first row and column, so its
    // top, left and (for rows) bottom edges are drawn
    const wholeCols = r.r1 === 0 && r.r2 >= MAX_ROWS - 1, wholeRows = r.c1 === 0 && r.c2 >= MAX_COLS - 1;
    const small = this.smallBlock(r);
    // (what each cell takes. Whole rows: as far down as the cells in use, and the block's last row for its bottom edge;
    // the rows' own formatting takes the rest; read before the cells where the lines cross are kept,
    // which are not in use)
    const used: Range = {
      r1: r.r1, c1: r.c1,
      r2: wholeCols || wholeRows ? Math.min(r.r2, Math.max(this.lastRow, this.lastDataRow, r.r1)) : r.r2,
      c2: wholeRows ? Math.min(r.c2, Math.max(this.lastCol, r.c1)) : r.c2,
    };
    const sidesAt = (row: number, col: number): Partial<Record<Side, Border | undefined>> => {
      const sides: Partial<Record<Side, Border | undefined>> = {};
      if (how === 'none') Object.assign(sides, { top: undefined, right: undefined, bottom: undefined, left: undefined });
      else if (how === 'all') Object.assign(sides, { top: b, right: b, bottom: b, left: b });
      else {
        if ((how === 'outside' || how === 'top' || how === 'top-bottom') && row === r.r1) sides.top = b;
        if ((how === 'outside' || how === 'bottom' || how === 'top-bottom') && row === r.r2) sides.bottom = b;
        if (how === 'thick-bottom' && row === r.r2) sides.bottom = { style: 'medium' };
        if (how === 'outside' && col === r.c1) sides.left = b;
        if (how === 'outside' && col === r.c2) sides.right = b;
      }
      return sides;
    };
    const withSides = (st: CellStyle | undefined, sides: Partial<Record<Side, Border | undefined>>) =>
      patchStyleWith({ ...st, borders: undefined }, { borders: { ...st?.borders, ...sides } as Partial<Record<Side, Border>> });
    // whole columns: the columns' own formatting takes the sides that run down them, so cells typed later show them
    if (wholeCols && (how === 'all' || how === 'none' || how === 'outside')) {
      for (let col = r.c1; col <= Math.min(r.c2, MAX_COLS - 1); col++) {
        const sides: Partial<Record<Side, Border | undefined>> = {};
        if (how === 'none') Object.assign(sides, { top: undefined, right: undefined, bottom: undefined, left: undefined });
        else if (how === 'all') Object.assign(sides, { top: b, right: b, bottom: b, left: b });
        else { if (col === r.c1) sides.left = b; if (col === r.c2) sides.right = b; }
        if (!Object.keys(sides).length) continue;
        // (over the whole sheet the rows take all four sides, or none, themselves below, but not an outside border's left and right ones)
        if (!wholeRows || (how === 'outside' && col === 0)) this.keepCrossings([...this.rowStyles.keys()], [col], (st) => withSides(st, sides));
        // (the right one is kept as a block of empty cells, so the sheet isn't in use as far as its last column)
        else if (how === 'outside' && this.rowStyles.size) {
          let r1 = MAX_ROWS, r2 = 0;
          for (const row of this.rowStyles.keys()) { r1 = Math.min(r1, row); r2 = Math.max(r2, row); }
          this.layRange({ r1, c1: col, r2, c2: col }, (st) => withSides(st, sides), false);
        }
        this.put('colStyles', this.colStyles, col, this.lineLook(this.colStyles.get(col), (st) => withSides(st, sides)));
      }
    }
    // whole rows: the rows' own formatting takes the sides that run along them (all, none, or the
    // block's top and bottom edges)
    if (wholeRows) {
      const rows = this.wholeRowsIn(r);
      // (the last of many rows too, for the block's bottom edge)
      if (!wholeCols && how !== 'all' && how !== 'none' && how !== 'top' && r.r2 < MAX_ROWS && !rows.includes(r.r2)) rows.push(r.r2);
      // where formatted columns cross them, the cells take the borders on the column's look, as in
      // patchStyle (the first and last rows and columns of the block have sides of their own)
      if (!wholeCols) {
        const cols = [...this.colStyles.keys()], few = rows.length * cols.length <= FEW_CROSSINGS;
        const parts = (list: number[], lo: number, hi: number) => [list.filter((i) => i === lo), list.filter((i) => i !== lo && i !== hi), hi === lo ? [] : list.filter((i) => i === hi)];
        for (const rs of parts(rows, r.r1, r.r2)) for (const cs of parts(cols, 0, MAX_COLS - 1)) {
          if (!rs.length || !cs.length) continue;
          const sides = sidesAt(rs[0], cs[0]);
          if (Object.keys(sides).length) this.keepCrossings(rs, cs, (st) => withSides(st, sides), true, few);
        }
      }
      for (const row of rows) {
        const sides: Partial<Record<Side, Border | undefined>> = {};
        if (how === 'none') Object.assign(sides, { top: undefined, right: undefined, bottom: undefined, left: undefined });
        else if (how === 'all') Object.assign(sides, { top: b, right: b, bottom: b, left: b });
        else {
          if ((how === 'outside' || how === 'top' || how === 'top-bottom') && row === r.r1) sides.top = b;
          if ((how === 'outside' || how === 'bottom' || how === 'top-bottom') && row === r.r2) sides.bottom = b;
          if (how === 'thick-bottom' && row === r.r2) sides.bottom = { style: 'medium' };
        }
        if (!Object.keys(sides).length) continue;
        this.put('rowStyles', this.rowStyles, row, this.lineLook(this.rowStyles.get(row), (st) => withSides(st, sides)));
      }
    }
    // a large block keeps its empty cells' borders as blocks: its edges and its inside each have the
    // same sides all along (whole rows and columns change only blocks kept already)
    if (!small) {
      const bands = (lo: number, hi: number): [number, number][] => (lo === hi ? [[lo, lo]] : hi - lo === 1 ? [[lo, lo], [hi, hi]] : [[lo, lo], [lo + 1, hi - 1], [hi, hi]]);
      for (const [r1, r2] of bands(r.r1, Math.min(r.r2, MAX_ROWS - 1))) {
        for (const [c1, c2] of bands(r.c1, Math.min(r.c2, MAX_COLS - 1))) {
          const sides = sidesAt(r1, c1);
          if (Object.keys(sides).length) this.layRange({ r1, c1, r2, c2 }, (st) => withSides(st, sides), wholeCols || wholeRows);
        }
      }
    }
    const one = (row: number, col: number) => {
      const sides = sidesAt(row, col);
      if (!Object.keys(sides).length) return;
      const c = this.cell(row, col), base = this.baseStyle(row, col), next = withSides(base, sides);
      // (an empty cell whose row, column or block shows these borders already needs no formatting of its own)
      if (!c && !small && sameStyle(next, base) && !this.defAt(row, col)) return;
      this.setCell(row, col, { ...c, style: this.ownStyle(row, col, next) });
    };
    if (!small && !wholeCols && !wholeRows) {
      for (const k of this.keysIn(r)) one(rowOf(k), colOf(k));
      return;
    }
    if (small) {
      for (let row = used.r1; row <= used.r2; row++) for (let col = used.c1; col <= used.c2; col++) one(row, col);
      return;
    }
    // the columns' and rows' own formatting has the empty cells' sides, but for the edges that run across it: whole
    // columns' top edge, and whole rows' left one, as far as the cells in use (or the first 1,000 rows)
    const keys = this.keysIn(r), edge = (row: number, col: number) => { if (!this.cell(row, col)) keys.push(keyOf(row, col)); };
    if (wholeCols && how !== 'all' && how !== 'none') for (let col = used.c1; col <= used.c2; col++) edge(r.r1, col);
    if (wholeRows && !wholeCols && how === 'outside') {
      for (let row = r.r1; row <= Math.max(used.r2, Math.min(r.r2, r.r1 + 999)); row++) edge(row, 0);
      if (r.r2 > used.r2 && r.r2 < MAX_ROWS) edge(r.r2, 0);
    }
    for (const k of keys) one(rowOf(k), colOf(k));
  }

  setColWidth(col: number, px: number | undefined): void {
    if (col < 0 || col >= MAX_COLS) return;
    this.put('colWidths', this.colWidths, col, px === undefined ? undefined : Math.max(0, Math.round(px)));
  }

  /**
   * What a file says of columns c1 to c2, as it is read: with no step to undo, which would take ten times the memory of the
   * settings themselves (a short range in a file sets every column of a sheet). Only for a workbook being opened.
   */
  readColumns(c1: number, c2: number, set: { width?: number; hidden?: boolean; style?: CellStyle; level?: number; folded?: number }): void {
    const width = set.width === undefined ? undefined : Math.max(0, Math.round(set.width));
    for (let c = Math.max(0, c1); c <= Math.min(c2, MAX_COLS - 1); c++) {
      if (width !== undefined) this.colWidths.set(c, width);
      if (set.hidden) this.hiddenCols.set(c, true);
      if (set.style) this.colStyles.set(c, set.style);
      if (set.level && set.level > 0) this.colLevels.set(c, Math.min(7, set.level));
      if (set.folded) this.colFolded.set(c, set.folded);
    }
  }

  setRowHeight(row: number, px: number | undefined): void {
    if (row < 0 || row >= MAX_ROWS) return;
    this.put('rowHeights', this.rowHeights, row, px === undefined ? undefined : Math.max(0, Math.round(px)));
    // a height set here (or AutoFit) takes the place of the one Excel fitted
    if (this.fittedRows.has(row)) this.put('fittedRows', this.fittedRows, row, undefined);
  }

  /** A height Excel fitted the row to (pixels), from a file; undefined takes it off. */
  setFittedRow(row: number, px: number | undefined): void {
    this.put('fittedRows', this.fittedRows, row, px === undefined ? undefined : Math.max(0, Math.round(px)));
  }

  setColDef(col: number, def: ColumnDef | undefined): void {
    if (col < 0 || col >= MAX_COLS) return;
    this.put('colDefs', this.colDefs, col, def ? { ...def, formula: normalizeFormula(def.formula) } : undefined);
  }

  setColStyle(col: number, style: CellStyle | undefined): void {
    this.put('colStyles', this.colStyles, col, style);
  }

  setRowStyle(row: number, style: CellStyle | undefined): void {
    this.put('rowStyles', this.rowStyles, row, style);
  }

  /** `by` 'filter': a filter leaves the row out. It stays so marked when a group around it folds, until the row shows again. */
  setRowHidden(row: number, hidden: boolean, by?: 'filter'): void {
    this.put('hiddenRows', this.hiddenRows, row, hidden ? by ?? this.hiddenRows.get(row) ?? true : undefined);
  }

  setColHidden(col: number, hidden: boolean): void {
    this.put('hiddenCols', this.hiddenCols, col, hidden ? true : undefined);
  }

  setMerges(list: Range[]): void {
    this.assign('merges', list);
  }

  /**
   * Merge a block into one cell; blocks it overlaps are unmerged first. The top-left cell keeps its
   * value; when it is empty, the first value in the block (by rows, then columns) moves there, so a
   * lone value is never lost. The other cells are emptied but keep their formats.
   */
  merge(r: Range): void {
    if (r.r1 === r.r2 && r.c1 === r.c2) return;
    // (a lone apostrophe is an empty cell typed as text: nothing to keep)
    const holds = (k: number) => { const c = this.cells.get(k); return !!((c?.input && c.input !== "'") || c?.structure || c?.rich); };
    const corner = keyOf(r.r1, r.c1);
    if (!holds(corner)) {
      // (a link with no text gives way to a value anywhere in the block, and goes to the corner only when there is none)
      const inOrder = this.keysIn(r).sort((a, b) => rowOf(a) - rowOf(b) || colOf(a) - colOf(b));
      const first = inOrder.find(holds) ?? inOrder.find((k) => this.cells.get(k)?.link);
      if (first !== undefined && first !== corner) {
        // moved as Cut and Paste does (formulas that read it follow), in the top-left cell's own
        // format (its column's or row's when it is empty) and with its link when the value has none, with
        // the value's number format, if it has one, when that one has none (a date stays a date) or shows numbers as something
        // else (500 of a cell in µL is not 500 mL); the cell it came from keeps its own format
        const was = this.cells.get(corner), home = was ? was.style : this.emptyStyle(r.r1, r.c1), link = was?.link;
        const own = this.cells.get(first)!.style;
        const number = typeof (this.values.get(first) ?? readTyped(this.cells.get(first)!.input ?? '').value) === 'number', other = number && !!own?.numFmt && formatMeaning(own?.numFmt) !== formatMeaning(home?.numFmt);
        const style = other || (own?.numFmt && !home?.numFmt) ? { ...home, numFmt: own?.numFmt } : home;
        const note = this.noteAt(r.r1, r.c1);
        this.moveCells({ r1: rowOf(first), c1: colOf(first), r2: rowOf(first), c2: colOf(first) }, this, { row: r.r1, col: r.c1 }, false);
          // (the corner's own note stays, unless the value brings one)
          if (note && !this.noteAt(r.r1, r.c1)) this.setNote(r.r1, r.c1, note);
          const c = this.cells.get(corner);
          if (c) this.setCell(r.r1, r.c1, { ...c, style, ...(link && !c.link ? { link } : {}) });
        this.setCell(rowOf(first), colOf(first), { ...this.cells.get(first), style: own });
      }
    }
    for (const k of this.keysIn(r)) {
      if (rowOf(k) === r.r1 && colOf(k) === r.c1) continue;
      const c = this.cells.get(k)!;
      if (c.input || c.structure || c.link || c.rich) this.setCell(rowOf(k), colOf(k), { style: c.style });
    }
    this.setMerges([...this.merges.filter((m) => !rangesOverlap(m, r)), { ...r }]);
  }

  unmerge(r: Range): void {
    const keep = this.merges.filter((m) => !rangesOverlap(m, r));
    if (keep.length !== this.merges.length) this.setMerges(keep);
  }

  setCondFormats(list: CondFormat[]): void {
    this.assign('condFormats', list);
  }

  setTables(list: TableDef[]): void {
    // a table renamed (Table Design ▸ Table Name): the query that loads into it keeps loading into
    // it, as in Excel (its link is the table's name; left behind, Refresh would find no table and
    // only stamp the time, leaving the data as it was). The PivotTables and dashboard tiles that
    // read it by name follow too, as in Excel. All go in the same recorded edit.
    // A query left pointing at the name the table now has (its own table gone: it loaded nowhere)
    // is made a connection only, so two queries never load into one table
    const renamed = new Map<string, string>();
    const spelled = new Map<string, string>();
    const byId = new Map(this.tables.map((x) => [x.id, x]));
    for (const t of list) {
      const was = byId.get(t.id);
      if (!was || was.name === t.name) continue;
      spelled.set(was.name.toLowerCase(), t.name);
      if (was.name.toLowerCase() !== t.name.toLowerCase()) renamed.set(was.name.toLowerCase(), t.name);
    }
    // a table taken away (Convert to Range, Delete, its rows deleted): the query that loaded into
    // it is a connection only from then on, as in Excel, unless another table still has the name
    const gone = new Set<string>();
    if (this.wb.queries.some((q) => q.table)) {
      const kept = new Set(list.map((t) => t.id));
      for (const was of this.tables) if (!kept.has(was.id)) gone.add(was.name.toLowerCase());
    }
    this.assign('tables', list);
    if (gone.size) for (const s of this.wb.sheets) for (const t of s.tables) gone.delete(t.name.toLowerCase());
    // (a name another table still has, as a file with the same table name twice can have, stays
    // that table's: its users are left alone)
    if (spelled.size) {
      for (const s of this.wb.sheets) for (const t of s.tables) {
        const k = t.name.toLowerCase();
        if (spelled.has(k) && spelled.get(k)!.toLowerCase() !== k) spelled.delete(k);
      }
    }
    if ((renamed.size || gone.size) && this.wb.queries.some((q) => q.table)) {
      const taken = new Set([...renamed.values()].map((n) => n.toLowerCase()));
      this.wb.setQueries(this.wb.queries.map((q) => {
        const key = q.table?.toLowerCase();
        if (key === undefined) return q;
        if (renamed.has(key)) return { ...q, table: renamed.get(key) ?? q.table };
        return taken.has(key) || gone.has(key) ? { ...q, table: null } : q;
      }));
    }
    if (spelled.size) this.wb.renameTableUsers(spelled);
  }

  setCharts(list: Chart[]): void {
    this.assign('charts', list);
  }

  setDashboard(d: Dashboard | null): void {
    this.assign('dashboard', d);
  }

  setObjects(list: SheetObject[]): void {
    this.assign('objects', list);
  }

  setPageSetup(ps: PageSetup | null): void {
    this.assign('pageSetup', ps);
  }

  setDataTables(list: DataTable[]): void {
    this.assign('dataTables', list);
  }

  setSparklines(list: SparklineGroup[]): void {
    this.assign('sparklines', list);
  }

  setViewOpts(o: SheetViewOpts | null): void {
    this.assign('viewOpts', o && Object.values(o).some((v) => v !== undefined) ? o : null);
  }

  setOutline(o: OutlineSettings | null): void {
    this.assign('outline', o && Object.values(o).some((v) => v !== undefined) ? o : null);
  }

  /** A row's outline level (0 takes it out of every group). */
  setRowLevel(row: number, level: number): void {
    this.put('rowLevels', this.rowLevels, row, level > 0 ? Math.min(7, level) : undefined);
  }

  setColLevel(col: number, level: number): void {
    this.put('colLevels', this.colLevels, col, level > 0 ? Math.min(7, level) : undefined);
  }

  /** Mark the groups whose summary row (column) this is as folded, as bits by level (0: none). */
  setRowFolded(row: number, levels: number): void {
    this.put('rowFolded', this.rowFolded, row, levels || undefined);
  }

  setColFolded(col: number, levels: number): void {
    this.put('colFolded', this.colFolded, col, levels || undefined);
  }

  setPivots(list: PivotTable[]): void {
    this.assign('pivots', list);
  }

  /** The data table whose results include this cell. */
  dataTableAt(row: number, col: number): DataTable | undefined {
    return this.dataTables.find((t) => inRange(t.ref, row, col));
  }

  /** Put a note or comment on a cell (undefined takes it off). */
  setNote(row: number, col: number, note: CellNote | undefined): void {
    if (row < 0 || row >= MAX_ROWS || col < 0 || col >= MAX_COLS) return;
    this.put('notes', this.notes, keyOf(row, col), note);
  }

  setValidations(list: Validation[]): void {
    this.assign('validations', list);
  }

  /** Change the list of blocks Advanced Filter copied to (extracts). */
  setExtracts(list: CopiedBlock[]): void {
    this.assign('extracts', list);
  }

  /** Freeze the rows above `rows` and the columns left of `cols`, from row `top` and column `left`. */
  setFrozen(rows: number, cols: number, top = 0, left = 0): void {
    const f: Frozen = { rows: Math.max(0, rows), cols: Math.max(0, cols) };
    const t = f.rows ? Math.min(Math.max(0, top), f.rows - 1) : 0, l = f.cols ? Math.min(Math.max(0, left), f.cols - 1) : 0;
    if (t) f.top = t;
    if (l) f.left = l;
    this.assign('frozen', f);
  }

  /** Split the window above a row and left of a column (null, or 0 and 0, takes the split away). */
  setSplit(split: { rows: number; cols: number } | null): void {
    const v = split && (split.rows > 0 || split.cols > 0) ? { rows: Math.max(0, split.rows), cols: Math.max(0, split.cols) } : null;
    if (JSON.stringify(v) !== JSON.stringify(this.split)) this.assign('split', v);
  }

  rename(name: string): void {
    const old = this.name;
    if (old === name) return;
    this.assign('name', name);
    // formulas that name the sheet follow it
    this.wb.rewriteAllFormulas((f) => renameSheetInFormula(f, old, name));
    if (this.wb.customViews.length) this.wb.setCustomViews(renameInViews(this.wb.customViews, old, name));
  }

  /**
   * Empty cells: their contents, their formatting, both (with their notes, as Excel's Clear All),
   * or only their notes and comments. Nothing outside the cells in use is visited. Cells in a
   * formatted row or column that isn't all in the block take the plain look over it, as in Excel;
   * with `keepLines` they show the row's or column's again (a report put in afresh).
   */
  clear(r: Range, what: 'contents' | 'formats' | 'all' | 'notes' = 'contents', keepLines = false, skip?: (row: number) => boolean): void {
    if ((what === 'all' || what === 'notes') && this.notes.size) {
      // (the cells of a small block, or the notes of a sheet with few: one cell pasted over thousands clears each in turn)
      const small = (r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1) <= this.notes.size, at: number[] = [];
      if (small) { for (let row = r.r1; row <= r.r2; row++) for (let col = r.c1; col <= r.c2; col++) if (this.notes.has(keyOf(row, col))) at.push(keyOf(row, col)); }
      else for (const k of this.notes.keys()) if (inRange(r, rowOf(k), colOf(k))) at.push(k);
      for (const k of at) if (!skip?.(rowOf(k))) this.put('notes', this.notes, k, undefined);
    }
    if (what === 'notes') return;
    // (a property column that goes: what it works out in the rows left as they are becomes the cells' own)
    const kept: { row: number; col: number; input: string }[] = [];
    if (skip && what !== 'formats') for (const [col, d] of this.colDefs) if (col >= r.c1 && col <= r.c2) {
      for (let row = Math.max(d.firstRow, r.r1), last = Math.min(this.lastDataRow, r.r2); row <= last; row++) {
        const input = skip(row) && this.defAt(row, col) ? this.effectiveInput(row, col) : undefined;
        if (input) kept.push({ row, col, input });
      }
    }
    // (the cells left as they are keep the look their column or block gives them, which goes)
    if (skip && what !== 'contents') for (const k of this.keysIn(r)) {
      const row = rowOf(k), col = colOf(k), c = this.cells.get(k)!;
      if (!skip(row) || c.style) continue;
      const look = this.rangeStyleAt(row, col) ?? (r.r1 === 0 && r.r2 >= MAX_ROWS - 1 && !this.rowStyles.get(row) ? this.colStyles.get(col) : undefined);
      if (look) this.setCell(row, col, { ...c, style: look });
    }
    // (and the empty cells a filter hides keep the look of a column that loses its own)
    const wholeCols = r.r1 === 0 && r.r2 >= MAX_ROWS - 1;
    if (skip && what !== 'contents' && wholeCols) {
      const cols = [...this.colStyles.keys()].filter((c) => c >= r.c1 && c <= r.c2).sort((a, b) => a - b);
      const rows = cols.length ? runsIn([...this.hiddenRows.keys()].filter((row) => skip(row) && !this.rowStyles.get(row))) : [];
      // (columns side by side with one look are one block for each run of rows)
      const bands: { c1: number; c2: number; style: CellStyle }[] = [];
      for (const c of cols) {
        const style = this.colStyles.get(c)!, last = bands[bands.length - 1];
        if (last && last.c2 === c - 1 && sameStyle(last.style, style)) last.c2 = c; else bands.push({ c1: c, c2: c, style });
      }
      // (under the blocks already there, whose look showed over the column's)
      if (rows.length) this.setRangeStyles([...bands.flatMap((x) => rows.map(([a, b]) => ({ range: { r1: a, c1: x.c1, r2: b, c2: x.c2 }, style: x.style }))), ...this.rangeStyles]);
    }
    // every formatted column in the range, also those past the cells in use
    if (what !== 'contents' && r.r1 === 0 && r.r2 >= MAX_ROWS - 1) for (const c of [...this.colStyles.keys()]) if (c >= r.c1 && c <= r.c2) this.setColStyle(c, undefined);
    // and the formatting kept for empty cells there
    // (kept in the rows left as they are: an empty cell a filter hides has its look there)
    if (what !== 'contents') {
      const runs = skip && this.rangeStyles.length ? runsIn([...this.hiddenRows.keys()].filter((row) => row >= r.r1 && row <= r.r2 && skip(row))) : [];
      const hidden = runs.length ? this.rangeStyles.flatMap((x) => {
        const r1 = Math.max(x.range.r1, r.r1), r2 = Math.min(x.range.r2, r.r2), c1 = Math.max(x.range.c1, r.c1), c2 = Math.min(x.range.c2, r.c2);
        if (r1 > r2 || c1 > c2) return [];
        // (the runs of hidden rows from the first that reaches it)
        let lo = 0, hi = runs.length;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (runs[mid][1] < r1) lo = mid + 1; else hi = mid; } // bounded: halves the runs each time
        const out: RangeStyle[] = [];
        for (let i = lo; i < runs.length && runs[i][0] <= r2; i++) out.push({ range: { r1: Math.max(runs[i][0], r1), c1, r2: Math.min(runs[i][1], r2), c2 }, style: x.style });
        return out;
      }) : [];
      this.cutLayer(r);
      if (hidden.length) this.setRangeStyles([...this.rangeStyles, ...hidden]);
    }
    // and every formatted row
    if (what !== 'contents' && r.c1 === 0 && r.c2 >= MAX_COLS - 1) for (const row of [...this.rowStyles.keys()]) if (row >= r.r1 && row <= r.r2 && !skip?.(row)) this.setRowStyle(row, undefined);
    for (const k of this.keysIn(r)) {
      if (skip?.(rowOf(k))) continue;
      const c = this.cells.get(k)!;
      if (what === 'all') this.setCell(rowOf(k), colOf(k), undefined);
      else if (what === 'contents') this.setCell(rowOf(k), colOf(k), { style: c.style });
      // only the formatting goes: a Compound card or an array formula stays what it is
      else this.setCell(rowOf(k), colOf(k), { ...c, style: undefined, runs: undefined });
    }
    if (what !== 'contents' && !keepLines) this.layPlain(r, skip);
    // clearing a property column's header and cells together takes the property column away
    if (what !== 'formats') {
      for (const [col, d] of [...this.colDefs]) if (col >= r.c1 && col <= r.c2 && r.r1 <= Math.max(0, d.firstRow - 1) && r.r2 >= this.lastDataRow) {
        this.setColDef(col, undefined);
        for (const k of kept) if (k.col === col) {
          const c = this.cell(k.row, col);
          this.setCell(k.row, col, { ...c, input: k.input, ...(d.style ? { style: mergeStyle(d.style, this.baseStyle(k.row, col)) } : {}) });
        }
      }
    }
  }

  /** Clear a block as the commands do: the rows a filter hides stay as they are. */
  clearShown(r: Range, what: 'contents' | 'formats' | 'all' | 'notes' = 'contents'): void {
    const out = this.filteredOut();
    let hides = false;
    for (const row of this.hiddenRows.keys()) if (row >= r.r1 && row <= r.r2 && out(row)) { hides = true; break; }
    this.clear(r, what, false, hides ? out : undefined);
  }

  /** The look of a cell with no formatting at all: the workbook's Normal style. */
  private get plainLook(): CellStyle { return this.wb.normalStyle ?? {}; }

  /** Where formatted rows and columns show in a block, give the cells with no formatting of their own the plain look over it (`skip`: rows left as they are; `own`: the look of a column pasted with one, which shows there). */
  private layPlain(r: Range, skip?: (row: number) => boolean, own?: (col: number) => CellStyle | undefined): void {
    const R: Range = { r1: r.r1, c1: r.c1, r2: Math.min(r.r2, MAX_ROWS - 1), c2: Math.min(r.c2, MAX_COLS - 1) };
    if (R.r1 > R.r2 || R.c1 > R.c2) return;
    const cols = [...this.colStyles.keys()].filter((c) => c >= R.c1 && c <= R.c2 && !own?.(c));
    const rows = [...this.rowStyles.keys()].filter((row) => row >= R.r1 && row <= R.r2 && !skip?.(row));
    if (!cols.length && !rows.length) return;
    const style = this.plainLook;
    const height = R.r2 - R.r1 + 1, width = R.c2 - R.c1 + 1;
    if (cols.length * height + rows.length * width <= FEW_CROSSINGS) {
      const one = (row: number, col: number) => { const c = this.cell(row, col); if (!c?.style && !this.rangeStyleAt(row, col)) this.setCell(row, col, { ...c, style: own?.(col) ?? style }); };
      for (const col of cols) for (let row = R.r1; row <= R.r2; row++) if (!skip?.(row)) one(row, col);
      for (const row of rows) for (let col = R.c1; col <= R.c2; col++) one(row, col);
      return;
    }
    const bands: [number, number][] = [];
    if (cols.length) {
      if (!skip) bands.push([R.r1, R.r2]);
      else for (const [a, b] of runsIn(span(R.r1, R.r2).filter((row) => !skip(row)))) bands.push([a, b]);
    }
    const lay: RangeStyle[] = [];
    for (const [r1, r2] of bands) for (const [c1, c2] of runsIn(cols)) lay.push({ range: { r1, c1, r2, c2 }, style });
    const looks: { c1: number; c2: number; style: CellStyle }[] = [];
    if (rows.length) for (let c = R.c1; c <= R.c2; c++) {
      const st = own?.(c) ?? style, last = looks[looks.length - 1];
      if (last && sameStyle(last.style, st)) last.c2 = c; else looks.push({ c1: c, c2: c, style: st });
    }
    for (const [r1, r2] of runsIn(rows)) for (const x of looks) lay.push({ range: { r1, c1: x.c1, r2, c2: x.c2 }, style: x.style });
    if (lay.length) this.setRangeStyles([...this.rangeStyles, ...lay]);
  }

  /**
   * Paste Special's formatting of whole rows and columns copied, and of the blocks of empty cells
   * in them, put where the block goes as Paste puts it (before the cells). Turned with `turn`: a
   * row's formatting goes down the cells of a column, kept as a block, as there it isn't a whole
   * column's. `look` leaves out part of each look (All except borders).
   */
  pasteLineLooks(at: { row: number; col: number }, block: CellBlock, turn: boolean, look: (st: CellStyle) => CellStyle | undefined = (st) => st): void {
    const rows = turn ? block.cols : block.rows, cols = turn ? block.rows : block.cols;
    const target: Range = { r1: at.row, c1: at.col, r2: Math.min(MAX_ROWS - 1, at.row + rows - 1), c2: Math.min(MAX_COLS - 1, at.col + cols - 1) };
    const seen = (st: CellStyle | undefined) => (st ? look(st) : undefined);
    this.cutLayer(target);
    const lay: RangeStyle[] = [];
    if (turn) {
      const add = (range: Range, st: CellStyle | undefined) => { const style = seen(st); if (style && range.r1 <= target.r2 && range.c1 <= target.c2) lay.push({ range, style }); };
      block.colStyles?.forEach((st, j) => add({ ...target, r1: at.row + j, r2: at.row + j }, st));
      block.rowStyles?.forEach((st, i) => add({ ...target, c1: at.col + i, c2: at.col + i }, st));
    } else this.pasteLines(at, block, seen);
    this.layPastedPlain(at, block, turn);
    if (lay.length) this.setRangeStyles([...this.rangeStyles, ...lay]);
    const blocks = (block.blocks ?? []).map((b) => ({ range: turn ? { r1: b.range.c1, c1: b.range.r1, r2: b.range.c2, c2: b.range.r2 } : b.range, style: seen(b.style) ?? {} }));
    this.layBlocks(blocks, at, target);
  }

  /** Whole columns pasted at the top, and whole rows at the left edge, take the copied ones' own formatting. */
  private pasteLines(at: { row: number; col: number }, block: CellBlock, look: (st: CellStyle | undefined) => CellStyle | undefined = (st) => st): void {
    if (block.colStyles && at.row === 0) for (let j = 0; j < block.cols && at.col + j < MAX_COLS; j++) this.setColStyle(at.col + j, look(block.colStyles[j]));
    if (block.rowStyles && at.col === 0) for (let i = 0; i < block.rows && at.row + i < MAX_ROWS; i++) this.setRowStyle(at.row + i, look(block.rowStyles[i]));
  }

  /**
   * The cells of a copied block with no formatting stay so over the formatted rows and columns
   * they are pasted on: for a large block, or one with blocks of formatting of its own laid on
   * top, all at once (pastedStyle does the others, cell by cell).
   */
  private layPastedPlain(at: { row: number; col: number }, block: CellBlock, turn = false): void {
    // (whole columns: over the formatted rows they cross all the way down)
    if (!turn && at.row === 0 && block.colStyles) {
      this.layPlain({ r1: 0, c1: at.col, r2: block.rows - 1, c2: at.col + block.cols - 1 }, (row) => !!block.rowStyles?.[row], (col) => block.colStyles?.[col - at.col]);
      return;
    }
    const held = Math.min(block.rows, block.cells.length);
    const wide = Math.min(block.cols, block.cells.reduce((m, line) => Math.max(m, line?.length ?? 0), 0));
    if (!held || !wide || (held * wide <= SMALL_BLOCK && !block.blocks?.length)) return;
    if (turn) this.layPlain({ r1: at.row, c1: at.col, r2: at.row + wide - 1, c2: at.col + held - 1 });
    else this.layPlain({ r1: at.row, c1: at.col, r2: at.row + held - 1, c2: at.col + wide - 1 }, (row) => !!block.rowStyles?.[row - at.row]);
  }

  /** The formatting a cell filled from another takes: what that one shows, where its own row or column would show something else. */
  private filledStyle(fromRow: number, fromCol: number, row: number, col: number): CellStyle | undefined {
    const own = this.cell(fromRow, fromCol)?.style;
    if (own) return own;
    const look = this.rangeStyleAt(fromRow, fromCol) ?? this.lineStyle(fromRow, fromCol);
    const here = this.rangeStyleAt(row, col) ?? this.lineStyle(row, col);
    return sameStyle(look, here) ? undefined : look ?? this.plainLook;
  }

  /** The formatting a pasted cell keeps as its own: the copied cell's, or the plain look where it had none and its new row or column would show through (not a copied row's own look, `lined`). */
  pastedStyle(row: number, col: number, st: CellStyle | undefined, lined = false): CellStyle | undefined {
    return st ?? (!lined && this.lineStyle(row, col) && !this.rangeStyleAt(row, col) ? this.plainLook : undefined);
  }

  /**
   * Put a block of copied cells at a place, moving formulas by the distance (Excel's paste). `again`: the block is pasted
   * several times in one step, so the cells that may take their column's formula are listed there, for takeColumns after the last.
   */
  paste(at: { row: number; col: number }, block: CellBlock, what: 'all' | 'values' | 'formats' = 'all', again?: number[]): Range {
    const given = again ?? [];
    const target: Range = { r1: at.row, c1: at.col, r2: at.row + block.rows - 1, c2: at.col + block.cols - 1 };
    // (the copied cells' notes take the place of the ones there, and a cell copied without one leaves none, as in Excel;
    // text from another program has no notes to give)
    if (what === 'all' && !block.foreign && (block.origin || block.moved)) this.clear(target, 'notes');
    // the copied cells' formatting takes the place of what was kept for the empty cells there (text from another program has none to give)
    if (what !== 'values' && !block.foreign) {
      this.cutLayer(target);
      this.pasteLines(at, block);
      this.layPastedPlain(at, block);
    }
    /** The copied cell's formatting (a cell past the ones read has none to give). */
    const look = (i: number, j: number, row: number, col: number, st: CellStyle | undefined) => {
      // (whole columns: their own look, also where a formatted row crosses them)
      if (!st && !block.foreign && at.row === 0 && block.colStyles && !block.rowStyles?.[i]) {
        return this.rowStyles.has(row) && !this.rangeStyleAt(row, col) ? block.colStyles[j] ?? this.plainLook : undefined;
      }
      return j < (block.cells[i]?.length ?? 0) ? this.pastedStyle(row, col, st, !!block.rowStyles?.[i]) : st;
    };
    const one = (i: number, j: number) => {
      const src = block.cells[i]?.[j];
      const row = at.row + i, col = at.col + j;
      if (row >= MAX_ROWS || col >= MAX_COLS) return;
      const old = this.cell(row, col);
      if (what === 'formats') { this.setCell(row, col, { ...old, style: look(i, j, row, col, src?.style) }); return; }
      let input = src?.input;
      // Paste Values puts in what the formulas showed (worked out when copied)
      if (what === 'values' && (input === undefined || input.startsWith('=')) && block.shown?.[i]?.[j] !== undefined) input = block.shown[i][j];
      else if (input?.startsWith('=') && block.origin) input = shiftFormula(input, row - (block.origin.row + (block.rowFrom?.[i] ?? i)), col - (block.origin.col + (block.colFrom?.[j] ?? j)));
      // (text from another program has no formatting: the cells keep theirs)
      let style = what === 'values' || block.foreign ? (old || !input ? old?.style : this.emptyStyle(row, col)) : look(i, j, row, col, src?.style);
      // text pasted from another program is typing (foreignEntry, as Paste Special does): kept as
      // text in a cell formatted as Text, a number with another unit converted or kept as text
      if (block.foreign && input) ({ input, style } = this.foreignEntry(row, col, input, style));
      else if (!block.origin && !block.moved && input && UNIT_START.test(input)) {
        const unit = unitEntry(input, style?.numFmt);
        input = unit.input;
        if (unit.numFmt) style = patchStyleWith(style ?? this.baseStyle(row, col), { numFmt: unit.numFmt });
      }
      const same = what === 'all' && input === src?.input;
      // (what is raised or lowered in text from a text box or another program is part of its value: 10⁵ is not 105)
      const runs = same ? runsOf(src) : what === 'values' && !block.origin && !block.moved && input === src?.input ? raisedOnly(runsOf(src)) : undefined;
      // a Compound card goes with its name, and a legacy array formula stays one
      const compound = same && src?.compound ? { compound: src.compound } : {};
      const array = what === 'all' && src?.array && input?.startsWith('=') ? { array: { ...src.array } } : what === 'all' && src?.dynamic && input?.startsWith('=') ? { dynamic: src.dynamic } : {};
      // a picture placed in the cell goes with it, as in Excel (within the workbook that holds the picture), with
      // Paste Values too, as a picture in a cell is its value (not a formula's, whose value is pasted in its place)
      const asIs = (same || (what === 'values' && input === src?.input && !input?.startsWith('='))) && !block.foreign;
      const rich = asIs && src?.rich && block.from === this.wb ? { rich: { ...src.rich } } : {};
      // (a picture another workbook holds can't come, nor what the cell says in its place, #VALUE!: what is there stays)
      if (src?.rich && block.from !== this.wb && input === '#VALUE!') return;
      this.setCell(row, col, { input, structure: src?.structure, style, link: what === 'values' ? old?.link : src?.link, ...(runs ? { runs } : {}), ...compound, ...array, ...rich });
      if (!block.moved) this.noteCopy(row, col);
      if (what === 'all' && !block.moved && this.pastesColumn(row, col, src, input)) given.push(keyOf(row, col));
      const note = block.notes?.[i]?.[j];
      if (what === 'all' && note) this.setNote(row, col, copyNote(note));
    };
    // the rows the block holds; past them (whole columns copied) only the cells there are emptied
    const held = Math.min(block.rows, block.cells.length);
    // (each row as far as its line goes; past it (whole rows copied: the line ends at the columns in
    // use) only the cells there are emptied, not each of a row's 16,384 columns)
    let short = false;
    for (let i = 0; i < held; i++) {
      const n = Math.min(block.cols, block.cells[i]?.length ?? 0);
      for (let j = 0; j < n; j++) one(i, j);
      if (n < block.cols) short = true;
    }
    if (short && held > 0) {
      const past: Range = { r1: at.row, c1: at.col, r2: Math.min(at.row + held - 1, MAX_ROWS - 1), c2: Math.min(target.c2, MAX_COLS - 1) };
      for (const k of this.keysIn(past)) {
        const i = rowOf(k) - at.row, j = colOf(k) - at.col;
        if (j >= Math.min(block.cols, block.cells[i]?.length ?? 0)) one(i, j);
      }
    }
    if (held < block.rows) {
      const rest: Range = { r1: at.row + held, c1: at.col, r2: Math.min(target.r2, MAX_ROWS - 1), c2: Math.min(target.c2, MAX_COLS - 1) };
      if (rest.r1 <= rest.r2) for (const k of this.keysIn(rest)) one(rowOf(k) - at.row, colOf(k) - at.col);
    }
    if (what !== 'values' && block.blocks?.length) {
      this.layBlocks(block.blocks, at, target);
      // (a copied cell with its own formatting, the plain look included, keeps it over a block laid
      // on it: copied sparsely, the blocks cover the cells read too)
      for (let i = 0; i < held; i++) {
        const line = block.cells[i];
        if (!line) continue;
        for (let j = 0; j < Math.min(block.cols, line.length); j++) {
          const st = line[j]?.style;
          const row = at.row + i, col = at.col + j;
          if (st === undefined || row > MAX_ROWS - 1 || col > MAX_COLS - 1) continue;
          const now = this.cell(row, col);
          if (now?.style === undefined) this.setCell(row, col, { ...now, style: st });
        }
      }
    }
    if (!again) this.takeColumns(given);
    return target;
  }

  /**
   * Cut and Paste on this sheet: the block goes to its new place as it is (its formulas aren't
   * moved by the distance, as a copy's are), and formulas anywhere that pointed at its cells point
   * at them in their new place, as in Excel. Cut cells only move whole (there is no Paste Values
   * or Formatting of cut cells, as in Excel), since their old place is emptied of everything.
   */
  move(from: Range, at: { row: number; col: number }): Range {
    return this.moveCells(from, this, at, true);
  }

  /**
   * Cut and Paste onto another sheet of the workbook: the block goes to `dest` as it is, its old
   * place is emptied, and formulas anywhere that pointed at its cells point at them in their new
   * place (with the sheet's name). The block's own formulas keep pointing at the cells they did.
   */
  moveTo(from: Range, dest: Sheet, at: { row: number; col: number }): Range {
    return this.moveCells(from, dest, at, true);
  }

  /** move and moveTo; `whole`: merged cells, conditional formatting and data validation go with the cells (not a value moved into a merged cell). */
  private moveCells(from: Range, dest: Sheet, at: { row: number; col: number }, whole: boolean): Range {
    const dr = at.row - from.r1, dc = at.col - from.c1;
    // a block that would run off the sheet isn't moved at all, as Excel refuses it: emptying it
    // here and placing only what fits would lose the rest (#372)
    if (!moveFits(from, at)) return { r1: from.r1, c1: from.c1, r2: from.r1 - 1, c2: from.c1 - 1 };
    const far = dest !== this;
    // (names that mean another one on the other sheet take their sheet with them: a sheet's own, or the workbook's where the other sheet has its own)
    const names = this.wb.names;
    let find: ReturnType<typeof nameFinder> | null = null;
    const resolve = (n: string, on: Sheet) => (find ??= nameFinder(names))(n, on), other = (n: string) => { const was = resolve(n, this); return !!was && was !== resolve(n, dest); };
    const mv: BlockMove = { sheet: this.name, from, dr, dc, ...(far ? { to: dest.name, names: other } : {}) };
    const block = this.copy(from);
    const unfilter = whole ? this.liftFilter(from, dest, dr, dc) : null;
    this.clear(from, 'all');
    this.followCut(from, dest, dr, dc);
    const follow = (f: string, home: string) => moveRefs(f, home, this.name, from, dr, dc, mv.to);
    // (a formula that moves to another sheet names the sheet its other references are on)
    const own = (f: string) => (far ? qualifyNames(qualifyRefs(follow(f, this.name), this.name), this.name, other) : follow(f, this.name));
    block.cells = block.cells.map((line) => line.map((c) => (c?.input?.startsWith('=') ? { ...c, input: own(c.input) } : c)));
    this.wb.rewriteAllFormulas(follow, {
      colDefs: () => true, tables: () => true, rules: true,
      // (what a name counts from the cell using it stays as far from that cell)
      relativeName: (f, home) => mapRefs(f, (r) => moveNameRefWith(r, from, (x) => formulaRefs(follow('=' + refText(x), home))[0] ?? x)),
    });
    this.wb.moveTemplates(mv, this, whole ? { sheet: dest, onto: { r1: from.r1 + dr, c1: from.c1 + dc, r2: from.r2 + dr, c2: from.c2 + dc } } : null);
    if (whole) {
      this.moveMerges(from, dest, dr, dc);
      this.moveBlocks(from, dest, dr, dc, (f) => qualifyNames(qualifyRefs(f, this.name), this.name, other));
      unfilter?.();
    }
    return dest.paste(at, { ...block, origin: null, moved: true, from: block.from }, 'all');
  }

  /** The cells followed in a block cut go with it (one cut to another sheet is gone from this one), and those it lands on are gone. */
  private followCut(from: Range, dest: Sheet, dr: number, dc: number): void {
    const onto = shifted(from, dr, dc), here = (r: Range) => (k: number) => inRange(r, rowOf(k), colOf(k)), left = here(from), covered = here(onto);
    const over = (k: number) => (covered(k) ? null : k);
    if (dest !== this) {
      this.moveFollowed('block', (k) => (left(k) ? null : k), (k) => k);
      dest.moveFollowed('block', over, (k) => k);
      return;
    }
    this.moveFollowed('block', (k) => (left(k) ? keyOf(rowOf(k) + dr, colOf(k) + dc) : over(k)), (k) => (covered(k) ? keyOf(rowOf(k) - dr, colOf(k) - dc) : k));
  }

  /** Merged cells wholly in a block cut go with it; those wholly in the cells it lands on are gone. */
  private moveMerges(from: Range, dest: Sheet, dr: number, dc: number): void {
    const onto: Range = { r1: from.r1 + dr, c1: from.c1 + dc, r2: from.r2 + dr, c2: from.c2 + dc };
    const moved = this.merges.filter((m) => within(m, from)).map((m) => ({ r1: m.r1 + dr, c1: m.c1 + dc, r2: m.r2 + dr, c2: m.c2 + dc }));
    if (moved.length) this.setMerges(this.merges.filter((m) => !within(m, from)));
    // (a table can't hold merged cells: a block one is put over is unmerged, as Excel does)
    const tables = this.tablesCut(from, dest, dr, dc).going.map((t) => shifted(t.range, dr, dc));
    const kept = dest.merges.filter((m) => !within(m, onto) && !moved.some((x) => rangesOverlap(x, m)) && !tables.some((x) => rangesOverlap(x, m)));
    if (moved.length || kept.length !== dest.merges.length) dest.setMerges([...kept, ...moved]);
  }

  /** The tables wholly in a block cut that go with it to `onto` on `dest`: not one that would lie over part of a table staying there. */
  tablesCut(from: Range, dest: Sheet, dr: number, dc: number): { going: TableDef[]; inTheWay: TableDef | null } {
    const onto = shifted(from, dr, dc);
    const own = this.tables.filter((t) => within(t.range, from));
    const stay = dest.tables.filter((t) => !own.includes(t) && !within(t.range, onto));
    let inTheWay: TableDef | null = null;
    const going = own.filter((t) => {
      const over = stay.find((x) => rangesOverlap(x.range, shifted(t.range, dr, dc)));
      if (over) inTheWay = over;
      return !over;
    });
    return { going, inTheWay };
  }

  /** The data tables wholly in a block cut (the values tried and the formulas above and left of the results with them). */
  private dataTablesIn(from: Range): DataTable[] {
    return this.dataTables.filter((t) => within({ ...t.ref, r1: t.ref.r1 - 1, c1: t.ref.c1 - 1 }, from));
  }

  /** The results of a data table staying on `dest` that cells cut from `from` and put there would cover only part of (null: none). */
  dataTableSplit(from: Range, dest: Sheet, dr: number, dc: number): Range | null {
    const onto = shifted(from, dr, dc), going = dest === this ? this.dataTablesIn(from) : [];
    return dest.dataTables.find((t) => !going.includes(t) && rangesOverlap(t.ref, onto) && !within(t.ref, onto))?.ref ?? null;
  }

  /** The input cell that keeps a data table wholly in a block cut from going to `dest`: another sheet, while the cell stays on this one (a data table's input cells are on its own sheet, as in Excel). */
  dataTableInputLeft(from: Range, dest: Sheet): Range | null {
    if (dest === this) return null;
    for (const t of this.dataTablesIn(from)) for (const f of [t.rowInput, t.colInput]) {
      const left = f ? formulaRefs(f).find((r) => !r.broken && r.sheet?.toLowerCase() !== dest.name.toLowerCase() && !inRange(from, r.a.row, r.a.col)) : undefined;
      if (left) return { r1: left.a.row, c1: left.a.col, r2: left.a.row, c2: left.a.col };
    }
    return null;
  }

  /** The input cell of a data table in a block cut that the block would be put over on the same sheet (null: none): the table would try its values in a cell of its own. */
  dataTableInputUnder(from: Range, dest: Sheet, dr: number, dc: number): Range | null {
    if (dest !== this) return null;
    const onto = shifted(from, dr, dc);
    for (const t of this.dataTablesIn(from)) for (const f of [t.rowInput, t.colInput]) {
      const under = f ? formulaRefs(f).find((r) => !r.broken && (!r.sheet || r.sheet.toLowerCase() === this.name.toLowerCase()) && inRange(onto, r.a.row, r.a.col) && !inRange(from, r.a.row, r.a.col)) : undefined;
      if (under) return { r1: under.a.row, c1: under.a.col, r2: under.a.row, c2: under.a.col };
    }
    return null;
  }

  /** The tables, sparklines and data tables wholly in a block cut go with it, as in Excel; those wholly in the cells it lands on are gone. */
  private moveBlocks(from: Range, dest: Sheet, dr: number, dc: number, withSheet: (f: string) => string): void {
    const far = dest !== this, onto = shifted(from, dr, dc);
    const { going } = this.tablesCut(from, dest, dr, dc);
    const under = (t: TableDef) => !(dest === this && going.includes(t)) && within(t.range, onto);
    const place = (t: TableDef): TableDef => ({ ...t, range: shifted(t.range, dr, dc), ...(t.sortState ? { sortState: moveSortKept(t.sortState, (r) => shifted(r, dr, dc)) } : {}) });
    if (going.length || dest.tables.some(under)) {
      const stay = dest.tables.filter((t) => !under(t));
      dest.setTables(far ? [...stay, ...going.map(place)] : stay.map((t) => (going.includes(t) ? place(t) : t)));
      // (its calculated columns' formulas name the sheet their other references are on, as its cells do)
      if (far) dest.mapCalcs((t) => (going.some((g) => g.id === t.id) ? withSheet : null));
      // (after it is on the other sheet: a query that loads into it goes on loading there)
      if (far && going.length) this.setTables(this.tables.filter((t) => !going.includes(t)));
    }
    /** A sparkline's cells, or a data table's input cell, written without a sheet: on another sheet, with the one they are on. */
    const named = (ref: string) => (far ? qualifyRefs('=' + ref, this.name).slice(1) : ref);
    if (this.sparklines.length || dest.sparklines.length) {
      const goes = (it: { row: number; col: number }) => inRange(from, it.row, it.col);
      const move = (g: SparklineGroup, on: boolean): SparklineGroup[] => {
        const items = g.items.flatMap((it) => (on && goes(it) ? (far ? [] : [{ ...it, row: it.row + dr, col: it.col + dc }]) : inRange(onto, it.row, it.col) && (dest === this || !on) ? [] : [it]));
        return !items.length ? [] : items.length === g.items.length && items.every((it, i) => it === g.items[i]) ? [g] : [{ ...g, items }];
      };
      const away = far ? this.sparklines.flatMap((g) => {
        const items = g.items.filter(goes).map((it) => ({ ...it, row: it.row + dr, col: it.col + dc, data: named(it.data) }));
        return items.length ? [{ ...g, id: newSparkId(), items, ...(g.dates ? { dates: named(g.dates) } : {}) }] : [];
      }) : [];
      const set = (s: Sheet, list: SparklineGroup[]) => { if (list.length !== s.sparklines.length || list.some((g, i) => g !== s.sparklines[i])) s.setSparklines(list); };
      set(this, this.sparklines.flatMap((g) => move(g, true)));
      if (far) set(dest, [...dest.sparklines.flatMap((g) => move(g, false)), ...away]);
    }
    if (this.dataTables.length || dest.dataTables.length) {
      // (its values tried and its formulas, above and left of the results, are part of it; its input cells are on its own sheet)
      const whole = new Set(this.dataTablesIn(from));
      const home = (f: string | undefined): string | undefined | null => {
        if (!f || !far) return f;
        const out = mapRefs(f, (r) => (r.sheet?.toLowerCase() === dest.name.toLowerCase() ? { ...r, sheet: undefined } : { ...r, broken: true }));
        return out.includes('#REF!') ? null : out;
      };
      const going = this.dataTables.flatMap((t) => {
        const rowInput = home(t.rowInput), colInput = home(t.colInput);
        if (!whole.has(t) || rowInput === null || colInput === null) return [];
        const to = movedDataTable(t, shifted(t.ref, dr, dc), (k) => keyOf(rowOf(k) + dr, colOf(k) + dc));
        return [{ t, to: far ? { ...to, rowInput, colInput } : to }];
      });
      const moved = new Map(going.map((x) => [x.t, x.to]));
      // (nor one whose own cells are partly among those cut)
      const stay = dest.dataTables.filter((t) => !within(t.ref, onto) || (dest === this && (moved.has(t) || rangesOverlap(t.ref, from))));
      if (going.length || stay.length !== dest.dataTables.length) {
        if (far && going.length) this.setDataTables(this.dataTables.filter((t) => !moved.has(t)));
        dest.setDataTables(far ? [...stay, ...going.map((x) => x.to)] : stay.map((t) => moved.get(t) ?? t));
      }
    }
  }

  /**
   * The filter of a table or list wholly in a block about to be cut goes with it, with the rows it hides (null: none goes).
   * Read before the cells are moved; what it gives puts the filter in its new place. A sheet has one filter: one already on
   * the sheet pasted on stays, and the rows the other hid show, unless this one, or the table it is on, takes its place.
   */
  private liftFilter(from: Range, dest: Sheet, dr: number, dc: number): (() => void) | null {
    const f = this.filter, onto = shifted(from, dr, dc);
    const goes = !!f && within(f.range, from);
    const there = goes && dest === this ? null : dest.filter;
    const theirs = there && within(there.range, onto) && (goes || dest.tables.some((t) => within(t.range, onto) && !(dest === this && within(t.range, from)) && rangesOverlap(t.range, there.range))) ? there : null;
    if (!f || !goes) return theirs && (() => dest.setFilter(null));
    const { going } = this.tablesCut(from, dest, dr, dc);
    // (a table that can't go keeps its filter)
    if (this.tables.some((t) => within(t.range, from) && !going.includes(t) && rangesOverlap(t.range, f.range))) return null;
    const rows = this.filterRows()!;
    const hidden = Object.keys(f.conditions).length ? [...this.hiddenRows].flatMap(([r, by]) => (by === 'filter' && r >= rows.r1 && r <= rows.r2 ? [r] : [])) : [];
    return () => {
      for (const r of hidden) this.setRowHidden(r, false);
      this.assign('filter', null);
      if (theirs) dest.setFilter(null);
      if (!dest.filter) {
        dest.assign('filter', { range: shifted(f.range, dr, dc), conditions: Object.fromEntries(Object.entries(f.conditions).map(([c, cond]) => [Number(c) + dc, cond])) });
        for (const r of hidden) if (r <= from.r2) dest.setRowHidden(r + dr, true, 'filter');
      }
      openShownGroups(this, 'row');
    };
  }

  /**
   * The cells of a range, for Copy (property columns give their formulas). Whole columns are read
   * only down to the cells in use, with each column's own formatting kept for the rest.
   */
  copy(r: Range): CellBlock {
    const cells: (Cell | undefined)[][] = [];
    const shown: (string | undefined)[][] = [];
    const notes: (CellNote | undefined)[][] = [];
    let formulas = false;
    const wholeCols = r.r1 === 0 && r.r2 >= MAX_ROWS - 1, wholeRows = r.c1 === 0 && r.c2 >= MAX_COLS - 1;
    // whole columns (rows) are read only as far down (across) as the cells in use
    let last = r.r2, lastC = r.c2;
    if (wholeCols || wholeRows) {
      let lr = Math.max(this.lastRow, this.lastDataRow), lc = this.lastCol;
      for (const k of this.notes.keys()) { lr = Math.max(lr, rowOf(k)); lc = Math.max(lc, colOf(k)); }
      if (wholeCols) last = Math.max(r.r1 - 1, Math.min(r.r2, lr));
      if (wholeRows) lastC = Math.max(r.c1, Math.min(r.c2, lc));
    }
    // one cell of the block: what it holds and what it shows
    const entry = (row: number, col: number): { cell: Cell | undefined; seen: string | undefined } => {
      const c = this.cell(row, col);
      // a cell an array spilled into is copied as its value, as in Excel, unless the array's own
      // formula is copied too (it fills those cells again where it is pasted)
      const owner = this.spillOwner.get(keyOf(row, col));
      const ownerCopied = owner !== undefined && inRange(r, rowOf(owner), colOf(owner));
      const input = this.effectiveInput(row, col) ?? (owner !== undefined && !ownerCopied ? valueInput(this.value(row, col)) || undefined : undefined);
      // (the empty cells of a whole row copied: its own formatting goes with the row, not with each cell)
      const style = wholeRows && !c && this.rowStyles.has(row) && !this.defAt(row, col) && !this.rangeStyleAt(row, col) ? undefined : this.styleAt(row, col);
      const runs = runsOf(c);
      const cell = input || c?.structure || style || c?.link || c?.rich ? { input, structure: c?.structure, style, ...(c?.link ? { link: c.link } : {}), ...(runs ? { runs } : {}), ...(c?.compound ? { compound: c.compound } : {}), ...(c?.array ? { array: { ...c.array } } : {}), ...(c?.dynamic ? { dynamic: c.dynamic } : {}), ...(c?.rich ? { rich: { ...c.rich } } : {}) } : undefined;
      if (cell && !c?.input && this.defAt(row, col)) fromColumn.add(cell);
      // what a formula shows, for Paste Values; a cell its copied array spilled into has no input of
      // its own, so it is kept the same way (review: Paste Values of a spill kept only the first value)
      if (input?.startsWith('=')) { formulas = true; return { cell, seen: valueInput(this.value(row, col)) }; }
      return { cell, seen: ownerCopied && !input ? valueInput(this.value(row, col)) : undefined };
    };
    // (whole rows or columns over a used block far bigger than the cells in it, as one cell far
    // away makes it: only the places that can hold something are read, each row's line as long as
    // its last one, rather than every place of the block; formatted empty cells go as blocks)
    const area = (last - r.r1 + 1) * (lastC - r.c1 + 1);
    // (the places a sparse read visits: the cells, and whole lines of the columns and rows with
    // formatting or a formula of their own; a great many of those (thousands of formatted columns
    // over thousands of rows) and every place is read as before, rather than a set of tens of millions)
    let lines = 0;
    for (const col of this.colDefs.keys()) if (col >= r.c1 && col <= lastC) lines += last - r.r1 + 1;
    if (!wholeCols) for (const col of this.colStyles.keys()) if (col >= r.c1 && col <= lastC) lines += last - r.r1 + 1;
    if (!wholeRows) for (const row of this.rowStyles.keys()) if (row >= r.r1 && row <= last) lines += lastC - r.c1 + 1;
    const places = this.cells.size + this.notes.size + lines;
    const sparse = (wholeCols || wholeRows) && area > Math.max(50_000, places * 4) && places < 4_000_000;
    if (!sparse) {
      for (let row = r.r1; row <= last; row++) {
        if (this.notes.size) notes.push(Array.from({ length: lastC - r.c1 + 1 }, (_, j) => this.noteAt(row, r.c1 + j)));
        const line: (Cell | undefined)[] = [];
        const seen: (string | undefined)[] = [];
        for (let col = r.c1; col <= lastC; col++) { const e = entry(row, col); line.push(e.cell); seen.push(e.seen); }
        cells.push(line);
        shown.push(seen);
      }
    } else if (last >= r.r1) {
      const read: Range = { r1: r.r1, c1: r.c1, r2: last, c2: lastC };
      const places = new Set<number>(this.keysIn(read));
      for (const k of this.spillOwner.keys()) if (inRange(read, rowOf(k), colOf(k))) places.add(k);
      for (const k of this.notes.keys()) if (inRange(read, rowOf(k), colOf(k))) places.add(k);
      // (columns with a formula of their own, and lines whose formatting their empty cells show)
      const lines = (col: number) => { for (let row = r.r1; row <= last; row++) places.add(keyOf(row, col)); };
      for (const col of this.colDefs.keys()) if (col >= r.c1 && col <= lastC) lines(col);
      if (!wholeCols) for (const col of this.colStyles.keys()) if (col >= r.c1 && col <= lastC) lines(col);
      if (!wholeRows) for (const row of this.rowStyles.keys()) if (row >= r.r1 && row <= last) for (let col = r.c1; col <= lastC; col++) places.add(keyOf(row, col));
      const byRow = new Map<number, number[]>();
      for (const k of places) { const row = rowOf(k); const list = byRow.get(row); if (list) list.push(colOf(k)); else byRow.set(row, [colOf(k)]); }
      const none: never[] = [];
      for (let row = r.r1; row <= last; row++) {
        const cols = byRow.get(row);
        if (!cols) { cells.push(none); shown.push(none); if (this.notes.size) notes.push(none); continue; }
        const line: (Cell | undefined)[] = [], seen: (string | undefined)[] = [], noteLine: (CellNote | undefined)[] = [];
        for (const col of cols) {
          const e = entry(row, col);
          if (e.cell) line[col - r.c1] = e.cell;
          // (a value spilled here from an array: the line reaches it, so Paste Values visits it)
          if (e.seen !== undefined) { seen[col - r.c1] = e.seen; if (line.length <= col - r.c1) line.length = col - r.c1 + 1; }
          const n = this.notes.size ? this.noteAt(row, col) : undefined;
          // (a note on an empty cell: the line reaches it, so pasting visits it)
          if (n) { noteLine[col - r.c1] = n; if (line.length <= col - r.c1) line.length = col - r.c1 + 1; }
        }
        cells.push(line);
        shown.push(seen);
        if (this.notes.size) notes.push(noteLine);
      }
    }
    const noted = notes.some((line) => line.some(Boolean));
    const colStyles = wholeCols ? Array.from({ length: r.c2 - r.c1 + 1 }, (_, j) => this.colStyles.get(r.c1 + j)) : undefined;
    // (past the rows and columns read, the blocks of formatted empty cells there, clipped to what is copied)
    const read: Range = { r1: r.r1, c1: r.c1, r2: last, c2: lastC };
    // (read sparsely: every block, the cells read included, since their empty cells were not read)
    const pasts = last >= r.r1 && !sparse ? rangeMinus(r, read) : [r];
    const blocks: RangeStyle[] = [];
    if (wholeCols || wholeRows) {
      for (const past of pasts) {
        for (const x of this.rangeStyles) {
          if (!rangesOverlap(x.range, past)) continue;
          blocks.push({ range: { r1: Math.max(x.range.r1, past.r1) - r.r1, c1: Math.max(x.range.c1, past.c1) - r.c1, r2: Math.min(x.range.r2, past.r2) - r.r1, c2: Math.min(x.range.c2, past.c2) - r.c1 }, style: x.style });
        }
      }
    }
    // (always for whole rows, so pasting a plain row takes a formatted one's formatting away)
    const rowStyles = wholeRows && !wholeCols ? Array.from({ length: r.r2 - r.r1 + 1 }, (_, i) => this.rowStyles.get(r.r1 + i)) : undefined;
    const block: CellBlock = { rows: r.r2 - r.r1 + 1, cols: r.c2 - r.c1 + 1, cells, origin: { row: r.r1, col: r.c1 }, ...(formulas ? { shown } : {}), ...(noted ? { notes } : {}), ...(colStyles ? { colStyles } : {}), ...(blocks.length ? { blocks } : {}), ...(rowStyles ? { rowStyles } : {}) };
    // (not part of what the block says when it is compared or saved as text: only where it may be pasted)
    Object.defineProperty(block, 'from', { value: this.wb, enumerable: false });
    return block;
  }

  /** The used part of a range (null when it holds nothing). */
  clip(r: Range): Range | null {
    const r2 = Math.min(r.r2, Math.max(this.lastRow, this.lastDataRow)), c2 = Math.min(r.c2, this.lastCol);
    if (r2 < r.r1 || c2 < r.c1) return null;
    return { r1: r.r1, c1: r.c1, r2, c2 };
  }

  /**
   * The part of a range up to its last cell with something in it (typed, drawn or spilled), from
   * the range's own top-left corner: formatting alone doesn't count (null when there is nothing).
   */
  clipToValues(r: Range): Range | null {
    const R = this.clip(r);
    if (!R) return null;
    let r2 = -1, c2 = -1;
    for (const k of this.keysIn(R)) {
      const c = this.cells.get(k);
      if (!c?.input && !c?.structure) continue;
      r2 = Math.max(r2, rowOf(k)); c2 = Math.max(c2, colOf(k));
    }
    for (const sp of this.spills.values()) {
      if (sp.r1 > R.r2 || sp.c1 > R.c2 || sp.r2 < R.r1 || sp.c2 < R.c1) continue;
      r2 = Math.max(r2, Math.min(sp.r2, R.r2)); c2 = Math.max(c2, Math.min(sp.c2, R.c2));
    }
    for (const col of this.colDefs.keys()) if (col >= R.c1 && col <= R.c2 && this.lastDataRow >= R.r1) { r2 = Math.max(r2, Math.min(this.lastDataRow, R.r2)); c2 = Math.max(c2, col); }
    return r2 < 0 ? null : { r1: R.r1, c1: R.c1, r2, c2 };
  }

  /**
   * A selection to chart: the selection itself, but one running past the cells in use (whole
   * columns, everything selected) only up to its last cell with something in it (null when empty).
   */
  chartableIn(r: Range): Range | null {
    const used = this.clip(r);
    return used && (used.r2 !== r.r2 || used.c2 !== r.c2) ? this.clipToValues(r) : used;
  }

  // ---------------------------------------------------------------- fill

  /** Is a cell of a block one of those hidden under a merged cell (all but its top left one)? */
  underMerge(area: Range): (row: number, col: number) => boolean {
    // (the sheet's own finder, as it is now, where there are many blocks: this is asked for each of the blocks selected)
    this.mergeAt(area.r1, area.c1);
    const at = this.merges.length > FEW_BLOCKS ? this.mergeFind!.at : mergeFinder(this.merges.filter((m) => rangesOverlap(m, area)));
    return (row, col) => { const m = at(row, col); return !!m && (m.r1 !== row || m.c1 !== col); };
  }

  /**
   * Fill from a block into a larger one that extends it down, up, right or left (Ctrl+D,
   * Ctrl+R, and dragging the fill handle). Formulas move as they would when copied. With
   * `series`, numbers continue their steps (1, 2 → 3, 4) and text ending in a number or a
   * compound letter counts on (S1 → S2, 2a → 2b); otherwise cells are copied. Rows the filter hides
   * are left as they are, and a series counts on over the rows showing.
   */
  fill(src: Range, dst: Range, series = false): void {
    const down = dst.r1 === src.r1 && dst.r2 > src.r2;
    const up = dst.r2 === src.r2 && dst.r1 < src.r1;
    const vertical = down || up || (dst.c1 === src.c1 && dst.c2 === src.c2);
    const out = this.filteredOut();
    const lines = vertical ? src.c2 - src.c1 + 1 : src.r2 - src.r1 + 1;
    // the rows (or columns) filled from and to, in order, without those the filter hides
    const run = (from: number, to: number): number[] => {
      const list: number[] = [];
      for (let i = from; i <= to; i++) if (!vertical || !out(i)) list.push(i);
      return list;
    };
    const from = vertical ? run(src.r1, src.r2) : run(src.c1, src.c2);
    const before = vertical ? run(dst.r1, src.r1 - 1) : run(dst.c1, src.c1 - 1);
    const after = vertical ? run(src.r2 + 1, dst.r2) : run(src.c2 + 1, dst.c2);
    const srcLen = from.length;
    if (!srcLen) return;
    // (the hidden cells under a merged block take nothing: it would sit there unseen)
    const under = this.underMerge(dst);
    // the cells given their property column's own formula, which may take it from the column (takeColumns, below)
    const again: number[] = [];
    for (let l = 0; l < lines; l++) {
      if (!vertical && out(src.r1 + l)) continue;
      // the source cells of this column (or row), in order
      const at = (i: number): [number, number] => (vertical ? [from[i], src.c1 + l] : [src.r1 + l, from[i]]);
      const srcCells = Array.from({ length: srcLen }, (_, i) => {
        const [r, c] = at(i);
        return { r, c, cell: this.cell(r, c), input: this.effectiveInput(r, c) };
      });
      const nums = srcCells.map((s) => (s.input && !s.input.startsWith('=') ? readTyped(s.input).value : null));
      const numeric = series && nums.every((v) => typeof v === 'number');
      const step = numeric && nums.length > 1 ? ((nums[nums.length - 1] as number) - (nums[0] as number)) / (nums.length - 1) : 1;
      const textStep = series && !numeric && srcLen > 1 ? textSeriesStep(srcCells.map((s) => s.input)) : null;
      // each target with its place in the run, counted from the first source cell: negative when filling up or left
      const targets: [number, number][] = [...before.map((x, i): [number, number] => [x, i - before.length]), ...after.map((x, i): [number, number] => [x, srcLen + i])];
      for (const [x, pos] of targets) {
        const [r, c] = vertical ? [x, src.c1 + l] : [src.r1 + l, x];
        if (under(r, c)) continue;
        const idx = ((pos % srcLen) + srcLen) % srcLen;
        const s = srcCells[idx];
        let input = s.input;
        if (input?.startsWith('=')) input = shiftFormula(input, r - s.r, c - s.c);
        else if (numeric) {
          const v = (nums[0] as number) + step * pos;
          input = String(Number(v.toPrecision(15)));
        } else if (series && input) {
          // S1, S2 → S3, S4 (the cells go on as one series); otherwise each cell counts on by itself (a1, b7 → a2, b8)
          input = textStep !== null ? countOn(srcCells[0].input!, textStep * pos) : countOn(input, Math.floor(pos / srcLen));
        }
        if (!s.cell?.input && this.isColumnFormula(r, c, input)) again.push(keyOf(r, c));
        // a cell copied as it is keeps its rich text and its Compound card
        const same = !!s.cell?.input && input === s.cell.input;
        const runs = same ? runsOf(s.cell) : undefined;
        const array = s.cell?.array && input?.startsWith('=') ? { array: { ...s.cell.array } } : s.cell?.dynamic && input?.startsWith('=') ? { dynamic: s.cell.dynamic } : {};
        // (a picture placed in the cell goes with it, as in Excel)
        const rich = (same || !s.cell?.input) && s.cell?.rich && input === s.cell.input ? { rich: { ...s.cell.rich } } : {};
        this.setCell(r, c, { input, structure: s.cell?.structure, style: this.filledStyle(s.r, s.c, r, c), link: s.cell?.link, ...(runs ? { runs } : {}), ...(same && s.cell?.compound ? { compound: s.cell.compound } : {}), ...array, ...rich });
        this.noteCopy(r, c);
      }
    }
    this.takeColumns(again);
  }

  /** Is `input`, pasted here from the copied cell `from`, the property column's formula here as it was the column's there (so takeColumns may give the cell back)? */
  pastesColumn(row: number, col: number, from: Cell | undefined, input: string | undefined): boolean {
    return !!from && fromColumn.has(from) && this.isColumnFormula(row, col, input);
  }

  /** Is `input` the formula the cell's property column gives it? */
  private isColumnFormula(row: number, col: number, input: string | undefined): boolean {
    const def = this.colDefs.get(col);
    return !!def && !!input && row >= def.firstRow && input === shiftFormula(def.formula, row - def.firstRow, 0);
  }

  /**
   * Cells just filled or pasted with their property column's own formula (by key) take it from the
   * column again, and follow its later changes. Not below everything else on the sheet, where only
   * the cell itself makes the column reach: it would go blank, so it keeps a formula of its own.
   */
  takeColumns(keys: Iterable<number>): void {
    const given = new Set(keys);
    if (!given.size) return;
    let reach = -1;
    for (const [k, x] of this.cells) {
      const r = rowOf(k), c = colOf(k);
      if (r <= reach) continue;
      // (the rows that hold data, as recalcAll finds them)
      if (x.structure || (x.input && !given.has(k) && (this.isOverride(r, c) || !this.colDefs.has(c) || r < this.colDefs.get(c)!.firstRow))) reach = r;
    }
    for (const k of given) {
      const r = rowOf(k), c = colOf(k), x = this.cells.get(k);
      if (r <= reach && x && this.isColumnFormula(r, c, x.input)) this.setCell(r, c, { ...x, input: undefined });
    }
  }

  // ---------------------------------------------------------------- inserting and deleting rows and columns

  /**
   * Would inserting `count` rows or columns at `at` push a cell that holds something (typing, a
   * structure, a link, a note or a sparkline) off the end of the sheet? Excel refuses such an insert ("To
   * prevent possible loss of data, Excel cannot shift nonblank cells off of the worksheet"): the
   * caller asks first. Cells with only a look are not counted, as Excel drops those.
   */
  insertLosesData(axis: 'row' | 'col', at: number, count: number): boolean { return this.insertsLoseData(axis, [{ at, n: count }]); }

  /** The same for several inserts made in one go (`lines`: the places as they are numbered before any of them, top to bottom). */
  insertsLoseData(axis: 'row' | 'col', lines: readonly { at: number; n: number }[]): boolean {
    // the first line that would go past the end: each goes on by what is put in at or above it
    const edge = axis === 'row' ? MAX_ROWS : MAX_COLS;
    let first = edge, by = 0;
    for (const [i, { at, n }] of lines.entries()) {
      by += n;
      const from = Math.max(at, edge - by);
      if (from < (lines[i + 1]?.at ?? edge)) { first = from; break; }
    }
    const pos = (k: number) => (axis === 'row' ? rowOf(k) : colOf(k));
    for (const k of this.notes.keys()) if (pos(k) >= first) return true;
    if (this.sparklines.some((g) => g.items.some((it) => (axis === 'row' ? it.row : it.col) >= first))) return true;
    for (const [k, c] of this.cells) if (pos(k) >= first && (c.input || c.structure || c.link || c.compound || c.rich)) return true;
    return false;
  }

  /** Cells followed while rows and columns go in or out (see follow). */
  private followed = new Set<Followed>();
  /** Follow a cell while a window that writes to it is open: `at` is where it is now (null: deleted, from `last`). Undo and Redo move it too. `column`: only its column counts, not the row. */
  follow(row: number, col: number, column = false): { readonly at: { row: number; col: number } | null; readonly last: { row: number; col: number }; stop(): void } {
    const place = { column, at: { row, col } as At, last: { row, col }, stop: () => { this.followed.delete(place); } };
    this.followed.add(place);
    return place;
  }
  /** Who is told of each cell a structure is copied to while its drawing is open (watchCopies). */
  private copyWatchers = new Set<(row: number, col: number, st: Structure) => void>();
  /** Be told of each cell a structure is copied to (pasted, filled, by Advanced Filter), but not of one cut or sorted to another cell. Returns what ends it. */
  watchCopies(told: (row: number, col: number, st: Structure) => void): () => void {
    this.copyWatchers.add(told);
    return () => { this.copyWatchers.delete(told); };
  }
  /** A copy was put in this cell: tells those watching, when it is a structure. */
  noteCopy(row: number, col: number): void {
    const st = this.copyWatchers.size ? this.cell(row, col)?.structure : undefined;
    if (st) for (const told of this.copyWatchers) told(row, col, st);
  }
  /** Move the cells followed as rows or columns go in or out; noted with the change, so Undo and Redo move them too. */
  private moveFollowed(axis: Shift['axis'], to: Shift['to'], from?: Shift['from']): void {
    const shift: Shift = { s: this, axis, to, from, was: new Map(), then: new Map() };
    this.wb.noteShift(shift);
    this.followOn(shift);
  }
  /** The cells followed go where a shift takes them. */
  followOn({ axis, to, was, then }: Shift): void {
    for (const p of this.followed) {
      if (p.column && axis !== 'col') continue;
      was.set(p, p.at);
      const k = p.at && to(keyOf(p.at.row, p.at.col));
      if (p.at) p.last = p.at;
      p.at = k === null ? null : { row: rowOf(k), col: colOf(k) };
      // (redone: a cell this put in is where it was before the Undo that took it out)
      const again = then.get(p);
      if (!p.at && again) p.at = again;
    }
  }
  /** The cells followed go back to where they were before a shift: one followed only since then, to the cell the shift took there. */
  followBack({ axis, to, from, was, then }: Shift): void {
    const max = axis === 'row' ? MAX_ROWS : MAX_COLS;
    const back = ({ row, col }: { row: number; col: number }): At => {
      if (from) { const k = from(keyOf(row, col)); return k === null ? null : { row: rowOf(k), col: colOf(k) }; }
      const want = keyOf(row, col), here = axis === 'row' ? row : col;
      for (let d = 0; d < max; d++) for (const i of [here - d, here + d]) {
        if (i < 0 || i >= max) continue;
        const at = axis === 'row' ? { row: i, col } : { row, col: i };
        if (to(keyOf(at.row, at.col)) === want) return at;
      }
      return null;
    };
    for (const p of this.followed) {
      if (p.column && axis !== 'col') continue;
      if (p.at) { then.set(p, p.at); p.last = p.at; } else then.delete(p);
      p.at = was.has(p) ? was.get(p)! : p.at && back(p.at);
    }
  }

  /** Delete Sheet Rows of many blocks (last first, none overlapping): in one pass, as each delete by itself moves every cell and reads every formula again. */
  deleteRowRuns(runs: readonly { at: number; n: number }[]): void {
    const gone = (r: number | undefined) => r !== undefined && runs.some(({ at, n }) => r >= at && r < at + n);
    // (a deleted header row is left to the single deletes: they turn Header Row off and take a table's filter with it)
    // (a property column that reads another row than each cell's own is moved right only one delete at a time)
    const readsElsewhere = (d: ColumnDef) => formulaRefs(d.formula).some((r) => r.kind !== 'cols' && [r.a, r.b].some((x) => x && !x.absRow && (x.row !== d.firstRow || (r.sheet !== undefined && r.sheet.toLowerCase() !== this.name.toLowerCase()))));
    if (runs.length <= 20 || [...this.colDefs.values()].some(readsElsewhere) || gone(this.filter?.range.r1) || this.tables.some((t) => t.header && gone(t.range.r1))) {
      for (const { at, n } of runs) this.deleteRows(at, n);
      return;
    }
    const rows: number[] = [];
    for (const { at, n } of runs) for (let i = 0; i < n; i++) rows.push(at + i);
    this.moveRows(RowMoves.remove(rows));
  }

  /** Pass the formulas of the tables' calculated columns (TableDef.columns' `calc`, as an Excel file has them) through what `how` gives for each table (null: they stay). */
  mapCalcs(how: (t: TableDef) => ((f: string) => string) | null): void {
    const next = this.tables.map((t) => {
      const fn = t.columns?.some((c) => c.calc) ? how(t) : null;
      if (!fn) return t;
      const columns = t.columns!.map((c) => { const calc = c.calc && calcMapped(c.calc, fn); return calc === c.calc ? c : { ...c, calc }; });
      return columns.some((c, i) => c !== t.columns![i]) ? { ...t, columns } : t;
    });
    if (next.some((t, i) => t !== this.tables[i])) this.setTables(next);
  }

  insertRows(at: number, count = 1): void { this.shiftAxis('row', at, count); }
  deleteRows(at: number, count = 1): void { this.shiftAxis('row', at, -count); }
  insertCols(at: number, count = 1): void { this.shiftAxis('col', at, count); }
  deleteCols(at: number, count = 1): void { this.shiftAxis('col', at, -count); }

  /** Many rows put in or taken out in one pass (Subtotal's), as insertRows and deleteRows would one place at a time. */
  moveRows(m: RowMoves): void {
    if (this.filter && !m.span(this.filter.range.r1, this.filter.range.r2)) {
      // (the filter goes with its rows: left to the single deletes, which also show what it hid)
      for (const st of m.steps()) this.shiftAxis('row', st.at, st.count);
      return;
    }
    const place = (k: number) => { const r = m.row(rowOf(k)); return r === null ? null : keyOf(r, colOf(k)); };
    // taken out, then put back in their new places
    const shiftMap = <V>(field: MapField, map: Map<number, V>, to: (k: number) => number | null) => {
      const moving = [...map].map(([k, v]) => [k, to(k), v] as const).filter(([k, n]) => n !== k);
      for (const [k] of moving) this.put(field, map, k, undefined);
      for (const [, n, v] of moving) if (n !== null) this.put(field, map, n, v);
    };
    shiftMap('cells', this.cells, place);
    this.moveFollowed('row', place);
    shiftMap('notes', this.notes, place);
    const row = (r: number) => m.row(r), folds = foldedSpans(this, 'row');
    shiftMap('rowHeights', this.rowHeights, row);
    shiftMap('fittedRows', this.fittedRows, row);
    shiftMap('hiddenRows', this.hiddenRows, row);
    shiftMap('rowStyles', this.rowStyles, row);
    shiftMap('rowLevels', this.rowLevels, row);
    putFoldedSpans(this, 'row', folds, row);
    // a list whose items move: the same list back when none did
    const moveList = <T>(list: T[], fn: (x: T) => T | null): T[] => {
      const next = list.map(fn);
      return next.every((x, i) => x === list[i]) ? list : next.filter((x) => x !== null) as T[];
    };
    const block = <R extends Range>(r: R): R | null => {
      const s = m.span(r.r1, r.r2);
      return !s ? null : s[0] === r.r1 && s[1] === r.r2 ? r : { ...r, r1: s[0], r2: s[1] };
    };
    const cornerOf = <T extends { at: { row: number; col: number } }>(x: T): T => {
      const r = m.corner(x.at.row);
      return r === x.at.row ? x : { ...x, at: { ...x.at, row: r } };
    };
    const change = <T>(list: T[], fn: (x: T) => T | null, set: (next: T[]) => void) => {
      const next = moveList(list, fn);
      if (next !== list) set(next);
    };
    change(this.merges, (r) => { const n = block(r); return n && n.r1 === n.r2 && n.c1 === n.c2 ? null : n; }, (l) => this.setMerges(l));
    change(this.extracts, block, (l) => this.setExtracts(l));
    change(this.rangeStyles, (x) => { const range = block(x.range); return range === x.range ? x : range ? { ...x, range } : null; }, (l) => this.setRangeStyles(l));
    // (the formula of a table's calculated column moves a step at a time, as shiftAxis moves it: before the table does)
    const steps = m.steps();
    const chs = steps.map((st): SheetChange => ({ sheet: this.name, axis: 'row', at: st.at, count: st.count }));
    this.mapCalcs((t) => (f) => chs.reduce((x, ch) => afterRows(x.formula, x.first, x.last, ch, t.header), { formula: f, first: firstRecord(t), last: lastRecord(t) }).formula);
    change(this.tables, (x) => {
      const range = block(x.range), sort = x.sortState && moveSortKept(x.sortState, block);
      // (its Totals Row went)
      const untotaled = !!x.totals && m.row(x.range.r2) === null;
      return range === x.range && sort === x.sortState ? x : range ? { ...x, ...(untotaled ? { totals: false } : {}), range, sortState: sort } : null;
    }, (l) => this.setTables(l));
    if (this.excel) this.assign('excel', moveSheetKept(this.excel, block));
    // (the last row the file showed moves with its rows, so those rows are still listed when this is saved;
    // taken out itself, it is the last one above that stays: the rows that come up are hidden ones)
    const shownTo = this.fileRowHeight?.shownTo;
    if (shownTo !== undefined) { const to = m.span(0, shownTo)?.[1] ?? -1; if (to !== shownTo) this.assign('fileRowHeight', { ...this.fileRowHeight!, shownTo: to }); }
    change(this.charts, cornerOf, (l) => this.setCharts(l));
    change(this.objects, (o) => (o.placement === 'absolute' ? o : cornerOf(o)), (l) => this.setObjects(l));
    change(this.dataTables, (x) => { const ref = block(x.ref); return ref === x.ref ? x : ref ? movedDataTable(x, ref, place) : null; }, (l) => this.setDataTables(l));
    change(this.pivots, (p) => {
      const last = p.last && (block(p.last) ?? undefined), next = cornerOf(p);
      // (rows put in or taken out inside its report: Excel's parts no longer say how it is laid out)
      const cut = p.file && (last && last.r2 - last.r1) !== (p.last && p.last.r2 - p.last.r1) ? { cut: true } : {};
      return last === p.last ? next : { ...next, last, ...cut };
    }, (l) => this.setPivots(l));
    change(this.sparklines, (g) => {
      const items = moveList(g.items, (it) => { const r = m.row(it.row); return r === null ? null : r === it.row ? it : { ...it, row: r }; });
      return items === g.items ? g : items.length ? { ...g, items } : null;
    }, (l) => this.setSparklines(l));
    // rules, frozen panes, objects kept from Excel and the page setup move a step at a time, as shiftAxis moves them
    for (const ch of chs) this.moveFreeze(ch);
    const ruled = <T extends CondFormat | Validation>(kind: Kind<T>, list: T[]) => list.flatMap((x) => chs.reduce<T | null>((y, ch) => y && adjustRule(kind, y, this.name, ch, (q) => rangeAfter(q, ch)), x) ?? []);
    const cfs = ruled(CONDITIONAL, this.condFormats), vs = ruled(VALIDATION, this.validations);
    if (JSON.stringify(cfs) !== JSON.stringify(this.condFormats)) this.setCondFormats(cfs);
    if (JSON.stringify(vs) !== JSON.stringify(this.validations)) this.setValidations(vs);
    this.wb.adjustOtherRules({ sheet: this.name, axis: 'row', cuts: m.cuts(), ref: (r, on) => m.ref(r, on, this.name) });
    if (this.ole?.length) this.assign('ole', moveList(this.ole, (o) => steps.reduce((x, st) => shiftOle(x, 'row', st.at, st.count), o)));
    if (this.pageSetup) {
      const ps = steps.reduce((x, st) => shiftSetup(x, 'row', st.at, st.count), this.pageSetup);
      if (JSON.stringify(ps) !== JSON.stringify(this.pageSetup)) this.setPageSetup(Object.keys(ps).length ? ps : null);
    }
    if (this.filter) {
      const range = block(this.filter.range)!;
      if (range !== this.filter.range) this.assign('filter', { ...this.filter, range });
    }
    for (const [col, d] of [...this.colDefs]) {
      // (its first row taken out: the first row left below it takes over, with that row's formula)
      let first = d.firstRow;
      if (!m.inserting) while (m.row(first) === null) first++;
      const firstRow = m.row(first) ?? d.firstRow, formula = m.formula(shiftFormula(d.formula, first - d.firstRow, 0), this.name, this.name);
      if (firstRow !== d.firstRow || formula !== d.formula) this.setColDef(col, { ...d, firstRow, formula });
    }
    this.wb.rewriteAllFormulas((f, home) => m.formula(f, home, this.name), {
      colDefs: (s) => s === this, tables: (s) => s === this, rules: true, relativeName: (f, home) => mapRefs(f, (r) => moveNameRef(r, 'row', (x) => m.ref(x, home, this.name), (at, step) => m.past(at, step))),
    });
  }

  /** Frozen panes: rows or columns put in above the freeze line, or taken out, move the line with the cells beside it. */
  private moveFreeze({ axis, at, count }: SheetChange): void {
    const edge = axis === 'row' ? MAX_ROWS : MAX_COLS;
    const line = (n: number) => (count > 0 ? (at < n ? Math.min(n + count, edge - 1) : n) : n - Math.max(0, Math.min(n, at - count) - at));
    const F = this.frozen, { rows, cols, top = 0, left = 0 } = F;
    if (axis === 'row' ? rows && line(rows) !== rows : cols && line(cols) !== cols) {
      if (axis === 'row') this.setFrozen(line(rows), cols, line(top), left);
      else this.setFrozen(rows, line(cols), top, line(left));
    }
    // (a split window's line too)
    const S = this.split, now = S && line(axis === 'row' ? S.rows : S.cols);
    if (S && now !== (axis === 'row' ? S.rows : S.cols)) this.setSplit(axis === 'row' ? { ...S, rows: now! } : { ...S, cols: now! });
  }

  private shiftAxis(axis: 'row' | 'col', at: number, count: number): void {
    const ch: SheetChange = { sheet: this.name, axis, at, count };
    const pos = (k: number) => (axis === 'row' ? rowOf(k) : colOf(k));
    const moved = (k: number): number | null => {
      const p = pos(k);
      if (p < at) return k;
      if (count < 0 && p < at - count) return null;
      // (a cell pushed past the last row or column is dropped: its key must not wrap round into
      // the next row's first columns, over the cells there)
      if (p + count >= (axis === 'row' ? MAX_ROWS : MAX_COLS)) return null;
      return axis === 'row' ? keyOf(rowOf(k) + count, colOf(k)) : keyOf(rowOf(k), colOf(k) + count);
    };
    // the tables whose header row is deleted, with the names it gave their columns
    const headless = new Map<number, string[]>();
    if (axis === 'row' && count < 0) for (const t of this.tables) {
      if (!t.header || t.range.r1 < at || t.range.r1 >= at - count) continue;
      const names = Array.from({ length: t.range.c2 - t.range.c1 + 1 }, (_, i) => this.shownText(t.range.r1, t.range.c1 + i));
      headless.set(t.id, tableColumnNames(names));
    }
    const F0 = this.filter?.range;
    const filteredTable = !!F0 && this.tables.some((t) => headless.has(t.id) && t.range.r1 === F0.r1 && rangesOverlap(t.range, F0));
    this.moveFollowed(axis, moved);
    // the cells: taken out, then put back in their new places (formulas everywhere are fixed below)
    const old = [...this.cells];
    for (const [k] of old) if (moved(k) !== k) this.put('cells', this.cells, k, undefined);
    for (const [k, c] of old) {
      const nk = moved(k);
      if (nk !== null && nk !== k && (axis === 'row' ? rowOf(nk) : colOf(nk)) < (axis === 'row' ? MAX_ROWS : MAX_COLS)) this.put('cells', this.cells, nk, c);
    }
    // notes go with their cells (and with them when they are deleted)
    if (this.notes.size) {
      const oldNotes = [...this.notes];
      for (const [k] of oldNotes) if (moved(k) !== k) this.put('notes', this.notes, k, undefined);
      for (const [k, n] of oldNotes) {
        const nk = moved(k);
        if (nk !== null && nk !== k && (axis === 'row' ? rowOf(nk) : colOf(nk)) < (axis === 'row' ? MAX_ROWS : MAX_COLS)) this.put('notes', this.notes, nk, n);
      }
    }
    // (what is pushed past the last row or column is dropped, never kept at an index the sheet doesn't have)
    const edge = axis === 'row' ? MAX_ROWS : MAX_COLS, folds = foldedSpans(this, axis);
    const shiftMap = <V>(field: MapField, map: Map<number, V>, onAxis: boolean) => {
      if (!onAxis) return;
      const entries = [...map];
      for (const [i] of entries) if (i >= at) this.put(field, map, i, undefined);
      for (const [i, v] of entries) {
        if (i < at) continue;
        if (count < 0 && i < at - count) continue;
        if (i + count >= edge) continue;
        this.put(field, map, i + count, v);
      }
    };
    /** Where a corner cell goes (a chart, a picture, a PivotTable), kept on the sheet. */
    const corner = (i: number) => Math.min(i < at ? i : count > 0 ? i + count : i >= at - count ? i + count : at, edge - 1);
    shiftMap('rowHeights', this.rowHeights, axis === 'row');
    shiftMap('fittedRows', this.fittedRows, axis === 'row');
    shiftMap('hiddenRows', this.hiddenRows, axis === 'row');
    shiftMap('colWidths', this.colWidths, axis === 'col');
    shiftMap('hiddenCols', this.hiddenCols, axis === 'col');
    shiftMap('colStyles', this.colStyles, axis === 'col');
    shiftMap('rowStyles', this.rowStyles, axis === 'row');
    shiftMap('colDefs', this.colDefs, axis === 'col');
    shiftMap('rowLevels', this.rowLevels, axis === 'row');
    shiftMap('colLevels', this.colLevels, axis === 'col');
    putFoldedSpans(this, axis, folds, (i) => (i < at ? i : count < 0 && i < at - count ? null : i + count < edge ? i + count : null));
    // blocks: merged cells and the filter
    const moveRange = (r: Range): Range | null => rangeAfter(r, ch);
    this.moveFreeze(ch);
    const oldFilterRows = this.filter && Object.keys(this.filter.conditions).length ? this.filterRows() : null;
    const merges = this.merges.map(moveRange).filter((r): r is Range => !!r && !(r.r1 === r.r2 && r.c1 === r.c2));
    if (JSON.stringify(merges) !== JSON.stringify(this.merges)) this.setMerges(merges);
    if (this.extracts.length) {
      const ex = this.extracts.map(moveRange).filter((r): r is Range => !!r);
      if (JSON.stringify(ex) !== JSON.stringify(this.extracts)) this.setExtracts(ex);
    }
    // conditional formatting and tables move and stretch with their cells
    if (this.condFormats.length) {
      const cfs = this.condFormats.flatMap((cf) => adjustRule(CONDITIONAL, cf, this.name, ch, moveRange) ?? []);
      if (JSON.stringify(cfs) !== JSON.stringify(this.condFormats)) this.setCondFormats(cfs);
    }
    // formatted blocks move and stretch with their cells too
    if (this.rangeStyles.length) {
      // (clipped to the sheet: rows or columns pushed past its end are gone, as in Excel)
      const rs = this.rangeStyles.map((x) => {
        const m = moveRange(x.range);
        return m && m.r1 < MAX_ROWS && m.c1 < MAX_COLS ? { ...x, range: { ...m, r2: Math.min(m.r2, MAX_ROWS - 1), c2: Math.min(m.c2, MAX_COLS - 1) } } : null;
      }).filter((x): x is RangeStyle => !!x);
      if (JSON.stringify(rs) !== JSON.stringify(this.rangeStyles)) this.setRangeStyles(rs);
    }
    if (this.tables.length) {
      // (a table's calculated column is written for its first record: the first one left takes over, and a row put in above that is the first)
      if (axis === 'row') this.mapCalcs((t) => (f) => afterRows(f, firstRecord(t), lastRecord(t), ch, t.header).formula);
      // (the Total Row deleted: the table has none from then on, rather than its last record being taken for it)
      const totalsGone = (t: TableDef) => axis === 'row' && count < 0 && !!t.totals && t.range.r2 >= at && t.range.r2 < at - count;
      // (nor its first record for the header row, once that is deleted: Header Row is off, and the table keeps its columns' names)
      const headerGone = (t: TableDef): Partial<TableDef> => {
        const names = headless.get(t.id);
        if (!names) return {};
        const calc = (n: string) => t.columns?.find((x) => x.name.toLowerCase() === n.toLowerCase())?.calc;
        return { header: false, columns: names.map((name) => { const c = calc(name); return c ? { name, calc: c } : { name }; }) };
      };
      // (a table without a header row keeps its names by place: they go with their columns, and new columns have none yet)
      const named = (t: TableDef): Partial<TableDef> => {
        if (axis === 'row' || t.header || !t.columns?.length) return {};
        const { c1, c2 } = t.range, list = Array.from({ length: c2 - c1 + 1 }, (_, i) => t.columns![i] ?? { name: '' });
        if (count < 0) return { columns: list.filter((_, i) => c1 + i < at || c1 + i >= at - count) };
        if (at <= c1 || at > c2) return {};
        // (the columns there keep their names: a new one takes the next that is free)
        const had = tableColumnNames(list.map((x) => x.name)), taken = new Set(had.map((n) => n.toLowerCase()));
        let n = at - c1 + 1;
        const fresh = Array.from({ length: count }, () => {
          while (taken.has(`column${n}`)) n++; // bounded: each number is passed over once, for a column that has it
          return { name: `Column${n++}` };
        });
        const kept = list.map((x, i) => ({ ...x, name: had[i] }));
        return { columns: [...kept.slice(0, at - c1), ...fresh, ...kept.slice(at - c1)] };
      };
      const ts = this.tables.map((t) => ({ ...t, ...named(t), ...(totalsGone(t) ? { totals: false } : {}), ...headerGone(t), range: moveRange(t.range)!, ...(t.sortState ? { sortState: moveSortKept(t.sortState, moveRange) } : {}) })).filter((t) => t.range);
      if (JSON.stringify(ts) !== JSON.stringify(this.tables)) this.setTables(ts);
    }
    // the addresses in what is kept for Excel alone (Allow Edit Ranges, the last sort, ignored errors)
    if (this.excel) this.assign('excel', moveSheetKept(this.excel, moveRange));
    // (the last row the file showed moves with its rows, as in moveRows)
    const shownRow = axis === 'row' ? this.fileRowHeight?.shownTo : undefined;
    if (shownRow !== undefined) { const to = count < 0 && shownRow >= at && shownRow < at - count ? at - 1 : corner(shownRow); if (to !== shownRow) this.assign('fileRowHeight', { ...this.fileRowHeight!, shownTo: to }); }
    if (this.validations.length) {
      const vs = this.validations.flatMap((v) => adjustRule(VALIDATION, v, this.name, ch, moveRange) ?? []);
      if (JSON.stringify(vs) !== JSON.stringify(this.validations)) this.setValidations(vs);
    }
    // charts sit where their corner cell goes (at the edge of a deleted block when it goes)
    if (this.charts.length) {
      const cs = this.charts.map((c) => {
        const i = axis === 'row' ? c.at.row : c.at.col;
        const n = corner(i);
        return n === i ? c : { ...c, at: axis === 'row' ? { ...c.at, row: n } : { ...c.at, col: n } };
      });
      if (cs.some((c, i) => c !== this.charts[i])) this.setCharts(cs);
    }
    if (this.objects.length) {
      const os = this.objects.map((o) => {
        if (o.placement === 'absolute') return o;
        const i = axis === 'row' ? o.at.row : o.at.col;
        const n = corner(i);
        return n === i ? o : { ...o, at: axis === 'row' ? { ...o.at, row: n } : { ...o.at, col: n } };
      });
      if (os.some((o, i) => o !== this.objects[i])) this.setObjects(os);
    }
    // objects embedded by Excel (kept, not shown) move with their cells (G2-01)
    if (this.ole?.length) {
      const os = this.ole.map((o) => shiftOle(o, axis, at, count));
      if (os.some((o, i) => o !== this.ole![i])) this.assign('ole', os);
    }
    if (this.dataTables.length) {
      const ts = this.dataTables.flatMap((t) => { const ref = moveRange(t.ref); return !ref ? [] : sameRange(ref, t.ref) ? [t] : [movedDataTable(t, ref, moved)]; });
      if (ts.length !== this.dataTables.length || ts.some((t, i) => t !== this.dataTables[i])) this.setDataTables(ts);
    }
    // a PivotTable's report sits where its corner cell goes (its source follows in rewriteAllFormulas)
    if (this.pivots.length) {
      const ps = this.pivots.map((p) => {
        const i = axis === 'row' ? p.at.row : p.at.col;
        const n = corner(i);
        const last = p.last ? moveRange(p.last) ?? undefined : undefined;
        const size = (r: Range | undefined) => (r ? [r.r2 - r.r1, r.c2 - r.c1].join() : '');
        const cut = p.file && size(last) !== size(p.last) ? { cut: true } : {};
        return n === i && last === p.last ? p : { ...p, at: axis === 'row' ? { ...p.at, row: n } : { ...p.at, col: n }, last, ...cut };
      });
      if (ps.some((p, i) => p !== this.pivots[i])) this.setPivots(ps);
    }
    // sparklines sit where their cells go (and go with them when they are deleted)
    if (this.sparklines.length) {
      const sl = moveSparklines(this.sparklines, axis, at, count);
      if (JSON.stringify(sl) !== JSON.stringify(this.sparklines)) this.setSparklines(sl);
    }
    if (this.pageSetup) {
      const ps = shiftSetup(this.pageSetup, axis, at, count);
      if (JSON.stringify(ps) !== JSON.stringify(this.pageSetup)) this.setPageSetup(Object.keys(ps).length ? ps : null);
    }
    let reapplyFilter = false;
    if (this.filter) {
      // (a table's filter goes with its header row, where its buttons are)
      const range = filteredTable ? null : moveRange(this.filter.range);
      if (!range) {
        this.assign('filter', null);
        if (oldFilterRows) {
          const movedRows = axis === 'row' ? moveRange({ r1: oldFilterRows.r1, c1: 0, r2: oldFilterRows.r2, c2: 0 }) : oldFilterRows;
          if (movedRows) for (const r of [...this.hiddenRows.keys()]) if (r >= movedRows.r1 && r <= movedRows.r2) this.setRowHidden(r, false);
          openShownGroups(this, 'row');
        }
      } else {
        const conditions: Record<number, Condition> = {};
        let dropped = false;
        for (const [c, cond] of Object.entries(this.filter.conditions)) {
          const col = Number(c);
          if (axis === 'row' || col < at) conditions[col] = cond;
          else if (count > 0) { if (col + count < edge) conditions[col + count] = cond; else dropped = true; }
          else if (col >= at - count) conditions[col + count] = cond;
          else dropped = true;
        }
        this.assign('filter', { range, conditions });
        if (dropped) {
          if (!Object.keys(conditions).length) this.showFilterRows();
          else reapplyFilter = true;
        }
      }
    }
    // property columns start lower when rows go in above them
    if (axis === 'row') {
      for (const [col, d] of [...this.colDefs]) {
        let firstRow = d.firstRow, base = d.formula;
        if (count < 0 && firstRow >= at && firstRow < at - count) {
          // its first row is deleted: the first row left below it takes over, with that row's formula
          base = shiftFormula(d.formula, at - count - firstRow, 0);
          firstRow = at;
        } else if (firstRow >= at) firstRow += count;
        // (firstRow as it was before the change: the first of its rows still there)
        const first = d.firstRow >= at && firstRow === at && count < 0 ? at - count : d.firstRow;
        const formula = adjustTemplate(base, this.name, ch, first, Math.max(first, this.lastDataRow));
        if (firstRow !== d.firstRow || formula !== d.formula) this.setColDef(col, { ...d, firstRow, formula });
      }
    }
    this.wb.adjustAllFormulas(ch);
    // a condition went with its column: the hidden rows the other conditions let through show
    // again, as applying the filter would show them (a row a condition can't tell, such as an
    // unreadable drawing, shows; rows another condition fails stay hidden; no row is newly hidden)
    if (reapplyFilter) {
      this.wb.recalc();
      // (the rows the filter covered before the column went: rows emptied by the deletion are
      // still among them, and no row past them is shown)
      const rows = oldFilterRows;
      const conds = Object.entries(this.filter!.conditions).map(([c, cond]) => [Number(c), cond] as const);
      if (rows) for (const r of [...this.hiddenRows.keys()]) if (r >= rows.r1 && r <= rows.r2 && conds.every(([col, cond]) => this.passes(r, col, cond) !== false)) this.setRowHidden(r, false);
      openShownGroups(this, 'row');
    }
  }

  // ---------------------------------------------------------------- sorting and filtering

  /**
   * The lines (rows, or columns `across`) of a block that hold anything a sort reads or moves: a
   * cell, a value (a spilled one, a property column's), a note, a look of the whole line, or a hidden line, in order. Null
   * unless the block is far longer than what the sheet holds (a table formatted to the foot of the
   * sheet with a few records in it): then each of its lines is read.
   */
  private sortLines(r: Range, across: boolean): number[] | null {
    const first = across ? r.c1 : r.r1, last = across ? r.c2 : r.r2;
    const hidden = across ? this.hiddenCols : this.hiddenRows, filled = across ? this.colStyles : this.rowStyles;
    // (the look of an empty line goes with it as the look of each of its cells: of too many cells to write, it stays where it is)
    const looks = [...filled.keys()].filter((line) => line >= first && line <= last);
    const moved = looks.length * (across ? r.r2 - r.r1 + 1 : r.c2 - r.c1 + 1) <= MOST_LOOKS ? looks : [];
    if (last - first + 1 <= 4 * (this.cells.size + this.values.size + this.notes.size + hidden.size + moved.length) + 1000) return null;
    const held = new Set<number>();
    const add = (k: number) => { const row = rowOf(k), col = colOf(k); if (inRange(r, row, col)) held.add(across ? col : row); };
    for (const k of this.cells.keys()) add(k);
    for (const k of this.values.keys()) add(k);
    for (const k of this.notes.keys()) add(k);
    for (const line of hidden.keys()) if (line >= first && line <= last) held.add(line);
    for (const line of moved) held.add(line);
    // (and those of a block of empty cells with formatting, where it is not alike all the way down)
    for (const { range: b } of this.rangeStyles) {
      if (!rangesOverlap(b, r)) continue;
      const from = Math.max(first, across ? b.c1 : b.r1), to = Math.min(last, across ? b.c2 : b.r2);
      if (to - from < MOST_FORMATTED_LINES && (from > first || to < last)) for (let line = from; line <= to; line++) held.add(line);
    }
    return [...held].sort((a, b) => a - b);
  }

  /**
   * Whether merged cells keep a block from being sorted: a value would move under one and be hidden (Excel refuses it too).
   * Cells merged the same way in every line, within the line, move with it.
   */
  sortStopped(r: Range, across = false): boolean {
    // (whole columns, or rows: as far as the sheet is in use, which is all a sort moves)
    const lines = across ? Math.min(r.c2, this.lastCol) - r.c1 + 1 : Math.min(r.r2, this.lastRow) - r.r1 + 1, alike = new Map<string, number>();
    for (const m of this.merges) {
      if (!rangesOverlap(m, r)) continue;
      if (across ? m.c1 !== m.c2 : m.r1 !== m.r2) return true;
      const k = across ? `${m.r1}:${m.r2}` : `${m.c1}:${m.c2}`;
      alike.set(k, (alike.get(k) ?? 0) + 1);
    }
    return [...alike.values()].some((n) => n !== lines);
  }

  /**
   * Sort the rows of a block by some columns (the first key first), or with `byColumns` its
   * columns by some rows. Empty cells go last either way, as in Excel. Structures sort by
   * molecular weight. Formulas move with their rows (or columns), and so do notes. The rows a
   * filter hides stay where they are, and the others are sorted around them, as in Excel (or are
   * sorted too, with `filteredToo`).
   */
  sort(r: Range, keys: SortKey[], opts: SortOptions = {}): void {
    const across = !!opts.byColumns;
    if (this.sortStopped(r, across)) return;
    const first = across ? r.c1 : r.r1;
    // (a block far longer than what it holds sorts only the lines holding something: the empty
    // ones would come last, in their order, and are left out of the work, not out of the result)
    const sparse = this.sortLines(r, across);
    const skip = across || opts.filteredToo ? () => false : this.filteredOut();
    // the rows left where they are, in order; `rank` numbers the other lines from the top, and `slot` is the line of a number
    const left = across ? [] : [...this.hiddenRows.keys()].filter((row) => row >= r.r1 && row <= r.r2 && skip(row)).sort((a, b) => a - b);
    const under = (list: number[], line: number) => { let lo = 0, hi = list.length; while (lo < hi) { const m = (lo + hi) >> 1; if (list[m] < line) lo = m + 1; else hi = m; } return lo; };
    const rank = (line: number) => line - first - under(left, line);
    const slot = (n: number) => { let lo = 0, hi = left.length; while (lo < hi) { const m = (lo + hi) >> 1; if (left[m] - first - m <= n) lo = m + 1; else hi = m; } return first + n + lo; };
    const lines: number[] = [];
    if (sparse) { for (const i of sparse) if (!skip(i)) lines.push(i); } else for (let i = first; i <= (across ? r.c2 : r.r2); i++) if (!skip(i)) lines.push(i);
    const keyValue = (line: number, at: number): Value => {
      const [row, col] = across ? [at, line] : [line, at];
      const c = this.cell(row, col);
      if (c?.structure) {
        const p = this.wb.chem?.structure(c.structure, this.wb.drawingStyle);
        // (a structure with a wildcard atom has no weight: it sorts with the empty cells)
        return p && !isError(p) && !hasWildcard(p) ? p.mw : null;
      }
      return this.value(row, col);
    };
    const shown = (line: number, at: number): string => (across ? this.shownText(at, line) : this.shownText(line, at)).toLowerCase();
    const keyed = lines.map((line) => ({
      line,
      k: keys.map((key) => keyValue(line, key.col)),
      // where the value comes in a custom order (past the end when it isn't in it)
      o: keys.map((key) => (key.custom ? orderIn(key.custom, shown(line, key.col)) : 0)),
    }));
    keyed.sort((a, b) => {
      for (let i = 0; i < keys.length; i++) {
        const x = a.k[i], y = b.k[i];
        const ex = x === null || x === '', ey = y === null || y === '';
        if (ex || ey) { if (ex !== ey) return ex ? 1 : -1; continue; }
        const errx = isError(x), erry = isError(y);
        if (errx || erry) { if (errx !== erry) return errx ? 1 : -1; continue; }
        let c = keys[i].custom ? a.o[i] - b.o[i] : 0;
        if (!c) c = compareValues(x, y);
        // with Case Sensitive, equal text puts lowercase first (as Excel does)
        if (!c && opts.caseSensitive && typeof x === 'string' && typeof y === 'string') c = caseOrder(x, y);
        if (c) return keys[i].descending ? -c : c;
      }
      return a.line - b.line;
    });
    // where each line goes: in order from the top, except that with only the lines holding
    // something, those whose keys are all empty go where they would among every empty line (after
    // the lines with a key, in their order)
    const isEmpty = (x: Value) => x === null || x === '';
    const keyedLines = sparse ? keyed.filter((x) => !x.k.every(isEmpty)).map((x) => x.line).sort((a, b) => a - b) : [];
    const dest = keyed.map((x, i) => slot(!sparse || i < keyedLines.length ? i : keyedLines.length + rank(x.line) - under(keyedLines, x.line)));
    if (keyed.every((x, i) => x.line === dest[i])) return;
    // (with the lines that move: one that stays where it is can still be cut)
    const moved = new Set(keyed.flatMap((x, i) => (x.line === dest[i] ? [] : [x.line, dest[i]])));
    this.assign('lastSort', { ...r, lines: moved, across, id: ++sortsMade, before: this.lastSort?.id ?? 0 });
    const width = across ? r.r2 - r.r1 + 1 : r.c2 - r.c1 + 1;
    const at = (line: number, j: number): [number, number] => (across ? [r.r1 + j, line] : [line, r.c1 + j]);
    const blocks = keyed.map(({ line }) => {
      const cells: (Cell | undefined)[] = [];
      const notes: (CellNote | undefined)[] = [];
      const looks: (CellStyle | undefined)[] = [];
      for (let j = 0; j < width; j++) { const [row, col] = at(line, j); cells.push(this.cell(row, col)); looks.push(this.emptyStyle(row, col)); notes.push(this.noteAt(row, col)); }
      return { line, cells, looks, notes };
    });
    // rows (or columns) hidden by a filter or by hand stay hidden as they move
    const isHidden = (line: number) => (across ? this.hiddenCols.has(line) : this.hiddenRows.has(line));
    const hidden = keyed.map(({ line }) => isHidden(line)), by = keyed.map(({ line }) => (!across && this.hiddenRows.get(line) === 'filter' ? 'filter' as const : undefined));
    // (with only the lines holding something, each is emptied first: one whose place no other line takes stays empty)
    // (a line that stays where it is is left alone: rewriting it would drop the row height Excel fitted it to)
    const stays = (i: number) => blocks[i].line === dest[i];
    if (sparse) {
      const dests = new Set(dest);
      for (const [i, { line }] of blocks.entries()) {
        if (stays(i)) continue;
        if (isHidden(line)) { if (across) this.setColHidden(line, false); else this.setRowHidden(line, false); }
        for (let j = 0; j < width; j++) {
          const [row, col] = at(line, j);
          const look = dests.has(line) ? undefined : this.lookLeft(row, col, across);
          if (this.cell(row, col) || look) this.setCell(row, col, look ? { style: look } : undefined);
          if (this.noteAt(row, col)) this.setNote(row, col, undefined);
        }
      }
    }
    blocks.forEach(({ line: from, cells, looks, notes }, i) => {
      if (stays(i)) return;
      const to = dest[i];
      if (across) { if (hidden[i] !== isHidden(to)) this.setColHidden(to, hidden[i]); } else if (hidden[i] !== isHidden(to) || (hidden[i] && by[i] !== (this.hiddenRows.get(to) === 'filter' ? 'filter' : undefined))) { this.setRowHidden(to, false); this.setRowHidden(to, hidden[i], by[i]); }
      cells.forEach((c, j) => {
        const [row, col] = at(to, j);
        const input = c?.input?.startsWith('=') ? shiftFormula(c.input, across ? 0 : to - from, across ? to - from : 0) : c?.input;
        // (what a cell shows of its row or column filled whole goes with it, and it takes none of the look of the ones it comes to)
        const style = c?.style ?? this.lookMoved(looks[j], row, col);
        this.setCell(row, col, c ? { ...c, input, style } : style ? { style } : undefined);
        // notes move with their rows, as in Excel
        this.setNote(row, col, notes[j]);
      });
    });
  }

  /** The block of the last sort that moved something, a new object each time and put back by Undo (a pending Cut of its cells ends, also where equal values changed places), with the sort before it. */
  lastSort: SortMade | null = null;

  /** Turn the filter on for a table (its first row holding the headers), or off with null. */
  setFilter(f: Filter | null): void {
    // the rows the old filter could have hidden: shown again where the new one doesn't reach
    // (rows hidden by hand or by a collapsed group elsewhere on the sheet stay hidden, as in Excel)
    const before = this.filter && Object.keys(this.filter.conditions).length ? this.filterRows() : null;
    this.assign('filter', f ? { range: { ...f.range }, conditions: { ...f.conditions } } : null);
    if (before) {
      // with no conditions left (or no filter), every row the old filter could have hidden shows again
      const now = f && Object.keys(f.conditions).length ? this.filterRows() : null;
      for (const r of [...this.hiddenRows.keys()]) if (r >= before.r1 && r <= before.r2 && (!now || r < now.r1 || r > now.r2)) this.setRowHidden(r, false);
      openShownGroups(this, 'row');
    }
    this.applyFilter();
  }

  /**
   * Data ▸ Filter turned on over a table without filter buttons (Excel's Table Design ▸ Filter
   * Button off): it has them from then on, as in Excel. (`on` false takes them off.)
   */
  setTableButtons(range: Range, on: boolean): void {
    const t = this.tables.find((x) => x.header && rangesOverlap(x.range, range));
    if (!t || on === !t.noFilter) return;
    this.setTables(this.tables.map((x) => {
      if (x !== t) return x;
      const { noFilter: _n, ...rest } = x;
      return on ? rest : { ...rest, noFilter: true as const };
    }));
  }

  /** Put back a filter as a file saved it: the rows it hid are hidden already, so nothing is filtered again. */
  restoreFilter(f: Filter | null): void {
    this.assign('filter', f);
  }

  /** Change one column's condition (null takes it away) and filter again. */
  setCondition(col: number, cond: Condition | null): void {
    if (!this.filter) return;
    const conditions = { ...this.filter.conditions };
    if (cond) conditions[col] = cond;
    else delete conditions[col];
    this.assign('filter', { range: this.filter.range, conditions });
    // the last condition taken away: the rows it hid show again
    if (!Object.keys(conditions).length) this.showFilterRows();
    this.applyFilter();
  }

  /** Whether a row has something in it in these columns (a column of formulas gives blank rows an empty text of its own). */
  private rowFilled(row: number, c1: number, c2: number): boolean {
    for (let c = c1; c <= c2; c++) {
      const k = keyOf(row, c), v = this.values.get(k);
      if (this.cells.get(k)?.structure || (v !== undefined && v !== '' && !this.defAt(row, c))) return true;
    }
    return false;
  }

  /** The list around a cell for a filter: its currentRegion, but only to the blank rows above and below it where formulas that show nothing join it to what lies past them. */
  listRegion(row: number, col: number): Range {
    const R = this.currentRegion(row, col);
    if (this.tables.some((t) => rangesOverlap(t.range, R)) || !this.rowFilled(row, R.c1, R.c2)) return R;
    let r1 = row, r2 = row;
    while (r1 > R.r1 && this.rowFilled(r1 - 1, R.c1, R.c2)) r1--; // bounded: to the region's first row
    while (r2 < R.r2 && this.rowFilled(r2 + 1, R.c1, R.c2)) r2++; // bounded: to the region's last row
    return { ...R, r1, r2 };
  }

  /** The rows of the filtered table below its headers (reaching down over the records typed right under it, as in Excel, to the first blank row, but not into a table below it). */
  /** (`F`: the rows a filter turned on for that table would have.) */
  filterRows(F: Range | undefined = this.filter?.range): { r1: number; r2: number } | null {
    if (!F) return null;
    // the filter of a table (Format as Table) holds the table's rows: cells below it are not its records
    const own = this.tables.find((t) => t.header && t.range.r1 === F.r1 && t.range.c1 <= F.c1 && t.range.c2 >= F.c2 && t.range.r2 >= F.r2);
    // (the Total Row under the records is not one of them: it is not sorted into them or hidden by the filter)
    if (own) return { r1: F.r1 + 1, r2: own.range.r2 - (own.totals ? 1 : 0) };
    const below = this.tables.filter((t) => t.range.r1 > F.r2 && t.range.c1 <= F.c2 && t.range.c2 >= F.c1).map((t) => t.range.r1 - 1);
    const end = Math.min(this.lastDataRow, ...below);
    let r2 = F.r2;
    while (r2 < end && this.rowFilled(r2 + 1, F.c1, F.c2)) r2++; // bounded: to the last row of data
    return { r1: F.r1 + 1, r2 };
  }

  /**
   * Tells whether a row is hidden in the filtered list: commands that work on what is shown pass over it, as Excel's
   * do. (With a filter on, a row of its list hidden by hand is taken for one the filter hides, as a file says only that a
   * row is hidden: also for a filter from a file that isn't read here, Top 10 say. A row an Advanced Filter in place hid is
   * passed over too; other rows of no list are not.)
   */
  filteredOut(): (row: number) => boolean {
    if (!this.hiddenRows.size) return () => false;
    const rows = this.filter ? this.filterRows() : null;
    return (row) => this.hiddenRows.get(row) === 'filter' || (!!rows && row >= rows.r1 && row <= rows.r2 && this.hiddenRows.has(row));
  }

  /** How many of a block's rows are hidden in the filtered list. */
  filteredRows(r: Range): number {
    const out = this.filteredOut();
    let n = 0;
    for (const row of this.hiddenRows.keys()) if (row >= r.r1 && row <= r.r2 && out(row)) n++;
    return n;
  }

  /** Hide the rows that fail the filter's conditions and show the rest (as Excel, once, not as cells change). */
  /**
   * Only rows of the filtered table are touched; a filter with no conditions changes none (rows
   * hidden by hand, or by a collapsed group, stay as they are).
   */
  applyFilter(): void {
    const rows = this.filterRows();
    if (!rows) return;
    const conds = Object.entries(this.filter!.conditions).map(([c, cond]) => [Number(c), cond] as const);
    if (!conds.length) return;
    // (the records it reached are its own from then on, as in Excel, also when one of them is cleared)
    if (rows.r2 > this.filter!.range.r2) this.assign('filter', { ...this.filter!, range: { ...this.filter!.range, r2: rows.r2 } });
    const limits = conds.map(() => new Map<string, number | string>());
    for (let row = rows.r1; row <= rows.r2; row++) {
      const pass = conds.every(([col, cond], i) => this.passes(row, col, cond, limits[i]) !== false);
      this.setRowHidden(row, !pass, 'filter');
    }
    openShownGroups(this, 'row');
  }

  /** Show the hidden rows of the filtered table. */
  private showFilterRows(): void {
    const rows = this.filterRows();
    if (!rows) return;
    for (const r of [...this.hiddenRows.keys()]) if (r >= rows.r1 && r <= rows.r2) this.setRowHidden(r, false);
    openShownGroups(this, 'row');
  }

  /** Does a cell pass a condition? Null when it can't be told yet (a substructure still being matched). */
  passes(row: number, col: number, cond: Condition, limits?: Map<string, number | string>): boolean | null {
    const v = this.value(row, col);
    switch (cond.kind) {
      case 'values': return allowedSet(cond).has(this.shownText(row, col));
      case 'contains': return this.shownText(row, col).toLowerCase().includes(cond.text.toLowerCase());
      case 'compare': {
        const [first, second] = filterWildcards(cond);
        const one = (op: CompareOp, typed: number | string, wildcard: FilterWildcard): boolean => {
          // (TRUE or FALSE is the yes/no value where the cell holds one)
          const want = typeof v === 'boolean' && typeof typed === 'string' && /^(?:true|false)$/i.test(typed) ? typed.toLowerCase() === 'true' : typed;
          // equal to or not equal to text with Excel's wildcards (begins with "ab*", ends with "*ab",
          // doesn't contain "*ab*"): matched against the text the cell shows, as Excel does. Only
          // text matches (Microsoft Support, "Filter by using advanced criteria": wildcards are
          // criteria for text): a number or a blank cell never equals one, and so passes "does not equal"
          if (wildcard && !isError(v)) {
            // A pattern from a file with too many * to match matches no cell.
            const match = typeof v === 'string' && wildcard instanceof RegExp && wildcard.test(this.shownText(row, col));
            return op === '=' ? match : !match;
          }
          if (v === null || isError(v)) return op === '<>' && v === null ? want !== '' : false;
          if (typeof want === 'number' && typeof v !== 'number') return op === '<>';
          // (nor is text more or less than TRUE or FALSE: only a yes/no value is, as in COUNTIF)
          if (typeof v === 'string' && typeof typed === 'string' && /^(?:true|false)$/i.test(typed) && op !== '=' && op !== '<>') return false;
          // (and text sorts only among text, as in COUNTIF and Advanced Filter: 500 is not less than "m", nor TRUE greater)
          if (typeof want === 'string' && typeof v !== 'string' && op !== '=' && op !== '<>') return false;
          const c = compareValues(v, want);
          switch (op) {
            case '<': return c < 0;
            case '<=': return c <= 0;
            case '>': return c > 0;
            case '>=': return c >= 0;
            case '=': return c === 0;
            default: return c !== 0;
          }
        };
        // (a value typed with a unit is compared in the unit each cell is in: 20 min is less than 1 h)
        const limit = typeof cond.typed === 'string' && typeof v === 'number' ? rowLimit(this, row, col, cond.typed, limits) ?? cond.value : cond.value;
        const a = typeof v === 'number' && limit === cond.typed ? cond.op === '<>' : one(cond.op, limit, first);
        if (!cond.join || cond.op2 === undefined || cond.value2 === undefined) return a;
        const b = one(cond.op2, cond.value2, second);
        return cond.join === 'and' ? a && b : a || b;
      }
      case 'substructure': {
        const s = this.cell(row, col)?.structure;
        if (!s) return false;
        return this.wb.chem?.substructure?.(s, cond.query) ?? null;
      }
    }
  }
}

// ---------------------------------------------------------------- the workbook

/** Columns per sheet in the index of which formulas read which cells. */
const READER_COLS = 1 << 15;

/** A reference across more columns than this is kept once for them all (a thousand sums of whole rows out to column XFD would make sixteen million entries). */
const WIDE_COLS = 64;

/** Which formulas read each column: [first row, last row, formula] for each reference, one after another. */
class Readers {
  private cols = new Map<number, number[]>();
  /** By sheet: [first column, last column, first row, last row, formula] of each wide reference. */
  private wide = new Map<number, number[]>();
  add(si: number, c1: number, c2: number, r1: number, r2: number, i: number): void {
    if (c2 - c1 >= WIDE_COLS) {
      const list = this.wide.get(si);
      if (list) list.push(c1, c2, r1, r2, i); else this.wide.set(si, [c1, c2, r1, r2, i]);
      return;
    }
    for (let k = si * READER_COLS + c1; k <= si * READER_COLS + c2; k++) {
      const list = this.cols.get(k);
      if (list) list.push(r1, r2, i); else this.cols.set(k, [r1, r2, i]);
    }
  }
  /** Tell `each` the formulas that read any of the rows r1 to r2 of a column (sheet × READER_COLS + column). */
  into(k: number, r1: number, r2: number, each: (i: number) => void): void {
    const own = this.cols.get(k), wide = this.wide.get(Math.floor(k / READER_COLS)), col = k % READER_COLS;
    if (own) for (let j = 0; j < own.length; j += 3) if (own[j] <= r2 && r1 <= own[j + 1]) each(own[j + 2]);
    if (wide) for (let j = 0; j < wide.length; j += 5) if (wide[j + 2] <= r2 && r1 <= wide[j + 3] && wide[j] <= col && col <= wide[j + 1]) each(wide[j + 4]);
  }
}

/** The most changes (a cell's, a column's width…) the undo steps kept hold between them: sorting 100,000 cells twenty times over. */
const UNDO_CHANGES = 2_000_000;
/** The steps kept whatever they hold. */
const UNDO_KEPT = 5;

const cellsIn = (R: Range): number => (R.r2 - R.r1 + 1) * (R.c2 - R.c1 + 1);

/** The most cells whose molecules are kept while the sheets are worked out (identityCache), unless one block alone holds more. */
const IDENTITY_CELLS = 5_000_000;
/** The most running totals (SUM down one column) kept while sheets are worked out. */
const RUNNING_MAX = 4_000_000;
/** A block of this many cells or more with few of them filled is read as its filled cells only: a list for each empty row of a whole column took 100 MB. */
const SPARSE_FROM = 100_000;

/** A value-list condition's values as a set (worked out once per condition, not once per row). */
const allowedSets = new WeakMap<object, Set<string>>();
function allowedSet(cond: { allowed: string[] }): Set<string> {
  let set = allowedSets.get(cond.allowed);
  if (!set) { set = new Set(cond.allowed); allowedSets.set(cond.allowed, set); }
  return set;
}

/** The references a sum range given through INDEX, IF and the like can start in; null when they aren't all written. */
function startsIn(n: Node, named?: (name: string) => RefToken | undefined): RefToken[] | null {
  if (n.t === 'ref') return [n.v];
  if (n.t === 'name') { const at = named?.(n.v); return at ? [at] : null; }
  if (n.t === 'num' || n.t === 'str' || n.t === 'bool') return [];
  if (n.t === 'at') return startsIn(n.x, named);
  if (n.t !== 'fn') return null;
  const picks = n.name === 'INDEX' ? n.args.slice(0, 1) : n.name === 'IF' || n.name === 'CHOOSE' ? n.args.slice(1) : n.name === 'IFERROR' || n.name === 'IFNA' ? n.args : [];
  const all = picks.map((x) => startsIn(x, named));
  return all.length && all.every((x) => x) ? all.flatMap((x) => x!) : null;
}

/** The cells a sum range picked by INDEX(B1:B9,2) or IF(A1,B1,C1) can take in, from any it can start at (for sumRangesIn's `other`; `named`: what a name stands for); null when they aren't all written. */
export function sumRangesFrom(criteria: RefToken | Node, sum: Node, named?: (name: string) => RefToken | undefined): RefToken[] | null {
  const from = 't' in criteria ? null : startsIn(sum, named);
  if (!from || from.some((x) => x.broken || x.spill)) return null;
  const tested = criteria as RefToken;
  // (how many cells # stands for isn't written)
  if (tested.broken || tested.spill) return null;
  const R = refRange(tested);
  return from.map((x) => {
    const T = refRange(x), b = { ...x.a, row: Math.min(MAX_ROWS - 1, T.r2 + R.r2 - R.r1), col: Math.min(MAX_COLS - 1, T.c2 + R.c2 - R.c1) };
    return { ...x, kind: 'range', a: { ...x.a, row: T.r1, col: T.c1 }, b };
  });
}

/**
 * The sum ranges SUMIF and AVERAGEIF read, sized to the range tested (see sumRangeSized).
 * `other`: told of each one whose size or place isn't written, with the range tested when that is, and what a name stands for there (LET's own go first).
 */
export function sumRangesIn(n: Node, named: (name: string) => RefToken | undefined, other?: (criteria: RefToken | Node, sum: Node, named: (name: string) => RefToken | undefined) => void): RefToken[] {
  const out: RefToken[] = [];
  let locals = new Map<string, RefToken | undefined>();
  const ref = (a: Node): RefToken | undefined => {
    if (a.t === 'ref') return a.v;
    if (a.t !== 'name') return undefined;
    const key = a.v.toUpperCase();
    return locals.has(key) ? locals.get(key) : named(a.v);
  };
  // (`given`: what a LAMBDA called where it is written gets for its parameters)
  const walk = (x: Node, given?: (RefToken | undefined)[]): void => {
    switch (x.t) {
      case 'fn':
        if (x.name === 'LET' && x.args.length >= 3 && x.args.length % 2 === 1) {
          const parent = locals;
          locals = new Map(parent);
          // bounded: one name and one value per pair of arguments
          for (let i = 0; i + 1 < x.args.length; i += 2) {
            const name = x.args[i], value = x.args[i + 1];
            walk(value);
            if (name.t === 'name') locals.set(name.v.toUpperCase(), ref(value));
          }
          walk(x.args[x.args.length - 1]);
          locals = parent;
          break;
        }
        if (x.name === 'LAMBDA' && x.args.length) {
          // a LAMBDA's parameters hide the LET names they share a name with: they stand for what the call gives
          const parent = locals;
          locals = new Map(parent);
          x.args.slice(0, -1).forEach((p, i) => { if (p.t === 'name') locals.set(p.v.toUpperCase(), given?.[i]); });
          walk(x.args[x.args.length - 1]);
          locals = parent;
          break;
        }
        if ((x.name === 'SUMIF' || x.name === 'AVERAGEIF') && x.args.length === 3) {
          const criteria = ref(x.args[0]), target = ref(x.args[2]);
          const sized = criteria && target && sumRangeSized(criteria, target);
          if (sized) out.push(sized);
          else if (!criteria || !target) other?.(criteria ?? x.args[0], x.args[2], (v) => ref({ t: 'name', v }));
        }
        x.args.forEach((a) => walk(a));
        break;
      case 'call': walk(x.f, x.args.map(ref)); x.args.forEach((a) => walk(a)); break;
      case 'bin': {
        // (1+1+1+… of thousands of terms nests as deep on its left: gone down in a loop)
        const right: Node[] = [];
        let l: Node = x;
        while (l.t === 'bin') { right.push(l.r); l = l.l; } // bounded: down the formula's own tree
        walk(l);
        for (let i = right.length - 1; i >= 0; i--) walk(right[i]);
        break;
      }
      case 'neg': case 'pct': case 'at': walk(x.x); break;
      case 'arr': x.rows.forEach((r) => r.forEach((a) => walk(a))); break;
      default: break;
    }
  };
  walk(n);
  return out;
}

/** The functions whose sum range is as large as the range they test. */
const SUMS_IF = /\b(?:SUMIF|AVERAGEIF)\s*\(/i;

/** What a number format says its numbers are: dates, percentages, a unit or a currency ('' for plain numbers). */
function formatMeaning(code: string | undefined): string {
  if (!code || /^general$/i.test(code) || code === '@') return '';
  if (dateKind(code)) return 'date';
  return formatUnit(code) ?? (code.includes('%') ? '%' : /\[\$([^\]-]*)|[$€£¥]/.exec(code.replace(/_./g, ''))?.slice(0, 2).join(' ') ?? '');
}

/** A block of formatting longer than this isn't moved line by line when a block far longer than what it holds is sorted. */
const MOST_FORMATTED_LINES = 20_000;

/** The functions that leave out hidden rows. */
const SUBTOTALS = /\b(SUBTOTAL|AGGREGATE)\s*\(/i;

/** Changes that leave every value as it was. */
const NO_VALUES = new Set<string>(['colWidths', 'rowHeights', 'fittedRows', 'colStyles', 'rowStyles', 'hiddenRows', 'hiddenCols', 'merges', 'extracts', 'filter', 'frozen', 'split', 'condFormats', 'tables', 'charts', 'dashboard', 'notes', 'validations', 'objects', 'pageSetup', 'pivots', 'excel',
  'rangeStyles', 'rowLevels', 'colLevels', 'rowFolded', 'colFolded', 'sparklines', 'viewOpts', 'outline', 'lastSort', 'theme', 'customViews', 'queries', 'drawingStyle']);

/** The names a formula uses, in lower case, defined names called like functions too. */
function namesUsed(text: string): Set<string> {
  let toks: Token[];
  try { toks = tokenize(text.startsWith('=') ? text.slice(1) : text); } catch { toks = []; }
  const own = ownNames(toks);
  return new Set(toks.flatMap((t, i) => ((t.t === 'name' || t.t === 'fn') && !own.has(i) ? [t.v.toLowerCase()] : [])));
}

/** The most cells of empty lines filled whole that a sort of a long block with little in it writes to take their look along. */
const MOST_LOOKS = 500_000;

const NO_TOKENS: ReadonlySet<number> = new Set();
/** The tokens that are LET's and LAMBDA's own names, which stand for no defined name of the same spelling (none in a formula nested too deep to follow). */
function ownNames(toks: Token[]): ReadonlySet<number> {
  if (!toks.some((t) => t.t === 'fn' && /^(LET|LAMBDA)$/i.test(t.v))) return NO_TOKENS;
  try { return boundNameTokens(toks, true); } catch { return NO_TOKENS; }
}

/** The runs of letters, digits, _ and . in a formula: every name in it is one of them. */
const WORDS = /[\p{L}\p{M}\p{Nd}_.]+/gu;

/** Does a formula use one of these names (in lower case)? */
function usesName(text: string, names: ReadonlySet<string>): boolean {
  // (looked for as words first: reading a formula into its parts takes far longer, and most use none)
  if (!names.size || !(text.toLowerCase().match(WORDS) ?? []).some((w) => names.has(w))) return false;
  for (const n of namesUsed(text)) if (names.has(nameParts(n).name)) return true;
  return false;
}

const isFormulaText = (t: string | undefined): boolean => !!t && t.startsWith('=') && t.length > 1;

/** Functions recalculated after every edit, including functions that can read unlisted cells. */
const VOLATILE = new RegExp(`\\b(?:${VOLATILE_FUNCTIONS.join('|')})\\s*\\(`, 'i');
/** Functions that can read cells their formula's text does not name. */
const DYNAMIC_REF = /\b(?:INDIRECT|OFFSET)\s*\(/i;
/** How many times formulas using INDIRECT or OFFSET are worked out again at least, while the references they make go on changing. */
const VOLATILE_PASSES = 4;
/** How many formulas are worked out at most in the passes after those (references that never settle, such as OFFSET by a random number, use it once per graph). */
const CHAIN_WORK = 10_000;
/** The most cells arrays fill in a chart's own data, all its formulas together. */
const MAX_CHART_SPILL = 1_000_000;
/** The most cells the arrays of a workbook fill together: six whole columns, about 2 GB. A file of a few bytes can ask for every cell of a sheet, and a map holds 2^24 values at most. */
const MAX_SPILL = 6 * MAX_ROWS;
const MAX_REFUSED = 8_000_000;
/** The most cells gone through in one calculation to find what is in the way of legacy array formulas that can't be filled: a damaged file can hold many thousands of them. */
const MAX_SEARCHED = 4_000_000;
const TOO_MANY_FILLED = () => ERR.spill('The array formula fills too many cells');

/** Where an array spilled, to compare. */
const spillText = (r: Range | undefined): string => (r ? `${r.r1},${r.c1},${r.r2},${r.c2}` : '');
/** How many links between formulas are followed at most to order the ones using INDIRECT and OFFSET (settleVolatile); past it they keep the order they had. */
const MADE_LINKS = 4_000_000;
/** The longest ring of formulas looked through for ones that show their own result (ownReaders): each is worked out as often as the ring is long. */
const OWN_RING = 100;
/** The most cells of arrays made while values are tried in rings, in one calculation. */
const MOST_TRIED = 2_000_000;
/** The most formulas in rings looked through so in one go. */
const MOST_OWN = 100_000;
/** Formulas in rings, each ring by itself: the formulas that read one another, there and back (`readers`: by each formula, those that read it). One that only reads a ring is not of it. */
function ringsApart(ring: readonly number[], readers: ReadonlyMap<number, readonly number[]>): number[][] {
  const on = new Map<number, number[]>(ring.map((i) => [i, []])), back = new Map<number, number[]>(ring.map((i) => [i, []]));
  for (const i of ring) for (const j of readers.get(i) ?? []) { const l = back.get(j); if (l) { l.push(i); on.get(i)!.push(j); } }
  // (Kosaraju's way: the formulas in the order a walk along the readers leaves them, and from the last of them back)
  const order: number[] = [], seen = new Set<number>();
  for (const first of ring) {
    if (seen.has(first)) continue;
    const way = [{ i: first, k: 0 }];
    seen.add(first);
    while (way.length) { // bounded: each link is followed once
      const at = way[way.length - 1], j = on.get(at.i)![at.k++];
      if (j === undefined) { order.push(at.i); way.pop(); } else if (!seen.has(j)) { seen.add(j); way.push({ i: j, k: 0 }); }
    }
  }
  const of = new Map<number, number>();
  let n = 0;
  for (const i of order.reverse()) {
    if (of.has(i)) continue;
    const todo = [i];
    of.set(i, n);
    for (let k = 0; k < todo.length; k++) for (const j of back.get(todo[k])!) if (!of.has(j)) { of.set(j, n); todo.push(j); } // bounded: each formula goes in once
    n++;
  }
  const out = Array.from({ length: n }, (): number[] => []);
  for (const i of ring) out[of.get(i)!].push(i);
  return out;
}
/** Functions given a block whose cells they need not all read, or may leave out, though they are read here. */
const PLACE_ONLY = /\b(?:INDEX|ROWS|COLUMNS|LET|LAMBDA|[VHX]?LOOKUP|X?MATCH|(?:SUM|COUNT|AVERAGE)IFS?|(?:MAX|MIN)IFS|SUBTOTAL|AGGREGATE|TAKE|DROP|CHOOSE(?:ROWS|COLS)|FILTER|TRIMRANGE)\s*\(/i;
/** Whether a formula has such a function: CHOOSE too, where it can choose a block, =SUM(CHOOSE(2,A1:A3,B1:B3)), not only among single values. */
const placeOnly = (f: string): boolean => { const words = wordsOf(f); return PLACE_ONLY.test(words) || (f.includes(':') && /\bCHOOSE\s*\(/i.test(words)); };
/** A formula without its texts and quoted sheet names, where the name of a function is not one. */
const wordsOf = (f: string): string => f.replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'/g, '');
/**
 * How many times every cell is worked out at most while arrays spill into more or fewer cells:
 * each time can find one more formula reading cells an array spills into (a chain of arrays, each
 * spilling only when the one before it does), so one more than there are arrays, at least 3, and
 * never more than 8: each time works out the whole workbook again, so a layout that keeps moving
 * (an array whose size changes every time) costs that many on every edit. A chain longer than
 * that is worked out further by later edits.
 */
const spillPasses = (arrays: number): number => Math.min(8, Math.max(3, arrays + 2));

const GONE = Symbol('gone');

/** Keep what a map held before each change from now on; the function returned puts it all back. */
function journal<V>(m: Map<number, V>): () => void {
  const log = new Map<number, V | typeof GONE>();
  const set = m.set, del = m.delete;
  const note = (k: number) => { if (!log.has(k)) log.set(k, m.has(k) ? m.get(k)! : GONE); };
  m.set = (k, v) => { note(k); return set.call(m, k, v); };
  m.delete = (k) => { note(k); return del.call(m, k); };
  return () => {
    delete (m as { set?: unknown }).set;
    delete (m as { delete?: unknown }).delete;
    for (const [k, v] of log) if (v === GONE) m.delete(k); else m.set(k, v);
  };
}

/** Where a formula's array spills ("" when it doesn't), to tell when that changes. */
function spillState(s: Sheet, key: number): string {
  const R = s.spills.get(key);
  if (R) return `spills ${R.r2} ${R.c2}`;
  const W = s.spillWanted.get(key);
  return W ? `blocked ${W.r2} ${W.c2}` : s.oneCellArrays.has(key) ? 'one cell' : '';
}

/** Two values that show the same (errors of the same kind count as the same). */
function sameShown(a: Value | undefined, b: Value | undefined): boolean {
  return a === b || (isError(a) && isError(b) && a.code === b.code);
}

/** Where a formula's array spills and the values in the cells it spills into (undefined when it doesn't spill). */
function spilledValues(s: Sheet, key: number): { at: string; values: (Value | undefined)[] } | undefined {
  const at = spillState(s, key);
  if (!at) return undefined;
  const values: (Value | undefined)[] = [];
  const R = s.spills.get(key);
  if (R) for (let r = R.r1; r <= R.r2; r++) for (let c = R.c1; c <= R.c2; c++) {
    const k = keyOf(r, c);
    if (k !== key) values.push(s.values.get(k));
  }
  return { at, values };
}

function sameSpill(a: ReturnType<typeof spilledValues>, b: ReturnType<typeof spilledValues>): boolean {
  if (!a || !b) return a === b;
  return a.at === b.at && a.values.every((v, i) => sameShown(v, b.values[i]));
}

/** A formula to work out: a cell's own (which can spill an array), or a property column's in one of its rows. */
interface FormulaNode {
  s: Sheet;
  key: number;
  text: string;
  def?: true;
  /**
   * Not a formula: a stand-in for a run of formula cells down one column, read after all of them,
   * so a block reference over thousands of formulas (a running total) needs a few links, not one
   * per cell. It is never worked out and holds no value.
   */
  link?: true;
}

/** A block reference over more formula cells of one column than this is linked through stand-ins. */
const LINK_MIN = 64;
/** The formula cells one stand-in links to directly (larger runs are split in two). */
const LINK_LEAF = 16;

/**
 * The order data tables are tried in, which use INDIRECT or OFFSET (late), the tables each reads
 * through the formula graph, and for a late table the formulas its formula and values to try read
 * (directly or not), whose reads are watched while it is tried.
 */
interface DataTableOrder {
  order: number[];
  late: Uint8Array;
  reads: number[][];
  upstream: (Set<FormulaNode> | undefined)[];
  /**
   * The tables whose results the formula in a cell reads (through the graph, or any table when it
   * uses INDIRECT or OFFSET or is in a loop), for a watched formula that reads that cell.
   */
  behind: (s: Sheet, key: number) => readonly number[];
}

/** How many times late data tables are tried again after the first round, at most (a ring of them can go on changing). */
const TABLE_RETRY_PASSES = 3;

/** The formulas of a workbook and the order they are worked out in, as the last full recalculation found them. */
interface Graph {
  sheets: Sheet[];
  nodes: FormulaNode[];
  /** For each formula, the formulas that read it. */
  dependents: number[][];
  /** For each sheet and column (sheet × READER_COLS + column): first row, last row and formula of each reference into it. */
  readers: Readers;
  /** Formulas in a loop, or reading one: they stay #CIRC! until the formulas change. */
  loop: boolean[];
  /** The formulas in the order they were worked out (each after those it reads). */
  order: number[];
  /** Each formula's position in order. */
  rank: number[];
  /** Formulas using INDIRECT, OFFSET, TODAY or NOW. */
  volatile: number[];
  /** Formulas using INDIRECT or OFFSET, whose references can change during a trial. */
  dynamic: number[];
  /** Set when the formulas using INDIRECT or OFFSET did not settle (settleVolatile), so no more passes are spent on them. */
  restless?: boolean;
  bounds: { lastRow: number; lastCol: number; lastData: number }[];
}

/** The error of a formula that failed outright (in the evaluator, not by its own rules). */
const formulaFailed = (e: unknown): CellError => (e instanceof SeveralSheets ? ERR.ref(e.message) : ERR.value(`This formula could not be calculated (${(e as Error).message})`));

export class Workbook {
  sheets: Sheet[] = [];
  /** The sheet showing. */
  active = 0;
  /** How structures in cells are drawn: bond length, line widths, label size. */
  drawingStyle: DocStyle = { ...ACS_1996 };
  /** Other programs' data in the file read (custom XML, custom properties, add-ins' settings), saved back with it. */
  kept: KeptParts | undefined = undefined;
  /**
   * Links to other workbooks (Excel's externalLink parts, with the file each points at and the
   * values last read from it), in the order formulas number them: [1]Sheet1!A1 reads from the
   * first. Kept as they were and saved back in the same order, so Excel can still update them.
   */
  externalLinks: KeptTree[] = [];
  /**
   * Functions an Excel file wrote with a prefix (_xlfn., or _xlfn._xlws.) that this program
   * doesn't add by itself (newer Excel functions it can't work out), by upper-case name, so a
   * save writes them the way Excel needs them.
   */
  excelPrefixes = new Map<string, string>();
  /** What an Excel file said about the workbook that only Excel uses (its protection, calculation settings), kept to save back. */
  excel?: ExcelBookKept;
  /**
   * The look of cells with no formatting of their own, in a column with none: an Excel file's
   * Normal style (Arial 10…), when it isn't this program's plain look (the theme's body font at 11 pt).
   */
  normalStyle: CellStyle | undefined = undefined;
  /** What an Excel file's styles held that cells here don't (its Normal font as written, its named cell styles), saved back with it. */
  excelStyles: ExcelStyles | undefined = undefined;
  chem: ChemHost | null = null;
  /**
   * Text typed into cells with a formula in it (CH2Cl2, Pd(PPh3)4) is shown as chemistry without
   * the C₉H₈ button. Off in workbooks opened from other programs' files, whose text is shown as
   * it was written; turned on or off from the cell menu (Formula Style).
   */
  autoChem = true;
  /**
   * The workbook came from a file that counts its days from 1904 (Excel's date1904, the old Mac
   * default). Its dates are held here counting from 1900, as everywhere else in this program,
   * and saved back counting from 1904, so Excel shows them as before.
   */
  date1904 = false;
  /** Names defined for cells, values and formulas (Formulas > Name Manager). */
  names: DefinedName[] = [];
  /** It holds a chart's own data (a chart in a drawing, slide or document), which its formulas may fill with at most MAX_CHART_SPILL cells of arrays; a workbook's, MAX_SPILL. */
  forChart = false;
  /** The cells filled with arrays since every cell was last worked out. */
  private spilled = 0;
  /** The cells of the arrays past the limit while every cell is being worked out: after MAX_REFUSED of them the formulas left aren't worked out. */
  private refused = 0;
  /** Cells gone through in this calculation for what is in the way of legacy array formulas that then weren't filled. */
  private searched = 0;
  /**
   * A macro-enabled workbook's (.xlsm) VBA project, kept byte for byte and saved back into .xlsm
   * files. It is never run or changed here; null when the workbook has no macros.
   */
  macros: Macros | null = null;
  /** Page Layout > Themes: the colours and fonts of the workbook (null: Excel's default theme). */
  theme: WorkbookTheme | null = null;
  /** View > Custom Views: named views of the workbook to go back to. */
  customViews: CustomView[] = [];
  /** Data > Get Data: the queries that read data from files and the web into tables, with their steps. */
  queries: Query[] = [];
  /** Counts changes (edits, undos and redos), so the file knows when it has unsaved changes. */
  edits = 0;
  /** Counts whole recalculations, which an answer arriving later (a chemistry result) makes with no edit: for pictures drawn from the values. */
  recalcs = 0;
  /** Called after every change, undo and redo. */
  onChange: () => void = () => {};

  private tx: { entry: Entry; byKey: Map<string, Change> } | null = null;
  /** The edit in progress (the same object until it ends), for what is worked out once an edit; null outside one. */
  get openEdit(): object | null { return this.tx; }
  private undoList: Entry[] = [];
  private redoList: Entry[] = [];
  /** The last change in the undo history and how many can be redone: differs once anything was edited, undone or redone. */
  get historyMark(): [object | undefined, number] { return [this.undoList[this.undoList.length - 1], this.redoList.length]; }
  private parsed = new Map<string, Node | CellError>();
  /** The references in each formula's text (for the order formulas are worked out in). */
  private refsByText = new Map<string, RefToken[]>();
  /** The formulas refsIn is following names through just now. */
  private refsBusy = new Set<string>();
  /** A property column's formula as written in each of its rows. */
  private shifted = new Map<string, string>();
  /** What the last full recalculation found, so an edit to plain values works out only what reads them. */
  private graph: Graph | null = null;
  private literals = new WeakMap<Cell, Value>();

  constructor(sheetNames: string[] = ['Sheet1']) {
    for (const n of sheetNames) this.sheets.push(new Sheet(this, n));
    this.recalc();
  }

  get sheet(): Sheet {
    return this.sheets[this.active];
  }

  /** Each sheet by its name in lower case (the first of two alike), and the list they were in; made again when a sheet is renamed or the list changes. */
  private sheetsByName: { sheets: Sheet[]; count: number; by: Map<string, Sheet> } | null = null;

  /** A sheet has another name (called by Sheet). */
  sheetRenamed(): void { this.sheetsByName = null; }

  sheetNamed(name: string): Sheet | undefined {
    let at = this.sheetsByName;
    if (!at || at.sheets !== this.sheets || at.count !== this.sheets.length) {
      at = this.sheetsByName = { sheets: this.sheets, count: this.sheets.length, by: new Map() };
      for (const s of this.sheets) { const low = s.name.toLowerCase(); if (!at.by.has(low)) at.by.set(low, s); }
    }
    return at.by.get(name.toLowerCase());
  }

  /** The sheets a 3-D reference's sheet part (Jan:Mar) names, from first to last; none when it names a sheet of its own, or either end is no sheet. */
  sheetsSpanned(name: string): Sheet[] {
    const at = name.indexOf(':');
    if (at < 0 || this.sheetNamed(name)) return [];
    const i = this.sheets.indexOf(this.sheetNamed(name.slice(0, at)) as Sheet), j = this.sheets.indexOf(this.sheetNamed(name.slice(at + 1)) as Sheet);
    return i < 0 || j < 0 ? [] : this.sheets.slice(Math.min(i, j), Math.max(i, j) + 1);
  }

  /** What a reference's sheet part that names no sheet lacks: the end of a span (Jan:Mar) that isn't there, or the whole of it. */
  private missingSheet(name: string): string {
    const at = name.indexOf(':');
    if (at < 0) return name;
    const [a, b] = [name.slice(0, at), name.slice(at + 1)];
    return this.sheetNamed(a) ? b : this.sheetNamed(b) ? a : name;
  }

  /** "Sheet2", "Sheet3"… not yet used. */
  newSheetName(): string {
    for (let n = this.sheets.length + 1; ; n++) if (!this.sheetNamed(`Sheet${n}`)) return `Sheet${n}`;
  }

  // ---------------------------------------------------------------- transactions and history

  /** Make changes as one undoable step. `place` is where the selection was (and is after), for undo to show. */
  edit<T>(label: string, fn: () => T, before?: Place, after?: () => Place | undefined): T {
    if (this.tx) return fn();
    this.tx = { entry: { label, changes: [], before }, byKey: new Map() };
    let result: T;
    try {
      result = fn();
    } finally {
      const { entry } = this.tx!;
      this.tx = null;
      // (a change back to the same value, such as Unfreeze Panes with nothing frozen, is none)
      entry.changes = entry.changes.filter((c) => !sameValue(c.before, c.after));
      if (entry.changes.length) {
        entry.after = after?.() ?? before;
        this.undoList.push(entry);
        this.trimUndo();
        this.redoList.length = 0;
        this.edits++;
        this.recalcAfter(entry.changes);
        this.onChange();
      }
    }
    return result!;
  }

  /** Keep the last 500 steps, and of those only as many as hold UNDO_CHANGES changes between them (the last UNDO_KEPT always, so a large sort can still be undone after a few cells are typed). */
  private trimUndo(): void {
    const list = this.undoList;
    let from = Math.max(0, list.length - 500), held = 0;
    for (let i = list.length - 1; i >= from; i--) {
      held += list[i].changes.length;
      if (held > UNDO_CHANGES && i < list.length - UNDO_KEPT) from = i + 1;
    }
    if (from) list.splice(0, from);
  }

  /** Set while building when cells went in without a record (Sheet.loadRepeatedRows). */
  loadedUnrecorded = false;

  /** Build without recording (opening a file): afterwards there is nothing to undo and nothing unsaved. */
  build(fn: () => void): void {
    this.loadedUnrecorded = false;
    this.edit('Open', fn);
    // cells put in without a record (Sheet.loadRepeatedRows): every value worked out again
    if (this.loadedUnrecorded) { this.loadedUnrecorded = false; this.recalc(); }
    this.undoList.length = 0;
    this.redoList.length = 0;
    this.edits = 0;
  }

  /** Record one change (called by the sheets). Changes outside a transaction are a step of their own. */
  record(c: Change): void {
    if (!this.tx) {
      this.edit('Edit', () => this.record(c));
      return;
    }
    const id = `${c.sheet?.uid ?? 0}|${c.field}|${c.key}`;
    const had = this.tx.byKey.get(id);
    if (had) had.after = c.after;
    else {
      this.tx.byKey.set(id, c);
      this.tx.entry.changes.push(c);
    }
  }

  /** Rows or columns put in or taken out by the change being made, for the cells followed when it is undone or redone. */
  noteShift(shift: Shift): void {
    if (this.tx) (this.tx.entry.shifts ??= []).push(shift);
  }

  canUndo(): boolean { return this.undoList.length > 0; }
  canRedo(): boolean { return this.redoList.length > 0; }
  get undoLabel(): string { return this.undoList[this.undoList.length - 1]?.label ?? ''; }
  get redoLabel(): string { return this.redoList[this.redoList.length - 1]?.label ?? ''; }

  /** Undo the last step. Returns where it happened (to show it), or null. */
  undo(): Place | null {
    const e = this.undoList.pop();
    if (!e) return null;
    for (let i = e.changes.length - 1; i >= 0; i--) this.applyChange(e.changes[i], 'before');
    for (const sh of (e.shifts ?? []).slice().reverse()) sh.s.followBack(sh);
    this.redoList.push(e);
    this.edits++;
    this.recalcAfter(e.changes, 'before');
    this.onChange();
    return e.before ?? e.after ?? null;
  }

  redo(): Place | null {
    const e = this.redoList.pop();
    if (!e) return null;
    for (const c of e.changes) this.applyChange(c, 'after');
    for (const sh of e.shifts ?? []) sh.s.followOn(sh);
    this.undoList.push(e);
    this.edits++;
    this.recalcAfter(e.changes);
    this.onChange();
    return e.after ?? e.before ?? null;
  }

  /**
   * Make a change that the person may still turn down (Goal Seek's answer, Solver's): a step like
   * any other, with a way to take it back as if it had never been made: nothing more to undo, and
   * what could be redone before it can be redone again. `made` is false when the change altered nothing, so there is no step to take back.
   */
  preview<T>(label: string, fn: () => T, before?: Place): { result: T; made: boolean; applied(): boolean; retract(): boolean } {
    const top = this.undoList[this.undoList.length - 1];
    const undo = this.undoList.slice(), redo = this.redoList.slice();
    const result = this.edit(label, fn, before);
    const entry = this.undoList[this.undoList.length - 1];
    const made = entry !== undefined && entry !== top;
    return {
      result, made,
      // still made (not undone meanwhile)
      applied: () => !made || this.undoList.includes(entry),
      retract: () => {
        if (!made) return true;
        if (this.tx) return false;
        // undone meanwhile (Ctrl+Z while its window stayed open): only the step to redo is left to drop,
        // with the steps made on top of it (they sit under it in the list, having been undone before it)
        const at = this.redoList.indexOf(entry);
        if (at >= 0) {
          const back = this.redoList.slice(at + 1);
          this.redoList = [...redo, ...back];
          this.undoList = undo.slice(0, undo.length - back.length);
          return true;
        }
        // something else was done since: the step stays, and the caller puts the cells back by hand
        if (this.undoList[this.undoList.length - 1] !== entry) return false;
        // (the lists as they were: making the step emptied Redo and, at the limit, pushed the oldest step out)
        this.undoList = undo;
        this.redoList = redo;
        for (let i = entry.changes.length - 1; i >= 0; i--) this.applyChange(entry.changes[i], 'before');
        // (counted as a change, so a file saved while the preview showed is known to differ)
        this.edits++;
        this.recalcAfter(entry.changes, 'before');
        this.onChange();
        return true;
      },
    };
  }

  /**
   * Work out something as it would be once `fn` has been done (a cell typed into, to see whether
   * a custom data validation rule passes with its new value in the workbook), and put everything
   * back: no step to undo, nothing to redo lost, nothing unsaved, no change reported.
   */
  trial<T>(fn: () => void, check: () => T): T {
    // (inside an edit the changes would stay in it: there is no putting them back separately)
    if (this.tx) throw new Error('A trial can not be made inside an edit.');
    const undo = this.undoList.slice(), redo = this.redoList.slice(), edits = this.edits, onChange = this.onChange, top = this.undoList[this.undoList.length - 1];
    this.onChange = () => {};
    try {
      this.edit('Trial', fn);
      return check();
    } finally {
      const entry = this.undoList[this.undoList.length - 1];
      if (entry !== undefined && entry !== top) {
        this.undoList.pop();
        for (let i = entry.changes.length - 1; i >= 0; i--) this.applyChange(entry.changes[i], 'before');
        this.recalcAfter(entry.changes, 'before');
      }
      // (the list as it was: at its limit, the step made now pushed the oldest one out)
      this.undoList = undo;
      this.redoList = redo;
      this.edits = edits;
      this.onChange = onChange;
    }
  }

  /** Inside an edit: bring every value up to date with what the edit has changed so far, so what comes next reads them. */
  settle(): void {
    if (this.tx) this.recalc();
  }

  private applyChange(c: Change, which: 'before' | 'after'): void {
    const v = c[which];
    if (c.field === 'sheets') {
      this.sheets = (v as Sheet[]).slice();
      this.active = Math.min(this.active, this.sheets.length - 1);
      return;
    }
    if (c.field === 'names') {
      this.names = (v as DefinedName[]).slice();
      this.refsByText.clear();
      return;
    }
    if (c.field === 'theme') { this.theme = v as WorkbookTheme | null; return; }
    if (c.field === 'drawingStyle') { this.drawingStyle = v as DocStyle; return; }
    if (c.field === 'customViews') { this.customViews = v as CustomView[]; return; }
    if (c.field === 'queries') { this.queries = v as Query[]; return; }
    if (c.field === 'autoChem') { this.autoChem = v as boolean; return; }
    const s = c.sheet!;
    if (VALUE_FIELDS.has(c.field)) {
      (s as unknown as Record<string, unknown>)[c.field] = v;
      return;
    }
    const map = s[c.field] as Map<number, unknown>;
    if (v === undefined) map.delete(c.key);
    else map.set(c.key, v);
  }

  /** Change the list of sheets (add, delete, move), as one recorded change. */
  setSheets(list: Sheet[]): void {
    const before = this.sheets;
    this.sheets = list.slice();
    this.record({ sheet: null, field: 'sheets', key: 0, before, after: this.sheets });
  }

  /** Change the defined names, as one recorded change. */
  /** The defined names, capitals → as defined (to spell calls to LAMBDA names as the name is). */
  nameCase(): Map<string, string> {
    return new Map(this.names.map((n) => [n.name.toUpperCase(), n.name]));
  }

  setNames(list: DefinedName[]): void {
    const before = this.names;
    this.names = list.slice();
    this.refsByText.clear();
    this.record({ sheet: null, field: 'names', key: 0, before, after: this.names });
  }

  /** Formula Style > Spot Formulas in Typed Text: on or off, as one recorded change. */
  setAutoChem(on: boolean): void {
    const before = this.autoChem;
    if (before === on) return;
    this.autoChem = on;
    this.record({ sheet: null, field: 'autoChem', key: 0, before, after: on });
  }

  /** Change the workbook's theme, as one recorded change. */
  setTheme(t: WorkbookTheme | null): void {
    const before = this.theme;
    if (before === t) return;
    this.theme = t;
    this.record({ sheet: null, field: 'theme', key: 0, before, after: t });
  }

  /**
   * File > Drawing Style: draw structures in `next`, every structure cell redrawn by `restyle`
   * (from the old style to the new), as one step Undo takes back.
   */
  setDrawingStyle(next: DocStyle, restyle: (c: Contents, old: DocStyle) => Contents): void {
    const old = this.drawingStyle;
    this.edit(`Drawing Style: ${next.name}`, () => {
      for (const sh of this.sheets) {
        for (const [k, c] of [...sh.cells]) {
          if (c.structure) sh.setCell(rowOf(k), colOf(k), { ...c, structure: makeStructure(restyle(c.structure.contents, old)) });
        }
      }
      this.drawingStyle = keepAnswers(next, old);
      this.record({ sheet: null, field: 'drawingStyle', key: 0, before: old, after: this.drawingStyle });
    });
  }

  /** The workbook's own answers when a structure is inserted (Settings, or "don't ask again" in the window that asks), as one step. */
  setPasteAnswers(own: PasteAnswers | undefined): void {
    this.setOwn(ANSWERS_STEP, { pasteAnswers: own });
  }

  /** What is kept of the person's choices about the workbook's warnings, as one step. */
  setWarningChoices(own: FileChoices, label: string): void {
    this.setOwn(label, own);
  }

  private setOwn(label: string, own: Pick<DocStyle, 'pasteAnswers' | keyof FileChoices>): void {
    const before = this.drawingStyle;
    this.edit(label, () => {
      this.drawingStyle = keepAnswers(before, { ...before, ...own });
      this.record({ sheet: null, field: 'drawingStyle', key: 0, before, after: this.drawingStyle });
    });
  }

  setCustomViews(list: CustomView[]): void {
    const before = this.customViews;
    this.customViews = list.slice();
    this.record({ sheet: null, field: 'customViews', key: 0, before, after: this.customViews });
  }

  /**
   * A table renamed (`names`: old name in lower case to new name): the PivotTables whose source is
   * the table's name, on any sheet, and the dashboard tiles that read it follow.
   */
  renameTableUsers(names: Map<string, string>): void {
    for (const s of this.sheets) {
      if (s.pivots.length) {
        const ps = s.pivots.map((p) => {
          const text = p.source.trim(), eq = text.startsWith('=');
          const to = names.get((eq ? text.slice(1) : text).trim().toLowerCase());
          if (to === undefined) return p;
          const source = eq ? '=' + to : to;
          return source === p.source ? p : { ...p, source };
        });
        if (ps.some((p, i) => p !== s.pivots[i])) s.setPivots(ps);
      }
      if (s.dashboard) {
        const d = renameTableInDashboard(s.dashboard, names);
        if (d !== s.dashboard) s.setDashboard(d);
      }
    }
  }

  /** Change the queries (Data > Get Data), as one recorded change. */
  setQueries(list: Query[]): void {
    const before = this.queries;
    this.queries = list.slice();
    this.record({ sheet: null, field: 'queries', key: 0, before, after: this.queries });
  }

  /** The names that apply (a deleted sheet's own names are gone with it). */
  liveNames(): DefinedName[] {
    const live = new Set(this.sheets);
    return this.names.filter((n) => !n.sheet || live.has(n.sheet));
  }

  /** The live names by sheet (undefined: the workbook's) and lower-case name, and the lists they were made from (each replaced when it changes, never added to). */
  private namesBySheet: { names: DefinedName[]; sheets: Sheet[]; by: Map<Sheet | undefined, Map<string, DefinedName>> } | null = null;

  /** The live name a formula on `home` means, as resolveName finds it, without looking through every name. */
  private nameFor(name: string, home: Sheet | undefined): DefinedName | undefined {
    if (!this.names.length) return undefined;
    let at = this.namesBySheet;
    if (!at || at.names !== this.names || at.sheets !== this.sheets) {
      at = this.namesBySheet = { names: this.names, sheets: this.sheets, by: new Map() };
      for (const n of this.liveNames()) {
        let on = at.by.get(n.sheet);
        if (!on) at.by.set(n.sheet, (on = new Map()));
        const low = n.name.toLowerCase();
        if (!on.has(low)) on.set(low, n);
      }
    }
    // (Data!Loc: the name Loc of the sheet Data, or the workbook's where Data has none of its own, as in Excel)
    const { sheet, name: own } = nameParts(name), low = own.toLowerCase();
    if (sheet !== undefined) {
      const on = this.sheetNamed(sheet);
      return on && (at.by.get(on)?.get(low) ?? at.by.get(undefined)?.get(low));
    }
    return (home && at.by.get(home)?.get(low)) ?? at.by.get(undefined)?.get(low);
  }

  addSheet(name = this.newSheetName(), at = this.sheets.length): Sheet {
    const s = new Sheet(this, name);
    this.setSheets([...this.sheets.slice(0, at), s, ...this.sheets.slice(at)]);
    return s;
  }

  /** Delete a sheet. Formulas that used it show #REF!. The last sheet can't go. */
  removeSheet(s: Sheet): boolean {
    if (this.sheets.length < 2) return false;
    const order = this.sheets.map((x) => x.name);
    // (Data!Loc, where Data has no name Loc of its own, is the workbook's Loc and outlives Data: it is said with another sheet that has none)
    const owners = new Map<string, Set<Sheet | undefined>>(), others = this.sheets.filter((x) => x !== s);
    for (const n of this.liveNames()) { const low = n.name.toLowerCase(), on = owners.get(low); if (on) on.add(n.sheet); else owners.set(low, new Set([n.sheet])); }
    // (one that reads cells said with no sheet reads those of the sheet it is said with, itself or through another name: gone with that sheet's)
    const formulas = new Map(this.liveNames().flatMap((n) => (n.sheet ? [] : [[n.name.toLowerCase(), n.formula] as const])));
    const needsSheet = (name: string): boolean => {
      const seen = new Set([name]);
      for (const low of seen) { // bounded: each name is added once
        const f = formulas.get(low) ?? '';
        if (formulaRefs(f).some((r) => r.sheet === undefined)) return true;
        let toks: Token[];
        try { toks = tokenize(f.replace(/^=/, '')); } catch { return true; }
        for (const t of toks) {
          // (what INDIRECT reads is told only as it is calculated)
          if (t.t === 'fn' && /^INDIRECT$/i.test(t.v)) return true;
          if (t.t !== 'name' && t.t !== 'fn') continue;
          const said = nameParts(t.v), on = said.sheet === undefined ? owners.get(said.name.toLowerCase()) : undefined;
          if (!on) continue;
          if (on.size > 1 || !on.has(undefined)) return true;
          seen.add(said.name.toLowerCase());
        }
      }
      return false;
    };
    const kept = new Map<string, string | undefined>();
    const nameOn = (name: string): string | undefined => {
      const low = name.toLowerCase(), on = owners.get(low);
      if (!kept.has(low)) kept.set(low, on?.has(undefined) && !on.has(s) && !needsSheet(low) ? others.find((x) => !on.has(x))?.name : undefined);
      return kept.get(low);
    };
    this.setSheets(this.sheets.filter((x) => x !== s));
    this.active = Math.min(this.active, this.sheets.length - 1);
    // what pointed at the sheet is #REF! from now on, and stays so if a new sheet is given the same name
    this.rewriteAllFormulas((f) => breakSheetInFormula(f, s.name, order, nameOn), { forAll: true });
    // a query that loaded into a table on the sheet is a connection only from then on, as in Excel
    const gone = new Set(s.tables.map((t) => t.name.toLowerCase()));
    for (const o of this.sheets) for (const t of o.tables) gone.delete(t.name.toLowerCase());
    if (gone.size && this.queries.some((q) => q.table && gone.has(q.table.toLowerCase()))) {
      this.setQueries(this.queries.map((q) => (q.table && gone.has(q.table.toLowerCase()) ? { ...q, table: null } : q)));
    }
    // a PivotTable of one of its tables has no records any more, nor when a new table is given that name
    if (gone.size) for (const o of this.sheets) {
      const ps = o.pivots.map((p) => (gone.has(p.source.trim().replace(/^=/, '').trim().toLowerCase()) ? { ...p, source: '#REF!' } : p));
      if (ps.some((p, i) => p !== o.pivots[i])) o.setPivots(ps);
    }
    return true;
  }

  /** Keep every formula in the workbook pointing at the same cells after rows or columns move. */
  adjustAllFormulas(ch: SheetChange): void {
    // (the changed sheet's property columns are done with its rows)
    this.rewriteAllFormulas((f, home) => adjustFormula(f, home, ch), {
      colDefs: (s) => s.name === ch.sheet && ch.axis === 'row', tables: (s) => s.name === ch.sheet && ch.axis === 'row', rules: true, forAll: ch.axis === 'col',
      relativeName: (f, home) => mapRefs(f, (r) => moveNameRef(r, ch.axis, (x) => adjustRef(x, home, ch), (at, step) => (ch.count >= 0 || at < ch.at || at >= ch.at - ch.count ? at + step : step > 0 ? ch.at - ch.count : ch.at - 1))),
    });
    this.adjustOtherRules(changeOf(ch));
  }

  /** The rules on other sheets that read the changed one, after its rows or columns moved (its own are done with their ranges). */
  adjustOtherRules(moves: LineMoves): void {
    for (const s of this.sheets) {
      if (s.name === moves.sheet) continue;
      const cfs = s.condFormats.flatMap((cf) => adjustRuleElsewhere(CONDITIONAL, cf, s.name, moves));
      if (JSON.stringify(cfs) !== JSON.stringify(s.condFormats)) s.setCondFormats(cfs);
      const vs = s.validations.flatMap((v) => adjustRuleElsewhere(VALIDATION, v, s.name, moves));
      if (JSON.stringify(vs) !== JSON.stringify(s.validations)) s.setValidations(vs);
    }
  }

  /**
   * After a block moved (Cut and Paste): the formulas written once for many cells follow it only
   * for the cells whose reading of them it held. A row of a property column whose structure moved
   * takes a formula of its own, and the column's stays for the others (moved itself when every
   * row's reading moved, as a fixed cell's does); a rule is parted the same way. With `goes`, the
   * rules on the moved cells go with them.
   */
  moveTemplates(mv: BlockMove, src: Sheet, goes: { sheet: Sheet; onto: Range } | null): void {
    for (const s of this.sheets) {
      for (const [col, d] of [...s.colDefs]) {
        const last = Math.max(s.lastDataRow, d.firstRow);
        const parts = followParts(formulaRefs(d.formula), s.name, { row: d.firstRow, col }, [{ r1: d.firstRow, c1: col, r2: last, c2: col }], mv);
        const all = new Set([...parts[0].follows].filter((i) => parts.every((p) => p.follows.has(i))));
        if (all.size) s.setColDef(col, { ...d, formula: followIn(d.formula, all, mv) });
        for (const p of parts) {
          if (p.follows.size === all.size) continue;
          for (const r of p.ranges) for (let row = r.r1; row <= r.r2; row++) {
            // (the column's own cells that moved took their formulas with them)
            if (!s.defAt(row, col) || (s === src && inRange(mv.from, row, col))) continue;
            s.setCell(row, col, { ...s.cell(row, col), input: followIn(d.formula, p.follows, mv, 0, row - d.firstRow) });
          }
        }
      }
    }
    // (a table's calculated column only when every record's reading of it moved: its cells hold their own formulas, and it is for new rows)
    for (const s of this.sheets) s.mapCalcs((t) => (f) => {
      const row = firstRecord(t), col = t.range.c1;
      const parts = followParts(formulaRefs(f), s.name, { row, col }, [{ r1: row, c1: col, r2: lastRecord(t), c2: col }], mv);
      return followIn(f, new Set([...parts[0].follows].filter((i) => parts.every((p) => p.follows.has(i)))), mv);
    });
    const goneCf: CondFormat[] = [], goneV: Validation[] = [];
    const carry = (s: Sheet) => (goes ? { leaves: s === src, ...(s === goes.sheet ? { onto: goes.onto } : {}) } : null);
    for (const s of this.sheets) {
      if (s.condFormats.length) {
        const { rules, gone } = moveRules(CONDITIONAL, s.condFormats, s.name, mv, carry(s));
        pushAll(goneCf, gone);
        if (rules.length !== s.condFormats.length || rules.some((x, i) => x !== s.condFormats[i])) s.setCondFormats(rules);
      }
      if (s.validations.length) {
        const { rules, gone } = moveRules(VALIDATION, s.validations, s.name, mv, carry(s));
        pushAll(goneV, gone);
        if (rules.length !== s.validations.length || rules.some((x, i) => x !== s.validations[i])) s.setValidations(rules);
      }
    }
    if (goes && goneCf.length) goes.sheet.setCondFormats([...goes.sheet.condFormats, ...goneCf]);
    if (goes && goneV.length) goes.sheet.setValidations([...goes.sheet.validations, ...goneV]);
  }

  /**
   * Pass every formula in the workbook (cells, property columns, conditional formatting rules,
   * charts, dashboards) through `fn`. `skip`: the formulas written once for many cells that the
   * caller changes itself (property columns of some sheets, conditional formatting and validation rules, and the calculated columns of some sheets' tables).
   * `relativeName` takes the place of `fn` for the names that stand for other cells in each formula (isRelativeName).
   */
  rewriteAllFormulas(fn: (formula: string, home: string) => string, skip: { colDefs?: (s: Sheet) => boolean; tables?: (s: Sheet) => boolean; rules?: boolean; /** What is taken out is gone for every record of a table (a column, a sheet), not for one. */ forAll?: boolean; relativeName?: (formula: string, home: string) => string } = {}): void {
    for (const s of this.sheets) {
      for (const [k, c] of [...s.cells]) {
        if (!c.input?.startsWith('=')) continue;
        const f = fn(c.input, s.name);
        if (f !== c.input) s.setCell(rowOf(k), colOf(k), { ...c, input: f });
      }
      if (!skip.rules && s.condFormats.some((cf) => cf.rule.kind === 'formula')) {
        const cfs = s.condFormats.map((cf) => {
          if (cf.rule.kind !== 'formula') return cf;
          const was = cf.rule.formula, eq = was.startsWith('=');
          const f = fn(eq ? was : '=' + was, s.name);
          const formula = eq ? f : f.slice(1);
          return formula === was ? cf : { ...cf, rule: { ...cf.rule, formula } };
        });
        if (cfs.some((cf, i) => cf !== s.condFormats[i])) s.setCondFormats(cfs);
      }
      if (!skip.colDefs?.(s)) for (const [col, d] of [...s.colDefs]) {
        const f = fn(d.formula, s.name);
        if (f !== d.formula) s.setColDef(col, { ...d, formula: f });
      }
      if (s.charts.length) {
        const cs = s.charts.map((c) => mapChartRefs(c, (f) => fn(f, s.name)));
        if (JSON.stringify(cs) !== JSON.stringify(s.charts)) s.setCharts(cs);
      }
      if (s.dashboard) {
        const d = mapDashboardRefs(s.dashboard, (f) => fn(f, s.name));
        if (JSON.stringify(d) !== JSON.stringify(s.dashboard)) s.setDashboard(d);
      }
      if (s.sparklines.length) {
        const sl = s.sparklines.map((g) => {
          const items = g.items.map((it) => { const d = fn('=' + it.data, s.name).slice(1); return d === it.data ? it : { ...it, data: d }; });
          const dates = g.dates && fn('=' + g.dates, s.name).slice(1);
          return items.some((it, i) => it !== g.items[i]) || dates !== g.dates ? { ...g, items, ...(dates ? { dates } : {}) } : g;
        });
        if (sl.some((g, i) => g !== s.sparklines[i])) s.setSparklines(sl);
      }
      // the formulas new rows of a table's calculated columns take
      if (!skip.tables?.(s)) s.mapCalcs(() => (f) => (skip.forAll ? fn(f, s.name) : calcThrough(f, (x) => fn(x, s.name))));
      // data tables' input cells, and the cells PivotTables report on
      if (s.dataTables.length) {
        const f = (t: string | undefined) => (t ? fn(t, s.name) : t);
        const ts = s.dataTables.map((t) => {
          const rowInput = f(t.rowInput), colInput = f(t.colInput);
          return rowInput === t.rowInput && colInput === t.colInput ? t : { ...t, rowInput, colInput };
        });
        if (ts.some((t, i) => t !== s.dataTables[i])) s.setDataTables(ts);
      }
      if (s.pivots.length) {
        const ps = s.pivots.map((p) => { const was = p.source.trim(), eq = was.startsWith('=') || !was.includes('!') ? was : '=' + was, source = fn(eq, s.name); return source === eq ? p : { ...p, source }; });
        if (ps.some((p, i) => p !== s.pivots[i])) s.setPivots(ps);
      }
      // data validation limits and lists that are formulas or references
      if (!skip.rules && s.validations.some((v) => v.value1?.startsWith('=') || v.value2?.startsWith('='))) {
        const f = (t: string | undefined) => (t?.startsWith('=') && t.length > 1 ? fn(t, s.name) : t);
        const vs = s.validations.map((v) => {
          const value1 = f(v.value1), value2 = f(v.value2);
          return value1 === v.value1 && value2 === v.value2 ? v : { ...v, value1, value2 };
        });
        if (vs.some((v, i) => v !== s.validations[i])) s.setValidations(vs);
      }
    }
    // defined names (theirs is the sheet they belong to, or the first)
    if (this.names.length) {
      const next = this.names.map((n) => {
        const f = (skip.relativeName && isRelativeName(n) ? skip.relativeName : fn)(n.formula, (n.sheet ?? this.sheets[0]).name);
        return f === n.formula ? n : { ...n, formula: f };
      });
      if (next.some((n, i) => n !== this.names[i])) this.setNames(next);
    }
  }

  // ---------------------------------------------------------------- working out values

  private parse(text: string): Node | CellError {
    let n = this.parsed.get(text);
    if (!n) {
      try {
        n = parseFormula(text);
      } catch (e) {
        n = new CellError('#NAME?', e instanceof FormulaSyntaxError ? e.message : String(e));
      }
      // big enough for every formula of a large workbook, so a recalculation never reads them all again
      if (this.parsed.size > 500000) this.parsed.clear();
      this.parsed.set(text, n);
    }
    return n;
  }

  /** The error from reading a formula (shown in the side panel), or null when it reads. */
  formulaProblem(text: string): string | null {
    const n = this.parse(text);
    return n instanceof CellError ? n.detail : null;
  }

  /**
   * What a formula that reads well names that isn't in the workbook: a function, a name or a sheet. It could only ever
   * give an error, so a window where a formula is typed says so. (A cell takes one: its error shows there. What is inside
   * a function that says what to give for an error, =IFERROR(…), is taken: it can be meant for a name that isn't there yet.)
   */
  formulaUnknown(text: string, home: Sheet): string | null {
    let toks: Token[];
    try { toks = tokenize(text.startsWith('=') ? text.slice(1) : text); } catch { return null; }
    const own = ownNames(toks);
    // the brackets open, and the outermost one of a function that gives an answer for an error
    let depth = 0, caught = Infinity;
    for (const [i, t] of toks.entries()) {
      if (t.t === '(') depth++;
      else if (t.t === ')' && --depth < caught) caught = Infinity;
      if (depth >= caught || own.has(i)) continue;
      if (t.t === 'fn' && CATCHES_ERRORS.has(t.v.toUpperCase())) { caught = depth + 1; continue; }
      if (t.t === 'fn' && !BUILT_IN.has(t.v.toUpperCase()) && !this.nameFor(t.v, home)) return `there is no function called ${t.v}`;
      if (t.t === 'name' && !this.nameFor(t.v, home)) return `there is no name or cell called ${t.v}`;
      if (t.t === 'ref' && t.v.sheet !== undefined && !this.sheetNamed(t.v.sheet) && !this.sheetsSpanned(t.v.sheet).length) return `there is no sheet called ${this.missingSheet(t.v.sheet)}`;
    }
    return null;
  }

  private literal(c: Cell): Value {
    let v = this.literals.get(c);
    if (v === undefined) {
      v = c.input ? readTyped(c.input).value : null;
      this.literals.set(c, v);
    }
    return v;
  }

  /** The value of a structure cell when a formula reads it: its SMILES (none for a drawing with no atoms, as a diagram or arrow). */
  private structureValue(s: Structure): Value {
    const p = this.chem?.structure(s, this.drawingStyle);
    if (!p) return '';
    // (a drawing with no atoms that has no molecule in it: blank rather than #VALUE!)
    if (isError(p)) return s.contents.atoms?.length || p.code !== '#VALUE!' ? p : '';
    return p.smiles;
  }

  /** What a drawing shows of its isomer that its SMILES leaves out, cis or trans at a metal (chem/left-out-stereo.ts), where it is worked out. */
  structureIsomer(s: Structure): string | undefined {
    const p = this.chem?.structure(s, this.drawingStyle);
    return !p || isError(p) ? undefined : p.isomer;
  }

  /**
   * Work out every cell of every sheet. Formulas reading cells an array spills into are worked
   * out after it, using the previous pass's spills until the dependencies settle.
   */
  recalc(): void {
    this.recalcs++;
    resetLambdaCalls();
    // (arrays that spill one way, then the other, and back again stop once a layout comes round again)
    const seen = new Set([this.spillSignature()]);
    for (let pass = 0; pass < spillPasses(this.arrayCount()); pass++) {
      this.recalcOnce();
      this.workOutDataTables();
      const after = this.spillSignature();
      if (seen.has(after)) break;
      seen.add(after);
    }
  }

  /** How many arrays the sheets hold: those that spill and those that can't. */
  private arrayCount(): number {
    let n = 0;
    for (const s of this.sheets) n += s.spills.size + s.spillWanted.size;
    return n;
  }

  /** Where every array spills (and where those that can't would), to tell when that changed. */
  private spillSignature(): string {
    return this.sheets.map((s) => [...s.spills, ...[...s.spillWanted].map(([k, r]) => [-k - 1, r] as const)]
      .map(([k, r]) => `${k}:${r.r2}:${r.c2}`).join(',')).join('|');
  }

  /** The references a formula reads, with those of the defined names it uses. */
  private refsIn(text: string, home: Sheet): RefToken[] {
    const key = this.names.length ? `${home.uid}|${text}` : text;
    let refs = this.refsByText.get(key);
    if (refs) return refs;
    // names that use each other (Rate =Base*2, Base =Rate+1): a name already being followed adds only its own references
    if (this.refsBusy.has(key)) return formulaRefs(text);
    this.refsBusy.add(key);
    try {
      refs = this.namedRefsIn(text, home);
    } finally {
      this.refsBusy.delete(key);
    }
    if (this.refsByText.size > 500000) this.refsByText.clear();
    this.refsByText.set(key, refs);
    return refs;
  }

  /** The names (in lower case) that stand for other cells in each formula, themselves or through a name they use, and the list they were found in. */
  private relative: { names: DefinedName[]; set: ReadonlySet<string> | null } | null = null;
  private relativeNames(): ReadonlySet<string> | null {
    if (this.relative?.names === this.names) return this.relative.set;
    let set: Set<string> | null = null;
    if (this.names.some(isRelativeName)) {
      const users = new Map<string, string[]>(), todo: string[] = [];
      for (const n of this.names) {
        const low = n.name.toLowerCase();
        if (isRelativeName(n)) todo.push(low);
        for (const word of this.partsOf(n).used) { const u = nameParts(word).name, l = users.get(u); if (l) l.push(low); else users.set(u, [low]); }
      }
      set = new Set();
      while (todo.length) {
        const low = todo.pop()!;
        if (set.has(low)) continue;
        set.add(low);
        for (const user of users.get(low) ?? []) if (!set.has(user)) todo.push(user);
      }
    }
    this.relative = { names: this.names, set };
    return set;
  }

  /**
   * The references of a name a formula on `home` uses, as that formula reads them: a sheet's own name, used from another
   * sheet (Data!Mass), reads its own sheet's cells and names, so a reference of it that names no sheet names that one here.
   */
  private refsFrom(refs: RefToken[], n: DefinedName, home: Sheet): RefToken[] {
    const own = n.sheet;
    return own && own !== home ? refs.map((r) => (r.sheet === undefined ? { ...r, sheet: own.name } : r)) : refs;
  }

  /** The references of a formula in a cell, those of the names it uses as that cell reads them. */
  refsAt(text: string, home: Sheet, row: number, col: number): RefToken[] {
    const names = this.relativeNames();
    if (!names || !usesName(text, names)) return this.refsIn(text, home);
    // (each name with the sheet its own names are looked for on: one name of the workbook's can be used from two)
    const used: { n: DefinedName; on: Sheet }[] = [], seen = new Map<Sheet, Set<DefinedName>>();
    const add = (words: Iterable<string>, from: Sheet) => {
      for (const w of words) {
        const n = this.nameFor(w, from);
        if (!n) continue;
        const on = n.sheet ?? from;
        let had = seen.get(on);
        if (!had) seen.set(on, (had = new Set()));
        if (!had.has(n)) { had.add(n); used.push({ n, on }); }
      }
    };
    add(namesUsed(text), home);
    for (let i = 0; i < used.length; i++) add(this.partsOf(used[i].n).used, used[i].on);
    const out = formulaRefs(text);
    const sums = (tree: Node | CellError, on: Sheet): RefToken[] => (isError(tree) ? [] : sumRangesIn(tree, (name) => this.nameReference(name, on, { row, col })));
    if (SUMS_IF.test(text)) pushAll(out, sums(this.parse(text), home));
    for (const { n, on } of used) {
      const relative = isRelativeName(n);
      const refs = this.partsOf(n).refs.map((r) => (relative ? nameRefAt(r, row, col) : r));
      if (SUMS_IF.test(n.formula)) pushAll(refs, sums(this.nameTree(n, { row, col }), on));
      for (const r of refs) out.push(r.sheet === undefined && on !== home ? { ...r, sheet: on.name } : r);
    }
    return out;
  }

  /** The references each name's formula holds, and the names it uses, read once. */
  private nameParts = new WeakMap<DefinedName, { refs: RefToken[]; used: Set<string> }>();
  private partsOf(n: DefinedName): { refs: RefToken[]; used: Set<string> } {
    let p = this.nameParts.get(n);
    if (!p) this.nameParts.set(n, (p = { refs: formulaRefs(n.formula), used: namesUsed(n.formula) }));
    return p;
  }

  /** A name's formula, as a cell reads it. */
  private nameTree(n: DefinedName, at: { row: number; col: number } | undefined): Node | CellError {
    const tree = this.parse(n.formula.startsWith('=') ? n.formula : '=' + n.formula);
    return at && !isError(tree) && isRelativeName(n) ? nameTreeAt(tree, at.row, at.col) : tree;
  }

  /** The cells a name stands for on a sheet, through names that stand for another; undefined when it is not one reference. */
  nameReference(name: string, home: Sheet, at?: { row: number; col: number }): RefToken | undefined {
    // A chain of aliases can visit at most this many names before repeating one.
    let on = home;
    for (let depth = 0; depth < this.names.length; depth++) {
      const d = this.nameFor(name, on);
      if (!d) return undefined;
      // (a sheet's own name uses the names of its sheet)
      on = d.sheet ?? on;
      const tree = this.nameTree(d, at);
      if (isError(tree)) return undefined;
      if (tree.t !== 'name') return tree.t !== 'ref' ? undefined : tree.v.sheet === undefined && on !== home ? { ...tree.v, sheet: on.name } : tree.v;
      name = tree.v;
    }
    return undefined;
  }

  private namedRefsIn(text: string, home: Sheet): RefToken[] {
    let refs = formulaRefs(text);
    // SUMIF(A1:A10,">0",B1) reads B1:B10
    if (SUMS_IF.test(text)) {
      const tree = this.parse(text);
      if (!isError(tree)) refs = [...refs, ...sumRangesIn(tree, (name) => this.nameReference(name, home))];
    }
    if (this.names.length) {
      let toks: Token[];
      try { toks = tokenize(text.startsWith('=') ? text.slice(1) : text); } catch { toks = []; }
      const seen = new Set<string>(), own = ownNames(toks);
      for (const [i, t] of toks.entries()) {
        if ((t.t !== 'name' && t.t !== 'fn') || own.has(i)) continue;
        const low = t.v.toLowerCase();
        if (seen.has(low)) continue;
        seen.add(low);
        const n = this.nameFor(low, home);
        if (n && (n.formula !== text || (n.sheet ?? home) !== home)) refs = [...refs, ...this.refsFrom(this.refsIn(n.formula, n.sheet ?? home), n, home)];
      }
    }
    // (each once: names that each use all of the next ones' would otherwise come to a number growing with every level)
    return this.names.length ? [...new Set(refs)] : refs;
  }

  private recalcOnce(): void {
    this.forgetAllIdentities();
    this.forgetRunningSums();
    this.blocks.clear();
    this.graph = null;
    this.sizedSums.clear();
    this.newSizedSums = false;
    this.spilled = 0;
    this.refused = 0;
    this.searched = 0;
    const sheetIndex = new Map(this.sheets.map((s, i) => [s, i] as const));
    // where arrays spilled last time
    const lastSpills = new Map<Sheet, Map<number, Range>>();
    // 1. what each cell holds; formulas (own and property columns) found
    const nodes: FormulaNode[] = [];
    const byId = new Map<number, number>(); // global id → index in nodes
    const gid = (si: number, key: number) => si * 2 ** 35 + key;
    for (const s of this.sheets) {
      const si = sheetIndex.get(s)!;
      s.values = new Map();
      s.valuesGen++;
      s.formulas = new Map();
      s.chemistryFailures.clear();
      lastSpills.set(s, s.spills);
      s.spills = new Map();
      s.spillOwner = new Map();
      s.spillWanted = new Map();
      s.oneCellArrays = new Set();
      let lastRow = -1, lastCol = -1, lastData = -1;
      for (const [k, c] of s.cells) {
        const r = rowOf(k), col = colOf(k);
        // a property column's own formulas don't make the table longer; anything else does
        const def = s.colDefs.get(col);
        if (c.structure || (c.input && (!def || r < def.firstRow || s.isOverride(r, col)))) lastData = Math.max(lastData, r);
        lastRow = Math.max(lastRow, r);
        lastCol = Math.max(lastCol, col);
      }
      s.lastDataRow = lastData;
      for (const col of s.colDefs.keys()) lastCol = Math.max(lastCol, col);
      for (const { ref } of s.dataTables) {
        lastRow = Math.max(lastRow, ref.r2);
        lastCol = Math.max(lastCol, ref.c2);
      }
      s.lastRow = Math.max(lastRow, lastData);
      s.lastCol = lastCol;
      for (const [k, c] of s.cells) {
        if (c.structure) s.values.set(k, this.structureValue(c.structure));
        else if (c.input?.startsWith('=') && c.input.length > 1) {
          s.formulas.set(k, c.input);
          byId.set(gid(si, k), nodes.length);
          nodes.push({ s, key: k, text: c.input });
        } else if (c.input) s.values.set(k, this.literal(c));
      }
      for (const [col, d] of s.colDefs) {
        for (let r = d.firstRow; r <= lastData; r++) {
          const k = keyOf(r, col);
          const c = s.cells.get(k);
          if (c?.input || c?.structure) continue;
          const sk = `${r - d.firstRow}|${d.formula}`;
          let text = this.shifted.get(sk);
          if (text === undefined) {
            text = shiftFormula(d.formula, r - d.firstRow, 0);
            if (this.shifted.size > 500000) this.shifted.clear();
            this.shifted.set(sk, text);
          }
          s.formulas.set(k, text);
          byId.set(gid(si, k), nodes.length);
          nodes.push({ s, key: k, text, def: true });
        }
      }
    }
    // 2. the order to work them out in: each formula after the formulas it reads
    const formulaRowsByCol = new Map<Sheet, Map<number, number[]>>();
    for (const n of nodes) {
      let m = formulaRowsByCol.get(n.s);
      if (!m) formulaRowsByCol.set(n.s, (m = new Map()));
      const col = colOf(n.key);
      let list = m.get(col);
      if (!list) m.set(col, (list = []));
      list.push(rowOf(n.key));
    }
    for (const m of formulaRowsByCol.values()) for (const list of m.values()) list.sort((a, b) => a - b);
    this.formulaRows = formulaRowsByCol;
    const dependents: number[][] = nodes.map(() => []);
    const indeg = new Array<number>(nodes.length).fill(0);
    // which formulas read each column: [first row, last row, formula] for each reference
    const readers = new Readers();
    // as far across as the cells held and the arrays spilled last time (they spill again below;
    // one that comes out wider is worked out in another pass, which reaches it)
    const readTo = this.sheets.map((s) => { let c = s.lastCol; for (const R of lastSpills.get(s)?.values() ?? []) c = Math.max(c, R.c2); return c; });
    // stand-ins for runs of formula cells down a column (rows[a] up to rows[b - 1]), made as needed
    const links = new Map<string, number>();
    const linkNode = (s: Sheet, si: number, col: number, rows: number[], a: number, b: number): number => {
      const id = `${si}|${col}|${a}|${b}`;
      let v = links.get(id);
      if (v !== undefined) return v;
      v = nodes.length;
      nodes.push({ s, key: -1, text: '', link: true });
      dependents.push([]);
      indeg.push(0);
      links.set(id, v);
      const from = (dep: number) => { dependents[dep].push(v!); indeg[v!]++; };
      if (b - a <= LINK_LEAF) {
        for (let j = a; j < b; j++) { const dep = byId.get(gid(si, keyOf(rows[j], col))); if (dep !== undefined) from(dep); }
      } else {
        const m = (a + b) >> 1;
        from(linkNode(s, si, col, rows, a, m));
        from(linkNode(s, si, col, rows, m, b));
      }
      return v;
    };
    const formulaCount = nodes.length;
    nodes.forEach((n, i) => {
      if (i >= formulaCount) return;
      const seen = new Set<number>();
      const refs = this.refsAt(n.text, n.s, rowOf(n.key), colOf(n.key));
      for (const ref of refs) {
        if (ref.broken) continue;
        const s = ref.sheet !== undefined ? this.sheetNamed(ref.sheet) : n.s;
        if (!s) continue;
        const si = sheetIndex.get(s)!;
        const b = ref.b ?? ref.a;
        let r1 = Math.min(ref.a.row, b.row), r2 = Math.max(ref.a.row, b.row);
        let c1 = Math.min(ref.a.col, b.col), c2 = Math.max(ref.a.col, b.col);
        // A1#: the cells A1's array spilled into last time
        const sp = ref.spill ? lastSpills.get(s)?.get(keyOf(ref.a.row, ref.a.col)) : undefined;
        if (sp) { r2 = sp.r2; c2 = sp.c2; }
        // cells filled by an array are read after its formula
        for (const [anchor, R] of lastSpills.get(s) ?? []) {
          if (R.r1 > r2 || R.r2 < r1 || R.c1 > c2 || R.c2 < c1) continue;
          const dep = byId.get(gid(si, anchor));
          if (dep === undefined || dep === i || seen.has(dep)) continue;
          seen.add(dep);
          dependents[dep].push(i);
          indeg[i]++;
        }
        readers.add(si, c1, Math.min(c2, readTo[si]), r1, r2, i);
        const cols = formulaRowsByCol.get(s);
        if (!cols) continue;
        const add = (dep: number | undefined) => {
          if (dep === undefined || seen.has(dep)) return;
          seen.add(dep);
          dependents[dep].push(i);
          indeg[i]++;
        };
        for (const [col, rows] of cols) {
          if (col < c1 || col > c2) continue;
          // the formula rows of this column inside the block: rows[lo] up to rows[hi - 1]
          let lo = 0, hi = rows.length;
          while (lo < hi) { const mid = (lo + hi) >> 1; if (rows[mid] < r1) lo = mid + 1; else hi = mid; }
          let end = lo, top = rows.length;
          while (end < top) { const mid = (end + top) >> 1; if (rows[mid] <= r2) end = mid + 1; else top = mid; }
          if (end - lo <= LINK_MIN) {
            for (let j = lo; j < end; j++) add(byId.get(gid(si, keyOf(rows[j], col))));
            continue;
          }
          // many: through the stand-ins for the runs of the column that lie wholly inside the block
          const cover = (a: number, b: number) => {
            if (end <= a || b <= lo) return;
            if (lo <= a && b <= end) { add(linkNode(s, si, col, rows, a, b)); return; }
            if (b - a <= LINK_LEAF) { for (let j = Math.max(a, lo); j < Math.min(b, end); j++) add(byId.get(gid(si, keyOf(rows[j], col)))); return; }
            const m = (a + b) >> 1;
            cover(a, m);
            cover(m, b);
          };
          cover(0, rows.length);
        }
      }
    });
    // 3. work them out in that order; those left over are in a loop
    const queue: number[] = [];
    indeg.forEach((d, i) => { if (!d) queue.push(i); });
    const done = new Array<boolean>(nodes.length).fill(false);
    for (let qi = 0; qi < queue.length; qi++) {
      const i = queue[qi];
      this.evaluateNode(nodes[i]);
      done[i] = true;
      for (const j of dependents[i]) if (--indeg[j] === 0) queue.push(j);
    }
    this.refused = 0;
    this.searched = 0;
    if (queue.length < nodes.length) {
      for (let i = 0; i < nodes.length; i++) if (!done[i] && !nodes[i].link) nodes[i].s.values.set(nodes[i].key, ERR.circ());
    }
    const volatile: number[] = [], dynamic: number[] = [];
    const volatileNames = this.namesCalling(VOLATILE), dynamicNames = this.namesCalling(DYNAMIC_REF);
    nodes.forEach((n, i) => {
      const sized = this.sizedSums.has(n);
      if (!done[i] || !(sized || VOLATILE.test(n.text) || usesName(n.text, volatileNames))) return;
      volatile.push(i);
      if (sized || DYNAMIC_REF.test(n.text) || usesName(n.text, dynamicNames)) dynamic.push(i);
    });
    this.newSizedSums = false;
    const rank: number[] = [];
    queue.forEach((i, k) => { rank[i] = k; });
    this.graph = {
      sheets: [...this.sheets], nodes, dependents, readers, loop: done.map((x) => !x), order: queue, rank, volatile, dynamic,
      bounds: this.sheets.map((s, i) => ({ lastRow: s.lastRow, lastCol: readTo[i], lastData: s.lastDataRow })),
    };
    this.settleVolatile(this.graph);
  }

  /**
   * A formula worked out again came out differently: the molecules (DUPLICATE) kept for blocks
   * holding its cell, or the cells it spills into now or did before (`spilledBefore`), may be the
   * old ones. (Running totals are only kept for columns without formulas or arrays, and an array
   * forgets them when it spills, so they stay.)
   */
  private forgetChangedIdentities(n: Graph['nodes'][number], spilledBefore: Range | undefined): void {
    this.forgetIdentities(n.s, { r1: rowOf(n.key), c1: colOf(n.key), r2: rowOf(n.key), c2: colOf(n.key) });
    this.forgetIdentities(n.s, spilledBefore);
    this.forgetIdentities(n.s, n.s.spills.get(n.key));
  }

  /** Work out these formulas once more: whether any of them came out differently (its value, chemistry failure or spill). */
  private reworkChanged(g: Graph, ids: number[]): boolean {
    let changed = false;
    for (const i of ids) {
      const n = g.nodes[i];
      const before = n.s.values.get(n.key), beforeFailure = n.s.chemistryFailures.get(n.key), spillBefore = spilledValues(n.s, n.key);
      const spilledBefore = n.s.spills.get(n.key);
      this.evaluateNode(n);
      if (sameShown(before, n.s.values.get(n.key)) && beforeFailure === n.s.chemistryFailures.get(n.key) && sameSpill(spillBefore, spilledValues(n.s, n.key))) continue;
      changed = true;
      // (settleVolatile then finds this one unchanged, so it forgets the kept molecules here)
      this.forgetChangedIdentities(n, spilledBefore);
    }
    return changed;
  }

  /** The formula being worked out in its cell (evaluateNode). */
  private evaluating: FormulaNode | null = null;
  /**
   * Formulas whose SUMIF or AVERAGEIF read a sum range that their text doesn't name: sized to a tested range
   * that was itself worked out, SUMIF(INDEX(A1:C3,0,1),1,B1) or a LAMBDA's. They are kept up to date as INDIRECT's are.
   */
  private sizedSums = new Set<FormulaNode>();
  /** Has one been found since the graph's lists were made? */
  private newSizedSums = false;

  /** Does a formula's text, or a name it uses, name all of a block of cells? */
  private namesInText(n: FormulaNode, s: Sheet, r: Range): boolean {
    return this.refsAt(n.text, n.s, rowOf(n.key), colOf(n.key)).some((ref) => {
      if (ref.broken || ref.spill || (ref.sheet !== undefined ? this.sheetNamed(ref.sheet) : n.s) !== s) return false;
      const R = refRange(ref);
      return R.r1 <= r.r1 && R.r2 >= r.r2 && R.c1 <= r.c1 && R.c2 >= r.c2;
    });
  }

  /** Put the formulas newly found in sizedSums among the graph's that read cells their text doesn't name. */
  private takeSizedSums(g: Graph): void {
    if (!this.newSizedSums) return;
    this.newSizedSums = false;
    const volatile = new Set(g.volatile), dynamic = new Set(g.dynamic);
    g.nodes.forEach((n, i) => {
      if (!this.sizedSums.has(n)) return;
      if (!volatile.has(i)) g.volatile.push(i);
      if (!dynamic.has(i)) g.dynamic.push(i);
    });
    this.plans.delete(g);
    // (a data table may read such a sum)
    this.tableOrders.delete(g);
  }

  /** The references INDIRECT and OFFSET make while a formula is worked out, when settleVolatile asks for them. */
  private madeRefs: { s: Sheet; r: Range }[] | null = null;

  /**
   * These formulas with each after those it reads, by its text and by what its INDIRECT and OFFSET
   * pointed at (`made`); the ones reading each other in a ring last, as they were (`ring`: those, and any reading its own cell). Null when there are too many links to follow.
   */
  private orderByMade(g: Graph, work: number[], made: Map<number, { s: Sheet; r: Range }[]>): { order: number[]; ring: Set<number>; readers: ReadonlyMap<number, readonly number[]> } | null {
    const place = new Map(work.map((i, at) => [i, at]));
    const bySheet = new Map<Sheet, { at: Map<number, number>; all: { i: number; row: number; col: number; spill?: Range }[] }>();
    for (const i of work) {
      const n = g.nodes[i];
      if (n.link) continue;
      let of = bySheet.get(n.s);
      if (!of) bySheet.set(n.s, (of = { at: new Map(), all: [] }));
      of.at.set(n.key, i);
      of.all.push({ i, row: rowOf(n.key), col: colOf(n.key), spill: n.s.spills.get(n.key) });
    }
    const arrays = new Map([...bySheet].map(([s, of]) => [s, of.all.filter((x) => x.spill)]));
    const ring = new Set<number>();
    const readers = new Map<number, number[]>(), waits = new Uint32Array(work.length);
    let links = 0;
    const link = (from: number, to: number) => {
      if (from === to) { ring.add(from); return; }
      links++;
      waits[place.get(to)!]++;
      const l = readers.get(from);
      if (l) l.push(to); else readers.set(from, [to]);
    };
    for (const i of work) for (const j of g.dependents[i]) if (place.has(j)) link(i, j);
    for (const [i, refs] of made) {
      if (!place.has(i)) continue;
      for (const { s, r } of refs) {
        const of = bySheet.get(s);
        if (!of) continue;
        const cells = (r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1);
        if (cells <= of.all.length) {
          links += cells;
          for (let row = r.r1; row <= r.r2; row++) for (let col = r.c1; col <= r.c2; col++) { const from = of.at.get(keyOf(row, col)); if (from !== undefined) link(from, i); }
        } else {
          links += of.all.length;
          for (const x of of.all) if (inRange(r, x.row, x.col)) link(x.i, i);
        }
        for (const x of arrays.get(s)!) if (rangesOverlap(x.spill!, r)) link(x.i, i);
        if (links > MADE_LINKS) return null;
      }
    }
    const out = work.filter((_, at) => !waits[at]);
    for (let k = 0; k < out.length; k++) for (const j of readers.get(out[k]) ?? []) if (!--waits[place.get(j)!]) out.push(j); // bounded: each formula goes in once
    if (out.length < work.length) {
      const done = new Set(out), left = work.filter((i) => !done.has(i));
      pushAll(out, left);
      // (of those left, not the ones that only read a ring: taken off from the last reader back)
      const inside = new Set(left), into = new Map<number, number[]>(), reads = new Map<number, number>();
      for (const i of left) for (const j of readers.get(i) ?? []) { const l = into.get(j); if (l) l.push(i); else into.set(j, [i]); reads.set(i, (reads.get(i) ?? 0) + 1); }
      const ends = left.filter((i) => !reads.get(i));
      while (ends.length) { // bounded: each formula is taken off once
        const j = ends.pop()!;
        inside.delete(j);
        for (const i of into.get(j) ?? []) { const n = reads.get(i)! - 1; reads.set(i, n); if (!n) ends.push(i); }
      }
      for (const i of inside) ring.add(i);
    }
    return { order: out, ring, readers };
  }

  /**
   * Of formulas that no longer change, the ones that stand on their own result: with another value put in each cell of a ring
   * they do not come back to what they show. (One that only passes by itself, in the part of an IF not used or as ROW(INDIRECT("A1")), does.)
   * And the ones that read their own cell's value and make nothing of it, =0*INDIRECT("A1") or =LEN(INDIRECT("A1")).
   */
  private ownReaders(g: Graph, work: number[], made: Map<number, { s: Sheet; r: Range }[]>): number[] {
    if (![...made.values()].some((refs) => refs.length)) return [];
    const found = this.orderByMade(g, work, made), ring = found ? found.order.filter((i) => found.ring.has(i)) : [];
    const now = this.namesCalling(/\bNOW\s*\(/i);
    // (formulas that have nothing to do with each other are rings of their own, however many there are)
    if (found && ring.length > OWN_RING) return ring.length > MOST_OWN ? [] : ringsApart(ring, found.readers).flatMap((r) => this.ownOfRing(g, r, now));
    return this.ownOfRing(g, ring, now);
  }

  /** While values are tried in a ring's cells (ownOfRing): how many cells the arrays made so far have. They are not put in the sheet, which takes far longer than making them. */
  private trying: number | null = null;
  /** How many cells such arrays have had in one calculation. */
  private triedCells = 0;

  /** ownReaders, of the formulas of one ring (in the order they are worked out). */
  private ownOfRing(g: Graph, ring: number[], now: ReadonlySet<string>): number[] {
    if (!ring.length || ring.length > OWN_RING || ring.some((i) => g.nodes[i].link || /\bNOW\s*\(/i.test(g.nodes[i].text) || usesName(g.nodes[i].text, now) || g.nodes[i].s.spills.has(g.nodes[i].key))) return [];
    const readers = this.ringReaders(g, ring);
    // (nothing is left to try where each is known to read its own; and arrays of millions of cells tried for formula after formula would keep the sheet busy for minutes)
    const room = MOST_TRIED - this.triedCells;
    if (room <= 0 || ring.every((i) => readers.has(i))) return ring.filter((i) => readers.has(i));
    // (the cells in use, which a value put in below can spill past)
    const used = this.sheets.map((s) => ({ s, lastRow: s.lastRow, lastCol: s.lastCol, lastDataRow: s.lastDataRow }));
    const was = ring.map((i) => { const n = g.nodes[i]; return n.s.values.get(n.key); });
    const about = ring.map((i) => { const { s, key } = g.nodes[i]; return { wanted: s.spillWanted.get(key), one: s.oneCellArrays.has(key), failure: s.chemistryFailures.get(key) }; });
    // (a number so large that one more is the same is doubled)
    const another = (v: number) => (v + 1 === v ? v * 2 : v + 1);
    const put = (i: number, v: Value | undefined) => { const n = g.nodes[i]; if (v === undefined) n.s.values.delete(n.key); else n.s.values.set(n.key, v); this.forgetChangedIdentities(n, undefined); };
    ring.forEach((i, k) => put(i, typeof was[k] === 'number' ? another(was[k] as number) : 1));
    let off = ring;
    this.trying = 0;
    try {
      for (let pass = 0; pass < ring.length && off.length && this.trying <= room; pass++) {
        for (const i of ring) if (this.trying <= room) { this.madeRefs = []; this.evaluateNode(g.nodes[i]); }
        off = ring.filter((i, k) => !sameShown(was[k], g.nodes[i].s.values.get(g.nodes[i].key)));
      }
    } finally { this.triedCells += this.trying; this.trying = null; }
    // (none of them spilled before: what one spilled from the values put in goes)
    ring.forEach((i, k) => {
      const { s, key } = g.nodes[i], { wanted, one, failure } = about[k];
      this.unspill(s, key);
      put(i, was[k]);
      if (wanted) s.spillWanted.set(key, wanted);
      if (one) s.oneCellArrays.add(key);
      if (failure) s.chemistryFailures.set(key, failure); else s.chemistryFailures.delete(key);
    });
    for (const { s, ...was } of used) Object.assign(s, was);
    return ring.filter((i) => readers.has(i) || off.includes(i));
  }

  /** Of a ring of formulas that no longer change, the ones that read their own cell's value, themselves or through others of the ring. */
  private ringReaders(g: Graph, ring: number[]): Set<number> {
    const reads = new Map<number, number[]>(), names = this.namesCalling(PLACE_ONLY), choosing = this.namesCalling(/\bCHOOSE\s*\(/i);
    // (only the ring's own cells are noted: a block read can be millions)
    const of = new Map<Sheet, Set<number>>();
    for (const i of ring) { const { s, key } = g.nodes[i], at = of.get(s); if (at) at.add(key); else of.set(s, new Set([key])); }
    for (const i of ring) {
      // (ROWS asks only how large a block is, INDEX and a lookup take one cell of it, DROP and TAKE some, SUBTOTAL leaves its own kind out and LET may not use it: whether these are circular is for the value to say)
      if (placeOnly(g.nodes[i].text) || usesName(g.nodes[i].text, names) || usesName(g.nodes[i].text, choosing)) continue;
      const seen = new Map<Sheet, Set<number>>();
      this.cellsRead = { of, seen };
      this.madeRefs = [];
      try {
        this.evaluateNode(g.nodes[i]);
        reads.set(i, ring.filter((j) => seen.get(g.nodes[j].s)?.has(g.nodes[j].key)));
      } finally { this.cellsRead = null; }
    }
    return new Set(ring.filter((i) => {
      const to = [...(reads.get(i) ?? [])], been = new Set(to);
      for (let k = 0; k < to.length && !been.has(i); k++) for (const j of reads.get(to[k]) ?? []) if (!been.has(j)) { been.add(j); to.push(j); } // bounded: each formula of the ring goes in once
      return been.has(i);
    }));
  }

  /**
   * INDIRECT and OFFSET read cells their formula's text doesn't name, so they may have been
   * worked out before those cells were. Work them out again, with the formulas that read them, each
   * after the cells it turned out to read, until nothing changes.
   */
  private settleVolatile(g: Graph, roots = g.volatile, held?: Set<string>): void {
    this.takeSizedSums(g);
    if (!roots.length) return;
    // those formulas and the ones that read them, in order
    const withReaders = (from: number[]): number[] => {
      const todo = new Set<number>();
      const stack = [...from];
      while (stack.length) {
        const i = stack.pop()!;
        // (`held`: cells a trial puts values in, which keep them even when they hold formulas)
        if (todo.has(i) || g.loop[i] || held?.has(`${g.nodes[i].s.uid}|${g.nodes[i].key}`)) continue;
        todo.add(i);
        for (const j of g.dependents[i]) if (!todo.has(j)) stack.push(j);
      }
      return [...todo].sort((a, b) => g.rank[a] - g.rank[b]);
    };
    const list = withReaders(roots);
    /** The cells each formula's INDIRECT and OFFSET pointed at when it was last worked out. */
    const made = new Map<number, { s: Sheet; r: Range }[]>();
    let work = list, left = CHAIN_WORK, ordered = false;
    // (a ring of formulas each reading the next that settles in as many passes as it has formulas is none; one that
    // goes on changing uses its own result, and shows it)
    let ring = new Set<number>(), turns = 0;
    const circular = new Set<number>();
    // (a few times over: a cell found circular can let another read its own result)
    let tests = 5;
    this.triedCells = 0;
    const keptRefs = this.madeRefs;
    // bounded: VOLATILE_PASSES, then until CHAIN_WORK formulas have been worked out
    for (let pass = 0; pass <= VOLATILE_PASSES + CHAIN_WORK; pass++) {
      let changed = false, moved = false;
      const restless: number[] = [];
      for (const i of work) {
        if (circular.has(i)) continue;
        const n = g.nodes[i];
        const before = n.s.values.get(n.key);
        const beforeFailure = n.s.chemistryFailures.get(n.key);
        const spillBefore = spilledValues(n.s, n.key);
        const spilledBefore = n.s.spills.get(n.key);
        this.madeRefs = [];
        this.evaluateNode(n);
        const had = made.get(i) ?? [], refs = this.madeRefs;
        if (had.length || refs.length) made.set(i, refs);
        if (had.length !== refs.length || refs.some((x, k) => x.s !== had[k].s || !sameRange(x.r, had[k].r)) || spillText(spilledBefore) !== spillText(n.s.spills.get(n.key))) moved = true;
        const after = n.s.values.get(n.key);
        // an array whose own cell is the same can still have changed in the cells it spills into
        if (sameShown(before, after) && beforeFailure === n.s.chemistryFailures.get(n.key)
          && sameSpill(spillBefore, spilledValues(n.s, n.key))) continue;
        changed = true;
        if (ring.has(i)) restless.push(i);
        this.forgetChangedIdentities(n, spilledBefore);
      }
      turns = moved || !restless.length ? 0 : turns + 1;
      if (turns > ring.size) {
        for (const i of restless) { const n = g.nodes[i]; circular.add(i); this.unspill(n.s, n.key); n.s.values.set(n.key, ERR.circ()); }
        turns = 0;
        continue;
      }
      // done when nothing changed, or when each was worked out after the cells it turned out to read
      if (!changed || (ordered && !moved && !restless.length)) {
        // (a formula that reads its own result through INDIRECT and shows a value that agrees with itself, 0 say, never changes)
        const own = tests-- > 0 ? this.ownReaders(g, work.filter((i) => !circular.has(i)), made) : [];
        if (!own.length) break;
        for (const i of own) { const n = g.nodes[i]; circular.add(i); this.unspill(n.s, n.key); n.s.values.set(n.key, ERR.circ()); }
        continue;
      }
      if (pass >= VOLATILE_PASSES && (g.restless || (left -= work.length) < 0)) { g.restless = true; break; }
      // again, in the order the cells read say (only the INDIRECT and OFFSET formulas and their
      // readers now: a NOW elsewhere changes at every pass)
      if (!pass) { const dynamic = new Set(g.dynamic); work = withReaders(roots.filter((i) => dynamic.has(i))); }
      const next = this.orderByMade(g, work, made);
      ordered = !!next;
      work = next?.order ?? work;
      ring = next?.ring ?? ring;
    }
    this.madeRefs = keptRefs;
    for (const i of list) g.nodes[i].s.valuesGen++;
  }

  /**
   * Work out the values again after a change. When the change only typed or cleared plain
   * values (no formulas, structures or property columns) inside the area in use, only the
   * formulas that read them, and those that read those, are worked out again; anything else
   * works out the whole workbook, as recalc does.
   */
  /** Does any formula use SUBTOTAL or AGGREGATE, itself or through a name (which leave out hidden rows)? */
  private usesSubtotal(): boolean {
    const named = this.namesCalling(SUBTOTALS);
    for (const s of this.sheets) for (const f of s.formulas.values()) if (SUBTOTALS.test(f) || usesName(f, named)) return true;
    return false;
  }

  private recalcAfter(changes: Change[], now: 'before' | 'after' = 'after'): void {
    if (!this.recalcChanged(changes, now)) this.recalc();
    // (a cell's look alone changes no data table's results)
    else if (changes.some((c) => c.field === 'cells' && !sameContent(c.before as Cell | undefined, c.after as Cell | undefined))) {
      this.workOutDataTables();
      if (this.spillsMoved) this.recalc();
    }
  }

  /** `now`: which side of each change is in place (undo puts back 'before'). */
  private recalcChanged(changes: Change[], now: 'before' | 'after'): boolean {
    resetLambdaCalls();
    const g = this.graph;
    if (!g || g.sheets.length !== this.sheets.length || g.sheets.some((s, i) => s !== this.sheets[i])) return false;
    const typed: { s: Sheet; si: number; key: number; cell: Cell | undefined }[] = [];
    this.spillsMoved = false;
    this.searched = 0;
    this.refused = 0;
    // worked out once (a filter changes thousands of hidden rows at a time)
    let subtotals: boolean | undefined;
    for (const c of changes) {
      if (c.field !== 'cells') {
        // formatting, sizes, hidden rows, rules and charts change no value (but SUBTOTAL leaves out hidden rows)
        // (and rows hidden by hand, once a filter is put on or taken off their list, or a table there changes, count as filtered out or don't)
        if ((c.field === 'hiddenRows' || c.field === 'filter' || c.field === 'tables') && (subtotals ??= this.usesSubtotal())) return false;
        // a merged block stops an array spilling across it (and unmerging lets it spill again)
        if (c.field === 'merges' && c.sheet && (c.sheet.spills.size || c.sheet.spillWanted.size)) return false;
        if ((c.sheet || c.field === 'theme' || c.field === 'customViews' || c.field === 'queries') && NO_VALUES.has(c.field)) continue;
        return false;
      }
      const before = c[now === 'after' ? 'before' : 'after'] as Cell | undefined, after = c[now] as Cell | undefined;
      if (sameContent(before, after)) continue;
      if (before?.compound !== after?.compound) return false;
      if (before?.structure || after?.structure || isFormulaText(before?.input) || isFormulaText(after?.input)) return false;
      const s = c.sheet!, si = this.sheets.indexOf(s);
      if (si < 0) return false;
      const r = rowOf(c.key), col = colOf(c.key), b = g.bounds[si];
      // (a row under a filtered list filled or blank now: the list may end further down or up, and SUBTOTAL leaves out its hidden rows)
      if (s.filter && r > s.filter.range.r2 && col >= s.filter.range.c1 && col <= s.filter.range.c2 && !before?.input !== !after?.input && (subtotals ??= this.usesSubtotal())) return false;
      // typing where an array spills (or would) changes where it can
      if (s.spillOwner.has(c.key) || [...s.spillWanted.values()].some((R) => inRange(R, r, col))) return false;
      // a value typed into a property column takes the place of its formula
      const def = s.colDefs.get(col);
      if (def && r >= def.firstRow) return false;
      // the area in use (how far property columns and whole-column references reach) must stay as it was
      if (after?.input ? r > b.lastRow || col > b.lastCol || r > b.lastData : r >= b.lastRow || col >= b.lastCol || r >= b.lastData) return false;
      typed.push({ s, si, key: c.key, cell: after });
    }
    if (!typed.length) return true;
    // the formulas that read the changed cells
    const start = new Set<number>();
    for (const t of typed) {
      const r = rowOf(t.key);
      g.readers.into(t.si * READER_COLS + colOf(t.key), r, r, (i) => start.add(i));
    }
    // formulas using INDIRECT or OFFSET might read any cell
    this.takeSizedSums(g);
    for (const i of g.volatile) start.add(i);
    // and those that read those, and so on
    const todo = new Set<number>();
    const stack = [...start];
    while (stack.length) {
      const i = stack.pop()!;
      if (todo.has(i) || g.loop[i]) continue;
      todo.add(i);
      for (const j of g.dependents[i]) if (!todo.has(j)) stack.push(j);
    }
    if (todo.size > g.nodes.length / 2) return false;
    this.forgetAllIdentities();
    this.forgetRunningSums();
    this.blocks.clear();
    for (const t of typed) {
      // (something typed or cleared among a table's kept results: they are put in again)
      const kept = this.keptIn.get(t.s.values);
      if (kept && [...kept].some((x) => inRange(x.ref, rowOf(t.key), colOf(t.key)))) this.keptIn.delete(t.s.values);
      if (t.cell?.input) t.s.values.set(t.key, this.literal(t.cell));
      else t.s.values.delete(t.key);
    }
    // in order: each formula after those it reads (a loop stays an error, as in a full recalculation)
    const indeg = new Map<number, number>();
    for (const i of todo) indeg.set(i, 0);
    for (const i of todo) for (const j of g.dependents[i]) if (todo.has(j)) indeg.set(j, indeg.get(j)! + 1);
    const queue = [...todo].filter((i) => !indeg.get(i));
    let worked = 0;
    for (let qi = 0; qi < queue.length; qi++) {
      const i = queue[qi];
      this.evaluateNode(g.nodes[i]);
      worked++;
      for (const j of g.dependents[i]) if (todo.has(j)) { const d = indeg.get(j)! - 1; indeg.set(j, d); if (!d) queue.push(j); }
    }
    if (worked < todo.size) for (const i of todo) if (indeg.get(i) && !g.nodes[i].link) g.nodes[i].s.values.set(g.nodes[i].key, ERR.circ());
    for (const s of new Set(typed.map((t) => t.s))) s.valuesGen++;
    for (const i of todo) g.nodes[i].s.valuesGen++;
    // a conditional format's formula may read another sheet (=Sheet1!$A$1>5): its looks are worked out again
    // (only rules that can: ones naming a sheet, or any when the workbook has defined names)
    for (const s of this.sheets) if (s.condFormats.length && (this.names.length || s.condFormats.some((cf) => JSON.stringify(cf.rule).includes('!')))) s.valuesGen++;
    this.settleVolatile(g);
    // an array now a different size: what reads the cells around it needs the full order again
    return !this.spillsMoved;
  }

  // ---------------------------------------------------------------- trying values (What-If Analysis)

  /**
   * What cells would show if some cells held other values, without changing anything: the values
   * are put in for the moment, the formulas that read them (and those that read those) worked
   * out again, `read` called, and every value put back as it was. Goal Seek, data tables and
   * Solver try values this way. Nothing is recorded and nothing is unsaved.
   */
  whatIf<T>(inputs: { s: Sheet; key: number; value: Value }[], read: () => T): T {
    const g0 = this.graph;
    if (!g0 || g0.sheets.length !== this.sheets.length || g0.sheets.some((s, i) => s !== this.sheets[i])) this.recalc();
    const g = this.graph!;
    let plan = this.trialPlan(g, inputs);
    const sheets = new Set<Sheet>();
    // (each trial has the whole of what may be searched and refused, and leaves none of it used)
    const { spilled, refused, searched } = this;
    const undo: (() => void)[] = [() => { this.spilled = spilled; this.refused = refused; this.searched = searched; }];
    this.refused = this.searched = 0;
    const keep = (s: Sheet) => {
      if (sheets.has(s)) return;
      sheets.add(s);
      undo.push(journal(s.values));
      undo.push(journal(s.chemistryFailures));
      undo.push(journal(s.spillOwner));
      const spills = new Map(s.spills), wanted = new Map(s.spillWanted), single = new Set(s.oneCellArrays), { lastRow, lastCol } = s;
      undo.push(() => { s.spills = spills; s.spillWanted = wanted; s.oneCellArrays = single; s.lastRow = lastRow; s.lastCol = lastCol; });
    };
    for (const i of inputs) keep(i.s);
    for (const i of plan) keep(g.nodes[i].s);
    const moved = this.spillsMoved;
    const movesBefore = this.spillMoves;
    this.forgetAllIdentities();
    this.forgetRunningSums();
    undo.push(this.blocks.trial(inputs.map((i) => ({ s: i.s, row: rowOf(i.key), col: colOf(i.key) }))));
    try {
      for (const i of inputs) {
        i.s.chemistryFailures.delete(i.key);
        if (i.value === null) i.s.values.delete(i.key);
        else {
          i.s.values.set(i.key, i.value);
          // (ranges are read as far as the cells in use: an empty cell past them is in use while a value is tried in it)
          i.s.lastRow = Math.max(i.s.lastRow, rowOf(i.key));
          i.s.lastCol = Math.max(i.s.lastCol, colOf(i.key));
        }
      }
      // An array that spills into more or fewer cells in the trial changes cells the plan, made from
      // where arrays spilled before, doesn't know about: the formulas that read those cells (worked
      // out before the array, or not in the plan) are worked out again, with those that read them.
      // INDIRECT and OFFSET in the trial read cells their text doesn't name, which may have been
      // worked out after them: they are worked out again until nothing changes, as in a recalc
      // (the plan holds them and every formula that reads them, so nothing outside it changes),
      // before the spills are looked at, since one can grow when they are
      const held = new Set(inputs.map((i) => `${i.s.uid}|${i.key}`));
      const seen = new Set<string>();
      const passes = spillPasses(this.arrayCount());
      for (let pass = 0; pass < passes; pass++) {
        this.spillMoves = [];
        for (const i of plan) this.evaluateNode(g.nodes[i]);
        this.takeSizedSums(g);
        if (g.dynamic.length) {
          const inPlan = new Set(plan);
          const dynamic = g.dynamic.filter((i) => inPlan.has(i));
          // (only when one of them comes out differently worked out again: a trial runs many times)
          if (dynamic.length && this.reworkChanged(g, dynamic)) this.settleVolatile(g, dynamic, held);
        }
        const moves = this.spillMoves;
        if (!moves.length || pass === passes - 1) break;
        const shape = this.spillSignature();
        if (seen.has(shape)) break;
        seen.add(shape);
        plan = this.widenTrialPlan(g, plan, moves, inputs);
        for (const i of plan) keep(g.nodes[i].s);
      }
      this.spillMoves = movesBefore;
      return read();
    } finally {
      this.spillMoves = movesBefore;
      for (let i = undo.length - 1; i >= 0; i--) undo[i]();
      this.spillsMoved = moved;
      this.forgetAllIdentities();
      this.forgetRunningSums();
    }
  }

  /** The formulas to work out again, in order, when values are tried in some cells. */
  private trialPlan(g: Graph, inputs: { s: Sheet; key: number }[]): number[] {
    this.takeSizedSums(g);
    const id = inputs.map((i) => `${g.sheets.indexOf(i.s)}:${i.key}`).join(',');
    let plans = this.plans.get(g);
    if (!plans) this.plans.set(g, (plans = new Map()));
    const had = plans.get(id);
    if (had) return had;
    const start = new Set<number>(g.dynamic);
    let all = false;
    for (const inp of inputs) {
      const si = g.sheets.indexOf(inp.s);
      const col = colOf(inp.key), r = rowOf(inp.key);
      // the index of readers covers the columns in use; anything further out could be read by any formula
      if (si < 0 || col > g.bounds[si].lastCol) { all = true; break; }
      g.readers.into(si * READER_COLS + col, r, r, (i) => start.add(i));
    }
    const inputKeys = new Set(inputs.map((i) => `${i.s.uid}|${i.key}`));
    const todo = new Set<number>();
    if (all) g.order.forEach((i) => todo.add(i));
    const stack = [...start];
    while (stack.length) {
      const i = stack.pop()!;
      if (todo.has(i) || g.loop[i]) continue;
      todo.add(i);
      for (const j of g.dependents[i]) if (!todo.has(j)) stack.push(j);
    }
    // the cells being tried keep the values put in them, even when they hold formulas
    const plan = [...todo].filter((i) => !inputKeys.has(`${g.nodes[i].s.uid}|${g.nodes[i].key}`))
      .sort((a, b) => g.rank[a] - g.rank[b]);
    if (plans.size > 200) plans.clear();
    plans.set(id, plan);
    return plan;
  }

  private plans = new WeakMap<Graph, Map<string, number[]>>();

  /** A trial's plan with the formulas that read the cells arrays spilled into or out of, the arrays waiting for room, which one may have given up, and those that read those. */
  private widenTrialPlan(g: Graph, plan: number[], moves: { s: Sheet; ranges: (Range | undefined)[] }[], inputs: { s: Sheet; key: number }[]): number[] {
    const todo = new Set<number>(plan);
    const start: number[] = [];
    let all = false;
    for (const { s, ranges } of moves) {
      const si = g.sheets.indexOf(s);
      for (const R of ranges) {
        if (!R) continue;
        if (si < 0 || R.c2 > g.bounds[si].lastCol) { all = true; break; }
        for (let col = R.c1; col <= R.c2; col++) g.readers.into(si * READER_COLS + col, R.r1, R.r2, (i) => start.push(i));
      }
      if (all) break;
    }
    if (all) pushAll(start, g.order);
    else if (this.sheets.some((s) => s.spillWanted.size)) g.nodes.forEach((n, i) => { if (n.s.spillWanted.has(n.key)) start.push(i); });
    const stack = start.filter((i) => !todo.has(i));
    // (the readers already in the plan are worked out again in the next pass anyway)
    while (stack.length) {
      const i = stack.pop()!;
      if (todo.has(i) || g.loop[i]) continue;
      todo.add(i);
      for (const j of g.dependents[i]) if (!todo.has(j)) stack.push(j);
    }
    const inputKeys = new Set(inputs.map((i) => `${i.s.uid}|${i.key}`));
    return [...todo].filter((i) => !inputKeys.has(`${g.nodes[i].s.uid}|${g.nodes[i].key}`))
      .sort((a, b) => g.rank[a] - g.rank[b]);
  }

  /**
   * Fill every data table's results: for each result cell, its input values tried in the input
   * cells and its formula's answer read. Each table's results are written, and the formulas that
   * read them (INDIRECT and OFFSET too) worked out again, before the next table is tried. A table
   * with a dependency on another table in the formula graph is tried after that table. Tables
   * in a cycle are each tried once per pass, in the order they were made. A table whose formula
   * uses INDIRECT or OFFSET may read results the graph can't show: while it is tried, the tables
   * whose results its formulas read are noted, and when one of those (or one it reads through the
   * graph) changes after it was tried, it is tried again, after them, with the tables that read it.
   * Tables that only read each other's results in a ring may go on changing: they are tried again
   * TABLE_RETRY_PASSES times at most, and keep the results of the last try.
   */
  private workOutDataTables(): void {
    const tables = this.sheets.flatMap((s) => s.dataTables.map((t) => ({ s, t })));
    if (!tables.length) return;
    const touched = new Set<Sheet>();
    const { order, late, reads, upstream, behind } = this.dataTableOrder(tables);
    // the tables whose results each late table's formulas read when it was last tried
    const seen: number[][] = tables.map(() => []);
    // when each table was last tried, and when its results last changed
    const triedAt = new Array<number>(tables.length).fill(-1), changedAt = new Array<number>(tables.length).fill(-1);
    let clock = 0;
    // each table's results from before it was first tried, put back when it is tried again so a
    // table that reads its own results reads the same ones each time
    const before: { s: Sheet; key: number; v: Value }[][] = [];
    const tryTable = (ti: number) => {
      const { s, t } = tables[ti];
      const again = before[ti];
      const last = again?.map((x) => x.s.values.get(x.key) ?? null);
      if (again?.length) {
        for (const x of again) x.s.values.set(x.key, x.v);
        this.forgetAllIdentities();
        this.forgetRunningSums();
        this.workOutReaders(again);
        if (this.graph) this.settleVolatile(this.graph, this.graph.dynamic);
      }
      const results: { s: Sheet; key: number; v: Value; failure?: ChemistryEngineError }[] = [];
      const input = (ref: string | undefined) => {
        if (!ref) return null;
        const R = parseRange(ref.replace(/^=/, '').replace(/\$/g, '').toUpperCase());
        return R && R.r1 === R.r2 && R.c1 === R.c2 ? keyOf(R.r1, R.c1) : -1;
      };
      const rowIn = input(t.rowInput), colIn = input(t.colInput);
      const R = t.ref;
      // (its file's results, already in its cells: at a change elsewhere there is nothing to do)
      const big = dataTableTooBig(t);
      if (big && this.keptIn.get(s.values)?.has(t)) { triedAt[ti] = clock++; return; }
      const watch = late[ti] && upstream[ti] ? { nodes: upstream[ti]!, tables, behind, read: new Set<number>() } : null;
      const watchBefore = this.tableWatch;
      this.tableWatch = watch;
      try {
        if (big) {
          // (its file's results, where its cells are now; one that was given or lost rows or columns has none that fit)
          const kept = t.kept?.h === R.r2 - R.r1 + 1 && t.kept.w === R.c2 - R.c1 + 1 ? t.kept.values : null;
          if (kept) for (const [k, v] of kept) {
            const key = keyOf(R.r1 + rowOf(k), R.c1 + colOf(k)), own = s.cells.get(key);
            if (!own?.input && !own?.structure && !own?.rich) results.push({ s, key, v });
          } else results.push({ s, key: keyOf(R.r1, R.c1), v: ERR.calc('The data table has too many results to calculate here') });
        } else for (let r = R.r1; r <= R.r2; r++) for (let c = R.c1; c <= R.c2; c++) {
          const key = keyOf(r, c);
          const own = s.cells.get(key);
          if (own?.input || own?.structure || own?.rich) continue;
          if (rowIn === -1 || colIn === -1 || (rowIn === null && colIn === null)) { results.push({ s, key, v: ERR.ref('The data table\'s input cell is missing') }); continue; }
          const dc = dataTableCell(t, r, c);
          // (a table in the first row or column, as a file can hold, has no room for its formula or values)
          if ([dc.formula, dc.rowValue, dc.colValue].some((p) => p && (p.row < 0 || p.col < 0))) {
            results.push({ s, key, v: ERR.ref('The data table has no room for its formula or the values to try') });
            continue;
          }
          const fk = keyOf(dc.formula.row, dc.formula.col);
          const inputs: { s: Sheet; key: number; value: Value }[] = [];
          if (rowIn !== null && dc.rowValue) inputs.push({ s, key: rowIn, value: s.values.get(keyOf(dc.rowValue.row, dc.rowValue.col)) ?? null });
          if (colIn !== null && dc.colValue) inputs.push({ s, key: colIn, value: s.values.get(keyOf(dc.colValue.row, dc.colValue.col)) ?? null });
          const result = this.whatIf(inputs, () => ({ v: s.values.get(fk) ?? 0, failure: s.chemistryFailureAt(fk) }));
          results.push({ s, key, ...result });
        }
      } finally {
        this.tableWatch = watchBefore;
      }
      if (watch) { watch.read.delete(ti); seen[ti] = [...watch.read]; }
      triedAt[ti] = clock++;
      if (!again) before[ti] = results.map((x) => ({ s: x.s, key: x.key, v: x.s.values.get(x.key) ?? null }));
      if (results.some((x, j) => !sameValue(last ? last[j] : x.s.values.get(x.key) ?? null, x.v))) changedAt[ti] = triedAt[ti];
      for (const x of results) {
        x.s.values.set(x.key, x.v);
        if (x.failure) x.s.chemistryFailures.set(x.key, x.failure);
        else x.s.chemistryFailures.delete(x.key);
        touched.add(x.s);
      }
      if (big) { const had = this.keptIn.get(s.values); if (had) had.add(t); else this.keptIn.set(s.values, new Set([t])); }
      if (!results.length) return;
      // (sums of ranges kept from before are of the old results)
      this.forgetAllIdentities();
      this.forgetRunningSums();
      this.workOutReaders(results);
      if (this.graph) this.settleVolatile(this.graph, this.graph.dynamic);
    };
    for (const ti of order) tryTable(ti);
    // Tables using INDIRECT or OFFSET, tried again when results they read have changed since,
    // with the tables that read theirs (the tables in reads). Each pass goes through the tables
    // after the tables they read (as last noted), so a chain is put right in one pass.
    const lateCount = late.reduce((n, x) => n + x, 0);
    if (!lateCount) { for (const s of touched) s.valuesGen++; return; }
    const position = new Int32Array(tables.length);
    order.forEach((ti, k) => { position[ti] = k; });
    const deps = (ti: number) => (late[ti] ? [...new Set([...reads[ti], ...seen[ti]])] : reads[ti])
      .filter((j) => j !== ti).sort((a, b) => position[a] - position[b]);
    const stale = (ti: number) => deps(ti).some((j) => changedAt[j] > triedAt[ti]);
    const byReads = (): number[] => {
      const out: number[] = [], state = new Uint8Array(tables.length);
      for (const root of order) {
        if (state[root]) continue;
        state[root] = 1;
        const stack = [{ ti: root, list: deps(root), k: 0 }];
        while (stack.length) {
          const f = stack[stack.length - 1];
          if (f.k < f.list.length) {
            const j = f.list[f.k++];
            if (!state[j]) { state[j] = 1; stack.push({ ti: j, list: deps(j), k: 0 }); }
            continue;
          }
          stack.pop();
          out.push(f.ti);
        }
      }
      return out;
    };
    for (let pass = 0; pass < Math.min(lateCount, TABLE_RETRY_PASSES); pass++) {
      let tried = false;
      for (const ti of byReads()) {
        if (!stale(ti)) continue;
        tryTable(ti);
        tried = true;
      }
      if (!tried) break;
    }
    for (const s of touched) s.valuesGen++;
  }

  /** The data tables too big to work out whose kept results are among a sheet's values (a full recalculation starts new ones). */
  private keptIn = new WeakMap<Map<number, Value>, Set<DataTable>>();

  /** Data table orders worked out for a formula graph, by the tables they were worked out for. */
  private tableOrders = new WeakMap<Graph, { key: string } & DataTableOrder>();

  /**
   * Order tables by the dependencies in the formula graph: a table goes after the tables whose
   * results its formula, or its values to try, read. The formula nodes stay in the graph so a
   * shared chain of formulas doesn't turn into a separate edge for every pair of tables.
   * A table whose formula uses INDIRECT or OFFSET (or reads a formula that does) may read any
   * table's results, so it goes after every table it doesn't feed (and is marked late). Tables
   * that read each other are tried in the order they were made. When there are late tables, each
   * table's reads lists the tables it reads through the graph, so it can be tried again after them.
   */
  private dataTableOrder(tables: { s: Sheet; t: DataTable }[]): DataTableOrder {
    const g = this.graph;
    const count = tables.length;
    if (count < 2 || !g) return { order: tables.map((_, i) => i), late: new Uint8Array(count), reads: tables.map(() => []), upstream: [], behind: () => [] };
    const key = tables.map(({ s, t }) => `${g.sheets.indexOf(s)}:${rangeName(t.ref)}:${t.rowInput ?? ''}:${t.colInput ?? ''}`).join('|');
    const had = this.tableOrders.get(g);
    if (had?.key === key) return had;
    const needs: number[][] = Array.from({ length: count + g.nodes.length }, () => []);
    const sheetIndex = new Map(g.sheets.map((s, i) => [s, i] as const));
    const formulaIds = new Map<Sheet, Map<number, number>>();
    g.nodes.forEach((n, i) => {
      if (n.link || g.loop[i]) return;
      let ids = formulaIds.get(n.s);
      if (!ids) formulaIds.set(n.s, (ids = new Map()));
      ids.set(n.key, count + i);
    });
    g.dependents.forEach((readers, i) => {
      if (g.loop[i]) return;
      for (const j of readers) if (!g.loop[j]) needs[count + j].push(count + i);
    });
    // formulas using INDIRECT or OFFSET, and those that read them
    const dynamic = new Uint8Array(g.nodes.length);
    for (const i of g.dynamic) dynamic[i] = 1;
    for (const i of g.order) if (dynamic[i]) for (const j of g.dependents[i]) if (!g.loop[j]) dynamic[j] = 1;
    const dynamicTable = new Uint8Array(count);
    tables.forEach(({ s, t }, i) => {
      const R = t.ref;
      const ids = formulaIds.get(s);
      // The cells the table reads: its formulas and the values it tries, along the top row and
      // down the left column (the corner holds the formula of a table with two inputs).
      const strips: Range[] = [];
      if (R.r1 > 0) strips.push({ r1: R.r1 - 1, c1: R.c1, r2: R.r1 - 1, c2: R.c2 });
      if (R.c1 > 0) strips.push({ r1: R.r1, c1: R.c1 - 1, r2: R.r2, c2: R.c1 - 1 });
      if (t.rowInput && t.colInput && R.r1 > 0 && R.c1 > 0) strips.push({ r1: R.r1 - 1, c1: R.c1 - 1, r2: R.r1 - 1, c2: R.c1 - 1 });
      for (const strip of strips) {
        if (ids) {
          for (let r = strip.r1; r <= strip.r2; r++) for (let c = strip.c1; c <= strip.c2; c++) {
            const id = ids.get(keyOf(r, c));
            if (id === undefined) continue;
            needs[i].push(id);
            if (dynamic[id - count]) dynamicTable[i] = 1;
          }
        }
        // (a value to try that is another table's result)
        tables.forEach((o, j) => { if (j !== i && o.s === s && rangesOverlap(o.t.ref, strip)) needs[i].push(j); });
      }
      // Only written references create ordering edges. Volatile formulas can also read
      // computed references, which are evaluated again after each table is filled.
      const readers = new Set<number>();
      const offset = sheetIndex.get(s)! * READER_COLS;
      for (let c = R.c1; c <= R.c2; c++) g.readers.into(offset + c, R.r1, R.r2, (reader) => { if (!g.loop[reader]) readers.add(reader); });
      for (const reader of readers) needs[count + reader].push(i);
    });

    // Group what reads in a loop (Tarjan's algorithm, without recursion), so readers outside
    // the loop wait for all of its tables.
    const groups: number[][] = [], groupOf = new Int32Array(needs.length).fill(-1), active: number[] = [];
    const index = new Int32Array(needs.length).fill(-1);
    const low = new Int32Array(needs.length);
    const onStack = new Uint8Array(needs.length);
    const walk: { node: number; next: number }[] = [];
    let nextIndex = 0;
    const visit = (node: number) => {
      index[node] = low[node] = nextIndex++;
      active.push(node);
      onStack[node] = 1;
      walk.push({ node, next: 0 });
    };
    for (let i = 0; i < count; i++) {
      if (index[i] >= 0) continue;
      visit(i);
      while (walk.length) {
        const frame = walk[walk.length - 1], node = frame.node;
        if (frame.next < needs[node].length) {
          const dep = needs[node][frame.next++];
          if (index[dep] < 0) visit(dep);
          else if (onStack[dep]) low[node] = Math.min(low[node], index[dep]);
          continue;
        }
        walk.pop();
        const parent = walk[walk.length - 1]?.node;
        if (parent !== undefined) low[parent] = Math.min(low[parent], low[node]);
        if (low[node] !== index[node]) continue;
        const group: number[] = [];
        let member: number;
        do {
          member = active.pop()!;
          onStack[member] = 0;
          groupOf[member] = groups.length;
          if (member < count) group.push(member);
        } while (member !== node);
        groups.push(group.sort((a, b) => a - b));
      }
    }

    // Then each group once the groups it reads are done: groups of formulas at once, then the
    // earliest-made group of tables, keeping tables that use INDIRECT or OFFSET for last.
    const after: number[][] = groups.map(() => []);
    const waiting = new Int32Array(groups.length);
    needs.forEach((deps, node) => {
      const to = groupOf[node];
      if (to < 0) return;
      for (const dep of deps) if (groupOf[dep] !== to) { after[groupOf[dep]].push(to); waiting[to]++; }
    });
    const late = groups.map((group) => group.some((t) => dynamicTable[t]));
    const free: number[] = [], ready: number[] = [], order: number[] = [];
    const release = (k: number) => { (groups[k].length ? ready : free).push(k); };
    groups.forEach((_, k) => { if (!waiting[k]) release(k); });
    while (free.length || ready.length) {
      let k: number;
      if (free.length) k = free.pop()!;
      else {
        let best = 0;
        for (let x = 1; x < ready.length; x++) {
          const a = ready[x], b = ready[best];
          if (late[a] !== late[b] ? !late[a] : groups[a][0] < groups[b][0]) best = x;
        }
        k = ready.splice(best, 1)[0];
        pushAll(order, groups[k]);
      }
      for (const to of after[k]) if (--waiting[to] === 0) release(to);
    }
    // the tables each table reads through the graph (only needed to try tables again after late
    // ones), and the formulas each late table reads
    const reads: number[][] = tables.map(() => []);
    const upstream: (Set<FormulaNode> | undefined)[] = [];
    if (dynamicTable.some((x) => x)) {
      const seen = new Int32Array(needs.length).fill(-1);
      for (let i = 0; i < count; i++) {
        const stack = [...needs[i]];
        const up = dynamicTable[i] ? (upstream[i] = new Set()) : undefined;
        while (stack.length) {
          const node = stack.pop()!;
          if (seen[node] === i) continue;
          seen[node] = i;
          if (node < count) reads[i].push(node);
          else up?.add(g.nodes[node - count]);
          for (const dep of needs[node]) if (seen[dep] !== i) stack.push(dep);
        }
      }
    }
    // (worked out only for the cells a watched formula reads)
    const everyTable = tables.map((_, i) => i);
    const cellIds = new Map<Sheet, Map<number, number>>();
    g.nodes.forEach((n, i) => {
      if (n.link) return;
      let ids = cellIds.get(n.s);
      if (!ids) cellIds.set(n.s, (ids = new Map()));
      ids.set(n.key, i);
    });
    const behindNode = new Map<number, readonly number[]>();
    const behind = (s: Sheet, key: number): readonly number[] => {
      const i = cellIds.get(s)?.get(key);
      if (i === undefined) return [];
      let list = behindNode.get(i);
      if (list) return list;
      if (dynamic[i] || g.loop[i]) list = everyTable;
      else {
        const found = new Set<number>(), visited = new Set<number>(), stack = [count + i];
        while (stack.length) {
          const node = stack.pop()!;
          if (visited.has(node)) continue;
          visited.add(node);
          if (node < count) found.add(node);
          for (const dep of needs[node]) if (!visited.has(dep)) stack.push(dep);
        }
        list = [...found];
      }
      behindNode.set(i, list);
      return list;
    };
    const result = { order, late: dynamicTable, reads, upstream, behind };
    this.tableOrders.set(g, { key, ...result });
    return result;
  }

  /** The formulas that read some cells, and those that read those. */
  private readersOf(cells: { s: Sheet; key: number }[]): Set<number> {
    const g = this.graph;
    const todo = new Set<number>();
    if (!g) return todo;
    const start = new Set<number>();
    for (const t of cells) {
      const si = g.sheets.indexOf(t.s);
      const r = rowOf(t.key);
      if (si >= 0) g.readers.into(si * READER_COLS + colOf(t.key), r, r, (i) => start.add(i));
    }
    const stack = [...start];
    while (stack.length) {
      const i = stack.pop()!;
      if (todo.has(i) || g.loop[i]) continue;
      todo.add(i);
      for (const j of g.dependents[i]) if (!todo.has(j)) stack.push(j);
    }
    return todo;
  }

  /** Work out again the formulas that read some cells whose values changed (and those that read those). */
  private workOutReaders(cells: { s: Sheet; key: number }[]): void {
    this.refused = 0;
    this.searched = 0;
    const g = this.graph;
    if (!g || !cells.length) return;
    const order = [...this.readersOf(cells)].sort((a, b) => g.rank[a] - g.rank[b]);
    for (const i of order) { this.evaluateNode(g.nodes[i]); g.nodes[i].s.valuesGen++; }
  }

  /** A formula written for cell `home`, worked out as the cell at (row, col) of a sheet reads it (conditional formatting's formula rules): references go round the sheet's edges, as in Excel. */
  formulaAt(s: Sheet, formula: string | Node, home: { row: number; col: number }, row: number, col: number): Value {
    // read once, then moved as a tree for each cell
    const tree = typeof formula === 'string' ? this.parse(formula.startsWith('=') ? formula : '=' + formula) : formula;
    try {
      const host = this.hostFor(s);
      host.home = { row, col };
      return tree instanceof CellError ? tree : this.withNames(() => evaluate(nameTreeAt(tree, row - home.row, col - home.col), host));
    } catch (e) {
      return formulaFailed(e);
    }
  }

  /** A formula worked out in a cell of a sheet with arrays and blocks kept whole (the Function Arguments and Name Manager previews). */
  formulaArg(s: Sheet, formula: string, row: number, col: number): Arg {
    return this.formulaArgAt(s, formula, { row, col }, row, col);
  }

  /** A formula written for cell `home`, worked out as if moved to (row, col) with arrays and blocks kept whole (list data validation). */
  formulaArgAt(s: Sheet, formula: string, home: { row: number; col: number }, row: number, col: number): Arg {
    const tree = this.parse(formula.startsWith('=') ? formula : '=' + formula);
    if (tree instanceof CellError) return tree;
    try {
      const host = this.hostFor(s);
      host.home = { row, col };
      return this.withNames(() => evaluateArg(nameTreeAt(tree, row - home.row, col - home.col), host));
    } catch (e) {
      return formulaFailed(e);
    }
  }

  /** What data validation needs to work out its limits and lists on a sheet. */
  validationHost(s: Sheet): ValidationHost {
    return {
      formulaAt: (f, home, row, col) => this.formulaAt(s, f, home, row, col),
      sheetNamed: (name) => this.sheetNamed(name),
      formulaArg: (f, home, row = home.row, col = home.col) => this.formulaArgAt(s, f, home, row, col),
      nameFormula: (name) => this.nameFor(name, s)?.formula,
    };
  }

  /** Set when working out a formula moved where its array spills. */
  private spillsMoved = false;
  /** The first chemistry failure read by the formula being worked out. */
  private chemistryRead: ChemistryEngineError | null | undefined;
  /**
   * While a data table using INDIRECT or OFFSET is tried: the formulas it reads, and the data
   * tables whose results those formulas read (noted while one of them is worked out, `watching`).
   */
  private tableWatch: {
    nodes: Set<FormulaNode>;
    tables: { s: Sheet; t: DataTable }[];
    behind: (s: Sheet, key: number) => readonly number[];
    read: Set<number>;
  } | null = null;
  private watching = false;

  /** Note which data table's results a watched formula reads. */
  private noteTableRead(s: Sheet | undefined, key: number): void {
    const w = this.tableWatch;
    if (!w || !s) return;
    const r = rowOf(key), c = colOf(key);
    w.tables.forEach(({ s: ts, t }, j) => { if (ts === s && inRange(t.ref, r, c)) w.read.add(j); });
    // (a formula outside the formulas watched, such as one INDIRECT points at, that reads results)
    for (const j of w.behind(s, key)) w.read.add(j);
  }

  private evaluateNode(n: FormulaNode): void {
    if (n.link) return;
    const tree = this.parse(n.text);
    const s = n.s;
    const host = this.hostFor(s);
    host.home = { row: rowOf(n.key), col: colOf(n.key) };
    let v: Value | CellError;
    const had = spillState(s, n.key);
    const spilled = s.spills.get(n.key);
    if (had) this.unspill(s, n.key);
    const previousChemistryRead = this.chemistryRead;
    this.chemistryRead = null;
    const wasWatching = this.watching;
    this.watching = !!this.tableWatch?.nodes.has(n);
    const evaluatingBefore = this.evaluating;
    this.evaluating = n;
    try {
      if (tree instanceof CellError) v = tree;
      else if (this.refused > MAX_REFUSED) v = ERR.spill("The chart's data would be too large");
      else if (n.def) v = this.withNames(() => evaluate(tree, host));
      else {
        const block = s.cells.get(n.key)?.array;
        // (an array formula's block is known before it is worked out)
        const size = block ? block.rows * block.cols : 1, full = size > 1 ? this.noRoom(size, MAX_ARRAY) : null;
        const a = full ?? this.withNames(() => evaluateArg(tree, host));
        if (block && size > 1) {
          // (a damaged file can give a block of billions of cells, or thousands of large ones)
          // (and one with something in its way is found out before its cells are made)
          const search = Math.min(size, s.cells.size + s.spillOwner.size + s.formulas.size) + s.merges.length + s.dataTables.length;
          const searches = !full && this.searched + search <= MAX_SEARCHED, blocked = searches ? this.blockedSpill(s, n.key, block.rows, block.cols) : null;
          if (blocked) this.searched += search;
          v = full ?? (searches ? blocked ?? this.spill(s, n.key, fillBlock(a, block.rows, block.cols), true) : TOO_MANY_FILLED());
          // (worked out again once there is room: not one too large ever to fill, or past what is searched)
          if (blocked || (full && size <= MAX_ARRAY)) s.spillWanted.set(n.key, this.blockRange(n.key, block.rows, block.cols));
        }
        else {
          if (!block && !isMulti(a) && oneOfArray(a)) s.oneCellArrays.add(n.key);
          if (this.trying !== null && isMulti(a)) this.trying += rowsOf(a).length * rowsOf(a)[0].length;
          v = isMulti(a) && !block ? (this.trying !== null ? ERR.spill() : this.spill(s, n.key, a)) : tidyValue(isBlock(a) ? rowsOf(a)[0][0] : a);
        }
      }
    } catch (e) {
      // one formula that fails outright shows an error in its cell rather than stopping every other
      v = formulaFailed(e);
    }
    this.evaluating = evaluatingBefore;
    this.watching = wasWatching;
    const failure = this.chemistryRead;
    this.chemistryRead = previousChemistryRead;
    if (failure) s.chemistryFailures.set(n.key, failure);
    else if (s.chemistryFailures.size) s.chemistryFailures.delete(n.key);
    if (spillState(s, n.key) !== had) {
      this.spillsMoved = true;
      // a DUPLICATE worked out earlier may have kept the molecules of cells the array now covers or left
      const now = s.spills.get(n.key);
      this.forgetIdentities(s, spilled);
      this.forgetIdentities(s, now);
      this.spillMoves?.push({ s, ranges: [spilled, now] });
    }
    s.values.set(n.key, v === null ? 0 : v);
  }

  /** Take an array's values out of the cells it spilled into. */
  private unspill(s: Sheet, key: number): void {
    this.forgetRunningSums();
    const R = s.spills.get(key);
    if (R) {
      this.spilled -= (R.r2 - R.r1 + 1) * (R.c2 - R.c1 + 1);
      for (let r = R.r1; r <= R.r2; r++) for (let c = R.c1; c <= R.c2; c++) {
        const k = keyOf(r, c);
        if (k === key || s.spillOwner.get(k) !== key) continue;
        s.spillOwner.delete(k);
        s.values.delete(k);
      }
    }
    s.spills.delete(key);
    s.spillWanted.delete(key);
    s.oneCellArrays.delete(key);
  }

  /** The cells an array of this size fills from its formula's cell, up to the sheet's edge. */
  private blockRange(key: number, rows: number, cols: number): Range {
    const r1 = rowOf(key), c1 = colOf(key);
    return { r1, c1, r2: Math.min(r1 + rows - 1, MAX_ROWS - 1), c2: Math.min(c1 + cols - 1, MAX_COLS - 1) };
  }

  /** The error of an array of this many cells that there is no room for beside the others, or null. `most`: how many all may fill together (fewer for one of a fixed block, whose size a file gives with no cell in it). */
  private noRoom(cells: number, most = MAX_SPILL): CellError | null {
    if (this.forChart && this.spilled + cells > MAX_CHART_SPILL) { this.refused += cells; return ERR.spill("The chart's data would be too large"); }
    return this.spilled + cells > most ? ERR.spill('The arrays of this workbook would fill too many cells for the memory') : null;
  }

  /** Why an array of h × w cells can't spill from this cell, #SPILL! (the cells it wants are kept); null when nothing is in its way. */
  private blockedSpill(s: Sheet, key: number, h: number, w: number): CellError | null {
    const r0 = rowOf(key), c0 = colOf(key);
    const R = this.blockRange(key, h, w);
    if (r0 + h > MAX_ROWS || c0 + w > MAX_COLS) {
      s.spillWanted.set(key, R);
      return ERR.spill('The array runs off the edge of the sheet');
    }
    const inTheWay = (k: number): boolean => {
      if (k === key) return false;
      const c = s.cells.get(k);
      return !!(c?.input || c?.structure) || s.formulas.has(k) || s.spillOwner.has(k);
    };
    const anyIn = (keys: Iterable<number>): boolean => {
      for (const k of keys) if (inRange(R, rowOf(k), colOf(k)) && inTheWay(k)) return true;
      return false;
    };
    // (what is in the way is named: merged cells and a data table block an array even when they are empty)
    const merged = s.merges.some((m) => rangesOverlap(m, R));
    const table = !merged && s.dataTables.some(({ ref }) =>
      rangesOverlap(ref, R) && (Math.min(ref.r2, R.r2) > r0 || Math.min(ref.c2, R.c2) > c0));
    let blocked = merged || table;
    if (!blocked) {
      if (h * w > s.cells.size + s.spillOwner.size + s.formulas.size) {
        // (the other arrays by their blocks, not cell by cell)
        for (const [k, other] of s.spills) if (k !== key && rangesOverlap(other, R)) { blocked = true; break; }
        blocked ||= anyIn(s.formulas.keys()) || anyIn(s.cells.keys());
      } else {
        for (let r = R.r1; r <= R.r2 && !blocked; r++) for (let c = R.c1; c <= R.c2; c++) if (inTheWay(keyOf(r, c))) { blocked = true; break; }
      }
    }
    if (!blocked) return null;
    s.spillWanted.set(key, R);
    return ERR.spill(`The array needs ${rangeName(R)} (${h} × ${w}), but ${merged ? 'merged cells are' : table ? 'a data table is' : 'non-empty cells are'} in the way`);
  }

  /**
   * Spill an array from a formula's cell into the cells below and to the right, as Excel does:
   * the formula's cell shows the first value. When anything is in the way (a typed value, a data
   * table result, another formula, a merged block, another array) or the array runs off the
   * sheet, the cell shows #SPILL!.
   */
  private spill(s: Sheet, key: number, a: Arg, checked = false): Value {
    this.forgetRunningSums();
    // (its size first: a range of millions of empty cells that can't spill is not filled out)
    const { h, w } = rowSize(a);
    const r0 = rowOf(key), c0 = colOf(key);
    const R = this.blockRange(key, h, w);
    const blocked = checked ? null : this.blockedSpill(s, key, h, w);
    if (blocked) return blocked;
    const full = this.noRoom(h * w);
    if (full) {
      s.spillWanted.set(key, R);
      return full;
    }
    const rows = rowsOf(a);
    // empty cells come out as 0, as Excel spills them
    const cell = (v: Value): Value => { const t = tidyValue(v); return t === null ? 0 : t; };
    for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) {
      if (!i && !j) continue;
      const k = keyOf(r0 + i, c0 + j);
      s.values.set(k, cell(rows[i][j]));
      s.spillOwner.set(k, key);
    }
    this.spilled += h * w;
    s.spills.set(key, R);
    this.blocks.forget(s, R);
    s.lastRow = Math.max(s.lastRow, R.r2);
    s.lastCol = Math.max(s.lastCol, R.c2);
    return cell(rows[0][0]);
  }

  /** The defined names (in lower case) that call one of the given functions, themselves or through other names they use. */
  private namesCalling(functions: RegExp): ReadonlySet<string> {
    const out = new Set<string>(), users = new Map<string, string[]>(), todo: string[] = [];
    if (!this.names.some((n) => functions.test(n.formula))) return out;
    for (const n of this.names) {
      const low = n.name.toLowerCase();
      if (functions.test(n.formula)) todo.push(low);
      for (const word of namesUsed(n.formula)) { const used = nameParts(word).name, list = users.get(used); if (list) list.push(low); else users.set(used, [low]); }
    }
    while (todo.length) {
      const low = todo.pop()!;
      if (out.has(low)) continue;
      out.add(low);
      for (const user of users.get(low) ?? []) if (!out.has(user)) todo.push(user);
    }
    return out;
  }

  private hosts = new WeakMap<Sheet, EvalHost>();
  /** Names being worked out (a name that uses itself is an error, not a hang). */
  private namesBusy = new Set<DefinedName>();
  /** How many times a name was found using itself (a name's answer found inside such a loop isn't kept). */
  private nameLoops = 0;
  /** The names' answers for the formula being worked out now (withNames), by the sheet whose names they use; null outside one. */
  private nameMemo: Map<Sheet, Map<DefinedName, { v: ReturnType<typeof evaluateArg>; ref: Given }>> | null = null;
  /**
   * Work out one formula (a cell's, or one of conditional formatting, data validation, a dashboard or a preview),
   * each name it uses once: afresh for each formula, as the cells the names read may have changed since the last one.
   */
  private withNames<T>(work: () => T): T {
    const outer = this.nameMemo;
    this.nameMemo = new Map();
    try { return work(); } finally { this.nameMemo = outer; }
  }
  /** Which molecule each cell of a block holds, kept while the sheets are worked out (DUPLICATE asks once per row). */
  private identityCache = new Map<string, { s: Sheet; R: Range; rows: (string | CellError | null)[][]; failure?: ChemistryEngineError }>();
  /** The keys of identityCache by sheet and column, to forget only the blocks holding cells that changed. */
  private identityCols = new Map<Sheet, Map<number, Set<string>>>();
  /** How many cells they hold between them. */
  private identityCells = 0;
  private forgetAllIdentities(): void {
    this.identityCache.clear();
    this.identityCols.clear();
    this.identityCells = 0;
  }
  /** Forget the molecules kept for the blocks that hold any cell of R. */
  private forgetIdentities(s: Sheet, R: Range | undefined): void {
    const cols = R && this.identityCols.get(s);
    if (!R || !cols) return;
    const forget = (keys: Set<string>) => {
      for (const key of keys) {
        const e = this.identityCache.get(key);
        if (e && !rangesOverlap(e.R, R)) continue;
        if (this.identityCache.delete(key) && e) this.identityCells -= cellsIn(e.R);
        for (let c = e ? e.R.c1 : 0; e && c <= e.R.c2; c++) cols.get(c)?.delete(key);
      }
    };
    if (R.c2 - R.c1 < cols.size) {
      for (let c = R.c1; c <= R.c2; c++) { const keys = cols.get(c); if (keys) forget(keys); }
    } else {
      for (const [c, keys] of cols) if (c >= R.c1 && c <= R.c2) forget(keys);
    }
  }
  /** While a trial (whatIf) is worked out: the arrays whose spills moved, with where they spilled before and after. */
  private spillMoves: { s: Sheet; ranges: (Range | undefined)[] }[] | null = null;
  /**
   * Running totals down columns that hold no formulas (so SUM(A$1:An) in every row reads the
   * column once instead of once per row), by sheet, then column and first row. Cleared wherever
   * identityCache is, and whenever an array spills or is taken back.
   */
  private running = new Map<Sheet, Map<number, { sums: number[]; err: CellError | null; errAt: number }>>();
  /** How many running totals are held (capped, so that SUM(An:A$5000) can't fill memory). */
  private runningHeld = 0;
  /** The columns of each sheet that hold a formula or an array: their values change while sheets are worked out. */
  private formulaCols = new Map<Sheet, Set<number>>();
  private forgetRunningSums(): void {
    this.running.clear();
    this.runningHeld = 0;
    this.formulaCols.clear();
  }
  private colHasFormulas(s: Sheet, col: number): boolean {
    let m = this.formulaCols.get(s);
    if (!m) {
      m = new Set();
      for (const k of s.formulas.keys()) m.add(colOf(k));
      // (the arrays from left to right, each column once however many arrays lie over it: a file can have thousands as wide as the sheet)
      let next = 0;
      for (const R of [...s.spills.values(), ...s.spillWanted.values()].sort((p, q) => p.c1 - q.c1)) {
        for (let c = Math.max(next, R.c1); c <= R.c2; c++) m.add(c);
        next = Math.max(next, R.c2 + 1);
      }
      this.formulaCols.set(s, m);
    }
    return m.has(col);
  }

  /** Blocks of typed cells, kept while the sheets are worked out (see BlockCache). */
  private blocks = new BlockCache<Sheet>();
  /** The rows of each column that hold formulas, in order, as of the last full recalculation. */
  private formulaRows = new Map<Sheet, Map<number, number[]>>();
  /** Do the cells of a block keep their values while formulas are worked out: no formula, spilled array or data table result among them? */
  private onlyTyped(s: Sheet, R: Range): boolean {
    const cols = this.formulaRows.get(s);
    if (cols) for (let c = R.c1; c <= R.c2; c++) if (anyWithin(cols.get(c) ?? [], R.r1, R.r2 + 1)) return false;
    for (const sp of s.spills.values()) if (rangesOverlap(sp, R)) return false;
    return !s.dataTables.some((t) => rangesOverlap(t.ref, R));
  }

  /**
   * The rows of a block of very many cells with few of them filled (1:3000 on a sheet with a note in column XFD), each no longer
   * than its last filled cell: a block's rows may stop short of its width (Block), and all its empty cells written out would
   * fill the memory. The first is whole, as the widest row says how wide the part in use is. Null for any other block.
   */
  private sparseRows(s: Sheet, R: Range): Value[][] | null {
    const size = (R.r2 - R.r1 + 1) * (R.c2 - R.c1 + 1);
    // (where the cells read are noted, each is asked for)
    if (size < SPARSE_FROM || size < 8 * (s.cells.size + s.values.size) || this.cellsRead || this.watching) return null;
    const none: Value[] = [], out = new Array<Value[]>(R.r2 - R.r1 + 1).fill(none);
    out[0] = new Array<Value>(R.c2 - R.c1 + 1).fill(null);
    const put = (k: number) => {
      const row = rowOf(k) - R.r1, col = colOf(k) - R.c1;
      if (!inRange(R, rowOf(k), colOf(k))) return;
      if (out[row] === none) out[row] = [];
      const line = out[row];
      while (line.length <= col) line.push(null); // bounded: no longer than a row of the sheet
      line[col] = this.formulaValue(s, k);
    };
    for (const k of s.cells.keys()) put(k);
    for (const k of s.values.keys()) if (!s.cells.has(k)) put(k);
    return out;
  }

  private observeChemistry<T>(value: T): T {
    if (this.chemistryRead === null && value instanceof ChemistryEngineError) this.chemistryRead = value;
    return value;
  }

  /** Which of these cells (`of`) have their values read while a formula is worked out, by sheet, where that is asked for (ringReaders). */
  private cellsRead: { of: Map<Sheet, Set<number>>; seen: Map<Sheet, Set<number>> } | null = null;

  private formulaValue(s: Sheet | undefined, key: number): Value {
    if (this.cellsRead && s && this.cellsRead.of.get(s)?.has(key)) { const { seen } = this.cellsRead, at = seen.get(s); if (at) at.add(key); else seen.set(s, new Set([key])); }
    if (this.chemistryRead === null) this.observeChemistry(s?.chemistryFailureAt(key));
    if (this.watching) this.noteTableRead(s, key);
    return s?.values.get(key) ?? null;
  }

  private hostFor(home: Sheet): EvalHost {
    let h = this.hosts.get(home);
    if (h) return h;
    const sheetOf = (name: string | undefined) => (name === undefined ? home : this.sheetNamed(name));
    h = {
      get sheetName() { return home.name; },
      value: (sheet, row, col) => this.formulaValue(sheetOf(sheet), keyOf(row, col)),
      block: (sheet, r) => {
        const s = sheetOf(sheet);
        if (!s) return [[ERR.ref()]];
        const r2 = Math.min(r.r2, s.lastRow), c2 = Math.min(r.c2, s.lastCol);
        // (past the cells in use: nothing to read, or to keep)
        if (r2 < r.r1 || c2 < r.c1) return [[null]];
        const R: Range = { r1: r.r1, c1: r.c1, r2, c2 };
        // (a range that a cell far away makes too large to list, A1:XFD1048576)
        const size = (r2 - r.r1 + 1) * (c2 - r.c1 + 1);
        if (size > MAX_RANGE) throw new TooManyCells();
        const kept = this.blocks.get(s, R);
        if (kept) { this.observeChemistry(kept.failure); return kept.rows; }
        const sparse = this.sparseRows(s, R);
        if (sparse) {
          // (kept as others are, so that many formulas over it read it once and share its index)
          // (counted by the places its rows take: one cell in the last column fills a row up to it)
          const held = sparse.reduce((n, row) => n + row.length, sparse.length + s.cells.size);
          if (this.blocks.worthKeeping(s, R, held) && this.onlyTyped(s, R)) this.blocks.keep(s, R, sparse, held);
          return sparse;
        }
        const out: Value[][] = [];
        // (of a large one, the rows that hold nothing are one row of empty cells, not a list each)
        const none: Value[] | null = size > MAX_ARRAY && !this.watching && !this.cellsRead ? Array<Value>(c2 - r.c1 + 1).fill(null) : null;
        const held = none && new Set<number>();
        if (held) for (const m of [s.cells, s.values]) for (const k of m.keys()) held.add(rowOf(k));
        for (let row = r.r1; row <= r2; row++) {
          if (none && !held!.has(row)) { out.push(none); continue; }
          const line: Value[] = [];
          for (let col = r.c1; col <= c2; col++) line.push(this.formulaValue(s, keyOf(row, col)));
          out.push(line);
        }
        if (this.blocks.worthKeeping(s, R) && this.onlyTyped(s, R)) this.blocks.keep(s, R, out);
        return out;
      },
      hasSheet: (name) => !!this.sheetNamed(name),
      spansSheets: (name) => this.sheetsSpanned(name).length > 0,
      madeRef: (r) => { const s = this.madeRefs && sheetOf(r.sheet); if (s) this.madeRefs!.push({ s, r: refRange(r) }); },
      sizedRef: (sheet, r) => {
        const s = sheetOf(sheet), n = this.evaluating;
        if (!s || !n) return;
        this.madeRefs?.push({ s, r });
        if (this.sizedSums.has(n) || this.namesInText(n, s, r)) return;
        this.sizedSums.add(n);
        this.newSizedSums = true;
      },
      sameSheet: (a, b) => { const x = sheetOf(a); return !!x && x === sheetOf(b); },
      sumColumn: (sheet, col, r1, r2) => {
        const s = sheetOf(sheet);
        if (!s || this.colHasFormulas(s, col)) return undefined;
        // a data table's results are worked out too, and may stand in for a failed chemistry result:
        // a range over them is read cell by cell, the rest of the column keeps its running total
        for (const t of s.dataTables) if (col >= t.ref.c1 && col <= t.ref.c2 && r1 <= t.ref.r2 && r2 >= t.ref.r1) return undefined;
        r2 = Math.min(r2, s.lastRow);
        if (r2 < r1) return 0;
        let bySheet = this.running.get(s);
        if (!bySheet) this.running.set(s, (bySheet = new Map()));
        const id = col * 2 ** 21 + r1;
        let e = bySheet.get(id);
        const k = r2 - r1;
        if (!e || e.sums.length <= k) {
          const more = k + 1 - (e?.sums.length ?? 0);
          if (this.runningHeld + more > RUNNING_MAX) return undefined;
          this.runningHeld += more;
          if (!e) bySheet.set(id, (e = { sums: [], err: null, errAt: -1 }));
          // extend the running total down to r2, adding top to bottom exactly as SUM does
          let sum = e.sums.length ? e.sums[e.sums.length - 1] : 0;
          for (let row = r1 + e.sums.length; row <= r2; row++) {
            const v = s.values.get(keyOf(row, col));
            if (typeof v === 'number') sum += v;
            else if (!e.err && isError(v)) { e.err = v; e.errAt = row - r1; }
            e.sums.push(sum);
          }
        }
        return e.err && e.errAt <= k ? this.observeChemistry(e.err) : e.sums[k];
      },
      subtotalSkip: (sheet, row, col, hidden) => {
        const s = sheetOf(sheet);
        if (!s) return false;
        if (s.hiddenRows.has(row)) {
          if (hidden || s.hiddenRows.get(row) === 'filter') return true;
          const fr = s.filter && Object.keys(s.filter.conditions).length ? s.filterRows() : null;
          if (fr && row >= fr.r1 && row <= fr.r2) return true;
        }
        const f = s.formulas.get(keyOf(row, col));
        if (!f || !/\b(?:SUBTOTAL|AGGREGATE)\s*\(/i.test(f)) return false;
        return /(?:^|[^A-Za-z0-9_.])(?:SUBTOTAL|AGGREGATE)\s*\(/i.test(f.replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'/g, ''));
      },
      name: (nm) => {
        const d = this.nameFor(nm, home);
        if (!d) return undefined;
        if (this.namesBusy.has(d)) { this.nameLoops++; return ERR.ref(`The name ${d.name} refers to itself`); }
        // (a name used many times in one formula, or by names it uses, is worked out once for it: names that use the
        // next 40 times over four levels would otherwise be worked out 40⁴ times; not one
        // worked out inside a name loop, whose answer depends on where it began. No function here gives a new answer at
        // each use; one that did, a random number, would have to keep the names that reach it out of this)
        // (a sheet's own name, used from another sheet, reads its own sheet's cells and names)
        const on = d.sheet ?? home, memos = this.nameMemo;
        let memo = memos?.get(on);
        if (memos && !memo) memos.set(on, (memo = new Map()));
        const kept = memo?.get(d);
        // (what it is a reference to, as this sheet reads it: no sheet named there is its own)
        const give = (r: Given) => giveRef(on === home ? r : refOnSheet(r, on.name)), mine = (v: Arg) => (on === home ? v : blockOnSheet(v, on.name));
        if (kept) { give(kept.ref); return mine(kept.v); }
        const tree = this.nameTree(d, h!.home);
        if (tree instanceof CellError) return tree;
        this.namesBusy.add(d);
        const loops = this.nameLoops, host = on === home ? h! : this.hostFor(on), was = host.home;
        host.home = h!.home;
        try {
          const v = evaluatePart(tree, host);
          // (what the name is a reference to goes with its value, for ROW, ROWS and SUMIF)
          const ref = givenRef();
          if (memo && this.nameLoops === loops) memo.set(d, { v, ref });
          give(ref);
          return mine(v);
        } finally {
          host.home = was;
          this.namesBusy.delete(d);
        }
      },
      nameRef: (nm) => this.nameReference(nm, home, h!.home),
      spill: (sheet, row, col) => {
        const s = sheetOf(sheet);
        if (!s) return ERR.ref();
        const k = keyOf(row, col);
        return s.spills.get(k) ?? (s.oneCellArrays.has(k) ? { r1: row, c1: col, r2: row, c2: col } : undefined) ?? ERR.ref(`${cellName(row, col)} has no array spilling from it`);
      },
      field: (sheet, row, col, name) => {
        const card = sheetOf(sheet)?.cell(row, col)?.compound;
        if (!card) return undefined;
        return fieldValue(card, name) ?? null;
      },
      hammett: (src, ref) => {
        if (!this.chem?.hammett) return ERR.busy();
        if ('smiles' in src) return this.observeChemistry(this.chem.hammett(src.smiles.trim(), ref));
        const s = sheetOf(src.sheet);
        const c = s?.cell(src.row, src.col);
        if (c?.structure) return this.observeChemistry(this.chem.hammett(c.structure, ref, this.drawingStyle));
        const v = this.formulaValue(s, keyOf(src.row, src.col));
        return typeof v === 'string' ? this.observeChemistry(this.chem.hammett(v.trim(), ref)) : ERR.value('Expected a structure or SMILES');
      },
      hasStructure: (sheet, row, col) => !!sheetOf(sheet)?.cell(row, col)?.structure,
      molecule: (src) => {
        if (!this.chem) return ERR.busy();
        if ('smiles' in src) return src.smiles.trim() ? this.observeChemistry(this.chem.smiles(src.smiles.trim())) : null;
        const s = sheetOf(src.sheet);
        if (!s) return ERR.ref();
        const c = s.cell(src.row, src.col);
        if (c?.structure) return this.observeChemistry(this.chem.structure(c.structure, this.drawingStyle));
        const v = this.formulaValue(s, keyOf(src.row, src.col));
        if (v === null || v === '') return null;
        if (isError(v)) return v;
        if (typeof v !== 'string') return ERR.value(`Expected a structure or SMILES, not ${typeof v === 'boolean' ? 'TRUE or FALSE' : 'a number'}`);
        return this.observeChemistry(this.chem.smiles(v.trim()));
      },
      identities: (sheet, r) => {
        const s = sheetOf(sheet);
        if (!s) return [[ERR.ref()]];
        const r2 = Math.min(r.r2, s.lastRow), c2 = Math.min(r.c2, s.lastCol);
        if (r2 < r.r1 || c2 < r.c1) return [];
        if ((r2 - r.r1 + 1) * (c2 - r.c1 + 1) > MAX_BLOCK) throw new TooManyCells();
        const key = `${s.name}|${r.r1}|${r.c1}|${r2}|${c2}`;
        const got = this.identityCache.get(key);
        if (got) {
          this.observeChemistry(got.failure);
          return got.rows;
        }
        const out: (string | CellError | null)[][] = [];
        let failure: ChemistryEngineError | undefined;
        for (let row = r.r1; row <= r2; row++) {
          const line: (string | CellError | null)[] = [];
          for (let col = r.c1; col <= c2; col++) {
            // a structure, or text that reads as SMILES (a heading doesn't, and counts as none)
            const m = h!.molecule({ sheet: s.name, row, col });
            failure ??= m instanceof ChemistryEngineError ? m : s.chemistryFailureAt(keyOf(row, col));
            line.push(m === null ? null : isError(m) ? (m.code === '#BUSY!' ? m : null) : molIdentity(m));
          }
          out.push(line);
        }
        const R: Range = { r1: r.r1, c1: r.c1, r2, c2 };
        if (this.identityCells + cellsIn(R) > IDENTITY_CELLS) this.forgetAllIdentities();
        if (!this.identityCache.has(key)) this.identityCells += cellsIn(R);
        this.identityCache.set(key, { s, R, rows: out, failure });
        let cols = this.identityCols.get(s);
        if (!cols) this.identityCols.set(s, (cols = new Map()));
        for (let col = r.c1; col <= c2; col++) {
          let keys = cols.get(col);
          if (!keys) cols.set(col, (keys = new Set()));
          keys.add(key);
        }
        return out;
      },
    };
    this.hosts.set(home, h);
    return h;
  }
}

/** The next name in a series: "S1" → "S2", "2a" → "2b", "Entry 9" → "Entry 10", n steps on. Other text is copied. */
/** The count at the end of a text (S12 → 12, 2b → 1), and what comes before it. */
function textCount(text: string): { head: string; n: number } | null {
  const [head, digits] = splitDigits(text);
  // (text with a line break in it is copied, not counted on)
  if (digits && !/[\r\n]/.test(head)) return { head: head + '#', n: Number(digits) };
  const letter = /^(.*\d)([a-z])$/i.exec(text);
  if (letter) return { head: letter[1] + (letter[2] === letter[2].toLowerCase() ? 'a' : 'A'), n: letter[2].toLowerCase().charCodeAt(0) - 97 };
  return null;
}

/** The step of texts that count on evenly with the same start (S1, S2, S3 → 1; 2a, 2c → 2), or null. */
export function textSeriesStep(inputs: (string | undefined)[]): number | null {
  const counts = inputs.map((t) => (t ? textCount(t) : null));
  if (counts.some((c) => !c || c.head !== counts[0]!.head)) return null;
  const step = counts[1]!.n - counts[0]!.n;
  return counts.every((c, i) => c!.n === counts[0]!.n + step * i) ? step : null;
}

export function countOn(text: string, steps: number): string {
  if (!steps) return text;
  const [head, digits] = splitDigits(text);
  if (digits && !/[\r\n]/.test(head)) {
    const n = Number(digits) + steps;
    if (n < 0) return text;
    return head + String(n).padStart(digits.length, '0');
  }
  // a compound number with a letter: 2a, 2b … 2z
  const letter = /^(.*\d)([a-z])$/i.exec(text);
  if (letter) {
    const base = letter[2] === letter[2].toLowerCase() ? 97 : 65;
    const i = letter[2].charCodeAt(0) - base + steps;
    if (i < 0 || i > 25) return text;
    return letter[1] + String.fromCharCode(base + i);
  }
  return text;
}

/** The number of parts the columns of a sheet are halved into, down to one column each. */
const COLUMN_LEAVES = 2 ** Math.ceil(Math.log2(MAX_COLS));

/**
 * Which of a sheet's merged blocks (none over another) a cell is in, found without going through their rows or columns: a
 * block can be a million rows, and a file can have thousands of them. Each block is kept under the few runs of columns it
 * fills (the columns halved again and again), where those of one run lie one below the other.
 */
export function mergeFinder(merges: readonly Range[]): (row: number, col: number) => Range | null {
  const runs = new Map<number, Range[]>();
  for (const m of [...merges].sort((a, b) => a.r1 - b.r1)) {
    // bounded: two runs at most in each halving
    for (let a = m.c1 + COLUMN_LEAVES, b = Math.min(m.c2, MAX_COLS - 1) + COLUMN_LEAVES + 1; a < b; a >>= 1, b >>= 1) {
      for (const run of [a & 1 ? a++ : 0, b & 1 ? --b : 0]) if (run) { const list = runs.get(run); if (list) list.push(m); else runs.set(run, [m]); }
    }
  }
  return (row, col) => {
    // (off the sheet, where a file can put an object, is no block: past the last column would never end, or be column A)
    if (!runs.size || !Number.isInteger(col) || col < 0 || col >= MAX_COLS) return null;
    // bounded: one run for each halving
    for (let run = col + COLUMN_LEAVES; run; run >>= 1) {
      const list = runs.get(run);
      if (!list) continue;
      // the last of the run that starts at or above the row
      let from = 0, to = list.length;
      while (from < to) { const mid = (from + to) >> 1; if (list[mid].r1 <= row) from = mid + 1; else to = mid; } // bounded: halves each time
      if (from && list[from - 1].r2 >= row) return list[from - 1];
    }
    return null;
  };
}

/** What the notes on a file say of the blocks mergesApart left out. */
export const MERGES_OVER = 'Merged cells over other merged cells were left out: Excel allows none.';

/**
 * Merged blocks read from a file, without those over one before them (counted from the top of the sheet): Excel lets no two
 * overlap, and calls a file with some damaged.
 */
export function mergesApart(merges: readonly Range[]): Range[] {
  const order = merges.map((_, i) => i).sort((a, b) => merges[a].r1 - merges[b].r1 || a - b), kept = new Set<number>();
  // the blocks that may reach the row come to, by their columns, none over another
  const open: Range[] = [];
  for (const i of order) {
    const m = merges[i];
    let from = 0, to = open.length;
    while (from < to) { const mid = (from + to) >> 1; if (open[mid].c2 < m.c1) from = mid + 1; else to = mid; } // bounded: halves each time
    let end = from;
    while (end < open.length && open[end].c1 <= m.c2 && open[end].r2 < m.r1) end++; // bounded: each is taken out below
    const isOver = end < open.length && open[end].c1 <= m.c2;
    if (isOver) open.splice(from, end - from);
    else { open.splice(from, end - from, m); kept.add(i); }
  }
  return kept.size === merges.length ? [...merges] : merges.filter((_, i) => kept.has(i));
}

/** The merged blocks clear of every table: Excel allows no merged cells in a table, and calls a file with some damaged. */
export function mergesOffTables(merges: Range[], tables: readonly TableDef[]): Range[] {
  return tables.length ? merges.filter((m) => !tables.some((t) => rangesOverlap(m, t.range))) : merges;
}

/**
 * The merged blocks of a sheet by each of their four sides, in the order a growing selection meets them, and what the selections grown lately
 * became (`grown`): each redraw asks again. One for each sheet, for its list as it is, not for those Undo holds.
 */
const mergeSides = new WeakMap<Sheet, { of: Range[]; count: number; order: Int32Array[]; apart: boolean; grown: Map<string, Range> }>();
/** The most grown selections kept for a sheet. */
const GROWN_KEPT = 500;

/** The cells round a selection that are looked at one by one for a merged block across its edge; one with more is grown by the blocks' sides. */
const EDGE_CELLS = 1000;

/**
 * The borders a cell shows: its own, and for the first cell of a merged block also those on its far sides that a bottom or right border
 * put on the block, here or in Excel, left on the block's last row and column.
 */
export function shownBorders(s: Sheet, r: number, c: number): CellStyle['borders'] {
  const own = s.shownStyleAt(r, c)?.borders, m = s.mergeAt(r, c);
  if (!m) return own;
  // (the last cell's own first: the top left cell can keep a line from before the merge, which is inside the block now)
  const right = (m.c2 > c ? s.shownStyleAt(r, m.c2)?.borders?.right : undefined) ?? own?.right, bottom = (m.r2 > r ? s.shownStyleAt(m.r2, c)?.borders?.bottom : undefined) ?? own?.bottom;
  return right || bottom ? { ...own, ...(right ? { right } : {}), ...(bottom ? { bottom } : {}) } : own;
}

/** The selection grown to take in whole merged blocks it touches. */
export function growToMerges(sheet: Sheet, r: Range): Range {
  const list = sheet.merges, out = normRange(r);
  if (!list.length) return out;
  let sides = mergeSides.get(sheet);
  if (sides?.of !== list || sides.count !== list.length) {
    const by = (key: (m: Range) => number) => new Int32Array(list.length).map((_, i) => i).sort((a, b) => key(list[a]) - key(list[b]));
    mergeSides.set(sheet, (sides = { of: list, count: list.length, grown: new Map(), order: [by((m) => m.r1), by((m) => -m.r2), by((m) => m.c1), by((m) => -m.c2)], apart: mergesApart(list).length === list.length }));
  }
  // (a small one, as each of the thousands Find All can select: only a block with a cell on its edge and one past it makes it larger)
  if (sides.apart && list.length > FEW_BLOCKS) for (let grown = true; grown && 2 * (out.r2 - out.r1 + out.c2 - out.c1 + 2) <= EDGE_CELLS; ) { // bounded: it is larger each time, up to EDGE_CELLS
    grown = false;
    const { r1, c1, r2, c2 } = out;
    const meet = (row: number, col: number): boolean => {
      const m = sheet.mergeAt(row, col);
      if (!m || (m.r1 >= out.r1 && m.c1 >= out.c1 && m.r2 <= out.r2 && m.c2 <= out.c2)) return false;
      out.r1 = Math.min(out.r1, m.r1); out.c1 = Math.min(out.c1, m.c1); out.r2 = Math.max(out.r2, m.r2); out.c2 = Math.max(out.c2, m.c2);
      return (grown = true);
    };
    for (let c = c1; c <= c2; c++) { meet(r1, c); meet(r2, c); }
    for (let r = r1; r <= r2; r++) { meet(r, c1); meet(r, c2); }
    // (a block and nothing else: none lies over it)
    const all = grown ? sheet.mergeAt(r1, c1) : null;
    if (!grown || (all && all.r1 === out.r1 && all.c1 === out.c1 && all.r2 === out.r2 && all.c2 === out.c2)) return out;
  }
  const asked = `${out.r1} ${out.c1} ${out.r2} ${out.c2}`, known = sides.grown.get(asked);
  if (known) return { ...known };
  // a block is touched once the selection has passed all four of its sides; it only ever grows, so each side is passed once
  const meets = [(m: Range) => m.r1 <= out.r2, (m: Range) => m.r2 >= out.r1, (m: Range) => m.c1 <= out.c2, (m: Range) => m.c2 >= out.c1];
  const next = [0, 0, 0, 0], passed = new Uint8Array(list.length);
  // bounded: a turn with no side passed is the last
  for (let more = true; more; ) {
    more = false;
    for (let k = 0; k < 4; k++) {
      for (const at = sides.order[k]; next[k] < at.length && meets[k](list[at[next[k]]]); next[k]++) {
        more = true;
        if (++passed[at[next[k]]] < 4) continue;
        const m = list[at[next[k]]];
        out.r1 = Math.min(out.r1, m.r1); out.c1 = Math.min(out.c1, m.c1); out.r2 = Math.max(out.r2, m.r2); out.c2 = Math.max(out.c2, m.c2);
      }
    }
  }
  if (sides.grown.size >= GROWN_KEPT) sides.grown.clear();
  sides.grown.set(asked, { ...out });
  return out;
}

/** Where a text comes in a custom sort order (ignoring capitals), or past the end. */
function orderIn(list: string[], text: string): number {
  const i = list.findIndex((x) => x.trim().toLowerCase() === text.trim());
  return i < 0 ? list.length : i;
}

/** Two texts equal but for capitals: the one with a lowercase letter first, at the first place they differ, comes first. */
function caseOrder(a: string, b: string): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] === b[i]) continue;
    const la = a[i] === a[i].toLowerCase(), lb = b[i] === b[i].toLowerCase();
    if (la !== lb) return la ? -1 : 1;
  }
  return 0;
}

/** Do a cell before and after a change hold the same thing, its look aside? */
const sameContent = (a: Cell | undefined, b: Cell | undefined): boolean => a?.input === b?.input && a?.structure === b?.structure && a?.array?.rows === b?.array?.rows && a?.array?.cols === b?.array?.cols && a?.compound === b?.compound && a?.rich === b?.rich;

/** Whether a recorded change's value before and after are the same (by value; sheets themselves by identity). */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || a instanceof Map || b instanceof Map) return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    // (a list of sheets: each sheet points back at the workbook)
    return false;
  }
}

/**
 * The cells Copy and Cut take from a selection: the selection as it is, blank cells at its end
 * included (so pasting it clears them, as Excel's copy does); only a whole column, row or sheet,
 * or a selection of more than a million cells, is cut down to the cells in use (the sheet's
 * clip: the rows in use reach as far as its data columns go too). Empty: a range with no cells.
 */
export function copyRange(sheet: Pick<Sheet, 'clip'>, S: Range): Range {
  const whole = (S.r1 === 0 && S.r2 >= MAX_ROWS - 1) || (S.c1 === 0 && S.c2 >= MAX_COLS - 1);
  if (!whole && (S.r2 - S.r1 + 1) * (S.c2 - S.c1 + 1) <= 1_000_000) return S;
  return sheet.clip(S) ?? { r1: S.r1, c1: S.c1, r2: S.r1 - 1, c2: S.c1 - 1 };
}
