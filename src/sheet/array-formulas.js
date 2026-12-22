// Formulas as Excel saves them, now that arrays spill. A formula from before spilling (one an
// .xlsx file doesn't mark as a dynamic array formula) took one value wherever a block of cells
// stood in for a value: =A1:A9*2 gave the cell in the formula's own row. Excel shows such
// formulas with @ (=@A1:A9*2) to keep their answers, and so does opening one here. Saving, a
// formula that spills or works on arrays is marked as a dynamic array formula; Excel's own
// spellings are used for A1# (ANCHORARRAY), @ (SINGLE) and LET's and LAMBDA's names (_xlpm.).
import { parseFormula, tokenize, untokenize } from './formula';
import { liftedArgs, FUNCTION_NAMES } from './evaluate';
import { notAfter } from '../regex-behind';
import { maskParts } from './formula-parts';
/** Functions that only work in Excel with dynamic arrays. */
const DYNAMIC_FUNCTIONS = new Set(['FILTER', 'SORT', 'SORTBY', 'UNIQUE', 'SEQUENCE', 'RANDARRAY', 'LET', 'LAMBDA', 'MAP', 'REDUCE', 'SCAN',
    'BYROW', 'BYCOL', 'MAKEARRAY', 'VSTACK', 'HSTACK', 'TAKE', 'DROP', 'CHOOSEROWS', 'CHOOSECOLS', 'TOCOL', 'TOROW', 'TEXTSPLIT', 'EXPAND',
    'WRAPROWS', 'WRAPCOLS']);
/** Where blocks of cells stand in for one value (as token numbers, spaces not counted). */
function valueBlocks(n, value, out) {
    switch (n.t) {
        case 'ref':
            if (value && (n.v.kind !== 'cell' || n.v.spill) && n.i !== undefined)
                out.push(n.i);
            return;
        case 'neg':
        case 'pct':
            valueBlocks(n.x, true, out);
            return;
        case 'bin':
            valueBlocks(n.l, true, out);
            valueBlocks(n.r, true, out);
            return;
        case 'call':
            valueBlocks(n.f, false, out);
            n.args.forEach((a) => valueBlocks(a, false, out));
            return;
        case 'fn': {
            const name = n.name;
            n.args.forEach((a, k) => {
                // a test takes one value; IF's answers are the formula's own
                let v;
                if (name === 'IF' || name === 'CHOOSE' || name === 'SWITCH')
                    v = k === 0 || value;
                else if (name === 'IFERROR' || name === 'IFNA')
                    v = value;
                else if (name === 'IFS')
                    v = k % 2 === 0 || value;
                else
                    v = k < liftedArgs(name);
                valueBlocks(a, v, out);
            });
            return;
        }
        default: return;
    }
}
/** Tokens without spaces, and where each is in the full list. */
function tokens(text) {
    try {
        const all = tokenize(text.startsWith('=') ? text.slice(1) : text);
        const at = [];
        all.forEach((t, i) => { if (t.t !== 'ws')
            at.push(i); });
        return { all, at };
    }
    catch {
        return null;
    }
}
function tree(text) {
    try {
        return parseFormula(text);
    }
    catch {
        return null;
    }
}
/** A formula from a file that doesn't mark it as a dynamic array formula, with @ where Excel would show one. */
export function legacyFormula(text) {
    // only a block (A1:B9, A:A, 1:3) or a spill (A1#) can take an @, and each is written with : or #
    if (!text.includes(':') && !text.includes('#'))
        return text;
    const t = tree(text);
    if (!t)
        return text;
    const marks = [];
    valueBlocks(t, true, marks);
    if (!marks.length)
        return text;
    const toks = tokens(text);
    if (!toks)
        return text;
    const before = new Set(marks.map((i) => toks.at[i]));
    return '=' + toks.all.map((tok, i) => (before.has(i) ? '@' : '') + (tok.t === 'ref' ? untokenize([tok]) : tok.s)).join('');
}
/**
 * Does a formula need saving as a dynamic array formula (Excel would otherwise work it out the
 * old way)? Formulas that spilled always do; others when they use blocks as values (=SUM(A1:A9*B1:B9))
 * or functions that only exist with dynamic arrays.
 */
export function needsDynamic(text) {
    const toks = tokens(text);
    if (!toks)
        return false;
    if (toks.all.some((t) => (t.t === 'fn' && DYNAMIC_FUNCTIONS.has(t.v)) || (t.t === 'ref' && t.v.spill)))
        return true;
    const t = tree(text);
    if (!t)
        return false;
    const marks = [];
    valueBlocks(t, true, marks);
    return marks.length > 0;
}
/** Does a formula call a defined name like a function (a LAMBDA one)? Excel saves those as dynamic array formulas. `names` in capitals. */
export function callsName(text, names) {
    return !!names.size && !!tokens(text)?.all.some((t) => t.t === 'fn' && names.has(t.v));
}
const BUILT_IN = new Set(FUNCTION_NAMES);
/**
 * The tokens (by place in `all`) that are names LET and LAMBDA give, where they are given and
 * where they are used: only inside their own LET or LAMBDA (a LET's name from the argument after
 * it on). A function call by such a name is one only when the name holds a LAMBDA there, or no
 * built-in function (`builtIn`, in capitals) has that name. So in LET(sum, SUM(A1:A5), sum*2) the
 * SUM call and in LET(x, 1, x) + x the last x are left alone.
 */
