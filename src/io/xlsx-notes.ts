// Notes, comments and data validation in Excel files (ECMA-376 part 1, SpreadsheetML 18.7 and
// 18.3.1.32; Microsoft's [MS-XLSX] for threaded comments).
//
// A note is Excel's standard comment: its text in the sheet's comments part, and its yellow box
// in a VML drawing (the old drawing format Excel still uses for them), which says where it shows
// and whether it stays shown. A comment with replies is Excel 365's threaded comment: the
// conversation in a part of its own, its people in the workbook's list of persons, and a plain
// note of the whole conversation in the comments part for programs that know only notes (Excel
// links the two by giving that note the author "tc={the comment's id}").
//
// Data validation rules go in the sheet's dataValidations; Excel's newer copy in an extension
// (x14, used for lists on other sheets by Excel 2010) is read too.

import { kid, kids, xml, xmlAttr } from './ooxml';
import type { Sheet } from '../sheet/workbook';
import type { CellNote } from '../sheet/notes';
import { noteText } from '../sheet/notes';
import { readFileFormula } from '../sheet/array-formulas';
import { cleanNoteRuns, noteRuns, sliceNoteRuns, type CommentNote, type NoteRun } from '../document/comments';
import { cellName, colOf, parseRange, rangeName, rowOf, Range, keyOf } from '../sheet/refs';
import { Validation, ValidationKind, ValidationOp, AlertStyle, limitNumber, limitText, newValidation, typedListItems, fromExcelTypedList } from '../sheet/validation';

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const TC_NS = 'http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments';
const X14_NS = 'http://schemas.microsoft.com/office/spreadsheetml/2009/9/main';
const XM_NS = 'http://schemas.microsoft.com/office/excel/2006/main';

/** What the note kept beside a comment says to people whose Excel has no such comments. */
const COPY_WORDS = 'Your version of Excel shows this comment as a note: changes made to it here are lost in newer versions.';

export const NOTES_CT = {
  comments: 'application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml',
  vml: 'application/vnd.openxmlformats-officedocument.vmlDrawing',
  threaded: 'application/vnd.ms-excel.threadedcomments+xml',
  persons: 'application/vnd.ms-excel.person+xml',
};

export const NOTES_REL = {
  comments: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments',
  vml: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/vmlDrawing',
  threaded: 'http://schemas.microsoft.com/office/2017/10/relationships/threadedComment',
  persons: 'http://schemas.microsoft.com/office/2017/10/relationships/person',
};

/** A new id in braces, as Excel writes its ids ({8C3A…}). */
export function newGuid(): string {
  const c = globalThis.crypto;
  const hex = c?.randomUUID ? c.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    return (ch === 'x' ? r : (r & 3) | 8).toString(16);
  });
  return `{${hex.toUpperCase()}}`;
}

/** An id as Excel writes them ({8C3A…-…}): only such ids from a file are kept. */
export const isGuid = (s: string | null | undefined): s is string => !!s && /^\{[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}\}$/.test(s);

/**
 * An id made from what something is (a comment's cell, author and date; a person's name), the
 * same on every save while that stays the same, in the shape of Excel's ids.
 */
export function stableGuid(seed: string): string {
  // four FNV-1a hashes of the seed, each started differently: 128 bits
  const part = (salt: number) => {
    let h = (0x811c9dc5 ^ salt) >>> 0;
    for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 0x01000193) >>> 0;
    return h.toString(16).padStart(8, '0');
  };
  const hex = (part(1) + part(2) + part(3) + part(4)).toUpperCase();
  return `{${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${'89AB'[parseInt(hex[16], 16) & 3]}${hex.slice(17, 20)}-${hex.slice(20, 32)}}`;
}

/** A date as a threaded comment holds it (no time zone letter: it is UTC, as Excel 365 writes it). */
const tcDate = (iso: string): string => {
  const d = new Date(iso);
  return (isNaN(d.getTime()) ? new Date() : d).toISOString().replace(/(\.\d{2})\dZ$/, '$1');
};

