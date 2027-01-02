// An SI project's front matter (SPEC §13k.4), on the project's own page: the cover page (its
// heading, the title, authors with the marks of their notes and who is corresponding, the
// author notes (affiliations or notes such as "contributed equally") and an extra text; its
// spacing is on the ribbon's Cover Page tab), the table of contents (its title and what it
// lists) and the text block (General Information unless its heading is changed). Kept in project.json
// and front/*.txt as SI Assistant keeps them.

import { markField, typedAt, type SaveTyped } from './si-typed';
import { savingField } from '../editor/field-keys';
import { tick } from '../si/asked';
import { ChangedOutsideError, putBackKey, type Json, type SiProject } from '../si/project';
import { COVER_HEADINGS } from '../si/compile-doc';
import { COVER_GAP_KEYS, COVER_GAP_LABELS, TOC_LIST_LABELS, TOC_TREE, coverGaps, textBlockName, storeCoverGaps, storeTocLists, tocLists, type TocLists } from '../si/front-layout';
import { SiRichBox } from './si-rich';
import { frontSrc } from '../si/source-map';
import { takeOutside } from '../si/outside-change';
import { cloneJson } from '../si/pyjson';
import { addInfo } from './info-tip';

export interface SiFrontHost {
  project: SiProject;
  flash(msg: string, ms?: number): void;
  label(ref: string): string;
  mentionable(): { id: string; label: string; text: string }[];
  /** Saved: the tab's name follows the title. */
  titleChanged(): void;
  /** Draw the page again (an author or author note added, moved or taken off). */
  redraw(): void;
  /** Another program changed what `box` could not save: the person is asked whose version stays. */
  whose?(e: ChangedOutsideError, box: SiRichBox): void;
  /** What is typed in the page's boxes, as its save starts: given back to the person when it can't be saved and its box is gone. */
  saveTyped?: SaveTyped;
  /** A save of the page went in: what it has to say is said. */
  saved?(): void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const dict = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const rows = (v: unknown): Json[] => (Array.isArray(v) ? v.filter((x): x is Json => !!x && typeof x === 'object' && !Array.isArray(x)) : []);

/** What was typed in a box: its name, and the box it is (`slot`: a row's goes by the row, wherever that is). */
/** `value`: what its setting holds now, as the box shows it. */
interface BoxText { label: string; text: string; slot: string; value: () => string; box: HTMLElement }
/** `made`: what its setting held once this was put in it. */
interface Typed extends BoxText { key: string; was: string; made: string }
/** A list's rows as last seen, each with a number of its own that stays with it (they have no IDs in the file). */
interface RowIds { ids: number[]; rows: Json[] }
/** A project's front page saves: shared by its pages, as one drawn again has the saves of the one before it to wait for. */
interface FrontSaves {
  /** The saves, one after another (never rejected), and how many have not begun. */
  pending: Promise<void>;
  waiting: number;
  /** When the first change not saved yet was made (tick). */
  asked: number | null;
  /** Settings changed since the last save that worked → what was saved of each (none: it was not set), and where it was. */
  stored: Map<string, { was: Json[string][]; order: string[] }>;
  /** The same → what they were changed to. */
  made: Map<string, string>;
  /** Boxes (by slot) typed in since then, and those whose text could not be saved, with the setting it is for as it was then. */
  typed: Map<string, Typed>;
  /** Why what was typed last in a box could not be saved, by its slot. */
  why: Map<string, unknown>;
  failed: Map<string, Typed>;
  /** Texts just refused over another program's change, while the page is drawn again. */
  refused: Typed[];
  /** The rows of the lists now, and as they were at the last save that worked (while `stored` has the list): one for all pages. */
  rows: Map<ListKey, RowIds>;
  rowsWas: Map<ListKey, RowIds>;
  /** The rows as they were before, the newest first: one whose name was changed, and changed back, or that comes back, has the number it had. */
  past: Map<ListKey, RowIds[]>;
  /** Rows taken off here, and the next number. */
  removed: Set<number>;
  next: number;
  /** The pages that were there since: something can still be typed in one drawn over. */
  pages: SiFrontPage[];
  /** The page drawn last: another one's save can take in another program's change while this one is typed in. */
  page: SiFrontPage | null;
  /** The page is to be drawn again once a save works. */
  redraw: boolean;
}
const SAVES = new WeakMap<SiProject, FrontSaves>();

/** The same but for spaces, and in a box of note marks (`list`) commas: it shows a value set in order. */
const reads = (a: string, b: string, list: boolean): boolean => { const plain = (x: string): string => x.replace(list ? /[\s,;]+/g : /\s+/g, ' ').trim(); return plain(a) === plain(b); };
const movedUp = (l: readonly Json[], i: number): Json[] => (i < 1 ? [...l] : l.map((x, k) => (k === i - 1 ? l[i] : k === i ? l[i - 1] : x)));
type ListKey = 'authors' | 'affiliations';
const LISTS: readonly ListKey[] = ['authors', 'affiliations'];
/** Where each of the rows `was` is among `now`: the same row, else the one of the same `name`, each taken once (-1: gone). */
function rowsNow(was: readonly Json[], now: readonly Json[], name: string): number[] {
  const at = was.map(() => -1), taken = new Set<number>();
  const find = (same: (a: Json, b: Json) => boolean): void => was.forEach((a, i) => {
    if (at[i] >= 0) return;
    const free = (k: number): boolean => k >= 0 && k < now.length && !taken.has(k) && same(a, now[k]);
    const k = free(i) ? i : now.findIndex((_, n) => free(n));
    if (k >= 0) { at[i] = k; taken.add(k); }
  });
  find((a, b) => JSON.stringify(a) === JSON.stringify(b));
  // (of two with one name nobody knows which is which)
  const named = (l: readonly Json[], x: string): number => l.filter((y) => str(y[name]) === x).length;
  find((a, b) => !!str(a[name]) && str(a[name]) === str(b[name]) && named(was, str(a[name])) === 1 && named(now, str(a[name])) === 1);
  return at;
}

/** The rows `now` with the numbers that the same rows have in `from`, else had before (the newest that knows one), and new ones for the others. */
function numbered(q: FrontSaves, key: ListKey, now: Json[], ...from: (RowIds | undefined)[]): RowIds {
  const ids: (number | undefined)[] = now.map(() => undefined), used = new Set<number>();
  for (const l of [...from, ...(q.past.get(key) ?? [])]) {
    if (!ids.includes(undefined)) break;
    rowsNow(l?.rows ?? [], now, key === 'authors' ? 'name' : 'text').forEach((to, i) => {
      const id = l!.ids[i];
      if (to >= 0 && ids[to] === undefined && !used.has(id)) { ids[to] = id; used.add(id); }
    });
  }
  return { ids: ids.map((x) => x ?? q.next++), rows: cloneJson(now) };
}
/** These are the rows of a list now. One that is there isn't taken off, whatever was done before (a removal that could not be saved). */
function setRows(q: FrontSaves, key: ListKey, now: RowIds): void {
  const past = q.past.get(key) ?? [];
  if (JSON.stringify(past[0]) !== JSON.stringify(now)) q.past.set(key, [now, ...past].slice(0, 12));
  q.rows.set(key, now);
  for (const id of now.ids) q.removed.delete(id);
}

export class SiFrontPage {
  readonly el = el('div', 'si-front');
  readonly boxes: SiRichBox[] = [];
  /** The cover page's spacing boxes, shown in the ribbon's Cover Page tab (SiMode puts them there). */
  readonly coverSpacing = el('div', 'rb-row si-cover-spacing');

