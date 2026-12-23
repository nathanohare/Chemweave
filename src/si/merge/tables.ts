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
/** What a cell says, to the letter, however it looks ('': nothing). */
function exactly(t: string | undefined): string {
  if (t === undefined || none(t)) return '';
  const x = (parsePyJson(t) as unknown[])[0], of = (v: unknown): unknown => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().replace(/\s+/g, ' ') : v);
  const said = (isObj(x) ? Object.keys(x).filter((k) => !LOOKS.has(k)).map((k) => [k, of(x[k])] as const) : [['text', of(x)] as const]).filter(([, v]) => v !== '' && v !== null && v !== undefined);
  return said.length ? JSON.stringify(said.sort(([a], [b]) => (a < b ? -1 : 1))) : '';
}
/** What each cell says, and what it is read as: a blank one, or one joined to others, as the one it is under or beside. */
interface Read { own: string[][]; read: string[][] }
function readOf(cells: Cells, heads: number): Read {
  const own = cells.map((r) => r.map(exactly)), read: string[][] = [];
  own.forEach((r, i) => {
    const row: string[] = [], isTop = i === 0 || i === heads;
    let joined = 0;
    r.forEach((t, c) => {
      const raw = cells[i][c];
      if (raw === NONE && joined > 0) { joined--; row.push(row[c - 1]); return; }
      const x = raw.includes('colspan') ? (parsePyJson(raw) as unknown[])[0] : null;
      joined = isObj(x) ? Math.max(0, (Number(x.colspan ?? 1) || 1) - 1) : 0;
      // (headings are read as they are: a blank one under another is no second name of it)
      row.push(t || isTop || (i < heads && raw !== NONE) ? t : read[i - 1][c]);
    });
    read.push(row);
  });
  return { own, read };
}
/** What row `i` is read as being about, besides what it says in the columns that are still there: a name above it that is written once (and in which row), and what it says in the others (and in which column). */
export function aboutRow(cells: Cells, i: number, heads: number, isThere: (c: number) => boolean): Record<'said' | 'above', { text: string; at: number }[]> {
  const row = cells[i], first = row.findIndex((t) => !none(t)), said: { text: string; at: number }[] = [], above: { text: string; at: number }[] = [];
  row.forEach((t, c) => {
    if (!none(t)) { if (!isThere(c)) said.push({ text: t, at: c }); return; }
    if (i < heads || (first >= 0 && c > first && t !== NONE)) return;
    for (let r = i - 1; r >= heads; r--) if (!none(cells[r][c])) { above.push({ text: cells[r][c], at: r }); return; }
  });
  return { said, above };
}
/** Where each of these is, all of them. */
function allPlaces(l: readonly (string | null)[]): Map<string, number[]> { const m = new Map<string, number[]>(); l.forEach((t, i) => { if (t === null) return; const x = m.get(t); if (x) x.push(i); else m.set(t, [i]); }); return m; }

/**
 * Which of the `n` columns there were each of the `m` there are now is (null: a new one): the one
 * of its heading to the letter, wherever it was put, where only one has it, before and now. One
 * without a heading, or with the same as another, is known only by its place among the very same
 * headings, and only where a row that is as it was shows that it is not one of the others there.
 * `heads`: how many heading rows there were and are.
 */