/** A threaded comment's date read back as an ISO date (UTC unless it says otherwise). */
const readTcDate = (s: string | null): string => {
  if (!s) return '';
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z');
  return isNaN(d.getTime()) ? '' : d.toISOString();
};

/** Text for a <t>, keeping spaces and line breaks. */
const tText = (s: string) => `<t${/^\s|\s$|\n/.test(s) ? ' xml:space="preserve"' : ''}>${xml(s)}</t>`;

// ---------------------------------------------------------------- writing notes and comments

/** The workbook's people (for threaded comments), shared by every sheet. */
export class Persons {
  /** Each person written: id to name, in the order first used. */
  private people = new Map<string, string>();
  /** The id given to a name first used without an id of the file's (a person made here). */
  private byName = new Map<string, string>();
  /** `kept`: the people the file listed, with their ids (and sign-in names) as it had them. */
  constructor(private kept: { name: string; id: string; userId?: string; providerId?: string }[] = []) {}
  /**
   * A person's id. `personId` is the one the file gave the author of a comment: it is used while the
   * file's list still names that person so (two people with one name stay two), else the name decides.
   */
  id(name: string, personId?: string): string {
    const key = name || 'Author';
    if (personId && isGuid(personId) && this.kept.some((p) => p.id === personId && p.name === name)) {
      if (!this.people.has(personId)) this.people.set(personId, key);
      if (!this.byName.has(key)) this.byName.set(key, personId);
      return personId;
    }
    let id = this.byName.get(key);
    if (!id) {
      id = this.kept.find((p) => p.name === key && isGuid(p.id) && !this.people.has(p.id))?.id ?? stableGuid('person:' + key);
      this.byName.set(key, id);
      if (!this.people.has(id)) this.people.set(id, key);
    }
    return id;
  }
  get size(): number { return this.people.size; }
  toXml(): string {
    const people = [...this.people].map(([id, name]) => {
      const k = this.kept.find((p) => p.id === id);
      return `<person displayName="${xml(name)}" id="${id}" userId="${xml(k?.userId ?? name)}" providerId="${xml(k?.providerId ?? 'None')}"/>`;
    }).join('');
    return `<personList xmlns="${TC_NS}" xmlns:x="${MAIN}">${people}</personList>`;
  }
}

