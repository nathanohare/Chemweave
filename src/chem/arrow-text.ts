// Text above and below a reaction arrow (reagents and conditions, and the Results line of yield,
// ee or dr under the text below): which captions are there now, where a new line goes, setting it
// from plain text, and fitting the arrow to it. The dashed text guides on the drawing and the
// fields in the side panel both work through these; the gaps, size, alignment and fitting come
// from the drawing style and the scheme settings (Chemistry > Reactions and Schemes > Scheme
// Settings), and an arrow can have its own alignment (Arrow.textLook).

import { elementNumber, isMetal } from './elements';
import { digitsCountAtoms } from './labels';
import { chargeDigitAt } from './typed-charge';
import { notAfter } from '../regex-behind';
import type { Arrow, ArrowTextSide, Caption, Doc, Justify, TextRun } from '../model';
import type { Rect, Vec } from '../geom';
import { add, mul, turnedCorners } from '../geom';
import { boxOf, isElbow, shapeMid, shapeTurn } from '../objects';
import type { Measure } from '../editor/arrange';
import { plainText } from '../richtext';
import * as rt from '../richtext';
import { formulaDigits, formulaMatches } from '../text/chemtext';
import { dimerUnit } from '../text/charge-digits';
import { atomsOf, arrowFrame, inFrame, isReactionArrow, isStepArrow, itemFinder, rolesOf, schemeItems, STACK_BONDS, type Frame, type Item } from './reaction';
import { allStepBoxes, boxMover, maybeBoxed, moveShapesRound, moveTextBeside, shapesRound, textBeside } from './scheme-shapes';
import { isNumberedList, STEP_MARK } from './step-list';
import { moveItem, structureMover } from './move-structure';

export { isNumberedList };
import { alignFor, alignOn, fittedLength, justifyFor, lineStart, numbersOf, prefsOf, schemePrefs, resultsFloor, spacing, textGapOn } from './scheme-layout';

export type ArrowSide = ArrowTextSide;
export const ARROW_SIDES: ArrowSide[] = ['above', 'below', 'results'];
type Align = 'left' | 'center' | 'right';

/**
 * The captions above and below an arrow, nearest the arrow first (`items`: the drawing's scheme
 * items, when already made). The Results line is text below the arrow marked as such: in a
 * reaction step (and in ChemDraw) it is text below the arrow like the rest.
 */
export function arrowTexts(doc: Doc, m: Measure, r: Arrow, items = schemeItems(doc, m)): Record<ArrowSide, Caption[]> {
  const roles = rolesOf(r, items, doc.style.bondLength, doc);
  const f = arrowFrame(r);
  const pick = (refs: string[], sign: 1 | -1) => refs
    .filter((ref) => ref[0] === 'c')
    .map((ref) => doc.captions.get(Number(ref.slice(1))))
    .filter((c): c is Caption => !!c)
    .sort((a, b) => near(f, m.captionBox(a), sign) - near(f, m.captionBox(b), sign));
  const under = pick(roles.below, -1);
  return { above: pick(roles.above, 1), below: under.filter((c) => !c.results), results: under.filter((c) => c.results) };
}

/** Text with each numbered step on a line of its own ("1. n-BuLi; 2. PhCHO" → two lines). */
export function splitStepsText(text: string): string {
  let out = '', from = 0;
  for (const [a, b] of stepCuts(text)) { out += text.slice(from, a) + '\n'; from = b; }
  return out + text.slice(from);
}

/**
 * Where the separators between numbered steps are in `text` ("; " before "2. "), with the spaces
 * round them: [start, end) of each. The pattern starts at the separator and the spaces before it
 * are taken in a loop, as one starting with `\s*` would retry from each space of a long run.
 */
function stepCuts(text: string): [number, number][] {
  const re = new RegExp(`[;,]\\s*(?=${STEP_MARK}\\s)`, 'gi');
  const cuts: [number, number][] = [];
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    let a = m.index;
    // bounded: a goes down by one to last
    while (a > last && /\s/.test(text[a - 1])) a--;
    cuts.push([a, m.index + m[0].length]);
    last = m.index + m[0].length;
  }
  return cuts;
}

/** Caption runs with each numbered step on a line of its own, keeping their formatting; null when nothing would change. */
export function splitStepRuns(runs: TextRun[]): TextRun[] | null {
  const text = plainText(runs);
  if (!isNumberedList(text)) return null;
  const cuts = stepCuts(text);
  if (!cuts.length) return null;
  let out = runs;
  for (const [a, b] of cuts.reverse()) out = rt.replaceRange(out, a, b, [{ ...rt.styleOf(rt.sliceRuns(out, a, a + 1)[0] ?? { text: '' }), text: '\n' }]);
  return rt.normalizeRuns(out);
}

/**
 * How the text on one side of an arrow lines up: as set for this arrow, else on the left when it
 * is a numbered list of steps (and the settings say so), else as the drawing style says.
 */
export const sideAlign = (doc: Doc, r: Arrow, side: ArrowSide, texts?: Caption[]): Align => alignFor(r, side, texts, prefsOf(doc));

