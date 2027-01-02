// Old Excel workbooks (.xls, Excel 97 to 2003): the BIFF8 records of the "Workbook" stream in
// an OLE compound file, as Microsoft publishes them in [MS-XLS]. Cells, their values and
// formulas, number formats, bold and italic, alignment, merged cells, column widths and row
// heights are read; charts, pictures, macros and the rest are not. Excel 5 and 95 files (BIFF5)
// open with their values only. Files are only read: saving writes .xlsx.

import { cfbStreams } from './cfb';
import { Workbook, mergesApart, MERGES_OVER, CellStyle, type ExcelStyles, type Sheet } from '../sheet/workbook';
import { colName, fixSheetNames, quoteSheets, keyOf, Range, MAX_COLS, MAX_ROWS } from '../sheet/refs';
import { FUNCTION_NAMES } from '../sheet/evaluate';
import { normalizeFormula } from '../sheet/formula';
import type { DefinedName } from '../sheet/names';
import { BUILTIN_FORMATS, MONEY_FORMATS, keepMoney, pxFromWidth, textInput } from './xlsx';
import { pushAll } from './min-max';
import { datesNote, keepFileValues, type FileValue } from './xlsx-cached';
import { BlankBlocks } from './xlsx-blocks';
import { DAYS_1900_TO_1904, holdsDate } from '../sheet/numfmt';
import { nameProblem } from '../sheet/names';
import { linkOfRecord } from './xls-links';

export { isXls } from './sheet-sniff';

interface Rec { id: number; data: Uint8Array; /** where CONTINUE records were joined on (for the shared strings) */ breaks: number[] }

const R = {
  BOF: 0x0809, EOF: 0x000a, CONTINUE: 0x003c, FILEPASS: 0x002f, CODEPAGE: 0x0042, DATEMODE: 0x0022,
  BOUNDSHEET: 0x0085, SUPBOOK: 0x01ae, SST: 0x00fc, FORMAT: 0x041e, FORMAT_OLD: 0x001e, FONT: 0x0031, XF: 0x00e0, NAME: 0x0018, EXTERNSHEET: 0x0017,
  LABELSST: 0x00fd, LABEL: 0x0204, RSTRING: 0x00d6, NUMBER: 0x0203, RK: 0x027e, MULRK: 0x00bd, BOOLERR: 0x0205,
  BLANK: 0x0201, MULBLANK: 0x00be,
  FORMULA: 0x0006, STRING: 0x0207, SHRFMLA: 0x04bc, ARRAY: 0x0221, MERGECELLS: 0x00e5, COLINFO: 0x007d, ROW: 0x0208,
  NOTE: 0x001c, FILTERMODE: 0x009b, AUTOFILTERINFO: 0x009d, DEFAULTROWHEIGHT: 0x0225, HLINK: 0x01b8,
} as const;

/** The parts of a stream read so far for its sheets. Each sheet has its own, so only a damaged file has several name the same. */
interface SharedParts {
  /** 1 for each byte of the records read (not of those skipped). */
  read: Uint8Array;
  /** How many more sheets of the workbook may read a part that another has read, and how many more bytes all its sheets may read. */
  sheets: number;
  bytes: number;
  /** The sheets left empty or cut short past that. */
  cut: number;
  /** Where each sheet starts, and whether the list calls it a worksheet: one that lacks its EOF ends where the next begins. */
  starts: Map<number, boolean>;
  /** What goesOnAfter found, by where the chart begins. */
  goesOn: Map<number, boolean>;
  /** How many more bytes it may go through, for all the sheets together. */
  ahead: number;
}

/**
 * Whether the records of a sheet go on after the chart that begins at `at`, and any others right after it: then they are in
 * the sheet, whatever the list of sheets says, and no sheets of their own. A listed worksheet, the end of the file or empty
 * bytes there end the sheet before.
 */
function goesOnAfter(b: Uint8Array, at: number, parts: SharedParts): boolean {
  const passed: number[] = [];
  let depth = 0, on = false;
  // bounded: each step passes a record's 4-byte head or more, and takes it from `ahead`
  for (; at + 4 <= b.length && parts.ahead > 0; at += 4 + u16(b, at + 2)) {
    parts.ahead -= 4 + u16(b, at + 2);
    const id = u16(b, at);
    if (id === R.BOF) {
      if (at + 8 <= b.length && u16(b, at + 6) === WORKSHEET && (depth === 0 || parts.starts.get(at))) break;
      if (depth === 0) {
        // (found out before, for the sheet or chart before this one)
        const known = parts.goesOn.get(at);
        if (known !== undefined) { on = known; break; }
        passed.push(at);
      }
      depth++;
    } else if (id === R.EOF && depth > 0) depth--;
    else if (depth === 0) { on = id !== 0; break; }
  }
  for (const p of passed) parts.goesOn.set(p, on);
  return on;
}

/**
 * The records from `at` to the end of their substream (its EOF), CONTINUE records joined to the one
 * before. A substream nested in it (an embedded chart's BOF ... EOF inside a worksheet) is skipped
 * whole, so its records are not taken for the sheet's and reading goes on after it. `parts`: what the calls it is
 * given to have read, and how much more of the same they may read; reading stops when none is left.
 */
function records(b: Uint8Array, at: number, parts?: SharedParts): Rec[] {
  const out: Rec[] = [];
  // how deep in nested substreams (0: the one asked for), and whether the last record was skipped
  let depth = 0, skipped = false, started = false;
  // the CONTINUE parts of the last record, joined once when the next record starts (not once per part)
  let pieces: Uint8Array[] = [];
  let piecesLength = 0;
  const join = () => {
    const last = out[out.length - 1];
    if (!last || pieces.length < 2) { pieces = []; piecesLength = 0; return; }
    let n = 0;
    for (const p of pieces) n += p.length;
    const joined = new Uint8Array(n);
    let k = 0;
    for (const p of pieces) { joined.set(p, k); k += p.length; }
    last.data = joined;
    pieces = [];
    piecesLength = 0;
  };
  let again = false;
  const from = at;
  while (at + 4 <= b.length) {
    const id = b[at] | (b[at + 1] << 8), len = b[at + 2] | (b[at + 3] << 8);
    // (only where a sheet of that kind does begin: a damaged list can name a place in the middle of a good sheet, or a chart in it)
    if (at !== from && id === R.BOF && parts?.starts.has(at)) {
      const sheet = at + 8 <= b.length && u16(b, at + 6) === WORKSHEET;
      if (parts.starts.get(at) === sheet && (sheet || (depth === 0 && !goesOnAfter(b, at, parts)))) break;
    }
    const data = b.subarray(at + 4, Math.min(b.length, at + 4 + len));
    if (parts) {
      if (parts.bytes <= 0) { parts.cut++; break; }
      parts.bytes -= 4 + data.length;
    }
    const start = at;
    at += 4 + len;
    if (id === R.BOF) { if (started) depth++; started = true; }
    if (depth > 0 || (skipped && id === R.CONTINUE)) {
      if (id === R.EOF) depth--;
      skipped = true;
      continue;
    }
    skipped = false;
    // (only the records kept count as read: a sheet or chart that lacks its EOF runs on through the sheets after it, all skipped)
    if (parts) {
      if (!again && parts.read[start]) { again = true; if (parts.sheets-- <= 0) { parts.cut++; break; } }
      parts.read.fill(1, start, start + 4 + data.length);
    }
    const last = out[out.length - 1];
    if (id === R.CONTINUE && last) {
      // (the bytes so far kept as they come, not summed again each time: coordinators #780)
      last.breaks.push(piecesLength);
      pieces.push(data);
      piecesLength += data.length;
      continue;
    }
    join();
    out.push({ id, data, breaks: [] });
    pieces = [data];
    piecesLength = data.length;
    if (id === R.EOF) break;
  }
  join();
  return out;
}

const u16 = (d: Uint8Array, at: number) => d[at] | (d[at + 1] << 8);
const i16 = (d: Uint8Array, at: number) => (u16(d, at) << 16) >> 16;
const u32 = (d: Uint8Array, at: number) => (d[at] | (d[at + 1] << 8) | (d[at + 2] << 16) | (d[at + 3] << 24)) >>> 0;
const f64 = (d: Uint8Array, at: number) => new DataView(d.buffer, d.byteOffset + at, 8).getFloat64(0, true);

/** An RK number: a whole number or the top of a double, maybe divided by 100. */
function rk(v: number): number {
  const n = v & 2 ? (v >> 2) : (() => {
    const dv = new DataView(new ArrayBuffer(8));
    dv.setUint32(4, v & 0xfffffffc, true);
    return dv.getFloat64(0, true);
  })();
  return v & 1 ? n / 100 : n;
}