  constructor(private host: SiFrontHost) {
    const q = this.saves, before = q.page;
    q.page = this;
    if (before && !q.pages.includes(before)) q.pages.push(before);
    q.pages.push(this);
    for (const key of LISTS) this.drawn.set(key, this.seen(key).ids);
    this.build();
  }
  /** The rows this page was drawn with. */
  private readonly drawn = new Map<ListKey, readonly number[]>();
  /** The rows of a list as they are now, followed from where they were (another program, or an Undo, can have changed them). */
  private seen(key: ListKey): RowIds {
    const q = this.saves, now = numbered(q, key, rows(this.s[key]), q.rows.get(key));
    setRows(q, key, now);
    return now;
  }

  private get p(): SiProject { return this.host.project; }
  private get s(): Json { return this.p.settings; }

  private get saves(): FrontSaves {
    let q = SAVES.get(this.p);
    if (!q) SAVES.set(this.p, q = { pending: Promise.resolve(), waiting: 0, asked: null, stored: new Map(), made: new Map(), typed: new Map(), why: new Map(), failed: new Map(), refused: [], rows: new Map(), rowsWas: new Map(), past: new Map(), removed: new Set(), next: 1, pages: [], page: null, redraw: false });
    return q;
  }
  private flushers: (() => void)[] = [];
  /** The boxes typed in whose 700 ms has not run out yet: what the page closing asks about (SiMode.typingLeft). */
  private pending = new Set<() => void>();

  /** Whether a box of this page holds something typed and not written to the project yet. */
  typingLeft(): boolean { return this.pending.size > 0; }
  private track(f: () => Promise<unknown>): Promise<void> {
    const q = this.saves;
    return q.pending = q.pending.then(f).then(() => this.host.saved?.(), () => {});
  }

  /** Done when every save of this page so far has been written (what is still being typed in a box is left there). */
  settled(): Promise<void> { return this.saves.pending; }

  private flush(): void { for (const f of this.flushers) f(); }

  /** What is typed in a box that still has the keys is saved; done when every save of this page has been written. */
  commit(): Promise<void> {
    this.flush();
    return this.saves.pending;
  }

