// Number Compounds: a bold number under each structure, in the order a reader meets them,
// following the arrows of a scheme (starting materials before products), else left to right
// and top to bottom. Structures drawn as reagents over an arrow get none.

import { ignoresType } from '../warnings/control';
import { polymerForm, polymerKeyMols, steadyOrder, type PolymerForm } from './polymer-smiles';
import type { Doc } from '../model';
import type { Vec } from '../geom';
import type { Measure } from '../editor/arrange';
import { isStepArrow, itemFinder, plainMeasure, reactionSteps, schemeItems, type Item } from './reaction';
import { compoundLabels, textsUnder, type TextsUnder } from './scheme-layout';
import { readingOrder } from './scheme-arrange';
import { plainText } from '../richtext';
import { drawnOutMolfile, toMolfile, type MolfileOptions } from './molfile';
import { REPEAT_ATOM_CAP, timesIn, visibleRepeatGroups, withoutIons, type RepeatGroup } from './polymer';
import { flagOwners } from './chiral-flag';
import { SMALL_FORMULAS } from './small-formulas';
import { isFormula } from '../text/chemtext';
import { captionSpecies, groupedIonFragments, groupedIons, chargeWithRepeats, speciesSmiles, type Species } from './species';
import { differentIsomers, leftOutStereo } from './left-out-stereo';

/** How compound IDs count: 1, 2, 3; 1a, 1b, 1c; a, b, c; A, B, C; i, ii, iii; I, II, III. */
export type IdStyle = 'numbers' | 'letters' | 'lower' | 'upper' | 'roman' | 'ROMAN';

export interface NumberOptions {
  /** The first number (for a, b, c and i, ii, iii: 1 is a or i). */
  start: number;
  /** How they count (1, 2, 3 unless given). */
  style?: IdStyle;
  /** Letters after one number (1a, 1b, 1c…): the same as style 'letters'. */
  letters?: boolean;
  /** Text before and after each ID, such as "S" and "" for S1, S2. */
  prefix?: string;
  suffix?: string;
  /** Leave structures that have a number already as they are (else they are numbered again). */
  keep?: boolean;
  /** A new number goes above a yield or other text already under its structure, which moves down (else below that text). */
  above?: boolean;
  /** Number reagents drawn above or below arrows too. */
  reagents?: boolean;
  /**
   * The same structure gets the same ID: a key for a structure (its canonical SMILES), given
   * its atoms. Structures with the same key share an ID; without it each gets its own.
   */
  keyOf?: (atoms: number[]) => string | undefined;
  /** Captions that read as numbers but are other text (a yield), which stay: their structures get a number of their own. */
  notNumbers?: ReadonlySet<number>;
}

/** a, b, … z, aa, ab, … for 1, 2, … 26, 27, 28. */
export function letterId(n: number): string {
  let out = '';
  // (no letters for an endless number: Infinity / 26 is Infinity, and the loop would never end)
  if (!Number.isFinite(n)) return out;
  for (let k = Math.max(1, Math.floor(n)); k > 0; k = Math.floor((k - 1) / 26)) out = String.fromCharCode(97 + ((k - 1) % 26)) + out;
  return out;
}

/**
 * Roman numerals in lower case: 1 is i, 4 is iv, 14 is xiv. Past MMMCMXCIX (ROMAN_MOST), which the
 * usual seven letters can't write, the number in digits: counting out a trillion m's would never end
 * (a caption numbered 10¹² gives the next number to start from).
 */
export function romanId(n: number): string {
  let k = Math.max(1, Math.floor(n)), out = '';
  if (!(k <= ROMAN_MOST)) return Number.isFinite(k) ? String(k) : '';
  for (const [v, r] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as [number, string][]) {
    while (k >= v) { out += r; k -= v; }
  }
  return out;
}

/** The value of a roman numeral (either case), or null. */
export function fromRoman(text: string): number | null {
  const t = text.trim().toLowerCase();
  if (!/^[ivxlcdm]+$/.test(t)) return null;
  const val: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
  let n = 0;
  for (let i = 0; i < t.length; i++) {
    const v = val[t[i]], next = val[t[i + 1]] ?? 0;
    n += v < next ? -v : v;
  }
  return romanId(n) === t ? n : null;
}

/** The k-th ID (k from 0) counting from `start` in a style. */
export function idText(style: IdStyle, start: number, k: number, prefix = '', suffix = ''): string {
  const n = start + k;
  const core = style === 'letters' ? `${start}${letterId(k + 1)}`
    : style === 'lower' ? letterId(n)
    : style === 'upper' ? letterId(n).toUpperCase()
    : style === 'roman' ? romanId(n)
    : style === 'ROMAN' ? romanId(n).toUpperCase()
    : String(n);
  return prefix + core + suffix;
}

const isRoman = (style: IdStyle): boolean => style === 'roman' || style === 'ROMAN';

/** What Number Compounds offers to start at: the next number in the style, or i again when roman numerals can't write it. */
export const startText = (style: IdStyle, next: number): string => (style === 'letters' ? String(next) : idText(style, isRoman(style) && next > ROMAN_MOST ? 1 : next, 0));

/**
 * `count` new IDs counting on from `start` in a style, skipping any `inUse`; null when roman
 * numerals run out (past MMMCMXCIX, where Number Compounds stops too).
 */
export function newIds(style: IdStyle, start: number, count: number, inUse: ReadonlySet<string>, prefix = '', suffix = ''): string[] | null {
  const out: string[] = [];
  // (each number in use is skipped once, so this many are always enough)
  for (let k = 0, most = count + inUse.size; k < most && out.length < count; k++) {
    if (isRoman(style) && start + k > ROMAN_MOST) return null;
    const t = idText(style, start, k, prefix, suffix);
    if (!inUse.has(t)) out.push(t);
  }
  return out;
}

