// Which of a table's columns and rows became which when someone saved it, told once, by the one who
// changed it (record.ts). A value belongs to its heading and to the compound its row is about, not
// to a place: whoever pastes a table sorted moves both. Nothing in a table says which of its cells
// tell what a row is about, so a column or row is one there was only when that is certain, by what
// it says to the letter; else it is a new one, and the old one is taken out. What someone else typed
// there meanwhile then waits, and is not given to another one.

import { parsePyJson } from '../pyjson';
import { BLANK, isObj, NONE } from './registers';

type Cells = readonly (readonly string[])[];

const none = (t: string | undefined): boolean => t === undefined || t === BLANK || t === NONE || t === '-';
export const isEmptyCell: (t: string | undefined) => boolean = none;
/** What a cell says ('': nothing): its words as they are, whatever they look like; else all there is of it. */
function saysOf(t: string | undefined): string {
  if (t === undefined || none(t)) return '';
  const x = (parsePyJson(t) as unknown[])[0], s = isObj(x) && 'text' in x ? x.text : x;
  return typeof s === 'string' || typeof s === 'number' ? String(s).trim().toLowerCase().replace(/\s+/g, ' ') : t;
}
/** What a table's cells say; in its first `heads` rows, a cell that is joined to the one before says the same. */
function textsOf(cells: Cells, heads: number): string[][] {
  return cells.map((r, i) => {
    const out: string[] = [];
    let joined = 0;
    for (const t of r) {
      if (i < heads && t === NONE && joined > 0) { joined--; out.push(out[out.length - 1]); continue; }
      out.push(saysOf(t));
      const x = i < heads && t.includes('colspan') ? (parsePyJson(t) as unknown[])[0] : null;
      joined = isObj(x) ? Number(x.colspan ?? 1) - 1 : 0;
    }
    return out;
  });
}
const wordsIn = (t: string): string[] => t.match(/[\p{L}\p{N}]+/gu) ?? [];
/** Whether one heading is the other with something added, taken out or cut short. */
function isLonger(a: string, b: string): boolean {
  const [x, y] = [wordsIn(a), wordsIn(b)].sort((p, q) => p.length - q.length || p.join('').length - q.join('').length);
  return x.length > 0 && x.every((w) => y.some((v) => v === w || (Math.min(v.length, w.length) >= 3 && (v.startsWith(w) || w.startsWith(v)))));
}
/** Whether a column says what it says in words: most of it (a yield of "trace" among numbers is no name). */
const isInWords = (rows: readonly string[][], c: number): boolean => { const l = rows.map((r) => r[c]).filter((t) => t); return 2 * l.filter((t) => /\p{L}/u.test(t)).length > l.length; };

/** Which columns say what a row is (none: nothing does): the fewest that together tell every row apart, before and now, by words before numbers and the first ones before the later. (A row that is there twice, all the same, is one with its copy.) */
function namesOf(olds: readonly string[][], news: readonly string[][], columns: readonly number[], inWords: readonly boolean[], distinct: readonly number[]): number[] {
  const worded = columns.filter((c) => inWords[c]), rest = columns.filter((c) => !inWords[c]);
  const apart = (l: readonly string[][], cs: readonly number[]): number => { const all = [...new Map(l.filter((r) => columns.some((c) => r[c])).map((r) => [JSON.stringify(columns.map((c) => r[c])), r])).values()]; return all.length ? new Set(all.map((r) => JSON.stringify(cs.map((c) => r[c])))).size / all.length : 1; };
  let best: number[] = [], most = 0;
  // (only the first ones: a table of many columns has what it is about on the left)
  const tryAll = (from: readonly number[], size: number, isFit: (cs: readonly number[]) => boolean): boolean => {
    const go = (at: number, cs: number[]): boolean => {
      if (cs.length === size) {
        if (!isFit(cs)) return false;
        const x = Math.min(apart(olds, cs), apart(news, cs));
        if (x > most) { most = x; best = cs; }
        return x === 1;
      }
      for (let k = at; k < from.length; k++) if (go(k + 1, [...cs, from[k]])) return true;
      return false;
    };
    return go(0, []);
  };
  const some = worded.filter((c) => distinct[c] > 1 || olds.length === 1).slice(0, 8), all = [...some, ...rest.slice(0, 6)].sort((a, b) => a - b);
  for (let k = 1; k <= 3; k++) if (tryAll(some, k, () => true)) return best;
  for (let k = some.length ? 2 : 1; k <= 3; k++) if (tryAll(all, k, (cs) => cs.some((c) => !inWords[c]) && (!some.length || cs.some((c) => inWords[c])))) return best;
  return best.length ? best : worded.slice(0, 1);
}

