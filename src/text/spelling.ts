// The spelling check, with chemistry: rewritten from SI Assistant's spelling.py, with the same
// word lists. A word is spelled right if it is in any of (capitals don't matter):
//   - the English words of pyspellchecker (public/dict/english.txt, most common first);
//   - Adam Azman's Open Source Chemistry Dictionary (public/dict/chemistry.txt, CC BY 3.0 US);
//   - SI Assistant's chemistry word lists: lab words, NMR multiplicities, named reactions
//     (public/dict/lab-words.txt), and our own list of name-reaction surnames and everyday
//     words of synthesis (public/dict/name-reactions.txt);
//   - our own list of words of chemistry papers (public/dict/paper-words.txt), kept with the
//     chemistry words, so that a surname isn't offered before an everyday word (that, not Taft);
//   - units, the person's own dictionary, and the words ignored while the program is open;
//   - or it is a systematic name built from name pieces ("dichloromethane").
// Words that could be compound names or abbreviations are never underlined: words with digits,
// brackets, locants or Greek letters, capitalised abbreviations (THF, DMSO), and words made of
// element symbols and groups (MeCN, EtOAc, nBuLi, NaOtBu).

import { UNITS } from './chemtext';
import { trimChars } from './space-runs';
import { said } from '../error-text';

const MAX_ABBREVIATION = 6;
const MAX_SUGGESTIONS = 6;
/** Longer words get only one-letter-off suggestions (quick). */
const SLOW_SUGGESTIONS = 12;

const ABBREVIATION_ELEMENTS = new Set(`H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As
Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu
Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np
Pu Am D`.split(/\s+/));
const ABBREVIATION_GROUPS = new Set(`Me Et Pr Bu Pent Hex Ph Bn Tol Xyl Mes Cy Cp Ad Ar Het Vin Py R X Nu
Ac Bz Piv Ts Ms Tf Ns Bs Nf Tr Trt Boc Cbz Fmoc Alloc Troc Teoc PMB PMP DMB MOM MEM SEM
BOM THP TMS TES TBS TBDMS TIPS TBDPS HMDS TMP Bpin`.split(/\s+/));
/** Locants written in front of a group: nBu, iPr, tBu, cHex, pTol, secBu, tertBu. */
const LOCANTS = ['tert', 'sec', 'iso', 'neo', 'n', 'i', 's', 't', 'c', 'm', 'o', 'p'];
const LONGEST_UNIT = Math.max(...[...ABBREVIATION_ELEMENTS, ...ABBREVIATION_GROUPS].map((u) => u.length));

/** Made entirely of element symbols and groups (a group may have a locant in front)? Capitals matter. */
function madeOfUnits(word: string): boolean {
  if (!/^[A-Za-z]+$/.test(word)) return false;
  const n = word.length;
  const reach = [true, ...Array<boolean>(n).fill(false)];
  for (let i = 0; i < n; i++) {
    if (!reach[i]) continue;
    const starts: [number, boolean][] = [[i, false]];
    for (const loc of LOCANTS) if (word.startsWith(loc, i)) starts.push([i + loc.length, true]);
    for (const [at, afterLocant] of starts) {
      for (let size = 1; size <= Math.min(LONGEST_UNIT, n - at); size++) {
        const unit = word.slice(at, at + size);
        if (ABBREVIATION_GROUPS.has(unit) || (!afterLocant && ABBREVIATION_ELEMENTS.has(unit))) reach[at + size] = true;
      }
    }
  }
  return reach[n];
}

/** An abbreviation made of element symbols and groups, with two or more capitals (MeCN, EtOAc, nBuLi)? */
export function isAbbreviation(word: string): boolean {
  return [...word].filter((c) => c >= 'A' && c <= 'Z').length >= 2 && madeOfUnits(word);
}

const capitalInside = (w: string) => /[A-Z]/.test(w.slice(1));

