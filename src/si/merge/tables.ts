// Which of a table's columns and rows became which when someone saved it, told once, by the one who
// changed it (record.ts). A value belongs to its heading and to the compound its row is about, not
// to a place: whoever pastes a table sorted moves both. So a column goes by its heading, and a row
// by its name; where that is not certain it is a new one, and the old one is taken out. What
// someone else typed there meanwhile then waits, and is not given to another one.

import { parsePyJson } from '../pyjson';
import { BLANK, isObj, NONE } from './registers';
import { stretches } from './values';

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
/** Whether two headings have a word in common. */
function sharesWord(a: string, b: string): boolean { const of = new Set(wordsIn(a).filter((w) => w.length > 1)); return wordsIn(b).some((w) => of.has(w)); }
/** Whether a name was only put right: a letter or two, or something added to it. */
function isPutRight(a: string, b: string): boolean {
  const [x, y] = a.length < b.length ? [a, b] : [b, a];
  if (x.length > 2 && y.includes(x)) return true;
  let row = Array.from({ length: y.length + 1 }, (_, j) => j);
  if (y.length < 200) for (let i = 1; i <= x.length; i++) { const next = [i]; for (let j = 1; j <= y.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1)); row = next; }
  return row[y.length] <= Math.min(2, x.length / 4);
}
/** Whether what two cells say is one name, put right or with something added: never one with another number ("compound 1", "compound 2"). */
export function isSameName(a: string, b: string): boolean {
  const [x, y] = [saysOf(a), saysOf(b)], numbers = (t: string): string => (t.match(/\d+/g) ?? []).join();
  return x === y || (x !== '' && y !== '' && (isLonger(x, y) || (numbers(x) === numbers(y) && isPutRight(x, y))));
}
/** Where each of these is (-1: more than once; nothing said is nowhere). */
function placesOf(l: readonly string[]): Map<string, number> { const m = new Map<string, number>(); l.forEach((t, i) => { if (t) m.set(t, m.has(t) ? -1 : i); }); return m; }

/** A table's headings, one for each column: all its heading rows', one under the other. */
function headingsOf(texts: readonly string[][], heads: number, n: number, known?: readonly string[]): string[][] {
  const of = (from: number, to: number): string[][] => Array.from({ length: n }, (_, c) => texts.slice(from, to).map((r) => r[c]));
  const own = of(0, heads);
  if (!known) return own;
  // (a title put above them: the row that has the headings there were)
  const hits = (l: readonly string[][]): number => { const at = new Set(l.map((x) => x.join('|'))); return known.filter((k) => k && at.has(k)).length; };
  let best = own, most = hits(own);
  for (let r = 0; r < Math.min(5, texts.length); r++) { const l = of(r, r + 1), h = hits(l); if (h > most) { best = l; most = h; } }
  return best;
}

/**
 * Which of the `n` columns there were each of the `m` there are now is (null: a new one), wherever
 * it was put: the one of its heading, whatever is in it now; then the one whose heading was
 * reworded, and the one with its cells. One whose cells and heading say nothing is known only by
 * its place between two others. `heads`: how many heading rows there were and are; without any,
 * place alone will do.
 */