/** Which columns say what each of a table's rows is, by the rows as they are. */
export function namesIn(cells: Cells, heads: number): number[] {
  const texts = textsOf(cells, heads).slice(heads), n = cells[0]?.length ?? 0, at = Array.from({ length: n }, (_, c) => c);
  const distinct = at.map((c) => new Set(texts.map((r) => r[c]).filter((t) => t)).size), inWords = at.map((c) => isInWords(texts, c));
  return namesOf(texts, texts, at.filter((c) => distinct[c] > 0), inWords, distinct);
}
/** Whether two cells say the same, however it is written. */
export const saySame = (a: string | null, b: string | null): boolean => saysOf(a ?? undefined) === saysOf(b ?? undefined);
export const saySameAll = (a: readonly (string | null)[], b: readonly (string | null)[]): boolean => { const [x, y] = [a, b].map((l) => JSON.stringify(l.map((t) => saysOf(t ?? undefined)).sort())); return x === y; };
/** Whether a heading now says another thing than it did, and not only more of the same. */
export const isOtherHeading = (was: string | null, is: string | null): boolean => { const [a, b] = [saysOf(was ?? undefined), saysOf(is ?? undefined)]; return a !== '' && a !== b && !isLonger(a, b); };

/** How a cell looks, not what it says; and how it is joined to others, which is asked by itself. */
const LOOKS: ReadonlySet<string> = new Set(['chemweave_format', 'align', 'image_width', 'rowspan', 'colspan']);
/** What a cell says, to the letter, however it looks ('': nothing). Spaces around it and how many there are in a row count for nothing. */
function exactly(t: string | undefined): string {
  if (t === undefined || none(t)) return '';
  const x = (parsePyJson(t) as unknown[])[0], of = (v: unknown): unknown => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().replace(/\s+/g, ' ') : v);
  // (a number with more digits than can be told apart: as it is written)
  const isLong = (v: unknown): boolean => typeof v === 'number' && Math.abs(v) > Number.MAX_SAFE_INTEGER;
  if (isLong(x) || (isObj(x) && Object.values(x).some(isLong))) return t;
  const said = (isObj(x) ? Object.keys(x).filter((k) => !LOOKS.has(k)).map((k) => [k, of(x[k])] as const) : [['text', of(x)] as const]).filter(([, v]) => v !== '' && v !== null && v !== undefined);
  return said.length ? JSON.stringify(said.sort(([a], [b]) => (a < b ? -1 : 1))) : '';
}
/** Which cells of a row are covered by the one before them, joined over them. */
function coveredIn(row: readonly string[]): boolean[] {
  let joined = 0;
  return row.map((t) => {
    if (t === NONE && joined > 0) { joined--; return true; }
    const x = t.includes('colspan') ? (parsePyJson(t) as unknown[])[0] : null;
    joined = isObj(x) ? Math.max(0, (Number(x.colspan ?? 1) || 1) - 1) : 0;
    return false;
  });
}
/** Where each of these is, all of them. */
function allPlaces(l: readonly (string | null)[]): Map<string, number[]> { const m = new Map<string, number[]>(); l.forEach((t, i) => { if (t === null) return; const x = m.get(t); if (x) x.push(i); else m.set(t, [i]); }); return m; }