/** The parts for a sheet's notes and comments (null when it has none). */
export function notesParts(s: Sheet, sheetNo: number, persons: Persons, usedIds = new Set<string>()): { comments: string; vml: string; threaded: string | null } | null {
  if (!s.notes.size) return null;
  const list = [...s.notes].sort((a, b) => rowOf(a[0]) - rowOf(b[0]) || colOf(a[0]) - colOf(b[0]));
  const authors: string[] = [];
  const authorNo = (name: string) => {
    let i = authors.indexOf(name);
    if (i < 0) { authors.push(name); i = authors.length - 1; }
    return i;
  };
  const comments: string[] = [];
  const threads: string[] = [];
  const shapes: string[] = [];
  list.forEach(([k, n], i) => {
    const r = rowOf(k), c = colOf(k);
    const ref = cellName(r, c);
    const bold = '<rPr><b/><sz val="9"/><color indexed="81"/><rFont val="Tahoma"/><family val="2"/></rPr>';
    const plain = '<rPr><sz val="9"/><color indexed="81"/><rFont val="Tahoma"/><family val="2"/></rPr>';
    if (n.kind === 'comment') {
      // the ids the file gave the comment and its replies, where no other comment in the workbook has taken them (a copy keeps none)
      // (one made here: an id from its cell, author and date, the same on every save; a clash, the next one made from it)
      const idOf = (kept: string | undefined, seed: string) => {
        let id = isGuid(kept) && !usedIds.has(kept) ? kept : stableGuid(seed);
        for (let k = 1; usedIds.has(id) && k < 100; k++) id = stableGuid(seed + ':' + k);
        if (usedIds.has(id)) id = newGuid();
        usedIds.add(id);
        return id;
      };
      const seed = `${sheetNo}:${ref}:${n.author}:${n.date}`;
      const id = idOf(n.tcIds?.id, seed);
      const one = (note: CommentNote, extra: string, noteId: string, person?: string) =>
        `<threadedComment ref="${ref}" dT="${tcDate(note.date)}" personId="${persons.id(note.author, person)}" id="${noteId}"${extra}><text>${xml(note.text)}</text></threadedComment>`;
      threads.push(one(n, '', id, n.tcIds?.person).replace('><text>', `${n.done ? ' done="1"' : ''}><text>`));
      (n.replies ?? []).forEach((rep, j) => threads.push(one(rep, ` parentId="${id}"`, idOf(n.tcIds?.replies[j], `${seed}:${j}:${rep.author}:${rep.date}`), n.tcIds?.replyPeople?.[j])));
      // (every line indented, as Excel indents the text it copies there: a "Reply:" line the person
      // typed is indented too, so only the ones this writes start a reply)
      // (a reply's author on the marker line: one typed as "Note: this" was read as a note by Note)
      const indent = (t: string) => t.split('\n').map((line) => `    ${line}`).join('\n');
      const body = ['[Threaded comment]', '', COPY_WORDS, '',
        'Comment:', indent(n.text), ...(n.replies ?? []).flatMap((rep) => [`Reply:${rep.author ? ` ${rep.author}` : ''}`, indent(rep.text)])].join('\n');
      comments.push(`<comment ref="${ref}" authorId="${authorNo(`tc=${id}`)}"><text><r>${plain}${tText(body)}</r></text></comment>`);
    } else {
      // the author's name in bold first, as Excel starts a note, unless the note didn't have it
      // (a note from a file, unchanged: its text as the file had it, with its formatting)
      const kept = n.xl && n.xl.text === n.text && n.xl.author === n.author && JSON.stringify(n.xl.runs ?? null) === JSON.stringify(noteRuns(n)) ? n.xl.xml : null;
      // its words with their looks (bold, italic, underline, strikethrough, sub- and superscript), as Excel's rich note text
      const words = (lead: string) => {
        const runs = noteRuns(n);
        if (!runs) return `<r>${plain}${tText(lead + noteText(n))}</r>`;
        return runs.map((x, i) => `<r>${noteRPr(x)}${tText((i === 0 ? lead : '') + x.text)}</r>`).join('');
      };
      const head = kept !== null ? kept : n.author && !n.noAuthorLine ? `<r>${bold}${tText(n.author + ':')}</r>${words('\n')}` : words('');
      comments.push(`<comment ref="${ref}" authorId="${authorNo(n.author)}"><text>${head}</text></comment>`);
    }
    // the box, beside the cell, a little up (as Excel places a new note)
    const top = Math.max(0, r - 1);
    const visible = n.kind === 'note' && n.shown;
    shapes.push(
      `<v:shape id="_x0000_s${sheetNo * 1024 + 1 + i}" type="#_x0000_t202" style="position:absolute;margin-left:0;margin-top:0;width:108pt;height:59.25pt;z-index:${i + 1};visibility:${visible ? 'visible' : 'hidden'}" fillcolor="#ffffe1" o:insetmode="auto">` +
      '<v:fill color2="#ffffe1"/><v:shadow on="t" color="black" obscured="t"/><v:path o:connecttype="none"/>' +
      '<v:textbox style="mso-direction-alt:auto"><div style="text-align:left"></div></v:textbox>' +
      `<x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/><x:Anchor>${c + 1}, 15, ${top}, 10, ${c + 3}, 15, ${top + 4}, 4</x:Anchor>` +
      `<x:AutoFill>False</x:AutoFill><x:Row>${r}</x:Row><x:Column>${c}</x:Column>${visible ? '<x:Visible/>' : ''}</x:ClientData></v:shape>`,
    );
  });
  const commentsXml = `<comments xmlns="${MAIN}"><authors>${authors.map((a) => `<author>${xml(a)}</author>`).join('')}</authors><commentList>${comments.join('')}</commentList></comments>`;
  const vml = '<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">' +
    `<o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="${sheetNo}"/></o:shapelayout>` +
    '<v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe"><v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>' +
    `${shapes.join('')}</xml>`;
  const threaded = threads.length ? `<ThreadedComments xmlns="${TC_NS}" xmlns:x="${MAIN}">${threads.join('')}</ThreadedComments>` : null;
  return { comments: commentsXml, vml, threaded };
}