/** Reads strings out of a record, carrying on across the places CONTINUE records were joined. */
class StringReader {
  /** The first break past `at` (reading only goes forward, so it is found from the last one). */
  private bi = 0;
  /** CONTINUE flags bytes consumed while reading characters. */
  skipped = 0;
  constructor(private d: Uint8Array, public at: number, private breaks: number[] = []) {}

  /** Point bi at the first break past `at`: found by halving when reading went back or starts fresh,
   *  so a formula's many strings never rescan every break from the first. */
  private seek(): void {
    if (this.bi === 0 || this.breaks[this.bi - 1] > this.at) {
      let lo = 0, hi = this.breaks.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (this.breaks[m] <= this.at) lo = m + 1; else hi = m; }
      this.bi = lo;
    }
    while (this.bi < this.breaks.length && this.breaks[this.bi] <= this.at) this.bi++;
  }

  /** `cch` characters, 16-bit when `wide`; a CONTINUE part starts again with its own flags byte. */
  chars(cch: number, wide: boolean): string {
    let s = '';
    // characters that start right where a CONTINUE record does: it starts with its own flags byte
    // ([MS-XLS] 2.4.58 Continue, 2.5.293 XLUnicodeRichExtendedString)
    if (cch > 0) {
      this.seek();
      if (this.bi > 0 && this.breaks[this.bi - 1] === this.at && this.at < this.d.length) { wide = (this.d[this.at++] & 1) === 1; this.skipped++; }
    }
    while (cch > 0) {
      this.seek();
      const next = this.breaks[this.bi] ?? this.d.length;
      const fit = Math.min(cch, Math.floor((next - this.at) / (wide ? 2 : 1)));
      if (fit > 0) {
        const part = this.d.subarray(this.at, this.at + fit * (wide ? 2 : 1));
        s += wide ? String.fromCharCode(...u16s(part)) : latin1(part);
        this.at += part.length;
        cch -= fit;
      }
      if (cch > 0) {
        // (a 16-bit character cut in two by a CONTINUE record, which Excel doesn't write: its stray
        // half is skipped, so the next part's flags byte is read as flags and not as the half)
        if (this.at < next) { this.at = next; cch--; }
        if (this.at >= this.d.length) break;
        wide = (this.d[this.at++] & 1) === 1;
        this.skipped++;
      }
    }
    return s;
  }

  /** An XLUnicodeRichExtendedString (the shared strings, BIFF8). */
  rich(): string {
    const cch = u16(this.d, this.at), flags = this.d[this.at + 2];
    this.at += 3;
    let runs = 0, ext = 0;
    if (flags & 8) { runs = u16(this.d, this.at); this.at += 2; }
    if (flags & 4) { ext = u32(this.d, this.at); this.at += 4; }
    const s = this.chars(cch, (flags & 1) === 1);
    this.at += runs * 4 + ext;
    return s;
  }
}

/** A BIFF8 compressed run: each byte is the low byte of a UTF-16 code unit, the high byte 0 ([MS-XLS]
 *  2.5.296 XLUnicodeString, fHighByte), so 0x80 to 0x9F are U+0080 to U+009F, not windows-1252's punctuation. */
function latin1(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return s;
}

function u16s(b: Uint8Array): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < b.length; i += 2) out.push(b[i] | (b[i + 1] << 8));
  return out;
}

const WIN1252 = new TextDecoder('windows-1252');

/**
 * The decoder for the 8-bit text of an Excel 5 or 95 workbook, from its CODEPAGE record ([MS-XLS]
 * 2.4.52): the Windows code page the text was written in (1251 Cyrillic, 932 Japanese ...). One this
 * program doesn't know, or the browser can't decode, reads as windows-1252, as before.
 */
export function decoderForCodePage(cp: number): TextDecoder {
  // (1200, UTF-16, is not one for 8-bit text: it reads as windows-1252, as an unknown one does)
  const named: Record<number, string> = {
    932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 874: 'windows-874', 866: 'ibm866',
    10000: 'macintosh', 32768: 'macintosh', 10007: 'x-mac-cyrillic', 20866: 'koi8-r', 21866: 'koi8-u', 65001: 'utf-8',
  };
  const label = named[cp] ?? (cp >= 1250 && cp <= 1258 ? `windows-${cp}` : 'windows-1252');
  try {
    return new TextDecoder(label);
  } catch {
    return WIN1252;
  }
}

/** A string with a 16-bit length (cell text, BIFF8): XLUnicodeString. */
function xlString(d: Uint8Array, at: number, biff8: boolean, ansi: TextDecoder = WIN1252, breaks: number[] = []): string {
  const cch = u16(d, at);
  if (!biff8) return ansi.decode(d.subarray(at + 2, at + 2 + cch));
  // (across CONTINUE records, each starting with its own flags byte, as the shared strings are read)
  return new StringReader(d, at + 3, breaks).chars(cch, (d[at + 2] & 1) === 1);
}

/** A string with an 8-bit length (sheet names, formats in BIFF5): ShortXLUnicodeString. */
function shortString(d: Uint8Array, at: number, biff8: boolean, ansi: TextDecoder = WIN1252, breaks: number[] = []): string {
  const cch = d[at];
  if (!biff8) return ansi.decode(d.subarray(at + 1, at + 1 + cch));
  return new StringReader(d, at + 2, breaks).chars(cch, (d[at + 1] & 1) === 1);
}

const ERRORS: Record<number, string> = { 0x00: '#NULL!', 0x07: '#DIV/0!', 0x0f: '#VALUE!', 0x17: '#REF!', 0x1d: '#NAME?', 0x24: '#NUM!', 0x2a: '#N/A' };

// Excel's built-in functions by number ([MS-XLS] 2.5.198.17), with how many arguments the ones
// that always take the same number have (a fixed-argument call doesn't say).
const FTAB_TEXT = '0:COUNT 1:IF 2:ISNA/1 3:ISERROR/1 4:SUM 5:AVERAGE 6:MIN 7:MAX 8:ROW 9:COLUMN 10:NA/0 11:NPV 12:STDEV 13:DOLLAR 14:FIXED 15:SIN/1 16:COS/1 17:TAN/1 18:ATAN/1 19:PI/0 20:SQRT/1 21:EXP/1 22:LN/1 23:LOG10/1 24:ABS/1 25:INT/1 26:SIGN/1 27:ROUND/2 28:LOOKUP 29:INDEX 30:REPT/2 31:MID/3 32:LEN/1 33:VALUE/1 34:TRUE/0 35:FALSE/0 36:AND 37:OR 38:NOT/1 39:MOD/2 40:DCOUNT/3 41:DSUM/3 42:DAVERAGE/3 43:DMIN/3 44:DMAX/3 45:DSTDEV/3 46:VAR 47:DVAR/3 48:TEXT/2 49:LINEST 50:TREND 51:LOGEST 52:GROWTH 56:PV 57:FV 58:NPER 59:PMT 60:RATE 61:MIRR/3 62:IRR 63:RAND/0 64:MATCH 65:DATE/3 66:TIME/3 67:DAY/1 68:MONTH/1 69:YEAR/1 70:WEEKDAY 71:HOUR/1 72:MINUTE/1 73:SECOND/1 74:NOW/0 75:AREAS/1 76:ROWS/1 77:COLUMNS/1 78:OFFSET 82:SEARCH 83:TRANSPOSE/1 86:TYPE/1 97:ATAN2/2 98:ASIN/1 99:ACOS/1 100:CHOOSE 101:HLOOKUP 102:VLOOKUP 105:ISREF/1 109:LOG 111:CHAR/1 112:LOWER/1 113:UPPER/1 114:PROPER/1 115:LEFT 116:RIGHT 117:EXACT/2 118:TRIM/1 119:REPLACE/4 120:SUBSTITUTE 121:CODE/1 124:FIND 125:CELL 126:ISERR/1 127:ISTEXT/1 128:ISNUMBER/1 129:ISBLANK/1 130:T/1 131:N/1 140:DATEVALUE/1 141:TIMEVALUE/1 142:SLN/3 143:SYD/4 144:DDB 148:INDIRECT 162:CLEAN/1 163:MDETERM/1 164:MINVERSE/1 165:MMULT/2 167:IPMT 168:PPMT 169:COUNTA 183:PRODUCT 184:FACT/1 189:DPRODUCT/3 190:ISNONTEXT/1 193:STDEVP 194:VARP 195:DSTDEVP/3 196:DVARP/3 197:TRUNC 198:ISLOGICAL/1 199:DCOUNTA/3 204:USDOLLAR 205:FINDB 206:SEARCHB 207:REPLACEB/4 208:LEFTB 209:RIGHTB 210:MIDB/3 211:LENB/1 212:ROUNDUP/2 213:ROUNDDOWN/2 214:ASC/1 215:DBCS/1 216:RANK 219:ADDRESS 220:DAYS360 221:TODAY/0 222:VDB 227:MEDIAN 228:SUMPRODUCT 229:SINH/1 230:COSH/1 231:TANH/1 232:ASINH/1 233:ACOSH/1 234:ATANH/1 235:DGET/3 244:INFO/1 247:DB 252:FREQUENCY/2 261:ERROR.TYPE/1 269:AVEDEV 270:BETADIST 271:GAMMALN/1 272:BETAINV 273:BINOMDIST/4 274:CHIDIST/2 275:CHIINV/2 276:COMBIN/2 277:CONFIDENCE/3 278:CRITBINOM/3 279:EVEN/1 280:EXPONDIST/3 281:FDIST/3 282:FINV/3 283:FISHER/1 284:FISHERINV/1 285:FLOOR/2 286:GAMMADIST/4 287:GAMMAINV/3 288:CEILING/2 289:HYPGEOMDIST/4 290:LOGNORMDIST/3 291:LOGINV/3 292:NEGBINOMDIST/3 293:NORMDIST/4 294:NORMSDIST/1 295:NORMINV/3 296:NORMSINV/1 297:STANDARDIZE/3 298:ODD/1 299:PERMUT/2 300:POISSON/3 301:TDIST/3 302:WEIBULL/4 303:SUMXMY2/2 304:SUMX2MY2/2 305:SUMX2PY2/2 306:CHITEST/2 307:CORREL/2 308:COVAR/2 309:FORECAST/3 310:FTEST/2 311:INTERCEPT/2 312:PEARSON/2 313:RSQ/2 314:STEYX/2 315:SLOPE/2 316:TTEST/4 317:PROB 318:DEVSQ 319:GEOMEAN 320:HARMEAN 321:SUMSQ 322:KURT 323:SKEW 324:ZTEST 325:LARGE/2 326:SMALL/2 327:QUARTILE/2 328:PERCENTILE/2 329:PERCENTRANK 330:MODE 331:TRIMMEAN/2 332:TINV/2 336:CONCATENATE 337:POWER/2 342:RADIANS/1 343:DEGREES/1 344:SUBTOTAL 345:SUMIF 346:COUNTIF/2 347:COUNTBLANK/1 350:ISPMT/4 351:DATEDIF/3 352:DATESTRING/1 353:NUMBERSTRING/2 354:ROMAN 358:GETPIVOTDATA 359:HYPERLINK 360:PHONETIC/1 361:AVERAGEA 362:MAXA 363:MINA 364:STDEVPA 365:VARPA 366:STDEVA 367:VARA';
const FTAB = new Map<number, { name: string; args: number }>(FTAB_TEXT.split(' ').map((e) => {
  const [n, rest] = e.split(':');
  const [name, args] = rest.split('/');
  return [Number(n), { name, args: args === undefined ? -1 : Number(args) }];
}));

