// JSON written exactly as Chem SI Assistant writes it (Python's json.dumps(obj, indent=2,
// ensure_ascii=False) plus a newline), so a project saved here and there gives the same
// files and a sync program or git sees only what really changed.
//
// The one thing JavaScript loses on reading is a whole number written as a decimal ("5.0",
// which Python keeps as a float): reading remembers where those were, and writing puts the
// ".0" back, also when the value there has been changed since.
import { withoutBom } from '../text/bom';
/** Values read as decimals: the objects and arrays they are in, and their keys ("*" in a list: every number in it). */
const floats = new WeakMap();
/**
 * Settings SI Assistant always keeps as decimals (its number boxes give decimals: "caption_size": 9.0),
 * so one set here is written the same way even when it is whole and the object holding it was made
 * anew. One a person typed whole into the file by hand ("hrms_tolerance_ppm": 5) stays whole until it changes.
 */
const FLOAT_KEYS = new Set(['hrms_tolerance_ppm', 'id_size', 'struct_scale', 'auto_min_scale', 'caption_size', 'struct_frame_width', 'spectrum_frame_width']);
/** Whole numbers kept as the file wrote them while they are unchanged: ones too large to hold exactly, and whole ones under a decimal's key. */
const written = new WeakMap();
/** Mark `key` of `holder` as a decimal (written with ".0" when whole). */
export function markFloat(holder, key) {
    let set = floats.get(holder);
    if (!set)
        floats.set(holder, (set = new Set()));
    set.add(String(key));
}
/** Copy the decimal marks of `from`'s own keys to `to` (after copying an object with {...from}). */
export function copyFloats(from, to) {
    const set = floats.get(from);
    if (set)
        for (const k of set)
            markFloat(to, k);
    const as = written.get(from);
    if (as) {
        let mine = written.get(to);
        if (!mine)
            written.set(to, (mine = new Map()));
        for (const [k, x] of as)
            if (!mine.has(k))
                mine.set(k, x);
    }
}
/** A copy of JSON data, all the way down, that is written as the original would be (structuredClone loses which numbers are decimals). */
export function cloneJson(v) {
    if (v === null || typeof v !== 'object')
        return v;
    const out = (Array.isArray(v) ? v.map((x) => cloneJson(x)) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cloneJson(x)])));
    // ("__proto__" stays an ordinary key, as when it was read: Object.fromEntries makes it an own key, each value copied once)
    copyFloats(v, out);
    return out;
}
export const isFloat = (holder, key) => {
    const set = floats.get(holder);
    if (!set)
        return false;
    // (a list of decimals stays one when items are added, taken out or moved)
    return Array.isArray(holder) && set.has('*') ? true : set.has(String(key));
};
/** Read JSON text (a byte-order mark at the start is skipped, as Python's utf-8-sig does). */
export function parsePyJson(text) {
    text = withoutBom(text);
    let i = 0;
    const n = text.length;
    const fail = (what) => { throw new SyntaxError(`${what} at character ${i}`); };
    const ws = () => { while (i < n && (text[i] === ' ' || text[i] === '\n' || text[i] === '\r' || text[i] === '\t'))
        i++; };
    const str = () => {
        // the quote is at i
        const start = ++i;
        let simple = true;
        while (i < n && text[i] !== '"') {
            if (text[i] === '\\') {
                simple = false;
                i += 2;
            }
            else
                i++;
        }
        if (i >= n)
            fail('Unterminated string');
        const raw = text.slice(start, i++);
        return simple ? raw : JSON.parse(`"${raw}"`);
    };
    const keep = (holder, key, v, raw) => {
        let m = written.get(holder);
        if (!m)
            written.set(holder, (m = new Map()));
        m.set(String(key), { v, text: raw });
    };
    // returns [value, written as a decimal, a whole number's own text]
    const val = () => {
        ws();
        const c = text[i];
        if (c === '{') {
            i++;
            const o = {};
            ws();
            if (text[i] === '}') {
                i++;
                return [o, false];
            }
            for (;;) {
                ws();
                if (text[i] !== '"')
                    fail('Expected a key');
                const k = str();
                ws();
                if (text[i++] !== ':')
                    fail('Expected ":"');
                const [v, f, raw] = val();
                // (a key read twice: the last wins, as in Python; "__proto__" stays an ordinary key)
                Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
                if (f)
                    markFloat(o, k);
                else {
                    floats.get(o)?.delete(k);
                    if (raw !== undefined && (FLOAT_KEYS.has(k) || !Number.isSafeInteger(v)))
                        keep(o, k, v, raw);
                    else
                        written.get(o)?.delete(k);
                }
                ws();
                const d = text[i++];
                if (d === '}')
                    return [o, false];
                if (d !== ',')
                    fail('Expected "," or "}"');
            }
        }
        if (c === '[') {
            i++;
            const a = [];
            ws();
            if (text[i] === ']') {
                i++;
                return [a, false];
            }
            let numbers = 0, decimals = 0;
            for (;;) {
                const [v, f, raw] = val();
                if (typeof v === 'number') {
                    numbers++;
                    if (f)
                        decimals++;
                }
                if (f)
                    markFloat(a, a.length);
                else if (raw !== undefined && !Number.isSafeInteger(v))
                    keep(a, a.length, v, raw);
                a.push(v);
                ws();
                const d = text[i++];
                if (d === ']') {
                    if (numbers && numbers === decimals)
                        floats.set(a, new Set(['*']));
                    return [a, false];
                }
                if (d !== ',')
                    fail('Expected "," or "]"');
            }
        }
        if (c === '"')
            return [str(), false];
        if (text.startsWith('true', i)) {
            i += 4;
            return [true, false];
        }
        if (text.startsWith('false', i)) {
            i += 5;
            return [false, false];
        }
        if (text.startsWith('null', i)) {
            i += 4;
            return [null, false];
        }
        // Python writes NaN and Infinity too (json.dumps allows them by default)
        if (text.startsWith('NaN', i)) {
            i += 3;
            return [NaN, true];
        }
        if (text.startsWith('Infinity', i)) {
            i += 8;
            return [Infinity, true];
        }
        if (text.startsWith('-Infinity', i)) {
            i += 9;
            return [-Infinity, true];
        }
        const m = /^-?\d+(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i, i + 400));
        if (!m)
            fail('Unexpected character');
        i += m[0].length;
        const float = !!(m[1] || m[2]);
        return [Number(m[0]), float, float ? undefined : m[0]];
    };
    const [v] = val();
    ws();
    if (i < n)
        fail('Unexpected text after the JSON');
    return v;
}
/** A decimal as Python's repr writes it: "5.0", "0.1", "1e-05", "1.5e+16". */
export function pyFloat(x) {
    if (Number.isNaN(x))
        return 'NaN';
    if (!Number.isFinite(x))
        return x > 0 ? 'Infinity' : '-Infinity';
    if (x === 0)
        return Object.is(x, -0) ? '-0.0' : '0.0';
    // the shortest digits that read back as x, and the exponent
    const [mant, expText] = x.toExponential().split('e');
    const exp = Number(expText);
    const neg = mant.startsWith('-');
    const digits = mant.replace('-', '').replace('.', '');
    let out;
    if (exp >= -4 && exp < 16) {
        if (exp >= 0) {
            const whole = digits.length > exp + 1 ? digits.slice(0, exp + 1) : digits.padEnd(exp + 1, '0');
            const frac = digits.slice(exp + 1);
            out = `${whole}.${frac || '0'}`;
        }
        else
            out = `0.${'0'.repeat(-exp - 1)}${digits}`;
    }
    else {
        const m = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
        out = `${m}e${exp < 0 ? '-' : '+'}${String(Math.abs(exp)).padStart(2, '0')}`;
    }
    return (neg ? '-' : '') + out;
}
/** A string as Python writes it with ensure_ascii=False. */
function pyString(s) {
    // JSON.stringify escapes the same characters (", \, control characters) the same way, but
    // writes a lone surrogate as \udxxx where Python keeps it; Python can't then save it as UTF-8 either
    return JSON.stringify(s);
}
function write(v, indent, out, holder, key) {
    if (v === null || v === undefined) {
        out.push('null');
        return;
    }
    if (typeof v === 'boolean') {
        out.push(v ? 'true' : 'false');
        return;
    }
    if (typeof v === 'number') {
        const was = holder ? written.get(holder)?.get(String(key)) : undefined;
        if (was && was.v === v)
            out.push(was.text === '-0' ? '0' : was.text);
        else if (holder && (isFloat(holder, key) || (!Array.isArray(holder) && FLOAT_KEYS.has(String(key)))))
            out.push(pyFloat(v));
        // (Python writes a whole number's every digit, however large)
        else if (Number.isInteger(v))
            out.push(Math.abs(v) >= 1e21 ? BigInt(v).toString() : String(v));
        else
            out.push(pyFloat(v));
        return;
    }
    if (typeof v === 'string') {
        out.push(pyString(v));
        return;
    }
    const inner = indent + '  ';
    if (Array.isArray(v)) {
        if (!v.length) {
            out.push('[]');
            return;
        }
        out.push('[\n');
        v.forEach((x, k) => {
            if (k)
                out.push(',\n');
            out.push(inner);
            write(x, inner, out, v, k);
        });
        out.push('\n', indent, ']');
        return;
    }
    const o = v;
    const keys = Object.keys(o).filter((k) => o[k] !== undefined);
    if (!keys.length) {
        out.push('{}');
        return;
    }
    out.push('{\n');
    keys.forEach((k, j) => {
        if (j)
            out.push(',\n');
        out.push(inner, pyString(k), ': ');
        write(o[k], inner, out, o, k);
    });
    out.push('\n', indent, '}');
}
/** JSON text as Chem SI Assistant writes it, with the newline at the end. */
export function dumpPyJson(v) {
    const out = [];
    write(v, '', out, null, '');
    return out.join('') + '\n';
}