/** Phosphine ligands named "…Phos" (XantPhos, Xantphos, SEGPHOS, CyJohnPhos, tBuXPhos, RuPhos). */
const PHOS_NAMES = new Set('xant nixant josi seg du dave brett john rock tang wal mandy tania trixie dal bippy dpe am chira x s q a c e g v'.split(' '));
export function isPhosLigand(word: string): boolean {
  const w = trimChars(word, "'’");
  if (w.length < 5 || w.slice(-4).toLowerCase() !== 'phos') return false;
  const head = w.slice(0, -4);
  if (PHOS_NAMES.has(head.toLowerCase()) || madeOfUnits(head)) return true;
  for (const name of PHOS_NAMES) {
    if (head.length <= name.length) continue;
    const found = name.length === 1 ? head[head.length - 1] === name.toUpperCase() : head.toLowerCase().endsWith(name);
    if (found && madeOfUnits(head.slice(0, -name.length))) return true;
  }
  return false;
}

/** Pieces of systematic names: a word made only of these is accepted. */
const NAME_FRAGMENTS = new Set(`mono di tri tetra penta hexa hepta octa nona deca bis tris tetrakis
meth eth prop but pent hex hept oct non dec cyclo iso neo sec tert
yl ylene ylidene ene yne ane anyl enyl ynyl oxy oxo hydroxy amino amido imino cyano
fluoro chloro bromo iodo iodin halo thio sulf sulfo sulfon sulfin sulfonyl sulfinyl sulfonate
phosph phospho phosphon phosphin phosphate boron boro borate silyl sila stann
ol one al ic ate ite ide ine amine amide imide imine nitrile oate oic ium ane
benz benzo phen phenyl naphth pyr pyrid pyrrol pyran furan thiophen thiazol oxazol
imidazol indol quinol quinolin morpholin piperidin piperazin pyrimid pyrazin pyrazol
triazol tetrazol carbazol azet oxet azep oxir aziridin
acet form carb carbox carbonyl carbamate carbamoyl acyl acetyl benzyl tosyl mesyl trifl
formyl vinyl allyl aryl alk propargyl homo nor per anhydr hydr hydro dehydro hydride
oxide aza oxa thia ether ester amin amid fluor chlor brom iod nitr ethan methan
anol anal anone enone enol enal diene triene idine idin aceto sil silane bor borane
pinacol epox lithium sodium potassium magnesium aluminum aluminium zinc copper cesium
caesium titanium tin boronic keto ketone dien trien ynon`.split(/\s+/));

function fragments(word: string): number {
  const n = word.length;
  if (n < 4) return 0;
  const best = [0, ...Array<number>(n).fill(-1)];
  for (let end = 1; end <= n; end++) {
    for (let start = Math.max(0, end - 12); start < end; start++) {
      if (best[start] >= 0 && NAME_FRAGMENTS.has(word.slice(start, end))) best[end] = Math.max(best[end], best[start] + 1);
    }
  }
  return Math.max(best[n], 0);
}

/** Made of name pieces: two or more (tetrahydrofuran), or one long one (tosyl), maybe with a final e. */
export function isSystematic(word: string): boolean {
  word = word.toLowerCase();
  if (word.endsWith('e') && word.length > 5 && fragments(word.slice(0, -1)) >= 1) return true;
  const n = fragments(word);
  return (n >= 2 && word.length >= 6) || (n === 1 && word.length >= 5);
}

