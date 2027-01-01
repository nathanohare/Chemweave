// HRMS report files: reading their m/z values, and picking the found m/z, as Chem SI Assistant
// does (its core/ms_reports.py, SPEC §13n.3). A compound's HRMS field keeps the instrument's
// report files in the compound folder (hrms/); these are read, with no vendor software:
//
// - open data formats: mzML (indexed or not; base64 arrays, zlib or none, 32/64-bit), mzXML,
//   mzData, MGF, JCAMP-DX (peak tables, and XYDATA in AFFN or ASDF compression), netCDF/ANDI-MS;
// - exports: CSV/TSV/TXT peak lists, Excel .xlsx (its XML), and the text of PDF reports;
// - pictures and vendor raw data (Thermo .raw, Agilent/Bruker .d, Waters .raw, SCIEX .wiff…)
//   are kept but not read, with a note on how to get a readable copy.
//
// Profile spectra are centroided (each local maximum: the top of a Gaussian through its three
// highest points), and the peaks of every MS1 scan merged (within 3 ppm). In text reports a
// table header or a nearby "calcd"/"found" says which numbers are measured and which
// calculated; those it calls calculated are left out.
//
// The found m/z (chooseMatch): of every value within the HRMS tolerance of a calculated
// isotope peak, one from the sample's own sheets beats one from a sheet of calibration or
// calculated values, then one marked measured beats an unmarked one, then the monoisotopic peak
// beats the others, then the nearest wins. The Found box is filled from a data file's spectrum while it is
// empty; a value it holds is never changed or cleared by reading a report again (hrms.found_from = {file, mz, and measured, aside or picked}),
// and a warning says when one typed by hand differs from the reports', or when it is the calculated m/z itself (isCalculatedMz; typed ones are judged together, checks.ts typedAsCalculated):
// whether a data file holds a measured or a calculated spectrum is for the chemist to say, never guessed from its title.
//
// Headings differ between programs, so the words for "calculated" are never all known, and a calculated mass
// given as found is a false result. So nothing is filled in from a text, table, Excel or PDF report (Match.ask):
// its values are listed under the box (Match.candidates), each with its line and heading, for the chemist to
// choose from (found_from.picked). Those that may be the calculated one come last and say so (unsure): one of two
// nearly equal masses side by side that no word tells apart, and one that is the calculated m/z to the last
// decimal with nothing that says it was measured.

import { trimEndChars } from '../text/space-runs';
import { odfWithPassword, passwordKind, zipEntryBytes } from '../io/ooxml';
import { charOfNumber } from '../text/char-number';
import { unzipSync, Inflate } from 'fflate';
import type { Peak } from './chem';
import { guarded } from '../regex-behind';
import { withoutBom } from '../text/bom';
import { pushAll } from '../io/min-max';
import { decodeUnmarked } from '../text/code-page';
import { NO_VALUE, allKnown, columnKind, headingKind, headingWords, provenColumns, provenLabel, titleKind } from './ms-headings';
import { surelyMeasured } from './ms-proof';
import { linesOf, type ReportLine } from './ms-lines';

export const HRMS_DIR = 'hrms';
export const REPORTS_KEY = 'reports';
export const FOUND_FROM_KEY = 'found_from';
export const PRINT_KEY = 'print_reports';

const MZ_RANGE: [number, number] = [40, 6000];
const MERGE_PPM = 3;
const MIN_REL_INTENSITY = 0.001;
const MAX_PEAKS_PER_SCAN = 3000;
const MAX_PEAKS = 50000;
export const MAX_FILE_BYTES = 400 * 1024 * 1024;
const MAX_ARRAY_BYTES = 256 * 1024 * 1024;
/** The most all of one file's packed data arrays may unpack to together (each is also at most MAX_ARRAY_BYTES). */
export const MAX_UNPACKED_BYTES = 4 * 1024 * 1024 * 1024;
/** A sheet's XML (or the shared strings) unpacked, at most (a damaged or "zip bomb" workbook is not unpacked). */
const XLSX_MAX_PART_BYTES = 200 * 1024 * 1024;
/** All the sheets and the shared strings unpacked together, at most (as for an Office file: src/io/ooxml.ts). */
const XLSX_MAX_TOTAL_BYTES = 1024 * 1024 * 1024;
const MAX_POINTS = 20_000_000;

const PICTURE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.tif', '.tiff', '.bmp', '.gif', '.svg'];
const JCAMP_EXTENSIONS = ['.jdx', '.dx', '.jcamp', '.jcm'];
const CDF_EXTENSIONS = ['.cdf', '.nc'];
const XLSX_EXTENSIONS = ['.xlsx', '.xlsm'];

export class ReportReadError extends Error {}

/** What was read from one report file. */
export interface ReportData {
  name: string;
  /** "mzML", "PDF report", "picture"… */
  kind: string;
  mz: number[];
  /** NaN: not known. */
  intensity: number[];
  /** Values (rounded to 6 decimals) the report marks as measured/found. */
  measured: Set<number>;
  /** Values marked calculated (never "found"). */
  calculated: number[];
  /** Values (rounded as `measured`) from a sheet that may not be of the sample, a calibration say: the found m/z only when no other is close enough. */
  aside?: Set<number>;
  /** Values (rounded as `measured`) with neither a word nor an intensity that says they were measured: the calculated one, when they are equal to it. */
  unnamed?: Map<number, Unnamed>;
  /** Values (rounded as `measured`) beside a nearly equal one, with nothing that says which of the two is calculated. */
  unsure?: Set<number>;
  /** Values (rounded as `measured`) of `mz` that a second reading of its text finds to be called calculated. */
  calls?: Set<number>;
  /** Those of `calculated` that the second reading does not find to be. */
  doubted?: number[];
  /** The value the Found box was filled with from this report before (withFilledFrom). */
  before?: number;
  /** Where in its text each value (rounded as `measured`) stands. */
  lines?: Map<number, ReportLine>;
  /** The peaks of an instrument's data file, not numbers a report gives: only from these is the Found box filled in. */
  spectrum?: boolean;
  /** What happened, in plain words. */
  message: string;
  /** False: nothing can be read from it. */
  readable: boolean;
  profile: boolean;
  scans: number;
  /** Every intensity in its spectra is 0 or below. */
  noIntensity?: boolean;
  /** For each of `mz`, whether its scan is of positive (1) or negative (-1) ions, as the file says (0: it doesn't). */
  polarity?: number[];
}

export const r6 = (v: number): number => Math.round(v * 1e6) / 1e6;

/** The largest finite value (-Infinity for none): a loop, as Math.max(...a) overflows the stack beyond about 100 000 values. */
export function maxOf(a: ArrayLike<number>): number {
  let top = -Infinity;
  for (let i = 0; i < a.length; i++) if (a[i] > top && Number.isFinite(a[i])) top = a[i];
  return top;
}

/** Append every value of `from` to `to` (push(...from) overflows the stack for a long list). */
function append(to: number[], from: ArrayLike<number>): void {
  for (let i = 0; i < from.length; i++) to.push(from[i]);
}

function data(kind: string, over: Partial<ReportData> = {}): ReportData {
  return { name: '', kind, mz: [], intensity: [], measured: new Set(), calculated: [], message: '', readable: true, profile: false, scans: 0, ...over };
}

/** With how many decimals a value is written, and whether its column's name has a word of its own that isn't known ("Library m/z", "Exact m/z"). */
interface Unnamed { places: number; other?: boolean }

export const isMeasured = (d: ReportData, mz: number): boolean => d.measured.has(r6(mz));

/** A value a report gives for the ion. */
export interface Candidate { mz: number; file: string; peak: Peak; ppm: number; measured: boolean; /** From a sheet that may not be of the sample (ReportData.aside). */ aside?: boolean; /** It may be the report's calculated value: never filled in. */ unsure?: boolean; /** The report calls it calculated, by one reading of it. */ calls?: boolean; line?: ReportLine }
/** The value picked as the found m/z. `ask`: a report's and no spectrum's, so it is for the chemist to choose; `candidates`: all such, the likeliest first. */
export interface Match extends Candidate { ask?: boolean; candidates?: Candidate[] }

// ---------------------------------------------------------------- what a file is

const VENDOR_FILES: Record<string, string> = {
  '.raw': 'Thermo .raw data', '.wiff': 'SCIEX .wiff data', '.wiff2': 'SCIEX .wiff2 data', '.lcd': 'Shimadzu .lcd data', '.qgd': 'Shimadzu .qgd data',
  '.baf': 'Bruker raw data (analysis.baf)', '.tdf': 'Bruker raw data (.tdf)', '.tdf_bin': 'Bruker raw data (.tdf_bin)', '.yep': 'Bruker raw data (.yep)',
  '.fid': 'Bruker raw data (fid)', '.ms': 'Agilent ChemStation .ms data', '.rec': 'raw instrument data',
};
const VENDOR_DIR_FILES = ['msscan.bin', 'msprofile.bin', 'mspeak.bin', 'analysis.baf', 'analysis.tdf', '_func001.dat', '_extern.inf'];

const extOf = (name: string): string => { const n = name.toLowerCase(); const i = n.lastIndexOf('.'); return i > 0 ? n.slice(i) : ''; };

/** What kind of instrument raw data a file is ("Thermo .raw data"…), or null. */
export function vendorRawKind(name: string): string | null {
  const lower = name.toLowerCase();
  if (lower.endsWith('.wiff.scan')) return 'SCIEX .wiff.scan data';
  if (VENDOR_DIR_FILES.includes(lower)) return 'a file of instrument raw data';
  return VENDOR_FILES[extOf(name)] ?? null;
}

export const rawDataMessage = (name: string, kind: string): string =>
  `${name} is ${kind}: the instrument's own format, which Chemweave can't read. It is kept with the compound. To read the found m/z here, also add a report exported from the instrument software (PDF or CSV), or convert the data to mzML with ProteoWizard MSConvert (free) and add that.`;

export const pictureMessage = (name: string): string => `${name} is a picture: it is kept${/\.tiff?$/i.test(name) ? '' : ' (and can be printed)'}, but numbers can't be read from pictures. Type the found m/z yourself.`;

function kindName(name: string): string {
  const ext = extOf(name);
  return ({ '.pdf': 'PDF report', '.mzml': 'mzML', '.mzxml': 'mzXML', '.mgf': 'MGF', '.xlsx': 'Excel file', '.cdf': 'netCDF (ANDI-MS)', '.zip': 'zip archive' } as Record<string, string>)[ext] ?? (ext.slice(1) || 'file');
}

/** One line on what was read: "PDF report: 3 m/z values (1 marked measured)." */
export function summary(d: ReportData): string {
  if (!d.readable) return d.message;
  const n = d.mz.length;
  // (spectra that gave no peak: every intensity in them is 0 or below, or they are too short or otherwise have no top to pick)
  if (!n && d.scans && d.noIntensity) return `${d.kind}: ${d.scans === 1 ? 'its spectrum has' : `its ${d.scans} spectra have`} no peak with any intensity, so no m/z values could be read from it.`;
  if (!n && d.scans) return `${d.kind}: no peaks could be found in its ${d.scans === 1 ? 'spectrum' : `${d.scans} spectra`}, so no m/z values could be read from it.`;
  if (!n && d.noIntensity) return `${d.kind}: none of its peaks has any intensity, so no m/z values could be read from it.`;
  if (!n) return `${d.kind}: no m/z values found in it.`;
  let what = `${n} m/z value${n !== 1 ? 's' : ''}`;
  if (d.scans) {
    what = `${n} peak${n !== 1 ? 's' : ''} from ${d.scans} spectr${d.scans !== 1 ? 'a' : 'um'}`;
    if (d.profile) what += ' (profile data, centroided)';
  }
  if (d.measured.size) what += ` (${d.measured.size} marked measured)`;
  return `${d.kind}: ${what}.`;
}

/** The text of a PDF (its lines in reading order), for reading reports; given by the caller (pdf.js runs in the browser). */
export type PdfText = (bytes: Uint8Array) => Promise<string>;

/** What can be read from one report file. Never throws: a file that can't be read gives `readable: false` and a message saying why. */
/** Reads a report that isn't a PDF (e.g. in a background worker); see readReportBytes. */
export type ReportReader = (bytes: Uint8Array, name: string) => Promise<ReportData>;

/** What can be read from one report file. Never throws: a file that can't be read gives `readable: false` and a message saying why. `background` reads a file that isn't a PDF (off the page's thread); without it, it is read here. */
export async function readReport(bytes: Uint8Array | null, name: string, pdfText?: PdfText, background?: ReportReader): Promise<ReportData> {
  if (!bytes) return data('missing', { name, readable: false, message: `${name} is missing from the compound's folder.` });
  const known = reportWithoutReading(name, { size: bytes.length });
  if (known) return known;
  if (!isPdf(bytes, name)) return background ? background(bytes, name) : readReportBytes(bytes, name);
  let d: ReportData;
  try {
    let text: string;
    try { text = pdfText ? await pdfText(bytes) : ''; } catch { throw new ReportReadError(`${name} could not be opened as a PDF (it may be damaged).`); }
    if (!pdfText) throw new ReportReadError(`${name} is a PDF; its text can't be read here.`);
    if (!text.trim()) throw new ReportReadError('This PDF has no text in it (probably a scanned picture), so no m/z can be read from it. Type the found m/z yourself.');
    d = onlySure(parseReportText(text, 'PDF report'), text);
  } catch (e) {
    return failed(name, e);
  }
  d.name = name;
  if (!d.message) d.message = summary(d);
  return d;
}

/** What a failure to read a report says (as SI Assistant says it). */
function failed(name: string, e: unknown): ReportData {
  if (e instanceof ReportReadError) return data(kindName(name), { name, readable: false, message: e.message });
  return data(kindName(name), { name, readable: false, message: `${name} could not be read (it may be damaged, or a variant Chemweave doesn't know): ${e instanceof Error ? e.name : 'Error'}.` });
}

/**
 * A report that isn't a PDF, read from its bytes (in a background worker, or here). Never
 * throws: a file that can't be read gives `readable: false` and a message saying why.
 */
export function readReportBytes(bytes: Uint8Array, name: string): ReportData {
  const known = reportWithoutReading(name, { size: bytes.length });
  if (known) return known;
  let d: ReportData;
  try { d = readBytes(bytes, name); } catch (e) { return failed(name, e); }
  d.name = name;
  if (!d.message) d.message = summary(d);
  return d;
}

/** What is known of a report file without reading it: its size in bytes (null: not known), whether it is a folder, and the names inside it. */
export interface ReportFileInfo { size?: number | null; folder?: boolean; children?: string[] }

/**
 * A report that needn't (or can't) be read, from its name, size and whether it is a folder
 * alone, as SI Assistant decides before opening a file: instrument raw data (a file or a
 * folder), a folder, a picture, an old Excel file, a document, a file too large to read.
 * Null when its bytes are to be read.
 */
export function reportWithoutReading(name: string, info: ReportFileInfo = {}): ReportData | null {
  const fail = (kind: string, message: string): ReportData => data(kind, { name, readable: false, message });
  if (info.folder) {
    const ext = extOf(name);
    const inside = new Set((info.children ?? []).map((n) => n.toLowerCase()));
    let raw: string | null = null;
    if (ext === '.d') {
      raw = ['analysis.baf', 'analysis.tdf', 'analysis.yep'].some((n) => inside.has(n)) ? 'Bruker .d data folder'
        : inside.has('acqdata') || inside.has('msscan.bin') || inside.has('msprofile.bin') ? 'Agilent .d data folder' : 'Agilent or Bruker .d data folder';
    } else if (ext === '.raw') raw = 'Waters .raw data folder';
    else if (VENDOR_DIR_FILES.some((n) => inside.has(n))) raw = 'a folder of instrument raw data';
    if (raw) return fail(raw, rawDataMessage(name, raw));
    return fail('folder', `${name} is a folder: it is kept, but not read.`);
  }
  const raw = vendorRawKind(name);
  if (raw) return fail(raw, rawDataMessage(name, raw));
  const ext = extOf(name);
  if (PICTURE_EXTENSIONS.includes(ext)) return fail('picture', pictureMessage(name));
  if (ext === '.xls') return fail('old Excel file', `${name} is an old Excel file (.xls), which can't be read. Save it as .xlsx or CSV in Excel and add that.`);
  if (['.doc', '.docx', '.rtf', '.odt'].includes(ext)) return fail('document', `${name} can't be read. Save it as PDF and add that.`);
  const size = info.size ?? null;
  if (size !== null && size > MAX_FILE_BYTES) return fail('large file', `${name} is too large to read here (${Math.round(size / 1e6)} MB). Export a peak list or a PDF report of the spectrum and add that.`);
  return null;
}

/** A report file that is there but can't be opened just now (an online-only OneDrive file while offline, or one locked by another program): not remembered, so it is tried again next time. */
export function notOpened(name: string, why = 'Error'): ReportData {
  return data(kindName(name), { name, readable: false, message: notOpenedMessage(name, why) });
}

/** The message for a report that exists but can't be opened just now (it is tried again next time). */
export const notOpenedMessage = (name: string, why = 'Error'): string =>
  `${name} could not be opened just now (${why}): it may be an online-only OneDrive file while you are offline, or open in another program. It will be read again next time.`;

/**
 * A PDF: "%PDF-" at its start, or, for a file named .pdf that is not a zip, in its first 1024 bytes (readers allow bytes
 * before it, such as a byte order mark or a mail header; a CSV or zip that only mentions "%PDF-" is not a PDF).
 */
const isPdf = (b: Uint8Array, name = ''): boolean => {
  const at = (i: number): boolean => b[i] === 0x25 && b[i + 1] === 0x50 && b[i + 2] === 0x44 && b[i + 3] === 0x46 && b[i + 4] === 0x2d;
  if (at(0)) return true;
  if (extOf(name) !== '.pdf' || isZip(b)) return false;
  for (let i = 1; i + 5 <= Math.min(b.length, 1024); i++) if (at(i)) return true;
  return false;
};
const isZip = (b: Uint8Array): boolean => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && ((b[2] === 3 && b[3] === 4) || (b[2] === 5 && b[3] === 6));

/** What is said of a report file saved with a password to open. */
export const passwordMessage = (shown: string): string =>
  `${shown} can't be read: it is protected with a password. Open it in the program that made it, take the password off, save it again and add it again.`;