  /**
   * An author or affiliation moved or taken off, and the page drawn again once saved. The buttons
   * of the page as it was stay live until then: a second click is not another move or removal.
   */
  private listEdit(key: ListKey, i: number, change: (l: Json[], at: number) => Json[]): void {
    if (this.listBusy) return;
    this.listBusy = true;
    // (what is typed in a row goes with the row)
    this.flush();
    const at = this.rowNow(key, i);
    if (at < 0) { this.listBusy = false; return; }
    void this.save([key], () => {
      const q = this.saves, was = rows(this.s[key]), now = change(was, at), ids = this.seen(key).ids;
      this.s[key] = now;
      // (the page shows the rows as they were until it is drawn again: what is typed in one meanwhile is for that row)
      was.forEach((x, k) => { if (!now.includes(x)) q.removed.add(ids[k]); });
      setRows(q, key, { ids: now.map((x) => ids[was.indexOf(x)]), rows: cloneJson(now) });
    }, null, true).then(() => { this.listBusy = false; });
  }
  /** One value of an author or author note (the row as the settings have it now: a save can take in another program's). */
  private rowEdit(key: ListKey, i: number, change: Json, typed: BoxText | null = null): Promise<void> {
    const at = this.rowNow(key, i);
    if (at < 0) return Promise.resolve();
    return this.save([key], () => {
      const now = rows(this.s[key]).map((x, k) => (k === at ? { ...x, ...change } : x)), ids = this.seen(key).ids;
      this.s[key] = now;
      setRows(this.saves, key, { ids, rows: cloneJson(now) });
    }, typed);
  }
  /** Where row `i` of this page is in its list now; -1: another program took it off, -2: it was taken off here. */
  private rowAt(key: ListKey, i: number): number {
    const id = this.drawn.get(key)?.[i] ?? -1, at = this.saves.rows.get(key)?.ids.indexOf(id) ?? -1;
    return at < 0 && this.saves.removed.has(id) ? -2 : at;
  }
  /** The row as it is now (nothing: it is gone). */
  private rowOf(key: ListKey, i: number): Json | null { return rows(this.s[key])[this.rowAt(key, i)] ?? null; }
  /** A value of row `i` as its box shows it (null: the row is gone). */
  private cell(key: ListKey, i: number, name: string): string | null {
    const row = this.rowOf(key, i), v = row?.[name];
    return row && (Array.isArray(v) ? v.map(String).join(', ') : str(v));
  }
  private rowNow(key: ListKey, i: number): number {
    this.seen(key);
    const at = this.rowAt(key, i);
    if (at === -1) { this.host.flash(`Another program changed the list of ${key === 'authors' ? 'authors' : 'author notes'}, so this was not saved. The page shows the list as it is now.`, 8000); this.host.redraw(); }
    return at;
  }
  /** The box of `drawn`, this page drawn again, that is box `x` of a row here, wherever that row is by now (null: it is gone; undefined: `x` is in no row). */
  boxNow(drawn: SiFrontPage, x: Element): HTMLElement | null | undefined {
    const row = x.closest('.si-front-author, .si-front-aff');
    if (!row?.parentElement || !this.el.contains(row)) return undefined;
    const isAuthor = row.classList.contains('si-front-author'), key: ListKey = isAuthor ? 'authors' : 'affiliations', id = this.drawn.get(key)?.[[...row.parentElement.children].indexOf(row)] ?? -1;
    const there = drawn.el.querySelectorAll(isAuthor ? '.si-front-author' : '.si-front-aff')[drawn.drawn.get(key)?.indexOf(id) ?? -1];
    return there?.querySelectorAll<HTMLElement>('input')[[...row.querySelectorAll('input')].indexOf(x as HTMLInputElement)] ?? null;
  }
  private listBusy = false;
  /** The page's boxes, before another program's change is taken in; called after that, what each says when that changed the value that something not saved yet is being typed over ('': it didn't). */
  private readonly overtyped: (() => () => string)[] = [];
  /** The boxes told so, whose text may go over that value though the page doesn't show it; no other box's may (SiProject.askedAt). */
  private readonly told = new Set<HTMLInputElement>();
  private overtyping(i: HTMLInputElement, label: string, value: () => string | null, last: () => string): void {
    const list = i.classList.contains('si-front-marks');
    this.overtyped.push(() => {
      const was = value();
      return () => {
        const now = value();
        const told = !(i.value === last() || !this.el.isConnected || was === null || now === null || reads(now, was, list) || reads(now, i.value, list));
        if (told) this.told.add(i); else this.told.delete(i);
        return !told ? '' : `Another program changed ${label} to “${now}” while you were typing in it, so yours is kept.`;
      };
    });
  }
  /** Before another program's change is taken into the settings; called after that, what the page has to say. */
  private taking(): () => string[] {
    const boxes = this.overtyped.map((f) => f());
    return () => boxes.map((f) => f()).filter(Boolean);
  }
  /** Whether the text of this box was just refused over another program's change: the page drawn again shows that program's. */
  wasRefused(x: Element, text: string): boolean { return this.el.contains(x) && this.saves.refused.some((r) => r.label === x.getAttribute('aria-label') && r.text === text); }

  /** The texts of the front matter as saved from here. */
  private written = new Map<SiRichBox, string>();
  private saveText(which: 'cover' | 'general', box: SiRichBox, v: string, was: readonly string[]): void {
    let why: unknown;
    const save = this.track(() => this.p.writeFrontText(which, v, was).then(() => { this.written.set(box, v); }, (e: unknown) => { why = e; this.notSaved(box, e); }));
    this.host.saveTyped?.({ field: `front/${which} text`, box: box.el, text: v, saved: () => this.written.get(box) ?? box.knew[0] }, save.then(() => why));
  }
  private notSaved(box: SiRichBox, e: unknown): void {
    box.unsaved();
    // (nothing was written: what it would have written again isn't said)
    this.p.leftUndone.length = 0;
    if (e instanceof ChangedOutsideError && this.host.whose) { this.host.whose(e, box); return; }
    // (what a save of the project made now lacks)
    this.p.refusals++;
    this.host.flash(`Not saved: ${e instanceof Error ? e.message : String(e)}`);
  }

