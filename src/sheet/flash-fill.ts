// Flash Fill (Excel's Ctrl+E): from a few examples typed beside a table, work out how each was
// made from the cells of its row (a word, a part, its first letter, in capitals or not, with
// fixed text between), and fill the rest of the column the same way.
//
// Each example is broken into pieces that are either fixed text or a part of one of the row's
// cells. The ways that fit the first example are tried on the others; of those that fit every
// example, the simplest is used.

/** How a cell's text is cut into parts (`bare`: words without the brackets, quotes and commas around them). */
type Cutting = 'whole' | 'words' | 'bare' | 'alnum' | 'kinds';
type Change = 'same' | 'lower' | 'upper' | 'proper' | 'initial' | 'initial-upper';

/** A part of one of the row's cells: from one piece of it to another (counted from the start, or from the end when negative), changed. */
interface Atom {
  col: number;
  cut: Cutting;
  from: number;
  to: number;
  change: Change;
  /** What stood in brackets or quotes in the example, all of it, and whether it has figures. */
  enclosed?: 'figures' | 'letters';
  /** Has both of each pair of brackets, in the example. */
  paired?: true;
}

type Piece = { text: string } | { atoms: Atom[] };

const CUTS: Cutting[] = ['whole', 'words', 'bare', 'alnum', 'kinds'];
const CHANGES: Change[] = ['same', 'lower', 'upper', 'proper', 'initial', 'initial-upper'];

const OPENERS = '([{"“«', CLOSERS = ')]}"”»';

/**
 * Where a word is without the brackets, quotes, commas, semicolons and colons around it, or the full stop after a bracket. A sign, a decimal point and a charge
 * are part of it (-12.5, .75, Cl-), and so is a bracket closed inside it: (S)-BINAP, Iron(III).
 */
function bare(w: string): [number, number] {
  let from = 0, to = w.length;
  while (to > from && (',;:'.includes(w[to - 1]) || (w[to - 1] === '.' && CLOSERS.includes(w[to - 2] ?? ' ')))) to--;
  // the bracket that goes with the one at `at`, looking on (1) or back (-1); -1 where there is none
  const partner = (at: number, own: string, other: string, step: 1 | -1): number => {
    let depth = 0;
    // bounded: one character of the word a turn
    for (let i = at + step; i >= from && i < to; i += step) {
      if (w[i] === other) { if (!depth) return i; depth--; } else if (w[i] === own) depth++;
    }
    return -1;
  };
  const first = OPENERS.indexOf(w[from]), last = CLOSERS.indexOf(w[to - 1]);
  const close = first < 0 ? from : partner(from, OPENERS[first], CLOSERS[first], 1);
  const open = last < 0 ? to : partner(to - 1, CLOSERS[last], OPENERS[last], -1);
  if (first >= 0 && (close < 0 || close === to - 1)) from++;
  if (last >= 0 && to > from && open < from) to--;
  return [from, to];
}

/** The pieces of a text, as spans [start, end). */
function spans(text: string, cut: Cutting): [number, number][] {
  if (cut === 'whole') return text ? [[0, text.length]] : [];
  const re = cut === 'words' || cut === 'bare' ? /\S+/gu : cut === 'alnum' ? /[\p{L}\p{N}]+/gu : /\p{L}+|\p{N}+(?:\.\p{N}+)?/gu;
  const out: [number, number][] = [];
  for (const m of text.matchAll(re)) {
    const [from, to] = cut === 'bare' ? bare(m[0]) : [0, m[0].length];
    if (to > from) out.push([m.index! + from, m.index! + to]);
  }
  return out;
}

const proper = (t: string) => t.replace(/\p{L}+/gu, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());

function changed(t: string, ch: Change): string {
  switch (ch) {
    case 'same': return t;
    case 'lower': return t.toLowerCase();
    case 'upper': return t.toUpperCase();
    case 'proper': return proper(t);
    case 'initial': return t.slice(0, 1);
    case 'initial-upper': return t.slice(0, 1).toUpperCase();
  }
}