export function columnsOf(from: Cells, to: Cells, n: number, m: number, heads: readonly [number, number]): (number | null)[] {
  const out = new Array<number | null>(m).fill(null), headed = heads[0] > 0 && heads[1] > 0;
  const column = (l: Cells, i: number): string[] => l.map((r) => r[i]);
  const olds = Array.from({ length: n }, (_, i) => column(from, i)), news = Array.from({ length: m }, (_, j) => column(to, j));
  if (n === m && olds.every((c, i) => JSON.stringify(c) === JSON.stringify(news[i]))) return out.map((_, j) => j);
  const left = new Set(olds.keys()), pair = (i: number, j: number): void => { out[j] = i; left.delete(i); };
  const levels = headed ? headingsOf(textsOf(from, heads[0]), heads[0], n) : olds.map(() => ['']), said = (l: readonly string[][]): string[] => l.map((x) => (x.some((t) => t) ? x.join('|') : ''));
  const was = said(levels), levelsNow = headed ? headingsOf(textsOf(to, heads[1]), heads[1], m, was) : news.map(() => ['']), is = said(levelsNow);
  // under a heading that only one has, before and now
  const now = placesOf(is);
  for (const [t, i] of placesOf(was)) { const j = now.get(t) ?? -1; if (i >= 0 && j >= 0) pair(i, j); }
  // under one that was reworded, when no other could be meant
  const free = (j: number): boolean => out[j] === null, longer = [...left].map((i) => [i, is.flatMap((t, j) => (free(j) && t && isLonger(was[i], t) ? [j] : []))] as const);
  for (const [i, l] of longer) if (l.length === 1 && longer.filter(([, x]) => x.includes(l[0])).length === 1) pair(i, l[0]);
  // the one with the same cells
  const same = from.length === to.length;
  const count = (c: readonly string[]): number => c.filter((t) => !none(t)).length;
  const like = (i: number, j: number): number => {
    const a = olds[i], b = news[j], all = new Set(b), got = a.filter((t, r) => !none(t) && (same ? b[r] === t : all.has(t))).length, head = headed && was[i] !== '' && was[i] === is[j];
    return head || (got && 2 * got >= Math.min(count(a), count(b))) ? got + (head ? 1 : 0) : 0;
  };
  const score = olds.map((_, i) => news.map((_x, j) => (left.has(i) && free(j) ? like(i, j) : 0)));
  for (let more = true; more;) {
    more = false;
    for (const i of left) {
      const row = score[i].map((x, j) => (free(j) ? x : 0)), top = row.reduce((a, b) => Math.max(a, b), 0), j = row.indexOf(top);
      if (!top || row.indexOf(top, j + 1) >= 0 || [...left].some((k) => k !== i && score[k][j] >= top)) continue;
      pair(i, j); more = true;
    }
  }
  // the others by their place: as many as there were between the same two
  for (let j = 0; j < m; j++) if (free(j)) {
    let end = j;
    while (end < m && free(end)) end++;
    const before = j ? out[j - 1]! : -1, after = end < m ? out[end]! : n, k = after - before - 1, between = Array.from({ length: Math.max(0, k) }, (_, x) => before + 1 + x);
    const plain = between.every((i) => !count(olds[i])) && news.slice(j, end).every((c) => !count(c));
    // (one that said something and is another now: written anew, or another one put in its place? nobody knows)
    const isOne = (i: number, to: number): boolean => {
      if (!headed || !count(olds[i]) || !count(news[to]) || (was[i] !== '' && was[i] === is[to])) return true;
      const last = levels[i].at(-1)!, others = between.filter((o) => o !== i);
      if (levels[i].length > 1 && last && last === levelsNow[to].at(-1) && !others.some((o) => levels[o].at(-1) === last)) return true;
      return sharesWord(was[i], is[to]) && !others.some((o) => sharesWord(was[o], is[to]));
    };
    if (between.length && between.every((i) => left.has(i)) && (k === end - j || plain)) between.slice(0, end - j).forEach((i, x) => { if (isOne(i, j + x)) pair(i, j + x); });
    j = end;
  }
  return out;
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

/**
 * Which of a table's rows each one is now (null: a new one), wherever it was put. `cols`: which
 * column each one now was. A row goes by what tells it apart from the others (namesOf: the
 * compound; the compound and the time, where each is there more than once). Where that is not
 * said by one row alone, or something else in it is now in another row, it is a new one. Another
 * name in its place is another compound, unless it is the one row that was changed, and either
 * says something else that only it says or had its name put right.
 */
export function rowsOf(from: Cells, to: Cells, cols: readonly (number | null)[], heads: readonly [number, number]): (number | null)[] {
  const out = new Array<number | null>(to.length).fill(null), left = new Set(from.keys());
  const pair = (i: number, j: number): void => { out[j] = i; left.delete(i); };
  const n = from[0]?.length ?? 0, nowAt = Array.from({ length: n }, (_, c) => cols.indexOf(c));
  if (heads[0] === heads[1]) for (let i = 0; i < Math.min(heads[0], from.length, to.length); i++) pair(i, i);
  // (what they say, by the columns there were; one that only counts the rows says nothing about what is in one)
  const olds = textsOf(from, heads[0]), here = textsOf(to, heads[1]), news = here.map((r) => nowAt.map((j) => (j < 0 ? '' : r[j])));
  const bodyOf = (l: readonly string[][], h: number, c: number): string[] => l.slice(h).map((r) => r[c]);
  const counts = (l: readonly string[]): boolean => { const x = l.filter((t) => t); return x.length > 0 && x.every((t, i) => /^\d{1,6}\W?$/.test(t) && parseInt(t, 10) === i + 1); };
  const isCount = nowAt.map((j, c) => j >= 0 && (!heads[0] || /^(entry|no|nr|run|row|number|exp\w*|)\W*$/.test(olds[heads[0] - 1]?.[c] ?? '')) && counts(bodyOf(olds, heads[0], c)) && counts(bodyOf(news, heads[1], c)));
  const was = olds.map((r) => r.map((t, c) => (isCount[c] ? '' : t))), is = news.map((r) => r.map((t, c) => (isCount[c] ? '' : t)));
  const isBlank = (i: number): boolean => was[i].every((t) => !t), isBlankNow = (j: number): boolean => here[j].every((t, c) => !t || (cols[c] !== null && isCount[cols[c]!]));
  const bodyWas = was.slice(heads[0]), bodyIs = is.slice(heads[1]);
  // where what only one row says in a column is now: there, or in the one row that says it at all
  const all = placesOf(here.flatMap((r, j) => (j < heads[1] ? r.map(() => '') : r))), width = here[0]?.length ?? 0;
  const goes = nowAt.map((_, c) => {
    const now = placesOf(is.map((r, j) => (j < heads[1] ? '' : r[c]))), m = new Map<number, number>();
    for (const [t, i] of placesOf(was.map((r, k) => (k < heads[0] ? '' : r[c])))) { const j = now.get(t), x = all.get(t) ?? -1, k = j ?? (x < 0 ? -1 : Math.floor(x / width)); if (i >= 0 && k >= 0) m.set(i, k); }
    return m;
  });
  const distinct = nowAt.map((_, c) => new Set(bodyWas.map((r) => r[c]).filter((t) => t)).size), columns = [...nowAt.keys()].filter((c) => distinct[c] > 0);
  const inWords = nowAt.map((_, c) => isInWords(bodyWas, c));
  const names = namesOf(bodyWas, bodyIs, columns, inWords, distinct), worded = columns.filter((c) => inWords[c] && (distinct[c] > 1 || bodyWas.length === 1)), tells = worded.length ? worded : names;
  const nameIn = (r: readonly string[]): string => (names.some((c) => r[c]) ? JSON.stringify(names.map((c) => r[c])) : '');
  const nameWas = was.map((r, i) => (i < heads[0] ? '' : nameIn(r))), nameIs = is.map((r, j) => (j < heads[1] ? '' : nameIn(r)));
  const others = (i: number, j: number): boolean => tells.some((c) => goes[c].has(i) && goes[c].get(i) !== j);
  // the row of its name, unless something else it says in words is in another one
  // (a copy of the whole row says nothing: the first of them is the row)
  const said = new Set<string>(), copies = here.map((r, j) => { const t = JSON.stringify(r), isCopy = j >= heads[1] && said.has(t); if (j >= heads[1]) said.add(t); return isCopy; });
  const wasAt = placesOf(nameWas), isAt = placesOf(nameIs.map((t, j) => (copies[j] ? '' : t)));
  for (const i of [...left]) { const j = wasAt.get(nameWas[i]) === i ? isAt.get(nameWas[i]) ?? -1 : -1; if (j >= 0 && out[j] === null && !others(i, j)) pair(i, j); }
  // (its name isn't said, before or now: by what else it says)
  const meant = new Map<number, number[]>();
  for (const i of left) { const l = [...new Set(tells.flatMap((c) => goes[c].get(i) ?? []))]; if (l.length === 1 && out[l[0]] === null && (!nameWas[i] || !nameIs[l[0]])) meant.set(l[0], [...(meant.get(l[0]) ?? []), i]); }
  for (const [j, l] of meant) if (l.length === 1) pair(l[0], j);
  // what is as it was
  const texts = olds.map((r) => JSON.stringify(nowAt.map((j, c) => (j < 0 ? '' : r[c])))), textsNow = news.map((r) => JSON.stringify(r));
  const a = [...left].filter((i) => !isBlank(i)), b = [...to.keys()].filter((j) => out[j] === null && !isBlankNow(j));
  for (const x of stretches(a.map((i) => texts[i]), b.map((j) => textsNow[j]))) if (x.b1 - x.b0 === 1 && x.x1 - x.x0 === 1) {
    const i = a[x.b0], j = b[x.x0];
    if (texts[i] === textsNow[j] && !others(i, j) && nowAt.some((k, c) => k >= 0 && was[i][c])) pair(i, j);
  }
  // the others by their place, when nothing in them says otherwise
  const isSole = [...left].filter((i) => !isBlank(i)).length === 1 && out.filter((x, j) => x === null && !copies[j] && !isBlankNow(j)).length === 1;
  for (let j = 0; j < to.length; j++) if (out[j] === null) {
    let end = j;
    while (end < to.length && out[end] === null) end++;
    const before = j ? out[j - 1]! : -1, after = end < to.length ? out[end]! : from.length, gap: number[] = [];
    for (let i = before + 1; i < after; i++) if (left.has(i)) gap.push(i);
    const isOne = (i: number, k: number): boolean => {
      if (isBlank(i) || n === 1) return true;
      // (one that says nothing now was emptied, or is new where the other was taken out: nobody knows)
      if (isBlankNow(k) || others(i, k)) return false;
      const x = was[i].map((t, c) => (nowAt[c] < 0 ? '' : t)), y = is[k], changed = x.flatMap((t, c) => (t !== y[c] ? [c] : []));
      // (only filled in; or the columns of its name are gone)
      if (x.some((t) => t) && x.every((t, c) => !t || t === y[c])) return true;
      if (!isSole) return false;
      if (names.every((c) => !inWords[c] || x[c] === y[c])) return true;
      const own = [...new Set(columns.flatMap((c) => goes[c].get(i) ?? []))];
      return changed.length === 1 && ((own.length === 1 && own[0] === k) || isPutRight(x[changed[0]], y[changed[0]]));
    };
    const [p, q] = [gap.map(String), Array.from({ length: end - j }, (_, x) => `n${j + x}`)];
    for (const x of stretches(p, q, (u, v) => isOne(Number(u), Number(v.slice(1))))) if (x.b1 - x.b0 === 1 && x.x1 - x.x0 === 1 && isOne(gap[x.b0], j + x.x0)) pair(gap[x.b0], j + x.x0);
    j = end;
  }
  return out;
}
