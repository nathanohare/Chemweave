// An SI project: the folder Chem SI Assistant kept a Supporting Information in, read and
// written here the same way, so folders people already have keep opening.
//
// SI Assistant is archived. Notes in src/si and src/ui/si-* that say what SI Assistant keeps,
// reads, writes or does describe where the file format came from, not a rule to stay compatible
// with that program.
//
//   My SI/
//   ├── project.json        title, authors, settings, the section tree
//   ├── references.json     the bibliography
//   ├── .lock               who has the project open
//   ├── front/              cover text, General Information, their pictures and tables
//   ├── sections/<id>_<slug>/section.json (+ content.txt, procedures/, tables/, images/)
//   │       └── compounds/<id>_<slug>/compound.json, structure.mol, <field>.txt, spectra/, files/
//   ├── trash/              deleted items, restorable (Project ▸ Trash)
//   ├── snapshots/, build/
//
// Every file keeps what this program doesn't know about: each JSON file is kept whole in
// memory and only the values changed here are changed in it, then written back in the same
// layout the folder already uses (pyjson.ts). Nothing here is user interface, so it is tested
// directly (tests/si-project.test.ts).
import { textBlockName } from './front-layout';
import { cloneJson, copyFloats, dumpPyJson, markFloat, parsePyJson } from './pyjson';
import { UNDO_HOLDING, isAppFile } from './folder';
import { newFilename, newId, safeFilename, slugify } from './ids';
import { parseMarkup } from './markup';
import { squareUp, tableFile } from './tables';
import { CAPTION_KEY, captionFromLine, isCaptionTableId, liftCaptions, storedCaption } from './object-captions';
import { PREVIEW_FORMAT_FILE, parsePreviewFormats, previewFormatVersion, previewFormatsJson } from './preview-format';
import { DEFAULT_NMR_NUCLEI, DEFAULT_SECTION_FIELDS, emptyValue, fieldDef, isFilled, partText } from './fields';
import { checkIds } from './compound-ids';
import { NEW_PROJECT_PER_PAGE, defaultsJson, sectionDefaults } from './spectra';
import { newProjectStyleLooks, SI_STYLES_FILE, styleLooksJson } from './si-styles';
import { EDIT_KEY, isPlain, pictureEditOf } from './picture-edit';
import { compoundAnchor, emptyFlagFile, FLAGS_FILE, flagFileJson, flagRecord, newFlagId, noteAnchor, parseAnchor, parseFlagFile, sectionAnchor, threadOf } from './flag-threads';
/** The Spectra section's name (SI Assistant's spectra.DEFAULT_NAME). */
const SPECTRA_NAME = 'Spectra';
/** The vector copies a text's figure may keep beside its picture, of the same name (the drawing it was pasted as). */
const TEXT_FIGURE_VECTORS = ['cdxml', 'emf', 'pdf', 'cdx'];
/** The project.json format this reads and writes. A newer one opens read-only (it may hold what this would lose). */
export const FORMAT_VERSION = 1;
export const PROJECT_FILE = 'project.json';
export const REFERENCES_FILE = 'references.json';
export const SECTIONS_DIR = 'sections';
export const TRASH_DIR = 'trash';
export const SECTION_FILE = 'section.json';
export const COMPOUNDS_DIR = 'compounds';
export const COMPOUND_FILE = 'compound.json';
export const SCHEME_FILE = 'scheme.json';
export const STRUCTURE_FILE = 'structure.mol';
/** A compound's stored files and folders (Store additional files and folders: never printed). */
export const PRIVATE_DIR = 'private';
export const NOTES_FILE = 'notes.txt';
export const TEXT_CONTENT_FILE = 'content.txt';
/** A new general procedure's compound sentence (SI Assistant's). */
export const DEFAULT_GP_SENTENCE = 'Prepared according to {GP} from {starting material} ({scale}).';
export const GP_DIR = 'procedures';
export const LOCK_FILE = '.lock';
export const MAX_SECTION_DEPTH = 3;
const SECTION_SLUG = 20;
const ITEM_SLUG = 14;
/** Section kinds: shown names ("text" sections are Custom, "file" ones Attachment). */
export const TYPE_LABELS = { text: 'Custom', file: 'Attachment', data: 'Data', xray: 'X-ray structure', spectra: 'Spectra' };
export class SiProjectError extends Error {
}
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
/** Whether a line of a Custom section's text places figure or table `id`, read as the text prints it (its id trimmed, after an !align{…}). */
const placesObject = (line, kind, id) => parseMarkup(line)[0][kind] === id;
/** The settings a new project starts with (and that a project missing one of them gets). */
export function defaultSettings(title) {
    const s = {
        title,
        // each author: {name, affiliations: ["a"], corresponding, email}; each affiliation: {marker, text}
        authors: [],
        affiliations: [],
        journal_style: 'ACS',
        hrms_tolerance_ppm: 5.0,
        auto_nmr_31P: false,
        auto_nmr_11B: false,
        compile_structures: 'pictures',
        format_text: true,
        paste_dpi: 1200,
    };
    markFloat(s, 'hrms_tolerance_ppm');
    return s;
}
/** A compound's fields, values and flags (made when missing). */
export const fieldsOf = (c) => {
    if (!Array.isArray(c.data.fields))
        c.data.fields = [];
    return c.data.fields;
};
export const valuesOf = (c) => {
    if (!isObj(c.data.values))
        c.data.values = {};
    return c.data.values;
};
export const flagsOf = (c) => {
    if (!isObj(c.data.flags))
        c.data.flags = {};
    return c.data.flags;
};
export const fieldKeys = (c) => fieldsOf(c).map((e) => e.key);
/**
 * The fields taken off this compound's page on purpose (Chemweave's key `removed_fields` in
 * compound.json, each kept whole so a custom field comes back as it was): Apply Default Fields
 * leaves them off, and adding one back takes it off this list.
 */
export const removedFieldsOf = (c) => {
    const own = c.data.removed_fields;
    if (!Array.isArray(own))
        return [];
    // (each field once, and never Notes or the Structure, which stay on every page)
    const seen = new Set(['notes', 'structure']);
    return own.filter((e) => isObj(e) && typeof e.key === 'string' && !!e.key && !seen.has(e.key) && !!seen.add(e.key));
};
/** The compound's name ("" when it has none). */
export const compoundName = (c) => {
    const n = valuesOf(c).name;
    return isObj(n) ? partText(n.text).trim() : '';
};
/** The fields taken off the page on purpose that aren't on it now (their values and flags are set aside). */
export const offPage = (c) => new Set(removedFieldsOf(c).map((e) => e.key).filter((k) => !fieldKeys(c).includes(k)));
/** The keys of a compound's own flags on fields its page shows (not those set aside with a removed field). */
export const pageFlagKeys = (c) => { const off = offPage(c); return Object.keys(flagsOf(c)).filter((k) => !off.has(k)); };
/** The name the SI prints: none while the Name field is taken off the page on purpose (the name itself is kept). */
export const printedName = (c) => (!fieldKeys(c).includes('name') && removedFieldsOf(c).some((e) => e.key === 'name') ? '' : compoundName(c));
export const idOverride = (c) => str(c.data.id_override).trim() || (typeof c.data.id_override === 'number' ? String(c.data.id_override) : '');
/** A section's ID table, as text. */
export const idTableOf = (s) => {
    if (!Array.isArray(s.data.id_table))
        s.data.id_table = [];
    return s.data.id_table.map((v) => (v === null || v === undefined ? '' : String(v)));
};
export const defaultFieldsOf = (s) => {
    if (!Array.isArray(s.data.default_fields))
        s.data.default_fields = cloneJson(DEFAULT_SECTION_FIELDS);
    return s.data.default_fields;
};
/**
 * The fields new Data sections start with (Chemweave's project setting `default_fields`; the
 * built-in list when the project has no list of its own).
 */
export const projectDefaultFieldsOf = (settings) => {
    const own = settings.default_fields;
    // (a list of its own, even an empty one, is kept: only a project without one gets the built-in list)
    if (!Array.isArray(own))
        return cloneJson(DEFAULT_SECTION_FIELDS);
    return cloneJson(own.filter((e) => isObj(e) && typeof e.key === 'string' && !!e.key));
};
/**
 * Custom fields taken off a list of default fields, kept so they can be ticked again (Chemweave's
 * key `spare_fields`, on a Data section or in the project's settings).
 */
export const spareFieldsOf = (holder) => {
    const own = holder.spare_fields;
    return Array.isArray(own) ? cloneJson(own.filter((e) => isObj(e) && typeof e.key === 'string' && !!e.key && isObj(e.custom))) : [];
};
const storeSpare = (holder, spare) => {
    if (!spare)
        return;
    if (spare.length)
        holder.spare_fields = cloneJson(spare);
    else
        delete holder.spare_fields;
};
/** An X-ray structure printed right under the compound it shows (SiProject.anchored), so not one of the tree's sections. */
export const isAnchored = (s) => s.type === 'xray' && !!s.data.anchored && !!str(s.data.compound);
/** Every compound of a Data section in order (those of its scheme pages too): IDs follow this order. */
export const compoundsOf = (s) => s.items.flatMap((i) => (i.kind === 'scheme' ? i.children : [i]));
const join = (...parts) => parts.filter(Boolean).join('/');
const parentOf = (rel) => rel.slice(0, Math.max(0, rel.lastIndexOf('/')));
const nameOf = (rel) => rel.slice(rel.lastIndexOf('/') + 1);
/** Whether a record's file names a file in its folder: not empty, not the folder itself or one above it (a hand-edited or damaged record). */
export const isFileName = (rel) => !!rel.trim() && !rel.split(/[\\/]/).some((x) => /^[\s.]*$/.test(x));
/** A name without the spaces and dots at its end, which Windows leaves off ("section.json." is section.json there). */
export const bareName = (x) => { let n = x.length; while (n && /[\s.]/.test(x[n - 1]))
    n--; return x.slice(0, n); };
