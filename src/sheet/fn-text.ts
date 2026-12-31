// Text functions as Excel has them: LEFT, RIGHT, MID, FIND, SEARCH, SUBSTITUTE, REPLACE, TEXT,
// VALUE, CONCAT, TEXTJOIN and TEXTSPLIT.

import { pushAll } from '../io/min-max';
import { Arg, FnDef, MAX_ARRAY, array, flat, isBlock, numArg, omitted, optBool, optNumber, pastHeld, scalar, textArg, at } from './args';
import { wildcardFinder } from './fn-criteria';
import { formatValue } from './numfmt';
import { CellError, ERR, Value, isError, maxOf, toNumber, toText } from './values';

/** Excel's longest text in a cell. */
const MAX_TEXT = 32767;
const tooLong = (): CellError => ERR.value('The text is longer than a cell can hold');

/**
 * Every value of an array worked out from whole columns or rows (A:A&"x"), row by row, where the ones past the cells in
 * use have text too; null where they have none, and for any other argument. An error where they are more than a cell can hold.
 */
function pastText(a: Arg, /** The empty cells are wanted too: TEXTJOIN's separators go between them. */ blanks = false): Value[] | CellError | null {
  if (!isBlock(a) || !a.beyond || a.empties) return null;
  const firstError = () => a.block.flat().find((x): x is CellError => isError(x));
  let n = 0;
  for (const p of pastHeld(a)) {
    const v = at(a, p.i, p.j), t = toText(v);
    if (isError(t)) return firstError() ?? t;
    n += t.length * p.n;
  }
  if (!n) return null;
  if (n > MAX_TEXT) return firstError() ?? tooLong();
  const out: Value[] = [];
  if (blanks) {
    if (a.h * a.w > MAX_ARRAY) return tooLong();
    for (let i = 0; i < a.h; i++) for (let j = 0; j < a.w; j++) out.push(at(a, i, j));
    return out;
  }
  // (the rows past the ones in use are all alike, as are the columns, and most are empty: whole columns by whole rows are
  // far too many to go through. budget: what has text there fits in a cell)
  const rows = a.block.length, cols = maxOf(a.block.map((r) => r.length), 0);
  const line = (i: number): Value[] => {
    const row: Value[] = [];
    for (let j = 0; j < cols; j++) { const v = at(a, i, j); if (v !== null && v !== '') row.push(v); }
    const rest = a.w > cols ? at(a, i, cols) : null;
    if (rest !== null && rest !== '') for (let j = cols; j < a.w; j++) row.push(rest);
    return row;
  };
  for (let i = 0; i < rows; i++) pushAll(out, line(i));
  const past = a.h > rows ? line(rows) : [];
  if (past.length) for (let i = rows; i < a.h; i++) pushAll(out, past);
  return out;
}

const cut = (args: Arg[], from: 'left' | 'right'): Value => {
  const s = textArg(args, 0);
  if (isError(s)) return s;
  const n = optNumber(args, 1, 1);
  if (isError(n)) return n;
  if (n < 0) return ERR.value('The number of characters can\'t be negative');
  const k = Math.trunc(n);
  return from === 'left' ? s.slice(0, k) : k === 0 ? '' : s.slice(-k);
};

/** FIND (case matters, no wildcards) and SEARCH (case ignored, wildcards). */
const finder = (search: boolean): FnDef => ({
  min: 2, max: 3,
  fn: (args) => {
    const what = textArg(args, 0), within = textArg(args, 1);
    if (isError(what)) return what;
    if (isError(within)) return within;
    const st = optNumber(args, 2, 1);
    if (isError(st)) return st;
    const start = Math.trunc(st);
    if (start < 1 || start > within.length + (what === '' ? 1 : 0)) return ERR.value('The start is outside the text');
    if (what === '') return start;
    let i: number;
    if (search) {
      i = wildcardFinder(what).find(within, start - 1)?.index ?? -1;
    } else i = within.indexOf(what, start - 1);
    return i < 0 ? ERR.value(`"${what}" is not in the text`) : i + 1;
  },
});