  /**
   * Change `keys` of the settings, giving each a new value (what it had is not changed in place), and save them.
   * `typed`: the box the change was typed in. Changes made while a save is being written go in with the next one; when
   * the last one fails, all that is not saved is put back, or it would go in with the next save of something else.
   */
  private save(keys: readonly string[], change: () => void, typed: BoxText | null = null, redraw = false): Promise<void> {
    const q = this.saves, s = this.s, now = (k: string): string => JSON.stringify(s[k] ?? null);
    const isList = (k: string): k is ListKey => (LISTS as readonly string[]).includes(k);
    for (const k of keys) if (!q.stored.has(k)) {
      q.stored.set(k, { was: Object.hasOwn(s, k) ? [s[k]] : [], order: Object.keys(s) });
      if (isList(k)) q.rowsWas.set(k, this.seen(k));
    }
    const before = new Map(keys.map((k) => [k, now(k)]));
    change();
    for (const k of keys) q.made.set(k, now(k));
    // (text not saved yet for another part of the same setting is still for it)
    const follow = (k: string, from: string): void => { for (const x of q.failed.values()) if (x.key === k && x.was === from) x.was = now(k); };
    for (const [k, was] of before) follow(k, was);
    if (typed) { q.why.delete(typed.slot); q.typed.set(typed.slot, { ...typed, key: keys[0], was: '', made: typed.value() }); q.failed.delete(typed.slot); }
    q.waiting++;
    const at = typed ? (this.told.has(typed.box as HTMLInputElement) ? Infinity : typedAt(typed.box)) : tick();
    q.asked = Math.min(q.asked ?? at, at);
    if (!q.pages.includes(this)) q.pages.push(this);
    const clear = (): void => { q.stored.clear(); q.made.clear(); q.typed.clear(); q.rowsWas.clear(); q.pages = q.page ? [q.page] : []; q.redraw = false; };
    const saved = this.track(async () => {
      q.waiting--;
      const asked = q.asked;
      q.asked = null;
      let going: [string, Json[string][]][] = [], sent = new Set(q.typed.values()), over: string[] = [], refused: { prior: Json; mine: Json } | null = null;
      let sentRows = new Map(q.rows);
      // (what is changed since is for the next save)
      const rest = (): void => {
        for (const [slot, x] of q.typed) if (sent.has(x)) q.typed.delete(slot);
        // (rows moved once more meanwhile go back to where this save has them)
        for (const [k] of going) if (isList(k)) q.rowsWas.set(k, sentRows.get(k) ?? this.seen(k));
        for (const [k, was] of going) q.stored.set(k, { was, order: Object.keys(s) });
      };
      try {
        // (as they are taken to be written: a change made while the save was getting ready goes in with it)
        await this.p.askedAt(asked, () => this.p.saveSettings(() => { going = [...q.stored.keys()].map((k) => [k, Object.hasOwn(s, k) ? [s[k]] : []]); sent = new Set(q.typed.values()); sentRows = new Map(q.rows); }, () => {
          const values = (of: (k: string) => Json[string][]): Json => Object.fromEntries([...q.stored.keys()].flatMap((k) => of(k).map((v) => [k, cloneJson(v)])));
          refused = { prior: values((k) => q.stored.get(k)!.was), mine: values((k) => (Object.hasOwn(s, k) ? [s[k]] : [])) };
          const pages = q.pages.map((x) => x.taking()), had = new Map([...q.stored.keys()].map((k) => [k, now(k)]));
          return (theirs, file) => {
            for (const k of LISTS) {
              const now = this.seen(k);
              sentRows.set(k, numbered(q, k, rows(theirs[k]), sentRows.get(k), now));
              // (a move not saved yet: where the rows go when it can't be)
              if (q.stored.has(k)) q.rowsWas.set(k, numbered(q, k, rows(file[k]), q.rowsWas.get(k), now));
            }
            // (what the boxes say goes by where their rows are now)
            over = [...new Set(pages.flatMap((f) => f()))];
            going = going.map(([k]) => [k, Object.hasOwn(theirs, k) ? [theirs[k]] : []]);
            // (what comes back when none of this can be saved is that program's)
            for (const [k, x] of q.stored) {
              if (q.made.get(k) === had.get(k)) q.made.set(k, now(k));
              x.was = Object.hasOwn(file, k) ? [cloneJson(file[k])] : [];
            }
          };
        }));
        redraw ||= q.redraw;
        if (!q.waiting) clear(); else { rest(); q.redraw = false; }
        for (const x of over) this.p.leftUndone.push(x);
      } catch (e) {
        const outside = e instanceof ChangedOutsideError;
        this.p.leftUndone.length = 0;
        // (what comes next saves this too)
        if (!outside && q.waiting) { q.redraw ||= redraw; q.asked = asked; return; }
        redraw ||= q.redraw;
        if (!outside) {
          for (const [k, { was, order }] of q.stored) {
            const made = now(k);
            if (made !== q.made.get(k)) continue;
            putBackKey(s, k, was, order);
            // (and its rows are where they were: what was typed in one meanwhile is for that row)
            if (isList(k)) setRows(q, k, numbered(q, k, rows(s[k]), q.rowsWas.get(k)));
            follow(k, made);
          }
          for (const [slot, x] of q.typed) { x.was = now(x.key); q.failed.set(slot, x); }
          for (const x of q.typed.values()) if (x.value() !== x.made) q.why.set(x.slot, e);
        }
        // (a change made while this one was being refused is still there, and goes in with the next save)
        if (outside) {
          rest();
          let waiting = q.waiting;
          // (what else this save had, and that program did not change, is saved without the refused one)
          if (refused && !e.unreadable) this.saveOthers(refused, e.clashes);
          const others = q.waiting > waiting;
          for (const x of sent) {
            // (typed in again since: that is what counts)
            if (q.typed.has(x.slot)) continue;
            if (x.value() !== x.made) q.why.set(x.slot, e); else if (others) q.typed.set(x.slot, x);
          }
          // (nor is what is typed right now, which the page drawn again would save)
          const before = q.waiting;
          for (const x of q.pages) x.flush();
          waiting += q.waiting - before;
          // (those were made before anyone was told of the other program's change: they don't go over it either)
          if (waiting) this.p.asking(e);
          if (!q.waiting) clear();
          over = over.filter((x) => ![...sent].some((t) => x.startsWith(`Another program changed ${t.label} to `)));
        } else clear();
        // (one that failed before it was written, its file unreadable say, is counted nowhere else)
        if (!outside) this.p.refusals++;
        this.host.flash([`The change could not be saved: ${e instanceof Error ? e.message : String(e)}`, ...over].join(' '), 8000);
        // (the page shows what is saved)
        if (outside) { redraw = true; q.refused = [...sent]; }
      }
      if (redraw) try { this.host.redraw(); } finally { q.refused = []; }
    });
    // (one that fails can go in with the next: known once none is left)
    if (typed) this.host.saveTyped?.({ field: `front/${typed.slot}`, box: typed.box, text: typed.text, name: typed.label }, saved.then(async () => { while (q.waiting) await q.pending; await q.pending; return q.why.get(typed.slot); }));
    return saved;
  }

