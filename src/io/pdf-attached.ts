// The attached files a PDF's current catalog lists, found the way a viewer finds them (ISO
// 32000-1): from the last cross-reference section (7.5.4, 7.5.8) back through each /Prev (7.5.6,
// incremental updates), to the catalog (7.7.2), its /Names dictionary's EmbeddedFiles name tree
// (7.7.4, 7.9.6), the catalog's and pages' associated files (/AF, 14.13) and the pages' file
// attachment annotations (12.5.6.15), and each file specification's /EF stream (7.11.3, 7.11.4).
// An attachment removed in a later incremental save is no longer listed. Objects inside object
// streams (7.5.7) are read too. Only where the streams are is found here: picture-drawing.ts reads
// them.
//
// Any doubt gives null, and the caller then looks through the file's bytes as before: a damaged
// file (a cross-reference entry that doesn't point at its object, overlapping runs of entries), or
// one past a cap or too costly. Every loop over what the file holds is charged to one work counter
// with a fixed limit, so a hostile file gives up quickly; what is unpacked (cross-reference and
// object streams) has its own small budget.

import { MOST_UNPACKED, inflateCapped, unpackBudget, type UnpackBudget } from './inflate-capped';

/** The work counter's limit: at most about a tenth of a second of parsing. */
const MOST_WORK = 4 * 1024 * 1024;
/** The most entries one dictionary or array, or one cross-reference section's runs, may have (giving up before building more). */
const MOST_ITEMS = 20000;
/** What one value parsed costs, besides the characters looked at. */
const VALUE_COST = 32;

interface Ref { ref: number; gen: number }
interface Str { str: true }
/** A name is a string starting with "/": strings themselves aren't needed, so they are only {str}. */
type Val = number | boolean | null | string | Ref | Str | Val[] | Map<string, Val>;
const isRef = (v: Val | undefined): v is Ref => typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Map) && 'ref' in v;
const isDict = (v: Val | undefined): v is Map<string, Val> => v instanceof Map;

/** A name with the letters it writes as # and two hex digits (E#46 is EF: ISO 32000-1, 7.3.5). */
export const pdfName = (n: string): string => n.replace(/#([0-9a-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)));

/** Thrown when the file is too damaged or too costly to read this way. */
class GiveUp extends Error {}

/** A run of consecutive object numbers in one cross-reference section: `base` is the file offset of its first table entry, or its first row in a stream. */
interface Sub { start: number; count: number; base: number }
/** A cross-reference stream (7.5.8): its unpacked rows and field widths. */
interface StreamSection { kind: 'stream'; subs: Sub[]; rows: Uint8Array; w: [number, number, number] }
/** A cross-reference table (7.5.4); in a hybrid file, the stream its trailer's /XRefStm names (7.5.8.4). */
interface TableSection { kind: 'table'; subs: Sub[]; width: number; hybrid?: StreamSection }
type Section = TableSection | StreamSection;

/** Where an object is: at an offset in the file, inside an object stream, or nowhere (free). */
type Where = { at: number } | { stm: number; idx: number } | null;

const MOST_SECTIONS = 4096;
const MOST_TREE_NODES = 4096;
const MOST_PAGE_NODES = 20000;
const MOST_FILES = 1024;
const MOST_OBJECT_STREAMS = 256;
const MOST_DEPTH = 32;
const MOST_TOKEN = 1024 * 1024;

const DELIM = '()<>[]{}/%';
const isSpace = (c: string | undefined) => c === ' ' || c === '\n' || c === '\r' || c === '\t' || c === '\f' || c === '\0';
const isDigit = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9';
const isRegular = (c: string | undefined) => c !== undefined && !isSpace(c) && !DELIM.includes(c);

/** The run in `subs` (sorted by start) holding object `n`, by binary search. */
function subOf(subs: Sub[], n: number): Sub | null {
  let lo = 0, hi = subs.length - 1, best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (subs[mid].start <= n) { best = mid; lo = mid + 1; } else hi = mid - 1;
  }
  const s = best < 0 ? null : subs[best];
  return s && n < s.start + s.count ? s : null;
}