/** A report from its bytes, by its name's extension (and its first bytes). Throws ReportReadError (or anything, for a damaged file). */
export function readBytes(content: Uint8Array, name = ''): ReportData {
  const lower = name.toLowerCase();
  const ext = extOf(name);
  // (an Excel or OpenDocument file saved with a password, under any name: said so, not called damaged or read as text)
  if (passwordKind(content) !== null || (isZip(content) && odfWithPassword(content))) throw new ReportReadError(passwordMessage(name || 'This file'));
  if ((content[0] === 0x43 && content[1] === 0x44 && content[2] === 0x46) || CDF_EXTENSIONS.includes(ext)) return { ...readNetcdf(content), spectrum: true };
  if (XLSX_EXTENSIONS.includes(ext)) return readXlsx(content);
  if (isZip(content)) return readZip(content, name);
  const text = decode(content);
  const head = text.slice(0, 2048).trimStart();
  if (['.mzml', '.mzxml', '.mzdata'].includes(ext) || lower.endsWith('.mzdata.xml') || head.startsWith('<')) {
    const root = xmlRootName(text);
    // a file cut short (or not XML at all) is damaged, as an XML reader finds it
    if (['mzML', 'indexedmzML', 'mzXML', 'msRun', 'mzData'].includes(root) && !new RegExp(`</(?:[\\w.-]+:)?${root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*>\\s*$`).test(text)) throw new XmlParseError(`${root} is not closed`);
    if (root === 'mzML' || root === 'indexedmzML') return { ...readMzml(text), spectrum: true };
    if (root === 'mzXML' || root === 'msRun') return { ...readMzxml(text), spectrum: true };
    if (root === 'mzData') return { ...readMzdata(text), spectrum: true };
    if (['.mzml', '.mzxml', '.mzdata'].includes(ext)) throw new ReportReadError(`${name} is not a readable ${ext.slice(1)} file.`);
  }
  if (ext === '.mgf' || /^[ \t]*BEGIN IONS/m.test(text)) return { ...readMgf(text), spectrum: true };
  if (JCAMP_EXTENSIONS.includes(ext) || /^\s*##TITLE=/.test(text)) return { ...readJcamp(text), spectrum: true };
  return onlySure(readTableText(text), joinedCells(text), splitRows(text)[1]);
}

function readZip(content: Uint8Array, name: string): ReportData {
  // (the names only: no entry is unpacked)
  let names: string[] = [];
  try { unzipSync(content, { filter: (f) => { names.push(f.name); return false; } }); } catch { names = []; }
  if (names.includes('xl/workbook.xml') || names.some((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))) return readXlsx(content);
  const shown = name || 'This file';
  for (const n of names) {
    const parts = n.replace(/\\/g, '/').toLowerCase().split('/').filter(Boolean);
    const last = parts[parts.length - 1] ?? '';
    if (parts.slice(0, -1).some((p) => p.endsWith('.d') || p.endsWith('.raw')) || VENDOR_DIR_FILES.includes(last) || last.endsWith('.wiff.scan') || extOf(last) in VENDOR_FILES) {
      return data('zip archive', { name, readable: false, message: rawDataMessage(shown, 'a zip archive of instrument raw data') });
    }
  }
  const message = ['', '.zip'].includes(extOf(name))
    ? `${shown} is a zip archive: it is kept, but not read. To read the found m/z here, unzip it and add the report inside (PDF, CSV or mzML).`
    : `${shown} can't be read. Save it as PDF, CSV or .xlsx and add that.`;
  return data('zip archive', { name, readable: false, message });
}

export function decode(content: Uint8Array): string {
  if (content[0] === 0xff && content[1] === 0xfe) return new TextDecoder('utf-16le').decode(content.subarray(2));
  if (content[0] === 0xfe && content[1] === 0xff) return new TextDecoder('utf-16be').decode(content.subarray(2));
  return withoutBom(decodeUnmarked(content));
}

/** A file that isn't well-formed XML (named as Python's XML reader names it, for the message). */
class XmlParseError extends Error { override name = 'ParseError'; }

const localName = (tag: string): string => tag.slice(tag.lastIndexOf(':') + 1);

function xmlRootName(text: string): string {
  const re = /<([A-Za-z_][\w:.-]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const before = text[m.index + 1];
    if (before === '?' || before === '!') continue;
    return localName(m[1]);
  }
  return '';
}

// ---------------------------------------------------------------- peaks

function argsort(a: ArrayLike<number>): number[] { return Array.from(a, (_, i) => i).sort((i, j) => a[i] - a[j]); }
function median(a: number[]): number { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

/** Whether a spectrum is profile data (many closely spaced points per peak), not a list of centroids. */
export function looksProfile(mz: number[], intensity: number[]): boolean {
  const n = mz.length;
  if (n < 30) return false;
  const order = argsort(mz);
  const x = order.map((i) => mz[i]), y = order.map((i) => intensity[i]);
  const ratios: number[] = [];
  for (let i = 1; i < n; i++) { const d = x[i] - x[i - 1]; if (d > 0 && x[i] > 0) ratios.push(d / x[i]); }
  if (!ratios.length) return false;
  const spacingPpm = median(ratios) * 1e6;
  let maxima = 0;
  for (let i = 1; i < n - 1; i++) if (y[i] > y[i - 1] && y[i] >= y[i + 1]) maxima++;
  return spacingPpm < 150 && maxima < 0.3 * n;
}

/** Profile data as peaks: each local maximum (above `minRel` of the largest) is one peak, at the top of a Gaussian through its three highest points. */
export function centroid(mz: number[], intensity: number[], minRel = MIN_REL_INTENSITY): [number[], number[]] {
  const order = argsort(mz);
  const x = order.map((i) => mz[i]), y = order.map((i) => intensity[i]);
  const n = x.length;
  const top = maxOf(y);
  if (n < 3 || !(top > 0)) return [[], []];
  let inner: number[] = [];
  for (let i = 1; i < n - 1; i++) if (y[i] > y[i - 1] && y[i] >= y[i + 1] && y[i] >= minRel * top) inner.push(i);
  if (inner.length > MAX_PEAKS_PER_SCAN) inner = inner.sort((a, b) => y[a] - y[b]).slice(-MAX_PEAKS_PER_SCAN).sort((a, b) => a - b);
  const spacing: number[] = [];
  for (let i = 1; i < n; i++) spacing.push(x[i] - x[i - 1]);
  const gap = spacing.length ? 8 * median(spacing) : 0;
  const ox: number[] = [], oy: number[] = [];
  for (const i of inner) {
    const half = y[i] / 2;
    let lo = i, hi = i;
    while (lo > 0 && y[lo - 1] >= half && y[lo - 1] <= y[lo] && x[lo] - x[lo - 1] <= gap) lo--;
    while (hi < n - 1 && y[hi + 1] >= half && y[hi + 1] <= y[hi] && x[hi + 1] - x[hi] <= gap) hi++;
    let sw = 0, sxw = 0;
    for (let k = lo; k <= hi; k++) { sw += y[k]; sxw += x[k] * y[k]; }
    let centre = sxw / sw;
    if (i > 0 && i < n - 1 && y[i - 1] > 0 && y[i + 1] > 0 && x[i] - x[i - 1] <= gap && x[i + 1] - x[i] <= gap) {
      const a = Math.log(y[i - 1]), b = Math.log(y[i]), c = Math.log(y[i + 1]);
      const h1 = x[i] - x[i - 1], h2 = x[i + 1] - x[i];
      const denom = h2 * (a - b) + h1 * (c - b);
      if (denom < 0) {
        const t = (h2 * h2 * (a - b) - h1 * h1 * (c - b)) / (2 * denom);
        if (t >= -h1 && t <= h2) centre = x[i] + t;
      }
    }
    ox.push(centre);
    oy.push(y[i]);
  }
  return [ox, oy];
}

/** The m/z values scanPeaks gives for a spectrum whose every intensity is 0 or below (told from one that only gave no peak). */
const NO_INTENSITY: number[] = [];

/** One spectrum's peaks: centroided when it is profile data (null: decided by looking), small ones dropped. */
function scanPeaks(mzIn: ArrayLike<number>, intIn: ArrayLike<number>, profile: boolean | null): [number[], number[], boolean] {
  const n = Math.min(mzIn.length, intIn.length);
  let some = false;
  for (let i = 0; i < n && !some; i++) some = !(intIn[i] <= 0);
  if (n && !some) return [NO_INTENSITY, [], profile === true];
  let mz: number[] = [], inten: number[] = [];
  for (let i = 0; i < n; i++) if (Number.isFinite(mzIn[i]) && Number.isFinite(intIn[i]) && mzIn[i] > 0) { mz.push(mzIn[i]); inten.push(intIn[i]); }
  if (!mz.length) return [mz, inten, false];
  const isProfile = profile === null ? looksProfile(mz, inten) : profile;
  if (isProfile) [mz, inten] = centroid(mz, inten);
  else {
    const top = maxOf(inten);
    if (top > 0) {
      // (a peak of no intensity is no peak, whatever the others')
      const keep = inten.map((v, i) => [v, i] as const).filter(([v]) => v > 0 && v >= MIN_REL_INTENSITY * top).map(([, i]) => i);
      mz = keep.map((i) => mz[i]); inten = keep.map((i) => inten[i]);
      if (mz.length > MAX_PEAKS_PER_SCAN) {
        const topIdx = argsort(inten).slice(-MAX_PEAKS_PER_SCAN);
        mz = topIdx.map((i) => mz[i]); inten = topIdx.map((i) => inten[i]);
      }
    } else { mz = []; inten = []; }
  }
  return [mz, inten, isProfile];
}

/** The peaks of several scans as one list: peaks within `ppm` of their neighbor are one, at their intensity-weighted m/z, with the summed intensity. */
export function mergePeaks(scans: [number[], number[]][], ppm = MERGE_PPM): [number[], number[]] {
  const list = scans.filter(([m]) => m.length);
  if (!list.length) return [[], []];
  const mz = list.flatMap(([m]) => m), inten = list.flatMap(([, i]) => i);
  const order = argsort(mz);
  if (list.length === 1) return [order.map((i) => mz[i]), order.map((i) => inten[i])];
  const outM: number[] = [], outI: number[] = [];
  let w = 0, wx = 0, sum = 0, prev = -Infinity;
  const flush = (): void => { if (w > 0) { outM.push(wx / w); outI.push(sum); } w = wx = sum = 0; };
  for (const i of order) {
    const m = mz[i];
    if (outM.length + (w > 0 ? 1 : 0) > 0 && m - prev > m * ppm * 1e-6) flush();
    const weight = inten[i] > 0 ? inten[i] : 1e-12;
    w += weight; wx += m * weight; sum += inten[i];
    prev = m;
  }
  flush();
  if (outM.length > MAX_PEAKS) {
    const keep = argsort(outI).slice(-MAX_PEAKS).sort((a, b) => a - b);
    return [keep.map((i) => outM[i]), keep.map((i) => outI[i])];
  }
  return [outM, outI];
}

/** The scans' peaks as one list; `signs`: whether each scan is of positive (1) or negative (-1) ions, 0 when not known. Scans of positive and of negative ions are never one list. */
function spectraResult(kind: string, scans: [number[], number[]][], profiles: boolean[], signs: readonly number[] = []): ReportData {
  const mz: number[] = [], inten: number[] = [], polarity: number[] = [];
  for (const sign of new Set(scans.map((_s, i) => signs[i] ?? 0))) {
    const [m, i] = mergePeaks(scans.filter((_s, k) => (signs[k] ?? 0) === sign));
    append(mz, m); append(inten, i); append(polarity, m.map(() => sign));
  }
  return data(kind, { mz, intensity: inten, ...(polarity.some(Boolean) ? { polarity } : {}), scans: scans.length, profile: profiles.some(Boolean), ...(scans.length && scans.every(([m]) => m === NO_INTENSITY) ? { noIntensity: true } : {}) });
}

/** Those of the m/z an instrument was set to that are no peak of its spectra. */
function withoutPeaks(set: number[], peaks: number[]): Set<number> { const of = new Set(peaks.map(r6)); return new Set(set.map(r6).filter((v) => !of.has(v))); }

function base64Bytes(text: string): Uint8Array {
  const clean = text.replace(/\s+/g, '');
  if (!clean) return new Uint8Array(0);
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** What is left of one file's unpacking budget (MAX_UNPACKED_BYTES), shared by its arrays. */
export interface UnpackBudget { left: number }

/**
 * zlib-unpacked data, at most MAX_ARRAY_BYTES, and no more than what is left of the file's
 * `budget` (taken from it): unpacking stops as soon as it would be larger (ReportReadError).
 */
export function inflate(raw: Uint8Array, most = MAX_ARRAY_BYTES, budget?: UnpackBudget): Uint8Array {
  const body = raw.subarray(2); // (zlib: a 2-byte header before the deflate data)
  const chunks: Uint8Array[] = [];
  let total = 0;
  const cap = budget ? Math.min(most, budget.left) : most;
  const inf = new Inflate((chunk) => {
    total += chunk.length;
    if (total > cap) {
      throw new ReportReadError(total > most ? 'A data array in this file is too large to read here.' : "This file's data arrays are too large to read here together. Export the spectrum you need on its own, or a peak list, and add that.");
    }
    chunks.push(chunk);
  });
  // (in small pieces, so that a piece that unpacks to far too much is stopped early)
  const STEP = 64 * 1024;
  if (!body.length) inf.push(body, true);
  for (let i = 0; i < body.length; i += STEP) inf.push(body.subarray(i, i + STEP), i + STEP >= body.length);
  if (budget) budget.left -= total;
  if (chunks.length === 1) return chunks[0];
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

function floats(raw: Uint8Array, size: 4 | 8, little: boolean): number[] {
  const v = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const n = Math.floor(raw.length / size);
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) out[i] = size === 4 ? v.getFloat32(i * size, little) : v.getFloat64(i * size, little);
  return out;
}

/** Whole numbers of 4 or 8 bytes, the low byte first, as mzML packs them. */
function integers(raw: Uint8Array, size: 4 | 8): number[] {
  const v = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  return Array.from({ length: Math.floor(raw.length / size) }, (_, i) => (size === 4 ? v.getInt32(i * size, true) : v.getInt32(i * size + 4, true) * 2 ** 32 + v.getUint32(i * size, true)));
}

/** Every element `<tag …>…</tag>` (or `<tag …/>`) in `text`: its attributes and inner text. */
function* elements(text: string, tag: string): Generator<{ attrs: string; inner: string }> {
  const re = new RegExp(`<(?:[\\w.-]+:)?${tag}(\\s[^>]*?)?(/?)>`, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m[2] === '/') { yield { attrs: m[1] ?? '', inner: '' }; continue; }
    const close = new RegExp(`</(?:[\\w.-]+:)?${tag}\\s*>`, 'g');
    close.lastIndex = re.lastIndex;
    const end = close.exec(text);
    if (!end) return;
    yield { attrs: m[1] ?? '', inner: text.slice(re.lastIndex, end.index) };
    re.lastIndex = close.lastIndex;
  }
}

const attr = (attrs: string, name: string): string | null => {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(attrs);
  return m ? (m[2] ?? m[3] ?? '') : null;
};
/** Whether a file's word for a scan's polarity ("+", "negative", "Positive Polarity") means positive (1) or negative (-1) ions; 0 for any other. */
const signOf = (said: string): number => (/pos.*neg|neg.*pos|\+ ?[/,&] ?[-−]|[-−] ?[/,&] ?\+/i.test(said.slice(0, 200)) ? 0 : /^\s*(?:\+|pos)/i.test(said) ? 1 : /^\s*(?:[-−]|neg)/i.test(said) ? -1 : 0);
const accessions = (text: string): Set<string> => new Set([...text.matchAll(/accession\s*=\s*["']([^"']+)["']/g)].map((m) => m[1]));

// ---------------------------------------------------------------- mzML

const MZML = { f32: 'MS:1000521', f64: 'MS:1000523', i32: 'MS:1000519', i64: 'MS:1000522', f16: 'MS:1000520', zlib: 'MS:1000574', mz: 'MS:1000514', inten: 'MS:1000515', level: 'MS:1000511', centroid: 'MS:1000127', profile: 'MS:1000128', negative: 'MS:1000129', positive: 'MS:1000130' };
const NUMPRESS = ['MS:1002312', 'MS:1002313', 'MS:1002314', 'MS:1002746', 'MS:1002747', 'MS:1002748'];

/** An mzML file's MS1 spectra; `most` is what all its packed arrays may unpack to together (MAX_UNPACKED_BYTES unless given, as in a test). */
export function readMzml(text: string, most = MAX_UNPACKED_BYTES): ReportData {
  const scans: [number[], number[]][] = [], flags: boolean[] = [], signs: number[] = [], levels: (number | null)[] = [];
  // (parameters kept once in a group at the top and named by the spectra and arrays that have them: MSConvert and others write the usual ones so)
  const groups = new Map<string, string>();
  for (const g of elements(text, 'referenceableParamGroup')) { const id = attr(g.attrs, 'id'); if (id) groups.set(id, g.inner); }
  // (every array of the file unpacks out of one budget: a file of many arrays can't each take the most)
  const budget: UnpackBudget = { left: most };
  const withGroups = (part: string): string => part + [...part.matchAll(/<(?:[\w.-]+:)?referenceableParamGroupRef\s[^<>]*?\bref\s*=\s*["']([^"']+)["']/g)].map((m) => groups.get(m[1]) ?? '').join('');
  for (const sp of elements(text, 'spectrum')) {
    const listAt = sp.inner.search(/<(?:[\w.-]+:)?binaryDataArrayList/);
    const own = listAt >= 0 ? sp.inner.slice(0, listAt) : sp.inner;
    let level: number | null = null, profile: boolean | null = null, sign = 0;
    for (const p of elements(withGroups(own), 'cvParam')) {
      const acc = attr(p.attrs, 'accession');
      if (acc === MZML.level) level = Math.trunc(Number(attr(p.attrs, 'value') || 1));
      else if (acc === MZML.centroid) profile = false;
      else if (acc === MZML.profile) profile = true;
      else if (acc === MZML.positive || acc === MZML.negative) sign = acc === MZML.positive ? 1 : -1;
    }
    levels.push(level);
    if (level !== null && level !== 1) continue;
    const arrays: { mz?: number[]; i?: number[] } = {};
    for (const bda of elements(sp.inner, 'binaryDataArray')) {
      const accs = accessions(withGroups(bda.inner));
      if (NUMPRESS.some((a) => accs.has(a))) throw new ReportReadError("This mzML file is compressed with MS-Numpress, which Chemweave can't read. Convert it again with MSConvert with Numpress switched off.");
      // (another array of the spectrum's, times or charges, is not read)
      if (!accs.has(MZML.mz) && !accs.has(MZML.inten)) continue;
      if (accs.has(MZML.f16)) throw new ReportReadError("This mzML file has 16-bit numbers, which Chemweave can't read. Convert it again with MSConvert with 32-bit or 64-bit numbers.");
      const bin = /<(?:[\w.-]+:)?binary(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w.-]+:)?binary>/.exec(bda.inner);
      let raw = base64Bytes(bin ? bin[1] : '');
      if (accs.has(MZML.zlib) && raw.length) raw = inflate(raw, MAX_ARRAY_BYTES, budget);
      const values = accs.has(MZML.i32) ? integers(raw, 4) : accs.has(MZML.i64) ? integers(raw, 8) : floats(raw, accs.has(MZML.f32) ? 4 : 8, true);
      if (accs.has(MZML.mz)) arrays.mz = values; else if (accs.has(MZML.inten)) arrays.i = values;
    }
    if (arrays.mz && arrays.i) {
      const [m, i, prof] = scanPeaks(arrays.mz, arrays.i, profile);
      scans.push([m, i]);
      flags.push(prof);
      signs.push(sign);
    }
  }
  if (!scans.length && levels.some((l) => l !== null && l !== 1)) throw new ReportReadError('This mzML file has no MS1 spectra (only MS/MS), so no found m/z can be read from it.');
  return spectraResult('mzML', scans, flags, signs);
}

// ---------------------------------------------------------------- mzXML

/** An mzXML file's MS1 spectra; `most` is what all its packed peak lists may unpack to together (MAX_UNPACKED_BYTES unless given, as in a test). */
export function readMzxml(text: string, most = MAX_UNPACKED_BYTES): ReportData {
  const scans: [number[], number[]][] = [], flags: boolean[] = [], signs: number[] = [];
  let levels = 0;
  // each <scan …> start and the <peaks> that follows it (a nested MS/MS scan has its own); an empty
  // scan's <peaks … /> closes itself
  const re = /<(?:[\w.-]+:)?scan(\s[^>]*)?>|<(?:[\w.-]+:)?peaks(?:\s[^>]*?)?\/>|<(?:[\w.-]+:)?peaks(\s[^>]*)?>([\s\S]*?)<\/(?:[\w.-]+:)?peaks>/g;
  let scan = '';
  let m: RegExpExecArray | null;
  const budget: UnpackBudget = { left: most };
  while ((m = re.exec(text))) {
    if (m[3] === undefined && /^<(?:[\w.-]+:)?peaks/.test(m[0])) { levels++; continue; }   // (a scan with no peaks)
    if (m[3] === undefined) { scan = m[1] ?? ''; continue; }
    const pAttrs = m[2] ?? '';
    const level = Math.trunc(Number(attr(scan, 'msLevel') || 1)) || 1;
    levels++;
    if (level !== 1) continue;
    let raw = base64Bytes(m[3]);
    if ((attr(pAttrs, 'compressionType') || 'none').toLowerCase() === 'zlib' && raw.length) raw = inflate(raw, MAX_ARRAY_BYTES, budget);
    const precision = attr(pAttrs, 'precision') ?? '32';
    const order = (attr(pAttrs, 'byteOrder') || 'network').toLowerCase();
    const values = floats(raw, precision === '64' ? 8 : 4, !(order === 'network' || order === 'big'));
    const mz = values.filter((_, k) => k % 2 === 0), inten = values.filter((_, k) => k % 2 === 1);
    const cen = attr(scan, 'centroided');
    const [pm, pi, prof] = scanPeaks(mz, inten, cen === null ? null : !(cen === '1' || cen === 'true'));
    scans.push([pm, pi]);
    flags.push(prof);
    signs.push(signOf(attr(scan, 'polarity') ?? ''));
  }
  if (!scans.length && levels) throw new ReportReadError('This mzXML file has no MS1 scans, so no found m/z can be read from it.');
  return spectraResult('mzXML', scans, flags, signs);
}

// ---------------------------------------------------------------- mzData

export function readMzdata(text: string): ReportData {
  const scans: [number[], number[]][] = [], flags: boolean[] = [], signs: number[] = [];
  for (const sp of elements(text, 'spectrum')) {
    let level = 1, sign = 0;
    for (const inst of elements(sp.inner, 'spectrumInstrument')) {
      const l = attr(inst.attrs, 'msLevel');
      if (l) level = Math.trunc(Number(l));
      for (const q of elements(inst.inner, 'cvParam')) if (/^polarity$/i.test(attr(q.attrs, 'name') ?? '')) sign = signOf(attr(q.attrs, 'value') ?? '');
    }
    const arrays: Record<string, number[]> = {};
    for (const name of ['mzArrayBinary', 'intenArrayBinary']) {
      for (const holder of elements(sp.inner, name)) {
        const d = /<(?:[\w.-]+:)?data(\s[^>]*)?>([\s\S]*?)<\/(?:[\w.-]+:)?data>/.exec(holder.inner);
        if (!d) continue;
        const a = d[1] ?? '';
        arrays[name] = floats(base64Bytes(d[2]), attr(a, 'precision') === '64' ? 8 : 4, (attr(a, 'endian') || 'little').toLowerCase() === 'little');
      }
    }
    if (level === 1 && arrays.mzArrayBinary && arrays.intenArrayBinary) {
      const [m, i, prof] = scanPeaks(arrays.mzArrayBinary, arrays.intenArrayBinary, null);
      scans.push([m, i]);
      flags.push(prof);
      signs.push(sign);
    }
  }
  return spectraResult('mzData', scans, flags, signs);
}

// ---------------------------------------------------------------- MGF

const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g;
const numbersIn = (s: string): number[] => (s.match(NUMBER) ?? []).map(Number);

// (the proton's mass, CODATA 2018: 1.007276 u)
const PROTON = 1.007276;

/** A precursor's charge as an MGF or JCAMP-DX file writes it ("2+", "1-", "2+ and 3+": the highest), signed; 0 when not given. */
function chargeOf(text: string | undefined): number {
  const all = [...(text ?? '').matchAll(/([+-]?)(\d+)([+-]?)/g)].map((m) => Number(m[2]) * ((m[3] || m[1]) === '-' ? -1 : 1));
  return all.reduce((best, z) => (Math.abs(z) > Math.abs(best) ? z : best), 0);
}

/**
 * Whether a spectrum's peaks are a full scan, so its peaks can be the molecular ion: MS level 1, or
 * no precursor given, or a peak well above the precursor's singly charged m/z (an adduct, as a full
 * scan has: the fragments of an MS/MS spectrum all lie below it). An MS/MS spectrum's peaks
 * (MS level 2 or more, or none above its precursor) are fragments, never the molecular ion.
 */
function fullScan(level: number, precursor: number | null, charge: number, mz: number[]): boolean {
  if (level) return level === 1;
  if (precursor === null) return true;
  const z = Math.max(1, Math.abs(charge));
  // ([M+zH]z+ as [M+H]+, or [M−zH]z− as [M−H]−)
  const single = precursor * z + (charge < 0 ? 1 : -1) * (z - 1) * PROTON;
  return mz.some((m) => m > single + 2.5);
}

/**
 * The m/z values of an MGF file: each block's precursor (PEPMASS), and the peaks of a block only
 * when they are a full scan (fullScan: MSLEVEL, PEPMASS and CHARGE say).
 */
export function readMgf(text: string): ReportData {
  const scans: [number[], number[]][] = [], flags: boolean[] = [], extra: number[] = [], signs: number[] = [], extraSigns: number[] = [];
  let from = 0, sign = 0;
  let block: [number, number][] | null = null, precursor: number | null = null, level = 0, charge = 0;
  for (const line of text.split(/\r\n?|\n/)) {
    const s = line.trim(), upper = s.toUpperCase();
    const value = (): string => s.slice(s.indexOf('=') + 1);
    if (upper === 'BEGIN IONS') { block = []; precursor = null; level = 0; charge = 0; sign = 0; from = extra.length; }
    else if (upper === 'END IONS') {
      if (block?.length && fullScan(level, precursor, charge, block.map((b) => b[0]))) { const [m, i, prof] = scanPeaks(block.map((b) => b[0]), block.map((b) => b[1]), null); scans.push([m, i]); flags.push(prof); signs.push(sign); }
      if (block) for (let i = from; i < extra.length; i++) extraSigns[i] = sign;
      block = null;
    } else if (block && upper.startsWith('PEPMASS=')) {
      const n = numbersIn(value());
      if (n.length) { extra.push(n[0]); precursor = n[0]; }
    } else if (block && upper.startsWith('MSLEVEL=')) {
      level = Math.trunc(numbersIn(value())[0] ?? 0);
    } else if (block && upper.startsWith('CHARGE=')) {
      charge = chargeOf(value());
      // ("1+ and 1-" says neither)
      sign = /\+/.test(value()) && /[-−]/.test(value()) ? 0 : Math.sign(charge);
    } else if (block && s && (/\d/.test(s[0]) || s[0] === '.')) {
      const n = numbersIn(s);
      if (n.length >= 2) block.push([n[0], n[1]]);
    }
  }
  const d = spectraResult('MGF', scans, flags, signs);
  if (d.polarity || extraSigns.some(Boolean)) d.polarity = [...(d.polarity ?? d.mz.map(() => 0)), ...extra.map((_x, i) => extraSigns[i] ?? 0)];
  if (extra.length) d.unsure = withoutPeaks(extra, d.mz);
  append(d.mz, extra);
  append(d.intensity, extra.map(() => NaN));
  return d;
}

// ---------------------------------------------------------------- JCAMP-DX

const SQZ: Record<string, number> = {}, DIF: Record<string, number> = {}, DUP: Record<string, number> = {};
'@ABCDEFGHI'.split('').forEach((c, i) => { SQZ[c] = i; });
'abcdefghi'.split('').forEach((c, i) => { SQZ[c] = -(i + 1); });
'%JKLMNOPQR'.split('').forEach((c, i) => { DIF[c] = i; });
'jklmnopqr'.split('').forEach((c, i) => { DIF[c] = -(i + 1); });
'STUVWXYZs'.split('').forEach((c, i) => { DUP[c] = i + 1; });
const ASDF_TOKEN = /[@A-Ia-i%J-Rj-rS-Zs]\d*|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g;
const ASDF_CHARS = /[@A-DF-Ia-df-i%J-Rj-rS-Zs]/;

const signed = (first: number, digits: string): number => Number(`${Math.abs(first)}${digits}`) * (first < 0 ? -1 : 1);

/** A JCAMP-DX line up to its "$$" comment (indexOf, not split: a line of many "$$" makes no list of them). */
function beforeComment(line: string): string {
  const at = line.indexOf('$$');
  return at < 0 ? line : line.slice(0, at);
}

/** A line's first number and an E right after it, with digits and no sign: [all, the number, "E12", what stands after them]. */
const X_THEN_E = /^(\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+))([eE]\d+)(?!\d)(\s?)/;
/** Whether that E is the first Y, squeezed, and no exponent: as the spectrum's first and last X say, or else (numbers with spaces between them are written out) by what stands after it. */
function isSqueezed(m: RegExpExecArray, xs: readonly [number, number] | undefined, rest: string): boolean {
  const among = (v: number): boolean => !!xs && v >= Math.min(...xs) - 1 && v <= Math.max(...xs) + 1;
  const plain = among(Number(m[1])), whole = among(Number(m[1] + m[2]));
  if (plain !== whole) return plain;
  // ("1.50E2" is how a program writes an exponent, one digit before the point, and "102E0" is not; none makes an m/z of a million)
  if (/^\s*[+-]?\d\.\d/.test(m[1])) return Math.abs(Number(m[1] + m[2])) > 1e6;
  return !m[3] || !/^\s*[+-]?[\d.]/.test(rest);
}

