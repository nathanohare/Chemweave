// The values Excel saved for formulas this program can't work out (a function it lacks, a 3D or
// table reference): each is kept from the file read, and written back as its formula's value
// while the formula and the cells it reads are as they were (and so are those of the other cells
// a legacy array formula fills). Excel works every formula out
// again on opening, but previews, phone viewers and scripts show the saved value (ECMA-376
// part 1, 18.3.1.96: a cell's v is its last calculated value), and would otherwise see this
// program's #NAME? where Excel had a number.
import { CellError, isError } from '../sheet/values';
import { formulaRefs, tokenize } from '../sheet/formula';
import { keyOf, rowOf, colOf, MAX_ROWS, MAX_COLS, inRange, rangesOverlap } from '../sheet/refs';
import { resolveName } from '../sheet/names';
import { pushAll } from './min-max';
/** Kept values by the cell they belong to: an edited cell is a new one, and has none. */
const kept = new WeakMap();
/** For formulas whose references can't be read here: every cell's input when the file was read. */
const bookSigs = new WeakMap();
/** A number for a piece of text (FNV-1a). */
function hash(text, h = 0x811c9dc5) {
    for (let i = 0; i < text.length; i++)
        h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    return h >>> 0;
}
const valueText = (v) => v === null ? '' : isError(v) ? `e${v.code}` : typeof v === 'string' ? `s${v}` : typeof v === 'boolean' ? `b${v}` : `n${v}`;
/** What a defined name stands for, as one number: a name given another meaning (a constant too) changes it. */
const nameSig = (n) => hash(`${n.name.toLowerCase()}|${n.sheet ? String(n.sheet.uid) : ''}|${n.formula}`);
/** What all the workbook's defined names stand for, as one number. */
function namesSig(book) {
    let h = 0;
    for (const n of book.names)
        h = (h + nameSig(n)) >>> 0;
    return h;
}
/** Every cell's input in the workbook, and its names' meanings, as one number. */
function inputsSig(book) {
    let h = namesSig(book);
    book.sheets.forEach((s, i) => {
        for (const [k, c] of s.cells)
            h = (h + hash(`${i}|${k}|${c.input ?? ''}|${c.structure?.id ?? ''}`)) >>> 0;
    });
    return h;
}
const valueOf = (fv) => (fv.error ? new CellError(String(fv.v)) : fv.v);
/** Whether the file's value is other than the error worked out here. */
const differs = (v, now) => isError(now) && !(isError(v) && v.code === now.code);
/**
 * The block a legacy array formula fills, while nothing is in its way there (a typed value, a
 * structure, another formula or array, another legacy array's block, a merged block, a table,
 * where Excel allows no array formula of more than one cell) and it ends on the sheet; else null.
 * `others` are the blocks of the sheet's other legacy array formulas that fill none here
 * (legacyBlocks); left out, they are found.
 */
export function freeBlock(s, key, size, others = legacyBlocks(s)) {
    const r0 = rowOf(key), c0 = colOf(key);
    if (r0 + size.rows > MAX_ROWS || c0 + size.cols > MAX_COLS)
        return null;
    const R = { r1: r0, c1: c0, r2: r0 + size.rows - 1, c2: c0 + size.cols - 1 };
    if (s.merges.some((m) => rangesOverlap(m, R)))
        return null;
    if (s.tables.some((t) => rangesOverlap(t.range, R)))
        return null;
    if (others.some((o) => o.key !== key && rangesOverlap(o.R, R)))
        return null;
    const inTheWay = (k) => {
        if (k === key || !inRange(R, rowOf(k), colOf(k)))
            return false;
        const c = s.cells.get(k);
        return !!(c?.input || c?.structure) || s.formulas.has(k) || s.spillOwner.has(k);
    };
    // (cell by cell through the block, or through the sheet's cells, whichever is fewer)
    if (size.rows * size.cols <= s.cells.size + s.formulas.size + s.spillOwner.size) {
        for (let r = R.r1; r <= R.r2; r++)
            for (let c = R.c1; c <= R.c2; c++)
                if (inTheWay(keyOf(r, c)))
                    return null;
        return R;
    }
    for (const k of s.cells.keys())
        if (inTheWay(k))
            return null;
    for (const k of s.formulas.keys())
        if (inTheWay(k))
            return null;
    for (const k of s.spillOwner.keys())
        if (inTheWay(k))
            return null;
    return R;
}
/**
 * The blocks of a sheet's legacy array formulas of more than one cell that fill none here (their
 * formulas being ones this program can't work out); those that do fill theirs are in spillOwner.
 */