/** Sort a section's runs by their first object; runs that overlap make the section doubtful (a damaged file). */
function sortRuns(subs: Sub[]): void {
  subs.sort((a, b) => a.start - b.start);
  for (let k = 1; k < subs.length; k++) if (subs[k].start < subs[k - 1].start + subs[k - 1].count) throw new GiveUp();
}

/** What is read of a file's text, one character for each byte: a string, or LatinText for a big file. */
export interface Text {
  readonly length: number;
  at(i: number): string | undefined;
  slice(from: number, to?: number): string;
  startsWith(s: string, at: number): boolean;
  indexOf(s: string, from: number): number;
}

/**
 * A file's bytes read as text only where they are looked at. As one string a scanned book of 200 MB
 * takes about two seconds and 200 MB more, though its attachments are found from a few kilobytes.
 */
export class LatinText implements Text {
  readonly length: number;
  constructor(private readonly bytes: Uint8Array) { this.length = bytes.length; }
  at(i: number): string | undefined { const b = this.bytes[i]; return b === undefined ? undefined : String.fromCharCode(b); }
  slice(from: number, to = this.length): string { return new TextDecoder('latin1').decode(this.bytes.subarray(from, Math.max(from, to))); }
  startsWith(s: string, at: number): boolean {
    for (let k = 0; k < s.length; k++) if (this.bytes[at + k] !== s.charCodeAt(k)) return false;
    return true;
  }
  indexOf(s: string, from: number): number {
    // bounded: each place its first byte is found at is past the one before, to the end of the file
    for (let i = this.bytes.indexOf(s.charCodeAt(0), from); i >= 0; i = this.bytes.indexOf(s.charCodeAt(0), i + 1)) if (this.startsWith(s, i)) return i;
    return -1;
  }
}

class Reader {
  /** Characters looked at, values parsed and entries visited, in all: past MOST_WORK, the reading gives up. */
  private work = 0;
  private readonly budget: UnpackBudget = unpackBudget(MOST_UNPACKED);
  private sections: Section[] = [];
  private readonly objects = new Map<number, Val | undefined>();
  private readonly objStms = new Map<number, { text: string; offsets: Map<number, number> } | null>();
  trailer: Map<string, Val> | null = null;

  constructor(readonly pdf: Uint8Array, readonly text: Text) {}

  spend(n: number): void {
    this.work += n;
    if (this.work > MOST_WORK) throw new GiveUp();
  }

  // ------------------------------------------------------------ the parser

  /** Past white space and comments from `i` in `t`. */
  private skip(t: Text, i: number): number {
    const start = i;
    for (;;) {
      while (i < t.length && isSpace(t.at(i))) i++;
      if (t.at(i) !== '%') break;
      while (i < t.length && t.at(i) !== '\n' && t.at(i) !== '\r') i++;
    }
    this.spend(i - start);
    return i;
  }

  /** A run of regular characters from `i` (a number, a name's text, a keyword). */
  private word(t: Text, i: number): number {
    let j = i;
    while (j < t.length && isRegular(t.at(j))) j++;
    this.spend(j - i);
    if (j - i > MOST_TOKEN) throw new GiveUp();
    return j;
  }

