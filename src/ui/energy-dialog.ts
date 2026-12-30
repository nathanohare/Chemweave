// Insert ▸ Energy Diagram… (and Edit Energy Diagram…): an Interactive Reaction Coordinate Studio
// with direct vertical level dragging on the live diagram stage, ghost + state insertion along the
// reaction coordinate, click-two-states ΔG span brackets, a selected-state inspector bar, and a
// collapsible Bulk Table drawer with multi-row TSV/CSV paste.

import { bindNumericStep, setAutoNumber } from './num-range';
import { dialogChanged, markDialogChanged } from './outside-click';
import { FONT_GROUPS } from '../fonts';
import {
  type energyAutoLook,
  bracketText,
  energyKind,
  energyLevelAt,
  energyPlotGeometry,
  energyPreviewTransform,
  energySpanAt,
  energyZero,
  joinDash,
  keptZero,
  labelFromParts,
  labelParts,
  xFracAtX,
  ENERGY_DEFAULTS,
  ENERGY_PRESETS,
  PATH_COLOURS,
  isTsLabel,
  isTsParts,
  nextTsName,
  withoutTsMarks,
  type EnergyBracket,
  type EnergyDash,
  type EnergyData,
  type EnergyGapPoint,
  type EnergyLook,
  type EnergyPath,
  type EnergyPlotGeometry,
  type EnergyPoint,
  type EnergyPreviewTransform,
  type GeomLook,
  type GeomView,
  type LabelPart,
  noValueMark,
} from '../design/energy';
import { askGeomView } from './geom-view-dialog';
import { HARTREE, isExcitedEnergy, pickEnergy, readQmOutput, speciesName, type QmAtom, type QmResult } from '../chem/qm-output';
import { qmBonds, skeletonMolfile } from '../chem/qm-bonds';
import type { Contents } from '../model';
import { popupMenu } from './popup-menu';
import { RichField } from './rich-field';
import { nameFromField } from './rich-names';
import { AwaitedAnswers, arrivedText, onWindowEdit, waitingText } from './awaited-answers';
import { AnswerOrder, NEWER_STRUCTURE } from './answer-order';
import { ask } from './ask';
import { typedChemistryText } from '../chem/text-molfile';
import { bindSizeInputs } from './size-units';
import { copyWasRefused } from '../io/clipboard';
import { isCellBlock } from './paste-cells';
import { fixedText } from './minus-text';

/** How the last diagram was styled, so a new one starts the same way. */
let lastLook: Pick<EnergyData, 'style' | 'values' | 'digits' | 'axis' | 'yLabel' | 'xLabel' | 'barrier' | 'overall' | 'quantity' | 'unit'> = { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol' };

/** A cell of the table: what is typed, and what came from a Gaussian or ORCA file. */
/** `key`: the species' own number while the window is open, so a structure looked up for it finds it again after the table changes. */
interface Cell {
  key?: number; label: string; rich?: LabelPart[]; g: string; eh?: number; geom?: QmAtom[]; ehs?: EnergyPoint['ehs']; flat?: EnergyPoint['flat']; drawn?: Contents; view?: GeomView; geomState?: EnergyPoint['geomState'];
  /**
   * The value as typed with its own unit ("52 kJ/mol", `from`) that a change of unit turned into `g`
   * (the text it wrote, `g`): the next change works from it while the cell still holds that text, and
   * not once anything else (typing, the inspector, a drag, a paste) has changed it.
   */
  typed?: { from: string; g: string };
  /** The level of theory of the file the energy was read from, while the window is open: for the caption and the mixed-theory note. */
  theory?: string;
}

/** Drawing a species' structure from the window: in the drawing area, from the clipboard, from a name or SMILES, and a small picture of one. */
export interface EnergyStructureHooks {
  /** Draw or edit it in the drawing area (the window waits); null when canceled. */
  edit(contents: Contents | null, title: string): Promise<Contents | null>;
  /** The structure on the clipboard, or a reason there is none. */
  paste(): Promise<Contents | { error: string }>;
  /** A structure from a name, SMILES or CAS number, or a reason it could not be read. */
  fromText(text: string): Promise<Contents | { error: string }>;
  /** Paint a small picture of it. */
  thumb(contents: Contents, canvas: HTMLCanvasElement): void;
  /** The sizes and line widths of a diagram that sets none of its own. */
  auto?(): ReturnType<typeof energyAutoLook>;
}

export { energyKind };

/** A number written with a decimal comma ("-1,5", "1,5e-3"), optionally signed with a plus, hyphen, minus sign or en dash. */
export function isDecimalCommaNumber(s: string): boolean {
  return /^[+\-−–]?\d+,\d+(?:[eE][+\-−–]?\d+)?$/.test(s);
}

// (a table's mark for a cell with no value, "-" or "n/a": design/energy.ts, which the command line reads with too)
export { noValueMark };

/** Text made only of digits, separators and spaces, optionally signed (plus, hyphen, minus sign, en dash). */
export function looksNumeric(s: string): boolean {
  // (with a power of ten after it, as a program or a spreadsheet writes a small or large value: "1e-3", "2.5E+4")
  return /^[+\-−–]?[\d.,\s]+(?:[eE][+\-−–]?\d+)?$/.test(s);
}

/**
 * Whether a piece of a pasted line is one energy written with a decimal comma that nothing else in it
 * could be read differently: a digit on each side of the one comma, and either a unit after the number
 * (the window's or one it does not read, as copied tables write it: "0,1 Eh", "0,1 kJ/mol", "0,1 a.u.", "0,1kT", "0,1cm-1"), an exponent ("1,5e-3") or thousands
 * marks before the comma ("1.234,5", "1 234,5"). A bare "1,5" is no such value here (it may be two cells:
 * "12,15" after a name), and "1,234.5" and "1,234,567" write their commas as thousands marks.
 */
function commaValue(s: string): boolean {
  // (an energy is a few characters: a long piece is no value, and is not matched)
  if (s.length > 80) return false;
  const bare = numberText(s);
  if (!bare) return false;
  let text = bare.text, unit = bare.unit !== undefined;
  if (!unit) {
    // (after a space, or one of the units tables write against the number: "0,1kJ"; a letter right after
    // the digits is no unit, as in "1,2a", a compound's number)
    const m = /^([+\-−–]?[\d.,\s]*\d(?:[eE][+\-−–]?\d+)?)(?:\s+|(?=(?:kJ|kcal|cal|J|Ha|au|a\.u\.|kT|cm-1|cm⁻¹)(?![A-Za-z])))[A-Za-zµμ°][A-Za-zµμ°/·.\s^\-−–⁻¹0-9]*$/.exec(text);
    if (m) { text = m[1]; unit = true; }
  }
  // (an exponent is written only by a number: "1,5e-3" is one energy)
  if (!unit && /^[+\-−–]?\d+,\d+e[+\-−–]?\d+$/i.test(text)) return true;
  if ((text.match(/,/g) ?? []).length !== 1 || !/\d,\d/.test(text) || text.lastIndexOf(',') < text.lastIndexOf('.') || energyNumber(text) === null) return false;
  return unit || text.includes('.') || /\d[ \u00a0\u202f]\d{3},/.test(text);
}

/** The most lines of the table a paste makes: a longer list is no reaction profile, and takes seconds to lay out. */
const MOST_ROWS = 500;
/** The largest calculation output read, in bytes. */
const MOST_OUTPUT = 300 * 2 ** 20;

/** Private-use marks that stand in for a quoted cell while the rest of its line is split (never in a pasted line, which is then left alone). */
const OPEN = '\uE000', CLOSE = '\uE001', NUMBER = '\uE002';
/** Whether a cell is a number: as written, or the mark of a quoted cell that holds one. */
const isNumberCell = (cell: string): boolean => cell.includes(NUMBER) || energyNumber(cell) !== null;

/** Where the quote that closes the one at `at` is, a doubled one inside standing for one; -1 where it isn't closed. */
function closingQuote(line: string, at: number): number {
  // bounded: end goes up by one or two each time
  for (let end = at + 1; end < line.length; end++) if (line[end] === '"') { if (line[end + 1] !== '"') return end; end++; }
  return -1;
}

/**
 * A line read as a table of comma-separated values writes a cell with a comma in it between double quotes
 * ("\"1,2-diol\",0.0"); a doubled quote inside stands for one. Null when no cell opens with a quote (a
 * quote in the middle of a cell, as in 2",3"-diol, is part of its text). Each quoted cell is set aside and
 * the whole line split once as any other, so what is not quoted splits as it would on its own ("\"a\",12,15"
 * is three cells, "SM,TS,\"1,2-diol\"" three), and the quoted cells are put back.
 */
function quotedCells(line: string): string[] | null {
  if (!line.includes('"') || line.includes(OPEN) || line.includes(CLOSE) || line.includes(NUMBER)) return null;
  const held: string[] = [];
  let masked = '', atStart = true;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    const end = ch === '"' && atStart ? closingQuote(line, i) : -1;
    if (end > 0) {
      let cell = line.slice(i + 1, end).replaceAll('""', '"');
      i = end;
      // (text after the closing quote, up to the comma, stays with the cell)
      for (i++; i < line.length && line[i] !== ','; i++) cell += line[i];
      cell = cell.trim();
      // (a number between quotes is a number of the line all the same, so an energy beside it isn't read as the line's only one)
      masked += OPEN + held.length + CLOSE + (energyNumber(cell) !== null || commaValue(cell) ? NUMBER : '');
      held.push(cell);
      if (i < line.length) { masked += ','; atStart = true; }
      continue;
    }
    masked += ch;
    if (ch === ',') atStart = true; else if (!/\s/.test(ch)) atStart = false;
  }
  if (!held.length) return null;
  const back = (cell: string): string => cell.replace(/\uE000(\d+)\uE001\uE002?/g, (_all, k: string) => held[Number(k)] ?? '');
  // (a line with a quoted cell is a table of comma-separated values: with no number in it to tell, it splits on every comma)
  const split = splitPasteLine(masked.trim());
  if (split.length === 1 && split[0].includes(',')) return split[0].split(',').map((c) => back(c.trim()));
  // (so does a part of one with a comma and a space elsewhere, "\"SM\",\"0\",TS, 15": a quoted cell ends at its comma)
  return split.flatMap((c) => (c.includes(OPEN) && c.includes(',') ? joinNames(c.split(',').map((x) => x.trim())).cells : [c])).map(back);
}

/** A cell without the double quotes a spreadsheet copies round one with a quote in it, a doubled quote inside standing for one; any other as it is. */
function unquoted(cell: string): string {
  if (cell.length < 2 || cell[0] !== '"' || !cell.endsWith('"')) return cell;
  const inside = cell.slice(1, -1), single = inside.replaceAll('""', '');
  return single.includes('"') ? cell : inside.replaceAll('""', '"');
}

/** A line cut at its semicolons, but for those in a cell between double quotes ("\"TS; anti\";12,5"); a quote that isn't closed is a letter as any other. */
function semicolonCells(line: string): string[] {
  const out: string[] = [];
  // (`blank`: nothing but spaces in the cell so far, so a quote opens it)
  let from = 0, blank = true;
  for (let i = 0; i <= line.length; i++) {
    if (line[i] === '"' && blank) {
      blank = false;
      const end = closingQuote(line, i);
      if (end > 0) i = end;
    } else if (i === line.length || line[i] === ';') { out.push(line.slice(from, i)); from = i + 1; blank = true; }
    else if (line[i].trim()) blank = false;
  }
  return out;
}

/** The marks that stand for a prime after a locant: ' " ′ ″ ’. */
const isPrime = (c: string | undefined): boolean => c === "'" || c === '"' || c === '\u2032' || c === '\u2033' || c === '\u2019';
/** The number of a piece that is a locant alone ("2", "2'", "2\"", "2′"), else null. */
const locantOf = (t: string): number | null => {
  let n = 0;
  while (n < t.length && t[n] >= '0' && t[n] <= '9') n++;
  if (n === 0) return null;
  for (let k = n; k < t.length; k++) if (!isPrime(t[k])) return null;
  return Number(t.slice(0, n));
};
/** Stereo and position descriptors a name starts with, written as capitals or single letters ("E-2", "N-1", "p-1"). */
const DESCRIPTORS = new Set(['E', 'Z', 'R', 'S', 'N', 'o', 'm', 'p', 'n']);
/**
 * The number of a piece that ends in a locant after a descriptor and a hyphen ("cis-1", "rac-2", "E-2"), else null.
 * The word is a lowercase one (cis, trans, rac, meso, endo, exo, syn, anti, sec, tert, iso) or one of the single
 * letters in DESCRIPTORS, also in brackets ("(E)-1", "(2R)-1"), so a species label such as "TS-1" or "Int-1" is not a prefix.
 */
const prefixedLocant = (t: string): number | null => {
  const at = t.lastIndexOf('-');
  if (at < 1) return null;
  const word = t.slice(0, at);
  if (!DESCRIPTORS.has(word) && !/^[a-z][a-z ]+$/.test(word) && !/^\((?:\d{1,2})?[EZRS]\)$/.test(word)) return null;
  return locantOf(t.slice(at + 1));
};
/** A piece that is a locant, a hyphen and the start of a name ("2-diol", "2'-bipyridine"). */
const startsName = (t: string): number | null => {
  const at = t.indexOf('-');
  if (at < 1 || !/[A-Za-z]/.test(t[at + 1] ?? '')) return null;
  return locantOf(t.slice(0, at));
};

