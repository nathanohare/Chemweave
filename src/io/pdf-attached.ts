// The files a PDF lists as attached, read the way a viewer reads them (ISO 32000-1): from the last
// cross-reference section (7.5.4, 7.5.8) back through each /Prev (7.5.6, incremental updates), to
// the catalog (7.7.2), its /Names dictionary's EmbeddedFiles name tree (7.7.4, 7.9.6) and each file
// specification's /EF stream (7.11.3, 7.11.4). An attachment removed in a later incremental save
// is no longer in the tree, so it isn't read. Objects inside object streams (7.5.7) are read too.
//
// Everything here is bounded by the file's size: the parser counts the characters it looks at and
// gives up past a few times the file's length, the cross-reference chain, name tree and object
// streams are capped, and what is unpacked has one budget for the whole file. Giving up means
// "no catalog found": the caller then falls back to its byte scan.

import { inflateCapped, unpackBudget, type UnpackBudget } from './inflate-capped';

interface Ref { ref: number; gen: number }
interface Str { str: true }
type Val = number | boolean | null | string | Ref | Str | Val[] | Map<string, Val>;
/** A name is a string starting with "/": strings themselves aren't needed, so they are only {str}. */
const isRef = (v: Val | undefined): v is Ref => typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Map) && 'ref' in v;
const isDict = (v: Val | undefined): v is Map<string, Val> => v instanceof Map;

/** Thrown when the file is too damaged or too costly to read this way. */
class GiveUp extends Error {}

/** Cross-reference sections, newest first: a table's entries (fixed width), or a stream's rows. */
type Section =
  | { kind: 'table'; start: number; count: number; at: number; width: number }
  | { kind: 'stream'; rows: Uint8Array; w: [number, number, number]; index: [number, number][] };

/** Where an object is: at an offset in the file, inside an object stream, or nowhere (free). */
type Where = { at: number } | { stm: number; idx: number } | null;

const MOST_SECTIONS = 64;
const MOST_TREE_NODES = 4096;
const MOST_FILES = 1024;
const MOST_OBJECT_STREAMS = 32;
const MOST_DEPTH = 32;
const MOST_TOKEN = 1024 * 1024;

const DELIM = '()<>[]{}/%';
const isSpace = (c: string | undefined) => c === ' ' || c === '\n' || c === '\r' || c === '\t' || c === '\f' || c === '\0';
const isDigit = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9';
const isRegular = (c: string | undefined) => c !== undefined && !isSpace(c) && !DELIM.includes(c);

class Reader {
  /** Characters looked at, in all: past `most`, the reading gives up. */
  private work = 0;
  private readonly most: number;
  private sections: Section[] = [];
  private readonly objects = new Map<number, Val | undefined>();
  private readonly objStms = new Map<number, { text: string; offsets: Map<number, number> } | null>();
  private readonly budget: UnpackBudget = unpackBudget();
  trailer: Map<string, Val> | null = null;

  constructor(readonly pdf: Uint8Array, readonly text: string) {
    this.most = 4 * text.length + 4 * 1024 * 1024;
  }

  private spend(n: number): void {
    this.work += n;
    if (this.work > this.most) throw new GiveUp();
  }

  // ------------------------------------------------------------ the parser

  /** Past white space and comments from `i` in `t`. */
  private skip(t: string, i: number): number {
    const start = i;
    for (;;) {
      while (i < t.length && isSpace(t[i])) i++;
      if (t[i] !== '%') break;
      while (i < t.length && t[i] !== '\n' && t[i] !== '\r') i++;
    }
    this.spend(i - start);
    return i;
  }

  /** A run of regular characters from `i` (a number, a name's text, a keyword). */
  private word(t: string, i: number): number {
    let j = i;
    while (j < t.length && isRegular(t[j])) j++;
    this.spend(j - i);
    if (j - i > MOST_TOKEN) throw new GiveUp();
    return j;
  }

