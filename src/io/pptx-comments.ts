// Comments on slides in PowerPoint files. They are written as PowerPoint's comments of the
// standard (ECMA-376) kind, which every version of PowerPoint, Keynote, LibreOffice and Google
// Slides opens: a list of the people who wrote them (ppt/commentAuthors.xml) and each slide's
// comments in a part of its own, pinned to a point. Replies use PowerPoint 2013's threading, and
// the Resolved mark (which that kind of comment has no place for) goes in an extension of ours
// that other programs pass over. Files from PowerPoint 365, whose newer comments are kept
// elsewhere (ppt/comments/modernComment_*.xml), are read too, with their words' looks. That kind
// of comment's text is plain, so a note's looks (bold, italic, sub- and superscripts set on its
// card) go in an extension of ours too: PowerPoint shows the words, and they open here with them.

import { dmlFraction } from './dml-color';
import { COMMENT_UNITS, cleanNoteRuns, initials, noteRuns, type CommentNote, type NoteRun, type PinnedComment } from '../document/comments';
import { kid, kids, xml, emuOf, runTextOf } from './ooxml';

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const P_NS = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const P15_NS = 'http://schemas.microsoft.com/office/powerpoint/2012/main';
/** PowerPoint 2013's extension saying which comment a reply answers. */
const THREADING = '{C676402C-5697-4E1C-873F-D02D1690AC5C}';
/** Ours, marking a resolved comment. */
const DONE_EXT = '{4F3C2A7E-1D5B-4C8E-9A61-3B0E7D2F5C14}';
const CI_NS = 'urn:chem-illustrator:slides';
/** Ours, a note's words' looks (its text in pieces, as JSON). */
const LOOKS_EXT = '{8B2E6D41-5C7A-4F09-B3D8-2A9E1C47F6B5}';

export const COMMENT_CT = {
  authors: 'application/vnd.openxmlformats-officedocument.presentationml.commentAuthors+xml',
  comments: 'application/vnd.openxmlformats-officedocument.presentationml.comments+xml',
};
export const COMMENT_REL = {
  authors: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/commentAuthors',
  comments: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments',
  /** PowerPoint 365's. */
  modernAuthors: 'http://schemas.microsoft.com/office/2018/10/relationships/authors',
  modernComments: 'http://schemas.microsoft.com/office/2018/10/relationships/comments',
};

/** Comment positions are in PowerPoint's old "master units", eight to a point. */
const UNITS = COMMENT_UNITS;

/** A position's coordinate in points: a plain number is in `per` to the point; a universal measure ("2in", ST_UniversalMeasure) is as written. */
function pointsOf(v: string | null | undefined, per: number): number {
  const t = (v ?? '').trim();
  if (!t) return 0;
  // (anything Number() reads, "+800" and "8e2" too, is a plain number; only a value with a unit goes through emuOf)
  const n = Number(t);
  return (Number.isFinite(n) ? n / per : emuOf(t) / 12700) || 0;
}

/** A date as PowerPoint writes it on a comment (no time zone letter: it is read as UTC here). */
const pptDate = (iso: string): string | null => {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? null : d.toISOString().slice(0, -1);
};

/**
 * The comment parts for a deck: the authors' list (null when no slide has comments) and each
 * slide's list of comments (null for a slide without).
 */
