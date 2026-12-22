// File > Find Structure in Files: search a folder of drawings, documents, presentations and
// workbooks for a structure (the same one, or any containing it), and the index that makes a
// second search of the same folder quick. The index keeps, for each file read, its size and
// when it changed and each structure's SMILES and place; a file that hasn't changed since is not
// read again. It is kept on this computer only (in the app's data folder), never in a shared one.
import { PASSWORD_NOTE } from '../io/ooxml';
import { addQueryCounts } from '../io/chem-formats';
/**
 * The index's version: 2 since a charged structure's grouped counterions are one structure with it,
 * 3 since each file keeps the atom lists, query atoms and query bonds narrowed in it, 4 since a
 * ChemDraw file keeps its element lists too, 5 since a hidden structure is no hit, 6 since numbered
 * repeat groups are drawn out (CH3-[CH2]4-CH3 is hexane) and one too large to draw out is no hit (an
 * index of an earlier version is read again, so its files say so too), 7 since an Office file with a
 * password is told by the password and no longer indexed as empty (one an earlier build indexed as
 * having no structures is read again).
 */
export const INDEX_VERSION = 7;
/** The files a search couldn't read, for its status line: each name, with "has a password" for a password-protected file. */
export function failedList(failed, name, most = 3) {
    return failed.slice(0, most).map((f) => (f.why === PASSWORD_NOTE ? `${name(f.path)} (has a password)` : name(f.path))).join(', ') + (failed.length > most ? '…' : '');
}
export const emptyIndex = () => ({ version: INDEX_VERSION, files: {} });
/** Files the index remembers at most (the least recently used are let go): as many as one search reads (src/ui/find-in-files.ts). */
export const INDEX_MAX_FILES = 20000;
/** SMILES checked for containing the query in one call to the chemistry engine. */
const CONTAINS_BATCH = 500;
/** Atoms remembered for each structure (enough to select it; a polymer drawn huge is cut). */
const MAX_ATOMS = 400;
export function parseIndex(text) {
    if (!text)
        return emptyIndex();
    try {
        const raw = JSON.parse(text);
        if (!raw || typeof raw !== 'object' || !raw.files || typeof raw.files !== 'object' || raw.version !== INDEX_VERSION)
            return emptyIndex();
        const files = {};
        for (const [p, f] of Object.entries(raw.files)) {
            if (f && typeof f.size === 'number' && typeof f.modified === 'number' && Array.isArray(f.structures))
                files[p] = f;
        }
        return { version: INDEX_VERSION, files };
    }
    catch {
        return emptyIndex();
    }
}
/** The index as text, without the files read longest ago beyond INDEX_MAX_FILES. */
export function indexText(ix) {
    const entries = Object.entries(ix.files);
    const keep = entries.length > INDEX_MAX_FILES ? entries.sort((a, b) => b[1].read - a[1].read).slice(0, INDEX_MAX_FILES) : entries;
    return JSON.stringify({ version: INDEX_VERSION, files: Object.fromEntries(keep) });
}
/**
 * A file's entry, if it hasn't changed since it was read (same size, the same time to within 2 s:
 * network drives round). A file that couldn't be read is read again each time: what stopped it
 * (the chemistry engine still loading, a cloud file not downloaded yet) may have passed.
 */
export function freshEntry(ix, f) {
    const e = ix.files[f.path];
    return e && !e.error && e.size === f.size && Math.abs(e.modified - f.modified) < 2000 ? e : null;
}
/** What the index keeps for the structures found in a file, given their SMILES. */
export function indexEntry(f, found, smiles, now = Date.now()) {
    return {
        size: f.size, modified: f.modified, read: now,
        structures: found.map((s, i) => ({ spot: s.spot, atoms: s.atoms.slice(0, MAX_ATOMS), ...(s.label ? { label: s.label } : {}), smiles: smiles[i] ?? null })),
    };
}
/**
 * Search the files for a structure (`query`: its SMILES, as RDKit writes it). Files that
 * haven't changed since they were last read come from the index; the others are read and
 * put in it.
 */
export async function searchFiles(files, query, mode, ix, deps) {
    const out = { hits: [], read: 0, failed: [], stopped: false };
    let done = 0;
    // structures waiting for the 'contains' check: many files' at once, in one call to the engine
    let waiting = [];
    const check = async () => {
        if (!waiting.length)
            return;
        const list = waiting;
        waiting = [];
        const inside = await deps.contains(query, list.map((w) => w.s.smiles));
        list.forEach((w, i) => {
            const exact = w.s.smiles === query;
            if (!(exact || inside[i]))
                return;
            const h = { path: w.path, structure: w.s, exact };
            out.hits.push(h);
            deps.hit?.(h);
        });
    };
    for (const f of files) {
        if (deps.stopped?.()) {
            out.stopped = true;
            break;
        }
        let entry = freshEntry(ix, f);
        // (used now: kept in the index ahead of files not searched lately)
        if (entry)
            entry.read = Date.now();
        // (a file to read takes a while: what is found so far is shown first)
        else
            await check();
        if (!entry) {
            try {
                const q = {};
                const found = await deps.found(await deps.read(f.path), f.path, q);
                const smiles = found.length ? await deps.smiles(found.map((s) => s.molblock)) : [];
                entry = indexEntry(f, found, smiles);
                if (Object.keys(q).length)
                    entry.query = q;
            }
            catch (e) {
                entry = { size: f.size, modified: f.modified, read: Date.now(), structures: [], error: e instanceof Error ? e.message : String(e) };
            }
            ix.files[f.path] = entry;
            out.read++;
        }
        if (entry.error)
            out.failed.push({ path: f.path, why: entry.error });
        if (entry.query)
            addQueryCounts(out.query ??= {}, entry.query);
        const withSmiles = entry.structures.filter((s) => s.smiles);
        if (mode === 'contains') {
            for (const s of withSmiles)
                waiting.push({ path: f.path, s });
            if (waiting.length >= CONTAINS_BATCH)
                await check();
        }
        else {
            for (const s of withSmiles) {
                if (s.smiles !== query)
                    continue;
                const h = { path: f.path, structure: s, exact: true };
                out.hits.push(h);
                deps.hit?.(h);
            }
        }
        done++;
        deps.progress?.(done, files.length, f.path);
    }
    await check();
    return out;
}