export function columnsOf(from: Cells, to: Cells, n: number, m: number, heads: readonly [number, number]): (number | null)[] {
  const out = new Array<number | null>(m).fill(null), [a, b] = [readOf(from, heads[0]), readOf(to, heads[1])];
  const headings = (l: Read, h: number, k: number): string[] => Array.from({ length: k }, (_, c) => { const x = l.read.slice(0, h).map((r) => r[c]); return x.some((t) => t) ? JSON.stringify(x) : ''; });
  const was = headings(a, heads[0], n), is = headings(b, heads[1], m), wasAt = allPlaces(was), isAt = allPlaces(is);
  is.forEach((t, j) => { if (t && isAt.get(t)!.length === 1 && wasAt.get(t)?.length === 1) out[j] = wasAt.get(t)![0]; });
  if (n !== m) return out;
  // one heading was changed, and nothing else: the cells under it are the ones they were
  const other = was.flatMap((t, i) => (t !== is[i] ? [i] : [])), [c] = other, said = (l: Read, h: number, k: number): string => JSON.stringify(l.own.slice(h).map((r) => r[k]));
  if (other.length === 1 && is[c] && wasAt.get(was[c])!.length === 1 && isAt.get(is[c])!.length === 1 && a.own.length === b.own.length) {
    const isAsIs = was.every((_, k) => said(a, heads[0], k) === said(b, heads[1], k)), isSaid = a.own.slice(heads[0]).some((r) => r[c]);
    // (or it had none, and its cells were at most filled in. An empty column under another heading can be another one)
    if (was[c] ? isAsIs && isSaid : a.own.slice(heads[0]).every((r, i) => !r[c] || r[c] === b.own[heads[1] + i][c])) { out[c] = c; return out; }
  }
  if (other.length) return out;
  const bodyOf = (l: Read, h: number, c: number): string => JSON.stringify(l.own.slice(h).map((r) => r[c]));
  // (rows that are there as they were, or only filled in where they were)
  const rowsNow = new Set(b.own.slice(heads[1]).map((r) => JSON.stringify(r))), kept = a.own.slice(heads[0]).filter((r, k) => rowsNow.has(JSON.stringify(r)) || r.every((t, c) => !t || t === b.own[heads[1] + k]?.[c]));
  const bodies = was.map((_, c) => bodyOf(a, heads[0], c));
  // (where two said the same to the letter, which is which is all one)
  for (let j = 0; j < m; j++) if (out[j] === null && wasAt.get(was[j])!.every((i) => bodies[i] === bodies[j] || kept.some((r) => r[i] !== r[j]))) out[j] = j;
  return out;
}

/** A column that only counts the rows, by its heading and what is in it: it says nothing about what is in one. (A compound's number is what it is called.) */
const isCounter = (heading: string, l: readonly string[]): boolean => /^(entry|row)\W*$/i.test(heading) && l.some((t) => t) && l.every((t, i) => !t || (/^\d{1,6}\W?$/.test(t) && parseInt(t, 10) === i + 1));

/**
 * Which of a table's rows each one is now (null: a new one), wherever it was put. `cols`: which
 * column each one now was. A row is the one there was only when all it said is as it was, to the
 * letter, also as it is read (a name written once, above the rows it is of, or joined over them).
 * Only blanks may have been filled in, and a column that counts the rows counts for nothing. What
 * it said in a column that is no longer there can't be compared: then it is the same one only if
 * nothing else in the table was changed. Any other is a new row and the one there was is taken out.
 */
