// Right-to-left text (Hebrew, Arabic) in documents: which characters run right to left, a line's
// pieces put in the order they are seen (the Unicode Bidirectional Algorithm's rule L2, for the
// levels a paragraph's text usually has: its own direction, and runs of the other one inside it),
// and Arabic's joined letters for a PDF, whose fonts draw each character as it is given (the
// screen's canvas joins them itself).

/**
 * A character written right to left: Hebrew, Arabic, Syriac, Thaana, N'Ko and their presentation forms (not digits:
 * Arabic-Indic digits read left to right; nor the Arabic decimal and thousands separators, U+066B and U+066C, which
 * go with them).
 */
export function isRtlChar(ch: string): boolean {
  const c = ch.codePointAt(0)!;
  if (/\p{Nd}/u.test(ch) || c === 0x066b || c === 0x066c) return false;
  return (c >= 0x0590 && c <= 0x08ff) || (c >= 0xfb1d && c <= 0xfdff) || (c >= 0xfe70 && c <= 0xfefe) || (c >= 0x10800 && c <= 0x10fff) || (c >= 0x1e800 && c <= 0x1efff);
}

/** Whether a text has any right-to-left letter. */
export function hasRtl(text: string): boolean {
  for (const ch of text) if (isRtlChar(ch)) return true;
  return false;
}

/**
 * A character's direction: R (right to left), L (letters written left to right), EN (digits, which
 * read left to right but sit among right-to-left text) or N (spaces, punctuation: taking their
 * neighbours').
 */
export type Dir = 'R' | 'L' | 'EN' | 'N';
export function dirOf(ch: string): Dir {
  if (/\p{Nd}/u.test(ch)) return 'EN';
  if (isRtlChar(ch)) return 'R';
  return /\p{L}/u.test(ch) ? 'L' : 'N';
}

/** Separators inside a number (12.5, 1,000, 3:45, and Arabic's ١٢٫٥ and ١٬٢٠٠) and signs that go with one (50 %, $5). */
const CS = /^[.,:\/ ٫٬]$/, ET = /^[%‰‱°+\-#$¢£¥€٪]$/;

/** Each character's direction, with a number's separators and signs taken into it (the algorithm's rules W4 and W5). */
function classes(chars: readonly string[]): Dir[] {
  const d = chars.map(dirOf);
  for (let i = 1; i + 1 < d.length; i++) if (d[i] === 'N' && CS.test(chars[i]) && d[i - 1] === 'EN' && d[i + 1] === 'EN') d[i] = 'EN';
  // (each run of signs looked at once: a long run is not scanned again for each of its signs)
  for (let i = 0; i < d.length;) {
    if (d[i] !== 'N' || !ET.test(chars[i])) { i++; continue; }
    let j = i; while (j < d.length && d[j] === 'N' && ET.test(chars[j])) j++;
    if ((j < d.length && d[j] === 'EN') || (i > 0 && d[i - 1] === 'EN')) for (let k = i; k < j; k++) d[k] = 'EN';
    i = j;
  }
  return d;
}

/**
 * A stretch of text cut where its direction changes: [start, end, direction] for each part, its
 * direction R, L or EN, or null for spaces and punctuation between parts of two directions (or
 * at either end), taking their neighbours'. Between two parts of one direction they go with them.
 * `brackets` gives a paired bracket's direction by its offset in `text` (bracketDirs, over the whole paragraph).
 * A part whose direction is only its brackets' (nothing in it but them) has a fourth entry, true: it is
 * no letter for rule W7 (visualOrder's `paired`).
 */
export function dirChunks(text: string, brackets?: (at: number) => 'L' | 'R' | undefined): ([number, number, Exclude<Dir, 'N'> | null] | [number, number, Exclude<Dir, 'N'>, true])[] {
  const chars = [...text];
  const cls = classes(chars);
  // (`own`: a character of its own direction in it, not only brackets given one)
  const runs: { d: Dir; a: number; b: number; own: boolean }[] = [];
  let at = 0;
  chars.forEach((ch, i) => {
    // (a paired bracket the paragraph's rule N0 gave a direction: bracketDirs)
    const given = cls[i] === 'N' ? brackets?.(at) : undefined;
    const d = given || cls[i], last = runs[runs.length - 1];
    if (last && last.d === d) { last.b = at + ch.length; last.own ||= !given; } else runs.push({ d, a: at, b: at + ch.length, own: !given });
    at += ch.length;
  });
  const out: { d: Dir; a: number; b: number; own: boolean }[] = [];
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i], prev = out[out.length - 1], next = runs[i + 1];
    if (r.d === 'N' && prev && next && prev.d === next.d && prev.d !== 'EN') { prev.b = next.b; prev.own ||= next.own; i++; continue; }
    if (prev && prev.d === r.d) { prev.b = r.b; prev.own ||= r.own; continue; }
    out.push({ ...r });
  }
  return out.map((x) => (x.d === 'N' ? [x.a, x.b, null] : x.own ? [x.a, x.b, x.d] : [x.a, x.b, x.d, true]));
}