/**
 * The lines-up a side's captions are given when the text is lined up: the arrow's own choice or
 * a numbered list's left; otherwise left as they are (text lined up by hand keeps its alignment).
 */
const setJustify = (doc: Doc, r: Arrow, side: ArrowSide, texts: Caption[]): Align | undefined => justifyFor(r, side, texts, prefsOf(doc));

/** How far a box's edge nearest the arrow is from it, on one side. */
const near = (f: Frame, b: Rect, sign: 1 | -1) => { const q = inFrame(f, b); return sign > 0 ? q.s1 : -q.s2; };

/** The arrowhead's length (the text stops short of it). */
const headOf = (r: Arrow) => (r.headStyle !== 'none' || r.tailStyle !== 'none' ? r.headLength : 0);

/**
 * Where the Results line starts out from an arrow: past the text below it, and never nearer the
 * arrow than the least Results distance (one line of text, unless set), so a yield with no
 * conditions under the arrow still sits clear of it.
 */
function resultsGapOf(doc: Doc, m: Measure, r: Arrow, below: Caption[]): number {
  const f = arrowFrame(r);
  const p = prefsOf(doc);
  const sp = spacing(doc.style.bondLength, p);
  let gap = Math.max(textGapOn(sp, 'below'), resultsFloor(doc, p));
  for (const c of below) gap = Math.max(gap, -inFrame(f, m.captionBox(c)).s1 + sp.results);
  return gap;
}

/** Where the next line of text goes on one side: its near edge `gap` out from the arrow and what is there. */
export function sideSlot(doc: Doc, m: Measure, r: Arrow, side: ArrowSide, have?: Caption[]): { mid: Vec; out: Vec; gap: number } {
  const f = arrowFrame(r);
  const sign = side === 'above' ? 1 : -1;
  const sp = spacing(doc.style.bondLength, prefsOf(doc));
  const t = have ? null : arrowTexts(doc, m, r);
  have ??= t![side];
  let gap = side === 'results' ? resultsGapOf(doc, m, r, t ? t.below : arrowTexts(doc, m, r).below) : textGapOn(sp, side);
  for (const c of have) {
    const q = inFrame(f, m.captionBox(c));
    gap = Math.max(gap, (sign > 0 ? q.s2 : -q.s1) + sp.stack);
  }
  return { mid: add(f.tail, mul(f.u, (f.length - headOf(r)) / 2)), out: mul(f.n, sign), gap };
}

/**
 * The text guide on one side of an arrow (drawing coordinates): where a click starts the text.
 * The Results guide sits under the text below the arrow (`m` places it).
 */
export function helperBox(doc: Doc, r: Arrow, side: ArrowSide, m?: Measure, items?: Item[]): Rect {
  const f = arrowFrame(r);
  const bond = doc.style.bondLength;
  const shaft = Math.max(1, f.length - headOf(r));
  const w = Math.min(shaft * 0.9, 2.6 * bond), h = textSize(doc, side) * 1.5;
  const sign = side === 'above' ? 1 : -1;
  const gap = side === 'results' && m ? resultsGapOf(doc, m, r, arrowTexts(doc, m, r, items).below) : textGapOn(spacing(bond, prefsOf(doc)), side === 'above' ? 'above' : 'below');
  const c = add(add(f.tail, mul(f.u, shaft / 2)), mul(f.n, sign * (gap + h / 2)));
  return { x1: c.x - w / 2, y1: c.y - h / 2, x2: c.x + w / 2, y2: c.y + h / 2 };
}

/**
 * A plain reaction arrow, as the Reaction arrow tool draws it: one solid shaft, a full solid head
 * at one end only, nothing struck through, and (given its drawing) not part of a chart drawn in a
 * frame (an energy diagram's axis). Only these show text guides unless asked.
 */
export function plainReactionArrow(r: Arrow, doc?: Doc): boolean {
  return (doc ? isStepArrow(doc, r) : isReactionArrow(r)) && !r.equilibrium && !r.shaftSpacing && !r.noGo && !r.dipole && r.headType === 'solid'
    && (r.line === 'solid' || r.line === 'bold') && ((r.headStyle === 'full') !== (r.tailStyle === 'full')) && (r.headStyle === 'none' || r.tailStyle === 'none');
}

/** An arrow that can show text guides at all: straight, on its own (not a connector or a cycle's reagent arrow). */
export function canShowGuides(r: Arrow): boolean {
  return !r.sweep && !r.bez?.length && !r.from && !r.to && !isElbow(r) && r.reagentFor === undefined;
}

/** Does this arrow show its text guides? As set for it, else only a plain reaction arrow. */
export const guidesOn = (r: Arrow, doc?: Doc): boolean => canShowGuides(r) && (r.textLook?.guides ?? plainReactionArrow(r, doc));

/** Arrows that get text guides: those showing them, lying close to level. */
export function takesHelpers(r: Arrow, doc?: Doc): boolean {
  if (!guidesOn(r, doc)) return false;
  const f = arrowFrame(r);
  return f.length > 1 && Math.abs(f.u.y) < 0.26;
}

