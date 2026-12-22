// An SI project taken apart into the pieces that two people's changes are merged by, and put
// together again: one piece is a field of a compound, an NMR report, a paragraph file, a
// structure, a row order… (which pieces merge and which conflict: values.ts).
//
// A piece's key names what it belongs to by its internal ID, not by its folder, so a compound
// renamed, moved to another section or sent to the Trash is still the same compound:
//
//   "c-1a2b3c4d@at"                               where its folder is ("<its section>:<path there>")
//   "c-1a2b3c4d:compound.json#/values/yield"      one field
//   "c-1a2b3c4d:compound.json#/values/nmr@order"  the order of a list whose entries have IDs
//   "c-1a2b3c4d:compound.json#/values/nmr/r-…"    one of its entries
//   "c-1a2b3c4d:compound.json#@obj"               that the object is there (it may be empty)
//   "c-1a2b3c4d:structure.*"                      the files of one structure or picture, together
//   ":front/cover_text.txt"                       a file of the project itself
//
// Values are text, so two pieces are the same when their values are, and the history can keep
// them as they are. Bytes (pictures, structures, spectra) are kept apart, by their SHA-256.
//
// Files whose pieces did not change are never written again, so whatever is in them that this
// file does not know stays exactly as it was.
import { copyFloats, dumpPyJson, parsePyJson } from '../pyjson';
import { sha } from '../../sha';
import { isAppFile } from '../folder';
import { PRIVATE_DIR, TRASH_DIR } from '../project';
/** The history's own file and folder (history.ts): not part of what is merged. */
export const HISTORY_FILE = 'chemweave-history.json';
export const HISTORY_DIR = 'chemweave-history';
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const nameOf = (p) => p.slice(p.lastIndexOf('/') + 1);
const enc = (s) => s.replace(/~/g, '~0').replace(/\//g, '~1').replace(/@/g, '~2').replace(/#/g, '~3');
const dec = (s) => s.replace(/~3/g, '#').replace(/~2/g, '@').replace(/~1/g, '/').replace(/~0/g, '~');
const encPath = (p) => p.split('/').map(enc).join('/');
const decPath = (p) => p.split('/').map(dec).join('/');
/** Hashes already worked out (bytes are replaced, never changed in place, so a file is hashed once while it is held). */
const hashes = new WeakMap();
export function hashOf(b) {
    let h = hashes.get(b);
    if (h === undefined)
        hashes.set(b, (h = [...sha('SHA-256', b)].map((x) => x.toString(16).padStart(2, '0')).join('')));
    return h;
}
/** A blob item of some files, their bytes put in `blobs`. */
export function setBlob(files, blobs) {
    const value = files.map(([name, bytes]) => {
        const h = hashOf(bytes);
        if (!blobs.has(h))
            blobs.set(h, bytes);
        return [name, h, bytes.length];
    }).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    return { kind: 'blob', value: JSON.stringify(value) };
}
/** The ID a key belongs to ('' for the project's own files). */
export const ownerOf = (key) => (key.endsWith('@at') && !key.includes(':') ? key.slice(0, -3) : key.slice(0, key.indexOf(':')));
export const atKey = (id) => `${id}@at`;
/** A key of one value in a JSON file: jsonKey('c-…', 'compound.json', 'values', 'yield'). */
export const jsonKey = (id, file, ...path) => `${id}:${encPath(file)}#${path.map((p) => '/' + enc(p)).join('')}`;
/** The file part of a key ('' for a folder's place), as `<owner>:<file>`. */
export const fileKeyOf = (key) => {
    const hash = key.indexOf('#');
    return hash >= 0 ? key.slice(0, hash) : key.includes(':') ? key : '';
};
/** The names down a JSON file to a key's value. */
export const pathOf = (key) => {
    const hash = key.indexOf('#');
    return hash < 0 ? [] : key.slice(hash + 1).replace(/@(order|obj)$/, '').split('/').slice(1).map(dec);
};
/** The name of the file a key is of, without its folders. */
export const fileNameOf = (key) => nameOf(decPath(fileKeyOf(key).slice(ownerOf(key).length + 1)));
const ENTITY = /^([sck]-[0-9A-Za-z]+)(?:_|$)/;
/** Files that are not part of the project's content: hidden ones, the program's own temporary ones, what was built from it, and the history itself. */
const skipped = (p) => p.split('/').some((x) => x.startsWith('.') || isAppFile(x)) || p.startsWith('build/') || p === HISTORY_FILE || p.startsWith(HISTORY_DIR + '/');
const inTrash = (p) => p.startsWith(TRASH_DIR + '/');
/** The folders that belong to an ID: one each (a second folder with the same ID stays plain files), the one outside the Trash first (none in a private folder, where people keep files of their own). */
function ownedFolders(paths) {
    const found = new Map();
    for (const p of paths) {
        const parts = p.split('/');
        for (let i = 0; i < parts.length - 1 && parts[i] !== PRIVATE_DIR; i++) {
            const id = ENTITY.exec(parts[i])?.[1];
            if (!id)
                continue;
            const folder = parts.slice(0, i + 1).join('/'), was = found.get(id);
            if (was === undefined || (inTrash(was) && !inTrash(folder)) || (inTrash(was) === inTrash(folder) && folder < was))
                found.set(id, folder);
        }
    }
    return new Map([...found].map(([id, folder]) => [folder, id]));
}
/** Whether a path is one a project's piece can have: inside the project, and nothing that is left out of it. */
const isContent = (p) => !!p && !p.split(/[\\/]/).some((x) => !x || x === '.' || x === '..') && !skipped(p);
/** Whether a piece read from a history is one that itemsOf could have made (an entry is another person's, and names files that are written). */
export function isPiece(key, kind, values) {
    const id = ownerOf(key);
    if (id && !/^[sck]-[0-9A-Za-z]+$/.test(id))
        return false;
    if (kind === 'at' || key === atKey(id))
        return !!id && kind === 'at' && key === atKey(id) && values.every((v) => {
            if (v === null)
                return true;
            const i = v.indexOf(':'), up = v.slice(0, i), rel = v.slice(i + 1);
            return i >= 0 && up !== id && (!up || /^[sck]-[0-9A-Za-z]+$/.test(up)) && isContent(rel) && ENTITY.exec(nameOf(rel))?.[1] === id;
        });
    const file = fileKeyOf(key).slice(id.length + 1);
    if (!key.includes(':') || !isContent(decPath(file)))
        return false;
    return kind !== 'blob' || values.every((v) => v === null || JSON.parse(v).every(([name]) => !name.includes('/') && isContent(name)));
}
/** The nearest owned folder a path is in: its ID and the rest of the path. */
function placeOf(path, folders) {
    for (let i = path.lastIndexOf('/'); i > 0; i = path.lastIndexOf('/', i - 1)) {
        const id = folders.get(path.slice(0, i));
        if (id)
            return { id, rel: path.slice(i + 1) };
    }
    return { id: '', rel: path };
}
/** Text that comes back the same bytes (null: not UTF-8). */
function utf8(b) {
    try {
        return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b);
    }
    catch {
        return null;
    }
}
/** Objects taken apart further than their file's top level. */
const DEEP = {
    'compound.json': ['values', 'flags', 'dismissed'],
    'section.json': ['figures'],
    'front.json': ['figures'],
    'chemweave-flags.json': ['threads', 'notes'],
};
const LIST_IDS = ['id', 'file', 'key'];
const listId = (v) => {
    if (!v.length || !v.every(isObj))
        return null;
    return LIST_IDS.find((k) => {
        const ids = v.map((x) => x[k]);
        return ids.every((x) => typeof x === 'string' && x) && new Set(ids).size === ids.length;
    }) ?? null;
};
const isOrder = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string') && new Set(v).size === v.length;
function kindOf(file, path, v) {
    const name = nameOf(file), at = path.join('/');
    if (path.length === 1 && (at === 'format_version' || at === 'saved_by_version' || at === 'version'))
        return 'quiet';
    if (name === 'section.json' && at === 'compound_order' && isOrder(v))
        return 'order';
    if (name === 'scheme.json' && at === 'children' && isOrder(v))
        return 'order';
    if (name === 'section.json' && at === 'id_table' && Array.isArray(v))
        return 'lines';
    if (name === 'project.json' && at === 'section_tree' && Array.isArray(v))
        return 'tree';
    if (/^t-[^/]*\.json$/.test(name) && at === 'rows' && Array.isArray(v) && v.every(Array.isArray))
        return 'rows';
    if (/^t-[^/]*\.json$/.test(name) && at === 'footnotes' && Array.isArray(v))
        return 'lines';
    if (name === 'chemweave-flags.json' && path.length === 2 && path[0] === 'threads')
        return 'thread';
    return 'json';
}
/** One value as text: wrapped with its own name, as some numbers are written by their name (pyjson.ts). */
export function jsonText(holder, key, v) {
    const one = {};
    define(one, key, v);
    copyFloats(holder, one);
    return dumpPyJson(one);
}
const define = (o, k, v) => { Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true }); };
/** The value kept in an item's text (jsonText), and what held it. */
export function jsonValue(text) {
    const holder = parsePyJson(text);
    const key = Object.keys(holder)[0] ?? '';
    return { holder, key, v: holder[key] };
}
/** A value read from an item, to change (the numbers written as they were). */
export function copyValue(x) {
    return jsonValue(jsonText(x.holder, x.key, x.v));
}
/** A table's rows as text, with its columns: they are one thing, as every row has a cell for each. */
export function rowsText(o, holder) {
    const one = { rows: o.rows };
    if ('columns' in o)
        one.columns = o.columns;
    copyFloats(holder, one);
    return dumpPyJson(one);
}
function splitJson(out, base, file, root) {
    const list = (prefix, v, id) => {
        out.set(`${prefix}@order`, { kind: 'order', value: JSON.stringify(v.map((x) => x[id])) });
        v.forEach((x) => { const k = x[id]; out.set(`${prefix}/${enc(k)}`, { kind: 'json', value: jsonText({}, '', x) }); });
    };
    const object = (prefix, path, o) => {
        out.set(`${prefix}@obj`, { kind: 'obj', value: '{}' });
        const grid = !path.length && 'rows' in o && kindOf(file, ['rows'], o.rows) === 'rows';
        for (const k of Object.keys(o)) {
            if (grid && k === 'columns')
                continue;
            const v = o[k], key = `${prefix}/${enc(k)}`, p = [...path, k];
            const id = Array.isArray(v) ? listId(v) : null;
            if (id && kindOf(file, p, v) === 'json')
                list(key, v, id);
            else if (!path.length && isObj(v) && (DEEP[nameOf(file)] ?? []).includes(k))
                object(key, p, v);
            else {
                const kind = kindOf(file, p, v);
                out.set(key, { kind, value: kind === 'order' ? JSON.stringify(v) : kind === 'rows' ? rowsText(o, o) : jsonText(o, k, v) });
            }
        }
    };
    if (isObj(root)) {
        object(`${base}#`, [], root);
        return;
    }
    const id = Array.isArray(root) ? listId(root) : null;
    if (id)
        list(`${base}#`, root, id);
    else
        out.set(`${base}#`, { kind: 'json', value: jsonText({}, '', root) });
}
/** The pieces of a project's files, and the bytes some of them name. */
export function itemsOf(files) {
    const items = new Map(), blobs = new Map();
    const paths = [...files.keys()].filter((p) => !skipped(p));
    const folders = ownedFolders(paths);
    for (const [folder, id] of folders) {
        const { id: parent, rel } = placeOf(folder, folders);
        items.set(atKey(id), { kind: 'at', value: `${parent}:${rel}` });
    }
    const groups = new Map();
    for (const p of paths) {
        const bytes = files.get(p);
        const { id, rel } = placeOf(p, folders);
        const name = nameOf(rel), ext = /\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? '';
        const base = `${id}:${encPath(rel)}`;
        // (a file in the Trash that is not in a compound's or section's folder is only kept)
        const loose = !id && inTrash(p);
        const text = ext === 'txt' || ext === 'md' || ext === 'json' ? utf8(bytes) : null;
        if (text !== null && (ext !== 'json' || loose)) {
            items.set(base, { kind: 'text', value: text });
            continue;
        }
        if (text !== null) {
            let root;
            try {
                root = parsePyJson(text);
            }
            catch {
                root = undefined;
            }
            if (root !== undefined) {
                splitJson(items, base, rel, root);
                continue;
            }
        }
        // (a structure's molfile, drawing and picture, or a figure and the drawing it was made from, are one thing)
        const dir = rel.slice(0, rel.length - name.length), dot = name.lastIndexOf('.');
        const together = dot > 0 && !loose && ((!dir && name.startsWith('structure.')) || dir === 'images/' || dir === 'editor/');
        const key = together ? `${id}:${encPath(dir + name.slice(0, dot))}.*` : base;
        groups.set(key, [...(groups.get(key) ?? []), [name, bytes]]);
    }
    for (const [key, list] of groups)
        items.set(key, setBlob(list, blobs));
    return { items, blobs };
}
/** The folder an ID is in, or null when nothing says. */
export function folderOf(items, id) {
    const parts = [], seen = new Set();
    while (id) {
        const at = items.get(atKey(id))?.value;
        if (at === undefined || seen.has(id))
            return null;
        seen.add(id);
        const i = at.indexOf(':');
        parts.unshift(at.slice(i + 1));
        id = at.slice(0, i);
    }
    return parts.join('/');
}
/** The list or object at a place in a JSON file, from its pieces. */
function joinJson(base, items) {
    // (the pieces under each place, in the order they are held)
    const byKey = new Map(items);
    const under = new Map();
    for (const [key] of items) {
        const plain = key.replace(/@(order|obj)$/, '');
        // (a piece whose object or list is not there any more: the object is made for it)
        for (let k = plain; k.length > base.length + 1;) {
            const up = k.slice(0, k.lastIndexOf('/'));
            const list = under.get(up) ?? under.set(up, []).get(up);
            if (list.includes(k))
                break;
            list.push(k);
            k = up;
        }
    }
    const at = (prefix) => {
        const order = byKey.get(`${prefix}@order`), kids = under.get(prefix) ?? [];
        if (order) {
            const ids = JSON.parse(order.value);
            const keys = new Set(ids.map((x) => `${prefix}/${enc(x)}`));
            return { v: [...[...keys].filter((k) => byKey.has(k)), ...kids.filter((k) => !keys.has(k))].map((k) => at(k).v) };
        }
        const own = byKey.get(prefix);
        if (own && !byKey.has(`${prefix}@obj`)) {
            if (own.kind === 'order')
                return { v: JSON.parse(own.value) };
            return jsonValue(own.value);
        }
        const o = {};
        for (const k of kids) {
            const got = at(k), name = dec(k.slice(prefix.length + 1));
            if (byKey.get(k)?.kind === 'rows' && got.holder && 'columns' in got.holder) {
                define(o, 'columns', got.holder.columns);
                copyFloats(got.holder, o);
            }
            define(o, name, got.v);
            if (got.holder && got.key === name)
                copyFloats(got.holder, o);
        }
        return { v: o };
    };
    return at(`${base}#`).v;
}
/** An object's keys in the order the file had them, new ones after. */
function inOrder(v, was) {
    if (!isObj(v) || !isObj(was))
        return v;
    const out = {};
    const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
    for (const k of [...Object.keys(was).filter((x) => own(v, x)), ...Object.keys(v).filter((x) => !own(was, x))])
        define(out, k, inOrder(v[k], own(was, k) ? was[k] : undefined));
    copyFloats(v, out);
    return out;
}
/** Files Chemweave writes with one space to each level. */
const ONE_SPACE = new Set(['chemweave-preview-format.json', 'chemweave-styles.json']);
function jsonBytes(name, v, before) {
    const text = before ? utf8(before) : null;
    let was;
    try {
        was = text === null ? undefined : parsePyJson(text);
    }
    catch {
        was = undefined;
    }
    const value = inOrder(v, was);
    return new TextEncoder().encode(ONE_SPACE.has(name) ? JSON.stringify(value, null, 1) + '\n' : dumpPyJson(value));
}
/**
 * A project's files from its pieces. Files whose pieces are as in `before` are the same bytes,
 * and files that are not part of its content (hidden ones, build/) stay. `missing`: files whose
 * bytes are not in `blobs` (a large picture the history left out); the one that is there stays.
 */