const CHUNK = /[^\s/–—]+/g;
const URL = /^(?:https?:|www\.|doi[:.]|10\.\d)|:\/\/|@/i;
const LEAD = '([{"\'“‘«*';
// (￼: a footnote's mark, or a figure right after the word)
const TRAIL = ')]}"\'”’».,;:!?…*\ufffc';
const LATIN = /^[A-Za-zÀ-ɏ'’-]+$/;

function worthChecking(word: string): boolean {
  const core = trimChars(word, "'’");
  if (core.length < 2) return false;
  if (core === core.toUpperCase()) return core.length > MAX_ABBREVIATION; // THF, DMSO, HRMS
  if (!capitalInside(core)) return true;
  const rest = core.slice(1), head = core.slice(0, -1);
  if (core[0] === core[0].toLowerCase() && rest === rest.toUpperCase() && rest.length <= MAX_ABBREVIATION) return false; // mCPBA
  if (core.endsWith('s') && head === head.toUpperCase() && head.length <= MAX_ABBREVIATION) return false; // NMRs
  if (LOCANTS.some((l) => core.startsWith(l) && ABBREVIATION_GROUPS.has(core.slice(l.length)))) return false; // iPr, tBu
  return !isAbbreviation(core); // MeCN, EtOAc
}

/** A reference mark after a word: figures and note signs, with ranges and brackets (1; 1,2; 1–3; [4]; *). A charge or a power ends or starts with its sign instead. */
const MARK = /^(?![-–⁻])[\d,*†‡§¶⁰¹²³⁴-⁹⁻–\-[\]() ]+$/;
const RAISED_SIGN = /[⁰¹²³⁴-⁹⁻]/;

/** Three-letter symbols that take a power: dsp3, and the squares of statistics (rms², obs²). */
const POWERED: ReadonlySet<string> = new Set(['dsp', 'rms', 'obs']);
/** Is a word long enough to be checked with figures against it? A shorter one is a unit, a hybridization or a symbol with its power (cm3, Csp3, dsp3). */
const markedWord = (w: string) => w.length > 3 || (w.length === 3 && w === w.toLowerCase() && !POWERED.has(w));

/** The text with a reference mark against the end of a word or its punctuation (superscript figures) as spaces, so the word before it is checked as if it stood alone. */
function withoutMarks(text: string, raised?: (i: number) => boolean): string {
  const up = (i: number) => !!raised?.(i) || RAISED_SIGN.test(text[i]);
  let out = '', from = 0;
  for (const m of text.matchAll(/(\p{L}+)[.,;:!?)”’"]*/gu)) {
    const at = m.index! + m[0].length;
    if (at >= text.length || !up(at) || !markedWord(m[1]) || up(at - 1)) continue;
    let end = at;
    while (end < text.length && up(end)) end++;
    const mark = text.slice(at, end);
    // (a charge, a unit's power or more of a name after the figures: not a mark)
    if (!MARK.test(mark) || /[-–⁻]$/.test(mark) || /^[\p{L}\p{N}]/u.test(text.slice(end, end + 2))) continue;
    out += text.slice(from, at) + ' '.repeat(end - at);
    from = end;
  }
  return out + text.slice(from);
}

/** Where the words to check are: [start, end] of each word or part of a hyphenated word. */
export function checkSpans(text: string): [number, number][] {
  const out: [number, number][] = [];
  for (const m of text.matchAll(CHUNK)) {
    const chunk = m[0], start = m.index!;
    if (URL.test(chunk)) continue;
    let lo = 0, hi = chunk.length;
    while (lo < hi && LEAD.includes(chunk[lo])) lo++;
    while (hi > lo && TRAIL.includes(chunk[hi - 1])) hi--;
    let word = chunk.slice(lo, hi);
    for (const ending of ["'s", '’s']) if (word.endsWith(ending)) { word = word.slice(0, -2); hi -= 2; }
    if (!word || !LATIN.test(word)) continue; // digits, brackets, Greek letters, symbols
    const parts = word.split(/(-)/);
    if (parts.filter((_, k) => k % 2 === 0).some((p) => p.length <= 1)) continue; // N-, O-, n-, t-
    let pos = start + lo;
    parts.forEach((piece, k) => {
      if (k % 2 === 0 && worthChecking(piece)) out.push([pos, pos + piece.length]);
      pos += piece.length;
    });
  }
  return out;
}

/** A suggestion in the capitals of the word it replaces. */
export function matchCase(suggestion: string, original: string): string {
  if (original.length > 1 && original === original.toUpperCase()) return suggestion.toUpperCase();
  if (original[0] && original[0] === original[0].toUpperCase() && original[0] !== original[0].toLowerCase()) return suggestion[0].toUpperCase() + suggestion.slice(1);
  return suggestion;
}

/** The longest word corrections are looked for. */
const MOST_LETTERS = 64;

const LETTERS = "abcdefghijklmnopqrstuvwxyz'";

function edits1(word: string): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i <= word.length; i++) {
    const a = word.slice(0, i), b = word.slice(i);
    if (b) out.add(a + b.slice(1));
    if (b.length > 1) out.add(a + b[1] + b[0] + b.slice(2));
    for (const c of LETTERS) {
      if (b) out.add(a + c + b.slice(1));
      out.add(a + c + b);
    }
  }
  out.delete(word);
  return out;
}

