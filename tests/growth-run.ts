// The growth check's side in the worker (tests/growth.ts): lists the cases of a kind of file and says
// how long opening and showing one takes.
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { fileCases, labelCases, ownCopyCases, textCases, type Case } from './growth-cases';
import { OPEN, type Parts } from './growth-files';
import { SAMPLES } from './growth-samples';

async function casesOf(kind: string, labels: string[]): Promise<Case[]> {
  if (kind === 'text') return textCases();
  if (kind === 'label') return labelCases(labels);
  if (kind.startsWith('made up')) return fileCases({ '': `<a ${kind.split(', ')[1].replace(/ /g, '-')}="1"><b/></a>` });
  const { parts, skip } = SAMPLES[kind], files = typeof parts === 'function' ? await parts() : parts;
  return kind === 'own copy' ? ownCopyCases(files['']) : fileCases(files, kind === 'rtf', skip);
}

let cases: Case[] = [], parsing = 0;
/** jsdom's own time to parse XML isn't the reader's, and a browser's parser is not jsdom's (but a text parsed again and again is the reader's doing). */
const parsed = new Map<string, number>();
function timeParser(): void {
  const P = (globalThis as { DOMParser: { prototype: DOMParser } }).DOMParser.prototype, parse = P.parseFromString;
  P.parseFromString = function (...a) { const t = performance.now(); try { return parse.apply(this, a); } finally { const times = (parsed.get(a[0]) ?? 0) + 1; parsed.set(a[0], times); if (times < 4) parsing += performance.now() - t; } };
}
/** A list as the DOM gives it, but a plain array: in jsdom each look at one of a list's n elements takes n steps, in a browser one. */
class Elements extends Array<Element> { item(i: number): Element | null { return this[i] ?? null; } }
function plainLists(): void {
  const proto = (globalThis as unknown as { Element: { prototype: Element } }).Element.prototype, docProto = (globalThis as unknown as { Document: { prototype: Document } }).Document.prototype;
  let impl: symbol | undefined;
  const kept = new WeakMap<Node, Map<string, { version: number; list: Elements }>>();
  // (jsdom counts the changes under each node)
  const cached = (el: Node, key: string, make: () => Elements): Elements => {
    impl ??= Object.getOwnPropertySymbols(el).find((x) => x.description === 'impl');
    const { _version: version } = (el as unknown as Record<symbol, { _version: number }>)[impl!];
    let of = kept.get(el);
    if (!of) kept.set(el, of = new Map());
    let had = of.get(key);
    if (had?.version !== version) of.set(key, had = { version, list: make() });
    return had.list;
  };
  const kids = (el: ParentNode): Elements => { const list = new Elements(); for (let c = el.firstElementChild; c; c = c.nextElementSibling) list.push(c); return list; };
  const under = (el: ParentNode, is: (e: Element) => boolean): Elements => {
    const list = new Elements(), next: Element[] = [];
    for (let c = el.lastElementChild; c; c = c.previousElementSibling) next.push(c);
    for (let e = next.pop(); e; e = next.pop()) { if (is(e)) list.push(e); for (let c = e.lastElementChild; c; c = c.previousElementSibling) next.push(c); }
    return list;
  };
  for (const on of [proto, docProto]) {
    Object.defineProperty(on, 'children', { configurable: true, get(this: ParentNode & Node) { return cached(this, '', () => kids(this)); } });
    Object.assign(on, {
      getElementsByTagName(this: ParentNode & Node, name: string) { const html = (this.ownerDocument ?? this as Document).contentType === 'text/html', n = html ? name.toLowerCase() : name; return cached(this, `t ${n}`, () => under(this, (e) => n === '*' || (html ? e.tagName.toLowerCase() : e.tagName) === n)); },
      getElementsByTagNameNS(this: ParentNode & Node, ns: string | null, name: string) { return cached(this, `n ${ns} ${name}`, () => under(this, (e) => (ns === '*' || e.namespaceURI === (ns || null)) && (name === '*' || e.localName === name))); },
    });
  }
}

