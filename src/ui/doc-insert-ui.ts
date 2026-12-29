// Document mode's Insert > Cover Page, Blank Page, Quick Parts and Date and Time, the document's
// properties (title, author… that fields and cover pages show), and Cross-reference to captions,
// headings and bookmarks.

import * as rt from '../richtext';
import type { ParaStyle } from '../model';
import type { TextEditing } from '../text/editing';
import { paraAt, paraRange, parasToPaste } from '../text/paragraphs';
import type { DocFile } from '../document/doc-file';
import { COMPOUND, OBJECT_CHAR, fieldTexts, flatRuns, innerObjects, nextObjectId, objectOffsets, type DocObject, type DocText } from '../document/document';
import { DATE_FORMATS, FIELD_LIST, defaultPicture, fieldEnv, formatDate, type DocProps, type FieldCode, type FieldObj } from '../document/fields';
import { COVER_PAGES, coverParas, insertCover, partFromSelection, removeCover, type QuickPart } from '../document/quick-parts';
import { addBookmark, addInnerBookmark, bookmarksOf, placeLink } from '../document/bookmarks';
import { placeInside } from '../document/inner-objects';
import { tocEntries } from '../document/toc';
import { ask } from './ask';
import { popupMenu } from './sheet-view';

export interface DocInsertHost {
  file(): DocFile | null;
  /** Where typing goes now (the text box or cell typed into, or the body). */
  ed(): TextEditing;
  insertObject(o: DocObject, kind?: string): number;
  /** Leave a text box or table cell, back to the body. */
  stopBox(): void;
  /** The document was changed while a cell, box or note is typed into: typing goes on there in the text as it is now. */
  typingAgain?(): void;
  flash(msg: string, ms?: number): void;
  focus(): void;
  /** The person's saved Quick Parts, and saving them. */
  quickParts(): QuickPart[];
  setQuickParts(list: QuickPart[]): void;
  /** The name changes are tracked under (the author a new document's properties start with). */
  author(): string;
}

