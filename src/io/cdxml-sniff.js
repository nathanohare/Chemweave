// Whether text is a CDXML document: <CDXML after the prolog (an XML declaration, a DOCTYPE, and
// any comments or processing instructions; Chemweave keeps a file's own prolog when it writes it
// back, so a CDXML with a comment before <CDXML must read as one). One check for every place that
// tells CDXML text from other text: opening a file, pasting, a picture's drawing inside.
/** Whether `text` starts as a CDXML document (after any prolog). */
export function startsAsCdxml(text) {
    return cdxmlRootAt(text) >= 0;
}
/** Where the <CDXML root element starts, after any prolog (a "<CDXML" inside a comment doesn't count); -1 when the text doesn't start as CDXML. */
export function cdxmlRootAt(text) {
    let at = 0;
    // (by index, not one regular expression: a long comment can't make it slow)
    for (;;) {
        while (at < text.length && /\s/.test(text[at]))
            at++;
        if (text.startsWith('<?', at)) {
            const end = text.indexOf('?>', at + 2);
            if (end < 0)
                return -1;
            at = end + 2;
            continue;
        }
        if (text.startsWith('<!--', at)) {
            const end = text.indexOf('-->', at + 4);
            if (end < 0)
                return -1;
            at = end + 3;
            continue;
        }
        if (/^<!DOCTYPE/i.test(text.slice(at, at + 9))) {
            const end = doctypeEnd(text, at);
            if (end < 0)
                return -1;
            at = end;
            continue;
        }
        break;
    }
    return /^<CDXML[\s>/]/i.test(text.slice(at, at + 7)) ? at : -1;
}
/**
 * Where the DOCTYPE starting at `at` ends (just after its closing >), or -1 when it doesn't. An
 * internal subset, <!DOCTYPE CDXML [ <!ELEMENT CDXML ANY> ]>, has > of its own, and a quoted
 * literal or a comment in it can hold [, ] or > (XML 1.0, 2.8): each character is looked at once.
 */
export function doctypeEnd(text, at) {
    let inSubset = false;
    for (let i = at + 9; i < text.length; i++) {
        const c = text[i];
        if (c === '"' || c === "'") {
            const close = text.indexOf(c, i + 1);
            if (close < 0)
                return -1;
            i = close;
        }
        else if (inSubset && c === '<' && text.startsWith('<!--', i)) {
            const close = text.indexOf('-->', i + 4);
            if (close < 0)
                return -1;
            i = close + 2;
        }
        else if (c === '[' && !inSubset)
            inSubset = true;
        else if (c === ']' && inSubset)
            inSubset = false;
        else if (c === '>' && !inSubset)
            return i + 1;
    }
    return -1;
}
/** Where the root element starts in XML text: after whitespace, declarations, comments and a DOCTYPE (by index, so nothing can backtrack); -1 when a prolog part isn't closed. */
export function xmlRootAt(text) {
    let at = 0;
    for (;;) {
        while (at < text.length && /\s/.test(text[at]))
            at++;
        if (text.startsWith('<?', at)) {
            const end = text.indexOf('?>', at + 2);
            if (end < 0)
                return -1;
            at = end + 2;
            continue;
        }
        if (text.startsWith('<!--', at)) {
            const end = text.indexOf('-->', at + 4);
            if (end < 0)
                return -1;
            at = end + 3;
            continue;
        }
        if (/^<!DOCTYPE/i.test(text.slice(at, at + 9))) {
            const end = doctypeEnd(text, at);
            if (end < 0)
                return -1;
            at = end;
            continue;
        }
        return at;
    }
}
/** Whether XML text is an SVG document: <svg is its root, after any prolog (an XML declaration and comments, in any number and order). */
export function startsAsSvg(text) {
    const at = xmlRootAt(text);
    return at >= 0 && /^<(?:[A-Za-z_][\w.-]*:)?svg[\s>/]/i.test(text.slice(at, at + 80));
}