// ---------------------------------------------------------------- reading notes and comments

/**
 * A run's properties in a note as Excel writes them (CT_RPrElt, ECMA-376 Part 1, 18.4.7: b, i,
 * strike, u, vertAlign, then the note's own 9 pt Tahoma).
 */
export function noteRPr(r: NoteRun): string {
  return `<rPr>${r.bold ? '<b/>' : ''}${r.italic ? '<i/>' : ''}${r.strike ? '<strike/>' : ''}${r.underline ? '<u/>' : ''}${r.sub ? '<vertAlign val="subscript"/>' : r.sup ? '<vertAlign val="superscript"/>' : ''}<sz val="9"/><color indexed="81"/><rFont val="Tahoma"/><family val="2"/></rPr>`;
}

/** A note's text element's runs with their looks (CT_RPrElt: b, i, u, strike, vertAlign; a val of 0 or false turns one off). */
export function noteTextRuns(el: Element | null): NoteRun[] {
  if (!el) return [];
  const t = kid(el, 't');
  if (t) return [{ text: (t.textContent ?? '').replace(/\r\n?/g, '\n') }];
  return kids(el, 'r').map((r) => {
    const pr = kid(r, 'rPr');
    const on = (name: string) => { const e = pr && kid(pr, name); if (!e) return false; const v = e.getAttribute('val'); return name === 'u' ? v !== 'none' : v !== '0' && v !== 'false'; };
    const va = pr && kid(pr, 'vertAlign')?.getAttribute('val');
    return { text: (kid(r, 't')?.textContent ?? '').replace(/\r\n?/g, '\n'), ...(on('b') ? { bold: true } : {}), ...(on('i') ? { italic: true } : {}), ...(on('u') ? { underline: true } : {}), ...(on('strike') ? { strike: true } : {}), ...(va === 'subscript' ? { sub: true } : va === 'superscript' ? { sup: true } : {}) };
  });
}

/** A comment's text (all its runs). */
function richText(el: Element | null): string {
  if (!el) return '';
  const t = kid(el, 't');
  if (t) return t.textContent ?? '';
  return kids(el, 'r').map((r) => kid(r, 't')?.textContent ?? '').join('');
}

/**
 * The elements of a VML drawing with this name (v:shape), each with its opening tag and what is in it (undefined for a
 * self-closing one). Read as text, as Excel's VML isn't always well-formed XML, and once through: one that is never closed ends the reading.
 */
export function vmlElements(vml: string, name: string): { all: string; open: string; inside: string | undefined }[] {
  const out: { all: string; open: string; inside: string | undefined }[] = [], close = `</${name}>`;
  for (let at = vml.indexOf(`<${name}`); at >= 0;) {
    const after = at + name.length + 1;
    if (/[\w:.-]/.test(vml[after] ?? '')) { at = vml.indexOf(`<${name}`, after); continue; }
    const tag = vml.indexOf('>', after);
    if (tag < 0) break;
    const open = vml.slice(at, tag + 1);
    let end = tag + 1;
    if (open.endsWith('/>')) out.push({ all: open, open, inside: undefined });
    else {
      const to = vml.indexOf(close, end);
      if (to < 0) break;
      out.push({ all: vml.slice(at, to + close.length), open, inside: vml.slice(end, to) });
      end = to + close.length;
    }
    at = vml.indexOf(`<${name}`, end);
  }
  return out;
}