/** A Word date picture holds a date (not only a time). */
const hasDate = (pic: string) => /[dMy]/.test(pic.replace(/'[^']*'/g, ''));

/** The accent colours offered for cover pages. */
/** The colors a cover page can take (the first is the default, and the gallery's pictures'). */
export const COVER_ACCENTS: [string, string][] = [['#1f4e79', 'Dark blue'], ['#2e75b6', 'Blue'], ['#0c7c59', 'Green'], ['#8b1e3f', 'Burgundy'], ['#404040', 'Charcoal'], ['#c55a11', 'Orange']];

/**
 * A paragraph's text from `start` to `end` as the Cross-reference list shows it: every object
 * character (a caption's number, a field, a picture) is replaced by what `shownAt` gives for its
 * offset, or by nothing. Replaced one place at a time, so the first object on the line is never
 * mistaken for the caption's own, and a text with a `$` in it is never taken for a pattern. `most`:
 * no more is read once it is longer than this (the list shows 70 characters of a caption).
 */
export function captionLine(text: string, start: number, end: number, shownAt: (offset: number) => string | undefined, most = Infinity): string {
  let out = '';
  for (let i = start; i < end && out.length <= most; i++) out += text[i] === OBJECT_CHAR ? (shownAt(i) ?? '') : text[i];
  return out;
}

export class DocInsertUI {
  constructor(private host: DocInsertHost) {}

  private get f(): DocFile | null {
    return this.host.file();
  }

  /** A field put in where the caret is. */
  insertField(o: FieldObj, kind = 'Insert Field'): void {
    this.host.insertObject(o, kind);
  }

  // ---------------------------------------------------------------- date and time

  /** Insert > Date and Time: today's date (or the time) in a format picked from Word's list, as text or a field that keeps itself up to date. */
  async dateTime(): Promise<void> {
    const f = this.f;
    if (!f) return;
    const now = fieldEnv.now();
    const got = await ask('Date and Time', [
      { name: 'format', label: 'Available formats', value: DATE_FORMATS[0], options: DATE_FORMATS.map((p) => ({ value: p, label: formatDate(now, p) })) },
      { name: 'own', label: 'Or a custom format', value: '', placeholder: "d MMMM yyyy, 'at' HH:mm", help: 'Format codes: d dd ddd dddd (day), M MM MMM MMMM (month), yy yyyy, h H (hour), mm (minutes), ss, am/pm; literal text in \'quotes\'.' },
      { name: 'update', label: 'Update automatically (a field, saved as Word\'s DATE field)', value: 'false', type: 'checkbox' },
    ], { ok: 'Insert' });
    this.host.focus();
    if (!got || this.f !== f) return;
    const pic = got.own.trim() || got.format;
    if (got.update === 'true') {
      this.insertField(hasDate(pic) ? { kind: 'field', code: 'date', format: pic } : { kind: 'field', code: 'time', format: pic }, 'Insert date');
      return;
    }
    const ed = this.host.ed();
    ed.replace(ed.start, ed.end, [{ ...ed.typingStyle(), text: formatDate(now, pic) }], undefined, 'Insert Date');
  }

  // ---------------------------------------------------------------- fields and properties

  /** Insert > Quick Parts > Field: any of the fields, with a date format or a bookmark where the field needs one. */
  async field(): Promise<void> {
    const f = this.f;
    if (!f) return;
    const marks = bookmarksOf(f.t).filter((b) => !b.name.startsWith('_')).map((b) => b.name);
    const got = await ask('Field', [
      { name: 'code', label: 'Field', value: 'date', options: FIELD_LIST.map((x) => ({ value: x.code, label: `${x.name}: ${x.help}` })) },
      { name: 'format', label: 'Date format (date fields)', value: '', placeholder: 'Word\'s own for the field', suggestions: DATE_FORMATS },
      { name: 'target', label: 'Bookmark (bookmark fields)', value: marks[0] ?? '', suggestions: marks },
    ], { ok: 'Insert', note: 'A field shows calculated content that updates automatically. It\'s saved as a Word field, so Word updates it too.' });
    this.host.focus();
    if (!got || this.f !== f) return;
    const code = got.code as FieldCode;
    if (code === 'ref' || code === 'pageref' || code === 'abovebelow') {
      const target = got.target.trim();
      if (!target) { this.host.flash('Name the bookmark the field refers to (Insert ▸ Bookmark adds one).'); return; }
      this.insertField({ kind: 'field', code, target });
      return;
    }
    const dated = ['date', 'time', 'createdate', 'savedate', 'printdate'].includes(code);
    const fmt = got.format.trim();
    this.insertField(dated && fmt && fmt !== defaultPicture(code) ? { kind: 'field', code, format: fmt } : { kind: 'field', code });
  }

  /** Quick Parts > Document Property: one of the document's properties, as a field. */
  async property(): Promise<void> {
    const f = this.f;
    if (!f) return;
    const props: [FieldCode, string][] = [['title', 'Title'], ['subject', 'Subject'], ['author', 'Author'], ['company', 'Company'], ['keywords', 'Keywords']];
    const got = await ask('Document Property', [
      { name: 'code', label: 'Property', value: 'title', options: props.map(([v, label]) => ({ value: v, label: `${label}${f.t.props?.[v as keyof DocProps] ? `: ${f.t.props[v as keyof DocProps]}` : ' (not set yet)'}` })) },
    ], { ok: 'Insert', note: 'Shows the property as it is now and whenever it changes (Quick Parts ▸ Document Properties… sets them).' });
    this.host.focus();
    if (!got || this.f !== f) return;
    this.insertField({ kind: 'field', code: got.code as FieldCode });
  }

  /** The document's properties: title, subject, author, company and keywords. Resolves to false when cancelled. */
  async properties(note = 'Fields and cover pages show these, and Word and Windows list them with the file.'): Promise<boolean> {
    const f = this.f;
    if (!f) return false;
    const p = f.t.props ?? {};
    const got = await ask('Document Properties', [
      { name: 'title', label: 'Title', value: p.title ?? '' },
      { name: 'subject', label: 'Subject or subtitle', value: p.subject ?? '' },
      { name: 'author', label: 'Author', value: p.author ?? this.host.author() },
      { name: 'company', label: 'Company or institution', value: p.company ?? '' },
      { name: 'keywords', label: 'Keywords', value: p.keywords ?? '' },
    ], { ok: 'Save', note });
    this.host.focus();
    if (!got || this.f !== f) return false;
    const props: DocProps = { ...p };
    for (const k of ['title', 'subject', 'author', 'company', 'keywords'] as const) {
      const v = got[k].trim();
      if (v) props[k] = v; else delete props[k];
    }
    if (JSON.stringify(props) !== JSON.stringify(p)) f.ed.update({ ...f.t, props } as DocText, 'Document Properties');
    return true;
  }

  // ---------------------------------------------------------------- quick parts

  /** Insert > Quick Parts: the saved parts, fields and properties, and saving the selection as a part. */
  quickPartsMenu(x: number, y: number): void {
    const parts = this.host.quickParts();
    const items: ([string, () => void, boolean?] | null)[] = parts.map((p) => [p.name, () => this.insertPart(p)] as [string, () => void]);
    if (parts.length) items.push(null);
    items.push(
      ['Document Property…', () => void this.property()],
      ['Field…', () => void this.field()],
      ['Document Properties…', () => void this.properties()],
      null,
      ['Save Selection to Quick Part Gallery…', () => void this.savePart(), !!this.f && this.host.ed().start < this.host.ed().end],
      ['Delete a Quick Part…', () => void this.deletePart(), parts.length > 0],
    );
    popupMenu(x, y, items);
  }

  private insertPart(p: QuickPart): void {
    const ed = this.host.ed();
    // the part's text in its own look (bold, a style's font…), its paragraphs' settings with it
    ed.replace(ed.start, ed.end, p.runs.map((r) => ({ ...r })), parasToPaste(p.paras)?.map((q) => ({ ...q })), 'Insert Quick Part');
    this.host.focus();
  }

  private async savePart(): Promise<void> {
    const f = this.f;
    if (!f) return;
    const ed = this.host.ed();
    const text = ed.text.slice(ed.start, ed.end).replace(/\s+/g, ' ').trim();
    const got = await ask('Create New Building Block', [{ name: 'name', label: 'Name', value: text.slice(0, 30) }], {
      ok: 'Save', note: 'Saves the selected text to your settings so it\'s available under Insert ▸ Quick Parts in every document (structures and fields aren\'t included).',
    });
    this.host.focus();
    if (!got || this.f !== f) return;
    // (the text typed in: a cell's, box's or note's own, or the document's)
    const part = partFromSelection(ed.t, ed.start, ed.end, got.name);
    if (!part) { this.host.flash('Select some text first (structures and fields can\'t be saved as a Quick Part).'); return; }
    const list = this.host.quickParts().filter((p) => p.name.toLowerCase() !== part.name.toLowerCase());
    this.host.setQuickParts([...list, part].sort((a, b) => a.name.localeCompare(b.name)));
    this.host.flash(`Saved "${part.name}" to Insert ▸ Quick Parts.`);
  }

  private async deletePart(): Promise<void> {
    const parts = this.host.quickParts();
    if (!parts.length) return;
    const got = await ask('Delete a Quick Part', [{ name: 'name', label: 'Quick Part', value: parts[0].name, options: parts.map((p) => ({ value: p.name, label: p.name })) }], { ok: 'Delete' });
    this.host.focus();
    if (!got) return;
    this.host.setQuickParts(parts.filter((p) => p.name !== got.name));
  }

  // ---------------------------------------------------------------- pages

  /** A cover page of a design put in front of the document, after asking for what goes on it. */
  async cover(id: string): Promise<void> {
    const f = this.f;
    const design = COVER_PAGES.find((d) => d.id === id);
    if (!f || !design) return;
    this.host.stopBox();
    const p = f.t.props ?? {};
    const got = await ask(`Cover Page: ${design.name}`, [
      { name: 'title', label: 'Title', value: p.title ?? '' },
      { name: 'subject', label: 'Subtitle', value: p.subject ?? '' },
      { name: 'author', label: 'Author', value: p.author ?? this.host.author() },
      { name: 'company', label: 'Institution or group', value: p.company ?? '' },
      { name: 'accent', label: 'Color', value: COVER_ACCENTS[0][0], options: COVER_ACCENTS.map(([v, label]) => ({ value: v, label })) },
    ], { ok: 'Insert', note: 'These are the document\'s properties: the cover shows them as fields, so changing them (Quick Parts ▸ Document Properties…) changes the cover. The date is today\'s, kept up to date. The first page gets no page number.' });
    this.host.focus();
    if (!got || this.file() !== f) return;
    const props: DocProps = { ...p };
    for (const k of ['title', 'subject', 'author', 'company'] as const) { const v = got[k].trim(); if (v) props[k] = v; else delete props[k]; }
    let next = nextObjectId(f.t);
    const N = f.t.styles.Normal;
    const base = rt.cleanStyle({ font: N?.font, size: N?.size });
    const t = insertCover({ ...f.t, props }, design, got.accent, base, (code, format) => ({ id: next++, o: format ? { kind: 'field', code, format } : { kind: 'field', code } }));
    // (refused in a protected document, which says so itself: no cover was added)
    if (!f.ed.update(t, 'Cover Page', 0, 0)) return;
    this.host.flash(`Cover page added. Its text comes from the document's properties (Insert ▸ Quick Parts ▸ Document Properties…).`, 6000);
  }

  private file(): DocFile | null {
    return this.host.file();
  }

  removeCover(): void {
    const f = this.f;
    if (!f || !coverParas(f.t)) { this.host.flash('This document has no cover page.'); return; }
    this.host.stopBox();
    f.ed.update(removeCover(f.t), 'Remove Cover Page', 0, 0);
  }

  /** Insert > Blank Page: an empty page at the caret (a page break, an empty paragraph on a page of its own, and another page break). */
  blankPage(): void {
    const f = this.f;
    if (!f) return;
    this.host.stopBox();
    const ed = f.ed;
    // (what makes a paragraph the list item it is: all of it goes back on the rest of one split here)
    const item = (q: ParaStyle = {}): Partial<ParaStyle> => ({ list: q.list, level: q.level, cont: q.cont, scheme: q.scheme, bullet: q.bullet, numType: q.numType, numLook: q.numLook, startAt: q.startAt, restart: q.restart });
    const none = item();
    ed.together(() => {
      const at = paraRange(ed.text, paraAt(ed.text, ed.focus));
      const adds = !(ed.collapsed && ed.currentPara().list && at.start === at.end);
      ed.enter(false);
      let p = paraAt(ed.text, ed.focus);
      // in a list, the blank page's paragraph is not an item (Enter in an empty one would only end the
      // list, adding no paragraph); the rest of an item split here is one still, on the page after
      let was = item(ed.t.paras[p]);
      const rest = paraRange(ed.text, p).end > ed.focus;
      // at the start of an item, the empty paragraph Enter left before it is no item: the whole item goes on the page after
      const above = adds && p > 0 ? paraRange(ed.text, p - 1) : null;
      if (above && above.start === above.end && ed.t.paras[p - 1]?.list) {
        was = item(ed.t.paras[p - 1]);
        ed.setParas(p - 1, p - 1, none, null);
      }
      ed.setParas(p, p, { pageBreak: true, ...none }, 'Blank Page');
      ed.enter(false);
      p = paraAt(ed.text, ed.focus);
      ed.setParas(p, p, { pageBreak: true, ...(rest ? was : {}) }, null);
    });
    this.host.focus();
  }

  // ---------------------------------------------------------------- cross-references

  /**
   * References > Cross-reference: a caption's label and number, a heading's words or a bookmark's
   * text; or the page any of them is on, or "above" or "below". Each follows what it refers to.
   */
  async crossReference(): Promise<void> {
    const f = this.f;
    if (!f) return;
    const counts = new Map<number, number>();
    // (as the page shows them: a caption deleted in text the markup view hides takes no number and is not offered)
    const gone = f.gone;
    const shown = fieldTexts(f.t, undefined, undefined, gone, counts);
    // (a hidden caption number shows nothing in the text, but the list names the number it counts to)
    for (const [id, o] of Object.entries(f.t.objects)) if (o.kind === 'seq' && o.hidden && shown.has(Number(id))) shown.set(Number(id), o.text?.trim() || String(counts.get(Number(id)) ?? ''));
    // (the text with each table's cells after the table, a break round each: captions in cells are offered too)
    const lined = flatRuns(f.t, true, gone);
    const at = objectOffsets(lined);
    const text = rt.plainText(lined);
    const shownByOffset = new Map([...at.entries()].map(([id, o]) => [o, shown.get(id)]));
    const most = 70, short = (s: string) => (s.length > most ? s.slice(0, most - 2) + '…' : s);
    const targets: { value: string; label: string }[] = [];
    const caps = [...at.entries()].filter(([id]) => { const o = f.t.objects[id]; return o?.kind === 'seq' && o.name !== COMPOUND; }).sort((a, b) => a[1] - b[1]);
    for (const [id, off] of caps) {
      const start = text.lastIndexOf('\n', off - 1) + 1;
      const end = text.indexOf('\n', off);
      targets.push({ value: `c:${id}`, label: `Caption: ${short(captionLine(text, start, end < 0 ? text.length : end, (o) => shownByOffset.get(o), most))}` });
    }
    for (const h of tocEntries(f.t, 9)) targets.push({ value: `h:${h.para}`, label: `Heading: ${short(h.text)}` });
    for (const b of bookmarksOf(f.t).filter((x) => !x.name.startsWith('_'))) targets.push({ value: `b:${b.name}`, label: `Bookmark: ${b.name}` });
    if (!targets.length) { this.host.flash('There is nothing to refer to yet: add a caption (References ▸ Insert Caption), a heading or a bookmark (Insert ▸ Bookmark).', 7000); return; }
    const got = await ask('Cross-reference', [
      { name: 'target', label: 'Refer to', value: targets[0].value, options: targets },
      { name: 'what', label: 'Insert reference to', value: 'text', options: [
        { value: 'text', label: 'Its text (caption label and number, heading text, or bookmark text)' },
        { value: 'page', label: 'Page number' },
        { value: 'above', label: 'Above or below' },
      ] },
    ], { ok: 'Insert', note: 'The cross-reference updates automatically when its target changes or moves. Saved as a Word cross-reference.' });
    this.host.focus();
    if (!got || this.f !== f) return;
    // the hidden bookmark and the field: one step of Undo
    f.ed.together(() => this.putCrossReference(f, got));
  }

  /** The table, text box or note in the text that a caption is in (also in one inside another), or the id itself when it is in the text. */
  private placeOf(f: DocFile, id: number): number {
    const top = objectOffsets(f.t.runs);
    if (top.has(id)) return id;
    const holds = (table: number, seen = new Set<number>()): boolean => {
      if (seen.has(table)) return false;
      seen.add(table);
      return innerObjects(f.t.objects[table]).some((i) => i === id || holds(i, seen));
    };
    for (const [holder] of top) if (holds(holder)) return holder;
    return id;
  }

  private putCrossReference(f: DocFile, got: Record<string, string>): void {
    const at = objectOffsets(f.t.runs), text = f.ed.text;
    const [kind, key] = [got.target.slice(0, 1), got.target.slice(2)];
    if (kind === 'c' && got.what === 'text') { this.host.insertObject({ kind: 'ref', target: Number(key) }, 'Insert Cross-Reference'); return; }
    // the place gets a hidden bookmark (as Word's _Ref ones) for the field to find it by
    let name = key;
    if (kind === 'h') {
      const placed = placeLink(f.t, `#heading:${key}`);
      name = placed.link.slice(1);
      if (placed.t !== f.t) f.ed.update({ ...f.t, paras: placed.t.paras }, 'Bookmark');
    } else if (kind === 'c') {
      // (a caption in a table's cell or a text box: its own paragraph there holds the bookmark, as the row or the box can be
      // on a later page than the paragraph it is in; one in a note: the paragraph with the note's number)
      const inner = placeInside(f.t.objects, Number(key)), holder = this.placeOf(f, Number(key));
      const para = paraAt(text, at.get(holder) ?? 0);
      const o = inner && f.t.objects[inner.id];
      const marks = !inner ? f.t.paras[para]?.marks : o?.kind === 'table' ? o.table.rows[inner.cell!.r][inner.cell!.c].paras?.[inner.para]?.marks : o?.kind === 'textbox' ? o.paras?.[inner.para]?.marks : undefined;
      const have = marks?.find((m) => (holder !== Number(key) ? m === `_Cap${key}` : m.startsWith('_Cap')));
      name = have ?? `_Cap${key}`;
      if (!have) {
        f.ed.update(inner ? addInnerBookmark(f.t, inner, name) : { ...f.t, paras: addBookmark(f.t, para, name).paras }, 'Bookmark');
        // (typed into in a cell of its own: that text starts again with the bookmark in it)
        if (inner) this.host.typingAgain?.();
      }
    }
    const code: FieldCode = got.what === 'page' ? 'pageref' : got.what === 'above' ? 'abovebelow' : 'ref';
    this.host.insertObject({ kind: 'field', code, target: name }, 'Insert Cross-Reference');
  }
}
