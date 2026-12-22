// Reading and writing OLE compound files (the "structured storage" format Windows programs use
// to embed one document in another, published by Microsoft as [MS-CFB]). Word keeps each
// embedded object in one of these: a ChemDraw drawing is one of its streams, a file put in with
// Insert > Document > Object another.
const SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const END = 0xfffffffe;
const FREE = 0xffffffff;
/** Is this a compound file? */
export function isCfb(b) {
    return b.length >= 512 && SIGNATURE.every((v, i) => b[i] === v);
}
/**
 * The streams in a compound file's top folder, by name. Streams inside its folders (storages) are
 * left out: an object embedded in a Word file keeps its own "WordDocument" in a folder of its own,
 * and that must not stand in for the file's. Throws when the file can't be read.
 */
export function cfbStreams(b) {
    return read(b, 'streams');
}
/** Every stream in a compound file, by its path ("ObjectPool/_1234/CONTENTS"). Throws when the file can't be read. */
export function cfbAllStreams(b) {
    return read(b, 'all');
}
/** The class id of the program a compound file belongs to ("{00020830-0000-0000-C000-000000000046}"), or null. Throws when the file can't be read. */
export function cfbClass(b) {
    return read(b, 'class');
}
/**
 * The top folder's stream names, each with its first bytes (as many as `heads` says for its name) when named in `heads` (the
 * others empty): a look at a file's markers that copies none of its pictures or text. Throws when the file can't be read.
 */