/** The start of a name of two like rings joined, after its second locant ("2'-bipyridine", "1'-bi-2-naphthol", "3'-bicyclohexyl"): not biotin or biocytin, a bicyclo[...] ring or two of a group (bis). */
const TWO_RINGS = /^\d+['"\u2032\u2033\u2019]+-bi(?!o(?!x)|s(?!il)|cyclo\[)-?(?:\d+-)?\(?[a-z]/i;
/** The start of a name with one biotin or biocytin on a numbered place, which has no second locant ("2'-biotinyl"). */
const ONE_BIOTIN = /^\d+['"\u2032\u2033\u2019]+-bio(?!x)/i;
/**
 * Whether a locant may stand before the next one of its set: from 1 up and no more than it, or any up to 10 (the most a joined
 * ring has) without a prime where two rings are joined ("3,2'-bipyridine"; "12,2'-deoxyuridine" and "12,2'-biotinyl" are an energy and a name).
 */
const inStep = (piece: string, v: number, next: string, bound: number): boolean =>
  v >= 1 && ((v <= bound && !(ONE_BIOTIN.test(next) && !isPrime(piece[piece.length - 1]))) || (v <= 10 && !isPrime(piece[piece.length - 1]) && TWO_RINGS.test(next)));

/** Where a name that ends in a hyphen and a locant at piece `end` goes on to: past each further set of its locants ("1,2-dibromo-4,5-dimethylbenzene"), each from 1 up and in any order ("4,7-dibromo-2,1,3-benzothiadiazole"). */
function setsEnd(pieces: string[], end: number): number {
  // bounded: `end` goes up each time round, to the last piece at most
  for (;;) {
    const first = /[A-Za-z)\]]-(\d+['"\u2032\u2033\u2019]*)$/.exec(pieces[end])?.[1];
    if (!first) return end;
    let m = end + 1;
    while (m < pieces.length && locantOf(pieces[m]) !== null) m++;
    if (m >= pieces.length || startsName(pieces[m]) === null) return end;
    if (locantOf(first) === 0) return end;
    for (let k = end + 1; k < m; k++) if (locantOf(pieces[k]) === 0) return end;
    end = m;
  }
}

/**
 * A decimal-comma energy with an exponent split on its comma ("1" then "5e-3 a.u.") made one cell again, in any column. Only a digit from
 * 1 to 9 before the comma, as an exponent is written: "0" then "1e-3" are two energies. With no unit after them, only where every number
 * of the line is such a pair ("TS,1,5e-3,2,5e-3"): beside any other number ("TS,0,5,1e-3") the commas are between the cells.
 */
function rejoinExponents(cells: string[]): string[] {
  const pair = (i: number): boolean => cells[i + 1] !== undefined && /^[+\-−–]?[1-9]$/.test(cells[i]) && /^\d+[eE][+\-−–]?\d/.test(cells[i + 1]) && commaValue(`${cells[i]},${cells[i + 1]}`);
  const bare = (i: number): boolean => /^\d+[eE][+\-−–]?\d+$/.test(cells[i + 1]);
  // (a line that starts with a number is energies alone, "1,5e-3,2,5e-3", or its first is a name, "1,5e-3,")
  let all = true;
  const named = !isNumberCell(cells[0]);
  for (let i = 0; all && i < cells.length; i++) if (pair(i)) i++; else if (!named || isNumberCell(cells[i])) all = false;
  const out: string[] = [];
  for (let i = 0; i < cells.length; i++) {
    if (pair(i) && (all || !bare(i))) { out.push(`${cells[i]},${cells[i + 1]}`); i++; } else out.push(cells[i]);
  }
  return out;
}

/**
 * Pieces of a line split on its commas, with a name's own commas put back: locants before a name
 * ("1,2-diol": the number pieces then "2-diol", in order and from 1 up, so an energy of 0 or a
 * larger one before the name stays a cell of its own), a name with several sets ("1,2-dibromo-4,5-dimethyl...")
 * or a word before the first ("cis-1,2-diol"), a repeated atom or locant ("N,N-DMF", "N,N'-DCC": "N" then
 * "N'-DCC"), and a number then a piece that starts with a hyphen and a letter ("2,-methyl"). `merged` says
 * whether any was put back.
 */
function joinNames(pieces: string[]): { cells: string[]; merged: boolean } {
  const cells: string[] = [];
  let merged = false;
  for (let i = 0; i < pieces.length;) {
    const first = locantOf(pieces[i]) ?? prefixedLocant(pieces[i]);
    if (first !== null) {
      // (the run of locants, found once: the pieces of a long run of numbers are looked at once each)
      let j = i + 1;
      while (j < pieces.length && locantOf(pieces[j]) !== null) j++;
      const name = pieces[j];
      const named = name === undefined ? null : startsName(name);
      if (name !== undefined && (named !== null || (/^-[A-Za-z]/.test(name) && j > i))) {
        // (the locants in step with the name's own: each from 1 up and no more than the next)
        let k = j, bound = named ?? Infinity;
        while (k > i) {
          const v = locantOf(pieces[k - 1]) ?? prefixedLocant(pieces[k - 1]);
          if (v === null || !inStep(pieces[k - 1], v, pieces[k], bound)) break;
          bound = v;
          k--;
        }
        if (k < j) {
          for (let x = i; x < k; x++) cells.push(pieces[x]);
          const end = setsEnd(pieces, j);
          cells.push(pieces.slice(k, end + 1).join(','));
          merged = true;
          i = end + 1;
          continue;
        }
      }
      for (let x = i; x < j; x++) cells.push(pieces[x]);
      i = j;
      continue;
    }
    // (a repeated atom or locant: "N" then "N-DMF" or "N'-DCC")
    const base = pieces[i], next = pieces[i + 1];
    if (base && next !== undefined && /^[A-Za-z]{1,2}['"\u2032\u2033\u2019]?$/.test(base)) {
      const plain = isPrime(base[base.length - 1]) ? base.slice(0, -1) : base;
      let k = plain.length;
      if (next.startsWith(plain)) {
        while (isPrime(next[k])) k++;
        if (next[k] === '-') { const end = setsEnd(pieces, i + 1); cells.push(pieces.slice(i, end + 1).join(',')); merged = true; i = end + 1; continue; }
      }
    }
    cells.push(pieces[i]);
    i++;
  }
  return { cells, merged };
}

/** What the level of theory says after it on a diagram of electronic energies. */
const ELECTRONIC = ' (electronic energies)';

/**
 * One pasted line as cells: tab-separated cells, else comma-separated when some part is a number
 * ("A1,5" is the name A1 and the energy 5), else the whole line ("-1,5", "1.234,5" or "0,1 Eh" is one
 * number with a decimal comma). A comma and a space ends a cell ("TS1, 0,1 Eh" is the name TS1 and
 * the energy 0,1 Eh; "0,1 Eh, 0,2 Eh" is two), and so does the first comma after a name that is not
 * a number when what follows can only be one number ("TS1,0,1 Eh"; "TS1,0,1" is three cells).
 */
export function splitPasteLine(ln: string): string[] {
  if (ln.includes('\t')) return ln.split('\t').map((s) => unquoted(s.trim()));
  const clean = ln.trim();
  // (semicolons between the cells, as a CSV file has them where the comma is the decimal mark: "TS;0,1"; a name
  // with a semicolon in it and no energy beside it stays whole)
  if (clean.includes(';')) {
    const parts = semicolonCells(clean).map((s) => quotedCells(s.trim())?.join(',') ?? s.trim());
    if (parts.some((p) => energyNumber(p) !== null || commaValue(p) || noValueMark(p))) return parts;
  }
  if (!clean.includes(',')) return [clean];
  const quoted = quotedCells(clean);
  if (quoted) return quoted;
  // (one number with a decimal comma and a unit or footnote mark after it, "0,1 Eh" or "-1,5 kcal/mol*", is one cell too)
  const whole = (p: string): boolean => {
    const bare = numberText(p)?.text;
    return isDecimalCommaNumber(p) || !!(bare && isDecimalCommaNumber(bare)) || commaValue(p);
  };
  if (whole(clean)) return [clean];
  const isValue = (p: string) => energyNumber(p) !== null || commaValue(p);
  // (a comma and a space between cells: a decimal comma in a cell stays, and any other comma in one
  // ends a cell, as it does in a line with no comma and space: "TS,12, 15" is three cells)
  if (/,\s/.test(clean)) {
    const parts = clean.split(/,\s+/).map((s) => s.trim());
    // (a cell marked as having no value, "-" or "n/a", is an energy's cell too: "TS, -" is a name and an empty energy)
    if (parts.length >= 2 && parts.some((p) => isValue(p) || noValueMark(p))) {
      return parts.flatMap((p) => {
        // (a part that is a number as it stands, "1,234.5" with thousands marks, stays whole)
        if (!p.includes(',') || whole(p) || energyNumber(p) !== null) return [p];
        // (a name with a comma in it, "1,2-diol" or "N,N-DMF", stays whole: a part is split on its commas only
        // when it ends in a number, as "TS,12" does)
        const joined = joinNames(p.split(',').map((c) => c.trim()));
        if (joined.merged && joined.cells.length === 1) return [p];
        const pieces = joined.cells;
        // (a name put back with an energy cell beside it: "SM,0,1,2-diol" is the name, 0 and the name)
        if (joined.merged && pieces.length > 1 && pieces.some((c) => energyNumber(c) !== null)) return rejoinExponents(pieces);
        const last = pieces[pieces.length - 1];
        const nameEnd = !!last && energyNumber(last) === null && !commaValue(last);
        // (a name with commas put back that ends in a name stays whole; "SM,0,TS" has no name in it, so its commas split)
        if (joined.merged && nameEnd) return [p];
        const cells = splitPasteLine(p);
        if (cells.length > 1) return cells;
        return joined.merged || !nameEnd ? pieces : [p];
      });
    }
  }
  // (a name, then a value that can only be one number: its own comma is a decimal comma, "SM,1,0 kcal/mol";
  // with no unit or thousands marks "TS,12,15" is three cells, as it always was)
  const at = clean.indexOf(',');
  const head = clean.slice(0, at).trim(), rest = clean.slice(at + 1).trim();
  if (head && !isValue(head) && rest && commaValue(rest)) return [head, rest];
  const joined = joinNames(clean.split(',').map((s) => s.trim()));
  const parts = joined.cells;
  // (a name with its commas put back makes a cell of its own, whatever else is in the line)
  if (parts.length >= 2 && (joined.merged || parts.some((p) => energyNumber(p) !== null || noValueMark(p)))) {
    // (a name put back, then a decimal-comma energy with no space before it: "1,2-diol,1,5e-3 a.u.")
    const n = parts.length;
    if (joined.merged && n >= 3 && commaValue(parts[n - 2] + ',' + parts[n - 1])) return [...rejoinExponents(parts.slice(0, n - 2)), parts[n - 2] + ',' + parts[n - 1]];
    return rejoinExponents(parts);
  }
  return [clean];
}

/** The energy units the window offers, as they may be written after a number ("12.5 kcal/mol", "52 kJ mol⁻¹"). */
const UNIT_TEXT: Record<string, RegExp> = {
  'kcal/mol': /kcal\s*(\/\s*mol|mol\s*(\^?[-−–]1|⁻¹))$/i,
  'kJ/mol': /kJ\s*(\/\s*mol|mol\s*(\^?[-−–]1|⁻¹))$/i,
  // (units the window doesn't offer, as a computed energy is often written: converted when the unit changes;
  // meV before eV, which it ends with. meV is read only as written, so that MeV is never read as meV;
  // eV and the hartree in any case: "EV", "Hartree", "E_h", "Eₕ". A bare "kJ" or "kcal" is left unread)
  meV: /meV$/,
  eV: /eV$/i,
  Eh: /(E[_ ]?[hₕ]|hartrees?)$/i,
};

/** Each unit's amount in one hartree (CODATA 2018), the window's own and the others it reads. */
const PER_HARTREE: Record<string, number> = { ...HARTREE, meV: HARTREE.eV * 1000, Eh: 1 };

/** A text without the footnote marks (*, ‡, †) at its end and the spaces before them (a loop: a regular expression for it is slow on a long run of spaces). */
function withoutMarks(t: string): string {
  let end = t.length;
  while (end > 0 && '*‡†'.includes(t[end - 1])) end--;
  if (end === t.length) return t;
  while (end > 0 && /\s/.test(t[end - 1])) end--;
  return t.slice(0, end);
}

/**
 * The number part of a value as typed: without a footnote mark after it (*, ‡, †) or one of the
 * window's units, which is given too. Null for a unit with no number before it.
 */
export function numberText(t: string): { text: string; unit?: string } | null {
  const s = withoutMarks(t.trim());
  const unit = Object.keys(UNIT_TEXT).find((u) => UNIT_TEXT[u].test(s));
  if (!unit) return { text: s };
  const text = withoutMarks(s.replace(UNIT_TEXT[unit], '')).trim();
  // (a unit needs a number before it: "12.5 eV", "12.5eV")
  return /\d$/.test(text) ? { text, unit } : null;
}

/**
 * A value typed with a unit that is not `to` ("52 kJ/mol" when the diagram is in kcal/mol), as the
 * number in `to` with that unit written after it ("12.4283 kcal/mol"), to six significant figures, so
 * that a later change of unit converts it again (back to "52 kJ/mol"); null when it names no other
 * unit (nothing to convert) or is no number.
 */
export function convertTypedUnit(t: string, to: string): string | null {
  const bare = numberText(t);
  if (!bare?.unit || bare.unit === to) return null;
  const v = energyNumber(t);
  const from = PER_HARTREE[bare.unit], toK = PER_HARTREE[to];
  if (v === null || !from || !toK) return null;
  // (Number drops the zeros toPrecision leaves, and writes 0.0000123 as 0.0000123, not 1.23e-5)
  const n = Number((v * (toK / from)).toPrecision(6));
  return `${Object.is(n, -0) ? 0 : n} ${to}`;
}

/** How many decimals a number is written with. */
const decimalsOf = (v: number): number => { const [digits, e] = String(v).split('e'); return Math.max(0, (digits.split('.')[1]?.length ?? 0) - Number(e ?? 0)); };
/** An energy moved by an arrow key: every decimal it was given stays (12.3456 up by 0.5 is 12.8456), without the last digits a computer's sum adds. */
export const nudgedEnergy = (v: number, by: number): number => Number((v + by).toFixed(Math.min(100, Math.max(decimalsOf(v), decimalsOf(by)))));

/**
 * An energy as typed, in `unit`: a value typed with another of the units the window reads ("52 kJ/mol"
 * in a diagram in kcal/mol) is converted, so that it is drawn and kept rather than dropped; null for
 * what is no number.
 */
export function energyIn(t: string, unit: string): number | null {
  const bare = numberText(t);
  if (bare?.unit && bare.unit !== unit) {
    const v = energyNumber(t), from = PER_HARTREE[bare.unit], to = PER_HARTREE[unit];
    return v !== null && from && to ? v * (to / from) : null;
  }
  return energyNumber(t, unit);
}

/**
 * A number as typed in the window, or null: a minus written − or – counts, a decimal comma
 * ("1,5" is 1.5), and thousands written with commas or spaces beside a decimal point ("1,234.5",
 * "1 234.5"; and "1.234,5" or "1 234,5" with a decimal comma). A footnote mark after it (*, ‡, †)
 * and the unit after it ("12.5 kcal/mol", as a table copied from a paper has them) are left out;
 * with `unit` given, a unit written must be that one (a value in kJ/mol is not one in kcal/mol).
 */
export function energyNumber(t: string, unit?: string): number | null {
  const bare = numberText(t);
  if (!bare || (unit && bare.unit && bare.unit !== unit)) return null;
  let s = bare.text.replace(/[−–]/g, '-').replace(/(\d)[ \u00a0\u202f](?=\d{3}(?!\d))/g, '$1');
  const comma = s.lastIndexOf(','), point = s.lastIndexOf('.');
  // (thousands separators only in threes before the decimal mark: "1,5,3" or "1.23.4,5" is no number)
  if (comma >= 0 && point >= 0) {
    const ok = point > comma ? /^[+-]?\d{1,3}(,\d{3})+\.\d*(e[+-]?\d+)?$/i : /^[+-]?\d{1,3}(\.\d{3})+,\d*(e[+-]?\d+)?$/i;
    if (!ok.test(s)) return null;
    s = point > comma ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.');
  } else if ((s.match(/,/g) ?? []).length > 1) {
    if (!/^[+-]?\d{1,3}(,\d{3})+$/.test(s)) return null;
    s = s.replace(/,/g, '');
  } else s = s.replace(',', '.');
  // (the whole text must be the number, so "12abc" or "1.2.3" is no number rather than 12 or 1.2:
  // a sign, digits with a decimal point, and an exponent, 1.5e-3, which may also be written with −)
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i.test(s)) return null;
  const v = Number(s);
  return isFinite(v) ? v : null;
}

/** The File geometries choice as the diagram's settings: none, 3-D in a style, or 2-D. */
function structuresOf(v: string): Pick<EnergyData, 'structures' | 'look3d'> {
  if (v === '2d') return { structures: '2d' };
  if (!v.startsWith('3d')) return { structures: false };
  const look = v.slice(3) as GeomLook;
  return look ? { structures: '3d', look3d: look } : { structures: '3d' };
}

const dashOf = (v: string): { dash?: EnergyDash } => (v === 'solid' || v === 'dashed' || v === 'dotted' ? { dash: v } : {});
const DASH_OPTIONS: readonly [EnergyDash, string][] = [
  ['solid', 'Solid line'],
  ['dashed', 'Dashed line'],
  ['dotted', 'Dotted line'],
];

/** The 2-D layout of a geometry's drawn atoms, by the chemistry engine (null: it could not). */
export type LayoutFn = (molblock: string) => Promise<[number, number][] | null>;

/** A geometry's 2-D layout, one entry per atom (null where an atom is left out of the drawing). */
export async function flatFor(geom: QmAtom[], label: string, layout: LayoutFn, rich?: LabelPart[]): Promise<([number, number] | null)[] | null> {
  const bonds = qmBonds(geom, isTsLabel(label, rich));
  const { molblock, index } = skeletonMolfile(geom, bonds);
  const xy = await layout(molblock).catch(() => null);
  if (!xy || xy.length !== index.length) return null;
  const out: ([number, number] | null)[] = geom.map(() => null);
  index.forEach((k, n) => { out[k] = [Math.round(xy[n][0] * 1000) / 1000, Math.round(xy[n][1] * 1000) / 1000]; });
  return out;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const svgEl = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] => {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};

/** How the window works, behind the "i" by its title. */
const HELP = 'Drag any state bar up or down on the plot to adjust its energy (hold Shift for 0.1 steps), or click + between states to insert a species. Mark transition states with ‡. Click + Structure to draw, paste, or enter a name or SMILES, or open Bulk Table to edit all rows at once or paste columns from a spreadsheet.';

/** Ask for a diagram: a new one (from a preset), or `editing` with its numbers to change. */
export function askEnergy(editing: EnergyData | null, size: { w: number; h: number }, preview?: (d: EnergyData, canvas: HTMLCanvasElement) => void, layout?: LayoutFn, structure?: EnergyStructureHooks): Promise<EnergyData | null> {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'ask energy-dialog dlg-hero energy-studio';
    d.setAttribute('aria-label', 'Energy diagram');
    const form = document.createElement('form');
    form.method = 'dialog';
    // (each value is kept in range when it is read: a box holding a number past its limits, or one
    // out of sight, doesn't stop Insert or Redraw without a word)
    form.noValidate = true;
    form.innerHTML = `<div class="dlg-hero-head">
        <h2>${editing ? 'Edit Energy Diagram' : 'Energy Diagram'} <span class="energy-info" tabindex="0" role="img" aria-label="${HELP}" title="${HELP}"><svg viewBox="0 0 14 14" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true"><circle cx="7" cy="7" r="5.9"/><path d="M7 6.2v3.9" stroke-width="1.5" stroke-linecap="round"/><circle cx="7" cy="4.1" r=".85" fill="currentColor" stroke="none"/></svg></span></h2>
        <label class="ask-row"${editing ? ' hidden' : ''}><span>Start from <span class="energy-info energy-blurb" tabindex="0" role="img"><svg viewBox="0 0 14 14" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true"><circle cx="7" cy="7" r="5.9"/><path d="M7 6.2v3.9" stroke-width="1.5" stroke-linecap="round"/><circle cx="7" cy="4.1" r=".85" fill="currentColor" stroke="none"/></svg></span></span><select name="preset"></select></label>
        <button type="button" data-act="import" title="Read energies, transition states, level of theory and geometries from Gaussian or ORCA output files into the active pathway">Import Gaussian/ORCA…</button>
        <input type="file" name="qm" multiple accept=".log,.out,.txt" hidden />
        <button type="button" class="energy-drawer-btn" data-act="toggle-table" aria-expanded="false" title="Show or hide the full species table for bulk editing and spreadsheet paste">▦ Bulk Table</button>
      </div>
      <div class="dlg-periph-bar">
        <label class="ask-row"><span>Axis</span><span class="energy-pair"><select name="quantity" aria-label="Axis quantity" title="With energies read from files: ΔG uses free energies, ΔH enthalpies, E and ΔE electronic energies"><option>ΔG</option><option>ΔG°</option><option>ΔH</option><option>E</option><option>ΔE</option></select>
          <select name="unit" aria-label="Energy unit"><option>kcal/mol</option><option>kJ/mol</option><option>eV</option></select></span></label>
        <div class="ask-row energy-join-group" role="group" aria-label="Joined by">
          <span>Joined by</span>
          <span class="energy-seg">
            <button type="button" class="energy-seg-btn" data-join="curve" aria-pressed="false" title="Join states with a smooth curve">∿ Smooth Curve</button>
            <button type="button" class="energy-seg-btn" data-join="levels" aria-pressed="true" title="Draw flat levels joined by dashed lines">— - — Levels</button>
          </span>
          <select name="style" hidden aria-label="Joining style"><option value="levels">Levels and dashed lines</option><option value="curve">A smooth curve</option></select>
        </div>
        <label class="ask-row ask-check" title="Show numerical energy on each state"><input name="values" type="checkbox" /><span>Values</span></label>
        <label class="ask-row ask-check" title="Show vertical axis and reaction coordinate"><input name="axis" type="checkbox" /><span>Axes</span></label>
        <label class="ask-row ask-check" title="Show Y-axis label"><input name="yLabel" type="checkbox" /><span>Y-axis label</span></label>
        <label class="ask-row ask-check" title="Show X-axis label"><input name="xLabel" type="checkbox" /><span>X-axis label</span></label>
        <label class="ask-row ask-check" title="Mark the largest activation barrier on each pathway"><input name="barrier" type="checkbox" /><span data-q="barrier">Max ΔG‡</span></label>
        <label class="ask-row ask-check" title="Mark the overall change from first state to last"><input name="overall" type="checkbox" /><span data-q="overall">Overall ΔG</span></label>
        <button type="button" class="energy-tool-btn" data-act="span-mode" aria-pressed="false" title="Add an arrow for the energy change between two states, chosen on the diagram">📏 + ΔG Span</button>
        <label class="ask-row"><span>Size</span><span class="energy-pair"><input name="w" type="number" min="60" step="any" aria-label="Width" /> × <input name="h" type="number" min="40" step="any" aria-label="Height" /> <select name="size-unit" aria-label="Size unit"></select></span></label>
        <button type="button" class="energy-drawer-btn" data-act="toggle-style" aria-expanded="false" title="Decimals, molecular geometries, level of theory, fonts, colors and line widths">⚙ Style</button>
      </div>
      <div class="dlg-periph-opts energy-style-pop" hidden>
        <details class="energy-advanced" open>
          <summary>Structures and formatting</summary>
          <div class="energy-style-top">
            <label class="ask-row"><span>Decimals</span><span class="energy-pair"><input name="digits" type="number" min="0" max="3" /></span></label>
            <label class="ask-row"><span>File geometries</span><select name="structures" title="Geometries read from Gaussian or ORCA files, drawn beside their levels (structures drawn in Structure always show)"><option value="">None</option><option value="3d">3-D, ball-and-stick</option><option value="3d-stick">3-D, sticks</option><option value="3d-fill">3-D, space-filling</option><option value="3d-wire">3-D, lines</option><option value="2d">2-D structures</option></select></label>
            <label class="ask-row"><span>Place structures</span><select name="place"><option value="above">Above each level</option><option value="auto">Above peaks, below valleys</option><option value="below">Below each level</option></select></label>
            <label class="ask-row ask-check"><input name="distances" type="checkbox" /><span>Bond distances on transition states (Å)</span></label>
            <label class="ask-row energy-theory-row"><span>Level of theory</span><input name="theory" placeholder="e.g. B3LYP-D3(BJ)/def2-TZVP, SMD(THF)" /></label>
          </div>
          <details class="energy-format" open><summary>Format: text, lines, axes and background</summary>
            <div class="energy-format-grid">
              <label><span>Font</span><select name="f-font"></select></label>
              <label title="Species names and pathway legend"><span>Names</span><span><input name="f-labelSize" type="number" min="0" step="0.5" placeholder="auto" /> pt</span></label>
              <label title="Energies, brackets and overall changes"><span>Energies</span><span><input name="f-valueSize" type="number" min="0" step="0.5" placeholder="auto" /> pt</span></label>
              <label><span>Axis titles</span><span><input name="f-axisSize" type="number" min="0" step="0.5" placeholder="auto" /> pt</span></label>
              <label title="Bold horizontal line for each species"><span>Levels</span><span><input name="f-levelWidth" type="number" min="0" step="0.1" placeholder="auto" /> pt</span></label>
              <label title="Lines or curves joining levels"><span>Joining lines</span><span><input name="f-joinWidth" type="number" min="0" step="0.1" placeholder="auto" /> pt</span></label>
              <label><span>Axes</span><span><input name="f-axisWidth" type="number" min="0" step="0.1" placeholder="auto" /> pt <input name="f-axisColor" type="color" value="#000000" aria-label="Axis color" /></span></label>
              <label class="wide"><span>Y-axis label</span><input name="f-yTitle" placeholder="as the axis says (ΔG, kcal/mol)" /></label>
              <label class="wide"><span>X-axis label</span><input name="f-xTitle" placeholder="Reaction coordinate" /></label>
              <label><span>Background</span><span><input name="f-back" type="checkbox" aria-label="Fill the background" /> <input name="f-background" type="color" value="#f2f2f2" aria-label="Background color" /></span></label>
              <label><span>Border</span><span><input name="f-bord" type="checkbox" aria-label="Show border" /> <input name="f-border" type="color" value="#000000" aria-label="Border color" /> <input name="f-borderWidth" type="number" min="0" step="0.1" placeholder="auto" aria-label="Border width" /> pt</span></label>
            </div>
            <p class="ask-buttons"><button type="button" data-act="format-reset" title="Clear custom sizes, colors and titles so text and lines follow the drawing style">Use Drawing Style</button></p>
          </details>
        </details>
      </div>
      <div class="energy-stage">
        <div class="energy-path-bar">
          <div class="energy-path-pills" role="group" aria-label="Reaction pathways"></div>
          <div class="energy-path-active-cfg"></div>
        </div>
        <div class="energy-canvas-wrap">
          <canvas class="energy-preview hero-preview-canvas" aria-label="Preview of the diagram" role="img"></canvas>
          <svg class="energy-stage-overlay" aria-label="Interactive reaction coordinate plot"></svg>
          <div class="energy-stage-banner" hidden role="status"></div>
        </div>
        <div class="energy-span-chips" hidden></div>
      </div>
      <div class="energy-inspector" role="region" aria-label="Selected state inspector">
        <div class="energy-insp-row" style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;width:100%">
          <div class="energy-insp-nav" style="flex:0 0 auto">
            <button type="button" class="energy-nav-btn" data-act="prev-state" aria-label="Previous state" title="Select previous state">◀</button>
            <span class="energy-state-badge">State 1 of 3</span>
            <button type="button" class="energy-nav-btn" data-act="next-state" aria-label="Next state" title="Select next state">▶</button>
          </div>
          <div class="energy-insp-name-wrap" style="display:inline-flex;align-items:center;gap:6px;flex:1 1 220px;min-width:180px">
            <span class="energy-insp-label">Species</span>
            <div class="energy-insp-name-slot" style="flex:1 1 110px;min-width:90px"></div>
            <div class="mo-bar energy-bar" role="toolbar" aria-label="Name formatting" style="display:inline-flex;align-items:center;gap:2px;flex:0 0 auto">
              <button type="button" class="mo-fmt" data-look="bold" title="Bold (Ctrl+B)" aria-label="Bold"><b>B</b></button><button type="button" class="mo-fmt" data-look="italic" title="Italic (Ctrl+I)" aria-label="Italic"><i>I</i></button><button type="button" class="mo-fmt" data-look="underline" title="Underline (Ctrl+U)" aria-label="Underline"><u>U</u></button><span class="mo-bar-gap"></span><button type="button" class="mo-fmt" data-fmt="sub" title="Subscript (Ctrl+=)" aria-label="Subscript">X<sub>2</sub></button><button type="button" class="mo-fmt" data-fmt="sup" title="Superscript (Ctrl+Shift+=)" aria-label="Superscript">X<sup>2</sup></button>
            </div>
          </div>
        </div>
        <div class="energy-insp-row" style="display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;width:100%">
          <label class="energy-insp-field" style="display:inline-flex;align-items:center;gap:5px;flex:0 0 auto"><span>Energy</span><input name="sel-energy" type="text" inputmode="decimal" class="energy-num" aria-label="Selected species energy" placeholder="—" /></label>
          <button type="button" class="energy-ts-btn" data-act="ddagger" style="flex:0 0 auto" aria-pressed="false" title="Mark or unmark the selected species as a transition state (‡)">‡ Transition State</button>
          <div class="energy-insp-struct" style="flex:0 0 auto"${structure ? '' : ' hidden'}></div>
          <label class="energy-insp-field energy-insp-x" style="display:inline-flex;align-items:center;gap:5px;flex:0 0 auto" title="Custom spacing along reaction coordinate"><span>X</span><input name="sel-x" type="text" inputmode="decimal" class="energy-num energy-x" placeholder="auto" aria-label="Selected species coordinate position" title="Custom spacing along reaction coordinate" /></label>
          <div class="energy-insp-actions" style="display:inline-flex;align-items:center;gap:4px;flex:0 0 auto;margin-left:auto">
            <button type="button" data-act="row" title="Append a species at the end of the reaction coordinate">+ Species</button>
            <button type="button" class="energy-del-state" data-act="del-state" aria-label="Remove selected species" title="Remove this species">🗑</button>
          </div>
        </div>
      </div>
      <div class="energy-table-drawer" hidden>
        <div class="energy-table-wrap"><table class="energy-table"><thead></thead><tbody></tbody></table></div>
      </div>
      <p class="muted small energy-import-note" hidden></p>
      <p class="muted small energy-unit-note" hidden></p>
      <p class="ask-buttons"><button type="button" data-act="cancel">Cancel</button> <button type="submit" class="primary">${editing ? 'Redraw' : 'Insert'}</button></p>`;

    const $ = <T extends Element>(q: string) => form.querySelector<T>(q)!;
    const table = $<HTMLTableElement>('.energy-table');
    const tableDrawer = $<HTMLElement>('.energy-table-drawer');
    const toggleTableBtn = $<HTMLButtonElement>('[data-act=toggle-table]');
    const stylePop = $<HTMLElement>('.energy-style-pop');
    const toggleStyleBtn = $<HTMLButtonElement>('[data-act=toggle-style]');
    const spanModeBtn = $<HTMLButtonElement>('[data-act=span-mode]');
    /** The axis quantity as chosen (ΔG, ΔH, E ...), for the window's own words about barriers and spans. */
    const qName = () => $<HTMLSelectElement>('select[name=quantity]').value.replace(/‡$/, '');
    /** The Max, Overall and Span controls name the quantity on the axis, not always ΔG. */
    const syncQuantityText = () => {
      const q = qName();
      $<HTMLElement>('[data-q=barrier]').textContent = `Max ${q}‡`;
      $<HTMLElement>('[data-q=overall]').textContent = `Overall ${q}`;
      spanModeBtn.textContent = `📏 + ${q} Span`;
      // (a span being picked names the quantity in its banner too: written again, at the step it is on)
      if (spanMode) stageBanner.textContent = spanBannerText();
      $<HTMLInputElement>('[name=f-yTitle]').placeholder = `as the axis says (${q}, ${$<HTMLSelectElement>('select[name=unit]').value})`;
    };
    const stageWrap = $<HTMLElement>('.energy-canvas-wrap');
    const canvas = $<HTMLCanvasElement>('.energy-preview');
    const svgOverlay = $<SVGSVGElement>('.energy-stage-overlay');
    const stageBanner = $<HTMLElement>('.energy-stage-banner');
    const spanChips = $<HTMLElement>('.energy-span-chips');
    const pathPillsWrap = $<HTMLElement>('.energy-path-pills');
    const pathActiveCfg = $<HTMLElement>('.energy-path-active-cfg');
    const stateBadge = $<HTMLElement>('.energy-state-badge');
    const prevStateBtn = $<HTMLButtonElement>('[data-act=prev-state]');
    const nextStateBtn = $<HTMLButtonElement>('[data-act=next-state]');
    const inspNameSlot = $<HTMLElement>('.energy-insp-name-slot');
    const selEnergyInput = $<HTMLInputElement>('input[name=sel-energy]');
    const selXInput = $<HTMLInputElement>('input[name=sel-x]');
    const ddaggerBtn = $<HTMLButtonElement>('[data-act=ddagger]');
    const inspStructWrap = $<HTMLElement>('.energy-insp-struct');
    const delStateBtn = $<HTMLButtonElement>('[data-act=del-state]');
    const styleSel = $<HTMLSelectElement>('select[name=style]');
    const currentStyle = (): EnergyData['style'] => (styleSel.value === 'curve' ? 'curve' : 'levels');

    let paths: { name: string; nameRich?: LabelPart[]; color: string; dash?: EnergyDash; zero?: EnergyPath['zero'] }[] = [];
    const fields = new WeakMap<Element, RichField>();
    let active: RichField | null = null;
    const bar = $<HTMLElement>('.energy-bar');
    const typing = () => (active && document.activeElement === active.el ? active : null);
    const showState = () => {
      const r = typing();
      for (const b of bar.querySelectorAll<HTMLButtonElement>('button')) b.disabled = !r;
      for (const b of bar.querySelectorAll<HTMLButtonElement>('[data-look]')) b.setAttribute('aria-pressed', String(!!r?.hasLook(b.dataset.look as 'bold')));
      for (const b of bar.querySelectorAll<HTMLButtonElement>('[data-fmt]')) b.setAttribute('aria-pressed', String(!!r?.state(b.dataset.fmt as 'sub')));
    };

    let redraw = (): void => {};
    let renderOverlay = (): void => {};
    let syncInspector = (): void => {};
    let syncPathBar = (): void => {};
    let renderSpanChips = (): void => {};
    let relayoutSoon = (): void => {};
    let syncingMirror = false;

    const changed = () => form.dispatchEvent(new Event('input'));

    const nameField = (text: string, rich: LabelPart[] | undefined, label: string, placeholder = '', onSync?: (f: RichField) => void) => {
      let ready = false;
      const f: RichField = new RichField(labelParts(text, rich), {
        label,
        placeholder,
        looks: true,
        chem: () => true,
        done: () => { if (!ready) return; onSync?.(f); changed(); relayoutSoon(); },
        onState: (x) => { if (!ready) return; if (x === active) showState(); onSync?.(x); changed(); relayoutSoon(); },
        keys: (e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return false;
          onSync?.(f);
          changed();
          form.requestSubmit();
          return true;
        },
      });
      ready = true;
      f.el.classList.add('mo-rich', 'energy-rich');
      f.el.addEventListener('focus', () => { active = f; showState(); });
      f.el.addEventListener('blur', () => setTimeout(showState));
      fields.set(f.el, f);
      return f;
    };

    const nameOf = (el: Element | null, was: { label: string; rich?: LabelPart[] }): { label: string; rich?: LabelPart[] } => {
      const f = el ? fields.get(el) : undefined;
      if (!f) return was;
      return nameFromField(f);
    };

    /** Does the field hold this name already? (Set again, it would lose the cursor's place.) */
    const holds = (f: RichField, label: string, rich?: LabelPart[]): boolean =>
      JSON.stringify(nameFromField(f)) === JSON.stringify(labelFromParts(labelParts(label, rich)));

    bar.addEventListener('mousedown', (e) => { if ((e.target as HTMLElement).closest('button')) e.preventDefault(); });
    for (const b of bar.querySelectorAll<HTMLButtonElement>('[data-look]')) b.addEventListener('click', () => { typing()?.toggleLook(b.dataset.look as 'bold' | 'italic' | 'underline'); showState(); changed(); });
    for (const b of bar.querySelectorAll<HTMLButtonElement>('[data-fmt]')) b.addEventListener('click', () => { typing()?.toggle(b.dataset.fmt as 'sub' | 'sup'); showState(); changed(); });

    // (a unit typed after a number must be the diagram's: see energyNumber)
    const num = (t: string): number | null => energyNumber(t, form.querySelector<HTMLSelectElement>('select[name=unit]')?.value);
    // (an energy typed with another unit the window reads is converted to the diagram's: see energyIn)
    const energy = (t: string): number | null => energyIn(t, form.querySelector<HTMLSelectElement>('select[name=unit]')?.value ?? 'kcal/mol');
    let brackets: EnergyBracket[] = editing?.brackets ? editing.brackets.map((b) => ({ ...b })) : [];
    let barrierX: number | undefined = editing?.barrierX;
    let overallX: number | undefined = editing?.overallX;
    let rows: Cell[][] = [];
    let xs: string[] = (editing?.xs ?? []).map((v) => (typeof v === 'number' ? String(v) : ''));

    let dragFrom: number | null = null;
    const flatTs = new WeakMap<object, boolean>();
    let lastName: { i: number; j: number } | null = null;
    let lastJ = 0;
    let activeCol = 0;
    /**
     * The state and the pathway whose values the boxes above the table show (null after the table is drawn
     * again). A box being typed in is left alone only while it still shows the same one: text kept from
     * the state before would be written into the one picked now.
     */
    let shownState: { i: number; j: number } | null = null;
    let shownPath: number | null = null;
    /**
     * The pathway each set of calculation files being read is for, followed while they are read: a pathway
     * taken away before it moves the number along, and the one asked for taken away (or the table filled
     * from a preset) leaves none (null), so the files go nowhere rather than into another pathway.
     */
    const importsFor = new Set<{ j: number | null }>();
    let spanMode = false;
    let spanFrom: number | null = null;
    /** The pathway of the state a span starts at: another one can be chosen in the bar before the span's end is clicked. */
    let spanPath = 0;
    /** What the banner says while a span is being picked: the step it is at (the starting state, then the target) and the axis quantity as chosen now. */
    const spanBannerText = () => spanFrom === null
      ? `Click starting state on the plot to measure ${qName()} span (Esc to cancel)`
      : `Click target state to add ${qName()} span (Esc to cancel)`;

    const clampSelection = () => {
      if (!paths.length) lastJ = 0;
      else lastJ = Math.max(0, Math.min(lastJ, paths.length - 1));
      if (!rows.length) activeCol = 0;
      else activeCol = Math.max(0, Math.min(activeCol, rows.length - 1));
    };

    // Inspector species RichField (mounted once so focus stays smooth while typing)
    const selNameField = nameField('', undefined, 'Selected species name', 'Species', (f) => {
      if (syncingMirror) return;
      syncingMirror = true;
      try {
        clampSelection();
        const tblEl = table.tBodies[0]?.rows[activeCol]?.querySelector<HTMLElement>(`[data-l="${lastJ}"]`);
        const tblField = tblEl ? fields.get(tblEl) : undefined;
        if (tblField && document.activeElement !== tblField.el) tblField.setParts(f.parts());
        const n = nameOf(f.el, { label: rows[activeCol]?.[lastJ]?.label ?? '', rich: rows[activeCol]?.[lastJ]?.rich });
        if (rows[activeCol]?.[lastJ]) {
          rows[activeCol][lastJ].label = n.label;
          if (n.rich) rows[activeCol][lastJ].rich = n.rich; else delete rows[activeCol][lastJ].rich;
        }
        const isTs = isTsLabel(n.label, n.rich);
        ddaggerBtn.setAttribute('aria-pressed', String(isTs));
        ddaggerBtn.classList.toggle('active', isTs);
        renderSpanChips();
        renderOverlay();
      } finally {
        syncingMirror = false;
      }
    });
    selNameField.el.classList.add('energy-sel-name');
    inspNameSlot.append(selNameField.el);

    /** What is typed in the boxes above the table is finished while its own state and pathway are still the picked ones. */
    const finishTyped = () => {
      const box = [selNameField.el, activePathField.el, selEnergyInput, selXInput].find((x) => document.activeElement === x);
      box?.blur();
    };

    // Active pathway RichField in pathway bar
    const activePathField = nameField('', undefined, 'Active pathway name', 'Route name (optional)', (f) => {
      if (syncingMirror) return;
      syncingMirror = true;
      try {
        clampSelection();
        const tblEl = table.querySelector<HTMLElement>(`thead [data-p="${lastJ}"]`);
        const tblField = tblEl ? fields.get(tblEl) : undefined;
        if (tblField && document.activeElement !== tblField.el) tblField.setParts(f.parts());
        const n = nameOf(f.el, { label: paths[lastJ]?.name ?? '', rich: paths[lastJ]?.nameRich });
        if (paths[lastJ]) {
          paths[lastJ].name = n.label;
          if (n.rich) paths[lastJ].nameRich = n.rich; else delete paths[lastJ].nameRich;
        }
        const pill = pathPillsWrap.querySelector<HTMLElement>(`[data-path-pill="${lastJ}"] .energy-path-pill-text`);
        if (pill) pill.textContent = n.label || (paths.length > 1 ? `Route ${lastJ + 1}` : 'Main Route');
        renderSpanChips();
        renderOverlay();
      } finally {
        syncingMirror = false;
      }
    });
    activePathField.el.classList.add('energy-path-rich');

    const activePathColor = Object.assign(document.createElement('input'), { type: 'color', value: '#000000', className: 'energy-path-color' });
    activePathColor.setAttribute('aria-label', 'Active pathway color');
    const activePathDash = document.createElement('select');
    activePathDash.className = 'energy-path-dash';
    activePathDash.setAttribute('aria-label', 'Active pathway line style');
    activePathDash.title = 'How species on this pathway are joined';
    for (const [v, t] of DASH_OPTIONS) activePathDash.append(new Option(t, v));
    const activePathDel = Object.assign(document.createElement('button'), { type: 'button', textContent: '×', className: 'energy-path-del', title: 'Remove this pathway' });
    activePathDel.setAttribute('aria-label', 'Remove active pathway');
    pathActiveCfg.append(activePathField.el, activePathColor, activePathDash, activePathDel);

    activePathColor.addEventListener('input', () => {
      clampSelection();
      if (!paths[lastJ]) return;
      paths[lastJ].color = activePathColor.value;
      const tc = table.querySelector<HTMLInputElement>(`thead input[data-c="${lastJ}"]`);
      if (tc) tc.value = activePathColor.value;
      const dot = pathPillsWrap.querySelector<HTMLElement>(`[data-path-pill="${lastJ}"] .energy-path-dot`);
      if (dot) dot.style.background = activePathColor.value;
      renderOverlay();
      redraw();
    });

    activePathDash.addEventListener('change', () => {
      clampSelection();
      if (!paths[lastJ]) return;
      const td = table.querySelector<HTMLSelectElement>(`thead select[data-d="${lastJ}"]`);
      if (td) {
        td.value = activePathDash.value;
        td.dataset.custom = '1';
      }
      const next = dashOf(activePathDash.value);
      if (next.dash) paths[lastJ].dash = next.dash; else delete paths[lastJ].dash;
      renderOverlay();
      redraw();
    });

    const removePathway = (j: number) => {
      read();
      if (paths.length <= 1) return;
      paths.splice(j, 1);
      for (const r of rows) r.splice(j, 1);
      for (const w of importsFor) w.j = w.j === null || w.j === j ? null : w.j > j ? w.j - 1 : w.j;
      lastJ = lastJ === j ? 0 : lastJ > j ? lastJ - 1 : lastJ;
      if (spanPath === j) spanFrom = null; else if (spanPath > j) spanPath--;
      if (spanMode) stageBanner.textContent = spanBannerText();
      if (lastName) lastName = lastName.j === j ? null : { ...lastName, j: lastName.j > j ? lastName.j - 1 : lastName.j };
      brackets = brackets.filter((b) => b.path !== j).map((b) => (b.path > j ? { ...b, path: b.path - 1 } : b));
      markDialogChanged(d);
      draw();
      redraw();
    };
    activePathDel.addEventListener('click', () => removePathway(lastJ));

    /** The file's own energy of each box that had one, for its number typed back. */
    const ehOf = new WeakMap<HTMLInputElement, number>();
    /** Read what is typed back into paths and rows (table + any unsynced inspector edits). */
    const read = () => {
      if (table.tBodies[0]?.rows.length) {
        paths = paths.map((p, j) => {
          const n = nameOf(table.querySelector(`thead [data-p="${j}"]`), { label: p.name, rich: p.nameRich });
          const dashSel = table.querySelector<HTMLSelectElement>(`thead select[data-d="${j}"]`);
          const explicitDash = dashSel ? (dashSel.dataset.custom === '1' ? dashOf(dashSel.value) : {}) : (p.dash ? { dash: p.dash } : {});
          return {
            name: n.label,
            ...(n.rich ? { nameRich: n.rich } : {}),
            color: table.querySelector<HTMLInputElement>(`thead input[data-c="${j}"]`)?.value ?? p.color,
            ...explicitDash,
            ...(p.zero ? { zero: p.zero } : {}),
          };
        });
        xs = [...table.tBodies[0].rows].map((tr) => tr.querySelector<HTMLInputElement>('input[data-x]')?.value ?? '');
        rows = [...table.tBodies[0].rows].map((tr, i) => paths.map((_, j) => {
          const gi = tr.querySelector<HTMLInputElement>(`input[data-g="${j}"]`);
          const was = rows[i]?.[j];
          const n = nameOf(tr.querySelector(`[data-l="${j}"]`), { label: was?.label ?? '', rich: was?.rich });
          const cell: Cell = { label: n.label, ...(n.rich ? { rich: n.rich } : {}), g: gi?.value ?? '' };
          if (was?.geom) cell.geom = was.geom;
          if (was?.geomState !== undefined) cell.geomState = was.geomState;
          if (was?.ehs) cell.ehs = was.ehs;
          if (was?.theory) cell.theory = was.theory;
          if (was?.flat) cell.flat = was.flat;
          if (was?.drawn) cell.drawn = was.drawn;
          if (was?.view) cell.view = was.view;
          if (was?.key !== undefined) cell.key = was.key;
          // (a value a change of unit wrote keeps what it was worked out from, while the cell holds the text it wrote: see Cell.typed)
          if (was?.typed !== undefined) cell.typed = was.typed;
          // an energy typed over is the one wanted, not the file's
          // (typed back while its box is still there, it is the file's again)
          if (was?.eh !== undefined && gi) ehOf.set(gi, was.eh);
          const eh = gi && gi.value === gi.dataset.v ? ehOf.get(gi) : undefined;
          if (eh !== undefined) cell.eh = eh;
          return cell;
        }));
      }
      clampSelection();
      if (selEnergyInput.dataset.synced !== undefined && selEnergyInput.value !== selEnergyInput.dataset.synced && rows[activeCol]?.[lastJ]) {
        rows[activeCol][lastJ].g = selEnergyInput.value;
        delete rows[activeCol][lastJ].eh;
        selEnergyInput.dataset.synced = selEnergyInput.value;
        const gi = table.tBodies[0]?.rows[activeCol]?.querySelector<HTMLInputElement>(`input[data-g="${lastJ}"]`);
        if (gi) gi.value = selEnergyInput.value;
      }
      if (selXInput.dataset.synced !== undefined && selXInput.value !== selXInput.dataset.synced && activeCol < xs.length) {
        xs[activeCol] = selXInput.value;
        selXInput.dataset.synced = selXInput.value;
        const xi = table.tBodies[0]?.rows[activeCol]?.querySelector<HTMLInputElement>('input[data-x]');
        if (xi) xi.value = selXInput.value;
      }
    };

    let cellKeys = 0;
    // (which of the answers asked for a species is the newest: a slow lookup never replaces a later change)
    const answers = new AnswerOrder<number>();
    const okName = editing ? 'Redraw' : 'Insert';
    // (a note of what went wrong with it stays)
    const okWaits = new AwaitedAnswers(() => { const n = $<HTMLParagraphElement>('.energy-import-note'); if (n.textContent === waitingText(okName)) n.textContent = arrivedText(okName); });
    /** The window was worked on: OK is no longer held back, nor said to be. */
    const heldOff = (): void => { if (okWaits.callOff()) $<HTMLParagraphElement>('.energy-import-note').hidden = true; };
    /** A species' Structure button: drawn thumbnail, file geometry badge, or + Structure, with full menu. */
    const structureCell = (i: number, j: number): HTMLButtonElement => {
      const c = rows[i]?.[j];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'energy-structure';
      b.dataset.s = String(j);
      const who = c?.label || `species ${i + 1}`;
      if (c?.drawn?.atoms.length) {
        const pic = document.createElement('canvas');
        pic.width = 72; pic.height = 36;
        b.append(pic);
        requestAnimationFrame(() => structure!.thumb(c.drawn!, pic));
        b.title = `The structure drawn for ${who}: click to edit, paste over or remove it`;
        b.setAttribute('aria-label', `Structure for ${who}`);
      } else if (c?.geom?.length) {
        const is2d = c.view?.style ? c.view.style === '2d' : $<HTMLSelectElement>('select[name=structures]').value === '2d';
        b.textContent = is2d ? '2D File Geom' : '3D File Geom';
        b.classList.add('es-file');
        b.title = `${who} has the geometry read from its file: click to edit view or draw a structure in its place`;
        b.setAttribute('aria-label', `Structure for ${who}`);
      } else {
        b.textContent = '+ Structure';
        b.classList.add('es-empty');
        b.title = `Draw, paste or look up a structure for ${who}`;
        b.setAttribute('aria-label', `Structure for ${who}`);
      }
      const set = (drawn: Contents | null, key = keyOf(), asked = answers.ask()) => {
        read();
        // (the species this was asked for, wherever it is now: dropped when it has gone, as after
        // a slow lookup during which the species was removed or the table rearranged)
        const cell = key === null ? undefined : rows.flat().find((c) => c?.key === key);
        if (!cell) {
          if (drawn?.atoms.length) note('The structure was not added: its species was removed while it was being read.');
          return;
        }
        if (!answers.take(cell.key!, asked)) { note(NEWER_STRUCTURE); return; }
        if (drawn && drawn.atoms.length) cell.drawn = drawn; else delete cell.drawn;
        draw();
        redraw();
      };
      // (this species' own number, given it the first time it is asked for)
      const keyOf = (): number | null => {
        read();
        const cell = rows[i]?.[j];
        return cell ? (cell.key ??= ++cellKeys) : null;
      };
      const note = (text: string) => { const n = $<HTMLParagraphElement>('.energy-import-note'); n.hidden = false; n.textContent = text; };
      const editIt = async () => {
        const key = keyOf(), asked = answers.ask();
        const was = dialogChanged(d);
        okWaits.callOff();
        d.close();
        const got = await structure!.edit(rows[i]?.[j]?.drawn ?? null, `Structure for ${who} (Energy Diagram)`);
        d.showModal();
        if (was || got) markDialogChanged(d);
        if (got) set(got, key, asked);
      };
      const viewIt = async () => {
        read();
        const key = keyOf(), asked = rows[i]?.[j];
        if (!asked?.geom?.length) return;
        const sv = $<HTMLSelectElement>('select[name=structures]').value;
        const look = (sv === '2d' ? '2d' : sv.startsWith('3d-') ? sv.slice(3) : 'ball') as GeomLook | '2d';
        const was = dialogChanged(d);
        okWaits.callOff();
        d.close();
        const got = await askGeomView(who, asked.geom, qmBonds(asked.geom, isTsLabel(asked.label, asked.rich)), asked.view ?? {}, look);
        d.showModal();
        if (was || got) markDialogChanged(d);
        if (!got) return;
        // (the species it was opened for: the rows are made again when a layout comes in meanwhile)
        read();
        const cell = rows.flat().find((c) => c?.key === key);
        if (!cell) return;
        if (got === 'remove') { delete cell.geom; delete cell.flat; delete cell.view; }
        else {
          cell.view = got.view;
          if (got.all) for (const colCell of rows.flat()) if (colCell !== cell && colCell.geom?.length) {
            const own: GeomView = { ...colCell.view };
            for (const key of ['style', 'hydrogens', 'fade'] as const) { if (got.view[key] !== undefined) (own as Record<string, unknown>)[key] = got.view[key]; else delete own[key]; }
            colCell.view = own;
          }
          const st = $<HTMLSelectElement>('select[name=structures]');
          if (!st.value) st.value = got.view.style === '2d' ? '2d' : '3d';
        }
        draw();
        await ensureFlat();
        redraw();
      };
      b.addEventListener('click', () => {
        const has = !!rows[i]?.[j]?.drawn;
        if (!has && !rows[i]?.[j]?.geom) { void editIt(); return; }
        const r = b.getBoundingClientRect();
        popupMenu(r.left, r.bottom + 2, [
          [has ? 'Edit Structure…' : 'Draw Structure…', () => void editIt()],
          ['Paste Structure', async () => { const key = keyOf(), asked = answers.ask(); const got = await okWaits.wait(structure!.paste()); if ('error' in got) { okWaits.refuse(); note(got.error); } else okWaits.settle(() => set(got, key, asked)); }],
          ['From Name or SMILES…', async () => {
            const key = keyOf();
            const typed = await ask('From Name or SMILES', [{ name: 'text', label: `Name, SMILES, CAS RN, or molfile for ${who}`, value: '', type: 'textarea', growRows: true, enterSubmits: true }], { ok: 'Draw', note: `Enter a name, SMILES, or CAS RN for ${who}, or paste a molfile.` });
            const text = typedChemistryText(typed?.text ?? '');
            if (!text) return;
            const asked = answers.ask();
            const got = await okWaits.wait(structure!.fromText(text));
            if ('error' in got) { okWaits.refuse(); note(got.error); } else okWaits.settle(() => set(got, key, asked));
          }],
          ...(rows[i]?.[j]?.geom ? [['Use the File\'s Geometry', () => set(null), has] as [string, () => void, boolean]] : []),
          ...(rows[i]?.[j]?.geom?.length ? [['Geometry View…', () => void viewIt(), !has] as [string, () => void, boolean]] : []),
          null,
          ...(rows[i]?.[j]?.geom ? [['Remove Geometry', () => { read(); const cell = rows[i]?.[j]; if (cell) { delete cell.geom; delete cell.flat; delete cell.view; } draw(); redraw(); }, true] as [string, () => void, boolean]] : []),
          ...(has ? [['Remove Structure', () => set(null), true] as [string, () => void, boolean]] : []),
        ]);
      });
      b.addEventListener('contextmenu', (e) => { e.preventDefault(); b.click(); });
      return b;
    };

    const removeSpeciesAt = (i: number) => {
      read();
      if (rows.length <= 2) return;
      rows.splice(i, 1);
      xs.splice(i, 1);
      if (lastName) lastName = lastName.i === i ? null : { ...lastName, i: lastName.i > i ? lastName.i - 1 : lastName.i };
      if (activeCol >= rows.length) activeCol = rows.length - 1;
      else if (activeCol > i) activeCol--;
      if (spanFrom !== null) spanFrom = spanFrom === i ? null : spanFrom > i ? spanFrom - 1 : spanFrom;
      brackets = brackets.filter((b) => b.from !== i && b.to !== i).map((b) => ({ ...b, from: b.from > i ? b.from - 1 : b.from, to: b.to > i ? b.to - 1 : b.to }));
      markDialogChanged(d);
      draw();
      redraw();
    };

    const draw = () => {
      clampSelection();
      shownState = null;
      shownPath = null;
      const head = table.tHead!;
      head.innerHTML = '';
      const tr1 = head.insertRow(), tr2 = head.insertRow();
      tr1.append(document.createElement('th'), document.createElement('th'));
      tr2.append(document.createElement('th'), Object.assign(document.createElement('th'), { textContent: 'Position', title: 'Where each species sits along the reaction coordinate: numbers in any units (only their spacing counts); empty to space it evenly' }));
      paths.forEach((p, j) => {
        const th = document.createElement('th');
        th.colSpan = structure ? 3 : 2;
        const pField = nameField(p.name, p.nameRich, `Pathway ${j + 1} name`, paths.length > 1 ? `pathway ${j + 1}` : 'pathway (optional)', (f) => {
          if (syncingMirror || j !== lastJ) return;
          syncingMirror = true;
          try {
            if (document.activeElement !== activePathField.el) activePathField.setParts(f.parts());
            const pill = pathPillsWrap.querySelector<HTMLElement>(`[data-path-pill="${j}"] .energy-path-pill-text`);
            if (pill) pill.textContent = f.text().trim() || (paths.length > 1 ? `Route ${j + 1}` : 'Main Route');
          } finally {
            syncingMirror = false;
          }
        });
        const name = pField.el;
        name.dataset.p = String(j);
        const col = Object.assign(document.createElement('input'), { type: 'color', value: p.color });
        col.dataset.c = String(j);
        col.setAttribute('aria-label', `Pathway ${j + 1} color`);
        const dash = document.createElement('select');
        dash.dataset.d = String(j);
        dash.dataset.custom = p.dash ? '1' : '0';
        dash.setAttribute('aria-label', `Pathway ${j + 1} line style`);
        dash.title = 'How its species are joined';
        for (const [v, t] of DASH_OPTIONS) dash.append(new Option(t, v));
        dash.value = p.dash ?? joinDash({ style: currentStyle() }, p);
        dash.addEventListener('change', () => { dash.dataset.custom = '1'; });
        th.append(name, col, dash);
        if (paths.length > 1) {
          const del = Object.assign(document.createElement('button'), { type: 'button', textContent: '×', title: 'Remove this pathway' });
          del.setAttribute('aria-label', `Remove pathway ${j + 1}`);
          del.addEventListener('click', () => removePathway(j));
          th.append(del);
        }
        tr1.append(th);
        for (const t of structure ? ['Species', 'Energy', 'Structure'] : ['Species', 'Energy']) tr2.append(Object.assign(document.createElement('th'), { textContent: t }));
      });
      const body = table.tBodies[0];
      body.innerHTML = '';
      rows.forEach((r, i) => {
        const tr = body.insertRow();
        const grip = Object.assign(document.createElement('span'), { textContent: '⋮⋮', title: 'Drag to move this species along the reaction coordinate', className: 'energy-grip' });
        tr.insertCell().append(grip);
        const xi = Object.assign(document.createElement('input'), { value: xs[i] ?? '', inputMode: 'decimal', placeholder: 'auto', className: 'energy-num energy-x' });
        xi.dataset.x = String(i);
        xi.setAttribute('aria-label', `Position of species ${i + 1} along the reaction coordinate`);
        tr.insertCell().append(xi);
        grip.draggable = true;
        grip.addEventListener('dragstart', (e) => { dragFrom = i; e.dataTransfer?.setData('text/plain', String(i)); });
        tr.addEventListener('dragover', (e) => { if (dragFrom !== null) e.preventDefault(); });
        tr.addEventListener('drop', (e) => {
          e.preventDefault();
          if (dragFrom === null || dragFrom === i) return;
          read();
          const [moved] = rows.splice(dragFrom, 1);
          rows.splice(i, 0, moved);
          while (xs.length < rows.length) xs.push('');
          const [mx] = xs.splice(dragFrom, 1);
          xs.splice(i, 0, mx);
          const was = Array.from({ length: rows.length }, (_, k) => k);
          const [w] = was.splice(dragFrom, 1);
          was.splice(i, 0, w);
          brackets = brackets.map((b) => ({ ...b, from: was.indexOf(b.from), to: was.indexOf(b.to) }));
          if (lastName) lastName = { ...lastName, i: was.indexOf(lastName.i) };
          activeCol = was.indexOf(activeCol);
          dragFrom = null;
          draw();
          redraw();
        });
        paths.forEach((_, j) => {
          const cellField = nameField(r[j]?.label ?? '', r[j]?.rich, `Species ${i + 1}, pathway ${j + 1}`, '', (f) => {
            if (syncingMirror || i !== activeCol || j !== lastJ) return;
            syncingMirror = true;
            try {
              if (document.activeElement !== selNameField.el) selNameField.setParts(f.parts());
              const isTs = isTsParts(f.parts());
              ddaggerBtn.setAttribute('aria-pressed', String(isTs));
              ddaggerBtn.classList.toggle('active', isTs);
            } finally {
              syncingMirror = false;
            }
          });
          const l = cellField.el;
          l.dataset.l = String(j);
          const g = Object.assign(document.createElement('input'), { value: r[j]?.g ?? '', inputMode: 'decimal' });
          g.dataset.g = String(j);
          g.dataset.v = g.value;
          g.className = 'energy-num';
          if (r[j]?.eh !== undefined) g.title = `${r[j].eh!.toFixed(6)} hartree, from the file`;
          g.setAttribute('aria-label', `Energy ${i + 1}, pathway ${j + 1}`);
          tr.insertCell().append(l);
          tr.insertCell().append(g);
          if (structure) tr.insertCell().append(structureCell(i, j));
        });
        const del = Object.assign(document.createElement('button'), { type: 'button', textContent: '×', title: rows.length <= 2 ? 'A diagram needs at least two species' : 'Remove this species' });
        del.disabled = rows.length <= 2;
        del.setAttribute('aria-label', `Remove species ${i + 1}`);
        del.addEventListener('click', () => removeSpeciesAt(i));
        tr.insertCell().append(del);
      });
      syncPathBar();
      syncInspector();
      renderSpanChips();
      renderOverlay();
    };

    const formatSpanLabel = (b: EnergyBracket): string => {
      const name = (k: number, j: number) => rows[k]?.[j]?.label || rows[k]?.find((c) => c.label)?.label || `species ${k + 1}`;
      const g = (k: number) => energy(rows[k]?.[b.path]?.g ?? '');
      const a = g(b.from), z = g(b.to);
      if (a === null || z === null || b.from === b.to) return 'Select two species with energies';
      const digits = Math.max(0, Math.min(3, Math.round(Number($<HTMLInputElement>('input[name=digits]').value)) || 0));
      return bracketText(
        { quantity: $<HTMLSelectElement>('select[name=quantity]').value },
        { label: name(b.from, b.path), g: a },
        { label: name(b.to, b.path), g: z },
        (v) => fixedText(v, digits),
      ).replace('^‡', '‡');
    };

    renderSpanChips = () => {
      syncQuantityText();
      spanChips.innerHTML = '';
      spanChips.hidden = brackets.length === 0;
      if (!brackets.length) return;
      const name = (k: number, j: number) => rows[k]?.[j]?.label || rows[k]?.find((c) => c.label)?.label || `State ${k + 1}`;
      brackets.forEach((b, idx) => {
        const chip = document.createElement('span');
        chip.className = 'energy-span-chip';
        const dot = document.createElement('span');
        dot.className = 'energy-path-dot';
        dot.style.background = paths[b.path]?.color ?? '#000000';
        const txt = document.createElement('span');
        txt.textContent = `${name(b.from, b.path)} → ${name(b.to, b.path)}: ${formatSpanLabel(b)}`;
        const del = Object.assign(document.createElement('button'), { type: 'button', textContent: '×', className: 'energy-span-chip-del', title: 'Remove this span' });
        del.setAttribute('aria-label', `Remove span ${idx + 1}`);
        del.addEventListener('click', () => {
          brackets.splice(idx, 1);
          renderSpanChips();
          renderOverlay();
          redraw();
        });
        chip.append(dot, txt, del);
        spanChips.append(chip);
      });
    };

    syncPathBar = () => {
      clampSelection();
      pathPillsWrap.innerHTML = '';
      paths.forEach((p, j) => {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = `energy-path-pill${j === lastJ ? ' active' : ''}`;
        pill.dataset.pathPill = String(j);
        pill.setAttribute('aria-pressed', String(j === lastJ));
        const dot = document.createElement('span');
        dot.className = 'energy-path-dot';
        dot.style.background = p.color || '#000000';
        const txt = document.createElement('span');
        txt.className = 'energy-path-pill-text';
        txt.textContent = p.name?.trim() || (paths.length > 1 ? `Route ${j + 1}` : 'Main Route');
        pill.append(dot, txt);
        pill.addEventListener('click', () => {
          read();
          lastJ = j;
          if (rows[activeCol]?.[j]?.g === '') {
            const firstFinite = rows.findIndex((r) => energy(r[j]?.g ?? '') !== null);
            if (firstFinite >= 0) activeCol = firstFinite;
          }
          lastName = { i: activeCol, j: lastJ };
          syncPathBar();
          syncInspector();
          renderOverlay();
        });
        pathPillsWrap.append(pill);
      });
      if (paths.length < PATH_COLOURS.length) {
        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'energy-path-add';
        addBtn.dataset.act = 'path';
        addBtn.title = 'Add another pathway on the same diagram in its own color';
        addBtn.textContent = '+ Compare Route';
        addBtn.addEventListener('click', () => addPathway());
        pathPillsWrap.append(addBtn);
      }
      const cur = paths[lastJ];
      if (cur) {
        syncingMirror = true;
        try {
          if (document.activeElement !== activePathField.el || (shownPath !== lastJ && (shownPath !== null || !holds(activePathField, cur.name, cur.nameRich)))) {
            activePathField.setParts(labelParts(cur.name, cur.nameRich));
          }
        } finally {
          syncingMirror = false;
        }
        activePathColor.value = cur.color || '#000000';
        activePathDash.value = cur.dash ?? joinDash({ style: currentStyle() }, cur);
      }
      shownPath = lastJ;
      activePathDel.hidden = paths.length <= 1;
    };

    syncInspector = () => {
      clampSelection();
      const total = Math.max(1, rows.length);
      stateBadge.textContent = `State ${activeCol + 1} of ${total}`;
      prevStateBtn.disabled = activeCol <= 0;
      nextStateBtn.disabled = activeCol >= rows.length - 1;
      const cell = rows[activeCol]?.[lastJ];
      const drawn = shownState === null;
      const other = shownState?.i !== activeCol || shownState.j !== lastJ;
      shownState = { i: activeCol, j: lastJ };
      // (after a table drawn again, a box that already holds the right text keeps the cursor's place)
      const keeps = (box: Element, right: boolean) => document.activeElement === box && (!other || (drawn && right));
      syncingMirror = true;
      try {
        if (!keeps(selNameField.el, holds(selNameField, cell?.label ?? '', cell?.rich))) {
          selNameField.setParts(labelParts(cell?.label ?? '', cell?.rich));
        }
      } finally {
        syncingMirror = false;
      }
      if (!keeps(selEnergyInput, selEnergyInput.value === (cell?.g ?? ''))) {
        selEnergyInput.value = cell?.g ?? '';
      }
      selEnergyInput.dataset.synced = cell?.g ?? '';
      selEnergyInput.title = cell?.eh !== undefined ? `${cell.eh.toFixed(6)} hartree, from the file` : 'Energy of the selected state';
      if (!keeps(selXInput, selXInput.value === (xs[activeCol] ?? ''))) {
        selXInput.value = xs[activeCol] ?? '';
      }
      selXInput.dataset.synced = xs[activeCol] ?? '';
      const isTs = isTsLabel(cell?.label ?? '', cell?.rich);
      ddaggerBtn.setAttribute('aria-pressed', String(isTs));
      ddaggerBtn.classList.toggle('active', isTs);
      if (structure) {
        inspStructWrap.hidden = false;
        inspStructWrap.replaceChildren(structureCell(activeCol, lastJ));
      } else {
        inspStructWrap.hidden = true;
      }
      delStateBtn.disabled = rows.length <= 2;
      delStateBtn.title = rows.length <= 2 ? 'A diagram needs at least two species' : 'Remove this species';
    };

    const setSpanMode = (on: boolean) => {
      spanMode = on && rows.length >= 2;
      spanFrom = null;
      spanModeBtn.setAttribute('aria-pressed', String(spanMode));
      spanModeBtn.classList.toggle('active', spanMode);
      stageWrap.classList.toggle('is-span-mode', spanMode);
      if (spanMode) {
        stageBanner.hidden = false;
        stageBanner.textContent = spanBannerText();
      } else {
        stageBanner.hidden = true;
        stageBanner.textContent = '';
      }
      renderOverlay();
    };

    const unitNote = (show: boolean) => {
      const n = form.querySelector<HTMLParagraphElement>('.energy-unit-note')!;
      n.hidden = !show;
      n.textContent = show ? `Energies typed as plain numbers are kept as entered and now read as ${form.querySelector<HTMLSelectElement>('select[name=unit]')!.value}; energies typed with a unit and energies imported from files are converted. Edit any plain numbers that were in another unit.` : '';
    };

    const load = (ps: EnergyPath[], quantity = 'ΔG', unit = 'kcal/mol') => {
      lastName = null;
      lastJ = 0;
      activeCol = 0;
      // (a span begun on what was there before)
      if (spanMode) setSpanMode(false);
      unitNote(false);
      for (const p of ps) for (const q of p.points) if (q?.flat) flatTs.set(q.flat, isTsLabel(q.label, q.rich));
      for (const w of importsFor) w.j = null;
      paths = ps.map((p) => {
        const zero = energyZero(p, quantity, unit);
        return { name: p.name, ...(p.nameRich ? { nameRich: p.nameRich } : {}), color: p.color, ...(p.dash ? { dash: p.dash } : {}), ...(zero ? { zero } : {}) };
      });
      const n = Math.max(...ps.map((p) => p.points.length));
      rows = Array.from({ length: n }, (_, i) => ps.map((p): Cell => {
        const q = p.points[i];
        return { label: q?.label ?? '', ...(q?.rich ? { rich: q.rich } : {}), g: q?.g === null || q === undefined ? '' : String(q.g), ...(q?.eh !== undefined ? { eh: q.eh } : {}), ...(q?.geom ? { geom: q.geom, ...(q.geomState !== undefined ? { geomState: q.geomState } : {}) } : {}), ...(q?.ehs ? { ehs: q.ehs } : {}), ...(q?.flat ? { flat: q.flat } : {}), ...(q?.drawn ? { drawn: q.drawn } : {}), ...(q?.view ? { view: q.view } : {}), ...(typeof q?.theory === 'string' && q.theory ? { theory: q.theory } : {}) };
      }));
      draw();
    };

    const presetSel = $<HTMLSelectElement>('select[name=preset]');
    for (const p of ENERGY_PRESETS) presetSel.append(new Option(p.name, p.id));
    const fillPreset = () => {
      const p = ENERGY_PRESETS.find((x) => x.id === presetSel.value) ?? ENERGY_PRESETS[0];
      const blurb = p.blurb + ' The numbers are only examples: type over them.';
      const i = $<HTMLElement>('.energy-blurb');
      i.title = blurb;
      i.setAttribute('aria-label', blurb);
      presetSel.title = blurb;
      xs = [];
      brackets = [];
      barrierX = undefined;
      overallX = undefined;
      load(p.data.paths);
    };
    presetSel.addEventListener('change', fillPreset);

    const syncStyleButtons = () => {
      for (const b of form.querySelectorAll<HTMLButtonElement>('[data-join]')) {
        const on = b.dataset.join === styleSel.value;
        b.setAttribute('aria-pressed', String(on));
        b.classList.toggle('active', on);
      }
      const st = currentStyle();
      paths.forEach((p, j) => {
        if (p.dash) return;
        const sel = table.querySelector<HTMLSelectElement>(`thead select[data-d="${j}"]`);
        if (sel && sel.dataset.custom !== '1') sel.value = joinDash({ style: st }, p);
      });
      if (paths.length) syncPathBar();
    };
    for (const b of form.querySelectorAll<HTMLButtonElement>('[data-join]')) {
      b.addEventListener('click', () => {
        styleSel.value = b.dataset.join as EnergyData['style'];
        syncStyleButtons();
        renderOverlay();
        redraw();
      });
    }
    styleSel.addEventListener('change', () => { syncStyleButtons(); renderOverlay(); redraw(); });
    styleSel.addEventListener('input', () => { syncStyleButtons(); renderOverlay(); redraw(); });

    const look = editing ?? { ...lastLook };
    $<HTMLSelectElement>('select[name=quantity]').value = look.quantity;
    $<HTMLSelectElement>('select[name=unit]').value = look.unit;
    styleSel.value = look.style;
    syncStyleButtons();
    $<HTMLInputElement>('input[name=digits]').value = String(look.digits);
    $<HTMLInputElement>('input[name=values]').checked = look.values;
    const axisInp = $<HTMLInputElement>('input[name=axis]');
    const yLabelInp = $<HTMLInputElement>('input[name=yLabel]');
    const xLabelInp = $<HTMLInputElement>('input[name=xLabel]');
    axisInp.checked = look.axis;
    yLabelInp.checked = look.yLabel !== false;
    xLabelInp.checked = look.xLabel !== false;
    const syncAxisLabels = () => {
      const on = axisInp.checked;
      yLabelInp.disabled = !on;
      xLabelInp.disabled = !on;
      yLabelInp.closest('label')!.title = on ? 'Show Y-axis label' : 'Turn on Axes first to show the Y-axis label';
      xLabelInp.closest('label')!.title = on ? 'Show X-axis label' : 'Turn on Axes first to show the X-axis label';
    };
    syncAxisLabels();
    axisInp.addEventListener('change', syncAxisLabels);
    axisInp.addEventListener('input', syncAxisLabels);
    $<HTMLInputElement>('input[name=barrier]').checked = look.barrier;
    $<HTMLInputElement>('input[name=overall]').checked = !!look.overall;
    $<HTMLSelectElement>('select[name=structures]').value = editing?.structures === '2d' ? '2d' : editing?.structures ? (editing.look3d && editing.look3d !== 'ball' ? `3d-${editing.look3d}` : '3d') : '';
    $<HTMLInputElement>('input[name=distances]').checked = !!editing?.distances;
    $<HTMLSelectElement>('select[name=place]').value = editing?.place ?? 'above';
    $<HTMLInputElement>('input[name=theory]').value = editing?.theory ?? '';
    /** What an import put in the Level of theory field (null when none has); compared with the field, so one typed in since is kept. Kept with the diagram (theoryAuto). */
    let autoTheory: string | null = editing?.theoryAuto === true && editing.theory ? editing.theory : null;

    const sizeBox = bindSizeInputs(
      $<HTMLInputElement>('input[name=w]'),
      $<HTMLInputElement>('input[name=h]'),
      $<HTMLSelectElement>('select[name=size-unit]'),
      editing?.w ?? size.w,
      editing?.h ?? size.h,
      // (one that Scale has made smaller keeps its size)
      { w: editing && editing.w > 0 ? Math.min(60, editing.w) : 60, h: editing && editing.h > 0 ? Math.min(40, editing.h) : 40 },
      () => { renderOverlay(); redraw(); },
    );

    const fontSel = $<HTMLSelectElement>('select[name=f-font]');
    fontSel.append(new Option('Drawing style', ''));
    for (const g of FONT_GROUPS) {
      const og = document.createElement('optgroup');
      og.label = g.name;
      for (const f of g.fonts) if (f !== 'Symbol') og.append(new Option(f, f));
      fontSel.append(og);
    }
    // (a blank box is stepped from the drawing style's own size or width, not from 0)
    const autoLook = structure?.auto?.();
    for (const [k, step] of [['labelSize', 0.5], ['valueSize', 0.5], ['axisSize', 0.5], ['levelWidth', 0.1], ['joinWidth', 0.1], ['axisWidth', 0.1], ['borderWidth', 0.1]] as const) {
      const box = $<HTMLInputElement>(`[name=f-${k}]`);
      bindNumericStep(box, step, 0, 500);
      setAutoNumber(box, autoLook?.[k]);
    }
    const fillLook = (lk: EnergyLook) => {
      const f = (n: string) => $<HTMLInputElement>(`[name=f-${n}]`);
      if (lk.font && ![...fontSel.options].some((o) => o.value === lk.font)) fontSel.append(new Option(lk.font, lk.font));
      fontSel.value = lk.font ?? '';
      for (const k of ['labelSize', 'valueSize', 'axisSize', 'levelWidth', 'joinWidth', 'axisWidth', 'borderWidth'] as const) f(k).value = lk[k] !== undefined ? String(lk[k]) : '';
      f('axisColor').value = lk.axisColor ?? '#000000';
      f('yTitle').value = lk.yTitle ?? '';
      f('xTitle').value = lk.xTitle ?? '';
      f('back').checked = !!lk.background;
      f('background').value = lk.background ?? '#f2f2f2';
      f('bord').checked = !!lk.border;
      f('border').value = lk.border ?? '#000000';
    };
    fillLook(editing?.look ?? {});
    for (const [c, box] of [['background', 'back'], ['border', 'bord']]) $<HTMLInputElement>(`[name=f-${c}]`).addEventListener('input', () => { $<HTMLInputElement>(`[name=f-${box}]`).checked = true; });
    form.querySelector('[data-act=format-reset]')!.addEventListener('click', () => { fillLook({}); renderOverlay(); redraw(); });

    // Collapsible Bulk Table & Style panels (both collapsed by default)
    toggleTableBtn.addEventListener('click', () => {
      const open = !!tableDrawer.hidden;
      tableDrawer.hidden = !open;
      toggleTableBtn.setAttribute('aria-expanded', String(open));
      toggleTableBtn.classList.toggle('active', open);
    });
    toggleStyleBtn.addEventListener('click', () => {
      const open = !!stylePop.hidden;
      stylePop.hidden = !open;
      toggleStyleBtn.setAttribute('aria-expanded', String(open));
      toggleStyleBtn.classList.toggle('active', open);
    });
    spanModeBtn.addEventListener('click', () => setSpanMode(!spanMode));

    const addPathway = () => {
      read();
      if (paths.length >= PATH_COLOURS.length) return;
      const dashes: EnergyDash[] = ['dashed', 'dotted', 'solid'];
      paths.push({ name: '', color: PATH_COLOURS.find((c) => !paths.some((p) => p.color === c)) ?? '#000000', ...(paths.length ? { dash: dashes[(paths.length - 1) % dashes.length] } : {}) });
      for (const r of rows) r.push({ label: r[0]?.label ?? '', g: '' });
      lastJ = paths.length - 1;
      draw();
      redraw();
    };

    // Inspector inputs & navigation
    prevStateBtn.addEventListener('click', () => {
      read();
      if (activeCol > 0) {
        activeCol--;
        lastName = { i: activeCol, j: lastJ };
        syncInspector();
        renderOverlay();
      }
    });
    nextStateBtn.addEventListener('click', () => {
      read();
      if (activeCol < rows.length - 1) {
        activeCol++;
        lastName = { i: activeCol, j: lastJ };
        syncInspector();
        renderOverlay();
      }
    });
    delStateBtn.addEventListener('click', () => removeSpeciesAt(activeCol));

    selEnergyInput.addEventListener('input', () => {
      clampSelection();
      const cell = rows[activeCol]?.[lastJ];
      if (!cell) return;
      cell.g = selEnergyInput.value;
      delete cell.eh;
      // (typed over by hand, even with the same text: what a change of unit worked from is no longer wanted)
      delete cell.typed;
      selEnergyInput.dataset.synced = selEnergyInput.value;
      selEnergyInput.title = 'Energy of the selected state';
      const gi = table.tBodies[0]?.rows[activeCol]?.querySelector<HTMLInputElement>(`input[data-g="${lastJ}"]`);
      if (gi) gi.value = selEnergyInput.value;
      renderSpanChips();
      renderOverlay();
      redraw();
    });
    selEnergyInput.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const curVal = energy(selEnergyInput.value) ?? 0;
        const step = e.shiftKey ? 0.1 : 0.5;
        const nextVal = nudgedEnergy(curVal, e.key === 'ArrowUp' ? step : -step);
        selEnergyInput.value = String(nextVal);
        selEnergyInput.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });

    selXInput.addEventListener('input', () => {
      clampSelection();
      while (xs.length < rows.length) xs.push('');
      xs[activeCol] = selXInput.value;
      selXInput.dataset.synced = selXInput.value;
      const xi = table.tBodies[0]?.rows[activeCol]?.querySelector<HTMLInputElement>('input[data-x]');
      if (xi) xi.value = selXInput.value;
      renderOverlay();
      redraw();
    });

    form.querySelector('[data-act=row]')!.addEventListener('click', () => {
      read();
      rows.push(paths.map(() => ({ label: '', g: '' })));
      xs.push('');
      activeCol = rows.length - 1;
      lastName = { i: activeCol, j: lastJ };
      draw();
      redraw();
    });

    const xsOf = (): Pick<EnergyData, 'xs'> => {
      const v = rows.map((_, i) => num(xs[i] ?? ''));
      return v.some((x) => x !== null) ? { xs: v } : {};
    };

    const lookOf = (): Pick<EnergyData, 'look'> => {
      const f = (n: string) => $<HTMLInputElement>(`[name=f-${n}]`);
      const pt = (n: string) => { const v = num(f(n).value); return v !== null && v > 0 ? Math.min(500, v) : undefined; };
      const lk: EnergyLook = {
        font: $<HTMLSelectElement>('select[name=f-font]').value || undefined,
        labelSize: pt('labelSize'), valueSize: pt('valueSize'), axisSize: pt('axisSize'),
        levelWidth: pt('levelWidth'), joinWidth: pt('joinWidth'), axisWidth: pt('axisWidth'),
        axisColor: f('axisColor').value !== '#000000' ? f('axisColor').value : undefined,
        yTitle: f('yTitle').value.trim() || undefined, xTitle: f('xTitle').value.trim() || undefined,
        background: f('back').checked ? f('background').value : undefined,
        border: f('bord').checked ? f('border').value : undefined,
        borderWidth: f('bord').checked ? pt('borderWidth') : undefined,
      };
      for (const k of Object.keys(lk) as (keyof EnergyLook)[]) if (lk[k] === undefined) delete lk[k];
      return Object.keys(lk).length ? { look: lk } : {};
    };

    /** Build EnergyData from current in-memory state (without tearing down DOM). */
    const snapshotData = (): EnergyData => ({
      paths: paths.map((p, j): EnergyPath => ({
        name: p.name.trim(),
        ...(p.nameRich && p.name.trim() ? { nameRich: p.nameRich } : {}),
        color: p.color,
        ...(p.dash ? { dash: p.dash } : {}),
        points: rows.map((r) => ({
          label: (r[j]?.label ?? '').trim(),
          ...(r[j]?.rich && (r[j]?.label ?? '').trim() ? { rich: r[j].rich } : {}),
          g: energy(r[j]?.g ?? ''),
          ...(r[j]?.eh !== undefined ? { eh: r[j].eh } : {}),
          ...(r[j]?.geom ? { geom: r[j].geom, ...(r[j].geomState !== undefined ? { geomState: r[j].geomState } : {}) } : {}),
          ...(r[j]?.ehs ? { ehs: r[j].ehs } : {}),
          ...(r[j]?.flat ? { flat: r[j].flat } : {}),
          ...(r[j]?.drawn ? { drawn: r[j].drawn } : {}),
          ...(r[j]?.view && Object.keys(r[j].view!).length ? { view: r[j].view } : {}),
          ...(r[j]?.theory ? { theory: r[j].theory } : {}),
        })),
      })).map((p, j) => ({ ...p, ...keptZero(p.points, paths[j].zero) })),
      quantity: $<HTMLSelectElement>('select[name=quantity]').value,
      unit: $<HTMLSelectElement>('select[name=unit]').value,
      style: styleSel.value as EnergyData['style'],
      values: $<HTMLInputElement>('input[name=values]').checked,
      digits: Math.max(0, Math.min(3, Number($<HTMLInputElement>('input[name=digits]').value) || 0)),
      axis: axisInp.checked,
      ...(yLabelInp.checked ? {} : { yLabel: false }),
      ...(xLabelInp.checked ? {} : { xLabel: false }),
      barrier: $<HTMLInputElement>('input[name=barrier]').checked,
      ...(barrierX !== undefined && isFinite(barrierX) ? { barrierX } : {}),
      overall: $<HTMLInputElement>('input[name=overall]').checked,
      ...(overallX !== undefined && isFinite(overallX) ? { overallX } : {}),
      ...structuresOf($<HTMLSelectElement>('select[name=structures]').value),
      distances: $<HTMLInputElement>('input[name=distances]').checked,
      place: $<HTMLSelectElement>('select[name=place]').value as EnergyData['place'],
      brackets: brackets.filter((b) => b.from !== b.to && b.path < paths.length && b.from < rows.length && b.to < rows.length).map((b) => ({ ...b })),
      theory: $<HTMLInputElement>('input[name=theory]').value.trim(),
      // (kept with the diagram, so an import after it is closed and opened again still replaces it)
      ...(autoTheory !== null && $<HTMLInputElement>('input[name=theory]').value === autoTheory && autoTheory.trim() ? { theoryAuto: true } : {}),
      ...sizeBox.getPt(),
      ...(editing?.margins ? { margins: editing.margins } : {}),
      ...xsOf(),
      ...lookOf(),
    });

    const gather = (): EnergyData => {
      read();
      return snapshotData();
    };

    // Smart ghost + insertion along reaction coordinate
    const nextStateLabel = (pathIdx: number, suggestTs: boolean, atEnd: boolean): string => {
      const existing = new Set(rows.map((r) => (r[pathIdx]?.label ?? '').trim()).filter(Boolean));
      if (suggestTs) return nextTsName(existing);
      if (atEnd && !existing.has('P')) return 'P';
      if (!existing.has('Int') && ![...existing].some((s) => /^Int\d+$/.test(s))) return 'Int';
      for (let k = 1; k <= 99; k++) if (!existing.has(`Int${k}`)) return `Int${k}`;
      return 'Int';
    };

    const insertStateAtGap = (gap: EnergyGapPoint, curW: number) => {
      read();
      const atEnd = gap.x > curW;
      const insertIdx = atEnd ? rows.length : Math.min(rows.length, gap.afterCol + 1);
      const label = nextStateLabel(gap.path, gap.suggestTs, atEnd);
      const newRow: Cell[] = paths.map((_, j) => (j === gap.path ? { label, g: String(gap.suggestedG) } : { label: '', g: '' }));
      rows.splice(insertIdx, 0, newRow);
      while (xs.length < rows.length - 1) xs.push('');
      xs.splice(insertIdx, 0, '');
      brackets = brackets.map((b) => ({
        ...b,
        from: b.from >= insertIdx ? b.from + 1 : b.from,
        to: b.to >= insertIdx ? b.to + 1 : b.to,
      }));
      lastJ = gap.path;
      activeCol = insertIdx;
      lastName = { i: insertIdx, j: gap.path };
      // (the + is part of the drawing, not a button an outside click knows of)
      markDialogChanged(d);
      draw();
      redraw();
    };

    // Interactive SVG Overlay rendering & direct pointer manipulation
    type DragSession =
      | {
          kind: 'level';
          pointerId: number;
          path: number;
          col: number;
          startClientY: number;
          startCanvasY: number;
          startCanvasX: number;
          moved: boolean;
          baseGeom: EnergyPlotGeometry;
          baseTfm: EnergyPreviewTransform;
        }
      | {
          kind: 'span';
          spanKind: 'barrier' | 'overall';
          pointerId: number;
          startClientX: number;
          startCanvasX: number;
          startCanvasY: number;
          moved: boolean;
          baseTfm: EnergyPreviewTransform;
        };
    let dragState: DragSession | null = null;

    const stageSize = (): { w: number; h: number } => {
      const r = stageWrap.getBoundingClientRect();
      return {
        w: Math.round(r.width || canvas.clientWidth || 540),
        h: Math.round(r.height || canvas.clientHeight || 220),
      };
    };

    const stageMetrics = (built: EnergyData, sw: number, sh: number): { tfm: EnergyPreviewTransform; geom: EnergyPlotGeometry; L: number } => {
      const rawScale = canvas.dataset.txScale;
      const scale = rawScale !== undefined && rawScale !== '' ? Number(rawScale) : NaN;
      const ox = Number(canvas.dataset.txOx);
      const oy = Number(canvas.dataset.txOy);
      if (Number.isFinite(scale) && scale > 0 && Number.isFinite(ox) && Number.isFinite(oy)) {
        const L = Number(canvas.dataset.txBond) || 14.4;
        const tfm: EnergyPreviewTransform = {
          box: { x1: -ox / scale, y1: -oy / scale, x2: (sw - ox) / scale, y2: (sh - oy) / scale },
          scale,
          offsetX: ox,
          offsetY: oy,
          toCanvas: (p) => ({ x: p.x * scale + ox, y: p.y * scale + oy }),
          toDoc: (p) => ({ x: (p.x - ox) / scale, y: (p.y - oy) / scale }),
        };
        return { tfm, geom: energyPlotGeometry(built, { x: 0, y: 0 }, L), L };
      }
      const L = 14.4;
      return { tfm: energyPreviewTransform(built, sw, sh, L), geom: energyPlotGeometry(built, { x: 0, y: 0 }, L), L };
    };

    const paintNow = () => {
      if (!preview) return;
      const out = snapshotData();
      if (out.paths.some((p) => p.points.some((q) => q.g !== null))) {
        try { preview(out, canvas); } catch { /* partial input */ }
      }
    };

    /** How to find the handle with the keyboard focus again once the handles are drawn anew (null: none has it). */
    const focusedHandle = (): string | null => {
      const at = document.activeElement;
      if (!at || !svgOverlay.contains(at)) return null;
      const names = ['data-hit-path', 'data-hit-col', 'data-span-kind', 'data-gap-after', 'data-gap-append'];
      // (the + at the end is the only one of its kind, and after another species once it is used)
      if (at.getAttribute('data-gap-append') === '1') return '[data-gap-append="1"]';
      return names.filter((n) => at.hasAttribute(n)).map((n) => `[${n}="${at.getAttribute(n)}"]`).join('') || null;
    };

    renderOverlay = () => {
      const { w: sw, h: sh } = stageSize();
      const focused = focusedHandle();
      svgOverlay.setAttribute('viewBox', `0 0 ${sw} ${sh}`);
      svgOverlay.replaceChildren();
      const cur = snapshotData();
      const { tfm, geom } = stageMetrics(cur, sw, sh);

      // Fallback lightweight lines when preview callback is omitted (e.g. headless tests)
      if (!preview && geom.points.length) {
        const bgGroup = svgEl('g', { class: 'energy-fallback-plot', 'aria-hidden': 'true' });
        cur.paths.forEach((p, pi) => {
          const pts = geom.points.filter((pt) => pt.path === pi);
          const col = p.color || '#000000';
          for (let i = 0; i + 1 < pts.length; i++) {
            const a = tfm.toCanvas(pts[i]), b = tfm.toCanvas(pts[i + 1]);
            bgGroup.append(svgEl('line', {
              x1: a.x.toFixed(1), y1: a.y.toFixed(1), x2: b.x.toFixed(1), y2: b.y.toFixed(1),
              stroke: col, 'stroke-width': 1.3, 'stroke-dasharray': cur.style === 'levels' ? '4 3' : '', opacity: 0.45,
            }));
          }
          for (const pt of pts) {
            const c = tfm.toCanvas(pt);
            const hb = Math.max(10, (geom.bar * tfm.scale) / 2);
            bgGroup.append(svgEl('line', {
              x1: (c.x - hb).toFixed(1), y1: c.y.toFixed(1), x2: (c.x + hb).toFixed(1), y2: c.y.toFixed(1),
              stroke: col, 'stroke-width': 2.6, 'stroke-linecap': 'round',
            }));
          }
        });
        svgOverlay.append(bgGroup);
      }

      // Ghost + state insertion buttons along the active pathway
      if (!spanMode && !dragState) {
        for (const gap of geom.gaps) {
          if (gap.path !== lastJ) continue;
          const rawC = tfm.toCanvas({ x: gap.x, y: gap.y });
          const cx = Math.max(14, Math.min(sw - 14, rawC.x));
          const cy = Math.max(14, Math.min(sh - 14, rawC.y));
          const isAppend = gap.x > cur.w;
          const gNode = svgEl('g', {
            class: `energy-gap-node${isAppend ? ' is-append' : ''}`,
            'data-gap-after': gap.afterCol,
            'data-gap-append': isAppend ? '1' : '0',
            tabindex: '0',
            role: 'button',
            'aria-label': isAppend ? 'Add state at end of pathway' : `Insert state after step ${gap.afterCol + 1}`,
          });
          const tip = svgEl('title');
          tip.textContent = gap.suggestTs
            ? `Insert transition state (suggested ${gap.suggestedG} ${cur.unit})`
            : `Insert state (suggested ${gap.suggestedG} ${cur.unit})`;
          gNode.append(
            tip,
            svgEl('circle', { cx: cx.toFixed(1), cy: cy.toFixed(1), r: 8.5, class: 'energy-gap-circle' }),
            svgEl('path', { d: `M${(cx - 3.5).toFixed(1)} ${cy.toFixed(1)}h7M${cx.toFixed(1)} ${(cy - 3.5).toFixed(1)}v7`, class: 'energy-gap-plus' }),
          );
          gNode.addEventListener('pointerdown', (e) => e.stopPropagation());
          gNode.addEventListener('click', (e) => {
            e.stopPropagation();
            insertStateAtGap(gap, cur.w);
          });
          gNode.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              insertStateAtGap(gap, cur.w);
            }
          });
          svgOverlay.append(gNode);
        }
      }

      // Draggable Max ΔG‡ and Overall ΔG horizontal span handles
      if (!spanMode) {
        const qBase = cur.quantity.replace(/‡$/, '');
        for (const sp of geom.spans) {
          const p1 = tfm.toCanvas({ x: sp.x, y: sp.y1 });
          const p2 = tfm.toCanvas({ x: sp.x, y: sp.y2 });
          const cx = p1.x;
          const topY = Math.min(p1.y, p2.y), botY = Math.max(p1.y, p2.y);
          const midY = (topY + botY) / 2;
          const pillH = Math.max(18, botY - topY);
          const pillY = midY - pillH / 2;
          const pCol = cur.paths[0]?.color || '#0f766e';
          const isDraggingThis = dragState?.kind === 'span' && dragState.spanKind === sp.kind;
          const kindLabel = sp.kind === 'barrier' ? `Max ${qBase}‡ position` : `Overall ${qBase} position`;
          const spEl = svgEl('g', {
            class: `energy-span-handle${isDraggingThis ? ' is-dragging' : ''}`,
            'data-span-kind': sp.kind,
            'data-cx': cx.toFixed(2),
            'data-cy': midY.toFixed(2),
            tabindex: '0',
            role: 'slider',
            'aria-label': kindLabel,
            'aria-valuenow': sp.xFrac,
            style: 'cursor:ew-resize',
          });
          const tip = svgEl('title');
          tip.textContent = `${kindLabel} — drag left or right along the reaction coordinate`;
          spEl.append(
            tip,
            svgEl('rect', { x: (cx - 10).toFixed(1), y: (pillY - 4).toFixed(1), width: 20, height: (pillH + 8).toFixed(1), rx: 6, class: 'energy-hit-rect energy-span-hit', fill: 'transparent' }),
            svgEl('rect', {
              x: (cx - 4).toFixed(1), y: pillY.toFixed(1), width: 8, height: pillH.toFixed(1), rx: 4,
              class: 'energy-span-pill',
              fill: isDraggingThis ? 'rgba(15, 118, 110, 0.16)' : 'rgba(15, 118, 110, 0.07)',
              stroke: pCol, 'stroke-opacity': isDraggingThis ? 0.7 : 0.32, 'stroke-width': 1.2,
            }),
            svgEl('circle', { cx: cx.toFixed(1), cy: midY.toFixed(1), r: 5, class: 'energy-span-grip', fill: pCol, stroke: '#ffffff', 'stroke-width': 1.3 }),
            svgEl('path', { d: `M${(cx - 2.2).toFixed(1)} ${midY.toFixed(1)}h4.4`, stroke: '#ffffff', 'stroke-width': 1.2, 'stroke-linecap': 'round', 'pointer-events': 'none' }),
          );
          spEl.addEventListener('dblclick', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (sp.kind === 'barrier') barrierX = undefined;
            else overallX = undefined;
            markDialogChanged(d);
            paintNow();
            renderOverlay();
          });
          spEl.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              e.preventDefault();
              e.stopPropagation();
              const step = e.shiftKey ? 0.01 : 0.05;
              const next = Math.max(-0.15, Math.min(1.25, Math.round((sp.xFrac + (e.key === 'ArrowRight' ? step : -step)) * 1000) / 1000));
              if (sp.kind === 'barrier') barrierX = next === 0 ? 0 : next;
              else overallX = next === 0 ? 0 : next;
              markDialogChanged(d);
              paintNow();
              renderOverlay();
            }
          });
          svgOverlay.append(spEl);
        }
      }

      // Interactive state level handles (non-active pathways first, active pathway on top)
      // (while a span is measured, its own pathway's: where two share a level, the span ends on its own)
      const onTop = spanMode && spanFrom !== null ? spanPath : lastJ;
      const ordered = [...geom.points].sort((a, b) => Number(a.path === onTop) - Number(b.path === onTop));
      for (const pt of ordered) {
        const c = tfm.toCanvas({ x: pt.x, y: pt.y });
        const hb = Math.max(12, (geom.bar * tfm.scale) / 2);
        const isSel = pt.path === lastJ && pt.col === activeCol;
        const isSpanStart = spanMode && pt.path === spanPath && spanFrom === pt.col;
        const pCol = cur.paths[pt.path]?.color || '#000000';
        const handle = svgEl('g', {
          class: `energy-level-handle${isSel ? ' is-selected' : ''}${pt.path === lastJ ? ' is-active-path' : ' is-other-path'}${isSpanStart ? ' is-span-start' : ''}`,
          'data-hit-path': pt.path,
          'data-hit-col': pt.col,
          'data-cx': c.x.toFixed(2),
          'data-cy': c.y.toFixed(2),
          tabindex: '0',
          role: 'slider',
          'aria-label': `${pt.label || `State ${pt.col + 1}`} energy`,
          'aria-valuenow': pt.g,
        });
        const tip = svgEl('title');
        tip.textContent = spanMode
          ? (spanFrom === null ? `Start ${qName()} span at ${pt.label || `State ${pt.col + 1}`}` : `Measure ${qName()} span to ${pt.label || `State ${pt.col + 1}`}`)
          : `${pt.label || `State ${pt.col + 1}`}: ${pt.g} ${cur.unit} — drag vertically to adjust (Shift for 0.1)`;
        handle.append(
          tip,
          svgEl('rect', { x: (c.x - hb - 8).toFixed(1), y: (c.y - 11).toFixed(1), width: (2 * (hb + 8)).toFixed(1), height: 22, rx: 6, class: 'energy-hit-rect' }),
          svgEl('rect', { x: (c.x - hb - 3).toFixed(1), y: (c.y - 3).toFixed(1), width: (2 * (hb + 3)).toFixed(1), height: 6, rx: 3, class: 'energy-sel-pill', style: `--path-col:${pCol}` }),
          svgEl('circle', { cx: c.x.toFixed(1), cy: c.y.toFixed(1), r: 3, class: 'energy-drag-dot', style: `--path-col:${pCol}` }),
        );
        handle.addEventListener('keydown', (e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            read();
            lastJ = pt.path;
            activeCol = pt.col;
            const step = e.shiftKey ? 0.1 : 0.5;
            const nextG = nudgedEnergy(pt.g, e.key === 'ArrowUp' ? step : -step);
            rows[pt.col][pt.path].g = String(nextG);
            delete rows[pt.col][pt.path].eh;
            const gi = table.tBodies[0]?.rows[pt.col]?.querySelector<HTMLInputElement>(`input[data-g="${pt.path}"]`);
            if (gi) gi.value = String(nextG);
            markDialogChanged(d);
            syncPathBar();
            syncInspector();
            renderSpanChips();
            renderOverlay();
            redraw();
          } else if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleStateClick(pt.path, pt.col);
          }
        });
        svgOverlay.append(handle);
      }
      // (the handle being used by keyboard keeps the focus: its old one is gone with the last drawing)
      if (focused) svgOverlay.querySelector<SVGGElement>(focused)?.focus({ preventScroll: true });
    };

    // (the handles are made again each time: the one with the keyboard hands it to the one in its place, or to the
    // window, or the next Delete would go to the drawing behind it)
    const drawOverlay = renderOverlay;
    renderOverlay = () => {
      const had = svgOverlay.contains(document.activeElement) ? (document.activeElement as Element).closest('[tabindex]') : null;
      drawOverlay();
      if (!had) return;
      const same = ['data-hit-path', 'data-hit-col', 'data-span-kind'].map((a) => (had.hasAttribute(a) ? `[${a}="${had.getAttribute(a)}"]` : '')).join('');
      if (same) svgOverlay.querySelector<SVGElement>(same)?.focus({ preventScroll: true });
      keepKeyboard();
    };
    /** The keyboard stays with the window, or it would go to the drawing behind it (Delete, Ctrl+Z). */
    const keepKeyboard = () => { if (!d.contains(document.activeElement)) { d.tabIndex = -1; d.focus({ preventScroll: true }); } };

    // (the level or connector pressed gets the keyboard, so the arrow keys move that one; a name being typed keeps it)
    const takeKeyboard = (handle: string) => {
      const at = document.activeElement;
      if (at !== selNameField.el && at !== activePathField.el) svgOverlay.querySelector<SVGGElement>(handle)?.focus({ preventScroll: true });
    };

    const handleStateClick = (hitPath: number, hitCol: number) => {
      read();
      if (spanMode) {
        if (spanFrom === null || hitPath !== spanPath) {
          lastJ = hitPath;
          activeCol = hitCol;
          spanFrom = hitCol;
          spanPath = hitPath;
          stageBanner.hidden = false;
          stageBanner.textContent = spanBannerText();
          syncPathBar();
          syncInspector();
          renderOverlay();
        } else if (hitCol === spanFrom) {
          spanFrom = null;
          stageBanner.textContent = spanBannerText();
          renderOverlay();
        } else {
          if (!brackets.some((b) => b.path === spanPath && b.from === spanFrom && b.to === hitCol)) {
            brackets.push({ path: spanPath, from: spanFrom, to: hitCol });
            // (picked on the drawing, which an outside click knows nothing of)
            markDialogChanged(d);
          }
          lastJ = spanPath;
          activeCol = hitCol;
          lastName = { i: hitCol, j: lastJ };
          setSpanMode(false);
          renderSpanChips();
          syncPathBar();
          syncInspector();
          renderOverlay();
          redraw();
        }
        return;
      }
      lastJ = hitPath;
      activeCol = hitCol;
      lastName = { i: hitCol, j: hitPath };
      syncPathBar();
      syncInspector();
      renderOverlay();
    };

    svgOverlay.addEventListener('pointerdown', (e) => {
      keepKeyboard();
      const spanEl = !spanMode ? (e.target as Element | null)?.closest?.<SVGGElement>('[data-span-kind]') : null;
      const handleEl = (e.target as Element | null)?.closest?.<SVGGElement>('[data-hit-path]');
      const { w: sw, h: sh } = stageSize();
      const cur = gather();
      const { tfm, geom, L } = stageMetrics(cur, sw, sh);

      if (spanEl) {
        const sk = spanEl.getAttribute('data-span-kind') as 'barrier' | 'overall';
        const sp = geom.spans.find((s) => s.kind === sk);
        if (sp) {
          e.preventDefault();
          const startCanvas = tfm.toCanvas({ x: sp.x, y: (sp.y1 + sp.y2) / 2 });
          dragState = {
            kind: 'span',
            spanKind: sk,
            pointerId: e.pointerId,
            startClientX: e.clientX,
            startCanvasX: startCanvas.x,
            startCanvasY: startCanvas.y,
            moved: false,
            baseTfm: tfm,
          };
          finishTyped();
          takeKeyboard(`[data-span-kind="${sk}"]`);
          try { svgOverlay.setPointerCapture?.(e.pointerId); } catch { /* synthetic event in tests */ }
          renderOverlay();
          return;
        }
      }

      let hit: { path: number; col: number; x: number; y: number; g: number; label: string } | null = null;
      if (handleEl) {
        const hp = Number(handleEl.getAttribute('data-hit-path'));
        const hc = Number(handleEl.getAttribute('data-hit-col'));
        hit = geom.points.find((pt) => pt.path === hp && pt.col === hc) ?? null;
      } else {
        const rect = svgOverlay.getBoundingClientRect();
        const local = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        const docPt = tfm.toDoc(local);
        if (!spanMode) {
          const hitSpan = energySpanAt(cur, { x: 0, y: 0 }, L, docPt);
          const sp = hitSpan ? geom.spans.find((s) => s.kind === hitSpan) : undefined;
          if (sp) {
            e.preventDefault();
            const startCanvas = tfm.toCanvas({ x: sp.x, y: (sp.y1 + sp.y2) / 2 });
            dragState = {
              kind: 'span',
              spanKind: sp.kind,
              pointerId: e.pointerId,
              startClientX: e.clientX,
              startCanvasX: startCanvas.x,
              startCanvasY: startCanvas.y,
              moved: false,
              baseTfm: tfm,
            };
            finishTyped();
            takeKeyboard(`[data-span-kind="${sp.kind}"]`);
            try { svgOverlay.setPointerCapture?.(e.pointerId); } catch { /* synthetic event in tests */ }
            renderOverlay();
            return;
          }
        }
        hit = energyLevelAt(cur, { x: 0, y: 0 }, L, docPt, spanMode && spanFrom !== null ? spanPath : lastJ);
      }
      if (!hit) return;

      e.preventDefault();
      // (a name being typed for this very level goes on: finished, its Ctrl+Z would be gone)
      const typing = document.activeElement;
      if (spanMode || hit.path !== lastJ || hit.col !== activeCol || (typing !== selNameField.el && typing !== activePathField.el)) finishTyped();
      keepKeyboard();
      takeKeyboard(`[data-hit-path="${hit.path}"][data-hit-col="${hit.col}"]`);
      if (spanMode) {
        handleStateClick(hit.path, hit.col);
        return;
      }

      lastJ = hit.path;
      activeCol = hit.col;
      lastName = { i: hit.col, j: hit.path };
      syncPathBar();
      syncInspector();

      const startCanvas = tfm.toCanvas({ x: hit.x, y: hit.y });
      dragState = {
        kind: 'level',
        pointerId: e.pointerId,
        path: hit.path,
        col: hit.col,
        startClientY: e.clientY,
        startCanvasX: startCanvas.x,
        startCanvasY: startCanvas.y,
        moved: false,
        baseGeom: geom,
        baseTfm: tfm,
      };
      try { svgOverlay.setPointerCapture?.(e.pointerId); } catch { /* synthetic event in tests */ }
      renderOverlay();
    });

    svgOverlay.addEventListener('pointermove', (e) => {
      if (!dragState || e.pointerId !== dragState.pointerId) return;
      if (dragState.kind === 'span') {
        const dxPx = e.clientX - dragState.startClientX;
        if (!dragState.moved && Math.abs(dxPx) < 0.8) return;
        dragState.moved = true;
        const cur = snapshotData();
        const docPt = dragState.baseTfm.toDoc({ x: dragState.startCanvasX + dxPx, y: dragState.startCanvasY });
        const nextFrac = xFracAtX(cur, { x: 0, y: 0 }, docPt.x);
        if (dragState.spanKind === 'barrier') barrierX = nextFrac;
        else overallX = nextFrac;

        const qBase = cur.quantity.replace(/‡$/, '');
        stageBanner.hidden = false;
        stageBanner.textContent = `${dragState.spanKind === 'barrier' ? `Max ${qBase}‡` : `Overall ${qBase}`}: ${Math.round(nextFrac * 100)}% across plot`;

        markDialogChanged(d);
        paintNow();
        renderOverlay();
        return;
      }

      const dyPx = e.clientY - dragState.startClientY;
      const threshold = e.shiftKey ? 0.2 : 0.8;
      if (!dragState.moved && Math.abs(dyPx) < threshold) return;
      dragState.moved = true;
      const docPt = dragState.baseTfm.toDoc({ x: dragState.startCanvasX, y: dragState.startCanvasY + dyPx });
      const step = e.shiftKey ? 0.1 : 0.5;
      const newG = dragState.baseGeom.gAtY(docPt.y, step);
      const cell = rows[dragState.col]?.[dragState.path];
      if (!cell) return;
      cell.g = String(newG);
      delete cell.eh;
      const gi = table.tBodies[0]?.rows[dragState.col]?.querySelector<HTMLInputElement>(`input[data-g="${dragState.path}"]`);
      if (gi) gi.value = String(newG);
      selEnergyInput.value = String(newG);
      selEnergyInput.dataset.synced = String(newG);
      selEnergyInput.title = 'Energy of the selected state';

      const unit = $<HTMLSelectElement>('select[name=unit]').value;
      const signG = fixedText(newG, 1);
      stageBanner.hidden = false;
      stageBanner.textContent = `${cell.label || `State ${dragState.col + 1}`}: ${signG} ${unit}`;

      markDialogChanged(d);
      renderSpanChips();
      paintNow();
      renderOverlay();
    });

    const endDrag = (e: PointerEvent) => {
      if (!dragState || e.pointerId !== dragState.pointerId) return;
      const wasMoved = dragState.moved;
      const wasLevel = dragState.kind === 'level';
      try { svgOverlay.releasePointerCapture?.(e.pointerId); } catch { /* synthetic event */ }
      dragState = null;
      if (!spanMode) {
        stageBanner.hidden = true;
        stageBanner.textContent = '';
      }
      if (wasMoved) {
        heldOff();
        if (wasLevel) syncInspector();
        paintNow();
      }
      renderOverlay();
    };
    svgOverlay.addEventListener('pointerup', endDrag);
    svgOverlay.addEventListener('pointercancel', endDrag);

    // Tab / Shift+Tab inside stage cycles states along the active pathway
    svgOverlay.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab' || rows.length < 2) return;
      const dir = e.shiftKey ? -1 : 1;
      const next = activeCol + dir;
      if (next >= 0 && next < rows.length) {
        e.preventDefault();
        read();
        activeCol = next;
        lastName = { i: activeCol, j: lastJ };
        syncInspector();
        renderOverlay();
        svgOverlay.querySelector<HTMLElement>(`[data-hit-path="${lastJ}"][data-hit-col="${activeCol}"]`)?.focus();
      }
    });

    // Multi-line TSV / CSV paste support for bulk table and energy box
    const applyBulkPaste = (raw: string, startRow: number, startPath: number, fieldKind: 'label' | 'g'): boolean => {
      // (the line breaks at the end dropped by a loop, not an end-anchored pattern, which retries from each one of a long run)
      let norm = raw.replace(/\r\n?/g, '\n');
      let cut = norm.length;
      while (cut > 0 && norm[cut - 1] === '\n') cut--;
      norm = norm.slice(0, cut);
      if (!norm.includes('\n') && !norm.includes('\t')) return false;
      const all = norm.split('\n');
      if (all.every((l) => !l.trim() && !l.includes('\t'))) return false;
      // one value with stray line breaks around it (copied from a document) is a plain paste
      if (!norm.includes('\t') && all.filter((l) => l.trim()).length <= 1) return false;
      // (the empty lines before a value pasted in the last row don't take its place)
      while (startRow >= MOST_ROWS - 1 && all.length > 1 && !all[0].trim() && !all[0].includes('\t')) all.shift(); // bounded: each round takes a line
      const lines = all.slice(0, Math.max(1, MOST_ROWS - startRow));
      // (above it only the empty lines before the values may fit: nothing is put in, and what is there stays)
      if (all.length > lines.length && lines.every((l) => !l.trim() && !l.includes('\t'))) {
        const said = $<HTMLParagraphElement>('.energy-import-note');
        said.hidden = false;
        said.textContent = `Nothing was put in: the lines you pasted start with empty ones, and the table has up to ${MOST_ROWS} species.`;
        return true;
      }
      read();
      const grid = lines.map(splitPasteLine);
      while (rows.length < startRow + grid.length) {
        rows.push(paths.map(() => ({ label: '', g: '' })));
        xs.push('');
      }
      // (a number, or a cell with none: empty or a no-value mark, "-" or "n/a", as the diagram leaves out without a
      // note, so a row "12.5<tab>-<tab>3.1" pasted is three energies, not a name and two energies)
      const isNumber = (s: string) => energy(s) !== null && looksNumeric(numberText(s)?.text ?? s);
      const isNumericCell = (s: string) => s === '' || noValueMark(s) || isNumber(s);
      const allNumbers = (cols: string[]) => fieldKind === 'g' && cols.every(isNumericCell);
      // (names and energies in turn, as another line says they are: one whose names are left empty is no line of energies alone)
      const named = grid.some((cols) => cols.length > 1 && !allNumbers(cols) && cols.some((v, k) => k % 2 === 1 && v !== '' && isNumericCell(v)) && cols.every((v, k) => k % 2 === 0 || isNumericCell(v)));
      const numbersOnly = (cols: string[]) => allNumbers(cols) && !(named && cols.every((v, k) => k % 2 === 1 || v === ''));
      // (a new pathway for each column, or name and energy, up to the last that has an energy, an empty one between them
      // too: a pathway with none draws nothing, so a column of remarks, of "-" or of nothing beside the energies adds none)
      // (names with no energies in any line are pathways whose energies are still to be typed)
      const had = paths.length, given = grid.some((cols) => cols.length > 1 && cols.some((v, k) => (k % 2 === 1 || numbersOnly(cols)) && isNumber(v)));
      const energies = new Set<number>(), texts = new Set<number>();
      let wanted = paths.length, words = paths.length;
      for (const cols of grid) {
        if (cols.length === 1) continue;
        const alone = numbersOnly(cols);
        cols.forEach((v, k) => {
          const at = startPath + 1 + (alone ? k : Math.floor(k / 2));
          const text = v !== '' && !noValueMark(v);
          if ((alone || k % 2 === 1) && isNumber(v)) { energies.add(at - 1); wanted = Math.max(wanted, at); }
          else if (text && !given) wanted = Math.max(wanted, at);
          else if (text) { texts.add(at - 1); words = Math.max(words, at); }
        });
      }
      while (paths.length < Math.min(wanted, PATH_COLOURS.length)) { // bounded: by the colors
        const dashes: EnergyDash[] = ['dashed', 'dotted', 'solid'];
        paths.push({ name: '', color: PATH_COLOURS.find((c) => !paths.some((p) => p.color === c)) ?? '#000000', ...(paths.length ? { dash: dashes[(paths.length - 1) % dashes.length] } : {}) });
        for (const row of rows) row.push({ label: '', g: '' });
      }
      // (remarks beside the energies of one pathway are not written over the energies of the next)
      // (but "-" or "n.d." for the energy of every line says that it has none: those take the place of what was there)
      const marked = (p: number): boolean => grid.every((cols) => cols.length === 1 || noValueMark(cols[(p - startPath) * 2 + 1] ?? ''));
      const spared = new Set([...texts].filter((p) => p > startPath && p < had && !energies.has(p) && !marked(p) && grid.some((_, r) => rows[startRow + r][p].g.trim() !== '')));
      const note = $<HTMLParagraphElement>('.energy-import-note');
      if (wanted > paths.length) {
        note.hidden = false;
        note.textContent = `A diagram has up to ${PATH_COLOURS.length} pathways, so ${wanted - paths.length === 1 ? 'the last pathway' : `the last ${wanted - paths.length} pathways`} of what you pasted ${wanted - paths.length === 1 ? 'was' : 'were'} left out.`;
      } else if (words > wanted || spared.size) {
        note.hidden = false;
        note.textContent = 'Text with no energies beside it was left out of what you pasted: a pathway needs an energy.';
      } else if (all.length <= lines.length && /^(?:A diagram has up to|Text with no energies beside it|Only the first \d+ of the|Nothing was put in)/.test(note.textContent ?? '')) note.hidden = true;
      if (all.length > lines.length) {
        const cut = `Only the first ${lines.length} of the ${all.length} lines you pasted were put in: the table has up to ${MOST_ROWS} species.`;
        note.textContent = wanted > paths.length || words > wanted || spared.size ? `${cut} ${note.textContent}` : cut;
        note.hidden = false;
      }
      grid.forEach((cols, rOff) => {
        const rIdx = startRow + rOff;
        if (cols.length === 1) {
          const v = cols[0];
          if (fieldKind === 'g' || isNumber(v)) {
            rows[rIdx][startPath].g = v;
            delete rows[rIdx][startPath].eh;
            delete rows[rIdx][startPath].typed;
          } else {
            rows[rIdx][startPath].label = v;
            delete rows[rIdx][startPath].rich;
          }
        } else if (numbersOnly(cols)) {
          cols.forEach((v, cOff) => {
            const pIdx = startPath + cOff;
            if (pIdx < paths.length) {
              rows[rIdx][pIdx].g = v;
              delete rows[rIdx][pIdx].eh;
              delete rows[rIdx][pIdx].typed;
            }
          });
        } else {
          for (let pair = 0; pair * 2 < cols.length; pair++) {
            const pIdx = startPath + pair;
            const lbl = cols[pair * 2] ?? '';
            const gVal = cols[pair * 2 + 1];
            if (pIdx >= paths.length) break;
            if (spared.has(pIdx)) continue;
            rows[rIdx][pIdx].label = lbl;
            delete rows[rIdx][pIdx].rich;
            if (gVal !== undefined) {
              rows[rIdx][pIdx].g = gVal;
              delete rows[rIdx][pIdx].eh;
              delete rows[rIdx][pIdx].typed;
            }
          }
        }
      });
      markDialogChanged(d);
      // (the inspector leaves a focused box's text alone, so it shows the pasted value now: else
      // the next read, which laying out structures runs at once, takes the old text for an edit
      // and writes it back over the paste)
      clampSelection();
      selEnergyInput.value = rows[activeCol]?.[lastJ]?.g ?? '';
      selEnergyInput.dataset.synced = selEnergyInput.value;
      draw();
      void ensureFlat().then(redraw);
      redraw();
      return true;
    };

    table.addEventListener('paste', (e) => {
      // (after a refused copy of a drawing the text on the clipboard is older than the copy: the window says so instead)
      if (copyWasRefused()) return;
      const text = e.clipboardData?.getData('text/plain') ?? '';
      // (cells, as the other grids tell them: one cell with a line break after it is a plain paste)
      if (!isCellBlock(text)) return;
      const target = (e.target as Element | null)?.closest?.<HTMLElement>('[data-l], [data-g]');
      if (!target) return;
      const tr = target.closest('tr');
      if (!tr || tr.parentElement !== table.tBodies[0]) return;
      const rIdx = (tr as HTMLTableRowElement).sectionRowIndex;
      const pIdx = Number(target.dataset.l ?? target.dataset.g ?? 0) || 0;
      const kind = target.dataset.g !== undefined ? 'g' : 'label';
      if (applyBulkPaste(text, rIdx, pIdx, kind)) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, true);

    selEnergyInput.addEventListener('paste', (e) => {
      if (copyWasRefused()) return;
      const text = e.clipboardData?.getData('text/plain') ?? '';
      if (applyBulkPaste(text, activeCol, lastJ, 'g')) {
        e.preventDefault();
        e.stopPropagation();
      }
    });

    // Axis quantity change (G / H / E from QM files)
    const quantitySel = $<HTMLSelectElement>('select[name=quantity]');
    let quantityWas = quantitySel.value;
    quantitySel.addEventListener('change', () => {
      read();
      const kind = energyKind(quantitySel.value);
      const note = $<HTMLParagraphElement>('.energy-import-note');
      const cells = rows.flatMap((r) => paths.map((_, j) => r[j])).filter((c) => c?.ehs && c.eh !== undefined);
      const missing = new Set(cells.filter((c) => c.ehs![kind] === undefined).map((c) => c.label || '?'));
      if (missing.size) {
        const wanted = quantitySel.value;
        quantitySel.value = quantityWas;
        note.hidden = false;
        note.textContent = `${kind === 'G' ? 'No free energy' : kind === 'H' ? 'No enthalpy' : 'No electronic energy'} in the file for ${[...missing].join(', ')} (it needs a frequency job): the axis stays ${quantityWas} and the energies are unchanged, rather than show ${wanted} for some energies and not others.`;
        // (the input event before this one wrote the refused quantity into Max, Overall, Span and
        // the preview: they name the axis as it stays)
        renderSpanChips();
        renderOverlay();
        redraw();
        return;
      }
      for (const c of cells) c.eh = c.ehs![kind];
      // (the caption's level of theory says which energies these are: electronic ones only on a ΔE axis. One typed by hand is kept)
      const theory = $<HTMLInputElement>('input[name=theory]'), plainTheory = theory.value.endsWith(ELECTRONIC) ? theory.value.slice(0, -ELECTRONIC.length) : theory.value;
      if (cells.length && plainTheory && theory.value === autoTheory) {
        autoTheory = kind === 'E' ? plainTheory + ELECTRONIC : plainTheory;
        theory.value = autoTheory;
      }
      quantityWas = quantitySel.value;
      relative();
      draw();
      redraw();
    });

    d.append(form);
    document.body.append(d);
    const finish = (v: EnergyData | null) => { d.remove(); resolve(v); };
    form.querySelector('[data-act=cancel]')!.addEventListener('click', () => { d.close(); finish(null); });
    d.addEventListener('cancel', (e) => {
      if (spanMode) { e.preventDefault(); setSpanMode(false); return; }
      finish(null);
    });
    d.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && spanMode) {
        e.preventDefault();
        e.stopPropagation();
        setSpanMode(false);
        return;
      }
      if (e.key !== 'Escape') e.stopPropagation();
    });

    canvas.hidden = !preview;
    let timer: ReturnType<typeof setTimeout> | null = null;
    redraw = () => {
      if (!preview) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        // (the window closed meanwhile)
        if (!d.isConnected) return;
        const out = gather();
        if (out.paths.some((p) => p.points.some((q) => q.g !== null))) {
          try { preview(out, canvas); } catch { /* partial input */ }
          if (!dragState) renderOverlay();
        }
      }, 120);
    };

    form.addEventListener('input', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest?.('.energy-table')) {
        read();
        // (an energy typed over by hand, even with the text a change of unit wrote, is the one wanted: the
        // value that change worked from is not brought back by the next one)
        const gj = (t as HTMLInputElement).dataset?.g;
        if (gj !== undefined) {
          const tr = t.closest('tr');
          const i = tr ? [...(table.tBodies[0]?.rows ?? [])].indexOf(tr as HTMLTableRowElement) : -1;
          if (i >= 0) delete rows[i]?.[Number(gj)]?.typed;
        }
        syncPathBar();
        syncInspector();
        renderSpanChips();
        renderOverlay();
      } else if ((t as HTMLInputElement).name === 'digits') {
        read();
        renderSpanChips();
        renderOverlay();
      } else if (!dragState) {
        // (a species or pathway name typed in its own box says so on the form itself, and the
        // quantity is in the chips' text too: the span chips are written again from what is there)
        if (t === form) read();
        renderSpanChips();
        renderOverlay();
      }
      redraw();
    });

    let relayout: ReturnType<typeof setTimeout> | null = null;
    relayoutSoon = () => {
      if (!layout) return;
      if (relayout) clearTimeout(relayout);
      relayout = setTimeout(() => { relayout = null; if (d.isConnected) void ensureFlat().then(redraw); }, 300);
    };

    form.addEventListener('change', () => { renderOverlay(); redraw(); });
    form.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('button')) redraw(); });

    // Sync selection when user or test focuses/clicks inside Bulk Table
    const workedIn = (e: Event) => {
      const t = (e.target as Element | null)?.closest?.<HTMLElement>('[data-l], [data-g], [data-s], [data-p], [data-c], [data-d], [data-x]');
      if (!t || !table.contains(t)) return;
      finishTyped();
      const ds = t.dataset;
      const j = ds.l ?? ds.g ?? ds.s ?? ds.p ?? ds.c ?? ds.d;
      if (j !== undefined) lastJ = Number(j) || 0;
      const tr = t.closest('tr');
      if (tr && tr.parentElement === table.tBodies[0]) {
        activeCol = (tr as HTMLTableRowElement).sectionRowIndex;
        if (ds.l !== undefined) lastName = { i: activeCol, j: Number(ds.l) || 0 };
      }
      syncPathBar();
      syncInspector();
      renderOverlay();
    };
    for (const type of ['focusin', 'pointerdown', 'click']) table.addEventListener(type, workedIn);

    // ‡ Transition State button: toggles ‡ on the species the inspector shows (the one picked last,
    // by name, energy or the arrow keys; coordinators #796, from #855)
    ddaggerBtn.addEventListener('click', () => {
      read();
      const targetPos = { i: activeCol, j: lastJ };
      const i = Math.max(0, Math.min(targetPos.i, rows.length - 1));
      const j = Math.max(0, Math.min(targetPos.j, paths.length - 1));
      activeCol = i;
      lastJ = j;
      lastName = { i, j };

      const tblEl = table.tBodies[0]?.rows[i]?.querySelector<HTMLElement>(`[data-l="${j}"]`);
      const tblField = tblEl ? fields.get(tblEl) : undefined;
      const curParts = tblField ? tblField.parts().map((p) => ({ ...p })) : labelParts(rows[i]?.[j]?.label ?? '', rows[i]?.[j]?.rich);
      const plain = curParts.map((p) => p.text).join('');

      let nextParts: LabelPart[];
      // the same test the button's pressed state uses: a mark anywhere (TS‡ (syn)) is taken out, but not a ‡ inside a name (a‡b)
      if (isTsParts(curParts)) {
        nextParts = withoutTsMarks(curParts);
        // (a label that was only marks, "‡", keeps a name rather than going blank)
        if (!nextParts.some((p) => p.text.trim())) nextParts = [{ text: 'TS' }];
      } else if (!plain.trim()) {
        nextParts = [{ text: 'TS‡' }];
      } else {
        nextParts = [...curParts, { text: '‡' }];
      }

      const updated = labelFromParts(nextParts);
      if (rows[i]?.[j]) {
        rows[i][j].label = updated.label;
        if (updated.rich) rows[i][j].rich = updated.rich; else delete rows[i][j].rich;
      }
      syncingMirror = true;
      try {
        tblField?.setParts(nextParts);
        selNameField.setParts(nextParts);
      } finally {
        syncingMirror = false;
      }
      const isTs = isTsLabel(updated.label, updated.rich);
      ddaggerBtn.setAttribute('aria-pressed', String(isTs));
      ddaggerBtn.classList.toggle('active', isTs);
      renderSpanChips();
      renderOverlay();
      void ensureFlat().then(redraw);
      redraw();
    });

    const lastPath = () => lastJ;
    const relative = () => {
      const unit = $<HTMLSelectElement>('select[name=unit]').value;
      const k = HARTREE[unit] ?? HARTREE['kcal/mol'];
      const axis = energyKind($<HTMLSelectElement>('select[name=quantity]').value);
      paths.forEach((p, j) => {
        const kinds = [axis, ...(['G', 'H', 'E'] as const).filter((x) => x !== axis)];
        const known = kinds.find((x) => rows.some((r) => r[j]?.eh !== undefined && r[j]?.ehs?.[x] === r[j]?.eh)), kind = known ?? axis;
        // measured from the same species as when its files were read, wherever that one is now (deleted, moved):
        // the energies typed by hand were typed against it. The first one is it for files just read, and when
        // the species they were measured from has no energy of this kind
        const first = rows.map((r) => r[j]).find((c) => (c?.eh ?? c?.ehs?.[kind]) !== undefined);
        const from = p.zero && (known ? p.zero[known] : Object.values(p.zero)[0]);
        const ref = from ?? first?.eh ?? first?.ehs?.[kind];
        if (ref === undefined) return;
        if (from === undefined) p.zero = { ...(p.zero ?? first?.ehs), [kind]: ref };
        for (const r of rows) if (r[j]?.eh !== undefined) r[j].g = String(Math.round((r[j].eh! - ref) * k * 1000) / 1000);
      });
    };

    $<HTMLSelectElement>('select[name=unit]').addEventListener('change', () => {
      read();
      // a value typed with its own unit ("52 kJ/mol") is turned into the new unit, not blanked because it no longer reads
      // (worked out from the value as typed, not from the last conversion, so going through other units and back gives it exactly;
      // kept with its own cell, so two values that come out the same in the new unit each keep their own)
      const to = $<HTMLSelectElement>('select[name=unit]').value;
      for (const c of rows.flat()) {
        if (!c) continue;
        // (only while the cell still holds the text that change wrote: an energy changed since, by typing,
        // the inspector, a drag, a paste or a file's value, is converted from what it is now)
        const from = c.typed && c.typed.g === c.g ? c.typed.from : c.g;
        const v = convertTypedUnit(from, to) ?? (from !== c.g && numberText(from)?.unit === to ? from : null);
        if (v === null) { delete c.typed; continue; }
        c.g = v;
        delete c.eh;
        if (v !== from) c.typed = { from, g: v }; else delete c.typed;
      }
      relative();
      draw();
      const cells = rows.flat();
      // (the note is about plain numbers: one typed with its unit was converted above)
      unitNote(cells.some((c) => c && c.eh !== undefined) && cells.some((c) => c && c.eh === undefined && num(c.g) !== null && !numberText(c.g)?.unit));
      redraw();
    });

    const files = $<HTMLInputElement>('input[name=qm]');
    form.querySelector('[data-act=import]')!.addEventListener('click', () => files.click());
    files.addEventListener('change', async () => {
      const list = reactionOrder([...(files.files ?? [])]);
      files.value = '';
      if (!list.length) return;
      // (the pathway chosen when the files were picked: one clicked while they are read doesn't take them,
      // and one taken away before it while they are read is followed: see importsFor)
      const asked: { j: number | null } = { j: lastPath() };
      // (a new diagram's one pathway is filled afresh, decided when the files are picked: a pathway taken away
      // while they are read leaves one, but the table, its x positions and brackets, stays as it is)
      const oneAtPick = !editing && paths.length === 1;
      importsFor.add(asked);
      const parsed: QmResult[] = [], skipped: string[] = [], huge: string[] = [];
      const inOrder: (QmResult | null)[] = [];
      try {
        for (const f of list) {
          // (an output of hundreds of megabytes is more than a page holds as text)
          const r = f.size > MOST_OUTPUT ? null : readQmOutput(await f.text(), f.name);
          if (!r && f.size > MOST_OUTPUT) { huge.push(f.name); inOrder.push(null); continue; }
          const e = r && (r.free ?? r.scf);
          if (r && e !== null) parsed.push(r); else skipped.push(f.name);
          inOrder.push(r && e !== null ? r : null);
        }
      } finally {
        importsFor.delete(asked);
      }
      const note = $<HTMLParagraphElement>('.energy-import-note');
      note.hidden = false;
      unitNote(false);
      const pathAsked = asked.j;
      if (pathAsked === null) { note.textContent = 'Not added: the pathway these files were read for was taken out of the table while they were read.'; return; }
      const over = huge.length ? `${huge.join(', ')} ${huge.length > 1 ? 'are' : 'is'} over ${MOST_OUTPUT / 2 ** 20} MB, too large to read here.` : '';
      if (!parsed.length) { note.textContent = ['Nothing read:', skipped.length ? `${skipped.join(', ')} ${skipped.length > 1 ? 'are not' : 'is not'} Gaussian or ORCA output with an energy.` : '', over].filter(Boolean).join(' '); return; }
      read();
      const pick = pickEnergy(parsed);
      const got = parsed.filter((r) => r[pick.kind] !== null);
      const missingEnergy = parsed.filter((r) => r[pick.kind] === null).map((r) => r.name);
      const j = Math.min(pathAsked, paths.length - 1);
      const cellOf = (r: QmResult): Cell => ({
        label: speciesName(r), g: '', eh: pick.kind === 'free' ? r.free! : r.scf!,
        ehs: { ...(r.free !== null ? { G: r.free } : {}), ...(r.enthalpy !== null ? { H: r.enthalpy } : {}), ...(r.scf !== null ? { E: r.scf } : {}) },
        ...(r.atoms.length ? { geom: r.atoms.map((a) => ({ el: a.el, x: +a.x.toFixed(3), y: +a.y.toFixed(3), z: +a.z.toFixed(3) })), ...(r.charge !== undefined && r.multiplicity !== undefined ? { geomState: [r.charge, r.multiplicity] } : {}) } : {}),
        ...(r.theory ? { theory: r.theory } : {}),
      });
      const fresh = oneAtPick && paths.length === 1;
      // (as they were, to go back to when the files can't be put beside what is there)
      const before = rows.map((r) => r.map((c) => (c ? { ...c } : c)));
      if (fresh) { rows = got.map((r) => [cellOf(r)]); xs = []; brackets = []; barrierX = undefined; overallX = undefined; lastName = null; lastJ = 0; activeCol = 0; }
      else {
        const used = inOrder.map((r) => (r && r[pick.kind] !== null ? r : null));
        const cells = used.slice(0, used.map((r) => r !== null).lastIndexOf(true) + 1).map((r): Cell => (r ? cellOf(r) : { label: '', g: '' }));
        while (rows.length < cells.length) rows.push(paths.map(() => ({ label: '', g: '' })));
        rows.forEach((r, i) => { r[j] = cells[i] ?? { label: '', g: '' }; });
      }
      let kind: 'G' | 'H' | 'E' = pick.kind === 'free' ? 'G' : 'E', quantity = pick.quantity;
      if (!fresh) {
        const fromFiles = rows.flatMap((r) => r.filter((c) => c?.ehs && c.eh !== undefined));
        const all = (k: 'G' | 'H' | 'E') => fromFiles.every((c) => c.ehs![k] !== undefined);
        const now = $<HTMLSelectElement>('select[name=quantity]').value;
        const common = all('G') ? 'G' : all('E') ? 'E' : all('H') ? 'H' : null;
        if (all(energyKind(now))) { kind = energyKind(now); quantity = now; }
        else if (common) { kind = common; quantity = common === 'G' ? 'ΔG' : common === 'H' ? 'ΔH' : 'ΔE'; }
        else {
          // no one kind of energy that every file has: free energies on one pathway and electronic
          // energies on another can't go on one axis, so nothing is added
          rows = before;
          note.textContent = 'Not added: these files and the ones already in the diagram have no kind of energy in common (free energy, enthalpy or electronic energy), and different kinds can\'t be compared on one axis.';
          return;
        }
        for (const c of fromFiles) if (c.ehs![kind] !== undefined) c.eh = c.ehs![kind];
      }
      $<HTMLSelectElement>('select[name=quantity]').value = quantity;
      quantityWas = quantity;
      // (the pathway's energies are now these files', measured from the first of them)
      delete paths[j].zero;
      relative();
      draw();
      const missing = got.filter((r) => r.missing);
      // (of every energy now read from a file, on every pathway: not only this batch's, and not a pathway's
      // files that these replaced)
      const theories = new Set([...got.map((r) => r.theory), ...rows.flatMap((r) => r.map((c) => (c?.ehs && c.eh !== undefined ? c.theory : undefined)))].filter(Boolean));
      const theory = missing.some((r) => !r.theory) ? '' : theories.size > 1 ? (got.find((r) => r.theory)?.theory ?? '') : ([...theories][0] ?? '');
      const t = $<HTMLInputElement>('input[name=theory]');
      // (filled when empty, or when it still holds what an earlier import put there, so a pathway replaced by other
      // files doesn't keep the old level of theory in the caption; one typed by hand is kept. Files with
      // different levels of theory leave an earlier import's alone while energies in the diagram still use it,
      // and otherwise put the first new one there: the note below says they differ)
      const auto = theory ? theory + (kind === 'E' ? ' (electronic energies)' : '') : '';
      const ownWas = autoTheory !== null && t.value === autoTheory;
      // (an energy still in the diagram read with the caption's level of theory: a file of this import
      // whose level of theory couldn't be read doesn't take that caption away from another pathway)
      const stillUsed = ownWas && [...theories].some((x) => autoTheory === x || autoTheory === `${x} (electronic energies)`);
      if (!t.value.trim() && auto) { t.value = auto; autoTheory = auto; }
      else if (ownWas && (theories.size <= 1 || !stillUsed) && (auto || !stillUsed)) { t.value = auto; autoTheory = auto || null; }
      const st = $<HTMLSelectElement>('select[name=structures]');
      if (got.some((r) => r.atoms.length) && !st.value) st.value = '3d';
      if (got.some((r) => r.imaginary === 1 && r.atoms.length)) $<HTMLInputElement>('input[name=distances]').checked = true;
      // (the files without a free energy: an excited state's has none unless its own frequencies were
      // worked out; a file whose method's energy couldn't be read has none either, and is said below)
      const noFree = got.filter((r) => r.free === null && !r.missing);
      // (no such file but energies all the same: a file of another pathway has no free energy)
      const noFreqJob = noFree.length > 0 || !got.some((r) => r.free === null);
      const ts = got.filter((r) => r.imaginary === 1).length;
      const odd = got.filter((r) => (r.imaginary ?? 0) > 1).map((r) => r.name);
      note.textContent = [
        `Read ${got.length} file${got.length > 1 ? 's' : ''} (${[...new Set(got.map((r) => r.program))].join(', ')}): ${kind === 'G' ? 'free energies' : kind === 'H' ? 'enthalpies' : `electronic energies${!noFreqJob ? '' : ` (no frequency job${noFree.length && noFree.every(isExcitedEnergy) ? ' on the excited state' : ''} in every file${fresh ? '' : ' of every pathway'})`}`}, relative to ${got[0].name}.${got.every((r) => r.enthalpy !== null) ? ' Choose ΔH on the axis for the enthalpies.' : ''}`,
        ts ? `${ts} transition state${ts > 1 ? 's' : ''} (one imaginary frequency) marked ‡.` : '',
        odd.length ? `More than one imaginary frequency: ${odd.join(', ')}.` : '',
        theories.size > 1 ? `The files use different levels of theory (${[...theories].join('; ')}).` : '',
        got.some((r) => r.unfinished) ? `Did not finish normally: ${got.filter((r) => r.unfinished).map((r) => r.name).join(', ')}.` : '',
        missing.length ? `Could not read ${[...new Set(missing.map((r) => r.missing))].join(' or ')} energies for ${missing.map((r) => r.name).join(', ')}.${kind === 'E' ? ' The diagram uses the SCF energies for those files.' : ''}` : '',
        ...got.filter((r) => r.note).map((r) => `${r.name}: ${r.note}`),
        missingEnergy.length ? `No electronic energy in ${missingEnergy.join(', ')}.` : '',
        skipped.length ? `Not read: ${skipped.join(', ')}.` : '', over,
      ].filter(Boolean).join(' ');
      // (File geometries at 2-D: the new geometries are laid out before the preview shows them)
      void ensureFlat().then(redraw);
      redraw();
    });

    const layouts = new WeakMap<QmAtom[], Map<boolean, { run: Promise<void>; flat: NonNullable<Cell['flat']> | null }>>();
    const layoutOf = (c: Cell) => {
      const geom = c.geom!, ts = isTsLabel(c.label, c.rich);
      const own = layouts.get(geom) ?? new Map();
      layouts.set(geom, own);
      let e = own.get(ts);
      if (!e) {
        const made = { run: Promise.resolve(), flat: null as NonNullable<Cell['flat']> | null };
        made.run = flatFor(geom, c.label, layout!, c.rich).then((f) => { made.flat = f; if (!f) own.delete(ts); });
        own.set(ts, made);
        e = made;
      }
      return e;
    };
    const ensureFlat = async () => {
      if (!layout) return;
      const all2d = $<HTMLSelectElement>('select[name=structures]').value === '2d';
      const stale = (c: Cell) => !c.flat || (flatTs.has(c.flat) && flatTs.get(c.flat) !== isTsLabel(c.label, c.rich));
      const wanted = (c: Cell) => c.geom?.length && stale(c) && (c.view?.style ? c.view.style === '2d' : all2d);
      read();
      for (const c of rows.flat().filter(wanted)) await layoutOf(c).run;
      read();
      for (const c of rows.flat()) if (wanted(c)) { const ts = isTsLabel(c.label, c.rich); const f = layouts.get(c.geom!)?.get(ts)?.flat; if (f) { c.flat = f; flatTs.set(f, ts); } }
    };
    $<HTMLSelectElement>('select[name=structures]').addEventListener('change', () => { void ensureFlat().then(() => { syncInspector(); redraw(); }); });

    // Load initial data now that all DOM & callbacks are initialized
    if (editing) load(editing.paths, editing.quantity, editing.unit); else fillPreset();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => {
        paintNow();
        renderOverlay();
      });
      ro.observe(stageWrap);
    }

    /** The unreadable energies the last click of Insert warned about (a second click with the same ones draws without them). */
    let unreadWarned = '';
    // (written on meanwhile: OK is asked about anew)
    onWindowEdit(form, heldOff);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      // (a structure still being looked up goes in first; pressed again, the diagram is drawn without it)
      if (okWaits.holds()) {
        const n = $<HTMLParagraphElement>('.energy-import-note');
        n.hidden = false;
        n.setAttribute('role', 'status');
        n.textContent = waitingText(okName);
        return;
      }
      await ensureFlat();
      const out = gather();
      if (!out.paths.some((p) => p.points.some((q) => q.g !== null))) {
        const n = $<HTMLParagraphElement>('.energy-import-note');
        n.hidden = false;
        n.setAttribute('role', 'status');
        n.textContent = 'Type an energy for at least one species to draw the diagram.';
        selEnergyInput.focus();
        return;
      }
      // an energy typed that can't be read would be left out of the diagram: said once, and a second
      // click draws it without them (a warning, not a stop)
      // (a cell marked as having no value, "-", "—", "n/a" or "n.d.", as tables mark one, is left out as an empty one is, without a note)
      const unread = [...new Set(rows.flat().map((c) => (c?.g ?? '').trim()).filter((t) => t && !noValueMark(t) && energy(t) === null))];
      const key = unread.join('\n');
      if (unread.length && key !== unreadWarned) {
        unreadWarned = key;
        const n = $<HTMLParagraphElement>('.energy-import-note');
        n.hidden = false;
        n.setAttribute('role', 'status');
        const shown = unread.slice(0, 3).map((t) => `“${t.length > 20 ? `${t.slice(0, 20)}…` : t}”`).join(', ') + (unread.length > 3 ? ` and ${unread.length - 3} more` : '');
        n.textContent = `${unread.length === 1 ? 'An energy isn\'t a number' : 'Some energies aren\'t numbers'} (${shown}), so ${unread.length === 1 ? 'that species is' : 'those species are'} left out. Correct ${unread.length === 1 ? 'it' : 'them'}, or click ${editing ? 'Redraw' : 'Insert'} again to draw without ${unread.length === 1 ? 'it' : 'them'}.`;
        return;
      }
      const { style, values, digits, axis, yLabel, xLabel, barrier, overall, quantity, unit } = out;
      lastLook = { style, values, digits, axis, yLabel, xLabel, barrier, overall, quantity, unit };
      d.close();
      finish(out);
    });

    d.showModal();
    paintNow();
    renderOverlay();
  });
}