/** What a formula's references need from the workbook. */
interface FormulaWorld {
  sheetNames: string[];
  /** EXTERNSHEET's entries: the first and last sheet of each (-1 for another workbook). */
  xti: { first: number; last: number }[];
  names: string[];
  /** The sheet each name belongs to (undefined: the whole workbook), and the one whose formula is being read. */
  scopes?: (number | undefined)[];
  here?: number;
  /** The sheets that have a name of their own, by the name in small letters (filled in when first asked for). */
  ownNames?: Map<string, Set<number>>;
  /** Functions newer than the format, by the number of the name that stands for each (_xlfn.STDEV.S). */
  newer?: ReadonlyMap<number, string>;
  /** Filled in with the numbers of the names a formula uses, when given. */
  used?: Set<number>;
}

/**
 * A name of the whole workbook as a formula says it. On a sheet with a name of its own spelled the same,
 * the name by itself would be that sheet's: it is said with another sheet that has none, which Excel and
 * Chemweave read as the workbook's.
 */
function workbookName(world: FormulaWorld, name: string): string {
  const low = name.toLowerCase();
  // (looked up once for each name: a workbook can have 65,536 of them, and as many formulas using them)
  let own = world.ownNames;
  if (!own) {
    const map = own = world.ownNames = new Map<string, Set<number>>();
    world.scopes?.forEach((s, i) => {
      const n = world.names[i]?.toLowerCase();
      if (s === undefined || !n) return;
      const on = map.get(n);
      if (on) on.add(s); else map.set(n, new Set([s]));
    });
  }
  const on = own.get(low);
  // (in a name's own formula too, which any sheet can use)
  if (!on || (world.here !== undefined && !on.has(world.here))) return name;
  const free = world.sheetNames.findIndex((_, i) => !on.has(i));
  // (every sheet has its own: none can be said for the workbook's, so the file's value is shown)
  if (free < 0) throw new Unreadable('name');
  return `${quoteSheets(world.sheetNames[free], world.sheetNames[free])}!${name}`;
}

/** The message of an Unreadable thrown for a formula's length, which depends on the cell it is written out for. */
const TOO_LONG = 'too long';

/** Starts the name of a newer function on the stack until it is called: no part of a formula can hold it. */
const NEWER = '\uffff\u0001\uffff';
const KNOWN = new Set(FUNCTION_NAMES);
/** The function a name stands for that Excel gives functions newer than the format (_xlfn.STDEV.S), if it is worked out here. */
function newerFunction(name: string): string | undefined {
  const fn = /^_xlfn\.(?:_xlws\.)?([A-Z][A-Z0-9.]*)$/i.exec(name)?.[1].toUpperCase();
  return fn && KNOWN.has(fn) ? fn : undefined;
}

/** Thrown for a formula that can't be read. (Not an Error: noting where each was thrown takes far longer than the reading, and a file can hold thousands.) */
class Unreadable {
  constructor(readonly message: string) {}
}
/** A name's formula with a relative reference (Sheet1!A1 with no $) so far from the cell using it that which way it goes can't be told. */
class RelativeName extends Unreadable {}

/**
 * A formula's parsed tokens (Rgce, BIFF8) as text without its =, for the cell at row, col
 * (shared formulas' relative references are counted from it; null for a defined name's formula, which has no cell of its own:
 * its relative references are written as cell A1 reads them, as names keep them, and RelativeName is thrown for one that can't be). Throws Unreadable for parts
 * this program doesn't read (array constants, data tables, add-in functions).
 */