/** One line of JCAMP-DX XYDATA in AFFN or ASDF form: its numbers (X first), and whether it ended in DIF form (the next line's first Y is then a check value). */
export function decodeAsdfLine(line: string, xs?: readonly [number, number]): [number[], boolean] {
  // (the X stands first, as a plain number: an E or e right after it is the first Y, squeezed, "150.0E12K4" is 150 and 512. One with a sign after it is an
  // exponent's, and so is one that gives an X among the spectrum's own, `xs`, where the number before it is none)
  const x = X_THEN_E.exec(line);
  if (x && isSqueezed(x, xs, line.slice(x[0].length))) line = `${x[1]} ${line.slice(x[1].length)}`;
  const values: number[] = [];
  let lastKind = '', lastDelta = 0;
  for (const tok of line.match(ASDF_TOKEN) ?? []) {
    const c = tok[0];
    if (c in SQZ) { values.push(signed(SQZ[c], tok.slice(1))); lastKind = 'sqz'; }
    else if (c in DIF) { const d = signed(DIF[c], tok.slice(1)); values.push((values.length ? values[values.length - 1] : 0) + d); lastKind = 'dif'; lastDelta = d; }
    else if (c in DUP) {
      const count = Number(`${DUP[c]}${tok.slice(1)}`);
      if (count > MAX_POINTS || values.length + count > MAX_POINTS) throw new ReportReadError('This JCAMP-DX file is damaged (a repeat count is far too large).');
      for (let k = 0; k < count - 1; k++) {
        if (lastKind === 'dif') values.push(values[values.length - 1] + lastDelta);
        else if (values.length) values.push(values[values.length - 1]);
      }
    } else { values.push(Number(tok)); lastKind = 'affn'; }
  }
  return [values, lastKind === 'dif'];
}

const firstNumber = (text: string | undefined, fallback: number | null = null): number | null => { const m = (text ?? '').match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/); return m ? Number(m[0]) : fallback; };

export function readJcamp(text: string): ReportData {
  const scans: [number[], number[]][] = [], flags: boolean[] = [], extra: number[] = [];
  let labels: Record<string, string> = {};
  let mode = '', rows: number[] = [], xy: number[] = [], xsFirst: number[] = [], checkNext = false, fragmentsOnly = false;
  /** Whether the block's numbers are packed (ASDF): a line of it may have an E as its only letter. */
  let packed = false;
  // the block's MS/MS labels, however they are written ("##.MS LEVEL", "##$PRECURSOR M/Z"…), kept by their letters
  let ms: Record<string, string> = {};
  // an MS/MS spectrum gives its precursor; its peaks only when they are a full scan (fullScan)
  const keep = (m: number[], i: number[], prof: boolean): void => {
    const precursor = firstNumber(ms.PRECURSORMZ ?? ms.PRECURSORMASS ?? ms.PEPMASS);
    if (precursor !== null && !extra.includes(precursor)) extra.push(precursor);
    if (!fullScan(Math.trunc(firstNumber(ms.MSLEVEL, 0) ?? 0), precursor, chargeOf(ms.PRECURSORCHARGE ?? ms.CHARGE), m)) { fragmentsOnly = true; return; }
    scans.push([m, i]); flags.push(prof);
  };
  const finish = (): void => {
    let xf = firstNumber(labels.XFACTOR, 1) || 1, yf = firstNumber(labels.YFACTOR, 1) || 1;
    const factors = numbersIn(labels.FACTOR ?? '');
    if (mode === 'pairs' && rows.length) {
      if (factors.length >= 2 && !('XFACTOR' in labels)) [xf, yf] = factors;
      const n = Math.floor(rows.length / 2);
      const [m, i, prof] = scanPeaks(Array.from({ length: n }, (_, k) => rows[2 * k] * xf), Array.from({ length: n }, (_, k) => rows[2 * k + 1] * yf), null);
      keep(m, i, prof);
    } else if (mode === 'xydata' && xy.length) {
      const first = firstNumber(labels.FIRSTX), last = firstNumber(labels.LASTX), np = firstNumber(labels.NPOINTS);
      const n = xy.length;
      let x: number[];
      if (first !== null && last !== null && n > 1) {
        const count = np && Math.trunc(np) === n ? Math.trunc(np) : n;
        x = Array.from({ length: count }, (_, k) => first + ((last - first) * k) / (count - 1));
      } else if (xsFirst.length) {
        const delta = firstNumber(labels.DELTAX, 1) ?? 1;
        x = Array.from({ length: n }, (_, k) => xsFirst[0] * xf + k * delta);
      } else x = Array.from({ length: n }, (_, k) => k);
      const [m, i, prof] = scanPeaks(x.slice(0, n), xy.map((v) => v * yf), true);
      keep(m, i, prof);
    }
    mode = ''; rows = []; xy = []; xsFirst = [];
  };
  /** The first and last X as its lines have them (before the factor), when the labels give them. */
  const range = (): [number, number] | undefined => {
    const first = firstNumber(labels.FIRSTX), last = firstNumber(labels.LASTX), xf = firstNumber(labels.XFACTOR, 1) || 1;
    return first === null || last === null ? undefined : [first / xf, last / xf];
  };
  for (const line of text.split(/\r\n?|\n/)) {
    const s = line.trim();
    if (s.startsWith('$$')) continue;
    if (s.startsWith('##')) {
      const eq = s.indexOf('=');
      const label = (eq >= 0 ? s.slice(2, eq) : s.slice(2)).trim().toUpperCase();
      const value = beforeComment(eq >= 0 ? s.slice(eq + 1) : '').trim();
      if (['PEAK TABLE', 'XYPOINTS', 'DATA TABLE', 'XYDATA', 'END', 'PAGE', 'TITLE'].includes(label)) finish();
      const compact = value.toUpperCase().replace(/ /g, '');
      if (label === 'PEAK TABLE' || label === 'XYPOINTS' || (label === 'DATA TABLE' && compact.includes('XY..XY'))) mode = 'pairs';
      else if ((label === 'XYDATA' || label === 'DATA TABLE') && compact.includes('Y..Y')) { mode = 'xydata'; checkNext = packed = false; }
      else if (label === 'TITLE' || label === 'END') { labels = {}; ms = {}; }   // (a block starts afresh)
      labels[label] = value;
      const letters = label.replace(/[^A-Z]/g, '');
      if (['MSLEVEL', 'PRECURSORMZ', 'PRECURSORMASS', 'PEPMASS', 'PRECURSORCHARGE', 'CHARGE'].includes(letters)) ms[letters] = value;
      continue;
    }
    // (a comment after the data on a line, "$$ …", is not data)
    const data = beforeComment(s).trim();
    if (mode === 'pairs') append(rows, numbersIn(data));
    else if (mode === 'xydata' && data) {
      const e = X_THEN_E.exec(data), xs = e ? range() : undefined;
      const [values, endsDif] = (packed ||= ASDF_CHARS.test(data) || /[eE]\d+[eE]\d/.test(data) || (!!e && !!xs && isSqueezed(e, xs, data.slice(e[0].length)))) ? decodeAsdfLine(data, xs) : [numbersIn(data), false];
      if (!values.length) continue;
      xsFirst.push(values[0]);
      let ys = values.slice(1);
      if (checkNext && ys.length) ys = ys.slice(1);
      append(xy, ys);
      if (xy.length > MAX_POINTS) throw new ReportReadError('This JCAMP-DX file has too many points to read here.');
      checkNext = endsDif;
    }
  }
  finish();
  if (!scans.length && !extra.length) throw new ReportReadError(fragmentsOnly ? 'This JCAMP-DX file holds only MS/MS spectra (fragment peaks), with no precursor m/z to read.' : 'No mass spectrum (peak table or XYDATA) was found in this JCAMP-DX file.');
  const d = spectraResult('JCAMP-DX', scans, flags);
  // (the m/z an instrument was set to is as often the calculated one)
  if (extra.length) d.unsure = withoutPeaks(extra, d.mz);
  append(d.mz, extra);
  append(d.intensity, extra.map(() => NaN));
  return d;
}

// ---------------------------------------------------------------- netCDF (ANDI-MS)

const NC_TYPES: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 4, 6: 8 };
const STREAMING = 0xffffffff;

/** A classic (or 64-bit offset) netCDF file's global attributes and numeric variables (just what ANDI-MS files need). */
export function readNetcdfVariables(content: Uint8Array): [Record<string, unknown>, Map<string, [number[], Record<string, unknown>]>] {
  if (!(content[0] === 0x43 && content[1] === 0x44 && content[2] === 0x46) || ![1, 2].includes(content[3])) {
    throw new ReportReadError('This .cdf file is not a classic netCDF file (netCDF-4/HDF5 files can’t be read). Export it again as ANDI-MS (netCDF 3).');
  }
  const v = new DataView(content.buffer, content.byteOffset, content.byteLength);
  const offset64 = content[3] === 2;
  let pos = 4;
  const u32 = (): number => { const x = v.getUint32(pos, false); pos += 4; return x; };
  const off = (): number => { if (offset64) { const hi = v.getUint32(pos, false), lo = v.getUint32(pos + 4, false); pos += 8; return hi * 2 ** 32 + lo; } return u32(); };
  const name = (): string => { const n = u32(); const t = new TextDecoder().decode(content.subarray(pos, pos + n)); pos += Math.ceil(n / 4) * 4; return t; };
  const read = (type: number, n: number, at: number): number[] => {
    const out: number[] = [];
    const size = NC_TYPES[type];
    for (let k = 0; k < n; k++) {
      const p = at + k * size;
      out.push(type === 1 ? v.getInt8(p) : type === 3 ? v.getInt16(p, false) : type === 4 ? v.getInt32(p, false) : type === 5 ? v.getFloat32(p, false) : v.getFloat64(p, false));
    }
    return out;
  };
  const values = (type: number, n: number): unknown => {
    const size = NC_TYPES[type];
    if (!size) throw new ReportReadError('This netCDF file is damaged (an attribute has an unknown type).');
    let got: unknown;
    if (type === 2) got = trimEndChars(new TextDecoder().decode(content.subarray(pos, pos + n)), '\0');
    else got = read(type, n, pos);
    pos += Math.ceil((n * size) / 4) * 4;
    return got;
  };
  const attributes = (): Record<string, unknown> => {
    const tag = u32(), n = u32();
    const out: Record<string, unknown> = {};
    if (tag === 0 && n === 0) return out;
    for (let k = 0; k < n; k++) { const nm = name(); const type = u32(), count = u32(); out[nm] = values(type, count); }
    return out;
  };
  let numrecs = u32();
  let tag = u32(), n = u32();
  const dims: [string, number][] = [];
  for (let k = 0; k < (tag ? n : 0); k++) dims.push([name(), u32()]);
  const gatts = attributes();
  tag = u32(); n = u32();
  const specs: { name: string; dimids: number[]; atts: Record<string, unknown>; type: number; vsize: number; begin: number }[] = [];
  for (let k = 0; k < (tag ? n : 0); k++) {
    const nm = name();
    const nd = u32();
    const dimids = Array.from({ length: nd }, () => u32());
    const atts = attributes();
    const type = u32(), vsize = u32(), begin = off();
    specs.push({ name: nm, dimids, atts, type, vsize, begin });
  }
  for (const s of specs) if (!NC_TYPES[s.type] || s.dimids.some((d) => d < 0 || d >= dims.length)) throw new ReportReadError('This netCDF file is damaged (a variable has an unknown type or dimension).');
  const recordVars = specs.filter((s) => s.dimids.length && dims[s.dimids[0]][1] === 0);
  let recsize = recordVars.reduce((a, s) => a + s.vsize, 0);
  if (recordVars.length === 1) recsize = NC_TYPES[recordVars[0].type] * recordVars[0].dimids.slice(1).reduce((a, d) => a * dims[d][1], 1);
  if (recordVars.length) {
    const first = recordVars.reduce((a, s) => Math.min(a, s.begin), Infinity);
    const fit = recsize > 0 && first < content.length ? Math.floor((content.length - first) / recsize) : 0;
    numrecs = numrecs === STREAMING ? fit : Math.min(numrecs, Math.max(0, fit));
  }
  const out = new Map<string, [number[], Record<string, unknown>]>();
  for (const s of specs) {
    if (s.type === 2) continue;
    const size = NC_TYPES[s.type];
    const shape = s.dimids.map((d) => dims[d][1]);
    let arr: number[];
    if (shape.length && shape[0] === 0) {
      const per = shape.slice(1).reduce((a, b) => a * b, 1);
      if (numrecs && (per * size > recsize || s.begin + (numrecs - 1) * recsize + per * size > content.length)) throw new ReportReadError('This netCDF file is damaged (its records don’t fit).');
      arr = [];
      // budget: no more records than the file has room for (fit, above)
      if (per) for (let k = 0; k < numrecs; k++) append(arr, read(s.type, per, s.begin + k * recsize));
    } else {
      const count = shape.reduce((a, b) => a * b, 1);
      if (s.begin + count * size > content.length) throw new ReportReadError('This netCDF file is damaged (a variable is cut off).');
      arr = read(s.type, count, s.begin);
    }
    out.set(s.name, [arr, s.atts]);
  }
  return [gatts, out];
}

export function readNetcdf(content: Uint8Array): ReportData {
  const [gatts, vars] = readNetcdfVariables(content);
  for (const key of ['mass_values', 'intensity_values', 'scan_index']) if (!vars.has(key)) throw new ReportReadError(`This netCDF file is not an ANDI-MS mass spectrum (it has no ${key}).`);
  const scaled = (key: string): number[] => {
    const [arr, atts] = vars.get(key)!;
    const sf = atts.scale_factor;
    const f = Array.isArray(sf) && sf.length ? Number(sf[0]) : null;
    return f !== null ? arr.map((x) => x * f) : arr;
  };
  let mz = scaled('mass_values'), inten = scaled('intensity_values');
  // (each m/z has its intensity: in a damaged file with more of one, those without the other are no points)
  const points = Math.min(mz.length, inten.length);
  if (mz.length !== inten.length) { mz = mz.slice(0, points); inten = inten.slice(0, points); }
  // (a scan whose start is no place in the list is left out: taken from the first point, it would count another's peaks twice)
  const starts = vars.get('scan_index')![0].map((n) => (Number.isFinite(n) && n >= 0 ? Math.min(points, Math.trunc(n)) : null));
  const given = vars.get('point_count')?.[0];
  const spans = starts.flatMap((start, k): [number, number][] => {
    if (start === null) return [];
    let next = k + 1;
    if (!given) while (next < starts.length && starts[next] === null) next++;
    const n = given ? given[k] : (starts[next] ?? points) - start;
    return [[start, Math.min(points, start + (Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 0))]];
  });
  const kind = String(gatts.experiment_type ?? '').toLowerCase();
  const profile = kind.includes('continuum') || kind.includes('profile') ? true : kind.includes('centroid') ? false : null;
  // (each point belongs to one scan: a damaged file's scans that name the same ones over and over would take minutes)
  const named = spans.reduce((n, [start, end]) => n + end - start, 0);
  if (named > 2 * points) throw new ReportReadError('This netCDF file is damaged (its scans overlap).');
  const scans: [number[], number[]][] = [], flags: boolean[] = [];
  // (a point named by two scans is the first one's)
  let taken = 0;
  const inOrder = spans.every(([start], k) => !k || start >= spans[k - 1][0]);
  spans.forEach(([from, end]) => {
    const start = inOrder ? Math.min(end, Math.max(from, taken)) : from;
    taken = Math.max(taken, end);
    const [m, i, prof] = scanPeaks(mz.slice(start, end), inten.slice(start, end), profile);
    scans.push([m, i]); flags.push(prof);
  });
  const sign = signOf(String(gatts.test_ionization_polarity ?? ''));
  return spectraResult('netCDF (ANDI-MS)', scans, flags, scans.map(() => sign));
}