/** A column that only counts the rows, by its heading and what is in it: it says nothing about what is in one. (A compound's number, or a run's, is what it is called.) */
const isCounter = (heading: string, l: readonly string[]): boolean => /^(entry|row)\W*$/i.test(heading) && l.some((t) => t) && [l.map((t, i) => [t, i] as const), l.filter((t) => t).map((t, i) => [t, i] as const)].some((x) => x.every(([t, i]) => !t || (/^\d{1,6}\W?$/.test(t) && parseInt(t, 10) === i + 1)));
/** Which columns only count the rows (`at` as for readOf). */
const countsIn = (cells: Cells, heads: number, at: readonly number[]): boolean[] => at.map((j) => j >= 0 && heads > 0 && isCounter(saysOf(cells[heads - 1]?.[j]), cells.slice(heads).map((r) => saysOf(r[j]))));

/** A cell above that a blank one is read as: a name written once, over the rows it is of. `isName`: it can be what the row is about. */
interface Source { row: number; col: number; isName: boolean }
/** What a table's rows say, by its columns in some order. */
interface Read {
  /** Each cell by itself. */
  own: string[][];
  /** Each as it is read: a blank one as the one above it, where that can be meant. */
  read: string[][];
  sources: Source[][];
  /** For each row, the one above it that says one thing only: it can be a heading over the rows under it (-1: none). */
  over: number[];
  /** Where a row says one thing only (-1: it says more, or nothing). */
  sole: number[];
}
/**
 * How a table's rows read, by the columns `at` (-1: one that isn't there). A blank cell can be meant
 * as the one above it, except where the row says in words what it is about, to its left, and what
 * is above it is a number, with nothing more to its right: a yield that isn't there yet.
 */
function readOf(cells: Cells, heads: number, at: readonly number[], inWords: readonly boolean[], isCount = countsIn(cells, heads, at)): Read {
  const own = cells.map((r) => { const x = r.map(exactly); return at.map((j) => (j < 0 ? '' : x[j])); }), out: Read = { own, read: [], sources: [], over: [], sole: [] };
  const last = at.map(() => -1);
  let over = -1;
  own.forEach((r, i) => {
    const covered = coveredIn(cells[i]), isBody = i >= heads, sources: Source[] = [], said = r.flatMap((t, c) => (t && !isCount[c] ? [c] : []));
    if (i === heads) last.fill(-1);
    const firstWord = r.findIndex((t, c) => t !== '' && isWorded(cells[i][at[c]])), lastSaid = said.at(-1) ?? -1;
    out.read.push(r.map((t, c) => {
      if (t) { last[c] = i; return t; }
      const isJoined = at[c] >= 0 && cells[i][at[c]] === NONE;
      if (!isBody || isCount[c] || last[c] < 0 || (isJoined && covered[at[c]])) return '';
      const isLeft = firstWord < 0 || c < firstWord;
      if (!isJoined && !isLeft && !inWords[c] && c > lastSaid) return '';
      sources.push({ row: last[c], col: c, isName: isJoined || isLeft || inWords[c] });
      return own[last[c]][c];
    }));
    out.sources.push(sources);
    out.over.push(isBody ? over : -1);
    out.sole.push(isBody && said.length === 1 ? said[0] : -1);
    if (isBody && said.length === 1) over = i;
  });
  return out;
}
/** What a result can be instead of a number, and a number with its unit: no name. */
const RESULT = /^(traces?|quant(\.|itative)?|n\.? ?[adr]\.?|n\/[ad]|none|no reaction|not (determined|detected|isolated)|[<>~≤≥±]? ?\d[\d.,]*( \p{L}{1,3}| ?°[cf]| ?%| (mol|wt) ?%| equiv\.?)( ?%)?)$/iu;
/** Whether a cell can be a name: it is a picture, or in words. */
function isWorded(t: string | undefined): boolean {
  if (!exactly(t)) return false;
  const x = (parsePyJson(t!) as unknown[])[0];
  if (isObj(x) && Object.keys(x).some((k) => k !== 'text' && !LOOKS.has(k) && x[k] !== '' && x[k] !== null)) return true;
  const said = saysOf(t);
  return /\p{L}/u.test(said) && !RESULT.test(said);
}
/** What a column of names can be called, also where they are numbers. */
const NAMES = /\b(compounds?|cpds?|names?|numbers?|no|substrates?|products?|reagents?|catalysts?|ligands?|bases?|acids?|solvents?|additives?|samples?|runs?|materials?|alcohols?|amines?|ketones?|aldehydes?|esters?|methods?)\b/i;
/** Which columns have names in them, one at least, or can have (any, in a table without headings). */
const wordedIn = (cells: Cells, heads: number, at: readonly number[]): boolean[] => at.map((j) => j >= 0 && (!heads || cells.slice(0, heads).some((r) => NAMES.test(saysOf(r[j]))) || cells.slice(heads).some((r) => isWorded(r[j]))));