/** The word lists, as text (one word per line; "#" lines are comments). */
export interface WordLists { english: string; chemistry: string; lab: string }

const lines = (text: string) => text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

/** The form a word is looked up in (and stored in the person's lists): without apostrophes at its ends, a curly apostrophe made straight, in lower case. */
const lookupKey = (word: string): string => trimChars(word, "'’").replace(/’/g, "'").toLowerCase();

export class Speller {
  /** English words, by how common they are (0 is the most common). */
  private english = new Map<string, number>();
  private chemistry = new Set<string>();
  private lab = new Set<string>();
  private units = new Set(UNITS.map((u) => u.toLowerCase()));
  /** The person's own dictionary, and words ignored while the program is open (lower case). */
  personal = new Set<string>();
  ignored = new Set<string>();
  private cache = new Map<string, boolean>();

  constructor(lists: WordLists) {
    lines(lists.english).forEach((w, i) => { const k = w.toLowerCase(); if (!this.english.has(k)) this.english.set(k, i); });
    for (const w of lines(lists.chemistry)) this.chemistry.add(w.toLowerCase());
    for (const w of lines(lists.lab)) this.lab.add(w.toLowerCase());
  }

  setPersonal(words: Iterable<string>): void {
    const next = new Set([...words].map(lookupKey));
    // (the same words again, from another editor: what each has checked stays good)
    if (next.size === this.personal.size && [...next].every((w) => this.personal.has(w))) return;
    this.personal = next;
    this.cache.clear();
  }

  ignore(word: string): void {
    if (this.ignored.has(lookupKey(word))) return;
    this.ignored.add(lookupKey(word));
    this.cache.clear();
  }

  private own(w: string): boolean {
    return this.lab.has(w) || this.personal.has(w) || this.ignored.has(w) || this.units.has(w);
  }

  private listed(w: string): boolean {
    return this.own(w) || this.chemistry.has(w) || this.english.has(w);
  }

  /** Is the word known (capitals don't matter)? */
  known(word: string): boolean {
    const w = lookupKey(word);
    let hit = this.cache.get(w);
    if (hit === undefined) {
      hit = this.listed(w) || ['s', 'es'].some((s) => w.endsWith(s) && this.listed(w.slice(0, -s.length))) || isSystematic(w);
      if (this.cache.size > 50000) this.cache.clear();
      this.cache.set(w, hit);
    }
    return hit;
  }

