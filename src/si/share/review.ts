// What there is to review in a shared SI project, for one person: each conflict that waits, and
// each thing others changed that this person hasn't seen, said as people say it ("2a ▸ Yield"),
// with the steps (Session.review) that Accept, Reject and Reopen are.
//
// - Conflict: Accept takes the version that isn't on this person's page, Reject keeps the one
//   that is. Either settles it for everyone.
// - Update (someone's change that is on the page already): Accept marks it as seen, on this
//   computer only; Reject puts back what was there, for everyone.
//
// One card is one thing as the page has it: a compound's field, a figure, a section's text.
// Nothing here knows of the screen or of how compounds are numbered (`Names`).

import { suggestedParts, suggestionOf, UNDECIDED_KEY } from '../suggestions';
import { pushAll } from '../../io/min-max';
import { fieldDef, nucleusLabel, partText, withUnit, type FieldDef } from '../fields';
import { plainMarkup } from '../markup';
import { decPath, define, jsonValue, ownerOf, pathOf, type BlobValue } from '../merge/items';
import { flagIn, hasSeen, shownText, type Conflict, type Entry, type Put, type State, type Ver, type View } from '../merge/engine';
import { seenIn } from '../merge/history';
import { commentedOn, flagOf, threadOn, inTrash, isByRow, isObj, LISTS, placeOf, regOf, THREADS, TREE, type Reg } from '../merge/registers';
import { parseAnchor } from '../flag-threads';
import type { ReviewStep } from './session';

/** What the project calls things now. Null: it isn't in it. */
export interface Names { compound(id: string): string | null; /** Whose entry it is: one's own, also from when the project was open here before. */ isMine(e: { who: string; by: string }): boolean }

/** A value as it is shown. `files`: pictures, structures and other files it is. `markup`: it has SI markup in it. Neither of them there: what it says of it is all there is ("Not there"). */
export interface Said { text: string; files?: BlobValue; markup?: true; isNote?: true }
export interface Part { /** Which part of it: a row, a cell's column. */ what: string; old: Said | null; now: Said | null }
export interface Remark { by: string; at: string; text: string }
interface Card {
  id: string;
  /** The compound, section or scheme it is in ('' for the project itself), and a compound's field. */
  owner: string;
  field: string;
  /** "2a", "Reaction Optimization", or "Project"; and what of it. */
  name: string;
  what: string;
  /** Who made it ('' for another program), and when. */
  by: string;
  who: string;
  at: string;
  remarks: Remark[];
}
export interface ConflictCard extends Card {
  type: 'conflict';
  kind: Conflict['kind'];
  /** What is on this person's page and whose it is ('' for their own), and the other one. */
  here: Said; hereBy: string; other: Said; otherBy: string;
  /** What `hereBy` typed in a row or column that is on this person's page too, with other text in it. */
  isHereTheirs?: true;
  /** A row or column that one person deleted and someone else changed: which it is, and whether it is on this person's page. */
  line?: { what: 'row' | 'column'; isHere: boolean; /** Others who typed in it have open cards of their own: it stays until each is answered. */ hasMore: boolean };
  /** What both were made from. */
  base: Said | null;
  accept: ReviewStep[];
  /** Null: there is nothing to keep one of (a structure and data to look at together). */
  reject: ReviewStep[] | null;
}
/** A comment, with the registers it is about, as it is kept while the cards are worked out. */
interface Noted extends Remark { about: readonly string[] }
export interface UpdateCard extends Card {
  type: 'update';
  /** What happened to the whole of it. */
  did: 'changed' | 'added' | 'deleted' | 'moved';
  parts: Part[];
  /** The entries it came with, and what puts it back (none: a remark alone). */
  entries: string[];
  reject: ReviewStep[];
  /** What a comment on it is about: registers. */
  about: string[];
}
export interface DoneCard extends Card {
  type: 'done';
  choice: 'accepted' | 'rejected';
  of: 'conflict' | 'update';
  /** Whether this person did it. */
  isMine: boolean;
  now: Said | null;
  /** What opens it again; for an update that was seen: its own ID (`unsee`). */
  reopen: ReviewStep[] | null;
  unsee?: string;
  /** What a comment on it is about (registers), where one can still be written; none for a conflict. */
  about?: string[];
  /** The entries it shows, for an update that was seen: a comment written on it says the last of them (`on`). */
  entries?: string[];
}
export type ReviewCard = ConflictCard | UpdateCard | DoneCard;

/** The last of a list that is so. */
function last<T>(l: readonly T[], is: (x: T) => boolean): T | undefined { for (let i = l.length - 1; i >= 0; i--) if (is(l[i])) return l[i]; return undefined; }

/** Whether a value only says that there is a list, a table or a file with parts: the parts are registers of their own. (A paragraph can say "@…" or "text" itself.) */
const isHolder = (r: Reg, v: string): boolean => (r.type === 'value' && v.startsWith('@')) || (r.type === 'file' && (v === 'text' || v === 'json'));
/** Whose card it is, where a row or column that was deleted has one for each who typed in it (conflictsOf). */
const typedBy = (c: Conflict): string | null => (c.id.endsWith('|deleted') ? /^[^|]*\+([^|+]+)\|/.exec(c.id)?.[1] ?? null : null);
/** The row or column a conflict is about the deletion of. */
const lineOf = (c: Conflict): Reg | null => { const r = c.id.endsWith('|deleted') && c.accept[0] ? regOf(c.accept[0][0]) : null; return r && (r.type === 'row' || r.type === 'col') ? r : null; };
/** A card is there whatever is in it: what can't be read of one doesn't cost the others. */
function safely<T>(f: () => T, or: T): T { try { return f(); } catch (e) { console.error('A change could not be shown', e); return or; } }
/** How a column is aligned (centered when nothing else is said). */
const alignmentOf = (v: string): string => { const [at] = listIn(v) ?? []; return at === 'left' || at === 'right' ? plainName(at) : 'Center'; };
const UNREADABLE: Said = { text: 'Changed in a way that can’t be shown here', isNote: true };
/** The list a file's value or text is, when it is one: a text can start with a bracket too. */
function listIn(text: string): unknown[] | null { if (!text.startsWith('[')) return null; try { const v: unknown = JSON.parse(text); return Array.isArray(v) ? v : null; } catch { return null; } }
/** A picture or another file of its own: its name, and what it is kept as. */
const isBlob = (x: unknown): x is BlobValue[number] => Array.isArray(x) && x.length >= 3 && typeof x[0] === 'string' && typeof x[1] === 'string' && typeof x[2] === 'number';

/** What takes back these entries of one's own, the last one first. */
export const undoSteps = (made: readonly string[]): ReviewStep[] => [...made].reverse().map((undo) => ({ undo }));

// ---------------------------------------------------------------- what this person has seen

/** What someone has seen on this computer: how many entries of each person (`base`), and for one card more than that (`cards`). */
export interface Seen { base: Record<string, number>; cards: Record<string, Record<string, number>> }
const own = (o: Record<string, number> | undefined, k: string): number => (o && Object.hasOwn(o, k) && Number.isSafeInteger(o[k]) ? o[k] : 0);
const seqOf = (id: string): number => Number(id.slice(id.lastIndexOf('.') + 1));
const whoOf = (id: string): string => id.slice(0, id.lastIndexOf('.'));
export const seenAll = (s: State): Seen => ({ base: { ...seenIn(s) }, cards: {} });
/** The same marks with those of single cards that the counts for each person cover taken off, once there is nothing left to see: what another window has seen that has not come in here yet stays. */
export function foldSeen(seen: Seen, s: State): Seen {
  const { base } = mergeSeen({ base: seen.base, cards: {} }, seenAll(s));
  return { base, cards: Object.fromEntries(Object.entries(seen.cards).filter(([, x]) => Object.keys(x).some((who) => own(x, who) > own(base, who)))) };
}
export const isSeen = (seen: Seen, card: string, e: Pick<Entry, 'id' | 'who'>): boolean => seqOf(e.id) <= Math.max(own(seen.base, e.who), own(Object.hasOwn(seen.cards, card) ? seen.cards[card] : undefined, e.who));
/** Mark a card's entries as seen. */
export function markSeen(seen: Seen, card: Pick<UpdateCard, 'id' | 'entries'>): void {
  const was = Object.hasOwn(seen.cards, card.id) ? seen.cards[card.id] : {}, now: Record<string, number> = { ...was };
  for (const id of card.entries) Object.defineProperty(now, whoOf(id), { value: Math.max(own(now, whoOf(id)), seqOf(id)), enumerable: true, writable: true, configurable: true });
  Object.defineProperty(seen.cards, card.id, { value: now, enumerable: true, writable: true, configurable: true });
}
/**
 * The two together, each count the higher of the two: what another window of the same project marked as seen
 * is kept, since a count only ever grows (seqOf), so neither window writes the other's marks away.
 */
