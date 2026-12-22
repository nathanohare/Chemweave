// Reading CIF files (Crystallographic Information File, version 1.1) for X-ray structures.
// Ported from Chem SI Assistant (si_assistant/core/cif.py, same author and licence).
//
// `readCif(text)` gives the file's data blocks; each holds its single items (tag → value as
// written) and its loops (tables of values). Values stay text; `cifNumber()` reads "12.345(6)"
// as 12.345, and "?" / "." (unknown / not applicable) as null. `cifPlain()` turns CIF's own text
// codes ("Mo K\a", "\%A^3^") into plain characters.
//
// The syntax handled is CIF 1.1's: comments (#), data_ blocks, loop_ tables, tags (_name), values
// unquoted, 'quoted', "quoted" (a quote ends a value only when white space follows it) or as text
// fields between lines starting with ";". Save frames and global_ blocks (dictionaries, not
// structures) are skipped. A damaged file never throws: what can be read is returned.
export class CifBlock {
    name;
    /** Tag (lower case) → value. */
    items = new Map();
    loops = [];
    constructor(name) {
        this.name = name;
    }
    /** The value of the first of `tags` the block has (a single item, or a loop's only row); null if none (or only "?" / "."). */
    get(...tags) {
        for (let tag of tags) {
            tag = tag.toLowerCase();
            let value = this.items.get(tag);
            if (value === undefined) {
                const loop = this.loopWith(tag);
                if (loop && loop.get(tag).length === 1)
                    value = loop.get(tag)[0];
            }
            if (value !== undefined && value !== '?' && value !== '.')
                return value;
        }
        return null;
    }
    loopWith(tag) {
        tag = tag.toLowerCase();
        return this.loops.find((l) => l.has(tag)) ?? null;
    }
    /** The rows of the loop holding `tag`, each {tag: value}. */
    rows(tag) {
        const loop = this.loopWith(tag);
        if (!loop)
            return [];
        const n = Math.min(...[...loop.values()].map((v) => v.length));
        const out = [];
        for (let k = 0; k < n; k++)
            out.push(new Map([...loop].map(([t, v]) => [t, v[k]])));
        return out;
    }
}
function tokens(text) {
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let i = 0;
    /** The line at i is the one whose semicolon closed a text field. */
    let closed = false;
    while (i < lines.length) {
        const line = lines[i];
        let pos = 0;
        if (line.startsWith(';') && !closed) {
            // a text field, to the next ";" line
            const body = [line.slice(1)];
            i++;
            while (i < lines.length && !lines[i].startsWith(';'))
                body.push(lines[i++]);
            out.push(['value', body.join('\n').trim()]);
            // (more values can follow the closing semicolon on its line: CIF 1.1 syntax, a text field ends with <eol>;)
            closed = true;
            continue;
        }
        if (closed) {
            pos = 1;
            closed = false;
        }
        const n = line.length;
        while (pos < n) {
            const ch = line[pos];
            if (ch === ' ' || ch === '\t') {
                pos++;
                continue;
            }
            if (ch === '#')
                break;
            if (ch === "'" || ch === '"') {
                // quoted: ends at the quote followed by white space (or the line's end)
                let end = pos + 1;
                while (end < n && !(line[end] === ch && (end + 1 === n || line[end + 1] === ' ' || line[end + 1] === '\t')))
                    end++;
                out.push(['value', line.slice(pos + 1, end)]);
                pos = end + 1;
                continue;
            }
            let end = pos;
            while (end < n && line[end] !== ' ' && line[end] !== '\t')
                end++;
            const word = line.slice(pos, end);
            pos = end;
            const low = word.toLowerCase();
            if (word.startsWith('_'))
                out.push(['tag', low]);
            else if (low === 'loop_')
                out.push(['loop', '']);
            else if (low.startsWith('data_'))
                out.push(['data', word.slice(5)]);
            else if (low.startsWith('save_'))
                out.push(['save', word.slice(5)]);
            else if (low === 'global_')
                out.push(['global', '']);
            else if (low === 'stop_')
                out.push(['stop', '']);
            else
                out.push(['value', word]);
        }
        i++;
    }
    return out;
}
/** The data blocks of a CIF file's text. */
export function readCif(text) {
    const blocks = [];
    let block = null;
    const t = tokens(text);
    let inSave = false;
    for (let k = 0; k < t.length;) {
        const [kind, value] = t[k];
        if (kind === 'data') {
            block = new CifBlock(value);
            blocks.push(block);
            inSave = false;
            k++;
        }
        else if (kind === 'save' || kind === 'global') {
            inSave = kind === 'save' && !!value;
            if (kind === 'global')
                block = null;
            k++;
        }
        else if (kind === 'loop') {
            const tags = [];
            k++;
            while (k < t.length && t[k][0] === 'tag')
                tags.push(t[k++][1]);
            const values = [];
            while (k < t.length && t[k][0] === 'value')
                values.push(t[k++][1]);
            if (block && !inSave && tags.length) {
                // (each value goes to its column in one pass over the values, not one pass for each column)
                const columns = tags.map(() => []);
                for (let i = 0; i < values.length; i++)
                    columns[i % tags.length].push(values[i]);
                block.loops.push(new Map(tags.map((tag, j) => [tag, columns[j]])));
            }
        }
        else if (kind === 'tag') {
            if (k + 1 < t.length && t[k + 1][0] === 'value') {
                if (block && !inSave)
                    block.items.set(value, t[k + 1][1]);
                k += 2;
            }
            else
                k++;
        }
        else
            k++;
    }
    return blocks;
}
const NUMBER = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)(?:\((\d+)\))?\s*$/;
/** "12.345(6)" → 12.345; "?", ".", null or text → null. */
export function cifNumber(value) {
    if (value == null)
        return null;
    const m = NUMBER.exec(value);
    return m ? parseFloat(m[1]) : null;
}
/** "12.345(6)" → 0.006 (the standard uncertainty in the last digits); null if none. */
export function cifUncertainty(value) {
    if (value == null)
        return null;
    const m = NUMBER.exec(value);
    if (!m || !m[2])
        return null;
    const [digits, exp] = m[1].split(/[eE]/);
    const decimals = digits.includes('.') ? digits.split('.')[1].length : 0;
    // the uncertainty is in the last digit of the mantissa, scaled by the exponent: 1.5e-3(2) is ±0.0002
    // (as one number, 2e-324: 2 * 10 ** -324 would be 0, the power of ten being too small to hold)
    // (the digits as written: parseInt of 22 or more would print as 1e+21, and 1e+21e-3 is not a number)
    // (and a power of ten past what a number's exponent can be, 1e1000000000000000000000(5), is worked out as before,
    // to Infinity or 0: written as text it would be 5e1e+21, not a number; outside review of #1304)
    const e = (exp ? parseInt(exp, 10) : 0) - decimals;
    return Number.isSafeInteger(e) ? Number(`${m[2]}e${e}`) : parseInt(m[2], 10) * 10 ** e;
}
// CIF's text codes (International Tables, CIF 1.1 "markup"): \a α, \b β, \q θ, \l λ, \m μ,
// \s σ, \r ρ, \%A Å, \% °, ^…^ superscript, ~…~ subscript.
const GREEK = {
    a: 'α', b: 'β', g: 'γ', d: 'δ', e: 'ε', z: 'ζ', h: 'η', q: 'θ', i: 'ι', k: 'κ', l: 'λ', m: 'μ', n: 'ν', x: 'ξ', p: 'π', r: 'ρ',
    s: 'σ', t: 'τ', f: 'φ', c: 'χ', y: 'ψ', w: 'ω', A: 'Α', B: 'Β', G: 'Γ', D: 'Δ', Q: 'Θ', L: 'Λ', P: 'Π', S: 'Σ', F: 'Φ', Y: 'Ψ', W: 'Ω',
};
/** CIF text codes as plain characters (super- and subscript marks left in). */
export function cifPlain(value) {
    return value.replace(/\\%A/g, 'Å').replace(/\\%/g, '°').replace(/\\([A-Za-z])/g, (_, c) => GREEK[c] ?? c);
}
/** CIF text codes as the app's chemistry text marks: "R~int~" → "R_{int}", "\%A^3^" → "Å^{3}". */
export function cifMarked(value) {
    return cifPlain(value).replace(/\^([^^]+)\^/g, '^{$1}').replace(/~([^~]+)~/g, '_{$1}');
}
