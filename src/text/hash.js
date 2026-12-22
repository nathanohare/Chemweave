// A short stand-in for a long text, to tell one text from another.
/** A long text's hash (two 53-bit cyrb53 hashes and its length), short and quick to work out: only to tell texts apart. */
export function hashOf(s) {
    const one = (seed) => {
        let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
        for (let i = 0; i < s.length; i++) {
            const c = s.charCodeAt(i);
            h1 = Math.imul(h1 ^ c, 2654435761);
            h2 = Math.imul(h2 ^ c, 1597334677);
        }
        h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
        h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
        return 4294967296 * (2097151 & h2) + (h1 >>> 0);
    };
    return `${s.length}.${one(0).toString(36)}.${one(0x9e3779b9).toString(36)}`;
}
