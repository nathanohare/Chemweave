// Table styles, cell borders and cell margins in Word files: a style as Word's own table style
// in styles.xml (w:style w:type="table", with a w:tblStylePr for each part it formats; ECMA-376
// part 1, 17.7.6), a table's choice of parts as w:tblLook, lines as w:tblBorders and
// w:tcBorders, and margins as w:tblCellMar and w:tcMar. Also a table's place and size as Word
// keeps them: a floating table's w:tblpPr, its w:tblW, and each row's w:trHeight.

import type { BorderLine, BorderSide, CellBorders, CellMargins, RowHeight, TableData, TableFloat, TableLook } from '../model';
import { kid, kids } from './ooxml';
import { xmlChars } from './xml';
import { twips } from './docx-base';
import { coveringCell } from '../table';
import { DEFAULT_LOOK, PART_ORDER, partTakesOff, resolveTable, type PartName, type StyleEdge, type StylePart, type TableStyleDef } from '../document/table-styles';

const hex6 = (c: string): string => {
  const s = c.startsWith('#') ? c.slice(1) : c;
  // (#RRGGBBAA: its color without the opacity, which Word's borders and shading don't take)
  return /^[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(s) ? s.slice(0, 6).toUpperCase() : /^[0-9a-f]{3}$/i.test(s) ? `${s[0]}${s[0]}${s[1]}${s[1]}${s[2]}${s[2]}`.toUpperCase() : '000000';
};
const EDGE_ORDER: StyleEdge[] = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'];
const WORD_LINE: Record<BorderLine['style'], string> = { none: 'nil', single: 'single', double: 'double', dotted: 'dotted', dashed: 'dashed' };

/** Word's line kinds (ECMA-376 Part 1 §17.18.2 ST_Border) for paragraph and table lines (not its page border art). */
const WORD_KINDS = new Set(['single', 'thick', 'double', 'dotted', 'dashed', 'dotDash', 'dotDotDash', 'triple', 'thinThickSmallGap', 'thickThinSmallGap', 'thinThickThinSmallGap', 'thinThickMediumGap', 'thickThinMediumGap', 'thinThickThinMediumGap', 'thinThickLargeGap', 'thickThinLargeGap', 'thinThickThinLargeGap', 'wave', 'doubleWave', 'dashSmallGap', 'dashDotStroked', 'threeDEmboss', 'threeDEngrave', 'outset', 'inset']);

/** The line kind Word is given for a line: its own (while still drawn as read), else ours. */
export function wordKind(b: BorderLine): string {
  if (b.style === 'none') return 'nil';
  return typeof b.word === 'string' && WORD_KINDS.has(b.word) && lineStyleOf(b.word) === b.style ? b.word : WORD_LINE[b.style];
}

/** How a Word line kind (ST_Border) is drawn here. */
export function lineStyleOf(v: string): BorderLine['style'] {
  return /double|triple|thinThick|thickThin/i.test(v) ? 'double' : /dot(?!Dash)/i.test(v) && !/dash/i.test(v) ? 'dotted' : /dash/i.test(v) ? 'dashed' : 'single';
}

/** One border element (w:top…): Word's line kind (its own, while still drawn as read), its width in eighths of a point, and its colour. */
export function borderXml(name: string, b: BorderLine): string {
  if (b.style === 'none') return `<w:${name} w:val="nil"/>`;
  return `<w:${name} w:val="${wordKind(b)}" w:sz="${Math.max(2, Math.round(b.w * 8))}" w:space="0" w:color="${hex6(b.color)}"/>`;
}

export function bordersXml(wrap: string, sides: Partial<Record<StyleEdge, BorderLine>> | undefined): string {
  if (!sides) return '';
  const inner = EDGE_ORDER.filter((e) => sides[e]).map((e) => borderXml(e, sides[e]!)).join('');
  return inner ? `<w:${wrap}>${inner}</w:${wrap}>` : '';
}

/** Margins as w:tblCellMar or w:tcMar (only the sides given). */
export function marginsXml(wrap: string, m: Partial<CellMargins>): string {
  const order: [keyof CellMargins, string][] = [['top', 'top'], ['left', 'left'], ['bottom', 'bottom'], ['right', 'right']];
  const inner = order.filter(([k]) => m[k] !== undefined).map(([k, n]) => `<w:${n} w:w="${twips(m[k]!)}" w:type="dxa"/>`).join('');
  return inner ? `<w:${wrap}>${inner}</w:${wrap}>` : '';
}

/** The parts a table picks out, as Word's w:tblLook (both the attributes and the older bit mask). */
/** The Table Style Options written for a table with no style and none of its own: every part off. */
export const PLAIN_LOOK = '<w:tblLook w:val="0600" w:firstRow="0" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="1" w:noVBand="1"/>';

export function lookXml(t: TableData): string {
  const l = { ...DEFAULT_LOOK, ...t.look };
  const bits = (l.header ? 0x20 : 0) | (l.total ? 0x40 : 0) | (l.firstCol ? 0x80 : 0) | (l.lastCol ? 0x100 : 0) | (l.bandRows ? 0 : 0x200) | (l.bandCols ? 0 : 0x400);
  const b = (v: boolean) => (v ? '1' : '0');
  return `<w:tblLook w:val="${bits.toString(16).toUpperCase().padStart(4, '0')}" w:firstRow="${b(l.header)}" w:lastRow="${b(l.total)}" w:firstColumn="${b(l.firstCol)}" w:lastColumn="${b(l.lastCol)}" w:noHBand="${b(!l.bandRows)}" w:noVBand="${b(!l.bandCols)}"/>`;
}

const PART_TYPE: Record<Exclude<PartName, 'whole'>, string> = {
  firstRow: 'firstRow', lastRow: 'lastRow', firstCol: 'firstCol', lastCol: 'lastCol', band1H: 'band1Horz', band2H: 'band2Horz', band1V: 'band1Vert', band2V: 'band2Vert',
};

function rPr(p: StylePart): string {
  const out: string[] = [];
  if (p.bold !== undefined) out.push(p.bold ? '<w:b/><w:bCs/>' : '<w:b w:val="0"/><w:bCs w:val="0"/>');
  if (p.italic !== undefined) out.push(p.italic ? '<w:i/><w:iCs/>' : '<w:i w:val="0"/><w:iCs w:val="0"/>');
  if (p.color) out.push(`<w:color w:val="${hex6(p.color)}"/>`);
  return out.length ? `<w:rPr>${out.join('')}</w:rPr>` : '';
}

const shd = (fill: string | undefined) => (fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${hex6(fill)}"/>` : '');

/** A table style as Word's own, for styles.xml. */
export function tableStyleXml(def: TableStyleDef): string {
  const whole = def.parts.whole ?? {};
  const out: string[] = [
    `<w:style w:type="table" w:styleId="${escapeXml(def.id)}"><w:name w:val="${escapeXml(def.name)}"/>${def.id === 'TableNormal' ? '' : '<w:basedOn w:val="TableNormal"/>'}<w:uiPriority w:val="${def.group === 'Plain' ? 40 : 46}"/>`,
    '<w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>',
    rPr(whole),
    `<w:tblPr><w:tblStyleRowBandSize w:val="${def.rowBand ?? 1}"/><w:tblStyleColBandSize w:val="${def.colBand ?? 1}"/>${bordersXml('tblBorders', whole.borders)}</w:tblPr>`,
    whole.fill ? `<w:tcPr>${shd(whole.fill)}</w:tcPr>` : '',
  ];
  for (const name of PART_ORDER) {
    if (name === 'whole') continue;
    const p = def.parts[name];
    if (!p) continue;
    const tc = bordersXml('tcBorders', p.borders) + shd(p.fill);
    out.push(`<w:tblStylePr w:type="${PART_TYPE[name]}">${rPr(p)}<w:tblPr/>${tc ? `<w:tcPr>${tc}</w:tcPr>` : ''}</w:tblStylePr>`);
  }
  out.push('</w:style>');
  return out.join('');
}

function escapeXml(s: string): string {
  return xmlChars(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ---------------------------------------------------------------- reading

/** The widest a table or a column of one is in Word, in points: 22 inches. */
export const WORD_WIDEST = 1584;
/** A length no more than that, either way (a damaged file can say anything). */
export const atMost = (v: number): number => Math.max(-WORD_WIDEST, Math.min(WORD_WIDEST, v));
/** The widest line of a border, in points (17.3.4: 96 eighths). */
export const WIDEST_LINE = 12;

type Attr = (el: Element | null | undefined, name?: string) => string | null;

/** A border element read back (null when it isn't a border Word draws, or isn't one at all). */
export function readBorder(el: Element | null, a: Attr): BorderLine | null {
  if (!el) return null;
  const v = (a(el) ?? 'nil').toLowerCase();
  if (v === 'nil' || v === 'none') return { style: 'none', w: 0, color: '#000000' };
  const sz = Number(a(el, 'sz') ?? 4);
  const col = a(el, 'color');
  const color = col && /^[0-9a-f]{6}$/i.test(col) ? `#${col.toLowerCase()}` : '#000000';
  const style = lineStyleOf(v);
  // (Word's own kind, where it isn't one of those)
  const own = a(el) ?? '';
  const word = WORD_KINDS.has(own) && own !== WORD_LINE[style] ? own : undefined;
  return { style, w: Math.min(WIDEST_LINE, Math.max(0.25, (Number.isFinite(sz) ? sz : 4) / 8)), color, ...(word ? { word } : {}) };
}

export function readBorders(el: Element | null, a: Attr): Partial<Record<StyleEdge, BorderLine>> {
  const out: Partial<Record<StyleEdge, BorderLine>> = {};
  for (const c of kids(el)) {
    const name = c.localName === 'start' ? 'left' : c.localName === 'end' ? 'right' : c.localName;
    if (!EDGE_ORDER.includes(name as StyleEdge)) continue;
    const b = readBorder(c, a);
    if (b) out[name as StyleEdge] = b;
  }
  return out;
}

export function readMargins(el: Element | null, a: Attr): Partial<CellMargins> {
  const out: Partial<CellMargins> = {};
  for (const c of kids(el)) {
    const name = c.localName === 'start' ? 'left' : c.localName === 'end' ? 'right' : c.localName;
    if (name !== 'top' && name !== 'bottom' && name !== 'left' && name !== 'right') continue;
    const type = a(c, 'type');
    const w = Number(a(c, 'w'));
    if (!Number.isFinite(w) || (type && type !== 'dxa')) continue;
    out[name] = Math.max(0, atMost(w / 20));
  }
  return out;
}

/** A table's w:tblLook: its attributes, or the older bit mask. */
export function readLook(el: Element | null, a: Attr): TableLook | undefined {
  if (!el) return undefined;
  const at = (n: string) => { const v = a(el, n); return v === null ? undefined : /^(1|true|on)$/i.test(v); };
  const mask = parseInt(a(el) ?? '', 16);
  const bit = (b: number) => (Number.isFinite(mask) ? (mask & b) !== 0 : undefined);
  const header = at('firstRow') ?? bit(0x20), total = at('lastRow') ?? bit(0x40), firstCol = at('firstColumn') ?? bit(0x80), lastCol = at('lastColumn') ?? bit(0x100);
  const noH = at('noHBand') ?? bit(0x200), noV = at('noVBand') ?? bit(0x400);
  const look: TableLook = {};
  if (header !== undefined) look.header = header;
  if (total !== undefined) look.total = total;
  if (firstCol !== undefined) look.firstCol = firstCol;
  if (lastCol !== undefined) look.lastCol = lastCol;
  if (noH !== undefined) look.bandRows = !noH;
  if (noV !== undefined) look.bandCols = !noV;
  return look;
}

const TYPE_PART: Record<string, PartName> = {
  firstRow: 'firstRow', lastRow: 'lastRow', firstCol: 'firstCol', lastCol: 'lastCol', band1Horz: 'band1H', band2Horz: 'band2H', band1Vert: 'band1V', band2Vert: 'band2V',
};

function readPart(rpr: Element | null, tcpr: Element | null, borders: Element | null, a: Attr, on: (el: Element | null) => boolean, fillOf?: (shd: Element | null) => string | null): StylePart {
  const p: StylePart = {};
  const b = kid(rpr, 'b');
  if (b) p.bold = on(b);
  const i = kid(rpr, 'i');
  if (i) p.italic = on(i);
  const col = a(kid(rpr, 'color'));
  if (col && /^[0-9a-f]{6}$/i.test(col)) p.color = `#${col.toLowerCase()}`;
  // (a theme colour (w:themeFill) too, which `fillOf` works out from the document's theme)
  const fill = fillOf ? fillOf(kid(tcpr, 'shd')) : a(kid(tcpr, 'shd'), 'fill');
  if (fill && /^[0-9a-f]{6}$/i.test(fill)) p.fill = `#${fill.toLowerCase()}`;
  const bs = readBorders(borders, a);
  if (Object.keys(bs).length) p.borders = bs;
  return p;
}

/**
 * A Word table style read from styles.xml, its own settings over those of the styles it is
 * based on (`chain`, the first style first, the style itself last).
 */
export function readTableStyle(id: string, name: string, chain: Element[], a: Attr, on: (el: Element | null) => boolean, fillOf?: (shd: Element | null) => string | null): TableStyleDef {
  const parts: TableStyleDef['parts'] = {};
  const mergePart = (k: PartName, p: StylePart) => {
    if (!Object.keys(p).length) return;
    const was = parts[k] ?? {};
    parts[k] = { ...was, ...p, ...(p.borders || was.borders ? { borders: { ...was.borders, ...p.borders } } : {}) };
  };
  // how many rows and columns a band takes (17.7.6.7 tblStyleRowBandSize, 17.7.6.5 tblStyleColBandSize; one unless it says)
  let rowBand = 1, colBand = 1;
  const size = (el: Element, tag: string, was: number) => {
    const v = a(kid(el, 'tblPr', tag));
    return v !== null && /^\d{1,5}$/.test(v) && Number(v) > 0 ? Number(v) : was;
  };
  for (const el of chain) {
    rowBand = size(el, 'tblStyleRowBandSize', rowBand);
    colBand = size(el, 'tblStyleColBandSize', colBand);
    mergePart('whole', readPart(kid(el, 'rPr'), kid(el, 'tcPr'), kid(el, 'tblPr', 'tblBorders') ?? kid(el, 'tcPr', 'tcBorders'), a, on, fillOf));
    for (const sp of kids(el, 'tblStylePr')) {
      const k = TYPE_PART[a(sp, 'type') ?? ''];
      if (!k) continue;
      mergePart(k, readPart(kid(sp, 'rPr'), kid(sp, 'tcPr'), kid(sp, 'tcPr', 'tcBorders') ?? kid(sp, 'tblPr', 'tblBorders'), a, on, fillOf));
    }
  }
  return { id, name, group: 'Custom', parts, ...(rowBand > 1 ? { rowBand } : {}), ...(colBand > 1 ? { colBand } : {}) };
}

/** Does a style do more than draw lines round every cell (shading, text, or parts of its own)? */
export function styleIsRich(def: TableStyleDef): boolean {
  const w = def.parts.whole;
  if (w && (w.fill || w.color || w.bold !== undefined || w.italic !== undefined)) return true;
  return Object.keys(def.parts).some((k) => k !== 'whole' && Object.keys(def.parts[k as PartName] ?? {}).length);
}

/** Two styles that draw the same (to tell a built-in style written here from one changed in Word). */
export function sameStyle(a: TableStyleDef, b: TableStyleDef): boolean {
  return canon(a.parts) === canon(b.parts) && (a.rowBand ?? 1) === (b.rowBand ?? 1) && (a.colBand ?? 1) === (b.colBand ?? 1);
}

function canon(parts: TableStyleDef['parts']): string {
  const out: Record<string, unknown> = {};
  for (const k of [...PART_ORDER].sort()) {
    const p = parts[k];
    if (!p) continue;
    const q: Record<string, unknown> = {};
    if (p.fill) q.fill = p.fill.toLowerCase();
    if (p.color) q.color = p.color.toLowerCase();
    if (p.bold !== undefined) q.bold = p.bold;
    if (p.italic !== undefined) q.italic = p.italic;
    if (p.borders) {
      const bs: Record<string, unknown> = {};
      for (const e of [...EDGE_ORDER].sort()) {
        const b = p.borders[e];
        if (!b) continue;
        bs[e] = b.style === 'none' ? 'none' : `${wordKind(b)}/${Math.round(b.w * 8)}/${b.color.toLowerCase()}`;
      }
      if (Object.keys(bs).length) q.borders = bs;
    }
    if (Object.keys(q).length) out[k] = q;
  }
  return JSON.stringify(out);
}

/**
 * The lines a Word table draws itself (its w:tblBorders and each cell's w:tcBorders), kept as
 * cell borders where they differ from what the table's style (or lines) draws here. On an edge
 * two cells share, a cell's own line wins over the table's, as in Word. `rich`: the table's style, where it picks out parts.
 */
export function keepDirectBorders(t: TableData, table: Partial<Record<StyleEdge, BorderLine>>, cells: (CellBorders | undefined)[][], kept?: Record<string, TableStyleDef>, rich?: TableStyleDef): TableData {
  const n = t.rows.length, m = t.cols.length;
  if (!n || !m) return t;
  const PLAIN = '\u0000whole';
  const base = resolveTable(t, kept);
  // (the lines a style that picks out parts gives without those parts: where they are others, a part has a line of its own, which stays)
  const plain = rich && t.style ? resolveTable({ ...t, style: PLAIN }, { ...kept, [PLAIN]: { ...rich, id: PLAIN, parts: Object.fromEntries(Object.entries(rich.parts).map(([k, p]) => [k, k === 'whole' ? p : { ...p, borders: undefined }])) } }) : null;
  // (and where it has no line there, whether a part takes it off: that "none" stays too)
  const ofPart = (dir: 'h' | 'v', r: number, c: number, near: readonly (readonly [{ r: number; c: number } | undefined, BorderSide])[]) =>
    !!plain && (!same(plain[dir][r][c], base[dir][r][c]) || (!shown(base[dir][r][c]) && near.some(([o, side]) => !!o && partTakesOff(t, rich!, o.r, o.c, side))));
  const shown = (x: BorderLine | null | undefined) => (x && x.style !== 'none' ? x : null);
  const same = (x: BorderLine | null | undefined, y: BorderLine | null | undefined) => {
    const nx = shown(x), ny = shown(y);
    if (!nx || !ny) return !nx && !ny;
    // (and the kind Word draws: a triple line isn't the double one drawn here for it)
    return nx.style === ny.style && wordKind(nx) === wordKind(ny) && Math.abs(nx.w - ny.w) < 0.07 && nx.color.toLowerCase() === ny.color.toLowerCase();
  };
  const ownOf = (r: number, c: number) => { const o = coveringCell(t, r, c); return { o, b: cells[o.r]?.[o.c] }; };
  // the line Word draws on an edge from the two cells' own lines, else the table's
  const effective = (a: BorderLine | undefined, b: BorderLine | undefined, tableLine: BorderLine | undefined): BorderLine | undefined => {
    if (a || b) {
      const sa = shown(a), sb = shown(b);
      if (!sa && !sb) return a ?? b;
      if (!sa) return sb!;
      if (!sb) return sa;
      return sb.w * (sb.style === 'double' ? 3 : 1) > sa.w * (sa.style === 'double' ? 3 : 1) ? sb : sa;
    }
    return tableLine;
  };
  const want = new Map<string, CellBorders>();
  const put = (o: { r: number; c: number }, side: BorderSide, x: BorderLine) => {
    const k = `${o.r},${o.c}`;
    want.set(k, { ...want.get(k), [side]: x });
  };
  for (let r = 0; r <= n; r++) {
    for (let c = 0; c < m; c++) {
      const up = r > 0 ? ownOf(r - 1, c) : null, down = r < n ? ownOf(r, c) : null;
      if (up && down && up.o.r === down.o.r && up.o.c === down.o.c) continue;
      const tableH = r === 0 ? table.top : r === n ? table.bottom : table.insideH, x = effective(up?.b?.bottom, down?.b?.top, tableH);
      if (!x || same(x, base.h[r][c]) || (x === tableH && ofPart('h', r, c, [[up?.o, 'bottom'], [down?.o, 'top']]))) continue;
      if (up) put(up.o, 'bottom', x);
      if (down) put(down.o, 'top', x);
    }
  }
  for (let r = 0; r < n; r++) {
    for (let c = 0; c <= m; c++) {
      const left = c > 0 ? ownOf(r, c - 1) : null, right = c < m ? ownOf(r, c) : null;
      if (left && right && left.o.r === right.o.r && left.o.c === right.o.c) continue;
      const tableV = c === 0 ? table.left : c === m ? table.right : table.insideV, x = effective(left?.b?.right, right?.b?.left, tableV);
      if (!x || same(x, base.v[r][c]) || (x === tableV && ofPart('v', r, c, [[left?.o, 'right'], [right?.o, 'left']]))) continue;
      if (left) put(left.o, 'right', x);
      if (right) put(right.o, 'left', x);
    }
  }
  if (!want.size) return t;
  return {
    ...t,
    rows: t.rows.map((row, r) => row.map((cell, c) => {
      const w = want.get(`${r},${c}`);
      return w ? { ...cell, borders: { ...cell.borders, ...w } } : cell;
    })),
  };
}

// ---------------------------------------------------------------- place, width and row heights

const ANCHORS: readonly string[] = ['text', 'margin', 'page'];
const X_SPECS: readonly string[] = ['left', 'center', 'right', 'inside', 'outside'];
const Y_SPECS: readonly string[] = ['top', 'center', 'bottom', 'inside', 'outside', 'inline'];

/** A measure in twentieths of a point (as Word writes it), in points; undefined when not given. */
function pts(el: Element, name: string, a: Attr): number | undefined {
  const v = parseFloat(a(el, name) ?? '');
  return Number.isFinite(v) ? atMost(v / 20) : undefined;
}

/** A floating table's place (w:tblpPr, ECMA-376 part 1, 17.4.57) and w:tblOverlap; undefined for a table in its line. */
export function readTableFloat(tblPr: Element | null, a: Attr): TableFloat | undefined {
  const el = kid(tblPr, 'tblpPr');
  if (!el) return undefined;
  const f: TableFloat = {};
  const h = a(el, 'horzAnchor'), v = a(el, 'vertAnchor'), xs = a(el, 'tblpXSpec'), ys = a(el, 'tblpYSpec');
  if (h && ANCHORS.includes(h)) f.hFrom = h as TableFloat['hFrom'];
  if (v && ANCHORS.includes(v)) f.vFrom = v as TableFloat['vFrom'];
  if (xs && X_SPECS.includes(xs)) f.xAlign = xs as TableFloat['xAlign'];
  if (ys && Y_SPECS.includes(ys)) f.yAlign = ys as TableFloat['yAlign'];
  const at: [keyof TableFloat, string][] = [['x', 'tblpX'], ['y', 'tblpY'], ['left', 'leftFromText'], ['right', 'rightFromText'], ['top', 'topFromText'], ['bottom', 'bottomFromText']];
  for (const [k, n] of at) {
    const p = pts(el, n, a);
    if (p !== undefined) (f as Record<string, number>)[k] = p;
  }
  if (a(kid(tblPr, 'tblOverlap')) === 'never') f.noOverlap = true;
  return f;
}

/** A floating table's w:tblpPr (and w:tblOverlap), with what was kept of it. */
export function tableFloatXml(f: TableFloat | undefined): string {
  if (!f) return '';
  const at: string[] = [];
  const room = (n: string, v: number | undefined) => { if (v !== undefined) at.push(`w:${n}="${Math.max(0, twips(v))}"`); };
  room('leftFromText', f.left);
  room('rightFromText', f.right);
  room('topFromText', f.top);
  room('bottomFromText', f.bottom);
  if (f.vFrom) at.push(`w:vertAnchor="${f.vFrom}"`);
  if (f.hFrom) at.push(`w:horzAnchor="${f.hFrom}"`);
  if (f.xAlign) at.push(`w:tblpXSpec="${f.xAlign}"`);
  if (f.x !== undefined) at.push(`w:tblpX="${twips(f.x)}"`);
  if (f.yAlign) at.push(`w:tblpYSpec="${f.yAlign}"`);
  if (f.y !== undefined) at.push(`w:tblpY="${twips(f.y)}"`);
  return `<w:tblpPr${at.length ? ' ' + at.join(' ') : ''}/>${f.noOverlap ? '<w:tblOverlap w:val="never"/>' : ''}`;
}

/** A table's width when Word sets it other than in points (w:tblW of type pct or auto, 17.4.63). */
export function readTableWidth(tblPr: Element | null, a: Attr): TableData['width'] {
  const el = kid(tblPr, 'tblW');
  const type = a(el, 'type');
  if (type === 'auto') return 'auto';
  if (type !== 'pct') return undefined;
  // fiftieths of a percent, or (newer files) a percentage
  const v = a(el, 'w') ?? '';
  const n = parseFloat(v);
  if (!Number.isFinite(n) || n <= 0) return 'auto';
  return { pct: Math.round((v.trim().endsWith('%') ? n : n / 50) * 100) / 100 };
}

/** A table's w:tblW: as Word had it (a share of the text's width, or auto), else its columns' total in twips. */
export function tableWidthXml(t: TableData): string {
  if (t.width === 'auto') return '<w:tblW w:w="0" w:type="auto"/>';
  if (t.width) return `<w:tblW w:w="${Math.max(0, Math.round(t.width.pct * 50))}" w:type="pct"/>`;
  return `<w:tblW w:w="${twips(t.cols.reduce((x, y) => x + y, 0))}" w:type="dxa"/>`;
}

/**
 * A row's height (w:trHeight, 17.4.80): at least that tall, or exactly with hRule exact. Word
 * takes a missing hRule as atLeast (MS-OI29500 2.1.180); auto (or no height) leaves the row to its text.
 */
export function readRowHeight(trPr: Element | null, a: Attr): RowHeight | null {
  const el = kid(trPr, 'trHeight');
  if (!el) return null;
  const h = pts(el, 'val', a);
  const rule = a(el, 'hRule');
  if (!h || h <= 0 || rule === 'auto') return null;
  return rule === 'exact' ? { h, exact: true } : { h };
}

/** A row's w:trHeight, with its rule written out (the standard's default is auto, Word's atLeast). */
export function rowHeightXml(h: RowHeight | null | undefined): string {
  if (!h || !(h.h > 0)) return '';
  return `<w:trHeight w:val="${Math.min(31680, Math.max(1, twips(h.h)))}" w:hRule="${h.exact ? 'exact' : 'atLeast'}"/>`;
}