/** Whether a part of a text is all that stands in a pair of brackets or quotes. */
const enclosed = (text: string, from: number, to: number): boolean => from > 0 && to < text.length && OPENERS.includes(text[from - 1]) && CLOSERS[OPENERS.indexOf(text[from - 1])] === text[to];
const BRACKET = /[()[\]{}“”«»"]/;

/** Whether each bracket of a text has its partner. */
function paired(t: string): boolean {
  const open: string[] = [];
  for (const ch of t) {
    if ('([{'.includes(ch)) open.push(ch);
    else if (')]}'.includes(ch) && open.pop() !== '([{'[')]}'.indexOf(ch)]) return false;
  }
  return !open.length;
}

/**
 * Whether a part of a row is of the kind the example's was. What was in brackets there is all that is in brackets here, or the
 * row has none, and then figures are still figures. A part that had its brackets whole has them whole.
 */
function fits(a: Atom, text: string, from: number, to: number): boolean {
  const part = text.slice(from, to);
  if (a.enclosed && !enclosed(text, from, to) && (BRACKET.test(text) || (a.enclosed === 'figures' && !/\d/.test(part)))) return false;
  return !a.paired || paired(part);
}

/** What was found out about a row, for many atoms. */
interface Memo { spans: Map<string, [number, number][]>; inside: Map<number, Set<number>> }
const newMemo = (): Memo => ({ spans: new Map(), inside: new Map() });

/**
 * The places inside a number of a text: between its figures, and at its sign, its decimal point and its thousands commas.
 * (71-43-2, 555-1234 and 12.05.2024 are several numbers.)
 */
function insideNumbers(text: string): Set<number> {
  const inside = new Set<number>();
  for (const m of text.matchAll(/[\d.,]+/g)) {
    const before = text[m.index! - 1] ?? ' ', t = m[0].replace(/[.,]$/, '');
    const one = t.length < 40 && (/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(t) || /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(t)) && !(t[0] === '.' && /[\p{L}\p{N}]/u.test(before));
    const isFigure = (i: number) => text[i] >= '0' && text[i] <= '9';
    for (let i = m.index! + 1; i < m.index! + t.length; i++) if (one || (isFigure(i - 1) && isFigure(i))) inside.add(i);
    // a sign, where no name or number comes right before it
    if (one && '-+−'.includes(before) && !/[\p{L}\p{N})\]}]/u.test(text[m.index! - 2] ?? ' ')) inside.add(m.index!);
  }
  return inside;
}

/** What an atom gives for a row (null when the row hasn't that many pieces). */
function evalAtom(a: Atom, row: string[], memo?: Memo): string | null {
  const text = row[a.col] ?? '';
  const key = `${a.col}|${a.cut}`;
  let sp = memo?.spans.get(key);
  if (!sp) { sp = spans(text, a.cut); memo?.spans.set(key, sp); }
  let inside = memo?.inside.get(a.col);
  if (!inside) { inside = insideNumbers(text); memo?.inside.set(a.col, inside); }
  const i = a.from < 0 ? sp.length + a.from : a.from, j = a.to < 0 ? sp.length + a.to : a.to;
  if (i < 0 || j < i || j >= sp.length) return null;
  // (no number is cut, neither at the ends nor for its first figure)
  const from = sp[i][0], to = sp[j][1];
  if (inside.has(from) || inside.has(to) || (a.change.startsWith('initial') && inside.has(from + 1)) || !fits(a, text, from, to)) return null;
  const t = changed(text.slice(from, to), a.change);
  return t || null;
}

/** How simple an atom is (lower is simpler), to choose between atoms that give the same text. */
function atomCost(a: Atom, row: string[]): number {
  const n = spans(row[a.col] ?? '', a.cut).length;
  const pos = (x: number) => (x < 0 ? -x - 1 : x);
  const counted = (x: number) => Math.min(pos(x), x < 0 ? n + x : n - 1 - x);
  // an index from the end is chosen when the piece is nearer the end (a surname after any middle names)
  const fromEnd = (x: number) => (x < 0 ? (n + x < -x - 1 ? 0.5 : 0) : (n - 1 - x < x ? 0.5 : 0));
  return CUTS.indexOf(a.cut) * 0.3 + CHANGES.indexOf(a.change) * 0.4 + (a.from !== a.to ? 1 : 0) + counted(a.from) * 0.05 + fromEnd(a.from) + fromEnd(a.to) + a.col * 0.01
    // (what stands in brackets mostly comes after a name of any number of words)
    + (a.enclosed ? (a.from < 0 ? 0 : 0.01) + (a.to < 0 ? 0 : 0.01) : 0);
}

