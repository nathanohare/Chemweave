// Your library in the References window: a group of its own, first, that is kept between
// sessions and shared by every file. Its own controls choose a collection or tag to show, put
// the references picked in collections and give them tags, attach a PDF to one and open it,
// bring your Zotero library in, and choose where the library is kept.

import { preferredStyle, setPreferredStyle } from '../document/cite-styles';
import { duplicateFinder, type Reference } from '../document/references';
import {
  applyRefList, restoreRefs, collectionAndInside, collectionsOf, newId, formatTags, parseTags, tagsOf, type LibraryData, type LibReference,
} from '../library/library';
import type { Library } from '../library/library-store';
import { DamagedZoteroLinkError, applyZotero, fetchZotero, zoteroLibrary, type WebGet, type ZoteroLink, type ZoteroSync } from '../library/online';
import type { HolderPanelContext, RefHolder } from './references-dialog';
import { ask } from './ask';
import { notSavedYet } from './message-wait';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};

const button = (label: string, title: string, on: () => void): HTMLButtonElement => {
  const b = el('button', { type: 'button', textContent: label, title });
  b.addEventListener('click', on);
  return b;
};

/** What the library's group needs from the app. */
export interface LibraryRefsHost {
  /** The other groups (open files), to count where each reference is used. */
  files(): RefHolder[];
  /** Choose a PDF; null when cancelled. */
  pickPdf(): Promise<{ name: string; bytes: Uint8Array } | null>;
  /** Open an attachment in its own program (a PDF reader), given its bytes and where it is on disk. */
  openFile(name: string, bytes: Uint8Array, path: string | null): Promise<void>;
  /** Read a web address's text (Zotero). */
  get: WebGet;
  /** This computer's link to Zotero (kept on this computer only). */
  zotero: { read(): Promise<ZoteroLink | null>; write(link: ZoteroLink | null): Promise<void> };
  /** The person's own citation style was changed here (settings.json keeps it). */
  styleChanged(): void;
  /** Library Location… (the window that moves it). */
  location(): Promise<void>;
  flash(msg: string, ms?: number): void;
}

/** Collection picked to show: '' every reference, '-' those in no collection, else a collection's id. */
type Show = { collection: string; tag: string };

export const LIBRARY_KEY = 'library';

/** The Collections window's Parent choice that leaves a collection where it is. */
const KEEP = '=keep';

/** The library as a group of the References window. */
export function libraryHolder(lib: Library, host: LibraryRefsHost): RefHolder {
  const show: Show = { collection: '', tag: '' };
  const now = () => lib.now;
  // looked up by id and by collection once for each version of the library (it is replaced, never
  // changed in place), so a window of thousands of references does not search the whole list for each row
  let cachedFor: LibraryData | null = null;
  let byId = new Map<string, LibReference>();
  let insideFor = '';
  let inside = new Set<string>();
  const refById = (id: string) => {
    const data = now();
    if (cachedFor !== data) { cachedFor = data; byId = new Map(data.references.map((r) => [r.id, r])); insideFor = ''; }
    return byId.get(id);
  };
  const shows = (r: Reference): boolean => {
    const x = refById(r.id);
    if (!x) return true;
    if (show.tag && !x.tags?.includes(show.tag)) return false;
    if (show.collection === '-') return !x.collections?.length;
    if (show.collection) {
      if (insideFor !== show.collection) { insideFor = show.collection; inside = collectionAndInside(now(), show.collection); }
      return !!x.collections?.some((c) => inside.has(c));
    }
    return true;
  };
  return {
    key: LIBRARY_KEY, name: 'My Library', kind: 'Library',
    note: () => 'References you add, kept between sessions and shared by every file. Copy them into a document or presentation to cite them there.',
    refs: () => now().references,
    setRefs: (_label, refs) => lib.change((l) => applyRefList(l, refs)),
    // the library has no Undo of its own: the References window's Undo Delete puts them back whole
    keepForUndo: (ids) => {
      const want = new Set(ids);
      const gone = now().references.flatMap((ref, at) => (want.has(ref.id) ? [{ ref, at }] : []));
      return () => {
        let any = false;
        lib.change((l) => { const r = restoreRefs(l, gone); any = r !== l; return r; });
        return any;
      };
    },
    citeStyle: () => preferredStyle().style,
    citeOptions: () => preferredStyle().options,
    setStyle: (style, options) => { setPreferredStyle(style, options); host.styleChanged(); },
    uses: () => {
      const out = new Map<string, number>();
      // each open file's references are indexed once, so a library of thousands is not compared with them one by one
      const has = host.files().map((f) => duplicateFinder(f.refs()));
      for (const r of now().references) {
        const n = has.filter((f) => f(r)).length;
        if (n) out.set(r.id, n);
      }
      return out;
    },
    useText: (n) => (n ? `in ${n} open file${n === 1 ? '' : 's'}` : ''),
    deleteNote: () => 'The open files that have copies keep them.',
    shows,
    mark: (r) => {
      const x = refById(r.id);
      return (x?.pdf ? ' 📎' : '') + (x?.tags?.length ? `  #${x.tags.join(' #')}` : '');
    },
    panel: (ctx) => libraryPanel(lib, host, show, ctx),
  };
}

