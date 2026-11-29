// Helpers for tests/revvity-oracle.test.ts: run cdx-oracle (scripts/revvity-oracle/build.mjs),
// which reads and writes CDX and CDXML with Revvity's own ChemDraw file-format library, and
// compare two CDXML files element by element.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const ORACLE = process.env.REVVITY_ORACLE ?? join(__dirname, '..', '.cache', 'revvity-chemdraw', 'cdx-oracle');
export const haveOracle = () => existsSync(ORACLE);

export type Ext = 'cdx' | 'cdxml';
/** A file takes the library a few milliseconds; one it loops on is given up after this. */
const TIMEOUT_MS = 3_000;
export interface OracleResult { ok: boolean; timedOut: boolean; error: string; text: string; bytes: Uint8Array }

/** Reads `data` (a .cdx or .cdxml file) with the ChemDraw library and writes it out as `to`. */
export function oracle(data: string | Uint8Array, from: Ext, to: Ext): OracleResult {
  const dir = mkdtempSync(join(tmpdir(), 'cdx-oracle-'));
  try {
    const inp = join(dir, `in.${from}`), out = join(dir, `out.${to}`);
    writeFileSync(inp, data);
    const r = spawnSync(ORACLE, [inp, out], { encoding: 'utf8', timeout: TIMEOUT_MS });
    const ok = r.status === 0 && existsSync(out);
    const timedOut = (r.error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT';
    const bytes = ok ? new Uint8Array(readFileSync(out)) : new Uint8Array();
    const error = ok ? '' : timedOut ? `no answer in ${TIMEOUT_MS / 1000} s` : (r.stderr || r.error?.message || `exit ${r.status ?? r.signal}`).trim();
    return { ok, timedOut, error, bytes, text: to === 'cdxml' ? new TextDecoder().decode(bytes) : '' };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export interface Difference {
  /** element@attribute (or element, or element#text), what a known finding is matched on */
  key: string;
  /** readable line: where, and the two values */
  line: string;
  /** the value in the first file and in the second (undefined where missing) */
  a?: string;
  b?: string;
}

/** Element names, and element@attribute names, in a CDXML file that the library does not know. */
export function unknownNames(xml: string): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'cdx-oracle-'));
  try {
    const inp = join(dir, 'in.cdxml');
    writeFileSync(inp, xml);
    const r = spawnSync(ORACLE, ['--names', inp], { encoding: 'utf8', timeout: TIMEOUT_MS });
    if (r.status !== 0) throw new Error(`cdx-oracle --names: ${(r.stderr || r.error?.message || '').trim()}`);
    return r.stdout.split('\n').filter(Boolean);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const parse = (text: string) => {
  const doc = new DOMParser().parseFromString(text.replace(/<!DOCTYPE[^>]*>/i, ''), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error(`not well-formed XML: ${doc.getElementsByTagName('parsererror')[0].textContent?.slice(0, 200)}`);
  return doc.documentElement;
};

interface Entry { el: Element; text: string | null }

/** Every element by its path: ids where an element has one, else its place among same-named
 *  siblings. A path seen twice (two siblings with one id) gets "~2", "~3"... and is listed. */
function index(root: Element): { all: Map<string, Entry>; twice: string[] } {
  const all = new Map<string, Entry>();
  const twice: string[] = [];
  const visit = (e: Element, path: string) => {
    let at = path;
    for (let k = 2; all.has(at); k++) at = `${path}~${k}`;
    if (at !== path) twice.push(at);
    // text only where an element holds nothing else (a style run); elsewhere it is layout
    const text = e.firstElementChild ? null : [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? '').join('');
    all.set(at, { el: e, text });
    const seen = new Map<string, number>();
    for (let c = e.firstElementChild; c; c = c.nextElementSibling) {
      const id = c.getAttribute('id');
      const n = (seen.get(c.nodeName) ?? 0) + 1;
      seen.set(c.nodeName, n);
      visit(c, `${at}/${c.nodeName}${id ? `#${id}` : `[${n}]`}`);
    }
  };
  visit(root, root.nodeName);
  return { all, twice };
}

/** Every element of a CDXML file by the same path cdxmlDifferences matches elements on. */
export function elementsByPath(text: string): Map<string, Element> {
  return new Map([...index(parse(text)).all].map(([k, v]) => [k, v.el]));
}

/** Differences between two CDXML files that the ChemDraw library wrote (so both use its spelling
 *  of every value): elements in one only, attributes missing, added or changed, changed text, and
 *  an id used twice by siblings in the second. `sameText` says whether two texts count as equal. */
export function cdxmlDifferences(want: string, got: string, sameText: (want: string, got: string) => boolean = (x, y) => x === y): Difference[] {
  const { all: a } = index(parse(want)), { all: b, twice } = index(parse(got));
  const out: Difference[] = [];
  for (const path of twice) out.push({ key: `${b.get(path)!.el.nodeName}#twice`, line: `${path}: the same id twice among siblings` });
  for (const [path, x] of a) {
    const y = b.get(path);
    const name = x.el.nodeName;
    if (!y) { out.push({ key: name, line: `${path} is missing` }); continue; }
    for (const at of [...x.el.attributes]) {
      const v = y.el.getAttribute(at.name);
      if (v === null) out.push({ key: `${name}@${at.name}`, line: `${path} @${at.name}="${at.value}" is missing`, a: at.value });
      else if (v !== at.value) out.push({ key: `${name}@${at.name}`, line: `${path} @${at.name}: "${at.value}" became "${v}"`, a: at.value, b: v });
    }
    for (const at of [...y.el.attributes]) {
      if (!x.el.hasAttribute(at.name)) out.push({ key: `${name}@${at.name}`, line: `${path} @${at.name}="${at.value}" is added`, b: at.value });
    }
    if (x.text !== null && y.text !== null && !sameText(x.text, y.text)) out.push({ key: `${name}#text`, line: `${path} text "${x.text}" became "${y.text}"`, a: x.text, b: y.text });
  }
  for (const path of b.keys()) {
    if (!a.has(path)) out.push({ key: b.get(path)!.el.nodeName, line: `${path} is added` });
  }
  return out;
}