function boundTokens(all, builtIn) {
    const out = new Set();
    // each ( with its ) and the commas between them at its own level
    const close = new Map(), commas = new Map();
    // (an array written out, {1,2}, has commas of its own: -1 stands for its brace)
    const open = [];
    all.forEach((t, i) => {
        if (t.t === '(') {
            open.push(i);
            commas.set(i, []);
        }
        else if (t.t === ')') {
            const o = open.pop();
            if (o !== undefined && o >= 0)
                close.set(o, i);
        }
        else if (t.t === '{')
            open.push(-1);
        else if (t.t === '}')
            open.pop();
        else if (t.t === ',' && open.length && open[open.length - 1] >= 0)
            commas.get(open[open.length - 1]).push(i);
    });
    const next = (i) => { let j = i; while (all[j]?.t === 'ws')
        j++; return j; };
    /** The one name an argument is, if it is just a name. */
    const nameIn = (lo, hi) => {
        const at = [];
        for (let k = lo; k < hi; k++)
            if (all[k].t !== 'ws')
                at.push(k);
        return at.length === 1 && all[at[0]].t === 'name' ? at[0] : null;
    };
    const nameOf = (i) => all[i].v.toUpperCase();
    /** `bound`: the names given here, and whether each holds a LAMBDA. */
    const walk = (lo, hi, bound) => {
        for (let i = lo; i < hi; i++) {
            const tok = all[i];
            const fn = tok.t === 'fn' ? tok.v.toUpperCase() : '';
            if (fn === 'LET' || fn === 'LAMBDA') {
                const o = next(i + 1);
                const c = close.get(o);
                if (all[o]?.t === '(' && c !== undefined) {
                    const cuts = [o, ...commas.get(o), c];
                    const args = cuts.slice(1).map((e, k) => [cuts[k] + 1, e]);
                    const scope = new Map(bound);
                    args.forEach(([a, b], k) => {
                        const last = k === args.length - 1;
                        const nm = !last && (fn === 'LAMBDA' || k % 2 === 0) ? nameIn(a, b) : null;
                        if (nm !== null) {
                            out.add(nm);
                            if (fn === 'LAMBDA')
                                scope.set(nameOf(nm), false);
                            return;
                        }
                        walk(a, b, scope);
                        // (a LET's name counts from the argument after its value)
                        if (fn === 'LET' && k % 2 === 1) {
                            const n = nameIn(...args[k - 1]);
                            const v = all[next(a)];
                            if (n !== null)
                                scope.set(nameOf(n), v?.t === 'fn' && v.v.toUpperCase() === 'LAMBDA');
                        }
                    });
                    i = c;
                    continue;
                }
            }
            if (tok.t === 'name' && bound.has(tok.v.toUpperCase()))
                out.add(i);
            else if (fn && bound.has(fn) && (bound.get(fn) || !builtIn(fn)))
                out.add(i);
        }
    };
    walk(0, all.length, new Map());
    return out;
}
/** The tokens (by place in `all`) that are names bound by LET or LAMBDA in this formula. */
export function boundNameTokens(all) {
    return boundTokens(all, (n) => BUILT_IN.has(n));
}
/**
 * A formula (without its =) as Excel saves it: A1# as _xlfn.ANCHORARRAY(A1), LET's and LAMBDA's
 * names with _xlpm., and @ as _xlfn.SINGLE(…) in a dynamic array formula (in an old-style one @
 * is how Excel works it out anyway, so it is left out). Newer functions' _xlfn. prefixes are
 * added by the caller.
 */