  /** A save was refused over one value: what was changed here in the others since they were saved (`prior`) is put back in and saved. */
  private saveOthers({ prior, mine }: { prior: Json; mine: Json }, clashes: readonly string[]): void {
    const s = this.s, now: Json = Object.fromEntries(Object.keys({ ...prior, ...mine }).flatMap((k) => (Object.hasOwn(s, k) ? [[k, cloneJson(s[k])]] : [])));
    const was = JSON.stringify(now), before = new Map(Object.entries(now).map(([k, v]) => [k, JSON.stringify(v)]));
    for (const name of clashes) {
      // ("cover ▸ heading": that box's value stays that program's, the others of the cover page are put back)
      const path = name.split(' ▸ '), last = path.pop()!, at = (o: Json): Json => path.reduce((x: Json, k) => dict(x[k]), o), [to, from] = [at(mine), at(now)];
      if (Object.hasOwn(from, last)) to[last] = cloneJson(from[last]); else delete to[last];
    }
    takeOutside(prior, now, mine, { rows: new Set(LISTS) });
    if (JSON.stringify(now) === was) return;
    const keys = Object.keys({ ...prior, ...mine }).filter((k) => before.get(k) !== JSON.stringify(now[k]));
    void this.save(keys, () => {
      for (const k of keys) if (Object.hasOwn(now, k)) s[k] = now[k]; else delete s[k];
      for (const k of LISTS) if (keys.includes(k)) this.seen(k);
    });
  }

  /** What was typed in this box and could not be saved, while the setting is still as it was then (null: nothing, or it was changed elsewhere since). */
  private unsaved(slot: string): string | null {
    const f = this.saves.failed.get(slot);
    if (!f) return null;
    if (JSON.stringify(this.s[f.key] ?? null) === f.was) return f.text;
    this.saves.failed.delete(slot);
    return null;
  }

  /**
   * A text box saved as it is typed in (0.7 s after the last key, so the live preview follows it) and as you leave it.
   * What could not be saved stays in the box, also when the page is drawn again, and is saved with its next change or as the page is left.
   */
  private input(value: () => string | null, placeholder: string, label: string, save: (v: string, typed: BoxText) => void, cls = '', row: { key: ListKey; i: number; name: string } | null = null): HTMLInputElement {
    const slot = row ? `${row.key} ${this.drawn.get(row.key)?.[row.i] ?? -1} ${row.name}` : label;
    const i = el('input', cls);
    i.value = value() ?? '';
    const kept = this.unsaved(slot);
    i.placeholder = placeholder;
    i.setAttribute('aria-label', label);
    let last = i.value;
    markField(i, `front/${slot}`);
    if (kept !== null) i.value = kept;
    let timer = 0;
    const flush = (): void => {
      clearTimeout(timer);
      timer = 0;
      this.pending.delete(flush);
      const text = i.value;
      // (put back to what is saved: what could not be saved of it is given up)
      if (text === last && this.unsaved(slot) !== text) { this.saves.failed.delete(slot); return; }
      last = text;
      savingField(i);
      save(text.trim(), { label, text, slot, value: () => value() ?? '', box: i });
    };
    i.addEventListener('input', () => { clearTimeout(timer); this.pending.add(flush); timer = window.setTimeout(flush, 700); });
    i.addEventListener('change', flush);
    this.flushers.push(flush);
    this.overtyping(i, label, value, () => last);
    return i;
  }