/** Where to start, read from what was typed: 3, c or iii (as fits the style). */
export function parseIdStart(text: string, style: IdStyle): number | null {
  const n = idStart(text.trim(), style);
  // (a number past a billion isn't a start: far past it, counting on is no longer exact, two
  // compounds getting one ID, and at 310 digits it never ends; nor is a roman numeral past MMMCMXCIX)
  if (n === null || !Number.isSafeInteger(n) || n > ID_START_MOST) return null;
  // (nor is 0 for a, b, c or i, ii, iii, which start at a and i: 0 would give a twice, then b; 1a, 1b may be 0a, 0b)
  if (n < 1 && style !== 'numbers' && style !== 'letters') return null;
  return isRoman(style) && n > ROMAN_MOST ? null : n;
}
/** The largest place Number Compounds starts counting from: start + count stays exact far beyond it. */
export const ID_START_MOST = 1e9;
/** The largest roman numeral written with the usual seven letters: MMMCMXCIX. */
export const ROMAN_MOST = 3999;
function idStart(t: string, style: IdStyle): number | null {
  if (/^\d+$/.test(t)) return Number(t);
  if (style === 'roman' || style === 'ROMAN') return fromRoman(t);
  if ((style === 'lower' || style === 'upper') && /^[a-z]+$/i.test(t)) {
    let n = 0;
    for (const ch of t.toLowerCase()) n = n * 26 + (ch.charCodeAt(0) - 96);
    return n;
  }
  return null;
}

export interface NumberPlan {
  /** For each structure, in order: its number, and the caption that already holds one (to change), or where a new one goes (its top centre), with the texts standing `under` the structure already, a yield say. `drop`: the other numbers of a salt whose ions had one each. `salt`: the atoms of all its ions. */
  labels: { item: Item; text: string; caption?: number; at: Vec; under?: TextsUnder; drop?: number[]; salt?: number[] }[];
  /** The last number counted to (start, plus one for each new ID after the first). */
  last: number;
}

/** What a chemist puts before a number for the compound's form: (±)-1, (R)-2, rac-3, ent-4. */
const ID_FORM = /^(?:\([^()\s]{1,7}\)|rac|ent|epi|cis|trans|syn|anti|meso|exo|endo)[-‐‑–]/;
/** An ID without the compound's form before it, or brackets round it: (±)-1 and (1) are 1. */
const bareId = (text: string): string => { const t = text.trim().replace(ID_FORM, ''); return /^\([^()\s]+\)$/.test(t) ? t.slice(1, -1) : t; };
/** Single letters before a number that make a formula, not an ID: H2, N2, O2, F2, I2, P4, S8, C60. */
// duplicate-ok: the names with a single letter only (C60 and N3 too), where pretty.ts lists formulas to write with subscripts
const FORMULA_LETTER = new Set(['H2', 'D2', 'N2', 'N3', 'O2', 'O3', 'F2', 'I2', 'I3', 'P4', 'S8', 'C60', 'C70']);

/**
 * Does a short text read as a compound's ID: 1, 2a, 3a', S1, (±)-4, a, B, iv, or one with this
 * numbering's own text before and after it? A yield or a condition (95%, rt, 2 h, H2) does not.
 */