export function formulaText(d: Uint8Array, at: number, end: number, row: number | null, col: number, world: FormulaWorld, breaks: number[] = []): string {
  const st: string[] = [];
  const pop = () => { const v = st.pop(); if (v === undefined) throw new Unreadable('stack'); return v; };
  const ref = (rw: number, cl: number, rel: boolean) => {
    const rowRel = (cl & 0x8000) !== 0, colRel = (cl & 0x4000) !== 0;
    let r = rw, c = cl & 0x3fff;
    if (row === null) {
      // (a name's: offsets from the cell using it, round the edges of a sheet of 65,536 rows and 256 columns. Here they go round
      // this program's larger one, so one more than halfway between forward and back can't be told, and the name is left out)
      if (rowRel) { if (rw >= 0x8000 && rw < 0xc000) throw new RelativeName('far rows'); r = rw < 0x8000 ? rw : rw - 65536 + MAX_ROWS; }
      if (colRel) { const by = c & 0xff; if (by >= 0x80 && by < 0xc0) throw new RelativeName('far columns'); c = by < 0x80 ? by : by - 256 + MAX_COLS; }
      return `${colRel ? '' : '$'}${colName(c)}${rowRel ? '' : '$'}${r + 1}`;
    }
    if (rel) {
      // shared formulas: relative parts are offsets from the cell (rows 16-bit, columns 8-bit)
      if (rowRel) r = (row! + ((rw << 16) >> 16) + 65536) % 65536;
      if (colRel) c = (col + ((c & 0xff) << 24 >> 24) + 256) % 256;
    }
    return `${colRel ? '' : '$'}${colName(c)}${rowRel ? '' : '$'}${r + 1}`;
  };
  // (every column of the sheet is whole rows, 5:5, and every row whole columns, A:A, as Excel shows them: written out, they would stop at IV
  // and 65,536 here)
  const area = (r1: number, r2: number, c1: number, c2: number, rel: boolean) => {
    const a = ref(r1, c1, rel), b = ref(r2, c2, rel), p = /^(\$?[A-Z]+)(\$?\d+):(\$?[A-Z]+)(\$?\d+)$/.exec(`${a}:${b}`);
    const bare = (t: string) => t.replace('$', '');
    // (a name's block with one end that moves with the cell using it is not whole rows or columns: $A1:IV1 is not, from another column)
    const alike = (x: string, y: string) => row !== null || x.startsWith('$') === y.startsWith('$');
    // (only from row 1: 65536:65536 is that one row)
    const last = (t: string) => (p && alike(p[2], p[4]) && bare(p[2]) === '1' ? t.replace('65536', String(MAX_ROWS)) : t);
    if (p && alike(p[1], p[3]) && bare(p[1]) === 'A' && bare(p[3]) === colName(XLS_COLS - 1)) return `${p[2]}:${last(p[4])}`;
    if (p && alike(p[2], p[4]) && bare(p[2]) === '1' && bare(p[4]) === '65536') return `${p[1]}:${p[3]}`;
    return `${a}:${b}`;
  };
  const sheetPrefix = (ixti: number) => {
    const x = world.xti[ixti];
    if (!x || x.first < 0 || x.last < 0 || x.first >= world.sheetNames.length) throw new Unreadable('external sheet');
    const a = world.sheetNames[x.first], b = world.sheetNames[Math.min(x.last, world.sheetNames.length - 1)];
    return `${quoteSheets(a, b)}!`;
  };
  const BIN: Record<number, string> = { 0x03: '+', 0x04: '-', 0x05: '*', 0x06: '/', 0x07: '^', 0x08: '&', 0x09: '<', 0x0a: '<=', 0x0b: '=', 0x0c: '>=', 0x0d: '>', 0x0e: '<>', 0x0f: ' ', 0x10: ',', 0x11: ':' };
  const call = (name: string, n: number) => {
    // (TRUE() and FALSE(), functions 34 and 35, are the plain values here)
    if (n === 0 && (name === 'TRUE' || name === 'FALSE')) { st.push(name); return; }
    if (st.length < n) throw new Unreadable('stack');
    // (added up, not joined: a join would write a long argument out again for each call around it)
    let args = '';
    st.splice(st.length - n, n).forEach((a, i) => { args += i ? ',' + a : a; });
    st.push(name + '(' + args + ')');
  };
  // (a record cut short is unreadable, so its cached value is used, never part of the formula)
  if (end > d.length) throw new Unreadable('formula cut short');
  let i = at;
  while (i < end) {
    if (st.length && st[st.length - 1].length > MAX_FORMULA_LENGTH) throw new Unreadable(TOO_LONG);
    const p = d[i++];
    const base = p >= 0x20 ? (p & 0x1f) | 0x20 : p;
    if (BIN[base]) { const b = pop(), a = pop(); st.push(a + BIN[base] + b); continue; }
    switch (base) {
      case 0x12: st.push('+' + pop()); break;
      case 0x13: st.push('-' + pop()); break;
      case 0x14: st.push(pop() + '%'); break;
      case 0x15: st.push(`(${pop()})`); break;
      case 0x16: st.push(''); break;
      case 0x17: {
        const cch = d[i], wide = (d[i + 1] & 1) === 1;
        const r = new StringReader(d, i + 2, breaks);
        st.push(`"${r.chars(cch, wide).replace(/"/g, '""')}"`);
        // (CONTINUE flags bytes inside PtgStr sit in the joined bytes past cce)
        if (r.skipped) end += r.skipped;
        if (end > d.length || r.at > end) throw new Unreadable('formula string past its end');
        i = r.at;
        break;
      }
      case 0x19: {
        const flags = d[i];
        if (flags & 0x04) i += 3 + (u16(d, i + 1) + 1) * 2; // a CHOOSE's jump table
        else i += 3;
        if (flags & 0x10) st.push(`SUM(${pop()})`);
        break;
      }
      case 0x1c: st.push(ERRORS[d[i]] ?? '#N/A'); i++; break;
      case 0x1d: st.push(d[i] ? 'TRUE' : 'FALSE'); i++; break;
      case 0x1e: st.push(String(u16(d, i))); i += 2; break;
      case 0x1f: if (i + 8 > end) throw new Unreadable('number'); st.push(String(f64(d, i))); i += 8; break;
      case 0x21: {
        const f = FTAB.get(u16(d, i));
        i += 2;
        if (!f || f.args < 0) throw new Unreadable('function');
        call(f.name, f.args);
        break;
      }
      case 0x22: {
        const n = d[i] & 0x7f, code = u16(d, i + 1), tab = code & 0x7fff;
        i += 3;
        // (fCeFunc: a command of the old macro language by its own numbers, not a function: [MS-XLS] 2.5.198.63)
        if (code & 0x8000) throw new Unreadable('function');
        // (a function by name: the first of its arguments is the name)
        if (code === 255) {
          const [fn] = n > 0 && st.length >= n ? st.splice(st.length - n, 1) : [''];
          if (!fn.startsWith(NEWER)) throw new Unreadable('function');
          call(fn.slice(NEWER.length), n - 1);
          break;
        }
        const f = FTAB.get(tab);
        if (!f) throw new Unreadable('function');
        call(f.name, n);
        break;
      }
      case 0x23: {
        const fn = world.newer?.get(u16(d, i) - 1);
        if (fn) { st.push(NEWER + fn); i += 4; break; }
        const at = u16(d, i) - 1, name = world.names[at], home = world.scopes?.[at];
        world.used?.add(at);
        if (!name) throw new Unreadable('name');
        // (another sheet's own name, said with its sheet: by itself it would be this sheet's or the workbook's)
        st.push(home === undefined ? workbookName(world, name) : home === world.here ? name : `${quoteSheets(world.sheetNames[home], world.sheetNames[home])}!${name}`);
        i += 4;
        break;
      }
      case 0x24: st.push(ref(u16(d, i), u16(d, i + 2), false)); i += 4; break;
      case 0x25: st.push(area(u16(d, i), u16(d, i + 2), u16(d, i + 4), u16(d, i + 6), false)); i += 8; break;
      case 0x26: case 0x27: case 0x28: i += 6; break;
      case 0x29: i += 2; break;
      case 0x2a: st.push('#REF!'); i += 4; break;
      case 0x2b: st.push('#REF!'); i += 8; break;
      case 0x2c: st.push(ref(u16(d, i), u16(d, i + 2), true)); i += 4; break;
      case 0x2d: st.push(area(u16(d, i), u16(d, i + 2), u16(d, i + 4), u16(d, i + 6), true)); i += 8; break;
      case 0x3a: st.push(sheetPrefix(u16(d, i)) + ref(u16(d, i + 2), u16(d, i + 4), false)); i += 6; break;
      case 0x3b: st.push(sheetPrefix(u16(d, i)) + area(u16(d, i + 2), u16(d, i + 4), u16(d, i + 6), u16(d, i + 8), false)); i += 10; break;
      case 0x3c: st.push('#REF!'); i += 6; break;
      case 0x3d: st.push('#REF!'); i += 10; break;
      default: throw new Unreadable(`token ${p.toString(16)}`);
    }
    // (a token whose operands run past the formula's cce, as only a damaged file has, is unreadable:
    // the bytes after it are the record's other fields, never part of the formula)
    if (i > end) throw new Unreadable('token past the formula');
  }
  if (st.length !== 1 || st[0].includes(NEWER)) throw new Unreadable('stack');
  if (st[0].length > MAX_FORMULA_LENGTH) throw new Unreadable(TOO_LONG);
  return st[0];
}

/**
 * Take the names that can't be read (another workbook's cells, a part this program doesn't know, no formula at all, or relative references
 * that can't be told), and those that use them, out of `world` ('': a formula that uses one is unreadable, and shows the value last calculated,
 * not a name that isn't there). Gives how many it was relative references for.
 */
function blankUnreadNames(recs: { name: string; builtin: boolean; itab: number; d: Uint8Array; at: number; cce: number; breaks: number[] }[], world: FormulaWorld, tabs: (number | undefined)[]): number {
  let relative = 0;
  const uses = new Map<number, number[]>();
  const gone: { i: number; far: boolean }[] = [];
  // (one world for them all, so that the names of each sheet are looked through once)
  const mine: FormulaWorld = { ...world };
  recs.forEach((n, i) => {
    // (itab counts every BOUNDSHEET from 1; a name on a chart or macro sheet is left out)
    if (n.builtin || /^_xl(?:fn|pm)\./i.test(n.name) || !n.cce || n.at >= n.d.length || (n.itab && tabs[n.itab - 1] === undefined)) { gone.push({ i, far: false }); return; }
    const used = mine.used = new Set<number>();
    try { formulaText(n.d, n.at, n.at + n.cce, null, 0, mine, n.breaks); } catch (e) {
      gone.push({ i, far: e instanceof RelativeName });
    }
    for (const u of used) { const l = uses.get(u); if (l) l.push(i); else uses.set(u, [i]); }
  });
  while (gone.length) {
    const { i, far } = gone.pop()!;
    if (!world.names[i]) continue;
    world.names[i] = '';
    if (far) relative++;
    for (const u of uses.get(i) ?? []) gone.push({ i: u, far });
  }
  return relative;
}

/**
 * The most formatted empty cells (BLANK and MULBLANK records) kept one by one from a workbook, and the most separate
 * runs of them; the rest keep no format. A large block of one format counts as one, however many cells it has (BlankBlocks).
 */
