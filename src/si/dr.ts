// A diastereomer ratio as papers print it: two parts ("90:10") or more ("90:5:5"). The one pattern
// every reader of a dr uses (Manuscript Check in ms-parse.ts and ms-check.ts, Import SI in
// si-import.ts), so that all of them stop at the same place when another number and colon stand
// beside it ("Compound 3: 10:1 dr", "dr = 10:1: 2.3 g").

import { oneSpace } from '../text/space-runs';

/** What makes the number before it an amount, a time or a percentage, not a part of a ratio. */
const UNIT = String.raw`\s*(?:[%°×]|(?:h|hr|hrs|hours?|min|s|d(?!\.\s?r)|days?|[mkµμ]?g|[mµμ]?mol|[mµμ]?L|m?M|equiv|eq|ppm|M?Hz|K|psi|atm|bar)\b)`;
/** Where the last part may end: not in the middle of a number, and not before a unit or a letter ("3a", "1H", "2-methyl"); a dr right after it is its own label. */
const END = String.raw`(?!\.?\d|(?!d\.?\s?r)[A-Za-zα-ωµ]|-[A-Za-z(]|${UNIT})`;

/** A footnote's letter, or letters, right after a number in a cell ("90:5:5a", "90:5:5b,c"). */
export const CELL_NOTE = String.raw`(?!d\.?\s?r)[a-z](?:,[a-z])*(?![\w-])`;

/** A footnote's letter set off by a space, at the end of the cell ("90:5:5 d"). */
const SPACED_NOTE = String.raw`\s[a-z](?:,[a-z])*\s*$`;

/** A word that makes the number before it a count, "23 examples", not a part of a ratio ("5 by HPLC", "5 major"). */
const COUNTED = String.raw`\s+(?:examples?|entr(?:y|ies)|runs?|steps?|cases?|trials?|batch(?:es)?|compounds?|products?|substrates?|reactions?|experiments?|samples?|isomers?|times|cycles?)\b`;

/** Three parts or more, every colon spaced the same way, or the first set apart ("90 : 5:5"; not the last, "dr 10:1 : 5 examples"), or, in a cell, which holds the ratio alone, any way; `num` is the pattern of one part. */
const partsOf = (num: string, cell: boolean): string => {
  // (in a cell, not before another part, "90:5:5 : 23"; what has a unit or a word after it, ": 23 mg", ": 1H NMR", is no part)
  // (nor is a year or a count, "90:5:5 : 2024", "90:5:5 : 23 examples"; and a footnote's letter may have a space before it, at the
  // cell's end, "90:5:5 d")
  const word = `(?!${COUNTED})`;
  const last = `(?:(?!${UNIT})(?=${CELL_NOTE})|(?!${UNIT})(?=${SPACED_NOTE})|${END}${word})`;
  const endAfter = (note: string): string => cell ? `(?:(?=${CELL_NOTE})|${note}|${END})(?!\\s*:\\s*(?!\\d{4})\\d+(?:\\.\\d+)?${last})` : END;
  // (after a part set apart, a unit's letter is that: "90:5:5 : 2 h")
  const end = endAfter(`(?=${SPACED_NOTE})`), endLoose = endAfter(`(?!${UNIT})(?=${SPACED_NOTE})`);
  const loose = String.raw`(?:\s*:\s*(?!\d{4})${num}${word}){2,6}`;
  const more = (colon: string): string => String.raw`${num}(?:${colon}${num}){2,6}${end}`;
  return `(?:${more(':')}|${more(String.raw`\s+:\s+`)}|${more(String.raw`:\s+`)}|${num}\\s+:\\s+${num}(?::${num}){1,5}${end}|${cell ? `${num}${loose}${endLoose}` : more(String.raw`\s+:`)})`;
};

/** The pattern of a dr: all its parts, else its two. `cell`: in a table's cell or a value of its own, where a letter after it is a footnote's, not a unit. */
export const drPattern = (num: string, cell = false): string => String.raw`(?:${partsOf(num, cell)}|${num}\s*:\s*${num})`;

const RATIO_NEXT = /^\s?([=:]?)\s?[<>≥≤]?\s?\d+(?:\.\d+)?(?:\s?:\s?\d+(?:\.\d+)?)+(?!\.?\d|\s?:\s?\d)/;
const LABEL_NEXT = /^\s?(?:[der]\.?\s?r(?![A-Za-z])\.?|r\.?s(?![A-Za-z])\.?|[EZ]\s?\/\s?[EZ](?![A-Za-z]))/i;
/** A text that ends with a ratio and its label, "90:10 dr.": what is before it, its sign and its two parts. */
const RATIO_BEFORE = /^(.*?)(?:([<>≥≤])\s?)?(\d{1,3}(?:\.\d{1,3})?)\s?:\s?(\d{1,3}(?:\.\d{1,3})?)\s?d\.?\s?r\.$/is;
/** Whether what RATIO_BEFORE found is a clock time, "12:30", or a number and a value after it, "3: 10", not a ratio, which adds up to 100, ends in 1 or goes on from more parts. */
const timeOrNumber = ([all, before, , a, b]: RegExpExecArray): boolean => !/\d\s?:\s?$/.test(before) && b !== '1' && Math.abs(Number(a) + Number(b) - 100) > 0.2
  && ((/^\d\d?$/.test(a) && Number(a) < 24 && /^[0-5]\d$/.test(b)) || /:\s/.test(all.slice(before.length)) && !/\s:/.test(all.slice(before.length)));
/** How much of a text after a label is looked at for its ratio. */
const NEXT_REACH = 160;

/** Whether a ratio stands right after a label that ends at `end`, whosever it is. */
export const ratioNext = (text: string, end: number): boolean => RATIO_NEXT.test(oneSpace(text.slice(end, end + NEXT_REACH)));

/**
 * Whether the ratio after a label (dr, er, rr, E/Z) that ends at `end` is that label's own: "dr" in "at 12:30:45 dr 5:1"
 * and in "dr 10:1 er 97:3", but not in "10:1 dr 97:3 er", where 97:3 is the er's. With "=" between them it always is.
 */
export function ratioAfterIsOwn(text: string, end: number): boolean {
  // (a pattern can take the space after the label's point too, "90:10 d. r. ")
  if (/\s/.test(text[end - 1] ?? '') && text[end - 2] === '.') end--;
  // (a pattern can end before the last point of "d.r.", "d. r." and "dr.")
  const from = text[end] === '.' && (text[end - 2] === '.' || /(?:^|[^A-Za-z])(?:d\.\s?r|dr)$/i.test(text.slice(Math.max(0, end - 5), end))) ? end + 1 : end;
  let rest = oneSpace(text.slice(from, from + NEXT_REACH));
  // ("90:10 dr. 5:1 mixture of rotamers": the point ends the sentence of the ratio before the label, when that is no other label's)
  if (text[from - 1] === '.' && /^\s/.test(rest)) {
    const own = RATIO_BEFORE.exec(text.slice(Math.max(0, from - 48), from));
    // (as it is printed, 3:2 or 83.3:16.6; but "at 12:30 dr. 90:10" and "Compound 3: 10 dr. 5:1" have a time and a number before the label)
    if (own && !(!own[2] && timeOrNumber(own)) && !LABEL_LAST.test(own[1])) return false;
  }
  for (let k = 0; k < 6; k++) {
    const ratio = RATIO_NEXT.exec(rest);
    if (!ratio) return false;
    if (ratio[1] === '=') return true;
    rest = rest.slice(ratio[0].length);
    const label = LABEL_NEXT.exec(rest);
    if (!label) return true;
    rest = rest.slice(label[0].length);
  }
  return true;
}

