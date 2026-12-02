// OpenDocument text (.odt: LibreOffice Writer, Google Docs' and Word's exports), opened and saved
// in Document mode as the OpenDocument 1.3 standard (OASIS) lays it out: content.xml's text,
// with its paragraph and text styles (fonts, sizes, bold and italic, underline, strikethrough,
// sub- and superscripts, colours; alignment, indents, spacing, page breaks), headings, lists,
// tables, pictures, footnotes and endnotes, links, and the page's size and margins from
// styles.xml. The page number and page count stay live fields; what ODT can't hold of ours (other fields, citations) is saved as the text it shows.

import { strFromU8, strToU8, zipSync } from 'fflate';
import * as rt from '../richtext';
import { decideEverywhere } from '../document/revisions';
import { CROP_PICTURE_NOTE, croppedPart, cuts } from './rtf';
import { fromDataUrl, pictureMime as sniffPicture } from '../render/images';
import type { Contents, Justify, ParaStyle, TableCell, TableData, TextRun } from '../model';
import type { DocStyle } from '../style';
import { fieldTexts, styleOf, type DocObject, type DocText } from '../document/document';
import { fitParas, laidParas, ListCounter, listInfo, paraCount, splitParagraphs } from '../text/paragraphs';
import { kid, kids, unzipPackage, ZipTooBigError, xml } from './ooxml';
import { DocBuilder, headingId, styleIdOf } from './doc-build';
import { isCovered, tableColumnLimit, wideTableNote, rowsWithin, LONG_TABLE_NOTE } from '../table';
import { maxOf } from './min-max';

const NS = {
  office: 'urn:oasis:names:tc:opendocument:xmlns:office:1.0',
  style: 'urn:oasis:names:tc:opendocument:xmlns:style:1.0',
  text: 'urn:oasis:names:tc:opendocument:xmlns:text:1.0',
  table: 'urn:oasis:names:tc:opendocument:xmlns:table:1.0',
  draw: 'urn:oasis:names:tc:opendocument:xmlns:drawing:1.0',
  fo: 'urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0',
  xlink: 'http://www.w3.org/1999/xlink',
  svg: 'urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0',
  meta: 'urn:oasis:names:tc:opendocument:xmlns:meta:1.0',
  manifest: 'urn:oasis:names:tc:opendocument:xmlns:manifest:1.0',
  xml: 'http://www.w3.org/XML/1998/namespace',
};
const MIME = 'application/vnd.oasis.opendocument.text';

export { isOdt } from './doc-sniff';

/** A length ("2.5cm", "0.5in", "12pt", "10mm") in points. */
export function points(v: string | null | undefined): number | null {
  const m = /^(-?[\d.]+)(cm|mm|in|pt|pc|px)$/.exec((v ?? '').trim());
  if (!m) return null;
  const per = { cm: 72 / 2.54, mm: 72 / 25.4, in: 72, pt: 1, pc: 12, px: 0.75 }[m[2] as 'cm']!;
  return Math.round(Number(m[1]) * per * 100) / 100;
}

// ---------------------------------------------------------------- reading

interface TextProps { bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; sub?: boolean; sup?: boolean; size?: number; font?: string; color?: string; highlight?: string; smallCaps?: boolean; allCaps?: boolean }
interface ParaProps { align?: Justify; spaceBefore?: number; spaceAfter?: number; indent?: number; firstLine?: number; indentRight?: number; line?: number; linePt?: number; lineRule?: 'exact' | 'atLeast'; pageBreak?: boolean; keepNext?: boolean }
/** A list as numbered so far (ODF 1.3 Part 3, 5.3): the number each level last had; lists that go on share one. */
interface ListRun { n: (number | undefined)[] }
/** Where a list paragraph is: its kind and level, the number the standard gives its item (`want`, for a numbered one), the list it counts in and its list style. */
interface ListCtx { kind: 'bullet' | 'number'; level: number; cont?: boolean; want?: number; run: ListRun; style?: string }
/** The text a block's paragraphs go into (a table cell, a note, a table's title), with a count of its own numbered items. */
interface Into { runs: TextRun[]; paras: ParaStyle[]; counter?: ListCounter; /** Runs take no look from the paragraph style but their own (a table's title and notes). */ bare?: boolean }

/** The paragraph styles this program saves a table's title and notes in; paragraphs in them next to a table are its title and notes. */
const TITLE_STYLE = 'Table_20_Title';
const NOTES_STYLE = 'Table_20_Notes';

interface OdStyle { name: string; family: string; parent?: string; display?: string; text: TextProps; para: ParaProps; listStyle?: string }

const attr = (el: Element | null | undefined, ns: keyof typeof NS, name: string): string | null => el?.getAttributeNS(NS[ns], name) ?? null;