/** Whether a record's file names one added to its section (a figure's picture, an X-ray structure's CIF): not the section's own files (section.json, content.txt) or folders (its tables, compounds and general procedures). */
export const isSectionAttachment = (rel) => {
    // (a doubled slash is one, as the folder reads it)
    const one = rel.replace(/[\\/]+/g, '/');
    const at = one.trim().toLowerCase().split('/').map(bareName);
    return isFileName(one) && ![SECTION_FILE, TEXT_CONTENT_FILE, 'tables', COMPOUNDS_DIR, GP_DIR].includes(at[0]);
};
export class SiProject {
    folder;
    settings = {};
    /** The top level of the section tree. */
    top = [];
    /**
     * Note which pages of a PDF could not be drawn (`failed`, numbered from 1, minus the
     * number for a page drawn without a picture on it that could not be read;
     * 'all' when the PDF could not be read at all) when its first `drawn` pages were drawn. A
     * `partial` drawing (the Live Preview, which draws only the first page) leaves what an earlier,
     * fuller drawing found about the pages after those; a full one says it all.
     */
    noteUndrawnPages(compoundId, field, file, failed, drawn, partial = false) {
        // (compoundId: whose PDF it is, as undrawnPages keys it)
        const key = `${field}\n${file}`;
        const mine = this.undrawnPages.get(compoundId);
        const was = mine?.get(key);
        // (an empty list: the whole file can't be drawn)
        const now = failed === 'all' ? [] : [...new Set([...failed, ...(partial && was ? was.filter((n) => Math.abs(n) > drawn) : [])])].sort((a, b) => Math.abs(a) - Math.abs(b));
        const keep = failed === 'all' || now.length > 0;
        if (keep ? was !== undefined && now.join() === was.join() : was === undefined)
            return;
        if (keep) {
            if (mine)
                mine.set(key, now);
            else
                this.undrawnPages.set(compoundId, new Map([[key, now]]));
        }
        else {
            mine.delete(key);
            if (!mine.size)
                this.undrawnPages.delete(compoundId);
        }
        this.onUndrawnPages?.(compoundId);
    }
    /**
     * Forget what was found about drawing a compound's (or section's) PDFs: one file of a field (taken
     * off), or every file not in `keep` (field "\n" file; a full compile drew all of them again).
     */
    forgetUndrawnPages(compoundId, which) {
        const mine = this.undrawnPages.get(compoundId);
        if (!mine)
            return;
        let changed = false;
        for (const key of [...mine.keys()]) {
            const drop = 'keep' in which ? !which.keep.has(key) : key === `${which.field}\n${which.file}`;
            if (drop) {
                mine.delete(key);
                changed = true;
            }
        }
        if (!mine.size)
            this.undrawnPages.delete(compoundId);
        if (changed)
            this.onUndrawnPages?.(compoundId);
    }
    /** X-ray structures shown under a compound (not in the tree): compound id → them. */
    anchored = new Map();
    references = [];
    /** Problems found reading the project, said once when it opens. */
    warnings = [];
    /** What a change left undone that did not stop it (a file that would not go to the Trash), to say once: the SI page takes them after each change. */
    leftUndone = [];
    /** Warnings attached when the project was opened (such as files renamed on unpack) that stay across reload(). */
    stickyWarnings = [];
    /** Record a warning that stays across reload() (such as files renamed when a project file was unpacked). */
    addOpenWarning(warning) {
        if (!this.stickyWarnings.includes(warning))
            this.stickyWarnings.push(warning);
        if (!this.warnings.includes(warning))
            this.warnings.push(warning);
    }
    /** Chemweave's additions to the flags (flag-threads.ts): replies, resolved flags, flags on section headings. */
    flagFile = emptyFlagFile();
    /** chemweave-flags.json is there but can't be read: shown empty and never written over. */
    flagFileUnread = false;
    /** Compound text files that are there but could not be read: shown empty and never written over. */
    unreadTexts = new Set();
    /**
     * Pages of PDFs that could not be drawn, found when they were last drawn (Compile or the Live
     * Preview, which print a box in their place): a compound's attached PDFs (spectra, other
     * attachments, HRMS reports, a picture of its structure) under its id, and the PDFs placed as
     * figures, table pictures or an Attachment section's file under the section's id (or 'general'
     * for General Information), with the field 'figure', 'table' or 'file'. Id → "field\nfile" → the
     * page numbers (minus the number: drawn, but without a picture on it; none: the file can't be read at all). Worked out again each time, never saved.
     */
    undrawnPages = new Map();
    /** Told when undrawnPages changes, with the compound's or section's id (the SI page checks it again). */
    onUndrawnPages = null;
    savedFormat = FORMAT_VERSION;
    savedBy = '';
    readOnly = false;
    lock = null;
    /** The texts of compounds' rich-text fields, as last read or written: file → text. */
    texts = new Map();
    /** Files that are there (structure.mol, texts), as last read or written. */
    present = new Set();
    /** Items whose JSON couldn't be read: kept in the saved orders until they can be (id → folder). */
    skipped = new Map();
    savedTree = [];
    /** Keys project.json had, in its order, that are not settings. */
    programVersion;
    /** Pages and sections sent to the Trash: a late save of one (a lookup that finishes afterwards) must not make its folder again. */
    gone = new WeakSet();
    /** Made read-only by stopSaving while open: its changes so far are still its own, to be saved or kept (not one opened read-only). */
    stoppedSaving = false;
    /** Pages, sections and scheme pages from before the project was read again (reloadNow): never saved. */
    replaced = new WeakSet();
    /** Goes up each time the project is read again: its sections, pages and compounds are new objects from then on (the ones from before must not be saved). */
    revision = 0;
    /** Why the project became read-only while open (the lock was taken over, or the folder moved); '' otherwise. */
    lostWhy = '';
    /** Told when the project becomes read-only while open, with what to tell the person. */
    onReadOnly = null;
    lockChecked = 0;
    /** JSON files being read ahead while the project opens: file → its text (or why not). */
    ahead = new Map();
    /** Changes to the project's structure (adding, moving, deleting pages and sections, reading it again) run one at a time. */
    chain = Promise.resolve();
    exclusive(f) {
        const run = this.chain.then(f, f);
        this.chain = run.catch(() => { });
        return run;
    }
    /**
     * The project file (.chemsi) it is saved in, when it is one (its folder is then a working copy
     * of the file, packed back into it on Save: si/packed.ts); null for a project folder, or one
     * not saved as a file yet.
     */
    file = null;
    /** The project file's name when there is no path to show: the web version knows a file by its name only. */
    fileName = null;
    /** Who is working on it, for flags, comments and the trash when there is no lock to say (the web version: the name in Edit ▸ Settings). */
    authorName = () => '';
    /** The name edits are recorded under: the lock's user, else the author's name. */
    get who() { return this.lock?.user || this.authorName(); }
    /** Who a record (a flag, a comment, a dismissal, a deletion) says made it: never blank, so a record of a project with no name set (the web version before Edit ▸ Settings has one) still names someone. */
    get byName() { return this.who || 'Unnamed'; }
    /** What the project is known by (linked documents, open tabs): its file, else its folder. */
    get key() { return this.file ?? this.folder.where; }
    constructor(folder, programVersion) {
        this.folder = folder;
        this.programVersion = programVersion;
    }
    /** Open the project in `folder`. */
    static async open(folder, opts = {}) {
        const p = new SiProject(folder, opts.programVersion ?? '');
        p.readOnly = !!opts.readOnly;
        await p.read();
        // every change to the folder first asks this project whether it may still be made (see guard)
        if (!p.readOnly) {
            let disk = folder;
            while (disk.inner)
                disk = disk.inner;
            if ('beforeChange' in disk)
                disk.beforeChange = () => p.guard();
        }
        return p;
    }
    /** Make a new, empty project in `folder` (which should be empty). */
    static async create(folder, title, opts = {}) {
        if (!title.trim())
            throw new SiProjectError('Enter a project name.');
        if (await folder.exists(PROJECT_FILE))
            throw new SiProjectError(`There is an SI project in ${folder.where} already: open it instead.`);
        const settings = defaultSettings(title.trim());
        // a new project prints two spectra on a page (as SI Assistant's): carried into the Spectra section when it is added
        settings.spectra_per_page = NEW_PROJECT_PER_PAGE;
        const out = { format_version: FORMAT_VERSION, saved_by_version: opts.programVersion ?? '', ...settings, section_tree: [] };
        copyFloats(settings, out);
        await folder.writeText(PROJECT_FILE, dumpPyJson(out));
        await folder.writeText(REFERENCES_FILE, dumpPyJson([]));
        // Project Settings ▸ Styles ▸ Use for New SI Projects
        const looks = newProjectStyleLooks();
        if (Object.keys(looks).length)
            await folder.writeText(SI_STYLES_FILE, styleLooksJson(looks));
        return SiProject.open(folder, opts);
    }
    /** Whether project.json was saved by a newer format than this reads (it is then opened read-only). */
    get newerFormat() { return this.savedFormat > FORMAT_VERSION; }
    get title() { return str(this.settings.title) || nameOf(this.folder.where.replace(/\\/g, '/')) || 'SI Project'; }
    async readJson(rel) {
        let text;
        const early = this.ahead.get(rel);
        if (early) {
            this.ahead.delete(rel);
            const got = await early;
            if ('why' in got)
                return { ok: false, why: got.why };
            text = got.text;
        }
        else {
            try {
                text = await this.folder.readText(rel);
            }
            catch (e) {
                return { ok: false, why: `could not be read (${e instanceof Error ? e.message : String(e)})` };
            }
        }
        if (text === null)
            return { ok: true, data: undefined };
        try {
            return { ok: true, data: parsePyJson(text) };
        }
        catch {
            return { ok: false, why: 'could not be read (corrupted or manually edited)' };
        }
    }
    /**
     * Read the whole project again from its files. Everything is read first and only then replaces
     * what is in memory, so a failure part-way changes nothing (and nothing sees a half-read project).
     */
    reload() { return this.exclusive(() => this.reloadNow()); }
    async reloadNow() {
        this.revision++;
        const fresh = new SiProject(this.folder, this.programVersion);
        fresh.readOnly = this.readOnly;
        await fresh.read();
        // (what was in memory is replaced: a change still holding one of its old pages, sections or scheme pages
        // is refused, never saved over what was read, checkThere)
        for (const x of [...this.sections, ...[...this.anchored.values()].flat()]) {
            this.replaced.add(x);
            for (const i of x.items) {
                this.replaced.add(i);
                if (i.kind === 'scheme')
                    for (const c of i.children)
                        this.replaced.add(c);
            }
        }
        this.settings = fresh.settings;
        this.top = fresh.top;
        this.anchored = fresh.anchored;
        this.references = fresh.references;
        this.refsUnread = fresh.refsUnread;
        this.flagFile = fresh.flagFile;
        this.flagsChanged();
        this.flagFileUnread = fresh.flagFileUnread;
        this.unreadTexts = fresh.unreadTexts;
        this.warnings = [...fresh.warnings, ...this.stickyWarnings.filter((w) => !fresh.warnings.includes(w))];
        this.savedFormat = fresh.savedFormat;
        this.savedBy = fresh.savedBy;
        // (never writable again here: the lock may have been found lost while the folder was read)
        this.readOnly = this.readOnly || fresh.readOnly;
        this.texts = fresh.texts;
        this.present = fresh.present;
        this.skipped = fresh.skipped;
        this.savedTree = fresh.savedTree;
        // (and again once the new compounds are in: a change started while the folder was being read saw the
        // first count with the old compounds still there, and is refused too, never saved over the new ones)
        this.revision++;
    }
    /**
     * What is in memory may no longer match the files, and couldn't be read again (`why` says so): nothing
     * more is saved, as when the lock is lost, so a later save can't write it.
     */
    stopSaving(why) {
        if (this.readOnly)
            return;
        this.readOnly = true;
        this.stoppedSaving = true;
        this.lostWhy = why;
        this.onReadOnly?.(why);
    }
    async read() {
        const got = await this.readJson(PROJECT_FILE);
        if (!got.ok)
            throw new SiProjectError(`${PROJECT_FILE} ${got.why}.`);
        if (got.data === undefined)
            throw new SiProjectError(`This folder is not an SI project (no ${PROJECT_FILE} found): ${this.folder.where}`);
        if (!isObj(got.data))
            throw new SiProjectError(`${PROJECT_FILE} could not be read: it does not hold the project's settings.`);
        const raw = { ...got.data };
        let tree = raw.section_tree;
        const order = raw.section_order;
        delete raw.section_tree;
        delete raw.section_order;
        if (!Array.isArray(tree))
            tree = Array.isArray(order) ? order.filter((x) => typeof x === 'string').map((id) => ({ id })) : [];
        const fv = Number(raw.format_version);
        this.savedFormat = Number.isFinite(fv) && fv >= 1 ? Math.floor(fv) : 1;
        this.savedBy = str(raw.saved_by_version);
        delete raw.format_version;
        delete raw.saved_by_version;
        const defaults = defaultSettings(nameOf(this.folder.where.replace(/\\/g, '/')));
        const settings = { ...defaults, ...raw };
        // (a value the file has keeps its own form: 5 stays 5, 5.0 stays 5.0)
        if (!('hrms_tolerance_ppm' in raw))
            copyFloats(defaults, settings);
        copyFloats(got.data, settings);
        if (typeof settings.journal_style !== 'string')
            settings.journal_style = 'ACS';
        this.warnings = [];
        this.skipped = new Map();
        this.texts = new Map();
        this.unreadTexts = new Set();
        this.present = new Set();
        const files = await this.folder.list(SECTIONS_DIR, ['json', 'txt', 'mol']);
        for (const f of files)
            this.present.add(f);
        // the sections', compounds' and scheme pages' files are all asked for at once, then read in order
        this.ahead = new Map();
        for (const f of files) {
            if (!/\/(section|compound|scheme)\.json$/.test(f))
                continue;
            this.ahead.set(f, this.folder.readText(f).then((text) => ({ text }), (e) => ({ why: `could not be read (${e instanceof Error ? e.message : String(e)})` })));
        }
        let top;
        try {
            top = await this.loadSections(tree, files);
        }
        finally {
            this.ahead = new Map();
        }
        const refs = await this.readJson(REFERENCES_FILE);
        if (!refs.ok)
            this.warnings.push(`${REFERENCES_FILE} ${refs.why}; the reference list is shown empty and is not saved over.`);
        // (a file that holds something other than a list of references, one reference on its own, null
        // or a list with an entry that isn't one, is kept as it is too: adding a reference would
        // otherwise write a list over it, or one without those entries)
        const notList = refs.ok && refs.data !== undefined && !(Array.isArray(refs.data) && refs.data.every(isObj));
        // (a list with a bad entry in it still gives its good ones, which are listed and cited)
        const partly = notList && Array.isArray(refs.data) && refs.data.some(isObj);
        if (notList)
            this.warnings.push(partly ? `${REFERENCES_FILE} has an entry that isn’t a reference; the others are listed, and the file is not saved over.` : `${REFERENCES_FILE} is not a list of references; the reference list is shown empty and is not saved over.`);
        this.references = refs.ok && Array.isArray(refs.data) ? refs.data.filter(isObj) : [];
        this.refsUnread = !refs.ok ? 'could not be read when the project opened' : partly ? 'has an entry that isn’t a reference' : notList ? 'is not a list of references' : '';
        const flagText = await this.folder.readText(FLAGS_FILE).catch(() => undefined);
        const flagFile = flagText === undefined ? null : parseFlagFile(flagText);
        this.flagFile = flagFile ?? emptyFlagFile();
        this.flagFileUnread = !flagFile;
        if (!flagFile)
            this.warnings.push(`${FLAGS_FILE} could not be read; flag replies and resolved flags are shown empty and are not saved over.`);
        // the compounds' texts are small: read now, so whether each is filled in is known
        // (only those directly in a compound's folder: a .txt attached in its spectra/, hrms/ or private/ is a file of its own)
        const inCompound = (f) => {
            const at = f.lastIndexOf(`/${COMPOUNDS_DIR}/`);
            return at >= 0 && f.slice(at + COMPOUNDS_DIR.length + 2).split('/').length === 2;
        };
        // (any case: an unreadable procedure.TXT is guarded as procedure.txt is, on a disk that doesn't tell them apart)
        const textFiles = files.filter((f) => f.toLowerCase().endsWith('.txt') && inCompound(f));
        const readTexts = await Promise.all(textFiles.map(async (f) => {
            try {
                return { ok: true, f, text: (await this.folder.readText(f)) ?? '' };
            }
            catch (e) {
                return { ok: false, f, why: e instanceof Error ? e.message : String(e) };
            }
        }));
        for (const r of readTexts) {
            if (r.ok)
                this.texts.set(r.f, r.text);
            else {
                this.unreadTexts.add(r.f.toLowerCase());
                this.warnings.push(`${r.f} could not be read (${r.why}), so it is shown empty and will not be overwritten.`);
            }
        }
        this.settings = settings;
        this.top = top;
        this.savedTree = cloneJson(tree);
        if (this.newerFormat) {
            this.readOnly = true;
            this.warnings.unshift(`This project was saved by a newer version (file format ${this.savedFormat}), so it is open read-only here: saving could lose what that version added.`);
        }
    }
    /** Why references.json is not saved over ('' when it is read): as said when the project opened. */
    refsUnread = '';
    /** Why no reference can be added, changed or taken off, in a sentence; '' when one can. */
    get referencesHeld() { return this.refsUnread && `${REFERENCES_FILE} ${this.refsUnread}, so it is not saved over. Repair it, then reopen the project.`; }
    async loadSections(tree, files) {
        const found = new Map();
        const sectionFiles = files.filter((f) => f.split('/').length === 3 && f.endsWith('/' + SECTION_FILE));
        for (const f of sectionFiles) {
            const folder = parentOf(f);
            const got = await this.readJson(f);
            const fid = nameOf(folder).split('_')[0];
            if (!got.ok || !isObj(got.data)) {
                this.skipped.set(fid, folder);
                this.warnings.push(`${nameOf(folder)}/${SECTION_FILE} ${got.ok ? 'does not hold what was expected' : got.why}. It is not shown, but keeps its place: repair it, then reopen the project.`);
                continue;
            }
            const data = got.data;
            for (const k of ['id', 'name', 'type'])
                if (data[k] !== undefined && data[k] !== null && typeof data[k] !== 'string')
                    data[k] = String(data[k]);
            if (Array.isArray(data.id_table))
                data.id_table = data.id_table.map((v) => (v === null || v === undefined ? '' : String(v).trim()));
            else if ('id_table' in data && data.id_table !== null) {
                data['id_table (could not be read)'] = data.id_table;
                delete data.id_table;
                this.warnings.push(`${nameOf(folder)}/${SECTION_FILE}: “id_table” is not in the expected form, so it is ignored. It is kept in the file as “id_table (could not be read)”.`);
            }
            if ('compound_order' in data)
                data.compound_order = Array.isArray(data.compound_order) ? data.compound_order.filter((x) => typeof x === 'string') : [];
            let sid = str(data.id);
            if (!sid)
                sid = data.id = fid;
            if (found.has(sid)) {
                this.warnings.push(`Two section folders share the ID ${sid}; ${nameOf(folder)} is not shown.`);
                continue;
            }
            const s = { id: sid, type: str(data.type) || 'text', name: typeof data.name === 'string' ? data.name : nameOf(folder), folder, data, items: [], children: [], parentId: null };
            if (s.type === 'data')
                s.items = await this.loadItems(s, files);
            found.set(sid, s);
        }
        // X-ray structures under a compound sit there; one whose compound is gone goes in the tree
        const compounds = new Set([...found.values()].filter((s) => s.type === 'data').flatMap((s) => compoundsOf(s).map((c) => c.id)));
        this.anchored = new Map();
        const order = (s) => (typeof s.data.anchor_order === 'number' ? s.data.anchor_order : 0);
        for (const s of [...found.values()].sort((a, b) => order(a) - order(b) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
            if (s.type !== 'xray' || !s.data.anchored)
                continue;
            const cid = str(s.data.compound);
            if (cid && compounds.has(cid)) {
                this.anchored.set(cid, [...(this.anchored.get(cid) ?? []), s]);
                found.delete(s.id);
                // (one that shows no compound now goes under the one chosen for it next, as in followCompound)
            }
            else if (cid)
                s.data.anchored = false;
        }
        const top = this.placeTree(tree, found, 1, null);
        // folders not in the saved tree (added by a sync) go at the end
        for (const s of found.values()) {
            s.parentId = null;
            top.push(s);
        }
        return top;
    }
    /** One level of the section tree; sub-sections that can't be where they were saved go after their parent. */
    placeTree(nodes, found, depth, parent) {
        const out = [];
        for (let node of Array.isArray(nodes) ? nodes : []) {
            if (typeof node === 'string')
                node = { id: node };
            if (!isObj(node))
                continue;
            const kids = Array.isArray(node.children) ? node.children : [];
            const id = str(node.id);
            const s = id ? found.get(id) : undefined;
            if (!s) {
                out.push(...this.placeTree(kids, found, depth, parent));
                continue;
            }
            found.delete(id);
            s.parentId = parent?.id ?? null;
            out.push(s);
            if (s.type === 'text' && depth < MAX_SECTION_DEPTH)
                s.children = this.placeTree(kids, found, depth + 1, s);
            else {
                s.children = [];
                out.push(...this.placeTree(kids, found, depth, parent));
            }
        }
        return out;
    }
    async loadItems(s, files) {
        const base = join(s.folder, COMPOUNDS_DIR) + '/';
        const read = async (json) => {
            const out = new Map();
            for (const f of files.filter((x) => x.startsWith(base) && x.slice(base.length).split('/').length === 2 && x.endsWith('/' + json))) {
                const folder = parentOf(f);
                const fid = nameOf(folder).split('_')[0];
                const got = await this.readJson(f);
                if (!got.ok || !isObj(got.data)) {
                    this.skipped.set(fid, folder);
                    this.warnings.push(`${s.name} ▸ ${nameOf(folder)}/${json} ${got.ok ? 'does not hold what was expected' : got.why}. It is not shown, and the compound IDs after it may be shifted, until it can be read: repair it, then reopen the project.`);
                    continue;
                }
                let id = str(got.data.id);
                if (!id)
                    id = fid;
                if (out.has(id)) {
                    this.skipped.set(id, folder);
                    this.warnings.push(`Two folders share the ID ${id} in ${s.name}: ${nameOf(folder)} is not shown. Delete the copy you don't need, then reopen the project.`);
                    continue;
                }
                got.data.id = id;
                out.set(id, [folder, got.data]);
            }
            return out;
        };
        const compounds = new Map();
        for (const [id, [folder, data]] of await read(COMPOUND_FILE)) {
            cleanCompound(data, `${s.name} ▸ ${nameOf(folder)}`, this.warnings);
            compounds.set(id, { kind: 'compound', id, folder, data, sectionId: s.id, schemeId: null });
        }
        const all = new Map();
        for (const [id, [folder, data]] of await read(SCHEME_FILE)) {
            const kids = [];
            for (const cid of Array.isArray(data.children) ? data.children : []) {
                const c = typeof cid === 'string' ? compounds.get(cid) : undefined;
                if (!c)
                    continue;
                compounds.delete(cid);
                c.schemeId = id;
                kids.push(c);
            }
            all.set(id, { kind: 'scheme', id, folder, data, sectionId: s.id, children: kids });
        }
        for (const [id, c] of compounds)
            all.set(id, c);
        const ordered = [];
        for (const id of (Array.isArray(s.data.compound_order) ? s.data.compound_order : [])) {
            const it = all.get(id);
            if (it) {
                ordered.push(it);
                all.delete(id);
            }
        }
        ordered.push(...all.values());
        return ordered;
    }
    // ---------------------------------------------------------------- finding things
    /** Every section in document order (sub-sections after their section). */
    get sections() {
        const out = [];
        const walk = (list) => { for (const s of list) {
            out.push(s);
            walk(s.children);
        } };
        walk(this.top);
        return out;
    }
    section(id) {
        const s = this.findSection(id);
        if (!s)
            throw new SiProjectError(`No section ${id}.`);
        return s;
    }
    /** A section by its ID, or an X-ray structure printed under its compound; undefined when it is gone. */
    findSection(id) {
        return this.sections.find((x) => x.id === id) ?? [...this.anchored.values()].flat().find((x) => x.id === id);
    }
    get dataSections() { return this.sections.filter((s) => s.type === 'data'); }
    get compounds() { return this.dataSections.flatMap(compoundsOf); }
    compound(id) {
        const c = this.compounds.find((x) => x.id === id);
        if (!c)
            throw new SiProjectError(`No compound ${id}.`);
        return c;
    }
    /** A compound by its id, or null when there is none. */
    compoundById(id) { return this.compounds.find((x) => x.id === id) ?? null; }
    parent(s) { return s.parentId ? this.section(s.parentId) : null; }
    depth(s) { let d = 1; for (let p = this.parent(s); p; p = this.parent(p))
        d++; return d; }
    /** Every compound's ID, with the ID warnings (missing and duplicate IDs). */
    idReport() {
        return checkIds(this.dataSections.map((s) => {
            const cs = compoundsOf(s);
            return { sectionId: s.id, sectionName: s.name, table: idTableOf(s), compoundIds: cs.map((c) => c.id), overrides: cs.map(idOverride), compoundNames: cs.map(compoundName) };
        }));
    }
    // ---------------------------------------------------------------- saving
    checkWritable() {
        if (this.readOnly)
            throw new SiProjectError(this.lostWhy || 'This SI project is open read-only.');
    }
    /** A page or section in the Trash is not saved again (its folder would be made again, with only that file in it). */
    checkThere(x, name) {
        if (this.gone.has(x))
            throw new SiProjectError(`“${name}” is in the project’s Trash, so the change to it was not saved. Restore it from the Trash (Project ▸ Trash) to change it.`);
        if (this.replaced.has(x))
            throw new SiProjectError(`The project was read again from its files (Undo, or a change from outside) after this change to “${name}” was started, so it was not saved. Make the change again.`);
    }
    /**
     * Asked before every change to the project's files. While this program has the lock, the lock
     * is read again (at most every second or so): if someone took the project over, or the folder
     * was renamed or moved, nothing more is written (it would overwrite their changes, or make the
     * old folder again with only the changed files in it) and the project becomes read-only.
     */
    async guard() {
        this.checkWritable();
        if (!this.lock || this.sure || Date.now() - this.lockChecked < 1500)
            return;
        if (!(await this.checkLock()))
            throw new SiProjectError(`${this.lostWhy} The last change was not saved.`);
    }
    /**
     * `f` with the lock checked once, now, and not again until it is done: Undo puts several files
     * back, and a check that failed half-way would leave them half put back.
     */
    async whileSure(f) {
        this.checkWritable();
        if (this.lock && !(await this.checkLock()))
            throw new SiProjectError(this.lostWhy || 'This SI project is open read-only.');
        this.sure++;
        try {
            return await f();
        }
        finally {
            this.sure--;
        }
    }
    sure = 0;
    /**
     * Whether the project is still this program's to change: false once the lock is someone else's
     * or gone (the project is read-only from then on, and `onReadOnly` is told why). A lock that
     * can't be read just now (being synced) is "don't know": nothing changes.
     */
    async checkLock() {
        if (this.readOnly)
            return false;
        const mine = this.lock;
        if (!mine)
            return true;
        const got = await this.readJson(LOCK_FILE);
        if (this.lock !== mine || this.readOnly)
            return !this.readOnly;
        if (!got.ok)
            return true;
        if (isObj(got.data) && str(got.data.session) === mine.session) {
            this.lockChecked = Date.now();
            return true;
        }
        let why;
        if (isObj(got.data)) {
            why = `${str(got.data.user) || 'Someone'} has taken this project over for editing${str(got.data.computer) ? ` on ${str(got.data.computer)}` : ''}, so it is read-only here now. Close it and open it again to see their changes.`;
        }
        else if (!(await this.folder.exists(PROJECT_FILE).catch(() => true))) {
            why = `The project folder is no longer at ${this.folder.where}: it may have been renamed or moved, so nothing more is saved there. Close the project and open it again from its new place.`;
        }
        else {
            why = 'This project’s lock is gone: it may have been opened and closed in another program since. So that nothing changed there is overwritten, it is read-only here now. Close it and open it again to go on editing.';
        }
        this.readOnly = true;
        this.lostWhy = why;
        this.lock = null;
        this.onReadOnly?.(why);
        return false;
    }
    /**
     * Put a file Chemweave made in this same step out of the project (into build/chemweave-undo,
     * emptied when the project closes): project files are never deleted outright.
     */
    async setAside(path) {
        if (!(await this.folder.exists(path)))
            return;
        await this.folder.move(path, `${UNDO_HOLDING}/${Date.now().toString(36)}-${newId('h').slice(2)}/${path}`);
    }
    async writeJson(rel, data) {
        await this.folder.writeText(rel, dumpPyJson(data));
    }
    /** The section tree as saved: sections that couldn't be read keep their places. */
    treeJson(list) {
        return list.map((s) => ({ id: s.id, ...(s.children.length ? { children: this.treeJson(s.children) } : {}) }));
    }
    mergeTree(now, old) {
        if (!this.skipped.size)
            return now;
        const present = new Set();
        const collect = (ns) => { for (const n of ns) {
            present.add(n.id);
            collect(n.children ?? []);
        } };
        collect(now);
        const find = (ns, id) => {
            for (const n of ns) {
                if (n.id === id)
                    return n;
                const hit = find(n.children ?? [], id);
                if (hit)
                    return hit;
            }
            return null;
        };
        const walk = (olds, parentId) => {
            const before = [];
            for (let node of Array.isArray(olds) ? olds : []) {
                if (typeof node === 'string')
                    node = { id: node };
                if (!isObj(node) || typeof node.id !== 'string')
                    continue;
                const id = node.id;
                if (!present.has(id) && this.skipped.has(id)) {
                    const parent = parentId ? find(now, parentId) : null;
                    const sibs = parent ? (parent.children ?? (parent.children = [])) : now;
                    const ids = sibs.map((n) => n.id);
                    const after = [...before].reverse().find((b) => ids.includes(b));
                    sibs.splice(after !== undefined ? ids.indexOf(after) + 1 : 0, 0, { id });
                    present.add(id);
                }
                before.push(id);
                walk(node.children, id);
            }
        };
        walk(old, null);
        return now;
    }
    /** An order to save (compounds, or a scheme's), with the ids of items that couldn't be read put back after the one they followed. */
    mergeIds(now, old) {
        const out = [...now];
        const list = Array.isArray(old) ? old : [];
        list.forEach((id, n) => {
            if (typeof id !== 'string' || out.includes(id) || !this.skipped.has(id))
                return;
            const before = [...list.slice(0, n)].reverse().find((b) => typeof b === 'string' && out.includes(b));
            out.splice(before !== undefined ? out.indexOf(before) + 1 : 0, 0, id);
        });
        return out;
    }
    /** A front-matter text (front/cover_text.txt, front/general_information.txt); '' when there is none. */
    async readFrontText(which) {
        return this.readGuarded(`front/${which === 'cover' ? 'cover_text' : 'general_information'}.txt`);
    }
    async writeFrontText(which, text) {
        this.checkWritable();
        const path = `front/${which === 'cover' ? 'cover_text' : 'general_information'}.txt`;
        this.checkReadable(path);
        await this.folder.writeText(path, text);
    }
    /**
     * A text file read when its page is shown (a section's, a general procedure's, the front
     * matter's); '' when there is none. One that can't be read is noted, as the compounds' texts
     * read on opening are, so it is never written over until it is read again.
     */
    async readGuarded(path) {
        try {
            const text = (await this.folder.readText(path)) ?? '';
            this.unreadTexts.delete(path.toLowerCase());
            return text;
        }
        catch (e) {
            this.unreadTexts.add(path.toLowerCase());
            throw e;
        }
    }
    /** Refuses to write over a text file that could not be read (kept in lower case: a disk that ignores case may list Procedure.txt for procedure.txt). */
    checkReadable(path) {
        if (this.unreadTexts.has(path.toLowerCase()))
            throw new SiProjectError(`${path} in the project folder cannot be read (it may be locked or partially synced), so it was not overwritten. Close whatever has it open or repair it, then reload the project (Project ▸ Reload Project) and try again.`);
    }
    async saveSettings() {
        this.checkWritable();
        const tree = this.mergeTree(this.treeJson(this.top), this.savedTree);
        const out = { format_version: FORMAT_VERSION, saved_by_version: this.programVersion || this.savedBy, ...this.settings, section_tree: tree };
        copyFloats(this.settings, out);
        await this.writeJson(PROJECT_FILE, out);
        this.savedTree = cloneJson(tree);
    }
    /**
     * Put a section's saved tree (a node of project.json's section_tree, as the Trash keeps it) at
     * `index` among the sections of `parentId` (the top level when that is gone or can't hold it),
     * save, and read the project again. Gives a note when it went to the top level instead.
     */
    restoreTreeNode(node, parentId, index) { return this.exclusive(() => this.restoreTreeNodeNow(node, parentId, index)); }
    async restoreTreeNodeNow(node, parentId, index) {
        this.checkWritable();
        const tree = this.mergeTree(this.treeJson(this.top), this.savedTree);
        const find = (ns, id) => {
            for (const n of ns) {
                if (n.id === id)
                    return n;
                const hit = find(n.children ?? [], id);
                if (hit)
                    return hit;
            }
            return null;
        };
        let note = '';
        let list = tree;
        if (parentId) {
            const parent = find(tree, parentId);
            const ok = parent && this.sections.some((x) => x.id === parentId && x.type === 'text');
            if (ok)
                list = (parent.children ?? (parent.children = []));
            else
                note = ' Its parent section no longer exists, so it was put at the top level.';
        }
        const at = note || index === null ? list.length : Math.max(0, Math.min(index, list.length));
        list.splice(at, 0, node);
        const out = { format_version: FORMAT_VERSION, saved_by_version: this.programVersion || this.savedBy, ...this.settings, section_tree: tree };
        copyFloats(this.settings, out);
        await this.writeJson(PROJECT_FILE, out);
        await this.reloadNow();
        return note;
    }
    async saveSection(s, data = s.data) {
        this.checkWritable();
        this.checkThere(s, s.name);
        Object.assign(data, { id: s.id, type: s.type, name: s.name });
        if (s.type === 'data')
            data.compound_order = this.mergeIds(s.items.map((i) => i.id), data.compound_order);
        await this.writeJson(join(s.folder, SECTION_FILE), data);
        if (s.type === 'xray' && data.anchored)
            this.followCompound(s, str(data.compound));
    }
    /**
     * An X-ray structure under a compound goes under the one it was just saved with (`to`: a change made since is not saved
     * yet, and may never be). With none, it is in the tree until one is chosen again, or it is moved to a place of its own.
     */
    followCompound(s, to) {
        const from = [...this.anchored].find(([, l]) => l.includes(s));
        const there = this.compounds.some((c) => c.id === to);
        if (from ? from[0] === to : !there)
            return;
        const list = from ? from[1] : s.parentId ? this.section(s.parentId).children : this.top;
        const at = list.indexOf(s);
        if (at < 0)
            return;
        list.splice(at, 1);
        if (from && !list.length)
            this.anchored.delete(from[0]);
        s.parentId = null;
        if (there)
            this.anchored.set(to, [...(this.anchored.get(to) ?? []), s]);
        else {
            if (to)
                s.data.anchored = false;
            this.top.push(s);
        }
    }
    async saveSectionFigures(s, figures) {
        const data = { ...s.data, figures };
        copyFloats(s.data, data);
        await this.saveSection(s, data);
        s.data.figures = figures;
    }
    async saveCompound(c) {
        this.flagsChanged();
        this.checkWritable();
        this.checkThere(c, compoundName(c) || 'This compound');
        c.data.id = c.id;
        await this.writeJson(join(c.folder, COMPOUND_FILE), c.data);
    }
    async saveScheme(k) {
        this.checkWritable();
        this.checkThere(k, str(k.data.name) || 'This scheme page');
        Object.assign(k.data, { id: k.id, children: this.mergeIds(k.children.map((c) => c.id), k.data.children) });
        await this.writeJson(join(k.folder, SCHEME_FILE), k.data);
    }
    /** Every scheme page of the project. */
    get schemes() { return this.dataSections.flatMap((s) => s.items.filter((i) => i.kind === 'scheme')); }
    scheme(id) {
        const k = this.schemes.find((x) => x.id === id);
        if (!k)
            throw new SiProjectError(`No scheme page ${id}.`);
        return k;
    }
    /** A new scheme page in a Data section (one empty starting material and one step, as SI Assistant starts one), at `index` (the end when not given). */
    addScheme(sectionId, index, name = '') { return this.exclusive(() => this.addSchemeNow(sectionId, index, name)); }
    async addSchemeNow(sectionId, index, name = '') {
        this.checkWritable();
        const s = this.dataSection(sectionId);
        const id = newId('k');
        const n = s.items.filter((i) => i.kind === 'scheme').length + 1;
        const title = name.trim() || `Scheme ${n}`;
        const folder = join(s.folder, COMPOUNDS_DIR, `${id}_${slugify(title, ITEM_SLUG)}`);
        const data = { id, name: title, children: [], mode: 'editor', editor: { starting: [{ id: newId('b') }], steps: [{ id: newId('st'), top: '', bottom: '', products: [{ id: newId('b') }] }], inline: {} } };
        const k = { kind: 'scheme', id, folder, data, sectionId: s.id, children: [] };
        await this.saveScheme(k);
        s.items.splice(index === undefined ? s.items.length : Math.max(0, Math.min(index, s.items.length)), 0, k);
        await this.saveSection(s);
        return k;
    }
    /** A new compound page of a scheme page (a box marked as a compound), at `index` among its compounds. */
    addSchemeCompound(k, index, name = '') { return this.exclusive(() => this.addSchemeCompoundNow(k, index, name)); }
    async addSchemeCompoundNow(k, index, name = '') {
        this.checkWritable();
        const s = this.dataSection(k.sectionId);
        const id = newId('c');
        const folder = join(s.folder, COMPOUNDS_DIR, `${id}_${slugify(name || 'compound', ITEM_SLUG)}`);
        const c = { kind: 'compound', id, folder, data: { id, id_override: '', fields: [], values: {}, flags: {} }, sectionId: s.id, schemeId: k.id };
        for (const e of defaultFieldsOf(s))
            this.addFieldEntry(c, e);
        if (name)
            valuesOf(c).name = { text: name };
        await this.saveCompound(c);
        k.children.splice(Math.max(0, Math.min(index, k.children.length)), 0, c);
        await this.saveScheme(k);
        return c;
    }
    /** Files sent to the Trash as one entry, as SI Assistant's Trash shows and restores them. */
    /** Move files into one new Trash entry; the entry's path (null when none of them was there). */
    async trashFiles(paths, kind, name, extra) {
        this.checkWritable();
        return this.moveToTrash(paths, kind, name, extra);
    }
    /**
     * Put a file just sent to the Trash (`entry`, from trashFiles) back at `path`, and drop the entry
     * when that leaves it empty: for a change that could not finish after the file went. Whether it went back.
     */
    async untrash(entry, path) {
        const back = await this.folder.move(join(entry, nameOf(path)), path).then(() => true, () => false);
        if (back)
            await this.dropEntry(entry);
        return back;
    }
    async saveReferences() {
        this.checkWritable();
        if (this.referencesHeld)
            throw new SiProjectError(this.referencesHeld);
        await this.writeJson(REFERENCES_FILE, this.references);
    }
    // ---------------------------------------------------------------- sections
    /** A new section at `index` among the top-level ones, or in the Custom section `parentId`. */
    addSection(type, name, index, parentId = null) { return this.exclusive(() => this.addSectionNow(type, name, index, parentId)); }
    async addSectionNow(type, name, index, parentId = null) {
        this.checkWritable();
        const parent = parentId ? this.section(parentId) : null;
        if (parent && (parent.type !== 'text' || this.depth(parent) >= MAX_SECTION_DEPTH))
            throw new SiProjectError(`A sub-section can only go in a Custom section, at most ${MAX_SECTION_DEPTH} levels deep.`);
        const id = newId('s');
        const folder = join(SECTIONS_DIR, `${id}_${slugify(name, SECTION_SLUG)}`);
        const data = { id, type, name };
        if (type === 'file')
            Object.assign(data, { file: null, heading: '', caption: '' });
        if (type === 'data')
            Object.assign(data, { id_table: [], default_fields: projectDefaultFieldsOf(this.settings), compound_order: [] });
        // (as SI Assistant makes one, SPEC §13v: the CIF in "file", the view, the compound it shows, the captions and the crystal data table)
        if (type === 'xray')
            Object.assign(data, { file: null, block: '', view: {}, compound: '', anchored: false, caption: '', table: true, table_caption: '', table_values: {}, table_hidden: [] });
        const s = { id, type, name, folder, data, items: [], children: [], parentId };
        await this.saveSection(s);
        if (type === 'text') {
            await this.folder.writeText(join(folder, TEXT_CONTENT_FILE), '');
        }
        const list = parent ? parent.children : this.top;
        list.splice(index === undefined ? list.length : Math.max(0, Math.min(index, list.length)), 0, s);
        await this.saveSettings();
        return s;
    }
    /**
     * The Spectra section (SI Assistant's ensure_spectra_section): every project has one, where the
     * compounds' spectra print and their pages are set out. A project without one (made here, or
     * before SI Assistant had it) gets it at the end of its tree when it is opened for editing, its
     * settings started from the older ones in project.json ("spectra_per_page", "structure_corner",
     * then taken out) and `extra` (Chemweave's own starting values). Null when the project is
     * read-only or a section that couldn't be read may be it.
     */
    ensureSpectraSection(extra = {}) {
        return this.exclusive(async () => {
            const have = this.sections.find((s) => s.type === 'spectra');
            if (have || this.readOnly)
                return have ?? null;
            if ([...this.skipped.values()].some((f) => f.split('/').length === 2 && f.startsWith(SECTIONS_DIR + '/')))
                return null;
            const id = newId('s');
            const folder = join(SECTIONS_DIR, `${id}_${slugify(SPECTRA_NAME, SECTION_SLUG)}`);
            const data = { id, type: 'spectra', name: SPECTRA_NAME, defaults: defaultsJson({ ...sectionDefaults(null, this.settings), ...extra }) };
            const s = { id, type: 'spectra', name: SPECTRA_NAME, folder, data, items: [], children: [], parentId: null };
            await this.saveSection(s);
            this.top.push(s);
            delete this.settings.spectra_per_page;
            delete this.settings.structure_corner;
            await this.saveSettings();
            return s;
        });
    }
    /** Rename a section (its folder keeps its first name: renaming folders upsets sync programs). */
    async renameSection(id, name) {
        this.checkWritable();
        const s = this.section(id);
        if (!name.trim())
            throw new SiProjectError('Enter a section name.');
        s.name = name.trim();
        await this.saveSection(s);
    }
    /** Move a section to `index` among the sections of `parentId` (null: the top level). */
    moveSection(id, index, parentId) { return this.exclusive(() => this.moveSectionNow(id, index, parentId)); }
    async moveSectionNow(id, index, parentId) {
        this.checkWritable();
        const s = this.section(id);
        const parent = parentId ? this.section(parentId) : null;
        if (parent) {
            if (parent.type !== 'text')
                throw new SiProjectError('Sections can only go inside a Custom section.');
            for (let p = parent; p; p = this.parent(p))
                if (p === s)
                    throw new SiProjectError('A section cannot go inside itself.');
            const height = (x) => 1 + Math.max(0, ...x.children.map(height));
            if (this.depth(parent) + height(s) > MAX_SECTION_DEPTH)
                throw new SiProjectError(`Sections go at most ${MAX_SECTION_DEPTH} levels deep.`);
        }
        // (an X-ray structure printed under its compound becomes a section of its own in the tree)
        const under = [...this.anchored.keys()].find((id) => this.anchored.get(id).includes(s)) ?? '';
        const from = under ? (this.anchored.get(under) ?? []) : s.parentId ? this.section(s.parentId).children : this.top;
        const at = from.indexOf(s);
        if (at < 0)
            throw new SiProjectError(`“${s.name}” can’t be moved from where it is.`);
        // (also one that shows no compound now: a place chosen for it is its own)
        if (s.type === 'xray' && s.data.anchored) {
            s.data.anchored = false;
            try {
                await this.saveSection(s);
            }
            catch (e) {
                s.data.anchored = true;
                throw e;
            }
        }
        from.splice(at, 1);
        const to = parent ? parent.children : this.top;
        if (to === from && index > at)
            index--;
        to.splice(Math.max(0, Math.min(index, to.length)), 0, s);
        s.parentId = parent?.id ?? null;
        if (under && !from.length)
            this.anchored.delete(under);
        await this.saveSettings();
    }
    /**
     * Move a section, with its sub-sections, to the project's Trash as one item, in the form SI
     * Assistant's Trash shows and restores (the Spectra section stays: it can't be deleted).
     */
    deleteSection(id) { return this.exclusive(() => this.deleteSectionNow(id)); }
    /** Why a section can't be deleted (it is the Spectra section or holds it), or null. */
    sectionHeld(s) {
        if (!this.subtree(s).some((x) => x.type === 'spectra'))
            return null;
        return s.type === 'spectra' ? 'The Spectra section can’t be deleted: it holds the compounds’ spectra pages. Leave it out of the compiled SI in Compile instead.' : `“${s.name}” holds the Spectra section, which can’t be deleted. Move the Spectra section out of it first.`;
    }
    async deleteSectionNow(id) {
        this.checkWritable();
        const s = this.section(id);
        const all = this.subtree(s);
        const held = this.sectionHeld(s);
        if (held)
            throw new SiProjectError(held);
        const anchoredTo = s.type === 'xray' && s.data.anchored ? str(s.data.compound) : '';
        const list = anchoredTo ? (this.anchored.get(anchoredTo) ?? []) : s.parentId ? this.section(s.parentId).children : this.top;
        const index = list.indexOf(s);
        // (its own node of the whole tree, with any unreadable sub-sections in their places: merged
        // alone, an unreadable section elsewhere would be put in front of it)
        const find = (ns) => { for (const n of ns) {
            if (n.id === s.id)
                return n;
            const got = find(n.children ?? []);
            if (got)
                return got;
        } return null; };
        const tree = find(this.mergeTree(this.treeJson(this.top), this.savedTree)) ?? this.treeJson([s])[0] ?? { id: s.id };
        await this.moveToTrash(all.map((x) => x.folder), 'section', s.name, {
            section_id: s.id, type: s.type, original_index: index, parent_id: s.parentId ?? '', tree, subsections: all.length - 1,
            ...(anchoredTo ? { anchored_to: anchoredTo } : {}),
        });
        if (index >= 0)
            list.splice(index, 1);
        for (const x of all) {
            this.gone.add(x);
            for (const i of x.items) {
                this.gone.add(i);
                if (i.kind === 'scheme')
                    for (const c of i.children)
                        this.gone.add(c);
            }
        }
        if (anchoredTo && !list.length)
            this.anchored.delete(anchoredTo);
        await this.saveSettings();
        // X-ray structures under the compounds of a deleted Data section stay in the project, in the tree
        await this.freeAnchored(all.filter((x) => x.type === 'data').flatMap((x) => compoundsOf(x).map((c) => c.id)), null);
    }
    /**
     * X-ray structures under compounds that are going away: put in the tree (after `after`'s
     * top-level section, else at the end), not under a compound any more, as SI Assistant does.
     */
    async freeAnchored(compoundIds, after) {
        const freed = [];
        for (const cid of compoundIds) {
            freed.push(...(this.anchored.get(cid) ?? []));
            this.anchored.delete(cid);
        }
        if (!freed.length)
            return;
        let top = after;
        while (top && top.parentId)
            top = this.parent(top);
        let index = top && this.top.includes(top) ? this.top.indexOf(top) + 1 : this.top.length;
        for (const x of freed) {
            x.data.anchored = false;
            x.parentId = null;
            this.top.splice(index++, 0, x);
            // (one that can't be saved now comes back into the tree at the next opening anyway)
            await this.saveSection(x).catch(() => { });
        }
        await this.saveSettings();
    }
    /** A section and the sections under it, the section first. */
    subtree(s) { return [s, ...s.children.flatMap((c) => this.subtree(c))]; }
    /** Move a scheme page, with its compound pages, to the Trash as one item SI Assistant restores. */
    deleteScheme(id) { return this.exclusive(() => this.deleteSchemeNow(id)); }
    async deleteSchemeNow(id) {
        this.checkWritable();
        const k = this.scheme(id);
        const s = this.section(k.sectionId);
        const index = s.items.indexOf(k);
        const folders = k.children.map((c) => c.folder);
        await this.moveToTrash([k.folder, ...folders], 'scheme', str(k.data.name) || 'Scheme', {
            scheme_id: k.id, section_id: s.id, section_name: s.name, original_index: index, children: folders.map(nameOf),
        });
        if (index >= 0)
            s.items.splice(index, 1);
        this.gone.add(k);
        for (const c of k.children)
            this.gone.add(c);
        await this.saveSection(s);
        await this.freeAnchored(k.children.map((c) => c.id), s);
    }
    /** The text of a Custom section. */
    readSectionText(s) {
        return this.readGuarded(join(s.folder, TEXT_CONTENT_FILE));
    }
    async writeSectionText(s, text) {
        this.checkWritable();
        // (before a file is written or moved: a section in the Trash, or from before the project was read again, is left)
        this.checkThere(s, s.name);
        this.checkReadable(join(s.folder, TEXT_CONTENT_FILE));
        await this.folder.writeText(join(s.folder, TEXT_CONTENT_FILE), text);
    }
    /**
     * An older Custom section's captions (on its figure and table lines in the text) moved to the
     * figures and tables themselves (object-captions.ts); true when something moved. Nothing is
     * written in a project open read-only, nor for a figure or table that can't be found or read.
     * Done with the first change to the section's text (in that change's step of Undo), and after an
     * import: a section only looked at is never written (its page shows the captions as moved).
     */
    liftSectionCaptions(s, keepInline) {
        return this.exclusive(() => this.liftSectionCaptionsNow(s, keepInline));
    }
    async liftSectionCaptionsNow(s, keepInline) {
        if (this.readOnly || s.type !== 'text')
            return false;
        this.checkThere(s, s.name);
        const text = await this.readSectionText(s);
        if (!text.includes('!'))
            return false;
        const figs = isObj(s.data.figures) ? s.data.figures : {};
        const tables = new Map();
        for (const q of parseMarkup(text))
            if (q.table && isCaptionTableId(q.table) && !tables.has(q.table))
                tables.set(q.table, await this.readTable(s, q.table));
        const got = liftCaptions(text, (kind, id) => kind === 'figure' ? (Object.hasOwn(figs, id) ? figs[id] : null) : tables.get(id), keepInline);
        if (!got.changed)
            return false;
        const raw = got.captions.length ? await this.folder.readText(PREVIEW_FORMAT_FILE) : null;
        const formats = raw ? parsePreviewFormats(raw) : null;
        let formatText = null;
        if (raw && formats?.length) {
            // (best effort: formatting that can't be moved stays as it was, and never stops the text's save)
            try {
                const { rekeyCaptionFormats } = await import('./compile-doc');
                const rekeyed = await rekeyCaptionFormats(this, s, got.captions, formats);
                if (rekeyed !== formats)
                    formatText = previewFormatsJson(rekeyed, previewFormatVersion(raw));
            }
            catch (e) {
                console.warn('Live Preview formatting of moved captions not re-keyed', e);
            }
        }
        // Save captions before removing the text, with the old sources available for a retry on failure.
        const restore = [];
        try {
            const figures = got.captions.filter((c) => c.kind === 'figure');
            if (figures.length) {
                const next = cloneJson(figs);
                for (const c of figures)
                    next[c.id][CAPTION_KEY] = c.caption;
                await this.saveSectionFigures(s, next);
                restore.push(() => this.saveSectionFigures(s, figs));
            }
            for (const c of got.captions) {
                if (c.kind !== 'table')
                    continue;
                const t = tables.get(c.id);
                const next = { ...t, [CAPTION_KEY]: c.caption };
                copyFloats(t, next);
                const path = await tableFile(this.folder, s.folder, c.id);
                await this.writeJson(path, next);
                restore.push(() => this.writeJson(path, t));
            }
            if (formatText !== null && raw !== null) {
                await this.folder.writeText(PREVIEW_FORMAT_FILE, formatText);
                restore.push(() => this.folder.writeText(PREVIEW_FORMAT_FILE, raw));
            }
            await this.writeSectionText(s, got.text);
        }
        catch (e) {
            for (const undo of restore.reverse())
                await undo().catch(() => { });
            throw e;
        }
        return true;
    }
    /** A figure's or table's caption as it keeps it (null: it is gone, or keeps none). */
    async objectCaption(s, kind, id) {
        if (kind === 'table')
            return storedCaption(await this.readTable(s, id));
        const figs = isObj(s.data.figures) ? s.data.figures : {};
        return Object.hasOwn(figs, id) ? storedCaption(figs[id]) : null;
    }
    /** A figure's or table's caption changed (the Live Preview's typing). */
    async setObjectCaption(s, kind, id, caption) {
        if (kind === 'table') {
            return this.exclusive(async () => {
                this.checkWritable();
                const t = await this.readTable(s, id);
                if (!t)
                    throw new SiProjectError('This table is no longer in the project.');
                t[CAPTION_KEY] = caption;
                await this.writeJson(await tableFile(this.folder, s.folder, id), t);
            });
        }
        await this.setFigureEntry(s, id, (entry) => {
            if (!entry)
                throw new SiProjectError('This figure is no longer in the project.');
            entry[CAPTION_KEY] = caption;
            return entry;
        });
    }
    /** A table of a Custom section's text (tables/t-….json), null when it is missing or can't be read. */
    async readTable(s, id) {
        const got = await this.readJson(await tableFile(this.folder, s.folder, id));
        return got.ok && got.data && typeof got.data === 'object' && !Array.isArray(got.data) ? got.data : null;
    }
    async writeTable(s, table) {
        this.checkWritable();
        await this.writeJson(await tableFile(this.folder, s.folder, String(table.id)), table);
    }
    /**
     * Save a mounted table editor's changes, taking the caption from disk unless it was edited. With
     * `base` (the table as the editor last read or saved it), what the editor left as it was is
     * taken from disk too, so a change made elsewhere meanwhile (a column width dragged in the Live
     * Preview) is kept, and put in `table` for the editor's next save. Gives what was saved.
     */
    saveTableEdits(s, id, table, caption, base) {
        return this.exclusive(async () => {
            this.checkWritable();
            const current = await this.readTable(s, id);
            if (!current)
                throw new SiProjectError('This table is no longer in the project.');
            const next = { ...table };
            copyFloats(table, next);
            if (base) {
                const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
                // (squared up as the editor squares what it reads, so a file with short rows doesn't take back the editor's filled-in cells)
                const disk = cloneJson(current);
                squareUp(disk);
                for (const k of new Set([...Object.keys(disk), ...Object.keys(table)])) {
                    if (k === CAPTION_KEY || k === 'id' || !same(table[k], base[k]) || same(table[k], disk[k]))
                        continue;
                    if (Object.hasOwn(disk, k))
                        next[k] = table[k] = cloneJson(disk[k]);
                    else {
                        delete next[k];
                        delete table[k];
                    }
                }
            }
            if (caption !== undefined)
                next[CAPTION_KEY] = caption;
            else if (Object.hasOwn(current, CAPTION_KEY))
                next[CAPTION_KEY] = current[CAPTION_KEY];
            else
                delete next[CAPTION_KEY];
            // (a copy as written: the editor's cells can change while the file is written)
            const written = cloneJson(next);
            await this.writeJson(await tableFile(this.folder, s.folder, id), next);
            return written;
        });
    }
    /** A file of a section's (a picture in images/), or null. */
    readSectionFile(s, rel) {
        return this.folder.readBytes(join(s.folder, rel));
    }
    /**
     * Put a picture in a section's images/ folder under a name no picture there has, whatever its
     * extension (as SI Assistant names them), with its originals beside it under the same name
     * (`others`: extension → bytes, e.g. a drawing's CDXML); gives its path from the section's folder.
     */
    async addSectionPicture(s, name, bytes, others = {}) {
        return this.addPictureIn(s.folder, name, bytes, others);
    }
    async addPictureIn(folder, name, bytes, others = {}) {
        this.checkWritable();
        const s = { folder };
        const clean = safeFilename(name);
        const beside = Object.keys(others).map((e) => `.${e}`);
        // (every file there, whatever its extension: a .wmf or .webp of the same name is never written over)
        const taken = new Set((await this.folder.entries(join(s.folder, 'images'))).filter((e) => !e.folder).map((e) => {
            const d = e.name.lastIndexOf('.');
            return (d > 0 ? e.name.slice(0, d) : e.name).toLowerCase();
        }));
        const { stem, ext } = newFilename(clean, 1, beside);
        let pick = stem;
        for (let n = 2; taken.has(pick.toLowerCase()); n++)
            pick = newFilename(clean, n, beside).stem;
        await this.folder.writeBytes(join(s.folder, 'images', pick + ext), bytes);
        for (const [e, b] of Object.entries(others))
            await this.folder.writeBytes(join(s.folder, 'images', `${pick}.${e}`), b);
        return `images/${pick}${ext}`;
    }
    // ---------------------------------------------------------------- texts with figures and tables
    // A text owner is a Custom section, or 'general' (General Information: its pictures and tables
    // in front/, its figures in front/front.json), as SI Assistant keeps them.
    /** The figures an owner has stored: {figure id: {file, label, width?}}. */
    async ownerFigures(owner) {
        const data = owner === 'general' ? await this.frontData() : owner.data;
        return isObj(data.figures) ? data.figures : {};
    }
    /** Which text a figure is in (a section's, or General Information's), with its entry; null when none has it. */
    async figureOwnerOf(id) {
        for (const s of this.sections) {
            const figs = isObj(s.data.figures) ? s.data.figures : null;
            if (figs && Object.hasOwn(figs, id) && isObj(figs[id]))
                return { owner: s, folder: s.folder, entry: figs[id] };
        }
        const front = await this.frontData();
        const figs = isObj(front.figures) ? front.figures : null;
        return figs && Object.hasOwn(figs, id) && isObj(figs[id]) ? { owner: 'general', folder: 'front', entry: figs[id] } : null;
    }
    /** A figure's entry changed (its picture, or how its picture was edited), saved with its text's file. */
    async setFigureEntry(owner, id, entry) {
        this.checkWritable();
        const update = (figures) => {
            const figs = isObj(figures) ? figures : {};
            const current = Object.hasOwn(figs, id) ? figs[id] : null;
            const next = { ...figs, [id]: typeof entry === 'function' ? entry(isObj(current) ? cloneJson(current) : null) : entry };
            copyFloats(figs, next);
            return next;
        };
        if (owner === 'general') {
            const data = await this.frontDataToChange();
            data.figures = update(data.figures);
            await this.writeJson('front/front.json', data);
            return;
        }
        await this.exclusive(() => this.saveSectionFigures(owner, update(owner.data.figures)));
    }
    /**
     * An older project's edited copy of a figure's picture (Crop and Rotate once saved one beside
     * the original, "<name> (edited).png") moved to the Trash once the figure shows its original again.
     * Only a file in the text's images/ that is not the original and that no other figure of the
     * text, and nothing in its text, shows or names.
     */
    async removeEditedCopy(owner, id, copy, original) {
        this.checkWritable();
        if (owner !== 'general')
            this.checkThere(owner, owner.name);
        if (!copy || copy === original || !copy.startsWith('images/') || copy.includes('..'))
            return;
        // (General Information's figures unread: another figure may show the copy, so it stays)
        if (owner === 'general' && !(await this.frontFiguresReadable()))
            return;
        const figs = await this.ownerFigures(owner);
        const names = (v) => {
            if (!isObj(v))
                return [];
            const r = isObj(v[EDIT_KEY]) ? v[EDIT_KEY] : {};
            return [v.file, r.original, r.copy].filter((x) => typeof x === 'string');
        };
        if (Object.entries(figs).some(([k, v]) => k !== id && names(v).includes(copy)))
            return;
        if (owner !== 'general' && (await this.readSectionText(owner).catch(() => '')).includes(copy))
            return;
        const path = join(owner === 'general' ? 'front' : owner.folder, copy);
        await this.moveToTrash([path], 'edited_picture', nameOf(copy), { owner: owner === 'general' ? 'general' : owner.id, object_id: id, original });
    }
    async frontData() {
        const got = await this.readJson('front/front.json');
        return got.ok && isObj(got.data) ? got.data : {};
    }
    /**
     * front/front.json to change and write back: an error when it is there but could not be read (or
     * its figures are no list of figures), so its figures are never written over.
     */
    async frontDataToChange() {
        const why = await this.frontDamage();
        if (why)
            throw new SiProjectError(`front/front.json (the figures of General Information) ${why}, so no figure of General Information was added or changed. Repair the file or restore it from a backup, then try again.`);
        const got = await this.readJson('front/front.json');
        return got.ok && isObj(got.data) ? got.data : {};
    }
    /** Why front/front.json can't be trusted ('' when it can, or is not there yet). */
    async frontDamage() {
        const got = await this.readJson('front/front.json');
        if (!got.ok)
            return got.why;
        if (got.data === undefined)
            return '';
        if (!isObj(got.data))
            return 'could not be read: it does not hold the figures';
        if (got.data.figures !== undefined && !isObj(got.data.figures))
            return 'could not be read: its list of figures is damaged';
        return '';
    }
    /** Stop with the same error as adding a General Information figure would when front/front.json can't be trusted (before a change that adds some). */
    async checkFrontFigures() { await this.frontDataToChange(); }
    /** Whether General Information's figures (front/front.json) could be read: when not, nothing is forgotten or trashed for lack of them. */
    async frontFiguresReadable() { return !(await this.frontDamage()); }
    /**
     * Store a picture as a new figure of a text (images/figure.png, under a name no picture there
     * has, with its vector original beside it when given); gives its id ("!figure{id}" in the text).
     */
    async addTextFigure(owner, bytes, ext, opts = {}) {
        this.checkWritable();
        const folder = owner === 'general' ? 'front' : owner.folder;
        // (read first: a damaged front.json stops it before the picture is stored)
        const front = owner === 'general' ? await this.frontDataToChange() : null;
        const others = {};
        const vext = (opts.vectorExt ?? '').toLowerCase().replace(/^\./, '');
        if (opts.vector && TEXT_FIGURE_VECTORS.includes(vext))
            others[vext] = opts.vector;
        const rel = await this.addPictureIn(folder, (opts.stem || 'figure') + (ext.startsWith('.') ? ext : `.${ext}`), bytes, others);
        const id = newId('f');
        const entry = { file: rel, label: (opts.label ?? '').trim() };
        if (opts.width) {
            entry.width = Math.round(opts.width * 100) / 100;
            markFloat(entry, 'width');
        }
        if (front) {
            const figs = isObj(front.figures) ? front.figures : (front.figures = {});
            figs[id] = entry;
            await this.writeJson('front/front.json', front);
        }
        else if (owner !== 'general') {
            // (in the project's queue, as every other change to the section's figures)
            await this.setFigureEntry(owner, id, entry);
        }
        return id;
    }
    /** Store a table of a text (in its tables/, tableFile); gives its id ("!table{id}" in the text). */
    async addTextTable(owner, table) {
        this.checkWritable();
        const id = str(table.id) || newId('t');
        const folder = owner === 'general' ? 'front' : owner.folder;
        await this.writeJson(await tableFile(this.folder, folder, id), { ...table, id });
        return id;
    }
    /** Several fields added to a compound at once (those it has are left), saved once. */
    async addFields(c, entries) {
        this.checkWritable();
        for (const e of entries)
            this.addFieldEntry(c, e);
        await this.saveCompound(c);
    }
    async setIdTable(sectionId, ids) {
        this.checkWritable();
        const s = this.dataSection(sectionId);
        s.data.id_table = ids.map((i) => String(i).trim());
        await this.saveSection(s);
    }
    /** `spare`: the custom fields not used, kept to be ticked again (left as they are when not given). */
    async setDefaultFields(sectionId, entries, spare) {
        this.checkWritable();
        const s = this.dataSection(sectionId);
        s.data.default_fields = cloneJson(entries);
        storeSpare(s.data, spare);
        await this.saveSection(s);
    }
    /**
     * The fields new Data sections start with; `everySection`: every Data section gets the list now
     * as well (each still keeps its own list from then on). Saved together, as one change.
     */
    async setProjectDefaultFields(entries, everySection, spare) {
        this.checkWritable();
        this.settings.default_fields = cloneJson(entries);
        storeSpare(this.settings, spare);
        if (everySection)
            for (const s of this.dataSections) {
                s.data.default_fields = cloneJson(entries);
                await this.saveSection(s);
            }
        await this.saveSettings();
    }
    /** The general procedures of a Data section: {id, name, title, sentence}. */
    generalProcedures(s) {
        if (!Array.isArray(s.data.general_procedures))
            return [];
        return s.data.general_procedures.filter(isObj);
    }
    generalProcedure(gpId) {
        for (const s of this.dataSections)
            for (const gp of this.generalProcedures(s))
                if (gp.id === gpId)
                    return { section: s, gp };
        return null;
    }
    /** The general procedure a compound was made by (null: none, or it has no Procedure field). */
    compoundGp(c) {
        const v = valuesOf(c).procedure;
        const id = isObj(v) ? str(v.gp) : '';
        if (!id || !fieldKeys(c).includes('procedure'))
            return null;
        return this.generalProcedure(id)?.gp ?? null;
    }
    async readGpText(s, gpId) {
        return this.readGuarded(join(s.folder, GP_DIR, `${safeFilename(gpId)}.txt`));
    }
    /** Add a general procedure to a Data section, named after the first free letter ("General Procedure C"). */
    async addGeneralProcedure(sectionId) {
        this.checkWritable();
        const s = this.dataSection(sectionId);
        const used = new Set(this.dataSections.flatMap((x) => this.generalProcedures(x).map((g) => str(g.name))));
        const marks = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', ...Array.from({ length: 998 }, (_, i) => String(i + 1))];
        const name = `General Procedure ${marks.find((m) => !used.has(`General Procedure ${m}`))}`;
        const gp = { id: newId('gp'), name, title: '', sentence: DEFAULT_GP_SENTENCE };
        if (!Array.isArray(s.data.general_procedures))
            s.data.general_procedures = [];
        s.data.general_procedures.push(gp);
        await this.saveSection(s);
        return gp;
    }
    /** Change a general procedure's name, title or compound sentence. */
    async updateGeneralProcedure(gpId, changes) {
        this.checkWritable();
        const found = this.generalProcedure(gpId);
        if (!found)
            return;
        for (const k of ['name', 'title', 'sentence'])
            if (changes[k] !== undefined)
                found.gp[k] = changes[k];
        await this.saveSection(found.section);
    }
    /** Move a general procedure up (-1) or down (+1) in its section's list (the order they print in). */
    async moveGeneralProcedure(gpId, step) {
        this.checkWritable();
        const found = this.generalProcedure(gpId);
        if (!found)
            return;
        const list = found.section.data.general_procedures;
        const i = list.indexOf(found.gp), j = Math.max(0, Math.min(list.length - 1, i + step));
        list.splice(j, 0, ...list.splice(i, 1));
        await this.saveSection(found.section);
    }
    async writeGpText(gpId, text) {
        this.checkWritable();
        const found = this.generalProcedure(gpId);
        if (!found)
            return;
        const path = join(found.section.folder, GP_DIR, `${safeFilename(gpId)}.txt`);
        this.checkReadable(path);
        await this.folder.writeText(path, text);
    }
    /**
     * The compounds made by a general procedure (they keep the choice when it is deleted, with a
     * warning). Not a compound whose Experimental procedure field is off its page: it prints no
     * "Prepared according to…" sentence, so it doesn't use the procedure.
     */
    gpUsers(gpId) {
        return this.compounds.filter((c) => { const v = valuesOf(c).procedure; return isObj(v) && v.gp === gpId && fieldKeys(c).includes('procedure'); });
    }
    /** Move a general procedure (its text) to the Trash, where SI Assistant can restore it. */
    async deleteGeneralProcedure(gpId) {
        this.checkWritable();
        const found = this.generalProcedure(gpId);
        if (!found)
            return;
        const { section: s, gp } = found;
        const path = join(s.folder, GP_DIR, `${safeFilename(gpId)}.txt`);
        if (!(await this.folder.exists(path)))
            await this.folder.writeText(path, '');
        const list = s.data.general_procedures;
        await this.moveToTrash([path], 'gp', str(gp.name) || 'General procedure', { section_id: s.id, section_name: s.name, gp: cloneJson(gp), index: list.indexOf(gp) });
        list.splice(list.indexOf(gp), 1);
        await this.saveSection(s);
    }
    /** How many paragraphs of a Custom section's text place a figure or table (two or more for a paragraph copied). */
    async textObjectUses(s, kind, id) {
        return (await this.readSectionText(s)).split('\n').filter((l) => placesObject(l, kind, id)).length;
    }
    /** The file a section's record names for itself (isSectionAttachment), or '' where that is one of its folders ("images"). */
    async ownFile(s, rel) {
        if (!isSectionAttachment(rel))
            return '';
        const at = join(s.folder, rel.trim().replace(/[\\/]+/g, '/')), name = nameOf(at).toLowerCase();
        return (await this.folder.entries(parentOf(at)).catch(() => [])).some((e) => e.folder && e.name.toLowerCase() === name) ? '' : rel;
    }
    /**
     * Take a figure or table out of a Custom section: its paragraph leaves the text, and its picture
     * (with the drawing or metafile it was made from) or its table's file goes to the Trash, as SI
     * Assistant's Trash shows and restores them.
     */
    async deleteTextObject(s, kind, id) {
        this.checkWritable();
        // (before a file is written or moved: a section in the Trash, or from before the project was read again, is left)
        this.checkThere(s, s.name);
        const text = await this.readSectionText(s);
        const lines = text.split('\n');
        // (its placements as the text is read and printed: "!align{center}  !table{…}", with two spaces, is no placement)
        const at = lines.findIndex((l) => placesObject(l, kind, id));
        const line = at >= 0 ? lines[at] : '';
        // (a paragraph copied, so the figure or table shows in two places: only this use goes, and its
        // record and file stay for the other)
        if (at >= 0 && lines.some((l, i) => i !== at && placesObject(l, kind, id))) {
            lines.splice(at, 1);
            await this.writeSectionText(s, lines.join('\n'));
            return;
        }
        const align = /^!align\{([^}]*)\}/.exec(line)?.[1] ?? '';
        const figs = isObj(s.data.figures) ? s.data.figures : {};
        const fig = kind === 'figure' && Object.hasOwn(figs, id) && isObj(figs[id]) ? figs[id] : {};
        // (the caption the figure or table keeps, else an older project's, on its line)
        const caption = storedCaption(kind === 'figure' ? fig : await this.readTable(s, id)) ?? captionFromLine(line);
        // (never a folder or the section's own file, which a hand-edited or damaged record can name)
        const file = kind === 'figure' ? await this.ownFile(s, str(fig.file)) : (await tableFile(this.folder, s.folder, id)).slice(s.folder.length + 1);
        const main = join(s.folder, file);
        if (file && (await this.folder.exists(main))) {
            const stem = main.replace(/\.[^./]+$/, '');
            // (every vector copy addTextFigure keeps beside the picture: TEXT_FIGURE_VECTORS)
            // (one another figure of the section shows as its own file, in a project made elsewhere, stays)
            const others = new Set(Object.entries(figs).filter(([k, v]) => k !== id && isObj(v)).map(([, v]) => join(s.folder, str(v.file))));
            const companions = kind === 'figure' && stem !== main ? TEXT_FIGURE_VECTORS.map((x) => `${stem}.${x}`).filter((x) => x !== main && !others.has(x)) : [];
            const plain = parseMarkup(caption).map((p) => p.runs.map((r) => r.text).join('')).join(' ').trim();
            // (an older project's edited copy: its original goes too, with how it was edited, so Restore
            // brings back both, unless another figure of the section shows that original; its vector copies, as
            // the picture's own, stay when another figure shows one of them: outside review of #1295)
            const edit = kind === 'figure' ? pictureEditOf(fig) : null;
            const origPaths = [];
            if (edit && file !== edit.original && (await this.ownFile(s, edit.original))) {
                const shared = Object.entries(figs).some(([k, v]) => k !== id && isObj(v) && (str(v.file) === edit.original || (isObj(v[EDIT_KEY]) && str(v[EDIT_KEY].original) === edit.original)));
                const om = join(s.folder, edit.original);
                const os = om.replace(/\.[^./]+$/, '');
                if (!shared && nameOf(om) !== nameOf(main) && (await this.folder.exists(om)))
                    origPaths.push(om, ...(os !== om ? TEXT_FIGURE_VECTORS.map((x) => `${os}.${x}`).filter((x) => x !== om && !others.has(x)) : []));
            }
            const origHere = [];
            for (const x of origPaths)
                if (await this.folder.exists(x))
                    origHere.push(x);
            await this.moveToTrash([main, ...companions, ...origHere], kind, `${kind === 'figure' ? 'Figure' : 'Table'}: ${plain.slice(0, 40) || nameOf(file)} (${s.name})`, {
                owner: s.id, owner_name: s.name, object_id: id, caption, label: str(fig.label),
                ...(align ? { align } : {}), ...(fig.width ? { width: fig.width } : {}),
                ...(origHere.length ? { edited_original: nameOf(origHere[0]), edited_files: origHere.map(nameOf), edited: { rotate: edit.rotate, flip: edit.flip, crop: edit.crop } }
                    // (cropped or turned as it shows: how, to be shown so again when restored)
                    : edit && file === edit.original && !isPlain(edit) ? { edited: { rotate: edit.rotate, flip: edit.flip, crop: edit.crop } } : {}),
            });
        }
        // (every placement of it: one left behind would name a figure or table that is gone)
        if (at >= 0)
            await this.writeSectionText(s, lines.filter((l) => !placesObject(l, kind, id)).join('\n'));
        if (kind === 'figure' && Object.hasOwn(figs, id)) {
            const next = cloneJson(figs);
            delete next[id];
            await this.saveSectionFigures(s, next);
        }
    }
    /**
     * A file for a section of its own (an X-ray structure's CIF): copied into the section's folder,
     * the one it replaces going to the Trash first. An X-ray structure starts again from the best
     * view of the new file's first structure, without values typed for the old one.
     */
    async attachSectionFile(s, name, bytes) {
        this.checkWritable();
        // (before a file is written or moved: a section in the Trash, or from before the project was read again, is left)
        this.checkThere(s, s.name);
        // (never a folder or the section's own file, which a hand-edited or damaged record can name)
        const old = await this.ownFile(s, str(s.data.file));
        const passing = join(s.folder, `.incoming-${newId('t').slice(2)}`);
        await this.folder.writeBytes(passing, bytes);
        let entry = null;
        try {
            if (old)
                entry = await this.moveToTrash([join(s.folder, old)], 'file', nameOf(old), { section_id: s.id, section_name: s.name });
        }
        catch (e) {
            await this.setAside(passing).catch(() => { });
            throw e;
        }
        const clean = safeFilename(name) || 'structure.cif';
        const named = (n) => { const { stem, ext } = newFilename(clean, n); return stem + ext; };
        let pick = named(1);
        try {
            for (let n = 2; await this.folder.exists(join(s.folder, pick)); n++)
                pick = named(n);
            await this.folder.move(passing, join(s.folder, pick));
        }
        catch (e) {
            // (the old file comes back from the Trash, so the section still has the file it names)
            if (entry) {
                const back = await this.folder.move(join(entry, nameOf(old)), join(s.folder, old)).then(() => true, () => false);
                if (back)
                    await this.dropEntry(entry);
            }
            await this.setAside(passing).catch(() => { });
            throw e;
        }
        s.data.file = pick;
        if (s.type === 'xray')
            Object.assign(s.data, { block: '', view: {}, table_values: {} });
        await this.saveSection(s);
        return pick;
    }
    /**
     * Move files into one new Trash entry (trash/<when>-<id>/), the first the item and the rest its
     * companions, all or nothing: the entry is described first (marked pending), and anything
     * already moved is put back when one can't be.
     */
    async moveToTrash(paths, kind, name, extra) {
        const present = [];
        for (const x of paths)
            if (await this.folder.exists(x))
                present.push(x);
        if (!present.length)
            return null;
        const now = new Date();
        const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}-`;
        const entry = join(TRASH_DIR, stamp + newId('t').slice(2));
        const info = { kind, name, item: nameOf(present[0]), deleted_at: localIso(now), deleted_by: this.byName, ...extra };
        if (present.length > 1)
            info.companions = present.slice(1).map(nameOf);
        await this.writeJson(join(entry, 'entry.json'), { ...info, pending: true });
        const done = [];
        try {
            for (const x of present) {
                const to = join(entry, nameOf(x));
                await this.folder.move(x, to);
                done.push([x, to]);
            }
        }
        catch (e) {
            for (const [from, to] of done.reverse())
                await this.folder.move(to, from).catch(() => { });
            await this.dropEntry(entry);
            throw new SiProjectError(`“${name}” could not be moved to the Trash, so nothing was deleted. A file in it is probably open in another program or being synced: close it and try again. (${e instanceof Error ? e.message : String(e)})`);
        }
        await this.writeJson(join(entry, 'entry.json'), info);
        return entry;
    }
    /** A Trash entry that was begun and holds nothing but its description (the deletion failed) goes again. */
    async dropEntry(entry) {
        try {
            const inside = await this.folder.entries(entry, { hidden: true });
            if (inside.every((e) => e.name === 'entry.json' || isAppFile(e.name)))
                await this.folder.removeTrash(entry);
        }
        catch { /* (it shows in the Trash as a deletion that did not finish) */ }
    }
    dataSection(id) {
        const s = this.section(id);
        if (s.type !== 'data')
            throw new SiProjectError(`“${s.name}” is not a Data section.`);
        return s;
    }
    // ---------------------------------------------------------------- compounds
    defaultNmrReports() {
        return DEFAULT_NMR_NUCLEI.map((nucleus) => ({ id: newId('r'), nucleus, label: '', text: '' }));
    }
    /** Add a field to a compound (no save). Adding back a field taken off brings back its value. */
    addFieldEntry(c, entry) {
        // (a custom field taken off this page comes back as it was, named and of the kind it had)
        const gone = removedFieldsOf(c).find((x) => x.key === entry.key);
        const def = fieldDef(!entry.custom && gone?.custom ? { ...entry, custom: gone.custom } : entry);
        if (!def || fieldKeys(c).includes(def.key))
            return;
        if (gone) {
            const left = removedFieldsOf(c).filter((x) => x.key !== def.key);
            if (left.length)
                c.data.removed_fields = left;
            else
                delete c.data.removed_fields;
        }
        const e = { key: def.key };
        if (def.custom)
            e.custom = { ...def.custom };
        const fields = fieldsOf(c);
        // the reaction scheme always first; notes always last
        const pos = def.key === 'scheme' ? 0 : fields.length && fields[fields.length - 1].key === 'notes' ? fields.length - 1 : fields.length;
        fields.splice(pos, 0, e);
        const values = valuesOf(c);
        if (!(def.key in values)) {
            if (def.kind === 'nmr')
                values[def.key] = this.defaultNmrReports();
            else {
                const empty = emptyValue(def);
                if (empty !== null)
                    values[def.key] = empty;
            }
        }
        if (!fieldKeys(c).includes('notes'))
            fields.push({ key: 'notes' });
    }
    /** A new compound page in a Data section, at `index` (the end when not given). */
    addCompound(sectionId, index, name = '') { return this.exclusive(() => this.addCompoundNow(sectionId, index, name)); }
    async addCompoundNow(sectionId, index, name = '') {
        this.checkWritable();
        const s = this.dataSection(sectionId);
        const id = newId('c');
        const folder = join(s.folder, COMPOUNDS_DIR, `${id}_${slugify(name || 'compound', ITEM_SLUG)}`);
        const c = { kind: 'compound', id, folder, data: { id, id_override: '', fields: [], values: {}, flags: {} }, sectionId: s.id, schemeId: null };
        for (const e of defaultFieldsOf(s))
            this.addFieldEntry(c, e);
        if (name)
            valuesOf(c).name = { text: name };
        await this.saveCompound(c);
        s.items.splice(index === undefined ? s.items.length : Math.max(0, Math.min(index, s.items.length)), 0, c);
        await this.saveSection(s);
        return c;
    }
    /** The ID table's entries no compound has yet (one blank page each makes them). */
    idsWithoutPages(s) {
        const t = idTableOf(s).map((v) => v.trim());
        while (t.length && !t[t.length - 1])
            t.pop();
        return t.slice(compoundsOf(s).length);
    }
    async addField(c, entry) {
        this.checkWritable();
        this.addFieldEntry(c, entry);
        await this.saveCompound(c);
    }
    /**
     * Take a field off a compound page, for this compound only (its value is kept, so adding it back
     * brings it back). It is noted as taken off on purpose: Apply Default Fields leaves it off, and
     * the page isn't counted or warned about as missing it.
     */
    async removeField(c, key) {
        this.checkWritable();
        const entry = fieldsOf(c).find((e) => e.key === key);
        if (!entry)
            return;
        const def = fieldDef(entry);
        if (def && def.removable === false)
            throw new SiProjectError(`The ${def.label} field can't be removed.`);
        if (def?.kind === 'structure')
            throw new SiProjectError('The Structure can’t be removed from a compound page.');
        c.data.fields = fieldsOf(c).filter((e) => e.key !== key);
        if (!removedFieldsOf(c).some((e) => e.key === key)) {
            const kept = { key };
            if (entry.custom)
                kept.custom = cloneJson(entry.custom);
            c.data.removed_fields = [...removedFieldsOf(c), kept];
        }
        await this.saveCompound(c);
    }
    /** Give every compound of the section the section's fields, in its order (others kept after them). */
    async applyDefaultFields(sectionId, removeOthers = false) {
        this.checkWritable();
        const s = this.dataSection(sectionId);
        const keys = defaultFieldsOf(s).map((e) => e.key);
        let changed = 0;
        for (const c of compoundsOf(s)) {
            const before = JSON.stringify(fieldsOf(c));
            // (a field taken off this page on purpose stays off)
            const removed = new Set(removedFieldsOf(c).map((e) => e.key));
            for (const e of defaultFieldsOf(s))
                if (!fieldKeys(c).includes(e.key) && !removed.has(e.key))
                    this.addFieldEntry(c, e);
            const by = new Map(fieldsOf(c).map((e) => [e.key, e]));
            const extra = fieldsOf(c).filter((e) => !keys.includes(e.key) && e.key !== 'notes');
            const next = keys.filter((k) => by.has(k)).map((k) => by.get(k));
            if (!removeOthers)
                next.push(...extra);
            if (by.has('notes') && !keys.includes('notes'))
                next.push(by.get('notes')); // (notes last, unless the defaults place it)
            c.data.fields = next;
            if (JSON.stringify(next) !== before) {
                await this.saveCompound(c);
                changed++;
            }
        }
        return changed;
    }
    /** Set a field's stored value (a parts field's {part: text}, the NMR reports…) and save. */
    async setValue(c, key, value) {
        this.checkWritable();
        // (where a name came from PubChem is kept only while it is the name, as SI Assistant keeps it)
        if (key === 'name' && isObj(value) && isObj(value.from_pubchem) && value.from_pubchem.name !== value.text)
            delete value.from_pubchem;
        valuesOf(c)[key] = value;
        await this.saveCompound(c);
    }
    /** Change one part of a parts field ("yield" ▸ "percent") and save. */
    async setPart(c, key, part, text, before = []) {
        this.checkWritable();
        this.checkThere(c, compoundName(c) || 'This compound');
        const values = valuesOf(c);
        let v = isObj(values[key]) ? values[key] : (values[key] = {});
        // (a new part goes before `before`'s keys, where SI Assistant writes it, so the files stay alike)
        if (!(part in v) && before.some((b) => b in v)) {
            const out = {};
            for (const [k, x] of Object.entries(v)) {
                if (before.includes(k) && !(part in out))
                    out[part] = text;
                out[k] = x;
            }
            v = values[key] = out;
        }
        v[part] = text;
        await this.setValue(c, key, v);
    }
    /** A compound's Manual ID ('' for the ID from the section's table). */
    async setIdOverride(c, id) {
        this.checkWritable();
        const had = Object.hasOwn(c.data, 'id_override'), before = c.data.id_override;
        c.data.id_override = id.trim();
        // (not saved, so not changed: a later save of something else would otherwise write it)
        try {
            await this.saveCompound(c);
        }
        catch (e) {
            if (had)
                c.data.id_override = before;
            else
                delete c.data.id_override;
            throw e;
        }
    }
    /**
     * Flag a field for checking (a comment the person writes), or take the flag off (Delete: its
     * replies go too). `stamp`: who flagged it and when, in place of the flag's own (an AI
     * assistant's flag, src/si/live-si.ts).
     */
    async setFlag(c, key, flagged, comment = '', stamp) {
        this.checkWritable();
        const flags = flagsOf(c);
        const anchor = compoundAnchor(c.id, key);
        if (flagged && !(key in flags) && this.flagFile.threads[anchor]) {
            // (a new flag on a field whose last one was resolved: that one, with its replies, is kept as a
            // resolved note on the field; replies left from a flag taken off elsewhere go)
            const was = this.flagFile.threads[anchor];
            await this.changeFlagFile((f) => { if (was.resolved)
                f.threads[noteAnchor(c.id, key, newFlagId())] = was; delete f.threads[anchor]; });
        }
        if (flagged) {
            const old = isObj(flags[key]) ? flags[key] : {};
            flags[key] = stamp ? { comment, by: stamp.by, at: stamp.at } : { comment, by: str(old.by) || this.byName, at: str(old.at) || localIso(new Date()) };
        }
        else
            delete flags[key];
        await this.saveCompound(c);
        if (!flagged && this.flagFile.threads[anchor])
            await this.changeFlagFile((f) => { delete f.threads[anchor]; });
    }
    // -------------------------------------------------------------- flag threads (flag-threads.ts)
    /** Who can be @mentioned: the authors, everyone who flagged or replied, and whoever has the project open. */
    get people() {
        const out = new Set();
        for (const a of Array.isArray(this.settings.authors) ? this.settings.authors : [])
            if (isObj(a) && str(a.name).trim())
                out.add(str(a.name).trim());
        for (const f of this.allFlags()) {
            if (f.flag.by)
                out.add(f.flag.by);
            for (const r of f.thread.replies)
                if (r.by)
                    out.add(r.by);
            if (f.thread.resolved?.by)
                out.add(f.thread.resolved.by);
        }
        if (this.who)
            out.add(this.who);
        return [...out];
    }
    /**
     * Every flag and comment, open or resolved, in the tree's order: on sections' headings, then on
     * their compounds' fields. `isFlag` false: a comment only.
     */
    allFlags() {
        // (kept for the rest of this task: a page's every field button asks)
        if (this.flagsNow)
            return this.flagsNow;
        const out = this.listFlags();
        this.flagsNow = out;
        queueMicrotask(() => { this.flagsNow = null; });
        return out;
    }
    flagsNow = null;
    byPlace = null;
    /** (a flag or compound changed: the flags are listed again) */
    flagsChanged() { this.flagsNow = null; }
    /** The open flags and comments of each compound's field ("<compound id>/<field>"), and of each section's heading ("s:<section id>"). */
    openFlagsByPlace() {
        const all = this.allFlags();
        if (this.byPlace?.all === all)
            return this.byPlace.map;
        const out = new Map();
        this.byPlace = { all, map: out };
        for (const x of all) {
            if (x.resolved)
                continue;
            const at = parseAnchor(x.anchor);
            if (!at)
                continue;
            const k = at.kind === 'section' ? `s:${at.id}` : `${at.id}/${at.field}`;
            out.set(k, [...(out.get(k) ?? []), x]);
        }
        return out;
    }
    listFlags() {
        const out = [];
        const seen = new Set();
        const add = (anchor, open) => {
            if (seen.has(anchor))
                return;
            const thread = this.flagFile.threads[anchor] ?? { replies: [] };
            const flag = open ?? thread.resolved?.flag;
            if (!flag)
                return;
            seen.add(anchor);
            out.push({ anchor, flag, resolved: !open, isFlag: flag.flag !== false, thread });
        };
        // (the side file's anchors by their section's or compound's id, gathered once)
        const kept = new Map();
        for (const a of new Set([...Object.keys(this.flagFile.notes), ...Object.keys(this.flagFile.threads)])) {
            const at = parseAnchor(a);
            if (!at)
                continue;
            const k = `${at.kind === 'section' ? 's' : 'c'}:${at.id}`;
            kept.set(k, [...(kept.get(k) ?? []), a]);
        }
        const walk = (list) => {
            for (const s of list) {
                for (const a of kept.get(`s:${s.id}`) ?? [])
                    add(a, this.flagFile.notes[a] ?? null);
                for (const c of s.type === 'data' ? compoundsOf(s) : []) {
                    // (the flags of a field taken off the page on purpose are set aside with it: not counted, nor printed as comments, until it is added back)
                    const off = offPage(c);
                    for (const [key, f] of Object.entries(isObj(c.data.flags) ? c.data.flags : {})) {
                        const r = flagRecord(f);
                        if (r && !off.has(key))
                            add(compoundAnchor(c.id, key), r);
                    }
                    for (const a of kept.get(`c:${c.id}`) ?? []) {
                        const at = parseAnchor(a);
                        if (!(at && (at.kind === 'compound' || at.kind === 'note') && off.has(at.field)))
                            add(a, this.flagFile.notes[a] ?? null);
                    }
                    // (the X-ray structures printed right after it)
                    walk(this.anchored.get(c.id) ?? []);
                }
                walk(s.children);
            }
        };
        walk(this.top);
        return out;
    }
    /** The flag or comment at `anchor` while open (null: resolved, or none). */
    openFlag(anchor) {
        const at = parseAnchor(anchor);
        if (!at)
            return null;
        if (at.kind !== 'compound')
            return this.flagFile.notes[anchor] ?? null;
        const c = this.compoundById(at.id);
        const r = c && isObj(c.data.flags) ? flagRecord(c.data.flags[at.field]) : null;
        return r ? { comment: r.comment, by: r.by, at: r.at } : null;
    }
    /**
     * A comment left in the Live Preview, on a compound's field (`field`) or a section's heading:
     * a flag (`flag`) or a comment only. A flag on a compound's field with none yet is SI
     * Assistant's own flag; anything else is kept in Chemweave's file. Its anchor.
     */
    async addFlagNote(on, comment, flag) {
        this.checkWritable();
        const rec = { comment, by: this.byName, at: localIso(new Date()), ...(flag ? {} : { flag: false }) };
        if ('compound' in on) {
            const c = this.compound(on.compound);
            const flags = flagsOf(c);
            if (flag && !(on.field in flags)) {
                await this.setFlag(c, on.field, true, comment);
                return compoundAnchor(c.id, on.field);
            }
            const anchor = noteAnchor(c.id, on.field, newFlagId());
            await this.changeFlagFile((f) => { f.notes[anchor] = rec; });
            return anchor;
        }
        this.section(on.section);
        const anchor = sectionAnchor(on.section, newFlagId());
        await this.changeFlagFile((f) => { f.notes[anchor] = rec; });
        return anchor;
    }
    /** Reply to a flag (it may mention people with @Name). */
    async replyToFlag(anchor, text) {
        this.checkWritable();
        if (!text.trim())
            return;
        await this.changeFlagFile((f) => { threadOf(f, anchor).replies.push({ text: text.trim(), by: this.byName, at: localIso(new Date()) }); });
    }
    /** Change a reply's text (`reply` its place), or the flag's own (`reply` null). */
    async editFlagNote(anchor, reply, text) {
        this.checkWritable();
        if (reply !== null) {
            await this.changeFlagFile((f) => { const r = f.threads[anchor]?.replies[reply]; if (r)
                r.text = text; });
            return;
        }
        const at = parseAnchor(anchor);
        if (!at)
            return;
        if (at.kind === 'compound') {
            const c = this.compoundById(at.id);
            const open = c && isObj(c.data.flags) && isObj(c.data.flags[at.field]) ? c.data.flags[at.field] : null;
            if (c && open) {
                open.comment = text;
                await this.saveCompound(c);
                return;
            }
        }
        await this.changeFlagFile((f) => { const r = f.notes[anchor] ?? f.threads[anchor]?.resolved?.flag; if (r)
            r.comment = text; });
    }
    async removeFlagReply(anchor, reply) {
        this.checkWritable();
        await this.changeFlagFile((f) => { f.threads[anchor]?.replies.splice(reply, 1); });
    }
    /**
     * Resolve a flag (done) or reopen it. SI Assistant's flag leaves compound.json while resolved,
     * so SI Assistant's warnings clear too; the record stays in chemweave-flags.json.
     */
    async resolveFlag(anchor, done, by) {
        this.checkWritable();
        const at = parseAnchor(anchor);
        if (!at)
            return;
        this.flagFileToChange();
        // (`by`: who resolved it and when, in place of whoever has the project open: an AI assistant, src/si/live-si.ts)
        const stamp = () => by ?? ({ by: this.byName, at: localIso(new Date()) });
        if (done) {
            const open = this.openFlag(anchor);
            if (!open)
                return;
            if (at.kind === 'compound') {
                const c = this.compoundById(at.id);
                // (the flag file first: a failed write leaves the flag open, never lost)
                await this.changeFlagFile((f) => { threadOf(f, anchor).resolved = { ...stamp(), flag: open }; });
                delete flagsOf(c)[at.field];
                await this.saveCompound(c);
            }
            else
                await this.changeFlagFile((f) => { threadOf(f, anchor).resolved = { ...stamp(), flag: open }; delete f.notes[anchor]; });
            return;
        }
        const was = this.flagFile.threads[anchor]?.resolved;
        if (!was)
            return;
        if (at.kind === 'compound') {
            const c = this.compoundById(at.id);
            if (!c)
                throw new SiProjectError('Its compound is gone, so the flag can’t be reopened.');
            flagsOf(c)[at.field] = { comment: was.flag.comment, by: was.flag.by, at: was.flag.at };
            await this.saveCompound(c);
            await this.changeFlagFile((f) => { delete threadOf(f, anchor).resolved; });
        }
        else {
            if (at.kind === 'section')
                this.section(at.id);
            else
                this.compound(at.id);
            await this.changeFlagFile((f) => { f.notes[anchor] = { ...was.flag }; delete threadOf(f, anchor).resolved; });
        }
    }
    /** Delete a flag or comment, open or resolved, with its replies. */
    async deleteFlag(anchor) {
        this.checkWritable();
        const at = parseAnchor(anchor);
        if (!at)
            return;
        if (at.kind === 'compound') {
            const c = this.compoundById(at.id);
            if (c && isObj(c.data.flags) && at.field in c.data.flags) {
                delete flagsOf(c)[at.field];
                await this.saveCompound(c);
            }
            if (this.flagFile.threads[anchor])
                await this.changeFlagFile((f) => { delete f.threads[anchor]; });
            return;
        }
        await this.changeFlagFile((f) => { delete f.threads[anchor]; delete f.notes[anchor]; });
    }
    flagFileToChange() {
        if (this.flagFileUnread)
            throw new SiProjectError(`${FLAGS_FILE} in the project folder cannot be read (partially synced or manually edited), so it was not overwritten. Repair or remove it, then try again.`);
        return this.flagFile;
    }
    /** Change chemweave-flags.json: on a copy, kept only once written. */
    async changeFlagFile(f) {
        const next = JSON.parse(JSON.stringify(this.flagFileToChange()));
        f(next);
        await this.folder.writeText(FLAGS_FILE, flagFileJson(next));
        this.flagFile = next;
        this.flagsChanged();
    }
    /** Hide an automatic warning for this compound (SI Assistant's SPEC §8): it comes back when the data it was about changes (its fingerprint no longer matches). */
    async dismissWarning(c, warning, reason = '') {
        this.checkWritable();
        const before = cloneJson(c.data.dismissed);
        if (!isObj(c.data.dismissed))
            c.data.dismissed = {};
        c.data.dismissed[warning.key] = { fingerprint: warning.fingerprint, message: warning.message, reason: reason.trim(), by: this.byName, at: localIso(new Date()) };
        await this.saveDismissed(c, before);
    }
    /** Show a dismissed warning again. */
    async restoreWarning(c, key) {
        this.checkWritable();
        const before = cloneJson(c.data.dismissed);
        const d = c.data.dismissed;
        if (!isObj(d) || !(key in d))
            return;
        delete d[key];
        await this.saveDismissed(c, before);
    }
    /** Save a dismissal or restore; if it can't be saved, the compound in memory goes back as it was, to match its file. */
    async saveDismissed(c, before) {
        try {
            await this.saveCompound(c);
        }
        catch (e) {
            if (before === undefined)
                delete c.data.dismissed;
            else
                c.data.dismissed = before;
            throw e;
        }
    }
    /** The file a compound's text field (procedure, notes…) is kept in. */
    textPath(c, key) {
        if (key === 'notes')
            return join(c.folder, NOTES_FILE);
        // (a field keyed CLOCK$ was kept in CLOCK$.txt before that name was avoided as a Windows
        // device: a file there is still its own, unless one was since made under the new name)
        const now = join(c.folder, `${safeFilename(key)}.txt`);
        const old = join(c.folder, `${key}.txt`);
        if (/^clock\$$/i.test(key) && this.present.has(old) && !this.present.has(now))
            return old;
        return now;
    }
    /** A compound's text field, as stored (markup.ts). */
    compoundText(c, key) {
        return this.texts.get(this.textPath(c, key)) ?? '';
    }
    async writeCompoundText(c, key, text) {
        this.checkWritable();
        this.checkThere(c, compoundName(c) || 'This compound');
        const path = this.textPath(c, key);
        this.checkReadable(path);
        if (!text && !this.present.has(path))
            return;
        await this.folder.writeText(path, text);
        this.texts.set(path, text);
        this.present.add(path);
    }
    /** The structure's molfile ('' when there is none). */
    async readStructure(c) {
        return (await this.folder.readText(join(c.folder, STRUCTURE_FILE))) ?? '';
    }
    hasStructure(c) { return this.present.has(join(c.folder, STRUCTURE_FILE)); }
    /** Store a structure drawn here (a molfile, V2000 or, for what V2000 can't hold, V3000: the one written for files, molfileToKeep). A ChemDraw picture pasted with an earlier structure no longer matches it, so it stops being used. */
    async setStructure(c, molblock) {
        this.checkWritable();
        this.checkThere(c, compoundName(c) || 'This compound');
        const values = valuesOf(c);
        const old = isObj(values.structure) ? values.structure : {};
        if (old.image_override && old.image_source === 'chemdraw') {
            old.image_override = '';
            old.image_source = '';
        }
        await this.folder.writeText(join(c.folder, STRUCTURE_FILE), molblock.endsWith('\n') ? molblock : molblock + '\n');
        this.present.add(join(c.folder, STRUCTURE_FILE));
        // (the same object, so the numbers in it are written as they were read)
        old.from_scheme = false;
        values.structure = old;
        await this.saveCompound(c);
    }
    /** Copy a file into the compound's folder (spectra/ or files/), under a name no file there has; gives the name used. */
    async addAttachment(c, subdir, name, bytes) {
        this.checkWritable();
        this.checkThere(c, compoundName(c) || 'This compound');
        const clean = safeFilename(name);
        const named = (n) => { const { stem, ext } = newFilename(clean, n); return stem + ext; };
        let pick = named(1);
        for (let n = 2; await this.folder.exists(join(c.folder, subdir, pick)); n++)
            pick = named(n);
        await this.folder.writeBytes(join(c.folder, subdir, pick), bytes);
        return pick;
    }
    /** The path of a compound's attached file (a spectrum, an additional file). */
    attachmentPath(c, def, file) { return join(c.folder, def.subdir || 'files', file); }
    /**
     * Take a file off a compound's Spectra or Additional files: the file (and a pasted one's
     * original beside it) goes to the Trash with the values it had, as SI Assistant restores it.
     */
    async removeAttachment(c, def, file) {
        this.checkWritable();
        // (before the file is moved: a compound in the Trash, or from before the project was read again, keeps it)
        this.checkThere(c, compoundName(c) || 'This compound');
        const items = valuesOf(c)[def.key];
        if (!Array.isArray(items))
            return;
        const item = items.find((i) => isObj(i) && i.file === file);
        if (!item)
            return;
        const path = this.attachmentPath(c, def, file);
        // (an entry of a hand-edited or damaged file that names no file, or a folder: only the entry goes, never the folder)
        if (!isFileName(file)) {
            items.splice(items.indexOf(item), 1);
            await this.saveCompound(c);
            return;
        }
        // The original kept for this file is the one its entry names. An entry that names none (an older
        // one) has the .cdxml or .emf of its own stem, unless that file is another entry's file or original:
        // "1H.pdf" never takes "1H.emf", the original of "1H.svg", to the Trash with it.
        const original = str(item.original);
        let originals;
        if (original)
            originals = original !== file && isFileName(original) ? [this.attachmentPath(c, def, original)].filter((x) => x !== path) : [];
        else {
            const used = new Set();
            for (const v of Object.values(valuesOf(c))) {
                if (!Array.isArray(v))
                    continue;
                for (const other of v)
                    if (isObj(other) && other !== item) {
                        used.add(str(other.file).toLowerCase());
                        used.add(str(other.original).toLowerCase());
                    }
            }
            const stem = file.replace(/\.[^./]+$/, '');
            originals = stem !== file ? [`${stem}.cdxml`, `${stem}.emf`].filter((x) => x !== file && !used.has(x.toLowerCase())).map((x) => this.attachmentPath(c, def, x)) : [];
        }
        await this.moveToTrash([path, ...originals], 'compound_file', file, { compound_id: c.id, field_key: def.key, item: nameOf(path), item_values: cloneJson(item), compound_name: compoundName(c) });
        items.splice(items.indexOf(item), 1);
        this.forgetUndrawnPages(c.id, { field: def.key, file });
        await this.saveCompound(c);
    }
    // ---- Store additional files and folders: in the compound's private/ folder, listed in private_files (never printed)
    /** Copy a file into the compound's private/ folder and list it (as SI Assistant does: file, kind, note); gives the name used. */
    async addPrivateFile(c, name, bytes) {
        const pick = await this.addAttachment(c, PRIVATE_DIR, name, bytes);
        const values = valuesOf(c);
        const items = Array.isArray(values.private_files) ? values.private_files : (values.private_files = []);
        items.push({ file: pick, kind: 'file', note: '' });
        await this.saveCompound(c);
        return pick;
    }
    /** A stored file's (or folder's) note. */
    async setPrivateNote(c, name, note) {
        this.checkWritable();
        const items = valuesOf(c).private_files;
        const item = Array.isArray(items) ? items.find((i) => isObj(i) && i.file === name) : undefined;
        if (!item || str(item.note) === note)
            return;
        item.note = note;
        await this.saveCompound(c);
    }
    /** Move a stored file or folder to the Trash and take it off the list. */
    async removePrivateItem(c, name) {
        this.checkWritable();
        this.checkThere(c, compoundName(c) || 'This compound');
        const items = valuesOf(c).private_files;
        if (!Array.isArray(items))
            return;
        // (a plain name only: a hand-edited "../structure.mol" never leaves private/)
        const item = items.find((i) => isObj(i) && i.file === name && /^[^/\\]+$/.test(name) && !/^\.\.?$/.test(name));
        if (!item)
            return;
        const path = join(c.folder, PRIVATE_DIR, name);
        if (await this.folder.exists(path))
            await this.moveToTrash([path], 'compound_file', name, { compound_id: c.id, field_key: 'private_files', item: name, item_values: cloneJson(item), compound_name: compoundName(c) });
        items.splice(items.indexOf(item), 1);
        await this.saveCompound(c);
    }
    // ---- HRMS report files (§13n.3): in the compound's hrms/ folder, listed in hrms.reports
    /** The HRMS field's value, made when there is none (a hand-edited one that isn't an object too). */
    hrmsValue(c) {
        const values = valuesOf(c);
        if (!isObj(values.hrms))
            values.hrms = emptyValue(fieldDef({ key: 'hrms' })) ?? {};
        return values.hrms;
    }
    /** Copy an instrument's report file into hrms/ and list it (not saved: `then` may fill Found first, in the same save). */
    async addHrmsReport(c, name, bytes, then) {
        const pick = await this.addAttachment(c, 'hrms', name, bytes);
        const value = this.hrmsValue(c);
        const items = Array.isArray(value.reports) ? value.reports : (value.reports = []);
        items.push({ file: pick, kind: 'file' });
        if (then)
            await then();
        await this.saveCompound(c);
        return pick;
    }
    /** Move a report file (or folder) to the Trash and take it off the list; `then` may fill or clear Found, in the same save. */
    async removeHrmsReport(c, name, then) {
        this.checkWritable();
        this.checkThere(c, compoundName(c) || 'This compound');
        const value = this.hrmsValue(c);
        const items = Array.isArray(value.reports) ? value.reports : [];
        const item = items.find((i) => isObj(i) && i.file === name && /^[^/\\]+$/.test(name) && !/^\.\.?$/.test(name));
        if (!item)
            return;
        const path = join(c.folder, 'hrms', name);
        await this.moveToTrash([path], 'compound_file', name, { compound_id: c.id, field_key: 'hrms_reports', item: name, item_values: cloneJson(item), compound_name: compoundName(c) });
        items.splice(items.indexOf(item), 1);
        if (!items.length)
            delete value.reports;
        this.forgetUndrawnPages(c.id, { field: 'hrms', file: name });
        if (then)
            await then();
        await this.saveCompound(c);
    }
    /** Print this compound's HRMS reports (true), not (false), or as the Spectra section says (null). */
    async setHrmsPrint(c, on) {
        this.checkWritable();
        const value = this.hrmsValue(c);
        if (on === null)
            delete value.print_reports;
        else
            value.print_reports = on;
        await this.saveCompound(c);
    }
    /** Whether a field counts as filled in. */
    fieldFilled(c, def) {
        if (def.key === 'procedure' && this.compoundGp(c))
            return true; // "Prepared according to General Procedure A…"
        if (def.kind === 'richtext' || def.kind === 'notes')
            return isFilled(def, null, this.compoundText(c, def.key));
        if (def.kind === 'structure')
            return this.hasStructure(c);
        return isFilled(def, valuesOf(c)[def.key]);
    }
    /** Required fields filled, required fields in all, and the names of those missing. A required field the page doesn't have isn't counted. */
    completion(c) {
        const s = this.section(c.sectionId);
        const required = new Set(defaultFieldsOf(s).filter((e) => e.required).map((e) => e.key));
        const missing = [];
        let total = 0;
        for (const e of fieldsOf(c)) {
            const def = fieldDef(e);
            if (!def || !required.has(def.key))
                continue;
            total++;
            if (!this.fieldFilled(c, def))
                missing.push(def.label);
        }
        return { filled: total - missing.length, total, missing };
    }
    /** Every value one part of a field has on the project's compounds (for drop-downs that learn). */
    usedPartValues(fieldKey, part) {
        const out = [];
        for (const c of this.compounds) {
            if (!fieldKeys(c).includes(fieldKey))
                continue;
            const v = valuesOf(c)[fieldKey];
            if (isObj(v))
                out.push(partText(v[part]));
        }
        return out;
    }
    /** The list a compound sits in (its section's pages, or its scheme page's compounds), with the section and the scheme page (null: none) whose file keeps that order. */
    containerOf(sectionId, schemeId) {
        const section = this.dataSection(sectionId);
        if (!schemeId)
            return { list: section.items, section, scheme: null };
        const scheme = this.scheme(schemeId);
        if (scheme.sectionId !== section.id)
            throw new SiProjectError('That scheme page is in a different section.');
        return { list: scheme.children, section, scheme };
    }
    async saveContainer(where) {
        if (where.scheme)
            await this.saveScheme(where.scheme);
        else
            await this.saveSection(where.section);
    }
    /** [section id, scheme page id or null, index among the compounds there] of a compound. */
    position(c) {
        return [c.sectionId, c.schemeId, this.containerOf(c.sectionId, c.schemeId).list.indexOf(c)];
    }
    /**
     * Move a compound to `index` of a Data section, or of a scheme page in it (`schemeId`), within
     * and between sections and scheme pages (SI Assistant's move_compound). A compound leaving a
     * scheme page leaves a copy of its structure and picture in the box that showed it; a scheme
     * page's compounds stay in the order of their boxes.
     */
    moveCompound(id, sectionId, index, schemeId = null) { return this.exclusive(() => this.moveCompoundNow(id, sectionId, index, schemeId)); }
    async moveCompoundNow(id, sectionId, index, schemeId = null) {
        this.checkWritable();
        const c = this.compound(id);
        const src = this.containerOf(c.sectionId, c.schemeId);
        const dst = this.containerOf(sectionId, schemeId);
        const E = await import('./scheme-edit');
        const at = src.list.indexOf(c);
        if (at < 0)
            throw new SiProjectError('That compound is no longer where it was: nothing was moved.');
        // (the folder moves first: when it can't, the scheme page's box is left as it was)
        const was = c.folder;
        let moved = false;
        const [srcList, dstList] = [[...src.list], [...dst.list]];
        /** The compound out of the list it was in and into the other, with the section and scheme page it says it is in. */
        const place = () => {
            const i = src.list.indexOf(c);
            if (i >= 0)
                src.list.splice(i, 1);
            c.sectionId = dst.section.id;
            c.schemeId = dst.scheme?.id ?? null;
            if (!dst.list.includes(c))
                dst.list.splice(Math.max(0, Math.min(index, dst.list.length)), 0, c);
            if (dst.scheme)
                E.syncChildren(dst.scheme);
        };
        const [sectionWas, schemeWas] = [c.sectionId, c.schemeId];
        const editorWas = src.scheme ? cloneJson(src.scheme.data.editor) : undefined;
        const copies = [];
        if (src.section !== dst.section) {
            // (another section: its folder moves into that section's compounds folder)
            const dest = await this.freeFolder(join(dst.section.folder, COMPOUNDS_DIR), nameOf(c.folder));
            await this.folder.move(c.folder, dest);
            this.renameKnown(c.folder, dest);
            c.folder = dest;
            moved = true;
        }
        // (the boxes' own files from before go to the Trash only once all is saved: `after`)
        const after = [];
        let srcSaved = false;
        try {
            if (src.scheme && src.scheme !== dst.scheme)
                copies.push(...await E.compoundLeaving(this, src.scheme, c.id, false, after));
            if (src.list === dst.list && index > at)
                index--;
            place();
            if (src.list !== dst.list) {
                await this.saveContainer(src);
                srcSaved = true;
            }
            await this.saveContainer(dst);
        }
        catch (e) {
            // (a save failed: the compound goes back where it was, in the folder and in both lists, and the
            // page it left, when that was saved already, is saved with it again)
            const why = e instanceof Error ? e.message : String(e);
            const who = compoundName(c) ? `“${compoundName(c)}”` : 'The compound';
            const pageOf = (x) => (x.scheme ? `the scheme page “${str(x.scheme.data.name) || 'Scheme'}” of “${x.section.name}”` : `“${x.section.name}”`);
            const saved = (x) => this.saveContainer(x).then(() => true, () => false);
            if (moved) {
                if (await this.folder.move(c.folder, was).then(() => true, () => false)) {
                    this.renameKnown(c.folder, was);
                    c.folder = was;
                }
                else {
                    // (its folder can't come back: it is shown where its files are, in the section it was moved to, and both pages are saved so if they can be)
                    // (its box takes its copy while the page still has the compound; when that can't be written, the page is left as it was, on disk too)
                    const copied = !src.scheme || await E.compoundLeaving(this, src.scheme, c.id, false, []).then(() => true, () => false);
                    place();
                    const both = [!copied || await saved(src), await saved(dst)].every(Boolean);
                    throw new SiProjectError(`${who} is in ${pageOf(dst)} now, but the move could not be finished (${why}) and its files could not be moved back.${copied ? '' : ` Its structure could not be copied to ${pageOf(src)}, which was left as it was: move the compound back there to show it again.`}${both ? '' : ' Its place there is not saved yet: it is saved with the next change to that page, so make one before you close the project.'}`);
                }
            }
            c.sectionId = sectionWas;
            c.schemeId = schemeWas;
            for (const [list, had] of [[src.list, srcList], [dst.list, dstList]]) {
                list.length = 0;
                for (const x of had)
                    list.push(x);
            }
            if (src.scheme) {
                if (editorWas === undefined)
                    delete src.scheme.data.editor;
                else
                    src.scheme.data.editor = editorWas;
            }
            if (srcSaved && !(await saved(src))) {
                // (the file of the page it left still names the copies made for its box: they stay there)
                throw new SiProjectError(`${who} was not moved (${why}): it is still in ${pageOf(src)}. That page could not be saved again with it, though: it is saved with the next change to that page, so make one before you close the project.`);
            }
            for (const x of copies)
                await this.setAside(x).catch(() => { });
            throw e;
        }
        await E.runAfter(this, after);
    }
    /** A compound page made a scheme page (Change to Reaction Scheme…): the new scheme page takes its place, with the compound as the product of its one step (its data and ID kept). */
    convertToScheme(id) { return this.exclusive(() => this.convertToSchemeNow(id)); }
    async convertToSchemeNow(id) {
        this.checkWritable();
        const c = this.compound(id);
        if (c.schemeId)
            throw new SiProjectError('This compound is already part of a scheme page.');
        const [sectionId, , index] = this.position(c);
        const name = compoundName(c);
        const k = await this.addSchemeNow(sectionId, index, name ? `Scheme: ${name}` : '');
        await this.moveCompoundNow(c.id, sectionId, 0, k.id);
        (await import('./scheme-edit')).startWithCompound(k, c);
        await this.saveScheme(k);
        return k;
    }
    /** Move a scheme page, with its compound pages, to `index` among the pages of a Data section. */
    moveScheme(id, sectionId, index) { return this.exclusive(() => this.moveSchemeNow(id, sectionId, index)); }
    async moveSchemeNow(id, sectionId, index) {
        this.checkWritable();
        const k = this.scheme(id);
        const from = this.section(k.sectionId);
        const to = this.dataSection(sectionId);
        const at = from.items.indexOf(k);
        if (at < 0)
            throw new SiProjectError('That scheme page is no longer where it was: nothing was moved.');
        if (to === from) {
            from.items.splice(at, 1);
            if (index > at)
                index--;
            to.items.splice(Math.max(0, Math.min(index, to.items.length)), 0, k);
            await this.saveSection(to);
            return;
        }
        // its folder and its compounds' folders move together; any that can't is put back
        const moves = [];
        const base = join(to.folder, COMPOUNDS_DIR);
        try {
            for (const f of [k.folder, ...k.children.map((c) => c.folder)]) {
                const dest = await this.freeFolder(base, nameOf(f));
                await this.folder.move(f, dest);
                moves.push([f, dest]);
            }
        }
        catch (e) {
            for (const [a, b] of moves.reverse())
                await this.folder.move(b, a).catch(() => { });
            throw new SiProjectError(`“${str(k.data.name)}” could not be moved, so nothing was changed. A file in it is probably open in another program or being synced. (${e instanceof Error ? e.message : String(e)})`);
        }
        const [[, kDest], ...rest] = moves;
        this.renameKnown(k.folder, kDest);
        k.folder = kDest;
        k.sectionId = to.id;
        k.children.forEach((c, i) => { this.renameKnown(c.folder, rest[i][1]); c.folder = rest[i][1]; c.sectionId = to.id; });
        from.items.splice(at, 1);
        to.items.splice(Math.max(0, Math.min(index, to.items.length)), 0, k);
        await this.saveSection(from);
        await this.saveSection(to);
    }
    async freeFolder(parent, name) {
        let dest = join(parent, name);
        for (let n = 2; await this.folder.exists(dest); n++)
            dest = join(parent, `${name} (${n})`);
        return dest;
    }
    renameKnown(from, to) {
        const re = (m) => {
            for (const k of [...m.keys()]) {
                if (!k.startsWith(from + '/'))
                    continue;
                const nk = to + k.slice(from.length);
                if (m instanceof Map) {
                    m.set(nk, m.get(k));
                    m.delete(k);
                }
                else {
                    m.delete(k);
                    m.add(nk);
                }
            }
        };
        re(this.texts);
        re(this.present);
        // (an unreadable text file moved with its compound stays never written over; kept in lower case)
        const lf = from.toLowerCase() + '/';
        for (const k of [...this.unreadTexts])
            if (k.startsWith(lf)) {
                this.unreadTexts.delete(k);
                this.unreadTexts.add((to + k.slice(lf.length - 1)).toLowerCase());
            }
    }
    /**
     * Move a compound to the project's Trash (trash/<when>-<id>/), in the form SI Assistant's
     * Trash shows and restores.
     */
    deleteCompound(id) { return this.exclusive(() => this.deleteCompoundNow(id)); }
    async deleteCompoundNow(id) {
        this.checkWritable();
        const c = this.compound(id);
        const where = this.containerOf(c.sectionId, c.schemeId);
        const s = where.section, k = where.scheme;
        const index = where.list.indexOf(c);
        if (index < 0)
            throw new SiProjectError('That compound is no longer where it was: nothing was deleted.');
        const now = new Date();
        const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}-`;
        const entry = join(TRASH_DIR, stamp + newId('t').slice(2));
        const info = {
            kind: 'compound', name: compoundName(c) || 'unnamed compound', item: nameOf(c.folder), deleted_at: localIso(now), deleted_by: this.byName,
            compound_id: c.id, section_id: s.id, section_name: s.name, scheme_id: k?.id ?? '', original_index: index,
        };
        // A scheme page's box that showed it keeps a copy of its structure and picture.
        const editorBefore = k ? cloneJson(k.data.editor) : undefined;
        // (the box's own files from before go to the Trash only once the compound has: `after`)
        const after = [];
        const copies = k ? await (await import('./scheme-edit')).compoundLeaving(this, k, c.id, false, after) : [];
        const putBack = async () => {
            where.list.splice(index, 0, c);
            if (k) {
                k.data.editor = editorBefore;
                for (const f of copies)
                    await this.setAside(f).catch(() => { });
            }
            await this.saveContainer(where).catch(() => { });
        };
        // the order without it is saved first: if that can't be written, nothing has changed
        where.list.splice(index, 1);
        try {
            await this.saveContainer(where);
        }
        catch (e) {
            await putBack();
            throw e;
        }
        const inTrash = join(entry, nameOf(c.folder));
        try {
            await this.writeJson(join(entry, 'entry.json'), { ...info, pending: true });
            await this.folder.move(c.folder, inTrash);
            await this.writeJson(join(entry, 'entry.json'), info);
        }
        catch (e) {
            // (moved already, and only its description could not be finished: it comes back first)
            if (await this.folder.exists(inTrash).catch(() => false))
                await this.folder.move(inTrash, c.folder).catch(() => { });
            await this.dropEntry(entry);
            await putBack();
            throw new SiProjectError(`“${info.name}” could not be moved to the Trash, so nothing was deleted. A file in it is probably open in another program or being synced: close it and try again. (${e instanceof Error ? e.message : String(e)})`);
        }
        this.renameKnown(c.folder, inTrash);
        this.gone.add(c);
        if (after.length)
            await (await import('./scheme-edit')).runAfter(this, after);
        // its X-ray structures stay in the project, in the tree after its section
        await this.freeAnchored([c.id], s).catch(() => { });
    }
    // ---------------------------------------------------------------- references
    reference(id) { return this.references.find((r) => r.id === id); }
    /** Add a reference (from My Library, or typed): it gets an id of its own; one already there with the same DOI is used instead. */
    async addReference(ref) {
        this.checkWritable();
        if (this.referencesHeld)
            throw new SiProjectError(this.referencesHeld);
        const doi = str(ref.doi).trim().toLowerCase();
        const same = doi ? this.references.find((r) => str(r.doi).trim().toLowerCase() === doi) : undefined;
        if (same)
            return str(same.id);
        const id = newId('r');
        this.references.push({ ...ref, id });
        try {
            await this.saveReferences();
        }
        catch (e) {
            this.references.pop();
            throw e;
        }
        return id;
    }
    /** Change a reference (its id stays, so its citations still point to it). */
    async updateReference(ref) {
        this.checkWritable();
        const before = [...this.references];
        const i = this.references.findIndex((r) => r.id === ref.id);
        if (i >= 0)
            this.references[i] = { ...ref };
        else
            this.references.push({ ...ref });
        try {
            await this.saveReferences();
        }
        catch (e) {
            this.references.splice(0, this.references.length, ...before);
            throw e;
        }
    }
    /** Take a reference off the list; citations of it stay in the text and are flagged, as SI Assistant does. */
    async deleteReference(id) {
        this.checkWritable();
        const before = [...this.references];
        this.references.splice(0, this.references.length, ...before.filter((r) => r.id !== id));
        try {
            await this.saveReferences();
        }
        catch (e) {
            this.references.splice(0, this.references.length, ...before);
            throw e;
        }
    }
    /**
     * Where each reference is cited: compounds (by id: their values and printed texts, procedure, SI
     * text…; never their private notes), and texts (General Information, the cover page, sections, their
     * tables, general procedures and their compound sentences, schemes' conditions and labels), the
     * places the SI prints and the Warnings read.
     */
    async referenceUses() {
        const out = new Map();
        const at = (id) => { let u = out.get(id); if (!u)
            out.set(id, (u = { compounds: [], texts: [] })); return u; };
        const ids = (text) => [...text.matchAll(/@cite\{([^}]*)\}/g)].flatMap((m) => m[1].split(',').map((x) => x.trim()).filter(Boolean));
        for (const c of this.compounds) {
            const v = valuesOf(c);
            // (only the fields on the page: a field taken off isn't printed, so what it cites isn't cited)
            const on = new Set(fieldKeys(c));
            const found = new Set(ids(JSON.stringify(Object.fromEntries(Object.entries(v).filter(([k]) => on.has(k))))));
            for (const e of fieldsOf(c)) {
                const def = fieldDef(e);
                if (def?.kind === 'richtext')
                    for (const r of ids(this.compoundText(c, def.key)))
                        found.add(r);
            }
            const refs = on.has('references') && isObj(v.references) && Array.isArray(v.references.refs) ? v.references.refs.map(String) : [];
            for (const r of refs)
                found.add(r);
            for (const r of found)
                at(r).compounds.push(c.id);
        }
        // (read when needed: the Warnings' list of texts, which imports this module's types)
        const { otherTexts } = await import('./project-warnings');
        for (const t of await otherTexts(this)) {
            const name = t.kind === 'front' && t.owner === 'cover' ? 'the cover page'
                : (t.kind === 'front' || t.kind === 'table') && t.owner === 'general' ? textBlockName(this.settings)
                    : t.kind === 'section' || t.kind === 'table' ? (this.sections.find((s) => s.id === t.owner) ?? [...this.anchored.values()].flat().find((s) => s.id === t.owner))?.name ?? t.where
                        : t.kind === 'gp' || t.kind === 'gp_sentence' ? str(this.generalProcedure(t.owner)?.gp.name) || 'a general procedure'
                            : t.where;
            for (const r of new Set(ids(t.text))) {
                const u = at(r);
                if (!u.texts.includes(name))
                    u.texts.push(name);
            }
        }
        return out;
    }
    // ---------------------------------------------------------------- lock
    /** Who has the project open now, as its .lock says (null: nobody). */
    async currentLock() {
        const got = await this.readJson(LOCK_FILE);
        if (!got.ok)
            return { user: 'unknown user', computer: 'unknown computer', opened_at: '', session: '' };
        if (!isObj(got.data))
            return null;
        const d = got.data;
        return { user: str(d.user) || 'unknown user', computer: str(d.computer) || 'unknown computer', opened_at: str(d.opened_at), session: str(d.session) };
    }
    /** Claim the project (another copy of the program then opens it read-only, saying who has it). */
    async acquireLock(user, computer) {
        const b = new Uint8Array(8);
        crypto.getRandomValues(b);
        this.lock = { user, computer: computer || 'unknown computer', opened_at: localIso(new Date()), session: [...b].map((x) => x.toString(16).padStart(2, '0')).join('') };
        await this.writeJson(LOCK_FILE, this.lock);
    }
    /** Whether the lock is still ours (someone may have taken the project over from another computer). */
    async lockStillOurs() {
        if (!this.lock)
            return false;
        const now = await this.currentLock();
        return !!now && now.session === this.lock.session;
    }
    /** Let go of the project: the lock goes, if it is still ours. */
    async release() {
        if (!this.lock)
            return;
        if (await this.lockStillOurs().catch(() => false))
            await this.folder.remove(LOCK_FILE).catch(() => { });
        this.lock = null;
    }
}
const pad = (n) => String(n).padStart(2, '0');
/** "2026-11-17T09:41:05": local time to the second, as SI Assistant writes times. */
export function localIso(d) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
/** What each kind of field stores in compound.json's values (other kinds are left alone). */
const VALUE_TYPES = { parts: 'dict', citations: 'dict', structure: 'dict', nmr: 'list', attachments: 'list', private: 'list' };
/**
 * compound.json with values of the wrong kind (a hand edit) made usable in memory. As in SI
 * Assistant, such a value is never thrown away: it is kept in the file as "<key> (could not
 * be read)", and the page shows the field empty.
 */
function cleanCompound(data, where, warnings) {
    const aside = (holder, key) => {
        const v = holder[key];
        delete holder[key];
        if (v === null || v === undefined)
            return;
        holder[`${key} (could not be read)`] = v;
        warnings.push(`${where}: “${key}” is not in the expected form, so it is ignored. It is kept in the file as “${key} (could not be read)”.`);
    };
    for (const k of ['values', 'flags', 'dismissed'])
        if (k in data && !isObj(data[k]))
            aside(data, k);
    if ('fields' in data) {
        const f = data.fields;
        const good = Array.isArray(f) ? f.filter((e) => isObj(e) && typeof e.key === 'string') : null;
        if (!good || good.length !== f.length) {
            aside(data, 'fields');
            if (good)
                data.fields = good;
        }
    }
    const values = data.values;
    if (!isObj(values))
        return;
    for (const [key, v] of Object.entries(values)) {
        const entry = (Array.isArray(data.fields) ? data.fields : []).find((e) => e.key === key);
        const def = fieldDef(entry ?? { key });
        if (!def || v === null)
            continue;
        const want = key === 'procedure' ? 'dict' : VALUE_TYPES[def.kind];
        if (!want)
            continue;
        if (want === 'dict' && (typeof v === 'string' || typeof v === 'number') && def.kind === 'parts' && def.parts?.some((p) => p.key === 'text'))
            values[key] = { text: String(v) };
        else if (want === 'dict' ? !isObj(v) : !Array.isArray(v))
            aside(values, key);
        else if (want === 'list' && !v.every(isObj)) {
            aside(values, key);
            values[key] = v.filter(isObj);
        }
    }
}
