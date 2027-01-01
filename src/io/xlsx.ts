// Excel workbooks (.xlsx), following the published Office Open XML standard (ECMA-376, part 1,
// SpreadsheetML). Excel gets everything it can show for itself: values, its own formulas, number
// formats, fonts, fills, borders, alignment, merged cells, column widths and row heights, frozen
// header rows, the filter, notes and comments, and data validation. Structures go in as pictures
// over their cells, with the SMILES in the cell (in the formula bar, for formulas and copying; the
// cell's format hides it, since Excel sizes columns a little differently on each screen and would
// show it at the picture's edge);
// property columns and formulas that use chemistry (MW, HRMS…) go in as their values,
// since Excel can't work those out.
//
// What only this program understands (the drawings, property columns, chemistry formulas,
// substructure filters) is kept in a part of the file Excel keeps but doesn't show (a "custom XML
// part"). On opening, each piece of it is used only where the cell still holds what was saved:
// a structure whose SMILES was changed in Excel, or a calculated value typed over there, stays
// as Excel left it. Rows and columns put in, taken out or sorted in Excel are followed (see
// xlsx-relocate.ts).

import { MAX_CELL_TEXT } from './sheet-sniff';
import { Package, PackageReader, xml, xmlAttr, hex6, REL, kids, kid, rAttr, PackageError, bytesHash, sameBytes, partKey, bareFormula, onOff, emuPx } from './ooxml';
import { DAMAGED_KEPT, NO_TYPES_NOTE, DEEP_KEPT, appPropsXml, corePropsXml, readKeptParts, writeKeptParts, readTree, treeFits, writeTree, relativeTarget, type KeptTree } from './kept-parts';
import { printOf } from './native-print';
import { dataUrl, fromDataUrl } from '../render/images';
import { placedSrc, srcTurn, turnedBy, turnsBy, uprightPicture } from '../render/upright';
import { isoSerial } from '../sheet/dates';
import { GRID_NAME, gridOf, gridNameXml, crossRefs, cutAway, heldCells, readGridName, readsKey, restoreCopies, restoreSheet, tidy, rowKey, spillHash, spillHashText, moveFilter, moveFormula, STILL, type Drawn, type Grid, type Mover, type PutBack } from './xlsx-relocate';
import { officeLink, linkFromTarget } from '../links';
import { Workbook, Sheet, Structure, makeStructure, CellStyle, ColumnDef, Filter, Condition, CompareOp, Border, BorderStyle, Side, mergeFinder, mergesApart, mergesOffTables, runsIn } from '../sheet/workbook';
import { parseCellRef, keyOf, rowOf, colOf, colName, cellName, parseRange, typedRange, quoteSheet, Range, type CellRef, MAX_COLS, rangesOverlap, rangeName, inRange, MAX_ROWS, sheetNameProblem, fixSheetName } from '../sheet/refs';
import { mapNameSheets, nameParts, normalizeFormula, shiftFormula, tokenize, renameSheetInFormula, mapRefs, formulaRefs, renamedSheetPart } from '../sheet/formula';
import { callsName, fileFormula, legacyFormula, needsDynamic, isDynamicWith, namesOfBlocks, readFileFormula } from '../sheet/array-formulas';
import { formulaParts, mapPlain } from '../sheet/formula-parts';
import { type DefinedName, isBuiltInName, isRelativeName } from '../sheet/names';
import { FUNCTION_NAMES } from '../sheet/evaluate';
import { readTyped, isError, CellError, Value } from '../sheet/values';
import { DAYS_1900_TO_1904, holdsDate, formatValue } from '../sheet/numfmt';
import { PROPERTIES } from '../sheet/properties';
import { ISOTOPE_FUNCTIONS } from '../sheet/isotopes';
import { CHEM_FUNCTIONS } from '../sheet/fn-chem';
import { chemPieces, showsChem } from '../sheet/cell-text';
import { type TextRun, joinedRuns, looksOf, lookOver, runsFrom, runsOf } from '../sheet/rich-text';
import { DEFAULT_COL_W, DEFAULT_ROW_H, MAX_AUTO_ROW, MAX_LINE_PX, structureHeight } from '../sheet/layout';
import { structurePrint } from '../sheet/structure-doc';
import type { Contents } from '../model';
import { sameMolecule } from './same-molecule';
import type { CopiedBlock, ExcelStyles, ExcelLook, NamedCellStyle, Cell } from '../sheet/workbook';
import { BlankBlocks, planBlocks } from './xlsx-blocks';
import type { DocStyle } from '../style';
import { applyTint } from '../colours';
import { PartRefused, PartTooDeep, nestedDeeperThan, parseNoDoctype } from './xml';
import { chartXml, chartAnchorXml, readChartXml, excelFitKind, CT_CHART, REL_CHART, C_NS, CX_NS, CT_CHARTEX, REL_CHARTEX, addChartExStyle, refreshChartCaches, type CacheWork } from './xlsx-chart';
import { chartColorMap, groundScheme, rethemed, themeLook, withMappedColors } from './chart-theme';
import { Chart, chartData, mapChartRefs, seenChartId, newChartId, sameChartData, isChartEx, readRef, titleRunsOf, nameIsRef, onSecondAxis, MAX_LEVEL_LABELS, type Series, type ErrorBars, type ChartAxis, type TitleRun } from '../sheet/chart';
import { dashboardStandIn, datesAsFiled } from './xlsx-dashboard';
import { mapDashboardRefs, Dashboard, seenTileId, newTileId, type Tile } from '../sheet/dashboard';
import { condFormatsXml, condFormatsExt, dxfXml, tableXml, readDxfs, readCondFormats, MAX_RULE_XML, readTable, ruleMatches, queryHolds, withRuleNumbers, hidesLook } from './xlsx-format';
import type { CondFormat, CfValue, CfLook } from '../sheet/conditional';
import { seenCondFormatId, newCondFormatId } from '../sheet/conditional';
import { seenValidationId, newValidationId, typedListItems, typedListText } from '../sheet/validation';
import type { Validation } from '../sheet/validation';
import { TableDef, tableColumnNames, seenTableId, newTableId } from '../sheet/table-styles';
import { pageSetupXml, printNames, readPageSetup, objectAnchorXml, quarterTurned, readObjects, ReadAnchor, sheetKeptInks, inkAnchorXml, cellFinder } from './xlsx-print';
import { COLUMNS_CUT, ColumnRoom, RepeatRoom, xmlCost } from './repeat-room';
import { addInkPart, contentPartInk, inkChoice } from './inkml';
import { paperFromFile } from '../sheet/page-setup';
import { dataUrlBytes, bytesDataUrl, seenObjectId, type SheetObject } from '../sheet/sheet-objects';
import type { CellNote } from '../sheet/notes';
import { keepPivot, needsFile, keepFile, writeKeptPivot, reportCut, pivotLostNote, sourcePrint, type PivotFormats } from './xlsx-pivot-kept';
import { linkedName, dataTableXml, readDataTable, pivotParts, readPivot, samePivot, pivotCacheItems, PIVOT_CT, PIVOT_REL } from './xlsx-pivot';
import { type DataTable, MAX_DATA_TABLE_CELLS, dataTableTooBig, seenDataTableId, newDataTableId } from '../sheet/what-if';
import { nameTarget } from '../sheet/names';
import { isTableOnSheet, sheetName, sourceRange } from '../sheet/pivot-sheet';
import { type PivotTable, type KeptPivot, type KeptPivotCache, filePivot, seenPivotId, newPivotId } from '../sheet/pivot';
import { PICTURE_LOST_NOTE } from './picture-note';
import { Persons, isGuid, notesParts, readNotes, shownNotes, validationsXml, readValidations, NOTES_CT, NOTES_REL } from './xlsx-notes';
import { textRotation, readTextRotation, sheetViewAttrs, readSheetViewOpts, outlinePrXml, outlineLevelAttrs, outlineAttrs, collapsedSummary, sparklinesExt, readSparklines, customWorkbookViewsXml, customSheetViewsXml, readCustomViews, themeXml, readWorkbookTheme } from './xlsx-view';
import { themeSlotHex } from './dml-color';
import { readSheetKept, readBookKept, sheetProtectionXml, cellProtectionXml, paneKey, keptPanes, keptViewTopLeft, frozenViewTopLeft, withDxfs, mainXml } from './xlsx-view';
import { CELL_STYLES, cellStyleNamed, cellStylePatch, cellStyleBorders } from '../sheet/cell-styles';
import type { WorkbookTheme } from '../sheet/themes';
import { themeOf } from '../sheet/themes';
import { soundView, type CustomView } from '../sheet/views';
import { seenSparkId } from '../sheet/sparklines';
import { type CompoundCard } from '../sheet/compound';
import { type Query, seenQueryId, newQueryId } from '../sheet/query';
import { datesNote, keepFileValues, noteFileSpill, fileValues, keptBlockCells, blockFinder, type FileValue } from './xlsx-cached';
import { readRichValues, writeRichParts, richMetadataXml, keepPointers, pointerOf, richValueKinds, pruneRichValues } from './xlsx-rich';
import { LeftOut, connectionsKept, queryTableOf, CT_QUERY_TABLE, REL as KEPT_FEATURE_REL } from './xlsx-left-out';
import { readSheetOle, writeSheetOle, oleVml, oleNote, structureOle, structureOleRef, type KeptSheetOle, type OleWriteState } from './xlsx-ole';
import type { ObjectNotes } from './chemdraw-object';
import { chemdrawObject, chemdrawProg, chemdrawCdx, oleCellTag, OLE_CELL_STREAM } from './ole-object';
import { maxOf, minOf, pushAll } from './min-max';
import { splitDigits } from '../text/digits';
import { notAfter } from '../regex-behind';
import { settleFolded, foldedSpans, FOLDED_ANY } from '../sheet/outline';
import { trimEndChars } from '../text/space-runs';
import { soundDashboard, soundSheetChart, soundStyle, storedContents } from './clip-check';
export { applyTint };

/** Pictures of structures for Excel (the app draws them; tests use stand-ins). */
export interface XlsxPictures {
  /** A structure's size in points, as drawn in cells. */
  box(s: Structure, style: DocStyle): { w: number; h: number };
  /**
   * A picture covering a cell `w` × `h` pixels (at 100%): the cell's fill, with the structure
   * shrunk to fit and placed by the cell's alignment, as the grid shows it. PNG bytes.
   */
  picture(s: Structure, style: DocStyle, cell: { w: number; h: number; fill?: string; align?: CellStyle['align']; valign?: CellStyle['valign'] }): Promise<Uint8Array | null>;
  /** Heights of rows that grow to fit wrapped text, in pixels (the grid measures the text). */
  rowHeights?(s: Sheet, book: Workbook): Map<number, number>;
  /** Structures saved as ChemDraw objects (Settings ▸ General), not pictures. */
  chemdrawObjects?: boolean;
  /** A structure as ChemDraw's data (CDX) and its picture as an EMF, with its size in points, for a ChemDraw object. */
  chemdraw?(s: Structure, style: DocStyle, notes?: string[]): Promise<{ cdx: Uint8Array; emf: Uint8Array; w: number; h: number } | null> | { cdx: Uint8Array; emf: Uint8Array; w: number; h: number } | null;
  /** ChemDraw's data (CDX) as a structure, for one changed in ChemDraw from Excel, with what there is to say about it given to `say`. */
  readChemdraw?(cdx: Uint8Array, style: DocStyle, say?: (notes: ObjectNotes) => void): Contents | null;
}

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** A VBA project's digital signatures, which sit beside it in an .xlsm ([MS-OFFCRYPTO], [MS-OVBA]). */
const VBA_SIGNATURES = [
  { file: 'vbaProjectSignature.bin', ct: 'application/vnd.ms-office.vbaProjectSignature', rel: 'http://schemas.microsoft.com/office/2006/relationships/vbaProjectSignature' },
  { file: 'vbaProjectSignatureAgile.bin', ct: 'application/vnd.ms-office.vbaProjectSignatureAgile', rel: 'http://schemas.microsoft.com/office/2014/relationships/vbaProjectSignatureAgile' },
  { file: 'vbaProjectSignatureV3.bin', ct: 'application/vnd.ms-office.vbaProjectSignatureV3', rel: 'http://schemas.microsoft.com/office/2020/07/relationships/vbaProjectSignatureV3' },
];
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const XDR = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
const DML = 'http://schemas.openxmlformats.org/drawingml/2006/main';
/** Our own part's namespace. */
const MODEL_NS = 'urn:chem-illustrator:workbook';

const CT = {
  workbook: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml',
  workbookMacros: 'application/vnd.ms-excel.sheet.macroEnabled.main+xml',
  vbaProject: 'application/vnd.ms-office.vbaProject',
  sheet: 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml',
  styles: 'application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml',
  strings: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml',
  drawing: 'application/vnd.openxmlformats-officedocument.drawing+xml',
  table: 'application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml',
  core: 'application/vnd.openxmlformats-package.core-properties+xml',
  app: 'application/vnd.openxmlformats-officedocument.extended-properties+xml',
  itemProps: 'application/vnd.openxmlformats-officedocument.customXmlProperties+xml',
  metadata: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml',
  theme: 'application/vnd.openxmlformats-officedocument.theme+xml',
};

const RELS = {
  worksheet: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet',
  vbaProject: 'http://schemas.microsoft.com/office/2006/relationships/vbaProject',
  styles: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles',
  sharedStrings: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings',
  drawing: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing',
  table: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/table',
  theme: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme',
  customXml: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml',
  customXmlProps: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXmlProps',
  metadata: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/sheetMetadata',
};

/**
 * The cell metadata that marks a formula as a dynamic array formula (cm="1" on its cell), as
 * Excel writes it: without it Excel works a formula out the old way, one value per cell.
 */
const DYNAMIC_ARRAY_METADATA = {
  type: `<metadataType name="XLDAPR" minSupportedVersion="120000" copy="1" pasteAll="1" pasteValues="1" merge="1" splitFirst="1" rowColShift="1" clearFormats="1" clearComments="1" assign="1" coerce="1" cellMeta="1"/>`,
  future: `<futureMetadata name="XLDAPR" count="1"><bk><extLst><ext uri="{bdbb8cdc-fa1e-496e-a857-3c3f30c029c3}"><xda:dynamicArrayProperties fDynamic="1" fCollapsed="0"/></ext></extLst></bk></futureMetadata>`,
  cells: `<cellMetadata count="1"><bk><rc t="1" v="0"/></bk></cellMetadata>`,
};

/** Pixels to Office's drawing units (EMU): 9525 to the pixel at 96 to the inch. */
const PX = 9525;

/**
 * Column widths: Excel counts in widths of a digit of Calibri 11 (7 pixels), with 5 pixels of
 * padding, and rounds as ECMA-376 part 1, 18.3.1.13 says (64 pixels is 9.140625).
 */
const widthFromPx = (px: number) => {
  const chars = Math.trunc((Math.max(0, px - 5) / 7) * 100 + 0.5) / 100;
  return Math.trunc(((chars * 7 + 5) / 7) * 256) / 256;
};
export const pxFromWidth = (w: number) => Math.trunc(((256 * w + Math.trunc(128 / 7)) / 256) * 7);
/** Row heights: points in the file, pixels here. */
const ptFromPx = (px: number) => Math.round(px * 0.75 * 100) / 100;
const pxFromPt = (pt: number) => Math.round((pt * 4) / 3);

/** A number format that shows nothing (empty sections for numbers, negatives, zero and text). */
const HIDDEN = ';;;';

/** Excel's built-in number formats (ECMA-376 part 1, 18.8.30), by id. */
export const BUILTIN_FORMATS: Record<number, string> = {
  0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 13: '# ??/??',
  14: 'm/d/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss',
  22: 'm/d/yyyy h:mm', 37: '#,##0 ;(#,##0)', 38: '#,##0 ;[Red](#,##0)', 39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;[Red](#,##0.00)',
  45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0', 48: '##0.0E+0', 49: '@',
};

/** Excel's built-in currency and accounting formats, in U.S. English: only read, where a file uses their number and doesn't say the format, for their currency is that of whoever made it. */
export const MONEY_FORMATS: Record<number, string> = {
  5: '"$"#,##0_);("$"#,##0)', 6: '"$"#,##0_);[Red]("$"#,##0)', 7: '"$"#,##0.00_);("$"#,##0.00)', 8: '"$"#,##0.00_);[Red]("$"#,##0.00)',
  41: '_(* #,##0_);_(* (#,##0);_(* "-"_);_(@_)', 42: '_("$"* #,##0_);_("$"* (#,##0);_("$"* "-"_);_(@_)',
  43: '_(* #,##0.00_);_(* (#,##0.00);_(* "-"??_);_(@_)', 44: '_("$"* #,##0.00_);_("$"* (#,##0.00);_("$"* "-"??_);_(@_)',
};

// FIELDVALUE too: Excel has it, but for its own data types, and would find no compound here
// (and the chemistry functions that need no structure: SIGMA)
// (the whole of a function's name: ADDIN.MW is an add-in's own)
const CHEM_FUNCTION = new RegExp(`(?:^|[^\\p{L}\\p{M}\\p{Nd}_.])(${[...Object.keys(PROPERTIES), ...Object.keys(ISOTOPE_FUNCTIONS), ...Object.keys(CHEM_FUNCTIONS), 'HAMMETT', 'FIELDVALUE'].join('|')})\\s*\\(`, 'iu');
// Functions newer than Excel 2007 are written in the file with a prefix (_xlfn.), which Excel
// needs to know them; reading a file takes the prefix off, so saving puts it back.
const XLFN = new Set(['AGGREGATE', 'BETA.DIST', 'BETA.INV', 'BINOM.DIST', 'BINOM.INV', 'CEILING.MATH', 'CHISQ.DIST', 'CHISQ.DIST.RT',
  'CHISQ.INV', 'CHISQ.INV.RT', 'CHISQ.TEST', 'CONCAT', 'CONFIDENCE.NORM', 'CONFIDENCE.T', 'COVARIANCE.P', 'COVARIANCE.S', 'DAYS',
  'ERF.PRECISE', 'ERFC.PRECISE', 'EXPON.DIST', 'F.DIST', 'F.DIST.RT', 'F.INV', 'F.INV.RT', 'F.TEST', 'FLOOR.MATH', 'FORECAST.LINEAR', 'GAMMA', 'GAMMA.DIST',
  'GAMMA.INV', 'GAMMALN.PRECISE', 'GAUSS', 'IFNA', 'IFS', 'ISOWEEKNUM', 'LET', 'LOGNORM.DIST', 'LOGNORM.INV', 'MAXIFS', 'MINIFS',
  'MODE.MULT', 'MODE.SNGL', 'NORM.DIST', 'NORM.INV', 'NORM.S.DIST', 'NORM.S.INV', 'PERCENTILE.EXC', 'PERCENTILE.INC',
  'PERCENTRANK.EXC', 'PERCENTRANK.INC', 'POISSON.DIST', 'QUARTILE.EXC', 'QUARTILE.INC', 'RANK.AVG', 'RANK.EQ', 'SEQUENCE',
  'STDEV.P', 'STDEV.S', 'SWITCH', 'T.DIST', 'T.DIST.2T', 'T.DIST.RT', 'T.INV', 'T.INV.2T', 'T.TEST', 'TEXTJOIN', 'TEXTSPLIT', 'UNIQUE',
  'VAR.P', 'VAR.S', 'WEIBULL.DIST', 'XLOOKUP', 'XMATCH', 'XOR', 'Z.TEST', 'NETWORKDAYS.INTL', 'WORKDAY.INTL', 'LAMBDA', 'MAP', 'REDUCE',
  'SCAN', 'BYROW', 'BYCOL', 'MAKEARRAY', 'ISOMITTED', 'VSTACK', 'HSTACK', 'TAKE', 'DROP', 'CHOOSEROWS', 'CHOOSECOLS', 'TOCOL', 'TOROW',
  'RANDARRAY', 'EXPAND', 'WRAPROWS', 'WRAPCOLS', 'SORTBY']);
// (SORTBY came later than these, and Excel writes it with only _xlfn.)
const XLWS = new Set(['FILTER', 'SORT']);
/** Excel's newer functions, for telling a LET name from a call of one (fileFormula). */
const EXCEL_FUNCTIONS: ReadonlySet<string> = new Set([...XLFN, ...XLWS]);

/** Said when a chart's labels were not brought up to date on saving: past what a very large chart is given, or unreadable (refreshChartCaches). */
const CHART_STALE_NOTE = 'Some chart values or labels were not brought up to date (the chart is very large, or a label cell holds an error), so they may still show what they showed before.';

/**
 * The errors a cell's value can be in the file. Excel keeps the newer ones (#SPILL!, #CALC!,
 * #FIELD!…) as rich values with #VALUE! in the cell (MS-XLSX 2.3.6.1.3), so they are written as
 * #VALUE! here; Excel works the formula out again on opening.
 */
const FILE_ERRORS = ['#NULL!', '#DIV/0!', '#VALUE!', '#REF!', '#NAME?', '#NUM!', '#N/A'];

/**
 * A formula (without its =) with Excel's prefixes on the newer functions, leaving text in quotes
 * alone. `kept` are the prefixes the workbook's file had on functions this program doesn't know.
 */
export function excelFunctionNames(f: string, kept?: ReadonlyMap<string, string>): string {
  return mapPlain(f, (part) => part.replace(/(^|[^\p{L}\p{M}\p{Nd}_.])([A-Za-z][A-Za-z0-9.]*)(?=\()/gu, (m, before: string, name: string) => {
    const up = name.toUpperCase();
    const prefix = XLWS.has(up) ? '_xlfn._xlws.' : XLFN.has(up) ? '_xlfn.' : kept?.get(up);
    return prefix ? `${before}${prefix}${name}` : m;
  }));
}

/** Notes the prefixes a formula from a file has on functions this program doesn't prefix by itself. */
export function notePrefixes(text: string, into: Map<string, string>): void {
  if (!text.includes('_xlfn.')) return;
  for (const m of formulaParts(text).map((p, i) => (i % 2 ? '""' : p)).join('').matchAll(/_xlfn\.(_xlws\.)?([A-Za-z][A-Za-z0-9.]*)\(/g)) {
    const up = m[2].toUpperCase();
    if (!XLFN.has(up) && !XLWS.has(up)) into.set(up, m[1] ? '_xlfn._xlws.' : '_xlfn.');
  }
}

const KNOWN = new Set(FUNCTION_NAMES);

/**
 * Does a formula from Excel use something this program can't work out (a function it lacks, old
 * or newer, or a table reference)? `names` are the workbook's defined names (a LAMBDA one is called like a function).
 */
export function usesUnknownFunction(text: string, names: ReadonlySet<string>): boolean {
  const bare = text.replace(/"(?:[^"]|"")*"/g, '""');
  if (/\[/.test(bare)) return true;
  // (what is left leaves out text, quoted sheet names and table references)
  const plain = formulaParts(text).map((p, i) => (i % 2 ? '""' : p)).join('');
  for (const m of plain.matchAll(/_xlfn\.(?:_xlws\.)?([A-Za-z0-9.]+)\(/g)) if (!KNOWN.has(m[1].toUpperCase())) return true;
  // other names before a bracket, leaving out _xlfn./_xlpm. ones
  for (const m of plain.matchAll(notAfter(/(\p{L}[\p{L}\p{M}\p{Nd}_.]*)\(/gu, /[\p{L}\p{M}\p{Nd}_.]/u))) {
    const up = m[1].toUpperCase();
    if (!KNOWN.has(up) && !names.has(up)) return true;
  }
  return false;
}

/** Does a formula read another workbook ([1]Sheet1!A1 or '[2]My data'!A1, numbered by the workbook's external links)? */
function readsOtherWorkbook(text: string): boolean {
  return /(^|[^A-Za-z0-9_.'"])'?\[[1-9]\d*\]/.test(text.replace(/"(?:[^"]|"")*"/g, '""'));
}

/** What is said of a link to another workbook that can't be read. */
const DAMAGED_LINK = 'A link to another workbook was damaged in this file or missing from it. The link was kept, without the values Excel saved with it.';

/** And of one whose workbook isn't known either. */
const LOST_WORKBOOK = 'Missing workbook.xlsx';
const LOST_LINK = `A link to another workbook was damaged in this file or missing from it, so that workbook\u2019s name is not known. The link was kept as one to "${LOST_WORKBOOK}", so that formulas that use the file\u2019s other links still read the right workbooks.`;
const LINKS_CUT = 'This workbook lists more links to other workbooks than can be kept. The last ones were left out.';

const LINK_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.externalLink+xml';
/** Links whose part the file doesn't name, kept in their place, at most: a file of nothing but those would take minutes to save. */
const MOST_LOST_LINKS = 1000;

/** Is a relationship of this type the one from a link to its workbook (Excel has a few kinds: a path, a missing one, one in its start folder)? */
const toWorkbook = (type: string): boolean => type.endsWith('/externalLinkPath') || type.includes('/xlExternalLinkPath/');

/** And of this one: the workbook's path in full, which Excel writes beside the other when it is long. */
const isLongPath = (type: string): boolean => type.endsWith('/externalLinkLongPath');

/** XML text without its comments (one not closed goes on to the end). */
const uncommented = (t: string): string => t.split('<!--').map((part, i) => { const end = i ? part.indexOf('-->') : -3; return i && end < 0 ? '' : part.slice(end + 3); }).join('');

/** A link to another workbook with nothing but the workbook it is to, as its relationships say (ECMA-376 part 1, 18.14.7), or a name for one they don't. */
function bareLink(pkg: PackageReader, path: string): Pick<KeptTree, 'parts' | 'rels'> & { known: boolean } {
  let to: { type: string; target: string } | undefined;
  try {
    // (one of another kind, a web link say, isn't to a workbook)
    const out = path ? [...pkg.rels(path).values()].filter((r) => r.external) : [];
    to = out.find((r) => toWorkbook(r.type)) ?? out.find((r) => isLongPath(r.type));
  } catch { /* damaged too */ }
  return {
    known: !!to,
    parts: [{ path, xml: `${HEAD}<externalLink xmlns="${MAIN}"><externalBook xmlns:r="${RNS}" r:id="rId1"/></externalLink>`, type: LINK_TYPE }],
    rels: [{ from: path, type: to && toWorkbook(to.type) ? to.type : `${RNS}/externalLinkPath`, target: to?.target ?? LOST_WORKBOOK, external: true, id: 'rId1' }],
  };
}

/** The file an external link points at, by its name ("Inventory.xlsx"; '' when the link doesn't say). */
function linkedFile(t: KeptTree): string {
  const out = t.rels.filter((r) => r.from === t.path && r.external);
  const target = (out.find((r) => toWorkbook(r.type)) ?? out.find((r) => !r.type.endsWith('/hyperlink')))?.target ?? '';
  return linkedName(target);
}

/** Does a formula use a chemistry function (which Excel can't work out)? */
export function usesChemistry(formula: string): boolean {
  // (not in text in quotes, a quoted sheet name, 'MW (raw)'!A1, or a table's column, Table1[MW (raw)])
  return CHEM_FUNCTION.test(formulaParts(formula).map((p, i) => (i % 2 ? '""' : p)).join(''));
}

/**
 * The names a formula uses (defined names, and LAMBDA names called as functions), in capitals.
 * `loose` when the formula couldn't be read and every word was taken instead.
 */
function namesUsed(formula: string): { names: string[]; loose: boolean } {
  try {
    const tokens = tokenize(formula);
    // (a LET variable or LAMBDA parameter is the formula's own only inside its LET or LAMBDA, from
    // the argument after its value (LET) or after it (LAMBDA): elsewhere the spelling is a defined name)
    const open: { fn: string; arg: number; own: Map<string, number> }[] = [];
    const used: string[] = [];
    const bare = (v: unknown) => String(v).toUpperCase().replace(/^_XLPM\./, '');
    const local = (n: string) => open.some((f) => { const at = f.own.get(n); return at != null && f.arg > at + (f.fn === 'LET' ? 1 : 0); });
    let pendingFn = '', loose = false;
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.t === 'ws') continue;
      if (t.t === 'fn' && t.v.includes('!')) { pendingFn = ''; used.push(t.v.toUpperCase()); continue; }
      if (t.t === 'fn') { pendingFn = String(t.v).toUpperCase().replace(/^_XLFN\./, ''); used.push(String(t.v).toUpperCase()); continue; }
      if (t.t === '(' || t.t === '{') { open.push({ fn: t.t === '(' ? pendingFn : '{', arg: 0, own: new Map() }); pendingFn = ''; continue; }
      pendingFn = '';
      if (t.t === ')' || t.t === '}') { open.pop(); continue; }
      if (t.t === ',') { const top = open[open.length - 1]; if (top) top.arg++; continue; }
      if (t.t !== 'name') continue;
      // (Data!Loc: that sheet's name, or the workbook's)
      if (nameParts(String(t.v)).sheet !== undefined) { used.push(String(t.v).toUpperCase()); continue; }
      const n = bare(t.v);
      const top = open[open.length - 1];
      // (the name alone in its argument: the next token, past spaces, ends the argument)
      let j = i + 1;
      while (tokens[j]?.t === 'ws') j++;
      let k = i - 1;
      while (tokens[k]?.t === 'ws') k--;
      const alone = tokens[j]?.t === ',' && (tokens[k]?.t === ',' || tokens[k]?.t === '(');
      // LET(name1, value1, name2, value2, …, result); LAMBDA(param1, param2, …, body)
      if (top && alone && ((top.fn === 'LET' && top.arg % 2 === 0) || top.fn === 'LAMBDA')) { top.own.set(n, top.arg); continue; }
      if (!local(n)) used.push(String(t.v).toUpperCase());
    }
    return { names: used, loose };
  } catch {
    // a formula this program can't read (a name with its sheet, Data!Loc): every word outside its
    // text strings, so a chemistry name in it is still found
    return { names: (formula.replace(/"(?:[^"]|"")*"/g, '').match(/[\p{L}_\\][\p{L}\p{M}\p{Nd}_.]*/gu) ?? []).map((w) => w.toUpperCase()), loose: true };
  }
}

/**
 * A test for formulas that use chemistry, directly or through a defined name (=MolWt with MolWt
 * standing for =MW(A1)), followed name by name: Excel can't work those out either.
 */
export function chemistryTest(book: Workbook): (formula: string, sheet?: Sheet) => boolean {
  // (a name used on a sheet is that sheet's own name of the spelling, else the workbook's: each is
  // kept by its sheet's place, '' for the workbook)
  const scope = (sheet: Sheet | undefined) => (sheet ? String(book.sheets.indexOf(sheet)) : '');
  const has = new Set(book.names.map((n) => `${scope(n.sheet)}|${n.name.toUpperCase()}`));
  const which = (name: string, sheet: Sheet | undefined) => (sheet && has.has(`${scope(sheet)}|${name}`) ? `${scope(sheet)}|${name}` : `|${name}`);
  const chem = new Set<string>();
  // (a word from a formula that couldn't be read may be any sheet's name of that spelling: it counts
  // when any of them uses chemistry)
  const chemSpelling = new Set<string>();
  const isChem = (u: string, sheet: Sheet | undefined, loose: boolean): boolean => {
    const { sheet: on, name } = nameParts(u);
    if (on === undefined) return chem.has(which(u, sheet)) || (loose && chemSpelling.has(u));
    const named = on.replace(/^'|'$/g, '').replace(/''/g, "'"), s = book.sheets.find((x) => x.name.toUpperCase() === named);
    return s ? chem.has(which(name, s)) : chemSpelling.has(name);
  };
  const names = book.names.map((n) => ({ key: `${scope(n.sheet)}|${n.name.toUpperCase()}`, sheet: n.sheet, uses: namesUsed(n.formula), direct: usesChemistry(n.formula) }));
  const add = (n: (typeof names)[number]) => { chem.add(n.key); chemSpelling.add(n.key.slice(n.key.indexOf('|') + 1)); };
  for (const n of names) if (n.direct) add(n);
  // (each pass adds names that use one found; a chain of names ends within as many passes)
  for (let changed = chem.size > 0; changed;) {
    changed = false;
    for (const n of names) if (!chem.has(n.key) && n.uses.names.some((u) => isChem(u, n.sheet, n.uses.loose))) { add(n); changed = true; }
  }
  return (formula, sheet) => {
    if (usesChemistry(formula)) return true;
    if (!chem.size) return false;
    const u = namesUsed(formula);
    return u.names.some((x) => isChem(x, sheet, u.loose));
  };
}

/** Does a conditional formatting rule's formula use chemistry? */
export function cfUsesChemistry(cf: CondFormat, chem: (formula: string) => boolean): boolean {
  return cf.rule.kind === 'formula' && chem(cf.rule.formula.startsWith('=') ? cf.rule.formula : '=' + cf.rule.formula);
}

/** Error bars as Excel's file says them, to tell bars changed there. */
function errorsKey(e: ErrorBars | undefined): string {
  if (!e) return '';
  const norm = (t: string | undefined) => (t ?? '').replace(/^=/, '').replace(/'/g, '').toUpperCase();
  const minus = e.kind === 'cells' && e.minus && norm(e.minus) !== norm(e.plus) ? norm(e.minus) : '';
  // (no amount: what the writer gives Excel, 5 % or one standard deviation, errBarsXml)
  return JSON.stringify([e.kind, e.kind === 'cells' ? null : +(e.value ?? (e.kind === 'percent' ? 5 : 1)).toPrecision(12), e.kind === 'cells' ? norm(e.plus) : '', minus, e.dir ?? '']);
}

/**
 * The kinds of chart whose axes and their titles Excel is given as they are (xlsx-chart.ts axisXml;
 * histograms and box and whisker charts in the newer chart part, chartExXml), and read back from it.
 */
const AXIS_TITLE_KINDS = new Set<Chart['kind']>(['scatter', 'line', 'column', 'bar', 'area', 'bubble', 'combo', 'radar', 'histogram', 'box']);

/** The settings of an axis Excel can change and its file says. */
const AXIS_SETTINGS = ['min', 'max', 'step', 'log', 'reverse', 'grid', 'numFmt'] as const;
/** The settings of a series' data labels Excel can change and its file says. */
const LABEL_SETTINGS = ['labels', 'labelX', 'pieLabels', 'labelFmt'] as const;

/** A chart as Excel's file has it once written here and read back (its axes and the like; no data); null when it doesn't read. */
function asExcelReads(c: Chart): Chart | null {
  try {
    const none = c.series.map((_, i) => ({ name: '', xs: [], cats: [], ys: [], color: '#000000', index: i }));
    const doc = parseNoDoctype(chartXml(c, none));
    if (doc.getElementsByTagName('parsererror').length) return null;
    return readChartXml(doc, c.at, c.w, c.h, c.id)?.chart ?? null;
  } catch {
    return null;
  }
}

/** A number a model's record holds under a name (a name of its own: not "constructor" or another every object has); undefined when it holds none. */
function ownNumber(rec: Record<string, number> | undefined, name: string): number | undefined {
  const v = rec && Object.hasOwn(rec, name) ? rec[name] : undefined;
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

/**
 * Our own copy of a chart with what was changed in Excel taken from Excel's: its title (its words,
 * its looks and its size), its axes' titles and settings (AXIS_SETTINGS), stacked and 100% stacked, and each
 * series' name, data labels (LABEL_SETTINGS) and error bars (our copy can say more, so it is kept where
 * Excel's says the same).
 */
function withExcelEdits(was: Chart, excel: Chart): Chart {
  // a column chart turned into bars in Excel (or bars into columns): ours, turned the same way (a
  // bar chart's categories are its "y" axis here, xlsx-chart.ts), so what else Excel changed is
  // read against our copy as Excel would have it
  const flipped = (was.kind === 'bar' && excel.kind === 'column') || (was.kind === 'column' && excel.kind === 'bar');
  const mine: Chart = flipped ? { ...was, kind: excel.kind, x: was.y, y: was.x } : was;
  // (a combo chart with nothing on its first value axis goes to Excel without one, which says nothing of ours)
  if (mine.kind === 'combo' && [mine, excel].every((c) => c.series.every((s, i) => onSecondAxis(s, i)))) excel = { ...excel, y: mine.y };
  const out: Chart = { ...mine };
  const text = (c: { title?: string; titleRuns?: TitleRun[] }) => (c.titleRuns?.length ? c.titleRuns.map((r) => r.text).join('') : c.title ?? '').trim();
  // (the looks Excel's file can say and is given, xlsx-chart.ts titleParas: bold, italic, underline,
  // set lower or higher, and paragraphs; with none of those, Excel's copy is read back as plain words)
  const looks = (c: { title?: string; titleRuns?: TitleRun[] }) => {
    const runs = titleRunsOf(c.title, c.titleRuns);
    return runs?.some((r) => r.bold || r.italic || r.underline || r.sub || r.sup || r.text === '\n') ? JSON.stringify(runs.map((r) => [r.text, !!r.bold, !!r.italic, !!r.underline, !!r.sub, !!r.sup])) : '';
  };
  // (the title's text size as written: its own, else 1.4 times the chart's)
  const size = (c: Chart) => c.titleSize ?? (c.fontSize ?? 12) * 1.4;
  // (the title as Excel was given it, xlsx-chart.ts: its text, else Excel's automatic one, else none;
  // and as Excel's file says it now)
  const title = (c: Chart) => (text(c) ? `text:${text(c)}` : c.autoTitle ? 'auto' : 'none');
  if (title(mine) !== title(excel) || (text(mine) && (looks(mine) !== looks(excel) || Math.abs(size(mine) - size(excel)) > 0.5))) {
    if (excel.title !== undefined) out.title = excel.title; else delete out.title;
    if (excel.titleRuns) out.titleRuns = excel.titleRuns; else delete out.titleRuns;
    if (excel.autoTitle) out.autoTitle = excel.autoTitle; else delete out.autoTitle;
    if (excel.titleSize !== undefined) out.titleSize = excel.titleSize; else delete out.titleSize;
  }
  // axis titles: their words and looks as Excel's file has them now (the second value axis only
  // where Excel was given one)
  if (AXIS_TITLE_KINDS.has(mine.kind)) {
    const axisKey = (a: ChartAxis | undefined) => JSON.stringify([text(a ?? {}), looks(a ?? {})]);
    for (const k of ['x', 'y', 'y2'] as const) {
      const theirs = excel[k];
      if (k === 'y2' && !theirs) continue;
      if (axisKey(mine[k]) === axisKey(theirs)) continue;
      const { title: _t, titleRuns: _r, ...rest } = mine[k] ?? {};
      out[k] = { ...rest, ...(theirs?.title !== undefined ? { title: theirs.title } : {}), ...(theirs?.titleRuns ? { titleRuns: theirs.titleRuns } : {}) };
    }
  }
  // labels in one level or in all (Multi-level Category Labels): as Excel's file has it now, where Excel changed what it was given
  // (c:noMultiLvlLbl is written when the chart is set to one level; the file says it back only while its categories still have levels)
  if (excel.series.some((x) => x.xLevels && x.xLevels !== x.x) && !!mine.oneLevel !== !!excel.oneLevel) {
    if (excel.oneLevel) out.oneLevel = true; else delete out.oneLevel;
  }
  // the axes' settings (minimum, maximum, unit, log scale, order, gridlines, number format): each as
  // Excel's file has it now where that is not what Excel was given, our copy as written and read
  // back (coordinators #775)
  const given = asExcelReads(mine);
  if (given) {
    // (stacked and 100% stacked: as Excel's file has them, where Excel changed what it was given)
    if (!!given.stacked !== !!excel.stacked || !!given.percent !== !!excel.percent) {
      if (excel.stacked) out.stacked = true; else delete out.stacked;
      if (excel.percent) out.percent = true; else delete out.percent;
    }
    // (a pie made a doughnut, a doughnut a pie, or its hole another size)
    if (excel.kind === 'pie' && given.hole !== excel.hole) {
      if (excel.hole !== undefined) out.hole = excel.hole; else delete out.hole;
    }
    // (and where its first slice starts)
    if (excel.kind === 'pie' && given.firstSlice !== excel.firstSlice) {
      if (excel.firstSlice !== undefined) out.firstSlice = excel.firstSlice; else delete out.firstSlice;
    }
    // (the data labels: shown or not, what a pie's hold and their number format)
    if (given.kind === excel.kind) {
      out.series = out.series.map((sr, i) => {
        const was = given.series[i], theirs = excel.series[i];
        const changed = was && theirs ? LABEL_SETTINGS.filter((f) => was[f] !== theirs[f]) : [];
        if (!changed.length) return sr;
        const s: Series = { ...sr };
        for (const f of changed) { if (theirs[f] === undefined) delete s[f]; else Object.assign(s, { [f]: theirs[f] }); }
        return s;
      });
    }
    // (the second value axis wherever Excel was given one, xlsx-chart.ts: for a series on it, our copy with no settings of its own too)
    for (const k of ['x', 'y', 'y2'] as const) {
      const theirs = excel[k], was = given[k];
      if (k === 'y2' && (!theirs || !was)) continue;
      let axis: ChartAxis | undefined;
      for (const f of AXIS_SETTINGS) {
        if (JSON.stringify(was?.[f] ?? null) === JSON.stringify(theirs?.[f] ?? null)) continue;
        axis ??= { ...out[k] };
        if (theirs?.[f] === undefined) delete axis[f];
        else (axis as Record<string, unknown>)[f] = theirs[f];
      }
      if (axis) out[k] = axis;
    }
  }
  // (error bars go to Excel only on the charts and series it draws them for, errBarsXml: the
  // others keep ours)
  const writesErrors = !isChartEx(mine.kind) && mine.kind !== 'pie' && mine.kind !== 'radar';
  // (a series' name, a cell or typed text: as Excel's file has it, where Excel changed what it was given)
  const nameKey = (s: Series) => (nameIsRef(s) ? `ref:${s.name!.replace(/^=/, '').replace(/('(?:[^']|'')*'!)|\$/g, (_m, sheet?: string) => (sheet ? `${sheet.slice(1, -2).replace(/''/g, "'")}!` : '')).toUpperCase()}` : `text:${s.name ?? ''}`);
  out.series = out.series.map((was, i) => {
    const theirs = excel.series[i], gave = given?.series[i];
    let sr = was;
    if (theirs && gave && nameKey(gave) !== nameKey(theirs)) {
      const { name: _n, nameText: _t, ...rest } = was;
      sr = { ...rest, ...(theirs.name !== undefined ? { name: theirs.name } : {}), ...(theirs.nameText ? { nameText: true } : {}) };
    }
    if (!writesErrors || sr.sticks || !theirs || errorsKey(sr.errors) === errorsKey(theirs.errors)) return sr;
    const { errors: _was, ...rest } = sr;
    return theirs.errors ? { ...rest, errors: theirs.errors } : rest;
  });
  return out;
}

/**
 * A range moved where Excel moved its rows and columns: whole columns stay whole columns (and
 * whole rows whole rows), and an end taken out (or pushed past the sheet's end) comes in to the
 * nearest row or column left, as Excel shrinks a range; null when none of it is left.
 */
function movedRange(r: Range, m: Mover): Range | null {
  /** The first place from `from` towards `to` that is still there, where it is now (a long way: none). */
  const nearest = (map: (i: number) => number | null, from: number, to: number): number | null => {
    const step = from <= to ? 1 : -1;
    for (let i = from, n = 0; n <= 10_000; i += step, n++) {
      const got = map(i);
      if (got !== null) return got;
      if (i === to) break;
    }
    return null;
  };
  const allRows = r.r1 === 0 && r.r2 >= MAX_ROWS - 1, allCols = r.c1 === 0 && r.c2 >= MAX_COLS - 1;
  const row = (i: number) => m.row(i), col = (i: number) => m.col(i);
  const r1 = allRows ? 0 : nearest(row, r.r1, r.r2), r2 = allRows ? MAX_ROWS - 1 : nearest(row, r.r2, r.r1);
  const c1 = allCols ? 0 : nearest(col, r.c1, r.c2), c2 = allCols ? MAX_COLS - 1 : nearest(col, r.c2, r.c1);
  return r1 === null || c1 === null || r2 === null || c2 === null || r2 < r1 || c2 < c1 ? null : { r1, c1, r2, c2 };
}

/** A formula written for a range's top-left cell, moved with the range (null when a cell it points at was taken out). */
function movedHomeFormula(f: string, sheet: string, from: Range, to: Range, m: Mover): string | null {
  const text = f.startsWith('=') ? f : '=' + f;
  const out = moveFormula(text, sheet, { row: from.r1, col: from.c1 }, { row: to.r1, col: to.c1 }, m, true, 'own');
  return out === null ? null : f.startsWith('=') ? out : out.replace(/^=/, '');
}

/** How many cells a formula points at that were taken out. */
const brokenRefs = (f: string): number => f.split('#REF!').length - 1;

/**
 * What a formula written for the cell `at` says, whatever cell that is: its relative references as steps from there.
 * (Formulas compared by being written for one common cell can't be where that would point off the sheet.)
 */
function relativeText(f: string, at: { row: number; col: number }): string {
  const steps: number[] = [];
  const words = mapRefs(f, (r) => {
    if (r.broken) return r;
    const zero = (c: CellRef): CellRef => {
      steps.push(c.absRow || r.kind === 'cols' ? c.row : c.row - at.row, c.absCol ? c.col : c.col - at.col);
      return { ...c, row: 0, col: 0 };
    };
    return { ...r, a: zero(r.a), ...(r.b ? { b: zero(r.b) } : {}) };
  });
  return `${words}|${steps.join()}`;
}

/** A file's rules with the ones left out of it put back, each at its place in the whole list; one that is several now takes their places too. */
function putBack<T>(rules: T[], back: { at: number; rules: T[] }[]): T[] {
  const out: T[] = [];
  let next = 0, added = 0;
  for (const b of [...back].sort((x, y) => x.at - y.at)) {
    while (next < rules.length && out.length < b.at + added) out.push(rules[next++]);
    pushAll(out, b.rules);
    // (one whose cells are gone takes no place)
    added += b.rules.length - 1;
  }
  while (next < rules.length) out.push(rules[next++]);
  return out;
}

/**
 * A rule's formulas moved with each of its ranges. They are written for one cell (`homeOf`), and Excel may have moved
 * the ranges by different amounts, or a range and not the column its cells read: so each range has the formulas as its
 * own first cell reads them, moved from there. Ranges whose formulas still say the same go together in one part, and
 * the others in parts of their own. Null when a formula's places are not all known.
 */
function movedParts(ranges: Range[], homeOf: (ranges: Range[]) => { row: number; col: number }, texts: string[], sheet: string, m: Mover): { ranges: Range[]; texts: string[] }[] | null {
  /** The formulas as another cell reads them; null when that would point off the sheet. */
  const as = (fs: string[], from: { row: number; col: number }, to: { row: number; col: number }): string[] | null => {
    const out = fs.map((f) => shiftFormula(f, to.row - from.row, to.col - from.col));
    return out.some((f, i) => brokenRefs(f) > brokenRefs(fs[i])) ? null : out;
  };
  const home = homeOf(ranges);
  const found: { ranges: Range[]; texts: string[]; at: { row: number; col: number } }[] = [];
  /** The parts by what their formulas say, whatever cell they are written for (relativeText). */
  const alike = new Map<string, (typeof found)[number]>();
  const now = ranges.map((r) => movedRange(r, m));
  if (!now.some(Boolean)) return [];
  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i], to = now[i];
    if (!to) continue;
    // (from its first column still there: the columns its cells read are followed by where they are, not by how far the range moved)
    let col = r.c1;
    if (!(r.c1 === 0 && r.c2 >= MAX_COLS - 1)) while (col < r.c2 && m.col(col) === null) col++;
    const from = { row: r.r1, col }, at = { row: to.r1, col: to.c1 };
    const own = as(texts, home, from);
    if (!own) return null;
    const moved: string[] = [];
    for (const f of own) {
      const got = moveFormula(f, sheet, from, at, m, true, 'own');
      if (got === null) return null;
      moved.push(got);
    }
    const key = moved.map((f) => relativeText(f, at)).join('\u0000');
    const have = alike.get(key);
    if (have) { have.ranges.push(to); continue; }
    const part = { ranges: [to], texts: moved, at };
    found.push(part);
    alike.set(key, part);
  }
  // each part's formulas as its own home reads them (one that can't be: a part for each range)
  return found.flatMap((p) => {
    const at = homeOf(p.ranges), said = as(p.texts, p.at, at);
    if (said) return [{ ranges: p.ranges, texts: said }];
    return p.ranges.map((r) => ({ ranges: [r], texts: as(p.texts, p.at, { row: r.r1, col: r.c1 }) ?? p.texts }));
  });
}

/** Where a conditional formatting rule's formula is written for: the first row and first column of all its ranges (conditional.ts). */
const condFormatHome = (ranges: Range[]) => ({ row: minOf(ranges.map((r) => r.r1)), col: minOf(ranges.map((r) => r.c1)) });
/** And a data validation rule's: its first range's first cell (validation.ts). */
const validationHome = (ranges: Range[]) => ({ row: ranges[0].r1, col: ranges[0].c1 });

/**
 * A conditional formatting rule kept in our part, moved where Excel moved its cells (none when they were taken out):
 * more than one when its ranges' formulas no longer say the same thing.
 */
export function movedCondFormats(cf: CondFormat, sheet: string, m: Mover): CondFormat[] {
  if (m === STILL) return [cf];
  const ranges = cf.ranges.map((r) => movedRange(r, m)).filter((r): r is Range => !!r);
  if (!ranges.length) return [];
  if (cf.rule.kind !== 'formula') return [{ ...cf, ranges }];
  const rule = cf.rule, eq = rule.formula.startsWith('=');
  const parts = movedParts(cf.ranges, condFormatHome, [eq ? rule.formula : '=' + rule.formula], sheet, m);
  if (parts) return parts.map((p, i) => ({ ...cf, ...(i ? { id: newCondFormatId() } : {}), ranges: p.ranges, rule: { ...rule, formula: eq ? p.texts[0] : p.texts[0].replace(/^=/, '') } }));
  // (a formula whose places are not all known, such as a row of another sheet the grid doesn't list, stays as it was, never dropped)
  const corner = (list: Range[]): Range => { const { row, col } = condFormatHome(list); return { r1: row, c1: col, r2: row, c2: col }; };
  const formula = movedHomeFormula(rule.formula, sheet, corner(cf.ranges), corner(ranges), m) ?? rule.formula;
  return [{ ...cf, ranges, rule: { ...rule, formula } }];
}

/** A data validation rule kept in our part, moved where Excel moved its cells (as movedCondFormats). */
export function movedValidations(v: Validation, sheet: string, m: Mover): Validation[] {
  if (m === STILL) return [v];
  const ranges = v.ranges.map((r) => movedRange(r, m)).filter((r): r is Range => !!r);
  if (!ranges.length) return [];
  const isFormula = (t: string | undefined): t is string => !!t && (t.trim().startsWith('=') || v.kind === 'custom');
  const keys = (['value1', 'value2'] as const).filter((k) => isFormula(v[k]));
  if (!keys.length) return [{ ...v, ranges }];
  const texts = keys.map((k) => { const t = v[k]!.trim(); return t.startsWith('=') ? t : '=' + t; });
  const parts = movedParts(v.ranges, validationHome, texts, sheet, m);
  if (parts) return parts.map((p, i) => {
    const out: Validation = { ...v, ...(i ? { id: newValidationId() } : {}), ranges: p.ranges };
    keys.forEach((k, j) => { out[k] = v[k]!.trim().startsWith('=') ? p.texts[j] : p.texts[j].replace(/^=/, ''); });
    return out;
  });
  // (a formula whose places are not all known stays as it was, never dropped)
  const out: Validation = { ...v, ranges };
  for (const k of keys) out[k] = movedHomeFormula(v[k]!, sheet, v.ranges[0], ranges[0], m) ?? v[k];
  return [out];
}

/** Does a data validation rule's limit, list or formula use chemistry? */
export function validationUsesChemistry(v: Validation, chem: (formula: string) => boolean): boolean {
  const f = (t: string | undefined) => !!t && (t.trim().startsWith('=') || v.kind === 'custom') && chem('=' + t.trim().replace(/^=/, ''));
  return f(v.value1) || f(v.value2);
}

// ---------------------------------------------------------------- what only this program reads

/** What a cell held when saved, to tell on opening whether Excel changed it. */
export type Wrote = number | string | boolean | null;

export interface ModelCell {
  r: number;
  c: number;
  /** The value saved in the cell. */
  wrote: Wrote;
  /**
   * Formatting Excel can't hold, or was given differently: chemistry text, and for a structure
   * its own number format (its SMILES is written with a format that hides it).
   */
  fix?: { chem?: boolean | null; numFmt?: string | null; chemOff?: true };
  structure?: Contents;
  /** The structure's SMILES was saved shown, in the cell's own format (no picture could be made for it), so it is found anywhere in the sheet as it moved. */
  shown?: true;
  /** The molfile a structure was read from (an SD file's record), while the structure is unchanged, so it saves back as read. */
  source?: { molblock: string };
  /** A print of the picture saved for a structure, to tell on opening which structure a picture copied in Excel shows. */
  pic?: string;
  /** The generated subtotal formula, to recognize it only while it is unchanged. */
  subtotal?: string;
  /** A formula using chemistry, saved as its value. */
  formula?: string;
  /**
   * What the cells that formula reads by a relative row held when saved (readsKey), and the first other cells of its own
   * row (rowKey), each as a number: where those are on opening tells how Excel moved the formula.
   */
  reads?: number;
  /** The blocks it reads by whole columns and defined names, as saved (sheet, first row and column, last row and column); only for one that uses a name. */
  wide?: [string, number, number, number, number][];
  row?: number;
  /** The rows and columns of the block a legacy array formula (Ctrl+Shift+Enter) fills. */
  array?: [number, number];
  /** The last row and column of the array it spilled (its other cells were saved as values). */
  spill?: [number, number];
  /** The values saved in those other cells, row by row (its own cell left out), to tell on opening which ones Excel changed. */
  spillWrote?: Wrote[];
  /** For an array of more than 100,000 cells, in place of spillWrote: a number for each of those values (spillHash), as base64 text. */
  spillHashes?: string;
  /** Worked out by its property column. */
  computed?: true;
  /** Data > Data Types > Compound: the cell's card (Excel is given the compound's name). */
  compound?: CompoundCard;
  /** A structure saved as a ChemDraw object: a print of its ChemDraw data, to tell whether it was changed in ChemDraw from Excel. */
  cdx?: string;
}

export interface ModelSheet {
  name: string;
  /** The sheet's sheetId in the file (Excel keeps it when a sheet is renamed or moved). */
  id?: number;
  /**
   * The columns and rows this part points at, as the sheet's hidden name lists them: where Excel
   * moved them is found from the name (see xlsx-relocate.ts).
   */
  grid?: Grid;
  cells: ModelCell[];
  /**
   * What the cells chemistry formulas read held when saved, each as its row, its column, its value as a number (spillHash)
   * and how many cells of the workbook held the same: a cell cut and pasted in Excel is told by them (cutAway).
   */
  held?: [number, number, number, number][];
  /**
   * What the other cells of each column with a chemistry formula held when saved: the column, their rows, and each value as a
   * number (spillHash). One of those values in the formula's cell on opening came there by a sort, not by typing over it. A
   * column with too many has none (nor has a file saved before this was written): what came there is then not known.
   */
  beside?: [number, number[], number[]][];
  defs: { col: number; def: ColumnDef }[];
  /** Columns formatted as chemistry. */
  chemCols: number[];
  /** Columns and rows with Formula Style set off on purpose (a setting Excel's file can't hold). */
  chemOffCols?: number[];
  chemOffRows?: number[];
  filter: Filter | null;
  /**
   * The filter hid rows when saved. A filter Excel can't write (a substructure) goes to Excel with
   * no conditions, as Excel writes one after Clear Filter; Clear Filter also shows every row, so
   * rows no longer hidden say it was cleared there.
   */
  filterHid?: true;
  /**
   * Its substructure conditions went to Excel with their mark (SUBSTRUCTURE_FILTER_MARK). A file saved
   * before the mark gave Excel no column for them: there a column Excel has nothing for is not one
   * cleared in Excel (filterHid tells that).
   */
  filterMarked?: true;
  /** The last row the filter was given to Excel with, past its own where data below was taken in: another one there now was put there in Excel. */
  filterTo?: number;
  /** Rows a filter left out that is not on the sheet any more (Advanced Filter, in place), as runs: Excel's file says only that they are hidden. */
  leftOut?: [number, number][];
  /** The blocks Advanced Filter copied to, so the next copy to one replaces all of it. */
  extracts?: CopiedBlock[];
  /** Rows grown to fit (Excel is given them as set heights), with their heights in pixels: they keep fitting here. */
  autoRows?: [number, number][];
  /** Rows Excel had fitted itself (given back to it as set heights), with their heights in pixels: fitted rows again here. */
  fitRows?: [number, number][];
  /** Conditional formatting and tables as this program holds them (Excel's own copy can't say everything). */
  condFormats?: CondFormat[];
  /** (worked out on opening, never saved) Where each of them goes among the sheet's rules, when damaged ones were taken out. */
  condFormatsAt?: number[];
  /**
   * The conditional formatting rules (by id) and the data validation rules left out of Excel's copy
   * because their formulas use chemistry, which Excel can't work out (a validation rule would turn
   * every entry away there): put back on opening.
   */
  cfLeftOut?: number[];
  /** Excel was given what only its 2010 copies of rules say (a data bar's Automatic limits, 3 Stars); unset in files saved before. */
  cfX14?: true;
  /** In a workbook counting from 1904, date limits in filters and rules went to Excel by that count; unset in files saved before. */
  limits1904?: true;
  validationsLeftOut?: Validation[];
  /** Where each of those was among the sheet's rules (the first rule on a cell is the one that holds). */
  validationsLeftOutAt?: number[];
  tables?: TableDef[];
  charts?: Chart[];
  /**
   * The box and whisker charts (by id) given to Excel with their labels' outer levels: one with none in the file now had
   * them taken away there. Files saved before were given none, so there it says nothing.
   */
  boxLevels?: number[];
  /** A dashboard sheet: Excel was given a stand-in (charts and cells), this is the dashboard itself. */
  dashboard?: Dashboard;
  /** The stand-in's cells and the values they were saved with, to tell cells added or changed in Excel. */
  standIn?: [number, Wrote][];
  /** The stand-in's charts as Excel was given them, to tell them from charts added in Excel (by their data, not only their names). */
  tileCharts?: Chart[];
  /** Data tables and PivotTables as this program holds them (with their ids, which charts point at). */
  dataTables?: DataTable[];
  pivots?: PivotTable[];
  /** Each PivotTable's block source as written, its last row (cut down to its records), by the PivotTable's name. */
  pivotEnds?: Record<string, number>;
  /** The PivotTables' number formats are in Excel's parts (unset in files saved before). */
  pivotFormats?: boolean;
  /** The names of the sheet's own that a table on it has too: a source with the sheet before it, Data!Runs, is then the name. */
  namesOfTables?: string[];
}

interface Model {
  app: 'Chem Illustrator';
  version: 1;
  drawingStyle: DocStyle;
  sheets: ModelSheet[];
  /** The hidden sheet holding drop-down lists too long for Excel to hold typed, and each list as typed here, by the range it was given. */
  listSheet?: string;
  /** Its sheetId, so a sheet of the workbook renamed to its name and hidden in Excel is not taken for it (files saved before: by name). */
  listSheetId?: number;
  lists?: { ref: string; text: string }[];
  /** Custom views as this program holds them (Excel's copy can't say which rows each hides, or its print settings). */
  customViews?: CustomView[];
  /** Data > Get Data: the queries and their steps (Excel is given the tables they loaded). */
  queries?: Query[];
  /** Workbook.autoChem: formulas in typed text shown as chemistry (unset in older files: on). */
  autoChem?: boolean;
  /** Names with references that have no $ stand for other cells in each formula using them, as in Excel (unset in older files, which had them as fixed cells). */
  relativeNames?: boolean;
}

// ---------------------------------------------------------------- writing: styles

class Styles {
  /** The body font of the workbook's theme: cells with no font of their own. */
  private minor: string;
  private fonts: string[];
  /** Number formats the file read had as its own though they are a built-in one's code (m/d/yyyy from a German Excel). */
  private ownCodes: Set<string>;
  /** The numbers of the currency formats the file read used without saying their codes (MONEY_FORMATS). */
  private money: Map<string, number>;
  /** Named cell styles kept from the file read, by the name cells know them by. */
  private keptNamed = new Map<string, NamedCellStyle>();
  /** Named cell styles (Good, Heading 1…): the base formats cells point at, by name. */
  private named = new Map<string, number>();
  private namedXfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>'];
  private normalName: string;

  /**
   * `normal` is the look of style 0 (the workbook's Normal style, when it isn't the plain look
   * here), with its font as the file had it in `kept`.
   */
  constructor(private theme: WorkbookTheme | null = null, private normal: CellStyle = {}, kept: ExcelStyles = {}, private themeLinks = true) {
    this.minor = themeOf(theme).minor;
    this.ownCodes = new Set(kept.numFmts);
    this.money = new Map(Object.entries(kept.moneyFmts ?? {}));
    this.normalName = kept.normalName ?? 'Normal';
    this.fonts = [Object.keys(normal).length && kept.normalFont ? (themeLinks ? kept.normalFont : unthemed(kept.normalFont, normal.color, normal.font)) : `<font><sz val="11"/><color theme="1"/><name val="${xml(this.minor)}"/><family val="2"/><scheme val="minor"/></font>`];
    if (Object.keys(normal).length) {
      // style 0 (and the Normal style's base format) in that look: the plain look is a style of its own
      this.byKey.clear();
      this.xfs.length = 0;
      this.xf(normal);
      this.namedXfs[0] = this.xfs[0].replace(/ xfId="\d+"/, '');
    }
    // the file's named cell styles, all of them (Excel's Cell Styles gallery keeps those no cell uses), as it had them
    for (const k of kept.named ?? []) {
      const key = namedStyleKey(k.name, k.builtinId);
      if (this.named.has(key)) continue;
      const { font, fill, border } = this.parts(k.look);
      const align = this.alignment(k.look);
      this.namedXfs.push(`<xf numFmtId="${this.numFmt(k.look.numFmt)}" fontId="${font}" fillId="${fill}" borderId="${border}"${k.apply}${align ? `>${align}</xf>` : '/>'}`);
      this.named.set(key, this.namedXfs.length - 1);
      this.keptNamed.set(key, k);
    }
  }

  private fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  private borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
  private formats = new Map<string, number>();
  private xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  private byKey = new Map<string, number>([[xfKey({}), 0]]);
  private dxfs: string[] = [];

  /** The number of a highlight look (conditional formatting). */
  dxf(l: CfLook): number {
    return this.index(this.dxfs, dxfXml(l));
  }

  /** The number of a differential format kept from Excel's file, as its element (a sort by color's). */
  keptDxf(el: string): number {
    return this.index(this.dxfs, el);
  }

  private index(list: string[], item: string): number {
    const i = list.indexOf(item);
    if (i >= 0) return i;
    list.push(item);
    return list.length - 1;
  }

  private numFmt(code: string | undefined): number {
    if (!code || /^general$/i.test(code)) return 0;
    // a built-in format by its number (Excel shows the short date, 14, as the reader's system has it), unless the file had the code as its own
    if (!this.ownCodes.has(code)) for (const [id, c] of Object.entries(BUILTIN_FORMATS)) if (c === code) return Number(id);
    const money = this.money.get(code);
    if (money !== undefined) return money;
    let id = this.formats.get(code);
    if (id === undefined) { id = 164 + this.formats.size; this.formats.set(code, id); }
    return id;
  }

  /** The number of a number format's code. */
  numberFormat(code: string): number {
    return this.numFmt(code);
  }

  /** The style index for a cell's formatting. */
  xf(st: CellStyle | undefined): number {
    const s = st ?? {};
    const key = xfKey(s) + (s.unlocked ? '|unlocked' : '') + (s.formulaHidden ? '|hidden' : '');
    const got = this.byKey.get(key);
    if (got !== undefined) return got;
    const { font, fill, border } = this.parts(s);
    const fmt = this.numFmt(s.numFmt);
    const align = this.alignment(s);
    const xfId = s.cellStyle ? this.namedStyle(s.cellStyle) : 0;
    const protection = cellProtectionXml(s);
    const x = `<xf numFmtId="${fmt}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="${xfId}"` +
      `${fmt ? ' applyNumberFormat="1"' : ''}${font ? ' applyFont="1"' : ''}${fill ? ' applyFill="1"' : ''}${border ? ' applyBorder="1"' : ''}` +
      `${align || protection ? `${align ? ' applyAlignment="1"' : ''}${protection ? ' applyProtection="1"' : ''}>${align}${protection}</xf>` : '/>'}`;
    this.xfs.push(x);
    const i = this.xfs.length - 1;
    this.byKey.set(key, i);
    return i;
  }

  /** A look's alignment element ('' when it has none). */
  private alignment(s: CellStyle): string {
    // Excel's own alignment where it still shows as this one (centered across the selection…)
    const ex = s.excel;
    const keptH = ex?.horizontal && (SHOWN_H[ex.horizontal] ?? undefined) === s.align ? ex.horizontal : undefined;
    // an indent needs the text aligned to a side (left when it isn't set)
    const horizontal = keptH ?? s.align ?? (s.indent ? 'left' : undefined);
    const vertical = s.valign === 'middle' ? (ex?.vertical ?? 'center') : s.valign === 'top' ? 'top' : undefined;
    return horizontal || vertical || s.wrap || s.rotate || ex?.shrinkToFit || ex?.readingOrder
      ? `<alignment${horizontal ? ` horizontal="${horizontal}"` : ''}${vertical ? ` vertical="${vertical}"` : ''}${s.rotate ? ` textRotation="${textRotation(s.rotate)}"` : ''}${s.wrap ? ' wrapText="1"' : ''}${s.indent && horizontal !== 'center' ? ` indent="${s.indent}"` : ''}` +
        `${ex?.shrinkToFit ? ' shrinkToFit="1"' : ''}${ex?.readingOrder ? ` readingOrder="${ex.readingOrder}"` : ''}/>`
      : '';
  }

  /** The font, fill and border numbers for a look. */
  private parts(s: CellStyle): { font: number; fill: number; border: number } {
    // a font as the file had it (an outline, a shadow, its family and character set, a theme
    // colour), while the cell's font looks as it did
    // (its links to the theme's colours or heading font only while the theme written is the one read,
    // else fixed as the cell shows them, the rest of the font kept: review F2-R03, F2b-R07)
    const keptFont = s.excel?.font && s.excel.font.key === fontLook(s) ? (this.themeLinks ? s.excel.font.xml : unthemed(s.excel.font.xml, s.color, s.font)) : null;
    // struck through, lowered or raised: from the Font group (strike, pos), or kept from the file
    const va = vertOf(s);
    const font = keptFont ? this.index(this.fonts, keptFont) : fontLook(s) !== fontLook(this.normal)
      ? this.index(this.fonts, `<font>${s.bold ? '<b/>' : ''}${s.italic ? '<i/>' : ''}${strikeOf(s) ? '<strike/>' : ''}${s.underline ? uXml(s.excel?.u) : ''}` +
        `${va ? `<vertAlign val="${xmlAttr(va)}"/>` : ''}<sz val="${cellSize(s.size)}"/>` +
        `${s.color ? `<color rgb="FF${hex6(s.color)}"/>` : '<color theme="1"/>'}<name val="${xml(s.font ?? this.minor)}"/><family val="2"/>${s.font ? '' : '<scheme val="minor"/>'}</font>`)
      : 0;
    // a patterned fill as it was, while it still shows its color
    const p = s.excel?.pattern;
    const fill = p && (p.fg ?? p.bg) === s.fill
      ? this.index(this.fills, `<fill><patternFill patternType="${xmlAttr(p.type)}">${p.fg ? `<fgColor rgb="FF${hex6(p.fg)}"/>` : ''}${p.bg ? `<bgColor rgb="FF${hex6(p.bg)}"/>` : ''}</patternFill></fill>`)
      : s.fill ? this.index(this.fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${hex6(s.fill)}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    const side = (name: Side) => {
      const b = s.borders?.[name];
      // Excel's own border style where it still shows as this one (hair as thin…)
      const was = s.excel?.borders?.[name];
      return b ? `<${name} style="${was && BORDER_STYLES[was] === b.style ? was : borderName(b.style)}"><color rgb="FF${hex6(b.color ?? '#000000')}"/></${name}>` : `<${name}/>`;
    };
    const border = s.borders && Object.keys(s.borders).length
      ? this.index(this.borders, `<border>${side('left')}${side('right')}${side('top')}${side('bottom')}<diagonal/></border>`)
      : 0;
    return { font, fill, border };
  }

  /** The base format of a named cell style (Excel's cellStyleXfs), added the first time it is used. */
  private namedStyle(name: string): number {
    if (this.named.has(name)) return this.named.get(name)!;
    const def = cellStyleNamed(name);
    if (!def) return 0;
    let i = this.named.get(def.name);
    if (i !== undefined) return i;
    const look = { ...cellStylePatch(def.name, this.theme), borders: cellStyleBorders(def.name, this.theme) } as CellStyle;
    const { font, fill, border } = this.parts(look);
    const fmt = this.numFmt(look.numFmt);
    this.namedXfs.push(`<xf numFmtId="${fmt}" fontId="${font}" fillId="${fill}" borderId="${border}"${def.group === 'Number Format' ? ' applyFont="0" applyFill="0" applyBorder="0" applyAlignment="0" applyProtection="0"' : ' applyAlignment="0" applyProtection="0"'}/>`);
    i = this.namedXfs.length - 1;
    this.named.set(def.name, i);
    return i;
  }

  toXml(): string {
    const fmts = [...this.formats].map(([code, id]) => `<numFmt numFmtId="${id}" formatCode="${xml(code)}"/>`).join('');
    return `${HEAD}<styleSheet xmlns="${MAIN}">` +
      (this.formats.size ? `<numFmts count="${this.formats.size}">${fmts}</numFmts>` : '') +
      `<fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts>` +
      `<fills count="${this.fills.length}">${this.fills.join('')}</fills>` +
      `<borders count="${this.borders.length}">${this.borders.join('')}</borders>` +
      `<cellStyleXfs count="${this.namedXfs.length}">${this.namedXfs.join('')}</cellStyleXfs>` +
      `<cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs>` +
      `<cellStyles count="${this.named.size + 1}"><cellStyle name="${xmlAttr(this.normalName)}" xfId="0" builtinId="0"/>${[...this.named].map(([n, i]) => {
        const k = this.keptNamed.get(n);
        return k ? `<cellStyle name="${xmlAttr(k.name)}" xfId="${i}"${k.builtinId !== undefined ? ` builtinId="${k.builtinId}"` : ''}${k.attrs}/>` : `<cellStyle name="${xmlAttr(n)}" xfId="${i}" builtinId="${cellStyleNamed(n)!.builtinId}"/>`;
      }).join('')}</cellStyles>` +
      `<dxfs count="${this.dxfs.length}">${this.dxfs.join('')}</dxfs><tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/></styleSheet>`;
  }
}

/**
 * The name cells here know a named cell style by: a built-in one's own (Heading 1, whatever the
 * file's language called it), else the file's.
 */
function namedStyleKey(name: string, builtinId: number | undefined): string {
  return (cellStyleNamed(name) ?? (builtinId !== undefined ? CELL_STYLES.find((d) => d.builtinId === builtinId) : undefined))?.name ?? name;
}

/** What makes two cell looks the same style in the file (an empty look is style 0). */
function xfKey(s: CellStyle): string {
  return JSON.stringify([s.bold, s.italic, s.underline, s.strike, s.pos, s.color, s.fill, s.font, s.size, s.align, s.valign, s.wrap, s.numFmt, s.borders, s.indent, s.rotate, s.cellStyle, s.excel]);
}

function borderName(b: BorderStyle): string {
  return b === 'dashed' ? 'dashed' : b === 'dotted' ? 'dotted' : b;
}

/** Text cut to what an Excel cell holds (never inside a surrogate pair). */
function excelCellText(t: string): string {
  if (t.length <= MAX_CELL_TEXT) return t;
  const c = t.charCodeAt(MAX_CELL_TEXT - 1);
  return t.slice(0, c >= 0xd800 && c <= 0xdbff ? MAX_CELL_TEXT - 1 : MAX_CELL_TEXT);
}

export { excelLimitNote } from './sheet-sniff';

/** Shared strings: each text once; chemistry text (C9H8O4) with its numbers lowered. */
class Strings {
  private list: string[] = [];
  private byKey = new Map<string, number>();
  count = 0;

  constructor(private minor = 'Calibri', private themeLinks = true) {}

  /** A text's number; `runs` (part of it bold…) over the cell's look `style`. */
  index(text: string, chem: boolean, runs?: TextRun[], style?: CellStyle): number {
    this.count++;
    const pieces = chem ? chemPieces(text) : null;
    const chemRich = !!pieces && pieces.some((p) => p.pos !== 'base' || p.italic);
    // (the runs are the cell's, already checked against its typing: text that reads as a number, kept as text
    // with an apostrophe, keeps its runs when they join to this text)
    const fit = runs?.length && runs.map((r) => r.text).join('') === text ? runs : undefined;
    // (everything of the cell's look a run is written with: see runLook and runShown)
    const look = [style?.bold, style?.italic, style?.underline, style?.color, style?.size, style?.font, style?.strike, style?.pos, style?.underline ? style?.excel?.u : undefined];
    const key = fit ? '2' + JSON.stringify([text, chem, fit, ...look]) : chemRich ? '1' + JSON.stringify([text, ...look]) : '0' + text;
    const got = this.byKey.get(key);
    if (got !== undefined) return got;
    const t = (s: string) => `<t${/^\s|\s$|\n/.test(s) ? ' xml:space="preserve"' : ''}>${xml(excelEscape(s))}</t>`;
    if (fit) {
      // each run with its whole look, as Excel writes them (a run's look doesn't fall back to its cell's)
      const looks = looksOf(text, fit);
      if (pieces) {
        let i = 0;
        for (const p of pieces) for (let j = 0; j < p.text.length; j++, i++) {
          looks[i] = { ...looks[i], ...(p.pos !== 'base' && !looks[i].pos ? { pos: p.pos } : {}), ...(p.italic && looks[i].italic === undefined ? { italic: true } : {}) };
        }
      }
      const merged = runsFrom(text, looks) ?? [{ text }];
      this.list.push(`<si>${merged.map((r) => `<r>${this.runXml(style, r)}${t(r.text)}</r>`).join('')}</si>`);
    } else {
      // a lowered or raised piece with its cell's whole look as well: Excel fills a run's missing
      // font and size with its own defaults (11 pt), not the cell's
      this.list.push(chemRich
        ? `<si>${pieces!.map((p) => `<r>${p.pos !== 'base' || p.italic ? this.runLook(lookOver(style, { ...(p.italic ? { italic: true } : {}), ...(p.pos !== 'base' ? { pos: p.pos } : {}) })) : ''}${t(p.text)}</r>`).join('')}</si>`
        : `<si>${t(text)}</si>`);
    }
    this.byKey.set(key, this.list.length - 1);
    return this.list.length - 1;
  }

  /** A run's rPr: as the file had it while the run still looks so, else from its look. */
  private runXml(style: CellStyle | undefined, r: TextRun): string {
    if (r.xr) {
      try {
        const k = JSON.parse(r.xr) as { x: string; k: string };
        if (k.k === runShown(style, r)) { if (this.themeLinks) return k.x; const l = lookOver(style, r); return unthemed(k.x, l.color, l.font); }
        // (lowered, raised or slanted by Formula Style, which is on still: its rPr with that added)
        const added = `${r.italic && !/<i[ /]/.test(k.x) ? '<i/>' : ''}${r.pos && r.pos !== 'base' && !k.x.includes('<vertAlign') ? `<vertAlign val="${r.pos === 'sub' ? 'subscript' : 'superscript'}"/>` : ''}`;
        const plain = { ...r, ...(added.includes('<vertAlign') ? { pos: undefined } : {}), ...(added.includes('<i/>') ? { italic: undefined } : {}) };
        if (added && k.k === runShown(style, plain)) { const l = lookOver(style, r), x = k.x.replace('</rPr>', `${added}</rPr>`); return this.themeLinks ? x : unthemed(x, l.color, l.font); }
      } catch { /* written from its look */ }
    }
    return this.runLook(lookOver(style, r));
  }

  private runLook(l: ReturnType<typeof lookOver<CellStyle>>): string {
    return `<rPr>${l.bold ? '<b/>' : ''}${l.italic ? '<i/>' : ''}${l.strike ? '<strike/>' : ''}${l.underline ? uXml(l.ukind ?? l.excel?.u) : ''}` +
      `${l.pos ? `<vertAlign val="${l.pos === 'sub' ? 'subscript' : 'superscript'}"/>` : ''}<sz val="${cellSize(l.size)}"/>` +
      `${l.color ? `<color rgb="FF${hex6(l.color)}"/>` : '<color theme="1"/>'}<rFont val="${xmlAttr(l.font ?? this.minor)}"/><family val="2"/>${l.font ? '' : '<scheme val="minor"/>'}</rPr>`;
  }

  toXml(): string {
    return `${HEAD}<sst xmlns="${MAIN}" count="${this.count}" uniqueCount="${this.list.length}">${this.list.join('')}</sst>`;
  }
}

// ---------------------------------------------------------------- writing

/** Rows and columns as pixel positions, for placing pictures (exported for its tests). */
export class Axis {
  private starts: number[] = [0];
  /** `last`: the sheet's last row or column (an anchor never goes past it: Excel refuses one that does). */
  constructor(private size: (i: number) => number, private last: number) {}
  start(i: number): number {
    while (this.starts.length <= i) this.starts.push(this.starts[this.starts.length - 1] + this.size(this.starts.length - 1));
    return this.starts[i];
  }
  /** The row or column a position falls in (hidden ones skipped), and how far into it. */
  at(px: number, from: number): { i: number; off: number } {
    let i = Math.min(from, this.last);
    while (i < this.last && this.start(i + 1) <= px) i++;
    // (an object reaching past the sheet's end, over hidden or default-sized rows and columns
    // there: it ends in the last one, no further than that one's edge)
    return { i, off: Math.max(0, Math.min(px - this.start(i), this.size(i))) };
  }
  /**
   * Where an object `len` long, `d` into row or column `i`, starts and ends. One reaching past the
   * sheet's end is moved back to end at its edge, as Excel moves it (never past the last row or
   * column, and never shrunk).
   */
  place(i: number, d: number, len: number): { from: { i: number; off: number }; to: { i: number; off: number }; pos: number } {
    const home = Math.min(Math.max(0, i), this.last);
    let pos = this.start(home) + Math.max(0, Number.isFinite(d) ? d : 0);
    const span = Math.max(0, Number.isFinite(len) ? len : 0);
    // (an offset past its own row or column's edge, or in a hidden one: counted on into the next)
    let from = this.at(pos, home);
    const to = this.at(pos + span, from.i);
    // (one ending before the last row or column fits: the sheet's end, a million rows down, is
    // worked out only for one that reaches it, not on every save of a sheet with a chart)
    if (to.i < this.last) return { from, to, pos };
    const end = this.start(this.last) + this.size(this.last);
    if (pos + span > end) {
      pos = Math.max(0, end - span);
      from = this.at(pos, 0);
    }
    return { from, to: this.at(pos + span, from.i), pos };
  }
}

/** Save a workbook as an Excel file. */
/**
 * Save a workbook as Excel's. With `macros` it is a macro-enabled workbook (.xlsm), carrying the
 * VBA project it was opened with, untouched.
 */
/** `opts.whole`: text longer than an Excel cell holds is kept whole, for a copy only Chemweave reads back. */
export async function writeXlsx(book: Workbook, deps: XlsxPictures, opts: { macros?: boolean; undated?: boolean; notes?: string[]; whole?: boolean } = {}): Promise<Uint8Array> {
  // a sheet name Excel refuses (however it was made) is put right in a copy, and the formulas that use it follow
  const fixes: [number, string][] = [];
  const names = book.sheets.map((s) => s.name);
  names.forEach((n, i) => {
    const others = names.filter((_, j) => j !== i);
    if (sheetNameProblem(n, others.slice(0, i))) fixes.push([i, (names[i] = fixSheetName(n, others))]);
  });
  if (!fixes.length) return writeBook(book, deps, opts);
  // (the notes are said from this first pass: the copy keeps the ChemDraw objects it wrote, so the
  // second doesn't write them again; each note is said once)
  const copy = (await readXlsx(await writeBook(book, deps, opts))).book;
  // (with what works out chemistry, and the very structures it has answers for: read again they have new ids, whose answers
  // aren't there yet, and the renaming would leave #BUSY! or #VALUE! where the structures' values and the formulas of them were)
  copy.chem = book.chem;
  const fitted = copy.sheets.map((sh) => [...sh.fittedRows]);
  copy.build(() => {
    copy.sheets.forEach((sh, i) => {
      for (const [k, c] of [...sh.cells]) {
        const own = c.structure && book.sheets[i].cells.get(k)?.structure;
        if (own) sh.setCell(rowOf(k), colOf(k), { ...c, structure: own });
      }
    });
    for (const [i, name] of fixes) copy.sheets[i].rename(name);
    // (setting a cell takes its row's fit off)
    copy.sheets.forEach((sh, i) => { for (const [r, px] of fitted[i]) sh.setFittedRow(r, px); });
  });
  return writeBook(copy, deps, opts);
}

async function writeBook(book: Workbook, deps: XlsxPictures, opts: { macros?: boolean; undated?: boolean; notes?: string[]; whole?: boolean }): Promise<Uint8Array> {
  const pkg = new Package();
  const vba = opts.macros ? book.macros : null;
  // theme links in fonts kept from the file hold while the theme written is the file's (or, with none, Excel's own still)
  const themeLinks = book.kept?.theme ? book.kept.theme.look === JSON.stringify(book.theme) : !book.theme;
  const styles = new Styles(book.theme, book.normalStyle, book.excelStyles, themeLinks);
  const strings = new Strings(themeOf(book.theme).minor, themeLinks);
  const model: Model = { app: 'Chem Illustrator', version: 1, drawingStyle: book.drawingStyle, sheets: [], autoChem: book.autoChem, ...(book.customViews.length ? { customViews: book.customViews } : {}), ...(book.queries.length ? { queries: book.queries } : {}), relativeNames: true };
  const sheetEntries: string[] = [];
  const filterNames: string[] = [];
  const printTitleNames: string[] = [];
  const gridNames: string[] = [];
  /** Each sheet's part, to write its grid once every part is known. */
  const gridSheets: { ms: ModelSheet; name: string; si: number; keys: Set<number>; at: (k: number) => Wrote }[] = [];
  let imageNo = 0, drawingNo = 0, tableNo = 0, chartNo = 0, notesNo = 0, pivotNo = 0, vmlNo = 0;
  // embedded objects kept from the file read (their parts are numbered across the workbook)
  const oleState: OleWriteState = { embedNo: 0, mediaNo: 0 };
  /** The file of each picture on the sheets, by the picture. */
  const mediaOf = new Map<string, string>();
  // ChemDraw objects built for cells, by the structure's drawing (structurePrint: the same drawing in
  // several cells or sheets, also one read back from a file once per cell, is built once, with any
  // photos encoded into its EMF); each structure's print is worked out once
  const chemdrawFor = new Map<string, { cdx: Uint8Array; emf: Uint8Array; w: number; h: number } | null>();
  const printOf = new Map<number, string>();
  const drawingPrint = (st: Structure): string => {
    let print = printOf.get(st.id);
    if (print === undefined) printOf.set(st.id, print = structurePrint(st.contents, true));
    return print;
  };
  // the pictures of structures, by drawing and size: one on several sheets is drawn once and saved once
  const pictureFor = new Map<string, string>();
  /** The print of each of those pictures, by its place in the file. */
  const picturePrints = new Map<string, string>();
  // (a picture that could not be made, by the same key: asked for once)
  const pictureFailed = new Set<string>();
  const pivotCaches: string[] = [];
  /** Kept pivot caches written so far, with their numbers: PivotTables that shared one still do. */
  const keptCaches = new Map<KeptPivotCache, number>();
  const sourcePrints = new Map<string, number>();
  let anyDynamic = false;
  // (whether any cell still points at a rich value: none, and the rich values' parts aren't written)
  let anyRich = false;
  // (the rich values cut down to the ones cells still point at, and the cells' pointers renumbered to match)
  const richUsed = new Set<number>();
  if (book.excel?.richValues) for (const sh of book.sheets) for (const cell of sh.cells.values()) { const p = pointerOf(cell); if (p !== undefined) richUsed.add(p); }
  const richPruned = book.excel?.richValues ? pruneRichValues(book.excel.richValues, richUsed) : null;
  // the data connections kept from the file, and the query tables written that use them
  const connectionsKept = !!book.kept?.trees?.some((t) => t.type === KEPT_FEATURE_REL.connections);
  const queryParts = new Set<string>();
  // formulas, which Excel is asked to work out again on opening (unless they have the values Excel saved)
  let anyFormula = false;
  // calls to defined names (LAMBDA ones) are dynamic array formulas in Excel
  const lambdaNames = new Set(book.names.map((n) => n.name.toUpperCase()));
  // (and a name that stands for more than one cell, used as a value or for its rows' numbers, is an array)
  const blockNames = namesOfBlocks(book.names);
  /** Whether a cell's formula goes to Excel as a dynamic array formula. */
  const spillsIn = (s: Sheet, k: number, input: string): boolean => !!s.spills.get(k) || s.spillWanted.has(k) || isDynamicWith(input, blockNames) || callsName(input, lambdaNames) || !!s.cells.get(k)?.dynamic;
  const nameCase = book.nameCase();
  const persons = new Persons(book.excel?.persons);
  // (threaded comments' ids, each used once in the workbook)
  const usedIds = new Set<string>();
  // Excel's own values for formulas this program can't work out, while they still hold
  // (the blocks of legacy array formulas that fill none here, each worked out once)
  const freeBlock = blockFinder();
  const saved = fileValues(book, freeBlock);
  pkg.defaultType('png', 'image/png');
  // drop-down lists Excel can't hold typed (too long, or an item with a comma): their items on a hidden sheet, as Excel does itself
  const lists: { ref: string; text: string; items: string[] }[] = [];
  let listSheet = 'Lists';
  for (let k = 2; book.sheets.some((s) => s.name.toLowerCase() === listSheet.toLowerCase()); k++) listSheet = `Lists (${k})`;
  const longList = (text: string): string => {
    const had = lists.find((l) => l.text === text);
    if (had) return had.ref;
    const items = typedListItems(text);
    const col = colName(lists.length);
    const ref = `${quoteSheet(listSheet)}!$${col}$1:$${col}$${Math.max(1, items.length)}`;
    lists.push({ ref, text, items });
    return ref;
  };

  // (a function of the workbook's own is no newer one of Excel's, though a formula in the file calls Excel's of its spelling: ANCHORARRAY, that A1# is saved with)
  const prefixes = new Map(book.excelPrefixes);
  for (const n of book.names) prefixes.delete(n.name.toUpperCase());
  const chemFormula = chemistryTest(book);
  for (let si = 0; si < book.sheets.length; si++) {
    const own = book.sheets[si];
    /** The sheet's formulas use chemistry (its own names first, then the workbook's). */
    const chemHere = (f: string) => chemFormula(f, own);
    // (a conditional-format or validation formula, without its =, as Excel saves it: LET's and
    // LAMBDA's names with _xlpm., newer functions with _xlfn.; @ is how Excel works these out anyway)
    const ruleFormula = (f: string) => excelFunctionNames(fileFormula(f, false, EXCEL_FUNCTIONS), prefixes);
    // a dashboard goes to Excel as a stand-in sheet of charts and cells
    const standIn = own.dashboard ? dashboardStandIn(book, own) : null;
    const s = standIn?.sheet ?? own;
    const path = `xl/worksheets/sheet${si + 1}.xml`;
    const ms: ModelSheet = { name: s.name, id: si + 1, cells: [], defs: [...s.colDefs].map(([col, def]) => ({ col, def })), chemCols: [], filter: s.filter };
    if (s.filter && hidesRows(s, s.filter)) ms.filterHid = true;
    if (s.filter && Object.values(s.filter.conditions).some((c) => c?.kind === 'substructure')) ms.filterMarked = true;
    // (those of an AutoFilter with a condition are told by the condition, unless a folded group hides rows among them too)
    const filtered = s.filter && Object.keys(s.filter.conditions).length ? s.filterRows() : null;
    const inFilter = filtered && !foldedSpans(s, 'row').some((g) => g.from <= filtered.r2 && g.to >= filtered.r1) ? filtered : null;
    const leftOut = runsIn([...s.hiddenRows].filter(([r, by]) => by === 'filter' && !(inFilter && r >= inFilter.r1 && r <= inFilter.r2)).map(([r]) => r));
    if (leftOut.length) ms.leftOut = leftOut;
    if (s.extracts.length) ms.extracts = s.extracts;
    if (book.date1904) ms.limits1904 = true;
    /** A number of a filter or a rule on these cells, as the file holds it (a date counted from 1904). */
    const limitIn = limitShift(s, book.date1904, -1);
    if (s.condFormats.length) ms.condFormats = s.condFormats;
    // (a query table's part is in the file already)
    if (s.tables.length) ms.tables = s.tables.map(({ query: _query, ...t }) => t);
    const calledSo = new Set(s.tables.map((t) => t.name.toLowerCase())), both = calledSo.size ? book.names.filter((n) => n.sheet === s && calledSo.has(n.name.toLowerCase())).map((n) => n.name) : [];
    if (both.length) ms.namesOfTables = both;
    // (an Excel chart's own part is in the file already)
    if (s.charts.length && !own.dashboard) ms.charts = s.charts.map(({ file: _file, ...c }) => c);
    if (own.dashboard) ms.dashboard = own.dashboard;
    const standWrote: [number, Wrote][] | null = standIn ? [] : null;
    if (standWrote) ms.standIn = standWrote;
    if (standIn?.sheet.charts.length) ms.tileCharts = standIn.sheet.charts.map(({ file: _file, ...c }) => c);
    // (the results kept of one too big to work out are in its cells)
    if (s.dataTables.length) ms.dataTables = s.dataTables.map(({ kept: _kept, ...t }) => t);
    // (and a PivotTable's own parts)
    // (their values' number formats are written in Excel's part too: one gone from there was reset in Excel)
    if (s.pivots.length && !own.dashboard) { ms.pivots = s.pivots.map(({ file: _file, ...p }) => p); ms.pivotFormats = true; }
    // a data table's TABLE() formula sits on its first result cell
    const dataTableAt = new Map(s.dataTables.map((t) => [keyOf(t.ref.r1, t.ref.c1), t]));
    // a table's header cells hold its column names, as Excel needs them (filled in and all different)
    const headerName = new Map<number, string>();
    const tableNames = new Map<TableDef, string[]>();
    for (const t of s.tables) {
      // (a table without a header row has its names only in its part: its first row is data)
      const heads: string[] = [];
      for (let c = t.range.c1; c <= t.range.c2; c++) heads.push(t.header ? s.shownText(t.range.r1, c) : t.columns?.[c - t.range.c1]?.name ?? '');
      const names = tableColumnNames(heads);
      tableNames.set(t, names);
      if (t.header) names.forEach((n, i) => headerName.set(keyOf(t.range.r1, t.range.c1 + i), n));
    }
    for (const [c, st] of s.colStyles) if (st.chem) ms.chemCols.push(c);
    const offCols = [...s.colStyles].filter(([, st]) => st.chem === false).map(([c]) => c);
    const offRows = [...s.rowStyles].filter(([, st]) => st.chem === false).map(([r]) => r);
    if (offCols.length) ms.chemOffCols = offCols;
    if (offRows.length) ms.chemOffRows = offRows;

    // sizes: set by hand, else grown to fit structures (and wrapped text, measured by the grid)
    const colW = (c: number) => (s.hiddenCols.has(c) ? 0 : s.colWidths.get(c) ?? DEFAULT_COL_W);
    const auto = new Map<number, number>(deps.rowHeights?.(s, book) ?? []);
    // rows Excel fitted itself, unchanged since, go back at the height Excel showed them, marked as
    // set (customHeight): Excel fits rows without it again when it opens our save, and a row it
    // showed at 40 pt came back at the default height (laptop check 51)
    const keptFit = new Set<number>();
    // (a row is Excel's fit while it is unchanged here, since a change takes its fit off: at Excel's
    // height, whatever the grid measures for it, as fonts here differ slightly from Excel's)
    for (const [r, px] of s.fittedRows) { auto.set(r, px); keptFit.add(r); }
    // rows grown for a structure's picture keep their height in Excel (its text can't show how tall the picture is)
    const pictureRows = new Set<number>();
    for (const [k, c] of s.cells) {
      if (!c.structure) continue;
      const r = rowOf(k);
      const h = Math.min(MAX_AUTO_ROW, Math.ceil(structureHeight(deps.box(c.structure, book.drawingStyle), s.colWidths.get(colOf(k)) ?? DEFAULT_COL_W)));
      if (h > DEFAULT_ROW_H) {
        auto.set(r, Math.max(auto.get(r) ?? 0, h));
        pictureRows.add(r);
        // (a structure taller than Excel's fit: the row is grown for it here, not Excel's fit)
        if (h > (s.fittedRows.get(r) ?? Infinity)) keptFit.delete(r);
      }
    }
    const rowH = (r: number) => (s.hiddenRows.has(r) ? 0 : s.rowHeights.get(r) ?? auto.get(r) ?? DEFAULT_ROW_H);
    ms.autoRows = [...auto].filter(([r]) => !s.rowHeights.has(r) && !keptFit.has(r));
    if (keptFit.size) ms.fitRows = [...keptFit].map((r): [number, number] => [r, s.fittedRows.get(r)!]);
    const cols = new Axis(colW, MAX_COLS - 1), rows = new Axis(rowH, MAX_ROWS - 1);
    // formatted blocks of empty cells as Excel keeps them: on columns, on rows, or on cells (see planBlocks)
    const plan = planBlocks(s.rangeStyles, s.rowStyles, s.colStyles, (st) => styles.xf(st), MAX_ROWS, MAX_COLS);
    // a column's style number
    const colXf = (c: number) => plan.cols.get(c) ?? 0;
    // a row's formatting (its own, or a block's across it): its style number, written with customFormat (18.3.1.73)
    const rowXfs = new Map<CellStyle, number>();
    const rowXf = (r: number) => {
      const bands = plan.rowBands;
      let lo = 0, hi = bands.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (bands[m].r2 < r) lo = m + 1; else hi = m; }
      if (lo < bands.length && bands[lo].r1 <= r) return bands[lo].xf;
      const st = s.rowStyles.get(r);
      if (!st) return null;
      let xf = rowXfs.get(st);
      if (xf === undefined) rowXfs.set(st, (xf = styles.xf(st)));
      return xf;
    };

    // every cell in use: typed, formatted, or worked out by a property column
    // (a data table's first cell always: its formula is written there, also where it shows nothing)
    const keys = new Set<number>([...s.cells.keys(), ...s.values.keys(), ...headerName.keys(), ...dataTableAt.keys()]);
    // (and the other cells of an array formula's block that holds no array here, with the
    // file's values kept for them)
    for (const k of s.cells.keys()) {
      if (!freeBlock(s, k)) continue;
      for (const x of keptBlockCells(s, k)) if (saved(s, x) !== undefined) keys.add(x);
    }
    const byRow = new Map<number, number[]>();
    for (const k of keys) {
      const r = rowOf(k);
      const list = byRow.get(r);
      if (list) list.push(k); else byRow.set(r, [k]);
    }
    for (const r of [...s.rowHeights.keys(), ...s.rowStyles.keys(), ...auto.keys(), ...s.hiddenRows.keys(), ...s.rowLevels.keys(), ...[...s.rowLevels.keys()].map((r) => (s.outline?.summaryAbove ? r - 1 : r + 1)).filter((r) => r >= 0 && r < MAX_ROWS)]) if (!byRow.has(r)) byRow.set(r, []);
    // rows with empty cells a formatted block formats, and rows a block across them formats
    for (const r of plan.cells.keys()) if (!byRow.has(r)) byRow.set(r, []);
    for (const b of plan.rowBands) for (let r = b.r1; r <= b.r2; r++) if (!byRow.has(r)) byRow.set(r, []);
    // a sheet whose unlisted rows are hidden (zeroHeight): every row shown, down to the last in use, is listed
    const zero = !!own.fileRowHeight?.zero;
    if (zero) {
      // (down to the last row the file it came from showed, even where that row holds nothing:
      // left out, Excel would hide it, since every row not listed is hidden on such a sheet)
      let last = Math.max(s.lastRow, own.fileRowHeight?.shownTo ?? -1);
      for (const r of byRow.keys()) if (r > last) last = r;
      for (let r = 0; r <= Math.min(last, MAX_ROWS - 1); r++) if (!byRow.has(r)) byRow.set(r, []);
    }

    const anchors: string[] = [];
    // structures saved as ChemDraw objects
    const made: KeptSheetOle[] = [];
    const pictures: { png: Uint8Array; key: string; name: string; type?: string }[] = [];
    const drawingPath = `xl/drawings/drawing${drawingNo + 1}.xml`;
    const rowXml: string[] = [];
    // the cells a chemistry formula spilled into, each with the formula's entry and its place in that entry's list of their values
    // (by the formula's cell: a spilled cell's place in the list is worked out from where it is in the block)
    const spillSlots = new Map<number, { entry: ModelCell; sp: Range; hashes?: Uint32Array }>();
    // (an array of more than 100,000 cells: a number for each value, put in its entry once the rows are written)
    const bigSpills: { entry: ModelCell; hashes: Uint32Array }[] = [];
    for (const r of [...byRow.keys()].sort((a, b) => a - b)) {
      const cells: string[] = [];
      // the row's empty cells a formatted block formats, put in among the others in column order
      // (a cell in use is written with its own format where a block's would be)
      const layer = plan.cells.get(r) ?? [];
      let li = 0, lc = layer.length ? layer[0][0] : 0;
      const layerUpTo = (col: number) => {
        for (; li < layer.length; li++) {
          const [from, to, xf] = layer[li];
          lc = Math.max(lc, from);
          for (; lc <= to && lc < col; lc++) if (!keys.has(keyOf(r, lc))) cells.push(`<c r="${cellName(r, lc)}" s="${xf}"/>`);
          if (lc <= to) return;
        }
      };
      for (const k of byRow.get(r)!.sort((a, b) => a - b)) {
        const c = colOf(k);
        layerUpTo(c);
        const cell = s.cell(r, c);
        const header = headerName.get(k);
        const v = header ?? saved(s, k) ?? s.values.get(k) ?? null;
        const style = s.styleAt(r, c);
        const ref = cellName(r, c);
        const own = cell?.style;
        const chem = showsChem(style?.chem, v, book.autoChem, typeof v === 'string' && !cell?.structure ? runsOf(cell) : undefined);
        let formula: string | null = null;
        /** The block a dynamic array formula fills (its own cell when it doesn't spill). */
        let arrayRef: string | null = null;
        /** The block a legacy array formula fills. */
        let legacyRef: string | null = null;
        let wrote: Wrote = null;
        // what only this program reads, kept for the cell
        let entry: ModelCell | null = null;
        // (unset is written as false or null: the file can't hold "undefined")
        // (Formula Style set off on purpose is marked chemOff, whatever the cell holds: Excel's file can't say it, and unset reads as
        // formulas shown as chemistry again. A structure's chem: false from an older build meant unset, so only chemOff means off)
        const off = own?.chem === false ? { chemOff: true as const } : {};
        const fix = cell?.structure ? { chem: own?.chem ? true : null, numFmt: own?.numFmt ?? null, ...off } : own?.chem ? { chem: true } : own?.chem === false ? off : undefined;
        const input = s.effectiveInput(r, c);
        if (cell?.structure) entry = { r, c, wrote: null, fix, structure: cell.structure.contents, ...(cell.structure.source && structurePrint(cell.structure.contents) === cell.structure.source.print ? { source: { molblock: cell.structure.source.molblock } } : {}) };
        else if (s.defAt(r, c)) entry = { r, c, wrote: null, fix, computed: true };
        else if (input?.startsWith('=') && chemHere(input)) {
          const sp = s.spills.get(k);
          entry = { r, c, wrote: null, fix, formula: input, ...(cell?.array ? { array: [cell.array.rows, cell.array.cols] as [number, number] } : {}), ...(sp ? { spill: [sp.r2, sp.c2] as [number, number] } : {}) };
          // (the values of the spilled cells are noted as each is written, below)
          if (sp && (sp.r2 - sp.r1 + 1) * (sp.c2 - sp.c1 + 1) <= 100000) {
            entry.spillWrote = Array.from({ length: (sp.r2 - sp.r1 + 1) * (sp.c2 - sp.c1 + 1) - 1 }, () => null);
            spillSlots.set(k, { entry, sp });
          } else if (sp) {
            const hashes = new Uint32Array((sp.r2 - sp.r1 + 1) * (sp.c2 - sp.c1 + 1) - 1);
            bigSpills.push({ entry, hashes });
            spillSlots.set(k, { entry, sp, hashes });
          }
        } else if (input?.startsWith('=') && header === undefined) {
          const sp = s.spills.get(k);
          // a legacy array formula (Ctrl+Shift+Enter) goes back as one, over its block, unless something here is in its way
          // (one this program can't work out, such as a structured reference it can't read, fills no
          // block here, and goes back over its block while nothing has been typed there)
          const block = cell?.array && !sp ? freeBlock(s, k) : null;
          const legacy = cell?.array && (cell.array.rows * cell.array.cols === 1 || sp || block) ? (sp ? rangeName(sp) : block ? rangeName(block) : ref) : null;
          // (a dynamic one this program can't work out goes back as one over the block the file gave it, while the values
          // Excel saved there are kept: with none of its block said, the values it filled would be gone until Excel works it out)
          const unread = !cell?.array && !sp && keptBlockCells(s, k).some((x) => saved(s, x) !== undefined) ? freeBlock(s, k) : null;
          const dynamic = !legacy && (!!unread || spillsIn(s, k, input));
          formula = excelFunctionNames(fileFormula(normalizeFormula(input, nameCase), dynamic, EXCEL_FUNCTIONS), prefixes);
          if (legacy) legacyRef = legacy;
          else if (dynamic) { arrayRef = sp ? rangeName(sp) : unread ? rangeName(unread) : ref; anyDynamic = true; }
        }
        if (!entry && fix) entry = { r, c, wrote: null, fix };
        if (cell?.compound) entry = { ...(entry ?? { r, c, wrote: null }), compound: cell.compound };
        if (cell?.subtotal && input) entry = { ...(entry ?? { r, c, wrote: null }), subtotal: input };
        if (entry) ms.cells.push(entry);
        // a structure's SMILES is in its cell, hidden under the picture (the format ;;; shows nothing)
        const xf = styles.xf(cell?.structure ? { ...style, numFmt: HIDDEN } : style);
        // a cell in style 0 in a formatted column or row says so (some programs give a cell with no
        // style its column's, and a cell with none takes its row's)
        const sAttr0 = xf ? ` s="${xf}"` : colXf(c) || rowXf(r) !== null ? ' s="0"' : '';
        const dt = dataTableAt.get(k);
        const blockRef = arrayRef ?? legacyRef;
        const f = dt ? dataTableXml(dt) : formula === null ? '' : blockRef ? `<f t="array" ref="${blockRef}">${xml(formula)}</f>` : `<f>${xml(formula)}</f>`;
        if (f) anyFormula = true;
        // a dynamic array formula's cell points at the metadata that says so
        // a picture placed in the cell (a rich value), while the cell is as it was read
        const vm0 = book.excel?.richValues ? pointerOf(cell) : undefined;
        // (one past the file's last, as a clipboard copy changed outside could give, points at nothing: left out)
        const vm = vm0 === undefined || vm0 > book.excel!.richValues!.metadata.blocks.length ? undefined : richPruned ? richPruned.map.get(vm0) : vm0;
        if (vm !== undefined) anyRich = true;
        const sAttr = (arrayRef ? `${sAttr0} cm="1"` : sAttr0) + (vm !== undefined ? ` vm="${vm}"` : '');
        let body = '';
        if (v === '' && f) {
          // a formula whose value is empty text: its value is said, so Excel (and opening it here
          // again) doesn't take the formula for one never worked out (ECMA-376 Part 1, §18.3.1.4 c@t "str")
          wrote = '';
          body = `<c r="${ref}"${sAttr} t="str">${f}<v></v></c>`;
        } else if (v === null || v === '') {
          body = f ? `<c r="${ref}"${sAttr}>${f}</c>` : sAttr ? `<c r="${ref}"${sAttr}/>` : '';
        } else if (typeof v === 'number') {
          wrote = filedValue(v, book.date1904 ? style?.numFmt : undefined, !!book.date1904);
          body = `<c r="${ref}"${sAttr}>${f}<v>${Number.isFinite(wrote as number) ? String(wrote) : 0}</v></c>`;
        } else if (typeof v === 'boolean') {
          wrote = v;
          body = `<c r="${ref}"${sAttr} t="b">${f}<v>${v ? 1 : 0}</v></c>`;
        } else if (isError(v)) {
          wrote = filedValue(v);
          body = `<c r="${ref}"${sAttr} t="e">${f}<v>${wrote}</v></c>`;
        } else {
          // (a formula's result is worked out again on reading: cut, so that many can't swell the copy)
          wrote = opts.whole && !f ? v as string : excelCellText(v as string);
          body = f
            ? `<c r="${ref}"${sAttr} t="str">${f}<v>${xml(excelEscape(wrote))}</v></c>`
            : `<c r="${ref}"${sAttr} t="s"><v>${strings.index(wrote, chem, wrote === v ? runsOf(cell) : undefined, style)}</v></c>`;
        }
        if (entry) entry.wrote = wrote;
        const owner = s.spillOwner.get(k);
        const slot = owner !== undefined && owner !== k ? spillSlots.get(owner) : undefined;
        // (its place after the formula's own cell, row by row)
        const i = slot ? (r - slot.sp.r1) * (slot.sp.c2 - slot.sp.c1 + 1) + (c - slot.sp.c1) - 1 : -1;
        if (slot && i >= 0) { if (slot.hashes) slot.hashes[i] = spillHash(wrote); else slot.entry.spillWrote![i] = wrote; }
        if (standWrote) standWrote.push([k, wrote]);
        // (a rich value's cell holds the error Excel shows where it can't show the value)
        if (vm !== undefined && !f && typeof v === 'string' && FILE_ERRORS.includes(v)) body = `<c r="${ref}"${sAttr} t="e"><v>${v}</v></c>`;
        if (body) cells.push(body);
        // (a structure's cell shows its SMILES again where no picture or object is made over it: see below)
        const structureBody = cell?.structure && body ? { at: cells.length - 1, body, was: `<c r="${ref}"${sAttr0}`, sAttr0 } : null;
        let covered = false;

        // an object kept from the file at this cell (`over`: only one kept as this structure,
        // changed in ChemDraw), or kept as this structure anywhere over its merged block (an object
        // over a merge is centred in it, so it starts in a covered cell)
        const keptHere = (o: NonNullable<typeof s.ole>[number], over: boolean): boolean => {
          if (!o.at || (over && !o.over)) return false;
          if (o.at[0] === c && o.at[1] === r) return true;
          const m = s.mergeAt(r, c);
          return !!o.over && !!m && inRange(m, o.at[1], o.at[0]);
        };
        // the structure as a ChemDraw object over the cell (Settings ▸ General ▸ Save structures in
        // Excel files as), unless one Excel had there is kept (changed in ChemDraw from Excel)
        const objBox = cell?.structure && deps.chemdrawObjects && deps.chemdraw && cell.structure.contents.atoms.length && !s.ole?.some((o) => keptHere(o, false))
          ? (() => {
            const m = s.mergeAt(r, c);
            const r2 = m?.r2 ?? r, c2 = m?.c2 ?? c;
            const x = cols.start(c), y = rows.start(r);
            const w = cols.start(c2 + 1) - x, h = rows.start(r2 + 1) - y;
            // (none in a hidden or very small cell, as for a picture: its size would come out below zero)
            return w > 2 && h > 2 ? { x, y, w, h } : null;
          })() : null;
        let asObject: { cdx: Uint8Array; emf: Uint8Array; w: number; h: number } | null = null;
        if (objBox && cell?.structure) {
          const print = drawingPrint(cell.structure);
          const cached = chemdrawFor.get(print);
          if (cached !== undefined) asObject = cached;
          else {
            const cdxNotes: string[] = [];
            try { asObject = (await deps.chemdraw!(cell.structure, book.drawingStyle, cdxNotes)) ?? null; } catch { asObject = null; }
            if (opts.notes) for (const raw of cdxNotes) if (raw) { const n = `${raw[0].toUpperCase()}${raw.slice(1).replace(/\.?$/, '.')}`; if (!opts.notes.includes(n)) opts.notes.push(n); }
            chemdrawFor.set(print, asObject);
          }
        }
        if (asObject && objBox) {
          const { x, y, w, h } = objBox;
          // the object at the structure's own shape, fitted in the cell (or merged block) and centered
          const k = Math.min(1, (w - 2) / Math.max(1, asObject.w / 0.75), (h - 2) / Math.max(1, asObject.h / 0.75));
          const ow = (asObject.w / 0.75) * k, oh = (asObject.h / 0.75) * k;
          const ox = x + (w - ow) / 2, oy = y + (h - oh) / 2;
          const f = cols.at(ox, c), fr = rows.at(oy, r), t = cols.at(ox + ow, c), tr = rows.at(oy + oh, r);
          const prog = chemdrawProg();
          made.push(structureOle(cellName(r, c), prog, chemdrawObject(asObject.cdx, prog, { emf: asObject.emf, w: asObject.w, h: asObject.h }, [[OLE_CELL_STREAM, new TextEncoder().encode(cellName(r, c))]]), { bytes: asObject.emf, ext: 'emf', type: 'image/x-emf' },
            { col: f.i, colOff: f.off, row: fr.i, rowOff: fr.off }, { col: t.i, colOff: t.off, row: tr.i, rowOff: tr.off }, { w: ow * 0.75, h: oh * 0.75 }));
          if (entry) entry.cdx = bytesHash(asObject.cdx);
          covered = true;
        } else if (cell?.structure && !s.ole?.some((o) => keptHere(o, true))) {
          // the structure's picture, over the cell (or merged block); not under its own object kept
          // there, changed in ChemDraw from Excel (review F2-R05, F2b-R06)
          const m = s.mergeAt(r, c);
          const r2 = m?.r2 ?? r, c2 = m?.c2 ?? c;
          const x = cols.start(c), y = rows.start(r);
          const w = cols.start(c2 + 1) - x, h = rows.start(r2 + 1) - y;
          // (a cell too small for a picture, or a hidden one, has none on purpose: its SMILES stays hidden, as the cell's format says)
          if (w <= 2 || h <= 2) covered = true;
          if (w > 2 && h > 2) {
            const box = { w: w - 2, h: h - 2, fill: style?.fill, align: style?.align, valign: style?.valign };
            const key = `${drawingPrint(cell.structure)}|${JSON.stringify(box)}`;
            let target = pictureFor.get(key);
            if (!target && !pictureFailed.has(key)) {
              // (a structure whose picture can't be made is left out, said so, and the rest of the workbook is saved)
              let png: Uint8Array | null = null;
              try { png = await deps.picture(cell.structure, book.drawingStyle, box); } catch { png = null; }
              if (png) {
                imageNo++;
                target = `../media/image${imageNo}.png`;
                pictures.push({ png, key, name: `xl/media/image${imageNo}.png` });
                pictureFor.set(key, target);
                picturePrints.set(target, bytesHash(png));
              } else {
                pictureFailed.add(key);
                if (opts.notes && !opts.notes.includes(PICTURE_LOST_NOTE)) opts.notes.push(PICTURE_LOST_NOTE);
              }
            }
            if (target) {
              covered = true;
              const print = picturePrints.get(target);
              if (entry && print) entry.pic = print;
              const id = pkg.relate(drawingPath, REL.image, target);
              const from = { col: c, colOff: 1, row: r, rowOff: 1 };
              const end = cols.at(x + w - 1, c);
              const endR = rows.at(y + h - 1, r);
              const n = anchors.length + 2;
              const smiles = typeof v === 'string' ? v : '';
              anchors.push(
                `<xdr:twoCellAnchor editAs="oneCell">` +
                `<xdr:from><xdr:col>${from.col}</xdr:col><xdr:colOff>${from.colOff * PX}</xdr:colOff><xdr:row>${from.row}</xdr:row><xdr:rowOff>${from.rowOff * PX}</xdr:rowOff></xdr:from>` +
                `<xdr:to><xdr:col>${end.i}</xdr:col><xdr:colOff>${Math.round(end.off * PX)}</xdr:colOff><xdr:row>${endR.i}</xdr:row><xdr:rowOff>${Math.round(endR.off * PX)}</xdr:rowOff></xdr:to>` +
                `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${n}" name="Structure ${ref}" descr="${xmlAttr(smiles)}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>` +
                `<xdr:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>` +
                `<xdr:spPr><a:xfrm><a:off x="${(x + 1) * PX}" y="${(y + 1) * PX}"/><a:ext cx="${(w - 2) * PX}" cy="${(h - 2) * PX}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic>` +
                `<xdr:clientData/></xdr:twoCellAnchor>`,
              );
            }
          }
        } else if (cell?.structure) covered = true;
        // (no picture or object over a structure's cell: its SMILES shows in the cell, in the cell's own format, not hidden under nothing)
        if (structureBody && !covered) {
          if (entry) entry.shown = true;
          const nx = styles.xf(style);
          const plain = nx ? ` s="${nx}"` : colXf(c) || rowXf(r) !== null ? ' s="0"' : '';
          cells[structureBody.at] = structureBody.body.replace(structureBody.was, `<c r="${ref}"${plain}`);
        }
      }
      layerUpTo(MAX_COLS);
      // a row grown to fit its wrapped text is one Excel fits again when the text changes (no customHeight)
      const custom = s.rowHeights.get(r) ?? auto.get(r);
      const fixed = s.rowHeights.has(r) || pictureRows.has(r) || keptFit.has(r);
      // (a shown row of a zeroHeight sheet says its height, to be sure Excel shows it)
      const rx = rowXf(r);
      const attrs = `${rx !== null ? ` s="${rx}" customFormat="1"` : ''}${custom !== undefined ? ` ht="${own.excel?.rowPts?.get(custom) ?? ptFromPx(custom)}"${fixed ? ' customHeight="1"' : ''}` : zero && !s.hiddenRows.has(r) ? ` ht="${own.fileRowHeight!.pt}"` : ''}${s.hiddenRows.has(r) ? ' hidden="1"' : ''}${outlineAttrs(s.rowLevels, s.hiddenRows, s.rowFolded, r, !!s.outline?.summaryAbove)}`;
      if (cells.length || attrs || zero) rowXml.push(`<row r="${r + 1}"${attrs}>${cells.join('')}</row>`);
    }
    for (const { entry, hashes } of bigSpills) entry.spillHashes = spillHashText(hashes);
    // (what each chemistry formula reads, and what else is in its row, as saved)
    // (as the file has it, which is what the reader compares with)
    const valueNow = (k: number): Wrote => filedValue(headerName.get(k) ?? saved(s, k) ?? s.values.get(k) ?? null, book.date1904 ? s.styleAt(rowOf(k), colOf(k))?.numFmt : undefined, !!book.date1904);
    // (each cell's number made once, however many formulas read it)
    const hashes = new Map<number, number>();
    const hashNow = (r: number, c: number): number => {
      const k = keyOf(r, c);
      let h = hashes.get(k);
      if (h === undefined) hashes.set(k, (h = spillHash(valueNow(k))));
      return h;
    };
    for (const e of ms.cells) {
      if (!e.formula) continue;
      e.row = rowKey(byRow.get(e.r) ?? [], e.c, valueNow);
      const reads = readsKey(e.formula, s.name, hashNow);
      if (reads !== null) e.reads = reads;
    }

    // columns: widths, hidden, and whole-column formatting
    // (columns pushed past the sheet's last by inserting ones are gone, as in Excel)
    // (and the summary column beside a collapsed group, which says collapsed="1" though nothing else is set on it)
    const summaries = [...s.colLevels.keys()].map((c) => (s.outline?.summaryLeft ? c - 1 : c + 1)).filter((c) => c >= 0 && collapsedSummary(s.colLevels, s.hiddenCols, s.colFolded, c, !!s.outline?.summaryLeft));
    const colKeys = [...new Set([...s.colWidths.keys(), ...s.hiddenCols.keys(), ...s.colStyles.keys(), ...plan.cols.keys(), ...s.colLevels.keys(), ...summaries])].filter((c) => c < MAX_COLS).sort((a, b) => a - b);
    const colAttrs = colKeys.map((c): [number, string] => {
      const w = s.colWidths.get(c);
      const xf = colXf(c);
      return [c, ` width="${widthFromPx(w ?? DEFAULT_COL_W)}"${w !== undefined ? ' customWidth="1"' : ''}${s.hiddenCols.has(c) ? ' hidden="1"' : ''}${xf ? ` style="${xf}"` : ''}${outlineAttrs(s.colLevels, s.hiddenCols, s.colFolded, c, !!s.outline?.summaryLeft)}`];
    });
    // neighboring columns set the same way as one range, as Excel writes them (to the end of the sheet: min="8" max="16384")
    const colXml: string[] = [];
    for (let i = 0; i < colAttrs.length;) {
      let j = i;
      while (j + 1 < colAttrs.length && colAttrs[j + 1][0] === colAttrs[j][0] + 1 && colAttrs[j + 1][1] === colAttrs[i][1]) j++;
      colXml.push(`<col min="${colAttrs[i][0] + 1}" max="${colAttrs[j][0] + 1}"${colAttrs[i][1]}/>`);
      i = j + 1;
    }

    // (as far as the cells in use, and the empty ones a formatted block formats)
    let usedRow = s.lastRow, usedCol = s.lastCol;
    for (const x of s.rangeStyles) { usedRow = Math.max(usedRow, Math.min(x.range.r2, MAX_ROWS - 1)); usedCol = Math.max(usedCol, Math.min(x.range.c2, MAX_COLS - 1)); }
    const used = usedRow >= 0 ? `A1:${cellName(Math.max(usedRow, 0), Math.max(usedCol, 0))}` : 'A1';
    const fr = s.frozen.rows, fc = s.frozen.cols;
    // frozen from a row and column further in: the counts go from the view's topLeftCell (18.3.1.66)
    const ft = fr ? s.frozen.top ?? 0 : 0, fl = fc ? s.frozen.left ?? 0 : 0;
    // a split window (not frozen): Excel gives where the bars are in twentieths of a point (a pixel is 15)
    const sp = !fr && !fc ? s.split : null;
    const paneName = (r: number, c: number) => (r && c ? 'bottomRight' : r ? 'bottomLeft' : 'topRight');
    const pane = fr || fc
      ? `<pane${fc ? ` xSplit="${fc - fl}"` : ''}${fr ? ` ySplit="${fr - ft}"` : ''} topLeftCell="${cellName(fr, fc)}" activePane="${paneName(fr, fc)}" state="frozen"/>` +
        `<selection pane="${paneName(fr, fc)}" activeCell="${cellName(fr, fc)}" sqref="${cellName(fr, fc)}"/>`
      : sp
        ? `<pane${sp.cols ? ` xSplit="${Math.round(cols.start(sp.cols) * 15)}"` : ''}${sp.rows ? ` ySplit="${Math.round(rows.start(sp.rows) * 15)}"` : ''} topLeftCell="${cellName(sp.rows, sp.cols)}" activePane="${paneName(sp.rows, sp.cols)}"/>` +
          `<selection pane="${paneName(sp.rows, sp.cols)}" activeCell="${cellName(sp.rows, sp.cols)}" sqref="${cellName(sp.rows, sp.cols)}"/>`
        : '';
    let filterXml = '';
    // a filter on a table goes in the table's part (Excel allows no sheet filter over a table)
    const filterTable = s.filter ? s.tables.find((t) => rangesOverlap(t.range, s.filter!.range)) : undefined;
    if (s.filter && !filterTable) {
      // the rows it filters: to the last row with data, stopping above a table below it (a sheet filter can't take in a table)
      const R = { ...s.filter.range, r2: s.filterRows()!.r2 };
      const ref = `${cellName(R.r1, R.c1)}:${cellName(R.r2, R.c2)}`;
      ms.filterTo = R.r2;
      const colsXml = Object.entries(s.filter.conditions).map(([col, cond]) => filterColumnXml(Number(col) - R.c1, withLimits(cond, limitIn(colBelow(R, Number(col)))))).filter(Boolean).join('');
      filterXml = `<autoFilter ref="${ref}">${colsXml}</autoFilter>`;
      filterNames.push(`<definedName name="_xlnm._FilterDatabase" localSheetId="${si}" hidden="1">${xml(quoteSheet(s.name))}!${absRef(R)}</definedName>`);
    }
    // (rules whose formulas use chemistry stay out of Excel's copy, kept in ours: see cfLeftOut)
    const cfOut = s.condFormats.filter((cf) => cfUsesChemistry(cf, chemHere));
    if (cfOut.length) ms.cfLeftOut = cfOut.map((cf) => cf.id);
    const cfX14: string[] = [];
    const cfXml = condFormatsXml(s.condFormats.filter((cf) => !cfOut.includes(cf)).map((cf) => withRuleNumbers(cf, limitIn(cf.ranges))), (l) => styles.dxf(l), ruleFormula, cfX14);
    if (s.condFormats.length) ms.cfX14 = true;
    const tableIds: string[] = [];
    for (const t of s.tables) {
      tableNo++;
      const R = t.range;
      const dataEnd = t.totals ? R.r2 - 1 : R.r2;
      let af = '';
      if (t === filterTable) {
        ms.filterTo = dataEnd;
        const colsXml = Object.entries(s.filter!.conditions).filter(([col]) => Number(col) >= R.c1 && Number(col) <= R.c2)
          .map(([col, cond]) => filterColumnXml(Number(col) - R.c1, withLimits(cond, limitIn(colBelow({ ...R, r2: dataEnd }, Number(col)))))).filter(Boolean).join('');
        af = `<autoFilter ref="${cellName(R.r1, R.c1)}:${cellName(dataEnd, R.c2)}">${colsXml}</autoFilter>`;
      } else if (t.header && !t.noFilter) {
        // every other table's filter buttons, filtering nothing (only one filter on a sheet is kept here)
        af = `<autoFilter ref="${cellName(R.r1, R.c1)}:${cellName(dataEnd, R.c2)}"/>`;
      }
      const totals = t.totals
        ? Array.from({ length: R.c2 - R.c1 + 1 }, (_, i) => {
          const input = s.effectiveInput(R.r2, R.c1 + i);
          if (!input) return null;
          // (its formula as the cell's is written: newer functions with _xlfn., LET's names with _xlpm.)
          if (!input.startsWith('=')) return s.shownText(R.r2, R.c1 + i);
          if (chemHere(input)) return null;
          // (an array formula in the cell is one here too: totalsRowFormula's array, 18.5.1.6)
          const k = keyOf(R.r2, R.c1 + i), legacy = !!s.cells.get(k)?.array;
          const dynamic = !legacy && spillsIn(s, k, input);
          return { formula: dynamic ? excelFunctionNames(fileFormula(normalizeFormula(input, nameCase), true, EXCEL_FUNCTIONS), prefixes) : ruleFormula(normalizeFormula(input, nameCase)), ...(legacy || dynamic ? { array: true } : {}) };
        })
        : null;
      const tpath = `xl/tables/table${tableNo}.xml`;
      // a table a data query fills: its query table, as the file had it (once, and with the workbook's connections kept)
      const withQuery = connectionsKept && queryHolds(t, tableNames.get(t)!) && !queryParts.has(t.query!.xml);
      pkg.add(tpath, HEAD + tableXml(withQuery ? t : { ...t, query: undefined }, tableNo, tableNames.get(t)!, totals, af, (d) => styles.keptDxf(d)), CT.table);
      tableIds.push(pkg.relate(path, RELS.table, `../tables/table${tableNo}.xml`));
      if (withQuery) {
        queryParts.add(t.query!.xml);
        pkg.add(`xl/queryTables/queryTable${queryParts.size}.xml`, t.query!.xml, CT_QUERY_TABLE);
        pkg.relate(tpath, KEPT_FEATURE_REL.queryTable, `../queryTables/queryTable${queryParts.size}.xml`);
      }
    }
    // PivotTables: a cache (the records) and a pivot table part for each, refreshed when Excel opens them
    for (const pt of standIn ? [] : s.pivots) {
      // one with fields Excel made, or that can't be laid out here: its parts as Excel's file had them, or a word that it is gone
      const file = filePivot(pt);
      const noteEnd = (name: string, end: number) => { (ms.pivotEnds ??= Object.create(null) as Record<string, number>)[name] = end; };
      const asKept = () => {
        const written = file && pt.last ? writeKeptPivot(pkg, book, s, pt, file, path, pivotNo + 1, keptCaches, sourcePrints, { numFmt: (code) => styles.numberFormat(code), dxf: (el) => styles.keptDxf(el) }, saved) : null;
        if (!written) return false;
        pivotNo++;
        if (written.cache) pivotCaches.push(written.cache);
        // (where its records were written to end, so a source made shorter in Excel stays so)
        const at = nameTarget(pt.source.trim().replace(/^=/, '')) ? sourceRange(book, pt.source, s) : '';
        if (typeof at !== 'string') noteEnd(pt.name, at.range.r2);
        return true;
      };
      if (file?.made && asKept()) continue;
      // (its report no longer as its parts lay it out: laid out from its source it would be another
      // report, without the fields Excel made, and over cells that aren't its own)
      if (file?.made && reportCut(pt, file)) { if (opts.notes) opts.notes.push(pivotLostNote(pt)); continue; }
      const parts = pivotParts(book, s, pt, pivotNo + 1, (code) => styles.numberFormat(code));
      if (!parts) {
        if (!file?.made && asKept()) continue;
        if (pt.last && opts.notes) opts.notes.push(pivotLostNote(pt));
        continue;
      }
      pivotNo++;
      // (by name in an object of its own: a PivotTable may be named __proto__)
      if (parts.sourceEnd !== undefined) noteEnd(pt.name, parts.sourceEnd);
      const cachePath = `xl/pivotCache/pivotCacheDefinition${pivotNo}.xml`, tablePath = `xl/pivotTables/pivotTable${pivotNo}.xml`;
      const recordsRid = pkg.relate(cachePath, PIVOT_REL.records, `pivotCacheRecords${pivotNo}.xml`);
      pkg.add(cachePath, HEAD + parts.cache(recordsRid), PIVOT_CT.cache);
      pkg.add(`xl/pivotCache/pivotCacheRecords${pivotNo}.xml`, HEAD + parts.records, PIVOT_CT.records);
      pkg.add(tablePath, HEAD + parts.table, PIVOT_CT.table);
      pkg.relate(tablePath, PIVOT_REL.cache, `../pivotCache/pivotCacheDefinition${pivotNo}.xml`);
      pkg.relate(path, PIVOT_REL.table, `../pivotTables/pivotTable${pivotNo}.xml`);
      pivotCaches.push(`<pivotCache cacheId="${pivotNo}" r:id="${pkg.relate('xl/workbook.xml', PIVOT_REL.cache, `pivotCache/pivotCacheDefinition${pivotNo}.xml`)}"/>`);
    }
    const tableParts = tableIds.length ? `<tableParts count="${tableIds.length}">${tableIds.map((id) => `<tablePart r:id="${id}"/>`).join('')}</tableParts>` : '';
    // (never one that reaches into a table: Excel says such a file is damaged, and its repair takes the table out)
    const freeMerges = mergesOffTables(s.merges, s.tables);
    const merges = freeMerges.length ? `<mergeCells count="${freeMerges.length}">${freeMerges.map((m) => `<mergeCell ref="${cellName(m.r1, m.c1)}:${cellName(m.r2, m.c2)}"/>`).join('')}</mergeCells>` : '';
    // charts: Excel's own chart parts, anchored at their corner cell (a date's number as the cells have it: from 1904 in a workbook counting from there)
    const fileDates = datesAsFiled(book);
    for (const ch of s.charts) {
      chartNo++;
      // histograms and box charts go in Excel 2016's newer chart part
      const ex = isChartEx(ch.kind);
      const cname = `${ex ? 'chartEx' : 'chart'}${chartNo}.xml`;
      // the chart's part as the Excel file had it, while nothing about the chart changed here
      if (!ex && !standIn && ch.file && ch.file.print === keptChartPrint(ch)) writeKeptChart(pkg, ch.file, `xl/charts/${cname}`, chartNo, (f, text, work) => cacheValues(book, s, f, text, saved, work), () => { if (opts.notes && !opts.notes.includes(CHART_STALE_NOTE)) opts.notes.push(CHART_STALE_NOTE); });
      else {
        const data = standIn?.data.get(ch.id) ?? chartData(book, s, ch, undefined, fileDates);
        pkg.add(`xl/charts/${cname}`, HEAD + chartXml(ch, data, true), ex ? CT_CHARTEX : CT_CHART);
        if (ch.kind === 'box' && ch.series.some((x) => x.xLevels) && ch.series.every((x, i) => !x.xLevels || data[i]?.levels?.length)) (ms.boxLevels ??= []).push(ch.id);
        if (ex) addChartExStyle(pkg, `xl/charts/${cname}`, chartNo);
      }
      const rid = pkg.relate(drawingPath, ex ? REL_CHARTEX : REL_CHART, `../charts/${cname}`);
      const pc = cols.place(ch.at.col, ch.at.dx, ch.w), pr = rows.place(ch.at.row, ch.at.dy, ch.h);
      const at = { ...ch.at, col: pc.from.i, dx: pc.from.off, row: pr.from.i, dy: pr.from.off };
      anchors.push(chartAnchorXml({ ...ch, at }, { col: pc.to.i, colOff: pc.to.off, row: pr.to.i, rowOff: pr.to.off }, anchors.length + 2, rid));
    }
    // pictures, shapes and text boxes, above the charts
    const objectAt = (o: SheetObject) => ({ x: cols.place(o.at.col, o.at.dx, o.w).pos, y: rows.place(o.at.row, o.at.dy, o.h).pos });
    /** Where an object is written: the anchor its place gives (one turned about 90 or 270 degrees: by its box turned a quarter about its center, as Excel anchors it). */
    const anchorOf = (o: SheetObject, n: number, pic?: string) => {
      const turned = quarterTurned(o.rot);
      const left = turned ? cols.start(o.at.col) + o.at.dx + (o.w - o.h) / 2 : 0, top = turned ? rows.start(o.at.row) + o.at.dy + (o.h - o.w) / 2 : 0;
      const pc = turned ? cols.place(0, left, o.h) : cols.place(o.at.col, o.at.dx, o.w);
      const pr = turned ? rows.place(0, top, o.w) : rows.place(o.at.row, o.at.dy, o.h);
      const at = { ...o.at, col: pc.from.i, dx: pc.from.off, row: pr.from.i, dy: pr.from.off };
      return objectAnchorXml({ ...o, at }, { col: pc.to.i, colOff: pc.to.off, row: pr.to.i, rowOff: pr.to.off }, n, { x: pc.pos, y: pr.pos, left: Math.min(0, left), top: Math.min(0, top) }, pic);
    };
    // (the ids of the lines inside ink objects, past every anchor's own)
    let inner = anchors.length + s.objects.length + 2; // (and of the group each ink object's are in)
    // (as it was read, before rows grew here to fit what is in them)
    const asRead = cellFinder(colW, (r) => (s.hiddenRows.has(r) ? 0 : s.rowHeights.get(r) ?? s.fittedRows.get(r) ?? DEFAULT_ROW_H));
    const inks = standIn ? null : sheetKeptInks(s.objects, objectAt, (o) => asRead.place({ col: o.at.col, colOff: o.at.dx, row: o.at.row, rowOff: o.at.dy }));
    for (let i = 0; i < (standIn ? 0 : s.objects.length); i++) {
      const o = s.objects[i];
      const ink = inks?.get(i);
      if (ink) {
        // an ink object of Excel's, still as it was read
        const from = cols.place(0, ink.x / 0.75, ink.ink.box.w / 0.75), down = rows.place(0, ink.y / 0.75, ink.ink.box.h / 0.75);
        const lines = s.objects.slice(i, i + ink.lines.length).map((l) => anchorOf(l, inner++));
        anchors.push(inkAnchorXml(ink, lines, { col: from.from.i, colOff: from.from.off, row: down.from.i, rowOff: down.from.off }, { col: from.to.i, colOff: from.to.off, row: down.to.i, rowOff: down.to.off }, anchors.length + 2, inner++, addInkPart(pkg, 'xl', drawingPath, ink.ink), o.placement));
        i += ink.lines.length - 1;
        continue;
      }
      let pic: string | undefined;
      if (o.kind === 'picture') {
        // (a photo turned by its Exif orientation goes in upright)
        let up: { mime: string; bytes: Uint8Array } | null = null;
        // (one whose data can't be read is left out below, as any other such picture)
        // (a picture shown in several places is in the file once, as Excel has it)
        const had = o.src ? mediaOf.get(o.src) : undefined;
        if (o.src && !had && srcTurn(o.src) > 1) try { up = await uprightPicture(fromDataUrl(o.src)); } catch { /* left out */ }
        const img = o.src && !had ? dataUrlBytes(up ? dataUrl(up.bytes, up.mime) : o.src) : null;
        if (had) pic = pkg.relate(drawingPath, REL.image, `../media/${had}`);
        else if (!img) { if (o.src && opts.notes && !opts.notes.includes(PICTURE_LOST_NOTE)) opts.notes.push(PICTURE_LOST_NOTE); continue; }
        else {
          imageNo++;
          const media = `image${imageNo}.${img.ext}`;
          // (typed as picture-parts.ts places it: an unusual kind by an override of its own)
          if (img.byDefault) pkg.defaultType(img.ext, img.mime);
          pictures.push({ png: img.bytes, key: `object ${o.id}`, name: `xl/media/${media}`, ...(img.byDefault ? {} : { type: img.mime }) });
          pic = pkg.relate(drawingPath, REL.image, `../media/${media}`);
          mediaOf.set(o.src!, media);
        }
      }
      anchors.push(anchorOf(o, anchors.length + 2, pic));
    }
    // notes and comments (a dashboard's stand-in has none), and objects embedded in the sheet kept
    // from the file read, which share the notes' VML drawing (their shapes numbered after the notes')
    const notes = standIn ? null : notesParts(s, si + 1, persons, usedIds);
    const vmlPath = `xl/drawings/vmlDrawing${vmlNo + 1}.vml`;
    const objects = [...(own.ole ?? []), ...made];
    const ole = !standIn && objects.length ? writeSheetOle(pkg, objects, path, vmlPath, (si + 1) * 1024 + 1 + (notes ? s.notes.size : 0), oleState) : null;
    if (ole) pushAll(anchors, ole.anchors);
    let drawingXml = '';
    const sheetRels = path;
    if (anchors.length) {
      drawingNo++;
      for (const p of pictures) pkg.add(p.name, p.png, p.type);
      pkg.add(drawingPath, `${HEAD}<xdr:wsDr xmlns:xdr="${XDR}" xmlns:a="${DML}" xmlns:r="${RNS}">${anchors.join('')}</xdr:wsDr>`, CT.drawing);
      const rid = pkg.relate(sheetRels, RELS.drawing, `../drawings/drawing${drawingNo}.xml`);
      drawingXml = `<drawing r:id="${rid}"/>`;
    }
    if (notes) {
      notesNo++;
      pkg.add(`xl/comments${notesNo}.xml`, HEAD + notes.comments, NOTES_CT.comments);
      pkg.relate(sheetRels, NOTES_REL.comments, `../comments${notesNo}.xml`);
      if (notes.threaded) {
        pkg.add(`xl/threadedComments/threadedComment${notesNo}.xml`, HEAD + notes.threaded, NOTES_CT.threaded);
        pkg.relate(sheetRels, NOTES_REL.threaded, `../threadedComments/threadedComment${notesNo}.xml`);
      }
    }
    const vml = notes ? (ole?.vmlShapes ? notes.vml.replace(/<\/xml>$/, () => `${ole.vmlTypes}${ole.vmlShapes}</xml>`) : notes.vml)
      : ole?.vmlShapes ? oleVml(si + 1, ole.vmlTypes, ole.vmlShapes) : null;
    if (vml) {
      vmlNo++;
      pkg.defaultType('vml', NOTES_CT.vml);
      pkg.add(vmlPath, vml);
      const vid = pkg.relate(sheetRels, NOTES_REL.vml, `../drawings/vmlDrawing${vmlNo}.vml`);
      drawingXml += `<legacyDrawing r:id="${vid}"/>`;
    }
    const dvOut = standIn ? [] : s.validations.filter((v) => validationUsesChemistry(v, chemHere));
    if (dvOut.length) { ms.validationsLeftOut = dvOut; ms.validationsLeftOutAt = dvOut.map((v) => s.validations.indexOf(v)); }
    const dvXml = standIn ? '' : validationsXml(s.validations.filter((v) => !dvOut.includes(v)), ruleFormula, longList, book.date1904 ? DAYS_1900_TO_1904 : 0);
    // links (Insert > Link): a place in the workbook as Excel's location, anything else through a relationship,
    // with the place in another file as its location
    // (a block of cells with the same link is one hyperlink with a range: Excel holds at most 65,530
    // hyperlinks in a worksheet, "Excel specifications and limits", support.microsoft.com)
    const linkXml: string[] = [];
    for (const B of linkBlocks(s)) {
      const ref = B.r1 === B.r2 && B.c1 === B.c2 ? cellName(B.r1, B.c1) : `${cellName(B.r1, B.c1)}:${cellName(B.r2, B.c2)}`;
      if (B.link.startsWith('#')) linkXml.push(`<hyperlink ref="${ref}" location="${xmlAttr(B.link.slice(1))}" display="${xmlAttr(s.shownText(B.r1, B.c1))}"/>`);
      else {
        const { target, place } = officeLink(B.link);
        linkXml.push(`<hyperlink ref="${ref}" r:id="${pkg.relate(path, REL.hyperlink, target, true)}"${place ? ` location="${xmlAttr(place)}"` : ''}/>`);
      }
    }
    const hyperlinks = linkXml.length ? `<hyperlinks>${linkXml.join('')}</hyperlinks>` : '';
    // printing: page setup, and the print area and titles as the workbook's names
    const page = pageSetupXml(own.pageSetup);
    pushAll(printTitleNames, printNames(own.pageSetup, s.name, si));
    const code = vba && own.codeName ? ` codeName="${xmlAttr(own.codeName)}"` : '';
    const outlinePr = outlinePrXml(s);
    const tabColor = own.excel?.tabColor ?? '';
    // (rows an Advanced Filter left out, with no AutoFilter: filterMode says that the sheet has rows a filter hid, ECMA-376 Part 1, 18.3.1.82)
    const filterMode = (!!s.filter && !filterTable) || leftOut.length > 0;
    const sheetPr = filterMode || page.fitToPage || outlinePr || code || tabColor
      ? `<sheetPr${code}${filterMode ? ' filterMode="1"' : ''}>${tabColor}${outlinePr}${page.fitToPage ? '<pageSetUpPr fitToPage="1"/>' : ''}</sheetPr>`
      : '';
    // where the sheet was scrolled to and what was selected, and the like, as the file had them
    const viewKey = fr || fc ? paneKey(fr, fc, true) : paneKey(sp?.rows ?? 0, sp?.cols ?? 0);
    const view = keptPanes(own.excel, viewKey, pane);
    const sparkExt = standIn ? '' : sparklinesExt(s.sparklines, s.name);
    pkg.add(path,
      `${HEAD}<worksheet xmlns="${MAIN}" xmlns:r="${RNS}">` +
      `${sheetPr}<dimension ref="${used}"/>` +
      `<sheetViews><sheetView${sheetViewAttrs(own.viewOpts)}${own.excel?.viewAttrs ?? ''}${fr || fc ? frozenViewTopLeft(own.excel, viewKey, fr ? ft : null, fc ? fl : null) : keptViewTopLeft(own.excel, viewKey)}${si === book.active ? ' tabSelected="1"' : ''} workbookViewId="0">${view}</sheetView></sheetViews>` +
      `<sheetFormatPr defaultRowHeight="${own.fileRowHeight?.pt ?? ptFromPx(DEFAULT_ROW_H)}"${own.fileRowHeight ? (own.fileRowHeight.custom ? ' customHeight="1"' : '') : ' customHeight="1"'}${own.fileRowHeight?.zero ? ' zeroHeight="1"' : ''}${outlineLevelAttrs(s)}/>` +
      (colXml.length ? `<cols>${colXml.join('')}</cols>` : '') +
      `<sheetData>${rowXml.join('')}</sheetData>${sheetProtectionXml(own.excel)}${filterXml}${withDxfs(own.excel?.sortState, own.excel?.sortDxfs, (d) => styles.keptDxf(d))}${standIn ? '' : customSheetViewsXml(book, own)}${merges}${cfXml}${dvXml}${hyperlinks}` +
      `${page.printOptions}${page.pageMargins}${page.pageSetup}${page.headerFooter}${page.breaks}${own.excel?.ignoredErrors ?? ''}${drawingXml}${ole?.oleObjects ?? ''}${tableParts}${worksheetExt(condFormatsExt(cfX14), sparkExt)}</worksheet>`,
      CT.sheet);
    const rid = pkg.relate('xl/workbook.xml', RELS.worksheet, `worksheets/sheet${si + 1}.xml`);
    sheetEntries.push(`<sheet name="${xml(s.name)}" sheetId="${si + 1}" r:id="${rid}"/>`);
    model.sheets.push(ms);
    gridSheets.push({ ms, name: s.name, si, keys, at: valueNow });
  }
  // the columns and rows each part points at, in a hidden name Excel moves when rows and columns are
  // put in or taken out (with the cells other sheets' parts point at: coordinators #771)
  const cross = crossRefs(gridSheets);
  heldCells(gridSheets, book.names.map((n) => ({ name: n.name, formula: n.formula, on: n.sheet?.name })), book.sheets.map((s) => s.name));
  for (const { ms, name, si } of gridSheets) {
    // (a dashboard's stand-in always has one, which says whose sheet it is when Excel gives the id of a deleted sheet to a new one)
    const grid = gridOf(ms, name, cross.get(name.toLowerCase())) ?? (ms.dashboard ? { cols: [0], rows: [0] } : null);
    if (grid) { ms.grid = grid; gridNames.push(gridNameXml(grid, name, si)); }
  }
  if (lists.length) {
    // (last, so the sheets' places in the list, which names and print areas go by, stay as they are)
    const n = book.sheets.length + 1;
    const rowXml: string[] = [];
    for (let r = 0; r < maxOf(lists.map((l) => l.items.length)); r++) {
      const cells = lists.map((l, c) => (r < l.items.length ? `<c r="${cellName(r, c)}" t="s"><v>${strings.index(excelCellText(l.items[r]), false)}</v></c>` : '')).join('');
      rowXml.push(`<row r="${r + 1}">${cells}</row>`);
    }
    pkg.add(`xl/worksheets/sheet${n}.xml`, `${HEAD}<worksheet xmlns="${MAIN}" xmlns:r="${RNS}"><sheetData>${rowXml.join('')}</sheetData></worksheet>`, CT.sheet);
    const rid = pkg.relate('xl/workbook.xml', RELS.worksheet, `worksheets/sheet${n}.xml`);
    sheetEntries.push(`<sheet name="${xml(listSheet)}" sheetId="${n}" state="hidden" r:id="${rid}"/>`);
    model.listSheet = listSheet;
    model.listSheetId = n;
    model.lists = lists.map(({ ref, text }) => ({ ref, text }));
  }

  pkg.relate('xl/workbook.xml', RELS.styles, 'styles.xml');
  pkg.add('xl/styles.xml', styles.toXml(), CT.styles);
  // the theme: the file's own while it isn't changed here (its fonts for each script, effects and
  // the rest kept), else made from the workbook's when it isn't Excel's own default
  const keptTheme = book.kept?.theme && book.kept.theme.look === JSON.stringify(book.theme) ? book.kept.theme.xml : null;
  if (keptTheme || book.theme) {
    pkg.relate('xl/workbook.xml', RELS.theme, 'theme/theme1.xml');
    pkg.add('xl/theme/theme1.xml', keptTheme ?? themeXml(book.theme!), CT.theme);
  }
  pkg.relate('xl/workbook.xml', RELS.sharedStrings, 'sharedStrings.xml');
  pkg.add('xl/sharedStrings.xml', strings.toXml(), CT.strings);
  if (persons.size) {
    pkg.relate('xl/workbook.xml', NOTES_REL.persons, 'persons/person.xml');
    pkg.add('xl/persons/person.xml', HEAD + persons.toXml(), NOTES_CT.persons);
  }

  // our own part: what Excel can't hold
  pkg.relate('xl/workbook.xml', RELS.customXml, '../customXml/item1.xml');
  pkg.add('customXml/item1.xml', `${HEAD}<chemIllustrator xmlns="${MODEL_NS}" version="1">${xml(JSON.stringify(model))}</chemIllustrator>`);
  pkg.relate('customXml/item1.xml', RELS.customXmlProps, 'itemProps1.xml');
  pkg.add('customXml/itemProps1.xml', `${HEAD}<ds:datastoreItem ds:itemID="{6D1F3A52-6C1B-4D5E-9A57-3C0B1E0C1A01}" xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml"><ds:schemaRefs><ds:schemaRef ds:uri="${MODEL_NS}"/></ds:schemaRefs></ds:datastoreItem>`, CT.itemProps);
  // other programs' data kept from the file read: custom XML, custom properties, add-ins' settings
  writeKeptParts(pkg, book.kept, { main: 'xl/workbook.xml', firstItem: 2 });
  // links to other workbooks, in the order their formulas number them ([1]Sheet1!A1)
  const linkIds = book.externalLinks.map((t) => writeTree(pkg, t, 'xl/workbook.xml')).filter((id): id is string => !!id);

  // cell metadata (dynamic arrays) and value metadata (rich values, with their parts)
  // (none when no cell points at one any more: the pictures deleted here don't ride along in the file, coordinators #770)
  const rich = anyRich ? (richPruned?.rich ?? book.excel?.richValues) : undefined;
  if (rich) writeRichParts(pkg, rich.trees, 'xl/workbook.xml');
  if (anyDynamic || rich) {
    const dyn = anyDynamic ? DYNAMIC_ARRAY_METADATA : null;
    const values = rich ? richMetadataXml(rich.metadata, dyn ? [dyn.type] : []) : null;
    const types = [...(dyn ? [dyn.type] : []), ...(values?.types ?? [])];
    pkg.relate('xl/workbook.xml', RELS.metadata, 'metadata.xml');
    pkg.add('xl/metadata.xml', `${HEAD}<metadata xmlns="${MAIN}" xmlns:xda="http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray">` +
      `<metadataTypes count="${types.length}">${types.join('')}</metadataTypes>${dyn?.future ?? ''}${values?.future ?? ''}${dyn?.cells ?? ''}${values?.values ?? ''}</metadata>`, CT.metadata);
  }

  // defined names (Name Manager): a sheet's own carry its place in the list of sheets
  const nameXml = book.liveNames().map((n) => {
    const local = n.sheet ? ` localSheetId="${book.sheets.indexOf(n.sheet)}"` : '';
    const f = n.formula.startsWith('=') ? n.formula : '=' + n.formula;
    return `<definedName name="${xmlAttr(n.name)}"${local}${n.comment ? ` comment="${xmlAttr(n.comment)}"` : ''}${n.hidden ? ' hidden="1"' : ''}>${xml(excelFunctionNames(fileFormula(f, true, EXCEL_FUNCTIONS), prefixes))}</definedName>`;
  });
  const allNames = [...filterNames, ...printTitleNames, ...nameXml, ...gridNames];
  pkg.add('xl/workbook.xml',
    `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${RNS}">${book.excel?.fileSharing ?? ''}<workbookPr${book.date1904 ? ' date1904="1"' : ''}${vba?.codeName ? ` codeName="${xmlAttr(vba.codeName)}"` : ''}/>${book.excel?.protection ?? ''}` +
    `<bookViews><workbookView activeTab="${book.active}"/></bookViews>` +
    `<sheets>${sheetEntries.join('')}</sheets>` +
    (linkIds.length ? `<externalReferences>${linkIds.map((id) => `<externalReference r:id="${id}"/>`).join('')}</externalReferences>` : '') +
    (allNames.length ? `<definedNames>${allNames.join('')}</definedNames>` : '') +
    // formulas are worked out again when Excel opens the file (unless nothing has changed them since Excel saved it)
    `<calcPr calcId="191029"${book.excel?.calcAttrs ?? ''}${anyFormula && !(book.excel?.calculated && !book.edits) ? ' fullCalcOnLoad="1"' : ''}/>` + customWorkbookViewsXml(book) +
    (pivotCaches.length ? `<pivotCaches>${pivotCaches.join('')}</pivotCaches>` : '') + '</workbook>',
    opts.macros ? CT.workbookMacros : CT.workbook);
  if (vba) {
    pkg.add('xl/vbaProject.bin', vba.project, CT.vbaProject);
    pkg.relate('xl/workbook.xml', RELS.vbaProject, 'vbaProject.bin');
    for (const [name, bytes] of Object.entries(vba.signatures)) {
      const kind = VBA_SIGNATURES.find((k) => k.file === name);
      if (!kind) continue;
      pkg.add(`xl/${name}`, bytes, kind.ct);
      pkg.relate('xl/vbaProject.bin', kind.rel, name);
    }
  }
  pkg.relate('', REL.officeDocument, 'xl/workbook.xml');
  pkg.relate('', REL.coreProps, 'docProps/core.xml');
  pkg.relate('', REL.extendedProps, 'docProps/app.xml');
  // the workbook's properties (File > Info) as the file had them, brought up to date
  // (`undated`: no times, for a workbook made afresh on every save, as a chart's data is)
  pkg.add('docProps/core.xml', corePropsXml(book.kept?.docProps, { undated: opts.undated }), CT.core);
  pkg.add('docProps/app.xml', appPropsXml(book.kept?.docProps), CT.app);
  return pkg.build();
}

const absRef = (R: Range) => `$${colName(R.c1)}$${R.r1 + 1}:$${colName(R.c2)}$${R.r2 + 1}`;

const OPS: Record<CompareOp, string> = { '<': 'lessThan', '<=': 'lessThanOrEqual', '>': 'greaterThan', '>=': 'greaterThanOrEqual', '=': 'equal', '<>': 'notEqual' };

/**
 * What Excel is given for a substructure filter, which it can't test: "does not equal" this text,
 * which keeps every row. Excel shows the column as filtered, and Clear Filter there takes it away,
 * so a substructure filter cleared in Excel is known to be cleared even when it hid no rows, and
 * rows shown again by hand there (the filter left on) are not taken for a cleared filter.
 */
export const SUBSTRUCTURE_FILTER_MARK = '(Chemweave substructure filter)';

/**
 * A worksheet's extLst from its extensions, in the order Excel writes them (conditional
 * formatting before sparklines); '' for none.
 */
const worksheetExt = (...exts: string[]): string => (exts.some(Boolean) ? `<extLst>${exts.join('')}</extLst>` : '');

/** Whether two saved cells with one SMILES hold the same molecule. */
const sameStructure = (a: ModelCell, b: ModelCell): boolean => !!a.structure && !!b.structure && sameMolecule(a.structure, b.structure, String(a.wrote ?? ''));

/** What Excel tests for "does not equal" to keep the cells that aren't blank ((Blanks) unticked): one space. */
const NOT_BLANK = ' ';

/** The cells of a filter's column under its header. */
const colBelow = (R: Range, c: number): Range => ({ r1: R.r1 + 1, c1: c, r2: R.r2, c2: c });

/**
 * The numbers of a filter or a rule on a range of cells moved between this program's count of days (from 1900) and the
 * file's: `by` -1 to write them, 1 to read them. Only in a workbook counting from 1904, and where the ranges hold dates
 * (cells with a date's format, blank ones too) and no other numbers, as the cells themselves are (holdsDate): one limit
 * can't be right for both, and is left as it is.
 */
function limitShift(s: Sheet, date1904: boolean | undefined, by: 1 | -1): (at: Range | Range[]) => (v: number) => number {
  const as = (v: number) => v;
  if (!date1904) return () => as;
  return (at) => {
    let code: string | undefined, times = false;
    // (the first 2000 places of them, no further down than the sheet is in use)
    let left = 2000;
    const look = (r: number, c: number): boolean => {
      const f = s.styleAt(r, c)?.numFmt;
      // (dates and times of day side by side: a limit under one day is a time's, any other a date's, whichever comes first)
      if (holdsDate(f, 1e5)) { const day = holdsDate(f, 0.5); if (day || !code) code = f; times ||= !day; return true; }
      const input = s.cell(r, c)?.input;
      return !input || (!input.startsWith('=') && !Number.isFinite(Number(input)));
    };
    for (const R of Array.isArray(at) ? at : [at]) {
      for (let r = R.r1; r <= Math.min(R.r2, Math.max(s.lastRow, R.r1)) && left > 0; r++) for (let c = R.c1; c <= R.c2 && left-- > 0; c++) if (!look(r, c)) return as;
    }
    if (!code) return as;
    const isTime = (v: number) => times && v >= 0 && v < 1;
    return by < 0 ? (v) => (!isTime(v) && holdsDate(code, v) ? v - DAYS_1900_TO_1904 : v) : (v) => (!isTime(v) && holdsDate(code, v + DAYS_1900_TO_1904) ? v + DAYS_1900_TO_1904 : v);
  };
}

/** A filter condition with its numbers changed. */
function withLimits(cond: Condition, fn: (v: number) => number): Condition {
  if (cond?.kind !== 'compare') return cond;
  const one = (v: number | string) => (typeof v === 'number' ? fn(v) : v);
  return { ...cond, value: one(cond.value), ...(cond.value2 !== undefined ? { value2: one(cond.value2) } : {}) };
}

/** A filter condition as Excel writes it (a substructure as SUBSTRUCTURE_FILTER_MARK, which Excel can't test: the rows it hid stay hidden). */
function filterColumnXml(colId: number, cond: Condition): string {
  // (attributes keep their tabs and line breaks: a filter on a cell of two lines still matches it)
  const val = (v: number | string) => xmlAttr(String(v));
  switch (cond.kind) {
    case 'values': {
      const blank = cond.allowed.includes('');
      return `<filterColumn colId="${colId}"><filters${blank ? ' blank="1"' : ''}>${cond.allowed.filter((a) => a !== '').map((a) => `<filter val="${xmlAttr(a)}"/>`).join('')}</filters></filterColumn>`;
    }
    case 'compare': {
      const one = (op: CompareOp, v: number | string) => `<customFilter${op === '=' ? '' : ` operator="${OPS[op]}"`} val="${op === '<>' && v === '' ? NOT_BLANK : val(v)}"/>`;
      const two = cond.join && cond.op2 && cond.value2 !== undefined ? one(cond.op2, cond.value2) : '';
      return `<filterColumn colId="${colId}"><customFilters${cond.join === 'and' && two ? ' and="1"' : ''}>${one(cond.op, cond.value)}${two}</customFilters></filterColumn>`;
    }
    case 'contains':
      // (* ? and ~ in the text are Excel's wildcards and escape: ~ before each makes it the character itself)
      return `<filterColumn colId="${colId}"><customFilters><customFilter val="*${val(cond.text.replace(/[*?~]/g, '~$&'))}*"/></customFilters></filterColumn>`;
    case 'substructure':
      return `<filterColumn colId="${colId}"><customFilters><customFilter operator="${OPS['<>']}" val="${val(SUBSTRUCTURE_FILTER_MARK)}"/></customFilters></filterColumn>`;
    default:
      return '';
  }
}

// ---------------------------------------------------------------- reading

/** A theme's colors in the order cells number them (18.8.3: light 1 before dark 1). */
// duplicate-ok: the order counts here, and it is not that of dml-color.ts's set of names
const THEME_SLOTS = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
/** Colours of Office's standard theme, for files that don't carry their own. */
const OFFICE_THEME = ['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47', '0563C1', '954F72'];
/** The first colours of Excel's old numbered palette. */
const INDEXED = ['000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF',
  '800000', '008000', '000080', '808000', '800080', '008080', 'C0C0C0', '808080', '9999FF', '993366', 'FFFFCC', 'CCFFFF', '660066', 'FF8080', '0066CC', 'CCCCFF',
  '000080', 'FF00FF', 'FFFF00', '00FFFF', '800080', '800000', '008080', '0000FF', '00CCFF', 'CCFFFF', 'CCFFCC', 'FFFF99', '99CCFF', 'FF99CC', 'CC99FF', 'FFCC99',
  '3366FF', '33CCCC', '99CC00', 'FFCC00', 'FF9900', 'FF6600', '666699', '969696', '003366', '339966', '003300', '333300', '993300', '993366', '333399', '333333'];

/** A colour element (rgb, theme with tint, or palette number) as "#rrggbb"; undefined for "automatic". */
function readColour(el: Element | null, theme: string[]): string | undefined {
  if (!el || isOn(el.getAttribute('auto'))) return undefined;
  let hex: string | undefined;
  const rgb = el.getAttribute('rgb');
  if (rgb) hex = rgb.slice(-6);
  else if (el.hasAttribute('theme')) hex = theme[Number(el.getAttribute('theme'))];
  else if (el.hasAttribute('indexed')) hex = INDEXED[Number(el.getAttribute('indexed'))];
  if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return undefined;
  const tint = Number(el.getAttribute('tint') ?? 0);
  return '#' + (tint ? applyTint(hex, tint) : hex).toLowerCase();
}

/** Horizontal alignments shown as another here: centered across the selection or spread out as centered, justified and filled as general. */
const SHOWN_H: Record<string, CellStyle['align'] | null> = { centerContinuous: 'center', distributed: 'center', justify: null, fill: null };

const BORDER_STYLES: Record<string, BorderStyle> = {
  thin: 'thin', hair: 'thin', medium: 'medium', thick: 'thick', double: 'double', dashed: 'dashed', mediumDashed: 'dashed',
  dashDot: 'dashed', mediumDashDot: 'dashed', dashDotDot: 'dotted', mediumDashDotDot: 'dashed', slantDashDot: 'dashed', dotted: 'dotted',
};

/** A shared string run's rPr children (CT_RPrElt, 18.4.7), in Excel's order. */
const RPR_PARTS = new Set(['rFont', 'charset', 'family', 'b', 'i', 'strike', 'outline', 'shadow', 'condense', 'extend', 'color', 'sz', 'u', 'vertAlign', 'scheme']);

/** An element with its known children and their values only, as written again here. */
function partsXml(el: Element, known: Set<string>): string {
  return `<${el.localName}>${Array.from(el.children).filter((k) => known.has(k.localName)).map((k) =>
    `<${k.localName}${Array.from(k.attributes).filter((a) => !a.prefix && /^(val|rgb|theme|indexed|tint|auto)$/.test(a.name)).map((a) => ` ${a.name}="${xmlAttr(a.value)}"`).join('')}/>`).join('')}</${el.localName}>`;
}

/** What a run shows over its cell, to tell whether its rPr as read still goes with it. */
function runShown(style: CellStyle | undefined, r: TextRun): string {
  const l = lookOver(style, { ...r, xr: undefined });
  return JSON.stringify([!!l.bold, !!l.italic, !!l.underline, l.underline ? l.ukind ?? l.excel?.u : undefined, !!l.strike, l.color, l.pos, l.font, l.size]);
}

/** What a cell's font looks like here, to tell whether a font kept from the file still goes with it. */
const fontLook = (l: CellStyle) => JSON.stringify([!!l.bold, !!l.italic, !!l.underline, l.color, l.font, l.size, strikeOf(l), vertOf(l), l.underline ? l.excel?.u : undefined]);
/** Struck through, lowered or raised: from the Font group (strike, pos; G5-26), or kept from the file. */
function strikeOf(l: CellStyle): boolean { return !!(l.strike || l.excel?.strike); }
function vertOf(l: CellStyle): string | undefined { return l.pos === 'sub' ? 'subscript' : l.pos === 'sup' ? 'superscript' : l.excel?.vertAlign; }

/**
 * A kept font (or run look) with its links to a theme other than the one written made fixed, the
 * rest as the file had it (outline, shadow, family, character set: review F2b-R07): a theme colour
 * other than the text's as the colour it shows here (`color`; none: the text's), and the heading
 * font (18.8.35 scheme major) as its name (`font`). The body font's link stays, as the cell follows
 * the theme's body font here too, and the text's colour (theme 1) follows the theme written.
 */
function unthemed(x: string, color: string | undefined, font: string | undefined): string {
  let out = x.replace(/<color\b[^>]*\btheme="(?!1")[^>]*\/>/g, color ? `<color rgb="FF${hex6(color)}"/>` : '<color theme="1"/>');
  if (/<scheme val="major"\/>/.test(out)) {
    out = out.replace(/<scheme val="major"\/>/g, '');
    if (font) out = out.replace(/<(name|rFont) val="[^"]*"\/>/, (_, tag: string) => `<${tag} val="${xmlAttr(font)}"/>`);
  }
  return out;
}

/**
 * Whether a font as written here (fontXml) has more than a font made from its look would: an
 * outline or shadow (18.8.22), condensed or extended, a character set, a family other than
 * Swiss, or a theme colour other than the text's.
 */
const fontHasMore = (x: string) => /<(outline|shadow|condense|extend|charset)\b|<family val="(?!2")|<color theme="(?!1"\/>)/.test(x);

/** A cell's text size as Excel takes one: 1 to 409 points (Excel specifications and limits), 11 where none is set. */
const cellSize = (pt: number | undefined): number => (Number.isFinite(pt) ? Math.max(1, Math.min(409, pt!)) : 11);

/** A font's or run's underline (18.4.13): single unless another of Excel's kinds is given. */
const EXCEL_U = new Set(['double', 'singleAccounting', 'doubleAccounting']);
// (Word's double kinds, from text pasted from a document, as Excel's double)
const uXml = (kind: string | undefined) => (kind && EXCEL_U.has(kind) ? `<u val="${kind}"/>` : kind && /^(wavyDouble)$/.test(kind) ? '<u val="double"/>' : '<u/>');

/** The parts of a font Excel writes, kept from the Normal style's (font 0) to write it back. */
const FONT_PARTS = new Set(['b', 'i', 'strike', 'condense', 'extend', 'outline', 'shadow', 'u', 'vertAlign', 'sz', 'color', 'name', 'family', 'charset', 'scheme']);

/** A font element as written again here (its known parts and their values only). */
const fontXml = (f: Element): string => partsXml(f, FONT_PARTS);

/** Notes a built-in currency format a file uses by its number (`said`: the numbers and codes the file defines itself, which stay its own). */
export function keepMoney(kept: ExcelStyles, id: number, said: ReadonlySet<string | number | null>): void {
  const code = MONEY_FORMATS[id];
  if (code && !said.has(id) && !said.has(code)) (kept.moneyFmts ??= {})[code] = id;
}

/**
 * The cell formats of a file (cellXfs), as cell styles: fonts as they show (a cell in the theme's
 * body font at 11 pt has no font or size of its own here). `faces` are the theme's fonts; the
 * Normal style's font as written goes in `kept`.
 */
function readStyles(doc: Document | null, theme: string[], faces: { minor: string; major: string } = { minor: 'Calibri', major: 'Calibri Light' }, kept: ExcelStyles = {}): (CellStyle | undefined)[] {
  if (!doc) return [];
  const root = doc.documentElement;
  const formats = new Map<number, string>(Object.entries({ ...BUILTIN_FORMATS, ...MONEY_FORMATS }).map(([k, v]) => [Number(k), v]));
  for (const f of kids(kid(root, 'numFmts'), 'numFmt')) {
    const id = Number(f.getAttribute('numFmtId')), code = f.getAttribute('formatCode') ?? 'General';
    // a code of the file's own that is also a built-in one's stays the file's own when saved
    if (!(id in BUILTIN_FORMATS) && Object.values(BUILTIN_FORMATS).includes(code)) (kept.numFmts ??= []).push(code);
    formats.set(id, code);
  }
  const said = new Set(kids(kid(root, 'numFmts'), 'numFmt').flatMap((f) => [f.getAttribute('formatCode'), Number(f.getAttribute('numFmtId'))]));
  for (const x of [...kids(kid(root, 'cellStyleXfs'), 'xf'), ...kids(kid(root, 'cellXfs'), 'xf')]) keepMoney(kept, Number(x.getAttribute('numFmtId') ?? 0), said);
  const fontEls = kids(kid(root, 'fonts'), 'font');
  const val = (el: Element, name: string) => kid(el, name)?.getAttribute('val');
  const on = (el: Element, name: string) => { const k = kid(el, name); return !!k && k.getAttribute('val') !== '0' && k.getAttribute('val') !== 'false' && k.getAttribute('val') !== 'none'; };
  const base = fontEls[0];
  // a font in the theme's scheme shows the theme's font, whatever name it was written with
  const faceOf = (f: Element) => (val(f, 'scheme') === 'minor' ? faces.minor : val(f, 'scheme') === 'major' ? faces.major : val(f, 'name') ?? undefined);
  const baseFace = (base && faceOf(base)) || faces.minor;
  const baseSize = base ? Number(val(base, 'sz') ?? 11) : 11;
  const fonts: CellStyle[] = fontEls.map((f) => {
    const st: CellStyle = {};
    if (on(f, 'b')) st.bold = true;
    if (on(f, 'i')) st.italic = true;
    if (on(f, 'u')) st.underline = true;
    const sz = Number(val(f, 'sz') ?? baseSize);
    // the underline's kind (18.8.53 / 18.18.85; single is the val's default)
    const uKind = st.underline ? val(f, 'u') : null;
    if (sz !== 11 && sz > 0) st.size = sz;
    const color = readColour(kid(f, 'color'), theme);
    if (color && color !== '#000000') st.color = color;
    const face = faceOf(f) || baseFace;
    // the theme's body font is no font of the cell's own
    if (face.toLowerCase() !== faces.minor.toLowerCase()) st.font = face;
    // raised, lowered or struck through: shown, and changed by the Font group's buttons (G5-26)
    const va = val(f, 'vertAlign');
    if (va === 'superscript') st.pos = 'sup';
    if (va === 'subscript') st.pos = 'sub';
    if (on(f, 'strike')) st.strike = true;
    if (uKind && uKind !== 'single') st.excel = { ...st.excel, u: uKind };
    const written = fontXml(f);
    if (fontHasMore(written)) st.excel = { ...st.excel, font: { xml: written, key: fontLook(st) } };
    return st;
  });
  const fills: (string | undefined)[] = kids(kid(root, 'fills'), 'fill').map((f) => {
    const p = kid(f, 'patternFill');
    const type = p?.getAttribute('patternType');
    if (!p || !type || type === 'none') return undefined;
    return readColour(kid(p, 'fgColor'), theme) ?? (type === 'solid' ? undefined : readColour(kid(p, 'bgColor'), theme));
  });
  // patterned fills (shown as the plain fill), with their colors, to write back
  const patterns: ExcelLook['pattern'][] = kids(kid(root, 'fills'), 'fill').map((f) => {
    const p = kid(f, 'patternFill');
    const type = p?.getAttribute('patternType');
    if (!p || !type || type === 'none' || type === 'solid') return undefined;
    const fg = readColour(kid(p, 'fgColor'), theme), bg = readColour(kid(p, 'bgColor'), theme);
    return { type, ...(fg ? { fg } : {}), ...(bg ? { bg } : {}) };
  });
  const borders: CellStyle['borders'][] = kids(kid(root, 'borders'), 'border').map((b) => {
    const out: Partial<Record<Side, Border>> = {};
    for (const side of ['left', 'right', 'top', 'bottom'] as Side[]) {
      const el = kid(b, side);
      const style = el?.getAttribute('style');
      if (el && style && style !== 'none') out[side] = { style: BORDER_STYLES[style] ?? 'thin', ...(readColour(kid(el, 'color'), theme) && readColour(kid(el, 'color'), theme) !== '#000000' ? { color: readColour(kid(el, 'color'), theme) } : {}) };
    }
    return Object.keys(out).length ? out : undefined;
  });
  // border styles shown as others here (hair as thin, dashDot as dashed…), to write back
  const borderNames: ExcelLook['borders'][] = kids(kid(root, 'borders'), 'border').map((b) => {
    const out: Partial<Record<Side, string>> = {};
    for (const side of ['left', 'right', 'top', 'bottom'] as Side[]) {
      const style = kid(b, side)?.getAttribute('style');
      if (style && BORDER_STYLES[style] && BORDER_STYLES[style] !== style) out[side] = style;
    }
    return Object.keys(out).length ? out : undefined;
  });
  // the named cell styles (Good, Heading 1, Hyperlink, the file's own…), by their base format's number
  const named = new Map<number, string>();
  const namedEls = new Map<number, Element>();
  const builtinOf = (cs: Element) => (cs.getAttribute('builtinId') !== null ? Number(cs.getAttribute('builtinId')) : undefined);
  for (const cs of kids(kid(root, 'cellStyles'), 'cellStyle')) {
    const key = namedStyleKey(cs.getAttribute('name') ?? '', builtinOf(cs));
    const xfId = Number(cs.getAttribute('xfId') ?? -1);
    if (cs.getAttribute('name') && key !== 'Normal' && builtinOf(cs) !== 0 && xfId > 0 && !named.has(xfId)) { named.set(xfId, key); namedEls.set(xfId, cs); }
    else if (builtinOf(cs) === 0 && cs.getAttribute('name') && cs.getAttribute('name') !== 'Normal') kept.normalName = cs.getAttribute('name')!;
  }
  const xfLook = (x: Element): CellStyle | undefined => {
    const st: CellStyle = { ...fonts[Number(x.getAttribute('fontId') ?? 0)] };
    const styleName = named.get(Number(x.getAttribute('xfId') ?? 0));
    if (styleName) st.cellStyle = styleName;
    const fill = fills[Number(x.getAttribute('fillId') ?? 0)];
    if (fill) st.fill = fill;
    const border = borders[Number(x.getAttribute('borderId') ?? 0)];
    if (border) st.borders = border;
    const fmt = formats.get(Number(x.getAttribute('numFmtId') ?? 0));
    if (fmt && !/^general$/i.test(fmt)) st.numFmt = fmt;
    const a = kid(x, 'alignment');
    if (a) {
      const h = a.getAttribute('horizontal');
      if (h === 'left' || h === 'right') st.align = h;
      else if (h === 'center' || h === 'centerContinuous' || h === 'distributed') st.align = 'center';
      const v = a.getAttribute('vertical');
      if (v === 'top') st.valign = 'top';
      else if (v === 'center' || v === 'justify' || v === 'distributed') st.valign = 'middle';
      if (isOn(a.getAttribute('wrapText'))) st.wrap = true;
      const ind = Number(a.getAttribute('indent') ?? 0);
      if (ind > 0) st.indent = ind;
      const rot = readTextRotation(a.getAttribute('textRotation'));
      if (rot) st.rotate = rot;
    }
    // Format Cells > Protection, for Excel (cells are locked, formulas shown, unless it says otherwise)
    const prot = kid(x, 'protection');
    if (prot?.getAttribute('locked') === '0' || prot?.getAttribute('locked') === 'false') st.unlocked = true;
    if (isOn(prot?.getAttribute('hidden'))) st.formulaHidden = true;
    // what shows here as the nearest thing, or not at all, written back as it was
    const pattern = patterns[Number(x.getAttribute('fillId') ?? 0)], sides = borderNames[Number(x.getAttribute('borderId') ?? 0)];
    const h = a?.getAttribute('horizontal'), v = a?.getAttribute('vertical'), order = Number(a?.getAttribute('readingOrder') ?? 0);
    const ex: ExcelLook = {
      ...st.excel,
      ...(pattern ? { pattern } : {}),
      ...(sides ? { borders: sides } : {}),
      ...(h && SHOWN_H[h] !== undefined ? { horizontal: h } : {}),
      ...(v === 'justify' || v === 'distributed' ? { vertical: v } : {}),
      ...(isOn(a?.getAttribute('shrinkToFit')) ? { shrinkToFit: true as const } : {}),
      ...(order === 1 || order === 2 ? { readingOrder: order } : {}),
    };
    if (Object.keys(ex).length) st.excel = ex;
    return Object.keys(st).some((k) => (st as Record<string, unknown>)[k] !== undefined) ? st : undefined;
  };
  const xfs = kids(kid(root, 'cellXfs'), 'xf').map(xfLook);
  // each named cell style's look and settings, to save back
  const styleXfs = kids(kid(root, 'cellStyleXfs'), 'xf');
  for (const [xfId, cs] of namedEls) {
    const x = styleXfs[xfId];
    const attrs = (el: Element | undefined, keep: RegExp) => Array.from(el?.attributes ?? []).filter((a) => !a.prefix && keep.test(a.name)).map((a) => ` ${a.name}="${xmlAttr(a.value)}"`).join('');
    (kept.named ??= []).push({
      name: cs.getAttribute('name')!, ...(builtinOf(cs) !== undefined ? { builtinId: builtinOf(cs) } : {}),
      attrs: attrs(cs, /^(customBuiltin|hidden|iLevel)$/), look: (x && xfLook(x)) || {}, apply: attrs(x, /^apply/),
    });
  }
  // the Normal style's font as written, when cells with no format of their own don't look as they do here
  const font0 = fontEls[Number(kids(kid(root, 'cellXfs'), 'xf')[0]?.getAttribute('fontId') ?? 0)];
  if (xfs[0] && font0) kept.normalFont = fontXml(font0);
  return xfs;
}

/** The theme's colours, in the order cell formats number them (light 1, dark 1, light 2, dark 2, accents…). */
export function readTheme(doc: Document | null): string[] {
  if (!doc) return OFFICE_THEME;
  const scheme = doc.getElementsByTagNameNS(DML, 'clrScheme')[0];
  if (!scheme) return OFFICE_THEME;
  const colour = (name: string) => {
    const el = kid(scheme, name);
    const c = el?.firstElementChild;
    return c ? themeSlotHex(c) ?? undefined : undefined;
  };
  return THEME_SLOTS.map((n, i) => colour(n) ?? OFFICE_THEME[i]);
}

/**
 * Excel writes characters XML can't hold as _xHHHH_ (a carriage return is _x000D_), and a typed
 * "_x" that would read as one as _x005F_x: undone on reading, and done on writing.
 */
const excelUnescape = (s: string) => s.replace(/_x([0-9A-Fa-f]{4})_/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
export const excelEscape = (s: string) => s.replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_').replace(/[\u0000-\u0008\u000B-\u001F]/g, (c) => `_x${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}_`);

/** A run of a shared string as the file has it: its whole look, or none (the cell's). */
interface FileRun {
  text: string;
  look?: { raw?: string; bold: boolean; italic: boolean; underline: boolean; ukind?: string; strike: boolean; color?: string; pos?: 'sub' | 'sup'; size?: number; font?: string; minor: boolean; /** Italic as Formula Style has it (n-BuLi), not by hand. */ styled?: boolean; /** Lowered and raised only as Formula Style has it. */ placed?: boolean };
}

/** A shared string's text, whether some of it is lowered or raised (chemistry), and its runs. */
function stringItem(si: Element, theme: string[] = []): { text: string; chem: boolean; runs?: FileRun[] } {
  const t = kid(si, 't');
  if (t) return { text: excelUnescape(t.textContent ?? ''), chem: false };
  let text = '', chem = false;
  // (each character's place in the file: the runs must say what chemistry formatting would, or the cell is not one)
  const placed: ('base' | 'sub' | 'sup')[] = [];
  const runs: FileRun[] = [];
  const on = (el: Element | null) => !!el && !['0', 'false', 'none'].includes(el.getAttribute('val') ?? '');
  for (const r of kids(si, 'r')) {
    const part = excelUnescape(kid(r, 't')?.textContent ?? '');
    text += part;
    const pr = kid(r, 'rPr');
    const va = kid(r, 'rPr', 'vertAlign')?.getAttribute('val');
    if (va === 'subscript' || va === 'superscript') chem = true;
    for (let i = 0; i < part.length; i++) placed.push(va === 'subscript' ? 'sub' : va === 'superscript' ? 'sup' : 'base');
    if (!part) continue;
    if (!pr) { runs.push({ text: part }); continue; }
    const sz = kid(pr, 'sz')?.getAttribute('val');
    runs.push({
      text: part,
      look: {
        ...(fontHasMore(partsXml(pr, RPR_PARTS)) ? { raw: partsXml(pr, RPR_PARTS) } : {}),
        bold: on(kid(pr, 'b')), italic: on(kid(pr, 'i')), underline: on(kid(pr, 'u')), strike: on(kid(pr, 'strike')),
        ...(on(kid(pr, 'u')) && (kid(pr, 'u')?.getAttribute('val') ?? 'single') !== 'single' ? { ukind: kid(pr, 'u')!.getAttribute('val')! } : {}),
        color: readColour(kid(pr, 'color'), theme),
        pos: va === 'subscript' ? 'sub' : va === 'superscript' ? 'sup' : undefined,
        size: sz ? Number(sz) : undefined,
        font: kid(pr, 'rFont')?.getAttribute('val') ?? undefined,
        minor: kid(pr, 'scheme')?.getAttribute('val') === 'minor',
      },
    });
  }
  // Chemistry formatting is turned on for the cell only where it would lower and raise just what
  // the file has lowered and raised (H2O with its 2 lowered). A cell with its own raised or lowered
  // run (x²) next to plain text such as CO2 keeps the file's runs as they are, with the formatting left unset:
  // on, it would restyle the plain text on screen and on save, and the cell's own raised run keeps automatic
  // chemistry off while it stands (showsChem), so typing new text in the cell is formatted again (the maintainer).
  if (chem) {
    const want: string[] = [], slanted: boolean[] = [];
    for (const p of chemPieces(text)) for (let i = 0; i < p.text.length; i++) { want.push(p.pos); slanted.push(!!p.italic); }
    if (want.length !== placed.length || want.some((w, i) => w !== placed[i])) chem = false;
    // (that formatting lowers, raises and slants them then: no looks of the cell's own, which would stay when it is turned off)
    else {
      let at = 0;
      for (const { text: part, look } of runs) {
        if (look) {
          look.placed = true;
          if (look.italic && slanted.slice(at, at + part.length).every((x) => x)) look.styled = true;
        }
        at += part.length;
      }
    }
  }
  return { text, chem, ...(runs.some((x) => x.look) ? { runs } : {}) };
}

/**
 * A shared string's runs as they differ from their cell (Excel gives each run its whole look,
 * font and size too): undefined when no part of the text looks different from the rest of it.
 */
function cellRuns(runs: FileRun[] | undefined, style: CellStyle | undefined, minorFont: string): TextRun[] | undefined {
  if (!runs) return undefined;
  const size = style?.size ?? 11;
  const out: TextRun[] = runs.map((r) => {
    if (!r.look) return { text: r.text };
    // (in a cell that is italic itself nothing says which of its text is by the style)
    let l = r.look.styled && !style?.italic ? { ...r.look, italic: false, raw: r.look.raw?.replace(/<i(?: [^>]*)?\/>/, '') } : r.look;
    // (nor, in one lowered or raised itself, which is by the style)
    if (l.placed && !style?.pos) l = { ...l, pos: undefined, raw: l.raw?.replace(/<vertAlign[^>]*>/, '') };
    // (the body font by the theme, which is the workbook's own: a font of its own where the cell has another)
    const face = l.minor ? minorFont : l.font;
    const font = face && face !== (style?.font ?? minorFont) ? face : undefined;
    const color = l.color && l.color !== (style?.color ?? '#000000') ? l.color : undefined;
    const run: TextRun = {
      text: r.text,
      ...(l.bold !== !!style?.bold ? { bold: l.bold } : {}),
      ...(l.italic !== !!style?.italic ? { italic: l.italic } : {}),
      ...(l.underline !== !!style?.underline ? { underline: l.underline } : {}),
      // (a kind other than the cell's, 'single' over a cell underlined another way)
      ...(l.underline && (l.ukind ?? '') !== ((style?.underline && style.excel?.u) || '') ? { underline: true, ukind: l.ukind ?? 'single' } : {}),
      // (off as well as on: a word left plain in a struck-through or lowered cell; review of F5, R05)
      ...(l.strike !== !!style?.strike ? { strike: l.strike } : {}),
      ...(color ? { color } : {}),
      ...((l.pos ?? 'base') !== (style?.pos ?? 'base') ? { pos: l.pos ?? 'base' } : {}),
      ...(l.size !== undefined && l.size !== size ? { size: l.size } : {}),
      ...(font ? { font } : {}),
    };
    // its rPr as the file had it, with the look it shows (G2-09, G2-19)
    if (l.raw) run.xr = JSON.stringify({ x: l.raw, k: runShown(style, run) });
    return run;
  });
  return joinedRuns(out);
}

/** A custom view naming the sheets as they are now (`renamed`: those renamed in Excel since it was saved, by their old names in small letters). */
function viewWithNames(v: CustomView, renamed: ReadonlyMap<string, string>): CustomView {
  const now = (name: string) => renamed.get(String(name).toLowerCase()) ?? name;
  return renamed.size ? { ...v, activeSheet: now(v.activeSheet), sheets: v.sheets.map((x) => ({ ...x, sheet: now(x.sheet) })) } : v;
}

/** A cell typed as it shows: text that would read as a number is kept as text. */
export function textInput(text: string): string {
  if (text === '') return '';
  const t = readTyped(text);
  return t.value === text && !t.formula && !text.startsWith("'") ? text : `'${text}`;
}

/** A yes/no attribute: Excel writes 1 and 0, other programs true and false. */
const isOn = (v: string | null | undefined) => v === '1' || v === 'true';
const isOff = (v: string | null) => !onOff(v, true);

const sameWrote = (a: Wrote, b: Wrote) =>
  typeof a === 'number' && typeof b === 'number' ? a === b || Math.abs(a - b) <= 1e-12 * Math.max(Math.abs(a), Math.abs(b)) : a === b;

/** One object's notes added to those of the ones before it. */
function added(all: ObjectNotes | null, more: ObjectNotes | null): ObjectNotes | null {
  // (into notes of its own: what reading one object said may be said again for a copy of it)
  if (!all || !more) return all ?? more?.copy() ?? null;
  all.join(more);
  return all;
}

/** The most things (cells, shapes, notes...) made from sheets, drawings, tables and notes used in more than one place, all those after each one's first together. */
const MOST_AGAIN = 100_000;
/** And from what PivotTables say of their records (their caches): many of them may well share a large one, which Excel keeps once. */
const MOST_PIVOTS_AGAIN = 3_000_000;
/** The most linked cells read from a sheet, and from all the sheets of a workbook together. */
const MOST_LINKS = 250_000, MOST_BOOK_LINKS = 1_000_000;
/** And of the parts charts keep (their colors, pictures): several charts may well share a large picture. */
const MOST_CHART_PARTS_AGAIN = 2_000_000;
/** The most rows of a workbook hidden because their sheets hide every row they don't list: those of two whole sheets. */
const MOST_UNLISTED = 2 * MAX_ROWS;

/** What is said when a sheet the workbook lists isn't in the file. */
const SHEET_MISSING = 'Some sheets are missing from this file; they were left empty.';
/** And when the file doesn't say which of its parts one is. */
const SHEET_LOST = 'This file doesn\'t say which of its parts some sheets are in; they were left empty here, and saving over the file leaves out what they held.';
/** What is said when something a sheet names isn't in the file. */
const PART_DAMAGED = 'Some drawings, charts, tables or notes of this file were damaged and were left out; the cells were read. Saving over the file leaves out what they held.';
const PART_MISSING = 'Some drawings, tables or notes are missing from this file and were left out; the cells were read.';
/** What is said when a part beside the cells is nested too deeply. */
const PART_DEEP = 'A part of this file (such as its styles or theme) is nested too deeply to be read and was left out; the cells were read.';
/** What is said when text cells point to text the file doesn't have. */
const TEXT_MISSING = 'The text of some cells is missing from this file; those cells were left empty.';

/** `f`, worked out once for each thing asked. */
function once<K, V>(f: (k: K) => V): (k: K) => V {
  const had = new Map<K, V>();
  return (k) => { let v = had.get(k); if (v === undefined && !had.has(k)) had.set(k, (v = f(k))); return v as V; };
}

/** Open an Excel file. */
export async function readXlsx(bytes: Uint8Array, deps?: Partial<XlsxPictures>): Promise<{ book: Workbook; warnings: string[] }> {
  const own = { read: true, had: false };
  try {
    return await readBook(bytes, own, deps);
  } catch (e) {
    // something in our own part that no check knew was damaged: the workbook is read as Excel shows it, rather than not at all
    if (!own.had || !(e instanceof TypeError || e instanceof RangeError)) throw e;
    let got: { book: Workbook; warnings: string[] };
    try { got = await readBook(bytes, { read: false, had: false }, deps); } catch { throw e; }
    return { book: got.book, warnings: ['What Chemweave saved in this workbook for itself is damaged, so everything came in as Excel shows it.', ...got.warnings] };
  }
}

/** The workbook, with what our own part says of it (`own.read`), when it has one (`own.had`). */
async function readBook(bytes: Uint8Array, own: { read: boolean; had: boolean }, _deps?: Partial<XlsxPictures>): Promise<{ book: Workbook; warnings: string[] }> {
  let pkg: PackageReader;
  try {
    pkg = new PackageReader(bytes);
  } catch (e) {
    throw e instanceof PackageError ? e : new Error('This is not an Excel workbook (or it is damaged).');
  }
  const wbPath = pkg.relOfType('', REL.officeDocument) ?? 'xl/workbook.xml';
  const wbDoc = pkg.xml(wbPath);
  if (!wbDoc || wbDoc.documentElement.localName !== 'workbook') throw new Error('This is not an Excel workbook (.xlsx or .xlsm).');
  const root = wbDoc.documentElement;
  const rels = pkg.rels(wbPath);
  const warnings: string[] = [];
  /** What the ChemDraw objects made structures had to say when they were read, added up over the workbook. */
  let oleNotes: ObjectNotes | null = null;
  const notKept = new Set<string>();
  /** The room left for the XML of the rules' looks, all sheets together. */
  const ruleXml = { left: MAX_RULE_XML };
  // (the bands of rows its array formulas cover, all sheets together: MAX_ARRAY_BANDS)
  let arrayBands = 0;
  // (and the times a cell was held against one of them: MAX_ARRAY_LOOKS)
  let arrayLooks = 0;
  /** What stays in the file on saving but isn't shown here. */
  const keptUnshown = new Set<string>();
  // dates counted from 1904 (the old Mac default) are held here counting from 1900, and saved back as they were
  const date1904 = isOn(kid(root, 'workbookPr')?.getAttribute('date1904'));
  const bookKept = readBookKept(root);
  // pictures placed in cells and other rich values: their parts and the metadata cells point into
  const metadataPath = [...rels.values()].find((r) => r.type === RELS.metadata)?.target ?? null;
  const richValues = readRichValues(pkg, wbPath, metadataPath);
  const pointers = new Map<Sheet, Map<number, number>>();
  // the cells holding them, by kind (Excel 365's #SPILL! and #CALC! are rich values too, and need no word)
  const richKind = richValueKinds(pkg, wbPath, metadataPath);
  let richCells = 0, richOther = false;
  // controls, data connections, query tables, background pictures, macro sheets and XML maps: named on opening
  const leftOut = new LeftOut();

  // (Excel gives each sheet a part of its own, and each sheet its own drawing, tables and notes; a file that names one part
  // again and again has it read again for each place, so what that makes is counted)
  const again = new RepeatRoom(MOST_AGAIN), pivotsAgain = new RepeatRoom(MOST_PIVOTS_AGAIN), chartPartsAgain = new RepeatRoom(MOST_CHART_PARTS_AGAIN), places = new Map<string, boolean>();
  let repeatsCut = false;
  /** Whether a part may be read for a place of the file (a sheet, a table of it): for its first place always, for others while there is room. A place that asks again gets the same answer. */
  const mayRead = (path: string, place: string | number, room = again, cost = () => xmlCost(pkg.bytes(path))): boolean => {
    const key = `${place} ${path}`;
    let may = places.get(key);
    if (may === undefined) {
      places.set(key, (may = room.may(path, cost)));
      if (!may) repeatsCut = true;
    }
    return may;
  };
  /** A picture of the file as the sheets show it, made once however many places show it. */
  const pictureOf = once((path: string) => { const bytes = pkg.bytes(path); return bytes ? bytesDataUrl(bytes, path, pkg.contentType(path)) : null; });
  // (a photo is turned by one angle only, so there is one turned copy of it, however its places say that angle: 90 or 450 degrees)
  const turnedPictures = new Map<string, string>();
  const placedOf = (src: string, rot = 0): string => {
    const by = turnedBy(src);
    if (!by || !turnsBy(rot, by)) return src;
    let turned = turnedPictures.get(src);
    if (turned === undefined) turnedPictures.set(src, (turned = placedSrc(src, by) ?? src));
    return turned;
  };
  const xmlAt = (path: string | null | undefined, place: string | number, room = again): Document | null => (path && mayRead(path, place, room) ? pkg.xml(path) : null);
  /** The drawings, charts, tables, PivotTables and notes that can't be read: each costs what it holds, said once, never the workbook. */
  const badParts = new Set<string>();
  const besideXml = (path: string): Document | null => {
    if (badParts.has(path)) return null;
    const bad = (e: unknown) => {
      const note = e instanceof PartTooDeep ? PART_DEEP : PART_DAMAGED;
      if (!warnings.includes(note)) warnings.push(note);
    };
    // (damaged relationships cost what the part is linked to, its pictures and charts or a table's query, not the part: they are dropped, and read as none)
    try { pkg.rels(path); } catch (e) { bad(e); const at = path.lastIndexOf('/') + 1; pkg.drop(`${path.slice(0, at)}_rels/${path.slice(at)}.rels`); }
    try { return pkg.xml(path); } catch (e) { badParts.add(path); bad(e); return null; }
  };
  /** xmlAt for one of those parts. */
  const besideAt = (path: string | null | undefined, place: string | number): Document | null => (path && mayRead(path, place, again) ? besideXml(path) : null);
  /** The room for the shapes of a sheet's embedded objects. */
  const shapeRoom = (si: number) => (shape: string, place: number, size: () => number): boolean => mayRead(shape, `${si} ${place}`, again, () => size() / 50);
  /** A chart's own part with those it leads to, kept once however many places show the chart. */
  const chartTrees = new Map<string, ReturnType<typeof readTree>>();
  let chartsFull = false;
  /** The same for one more place, or null when there is no room: then no more are read, for any chart. */
  const chartTree = (path: string): ReturnType<typeof readTree> => {
    if (chartsFull) return null;
    let tree = chartTrees.get(path);
    if (tree === undefined) tree = readTree(pkg, path, false, () => { if (!warnings.includes(DAMAGED_KEPT)) warnings.push(DAMAGED_KEPT); });
    if (tree && !treeFits(chartPartsAgain, tree)) { chartsFull = repeatsCut = true; chartTrees.clear(); return null; }
    chartTrees.set(path, tree);
    return tree;
  };
  /** What PivotTables say of their records, read once for all that share it. */
  const pivotCacheOf = once(besideXml);
  /** The text of a query table's part. */
  const queryText = once((path: string) => pkg.text(path));
  /** The linked cells and the unlisted hidden rows there is room for yet in the workbook. */
  let linksInBook = MOST_BOOK_LINKS, unlistedInBook = MOST_UNLISTED;
  const columnRoom = new ColumnRoom();
  /** The ChemDraw data of an embedded object and the cell it was saved for, found once for each part however many objects show it. */
  const cdxOf = once((bin: Uint8Array) => { const cdx = chemdrawCdx(bin); return cdx && { cdx, print: bytesHash(cdx) }; }), cellTagOf = once(oleCellTag);
  /** The structure in ChemDraw data and what reading it had to say, by the data's print: read once however many cells hold it (a structure is replaced when changed, never changed in place). */
  // (a print is short, so two structures can share one: each is kept with its own bytes, and a
  // structure is read again rather than another one's answer given for it)
  const chemdrawRead = new Map<string, { bytes: Uint8Array; contents: Contents | null; said: ObjectNotes | null }[]>();
  const structureIn = (cdx: Uint8Array, print: string) => {
    const same = chemdrawRead.get(print) ?? [];
    let got = same.find((x) => sameBytes(x.bytes, cdx));
    if (!got) {
      let said: ObjectNotes | null = null, contents: Contents | null = null;
      try { contents = _deps?.readChemdraw?.(cdx, book.drawingStyle, (n) => { said = n; }) ?? null; } catch { /* not readable here */ }
      same.push((got = { bytes: cdx, contents, said }));
      chemdrawRead.set(print, same);
    }
    return got;
  };

  const relTarget = (type: string) => [...rels.values()].find((r) => r.type === type && !r.external)?.target ?? null;
  // (an optional part that the file names but doesn't have, or that is damaged, an unclosed element, an entity or nested too deep, costs what it holds, said with `note`, not the
  // workbook, as Word's are read: docx-read.ts optionalXml; the part is dropped, so it is not read again or saved back)
  const optionalXml = (path: string | null, note: string): Document | null => {
    if (!path) return null;
    if (!pkg.has(path)) warnings.push(note);
    try { return pkg.xml(path); } catch (e) { pkg.drop(path); warnings.push(e instanceof PartTooDeep ? PART_DEEP : note); return null; }
  };
  const themeDoc = optionalXml(relTarget(RELS.theme), 'The theme of this file (its theme fonts and colors) was damaged or missing and was left out; the cells were read.');
  const theme = readTheme(themeDoc);
  const workbookTheme = readWorkbookTheme(themeDoc);
  const chartTheme = Object.fromEntries(THEME_SLOTS.map((n, i) => [n, theme[i]]));
  const stylesDoc = optionalXml(relTarget(RELS.styles), 'The cell styles of this file (its number formats, fonts, fills and borders) were damaged or missing and were left out; the cells were read.');
  // (only a cell's number format tells a date from a number: without them the 1462 days a 1904 workbook's dates are lower by can't be put back)
  if (date1904 && !stylesDoc && relTarget(RELS.styles)) warnings.push('This workbook counts its dates from 1904. Without its cell styles, dates in it can\'t be told from other numbers: its dates, and formulas that use them, may be about four years (1,462 days) too early.');
  const excelStyles: ExcelStyles = {};
  const xfs = readStyles(stylesDoc, theme, themeOf(workbookTheme), excelStyles);
  // the font cells show with none of their own (the theme's body font), which a run of rich text in one isn't set apart by
  const baseFont = themeOf(workbookTheme).minor;
  const colourOf = (el: Element | null) => readColour(el, theme);
  const dxfs = readDxfs(stylesDoc, colourOf);
  const dxfEls = stylesDoc ? kids(kid(stylesDoc.documentElement, 'dxfs'), 'dxf') : [];
  // (what a kept PivotTable's parts point at by number)
  const pivotFormats: PivotFormats = {
    numFmts: new Map(stylesDoc ? kids(kid(stylesDoc.documentElement, 'numFmts'), 'numFmt').map((f) => [Number(f.getAttribute('numFmtId')), f.getAttribute('formatCode') ?? 'General']) : []),
    dxfs: dxfEls.map(mainXml),
  };
  /** The number formats the file defines, by number and by code (keepMoney): gathered once, as a PivotTable can have thousands of value fields. */
  const saidFormats = new Set<string | number>([...pivotFormats.numFmts.keys(), ...pivotFormats.numFmts.values()]);
  const personsPath = relTarget(NOTES_REL.persons);
  const personsDoc = optionalXml(personsPath, 'The list of people who wrote this file\'s threaded comments was damaged or missing and was left out; the comments were read without their authors\' names.');
  const ssPath = relTarget(RELS.sharedStrings);
  // (never opened with its text cells empty: a save would make that permanent)
  let sharedDoc: Document | null = null;
  try { sharedDoc = ssPath ? pkg.xml(ssPath) : null; } catch (e) {
    if (!(e instanceof PartRefused) || !/not readable XML/.test(e.message)) throw e;
    throw new PartRefused('The part of this workbook that holds its text is damaged, so it was not opened. The file was not changed. In Excel, File ▸ Open ▸ Browse, then Open and Repair from the arrow beside Open, may recover it.');
  }
  const shared = sharedDoc ? kids(sharedDoc.documentElement, 'si').map((si) => stringItem(si, theme)) : [];

  // our own part, if this file was saved here (found by name: programs that keep it don't all keep its link)
  let model: Model | null = null, damagedKept = { structures: 0, charts: 0, dashboards: 0, rules: 0, filters: 0 };
  const custom = pkg.names().filter((n) => /^customXml\/item\d*\.xml$/i.test(n)).map((n) => {
    try { return pkg.xml(n); } catch { return null; }
  }).find((d) => d?.documentElement.namespaceURI === MODEL_NS);
  if (custom && own.read) {
    own.had = true;
    try {
      const m = JSON.parse(custom.documentElement.textContent ?? '');
      if (m?.app === 'Chem Illustrator' && m.version === 1) {
        model = m as Model;
        damagedKept = soundModel(model);
      }
    } catch {
      model = null;
    }
  }

  // (the hidden sheet saved here to hold long drop-down lists is not one of the workbook's own)
  const allSheetEls = kids(kid(root, 'sheets'), 'sheet');
  // that sheet's cells, by column: the lists as they are now (edited in Excel, or as saved)
  const listCells = new Map<number, Map<number, string>>();
  // (while it is still hidden: one shown in Excel, or a sheet of that name made there after it was deleted, is the workbook's own)
  const listEl = model?.listSheet ? allSheetEls.find((el) => el.getAttribute('name') === model.listSheet && /^(hidden|veryHidden)$/.test(el.getAttribute('state') ?? '')
    && (model.listSheetId === undefined || Number(el.getAttribute('sheetId')) === model.listSheetId)) : undefined;
  // (nor one outside the file, whose place may be the name of a part in it)
  const inFile = (el: Element) => { const rel = rels.get(rAttr(el, 'id') ?? ''); return rel?.external ? undefined : rel?.target; };
  /** The names of the tables each sheet has in the file now, by its name, both in lower case (a later sheet's too, before it is read; our own copy's are those it had when saved here). */
  let fileTables: Map<string, Set<string>> | undefined;
  const tablesOfFile = (): Map<string, Set<string>> => {
    if (fileTables) return fileTables;
    fileTables = new Map();
    sheetEls.forEach((el, si) => {
      const path = inFile(el), names = new Set<string>();
      if (path) for (const [rid, r] of pkg.rels(path)) {
        const t = r.type === RELS.table && !r.external ? besideAt(r.target, `${si} ${rid}`)?.documentElement : undefined, name = t?.getAttribute('displayName') ?? t?.getAttribute('name');
        if (name) names.add(name.toLowerCase());
      }
      fileTables!.set((el.getAttribute('name') ?? '').toLowerCase(), names);
    });
    return fileTables;
  };
  /** Whether a name with its sheet before it is a table's: not one the file gives that sheet for its own, which the name with the sheet then means. */
  const isTableOfFile = ({ sheet, name }: { sheet: string; name: string }): boolean => {
    const low = name.toLowerCase(), on = sheet.toLowerCase(), tables = tablesOfFile();
    if (definedNames.some((d) => d.getAttribute('name')?.toLowerCase() === low && allSheetEls[Number(d.getAttribute('localSheetId') ?? NaN)]?.getAttribute('name')?.toLowerCase() === on)) return false;
    // (a sheet given another name in Excel is not in the file under the one our copy has, and the table may have moved to another sheet since; a workbook's name goes before that one)
    return !!tables.get(on)?.has(low) || (!definedNames.some((d) => d.getAttribute('localSheetId') === null && d.getAttribute('name')?.toLowerCase() === low) && [...tables.values()].some((x) => x.has(low)));
  };
  /** The same when the workbook was saved here: by the tables our own copy has on that sheet. */
  const wasTable = (own: { sheet: string; name: string }): boolean => {
    const low = own.name.toLowerCase(), has = (x: ModelSheet) => !!x.tables?.some((t) => String(t.name).toLowerCase() === low);
    if (!own.sheet) return !!model?.sheets.some(has);
    const on = model?.sheets.find((x) => x.name.toLowerCase() === own.sheet.toLowerCase());
    return on ? has(on) && !on.namesOfTables?.some((n) => n.toLowerCase() === low) : isTableOfFile(own);
  };
  const listPath = listEl ? inFile(listEl) : undefined;
  for (const row of kids(kid(listPath ? pkg.xml(listPath)?.documentElement ?? null : null, 'sheetData'), 'row')) {
    for (const c of kids(row, 'c')) {
      const at = parseCellRef(c.getAttribute('r') ?? '');
      if (!at) continue;
      const t = c.getAttribute('t'), v = kid(c, 'v')?.textContent ?? '';
      // (a number or date typed there in Excel: as the cell shows it, not its stored value)
      const code = xfs[Number(c.getAttribute('s') ?? 0)]?.numFmt;
      const n = Number(v);
      // (General keeps every digit, as this program typed it; a shown text with a comma, 1,234 say,
      // would split into two items, so the number stays as stored then)
      const shownNumber = () => {
        if (v.trim() === '' || !Number.isFinite(n) || !code || /^general$/i.test(code)) return v;
        const shown = formatValue(date1904 && holdsDate(code, n + DAYS_1900_TO_1904) ? n + DAYS_1900_TO_1904 : n, code).text;
        return shown.includes(',') ? v : shown;
      };
      const text = t === 's' ? (v.trim() === '' ? '' : shared[Number(v)]?.text ?? '') : t === 'inlineStr' ? stringItem(kid(c, 'is')!, theme).text : t === 'str' ? excelUnescape(v) : t === 'b' ? (v.trim() === '' ? '' : isOn(v) ? 'TRUE' : 'FALSE') : !t || t === 'n' ? shownNumber() : v;
      let col = listCells.get(at.col);
      if (!col) listCells.set(at.col, (col = new Map()));
      col.set(at.row, text);
    }
  }
  /** A list's items when its source is on that hidden sheet (null for any other source). */
  const listItems = (value1: string | undefined): string[] | null => {
    if (!listEl || !model?.listSheet || !value1?.startsWith('=')) return null;
    const bang = value1.lastIndexOf('!');
    const sheetPart = value1.slice(1, bang);
    const name = sheetPart.startsWith("'") ? sheetPart.slice(1, -1).replace(/''/g, "'") : sheetPart;
    const R = bang > 0 && name === model.listSheet ? parseRange(value1.slice(bang + 1).replace(/\$/g, '')) : null;
    if (!R) return null;
    const out: string[] = [];
    // (the cells the sheet has, in order, not every cell of the reference: a hostile one may be the whole sheet)
    for (const c of [...listCells.keys()].filter((c) => c >= R.c1 && c <= R.c2).sort((a, b) => a - b)) {
      const col = listCells.get(c)!;
      for (const r of [...col.keys()].filter((r) => r >= R.r1 && r <= R.r2).sort((a, b) => a - b)) {
        const x = col.get(r)!;
        if (x !== '') out.push(x);
      }
    }
    return out;
  };
  const sheetEls = allSheetEls.filter((el) => el !== listEl);
  if (!sheetEls.length) throw new Error('This workbook has no sheets.');
  const names = sheetEls.map((s, i) => s.getAttribute('name') || `Sheet${i + 1}`);
  const book = new Workbook(names);
  book.date1904 = date1904;
  // the Normal style, when cells with no format of their own don't look as they do here
  book.normalStyle = xfs[0];
  if (Object.keys(excelStyles).length) book.excelStyles = excelStyles;
  // (the file's tab number counts the hidden lists sheet too: the book's sheet at that tab)
  const fileTab = Number(kid(root, 'bookViews', 'workbookView')?.getAttribute('activeTab') ?? 0);
  const activeTab = listEl ? Math.max(0, sheetEls.indexOf(allSheetEls[fileTab])) : fileTab;
  if (sheetEls.some((s) => s.getAttribute('state') === 'hidden' || s.getAttribute('state') === 'veryHidden')) notKept.add('hidden sheets (shown here)');
  // data connections (Power Query's), kept whole with the query tables of the tables they fill
  const keepConnections = connectionsKept(pkg, wbPath);
  leftOut.workbook(pkg, wbPath, sheetEls.map((el) => rels.get(rAttr(el, 'id') ?? '')?.type ?? ''), keepConnections);
  const keptQueries = new Set<string>();
  const definedNames = kids(kid(root, 'definedNames'), 'definedName');
  const blocksNamed = namesOfBlocks(definedNames.map((d) => ({ name: d.getAttribute('name') ?? '', formula: readFileFormula(bareFormula(d.textContent)) })).filter((n) => n.name && n.formula && !isBuiltInName(n.name)));
  // (Excel saves a histogram's or box chart's references as hidden names of its own, _xlchart.v1.0 and so on, each naming the cells)
  const chartNames = new Map(definedNames.map((d) => [d.getAttribute('name') ?? '', d.textContent ?? '']).filter(([n]) => /^_xlchart\./i.test(n)) as [string, string][]);
  /** A histogram's or box chart's part with the cells in place of those names, so everything read from it (labels, levels, what it charts) finds them. */
  const withChartCells = (doc: Document): Document => {
    if (chartNames.size) for (const f of Array.from(doc.getElementsByTagNameNS(CX_NS, 'f'))) {
      const cells = chartNames.get((f.textContent ?? '').trim());
      if (cells) f.textContent = cells;
    }
    return doc;
  };
  const nameSet = new Set(definedNames.map((d) => (d.getAttribute('name') ?? '').toUpperCase()));
  const nameCase = new Map(definedNames.map((d) => [(d.getAttribute('name') ?? '').toUpperCase(), d.getAttribute('name') ?? '']));

  if (model?.drawingStyle && typeof model.drawingStyle === 'object') book.drawingStyle = { ...book.drawingStyle, ...soundStyle({ ...model.drawingStyle }, { ...book.drawingStyle }) };
  // other programs' data (custom XML, custom properties, add-ins' settings), to save back
  book.kept = readKeptParts(pkg, { main: wbPath, damaged: (note) => { if (!warnings.includes(note)) warnings.push(note); }, ours: (r) => r.namespaceURI === MODEL_NS, theme: true, ...(keepConnections ? { trees: [KEPT_FEATURE_REL.connections] } : {}) });
  if (book.kept?.theme) book.kept.theme.look = JSON.stringify(workbookTheme);
  // links to other workbooks (formulas reading [1]Sheet1!A1), kept as they are to save back in the same order
  // (formulas name each link by its place in the list, so each keeps one: a damaged or missing one as a link to the same workbook without its saved values)
  const linkTree = once((path: string): Pick<KeptTree, 'parts' | 'rels'> | null => {
    let damaged = false;
    try {
      const tree = pkg.has(path) ? readTree(pkg, path, false, () => { damaged = true; }) : null;
      if (!tree || damaged) return null;
      // (its XML names the workbook by a relationship, which may be what is missing; read from the text, as the part can be tens of megabytes)
      const text = tree.parts.find((p) => p.path === path)?.xml;
      if (text !== undefined && !/[<:]externalLink[\s>]/.test(text)) return null; // (another kind of part)
      const book = /[<:]externalBook\s([^<>]*)/.exec(uncommented((text ?? '').slice(0, 10_000)))?.[1] ?? '', id = /:id\s*=\s*["']([^"']*)["']/.exec(book)?.[1];
      if (id && !pkg.rels(path).has(id)) return null;
      return { ...tree, parts: tree.parts.map((p) => (p.type || p.path !== path ? p : { ...p, type: LINK_TYPE })) };
    } catch (e) {
      if (e instanceof PartTooDeep) throw e;
      return null; // its relationships are damaged
    }
  });
  const say = (note: string) => { if (!warnings.includes(note)) warnings.push(note); };
  const usedLinks = new Set<string>();
  let lost = 0;
  for (const ref of kids(kid(root, 'externalReferences'), 'externalReference')) {
    const named = rels.get(rAttr(ref, 'id') ?? ''), r = named && !named.external && named.type.endsWith('/externalLink') ? named : undefined;
    const whole = r ? linkTree(r.target) : null, got = whole && treeFits(again, whole) ? whole : null, bare = got ? null : bareLink(pkg, r?.target ?? '');
    if (bare) {
      if (++lost > MOST_LOST_LINKS) { say(LINKS_CUT); break; }
      // (one listed too many times for its size: the links after it keep their places)
      if (whole) repeatsCut = true; else say(bare.known ? DAMAGED_LINK : LOST_LINK);
    }
    let tree: Pick<KeptTree, 'parts' | 'rels'> = got ?? bare!, path = r?.target ?? '';
    // (each is saved as a part of its own: one the list names twice, or that isn't in the file, gets a name nothing has)
    if (bare || usedLinks.has(partKey(path))) {
      const from = path;
      for (let n = usedLinks.size + 1; path === from || pkg.has(path) || usedLinks.has(partKey(path)); n++) path = `xl/externalLinks/externalLink${n}.xml`;
      tree = { parts: tree.parts.map((p) => (p.path === from ? { ...p, path } : p)), rels: tree.rels.map((x) => (x.from === from ? { ...x, from: path } : x)) };
    }
    usedLinks.add(partKey(path));
    book.externalLinks.push({ from: 'main', type: r?.type ?? `${RNS}/externalLink`, path, parts: tree.parts, rels: tree.rels });
  }
  if (!pkg.typesSound()) say(pkg.typesDeep ? DEEP_KEPT : NO_TYPES_NOTE);
  // another program's text is shown as it wrote it (Q1 stays Q1); ours as it was made here
  book.autoChem = !!model && model.autoChem !== false;

  // macros (.xlsm): kept byte for byte to save back, never run
  const vbaPath = relTarget(RELS.vbaProject);
  const vbaBytes = vbaPath ? pkg.bytes(vbaPath) : null;
  if (vbaPath && !vbaBytes) say('The macros of this file are missing from it and were left out.');
  if (vbaPath && vbaBytes) {
    const signatures: Record<string, Uint8Array> = {};
    for (const r of pkg.rels(vbaPath).values()) {
      const kind = VBA_SIGNATURES.find((k) => k.rel === r.type);
      const b = kind ? pkg.bytes(r.target) : null;
      if (kind && b) signatures[kind.file] = b;
    }
    const codeName = kid(root, 'workbookPr')?.getAttribute('codeName') ?? undefined;
    book.macros = { project: vbaBytes, signatures, ...(codeName ? { codeName } : {}) };
  }

  // (with the columns given to Excel as substructure filters, SUBSTRUCTURE_FILTER_MARK, that Excel's copy still has)
  const filters: { s: Sheet; f: Filter; marked?: Set<number> }[] = [];
  /** Tables made in Excel: given ids once every saved table's id is known (so none is shared). */
  const foreignTables: TableDef[] = [];
  // (a table id our copy gives once only: a file saved with two tables of one id, before ids were
  // kept apart, gives the second a new one)
  const ourTableIds = new Set<number>();
  // (PivotTables and data tables made or changed in Excel: their ids too, once every saved one is known)
  const foreignPivots: PivotTable[] = [];
  // (each such PivotTable's sheet, and the id our copy gave it, which its PivotCharts point at)
  const pivotWas = new Map<PivotTable, { s: Sheet; id: number }>();
  // each PivotTable's parts in this file, for the ones that turn out not to be laid out here
  const pivotFiles = new Map<PivotTable, KeptPivot>();
  const keptPivotCaches = new Map<string, KeptPivotCache>();
  const foreignDataTables: DataTable[] = [];
  // (and, as for tables, a PivotTable or data table id our copy gives once only: a second saved
  // with an id already taken, on another sheet say, keeps what our copy says of it with a new id)
  const ourPivotIds = new Set<number>(), ourDataTableIds = new Set<number>();
  const foreignCharts: Chart[] = [];
  // (the same for charts, and for dashboards' tiles: a second with an id already taken gets a new one)
  const ourChartIds = new Set<number>(), ourTileIds = new Set<number>();
  const foreignTiles: Tile[] = [];
  /** Cells added or changed in Excel on dashboards' stand-ins, by dashboard. */
  const excelCells: { after: Sheet; cells: [number, Cell][]; changed: number; objects: SheetObject[]; notes: [number, CellNote][]; charts: Chart[]; ole: KeptSheetOle[]; hiddenRows: number[]; hiddenCols: number[]; widths: [number, number][]; heights: [number, number][] }[] = [];
  /** Charts added in Excel on dashboards' stand-ins (not the stand-in's own, made for its tiles), by dashboard. */
  const dashCharts = new Map<Sheet, Chart[]>();
  /** The entry of a dashboard in excelCells (made when its sheet is read; used when Excel added something to it). */
  const excelOn = new Map<Sheet, (typeof excelCells)[number]>();
  const sheetDocs: { name: string; ws: Element | null; sheetId?: number }[] = [];
  let unknownFormulas = 0;
  /** Formulas reading other workbooks ([1]Sheet1!A1): kept for Excel, not worked out here. */
  let linkedFormulas = 0;
  const countFormula = (text: string) => {
    notePrefixes(text, book.excelPrefixes);
    if (readsOtherWorkbook(text)) linkedFormulas++;
    else if (usesUnknownFunction(text, nameSet)) unknownFormulas++;
  };
  let foreignPictures = 0;
  // pictures cut to a shape this program doesn't draw (shown as rectangles)
  let reshapedPictures = 0;
  // the values formulas had in the file, for those this program can't work out
  const formulaValues = new Map<Sheet, Map<number, FileValue>>();
  /** The cells holding dates in a workbook counting from 1904: their numbers here are not the file's. */
  const dates1904 = new Map<Sheet, Set<number>>();
  // each shared text's runs in a cell's style, made once: thousands of cells can hold one long text
  const runsMade = new WeakMap<FileRun[], Map<CellStyle | undefined, TextRun[] | undefined>>();
  const runsFor = (file: FileRun[], style: CellStyle | undefined): TextRun[] | undefined => {
    let by = runsMade.get(file);
    if (!by) runsMade.set(file, (by = new Map()));
    if (!by.has(style)) by.set(style, cellRuns(file, style, baseFont));
    return by.get(style);
  };
  /** Formulas the file saved no value for. */
  let unvalued = 0;
  const restored = { structures: 0, changed: 0 };
  /** The cells whose structure could be any of several with the same SMILES. */
  const unsureCells: string[] = [];
  /** The cells that show what another program saved (each once); and each formula left out as it reads a cell cut away there (cutAway), with its cell. */
  const changedCells = new Set<string>(), cutFormulas: string[] = [];
  /** Each sheet with a part of ours, and every sheet's values, for the formulas whose cells were cut away in Excel (cutAway). */
  const parts: { s: Sheet; ms: ModelSheet; m: Mover; raw: Map<number, Wrote>; put: PutBack[] }[] = [], raws: Map<number, Wrote>[] = [];
  const oleObjects: KeptSheetOle[] = [];
  /** Embedded objects that can't be kept (their data isn't in the file: linked objects), by program. */
  const lostOle: string[] = [];
  /** Structures changed in ChemDraw from Excel that can't be read here, kept as the objects they are. */
  const keptOver = new Set<KeptSheetOle>();
  /** Of those, the ones kept over their cells because the cell was also edited in Excel (text typed there, or a formula). */
  const keptOverTyped = new Set<KeptSheetOle>();
  /** Copies made in Excel of a structure's ChemDraw object saved here (each structure is saved once, at its cell). */
  let ownCopies = 0;
  /**
   * Our saved copy of each sheet of the file: by its id, else its name, each only where no other sheet has it by more than
   * that; and by its place in a file saved before the ids were noted (a sheet added in Excel, which has an id of its own,
   * is not the saved sheet that was at its place). LibreOffice numbers the sheets again by their places, so in its files
   * the name goes first.
   */
  const savedSheets: (ModelSheet | undefined)[] = [];
  if (model) {
    const taken = new Set<ModelSheet>();
    const take = (find: (si: number) => ModelSheet | undefined) => {
      const got = sheetEls.map((_, si) => (savedSheets[si] ? undefined : find(si)));
      got.forEach((x, si) => { if (x && !taken.has(x)) { savedSheets[si] = x; taken.add(x); } });
    };
    const byId = new Map<number, ModelSheet>(), byName = new Map<string, ModelSheet>();
    for (const x of model.sheets) {
      if (x.id !== undefined && !byId.has(x.id)) byId.set(x.id, x);
      if (!byName.has(x.name)) byName.set(x.name, x);
    }
    // (Excel gives a new sheet the id of a deleted last sheet. The hidden name of the sheet's columns and rows goes with a deleted
    // sheet and stays with a renamed one: a sheet of another name without it is new, in a file whose program keeps such names; and
    // so is one of the same name, where another sheet still has its hidden name, as Excel's Document Inspector takes all of them out)
    const gridded = new Set(definedNames.filter((d) => d.getAttribute('name') === GRID_NAME && /^\s*\d+\s*$/.test(d.getAttribute('localSheetId') ?? '')).map((d) => Number(d.getAttribute('localSheetId'))));
    let app: Element | null = null;
    // (its note is readKeptParts', or is given here for one no relationship names)
    try { app = pkg.xml('docProps/app.xml')?.documentElement ?? null; } catch (e) { const note = e instanceof PartTooDeep ? DEEP_KEPT : DAMAGED_KEPT; if (!warnings.includes(note)) warnings.push(note); }
    const application = kid(app, 'Application')?.textContent?.trim() ?? '';
    const keepsNames = gridded.size > 0 || /^Microsoft/i.test(application);
    const isNew = (x: ModelSheet, si: number) => (x.name === book.sheets[si].name ? gridded.size > 0 : keepsNames) && !!x.grid && !gridded.has(allSheetEls.indexOf(sheetEls[si]));
    const ids = () => take((si) => { const x = byId.get(Number(sheetEls[si].getAttribute('sheetId') ?? NaN)); return x && !isNew(x, si) ? x : undefined; });
    const names = () => take((si) => { const x = byName.get(book.sheets[si].name); return x && !isNew(x, si) ? x : undefined; });
    // (nor is it known which program saved a file with none, or with properties that can't be read: a sheet with its own name is the likelier)
    if ((!application && !gridded.size) || /^LibreOffice/i.test(application)) { names(); ids(); } else { ids(); names(); }
    if (!byId.size && model.sheets.length === book.sheets.length) take((si) => model.sheets[si]);
  }
  const savedSheetOf = (_el: Element, si: number): ModelSheet | undefined => savedSheets[si];
  /** The workbook's saved structures, by the SMILES each was saved as: a cell copied in Excel is told by it (null where different structures have one SMILES, such as R1 and R2, both *). */
  const savedStructures = new Map<string, ModelCell | null>();
  /** And by the cell each was saved in and its SMILES (null where different ones on two sheets have both), for a copy told by its picture's name. */
  const savedAt = new Map<string, ModelCell | null>();
  /** And by the print of the picture or the ChemDraw object each was saved with and its SMILES (null where different ones have both). */
  const savedAs = new Map<string, ModelCell | null>();
  /** And the prints of the ChemDraw objects they were saved as. */
  const savedCdx = new Set<string>();
  for (const x of model?.sheets ?? []) for (const c of x.cells ?? []) if (c.structure && c.cdx) savedCdx.add(c.cdx);
  for (const x of model?.sheets ?? []) for (const c of x.cells ?? []) {
    // (an error, #VALUE!, says nothing of the structure)
    if (!c.structure || typeof c.wrote !== 'string' || !c.wrote || c.wrote.startsWith('#')) continue;
    const had = savedStructures.get(c.wrote), place = `${cellName(c.r, c.c)} ${c.wrote}`, there = savedAt.get(place);
    if (there === undefined) savedAt.set(place, c);
    else if (there && !sameStructure(there, c)) savedAt.set(place, null);
    for (const print of [c.pic, c.cdx]) {
      if (typeof print !== 'string') continue;
      const shows = `${print} ${c.wrote}`, one = savedAs.get(shows);
      if (one === undefined) savedAs.set(shows, c);
      else if (one && !sameStructure(one, c)) savedAs.set(shows, null);
    }
    if (had === undefined) savedStructures.set(c.wrote, c);
    else if (had && !sameStructure(had, c)) savedStructures.set(c.wrote, null);
  }
  /**
   * The saved structure a picture named for the cell `name` shows, by the image it shares with the others of that name: a
   * sheet with one image under the name has its own structure's there, and one with more has copies from other sheets. 'either'
   * where it can be the structure of either of two sheets.
   */
  const byImage = (name: string, image: string, wrote: string): ModelCell | 'either' | null => {
    if (!images) {
      images = new Map();
      // (the column a structure was saved in, where Excel moved it with columns put in or taken out)
      const movers = new Map<number, Mover>();
      const home = (si: number, el: Element, cell: string) => {
        const ms = savedSheets[si], x = structuresOn(ms).get(cell);
        if (!ms || !x) return undefined;
        if (!movers.has(si)) movers.set(si, moverOf(el, ms));
        const m = movers.get(si)!, r = m.row(x.r), c = m.col(x.c);
        return r === null || c === null ? undefined : { r, c };
      };
      sheetEls.forEach((el, si) => {
        const path = inFile(el), drawing = path ? [...pkg.rels(path).values()].find((r) => r.type === RELS.drawing && !r.external)?.target : undefined;
        const doc = besideAt(drawing, si);
        if (!doc) return;
        const pics = structureAnchors(doc), over = new Set<number>();
        for (const p of pics) { const from = kid(p.anchor, 'from'); if (from) { const at = anchorPos(from); over.add(keyOf(at.row, at.col)); } }
        for (const p of pics) {
          const target = pkg.rels(drawing!).get(p.embed)?.target;
          if (!target) continue;
          const bySheet: SheetImages = images!.get(p.name) ?? new Map(), had = bySheet.get(si) ?? { all: new Set<string>(), home: new Set<string>(), down: new Set<string>(), own: false, moved: false };
          // (a sort keeps a picture in its column: one of the sheet's own is there, and one only elsewhere may have been cut from another sheet)
          // (and another structure's then has its place: where none has, this may be a copy from another sheet, put in after the sheet's own was cleared)
          const from = kid(p.anchor, 'from'), at = from && anchorPos(from), was = home(si, el, p.name);
          if (at && was && at.col === was.c) { (at.row === was.r ? had.home : had.down).add(target); if (at.row === was.r || over.has(keyOf(was.r, was.c))) had.own = true; else had.moved = true; }
          had.all.add(target);
          images!.set(p.name, bySheet.set(si, had));
        }
      });
    }
    const here = images.get(name) ?? new Map() as SheetImages;
    // (elsewhere in its column with its place empty: moved there, unless the image is on a sheet that may have had it first,
    // in or down from the place its own structure was saved in; where it is only a copy, in another column, it says nothing)
    const rival = (x: ImagesOn, claims: (y: ImagesOn) => boolean): boolean => [...here.values()].some((y) => y !== x && y.all.has(image) && claims(y));
    const isOwn = (x: ImagesOn | undefined): boolean => !!x && (x.own || (x.moved && !rival(x, (y) => y.home.has(image) || y.down.has(image))));
    // (one in a sheet's own place, and moved down from the same place in another: either can be the copy)
    // (where the two sheets had different structures there: with one and the same it is no question)
    // (any sheet the image is on counts: the one it was copied from may have another in its own place since)
    const placed = [...here].filter(([, x]) => x.all.has(image));
    const had = placed.flatMap(([si]) => { const c = structuresOn(savedSheets[si]).get(name); return c?.wrote === wrote ? [c] : []; });
    if (had.some((c) => !sameStructure(c, had[0])) && [...here.values()].some((x) => x.home.has(image) && rival(x, (y) => !y.own && y.down.has(image)))) return 'either';
    let found: ModelCell | null = null;
    for (const [si, on] of here) {
      const { all } = on;
      if (!isOwn(on) || all.size !== 1 || !all.has(image)) continue;
      const c = structuresOn(savedSheets[si]).get(name);
      if (c?.wrote !== wrote) continue;
      if (found && !sameStructure(found, c)) return null;
      found ??= c;
    }
    // (one whose own picture is gone from its sheet, or its sheet from the file, may be the one moved here)
    const one = found;
    if (one && model?.sheets.some((ms) => {
      const c = structuresOn(ms).get(name);
      return c?.wrote === wrote && !sameStructure(c, one) && !isOwn(here.get(savedSheets.indexOf(ms)));
    })) return null;
    return one;
  };
  /** The images of a sheet's pictures of one name, and whether one is where the sheet's own would be, or only in its column; `home` and `down`: which image is in that very place, and which are elsewhere in its column. */
  type ImagesOn = { all: Set<string>; home: Set<string>; down: Set<string>; own: boolean; moved: boolean };
  type SheetImages = Map<number, ImagesOn>;
  let images: Map<string, SheetImages> | undefined;
  /** A saved sheet's structures, by the cell each was saved in. */
  const structuresOn = (ms: ModelSheet | undefined): Map<string, ModelCell> => {
    let got = ms && onSheet.get(ms);
    if (!got) { got = new Map((ms?.cells ?? []).filter((x) => x.structure).map((x) => [cellName(x.r, x.c), x])); if (ms) onSheet.set(ms, got); }
    return got;
  };
  const onSheet = new Map<ModelSheet, Map<string, ModelCell>>();
  /** Where Excel moved a sheet's columns and rows, from its hidden grid name. */
  const moverOf = (el: Element, ms: ModelSheet): Mover => {
    const fileIndex = allSheetEls.indexOf(el);
    const gridName = definedNames.find((d) => d.getAttribute('name') === GRID_NAME && Number(d.getAttribute('localSheetId') || NaN) === fileIndex);
    return ms.grid ? readGridName(gridName?.textContent, ms.grid) : STILL;
  };
  // every sheet's, first (by its name now and as saved): a formula on one sheet may point at another
  // (a name a sheet has now is that sheet's, though another sheet was saved with it: sheets renamed
  // in a chain, A to B and B to C; the saved names first, and the names now over them)
  const sheetMovers = new Map<string, Mover>();
  const moversOf = sheetEls.map((el, si) => { const ms = savedSheetOf(el, si); return { ms, m: ms ? moverOf(el, ms) : STILL }; });
  moversOf.forEach(({ ms, m }) => { if (ms?.name) sheetMovers.set(ms.name.toLowerCase(), m); });
  moversOf.forEach(({ m }, si) => sheetMovers.set(book.sheets[si].name.toLowerCase(), m));
  const othersMoved = moversOf.some(({ m }) => m !== STILL);
  // sheets renamed in Excel: the chemistry formulas saved as values name them as they were,
  // and are put back naming them as they are now, as Excel renamed them in its own formulas
  const renamed = new Map<string, string>();
  sheetEls.forEach((el, si) => {
    const ms = savedSheetOf(el, si);
    if (ms?.id !== undefined && ms.name && ms.name !== book.sheets[si].name) renamed.set(ms.name.toLowerCase(), book.sheets[si].name);
  });
  const withNames = (text: string) => mapRefs(mapNameSheets(text, (n) => renamed.get(n.toLowerCase())), (r) => (r.sheet !== undefined ? { ...r, sheet: renamedSheetPart(r.sheet, (n) => renamed.get(n.toLowerCase())) } : r));
  const renamedSheet = (ms: ModelSheet): ModelSheet => !renamed.size ? ms : {
    ...ms,
    cells: ms.cells.map((x) => (typeof x.formula === 'string' ? { ...x, formula: withNames(x.formula) } : x)),
    defs: (ms.defs ?? []).map((d) => (typeof d.def?.formula === 'string' ? { ...d, def: { ...d.def, formula: withNames(d.def.formula) } } : d)),
  };
  // (and the rules and validations kept out of Excel's copy for their chemistry: a custom rule's formula may lack its =)
  const withNamesBare = (t: string) => (t.trim().startsWith('=') ? withNames(t.trim()) : withNames('=' + t.trim()).slice(1));
  const renamedRule = (cf: CondFormat): CondFormat => (!renamed.size || cf.rule.kind !== 'formula' ? cf : { ...cf, rule: { ...cf.rule, formula: withNamesBare(cf.rule.formula) } });
  const renamedValidation = (v: Validation): Validation => {
    if (!renamed.size) return v;
    const name = (t: string | undefined) => (t && (t.trim().startsWith('=') || v.kind === 'custom') ? withNamesBare(t) : t);
    const value1 = name(v.value1), value2 = name(v.value2);
    return { ...v, ...(value1 !== undefined ? { value1 } : {}), ...(value2 !== undefined ? { value2 } : {}) };
  };
  book.build(() => {
    sheetEls.forEach((el, si) => {
      const s = book.sheets[si];
      // (one that leads out of the file names none of its parts)
      const rel = rels.get(rAttr(el, 'id') ?? ''), path = rel?.external ? undefined : rel?.target;
      const doc = xmlAt(path, si);
      if (!path) say(SHEET_LOST); else if (!pkg.has(path)) say(SHEET_MISSING);
      const fileSheetId = Number(el.getAttribute('sheetId'));
      sheetDocs.push({ name: s.name, ws: doc?.documentElement ?? null, ...(Number.isInteger(fileSheetId) && el.hasAttribute('sheetId') ? { sheetId: fileSheetId } : {}) });
      if (!doc) return;
      const ws = doc.documentElement;
      const raw = new Map<number, Wrote>();
      raws.push(raw);
      const codeName = kid(ws, 'sheetPr')?.getAttribute('codeName');
      if (codeName) s.codeName = codeName;
      // protection and the like, for Excel
      s.excel = readSheetKept(ws, dxfEls);
      const sheetView = kid(ws, 'sheetViews', 'sheetView');
      const viewOpts = readSheetViewOpts(sheetView);
      if (viewOpts) s.setViewOpts(viewOpts);
      const outlinePr = kid(ws, 'sheetPr', 'outlinePr');
      if (outlinePr) s.setOutline({ ...(isOff(outlinePr.getAttribute('summaryBelow')) ? { summaryAbove: true } : {}), ...(isOff(outlinePr.getAttribute('summaryRight')) ? { summaryLeft: true } : {}) });

      // columns
      const fmtPr = kid(ws, 'sheetFormatPr');
      // the height of rows with none of their own (14.25 in an Aptos Narrow workbook), to save back
      const defH = Number(fmtPr?.getAttribute('defaultRowHeight') ?? NaN);
      // (zeroHeight: rows the file doesn't list are hidden)
      const zero = isOn(fmtPr?.getAttribute('zeroHeight'));
      if ((defH > 0 && defH < 410) || zero) s.fileRowHeight = { pt: defH > 0 && defH < 410 ? defH : 15, ...(isOn(fmtPr?.getAttribute('customHeight')) ? { custom: true as const } : {}), ...(zero ? { zero: true as const } : {}) };
      const rowPt = s.fileRowHeight?.pt ?? 15;
      const listed = new Set<number>();
      const fitted = new Map<number, number>();
      const rowPts = new Map<number, number>();
      let defW = fmtPr?.getAttribute('defaultColWidth') ? pxFromWidth(Number(fmtPr.getAttribute('defaultColWidth')))
        // a base width in digits, with padding and gridline, rounded up to 8 pixels (18.3.1.81)
        : fmtPr?.getAttribute('baseColWidth') ? Math.ceil((Number(fmtPr.getAttribute('baseColWidth')) * 7 + 5) / 8) * 8 : DEFAULT_COL_W;
      // other programs' standard widths, a few pixels either way, are the standard width here
      // (a standard width of 0 would leave columns that can't be shown)
      if (Math.abs(defW - DEFAULT_COL_W) <= 3 || !(defW > 0)) defW = DEFAULT_COL_W;
      defW = Math.min(defW, MAX_LINE_PX);
      const widthSet = new Set<number>();
      // (Excel's ranges don't overlap: a damaged file's are read only so far)
      let colBudget = 4 * MAX_COLS;
      const takenBefore = columnRoom.taken;
      for (const col of kids(kid(ws, 'cols'), 'col')) {
        // (columns count from 1: a damaged range that begins before that begins at the first)
        const min = Math.max(1, Math.trunc(Number(col.getAttribute('min')))) - 1, max = Math.min(Math.trunc(Number(col.getAttribute('max'))) - 1, MAX_COLS - 1);
        if (Number.isNaN(min) || Number.isNaN(max)) continue;
        // (one that is no number, "wide" or nothing at all, is from a damaged file: the usual width)
        const said = col.getAttribute('width')?.trim(), w = said && !Number.isNaN(Number(said)) ? Number(said) : null;
        const px = w === null ? null : Math.min(pxFromWidth(w), MAX_LINE_PX);
        const hidden = isOn(col.getAttribute('hidden')) || (px !== null && px <= 0);
        const st = col.getAttribute('style') ? xfs[Number(col.getAttribute('style'))] : undefined;
        // (a damaged file's level below none, or that is no number, is none)
        const lv = Math.max(0, Math.trunc(Number(col.getAttribute('outlineLevel') ?? 0)) || 0), folded = isOn(col.getAttribute('collapsed'));
        const wide = px !== null && px > 0 && px !== DEFAULT_COL_W, settings = [hidden, wide, st, lv > 0, folded].filter(Boolean).length;
        // every column of the range, to the end of the sheet too (hidden columns right of a table stay hidden)
        const last = Math.min(max, min + colBudget - 1);
        if (last >= min) colBudget -= last - min + 1;
        // (dragged shut in Excel, a width of 0: hidden, of the usual width once shown again)
        const to = columnRoom.upTo(min, last, settings);
        s.readColumns(min, to, { ...(wide ? { width: px } : {}), hidden, ...(st ? { style: st } : {}), level: lv, folded: folded ? FOLDED_ANY : 0 });
        // (past the room, the sheet's standard width isn't put in their place)
        if (px !== null && px > 0) for (let c = min; c <= last; c++) widthSet.add(c);
      }
      // (a few letters can say all the columns of a sheet: another sheet of this part costs what they made, and the sheet itself)
      const sheetMade = 100 + xmlCost(pkg.bytes(path!)) + Math.max(4 * MAX_COLS - colBudget, columnRoom.taken - takenBefore);
      again.made(path!, sheetMade);

      // cells
      const sharedF = new Map<string, { r: number; c: number; text: string }>();
      // blocks filled by array formulas: their other cells hold only what the array put there
      // (by the squares of 16 rows and 16 columns they cover, so a cell is checked against the blocks near it only; those
      // of many columns by the bands of 16 rows)
      const arrays = new Map<number, { R: Range; r: number; c: number }[]>(), broad = new Map<number, { R: Range; r: number; c: number }[]>();
      // (blocks of whole columns are in a great many bands: past MAX_ARRAY_BANDS, as in a damaged file, listed by the columns they are in instead)
      let tallRoom = 1_000_000;
      const tall = new Map<number, { R: Range; r: number; c: number }[]>();
      const addArray = (a: { R: Range; r: number; c: number }) => {
        const c1 = Math.floor(a.R.c1 / 16), across = Math.floor(a.R.c2 / 16) - c1 + 1, isBroad = across > MAX_ARRAY_SQUARES;
        const bands = (Math.floor(a.R.r2 / 16) - Math.floor(a.R.r1 / 16) + 1) * (isBroad ? 1 : across);
        if (arrayBands + bands > MAX_ARRAY_BANDS) {
          const wide = Math.min(a.R.c2, MAX_COLS - 1) - a.R.c1 + 1;
          if (wide > tallRoom) { notKept.add('some array formulas'); return; }
          tallRoom -= wide;
          for (let c = a.R.c1; c < a.R.c1 + wide; c++) {
            const list = tall.get(c);
            if (!list) tall.set(c, [a]);
            // (two over the same cells say all that more of them would)
            else if (list.length < 1000 && list.filter((x) => x.R.r1 === a.R.r1 && x.R.r2 === a.R.r2).length < 2) list.push(a);
          }
          return;
        }
        arrayBands += bands;
        for (let b = Math.floor(a.R.r1 / 16); b <= Math.floor(a.R.r2 / 16); b++) {
          for (let j = 0; j < (isBroad ? 1 : across); j++) {
            const into = isBroad ? broad : arrays, at = isBroad ? b : b * 1024 + c1 + j, list = into.get(at);
            if (list) list.push(a); else into.set(at, [a]);
          }
        }
      };
      // (a cell an array formula fills, other than the formula's own)
      const inArray = (r: number, c: number): boolean => {
        const near = arrays.get(Math.floor(r / 16) * 1024 + Math.floor(c / 16)) ?? [], wide = broad.get(Math.floor(r / 16)) ?? [], over = tall.get(c) ?? [];
        if ((arrayLooks += near.length + wide.length + over.length) > MAX_ARRAY_LOOKS) { notKept.add('some array formulas'); return false; }
        return [near, wide, over].some((l) => l.some((a) => inRange(a.R, r, c) && !(a.r === r && a.c === c)));
      };
      const dataTables: DataTable[] = [];
      const bigTables: { R: Range; values: Map<number, Value> }[] = [];
      const ms = savedSheetOf(el, si);
      /** The cells of a sheet saved here whose lowered and raised text is as Formula Style has it, with their runs as the file has them: they are the cell's own where that style is off. */
      const byHand: { k: number; input: string; plain?: TextRun[]; runs?: TextRun[] }[] = [];
      /** Those whose results are read from the cells from here on. */
      let fillingTables: { R: Range; values: Map<number, Value> }[] = [];
      const blanks = new BlankBlocks();
      let rowNo = -1;
      let maxCol = -1;
      for (const row of kids(kid(ws, 'sheetData'), 'row')) {
        const at = row.hasAttribute('r') ? Number(row.getAttribute('r')) - 1 : rowNo + 1;
        // (a row number past the sheet's last row, 1,048,576, or not a whole number is a damaged
        // row, left out: hiding every row up to a 1e400th would never end)
        // (the cursor still moves past it, so a following row with no number isn't put back up the sheet; review of PR #1085)
        if (Number.isInteger(at) && at >= MAX_ROWS) rowNo = at;
        if (!Number.isInteger(at) || at < 0 || at >= MAX_ROWS) { notKept.add(Number.isInteger(at) && at >= MAX_ROWS ? 'rows numbered past the end of the sheet' : 'rows with a damaged row number'); continue; }
        rowNo = at;
        const r = rowNo;
        if (row.hasAttribute('ht')) {
          // (a height that is no number, or past any there can be, is from a damaged file)
          const ht = Math.min(Number(row.getAttribute('ht')?.trim() || NaN), ptFromPx(MAX_LINE_PX));
          // (dragged shut in Excel, a height of 0: hidden, of the usual height once shown again)
          if (Number.isFinite(ht) && pxFromPt(ht) <= 0) s.setRowHidden(r, true);
          else if (Number.isFinite(ht) && isOn(row.getAttribute('customHeight'))) s.setRowHeight(r, pxFromPt(ht));
          // a height Excel fitted the row to (wrapped text, a bigger font): shown as Excel shows it
          else if (Number.isFinite(ht) && Math.abs(ht - rowPt) > 0.01) fitted.set(r, pxFromPt(ht));
          // (the height in points as written, to write back)
          if (Number.isFinite(ht) && ht > 0 && !rowPts.has(pxFromPt(ht))) rowPts.set(pxFromPt(ht), ht);
        }
        listed.add(r);
        // a whole row's own format (s with customFormat, 18.3.1.73): style 0 too, over a formatted column
        if (isOn(row.getAttribute('customFormat'))) {
          const rs = xfs[Number(row.getAttribute('s') ?? 0)] ?? (s.colStyles.size ? {} : undefined);
          if (rs) s.setRowStyle(r, rs);
        }
        if (isOn(row.getAttribute('hidden'))) s.setRowHidden(r, true);
        const lv = Number(row.getAttribute('outlineLevel') ?? 0);
        if (lv > 0) s.setRowLevel(r, lv);
        // a folded group's summary row (18.3.1.73 row@collapsed)
        if (isOn(row.getAttribute('collapsed'))) s.setRowFolded(r, FOLDED_ANY);
        let colNo = -1;
        for (const c of kids(row, 'c')) {
          const at = c.getAttribute('r') ? parseRange(c.getAttribute('r')!) : null;
          // (a name that is no cell of the sheet, XFE1 say, is a damaged cell: not one of the next column)
          if (!at && c.getAttribute('r')) {
            notKept.add('cells with a damaged name');
            // (the first cell of a shared formula, whose block is in one column: the cells after it still take the formula)
            const f = kid(c, 'f'), si = f?.getAttribute('si'), text = f && f.getAttribute('t') === 'shared' && si ? bareFormula(f.textContent) : '';
            const block = text ? parseRange(f!.getAttribute('ref') ?? '') : null;
            if (block && block.c1 === block.c2 && r >= block.r1 && r <= block.r2) sharedF.set(si!, { r, c: block.c1, text });
            continue;
          }
          colNo = at ? at.c1 : colNo + 1;
          // (cells with no name of their own run on past XFD in a damaged file only: none of them is one of the next row)
          if (colNo >= MAX_COLS) { notKept.add('cells past column XFD'); continue; }
          const col = colNo;
          maxCol = Math.max(maxCol, col);
          // a cell's format is all of it, a plain one too (no s is style 0), where its column's or the Normal style would otherwise show
          const style = xfs[Number(c.getAttribute('s') ?? 0)] ?? (s.colStyles.has(col) || s.rowStyles.has(r) || book.normalStyle ? {} : undefined);
          const t = c.getAttribute('t') ?? 'n';
          // (a value with nothing in it is none, but for text: not 0, nor the first of the shared texts)
          const v0 = kid(c, 'v')?.textContent ?? null, v = v0 !== null && t !== 'str' && v0.trim() === '' ? null : v0;
          const f = kid(c, 'f');
          let input: string | undefined;
          let chem = false;
          let value: Wrote = null;
          let fileRuns: FileRun[] | undefined;
          let legacyArray: { rows: number; cols: number } | undefined, dynamic = false;
          /** The block a dynamic array formula here fills in the file. */
          let spillsOver: Range | undefined;
          if (t === 's' && v !== null) {
            const item = shared[Number(v)];
            if (!item && !warnings.includes(TEXT_MISSING)) warnings.push(TEXT_MISSING);
            value = item?.text ?? '';
            chem = !!item?.chem;
            fileRuns = item?.runs;
          } else if (t === 'inlineStr') {
            const is = kid(c, 'is');
            const item = is ? stringItem(is, theme) : { text: '', chem: false };
            value = item.text;
            chem = item.chem;
            fileRuns = item.runs;
          } else if (t === 'str') value = excelUnescape(v ?? '');
          else if (t === 'e') value = v ?? '';
          else if (t === 'b') value = v === null ? null : isOn(v);
          else if (t === 'd' && v) value = isoSerial(v);
          else if (v !== null && v !== '') value = Number(v);
          raw.set(keyOf(r, col), value);
          // a formula's value as the file kept it, counted from 1900 here as the dates of constants are (a 1904 workbook holds them 1,462 lower)
          const cachedValue = (): string | number | boolean => (typeof value === 'number' && date1904 && t !== 'd' && holdsDate(style?.numFmt, value + DAYS_1900_TO_1904) ? value + DAYS_1900_TO_1904 : (value as string | number | boolean));
          // a rich value's cell (a picture placed in it): its pointer, kept with the cell
          const vm = c.getAttribute('vm');
          if (vm !== null) {
            const kind = richKind(Number(vm));
            if (kind !== 'error') richCells++;
            if (kind === 'other') richOther = true;
            let list = pointers.get(s);
            if (!list) pointers.set(s, (list = new Map()));
            if (richValues && Number(vm) >= 1 && Number(vm) <= richValues.metadata.blocks.length) list.set(keyOf(r, col), Number(vm));
          }
          // a data table: its results are worked out again here (its formula is on the first of them), unless there are too
          // many, which are kept as the file has them
          const dt = f ? readDataTable(f) : null;
          if (dt && dataTableTooBig(dt)) {
            const values = new Map<number, Value>();
            dt.kept = { h: dt.ref.r2 - dt.ref.r1 + 1, w: dt.ref.c2 - dt.ref.c1 + 1, values };
            bigTables.push({ R: dt.ref, values });
            // (one that starts within another, as in no file of Excel's, has no results of its own: thousands of those would each be asked about every cell)
            if (fillingTables.length > 1000) fillingTables = fillingTables.filter((b) => b.R.r2 >= r);
            if (!fillingTables.some((b) => inRange(b.R, r, col))) fillingTables.push({ R: dt.ref, values });
          }
          for (const { R, values } of fillingTables) if (inRange(R, r, col) && value !== null) values.set(keyOf(r - R.r1, col - R.c1), t === 'e' ? new CellError(String(value)) : cachedValue());
          if (dt) {
            dataTables.push(dt);
            addArray({ R: dt.ref, r: -1, c: -1 });
            if (style) s.setCell(r, col, { style });
            continue;
          }
          if (f) {
            // (some programs write the = Excel leaves out: 18.3.1.40 f holds the formula's text alone)
            let text = bareFormula(f.textContent);
            const si = f.getAttribute('si');
            if (f.getAttribute('t') === 'shared' && si !== null) {
              if (text) sharedF.set(si, { r, c: col, text });
              else {
                const m = sharedF.get(si);
                text = m ? shiftShared(m.text, r - m.r, col - m.c) : '';
              }
            }
            if (text) {
              countFormula(text);
              const isArray = f.getAttribute('t') === 'array';
              // a formula from before arrays spilled keeps working out one value (Excel shows it with @)
              input = normalizeFormula(isArray ? readFileFormula(text) : legacyFormula(readFileFormula(text), blocksNamed), nameCase);
              const R = isArray ? parseRange(f.getAttribute('ref') ?? '') : null;
              // (a dynamic array Excel couldn't spill, #SPILL! for something typed in its way, fills
              // none of its block: what the file has there was typed, and is kept)
              const unspilled = c.hasAttribute('cm') && t === 'e' && v?.trim().toUpperCase() === '#SPILL!';
              if (R && (R.r2 > R.r1 || R.c2 > R.c1) && !unspilled) {
                addArray({ R, r, c: col });
                if (c.hasAttribute('cm') && R.r1 === r && R.c1 === col) spillsOver = R;
              }
              // an array formula not marked as dynamic (cm, Excel 365's cell metadata) is a legacy one: it fills its block and no more
              // (marked as a dynamic one in the file, which its text doesn't show here: a table's columns, GROUPBY, a name)
              dynamic = isArray && c.hasAttribute('cm') && !needsDynamic(input);
              if (isArray && !c.hasAttribute('cm')) legacyArray = R && R.r1 === r && R.c1 === col ? { rows: R.r2 - R.r1 + 1, cols: R.c2 - R.c1 + 1 } : { rows: 1, cols: 1 };
              if (v !== null && value !== null) {
                let list = formulaValues.get(s);
                if (!list) formulaValues.set(s, (list = new Map()));
                list.set(keyOf(r, col), { v: cachedValue(), ...(t === 'e' ? { error: true } : {}) });
              } else unvalued++;
            }
          } else if (inArray(r, col)) {
            // spilled there: the formula fills it again (the file's value is kept for one this program can't work out)
            if (v !== null && value !== null) {
              let list = formulaValues.get(s);
              if (!list) formulaValues.set(s, (list = new Map()));
              list.set(keyOf(r, col), { v: cachedValue(), ...(t === 'e' ? { error: true } : {}) });
            }
            if (style) s.setCell(r, col, { style });
            continue;
          }
          if (input === undefined) {
            if (typeof value === 'number') {
              const isDate = date1904 && t !== 'd' && holdsDate(style?.numFmt, value + DAYS_1900_TO_1904), n = isDate ? value + DAYS_1900_TO_1904 : value;
              // (a date written out, t="d", is one too, with no days to add)
              if (isDate || (date1904 && t === 'd')) { const on = dates1904.get(s); if (on) on.add(keyOf(r, col)); else dates1904.set(s, new Set([keyOf(r, col)])); }
              // (one too large to hold stays as the file wrote it, as typing it does)
              input = Number.isFinite(n) ? String(n) : textInput(v?.trim() ?? '');
            }
            else if (typeof value === 'boolean') input = value ? 'TRUE' : 'FALSE';
            else if (typeof value === 'string') input = t === 'e' ? value : textInput(value);
          }
          const st = chem ? { ...style, chem: true } : style;
          // part of the text bold, italic, coloured… (rich text)
          const runs = !f && typeof value === 'string' && input && fileRuns ? runsOf({ input, runs: runsFor(fileRuns, style) }) : undefined;
          if (chem && input && ms) byHand.push({ k: keyOf(r, col), input, plain: runs, runs: runsOf({ input, runs: cellRuns(fileRuns?.map((x) => (x.look ? { ...x, look: { ...x.look, placed: false, styled: false } } : x)), style, baseFont) }) });
          if (!input && st && !legacyArray) blanks.add(r, col, st);
          else if (input || st) s.setCell(r, col, { input: input || undefined, style: st, ...(runs ? { runs } : {}), ...(legacyArray && input ? { array: legacyArray } : dynamic ? { dynamic: true } : {}) });
          // (the block a dynamic array fills, for one this program can't work out: A1# reads all of it)
          if (spillsOver) noteFileSpill(s.cells.get(keyOf(r, col)), spillsOver);
        }
      }
      blanks.finish(s);
      // (the drawing is read here for the columns it reaches, below for where Excel moved the structures' pictures, and then for its own pictures and charts)
      const drawingPath = [...pkg.rels(path!).values()].find((r) => r.type === RELS.drawing && !r.external)?.target;
      const dr = besideAt(drawingPath, si);
      if (drawingPath && !pkg.has(drawingPath)) say(PART_MISSING);
      if (defW !== DEFAULT_COL_W && dr) maxCol = Math.max(maxCol, lastDrawnCol(dr, (c) => (s.hiddenCols.has(c) ? 0 : widthSet.has(c) ? s.colWidths.get(c) ?? DEFAULT_COL_W : defW)));
      let filled = 0;
      if (defW !== DEFAULT_COL_W) {
        // (a sheet read again from this part costs what these made too)
        const fill = (from: number, to: number) => { const last = columnRoom.upTo(from, to, 1); s.readColumns(from, last, { width: defW }); filled += last - from + 1; };
        let from = 0;
        // budget: a cell reference past Excel's last column isn't read (parseCellRef), and a cell with none is one on from the last
        for (let c = 0; c <= maxCol + 1; c++) if (c > maxCol || widthSet.has(c)) { if (c > from) fill(from, c - 1); from = c + 1; }
      }
      if (filled) again.made(path!, sheetMade + filled);
      // (after the cells, which would otherwise take Excel's fit off)
      for (const [r, px] of fitted) s.setFittedRow(r, px);
      if ([...rowPts].some(([px, pt]) => ptFromPx(px) !== pt)) s.excel = { ...s.excel, rowPts };
      // rows hidden unless listed: those up to the last listed are hidden here too (the rest of the sheet stays hidden in Excel)
      if (s.fileRowHeight?.zero) {
        let last = -1;
        for (const r of listed) if (r > last) last = r;
        // budget: a row past Excel's last one isn't listed (above)
        // budget: two whole sheets of rows in a workbook (unlistedInBook)
        let all = true;
        for (let r = 0; r <= last; r++) if (!listed.has(r)) {
          if (unlistedInBook-- <= 0) { notKept.add('hidden rows of some sheets (shown here)'); all = false; break; }
          s.setRowHidden(r, true);
        }
        // (the rows shown there are kept, so that one holding nothing is listed again when this is saved;
        // only where every row between was hidden, so that saving lists no more rows than were read here)
        if (last >= 0 && all) s.fileRowHeight = { ...s.fileRowHeight, shownTo: last };
      }

      // which groups of the outline are folded
      settleFolded(s, 'row');
      settleFolded(s, 'col');

      // merged cells, frozen panes, the filter
      const merges: Range[] = [];
      for (const m of kids(kid(ws, 'mergeCells'), 'mergeCell')) {
        const R = parseRange(m.getAttribute('ref') ?? '');
        if (R && (R.r2 > R.r1 || R.c2 > R.c1)) merges.push(R);
      }
      const apart = mergesApart(merges);
      if (apart.length) s.setMerges(apart);
      const pane = kid(ws, 'sheetViews', 'sheetView', 'pane');
      if (pane && /frozen/i.test(pane.getAttribute('state') ?? '')) {
        // frozen: xSplit and ySplit are the numbers of columns and rows frozen, counted from the
        // sheet view's topLeftCell (the top left pane's first cell, 18.3.1.66 and 18.3.1.87;
        // https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.spreadsheet.pane)
        const from = parseRange(kid(ws, 'sheetViews', 'sheetView')?.getAttribute('topLeftCell') ?? '') ?? { r1: 0, c1: 0 };
        const ys = Math.max(0, Number(pane.getAttribute('ySplit') ?? 0) || 0), xs = Math.max(0, Number(pane.getAttribute('xSplit') ?? 0) || 0);
        s.setFrozen(ys ? from.r1 + ys : 0, xs ? from.c1 + xs : 0, ys ? from.r1 : 0, xs ? from.c1 : 0);
      }
      else if (pane) {
        // a split window: its bars in twentieths of a point, put at the nearest row and column edges
        const nearest = (twips: number, size: (i: number) => number) => {
          const px = twips / 15;
          let i = 0, at = 0;
          while (i < 5000 && at + size(i) / 2 < px) at += size(i++);
          return i;
        };
        const rowsUp = nearest(Number(pane.getAttribute('ySplit') ?? 0), (r) => (s.hiddenRows.has(r) ? 0 : s.rowHeights.get(r) ?? s.fittedRows.get(r) ?? DEFAULT_ROW_H));
        const colsLeft = nearest(Number(pane.getAttribute('xSplit') ?? 0), (c) => (s.hiddenCols.has(c) ? 0 : s.colWidths.get(c) ?? DEFAULT_COL_W));
        if (rowsUp || colsLeft) s.setSplit({ rows: rowsUp, cols: colsLeft });
      }
      // (a file this program saved before it moved them has them by the count from 1900)
      const limitOut = limitShift(s, date1904 && (!ms || !!ms.limits1904), 1);
      const af = kid(ws, 'autoFilter');
      const afRange = af ? parseRange(af.getAttribute('ref') ?? '') : null;
      if (af && afRange) {
        const conditions: Record<number, Condition> = {};
        const marked = new Set<number>();
        let unread = false;
        for (const fc of kids(af, 'filterColumn')) {
          const col = afRange.c1 + Number(fc.getAttribute('colId') ?? 0);
          const cond = readFilterColumn(fc);
          if (cond) conditions[col] = withLimits(cond, limitOut(colBelow(afRange, col)));
          else if (substructureMark(fc)) { marked.add(col); unread = true; }
          // (a column with only its button hidden says nothing of its rows)
          else if (fc.firstElementChild) { notKept.add('some filter settings'); unread = true; }
        }
        // (a condition that can't be asked about a row: those hidden in the list are the filter's, but for a folded group's)
        if (unread) markFiltered(s, afRange);
        filters.push({ s, f: { range: afRange, conditions }, marked });
      } else if (isOn(kid(ws, 'sheetPr')?.getAttribute('filterMode') ?? null)) {
        // (Excel's own Advanced Filter: its list is in a name of the sheet's)
        const at = String(allSheetEls.indexOf(el));
        const name = definedNames.find((d) => d.getAttribute('name') === '_xlnm._FilterDatabase' && d.getAttribute('localSheetId') === at)?.textContent ?? '';
        const list = typedRange(name.slice(name.lastIndexOf('!') + 1));
        if (list) markFiltered(s, list);
      }

      // what Excel can't show for itself, where the cells still hold what was saved (wherever Excel moved them)
      let mover: Mover = STILL;
      /** Is the sheet's filter the one we saved, not one changed or cleared in Excel? */
      let filterOurs = false;
      // (with where Excel moved every other sheet's cells too, for formulas pointing at them: coordinators #771)
      let full: Mover = STILL;
      // (a reference our copy of a chart or a dashboard has, as Excel moved its cells and named its sheet; one whose place isn't known as it was)
      let movedRef: ((f: string) => string) | null = null;
      const sizeCol = (c: number) => (s.hiddenCols.has(c) ? 0 : s.colWidths.get(c) ?? DEFAULT_COL_W);
      const sizeRow = (r: number) => (s.hiddenRows.has(r) ? 0 : s.rowHeights.get(r) ?? s.fittedRows.get(r) ?? DEFAULT_ROW_H);
      // the structures' pictures by the cell each is over now (the top one), and the text cells in the format that hides a SMILES
      const over = new Map<number, OverCell>(), wasHidden = new Set<number>(), unsure = new Set<number>();
      if (dr && savedStructures.size) {
        structurePictures(dr, sizeCol, sizeRow, over);
        for (const [k, v] of raw) if (typeof v === 'string' && v !== '' && s.cell(rowOf(k), colOf(k))?.style?.numFmt === HIDDEN) wasHidden.add(k);
      }
      // (and the prints of the ChemDraw objects, by the cell each is over: only read here where structures share a SMILES)
      const objects = new Map<number, string>();
      if (savedCdx.size && [...savedStructures.values()].includes(null)) {
        // (a block left out above may be kept below, once those in tables are gone: found here too)
        const kept = new Set(apart), under = mergeFinder(mergesApart(merges.filter((m) => !kept.has(m))));
        const vmlAt = [...pkg.rels(path!).values()].find((r) => r.type === NOTES_REL.vml)?.target, vml = vmlAt && mayRead(vmlAt, si) ? vmlAt : null;
        for (const o of readSheetOle(pkg, path!, ws, vml, dr, undefined, shapeRoom(si))) {
          const bin = o.parts.find((p) => p.rel.endsWith('/oleObject') || p.rel.endsWith('/package')), cdx = o.at && bin ? cdxOf(bin.bytes) : null;
          if (!cdx) continue;
          // (a cell with a structure's text of its own is no part of a block left out)
          const m = s.mergeAt(o.at![1], o.at![0]) ?? (savedStructures.has(String(raw.get(keyOf(o.at![1], o.at![0])) ?? '')) ? null : under(o.at![1], o.at![0]));
          objects.set(keyOf(m?.r1 ?? o.at![1], m?.c1 ?? o.at![0]), cdx.print);
        }
      }
      const drawn: Drawn = (r, c, wrote, own, home) => {
        const p = over.get(keyOf(r, c)), object = objects.get(keyOf(r, c));
        if ((!p && !object) || typeof wrote !== 'string') return undefined;
        const mine = p && structuresOn(ms).get(p.name), here = mine?.wrote === wrote ? mine : undefined, there = p && savedAt.get(`${p.name} ${wrote}`);
        if (savedStructures.get(wrote) !== null) return here ?? there ?? undefined;
        // (different structures have this SMILES: the one whose object or picture this is)
        const shown = (print: string) => { const x = savedAs.get(`${print} ${wrote}`); return x && ([home ? own : undefined, here].find((y) => y && (y.cdx === print || y.pic === print)) ?? x); };
        const image = p && pkg.rels(drawingPath!).get(p.embed)?.target;
        let told = object ? shown(object) : undefined;
        if (!told && image) { const print = pkg.hash(image); told = print ? shown(print) : undefined; }
        if (told) return told;
        // (an object changed in ChemDraw from Excel is read into its cell below)
        if (!p) return own && !savedCdx.has(object!) ? own : null;
        // (or by the picture's name, which structures on two sheets may share: then by the image it has with the others of that name)
        if (there !== null) return here ?? there;
        const one = image ? byImage(p.name, image, wrote) : null;
        if (one === 'either') return null;
        // (a structure in the cell it was saved in is itself, unless two pictures with its name are over it, the top one a copy from another sheet)
        return one ?? (home && own && own === here && !p.twice ? own : null);
      };
      if (ms) {
        mover = moverOf(el, ms);
        full = othersMoved ? { ...mover, sheets: (name) => sheetMovers.get(name.toLowerCase()) } : mover;
        // (with where Excel moved every other sheet's cells, for formulas pointing at them: coordinators #771)
        const styled = (on: boolean) => {
          for (const x of byHand) {
            const r = rowOf(x.k), c = colOf(x.k), cell = s.cell(r, c);
            if (!cell || cell.structure || cell.input !== x.input) continue;
            const { runs: _runs, ...rest } = cell, runs = on ? x.plain : x.runs, fitted = s.fittedRows.get(r);
            if (!on) s.setCell(r, c, { ...rest, style: tidy({ ...cell.style, chem: undefined }), ...(runs ? { runs } : {}) });
            else if (s.styleAt(r, c)?.chem !== false) s.setCell(r, c, { ...rest, style: { ...cell.style, chem: true }, ...(runs ? { runs } : {}) });
            // (nothing its row was fitted to has changed)
            if (fitted !== undefined) s.setFittedRow(r, fitted);
          }
        };
        styled(false);
        const got = restoreSheet(s, renamedSheet(ms), raw, full, dr ? structurePictures(dr, sizeCol, sizeRow) : new Map(), sameWrote, HIDDEN, inArray, savedStructures, drawn);
        if (othersMoved || renamed.size) {
          movedRef = (f) => { const now = withNames(f); return moveFormula(now, s.name, { row: 0, col: 0 }, { row: 0, col: 0 }, full, true, true) ?? now; };
        }
        styled(true);
        restored.structures += got.structures;
        restored.changed += got.changed;
        for (const k of got.changedAt) changedCells.add(cellOn(s, k));
        for (const k of got.unsure) { unsure.add(k); unsureCells.push(cellOn(s, k)); }
        parts.push({ s, ms, m: full, raw, put: got.put });
        const copied = (ms.extracts ?? []).flatMap((x) => { const to = moveFilter({ range: x, conditions: {} }, mover); return to ? [{ ...to.range, ...(x.rows ? { rows: x.rows } : {}) }] : []; });
        if (copied.length) s.setExtracts(copied);
        const mine = ms.filter ? moveFilter(ms.filter, mover) : null;
        if (mine && afRange && sameRange(mine.range, afRange)) {
          const i = filters.findIndex((x) => x.s === s);
          if (i >= 0 && filterAsExcel(mine, filters[i].f, filters[i].marked, !ms.filterMarked) && !clearedInExcel(s, ms, mine, filters[i].f, filters[i].marked)) { filters[i].f = overRows(mine, afRange, ms, mover); filterOurs = true; }
          else if (i >= 0) filters[i].f = withSubstructures(filters[i].f, mine, filters[i].marked);
        }
      } else if (savedStructures.size) {
        const got = restoreCopies(s, raw, savedStructures, HIDDEN, inArray, drawn);
        restored.structures += got.structures;
        for (const k of got.unsure) { unsure.add(k); unsureCells.push(cellOn(s, k)); }
      }
      // (a copy's SMILES typed over in Excel, still hidden under the copied picture: shown, and that picture goes, below)
      for (const k of wasHidden) {
        const cell = over.has(k) ? s.cell(rowOf(k), colOf(k)) : undefined;
        if (cell?.input && !cell.structure && cell.style?.numFmt === HIDDEN) s.setCell(rowOf(k), colOf(k), { ...cell, style: tidy({ ...cell.style, numFmt: undefined }) });
      }

      // (the prefixes Excel gave newer functions this program doesn't know, in conditional-format
      // and validation formulas too, are read back with their formulas and written again on saving)
      for (const block of [...kids(ws, 'conditionalFormatting').flatMap((el) => kids(el, 'cfRule')), ...kids(kid(ws, 'dataValidations'), 'dataValidation')]) {
        for (const f of [...kids(block, 'formula'), ...kids(block, 'formula1'), ...kids(block, 'formula2')]) notePrefixes(f.textContent ?? '', book.excelPrefixes);
      }
      // conditional formatting: our own copy where it matches what Excel kept (it can say more)
      const cf = readCondFormats(ws, dxfs, colourOf, ruleXml);
      if (cf.cut) notKept.add('some patterns, gradients and borders of conditional formatting');
      let rules = cf.rules.map((x) => withRuleNumbers(x, limitOut(x.ranges)));
      // (rules left out of Excel's copy for their chemistry come back, where Excel moved their cells)
      const cfOut = new Set(ms?.cfLeftOut ?? []);
      if (ms?.condFormats) {
        // each of Excel's rules: ours where it says the same once written (ours can say more), so a
        // rule changed there is Excel's and the others stay ours
        const kept = ms.condFormats.filter((x) => !cfOut.has(x.id));
        const each = ruleMatches(rules, kept, !ms.cfX14);
        if (each) rules = rules.map((x, i) => (each[i] ? kept[i] : x));
        // the rules left out of Excel's copy for their chemistry, back in their places
        // (one whose ranges no longer read the same is several rules now, the added ones with new ids)
        for (const x of ms.condFormats) seenCondFormatId(x.id);
        rules = putBack(rules, ms.condFormats.flatMap((x, i) => (cfOut.has(x.id) ? [{ at: ms.condFormatsAt?.[i] ?? i, rules: movedCondFormats(renamedRule(x), s.name, full) }] : [])));
        for (const x of rules) seenCondFormatId(x.id);
      }
      if (rules.length) s.setCondFormats(rules);
      if (rules.some((x) => 'look' in x.rule && hidesLook(x.rule.look))) keptUnshown.add('some formatting of conditional formatting rules (such as borders and number formats)');
      if (cf.skipped) notKept.add('some conditional formatting rules');
      // tables
      const tables: TableDef[] = [];
      const tableFilters: { range: Range; conditions: Record<number, Condition>; marked: Set<number>; set: boolean }[] = [];
      for (const [rid, r] of pkg.rels(path!)) {
        if (r.type !== RELS.table || r.external) continue;
        const td = besideAt(r.target, `${si} ${rid}`);
        if (!pkg.has(r.target)) say(PART_MISSING);
        const queryPath = td && keepConnections ? queryTableOf(pkg, r.target) : null;
        const got = td ? readTable(td, tables.length + 1, queryPath && mayRead(queryPath, `${si} ${rid}`) ? queryText(queryPath) : null, dxfEls) : null;
        if (!got) continue;
        // (a query table's link holds while the header cells name its columns as its part does, as they do in Excel's files)
        if (got.table.query) {
          const R = got.table.range;
          const heads: string[] = [];
          for (let c = R.c1; c <= R.c2; c++) heads.push(String(raw.get(keyOf(R.r1, c)) ?? '')); // budget: a range on the sheet (parseRange), so at most its columns
          if (queryHolds(got.table, tableColumnNames(heads))) keptQueries.add(r.target);
          else delete got.table.query;
        }
        // (our table where Excel moved it, as for the filter below: columns or rows put in before it)
        const moved = (x: Range): Range => {
          const r1 = mover.row(x.r1), c1 = mover.col(x.c1), r2 = mover.row(x.r2), c2 = mover.col(x.c2);
          return r1 === null || c1 === null || r2 === null || c2 === null ? x : { r1, c1, r2, c2 };
        };
        // (where it was or where it moved, either: rows put in elsewhere on the sheet are guessed to
        // move a table that isn't listed in the grid; and the name first, the cheap test; outside
        // review of PR #1300)
        const at = (x: Range) => sameRange(x, got.table.range) && x.r2 === got.table.range.r2;
        const match = ms?.tables?.find((t) => t.name === got.table.name && (at(t.range) || at(moved(t.range))));
        // (a second table saved with an id already taken, on another sheet say, keeps what our copy
        // says of it but is given a new id, as a table of Excel's is)
        const dup = !!match && ourTableIds.has(match.id);
        const mine = match;
        const table = mine ? { ...got.table, id: mine.id, ...(mine.custom ? { custom: mine.custom } : {}), ...(got.table.style === 'none' && mine.style !== 'none' ? { style: mine.style } : {}) } : got.table;
        if (mine && !dup) { seenTableId(mine.id); ourTableIds.add(mine.id); }
        else foreignTables.push(table);
        tables.push(table);
        const afr = got.autoFilter ? parseRange(got.autoFilter.getAttribute('ref') ?? '') : null;
        if (got.autoFilter && afr) {
          const conditions: Record<number, Condition> = {};
          const marked = new Set<number>();
          let unread = false;
          for (const fc of kids(got.autoFilter, 'filterColumn')) {
            const col = afr.c1 + Number(fc.getAttribute('colId') ?? 0);
            const cond = readFilterColumn(fc);
            if (cond) conditions[col] = withLimits(cond, limitOut(colBelow(afr, col)));
            else if (substructureMark(fc)) { marked.add(col); unread = true; }
            // (a column with only its button hidden says nothing of its rows)
            else if (fc.firstElementChild) { notKept.add('some filter settings'); unread = true; }
          }
          if (unread) markFiltered(s, afr);
          tableFilters.push({ range: afr, conditions, marked, set: kids(got.autoFilter, 'filterColumn').length > 0 });
        }
      }
      // (one filter is kept on a sheet: said where another one's conditions are left out)
      // (the sheet's own filter is the one kept, though it filters nothing)
      if (tableFilters.filter((x) => Object.keys(x.conditions).length || x.marked.size).length + (filters.some((f) => f.s === s) ? 1 : 0) > 1) notKept.add('some filter settings');
      // the sheet's one filter, from its tables' (each table has its buttons): ours where we saved it,
      // else one that filters something, else (a file not saved here) the first table's
      if (!filters.some((f) => f.s === s)) {
        // (our filter where its rows are now, for which rows it hides)
        const tf = ms?.filter ? moveFilter(ms.filter, mover) ?? ms.filter : null;
        const ours = ms && tf ? tableFilters.find((x) => filterAsExcel(tf, { range: x.range, conditions: x.conditions }, x.marked, !ms.filterMarked) && !clearedInExcel(s, ms, tf, { range: x.range, conditions: x.conditions }, x.marked)) : undefined;
        const pick = ours ?? tableFilters.find((x) => x.set) ?? (ms ? undefined : tableFilters[0]);
        // (Excel's, with our substructure tests on the columns Excel still has them on)
        // (over the rows Excel's has now: some may have been added at its end, or taken off)
        if (ours) filterOurs = true;
        if (pick) filters.push({ s, f: ours && tf ? overRows(tf, ours.range, ms!, mover) : withSubstructures({ range: pick.range, conditions: pick.conditions }, tf, pick.marked) });
      }
      // the rows a filter left out, but those shown in Excel meanwhile. Not in the list of a filter changed there, which left
      // out others: its conditions are asked about them (outline.ts leftOut)
      if (ms?.leftOut && s.hiddenRows.size) {
        const was = ms.filter && !filterOurs ? (moveFilter(ms.filter, mover) ?? ms.filter).range : null;
        const last = was ? Math.max(was.r2, ms.filterTo === undefined ? 0 : mover.row(ms.filterTo) ?? 0, filters.find((x) => x.s === s)?.f.range.r2 ?? 0) : 0;
        for (const [a, b] of ms.leftOut) for (let r = a; r <= b; r++) { // bounded: the runs are in order and end within MAX_ROWS (soundModel)
          const to = mover.row(r);
          if (to !== null && s.hiddenRows.has(to) && !(was && to > was.r1 && to <= last)) s.setRowHidden(to, true, 'filter');
        }
      }
      let blocks = merges, clear = apart;
      if (tables.length) {
        s.setTables(tables);
        // merged cells in a table, as files saved here before could have: the table is kept, its cells unmerged
        const free = mergesOffTables(merges, tables);
        // (a block left out only for lying over one that goes now is kept)
        if (free.length < merges.length) { blocks = free; s.setMerges(clear = mergesApart(free)); notKept.add('merged cells in tables (Excel allows none there)'); }
      }
      if (clear.length < blocks.length) notKept.add('merged cells over other merged cells (Excel allows none)');
      // data tables and PivotTables: our own copy where it says the same as Excel's
      for (const { R, values } of bigTables) warnings.push(`The data table in ${s.name}!${rangeName(R)} has more than ${MAX_DATA_TABLE_CELLS.toLocaleString('en-US')} results, too many to calculate here: ${values.size ? 'it keeps the results saved in the file, which don\'t change with its input cells until Excel calculates them.' : 'its cells are empty until Excel calculates them, because the file has no results for them.'}`);
      if (dataTables.length) {
        const saved = new Map<string, DataTable>();
        for (const t of ms?.dataTables ?? []) {
          const ref = rangeName(t.ref);
          if (!saved.has(ref)) saved.set(ref, t);
        }
        s.setDataTables(dataTables.map((t) => {
          const mine = saved.get(rangeName(t.ref));
          if (!mine) { foreignDataTables.push(t); return t; }
          // (Excel's copy says all a data table is, its input cells too, which can be changed
          // there: kept with our id, which charts point at)
          if (ourDataTableIds.has(mine.id)) { foreignDataTables.push(t); return t; }
          seenDataTableId(mine.id);
          ourDataTableIds.add(mine.id);
          return { ...t, id: mine.id };
        }));
      }
      const pivots: PivotTable[] = [];
      for (const [rid, r] of pkg.rels(path!)) {
        if (r.type !== PIVOT_REL.table) continue;
        const td = besideAt(r.target, `${si} ${rid}`);
        const cacheTarget = td ? [...pkg.rels(r.target).values()].find((x) => x.type === PIVOT_REL.cache)?.target : undefined;
        const cacheDoc = td && cacheTarget && mayRead(cacheTarget, `${si} ${rid}`, pivotsAgain, () => (pkg.bytes(cacheTarget)?.length ?? 0) / 500) ? pivotCacheOf(cacheTarget) : null;
        const got = td ? readPivot(td, cacheDoc, s.name, cacheDoc && cacheTarget ? pkg.rels(cacheTarget) : undefined, (id) => {
          if (MONEY_FORMATS[id]) keepMoney((book.excelStyles ??= {}), id, saidFormats);
          return pivotFormats.numFmts.get(id) ?? BUILTIN_FORMATS[id] ?? MONEY_FORMATS[id];
        }) : null;
        if (!got) { notKept.add('some PivotTables (their cells are kept)'); continue; }
        const file = keepPivot(pkg, td!, cacheDoc!, cacheTarget!, got, pivotFormats, keptPivotCaches);
        const was = ms?.pivots?.find((p) => p.name === got.name);
        // (a value reset to General in Excel: ours loses its format too)
        const mine = was && ms?.pivotFormats ? { ...was, values: was.values.map((v, i) => {
          if (v.numFmt === undefined || got.values[i]?.field !== v.field || got.values[i].numFmt !== undefined) return v;
          const { numFmt: _reset, ...rest } = v;
          return rest;
        }) } : was;
        if (mine && samePivot(mine, got, s.name, pivotCacheItems(cacheDoc), ownNumber(ms?.pivotEnds, mine.name), isTableOfFile, wasTable)) {
          // (where its report is now, as Excel's file says: Excel may have laid it out again, smaller or
          // bigger, so a refresh or Clear All here takes away only the cells that are the report's now,
          // not those it had when saved here, which can hold what was typed in Excel since). Only the
          // cells both say are the report's: a location bigger than the report laid out here (a file
          // saved before a refresh, or a damaged one) does not take in cells beside it, which a refresh
          // asks about before covering and Clear All would take away without asking
          // (parts of Excel's file come only from the file's own parts, never from our copy)
          const { file: _ours, ...said } = mine;
          const kept: PivotTable = { ...said, last: sharedReport(got.last, mine.last) };
          if (ourPivotIds.has(mine.id)) { foreignPivots.push(kept); pivotWas.set(kept, { s, id: mine.id }); }
          else { seenPivotId(mine.id); ourPivotIds.add(mine.id); }
          pivots.push(kept);
          pivotFiles.set(kept, file);
        } else {
          pivots.push(got); foreignPivots.push(got);
          pivotFiles.set(got, file);
          // (its old id, which its PivotCharts point at, is not given to another PivotTable read here)
          if (mine) { pivotWas.set(got, { s, id: mine.id }); seenPivotId(mine.id); }
        }
      }
      if (pivots.length) s.setPivots(pivots);

      // pictures and charts that aren't structures saved here
      if (dr) {
        const colPx = (c: number) => (s.hiddenCols.has(c) ? 0 : s.colWidths.get(c) ?? DEFAULT_COL_W);
        const rowPx = (r: number) => (s.hiddenRows.has(r) ? 0 : s.rowHeights.get(r) ?? s.fittedRows.get(r) ?? DEFAULT_ROW_H);
        const cells = cellFinder(colPx, rowPx);
        // pictures, shapes and text boxes (not our structures' pictures, which are their cells)
        const drawRels = pkg.rels(drawingPath!);
        // the cells our structures' pictures were saved over, by name (found once, not per picture)
        const ownPictures = new Map((ms?.cells ?? []).filter((x) => x.structure).map((x) => [cellName(x.r, x.c), x]));
        // (how many pictures have each name: a copy made in Excel has its first one's)
        const namedPictures = new Map<string, number>();
        // (the cells whose structure has a picture Excel named itself)
        const copiesOver = new Set<number>();
        for (const x of ownPictures.size ? Array.from(dr.getElementsByTagNameNS(XDR, 'pic')) : []) { const n = x.getElementsByTagNameNS(XDR, 'cNvPr')[0]?.getAttribute('name') ?? ''; namedPictures.set(n, (namedPictures.get(n) ?? 0) + 1); }
        const got = readObjects(dr, (rid) => {
          const t = drawRels.get(rid)?.target;
          return t ? pictureOf(t) : null;
        }, (a, turned) => { const p = anchorPlace(a, colPx, rowPx, cells); return p && turned ? turnedPlace(p, colPx, rowPx, turned) : p; }, theme, (name, el) => {
          // (only a structure's own picture, named for its cell as saved here: another object called
          // "Structure ..." is read like any other)
          const m = el.localName === 'pic' ? /^Structure ([A-Z]{1,3}\d{1,7})$/.exec(name) : null;
          // (or a copy of one made in Excel, over the structure put back in its cell: one over any other cell is a picture like the rest)
          // (Excel may name a copy anew, "Picture 17": within a cell with a structure put back and no picture of its own, with the image saved
          // for that structure, it is that one's. A bigger one, or a second one there, is a picture of the person's)
          if (!m && el.localName === 'pic' && savedAs.size) {
            const from = kid(el.parentElement!, 'from'), to = kid(el.parentElement!, 'to'), a = from && anchorPos(from), b = to && anchorPos(to);
            const box = anchorPlace(el.parentElement!, colPx, rowPx, cells), on = box?.from;
            if (!box || !on) return false;
            const own = s.merges.find((R) => R.r1 === on.row && R.c1 === on.col) ?? { r2: on.row, c2: on.col };
            // (measured from the cell's far edges, to a pixel; one with its size said, not its end, ends that far from its start; no end is past the cell it is in)
            const at = cells.place(on), last = a && b ? cells.place({ ...b, rowOff: Math.min(b.rowOff, rowPx(b.row)), colOff: Math.min(b.colOff, colPx(b.col)) }) : { x: at.x + box.w, y: at.y + box.h };
            const edge = cells.place({ row: own.r2, rowOff: rowPx(own.r2), col: own.c2, colOff: colPx(own.c2) });
            if (last.x > edge.x + 1 || last.y > edge.y + 1) return false;
            const blip = el.getElementsByTagNameNS(DML, 'blip')[0], image = blip && drawRels.get(rAttr(blip, 'embed') ?? '')?.target;
            const k = keyOf(on.row, on.col), wrote = raw.get(k), holds = s.cell(on.row, on.col)?.structure;
            if (over.has(k) || copiesOver.has(k) || unsure.has(k) || !image || typeof wrote !== 'string' || !holds) return false;
            // (the image of another structure with the same SMILES is a picture of that one)
            const shown = savedAs.get(`${pkg.hash(image)} ${wrote}`)?.structure;
            if (!shown || !sameMolecule(shown, holds.contents, wrote)) return false;
            copiesOver.add(k);
            return true;
          }
          if (!m || !(ownPictures.has(m[1]) || savedStructures.size)) return false;
          const at = anchorPlace(el.parentElement!, colPx, rowPx, cells)?.from, own = ownPictures.get(m[1]);
          if (!at) return !!own;
          // (over a cell that can't be told, it is all that shows which structure it was)
          if (unsure.has(keyOf(at.row, at.col))) return false;
          // (its own picture, dragged off its cell in Excel, is no second picture while the cell holds the structure)
          const home = own && { r: mover.row(own.r), c: mover.col(own.c) };
          if (home && home.r !== null && home.c !== null && (namedPictures.get(name) ?? 0) < 2 && s.cell(home.r, home.c)?.structure) return true;
          return !!s.cell(at.row, at.col)?.structure || wasHidden.has(keyOf(at.row, at.col)) || (!!own && mover.row(own.r) === at.row && mover.col(own.c) === at.col);
        }, (el, place) => {
          const part = el.localName === 'contentPart' ? el : inkChoice(el), xfrm = part && kid(part, 'xfrm');
          // (hidden ink stays hidden: nothing on a sheet here can be there and not shown)
          const at = part && !/^(1|true)$/.test(kid(part, 'nvContentPartPr', 'cNvPr')?.getAttribute('hidden') ?? '') ? place() : null;
          if (!part || !at) return null;
          const rot = Number(xfrm?.getAttribute('rot') ?? 0) / 60000, on = (name: string) => /^(1|true)$/.test(xfrm?.getAttribute(name) ?? '');
          const ink = contentPartInk(pkg, drawingPath!, part, { w: at.w * 0.75, h: at.h * 0.75, ...(rot ? { rot } : {}), ...(on('flipH') ? { flipH: true } : {}), ...(on('flipV') ? { flipV: true } : {}) });
          if (!ink) return null;
          // (a line's box, with room for its width, can begin before the sheet does: all of them go in by as much)
          const o = cells.place(at.from), x = Math.max(o.x, -minOf(ink.pieces.map((p) => p.x)) / 0.75), y = Math.max(o.y, -minOf(ink.pieces.map((p) => p.y)) / 0.75);
          return { ink, placement: at.placement, at: ink.pieces.map((p) => cells.cell(x + p.x / 0.75, y + p.y / 0.75)) };
        });
        for (const o of got.objects) if (o.kind === 'picture' && o.src) o.src = placedOf(o.src, o.rot);
        foreignPictures += got.skipped;
        reshapedPictures += got.reshaped;
        if (got.objects.length) { for (const o of got.objects) seenObjectId(o.id); s.setObjects(got.objects); }
        // charts: Excel's, or ours (our own copy where the data it charts is unchanged)
        const charts: Chart[] = [];
        // (each one's name in the drawing: on a dashboard's stand-in, its own charts are named for their tiles' charts)
        const frameNames = new Map<Chart, string>();
        for (const [n, gf] of Array.from(dr.getElementsByTagNameNS(XDR, 'graphicFrame')).entries()) {
          let anchor = gf.parentElement;
          while (anchor && !/Anchor$/.test(anchor.localName)) anchor = anchor.parentElement;
          const cref = gf.getElementsByTagNameNS(C_NS, 'chart')[0] ?? gf.getElementsByTagNameNS(CX_NS, 'chart')[0];
          const target = cref ? pkg.rels(drawingPath!).get(rAttr(cref, 'id') ?? '')?.target : undefined;
          // (Excel gives each chart a part of its own: one that many frames name is read again while there is room, then left out and said)
          if (target && !mayRead(target, `${si} chart ${n}`, again, () => 100 + xmlCost(pkg.bytes(target)))) continue;
          const cxml = target ? besideXml(target) : null;
          const cdoc = cxml && withChartCells(cxml);
          const from = kid(anchor, 'from'), to = kid(anchor, 'to');
          // (an absoluteAnchor has a place on the sheet and a size instead of cells)
          const abs = anchor?.localName === 'absoluteAnchor' ? anchorPlace(anchor, colPx, rowPx, cells) : null;
          if (!cdoc || (!from && !abs)) { foreignPictures++; continue; }
          const a = abs ? abs.from : anchorPos(from);
          let w = 480, h = 290;
          if (abs) { w = abs.w; h = abs.h; } else if (to) {
            const b = anchorPos(to);
            // (measured from the sheet's rows and columns once for all its charts, as many may end at its last row)
            const p = cells.place(a), q = cells.place(b);
            w = b.col < a.col ? b.colOff - a.colOff : q.x - p.x;
            h = b.row < a.row ? b.rowOff - a.rowOff : q.y - p.y;
          } else {
            const ext = kid(anchor, 'ext');
            if (ext) { w = emuPx(ext.getAttribute('cx')); h = emuPx(ext.getAttribute('cy')); }
          }
          const at = { row: a.row, col: a.col, dx: Math.round(a.colOff), dy: Math.round(a.rowOff) };
          // how it follows its cells in Excel, as the file had it
          const editAs = anchor?.localName === 'oneCellAnchor' ? 'oneCell' : anchor?.localName === 'absoluteAnchor' ? 'absolute' : anchor?.getAttribute('editAs');
          const placement = editAs === 'oneCell' || editAs === 'absolute' ? { placement: editAs as Chart['placement'] } : {};
          const name = kid(gf, 'nvGraphicFramePr', 'cNvPr')?.getAttribute('name') ?? '';
          const was = ms?.charts?.find((c) => name === `Chart ${c.id}`);
          const got = readChartXml(cdoc, at, w, h, was?.id ?? newChartId());
          if (!got) { foreignPictures++; continue; }
          const ownMap = chartColorMap(cdoc);
          withMappedColors(got.chart, ownMap);
          themeLook(got.chart, chartTheme, undefined, true, ownMap);
          // our copy, reading the cells where Excel moved them (or as it was, where that is what Excel's reads)
          const now = was && movedRef ? mapChartRefs(was, movedRef) : was;
          const mine = now && sameChartData(now, got.chart, excelFitKind, !ms?.boxLevels?.includes(now.id)) ? now : was;
          // its alt text, as set here or in Excel
          const descr = kid(gf, 'nvGraphicFramePr', 'cNvPr')?.getAttribute('descr')?.trim();
          const alt = descr ? { alt: descr } : {};
          // the file's own chart part, kept to write back while the chart isn't changed here (not a PivotChart's, which follows its PivotTable)
          const tree = cref?.namespaceURI === C_NS && !kid(cdoc.documentElement, 'pivotSource') ? chartTree(target!) : null;
          const withFile = (c: Chart): Chart => (tree ? { ...c, file: { print: keptChartPrint(c), path: target!, ...tree } } : c);
          // (where it is and its size as the file has them: moved or resized in Excel)
          for (const l of got.lost ?? []) notKept.add(l);
          // (our copy's id, once in the workbook)
          const dupId = !!mine && ourChartIds.has(mine.id);
          if (mine) ourChartIds.add(mine.id);
          if (mine && sameChartData(mine, got.chart, excelFitKind, !ms?.boxLevels?.includes(mine.id))) {
            seenChartId(mine.id);
            const { alt: _was, placement: _had, ...kept } = mine;
            // (in the theme the file has now)
            const look = withExcelEdits(kept, got.chart);
            rethemed(look, chartTheme, undefined, true);
            const chart = withFile({ ...look, at, w: got.chart.w, h: got.chart.h, ...placement, ...alt });
            charts.push(chart);
            frameNames.set(chart, name);
            if (dupId) foreignCharts.push(chart);
            continue;
          }
          if (got.partial) notKept.add('parts of combined charts');
          const made = withFile({ ...got.chart, ...alt, ...placement });
          charts.push(made);
          frameNames.set(made, name);
          if (!mine || dupId) foreignCharts.push(made);
        }
        // (on a dashboard's stand-in, the charts added in Excel: they go to the sheet beside it, with the cells they read)
        if (ms?.dashboard) dashCharts.set(s, addedToStandIn(ms, charts, frameNames, standInRef(ms, s.name, mover)));
        if (charts.length) s.setCharts(charts);
      }
      // a dashboard: the stand-in Excel was given goes, and the dashboard comes back
      if (ms?.dashboard) {
        const entry = { after: s, cells: [] as [number, Cell][], changed: 0, objects: [] as SheetObject[], notes: [] as [number, CellNote][], charts: dashCharts.get(s) ?? [], ole: [] as KeptSheetOle[],
          hiddenRows: [] as number[], hiddenCols: [] as number[], widths: [] as [number, number][], heights: [] as [number, number][] };
        excelCells.push(entry);
        excelOn.set(s, entry);
        // cells added or changed in Excel (not as the stand-in was saved) go to a sheet of their
        // own beside it, said on opening, so nothing typed there is lost (files saved before the
        // stand-in was listed: none told apart)
        // (the whole sheet as Excel saved it goes there, so formulas typed in Excel find the cells
        // they read, wherever rows were put in or taken out)
        if (ms.standIn) {
          const saved = new Map(ms.standIn);
          let changed = 0;
          for (const [k, cell] of s.cells) {
            if (!cell.input && !cell.structure) continue;
            const w = saved.get(k);
            // (a picture placed in a cell shows as #VALUE! in the file, which the stand-in's cell may have held already)
            const picture = pointers.get(s)?.get(k);
            if (w === undefined || cell.input?.startsWith('=') || (picture !== undefined && richKind(picture) !== 'error') || !sameWrote(raw.get(k) ?? null, w)) changed++;
          }
          excelOn.get(s)!.changed = changed;
        }
        // (the cells are kept whenever the sheet as Excel saved it is made, in a file saved before the stand-in was listed
        // too: for notes, pictures, shapes, charts or embedded objects added there, it holds the cells they go with or read)
        excelOn.get(s)!.cells = [...s.cells];
        // (and its hidden rows and columns, which its charts leave out, and their sizes)
        Object.assign(excelOn.get(s)!, { hiddenRows: [...s.hiddenRows.keys()], hiddenCols: [...s.hiddenCols.keys()], widths: [...s.colWidths], heights: [...s.rowHeights] });
        // (pictures and shapes added there too: the stand-in has none of its own)
        if (s.objects.length) { excelOn.get(s)!.objects = [...s.objects]; s.setObjects([]); }
        if (s.lastRow >= 0) s.clear({ r1: 0, c1: 0, r2: Math.max(0, s.lastRow), c2: Math.max(0, s.lastCol) }, 'all');
        s.setCharts([]);
        // (its tiles read the cells where Excel moved them, and by the names Excel gave their sheets)
        const dash = movedRef ? mapDashboardRefs(ms.dashboard, movedRef) : ms.dashboard;
        for (const t of dash.tiles) {
          seenTileId(t.id);
          if (t.kind === 'chart') seenTileId(t.chart.id);
          if (ourTileIds.has(t.id)) foreignTiles.push(t); else ourTileIds.add(t.id);
        }
        s.setDashboard(dash);
      }
      // notes and comments, and data validation
      const sheetRelList = [...pkg.rels(path!).values()];
      const relOf = (type: string) => sheetRelList.find((r) => r.type === type && !r.external)?.target;
      const commentsPath = relOf(NOTES_REL.comments), vmlAt = relOf(NOTES_REL.vml), vmlPath = vmlAt && mayRead(vmlAt, si) ? vmlAt : undefined, threadedPath = relOf(NOTES_REL.threaded);
      leftOut.sheet(pkg, path!, ws, vmlPath ? pkg.text(vmlPath) : null, (t) => keptQueries.has(t));
      // embedded objects (a ChemDraw structure pasted into Excel, an embedded Word file): kept to save back
      const ownSeen = new Set<string>();
      const ole = readSheetOle(pkg, path!, ws, vmlPath ?? null, dr, lostOle, shapeRoom(si)).filter((o) => {
        // a structure saved here as a ChemDraw object: known by the cell named in its own data (which
        // Excel keeps), else by its VML shape's name, else by its ChemDraw data being one saved here,
        // else (a ChemDraw object over a structure cell, in a workbook with structures saved as objects) by where it is
        const bin = o.parts.find((p) => p.rel.endsWith('/oleObject') || p.rel.endsWith('/package'));
        if (!ms || !ms.cells.some((x) => x.cdx)) {
          // (a structure cell copied in Excel to another sheet: its object goes with the structure put back in the copy)
          // (centered in a merge, it is over a covered cell of it)
          const first = o.at ? s.mergeAt(o.at[1], o.at[0]) : null, on = o.at ? s.cell(first?.r1 ?? o.at[1], first?.c1 ?? o.at[0]) : undefined;
          if (!savedCdx.size || !bin || !on?.structure) return true;
          const copied = cdxOf(bin.bytes);
          return !copied || !savedCdx.has(copied.print);
        }
        const got = bin ? cdxOf(bin.bytes) : null, cdx = got?.cdx ?? null, print = got?.print ?? null;
        const ref = (bin ? cellTagOf(bin.bytes) : null) ?? structureOleRef(o);
        const mc = ref ? ms.cells.find((x) => x.cdx && cellName(x.r, x.c) === ref) : undefined;
        const chemdraw = /^ChemDraw/i.test(o.progId);
        const same = print !== null && (mc ? print === mc.cdx : ms.cells.some((x) => x.cdx === print));
        // the cell the object stands for: the one it is over now (Excel moves it with inserted rows
        // and columns; its tag keeps the cell it was saved from), or that cell's merge's first cell
        // (an object over a merge is centred in it, so over a covered cell); the tag's cell only when
        // it has no place
        const home = ((): [number, number] | null => {
          const at: [number, number] | null = o.at ? [o.at[0], o.at[1]] : mc ? [mc.c, mc.r] : null;
          if (!at) return null;
          const m = s.mergeAt(at[1], at[0]);
          return m ? [m.c1, m.r1] : at;
        })();
        const over = chemdraw && home && s.cell(home[1], home[0])?.structure;
        if (!mc && !same && !over) return true;
        if (same && unsure.size && (!o.at || (home && unsure.has(keyOf(home[1], home[0]))))) return true;
        if (same) {
          // (a copy of it made in Excel carries the same cell and data: left out, and said, unless its cell was copied with it and is a structure too)
          const key = ref ?? `${print}@${o.at?.join(',') ?? ''}`;
          const there = `at ${home?.join(',') ?? ''}`;
          if (ownSeen.has(key) && (!over || ownSeen.has(there))) ownCopies++;
          ownSeen.add(key).add(there);
          return false;
        }
        // changed in ChemDraw from Excel: the cell's structure as ChemDraw saved it, where it can be read
        const { contents, said } = cdx && home ? structureIn(cdx, print!) : { contents: null, said: null };
        if (!contents || !home || !contents.atoms.length) { keptOver.add(o); o.over = true; return true; }
        const [c, r] = home;
        // text typed in the cell in Excel, apart from the object, is kept: the object stays over it, as it was kept
        // (the maintainer: the edit made to the cell separately is not replaced by the object edited in ChemDraw)
        // (a value of any kind, a number or TRUE too, or a formula, other than what was saved there)
        const typedHere = raw.get(keyOf(r, c)) ?? null;
        const formulaHere = !!s.cell(r, c)?.input?.startsWith('=');
        if (mc && ((typedHere !== null && typedHere !== '' && !sameWrote(typedHere, mc.wrote)) || formulaHere)) { keptOver.add(o); keptOverTyped.add(o); o.over = true; return true; }
        s.setCell(r, c, { structure: makeStructure(contents), style: s.cell(r, c)?.style });
        // (a cell whose text was cleared as well is counted already)
        const cell = cellOn(s, keyOf(r, c));
        if (!changedCells.has(cell)) restored.changed++;
        changedCells.add(cell);
        oleNotes = added(oleNotes, said);
        return false;
      });
      // (a dashboard holds no embedded objects: those Excel added go to the sheet beside it with the cells)
      if (ole.length) { const onDash = excelOn.get(s); if (onDash) onDash.ole = ole; else s.ole = ole; pushAll(oleObjects, ole); }
      if (commentsPath || threadedPath) {
        if ([commentsPath, threadedPath].some((p) => p && !pkg.has(p))) say(PART_MISSING);
        const notes = readNotes(besideAt(commentsPath, si), shownNotes(vmlPath ? pkg.text(vmlPath) : null), besideAt(threadedPath, si), personsDoc);
        // (a dashboard holds no notes: those Excel added go to the sheet beside it with the cells)
        const onDash = excelOn.get(s);
        for (const [k, n] of notes) { if (onDash) onDash.notes.push([k, n]); else s.setNote(rowOf(k), colOf(k), n); }
      }
      let dv = readValidations(ws, date1904 ? DAYS_1900_TO_1904 : 0).map((v) => {
        const items = v.kind === 'list' ? listItems(v.value1) : null;
        if (!items) return v;
        // the list as typed here while the hidden sheet still holds it, else as Excel left it there
        const typed = model?.lists?.find((l) => '=' + l.ref === v.value1);
        const same = typed && typedListItems(typed.text).join('\u0000') === items.join('\u0000');
        return { ...v, value1: same ? typed.text : typedListText(items) };
      });
      // (rules left out of Excel's copy for their chemistry come back, where Excel moved their cells)
      // (each in its place among the rules, as near as Excel's copy allows)
      // (one whose ranges no longer read the same is several rules now, the added ones with new ids)
      for (const v of ms?.validationsLeftOut ?? []) seenValidationId(v.id);
      dv = putBack(dv, (ms?.validationsLeftOut ?? []).map((v, i) => {
        const place = ms?.validationsLeftOutAt?.[i];
        return { at: typeof place === 'number' && place >= 0 ? place : Number.MAX_SAFE_INTEGER, rules: movedValidations(renamedValidation(v), s.name, full) };
      }));
      if (dv.length) s.setValidations(dv);
      const sparks = readSparklines(ws, s.name, colourOf);
      if (sparks.some((g) => g.dates)) keptUnshown.add('date axes of sparklines');
      if (sparks.length) { for (const g of sparks) seenSparkId(g.id); s.setSparklines(sparks); }
      const ps = readPageSetup(ws, definedNames, s.name, allSheetEls.indexOf(el));
      if (ps) s.setPageSetup(ps);
      if (paperFromFile(ps)) keptUnshown.add('paper sizes not in the list here');
      if (ps?.even) keptUnshown.add('headers and footers for even pages');
      // links: Excel's own (a cell range takes its link on each of its cells)
      const linkRels = pkg.rels(path!);
      // (no more than 250,000 linked cells in a sheet, all its links together: one cell in use near
      // XFD1048576 makes the "last cell in use" the whole sheet, and a whole-sheet link 17 billion cells;
      // and no more than a million in the workbook)
      const bookBinds = linksInBook < MOST_LINKS;
      let linksLeft = Math.min(MOST_LINKS, linksInBook);
      for (const h of kids(kid(ws, 'hyperlinks'), 'hyperlink')) {
        const R = parseRange(h.getAttribute('ref') ?? '');
        const rel = linkRels.get(rAttr(h, 'id') ?? '');
        const loc = h.getAttribute('location');
        const link = rel?.external ? linkFromTarget(rel.target, loc ?? '') : loc ? `#${loc}` : null;
        if (!R || !link) continue;
        // (every cell of it; one on a very big block, such as whole columns, stops past the last cell in use, and is said)
        const all = (R.r2 - R.r1 + 1) * (R.c2 - R.c1 + 1) <= 250000;
        let r2 = all ? R.r2 : Math.min(R.r2, Math.max(R.r1 + 999, s.lastRow)), c2 = all ? R.c2 : Math.min(R.c2, Math.max(R.c1 + 99, s.lastCol));
        if (r2 < R.r2 || c2 < R.c2) notKept.add('links on cells past the last one in use');
        const width = Math.min(c2 - R.c1 + 1, linksLeft);
        const rows = Math.min(r2 - R.r1 + 1, width > 0 ? Math.floor(linksLeft / width) : 0);
        if (rows < r2 - R.r1 + 1 || width < c2 - R.c1 + 1) notKept.add(bookBinds ? 'links past the first million linked cells of the workbook' : 'links past the first 250,000 linked cells of a sheet');
        if (rows <= 0) continue;
        r2 = R.r1 + rows - 1;
        c2 = R.c1 + width - 1;
        linksLeft -= rows * width;
        linksInBook -= rows * width;
        // budget: 250,000 linked cells at most (linksLeft, above)
        for (let r = R.r1; r <= r2; r++) for (let c = R.c1; c <= c2; c++) s.setLink(r, c, link);
      }
    });
    // defined names (Excel's own, for print areas and filters, are its business)
    const names: DefinedName[] = [];
    for (const d of kids(kid(root, 'definedNames'), 'definedName')) {
      const name = d.getAttribute('name') ?? '';
      const text = bareFormula(d.textContent);
      if (!name || isBuiltInName(name) || name === GRID_NAME || !text) continue;
      // (localSheetId counts the file's sheets, the hidden list sheet among them)
      const local = d.getAttribute('localSheetId');
      const localEl = local !== null ? allSheetEls[Number(local)] : undefined;
      const sheet = localEl ? book.sheets[sheetEls.indexOf(localEl)] : undefined;
      if (local !== null && !sheet) continue;
      countFormula(text);
      names.push({
        name, formula: normalizeFormula(readFileFormula(text), nameCase),
        ...(sheet ? { sheet } : {}),
        ...(d.getAttribute('comment') ? { comment: d.getAttribute('comment')! } : {}),
        ...(isOn(d.getAttribute('hidden')) ? { hidden: true } : {}),
      });
    }
    const cut = cutAway(parts, raws, names.map((n) => ({ name: n.name, formula: n.formula, on: n.sheet?.name })), book.sheets.map((s) => s.name));
    for (const { s, f } of cut) cutFormulas.push(`${cellOn(s, keyOf(f.r, f.c))} (${f.formula})`);
    if (names.length) book.setNames(names);
    if (Array.isArray(model?.queries)) {
      const qs = model.queries.filter((q) => q && typeof q.id === 'number' && typeof q.name === 'string' && q.source && Array.isArray(q.steps));
      for (const q of qs) seenQueryId(q.id);
      // (each id once: a second query with an id already taken gets a new one)
      const queryIds = new Set<number>();
      for (let i = 0; i < qs.length; i++) { if (queryIds.has(qs[i].id)) qs[i] = { ...qs[i], id: newQueryId() }; queryIds.add(qs[i].id); }
      // (a query whose table is no longer in the file loads nowhere: a connection only, not a new sheet on its next edit)
      const have = new Set(book.sheets.flatMap((sh) => sh.tables.map((t) => t.name.toLowerCase())));
      for (let i = 0; i < qs.length; i++) if (qs[i].table && !have.has(qs[i].table!.toLowerCase())) qs[i] = { ...qs[i], table: null };
      if (qs.length) book.setQueries(qs);
    }
    if (workbookTheme) book.setTheme(workbookTheme);
    // custom views: our own copy where Excel's list still names the same ones
    const views = readCustomViews(root, sheetDocs);
    const mine = model?.customViews;
    if (mine && mine.length === views.length && mine.every((v, i) => v.guid.toUpperCase() === views[i].guid.toUpperCase() && v.name === views[i].name)) book.setCustomViews(mine.map((v) => viewWithNames(v, renamed)));
    else if (views.length) book.setCustomViews(views);
  });
  // a filter goes back as it was: the rows it hid are hidden already
  if (filters.length) book.build(() => { for (const { s, f } of filters) {
    s.restoreFilter(f);
    // (the rows hidden under its conditions are the filter's, as before saving: they go with a table cut and pasted, and show again with them)
    if (Object.keys(f.conditions).length) filterMarks(s, f);
  } });
  for (const t of foreignTables) t.id = newTableId();
  // conditional formatting and validation rules from Excel's copy were given ids as read, which
  // the rules kept from our copy may have too: each id once in the workbook
  {
    const cfIds = new Set<number>(), dvIds = new Set<number>();
    for (const sh of book.sheets) {
      for (const x of sh.condFormats) { if (cfIds.has(x.id)) x.id = newCondFormatId(); cfIds.add(x.id); }
      for (const v of sh.validations) seenValidationId(v.id);
    }
    for (const sh of book.sheets) for (const v of sh.validations) { if (dvIds.has(v.id)) v.id = newValidationId(); dvIds.add(v.id); }
  }
  for (const p of foreignPivots) p.id = newPivotId();
  // a PivotChart follows its PivotTable's new id: one on the PivotTable's own sheet (a copied sheet's
  // chart of the copy's report), or on any sheet when no PivotTable keeps the id it pointed at (one
  // changed in Excel), so it is not left charting another sheet's report, or none
  if (pivotWas.size) {
    const kept = new Set(book.sheets.flatMap((sh) => sh.pivots.filter((p) => !pivotWas.has(p)).map((p) => p.id)));
    // (each sheet's own first, then the other sheets')
    const to = new Map<Chart, number>();
    for (const [p, { s, id }] of pivotWas) for (const c of s.charts) if (c.pivot === id && !to.has(c)) to.set(c, p.id);
    for (const [p, { id }] of pivotWas) {
      if (kept.has(id)) continue;
      for (const sh of book.sheets) for (const c of sh.charts) if (c.pivot === id && !to.has(c)) to.set(c, p.id);
    }
    for (const [c, id] of to) c.pivot = id;
  }
  for (const t of foreignDataTables) t.id = newDataTableId();
  for (const c of foreignCharts) c.id = newChartId();
  for (const t of foreignTiles) t.id = newTileId();
  // the sheet the file had active (found before sheets are put in below, which would shift it)
  const activeSheet = book.sheets[Math.min(Math.max(0, activeTab), book.sheets.length - 1)];
  // cells added or changed in Excel on a dashboard's stand-in: the sheet as Excel saved it, on a
  // sheet of its own after the dashboard; formulas naming the dashboard's sheet name the new one
  if (excelCells.some((e) => e.changed || e.objects.length || e.notes.length || e.charts.length || e.ole.length)) {
    book.build(() => {
      for (const { after, cells, changed, objects, notes, charts, ole, hiddenRows, hiddenCols, widths, heights } of excelCells) {
        if (!changed && !objects.length && !notes.length && !charts.length && !ole.length) continue;
        const taken = new Set(book.sheets.map((x) => x.name.toLowerCase()));
        let name = '';
        for (let n = 1; !name || taken.has(name.toLowerCase()); n++) {
          const tail = n === 1 ? ' (Excel)' : ` (Excel ${n})`;
          name = after.name.slice(0, 31 - tail.length) + tail;
        }
        const sheet = book.addSheet(name, book.sheets.indexOf(after) + 1);
        for (const [k, cell] of cells) {
          const input = cell.input?.startsWith('=') ? renameSheetInFormula(cell.input, after.name, name) : cell.input;
          sheet.setCell(rowOf(k), colOf(k), input === cell.input ? cell : { ...cell, input });
        }
        if (objects.length) sheet.setObjects(objects);
        for (const r of hiddenRows) sheet.setRowHidden(r, true);
        for (const c of hiddenCols) sheet.setColHidden(c, true);
        for (const [c, px] of widths) sheet.setColWidth(c, px);
        for (const [r, px] of heights) sheet.setRowHeight(r, px);
        // (charts added in Excel read the cells there, now on this sheet; objects embedded in Excel are kept on it)
        if (charts.length) sheet.setCharts(charts.map((c) => mapChartRefs(c, (f) => renameSheetInFormula(f, after.name, name))));
        if (ole.length) sheet.ole = ole;
        // (a picture placed in a cell there goes with the cell)
        const there = pointers.get(after);
        if (there) { pointers.set(sheet, there); pointers.delete(after); }
        // (and the values Excel saved for its formulas, which are kept with them)
        const values = formulaValues.get(after);
        if (values) { formulaValues.set(sheet, values); formulaValues.delete(after); }
        for (const [k, n] of notes) sheet.setNote(rowOf(k), colOf(k), n);
        const what = [
          ...(changed ? [`${changed} cell${changed > 1 ? 's' : ''} added or changed`] : []),
          ...(objects.length ? [`${objects.length} picture${objects.length > 1 ? 's' : ''} or shape${objects.length > 1 ? 's' : ''} added`] : []),
          ...(notes.length ? [`${notes.length} note${notes.length > 1 ? 's' : ''} added`] : []),
          ...(charts.length ? [`${charts.length} chart${charts.length > 1 ? 's' : ''} added`] : []),
          ...(ole.length ? [`${ole.length} embedded object${ole.length > 1 ? 's' : ''} added`] : []),
        ];
        warnings.push(`The dashboard ${after.name} was changed in Excel (${what.join(', ')}). A dashboard holds no cells, pictures, shapes, notes or embedded objects, and no charts but its tiles, so the sheet as Excel saved it is on the sheet ${name}, next to it.`);
      }
    });
  }
  book.active = Math.max(0, book.sheets.indexOf(activeSheet));
  book.excel = richValues ? { ...bookKept, richValues } : bookKept;
  // the people of threaded comments, with the ids the file gave them (and their sign-in names), to write back the same
  const people = personsDoc ? Array.from(personsDoc.getElementsByTagNameNS('*', 'person')).flatMap((p) => {
    const id = p.getAttribute('id'), userId = p.getAttribute('userId'), providerId = p.getAttribute('providerId');
    return isGuid(id) ? [{ name: p.getAttribute('displayName') ?? '', id, ...(userId ? { userId } : {}), ...(providerId ? { providerId } : {}) }] : [];
  }) : [];
  if (people.length) book.excel = { ...book.excel, persons: people };
  pushAll(warnings, datesNote(keepFileValues(book, formulaValues, date1904 ? dates1904 : undefined)));
  if (!unvalued && !date1904 && !isOn(kid(root, 'calcPr')?.getAttribute('fullCalcOnLoad')) && book.sheets.every((s) => !s.dataTables.length) && asSaved(book, formulaValues)) {
    book.excel = { ...book.excel, calculated: true };
  }
  if (richValues) keepPointers(book, pointers);

  // (once every sheet, table and name a PivotTable's source can be in is read)
  const prints = new Map<string, number>();
  let excelValues: ReturnType<typeof fileValues> | undefined;
  for (const s of book.sheets) for (const pt of s.pivots) {
    const file = pivotFiles.get(pt);
    // (a table written with its sheet, or with another sheet of the workbook that it was on, is that table, whose name is the workbook's own; a name of that sheet or of the workbook goes first)
    const own = file && sheetName(pt.source.trim().replace(/^=/, '')), on = own && book.sheetNamed(own.sheet);
    if (file && on && (isTableOnSheet(book, own) || (book.sheets.some((x) => x.tables.some((t) => t.name.toLowerCase() === own.name.toLowerCase())) && !book.names.some((n) => (!n.sheet || n.sheet === on) && n.name.toLowerCase() === own.name.toLowerCase())))) pt.source = file.source = own.name;
    // (and one on another sheet since, which the file names with no sheet)
    else if (file && own && file.source.trim().replace(/^=/, '').toLowerCase() === own.name.toLowerCase()) pt.source = file.source = `${pt.source.trim().startsWith('=') ? '=' : ''}${own.name}`;
    if (file && needsFile(book, s, pt, file)) keepFile(pkg, pt, file, keptPivotCaches, () => sourcePrint(book, s, pt, prints, excelValues ??= fileValues(book)));
  }

  // (only pictures, unless some are data types or the like)
  const what = (many: boolean) => (richOther ? (many ? 'pictures or other values' : 'a picture or other value') : many ? 'pictures' : 'a picture');
  if (richCells && richValues) {
    warnings.push(`${richCells} cell${richCells > 1 ? 's hold' : ' holds'} ${what(richCells > 1)} placed in ${richCells > 1 ? 'them' : 'it'} in Excel: ` +
      `shown as #VALUE! here, and kept for Excel unless ${richCells > 1 ? 'the cells are' : 'the cell is'} changed.`);
  } else if (richCells) notKept.add(`${richCells} ${what(richCells > 1).replace(/^a /, '')} placed in ${richCells > 1 ? 'cells' : 'a cell'}`);
  for (const item of leftOut.items()) notKept.add(item);
  if (columnRoom.cut) warnings.push(COLUMNS_CUT);
  if (repeatsCut) warnings.push('This workbook uses the same part (a sheet, drawing, chart, table, PivotTable or list of notes, say) in a great many places. Past a limit, the repeats were left out.');
  if (reshapedPictures) notKept.add(`the Crop to Shape of ${reshapedPictures} picture${reshapedPictures > 1 ? 's' : ''} (shown as ${reshapedPictures > 1 ? 'rectangles' : 'a rectangle'})`);
  if (foreignPictures) notKept.add(`${foreignPictures} picture${foreignPictures > 1 ? 's' : ''} or chart${foreignPictures > 1 ? 's' : ''}`);
  if (unknownFormulas) warnings.push(`${unknownFormulas} formula${unknownFormulas > 1 ? 's use' : ' uses'} Excel functions Chemweave can't calculate yet.`);
  if (linkedFormulas) {
    const files = [...new Set(book.externalLinks.map(linkedFile).filter(Boolean))];
    warnings.push(`${linkedFormulas} formula${linkedFormulas > 1 ? 's read' : ' reads'} values from other workbooks${files.length ? ` (${files.join(', ')})` : ''}. ` +
      `${linkedFormulas > 1 ? 'They are' : 'It is'} kept for Excel, which updates ${linkedFormulas > 1 ? 'them' : 'it'} from those files, but can't be calculated here.`);
  }
  if (damagedKept.structures) warnings.push(`${damagedKept.structures} structure${damagedKept.structures > 1 ? 's' : ''} saved in this workbook ${damagedKept.structures > 1 ? 'are' : 'is'} damaged: ${damagedKept.structures > 1 ? 'their cells' : 'its cell'} came in as Excel has ${damagedKept.structures > 1 ? 'them' : 'it'}.`);
  if (damagedKept.charts) warnings.push(`${damagedKept.charts} chart${damagedKept.charts > 1 ? 's' : ''} saved in this workbook ${damagedKept.charts > 1 ? 'are' : 'is'} damaged here and came in as Excel has ${damagedKept.charts > 1 ? 'them' : 'it'}.`);
  if (damagedKept.rules) warnings.push(`${damagedKept.rules} conditional formatting or Data Validation rule${damagedKept.rules > 1 ? 's' : ''} saved in this workbook ${damagedKept.rules > 1 ? 'are' : 'is'} damaged: ${damagedKept.rules > 1 ? 'they' : 'it'} came in as Excel has ${damagedKept.rules > 1 ? 'them' : 'it'}, or ${damagedKept.rules > 1 ? 'were' : 'was'} left out where Excel has none.`);
  if (damagedKept.filters) warnings.push(`The structure of ${damagedKept.filters} saved filter${damagedKept.filters > 1 ? 's' : ''} is damaged: clear the filter to show its rows, or choose the structure again.`);
  if (damagedKept.dashboards) warnings.push(`${damagedKept.dashboards} dashboard${damagedKept.dashboards > 1 ? 's' : ''} saved in this workbook ${damagedKept.dashboards > 1 ? 'are' : 'is'} damaged and came in as the charts and cells Excel shows.`);
  if (restored.changed) warnings.push(`${restored.changed} structure or calculated cell${restored.changed > 1 ? 's were' : ' was'} changed in another program: ${restored.changed > 1 ? 'they show' : 'it shows'} what that program saved${changedCells.size ? `. ${restored.changed > 1 ? 'Cells' : 'Cell'}: ${firstOf([...changedCells], restored.changed)}` : ''}.`);
  if (cutFormulas.length) {
    const many = cutFormulas.length > 1;
    warnings.push(`${cutFormulas.length} chemistry formula${many ? 's' : ''} ${many ? 'read' : 'reads'} a cell that was moved or changed in another program: ${many ? 'their cells show' : 'its cell shows'} the value that program saved, and the ${many ? 'formulas are' : 'formula is'} not kept. To have ${many ? 'one' : 'it'} back, type it again with that cell's new place: ${firstOf(cutFormulas, cutFormulas.length, 20)}.`);
  }
  if (unsureCells.length) {
    const many = unsureCells.length > 1;
    warnings.push(`${unsureCells.length} structure${many ? 's' : ''} copied or moved in another program could be any of several with the same SMILES: ${firstOf(unsureCells)} ${many ? 'show' : 'shows'} the SMILES instead, and a picture over ${many ? 'them' : 'it'} is kept.`);
  }
  const oleSaid = oleNote(oleObjects.filter((o) => !keptOver.has(o)));
  for (const n of (oleNotes as ObjectNotes | null)?.texts() ?? []) warnings.push(n);
  if (oleSaid) warnings.push(oleSaid);
  if (model && model.relativeNames !== true) {
    const now = book.names.filter((n) => !n.hidden && isRelativeName(n)).map((n) => n.name);
    if (now.length) warnings.push(`${now.slice(0, 3).join(', ')}${now.length > 3 ? ` and ${now.length - 3} more name${now.length > 4 ? 's' : ''}` : ''} ${now.length > 1 ? 'have' : 'has'} references without $, which now depend on the cell using the name, as in Excel. For the same cells in every formula, add the $ in Name Manager.`);
  }
  // (said apart: one the cell's own edit kept over it, and one that can't be read here)
  const typedOver = keptOverTyped.size;
  if (typedOver) warnings.push(`${typedOver} structure${typedOver > 1 ? 's were' : ' was'} changed in ChemDraw from Excel in ${typedOver > 1 ? 'cells' : 'a cell'} also edited in Excel: ${typedOver > 1 ? 'they are' : 'it is'} kept as ${typedOver > 1 ? 'ChemDraw objects' : 'a ChemDraw object'} for Excel, over ${typedOver > 1 ? 'their cells' : 'its cell'}, with what was typed there, and ${typedOver > 1 ? "the cells' own pictures aren't saved under them" : "the cell's own picture isn't saved under it"}.`);
  const keptOverStructures = keptOver.size - typedOver;
  if (keptOverStructures) warnings.push(`${keptOverStructures} structure${keptOverStructures > 1 ? 's were' : ' was'} changed in ChemDraw from Excel in a way that can't be read here: ${keptOverStructures > 1 ? 'they are' : 'it is'} kept as ${keptOverStructures > 1 ? 'ChemDraw objects' : 'a ChemDraw object'} for Excel, over ${keptOverStructures > 1 ? 'their cells' : 'its cell'}, and ${keptOverStructures > 1 ? "the cells' own pictures aren't saved under them" : "the cell's own picture isn't saved under it"}.`);
  if (ownCopies) notKept.add(`${ownCopies} cop${ownCopies > 1 ? 'ies' : 'y'} made in Excel of structures' ChemDraw objects (each structure is saved once, at its cell)`);
  if (lostOle.length) notKept.add(`${lostOle.length} embedded object${lostOle.length > 1 ? 's' : ''} whose data isn't in the file (linked objects)`);
  if (notKept.size) warnings.push(`Not shown here, and left out if you save over this file: ${[...notKept].join(', ')}.`);
  if (keptUnshown.size) warnings.push(`Kept in the file when you save, but not shown here: ${[...keptUnshown].join(', ')}.`);
  return { book, warnings };
}

/** A value or a list of them as text, with the keys of objects in order (for prints). */
const stableText = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(stableText).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stableText(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
};

/** A reference in a formula, when the letters and digits it is written with stand alone: a cell, whole columns or whole rows. */
const SHIFTED = /^(?:\$?[A-Z]{1,3}\$?\d{1,7}|\$?[A-Z]{1,3}:\$?[A-Z]{1,3}|\$?\d{1,7}:\$?\d{1,7})$/i;

/**
 * A shared formula (without its =) as the cell dr rows down and dc columns across has it. One this program can't take apart
 * (a table's name with its columns in brackets, another workbook's cells, A1:INDEX(…)) has its references moved all the same,
 * found by how they are written outside quotes and brackets: left as they are, each cell would have the first one's.
 */
function shiftShared(text: string, dr: number, dc: number): string {
  try { tokenize(text); return shiftFormula('=' + text, dr, dc).slice(1); } catch { /* moved below */ }
  const one = (ref: string) => shiftFormula('=' + ref, dr, dc).slice(1);
  const word = /[$\p{L}\p{N}_.\\]+/uy;
  let out = '', i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      // bounded: by the formula's length
      while (j < text.length && (text[j] !== ch || text[j + 1] === ch)) j += text[j] === ch ? 2 : 1;
      out += text.slice(i, j + 1); i = j + 1;
      continue;
    }
    if (ch === '[') {
      // (an apostrophe in a column's name takes the sign after it as it is)
      let j = i, deep = 0;
      do { if (text[j] === "'") j++; else if (text[j] === '[') deep++; else if (text[j] === ']') deep--; j++; } while (deep > 0 && j < text.length);
      out += text.slice(i, j); i = j;
      continue;
    }
    word.lastIndex = i;
    const m = word.exec(text);
    if (!m) { out += ch; i++; continue; }
    let w = m[0], end = i + w.length;
    // (A:C and 2:5 are one reference, moved whole)
    if (text[end] === ':') { word.lastIndex = end + 1; const n = word.exec(text); if (n && !/^\$?[A-Z]+\$?\d+$/i.test(w) && SHIFTED.test(`${w}:${n[0]}`)) { w = `${w}:${n[0]}`; end = i + w.length; } }
    out += SHIFTED.test(w) && !/[(![]/.test(text[end] ?? '') ? one(w) : w;
    i = end;
  }
  return out;
}

/** The most series a stand-in chart kept in the saved model is looked at with (a chart of more was not written here). */
const MAX_STAND_IN_SERIES = 1000;
/** The most squares of 16 columns an array's block is listed by in each band of rows: a wider one is listed by the band. */
const MAX_ARRAY_SQUARES = 16;
/** The most bands of 16 rows and squares of 16 rows and columns, all together, in which the cells of a workbook's sheets are looked for in the blocks their array formulas fill. */
const MAX_ARRAY_BANDS = 2_000_000;
/** The most times, in a workbook, that a cell is held against the block of an array formula near it. */
const MAX_ARRAY_LOOKS = 200_000_000;

/** A stand-in chart's reference as Excel has it now: its sheet by the name it has now, its cells where Excel moved them. */
const standInRef = (ms: ModelSheet, name: string, m: Mover) => (f: string): string => {
  const at = { row: 0, col: 0 };
  const now = renameSheetInFormula(f, ms.name, name);
  return moveFormula(now, name, at, at, m) ?? now;
};

/**
 * A stand-in's chart kept in the saved model, as Excel's file says it when nothing charted was changed there: read back from
 * what was written (a histogram has no labels, a combo chart of columns alone is a column chart), its references as `refNow`
 * has them. Null when it can't be one written here (a damaged or made-up one): its tile's chart is then known by name only.
 */
function standInChart(k: Chart | undefined, tile: Chart, refNow: (f: string) => string): Chart | null {
  if (!k || typeof k !== 'object' || k.kind !== tile.kind || !Array.isArray(k.series) || !k.series.length || k.series.length > MAX_STAND_IN_SERIES) return null;
  const ref = (t: unknown) => { if (typeof t !== 'string' || !t.startsWith('=')) return false; const got = formulaRefs(t); return got.length === 1 && !got[0].broken; };
  const fine = (x: Series) => !!x && typeof x === 'object' && ref(x.y) && (x.x === undefined || ref(x.x)) && (x.size === undefined || ref(x.size))
    && (x.fit === undefined || (!!x.fit && typeof x.fit === 'object' && excelFitKind(x.fit) !== '?'));
  if (!k.series.every(fine)) return null;
  const read = asExcelReads(k);
  return read && mapChartRefs(read, refNow);
}

/** Are these blocks of cells of a sheet? */
const soundRanges = (v: unknown): v is Range[] => Array.isArray(v) && v.length > 0 && v.every((x: Range | null) => !!x && typeof x === 'object'
  && [x.r1, x.c1, x.r2, x.c2].every((n) => Number.isInteger(n) && n >= 0) && x.r1 <= x.r2 && x.r2 < MAX_ROWS && x.c1 <= x.c2 && x.c2 < MAX_COLS);
/** Is a value none, or one of these? */
const noneOr = (v: unknown, ...of: string[]) => v === undefined || of.includes(v as string);
const noneOrText = (...all: unknown[]) => all.every((v) => v === undefined || typeof v === 'string');
/** What a font of a conditional format can hold (CT_Font, ECMA-376 part 1, 18.8.22). */
const RULE_FONT = ['name', ...[...RPR_PARTS].filter((n) => n !== 'rFont')];
const BORDER_SIDES = ['start', 'end', 'left', 'right', 'top', 'bottom', 'diagonal', 'vertical', 'horizontal'];
/** What the elements of a conditional format's look hold (CT_Fill and CT_Border, 18.8.20 and 18.8.4); the others hold nothing. */
const LOOK_HOLDS = new Map<string, readonly string[]>([
  ['fill', ['patternFill', 'gradientFill']], ['patternFill', ['fgColor', 'bgColor']], ['gradientFill', ['stop']], ['stop', ['color']],
  ['border', BORDER_SIDES], ...BORDER_SIDES.map((side) => [side, ['color']] as const),
]);
const plainObject = (v: unknown): v is object => !!v && typeof v === 'object' && !Array.isArray(v);
/** Is a piece of a file's formatting, kept as its XML, the whole elements it should be (`names`)? It goes into a saved file as it is. */
const soundXml = (v: unknown, names: readonly string[]): boolean => {
  if (v === undefined) return true;
  // (a fill's color is five deep in it, the deepest there is)
  if (typeof v !== 'string' || nestedDeeperThan(`<x>${v}</x>`, 6)) return false;
  const root = new DOMParser().parseFromString(`<x xmlns="${MAIN}">${v}</x>`, 'application/xml').documentElement;
  // (elements of a spreadsheet's look and the space between them: no text, comments, instructions, or anything of another program's)
  const holds = (el: Element, inside: readonly string[]): boolean => Array.from(el.childNodes).every((n) => (n.nodeType === 3 && !n.textContent!.trim())
    || (n.nodeType === 1 && (n as Element).namespaceURI === MAIN && inside.includes((n as Element).localName)
      && Array.from((n as Element).attributes).every((a) => !a.namespaceURI || a.namespaceURI === 'http://www.w3.org/2000/xmlns/') && holds(n as Element, LOOK_HOLDS.get((n as Element).localName) ?? [])));
  return root.namespaceURI === MAIN && root.localName === 'x' && (root.children.length === 1 || (names === RULE_FONT && root.children.length > 1)) && holds(root, names);
};

/** A data validation rule of our own part whose cells and kinds are ones there are. */
function soundValidation(x: unknown): boolean {
  const v = x as Validation | null;
  return !!v && typeof v === 'object' && soundRanges(v.ranges) && v.kind !== undefined && noneOr(v.kind, 'any', 'whole', 'decimal', 'list', 'date', 'time', 'length', 'custom')
    && noneOr(v.op, 'between', 'notBetween', 'equal', 'notEqual', 'greaterThan', 'lessThan', 'greaterThanOrEqual', 'lessThanOrEqual')
    && noneOr(v.alertStyle, 'stop', 'warning', 'information') && noneOrText(v.value1, v.value2, v.promptTitle, v.prompt, v.alertTitle, v.alert);
}

/** A conditional formatting rule of our own part whose cells are ones there are, and whose look can be written to a file. */
function soundCondFormat(x: unknown): boolean {
  const cf = x as CondFormat | null;
  if (!cf || typeof cf !== 'object' || !soundRanges(cf.ranges) || !cf.rule || typeof cf.rule !== 'object') return false;
  const r = cf.rule, number = (v: unknown) => typeof v === 'number' && Number.isFinite(v), of = (v: unknown, ...all: string[]) => all.includes(v as string);
  const test = (v: unknown) => typeof v === 'string' || number(v);
  // (a limit whose number wasn't one is saved with none)
  const limit = (v: CfValue | null | undefined) => !!v && typeof v === 'object' && of(v.type, 'min', 'max', 'num', 'percent', 'percentile', 'auto') && (v.value === undefined || v.value === null || number(v.value));
  const limitOrNone = (v: CfValue | undefined) => v === undefined || limit(v);
  switch (r.kind) {
    case 'scale': return Array.isArray(r.stops) && (r.stops.length === 2 || r.stops.length === 3) && r.stops.every((s) => !!s && typeof s === 'object' && typeof s.color === 'string' && limit(s.at));
    case 'bar': return typeof r.color === 'string' && limitOrNone(r.min) && limitOrNone(r.max);
    case 'icons': return of(r.set, 'arrows', 'lights', 'marks', 'flags', 'stars') && (r.limits === undefined || (Array.isArray(r.limits) && r.limits.length === 2 && r.limits.every(limit)));
    case 'cells': if (!of(r.op, 'gt', 'ge', 'lt', 'le', 'eq', 'ne', 'between', 'notBetween') || !test(r.value) || (r.value2 !== undefined && !test(r.value2))) return false; break;
    case 'text': if (!of(r.op, 'contains', 'notContains', 'begins', 'ends') || typeof r.text !== 'string') return false; break;
    case 'top': if (!number(r.n)) return false; break;
    case 'average': if (r.stdDev !== undefined && !number(r.stdDev)) return false; break;
    case 'formula': if (typeof r.formula !== 'string') return false; break;
    case 'duplicates': case 'blank': break;
    default: return false;
  }
  const look = r.look;
  if (!look || typeof look !== 'object' || !noneOrText(look.color, look.fill)) return false;
  if (look.fileLook !== undefined && (!plainObject(look.fileLook) || !Object.entries(look.fileLook).every(([k, v]) => soundXml(v, k === 'font' ? RULE_FONT : ['numFmt', 'alignment', 'border', 'protection'].filter((n) => n === k))))) return false;
  return look.fileFill === undefined || (plainObject(look.fileFill) && look.fileFill.xml !== undefined && soundXml(look.fileFill.xml, ['fill']) && noneOrText(look.fileFill.fill));
}

/**
 * Our own part with only what is sound of its sheets' structures and charts, each checked field by field as a pasted
 * one is (clip-check.ts): a cell whose structure isn't is read as Excel has it, a chart from its own part, and a dashboard as the sheet of charts and cells Excel shows. How many were left out.
 */
function soundModel(model: Model): { structures: number; charts: number; dashboards: number; rules: number; filters: number } {
  let structures = 0, charts = 0, dashboards = 0, rules = 0, filters = 0;
  const whole = (v: unknown) => Number.isInteger(v) && (v as number) >= 0;
  const list = (ok: (x: unknown) => boolean) => (v: unknown) => Array.isArray(v) && v.every(ok);
  const pairs = list((x) => Array.isArray(x) && whole(x[0]) && x.length === 2);
  const thing = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  // what else of a sheet is read with no check of its own: one that isn't of its kind is left out, as in a file saved without it
  const ofSheet: { [K in keyof ModelSheet]?: (v: unknown) => boolean } = {
    grid: (v) => thing(v) && list(whole)(v.cols) && list(whole)(v.rows) && (v.cross === undefined || list(whole)(v.cross)),
    held: list((x) => Array.isArray(x) && x.length === 4 && x.every((n) => typeof n === 'number')),
    beside: list((x) => Array.isArray(x) && x.length === 3 && whole(x[0]) && Array.isArray(x[1]) && Array.isArray(x[2]) && x[1].length === x[2].length && x[1].every(whole) && x[2].every((n) => typeof n === 'number')),
    filterTo: whole, chemOffCols: list(whole), chemOffRows: list(whole), autoRows: pairs, fitRows: pairs, standIn: pairs,
    // (in order and apart, so no row is gone through twice)
    leftOut: (v) => pairs(v) && (v as [number, number][]).every(([a, b], i, all) => whole(b) && a <= b && b < MAX_ROWS && (!i || a > all[i - 1][1])),
    extracts: list((x) => thing(x) && whole(x.r1) && whole(x.c1) && whole(x.r2) && whole(x.c2) && (x.r1 as number) <= (x.r2 as number) && (x.c1 as number) <= (x.c2 as number) && (x.r2 as number) < MAX_ROWS && (x.c2 as number) < MAX_COLS && (x.rows === undefined || list(whole)(x.rows))),
    cfLeftOut: Array.isArray, boxLevels: Array.isArray, validationsLeftOut: Array.isArray, validationsLeftOutAt: Array.isArray, pivotEnds: thing, pivotFormats: (x) => typeof x === 'boolean', namesOfTables: list((x) => typeof x === 'string'),
    condFormats: Array.isArray, tables: list(thing), dataTables: list(thing), pivots: list(thing),
  };
  // (a filter by a part of a structure whose drawing can't be read is kept with none, and said: it can still be cleared, which shows its rows again)
  const queries = (f: unknown) => {
    if (!thing(f) || !thing(f.conditions)) return;
    for (const t of Object.values(f.conditions)) {
      if (!thing(t) || t.kind !== 'substructure') continue;
      const sound = storedContents(t.query);
      t.query = sound ?? { atoms: [], bonds: [], captions: [], arrows: [], shapes: [] };
      if (!sound) filters++;
    }
  };
  for (const v of Array.isArray(model.customViews) ? model.customViews as unknown[] : []) if (thing(v) && Array.isArray(v.sheets)) for (const s of v.sheets) if (thing(s)) queries(s.filter);
  // (a sheet that is no sheet keeps its place, as sheets may be told by their order)
  if (model.customViews !== undefined) model.customViews = Array.isArray(model.customViews) && model.customViews.every(soundView) ? model.customViews : undefined;
  model.sheets = (Array.isArray(model.sheets) ? model.sheets : []).map((ms) => (ms && typeof ms === 'object' ? ms : { name: '', cells: [], defs: [], chemCols: [], filter: null }));
  for (const ms of model.sheets) {
    ms.cells = (Array.isArray(ms.cells) ? ms.cells : []).filter((c) => c && Number.isInteger(c.r) && Number.isInteger(c.c) && c.r >= 0 && c.c >= 0);
    if (typeof ms.name !== 'string') ms.name = '';
    ms.defs = (Array.isArray(ms.defs) ? ms.defs : []).filter((d) => thing(d) && whole(d.col) && thing(d.def) && typeof d.def.formula === 'string' && whole(d.def.firstRow));
    ms.chemCols = (Array.isArray(ms.chemCols) ? ms.chemCols : []).filter(whole);
    if (!thing(ms.filter) || !thing(ms.filter.range) || !thing(ms.filter.conditions)) ms.filter = null;
    queries(ms.filter);
    for (const k of Object.keys(ofSheet) as (keyof ModelSheet)[]) if (ms[k] !== undefined && !ofSheet[k]!(ms[k])) delete ms[k];
    // (a damaged rule is left out alone: the others may be kept nowhere else)
    delete ms.condFormatsAt;
    if (ms.condFormats) {
      const sound = ms.condFormats.filter(soundCondFormat), out = new Set<unknown>(Array.isArray(ms.cfLeftOut) ? ms.cfLeftOut : []);
      if (sound.length < ms.condFormats.length) {
        // (a damaged one that Excel has keeps its place there; one Excel never had takes none)
        let gone = 0;
        ms.condFormatsAt = ms.condFormats.flatMap((x, i) => { if (soundCondFormat(x)) return [i - gone]; if (out.has((x as CondFormat | null)?.id)) gone++; return []; });
      }
      rules += ms.condFormats.length - sound.length;
      ms.condFormats = sound;
    }
    if (ms.validationsLeftOut) {
      const sound = ms.validationsLeftOut.map(soundValidation), places = ms.validationsLeftOutAt;
      rules += sound.filter((ok) => !ok).length;
      ms.validationsLeftOut = ms.validationsLeftOut.filter((_, i) => sound[i]);
      // (Excel never had the damaged ones, so those after them are that much nearer the start)
      if (places) {
        const order = places.map((_, i) => i).sort((a, b) => places[a] - places[b]), nearer = new Map<number, number>();
        let gone = 0;
        for (const i of order) if (sound[i]) nearer.set(i, places[i] - gone); else gone++;
        ms.validationsLeftOutAt = places.flatMap((_, i) => (sound[i] ? [nearer.get(i)!] : []));
      }
    }
    if (ms.dashboard !== undefined && !soundDashboard(ms.dashboard)) { delete ms.dashboard; dashboards++; }
    if (ms.tileCharts !== undefined) ms.tileCharts = Array.isArray(ms.tileCharts) ? ms.tileCharts.filter(soundSheetChart) : [];
    for (const c of ms.cells) {
      if (c.fix !== undefined && !thing(c.fix)) delete c.fix;
      if (!c.structure) continue;
      const sound = storedContents(c.structure);
      if (sound) c.structure = sound; else { delete c.structure; structures++; }
    }
    if (ms.charts !== undefined && !Array.isArray(ms.charts)) delete ms.charts;
    if (ms.charts) {
      const sound = ms.charts.filter(soundSheetChart);
      charts += ms.charts.length - sound.length;
      ms.charts = sound;
    }
  }
  return { structures, charts, dashboards, rules, filters };
}

/**
 * The charts on a dashboard's stand-in that Excel added (not the stand-in's own, made for its tiles' charts). One of its own
 * is the frame named for its tile's chart that charts the same cells as the stand-in was given, else (renamed in Excel's
 * Selection Pane) one charting the same cells as a stand-in chart no other frame is; each stand-in chart is claimed once,
 * so a copy made in Excel is an added one, and so is one of its own set to chart other cells there. A file saved before the
 * stand-in's charts were kept goes by the names only. One whose error bars were changed in Excel is an added one too, as
 * the dashboard's own chart can't take them (they may read cells of the stand-in). `refNow`: a kept reference as Excel has it now (standInRef).
 */
function addedToStandIn(ms: ModelSheet, charts: Chart[], names: Map<Chart, string>, refNow: (f: string) => string): Chart[] {
  const tiles = ms.dashboard!.tiles.flatMap((t) => (t.kind === 'chart' ? [t.chart] : []));
  const kept: Chart[] = Array.isArray(ms.tileCharts) ? ms.tileCharts.slice(0, tiles.length) : [];
  // each tile's chart by its frame's name, with the stand-in chart it was given (null: not known)
  const left = new Map<string, Chart | null>(tiles.map((t) => [`Chart ${t.id}`, standInChart(kept.find((k) => k?.id === t.id), t, refNow)]));
  const same = (k: Chart, c: Chart) => sameChartData(k, c, excelFitKind, !ms.boxLevels?.includes(k.id)) && k.series.every((x, i) => errorsKey(x.errors) === errorsKey(c.series[i].errors));
  const ours = new Set<Chart>();
  for (const c of charts) {
    const name = names.get(c) ?? '', k = left.get(name);
    if (k === null || (k && same(k, c))) { ours.add(c); left.delete(name); }
  }
  for (const c of charts) {
    if (ours.has(c)) continue;
    const hit = [...left].find(([, k]) => !!k && same(k, c));
    if (hit) { ours.add(c); left.delete(hit[0]); }
  }
  return charts.filter((c) => !ours.has(c));
}

/**
 * A chart's print, to tell whether it was changed here: all of it but where it sits, its size and its alt text (which its part doesn't hold),
 * and how the theme's colors look in it (its part says them as the theme's).
 */
function keptChartPrint(c: Chart): string {
  const { id: _id, at: _at, w: _w, h: _h, alt: _alt, placement: _placement, file: _file, ...rest } = c;
  const themed = { ...rest, themePalette: rest.themePalette ? ['theme'] : undefined, ...(groundScheme(c) ? { background: groundScheme(c), themeGround: undefined } : {}),
    series: rest.series.map((s) => ({ ...s, themeColor: undefined, ...(s.fit ? { fit: { ...s.fit, themeColor: undefined } } : {}) })) };
  return printOf([stableText(themed)]);
}

/**
 * What a chart's reference holds now, for its part's caches: numbers, or for `text` the cells as
 * they show; null for an empty cell. `saved` gives Excel's values for formulas worked out here as
 * errors. Null when it can't be read here (more than one block of cells, another workbook's, a
 * name) or holds an error: the file's cache is the better guess.
 */
export function cacheValues(book: Workbook, home: Sheet, ref: string, text: boolean, saved: (s: Sheet, k: number) => Value | undefined, work?: CacheWork): (number | string | null)[] | null {
  // (a comma or bracket in a quoted sheet name, 'Runs (2)'!A1, is part of the name)
  if (/[,(]/.test(ref.replace(/'(?:[^']|'')*'/g, "''"))) return null;
  const got = readRef(book, `=${ref}`, home);
  if (!got) return null;
  const { sheet, range: R } = got;
  // (a whole column, down to the sheet's last row)
  // (never past the reference's own end: a long block that stops short of the bottom)
  const r2 = R.r2 - R.r1 > 100000 ? Math.min(R.r2, Math.max(R.r1, sheet.lastRow)) : R.r2;
  // (a block of more cells than a chart here reads, as a crafted file could have, is not read cell
  // by cell: $A$1:$XFD$100000 is over a billion; its cache is left as it was, and said: outside
  // review of PR #1300)
  if ((r2 - R.r1 + 1) * (R.c2 - R.c1 + 1) > MAX_LEVEL_LABELS) { if (work) work.over = true; return null; }
  const out: (number | string | null)[] = [];
  let around: CacheWork['around'];
  for (let r = R.r1; r <= r2; r++) for (let c = R.c1; c <= R.c2; c++) {
    const k = keyOf(r, c);
    const had = saved(sheet, k);
    const v = had ?? sheet.values.get(k) ?? null;
    if (isError(v)) {
      if (work) work.cells = out.length + 1;
      if (!work?.wantAround) return null;
      around ??= out;
      out.push(undefined as never);
      continue;
    }
    // (a workbook counting from 1904 holds its dates 1462 lower than they are held here, as its cells are written)
    const n = typeof v === 'number' && book.date1904 && holdsDate(sheet.styleAt(r, c)?.numFmt, v) ? v - DAYS_1900_TO_1904 : v;
    out.push(n === null ? null : !text ? (typeof n === 'number' ? n : null) : had !== undefined ? String(n) : sheet.shownText(r, c));
  }
  if (around && work) { work.around = around; work.cells = out.length; return null; }
  return out;
}

/**
 * Write a chart's part kept from an Excel file at `path` (the `n`th chart), with the parts it
 * leads to: its style and colours beside it numbered as it is (style2.xml for chart2.xml), any
 * other part under a name of its own, and its caches brought up to date.
 */
function writeKeptChart(pkg: Package, file: NonNullable<Chart['file']>, path: string, n: number, valuesOf: (ref: string, text: boolean, work?: CacheWork) => (number | string | null)[] | null, stale?: () => void): void {
  const dir = path.slice(0, path.lastIndexOf('/') + 1);
  const at = new Map<string, string>([[file.path, path]]);
  const byKey = new Map(file.parts.map((p) => [partKey(p.path), p.path]));
  // (a relationship may spell a part in another case than the part is listed by)
  const placed = (p: string) => at.get(p) ?? at.get(byKey.get(partKey(p)) ?? '');
  for (const p of file.parts) {
    if (at.has(p.path)) continue;
    const home = p.path.slice(0, p.path.lastIndexOf('/') + 1);
    const name = p.path.slice(home.length), dot = name.lastIndexOf('.');
    const base = dot < 0 ? name : name.slice(0, dot), ext = dot < 0 ? '' : name.slice(dot);
    const want = home === dir ? `${home}${splitDigits(base)[0]}${n}${ext}` : `${home}${base}_c${n}${ext}`;
    let to = want;
    for (let k = 2; pkg.has(to) || [...at.values()].some((v) => partKey(v) === partKey(to)); k++) to = want.replace(/(\.[^./]*)?$/, (e) => `_${k}${e}`);
    at.set(p.path, to);
  }
  for (const p of file.parts) {
    const text = p.path === file.path && p.xml !== undefined ? refreshChartCaches(p.xml, valuesOf, stale) : p.xml;
    pkg.add(at.get(p.path)!, text ?? fromDataUrl(p.data ?? 'data:application/octet-stream,').bytes, p.type);
  }
  for (const r of file.rels) {
    const from = placed(r.from);
    if (!from) continue;
    if (r.external) pkg.relate(from, r.type, r.target, true, r.id);
    else if (placed(r.target)) pkg.relate(from, r.type, relativeTarget(from, placed(r.target)!), false, r.id);
  }
}

/** Does every formula have the value the file saved for it (worked out here, or kept from the file)? */
function asSaved(book: Workbook, values: Map<Sheet, Map<number, FileValue>>): boolean {
  const saved = fileValues(book);
  for (const [s, list] of values) {
    for (const [k, fv] of list) {
      const now = saved(s, k) ?? s.values.get(k) ?? null;
      if (fv.error ? !(isError(now) && now.code === fv.v) : !sameWrote(isError(now) ? null : now as Wrote, fv.v)) return false;
    }
  }
  return true;
}

/** The top structure's picture over a cell: its name's cell, the relationship to its image, and whether another of its name is under it. */
interface OverCell { name: string; embed: string; twice?: true }

/** The structures' pictures of a drawing ("Structure A2"), with the cell in each one's name and the relationship to its image. */
function structureAnchors(dr: Document): { anchor: Element; name: string; embed: string }[] {
  return Array.from(dr.documentElement.children).flatMap((anchor) => {
    const m = /^Structure ([A-Z]{1,3}\d{1,7})$/.exec(anchor.getElementsByTagNameNS(XDR, 'cNvPr')[0]?.getAttribute('name') ?? '');
    if (!m || !anchor.getElementsByTagNameNS(XDR, 'pic').length) return [];
    const blip = anchor.getElementsByTagNameNS(DML, 'blip')[0];
    return [{ anchor, name: m[1], embed: (blip && rAttr(blip, 'embed')) ?? '' }];
  });
}

/** The cell each structure's picture (named "Structure A2" by the cell it was saved over) is over now. */
export function structurePictures(dr: Document, colPx: (c: number) => number, rowPx: (r: number) => number, over?: Map<number, OverCell>): Map<string, { r: number; c: number }> {
  const out = new Map<string, { r: number; c: number }>();
  const cells = cellFinder(colPx, rowPx);
  for (const { anchor, name, embed } of structureAnchors(dr)) {
    // (a picture Excel gave a fixed place, an absoluteAnchor, is over the cell at that place)
    const from = kid(anchor, 'from');
    const a = from ? anchorPos(from) : anchor.localName === 'absoluteAnchor' ? anchorPlace(anchor, colPx, rowPx, cells)?.from : undefined;
    if (!a) continue;
    out.set(name, { r: a.row, c: a.col });
    const k = keyOf(a.row, a.col);
    over?.set(k, { name, embed, ...(over.get(k)?.name === name ? { twice: true as const } : {}) });
  }
  return out;
}

/** A drawing anchor's corner: its cell (held within Excel's last row and column, as a damaged file
 * can say any number) and the offsets into it in pixels. */
function anchorPos(el: Element | null): { col: number; colOff: number; row: number; rowOff: number } {
  const cell = (name: string, n: number) => Math.min(n - 1, Math.max(0, Math.trunc(Number(kid(el, name)?.textContent ?? 0)) || 0));
  // (no cell is larger than MAX_LINE_PX here)
  const off = (name: string) => Math.max(-MAX_LINE_PX, Math.min(MAX_LINE_PX, emuPx(kid(el, name)?.textContent) || 0));
  return { col: cell('col', MAX_COLS), colOff: off('colOff'), row: cell('row', MAX_ROWS), rowOff: off('rowOff') };
}

/** The last column a drawing's objects reach (-1 for none), its columns as wide as `colPx` says. */
function lastDrawnCol(dr: Document, colPx: (c: number) => number): number {
  const cells = cellFinder(colPx, () => DEFAULT_ROW_H);
  let last = -1;
  for (const anchor of Array.from(dr.documentElement.children)) {
    const from = kid(anchor, 'from'), to = kid(anchor, 'to'), a = from ? anchorPos(from) : null;
    if (a) last = Math.max(last, a.col);
    if (to) { last = Math.max(last, anchorPos(to).col); continue; }
    const x = a ? cells.place(a).x : emuPx(kid(anchor, 'pos')?.getAttribute('x'));
    const end = x + emuPx(kid(anchor, 'ext')?.getAttribute('cx'));
    if (Number.isFinite(end) && end > 0) last = Math.max(last, cells.cell(end, 0).col);
  }
  return last;
}

/** Where a drawing's anchor puts its object: the top-left corner in cells and the size in pixels. */
function anchorPlace(anchor: Element, colPx: (c: number) => number, rowPx: (r: number) => number, cells = cellFinder(colPx, rowPx)): ReadAnchor | null {
  const ext = kid(anchor, 'ext');
  const extSize = ext ? { w: emuPx(ext.getAttribute('cx')), h: emuPx(ext.getAttribute('cy')) } : null;
  if (anchor.localName === 'absoluteAnchor') {
    const p = kid(anchor, 'pos');
    if (!p || !extSize) return null;
    // a place on the sheet in pixels, as a cell and an offset into it
    // (inside the sheet, wherever a damaged file says it is)
    const at = cells.cell(emuPx(p.getAttribute('x')), emuPx(p.getAttribute('y')));
    return { from: { col: at.col, colOff: at.dx, row: at.row, rowOff: at.dy }, ...extSize, placement: 'absolute' };
  }
  const from = kid(anchor, 'from');
  if (!from) return null;
  const a = anchorPos(from);
  let w: number, h: number;
  const to = kid(anchor, 'to');
  if (anchor.localName === 'twoCellAnchor' && to) {
    const b = anchorPos(to);
    const p = cells.place(a), q = cells.place(b);
    // (one that ends before it begins is as big as its offsets say)
    w = b.col < a.col ? b.colOff - a.colOff : q.x - p.x;
    h = b.row < a.row ? b.rowOff - a.rowOff : q.y - p.y;
  } else if (extSize) ({ w, h } = extSize);
  else return null;
  const editAs = anchor.getAttribute('editAs');
  const placement = anchor.localName === 'oneCellAnchor' ? 'oneCell' : editAs === 'oneCell' || editAs === 'absolute' ? editAs : 'twoCell';
  return { from: a, w, h, placement };
}

/**
 * An anchor's place with its width and height exchanged about its center (the box of an object quarterTurned).
 * `before`: how far the object's turned box starts before the sheet's left and top edges (0 or less), as its own place
 * says. An anchor can't, so one against that edge is moved back by it (objectAnchorXml); one elsewhere is as it stands.
 */
function turnedPlace(p: ReadAnchor, colPx: (c: number) => number, rowPx: (r: number) => number, before: { left: number; top: number }): ReadAnchor {
  // (against the edge: nothing but hidden rows or columns before it)
  const atEdge = (i: number, off: number, size: (i: number) => number) => {
    let px = off;
    // bounded: stops at the first row or column that shows
    while (px < 0.5 && i > 0) px += size(--i);
    return px < 0.5;
  };
  const dx = before.left && atEdge(p.from.col, p.from.colOff, colPx) ? before.left : 0;
  const dy = before.top && atEdge(p.from.row, p.from.rowOff, rowPx) ? before.top : 0;
  // (off the sheet's top or left edge, which the turned box can be though its anchor is not: before the first cell)
  const move = (i: number, off: number, by: number, size: (i: number) => number, count: number) => {
    off += by;
    // bounded: a row or column each step, back to the sheet's first
    while (off < 0 && i > 0) off += size(--i);
    // bounded: a row or column each step, on to the sheet's last
    while (i < count - 1 && off >= size(i)) off -= size(i++);
    return { i, off };
  };
  const c = move(p.from.col, p.from.colOff, dx + (p.w - p.h) / 2, colPx, MAX_COLS), r = move(p.from.row, p.from.rowOff, dy + (p.h - p.w) / 2, rowPx, MAX_ROWS);
  return { ...p, from: { col: c.i, colOff: c.off, row: r.i, rowOff: r.off }, w: p.h, h: p.w };
}

/** A cell as a message names it. */
const cellOn = (s: Sheet, k: number): string => `${quoteSheet(s.name)}!${cellName(rowOf(k), colOf(k))}`;

/** The first of a list for a message (five, or `most`), and how many more there are (of `all`, where not each is listed). */
const firstOf = (list: readonly string[], all = list.length, most = 5): string => { const n = Math.min(most, list.length); return `${list.slice(0, n).join(', ')}${all > n ? ` and ${all - n} more` : ''}`; };


const sameRange = (a: Range, b: Range) => a.r1 === b.r1 && a.c1 === b.c1 && a.c2 === b.c2;

const OP_BACK: Record<string, CompareOp> = { lessThan: '<', lessThanOrEqual: '<=', greaterThan: '>', greaterThanOrEqual: '>=', equal: '=', notEqual: '<>' };

/**
 * A sheet's links as blocks of cells with the same link: runs along each row, joined with the
 * same run in the rows below. In row and column order.
 */
function linkBlocks(s: Sheet): (Range & { link: string })[] {
  const keys = [...s.cells].filter(([, c]) => c.link).map(([k]) => k).sort((a, b) => rowOf(a) - rowOf(b) || colOf(a) - colOf(b));
  const out: (Range & { link: string })[] = [];
  // the blocks still open at the row above, by their columns and link
  let open = new Map<string, Range & { link: string }>();
  let row = -1;
  let next = new Map<string, Range & { link: string }>();
  const runs: { r: number; c1: number; c2: number; link: string }[] = [];
  for (const k of keys) {
    const r = rowOf(k), c = colOf(k), link = s.cells.get(k)!.link!;
    const last = runs[runs.length - 1];
    if (last && last.r === r && last.c2 === c - 1 && last.link === link) last.c2 = c;
    else runs.push({ r, c1: c, c2: c, link });
  }
  for (const run of runs) {
    if (run.r !== row) { open = run.r === row + 1 ? next : new Map(); next = new Map(); row = run.r; }
    const id = `${run.c1}:${run.c2}:${run.link}`;
    const B = open.get(id);
    if (B) { B.r2 = run.r; next.set(id, B); } else {
      const nb = { r1: run.r, c1: run.c1, r2: run.r, c2: run.c2, link: run.link };
      out.push(nb);
      next.set(id, nb);
    }
  }
  return out;
}

/**
 * A filter's text with Excel's ~ escapes taken off (~* ~? ~~ are the characters themselves), or
 * null when it holds a wildcard (a * or ? on its own).
 */
function unescapeWildcards(t: string): string | null {
  let out = '';
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (ch === '~' && i + 1 < t.length && '*?~'.includes(t[i + 1])) { out += t[++i]; continue; }
    if (ch === '*' || ch === '?') return null;
    out += ch;
  }
  return out;
}

/** Mark the hidden rows of a filter's list as the filter's (setRowHidden), but for a folded group's: for one with a condition that can't be asked about a row. */
function markFiltered(s: Sheet, R: Range): void {
  // (the folded groups' rows, one stretch after another: a sheet can have thousands of both)
  const folds: { from: number; to: number }[] = [];
  for (const g of foldedSpans(s, 'row').sort((a, b) => a.from - b.from)) { const l = folds[folds.length - 1]; if (l && g.from <= l.to + 1) l.to = Math.max(l.to, g.to); else folds.push({ from: g.from, to: g.to }); }
  let k = 0;
  for (const r of [...s.hiddenRows.keys()].sort((a, b) => a - b)) {
    while (k < folds.length && folds[k].to < r) k++; // bounded: by the folded groups
    if (r > R.r1 && r <= R.r2 && !(k < folds.length && folds[k].from <= r)) s.setRowHidden(r, true, 'filter');
  }
}

/** Mark a filter's hidden rows as its own: those outside the folded groups, and in the groups those that fail a condition (the others are the group's, and so are those whose value waits for the chemistry engine). */
function filterMarks(s: Sheet, f: Filter): void {
  markFiltered(s, f.range);
  if (!foldedSpans(s, 'row').some((g) => g.from <= f.range.r2 && g.to >= f.range.r1)) return;
  const conds = Object.entries(f.conditions), waits = (r: number, c: number) => { const v = s.value(r, c); return isError(v) && v.code === '#BUSY!'; };
  for (const [r, by] of [...s.hiddenRows]) if (by !== 'filter' && r > f.range.r1 && r <= f.range.r2 && conds.some(([c, cond]) => !waits(r, Number(c)) && s.passes(r, Number(c), cond) === false)) s.setRowHidden(r, true, 'filter');
}

/** Our filter over the rows Excel's has now, where they aren't those it was given (ModelSheet.filterTo): some were added at its end there, or taken off. */
function overRows(ours: Filter, excel: Range, ms: ModelSheet, m: Mover): Filter {
  // (a file saved before that was kept says nothing of them: ours as it is)
  return ms.filterTo === undefined || (m.row(ms.filterTo) ?? ms.filterTo) === excel.r2 ? ours : { ...ours, range: excel };
}

/** Rows under a filter's header row hidden now. */
function hidesRows(s: Sheet, f: Filter): boolean {
  for (const r of s.hiddenRows.keys()) if (r > f.range.r1 && r <= f.range.r2) return true;
  return false;
}

/**
 * Was our filter, one Excel was given with no conditions (a substructure, in a file saved before
 * SUBSTRUCTURE_FILTER_MARK), cleared in Excel? Excel's copy then says the same as the one it was
 * given, but the rows ours hid are shown again.
 */
function clearedInExcel(s: Sheet, ms: ModelSheet, ours: Filter, excel: Filter, marked?: ReadonlySet<number>): boolean {
  return !!ms.filterHid && Object.keys(excel.conditions).length === 0 && !marked?.size && Object.keys(ours.conditions).length > 0 && !hidesRows(s, ours);
}

/**
 * Does our own copy of a filter say what Excel's does, as Excel would read ours? Only then is ours
 * taken (it holds what Excel can't: a substructure, a test Excel's part can't say); a filter
 * changed in Excel is Excel's.
 */
export function filterAsExcel(ours: Filter, excel: Filter, marked?: ReadonlySet<number>, unmarked = false): boolean {
  if (!sameRange(ours.range, excel.range)) return false;
  // (`unmarked`: a file saved before substructure conditions had their mark, which gave Excel no
  // column for them: one Excel's copy has no column for says the same, as then; one cleared in Excel
  // is told by the rows it hid being shown, clearedInExcel)
  const unwritten = (c: string, cond: Condition | null) => unmarked && cond?.kind === 'substructure' && !marked?.has(Number(c)) && !(c in excel.conditions);
  const asRead = (f: Filter, own: boolean): string => {
    const out: string[] = [];
    // (a substructure column is written with its mark, SUBSTRUCTURE_FILTER_MARK, which reads as no
    // condition but as a column Excel was given and still has)
    const entries: [string, Condition | null][] = Object.entries(f.conditions);
    if (!own) for (const c of marked ?? []) entries.push([String(c), null]);
    for (const [c, cond] of entries.sort(([a], [b]) => Number(a) - Number(b))) {
      if (own && unwritten(c, cond)) continue;
      if (own ? cond?.kind === 'substructure' : cond === null) { out.push(`${c}:mark`); continue; }
      let back: Condition | null = cond;
      if (own && cond) {
        const x = filterColumnXml(Number(c) - f.range.c1, cond);
        const el = x ? new DOMParser().parseFromString(`<f xmlns="${MAIN}">${x}</f>`, 'application/xml').documentElement.firstElementChild : null;
        back = el ? readFilterColumn(el) : null;
      }
      // (a list of items in any order: Excel may write them in its own)
      if (back && 'allowed' in back && Array.isArray(back.allowed)) back = { ...back, allowed: [...back.allowed].sort() } as Condition;
      if (back) out.push(`${c}:${JSON.stringify(back)}`);
    }
    return out.join('|');
  };
  return asRead(ours, true) === asRead(excel, false);
}

/** Is a filter column the mark a substructure filter is given to Excel as (SUBSTRUCTURE_FILTER_MARK)? */
function substructureMark(fc: Element): boolean {
  const list = kids(kid(fc, 'customFilters'), 'customFilter');
  return list.length === 1 && list[0].getAttribute('operator') === OPS['<>'] && list[0].getAttribute('val') === SUBSTRUCTURE_FILTER_MARK;
}

/**
 * Excel's filter where our copy of it isn't taken as a whole (another column's filter changed in
 * Excel, say): with our substructure test back on each column Excel still has its mark on.
 */
function withSubstructures(excel: Filter, ours: Filter | null | undefined, marked: ReadonlySet<number> | undefined): Filter {
  if (!ours || !marked?.size) return excel;
  const conditions = { ...excel.conditions };
  for (const c of marked) {
    const cond = ours.conditions[c];
    if (cond?.kind === 'substructure' && inRange(excel.range, excel.range.r1, c)) conditions[c] = cond;
  }
  return { ...excel, conditions };
}

/**
 * A filter column as a condition (null for kinds not read yet: top 10, colours, dates, and for the
 * mark a substructure filter is given to Excel as, substructureMark).
 */
function readFilterColumn(fc: Element): Condition | null {
  if (substructureMark(fc)) return null;
  const filters = kid(fc, 'filters');
  if (filters) {
    const allowed = kids(filters, 'filter').map((f) => f.getAttribute('val') ?? '');
    if (isOn(filters.getAttribute('blank'))) allowed.push('');
    return kids(filters, 'dateGroupItem').length ? null : { kind: 'values', allowed };
  }
  const custom = kid(fc, 'customFilters');
  if (custom) {
    const list = kids(custom, 'customFilter');
    const one = (el: Element): { op: CompareOp; value: number | string; contains?: string } => {
      const op = OP_BACK[el.getAttribute('operator') ?? 'equal'] ?? '=';
      const raw = el.getAttribute('val') ?? '';
      // (not one whose last * is escaped, *foo~*: text that ends with foo*)
      const m = /^\*([\s\S]*)\*$/.exec(raw), marks = m ? m[1].length - trimEndChars(m[1], '~').length : 0;
      const plain = m && op === '=' && marks % 2 === 0 ? unescapeWildcards(m[1]) : null;
      if (plain !== null) return { op, value: raw, contains: plain };
      // (only spaces are not the number 0)
      if (op === '<>' && raw === NOT_BLANK) return { op, value: '' };
      const n = Number(raw);
      return { op, value: raw.trim() !== '' && Number.isFinite(n) ? n : raw };
    };
    if (!list.length) return null;
    const a = one(list[0]);
    if (list.length === 1 && a.contains !== undefined) return { kind: 'contains', text: a.contains };
    if (list.length === 1) return { kind: 'compare', op: a.op, value: a.value };
    const b = one(list[1]);
    return { kind: 'compare', op: a.op, value: a.value, join: isOn(custom.getAttribute('and')) ? 'and' : 'or', op2: b.op, value2: b.value };
  }
  return null;
}

/**
 * A cell's value as its cell in the file holds it: a date (by its number format) counted from 1904 in a workbook
 * counting from there, which holds them 1462 lower than they are held here; an error the file format has no code
 * for, such as #SPILL! or #FIELD!, as #VALUE!; text no longer than a cell takes. The marks that find a cell again
 * when the file is opened (readsKey, rowKey, heldCells) are made from it, as they are compared with the file's values.
 */
export function filedValue(v: Value, numFmt?: string, date1904 = false): Wrote {
  if (typeof v === 'number') return date1904 && holdsDate(numFmt, v) ? v - DAYS_1900_TO_1904 : v;
  if (typeof v === 'string') return excelCellText(v);
  const code = wroteOf(v);
  return isError(v) && !FILE_ERRORS.includes(code as string) ? '#VALUE!' : code;
}

/** For tests and the cell panel: the value a cell was saved with. */
export function wroteOf(v: Value): Wrote {
  if (v === null || typeof v !== 'object') return v;
  return (v as CellError).code;
}


/**
 * A PivotTable's report as kept from a file it was saved in here: the cells Excel's location and
 * the report laid out here both cover (Excel may have made it smaller; a location bigger than what
 * was laid out takes in no cells beside it). Either alone where the other is not known, or where the
 * two share no cell (the report as laid out here).
 */
export function sharedReport(excel: Range | undefined, mine: Range | undefined): Range | undefined {
  if (!excel || !mine) return excel ?? mine;
  if (!rangesOverlap(excel, mine)) return mine;
  return { r1: Math.max(excel.r1, mine.r1), c1: Math.max(excel.c1, mine.c1), r2: Math.min(excel.r2, mine.r2), c2: Math.min(excel.c2, mine.c2) };
}