export function rowsOf(from: Cells, to: Cells, cols: readonly (number | null)[], heads: readonly [number, number]): (number | null)[] {
  const out = new Array<number | null>(to.length).fill(null), left = new Set(from.keys());
  const pair = (i: number, j: number): void => { out[j] = i; left.delete(i); };
  const n = from[0]?.length ?? 0, nowAt = Array.from({ length: n }, (_, c) => cols.indexOf(c));
  if (heads[0] === heads[1]) for (let i = 0; i < Math.min(heads[0], from.length, to.length); i++) pair(i, i);
  const a = readOf(from, heads[0]), b = readOf(to, heads[1]), body = [...from.keys()].slice(heads[0]), bodyNow = [...to.keys()].slice(heads[1]);
  const saysIn = (l: Cells, h: number, c: number): string[] => l.slice(h).map((r) => saysOf(r[c]));
  const isCount = nowAt.map((j, c) => j >= 0 && heads[0] > 0 && isCounter(saysOf(from[heads[0] - 1]?.[c]), saysIn(from, heads[0], c)) && isCounter(saysOf(to[heads[1] - 1]?.[j]), saysIn(to, heads[1], j)));
  const at = nowAt.flatMap((j, c) => (j >= 0 && !isCount[c] ? [c] : [])), lost = nowAt.flatMap((j, c) => (j < 0 ? [c] : [])), more = cols.flatMap((c, j) => (c === null ? [j] : []));
  const isSaid = (i: number): boolean => at.some((c) => a.own[i][c]), isSaidNow = (j: number): boolean => b.own[j].some((t, c) => t && !(cols[c] !== null && isCount[cols[c]!]));
  // one or more columns taken out, and nothing else done
  const isOnlyCut = body.length === bodyNow.length && more.every((j) => bodyNow.every((r) => !b.own[r][j])) && body.every((i, k) => at.every((c) => a.own[i][c] === b.own[bodyNow[k]][nowAt[c]]));
  const isKnown = (i: number): boolean => isOnlyCut || lost.every((c) => !a.read[i][c]);
  if (isOnlyCut) { body.forEach((i, k) => pair(i, bodyNow[k])); return out; }
  const keyWas = from.map((_, i) => (left.has(i) && i >= heads[0] && isSaid(i) && isKnown(i) ? JSON.stringify(at.map((c) => [a.own[i][c], a.read[i][c]])) : null));
  const keyIs = to.map((_, j) => (j >= heads[1] && isSaidNow(j) ? JSON.stringify(at.map((c) => [b.own[j][nowAt[c]], b.read[j][nowAt[c]]])) : null));
  // what is as it was, wherever it is (rows that said the same, in the order they are in, if there are as many: of one taken out, nobody knows which it was)
  const now = allPlaces(keyIs), many = allPlaces(keyWas);
  for (const l of many.values()) { const x = now.get(keyWas[l[0]]!) ?? []; if (x.length >= l.length) l.forEach((i, k) => pair(i, x[k])); }
  // those that were only filled in: when there are as many as it can be as there were, and they can be no other
  const isFilled = (i: number, j: number): boolean => at.every((c) => !a.read[i][c] || a.read[i][c] === b.read[j][nowAt[c]]) && at.every((c) => !a.own[i][c] || a.own[i][c] === b.own[j][nowAt[c]]);
  const olds = [...many.values()].filter((l) => left.has(l[0])), news = bodyNow.filter((j) => out[j] === null && isSaidNow(j));
  if (olds.length * news.length <= MOST_PAIRS) {
    const fits = olds.map((l) => news.filter((j) => isFilled(l[0], j))), times = new Map<number, number>();
    for (const l of fits) for (const j of l) times.set(j, (times.get(j) ?? 0) + 1);
    olds.forEach((l, k) => { if (fits[k].length === l.length && fits[k].every((j) => times.get(j) === 1)) l.forEach((i, x) => pair(i, fits[k][x])); });
  }
  // the blank ones between two that are there, when there are as many as there were, under what they were under
  const isGap = (i: number): boolean => a.own[i].every((t, c) => !t || isCount[c]);
  for (let j = heads[1]; j < to.length; j++) if (out[j] === null) {
    let end = j;
    while (end < to.length && out[end] === null) end++;
    const before = j > heads[1] ? out[j - 1]! : heads[0] - 1, after = end < to.length ? out[end]! : from.length;
    const x = body.filter((i) => i > before && i < after && left.has(i) && isGap(i)), y = bodyNow.filter((k) => k >= j && k < end && !isSaidNow(k));
    if (x.length === y.length) x.forEach((i, k) => { if (isKnown(i) && at.every((c) => a.read[i][c] === b.read[y[k]][nowAt[c]])) pair(i, y[k]); });
    j = end;
  }
  return out;
}
/** Above this many pairs, rows that were changed aren't searched for ones that were only filled in. */
const MOST_PAIRS = 250_000;
