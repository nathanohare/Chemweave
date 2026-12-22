// Recovery copies: every few minutes (File > Versions and Recovery > AutoSave and Recovery Options) each open tab with
// unsaved changes is copied to the app's own folder, with a small list of the tabs (the session's
// manifest) that the app rewrites every half minute while it runs. Closing the app normally
// deletes the copies. If the app stops without closing (a crash, a power cut, Windows restarting
// for updates), the copies stay and the next start offers to reopen them.
import { getText, getChecked, putText, keyPart } from './store';
/** A recovery copy's file in a session's folder, as Recovery.copy names it: tab-<id>.<ext>. */
const COPY_FILE = /^tab-(\d+)\.([a-z0-9]+)$/;
/**
 * A session made up from what its folder holds, for one whose list of tabs can't be read: one tab
 * for each copy, named "Recovered 1.cdxml" and so on (its own name and file are in the list), or
 * null when it holds no copies.
 */
export function rebuiltSession(session, files, listThere) {
    const copies = files.filter((f) => !f.folder && COPY_FILE.test(f.name)).sort((a, b) => a.modified - b.modified);
    if (!copies.length)
        return null;
    const tabs = copies.map((f, i) => {
        const [, id, ext] = COPY_FILE.exec(f.name);
        return { id: Number(id), name: `Recovered ${i + 1}.${ext}`, mode: '', path: null, stamp: null, file: f.name, copied: f.modified };
    });
    const last = Math.max(...copies.map((f) => f.modified));
    return { session, started: Math.min(...copies.map((f) => f.modified)), beat: last, tabs, rebuilt: listThere ? 'unreadable' : 'none' };
}
/** How often a running app says it is still running. */
export const BEAT_MS = 30_000;
/** A session that hasn't said so for this long has stopped. */
export const STALE_MS = 4 * BEAT_MS;
const FOLDER = 'recovery';
const MANIFEST = 'session.json';
/** Beside a list that couldn't be read: its copies were offered at a start already (Session.offered). */
const OFFERED = 'offered.json';
export function newSessionId(now = Date.now()) {
    return now.toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}