export const MAX_BLANK_CELLS = 1_000_000;

/** The built-in name of an AutoFilter's range ([MS-XLS] 2.4.150, Lbl). */
const FILTER_DATABASE = 0x0d;

/** The most entries EXTERNSHEET's list can have: a formula names one by a 16-bit number (ixti in [MS-XLS]'s PtgRef3d). */
const MAX_XTI = 65_536;

/** The most worksheets opened from a workbook. */
export const MAX_XLS_SHEETS = 5_000;

/**
 * The most sheets read from a part of the file that another sheet was read from (only in a damaged file). A small part
 * named by thousands of sheets could otherwise hold a formula over all of them, worked out once for each.
 */
const MAX_SHARED_SHEETS = 8;

/** The kind of sheet a BOF record begins: a worksheet's ([MS-XLS] 2.4.21). */
const WORKSHEET = 0x0010;

/** An .xls sheet ends at column IV (Excel 97 to 2003: 65,536 rows by 256 columns). */
const XLS_COLS = 256;

/**
 * Long formulas are made into text up to this much in a workbook, and this much more for each byte of the file, in
 * characters made, and a quarter of the bytes read, past the first FORMULA_FREE of each cell: a shared formula or a
 * name is in the file once, however many cells it is written out for. A cell past it shows its saved value.
 */
const MAX_FORMULA_TEXT = 20_000_000;
const FORMULA_TEXT_PER_BYTE = 96;
const FORMULA_FREE = 256;

/** The message of an Unreadable thrown because there is no more room. */
const NO_ROOM = 'no more room';

/** The longest formula made into text, in characters (Excel takes 8,192). */
const MAX_FORMULA_LENGTH = 32_768;

/** The most shared formulas looked through for one cell (a file Excel wrote has one for each place a cell names). */
const MAX_SHARED_AT = 16;