export function mergeSeen(a: Seen, b: Seen): Seen {
  const both = (x: Record<string, number>, y: Record<string, number>): Record<string, number> => {
    const out: Record<string, number> = { ...x };
    for (const k of Object.keys(y)) Object.defineProperty(out, k, { value: Math.max(own(x, k), own(y, k)), enumerable: true, writable: true, configurable: true });
    return out;
  };
  const cards: Record<string, Record<string, number>> = { ...a.cards };
  for (const k of Object.keys(b.cards)) Object.defineProperty(cards, k, { value: both(Object.hasOwn(a.cards, k) ? a.cards[k] : {}, b.cards[k]), enumerable: true, writable: true, configurable: true });
  return { base: both(a.base, b.base), cards };
}

/**
 * What was merged, with the counts this window has just taken off again (Undo, Reopen) as they are now:
 * a merge only ever raises a count, so without this one window's Undo would be undone by what is stored.
 * `mine`: what this window holds; `wrote`: what it last wrote.
 */
export function takenOff(merged: Seen, mine: Seen, wrote: Seen): Seen {
  const less = (x: Record<string, number>, was: Record<string, number>, out: Record<string, number>): Record<string, number> => {
    for (const k of Object.keys(was)) if (own(x, k) < own(was, k)) Object.defineProperty(out, k, { value: own(x, k), enumerable: true, writable: true, configurable: true });
    return out;
  };
  const cards: Record<string, Record<string, number>> = { ...merged.cards };
  for (const k of Object.keys(wrote.cards)) {
    const was = wrote.cards[k], now = Object.hasOwn(mine.cards, k) ? mine.cards[k] : {};
    const out = less(now, was, { ...(Object.hasOwn(cards, k) ? cards[k] : {}) });
    Object.defineProperty(cards, k, { value: out, enumerable: true, writable: true, configurable: true });
  }
  return { base: less(mine.base, wrote.base, { ...merged.base }), cards };
}

export function readSeen(text: string | null): Seen | null {
  let v: unknown;
  try { v = JSON.parse(text ?? ''); } catch { return null; }
  const isCounts = (x: unknown): boolean => isObj(x) && Object.values(x).every((n) => typeof n === 'number');
  return isObj(v) && isCounts(v.base) && isObj(v.cards) && Object.values(v.cards).every(isCounts) ? { base: v.base as Seen['base'], cards: v.cards as Seen['cards'] } : null;
}

// ---------------------------------------------------------------- what a piece is called

/** "journal_style" → "Journal style" */
const plainName = (k: string): string => { const t = k.replace(/_/g, ' ').trim(); return t ? t[0].toUpperCase() + t.slice(1) : k; };
const nameOf = (p: string): string => p.slice(p.lastIndexOf('/') + 1);
const named = (of: Record<string, string>, k: string): string | undefined => (Object.hasOwn(of, k) ? of[k] : undefined);
const FILES: Record<string, string> = {
  'front/cover_text.txt': 'Cover page text', 'front/general_information.txt': 'General information', 'dictionary.txt': 'Dictionary', 'references.json': 'References',
  'chemweave-styles.json': 'Styles', 'chemweave-preview-format.json': 'Formatting', 'chemweave-custom-text.json': 'Wording of the printed text', 'content.txt': 'Text',
};
const SECTION: Record<string, string> = { name: 'Name', id_table: 'Compound IDs', compound_order: 'Order of compounds', default_fields: 'Default fields', general_procedures: 'General procedures' };
const COMPOUND: Record<string, string> = { id_override: 'Manual ID', fields: 'Fields shown', dismissed: 'Ignored warnings' };

/** The thing a register belongs to: one card's worth. */
interface Place { id: string; owner: string; field: string; what: string }

/** The versions of a register that were taken back (what takes one back comes after it: so from the last one). */
function takenBack(l: readonly Ver[]): Set<Ver> {
  const back = new Set<Ver>();
  for (const v of [...l].reverse()) if (v.undo && !back.has(v)) back.add(v.undo);
  return back;
}

export class Reviewer {
  readonly view: View;
  private readonly all: View;
  constructor(readonly s: State, readonly who: string, private readonly names: Names) { this.view = s.view(who); this.all = s.view(null); }

  private text(owner: string, file: string, ...path: string[]): unknown {
    const t = this.view.val(`${owner}:${file}#/${path.join('/')}`) ?? this.all.val(`${owner}:${file}#/${path.join('/')}`);
    try { return t?.startsWith('{') ? jsonValue(t).v : undefined; } catch { return undefined; }
  }
  /** What a compound, section or scheme is called. */
  nameOf(owner: string): string {
    if (!owner) return 'Project';
    const named = (v: unknown): string => partText(v).trim();
    if (owner.startsWith('c-')) { const v = this.text(owner, 'compound.json', 'values', 'name'); return this.names.compound(owner) ?? (named(isObj(v) ? v.text : v) || 'A compound'); }
    return named(this.text(owner, owner.startsWith('k-') ? 'scheme.json' : 'section.json', 'name')) || (owner.startsWith('k-') ? 'A scheme' : 'A section');
  }
  private def(owner: string, key: string): FieldDef | null {
    const own = this.text(owner, 'compound.json', 'fields'), e = Array.isArray(own) ? (own as unknown[]).find((x) => isObj(x) && x.key === key) : null;
    return fieldDef(isObj(e) ? e : { key });
  }
  private fieldName(owner: string, key: string): string { return this.def(owner, key)?.label ?? plainName(key); }
  private field(owner: string, key: string): Place { return { id: `${owner}|${key}`, owner, field: key, what: this.fieldName(owner, key).replace(/ \(.*\)$/, '') }; }