function textProps(el: Element | null, fonts: Map<string, string>): TextProps {
  if (!el) return {};
  const fo = (n: string) => attr(el, 'fo', n), st = (n: string) => attr(el, 'style', n);
  const out: TextProps = {};
  const w = fo('font-weight');
  if (w) out.bold = w === 'bold' || Number(w) >= 600;
  const s = fo('font-style');
  if (s) out.italic = s === 'italic' || s === 'oblique';
  const u = st('text-underline-style');
  if (u) out.underline = u !== 'none';
  const lt = st('text-line-through-style');
  if (lt) out.strike = lt !== 'none';
  const pos = st('text-position');
  if (pos) {
    const first = pos.split(/\s+/)[0];
    out.sup = first === 'super' || (parseFloat(first) > 0);
    out.sub = first === 'sub' || (parseFloat(first) < 0);
  }
  const size = points(fo('font-size'));
  if (size) out.size = size;
  const name = st('font-name');
  const fam = (name && fonts.get(name)) ?? name ?? fo('font-family');
  if (fam) out.font = fam.replace(/^['"]|['"]$/g, '');
  const c = fo('color');
  if (c && /^#[0-9a-f]{6}$/i.test(c)) out.color = c.toLowerCase();
  const bg = fo('background-color');
  if (bg && /^#[0-9a-f]{6}$/i.test(bg)) out.highlight = bg.toLowerCase();
  const v = fo('font-variant');
  if (v) out.smallCaps = v === 'small-caps';
  const tt = fo('text-transform');
  if (tt) out.allCaps = tt === 'uppercase';
  return out;
}

function paraProps(el: Element | null): ParaProps {
  if (!el) return {};
  const fo = (n: string) => attr(el, 'fo', n);
  const out: ParaProps = {};
  const a = fo('text-align');
  if (a) out.align = a === 'center' ? 'center' : a === 'end' || a === 'right' ? 'right' : a === 'justify' ? 'justify' : 'left';
  const mt = points(fo('margin-top')), mb = points(fo('margin-bottom')), ml = points(fo('margin-left')), mr = points(fo('margin-right')), ti = points(fo('text-indent'));
  if (mt !== null) out.spaceBefore = mt;
  if (mb !== null) out.spaceAfter = mb;
  if (ml !== null) out.indent = ml;
  if (mr !== null) out.indentRight = mr;
  if (ti !== null) out.firstLine = ti;
  const lh = fo('line-height');
  // (100% is single spacing, as Word's single)
  if (lh?.endsWith('%')) out.line = Math.round(parseFloat(lh)) / 100;
  else if (points(lh)) { out.linePt = points(lh)!; out.lineRule = 'exact'; }
  const al = points(attr(el, 'style', 'line-height-at-least'));
  if (al) { out.linePt = al; out.lineRule = 'atLeast'; }
  if (fo('break-before') === 'page') out.pageBreak = true;
  if (fo('keep-with-next') === 'always') out.keepNext = true;
  return out;
}

class OdtReader {
  private b = new DocBuilder();
  private styles = new Map<string, OdStyle>();
  /** Each table column style's width (style:column-width), read once with the styles. */
  private columnWidths = new Map<string, string>();
  /** Each style's look with what it inherits, worked out once. */
  private resolvedCache = new Map<string, ReturnType<OdtReader['resolve']>>();
  private fonts = new Map<string, string>();
  /** List styles: whether each is numbered (by its first level). */
  private listKinds = new Map<string, 'bullet' | 'number'>();
  /** The number each numbered level of a list style starts at (text:start-value on its level style), by style and level (1 is the first). */
  private listStarts = new Map<string, Map<number, number>>();
  /** Lists by their xml:id, for text:continue-list; and the last list of each list style, for text:continue-numbering. */
  private listsById = new Map<string, ListRun>();
  private lastList = new Map<string, ListRun>();
  /** Numbered items of the body counted as the reader's own counting does, to tell where the standard's numbers differ. */
  private counter = new ListCounter();
  private warnings = new Set<string>();
  private page: Partial<DocText['page']> = {};

  /** Saved here (its meta.xml names this program as its generator): its tables as wide as they were made. */
  private own: boolean;

  constructor(private files: Record<string, Uint8Array>) {
    this.own = !!files['meta.xml'] && /<meta:generator>Chemweave<\/meta:generator>/.test(strFromU8(files['meta.xml']));
  }

  read(): { doc: DocText; warnings: string[] } {
    const parse = (name: string) => (this.files[name] ? new DOMParser().parseFromString(strFromU8(this.files[name]), 'application/xml') : null);
    const content = parse('content.xml');
    const body = content?.getElementsByTagNameNS(NS.office, 'text')[0];
    if (!content || !body) throw new Error('This is not an OpenDocument text document.');
    const stylesDoc = parse('styles.xml');
    for (const d of [stylesDoc, content]) if (d) this.readStyles(d);
    if (stylesDoc) this.readPage(stylesDoc);
    const defaultTab = stylesDoc ? this.defaultTab(stylesDoc) : null;
    this.blocks(kids(body), { list: null });
    const page = { ...this.b.doc.page, ...this.page };
    return { doc: this.b.finish({ page, ...(defaultTab !== null ? { defaultTab } : {}) }), warnings: [...this.warnings] };
  }

  /**
   * The default tab stops apart (points), from the paragraphs' default style's
   * style:tab-stop-distance (on style:paragraph-properties: [MS-OODF] 2.1.688,
   * https://learn.microsoft.com/en-us/openspecs/office_standards/ms-oodf/7edac324-0739-453d-ba38-9ae39fc62227);
   * null when not given or 0.5 in.
   */
  private defaultTab(d: Document): number | null {
    for (const el of Array.from(d.getElementsByTagNameNS(NS.style, 'default-style'))) {
      if (attr(el, 'style', 'family') !== 'paragraph') continue;
      const pp = Array.from(el.children).find((c) => c.namespaceURI === NS.style && c.localName === 'paragraph-properties');
      const v = points(attr(pp, 'style', 'tab-stop-distance'));
      return v !== null && v > 0 && Math.abs(v - 36) > 0.005 ? v : null;
    }
    return null;
  }

  private readStyles(d: Document): void {
    for (const f of Array.from(d.getElementsByTagNameNS(NS.style, 'font-face'))) {
      const n = attr(f, 'style', 'name'), fam = attr(f, 'svg', 'font-family');
      if (n && fam) this.fonts.set(n, fam.replace(/^['"]|['"]$/g, ''));
    }
    for (const s of Array.from(d.getElementsByTagNameNS(NS.style, 'style'))) {
      const name = attr(s, 'style', 'name');
      if (!name) continue;
      const family = attr(s, 'style', 'family') ?? 'paragraph';
      if (family === 'table-column') {
        const w = attr(kid(s, 'table-column-properties'), 'style', 'column-width');
        if (w) this.columnWidths.set(name, w);
      }
      // (by family as well as name: a paragraph style and a text style may share a name, ODF 1.3 Part 3 §16.2)
      this.styles.set(styleKey(family, name), {
        name, family, parent: attr(s, 'style', 'parent-style-name') ?? undefined, display: attr(s, 'style', 'display-name') ?? undefined,
        text: textProps(kid(s, 'text-properties'), this.fonts), para: paraProps(kid(s, 'paragraph-properties')), listStyle: attr(s, 'style', 'list-style-name') ?? undefined,
      });
    }
    for (const l of Array.from(d.getElementsByTagNameNS(NS.text, 'list-style'))) {
      const name = attr(l, 'style', 'name');
      const first = kids(l).find((k) => /^list-level-style-/.test(k.localName));
      if (name && first) this.listKinds.set(name, first.localName === 'list-level-style-number' ? 'number' : 'bullet');
      if (name) {
        // (text:start-value on a level's style, ODF 1.3 Part 3: the number its first item shows; 1 when not given)
        const starts = new Map<number, number>();
        for (const lv of kids(l)) {
          if (lv.localName !== 'list-level-style-number') continue;
          const at = Number(attr(lv, 'text', 'level')), v = Math.round(Number(attr(lv, 'text', 'start-value')));
          if (at >= 1 && Number.isFinite(v) && v >= 1) starts.set(at, v);
        }
        if (starts.size) this.listStarts.set(name, starts);
      }
    }
  }

  private readPage(d: Document): void {
    const pl = d.getElementsByTagNameNS(NS.style, 'page-layout-properties')[0];
    if (!pl) return;
    const fo = (n: string) => points(attr(pl, 'fo', n));
    const w = fo('page-width'), h = fo('page-height');
    if (w) this.page.w = w;
    if (h) this.page.h = h;
    const ml = fo('margin-left'), mr = fo('margin-right'), mt = fo('margin-top'), mb = fo('margin-bottom');
    if (ml !== null) this.page.left = ml;
    if (mr !== null) this.page.right = mr;
    if (mt !== null) this.page.top = mt;
    if (mb !== null) this.page.bottom = mb;
  }

  /** A style's look with what it inherits (its parents', nearest last). */
  private resolved(name: string | null | undefined, family: 'paragraph' | 'text'): { text: TextProps; para: ParaProps; heading?: string; list?: string } {
    const key = styleKey(family, name ?? '');
    let got = this.resolvedCache.get(key);
    if (!got) { got = this.resolve(name, family); this.resolvedCache.set(key, got); }
    return got;
  }

  private resolve(name: string | null | undefined, family: 'paragraph' | 'text'): { text: TextProps; para: ParaProps; heading?: string; list?: string } {
    const chain: OdStyle[] = [];
    let cur = name ? this.styles.get(styleKey(family, name)) : undefined;
    for (let n = 0; cur && n < 20; n++) { chain.unshift(cur); cur = cur.parent ? this.styles.get(styleKey(family, cur.parent)) : undefined; }
    const out = { text: {} as TextProps, para: {} as ParaProps, heading: undefined as string | undefined, list: undefined as string | undefined };
    for (const s of chain) {
      Object.assign(out.text, s.text);
      Object.assign(out.para, s.para);
      out.heading = styleIdOf(s.display) ?? styleIdOf(s.name) ?? out.heading;
      if (s.listStyle) out.list = s.listStyle;
    }
    return out;
  }

  private blocks(els: Element[], ctx: { list: ListCtx | null }, into?: Into): void {
    // a table's title, read ahead of the table it is above
    let title: TextRun[] | undefined;
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      switch (el.localName) {
        case 'p': case 'h': {
          // paragraphs in this program's table title style just above a table are that table's title
          if (!into && this.inStyle(el, TITLE_STYLE)) {
            let j = i;
            while (j < els.length && isPara(els[j]) && this.inStyle(els[j], TITLE_STYLE)) j++;
            if (els[j]?.localName === 'table') { title = this.captionRuns(els.slice(i, j)); i = j - 1; break; }
          }
          this.paragraph(el, ctx, into);
          break;
        }
        case 'list': {
          const style = attr(el, 'text', 'style-name');
          // (a list with no list style of its own takes its surrounding list's, else the one its
          // paragraphs' style names, style:list-style-name: ODF 1.3 Part 3 §19.880 text:style-name, §19.509)
          const named = style ?? ctx.list?.style ?? this.paraListStyle(el);
          const kind: 'bullet' | 'number' = (style ? this.listKinds.get(style) : undefined) ?? ctx.list?.kind ?? (named ? this.listKinds.get(named) : undefined) ?? 'bullet';
          const level = ctx.list ? ctx.list.level + 1 : 0;
          const run = this.listRun(el, ctx.list, level, named);
          const first = this.listStarts.get(named ?? '')?.get(level + 1) ?? 1;
          for (const item of kids(el)) {
            if (item.localName !== 'list-item' && item.localName !== 'list-header') continue;
            // (the number the item shows: text:start-value on it, else one more than the item before it
            // at this level, else where the level starts; a header has none: ODF 1.3 Part 3, 5.3.3)
            let want: number | undefined;
            if (kind === 'number' && item.localName === 'list-item') {
              const sv = Math.round(Number(attr(item, 'text', 'start-value')));
              want = attr(item, 'text', 'start-value') !== null && Number.isFinite(sv) && sv >= 1 ? sv : run.n[level] === undefined ? first : run.n[level]! + 1;
              run.n[level] = want;
              run.n.length = level + 1;
            }
            // (a paragraph after the item's first goes on in the item: no number or bullet of its own, OpenDocument 1.3 part 3, 5.3.3)
            let cont = false;
            for (const k of kids(item)) {
              this.blocks([k], { list: { kind, level, run, ...(named ? { style: named } : {}), ...(want !== undefined ? { want } : {}), ...(cont ? { cont: true } : {}) } }, into);
              if (k.localName === 'p' || k.localName === 'h') cont = true;
            }
          }
          break;
        }
        case 'table': {
          if (into) { this.warnings.add('Tables inside table cells were left out.'); break; }
          // (the paragraphs in the notes style just below it are its notes)
          let j = i + 1;
          while (j < els.length && isPara(els[j]) && this.inStyle(els[j], NOTES_STYLE)) j++;
          const notes = j > i + 1 ? this.captionRuns(els.slice(i + 1, j)) : undefined;
          this.table(el, title, notes);
          title = undefined;
          i = j - 1;
          break;
        }
        case 'section': case 'index-body': case 'table-of-content': case 'alphabetical-index': case 'illustration-index': case 'bibliography': this.blocks(kids(el).filter((k) => k.localName !== 'index-title-template' && !/-source$/.test(k.localName)), ctx, into); break;
        case 'index-title': this.blocks(kids(el), ctx, into); break;
        case 'soft-page-break': case 'sequence-decls': case 'variable-decls': case 'user-field-decls': case 'tracked-changes': case 'forms': break;
        default: break;
      }
    }
  }

  /**
   * The count a list numbers in. A list inside another goes on counting in it (its level starts
   * again, unless it says it goes on: text:continue-numbering); a list on its own starts again,
   * unless it goes on from the last list of its style (text:continue-numbering) or from the list it
   * names (text:continue-list, an xml:id): ODF 1.3 Part 3, 5.3.1 text:list.
   */
  private listRun(el: Element, outer: ListCtx | null, level: number, style: string | undefined): ListRun {
    const goes = attr(el, 'text', 'continue-numbering') === 'true';
    const from = attr(el, 'text', 'continue-list');
    let run: ListRun;
    if (outer) {
      run = outer.run;
      if (!goes) run.n.length = Math.min(run.n.length, level);
    } else {
      run = (from ? this.listsById.get(from) : undefined) ?? (goes ? this.lastList.get(style ?? '') : undefined) ?? { n: [] };
      this.lastList.set(style ?? '', run);
    }
    const id = el.getAttributeNS(NS.xml, 'id');
    if (id) this.listsById.set(id, run);
    return run;
  }

  /** Is this paragraph in the paragraph style, or one based on it? */
  private inStyle(el: Element, name: string): boolean {
    let cur = attr(el, 'text', 'style-name') ?? undefined;
    for (let n = 0; cur && n < 20; n++) {
      if (cur === name) return true;
      cur = this.styles.get(styleKey('paragraph', cur))?.parent;
    }
    return false;
  }

  /** The runs of a table's title or notes: the text of these paragraphs, one paragraph to a line. */
  private captionRuns(els: Element[]): TextRun[] {
    const inner: Into = { runs: [], paras: [], bare: true };
    this.blocks(els, { list: null }, inner);
    // (text only: a picture or note in a title is not kept)
    return rt.normalizeRuns(inner.runs.filter((r) => r.obj === undefined));
  }

  /** The list style named by the style of a list's first item paragraph that has one (style:list-style-name), if any. */
  private paraListStyle(list: Element): string | undefined {
    for (const item of kids(list)) {
      if (item.localName !== 'list-item' && item.localName !== 'list-header') continue;
      const p = kids(item).find((k) => k.localName === 'p' || k.localName === 'h');
      const named = p ? this.resolved(attr(p, 'text', 'style-name'), 'paragraph').list : undefined;
      if (named && this.listKinds.get(named)) return named;
    }
    return undefined;
  }

  private paragraph(el: Element, ctx: { list: ListCtx | null }, into?: Into): void {
    const look = this.resolved(attr(el, 'text', 'style-name'), 'paragraph');
    const level = el.localName === 'h' ? Number(attr(el, 'text', 'outline-level') ?? '1') : 0;
    const style = level ? headingId(level) : look.heading;
    const p = look.para;
    const ps: ParaStyle = {
      ...(style ? { style } : {}), align: p.align === 'left' ? undefined : p.align, spaceBefore: p.spaceBefore, spaceAfter: p.spaceAfter, indent: p.indent || undefined, firstLine: p.firstLine || undefined,
      indentRight: p.indentRight || undefined, line: p.line, linePt: p.linePt, lineRule: p.lineRule, pageBreak: p.pageBreak, keepNext: p.keepNext,
      ...(ctx.list ? { list: ctx.list.kind, ...(ctx.list.level ? { level: ctx.list.level } : {}), ...(ctx.list.cont ? { cont: true } : {}), indent: undefined, firstLine: undefined } : {}),
    };
    // a numbered item the standard numbers otherwise than counting here would (a list that starts again
    // or goes on from another, an item with its own start value): its number is its start (Restart Numbering)
    const counter = into ? (into.counter ??= new ListCounter()) : this.counter;
    if (ctx.list?.kind === 'number' && !ctx.list.cont && ctx.list.want !== undefined && counter.clone().step(ps).n !== ctx.list.want) ps.startAt = ctx.list.want;
    counter.step(ps);
    const base = { ...(into?.bare ? {} : this.b.styleLook(ps)), ...cleanText(look.text) };
    const runs: TextRun[] = [];
    this.inline(el, base, runs, undefined, !!into);
    // a line break (text:line-break) starts the paragraph's next line: a soft paragraph of its own
    const breaks = runs.filter((r) => r.text === '\n' && r.obj === undefined).length;
    const { pageBreak: _pb, startAt: _sa, ...rest } = ps;
    // (in a list, the next line is in the same item: no number or bullet of its own)
    const softPs: ParaStyle = { ...rest, soft: true, ...(ps.list ? { cont: true } : {}) };
    if (into) {
      // (a paragraph after the first is after a line break, even when the first was empty)
      if (into.paras.length) into.runs.push({ ...base, text: '\n' });
      into.runs.push(...runs);
      const { style: _s, ...cellPs } = ps;
      const { style: _t, ...cellSoft } = softPs;
      into.paras.push(cellPs, ...Array.from({ length: breaks }, () => ({ ...cellSoft })));
      return;
    }
    let cur = ps;
    for (const r of runs) {
      if (r.obj !== undefined) this.b.object(this.pending.get(r.obj)!, rt.styleOf(r));
      else if (r.text === '\n') { this.b.endPara(cur); cur = softPs; }
      else this.b.text(r.text, rt.styleOf(r));
    }
    this.pending.clear();
    this.b.endPara(cur);
  }

  /** Objects met in a paragraph's text (put in when the paragraph is), by a number of their own. */
  private pending = new Map<number, DocObject>();
  private pendingId = 1;

  private holdObject(o: DocObject, into: TextRun[], look: rt.RunStyle, cell: boolean): void {
    if (cell) { into.push({ ...look, obj: this.b.reserve(o), text: '￼' }); return; }
    const id = this.pendingId++;
    this.pending.set(id, o);
    into.push({ ...look, obj: id, text: '￼' });
  }

  private inline(el: Element, look: rt.RunStyle, out: TextRun[], link: string | undefined, cell = false): void {
    for (let n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3) {
        const t = (n.textContent ?? '').replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ');
        if (t) out.push({ ...look, ...(link ? { link } : {}), text: t });
        continue;
      }
      if (n.nodeType !== 1) continue;
      const c = n as Element;
      switch (c.localName) {
        case 'span': this.inline(c, { ...look, ...cleanText(this.resolved(attr(c, 'text', 'style-name'), 'text').text) }, out, link, cell); break;
        case 'a': this.inline(c, look, out, attr(c, 'xlink', 'href') ?? undefined, cell); break;
        // (a damaged file can ask for any number of spaces: a thousand is more than any page holds)
        case 's': out.push({ ...look, ...(link ? { link } : {}), text: ' '.repeat(Math.min(1000, Math.max(1, Number(attr(c, 'text', 'c') ?? '1')))) }); break;
        case 'tab': out.push({ ...look, ...(link ? { link } : {}), text: '\t' }); break;
        case 'line-break': out.push({ ...look, text: '\n' }); break;
        case 'note': {
          const body = kid(c, 'note-body');
          const inner = { runs: [] as TextRun[], paras: [] as ParaStyle[] };
          if (body) this.blocks(kids(body), { list: null }, inner);
          const note: DocObject = { kind: 'note', ...(attr(c, 'text', 'note-class') === 'endnote' ? { end: true } : {}), runs: inner.runs.length ? rt.normalizeRuns(inner.runs) : [{ ...look, text: '' }], paras: inner.paras };
          this.holdObject(note, out, look, cell);
          break;
        }
        case 'frame': {
          const img = kid(c, 'image');
          const href = attr(img, 'xlink', 'href');
          const bytes = href ? this.files[href.replace(/^\.\//, '')] : undefined;
          const w = points(attr(c, 'svg', 'width')), h = points(attr(c, 'svg', 'height'));
          const mime = href ? pictureMime(href, bytes) : null;
          if (!img || !bytes || !w || !h || !mime) { if (img) this.warnings.add('Some pictures could not be read and were left out.'); else if (kid(c, 'text-box')) this.warnings.add('Text boxes were left out.'); break; }
          const alt = kid(c, 'desc')?.textContent?.trim() || kid(c, 'title')?.textContent?.trim();
          this.holdObject({ kind: 'picture', src: `data:${mime};base64,${base64(bytes)}`, w, h, ...(alt ? { alt } : {}) }, out, look, cell);
          break;
        }
        case 'page-number': case 'page-count': {
          // the page number and the number of pages (text:page-number, text:page-count: ODF 1.3 Part 3, 7.7): live fields,
          // not the numbers they showed where they were saved; the number of the page before or after, or one moved on by
          // text:page-adjust, shows the text it had
          const at = attr(c, 'text', 'select-page'), by = Number(attr(c, 'text', 'page-adjust') ?? '0');
          if (c.localName === 'page-number' && ((at && at !== 'current') || (by && Number.isFinite(by)))) { this.inline(c, look, out, link, cell); break; }
          this.holdObject({ kind: 'field', code: c.localName === 'page-number' ? 'page' : 'numpages' }, out, look, cell);
          break;
        }
        case 'bookmark': case 'bookmark-start': case 'bookmark-end': case 'reference-mark': case 'reference-mark-start': case 'reference-mark-end': case 'soft-page-break': case 'annotation': case 'annotation-end': case 'change-start': case 'change-end': case 'change': break;
        default:
          // fields (page numbers, dates, references) and anything else: the text they show
          this.inline(c, look, out, link, cell);
      }
    }
  }

  private table(el: Element, title?: TextRun[], notes?: TextRun[]): void {
    // (a table ends a numbered list: what follows it counts again)
    this.counter.step({});
    const cols: number[] = [];
    const colEls: Element[] = [];
    const collect = (e: Element) => { for (const k of kids(e)) { if (k.localName === 'table-column') colEls.push(k); else if (/^table-(header-)?columns$|^table-column-group$/.test(k.localName)) collect(k); } };
    collect(el);
    // (no wider than Word's 63 columns, whatever a repeat count says; a table saved here, which
    // sets out each of its columns, as wide as it was made)
    const MAX_COLS = tableColumnLimit(this.own, colEls.length);
    for (const c of colEls) {
      const name = attr(c, 'table', 'style-name');
      const w = points(name ? this.columnWidths.get(name) : null);
      const rep = Math.min(MAX_COLS - cols.length, Number(attr(c, 'table', 'number-columns-repeated') ?? '1') || 1);
      for (let i = 0; i < rep; i++) cols.push(w ?? 72);
    }
    const rows: TableCell[][] = [];
    let head = 0;
    const rowEls: { el: Element; head: boolean }[] = [];
    const collectRows = (e: Element, h: boolean) => { for (const k of kids(e)) { if (k.localName === 'table-row') rowEls.push({ el: k, head: h }); else if (k.localName === 'table-header-rows') collectRows(k, true); else if (k.localName === 'table-rows' || k.localName === 'table-row-group') collectRows(k, h); } };
    collectRows(el, false);
    // (a cell or row written once for several the same, number-columns-repeated and number-rows-repeated,
    // ODF 1.3 Part 3 §19.675 and §19.678: each one put in, up to as many as a table here holds)
    const repeat = (e: Element, what: 'columns' | 'rows') => Math.max(1, Math.floor(Number(attr(e, 'table', `number-${what}-repeated`) ?? '1')) || 1);
    // (empty rows repeated after the last with anything in it, as a spreadsheet writes the rest of
    // its sheet, are left out: an empty row written once is kept)
    const filled = (e: Element) => !!e.textContent?.trim() || e.getElementsByTagNameNS('*', 'frame').length > 0;
    let last = rowEls.length - 1;
    while (last >= 0 && repeat(rowEls[last].el, 'rows') > 1 && !filled(rowEls[last].el)) last--;
    // (no more than a million cells, every row filled out to the widest so far: rows past that are
    // left out, and said so)
    let widest = cols.length;
    // (and no more than so much text in all, counting each repeated copy: a few bytes repeating a
    // long cell a million times would otherwise fill memory)
    let room = MAX_TABLE_TEXT;
    for (const r of rowEls.slice(0, last + 1)) {
      if (rows.length >= rowsWithin(widest)) { this.warnings.add(LONG_TABLE_NOTE); break; }
      if (room <= 0) { this.warnings.add(LONG_TEXT_TABLE_NOTE); break; }
      const row: TableCell[] = [];
      for (const c of kids(r.el)) {
        // (cells past the last column left out: said so when they hold anything)
        if (row.length >= MAX_COLS) { if (c.textContent?.trim()) this.warnings.add(wideTableNote(MAX_COLS)); continue; }
        const times = Math.min(repeat(c, 'columns'), MAX_COLS - row.length);
        if (c.localName === 'covered-table-cell') { for (let i = 0; i < times; i++) row.push({ runs: [{ text: '' }] }); continue; }
        if (c.localName !== 'table-cell') continue;
        const inner = { runs: [] as TextRun[], paras: [] as ParaStyle[] };
        this.blocks(kids(c), { list: null }, inner);
        const span = Number(attr(c, 'table', 'number-columns-spanned') ?? '1');
        const down = Number(attr(c, 'table', 'number-rows-spanned') ?? '1');
        const cell: TableCell = { runs: inner.runs.length ? rt.normalizeRuns(inner.runs) : [{ text: '' }], ...(inner.paras.some((p) => Object.values(p).some((v) => v !== undefined)) ? { paras: inner.paras } : {}), ...(span > 1 ? { span } : {}), ...(down > 1 ? { rowSpan: down } : {}) };
        const size = JSON.stringify(cell).length;
        const fit = Math.max(1, Math.min(times, Math.floor(room / size)));
        if (fit < times) this.warnings.add(LONG_TEXT_TABLE_NOTE);
        for (let i = 0; i < fit; i++) row.push(i ? structuredClone(cell) : cell);
        room -= fit * size;
      }
      widest = Math.max(widest, row.length);
      const weight = Math.max(1, JSON.stringify(row).length);
      const byText = 1 + Math.max(0, Math.floor(room / weight));
      const times = Math.max(0, Math.min(repeat(r.el, 'rows'), rowsWithin(widest) - rows.length, byText));
      if (times < repeat(r.el, 'rows')) this.warnings.add(times === byText ? LONG_TEXT_TABLE_NOTE : LONG_TABLE_NOTE);
      room -= Math.max(0, times - 1) * weight;
      for (let i = 0; i < times; i++) {
        if (r.head) head++;
        rows.push(i ? structuredClone(row) : row);
      }
    }
    const n = Math.max(cols.length, maxOf(rows.map((r) => r.length)));
    while (cols.length < n) cols.push(72);
    const table: TableData = { cols, rows: rows.map((r) => Array.from({ length: n }, (_, i) => r[i] ?? { runs: [{ text: '' }] })), head, lines: 'grid', ...(title?.length ? { title } : {}), ...(notes?.length ? { notes } : {}) };
    this.b.table({ kind: 'table', table });
  }

}

/** The most text (as characters of its cells' data) a table read here holds, every repeated copy counted. */
const MAX_TABLE_TEXT = 64_000_000;
/** Said when a table's rows past MAX_TABLE_TEXT were left out. */
const LONG_TEXT_TABLE_NOTE = 'Tables holding too much text to open were cut to their first rows.';

/** A paragraph or heading. */
const isPara = (e: Element): boolean => e.localName === 'p' || e.localName === 'h';

/** A style's key: its family and name (styles of different families may share a name). */
const styleKey = (family: string, name: string): string => `${family}\u0000${name}`;

/** What a style sets (a switch set off as unset, so it overrides the paragraph style's), leaving out what it doesn't set. */
function cleanText(t: TextProps): rt.RunStyle {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(t)) out[k] = v === false ? undefined : v;
  return out as rt.RunStyle;
}

function base64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/** The picture types a document here holds: what a file's frame can show (PNG, JPEG, GIF, SVG, BMP and WebP). */
const PICTURE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/svg+xml', 'image/bmp', 'image/webp']);

/** A picture file's type, from its first bytes (so BMP and WebP are known by them, not only by their names), else from its name. */
function pictureMime(name: string, b?: Uint8Array): string | null {
  const got = sniffPicture(name, b ?? new Uint8Array());
  return got && PICTURE_TYPES.has(got) ? got : null;
}

/** Open an OpenDocument text as a document. */
export function readOdt(bytes: Uint8Array): { doc: DocText; warnings: string[] } {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipPackage(bytes);
  } catch (e) {
    throw e instanceof ZipTooBigError ? e : new Error('This is not an OpenDocument text (or it is damaged).');
  }
  if (files['META-INF/manifest.xml'] && /encryption-data/.test(strFromU8(files['META-INF/manifest.xml']))) {
    throw new Error('This document is protected with a password. Open it in LibreOffice, take the password off, and save it again.');
  }
  return new OdtReader(files).read();
}

// ---------------------------------------------------------------- writing

/** The media type (in the manifest) of each picture file extension written. */
const PICTURE_MEDIA: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', bmp: 'image/bmp', webp: 'image/webp' };

/** Said when a picture whose data can't be read is left out of a saved OpenDocument file. */
export const ODT_PICTURE_NOTE = 'Some pictures could not be read and were left out.';

export interface OdtDeps {
  /** A drawing's picture: PNG bytes and its size in points. */
  picture?(contents: Contents, style: DocStyle, frame?: { x: number; y: number; w: number; h: number }): Promise<{ png: Uint8Array; w: number; h: number } | null>;
  /** The part of a cropped picture left, as PNG; without it (or when it fails) a cropped picture is left out, never saved whole. */
  cropPicture?(bytes: Uint8Array, mime: string, crop: { l: number; t: number; r: number; b: number }): Promise<Uint8Array | null>;
  /** An SVG picture as PNG, of this many pixels: a cropped SVG picture is drawn as PNG before it is cut down. */
  svgToPng?(svg: string, w: number, h: number): Promise<Uint8Array>;
  /** Told what was left out of the file (each note once), to say so when it is saved. */
  warn?(note: string): void;
}

// (characters XML 1.0 can't hold are dropped, as in the Office files)
const esc = xml;
const pt = (v: number) => `${Math.round(v * 100) / 100}pt`;

/** Text as ODF writes it: runs of spaces as text:s, tabs as text:tab, Word's line break (U+000B) as text:line-break. */
function odText(t: string): string {
  return t.split('\u000B').map((part) => esc(part).replace(/\t/g, '<text:tab/>').replace(/ {2,}/g, (m) => ` <text:s text:c="${m.length - 1}"/>`).replace(/^ /, '<text:s/>')).join('<text:line-break/>');
}

class OdtWriter {
  private autoText = new Map<string, string>();
  private autoPara = new Map<string, string>();
  private fonts = new Set<string>();
  private pictures: Record<string, Uint8Array> = {};
  private fields: Map<number, string>;
  private frame = 0;

  constructor(private t: DocText, private deps: OdtDeps) {
    this.fields = fieldTexts(t);
  }

  private textStyle(r: TextRun): string | null {
    const p: string[] = [];
    if (r.font) { this.fonts.add(r.font); p.push(`style:font-name="${esc(r.font)}"`); }
    if (r.size) p.push(`fo:font-size="${pt(r.size)}"`);
    if (r.bold) p.push('fo:font-weight="bold"');
    if (r.italic) p.push('fo:font-style="italic"');
    if (r.underline) p.push('style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"');
    if (r.strike) p.push('style:text-line-through-style="solid"');
    if (r.sub) p.push('style:text-position="sub 58%"');
    if (r.sup) p.push('style:text-position="super 58%"');
    if (r.color) p.push(`fo:color="${esc(r.color)}"`);
    if (r.highlight) p.push(`fo:background-color="${esc(r.highlight)}"`);
    if (r.smallCaps) p.push('fo:font-variant="small-caps"');
    if (r.allCaps) p.push('fo:text-transform="uppercase"');
    if (!p.length) return null;
    const key = p.join(' ');
    let name = this.autoText.get(key);
    if (!name) { name = `T${this.autoText.size + 1}`; this.autoText.set(key, name); }
    return name;
  }

  private paraStyle(ps: ParaStyle, parent: string): string {
    const st = styleOf(this.t, ps);
    const p: string[] = [];
    const align = ps.align ?? st.align;
    p.push(`fo:text-align="${align === 'center' ? 'center' : align === 'right' ? 'end' : align === 'justify' ? 'justify' : 'start'}"`);
    p.push(`fo:margin-top="${pt(ps.spaceBefore ?? st.spaceBefore)}" fo:margin-bottom="${pt(ps.spaceAfter ?? st.spaceAfter)}"`);
    const li = ps.indent ?? st.indent, fi = ps.firstLine ?? st.firstLine;
    if (li || fi || ps.indentRight) p.push(`fo:margin-left="${pt(li)}" fo:margin-right="${pt(ps.indentRight ?? 0)}" fo:text-indent="${pt(fi)}"`);
    if (ps.linePt && ps.linePt > 0) p.push(ps.lineRule === 'exact' ? `fo:line-height="${pt(ps.linePt)}"` : `style:line-height-at-least="${pt(ps.linePt)}"`);
    else p.push(`fo:line-height="${Math.round((ps.line ?? st.line) * 100)}%"`);
    if (ps.pageBreak) p.push('fo:break-before="page"');
    if (ps.keepNext ?? st.keepNext) p.push('fo:keep-with-next="always"');
    const key = `${parent}|${p.join(' ')}`;
    let name = this.autoPara.get(key);
    if (!name) { name = `P${this.autoPara.size + 1}`; this.autoPara.set(key, name); }
    return name;
  }

  private async runs(rs: TextRun[]): Promise<string> {
    let out = '';
    for (const r of rs) {
      if (r.obj !== undefined) { out += await this.object(r); continue; }
      if (!r.text) continue;
      if (r.formula && !r.sub && !r.sup) { for (const part of rt.formulaPartsIn(rs, r)) out += this.span({ ...r, formula: undefined, sub: part.pos === 'sub' || undefined, sup: part.pos === 'sup' || undefined, text: part.text }); continue; }
      out += this.span(r);
    }
    return out;
  }

  private span(r: TextRun): string {
    const name = this.textStyle(r);
    const body = odText(r.text);
    const inner = name ? `<text:span text:style-name="${name}">${body}</text:span>` : body;
    return r.link ? `<text:a xlink:type="simple" xlink:href="${esc(r.link)}">${inner}</text:a>` : inner;
  }

  private async object(r: TextRun): Promise<string> {
    const o = this.t.objects[r.obj!];
    if (!o) return '';
    const shown = this.fields.get(r.obj!);
    if (shown !== undefined && o.kind !== 'note') {
      // the page number and the number of pages stay live fields (text:page-number, text:page-count: ODF 1.3 Part 3, 7.7), with
      // what they show where saved (the first page: the pages aren't laid out here) as their text
      if (o.kind === 'field' && (o.code === 'page' || o.code === 'numpages')) {
        const name = this.textStyle(r);
        const field = `<text:${o.code === 'page' ? 'page-number text:select-page="current"' : 'page-count'}>${esc(shown)}</text:${o.code === 'page' ? 'page-number' : 'page-count'}>`;
        return name ? `<text:span text:style-name="${name}">${field}</text:span>` : field;
      }
      return this.span({ ...r, obj: undefined, text: shown });
    }
    if (o.kind === 'note') {
      const paras = splitParagraphs(o.runs);
      let body = '';
      for (const p of paras) body += `<text:p text:style-name="${o.end ? 'Endnote' : 'Footnote'}">${await this.runs(p)}</text:p>`;
      return `<text:note text:id="ftn${r.obj}" text:note-class="${o.end ? 'endnote' : 'footnote'}"><text:note-citation/><text:note-body>${body}</text:note-body></text:note>`;
    }
    if (o.kind === 'picture') {
      // base64 or not, with or without parameters such as ;charset=utf-8 (a failed PDF page's stand-in has both)
      let got: { mime: string; bytes: Uint8Array };
      try { got = fromDataUrl(o.src); } catch { this.deps.warn?.(ODT_PICTURE_NOTE); return ''; }
      const m = /^image\/(png|jpeg|jpg|gif|svg\+xml|bmp|webp)$/i.exec(got.mime);
      if (!m) { this.deps.warn?.(ODT_PICTURE_NOTE); return ''; }
      const bytes = got.bytes;
      // cropped: only the part shown goes in the file (fo:clip would keep the rest in it, to be uncropped by anyone)
      if (cuts(o.crop)) {
        const part = await croppedPart(bytes, `image/${m[1].toLowerCase()}`, o.crop, o.w * (o.scale ?? 1), o.h * (o.scale ?? 1), this.deps);
        if (!part) { this.deps.warn?.(CROP_PICTURE_NOTE); return ''; }
        return this.image(part, 'png', o.w * (o.scale ?? 1), o.h * (o.scale ?? 1), o.alt);
      }
      return this.image(bytes, m[1].toLowerCase().replace('jpeg', 'jpg').replace('svg+xml', 'svg'), o.w * (o.scale ?? 1), o.h * (o.scale ?? 1), o.alt);
    }
    if (o.kind === 'drawing' && this.deps.picture) {
      const pic = await this.deps.picture(o.contents, this.t.drawingStyle, o.frame);
      if (pic) return this.image(pic.png, 'png', pic.w * (o.scale ?? 1), pic.h * (o.scale ?? 1), o.alt);
    }
    if (o.kind === 'math') return this.span({ ...r, obj: undefined, text: o.tex });
    return '';
  }

  private image(bytes: Uint8Array, ext: string, w: number, h: number, alt?: string): string {
    const n = ++this.frame;
    const path = `Pictures/image${n}.${ext}`;
    this.pictures[path] = bytes;
    return `<draw:frame draw:name="Image${n}" text:anchor-type="as-char" svg:width="${pt(w)}" svg:height="${pt(h)}" draw:z-index="${n}"><draw:image xlink:href="${path}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>${alt ? `<svg:desc>${esc(alt)}</svg:desc>` : ''}</draw:frame>`;
  }

  /** A table's title and notes as paragraphs just above and below it, in styles that say which they are (read back as its title and notes). */
  private async caption(runs: TextRun[] | undefined, style: string): Promise<string> {
    if (!runs?.length) return '';
    let out = '';
    for (const p of splitParagraphs(runs.filter((r) => r.obj === undefined))) out += `<text:p text:style-name="${this.paraStyle({}, style)}">${await this.runs(p)}</text:p>`;
    return out;
  }

  private async table(tb: TableData, n: number): Promise<string> {
    return (await this.caption(tb.title, TITLE_STYLE)) + (await this.tableOnly(tb, n)) + (await this.caption(tb.notes, NOTES_STYLE));
  }

  private async tableOnly(tb: TableData, n: number): Promise<string> {
    let out = `<table:table table:name="Table${n}">`;
    tb.cols.forEach((w, i) => { out += `<table:table-column table:style-name="Tc${n}_${i}"/>`; this.colWidths.push([`Tc${n}_${i}`, w]); });
    const head = Math.min(tb.head ?? 0, tb.rows.length);
    for (let r = 0; r < tb.rows.length; r++) {
      if (r === 0 && head) out += '<table:table-header-rows>';
      out += '<table:table-row>';
      for (let k = 0; k < tb.cols.length; k++) {
        // a place under a merged cell is a covered cell (OpenDocument 1.3, 9.1.5 <table:covered-table-cell>)
        if (isCovered(tb, r, k)) { out += '<table:covered-table-cell/>'; continue; }
        const c = tb.rows[r][k] ?? { runs: [{ text: '' }] };
        const paras = splitParagraphs(c.runs);
        const ps = fitParas(c.paras, paras.length);
        let inner = '';
        for (let i = 0; i < paras.length; i++) inner += `<text:p text:style-name="${this.paraStyle(ps[i], 'Table_20_Contents')}">${await this.runs(paras[i])}</text:p>`;
        out += `<table:table-cell table:style-name="Cell" office:value-type="string"${c.span && c.span > 1 ? ` table:number-columns-spanned="${c.span}"` : ''}${c.rowSpan && c.rowSpan > 1 ? ` table:number-rows-spanned="${c.rowSpan}"` : ''}>${inner}</table:table-cell>`;
      }
      out += '</table:table-row>';
      if (r === head - 1) out += '</table:table-header-rows>';
    }
    return out + '</table:table>';
  }

  private colWidths: [string, number][] = [];

  async body(): Promise<string> {
    const t = this.t;
    const runsOf = splitParagraphs(t.runs);
    // a line after a line break (Shift+Enter) is a paragraph of its own here, with no space above it
    const paras = laidParas(fitParas(t.paras, paraCount(rt.plainText(t.runs))));
    let out = '';
    // the lists open, outermost first: a deeper level is a list inside the item above (each has an item open)
    const open: ('bullet' | 'number')[] = [];
    let tables = 0;
    // the number each open level has shown, as the file counts them: one more than the item before it, from 1 in a list
    // of its own; an item whose number is another gets it as text:start-value (ODF 1.3 Part 3, 5.3.3 text:list-item)
    const info = listInfo(paras);
    const nat: (number | undefined)[] = [];
    const closeTo = (depth: number) => { while (open.length > depth) { out += '</text:list-item></text:list>'; open.pop(); } nat.length = Math.min(nat.length, open.length); };
    const closeList = () => closeTo(0);
    const styleName = (k: 'bullet' | 'number') => (k === 'number' ? 'Numbering' : 'Bullets');
    for (let p = 0; p < paras.length; p++) {
      const rs = runsOf[p] ?? [];
      const ps = paras[p];
      const only = rs.filter((r) => r.text);
      const tb = only.length === 1 && only[0].obj !== undefined ? t.objects[only[0].obj] : undefined;
      if (tb?.kind === 'table') { closeList(); out += await this.table(tb.table, ++tables); continue; }
      if (!ps.list) closeList();
      else {
        const depth = Math.max(0, Math.min(8, ps.level ?? 0)) + 1;
        closeTo(depth);
        // a list of another kind at this level starts a new list there
        if (open.length === depth && open[depth - 1] !== ps.list) closeTo(depth - 1);
        // (the number this item shows, when it isn't the one the file's own counting gives it)
        const shown = ps.list === 'number' && !ps.cont ? info[p].n : undefined;
        const natural = nat[depth - 1] === undefined ? 1 : nat[depth - 1]! + 1;
        const item = shown !== undefined && shown !== natural && Number.isFinite(shown) && shown >= 1 ? `<text:list-item text:start-value="${Math.round(shown)}">` : '<text:list-item>';
        // a line that goes on in the item above (cont) stays in that item
        if (open.length === depth && !ps.cont) out += `</text:list-item>${item}`;
        while (open.length < depth) {
          const k = open.length === depth - 1 ? ps.list : open[open.length - 1] ?? ps.list;
          out += `<text:list text:style-name="${styleName(k)}">${open.length === depth - 1 ? item : '<text:list-item>'}`;
          open.push(k);
        }
        if (!ps.cont) { nat.length = depth - 1; if (shown !== undefined) nat[depth - 1] = shown; }
      }
      const h = /^Heading(\d)$/.exec(ps.style ?? '');
      const parent = h ? `Heading_20_${h[1]}` : ps.style === 'Title' ? 'Title' : ps.style === 'Caption' ? 'Caption' : 'Standard';
      const name = this.paraStyle(ps, parent);
      const inner = await this.runs(rs);
      const el = h ? `<text:h text:style-name="${name}" text:outline-level="${h[1]}">${inner}</text:h>` : `<text:p text:style-name="${name}">${inner}</text:p>`;
      out += el;
    }
    closeList();
    return out;
  }

  autoStyles(): string {
    let out = '';
    for (const [key, name] of this.autoPara) {
      const [parent, props] = [key.slice(0, key.indexOf('|')), key.slice(key.indexOf('|') + 1)];
      out += `<style:style style:name="${name}" style:family="paragraph" style:parent-style-name="${parent}"><style:paragraph-properties ${props}/></style:style>`;
    }
    for (const [props, name] of this.autoText) out += `<style:style style:name="${name}" style:family="text"><style:text-properties ${props}/></style:style>`;
    for (const [name, w] of this.colWidths) out += `<style:style style:name="${name}" style:family="table-column"><style:table-column-properties style:column-width="${pt(w)}"/></style:style>`;
    out += '<style:style style:name="Cell" style:family="table-cell"><style:table-cell-properties fo:padding="2pt" fo:border="0.5pt solid #000000"/></style:style>';
    return out;
  }

  fontFaces(): string {
    return [...this.fonts].map((f) => `<style:font-face style:name="${esc(f)}" svg:font-family="${esc(/\s/.test(f) ? `'${f}'` : f)}"/>`).join('');
  }

  /** styles.xml: the named styles (Normal as Standard, the headings, title and caption), lists and the page. */
  stylesXml(): string {
    const t = this.t;
    const text = (s: ReturnType<typeof styleOf>) => {
      this.fonts.add(s.font);
      return `<style:text-properties style:font-name="${esc(s.font)}" fo:font-size="${pt(s.size)}"${s.bold ? ' fo:font-weight="bold"' : ''}${s.italic ? ' fo:font-style="italic"' : ''}${s.color ? ` fo:color="${esc(s.color)}"` : ''}/>`;
    };
    const named = (name: string, display: string, s: ReturnType<typeof styleOf>, extra = '') =>
      `<style:style style:name="${name}" style:display-name="${esc(display)}" style:family="paragraph" style:parent-style-name="Standard"${extra}>${text(s)}</style:style>`;
    // (the default tab stops, when not 0.5 in, on the paragraphs' default style, as LibreOffice keeps them)
    let st = t.defaultTab !== undefined && t.defaultTab > 0 ? `<style:default-style style:family="paragraph"><style:paragraph-properties style:tab-stop-distance="${pt(t.defaultTab)}"/></style:default-style>` : '';
    st += `<style:style style:name="Standard" style:family="paragraph" style:class="text">${text(styleOf(t, {}))}</style:style>`;
    for (let n = 1; n <= 9; n++) {
      const s = t.styles[headingId(n)];
      if (s) st += named(`Heading_20_${n}`, `Heading ${n}`, s, ` style:default-outline-level="${n}" style:class="text"`);
    }
    if (t.styles.Title) st += named('Title', 'Title', t.styles.Title, ' style:class="chapter"');
    if (t.styles.Caption) st += named('Caption', 'Caption', t.styles.Caption, ' style:class="extra"');
    st += '<style:style style:name="Table_20_Contents" style:display-name="Table Contents" style:family="paragraph" style:parent-style-name="Standard" style:class="extra"/>';
    st += `<style:style style:name="${TITLE_STYLE}" style:display-name="Table Title" style:family="paragraph" style:class="extra"/>`;
    st += `<style:style style:name="${NOTES_STYLE}" style:display-name="Table Notes" style:family="paragraph" style:class="extra"/>`;
    st += '<style:style style:name="Footnote" style:family="paragraph" style:parent-style-name="Standard" style:class="extra"><style:text-properties fo:font-size="10pt"/></style:style>';
    st += '<style:style style:name="Endnote" style:family="paragraph" style:parent-style-name="Standard" style:class="extra"><style:text-properties fo:font-size="10pt"/></style:style>';
    const bullets = Array.from({ length: 9 }, (_, i) => `<text:list-level-style-bullet text:level="${i + 1}" text:bullet-char="${['•', '◦', '▪'][i % 3]}"><style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="listtab" text:list-tab-stop-position="${pt(18 * (i + 1))}" fo:text-indent="-18pt" fo:margin-left="${pt(18 * (i + 1))}"/></style:list-level-properties></text:list-level-style-bullet>`).join('');
    const numbers = Array.from({ length: 9 }, (_, i) => `<text:list-level-style-number text:level="${i + 1}" style:num-suffix="." style:num-format="${['1', 'a', 'i'][i % 3]}"><style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="listtab" text:list-tab-stop-position="${pt(18 * (i + 1))}" fo:text-indent="-18pt" fo:margin-left="${pt(18 * (i + 1))}"/></style:list-level-properties></text:list-level-style-number>`).join('');
    st += `<text:list-style style:name="Bullets">${bullets}</text:list-style><text:list-style style:name="Numbering">${numbers}</text:list-style>`;
    const pg = t.page;
    const layout = `<style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="${pt(pg.w)}" fo:page-height="${pt(pg.h)}" style:print-orientation="${pg.w > pg.h ? 'landscape' : 'portrait'}" fo:margin-top="${pt(pg.top)}" fo:margin-bottom="${pt(pg.bottom)}" fo:margin-left="${pt(pg.left)}" fo:margin-right="${pt(pg.right)}"/></style:page-layout>`;
    return `<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${nsDecl()} office:version="1.3"><office:font-face-decls>${this.fontFaces()}</office:font-face-decls><office:styles>${st}</office:styles><office:automatic-styles>${layout}</office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="pm1"/></office:master-styles></office:document-styles>`;
  }

  get files(): Record<string, Uint8Array> {
    return this.pictures;
  }
}

function nsDecl(): string {
  return ['office', 'style', 'text', 'table', 'draw', 'fo', 'xlink', 'svg', 'meta'].map((k) => `xmlns:${k}="${NS[k as keyof typeof NS]}"`).join(' ');
}

/** The document as an OpenDocument text. */
export async function writeOdt(t: DocText, deps: OdtDeps = {}): Promise<Uint8Array> {
  // (tracked changes saved as the text will read, every one accepted: no revision marks are written here)
  t = decideEverywhere(t, true);
  const w = new OdtWriter(t, deps);
  const body = await w.body();
  const styles = w.stylesXml();
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${nsDecl()} office:version="1.3"><office:font-face-decls>${w.fontFaces()}</office:font-face-decls><office:automatic-styles>${w.autoStyles()}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`;
  const pics = w.files;
  const manifest = `<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="${NS.manifest}" manifest:version="1.3"><manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="${MIME}"/>` +
    ['content.xml', 'styles.xml', 'meta.xml'].map((p) => `<manifest:file-entry manifest:full-path="${p}" manifest:media-type="text/xml"/>`).join('') +
    Object.keys(pics).map((p) => `<manifest:file-entry manifest:full-path="${p}" manifest:media-type="${PICTURE_MEDIA[p.split('.').pop() ?? ''] ?? 'image/jpeg'}"/>`).join('') + '</manifest:manifest>';
  const meta = `<?xml version="1.0" encoding="UTF-8"?><office:document-meta xmlns:office="${NS.office}" xmlns:meta="${NS.meta}" xmlns:dc="http://purl.org/dc/elements/1.1/" office:version="1.3"><office:meta><meta:generator>Chemweave</meta:generator>${t.props?.title ? `<dc:title>${esc(t.props.title)}</dc:title>` : ''}</office:meta></office:document-meta>`;
  // the mimetype first and uncompressed, as the standard asks
  return zipFiles([
    ['mimetype', strToU8(MIME), false],
    ['META-INF/manifest.xml', strToU8(manifest), true],
    ['content.xml', strToU8(content), true],
    ['styles.xml', strToU8(styles), true],
    ['meta.xml', strToU8(meta), true],
    ...Object.entries(pics).map(([k, v]): [string, Uint8Array, boolean] => [k, v, false]),
  ]);
}

/** A zip of files in this order, each compressed or stored as it is. Every entry's sizes are in its
 *  local header, with no data descriptor: LibreOffice refuses an OpenDocument file whose first entry,
 *  the stored mimetype, uses one (ODF 1.3 Part 2, §3.3: the mimetype is "not compressed" and
 *  readers find the media type at a fixed offset). */
export function zipFiles(files: [string, Uint8Array, boolean][]): Uint8Array {
  const entries: Record<string, [Uint8Array, { level: 0 | 6 }]> = {};
  for (const [name, data, squeeze] of files) entries[name] = [data, { level: squeeze ? 6 : 0 }];
  return zipSync(entries);
}
