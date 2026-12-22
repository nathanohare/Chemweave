// Ink made in Word, PowerPoint and Excel (InkML, W3C Recommendation 20 September 2011, in a part of
// the file): its strokes, in points, with their pen's color, width and transparency.

import type { Vec } from '../geom';
import { HIGHLIGHT_CLEAR, inkShape, inkTag, type InkLook } from '../design/ink';
import { INK_WIDEST } from '../design/geo';
import { hashOf } from '../text/hash';
import { descendants } from './xml';
import { NS as OFFICE, kid, partKey, rAttr, xmlAttr, type Package, type PackageReader } from './ooxml';
import { withoutDoctype } from './xml';

const NS = OFFICE.inkml;
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
/** More points, or lines, in one part than days of writing: a damaged or hostile file's. */
const MOST_POINTS = 200_000, MOST_LINES = 10_000;
/** The same for a whole file, each showing of an ink part counted. */
const FILE_POINTS = 2_000_000, FILE_LINES = 40_000;
/** Farther than any page or sheet reaches, in points. */
const FAR = 1e6;

export interface InkmlStroke { pts: Vec[]; look: InkLook; highlighter: boolean }

/** Points to each unit of length InkML names (6.1.1). */
const PER: Readonly<Record<string, number>> = { m: 7200 / 2.54, cm: 72 / 2.54, mm: 7.2 / 2.54, in: 72, pt: 1, pc: 12 };
const per = (unit: string | null): number => (unit !== null && Object.hasOwn(PER, unit) ? PER[unit] : 0);

/**
 * The numbers of a trace: each channel's value at each point (InkML 3.2.1). A value is explicit
 * ("!", as each channel starts), a difference from the one before (') or a difference of differences
 * ("), and its mark goes on to the points after; "*" is the last value (or difference) again.
 * [] for a line that is damaged, has a point of fewer than `least` values, or has more than `room` points.
 */