/**
 * The rows that can be headings over each row. Of several that say one thing only, one after another, those are the first and the
 * last, and in between only those that are surely headings (none else: that would be a list of names): one joined over the whole
 * row, or a label of a kind there are several of, or one with fuller rows under it ("Method B" and "Method A"). Over such a row itself: the first of those it is among, and
 * the last row above with fuller ones under it, unless it has some too. None where all rows say one thing only.
 */
function headingsOver(a: Read, heads: number, cells: Cells): number[][] {
  const out: number[][] = a.sole.map(() => []), body = a.own.flatMap((r, i) => (i >= heads && r.some((t) => t) ? [i] : [])), isSole = (k: number): boolean => k >= 0 && k < body.length && a.sole[body[k]] >= 0;
  if (body.every((_, k) => isSole(k))) return out;
  // (the word of a label, "Method" of "Method B": one letter, number or Roman number after it, not a second word, as names have that start alike)
  const wordOf = (i: number, c = a.sole[i]): string => /^(\p{L}{2,40})[\s.:-]{1,4}(?:\p{L}|\d{1,3}|[ivx]{2,5})(?![\p{L}\d])/u.exec(saysOf(cells[i][c]))?.[1] ?? '';
  // (labels of a kind that fuller rows have too, or that stand one after another, are names, as "Compound 4")
  const labels = body.map((i, k) => (isSole(k) ? wordOf(i) : '')), names = new Set(body.flatMap((i, k) => (isSole(k) ? (labels[k] && labels[k] === labels[k + 1] ? [labels[k]] : []) : cells[i].map((_t, c) => wordOf(i, c)))));
  // (one over fuller rows, or several of the kind)
  const words = new Set(labels.filter((w, k) => w && !names.has(w) && ((!isSole(k - 1) && k + 1 < body.length && !isSole(k + 1)) || labels.indexOf(w) !== labels.lastIndexOf(w))));
  const isSure = (i: number): boolean => words.has(wordOf(i)) || (cells[i].length > 1 && coveredIn(cells[i]).filter((x) => x).length === cells[i].length - 1);
  let first = -1, heading = -1, from = -1, end = -1, sure: number[] = [], within: number[] = [];
  body.forEach((i, k) => {
    if (!isSole(k)) { if (heading >= 0) out[i] = [...new Set([from, ...within, heading])]; return; }
    if (!isSole(k - 1)) { first = i; sure = []; for (end = k; isSole(end + 1);) end++; }
    // (the nearest one: those before it are over other rows)
    const near = sure.slice(-1);
    out[i] = [...new Set([...(first === i ? [] : [first]), ...near, ...(end + 1 < body.length || heading < 0 ? [] : [heading])])];
    if (k === end && end + 1 < body.length) { heading = i; from = first; within = near; }
    if (isSure(i)) sure.push(i);
  });
  return out;
}