/**
 * Levels for things in a row (characters, or a line's pieces) of these directions ('B' a tab: the
 * paragraph's own direction, which ends a stretch), in a paragraph running right to left (\`rtl\`) or
 * left to right: the Unicode Bidirectional Algorithm's rules W7, N1, N2, I1 and I2 for one
 * paragraph level. Digits after left-to-right letters (or at the start of a left-to-right
 * paragraph) are left to right; spaces and punctuation between two of one side take that side,
 * else the paragraph's.
 */
function levelsOf(dirs: readonly (Dir | 'B' | null)[], rtl: boolean, chars?: readonly string[], paired?: readonly boolean[]): number[] {
  const n = dirs.length;
  const d: (Dir | 'B')[] = dirs.map((x) => x ?? 'N');
  w7(d, rtl, paired);
  // N0: a pair of brackets takes one direction for both (given the characters: a line's pieces have none)
  if (chars) pairedBrackets(d, chars, rtl);
  // N1 and N2: neutrals take their sides' direction where both agree (digits counting as right to left), else the paragraph's
  const side = (x: Dir | 'B'): 'L' | 'R' | null => (x === 'L' ? 'L' : x === 'R' || x === 'EN' ? 'R' : x === 'B' ? (rtl ? 'R' : 'L') : null);
  // (each neutral's nearest side before and after it, found in one pass each way: a long run of spaces or punctuation is
  // not scanned again for each of its characters)
  const para: 'L' | 'R' = rtl ? 'R' : 'L';
  const before: ('L' | 'R')[] = new Array(n), after: ('L' | 'R')[] = new Array(n);
  for (let i = 0, p: 'L' | 'R' = para; i < n; i++) { before[i] = p; p = side(d[i]) ?? p; }
  for (let i = n - 1, q: 'L' | 'R' = para; i >= 0; i--) { after[i] = q; q = side(d[i]) ?? q; }
  const res: ('L' | 'R' | 'EN')[] = d.map((x, i) => {
    if (x === 'B') return para;
    if (x !== 'N') return x as 'L' | 'R' | 'EN';
    return before[i] === after[i] ? before[i] : para;
  });
  // I1 and I2
  return res.map((x) => (rtl ? (x === 'R' ? 1 : 2) : (x === 'R' ? 1 : x === 'EN' ? 2 : 0)));
}

/**
 * W7: digits after left-to-right letters (or the paragraph's start when it runs left to right) are L.
 * A piece `paired` has its direction from rule N0 only, which comes after W7: no letter here.
 */
function w7(d: (Dir | 'B')[], rtl: boolean, paired?: readonly boolean[]): void {
  let strong: 'L' | 'R' = rtl ? 'R' : 'L';
  for (let i = 0; i < d.length; i++) {
    if ((d[i] === 'L' || d[i] === 'R') && !paired?.[i]) strong = d[i] as 'L' | 'R';
    else if (d[i] === 'B') strong = rtl ? 'R' : 'L';
    else if (d[i] === 'EN' && strong === 'L') d[i] = 'L';
  }
}

/**
 * The direction rule N0 gives each paired bracket of a line's text (a tab, `\t`, ending a stretch),
 * by its offset in `text` (UTF-16): for laying out a line in pieces (dirChunks), which are cut before
 * the brackets can be paired, so the pieces are cut where the brackets' directions say.
 */
export function bracketDirs(text: string, rtl: boolean): Map<number, 'L' | 'R'> {
  const out = new Map<number, 'L' | 'R'>();
  const chars = [...text];
  if (!chars.some((ch) => BRACKETS[ch] || CLOSING.has(ch))) return out;
  const d: (Dir | 'B')[] = classes(chars).map((x, i) => (chars[i] === '\t' ? 'B' : x));
  w7(d, rtl);
  const was = d.slice();
  pairedBrackets(d, chars, rtl);
  let at = 0;
  chars.forEach((ch, i) => {
    if (was[i] === 'N' && (d[i] === 'L' || d[i] === 'R')) out.set(at, d[i] as 'L' | 'R');
    at += ch.length;
  });
  return out;
}