/** Where a species' file name puts it along a reaction (rc, ts1, int1, ts2, pc, p…), or null when the name doesn't say. */
function stepRank(name: string): number | null {
  const words = name.replace(/\.[a-z0-9]+$/i, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  for (let k = 0; k < words.length; k++) {
    const m = /^([a-z]+)(\d*)$/.exec(words[k]);
    if (!m) continue;
    const digits = m[2] || (/^\d+$/.test(words[k + 1] ?? '') ? words[k + 1] : '');
    const n = digits ? Number(digits) : 1;
    const role = m[1];
    if (/^(sm|r|re|reac|reactants?|start|starting|sub|substrates?)$/.test(role)) return -2;
    if (/^(rc|prc|prec|precomplex|rcomplex)$/.test(role)) return -1;
    if (/^(ts|tss)$/.test(role)) return 2 * n;
    if (/^(int|im|i|in|inter|intermediate)$/.test(role)) return 2 * n + 1;
    if (/^(pc|poc|postc|postcomplex|pcomplex)$/.test(role)) return 1000;
    if (/^(p|pr|prod|products?)$/.test(role)) return 1001;
  }
  return null;
}

/**
 * Files selected together, in the reaction's order when every name says where it goes (rc, ts,
 * pc; sm, ts1, int1, ts2, p), else by name (numbers in order: 2 before 10).
 */
export function reactionOrder<T extends { name: string }>(files: T[]): T[] {
  const byName = (a: T, b: T) => a.name.localeCompare(b.name, undefined, { numeric: true });
  const ranks = new Map(files.map((f) => [f, stepRank(f.name)]));
  if (files.some((f) => ranks.get(f) === null) || files.every((f) => /^\d/.test(f.name))) return [...files].sort(byName);
  return [...files].sort((a, b) => ranks.get(a)! - ranks.get(b)! || byName(a, b));
}