/** What the rows of a table are known by: for one, what it is about besides what it says itself in the columns `isThere` (cells as texts, for the reader), and the rows and columns that say so. */
export function knownBy(cells: Cells, heads: number, isThere: (c: number) => boolean): (i: number) => { about: string[]; rows: number[]; cols: number[] } {
  const n = cells[0]?.length ?? 0, all = Array.from({ length: n }, (_, c) => c), a = readOf(cells, heads, all, wordedIn(cells, heads, all));
  const under = headingsOver(a, heads, cells);
  return (i) => {
    const above = a.sources[i].filter((x) => x.isName), said = all.filter((c) => a.own[i][c] && !isThere(c)), over = a.over[i], isUnder = over >= 0 && a.sole[i] < 0;
    return {
      about: [...(!isUnder ? [] : [cells[over][a.sole[over]]]), ...above.map((x) => cells[x.row][x.col]), ...said.map((c) => cells[i][c])],
      rows: [...new Set([...under[i], ...above.map((x) => x.row)])],
      cols: [...new Set([...said, ...above.map((x) => x.col).filter((c) => !isThere(c)), ...under[i].map((r) => a.sole[r]).filter((c) => !isThere(c))])],
    };
  };
}

/**
 * Where a new row goes, right after the row `i` there was (-1: at the top), when rows that came
 * there are taken out: they may stay, for what someone typed in them, and are not to be read under
 * another name then. So one that says what they are read by comes after them. The row it comes
 * after. `isOut`: what is taken out; `cols`: which column each one now was.
 */
export function placeAfter(from: Cells, to: Cells, cols: readonly (number | null)[], heads: readonly [number, number], isOut: (i: number) => boolean): (i: number, j: number) => number {
  const n = from[0]?.length ?? 0, all = Array.from({ length: n }, (_, c) => c), nowAt = all.map(() => -1);
  cols.forEach((c, j) => { if (c !== null) nowAt[c] = j; });
  const a = readOf(from, heads[0], all, wordedIn(from, heads[0], all)), b = readOf(to, heads[1], nowAt, wordedIn(to, heads[1], nowAt));
  return (i, j) => {
    let at = i;
    for (let k = i + 1; k < from.length && isOut(k); k++) {
      const isUnder = a.over[k] >= 0;
      if (!isUnder && !a.sources[k].length) break;
      if (a.sources[k].some((x) => b.own[j][x.col] !== '') || (isUnder && b.sole[j] >= 0)) at = k;
    }
    return at;
  };
}

/** A table's headings, one for each column: all its heading rows', one under the other, those that are joined over it too. */
function headingsOf(cells: Cells, heads: number, n: number): string[] {
  const rows: string[][] = [];
  cells.slice(0, heads).forEach((r, i) => { const covered = coveredIn(r), row: string[] = []; r.forEach((t, c) => row.push(covered[c] ? row[c - 1] : t === NONE && i ? rows[i - 1][c] : exactly(t))); rows.push(row); });
  return Array.from({ length: n }, (_, c) => { const x = rows.map((r) => r[c]); return x.some((t) => t) ? JSON.stringify(x) : ''; });
}

/**
 * Which of the `n` columns there were each of the `m` there are now is (null: a new one): the one
 * of its heading to the letter, wherever it was put, where only one has it, before and now. One
 * without a heading, or with the same as another, is known only by its place among the very same
 * headings, and only where a row that is as it was shows that it is not one of the others there.
 * `heads`: how many heading rows there were and are.
 */
