// A few plain grammar and style checks for the Spelling and Grammar pane, kept to the ones that
// are nearly always right so they don't nag over chemistry: a word written twice ("the the"),
// two spaces between words, a space before a full stop or comma, "a" before a vowel sound or
// "an" before a consonant, and a sentence starting with a small letter. Text that a chemist
// writes on purpose (n-BuLi, p-TsOH, mL, e.g., i.e., et al.) is left alone.

import { notAfter } from '../regex-behind';

/** What each check finds. */
export const GRAMMAR_KINDS = ['repeated', 'spaces', 'space-before', 'article', 'small-letter'] as const;
export type GrammarKind = (typeof GRAMMAR_KINDS)[number];

export interface GrammarIssue {
  kind: GrammarKind;
  start: number;
  end: number;
  message: string;
  /** What to put instead (none when the person has to choose). */
  fix?: string;
}

/** The hyphens a word can be written with: the plain one, the hyphen, the non-breaking hyphen and the en dash (as in chemtext.ts). */
const HYPHEN = /[\u002d\u2010\u2011\u2013]/gu;

/** Words "an" goes before though they start with a consonant letter, and "a" before though they start with a vowel. */
const AN_WORDS = /^(?:hour|honou?r|honest|heir|NMR|RNA|HPLC|HRMS|MS\b|FTIR|ESI|LC|X-ray|SN[12]|SEM|STM|HMBC|HSQC|NOE|NOESY|IR|MRI|R[- ]?group|F\b|H\b|L\b|M\b|N\b|R\b|S\b|X\b)/;
const A_WORDS = /^(?:uni|us[aeu]|ubi|ut[ei]|ur[aeio]|eu|one(?:drive|note)?\b|once|ewe|U[.-]|UV|US\b)/i;
/** un- before a stem starting with i, said "un" (unidentified); any other uni- is said "you" (unit, unidentate). */
const UN_I = /^un(?:ideal|identif|idiom|ignit|illumin|illustr|imagin|impair|imped|implement|import|impos|impregn|impress|improv|incorporat|indent|index|infect|influenc|inform|inhabit|inhibit|initiat|inject|inspect|inspir|instal|instruct|insulat|insur|integrat|intelligi|intend|intent|interest|interpret|interrupt|intuitiv|invit|involv|iodinat|ironed|irradiat|isolat|isomeri[sz]|issued|italic|itemi)/i;
/** Abbreviations read as a word ("a MOF") or letter by letter ("an MOF"), so either article is left; and unionized, which is union-ized or un-ionized. */
const EITHER = /^(?:(?:MOF|HOF|MIL|HOMO|LUMO|SOMO|SUMO|NASA|NATO|HATU|HEPES|MIDA|MOPS|MES|MALDI|NOESY|ROESY|RAFT|ROMP|FRET|FISH|SAM|SAR|SIM|SIMS|SMILES|SMARTS|SQUID|LASER|LASSO|LED|HAT|SET|MOM|MEM|NICS|SAXS|SERS|HAADF|RAM|ROM|REACH|SHELX[A-Z]*|SADABS|SALEN)s?(?![\p{L}])|unioni[sz])/u;
/**
 * Symbols of elements and groups and short formulas, read letter by letter or as the name they stand for ("an Fe salt" or
 * "a Fe salt", "an N2 atmosphere" or "a N2 atmosphere"), and words heard both ways (a herb, a ylide, a Ugi reaction).
 */
const SYMBOL_OR_NAME = /^(?:(?!SN\d)[FHLMNRSX][A-Z]?\d|H(?:Cl|Br|F|I|CN)(?!\p{L})|H-bond|Re(?![\p{Ll}-])|(?:Ag|Au|Eu|Fe|Fmoc|He|Hf|Hg|Ho|La|Li|Lu|Me|Mg|Mn|Mo|Ms|Na|Nb|Nd|Ni|Ns|Ne|Rb|Rf|Rh|Ru|Sb|Sc|Se|Si|Sm|Sn|Sr|Xe)(?!\p{Ll})|[Yy]n(?:e(?!\p{Ll})|[aoy-])|[Yy]lid|[Hh](?:erb(?!ert)|istoric|\u03bd)|Ugi(?!\p{Ll}))/u;
/**
 * Others said either way: capitals with a vowel after a letter whose name starts with one ("a FASTA", "an MRI"), small letters
 * without a vowel ("an sp³", "a mL"), and formulas and symbols with a capital inside ("an SiMe₂", "a NaCl").
 */