export function readsAsId(text: string, prefix = '', suffix = ''): boolean {
  let t = text.trim();
  if (prefix && t.startsWith(prefix) && t.length > prefix.length) t = t.slice(prefix.length);
  if (suffix && t.endsWith(suffix) && t.length > suffix.length) t = t.slice(0, -suffix.length);
  t = bareId(t);
  if (/^\d+(?:[a-z]{0,2}|[A-Z])['′″]*$/.test(t)) return true;
  if (/^(?:[A-Z]|SI|SM|IM|TS|INT|Int)[-‐‑–]?\d+[a-z]?['′″]*$/.test(t)) return !FORMULA_LETTER.has(t);
  if (/^[A-Za-z]['′″]*$/.test(t)) return true;
  // (roman numerals to 49, those made of i, v and x: cm and mm are lengths)
  return /^(?:[ivx]+|[IVX]+)$/.test(t) && fromRoman(t) !== null;
}

/** Letters after a number that make it a time, an amount or a concentration as easily as an ID: 2h, 5d, 30s, 1M, 2eq. */
const UNIT = /^(?:[hdsmgMNKV]|eq|hr|mg|kg|mm|cm|nm|ee|er|dr|de|rt)$/;

/**
 * Is this short text, which reads as an ID, one of the drawing's IDs? A bare number may be a yield
 * (95), a number with a unit's letter a time or a concentration (2h, 1M), and a letter an atom or a
 * unit (O, M). Such a text counts only where it fits: a number to 9, a number or letter among the first ones
 * this numbering gives (`count` structures from `start`) or beside another structure's, 2h where there
 * is a 2a too. Any other form (2a, S1, (±)-4, iv) is an ID by itself.
 */
function fitsIds(text: string, others: string[], opts: NumberOptions, count: number): boolean {
  const t = bareId(text);
  const near = (n: number, all: (number | null)[], least: number) => (n >= opts.start && n < opts.start + count) || n <= least
    || all.some((k) => k !== null && k !== n && Math.abs(k - n) < count);
  if (/^\d+$/.test(t)) return near(Number(t), others.map((o) => { const m = /^(\d+)[a-z]?$/.exec(bareId(o)); return m && Number(m[1]); }), Math.max(9, count));
  const unit = /^(\d+)([A-Za-z]{1,2})$/.exec(t);
  if (unit && UNIT.test(unit[2])) return others.some((o) => { const m = /^(\d+)([A-Za-z]{1,2})$/.exec(bareId(o)); return !!m && m[1] === unit[1] && !UNIT.test(m[2]); });
  if (/^[A-Za-z]$/.test(t)) {
    const upper = t < 'a';
    const place = (o: string) => (/^[A-Za-z]$/.test(o) && o < 'a' === upper ? o.toLowerCase().charCodeAt(0) - 96 : null);
    const roman = fromRoman(t);
    return near(place(t)!, others.map((o) => place(bareId(o))), count) || (roman !== null && (roman <= count || others.some((o) => { const b = bareId(o); return b.length > 1 && fromRoman(b) !== null; })));
  }
  return true;
}

/** The caption under a structure that is its number: one tied to it as its label first, else one that reads as an ID and fits the drawing's others (`others`). */
function numberOf(doc: Doc, captions: Item[], opts: NumberOptions, others: string[], count: number): Item | undefined {
  const cap = (l: Item) => doc.captions.get(l.caption!)!;
  return captions.find((l) => cap(l).attach?.role === 'label')
    ?? captions.find((l) => {
      const text = plainText(cap(l).runs).trim();
      if (!readsAsId(text, opts.prefix, opts.suffix)) return false;
      // (one written with this numbering's own text round it is an ID whatever it holds)
      return ((opts.prefix || opts.suffix) && !readsAsId(text)) || fitsIds(text, others, opts, count);
    });
}

/**
 * Drawn ions grouped as one salt get one number: each ion's item by the item the number goes under
 * (the largest). A salt is ions of both charges that add up to none, one of them the only one of its
 * sign (2 Na+ and SO4 2−), in the innermost group that holds them; a group with a reaction arrow in
 * it is a scheme, whose cations and anions are compounds of their own.
 */
function saltLeaders(doc: Doc, structures: Item[]): Map<Item, Item[]> {
  const byGroup = new Map<number, Item[]>();
  const charge = new Map<Item, number>();
  const paths = new Map<Item, number[]>();
  let found: RepeatGroup[] | undefined;
  const repeats = () => (found ??= withoutIons(visibleRepeatGroups(doc)));
  for (const it of structures) {
    // (a numbered repeat group's charges as many times as it says)
    const q = chargeWithRepeats(doc, it.atoms, repeats);
    let path: number[] = [];
    for (const id of it.atoms) {
      const a = doc.atoms.get(id)!;
      if (a.grp !== undefined && !path.length) path = a.grpPath?.length ? a.grpPath : [a.grp];
    }
    charge.set(it, q);
    paths.set(it, path);
    if (q) for (const g of path) byGroup.set(g, [...(byGroup.get(g) ?? []), it]);
  }
  const schemes = schemeGroups(doc);
  const out = new Map<Item, Item[]>();
  const seen = new Set<Item>();
  for (const it of structures) {
    if (seen.has(it)) continue;
    let salt = [it];
    if (charge.get(it)) for (const g of [...paths.get(it)!].reverse()) {
      const ions = byGroup.get(g)!;
      if (ions.length < 2 || schemes.has(g) || ions.some((x) => seen.has(x))) continue;
      const drawn = ions.map((x) => charge.get(x)!), one = (qs: number[]) => { const plus = qs.filter((q) => q > 0).length; return qs.reduce((t, q) => t + q, 0) === 0 && (plus === 1 || qs.length - plus === 1); };
      // (with the ions typed beside them, where the drawn ones alone don't add up: a dication with one chloride drawn and one typed)
      if (!one(drawn) && !one([...drawn, ...typedIons(doc, ions.flatMap((x) => x.atoms), repeats()).filter((x) => x.path.includes(g)).map((x) => x.q)])) continue;
      salt = [...ions].sort((p, q) => q.atoms.length - p.atoms.length);
      break;
    }
    for (const x of salt) seen.add(x);
    out.set(salt[0], salt);
  }
  return out;
}

/** The numbers to give the structures among `atoms` (all of them when empty). */
export function planNumbers(doc: Doc, m: Measure, atoms: Set<number>, opts: NumberOptions): NumberPlan {
  const bond = doc.style.bondLength;
  const items = schemeItems(doc, m);
  const steps = reactionSteps(doc, items);
  // (the ions of a grouped salt are one structure here, whichever of them a step or the selection names)
  const salts = saltLeaders(doc, items.filter((it) => it.atoms.length));
  const leader = new Map<Item, Item>();
  for (const [lead, all] of salts) for (const it of all) leader.set(it, lead);
  const item = itemFinder(items);
  const find = (ref: string) => { const it = item(ref); return it && (leader.get(it) ?? it); };
  // reagents drawn as structures over arrows
  const reagents = new Set<Item>();
  if (!opts.reagents) for (const { roles } of steps) for (const ref of [...roles.above, ...roles.below]) { const it = find(ref); if (it?.atoms.length) reagents.add(it); }
  let structures = [...salts.keys()].filter((it) => !reagents.has(it));
  if (atoms.size) structures = structures.filter((it) => salts.get(it)!.some((x) => x.atoms.some((a) => atoms.has(a))));

  // order: reading order, but a product never before its starting materials
  const reading = readingOrder(structures, bond);
  const rank = new Map(reading.map((it, i) => [it, i]));
  const before = new Map<Item, Set<Item>>(reading.map((it) => [it, new Set<Item>()]));
  for (const { roles } of steps) {
    const rs = roles.reactants.map(find).filter((x): x is Item => !!x && rank.has(x));
    const ps = roles.products.map(find).filter((x): x is Item => !!x && rank.has(x));
    for (const p of ps) for (const r of rs) if (r !== p) before.get(p)!.add(r);
  }
  const order: Item[] = [];
  const done = new Set<Item>();
  while (order.length < reading.length) {
    const ready = reading.filter((it) => !done.has(it) && [...before.get(it)!].every((r) => done.has(r)));
    // a loop (a catalytic cycle): carry on from the first not yet numbered
    const next = ready[0] ?? reading.find((it) => !done.has(it))!;
    order.push(next);
    done.add(next);
  }

  const under = compoundLabels(items, doc, bond);
  const textsOf = (it: Item) => salts.get(it)!.flatMap((x) => under.get(x) ?? []);
  const standing = textsUnder(items, doc, bond);
  const numbers = new Map<Item, Item>();
  const texts = new Map([...salts.keys()].map((it) => [it, textsOf(it).map((l) => plainText(doc.captions.get(l.caption!)!.runs).trim())]));
  // (a text kept as it is, though it reads as a number: the salt's other numbers go all the same)
  const keptText = new Map<Item, Item>();
  const isKept = (l: Item) => !!opts.notNumbers?.has(l.caption!);
  for (const it of salts.keys()) {
    const others = [...texts].flatMap(([x, ts]) => (x === it ? [] : ts));
    const n = numberOf(doc, textsOf(it), opts, others, salts.size);
    if (n && isKept(n)) keptText.set(it, n);
    // (a yield kept as it is, 95, may stand over the structure's number, 3a; a salt's other numbers go, as below)
    const own = n && isKept(n) ? salts.get(it)!.length > 1 ? undefined : numberOf(doc, textsOf(it).filter((l) => !isKept(l)), opts, others, salts.size) : n;
    if (own) numbers.set(it, own);
  }
  // (ions numbered one by one before they were grouped: the salt keeps one of their numbers, the rest go)
  const more = new Map<Item, Item[]>();
  for (const [it, ions] of salts) {
    const one = numbers.get(it) ?? (opts.keep ? undefined : keptText.get(it));
    if (!one || ions.length < 2) continue;
    const others = [...texts].flatMap(([x, ts]) => (x === it ? [] : ts));
    const rest = ions.map((x) => numberOf(doc, (under.get(x) ?? []).filter((l) => !isKept(l)), opts, others, salts.size)).filter((l): l is Item => !!l && l !== one);
    if (rest.length) more.set(it, rest);
  }
  const out: NumberPlan['labels'] = [];
  const style: IdStyle = opts.style ?? (opts.letters ? 'letters' : 'numbers');
  // (a salt's key is all its ions': the chloride and the bromide of one cation are two compounds)
  const key = (it: Item) => {
    const ks = salts.get(it)!.map((x) => opts.keyOf?.(x.atoms));
    return ks.every((k) => k) ? joinKeys(ks as string[]) : undefined;
  };
  // the same structure, the same ID: labels that stay come first (those kept, and those of the
  // structures not numbered now), so a copy elsewhere takes its ID and no new one is given twice
  const given = new Map<string, string>();
  // (a text kept as it is may be a number all the same: it isn't given to another structure too)
  const taken = new Set([...(opts.notNumbers ?? [])].flatMap((id) => { const c = doc.captions.get(id); return c ? [plainText(c.runs).trim()] : []; }));
  const now = new Set(order);
  for (const it of [...(opts.keep ? order : []), ...[...salts.keys()].filter((x) => !now.has(x))]) {
    const had = numbers.get(it);
    if (!had) continue;
    const text = plainText(doc.captions.get(had.caption!)!.runs).trim();
    taken.add(text);
    for (const l of more.get(it) ?? []) taken.add(plainText(doc.captions.get(l.caption!)!.runs).trim());
    const k = key(it);
    if (k && !given.has(k)) given.set(k, text);
  }
  let next = 0;
  const fresh = () => {
    let t: string;
    do t = idText(style, opts.start, next++, opts.prefix, opts.suffix); while (taken.has(t));
    return t;
  };
  for (const it of order) {
    const had = numbers.get(it);
    if (opts.keep && had) continue;
    const k = key(it);
    let text = k ? given.get(k) : undefined;
    if (text === undefined) { text = fresh(); if (k) given.set(k, text); }
    // (a yield or other text just under the structure stays, and a new number goes below it)
    // (under a number that stays, the texts below it make room if the row's numbers are lined up lower)
    const all = standing(it, new Set([...(had ? [had.caption!] : []), ...(more.get(it)?.map((l) => l.caption!) ?? [])]));
    const stack = !had || (all && all.box.y1 >= had.box.y2) ? all : undefined;
    out.push({ item: it, text, caption: had?.caption, at: { x: (it.box.x1 + it.box.x2) / 2, y: ((had ? undefined : stack)?.box.y2 ?? it.box.y2) + 0.3 * bond }, ...(stack ? { under: stack } : {}), ...(more.has(it) ? { drop: more.get(it)!.map((l) => l.caption!) } : {}), ...(salts.get(it)!.length > 1 ? { salt: salts.get(it)!.flatMap((x) => x.atoms) } : {}) });
  }
  return { labels: out, last: opts.start + Math.max(0, next - 1) };
}

/** A text that Number Compounds would replace, or remove (`to` empty), though it may be something else than a compound's number. */
export interface NumberConflict {
  caption: number;
  /** The atoms of the structure it stands under (of a salt, all its ions'). */
  atoms: number[];
  from: string;
  to: string;
  /** Has a yield in it, or is a plain number from 10 to 100 that isn't bold and nobody linked, which is as likely a yield without its % sign. */
  maybeYield: boolean;
}

/**
 * The texts a plan would change that may not be compound numbers, to ask about before any is replaced (the maintainer,
 * 2026-12-23, #1754): each one nobody linked to its structure as its ID label, and a linked one that says more than an ID
 * (3a, 85%). A linked label that is only an ID is renumbered: Number Compounds and Add ID Label link each one they write.
 */
export function numberConflicts(doc: Doc, plan: NumberPlan, opts: Pick<NumberOptions, 'prefix' | 'suffix'> = {}): NumberConflict[] {
  const out: NumberConflict[] = [];
  const look = (caption: number, atoms: number[], to: string) => {
    const c = doc.captions.get(caption)!, from = plainText(c.runs).trim();
    if (from === to) return;
    const linked = c.attach?.role === 'label';
    if (linked && (readsAsId(from) || readsAsId(from, opts.prefix, opts.suffix))) return;
    const maybeYield = from.includes('%') || (!linked && /^(?:[1-9]\d|100)$/.test(from) && !c.runs.every((r) => r.bold || !r.text.trim()));
    out.push({ caption, atoms, from, to, maybeYield });
  };
  for (const l of plan.labels) {
    if (l.caption !== undefined) look(l.caption, l.salt ?? l.item.atoms, l.text);
    for (const id of l.drop ?? []) look(id, l.salt ?? l.item.atoms, '');
  }
  return out;
}

/**
 * Ask about every text that may not be a number (`ask`, as numberConflicts gives them: those to keep, null when canceled) until
 * the plan with the answers changes none that wasn't asked about: a yield kept over a number, 95 over 3a, leaves 3a to ask about.
 */
export async function askedConflicts(conflicts: (notNumbers: Set<number>) => NumberConflict[], ask: (list: NumberConflict[]) => Promise<Set<number> | null>): Promise<Set<number> | null> {
  const keep = new Set<number>(), asked = new Set<number>();
  // bounded: each round asks about texts that no round before it did
  for (;;) {
    const list = conflicts(keep).filter((c) => !asked.has(c.caption));
    if (!list.length) return keep;
    const kept = await ask(list);
    if (!kept) return null;
    for (const c of list) asked.add(c.caption);
    for (const id of kept) keep.add(id);
  }
}

/** What parts the keys of a salt's ions in wholeKey. */
const ION_JOIN = ' . ';

/** The charge a piece of SMILES has: the sum of its bracket atoms' (OpenSMILES, 3.1.4: +, -, +2, ++, before an atom map). */
const smilesCharge = (s: string): number => {
  let q = 0;
  for (const [, sign, n] of s.matchAll(/([+-])(\d+|\+*|-*)(?::\d+)?\]/g)) q += (sign === '+' ? 1 : -1) * (/^\d/.test(n) ? Number(n) : 1 + n.length);
  return q;
};

/** What parts a structure's SMILES in its key from what its drawing says of its isomer (leftOutStereo): cisplatin and transplatin have one SMILES. */
const ISOMER = ' isomer ';
/** The ion of a salt that such a note is about: its largest. */
const mainIon = (ions: readonly string[]): string => ions.reduce((a, b) => (b.length > a.length ? b : a));

/**
 * A key's ions, when it is of a salt: every piece of it has a charge of its own. Any other key is one: the SMILES
 * of a metal complex has its ligands as pieces too (ethylene, benzene, PPh3; cyclopentadienide, an ion by its charged
 * carbon), and the free ligand is another compound than its complex. (A carbanion is an ion like any other with an
 * alkali metal, NaCp or n-BuLi, and so is cyanide.)
 */
const ionsOf = (key: string): string[] => key.split(ION_JOIN).flatMap((k) => {
  const [smiles, isomer] = k.split(ISOMER), ions = saltIons(smiles), main = mainIon(ions);
  return ions.length > 1 && isomer ? ions.map((s) => (s === main ? s + ISOMER + isomer : s)) : ions.length > 1 ? ions : [k];
});
const saltIons = (key: string): string[] => {
  if (key.includes(' ')) return [key];
  const parts = key.split('.'), alkali = parts.every((s) => smilesCharge(s) <= 0 || /^\[(?:Li|Na|K|Rb|Cs)\+\]$/.test(s));
  const ion = (s: string) => smilesCharge(s) !== 0 && (alkali || !/\[(?:\d+)?[cC]H?\d*-\d*\]/.test(s.replace(/^\[C-\]#N$|^N#\[C-\]$/, '')));
  return parts.length > 1 && parts.every(ion) ? parts : [key];
};

/**
 * One key for a structure of these keys, in the same order however it was drawn. A salt drawn with an ionic
 * bond has one key for all its ions, [Cl-].[Na+], and is the salt of the same ions grouped. (Not one with a
 * stereo group after its SMILES, whose atom numbers count through all its ions.)
 */
const joinKeys = (keys: readonly string[]): string => keys.flatMap(ionsOf).sort().join(ION_JOIN);

/** Can the ions (or the whole structures) of these two keys be the same one? Two of one SMILES are, unless both drawings say which isomer it is and they differ. */
const sameIon = (p: string, q: string): boolean => {
  const [a, x] = p.split(ISOMER), [b, y] = q.split(ISOMER);
  return a === b && !differentIsomers(x, y);
};

/**
 * Can structures with these keys be one compound? The same one, or an ion drawn alone and a grouped salt
 * of it (the counterion may be left out of a drawing).
 */
const mayBeOne = (p: string, q: string): boolean => {
  if (p === q) return true;
  const a = p.split(ION_JOIN), b = q.split(ION_JOIN);
  // (each ion of one salt with one of the other's)
  if (a.length === b.length) { const left = [...b]; return a.every((x) => { const i = left.findIndex((y) => sameIon(x, y)); if (i >= 0) left.splice(i, 1); return i >= 0; }); }
  const [one, salt] = a.length < b.length ? [a, b] : [b, a];
  return one.length === 1 && salt.some((x) => sameIon(one[0], x));
};

/**
 * The structure each item is part of for comparing labels, as lists of atoms: itself, or every ion of the
 * grouped salt it is in, by the rule Number Compounds numbers salts by (saltLeaders), so that the salts of a
 * scheme grouped as one figure stay compounds of their own.
 */
export function saltParts(doc: Doc, items: Item[]): Map<Item, number[][]> {
  const out = new Map<Item, number[][]>();
  for (const salt of saltLeaders(doc, items.filter((it) => it.atoms.length)).values()) {
    const parts = salt.map((x) => x.atoms);
    for (const it of salt) out.set(it, parts);
  }
  return out;
}

/** The key of a structure in these parts (saltParts), from each part's own (structureKeys): those that could be read, or undefined when none could. */
export function partsKey(keys: ReadonlyMap<number, string>, parts: readonly number[][] | undefined): string | undefined {
  return joinKeys((parts ?? []).flatMap((p) => keys.get(p[0]) ?? [])) || undefined;
}

/** The most keys of which every set is looked at. */
const EXACT_KEYS = 14;
/** The keys in groups of which none can be one with a key of another group (mayBeOne). */
function keyGroups(keys: readonly string[]): string[][] {
  const left = new Set(keys), out: string[][] = [];
  for (const first of left) {
    left.delete(first);
    const group = [first];
    for (const k of group) for (const x of left) if (mayBeOne(k, x)) { group.push(x); left.delete(x); }
    out.push(group);
  }
  return out;
}
/** The size of the largest set of these keys that all differ from each other (labelClashes). */
function mostApart(keys: readonly string[]): number {
  let most = 0;
  const go = (rest: readonly string[], got: number): void => {
    most = Math.max(most, got);
    // bounded: at most EXACT_KEYS keys, each with it or without it, and no further than could beat the best
    for (let i = 0; i < rest.length && got + rest.length - i > most; i++) go(rest.slice(i + 1).filter((x) => !mayBeOne(rest[i], x)), got + 1);
  };
  go(keys, 0);
  return most;
}

/**
 * Labels that clash: the same ID under structures that are not the same compound. Takes each
 * label's caption, text and the key of its structure (canonical SMILES; none when it couldn't be read), and
 * gives the captions to warn about with the text to show.
 */
export function labelClashes(labels: { caption: number; text: string; key?: string }[]): Map<number, string> {
  const byText = new Map<string, { caption: number; key?: string }[]>();
  for (const l of labels) {
    const t = l.text.trim();
    if (!t) continue;
    byText.set(t, [...(byText.get(t) ?? []), l]);
  }
  const out = new Map<number, string>();
  for (const [t, ls] of byText) {
    // (a structure that couldn't be read has no key, and is left out rather than guessed at)
    const known = ls.filter((l) => l.key);
    const all = [...new Set(known.map((l) => l.key!))];
    const keys = new Set(all.filter((k) => all.some((x) => !mayBeOne(k, x))));
    if (keys.size < 2) continue;
    // (an ion drawn alone and a salt that holds it are one of the structures counted, and so are two drawings of which only one shows the isomer)
    const told = (k: string) => (k.includes(ION_JOIN) ? 2 : 0) + (k.includes(ISOMER) ? 1 : 0), byTold = (keys: string[]) => [...keys].sort((x, y) => told(y) - told(x));
    // (as many as all differ from each other, counted from either end: Na+, Cl− and K+ are three, and still are beside a NaCl)
    const apart = (keys: string[]) => keys.reduce<string[]>((got, k) => (got.some((x) => mayBeOne(k, x)) ? got : [...got, k]), []).length;
    // (every set looked at where few can be one with each other; no more than a sentence's number hangs on it where many can)
    const count = Math.max(2, keyGroups(all).reduce((t, g) => t + (g.length <= EXACT_KEYS ? mostApart(g) : Math.max(apart(byTold(g)), apart(byTold(g).reverse()))), 0));
    for (const l of known) out.set(l.caption, `The label “${t}” is used for ${count} different structures.`);
  }
  return out;
}

/** The chemistry engine's analysis of molfiles (ChemClient.analyze), as far as structure keys need it. */
export type AnalyzeMols = (mols: { molblock: string; map: number[] }[]) => Promise<{ results: { smiles?: string; error?: string; engineFailed?: true }[] }>;

/** What a structure's drawing says of its isomer that its SMILES leaves out, '' for nothing. */
function isomerDrawn(doc: Doc, f: Set<number>, flagOwners: MolfileOptions['flagOwners'], groups: RepeatGroup[]): string {
  try { return leftOutStereo(drawnOutMolfile(doc, f, { files: true, flagOwners }, groups).molblock); } catch { return ''; }
}

/**
 * Each structure's key for "the same structure, the same ID" (Number Compounds, Add ID Label, the
 * ID label check): its canonical SMILES (with stereo), by atom. Structures the engine can't read
 * have none. An undefined group (R1, Ar, a label that can't be read) is a "*" in SMILES whatever
 * it is, so each group is given a number, shared by all the structures keyed together and written
 * as its "*" atom's isotope ([1*], [2*]): a structure with R1 is then not the same as one with R2,
 * while copies, and the same group written in another label (OR1 and O–R1), still are.
 * `genericKeys`: shared by calls whose keys are compared (two drawings), so R1 is the same number in both.
 * An ion typed as text and grouped with a structure is one of its salt's, as a drawn one is. Isomers that SMILES
 * can't tell apart (cis and trans on a metal, allenes, biaryls) have different keys where their drawings say so.
 * `compared`: the keys are for labelClashes and pastedLabelClashes, which can also take a drawing that doesn't show
 * which isomer it is as either one; otherwise such a drawing has the key of the first one.
 */
export async function structureKeys(doc: Doc, frags: Iterable<Set<number>>, analyze: AnalyzeMols, genericKeys = new Map<string, number>(), compared = false): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  // (numbered repeat groups drawn out, so CH3–[CH2]4–CH3 is keyed as hexane, never as the propane
  // drawn; one too large to draw out has no key, as its one unit would be another compound)
  // (with the drawn and/or stereo groups and the Rac or Rel flag, so a racemate's key is not its
  // enantiomer's: the engine's SMILES of it is a CXSMILES naming its group, &1)
  // (whose structure each flag is beside, worked out once for them all, not again for each structure)
  const owners = flagOwners(doc);
  const groups = visibleRepeatGroups(doc);
  const list: Set<number>[] = [];
  const mols: { molblock: string; map: number[] }[] = [];
  // (where each structure's molfiles start in `mols`, and for a polymer what each one's key says besides its SMILES)
  const mine: { from: number; groups?: string[]; isomer: string; form?: PolymerForm | null }[] = [];
  for (const f of frags) {
    if (!f.size) continue;
    const ex = drawnOutMolfile(doc, f, { genericKeys, enhanced: true, flagOwners: owners }, groups);
    if (ex.repeatLeft) continue;
    list.push(f);
    // (a polymer is keyed with the atoms that repeat, so CH3–[CH2CH2]n–CH3 isn't butane)
    const form = polymerForm(doc, [...f], [], groups, owners, { genericKeys }), poly = form && polymerKeyMols(form);
    mine.push({ from: mols.length, ...(poly ? { groups: poly.map((p) => p.groups) } : {}), isomer: poly ? '' : isomerDrawn(doc, f, owners, groups), form });
    if (poly) for (const p of poly) mols.push({ molblock: p.mol, map: [] });
    else mols.push({ molblock: ex.molblock, map: ex.map });
  }
  if (!mols.length) return out;
  // (the counterions written as text beside them, read by the engine too: an acetate typed OAc− has
  // the key of one that is drawn, whatever order its atoms are in here)
  const repeats = withoutIons(groups), schemes = schemeGroups(doc), end = mols.length, typed = new Map<Species, number>();
  const ionsBeside = list.map((f) => textIons(doc, f, schemes, repeats));
  for (const sp of ionsBeside.flat()) if (!typed.has(sp)) { typed.set(sp, mols.length); mols.push({ molblock: toMolfile(doc, [], '', { species: [{ graph: sp.graph, x: 0, y: 0 }] }).molblock, map: [] }); }
  // (one with many repeat groups has them numbered the same way whatever order they were drawn in; the drawing is read above, before the wait)
  // (no answer from the engine is no key, as below: never one that goes by how it was drawn)
  const many = mine.filter((x) => x.form);
  try {
    const steady = await Promise.all(many.map((x) => steadyOrder(x.form!, async (list) => (await analyze(list.map((molblock) => ({ molblock, map: [] })))).results.map((r) => { if (r.engineFailed) throw new Error(r.error); return r.error ? null : r.smiles ?? null; }))));
    many.forEach((x, i) => {
      if (!steady[i]) return;
      const [its] = polymerKeyMols(x.form!, steady[i]);
      mols[x.from] = { molblock: its.mol, map: [] };
      x.groups = [its.groups];
    });
  } catch { return out; }
  const res = await analyze(mols).catch(() => null);
  // (an ion with a number before it, 2 Cl−, is as many ions; one the engine can't read is as it is written)
  const ionKeys = (sp: Species): string[] => { const r = res?.results[typed.get(sp)!]; return r?.smiles && !r.error ? (/[|*]/.test(r.smiles) ? [r.smiles] : r.smiles.split('.')) : [speciesSmiles(sp)]; };
  const isomers = new Map<string, string[]>();
  list.forEach((f, i) => {
    const { from, groups: said, isomer } = mine[i], got = (res?.results ?? []).slice(from, mine[i + 1]?.from ?? end).map((r) => (r.error ? '' : r.smiles ?? ''));
    if (!got.length || got.includes('')) return;
    const key = said ? got.map((s, k) => `${s} |${said[k]}|`).sort()[0] : got[0];
    let which = isomer;
    if (isomer && !compared) {
      const ion = mainIon(saltIons(key)), known = isomers.get(ion) ?? [], same = known.findIndex((x) => !differentIsomers(x, isomer));
      if (same < 0) isomers.set(ion, [...known, isomer]);
      which = same < 0 ? (known.length ? isomer : '') : same ? known[same] : '';
    }
    // (a counterion written as a text box and grouped with the structure belongs to the compound as
    // much as one drawn out does: two salts of one cation are not the same compound, and so may
    // carry the same ID only where their counterions agree too. They go in as its ions, in the same
    // place a drawn counterion's key takes, so the salt is the salt whichever way it was drawn and
    // the ion drawn alone may still carry its number)
    const ions = ionsBeside[i].flatMap(ionKeys);
    const whole = joinKeys([which ? key + ISOMER + which : key, ...ions]);
    for (const a of f) out.set(a, whole);
  });
  return out;
}

/** The groups a thing is in, outermost first. */
const groupsOf = (x: { grp?: number; grpPath?: number[] }): number[] => (x.grpPath?.length ? x.grpPath : x.grp !== undefined ? [x.grp] : []);

/** The groups that are schemes: those with a reaction arrow in them, whose cations and anions are compounds of their own. */
function schemeGroups(doc: Doc): Set<number> {
  const out = new Set<number>();
  for (const r of doc.arrows.values()) if (r.grp !== undefined && isStepArrow(doc, r)) for (const g of groupsOf(r)) out.add(g);
  return out;
}

/** An ion typed as a text box in a group: the groups it is in, its charge with each unit of the numbered repeat groups it stands in, and how many of it that is. */
interface TypedIon { path: number[]; q: number; times: number; sp: Species }
function typedIons(doc: Doc, atoms: Iterable<number>, repeats: readonly RepeatGroup[]): TypedIon[] {
  return groupedIons(doc, atoms).flatMap((c) => {
    const sp = captionSpecies(doc, c);
    if (!sp?.charge) return [];
    const times = repeats.length ? timesIn(repeats, plainMeasure(doc).captionBox(c)) : 1;
    return [{ path: groupsOf(c), q: sp.charge * times, times, sp }];
  });
}

/**
 * The counterions of a structure that are written as text boxes grouped with it, by the same rule as
 * drawn ones (saltLeaders): those of the innermost group that holds an ion of the other sign, never of
 * a scheme. With more than one structure of its sign in that group, only where they all make one salt
 * (two sodiums and a sulfate); else nothing says whose the ions are, and each keeps its own key.
 * None for a structure with no charge of its own: a neutral compound grouped with a scheme or a
 * figure keeps its own number, as a drawn ion beside one does (species.ts groupedIonFragments).
 */
function textIons(doc: Doc, atoms: ReadonlySet<number>, schemes: ReadonlySet<number>, repeats: readonly RepeatGroup[]): Species[] {
  const chargeOf = (ids: Iterable<number>): number => chargeWithRepeats(doc, ids, repeats);
  const pathOf = (ids: Iterable<number>): number[] => { for (const id of ids) { const a = doc.atoms.get(id); if (a?.grp !== undefined) return groupsOf(a); } return []; };
  const q = chargeOf(atoms);
  if (!q) return [];
  const typed = typedIons(doc, atoms, repeats);
  if (!typed.length) return [];
  // (one inside a numbered repeat group's brackets is there for each unit: 2 Cl− in a group labeled 2)
  const each = (texts: TypedIon[]): Species[] => texts.flatMap((x) => Array.from({ length: Math.min(x.times, REPEAT_ATOM_CAP) }, () => x.sp));
  const drawn = groupedIonFragments(doc, new Set(atoms)).map((f) => ({ path: pathOf(f), q: chargeOf(f) }));
  for (const g of [...pathOf(atoms)].reverse()) {
    if (schemes.has(g)) return [];
    const texts = typed.filter((x) => x.path.includes(g)), all = [{ q }, ...drawn.filter((x) => x.path.includes(g)), ...texts];
    const like = all.filter((x) => Math.sign(x.q) === Math.sign(q)).length, others = all.length - like;
    if (!others) continue;
    if (all.reduce((n, x) => n + x.q, 0) === 0 && (like === 1 || others === 1)) return each(texts);
    // (one structure whose ions don't add up, a dication with one chloride written: they are its own all the same)
    return like === 1 ? each(texts) : [];
  }
  return [];
}

/**
 * The key of a structure that may be a salt of several drawn ions (structureKeys has one for each):
 * its ions' keys together, in the same order however they were drawn, so a chloride is not the same
 * as another chloride. Undefined when one of them has none.
 */
export function wholeKey(doc: Doc, keys: ReadonlyMap<number, string>, atoms: Iterable<number>): string | undefined {
  const seen = new Set<number>();
  const parts: string[] = [];
  for (const a of atoms) {
    if (seen.has(a)) continue;
    const k = keys.get(a);
    if (k === undefined) return undefined;
    parts.push(k);
    for (const x of doc.fragmentOf(a)) seen.add(x);
  }
  return parts.length ? joinKeys(parts) : undefined;
}

/** The number in a compound label (2 in "2", "2a" or "(±)-2"), if it has one; a formula under a structure, CF4 or CCl4, has none.
 *  H2, N2, O2 and O3 have, as ID labels may be numbered N1, N2. */
export function labelNumber(text: string): number | null {
  const t = text.trim(), id = /^(?:[HNO]2|O3)$/.test(t) || (/^[A-Z]{0,2}\d{1,4}[a-z]{0,2}$/.test(t) && !SMALL_FORMULAS.has(t));
  const m = !id && (SMALL_FORMULAS.has(t) || isFormula(t)) ? null : /(\d+)[a-z]?\s*$/.exec(text.trim());
  // (a number past ID_START_MOST is no compound number: counting on from 10⁴⁰ or 310 digits
  // (Infinity) can't give a new ID, and Number Compounds and Add ID Label would never stop looking)
  const n = m ? Number(m[1]) : NaN;
  return Number.isSafeInteger(n) && n <= ID_START_MOST ? n : null;
}

/** The next free compound number in a drawing: one more than the largest already under a structure. */
export function nextNumber(doc: Doc, m: Measure): number {
  const items = schemeItems(doc, m);
  let max = 0;
  for (const caps of compoundLabels(items, doc, doc.style.bondLength).values()) {
    for (const c of caps) { const k = labelNumber(plainText(doc.captions.get(c.caption!)!.runs)); if (k !== null) max = Math.max(max, k); }
  }
  return max + 1;
}

/** Each compound label in a drawing with the structures (the atoms of each of their ions, saltParts) it is under; captions marked to ignore warnings are left out. */
function labelledStructures(doc: Doc, m: Measure): Map<string, number[][][]> {
  const out = new Map<string, number[][][]>();
  const items = schemeItems(doc, m), labels = compoundLabels(items, doc, doc.style.bondLength);
  if (!labels.size) return out;
  const parts = saltParts(doc, items);
  for (const [it, caps] of labels) {
    for (const c of caps) {
      const cap = c.caption === undefined ? undefined : doc.captions.get(c.caption);
      const text = cap && !ignoresType(cap, 'structure.label-reused') ? plainText(cap.runs).trim() : '';
      // (only labels with a compound number, 2, 2a or (±)-2: a short caption such as "Me" or "rt" is no label to warn about)
      if (text && labelNumber(text) !== null && it.atoms.length) out.set(text, [...(out.get(text) ?? []), parts.get(it)!]);
    }
  }
  return out;
}

/**
 * The compound labels a drawing about to be pasted (`src`, measured with `mSrc`) shares with the drawing it goes into
 * where the structures under them are different compounds (their keys, structureKeys, differ), in
 * the pasted drawing's order. A label under the same compound on both sides is fine; a structure
 * that can't be read is left out rather than guessed at.
 */
export async function pastedLabelClashes(doc: Doc, src: Doc, m: Measure, mSrc: Measure, analyze: AnalyzeMols): Promise<string[]> {
  // (the pasted drawing first: most pastes carry no labels, and the drawing here isn't looked at then)
  const pasted = labelledStructures(src, mSrc);
  if (!pasted.size) return [];
  const here = labelledStructures(doc, m);
  const shared = [...pasted.keys()].filter((t) => here.has(t));
  if (!shared.length) return [];
  // (a salt's grouped ions as one compound, as the label check here has them: each ion keyed, then compared together)
  const frags = (side: Map<string, number[][][]>) => shared.flatMap((t) => side.get(t)!).flat().map((atoms) => new Set(atoms));
  // (one numbering of R groups for both, so R1 here and R1 pasted are the same group)
  const generic = new Map<string, number>();
  const [hereKeys, pastedKeys] = await Promise.all([structureKeys(doc, frags(here), analyze, generic, true), structureKeys(src, frags(pasted), analyze, generic, true)]);
  return shared.filter((t) => {
    const a = here.get(t)!.flatMap((s) => partsKey(hereKeys, s) ?? []), b = pasted.get(t)!.flatMap((s) => partsKey(pastedKeys, s) ?? []);
    // (an ion drawn alone beside a salt may be NaBr's, and the salt is NaCl all the same: a salt is compared with the salts there are)
    const like = (k: string) => { const salts = a.filter((x) => x.includes(ION_JOIN)); return k.includes(ION_JOIN) && salts.length ? salts : a; };
    return a.length > 0 && b.some((k) => !like(k).some((x) => mayBeOne(x, k)));
  });
}