export function columnsOf(from: Cells, to: Cells, n: number, m: number, heads: readonly [number, number]): (number | null)[] {
  const out = new Array<number | null>(m).fill(null), was = headingsOf(from, heads[0], n), is = headingsOf(to, heads[1], m), wasAt = allPlaces(was), isAt = allPlaces(is);
  is.forEach((t, j) => { if (t && isAt.get(t)!.length === 1 && wasAt.get(t)?.length === 1) out[j] = wasAt.get(t)![0]; });
  if (n !== m) return out;
  const a = from.slice(heads[0]).map((r) => r.map(exactly)), b = to.slice(heads[1]).map((r) => r.map(exactly));
  // one heading was changed, and nothing else: the cells under it are the ones they were
  const other = was.flatMap((t, i) => (t !== is[i] ? [i] : []));
  if (other.length > 1) return out;
  if (other.length) {
    const [c] = other;
    if (!is[c] || wasAt.get(was[c])!.length > 1 || isAt.get(is[c])!.length > 1 || heads[0] !== heads[1] || a.length !== b.length) return out;
    if (was[c]) return a.some((r) => r[c]) && JSON.stringify(a) === JSON.stringify(b) ? out.map((_, j) => j) : out;
    // (or it had none, and its cells were at most filled in. An empty column under another heading can be another one)
    if (!a.every((r, i) => !r[c] || r[c] === b[i][c])) return out;
    out[c] = c;
  }
  // (rows that are there as they were, or only filled in where they were)
  const rowsNow = new Set(b.map((r) => JSON.stringify(r))), kept = a.filter((r, k) => rowsNow.has(JSON.stringify(r)) || r.every((t, c) => !t || t === b[k]?.[c]));
  for (const group of wasAt.values()) {
    if (group.every((c) => out[c] !== null)) continue;
    // (not two that say the same with the cells of these columns the other way round: either could be the other)
    const mixed = allPlaces(kept.map((r) => { const x = [...r], l = group.map((c) => r[c]).sort(); group.forEach((c, k) => { x[c] = l[k]; }); return JSON.stringify(x); }));
    const sure = [...mixed.values()].filter((l) => new Set(l.map((k) => JSON.stringify(kept[k]))).size === 1).map((l) => kept[l[0]]);
    // (where two said the same to the letter, which is which is all one)
    const alike = new Map<string, Set<string>>(), of = (l: readonly string[][], c: number): string => JSON.stringify(l.map((r) => r[c]));
    for (const c of group) { const k = of(sure, c), x = alike.get(k); if (x) x.add(of(a, c)); else alike.set(k, new Set([of(a, c)])); }
    for (const c of group) if (out[c] === null && alike.get(of(sure, c))!.size === 1) out[c] = c;
  }
  return out;
}


/**
 * Which of a table's rows each one is now (null: a new one), wherever it was put. `cols`: which
 * column each one now was. A row is the one there was only when all it said is as it was, to the
 * letter, also as it is read (a name written once, above the rows it is of, or joined over them)
 * and under the row that is a heading over it. Only blanks may have been filled in, and a column
 * that counts the rows counts for nothing, where the row says in words what it is about. What it
 * said in a column that is no longer there can't be compared: then it is the same one only if
 * nothing else in the table was changed. Any other is a new row and the one there was is taken out.
 */