/** Every atom giving some non-empty text for a row, with the text each gives. */
function atomsFor(row: string[]): { atom: Atom; text: string }[] {
  const out: { atom: Atom; text: string }[] = [];
  const seen = new Set<string>(), memo = newMemo();
  row.forEach((text, col) => {
    if (!text) return;
    for (const cut of CUTS) {
      const cuts = spans(text, cut), n = cuts.length;
      if (!n || n > 30) continue;
      for (let i = 0; i < n; i++) {
        for (let j = i; j < n; j++) {
          const part = text.slice(cuts[i][0], cuts[j][1]);
          const kind: Partial<Atom> = { ...(cut === 'bare' && enclosed(text, cuts[i][0], cuts[j][1]) ? { enclosed: /\d/.test(part) ? 'figures' : 'letters' } : {}), ...(paired(part) ? { paired: true } : {}) };
          // each piece counted from the start and from the end
          for (const from of [i, i - n]) for (const to of [j, j - n]) {
            for (const change of CHANGES) {
              if ((change === 'initial' || change === 'initial-upper') && i !== j) continue;
              const atom: Atom = { col, cut, from, to, change, ...kind };
              const t = evalAtom(atom, row, memo);
              if (!t) continue;
              const id = `${col}|${cut}|${from}|${to}|${change}`;
              if (seen.has(id)) continue;
              seen.add(id);
              out.push({ atom, text: t });
            }
          }
        }
      }
    }
  });
  return out;
}

const MAX_PROGRAMS = 4000;
const MAX_PIECES = 9;

/** The ways of making `out` from a row: pieces of fixed text and atoms, no two fixed texts in a row. */
function programs(row: string[], out: string): Piece[][] {
  const all = atomsFor(row);
  // the atoms that give the text starting at each place of the example
  const at: Map<number, Atom[]>[] = Array.from({ length: out.length }, () => new Map());
  const letter = (i: number) => i >= 0 && i < out.length && /\p{L}/u.test(out[i]);
  for (const { atom, text } of all) {
    for (let p = out.indexOf(text); p >= 0; p = out.indexOf(text, p + 1)) {
      // one lowercase letter inside a word is part of fixed text, not some cell's first letter
      if (text.length === 1 && /\p{Ll}/u.test(text) && letter(p - 1) && letter(p + 1)) continue;
      const m = at[p];
      const list = m.get(text.length) ?? [];
      list.push(atom);
      m.set(text.length, list);
    }
  }
  const found: Piece[][] = [];
  const walk = (p: number, acc: Piece[], lastFixed: boolean) => {
    if (found.length >= MAX_PROGRAMS || acc.length > MAX_PIECES) return;
    if (p === out.length) { found.push(acc.slice()); return; }
    // longer parts first: they make simpler ways
    for (const [len, atoms] of [...at[p]].sort((a, b) => b[0] - a[0])) {
      acc.push({ atoms });
      walk(p + len, acc, false);
      acc.pop();
    }
    if (lastFixed) return;
    // fixed text up to a place where some atom starts (or to the end)
    for (let q = p + 1; q <= out.length; q++) {
      if (q < out.length && !at[q].size) continue;
      acc.push({ text: out.slice(p, q) });
      walk(q, acc, true);
      acc.pop();
    }
  };
  walk(0, [], false);
  return found;
}

/** Keep the atoms of a way that also make another example; null when the way can't make it. */
function narrow(prog: Piece[], row: string[], out: string): Piece[] | null {
  const memo = newMemo();
  const go = (i: number, p: number): Piece[] | null => {
    if (i === prog.length) return p === out.length ? [] : null;
    const piece = prog[i];
    if ('text' in piece) {
      if (!out.startsWith(piece.text, p)) return null;
      const rest = go(i + 1, p + piece.text.length);
      return rest && [piece, ...rest];
    }
    // the atoms grouped by the text they give here; each group that fits is tried
    const groups = new Map<string, Atom[]>();
    for (const a of piece.atoms) {
      const t = evalAtom(a, row, memo);
      if (t === null || !out.startsWith(t, p)) continue;
      const g = groups.get(t) ?? [];
      g.push(a);
      groups.set(t, g);
    }
    for (const [t, atoms] of [...groups].sort((a, b) => b[0].length - a[0].length)) {
      const rest = go(i + 1, p + t.length);
      if (rest) return [{ atoms }, ...rest];
    }
    return null;
  };
  return go(0, 0);
}

export interface FlashExample {
  /** The texts of the row's cells (by column of the table). */
  row: string[];
  /** What was typed beside them. */
  out: string;
}

export interface FlashResult {
  /** What each row to fill gets (null: the way found doesn't work for that row). */
  values: (string | null)[];
  /** The way found, in words (for the message after filling). */
  describe: string;
}

/**
 * Work out a way that makes every example from its row, and use it on the other rows. Null
 * when no way fits all the examples.
 */