/** Open an old Excel workbook. */
export function readXls(bytes: Uint8Array): { book: Workbook; warnings: string[] } {
  let streams: Map<string, Uint8Array>;
  try {
    streams = cfbStreams(bytes);
  } catch {
    throw new Error('This is not an Excel workbook (or it is damaged).');
  }
  const stream = streams.get('Workbook') ?? streams.get('Book');
  if (!stream) throw new Error('This file has no Excel workbook in it.');
  const globals = records(stream, 0);
  const bof = globals[0];
  if (!bof || bof.id !== R.BOF) throw new Error('This Excel file is too old to read (before Excel 5). Save it as .xlsx in Excel first.');
  const biff8 = u16(bof.data, 0) === 0x0600;
  const warnings: string[] = [];
  let overMerges = 0;

  let date1904 = false;
  let ansi = WIN1252, linkText = WIN1252;
  const sst: string[] = [];
  const formats = new Map<number, string>(Object.entries({ ...BUILTIN_FORMATS, ...MONEY_FORMATS }).map(([k, v]) => [Number(k), v]));
  // (the number formats the cell looks use: a code written out for a format of no use here says nothing of them)
  const used = new Set(globals.filter((g) => g.id === R.XF && g.data.length >= 4).map((g) => u16(g.data, 2)));
  const said = new Set<number | string>(), excelStyles: ExcelStyles = {};
  const fonts: { bold: boolean; italic: boolean; underline: boolean }[] = [];
  const xfs: (CellStyle | undefined)[] = [];
  const sheets: { name: string; at: number; hidden: boolean }[] = [];
  // each BOUNDSHEET's worksheet (by its place among the worksheets), undefined for a chart or macro
  // sheet: EXTERNSHEET's sheet numbers and a NAME's itab count every BOUNDSHEET ([MS-XLS] 2.4.105, 2.4.150)
  const tabs: (number | undefined)[] = [];
  // each SUPBOOK: true for this workbook's own (cch 0x0401, [MS-XLS] 2.4.271)
  const supbooks: boolean[] = [];
  const xtiRaw: { book: number; first: number; last: number }[] = [];
  const nameRecs: { name: string; builtin: boolean; itab: number; d: Uint8Array; at: number; cce: number; breaks: number[] }[] = [];
  let otherSheets = 0, sheetsPast = 0;
  const starts = new Map<number, boolean>();
  for (const rec of globals) {
    const d = rec.data;
    switch (rec.id) {
      case R.FILEPASS: throw new Error('This workbook is protected with a password. Open it in Excel, take the password off, and save it again.');
      case R.DATEMODE: date1904 = u16(d, 0) === 1; break;
      // (BIFF8 keeps its 8-bit text as Latin-1 whatever the code page says, [MS-XLS] 2.5.293)
      // (a link's file name in its short form is in the code page all the same, [MS-OSHARED] 2.3.7.8)
      case R.CODEPAGE: if (d.length >= 2) { linkText = decoderForCodePage(u16(d, 0)); if (!biff8) ansi = linkText; } break;
      case R.SST: {
        if (!biff8) break;
        const n = u32(d, 4);
        const r = new StringReader(d, 8, rec.breaks);
        // budget: each text takes 3 bytes or more of the record
        for (let k = 0; k < n && r.at < d.length; k++) sst.push(r.rich());
        break;
      }
      case R.FORMAT: case R.FORMAT_OLD: {
        const id = u16(d, 0), code = biff8 ? xlString(d, 2, true, WIN1252, rec.breaks) : shortString(d, 2, false, ansi);
        said.add(id);
        // a code the file writes out is its own, whatever number it has, so it is saved as written
        // rather than as a built-in number, whose currency or date is the reader's own (readStyles
        // keeps an .xlsx file's the same way)
        // (a cell on a built-in number of the same code follows it, since a style holds the code
        // alone: the written-out one is what this program shows, so it is the one to keep)
        if (used.has(id)) said.add(code);
        if (used.has(id) && !(id in BUILTIN_FORMATS) && Object.values(BUILTIN_FORMATS).includes(code)) (excelStyles.numFmts ??= []).push(code);
        formats.set(id, code);
        break;
      }
      case R.FONT:
        fonts.push({ bold: u16(d, 6) >= 700, italic: (u16(d, 2) & 2) !== 0, underline: d[10] > 0 });
        break;
      case R.XF: {
        // the font numbers skip 4 ([MS-XLS] 2.5.129)
        const fi = u16(d, 0);
        const font = fonts[fi >= 4 ? fi - 1 : fi];
        const fmt = formats.get(u16(d, 2)) ?? 'General';
        const al = d[6] & 7, wrap = (d[6] & 8) !== 0, va = (d[6] >> 4) & 7;
        const st: CellStyle = {};
        if (fmt !== 'General') st.numFmt = fmt;
        keepMoney(excelStyles, u16(d, 2), said);
        if (font?.bold) st.bold = true;
        if (font?.italic) st.italic = true;
        if (font?.underline) st.underline = true;
        if (al === 1) st.align = 'left'; else if (al === 2) st.align = 'center'; else if (al === 3) st.align = 'right';
        if (wrap) st.wrap = true;
        if (va === 0) st.valign = 'top'; else if (va === 1) st.valign = 'middle';
        xfs.push(Object.keys(st).length ? st : undefined);
        break;
      }
      case R.BOUNDSHEET: {
        const type = d[5];
        starts.set(u32(d, 0), type === 0);
        if (type !== 0) { otherSheets++; tabs.push(undefined); break; }
        if (sheets.length >= MAX_XLS_SHEETS) { sheetsPast++; tabs.push(undefined); break; }
        tabs.push(sheets.length);
        sheets.push({ at: u32(d, 0), hidden: (d[4] & 3) !== 0, name: biff8 ? shortString(d, 6, true, WIN1252, rec.breaks) : shortString(d, 6, false, ansi) });
        break;
      }
      case R.SUPBOOK:
        supbooks.push(d.length >= 4 && u16(d, 2) === 0x0401);
        break;
      case R.EXTERNSHEET:
        if (!biff8) break;
        // (as many 6-byte entries as the record holds, whatever number of them it says)
        for (let k = 0, n = Math.min(u16(d, 0), Math.floor((d.length - 2) / 6), MAX_XTI - xtiRaw.length); k < n; k++) {
          const book = u16(d, 2 + 6 * k), first = i16(d, 4 + 6 * k), last = i16(d, 6 + 6 * k);
          xtiRaw.push({ book, first, last });
        }
        // (one that ends before the entries it says it has: those are sheets not known, and the next record's keep their numbers)
        for (let k = Math.max(0, Math.floor((d.length - 2) / 6)), n = Math.min(u16(d, 0), k + MAX_XTI - xtiRaw.length); k < n; k++) xtiRaw.push({ book: 0, first: -1, last: -1 }); // bounded: MAX_XTI
        break;
      case R.NAME: {
        if (!biff8) break;
        const flags = u16(d, 0), cch = d[3], cce = u16(d, 4), itab = u16(d, 8);
        const r = new StringReader(d, 15, rec.breaks);
        const builtin = (flags & 0x20) !== 0;
        const name = builtin ? `_builtin${d[15]}` : r.chars(cch, (d[14] & 1) === 1);
        nameRecs.push({ name, builtin, itab, d, at: r.at, cce, breaks: rec.breaks });
        break;
      }
    }
  }
  if (!sheets.length) throw new Error('This workbook has no sheets.');

  // sheet names as this program takes them (and unique)
  const names = fixSheetNames(sheets.map((s) => s.name));
  // a reference into another workbook, or to a chart or macro sheet, is one this program can't read (-1)
  const xti = xtiRaw.map(({ book, first, last }) => {
    const own = supbooks.length ? supbooks[book] === true : true;
    const a = own && first >= 0 ? tabs[first] : undefined, b = own && last >= 0 ? tabs[last] : undefined;
    return a === undefined || b === undefined ? { first: -1, last: -1 } : { first: a, last: b };
  });
  const newer = new Map(nameRecs.flatMap((n, i) => { const fn = n.builtin ? undefined : newerFunction(n.name); return fn ? [[i, fn] as const] : []; }));
  // names that are cells in a sheet of today's size (RUN1, TAX2024), which had no such column when the file was made: with a _ before them, as Excel gives them
  const taken = new Set(nameRecs.map((n) => n.name.toLowerCase())), renamed: { all: number[]; says: string }[] = [];
  // (one of two sheets, or of a sheet and the workbook, has one new name too: which of them a formula means stays as it was)
  const given = new Map<string, { to: string; all: number[] }>();
  const usable = nameRecs.map((n, i) => {
    if (n.builtin || newer.has(i) || !nameProblem(n.name) || nameProblem(`_${n.name}`)) return n.name;
    const had = given.get(n.name.toLowerCase());
    if (had) { had.all.push(i); return had.to; }
    let to = `_${n.name}`;
    while (taken.has(to.toLowerCase())) to = `_${to}`; // bounded: by the file's names
    taken.add(to.toLowerCase());
    const all = [i];
    given.set(n.name.toLowerCase(), { to, all });
    renamed.push({ all, says: `${n.name} is now ${to}` });
    return to;
  });
  const world: FormulaWorld = { sheetNames: names, xti, names: usable, scopes: nameRecs.map((n) => (n.itab ? tabs[n.itab - 1] : undefined)), newer };
  const relativeNames = biff8 ? blankUnreadNames(nameRecs, world, tabs) : 0;
  const book = new Workbook(names);
  // another program's text is shown as it wrote it (Q1 stays Q1, not Q₁)
  book.autoChem = false;
  book.date1904 = date1904;
  if (excelStyles.moneyFmts || excelStyles.numFmts) book.excelStyles = excelStyles;
  let unreadFormulas = 0;
  // rows of no record hidden by their sheet's setting that are still kept one by one
  let unlistedLeft = MAX_ROWS;
  // formatted empty cells (BLANK and MULBLANK) read, and those left out past the limit
  const blankRoom = { pieces: MAX_BLANK_CELLS, cells: MAX_BLANK_CELLS };
  let blanksLeft = 0;
  // (as many linked cells as an .xlsx file's: 250,000 in a sheet and a million in the workbook)
  let linksLeft = 1_000_000, linksCut = false, linksPast = false;
  let formulaRoom = MAX_FORMULA_TEXT + FORMULA_TEXT_PER_BYTE * stream.length, longLeft = 0, longCells = 0, longNames = 0;
  /** Comments, which aren't read, and the sheets whose filter (not read either) hides rows. */
  let comments = 0;
  const filteredSheets: string[] = [], filterOnly: string[] = [];
  /** A formula's text, while there is room for it. */
  const formulaOf = (d: Uint8Array, at: number, end: number, r: number | null, c: number, breaks: number[]): string => {
    // (with no room left, the ones that would take none are still made)
    const full = formulaRoom <= 0;
    if (full && (end - at) / 4 > FORMULA_FREE) { longLeft++; throw new Unreadable(NO_ROOM); }
    let length = 0;
    try {
      const text = '=' + formulaText(d, at, end, r, c, world, breaks);
      length = text.length;
      if (full && end - at > FORMULA_FREE / 8 && (end - at) / 4 + length > FORMULA_FREE) { longLeft++; throw new Unreadable(NO_ROOM); }
      return normalizeFormula(text);
    } catch (e) {
      // (one given up for its length was made up to the limit)
      if (e instanceof Unreadable && e.message === TOO_LONG) length = MAX_FORMULA_LENGTH;
      throw e;
    } finally {
      formulaRoom -= Math.max(0, (end - at) / 4 + length - FORMULA_FREE);
    }
  };
  const parts: SharedParts = { read: new Uint8Array(stream.length), sheets: MAX_SHARED_SHEETS, bytes: 4 * stream.length, cut: 0, starts, goesOn: new Map(), ahead: 4 * stream.length };
  /** The shared strings as cells take them, each made once, however many cells have it. */
  const sstInput: (string | undefined)[] = [];
  const fileVals = new Map<Sheet, Map<number, FileValue>>();
  /** The cells holding dates in a workbook counting from 1904: their numbers here are not the file's. */
  const dates1904 = new Map<Sheet, Set<number>>();
  const defined: DefinedName[] = [], definedAt = new Set<number>();
  book.build(() => {
    sheets.forEach((sh, si) => {
      world.here = si;
      const s = book.sheets[si];
      const recs = records(stream, sh.at, parts);
      const merges: Range[] = [];
      const links = new Map<string, { R: Range; link: string }>();
      let filtering = false, active = false;
      const listed = new Set<number>();
      // (Excel's column records don't overlap: a damaged file's are read only so far)
      let colBudget = 4 * XLS_COLS;
      const shared: { r1: number; r2: number; c1: number; c2: number; d: Uint8Array; at: number; end: number; breaks: number[]; home: string; unreadable?: boolean; long?: boolean }[] = [];
      /** The cell of the last FORMULA record: the one a SHRFMLA record goes with. */
      let lastFormula = '';
      // formulas made from a shared or array formula are read once the sheet's records are all in
      const pending: { r: number; c: number; xf: number; anchor: [number, number]; cached: string | undefined; fv: FileValue | undefined }[] = [];
      // the same, by cell, for the STRING record that follows a formula
      const pendingAt = new Map<string, (typeof pending)[number]>();
      // a formula this program gives an error for (a function it lacks, or a cell or name that reads one) keeps its
      // text, and the value Excel last calculated is shown by it, as for an .xlsx file (keepFileValues keeps it only
      // where the formula is an error here)
      const keepValue = (r: number, c: number, _input: string, fv: FileValue | undefined) => {
        // (nor for a column past XFD: its number would name a cell of the next row)
        if (!fv || c >= MAX_COLS) return;
        let list = fileVals.get(s);
        if (!list) fileVals.set(s, (list = new Map()));
        list.set(keyOf(r, c), fv);
      };
      const put = (r: number, c: number, xf: number, input: string | undefined) => {
        const style = xfs[xf];
        // (a column past XFD is from a damaged file: Excel's sheets end there)
        if (c >= MAX_COLS || (input === undefined && !style)) return;
        s.setCell(r, c, { input: input || undefined, style });
        if (date1904 && input && Number.isFinite(Number(input)) && holdsDate(style?.numFmt, Number(input))) { const on = dates1904.get(s); if (on) on.add(keyOf(r, c)); else dates1904.set(s, new Set([keyOf(r, c)])); }
        listed.add(r);
      };
      const blanks = new BlankBlocks(blankRoom);
      const blank = (r: number, c: number, xf: number) => {
        if (c >= MAX_COLS || !xfs[xf]) return;
        blanks.add(r, c, xfs[xf]!);
      };
      // dates counted from 1904 (the old Mac default) are held here counting from 1900, and saved as they were
      const num = (v: number, xf = -1) => (Number.isFinite(v) ? String(date1904 && xf >= 0 && holdsDate(xfs[xf]?.numFmt, v + DAYS_1900_TO_1904) ? v + DAYS_1900_TO_1904 : v) : undefined);
      let stringFor: { r: number; c: number; xf: number } | null = null;
      for (const rec of recs) {
        const d = rec.data;
        const r = u16(d, 0), c = u16(d, 2), xf = u16(d, 4);
        switch (rec.id) {
          case R.LABELSST: if (d.length >= 10) { const i = u32(d, 6); put(r, c, xf, i < sst.length ? (sstInput[i] ??= textInput(sst[i])) : ''); } break;
          case R.LABEL: case R.RSTRING: {
            if (d.length < (biff8 ? 9 : 8)) break;
            const text = xlString(d, 6, biff8, ansi, rec.breaks);
            // (nor one that ends before the first of its characters)
            if (text || !u16(d, 6)) put(r, c, xf, textInput(text));
            break;
          }
          // (a record too short for its value is from a damaged file: skipped, not read from the bytes after it)
          case R.NUMBER: if (d.length >= 14) put(r, c, xf, num(f64(d, 6), xf)); break;
          case R.RK: if (d.length >= 10) put(r, c, xf, num(rk(u32(d, 6)), xf)); break;
          case R.MULRK: {
            if (d.length < 6) break;
            // as many 6-byte entries as the record holds, ending at the last column it names
            const last = u16(d, d.length - 2), n = Math.floor((d.length - 6) / 6);
            for (let k = 0; k < n && c + k <= last; k++) put(r, c + k, u16(d, 4 + 6 * k), num(rk(u32(d, 6 + 6 * k)), u16(d, 4 + 6 * k)));
            break;
          }
          // a formatted empty cell: its style only
          // (gathered into blocks, and up to MAX_BLANK_CELLS outside them in the workbook: 2 bytes of a MULBLANK
          // record make a cell, so a small damaged file could otherwise fill the memory with empty ones)
          case R.BLANK: if (d.length >= 6) blank(r, c, xf); break;
          case R.MULBLANK: {
            if (d.length < 6) break;
            const last = u16(d, d.length - 2), n = Math.floor((d.length - 6) / 2);
            for (let k = 0; k < n && c + k <= last; k++) blank(r, c + k, u16(d, 4 + 2 * k));
            break;
          }
          case R.BOOLERR: if (d.length >= 8) put(r, c, xf, d[7] ? ERRORS[d[6]] ?? '#N/A' : d[6] ? 'TRUE' : 'FALSE'); break;
          case R.FORMULA: {
            if (d.length < 22) break;
            lastFormula = `${r},${c}`;
            // the value it last worked out: a number, or (marked by FFFF at the top) text, TRUE/FALSE or an error
            let cached: string | undefined;
            const isNum = u16(d, 12) !== 0xffff;
            if (isNum) cached = num(f64(d, 6), xf);
            else if (d[6] === 1) cached = d[8] ? 'TRUE' : 'FALSE';
            else if (d[6] === 2) cached = ERRORS[d[8]] ?? '#N/A';
            else if (d[6] === 3) cached = '';
            const cce = u16(d, biff8 ? 20 : 20);
            const at = 22;
            // the same value as the file has it, for a formula this program can't work out (kept, with the formula)
            let fv: FileValue | undefined;
            if (isNum) { const n = Number(cached); if (Number.isFinite(n)) fv = { v: n }; }
            else if (d[6] === 1) fv = { v: d[8] !== 0 };
            else if (d[6] === 2) fv = { v: ERRORS[d[8]] ?? '#N/A', error: true };
            else fv = { v: '' }; // (text: filled in by the STRING record that follows; an empty string for 3)
            // (not for a column past XFD: its number would name a cell of the next row)
            if (!isNum && d[6] === 0 && c < MAX_COLS) stringFor = { r, c, xf };
            if (!biff8) { put(r, c, xf, cached); unreadFormulas++; break; }
            if (d[at] === 0x01 && cce === 5) {
              const p = { r, c, xf, anchor: [u16(d, at + 1), u16(d, at + 3)] as [number, number], cached, fv };
              pending.push(p);
              pendingAt.set(`${r},${c}`, p);
              put(r, c, xf, cached);
              break;
            }
            try {
              const input = formulaOf(d, at, at + cce, r, c, rec.breaks);
              put(r, c, xf, input);
              keepValue(r, c, input, fv);
            } catch {
              unreadFormulas++;
              put(r, c, xf, cached);
            }
            break;
          }
          case R.STRING:
            if (stringFor) {
              const text = xlString(d, 0, biff8, ansi, rec.breaks);
              const p = pendingAt.get(`${stringFor.r},${stringFor.c}`);
              if (p) { p.cached = textInput(text); p.fv = { v: text }; }
              if (!p && fileVals.get(s)?.has(keyOf(stringFor.r, stringFor.c))) fileVals.get(s)?.set(keyOf(stringFor.r, stringFor.c), { v: text });
              const cur = s.cell(stringFor.r, stringFor.c);
              // a formula keeps its formula; one kept as its value takes the text
              if (!cur?.input?.startsWith('=')) put(stringFor.r, stringFor.c, stringFor.xf, textInput(text));
              stringFor = null;
            }
            break;
          case R.SHRFMLA: case R.ARRAY: {
            const r1 = u16(d, 0), r2 = u16(d, 2), c1 = d[4], c2 = d[5];
            const cceAt = rec.id === R.SHRFMLA ? 8 : 12;
            const at = cceAt + 2;
            shared.push({ r1, r2, c1, c2, d, at, end: at + u16(d, cceAt), breaks: rec.breaks, home: lastFormula });
            if (rec.id === R.ARRAY) shared[shared.length - 1].r1 = -1 - r1; // array formulas aren't shared: kept as values
            break;
          }
          case R.MERGECELLS:
            // (as many 8-byte blocks as the record holds, whatever number of them it says)
            for (let k = 0, n = Math.min(u16(d, 0), Math.floor((d.length - 2) / 8)); k < n; k++) {
              const m = { r1: u16(d, 2 + 8 * k), r2: u16(d, 4 + 8 * k), c1: u16(d, 6 + 8 * k), c2: u16(d, 8 + 8 * k) };
              // (one with its corners the wrong way round or off the sheet is from a damaged file, and one cell is no merge)
              if (m.r2 < m.r1 || m.c2 < m.c1 || m.c2 >= XLS_COLS || (m.r1 === m.r2 && m.c1 === m.c2)) continue;
              merges.push(m);
            }
            break;
          case R.HLINK: {
            const R8 = { r1: u16(d, 0), r2: u16(d, 2), c1: u16(d, 4), c2: u16(d, 6) };
            if (!biff8 || d.length < 32 || R8.r2 < R8.r1 || R8.c2 < R8.c1 || R8.c2 >= XLS_COLS) break;
            // (the last sound one of the same cells)
            const at = `${R8.r1},${R8.c1},${R8.r2},${R8.c2}`;
            const link = linkOfRecord(d, (bytes) => linkText.decode(bytes));
            if (!link) break;
            links.delete(at);
            links.set(at, { R: R8, link });
            break;
          }
          case R.COLINFO: {
            // (one that ends before its width is from a damaged file)
            if (d.length < 6) break;
            const first = u16(d, 0), last = Math.min(u16(d, 2), 255), w = u16(d, 4), opts = d.length >= 10 ? u16(d, 8) : 0;
            for (let k = first; k <= last && colBudget > 0; k++, colBudget--) {
              s.setColWidth(k, pxFromWidth(w / 256));
              if (opts & 1) s.setColHidden(k, true);
            }
            break;
          }
          // (in Excel 5 and 95 a long comment goes on in records of no cell)
          case R.NOTE: if (d.length >= 4 && (biff8 || r !== 0xffff)) comments++; break;
          // (the arrows of a filter alone hide nothing: the rows hidden then were hidden by hand)
          case R.FILTERMODE: filtering = active = true; break;
          case R.AUTOFILTERINFO: filtering = true; break;
          // (rows with no record of their own are hidden: Excel's Hide on everything below a table)
          case R.DEFAULTROWHEIGHT: if (d.length >= 4 && u16(d, 0) & 2) { const h = u16(d, 2) / 20; s.fileRowHeight = { pt: h > 0 && h < 410 ? h : 15, zero: true }; } break;
          case R.ROW: {
            listed.add(r);
            // (Excel 5 and 95 have the same flags there; a hidden row keeps the height it has once shown again)
            const h = u16(d, 6) & 0x7fff, flags = d.length >= 14 ? u16(d, 12) : 0;
            // (one dragged shut, of no height, is hidden too)
            if (flags & 0x20 || (flags & 0x40 && !h)) s.setRowHidden(r, true);
            if (flags & 0x40 && h) s.setRowHeight(r, Math.round((h / 20) * (4 / 3)));
            break;
          }
        }
      }
      // shared formulas by the cell each formula made from one names: that of the formula their record follows
      // ([MS-XLS] PtgExp), which isn't the block's corner once the corner was typed over; else, for a writer that
      // names it, the corner
      blanksLeft += blanks.finish(s);
      const sharedAt = new Map<string, typeof shared>();
      for (const at of [(x: (typeof shared)[number]) => x.home, (x: (typeof shared)[number]) => `${x.r1},${x.c1}`]) for (const x of shared) {
        if (x.r1 < 0) continue;
        const list = sharedAt.get(at(x));
        if (!list) sharedAt.set(at(x), [x]); else if (list.length < MAX_SHARED_AT) list.push(x);
      }
      for (const p of pending) {
        const def = sharedAt.get(`${p.anchor[0]},${p.anchor[1]}`)?.find((x) => p.r >= x.r1 && p.r <= x.r2 && p.c >= x.c1 && p.c <= x.c2);
        let input: string | undefined;
        if (def && !def.unreadable) {
          try {
            // (past the room for formulas, one that is too long for one cell is for the rest too: counted, not made again for each)
            if (def.long) { longLeft++; unreadFormulas++; put(p.r, p.c, p.xf, p.cached); continue; }
            input = formulaOf(def.d, def.at, def.end, p.r, p.c, def.breaks);
          } catch (e) {
            // (one that can't be read for this cell can't be for the others either: not tried again for each)
            def.long = e instanceof Unreadable && e.message === NO_ROOM;
            def.unreadable = e instanceof Unreadable && e.message !== TOO_LONG && e.message !== NO_ROOM;
          }
        }
        if (input !== undefined) keepValue(p.r, p.c, input, p.fv);
        if (input === undefined) unreadFormulas++;
        put(p.r, p.c, p.xf, input ?? p.cached);
      }
      const apart = mergesApart(merges);
      overMerges += merges.length - apart.length;
      if (apart.length) s.setMerges(apart);
      // (once every cell is in: a cell put in again would lose its link)
      let sheetLinks = Math.min(250_000, linksLeft);
      for (const { R: b, link } of links.values()) {
        // (one on a very big block, such as the whole sheet, stops past the last cell in use, as in an .xlsx)
        if ((b.r2 - b.r1 + 1) * (b.c2 - b.c1 + 1) > 250_000) {
          const r2 = Math.min(b.r2, Math.max(b.r1 + 999, s.lastRow)), c2 = Math.min(b.c2, Math.max(b.c1 + 99, s.lastCol));
          if (r2 < b.r2 || c2 < b.c2) linksPast = true;
          Object.assign(b, { r2, c2 });
        }
        const width = Math.min(b.c2 - b.c1 + 1, sheetLinks), rows = width > 0 ? Math.min(b.r2 - b.r1 + 1, Math.floor(sheetLinks / width)) : 0;
        if (rows <= b.r2 - b.r1 || width <= b.c2 - b.c1) linksCut = true;
        sheetLinks -= rows * width;
        linksLeft -= rows * width;
        // budget: 250,000 linked cells at most (sheetLinks, above)
        for (let r = b.r1; r < b.r1 + rows; r++) for (let c = b.c1; c < b.c1 + width; c++) s.setLink(r, c, link);
      }
      // (rows hidden unless listed: up to the last listed here, the rest by the sheet's own setting, as for an .xlsx)
      if (s.fileRowHeight?.zero) {
        let last = -1;
        for (const r of listed) if (r > last) last = r;
        let all = true;
        // budget: a record's row is at most 65,535, and MAX_ROWS rows are hidden so in all the sheets together
        for (let r = 0; r <= last; r++) if (!listed.has(r)) { if (unlistedLeft <= 0) { all = false; break; } s.setRowHidden(r, true); unlistedLeft--; }
        // (the rows shown there are kept, so that one holding nothing is listed again when this is saved;
        // only where every row between was hidden, so that saving lists no more rows than were read here)
        if (last >= 0 && all) s.fileRowHeight = { ...s.fileRowHeight, shownTo: last };
      }
      // (the rows the filter hid are its own, as in an .xlsx file: its range is the sheet's _FilterDatabase name, a PtgArea3d)
      if (active) for (const n of nameRecs) {
        if (!n.builtin || n.d[15] !== FILTER_DATABASE || !n.itab || tabs[n.itab - 1] !== si) continue;
        const at = n.at + (n.d[14] & 1 ? 2 : 1); // (past the name, one character)
        if (n.d[at] !== 0x3b || at + 11 > n.d.length) continue;
        const r1 = u16(n.d, at + 3), r2 = u16(n.d, at + 5);
        for (const r of [...s.hiddenRows.keys()]) if (r > r1 && r <= r2) s.setRowHidden(r, true, 'filter');
        break; // (a sheet has one)
      }
      if (filtering) (active && s.hiddenRows.size ? filteredSheets : filterOnly).push(`"${names[si]}"`);
      if (sh.hidden) warnings.push(`The sheet "${names[si]}" was hidden; it shows here.`);
    });
    longCells = longLeft;
    let shared: Set<string> | undefined;
    for (const [i, n] of nameRecs.entries()) {
      if (!world.names[i]) continue;
      try {
        const local = n.itab ? tabs[n.itab - 1] : undefined;
        world.here = local;
        defined.push({ name: world.names[i], formula: formulaOf(n.d, n.at, n.at + n.cce, null, 0, n.breaks), ...(local !== undefined ? { sheet: book.sheets[local] } : {}) });
        definedAt.add(i);
      } catch (e) {
        // a name this program can't read is left out
        if (!(e instanceof Unreadable) || e.message !== NO_ROOM) continue;
        longNames++;
        // (a sheet's own name left out: its cells would read the workbook's name of the same words, another value, without a word)
        const local = n.itab ? tabs[n.itab - 1] : undefined, name = world.names[i].toLowerCase();
        if (local !== undefined && (shared ??= new Set(nameRecs.flatMap((x, j) => (!x.itab && world.names[j] ? [world.names[j].toLowerCase()] : [])))).has(name)) defined.push({ name: world.names[i], formula: '=#N/A', sheet: book.sheets[local] });
      }
    }
    if (defined.length) book.setNames(defined);
    const kept = renamed.filter((x) => x.all.some((i) => definedAt.has(i)));
    if (kept.length) warnings.push(`Names in this file that are the names of cells in a sheet of today's size were given an underscore: ${kept.slice(0, 5).map((x) => x.says).join(', ')}${kept.length > 5 ? `, and ${kept.length - 5} more` : ''}.`);
  });
  pushAll(warnings, datesNote(keepFileValues(book, fileVals, date1904 ? dates1904 : undefined)));
  const unread = unreadFormulas - longCells;
  if (!biff8) warnings.push('This is an Excel 5 or 95 workbook: its formulas open as their last calculated values.');
  else if (unread) warnings.push(`${unread} formula${unread > 1 ? 's' : ''} could not be read and ${unread > 1 ? 'show' : 'shows'} the value Excel last calculated.`);
  if (relativeNames) warnings.push(`${relativeNames} defined name${relativeNames > 1 ? 's' : ''} with relative references to cells far away ${relativeNames > 1 ? 'were' : 'was'} left out.`);
  if (overMerges) warnings.push(MERGES_OVER);
  if (blanksLeft) warnings.push(`The formatting of ${blanksLeft.toLocaleString('en-US')} empty cell${blanksLeft > 1 ? 's' : ''} was left out (more than ${MAX_BLANK_CELLS.toLocaleString('en-US')} formatted empty cells outside large blocks).`);
  if (longCells) warnings.push(`${longCells.toLocaleString('en-US')} long formula${longCells > 1 ? 's show their last calculated values' : ' shows its last calculated value'}: the workbook has more of them than can be read here.`);
  if (longNames) warnings.push(`${longNames.toLocaleString('en-US')} defined name${longNames > 1 ? 's' : ''} with a long formula ${longNames > 1 ? 'were' : 'was'} left out: the workbook has more long formulas than can be read here.`);
  if (sheetsPast) warnings.push(`${sheetsPast.toLocaleString('en-US')} sheet${sheetsPast > 1 ? 's were' : ' was'} left out (more than ${MAX_XLS_SHEETS.toLocaleString('en-US')} in the workbook).`);
  if (parts.cut) warnings.push(`This workbook is damaged: several sheets share the same part of the file. ${parts.cut.toLocaleString('en-US')} of them ${parts.cut > 1 ? 'are' : 'is'} empty or cut short here.`);
  if (linksPast) warnings.push('Links on cells past the last one in use were left out.');
  if (linksCut) warnings.push('Links past the first 250,000 linked cells of a sheet, or the first million of the workbook, were left out.');
  if (comments) warnings.push(`${comments.toLocaleString('en-US')} comment${comments > 1 ? 's were' : ' was'} left out.`);
  if (filteredSheets.length) warnings.push(`Rows hidden by a filter on ${filteredSheets.join(', ')} stay hidden, but the filter was left out: show them with Show Hidden Rows.`);
  if (filterOnly.length) warnings.push(`The filter on ${filterOnly.join(', ')} was left out.`);
  if (otherSheets) warnings.push(`${otherSheets} chart or macro sheet${otherSheets > 1 ? 's were' : ' was'} left out.`);
  warnings.push('Old .xls files open here but save as .xlsx (charts, pictures and macros in the .xls are not kept).');
  return { book, warnings };
}