/** The library group's own controls. */
function libraryPanel(lib: Library, host: LibraryRefsHost, show: Show, ctx: HolderPanelContext): { el: HTMLElement; update(): void } {
  const colSel = el('select', { title: 'Show the references in one collection (and those inside it)' });
  colSel.setAttribute('aria-label', 'Collection');
  colSel.addEventListener('change', () => { show.collection = colSel.value; ctx.refresh(); });
  const tagSel = el('select', { title: 'Show the references with one tag' });
  tagSel.setAttribute('aria-label', 'Tag');
  tagSel.addEventListener('change', () => { show.tag = tagSel.value; ctx.refresh(); });
  const problem = el('p', { className: 'refs-warning', role: 'status' });
  const picked = (): LibReference[] => {
    const some = ctx.picked();
    if (!some.length) return [];
    const byId = new Map(lib.now.references.map((x) => [x.id, x]));
    return some.map((r) => byId.get(r.id)).filter((x): x is LibReference => !!x);
  };
  const pdfOpen = button('Open PDF', 'Open the PDF of the reference selected', () => void openPdf());
  const pdfAttach = button('Attach PDF…', 'Keep a PDF with the reference selected (in your library\'s folder)', () => void attachPdf());
  const tagButton = button('Tags and Collections…', 'Give the references selected tags, and put them in collections', () => void tagAndFile());

  const update = () => {
    const data = lib.now;
    const cols = collectionsOf(data, 'references');
    if (show.collection && show.collection !== '-' && !cols.some((c) => c.id === show.collection)) show.collection = '';
    colSel.replaceChildren(new Option('All references', ''), new Option('In no collection', '-'), ...cols.map((c) => new Option(c.path, c.id)));
    colSel.value = show.collection;
    const tags = tagsOf(data.references);
    if (show.tag && !tags.some(([t]) => t === show.tag)) show.tag = '';
    tagSel.replaceChildren(new Option('Any tag', ''), ...tags.map(([t, n]) => new Option(`${t} (${n})`, t)));
    tagSel.value = show.tag;
    tagSel.disabled = !tags.length;
    const p = picked();
    pdfOpen.disabled = !(p.length === 1 && p[0].pdf);
    pdfAttach.disabled = p.length !== 1;
    tagButton.disabled = !p.length;
    tagButton.title = p.length ? 'Give the selected references tags and collections' : 'Select references to tag or add to collections.';
    pdfAttach.title = p.length === 1 ? 'Keep a PDF with the selected reference' : 'Select one reference to attach a PDF.';
    pdfOpen.title = p.length !== 1 ? 'Select one reference to open its PDF.'
      : !p[0].pdf ? 'The selected reference has no PDF.' : 'Open the selected reference’s PDF.';
    problem.textContent = lib.problem;
    problem.hidden = !lib.problem;
  };

  const tagAndFile = async () => {
    const p = picked();
    if (!p.length) { ctx.flash('Click the references in your library to tag or put in a collection first.'); return; }
    const data = lib.now;
    const cols = collectionsOf(data, 'references');
    const common = (f: (r: LibReference) => string[] | undefined) => p.map((r) => f(r) ?? []).reduce((a, b) => a.filter((x) => b.includes(x)));
    // a collection only some of them are in shows unchecked; it is changed only if its box is changed
    const startedIn = new Map(cols.map((c) => [c.id, p.every((r) => r.collections?.includes(c.id))]));
    const before = common((r) => r.tags);
    const original = formatTags(before);
    const fields = [
      { name: 'tags', label: 'Tags', value: original, placeholder: 'e.g. C–H activation, review', help: 'Separate tags with commas. Put a tag containing a comma in double quotes. Tags on only some references are kept.' },
      ...cols.map((c) => ({ name: `col:${c.id}`, label: c.path, type: 'checkbox' as const, value: String(startedIn.get(c.id)) })),
      { name: 'newcol', label: 'New collection', value: '', placeholder: 'a name, to make one and put them in it' },
    ];
    const got = await ask(p.length === 1 ? 'Tags and Collections' : `Tags and Collections (${p.length} references)`, fields, { ok: 'Apply', note: cols.length ? 'Check the collections they belong in.' : 'Collections group references (Zotero\'s collections come in as collections too).' });
    if (!got) return;
    const typed = got.tags === original ? before : parseTags(got.tags);
    const t = Date.now();
    // (the new collection's id is made once: a change run again gives it the same one)
    let newColId: string | undefined;
    lib.change((l) => {
      let collections = l.collections;
      let made: string | null = null;
      if (got.newcol?.trim()) {
        made = newColId ??= newId('k', l.collections.map((c) => c.id));
        collections = [...collections, { id: made, name: got.newcol.trim(), kind: 'references', modified: t, ...(show.collection && show.collection !== '-' ? { parent: show.collection } : {}) }];
      }
      const ids = new Set(p.map((r) => r.id));
      const references = l.references.map((r) => {
        if (!ids.has(r.id)) return r;
        const tags = [...(r.tags ?? []).filter((x) => !before.includes(x)), ...typed];
        const inCols = new Set(r.collections ?? []);
        for (const c of cols) {
          const ticked = got[`col:${c.id}`] === 'true';
          if (ticked === startedIn.get(c.id)) continue; // not touched: each keeps the collections it had
          if (ticked) inCols.add(c.id); else inCols.delete(c.id);
        }
        if (made) inCols.add(made);
        const next: LibReference = { ...r, modified: t };
        if (tags.length) next.tags = [...new Set(tags)]; else delete next.tags;
        if (inCols.size) next.collections = [...inCols]; else delete next.collections;
        return next;
      });
      return { ...l, references, collections };
    });
    ctx.refresh();
  };

  const manageCollections = async () => {
    const cols = collectionsOf(lib.now, 'references');
    const got = await ask('Collections', [
      { name: 'pick', label: 'Collection', value: show.collection && show.collection !== '-' ? show.collection : '', options: [{ value: '', label: '(a new one)' }, ...cols.map((c) => ({ value: c.id, label: c.path }))] },
      { name: 'name', label: 'Name', value: '', placeholder: 'the new name (blank: unchanged)' },
      { name: 'parent', label: 'Parent collection', value: KEEP, options: [{ value: KEEP, label: '(keep where it is)' }, { value: '', label: '(no collection: at the top)' }, ...cols.map((c) => ({ value: c.id, label: c.path }))] },
      { name: 'delete', label: 'Delete this collection (its references stay in the library)', type: 'checkbox', value: 'false' },
    ], { ok: 'Apply', note: 'Make a collection, rename one, move it inside another, or delete it.' });
    if (!got) return;
    const t = Date.now();
    // (made once, as above)
    let madeId: string | undefined, inside = false;
    lib.change((l) => {
      const id = got.pick;
      if (!id) {
        if (!got.name.trim()) return l;
        return { ...l, collections: [...l.collections, { id: madeId ??= newId('k', l.collections.map((c) => c.id)), name: got.name.trim(), kind: 'references', modified: t, ...(got.parent && got.parent !== KEEP ? { parent: got.parent } : {}) }] };
      }
      if (got.delete === 'true') {
        const gone = collectionAndInside(l, id);
        return {
          ...l,
          collections: l.collections.filter((c) => !gone.has(c.id)),
          references: l.references.map((r) => (r.collections?.some((c) => gone.has(c)) ? { ...r, collections: r.collections.filter((c) => !gone.has(c)), modified: t } : r)),
          deleted: { ...l.deleted, ...Object.fromEntries([...gone].map((g) => [g, t])) },
        };
      }
      // (never inside itself or one of its own: such a choice leaves it where it is, and is said below)
      const parent = got.parent && got.parent !== KEEP ? got.parent : undefined;
      const keep = got.parent === KEEP || (!!parent && collectionAndInside(l, id).has(parent));
      inside = keep && !!parent;
      return {
        ...l, collections: l.collections.map((c) => {
          if (c.id !== id) return c;
          const next = { ...c, name: got.name.trim() || c.name, modified: t };
          // a rename leaves the collection where it is; only a parent picked moves it (or the top)
          if (!keep) { if (parent) next.parent = parent; else delete next.parent; }
          return next;
        }),
      };
    });
    ctx.refresh();
    if (inside) ctx.flash('A collection can’t go inside itself or one inside it, so it stays where it is.');
  };

  const attachPdf = async () => {
    const [r] = picked();
    if (!r) { ctx.flash('Click a reference in your library first.'); return; }
    const f = await host.pickPdf();
    if (!f) return;
    if (lib.moving) ctx.flash('Your library is being moved. The PDF is attached when that is done.', 30000);
    let kept = false;
    try {
      kept = await lib.attachPdf(r.id, f.bytes);
    } catch (e) {
      ctx.flash(`Could not keep the PDF: ${e instanceof Error ? e.message : String(e)}`, 8000);
      return;
    }
    ctx.refresh();
    if (!kept) { ctx.flash('The reference isn’t in your library any more, so the PDF was not attached.', 8000); return; }
    const unsaved = notSavedYet(lib.unsavedWhy);
    ctx.flash(`Kept ${f.name} with the reference. Open PDF opens it.${unsaved}`, unsaved ? 9000 : undefined);
  };

  const openPdf = async () => {
    const [r] = picked();
    if (!r?.pdf) { ctx.flash('The selected reference has no PDF. Use Attach PDF… to add one.'); return; }
    const bytes = await lib.place.readFile(r.pdf);
    if (!bytes) { ctx.flash('The PDF isn\'t in your library\'s folder any more (moved or deleted?). Attach PDF… keeps it again.', 8000); return; }
    await host.openFile(r.pdf, bytes, await lib.place.filePath(r.pdf));
  };

  const zotero = async () => {
    // (a link that is there but can't be read is never taken for none: said, and nothing is changed; one that is damaged can be made again or disconnected, and so can one that can't be read)
    let had: ZoteroLink | null = null, unread = false;
    try { had = await host.zotero.read(); } catch (e) {
      unread = true;
      if (!(e instanceof DamagedZoteroLinkError)) {
        // (one that can never be read, a file with no permission say, can still be replaced: the person decides)
        const why = (e instanceof Error ? e.message : String(e)).replace(/\.$/, '');
        if (!await ask('Sync with Zotero', [], { ok: 'Enter Again', note: `The Zotero connection kept on this computer could not be read (${why}). Choose Cancel and try again in a moment. If this keeps happening, choose Enter Again to type your library and API key again in its place.` })) return;
      } else ctx.flash('The Zotero connection kept on this computer is damaged, so enter your library and API key again.', 12000);
    }
    const got = await ask('Sync with Zotero', [
      { name: 'library', label: 'Library', value: had?.library.replace(/^users\//, '') ?? '', placeholder: 'your user ID, or groups/12345', help: 'Your user ID is on zotero.org/settings/keys ("Your userID for use in API calls").' },
      { name: 'key', label: 'API key', value: had?.key ?? '', type: 'password', help: 'Make one at zotero.org/settings/keys, with "Allow library access" (read-only is enough). It is kept on this computer only.' },
      ...(had ? [{ name: 'again', label: 'Full sync (not only changes)', type: 'checkbox' as const, value: 'false' }] : []),
      ...(had || unread ? [{ name: 'forget', label: 'Disconnect Zotero', type: 'checkbox' as const, value: 'false' }] : []),
    ], { ok: 'Sync', note: 'Brings your Zotero references, their tags and collections into your library. Zotero itself is not changed. Each sync brings in only what is new or changed since the last.' });
    if (!got) return;
    if (got.forget === 'true') {
      try { await host.zotero.write(null); } catch (e) { ctx.flash(`Zotero could not be disconnected: ${(e instanceof Error ? e.message : String(e)).replace(/\.$/, '')}.`, 12000); return; }
      ctx.flash('This computer no longer reads your Zotero library. The references brought in stay.');
      return;
    }
    const library = zoteroLibrary(got.library);
    if (!library || !got.key.trim()) { ctx.flash('Type your Zotero user ID (a number) and an API key.', 6000); return; }
    const link: ZoteroLink = { library, key: got.key.trim(), version: had && had.library === library && got.again !== 'true' ? had.version : 0 };
    ctx.flash('Reading your Zotero library…', 30000);
    try {
      await lib.load();
      const changes = await fetchZotero(link, host.get);
      // brought into the library as it is now: edits made while Zotero was being read stay
      let r!: ZoteroSync;
      // (the library synced last owns the collections saved before libraries were recorded: none known, none is taken for this one's)
      const lastLibrary = had ? had.library : null;
      lib.change((now) => { r = applyZotero(now, changes, link, Date.now(), lastLibrary); return r.lib; });
      // the library is saved before Zotero's version is moved on: should saving fail (or the app stop
      // first), the next sync brings the same changes again rather than skipping them
      await lib.saveNow();
      const saved = !lib.problem;
      // (nor is another Zotero library recorded as the one synced last: collections from the one before would then
      // be taken for its own, should the app stop before the library is saved)
      if (saved || !had || had.library === library) await host.zotero.write({ ...link, version: saved ? r.version : link.version });
      ctx.refresh();
      if (!saved) {
        // (with another library linked before, that one stays the one Sync with Zotero shows: this one is typed again)
        const again = had && had.library !== library ? `Sync with Zotero still has your previous library: type ${library.replace(/^users\//, '')} and its API key there again to bring them again.` : 'The next sync brings them again.';
        ctx.flash(`${lib.problem.replace(/\.?$/, '.')} The references from Zotero are here for now. ${again}`, 12000);
        return;
      }
      ctx.flash(r.added || r.updated ? `From Zotero: ${r.added} new reference${r.added === 1 ? '' : 's'}, ${r.updated} brought up to date.` : 'Nothing new in Zotero since the last sync.', 6000);
    } catch (e) {
      ctx.flash(e instanceof Error ? e.message : String(e), 9000);
    }
  };

  const panel = el('div', { className: 'refs-library' },
    el('div', { className: 'refs-filter' }, el('span', { textContent: 'Show' }), colSel, tagSel),
    el('div', { className: 'refs-library-tools' },
      tagButton, pdfAttach, pdfOpen,
      el('details', { className: 'compact-actions' }, el('summary', { textContent: 'Library Options' }),
        button('Collections…', 'Make, rename, nest or delete collections', () => void manageCollections()),
        button('Sync with Zotero…', 'Bring your Zotero library\'s references, tags and collections in (Zotero\'s web API)', () => void zotero()),
        button('Library Location…', 'Where your library is kept: on this computer, or in a folder such as OneDrive to use it on other computers or share it', () => void host.location()))),
    problem);
  update();
  return { el: panel, update };
}