  /** The value at `i` in `t` and where it ends; a keyword (obj, stream, R…) is returned as `kw`. */
  value(t: Text, i: number, depth = 0): { v: Val; end: number; kw?: string } {
    if (depth > MOST_DEPTH) throw new GiveUp();
    i = this.skip(t, i);
    const c = t.at(i);
    this.spend(VALUE_COST);
    if (c === undefined) throw new GiveUp();
    if (c === '<' && t.at(i + 1) === '<') {
      const d = new Map<string, Val>();
      i += 2;
      for (;;) {
        i = this.skip(t, i);
        if (t.at(i) === '>' && t.at(i + 1) === '>') return { v: d, end: i + 2 };
        if (t.at(i) !== '/') throw new GiveUp();
        const keyEnd = this.word(t, i + 1);
        const key = pdfName(t.slice(i + 1, keyEnd));
        const got = this.value(t, keyEnd, depth + 1);
        if (got.kw !== undefined) throw new GiveUp();
        d.set(key, got.v);
        if (d.size > MOST_ITEMS) throw new GiveUp();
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
        if (t.at(i) === ']') return { v: a, end: i + 1 };
        const got = this.value(t, i, depth + 1);
        if (got.kw === 'R') {
          // n g R: the two numbers before it make a reference
          const g = a.pop(), n = a.pop();
          if (typeof n !== 'number' || typeof g !== 'number') throw new GiveUp();
          a.push({ ref: n, gen: g });
        } else if (got.kw !== undefined) throw new GiveUp();
        else a.push(got.v);
        if (a.length > MOST_ITEMS) throw new GiveUp();
        i = got.end;
      }
    }
    if (c === '(') {
      let j = i + 1, open = 1;
      for (; j < t.length && open > 0; j++) {
        if (t.at(j) === '\\') j++;
        else if (t.at(j) === '(') open++;
        else if (t.at(j) === ')') open--;
        if (j - i > MOST_TOKEN) throw new GiveUp();
      }
      this.spend(j - i);
      if (open) throw new GiveUp();
      return { v: { str: true }, end: j };
    }
    if (c === '/') {
      const end = this.word(t, i + 1);
      return { v: pdfName(t.slice(i, end)), end };
    }
    if (isDigit(c) || c === '-' || c === '+' || c === '.') {
      const end = this.word(t, i);
      const n = Number(t.slice(i, end));
      if (!Number.isFinite(n)) throw new GiveUp();
      // "n g R" (a reference) read here, from the two integers and the R after them
      if (/^\d+$/.test(t.slice(i, Math.min(end, i + 12)))) {
        const gAt = this.skip(t, end);
        const gEnd = isDigit(t.at(gAt)) ? this.word(t, gAt) : gAt;
        if (gEnd > gAt && gEnd - gAt <= 5 && /^\d+$/.test(t.slice(gAt, gEnd))) {
          const rAt = this.skip(t, gEnd);
          if (t.at(rAt) === 'R' && !isRegular(t.at(rAt + 1))) return { v: { ref: n, gen: Number(t.slice(gAt, gEnd)) }, end: rAt + 1 };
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

  /**
   * A cross-reference or object stream's data (its dictionary `dict`, the dictionary ending at
   * `end`), unpacked; null when it can't be read.
   */
  private stream(dict: Map<string, Val>, end: number): Uint8Array | null {
    const t = this.text;
    const s = this.skip(t, end);
    if (!t.startsWith('stream', s)) return null;
    let at = s + 6;
    if (t.at(at) === '\r') at++;
    if (t.at(at) === '\n') at++;
    const lenVal = this.resolve(dict.get('Length'));
    let stop = typeof lenVal === 'number' && lenVal >= 0 && at + lenVal <= t.length ? at + lenVal : -1;
    if (stop < 0 || !t.startsWith('endstream', this.skip(t, stop))) {
      stop = t.indexOf('endstream', at);
      if (stop < 0) return null;
      this.spend(stop - at);
    }
    const raw = this.pdf.subarray(at, stop);
    // (the input is charged before it is unpacked: a stream of empty blocks unpacks to nothing, slowly)
    this.spend(raw.length >> 1);
    let filter = this.resolve(dict.get('Filter'));
    let parms = this.resolve(dict.get('DecodeParms'));
    if (Array.isArray(filter)) {
      if (filter.length > 1) return null;
      filter = filter.length ? this.resolve(filter[0]) ?? null : null;
      parms = Array.isArray(parms) ? this.resolve(parms[0]) : parms;
    }
    if (filter === null || filter === undefined) return raw;
    if (filter !== '/FlateDecode') return null;
    const out = inflateCapped(raw, { budget: this.budget });
    if (!out) return null;
    this.spend(out.length);
    return isDict(parms) ? unpredict(out, parms) : out;
  }

  /** The entry for object `n` in cross-reference stream `s`, or undefined when it doesn't list it. */
  private streamEntry(s: StreamSection, n: number): Where | undefined {
    const sub = subOf(s.subs, n);
    if (!sub) return undefined;
    const width = s.w[0] + s.w[1] + s.w[2];
    const at = (sub.base + n - sub.start) * width;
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

  /** Where object `n` is, by the newest cross-reference section that lists it. */
  private where(n: number): Where {
    const t = this.text;
    // (each section's runs are searched in halves: a lookup costs the number of sections, charged)
    this.spend(VALUE_COST + 8 * this.sections.length);
    for (const s of this.sections) {
      if (s.kind === 'stream') {
        const e = this.streamEntry(s, n);
        if (e !== undefined) return e;
        continue;
      }
      const sub = subOf(s.subs, n);
      if (!sub) continue;
      const e = sub.base + (n - sub.start) * s.width;
      const m = /^(\d{10}) (\d{5}) ([nf])/.exec(t.slice(e, e + 18));
      if (!m) throw new GiveUp();
      if (m[3] === 'n') return { at: Number(m[1]) };
      // (in a hybrid file, an object the table marks free is looked for in its trailer's
      // cross-reference stream: 7.5.8.4)
      return s.hybrid ? this.streamEntry(s.hybrid, n) ?? null : null;
    }
    return null;
  }

  /** Object `n`'s value (cached), or undefined when it isn't there or can't be read. */
  get(n: number): Val | undefined {
    if (this.objects.has(n)) return this.objects.get(n);
    this.objects.set(n, undefined);
    let v: Val | undefined;
    const w = this.where(n);
    if (w && 'at' in w) {
      // (the table says it is here and it isn't: a damaged file, read through its bytes instead)
      const got = this.objectAt(w.at, n);
      if (!got) throw new GiveUp();
      v = got.v;
    } else if (w) {
      // (the cross-reference says it is in an object stream and it can't be read there: a damaged
      // file, read through its bytes instead, as for an object not where the table says)
      const stm = this.objStm(w.stm);
      const off = stm?.offsets.get(n);
      if (!stm || off === undefined) throw new GiveUp();
      const got = this.value(stm.text, off);
      if (got.kw !== undefined) throw new GiveUp();
      v = got.v;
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
    if (!got) throw new GiveUp();
    if (!isDict(got.v)) return null;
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
    // (the last startxref, within the last megabyte: bytes written after %%EOF are allowed for)
    const tailAt = Math.max(0, t.length - 1024 * 1024);
    const tail = t.slice(tailAt);
    const sx = tail.lastIndexOf('startxref');
    if (sx < 0) return false;
    const m = /^startxref\s+(\d{1,12})/.exec(tail.slice(sx, sx + 40));
    if (!m) return false;
    const seen = new Set<number>();
    let at: number | null = Number(m[1]);
    while (at !== null) {
      if (seen.has(at)) break;
      if (seen.size >= MOST_SECTIONS || at >= t.length) throw new GiveUp();
      seen.add(at);
      let dict: Map<string, Val> | null;
      let tables: TableSection | null = null;
      if (t.startsWith('xref', at)) {
        const got = this.table(at);
        dict = got?.dict ?? null;
        tables = got?.section ?? null;
      } else dict = this.xrefStream(at)?.dict ?? null;
      if (!dict) throw new GiveUp();
      this.trailer ??= dict;
      // (a hybrid file's cross-reference stream is read after its table, before the one before: 7.5.8.4)
      const extra = this.resolve(dict.get('XRefStm'));
      if (tables && typeof extra === 'number' && !seen.has(extra)) {
        seen.add(extra);
        const s = this.xrefStream(extra);
        if (!s) throw new GiveUp();
        tables.hybrid = s.section;
      }
      const prev = this.resolve(dict.get('Prev'));
      at = typeof prev === 'number' ? prev : null;
    }
    return true;
  }

  /** A cross-reference table at `at` (7.5.4) and its trailer dictionary. */
  private table(at: number): { dict: Map<string, Val>; section: TableSection } | null {
    const t = this.text;
    const subs: Sub[] = [];
    let i = at + 4, width = 20;
    for (;;) {
      i = this.skip(t, i);
      if (t.startsWith('trailer', i)) break;
      // redos-ok: 32 characters at most
      const head = /^(\d{1,10})[ \t]+(\d{1,10})[ \t]*(?:\r\n|\r|\n|[ \t]+)/.exec(t.slice(i, i + 32));
      if (!head) return null;
      this.spend(head[0].length);
      const start = Number(head[1]), count = Number(head[2]);
      i += head[0].length;
      while (isSpace(t.at(i))) i++;
      // (entries are 20 bytes, each ending in two characters; some writers end them in one)
      if (count) {
        width = (t.at(i + 18) === '\n' || t.at(i + 18) === '\r') && t.at(i + 19) !== '\n' ? 19 : 20;
        subs.push({ start, count, base: i });
        if (subs.length > MOST_ITEMS) throw new GiveUp();
      }
      i += count * width;
      if (i > t.length) return null;
    }
    this.spend(subs.length * 4);
    this.spend(subs.length * 24);
    sortRuns(subs);
    const section: TableSection = { kind: 'table', subs, width };
    this.sections.push(section);
    const got = this.value(t, i + 7);
    return isDict(got.v) ? { dict: got.v, section } : null;
  }

  /** A cross-reference stream at `at` (7.5.8): its dictionary, which is also its trailer. */
  private xrefStream(at: number): { dict: Map<string, Val>; section: StreamSection } | null {
    const got = this.objectAt(at);
    if (!got || !isDict(got.v) || got.v.get('Type') !== '/XRef') return null;
    const d = got.v;
    const w = d.get('W');
    if (!Array.isArray(w) || w.length !== 3 || !w.every((x) => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 8)) return null;
    const width = (w[0] as number) + (w[1] as number) + (w[2] as number);
    if (!width) return null;
    const size = d.get('Size');
    const idx = d.get('Index') ?? (typeof size === 'number' ? [0, size] : null);
    if (!Array.isArray(idx) || idx.length % 2) return null;
    const rows = this.stream(d, got.end);
    if (!rows) return null;
    // (runs past the rows there are are cut off: an /Index can claim far more than the stream holds)
    const have = Math.floor(rows.length / width);
    const subs: Sub[] = [];
    let row = 0;
    for (let k = 0; k < idx.length && row < have; k += 2) {
      this.spend(1);
      const start = idx[k], count = idx[k + 1];
      if (typeof start !== 'number' || typeof count !== 'number' || !Number.isInteger(start) || !Number.isInteger(count) || start < 0 || count < 0) return null;
      const n = Math.min(count, have - row);
      if (n) subs.push({ start, count: n, base: row });
      if (subs.length > MOST_ITEMS) throw new GiveUp();
      row += n;
    }
    this.spend(subs.length * 24);
    sortRuns(subs);
    const section: StreamSection = { kind: 'stream', subs, rows, w: w as [number, number, number] };
    this.sections.push(section);
    return { dict: d, section };
  }

  // ------------------------------------------------------------ the attachments

  /** The file specifications' streams found so far (object numbers), in the order found. */
  private readonly files: number[] = [];
  private readonly fileSet = new Set<number>();
  /** Containers already gone through, so one shared by many tree nodes is read once. */
  private readonly done = new Set<object>();

  /** Add the stream(s) of file specification `v` (its /EF entry's /F and /UF). */
  private addSpec(v: Val | undefined): void {
    this.spend(VALUE_COST);
    if (this.files.length >= MOST_FILES) throw new GiveUp();
    const spec = this.resolve(v);
    const ef = isDict(spec) ? this.resolve(spec.get('EF')) : undefined;
    if (!isDict(ef)) return;
    for (const key of ['F', 'UF']) {
      const r = ef.get(key);
      if (isRef(r) && !this.fileSet.has(r.ref)) { this.fileSet.add(r.ref); this.files.push(r.ref); }
    }
  }

  /** Each item of an array value, once for each array however many places name it. */
  private each(v: Val | undefined, f: (x: Val) => void): void {
    const a = this.resolve(v);
    if (!Array.isArray(a) || this.done.has(a)) return;
    this.done.add(a);
    for (const x of a) { this.spend(1); f(x); }
  }

  /** Walk a tree from `top` by its /Kids, calling `visit` on each node once; at most `most` nodes. */
  private walk(top: Val | undefined, most: number, visit: (node: Map<string, Val>) => void): void {
    const nodes: Map<string, Val>[] = [];
    const push = (v: Val | undefined) => {
      this.spend(1);
      const d = this.resolve(v);
      if (!isDict(d) || this.done.has(d)) return;
      if (nodes.length >= most) throw new GiveUp();
      this.done.add(d);
      nodes.push(d);
    };
    push(top);
    for (let k = 0; k < nodes.length; k++) {
      visit(nodes[k]);
      this.each(nodes[k].get('Kids'), push);
    }
  }

  /** The catalog, or null when there is none. */
  root(): Map<string, Val> | null {
    const root = this.resolve(this.trailer?.get('Root'));
    return isDict(root) ? root : null;
  }

  /** The files listed in the EmbeddedFiles name tree and the catalog's /AF. */
  listedFiles(root: Map<string, Val>): number[] {
    const names = this.resolve(root.get('Names'));
    if (isDict(names)) {
      this.walk(names.get('EmbeddedFiles'), MOST_TREE_NODES, (node) => {
        let k = 0;
        this.each(node.get('Names'), (x) => { if (k++ % 2) this.addSpec(x); });
      });
    }
    this.each(root.get('AF'), (x) => this.addSpec(x));
    return [...this.files];
  }

  /** The files the pages attach: file attachment annotations and the pages' /AF. */
  pageFiles(root: Map<string, Val>): number[] {
    this.walk(root.get('Pages'), MOST_PAGE_NODES, (node) => {
      this.each(node.get('AF'), (x) => this.addSpec(x));
      this.each(node.get('Annots'), (x) => {
        this.spend(1);
        const a = this.resolve(x);
        if (isDict(a) && a.get('Subtype') === '/FileAttachment') this.addSpec(a.get('FS'));
      });
    });
    return [...this.files];
  }

  /** Where stream object `n` starts in the file (its "n g obj"), checked; null when it is free or in an object stream (streams never are: 7.5.7). */
  fileAt(n: number): number | null {
    const w = this.where(n);
    if (!w || !('at' in w)) return null;
    if (!/^(\d{1,10})\s+(\d{1,5})\s+obj\b/.test(this.text.slice(w.at, w.at + 40)) || Number(/^\d+/.exec(this.text.slice(w.at, w.at + 12))?.[0]) !== n) throw new GiveUp();
    return w.at;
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
 * Where the stream of each file the PDF's current catalog lists as attached starts in the file (at
 * its "n g obj"), in no order; null when the file has no cross-reference chain and catalog that can
 * be read without doubt (a damaged file, or one past a cap or too costly to read this way), so the
 * caller can look through the bytes instead. `text` is the file as Latin-1 (one character for each
 * byte), or a LatinText of it. An encrypted file lists nothing that can be read.
 */
export function pdfAttachments(pdf: Uint8Array, text: Text): number[] | null {
  try {
    const r = new Reader(pdf, text);
    if (!r.readChain()) return null;
    const trailer = r.trailer;
    if (!trailer) return null;
    if (trailer.has('Encrypt')) return [];
    const root = r.root();
    if (!root) return null;
    r.listedFiles(root);
    const files = r.pageFiles(root);
    const out: number[] = [];
    for (const n of files) {
      const at = r.fileAt(n);
      if (at !== null) out.push(at);
    }
    return out;
  } catch {
    // (GiveUp, or anything else a damaged or hostile file brings about)
    return null;
  }
}