// ---------------------------------------------------------------- text reports

// (nor after a comma or colon, but one right after a mass's name: "Found m/z,137.0599", "Found [M+H]+:137.0599"; not after
// another setting's or sample's, "Capillary Temperature:275.000", nor the thousands of a quoted number, "1,137.0599")
const MASS_WORD = /m\/z|\bmass\b|\bfound\b|\bcalc|\bmeas|\bobs|\btheor|\bexpected\b|\bpredicted\b|\bexp\.|\bM\s?[+−-]/i;
const MZ_TEXT = guarded(/(\d{2,4}\.\d{3,7})(?!\d|\.\d|\s*%)/g, (m, s) => m.index === 0 || (/[,:]/.test(s[m.index - 1])
  ? /[A-Za-z)\]"+⁺⁻−-]\d{0,3}$/.test(s.slice(Math.max(0, m.index - 5), m.index - 1)) && !(s[m.index - 1] === ',' && /"\d{1,3}$/.test(s.slice(Math.max(0, m.index - 5), m.index - 1)))
    && MASS_WORD.test(s.slice(Math.max(0, m.index - 60), m.index - 1).split(/[,;\t|]|\s{2,}/).pop()!)
  : !/[\w./+-]/.test(s[m.index - 1])));
/** The m/z numbers of a line or a cell. (Most lines and cells of a long report have none, which a plain look tells in much less time.) */
const mzIn = (text: string): RegExpExecArray[] => (/\d\d\.\d{3}/.test(text) ? [...text.matchAll(MZ_TEXT)] : []);
/** The first plausible m/z of a cell, which is most often nothing but the number. */
const mzOfCell = (cell: string): number | undefined => (/^\d{2,4}\.\d{3,7}$/.test(cell) ? [Number(cell)] : mzIn(cell).map((m) => Number(m[1]))).find(inRange);
const CALC_WORDS = String.raw`(?:calc(?:ulated|['’]?d)?\.?|theor(?:etical|y|\.)?|theo\.?|expected|predicted(?!\s+(?:formula|composition))|pred\.?|exact\s+mass|computed|required|requires|target|tgt\.?|simulated|sim\.|reference|ref\.?)(?![A-Za-z])(?:\s+(?:accurate|exact|monoisotopic)\s+(?:mass|m/z)(?![A-Za-z]))?`;
const FOUND_WORDS = String.raw`(?:found(?:\s{1,3}at(?=\s{1,3}(?:m/z|mass)))?|meas(?:ured|\.)?|observed|obsd\.?|obs\.?|experimental|exptl?\.?|exp\.?|detected|act(?:ual|\.)|accurate\s+(?:mass|m/z))(?![A-Za-z])(?:\s+(?:exact|accurate|monoisotopic)\s+(?:mass|m/z)(?![A-Za-z]))?`;
/** FOUND_WORDS in a column's name: "Found At RT" is a retention time's. */
const FOUND_COLUMN = String.raw`(?!found\s{1,3}at\s{1,3}rt(?![A-Za-z]))${FOUND_WORDS}`;
/** A pattern made of the words above. */
const ofWords = (pattern: string, ok: Parameters<typeof guarded>[1]): ReturnType<typeof guarded> => guarded(new RegExp(pattern, 'gi'), ok);
/**
 * Whether a word above speaks of a mass: the short ones are names of samples and settings too ("Expt 3", "Tgt: aspirin", "Pred. formula",
 * "Spectrum computed from scans 10-20"), and say so only right beside "m/z" or "mass".
 */