export function flashFill(examples: FlashExample[], rows: string[][]): FlashResult | null {
  const ex = examples.filter((e) => e.out !== '');
  if (!ex.length) return null;
  let candidates: Piece[][] = programs(ex[0].row, ex[0].out);
  for (const e of ex.slice(1)) {
    candidates = candidates.map((p) => narrow(p, e.row, e.out)).filter((p): p is Piece[] => !!p);
    if (!candidates.length) return null;
  }
  if (!candidates.length) return null;
  // the simplest way: fewest fixed characters, then fewest pieces, then the simplest atoms
  const ref = ex[0].row;
  // each atom's cost and each piece's best atom worked out once (many ways share them), and each
  // way's cost once, not again at every comparison of the sort
  const atomCosts = new Map<Atom, number>();
  const costOf = (a: Atom) => { let c = atomCosts.get(a); if (c === undefined) atomCosts.set(a, (c = atomCost(a, ref))); return c; };
  const bests = new Map<Atom[], Atom>();
  const best = (p: Piece) => {
    if (!('atoms' in p)) return null;
    let b = bests.get(p.atoms);
    if (!b) bests.set(p.atoms, (b = p.atoms.reduce((m, a) => (costOf(a) < costOf(m) ? a : m))));
    return b;
  };
  // fixed letters and digits cost more than fixed punctuation, which is usually what joins the parts
  const fixed = (t: string) => [...t].reduce((n, ch) => n + (/[\p{L}\p{N}]/u.test(ch) ? 5 : 0.5), 1);
  const cost = (prog: Piece[]) => prog.reduce((s, p) => s + ('text' in p ? fixed(p.text) : 1 + costOf(best(p)!)), 0);
  const ranked = candidates.map((prog) => ({ prog, cost: cost(prog) })).sort((a, b) => a.cost - b.cost);
  // one example that takes nothing from its row shows no pattern (a column heading, copied down every row)
  if (ex.length === 1 && ranked[0].prog.every((p) => 'text' in p)) return null;
  const prog = ranked[0].prog.map((p) => ('text' in p ? p : { atoms: [best(p)!] }));
  // (typed figures that make up a number of the row with what is beside them are that number cut up, no fixed text: a phone
  // number made from ten plain digits)
  // (and so are typed figures that are one side of the decimal point or a thousands comma of a number there)
  const sides = new Set(ref.flatMap((t) => {
    const inside = insideNumbers(t);
    return [...t.matchAll(/\d{2,}/g)].filter((m) => inside.has(m.index!) || inside.has(m.index! + m[0].length)).map((m) => m[0]);
  }));
  if (prog.some((p) => 'text' in p && p.text.match(/\d+/g)?.some((t) => sides.has(t)))) return null;
  let digits = '', typed = '';
  for (const p of prog) {
    const t = ('text' in p ? p.text : evalAtom(p.atoms[0], ref) ?? '').replace(/\D/g, '');
    digits += t;
    typed += ('text' in p ? 'x' : '.').repeat(t.length);
  }
  for (const n of ref.flatMap((t) => t.match(/\d{2,}/g) ?? [])) {
    for (let at = digits.indexOf(n); at >= 0; at = digits.indexOf(n, at + 1)) if (typed.slice(at, at + n.length).includes('x') && !prog.some((p) => 'text' in p && p.text.includes(n))) return null;
  }
  const values = rows.map((row) => {
    let s = '';
    for (const p of prog) {
      if ('text' in p) { s += p.text; continue; }
      const t = evalAtom(p.atoms[0], row);
      if (t === null) return null;
      s += t;
    }
    return s;
  });
  return { values, describe: prog.map((p) => ('text' in p ? JSON.stringify(p.text) : describeAtom(p.atoms[0]))).join(' + ') };
}

/** 21st, 22nd, 23rd, 24th; 11th to 13th. */
const ordinal = (n: number): string => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
const ORD = ['first', 'second', 'third', 'fourth', 'fifth'];

function describeAtom(a: Atom): string {
  const name = a.cut === 'whole' ? 'text' : a.cut === 'words' || a.cut === 'bare' ? 'word' : a.cut === 'alnum' ? 'part' : 'run';
  const nth = (x: number) => (x >= 0 ? ORD[x] ?? ordinal(x + 1) : x === -1 ? 'last' : `${ORD[-x - 1] ?? ordinal(-x)} from last`);
  const what = a.cut === 'whole' ? 'the text' : a.from === a.to ? `the ${nth(a.from)} ${name}` : `${name}s ${nth(a.from)} to ${nth(a.to)}`;
  const ch = a.change === 'same' ? '' : a.change === 'initial' ? ', first letter' : a.change === 'initial-upper' ? ', first letter in capitals' : `, ${a.change === 'proper' ? 'capitalized' : `in ${a.change}case`}`;
  return `${what}${ch} of column ${a.col + 1}`;
}