/**
 * Every bracket pair (Bidi_Paired_Bracket in the Unicode Character Database's BidiBrackets.txt, version
 * 16.0): opening, closing. All but two close with the character after them.
 */
const BRACKETS: Record<string, string> = Object.fromEntries([
  ...[0x28, 0x5b, 0x7b].map((c) => [c, c === 0x28 ? 0x29 : c + 2]),
  ...[
    0x0f3a, 0x0f3c, 0x169b, 0x2045, 0x207d, 0x208d, 0x2308, 0x230a, 0x2329, 0x2768, 0x276a, 0x276c, 0x276e, 0x2770, 0x2772, 0x2774,
    0x27c5, 0x27e6, 0x27e8, 0x27ea, 0x27ec, 0x27ee, 0x2983, 0x2985, 0x2987, 0x2989, 0x298b, 0x2991, 0x2993, 0x2995, 0x2997, 0x29d8,
    0x29da, 0x29fc, 0x2e22, 0x2e24, 0x2e26, 0x2e28, 0x2e55, 0x2e57, 0x2e59, 0x2e5b, 0x3008, 0x300a, 0x300c, 0x300e, 0x3010, 0x3014,
    0x3016, 0x3018, 0x301a, 0xfe59, 0xfe5b, 0xfe5d, 0xff08, 0xff5f, 0xff62,
  ].map((c) => [c, c + 1]),
  // (full-width [ ] and { }, and the square brackets with ticks, which pair by their shapes)
  [0xff3b, 0xff3d], [0xff5b, 0xff5d], [0x298d, 0x2990], [0x298f, 0x298e],
].map(([a, b]) => [String.fromCodePoint(a), String.fromCodePoint(b)]));
/** U+2329 and U+232A are canonically the same as U+3008 and U+3009, and pair with them (BD16). */
const canon = (ch: string) => (ch === '\u2329' ? '\u3008' : ch === '\u232A' ? '\u3009' : ch);
const CLOSING = new Map(Object.entries(BRACKETS).map(([a, b]) => [b, a]));

/**
 * Rule N0 of the Unicode Bidirectional Algorithm (UAX #9, 3.3.5, with the pairs found as BD16 finds
 * them: at most 63 open at once), for one paragraph level: each pair of brackets is given one
 * direction, the paragraph's when there is a letter of the paragraph's direction inside it, else the
 * other one's when there is one inside it and the text before the pair runs that way too, else the
 * paragraph's; a pair with no letter inside is left to the rules for spaces and punctuation. So
 * "(abc)" among Hebrew comes out as one pair of brackets, not two closing ones.
 */
function pairedBrackets(d: (Dir | 'B')[], chars: readonly string[], rtl: boolean): void {
  const pairs: [number, number][] = [], open: { ch: string; at: number }[] = [];
  for (let i = 0; i < d.length; i++) {
    if (d[i] === 'B') { open.length = 0; continue; }
    if (d[i] !== 'N') continue;
    const ch = chars[i];
    if (BRACKETS[ch]) {
      if (open.length === 63) break;
      open.push({ ch: canon(ch), at: i });
    } else {
      const opener = CLOSING.get(canon(ch));
      if (!opener) continue;
      for (let k = open.length - 1; k >= 0; k--) {
        if (open[k].ch !== opener) continue;
        pairs.push([open[k].at, i]);
        open.length = k;
        break;
      }
    }
  }
  pairs.sort((a, b) => a[0] - b[0]);
  const e: 'L' | 'R' = rtl ? 'R' : 'L';
  const strongOf = (x: Dir | 'B'): 'L' | 'R' | null => (x === 'L' ? 'L' : x === 'R' || x === 'EN' ? 'R' : null);
  for (const [a, b] of pairs) {
    let hasE = false, hasOther = false;
    for (let k = a + 1; k < b && !hasE; k++) {
      const s = strongOf(d[k]);
      if (s === e) hasE = true; else if (s) hasOther = true;
    }
    let to: 'L' | 'R' | null = null;
    if (hasE) to = e;
    else if (hasOther) {
      let before: 'L' | 'R' = e;
      for (let k = a - 1; k >= 0; k--) {
        if (d[k] === 'B') break;
        const s = strongOf(d[k]);
        if (s) { before = s; break; }
      }
      to = before;
    }
    if (to) d[a] = d[b] = to;
  }
}