export function filesOf(items, blobs, before) {
    const was = itemsOf(before);
    const files = new Map(), missing = [];
    for (const [p, b] of before)
        if (skipped(p))
            files.set(p, b);
    const group = (all) => {
        const out = new Map();
        for (const [k, it] of all) {
            const f = fileKeyOf(k);
            if (!f)
                continue;
            const list = out.get(f);
            if (list)
                list.push([k, it]);
            else
                out.set(f, [[k, it]]);
        }
        return out;
    };
    const old = group(was.items);
    const pathIn = (all, key) => {
        const id = ownerOf(key), rel = decPath(key.slice(id.length + 1));
        if (!id)
            return rel;
        return `${folderOf(all, id) ?? `recovered/${id}`}/${rel}`;
    };
    for (const [key, list] of group(items)) {
        const path = pathIn(items, key), oldList = old.get(key), oldPath = oldList ? pathIn(was.items, key) : '';
        const prev = new Map(oldList ?? []);
        const same = prev.size === list.length && list.every(([k, it]) => prev.get(k)?.value === it.value);
        const first = list[0][1];
        if (first.kind === 'blob') {
            const dir = path.slice(0, path.lastIndexOf('/') + 1), oldDir = oldPath.slice(0, oldPath.lastIndexOf('/') + 1);
            for (const [name, h] of JSON.parse(first.value)) {
                const bytes = (same ? before.get(oldDir + name) : undefined) ?? blobs.get(h) ?? was.blobs.get(h);
                if (bytes) {
                    files.set(dir + name, bytes);
                    continue;
                }
                missing.push(dir + name);
                const there = oldPath ? before.get(oldDir + name) : undefined;
                if (there)
                    files.set(dir + name, there);
            }
        }
        else if (same && before.has(oldPath))
            files.set(path, before.get(oldPath));
        else if (!key.includes('#') && first.kind === 'text' && list.length === 1)
            files.set(path, new TextEncoder().encode(first.value));
        else
            files.set(path, jsonBytes(nameOf(path), joinJson(key, list), before.get(oldPath)));
    }
    return { files, missing };
}