const COMMA_RATIO = /\d{1,3}(?:,\d{1,3})?(?:\s?:\s?\d{1,3}(?:,\d{1,3})?){1,6}/g;
const LABEL_LAST = /(?:^|[^A-Za-z])(?:[der]\.?\s?r\.?|[EZ]\s?\/\s?[EZ])\s?(?:[=:]|of\s)?\s?[<>≥≤]?\s?$/i;

/**
 * The text with the decimal commas of its ratios as points ("9,5:1 dr" is 9.5:1, "97,5:2,5 er" 97.5:2.5), so that no
 * reader takes a part of one for the whole. As many characters as before, so places stay the same. Only of a ratio with
 * a label beside it (`cell`: or of any, in a table's cell). Two ratios with only a comma between them, "10:1,97:3", are
 * told from one of three parts by its sum, 100, or by a comma in its first part.
 */
export function ratioPoints(textIn: string, cell: boolean | 'dr' = false): string {
  // (a ratio's colon as some fonts and keyboards write it, U+2236 or U+FF1A)
  const text = textIn.replace(/(\d\s?)[∶：](?=\s?\d)/g, '$1:');
  if (!text.includes(',') || !text.includes(':')) return text;
  return text.replace(COMMA_RATIO, (r: string, at: number) => {
    if (!r.includes(',')) return r;
    const after = text.slice(at + r.length, at + r.length + 12);
    if (/[\w.,]/.test(text[at - 1] ?? '') && !/%,$|[A-Za-z],$/.test(text.slice(Math.max(0, at - 2), at))) return r;
    if (/^(?:\.?\d|,\d|\s?%)/.test(after)) return r;
    if (!cell && !LABEL_NEXT.test(after) && !LABEL_LAST.test(text.slice(Math.max(0, at - 16), at))) return r;
    // (compounds' numbers, "Compounds 2,3: 10:1 dr", also where only the first colon is spaced so)
    if (/^\d+,/.test(r) && (NUMBERED.test(text.slice(Math.max(0, at - 24), at)) || /^[\d,]+\s?:\s\d[\d,]*(?::[\d,]+)+$/.test(r))) return r;
    const parts = r.split(':').map((p) => parseFloat(p.replace(',', '.')));
    const rest = parts.slice(1).reduce((t, p) => t + p, 0);
    // (nor a ratio of three after another number and a comma, "94,90:5:5"; "10,5:1:1" is 10.5:1:1, as no ratio ends in its first part)
    if (parts.length > 2 && Math.abs(parts[0] + rest - 100) > 1 && !(/^\d+,/.test(r) && Math.abs(parseFloat(/^\d+,(\d+)/.exec(r)![1]) + rest - 100) > 1)) return r;
    // (two ratios with only a comma between them, the second one of 100: "90:7,97:3")
    const two = /^\d+\s?:\s?\d+,(\d+)\s?:\s?(\d+)$/.exec(r);
    if (two && Number(two[1]) + Number(two[2]) === 100) return r;
    // (an ee and an er with only a comma between them: "94,97:3", "90,90:10")
    const off = (first: number): number => Math.abs(first + parts[1] - 100);
    // (0 is an ee only beside 50:50; nor, in a dr's cell, where no ee stands, where the last part has a comma of its own and they don't make 100, "0,1:99,7": decimals, all of them)
    if (parts.length === 2 && (parts[0] >= 1 || /,50\s?:\s?50(?:,0+)?$/.test(r)) && off(parts[0]) > 0.11 && off(parseFloat(/,(\d+)\s?:/.exec(r)?.[1] ?? '')) <= (cell === 'dr' && /:.*,/.test(r) ? 0.11 : 1)) return r;
    return r.replace(/,/g, '.');
  });
}

const TWO_RATIOS = /\d{1,3}(?:\.\d{1,3})?\s?:\s?\d{1,3},\d{1,3}(?:\.\d{1,3})?\s?:\s?\d{1,3}(?:\.\d{1,3})?(?![\d:])/g;

/**
 * Two ratios with only a comma between them and one label ("10:1,5:1 dr", "dr 10:1,5:1"), or "": two values, or one of
 * three parts with a decimal comma, so what no box holds of them is for the person to see.
 */
export function unclearRatios(text: string): string {
  for (const m of text.matchAll(TWO_RATIOS)) {
    const end = m.index + m[0].length;
    const before = LABEL_LAST.exec(text.slice(Math.max(0, m.index - 16), m.index)), after = LABEL_NEXT.exec(text.slice(end, end + 12));
    if (!before !== !after) return `${before ? before[0].replace(/^[^A-Za-z]/, '') : ''}${m[0]}${after ? after[0] : ''}`;
  }
  return '';
}

