// Where a compound's own procedure text says its number or its yield: Import SI makes only these follow the compound.
// The same digits elsewhere are an amount, a time, a locant or a reference ("1.0 mmol", "2-methylbiphenyl"). A place
// without a clear role stays as printed: that is always right, until the compound is renumbered.

/** "to give", "gave", "afforded", "yielding": what stands after it is the product. */
const GIVES = /\b(?:g(?:ive[sn]?|ave|iving)|(?:afford|yield|furnish|deliver|obtain)(?:s|ed|ing)?|provid(?:e[sd]?|ing)|produc(?:e[sd]?|ing)|isolated)\b/gi;
/** What stands after the last such word of `text`; null without one. */
function afterGives(text: string): string | null {
  const last = [...text.matchAll(GIVES)].pop();
  return last ? text.slice(last.index + last[0].length) : null;
}
const UNIT = /^\s?(?:°|%|[×x]\s?\d|(?:[mµμnk]?(?:mol|g|L|M)|[mµμnck]?m|[mk]?[VWJ]|[kM]?Hz|hr?s?|hours?|min(?:utes?|s)?|s|d|days?|K|N|Å|eq(?:uiv(?:alents?)?)?|ppm|[mk]?bar|atm|psi|wt|vol|drops?|portions?|times|steps?|parts?)(?![\p{L}\p{N}]))/u;
/** Words whose number is their own: "Scheme 1", "Step 2", "General Procedure 2". */
const OTHER_NUMBER = /\b(?:schemes?|fig(?:ure)?s?\.?|tables?|charts?|steps?|methods?|entr(?:y|ies)|notes?|ref(?:erence)?s?\.?|procedures?|gp|sections?|pages?|parts?|eq(?:uation)?s?\.?|routes?|conditions?|fractions?|layers?|flasks?|vials?|solutions?|batch(?:es)?|crops?|mixtures?|ph)\s*\(?$/i;
const STEREO_BEFORE = /(?:^|[\s(])(?:rac|rel|ent|epi|meso|cis|trans|syn|anti|endo|exo|dl|\(±\)|\([^()\s]{1,12}\))-$/i;
/** "2a", "Int-4b": written as nothing but an ID, unless the letter is a unit ("2h", "5g"). */
const WRITTEN_AS_ID = /^(?:\d+(?![dghms]$)[a-z]{1,2}[′'″‴]*|[A-Za-z]{2,}-?\d+[A-Za-z]{0,3}[′'″‴]*)$/;
/** After "gave": "1", "the title compound 1", "amide 1", "45 mg of 1", ", after chromatography, 1"; and "compound 1", "the synthesis of 1". */
const GIVEN = /^(?:,[^,.;]{0,80},)?\s(?:\d[\d.,]*\s?[mk]?g\s(?:\([^()]{0,60}\)\s)?of\s)?(?:(?!(?:after|for|in|within|with|at|over|from|by|on|of|and|to|than|about|as)\s)\p{L}[\p{L}-]*\s){0,4}\(?$/iu;
const NAMED_SO = /\b(?:compound|product|synthesis\sof|preparation\sof)\s\(?$/i;
const AFTER_PRODUCT = /^\)?\s*(?:$|[,;(]|[.:](?!\d)|(?:as|in|and|from|by|was|were|with|without|after|which|that|over|upon|via|using|together|along|directly|exclusively|quantitatively|for|on|at)\b)/;
/** "…, 1 was obtained", "amide 1 was isolated". */
const SUBJECT = /(?:^|[,;.:]\s|\band\s)$/, MADE = /^\)?\s(?:was|were)\s(?:(?:then|thus|also|finally)\s)?(?:obtained|isolated|prepared|synthesi[sz]ed|formed|produced|afforded|furnished|made|purified)\b/;
/** The amount between a compound and its verb: "4 (52 mg, 65%) was isolated". */
const AMOUNT = /^\s\((?=[^()]{0,100}(?:%|[mµμ]?g\b))[^()]{1,100}\)(?=\s(?:was|were)\b)/;
/** "to give 4-methylbiphenyl (1)"; "4-Methylbiphenyl (1) was prepared". */
const NAMED = /^[^.;]*[\p{L}\p{N})\]]\s?\($/u;
const IS_MADE = /^\)?\s+(?:was|were)\b/;

/** Whether the compound's number at `at` in `markup` stands there for the compound itself. */
export function isOwnNumber(markup: string, at: number, cid: string): boolean {
  // (as much as a sentence's part has: each number of a long text is looked at once)
  const from = Math.max(0, at - 400), before = markup.slice(from, at), after = markup.slice(at + cid.length, at + cid.length + 80);
  if (/[\^_]\{[^{}]*$/.test(before)) return false;
  const b = before.replace(/\*+/g, ''), a = after.replace(/\*+/g, '').replace(AMOUNT, '');
  // ("a 1 : 1 mixture")
  if (/^\s:\s?\d/.test(a) || /\d\s:\s$/.test(b)) return false;
  // ("*syn*-**2a**": bold by itself after a word and a hyphen)
  if (/\p{L}\)?\*{0,2}-\*\*$/u.test(before) && /^\*\*/.test(after)) return true;
  if (/[\p{L}\p{N}.\-‐‑–−/:_'′,[]$/u.test(b) && !STEREO_BEFORE.test(b)) return false;
  if (/^(?:[\p{L}\p{N}′'\]]|[.,:/\-‐‑–−][\p{L}\p{N}])/u.test(a) || UNIT.test(a) || OTHER_NUMBER.test(b)) return false;
  if (/\*\*\(?$/.test(before) && /^\)?\*\*/.test(after)) return true;
  if (WRITTEN_AS_ID.test(cid)) return true;
  // ("Steps 1 and 2 were performed"; but "According to General Procedure 1, 2 was obtained")
  if (/\d[a-z]?(?:,|,?\s(?:and|or|to))\s$/.test(b)) return /\d[a-z]?,\s$/.test(b) && /^\s+was\s/.test(a) && MADE.test(a);
  // (what stands before the number's own "rac-" or "(S)-")
  const lead = b.replace(STEREO_BEFORE, (m) => /^[\s(]?/.exec(m)![0]), given = afterGives(lead);
  if ((NAMED_SO.test(lead) || (given !== null && GIVEN.test(given))) && AFTER_PRODUCT.test(a)) return true;
  if (b.endsWith('(') && a.startsWith(')')) return (given !== null && NAMED.test(given)) || (!from && NAMED.test(b) && IS_MADE.test(a));
  return (SUBJECT.test(lead) && IS_MADE.test(a)) || (/\p{L}\s$/u.test(lead) && MADE.test(a));
}

/** Whether the percentage that ends before `after` is said as the yield: "88% yield", "gave **2a** (20 mg, 88%)"; not "88% ee", "88% conv." or "88% EtOAc". */
export const isOwnYield = (before: string, after: string): boolean => /^\s?(?:\p{L}+\s)?yield/u.test(after) || (/^\s?(?:$|[(),;]|\.(?!\d)|(?:as|over|after|following|upon)\b)/.test(after) && (afterGives(before) !== null || /\byield\b[^.;]{0,15}$/i.test(before)));