function speaksOfMass(m: RegExpExecArray, s: string): boolean {
  const word = /^(?:pred(?!i)|tgt|computed|expt(?!l)|sim(?:ulated)?|ref(?:erence)?|act(?:ual)?)\.?/i.exec(m[0])?.[0];
  if (word === undefined) return true;
  const after = s.slice(m.index + word.length, m.index + word.length + 30);
  return /^\s*(?:[([]\s*)?(?:ion\s+|(?:accurate|exact|monoisotopic)\s+)?(?:m\/z|mass|m\.z\.|\[M)/i.test(after)
    || (/(?:m\/z|mass|m\.z\.)(?:\s?[([,])?\s?$/i.test(s.slice(Math.max(0, m.index - 8), m.index)) && !/^[\s#-]{0,3}\d{1,3}(?!\d|[.,]\d)/.test(after));
}
// (a keyword does not start inside a word, nor "m/z" or "mass" after a slash)
const KEYWORD = ofWords(`(?<calc>${CALC_WORDS})|(?<found>${FOUND_WORDS})`, (m, s) => (m.index === 0 || !/[A-Za-z]/.test(s[m.index - 1])) && speaksOfMass(m, s));
// (a word before a number, name or time of its own, "Exp. No.", "Obs. date", names no mass)
const NOT_NUMBERED = String.raw`(?!\.?\s*(?:#|(?:nos?|nr|num|number|id|date|run|code)(?![A-Za-z])))`;
// ("Exp" alone, or a column's space before "m/z", may be the experiment's number as well as the experimental mass: see expColumns)
// ("Exact m/z" is the calculated one beside another mass, and alone the masses of a peak list: see expColumns)
const HEADER_MASS = ofWords(
  `(?<exact>(?:exact\\s+(?:m/z|m\\.z\\.)|monoisotopic\\s+(?:m/z|m\\.z\\.|mass))(?![\\w/]))|(?<exp>expt?\\.?(?![A-Za-z])${NOT_NUMBERED}(?!\\.?[^\\S\\t]?(?:ion\\s+|exact\\s+|accurate\\s+)?(?:m/z|mass)))|(?<calc>${CALC_WORDS}${NOT_NUMBERED}\\s*(?:ion\\s+)?(?:m/z|mass|m\\.z\\.)?)|(?<meas>${FOUND_COLUMN}${NOT_NUMBERED}\\s*(?:ion\\s+)?(?:m/z|mass)?)|` +
  String.raw`(?<plain>(?:m/z|mass|m\.z\.)(?![\w/])(?!\s*(?:error|accuracy|diff|defect|range|spectr|tolerance|window|resolution|shift|delta)))`, (m, s) => (m.index === 0 || !(m.groups!.plain === undefined ? /[A-Za-z]/ : /[\w/]/).test(s[m.index - 1])) && (m.groups!.exp !== undefined || speaksOfMass(m, s))
  // (a "Nominal mass" or an "Average mass" is no m/z that was measured, nor the other of an "Exact m/z")
  && !(m.groups!.plain !== undefined && /\b(?:nominal|integer|average|avg\.?|molar)[ \t]{0,3}$/i.test(s.slice(Math.max(0, m.index - 12), m.index))));
const COLUMN_WORDS = /abund|intens|\bint\.?\b|formula|ppm|mda|\bdiff|error|\berr\b|\bdbe\b|\brdb|score|composition|\bion\b|height|area|delta|i-fit|relative|\brel\b|%|\bres\b|charge|adduct|species|\bz\b/i;

const inRange = (v: number): boolean => v >= MZ_RANGE[0] && v <= MZ_RANGE[1];
const groupOf = (m: RegExpMatchArray): string => Object.entries(m.groups ?? {}).find(([, x]) => x !== undefined)?.[0] ?? '';

// a table's intensity column (and, with scores and signals, the columns of other values a text table's header names)
/** A column of errors, whose name may have a "%" or "relative" as an intensity's does: "Deviation (%)", "Relative error (ppm)". */
const ERROR_HEADER = /err|diff|dev|delta|Δ|ppm|mda\b/i;
const INTENSITY_HEADER = /^\s*(?:I|RA)\s*$|intens|abund|\bint\b|\bint\.|counts|height|area|\by\b|relative|\brel\b|%/i;
// INTENSITY_HEADER's words plus score and signal; keep the two in step.
const VALUE_WORDS = /intens|abund|\bint\b|\bint\.|counts|height|area|\by\b|relative|\brel\b|%|\bscore|\bsignal/gi;

/** Columns of a header set apart by single spaces that all have m/z before their word: "m/z calcd m/z exp." */
const WORD_LAST = ofWords(String.raw`((?:m/z|mass|m\.z\.) (?:${CALC_WORDS}|${FOUND_COLUMN})),? (?:m/z|mass|m\.z\.) (?:${CALC_WORDS}|${FOUND_COLUMN})(?! ?(?:ion )?(?:m/z|mass))`, (m, s) => m.index === 0 || !/[\w/]/.test(s[m.index - 1]));

/** The mass column names of one header cell: "m/z exp." is one column, as "m/z (exp.)" is, of the kind its second word says. */
function cellNames(cell: string): [number, number, string][] {
  // (a heading of known words only is told by all of them, in whatever order)
  const kind = headingKind(cell);
  if (kind) return [[cell.length - cell.trimStart().length, cell.trimEnd().length, kind]];
  // ("Average_mass", as a program's column is named)
  const names = rawNames(cell.replace(/_/g, ' '));
  // ("Calculated mass, m/z": the unit after it says nothing of its own)
  if (names.length === 2 && names[1][2] === 'plain' && names[0][2] !== 'plain' && /^\s*(?:,\s*)?$/.test(cell.slice(names[0][1], names[1][0])) && !cell.slice(names[1][1]).trim()) return [[names[0][0], names[1][1], names[0][2] === 'exp' ? 'soft' : names[0][2]]];
  if (names.length !== 2 || names[0][2] !== 'plain' || names[1][2] === 'plain' || !/^[\s,:_"-]*$/.test(cell.slice(names[0][1], names[1][0]))) return names;
  return [[names[0][0], names[1][1], names[1][2] === 'exp' ? 'soft' : names[1][2]]];
}

/** The words of a calculated and a measured mass, sorted. */
const WORD_PAIRS: Record<string, true> = { 'accurate,calc': true, 'calc,exp': true, 'calc,meas': true, 'calc,soft': true };

/** Names of single spaces with the word after one m/z and before the other, "m/z found Calc. m/z", as the two columns they are. */
function oneEach(names: [number, number, string][], text: string): [number, number, string][] {
  if (names.length !== 3) return names;
  const at = names[0][2] === 'plain' ? 0 : names[1][2] === 'plain' ? 1 : -1, word = names[at + 1], other = names[at ? 0 : 2];
  const hasMass = ([a, b]: [number, number, string]): boolean => /m\/z|mass|m\.z\./i.test(text.slice(a, b));
  if (at < 0 || !word || hasMass(word) || !hasMass(other) || text.slice(names[at][1], word[0]) !== ' ' || !([word[2], other[2]].sort().join() in WORD_PAIRS)) return names;
  const one: [number, number, string] = [names[at][0], word[1], word[2] === 'exp' ? 'soft' : word[2]];
  return at ? [other, one] : [one, other];
}

/** The mass column names in a header line (or in one that is only a heading, `lone`): each cell on its own where tabs or wide spaces set them apart, or where every m/z has its word after it. */
export function massNames(text: string, lone = false): [number, number, string][] {
  // (every name has a letter: a row of numbers, most of a long report, is not looked through)
  if (!/[a-z]/i.test(text)) return [];
  if (lone && headingKind(text)) return cellNames(text);
  const out: [number, number, string][] = [];
  const add = (from: number, to: number, names: typeof cellNames) => { for (const [a, b, kind] of names(text.slice(from, to))) out.push([from + a, from + b, kind]); };
  const gaps = [...text.matchAll(/\t\s*|\s{2,}(?![\s(])/g)].filter((m) => m.index > 0 && m.index + m[0].length < text.length);
  if (gaps.length) {
    let from = 0;
    for (const m of gaps) { add(from, m.index, cellNames); from = m.index + m[0].length; }
    add(from, text.length, cellNames);
    // (a wide space inside a name, "Calculated  m/z    Found  m/z", makes more names of it than there are columns)
    const all = rawNames(text), both = (names: [number, number, string][]): boolean => names.some(([, , k]) => k === 'calc') && names.some(([, , k]) => k === 'meas' || k === 'soft' || k === 'accurate');
    if (all.length < out.length && both(all)) return all;
    // ("m/z  calcd  m/z  exp.": each m/z and the word after it are one column)
    if (out.length === 4 && out[0][2] === 'plain' && out[2][2] === 'plain' && [out[1][2], out[3][2]].sort().join() in WORD_PAIRS) return [0, 2].map((i) => [out[i][0], out[i + 1][1], out[i + 1][2] === 'exp' ? 'soft' : out[i + 1][2]]);
    return out;
  }
  const two = text.matchAll(WORD_LAST).next().value;
  if (!two) return oneEach(rawNames(text), text);
  const second = two.index + two[1].length, end = two.index + two[0].length;
  add(0, two.index, rawNames);
  add(two.index, second, cellNames);
  add(second, end, cellNames);
  add(end, text.length, rawNames);
  return out;
}

const ACCURATE = /^(?:accurate|exact)\s/i;
/**
 * The mass column names in a text, in order: [start, end, "calc" | "meas" | "soft" | "exact" | "plain" | "exp"].
 * "m/z (found)" or "Mass [calc.]" is one column, of the kind its word in brackets says, and "Calculated Mass (m/z)" one, of the kind its first word says.
 */
function rawNames(text: string): [number, number, string][] {
  const ms = [...text.matchAll(HEADER_MASS)];
  const out: [number, number, string][] = [];
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i], next = ms[i + 1], start = m.index ?? 0;
    const kind = groupOf(m), end = start + m[0].length;
    if (kind === 'plain' && next && groupOf(next) !== 'plain' && /^\s*[([]\s*$/.test(text.slice(end, next.index ?? 0))) {
      out.push([start, (next.index ?? 0) + next[0].length, groupOf(next) === 'exp' ? 'soft' : groupOf(next)]);
      i++;
    } else if (next && ACCURATE.test(m[0]) && ['calc', 'meas', 'exp'].includes(groupOf(next)) && /^\s*[([]\s*$/.test(text.slice(end, next.index ?? 0)) && /^\s*[)\]]/.test(text.slice((next.index ?? 0) + next[0].length))) {
      // ("Accurate m/z (meas.)", "Exact mass (found)": the word in brackets says which)
      out.push([start, (next.index ?? 0) + next[0].length, groupOf(next) === 'exp' ? 'soft' : groupOf(next)]);
      i++;
    } else if (next && groupOf(next) === 'plain' && /^\s*[([]\s*$/.test(text.slice(end, next.index ?? 0)) && /^\s*[)\]]/.test(text.slice((next.index ?? 0) + next[0].length))) {
      out.push([start, (next.index ?? 0) + next[0].length, kind === 'exp' ? 'soft' : kind]);
      i++;
    } else out.push([start, end, kind === 'meas' && /^(?:expt?\.?\s|accurate\s)/i.test(m[0]) ? (/^a/i.test(m[0]) ? 'accurate' : 'soft') : kind]);
  }
  return out;
}

/**
 * A header's mass columns with "Exp" settled: the measured mass beside a calculated one ("Theory, Exp."), and an
 * experiment's number (null) with no other mass column to go with it, or with one that is measured already ("Exp., m/z, Intensity").
 * An "Exp. m/z" ('soft') is the measured one, or the calculated one beside another that says it was measured; beside a
 * plain "m/z" or another of its kind, with none that is calculated, either may be the measured one: both are "doubt".
 * And with "Exact m/z" settled: calculated beside a measured, an "Exp." or a plain m/z, plain with none.
 */
function expColumns(of: (string | null)[]): (string | null)[] {
  // (an "Accurate mass" is the measured one beside a plain "m/z" too)
  const other = of.includes('meas') ? 'soft' : of.includes('soft') ? 'soft' : 'meas', names = of.map((k) => (k === 'accurate' ? other : k));
  const has = (k: string): boolean => names.includes(k), hasCalc = has('calc') || has('exact');
  const open = has('soft') && !has('meas') && (has('plain') || names.indexOf('soft') !== names.lastIndexOf('soft')) && !hasCalc;
  const named = names.map((k) => (k === 'soft' ? (has('meas') ? 'calc' : open ? 'doubt' : 'meas') : k === 'plain' && open ? 'doubt' : k));
  const exact = ['meas', 'plain', 'exp', 'doubt'].some((k) => named.includes(k)) ? 'calc' : 'plain', kinds = named.map((k) => (k === 'exact' ? exact : k));
  const mass = kinds.includes('calc') && !kinds.includes('meas') && !kinds.includes('plain');
  return kinds.map((k) => (k === 'exp' ? (mass ? 'meas' : null) : k));
}

/** The mass names of a table header line (massNames), without an experiment's number. */
function headerNames(line: string): [number, number, string][] {
  const names = massNames(line), kinds = expColumns(names.map(([, , k]) => k));
  return names.flatMap(([a, b], i): [number, number, string][] => (kinds[i] ? [[a, b, kinds[i]!]] : []));
}

/** The mass columns of a table header, in order ("calc", "meas", or "doubt": either); null when `line` is not a header. */
export function headerColumns(line: string): string[] | null {
  if (!/[A-Za-z]/.test(line) || (/\d\d\.\d{3}/.test(line) && !line.matchAll(MZ_TEXT).next().done)) return null;
  const found = headerNames(line).map(([, , k]) => k);
  if (!found.length) return null;
  const rest = line.replace(HEADER_MASS, ' ');
  if (!COLUMN_WORDS.test(rest) && found.length < 2) return null;
  const hasMeas = found.includes('meas');
  return found.map((k) => (k === 'plain' ? (hasMeas ? 'calc' : 'meas') : k));
}

/**
 * The kind of each column of a table header: "calc" or "meas" for its m/z columns (as headerColumns
 * says, in the same order), null for the others. Its columns are set apart by tabs or two or more
 * spaces; else (text pasted from a PDF) told by its words: each run of words of other values
 * (intensity, area, score…) before, between or after the m/z names is one column. Null when its
 * columns can't be told (and for an axis title, "Counts vs. m/z").
 */
function headerKinds(line: string, mass: string[]): (string | null)[] | null {
  const cells = wideCells(line);
  if (cells.length >= 2) {
    const found = expColumns(cells.map((c) => { const n = cellNames(c); return n.length > 1 ? 'many' : n[0]?.[2] ?? null; })).map((k) => (k === 'many' ? 2 : k ? 1 : 0));
    if (found.some((n) => n > 1) || found.filter((n) => n === 1).length !== mass.length) return null;
    let k = 0;
    return found.map((n) => (n ? mass[k++] : null));
  }
  if (/\bvs\b|\bversus\b/i.test(line)) return null;
  const names = headerNames(line);
  if (names.length !== mass.length) return null;
  const marks: [number, string | null][] = names.map(([start], k) => [start, mass[k]]);
  for (const m of line.matchAll(VALUE_WORDS)) {
    const at = m.index ?? 0;
    if (!names.some(([start, end]) => at >= start && at < end)) marks.push([at, null]);
  }
  marks.sort((x, y) => x[0] - y[0]);
  const kinds: (string | null)[] = [];
  for (const [, k] of marks) if (k !== null || kinds[kinds.length - 1] !== null || !kinds.length) kinds.push(k);
  return kinds.length > mass.length ? kinds : null;
}

/** Whether a header set apart by single spaces has a retention time's column before one of its masses', 'beside' where another that holds small decimals is there too, such as a concentration. */
function timeBefore(line: string): '' | 'alone' | 'beside' {
  if (line.length > 300 || wideCells(line).length > 1) return '';
  const names = headerNames(line), last = names[names.length - 1]?.[0] ?? 0;
  const others = [...line.slice(0, last).matchAll(/[A-Za-z]+/g)].filter((m) => !names.some(([a, b]) => m.index >= a && m.index < b)).map((m) => m[0].toLowerCase());
  return !others.some((w) => /^(?:rt|retention|time)$/.test(w)) ? '' : !others.some((w) => /^(?:conc|concentration|amount|dilution|factor|volume|weight|purity|score|width|start|end|error|ppm|mda|diff|difference|deviation|ratio|mg|ml|ug|mm|um|ng)$/.test(w)) ? 'alone' : 'beside';
}

/** The cells of a line set apart by tabs or two or more spaces. */
const wideCells = (line: string): string[] => line.trim().split(/\t|\s{2,}/);
/** The cells of a line set apart by any of these, commas or semicolons; a row of numbers also by single spaces. */
const numberCells = (line: string): string[] => { const cells = line.trim().split(/\t|\s{2,}|[;,]/); return cells.length > 1 || /[a-z]/i.test(line.replace(/\de[+-]?\d/gi, '')) && !/\d\.\d{3}/.test(line) ? cells : line.trim().split(/\s+/); };

/** A row's cells, when it has `n` of them (set apart by tabs or two or more spaces, or by single spaces); else null. */
function rowCells(line: string, n: number): string[] | null {
  const wide = line.trim().split(/\t|\s{2,}/);
  if (wide.length === n) return wide;
  const narrow = line.trim().split(/\s+/);
  return narrow.length === n ? narrow : null;
}

/** For each number of a line of running text: "calc" or "found" after the nearest such word before it, else "". */
function labeled(line: string, numbers: [number, number][], hasFound: () => boolean = () => false): string[] {
  if (!/[A-Za-z]/.test(line)) return numbers.map(() => '');
  let words = [...line.matchAll(KEYWORD)];
  // ("Calcd for [M+H]+ accurate mass 166.0863", "Found (exact mass)": "accurate" and "exact" say nothing against the word before them, but for a number between)
  words = words.filter((w, k) => !(k && ACCURATE.test(w[0]) && groupOf(words[k - 1]) !== groupOf(w) && !numbers.some(([at]) => at > words[k - 1].index && at < w.index)));
  /** "Exp." beside another word for the measured one is the expected one. */
  const isExpected = (w: RegExpExecArray): boolean => /^exp\.?(?![a-z])/i.test(w[0]) && words.some((x) => groupOf(x) === 'found' && !/^exp/i.test(x[0]));
  return numbers.map(([pos]) => { const before = words.filter((w) => (w.index ?? 0) + w[0].length <= pos); const last = before[before.length - 1]; return !last ? '' : isExpected(last) ? 'calc' : /^exp\.?(?![a-z])/i.test(last[0]) && hasFound() ? '' : groupOf(last); });
}

function textResult(kind: string, measured: number[], calculated: number[], plain: number[], intensity?: Map<number, number>, doubts: Doubts = {}): ReportData {
  const calcKeys = new Set(calculated.map((v) => Math.round(v * 1e4)));
  const values = [...new Set([...measured, ...plain.filter((v) => !calcKeys.has(Math.round(v * 1e4)))])];
  return data(kind, { mz: values, intensity: values.map((v) => intensity?.get(v) ?? NaN), measured: new Set(measured.map(r6)), calculated: [...new Set(calculated)], ...doubts });
}

/** What nothing says was measured (ReportData). */
type Doubts = Pick<ReportData, 'unnamed' | 'unsure'>;
const doubtsOf = (unnamed: Map<number, Unnamed>, unsure: Set<number>): Doubts => ({ ...(unnamed.size ? { unnamed } : {}), ...(unsure.size ? { unsure } : {}) });
/** A report that shows an ion's isotope pattern as it is simulated: its intensities are no sign of a measured peak. */
const SIMULATED = /\bisotop\w*\s+(?:pattern|distribution|model|cluster)|\bsimulat/i;
/** The words of a mass column's name, without its unit ("Peak m/z (Da)"); null when it names no mass. */
const massWords = (name: string): string[] | null => {
  const words = name.slice(0, 200).trim().toLowerCase().replace(/[([]\s?(?:da|amu|u|th|m\/z)\s?[)\]]$/, '').split(/\s+/).filter(Boolean);
  return ['m/z', 'm.z.', 'mass'].includes(words.at(-1) ?? '') ? words.slice(0, -1) : null;
};
/** Whether a mass column's name has nothing that says which mass it is. */
const isPlainName = (name: string): boolean => massWords(name)?.length === 0;
/** Words in the name of a measured peak's mass. */
const PEAK_NAMES = new Set(['peak', 'centroid', 'precursor', 'base', 'observed', 'ion', 'sample', 'calibrated', 'recalibrated', 'corrected']);
const isOther = (name: string): boolean => /m\/z|m\.z\.|mass/i.test(name) && headingKind(name) !== 'plain' && !massWords(name)?.every((w) => PEAK_NAMES.has(w));
/** Of two columns of nearly equal masses, the one meant: a calibrated mass before a "m/z", and that before one with more to its name ("Centroid", "Lock Mass"). */
const nameRank = (name: string): number => (/calibrat|correct/i.test(name) ? 2 : isPlainName(name) ? 1 : 0);
/** Two different masses so near each other that one may be calculated for the other: further apart than any instrument's error, nearer than two ions of one compound. */
const nearlyEqual = (a: number, b: number): boolean => a !== b && Math.abs(a - b) <= 1e-4 * a;

/**
 * "calc", "meas" or "soft" ("Exp. m/z") for a line that is only one mass heading ("Calculated m/z", "Found mass:",
 * "Calculated m/z (Da)", "Calcd for C8H9O2+"), else null.
 */
function loneHeading(line: string): 'calc' | 'meas' | 'soft' | null {
  if (!/[A-Za-z]/.test(line)) return null;
  let t = line.trim().replace(/\s*:$/, '');
  // (a unit after it in brackets, and the ion a calculated value is for, say nothing of the kind; a number
  // in brackets after the ion, "Calcd for C8H9O2 (137.0597)", is the value itself: no lone heading then)
  // ("Tgt (m/z)" and its like say what they are only with it)
  const whole = massNames(t, true);
  if (whole.length === 1 && whole[0][0] === 0 && /^\s*[)\]]?$/.test(t.slice(whole[0][1])) && ['calc', 'meas', 'soft', 'accurate'].includes(whole[0][2])) return (whole[0][2] === 'accurate' ? 'soft' : whole[0][2]) as 'calc' | 'meas' | 'soft';
  t = t.replace(/\s*[([]\s*(?:Da|amu|u|Th|m\/z)\s*[)\]]$/i, '');
  t = t.replace(/\s+for\s+(?:\[[^\]]*\][+\-−⁺⁻]?•?\s*)?(?:[A-Z][a-z]?\d*)+(?:[+\-−⁺⁻]•?|•[+\-−⁺⁻]?)?(?:\s*\([^)\d]*\))?$/, '').replace(/\s*:$/, '');
  if (!t) return null;
  const ms = massNames(t, true);
  if (ms.length !== 1 || ms[0][0] !== 0 || ms[0][1] !== t.length) return null;
  return ms[0][2] === 'accurate' ? 'soft' : ['calc', 'meas', 'soft'].includes(ms[0][2]) ? ms[0][2] as 'calc' | 'meas' | 'soft' : null;
}

/** Whether a line holds only numbers (m/z values, with a unit or separators between them). */
function onlyNumbers(line: string): boolean {
  let rest = '', at = 0;
  for (const m of line.matchAll(MZ_TEXT)) { rest += line.slice(at, m.index) + ' '; at = (m.index ?? 0) + m[0].length; }
  rest += line.slice(at);
  return !rest.replace(/(?:m\/z|\bDa\b|\bamu\b|\bTh\b)|[\s,;:()[\]]/gi, '');
}

/** What a header names beside the masses of a list of peaks. */
const PEAK_WORDS = /intens|abund|counts|height|area|\brel\b|%|\bRA\b|\bI\b/i;
/** A mass with its intensity in brackets, "166.0871 (100%)". */
const PEAK_ONE = /\d\.\d{3,7}\s?\(\s?\d{1,3}(?:\.\d+)?\s?%?\s?\)/;
/** A line of a mass and an intensity (not a small number, which may be an error in ppm). */
const PEAK_ROW = /^\s*(\d{2,4}\.\d{3,7})[\s,;]+(\d{2,}(?:\.\d+)?|\d+(?:\.\d+)?E\+?\d+)\s*$/i;
const isPeakRow = (line: string): boolean => { const m = PEAK_ROW.exec(line); return !!m && Number(m[1]) !== Number(m[2]) && !nearlyEqual(Number(m[1]), Number(m[2])); };

/** The m/z values in a report's text: table rows by their header's columns, labeled numbers in running text, and other plausible m/z values. */
export function parseReportText(text: string, kind = 'text report'): ReportData {
  const measured: number[] = [], calculated: number[] = [], plain: number[] = [];
  let columns: string[] | null = null;
  let kinds: (string | null)[] | null = null;
  let header = null as { line: string; columns: string[]; isTimed: '' | 'alone' | 'beside'; kinds: (string | null)[] | null; /** It names two masses, or an "Exp. m/z" that may be the expected one: intensities beside them don't say that they were measured. */ told: boolean; /** Which of its cells and of its mass columns surely hold a measured mass (provenColumns). */ cells: boolean[]; order: boolean[] } | null;
  let idle = 0;
  let under: { kind: 'calc' | 'meas'; /** It surely says which. */ sure: boolean; got: boolean } | null = null;
  const unnamed = new Map<number, Unnamed>(), unsure = new Set<number>(), named = new Set<number>(), simulated = SIMULATED.test(text), lines = text.split(/\r\n?|\n/);
  let foundAt: boolean | undefined;
  /** Whether a word other than "Exp." says of a mass that it was found, on the line of its value, over it or at the head of its column: looked for once, where there is an "Exp." */
  const hasFound = (): boolean => (foundAt ??= [...text.matchAll(KEYWORD)].some((w) => groupOf(w) === 'found' && !/^(?:exp(?!erimental)|accurate)/i.test(w[0]) && /^[^\n]{0,40}\d\.\d{3}/.test(text.slice(w.index, w.index + 60)))
    || lines.some((l, n) => l.length < 300 && /found|meas|obs|experimental|detected|act/i.test(l) && !/\d\.\d{3}/.test(l) && mzIn(lines.slice(n + 1, n + 4).join(' ')).length > 0 && (loneHeading(l) === 'meas' || headerNames(l).some(([a, b, k]) => k === 'meas' && !/^\W*(?:expt?\b|accurate)/i.test(l.slice(a, b))))));
  let calcAt: boolean | undefined;
  const hasCalc = (): boolean => (calcAt ??= [...text.matchAll(KEYWORD)].some((w) => groupOf(w) === 'calc' && /\d\.\d{3}/.test(text.slice(w.index, w.index + 100))));
  /** After a line that names masses in words not known here: the columns read so far are no longer these. */
  let lost = false;
  /** The line of names over the numbers, not read as a header (headedOther). */
  let above = '';
  /** Whether a title says the lists under it are calculated ("Calculated spectrum"). */
  let calcTitle = false, listed = false;
  /** Keep note of a line's values: `told`, those that a word calls calculated or measured; `proven`, those surely measured (ms-headings.ts), all others being in doubt where equal to the calculated m/z. Peaks with intensities (`heading`: their header names them) are measured too. */
  const heed = (line: string, numbers: [number, number][], told: (k: number) => string, proven: (k: number) => boolean, heading = ''): void => {
    const other = lost || heading.split(/\t|\s{2,}/).some(isOther);
    const peaks = !simulated && !calcTitle && !other && (PEAK_ONE.test(line) || PEAK_WORDS.test(heading) || isPeakRow(line));
    // (peaks written one after the other, "166.0871 (100), 166.0990 (12)", or many on a line are no pair of a calculated and a measured one; nor is an "Exact m/z" with no intensity any but the calculated one)
    const pairs = numbers.length <= 12 && !/\d\s?\(\s?\d/.test(line), exact = !(PEAK_WORDS.test(heading) && !simulated) && /\bexact\s+m\/z/i.test(heading || line);
    numbers.forEach(([at, v], k) => {
      if (told(k) === 'calc') return;
      if (proven(k)) { named.add(r6(v)); return; }
      if (!peaks || told(k)) unnamed.set(r6(v), { places: /^\d*\.(\d+)/.exec(line.slice(at, at + 20))?.[1].length ?? 0, other });
      if (!told(k) && (exact || (pairs && numbers.some(([, w], j) => !told(j) && nearlyEqual(v, w))))) unsure.add(r6(v));
    });
  };
  /** A header line whose columns are read, or null. */
  const headerOf = (line: string, n: number): typeof header => {
    // ("Exp" beside "Exact m/z" over rows with one mass each is the experiment's number)
    const names = /\bexact\s+m\/z/i.test(line) && /\bexpt?\b/i.test(line) && mzIn(lines.slice(n + 1, n + 4).find((l) => l.trim()) ?? '').length === 1 ? line.replace(/\bexpt?\b\.?(?!\s?(?:m\/z|mass))/i, 'No.') : line;
    const head = headerColumns(names);
    if (!head) return null;
    const cells = wideCells(names);
    return { line, columns: head, isTimed: timeBefore(names), kinds: headerKinds(names, head), told: head.length > 1 || massNames(names).some(([, , k]) => k === 'soft'), cells: cells.length > 1 ? provenColumns(cells.map(columnKind), cells) : [], order: allKnown(names) ? provenColumns(massNames(names).map(([, , k]) => k), massNames(names).map(([a, b]) => names.slice(a, b))) : [] };
  };
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    // (a long report has the same header on every page: read once)
    if (line !== header?.line) {
      const head = headerOf(line, n);
      if (head) header = head;
      else if (/[a-z]/i.test(line) && line.length < 300 && !mzIn(line).length) {
        const title = titleKind(line);
        // (another title after the numbers under it ends it)
        if (title || (listed && line.trim())) calcTitle = title === 'calc';
        listed = false;
        if ((title === 'calc' && columns) || namesOtherMass(wideCells(line))) { columns = null; kinds = null; lost = true; }
      }
    }
    if (line === header?.line) { ({ columns, kinds } = header); idle = 0; under = null; lost = false; above = ''; continue; }
    // (a line that is only a heading, "Calculated m/z" or "Found m/z", over the values under it: the
    // numbers below are of its kind, so a calculated value is never taken for a found m/z)
    // (only the lines of nothing but numbers right under it: a blank line after them, or any other line,
    // ends it, so a peak list further down is not all taken as calculated)
    const lone = loneHeading(line);
    // ("Exp. m/z" where another says it was measured is the expected one)
    if (lone) { under = { kind: lone === 'soft' ? (hasFound() ? 'calc' : 'meas') : lone, sure: lone === 'meas' || (lone === 'soft' && hasCalc()), got: false }; lost = false; continue; }
    const numbers = mzIn(line).map((m): [number, number] => [m.index ?? 0, Number(m[1])]).filter(([, v]) => inRange(v));
    if (under) {
      if (!line.trim()) { if (under.got) under = null; continue; }
      if (numbers.length && onlyNumbers(line)) {
        // (the first number of a row only: another beside it, an intensity or a second column, is no value of the heading's)
        const { kind: of, sure } = under;
        (of === 'calc' ? calculated : measured).push(numbers[0][1]);
        pushAll(plain, numbers.slice(1).map(([, v]) => v));
        heed(line, numbers, (k) => (k ? '' : of), (k) => !k && of === 'meas' && sure);
        under.got = true;
        continue;
      }
      under = null;
    }
    if (!numbers.length) { if (line.trim()) above = line; if (line.trim() && ++idle > 3) { columns = null; kinds = null; } continue; }
    idle = 0;
    listed = true;
    if (above) {
      const row = numberCells(line), names = numberCells(above), spaced = above.trim().split(/\s+/), first = row.findIndex((cell) => mzOfCell(cell) !== undefined);
      // (names of a second table that were not read: what is under them is not of the first one's columns)
      if (first >= 0 && headedOther(names.length === row.length ? names : spaced.length === row.length ? spaced : names, row.length, first)) { lost = true; columns = null; kinds = null; }
    }
    above = '';
    const labels = labeled(line, numbers, hasFound);
    // a row with a cell for each of the header's columns: each m/z by its column, the other columns' numbers (intensities, areas…) left out
    // (a row that fits, with its m/z cells empty, gives nothing: never its intensity)
    const cells = kinds && !labels.some(Boolean) ? rowCells(line, kinds.length) : null;
    /** A value of a column that may be either. */
    const add = (k: string, v: number): void => { if (k === 'doubt') { plain.push(v); unsure.add(r6(v)); } else (k === 'calc' ? calculated : measured).push(v); };
    if (kinds && cells) {
      const ofRow: [number, string, boolean][] = [];
      let mass = -1;
      kinds.forEach((k, c) => {
        if (k) mass++;
        const v = k ? mzOfCell(cells[c]) : undefined;
        if (v === undefined) return;
        add(k!, v);
        ofRow.push([v, k!, header!.cells.length === kinds!.length ? header!.cells[c] : !!header!.order[mass]]);
      });
      const at = (k: number): [number, string, boolean] | undefined => ofRow.find(([v]) => v === numbers[k][1]);
      // (two that are each called measured, and differ: either may be the calculated one)
      const both = ofRow.some(([v, , sure]) => sure && ofRow.some(([w, , s]) => s && nearlyEqual(v, w)));
      heed(line, numbers, (k) => (at(k)?.[1] === 'calc' && ofRow.some(([v, of]) => v === numbers[k][1] && of !== 'calc') ? 'meas' : (at(k)?.[1] !== 'meas' || header!.told ? at(k)?.[1] : '') ?? 'calc'), (k) => !both && ofRow.some(([v, of, sure]) => v === numbers[k][1] && of !== 'calc' && sure), header!.line);
      continue;
    }
    // (a retention time's column before a mass's, "Calcd Mass RT (s) Found Mass", and a number too many: which are the masses can't be told)
    // ("5.12" before the last mass is that time where no other column is there, such as a concentration: the masses are then the first ones)
    const isTimeSeen = (upTo: number): boolean => [...line.slice(0, upTo).matchAll(/(?:^|\s)(\d+\.\d+)(?=\s)/g)].some((m) => !numbers.some(([at]) => at === m.index + m[0].length - m[1].length));
    if (columns && header!.isTimed && !labels.some(Boolean) && numbers.length > columns.length && !(header!.isTimed === 'alone' && isTimeSeen(numbers[columns.length - 1][0]))) {
      for (const [, v] of numbers) { plain.push(v); unsure.add(r6(v)); }
      continue;
    }
    if (columns && numbers.length >= columns.length && !labels.some(Boolean)) {
      const of = columns, { order } = header!;
      numbers.slice(0, of.length).forEach(([, v], k) => add(of[k], v));
      pushAll(plain, numbers.slice(of.length).map(([, v]) => v));
      const both = numbers.some(([, v], k) => order[k] && numbers.some(([, w], j) => order[j] && nearlyEqual(v, w)));
      heed(line, numbers, (k) => (header!.told ? of[k] ?? '' : ''), (k) => !both && !!order[k], header!.line);
      continue;
    }
    if (columns && numbers.length === 1 && columns.every((c) => c === 'meas') && !labels[0]) { measured.push(numbers[0][1]); heed(line, numbers, () => (header!.told ? 'meas' : ''), () => header!.order.some(Boolean), header!.line); continue; }
    const ends = numbers.map(([at]) => at + /^[\d.]*/.exec(line.slice(at, at + 20))![0].length);
    const says = numbers.map(([at], k) => (line.length < 20_000 ? provenLabel(line.slice(Math.max(k ? ends[k - 1] : 0, at - 200), at), line.slice(ends[k], ends[k] + 40)) : null));
    // ("166.0871 (found)")
    says.forEach((of, k) => { if (of === 'meas' && (labels[k] !== 'calc' || /^\s?\(/.test(line.slice(ends[k], ends[k] + 2)))) labels[k] = 'found'; });
    numbers.forEach(([, v], k) => (labels[k] === 'calc' ? calculated : labels[k] === 'found' ? measured : plain).push(v));
    heed(line, numbers, (k) => (labels[k] === 'found' ? 'meas' : labels[k]), (k) => (says[k] === 'meas' && labels[k] === 'found') || (says[k] === 'soft' && hasCalc() && !hasFound()));
  }
  // (one that a word calls measured somewhere is)
  for (const v of named) { unnamed.delete(v); unsure.delete(v); }
  return textResult(kind, measured, calculated, plain, undefined, doubtsOf(unnamed, unsure));
}

// ---------------------------------------------------------------- tables (CSV, XLSX)


export function cellNumber(text: string, comma: boolean): number | null {
  let s = String(text).trim().replace(/^"|"$/g, '').replace(/−/g, '-');
  if (!s) return null;
  if (comma) { if ((s.match(/,/g) ?? []).length === 1) s = s.replace(/\./g, '').replace(',', '.'); }
  else if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s) && !/^[+-]?(inf|infinity|nan)$/i.test(s)) return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}

const decimals = (text: string): number => { const m = /[.,](\d+)\s*$/.exec(String(text).trim()); return m ? m[1].length : 0; };

/** A line's cells: a cell in quotes, with its delimiters ("benzoic acid, methyl ester") and doubled quotes, is one. */
export function splitCells(line: string, d: string): string[] {
  if (!line.includes('"')) return line.split(d);
  const out: string[] = [];
  let i = 0;
  for (;;) {   // bounded: each round goes on past the next delimiter
    const lead = i + (/^ */.exec(line.slice(i, i + 20))?.[0].length ?? 0);
    let cell = '', end = -1;
    if (line[lead] === '"') {
      let k = lead + 1;
      for (; k < line.length; k++) {
        if (line[k] !== '"') { cell += line[k]; continue; }
        if (line[k + 1] === '"') { cell += '"'; k++; continue; }
        break;
      }
      // (only a quote that closes at the cell's end makes it a quoted cell: 5" is inches)
      const after = line.slice(k + 1).search(/[^ ]/);
      const next = k < line.length ? (after < 0 ? line.length : k + 1 + after) : -1;
      if (next >= 0 && (next >= line.length || line[next] === d)) end = next;
    }
    if (end < 0) { const at = line.indexOf(d, i); end = at < 0 ? line.length : at; cell = line.slice(i, end); }
    out.push(cell);
    if (end >= line.length) return out;
    i = end + 1;
  }
}

/** A delimited text with the line breaks inside its cells in quotes ("m/z<break>calcd") as spaces, so that each row is one line. */
function joinedCells(text: string): string {
  if (!text.includes('"')) return text;
  return text.replace(/(^|[\t;,\r\n])"((?:[^"]|""){0,2000})"(?=[ ]{0,8}(?:[\t;,\r\n]|$))/g, (m, before: string, cell: string) => {
    // (a ditto mark or an inch's in a cell of its own, or one never closed, starts no cell in quotes: the lines after it are rows)
    if (!/[\r\n]/.test(cell) || /^\s*(?:$|[\t;,\r\n])/.test(cell) || cell.includes('\t') || cell.split(/[\r\n]+/).slice(1).some((l) => /^[^,;]*[,;][^,;]*[,;]/.test(l))) return m;
    return before + m.slice(before.length).replace(/\s*[\r\n]\s*/g, ' ');
  });
}

/** The most common of some numbers. */
function commonest(of: number[]): number {
  const tally = new Map<number, number>();
  for (const n of of) tally.set(n, (tally.get(n) ?? 0) + 1);
  return [...tally].reduce((a, b) => (b[1] > a[1] ? b : a), [0, 0])[0];
}
/** The cells of lines set apart by spaces: a line with words by two or more of them ("Calc. m/z    Found m/z"), unless only by any does it have as many as the rows of numbers. */
function spacedRows(lines: string[]): string[][] {
  const narrow = (l: string): string[] => l.trim().split(/\s+/), wide = (l: string): string[] => l.trim().split(/\t\s*|\s{2,}(?![([])/);
  const rows = lines.slice(0, 200).filter((l) => /\d\.\d{3}/.test(l)), widths = [commonest(rows.map((l) => wide(l).length)), commonest(rows.map((l) => narrow(l).length))];
  return lines.map((l) => {
    if (!/[a-z]/i.test(l.replace(/\de[+-]?\d/gi, ''))) return narrow(l);
    const cells = wide(l);
    return cells.length > 1 && (widths.includes(cells.length) || narrow(l).length !== widths[1]) ? cells : narrow(l);
  });
}
/** Whether a header of spaces has another number of cells than the row of numbers under it: its names can't be told by their place (but for one mass at its start, "m/z Intensity (%)"). */
const misfits = (rows: string[][], comma: boolean): boolean => rows.slice(0, 200).some((row, k) => {
  const next = rows[k + 1];
  return !!next && next.length !== row.length && next.every((cell) => cellNumber(cell, comma) !== null) && row.some((cell) => /m\/z|mass|m\.z\./i.test(cell)) && row.every((cell) => cellNumber(cell, comma) === null) && allKnown(row.join(' ')) && !(/^(?:m\/z|mass|m\.z\.)$/i.test(row[0]) && massNames(row.join(' ')).length === 1);
});

/** Rows of a delimited text, whether it uses decimal commas, and whether it has a delimiter (tab, semicolon, comma) rather than spaces. */
export function splitRows(text: string): [string[][], boolean, boolean] {
  const lines = joinedCells(text).split(/\r\n?|\n/).filter((l) => l.trim());
  const sample = lines.slice(0, 200);
  let best: string | null = null, bestScore = 0;
  for (const d of ['\t', ';', ',']) {
    const counts = sample.map((l) => splitCells(l, d).length - 1);
    const tally = new Map<number, number>();
    for (const c of counts) tally.set(c, (tally.get(c) ?? 0) + 1);
    let common = 0, most = -1;
    for (const [c, k] of tally) if (k > most || (k === most && c > common)) { common = c; most = k; }
    const score = counts.filter((c) => c === common && c > 0).length;
    if (common && score > bestScore) { best = d; bestScore = score; }
  }
  let rows: string[][];
  if (best === null || bestScore < Math.max(2, Math.floor(sample.length / 3))) { rows = spacedRows(lines); best = null; }
  else rows = lines.map((l) => splitCells(l, best!).map((c) => c.trim()));
  const head = rows.slice(0, 200).flat();
  const comma = (best === '\t' || best === ';' || best === null) && head.filter((c) => /^\s*[+-]?\d+(?:\.\d{3})*,\d+\s*$/.test(c)).length > head.filter((c) => /^\s*[+-]?\d+\.\d+\s*$/.test(c)).length;
  return [rows, comma, best !== null];
}

// (a header cell's words after which it is no mass, in a table whose cells are told apart: "Observed RT", "Theoretical yield")
const NO_MASS_CELL = /\b(?:rt|retention|time|yield|intensity|abundance|height|area|ppm|error|charge|formula|name|temp|temperature)\b/i;

/** What each cell of a table's header row names: a mass ("calc", "meas", "plain", or "exp", see expColumns) or none (null). */
function cellKinds(row: string[], comma: boolean): (string | null)[] {
  return row.map((cell) => {
    if (cellNumber(cell, comma) !== null) return null;
    const names = cellNames(String(cell));
    return names.length === 1 && !NO_MASS_CELL.test(String(cell).slice(names[0][1])) ? names[0][2] : null;
  });
}

/** What most of a column's numbers can be: "exact" masses (with 2 decimals or more), "whole" ones, or none ("other": out of range); "" with no numbers. */
function columnNumbers(rows: string[][], c: number, comma: boolean): 'exact' | 'whole' | 'other' | '' {
  const nums = rows.slice(0, 200).flatMap((r) => { const v = cellNumber(r[c] ?? '', comma); return v === null ? [] : [!inRange(v) ? 0 : decimals(r[c]) >= 2 ? 2 : 1]; });
  const most = (min: number): boolean => nums.filter((n) => n >= min).length > nums.length / 2;
  return !nums.length ? '' : most(2) ? 'exact' : most(1) ? 'whole' : 'other';
}

/**
 * The kinds of a table's columns (cellKinds) with the numbers under them looked at: beside a column of exact masses, one with
 * numbers no mass has (1, 2, 3: an experiment's, observation's or target's), or "Exp" over whole numbers, is none; "Exp" over exact
 * masses is the measured one.
 */
function massKinds(row: string[], under: string[][], comma: boolean): (string | null)[] {
  const kinds = cellKinds(row, comma);
  if (kinds.filter(Boolean).length < 2) return expColumns(kinds);
  const nums = kinds.map((k, c) => (k ? columnNumbers(under, c, comma) : ''));
  if (!nums.includes('exact')) return expColumns(kinds);
  const kept = kinds.map((k, c) => (nums[c] === 'other' || (k === 'exp' && nums[c] === 'whole') ? null : k));
  return expColumns(kept.map((k, c) => (k === 'exp' && nums[c] === 'exact' && !kept.includes('meas') ? 'meas' : k)));
}

/**
 * A header of two rows as one, "Calculated" over "m/z" and "Measured" over "m/z" (a group's name stands over the first of its columns),
 * where only the two together say which column is calculated and which measured; null for any other row.
 */
function twoRowHeader(rows: string[][], r: number, comma: boolean): string[] | null {
  const top = rows[r], low = rows[r + 1];
  if (!low || [...top, ...low].some((c) => cellNumber(c, comma) !== null)) return null;
  // (a title over the table is no row of groups; Compound or Intensity, named only above, leaves its cell below empty)
  if (top.filter((c, k) => c.trim() && low[k]?.trim()).length < 1 || low.filter((c) => c.trim()).length < 2) return null;
  const under = rows.slice(r + 2, r + 202);
  const both = (row: string[]): boolean => { const kinds = massKinds(row, under, comma); return kinds.includes('calc') && kinds.includes('meas') && kinds.every((k, c) => !k || columnNumbers(under, c, comma) === 'exact'); };
  if (both(top)) return null;
  // ("m/z" over "calcd" and "found")
  // (Intensity named only above keeps its name)
  const filled = low.map((c, k) => (c.trim() ? c : top[k] ?? ''));
  if (both(filled)) return filled;
  if (both(low)) return low;
  let group = '';
  const joined = low.map((c, k) => { if (top[k]?.trim()) group = top[k].trim(); return `${group} ${c.trim()}`.trim(); });
  return both(joined) ? joined : null;
}

/** The words of a cell that only names a column of masses. */
const NAME_WORDS = new Set(('m z mz mass masses exact accurate monoisotopic ion ions value values calc calcd calculated theor theo theory theoretical '
  + 'sim simulated ref reference act actual expected found measured meas observed obs obsd exp exptl experimental expt da amu u pred predicted computed tgt required requires target detected th '
  + 'esi apci appi ei ci fab fd fi ldi maldi dart tof q qtof qqq orbitrap ft fticr icr ltq trap uplc uhplc hplc hr lr hrms lrms hresi ms lc gc nesi hesi dci asap by pos neg positive negative mode').split(' '));
/** Whether a cell only names a column of masses ("Calculated m/z", "Found (Da)"), and says nothing else ("not found", "Target compounds"). */
function namesMass(cell: string): boolean {
  if (cell.length > 60) return false;
  // (with the ion they are of, before or after: "Found [M+H]+", "[M+H]+ Calcd", "Calcd (M+H)+")
  const text = cell.replace(/[[(]\d?M[^\][()]{0,30}[\])]\s?\d?[+⁺−⁻-]?/g, ' ');
  if (!/^\s*[a-z]/i.test(text)) return false;
  const words = text.toLowerCase().replace(/\b\d{1,3}\s?ev\b/g, ' ').split(/[^a-z]+/).filter(Boolean);
  return words.length > 0 && words.every((w) => NAME_WORDS.has(w));
}

/** Whether a row of text names a mass, or has a word for a calculated or a measured one, in a cell short enough to be a heading: one that was not read as a header leaves what is under it in doubt. */
const namesOtherMass = (cells: string[]): boolean => cells.filter((cell) => cell.trim()).length > 1 && cells.some((cell) => {
  const words = cell.length <= 60 && !['plain', 'meas', 'soft', 'accurate'].includes(headingKind(cell) ?? '') ? headingWords(cell) : [];
  return words.length > 0 && words.length <= 5 && (words.includes('mz') || words.includes('mass')) && !NO_MASS_CELL.test(cell) && !/spectr|\blist|accuracy|range|tolerance|window|resolution|defect/i.test(cell);
});

/** Whether the row of names over a row of numbers has a name over its cell `c` that is not one of a measured mass's. */
const headedOther = (heads: string[], width: number, c: number): boolean => {
  const name = heads[c] ?? '';
  // (names in another number of cells: only one that says it is calculated)
  if (heads.length !== width) return heads.length > 1 && heads.length > width && allKnown(heads.join(' ')) && heads.some((h) => headingKind(`${h} mass`) === 'calc');
  return width > 1 && /[a-z\u00c0-\uffff]/i.test(name) && !['plain', 'meas', 'soft', 'accurate'].includes(headingKind(name) ?? '')
    && !(/[a-z]/i.test(name) && name.toLowerCase().split(/[^a-z]+/).every((w) => !w || PEAK_NAMES.has(w) || /^(?:mz|moverz|peaks|position|pos|centre|center|x|m|z)$/.test(w)));
};

/** Where the numbers under the text row `r` end, at the next row with no number (at most 200 rows on); 0 when no number follows within three rows. */
function tableEnd(rows: string[][], r: number, comma: boolean): number {
  const some = (k: number): boolean => (rows[k] ?? []).some((c) => cellNumber(c, comma) !== null);
  if (some(r)) return 0;
  let k = r + 1;
  const last = Math.min(rows.length, r + 200);
  while (k < Math.min(last, r + 4) && !some(k)) k++;
  if (!some(k)) return 0;
  while (k < last && some(k)) k++;
  return k;
}

/** m/z values from a table: its header says which columns are m/z (measured or calculated) and intensity; without one, the shape of the numbers. Null when it is no table of m/z values. */
export function tableValues(rows: string[][], comma = false, kind = 'peak list'): ReportData | null {
  /** After a row that names masses in words not known here: what is under it is no longer of the columns read so far. */
  let lost = false;
  /** Whether a title says the list under it is calculated. */
  let calcTitle = false;
  let headerAt: number | null = null, massCols: [number, string][] = [], intenCol: number | null = null, paired = false;
  /** The columns whose header says they are measured ("Measured m/z", "Found"), not only "m/z". */
  let namedMeasured = new Set<number>(), proven: boolean[] = [], headRow: string[] = [];
  /** Whether a row (with the one after it) is a header naming a mass column: its columns are the ones read from there on. */
  const readHeader = (r: number, end = rows.length): boolean => {
    const later = headerAt !== null;
    const two = twoRowHeader(rows.slice(r, Math.min(end, r + 202)), 0, comma), row = two ?? rows[r];
    if (two) r++;
    const under = rows.slice(r + 1, Math.min(end, r + 201)), kinds = massKinds(row, under, comma);
    if (!kinds.some(Boolean)) return false;
    // ("Calculated" and a word not known here over "mass" twice)
    const over = two || r < 1 || rows[r - 1].length !== row.length || rows[r - 1].some((cell) => cellNumber(cell, comma) !== null) ? [] : rows[r - 1].map((cell) => (cell.trim() ? headingKind(`${cell} mass`) ?? 'doubt' : null)), several = kinds.filter((k) => k === 'plain').length > 1;
    kinds.forEach((k, c) => { if (k === 'plain' && (over[c] === 'calc' || (several && over[c]))) kinds[c] = over[c] === 'calc' ? 'calc' : 'doubt'; });
    // (under a table, only names of masses with exact masses below them are another header: "not found", "Calculated compounds"
    // and a title are none, nor is a row of units, "m/z" twice)
    // (a column of which every mass is missing has no numbers; and "Found" alone in a row over two columns of masses is a title)
    const below = (c: number): string => columnNumbers(under, c, comma), lone = row.filter((c) => c.trim()).length === 1;
    if (later && (!kinds.every((k, c) => !k || (namesMass(row[c]) && ['exact', ''].includes(below(c)))) || !kinds.some((k, c) => k && below(c) === 'exact')
      || (lone && massCols.some(([c]) => !kinds[c] && below(c) === 'exact'))
      || (kinds.every((k) => !k || k === 'plain') && kinds.filter(Boolean).length > 1))) return false;
    const hasMeas = kinds.includes('meas');
    namedMeasured = new Set(kinds.map((k, c) => (k === 'meas' ? c : -1)).filter((c) => c >= 0));
    massCols = kinds.map((k, c) => [c, k] as [number, string | null]).filter((x): x is [number, string] => !!x[1]).map(([c, k]) => [c, k === 'plain' ? (hasMeas ? 'calc' : 'meas') : k]);
    paired = massCols.some(([, k]) => k === 'calc');
    // ("Exp." over an experiment's number, and "Target" over names, are no masses)
    proven = provenColumns(row.map((cell, c) => (below(c) === 'exact' ? columnKind(String(cell)) : null)), row);
    lost = false;
    // (one that names intensities before one that may, "%": and a score or an isotope fit is none)
    const column = (is: (cell: string) => boolean): number => row.findIndex((cell, c) => kinds[c] === null && INTENSITY_HEADER.test(String(cell)) && !ERROR_HEADER.test(String(cell)) && !/fit|score|match|purity|confid|prob/i.test(String(cell)) && is(String(cell)));
    const named = column((cell) => /intens|abund|\bint\b|counts|height|area/i.test(cell)), ic = named >= 0 ? named : column(() => true);
    intenCol = ic >= 0 ? ic : null;
    headerAt = r;
    headRow = row;
    return true;
  };
  for (let r = 0; r < Math.min(50, rows.length); r++) {
    const title = rows[r].some((cell) => cellNumber(cell, comma) !== null) ? null : titleKind(rows[r].join(' ').trim());
    // ("Measured spectrum" over "m/z, Intensity" is a title)
    if (!(title && rows[r].filter((cell) => cell.trim()).length === 1 && rows[r + 1] && cellKinds(rows[r + 1], comma).some(Boolean)) && readHeader(r)) break;
    if (title) calcTitle = title === 'calc';
  }
  const measured: number[] = [], calculated: number[] = [], plain: number[] = [];
  const intensity = new Map<number, number>();
  const unnamed = new Map<number, Unnamed>(), unsure = new Set<number>(), named = new Set<number>(), simulated = rows.slice(0, 50).some((r) => r.some((c) => SIMULATED.test(c)));
  /** Whether a row's cell `c` has a nearly equal mass beside it, in a column that no word calls calculated or measured. */
  const besideOne = (row: string[], c: number, v: number, by = -1): boolean => row.some((cell, k) => {
    if (k === c || nameRank(headRow[k] ?? '') < by || (massCols.some(([m, kind]) => m === k && kind === 'calc')) || namedMeasured.has(k) || (headerAt !== null && EDGE_HEADER.test((headRow[k] ?? '').replace(/_/g, ' '))) || decimals(cell) < 3) return false;
    const w = cellNumber(cell, comma);
    return w !== null && nearlyEqual(v, w);
  });
  /** Masses listed with no intensity beside them: a 0 beside the same mass in another table leaves none of them out. */
  const bare = new Set<number>();
  if (headerAt !== null) {
    for (let r = headerAt + 1; r < rows.length; r++) {
      const row = rows[r];
      // (a second table under the first, with a header of its own: "Calculated m/z" may stand where "Measured m/z" did)
      if (row.some(namesMass) && (r > headerAt + 1 || cellKinds(row, comma).some((k) => k && k !== 'plain'))) {
        const end = tableEnd(rows, r, comma);
        if (end && readHeader(r, end)) { r = headerAt; continue; }
      }
      if (!row.some((cell) => cellNumber(cell, comma) !== null) && !(row.length === headRow.length && row.length > 1 && massCols.every(([c]) => NO_VALUE.test(row[c].trim())))) {
        const names = row.filter((cell) => cell.trim()), title = names.length ? titleKind(names.join(' ')) : null;
        if (names.length === 1 && (title || r > headerAt + 1)) calcTitle = title === 'calc';
        if (title === 'calc' && names.length === 1 && r > headerAt + 1) lost = true;
        if (r > headerAt + 1 && (namesOtherMass(row) || (rows[r + 1]?.some((cell) => cellNumber(cell, comma) !== null) && massCols.some(([c]) => headedOther(row, rows[r + 1].length, c))))) lost = true;
      }
      const inten = intenCol !== null && intenCol < row.length ? cellNumber(row[intenCol], comma) : null;
      const sureOnes = massCols.filter(([m]) => proven[m]).length > 1 ? massCols.flatMap(([m]) => (proven[m] ? [cellNumber(row[m] ?? '', comma) ?? 0] : [])) : [], differ = sureOnes.length > 1 && sureOnes.some((v) => nearlyEqual(v, sureOnes.find((w) => w !== v) ?? v));
      for (const [c, k] of massCols) {
        if (c >= row.length) continue;
        const v = cellNumber(row[c], comma);
        if (v === null || v <= 0) continue;
        if (k === 'calc') calculated.push(v);
        // (a mass listed twice has the larger of its intensities)
        else {
          const told = !lost && k !== 'doubt' && (paired || namedMeasured.has(c)), sure = told && proven[c] && !differ;
          if (sure) named.add(r6(v));
          else {
            // (a "m/z" beside a column with more to its name, "Calibrated m/z" or "Centroid", is the one meant; and an error in ppm is that of a measured one)
            const name = headRow[c] ?? '', beside = besideOne(row, c, v), isPlain = isPlainName(name), other = lost || isOther(name), isPeak = !simulated && !calcTitle && !other && !told && ((inten !== null && inten > 0) || (isPlain && headRow.some((h, k) => k !== c && ERROR_HEADER.test(h))));
            if (!isPeak || beside) unnamed.set(r6(v), { places: decimals(row[c]), other });
            if (k === 'doubt' || (!told && beside && besideOne(row, c, v, nameRank(name))) || (!told && !(inten !== null && inten > 0) && /\bexact\b/i.test(name))) unsure.add(r6(v));
          }
          (told ? measured : plain).push(v); if (inten !== null) intensity.set(v, Math.max(inten, intensity.get(v) ?? inten)); else if (intenCol === null) bare.add(v); }
      }
    }
    for (const v of bare) if ((intensity.get(v) ?? 1) <= 0) intensity.delete(v);
    for (const v of named) { unnamed.delete(v); unsure.delete(v); }
    return measured.length || calculated.length || plain.length ? { ...tableResult(kind, measured, calculated, plain, intensity), ...doubtsOf(unnamed, unsure) } : null;
  }
  const numeric: [number, number][][] = [];
  for (const row of rows) {
    const nums = row.map((c): [number | null, number] => [cellNumber(c, comma), decimals(c)]);
    if (nums.length && nums.every(([n]) => n !== null)) numeric.push(nums as [number, number][]);
  }
  if (numeric.length < 3) return null;
  const widths = new Map<number, number>();
  for (const r of numeric) widths.set(r.length, (widths.get(r.length) ?? 0) + 1);
  const width = [...widths].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
  const same = numeric.filter((r) => r.length === width);
  let mzCol: number | null = null;
  for (let c = 0; c < width; c++) if (same.filter((r) => inRange(r[c][0]) && r[c][1] >= 3).length >= 0.8 * same.length) { mzCol = c; break; }
  if (mzCol === null) return null;
  const ic = mzCol + 1 < width ? mzCol + 1 : null;
  for (const r of same) { const v = r[mzCol][0]; plain.push(v); if (ic !== null) intensity.set(v, Math.max(r[ic][0], intensity.get(v) ?? r[ic][0])); }
  // (a second column with no name and small numbers, or some below 0, may be errors in ppm: a 0 there says nothing of the peak)
  // (under a heading that was not read, the numbers may be calculated ones)
  const other = rows.slice(0, 50).some((row) => !row.some((cell) => cellNumber(cell, comma) !== null) && namesOtherMass(row))
    || headedOther(rows[rows.findIndex((row) => row.length === width && row.every((cell) => cellNumber(cell, comma) !== null)) - 1] ?? [], width, mzCol) || calcTitle;
  const errors = ic !== null && !(maxOf(same.map((r) => r[ic][0])) >= 50 && same.every((r) => r[ic][0] >= 0)) && !(maxOf(same.map((r) => r[ic][0])) === 1 && same.every((r) => r[ic][0] > 0));
  for (const r of same) {
    const v = r[mzCol][0];
    if (ic === null || errors || simulated || other) unnamed.set(r6(v), { places: r[mzCol][1], other });
    if (r.some(([w, places], c) => c !== mzCol && places >= 3 && nearlyEqual(v, w))) unsure.add(r6(v));
  }
  return { ...tableResult(kind, [], [], plain, intensity, errors), ...doubtsOf(unnamed, unsure) };
}

/** A column of where a peak starts and ends, which is nearly its m/z too. */
const EDGE_HEADER = /\b(?:start|end|begin|stop|min|max|minimum|maximum|low|lower|high|upper|left|right|from|to|width|fwhm)\b/i;

/** Does a table have a header row naming an m/z column (as tableValues finds one)? */
function hasMassHeader(rows: string[][]): boolean {
  return rows.slice(0, 50).some((row) => expColumns(cellKinds(row, false)).some(Boolean));
}

/** A report's values with their lines, those in doubt that its text does not surely say were measured (surelyMeasured). */
function onlySure(d: ReportData, text: string, comma = false): ReportData {
  if (!d.mz.length && !d.calculated.length) return d;
  const { sure, calc } = surelyMeasured(text, comma), { lines, onlyCalculated } = linesOf(text, [...d.mz, ...d.calculated], r6, comma, calc);
  // (the peaks of a profile are none of its points)
  if (d.profile && sure.size) return d;
  const unnamed = new Map(d.unnamed);
  // (166.0860 is written with four places, 166.086 with three)
  const places = (v: number): number => (text.includes(comma ? v.toFixed(4).replace('.', ',') : v.toFixed(4)) ? 4 : decimals(String(v)));
  let asked = 0;
  for (const v of d.mz) if (!sure.has(r6(v)) && !unnamed.has(r6(v))) unnamed.set(r6(v), { places: decimals(String(v)) > 3 || ++asked > 50 ? 4 : places(v) });
  // (both readings call it calculated: left out. Only one does: listed, last, with that said)
  const calls = new Set(d.mz.map(r6).filter((v) => onlyCalculated.has(v) && !sure.has(v))), doubted = d.calculated.filter((v) => !onlyCalculated.has(r6(v)) && lines.has(r6(v)));
  return { ...d, lines, ...(calls.size ? { calls } : {}), ...(doubted.length ? { doubted } : {}), ...doubtsOf(unnamed, new Set(d.unsure)) };
}
/** A sheet as lines of cells with a tab between them. */
const sheetText = (rows: string[][]): string => rows.map((r) => r.map((c) => c.replace(/\s+/g, ' ')).join('\t')).join('\n');

/** What a table's columns give. `errors`: its intensities may be errors in ppm, so a 0 among them leaves nothing out. */
function tableResult(kind: string, measured: number[], calculated: number[], plain: number[], intensity: Map<number, number>, errors = false): ReportData {
  const values = [...measured, ...plain];
  const inten = values.map((v) => intensity.get(v) ?? NaN);
  if (values.length >= 30 && inten.every(Number.isFinite)) {
    const [mz, i, prof] = scanPeaks(values, inten, null);
    if (prof) {
      const d = textResult(kind, [], calculated, mz, new Map(mz.map((m, k) => [m, i[k]])));
      d.profile = true; d.scans = 1;
      return d;
    }
  }
  // (a peak of no intensity is no peak, as in a spectrum: scanPeaks)
  const seen = (v: number): boolean => errors || !((intensity.get(v) ?? NaN) <= 0), peaks = [measured.filter(seen), plain.filter(seen)];
  const d = textResult(kind, peaks[0], calculated, peaks[1], intensity);
  if (values.length && !peaks[0].length && !peaks[1].length) d.noIntensity = true;
  return d;
}

/** A CSV/TSV/TXT file: a peak list (a table), or else a text report. */
export function readTableText(text: string): ReportData {
  const [rows, comma, delimited] = splitRows(text);
  const numeric = rows.filter((r) => r.length && r.every((c) => cellNumber(c, comma) !== null)).length;
  if (delimited || (numeric >= 3 && numeric >= 0.5 * rows.length && !misfits(rows, comma))) {
    const d = tableValues(rows, comma, 'peak list');
    // (nor is one whose every peak has no intensity read again as text, which would give them as found)
    if (d && (d.mz.length || d.noIntensity)) return d;
    // (a table of calculated values only stays one, as readXlsx keeps it, unless the text gives a found m/z
    // elsewhere, such as a "Found m/z: …" line under it)
    if (d && d.calculated.length) return withCalculated(parseReportText(text, 'text report'), d);
  } else {
    // (and one too short to be taken for a table: a line that is only a calculated heading, "Calculated m/z",
    // over lines that are each one number; never a labeled line of running text, "calcd for C8H9O2 137.0597")
    const lines = text.split(/\r\n?|\n/).map((l) => l.trim()).filter(Boolean);
    const heading = lines.length >= 2 && /^calc(?:ulated|d)?\.?(?:\s*(?:m\/z|mass|exact\s+mass))?\s*:?$/i.test(lines[0]);
    if (heading && lines.slice(1).every((l) => cellNumber(l, comma) !== null)) {
      const d = tableValues(rows, comma, 'peak list');
      if (d && !d.mz.length && d.calculated.length) return withCalculated(parseReportText(text, 'text report'), d);
    }
  }
  const asText = parseReportText(text, 'text report');
  // (a list of "name,value" lines, no table: the cells of those that name a mass set apart, as readXlsx reads a sheet, and
  // a decimal comma read as one)
  if (delimited && !asText.mz.length) {
    const named = rows.filter((r) => MASS_WORD.test(r[0]));
    const list = parseReportText(named.map((r) => r.map((c) => (cellNumber(c, comma) === null ? c : comma ? c.replace(/\.(?=.*,)/g, '').replace(',', '.') : c.replace(/,/g, ''))).join('  ')).join('\n'), 'text report');
    if (list.mz.length || (list.calculated.length && !asText.calculated.length)) return list;
  }
  // (and beside masses read as they stand, those of 1000 or more in quotes, "1,137.0590")
  if (delimited && !comma) {
    const big = rows.filter((r) => MASS_WORD.test(r[0]) && r.some((c) => /^\s*\d{1,3}(?:,\d{3})+\.\d+\s*$/.test(c)));
    if (big.length) return mergedText([asText, parseReportText(big.map((r) => r.map((c) => (cellNumber(c, false) === null ? c : c.replace(/,/g, ''))).join('  ')).join('\n'), 'text report')], 'text report');
  }
  return asText;
}

/** Reports read as running text (one an Excel sheet), taken together as one. */
function mergedText(reports: ReportData[], kind: string): ReportData {
  const measured: number[] = [], calculated: number[] = [], plain: number[] = [];
  const intensity = new Map<number, number>();
  // (a value is in doubt when no report has it without one)
  const sure = (of: 'unnamed' | 'unsure'): Set<number> => new Set(reports.flatMap((r) => r.mz.map(r6).filter((v) => !r[of]?.has(v)))), [isNamed, isSure] = [sure('unnamed'), sure('unsure')];
  for (const r of reports) {
    for (const [i, v] of r.mz.entries()) {
      (r.measured.has(r6(v)) ? measured : plain).push(v);
      if (Number.isFinite(r.intensity[i]) && !intensity.has(v)) intensity.set(v, r.intensity[i]);
    }
    for (const v of r.calculated) calculated.push(v);
  }
  // (each report already left out its own calculated values: one sheet's calculated mass says nothing of another sheet's peaks)
  const values = [...new Set([...measured, ...plain])];
  const lines = new Map([...reports].reverse().flatMap((r) => [...r.lines ?? []])), calls = reports.flatMap((r) => [...r.calls ?? []]).filter((v) => !reports.some((r) => !r.calls?.has(v) && r.mz.some((m) => r6(m) === v))), doubted = reports.flatMap((r) => r.doubted ?? []);
  return data(kind, { mz: values, intensity: values.map((v) => intensity.get(v) ?? NaN), measured: new Set(measured.map(r6)), calculated: [...new Set(calculated)], ...(lines.size ? { lines } : {}), ...(calls.length ? { calls: new Set(calls) } : {}), ...(doubted.length ? { doubted } : {}), ...doubtsOf(new Map(reports.flatMap((r) => [...r.unnamed ?? []]).filter(([v]) => !isNamed.has(v))), new Set(reports.flatMap((r) => [...r.unsure ?? []]).filter((v) => !isSure.has(v)))) });
}

/**
 * A report read as running text, beside a table of calculated values only (`calc`): as running text the
 * table's lone header would not count as one, so its calculated values would be taken for found ones.
 * Only the values the text itself marks as found are kept ("Found m/z: 137.0597", even when it is the
 * calculated value); with none, the table of calculated values.
 */
function withCalculated(prose: ReportData, calc: ReportData): ReportData {
  // (only values the text marks as found: any other number there, a calculated value or another column of the
  // table such as a neutral mass, would be taken for a found m/z)
  const keep = prose.mz.map((v, i) => (prose.measured.has(r6(v)) ? i : -1)).filter((i) => i >= 0);
  if (!keep.length) return calc;
  return { ...prose, mz: keep.map((i) => prose.mz[i]), intensity: keep.map((i) => prose.intensity[i] ?? NaN), calculated: [...new Set([...prose.calculated, ...calc.calculated])] };
}

// ---------------------------------------------------------------- Excel .xlsx

const XLSX_MAX_COLUMN = 16384, XLSX_MAX_COLUMNS = 256, XLSX_MAX_CELLS = 1_000_000;

/** A character written by its number, or the entity as written when the number has no character (past U+10FFFF, NUL or a surrogate half). */
const entityChar = (m: string, n: number): string => charOfNumber(n) ?? m;
const xmlText = (s: string): string => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, n) => entityChar(m, Number(n))).replace(/&#x([0-9a-f]+);/gi, (m, n) => entityChar(m, parseInt(n, 16))).replace(/&amp;/g, '&');

function columnIndex(ref: string): number {
  const m = /^[A-Z]{1,8}/.exec(ref.toUpperCase());
  if (!m) return -1;
  let n = 0;
  for (const ch of m[0]) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

function excelNumber(text: string): string {
  const v = Number(text);
  if (!Number.isFinite(v)) return text;
  return v !== Math.trunc(v) || text.includes('.') ? trimEndChars(v.toFixed(8), '0').replace(/\.$/, '') : String(Math.trunc(v));
}

function xlsxPartWanted(name: string): boolean {
  return name === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(name);
}

const sheetNumber = (part: string): number => Number(/(\d+)\.xml$/.exec(part)![1]);
/** The numbers of the sheets' parts, in the order xlsxRows gives the sheets. */
function xlsxSheetNumbers(content: Uint8Array): number[] {
  const out: number[] = [];
  unzipSync(content, { filter: (f) => { if (xlsxPartWanted(f.name) && f.name.startsWith('xl/worksheets/')) out.push(sheetNumber(f.name)); return false; } });
  return out.sort((a, b) => a - b);
}

/** The text of a shared or an inline string (its t elements), without its phonetic guide's (rPh, ECMA-376 Part 1, 18.4.6). */
function cellString(inner: string): string {
  let out = '', from = -1, guide = false;
  for (const m of inner.matchAll(/<(\/?)(?:\w+:)?(t|rPh)(?:\s[^>]*)?>/g)) {
    if (m[0].endsWith('/>')) continue;
    if (m[2] === 'rPh') { guide = !m[1]; from = -1; } else if (!m[1]) { if (!guide && from < 0) from = m.index + m[0].length; } else if (from >= 0) { out += xmlText(inner.slice(from, m.index)); from = -1; }
  }
  return out;
}

/** Every sheet of an .xlsx workbook as rows of cell texts (shared and inline strings resolved). */
export function xlsxRows(content: Uint8Array, maxRows = 100000, rowCounts?: number[]): string[][][] {
  // (fflate unpacks an entry into a buffer of its stated size, so the stated sizes are checked, each
  // and added up, before anything is unpacked, and a file stating too much is refused)
  let total = 0, largest = 0;
  unzipSync(content, { filter: (f) => { if (xlsxPartWanted(f.name)) { const n = zipEntryBytes(f); total += n; largest = Math.max(largest, n); } return false; } });
  const tooLarge = () => new ReportReadError('This Excel file is too large to read here. Save the peak list as CSV and add that.');
  if (total > XLSX_MAX_TOTAL_BYTES || largest > XLSX_MAX_PART_BYTES) throw tooLarge();
  const files = unzipSync(content, {
    filter: (f) => {
      const wanted = xlsxPartWanted(f.name);
      if (wanted && zipEntryBytes(f) > XLSX_MAX_PART_BYTES) throw tooLarge();
      return wanted;
    },
  });
  const dec = new TextDecoder();
  const shared: string[] = [];
  if (files['xl/sharedStrings.xml']) {
    for (const si of elements(dec.decode(files['xl/sharedStrings.xml']), 'si')) shared.push(cellString(si.inner));
  }
  const sheets = Object.keys(files).filter((n) => n.startsWith('xl/worksheets/')).sort((a, b) => sheetNumber(a) - sheetNumber(b));
  const out: string[][][] = [];
  let budget = XLSX_MAX_CELLS;
  for (const name of sheets) {
    const sparse: Map<number, string>[] = [];
    let read = 0, rowsThere = 0;
    for (const row of elements(dec.decode(files[name]), 'row')) {
      if (sparse.length >= maxRows || read >= budget) {
        // (past the rows read: only counted, for how many are left out)
        if (!rowCounts) break;
        if (/<(?:\w+:)?c[\s/>]/.test(row.inner)) rowsThere++;
        continue;
      }
      const cells = new Map<number, string>();
      // (a cell with no address stands after the last column so far)
      let last = -1;
      for (const c of elements(row.inner, 'c')) {
        const ref = attr(c.attrs, 'r') ?? '';
        const col = ref ? columnIndex(ref) : last + 1;
        if (col < 0 || col >= XLSX_MAX_COLUMN) continue;
        const t = attr(c.attrs, 't') ?? '';
        const vm = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(c.inner);
        let text: string;
        if (t === 's' && vm) { const k = Number(vm[1].trim()); text = Number.isInteger(k) && k >= 0 && k < shared.length ? shared[k] : ''; }
        else if (t === 'inlineStr') text = cellString(c.inner);
        else { text = vm ? xmlText(vm[1]) : ''; if (!['str', 'b', 'e'].includes(t) && text) text = excelNumber(text); }
        cells.set(col, text);
        last = Math.max(last, col);
      }
      if (!cells.size) continue;
      sparse.push(cells);
      rowsThere++;
      read += cells.size;
    }
    rowCounts?.push(rowsThere);
    const used = [...new Set(sparse.flatMap((c) => [...c.keys()]))].sort((a, b) => a - b).slice(0, XLSX_MAX_COLUMNS);
    const keep = used.length ? sparse.slice(0, Math.max(1, Math.floor(budget / used.length))) : sparse;
    const rows = keep.map((c) => used.map((col) => c.get(col) ?? ''));
    budget = Math.max(0, budget - rows.length * used.length);
    out.push(rows);
  }
  return out;
}

/** The names of a workbook's sheets by the number of their part (xl/worksheets/sheet2.xml: 2), as xl/workbook.xml and its relations give them; none that can't be read. */
function xlsxSheetNames(content: Uint8Array): Map<number, string> {
  const out = new Map<number, string>();
  const wanted = (name: string): boolean => name === 'xl/workbook.xml' || name === 'xl/_rels/workbook.xml.rels';
  // (a list of names is small: one stating more than this isn't read)
  const files = unzipSync(content, { filter: (f) => wanted(f.name) && zipEntryBytes(f) <= 4_000_000 });
  if (!files['xl/workbook.xml'] || !files['xl/_rels/workbook.xml.rels']) return out;
  const dec = new TextDecoder();
  const parts = new Map<string, number>();
  for (const m of dec.decode(files['xl/_rels/workbook.xml.rels']).matchAll(/<(?:\w+:)?Relationship\s([^<>]*)>/g)) {
    const n = /(?:^|\/)worksheets\/sheet(\d+)\.xml$/.exec(attr(m[1], 'Target') ?? '');
    if (n) parts.set(attr(m[1], 'Id') ?? '', Number(n[1]));
  }
  for (const m of dec.decode(files['xl/workbook.xml']).matchAll(/<(?:\w+:)?sheet\s([^<>]*)>/g)) {
    const n = parts.get(/(?:^|\s)\w+:id\s*=\s*["']([^"']*)["']/.exec(m[1])?.[1] ?? '');
    if (n !== undefined) out.set(n, xmlText(attr(m[1], 'name') ?? ''));
  }
  return out;
}

const PATTERN_WORD = /\b(?:isotop\w{0,6}|patterns?|distributions?|envelopes?)\b/;
/**
 * What a sheet's name or title says of its m/z values: 'simulated' for a simulated or calculated isotope pattern, which is
 * never what was observed; 'aside' for a calibration, a lock mass or calculated values, which may still hold the sample's own
 * (so they are only passed over when another sheet has a value as good: chooseMatch); '' for the sample's, as for any name
 * that says they were measured ("Obs vs Calc", "Calibrated peaks", "Lock mass corrected").
 */
export function sheetSays(said: string): '' | 'aside' | 'simulated' {
  // ("SIM" in capitals is selected ion monitoring)
  const t = said.slice(0, 200).replace(/\bSIM\b/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase()
    .replace(/\bnot\s(?:measured|observed|found|experimental)\b/g, ' ');
  if (/\b(?:obsd?|observed|exp|exptl?|expt|experiment(?:al)?|found|measured|acquired|raw|vs|versus|(?:re)?calibrated|corrected|post[\s-]?calibration|after calibration)\b/.test(t)) return '';
  const calculated = /\b(?:theor(?:y|etical)?|theo|calc(?:d|ulated|ulation|ulations)?|predicted|expected|computed)\b/.test(t);
  if (/\bsimulat(?:ed|ions?)\d{0,3}\b/.test(t) || (calculated && PATTERN_WORD.test(t))) return 'simulated';
  if (calculated || /\bsim\b/.test(t) || /\bisotop\w{0,6} (?:pattern|distribution|envelope)s?\b/.test(t)) return 'aside';
  return /\b(?:calibrations?|calibrants?|lock\s?-?\s?mass(?:es)?)\b/.test(t) && !/\b(?:peaks?|data|scans?|runs?|samples?|reports?|results?)\b/.test(t) ? 'aside' : '';
}
/** What a sheet says of its m/z values, by its name or else its title, the text alone in its first row; never one whose header says they were measured. */
function sheetKind(name: string, rows: string[][], d: ReportData): '' | 'aside' | 'simulated' {
  if (d.measured.size) return '';
  const first = rows.find((r) => r.some((c) => c.trim()))?.filter((c) => c.trim());
  const title = first?.length === 1 ? first[0].trim() : '';
  // (a title is read when it starts with what the values are, or has it in brackets: "Peaks matched to theoretical masses" and the
  // setting "Calibration: internal" say nothing of them, but "Simulated: C12H14NO" does)
  const titled = /^\W{0,3}(?:sim|theo|calc|calib|predict|comput|lock|isotop)/i.test(title) || /\((?:simulat|theoretic|calculat)[^()]*\)/i.test(title);
  const setting = /^\W{0,3}(?:calib\w*|lock[\s-]?mass|theoretical|calc\w*)\s?[:=]/i.test(title) || /[:=]\s?(?:no|none|off|false|yes|on|true)\b/i.test(title);
  const byName = sheetSays(name), byTitle = titled && !setting ? sheetSays(title) : '';
  return byName === 'simulated' || byTitle === 'simulated' ? 'simulated' : byName || byTitle;
}

export function readXlsx(content: Uint8Array): ReportData {
  let sheets: string[][][];
  try { sheets = xlsxRows(content); } catch (e) { if (e instanceof ReportReadError) throw e; throw new ReportReadError('This Excel file could not be read (it may be damaged).'); }
  const tables: ReportData[] = [];
  const calcSheets: ReportData[] = [];
  /** The sheets of peaks that all have no intensity: read as text below, they would give those as found. */
  const silent = new Map<number, ReportData>();
  /** One of those that is of the sample: beside it a simulated pattern is left out too. */
  let quiet: ReportData | null = null as ReportData | null;
  /** The sheets whose m/z are under a header naming them (a sheet of numbers alone, such as a calibration list, is read only when no sheet has one). */
  const headed = new Set<ReportData>();
  /** The sheets that say they hold a simulated pattern: left out beside a sheet that has peaks. */
  const simulated = new Set<ReportData>();
  /** The sheets whose values may not be the sample's (a calibration): theirs are only the found m/z when no other sheet has one as good. */
  const aside = new Set<ReportData>();
  let names = new Map<number, string>();
  if (sheets.length > 1) try { names = xlsxSheetNames(content); } catch { /* (read without their names) */ }
  const numbers = names.size ? xlsxSheetNumbers(content) : [];
  for (const [i, rows] of sheets.entries()) {
    const table = tableValues(rows, false, 'Excel file'), d = table && onlySure(table, sheetText(rows));
    const says = d && (d.mz.length || d.noIntensity) && sheets.length > 1 ? sheetKind(names.get(numbers[i]) ?? '', rows, d) : '';
    if (d && says) (says === 'simulated' ? simulated : aside).add(d);
    if (d?.noIntensity) { silent.set(i, d); if (says !== 'simulated') quiet = d; }
    if (d && d.mz.length) { tables.push(d); if (hasMassHeader(rows)) headed.add(d); }
    // (every sheet's calculated values: a second sheet's would otherwise be read as found ones below)
    else if (d && !d.mz.length && d.calculated.length) calcSheets.push(d);
  }
  const calcOnly = calcSheets.length ? { ...calcSheets[0], calculated: [...new Set(calcSheets.flatMap((d) => d.calculated))] } : null;
  // (a simulated pattern's m/z is nearer the calculated mass than what was observed, so it would be taken for the found one)
  if (quiet && tables.length && tables.every((d) => simulated.has(d))) return { ...quiet, calculated: calcOnly?.calculated ?? quiet.calculated };
  // (counted among the sheets with peaks: a simulated one with no intensity at all is none of them)
  if (tables.some((d) => simulated.has(d)) && tables.some((d) => !simulated.has(d))) tables.splice(0, tables.length, ...tables.filter((d) => !simulated.has(d)));
  // (the m/z of every sheet with a table of them, each sheet's found values kept as found; a list with no header only when no
  // sheet of the sample's has one)
  const own = tables.filter((d) => headed.has(d) && !aside.has(d));
  if (own.length) tables.splice(0, tables.length, ...tables.filter((d) => headed.has(d)));
  // (only a calibration or calculated sheet has one: numbers with no header are no better than its own)
  else if (tables.some((d) => headed.has(d))) aside.clear();
  if (tables.length === 1) return tables[0];
  if (tables.length) {
    const merged = mergedText(tables, 'Excel file');
    const mine = new Set(tables.filter((d) => !aside.has(d)).flatMap((d) => d.mz.map(r6)));
    const doubtful = mine.size ? tables.filter((d) => aside.has(d)).flatMap((d) => d.mz.map(r6)).filter((v) => !mine.has(v)) : [];
    if (doubtful.length) merged.aside = new Set(doubtful);
    if (tables.some((d) => d.profile)) { merged.profile = true; merged.scans = tables.reduce((n, d) => n + d.scans, 0); }
    return merged;
  }
  // (each sheet read on its own: a header on one sheet says nothing of the values on the next)
  if (silent.size && silent.size === sheets.length) return calcOnly ? { ...calcOnly, noIntensity: true } : silent.get(0)!;
  const each = sheets.filter((_rows, i) => !silent.has(i)).map((rows) => onlySure(parseReportText(rows.map((r) => r.join('  ')).join('\n'), 'Excel file'), sheetText(rows)));
  const prose = each.length === 1 ? each[0] : mergedText(each, 'Excel file');
  // (a table of calculated values only, under its header, gives no found m/z, and read as running text its
  // lone header would not count as one, so the calculated value would be taken for a found one: the table
  // is kept unless the text marks a value as found, by a label beside it: withCalculated)
  const read = calcOnly ? withCalculated(prose, calcOnly) : prose;
  return silent.size && !read.mz.length ? { ...read, noIntensity: true } : read;
}

// ---------------------------------------------------------------- picking the found m/z

/** Whether a report's value can be of an ion of this charge (0: any): one from a scan of ions of the other sign can't. */
const ofCharge = (d: ReportData, i: number, charge: number): boolean => !charge || !d.polarity?.[i] || d.polarity[i] === Math.sign(charge);

/** Whether a value is the calculated m/z as a program writes it: to its last decimal, but for one in the fourth (programs' atomic masses differ a little). */
const isCalculated = (value: number, calc: number, { places, other }: Unnamed): boolean => {
  const within = Math.max(1.1e-4, 0.51 * 10 ** -places), off = Math.abs(value - calc);
  // (under a name that is none of a measured one, also as a program gives it that leaves the electron's mass out: CODATA 2018)
  return off <= within || (!!other && Math.abs(off - 0.00054858) <= within);
};

/** The most values listed for the chemist to choose from. */
const MOST_CANDIDATES = 8;

/** The report value used as the found m/z of an ion with `charge`, and those to choose from (see the top of this file); null when none is close enough. */
export function chooseMatch(reports: ReportData[], peaks: Peak[], tolerance: number, charge = 0): Match | null {
  const less = (a: number[], b: number[]): number => { const at = a.findIndex((k, i) => k !== b[i]); return at < 0 ? 0 : a[at] - b[at]; };
  let bestKey: number[] | null = null, best: Match | null = null;
  const listed = new Map<string, { key: number[]; of: Candidate; before: boolean }>();
  for (const rep of reports) {
    if (!rep.readable) continue;
    const ask = !rep.spectrum, { before } = rep, more = ask ? [...rep.doubted ?? [], ...(before !== undefined && rep.calculated.some((v) => r6(v) === before) ? [before] : [])] : [], values = more.length ? [...rep.mz, ...more] : rep.mz;
    for (const peak of peaks) {
      const window = peak.mz * tolerance * 1e-6;
      for (const [i, value] of values.entries()) {
        if (Math.abs(value - peak.mz) > window + 1e-12 || !ofCharge(rep, i, charge)) continue;
        const ppm = ((value - peak.mz) / peak.mz) * 1e6;
        const measured = isMeasured(rep, value);
        const aside = !!rep.aside?.has(r6(value));
        const calls = !!rep.calls?.has(r6(value)) || i >= rep.mz.length;
        const unsure = calls || !!rep.unsure?.has(r6(value)) || (!!rep.unnamed?.has(r6(value)) && peaks.some((p) => isCalculated(value, p.mz, rep.unnamed!.get(r6(value))!)));
        const key = [calls ? 2 : unsure ? 1 : 0, aside ? 1 : 0, measured ? 0 : 1, peak.mono ? 0 : 1, Math.abs(ppm)], line = rep.lines?.get(r6(value));
        const found: Candidate = { mz: value, file: rep.name, peak, ppm, measured, ...(aside ? { aside } : {}), ...(unsure ? { unsure } : {}), ...(calls ? { calls } : {}), ...(line ? { line } : {}) };
        const was = before === r6(value);
        if (ask || unsure || was) {
          const id = `${rep.name}\n${formatMz(value)}`, old = listed.get(id);
          if (!old || was || (!old.before && less(key, old.key) < 0)) listed.set(id, { key, of: found, before: was });
        }
        // (a spectrum's own peak before what a report says)
        const whole = [unsure ? 1 : 0, ask ? 1 : 0, ...key];
        if (!bestKey || less(whole, bestKey) < 0) { bestKey = whole; best = { ...found, ...(ask ? { ask } : {}) }; }
      }
    }
  }
  const all = [...listed.values()].sort((a, b) => less(a.key, b.key));
  // (another isotope's peak only when the report says more for it than for the monoisotopic one)
  const mono = all.find(({ of }) => of.peak.mono), kept = all.filter(({ key, of, before }) => before || of.peak.mono || !mono || less(key.slice(0, 3), mono.key.slice(0, 3)) < 0);
  const candidates = kept.filter(({ before }, k) => before || k < MOST_CANDIDATES).map(({ of }) => of);
  return best && candidates.length ? { ...best, candidates } : best;
}

/** How a found m/z from a report is written in the Found box (four decimals). */
export const formatMz = (mz: number): string => mz.toFixed(4);

/** Whether the Found box still holds the value filled from a report. */
export function foundIsFromReport(value: Record<string, unknown>): boolean {
  const source = value[FOUND_FROM_KEY];
  const found = String(value.found ?? '').trim();
  if (!source || typeof source !== 'object' || Array.isArray(source) || !found) return false;
  const mz = Number((source as Record<string, unknown>).mz);
  // (the m/z is kept to 6 decimals and the box shows 4 from the unrounded value: 100.0937499 is kept as
  // 100.09375 and shown as 100.0937, so either side of the kept value's rounding counts)
  return Number.isFinite(mz) && [mz, mz - 5e-7, mz + 5e-7].some((m) => found === formatMz(m));
}

/**
 * The reports as chooseMatch takes them, when the one that filled the Found box can't be read now (an
 * online-only file while offline, one open in another program, one not synced yet): the m/z read from it
 * before stands for it, with what the report said of it (`measured`, `aside`: see updateFound; a project saved before
 * that was kept doesn't say, and its value counts as measured, so no unmarked peak takes its place), so the page
 * doesn't say that its report no longer gives it. One that can be read has that
 * value among its candidates (`before`), so a value filled in by an earlier version is not lost to another reading of it.
 */
export function withFilledFrom(reports: readonly ReportData[], value: Record<string, unknown>): ReportData[] {
  if (!foundIsFromReport(value)) return [...reports];
  const { file, mz: kept, measured, aside } = value[FOUND_FROM_KEY] as Record<string, unknown>, mz = Number(kept), one = new Set([r6(mz)]);
  return reports.map((d) => (d.name !== file ? d : d.readable ? { ...d, before: r6(mz) } : { ...d, readable: true, spectrum: true, mz: [mz], intensity: [NaN], measured: measured !== false ? one : new Set<number>(), calculated: [], aside: aside === true ? one : undefined }));
}

/** The value the Found box was filled with or that was chosen for it, among those the reports give now. */
export function keptCandidate(value: Record<string, unknown>, match: Match | null): Candidate | null {
  if (!match || !foundIsFromReport(value)) return null;
  const from = value[FOUND_FROM_KEY] as Record<string, unknown>;
  return [match, ...match.candidates ?? []].find((c) => c.file === from.file && r6(c.mz) === Number(from.mz)) ?? null;
}

/** Whether the value in the Found box was chosen by the chemist from those a report gives. */
export const foundIsPicked = (value: Record<string, unknown>): boolean => foundIsFromReport(value) && (value[FOUND_FROM_KEY] as Record<string, unknown>).picked === true;

/** Put one of the values a report gives (Match.candidates) in the Found box, as the chemist chose it (in `value`; nothing saved): it stays until another is chosen or typed. */
export function pickFound(value: Record<string, unknown>, of: Candidate): void {
  value.found = formatMz(of.mz);
  value[FOUND_FROM_KEY] = { file: of.file, mz: r6(of.mz), measured: !!of.measured, ...(of.aside ? { aside: true } : {}), picked: true };
}

/**
 * Fill the Found box from the reports' match (in `value`; nothing saved) when it is empty. Only a spectrum's peak is filled in,
 * never a report's number (Match.ask) or one that may be the calculated m/z (Match.unsure). A value it holds is never changed or
 * cleared, however it got there: a report can be read another way, replaced or changed by another program, and the page says when the
 * value is not among what the reports give (the found_from of one typed over goes). "filled" or "".
 */
export function updateFound(value: Record<string, unknown>, match: Match | null): 'filled' | '' {
  if (!foundIsFromReport(value)) delete value[FOUND_FROM_KEY];
  if (String(value.found ?? '').trim() || !match || match.ask || match.unsure) return '';
  value.found = formatMz(match.mz);
  value[FOUND_FROM_KEY] = { file: match.file, mz: r6(match.mz), measured: !!match.measured, ...(match.aside ? { aside: true } : {}) };
  return 'filled';
}

/** Take out the value the Found box was filled with from a report that the chemist removes (in `value`; nothing saved): not one chosen from it or typed, which stays. */
export function reportRemoved(value: Record<string, unknown>, file: string): void {
  const from = value[FOUND_FROM_KEY] as Record<string, unknown> | undefined;
  if (from?.file !== file) return;
  if (foundIsFromReport(value) && !foundIsPicked(value)) value.found = '';
  delete value[FOUND_FROM_KEY];
}

/** Whether the Found box has a value with four decimals or more: with fewer, it says too little to compare with the calculated one. */
export const hasFourDecimals = (value: Record<string, unknown>): boolean => /[.,]\d{4}/.test(String(value.found));

/**
 * Whether the found m/z (`found`, the number in the Found box) is the calculated one, `calc`, itself. One from a file is compared as the file gives
 * it, where that has more than the four decimals the box shows: two real values are too often equal to four. A typed one is compared at the four
 * that are printed; with fewer, it says too little.
 */
export function isCalculatedMz(value: Record<string, unknown>, found: number, calc: number): boolean {
  const fromFile = foundIsFromReport(value), mz = fromFile ? Number((value[FOUND_FROM_KEY] as Record<string, unknown>).mz) : found;
  if (mz === found && !hasFourDecimals(value)) return false;
  // (programs' atomic masses differ a little in the fifth decimal, and a file may keep its values as 32-bit numbers, of about 7 digits)
  return !fromFile || mz === Number(formatMz(mz)) ? formatMz(mz) === formatMz(calc) : Math.abs(mz - calc) < Math.max(2e-5, calc * 6e-8);
}

/** When the found m/z was typed and differs from the reports' value by more than the tolerance: the warning ('' otherwise). */
export function differsMessage(value: Record<string, unknown>, match: Match | null, tolerance: number): string {
  const kept = foundIsPicked(value) ? null : keptCandidate(value, match);
  if (kept?.unsure) return `The found m/z (${kept.mz.toFixed(4)}) was filled in from ${kept.file}, which doesn’t say that it was measured: it may be the calculated value. Check it in the report, and type the measured value if it is another.`;
  // (nor does a typed value differ from one that may be the calculated one)
  if (foundIsFromReport(value) || !match || match.unsure) return '';
  const found = Number(String(value.found ?? '').trim().replace(',', '.'));
  if (!Number.isFinite(found) || found <= 0 || !String(value.found ?? '').trim()) return '';
  const ppm = ((found - match.mz) / match.mz) * 1e6;
  if (Math.abs(ppm) <= tolerance || match.candidates?.some((c) => !c.unsure && Math.abs(((found - c.mz) / c.mz) * 1e6) <= tolerance)) return '';
  return `The found m/z you typed (${found.toFixed(4)}) is ${Number.isFinite(ppm) ? `${ppm >= 0 ? '+' : '-'}${Math.abs(ppm).toFixed(1)} ppm` : 'very far'} from the report's value (${match.mz.toFixed(4)} in ${match.file}). Check which is right.`;
}

/** The largest peaks of a data file near the expected m/z (from `below` under to `above` over it; all without one): [m/z, % of the largest], by m/z. */
export function peaksNear(d: ReportData, centre: number | null, charge = 0, below = 2, above = 6, count = 10): [number, number][] {
  let idx = d.mz.map((_, i) => i).filter((i) => ofCharge(d, i, charge));
  if (centre !== null) idx = idx.filter((i) => d.mz[i] >= centre - below && d.mz[i] <= centre + above);
  if (!idx.length) return [];
  const inten = (i: number): number => (Number.isFinite(d.intensity[i]) ? d.intensity[i] : 0);
  const top = [...idx].sort((a, b) => inten(a) - inten(b)).slice(-count);
  const base = maxOf(idx.map(inten)) || 1;
  return top.map((i): [number, number] => [d.mz[i], (inten(i) / base) * 100]).sort((a, b) => a[0] - b[0]);
}

// ---------------------------------------------------------------- printed listings

const LISTING_LINES = 150, LISTING_WIDTH = 110;

/** Table rows as lines in aligned columns (cells cut at `cellMax`); a row with one filled cell (a title) as it is. */
export function aligned(rows: string[][], cellMax = 18): string[] {
  const widths = new Map<number, number>();
  for (const row of rows.slice(0, 2000)) {
    if (row.filter((c) => String(c).trim()).length < 2) continue;
    row.forEach((c, i) => widths.set(i, Math.min(cellMax, Math.max(widths.get(i) ?? 0, String(c).trim().length))));
  }
  return rows.map((row) => {
    const filled = row.map((c) => String(c).trim()).filter(Boolean);
    if (filled.length < 2) return filled[0] ?? '';
    return row.map((cell, i) => {
      let c = String(cell).trim();
      if (c.length > cellMax) c = c.slice(0, cellMax - 1) + '…';
      return c.padEnd(widths.get(i) ?? 0);
    }).join('  ').trimEnd();
  });
}

const trimmed = (lines: string[]): string[] => { const out = [...lines]; while (out.length && !out[out.length - 1].trim()) out.pop(); return out; };

/**
 * A text-like report as lines to print in a monospaced listing: delimited tables and Excel
 * sheets in aligned columns, other text as it is (tabs expanded); long lines cut at `width`.
 * [lines, how many were left out]. Never throws: a file that can't be read gives one line saying so.
 */
export function reportListing(bytes: Uint8Array, name: string, most = LISTING_LINES, width = LISTING_WIDTH): [string[], number] {
  const ext = extOf(name);
  try {
    let lines: string[], total: number;
    // (an Excel or OpenDocument file saved with a password, under any name, as readBytes says: not printed as its zip's bytes)
    if (passwordKind(bytes) !== null || (isZip(bytes) && odfWithPassword(bytes))) throw new ReportReadError(LISTING_PASSWORD);
    if (ext === '.xlsx' || ext === '.xlsm') {
      const counts: number[] = [];
      const sheets = xlsxRows(bytes, most + 1000, counts);
      lines = trimmed(aligned(sheets.flatMap((s) => [...s, []])));
      // (the rows of each sheet past those read count too)
      total = lines.length + sheets.reduce((n, s, i) => n + Math.max(0, (counts[i] ?? s.length) - s.length), 0);
    } else {
      if (bytes.length > MAX_FILE_BYTES) throw new ReportReadError(`this file is too large to read here (${Math.round(bytes.length / 1e6)} MB): export a peak list or a PDF report and add that`);
      const text = decode(bytes);
      if (['.csv', '.tsv', '.tab'].includes(ext)) {
        lines = trimmed(aligned(splitRows(text)[0]));
        total = lines.length;
      } else {
        const raw = text.split(/\r\n?|\n/);
        total = raw.length;
        while (total && !raw[total - 1].trim()) total--;
        lines = raw.slice(0, Math.min(total, most)).map((l) => {
          let out = '';
          for (const ch of l) out += ch === '\t' ? ' '.repeat(8 - (out.length % 8)) : ch;
          return out.trimEnd();
        });
      }
    }
    return [lines.slice(0, most).map((l) => (l.length <= width ? l : l.slice(0, width - 1) + '…')), Math.max(0, total - most)];
  } catch (e) {
    // (a file that is simply too large says so; anything else is taken to be damaged)
    if (e instanceof ReportReadError) return [[`(could not be read: ${e.message.replace(/^This/, 'this').replace(/\.$/, '')})`], 0];
    return [[`(could not be read: this ${ext === '.xlsx' || ext === '.xlsm' ? 'Excel file' : 'file'} may be damaged)`], 0];
  }
}

/** Why reportListing could not print a file saved with a password (its line reads "(could not be read: …)"). */
export const LISTING_PASSWORD = 'this file is protected with a password: open it in the program that made it, take the password off, save it again and add it again';

/** True for the one line reportListing gives for a file it could not read. */
export const listingFailed = (lines: string[]): boolean => lines.length === 1 && lines[0].startsWith('(could not be read');
