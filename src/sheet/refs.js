// Cell addresses as Excel writes them: columns A, B … Z, AA …, rows from 1, "$" for a part that
// stays put when a formula is copied. Inside the program rows and columns count from 0.
/** Excel's limits: 16,384 columns (A to XFD) and 1,048,576 rows. */
export const MAX_COLS = 16384;
export const MAX_ROWS = 1048576;
/** One number for a cell, for maps keyed by cell. */
export const keyOf = (row, col) => row * MAX_COLS + col;
export const rowOf = (key) => Math.floor(key / MAX_COLS);
export const colOf = (key) => key % MAX_COLS;
/** Column 0 → "A", 26 → "AA". */
export function colName(col) {
    let s = '';
    for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26))
        s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    return s;
}
/** "A" → 0, "aa" → 26; −1 when not a column name. */
export function colIndex(name) {
    if (!/^[A-Za-z]{1,3}$/.test(name))
        return -1;
    let n = 0;
    for (const ch of name.toUpperCase())
        n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1 < MAX_COLS ? n - 1 : -1;
}
/** "B3" for row 2, column 1. */
export const cellName = (row, col) => `${colName(col)}${row + 1}`;
/** "$B$3" → a reference; null when not a cell address. */
export function parseCellRef(s) {
    const m = /^(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})$/.exec(s);
    if (!m)
        return null;
    const col = colIndex(m[2]);
    const row = Number(m[4]) - 1;
    if (col < 0 || row < 0 || row >= MAX_ROWS)
        return null;
    return { row, col, absCol: m[1] === '$', absRow: m[3] === '$' };
}
export function formatCellRef(r) {
    return `${r.absCol ? '$' : ''}${colName(r.col)}${r.absRow ? '$' : ''}${r.row + 1}`;
}
/** "A1:C5" (or one cell, "B2") → a range, corners in order; null when not one. */
export function parseRange(s) {
    const [a, b = a] = s.split(':');
    const p = parseCellRef(a.replace(/\$/g, '')), q = parseCellRef(b.replace(/\$/g, ''));
    if (!p || !q)
        return null;
    return normRange({ r1: p.row, c1: p.col, r2: q.row, c2: q.col });
}
export function normRange(r) {
    return { r1: Math.min(r.r1, r.r2), c1: Math.min(r.c1, r.c2), r2: Math.max(r.r1, r.r2), c2: Math.max(r.c1, r.c2) };
}
/** "A1:C5", or "B2" for a single cell. */
export function rangeName(r) {
    const a = cellName(r.r1, r.c1), b = cellName(r.r2, r.c2);
    return a === b ? a : `${a}:${b}`;
}
export const inRange = (r, row, col) => row >= r.r1 && row <= r.r2 && col >= r.c1 && col <= r.c2;
/** Whether a range lies inside the sheet's bounds (0..MAX_ROWS-1, 0..MAX_COLS-1). */
export const fitsOnSheet = (r) => r.r1 >= 0 && r.c1 >= 0 && r.r2 < MAX_ROWS && r.c2 < MAX_COLS;
export const rangesOverlap = (a, b) => a.r1 <= b.r2 && b.r1 <= a.r2 && a.c1 <= b.c2 && b.c1 <= a.c2;
export const sameRange = (a, b) => a.r1 === b.r1 && a.c1 === b.c1 && a.r2 === b.r2 && a.c2 === b.c2;
/** Number of cells in a range. */
export const rangeSize = (r) => (r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1);
/**
 * Why Excel would refuse a sheet name, or null when it takes it: 1 to 31 characters, none of
 * \ / ? * [ ] :, no apostrophe at the start or end, not "History" (Excel keeps it), and not the
 * name of another sheet in `others`, capitals or not.
 */
export function sheetNameProblem(name, others = []) {
    if (!name)
        return 'A sheet needs a name.';
    if (name.length > 31)
        return 'A sheet name can be at most 31 characters long.';
    if (/[\\/?*[\]:]/.test(name))
        return 'A sheet name can\'t hold any of \\ / ? * [ ] :';
    if (/^'|'$/.test(name))
        return 'A sheet name can\'t start or end with an apostrophe.';
    if (name.toLowerCase() === 'history')
        return 'Excel keeps the sheet name "History" for itself.';
    if (others.some((o) => o.toLowerCase() === name.toLowerCase()))
        return `There is already a sheet called "${name}".`;
    return null;
}
/** A sheet name Excel takes, made from any text (see sheetNameProblem): "Name (2)" when `others` has it already. */
export function fixSheetName(name, others = []) {
    const cut = (t, room = 31) => t.slice(0, room).replace(/^'+|'+$/g, '');
    let b = cut(name.replace(/[\\/?*[\]:]/g, '_')) || 'Sheet1';
    if (b.toLowerCase() === 'history')
        b += '_';
    if (!sheetNameProblem(b, others))
        return b;
    for (let n = 2;; n++) {
        const t = `${cut(b, 31 - String(n).length - 3)} (${n})`;
        if (!sheetNameProblem(t, others))
            return t;
    }
}
/** A sheet name as a formula writes it: quoted when it has spaces or other characters. */
export function quoteSheet(name) {
    // (a name Excel could read as a cell (S1, Q1, FY2024), as row and column (R1C1) or as TRUE or FALSE is quoted too)
    const bare = /^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) && !parseCellRef(name) && !/^R(\d+)?C(\d+)?$|^[RC]$/i.test(name) && !/^(true|false)$/i.test(name);
    return bare ? name : `'${name.replace(/'/g, "''")}'`;
}
/** The sheet part of a 3-D reference from sheet a through sheet b, as Excel writes it: Sheet1:Sheet3, or 'My data:Other'
 * quoted as a whole when either name needs quotes (Excel can't read 'My data':'Other'). */
export function quoteSheets(a, b) {
    if (a === b)
        return quoteSheet(a);
    const qa = quoteSheet(a), qb = quoteSheet(b);
    return qa === a && qb === b ? `${a}:${b}` : `'${`${a}:${b}`.replace(/'/g, "''")}'`;
}
/** What a command that inserts rows or columns says when it would push cells with something in them off the sheet (Excel's own refusal, in plain words). */
export const SHIFT_OFF_SHEET = 'To prevent possible loss of data, Chemweave cannot shift nonblank cells off of the worksheet. Clear or move the cells at the end of the sheet first.';