/** What after a ratio says that it is of something else: "1:1 mixture of rotamers", "2:1 THF/H2O", "3:1 E/Z". */
const OTHER_NEXT = /^\s?(?:(?:\(?v\/v\)?|(?:inseparable\s)?mixture\sof|of)\s){0,2}(?:(?:amide\s|carbamate\s)?(?:rotamer|rotational|conform|tautomer|regioisomer)|E\s?\/\s?Z|Z\s?\/\s?E|(?:cis|trans|syn|anti|endo|exo)\s?[/:]|[\w-]{0,8}(?:hex|hept|pentane|PrOH|IPA|propanol|EtOAc|EtOH|ethanol|MeOH|MeCN|acetonitrile|CH3CN|CH2Cl2|DCM|MTBE|TBME|CO2|water|H2O|THF|dioxane|acetone|toluene|CHCl3|Et2O|\bether|petrol|PE\s?[/:]\s?EA|solvent|eluent))/i;
/** Words in brackets after a label that say no method: the eluent, whose ratio may come next, "er (hexanes) 90:10". */
const NOT_HOW = String.raw`[^()[\]]{0,20}(?:hex|hept|pentane|PrOH|propanol|EtOAc|EtOH|MeOH|MeCN|CH2Cl2|CO2|water|solvent|eluent)`;
/** A solvent pair right after a ratio, which makes it the eluent's: "90:10 hexanes/iPrOH", "90:10 (v/v) DCM/MeOH", "90:10 (v/v)"; one in brackets, "97:3 (hexanes/iPrOH)", says only how the er was measured. */
const ELUENT_PAIR = /^\s?(?:\(\s?v\/v\s?\)|(?:v\/v\s?)?[\w-]{0,8}(?:hexanes?|heptanes?|pentane|PrOH|IPA|propanol|EtOAc|EtOH|ethanol|MeOH|MeCN|CH3CN|acetonitrile|CO2|CH2Cl2|DCM|CHCl3|MTBE|TBME|THF|Et2O|dioxane|acetone|toluene|water|H2O)\s?[/:–-]\s?[\w-]{0,4}[A-Za-z])/i;
/** The same pair in brackets with no ratio of its own, after "er (HPLC), 90:10": the er or the eluent, which can't be told, so neither is read. */
const PAIR_IN_BRACKETS = /^\s?[([]\s?(?=[^()[\]]{0,60}[)\]])(?![^()[\]]*\d\s?:\s?\d)[\w-]{0,8}(?:hexanes?|heptanes?|pentane|PrOH|IPA|propanol|EtOAc|EtOH|ethanol|MeOH|MeCN|CH3CN|acetonitrile|CO2|CH2Cl2|DCM|CHCl3|MTBE|TBME|THF|Et2O|dioxane|acetone|toluene|water|H2O)\s?[/:–-]\s?[\w-]{0,4}[A-Za-z]/i;
/** What may stand between an er's label and its ratio: how it was measured or which way round it is, in brackets (not Er(III)'s charge), with a comma or a dash after a method or none; "=", ":", "of", "was" or "is"; and an opened bracket with "S/R =" in it. */
const HOW_IN = (not: string): string => String.raw`(?:[SR]\s?[\/:]\s?[SR]|(?!\s?[IVX]{1,4}\s?[)\]])(?!${NOT_HOW})[^${not}\d\/:]{1,24})`;
const HOW = String.raw`(?:\(${HOW_IN('()')}\)|\[${HOW_IN(String.raw`()[\]`)}\])`;
/** Brackets that name a method, which may have a comma or a dash after them, "er (HPLC), 97:3"; not "er (crude), 80:20". */
const BY_METHOD = String.raw`(?=[([][^()[\]]{0,20}(?:HPLC|UPLC|SFC|GC|NMR)(?![A-Za-z]))`;
export const ER_GAP = String.raw`\s?(?:(?:${BY_METHOD}${HOW}\s?[,–—-]\s(?!\s?[([]?\s?[<>≥≤]?\s?\d{1,3}(?:[.,]\d{1,3})?\s?(?:[:\/]|to)\s?\d{1,3}(?:[.,]\d{1,3})?(?:${OTHER_NEXT.source.replace('^', '')}|${PAIR_IN_BRACKETS.source.replace('^', '')}))|${HOW}(?!\s?(?:[=:]\s?)?\s?[([]?\s?[<>≥≤]?\s?\d{1,3}(?:[.,]\d{1,3})?\s?(?:[:\/]|to)\s?\d{1,3}(?:[.,]\d{1,3})?${ELUENT_PAIR.source.replace('^', '')}))\s?)?(?:(?:[=:]|of|is|was)\s?)?[([]?\s?(?:[SR]\s?[\/:]\s?[SR]\s?[=:]?\s?)?`;
/** A label with the method that gave its value in brackets before the value: "ee (HPLC), 94%", "dr [1H NMR] 10:1", "er (HPLC); 97:3". */
const METHOD_ASIDE = /(^|[^A-Za-z])((?:ee|er|dr|rr|[edr]\.\s?r\.?|e\.\s?e\.?)(?![A-Za-z]))(\.?\s?(?:\((?=[^()[\]%:\/]{0,40}(?:HPLC|UPLC|SFC|GC|NMR)(?![A-Za-z]))[^()[\]%:\/]{1,60}\)\s?[,;–—-]|\[(?=[^()[\]%:\/]{0,40}(?:HPLC|UPLC|SFC|GC|NMR)(?![A-Za-z]))[^()[\]%:\/]{1,60}\]\s?[,;:–—-]?)\s?)(?=([<>≥≤]?\s?(?:\d{1,3}(?:\.\d{1,3})?(?:\s?:\s?\d{1,3}(?:\.\d{1,3})?){1,6}|\d{1,3}(?:\.\d{1,3})?(\s?%)))(?![\d:]))/gi;
/** What may come after an ee whose label stands so far before it: the end, brackets, the next words, or the ee again; not "ee (HPLC), 85% yield". */
const EE_ENDS = /^\s?(?:$|[.,;()[\]]|e\.?\s?e(?![A-Za-z])|(?:and|after|for|with)(?![\w-]))/i;
/** One of two ees: the one before something was done, or the major's of a pair; which is the compound's isn't known. */
const ONE_OF_TWO = /^[^.;]{0,40}\b(?:before(?!\sand\safter)|prior)\b|^\s?(?:e\.?\s?e\s?)?[([]\s?(?:major|minor)\b(?=[^.;%]{0,50}\d(?:\.\d{1,3})?\s?%)/i;
/** The time of a day after a ratio: "12:30 h". */
const CLOCK = /^\s?(?:h|hr|hrs|a\.?m|p\.?m)(?![A-Za-z])/i;
/** A ratio that ends right here: the label after it is its own. */
const HAS_RATIO = /\d\s?:\s?\d{1,3}(?:\.\d{1,3})?[)\]]?\s?$/;
/**
 * The text with the brackets between a label and its value that name a method as "=", so that every reader finds the
 * value beside its label. As many characters as before, so places stay the same. Not where the ratio is the eluent's, a mixture's or
 * another label's, "er (HPLC), 90:10 hexanes/iPrOH", nor where a dash before an ee could be its minus.
 */
export const methodAside = (text: string, /** Take the first of two ees too, as a reader does that would read its number as the yield. */ first = false): string => text.replace(METHOD_ASIDE, (all: string, before: string, label: string, aside: string, value: string, percent: string | undefined, at: number) => {
  const from = at + all.length, next = text.slice(from + value.length, from + value.length + 60), isEe = /^e\.?\s?e/i.test(label);
  if (!!percent !== isEe || (percent ? !EE_ENDS.test(next) || (!first && ONE_OF_TWO.test(next)) || /[–—-]\s?$/.test(aside) : OTHER_NEXT.test(next) || ELUENT_PAIR.test(next) || (/[,;–—-]\s?$/.test(aside) && PAIR_IN_BRACKETS.test(next)) || CLOCK.test(next) || label === 'Er')) return all;
  if (!percent && (HAS_RATIO.test(text.slice(Math.max(0, at - 12), at + before.length)) || !ratioAfterIsOwn(`dr ${text.slice(from, from + 200)}`, 2))) return all;
  return `${before}${label}=${' '.repeat(aside.length - 1)}`;
});