  /** The value at `i` in `t` and where it ends; a keyword (obj, stream, R…) is returned as `kw`. */
  value(t: string, i: number, depth = 0): { v: Val; end: number; kw?: string } {
    if (depth > MOST_DEPTH) throw new GiveUp();
    i = this.skip(t, i);
    const c = t[i];
    this.spend(1);
    if (c === undefined) throw new GiveUp();
    if (c === '<' && t[i + 1] === '<') {
      const d = new Map<string, Val>();
      i += 2;
      for (;;) {
        i = this.skip(t, i);
        if (t[i] === '>' && t[i + 1] === '>') return { v: d, end: i + 2 };
        if (t[i] !== '/') throw new GiveUp();
        const keyEnd = this.word(t, i + 1);
        const key = t.slice(i + 1, keyEnd);
        const got = this.value(t, keyEnd, depth + 1);
        if (got.kw !== undefined) throw new GiveUp();
        d.set(key, got.v);
        i = got.end;
      }
    }
    if (c === '<') {
      const end = t.indexOf('>', i);
      if (end < 0 || end - i > MOST_TOKEN) throw new GiveUp();
      this.spend(end - i);
      return { v: { str: true }, end: end + 1 };
    }
    if (c === '[') {
      const a: Val[] = [];
      i++;
      for (;;) {
        i = this.skip(t, i);
        if (t[i] === ']') return { v: a, end: i + 1 };
        const got = this.value(t, i, depth + 1);
        if (got.kw === 'R') {
          // n g R: the two numbers before it make a reference
          const g = a.pop(), n = a.pop();
          if (typeof n !== 'number' || typeof g !== 'number') throw new GiveUp();
          a.push({ ref: n, gen: g });
        } else if (got.kw !== undefined) throw new GiveUp();
        else a.push(got.v);
        i = got.end;
      }
    }
    if (c === '(') {
      let j = i + 1, open = 1;
      for (; j < t.length && open > 0; j++) {
        if (t[j] === '\\') j++;
        else if (t[j] === '(') open++;
        else if (t[j] === ')') open--;
        if (j - i > MOST_TOKEN) throw new GiveUp();
      }
      this.spend(j - i);
      if (open) throw new GiveUp();
      return { v: { str: true }, end: j };
    }
    if (c === '/') {
      const end = this.word(t, i + 1);
      return { v: t.slice(i, end), end };
    }
    if (isDigit(c) || c === '-' || c === '+' || c === '.') {
      const end = this.word(t, i);
      const n = Number(t.slice(i, end));
      if (!Number.isFinite(n)) throw new GiveUp();
      // "n g R" (a reference) read here, from the two integers and the R after them
      if (/^\d+$/.test(t.slice(i, Math.min(end, i + 12)))) {
        const gAt = this.skip(t, end);
        const gEnd = isDigit(t[gAt]) ? this.word(t, gAt) : gAt;
        if (gEnd > gAt && gEnd - gAt <= 5 && /^\d+$/.test(t.slice(gAt, gEnd))) {
          const rAt = this.skip(t, gEnd);
          if (t[rAt] === 'R' && !isRegular(t[rAt + 1])) return { v: { ref: n, gen: Number(t.slice(gAt, gEnd)) }, end: rAt + 1 };
        }
      }
      return { v: n, end };
    }
    if (DELIM.includes(c)) throw new GiveUp();
    const end = this.word(t, i);
    const kw = t.slice(i, end);
    if (kw === 'true' || kw === 'false') return { v: kw === 'true', end };
    if (kw === 'null') return { v: null, end };
    return { v: null, end, kw };
  }

  // ------------------------------------------------------------ objects

  /** The object "n g obj" written at `at` in the file: its value and where the value ends, or null. */
  private objectAt(at: number, n?: number): { v: Val; end: number } | null {
    const t = this.text;
    const head = /^(\d{1,10})\s+(\d{1,5})\s+obj\b/.exec(t.slice(at, at + 40));
    if (!head || (n !== undefined && Number(head[1]) !== n)) return null;
    const got = this.value(t, at + head[0].length);
    return got.kw === undefined ? got : null;
  }