export function writeSlideComments(slides: (PinnedComment[] | undefined)[]): { authors: string | null; slides: (string | null)[] } {
  // an author by the file's id and name where an id was kept (two people of one name stay two, and
  // two people of two files' notes with one id but two names stay two), else by name
  const authors = new Map<string, { id: number; last: number; name: string }>();
  // (a note written here goes to the first of the file's people with its author's name)
  const firstOf = new Map<string, string>();
  for (const list of slides) for (const c of list ?? []) for (const n of [c, ...(c.replies ?? [])]) {
    const name = n.author || 'Author';
    if (n.pptAuthor !== undefined && !firstOf.has(name)) firstOf.set(name, JSON.stringify([n.pptAuthor, name]));
  }
  const author = (n: CommentNote) => {
    const name = n.author || 'Author';
    const key = n.pptAuthor !== undefined ? JSON.stringify([n.pptAuthor, name]) : firstOf.get(name) ?? `name ${name}`;
    let a = authors.get(key);
    if (!a) authors.set(key, (a = { id: authors.size, last: 0, name }));
    return a;
  };
  const out = slides.map((list) => {
    if (!list?.length) return null;
    const cms: string[] = [];
    for (const c of list) {
      const pos = `<p:pos x="${Math.round(c.x * UNITS)}" y="${Math.round(c.y * UNITS)}"/>`;
      const note = (n: CommentNote, ext: string) => {
        const a = author(n);
        const idx = ++a.last;
        const runs = noteRuns(n);
        const all = ext + (runs ? `<p:ext uri="${LOOKS_EXT}"><ci:looks xmlns:ci="${CI_NS}">${xml(JSON.stringify(runs))}</ci:looks></p:ext>` : '');
        const date = pptDate(n.date);
        cms.push(`<p:cm authorId="${a.id}"${date ? ` dt="${date}"` : ''} idx="${idx}">${pos}<p:text>${xml(n.text)}</p:text>${all ? `<p:extLst>${all}</p:extLst>` : ''}</p:cm>`);
        return { authorId: a.id, idx };
      };
      const done = c.done ? `<p:ext uri="${DONE_EXT}"><ci:done xmlns:ci="${CI_NS}"/></p:ext>` : '';
      // Without a time-zone bias PowerPoint reads dt as local time, so say it is UTC.
      const top = note(c, `<p:ext uri="${THREADING}"><p15:threadingInfo xmlns:p15="${P15_NS}" timeZoneBias="0"/></p:ext>${done}`);
      for (const r of c.replies ?? []) {
        note(r, `<p:ext uri="${THREADING}"><p15:threadingInfo xmlns:p15="${P15_NS}" timeZoneBias="0"><p15:parentCm authorId="${top.authorId}" idx="${top.idx}"/></p15:threadingInfo></p:ext>`);
      }
    }
    return `${HEAD}<p:cmLst xmlns:p="${P_NS}">${cms.join('')}</p:cmLst>`;
  });
  if (!authors.size) return { authors: null, slides: out };
  const list = [...authors.values()].map(({ name, ...a }) => `<p:cmAuthor id="${a.id}" name="${xml(name)}" initials="${xml(initials(name) || 'A')}" lastIdx="${a.last}" clrIdx="${a.id % 8}"/>`);
  return { authors: `${HEAD}<p:cmAuthorLst xmlns:p="${P_NS}">${list.join('')}</p:cmAuthorLst>`, slides: out };
}

type AuthorOf = (id: string) => Pick<CommentNote, 'author' | 'pptAuthor'>;

/**
 * The author of a note read from a file, by the author's id: the name, and the id too when another
 * of the file's people has that name (the names counted once, not for each note).
 */
function authorsOf(authors: Map<string, string>): AuthorOf {
  const counts = new Map<string, number>();
  for (const name of authors.values()) counts.set(name, (counts.get(name) ?? 0) + 1);
  return (id) => {
    const author = authors.get(id) ?? '';
    return authors.has(id) && (counts.get(author) ?? 0) > 1 ? { author, pptAuthor: id } : { author };
  };
}

/** PowerPoint's comment authors by id (from either kind of authors' list). */
export function readCommentAuthors(doc: Document | null): Map<string, string> {
  const out = new Map<string, string>();
  for (const a of doc ? [...doc.documentElement.children] : []) {
    if (a.localName === 'cmAuthor' || a.localName === 'author') out.set(a.getAttribute('id') ?? '', a.getAttribute('name') ?? '');
  }
  return out;
}

/**
 * A date read from a comment, as an ISO date. PowerPoint's have no time zone letter: they are
 * local time when `bias` (its timeZoneBias, minutes to add to reach UTC) is given, else UTC.
 */
const isoDate = (s: string | null, bias = 0): string => {
  if (!s) return '';
  const zoned = /[zZ]|[+-]\d\d:?\d\d$/.test(s);
  const d = new Date(zoned ? s : `${s}Z`);
  if (!zoned) d.setTime(d.getTime() + bias * 60000);
  return isNaN(d.getTime()) ? '' : d.toISOString();
};

/** A slide's comments of the standard kind (replies under their comment). */
export function readLegacyComments(doc: Document | null, authors: Map<string, string>, firstId = 0): PinnedComment[] {
  if (!doc) return [];
  const out: PinnedComment[] = [];
  const byKey = new Map<string, PinnedComment>();
  const authorOf = authorsOf(authors);
  let id = firstId;
  for (const cm of kids(doc.documentElement, 'cm')) {
    const aid = cm.getAttribute('authorId') ?? '';
    const ext = kids(kid(cm, 'extLst'), 'ext');
    const threading = ext.map((e) => kid(e, 'threadingInfo')).find(Boolean);
    const bias = Number(threading?.getAttribute('timeZoneBias') ?? 0) || 0;
    const text = kid(cm, 'text')?.textContent ?? '';
    const runs = looksOf(ext.find((e) => e.getAttribute('uri') === LOOKS_EXT), text);
    const note: CommentNote = { ...authorOf(aid), date: isoDate(cm.getAttribute('dt'), bias), text, ...(runs ? { runs } : {}) };
    const parent = threading ? kid(threading, 'parentCm') : null;
    const up = parent ? byKey.get(`${parent.getAttribute('authorId')} ${parent.getAttribute('idx')}`) : undefined;
    // (a reply to a reply goes under the same comment: replies are found by their own key too)
    if (up) { (up.replies ??= []).push(note); byKey.set(`${aid} ${cm.getAttribute('idx')}`, up); continue; }
    const pos = kid(cm, 'pos');
    const c: PinnedComment = { id: id++, x: pointsOf(pos?.getAttribute('x'), UNITS), y: pointsOf(pos?.getAttribute('y'), UNITS), ...note };
    if (ext.some((e) => e.getAttribute('uri') === DONE_EXT)) c.done = true;
    byKey.set(`${aid} ${cm.getAttribute('idx')}`, c);
    out.push(c);
  }
  return out;
}

