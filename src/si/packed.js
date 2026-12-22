// SI projects kept as one file (.chemsi): a zip of the project folder, as a .docx is a zip of
// Word's parts. Inside is exactly the folder Chem SI Assistant uses, so renaming the file to
// .zip and unzipping it gives that folder back, and a zip of a project folder (an SI Assistant
// snapshot) opens too.
//
// While one is open, Chemweave works in a copy unpacked into its own data folder (the desktop
// app: src-tauri/src/si_file.rs), so editing is as quick as in a folder project; Save packs that
// copy back into the file. `ChangeCounter` wraps the copy's folder to tell when there are changes
// not saved to the file yet. The copy is kept until the project closes, so after a crash its
// changes can be recovered (`source.json` beside it says which file it came from).
import { isSnapshotDocx } from './snapshot-docx';
import { fitName, splitRename, windowsSafeName } from './ids';
/** The extension of an SI project file. */
export const SI_FILE_EXT = 'chemsi';
/** Files that open as SI projects: the project file, and a zip of a project's folder. */
export const SI_OPEN_EXTS = [SI_FILE_EXT, 'zip'];
/** Whether a path names an SI project file (rather than a project folder). */
export function isSiFile(path) {
    const ext = /\.([^./\\]+)$/.exec(path)?.[1]?.toLowerCase() ?? '';
    return SI_OPEN_EXTS.includes(ext);
}
/** The file's name without its folder or extension. */
export function siFileStem(path) {
    const name = path.replace(/\\/g, '/').split('/').pop() ?? '';
    return name.replace(/\.[^.]+$/, '') || 'SI Project';
}
/** `path` with the project file's extension (a .zip opened is saved as a .chemsi beside it). */
export function asSiFile(path) {
    return /\.chemsi$/i.test(path) ? path : path.replace(/\.zip$/i, '') + '.' + SI_FILE_EXT;
}
/**
 * Changes that leave the project as it was saved: the lock, Chemweave's own working files in
 * build/, the manuscript check's cache, and the Word snapshot (made again from the project).
 */
export function unsavedChange(rel) {
    const r = rel.replace(/\\/g, '/').replace(/^\/+/, '');
    return !/^(\.lock$|build(\/|$)|manuscript\/check\.json$)/.test(r) && !isSnapshotDocx(r);
}
/** What the project file leaves out of the names at the project folder's top: the Word snapshot (made again from the project). */
export function packSkips(names) {
    return names.filter((n) => isSnapshotDocx(n));
}
/**
 * A project folder that counts its changes, so the tab knows when there are some not saved to
 * the project file yet. `changes` goes up with each; `saved` is what it was at the last save.
 */