export function fileFormula(text, dynamic, /** Excel's own functions this program doesn't have (capitals). */ excelOnly) {
    const toks = tokens(text);
    const t = tree(text);
    if (!toks || !t) {
        // a formula this program can't take apart (a union in brackets, say): written as it is, with
        // @( … ) as Excel spells it (SINGLE in a dynamic array formula, left out in an old-style one),
        // outside text in quotes and quoted sheet names (a table's [@Column] has no bracket after its @)
        const raw = text.startsWith('=') ? text.slice(1) : text;
        return raw.split(/("(?:[^"]|"")*"|'(?:[^']|'')*')/).map((p, i) => (i % 2 ? p : p.replace(/@\s*\(/g, dynamic ? '_xlfn.SINGLE(' : '('))).join('');
    }
    const all = toks.all;
    // (the names LET and LAMBDA give, where they hold; none for a formula nested too deep to follow, which Excel's limit of 64 levels never reaches)
    let bound;
    try {
        bound = boundTokens(all, (n) => BUILT_IN.has(n) || !!excelOnly?.has(n));
    }
    catch {
        bound = new Set();
    }
    return written(all, 0, all.length, dynamic, bound);
}
/** End index (inclusive) of the unary operand of @ starting at token j, and whether it is one bare (...) group. */
function operandEnd(all, j, hi) {
    const skipWs = (k) => { while (k < hi && all[k].t === 'ws')
        k++; return k; };
    const isOp = (tok, ops) => tok?.t === 'op' && ops.includes(tok.v);
    const match = (k, open, close) => {
        let depth = 0;
        for (let p = k; p < hi; p++) {
            if (all[p].t === open)
                depth++;
            else if (all[p].t === close && --depth === 0)
                return p;
        }
        return k;
    };
    let cur = skipWs(j);
    while (cur < hi && isOp(all[cur], '-+@')) {
        cur = skipWs(cur + 1);
    }
    if (cur >= hi)
        return { end: j, grouped: false };
    const nx = all[cur];
    let end = cur;
    if (nx.t === 'fn') {
        const lp = skipWs(cur + 1);
        if (lp < hi && all[lp].t === '(')
            end = match(lp, '(', ')');
    }
    else if (nx.t === '(') {
        end = match(cur, '(', ')');
    }
    else if (nx.t === '{') {
        end = match(cur, '{', '}');
    }
    let grouped = cur === j && nx.t === '(' && end > j;
    for (;;) {
        const next = skipWs(end + 1);
        if (next < hi && all[next].t === '(' && (nx.t === 'fn' || nx.t === '(')) {
            end = match(next, '(', ')');
            grouped = false;
            continue;
        }
        if (next < hi && isOp(all[next], '%')) {
            end = next;
            grouped = false;
            continue;
        }
        break;
    }
    return { end, grouped };
}
/** Tokens lo to hi of a formula as Excel saves them (fileFormula); `bound`: LET's and LAMBDA's names among them. */
function written(all, lo, hi, dynamic, bound) {
    const out = [];
    for (let i = lo; i < hi; i++) {
        const tok = all[i];
        if (tok.t === 'op' && tok.v === '@') {
            if (!dynamic)
                continue;
            // @ applies to the full unary operand that follows (a reference, name, array constant,
            // bracketed expression, unary +/-/@, or function call with any postfix call or %)
            let j = i + 1;
            while (j < hi && all[j]?.t === 'ws')
                j++;
            const nx = j < hi ? all[j] : undefined;
            if (!nx)
                continue;
            const { end, grouped } = operandEnd(all, j, hi);
            // (@ on brackets, as SINGLE(x) is read back as @(x): SINGLE's own brackets are enough, so a
            // save doesn't add a pair each time; not round a union, A1,B1, which they would make two arguments)
            const group = grouped ? all.slice(j + 1, end) : null;
            const union = !!group && topLevelComma(group);
            out.push('_xlfn.SINGLE(' + (group && !union ? written(all, j + 1, end, dynamic, bound) : written(all, j, end + 1, dynamic, bound)) + ')');
            i = end;
            continue;
        }
        if (tok.t === 'ref' && tok.v.spill) {
            out.push(`_xlfn.ANCHORARRAY(${untokenize([{ ...tok, v: { ...tok.v, spill: false } }])})`);
            continue;
        }
        if (bound.has(i)) {
            out.push('_xlpm.' + tok.s);
            continue;
        }
        out.push(tok.t === 'ref' ? untokenize([tok]) : tok.s);
    }
    return out.join('');
}
/** Tokens hold a comma outside any brackets of their own (a union, or arguments). */
function topLevelComma(toks) {
    let depth = 0;
    for (const k of toks) {
        if (k.t === '(')
            depth++;
        else if (k.t === ')')
            depth--;
        else if (depth === 0 && (k.t === ',' || (k.t === 'op' && k.v === ',')))
            return true;
    }
    return false;
}
/**
 * A formula (without its =) from a file, in this program's spelling: prefixes taken off,
 * ANCHORARRAY(A1) as A1#, SINGLE(x) as @x. Text in quotes, quoted sheet names and table
 * references are left as they are.
 */
export function readFileFormula(text) {
    const { masked, unmask } = maskParts(text);
    let f = masked.replace(/_xlfn\.|_xlws\.|_xlpm\./g, '');
    f = f.replace(/\bANCHORARRAY\(\s*((?:\u0001\d+\u0002|[A-Za-z0-9_.]+)?!?\$?[A-Za-z]{1,3}\$?\d+)\s*\)/gi, '$1#');
    // (SINGLE itself, not a name ending in it: A.SINGLE(1) stays)
    f = f.replace(notAfter(/SINGLE\(/gi, /[\w.]/), '@(');
    return '=' + unmask(f);
}