function legacyBlocks(s) {
    const out = [];
    for (const [k, c] of s.cells) {
        const a = c.array;
        if (!a || a.rows * a.cols === 1 || !c.input?.startsWith('=') || s.spills.has(k))
            continue;
        const r = rowOf(k), col = colOf(k);
        out.push({ key: k, R: { r1: r, c1: col, r2: Math.min(MAX_ROWS - 1, r + a.rows - 1), c2: Math.min(MAX_COLS - 1, col + a.cols - 1) } });
    }
    return out;
}
/**
 * For saving: freeBlock for each legacy array formula's cell, worked out once a sheet (null where
 * the cell holds none, or one that fills a block here).
 */
export function blockFinder() {
    const bySheet = new Map();
    return (s, k) => {
        const c = s.cells.get(k), a = c?.array;
        if (!a || a.rows * a.cols === 1 || !c.input?.startsWith('=') || s.spills.has(k))
            return null;
        let on = bySheet.get(s);
        if (!on)
            bySheet.set(s, (on = { others: legacyBlocks(s), got: new Map() }));
        let R = on.got.get(k);
        if (R === undefined)
            on.got.set(k, (R = freeBlock(s, k, a, on.others)));
        return R;
    };
}
/** The cells of a legacy array formula's block (other than its own) with values kept from the file. */
export function keptBlockCells(s, k) {
    const cell = s.cells.get(k);
    const block = cell && kept.get(cell)?.block;
    if (!block || !cell.array)
        return [];
    return block.filter((b) => b.dr < cell.array.rows && b.dc < cell.array.cols).map((b) => keyOf(rowOf(k) + b.dr, colOf(k) + b.dc));
}
/** The other cells of a legacy array formula's block whose values in the file differ from the errors worked out here. */
function blockValues(s, k, size, list) {
    const r0 = rowOf(k), c0 = colOf(k);
    const out = [];
    const take = (x, fv) => {
        const dr = rowOf(x) - r0, dc = colOf(x) - c0;
        if (x === k || dr < 0 || dc < 0 || dr >= size.rows || dc >= size.cols)
            return;
        const value = valueOf(fv);
        // (a block this program fills with no array, its formula being one it can't read, holds nothing here)
        const now = s.values.get(x);
        if (now === undefined ? isError(s.values.get(k)) && !s.spills.has(k) && !s.spillOwner.has(x) : differs(value, now))
            out.push({ dr, dc, value });
    };
    if (size.rows * size.cols <= list.size) {
        for (let dr = 0; dr < size.rows; dr++)
            for (let dc = 0; dc < size.cols; dc++) {
                const x = keyOf(r0 + dr, c0 + dc);
                const fv = list.get(x);
                if (fv)
                    take(x, fv);
            }
    }
    else
        for (const [x, fv] of list)
            take(x, fv);
    return out.length ? out : undefined;
}
/** The most references (and names looked through) one formula's references are gathered from, its names' included. */
const MAX_NAME_REFS = 100_000;
/**
 * The references a formula reads, with those of the names it uses (null when it can't be read here). `used`
 * gathers what the names it uses stand for (and which words of it are no name now, so one made later counts):
 * only a formula that uses a name is changed by a name being added or given another meaning.
 */