export function cfbPeek(b, heads) {
    return read(b, 'streams', heads);
}
/** How many times the file's own length its streams may add up to before it is refused. */
const MOST_TIMES = 4;
function read(b, want, peek) {
    if (!isCfb(b))
        throw new Error('Not a compound file');
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const u32 = (at) => (at + 4 <= b.length ? dv.getUint32(at, true) : END);
    // (sectors of 512 or 4096 bytes and mini sectors of 64, the only sizes [MS-CFB] 2.2 allows: a
    // damaged header's other shifts give sectors of 1 byte or a gigabyte, or negative offsets)
    const shift = dv.getUint16(0x1e, true), miniShift = dv.getUint16(0x20, true);
    if ((shift !== 9 && shift !== 12) || miniShift !== 6)
        throw new Error('Not a compound file');
    const size = 1 << shift;
    const miniSize = 1 << miniShift;
    const cutoff = u32(0x38);
    const sectorAt = (n) => (n + 1) * size;
    // the sectors holding the table of sector chains (the FAT): 109 named in the header, the rest in a
    // chain of their own (in a damaged file that chain can loop, or name more sectors than the file has)
    const sectors = Math.ceil(b.length / size);
    const fatSectors = [];
    for (let i = 0; i < 109; i++) {
        const s = u32(0x4c + 4 * i);
        if (s !== FREE && s !== END)
            fatSectors.push(s);
    }
    const seenDifat = new Set();
    for (let difat = u32(0x44); difat !== END && difat !== FREE && !seenDifat.has(difat) && fatSectors.length < sectors; difat = u32(sectorAt(difat) + size - 4)) {
        seenDifat.add(difat);
        const at = sectorAt(difat);
        for (let i = 0; i < size / 4 - 1; i++) {
            const s = u32(at + 4 * i);
            if (s !== FREE && s !== END)
                fatSectors.push(s);
        }
    }
    fatSectors.length = Math.min(fatSectors.length, sectors);
    const fat = [];
    for (const s of fatSectors) {
        // (a FAT sector past the file's end holds nothing: its entries end their chains, keeping the
        // later FAT sectors' entries at their own sector numbers)
        const at = sectorAt(s);
        for (let i = 0; i < size / 4; i++)
            fat.push(at + 4 * i + 4 <= b.length ? u32(at + 4 * i) : END);
    }
    /** A chain of sectors joined up (stopping at a loop, or at a sector past the file's end: a long chain of those, walked for each of thousands of streams, would add nothing and take minutes). */
    const chain = (start, table, read, most = Infinity) => {
        const parts = [];
        const seen = new Set();
        let have = 0;
        for (let s = start; s !== END && s !== FREE && s < table.length && !seen.has(s) && have < most; s = table[s]) {
            seen.add(s);
            const part = read(s);
            if (!part.length)
                break;
            have += part.length;
            parts.push(part);
        }
        const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
        let at = 0;
        for (const p of parts) {
            out.set(p, at);
            at += p.length;
        }
        return out;
    };
    const sector = (n) => b.subarray(sectorAt(n), Math.min(b.length, sectorAt(n) + size));
    const dir = chain(u32(0x30), fat, sector);
    const ddv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
    const entries = [];
    for (let at = 0; at + 128 <= dir.length; at += 128) {
        const len = Math.min(64, ddv.getUint16(at + 64, true));
        let name = '';
        for (let i = 0; i + 2 < len; i += 2)
            name += String.fromCharCode(ddv.getUint16(at + i, true));
        entries.push({
            name, type: dir[at + 66], start: ddv.getUint32(at + 116, true), size: ddv.getUint32(at + 120, true),
            left: ddv.getUint32(at + 68, true), right: ddv.getUint32(at + 72, true), child: ddv.getUint32(at + 76, true),
        });
    }
    const root = entries.find((e) => e.type === 5);
    if (want === 'class')
        return root ? guidText(dir.subarray(80, 96)) : null;
    // small streams live in the "mini stream", in 64-byte pieces chained by the mini FAT
    const miniFat = [];
    const mf = chain(u32(0x3c), fat, sector);
    for (let i = 0; i + 4 <= mf.length; i += 4)
        miniFat.push(new DataView(mf.buffer, mf.byteOffset + i, 4).getUint32(0, true));
    // (joined up when a stream in it is wanted: a look at a file's markers in its big streams has no use for it)
    let miniStream = null;
    const mini = () => (miniStream ??= root ? chain(root.start, fat, sector) : new Uint8Array(0));
    const out = new Map();
    // (a sound file's streams share no sectors, so together they are no longer than the file: a damaged
    // one's thousands of entries all on one long chain would be copied into gigabytes)
    let taken = 0;
    const stream = (e) => {
        // (a look at the start of a stream: only the sectors that hold it are joined up, and the others' streams are left empty)
        const most = peek ? (Object.hasOwn(peek, e.name) ? Math.min(peek[e.name], e.size) : 0) : e.size;
        if (most === 0)
            return new Uint8Array(0);
        const got = e.size < cutoff
            ? chain(e.start, miniFat, (n) => mini().subarray(n * miniSize, (n + 1) * miniSize), most)
            : chain(e.start, fat, sector, most);
        if ((taken += got.length) > MOST_TIMES * b.length)
            throw new Error('This file is damaged: its contents are longer than the file.');
        return got.subarray(0, most);
    };
    // the folder tree: each storage's entries hang off its child as a tree of siblings (left and
    // right); a damaged file can point back at an entry already seen, which is read only once
    const seen = new Set(root ? [entries.indexOf(root)] : []);
    const todo = root ? [[root.child, '']] : [];
    let folders = false, damaged = false;
    while (todo.length) {
        const [i, path] = todo.pop();
        // (a link past the directory, other than "none", or back at an entry already seen, is damage)
        if (i >= entries.length || seen.has(i)) {
            if (i !== 0xffffffff)
                damaged = true;
            continue;
        }
        seen.add(i);
        const e = entries[i];
        // (a link to an entry that is neither a stream nor a folder, an unused one, is damage too; outside review of #1302)
        if (e.type !== 1 && e.type !== 2) {
            damaged = true;
            continue;
        }
        todo.push([e.left, path], [e.right, path]);
        if (e.type === 2 && !out.has(path + e.name))
            out.set(path + e.name, stream(e));
        else if (e.type === 1) {
            folders = true;
            if (want === 'all')
                todo.push([e.child, `${path}${e.name}/`]);
        }
    }
    // a tree too damaged to find any stream in (or no root at all): every stream, by name, as listed;
    // not a sound tree whose top folder holds only folders (a stream inside one isn't the file's own)
    if (!out.size && (!folders || damaged))
        for (const e of entries)
            if (e.type === 2 && !out.has(e.name))
                out.set(e.name, stream(e));
    return out;
}
/** A class id as text, from its 16 bytes as stored (the first three parts little-endian). */
function guidText(g) {
    if (g.length < 16 || g.every((v) => v === 0))
        return null;
    const h = (from, to, rev) => {
        const part = Array.from(g.subarray(from, to));
        return (rev ? part.reverse() : part).map((v) => v.toString(16).padStart(2, '0')).join('');
    };
    return `{${h(0, 4, true)}-${h(4, 6, true)}-${h(6, 8, true)}-${h(8, 10, false)}-${h(10, 16, false)}}`.toUpperCase();
}
/** A class id's 16 bytes as stored, from its text. */
function guidBytes(text) {
    const hex = text.replace(/[{}-]/g, '');
    const out = new Uint8Array(16);
    if (!/^[0-9a-f]{32}$/i.test(hex))
        return out;
    const byte = (i) => parseInt(hex.slice(2 * i, 2 * i + 2), 16);
    [3, 2, 1, 0, 5, 4, 7, 6].forEach((from, to) => { out[to] = byte(from); });
    for (let i = 8; i < 16; i++)
        out[i] = byte(i);
    return out;
}
const SECTOR = 512;
const MINI = 64;
const CUTOFF = 4096;
const FATSECT = 0xfffffffd;
const DIFSECT = 0xfffffffc;
/**
 * A compound file (version 3, 512-byte sectors) holding these streams in its top folder, with
 * the program's class id on its root when given. Names are at most 31 characters.
 */
