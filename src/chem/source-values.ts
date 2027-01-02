// Reading a measured value out of the text PubChem's sources write ("3.2 kPa (24 mm Hg) at 25 °C",
// "24.4 °C (Tag open cup), 17.8 °C (Tag closed cup)", "1.77 /Sodium hypophosphite monohydrate/"):
// what the Analysis panel (bench.ts) and the Knowledge Base's Physical Constants (kb/compounds.ts)
// both need to know, kept here so that the two never read one record differently.

import { oneSpace } from '../text/space-runs';
import { guardedAt } from '../regex-behind';
// (kept there because the script that builds the compound tables loads that file in Node, where it can import nothing)
import { SLASH_REMARK, ofASolution, saidInSolution, solutionNamed } from '../kb/pubchem-record';

export { SLASH_REMARK, solutionNamed };

export const num = (s: string): number => Number(s.replace('−', '-').replace(/[\s,]/g, ''));
/** Up to `d` decimals, without trailing zeros. */
export const round = (n: number, d: number): number => Number(n.toFixed(d));
export const decimals = (s: string): number => (s.split('.')[1] ?? '').length;
/** °C from a value in °C, °F or K (converted ones to 0.1 °C, or the kelvin value's own decimals). */
export const toCelsius = (s: string, unit: string): number => {
  const n = num(s);
  if (unit === 'F') return round(((n - 32) * 5) / 9, 1);
  if (unit === 'K') return round(n - 273.15, Math.min(6, Math.max(1, decimals(s))));
  return n;
};

/**
 * The text with a number that starts at its decimal point (".9 g/mL", "mp .5 °C", "~.9", "[.9",
 * "Density,.9") written with its zero ("0.9"), so the point is not taken for a separator that hides
 * the digit's place (9). A point right after a digit or a letter is not one that starts a number:
 * "b.p.78 °C" and "ca.9" keep the abbreviation's point. Used by the density, temperature and
 * pressure readers alike.
 */
export const withLeadingZero = (s: string): string => s.replace(/(^|[^\d\p{L}])\.(?=\d)/gu, (_m, pre: string) => `${pre}0.`);