function refsOf(book, home, text, depth = 0, used, budget = { left: MAX_NAME_REFS }) {
    let toks;
    try {
        toks = tokenize(text.startsWith('=') ? text.slice(1) : text);
    }
    catch {
        return null;
    }
    const refs = formulaRefs(text);
    // (names that each use other names many times over stand for a number of references growing with each
    // level, about 100 million for four levels of 100: past MAX_NAME_REFS read through all of them, the
    // formula counts as one whose references can't be read here; outside review of PR #1310)
    budget.left -= refs.length + 1;
    if (budget.left < 0)
        return null;
    for (const t of toks) {
        if (t.t !== 'name' && t.t !== 'fn')
            continue;
        // (what INDIRECT and OFFSET read is worked out, not written in the formula)
        if (t.t === 'fn' && (t.v === 'INDIRECT' || t.v === 'OFFSET'))
            return null;
        // (the formula's sheet's own name wins over the workbook's, as when it is worked out)
        const n = resolveName(book.names, t.v, home);
        if (used)
            used.h = (used.h + (n ? nameSig(n) : hash(`no|${t.v.toLowerCase()}`))) >>> 0;
        if (!n)
            continue;
        const more = depth < 4 ? refsOf(book, n.sheet ?? home, n.formula, depth + 1, used, budget) : null;
        if (!more)
            return null;
        pushAll(refs, more);
    }
    return refs;
}
/** The most blocks a Reader keeps what it found in (the rest are added up again each time they are read). */
const MAX_RANGES = 200_000;
/** What the cells a formula reads hold now, as one number; and the formula cells with kept values among them. */
class Reader {
    book;
    ranges = new Map();
    /** Each sheet's values by column: the rows holding one and the running sums of their numbers (so a range's is two lookups a column, however many ranges are read). */
    index = new Map();
    constructor(book) {
        this.book = book;
    }
    columns(sheet) {
        let cols = this.index.get(sheet);
        if (cols)
            return cols;
        const by = new Map();
        for (const [k, v] of sheet.values) {
            if (v === null)
                continue;
            const c = colOf(k);
            const list = by.get(c);
            const item = [rowOf(k), hash(`${k}|${valueText(v)}`)];
            if (list)
                list.push(item);
            else
                by.set(c, [item]);
        }
        cols = new Map();
        for (const [c, list] of by) {
            list.sort((a, b) => a[0] - b[0]);
            let run = 0;
            cols.set(c, { rows: list.map((x) => x[0]), pre: list.map((x) => (run = (run + x[1]) >>> 0)) });
        }
        this.index.set(sheet, cols);
        return cols;
    }
    /** What the values in a block add up to (each cell's number from its place and value, a gap holding none). */
    sum(sheet, r1, c1, r2, c2) {
        const cols = this.columns(sheet);
        const bound = (rows, x) => {
            let lo = 0, hi = rows.length;
            while (lo < hi) {
                const mid = (lo + hi) >> 1;
                if (rows[mid] < x)
                    lo = mid + 1;
                else
                    hi = mid;
            }
            return lo;
        };
        let t = 0;
        const one = (e) => {
            if (!e)
                return;
            const a = bound(e.rows, r1), b = bound(e.rows, r2 + 1);
            if (b > a)
                t = (t + e.pre[b - 1] - (a > 0 ? e.pre[a - 1] : 0)) >>> 0;
        };
        if (c2 - c1 + 1 <= cols.size)
            for (let c = c1; c <= c2; c++)
                one(cols.get(c));
        else
            for (const [c, e] of cols)
                if (c >= c1 && c <= c2)
                    one(e);
        return t;
    }
    sig(s, refs, keptIn) {
        let h = 0;
        for (const r of refs) {
            const sheets = r.sheet ? this.sheetsOf(r.sheet) : [s];
            if (!sheets.length) {
                h = (h + hash(`missing ${r.sheet}`)) >>> 0;
                continue;
            }
            for (const sheet of sheets)
                h = (h + this.one(sheet, r, keptIn)) >>> 0;
        }
        return h;
    }
    /** The sheets a reference's sheet part names: one, or each of a 3-D reference's ('Jan:Mar'!B2) from first to last. */
    sheetsOf(name) {
        const one = this.book.sheetNamed(name);
        if (one)
            return [one];
        const at = name.indexOf(':');
        if (at < 0)
            return [];
        const i = this.book.sheets.indexOf(this.book.sheetNamed(name.slice(0, at)));
        const j = this.book.sheets.indexOf(this.book.sheetNamed(name.slice(at + 1)));
        if (i < 0 || j < 0)
            return [];
        return this.book.sheets.slice(Math.min(i, j), Math.max(i, j) + 1);
    }
    one(sheet, r, keptIn) {
        const b = r.b ?? r.a;
        let r1 = Math.min(r.a.row, b.row), r2 = r.kind === 'cols' ? MAX_ROWS - 1 : Math.max(r.a.row, b.row);
        let c1 = Math.min(r.a.col, b.col), c2 = Math.max(r.a.col, b.col);
        // (A1#: the whole block A1's array spills into now, not A1 alone)
        const sp = r.spill ? sheet.spills.get(keyOf(r.a.row, r.a.col)) : undefined;
        if (sp)
            ({ r1, c1, r2, c2 } = sp);
        const id = `${sheet.uid}|${r1}|${c1}|${r2}|${c2}`;
        let got = this.ranges.get(id);
        if (got === undefined) {
            // (an empty sheet's blocks hold nothing, and are not kept; nor more blocks than MAX_RANGES, as a
            // 3-D reference reads each sheet it spans: many such formulas over many sheets would fill the memory)
            got = sheet.values.size ? this.sum(sheet, r1, c1, r2, c2) : 0;
            if (sheet.values.size && this.ranges.size < MAX_RANGES)
                this.ranges.set(id, got);
        }
        keptIn?.(sheet, r1, c1, r2, c2);
        return hash(`${id}|${got}`);
    }
}
/**
 * After a file is read and worked out: keep the file's value for each formula that gives an
 * error here but had another value in the file. `values` are the formula cells' values in the
 * file, with those of the other cells legacy array formulas fill.
 */