  /** A stream's data (its dictionary `dict`, the dictionary ending at `end`), unpacked; null when it can't be read. */
  private stream(dict: Map<string, Val>, end: number): Uint8Array | null {
    const t = this.text;
    const s = this.skip(t, end);
    if (!t.startsWith('stream', s)) return null;
    let at = s + 6;
    if (t[at] === '\r') at++;
    if (t[at] === '\n') at++;
    const lenVal = this.resolve(dict.get('Length'));
    let stop = typeof lenVal === 'number' && lenVal >= 0 && at + lenVal <= t.length ? at + lenVal : -1;
    if (stop < 0 || !t.startsWith('endstream', this.skip(t, stop))) {
      stop = t.indexOf('endstream', at);
      if (stop < 0) return null;
      this.spend(stop - at);
    }
    const raw = this.pdf.subarray(at, stop);
    let filter = this.resolve(dict.get('Filter'));
    let parms = this.resolve(dict.get('DecodeParms'));
    if (Array.isArray(filter)) {
      if (filter.length > 1) return null;
      filter = filter[0] ?? null;
      parms = Array.isArray(parms) ? this.resolve(parms[0]) : parms;
    }
    if (filter === null || filter === undefined) return raw;
    if (filter !== '/FlateDecode') return null;
    const out = inflateCapped(raw, { budget: this.budget });
    if (!out) return null;
    this.spend(out.length);
    return isDict(parms) ? unpredict(out, parms) : out;
  }

  /** Where object `n` is, by the newest cross-reference section that lists it. */
  private where(n: number): Where {
    const t = this.text;
    for (const s of this.sections) {
      if (s.kind === 'table') {
        if (n < s.start || n >= s.start + s.count) continue;
        const e = s.at + (n - s.start) * s.width;
        const m = /^(\d{10}) (\d{5}) ([nf])/.exec(t.slice(e, e + 18));
        if (!m) throw new GiveUp();
        return m[3] === 'n' ? { at: Number(m[1]) } : null;
      }
      let row = 0;
      for (const [start, count] of s.index) {
        if (n >= start && n < start + count) {
          const width = s.w[0] + s.w[1] + s.w[2];
          const at = (row + n - start) * width;
          if (at + width > s.rows.length) throw new GiveUp();
          const field = (from: number, len: number, def: number) => {
            if (!len) return def;
            let v = 0;
            for (let k = 0; k < len; k++) v = v * 256 + s.rows[at + from + k];
            return v;
          };
          const type = field(0, s.w[0], 1), a = field(s.w[0], s.w[1], 0), b = field(s.w[0] + s.w[1], s.w[2], 0);
          if (type === 1) return { at: a };
          if (type === 2) return { stm: a, idx: b };
          return null;
        }
        row += count;
      }
    }
    return null;
  }

  /** Object `n`'s value (cached), or undefined when it isn't there or can't be read. */
  get(n: number): Val | undefined {
    if (this.objects.has(n)) return this.objects.get(n);
    this.objects.set(n, undefined);
    const w = this.where(n);
    let v: Val | undefined;
    if (w && 'at' in w) {
      const got = this.objectAt(w.at, n);
      // (the table says it is here and it isn't: a damaged file, read by the byte scan instead)
      if (!got) throw new GiveUp();
      v = got.v;
    } else if (w) {
      const stm = this.objStm(w.stm);
      const off = stm?.offsets.get(n);
      if (stm && off !== undefined) v = this.value(stm.text, off).v;
    }
    this.objects.set(n, v);
    return v;
  }

  /** A value with a reference followed (references to references too, a few deep). */
  resolve(v: Val | undefined): Val | undefined {
    for (let k = 0; k < 8 && isRef(v); k++) v = this.get(v.ref);
    return isRef(v) ? undefined : v;
  }

  /** Object stream `n` (7.5.7): its text and where each object in it starts. */
  private objStm(n: number): { text: string; offsets: Map<number, number> } | null {
    if (this.objStms.has(n)) return this.objStms.get(n)!;
    if (this.objStms.size >= MOST_OBJECT_STREAMS) throw new GiveUp();
    this.objStms.set(n, null);
    const w = this.where(n);
    if (!w || !('at' in w)) return null;
    const got = this.objectAt(w.at, n);
    if (!got || !isDict(got.v)) return null;
    const count = this.resolve(got.v.get('N')), first = this.resolve(got.v.get('First'));
    if (typeof count !== 'number' || typeof first !== 'number' || count < 0 || first < 0) return null;
    const data = this.stream(got.v, got.end);
    if (!data || first > data.length) return null;
    const text = new TextDecoder('latin1').decode(data);
    const offsets = new Map<number, number>();
    const head = text.slice(0, first);
    let i = 0;
    for (let k = 0; k < count; k++) {
      const a = this.value(head, i), b = this.value(head, a.end);
      if (typeof a.v !== 'number' || typeof b.v !== 'number') break;
      offsets.set(a.v, first + b.v);
      i = b.end;
    }
    const out = { text, offsets };
    this.objStms.set(n, out);
    return out;
  }