/** The text with a minus written apart from its number ("min, - 2 °C", "MP: - 25 °C") joined to it. A dash after a word or another value ("20 °C - 25 °C") is no minus. */
export const joinedMinus = (s: string): string => s.replace(/(^|[,;:(=<>~≈]|\d ?to )(\s?)[−–-]\s(?=\d)/g, '$1$2-');

/** What a compound does at a temperature its source gives, other than melt or boil. */
export type Change = 'decomposes' | 'sublimes' | 'explodes';
// (a compound that is explosive explodes at no temperature given)
const CHANGES = /\b(?:dec(?![a-z])|decomp|subl(?![a-z])|sublim|explod|explosion)/gi;
/** What stands right before a change that is denied: "does not (readily) decompose", "no (sign of) decomposition", "without decomposition", "not with decomposition". */
const DENIED = /\b(?:(?:does|do|did|will|would) not (?:(?:readily|easily|noticeably|appreciably) )?|(?:(no|without)|not with) (?:(?:any|sign of|signs of|onset of|evidence of|noticeable|appreciable|significant|apparent|visible|thermal) ){0,2})$/i;
/** What else a denial names before its last change: the "decomposition or " of "no decomposition or sublimation", the "melt, sublime or " of "does not melt, sublime or decompose"; not "does not melt, decomposes". */
const LISTED = /(?:(?:melt|boil|dec|subl|explo)[a-z]{0,10}\.?, ){0,3}(?:melt|boil|dec|subl|explo)[a-z]{0,10}\.?,? n?or (?:any )?$/i;
/** The denial that ends right before a change, past what else it denies. */
const denialOf = (before: string): RegExpExecArray | null => DENIED.exec(before.replace(LISTED, ''));
/** Said of it before in the clause, "without decomposition" says that it does: "cannot be distilled without decomposition". */
const NOT_WITHOUT = /\b(?:not|fail(?:s|ed|ure)? to|cannot|never|no|hardly|difficult|impossible|unable)\b|n['’]t\b/i;
/** A denial that holds only up to a temperature, or under vacuum (not at about 1 atm, "at 740 mm Hg", "at 101.3 kPa"; "below 760 mm Hg" is one) or at room temperature: "does not decompose at 100 °C", "no decomposition below 150 °C", "in vacuo", "only under vacuum". */
const ONLY_THERE = /^[a-z]{0,10}\.?,? ?(?:only |solely )?(?:(?:when|if|on|upon|being|during) (?:heated |heating |distilled |distillation )?)?(?:(?:at|below|under|up to|until|to|before|from|between) ?(?:about |approximately |temperatures (?:of|below|under|up to) )?[<~≈]? ?[-−–]?\d{1,5}(?:\.\d{1,3})? ?(?:°|deg|[CFK]\b|(?:to|and|[-−–]) ?[-−–]?\d)|(?:at|under|in|below) (?:a |an )?(?:(?:room|ambient|ordinary|normal) temp|(?:high )?vacu|(?:reduced|lower) press|(?!(?:(?:7\d\d|800)(?:\.\d{1,3})? ?(?:mm(?: ?hg)?|torr)|(?:7\d|80)(?:\.\d{1,2})? ?cm(?: ?hg)?|(?:9[4-9]|10[0-6])(?:\.\d{1,4})? ?kpa|(?:9[4-9]\d|10[0-6]\d)(?:\.\d{1,3})? ?(?:hpa|mbar)|(?:2[89]|3[01])(?:\.\d{1,3})? ?in\.? ?hg|(?:1(?:\.0[0-6]?\d{0,3})?|0?\.9[4-9]\d{0,2}) ?bar)\b)\d{1,4}(?:\.\d{1,4})? ?(?:mm|torr|mtorr|[hk]?pa\b|m?bars?\b|(?:cm|in\.?) ?hg|microns?\b)|0?\.[0-8]\d{0,3} ?atm(?:ospheres?)?\b)|(?:below|under|(?:at )?less than|(?:at )?(?:a )?pressures? (?:below|under|less than|of less than)) (?:about )?(?:atmospheric press|\d{1,4}(?:\.\d{1,4})? ?(?:mm|torr|[hk]?pa\b|m?bars?\b|(?:cm|in\.?) ?hg|atm(?:ospheres?)?\b)))/i;
/** Does the text say the change `what` happens, not only deny it (`limited`: a denial for some conditions only is none)? */
function says(text: string, what: RegExp, limited = false): boolean {
  const t = text.replace(/\s+/g, ' ');
  return [...t.matchAll(what)].some((m) => {
    const before = t.slice(Math.max(0, m.index - 200), m.index), d = denialOf(before);
    return !d || (limited && ONLY_THERE.test(t.slice(m.index, m.index + 100).replace(/^[a-z]{1,16}\.?(?:, (?:melt|boil|dec|subl|explo)[a-z]{0,10}\.?){0,3},? n?or (?:any )?(?=melt|boil|dec|subl|explo)/i, '').replace(/^(?:decomp|explodes?|explosion|sublim|melt|boil)/i, ''))) || (!!d[1] && NOT_WITHOUT.test(before.slice(0, d.index).split(/[;,]|\. /).pop()!));
  });
}
// (both patterns list how a word starts that says what a compound does as it is heated, "melts", "darkens", "turns brown": keep the two lists the same)
/** What is done or made with a solvent, at the end of the text before "with DEC": "azeotrope ", "is miscible ", "washed twice ", "solution ", "1:1 ", "in EC "; not "mixture darkens " or "reacts with water ". */
const MIXED = /(?:\b(?:azeotrop|(?:co-?)?distilled|(?:im)?miscib|mix|blend|dilut|wash|rins|extract|tritur|(?:re)?crystalli[sz]|precipitat|co-?(?:distil|evaporat)|reflux|treat|react|solvat|satur|complex|compar|combin|(?:in)?compatib|solution|electroly|system|ratio|formulat|(?:trans)?esterif)[a-z]{0,12}(?: (?!with\b|melt|boil|distil|subl|explo|fus(?:es|ed|ion)|soften|sinter|shrink|heating|dark|black|brown|turn|chang|discolo|decolo|char|burn|ignit|foam|bubbl|effervesc|evol|gas|los[est]|dissolves|hydroly)[a-z]{1,12}){0,2}|\d ?: ?\d{1,3}|\b(?:EC|PC|DMC|EMC)) $/i;
/** What a decomposition is told of, in the clause before "with DEC": nothing but "slowly ", a temperature or pressure, "mp 126 ", or what happens on heating. */
const TOLD_OF = /^\W*(?:(?:[a-z]{2,14}ly|and|but|also|always|often|sometimes) )*$|\d ?(?:°|deg|[CFK]\b|mm(?!ol)|m?torr|[mhk]?pa\b|m?bar|atm)|(?:^|[^\d:/.])\d{2,4}(?:\.\d{1,2})? $|\b(?:[mb]\.?p\b|react|melt|boil|distil|subl|explo|fus(?:es|ed|ion)|soften|sinter|shrink|heating|dark|black|brown|turn|chang|discolo|decolo|char|burn|ignit|foam|bubbl|effervesc|evol|gas|los[est]|dissolves|hydroly)/i;
/** Is "with DEC" after the text `before` said of a decomposition, as far as that text tells? */
const toldWith = (before: string): boolean => {
  const t = before.replace(/ ?\([^()]*\)/g, '');
  return !MIXED.test(t) && TOLD_OF.test(t.split(/[;,(]|\. /).pop()!);
};
/** What follows a solvent's name: "with DEC as the solvent", "with DEC and EC", "with DEC/DMC". */
const AS_SOLVENT = /^(?: (?:as|present|added)\b| (?:co-?)?solvent| ?(?:and|or|[,/+:]) ?(?:EC|PC|DMC|EMC)\b)/;
/** Is the "DEC" after `word` decomposition, "126 °C with DEC.", "signs of DEC", "results in DEC", not diethyl carbonate, "azeotrope with DEC", "in DEC"? */
const isDecomposition = (word: string, before: string, after: string): boolean =>
  (word === 'with' ? toldWith(before) && !AS_SOLVENT.test(after) : word === 'of' ? /\b(?:signs?|onset) $/i.test(before) : word === 'in' && /\bresult(?:s|ed|ing)? $/i.test(before));
/** The text with the "Dec" of a date, of a count of decimal places, or of a name as another word: "Dec 5, 1992", "12-Dec-1992", "Dec '92", "dec-1-ene". "dec. 1000 °C" and "dec/250 °C" are left. */
const undated = (t: string): string => t
  .replace(/\bdec(?=\.?,? ?(?:\d{1,2},? ?)?\d{4}\b(?!(?:\.\d{1,3})?(?:\s?(?:to|[-–−—])\s?\d{1,5}(?:\.\d{1,3})?)?\s?(?:°|deg|[CFK]\b))|[-/]\d{1,4}\b(?!(?:\.\d{1,3})?(?:\s?(?:to|[-–−—])\s?\d{1,5}(?:\.\d{1,3})?)?\s?(?:°|deg|[CFK]\b))|\.? ?['’]\d\d\b)/gi, 'day')
  // ("to 3 dec. places", "2 dec pl"; and DEC, diethyl carbonate, where the text names it as the solvent)
  .replace(/\bdec(?=\.? ?(?:pl\b|places?\b))/gi, 'day')
  .replace(/\b(in|with|of|from) DEC\b(?! ?\()|\bDEC(?= ?\(diethyl)/g, (m: string, word: string | undefined, at: number, all: string) =>
    (word && isDecomposition(word, all.slice(Math.max(0, at - 120), at), all.slice(at + m.length, at + m.length + 20)) ? m : m.replace('DEC', 'DAY')));
/** Does the text say it decomposes or explodes, "dec." too ("does not decompose" does not; "does not decompose at 100 °C" leaves it open, so it counts)? */
export const saysItBreaksDown = (t: string): boolean => says(undated(oneSpace(plainDegrees(t))), /decomp|explodes?\b|\bdec(?![a-z])/gi, true);
/** From a denied change to the temperature it is denied at: "decomposition below ", "decompose when heated to about "; not past what it does instead, "decompose but distills at ". */
const UP_TO = /^[a-z]*\.?(?: (?!(?:but|and) (?:it |then )?(?:[a-z]{2,14}ly )?(?:melts|boils|distill?s|sublim|decomp))[a-z]{1,12}){0,4} (?:at|below|under|up to|to|until|before|above|between|from)(?: (?:about|approximately|around|ca\.?|temperatures (?:of|below|under|up to)))?(?: ?[-−]?\d{1,4}(?:\.\d{1,2})? ?(?:and|to|[-–−]))? ?[<>~≈]? ?-?$/i;
/**
 * Is the temperature after `before` (its clause so far, back to the last temperature) one that a change is said not to happen
 * at, "no decomposition below 150 °C", "does not decompose at 200 °C"? Not one it melts, boils or sublimes at, "melts without
 * decomposition at 300 °C", nor one of its own after the denial, "does not decompose, 250 °C".
 */
export function deniedAt(before: string): boolean {
  const t = before.replace(/\s+/g, ' ').slice(-200);
  // ("Stable to 250 °C without decomposition", "thermally stable up to about 200 °C": nothing happens there)
  if (STABLE_TO.test(t)) return true;
  const all = [...t.matchAll(/\b(?:dec(?![a-z])|decomp|explo|subl(?![a-z])|sublim|melt|boil)/gi)], m = all[all.length - 1];
  const d = m && UP_TO.test(t.slice(m.index)) ? denialOf(t.slice(0, m.index)) : null;
  // ("does not melt below 300 °C"; not "decomposes without melting at 200 °C" or "does not melt but softens at 120 °C")
  if (m && /^[mb]/i.test(m[0])) return !!d && !/^without$/i.test(d[1] ?? '') && /^[a-z]{4,7}(?: (?:readily|easily|completely|noticeably|appreciably|(?:when|if|on|upon) (?:being )?heat(?:ed|ing))){0,2} (?:at|below|under|up to|to|until|before|above|between|from)\b/i.test(t.slice(m.index));
  return !!d && !/melt|boil|distil|sublim|flash|\b[mb]\.? ?p\b/i.test(t.slice(0, d.index).split(/[;,]|\. /).pop()!);
}
/** Up to a temperature it is said to be stable to. */
const STABLE_TO = /\b(?:thermo)?stable (?:in air |when heated |on heating )?(?:up to|to|until|below|under|at)(?: a)?(?: temperatures?)?(?: of)?(?: up to| below)?(?: at least| over| about| approximately| approx\.?| around| ca\.?)? ?[<>~≈≤≥]? ?$/i;
/** What stands between a temperature a change is denied at and one that belongs to it: "150 °C (302 °F)", "between 100 °C and 150 °C". */
export const WITH_DENIED = /^ ?(?:and|or|to|[-–(\[/=]) ?[<>~≈]? ?$/i;
/** Does the text say it sublimes ("no sublimation" does not)? */
export const saysItSublimes = (t: string): boolean => says(t, /\bsubl(?:im|\b)/gi);
const changeOf = (s: string): Change => (/^s/i.test(s) ? 'sublimes' : /^e/i.test(s) ? 'explodes' : 'decomposes');
/** Said right after a temperature, past the same value in another unit: "(392 °F) (decomposes)", ", dec.", " with slight decomposition", " /Sublimation temperature/". */
const CHANGE_AFTER = /^ ?(?:(?:to|-|–) ?\d{1,5}(?:\.\d{1,3})? ?° ?[CFK]\b ?|\([^()]{1,20}\) ?|approximately ?)?[,(/]? ?(?:with |and |under )?(?:slight |some |partial |rapid |gradual )?(dec(?![a-z])|decomp|subl(?![a-z])|sublim|explod|explosion)([^();,]{0,60})/i;
/** The temperature or vacuum that a change said after another temperature has for itself: "194 °C (sublimes at 135 °C)", "150 °C, decomposes when heated above 200 °C", "(sublimes in vacuo)". */
const ITS_OWN = /\d ?(?:°|deg|[CFK]\b)|\b(?:room|higher|elevated|vacuum|vacuo)\b/i;

/** The property's name with a colon right before what happens instead, the "bp: " of "bp: decomposes at 250 °C": it says of no boiling. */
const BARE_LABEL = /(?:\b[mb]\.? ?p\.?|\b(?:melting|boiling) point) ?: ?$/i;
/** The same before what it is said not to do, the "Boiling point: " of "Boiling point: does not sublime but decomposes at 200 °C". */
const LABEL_OF_DENIAL = /^\W*(?:[mb]\.? ?p\.?|(?:melting|boiling) point) ?: ?(?=(?:do(?:es)?|did|will|would) not |no |without )/i;

/**
 * The change said to happen at a temperature, from the text before it in its own clause ("Decomposes
 * at") and the text after it ("(sublimes)"), or null; `only`: that is all the text says happens there,
 * where "BP: 89 °C (decomposes)" and "Decomposes as it melts at" also boil or melt.
 */
export function changeAt(textBefore: string, textAfter: string): { how: Change; only: boolean } | null {
  const before = undated(textBefore), after = undated(textAfter);
  // (the first change that isn't denied: "does not sublime but decomposes at")
  const all = [...before.matchAll(CHANGES)], but = all.length > 1 ? before.search(/\bbut\b/i) : -1;
  const b = [all[0], ...(but < 0 ? [] : all.slice(1).filter((m) => m.index > but))].find((m) => m && !/\b(?:without|no|not|never) (?:(?!but )[a-z]{1,14} ){0,2}$/i.test(before.slice(0, m.index)));
  if (b) {
    return { how: changeOf(b[0]), only: !/melt|boil|distil|\b[mb]\.? ?p\b/i.test(before.slice(0, b.index).replace(BARE_LABEL, '').replace(LABEL_OF_DENIAL, '').concat(before.slice(b.index)).replace(/\b(?:without|before|not) (?:melt|boil)\w{0,4}/gi, ' ')) };
  }
  if (/^ ?; ?dec(?:omp[a-z]{0,8})?\.?(?: ?$| (?:slowly )?at (?:its |the )?melting)/i.test(after)) return { how: 'decomposes', only: false };
  const a = CHANGE_AFTER.exec(after);
  return a && !ITS_OWN.test(a[2].split('. ')[0]) ? { how: changeOf(a[1]), only: false } : null;
}

/** What may stand between the start of a clause and its value: "~200 °C", "(> 200 °C)". */
const STARTS_VALUE = /^[\s~<>≈≤≥(]*$/;
/** Or, before a temperature that is all its clause says: "ca. 200 °C", "[200 °C]", "about -56.6 °C at 5.2 atm", not "about 5 °C lower" "ca. 100 °C (monohydrate)" or "ca. 25 °C (density 1.2)". */
const STARTS_ABOUT = /^[\s~<>≈≤≥([]*(?:(?:about|approximately|approx\.?|around|circa|ca\.?) ?[~<>≈≤≥]? ?)?$/i;
const ENDS_THERE = /^ ?\]? ?(?:$|[;.]|\((?![^()]{0,40}(?:hydrate|densit|gravity|solub|vapou?r|refract|viscos|flash|rotation|\b[dnD] ?=|g ?\/))|(?:at|under) \d[\d.,]{0,8} ?(?:atm|mm|torr|[km]?pa|m?bar)\b)/i;
/** Does the clause start with the value, from the text `before` it in its clause and the text `after` it? */
export const startsValue = (before: string, after: string): boolean => STARTS_VALUE.test(before) || (STARTS_ABOUT.test(before) && ENDS_THERE.test(after));

/** Water lost, or a glass transition: what happens there is no melting. */
const NOT_MELTING = /\b(?:los(?:es?|t|ing|s of) (?:(?:about|all|its|of|the) ){0,3}(?:(?:\d{1,2}(?:\.\d|\/\d)?|½|half an?|[a-z]{3,5}) ?)?(?:(?:mol(?:es?|ecules?)?|equiv(?:alents?|\.)?) (?:of )?)?(?:(?:crystal|lattice) )?(?:H[2₂]O|water)|water loss|(?:\d{0,2} ?H[2₂]O|water) (?:(?:is|are|was|were) )?(?:lost|loss)|dehydrat(?:es|ion|ed (?=at |above |by |on ))|(?:becomes?|turns) anhydrous|glass[ -]transition)\b/i;
/** Its symbol, "Tg 105 °C"; not TG, thermogravimetry. */
const GLASS = /(?:^|[^-\w])Tg(?!\w)/;
/** The same said right after a temperature: "(loses H2O)", "(−2H2O)", "(glass transition)", "(Tg)"; "(anhydrous)" only names the form that melts. */
const NOT_MELTING_AFTER = /^\)? ?(?:\([^()]{1,20}° ?[CFK]\) ?)?[,(/]? ?(?:[-−–] ?\d{0,2}(?:\.5)? ?H[2₂]O|loses (?:\d{0,2}\.\d ?)?[^;.(),]{0,20}(?:H[2₂]O|water)|dehydrat(?:es|ion)|glass[ -]transition)([^();,]{0,60})/i;
/** And its symbol in brackets, "(Tg)" or "(Tg, DSC)", again not "(TG)". */
const GLASS_AFTER = /^\)? ?(?:\([^()]{1,20}° ?[CFK]\) ?)?[,(/]? ?Tg(?=\)|, ?(?:DSC|DTA|DMA|TMA|onset|midpoint)\b)([^();,]{0,60})/;
/** What says that it melts there as well: "(loses water on melting)", "(dehydration with melting)"; not "before melting", nor a glass from a melt. */
const AS_IT_MELTS = /(?:^|[^a-z])(not )?(?:on|upon|while|when|during|with|and|as it|at|at its|at the) (?:it )?(?:(?:re-?)?melt(?![a-z]{0,3}[ -]?quench)|fusion|m\.? ?p\b)/i;
/** And in the next words of its brackets: "(loses water, melts)". */
const THEN_MELTS = /^, ?(?:and )?(?:melts|melting|m\.? ?p\.?) ?\)/i;
/** Or at another temperature: "(loses water and melts at 180 °C)". */
const MELTS_ELSEWHERE = /^[^\d]{0,20}\b(?:(?:re-?)?melts|(?:re-?)?melting|m\.? ?p\.?) (?:at |of )?(?:about |ca\.? ?|[~≈<>≤≥] ?)?\d/i;
const thenMelts = (a: RegExpExecArray, after: string): boolean => !/glass|Tg\b/i.test(a[0]) && THEN_MELTS.test(after.slice(a[0].length));
const meltsToo = (a: RegExpExecArray): boolean => { const m = AS_IT_MELTS.exec(a[1]); return !!m && !m[1] && !/glass|Tg\b/i.test(a[0]) && !/^[a-z]{0,3},? (?:(?:much |shortly |soon |immediately )?(?:later|after(?:wards?)?)|subsequently|thereafter|eventually|on further|then|only|at (?:about |ca\.? |~ ?)?\d|at (?:a )?higher|above|not|never|(?:is|was) not)(?![a-z])/i.test(a[1].slice(m.index + m[0].length)); };
/** Whether a remark after a temperature says that water is lost as it melts there. */
export const losesWaterMelting = (after: string): boolean => { const a = NOT_MELTING_AFTER.exec(after); return !!a && (meltsToo(a) || thenMelts(a, after)); };
/** Whether a remark after a temperature says that water is lost there and it does not boil: "120 °C (loses H2O)", no boiling point. */
export const losesWaterAt = (before: string, afterIn: string): boolean => {
  // (nor one it melts at then, "(loses 0.5 H2O; remelts at 200 °C)")
  if (/(?:^|[^a-z])re-?melts(?: again)?(?: at)? ?[~<>≈]? ?$/i.test(before)) return true;
  // (or as "(with loss of water)")
  const after = besideOther(afterIn).replace(/^( ?[,(]? ?)(?:with (?:the )?)?loss of (?=[^;.(),]{0,20}(?:H[2₂]O|water))/i, '$1loses ');
  const a = NOT_MELTING_AFTER.exec(after);
  return !!a && !/glass/i.test(a[0]) && !ITS_OWN.test(a[1]) && !/boil|distil|\bb\.? ?p\b/i.test(before + a[1]) && !/dec|subl|expl/i.test(`${before} ${after.slice(0, 60)}`);
};
/** What follows a temperature, past the same one in another unit or a word on its source: "/ 248 °F (loses H2O)", "(lit.) (loses H2O)". */
const besideOther = (after: string): string => after.replace(/^ ?\/ ?[-−]?\d{1,4}(?:\.\d{1,2})?(?: ?(?:to|[-–−]) ?\d{1,4}(?:\.\d{1,2})?)? ?(?:° ?[CFK]|K)(?![A-Za-z])/, '').replace(/^ ?\((?:lit|literature|reported)\.?\)/i, '');
/** Whether what a source says happens at a temperature is the loss of water or a glass transition, not melting, from the text `before` it in its
 *  own clause ("loses 2H2O at", "Glass transition temperature:") and `after` it; never where it is said to melt or decompose there. */
export function meltsNot(before: string, afterIn: string): boolean {
  const after = besideOther(afterIn);
  if (/melt|\bm\.? ?p\b|fusion/i.test(before)) return false;
  const a = NOT_MELTING_AFTER.exec(after) ?? GLASS_AFTER.exec(after);
  // (it melts at a temperature of its own: "(loses water and melts at 180 °C)")
  if (a && MELTS_ELSEWHERE.test(a[1])) return true;
  if (changeAt(before, after)) return false;
  if (a && thenMelts(a, after)) return false;
  return NOT_MELTING.test(before) || GLASS.test(before) || (!!a && !ITS_OWN.test(a[1]) && !meltsToo(a) && !/dec|^[\s:=]{0,3}(?:(?:is|was) )?(?:not (?:observed|seen|detected|found)|none|absent)\b/i.test(a[1]));
}

/** A tolerance after a value ("± 2", "+/- 10", "+ or - 4"): part of that value, not a value of its own. */
// redos-ok: its callers make a run of spaces one space first
export const TOLERANCE = /\s*(?:±|\+\s*\/?\s*[-−]|\+\s*or\s*[-−]|plus or minus)\s*\d+(?:\.\d+)?/gi;

const MORE = /(?:>|≥|>=|=>|>\/=|\b(?:(?:greater than|above|more than|higher than)(?:,? or equal to)?|over|exceed(?:s|ing)?|in excess of|at least))\s*$/;
const LESS = /(?:<|≤|<=|=<|<\/=|\b(?:(?:less than|below|lower than)(?:,? or equal to)?|under|at most|up to))\s*$/;
/**
 * < > ~ written before a value: "greater than 200 °F", "Approximately 150", "<-10", ">= 280"; "not
 * more than 5" is a value up to 5, <, and "not less than 5" is >.
 */
export function qualifier(before: string): string {
  const b = before.slice(-32).toLowerCase();
  const hit = MORE.exec(b) ?? LESS.exec(b);
  // (kept from exceeding 5 is up to 5; from above 5 is above it)
  if (hit) return MORE.test(b) !== (/\b(?:(?:not?|never)(?: to)?|without|avoid(?:ing)?)\s*$/.test(b.slice(0, hit.index)) || (/^exceed/.test(hit[0]) && /\bfrom\s*$/.test(b.slice(0, hit.index)))) ? '>' : '<';
  return /(?:~|≈|\b(?:approx\.?|approximately|about|ca\.?|circa|around|roughly))\s*$/.test(b) ? '~' : '';
}

// ---------------------------------------------------------------- vapor pressure

/** A temperature with its pressure, "25 °C, 10 mm Hg" or "25 °C (10 mm Hg)", or the other way round: the pressure in [1] or [2]. */
const TEMPERATURE_PRESSURE = /[-−]?\d{1,4}(?:\.\d{1,3})? ?°? ?[CFK] ?[,:=;(] ?(\d{1,5}(?:\.\d{1,4})? ?(?:mm ?Hg|[Tt]orr|[hkm]?Pa|m?bar|atm))\)?|(\d{1,5}(?:\.\d{1,4})? ?(?:mm ?Hg|[Tt]orr|[hkm]?Pa|m?bar|atm)) ?(?:at|@|[,:=;]) ?[-−]?\d{1,4}(?:\.\d{1,3})? ?°? ?[CFK](?![A-Za-z])/g;
/** About 1 atm, at which a temperature is the normal boiling point as well. */
const ONE_ATM = /^(?:7\d\d(?:\.\d{1,4})? ?(?:mm|[Tt]orr)|1(?:\.0{1,4})? ?(?:atm|bar)|10[01](?:\.\d{1,4})? ?kPa|101[0-9](?:\.\d{1,4})? ?(?:hPa|mbar))/;
/** A text without the lines of temperatures and pressures alone under one that starts with "vapor pressure", which go on with it: "vapor pressure: 20 °C, 5 mm Hg" and "25 °C, 10 mm Hg" below it. */
export function withoutVaporLines(text: string): string {
  if (!text.includes('\n') || !/vapou?r|VP/i.test(text)) return text;
  let below = false;
  return text.split(/\r?\n/).filter((line) => {
    if (/^\s{0,9}(?:vapou?r pressures?|VP)(?![A-Za-z])/i.test(line)) { below = true; return true; }
    if (!below || !line.trim()) return true;
    const pressures: string[] = [];
    const rest = line.slice(0, 2000).replace(/[^\S\n]{1,9}/g, ' ').replace(TEMPERATURE_PRESSURE, (_m, a?: string, b?: string) => { pressures.push(a ?? b ?? ''); return ''; });
    below = pressures.length > 0 && /^[\s;,.]*$/.test(rest) && line.length <= 2000 && !pressures.some((p) => ONE_ATM.test(p));
    return !below;
  }).join('\n');
}

/** The start of a unit's written-out multiple as its symbol has it. */
const MULTIPLES: Record<string, string> = { micro: 'µ', milli: 'm', hecto: 'h', kilo: 'k', mega: 'M' };
/** Bars and pascals after a number as their symbols: "5 bars" as "5 bar", "0.5 millibars" as "0.5 mbar", "2 kilopascals" as "2 kPa". */
export const pressureUnits = (text: string): string => text
  // (the property's name cut short, "vap. pressure", "vap. press.")
  .replace(/\bvap(?:\. ?|\s)press(ures\b|ure\b|\.|\b)/gi, (_m, end: string) => `vapor pressure${end.toLowerCase() === 'ures' ? 's' : ''}`)
  // (megabars, "5 Mbars", are left as they are written: no millibars)
  .replace(/(\d ?\[?)(mbars|bars|(micro|milli)bars?)\b/gi, (all, n: string, unit: string, of: string | undefined) => unit === 'Mbars' ? all : `${n}${of ? MULTIPLES[of.toLowerCase()] : /^m/i.test(unit) ? 'm' : ''}bar`)
  .replace(/(\d ?\[?)(milli|hecto|kilo|mega)?pascals?\b/gi, (_m, n: string, of: string | undefined) => `${n}${of ? MULTIPLES[of.toLowerCase()] : ''}Pa`)
  // (a space between thousands, "100 °C at 1 333 Pa", ", 1 013 mbar" or "101 325 Pa", as a comma; "vapor pressure at 25 100 Pa" is 25 °C and 100 Pa, and "at 5 123 Pa" 5 °C and 123 Pa)
  .replace(/(^|[,;:([/@~<>≈=] ?|[CFK]\)? at |\bpressure |\bVP |\bunder |\bca\.? |\babout )(\d|10[01]) (\d{3}(?:\.\d{1,4})? ?(?:[hk]?Pa|mbar|torr|mm ?Hg))\b/gi, '$1$2,$3');

// (an exponent's minus may be the true minus, "1.2e−3 mm Hg"; a number's digits at most 40, as a run of
// "1,1,1…" with no unit after it was read again from each digit: seconds at 20,000. Never read from
// inside a longer number: the last 40 digits of 1 and 40 zeros are no reading (guardedAt: old WebKit
// can't read a lookbehind), nor a number's decimals, the 5 of a "17.5" it can't read whole, or what
// follows a comma inside a number; a comma after a word or a unit, "at 20 °C,17.5 mm Hg", is only
// punctuation. A comma is part of a number only before each three digits: "25,17.5 mmHg" is no 2517.5)
// redos-ok: a run of spaces is one space by then (oneSpace), and the digits are at most 40
const VP_PATTERN = guardedAt(/((?:\d{1,3}(?:,\d{3}){1,12}|\d{1,40})(?:\.\d+)?(?:\s*[xX×]\s*10\s*\^?\s*[-+−]?\d+|e[-+−]?\d+)?)\s*(mm ?Hg|mmHg|torr|kPa|hPa|MPa|Pa|atm|mbar|[µμu]bar|bar|psi)\b/gi,
  (at, t) => !/\d/.test(t[at - 1] ?? '') && !/\d ?e ?[-+−–]? ?$/i.test(t.slice(Math.max(0, at - 6), at)) && !/\d[.,]$/.test(t.slice(Math.max(0, at - 2), at)));
/** The unit written in square brackets, "118 [mm Hg] @20 °C", as many records have it. */
const BRACKETED_UNIT = /\[ ?(mm ?Hg|torr|kPa|hPa|MPa|Pa|atm|mbar|[µμu]bar|bar|psi) ?\]/gi;
/** A number and a dash or ^ right before a reading: a range's first number, or a power of ten that lost its raised digits. */
const BEFORE_DASH = /(\d+(?:\.\d+)?)( ?)(\^? ?[-−–]|\^)( ?)$/;
/** A range's first number written with "to" ("10 to 12 mm Hg"). */
const BEFORE_TO = /(?:^|[^\d.,])(\d+(?:\.\d+)?) ?to ?$/i;
/** A range's first number with a power of ten of its own ("1.0e+2 - 2.0e+3 Pa", "1 x 10^2 to 3 x 10^2 Pa"): the number, then its power. */
const BEFORE_POWER = /(?:^|[^\d.,]|(?:^|[^\d.,]),)(\d{1,20}(?:\.\d{1,20})?)(?: ?[xX×] ?10 ?\^? ?|e)([-+−]?\d{1,3}) ?(?:[-−–]|to) ?$/i;
/** The same before a second that is a bare power of ten, "10^-7–10^-6", "10-7 to 10-6" or "5 x 10^-7 - 10^-6": the first's number, if any, and its power. */
const BEFORE_BARE_POWER = /(?:^|[^\d.,]|(?:^|[^\d.,]),)((?:(\d{1,20}(?:\.\d{1,20})?) ?[xX×] ?)?10 ?(?:\^ ?([-+−–]?)|([-−–]))(\d{1,3})) ?(?:[-−–]|to) ?$/i;
/** BEFORE_BARE_POWER in `text`, but not the power of a number that can't be read, "1,5 x 10^2 - ". */
const bareBefore = (text: string): RegExpExecArray | null => { const m = BEFORE_BARE_POWER.exec(text); return m && /[xX×] ?$/.test(text.slice(0, m.index + m[0].indexOf(m[1]))) ? null : m; };
/** The value of a BEFORE_BARE_POWER. */
const bareValue = (m: RegExpExecArray): number => Number(`${m[2] ?? 1}e${/[-−–]/.test(m[3] || m[4] || '') ? '-' : ''}${m[5]}`);
/** What a unit conversion or a saturated-air figure says before its own pressure ("1 mg/L = 137.2 ppm at 25 °C 760 mm Hg"). */
const CONVERSION = /\bppm\b|\bmg\/(?:l|cu ?m)\b|saturated air/i;
/** "VP:" or "Vapor pressure" with no other number between it and the reading. */
const VP_LABEL = /\b(?:VP|vapou?r pressures?)\b[^\d;]*$/i;
/** The same pressure again in another unit, straight after the first: "(24 mm Hg)", "/SRC: 4.89X10-14 mm Hg/", "(1 hectoPa)". */
const SECOND_PRESSURE = /^ ?(?:\((?:SRC:)? ?(?:[<>~]|(?:ca|approx)\.? |about )? ?\d[^();°]{0,30}(?:Hg|torr|Pa|Pascals?|atm|bar|psi) ?\)+|\/(?:SRC:)? ?[<>~]? ?\d[^/;°]{0,30}(?:Hg|torr|Pa|Pascals?|atm|bar|psi) ?\)?\/)/i;
/** A temperature right after a pressure ("at 25 °C", "(20 °C)", "@ 20 °C"). */
const AT_AFTER = /^\s*(?:\(\s*)?(?:(?:at|@)\s*)?((?:minus |[-–−])?\d+(?:\.\d+|,\d{1,2}(?=\s*(?:°|deg)))?)\s*(?:°\s*|deg(?:rees?)?\.?\s*)?([CFK])\b/i;
/** One after a comma, ", at 20 °C", with nothing after it that it could be of. */
const AFTER_ITS_COMMA = /^ ?, ?(?:at|@) ?(?:minus |[-–−])?\d{1,3}(?:[.,]\d{1,2})? ?(?:°|deg[a-z.]{0,5})? ?[CFK]\b(?=[^\d:<>~≈≤≥]{0,60}(?:$|[;,.](?! ?(?:[<>~≈≤≥] ?)?\d)))/i;
/** A temperature right before a pressure, with a colon ("At 20 °C: 2.3 kPa", "(77 °F): 0.6 mmHg", or one that starts its clause). */
const AT_BEFORE = /(?:\bat|@|\(|^|;) ?((?:minus |[-–−])?\d+(?:\.\d+|,\d{1,2}(?= ?(?:°|deg)))?) ?(?:°|deg[a-z]*\.?)? ?([CFK]) ?\)? ?: ?$/i;
/** The same in brackets with no colon, "(20 °C) 12 hPa": only where it starts its clause or follows "vapor pressure", as after a pressure it is that one's. */
const AT_IN_BRACKETS = /(?:^|;|\b(?:VP|vapou?r pressures?)[,:]?) ?[([] ?(?:at |@ ?)?([−-]?\d+(?:\.\d+)?) ?(?:°|deg[a-z]*\.?)? ?([CFK]) ?[)\]] ?$/i;
/** Another temperature in brackets and its own pressure after a reading: "(20 °C) 12 hPa (50 °C) 40 hPa". */
const NEXT_IN_BRACKETS = /^ ?,? ?[([][^()[\]]{1,20}[)\]] ?(?:[<>~≈≤≥]|(?:less than|greater than|about|around|approximately|circa|roughly|ca\.?|approx\.?) )? ?\d/i;
/** One that starts its clause or follows the property's name, with a comma after it: "25 °C, 10 mm Hg", "vapor pressure: 25 °C, 10 mm Hg". */
const AT_BEFORE_COMMA = /(?:^|;|\b(?:VP|vapou?r pressures?) ?[:=,]?) ?(?:at |@ ?)?((?:minus |[-–−])?\d+(?:\.\d+|,\d{1,2}(?= ?(?:°|deg)))?) ?(?:°|deg[a-z]*\.?)? ?([CFK]) ?, ?$/i;
/** A limit's words between that temperature and the pressure. */
const LIMIT_WORDS = /(?:[<>~≈≤≥]|less than|greater than|about|around|approximately|\b(?:circa|roughly|ca\.?|approx\.?)) ?$/i;

/** A temperature in °C from °C, °F or K, when it is one a vapor pressure is measured at (−150 to 500 °C); else null. */
function saneCelsius(m: RegExpExecArray | null): number | null {
  if (!m) return null;
  // ("minus 20", "–20" and the decimal comma of "25,0")
  const v = num(m[1].replace(/^(?:minus |–)/i, '-').replace(/,(?=\d{1,2}$)/, '.')), u = m[2].toUpperCase();
  const c = u === 'C' ? v : u === 'F' ? ((v - 32) * 5) / 9 : v - 273.15;
  return isFinite(c) && c >= -150 && c <= 500 ? Math.round(c * 100) / 100 : null;
}

/** A vapor pressure as a source writes it: the number (a range's last, with `low` its first), its unit, the < > ~ before it, and the temperature (°C) written with it. */
export interface VaporPressure { v: number; low: number; unit: string; q: string; atC: number | null }

/** A × written another way between a number and a power of ten: "1.5·10^3", "3 * 10^2", "3 times 10^2". */
const TIMES_TENS = /(\d) ?(?:[·*⋅∙•✕✖]|times\b|(?:multiplied )?by\b) ?(?=10 ?\^)/gi;
/** A power of ten with no number before it, 10^3 or 10^+3, or one written 8.10^2: given the number and × that the readings below look for. */
const BARE_TENS = /(?:([1-9])\.)?10\^ ?\+?(?=\d{1,3}(?!\d))/g;
const plainTens = (text: string): string => text.replace(TIMES_TENS, '$1x').replace(BARE_TENS, (all: string, n: string | undefined, at: number, whole: string) => {
  const before = whole.slice(Math.max(0, at - 6), at);
  return /(?:^|[\s([:=<>≤≥~≈–—−-])$/.test(before) && !/(?:[\d.,xX×·*⋅∙•✕✖]|by|times) ?$/i.test(before) ? `${n ?? 1}x10^` : all;
});
/** A range's first number with the unit of its last, "100 Pa to 500 Pa". */
const UNIT_TWICE = /(\d) ?(mm ?Hg|torr|kPa|hPa|MPa|Pa|atm|mbar|bar|psi) ?(to|[-−–—]) ?((?:[<>~≈≤≥] ?|(?:ca|approx)\.? ?|about )?\d[\d.,]{0,12}(?: ?[xX×] ?10 ?\^? ?[-+−]?\d{1,3}|e[-+−]?\d{1,3})? ?\2(?![A-Za-z]))/gi;
/** A vapor pressure's text with its ranges written one way: "10^2 to <500 Pa", "10^2 Pa to 500 Pa" and "10^2 — 500 Pa" as "1x10^2 to 500 Pa". */
const plainRange = (text: string): string => plainTens(text).replace(/(^|[^\d.,])0,(?=\d)/g, '$10.').replace(/(^|[^\d.,])([1-9]\d{0,2}(?:,\d{3}){1,3})(?!\d)/g, (_, b: string, n: string) => b + n.replace(/,/g, ''))
  .replace(UNIT_TWICE, '$1 $3 $4').replace(/(\d) ?— ?(?=\d)/g, '$1 - ').replace(/(\d) ?(to|[-−–]) ?(?:[<~≈≤] ?|(?:ca|approx)\.? ?|about )(?=\d)/gi, '$1 $2 ');

/**
 * The vapor pressure a source's text gives. A power of ten that lost its raised digits ("10-7 mm Hg")
 * is read as one, or passed over when it can't be told from a range ("10-12 mm Hg", unless `ranges`
 * says to take that as one); the 760 mm Hg of a unit conversion is not a vapor pressure.
 */
export function readVaporPressure(text: string, ranges = false): VaporPressure | null {
  // (runs of spaces read as one: TOLERANCE and VP_PATTERN would retry from each space of a long run;
  // "deg. C" written "deg C", so its point doesn't end the clause)
  const t = plainRange(pressureUnits(withLeadingZero(oneSpace(text)))).replace(TOLERANCE, '').replace(BRACKETED_UNIT, '$1').replace(/\batmospheres?\b/gi, 'atm').replace(/\b(deg(?:rees?)?)\. ?(?=[CFK]\b)/gi, '$1 ');
  type Hit = { end: number; at: number; v: number; low: number; unit: string };
  // The temperature is read from the reading's own clause: a text with several, "20 Pa at 25 °C;
  // 1.2e-3 Pa at 80 °C" or "vapor pressure 3 kPa, mp 5 °C", never pairs one with another's. The same
  // pressure in a second unit stands between the two in many records ("3.2 kPa (24 mm Hg) at 25 °C"),
  // so it is taken out first, as is the bracket that closes when the reading is itself the second one.
  const atC = (h: Hit): number | null => {
    const after = t.slice(h.end, h.end + 400).split(';')[0];
    // (", at 20 °C" is this one's, but not where another pressure or a colon follows it, or where it has one before it)
    const ahead = t.slice(Math.max(0, h.at - 80), h.at).replace(LIMIT_WORDS, ''), comma = !AT_BEFORE.test(ahead) && !AT_IN_BRACKETS.test((h.at > 80 ? '…' : '') + ahead) && AFTER_ITS_COMMA.test(after), rest = (comma ? after.replace(',', ' ') : after).replace(SECOND_PRESSURE, '').replace(/^ ?[)/]+ ?(?=at\b|@)/i, ' ').split(/,(?!\d{1,2} ?(?:°|deg))|\. /)[0];
    const before = (h.at > 80 ? '…' : '') + ahead;
    const bracketed = AT_IN_BRACKETS.exec(before);
    if (bracketed && NEXT_IN_BRACKETS.test(after)) return saneCelsius(bracketed);
    return saneCelsius(AT_AFTER.exec(rest) ?? AT_BEFORE.exec(before) ?? bracketed ?? AT_BEFORE_COMMA.exec(before));
  };
  let first: Hit | null = null;
  for (const m of t.matchAll(VP_PATTERN)) {
    // (only the text just before is looked at, so a long text stays quick)
    const before = t.slice(Math.max(0, m.index - 120), m.index);
    const s = m[1].replace(/,/g, '').replace(/\s/g, '').replace('−', '-');
    const sci = /^([\d.]+)[xX×]10\^?([-+−]?\d+)$/.exec(s);
    // (as one number, 5e-324: calculated as 5 * 10 ** -324 the power of ten is too small to hold and gives 0)
    let v = sci ? Number(`${sci[1]}e${sci[2].replace('−', '-')}`) : Number(s);
    let at = m.index, low = v;
    // (a first number that is a bare power of ten, before a second with a number of its own: "10^2 - 3x10^2 Pa")
    // (or before a second written 3e2, or a plain one, "10^2 to 500 Pa"; with its raised digits lost, "10-7 - 5", only where the second is a plain number below 1 and the power one digit)
    const power10 = bareBefore(before), bare = power10 && (sci || /e/i.test(s) || power10[1].includes('^') || v < 1 && power10[5].length === 1) ? power10 : null, least = bare ? bareValue(bare) : NaN;
    const power = BEFORE_POWER.exec(before), dash = BEFORE_DASH.exec(before), to = BEFORE_TO.exec(before);
    if (bare && least < v) {
      low = least;
      at -= bare[0].length - bare[0].indexOf(bare[1]);
    } else if (bare && !sci && bare[1].includes('^')) continue;
    else if (power) {
      const from = Number(`${power[1]}e${power[2].replace('−', '-')}`);
      if (from >= v) continue;
      low = from;
      at -= power[0].length - power[0].indexOf(power[1]);
    } else if (dash) {
      const [all, lowText, gap, sign, gap2] = dash;
      const alone = !/[\d.,xX×] ?$/.test(before.slice(0, dash.index));
      if (lowText === '10' && alone && /^\d{1,2}$/.test(s) && sign !== '^' && (sign.startsWith('^') || (!gap && !gap2 && Number(s) < 10))) {
        // "10-7 mm Hg" is 10⁻⁷ whose raised digits were lost, not 7
        v = low = Number(`1e-${s}`);
        at -= all.length;
        const ahead = before.slice(0, dash.index), from = bareBefore(ahead), e = from ? null : BEFORE_POWER.exec(ahead);
        const first = from ? bareValue(from) : e ? Number(`${e[1]}e${e[2].replace('−', '-')}`) : NaN, m0 = from ?? e;
        if (m0 && first < v) { low = first; at -= m0[0].length - m0[0].indexOf(m0[1]); }
      } else if (!alone || sign.startsWith('^') || Number(lowText) >= v || (!ranges && lowText === '10' && !gap && v <= 15)) continue; // an exponent, or one that can't be told from a range ("3.0X01-2", "10-12")
      // (the number before the dash is a power of ten's own digits, of a first number that can't be read, "1,5x10^2 - 3x10^2 Pa")
      else if (!/(?:\^ ?[-+−]?|\d ?e[-+−]?)$/i.test(before.slice(0, dash.index))) {
        // (a range starts at its first number: the temperature or the < before it is the reading's, "at 20 °C: 5-6 mm Hg")
        low = Number(lowText);
        at -= all.length;
      }
    } else if (to && Number(to[1]) < v) {
      low = Number(to[1]);
      at -= to[0].length - to[0].indexOf(to[1]);
    }
    if (!Number.isFinite(v)) continue;
    const labelled = VP_LABEL.exec(before);
    // (the clause the reading is in, up to it, or from its own label: "1 ppm = 4.1 mg/cu m, VP: 0.5 mm Hg")
    if (CONVERSION.test(labelled ? labelled[0] : before.split(/;|\.\s/).pop()!)) continue;
    const hit: Hit = { end: m.index + m[0].length, at, v, low, unit: m[2] };
    // a labeled pressure is taken over one before it ("1 atm boiling; vapor pressure 1.2e-3 mm Hg"),
    // unless that one starts the text with a temperature of its own ("1 mm Hg at 20 °C; vapor pressure, kPa: 5 kPa at 100 °C")
    if (labelled && !(first && !/[a-z\d]/i.test(t.slice(0, first.at).replace(LIMIT_WORDS, '')) && atC(first) !== null)) { first = hit; break; }
    first ??= hit;
  }
  if (!first) return null;
  return { v: first.v, low: first.low, unit: first.unit, q: qualifier(t.slice(Math.max(0, first.at - 32), first.at)), atC: atC(first) };
}

// ---------------------------------------------------------------- flash point

/**
 * A temperature with its unit, where the text after a reading stops being about it ("260 °C, 186 °C
 * at 0.05 mm Hg"), unless it is the same reading in another unit ("195 °C (383 °F) at 10 mm Hg").
 */
const NEXT_TEMP = /([-−]?\d+(?:\.\d+)?)\s*(°\s*[CF]|deg(?:ree)?s?\s*[CF]|[CF]|K)(?![A-Za-z])/g;

/** Where the text after a reading in `unit` at `c` °C stops being about it: the next other reading, or its end. */
export function ownPart(text: string, unit: string, c: number): string {
  for (const m of text.matchAll(NEXT_TEMP)) {
    const u = /F$/.test(m[2]) ? 'F' : m[2] === 'K' ? 'K' : 'C';
    // (the same value in another unit, with only brackets or punctuation before it: the same reading)
    if (u !== unit && /^[\s()[\],;=/]*$/.test(text.slice(0, m.index)) && Math.abs(toCelsius(m[1], u) - c) <= 1.5) continue;
    return text.slice(0, m.index);
  }
  return text;
}
/** A reading's value again in brackets, whatever its unit (sources misprint one: "404 °F (207 °F) (Closed cup)"). */
export const SAME_IN_BRACKETS = /^ ?\( ?(?:less than |greater than |below |above |under |over |about |[<>~≈] ?)?[-−]?\d{1,6}(?:\.\d{1,6})? ?(?:° ?[CF]|deg[a-z]{0,6}\.? ?[CF]|K) ?\)/i;
/**
 * Whether a flash point's own text says it was measured in a closed cup: the cup named first after it
 * ("110 °C (open cup) ... 118 °C (closed cup)" is cut before the 118 by ownPart), or named just before
 * it ("closed cup: 92 °F"). A Tag tester comes as an open cup too, so "tag" alone counts only when
 * "open" doesn't follow.
 */
export function closedCup(own: string, lead: string): boolean {
  const cup = /(closed|\bc\.?c\.?\b|\btag\b(?![\s(,]*open))|\bopen\b|\bo\.?c\.?\b/i.exec(own.replace(/(?:closed|open)(?:[ -]cup)?\s*[:=]\s*$/i, '')); // (a label at its end is the next reading's)
  return cup ? cup[1] !== undefined : /(?:closed(?:[ -]cup)?|\bc\.?c\.?)\s*[:=]\s*$/i.test(lead);
}
// ---------------------------------------------------------------- density

/** The density of a powder with the air between its grains, not the compound's: "0.28 (bulk)", "packed: 0.515 g/cu cm". */
const BULK = /\b(?:bulk|packed|tapped|loose(?:ly)?)\b/i;
/** Whether a density is a powder's bulk density, from the text before it and after it in its clause ("1.5 g/cu cm (loosely packed 0.8)" is not: that word has a number of its own). */
export function isBulk(before: string, after: string): boolean {
  if (BULK.test(before)) return true;
  const m = BULK.exec(after);
  if (!m) return false;
  return !/^[^\d;@]{0,30}\d+(?:\.\d+)?(?! ?(?:°|deg|[CFK]\b))/i.test(after.slice(m.index).replace(/\bat ?(?=\d)/gi, '@'));
}
/**
 * What a density was measured at, at the start of the text after it: a temperature ("at 20 °C", "20 C",
 * "293 K", "20-25 °C", "20 ± 1 °C", "20 °C/4 °C") or a pressure ("101.3 kPa", "/1 atm", "760 mm Hg", "1.013 x 10^5 Pa").
 */
const CONDITION = /^(?:\/ ?)?(?:(?:at|@|and) ?)?(?:t ?= ?)?(?:(?:about|approx\.?|ca\.?|[~≈]) ?)?[-−]? ?\d{1,7}(?:[.,]\d{1,6})?(?:e[-+]?\d{1,2})?(?: ?(?:to|±|\+ ?\/ ?[-−]|[-–/]) ?[-−]?\d{1,7}(?:\.\d{1,6})?)?(?: ?[x×] ?10 ?\^? ?\d)? ?(?:(?:°|deg(?:rees?)?) ?(?:C(?:elsius)?|F(?:ahrenheit)?|K(?:elvins?)?)?|C(?:elsius)?|F(?:ahrenheit)?|K(?:elvins?)?|mm\.? ?(?:of ?)?(?:Hg|mercury)|torr|[kMh]?Pa|atm(?:ospheres?)?|m?bars?|psia?)(?![a-z\d])(?: abs(?:olute|\.)?(?![a-z]))?(?: ?\/ ?[-−]?\d{1,2}(?:\.\d{1,2})?(?![\d.]| ?[a-z°]))?/i;
/** The same with no number: "at STP", "room temperature", "at its boiling point", "standard conditions". */
const NAMED_CONDITION = /^(?:(?:at|@|under) ?)?(?:(?:the|its) )?(?:(?:normal )?boiling point|(?:standard|normal|std\.?|ambient) (?:conditions|temperature and pressure|temperature|pressure)|STP|NTP|RT|room temp(?:erature|\.)?)(?![a-z\d])/i;
/** A density's own unit in brackets ("(kg/m³)"), at the start of the text after it. */
const UNIT_IN_BRACKETS = /^\( ?k?g ?\/ ?(?:cu\.? ?c?m|c?m ?\^? ?[3³]|dm ?\^? ?[3³]|cc|m?L) ?\)/i;
/** What a source's year or an evaluation says in brackets there: "(USCG, 1999)", "(lit.)", "(est)". */
const REMARK_TAG = /^ ?\((?:(?:NTP|USCG|EPA|NFPA|NIOSH|OSHA|NOAA|ILO|ICSC)[^()]{0,12}|lit\.?|est\.?|estimated?|calc\.?)\)/i;
/** The same anywhere in a text. */
const REMARK_TAGS = / ?\((?:(?:NTP|USCG|EPA|NFPA|NIOSH|OSHA|NOAA|ILO|ICSC)[^()]{0,12}|lit\.?|est\.?|estimated?|calc\.?)\)/gi;
/** A text without the conditions it starts with, and the punctuation round them (a point only before a bracket or a small letter: "1 atm. (g/L)"). */
export function pastConditions(text: string): string {
  let s = text;
  for (let was = ''; was !== s;) {
    was = s;
    s = s.replace(/^[ ,)\]}:]+/, '').replace(REMARK_TAG, '').replace(/^(?:[ ,()[\]{}:]|\.(?= ?[([a-z]))+/, '').replace(CONDITION, '').replace(NAMED_CONDITION, '');
  }
  return s;
}
/** The word gas or vapor as the state a density is of, not the start of another word ("gas-free", "vapor-tight"). */
const STATE = /^(?:(?:as|in|for|of|the|an?|cold|dry|relative|saturated) ){0,3}(?:gas(?:eous|es)?|vapou?rs?)(?:[ -]phase| state)?( density| specific gravity)?(?![-\w])/i;
/** What a gas's density is compared with, at the start of a text. */
const AGAINST_AIR = /^(?:(?:vs\.?|versus|against|(?:relative|rel\.?|compared|referred|with respect) (?:to|with)) ?(?:(?:dry|atmospheric) )?(?:air|nitrogen|hydrogen|oxygen|helium|neon|argon|krypton|xenon|methane|carbon dioxide|[NHO][2₂]|CO[2₂])(?: gas)?(?![A-Za-z\d]|-free)|(?:taking )?air ?(?:[=:]|equals|as|is)? ?1(?:\.0{1,6})?(?!\d|\.\d)|air ?[)\]]|(?:times )?that of air\b(?!-free)|times (?:(?:lighter|heavier|denser) than|as (?:heavy|dense|light) as) (?:dry )?air\b(?!-free)|(?:H2|hydrogen) ?= ?1(?:\.0{1,6})?(?!\d|\.\d))/i;
/** The same with a gas's symbol, in its own capitals: "relative to Ar", not "compared with AR grade" or "Ar-saturated water". */
const AGAINST_SYMBOL = /^(?:[Vv]s\.?|[Vv]ersus|[Aa]gainst|(?:[Rr]elative|[Rr]el\.?|[Cc]ompared|[Rr]eferred|[Ww]ith respect) (?:to|with)) ?(?:He|Ne|Ar|Kr|Xe|CH[4₄])(?: gas)?(?![A-Za-z\d-])/;
const againstGas = (s: string): boolean => AGAINST_AIR.test(s) || AGAINST_SYMBOL.test(s);
/** Whether the text after "vapor density" gives something of its own, a number or words ("(air = 1): 3.2", ": approx. 1.6", ": no data"): not only what it was measured at or against. */
function saysItsOwn(rest: string): boolean {
  // (up to the next part, or the bracket that closes round it; "vapor density, air = 1: 1.6" goes on)
  const near = rest.slice(0, 80).replace(/[([][^()[\]]{0,40}[)\]]/, ' '), own = near.split(/;|,(?! ?air\b)|[)\]]|\.(?: |$)/)[0];
  const said = pastConditions(own), left = said.replace(AGAINST_AIR.test(said) ? AGAINST_AIR : AGAINST_SYMBOL, '');
  if (/[a-z\d]/i.test(pastConditions(left))) return true;
  // ("vapor density relative to nitrogen, 1.53": its number after a comma)
  // (a decimal: "relative to air, 20" and "relative to air, 1990" give none)
  return left !== said && /^, ?(?:(?:[<>~≈=]|about|approx(?:imately|\.)?|ca\.?|circa|est\.?) ?)?\d{1,2}\.\d/.test(near.slice(own.length)) && /\d\.\d/.test(pastConditions(near.slice(own.length + 1).split(/[;)\]]/)[0]));
}
/**
 * Where a gas's or vapor's density of its own starts in the text after another density (", vapor
 * density: 3.2", "(relative vapor density (air = 1): 3.2)", ", vapor (air = 1): 1.6"): another value; the text's length where none does.
 */
function gasAside(after: string): number {
  for (const m of after.matchAll(/(?:^|[,(;.]|\band\b) ?(?:(?:relative|rel\.|the|its|an?) )?(?:gas|vapou?r)(?:[ -]phase)?( density| specific gravity)?(?![-\w])/gi)) {
    const rest = after.slice(m.index + m[0].length, m.index + m[0].length + 120);
    if (m[1] ? saysItsOwn(rest) : !/^ ?[,;.)]/.test(rest) && /^[ :=<>~≈≤≥]*\d/.test(pastConditions(rest.replace(/^ ?[([] ?air ?= ?1 ?[)\]]/i, '')))) return m.index;
  }
  return after.length;
}
/** Whether a part of a text has a number that is no temperature or pressure, nor the 1 of "air = 1". */
function hasNumber(part: string): boolean {
  let s = part.replace(/\b(?:air|H2|hydrogen|water) ?(?:[=:]|equals|as|is)? ?1(?:\.0{1,6})?(?!\d|\.\d)/gi, '').replace(/\bH2\b/gi, '');
  for (let at = s.search(/\d/); at >= 0; at = s.search(/\d/)) {
    const c = CONDITION.exec(s.slice(at));
    if (!c) return true;
    s = s.slice(at + c[0].length);
  }
  return false;
}
/** Where the next value starts in the text after a density (", 1.5 (GAS)", ", density of the vapor 1.6 (air = 1)"): the first part with a number of its own; the text's length where none has. */
function nextValue(after: string): number {
  const cuts = [...after.matchAll(/[,;](?!\d{3}(?!\d))/g)].map((m) => m.index);
  return cuts.find((at, i) => hasNumber(after.slice(at + 1, cuts[i + 1] ?? after.length))) ?? after.length;
}
/** A gas's or vapor's tag further on in a density's own text: "(cold gas)", "(colorless, flammable gas)", "(relative gas density)", "(air = 1)", "/Gas/". */
const GAS_TAGGED = /\( ?(?:[a-z]+ ){0,2}(?:gas(?:eous|es)?|vapou?rs?) ?(?:[),]|at\b|@)|\((?![^()]{0,60}\b(?:liq|(?:under|in|with|by|to|into|from|an|the|releases?|evolves?|forms?) ))[a-z][a-z ,-]{0,60}[ -](?:gas|vapou?r) ?\)|, ?(?:(?:colou?rless|odou?rless|(?:non)?flammable|toxic|pale|yellow|green|brown|red|[a-z]{3,9}ish)(?:, ?|[ -])){1,4}gas ?(?=$|[,;.)])|\b(?:gas|vapou?r) (?:density|phase) ?(?=$|[,;.)\]])|\bair(?:[ (]{1,2}(?:at |@ ?)?\d[^:;=]{0,20})? ?= ?1(?:\.0{1,6})?(?!\d|\.\d)|\b(?:vs\.?|relative to|compared (?:to|with)) ?air\b(?!-free)|\/ ?(?:gas(?:eous)?|vapou?r) ?\//i;
/** What follows a density, past a range's second number, its unit in brackets, and the temperature and pressure it was measured at. */
const besideValue = (after: string): string => pastConditions(after.replace(/^ ?(?:to|-|–) ?\d{1,7}(?:\.\d{1,6})?/, '').replace(/^ /, '').replace(UNIT_IN_BRACKETS, '')).replace(/^[ /'"–—-]+/, '');
/** Whether what follows a density says straight away that it is a gas's or vapor's: "0.637, 20 C, GAS", "1.25 (20 °C) (gas)", "1.59, 20 °C, vs. air". */
function gasFollows(after: string): boolean {
  const s = besideValue(after);
  if (againstGas(s)) return true;
  const m = STATE.exec(s);
  if (!m) return false;
  const rest = s.slice(m[0].length);
  if (/^ ?[:=]? ?$|^ ?[,.;()[\]{}'"*†‡²³]|^ ?\/(?: |$|[,.;)])/.test(rest)) return true;
  // ("vapor 25 °C", "GAS 760 mm Hg": its own conditions)
  const own = pastConditions(rest);
  return againstGas(own) || own !== rest.replace(/^ /, '');
}
/** A remark with a colon after it, which is no label of its own: the "est.:" of "Gas density, est.: 1.2". */
const REMARK_LABEL = /^ ?(?:est|estimated|approx|approximate|lit|literature|calc|calculated|dry)\.? ?[:=]/i;
/** The words before a value, from its own clause: from the last comma, sentence or value on, or the one before that where only conditions stand between ("Gas density, 20 °C: 1.2"). */
function labelBefore(before: string): string {
  const parts = before.slice(-160).split(/[,;]|\.\s+(?=[A-Z])|\b(?:[Gg]as|GAS|[Vv]apou?r|VAPOU?R|[Pp]ressure)\.\s+(?=\d|$)/);
  let label = parts.pop() ?? '';
  while (parts.length && /^[ :=<>~≈≤≥]*$/.test(pastConditions(label.replace(REMARK_LABEL, ':'))) && label.trim()) label = `${parts.pop()},${label}`;
  return label;
}
/** A gas or vapor named before a value as what it is of: "Vapor density:", "Gas-phase density:", "Gas: 1.2", "RVD: 2.5"; not "vapor pressure", "gas oil" or "evaporates". */
const GAS_LABEL = /\b(?:gas(?:eous|es)?|vapou?rs?|vap\.)(?![\w]|-(?!phase)| ?(?:pressure|chromatogra|oil|evolution|constant|pycnomet|cylinder))|\bR?VD ?[:=]/i;
/** A label for either state: "Liquid/gas density", "Density, vapor or liquid". */
const BOTH_STATES = /\bliquid ?(?:\/|or|and) ?(?:gas|vapou?r)\b|\b(?:gas|vapou?r) ?(?:\/|or|and) ?liquid\b/i;
/** Air named before a value as what it is compared with: "Density relative to air:", "Relative density (Air):", "Density, air = 1:"; not "density in air" or "(air-dried)". */
const AIR_LABEL = /(?:\bto|\bthan|\bvs\.?|\bagainst|\bcompared with) ?air\b(?!-free)|[([] ?air ?[)\]:,]|\bair ?=/i;

/** What says that a density is against a gas, up to its number: "(NO2 = 1): ", "(H2, 0 °C = 1, 1 atm): "; not one of a gas against water, "liquid ammonia (water = 1): ". */
export const AGAINST_GAS = /(?:^|[^\w-])(?:(?:[cns]o|n|o|h|cl|f)[2₂]|n[2₂]o|co|no|ch[4₄]|nh[3₃]|h[2₂]s|hcl|hbr|hf|so[23₂₃]|sf[6₆]|he|ne|ar|kr|xe|air|hydrogen|nitrogen|oxygen|chlorine|helium|argon|methane|ammonia|(?:carbon|nitrogen|sulfur) (?:di|mon)oxide|nitrous oxide|sulfur (?:trioxide|hexafluoride)|hydrogen (?:sulfide|chloride|bromide|fluoride))(?:\s?\([a-z]{1,8}\)|,?\s(?:gas|vapou?r))?(?:,? ?(?:and |at |@ ?)?(?:[-−]?\d{1,4}(?:\.\d{1,3})? ?(?:° ?[cf]|k|atm|m?bars?|[hkm]?pa|torr|mm ?hg|psi)|[sn]tp)){0,2}\s?=\s?1(?:\.0+)?(?!\d)(?:,? ?(?:and |at |@ ?)?(?:[-−]?\d{1,4}(?:\.\d{1,3})? ?(?:° ?[cf]|k|atm|m?bars?|[hkm]?pa|torr|mm ?hg|psi)|[sn]tp)){0,2}\s?\)?\s?:?\s?$/i;

/**
 * Whether a density is a gas's or a vapor's, from the text before it and after it in its clause: named
 * before it ("Vapor density: 2.8", "Gas: 1.2"), or after it, straight away or past the temperature and
 * pressure it was measured at ("0.637, 20 C, GAS", "1.25 (20 °C) (vapor)", "1.59, 20 °C, vs. air", "gas
 * 20 °C"). Not from another value's words ("1.05 g/mL (vapor density 3.2, air = 1)", "0.98, 1.5 (GAS)"),
 * nor from other words that start so ("vapor pressure 6 kPa", "gas-free", "(Gas Chromatography grade)").
 * `unit`: the value has a unit of its own (g/mL, kg/m³). One reading for the Lab Calculator and the Knowledge Base.
 */
export function isGasDensity(before: string, after: string, unit = false): boolean {
  const label = labelBefore(oneSpace(before.slice(-200)));
  // (a label that says liquid or solid settles it: "Density of liquid at -34 °C: 1.56 g/mL, of gas at 0 °C: 3.2 g/L")
  // (one that names both, "Liquid/gas density", leaves it to what the value is compared with, unless it has a unit of its own)
  if (/\bliq(?:uid|uefied)?\b|\bsolid\b/i.test(label)) return !unit && BOTH_STATES.test(label) && (AIR_LABEL.test(label) || againstGas(besideValue(oneSpace(after.slice(0, 200)))));
  if (GAS_LABEL.test(label) || AIR_LABEL.test(label)) return true;
  // (against another gas, before it or in the bracket after it: "(NO2 = 1): 1.5", "1.5 (NO2 = 1)")
  if (AGAINST_GAS.test(oneSpace(before.slice(-100))) || AGAINST_GAS.test(/^\s?\((?:[^()]|\([a-z]{1,8}\)){1,60}\)/.exec(oneSpace(after.slice(0, 80)))?.[0] ?? '')) return true;
  // (what counts stands close to the number: a long text is not gone through)
  const near = oneSpace(after.slice(0, 400)).replace(REMARK_TAGS, '');
  const own = near.slice(0, Math.min(gasAside(near), nextValue(near)));
  // (a liquefied gas is a liquid)
  if (/\b(?:gas|vapou?r)[ ,(]{1,3}(?:liquefied|liquid)\b/i.test(own)) return false;
  // ("1.5, 20 °C (NO2 = 1)", "(1.5, NO2 = 1)")
  return gasFollows(own) || GAS_TAGGED.test(own) || AGAINST_GAS.test(` ${/^[\s,(]{0,6}([^\s();,]{1,10}(?: (?:gas|vapou?r|(?:di|mon|tri)?oxide|sulfide|chloride|bromide|fluoride|hexafluoride))?(?:,? ?(?:gas|vapou?r)| ?\((?:g|gas)\))?(?:,? ?(?:and |at |@ ?)?(?:[-−]?\d{1,4}(?:\.\d{1,3})? ?(?:° ?[cf]|k|atm|m?bars?|[hkm]?pa|torr|mm ?hg|psi)|[sn]tp)){0,2}\s?=\s?1(?:\.0+)?(?=\s?(?:$|[)\];,]|\.(?!\d)|at\s|@|STP\b|[([](?!\s?(?:atm|m?bars?|[hkm]?Pa|torr|mm(?: ?Hg)?|psi[ag]?)\b)))\)?)/i.exec(besideValue(near))?.[1] ?? ''}`);
}

/** Whether the number after `before` is the power of a power of ten, or its 10: the "10-3" of "1.2X10-3 g/cu cm", which is no range from 10 to 3; or the 3 of "1.2e-3". */
export const inPowerOfTen = (before: string): boolean => /\d\s{0,9}[xX×*·⋅]\s{0,9}(?:10\s{0,9}\^?\s{0,9}\(?\s{0,9}[-−–+]?\s{0,9})?$|\d[eE][-−–+]?$/.test(before.slice(-40));
/** Whether a number is followed by its power of ten: the 1.2 of "1.2X10-3", "1.2 * 10^-3" or "1.2e-3". */
export const hasPowerOfTen = (after: string): boolean => /^\s{0,9}[xX×*·⋅]\s{0,9}10(?![\d.])|^[eE][-−–+]?\d/.test(after);

/** Degrees written in the ways sources have for them ("25 deg. C", "25 degs. C", "25 ºC", "25 ℃", "25 oC", "deg. centigrade") as "deg C" or "°C", and a unit in full ("388 Kelvin") as its letter, so that no point there ends a sentence. */
export const plainDegrees = (text: string): string => text
  // (a hyphen of its own kind, as in "1000‑1200", is a hyphen)
  .replace(/[\u2010\u2011]/g, '-')
  .replace(/º|˚/g, '°').replace(/℃/g, '°C').replace(/℉/g, '°F').replace(/(\d ?)oC(?![\w])/g, '$1°C')
  .replace(/(^|[^a-z])deg(?:rees?|s)?\s?\.\s{0,9}(?=(?:C|F|K|Celsius|centigrade|Fahr(?:enheit)?|Kelvins?)(?![a-z]))/gi, '$1deg ')
  .replace(/((?:°|deg(?:rees?)?)\s?)(?:centigrade|Fahr(?=[^a-z]|$))/gi, (_m, d: string) => (/centigrade$/i.test(_m) ? `${d}C` : `${d}F`))
  .replace(/(\d ?|°\s?|deg(?:rees?)?\s?)(?:Celsius|Fahrenheit|Kelvin)(?![a-z])/gi, (m, d: string) => d + m[d.length].toUpperCase());

/** What distills with something else, or is not the compound: its temperature is no boiling point of the compound's, "steam distills at 99 °C", "the azeotrope with water distills at 85 °C". */
const DISTILLS_WITH = /(?:\b(?:steam|azeotrop\w{0,6})\b(?![^;.,]{0,60}\b(?:steam|azeotrop))[^;.,]{0,60}[\s-]|\bsolvents? )distill?s (?:at|@) ?$/i;
/** Whether the text before a temperature says that, "steam distills at "; not that it forms no azeotrope, "does not form an azeotrope with water and distills at ". */
export function distillsWith(before: string): boolean {
  const m = DISTILLS_WITH.exec(before);
  // ("no azeotrope with water distills at": nothing says what does)
  return !!m && !(/\b(?:and|but|it)\b/i.test(m[0]) && /(?:\b(?:no|not|never|without|cannot)|n['’]t)(?: (?:form|make|give)s?(?: an?| any)?(?: (?:binary|ternary|minimum|maximum|constant)(?:[- ]boiling)?)?)? $/i.test(before.slice(0, m.index).slice(-60)));
}
/** The same said after its temperature: "distills at 98 °C with steam". */
export const WITH_STEAM = /^ ?(?:\([^()]{1,30}\) ?)?(?:\(?with |as an? |in |\()(?:steam|water|azeotrop)/i;
/** Right after a temperature, what makes it how fast something was heated, no temperature of its own: "10 °C/min", "10 K min-1", "2 °C per minute"; not "S-1", a sample's name. */
export const HEATING_RATE = /^ {0,3}(?:(?:\/|per|PER) {0,3}(?:(?:[Mm]in(?:ute)?|MIN(?:UTE)?|[Ss]ec(?:ond)?|SEC(?:OND)?|[Hh](?:ou)?r|H(?:OU)?R)[Ss]?|[hsHS])(?![A-Za-z\d₀-₉]|-(?!1\b)|\.[A-Za-z])|(?:(?:[·⋅] ?|\.(?=min))?(?:[Mm]in|MIN|[sh])|[·⋅] ?[SH]) ?(?:\^? ?[-−–] ?1(?!\d)|⁻¹)|[SH] ?⁻¹)/;

/**
 * A density's text as both readers take it apart: degrees written plainly, a
 * semicolon inside brackets as a comma ("(20 °C; 1 atm)"), "gL-1" and "g.dm-3" as "g L-1" and "g dm-3", and a part that only
 * names the state joined to the value before it ("0.637, 20 °C; gas", "0.637 at 20 °C. Gas"), unless
 * the part after it is a value of the gas's own ("; vapor; 3.4"), not a temperature or pressure ("; gas; 20 °C") or the liquid's value ("; gas; 1.27 (liquid)").
 */
export const densityText = (text: string): string => strengthsJoined(plainDegrees(text))
  // (a space between thousands, "1 230 kg/m³", is taken out, wherever the number stands: both ends of a range, "1 230 to 1 250 kg/m³",
  //  or at one of them, "1 250–1270 kg/m³"; then a value of its own, "Density (20 °C) 1 230 kg/m³", "at 20 °C 1 260 kg/m³"; not after two digits, as "Density: 20 998 kg/m³" can be 20 °C and 998,
  //  and not after a word that can stand before a temperature, as the "4" of "cooled to 4 999.9 kg/m³" is one)
  .replace(/(^|[:=~≈<>≤≥(;,] ?|\) ?|\b(?:density|liquid|solid|of|is|about|ca\.?|atm) |(?:°|\bdeg(?:rees?)?\.?|\d) ?[CFK]\.? )([1-9])[ \u00a0\u2009\u202f]?(\d{3}(?:\.\d{1,4})?)( ?(?:to|and|or|[-–]) ?)([1-9])[ \u00a0\u2009\u202f]?(\d{3}(?:\.\d{1,4})?)(?= ?kg ?(?:[/·.]|per\b|m))/gi, '$1$2$3$4$5$6')
  .replace(/(^|[:=~≈<>≤≥(;,] ?|\) ?|\b(?:density|liquid|solid|of|is|about|ca\.?|atm) |(?:°|\bdeg(?:rees?)?\.?|\d) ?[CFK]\.? )([1-9])[ \u00a0\u2009\u202f](\d{3}(?:\.\d{1,4})?)(?= ?kg ?(?:[/·.]|per\b|m))/gi, '$1$2$3')
  .replace(/[⁄∕]/g, '/')
  // (a value with a dash before the temperature it was measured at, "0.98 – 20 °C"; not a range of temperatures before a value, "20.0 – 25 °C: 1.08")
  .replace(/^(\s?(?:(?:(?:relative )?density|specific gravity) ?[:=]? ?)?\d{1,2}\.\d{1,4})(?: [-–—] |[–—])(?=(?:\d{1,2} ?° ?[CF]|[23]\d\d(?:\.\d{1,2})? ?K)(?![A-Za-z])(?! ?\)? ?[:=,]? ?[~≈]? ?\d{1,2}\.\d))/i, '$1 at ')
  // (a temperature with no unit before the value, "Density at 20 1.08", "Density at 100 about 1.08")
  .replace(/^(\s?(?:(?:liquid|solid|relative) )?density) (?:at|@) ?(\d{1,3}),? ((?:about|approx[a-z]{0,8}\.?|ca\.?|circa|[~≈]) ?)?(\d{1,2}\.\d{1,4})(?= ?(?:$|[;(]|g ?(?:\/|cm)))/i, '$1 $3$4 at $2 °C')
  // ("0.98 g/cubic cm", "0.98 grams per cubic centimeter" as "0.98 g/cu cm")
  .replace(/(\d ?)(k?)g(?:m|rams?)? ?(?:\/|per) ?(?:cubic|cu\.?) ?(c?)(?:m|entimet(?:er|re)s?|met(?:er|re)s?)(?![a-z])/gi, (_m, n: string, k: string, c: string) => `${n}${k}g/cu ${c}m`)
  // ("(water (4 °C) = 1)" as "(water, 4 °C = 1)")
  .replace(/\(([^()]{0,60}?) ?\((?!g\)|steam|gas|vap)([^()]{0,40})\)( ?= ?1(?:\.0{1,3})?)\)/g, '($1, $2$3)')
  .replace(/\([^()]{0,200}\)/g, (m) => m.replaceAll(';', ','))
  .replace(/(\d ?)(k?g)[.·⋅]?(?=(?:L|[cd]?m) ?[-−⁻] ?[13¹³])/gi, '$1$2 ')
  .replace(/\bsat(?:d|urated)?\.\s?(?=vapou?rs?\b|gas\b)/gi, 'saturated ')
  .replace(/[;.]\s{0,9}(?=(\(?(?:gas(?:eous)?|vapou?r)(?:[ -]phase)?\)?\s{0,9})(?:\.?$|[;.](?!\d)))/gi, (m, state: string, at: number, all: string) => {
    const next = all.slice(at + m.length + state.length + 1, at + m.length + state.length + 200).split(';')[0];
    return (hasNumber(next) && !/\bliq/i.test(next)) || /\bair\b|g\s?\/\s?L/i.test(next.slice(0, 40)) ? m : ', ';
  });

/** Every one of them in a text. */
const STRENGTHS = /\/ ?\d+(?:\.\d+)? ?% [^°]{0,200}\//g;
/** The same in brackets with no word for a solution: "1.07 (10% aq.)", "(10 wt% in water)", "(5% w/v)"; "(98% w/w)" and "(99%)" are how pure it is. */
const PART_OF_IT = /\(\s?(?!100(?:\.0+)? ?(?:(?:wt|mass)\.? ?)?%)\d{1,3}(?:\.\d{1,3})?(?: ?[-–] ?\d{1,3}(?:\.\d{1,3})?)? ?(?:(?:wt|mass)\.? ?)?%,? ?(?:w\/w ?|by (?:weight|volume) ?)?(?:aq(?:ueous)?(?![a-z])|w\/v|wt\/vol|v\/v|in [a-z])/i;
/** The same after a value with no brackets: "1.07 for a 10% solution", "1.07 g/mL, 10% aq."; not the next value's label, "10% solution: 1.03", nor the next value's own, "0.98 g/mL (pure) and 1.23 g/mL, 70 wt% solution". */
const LOOSE_SOLUTION = /^(?:(?:(?!\band (?:[<>~≈] ?)?\d{1,2}\.\d{1,4} ?k?g ?\/)[^;:]){0,40}?[^;:\d.])?(?!100(?:\.0+)? ?(?:(?:wt|vol|mass)\.? ?)?(?:%|per ?cent))\d{1,3}(?:\.\d{1,3})? ?(?:(?:wt|vol|mass)\.? ?)?(?:%|per ?cent\b) ?(?:w\/[wv] ?|by weight ?)?(?:aq(?:ueous)?|solutions?|solns?)\b(?! ?[:=]| \w{1,12}:|[^;,:=]{0,40}?(?::|=|\bis\b) ?[<>~≈]? ?\d{1,2}\.\d{1,4} ?k?g ?\/)/i;
/** What a density is said to be for, with a word for a solution or what is dissolved after its strength: "1.23 for 70 wt% solution", "1.18 for 37% HCl" or "for 37% w/w HCl", "1 at 68 °F for 60% slurry"; not "1.84 for 98% H2SO4", nor a grade or an isomer, "for 90% technical grade", "for 80% cis". It reaches back over "at 20 °C and 1 atm", not over another density, "0.98 g/mL (pure) and 1.23 g/mL for 70%" (but see ofTwo). One that a density follows, "for 30% H2O2: 1.11 g/mL", names that one. */
const FOR_STRENGTH = /^(?:(?!\b(?:[<>~≈] ?)?\d{1,2}\.\d{1,4} ?k?g ?\/)[^;:]){0,80}?\bfor (?:an? )?(?!(?:9[5-9]|100)(?:\.\d{1,3})? ?(?:(?:wt|vol|mass)\.? ?)?(?:%|per ?cent))\d{1,3}(?:\.\d{1,3})? ?(?:(?:wt|vol|mass)\.? ?)?(?:%|per ?cent) ?(?:\(?(?:w\/[wv]|v\/v|wt\/(?:wt|vol)|by (?:weight|volume))\)?,? )?(?:aq(?:ueous)?|solutions?|solns?|slurry|suspension|emulsion|dispersion|in (?:water|H2O|H₂O)|HCl|HBr|HI|HF|HNO3|HNO₃|H2SO4|H₂SO₄|H3PO4|H₃PO₄|HClO4|HClO₄|H2O2|H₂O₂|NaOH|KOH|NH3|NH₃)(?![A-Za-z\d])(?![^;,:=]{0,40}?(?::|=|\bis\b) ?[<>~≈]? ?\d{1,2}\.\d{1,4} ?k?g ?\/)/;
/** The same with "solution of" before the strength, "1.23 for solution of 70%", or with nothing but w/w or a temperature after a strength under 90%, "1.23 for 70%", "for 70-72% w/w at 20 °C"; "0.95 for 92%" is how pure it is. */
const FOR_SOLUTION_OF = /^(?:(?!\band (?:[<>~≈] ?)?\d{1,2}\.\d{1,4} ?k?g ?\/)[^;:,]){0,60}?\bfor (?:an? )?(?:(?:aq(?:ueous)?\.? )?(?:solutions?|solns?\.?) of (?!(?:9[5-9]|100)(?:\.\d{1,3})? ?(?:(?:wt|vol|mass)\.? ?)?(?:%|per ?cent))\d|[1-8]?\d(?:\.\d{1,3})?(?: ?(?:to|[-–−]) ?[1-8]?\d(?:\.\d{1,3})?)? ?(?:(?:wt|vol|mass)\.? ?)?(?:%|per ?cent)(?: ?\(?(?:w\/[wv]|v\/v|wt\/vol|by (?:weight|volume))\)?)?(?: (?:at|@) ?\d{1,3}(?:\.\d{1,2})? ?(?:°|deg\.?)? ?[CFK])? ?\.?$)/;
/** A dissolved acid or base after a comma with its strength: "1.18 g/mL, 37% HCl", "1.18 at 20 °C, 37% w/w HCl" or, with whatever stands between, "1.18, 20/4 °C, 1 atm, 37% HCl"; not "1.84, 98% H2SO4". */
const COMMA_STRENGTH = /^(?:(?!\b(?:[<>~≈] ?)?\d{1,2}\.\d{1,4} ?k?g ?\/)[^;:]){0,80}?, ?(?!(?:9[5-9]|100)(?:\.\d{1,3})? ?(?:(?:wt|vol|mass)\.? ?)?(?:%|per ?cent))\d{1,3}(?:\.\d{1,3})? ?(?:(?:wt|vol|mass)\.? ?)?(?:%|per ?cent) ?(?:\(?(?:w\/[wv]|v\/v|wt\/(?:wt|vol)|by (?:weight|volume))\)?,? )?(?:HCl|HBr|HI|HF|HNO3|HNO₃|H2SO4|H₂SO₄|H3PO4|H₃PO₄|HClO4|HClO₄|H2O2|H₂O₂|NaOH|KOH|NH3|NH₃)(?=\.?$| ?[;,()]| (?:at|aq|solutions?|solns?|in (?:water|H2O|H₂O)|by weight|w\/[wv])\b)/;
const IN_BRACKETS = /\([^()]{0,100}\)|\[[^[\]]{0,100}\]/g;
/** Words with a salt's ending that name none: "/estimate/", "/approximate value/". */
const NO_SALT = /^(?:(?:under|over)?estimate|(?:in)?adequate|approximate|intermediate|immediate|moderate|(?:in)?accurate|separate|appropriate|alternate|ultimate|calculate|evaluate|extrapolate|interpolate|saturate|evaporate|indicate|(?:du|tri)plicate|replicate|certificate|composite|opposite|(?:in)?definite|(?:in)?finite|website|despite|inside|outside|beside|provide|guide)$/;
/**
 * Whether the remark after a value says it is another substance's: a solution's ("/Aqueous soln/"),
 * or another salt's of the compound called `name` ("/Thiabendazole hypophosphite/" in thiabendazole's
 * record; a mineral's name in brackets, "(Brookite)", is none). A hydrate's stays (the note says so).
 */
export function anotherSubstance(after: string, name = ''): boolean {
  const own = name.toLowerCase();
  if (saidInSolution(after)) return true;
  if (own) for (const [remark] of after.matchAll(SLASH_REMARK)) {
    if ((remark.toLowerCase().replace(/\([^()]*\)/g, ' ').match(/[a-z]{3,}(?:ate|ite|ide)\b/g) ?? []).some((w) => !w.endsWith('hydrate') && !NO_SALT.test(w) && !own.includes(w))) return true;
  }
  return false;
}

/** A density of a solution given at one temperature before the next, " g/mL at 20 °C and ", " at 20 °C/4 °C, " or " (20 deg C), and ": its temperature; nothing else may stand there. */
const STEP_TO_NEXT = /^ ?(?:k?g ?\/ ?(?:mL|ml|L|cm³|cm3|cc|cu\.? ?c?m|m³|m3))? ?\(?(?:at |@ ?)?(-?\d{1,3}(?:\.\d)?) ?((?:°|deg(?:rees?)?\.?)? ?[CFK])(?: ?\/ ?\d{1,2} ?(?:°|deg(?:rees?)?\.?)? ?[CF])?\)?(?:, ?(?:and )?| and )(?=(?:[<>~≈] ?)?\d{1,2}\.\d{1,4}(?!\d| ?%))/i;
/**
 * The densities of one solution at several temperatures, "1.18 g/mL at 20 °C and 1.16 g/mL at 40 °C for 37% HCl", with the strength after the last as
 * the first's too: only where each has a temperature of its own, all different, and nothing else, as one said to be the pure compound's or another
 * strength's has ("0.98 g/mL at 20 °C and 1.18 g/mL at 20 °C for 37%" is the pure compound's and a solution's).
 */
function ofTwo(after: string): string {
  // (in °C, as 20 °C and 68 °F are one temperature)
  const seen: number[] = [], fresh = (t: string, unit: string) => { const u = unit.slice(-1).toUpperCase(), c = u === 'F' ? ((Number(t) - 32) * 5) / 9 : u === 'K' ? Number(t) - 273.15 : Number(t); return !seen.some((x) => Math.abs(x - c) < 0.3) && !!seen.push(c); };
  let rest = after;
  for (let m = STEP_TO_NEXT.exec(rest); m; m = STEP_TO_NEXT.exec(rest)) { // bounded: each step takes some of the text
    if (!fresh(m[1], m[2])) return after;
    rest = rest.slice(m[0].length).replace(/^(?:[<>~≈] ?)?\d{1,2}\.\d{1,4}/, '');
  }
  const last = /^ ?(?:k?g ?\/ ?(?:mL|ml|L|cm³|cm3|cc|cu\.? ?c?m|m³|m3))? ?\(?(?:at |@ ?)?(-?\d{1,3}(?:\.\d)?) ?((?:°|deg(?:rees?)?\.?)? ?[CFK])\b/i.exec(rest);
  return seen.length && last && fresh(last[1], last[2]) ? rest : after;
}

/** The same for a density, which may only name a solution's strength: "1.07 (10% aq.)", "1.07 (1 M)". After a melting point such a remark is what it was recrystallized from, "120 °C (from 50% aq. EtOH)". */
export function anotherDensity(text: string, name = ''): boolean {
  const pure = OWN_PURE.exec(text), after = pure ? pure[0] : text;
  const both = ofTwo(after);
  return NOT_PURE.test(text) || anotherSubstance(after, name) || PART_OF_IT.test(after) || LOOSE_SOLUTION.test(after) || strengthAfter(after) || FOR_STRENGTH.test(both) || COMMA_STRENGTH.test(both) || FOR_SOLUTION_OF.test(both.trimEnd()) || (after.split(';')[0].match(IN_BRACKETS) ?? []).some(ofSolution);
}
/** A value said to be the pure compound's, up to the next value with a unit, whose remarks are its own: the " (pure)" of "0.98 g/mL (pure), 1.07 g/mL (1 M)". */
const OWN_PURE = /^(?![^;,%/]{0,40}\b(?:not|non)[- ](?:[a-z]{1,12} )?(?:pure|neat|undiluted|anhydrous)\b)[^;,%/]{0,40}\b(?:pure|neat|undiluted|anhydrous)\b[^;,%/]{0,40}(?:(?:, ?[^;,()%]{1,20}){1,3}\))?(?=, ?(?:[<>~≈] ?)?\d{1,4}(?:\.\d{1,6})? ?(?:k?g ?\/|\())/i;

/**
 * A percentage or a range of them (1 and 2), with what says what it is a fraction of, before or after the sign (3 and 4):
 * "70%", "70-72 wt%", "70 vol.-%", "70 mass percent", "70% w/w", "70% (v/v)", "70% by weight".
 */
const PERCENTAGE = /(?:^|[^\d.])(\d{1,3}(?:\.\d{1,3})?)(?: ?(?:[-–−]|to) ?(\d{1,3}(?:\.\d{1,3})?))? ?(?:(mass|weight|wt\/wt|wt\/vol|wt|volume|vol\/vol|vol|[wvm]\/[wvm])\.?[- ]?)?(?:%|per ?cent\b)(?:[ (]{0,2}(?:by )?(mass|weight|wt\/wt|wt\/vol|wt|volume|vol\/vol|vol|[wvm]\/[wvm])(?![a-z]))?/gi;
/** What makes a percentage how pure a compound is, or which isomer: "85%, technical", "80% cis". */
const PURITY_WORDS = /\bpur(?:e|ity|um|iss)|\b(?:grade|assay|min(?:imum)?|tech(?:nical)?|commercial|practical|reagent|analytical|lab(?:oratory)?|cis|trans|syn|anti|endo|exo|threo|erythro|meso|rac(?:emic|emate)?|mix(?:ed|ture)|isomers?|ee|de)\b/i;
/** What makes even 90% or more a solution's: "95% aqueous solution", "96% in ethanol". */
const SOLUTION_AFTER = /^\s?(?:[^\s;:,()]{1,20} ){0,2}(?:aq|aqueous|solutions?|solns?)\b|^\s?in (?!air\b|vacuo\b)[a-z]/i;
/** What says nothing of a percentage beside it: the value's unit, the line, the temperature and pressure it was measured at, and the label's words. */
const MEASURED_WORDS = /k?g ?\/ ?(?:cu\.? ?)?(?:c?m|mL|L|cc|dm)\^?[3³]?|[-−]?\d{1,3}(?:\.\d{1,2})? ?(?:°|deg(?:rees?)?\.?)? ?[CFK]\b|\d{1,2} ?\/ ?[D\d]{1,2}\b|\/ ?D\b|\b\d(?:\.\d+)? atm\b|\b(?:density|specific gravity|refractive index|index of refraction|at|of|is|for|an?|as|and)\b|[:=@°./]/gi;
/**
 * Whether a percentage in what is said of a density or an index is the strength of the solution it was measured on, however it is
 * written and whatever stands in the brackets or between the commas beside it: "(70% w/w, 20 °C)", "70 mass % ethanol", "10% aq.".
 * Only one that stands alone there, with what it is a fraction of or with the solution named: "water 0.03%", "stabilized with 0.75%
 * ethanol", "3% heavier than water" and "LEL 12%" are of something else. 90% or more is how pure the compound is, unless it
 * is a fraction of the volume or said to be of a solution; 100% is the compound.
 */
export function strengthIn(text: string): boolean {
  for (const m of text.matchAll(PERCENTAGE)) {
    const most = Number(m[2] ?? m[1]), of = m[3] ?? m[4] ?? '', at = m.index + (/^\d/.test(m[0]) ? 0 : 1), end = m.index + m[0].length;
    if (Number(m[1]) >= 100 || PURITY_WORDS.test(text.slice(Math.max(0, at - 24), at)) || PURITY_WORDS.test(text.slice(end, end + 28))) continue;
    const before = text.slice(Math.max(0, at - 80), at).split(/[,;()[\]]/).at(-1)!.replace(MEASURED_WORDS, ' ').trim();
    if (before && !/^(?:[wvm]\/[wvm]|wt\/(?:wt|vol)|vol\/vol|aq(?:ueous)?|solutions?|solns?)(?: (?:aq(?:ueous)?|solutions?|solns?))?$/i.test(before)) continue;
    const after = text.slice(end, end + 80).replace(/^\)/, '').split(/[,;()[\]]/)[0], solution = SOLUTION_AFTER.test(after), rest = after.replace(MEASURED_WORDS, ' ').trim();
    // (an acid or a base that is sold dissolved, "37% HCl")
    if (!solution && rest && !/^(?:HCl|HBr|HI|HF|HNO3|HNO₃|H2SO4|H₂SO₄|H3PO4|H₃PO₄|HClO4|HClO₄|H2O2|H₂O₂|NaOH|KOH|NH3|NH₃)$/.test(rest) && !(of && /^[A-Za-z][\w-]{1,20}$/.test(rest) && !/^(?:water|moisture|ash)$/i.test(rest))) continue;
    if (most < 90 || /^v|\/v/i.test(of) || solution) return true;
  }
  return false;
}
/** Where the next density starts: "0.98 g/mL and 1.23 g/mL", "0.98 (pure), 1.07", "998 kg/m³"; not "37.5 wt%" or "22.5 °C". */
const NEXT_DENSITY = /(?:^|[^\d.])(?:\d{1,2}\.\d{1,4}(?= ?(?:k?g ?[/·.]|k?g\b|$|[;,(]|at\b|@))|\d{3,4}(?:\.\d{1,4})? ?kg ?[/·.])/g;
/** The same for what follows a density, up to the next one; a strength that is the next one's label, "10%: 1.03", is that one's. */
function strengthAfter(after: string): boolean {
  const own = after.split(';')[0], next = own.slice(1).search(NEXT_DENSITY);
  if (next < 0) return strengthIn(own);
  const upTo = own.slice(0, next + 1), label = /[:=]\s?$|\bis\s?$/i.test(upTo) ? upTo.lastIndexOf(',') : -1;
  return strengthIn(label < 0 ? upTo : upTo.slice(0, label));
}
/** And for what stands before one, after the value before it: "70 mass % ethanol solution, 0.868 g/mL". */
function strengthBefore(before: string): boolean {
  const own = before.slice(before.lastIndexOf(';') + 1);
  let from = 0;
  for (const m of own.matchAll(NEXT_DENSITY)) from = m.index + m[0].length;
  return strengthIn(own.slice(from));
}

/** A part, between semicolons, that gives no value, only the strength of a solution: "70% v/v", "95% aqueous solution (20 °C)", "1 M soln". What dissolves in what, or what a solution does, is none. */
const ONLY_STRENGTH = /^[\s,([]{0,3}(?:(?:for|in|as|of) (?:an? )?)?(?:\d{1,3}(?:\.\d{1,3})?(?: ?(?:[-–−]|to) ?\d{1,3}(?:\.\d{1,3})?)? ?(?:(?:mass|weight|wt\/wt|wt\/vol|wt|volume|vol\/vol|vol|[wvm]\/[wvm])\.?[- ]?)?(?:%|per ?cent\b)|\d{1,3}(?:\.\d{1,3})? ?(?:[MN]|mol ?\/ ?L|molar)\b)([^;]{0,80})$/i;
/** A text with each such part joined to the value before it: "0.860 g/mL; 70% v/v" as "0.860 g/mL, 70% v/v". */
export function strengthsJoined(text: string): string {
  const parts = text.split(';');
  return parts.slice(1).reduce((out, part) => {
    const rest = ONLY_STRENGTH.exec(part)?.[1];
    // (nothing left in it that could be a value, once its temperature and its source's year are out)
    const own = rest?.replace(/[-−]?\d{1,3}(?:\.\d{1,2})? ?(?:°|deg(?:rees?)?\.?)? ?[CFK]\b/gi, ' ').replace(/\([^()]{0,40}\b(?:19|20)\d\d\)/g, ' ').replace(/\b(?:w\/[wv]|v\/v|m\/[mv])|[A-Z][A-Za-z()]*\d[A-Za-z\d()]*/g, ' ');
    return own !== undefined && !/\d|:|=|\b(?:is|has|have|gives?|forms?|reacts?|ph)\b/i.test(own) && !PURITY_WORDS.test(part) ? `${out},${/^\s/.test(part) ? '' : ' '}${part}` : `${out};${part}`;
  }, parts[0]);
}

/** A value said not to be the pure compound's: "1.07 g/mL (not pure)". */
const NOT_PURE = /^ ?\((?:(?:not|non)[- ](?:[a-z]{1,12} )?|im)pure\b/i;

/** What makes a percentage in the brackets of a density's label a solution's: "(10% solution, 20 °C)", "(30% aq.)", "(10% w/v)", "(50% in ethanol)"; "(100% solution)" and "(99% purity)" are the compound itself. */
const SOLUTION_WORDS = /\b(?:solutions?|solns?|aq|aqueous|w\/v|wt\/vol|v\/v|in water)\b|% ?(?:w\/w |by (?:weight|volume) )?in [a-z]/i;
/** The same said without a percentage: "(1 M solution)", "(1M aq. NaOH)", "(1.5 M)", "(1 mol/L)", "(saturated solution)", "(saturated aqueous)"; not "(Et3N)" or the company, "(3M, 1995)". */
const OF_STRENGTH = /(?:^|[^A-Za-z\d.])\d{1,3}(?:\.\d{1,6})? ?[MN](?![\w/]|, ?(?:19|20)\d\d)/;
const STRENGTH_WORDS = /\d ?(?:mol ?\/ ?l|molar|normal(?! (?:atm|press|cond|temp))|molal)(?![\w/])|\bsaturated\b[^()[\]]{0,30}\b(?:solutions?|solns?|aq|aqueous)\b/i;
/** Only that it is one: "(aq.)", "[solution]", "(aqueous solution)". */
const ONLY_SOLUTION = /^[([] ?(?:aq(?:ueous)?\.?|(?:aq(?:ueous|\.)? )?(?:solution|soln\.?)) ?[)\]]$/i;
/** Whether what stands in brackets beside a value says that it is a solution's. */
const ofSolution = (b: string): boolean => ONLY_SOLUTION.test(b) || OF_STRENGTH.test(b) || STRENGTH_WORDS.test(b) || (SOLUTION_WORDS.test(b) && [...b.matchAll(/(\d+(?:\.\d+)?) ?(?:(?:wt|mass)\.? ?)?(?:%|per ?cent\b)/gi)].some((p) => Number(p[1]) < 100));
/** The same for a density, whose label may name the solution in brackets. */
export function solutionDensity(before: string): boolean {
  if (solutionNamed(before) || strengthBefore(before.slice(-160))) return true;
  const label = before.slice(-160);
  for (const m of label.matchAll(IN_BRACKETS)) {
    if (!ofSolution(m[0])) continue;
    // (only the value's own label: another number after the bracket is another value, "(10% solution) 1.07, pure 0.98")
    const rest = label.slice(m.index + m[0].length);
    // (nor the temperature with no unit of "(10% solution) at 25: 1.08")
    if (!rest.includes(';') && !hasNumber(rest.replace(/(?:\bat|@) ?\d{1,3}(?:\.\d{1,2})?(?= ?[:=,)] ?(?:[<>~≈≤≥]|(?:about|approx(?:imately|\.)?|ca\.?|circa))? ?$)/i, '').replace(/\b\d{1,2}(?:\.\d)? ?\/ ?\d{1,2}(?:\.\d)?(?![\d.])/g, ''))) return true;
  }
  return false;
}
/** Whether the parts after a density's, between semicolons, are the word gas or vapor and at most the source, which says what the density is of: "1.25; gas; (NTP, 1992)"; not "0.637; vapor; about 3.4" or "0.79; vapor; (air = 1) 2.4", the vapor's own. */
export const gasAlone = (part: string | undefined, next: string | undefined): boolean => /^\s*(?:gas|vapou?r)\s*$/i.test(part ?? '') && /^\s*(?:\(|$)/.test(next ?? '')
  // (only a vapor's own number after the bracket: "(air = 1)" alone says that the number before is against air, and so does one with a temperature, a pressure or a year after it)
  && !(/vap/i.test(part ?? '') && /^\s*\( ?air ?= ?1(?:\.0{1,3})? ?\) ?:? ?(?!(?:1[89]|20)\d\d\b)\d+(?:\.\d+)?(?!\d|\.\d| ?(?:[-–−] ?\d+(?:\.\d+)? ?)?(?:°|º|deg|[CFK]\b|atm|mm|torr|[hkm]?Pa|m?bar|psi|in\.? ?Hg))/i.test(next ?? ''));
/** Whether a part of a density's text gives a gas's in kg/m³, g/dm³ or their powers: "1.25 kg/m³", "1.25 g/dm³", "1.25 g L-1", under 50; not "1050 g/dm³" or a solubility. The number after it is then against air. */
export function gasInUnit(part: string): boolean {
  const m = /^[^\d]{0,40}(\d+(?:\.\d+)?)\s?(?:kg ?(?:\/ ?(?:cu\.? ?m|m\^?[3³])|[·.]? ?m ?\^?[-−⁻][3³])|g ?(?:\/ ?dm\^?[3³]|[·.]? ?(?:dm ?\^?[-−⁻][3³]|l ?\^?[-−⁻][1¹])))/i.exec(part.slice(0, 200));
  return !!m && Number(m[1]) < 50 && !/solub|dissol|miscib|water/i.test(part);
}
/** An amount a number is given for, straight after it: the "/100 mL" of "1.02/100 mL", "per 100 g", "in 100 c.c.": no density. */
export const PER_AMOUNT = /^ ?(?:\/|per\b|in\b) ?\d+ ?(?:[mcd]?l|cc|c\. ?c|cu|cubic|[cd]?m[3³]?|[km]?g|gms?|grams?|lbs?)(?![a-z])/i;

/**
 * A source's text without the parts, between its semicolons, that give a solution's value: "Anhydrous: 35 °C;
 * 88% solution: 42 °C" keeps the first, and "40 °C /Ammonium sulfide solution/" nothing.
 */
export const withoutSolutions = (text: string): string => text.split(';').filter((part) => !ofASolution(part)).join(';');

/**
 * A vapor pressure's text up to its first part, between semicolons, that is a solution's or another salt's ("5 mm Hg
 * at 25 °C; 3 mm Hg /30% aqueous solution/" keeps the first). Those after it are left out too: a source that starts
 * with a solution mostly goes on with it ("Vapor pressure of saturated solution: 0.901 kPa at 10 °C; 1.319 kPa at 15 °C").
 */
export function ownPressure(text: string, name = ''): string {
  // (a semicolon inside a remark or brackets ends no part: "5 mm Hg /30% solution; technical grade/")
  const inside = (m: string) => m.replaceAll(';', ',');
  const whole = text.replace(STRENGTHS, inside).replace(SLASH_REMARK, inside).replace(/\([^()]{0,200}\)/g, inside).split(';');
  let end = whole.findIndex((part) => solutionNamed(part) || anotherSubstance(part, name));
  if (end < 0) return text;
  // (a part that is only a remark is about the value before it: "23 mm Hg at 20 °C; /30% aqueous solution/")
  if (end > 0 && !readVaporPressure(whole[end], true)) end--;
  return whole.slice(0, end).join(';');
}

/** A commercial product named as what a flash point is of: "COMMERCIAL GRADE IS", "Commercial product may contain", "COMMERCIAL FORMULATIONS OF". */
const COMMERCIAL = /\b(?:commercial|technical) (?:grades?|products?|materials?|formulations?)\b/i;
/**
 * A pesticide or disinfectant as it is sold, mostly dissolved in a flammable solvent, wherever its clause names it:
 * by its use ("/Select Max Herbicide/", "DOW GENERAL WEED KILLER"), by its kind ("emulsifiable concentrates",
 * "4E", "5EC", "200-E", "Tordon 101 mixture"), or by a trade name PubChem's flash points use.
 */
const PRODUCT = /\b(?:herbicides?|insecticides?|miticides?|acaricides?|fungicides?|weed killers?|growth regulator|emulsifiable|\d{1,3}(?:\.\d)?[- ]?EC?(?![\w.+-])|tordon|abate|prowl|isobac|mitc-fume|dursban)\b/i;
/** An ignition temperature written where a flash point should be: "Ignition temperature >300 °C", "Ignites in air at about 752 °F", "Autoignition: 867 °F"; or an explosion's: "explodes in air at 187C". */
const IGNITION = /(?:\b|auto|self)[- ]?ignit(?:es|ion)\b|\bexplodes\b/i;
/**
 * A mixture's flash point: a remark that gives the compound's share of it, "(60% MEKP)", "/Chlorinated camphene 60%/"
 * (20 to 89%: a grade of 95% is the compound, and a few percent is of something else), or "Combustible solution)". Not a
 * purity, or a share of water, moisture or what is lost.
 */
const SHARE = /[(/] ?(?!anhydrous|purity|loss|lel\b|uel\b|relative|humidity|moisture|water|less than|at least)(?:[a-z][a-z ]{0,40} )?[2-8]\d ?%(?: (?!purity|pure|anhydrous ?[)/]|loss|relative|humidity|moisture|max|water ?[)/])[a-z][a-z ]{0,40})?[)/]|\bcombustible solution\)/i;
/** A reading said to be a mixture's: "for a 80% 2,4:20% 2,6 TDI mixture", "for the 80/20 mixture". */
const MIXTURE = /\bfor (?:an?|the) [2-8]\d ?(?:%|[:/] ?\d\d) (?:[^;()°.]|\.\d){0,40}\bmixture\b/i;
/** A part of a flash point's text without the reading that is a mixture's (MIXTURE): what comes before it, or nothing. */
function withoutMixture(part: string): string {
  const at = MIXTURE.exec(part)?.index;
  if (at === undefined) return part;
  const before = part.slice(0, at), last = [...before.matchAll(/\d ?° ?[CF]\b/g)].pop()?.index ?? -1;
  // (from the last comma, period or "and" with a reading after it: "127 °C (closed cup), 132 °C (open cup) for the 80:20 mixture")
  const from = [...before.slice(0, Math.max(0, last)).matchAll(/[,.] | and /g)].pop()?.index ?? 0;
  // (and a reading after it that is said to be the pure compound's stays: "132 °C (open cup) for the 80:20 mixture, 127 °C (closed cup) for the pure compound")
  // (never from its decimal point: 127.5 °C is no 5 °C)
  const pure = /\bmixture\b(?:,|[^,.]{0,40}(?:[,.](?!\d)| and)) ?((?:[a-z]+ ){0,2}[<>~]? ?[-−–]?\d{1,4}(?:\.\d{1,2})? ?° ?[CF]\b(?: ?\([-−–]?\d{1,4}(?:\.\d{1,2})? ?° ?[CF]\))?(?: ?\((?![^()]*(?:mix|solution|%|pure|neat|undiluted))[^()]{1,40}\)| (?:open|closed)[- ]cup)? ?(?:\((?:pure|neat|undiluted)\)|(?:for|of) (?:the )?(?:pure|neat|undiluted) (?:compound|substance|material|product|liquid|chemical|solvent|isomer)\b))/i.exec(part.slice(at));
  // (its minus may be typed as an en dash)
  return [part.slice(0, from), pure?.[1].replace(/^((?:[a-z]+ ){0,2}[<>~]? ?)–/i, '$1-') ?? ''].filter(Boolean).join(', ');
}
/** One reading in two units, the second in brackets or after a slash: "174 °F/ 345 °C", "106-109 °F /(41.11-42.78 °C)/". */
const TWO_UNITS = /(?:^|[^\d.,])([-−]?\d{1,5}(?:\.\d{1,4})?) ?(?:°|deg\.?)? ?([CF]) ?(?:[(/=] ?[(/]?|,) ?(?:(?:[<>~]|below|above|over|about) ?)?([-−]?\d{1,5}(?:\.\d{1,4})?)(?: ?(?:to|[-–−]) ?([-−]?\d{1,5}(?:\.\d{1,4})?))? ?(?:°|deg\.?)? ?([CF])\b/gi;
/** Whether a part gives one reading as two that are over 5 °C apart, so one of them is a misprint and nothing says which. */
function unitsDisagree(part: string): boolean {
  for (const [, a, u, b, c, v] of part.matchAll(TWO_UNITS)) {
    const [from, to] = [u.toUpperCase(), v.toUpperCase()];
    if (from !== to && [b, c].every((x) => x === undefined || Math.abs(toCelsius(a, from) - toCelsius(x, to)) > 5)) return true;
  }
  return false;
}
/**
 * A flash point's text without the parts that are not the compound's own: a solution's (withoutSolutions), a
 * commercial product's ("66 °C (OPEN CUP); COMMERCIAL GRADE IS 8 °C", "82 °F (CLOSED CUP) /DURSBAN 4E/"), an ignition temperature, its impurities', and a
 * mixture's (SHARE, MIXTURE), and a reading whose °F and °C disagree. A product's name goes with the flash point after its comma ("Commercial
 * grade, flash point 8 °C"), while "may contain impurities" after a comma is only a remark. A °F written after the bracketed °C is put with its number ("76 (24 °C) °F"). A zero written for the O of an open cup is no temperature ("252 °F 0C"),
 * where the reading before it isn't 0 °C itself ("32 °F 0C").
 */
export const ownFlash = (text: string): string => withoutSolutions(oneSpace(text)
  // (a minus typed as an en dash, "–18 °C (closed cup)", not a range's, "20–30 °C")
  .replace(/(^|[;,.:([] ?)–(?= ?\d)/g, '$1-')
  // (nor one after a word, a bracket or a sign, "Flash point –18 °C", "(closed cup) –18 °C", "<–18 °C", "= –18 °C": after a temperature it is a range's)
  .replace(/(\d ?(?:°|deg(?:rees?|\.)?)? ?[CF]?\)? |[a-z)] |[<>≤≥~≈=] ?)–(?=\d)/gi, (all, before: string) => (/^\d/.test(before) ? all : `${before}-`))
  .replace(/(^|[^\d.])(\d{1,4}(?:\.\d)?) (\((?:[-−]?\d{1,4}(?:\.\d)?) ?° ?C\)) ?° ?F\b/g, '$1$2 °F $3')
  .replace(/(\d(?:\.\d)?) ?° ?([CF]) 0C\b/g, (all, n: string, u: string, at: number, t: string) => {
    const whole = /[-−]?\d{1,5}(?:\.\d{1,4})?$/.exec(t.slice(Math.max(0, at - 10), at + n.length))?.[0] ?? n;
    return Math.abs(toCelsius(whole, u)) <= 1 ? all : `${all.slice(0, -2)}OC`;
  }))
  .replace(/(\b(?:commercial|technical) (?:grades?|products?|materials?|formulations?)), ?(?=flash ?point\b)/gi, '$1 ')
  // (with the impurities' own flash point, when it says one: its reading too where a comma or "e.g." comes between)
  .replace(/[,.] ?may contain [a-z ]{0,40}\bimpurities\b(?: (?:(?:with|having) (?:an? )?(?:lower )?flash ?points?\b|whose flash ?points? (?:is|are)\b)(?:(?:e\.g\.|i\.e\.|(?!flash ?point|\bpure\b)(?:[^;.]|\.(?! ?[a-z]))){0,80}?\d ?° ?[CF]\b(?:[^;,.]|\.\d){0,40}|(?:[^;,.]|\.\d){0,80})(?=[;,.]|$))?/gi, '')
  .replace(/( ?° ?[CF]\)?) and (?=flash ?point\b)/gi, '$1; ')
  .split(/;|[,.] ?(?=(?:(?:pure|commercial|technical|flash ?point)\b|(?:auto|self)?[- ]?ignit(?:es|ion)\b))/i)
  .map(withoutMixture)
  .filter((part) => ![COMMERCIAL, IGNITION].some((re) => re.test(part.split(/\d/)[0])) && !PRODUCT.test(part) && !SHARE.test(part) && !/\bimpurities\b/i.test(part) && !unitsDisagree(part)).join(';');

/** A salt of a metal that forms ions only: solid at room temperature, with no vapor and no boiling point near water's. */
const METAL_SALT = /\[(?:Li|Na|K|Rb|Cs|Mg|Ca|Sr|Ba|Al)\+/;
/** Whether a vapor pressure (mm Hg) can't be the compound's own: over 1 mm Hg for a salt of sodium, potassium or the like is its solution's or hydrate's water (sodium silicate's 18). */
export const waterVapor = (mmHg: number, smiles: string | null | undefined): boolean => mmHg > 1 && METAL_SALT.test(smiles ?? '');
/** Whether a boiling point (°C) can't be the compound's own: one from 90 to 130 °C for such a salt is its solution's (aluminum sulfate's 101), unless the source says it decomposes or sublimes there. */
export const waterBoils = (c: number, text: string, smiles: string | null | undefined): boolean => c >= 90 && c <= 130 && METAL_SALT.test(smiles ?? '') && !says(undated(plainDegrees(text)), /\bdec(?![a-z])|decomp|sublim/gi);
