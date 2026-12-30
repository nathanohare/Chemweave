// PowerPoint text formatting this program doesn't model, kept from the file read and written back
// while the looks it goes with are unchanged here (audit G2-03, G2-06 to G2-08, G2-21, G2-22).
//
// A run (a:rPr, ECMA-376 part 1, 21.1.2.3.9) keeps: attributes not read here (altLang, noProof,
// normalizeH, bmk...); a kern size; a baseline other than the usual sub- and superscript; a fill that isn't one colour
// (a gradient); its effects (glow, a shadow of its own); the underline's own line and fill; a
// theme font (+mj-lt) and the East Asian, complex script and symbol fonts; rtl and extLst; and a
// link with no colour or underline of its own, which follows the theme's link colour.
// A paragraph (a:pPr, 21.1.2.2.7) keeps: attributes not read here (rtl, fontAlgn, defTabSz,
// eaLnBrk...), algn="dist", the bullet's colour and size, and its level and margins as read.

import { dmlFraction } from './dml-color';
import { elementXml } from './kept-parts';
import { kid, kids, emuOf, MAX_COORD } from './ooxml';
import { TextAnswers } from './repeat-cache';
import { parseNoDoctype } from './xml';
import { turnAbout } from '../geom';
import type { BoxText, Caption, ParaStyle, TextRun } from '../model';
import { inBoxDy } from '../model';
import { isSymbolFont } from '../richtext';

/** What a run kept (see TextRun.pfx). */
export interface RunKept {
  /** Attributes not read here, as written (` altLang="fr-FR" noProof="1"`). */
  a?: string;
  kern?: string;
  bl?: number;
  fill?: string;
  fx?: string;
  ul?: string;
  lat?: string;
  /** The complex script font ('' when the run had none: none is written). */
  cs?: string;
  ea?: string;
  sym?: string;
  end?: string;
  /** A link with no colour or underline of its own. */
  pl?: 1;
  // the run's looks as read here, to tell whether they were changed
  c?: string | null;
  f?: string | null;
  sh?: boolean;
  un?: boolean;
  sk?: boolean;
  p?: number;
  nf?: boolean;
  tr?: number | null;
}

const RUN_ATTRS = new Set(['lang', 'sz', 'b', 'i', 'u', 'strike', 'cap', 'spc', 'kern', 'baseline', 'dirty', 'err', 'smtClean']);
const FILLS = new Set(['gradFill', 'pattFill', 'blipFill', 'grpFill']);
const xmlOf = (el: Element) => elementXml(el).replace(/ xmlns:a="[^"]*"/g, '');

const NS_DML = 'http://schemas.openxmlformats.org/drawingml/2006/main';

/**
 * An element as written with DrawingML's usual prefix, a:, whatever prefix the file gave it (an
 * element in another namespace is kept as written): the writer's tests and changes look for a:.
 */
function xmlAsA(el: Element): string {
  if (el.namespaceURI !== NS_DML) return elementXml(el);
  const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  // (an attribute in another namespace is left out: the prefix the file declared for it isn't
  // declared where this is written, which would make the slide unreadable; DrawingML's own goes with a:,
  // and xml: needs no declaration)
  const attrs = Array.from(el.attributes).filter((a) => a.name !== 'xmlns' && !a.name.startsWith('xmlns:') && (!a.prefix || a.prefix === 'xml' || a.namespaceURI === NS_DML))
    .map((a) => ` ${a.prefix && a.prefix !== 'xml' ? `a:${a.localName}` : a.name}="${esc(a.value)}"`).join('');
  const inner = Array.from(el.childNodes).map((n) => (n.nodeType === 1 ? xmlAsA(n as Element) : n.nodeType === 3 ? esc(n.textContent ?? '').replace(/>/g, '&gt;') : '')).join('');
  return inner ? `<a:${el.localName}${attrs}>${inner}</a:${el.localName}>` : `<a:${el.localName}${attrs}/>`;
}

/**
 * A kept frame's a:xfrm in the one form the writer reads and moves (attributes in this order, in
 * whole EMU), from one kept by an earlier version as the file had it; unchanged when it can't be read.
 */