const READ_EITHER_WAY = /^(?:[FHLMNRSX][B-DF-HJ-NP-TV-Z]*[AEIOU][A-Z]*(?![\p{Ll}])|[b-df-hj-np-tv-xz]+(?!\p{Ll})|(?![AEIO])\p{Lu}\p{Ll}+\p{Lu})/u;
/** Locants said with a consonant first: a p-tolyl, a t-butyl (not m-, n-, N- and s-, said "an em" or "a meta"). */
const PARA_OR_TERT = /^[pt]-\p{L}/u;
/** Vowel sounds at the start of a word (ASCII, accented Latin including Å, Angstrom sign, and Greek vowel letters). */
const VOWEL_START = /^[aeiouàáâãäåæèéêëìíîïòóôõöøùúûüαεηιουω\u212b]/iu;
/** Words after a full stop that don't start a sentence. */
const ABBREVIATIONS = /(?:\b(?:e\.g|i\.e|etc|et al|vs|cf|approx|ca|Fig|Figs|Eq|Eqs|Ref|Refs|No|Vol|ed|eds|Dr|Prof|Mr|Ms|Mrs|St|aq|equiv|min|h|mL|mmol|mol|calcd|Anal|obsd|resp|ppm|conc|satd?|soln|temp|Tab|Chem|Soc|Am|J|Org|Lett|Angew|Int|Ed|Engl|Nat|Sci|Commun|Rev|Acc|Res|Synth|Catal)\.)$/;