export function keepFileValues(book, values) {
    const reader = new Reader(book);
    let unreadable = false;
    for (const [s, list] of values) {
        for (const [k, fv] of list) {
            const cell = s.cells.get(k);
            const now = s.values.get(k);
            if (!cell?.input?.startsWith('=') || !isError(now))
                continue;
            const value = valueOf(fv);
            const block = cell.array && cell.array.rows * cell.array.cols > 1 ? blockValues(s, k, cell.array, list) : undefined;
            if (!differs(value, now) && !block)
                continue;
            const used = { h: 0 };
            const refs = refsOf(book, s, cell.input, 0, used);
            if (!refs)
                unreadable = true;
            kept.set(cell, { value, sig: refs ? (reader.sig(s, refs) + used.h) >>> 0 : null, ...(block ? { block } : {}) });
        }
    }
    if (unreadable)
        bookSigs.set(book, inputsSig(book));
}
/**
 * For saving: the kept value of a formula cell, while its formula and what it reads are unchanged
 * and it still gives an error here (undefined otherwise: the cell's own value is saved).
 */
export function fileValues(book, blocks = blockFinder()) {
    const reader = new Reader(book);
    const done = new Map();
    let bookSig;
    // the cells with kept values and the other formula cells, by sheet (a kept value read through them stays only
    // while those that have one do: a formula between with no kept value of its own passes it on)
    // (as a list and a set, so a range is looked through cell by cell when it is the smaller)
    let formulaKeys = null;
    const formulaCells = () => {
        if (formulaKeys)
            return formulaKeys;
        formulaKeys = new Map();
        for (const s of book.sheets) {
            const list = [];
            for (const [k, c] of s.cells)
                if (kept.has(c) || c.input?.startsWith('='))
                    list.push(k);
            if (list.length)
                formulaKeys.set(s, { list, set: new Set(list) });
        }
        return formulaKeys;
    };
    /** Collects the formula cells inside the ranges a formula reads. */
    const collect = (into) => (sheet, r1, c1, r2, c2) => {
        const on = formulaCells().get(sheet);
        if (!on)
            return;
        if ((r2 - r1 + 1) * (c2 - c1 + 1) <= on.list.length) {
            for (let r = r1; r <= r2; r++)
                for (let c = c1; c <= c2; c++)
                    if (on.set.has(keyOf(r, c)))
                        into.push([sheet, keyOf(r, c)]);
            return;
        }
        for (const x of on.list) {
            const row = rowOf(x), col = colOf(x);
            if (row >= r1 && row <= r2 && col >= c1 && col <= c2)
                into.push([sheet, x]);
        }
    };
    // formulas with no kept value that were looked through, and found to read no kept value that changed
    const passed = new Set();
    /** Whether the kept values among what these cells read (through formulas with none of their own) are as they were. */
    const through = (first) => {
        const stack = [...first];
        const seen = new Set();
        while (stack.length) {
            const [sheet, x] = stack.pop();
            const cell = sheet.cells.get(x);
            if (!cell)
                continue;
            if (kept.has(cell)) {
                if (!valid(sheet, x))
                    return false;
                continue;
            }
            if (passed.has(cell) || seen.has(cell))
                continue;
            seen.add(cell);
            // (one that can't be read here, as INDIRECT's, is not looked through)
            const refs = cell.input?.startsWith('=') ? refsOf(book, sheet, cell.input) : null;
            if (refs)
                reader.sig(sheet, refs, collect(stack));
        }
        for (const c of seen)
            passed.add(c);
        return true;
    };
    const valid = (s, k) => {
        const cell = s.cells.get(k);
        const entry = cell ? kept.get(cell) : undefined;
        if (!cell || !entry)
            return true;
        const had = done.get(cell);
        if (had !== undefined)
            return had;
        // (a formula reading itself in a loop counts as unchanged while the rest of it is)
        done.set(cell, true);
        let ok;
        if (entry.sig === null) {
            bookSig ??= inputsSig(book);
            ok = bookSig === bookSigs.get(book);
        }
        else {
            const used = { h: 0 };
            const refs = refsOf(book, s, cell.input ?? '', 0, used) ?? [];
            const inside = [];
            ok = ((reader.sig(s, refs, collect(inside)) + used.h) >>> 0) === entry.sig;
            ok &&= through(inside);
        }
        done.set(cell, ok);
        return ok;
    };
    // the cells of legacy array formulas' blocks with kept values, by sheet: their formula's cell, and the value
    let members = null;
    const memberOf = (s, k) => {
        if (!members) {
            members = new Map();
            for (const sh of book.sheets) {
                const m = new Map();
                for (const [at, c] of sh.cells) {
                    const block = kept.get(c)?.block;
                    if (!block || !c.array)
                        continue;
                    for (const b of block)
                        if (b.dr < c.array.rows && b.dc < c.array.cols)
                            m.set(keyOf(rowOf(at) + b.dr, colOf(at) + b.dc), [at, b.value]);
                }
                if (m.size)
                    members.set(sh, m);
            }
        }
        return members.get(s)?.get(k);
    };
    return (s, k) => {
        const now = s.values.get(k);
        // (a cell of a legacy array formula's block that holds no array here has no value at all)
        if (now !== undefined && !isError(now))
            return undefined;
        const cell = s.cells.get(k);
        const entry = cell ? kept.get(cell) : undefined;
        if (entry)
            return valid(s, k) ? entry.value : undefined;
        // a cell its array formula fills (while nothing has been typed there)
        const m = cell?.input ? undefined : memberOf(s, k);
        if (!m || !isError(s.values.get(m[0])) || !valid(s, m[0]))
            return undefined;
        // (a cell with no value here is one of a block that holds no array here: kept while nothing is in the block's way)
        if (now === undefined && !blocks(s, m[0]))
            return undefined;
        return m[1];
    };
}