export function parseSession(text) {
    if (!text)
        return null;
    let r;
    try {
        r = JSON.parse(text);
    }
    catch {
        return null;
    }
    if (!r || typeof r !== 'object')
        return null;
    const o = r;
    if (typeof o.session !== 'string' || typeof o.beat !== 'number' || !Array.isArray(o.tabs))
        return null;
    const tabs = o.tabs.filter((t) => !!t && typeof t === 'object' && typeof t.file === 'string' && typeof t.name === 'string')
        .map((t) => ({ id: Number(t.id) || 0, name: t.name, mode: String(t.mode ?? ''), path: typeof t.path === 'string' ? t.path : null,
        stamp: t.stamp && typeof t.stamp.modified === 'number' && typeof t.stamp.size === 'number' ? { modified: t.stamp.modified, size: t.stamp.size } : null,
        file: keyPart(t.file), copied: Number(t.copied) || 0, ...(t.v3000 === true ? { v3000: true } : {}), ...(t.ketJson === true ? { ketJson: true } : {}) }));
    const locks = Array.isArray(o.locks) ? o.locks.filter((l) => typeof l === 'string') : [];
    return { session: o.session, started: typeof o.started === 'number' ? o.started : o.beat, beat: o.beat, offered: o.offered === true, tabs, ...(locks.length ? { locks } : {}), ...(o.held === true ? { held: true } : {}), ...(o.stopped === true ? { stopped: true } : {}) };
}
/** A tab's write flags (Copyable's v3000 and ketJson) as its list keeps them: only those set. */
const flagsOf = (t) => ({ ...(t.v3000 ? { v3000: true } : {}), ...(t.ketJson ? { ketJson: true } : {}) });
/** A session as its list is written (a made-up one's list then holds the names it was given). */
const withoutRebuilt = (s) => { const { rebuilt: _, ...rest } = s; return rest; };
export class Recovery {
    store;
    session;
    now;
    tabs = new Map();
    /** Each copied tab's token when it was copied. */
    tokens = new Map();
    locks = [];
    /** The tabs the last round of copies couldn't copy, and why (Keeper tells the person). */
    failed = new Map();
    started;
    busy = Promise.resolve();
    /**
     * Only one copy of the app can run at a time (the desktop app), so every other session has
     * stopped, however lately it wrote: ended from Task Manager and started again straight away.
     */
    oneCopy = false;
    /**
     * The sessions whose browser locks are held now (the web version, where the browser has Web
     * Locks), or null when that can't be told. A session that says it holds one and doesn't has
     * stopped, however lately it beat: the page was reloaded or closed a moment ago.
     */
    heldNow = null;
    /** This session holds its browser lock (written in its list, so other sessions go by the lock). */
    holdsLock = false;
    /** The next list written says this session is stopping (only that one: a later beat takes it back). */
    stopping = false;
    constructor(store, session = newSessionId(), now = Date.now) {
        this.store = store;
        this.session = session;
        this.now = now;
        this.started = now();
    }
    key(file) {
        return `${FOLDER}/${keyPart(this.session)}/${file}`;
    }
    /** One thing at a time, so a slow copy and a beat never write the manifest out of order. */
    serial(f) {
        const p = this.busy.then(f, f);
        this.busy = p.catch(() => { });
        return p;
    }
    /**
     * Copy the tabs with unsaved changes that changed since they were last copied, and delete the
     * copies of tabs that are saved or closed. Returns how many were copied.
     */
    copy(tabs) {
        return this.serial(async () => {
            let n = 0;
            const live = new Set();
            // one tab that can't be copied doesn't stop the others (its last copy, if any, stays)
            const failed = new Map(), held = new Map();
            for (const t of tabs) {
                if (!t.dirty)
                    continue;
                live.add(t.id);
                // (read now, just before it is copied; what it holds when the copy starts is what the copy is of)
                // (one that couldn't be copied before still couldn't)
                if (t.held) {
                    if (this.failed.has(t.id))
                        held.set(t.id, this.failed.get(t.id));
                    continue;
                }
                const token = t.token;
                const had = this.tabs.get(t.id);
                if (had && this.tokens.get(t.id) === token) {
                    // unchanged, but its name or file may have been changed by Save As
                    Object.assign(had, { name: t.name, path: t.path, stamp: t.stamp, mode: t.mode });
                    delete had.v3000;
                    delete had.ketJson;
                    Object.assign(had, flagsOf(t));
                    continue;
                }
                // (its name, file and how it is written, read together as the copy starts: a Save As while it is
                // made records the new name only with the next copy, of what the tab then holds)
                const meta = { name: t.name, mode: t.mode, path: t.path, stamp: t.stamp, ...flagsOf(t) };
                try {
                    const c = await t.copy();
                    const ext = /\.([A-Za-z0-9]+)$/.exec(c.name)?.[1] ?? 'bin';
                    const file = `tab-${t.id}.${ext.toLowerCase()}`;
                    await this.store.put(this.key(file), c.data);
                    if (had && had.file !== file)
                        await this.store.remove(this.key(had.file)).catch(() => { });
                    this.tabs.set(t.id, { id: t.id, ...meta, file, copied: this.now() });
                    this.tokens.set(t.id, token);
                    n++;
                }
                catch (e) {
                    failed.set(t.id, e);
                }
            }
            this.failed = new Map([...held, ...failed]);
            for (const [id, c] of [...this.tabs]) {
                if (live.has(id))
                    continue;
                await this.store.remove(this.key(c.file));
                this.tabs.delete(id);
                this.tokens.delete(id);
            }
            await this.writeManifest();
            // (said after the others are copied and the list is written)
            if (failed.size)
                throw failed.values().next().value;
            return n;
        });
    }
    /**
     * A tab's copy made already, as it is now (a tab reopened after an update from the copy kept
     * for it): it becomes the tab's recovery copy as it is, without being written out again from the
     * tab. `file` names the copy's kind by its extension.
     */
    adopt(t, file, data) {
        return this.serial(async () => {
            const ext = /\.([A-Za-z0-9]+)$/.exec(file)?.[1] ?? 'bin';
            const name = `tab-${t.id}.${ext.toLowerCase()}`;
            const had = this.tabs.get(t.id);
            await this.store.put(this.key(name), data);
            if (had && had.file !== name)
                await this.store.remove(this.key(had.file)).catch(() => { });
            this.tabs.set(t.id, { id: t.id, name: t.name, mode: t.mode, path: t.path, stamp: t.stamp, file: name, copied: this.now(), ...flagsOf(t) });
            this.tokens.set(t.id, t.token);
            await this.writeManifest();
        });
    }
    /** Say the app is still running (and keep the list of copies current). */
    beat() {
        return this.serial(() => this.writeManifest());
    }
    /** The lock files this app has beside open files now: written down at once, in case it stops without closing. */
    setLocks(paths) {
        const next = [...new Set(paths)].sort();
        if (next.join('\n') === this.locks.join('\n'))
            return this.busy.then(() => { });
        this.locks = next;
        return this.serial(() => this.writeManifest());
    }
    /**
     * Say this session is stopping (the page is about to reload): a start straight after offers its
     * copies even where browser locks can't tell. Should the page stay after all, its next beat
     * says it runs again.
     */
    stop() {
        return this.serial(() => { this.stopping = true; return this.writeManifest(); });
    }
    writeManifest() {
        const stopped = this.stopping;
        this.stopping = false;
        const s = { session: this.session, started: this.started, beat: this.now(), tabs: [...this.tabs.values()], ...(this.locks.length ? { locks: this.locks } : {}),
            ...(this.holdsLock ? { held: true } : {}), ...(stopped ? { stopped: true } : {}) };
        return putText(this.store, this.key(MANIFEST), JSON.stringify(s));
    }
    /** The app is closing normally: its copies aren't needed. */
    end() {
        return this.serial(async () => {
            this.tabs.clear();
            this.tokens.clear();
            this.locks = [];
            await this.store.remove(`${FOLDER}/${keyPart(this.session)}`);
        });
    }
    /** Whether a tab's copy holds it as it is now (its token when copied is this one). */
    copied(id, token) {
        return this.tabs.has(id) && this.tokens.get(id) === token;
    }
    /** How many tabs have copies now. */
    get count() {
        return this.tabs.size;
    }
    /**
     * Whether a session that last said it was running at `beat` still is. One that said it was
     * stopping has stopped; one that holds a browser lock runs exactly while the lock is held (when
     * the locks can be read); others go by their beat.
     */
    alive(s, now, held) {
        if (this.oneCopy || s.stopped)
            return false;
        if (s.held && held)
            return held.has(s.session);
        return now - s.beat < STALE_MS;
    }
    async held() {
        try {
            return (await this.heldNow?.()) ?? null;
        }
        catch {
            return null;
        }
    }
    /** Whether another session is running now (it said so lately). */
    async running(session) {
        if (session === this.session)
            return true;
        const s = parseSession(await getText(this.store, `${FOLDER}/${keyPart(session)}/${MANIFEST}`));
        return !!s && this.alive(s, this.now(), await this.held());
    }
    /** Lock files listed by sessions that stopped without closing (a crash, the app being ended from Task Manager). */
    async strayLocks() {
        const out = [];
        const now = this.now();
        const held = await this.held();
        for (const e of await this.store.list(FOLDER)) {
            if (!e.folder || e.name === keyPart(this.session))
                continue;
            const s = parseSession(await getText(this.store, `${FOLDER}/${e.name}/${MANIFEST}`));
            if (!s?.locks?.length || this.alive(s, now, held))
                continue;
            out.push({ session: s.session, paths: s.locks });
        }
        return out;
    }
    /**
     * Sessions that stopped without closing and left copies, newest first. Stopped sessions with
     * nothing left in them, and any older than `days`, are deleted on the way.
     */
    async leftOver(days) {
        const out = [];
        const now = this.now();
        const held = await this.held();
        for (const e of await this.store.list(FOLDER)) {
            if (!e.folder || e.name === keyPart(this.session))
                continue;
            const s = parseSession(await getText(this.store, `${FOLDER}/${e.name}/${MANIFEST}`).catch(() => null));
            if (s && this.alive(s, now, held))
                continue;
            // A copy is written before its manifest. Even a valid list can be one write behind.
            const inside = await this.store.list(`${FOLDER}/${e.name}`).catch(() => null);
            // (a folder that can't be listed just now is never deleted, but one older than `days` isn't offered)
            if (!inside) {
                if (s?.tabs.length && now - s.beat <= days * 86_400_000)
                    out.push(s);
                continue;
            }
            let last = s?.beat ?? inside.reduce((t, f) => Math.max(t, f.modified), e.modified);
            if (!s && this.alive({ session: e.name, beat: last }, now, held))
                continue;
            if (s) {
                const named = new Set(s.tabs.map((t) => t.file));
                const extra = rebuiltSession(e.name, inside.filter((f) => !named.has(f.name)), false);
                if (extra) {
                    s.tabs.push(...extra.tabs);
                    s.beat = last = Math.max(last, extra.beat);
                    s.offered = false;
                }
            }
            // (offered all the same, made up from the copies in its folder, rather than kept unseen until
            // it is `days` old)
            if (!s && now - last <= days * 86_400_000 && inside.some((f) => f.name !== MANIFEST && f.name !== OFFERED)) {
                const made = rebuiltSession(e.name, inside, inside.some((f) => f.name === MANIFEST) && !(await this.damaged(e.name)));
                if (made?.rebuilt === 'unreadable' && inside.some((f) => f.name === OFFERED))
                    made.offered = true;
                if (made)
                    out.push(made);
                // (anything else in the folder, with no copy to offer, waits until it is `days` old)
                continue;
            }
            if (!s || !s.tabs.length || now - last > days * 86_400_000) {
                await this.store.remove(`${FOLDER}/${e.name}`);
                continue;
            }
            out.push(s);
        }
        return out.sort((a, b) => b.beat - a.beat);
    }
    /**
     * Whether a session's list, there but not a list, was read and is damaged (true), rather than
     * couldn't be read just now (false: a store that can't tell the two apart says this too).
     */
    async damaged(session) {
        if (!this.store.getChecked)
            return false;
        try {
            return !!(await getChecked(this.store, `${FOLDER}/${session}/${MANIFEST}`));
        }
        catch {
            return false;
        }
    }
    /** A left-over copy's bytes. */
    read(session, file) {
        return this.store.get(`${FOLDER}/${keyPart(session)}/${keyPart(file)}`);
    }
    /** Delete some of a left-over session's copies (all of them when `files` is left out). */
    async forget(s, files) {
        const folder = `${FOLDER}/${keyPart(s.session)}`;
        const keep = files ? s.tabs.filter((t) => !files.includes(t.file)) : [];
        if (!keep.length) {
            await this.store.remove(folder);
            return;
        }
        for (const f of files ?? [])
            await this.store.remove(`${folder}/${keyPart(f)}`);
        s.tabs = keep;
        if (s.rebuilt !== 'unreadable') {
            await putText(this.store, `${folder}/${MANIFEST}`, JSON.stringify(withoutRebuilt(s)));
            return;
        }
        // (a list that couldn't be read isn't written over: once no copy is left beside it, the folder goes)
        const left = await this.store.list(folder).catch(() => null);
        if (left && !left.some((f) => !f.folder && COPY_FILE.test(f.name)))
            await this.store.remove(folder);
    }
    /** Don't ask about this session when the app starts again (File > Versions and Recovery > Recover Unsaved Work still has it). */
    async markOffered(s) {
        s.offered = true;
        // (a list that is there but couldn't be read is never written over: that it was offered is kept beside it)
        if (s.rebuilt === 'unreadable') {
            await putText(this.store, `${FOLDER}/${keyPart(s.session)}/${OFFERED}`, JSON.stringify({ offered: true }));
            return;
        }
        await putText(this.store, `${FOLDER}/${keyPart(s.session)}/${MANIFEST}`, JSON.stringify(withoutRebuilt(s)));
    }
}