/** How long a fixed piece of work of the kinds readers do takes, ms: the least of a few, so that what else runs hardly counts. */
function machine(): number {
  let least = Infinity;
  for (let r = 0; r < 8; r++) {
    const t = performance.now(), seen = new Map<string, number>(), text = 'many <b>words</b> in a row '.repeat(3000);
    for (const m of text.matchAll(/<(\/?)(\w+)>|\w+/g)) seen.set(`${m[0]}${m.index % 5000}`, m.index);
    if (seen.size) least = Math.min(least, performance.now() - t);
  }
  return least;
}
// (what a weak reference holds is let go only once the work in hand is over, and some only by a second clean-up)
const gc = async (): Promise<void> => { setFlagsFromString('--expose-gc'); const clean = runInNewContext('gc') as () => void; for (let i = 0; i < 2; i++) { await new Promise((go) => { setImmediate(go); }); clean(); } };
const memory = (): number => { const { heapUsed, external } = process.memoryUsage(); return (heapUsed + external) / 1e6; };
let empty = 0;
export async function start(kind: string, labels: string[]): Promise<{ names: string[]; machine: number }> {
  timeParser(); plainLists(); cases = await casesOf(kind, labels);
  const ms = machine(); await gc(); empty = memory();
  return { names: cases.map((c) => c.name), machine: ms };
}

/** With this much more memory in use than at the start, MB, what the opened file itself keeps is measured. */
const HEAVY = 80;
/** What opening gave (held here alone, so that it can be let go). */
let kept: unknown;
async function run(step: (got: never) => unknown, first: boolean): Promise<void> { const gave = await step(kept as never); if (first) kept = gave; }
/** The least time each step takes, ms, of `runs`; what is kept of the file in memory where that is much, MB; and why it was refused. */
export interface Took { ms: number[]; held: number; refused?: string }
async function least(kind: string, parts: Parts, runs: number, weigh = false): Promise<Took> {
  const ms = [Infinity, Infinity];
  let refused: string | undefined, held = 0;
  for (let r = 0; r < runs; r++) {
    if (r) await new Promise((go) => { setImmediate(go); }); // (what the run before held weakly can be let go now)
    const steps = OPEN[kind.split(',')[0]](parts);
    kept = undefined;
    parsed.clear();
    for (const [i, step] of steps.entries()) {
      parsing = 0;
      const t = performance.now();
      try { await run(step!, !i); } catch (e) { refused = String((e as Error)?.message ?? e).slice(0, 160); }
      ms[i] = Math.min(ms[i], performance.now() - t - parsing);
      if (refused) break;
    }
    if (weigh && memory() - empty > HEAVY) {
      parsed.clear(); await gc();
      const full = memory();
      kept = undefined;
      if (full - empty > HEAVY) { await gc(); held = full - memory(); }
    }
  }
  return { ms: ms.map((t) => (t === Infinity ? 0 : t)), held, ...(refused ? { refused } : {}) };
}
/** Milliseconds to open and to show case n with k copies (or, for `rest`, the same file with one), least of `runs`, and whether it was refused; undefined where the rest of the file doesn't grow. */
export async function time(kind: string, n: number, k: number, runs: number, rest: boolean): Promise<Took | undefined> {
  const { without } = cases[n], make = rest ? without : cases[n].make;
  if (!make) return undefined;
  if (kind !== 'label') return least(kind, make(k), runs, k === 500 && runs === 1);
  // (each time another label: what was read of one is kept)
  let got = await least(kind, make(k), 1);
  for (let r = 1; r < runs; r++) { const next = await least(kind, make(k), 1); got = { ...got, refused: got.refused ?? next.refused, ms: got.ms.map((t, i) => Math.min(t, next.ms[i])) }; }
  return got;
}