export function canonicalXfrm(xf: string): string {
  const head = /^<(?:[\w.-]+:)?xfrm\b([^>]*?)\/?>/.exec(xf)?.[1] ?? '';
  const off = /<(?:[\w.-]+:)?off\b([^>]*)>/.exec(xf)?.[1], ext = /<(?:[\w.-]+:)?ext\b([^>]*)>/.exec(xf)?.[1];
  if (off === undefined || ext === undefined) return xf;
  const pick = (attrs: string, re: RegExp) => re.exec(attrs)?.[1] ?? null;
  const n = (v: string | null) => (v === null ? NaN : emuOf(v));
  const x = n(pick(off, /\bx="([^"]*)"/)), y = n(pick(off, /\by="([^"]*)"/)), cx = n(pick(ext, /\bcx="([^"]*)"/)), cy = n(pick(ext, /\bcy="([^"]*)"/));
  if (![x, y, cx, cy].every(Number.isFinite)) return xf;
  const rot = Math.round(Number(pick(head, /\brot="([^"]*)"/) ?? 0)) || 0;
  const on = (re: RegExp) => ['1', 'true'].includes(pick(head, re) ?? '');
  return xfrmXml(x, y, cx, cy, rot, on(/\bflipH="([^"]*)"/), on(/\bflipV="([^"]*)"/));
}

const xfrmXml = (x: number, y: number, cx: number, cy: number, rot: number, flipH: boolean, flipV: boolean) =>
  `<a:xfrm${rot ? ` rot="${rot}"` : ''}${flipH ? ' flipH="1"' : ''}${flipV ? ' flipV="1"' : ''}><a:off x="${Math.round(x)}" y="${Math.round(y)}"/><a:ext cx="${Math.max(0, Math.round(cx))}" cy="${Math.max(0, Math.round(cy))}"/></a:xfrm>`;
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
/** Whether an element or one inside it names another part by relationship id (r:embed, r:link, r:id). */
const usesRels = (el: Element): boolean => [el, ...Array.from(el.getElementsByTagName('*'))].some((e) => Array.from(e.attributes).some((a) => a.namespaceURI === NS_R));
/** DrawingML's attributes that hold a number, a length or a percentage (ECMA-376 Part 1, 20.1 and 21.1). */
const NUMBER_ATTRS = new Set(['marL', 'marR', 'indent', 'lvl', 'defTabSz', 'sz', 'kern', 'spc', 'baseline', 'w', 'blurRad', 'rad', 'dist', 'dir', 'sx', 'sy', 'kx', 'ky', 'rot', 'pos', 'ang', 'numCol', 'startAt', 'lIns', 'tIns', 'rIns', 'bIns', 'spcCol']);
/** What the values of some of them can be, whole numbers with no unit (dml-main.xsd of ECMA-376 Part 1: ST_TextFontSize, ST_TextNonNegativePoint, ST_TextIndentLevelType, ST_TextColumnCount, ST_TextBulletStartAtNum, ST_TextMargin, ST_TextIndent, ST_TextBulletSizeDecimal, ST_TextSpacingPoint, ST_TextSpacingPercent). */
const LIMITS: Record<string, [least: number, most: number]> = {
  sz: [100, 400000], kern: [0, 400000], lvl: [0, 8], numCol: [1, 16], startAt: [1, 32767], marL: [0, 51206400], marR: [0, 51206400], indent: [-51206400, 51206400],
  // (a line's width, and angles in 60,000ths of a degree: ST_LineWidth, ST_PositiveFixedAngle, ST_FixedAngle)
  w: [0, 20116800], dir: [0, 21599999], ang: [0, 21599999], kx: [-5399999, 5399999], ky: [-5399999, 5399999],
  // (values of elements: points, and percentages in thousandths)
  buSzPts: [100, 400000], buSzPct: [25000, 400000], spcPts: [0, 158400], spcPct: [0, 13200000],
};
/** The largest length, place, percentage or angle any of them can be (ST_Coordinate32Unqualified, ST_PercentageDecimal and ST_Angle are 32-bit whole numbers); letter spacing (spc) no more than 4,000 points either way, ST_TextPointUnqualified. */
const MOST = 2147483647;
/** Those that can be longer (ST_PositiveCoordinate). */
const LONG = new Set(['blurRad', 'rad', 'dist']);
/** Whether a value is a whole number in what LIMITS allows it. */
const inLimits = (name: string, v: string): boolean => /^\s*[+-]?\d{1,12}\s*$/.test(v) && Number(v) >= LIMITS[name][0] && Number(v) <= LIMITS[name][1];
/** Whether a value is a length of 0 or more in EMU, with no unit (20.1.10.42 ST_PositiveCoordinate). */
const positiveLength = (v: string): boolean => /^\s*\+?\d{1,14}\s*$/.test(v) && Number(v) <= MAX_COORD;
/** Those that can be a length with its unit (ST_TextPoint, ST_Coordinate32), and those that can be a percentage (ST_Percentage, ST_PositiveFixedPercentage). */
const WITH_UNIT = new Set(['spc', 'defTabSz', 'pos', 'lIns', 'tIns', 'rIns', 'bIns', 'spcCol']), WITH_PERCENT = new Set(['baseline', 'sx', 'sy', 'pos']);
/** Whether any other of them is a whole number, or a length or a percentage where it can be one, no larger than its kind can be: a length with a unit is as long as it says (`5000pt`), not its number. */
const inRange = (name: string, v: string): boolean => {
  const most = name === 'spc' ? 400000 : MOST, t = v.trim();
  if (/^[+-]?\d{1,12}$/.test(t)) return Math.abs(Number(t)) <= most;
  const m = /^(-?\d{1,12}(?:\.\d{1,12})?)(%|mm|cm|in|pt|pc|pi)$/.exec(t);
  if (!m || !(m[2] === '%' ? WITH_PERCENT : WITH_UNIT).has(name)) return false;
  // (letter spacing is in hundredths of a point, or a length: 4,000 points at most either way, 20.1.10.74 ST_TextPoint)
  return Math.abs(m[2] === '%' ? Number(m[1]) * 1000 : emuOf(t)) <= (name === 'spc' ? 4000 * 12700 : MOST);
};
/** Whether an attribute of DrawingML's that must be a number isn't one ("wide", "NaN", hundreds of digits), which PowerPoint calls damaged (a light's dir is a word, 20.1.5.9 lightRig, and so is an arrowhead's w, 20.1.8.38 headEnd). */
const badNumber = (a: Attr): boolean => {
  const at = a.ownerElement?.localName ?? '';
  // (a stop's place in a gradient is a share of it, 20.1.8.36 gs; a tab's is a length, 21.1.2.1.13 tab; how far a see-through edge grows may be less than none, 20.1.8.1 alphaOutset)
  if (!a.prefix && a.name === 'pos' && at === 'gs') return !share(a.value);
  if (!a.prefix && a.name === 'pos' && at === 'tab' && a.value.trim().endsWith('%')) return true;
  if (!a.prefix && a.name === 'rad' && at === 'alphaOutset') return !Number.isFinite(emuOf(a.value.trim() || 'none')) || /^\s*[+-]?\d*\.\d*\s*$/.test(a.value);
  return !a.prefix && NUMBER_ATTRS.has(a.name) && !(a.name === 'dir' && a.ownerElement?.localName === 'lightRig') && !(a.name === 'w' && /^(head|tail)End$/.test(a.ownerElement?.localName ?? '')) && !(Object.hasOwn(LIMITS, a.name) ? inLimits(a.name, a.value) : LONG.has(a.name) ? positiveLength(a.value) : inRange(a.name, a.value));
};
/** Whether a value is a share from none to all, in thousandths of a percent or with its sign (20.1.10.49 ST_PositiveFixedPercentage). */
const share = (v: string): boolean => { const m = /^\s*\+?(\d{1,6}(?:\.\d{1,12})?)(%?)\s*$/.exec(v); return !!m && (m[2] ? Number(m[1]) <= 100 : /^\d+$/.test(m[1]) && Number(m[1]) <= 100000); };
/** Whether an element of DrawingML's, or one inside it, holds a value it can't have: such a number, a color that is none, a size of a bullet or a space that is none. */
function badValues(el: Element): boolean {
  return [el, ...Array.from(el.getElementsByTagName('*'))].some((e) => {
    if (e.namespaceURI !== NS_DML) return false;
    if (Array.from(e.attributes).some(badNumber)) return true;
    const v = e.getAttribute('val');
    if (e.localName === 'srgbClr') return !/^[0-9a-f]{6}$/i.test(v ?? '');
    // (a percentage may be written with its sign, as the Strict schema has it)
    const pct = /^(buSzPct|spcPct)$/.test(e.localName) ? /^\s*(\d{1,9}(\.\d{1,12})?)%\s*$/.exec(v ?? '') : null;
    return /^(buSzPts|buSzPct|spcPts|spcPct)$/.test(e.localName) && !inLimits(e.localName, pct ? String(Math.round(Number(pct[1]) * 1000)) : v ?? '');
  });
}
/**
 * A level of a file's text styles (a:lvl1pPr...) without the numbers a paragraph's or its text's settings can't have; null when it still
 * holds a value that it can't.
 */
export function withoutBadNumbers(level: Element): Element | null {
  const el = level.cloneNode(true) as Element;
  for (const e of [el, ...Array.from(el.children).filter((k) => k.localName === 'defRPr')]) for (const a of Array.from(e.attributes)) if (badNumber(a)) e.removeAttributeNode(a);
  // (what still holds one goes by itself: a tab, a fill or effects of the text's, a space, a bullet's color)
  for (const e of [...kids(kid(el, 'tabLst')), ...kids(kid(el, 'defRPr')), ...kids(el)]) if (badValues(e)) e.remove();
  return badValues(el) ? null : el;
}
const attrText = (el: Element, skip: Set<string>) => Array.from(el.attributes).filter((x) => !x.prefix && !skip.has(x.name) && !badNumber(x)).map((x) => ` ${x.name}="${x.value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}"`).join('');

/** What a run's own a:rPr has that isn't read here (null when nothing). */
export function readRunKept(rPr: Element | null): RunKept | null {
  if (!rPr) return null;
  const k: RunKept = {};
  const a = attrText(rPr, RUN_ATTRS);
  if (a) k.a = a;
  const kern = rPr.getAttribute('kern');
  if (kern && kern !== '0') k.kern = kern;
  const bl = Math.round(dmlFraction(rPr.getAttribute('baseline'), 0) * 100000);
  if (bl && bl !== -25000 && bl !== 30000) k.bl = bl;
  let hasFill = false;
  for (const ch of kids(rPr)) {
    const n = ch.localName;
    // (XML naming another part, a picture fill's picture, is not kept: its relationship id is the
    // slide's it was read from, and would name nothing, or something else, where it is written)
    if (usesRels(ch)) { if (FILLS.has(n)) hasFill = true; continue; }
    if (FILLS.has(n)) { k.fill = xmlOf(ch); hasFill = true; } else if (n === 'solidFill' || n === 'noFill') hasFill = true;
    else if (n === 'effectLst' || n === 'effectDag') k.fx = xmlOf(ch);
    else if (n === 'uLnTx' || n === 'uLn' || n === 'uFillTx' || n === 'uFill') k.ul = (k.ul ?? '') + xmlOf(ch);
    // (not the Symbol font: its codes come in as the signs they show, pptx-read's runText, which would be others in it)
    else if (n === 'latin' && !isSymbolFont(ch.getAttribute('typeface') ?? undefined) && (/^\+/.test(ch.getAttribute('typeface') ?? '') || ch.hasAttribute('pitchFamily') || ch.hasAttribute('charset') || ch.hasAttribute('panose'))) k.lat = xmlOf(ch);
    else if (n === 'ea') k.ea = xmlOf(ch);
    else if (n === 'sym') k.sym = xmlOf(ch);
    else if (n === 'cs') k.cs = xmlOf(ch);
    else if (n === 'rtl' || n === 'extLst') k.end = (k.end ?? '') + xmlOf(ch);
  }
  if (k.cs === undefined) k.cs = '';
  // (a link in its text's color, hlinkClr val="tx", doesn't follow the theme's)
  const click = kid(rPr, 'hlinkClick');
  if (click && !hasFill && !rPr.hasAttribute('u') && !Array.from(click.getElementsByTagNameNS('*', 'hlinkClr')).some((e) => e.getAttribute('val') === 'tx')) k.pl = 1;
  // (a run whose only note is that it has no complex script font: nothing to keep)
  return Object.keys(k).some((x) => x !== 'cs') || k.cs ? k : null;
}

/** Texts checked by `fits`, so a deck's many runs with the same fonts or the same effect are checked once. */
const checked = new TextAnswers<boolean>();

/**
 * Whether XML kept in one of our tags (which a damaged or changed file may hold anything in) can be written back:
 * attributes that say none of those the writer writes itself (`not`), or elements of DrawingML's with these names
 * (`names`) and nothing else, naming no other part.
 */
function fits(text: unknown, want: { not: ReadonlySet<string> } | { names: ReadonlySet<string> }): boolean {
  if (typeof text !== 'string') return false;
  if (!text) return true;
  // (a DOCTYPE or an entity's declaration is cut before the text is read below, and would be written: a part with one opens nowhere)
  if (/<!(?:doctype|entity)/i.test(text)) return false;
  const attrs = 'not' in want;
  const key = `${[...(attrs ? want.not : want.names)].join()}|${attrs}|${text}`;
  return checked.get(key, () => fitting(text, want));
}

function fitting(text: string, want: Parameters<typeof fits>[1]): boolean {
  const attrs = 'not' in want;
  const root = parseNoDoctype(`<x xmlns:a="${NS_DML}" xmlns:r="${NS_R}"${attrs ? ` ${text}/>` : `>${text}</x>`}`).documentElement;
  const ok = root.localName === 'x' && (attrs
    ? !root.childNodes.length && Array.from(root.attributes).every((a) => a.name === 'xmlns:a' || a.name === 'xmlns:r' || (!a.prefix && !want.not.has(a.name) && !badNumber(a)))
    : Array.from(root.childNodes).every((n) => (n.nodeType === 1 ? (n as Element).namespaceURI === NS_DML && want.names.has((n as Element).localName) && !usesRels(n as Element) && !badValues(n as Element) : !n.textContent?.trim()))
    // (each once, as the schema has them)
    && new Set(kids(root).map((n) => n.localName)).size === kids(root).length);
  return ok;
}

/** A kept object with the fields that don't fit what `want` says of each left out. */
function onlyFitting<T extends object>(k: T, want: { [K in keyof T]?: Parameters<typeof fits>[1] }): T {
  const out = { ...k };
  for (const f of Object.keys(want) as (keyof T)[]) if (out[f] !== undefined && !fits(out[f], want[f]!)) delete out[f];
  return out;
}

/**
 * A text's effects (a:effectLst, 20.1.8.25, or a:effectDag, 20.1.8.24) with a value they can't have, without what holds it: a shadow
 * without that setting, which is then the usual one (its color the usual one too, for a color that is none), any other effect whole.
 * Undefined when nothing is left, or when an effect that is left names one that went (20.1.8.23 effect).
 */
function soundEffects(xml: unknown): string | undefined {
  if (typeof xml !== 'string') return undefined;
  const list = parseNoDoctype(`<x xmlns:a="${NS_DML}" xmlns:r="${NS_R}">${xml}</x>`).documentElement.firstElementChild;
  if (!list || !/^effect(?:Lst|Dag)$/.test(list.localName) || list.namespaceURI !== NS_DML) return undefined;
  // (a container, and an effect that holds one, is cleaned inside, not taken out whole; each is looked through once, however deep they go)
  const holds = (e: Element) => list.localName === 'effectDag' && (e.localName === 'cont' || kids(e).some((c) => c.localName === 'cont'));
  const todo = [list];
  for (let of = todo.pop(); of; of = todo.pop()) for (const e of Array.from(of.children)) {
    if (holds(e) && !Array.from(e.attributes).some(badNumber)) { todo.push(e); continue; }
    if (!badValues(e)) continue;
    const shadow = /Shdw$/.test(e.localName);
    if (shadow) for (const a of Array.from(e.attributes)) if (badNumber(a)) e.removeAttributeNode(a);
    // (an effect made of a container goes with it)
    if (!shadow) (e.localName === 'cont' && of !== list && of.localName !== 'cont' ? of : e).remove(); else if (badValues(e)) {
      const usual = parseNoDoctype(`<x xmlns:a="${NS_DML}"><a:prstClr val="black"><a:alpha val="40000"/></a:prstClr></x>`).documentElement.firstElementChild!;
      e.replaceChildren(e.ownerDocument.importNode(usual, true));
    }
  }
  const names = new Set(['fill', 'line', 'fillLine', 'children', ...[list, ...Array.from(list.getElementsByTagNameNS(NS_DML, 'cont'))].map((e) => e.getAttribute('name') ?? '')]);
  if (Array.from(list.getElementsByTagNameNS(NS_DML, 'effect')).some((e) => { const ref = e.getAttribute('ref'); return !ref || !names.has(ref); })) return undefined;
  const got = list.childElementCount ? xmlOf(list) : '';
  return got && fits(got, RUN_XML.fx!) ? got : undefined;
}

const RUN_XML: Parameters<typeof onlyFitting<RunKept>>[1] = {
  a: { not: RUN_ATTRS }, fill: { names: FILLS }, fx: { names: new Set(['effectLst', 'effectDag']) }, ul: { names: new Set(['uLnTx', 'uLn', 'uFillTx', 'uFill']) },
  lat: { names: new Set(['latin']) }, ea: { names: new Set(['ea']) }, cs: { names: new Set(['cs']) }, sym: { names: new Set(['sym']) }, end: { names: new Set(['rtl', 'extLst']) },
};

const ALIGNS = new Set(['l', 'ctr', 'r', 'just', 'justLow', 'dist', 'thaiDist']);
/** What a paragraph's settings hold, in order, one of each group (CT_TextParagraphProperties, 21.1.2.2.7). */
const PPR_CHILDREN = [['lnSpc'], ['spcBef'], ['spcAft'], ['buClrTx', 'buClr'], ['buSzTx', 'buSzPct', 'buSzPts'], ['buFontTx', 'buFont'], ['buNone', 'buAutoNum', 'buChar', 'buBlip'], ['tabLst'], ['defRPr'], ['extLst']];
const LEVELS = new Set(Array.from({ length: 9 }, (_, i) => `lvl${i + 1}pPr`));

/** Whether a placeholder's text styles kept in our tag (its a:lstStyle's levels, as XML) can go back into a master or layout. */
export function soundLevels(lst: unknown): boolean {
  try {
    if (!fits(lst, { names: LEVELS })) return false;
    let last = '';
    // (each level once, in order, and in it only what a paragraph's settings hold, in order: 21.1.2.4.12 lstStyle, 21.1.2.2.7 pPr)
    return !lst || kids(parseNoDoctype(`<x xmlns:a="${NS_DML}" xmlns:r="${NS_R}">${String(lst)}</x>`).documentElement).every((lvl) => {
      if (lvl.localName <= last || !ALIGNS.has(lvl.getAttribute('algn') ?? 'l')) return false;
      last = lvl.localName;
      let at = -1;
      return Array.from(lvl.children).every((c) => { const i = c.namespaceURI === NS_DML ? PPR_CHILDREN.findIndex((g) => g.includes(c.localName)) : -1; const ok = i > at; at = i; return ok; });
    });
  } catch { return false; }
}

const XFRM = new Set(['xfrm']), BODY_PR = new Set(['bodyPr']);

/** The run's looks as read, set on what it kept once the run's own values are final. */
export function finishRunKept(r: TextRun): TextRun {
  if (!r.pfx) return r;
  let k: RunKept | null = null;
  try { k = JSON.parse(r.pfx) as RunKept | null; } catch { /* damaged: dropped below */ }
  // (from a damaged or made-up drawing: the run goes on without what it kept)
  if (!k || typeof k !== 'object' || Array.isArray(k)) { const { pfx: _, ...rest } = r; return rest; }
  Object.assign(k, { c: r.color ?? null, f: r.font ?? null, sh: !!r.shadow, un: !!r.underline, sk: !!r.strike, p: r.sub ? -1 : r.sup ? 1 : 0, nf: !!r.noFill, tr: r.transparency ?? null });
  return { ...r, pfx: JSON.stringify(k) };
}

/** What runs kept, by the text it was kept as: many runs have the same, and a long or damaged effect takes long to look through. */
const keptRuns = new TextAnswers<RunKept | null>((k) => Object.values(k ?? {}).reduce((n: number, v) => n + (typeof v === 'string' ? v.length : 0), 0));
/** Effects mended, by their text: runs that differ in their color or font have the same one. */
const mended = new TextAnswers<string | undefined>((fx) => fx?.length ?? 0);

export function runKept(r: TextRun): RunKept | null {
  const pfx = r.pfx;
  if (!pfx) return null;
  const k = keptRuns.get(pfx, () => readKept(pfx));
  return k && { ...k };
}

function readKept(pfx: string): RunKept | null {
  try {
    const k = JSON.parse(pfx) as RunKept | null;
    if (!k || typeof k !== 'object') return null;
    if (typeof k.c !== 'string') k.c = null;
    // (a run keeps texts, numbers and yes or no: anything else in a damaged file is no part of it)
    for (const f of Object.keys(k) as (keyof RunKept)[]) if (typeof k[f] === 'object' && k[f] !== null) delete k[f];
    const out = onlyFitting(k, RUN_XML);
    if (k.fx !== undefined && out.fx === undefined) { const fx = typeof k.fx === 'string' ? mended.get(k.fx, () => soundEffects(k.fx)) : undefined; if (fx) out.fx = fx; }
    return out;
  } catch { return null; }
}

const sameColour = (a: string | null | undefined, b: string | null | undefined) => (a ?? '').toLowerCase() === (b ?? '').toLowerCase();

/** Which kept parts still go with the run as it is now. */
export function keptNow(r: TextRun, k: RunKept | null) {
  const fontSame = !!k && (r.font ?? null) === (k.f ?? null);
  const colourSame = !!k && sameColour(r.color, k.c) && !!r.noFill === !!k.nf && (r.transparency ?? null) === (k.tr ?? null);
  return {
    kern: !!k?.kern && !r.noKern ? k.kern : undefined,
    fill: colourSame && k?.fill ? k.fill : undefined,
    fx: k?.fx !== undefined && !!r.shadow === !!k.sh ? k.fx : undefined,
    ul: r.underline && k?.ul ? k.ul : '',
    latin: fontSame && k?.lat ? k.lat : undefined,
    /** The link follows the theme's colour and underline (none of its own written). */
    plainLink: !!k?.pl && colourSame && !!r.underline === !!k.un,
    baseline: (sub: boolean, sup: boolean) => (k?.bl !== undefined && ((k.bl < 0 && sub) || (k.bl > 0 && sup)) && (k.p === (sub ? -1 : 1)) ? k.bl : undefined),
  };
}

// ---------------------------------------------------------------- underline kinds

/**
 * PowerPoint's underline kinds (ST_TextUnderlineType, 20.1.10.82) by Word's names for them
 * (ST_Underline, 17.18.99), which runs keep (TextRun.ukind), so a double underline stays one
 * when text goes between documents and slides.
 */
const PPT_U: Record<string, string> = {
  words: 'words', double: 'dbl', thick: 'heavy', dotted: 'dotted', dottedHeavy: 'dottedHeavy', dash: 'dash', dashedHeavy: 'dashHeavy',
  dashLong: 'dashLong', dashLongHeavy: 'dashLongHeavy', dotDash: 'dotDash', dashDotHeavy: 'dotDashHeavy', dotDotDash: 'dotDotDash',
  dashDotDotHeavy: 'dotDotDashHeavy', wave: 'wavy', wavyHeavy: 'wavyHeavy', wavyDouble: 'wavyDbl',
  // (Excel's, from text pasted from a sheet)
  doubleAccounting: 'dbl',
};
const WORD_U = Object.fromEntries(Object.entries(PPT_U).filter(([w]) => w !== 'doubleAccounting').map(([w, p]) => [p, w]));

/** A run's underline kind by Word's name, from PowerPoint's (undefined: a single line). */
export const wordUnderline = (u: string): string | undefined => (Object.hasOwn(WORD_U, u) ? WORD_U[u] : undefined);
/** PowerPoint's u for a run's underline kind. */
export const pptUnderline = (kind: string | undefined): string => kind && Object.hasOwn(PPT_U, kind) ? PPT_U[kind] : 'sng';

// ---------------------------------------------------------------- paragraphs

/** What a paragraph kept (see ParaStyle.ppx). */
export interface ParaKept {
  a?: string;
  dist?: 1;
  lvl?: number;
  bu?: string;
  marL?: string;
  indent?: string;
  /** The paragraph's settings as read, to tell whether they were changed. */
  sig?: string;
}

const PARA_ATTRS = new Set(['algn', 'lvl', 'marL', 'indent']);
const PARA_XML: Parameters<typeof onlyFitting<ParaKept>>[1] = { a: { not: PARA_ATTRS }, bu: { names: new Set(['buClr', 'buClrTx', 'buSzPct', 'buSzPts', 'buSzTx']) } };
const wholeText = (v: unknown) => typeof v === 'string' && /^-?\d{1,11}$/.test(v);

/**
 * What a paragraph's own a:pPr has that isn't read here, with the margins it sets itself (those it
 * takes from its list style or the master are written from the settings here, as before); `list`:
 * it is a list item, whose level is read.
 */
export function readParaKept(pPr: Element | null, list: boolean): ParaKept | null {
  if (!pPr) return null;
  const k: ParaKept = {};
  const a = attrText(pPr, PARA_ATTRS);
  if (a) k.a = a;
  if (pPr.getAttribute('algn') === 'dist') k.dist = 1;
  const lvl = Number(pPr.getAttribute('lvl') ?? 0);
  if (!list && lvl > 0 && lvl <= 8) k.lvl = lvl;
  const bu = kids(pPr).filter((c) => /^bu(Clr|ClrTx|SzPct|SzPts|SzTx)$/.test(c.localName)).map(xmlOf).join('');
  if (bu) k.bu = bu;
  const marL = pPr.getAttribute('marL'), indent = pPr.getAttribute('indent');
  // (each kept on its own: a first-line indent may be set with no left margin)
  // (whole numbers only, ST_Coordinate32 / ST_TextMargin: anything else would go into the attribute as it is; a leading plus, which xsd:int allows, is dropped)
  const whole = (v: string | null) => v !== null && /^[+-]?\d{1,11}$/.test(v);
  if (whole(marL)) k.marL = String(Number(marL));
  // (a list item's hanging indent only with its own margin: the writer works out the margin, which
  // must hold the marker)
  if (whole(indent) && (marL !== null || !list)) k.indent = String(Number(indent));
  return Object.keys(k).length ? k : null;
}

/**
 * The settings of a paragraph its kept margins and level go with. Whether the line goes on in its item
 * (`cont`) is not one of them (a line break inside a list item has the item's own kept
 * settings on every line, so its lines compare as one paragraph when saved). The slot it had stays, always
 * false, and sameSig leaves it out when comparing, as a signature saved by an earlier build has it true on a
 * line that goes on.
 */
export function paraSig(ps: ParaStyle, justify: string): string {
  return JSON.stringify([ps.list ?? '', ps.level ?? 0, ps.indent ?? 0, false, ps.bullet ?? '', ps.numType ?? '', ps.align ?? justify]);
}

/** Whether two signatures are of the same settings, whatever either holds in the slot cont had. */
export function sameSig(a: unknown, b: string): boolean {
  if (typeof a !== 'string') return false;
  try {
    const x: unknown = JSON.parse(a), y: unknown = JSON.parse(b);
    if (!Array.isArray(x) || !Array.isArray(y) || x.length !== y.length) return false;
    return x.every((v, i) => i === 3 || v === y[i]);
  } catch { return false; }
}

export function finishParaKept(ps: ParaStyle, justify: string): ParaStyle {
  if (!ps.ppx) return ps;
  const k = JSON.parse(ps.ppx) as ParaKept;
  k.sig = paraSig(ps, justify);
  return { ...ps, ppx: JSON.stringify(k) };
}

export function paraKept(ps: ParaStyle, justify: string): { k: ParaKept | null; same: boolean } {
  if (!ps.ppx) return { k: null, same: false };
  try {
    const got = JSON.parse(ps.ppx) as ParaKept | null;
    if (!got || typeof got !== 'object') return { k: null, same: false };
    const k = onlyFitting(got, PARA_XML);
    if (!wholeText(k.marL)) delete k.marL;
    if (!wholeText(k.indent)) delete k.indent;
    if (!Number.isInteger(k.lvl) || k.lvl! < 0 || k.lvl! > 8) delete k.lvl;
    return { k, same: sameSig(k.sig, paraSig(ps, justify)) };
  } catch { return { k: null, same: false }; }
}

// ---------------------------------------------------------------- text boxes

/** A text box's frame as the file had it (see Caption.pbox). */
interface FrameKept {
  /** The shape's a:xfrm and its text's a:bodyPr (21.1.2.1.1), as written. */
  xf: string;
  bp: string;
  /** The placeholder it was (title or body), whose layout gives what its bodyPr leaves out; null for a text box. */
  ph?: string | null;
  /** The caption's place, width, height, fit, direction and turn as read. */
  x: number;
  y: number;
  wrap: number | null;
  boxH: number | null;
  fit: string | null;
  dir: string | null;
  rot: number | null;
  /** The text as read (`textSig`), to tell when a box that grows with its text must be fitted to it again. */
  t?: string;
  /** What else its size depends on (`spacingSig`; left out in frames kept before it was, which are told by `t` alone). */
  t2?: string;
  /** The text's columns and the space between them as read (left out in frames kept before they were). */
  cols?: number | null;
  colGap?: number | null;
  /** How far down its box the text started (inside the margins, for one at the top with no InBox), and the box's margins and anchor as read (InBox; left out in frames kept before they were). */
  d?: number;
  in?: string;
}

/** The margins and anchor of a caption's box, to tell when they changed. */
const inBoxSig = (b: Caption['inBox']): string | undefined => b && JSON.stringify([b.l, b.t, b.r, b.b, b.anchor ?? 't']);

/**
 * What a text box's size depends on in its text: each stretch of characters with one size, font,
 * weight, slant and raising (however the runs are split), and each paragraph's spacing.
 */
export function textSig(c: Pick<Caption, 'runs' | 'paras'>): string {
  const parts: [string, ...unknown[]][] = [];
  for (const r of c.runs) {
    const look = [r.size ?? null, r.font ?? null, !!r.bold, !!r.italic, r.sub ? 1 : r.sup ? 2 : 0];
    const last = parts[parts.length - 1];
    if (last && JSON.stringify(last.slice(1)) === JSON.stringify(look)) last[0] += r.text;
    else parts.push([r.text, ...look]);
  }
  const paras = (c.paras ?? []).map((p) => [p.line ?? null, p.linePt ?? null, p.spaceBefore ?? 0, p.spaceAfter ?? 0, p.indent ?? 0]);
  return JSON.stringify([parts.filter((x) => x[0] !== ''), paras]);
}

/**
 * What else a text box's size depends on (beside `textSig`, whose form is fixed: files saved earlier
 * hold it): its line spacing and columns, its text's capitals and letter spacing, and its paragraphs' lists and levels.
 */
export function spacingSig(c: Pick<Caption, 'runs' | 'paras' | 'lineSpacing' | 'lineHeight' | 'cols' | 'colGap'>): string {
  const parts: [number, string][] = [];
  for (const r of c.runs) {
    const look = `${r.allCaps ? 'A' : r.smallCaps ? 'S' : ''}${r.spacing || ''}`;
    const last = parts[parts.length - 1];
    if (last && last[1] === look) last[0] += r.text.length;
    else if (r.text) parts.push([r.text.length, look]);
  }
  // (text with none of these, however long, is the same as before)
  const caps = parts.some((p) => p[1]) ? parts : [];
  const paras = (c.paras ?? []).map((p) => [p.list ?? null, p.level ?? 0]);
  return JSON.stringify([c.lineSpacing ?? null, c.lineHeight ?? null, c.cols ?? null, c.colGap ?? null, caps, paras.some((p) => p[0] || p[1]) ? paras : []]);
}

/** A bodyPr with the caption's columns (numCol, spcCol: 21.1.2.1.1) in place of those it had. */
function withColumns(bp: string, c: Pick<Caption, 'cols' | 'colGap' | 'wrap'>, emu: (pt: number) => number): string {
  // (columns only in a box that wraps, as the writer writes them afresh; one column said outright, since a
  // placeholder would otherwise take its layout's columns again)
  const cols = c.cols && c.cols > 1 && c.wrap !== undefined ? ` numCol="${Math.round(c.cols)}"${c.colGap !== undefined ? ` spcCol="${Math.round(emu(c.colGap))}"` : ''}` : ' numCol="1"';
  return bp.replace(/^<a:bodyPr\b([^>]*?)(\/?)>/, (_, at: string, end: string) => `<a:bodyPr${at.replace(/\s(?:numCol|spcCol)="[^"]*"/g, '')}${cols}${end}>`);
}

/** Whether a kept frame's numbers are ones a slide can have (a damaged tag may hold anything): its text's place, and its width and height, none for a box with none. */
const placed = (k: FrameKept): boolean => [k.x, k.y].every(onSlide) && [k.wrap, k.boxH].every((v) => v === null || v === undefined || onSlide(v));
const onSlide = (v: unknown): boolean => typeof v === 'number' && Math.abs(v) < 1e5;

/**
 * Where a text box's kept frame (keptFrame) was on the slide when read, in points, and where its
 * text was then (`tx`, `ty`: the frame moves with the text, frameNow); null without one.
 */
export function keptBox(pbox: string | undefined): { x: number; y: number; w: number; h: number; tx: number; ty: number; wrap: number | null; boxH: number | null } | null {
  if (!pbox) return null;
  let k: FrameKept;
  try { k = JSON.parse(pbox) as FrameKept; } catch { return null; }
  if (!k || typeof k.xf !== 'string' || !placed(k)) return null;
  const m = /<a:off x="(-?\d+)" y="(-?\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"/.exec(canonicalXfrm(k.xf));
  if (!m) return null;
  const [x, y, w, h] = m.slice(1).map((v) => Number(v) / 12700);
  return { x, y, w, h, tx: k.x, ty: k.y, wrap: k.wrap, boxH: k.boxH };
}

/** What a text body's settings that are a word or a number may be (CT_TextBodyProperties, 21.1.2.1.1). */
const BODY_VALUES: Record<string, RegExp> = {
  rot: /^[+-]?\d{1,10}$/, numCol: /^\+?0*([1-9]|1[0-6])$/, anchor: /^(t|ctr|b|just|dist)$/, wrap: /^(none|square)$/,
  vert: /^(horz|vert|vert270|wordArtVert|eaVert|mongolianVert|wordArtVertRtl)$/, vertOverflow: /^(overflow|ellipsis|clip)$/, horzOverflow: /^(overflow|clip)$/,
};
/** The largest length a text body's settings hold, in EMU (ST_Coordinate32, 20.1.10.18). */
const MAX_COORD32 = 2147483647;
/** A text body's settings as PowerPoint takes them: lengths in whole EMU, and without the values that are none ("wide", "NaN"), which it calls damaged. */
function soundBody(bp: Element): Element {
  const sound = bp.cloneNode(true) as Element;
  for (const a of ['lIns', 'tIns', 'rIns', 'bIns', 'spcCol']) if (bp.hasAttribute(a)) {
    const v = emuOf(bp.getAttribute(a));
    if (!Number.isFinite(v) || Math.abs(v) > MAX_COORD32 || (a === 'spcCol' && v < 0)) sound.removeAttribute(a);
    else sound.setAttribute(a, String(Math.round(v)));
  }
  for (const [a, ok] of Object.entries(BODY_VALUES)) if (bp.hasAttribute(a) && !ok.test(bp.getAttribute(a)!)) sound.removeAttribute(a);
  return sound;
}

/**
 * A PowerPoint text box's frame, to write back while the box isn't resized here (null without one).
 * A box in a group is kept in slide coordinates (`t`: the groups' scale and offset, in points),
 * as the box is written outside any group of PowerPoint's (coordinators #68).
 */
export function keptFrame(sp: Element, c: Omit<Caption, 'id'>, t?: { sx: number; sy: number; tx: number; ty: number }): string | null {
  const xf = kid(kid(sp, 'spPr'), 'xfrm'), bp = kid(kid(sp, 'txBody'), 'bodyPr');
  if (!xf || !bp || !kid(xf, 'off') || !kid(xf, 'ext')) return null;
  // (written out afresh in the one form the writer reads and moves, whatever the file's own:
  // attributes in another order, another prefix for DrawingML, a length in inches; coordinators #231)
  const EMU = 12700;
  const off = kid(xf, 'off')!, ext = kid(xf, 'ext')!;
  const n = (e: Element, a: string) => emuOf(e.getAttribute(a)) || 0;
  let [x, y, cx, cy] = [n(off, 'x'), n(off, 'y'), n(ext, 'cx'), n(ext, 'cy')];
  if (t && (t.sx !== 1 || t.sy !== 1 || t.tx !== 0 || t.ty !== 0)) {
    // (through the groups it is in)
    [x, y, cx, cy] = [t.tx * EMU + t.sx * x, t.ty * EMU + t.sy * y, t.sx * cx, t.sy * cy];
  }
  const rot = Math.round(Number(xf.getAttribute('rot') ?? 0)) || 0;
  const on = (a: string) => ['1', 'true'].includes(xf.getAttribute(a) ?? '');
  // (its bodyPr with a: too, so a box that grows with its text, a:spAutoFit, is still found to)
  const k: FrameKept = { xf: xfrmXml(x, y, cx, cy, rot, on('flipH'), on('flipV')), bp: xmlAsA(soundBody(bp)), ...(c.ph ? { ph: c.ph } : {}), x: c.x, y: c.y, wrap: c.wrap ?? null, boxH: c.boxH ?? null, fit: c.fit ?? null, dir: c.dir ?? null, rot: c.rot ?? null, t: textSig(c), t2: spacingSig(c), cols: c.cols ?? null, colGap: c.colGap ?? null, ...(c.inBox ? { d: c.inBox.dy, in: inBoxSig(c.inBox) } : !c.ph && c.boxH !== undefined ? { d: inBoxDy(c, { l: 0, t: 0, r: 0, b: 0 }, undefined, 18) } : {}) };
  return JSON.stringify(k);
}

const near = (a: number | null | undefined, b: number | null | undefined) => (a ?? null) === null ? (b ?? null) === null : (b ?? null) !== null && Math.abs(a! - b!) < 0.01;

/** A text box's size from its text, in points: the height of its lines, its widest line and where its first line's top is. */
export type TextFit = { h: number; w: number; top: number; free?: () => { h: number; w: number } };

/** Do two boxes' texts have the same margins? */
const sameRoom = (a: BoxText, b: BoxText): boolean => near(a.l, b.l) && near(a.t, b.t) && near(a.r, b.r) && near(a.b, b.b);

/**
 * A text box whose text was only put at the top, in the middle or at the bottom of it here (Align
 * Text) since its frame was kept: the frame with that anchor, its margins and the rest as they were.
 * Null when more than that changed.
 */
function alignedHere(c: Caption, k: FrameKept): { c: Caption; k: FrameKept } | null {
  const now = c.inBox;
  if (!now) return null;
  const bp = k.bp.replace(/^<a:bodyPr\b([^>]*?)(\/?)>/, (_, at: string, end: string) => `<a:bodyPr${at.replace(/\sanchor="[^"]*"/g, '')} anchor="${now.anchor ?? 't'}"${end}>`);
  if (k.in !== undefined) {
    let room: unknown;
    try { room = JSON.parse(k.in); } catch { return null; }
    if (!Array.isArray(room)) return null;
    const [l, t, r, b] = room as [number, number, number, number];
    return sameRoom(now, { l, t, r, b }) ? { c, k: { ...k, bp, in: inBoxSig(now) } } : null;
  }
  // (one read at the top of its box, inside the margins its frame has: where the box's top left corner,
  // inside them, was and is, in place of where the text starts)
  if (c.ph || !sameRoom(now, { l: 0, t: 0, r: 0, b: 0 })) return null;
  // (how far down it its text started is kept: frameNow takes the move off along the box's own side)
  if (k.d !== undefined) return { c, k: { ...k, bp } };
  // (a frame kept by an earlier version: from the frame and its margins)
  if (c.dir) return null;
  const m = /<a:off x="(-?\d+)" y="(-?\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"/.exec(k.xf);
  if (!m || /\sflip[HV]="(1|true)"/.test(k.xf)) return null;
  const [x, y, w, h] = m.slice(1).map((v) => Number(v) / 12700);
  const ins = (n: 'lIns' | 'tIns', d: number) => Number((n === 'lIns' ? /\slIns="(-?\d+)"/ : /\stIns="(-?\d+)"/).exec(k.bp)?.[1] ?? d) / 12700;
  const rot = c.rot ?? 0, a = (rot * Math.PI) / 180;
  const top = y + ins('tIns', 45720);
  const was = rot ? turnAbout({ x: x + ins('lIns', 91440), y: top }, { x: x + w / 2, y: y + h / 2 }, rot) : { x: k.x, y: top };
  return { c: { ...c, x: c.x + now.dy * Math.sin(a), y: c.y - now.dy * Math.cos(a) }, k: { ...k, bp, x: was.x, y: was.y } };
}

/** A kept element that isn't written the way this program writes them, written so. */
function plainForm(x: string): string {
  if (!/'|\s=|=\s|^\s/.test(x)) return x;
  const el = parseNoDoctype(`<x xmlns:a="${NS_DML}" xmlns:r="${NS_R}">${x}</x>`).documentElement.firstElementChild;
  return el ? xmlOf(el) : x;
}

/**
 * The frame kept for a text box, moved as far as its text was moved here (in EMU, `emu` turning
 * points into them), while its fit, direction and turn are as read; else null. A box made wider
 * or taller here keeps its anchor, margins and AutoFit, as resizing it in PowerPoint does, its
 * extent changed by as much. A box that grows with its text (spAutoFit, "Resize shape to fit
 * text") whose text or its look was changed here is fitted to the text as laid out here, its top
 * where the text starts here and, when it doesn't wrap, its width the text's (`fit`: the text's
 * height, widest line and top, in points; `free` the same laid out on one line per paragraph, for
 * a box the file says doesn't wrap), as PowerPoint fits it when the text is typed there; a box
 * that doesn't wrap grows from its text's alignment side (centred: both sides, right: leftward).
 * Turned boxes and text running up or down (review F2b-R02) are sized in the text's own frame (the
 * file's the other way round for vertical text, as pptx-read reads it) and placed so that
 * PowerPoint, turning the frame about its middle, puts the text's start where it is here: the
 * writer's own step for turned text (turnAbout). A box whose size and text are as read is written
 * exactly as read.
 */
export function frameNow(c: Caption, emu: (pt: number) => number, fit?: TextFit): { xfrm: string; bodyPr: string; dx: number; dy: number } | null {
  if (!c.pbox) return null;
  let k: FrameKept;
  try { k = JSON.parse(c.pbox) as FrameKept; } catch { return null; }
  // (a damaged tag's frame, that can't be written back as it is: placed afresh)
  if (!k || !fits(k.xf, { names: XFRM }) || !fits(k.bp, { names: BODY_PR }) || !k.xf || !k.bp || !placed(k)) return null;
  // (a changed tag's may be in single quotes, or have spaces round the =: in the form read here first, else a setting put in here would be there twice)
  k = { ...k, xf: plainForm(k.xf), bp: plainForm(k.bp) };
  // (a placeholder's frame only for the same placeholder: pasted as a text box, or the other way, it is placed afresh)
  if ((c.ph ?? null) !== (k.ph ?? null)) return null;
  if ((c.fit ?? null) !== k.fit || (c.dir ?? null) !== k.dir || !near(c.rot, k.rot)) return null;
  // (its layout's margins or anchor since, not the frame's own: placed afresh; one kept before these were is as it was)
  if (inBoxSig(c.inBox) !== k.in) {
    const got = alignedHere(c, k);
    if (!got) return null;
    ({ c, k } = got);
  }
  if (c.inBox && k.d !== undefined && Math.abs(c.inBox.dy - k.d) > 1e-6) {
    // (its text put further down or up in its box since it was read: the box hasn't moved by that)
    const a = ((c.rot ?? 0) * Math.PI) / 180, by = c.inBox.dy - k.d;
    c = { ...c, x: c.x + by * Math.sin(a), y: c.y - by * Math.cos(a) };
  }
  // (a move under a hundredth of a point is the rounding of where the text was saved, read back: none)
  const still = (d: number) => (Math.abs(d) < 0.01 ? 0 : d);
  const dx = still(c.x - k.x), dy = still(c.y - k.y);
  // (a frame kept by an earlier version as the file had it: in the form read here first)
  let xfrm = canonicalXfrm(k.xf).replace(/<a:off x="(-?\d+)" y="(-?\d+)"/, (_, x: string, y: string) => `<a:off x="${Number(x) + emu(dx)}" y="${Number(y) + emu(dy)}"`);
  const resized = !near(c.wrap, k.wrap) || !near(c.boxH, k.boxH);
  // (a box that didn't wrap, or now doesn't: made afresh)
  if (resized && (k.wrap === null || c.wrap === undefined)) return null;
  // (one whose text doesn't wrap there is as wide as the file says, not as the text's room here: made narrower or wider here, it is a box of that width)
  const wrapped = /\bwrap="none"/.test(k.bp) && !near(c.wrap, k.wrap);
  if (wrapped) k = { ...k, bp: k.bp.replace(/\bwrap="none"/, 'wrap="square"') };
  // (columns changed here: the kept bodyPr says so, its other settings as read)
  if (k.cols !== undefined && ((c.cols ?? null) !== k.cols || (c.colGap ?? null) !== (k.colGap ?? null))) k = { ...k, bp: withColumns(k.bp, c, emu) };
  const autoFit = /<a:spAutoFit\b/.test(k.bp);
  const refit = !!fit && autoFit && ((k.t !== undefined && k.t !== textSig(c)) || (k.t2 !== undefined && k.t2 !== spacingSig(c)));
  if (!resized && !refit) return { xfrm, bodyPr: k.bp, dx, dy };
  const m = /<a:off x="(-?\d+)" y="(-?\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"/.exec(xfrm);
  if (!m) return { xfrm, bodyPr: k.bp, dx, dy };
  const [x, y, cx, cy] = m.slice(1).map(Number);
  const ins = (n: string, d: number) => {
    const v = emuOf(new RegExp(` ${n}="([^"]+)"`).exec(k.bp)?.[1] ?? d);
    return Number.isFinite(v) ? v : d;
  };
  const tIns = ins('tIns', 45720), bIns = ins('bIns', 45720), lIns = ins('lIns', 91440), lr = lIns + ins('rIns', 91440);
  // the text's frame: the file's, the other way round for vertical text, about the same middle
  const vertical = !!c.dir, rot = c.rot ?? 0;
  const w0 = vertical ? cy : cx, h0 = vertical ? cx : cy;
  const mid = { x: x + cx / 2, y: y + cy / 2 };
  const at = { x: emu(c.x), y: emu(c.y) };
  // its corner in the text's own coordinates, where the text is laid out unturned at its start
  // (PowerPoint turns the frame about its middle, this program the text about its start)
  const back = turnAbout(mid, at, -rot);
  let fx = mid.x - w0 / 2 + back.x - mid.x, fy = mid.y - h0 / 2 + back.y - mid.y;
  let w1 = w0, h1 = h0;
  if (resized) {
    w1 = wrapped ? Math.max(1, emu(c.wrap!) + lr) : Math.max(1, w0 + emu(c.wrap! - k.wrap!));
    if (wrapped) fx = at.x - lIns;
    // (one that grows with its text and was made only wider or narrower is fitted to it again, as PowerPoint does)
    if (k.boxH !== null && c.boxH !== undefined && !(fit && autoFit && near(c.boxH, k.boxH))) h1 = h0 + emu(c.boxH - k.boxH);
    else if (fit && autoFit) {
      h1 = emu(fit.h) + tIns + bIns;
      // (fitted from where its text starts: at the middle or bottom of a box that was taller than it, that is not the box's old top)
      if (/\banchor="(ctr|b)"/.test(k.bp)) fy = emu(fit.top) - tIns;
    }
  }
  if (refit) {
    const none = /\bwrap="none"/.test(k.bp);
    const size = none && fit!.free ? fit!.free() : fit!;
    if (none || k.wrap === null) {
      const w = Math.max(1, emu(size.w) + lr);
      if (none) fx += c.justify === 'center' ? (w1 - w) / 2 : c.justify === 'right' ? w1 - w : 0;
      w1 = w;
    }
    h1 = emu(size.h) + tIns + bIns;
    fy = emu(fit!.top) - tIns;
  }
  h1 = Math.max(1, h1);
  // back to the file's frame: its middle where turning puts the text's frame's middle
  const to = turnAbout({ x: fx + w1 / 2, y: fy + h1 / 2 }, at, rot);
  const cx1 = Math.round(vertical ? h1 : w1), cy1 = Math.round(vertical ? w1 : h1);
  xfrm = xfrm.replace(m[0], `<a:off x="${Math.round(to.x - cx1 / 2)}" y="${Math.round(to.y - cy1 / 2)}"/><a:ext cx="${cx1}" cy="${cy1}"`);
  return { xfrm, bodyPr: k.bp, dx, dy };
}