export function writeCfb(streams, clsid) {
    // small streams go in the mini stream, in 64-byte pieces chained by the mini FAT
    const miniFat = [];
    const miniParts = [];
    const entries = streams.map(([name, data]) => ({ name: name.slice(0, 31), data, start: END }));
    for (const e of entries) {
        if (e.data.length === 0 || e.data.length >= CUTOFF)
            continue;
        const n = Math.ceil(e.data.length / MINI);
        e.start = miniFat.length;
        for (let i = 0; i < n; i++) {
            miniParts.push(e.data.subarray(i * MINI, (i + 1) * MINI));
            miniFat.push(i < n - 1 ? e.start + i + 1 : END);
        }
    }
    const miniStream = new Uint8Array(miniParts.length * MINI);
    miniParts.forEach((p, i) => miniStream.set(p, i * MINI));
    const u32s = (xs) => {
        const out = new Uint8Array(xs.length * 4);
        const dv = new DataView(out.buffer);
        xs.forEach((x, i) => dv.setUint32(4 * i, x >>> 0, true));
        return out;
    };
    // everything that takes whole sectors, in order: big streams, the mini stream, the mini FAT, the folder
    const blocks = [];
    let used = 0;
    const place = (data) => {
        if (!data.length)
            return END;
        const start = used;
        blocks.push({ data, start });
        used += Math.ceil(data.length / SECTOR);
        return start;
    };
    for (const e of entries)
        if (e.data.length >= CUTOFF)
            e.start = place(e.data);
    const miniStart = place(miniStream);
    const miniFatStart = place(u32s([...miniFat, ...new Array((SECTOR / 4 - (miniFat.length % (SECTOR / 4))) % (SECTOR / 4)).fill(FREE)]));
    // the folder: the root, then each stream; the streams hang off the root as a balanced tree
    // (all black), ordered as the format says: shorter names first, then by their capitals
    const order = entries.map((_, i) => i).sort((a, b) => {
        const x = entries[a].name, y = entries[b].name;
        if (x.length !== y.length)
            return x.length - y.length;
        const X = x.toUpperCase(), Y = y.toUpperCase();
        return X < Y ? -1 : X > Y ? 1 : 0;
    });
    const left = new Array(entries.length).fill(FREE), right = new Array(entries.length).fill(FREE);
    const tree = (lo, hi) => {
        if (lo > hi)
            return FREE;
        const mid = (lo + hi) >> 1;
        const i = order[mid];
        left[i] = tree(lo, mid - 1);
        right[i] = tree(mid + 1, hi);
        return i + 1;
    };
    const top = tree(0, order.length - 1);
    const count = entries.length + 1;
    const dir = new Uint8Array(128 * Math.ceil(count / 4) * 4);
    const ddv = new DataView(dir.buffer);
    for (let i = 0; i < dir.length / 128; i++) {
        const at = 128 * i;
        ddv.setUint32(at + 68, FREE, true);
        ddv.setUint32(at + 72, FREE, true);
        ddv.setUint32(at + 76, FREE, true);
        if (i >= count)
            continue;
        const e = i === 0 ? null : entries[i - 1];
        const name = e ? e.name : 'Root Entry';
        for (let k = 0; k < name.length; k++)
            ddv.setUint16(at + 2 * k, name.charCodeAt(k), true);
        ddv.setUint16(at + 64, (name.length + 1) * 2, true);
        dir[at + 66] = e ? 2 : 5;
        dir[at + 67] = 1;
        if (e) {
            ddv.setUint32(at + 68, left[i - 1], true);
            ddv.setUint32(at + 72, right[i - 1], true);
        }
        else {
            ddv.setUint32(at + 76, top, true);
            if (clsid)
                dir.set(guidBytes(clsid), at + 80);
        }
        ddv.setUint32(at + 116, e ? e.start : miniStart, true);
        ddv.setUint32(at + 120, e ? e.data.length : miniStream.length, true);
    }
    const dirStart = place(dir);
    // the FAT covers every sector, its own and the DIFAT's among them
    let fatN = 0, difN = 0;
    for (;;) {
        const f = Math.ceil((used + fatN + difN) / (SECTOR / 4));
        const d = f > 109 ? Math.ceil((f - 109) / (SECTOR / 4 - 1)) : 0;
        if (f === fatN && d === difN)
            break;
        fatN = f;
        difN = d;
    }
    const fatStart = used, difStart = used + fatN;
    const total = used + fatN + difN;
    const fat = new Array(fatN * (SECTOR / 4)).fill(FREE);
    for (const b of blocks) {
        const n = Math.ceil(b.data.length / SECTOR);
        for (let i = 0; i < n; i++)
            fat[b.start + i] = i < n - 1 ? b.start + i + 1 : END;
    }
    for (let i = 0; i < fatN; i++)
        fat[fatStart + i] = FATSECT;
    for (let i = 0; i < difN; i++)
        fat[difStart + i] = DIFSECT;
    const out = new Uint8Array(SECTOR * (total + 1));
    const dv = new DataView(out.buffer);
    out.set(SIGNATURE);
    dv.setUint16(0x18, 0x3e, true);
    dv.setUint16(0x1a, 3, true);
    dv.setUint16(0x1c, 0xfffe, true);
    dv.setUint16(0x1e, 9, true);
    dv.setUint16(0x20, 6, true);
    dv.setUint32(0x2c, fatN, true);
    dv.setUint32(0x30, dirStart, true);
    dv.setUint32(0x38, CUTOFF, true);
    dv.setUint32(0x3c, miniFatStart, true);
    dv.setUint32(0x40, Math.ceil((miniFat.length * 4) / SECTOR), true);
    dv.setUint32(0x44, difN ? difStart : END, true);
    dv.setUint32(0x48, difN, true);
    for (let i = 0; i < 109; i++)
        dv.setUint32(0x4c + 4 * i, i < fatN ? fatStart + i : FREE, true);
    const at = (sector) => SECTOR * (sector + 1);
    for (const b of blocks)
        out.set(b.data, at(b.start));
    out.set(u32s(fat), at(fatStart));
    // the FAT sectors past the first 109, listed in the DIFAT's own chain
    for (let d = 0; d < difN; d++) {
        const base = at(difStart + d);
        for (let k = 0; k < SECTOR / 4 - 1; k++) {
            const f = 109 + d * (SECTOR / 4 - 1) + k;
            dv.setUint32(base + 4 * k, f < fatN ? fatStart + f : FREE, true);
        }
        dv.setUint32(base + SECTOR - 4, d < difN - 1 ? difStart + d + 1 : END, true);
    }
    return out;
}
