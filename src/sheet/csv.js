// Tables as text: CSV files, and the tab-separated text Excel puts on the clipboard. Quoting
// follows RFC 4180 as Excel writes it: a field with a separator, a quote or a line break in it
// is put in double quotes, with its quotes doubled.
import { withoutBom } from '../text/bom';
/** Split text into rows of fields. `sep` 'auto' looks at the first lines to choose tab, comma or semicolon. */
export function parseDelimited(text, sep = 'auto') {
    text = withoutBom(text);
    const s = sep === 'auto' ? detectSeparator(text) : sep;
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;
    let wasQuoted = false;
    let i = 0;
    const n = text.length;
    while (i < n) {
        const ch = text[i];
        if (quoted) {
            if (ch === '"') {
                if (text[i + 1] === '"') {
                    field += '"';
                    i += 2;
                    continue;
                }
                quoted = false;
                i++;
                continue;
            }
            field += ch;
            i++;
            continue;
        }
        if (ch === '"' && field === '') {
            quoted = true;
            wasQuoted = true;
            i++;
            continue;
        }
        if (ch === s) {
            row.push(field);
            field = '';
            wasQuoted = false;
            i++;
            continue;
        }
        if (ch === '\r' || ch === '\n') {
            row.push(field);
            rows.push(row);
            row = [];
            field = '';
            wasQuoted = false;
            i += ch === '\r' && text[i + 1] === '\n' ? 2 : 1;
            continue;
        }
        field += ch;
        i++;
    }
    // (a last line of just "" is a row holding one empty field)
    if (field !== '' || row.length || wasQuoted) {
        row.push(field);
        rows.push(row);
    }
    return rows;
}
/**
 * The separator a table of text most likely uses: tab, semicolon or comma. Each is counted on each
 * line, outside quotes, with quotes read as the parser reads them for that separator (a quote opens
 * a quoted field only at the start of a field; one inside a field is just a character). A separator
 * found the same number of times on every line wins, tab first: so a comma file with one tab in a
 * notes field stays a comma file (#381). Semicolon wins over a steady comma count when the commas
 * all sit between digits, as in a European file whose numbers use decimal commas (1,5;2,5), where
 * commas can outnumber the semicolons, and when it splits each line into more fields. A tab on
 * every line (rows that end early may have fewer) wins too. When none is steady, the one on the
 * most lines (then the most often) wins.
 */
export function detectSeparator(text) {
    const head = text.slice(0, 20000);
    const whole = head.length === text.length;
    const digit = (ch) => ch !== undefined && ch >= '0' && ch <= '9';
    const scan = (sep) => {
        // the count on each line; a line cut off at the end of the head is left out
        const lines = [];
        let count = 0, total = 0, quoted = false, atStart = true, hasText = false, decimal = true;
        const endLine = () => { if (hasText)
            lines.push(count); count = 0; hasText = false; atStart = true; };
        for (let i = 0; i < head.length; i++) {
            const ch = head[i];
            if (quoted) {
                hasText = true;
                if (ch === '"') {
                    if (head[i + 1] === '"')
                        i++;
                    else
                        quoted = false;
                }
                continue;
            }
            if (ch === '\n' || ch === '\r') {
                if (ch === '\r' && head[i + 1] === '\n')
                    i++;
                endLine();
                continue;
            }
            hasText = true;
            if (ch === '"' && atStart) {
                quoted = true;
                atStart = false;
                continue;
            }
            if (ch === sep) {
                count++;
                total++;
                atStart = true;
                if (!digit(head[i - 1]) || !digit(head[i + 1]))
                    decimal = false;
                continue;
            }
            // (a quote after any of the separators may open a field: "Doe, Jane" in a semicolon file
            // holds a comma that isn't one)
            atStart = ch === '\t' || ch === ';' || ch === ',';
        }
        if (whole)
            endLine();
        const steady = lines.length > 0 && lines[0] > 0 && lines.every((n) => n === lines[0]);
        const onLines = lines.filter((n) => n > 0).length;
        return { steady, total, onLines, everyLine: lines.length > 0 && onLines === lines.length, perLine: lines[0] ?? 0, fewest: lines.length ? Math.min(...lines.slice(0, 1000)) : 0, decimal: decimal && total > 0 };
    };
    const tab = scan('\t'), semi = scan(';'), comma = scan(',');
    if (tab.steady)
        return '\t';
    // a tab file whose rows end early still has a tab on every line, at least as many as any steady comma or semicolon count
    const steadyMost = Math.max(semi.steady ? semi.perLine : 0, comma.steady ? comma.perLine : 0);
    if (tab.everyLine && tab.fewest >= steadyMost)
        return '\t';
    // both steady: the one with more fields per line (a name "Smith, J" before three semicolons)
    if (semi.steady && (!comma.steady || comma.decimal || semi.perLine > comma.perLine))
        return ';';
    if (comma.steady)
        return ',';
    const best = [['\t', tab], [';', semi], [',', comma]].reduce((a, b) => (b[1].onLines > a[1].onLines || (b[1].onLines === a[1].onLines && b[1].total > a[1].total) ? b : a));
    return best[1].total ? best[0] : ',';
}
/** Rows of fields as text, quoting where needed (and where `alwaysQuote` says); lines end with CR LF, as Excel's do. */
export function toDelimited(rows, sep = ',', alwaysQuote) {
    const quote = (f) => (alwaysQuote?.(f) || f.includes(sep) || f.includes('"') || f.includes('\n') || f.includes('\r') || (sep !== '\t' && /^\s|\s$/.test(f)) ? `"${f.replace(/"/g, '""')}"` : f);
    return rows.map((r) => r.map(quote).join(sep)).join('\r\n') + (rows.length ? '\r\n' : '');
}
/**
 * Pasted text split into cells: at tabs only, as Excel's Paste does (a column copied from Excel, or
 * from here, comes as lines with no tabs, and a cell holding a comma, "Run 1, repeat", stays one
 * cell). Text with commas or semicolons between its fields is split with Text to Columns, or opened
 * as a CSV file, as in Excel.
 */
export function parsePasted(text) {
    return parseDelimited(text, '\t');
}