/** Cells whose note Excel shows all the time, from the VML drawing (read as text: Excel's VML isn't always well-formed XML). */
export function shownNotes(vml: string | null): Set<number> {
  const out = new Set<number>();
  if (!vml) return out;
  // (a self-closing shape is one on its own, not the start of the next shape's text, as xlsx-ole.ts reads them)
  for (const { open, inside } of vmlElements(vml, 'v:shape')) {
    if (inside === undefined) continue;
    const row = /<x:Row>\s*(\d+)\s*<\/x:Row>/.exec(inside), col = /<x:Column>\s*(\d+)\s*<\/x:Column>/.exec(inside);
    if (!row || !col) continue;
    if (/<x:Visible\s*\/?>/.test(inside) || /visibility:\s*visible/.test(open)) out.add(keyOf(Number(row[1]), Number(col[1])));
  }
  return out;
}

/**
 * The notes and comments of a sheet: its comments part, the cells whose notes stay shown, and
 * its threaded comments with the workbook's people.
 */
export function readNotes(comments: Document | null, shown: Set<number>, threaded: Document | null, persons: Document | null): Map<number, CellNote> {
  const out = new Map<number, CellNote>();
  const people = new Map<string, string>();
  if (persons) for (const p of Array.from(persons.getElementsByTagNameNS(TC_NS, 'person'))) people.set(p.getAttribute('id') ?? '', p.getAttribute('displayName') ?? '');
  // threaded comments: each top one with the replies that name it as their parent
  if (threaded) {
    const all = Array.from(threaded.getElementsByTagNameNS(TC_NS, 'threadedComment'));
    const tops = new Map<string, { key: number; note: CellNote }>();
    for (const t of all) {
      if (t.getAttribute('parentId')) continue;
      const R = parseRange(t.getAttribute('ref') ?? '');
      if (!R) continue;
      const note: CellNote = {
        kind: 'comment', author: people.get(t.getAttribute('personId') ?? '') ?? '', date: readTcDate(t.getAttribute('dT')),
        text: kid(t, 'text')?.textContent ?? '', ...(t.getAttribute('done') === '1' || t.getAttribute('done') === 'true' ? { done: true } : {}),
      };
      const id = t.getAttribute('id') ?? '';
      if (isGuid(id)) note.tcIds = { id, replies: [], person: t.getAttribute('personId') ?? undefined, replyPeople: [] };
      tops.set(id, { key: keyOf(R.r1, R.c1), note });
    }
    for (const t of all) {
      const top = tops.get(t.getAttribute('parentId') ?? '');
      if (!top) continue;
      top.note.tcIds?.replies.push(t.getAttribute('id') ?? '');
      top.note.tcIds?.replyPeople?.push(t.getAttribute('personId') ?? undefined);
      (top.note.replies ??= []).push({ author: people.get(t.getAttribute('personId') ?? '') ?? '', date: readTcDate(t.getAttribute('dT')), text: kid(t, 'text')?.textContent ?? '' });
    }
    for (const { key, note } of tops.values()) if (!out.has(key)) out.set(key, note);
  }
  if (comments) {
    const root = comments.documentElement;
    const authors = kids(kid(root, 'authors'), 'author').map((a) => a.textContent ?? '');
    for (const c of kids(kid(root, 'commentList'), 'comment')) {
      const R = parseRange(c.getAttribute('ref') ?? '');
      if (!R) continue;
      const key = keyOf(R.r1, R.c1);
      const author = authors[Number(c.getAttribute('authorId') ?? 0)] ?? '';
      // a threaded comment's plain copy: the comment itself is read above, or, in a file that lost its threaded comments, from its copy
      if (out.has(key)) continue;
      if (author.startsWith('tc=')) {
        const lost = commentFromCopy(richText(kid(c, 'text')).replace(/\r\n?/g, '\n'));
        if (lost) out.set(key, lost);
        continue;
      }
      let text = richText(kid(c, 'text')).replace(/\r\n?/g, '\n');
      const all = noteTextRuns(kid(c, 'text'));
      let from = 0;
      // Excel starts a note with its author's name in bold: that is the note's author, not its text
      const authorLine = !!author && text.startsWith(author + ':');
      if (authorLine) { from = author.length + 1 + (text[author.length + 1] === '\n' ? 1 : 0); text = text.slice(from); }
      // its words' looks (bold, italic, subscripts…), while the runs spell the text
      const runs = all.map((x) => x.text).join('').slice(from) === text ? cleanNoteRuns(sliceNoteRuns(all, from, from + text.length)) : null;
      // its text element as it is, to write back while the note is unchanged (it keeps the runs' looks)
      const el = kid(c, 'text');
      // (without the namespace each piece is given on its own: the comments part has it already)
      const xl = el ? { xml: Array.from(el.childNodes).map((n) => new XMLSerializer().serializeToString(n).replace(/<[^>]+>/g, (tag) => tag.split(` xmlns="${MAIN}"`).join(''))).join(''), text, author, runs } : undefined;
      out.set(key, { kind: 'note', author, date: '', text, ...(runs ? { runs } : {}), ...(shown.has(key) ? { shown: true } : {}), ...(author && !authorLine ? { noAuthorLine: true as const } : {}), ...(xl ? { xl } : {}) });
    }
  }
  return out;
}