  /** A number box (points) saved as it is typed in and as you leave it; an empty or unreadable box is put back. */
  private number(value: () => number, label: string, save: (v: number, typed: BoxText) => void): HTMLInputElement {
    const i = el('input', 'si-front-num');
    i.type = 'number';
    i.min = '0';
    i.max = '400';
    i.step = '1';
    i.value = String(value());
    i.disabled = this.p.readOnly;
    i.setAttribute('aria-label', `${label} (points)`);
    let last = i.value;
    const kept = this.unsaved(label);
    markField(i, `front/${label}`);
    if (kept !== null) i.value = kept;
    let timer = 0;
    const flush = (): void => {
      clearTimeout(timer);
      timer = 0;
      this.pending.delete(flush);
      if (i.value === last && this.unsaved(label) !== i.value) { this.saves.failed.delete(label); return; }
      const v = Number(i.value);
      if (i.value.trim() === '' || !Number.isFinite(v) || v < 0) { i.value = last; return; }
      // (more than the most is put back as the most, in the box as well as in the file)
      i.value = String(Math.min(400, v));
      last = i.value;
      savingField(i);
      save(Math.min(400, v), { label, text: last, slot: label, value: () => String(value()), box: i });
    };
    i.addEventListener('input', () => { clearTimeout(timer); this.pending.add(flush); timer = window.setTimeout(flush, 700); });
    i.addEventListener('change', flush);
    this.flushers.push(flush);
    this.overtyping(i, label, () => String(value()), () => last);
    return i;
  }

  /** "+ Add Author" under a list (the same as Insert ▸ Author). */
  private addButton(text: string, act: () => void): HTMLButtonElement {
    const b = el('button', 'si-link si-front-add', `+ ${text}`);
    b.type = 'button';
    b.disabled = this.p.readOnly;
    b.addEventListener('click', act);
    return b;
  }

  private mini(text: string, title: string, act: () => void, disabled = false): HTMLButtonElement {
    const b = el('button', 'si-mini', text);
    b.type = 'button';
    b.title = title;
    b.disabled = disabled;
    b.addEventListener('click', act);
    return b;
  }