/** An er with a slash or "to" after its label, with ER_GAP between them written out, but for the eluents' ratios after a method with no comma, whose slash may become a colon: change the two together. */
const ER_FIRST = /((?:^|[^A-Za-z])(?:er|e\.\s?r\.?|enantiomeric\s(?:ratio|ratios))(?![A-Za-z])\s?(?:(?:(?=[([][^()[\]]{0,20}(?:HPLC|UPLC|SFC|GC|NMR)(?![A-Za-z]))(?:\((?:[SR]\s?[\/:]\s?[SR]|(?!\s?[IVX]{1,4}\s?[)\]])(?![^()[\]]{0,20}(?:hex|hept|pentane|PrOH|propanol|EtOAc|EtOH|MeOH|MeCN|CH2Cl2|CO2|water|solvent|eluent))[^()\d\/:]{1,24})\)|\[(?:[SR]\s?[\/:]\s?[SR]|(?!\s?[IVX]{1,4}\s?[)\]])(?![^()[\]]{0,20}(?:hex|hept|pentane|PrOH|propanol|EtOAc|EtOH|MeOH|MeCN|CH2Cl2|CO2|water|solvent|eluent))[^()[\]\d\/:]{1,24})\])\s?[,–—-]\s(?!\s?[([]?\s?[<>≥≤]?\s?\d{1,3}(?:[.,]\d{1,3})?\s?(?:[:\/]|to)\s?\d{1,3}(?:[.,]\d{1,3})?\s?(?:(?:\(?v\/v\)?|(?:inseparable\s)?mixture\sof|of)\s){0,2}(?:(?:amide\s|carbamate\s)?(?:rotamer|rotational|conform|tautomer|regioisomer)|E\s?\/\s?Z|Z\s?\/\s?E|(?:cis|trans|syn|anti|endo|exo)\s?[/:]|[\w-]{0,8}(?:hex|hept|pentane|PrOH|IPA|propanol|EtOAc|EtOH|ethanol|MeOH|MeCN|acetonitrile|CH3CN|CH2Cl2|DCM|MTBE|TBME|CO2|water|H2O|THF|dioxane|acetone|toluene|CHCl3|Et2O|\bether|petrol|PE\s?[/:]\s?EA|solvent|eluent)))|(?:\((?:[SR]\s?[\/:]\s?[SR]|(?!\s?[IVX]{1,4}\s?[)\]])(?![^()[\]]{0,20}(?:hex|hept|pentane|PrOH|propanol|EtOAc|EtOH|MeOH|MeCN|CH2Cl2|CO2|water|solvent|eluent))[^()\d\/:]{1,24})\)|\[(?:[SR]\s?[\/:]\s?[SR]|(?!\s?[IVX]{1,4}\s?[)\]])(?![^()[\]]{0,20}(?:hex|hept|pentane|PrOH|propanol|EtOAc|EtOH|MeOH|MeCN|CH2Cl2|CO2|water|solvent|eluent))[^()[\]\d\/:]{1,24})\]))\s?)?(?:(?:[=:]|of|is|was)\s?)?[([]?\s?(?:[SR]\s?[\/:]\s?[SR]\s?[=:]?\s?)?[<>≥≤]?\s?\d{1,3}(?:[.,]\d{1,3})?\s?)(\/|to)(\s?\d{1,3}(?:[.,]\d{1,3})?)(?!\.?\d|\s?[\/%]|[A-Za-z])/gi;
const ER_LAST = /([([]\s?)?(\d{1,3}(?:[.,]\d{1,3})?\s?)(\/|to)(\s?\d{1,3}(?:[.,]\d{1,3})?\s?)(?=(?:[)\]]\s?)?(?:er|e\.\s?r\.?|enantiomeric\s(?:ratio|ratios))(?![A-Za-z])(?!\())/gi;
/** Whether two numbers with "to" between them are a ratio, "97 to 3", not a range, "90 to 95". */
const addsUp = (text: string): boolean => { const n = (text.match(/\d{1,3}(?:[.,]\d{1,3})?/g) ?? []).slice(-2).map((x) => parseFloat(x.replace(',', '.'))); return n.length === 2 && Math.abs(n[0] + n[1] - 100) <= 1; };

/** A label's bracket whose ratio is the eluent's: "er (90:10, hexanes/iPrOH)". */
const ELUENT_NEXT = /^[^()[\]]{0,60}(?:hex|hept|pentane|PrOH|propanol|EtOAc|EtOH|MeOH|MeCN|CH2Cl2|CO2|water|solvent|eluent)/i;
/** Whether the er label that starts at `at` (after a bracket) has a ratio of its own after it: "90/10 er 97:3". */
export function labelHasOwn(text: string, at: number): boolean {
  const boxed = /^[)\]]?\s?[A-Za-z][A-Za-z.\s]{0,24}[=:]?\s?[([]\s?[<>≥≤]?\s?\d{1,3}(?:[.,]\d{1,3})?\s?[:/]\s?\d/.exec(text.slice(at, at + 60));
  if (boxed && !ELUENT_NEXT.test(text.slice(at + boxed[0].length, at + boxed[0].length + 80))) return true;
  const label = /^[)\]]?\s?[A-Za-z][A-Za-z.\s]*/.exec(text.slice(at, at + 40))?.[0].trimEnd() ?? '';
  return ratioAfterIsOwn(text, at + label.length);
}