/** A threaded comment read back from the note Excel keeps beside it for older versions ("[Threaded comment] … Comment: … Reply: …"); in another language, the note's whole text. */
function commentFromCopy(text: string): CellNote | null {
  const at = text.startsWith('[Threaded comment]') ? text.indexOf('\nComment:\n') : -1;
  // (this program's own copy, which indents every line and names each reply's author on its Reply
  // line; Excel's own indents the first line of each text and names nobody)
  const ours = text.includes(COPY_WORDS);
  const said = (t: string) => (ours ? t.split('\n').map((line) => line.replace(/^ {4}/, '')).join('\n') : t.replace(/^ {4}/, '')).trim();
  // (a reply written by an older version of this program had the author before the words,
  // "Researcher: Done": it stays part of them, as it does in Excel's copy, rather than read a note
  // typed as "Note: this" as a person called Note)
  const reply = (t: string) => {
    if (!ours) return { author: '', date: '', text: said(t) };
    const to = t.indexOf('\n');
    return { author: (to < 0 ? t : t.slice(0, to)).trim(), date: '', text: said(to < 0 ? '' : t.slice(to + 1)) };
  };
  if (at < 0) return text.trim() ? { kind: 'comment', author: '', date: '', text: text.trim() } : null;
  // (in this program's copy only an unindented "Reply:" starts one, since a line the person typed is
  // indented with the rest; in Excel's, the marker line of its own, as it was read before)
  const [first, ...replies] = text.slice(at + '\nComment:\n'.length).split(ours ? /\nReply:(?=[ \n]|$)/ : /\nReply:\n(?= {4}|$)/);
  if (!said(first) && !replies.length) return null;
  return { kind: 'comment', author: '', date: '', text: said(first), ...(replies.length ? { replies: replies.map(reply) } : {}) };
}

// ---------------------------------------------------------------- data validation

const KIND_TO_XL: Record<ValidationKind, string> = { any: 'none', whole: 'whole', decimal: 'decimal', list: 'list', date: 'date', time: 'time', length: 'textLength', custom: 'custom' };
const XL_TO_KIND: Record<string, ValidationKind> = { none: 'any', whole: 'whole', decimal: 'decimal', list: 'list', date: 'date', time: 'time', textLength: 'length', custom: 'custom' };
const OPS: ValidationOp[] = ['between', 'notBetween', 'equal', 'notEqual', 'greaterThan', 'lessThan', 'greaterThanOrEqual', 'lessThanOrEqual'];

/**
 * A limit or list as Excel writes it in formula1/formula2 (null when it can't be written). A date
 * is written `dateShift` lower in a workbook counting from 1904 (1462; see DAYS_1900_TO_1904).
 */
function formulaFor(kind: ValidationKind, text: string | undefined, fn: (f: string) => string, dateShift = 0): string | null {
  const t = (text ?? '').trim();
  if (!t) return null;
  if (t.startsWith('=')) return t.length > 1 ? fn(t.slice(1)) : null;
  if (kind === 'list') return `"${t.replace(/"/g, '""')}"`;
  if (kind === 'custom') return fn(t);
  const n = limitNumber(kind, t);
  return n === null ? null : String(kind === 'date' ? n - dateShift : n);
}