/**
 * The size new text beside arrows takes: the drawing style's (Drawing Style > Text above and below
 * arrows, and Results under arrows), else the captions'.
 */
export const textSize = (doc: Pick<Doc, 'style'>, side: ArrowSide = 'above'): number => {
  const ratioSize = doc.style.arrowTextSizeRatio !== undefined
    ? Math.min(72, Math.max(4, Math.round(doc.style.labelSize * doc.style.arrowTextSizeRatio * 10) / 10))
    : undefined;
  const base = ratioSize ?? doc.style.arrowTextSize ?? schemePrefs.textSize ?? doc.style.captionSize;
  return side === 'results' ? doc.style.resultsTextSize ?? base : base;
};

/** Its font, where not the captions'. */
export const textFont = (doc: Pick<Doc, 'style'>, side: ArrowSide = 'above'): string | undefined =>
  (side === 'results' ? doc.style.resultsTextFont : undefined) ?? doc.style.arrowTextFont;

/** How new text's lines line up, on one side of an arrow (`r`: that arrow's own choice first). */
export const textJustify = (doc: Doc, side: ArrowSide = 'above', r?: Arrow): Justify => r?.textLook?.align?.[side] ?? alignOn(prefsOf(doc), side);

/** The look of new text: the settings' size and font when they differ from the drawing's captions'. */
export function newTextLook(doc: Doc, side: ArrowSide = 'above'): Partial<TextRun> {
  const size = textSize(doc, side), font = textFont(doc, side);
  return {
    ...(size !== doc.style.captionSize ? { size } : {}),
    ...(font && font !== doc.style.captionFont ? { font } : {}),
  };
}