  private build(): void {
    const p = this.p;
    // ---- the cover page (its spacing is on the ribbon's Cover Page tab: coverSpacing)
    const cover = el('div', 'si-card si-front-cover');
    cover.append(el('h3', 'si-sub', 'Cover page'));
    const grid = el('div', 'si-front-grid');
    const auto = COVER_HEADINGS[str(this.s.journal_style)] ?? 'Supporting Information';
    grid.append(el('span', 'si-front-lab', 'Heading'), this.input(() => str(dict(this.s.cover).heading), auto, 'Cover heading', (v, typed) => void this.save(['cover'], () => {
      const c = { ...dict(this.s.cover) };
      if (v && v !== auto) c.heading = v; else delete c.heading;
      if (Object.keys(c).length) this.s.cover = c; else delete this.s.cover;
    }, typed)));
    grid.append(el('span', 'si-front-lab', 'Title'), this.input(() => str(this.s.title), 'The title of the paper', 'Title', (v, typed) => void this.save(['title'], () => { this.s.title = v; }, typed).then(() => this.host.titleChanged()), 'si-front-title'));
    cover.append(grid);
    // the space above the heading and after each part, in points (SI Assistant gets the nearest single spacing)
    const cols: HTMLElement[] = [];
    COVER_GAP_KEYS.forEach((g, i) => {
      const box = this.number(() => coverGaps(this.s)[g], COVER_GAP_LABELS[g], (v, typed) => void this.save(['cover'], () => { const all = coverGaps(this.s); all[g] = v; storeCoverGaps(this.s, all); }, typed));
      box.classList.add('rb-num');
      const lab = el('label', 'rb-field si-front-gap');
      lab.title = i === 0 ? 'Space above the cover heading, in points (to start it further down the page)' : `Space ${COVER_GAP_LABELS[g].toLowerCase()}, in points`;
      lab.append(el('span', 'si-front-gap-name', COVER_GAP_LABELS[g]), box, 'pt');
      if (i % 2 === 0) cols.push(el('div', 'rb-col'));
      cols[cols.length - 1]!.append(lab);
    });
    this.coverSpacing.append(...cols);

    // authors
    const authors = rows(this.s.authors);
    cover.append(el('div', 'si-front-head', 'Authors'));
    const aList = el('div', 'si-front-list');
    authors.forEach((a, i) => {
      const r = el('div', 'si-front-author');
      const name = this.input(() => this.cell('authors', i, 'name'), 'Name', `Author ${i + 1}`, (v, typed) => void this.rowEdit('authors', i, { name: v }, typed), 'si-front-name', { key: 'authors', i, name: 'name' });
      const affs = this.input(() => this.cell('authors', i, 'affiliations'), 'a, b', `Author ${i + 1}'s note marks`, (v, typed) => void this.rowEdit('authors', i, { affiliations: v.split(/[\s,;]+/).filter(Boolean) }, typed), 'si-front-marks', { key: 'authors', i, name: 'affiliations' });
      affs.title = 'The marks of the author’s notes (as in Author Notes below), printed after the name';
      const corr = el('input');
      corr.type = 'checkbox';
      corr.checked = !!a.corresponding;
      const corrLab = el('label', 'si-part');
      corrLab.title = 'Corresponding author: * after the name, the email printed on the cover';
      corrLab.append(corr, 'Corresponding');
      const email = this.input(() => this.cell('authors', i, 'email'), 'Email', `Author ${i + 1}'s email`, (v, typed) => void this.rowEdit('authors', i, { email: v }, typed), 'si-front-email', { key: 'authors', i, name: 'email' });
      email.hidden = !corr.checked;
      corr.addEventListener('change', () => {
        email.hidden = !corr.checked;
        void this.rowEdit('authors', i, { corresponding: corr.checked }).then(() => { corr.checked = !!this.rowOf('authors', i)?.corresponding; email.hidden = !corr.checked; });
      });
      const up = this.mini('▲', 'Move up', () => this.listEdit('authors', i, movedUp), i === 0);
      const rm = this.mini('✕', 'Remove this author', () => this.listEdit('authors', i, (l, at) => l.filter((_, k) => k !== at)));
      r.append(name, affs, corrLab, email, el('span', 'si-fill'), up, rm);
      aList.append(r);
    });
    cover.append(aList, this.addButton('Add Author', () => this.add('author')));

    // author notes: affiliations, "these authors contributed equally", a present address… (kept as SI Assistant's affiliations)
    const affs = rows(this.s.affiliations);
    cover.append(el('div', 'si-front-head', 'Author Notes'));
    const fList = el('div', 'si-front-list');
    affs.forEach((_, i) => {
      const r = el('div', 'si-front-aff');
      const mark = this.input(() => this.cell('affiliations', i, 'marker'), 'a', `Author note ${i + 1}'s mark`, (v, typed) => void this.rowEdit('affiliations', i, { marker: v }, typed), 'si-front-mark', { key: 'affiliations', i, name: 'marker' });
      const text = this.input(() => this.cell('affiliations', i, 'text'), 'An affiliation, or a note such as “These authors contributed equally.”', `Author note ${i + 1}`, (v, typed) => void this.rowEdit('affiliations', i, { text: v }, typed), 'si-front-afftext', { key: 'affiliations', i, name: 'text' });
      const up = this.mini('▲', 'Move up', () => this.listEdit('affiliations', i, movedUp), i === 0);
      const rm = this.mini('✕', 'Remove this note', () => this.listEdit('affiliations', i, (l, at) => l.filter((_, k) => k !== at)));
      r.append(mark, text, up, rm);
      fList.append(r);
    });
    cover.append(fList, this.addButton('Add Author Note', () => this.add('affiliation')));

    // the cover's extra text
    const extraHead = el('div', 'si-front-head', 'Extra text');
    addInfo(extraHead, 'Printed under the emails on the cover page (a note, a list of contents…).');
    cover.append(extraHead);
    const extra = new SiRichBox('', { label: this.host.label, mentionable: this.host.mentionable, refused: (m) => this.host.flash(m), changed: (v, was) => this.saveText('cover', extra, v, was) }, true, 'Anything else for the cover page (optional)');
    this.boxes.push(extra);
    extra.el.dataset.src = frontSrc('cover');
    extra.load(p.readFrontText('cover'));
    cover.append(extra.el);
    this.el.append(cover);

    // ---- the table of contents
    const toc = el('div', 'si-card');
    const th = el('h3', 'si-sub', 'Table of contents');
    th.dataset.siToc = '';
    toc.append(th);
    const tg = el('div', 'si-front-grid');
    const tocSet = dict(this.s.toc);
    const setToc = (k: string, v: unknown, typed: BoxText): void => void this.save(['toc'], () => { this.s.toc = { ...dict(this.s.toc), [k]: v }; }, typed);
    tg.append(el('span', 'si-front-lab', 'Title'), this.input(() => { const t = dict(this.s.toc).title; return typeof t === 'string' ? t : 'Table of Contents'; }, 'No title', 'Contents title', (v, typed) => setToc('title', v, typed)));
    // a switch for each kind of heading, as a tree: a child kind is listed only when its parent is (SI Assistant gets the nearest of its depths)
    const lists = el('div', 'si-front-lists');
    const on = tocLists(this.s);
    const ticks = new Map<keyof TocLists, HTMLInputElement>();
    const blockName = textBlockName(this.s);
    const tick = (k: keyof TocLists, cls: string): HTMLLabelElement => {
      const c = el('input');
      c.type = 'checkbox';
      c.checked = on[k];
      c.addEventListener('change', () => {
        paint();
        void this.save(['toc'], () => { const l = tocLists(this.s); l[k] = c.checked; storeTocLists(this.s, l); }).then(() => { c.checked = tocLists(this.s)[k]; paint(); });
      });
      ticks.set(k, c);
      const lab = el('label', `si-part ${cls}`);
      lab.append(c, k === 'general' ? blockName : TOC_LIST_LABELS[k]);
      if (k === 'general') lab.dataset.siTocBlock = '';
      // (two kinds read "Headings in text": the screen reader hears whose)
      if (k === 'headings') c.setAttribute('aria-label', 'Headings in section text');
      if (k === 'generalHeadings') c.setAttribute('aria-label', 'Headings in the text block');
      return lab;
    };
    const paint = (): void => {
      for (const [parent, kids] of TOC_TREE) {
        const off = !ticks.get(parent)!.checked;
        for (const k of kids) {
          const c = ticks.get(k)!;
          c.disabled = off || this.p.readOnly;
          const lab = c.parentElement!;
          lab.classList.toggle('si-toc-off', off);
          lab.title = off ? `Listed only when ${ticks.get(parent)!.parentElement!.textContent} is listed` : '';
        }
      }
    };
    for (const [parent, kids] of TOC_TREE) {
      lists.append(tick(parent, 'si-toc-parent'));
      const sub = el('div', 'si-toc-kids');
      for (const k of kids) sub.append(tick(k, 'si-toc-kid'));
      lists.append(sub);
    }
    paint();
    const lLab = el('span', 'si-front-lab si-front-top', 'Lists');
    addInfo(lLab, 'Headings included in the table of contents. Indented items are listed only when their parent is checked: a subsection cannot appear without its parent section. Headings in text are headings typed inside a section or the text block.');
    tg.append(lLab, lists);
    const linkTick = el('input');
    linkTick.type = 'checkbox';
    linkTick.checked = tocSet.links !== false;
    linkTick.addEventListener('change', () => {
      void this.save(['toc'], () => { const t = { ...dict(this.s.toc) }; if (linkTick.checked) delete t.links; else t.links = false; this.s.toc = t; }).then(() => { linkTick.checked = dict(this.s.toc).links !== false; });
    });
    const linkLab = el('label', 'si-part');
    linkLab.append(linkTick, 'Link to sections');
    const lkLab = el('span', 'si-front-lab', 'Links');
    addInfo(lkLab, 'Each line of the table of contents links to its heading, in Chemweave (Ctrl+click), the PDF and the Word file. Turn it off for plain lines.');
    tg.append(lkLab, linkLab);
    toc.append(tg);
    this.el.append(toc);

    // ---- the text block (General Information by default: its heading names it)
    const gi = el('div', 'si-card');
    const gh = el('h3', 'si-sub', 'Text block');
    addInfo(gh, 'Printed after the table of contents, before the first section: materials, instruments and general methods, or anything else. Its heading names it; leave the heading empty to print the text without one. Mention compounds with @ and cite references as in other texts.');
    gi.append(gh);
    const gg = el('div', 'si-front-grid');
    const heading = (): string => { const h = dict(this.s.general_information).heading; return h === undefined ? 'General Information' : str(h); };
    gg.append(el('span', 'si-front-lab', 'Heading'), this.input(heading, 'No heading', 'Text block heading', (v, typed) => {
      // (the contents' switch for it is named by its heading)
      const lab = lists.querySelector<HTMLElement>('[data-si-toc-block]');
      const named = (x: string): void => { if (lab?.lastChild) lab.lastChild.textContent = x; paint(); };
      named(v || 'Text block');
      void this.save(['general_information'], () => {
        const g = { ...dict(this.s.general_information) };
        if (v === 'General Information') delete g.heading; else g.heading = v;
        if (Object.keys(g).length) this.s.general_information = g; else delete this.s.general_information;
      }, typed).then(() => {
        const saved = (): void => named(textBlockName(this.s));
        saved();
        // (a save still waiting can put this one back as well)
        void this.settled().then(saved);
      });
    }));
    gi.append(gg);
    const text = new SiRichBox('', { label: this.host.label, mentionable: this.host.mentionable, refused: (m) => this.host.flash(m), changed: (v, was) => this.saveText('general', text, v, was) }, true, 'Materials, instruments and general methods…');
    this.boxes.push(text);
    text.el.dataset.src = frontSrc('general');
    text.load(p.readFrontText('general'));
    gi.append(text.el);
    this.el.append(gi);
  }

  /** Insert ▸ Author or Author Note: a new row at the end, its first box ready to type in. */
  add(what: 'author' | 'affiliation'): void {
    this.flush();
    void this.save([what === 'author' ? 'authors' : 'affiliations'], () => this.addRow(what), null, true).then(() => {
      const sel = what === 'author' ? '.si-front-author:last-child .si-front-name' : '.si-front-aff:last-child .si-front-afftext';
      document.querySelector<HTMLInputElement>(`#si-pane ${sel}`)?.focus();
    });
  }

  private addRow(what: 'author' | 'affiliation'): void {
    if (what === 'author') {
      const list = rows(this.s.authors);
      const firstAff = str(rows(this.s.affiliations)[0]?.marker);
      list.push({ name: '', affiliations: firstAff ? [firstAff] : [], corresponding: false, email: '' });
      this.s.authors = list;
      this.seen('authors');
    } else {
      const list = rows(this.s.affiliations);
      const used = new Set(list.map((a) => str(a.marker)));
      const marker = [...'abcdefghijklmnopqrstuvwxyz'].find((m) => !used.has(m)) ?? '';
      list.push({ marker, text: '' });
      this.s.affiliations = list;
      this.seen('affiliations');
    }
  }
}
