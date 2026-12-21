// A long text (a picture's data URL) stood for by its length and a hash of every character, to tell
// one from another without comparing or keeping it whole.

/** Two 32-bit hashes of every character (FNV-1a and multiply-by-31), with the length. */
export function hashLong(v: string): string {
  let a = 0x811c9dc5, b = 0;
  for (let k = 0; k < v.length; k++) {
    const c = v.charCodeAt(k);
    a = Math.imul(a ^ c, 0x01000193);
    b = (Math.imul(b, 31) + c) | 0;
  }
  return `${v.length}:${(a >>> 0).toString(36)}:${(b >>> 0).toString(36)}`;
}

/**
 * Each long text's hash, kept on the object that holds it (a background, a picture) under its key,
 * so a text is hashed once while its object lasts, however often it is asked for, and is let go
 * with it.
 */
const longHashes = new WeakMap<object, Map<string, { text: string; hash: string }>>();

/** hashLong(v), kept on the object `holder` that has `v` under `key`. */
export function keptHash(holder: object | null, key: string, v: string): string {
  const kept = holder ? longHashes.get(holder)?.get(key) : undefined;
  if (kept && kept.text === v) return kept.hash;
  const hash = hashLong(v);
  if (holder) {
    let m = longHashes.get(holder);
    if (!m) longHashes.set(holder, (m = new Map()));
    m.set(key, { text: v, hash });
  }
  return hash;
}