  // ------------------------------------------------------------ the cross-reference chain

  /** The sections from the last startxref back through each /Prev; false when there is none to read. */
  readChain(): boolean {
    const t = this.text;
    const tail = Math.max(0, t.length - 4096);
    const sx = t.lastIndexOf('startxref');
    if (sx < tail) return false;
    const m = /^startxref\s+(\d{1,12})/.exec(t.slice(sx, sx + 40));
    if (!m) return false;
    const seen = new Set<number>();
    const todo: number[] = [Number(m[1])];
    while (todo.length) {
      const at = todo.shift()!;
      if (seen.has(at)) continue;
      if (seen.size >= MOST_SECTIONS || at >= t.length) throw new GiveUp();
      seen.add(at);
      const dict = t.startsWith('xref', at) ? this.table(at) : this.xrefStream(at);
      if (!dict) throw new GiveUp();
      this.trailer ??= dict;
      // (a hybrid file's cross-reference stream is read after its table, before the one before: 7.5.8.4)
      const extra = this.resolve(dict.get('XRefStm'));
      if (typeof extra === 'number' && !seen.has(extra)) {
        seen.add(extra);
        if (!this.xrefStream(extra)) throw new GiveUp();
      }
      const prev = this.resolve(dict.get('Prev'));
      if (typeof prev === 'number') todo.push(prev);
    }
    return true;
  }

  /** A cross-reference table at `at` (7.5.4) and its trailer dictionary. */
  private table(at: number): Map<string, Val> | null {
    const t = this.text;
    let i = at + 4;
    for (let k = 0; ; k++) {
      if (k > 10000) throw new GiveUp();
      i = this.skip(t, i);
      if (t.startsWith('trailer', i)) break;
      const head = /^(\d{1,10})[ \t]+(\d{1,10})[ \t]*(?:\r\n|\r|\n|[ \t]+)/.exec(t.slice(i, i + 32));
      if (!head) return null;
      const start = Number(head[1]), count = Number(head[2]);
      i += head[0].length;
      while (isSpace(t[i])) i++;
      // (entries are 20 bytes, each ending in two characters; some writers end them in one)
      const width = count && (t[i + 18] === '\n' || t[i + 18] === '\r') && t[i + 19] !== '\n' ? 19 : 20;
      this.sections.push({ kind: 'table', start, count, at: i, width });
      i += count * width;
      if (i > t.length) return null;
    }
    const got = this.value(t, i + 7);
    return isDict(got.v) ? got.v : null;
  }

  /** A cross-reference stream at `at` (7.5.8): its dictionary, which is also its trailer. */
  private xrefStream(at: number): Map<string, Val> | null {
    const got = this.objectAt(at);
    if (!got || !isDict(got.v) || got.v.get('Type') !== '/XRef') return null;
    const d = got.v;
    const w = d.get('W');
    if (!Array.isArray(w) || w.length !== 3 || !w.every((x) => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 8)) return null;
    const size = d.get('Size');
    const idx = d.get('Index') ?? (typeof size === 'number' ? [0, size] : null);
    if (!Array.isArray(idx) || idx.length % 2 || !idx.every((x) => typeof x === 'number' && Number.isInteger(x) && x >= 0)) return null;
    const rows = this.stream(d, got.end);
    if (!rows) return null;
    const index: [number, number][] = [];
    for (let k = 0; k < idx.length; k += 2) index.push([idx[k] as number, idx[k + 1] as number]);
    this.sections.push({ kind: 'stream', rows, w: w as [number, number, number], index });
    return d;
  }

  // ------------------------------------------------------------ the attachments