/** Which characters of a text are lowered (formulas' digits) and raised (the charge after a complex ion's bracket, the 2− of [SO4]2-, or typed after a count, SO42-). */
function scriptsOf(text: string): { sub: Set<number>; sup: Set<number> } {
  const sub = new Set(formulaDigits(text)), sup = new Set<number>();
  for (const m of formulaMatches(text)) {
    // (an ion's typed straight after its count, CrO42−, by the rule labels are read with)
    const sign = /[−–]/.test(text[m.end] ?? '') ? '-' : text[m.end];
    if (!m.text.includes('[') && (sign === '+' || sign === '-') && !/^(?:[A-Za-z0-9[]|\((?!(?:aq|s|l|g)\)))/.test(text.slice(m.end + 1, m.end + 6)) && chargeDigitAt(m.text + sign) !== undefined) {
      sub.delete(m.end - 1);
      sup.add(m.end - 1).add(m.end);
      continue;
    }
    const n = /\]\d{1,2}$/.exec(m.text)?.[0].length;
    if (!n || !/^[+\-−](?![A-Za-z0-9[(])/.test(text.slice(m.end, m.end + 2))) continue;
    // (a dash after a metal dimer, [Rh(cod)Cl]2- (R)-BINAP, is no charge)
    if (text[m.end] !== '+' && !m.text.endsWith(']1') && dimerUnit(m.text.slice(m.text.lastIndexOf('[')))) continue;
    for (let i = m.end - n + 1; i < m.end; i++) { sub.delete(i); sup.add(i); }
    sup.add(m.end);
  }
  // (an ion of one element with one digit: a metal's or a chalcogen's charge, Fe3+ and S2-, or the count of an azide, N3-)
  for (const m of text.matchAll(LONE_ION)) {
    const [, n, el, digit, sign] = m, plus = sign === '+', at = m.index! + n.length + el.length, z = elementNumber(el) ?? 0;
    // (a place on a ring in a list, S2- and S4-linked, is no charge)
    if (!plus && leadsList(text.slice(at + 2, at + 200))) continue;
    // (H2- in arrow text is H2 and a hyphen or a dash)
    if (/^[HDT]$/.test(el)) continue;
    if (digitsCountAtoms(el, digit + (plus ? '+' : '-'))) { if (!plus) { sub.add(at); sup.add(at + 1); } }
    else if (plus ? (isMetal(z) && !/^(?:Li|Na|K|Rb|Cs|Ag)$/.test(el)) || /^(?:Si4|Ge4|Sb[35])$/.test(el + digit) : /^(?:S|Se|Te)$/.test(el) && digit === '2') { sub.delete(at); sup.add(at).add(at + 1); }
  }
  // (the sign of an ion with a charge of one, which has no number: [PF6]-, NH4+, Na+)
  for (const m of text.matchAll(/([A-Za-z\d)\]])(\+(?=\[|\]|\+\s?(?:[\dA-Z[(]|e[-−–])|[-−–](?:[A-Za-z[]|(?=[,/]|\s+(?:and|or|to)\s))|[A-Z][^\s+]{0,60}[-−–](?=$|[\s,;/)→]|\.(?:\s|$)|\((?:aq|s|l|g)\)))|[+\-−–](?=$|[\s,;/)→]|\.(?:\s|$)|\((?:aq|s|l|g)\)))/g)) {
    const at = m.index! + 1;
    if (!sup.has(at) && singlyCharged(text, at)) sup.add(at);
  }
  return { sub, sup };
}

/** Ions with no count in them that a minus after them makes: a word such as "Ph-" or "TBS-" ends in a hyphen instead. */
const PLAIN_ANIONS: ReadonlySet<string> = new Set(['F', 'Cl', 'Br', 'I', 'OH', 'HO', 'SH', 'HS', 'CN', 'NC', 'SCN', 'NCS', 'OCN', 'NCO', 'OAc', 'AcO', 'OTf', 'TfO', 'OTs', 'TsO', 'OMs', 'MsO', 'OMe', 'MeO', 'OEt', 'EtO', 'OtBu', 'tBuO', 'OPh', 'PhO', 'ClO', 'HCOO', 'PhCOO', 'PhS', 'MeS', 'EtS', 'BArF']);

/** One element with a number and a sign after it, not part of a longer word: Fe3+, N3-; also after the plus between two reagents, Fe2++Cu2+, and before a hyphen that hangs in a list, Fe2+- and Fe3+-catalyzed. */
const LONE_ION = notAfter(/(\d{0,2})([A-Z][a-z]?)([2-6])(\+(?=[[\]]|\+\s?(?:[\dA-Z[(]|e[-−–])|[-−–](?:[A-Za-z[]|(?=[,/]|\s+(?:and|or|to)\s)))|[+\-−–](?=$|[\s,;:/)→]|\.(?:\s|$)|\((?:aq|s|l|g)\)))/g, /[A-Za-z\d)\]\-−–]/);

/** A word that "F- and" before it shares its end with: bromoarenes, chlorinated, substituted. (A class of compounds, not a reagent such as chloroform or chlorobenzene.) */
const SHARED = /^(?:(?:di|tri|tetra|per)?(?:fluoro|chloro|bromo|iodo|halo|cyano|azido|alkoxy)(?:(?:hetero)?ar(?:ene|yl)|alk(?:an|en|yn|yl))|(?:fluorin|chlorin|bromin|iodin|halogen)ated|substituted|containing|bearing)/i;

/** What a list of substituents ends in: "CF3-substituted", "Cl-containing", "OMe-aryl"; not another reagent, MeCN-H2O or Pd-C. */
const OF_SUBSTITUENTS = /^[^.;\n]{0,80}[-−–](?:(?:di|tri|poly)?substituted|containing|bearing|functionali[sz]ed|(?:hetero)?ar(?:yl|enes?)|alkyl|phenyl|benzenes?|anilines?|styrenes?|pyridines?|toluenes?|phenols?)(?![a-z])/i;

/** Whether what follows a formula and a hyphen carries on a list that shares its last part: " and Cl-substituted", ", Cl- or Br-aryl"; not another ion, " and Cl-". */
function leadsList(rest: string): boolean {
  let left = rest;
  for (let k = 0; k < 10; k++) {
    const sep = /^(?:\s*[,/]\s*(?:and\s|or\s)?|\s+(?:and|or|to)(?:\s|$)|\s*&)\s*/.exec(left);
    if (!sep) return false;
    left = left.slice(sep[0].length);
    const item = /^[^\s,]{1,60}/.exec(left)?.[0] ?? '';
    // (the hyphen of t-BuOH or p-TsOH is its own)
    if (/[A-Za-z\d)\]][-−–][A-Za-z]/.test(item.replace(/^(?:[tnsimop]|tert|sec|iso)[-−–]/, ''))) return true;
    // (the word after "and" is no ion: the hyphen stands for what is left out)
    if (!/[-−–+]$/.test(item)) return /and|or|to|&/.test(sep[0]) && (!item || SHARED.test(item));
    left = left.slice(item.length);
  }
  return false;
}