/**
 * The order a line's pieces are seen in, left to right, as indices into \`dirs\` (each piece's
 * direction, in the text's order: R, L, EN, a tab 'B', or null for none of its own), for a
 * paragraph running right to left (\`rtl\`) or left to right; and each piece's level (odd: right to
 * left, as its letters are drawn). `paired`: the pieces whose direction is only their brackets' (dirChunks).
 */
export function visualOrder(dirs: readonly (Dir | 'B' | null)[], rtl: boolean, paired?: readonly boolean[]): { order: number[]; levels: number[] } {
  const levels = levelsOf(dirs, rtl, undefined, paired);
  return { order: byLevels(levels), levels };
}

/** Rule L2: the order things are seen in, from their levels: from the highest down to 1, each stretch at or above it turned round. */
function byLevels(levels: readonly number[]): number[] {
  const n = levels.length;
  const order = Array.from({ length: n }, (_, i) => i);
  // (the highest level by a loop: Math.max(...levels) spreads every level as an argument, too many for a long text)
  let top = 0;
  for (const l of levels) if (l > top) top = l;
  for (let lv = top; lv >= 1; lv--) {
    for (let i = 0; i < n;) {
      if (levels[order[i]] < lv) { i++; continue; }
      let j = i;
      while (j < n && levels[order[j]] >= lv) j++;
      const seg = order.slice(i, j).reverse();
      for (let k = i; k < j; k++) order[k] = seg[k - i];
      i = j;
    }
  }
  return order;
}

const MARK = /^[\p{Mn}\p{Me}]$/u;

/**
 * Combining marks (Hebrew points, Arabic harakat) turned round with right-to-left text put back
 * after their base letter, so each stays on its own letter when written in this order (UAX #9,
 * rule L3).
 */
function marksAfterBase(order: number[], chars: readonly string[], levels: readonly number[]): number[] {
  for (let i = 0; i < order.length; i++) {
    if (levels[order[i]] % 2 !== 1 || !MARK.test(chars[order[i]])) continue;
    let j = i;
    while (j < order.length && levels[order[j]] % 2 === 1 && MARK.test(chars[order[j]])) j++;
    // (the letter they go with comes right after them, turned round: it stood before them)
    if (j < order.length && levels[order[j]] % 2 === 1 && order[j] < order[j - 1]) {
      const run = [order[j], ...order.slice(i, j).reverse()];
      for (let k = 0; k < run.length; k++) order[i + k] = run[k];
    }
    i = j;
  }
  return order;
}

// ------------------------------------------------------------------ Arabic letters, joined

/**
 * Arabic letters' forms, from Unicode's own presentation forms (U+FE70 to U+FEFC): a letter's forms
 * stand together there, isolated, final, initial and medial (a letter joining on both sides) or
 * isolated and final (one joining only to the letter before it), each decomposing (NFKC) to the
 * letter; the four lam-alef ligatures likewise, as two forms each.
 */
interface Forms { isol: string; fina: string; init?: string; medi?: string }
let FORMS: Map<string, Forms> | null = null;
function forms(): Map<string, Forms> {
  if (FORMS) return FORMS;
  FORMS = new Map();
  scanForms(0xfe80, 0xfefc);
  // (Persian and Urdu letters: peh, tcheh, jeh, keheh, gaf, farsi yeh..., in Presentation Forms-A)
  scanForms(0xfb50, 0xfbb1);
  scanForms(0xfbd3, 0xfbe9);
  scanForms(0xfbfc, 0xfbff);
  return FORMS;
}
function scanForms(from: number, to: number): void {
  const FM = FORMS!;
  let c = from;
  while (c <= to) {
    const base = String.fromCharCode(c).normalize('NFKC');
    let k = 1;
    while (c + k <= to && String.fromCharCode(c + k).normalize('NFKC') === base) k++;
    const f = (i: number) => String.fromCharCode(c + i);
    if (!FM.has(base)) {
      if (k >= 4) FM.set(base, { isol: f(0), fina: f(1), init: f(2), medi: f(3) });
      else if (k >= 2) FM.set(base, { isol: f(0), fina: f(1) });
    }
    c += k;
  }
}

/** Marks drawn over or under a letter (harakat, shadda, superscript alef): seen through when joining. */
const TRANSPARENT = /[ؐ-ًؚ-ٰٟۖ-ۜ۟-۪ۤۧۨ-ۭ]/;
const TATWEEL = 'ـ';