export class ChangeCounter {
    inner;
    changes = 0;
    saved = 0;
    onChange = null;
    constructor(inner) {
        this.inner = inner;
    }
    get where() { return this.inner.where; }
    get beforeChange() { return this.inner.beforeChange; }
    set beforeChange(f) { this.inner.beforeChange = f; }
    /** Whether there are changes not in the project file yet. */
    get dirty() { return this.changes !== this.saved; }
    changed(rel) {
        if (!unsavedChange(rel))
            return;
        this.changes++;
        this.onChange?.();
    }
    readText(rel) { return this.inner.readText(rel); }
    readBytes(rel) { return this.inner.readBytes(rel); }
    readOrLink(rel) { return this.inner.readOrLink?.(rel) ?? this.inner.readBytes(rel); }
    exists(rel) { return this.inner.exists(rel); }
    list(rel, extensions) { return this.inner.list(rel, extensions); }
    entries(rel, opts) { return this.inner.entries(rel, opts); }
    remove(rel) { return this.inner.remove(rel); }
    keepHiddenCopy(from, to) { return this.inner.keepHiddenCopy?.(from, to) ?? Promise.resolve(); }
    async writeText(rel, text) {
        try {
            await this.inner.writeText(rel, text);
        }
        finally {
            this.changed(rel);
        }
    }
    async writeBytes(rel, bytes) {
        try {
            await this.inner.writeBytes(rel, bytes);
        }
        finally {
            this.changed(rel);
        }
    }
    async move(from, to) {
        try {
            await this.inner.move(from, to);
        }
        finally {
            this.changed(unsavedChange(from) ? from : to);
        }
    }
    async removeTrash(rel) {
        try {
            await this.inner.removeTrash(rel);
        }
        finally {
            this.changed(rel);
        }
    }
}
/** The change counter under a project's folder (under its Undo history), if it is a project file's. */
export function counterOf(folder) {
    let f = folder;
    for (let i = 0; f && i < 4; i++) {
        if (f instanceof ChangeCounter)
            return f;
        f = f.inner;
    }
    return null;
}
/** What was renamed, a renamed folder once, with its files counted, and not again for each file in it whose own name was kept. */
function renamedItems(renamed) {
    const folders = new Map();
    const out = new Set();
    for (const r of renamed) {
        const paths = splitRename(r);
        // (an empty folder's own note: "AUX/ → _AUX/")
        const empty = !!paths && paths[0].endsWith('/') && paths[1].endsWith('/');
        const from = (paths?.[0] ?? r).replace(/\/$/, '').split('/'), to = (paths?.[1] ?? r).replace(/\/$/, '').split('/');
        const last = from.length - 1;
        if (!paths || from.length !== to.length) {
            out.add({ folder: false, shown: r, was: from[last], now: to[to.length - 1], files: 0 });
            continue;
        }
        let deepest = null;
        for (let d = 0; d < (empty ? from.length : last); d++) {
            if (from[d] === to[d])
                continue;
            const shown = `${from.slice(0, d + 1).join('/')}/ → ${to.slice(0, d + 1).join('/')}/`;
            const f = folders.get(shown) ?? { folder: true, shown, was: from[d], now: to[d], files: 0 };
            folders.set(shown, f);
            if (!empty)
                f.files++;
            deepest = f;
        }
        if (!empty && from[last] !== to[last])
            out.add({ folder: false, shown: r, was: from[last], now: to[last], files: 0 });
        else if (deepest)
            out.add(deepest);
    }
    return [...out];
}
/** The note for files and folders renamed as an SI project was opened (Windows-unsafe names, or names shared with another file or folder). */
export function renamedNote(renamed) {
    const items = renamedItems(renamed);
    const one = items.length === 1;
    const list = items.map((x) => (x.files > 1 ? `${x.shown} (${x.files} files)` : x.shown));
    const shown = list.slice(0, 3).join(', ') + (list.length > 3 ? ` and ${list.length - 3} more` : '');
    const bytes = (s) => new TextEncoder().encode(s).length;
    let unsafe = 0, long = 0;
    for (const { was, now } of items) {
        // (a name too long for Windows, cut to fit, is one Windows can't use too)
        if (fitName(windowsSafeName(was)) !== was)
            unsafe++;
        // (one Windows can use, in letters of several bytes each, cut for this computer's disk: si_file.rs
        // fit_disk; one still that long after it was renamed was not cut, so it was renamed for another reason)
        else if (bytes(was) > 255 && bytes(now) <= 255)
            long++;
    }
    const count = (n, what) => (n ? [n === 1 ? `a ${what}` : `${n} ${what}s`] : []);
    const folders = items.filter((x) => x.folder).length;
    const what = [...count(folders, 'folder'), ...count(items.length - folders, 'file')].join(' and ');
    const subject = `${what.charAt(0).toUpperCase()}${what.slice(1)} in this project`;
    const names = one ? 'has a name' : 'have names';
    const reason = unsafe === items.length ? `${subject} ${names} Windows can't use`
        : long === items.length ? `${subject} ${names} too long for this computer`
            : unsafe + long === 0
                ? `${subject} ${one ? 'shares a name' : 'share names'} with ${one ? 'another file or folder' : 'other files or folders'} in the project file`
                : `${subject} have names that could not be kept as they were (names Windows can't use${long ? ', names too long for this computer,' : ','} or names shared with another file or folder)`;
    return `${reason}, so ${one ? 'it was' : 'they were'} renamed: ${shown}. Anything in the project that names ${one ? 'it' : 'them'} by the old name won't find ${one ? 'it' : 'them'}, and saving keeps the new ${one ? 'name' : 'names'}.`;
}
/** The desktop app's side of project files (src-tauri/src/si_file.rs). */
export class SiFiles {
    invoke;
    constructor(invoke) {
        this.invoke = invoke;
    }
    /** Unpack a project file into a new working copy. */
    unpack(file) { return this.invoke('si_unpack', { file }); }
    /** A new, empty working folder for a project not saved as a file yet, its folder named `name`. */
    fresh(name) { return this.invoke('si_new_working', { name }); }
    /** Pack a project folder into `file` (written beside it, then put in its place). Its size in bytes. */
    pack(root, file, skip = [], token) { return this.invoke('si_pack', { root, file, skip, token }); }
    /** Stop the pack made under `token` before it replaces its file (Don't Save chosen while an AutoSave packed). */
    cancelPack(token) { return this.invoke('si_pack_cancel', { token }); }
    /** Delete a working copy (only ever one inside Chemweave's own working folder). */
    discard(w) { return this.invoke('si_discard_working', { working: w.working }); }
    /** Working copies left from before (a crash): for recovery. */
    leftOver() { return this.invoke('si_list_working'); }
    /** Note in the working copy which file it is (for recovery after a crash). */
    async note(w, src) {
        await this.invoke('write_text_file', { path: joinPath(w.working, 'source.json'), contents: JSON.stringify(src, null, 1) });
    }
    async source(working) {
        try {
            const got = JSON.parse(await this.invoke('read_text_file', { path: joinPath(working, 'source.json') }));
            const st = got.stamp && typeof got.stamp === 'object' && typeof got.stamp.modified === 'number' && typeof got.stamp.size === 'number' ? { modified: got.stamp.modified, size: got.stamp.size } : null;
            const renamed = Array.isArray(got.renamed) ? got.renamed.filter((x) => typeof x === 'string' && !!x) : undefined;
            return {
                file: typeof got.file === 'string' ? got.file : null, title: typeof got.title === 'string' ? got.title : '', opened: typeof got.opened === 'string' ? got.opened : '',
                // (only a note that says so in as many words has nothing unsaved: one without the word may hold the only copy of changes, and is offered)
                unsaved: got.unsaved !== false, stamp: st, root: typeof got.root === 'string' ? got.root : '',
                ...(renamed?.length ? { renamed } : {}),
            };
        }
        catch {
            return null;
        }
    }
}
/** How old a working copy with no project folder and no note may get before it is deleted at start. */
export const STRAY_COPY_DAYS = 14;
/**
 * What becomes of a working copy found at start: left alone (this run made it: it may be opening
 * now, or it is open), deleted (its note says nothing is unsaved: a linked document's read-only
 * copy, or a copy with every change saved), or offered back. A copy whose note is missing or
 * can't be read is offered rather than deleted: it may hold the only copy of changes. One whose
 * project folder isn't found can't be opened as a project, so it is left alone, unless its note
 * says everything in it was saved, or it has no note at all (an unpack cut short, most likely; a note that
 * doesn't say whether changes are unsaved is kept, as unsaved)
 * and its folder was last changed more than STRAY_COPY_DAYS ago (`now`, ms), so it isn't kept
 * forever. A note that says changes are unsaved keeps it, however old.
 */
export function recoveryAction(l, src, open, now = Date.now()) {
    if (l.mine || open.has(l.working))
        return 'skip';
    if (src && !src.unsaved)
        return 'discard';
    if (!l.root)
        return !src && l.modified > 0 && now - l.modified > STRAY_COPY_DAYS * 24 * 3600 * 1000 ? 'discard' : 'skip';
    return 'offer';
}
/** `dir` and a name, with the separator `dir` uses. */
export function joinPath(dir, name) {
    const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
    return dir.replace(/[\\/]+$/, '') + sep + name;
}