/** Whether the ratio from `at` to `end` is all its brackets hold, and they are no other label's: "(97:3) er", not "(hexanes/EtOAc 10:1) er" or "dr (10:1) er". */
export function aloneInBrackets(text: string, at: number, end: number): boolean {
  return /^\s?[)\]]/.test(text.slice(end, end + 2)) && /[([]\s?$/.test(text.slice(Math.max(0, at - 2), at)) && !/(?:^|[^A-Za-z])(?:[der]\.?\s?r\.?|[EZ]\s?\/\s?[EZ])\s?[=:]?\s?[([]\s?$/i.test(text.slice(Math.max(0, at - 16), at));
}

/** A label, brackets with a ratio in them, what joins them to what comes next, and the ratio after them: "er (90:10, hexanes/iPrOH) = 97:3". */
const OUTSIDE = /((?:^|[^A-Za-z.])(?:[ed]r|[ed]\.\s?r\.?|(?:enantio|diastereo)meric\sratios?)(?![A-Za-z]))\s?([([](?:[^()[\]]|\([^()]{0,40}\)){1,160}[)\]])\s?((?:[=:]|of|(?:is|was)(?:\s(?:determined|found|measured)\s(?:to\sbe|as))?)\s?)?((?:[<>≥≤]\s?)?\d{1,3}(?:[.,]\d{1,3})?(?:\s?(?:[:/]|to)\s?\d{1,3}(?:[.,]\d{1,3})?){1,6})(?!\.?\d|\s?[%/:]|[A-Za-z])/gi;
/** An eluent in a text: a solvent's name, or the word. (OTHER_NEXT ends with the same list: keep the two the same.) */
const ELUENT_WORD = /hex|hept|pentane|PrOH|IPA|propanol|EtOAc|EtOH|ethanol|MeOH|MeCN|acetonitrile|CH3CN|CH2Cl2|DCM|MTBE|TBME|CO2|water|H2O|THF|dioxane|acetone|toluene|CHCl3|Et2O|\bether|petrol|PE\s?[/:]\s?EA|solvent|eluent/i;
/** What else says that a ratio in brackets is an eluent's: the column or the flow rate beside it, "er (90:10, Chiralpak AD-H) = 97:3". */
const COLUMN_WORD = /Chiral(?:pak|cel)|mL\s?(?:\/\s?min|min)/i;
/** What after a ratio says that it is one of another time, "5:1 before chromatography", "80:20 (crude)"; not of one written after it, "97:3 (crude: 80:20)". */
const EARLIER_NEXT = /^\s?[([]?[^()[\].,;:]{0,20}\b(?:before(?!\sand\safter)|prior|crude)\b(?![^()[\].;]{0,40}\d\s?[:/]\s?\d)/i;
/**
 * What stands after the label's own ratio: the end, punctuation, how it was measured or what was done before it, or another value; not a word
 * that says what else it is a ratio of, "20:1 E:Z", "4:1 l/b", "1:1 keto:enol", "3:2 (major:minor)", "1:1 with racemate".
 */
const OWN_NEXT = /^\s?(?:$|[.,;)\]|=]|[([]\s?(?!major|minor|[A-Za-z]{1,8}\s?[:/]\s?[A-Za-z]{1,8}\s?[)\]])|[([]\s?[SR]\s?[:/]|\d|[<>≥≤~≈]|(?:e|d)\.?\s?r(?![A-Za-z])|(?:enantio|diastereo)|(?:by|via|on|at|as|using|from|for|and|(?:together|along)\swith\sthe|before\sand\safter|HPLC|UPLC|SFC|GC|NMR|chiral|determined|measured|t\s?R|tr|λ|R\s?[:/]\s?S|S\s?[:/]\s?R|after\s(?:an?\s|one\s|two\s|single\s){0,2}(?:re)?(?:crystalli|triturat|purif|chromatog|column|work))(?![a-z]{0,2}\s?[:/]\s?[a-z]))/i;
/**
 * The text with a ratio after its label's brackets put before them, where the ratio in the brackets is the eluent's:
 * "er (90:10, hexanes/iPrOH) = 97:3" as "er = 97:3 (90:10, hexanes/iPrOH)" (as many characters).
 * `cell`: of a table's cell, where the brackets are blanked out, as any ratio or number left in one would be read.
 */
export function outsideRatios(text: string, cell = false): string {
  if (!/[)\]]\s?(?:[=:<>≥≤\d]|of|is|was)/i.test(text)) return text;
  return text.replace(OUTSIDE, (m, label: string, inside: string, joint: string | undefined, ratio: string, at: number, all: string) => {
    if (!/\d\s?[:/]\s?\d/.test(inside) || NOT_NOW.test(inside) || (/to/i.test(ratio) && !addsUp(ratio))) return m;
    // (the ratio in the brackets is the label's own, "er (97:3) was 5:1 before recrystallization", unless they say that it is an eluent's)
    const after = all.slice(at + m.length, at + m.length + NEXT_REACH);
    if (!ELUENT_WORD.test(inside) && !(joint && COLUMN_WORD.test(inside))) return m;
    if (EARLIER_NEXT.test(after) || OTHER_NEXT.test(after) || !OWN_NEXT.test(after) || (/^[^A-Za-z]?e/i.test(label) && /^\s?(?:mixture\sof\s)?diastereo/i.test(after))) return m;
    // (nor another label's: "er (97:3, hexanes) = 10:1 dr")
    const next = LABEL_NEXT.exec(after)?.[0].replace(/[^A-Za-z]/g, '').toLowerCase();
    if (next && next[0] !== label.replace(/[^A-Za-z]/g, '')[0].toLowerCase()) return m;
    // (with only a space or a colon between, the ratio must be no other label's, "er (90:10, hexanes) 10:1 dr", nor an eluent's, "er (97:3, hexanes) 90:10 iPrOH")
    if (!joint || joint.startsWith(':')) {
      if (!ratioAfterIsOwn(ratio.replace(/\/|to/gi, ':') + after, 0) || (/^\s?[([]?[\w-]/.test(after) && ELUENT_WORD.test(after.slice(0, 16)))) return m;
      // (nor does a label with its ratio before it have another: "97:3 er (90:10, hexanes/iPrOH) 5:95")
      const before = /(.{0,12}?)[<>≥≤]?\s?\d{1,3}(?:[.,]\d{1,3})?\s?(?:[:/]|to)\s?\d{1,3}(?:[.,]\d{1,3})?\s?[)\]]?\s?$/s.exec(all.slice(Math.max(0, at - 24), at + (/^[^A-Za-z]/.test(label) ? 1 : 0)));
      if (before && !LABEL_LAST.test(before[1].replace(/[([]\s?$/, ''))) return m;
    }
    // (with a colon, as a cell's dr is read with no other: "dr (90:10, hexanes/EtOAc) = 20/1")
    if (cell && !inside.includes('%')) return `${label}=${ratio.replace(/\//g, ':')}`.padEnd(m.length);
    // (what room is left stays in the brackets, as the readers know one space at most round "="; with no space anywhere, "er(90:10,hexanes/iPrOH)97:3", their first comma makes the room)
    const room = m.length - label.length - ratio.length - inside.length - 1;
    if (room < 0) return `${label}=${ratio}${inside.replace(/[,;]/, '')}`.padEnd(m.length);
    return `${label}${room > 1 ? ' ' : ''}=${room > 2 ? ' ' : ''}${ratio}${room > 0 ? ' ' : ''}${inside.slice(0, -1)}${' '.repeat(Math.max(0, room - 3))}${inside.slice(-1)}`;
  });
}

/**
 * The text with an er written with a slash or "to", "97/3 er" or "er 97 to 3", as "97:3 er" (as many characters). `cell`: of a cell or
 * value of its own, where two numbers of 100 together are one without a label.
 */
export function slashErs(textIn: string, cell: boolean | 'dr' = false): string {
  const text = outsideRatios(textIn, !!cell);
  if (!/\/|to/i.test(text)) return text;
  // (the label first, "er 97/3", "e.r. = 97/3", "er (97/3)", "er of 97/3", "er (HPLC) 97/3", "e.r. (S/R = 3/97)")
  const first = text.replace(ER_FIRST, (m, before: string, sep: string, second: string) => {
    if (sep.length === 1) return `${before}:${second}`;
    // (the room "to" took goes before the label, not into the ratio or its brackets: "er (97 to 3)" is "   er (97:3)")
    return addsUp(`${before} ${second}`) ? `${before.trimEnd()}:${second.trim()}`.padStart(m.length) : m;
  });
  const own = first.replace(ER_LAST, (m, open: string | undefined, a: string, sep: string, b: string, start: number) => {
    const at = start + (open ?? '').length, end = start + m.length;
    if ((!open && /[\w./]/.test(first[at - 1] ?? '')) || labelHasOwn(first, end) || (sep.length > 1 && !addsUp(m)) || (/^[)\]]/.test(first.slice(end)) && !aloneInBrackets(first, at, end))) return m;
    return sep.length > 1 ? `${(open ?? '').trimEnd()}${a.trimEnd()}:${b.trim()}`.padStart(m.trimEnd().length).padEnd(m.length) : `${open ?? ''}${a}:${b}`;
  });
  if (!cell || own !== text) return own;
  const m = /^(\s?[([]?\s?[<>≥≤]?\s?(\d{1,3}(?:[.,]\d{1,3})?)\s?)\/(\s?(\d{1,3}(?:[.,]\d{1,3})?))(?=\s?[)\]]?\s?$|\s?[(,;])/.exec(text);
  if (!m || Math.abs(parseFloat(m[2].replace(',', '.')) + parseFloat(m[4].replace(',', '.')) - 100) > 1) return text;
  return `${m[1]}:${m[3]}${text.slice(m[0].length)}`;
}
/** A label, how the ratio was measured in brackets or the words before it, and the ratio: "er (HPLC) 97:3", "er of 97:3". */
const HOW_FIRST = /((?:^|[^A-Za-z.])(?:[ed]r|[ed]\.\s?r\.|enantiomeric\sratio)(?![A-Za-z]))(?:\s?(\((?:[SR]\s?[\/:]\s?[SR]|(?!\s?[IVX]{1,4}\s?\))(?![^()]{0,20}(?:hex|hept|pentane|PrOH|propanol|EtOAc|EtOH|MeOH|MeCN|CH2Cl2|CO2|water|solvent|eluent))[^()\d\/:]{1,24})\))\s?(?:(?:[=:]|of|is|was)\s?)?|\s(?:of|is|was)\s)((?:[<>≥≤]\s?)?\d{1,3}(?:[.,]\d{1,3})?(?:\s?:\s?\d{1,3}(?:[.,]\d{1,3})?){1,6}(?!\.?\d))/gi;
/** A label and the ratio in brackets, with which way round it is and what else they say: "er (97:3)", "e.r. (S/R = 3:97)", "er (97:3, HPLC)". */
const IN_BRACKETS = /((?:^|[^A-Za-z.])(?:[ed]r|[ed]\.\s?r\.|enantiomeric\sratio)(?![A-Za-z]))\s?(?:(?:[=:]|of|is|was)\s?)?[([]\s?(?:([SR]\s?[\/:]\s?[SR])\s?[=:]?\s?)?((?:[<>≥≤]\s?)?\d{1,3}(?:[.,]\d{1,3})?(?:\s?:\s?\d{1,3}(?:[.,]\d{1,3})?){1,6}(?!\.?\d))\s?(?:[,;]\s?([^()[\]]{1,60})|((?:by|via|determined)\s[^()[\]]{1,60}))?[)\]]/gi;
/** A label with how the ratio was measured before it in its brackets: "er (HPLC: 97:3)"; not an eluent's or another material's, "er (hexanes: 90:10)", "er (racemate: 50:50)". */
const HOW_INSIDE = /((?:^|[^A-Za-z.])(?:[ed]r|[ed]\.\s?r\.|enantiomeric\sratio)(?![A-Za-z]))\s?[([]\s?((?:(?:by|via|chiral)\s){0,2}(?:[\d¹³⁹]{1,2}[HCFP]\s)?(?:HPLC|UPLC|SFC|GC|LC|NMR)(?:[\s-]MS)?(?:\sanalysis)?)\s?:\s?((?:[<>≥≤]\s?)?\d{1,3}(?:[.,]\d{1,3})?(?:\s?:\s?\d{1,3}(?:[.,]\d{1,3})?){1,6}(?!\.?\d))\s?[)\]]/gi;
/** The ratio in brackets before its label: "(97:3) er". */
const BRACKETS_FIRST = /[([]\s?((?:[<>≥≤]\s?)?\d{1,3}(?:[.,]\d{1,3})?(?:\s?:\s?\d{1,3}(?:[.,]\d{1,3})?){1,6}(?!\.?\d))\s?[)\]](?=\s?(?:[ed]r|[ed]\.\s?r\.|enantiomeric\sratio)(?![A-Za-z])(?!\())/gi;
/** What says that a ratio is one of another time or material. */
const NOT_NOW = /\b(?:before|prior|crude|from|starting)\b/i;

/** A label of an ee, er or dr with a bracket after it, what joins that to what comes next, and a value: "ee (HPLC) = 99%", "ee (starting material 95% ee) => 99% ee". */
const AFTER_NOTE = /((?:^|[^A-Za-z.])(?:e\.\s?e\.|ee|[ed]\.\s?r\.|[ed]r|enantiomeric\s(?:excess|ratio)|diastereomeric\sratio)(?![A-Za-z]))\s?(?:[:=]\s?)?(\([^()]{1,120}\)|\[[^()[\]]{1,60}\])(\s?(?:=>|[-–—=]{0,2}>|→|[=:≥≤<,;]|(?:of|is|was)\s)?\s?)((?:[<>≥≤]\s?)?(?:[-−–]\s?)?\d{1,3}(?:[.,]\d{1,3})?(?:\s?%|(?:\s?:\s?\d{1,3}(?:[.,]\d{1,3})?){1,6}))(?!\.?\d|[A-Za-z])(\s?(?:e\.\s?e\.|ee(?![A-Za-z])|[ed]\.\s?r\.|[ed]r(?![A-Za-z])))?/gi;
/** A label with how an ee was measured before it in its brackets: "ee (HPLC: 99%)". (HOW_INSIDE is that of a ratio.) */
const EE_INSIDE = /((?:^|[^A-Za-z.])(?:e\.\s?e\.|ee|enantiomeric\sexcess)(?![A-Za-z]))\s?\(\s?((?:(?:by|via|chiral)\s){0,2}(?:HPLC|UPLC|SFC|GC|LC|NMR)(?:[\s-]MS)?(?:\sanalysis)?)\s?:\s?((?:[<>≥≤]\s?)?\d{1,3}(?:[.,]\d{1,3})?\s?%)\s?\)/gi;
/** Brackets that say how a value was measured, and nothing else: "(HPLC)", "(by chiral HPLC analysis)", "(from crude 1H NMR)". */
export const METHOD_NOTE = /^\(\s?(?:(?:by|via|from|using)\s)?(?:the\s)?(?:(?:chiral|crude)\s){0,2}(?:[\d¹³⁹]{1,2}[HCFP]\s)?(?:HPLC|UPLC|SFC|GC|LC|NMR)(?:[\s-]MS)?(?:\sanalysis)?\s{0,12}\)$/i;
/** The same with the column after it, "(HPLC, AD-H)", "(chiral HPLC, Chiralpak IA)": a maker's with any name, or one of Daicel's short names. */
const METHOD_COLUMN = /^\(\s?(?:(?:by|via)\s)?(?:chiral\s)?(?:HPLC|UPLC|SFC|GC)(?:\sanalysis)?,\s?(?:(?:(?:Daicel|Phenomenex|Lux|Regis|Chiral(?:pak|cel|art))\s){1,2}[A-Za-z][A-Za-z\d-]{0,20}|(?:A[DSYZ]|O[DJXZ]|I[A-N])(?:-(?:3R?|R?H|R))?)(?:\scolumn)?\s{0,12}\)$/i;
/** Brackets that give another material's value with its label, and nothing else: "(starting material 95% ee)", "(from 95% ee alcohol)", "(SM: 90:10 er)". */
const MATERIAL_NOTE = /^\(\s?(?:from|SM|(?:the\s)?(?:starting\smaterial|precursor))(?:\s?[:=]|\s(?:had|was|of))?\s(?:[<>≥≤]\s?)?(?:[-−–]\s?)?\d{1,3}(?:[.,]\d{1,3})?(?:\s?%|(?:\s?:\s?\d{1,3}(?:[.,]\d{1,3})?){1,6})\s?(e\.\s?e\.|ee|[ed]\.\s?r\.|[ed]r|enantiomeric\s(?:excess|ratio)|diastereomeric\sratio)(?:\s[A-Za-z][\w-]{0,30}){0,2}\s{0,12}\)$/i;
/** A label with its value, how it was measured in brackets, and brackets after them: "ee = 99% (HPLC) (starting material 95% ee)". */
const THEN_NOTE = /((?:^|[^A-Za-z.])((?:e\.\s?e\.|ee|[ed]\.\s?r\.|[ed]r|enantiomeric\s(?:excess|ratio)|diastereomeric\sratio)(?![A-Za-z]))\s?[=:]?\s?[<>≥≤]{0,2}\s?[-−–]?\s?\d{1,3}(?:[.,]\d{1,3})?(?:\s?%|(?:\s?:\s?\d{1,3}(?:[.,]\d{1,3})?){1,6})(?:\s?(?:e\.\s?e\.|ee|[ed]\.\s?r\.|[ed]r)(?![A-Za-z]))?\s{0,8}(?:\([^()%:]{0,120}\)\s{0,8})?)(\([^()]{1,120}\))/gi;
/** What may stand after an ee, er or dr that is its label's: nothing, a mark, or a comma, with no other value after that but a yield, a conversion or a dr, ", 90% yield"; not "80%, 99% after recrystallization". */
const VALUE_ENDS = /^\s?(?:$|[.;)\]]|,(?!\s?[<>≥≤]?\s?\d{1,3}(?:\.\d{1,3})?\s?(?:%(?!\s?\(?(?:(?!(?:after|before|in|with|and|from|at|for|of|e\.?e|[ed]\.?r)[\s.])[^\s,;:()%-]{1,20}\)?[\s-]){0,3}(?:yield|conv)|\s?\(?(?:isolated|brsm|(?:by\s)?(?:NMR|GC))(?![A-Za-z]))|:(?!\s?\d{1,3}(?:\.\d{1,3})?\s?d\.?r(?![A-Za-z])))))/i;
/** Which value a label names. */
const kindOf = (label: string): 'ee' | 'er' | 'dr' => { const l = label.replace(/[^A-Za-z]/g, '').toLowerCase(); return l === 'ee' || l.endsWith('excess') ? 'ee' : l.startsWith('d') ? 'dr' : 'er'; };

/** Whether brackets give another material's ee, er or dr, of the kind of `label`, and nothing else. */
export const ofMaterial = (note: string, label: string): boolean => { const m = MATERIAL_NOTE.exec(note); return !!m && kindOf(m[1]) === kindOf(label); };

/**
 * The text with the value of an ee, er or dr put before the brackets that stand between it and its label, as many characters: "ee (HPLC) =>99%" as
 * "ee=>99% (HPLC)", "ee (starting material 95% ee) => 99% ee" as "ee = 99% (starting material 95% ee)". Only of brackets that say how it was measured
 * or give another material's value, and nothing else, where nothing but the text's end or a mark comes after the value: any other text is left to be read
 * as it is. For Manuscript Check, another material's value is left out (`alone`).
 */
export function valuesFirst(text: string, alone = false): string {
  if (!/[([]/.test(text)) return text;
  const first = text
    .replace(AFTER_NOTE, (m, label: string, typed: string, joint: string, value: string, own: string | undefined, at: number, all: string) => {
      const note = typed.startsWith('[') ? `(${typed.slice(1, -1)})` : typed, kind = kindOf(label), another = ofMaterial(note, label);
      if ((!another && !METHOD_NOTE.test(note) && !(kind === 'ee' && METHOD_COLUMN.test(note))) || value.includes('%') !== (kind === 'ee') || (own && kindOf(own) !== kind)) return m;
      // (a value with its own label after how it was measured, "ee (HPLC) 99% ee", is read as it is)
      if (own && !another) return m;
      // (nor is it the label's where the label has one before it, "94% ee (HPLC) 10%", or where another comes after it, "80%, 99% after recrystallization")
      const after = all.slice(at + m.length, at + m.length + NEXT_REACH);
      if (/[\d%]\s?[)\]]?\s?$/.test(all.slice(Math.max(0, at - 4), at + (/^[^A-Za-z]/.test(label) ? 1 : 0)))) return m;
      // (with how it was measured after it, "= 99% ee (HPLC), 90% yield", as with nothing)
      const told = /^\s?(\([^()]{1,120}\))/.exec(after), noted = told?.[1] ?? '';
      const then = told && METHOD_NOTE.test(noted) ? after.slice(told[0].length) : after;
      if ((!VALUE_ENDS.test(then) || (kind === 'dr' && /^\s?,[\s\d.:<>≥≤]{1,24}d\.?r(?![A-Za-z])/.test(then))) && !ofMaterial(noted, label)) return m;
      // (after a comma only an ee with its minus is the label's, "ee (HPLC), −94%": other numbers there are read as before)
      if (/[,;]/.test(joint) && (kind !== 'ee' || !(/[-−–]/.test(value) || METHOD_COLUMN.test(note)))) return m;
      // (a hyphen or a dash is a minus only after "=" or ":", or against its number after a comma; else it can be either, and a true minus always is one)
      if (/^(?:[<>≥≤]\s?)?[-–]/.test(value) && !/[=:]/.test(joint) && !(/[,;]/.test(joint) && /^(?:[<>≥≤]\s?)?[-–]\d/.test(value))) return m;
      // (a ratio has no minus)
      if (kind !== 'ee' && /[-−–]/.test(value)) return m;
      // (typed with no space, "=>" is "at least" or "more than" after how it was measured, and an arrow after another material's value)
      const arrow = /[-–—=]>/.test(joint) && (another || !joint.includes('=>'));
      const sign = arrow || /^[<>≥≤]/.test(value) ? '' : /[<>≥≤]/.exec(joint)?.[0] ?? '';
      const said = `=${sign}${value.trim()}`, room = m.length - label.length - said.length - note.length;
      if (room < 0) return m;
      if (alone && another) return `${label}${said}`.padEnd(m.length);
      // (the readers know one space at most round "=": what room is left stays in the brackets)
      return `${label}${room > 1 ? ' ' : ''}${said}${room > 0 ? ' ' : ''}${note.slice(0, -1)}${' '.repeat(Math.max(0, room - 2))})`;
    })
    .replace(EE_INSIDE, (m, label: string, how: string, value: string) => {
      const said = `=${value.trim()}`, room = m.length - label.length - said.length - how.length - 2;
      return room < 0 ? m : `${label}${said}${room > 0 ? ' ' : ''}(${how}${' '.repeat(Math.max(0, room - 1))})`;
    });
  return alone ? first.replace(THEN_NOTE, (m, value: string, label: string, note: string) => (ofMaterial(note, label) ? value.padEnd(m.length) : m)) : first;
}

/**
 * The text with each dr and er in the form the readers know, as many characters: "10:1 D.R." as "10:1 d.r.", "er 97/3" as "er 97:3",
 * "er (97:3)" and "er of 97:3" as "er =97:3", "er (HPLC) 97:3" as "er=97:3 (HPLC)", "er (S/R = 3:97)" as "er =3:97 (S/R)", "(97:3) er" as "97:3 er".
 */
export function plainRatios(textIn: string): string {
  if (!/\d\s?(?::|\/|to)\s?\d/.test(textIn)) return textIn;
  const lower = (_m: string, before: string, label: string): string => before + label.toLowerCase();
  const text = slashErs(outsideRatios(textIn)
    .replace(/(\d\s?(?:[:/]|to)\s?\d{1,3}(?:\.\d{1,3})?\s?[)\]]?\s?)([DE](?:\.\s?R\.|R(?!\.?[A-Za-z\d])))/g, lower)
    .replace(/((?:^|[^A-Za-z.]))([DE](?:\.\s?R\.|R\.?))(?=(?:\s?\([^()\d]{1,24}\))?\s?(?:[=:]|of\s|is\s|was\s)?\s?[([]?\s?(?:[SR]\s?[/:]\s?[SR]\s?[=:]?\s?)?[<>≥≤]?\s?\d{1,3}(?:\.\d{1,3})?\s?(?:[:/]|to)\s?\d)/g, lower));
  const put = (m: string, label: string, ratio: string, after: string): string => {
    const pad = m.length - label.length - ratio.length - after.length - 1;
    return pad < 0 ? m : `${label}${' '.repeat(pad)}=${ratio}${after}`;
  };
  // (a label with its ratio before it has that one: "10:1 dr (NMR) 97:3 er", "97:3 er (90:10 hexanes)"; but "dr 10:1 er (97:3)" is the er's)
  const valued = (all: string, at: number, label: string): boolean => {
    const own = /(.{0,12}?)[<>≥≤]?\s?\d{1,3}(?:[.,]\d{1,3})?\s?:\s?\d{1,3}(?:[.,]\d{1,3})?\s?[)\]]?\s?$/s.exec(all.slice(Math.max(0, at - 36), at + (/^[^A-Za-z]/.test(label) ? 1 : 0)));
    return !!own && !LABEL_LAST.test(own[1].replace(/[([]\s?$/, ''));
  };
  return text
    .replace(HOW_FIRST, (m, label: string, how: string | undefined, ratio: string, at: number, all: string) => ((how && (NOT_NOW.test(how) || ELUENT_PAIR.test(all.slice(at + m.length, at + m.length + 60)))) || valued(all, at, label) || LABEL_NEXT.test(all.slice(at + m.length, at + m.length + 12)) ? m : put(m, label, ratio, how ? ` ${how}` : '')))
    .replace(IN_BRACKETS, (m, label: string, order: string | undefined, ratio: string, more: string | undefined, by: string | undefined, at: number, all: string) => {
      const rest = (more ?? by ?? '').trim();
      if (valued(all, at, label) || NOT_NOW.test(rest) || /\d\s?:\s?\d/.test(rest)) return m;
      const way = order?.replace(/\s/g, ''), said = [way, rest].filter(Boolean).join(', '), out = put(m, label, ratio, said && `(${said})`);
      // (with no room for its brackets, "er(S/R3:97)")
      return out === m && way && !rest ? put(m, label, ratio, ` ${way}`) : out;
    })
    .replace(HOW_INSIDE, (m, label: string, how: string, ratio: string, at: number, all: string) => (valued(all, at, label) ? m : put(m, label, ratio, `(${how.trim()})`)))
    .replace(BRACKETS_FIRST, (m, ratio: string, at: number, all: string) => (labelHasOwn(all, at + m.length) || !aloneInBrackets(all, at + m.indexOf(ratio), at + m.indexOf(ratio) + ratio.length) ? m : ' '.repeat(m.length - ratio.length) + ratio));
}

/** Words a compound's or an entry's number follows: that number is a label, though a colon comes after it. */
const LABELLED = /\b(?:compounds?|cmpds?|entry|entries|example|run|table|scheme|figure|no\.?)\s*$/i;
const NUMBERED = /\b(?:compounds?|cmpds?|entry|entries|examples?|runs?|nos?\.?|products|isomers)\s*$/i;
const PRODUCT = /\b(?:products?|isomers?|for)\s*$/i;

/**
 * Whether a ratio written before its "dr" label is that dr as a whole: not with a compound's number
 * taken as its first part ("entry 4:5:1 dr"), and not a ratio or a time standing before a dr that
 * has its ratio after it ("at 12:30:45 dr 5:1"). `value`: the ratio; `end`: where the label ends.
 */
export function drBeforeLabel(text: string, at: number, end: number, value: string): boolean {
  const before = text.slice(Math.max(0, at - 24), at);
  const parts = value.split(':');
  if (ratioAfterIsOwn(text, end)) return false;
  // (one of two ratios with only a comma between them, or the end of one of three parts, "10:1,5:1 dr": unclearRatios)
  if (/\d\s?:\s?\d{1,3},$/.test(before) && unclearRatios(text.slice(Math.max(0, at - 40), end))) return false;
  if (parts.length === 2) return true;
  if (/[\d.]$/.test(before)) return false;
  // (no label has a sign: "compound >20:1:1 dr")
  if (/^[<>≥≤]/.test(value)) return true;
  const [a, b] = parts.map((p) => parseFloat(p));
  // (a first number set apart from the rest, "product 12 : 10:1 dr", is a label unless the parts add up to 100, "90 : 5:5 dr")
  if (/^[\d.]+\s+:\s+[\d.]+:[\d.]/.test(value) && Math.abs(parts.reduce((t, p) => t + parseFloat(p), 0) - 100) > 1) return false;
  // (a first number smaller than the next is a label where the text says or spaces it so: "product 12:90:10 dr", "3: 10: 1 dr", "12 : 95 : 5 dr")
  // (but parts that add up to 100 only with it are one dr, however they are spaced: "5 : 90:5 dr", not "1 : 90:10 dr")
  const rest = parts.slice(1).reduce((t, p) => t + parseFloat(p), 0), whole = Math.abs(a + rest - 100) < 0.3;
  return !(LABELLED.test(before) || (a < b && (PRODUCT.test(before) || (!whole && /^[\d.]+\s*:\s/.test(value)))));
}