/**
 * Arabic text with each letter in the form it takes beside its neighbours (initial, medial, final or
 * isolated) and lam followed by alef as one ligature; `widths` (each character's) go with them, a
 * ligature's being its two letters'. Other characters are left as they are.
 */
export function shapeArabic(chars: string[], widths: number[]): { chars: string[]; widths: number[] } {
  const fm = forms();
  const joinsAfter = (ch: string | undefined) => ch === TATWEEL || !!fm.get(ch ?? '')?.init;
  const joins = (ch: string | undefined) => ch === TATWEEL || fm.has(ch ?? '');
  const out: string[] = [], ws: number[] = [];
  const neighbour = (i: number, step: number) => {
    for (let k = i + step; k >= 0 && k < chars.length; k += step) if (!TRANSPARENT.test(chars[k])) return chars[k];
    return undefined;
  };
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i], f = fm.get(ch);
    if (!f) { out.push(ch); ws.push(widths[i] ?? 0); continue; }
    const before = neighbour(i, -1);
    const fromBefore = joinsAfter(before);
    // lam and an alef after it: one ligature
    if (ch === 'ل') {
      let j = i + 1;
      while (j < chars.length && TRANSPARENT.test(chars[j])) j++;
      const lig = fm.get(ch + (chars[j] ?? ''));
      if (lig && j < chars.length) {
        out.push(fromBefore ? lig.fina : lig.isol);
        ws.push((widths[i] ?? 0) + (widths[j] ?? 0));
        for (let k = i + 1; k < j; k++) { out.push(chars[k]); ws.push(widths[k] ?? 0); }
        i = j;
        continue;
      }
    }
    const toAfter = !!f.init && joins(neighbour(i, 1));
    out.push(fromBefore && toAfter ? f.medi! : fromBefore ? f.fina : toAfter ? f.init! : f.isol);
    ws.push(widths[i] ?? 0);
  }
  return { chars: out, widths: ws };
}

/**
 * Brackets and the like, which turn round in right-to-left text: pairs from the Unicode Character
 * Database's BidiMirroring.txt (brackets, guillemets, and the relations whose sense would reverse,
 * less-than or equal, element of, subset of).
 */
const MIRROR: Record<string, string> = (() => {
  const pairs = [
    '<>', '«»', '‹›', '＜＞',
    '≤≥', '≦≧', '≨≩', '≪≫', '≮≯', '≰≱', '≲≳', '≶≷', '≺≻', '≼≽', '⊂⊃', '⊄⊅', '⊆⊇', '⊊⊋', '⊏⊐', '⊑⊒', '∈∋', '∉∌', '∊∍', '⊢⊣', '⋖⋗', '⋘⋙', '⋚⋛',
  ];
  const m: Record<string, string> = {};
  for (const [a, b] of [...Object.entries(BRACKETS), ...pairs.map((p) => [...p])]) { m[a] = b; m[b] = a; }
  return m;
})();

/**
 * A piece of text in the order its characters are seen, left to right, as a canvas draws it with the
 * piece's direction (\`rtl\`: right to left), by the Unicode Bidirectional Algorithm at one level:
 * right-to-left letters turned round, numbers kept as they read, brackets among right-to-left
 * text turned, Arabic letters joined. For a PDF, which writes characters in the order given.
 * \`widths\` go with the characters.
 */
export function visualText(text: string, widths: number[], rtl = false): { text: string; widths: number[] } {
  if (!rtl && !hasRtl(text)) return { text, widths };
  const shaped = shapeArabic([...text], widths);
  const chars = shaped.chars, ws = shaped.widths;
  const levels = levelsOf(classes(chars), rtl, chars);
  const order = marksAfterBase(byLevels(levels), chars, levels);
  return {
    text: order.map((i) => (levels[i] % 2 === 1 ? MIRROR[chars[i]] ?? chars[i] : chars[i])).join(''),
    widths: order.map((i) => ws[i]),
  };
}

/**
 * A text every character of which runs right to left (`unicode-bidi: bidi-override` with `direction: rtl`), in the order
 * it is seen, left to right: Arabic joined in the order it is written, then all of it turned round, each accent still after
 * its letter and brackets mirrored (UAX #9, rules L2 to L4 with every level 1).
 */
export function forcedRtlText(text: string): string {
  const { chars } = shapeArabic([...text], []), levels = chars.map(() => 1);
  return marksAfterBase(byLevels(levels), chars, levels).map((i) => MIRROR[chars[i]] ?? chars[i]).join('');
}