  /** The streams of the files the catalog lists as attached (object numbers), or null when there is no catalog. */
  attachedStreams(): number[] | null {
    const root = this.resolve(this.trailer?.get('Root'));
    if (!isDict(root)) return null;
    const names = this.resolve(root.get('Names'));
    const tree = isDict(names) ? this.resolve(names.get('EmbeddedFiles')) : undefined;
    const out: number[] = [];
    if (!isDict(tree)) return out;
    const nodes: Map<string, Val>[] = [tree];
    const seen = new Set<Map<string, Val>>();
    for (let k = 0; k < nodes.length && out.length < MOST_FILES; k++) {
      if (k >= MOST_TREE_NODES) throw new GiveUp();
      const node = nodes[k];
      if (seen.has(node)) continue;
      seen.add(node);
      const kids = this.resolve(node.get('Kids'));
      if (Array.isArray(kids)) for (const kid of kids) { const d = this.resolve(kid); if (isDict(d)) nodes.push(d); }
      const pairs = this.resolve(node.get('Names'));
      if (!Array.isArray(pairs)) continue;
      for (let p = 1; p < pairs.length && out.length < MOST_FILES; p += 2) {
        const spec = this.resolve(pairs[p]);
        const ef = isDict(spec) ? this.resolve(spec.get('EF')) : undefined;
        if (!isDict(ef)) continue;
        for (const key of ['F', 'UF']) {
          const r = ef.get(key);
          if (isRef(r) && !out.includes(r.ref)) out.push(r.ref);
        }
      }
    }
    return out;
  }

  /** Stream object `n`'s data, with where it is in the file; null when it can't be read. */
  attachment(n: number): { at: number; data: Uint8Array } | null {
    const w = this.where(n);
    // (streams are never inside object streams: 7.5.7)
    if (!w || !('at' in w)) return null;
    const got = this.objectAt(w.at, n);
    if (!got) throw new GiveUp();
    if (!isDict(got.v)) return null;
    const data = this.stream(got.v, got.end);
    return data ? { at: w.at, data } : null;
  }
}

/** PNG predictors (7.4.4.4, table 9), used on cross-reference and object streams; other predictors give up. */
function unpredict(data: Uint8Array, parms: Map<string, Val>): Uint8Array {
  const predictor = parms.get('Predictor');
  if (predictor === undefined || predictor === 1) return data;
  if (typeof predictor !== 'number' || predictor < 10) throw new GiveUp();
  const colors = parms.get('Colors') ?? 1, bits = parms.get('BitsPerComponent') ?? 8, columns = parms.get('Columns') ?? 1;
  if (typeof colors !== 'number' || typeof bits !== 'number' || typeof columns !== 'number' || colors < 1 || bits < 1 || columns < 1) throw new GiveUp();
  const bpp = Math.max(1, Math.ceil((colors * bits) / 8));
  const rowLen = Math.ceil((colors * bits * columns) / 8);
  const rows = Math.floor(data.length / (rowLen + 1));
  const out = new Uint8Array(rows * rowLen);
  for (let r = 0; r < rows; r++) {
    const type = data[r * (rowLen + 1)];
    const src = r * (rowLen + 1) + 1, dst = r * rowLen;
    for (let i = 0; i < rowLen; i++) {
      const x = data[src + i];
      const a = i >= bpp ? out[dst + i - bpp] : 0;
      const b = r > 0 ? out[dst - rowLen + i] : 0;
      const c = r > 0 && i >= bpp ? out[dst - rowLen + i - bpp] : 0;
      let v: number;
      if (type === 0) v = x;
      else if (type === 1) v = x + a;
      else if (type === 2) v = x + b;
      else if (type === 3) v = x + ((a + b) >> 1);
      else if (type === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      } else throw new GiveUp();
      out[dst + i] = v & 0xff;
    }
  }
  return out;
}

/**
 * The data of each file the PDF's current catalog lists as attached, latest in the file first;
 * null when the file has no cross-reference chain or catalog that can be read (a damaged file,
 * or one too costly to read this way), so the caller can look through the bytes instead.
 * `text` is the file as Latin-1 (one character for each byte).
 */
export function pdfAttachments(pdf: Uint8Array, text: string): Uint8Array[] | null {
  const r = new Reader(pdf, text);
  try {
    if (!r.readChain()) return null;
    const trailer = r.trailer;
    if (!trailer) return null;
    // (an encrypted file's streams can't be read)
    if (trailer.has('Encrypt')) return [];
    const streams = r.attachedStreams();
    if (!streams) return null;
    const out: { at: number; data: Uint8Array }[] = [];
    for (const n of streams) {
      const got = r.attachment(n);
      if (got) out.push(got);
    }
    return out.sort((a, b) => b.at - a.at).map((x) => x.data);
  } catch (e) {
    if (e instanceof GiveUp) return null;
    throw e;
  }
}