export function traceValues(text: string, channels: number, room = MOST_POINTS, least = 1): number[][] {
  const out: number[][] = [];
  const mode = Array<string>(channels).fill('!'), val = Array<number>(channels).fill(0), by = Array<number>(channels).fill(0), more = Array<number>(channels).fill(0);
  const token = /([!'"]?)\s*(-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d{1,3})?|-?#[0-9a-fA-F]+|[*?TF])/y;
  for (let at = 0; at < text.length;) {
    let c = 0;
    for (; ; c++) { // bounded: each value takes at least one character of the text
      while (at < text.length && /\s/.test(text[at])) at++;
      token.lastIndex = at;
      const m = token.exec(text);
      if (!m) break;
      at = token.lastIndex;
      if (c >= channels) continue;
      if (m[1]) mode[c] = m[1];
      if (m[2] === '?' || m[2] === 'T' || m[2] === 'F') continue;
      const n = m[2] === '*' ? null : m[2].includes('#') ? parseInt(m[2].replace('#', ''), 16) : Number(m[2]);
      if (mode[c] === '!') { const was = val[c]; val[c] = n ?? was; by[c] = val[c] - was; more[c] = 0; } else {
        if (mode[c] === "'") { by[c] = n ?? by[c]; more[c] = 0; } else { more[c] = n ?? more[c]; by[c] += more[c]; }
        val[c] += by[c];
      }
    }
    if (c) out.push([...val]);
    if ((c && c < least) || out.length > room) return [];
    while (at < text.length && /\s/.test(text[at])) at++;
    // (the points are told apart by commas; anything else is damage)
    if (at < text.length && text[at] !== ',') return [];
    at++;
  }
  return out;
}

interface Channels { x: number; y: number; n: number; kx: number; ky: number }
const attr = (el: Element | null | undefined, name: string) => el?.getAttribute(name) ?? null;
const XML_NS = 'http://www.w3.org/XML/1998/namespace';

/** The strokes of an InkML part, their points in points (1/72 inch) from the ink's own origin; [] for one that can't be read, whole: a line left out would be lost. */
export function readInkml(root: Element | null): InkmlStroke[] {
  if (!root || root.namespaceURI !== NS || root.localName !== 'ink') return [];
  // (what is in the part by name, gone through once)
  const named = new Map<string, Element[]>();
  for (const e of descendants(root)) {
    if (e.namespaceURI !== NS) continue;
    const had = named.get(e.localName);
    if (had) had.push(e); else named.set(e.localName, [e]);
  }
  // (many contexts may name one source: what is in it is looked for once)
  const inside = new Map<Element, Map<string, Element[]>>();
  const all = (name: string, from: Element = root): Element[] => {
    if (from === root) return named.get(name) ?? [];
    let had = inside.get(from);
    if (!had) inside.set(from, (had = new Map()));
    let els = had.get(name);
    if (!els) had.set(name, (els = [...from.getElementsByTagNameNS(NS, name)]));
    return els;
  };
  const byId = (els: Element[]) => new Map<string, Element>(els.flatMap((e) => { const id = e.getAttributeNS(XML_NS, 'id') ?? e.getAttribute('id'); return id ? [[`#${id}`, e] as const] : []; }));
  const contexts = byId(all('context')), brushes = byId(all('brush')), sources = byId(all('inkSource')), formats = byId(all('traceFormat'));

  const known = new Map<Element | null, Channels | null>();
  const channelsOf = (ctx: Element | null): Channels | null => {
    if (!known.has(ctx)) known.set(ctx, readChannels(ctx));
    return known.get(ctx)!;
  };
  const readChannels = (ctx: Element | null): Channels | null => {
    const source = (ctx && all('inkSource', ctx)[0]) ?? sources.get(attr(ctx, 'inkSourceRef') ?? '') ?? null;
    const format = (ctx && all('traceFormat', ctx)[0]) ?? formats.get(attr(ctx, 'traceFormatRef') ?? '') ?? (source && all('traceFormat', source)[0]) ?? null;
    let of = measured.get(source);
    if (!of) measured.set(source, (of = new Map()));
    if (!of.has(format)) of.set(format, measure(source, format));
    return of.get(format)!;
  };
  const measured = new Map<Element | null, Map<Element | null, Channels | null>>();
  const measure = (source: Element | null, format: Element | null): Channels | null => {
    const chans = format ? all('channel', format) : [];
    const names = chans.length ? chans.map((c) => attr(c, 'name')) : ['X', 'Y'];
    const x = names.indexOf('X'), y = names.indexOf('Y');
    if (x < 0 || y < 0 || names.length > 32) return null;
    // (how many units to a point: its resolution, "1000 1/cm", else the unit its numbers are in)
    const scale = (i: number, name: string) => {
      const p = source ? all('channelProperty', source).find((q) => attr(q, 'channel') === name && attr(q, 'name') === 'resolution') : undefined;
      const res = Number(attr(p, 'value')), unit = /^1\/(\w+)$/.exec(attr(p, 'units') ?? '');
      const k = p && res > 0 && unit ? per(unit[1]) / res : per(attr(chans[i], 'units'));
      return k > 0 && Number.isFinite(k) ? k : PER.cm / 1000;
    };
    return { x, y, n: names.length, kx: scale(x, 'X'), ky: scale(y, 'Y') };
  };
  const pens = new Map<Element | null, { look: InkLook; highlighter: boolean }>();
  const penOf = (brush: Element | null) => {
    const had = pens.get(brush);
    if (had) return had;
    const props = new Map(brush ? all('brushProperty', brush).map((p) => [attr(p, 'name'), p]) : []);
    // (in a unit that is no length here, it is no width: the usual one)
    const len = (name: string) => { const p = props.get(name), unit = attr(p, 'units'), v = Number(attr(p, 'value')) * (unit ? per(unit) : PER.cm); return p && Number.isFinite(v) && v > 0 ? v : null; };
    const color = attr(props.get('color'), 'value')?.toLowerCase() ?? '';
    const highlighter = attr(props.get('rasterOp'), 'value') === 'maskPen';
    // (0 to 255, 255 not seen at all; a highlighter's ink is multiplied with what is under it instead)
    const t = Number(attr(props.get('transparency'), 'value') ?? 0);
    const transparency = Number.isFinite(t) && t > 0 ? Math.round((Math.min(255, t) / 255) * 100) / 100 : highlighter ? HIGHLIGHT_CLEAR : 0;
    const width = Math.max(0.1, Math.min(INK_WIDEST, Math.max(len('width') ?? 0, len('height') ?? 0) || PER.cm * 0.053));
    const pen = { look: { color: /^#[0-9a-f]{6}$/.test(color) ? color : '#000000', width, transparency }, highlighter };
    pens.set(brush, pen);
    return pen;
  };

  let room = MOST_POINTS;
  const usual = all('context')[0] ?? null, traces = all('trace'), out: InkmlStroke[] = [];
  if (traces.length > MOST_LINES) return [];
  // (a trace among the definitions, or in a group there, is a pattern for others, not a line on the page)
  const patterns = new Set(all('definitions').flatMap((d) => all('trace', d)));
  for (const t of traces) {
    // (one with the pen up, or with no point, shows nothing)
    if (patterns.has(t) || attr(t, 'type') === 'penUp' || !t.textContent?.trim()) continue;
    // (a trace in a group takes the group's brush and context where it names none)
    const from = (name: string) => { for (let e: Element | null = t; e && e !== root; e = e.parentElement) { const v = attr(e, name); if (v) return v; } return ''; };
    const ctx = contexts.get(from('contextRef')) ?? usual, ch = channelsOf(ctx);
    const pts = !ch ? [] : traceValues(t.textContent, ch.n, room, Math.max(ch.x, ch.y) + 1).map((v) => ({ x: v[ch.x] * ch.kx, y: v[ch.y] * ch.ky }));
    room -= pts.length;
    if (!pts.length || pts.some((p) => !(Math.abs(p.x) < FAR) || !(Math.abs(p.y) < FAR))) return [];
    // (the context's brush, where neither it nor a group round it names one)
    out.push({ pts, ...penOf(brushes.get(from('brushRef')) ?? brushes.get(attr(ctx, 'brushRef') ?? '') ?? (ctx && all('brush', ctx)[0]) ?? null) });
  }
  return out;
}

// ---------------------------------------------------------------- an Office ink object

/** The relationship and content type of an ink part ([MS-ODRAWXML] 2.1.4). */
export const REL_INK = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml';
export const CT_INK = 'application/inkml+xml';

/** The place Office gives an ink object, in points: its size, then its turn (degrees clockwise) and flips. */
export interface InkBox { w: number; h: number; rot?: number; flipH?: boolean; flipV?: boolean; /** Its alt text and title. */ descr?: string; title?: string; /** Its name, where it was given one (not Office's own "Ink 5"). */ name?: string }
/** A line of ink as it is kept here (the id holding its points, its place from its object's corner, its look). */
export interface InkPiece { geo: string; x: number; y: number; w: number; h: number; color: string; transparency: number }
/** An ink object of Office's as its file had it. */
export interface OfficeInk { xml: string; box: InkBox; pieces: (InkPiece & { highlighter: boolean })[] }

/**
 * The ink objects read from Office files: an ink object holds more than its lines here do (the pen's
 * pressure, when each point was drawn), so while its lines are still as they were read it is saved as
 * the file had it. Each of its lines says which object it is of, and which line of it, at the end of
 * its id (inkTag). Kept for as long as the program runs, the oldest let go past a limit; without its
 * object, a line is saved as any line of ink is.
 */
const kept = new Map<string, OfficeInk>();
let keptSize = 0;
const MOST_KEPT = 100_000_000;

function keep(key: string, ink: OfficeInk): void {
  if (kept.has(key)) return;
  kept.set(key, ink);
  keptSize += ink.xml.length;
  for (const [k, old] of kept) {
    if (keptSize <= MOST_KEPT || k === key) break;
    kept.delete(k);
    keptSize -= old.xml.length;
  }
}
/** An ink part, read once however many places show it. */
interface InkPart { strokes: InkmlStroke[]; xml: string; hash: string; points: number }
function inkPart(root: Element | null, text: string | null): InkPart | null {
  const strokes = text ? readInkml(root) : [];
  if (!strokes.length) return null;
  const xml = HEAD + withoutDoctype(text!).replace(/^\s*<\?xml[^>]*\?>\s*/, '');
  return { strokes, xml, hash: hashOf(xml), points: strokes.reduce((n, s) => n + s.pts.length, 0) };
}

/** An ink part shown in `box`, as lines of ink; null for one that can't be read (its picture is then what there is). */
export const readOfficeInk = (root: Element | null, text: string | null, box: InkBox): OfficeInk | null => placeInk(inkPart(root, text), box);

function placeInk(part: InkPart | null, given: InkBox): OfficeInk | null {
  // (a turn that is no number is none, and one of many times round is what is left of it)
  const { rot: turn, ...rest } = given, rot = (turn ?? 0) % 360, box: InkBox = rot ? { ...rest, rot } : rest;
  if (!part || !(box.w >= 0 && box.w < FAR) || !(box.h >= 0 && box.h < FAR)) return null;
  const { strokes, xml } = part;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const s of strokes) for (const p of s.pts) { x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y); x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y); }
  // (a line straight across or down, and a dot, has a side of no length, which is never stretched)
  const scale = (size: number, len: number) => (len > 0.1 && size > 0 ? size / len : 1);
  const kx = scale(box.w, x2 - x1), ky = scale(box.h, y2 - y1);
  const a = ((box.rot ?? 0) * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a), mx = box.w / 2, my = box.h / 2;
  const at = (p: Vec): Vec => {
    const x = (p.x - x1) * kx - mx, y = (p.y - y1) * ky - my, fx = box.flipH ? -x : x, fy = box.flipV ? -y : y;
    return { x: mx + fx * c - fy * sn, y: my + fx * sn + fy * c };
  };
  const key = `${part.hash}.${hashOf(JSON.stringify(box))}`;
  const pieces = strokes.map(({ pts, look, highlighter }, k) => {
    const s = inkShape({ tool: highlighter ? 'highlighter' : 'pen', ...look, pts: pts.map(at) })!;
    return { geo: `${s.geo!}:${key}/${k}`, x: s.x1, y: s.y1, w: s.x2 - s.x1, h: s.y2 - s.y1, color: look.color, transparency: look.transparency, highlighter };
  });
  const ink = { xml, box, pieces };
  keep(key, ink);
  return ink;
}

/** What is read of a file's ink: each part, each element showing one, and how much more is taken. */
const files = new WeakMap<PackageReader, { parts: Map<string, InkPart | null>; shown: WeakMap<Element, OfficeInk>; points: number; lines: number }>();

/** The ink object a drawing element of Office's (contentPart) in part `from` of a file shows in `box`; null for anything else such an element holds, a damaged one, or one of more than `most` lines. */
export function contentPartInk(pkg: PackageReader, from: string, el: Element, box: InkBox, most = Infinity): OfficeInk | null {
  let file = files.get(pkg);
  if (!file) files.set(pkg, (file = { parts: new Map(), shown: new WeakMap(), points: FILE_POINTS, lines: FILE_LINES }));
  const had = file.shown.get(el);
  if (had && had.box.w === box.w && had.box.h === box.h) return had;
  const rel = pkg.rels(from).get(rAttr(el, 'id') ?? '');
  // (nothing more is read once as much as a file may show has been)
  if (!rel || rel.external || file.points <= 0 || file.lines <= 0) return null;
  try {
    // (one part, however each place that shows it writes its name; one that can't be read is not tried again)
    const key = partKey(rel.target);
    let part = file.parts.get(key);
    if (part === undefined) {
      file.parts.set(key, null);
      file.parts.set(key, (part = inkPart(pkg.xml(rel.target)?.documentElement ?? null, pkg.text(rel.target))));
    }
    if (!part || part.strokes.length > most || part.points > file.points || part.strokes.length > file.lines) return null;
    const about = kid(el, 'nvContentPartPr', 'cNvPr'), said = (name: 'descr' | 'title') => { const v = about?.getAttribute(name); return v ? { [name]: v } : {}; };
    const name = about?.getAttribute('name')?.trim();
    const ink = placeInk(part, { ...box, ...said('descr'), ...said('title'), ...(name && !/^Ink \d+$/.test(name) ? { name } : {}) });
    if (!ink) return null;
    file.points -= part.points;
    file.lines -= part.strokes.length;
    file.shown.set(el, ink);
    return ink;
  } catch {
    return null;
  }
}

/** The contentPart that is all an mc:AlternateContent's choice shows, if one is: on its own, or as a floating drawing of Word's (not one inside a text box, a group or a canvas, which is only a part of the choice). */
export function inkChoice(alternate: Element): Element | null {
  for (const c of alternate.children) {
    const only = c.localName === 'Choice' && c.childElementCount === 1 ? c.firstElementChild! : null;
    const part = only?.localName === 'drawing' ? kid(only, 'anchor', 'graphic', 'graphicData', 'contentPart') : only;
    if (part?.localName === 'contentPart') return part;
  }
  return null;
}

/** An ink object's alt text and title, as attributes of what names it. */
export const inkAlt = (box: InkBox): string => (['descr', 'title'] as const).map((k) => (box[k] ? ` ${k}="${xmlAttr(box[k]!)}"` : '')).join('');

/** The ink parts of a file being written: the last one's number, each ink's part, and how much of them is copies. */
const written = new WeakMap<Package, { n: number; parts: Map<string, number>; copies: number }>();
/** How much of a saved file may be copies of ink it has already (a copied ink object gets a part of its own, as Office gives it, until then). */
const MOST_COPIES = 4_000_000;

/** Adds an ink part to a file being written, in the folder Office keeps them in (`ppt`, `word`, `xl`), related from `from`; gives the relationship's id. */
export function addInkPart(pkg: Package, folder: string, from: string, ink: OfficeInk): string {
  let file = written.get(pkg);
  if (!file) written.set(pkg, (file = { n: 0, parts: new Map(), copies: 0 }));
  const had = file.parts.get(ink.xml);
  let n = had ?? 0;
  if (had !== undefined) file.copies += ink.xml.length;
  if (had === undefined || file.copies <= MOST_COPIES) {
    n = file.n + 1;
    while (pkg.has(`${folder}/ink/ink${n}.xml`)) n++; // bounded: by the ink parts there
    file.n = n;
    file.parts.set(ink.xml, n);
    pkg.add(`${folder}/ink/ink${n}.xml`, ink.xml, CT_INK);
  }
  return pkg.relate(from, REL_INK, `${from.startsWith(`${folder}/`) && from.indexOf('/', folder.length + 1) < 0 ? '' : '../'}ink/ink${n}.xml`);
}

/** An ink object still as it was read: where its lines are in the list given, each at its own number, and its box's corner. */
export interface KeptInk { ink: OfficeInk; lines: number[]; x: number; y: number }

/**
 * The Office ink objects that are still whole among things on a page (null for anything but a line of
 * ink with nothing Office's own ink has no place for): every line of one there, none erased, moved
 * apart, resized or given another look. They may be moved as a whole, or copied.
 */
export function keptInks(pieces: (InkPiece | null)[]): KeptInk[] {
  const sets = new Map<string, number[][]>();
  pieces.forEach((p, i) => {
    const tag = p && inkTag(p.geo), ink = tag && kept.get(tag.key);
    if (!ink || ink.pieces[tag.k]?.geo !== p!.geo) return;
    // (a second line with one number is of a copy)
    let of = sets.get(tag.key);
    if (!of) sets.set(tag.key, (of = [[]]));
    let set = of[of.length - 1];
    if (set[tag.k] !== undefined) of.push((set = []));
    set[tag.k] = i;
  });
  const near = (a: number, b: number) => Math.abs(a - b) < 0.15, out: KeptInk[] = [];
  for (const [key, of] of sets) {
    const ink = kept.get(key)!;
    for (const lines of of) {
      if (lines[0] === undefined) continue;
      const first = pieces[lines[0]]!, x = first.x - ink.pieces[0].x, y = first.y - ink.pieces[0].y;
      const same = ink.pieces.every((p, k) => {
        const q = pieces[lines[k]];
        return !!q && q.color.toLowerCase() === p.color && Math.abs(q.transparency - p.transparency) < 0.005 && near(q.x - x, p.x) && near(q.y - y, p.y) && near(q.w, p.w) && near(q.h, p.h);
      });
      if (same) out.push({ ink, lines, x, y });
    }
  }
  return out;
}

/** The same, for things written in the order given: each object by the place of its first line, its lines one after another there. */
export function keptInksInOrder(pieces: (InkPiece | null)[]): Map<number, KeptInk> {
  return new Map(keptInks(pieces).filter((k) => k.lines.every((at, i) => at === k.lines[0] + i)).map((k) => [k.lines[0], k]));
}

/** An ink object's place as DrawingML's a:xfrm holds it, under the name (`tag`) each program gives it; x and y in points. */
export function inkXfrmXml(tag: string, box: InkBox, x: number, y: number): string {
  const e = (pt: number) => Math.round(pt * 12700);
  return `<${tag}${box.rot ? ` rot="${Math.round(box.rot * 60000)}"` : ''}${box.flipH ? ' flipH="1"' : ''}${box.flipV ? ' flipV="1"' : ''}><a:off xmlns:a="${OFFICE.a}" x="${e(x)}" y="${e(y)}"/><a:ext xmlns:a="${OFFICE.a}" cx="${Math.max(360, e(box.w))}" cy="${Math.max(360, e(box.h))}"/></${tag}>`;
}