export function rowsOf(from: Cells, to: Cells, cols: readonly (number | null)[], heads: readonly [number, number]): (number | null)[] {
  const out = new Array<number | null>(to.length).fill(null), at = new Array<number>(from.length).fill(-1);
  const pair = (i: number, j: number): void => { out[j] = i; at[i] = j; }, part = (i: number): void => { if (at[i] >= 0) out[at[i]] = null; at[i] = -1; };
  const n = from[0]?.length ?? 0, all = Array.from({ length: n }, (_, c) => c), nowAt = all.map(() => -1), more: number[] = [];
  cols.forEach((c, j) => { if (c === null) more.push(j); else nowAt[c] = j; });
  if (heads[0] === heads[1]) for (let i = 0; i < Math.min(heads[0], from.length, to.length); i++) pair(i, i);
  const body = [...from.keys()].slice(heads[0]), bodyNow = [...to.keys()].slice(heads[1]);
  const counts = [countsIn(from, heads[0], all), countsIn(to, heads[1], nowAt)], isCount = all.map((c) => counts[0][c] && counts[1][c]);
  const [w1, w2] = [wordedIn(from, heads[0], all), wordedIn(to, heads[1], nowAt)], inWords = all.map((c) => w1[c] || w2[c]);
  const a = readOf(from, heads[0], all, inWords, isCount), b = readOf(to, heads[1], nowAt, inWords, isCount);
  const there = all.filter((c) => nowAt[c] >= 0), lost = all.filter((c) => nowAt[c] < 0), isNew = (j: number): boolean => more.some((c) => exactly(to[j][c]) !== '');
  // one or more columns taken out, and nothing else done
  if (body.length === bodyNow.length && body.every((i, k) => there.every((c) => a.own[i][c] === b.own[bodyNow[k]][c])) && !bodyNow.some(isNew)) { body.forEach((i, k) => pair(i, bodyNow[k])); return out; }
  const isSaid = (l: Read, i: number): boolean => there.some((c) => !isCount[c] && l.own[i][c] !== '');
  const isKnown = (i: number): boolean => lost.every((c) => !a.read[i][c]);
  const isNamedIn = (l: Read, i: number): boolean => there.some((c) => inWords[c] && !isCount[c] && l.read[i][c]);
  /** What a row is known by: with its number, where it says nothing in words. */
  const keyOf = (l: Read, i: number): string => { const isNamed = isNamedIn(l, i); return JSON.stringify(there.map((c) => (isCount[c] ? (isNamed ? 0 : l.own[i][c]) : [l.own[i][c], l.read[i][c]]))); };
  const saidWas = from.map((_, i) => i >= heads[0] && isSaid(a, i)), saidNow = to.map((_, j) => j >= heads[1] && (isSaid(b, j) || isNew(j)));
  const many = allPlaces(from.map((_, i) => (saidWas[i] && isKnown(i) ? keyOf(a, i) : null))), now = allPlaces(to.map((_, j) => (saidNow[j] ? keyOf(b, j) : null)));

  // the rows that each one that isn't there any more as it was can be, with its blanks filled in
  const isFilled = (i: number, j: number): boolean => there.every((c) => !a.own[i][c] || a.own[i][c] === b.own[j][c] || isCount[c]);
  /** Whether what it was read as, from above, is still so (and its number, where it says nothing in words). */
  const isReadSo = (i: number, j: number): boolean => { const isNamed = isNamedIn(a, i); return there.every((c) => (isCount[c] ? isNamed || a.own[i][c] === b.own[j][c] : !a.read[i][c] || a.read[i][c] === b.read[j][c])); };
  const saying = new Map(there.filter((c) => !isCount[c]).map((c) => [c, allPlaces(b.own.map((r, j) => (saidNow[j] && r[c] ? r[c] : null)))]));
  const isMore = b.own.map((_, j) => { const k = keyOf(b, j); return saidNow[j] && now.get(k)!.length > (many.get(k)?.length ?? 0); }), fits = new Map<number[], number[]>(), times = new Map<number, number>();
  let steps = 0;
  for (const [k, l] of many) {
    // (one that is as it was can be another too, that is more than there were: filled in, with a new one in its place)
    const [i] = l, isGone = (now.get(k)?.length ?? 0) < l.length;
    if (!isGone && there.every((c) => isCount[c] || a.own[i][c])) continue;
    const least = [...saying].filter(([c]) => a.own[i][c]).map(([c, m]) => m.get(a.own[i][c]) ?? []).reduce((x, y) => (y.length < x.length ? y : x));
    // (far more than any table has: none is taken for another)
    if ((steps += least.length) > MOST_STEPS) return out;
    const x = least.filter((j) => (isGone || isMore[j]) && isFilled(i, j) && (isGone || keyOf(b, j) !== k));
    if (!isGone && !x.length) continue;
    fits.set(l, x);
    for (const j of x) times.set(j, (times.get(j) ?? 0) + 1);
  }
  // what is as it was, wherever it is, unless another one filled in could be it (rows that said the same: in the order they are in, when none of them is gone)
  for (const [k, l] of many) { const x = now.get(k) ?? []; if (x.length >= l.length && !fits.has(l) && !x.some((j) => times.has(j))) l.forEach((i, y) => pair(i, x[y])); }
  // those that were only filled in: when there are as many as there were, and they can be no other
  for (const [l, x] of fits) if ((now.get(keyOf(a, l[0]))?.length ?? 0) < l.length && x.length === l.length && x.every((j) => times.get(j) === 1 && isReadSo(l[0], j) && (many.get(keyOf(b, j)) ?? l) === l)) l.forEach((i, y) => pair(i, x[y]));
  // the blank ones between two that are there, when there are as many as there were, under what they were under
  const gaps = body.filter((i) => !saidWas[i]), from2 = (x: number): number => { let lo = 0, hi = gaps.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (gaps[mid] < x) lo = mid + 1; else hi = mid; } return lo; };
  for (let j = heads[1]; j < to.length; j++) if (out[j] === null) {
    let end = j;
    while (end < to.length && out[end] === null) end++;
    const lo = from2(j > heads[1] ? out[j - 1]! + 1 : heads[0]), hi = from2(end < to.length ? out[end]! : from.length), y: number[] = [];
    for (let k = j; k < end; k++) if (!saidNow[k]) y.push(k);
    if (hi - lo === y.length) y.forEach((k, x) => { const i = gaps[lo + x]; if (isKnown(i) && there.every((c) => a.read[i][c] === b.read[k][c])) pair(i, k); });
    j = end;
  }

  // under another heading row than it was: another row (in a list of names only: where others say the same)
  const says = new Map(all.map((c) => [c, allPlaces(b.own.map((r, j) => (b.sole[j] === c ? r[c] : null)))])), before = (l: readonly number[], x: number): number => { let lo = 0, hi = l.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (l[mid] < x) lo = mid + 1; else hi = mid; } return lo ? l[lo - 1] : -1; };
  /** The row over one, past those that say only the same as it did, in `c`. */
  const overOf = (l: Read, i: number, c: number): number => { let k = l.over[i]; while (k >= 0 && l.sole[k] === c && l.own[k][c] === l.own[i][c]) k = l.over[k]; return k; };
  const isUnder = (i: number, j: number): boolean => {
    const k = overOf(a, i, a.sole[i]), x = overOf(b, j, a.sole[i]);
    if (k < 0) return x < 0;
    const c = a.sole[k], y = before(says.get(c)?.get(a.own[k][c]) ?? [], j);
    return y >= 0 && y >= x;
  };
  const isList = body.every((i) => !saidWas[i] || a.sole[i] >= 0), isAlone = (i: number): boolean => isList && a.sole[i] >= 0 && (many.get(keyOf(a, i))?.length ?? 1) < 2 && (now.get(keyOf(a, i))?.length ?? 1) < 2;
  for (const i of body) if (at[i] >= 0 && !isAlone(i) && !isUnder(i, at[i])) part(i);

  // one that is another now, and may be kept for what someone typed in it: what it is known by stays with it, where another name could come between them
  const isMoved = (): boolean => { let last = -1; for (let j = heads[1]; j < to.length; j++) { const i = out[j]; if (i !== null) { if (i < last) return true; last = i; } } return false; };
  const anyMoved = isMoved();
  let next = to.length;
  const ends = new Array<number>(from.length).fill(to.length);
  for (let i = from.length - 1; i >= heads[0]; i--) { ends[i] = next; if (at[i] >= 0) next = at[i]; }
  for (const i of body.reverse()) if (at[i] < 0) for (const [k, c] of [...a.sources[i].filter((x) => x.isName).map((x) => [x.row, x.col]), ...(a.sole[i] < 0 && a.over[i] >= 0 ? [[a.over[i], -1]] : [])]) {
    if (at[k] < 0) continue;
    let isBetween = anyMoved;
    for (let j = at[k] + 1; j < ends[i] && !isBetween; j++) isBetween = out[j] === null && (c < 0 ? b.sole[j] >= 0 : b.own[j][c] !== '' && b.own[j][c] !== a.own[k][c]);
    if (isBetween) part(k);
  }
  return out;
}
/** Above this many tries, no row is searched for that was only filled in. */
const MOST_STEPS = 2_000_000;