/** The most characters Excel takes in a drop-down list typed as its items. */
const MAX_TYPED_LIST = 255;

/**
 * A sheet's data validation rules as Excel writes them ('' for none). `fn` puts Excel's prefixes on
 * newer functions; `longList` gives a list typed as items that Excel can't hold typed (too long, or an
 * item with a comma) as a range of cells holding them.
 */
export function validationsXml(list: Validation[], fn: (f: string) => string, longList?: (text: string) => string, dateShift = 0): string {
  const rules: string[] = [];
  for (const v of list) {
    if (!v.ranges.length) continue;
    const typed = (v.value1 ?? '').trim();
    const typedList = v.kind === 'list' && !typed.startsWith('=');
    // a typed list as Excel has it: its items joined by commas (as typed, when no item was put in quotes);
    // too long for Excel, or with an item holding a comma (which Excel would split), it goes on the hidden sheet
    const items = typedList ? typedListItems(typed) : [];
    const asTyped = typed.split(',').map((x) => x.trim()).filter((x) => x !== '');
    const excelText = typedList && (asTyped.length !== items.length || asTyped.some((x, i) => x !== items[i])) ? items.join(',') : typed;
    // (an item typed in quotes that starts with =, "=A1", is text: without the quotes it would be a formula)
    const eqLead = typedList && excelText.trim().startsWith('=');
    const long = typedList && !!longList && (excelText.length > MAX_TYPED_LIST || items.some((x) => x.includes(',')) || eqLead);
    const f1 = v.kind === 'any' ? null : long ? longList!(typed) : formulaFor(v.kind, typedList ? (eqLead ? typed : excelText) : v.value1, fn, dateShift);
    if (v.kind !== 'any' && f1 === null) continue;
    const comparing = v.kind !== 'any' && v.kind !== 'list' && v.kind !== 'custom';
    const op = v.op ?? 'between';
    const f2 = comparing && (op === 'between' || op === 'notBetween') ? formulaFor(v.kind, v.value2, fn, dateShift) : null;
    if (comparing && (op === 'between' || op === 'notBetween') && f2 === null) continue;
    const attrs = [
      v.kind !== 'any' ? `type="${KIND_TO_XL[v.kind]}"` : '',
      v.alertStyle && v.alertStyle !== 'stop' ? `errorStyle="${v.alertStyle}"` : '',
      comparing && op !== 'between' ? `operator="${op}"` : '',
      v.noBlank ? '' : 'allowBlank="1"',
      // (Excel's showDropDown is the other way round: 1 hides the drop-down)
      v.kind === 'list' && v.noDropDown ? 'showDropDown="1"' : '',
      v.hidePrompt ? '' : 'showInputMessage="1"',
      v.noAlert ? '' : 'showErrorMessage="1"',
      v.alertTitle ? `errorTitle="${xmlAttr(v.alertTitle)}"` : '',
      v.alert ? `error="${xmlAttr(v.alert)}"` : '',
      v.promptTitle ? `promptTitle="${xmlAttr(v.promptTitle)}"` : '',
      v.prompt ? `prompt="${xmlAttr(v.prompt)}"` : '',
      `sqref="${v.ranges.map(rangeName).join(' ')}"`,
    ].filter(Boolean).join(' ');
    rules.push(`<dataValidation ${attrs}>${f1 !== null ? `<formula1>${xml(f1)}</formula1>` : ''}${f2 !== null ? `<formula2>${xml(f2)}</formula2>` : ''}</dataValidation>`);
  }
  return rules.length ? `<dataValidations count="${rules.length}">${rules.join('')}</dataValidations>` : '';
}