  /** Which card a register is on; null for what is nobody's to look at (its folder's name, a version number). */
  place(key: string): Place | null {
    const r = regOf(key);
    if (!r) return null;
    const { owner } = r, at = (what: string, id = what): Place => ({ id: `${owner}|${id}`, owner, field: '', what });
    if (r.type === 'name' || r.type === 'node') return null;
    if (r.type === 'in') return at('', '@in');
    // (one order of a section's compounds, or of the sections in one, however many of them moved for it)
    if (r.type === 'pos' && !r.file) { const v = this.view.val(`${owner}@in`), up = v ? placeOf(v).up : owner, isSection = owner.startsWith('s-'); return { id: `${up}|@pos ${isSection ? 's' : 'c'}`, owner: up, field: '', what: isSection ? 'Order of sections' : SECTION.compound_order }; }
    const file = decPath(r.file.slice(owner.length + 1)), dir = file.slice(0, file.indexOf('/') + 1), json = r.item.includes('#'), path = json ? pathOf(r.item) : [];
    if (!owner && (dir === 'trash/' || dir === 'snapshots/')) return null;
    const on = commentedOn(key);
    if (on !== null || file === 'chemweave-flags.json') {
      const a = parseAnchor(path[1] ?? '');
      if (!a) return null;
      const f = a.kind === 'section' ? '' : a.field;
      return { id: `${a.id}|comment|${path[1]}`, owner: a.id, field: f, what: f ? `Comment on ${this.fieldName(a.id, f)}` : 'Comment' };
    }
    if (json && path.length === 1 && ['format_version', 'saved_by_version', 'version', 'id', 'type'].includes(path[0])) return null;
    if (owner.startsWith('c-')) {
      if (file === 'compound.json') {
        if (path[0] === 'values' && path[1]) return this.field(owner, path[1]);
        if (path[0] === 'flags' && path[1]) return { id: `${owner}|comment|c:${owner}/${path[1]}`, owner, field: path[1], what: `Comment on ${this.fieldName(owner, path[1])}` };
        return path[0] && path[0] !== 'values' && path[0] !== 'flags' ? at(named(COMPOUND, path[0]) ?? plainName(path[0]), path[0]) : null;
      }
      const stem = file.replace(/\.[^.]*$/, '');
      if (!dir) return this.def(owner, stem) ? this.field(owner, stem) : at(file);
      const by = dir.slice(0, -1);
      return by === 'spectra' || by === 'files' || by === 'hrms' ? this.field(owner, by) : at(plainName(by), by);
    }
    if (file === 'section.json' || file === 'scheme.json') {
      const [a, b] = path;
      if (!a) return null;
      if (a === 'figures') return b ? at('Figure', `figure ${b}`) : null;
      if (a === 'general_procedures') { const id = b ?? ''; return at(id ? this.gpName(owner, id) : SECTION[a], `gp ${id}`); }
      return at(a === 'children' ? SECTION.compound_order : named(SECTION, a) ?? plainName(a), a);
    }
    if (dir === 'tables/') return at('Table', file);
    if (dir === 'figures/') return at('Figure', `figure ${nameOf(file).replace(/\.[^.]*$/, '')}`);
    if (dir === 'procedures/') return at(this.gpName(owner, nameOf(file).replace(/\.[^.]*$/, '')), `gp ${nameOf(file).replace(/\.[^.]*$/, '')}`);
    if (dir === 'editor/') return at('Drawing', 'editor');
    if (!owner && file === 'project.json') return r.item === TREE ? at('Order of sections', 'tree') : path[0] ? at(plainName(path[0]), path[0]) : null;
    if (!owner && file === 'references.json') return at('References', 'references');
    if (!owner && dir === 'manuscript/') return at('Manuscript files', dir);
    return at(named(FILES, file) ?? nameOf(file), file);
  }
  private sectionOf(id: string): string { let at = id; for (let i = 0; i < 9 && at && !at.startsWith('s-'); i++) { const v = this.view.shown(`${at}@in`)?.value; at = v ? placeOf(v).up : ''; } return at; }
  private gpName(owner: string, id: string): string {
    const v = this.text(owner, 'section.json', 'general_procedures', id), l = this.text(owner, 'section.json', 'general_procedures'), e = isObj(v) ? v : Array.isArray(l) ? (l as unknown[]).find((x) => isObj(x) && x.id === id) : null;
    return (isObj(e) && partText(e.name).trim()) || 'General procedure';
  }

  // ---------------------------------------------------------------- what a value says

  /** A field's value in words. */
  private sayField(def: FieldDef | null, v: unknown, owner = ''): string {
    if (Array.isArray(v)) return v.map((x) => this.sayField(def, x)).filter(Boolean).join('; ');
    if (!isObj(v)) return typeof v === 'boolean' ? (v ? 'Yes' : 'No') : partText(v);
    // (an NMR report, whose text says it all)
    if (partText(v.text) && ('nucleus' in v || Object.keys(v).length === 1)) return partText(v.text);
    const parts = def?.kind === 'attachments' ? def.itemParts : def?.parts;
    let out = '';
    if (typeof v.gp === 'string') { const { gp, ...rest } = v; return [gp ? this.gpName(this.sectionOf(owner), gp) : '', this.sayField(def, rest)].filter(Boolean).join(', '); }
    const put = (t: string, sep: string): void => { if (t) out += out ? sep + t : t; };
    if (typeof v.file === 'string') put(v.file, '');
    if (typeof v.nucleus === 'string') put(nucleusLabel(v.nucleus), ' ');
    let before = '';
    for (const p of parts ?? []) {
      const t = partText(v[p.key]).trim(), shown = named(p.choiceLabels ?? {}, t) ?? t;
      // (a unit says nothing without its number, or after one that has it, "28.4 mg")
      if (t && !(/unit$/.test(p.key) && (!before || (p.key === 'mass_unit' && !withUnit(before, 'mg')[1])))) put(p.suffix && !shown.includes(p.suffix) ? (p.suffix === '%' ? `${shown}%` : withUnit(shown, p.suffix).map((x, i) => (i === 1 && x ? ` ${x}` : x)).join('')) : shown, /unit$/.test(p.key) ? ' ' : ', ');
      before = t;
    }
    for (const part of suggestedParts(v)) put(`${parts?.find((p) => p.key === part)?.label ?? part}: ${suggestionOf(v, part)!.rejected ? 'left blank' : 'not decided'}`, ', ');
    const known = new Set(['id', 'file', 'nucleus', UNDECIDED_KEY, ...(parts ?? []).map((p) => p.key)]);
    for (const [k, x] of Object.entries(v)) if (!known.has(k)) { const t = this.sayField(null, x); if (t) put(isObj(x) ? t : k === 'text' ? t : `${plainName(k)}: ${t}`, ', '); }
    return out;
  }