/** Text as a number as VALUE reads it: numbers, percentages, thousands commas, a currency sign, (brackets) for negatives. */
function textValue(v: Value): Value {
  if (typeof v === 'number' || isError(v)) return v;
  if (v === null) return 0;
  if (typeof v === 'boolean') return ERR.value('VALUE needs text');
  let s = v.trim();
  let sign = 1;
  const br = /^\((.*)\)$/.exec(s);
  if (br) { s = br[1].trim(); sign = -1; }
  s = s.replace(/^([+-]?)\s*[$€£¥]\s*/, '$1');
  // (the brackets are the minus sign: none goes inside them)
  if (br && /^[-+−(]/.test(s)) return ERR.value(`"${v}" is not a number`);
  const time = /^(\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?\s*(AM|PM)?$/i.exec(s);
  if (time) {
    let h = Number(time[1]);
    // (with AM or PM the hours are 1 to 12, as TIMEVALUE reads them)
    if (time[4] && (h < 1 || h > 12)) return ERR.value(`"${v}" is not a time`);
    if (time[4]) h = (h % 12) + (time[4].toUpperCase() === 'PM' ? 12 : 0);
    return sign * (h * 3600 + Number(time[2]) * 60 + Number(time[3] ?? 0)) / 86400;
  }
  const x = toNumber(s);
  return isError(x) || s === '' ? ERR.value(`"${v}" is not a number`) : sign * x;
}

/** TEXTSPLIT's delimiters: one text or a block of them. */
function delimiters(a: Arg): string[] | null | CellError {
  if (a === '' || a === null) return null;
  const all = flat(a);
  // an error given as a delimiter is the answer, not text to split at
  const bad = all.find(isError);
  if (bad) return bad;
  const out = all.map((v) => (v === null ? '' : String(v))).filter((d) => d !== '');
  return out.length ? out : null;
}

function splitOn(s: string, delims: string[] | null, caseless: boolean): string[] {
  if (!delims) return [s];
  // (each delimiter once, and none longer than the text, which can't be in it: a block of many long
  // delimiters doesn't make a pattern of them all; review of #1078)
  delims = [...new Set(delims)].filter((d) => d.length <= s.length);
  if (!delims.length) return [s];
  const re = new RegExp(delims.sort((a, b) => b.length - a.length).map((d) => d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), caseless ? 'gi' : 'g');
  return s.split(re);
}

export const TEXT_FUNCTIONS: Record<string, FnDef> = {
  LEFT: { min: 1, max: 2, fn: (args) => cut(args, 'left') },
  RIGHT: { min: 1, max: 2, fn: (args) => cut(args, 'right') },
  MID: {
    min: 3, max: 3,
    fn: (args) => {
      const s = textArg(args, 0), st = numArg(args, 1), n = numArg(args, 2);
      if (isError(s)) return s;
      if (isError(st)) return st;
      if (isError(n)) return n;
      if (st < 1) return ERR.value('The start must be 1 or more');
      if (n < 0) return ERR.value('The number of characters can\'t be negative');
      const a = Math.trunc(st) - 1;
      return s.slice(a, a + Math.trunc(n));
    },
  },
  FIND: finder(false),
  SEARCH: finder(true),
  // SUBSTITUTE(text, old, new, [which one]): every match, or only the n-th
  SUBSTITUTE: {
    min: 3, max: 4,
    fn: (args) => {
      const s = textArg(args, 0), from = textArg(args, 1), to = textArg(args, 2);
      if (isError(s)) return s;
      if (isError(from)) return from;
      if (isError(to)) return to;
      if (from === '') return s;
      if (omitted(args, 3)) {
        // (the length told before the text is made: a few formulas on one another would make text of a gigabyte)
        const parts = s.split(from);
        return s.length + (parts.length - 1) * (to.length - from.length) > MAX_TEXT ? tooLong() : parts.join(to);
      }
      const k = numArg(args, 3);
      if (isError(k)) return k;
      if (k < 1) return ERR.value('Instance number must be 1 or greater');
      let i = -1;
      for (let n = 0; n < Math.trunc(k); n++) {
        i = s.indexOf(from, i + (n ? from.length : 1));
        if (i < 0) return s;
      }
      return s.length + to.length - from.length > MAX_TEXT ? tooLong() : s.slice(0, i) + to + s.slice(i + from.length);
    },
  },
  // REPLACE(text, start, how many, new text)
  REPLACE: {
    min: 4, max: 4,
    fn: (args) => {
      const s = textArg(args, 0), st = numArg(args, 1), n = numArg(args, 2), to = textArg(args, 3);
      if (isError(s)) return s;
      if (isError(st)) return st;
      if (isError(n)) return n;
      if (isError(to)) return to;
      if (st < 1) return ERR.value('The start must be 1 or more');
      if (n < 0) return ERR.value('The number of characters can\'t be negative');
      const a = Math.trunc(st) - 1;
      const out = s.slice(0, a) + to + s.slice(a + Math.trunc(n));
      return out.length > MAX_TEXT ? tooLong() : out;
    },
  },
  // TEXT(value, format): the value written in a number format, as a cell would show it
  TEXT: {
    min: 2, max: 2,
    fn: (args) => {
      let v = scalar(args[0]);
      const code = textArg(args, 1);
      if (isError(v)) return v;
      if (isError(code)) return code;
      if (v === null) v = 0;
      if (typeof v === 'string') { const n = toNumber(v); if (!isError(n) && v.trim() !== '') v = n; }
      const { text, align } = formatValue(v, code || 'General');
      // (a number too large for its percent format, whose #NUM! is in the middle as an error's is)
      return typeof v === 'number' && text === '#NUM!' && align === 'center' ? ERR.num() : text;
    },
  },
  VALUE: { min: 1, max: 1, fn: (args) => textValue(scalar(args[0])) },
  // HYPERLINK(where, [shown]): the cell shows its text and Ctrl+click follows it (see linkOfFormula)
  HYPERLINK: {
    min: 1, max: 2,
    fn: (args) => {
      const shown = args.length > 1 ? scalar(args[1]) : scalar(args[0]);
      return isError(shown) ? shown : shown === null ? toText(scalar(args[0])) : shown;
    },
  },
  CONCAT: {
    min: 1, max: 253,
    fn: (args) => {
      let s = '';
      for (const a of args) {
        const all = pastText(a);
        if (isError(all)) return all;
        for (const v of all ?? flat(a)) {
          // (once it is too long only an error can change the answer: millions of cells are not all joined)
          const t = s.length > MAX_TEXT ? (isError(v) ? v : '') : toText(v);
          if (isError(t)) return t;
          s += t;
        }
      }
      return s.length > MAX_TEXT ? ERR.value('The text is longer than a cell can hold') : s;
    },
  },
  // TEXTJOIN(between, skip empty, text1, …)
  TEXTJOIN: {
    min: 3, max: 252,
    fn: (args) => {
      const seps: string[] = [];
      for (const v of flat(args[0])) {
        const t = toText(v);
        if (isError(t)) return t;
        seps.push(t);
      }
      const skip = optBool(args, 1, true);
      if (isError(skip)) return skip;
      // with empty cells kept, a range's empty cells past the part in use count too (#382), unless
      // the separators are all empty, when they add nothing; so many that the separators alone are
      // too long for a cell is #VALUE! at once
      const every = !skip && seps.some((x) => x !== '');
      if (every) {
        const n = args.slice(2).reduce<number>((m, a) => m + (isBlock(a) ? a.h * a.w : 1), 0);
        const full = Math.floor((n - 1) / seps.length) * seps.filter((x) => x !== '').length;
        if (full > MAX_TEXT) return ERR.value('The text is longer than a cell can hold');
      }
      // (joined as read, never as a list of every cell: a range's empty cells past the part in use,
      // a million of them in a whole column, are only their separators, added a round at a time)
      let s = '', count = 0;
      const L = seps.length;
      // (where each separator starts in one round of them, so any run of them is a slice: O(1) a run;
      // the round itself is joined only when a run is needed and only when it fits in a cell, so
      // separators that are together longer than a cell holds, and never used, cost nothing more;
      // outside review of #1078)
      const offs = [0];
      for (const x of seps) offs.push(offs[offs.length - 1] + x.length);
      const total = offs[L];
      const TOO_LONG = () => 'x'.repeat(MAX_TEXT + 1);
      let round: string | null = null;
      /** The separators `a` to `b` - 1 of one round, or a text too long for a cell when they are. */
      const part = (a: number, b: number): string => {
        if (offs[b] - offs[a] > MAX_TEXT) return TOO_LONG();
        if (total <= MAX_TEXT) return (round ??= seps.join('')).slice(offs[a], offs[b]);
        return seps.slice(a, b).join('');
      };
      /** The separators from the one at `from` (0 to L - 1), `k` of them, going round. */
      const run = (from: number, k: number): string => {
        const first = Math.min(k, L - from);
        const out = part(from, from + first);
        k -= first;
        const whole = Math.floor(k / L);
        if (whole && total) { if (total * whole + out.length > MAX_TEXT) return TOO_LONG(); return out + part(0, L).repeat(whole) + part(0, k - whole * L); }
        return out + part(0, k - whole * L);
      };
      const add = (t: string) => { if (count) s += seps[(count - 1) % L] ?? ''; s += t; count++; };
      // k empty cells: their separators only
      const empties = (k: number) => {
        if (k <= 0) return;
        if (!count) { count = 1; k--; }
        if (k > 0) { s += run((count - 1) % L, k); count += k; }
      };
      for (const a of args.slice(2)) {
        const all = pastText(a, every);
        if (isError(all)) return all;
        if (every && !all && isBlock(a)) {
          for (let i = 0; i < Math.min(a.h, a.block.length); i++) {
            const row = a.block[i];
            for (let j = 0; j < Math.min(a.w, row.length); j++) {
              const t = toText(row[j] ?? null);
              if (isError(t)) return t;
              add(t);
              if (s.length > MAX_TEXT) return ERR.value('The text is longer than a cell can hold');
            }
            empties(a.w - Math.min(a.w, row.length));
            if (s.length > MAX_TEXT) return ERR.value('The text is longer than a cell can hold');
          }
          empties((a.h - Math.min(a.h, a.block.length)) * a.w);
        } else for (const v of all ?? flat(a)) {
          const t = toText(v);
          if (isError(t)) return t;
          if (skip && t === '') continue;
          add(t);
          if (s.length > MAX_TEXT) return ERR.value('The text is longer than a cell can hold');
        }
        if (s.length > MAX_TEXT) return ERR.value('The text is longer than a cell can hold');
      }
      return s.length > MAX_TEXT ? ERR.value('The text is longer than a cell can hold') : s;
    },
  },
  // TEXTSPLIT(text, column delimiter, [row delimiter], [skip empty], [ignore case], [pad with])
  TEXTSPLIT: {
    min: 2, max: 6,
    fn: (args) => {
      const s = textArg(args, 0);
      if (isError(s)) return s;
      const colD = delimiters(args[1]), rowD = args.length > 2 ? delimiters(args[2]) : null;
      if (isError(colD)) return colD;
      if (isError(rowD)) return rowD;
      if (!colD && !rowD) return ERR.value('TEXTSPLIT needs a column or row delimiter');
      const skip = optBool(args, 3, false);
      if (isError(skip)) return skip;
      const mode = optNumber(args, 4, 0);
      if (isError(mode)) return mode;
      const pad: Value = omitted(args, 5) ? ERR.na('Nothing here to fill the row') : scalar(args[5]);
      const caseless = Math.trunc(mode) === 1;
      let rows = splitOn(s, rowD, caseless).map((r) => splitOn(r, colD, caseless));
      if (skip) rows = rows.map((r) => r.filter((x) => x !== '')).filter((r) => r.length);
      if (!rows.length) return ERR.value('Nothing is left after splitting');
      const w = maxOf(rows.map((r) => r.length), 1);
      if (rows.length * w > MAX_ARRAY) return ERR.num('The answer would be too large');
      return array(rows.map((r) => [...r, ...new Array<Value>(w - r.length).fill(pad)]));
    },
  },
};