/** A formula1/formula2 back as the dialog has it typed (a date `dateShift` higher, from a workbook counting from 1904). */
export function readLimit(kind: ValidationKind, f: string | null | undefined, dateShift = 0): string | undefined {
  if (f === null || f === undefined) return undefined;
  // (in this program's spelling: Excel's _xlfn., _xlws. and _xlpm. prefixes off)
  // (with no leading = of its own, which some writers add: Excel writes none)
  const t = readFileFormula(f.trim().replace(/^=/, '')).slice(1);
  if (kind === 'list') {
    const lit = /^"((?:[^"]|"")*)"$/.exec(t);
    return lit ? fromExcelTypedList(lit[1].replace(/""/g, '"')) : '=' + t;
  }
  if (kind === 'custom') return '=' + t;
  const n = Number(t);
  return t !== '' && Number.isFinite(n) ? limitText(kind, kind === 'date' ? n + dateShift : n) : '=' + t;
}

const ranges = (sqref: string): Range[] => sqref.split(/\s+/).map((p) => parseRange(p)).filter((r): r is Range => !!r);
const on = (v: string | null) => v === '1' || v === 'true';

function readRule(el: Element, sqref: string, f1: string | null | undefined, f2: string | null | undefined, dateShift = 0): Validation | null {
  const R = ranges(sqref);
  if (!R.length) return null;
  const kind = XL_TO_KIND[el.getAttribute('type') ?? 'none'] ?? 'any';
  const opAttr = el.getAttribute('operator') as ValidationOp | null;
  const op = opAttr && OPS.includes(opAttr) ? opAttr : 'between';
  const style = el.getAttribute('errorStyle');
  const rule: Omit<Validation, 'id' | 'ranges'> = {
    kind,
    ...(kind !== 'any' && kind !== 'list' && kind !== 'custom' && op !== 'between' ? { op } : {}),
    ...(kind !== 'any' && f1 !== undefined && f1 !== null ? { value1: readLimit(kind, f1, dateShift) } : {}),
    ...(f2 !== undefined && f2 !== null && (op === 'between' || op === 'notBetween') ? { value2: readLimit(kind, f2, dateShift) } : {}),
    ...(on(el.getAttribute('allowBlank')) ? {} : { noBlank: true }),
    ...(kind === 'list' && on(el.getAttribute('showDropDown')) ? { noDropDown: true } : {}),
    ...(on(el.getAttribute('showInputMessage')) ? {} : { hidePrompt: true }),
    ...(on(el.getAttribute('showErrorMessage')) ? {} : { noAlert: true }),
    ...(style === 'warning' || style === 'information' ? { alertStyle: style as AlertStyle } : {}),
    ...(el.getAttribute('promptTitle') ? { promptTitle: el.getAttribute('promptTitle')! } : {}),
    ...(el.getAttribute('prompt') ? { prompt: el.getAttribute('prompt')! } : {}),
    ...(el.getAttribute('errorTitle') ? { alertTitle: el.getAttribute('errorTitle')! } : {}),
    ...(el.getAttribute('error') ? { alert: el.getAttribute('error')! } : {}),
  };
  return newValidation(R, rule);
}

/** A sheet's data validation rules: the standard ones, and Excel 2010's in the sheet's extensions. */
/** A sheet's data validation rules; `dateShift` is 1462 in a workbook counting its dates from 1904. */
export function readValidations(ws: Element, dateShift = 0): Validation[] {
  const out: Validation[] = [];
  for (const el of kids(kid(ws, 'dataValidations'), 'dataValidation')) {
    const v = readRule(el, el.getAttribute('sqref') ?? '', kid(el, 'formula1')?.textContent, kid(el, 'formula2')?.textContent, dateShift);
    if (v) out.push(v);
  }
  for (const el of Array.from(ws.getElementsByTagNameNS(X14_NS, 'dataValidation'))) {
    const sq = el.getElementsByTagNameNS(XM_NS, 'sqref')[0]?.textContent ?? '';
    const f = (name: string) => kid(el, name)?.getElementsByTagNameNS(XM_NS, 'f')[0]?.textContent;
    const v = readRule(el, sq, f('formula1'), f('formula2'), dateShift);
    if (v) out.push(v);
  }
  return out;
}