/** Whether the sign at `at` in an arrow's text is the charge of the ion just before it: one in brackets, or one of the ions known here (any other formula's plus or dash may stand between two reagents). */
function singlyCharged(text: string, at: number): boolean {
  // (back to where the ion starts; far enough for any that is written over an arrow)
  let from = at, depth = 0;
  while (from > 0 && at - from < 120) {
    const c = text[from - 1];
    if (c === ')' || c === ']') depth++;
    else if (c === '(' || c === '[') { if (!depth) break; depth--; }
    else if (!depth && !/[A-Za-z\d]/.test(c)) break;
    from--;
  }
  // (an electron of a half-reaction, Fe3+ + e- and 2e-; 1e- is a compound's number with a dash)
  if (/^(?!1e)\d{0,2}e$/.test(text.slice(from, at))) return text[at] !== '+' && !/[-−–]/.test(text[from - 1] ?? '') && !leadsList(text.slice(at + 1, at + 200));
  const ion = text.slice(from, at).replace(/^\d+(?=[A-Z[(])/, ''), plus = text[at] === '+';
  // (part of a longer word, 4-Cl- and DIBAL-H-: a hyphen)
  if (/[-−–]/.test(text[from - 1] ?? '')) return plus && /(?:^|[^A-Za-z\d])[nst]$/.test(text.slice(Math.max(0, from - 3), from - 1)) && /^(?:Bu|Pr|Pent|Hex|Oct)4[NP]$/.test(ion);
  // (a count after a metal dimer and a dash, [Rh(cod)Cl]2-, is no charge: read above; nor is what follows [Pd] or [1], a short name)
  // (nor is it after an oxidation state, [Pd(0)]- and)
  if (/^\[[A-Z][a-z]?\((?:0|[IVX]{1,4})\)\]$/.test(ion) && (!plus || ion.endsWith('(0)]'))) return false;
  if (plus) return /^\[.*\]$/.test(ion) ? /[A-Z].*[A-Z\d]/.test(ion) : ONE_PLUS.test(ion);
  // (nitro, amino and the acyloxy groups are written as their ions are: the hyphen of NO2- and CF3-substituted arenes)
  if (/^(?:NO2|NH2|CF3(?:SO3|CO2|COO)|CH3(?:CO2|COO)|HCO2|NTf2)$/.test(ion) && text[at] !== '−' && OF_SUBSTITUENTS.test(text.slice(at + 1, at + 200)) && leadsList(text.slice(at + 1, at + 200))) return false;
  if (ONE_MINUS.test(ion) || ion.startsWith('[') && ONE_MINUS.test(ion.slice(1, -1))) return true;
  // (one that may be a name as well: a hyphen before the rest of a list, F- and Cl-substituted or [Pd(PPh3)4]- and [Ni]-catalyzed,
  // and after a name in brackets before any word)
  const bracketed = /^\[.*\]$/.test(ion), rest = text.slice(at + 1, at + 200);
  if (leadsList(rest) || bracketed && /^\s+[a-z]{2}/.test(rest)) return false;
  return bracketed ? /[A-Z].*[A-Z\d]/.test(ion) : PLAIN_ANIONS.has(ion);
}

/**
 * The formulas of cations with a charge of one that are often written over an arrow: only these, since a plus after any other formula
 * is one between two reagents typed without the space before it (K2CO3+ MeI).
 */
const ONE_PLUS = /^(?:H|D|Li|Na|K|Rb|Cs|Ag|Cu|Au|Tl|H3O|NO2?|NH4|N(?:H4|Me4|Et4|Pr4|Bu4)|(?:n-?|t)?(?:Me|Et|Pr|Bu|Hex|Oct)4N|(?:Me|Et)3O|\((?:CH3|C2H5|C4H9)\)4N|P(?:Ph4|Bu4)|(?:Ph|Bu)4P|(?:Me|Et)3NH|Ph3C|CPh3|C7H7)$/;

/** The formulas of anions with a charge of one that are written with a count (IUPAC Red Book 2005, Table IX). */
const ONE_MINUS = /^(?:BF4|PF6|AsF6|SbF6|NbF6|TaF6|AlF4|SiF5|HF2|BH4|AlH4|B(?:Ph|C6F5|\(C6F5\)|\(OH\))4|BH3CN|NO[23]|NH2|ClO[234]|BrO3|IO[34]|HSO[34]|HCO3|H2PO4|MnO4|ReO4|NTf2|N\(SO2CF3\)2|CF3(?:SO3|CO2|COO)|CH3(?:CO2|COO)|HCO2|AlCl4|FeCl4|SO3CF3|O2CCF3)$/;

/** Plain text as caption runs: formulas' digits as subscripts and a complex ion's charge raised, in the look of `like` (its first run). */
export function textRuns(text: string, like?: Partial<TextRun>[]): TextRun[] {
  const base = like?.length ? rt.styleOf({ text: '', ...like[0] }) : {};
  const { sub: _s, sup: _p, ...look } = base;
  const { sub, sup } = scriptsOf(text);
  const runs: TextRun[] = [];
  for (let i = 0; i < text.length; i++) runs.push({ ...look, text: text[i], ...(sub.has(i) ? { sub: true } : sup.has(i) ? { sup: true } : {}) });
  return rt.normalizeRuns(runs);
}

/** Runs as one run for each character (each UTF-16 unit, as places in the text count them). */
const chars = (runs: readonly TextRun[]): TextRun[] => runs.flatMap((r) => r.text.split('').map((text) => ({ ...r, text })));

/**
 * A caption's runs with their text changed to `text`, typed in a plain field: the start and end
 * that stayed keep their formatting (the italic n of n-BuLi), and only what changed between them is
 * new, in the look of the text it replaces (or stands beside), with formulas' digits as subscripts. A number
 * right after what changed goes by the new text too (the 2 of cat. 2 typed over as CH2Cl2), but one raised or lowered by hand stays as it is.
 * Where nothing was raised or lowered by hand in the word that changed, the whole of it is written as formulas are (O2 typed over as H2O2).
 */
function retypedRuns(runs: TextRun[], text: string): TextRun[] {
  const { start, end, tail } = rt.changedRange(plainText(runs), text);
  const like = rt.lookOnly(rt.typingStyle(runs, start, end, {}));
  const now = textRuns(text, [like]);
  const out = rt.replaceRange(runs, start, end, rt.sliceRuns(now, start, text.length - tail));
  const old = plainText(runs), were = scriptsOf(old), marks = scriptsOf(text), counts = new Set(formulaDigits(old));
  // the word (or words) that changed: from `word` to `right` characters from the end
  let word = start, right = tail;
  while (word > 0 && !/\s/.test(old[word - 1])) word--;
  while (right > 0 && !/\s/.test(text[text.length - right])) right--;
  // (an ion's charge lowered as a count, as earlier versions wrote it, wasn't set by hand either)
  const was = chars(runs).slice(word, old.length - right);
  if (was.length && (was.every((r, i) => !!r.sub === were.sub.has(word + i) && !!r.sup === were.sup.has(word + i)) || was.every((r, i) => !r.sup && !!r.sub === counts.has(word + i)))) {
    return rt.normalizeRuns(chars(out).map((r, i) => {
      if (i < word || i >= text.length - right) return r;
      const { sub: _s, sup: _p, ...look } = r;
      return { ...look, ...(marks.sub.has(i) ? { sub: true } : marks.sup.has(i) ? { sup: true } : {}) };
    }));
  }
  const from = text.length - tail;
  let to = from;
  while (to < text.length && text[to] >= '0' && text[to] <= '9') to++;
  if (to === from) return out;
  // (as the formula rule had it in the old text, or else its look was set by hand)
  for (let i = 0; i < to - from; i++) { const r = rt.sliceRuns(runs, end + i, end + i + 1)[0]; if (r.sup || !!r.sub !== were.sub.has(end + i)) return out; }
  const digits: TextRun[] = [];
  for (let i = from; i < to; i++) {
    const { sub: _s, ...r } = rt.sliceRuns(out, i, i + 1)[0];
    digits.push({ ...r, ...(rt.sliceRuns(now, i, i + 1)[0].sub ? { sub: true } : {}) });
  }
  return rt.replaceRange(out, from, to, digits);
}

/**
 * Line the text up on both sides of an arrow as the settings say: stacked out from it, along it
 * from the lead-in (fitting) or centred on its shaft, with the boxes round it (`boxes`: boxesRoundText, from before its text was changed). Call inside an edit.
 */
export function lineUpText(doc: Doc, m: Measure, r: Arrow, boxes = boxesRoundText(doc, m, r)): void {
  lineUp(doc, m, r, boxes.room);
  boxes.follow();
}

/** The boxes round an arrow's text: how far they reach past each caption towards the arrow and away from it (by caption), and a call that moves each as its text went and makes it as much larger or smaller. */
export interface TextBoxes { room: ReadonlyMap<number, { s1: number; s2: number }>; follow: () => void }

/** How far past the arrow, in bond lengths, a box round its text reaches when it is drawn round the arrow too. */
const ACROSS_BONDS = 0.2;

/** The boxes drawn round an arrow's text, found before it is lined up or typed again. */
export function boxesRoundText(doc: Doc, m: Measure, r: Arrow, t: Record<ArrowSide, Caption[]> = arrowTexts(doc, m, r)): TextBoxes {
  const mid = (c: Caption): Vec => { const b = m.captionBox(c); return { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 }; };
  const was = [...t.above, ...t.below, ...t.results].map((c) => ({ id: c.id, at: mid(c), it: { ref: 'c' + c.id, atoms: [], plus: false, caption: c.id, box: m.captionBox(c) } satisfies Item }));
  const room = new Map<number, { s1: number; s2: number }>();
  if (!maybeBoxed(doc, was.map((x) => x.it))) return { room, follow: () => {} };
  const items = schemeItems(doc, m), boxes = allStepBoxes(doc, items, shapesRound(doc, items), { arrow: r.id, refs: was.map((x) => x.it.ref) }), f = arrowFrame(r);
  // (the caption of a box nearest the arrow has its edge on that side, the farthest on the other)
  for (const { id, holds } of boxes) {
    const its = was.filter((x) => holds.includes(x.it.ref)).map((x) => ({ id: x.id, q: inFrame(f, x.it.box) })), s = doc.shapes.get(id)!;
    if (!its.length || its.length < holds.length) continue;
    const q = inFrame(f, boxOf(turnedCorners(s, shapeMid(s), shapeTurn(s)))), s1 = Math.min(...its.map((x) => x.q.s1)), s2 = Math.max(...its.map((x) => x.q.s2));
    // (one drawn round the arrow as well as its text is not kept clear of it)
    if (q.s1 < -ACROSS_BONDS * doc.style.bondLength && q.s2 > ACROSS_BONDS * doc.style.bondLength) continue;
    for (const x of its) {
      const had = room.get(x.id) ?? { s1: 0, s2: 0 };
      room.set(x.id, { s1: x.q.s1 - s1 < 0.01 ? Math.max(had.s1, s1 - q.s1) : had.s1, s2: s2 - x.q.s2 < 0.01 ? Math.max(had.s2, q.s2 - s2) : had.s2 });
    }
  }
  const size = (ref: string): Vec | undefined => { const c = was.some((x) => x.it.ref === ref) ? doc.captions.get(Number(ref.slice(1))) : undefined, b = c && m.captionBox(c); return b && { x: b.x2 - b.x1, y: b.y2 - b.y1 }; };
  // (text taken away is nothing for a box to go round)
  const gone = (ref: string): boolean => was.some((x) => x.it.ref === ref) && !doc.captions.has(Number(ref.slice(1)));
  const follow = (): void => boxMover(doc, items, boxes.map((b) => ({ ...b, holds: b.holds.filter((ref) => !gone(ref)) })))(new Map(was.flatMap(({ id, at }) => { const c = doc.captions.get(id), to = c && mid(c); return to ? [['c' + id, { x: to.x - at.x, y: to.y - at.y }] as const] : []; })), undefined, size);
  return { room, follow };
}

function lineUp(doc: Doc, m: Measure, r: Arrow, room: TextBoxes['room'], texts?: Record<ArrowSide, Caption[]>): void {
  // (`texts`: the arrow's text as found before it was fitted, so text a shorter arrow no longer
  // reaches is still lined up with it rather than left where it was)
  const t0 = texts ? { above: live(doc, texts.above), below: live(doc, texts.below), results: live(doc, texts.results) } : arrowTexts(doc, m, r);
  // each side's lines line up as the arrow says (or on the left for a numbered list) first
  for (const side of ARROW_SIDES) {
    const j = setJustify(doc, r, side, t0[side]);
    if (j) for (const c of t0[side]) if (c.justify !== j) doc.updateCaption(c.id, { justify: j });
  }
  const t = { above: t0.above.map((c) => doc.captions.get(c.id)!), below: t0.below.map((c) => doc.captions.get(c.id)!), results: t0.results.map((c) => doc.captions.get(c.id)!) };
  const f = arrowFrame(r);
  const bond = doc.style.bondLength;
  const sp = spacing(bond, prefsOf(doc));
  const all = [...t.above, ...t.below, ...t.results];
  const widest = Math.max(0, ...all.map((c) => { const q = inFrame(f, m.captionBox(c)); return q.t2 - q.t1; }));
  let belowEnd = textGapOn(sp, 'below') - sp.results;
  // fitted to its text but longer (made as long as the scheme's others, or by hand), the text stays
  // centred along it, as Clean Up Reaction centres it
  const slack = prefsOf(doc).fit ? Math.max(0, (f.length - fittedLength(widest, headOf(r), bond, prefsOf(doc))) / 2) : 0;
  for (const [side, sign] of [['above', 1], ['below', -1], ['results', -1]] as const) {
    let cursor = side === 'results' ? Math.max(belowEnd + sp.results, resultsFloor(doc)) : textGapOn(sp, side);
    const how = sideAlign(doc, r, side, t[side]);
    // (the last line's far edge, and where the next one goes with no box: text further out than the stack is read is not the arrow's)
    let top = 0, bare = cursor;
    for (const c of t[side]) {
      // (with the box round it, which is kept clear of the arrow and of the next line's as the text is)
      const b = inFrame(f, m.captionBox(c)), past = room.get(c.id), q = { ...b, s1: b.s1 - (past?.s1 ?? 0), s2: b.s2 + (past?.s2 ?? 0) };
      const dt = lineStart(q.t2 - q.t1, widest, f.length, headOf(r), bond, prefsOf(doc), side, how) + slack - q.t1;
      const inner = sign > 0 ? b.s1 - q.s1 : q.s2 - b.s2, outer = sign > 0 ? q.s2 - b.s2 : b.s1 - q.s1;
      const at = (past || cursor > bare) && side !== 'results' ? Math.max(bare, Math.min(cursor + inner, top + (STACK_BONDS - 0.1) * bond)) : cursor + inner;
      const ds = sign > 0 ? at - b.s1 : -at - b.s2;
      const d = add(mul(f.u, dt), mul(f.n, ds));
      if (Math.hypot(d.x, d.y) > 1e-6) doc.updateCaption(c.id, { x: c.x + d.x, y: c.y + d.y });
      top = at + b.s2 - b.s1;
      bare = top + sp.stack;
      cursor = bare + outer;
    }
    if (side === 'below' && t.below.length) belowEnd = cursor - sp.stack;
  }
}

/**
 * Fit the arrow to its text (when the settings ask): lengthen or shorten it from the head end,
 * moving the products (and their numbers and + signs) along with the head, then line the text up.
 * Call inside an edit.
 */
export function fitArrowToText(doc: Doc, m: Measure, r0: Arrow, found?: TextBoxes): void {
  const r = doc.arrows.get(r0.id);
  if (!r) return;
  if (!prefsOf(doc).fit) { lineUpText(doc, m, r, found); return; }
  const t = arrowTexts(doc, m, r);
  const all = [...t.above, ...t.below, ...t.results];
  if (!all.length) return;
  const boxes = found ?? boxesRoundText(doc, m, r, t);
  const f = arrowFrame(r);
  const widest = Math.max(...all.map((c) => { const q = inFrame(f, m.captionBox(c)); return q.t2 - q.t1; }));
  const bond = doc.style.bondLength;
  const L = fittedLength(widest, headOf(r), bond, prefsOf(doc));
  const dl = L - f.length;
  if (Math.abs(dl) > 0.01) {
    const d = mul(f.u, dl);
    // the frame runs tail to head the way the arrow points: move whichever end is the head
    const fwd = r.headStyle !== 'none' || r.tailStyle === 'none';
    // the products, their + signs and the numbers under them move with the head (all found
    // before the arrow grows, so a number the longer arrow would reach isn't read as its text)
    const items = schemeItems(doc, m);
    const find = itemFinder(items);
    const roles = rolesOf(r, items, bond, doc);
    const products = new Set(roles.products.map(find).filter((x): x is Item => !!x));
    for (const ref of roles.plusses ?? []) {
      const p = find(ref);
      if (p && inFrame(f, p.box).t1 > f.length * 0.5) products.add(p);
    }
    const used = new Set<Item>();
    for (const k of ['reactants', 'products', 'above', 'below'] as const) for (const ref of roles[k]) { const it = find(ref); if (it) used.add(it); }
    const labels = numbersOf(items, used, doc, bond);
    // (and so are the boxes and brackets round them: the longer arrow could reach into one)
    const round = shapesRound(doc, items), beside = textBeside(doc, items, round);
    doc.updateArrow(r.id, fwd ? { head: add(r.head, d) } : { tail: add(r.tail, d) });
    const moving = new Set<Item>();
    for (const it of products) { moving.add(it); for (const l of labels.get(it) ?? []) moving.add(l); }
    const together = atomsOf(moving);
    const move = structureMover(doc);
    const own = new Set([...moving].map((it) => it.ref));
    for (const it of moving) { moveShapesRound(doc, round, it, d); moveTextBeside(doc, beside, it, d, (ref) => own.has(ref)); moveItem(doc, it, d, together, move); }
  }
  lineUp(doc, m, doc.arrows.get(r.id)!, boxes.room, t);
  boxes.follow();
}

/** The captions of a list still in the drawing, as they are now. */
const live = (doc: Doc, cs: Caption[]): Caption[] => cs.map((c) => doc.captions.get(c.id)).filter((c): c is Caption => !!c);

/** A caption just added beside an arrow: counted as its text, then the arrow fitted and the text lined up. */
export function adoptSideCaption(doc: Doc, m: Measure, r0: Arrow, id: number, side: ArrowSide): void {
  const r = doc.arrows.get(r0.id);
  let c = doc.captions.get(id);
  if (!r || !c) return;
  if (side === 'results' && !c.results) { doc.updateCaption(id, { results: true }); c = doc.captions.get(id)!; }
  // first centred along the shaft, so however long it is it reads as this arrow's text; fitting
  // and lining up then put it exactly
  const f = arrowFrame(r);
  const q = inFrame(f, m.captionBox(c));
  const d = mul(f.u, (f.length - headOf(r)) / 2 - (q.t1 + q.t2) / 2);
  if (Math.hypot(d.x, d.y) > 1e-6) doc.updateCaption(id, { x: c.x + d.x, y: c.y + d.y });
  // (the Results line is text below the arrow in the step)
  const role = side === 'above' ? 'above' : 'below';
  if (r.step && !r.step[role].includes('c' + id)) doc.updateArrow(r.id, { step: { ...r.step, [role]: [...r.step[role], 'c' + id] } });
  fitArrowToText(doc, m, doc.arrows.get(r.id)!);
}

/**
 * Set the text on one side of an arrow from plain text (the side panel's fields): changes the
 * nearest caption there, or adds one, or removes it when the text is emptied. Call inside an edit.
 */
export function setSideText(doc: Doc, m: Measure, r: Arrow, side: ArrowSide, text: string): void {
  const have = arrowTexts(doc, m, r)[side];
  const cur = have[0];
  const t = text.replace(/\r/g, '').trimEnd();
  if (cur) {
    if (plainText(cur.runs) === t) return;
    const boxes = boxesRoundText(doc, m, r);
    if (!t.trim()) doc.removeCaption(cur.id);
    else doc.updateCaption(cur.id, { runs: retypedRuns(cur.runs, t) });
    fitArrowToText(doc, m, r, boxes);
    return;
  }
  if (!t.trim()) return;
  const slot = sideSlot(doc, m, r, side, have);
  const at = add(slot.mid, mul(slot.out, slot.gap));
  const c = doc.addCaption({ x: at.x, y: at.y, runs: textRuns(t, [newTextLook(doc, side)]), justify: textJustify(doc, side, r), ...(side === 'results' ? { results: true } : {}) });
  // a first rough place on this side; adopting it centres it, fitting puts it exactly
  const f = arrowFrame(r);
  const q = inFrame(f, m.captionBox(c));
  const ds = side === 'above' ? slot.gap - q.s1 : -slot.gap - q.s2;
  doc.updateCaption(c.id, { x: c.x + f.n.x * ds, y: c.y + f.n.y * ds });
  adoptSideCaption(doc, m, r, c.id, side);
}