  /** Is the word (as written) spelled right? Known, a "…Phos" ligand, or joined from known words (ChemDraw, TopSpin). */
  accepts(word: string): boolean {
    if (this.known(word) || isPhosLigand(word)) return true;
    if (!capitalInside(word)) return false;
    const core = trimChars(word, "'’");
    let parts: string[] = core.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+/g) ?? [];
    if (parts.length < 2 || parts.join('') !== core) return false;
    if (LOCANTS.includes(parts[0])) parts = parts.slice(1);
    let words = 0;
    for (const p of parts) {
      if (p === p.toUpperCase() && p.length <= MAX_ABBREVIATION) continue; // IR, X
      if (ABBREVIATION_ELEMENTS.has(p) || ABBREVIATION_GROUPS.has(p)) continue; // Ru, Bu, Me
      if (p.length < 3 || !this.known(p)) return false;
      words++;
    }
    return words >= 1;
  }

  /**
   * [start, end] of every misspelled word in a text. `raised` says which characters are superscripts:
   * a word with one against it (an author's mark, Smithᵃ) is right when the word without it is, and
   * wrong only in the part that is.
   */
  misspelled(text: string, raised?: (i: number) => boolean): [number, number][] {
    text = withoutMarks(text, raised);
    return checkSpans(text).filter(([s, e]) => !this.accepts(text.slice(s, e))).flatMap(([s, e]): [number, number][] => {
      const parts: [number, number][] = [];
      for (let i = s, from = s; raised && i < e; i++) {
        if (i + 1 < e && raised(i + 1) === raised(i)) continue;
        // (a mark of a letter or two is no word)
        if (!raised(i) || i + 1 - from > 2) parts.push([from, i + 1]);
        from = i + 1;
      }
      if (parts.length === 1 && parts[0][0] === s && parts[0][1] === e) return parts;
      return raised ? parts.filter(([a, b]) => worthChecking(text.slice(a, b)) && !this.accepts(text.slice(a, b))) : [[s, e]];
    });
  }

  /** Up to n likely corrections, in the word's capitals: own lists first, then common English words, then chemistry words. */
  suggestions(word: string, n = MAX_SUGGESTIONS): string[] {
    const low = word.toLowerCase();
    // (longer than any word in the lists: thousands of tries, each as long as it, for nothing)
    if (low.length > MOST_LETTERS) return [];
    const near = edits1(low);
    const rank = (set: Iterable<string>) => {
      const own: string[] = [], eng: string[] = [], chem: string[] = [];
      for (const w of set) {
        if (this.own(w)) own.push(w);
        else if (this.english.has(w)) eng.push(w);
        else if (this.chemistry.has(w)) chem.push(w);
      }
      return { own: own.sort(), eng: eng.sort((a, b) => this.english.get(a)! - this.english.get(b)!), chem: chem.sort() };
    };
    let r = rank(near);
    if (!r.own.length && !r.eng.length && !r.chem.length && low.length <= SLOW_SUGGESTIONS) {
      const far = new Set<string>();
      for (const w of near) for (const x of edits1(w)) far.add(x);
      r = rank(far);
    }
    return [...r.own, ...r.eng, ...r.chem].slice(0, n).map((w) => matchCase(w, word));
  }
}

let loading: Promise<Speller | null> | null = null;

/** How long after the word lists could not be read the next check asks for them again. */
export const SPELLER_RETRY_MS = 30000;

/** The speller, with its word lists read the first time it is needed (null if they can't be read). */
export function loadSpeller(base = './dict/'): Promise<Speller | null> {
  loading ??= (async () => {
    try {
      const get = async (f: string) => {
        const r = await fetch(base + f);
        if (!r.ok) throw said`${f}: ${r.status}`;
        return r.text();
      };
      const [english, chemistry, lab, names, papers] = await Promise.all([get('english.txt'), get('chemistry.txt'), get('lab-words.txt'), get('name-reactions.txt'), get('paper-words.txt')]);
      return new Speller({ english, chemistry: `${chemistry}\n${papers}`, lab: `${lab}\n${names}` });
    } catch (e) {
      console.warn('The spelling check could not read its word lists:', e);
      return null;
    }
  })();
  // a failure is not kept: the next call tries again (a network that was down a moment ago may be back)
  const attempt = loading;
  void attempt.then((got) => { if (!got && loading === attempt) loading = null; });
  return attempt;
}