/** Grammar and style problems in a paragraph's text, in order. */
export function grammarIssues(text: string): GrammarIssue[] {
  const out: GrammarIssue[] = [];
  // a word twice ("the the"), not numbers ("10 10") or words that can be doubled ("had had", "that that")
  // (read word by word, a word being its letters in any alphabet with their accents: \b knows only
  // a to z, so "thé hé" had "hé" twice, and a pattern tried from every such place in a long word took minutes)
  let was: { word: string; end: number } | null = null;
  for (const m of text.matchAll(/[\p{L}\p{M}\d_]+/gu)) {
    const word = m[0], w = word.toLowerCase(), end = m.index! + word.length;
    if (!was || was.word.toLowerCase() !== w || /[\d_]/.test(word) || !/^\s+$/.test(text.slice(was.end, m.index!))) { was = { word, end }; continue; }
    if (!['had', 'that', 'is', 'do', 'bye', 'very'].includes(w) && (word.length > 1 || w === 'a')) out.push({ kind: 'repeated', start: was.end, end, message: `“${was.word}” twice`, fix: '' });
    // (a word three times is one pair)
    was = null;
  }
  // two or more spaces between words
  for (const m of text.matchAll(/(\S)( {2,})(?=\S)/g)) {
    const start = m.index! + 1;
    out.push({ start, end: start + m[2].length, kind: 'spaces', message: 'More than one space between words', fix: ' ' });
  }
  // a space before a full stop, comma, semicolon or colon (not "…" or a decimal like " .5")
  for (const m of text.matchAll(/(\p{L})( +)([.,;:])(?=\s|$)/gu)) {
    const start = m.index! + m[1].length;
    out.push({ start, end: start + m[2].length, kind: 'space-before', message: `Space before “${m[3]}”`, fix: '' });
  }
  // "a" or "an" before the wrong sound
  // (not after a letter, hyphen, digit or closing bracket: the A of "Figure 1A" or "(4)A" is a label)
  for (const m of text.matchAll(notAfter(/(a|an|A|An)\s+([\p{L}][\p{L}\d\u002d\u2010\u2011\u2013]*)/gu, /[\p{L}\d)\]\u002d\u2010\u2011\u2013]/u))) {
    // (a word written with a hyphen of another kind is read as one with a plain hyphen: X‑ray is X-ray)
    const art = m[1], next = m[2].replace(HYPHEN, '-');
    // a capital A inside a sentence is a label ("Compound A is", "Ring A of"), not the article
    if (art === 'A' && !startsSentence(text, m.index!)) continue;
    if (EITHER.test(next) || SYMBOL_OR_NAME.test(next) || (READ_EITHER_WAY.test(next) && !AN_WORDS.test(next) && !PARA_OR_TERT.test(next))) continue;
    if (/^[A-Z]{2,}/.test(next) && !AN_WORDS.test(next)) {
      // an abbreviation said letter by letter: "an FTIR", "a DFT study" go by the letter's sound
      const vowelSound = /^[AEFHILMNORSX]/.test(next);
      if (vowelSound === (art.toLowerCase() === 'an')) continue;
      out.push(articleIssue(m.index!, art, vowelSound));
      continue;
    }
    const vowel = AN_WORDS.test(next) || UN_I.test(next) || (VOWEL_START.test(next) && !A_WORDS.test(next));
    if (vowel === (art.toLowerCase() === 'an')) continue;
    // one letter on its own ("a b"), and words that are not English ("a la") are left
    if (next.length < 2) continue;
    out.push(articleIssue(m.index!, art, vowel));
  }
  // a sentence starting with a small letter (after ". " or "? " or "! "), but not after an abbreviation or before a chemistry prefix
  for (const m of text.matchAll(/([.!?])(\s+)(\p{Ll}\p{L}*)/gu)) {
    const before = text.slice(Math.max(0, m.index! - 12), m.index! + 1);
    if (m[1] === '.' && ABBREVIATIONS.test(before)) continue;
    // (three stops are a pause, not an end)
    if (text.slice(Math.max(0, m.index! - 2), m.index! + 1) === '...' && text[m.index! - 3] !== '.') continue;
    // a decimal (".5 equiv"), a dotted abbreviation (U.S. army), a number before it ("1. solid")
    if (m[1] === '.' && /\d$|\.\p{L}$|\b\p{L}$/u.test(text.slice(Math.max(0, m.index! - 4), m.index!))) continue;
    const word = m[3];
    if (/^(?:n|i|s|t|o|m|p|d|l|cis|trans|syn|anti|endo|exo|tert|sec|iso|neo|rac|meso|ipso|ortho|meta|para|erythro|threo|[der]r|[de]e|mp|bp|rt|aq|satd|kcat|mCPBA|pH|pKa|mL|mg|mmol|μ)$/.test(word) || /^[a-z][A-Z]/.test(word)) continue;
    // (sat. NaCl, conc. HCl: with their stop, as "sat" is a word too)
    if (/^(?:sat|conc|ca|vs)$/.test(word) && text[m.index! + m[0].length] === '.') continue;
    // (a symbol: "λ is the wavelength", "δH 7.26")
    if (/^[\p{Script=Greek}\u00b5]/u.test(word)) continue;
    const first = Array.from(word)[0];
    const upper = first.toUpperCase();
    if (upper === first) continue;
    const start = m.index! + m[1].length + m[2].length;
    // (a letter with a bar over it stands for a mean value, not a word: "x̄ was 5", "ȳ is the mean")
    // (the bar is its own character after the letter, or part of it where the text is written that way)
    if (/[\u0304\u0305]/.test(first.normalize('NFD')) || /^[\u0304\u0305]/.test(text.slice(start + first.length))) continue;
    out.push({ start, end: start + first.length, kind: 'small-letter', message: 'A sentence starting with a small letter', fix: upper });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Whether a sentence or a line starts at `at`: at the text's start, after a line break, or after a stop (and a closing quote or bracket) and a space. */
function startsSentence(text: string, at: number): boolean {
  if (at === 0 || text[at - 1] === '\n') return true;
  let i = at;
  while (i > 0 && /\s/.test(text[i - 1])) i--;
  if (i === at) return false;
  while (i > 0 && '"\'”’)'.includes(text[i - 1])) i--;
  return i > 0 && '.!?'.includes(text[i - 1]);
}

function articleIssue(at: number, art: string, vowel: boolean): GrammarIssue {
  const cap = art[0] === 'A';
  const want = vowel ? (cap ? 'An' : 'an') : cap ? 'A' : 'a';
  return { kind: 'article', start: at, end: at + art.length, message: vowel ? `“${want}” before a vowel sound` : `“${want}” before a consonant sound`, fix: want };
}