/** A note's looks from our extension, while they say what its text says. */
function looksOf(ext: Element | undefined, text: string): NoteRun[] | null {
  const raw = ext ? kid(ext, 'looks')?.textContent : null;
  if (!raw) return null;
  try {
    const got = JSON.parse(raw) as unknown;
    if (!Array.isArray(got) || !got.every((r) => r && typeof r === 'object' && typeof (r as NoteRun).text === 'string')) return null;
    const runs = cleanNoteRuns(got as NoteRun[]);
    return runs && runs.map((r) => r.text).join('') === text ? runs : null;
  } catch { return null; }
}

/** PowerPoint 365's comment text in pieces with their looks (a:rPr b, i, u, strike, baseline), or null when it has none. */
function bodyRuns(el: Element | null): NoteRun[] | null {
  const out: NoteRun[] = [];
  kids(kid(el, 'txBody'), 'p').forEach((p, i) => {
    if (i) out.push({ text: '\n' });
    // (a field, such as an @mention, is a run of text with its own look too)
    for (const r of kids(p).filter((k) => k.localName === 'r' || k.localName === 'fld' || k.localName === 'br')) {
      // (a line break in the paragraph, Shift+Enter: a:br, ECMA-376 Part 1, 21.1.2.2.1)
      if (r.localName === 'br') { out.push({ text: '\n' }); continue; }
      const pr = kid(r, 'rPr');
      const at = (n: string) => pr?.getAttribute(n);
      const base = dmlFraction(at('baseline'), 0);
      out.push({ text: runTextOf(kid(r, 't')?.textContent ?? ''), bold: at('b') === '1' || at('b') === 'true', italic: at('i') === '1' || at('i') === 'true', underline: !!at('u') && at('u') !== 'none', strike: !!at('strike') && at('strike') !== 'noStrike', sub: base < 0, sup: base > 0 });
    }
  });
  return cleanNoteRuns(out);
}

/** A note read from PowerPoint 365, with its looks while its pieces say what its text says. */
function modernNote(el: Element, authorOf: AuthorOf, created: string | null): CommentNote {
  const text = bodyText(el);
  const runs = bodyRuns(el);
  return { ...authorOf(el.getAttribute('authorId') ?? ''), date: isoDate(created), text, ...(runs && runs.map((r) => r.text).join('') === text ? { runs } : {}) };
}

/** The plain text of PowerPoint 365's comment text (its paragraphs on lines of their own). */
// (a line break in a paragraph, a:br, is a new line too: ECMA-376 Part 1, 21.1.2.2.1)
const bodyText = (el: Element | null): string => kids(kid(el, 'txBody'), 'p').map((p) => [...p.getElementsByTagName('*')].filter((e) => e.localName === 't' || e.localName === 'br').map((e) => (e.localName === 'br' ? '\n' : runTextOf(e.textContent ?? ''))).join('')).join('\n');

/**
 * A slide's comments of PowerPoint 365's kind. They hang on the slide or an object rather than a
 * point; each is put at its own point if it has one, else down the slide's left edge.
 */
export function readModernComments(doc: Document | null, authors: Map<string, string>, firstId = 0): PinnedComment[] {
  if (!doc) return [];
  let id = firstId;
  const authorOf = authorsOf(authors);
  return kids(doc.documentElement, 'cm').map((cm, i) => {
    const pos = kid(cm, 'pos');
    // (positions there are in EMUs, 12700 to a point)
    const at = pos ? { x: pointsOf(pos.getAttribute('x'), 12700), y: pointsOf(pos.getAttribute('y'), 12700) } : { x: 6, y: 6 + 24 * i };
    const replies = kids(kid(cm, 'replyLst'), 'reply').map((r) => modernNote(r, authorOf, r.getAttribute('created')));
    const c: PinnedComment = { id: id++, ...at, ...modernNote(cm, authorOf, cm.getAttribute('created')) };
    if (replies.length) c.replies = replies;
    if (cm.getAttribute('status') === 'resolved') c.done = true;
    return c;
  });
}