  /** A register's (or a whole piece's) value, as `shownText` gives it. `beside`: two versions shown side by side, of which only what differs is said when they are of many parts. `raw`: the value itself, where it is known: what kind of file it is. `by`: whose version of a row or column it is, when it is one person's. */
  say(key: string, text: string | null, isGone = 'Not there', beside: readonly (string | null)[] = [], raw: string | null = null, by: string | null = null): Said {
    const r = regOf(key)!, note = (t: string): Said => ({ text: t, isNote: true });
    if (r.type === 'resolved') {
      const was = text ? flagIn(text) : '', on = was && beside.filter((x) => x && flagIn(x)).length > 1 ? partText((JSON.parse(was) as { comment?: unknown }[])[0]?.comment).trim() : '';
      return note(was ? `Resolved${on ? `: ${on}` : ''}` : 'Reopened');
    }
    if (text === null) return note(isGone);
    if (r.type === 'in') { const p = placeOf(text.includes('|') ? text : `${text}|-`); return note(inTrash(p) ? 'Deleted' : p.up ? `In ${this.nameOf(p.up)}` : 'In the project'); }
    if (r.type === 'file') {
      const l = raw === 'text' ? null : listIn(text);
      if (l?.length && l.every(isBlob)) return { text: l.map(([n]) => n).join(', '), files: l.filter(([, hash]) => /^[0-9a-f]{64}$/.test(hash)) };
      // (a file of settings or a table: its pieces, which are nothing to read)
      if (raw === 'json' || (l && /\.json$/i.test(r.file))) return note('The whole file');
    }
    if (r.type === 'para' || r.type === 'file') return text.trim() ? { text, markup: true } : note('Empty');
    if (r.type === 'pos') return note('In another place');
    // (what only says that something is there: the row, or the list with what is in it)
    if ((r.type === 'row' || r.type === 'cell') && text === '-') return note(isGone);
    // (a column's value is how it is aligned: that is said only where it is what differs)
    if (r.type === 'col' && beside.length > 1 && beside.every((x) => x !== null)) return note(`Alignment: ${alignmentOf(text)}`);
    if (r.type === 'row' || r.type === 'col') return this.rowOf(key, by);
    if (r.type === 'value' && text.startsWith('@')) return note('With what is in it');
    let v: unknown;
    try { v = text.startsWith('{') && r.type === 'value' ? jsonValue(text).v : (JSON.parse(text) as unknown); } catch { return { text }; }
    if (r.type !== 'value' && Array.isArray(v)) {
      const l = v as unknown[];
      v = this.cell(l[0]);
      return v ? { text: v as string, markup: true } : note('Empty');
    }
    const path = pathOf(r.item), field = r.owner.startsWith('c-') && path[0] === 'values' ? this.def(r.owner, path[1]) : null, isOne = !!field?.parts || field?.kind === 'attachments' || (isObj(v) && 'nucleus' in v);
    if (isObj(v) && (path[0] === 'flags' || path[0] === 'notes')) return partText(v.comment).trim() ? { text: partText(v.comment) } : note('Flagged for checking');
    if (!isOne && isObj(v)) v = this.different(v, beside);
    const said = this.sayField(field, v, r.owner);
    return said ? { text: said, markup: true } : note('Empty');
  }
  /** A value of several parts without those that two versions have alike. */
  private different(v: Record<string, unknown>, beside: readonly (string | null)[]): Record<string, unknown> {
    const l = beside.map((t) => { try { const x = t?.startsWith('{') ? jsonValue(t).v : null; return isObj(x) ? x : null; } catch { return null; } }), [a, b] = l;
    if (!a || !b) return v;
    const same = (k: string): boolean => JSON.stringify(a[k]) === JSON.stringify(b[k]);
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) if (!same(k)) define(out, k, isObj(x) && isObj(a[k]) && isObj(b[k]) ? Object.fromEntries(Object.entries(x).filter(([j]) => JSON.stringify((a[k] as Record<string, unknown>)[j]) !== JSON.stringify((b[k] as Record<string, unknown>)[j]))) : x);
    return Object.keys(out).length ? out : v;
  }
  /** A row or column by its cells, as they are now or were when it was last there (as `whose` page has it or had it, if given). */
  private rowOf(key: string, whose: string | null = null): Said {
    const r = regOf(key)!, at = (v: { grid(item: string): { rows: string[]; cols: string[]; cells: string[][] } }) => { const g = v.grid(r.item); return { g, i: (r.type === 'row' ? g.rows : g.cols).indexOf(key) }; };
    // (their page has what they typed there; the one looked at can have someone else's)
    const theirs = whose === null ? null : at(this.s.view(whose)), { g, i } = theirs && theirs.i >= 0 ? theirs : at(this.view), cells = i < 0 ? this.lastCells(r, key, whose) : r.type === 'row' ? g.cells[i] : g.cells.map((x) => x[i]);
    const text = cells.map((c) => this.said(c)).filter(Boolean).join(' | ');
    return text ? { text } : { text: 'Empty', isNote: true };
  }
  /** What is on the page now. */
  private sayNow(key: string, beside: readonly (string | null)[] = []): Said {
    // (a reference that several added is one, with what each of them has)
    const v = this.view.shown(key), all = [...this.s.aliases.values()].find((l) => l.includes(key));
    return this.say(key, all ? (this.view.reference(all)?.text ?? null) : shownText(this.s, v), undefined, beside, v?.value ?? null);
  }
  /** The last version made before the entry in this place that had not been taken back by then (nor what took it back been taken back…), and that `is` one looked for. */
  private stood(key: string, ord = Infinity, is: (value: string | null) => boolean = () => true): string | null {
    const all = this.s.versions(key).filter((v) => v.ord < ord), back = takenBack(all);
    return last(all, (v) => !v.undo && !back.has(v) && is(v.value))?.value ?? null;
  }
  /**
   * Whether a comment was resolved or opened again since the entry in this place, or deleted once it was resolved. A thread
   * that goes leaves its registers as they were: only while it is there do they count. `isBack`: it was put back so.
   */
  private resolution(thread: string, ord: number, isBack = false): Part | null {
    const at = `${thread}@resolved`, on = flagOf(thread), of = (t: string | null, v: string | null): string => (t !== null && v ? flagIn(v) : '');
    const said = (t: string): string => { const x: unknown = t.startsWith('[') ? (JSON.parse(t) as unknown[])[0] : t.startsWith('{') ? jsonValue(t).v : null; return isObj(x) ? partText(x.comment).trim() : ''; };
    // (one that is flagged is open, whatever its thread says)
    const flag = this.view.val(on), was = this.stood(on, ord) === null ? of(this.stood(thread, ord), this.stood(at, ord)) : '', is = flag === null ? of(this.view.val(thread), this.view.val(at)) : '', note = (text: string): Said => ({ text, isNote: true });
    if (is) {
      // (what it said before, resolved or not, when it says something else now)
      const then = was || (this.stood(on, ord) ?? ''), [a, b] = [said(then), said(is)], isEdited = !!then && a !== b;
      if (was && !isEdited) return null;
      const now = note(isEdited && b ? `Resolved: ${b}` : 'Resolved');
      return { what: '', old: was && isEdited ? note(a ? `Resolved: ${a}` : 'Resolved') : null, now };
    }
    if (!was) return null;
    if (flag === null) return { what: '', old: null, now: note('Deleted') };
    // (flagged anew with another comment: that is what is said then)
    return isBack || said(flag) === said(was) ? { what: '', old: null, now: note('Reopened') } : null;
  }
  private cell(x: unknown): string { return isObj(x) ? partText(x.text) || partText(x.comment) || this.sayField(null, x) : partText(x); }

  /** Which part of its card a register is. */
  private partOf(r: Reg): string {
    if (r.type === 'cell') {
      const g = this.view.grid(r.item), at = (l: readonly string[], x: string): number => l.findIndex((k) => regOf(k)?.part === x);
      const row = at(g.rows, r.part!), col = at(g.cols, r.col!), head = row > 0 && col >= 0 ? this.said(g.cells[0]?.[col]) : '';
      return row < 0 || col < 0 ? 'Cell' : `Row ${row + 1}, ${head || `column ${col + 1}`}`;
    }
    if (r.type === 'row' || r.type === 'col') return r.type === 'row' ? 'Row' : 'Column';
    if (r.type === 'reply') return 'Reply';
    if (r.type === 'line' && isByRow(r.item)) return `Compound ${Number(r.part) + 1}`;
    const path = r.item.includes('#') ? pathOf(r.item) : [];
    if (r.type === 'value' && /^(tables|figures)\//.test(decPath(r.file.slice(r.owner.length + 1)))) return path[0] ? plainName(path[0]) : '';
    if (path[0] === 'figures' || path[0] === 'general_procedures') return path[2] ? plainName(path[2]) : '';
    return '';
  }
  /** The cells a row or column had when it was last there; as `whose` page had them, if given. */
  private lastCells(r: Reg, key: string, whose: string | null = null): string[] {
    const l = this.cellsOf(r);
    // (in the table's order, and without the ones of a column or row that is gone too, unless that waits for a decision of its own: what someone typed there is part of this)
    const isRow = r.type === 'row', parts = this.s.file(r.file)?.parts.get(r.item), g = this.view.grid(r.item), there = new Set(isRow ? g.cols : g.rows);
    const across = this.view.sorted((isRow ? parts?.col : parts?.row) ?? []), at = new Map(across.map((k, i) => [regOf(k)!.part, i])), of = (k: string): string => { const c = regOf(k)!; return (isRow ? c.col : c.part) ?? ''; };
    const open = new Set(this.s.conflicts.flatMap((c) => (c.state === 'open' && c.id.endsWith('|deleted') ? [...c.accept, ...c.reject].map((p) => p[0]) : [])));
    // (a column taken out in the same save as the row: the cell where they met is told with both)
    // (or in one of the saves that took them out: someone else can have taken one of them out as well)
    const goneBy = (k: string): Entry[] => {
      const l = this.s.versions(k), back = takenBack(l), its = l.filter((v) => !v.undo && !back.has(v));
      // (not one from before it was put in again)
      return its.slice(its.map((v) => v.value !== null).lastIndexOf(true) + 1).flatMap((v) => (v.entry ? [v.entry] : []));
    }, by = new Set(goneBy(key));
    const shown = there.size ? l.filter((k) => { const i = at.get(of(k)); return i !== undefined && (there.has(across[i]) || open.has(across[i]) || goneBy(across[i]).some((e) => by.has(e))); }).sort((a, b) => at.get(of(a))! - at.get(of(b))!) : l;
    // (as it is there when it is put back)
    const own = whose === null ? this.view : this.s.view(whose), is = (v: string | null | undefined): v is string => typeof v === 'string' && v !== '-';
    return shown.flatMap((k) => { const v = own.val(k); return is(v) ? v : this.stood(k, undefined, is) ?? []; });
  }
  /** The cells of a row or column: registers. */
  private cellsOf(r: Reg): string[] { return (this.s.file(r.file)?.parts.get(r.item)?.cell ?? []).filter((k) => { const c = regOf(k)!; return (r.type === 'row' ? c.part : c.col) === r.part; }); }
  private said(cell: string | undefined): string { try { return plainMarkup(this.cell((JSON.parse(cell ?? '[]') as unknown[])[0]), (ref) => this.mention(ref)).trim(); } catch { return ''; } }
  /** What a mention of a compound in a text prints. */
  mention(ref: string): string { const id = ref.replace(/^[a-z]+:/, ''); return this.names.compound(id) ?? ''; }

  // ---------------------------------------------------------------- conflicts

  private valueOf([key, entry, text]: Put): string | null { return text !== undefined ? text : entry === null ? null : (this.s.version(key, entry)?.value ?? null); }
  private isOnPage(puts: readonly Put[]): boolean { return puts.length > 0 && puts.every((p) => (this.view.shown(p[0])?.value ?? null) === this.valueOf(p)); }
  private textOf([key, entry, text]: Put): string | null { const v = entry === null ? undefined : this.s.version(key, entry); return text !== undefined ? text : v ? shownText(this.s, v) : null; }
  private sayPut(p: Put | undefined, beside: readonly (string | null)[] = [], by: string | null = null): Said { return p ? this.say(p[0], this.textOf(p), undefined, beside, this.valueOf(p), by) : { text: '', isNote: true }; }
  private authorOf(puts: readonly Put[]): Entry | null {
    for (const [key, entry] of puts) { const v = entry ? this.s.version(key, entry) : undefined, e = v?.origin.entry ?? v?.entry; if (e) return e; }
    return null;
  }
  /** Who changed something in a folder that `e` deleted, without having seen that. */
  private changedIn(owner: string, e: Entry | undefined): Entry | null { return (e && last(this.s.entries, (x) => x.who !== e.who && !hasSeen(x, e) && x.changes.some((c) => regOf(c.key)?.owner === owner))) || null; }
  /** Who typed last what is in a row or column now, neither they nor `e`, which deleted it, having seen the other: this person, if they did. */
  private typedIn(r: Reg, e: Entry | undefined): Entry | null {
    if (!e) return null;
    const typed = this.cellsOf(r).flatMap((k) => { const v = this.view.shown(k); return v?.entry && v.value !== null && !v.undo && v.entry.who !== e.who && !hasSeen(v.entry, e) && !hasSeen(e, v.entry) ? [v] : []; }).sort((x, y) => x.ord - y.ord);
    return (last(typed, (v) => this.names.isMine(v.entry!)) ?? typed.at(-1))?.entry ?? null;
  }
  private byId = new Map<string, Entry>();
  entry(id: string): Entry | undefined { if (this.byId.size !== this.s.entries.length) this.byId = new Map(this.s.entries.map((e) => [e.id, e])); return this.byId.get(id); }

  private placeOfConflict(c: Conflict): Place {
    const owner = ownerOf(c.key);
    if (c.kind === 'check' && c.key.endsWith(':structure.*')) return { id: `${owner}|structure`, owner, field: 'structure', what: 'Structure and data' };
    if (c.kind === 'deleted' && regOf(c.accept[0]?.[0] ?? '')?.type === 'in') { const id = regOf(c.accept[0][0])!.owner; return { id: `${id}|@in`, owner: id, field: '', what: this.kindOf(id) }; }
    const key = c.accept[0]?.[0] ?? c.key, p = c.kind === 'order' ? this.place(LISTS.test(c.key) || c.key === TREE ? c.key : key) : this.place(regOf(c.key) ? c.key : key);
    return p ?? { id: c.key, owner: ownerOf(c.key), field: '', what: '' };
  }
  /**
   * The registers a comment on a decided conflict is about: the conflict's own key where it is one, and
   * else the pieces it is of, so that a conflict about a paragraph, a file or a whole thing deleted has them too.
   */
  private aboutOf(c: Conflict, place: Place): string[] {
    const keys = [c.key, ...[...c.accept, ...c.reject].map((p) => p[0])];
    return [...new Set(keys)].filter((k) => regOf(k) && this.place(k)?.id === place.id).slice(0, 50);
  }
  private card(p: Place, e: { by: string; who: string; at: string }, id = p.id): Card {
    return { id, owner: p.owner, field: p.field, name: this.nameOf(p.owner), what: p.what, by: e.by, who: e.who, at: e.at, remarks: [] };
  }

  conflicts(): ConflictCard[] {
    return this.s.conflicts.filter((c) => c.state === 'open').map((c): ConflictCard => {
      const place = this.placeOfConflict(c), from = this.entry(c.entry), waits = !this.isOnPage(c.accept) || this.isOnPage(c.reject);
      const [mine, theirs] = waits ? [c.reject, c.accept] : [c.accept, c.reject], line = lineOf(c), isHere = !!line && !!mine[0] && this.valueOf(mine[0]) !== null;
      // (a row or column there is both the deletion's and, on the other side, that of whoever typed in it, not of whoever added it; each who typed can have a card)
      const whose = typedBy(c), typer = !line ? null : whose === null ? this.typedIn(line, from) : last(this.s.entries, (e) => e.who === whose) ?? null;
      const a = (isHere ? typer : null) ?? this.authorOf(mine), b = waits ? from ?? null : (line && !isHere ? typer : null) ?? this.authorOf(theirs) ?? this.changedIn(place.owner, from);
      const name = (e: Entry | null | undefined): string => (!e ? '' : this.names.isMine(e) ? '' : e.by || 'Another program');
      const step = (choice: 'accept' | 'reject'): ReviewStep[] => [{ decide: c.id, choice }];
      const card = this.card(place, { by: b?.by ?? '', who: b?.who ?? '', at: b?.at ?? '' }, c.id);
      // (comments written on it while it was decided stay with it, in the order they were written)
      const remarks = [...c.decisions.flatMap((d) => (d.note ? [{ by: d.by, at: d.at, text: d.note }] : [])), ...this.written(c.id, undefined, place.id)].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
      const isDeletion = c.id.endsWith('|deleted'), first = (l: readonly Put[]): Put | undefined => l.find((p) => p[0] === (c.key.includes('#') || !isDeletion ? l[0]?.[0] : `${place.owner}@in`)) ?? l[0];
      const out = { ...card, remarks, type: 'conflict' as const, kind: c.kind, hereBy: name(a), otherBy: name(b), accept: step(waits ? 'accept' : 'reject'), reject: step(waits ? 'reject' : 'accept') } as ConflictCard;
      if (line) out.line = { what: line.type === 'row' ? 'row' : 'column', isHere, hasMore: this.s.conflicts.some((o) => o !== c && o.state === 'open' && o.key === c.key && o.part === c.part && lineOf(o)?.type === line.type) };
      // (each who typed in a deleted row has a card: one of someone else's is not this person's version)
      if (whose !== null && isHere && out.hereBy) out.isHereTheirs = true;
      if (c.kind === 'check') return { ...out, here: this.check(c), other: { text: '', isNote: true }, base: null, accept: step('accept'), reject: null };
      if (c.kind === 'order') {
        const moved = (c.ids ?? []).map((id) => this.nameOf(id)).join(', ');
        return { ...out, here: { text: 'The order on your page', isNote: true }, other: { text: moved ? `Moved ${moved}` : 'Another order', isNote: true }, base: null };
      }
      const both = isDeletion ? [] : [mine, theirs].map((l) => this.textOf(l[0])), shown = (l: readonly Put[]): Said => (isDeletion ? this.sayDeleted(first(l), [...c.accept, ...c.reject], false, typedBy(c)) : this.sayPut(first(l), both));
      return { ...out, here: safely(() => shown(mine), UNREADABLE), other: safely(() => shown(theirs), UNREADABLE), base: isDeletion || c.base === null ? null : safely(() => this.say(c.accept[0][0], c.base, undefined, both), null) };
    });
  }
  /** One side of a deletion that someone (`whose`, where each has a card of their own) changed something in meanwhile. */
  private sayDeleted(p: Put | undefined, all: readonly Put[], isDecided = false, whose: string | null = null): Said {
    if (!p) return { text: 'Deleted', isNote: true };
    const v = this.valueOf(p), r = regOf(p[0])!;
    // (a resolved comment opened again goes from the resolved ones, and is a flag again in the same step: that is no deletion)
    const flag = r.type === 'value' && threadOn(p[0]) === null && r.item.startsWith(THREADS) ? flagOf(r.item) : '', opens = flag ? all.find(([key, entry]) => key === p[0] && !!entry && this.valueOf([key, entry]) === null && (this.s.version(flag, entry)?.value ?? null) !== null)?.[1] : null;
    // (decided for the resolved one, it can still be open: then it is only said to be kept)
    if (opens && (v === null || !isDecided || this.view.val(flag) === null)) {
      const at = `${r.item}@resolved`, by = this.entry(opens);
      // (as the other side wrote it, who had not seen it opened: nor what was written to it after that)
      const is = last(this.s.versions(at), (x) => { const e = x.entry; return x.value !== null && !x.undo && !!e && !!by && !hasSeen(by, e) && !hasSeen(e, by); })?.value ?? this.stood(at, undefined, (x) => x !== null);
      return v === null ? this.say(at, null) : this.say(at, is, undefined, [is, is]);
    }
    if (v === null || (r.type === 'in' && inTrash(placeOf(v)))) return { text: 'Deleted', isNote: true };
    return r.type === 'in' || isHolder(r, v) ? { text: 'Kept, with what was changed in it', isNote: true } : this.sayPut(p, [], whose);
  }
  private check(c: Conflict): Said {
    const what = [...new Set((c.pairs ?? []).map(([, d]) => this.place(d.slice(0, d.lastIndexOf(' ')))?.what ?? '').filter(Boolean))].join(', ');
    if (c.key.endsWith('structure.*')) return { text: `The structure and ${what || 'its data'} were changed by different people. Check that they are of the same compound.`, isNote: true };
    if (c.key.startsWith(':chemweave-flags.json')) return { text: 'It was answered by one person while another resolved it.', isNote: true };
    return { text: 'A name in it was changed while someone else typed under the old one. Check that what is there belongs together.', isNote: true };
  }

  // ---------------------------------------------------------------- what others changed

  /** What others changed. `isIn`: which entries count, for a card. */
  updates(isIn: (card: string, e: Entry) => boolean, isOld: (e: Entry) => boolean = () => false): UpdateCard[] {
    interface Got { place: Place; keys: Map<string, Entry[]>; notes: Entry[]; whole: 'added' | 'deleted' | 'moved' | null }
    const cards = new Map<string, Got>(), waits = new Set(this.s.conflicts.flatMap((c) => (c.state === 'open' ? [...c.accept, ...c.reject].map(([k]) => k) : [])));
    const others = this.s.entries.filter((e) => !this.names.isMine(e) && !isOld(e)), nth = new Map(this.s.entries.map((e, i) => [e, i]));
    const got = (p: Place): Got => { let g = cards.get(p.id); if (!g) cards.set(p.id, (g = { place: p, keys: new Map(), notes: [], whole: null })); return g; };
    // what came, went or was moved as a whole first: all else of it is part of that
    const whole = new Map<string, Got>();
    for (const e of others) for (const c of e.changes) {
      const r = regOf(c.key)!;
      if (r.type !== 'in') continue;
      const p = this.place(c.key)!;
      if (!isIn(p.id, e) || waits.has(c.key)) continue;
      const g = got(p); (g.keys.get(c.key) ?? g.keys.set(c.key, []).get(c.key)!).push(e);
    }
    for (const g of cards.values()) {
      const [[key, l]] = g.keys, { old, now } = this.before(key, l), is = (v: string | null): boolean => v !== null && !inTrash(placeOf(v)), at = (v: string): string => { const x = placeOf(v); return `${x.up}|${x.list}`; };
      g.whole = !this.isTheirs(key, l) ? null : !is(old) && is(now) ? 'added' : is(old) && !is(now) ? 'deleted' : is(old) && is(now) && at(old!) !== at(now!) ? 'moved' : null;
      if (g.whole) { g.place = { ...g.place, what: this.kindOf(g.place.owner) }; if (g.whole !== 'moved') whole.set(g.place.owner, g); } else cards.delete(g.place.id);
    }
    /** Where a register's owner is part of something that came or went. */
    const under = (owner: string): Got | undefined => whole.get(owner);
    for (const e of others) {
      for (const c of e.changes) {
        const r = regOf(c.key)!, p = this.place(c.key), w = under(r.owner);
        if (r.type === 'in' && !w) continue;
        if (w && r.type !== 'in') { if (isIn(w.place.id, e)) (w.keys.get(c.key) ?? w.keys.set(c.key, []).get(c.key)!).push(e); continue; }
        // (nor what is in something that isn't on this person's page)
        if (!p || r.type === 'in' || waits.has(c.key) || (r.owner && this.view.where(r.owner) !== 'live') || !isIn(p.id, e)) continue;
        const g = got(p); (g.keys.get(c.key) ?? g.keys.set(c.key, []).get(c.key)!).push(e);
      }
      // (a comment written on someone's change is shown on the card of that change. The person who made the change
      // has no card for it, so theirs is a card of its own, by what the comment is about.)
      const onEntry = e.note?.on === undefined ? undefined : this.entry(e.note.on);
      const onMine = !!onEntry && this.names.isMine(onEntry);
      if (e.note && (!e.note.on || onMine)) { const p = this.placeOfKeys(e.note.about); if (p && isIn(p.id, e)) got(p).notes.push(e); }
      for (const d of e.decisions ?? []) if (d.note) { const p = this.placeOfConflict({ ...d.was, state: 'open', decisions: [] }); if (isIn(p.id, e)) got(p).notes.push(e); }
    }
    const out: (UpdateCard & { ord: number })[] = [];
    for (const g of cards.values()) {
      const parts = g.whole ? (g.whole === 'moved' ? this.partsOf([[...g.keys][0]]) : []) : safely(() => this.partsOf([...g.keys]), [{ what: '', old: null, now: UNREADABLE }]);
      if (!g.whole && !parts.length && !g.notes.length) continue;
      const from = [...new Set([...(g.whole || parts.length ? [...g.keys.values()].flat() : []), ...g.notes])].sort((a, b) => nth.get(a)! - nth.get(b)!), last = from.at(-1)!;
      const remarks = g.notes.flatMap((e): Remark[] => [...(e.note ? [e.note.text] : []), ...(e.decisions ?? []).flatMap((d) => (d.note && this.placeOfConflict({ ...d.was, state: 'open', decisions: [] }).id === g.place.id ? [d.note] : []))].map((text) => ({ by: e.by, at: e.at, text })));
      const keysOf = (e: Entry): string[] => [...g.keys].flatMap(([k, l]) => (l.includes(e) ? [k] : []));
      out.push({
        ...this.card(g.place, { by: last.by || 'Another program', who: last.who, at: last.at }), remarks, type: 'update', did: g.whole ?? 'changed', parts, entries: from.map((e) => e.id),
        reject: g.whole || parts.length ? this.inEffect(from).reverse().flatMap((e): ReviewStep[] => { const keys = keysOf(e); if (!keys.length) return []; const again = g.whole ? this.again(e, keys) : null; return [again ? { undo: again.id } : { undo: e.id, keys }]; }) : [], ord: nth.get(last)!,
        about: [...new Set([...g.keys.keys(), ...g.notes.flatMap((e) => [...(e.note?.about ?? []), ...(e.decisions ?? []).map((d) => d.was.key)])])].filter((k) => regOf(k) && this.place(k)?.id === g.place.id).slice(0, 50),
      });
    }
    // (a comment written on a card says which: it goes to the card that shows what it was written on, wherever
    // that is now (here, or under Reviewed for whoever has seen it), and to no other card of the same field)
    for (const c of out) c.remarks = [...c.remarks, ...this.written(c.id, c.entries, c.id)].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    return out.sort((a, b) => b.ord - a.ord).map(({ ord: _, ...c }) => c);
  }
  /**
   * The comments written on a card: by the card's own name, or by an entry it shows. One save holds changes to
   * several compounds and fields, so a comment written on such an entry belongs to the card of the place it is
   * about (`place`), and not to the other cards that show the same entry.
   */
  private written(id: string, entries?: readonly string[], place?: string): Remark[] {
    if (!this.notes || this.notesFor !== this.s.entries.length) {
      const gone = new Set(this.s.entries.flatMap((e) => (e.undid ? [e.undid] : [])));
      this.notes = new Map();
      for (const e of this.s.entries) {
        const on = e.note?.on;
        if (on === undefined || gone.has(e.id)) continue;
        const it = { by: e.by, at: e.at, text: e.note!.text, about: e.note!.about };
        (this.notes.get(on) ?? this.notes.set(on, []).get(on)!).push(it);
      }
      this.notesFor = this.s.entries.length;
    }
    // (one written about nothing in particular, by an older Chemweave, is of the card it names)
    const here = (n: Noted): boolean => !place || !n.about.length || n.about.some((k) => this.place(k)?.id === place) || !n.about.some((k) => this.place(k));
    return [id, ...(entries ?? [])].flatMap((k) => (this.notes!.get(k) ?? []).filter(here)).map(({ by, at, text }) => ({ by, at, text }));
  }
  /** The comments by the card or entry they were written on, worked out once. */
  private notes: Map<string, Noted[]> | null = null;
  private notesFor = -1;
  private kindOf(owner: string): string { return owner.startsWith('c-') ? 'Compound' : owner.startsWith('k-') ? 'Scheme' : 'Section'; }
  private placeOfKeys(keys: readonly string[]): Place | null { for (const k of keys) { const p = this.place(k); if (p) return p; } return null; }

  /** What a register was before the first of these entries, and what it is on the page. */
  private before(key: string, l: readonly Entry[]): { old: string | null; now: string | null } {
    // (someone else's decision about a conflict: what was on this person's page before it came is the version
    // the decision replaced that was made here, not what both versions were made from; a conflict is named by
    // the whole thing, so a paragraph or a cell of it is found by the register's own item)
    // (the last of them that decided it, not the first: the one that replaced the version made here)
    const item = regOf(key)?.item;
    const decisions = l.filter((e) => (e.decisions ?? []).some((d) => d.was.key === key || d.was.key === item));
    // (where none of the decisions replaced a version made here, what was on this person's page is what was
    // there before these entries came, and not the version a decision of other people's settled between them)
    let v = this.s.version(key, l[0].id), here: Ver | undefined;
    // (decisions chain: a second one replaced the first one's version, so the version made here is the one the
    // earliest of them replaced. Stepping back from the last stops at the first that has a version made here.)
    // (a version of one's own that was deleted is one too: `undo` alone says which are of taking something back)
    for (let i = decisions.length - 1; i >= 0 && !here; i--) {
      const at = this.s.version(key, decisions[i].id);
      here = at?.over.find((x) => !!x.entry && this.names.isMine(x.entry) && !x.undo);
      if (here) v = at;
    }
    const was: Ver | undefined = here ?? v?.undo ?? v?.over[0];
    // (a reference that is one with another still says what this one of them says)
    const on = this.view.shown(key)?.value ?? null, isOne = !!on?.startsWith('{') && [...this.s.aliases.values()].some((all) => all.includes(key));
    return { old: was?.value ?? null, now: isOne ? on : this.view.val(key) };
  }
  /** What an entry took back in the end, when it took back something that took back something…; and whether that is there again by it. */
  private rootOf(e: Entry): { root: string; isBack: boolean } | null {
    let root = e.undid, n = 1;
    for (let at = root ? this.entry(root) : undefined; at?.undid && n < 10_000; at = this.entry(root!)) { root = at.undid; n++; }
    return root ? { root, isBack: n % 2 === 0 } : null;
  }
  /** These entries without the ones that took another of them back and put it there again: rejecting that one is all there is to do. */
  private inEffect(l: readonly Entry[]): Entry[] {
    const roots = new Map(l.map((e) => [e, this.rootOf(e)] as const)), isBack = new Map<string, boolean>();
    for (const e of l) { const of = roots.get(e); if (of && l.some((x) => x.id === of.root)) isBack.set(of.root, of.isBack); }
    return l.filter((e) => !isBack.get(roots.get(e)?.root ?? ''));
  }
  /** The entry that shows what `e` made again (taking it back was taken back), where that wrote it anew. */
  private again(e: Entry, keys: readonly string[]): Entry | null {
    for (const k of keys) { const on = this.view.shown(k)?.entry, of = on ? this.rootOf(on) : null; if (on && of?.isBack && of.root === e.id) return on; }
    return null;
  }
  /** Whether what is on the page is of these entries, and not something this person made of it since (or beside it). */
  private isTheirs(key: string, l: readonly Entry[]): boolean {
    const on = this.view.shown(key)?.entry, last = this.s.version(key, l.at(-1)!.id);
    if (!on || !this.names.isMine(on)) return true;
    const of = this.rootOf(on);
    if (of?.isBack && l.some((e) => e.id === of.root)) return true;
    // (theirs took this person's back: then it is an older one of theirs that shows)
    return !!last && this.s.version(key, on.id)!.ord < last.ord && !this.view.heads(key).some((h) => h.entry === on && h.ord > last.ord) && !!last.undo;
  }

  private partsOf(keys: readonly (readonly [string, readonly Entry[]])[]): Part[] {
    const out: Part[] = [], lines = new Set<string>(), threads = new Set<string>();
    let isMoved = false;
    for (const [key, l] of keys) {
      const r = regOf(key)!;
      if (r.type === 'cols' || r.type === 'rest' || !this.isTheirs(key, l)) continue;
      const thread = r.item.startsWith(THREADS) && (r.type === 'resolved' || r.type === 'value') ? r.item : '';
      if (thread) {
if (threads.has(thread)) continue;
        threads.add(thread);
        const flag = flagOf(thread), p = this.resolution(thread, Math.min(...keys.filter(([k]) => k === thread || k === `${thread}@resolved` || k === flag).map(([k, x]) => this.s.version(k, x[0].id)!.ord)));
        // (unless it was this person who did that)
        const on = this.view.shown(this.view.val(flag) !== null ? flag : this.view.val(thread) === null ? thread : `${thread}@resolved`);
        // (or who did the same while the other did: the first of the two is shown)
        const same = on?.value && this.view.val(flag) === null ? flagIn(on.value) : '';
        const isMine = [on, ...(same ? this.view.heads(`${thread}@resolved`).filter((h) => h.value !== null && flagIn(h.value) === same) : [])].some((v) => v?.entry && !v.undo && this.names.isMine(v.entry));
        if (p && !isMine) out.push(p);
        continue;
      }
      // (what is kept of a text or a list that is another kind of file now)
      const form = r.type === 'file' ? null : this.view.form(r.file);
      if (form !== null && form !== 'text' && form !== 'json') continue;
      const { old, now: on } = this.before(key, l);
      // (a reply is there only with its thread)
      const now = r.item.startsWith(THREADS) && this.view.val(r.item) === null ? null : on;
      // (one that is part of another now: what became of it is said there)
      if (this.view.shown(key)?.value?.startsWith('=') && [...this.s.aliases.values()].some((all) => all.includes(key))) continue;
      // (nor one taken out together with the one it is part of, where that is listed)
      if (now === null && [...this.s.aliases].some(([lead, all]) => key !== lead && all.includes(key) && keys.some(([k, x]) => { if (k !== lead || !this.isTheirs(k, x)) return false; const b = this.before(k, x); return b.old !== b.now; }))) continue;
      if (r.type === 'pos') { isMoved ||= old !== null && now !== null && old !== now && (!!r.file || !keys.some(([k]) => k === `${r.owner}@in`)); continue; }
      if (old === now) continue;
      // (a list or a table that is there now, or what kind a file is: its parts say what is in it)
      if ([old, now].some((v) => v !== null && isHolder(r, v))) {
        if (r.type === 'file' && now === null) out.push({ what: '', old: null, now: { text: 'Deleted', isNote: true } });
        // (a text that is a picture or another file now, or the other way round)
        else if (r.type === 'file' && !((now === 'text' || now === 'json') && keys.some(([k]) => { const x = regOf(k)!; const v = this.view.val(k); return x.type !== 'file' && x.file === r.file && v !== null && !isHolder(x, v); })) && [old, now].some((v) => v !== null && !isHolder(r, v))) out.push({ what: '', old: null, now: this.sayNow(key) });
        continue;
      }
      if (r.type === 'col' && old !== null && now !== null) { if (alignmentOf(old) !== alignmentOf(now)) out.push({ what: 'Column', old: this.say(key, old, undefined, [old, now]), now: this.say(key, now, undefined, [old, now]) }); continue; }
      if (r.type === 'row' || r.type === 'col') {
        const said = this.rowOf(key);
        lines.add(`${r.item} ${r.part}`);
        out.push({ what: r.type === 'row' ? 'Row' : 'Column', old: now === null ? said : null, now: now === null ? { text: 'Deleted', isNote: true } : said });
        continue;
      }
      out.push({ what: this.partOf(r), old: old === null ? null : this.say(key, old, undefined, [old, now]), now: now === null ? null : this.say(key, now, undefined, [old, now]) });
      if (r.type === 'cell') out.at(-1)!.what += `\u0000${r.item} ${r.part}\u0000${r.item} ${r.col}`;
    }
    // (the cells of a row or column that came or went are part of that)
    const left = out.filter((p) => !p.what.split('\u0000').slice(1).some((x) => lines.has(x))).map((p) => ({ ...p, what: p.what.split('\u0000')[0] }));
    if (isMoved && !left.length) left.push({ what: '', old: null, now: { text: 'Moved', isNote: true } });
    return left;
  }

  // ---------------------------------------------------------------- what was reviewed

  /** What was decided: conflicts by anyone, and what this person saw or put back. */
  done(seen: Seen): DoneCard[] {
    const out: (DoneCard & { ord: number })[] = [], ordOf = (id: string): number => this.s.entries.findIndex((e) => e.id === id);
    // (a comment of one's own about a card belongs on it: `updates` lists what others did, so it leaves these out)
    const gone = new Set(this.s.entries.flatMap((e) => (e.undid ? [e.undid] : [])));
    const noted = this.s.entries.filter((e) => e.note && !gone.has(e.id));
    // (a comment written on a card under Reviewed says which card: everyone sees it there, and on no other card)
    const onCard = (id: string): Remark[] => noted.flatMap((e) => (e.note!.on === id ? [{ by: e.by, at: e.at, text: e.note!.text }] : []));
    // (one written by an older Chemweave says only what it is about: it goes on the first card of that place, and on no other)
    const myNotes = noted.filter((e) => this.names.isMine(e) && !e.note!.on);
    const left = new Map<string, Entry[]>();
    for (const e of myNotes) { const id = this.placeOfKeys(e.note!.about)?.id; if (id !== undefined) { const l = left.get(id); if (l) l.push(e); else left.set(id, [e]); } }
    const mineOn = (place: string, not?: Entry): Remark[] => {
      const its = left.get(place) ?? [];
      left.set(place, its.filter((e) => e === not));
      return its.flatMap((e) => (e === not ? [] : [{ by: e.by, at: e.at, text: e.note!.text }]));
    };
    const inOrder = (l: Remark[]): Remark[] => l.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    for (const c of this.s.conflicts) {
      const d = c.decisions.at(-1);
      if (c.state === 'open' || !d) continue;
      const place = this.placeOfConflict(c);
      const puts = c.state === 'accepted' ? c.accept : c.reject, isDeletion = c.id.endsWith('|deleted'), both = !isDeletion && puts[0] && ['col', 'resolved'].includes(regOf(puts[0][0])?.type ?? '') ? [c.accept, c.reject].map((l) => (l[0] ? this.textOf(l[0]) : null)) : [];
      out.push({
        ...this.card(place, d, c.id), type: 'done', of: 'conflict', choice: c.state, isMine: this.names.isMine(d),
        remarks: inOrder([...c.decisions.flatMap((x) => (x.note ? [{ by: x.by, at: x.at, text: x.note }] : [])), ...onCard(c.id), ...mineOn(place.id)]),
        // (what a comment on it is about: the registers of this card, so that it is shown beside them on the page)
        about: this.aboutOf(c, place),
        now: c.kind === 'check' ? { text: 'Checked', isNote: true } : c.kind === 'order' ? null : safely(() => (isDeletion ? this.sayDeleted(puts[0], [...c.accept, ...c.reject], true) : this.sayPut(puts[0], both)), null), reopen: [{ undo: d.entry, keys: undefined }], ord: ordOf(d.entry),
      });
    }
    const back = new Map<string, { p: Place; l: Entry[] }>();
    for (const e of this.s.entries) {
      // (what one put back of someone else's, unless that was taken back again)
      if (!e.undid || gone.has(e.id) || !this.names.isMine(e)) continue;
      const of = this.rootOf(e);
      if (!of || of.isBack || !this.isOther(of.root)) continue;
      const p = this.placeOfKeys(e.changes.map((c) => c.key));
      if (!p) continue;
      // (of several saves: one card)
      const id = `${p.id} ${e.at}`, was = back.get(id);
      if (was) was.l.push(e); else back.set(id, { p, l: [e] });
    }
    for (const { p, l } of back.values()) {
      const [e] = l, isWhole = p.id.endsWith('|@in');
      const now: Said | null = isWhole ? { text: this.view.where(p.owner) === 'live' ? 'Put back' : 'Taken out', isNote: true } : safely(() => this.sayBack(p, l), null);
      out.push({ ...this.card(isWhole ? { ...p, what: this.kindOf(p.owner) } : p, e, e.id), type: 'done', of: 'update', choice: 'rejected', isMine: true, remarks: inOrder([...(e.note ? [{ by: e.by, at: e.at, text: e.note.text }] : []), ...onCard(e.id), ...mineOn(p.id, e)]),
        about: [...new Set(e.note?.about ?? e.changes.map((c) => c.key))].filter((k) => regOf(k) && this.place(k)?.id === p.id).slice(0, 50), now, reopen: [...l].reverse().map((x) => ({ undo: x.id })), ord: ordOf(e.id) });
    }
    for (const u of this.updates((card, e) => isSeen(seen, card, e), (e) => seqOf(e.id) <= own(seen.base, e.who))) {
      out.push({ id: u.id, owner: u.owner, field: u.field, name: u.name, what: u.what, by: u.by, who: u.who, at: u.at, remarks: inOrder([...u.remarks, ...mineOn(u.id)]), about: u.about, entries: u.entries, type: 'done', of: 'update', choice: 'accepted', isMine: true, now: u.did !== 'changed' ? { text: plainName(u.did), isNote: true } : last(u.parts, (x) => x.now !== null)?.now ?? null, reopen: null, unsee: u.id, ord: ordOf(u.entries.at(-1)!) });
    }
    return out.sort((a, b) => b.ord - a.ord).map(({ ord: _, ...c }) => c);
  }
  /** What is on the page since these entries put something back. */
  private sayBack(p: Place, l: readonly Entry[]): Said | null {
    const its = l.flatMap((e) => e.changes.map((c) => ({ e, key: c.key }))).filter((x) => this.place(x.key)?.id === p.id), regs = its.map((x) => regOf(x.key)!);
    const thread = regs.find((r) => r.item.startsWith(THREADS))?.item ?? its.map((x) => threadOn(x.key)).find((x) => x);
    if (thread) {
      const got = this.resolution(thread, Math.min(...l.map((e) => this.s.entries.indexOf(e))), true)?.now;
      if (got) return got;
      // (it is about the comment itself, or else about a reply)
      const flag = flagOf(thread), on = its.some((x) => x.key === flag) ? flag : its.find((x) => regOf(x.key)!.type === 'reply')?.key;
      if (!on || on === flag) {
        const here = this.view.val(thread), at = `${thread}@resolved`, is = here === null ? null : this.view.val(at);
        if (this.view.val(flag) !== null) return this.sayNow(flag);
        if (here === null) return { text: 'Deleted', isNote: true };
        if (is && flagIn(is)) return this.say(at, is);
      }
      if (on) return this.view.val(on) === null || (on !== flag && this.view.val(thread) === null) ? { text: 'Deleted', isNote: true } : this.sayNow(on);
    }
    const [{ e, key }] = its, r = regOf(key)!, v = this.view.val(key);
    if (v !== null && r.type === 'value' && isHolder(r, v)) return null;
    if (v === null && (r.type === 'row' || r.type === 'col')) return { text: 'Deleted', isNote: true };
    // (a column that was there before and after: how it is aligned)
    const col = r.type === 'col' ? this.before(key, [e]).old : null;
    return this.sayNow(key, col === null ? [] : [col, v]);
  }
  /** Whether an entry is someone else's own work (and no decision). */
  private isOther(id: string): boolean { const e = this.entry(id); return !!e && !this.names.isMine(e) && !e.decisions; }

  /** All there is to review, conflicts first, each as the pages come. */
  open(seen: Seen, order: (owner: string) => number = () => 0): (ConflictCard | UpdateCard)[] {
    const by = <T extends Card>(l: T[]): T[] => l.map((c, i) => ({ c, i, at: order(c.owner) })).sort((a, b) => a.at - b.at || a.i - b.i).map((x) => x.c);
    return pushAll<ConflictCard | UpdateCard>([...by(this.conflicts())], by(this.updates((card, e) => !isSeen(seen, card, e), (e) => seqOf(e.id) <= own(seen.base, e.who))));
  }
}
