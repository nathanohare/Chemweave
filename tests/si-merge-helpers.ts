// People changing one SI project apart, for the tests of src/si/merge.

import { expect } from 'vitest';
import { viewOf, type Conflict } from '../src/si/merge/engine';
import { addEntry, historyFiles, mergeChecked, openHistory, rankAll, record, withoutHistory, type History } from '../src/si/merge/history';
import { filesOf, itemsOf, type Blobs, type Files, type Items } from '../src/si/merge/items';
import { decisionOn } from '../src/si/merge/record';
import { withOwnIds, markIds } from '../src/si/table-ids';
import { tableIds } from '../src/si/tables';
import { fixture } from './si-merge-fixture';

export const enc = (s: string) => new TextEncoder().encode(s);
export const dec = (b: Uint8Array | undefined) => new TextDecoder().decode(b);
export const S = 's-972b3c47', C = 'c-e2e36085', C2 = 'c-1eebe878', GP = 'gp-cb78be13';

/** One person's copy of the project. */
export class Person {
  files: Files; blobs: Blobs; h: History;
  constructor(readonly who: string, files: Files) {
    this.files = new Map(files);
    const got = openHistory(files);
    this.h = got.history; this.blobs = got.blobs;
  }
  get me() { return { who: this.who, by: this.who.toUpperCase(), at: '2026-01-01T00:00:00' }; }
  path(id: string, rel: string): string { const p = [...this.files.keys()].find((k) => k.includes(`/${id}_`) && k.slice(k.indexOf(`/${id}_`) + 1).split('/').slice(1).join('/') === rel); if (!p) throw new Error(`${id} ${rel}`); return p; }
  json(p: string, f: (o: any) => void): this { const o = JSON.parse(dec(this.files.get(p))); f(o); this.files.set(p, enc(JSON.stringify(o, null, 2) + '\n')); return this; }
  compound(id: string, f: (o: any) => void): this { return this.json(this.path(id, 'compound.json'), f); }
  text(p: string, f: (t: string) => string): this { this.files.set(p, enc(f(dec(this.files.get(p))))); return this; }
  save(): this {
    const { items, blobs } = itemsOf(this.files);
    for (const [k, b] of blobs) this.blobs.set(k, b);
    record(this.h.state, this.me, items);
    // what someone saves is what they have before them, whatever waits
    // (what a table's rows and columns are called is said in it from now on)
    sameItems(uncalled(viewOf(this.h.state, this.who)), uncalled(items));
    return this.show();
  }
  show(): this {
    const got = filesOf(viewOf(this.h.state, this.who), this.blobs, this.files);
    expect(got.missing).toEqual([]);
    this.files = got.files;
    return this;
  }
  /** Take what others saved ('s' is the shared project: each entry gets its place there). */
  get(...others: Person[]): this {
    for (const o of others) { for (const [k, b] of o.blobs) this.blobs.set(k, b); this.h = mergeChecked(this.h, o.h, this.blobs, this.who === 's' ? null : this.who); if (this.who === 's') rankAll(this.h); }
    return this.show();
  }
  decide(c: Conflict, choice: 'accept' | 'reject', note?: string): this { addEntry(this.h.state, this.me, { decisions: [decisionOn(this.h.state, c, choice, note)] }); return this.show(); }
  get open(): Conflict[] { return this.h.state.conflicts.filter((c) => c.state === 'open'); }
}
/** Without what the rows and columns of tables are called. */
const uncalled = (items: Items): Items => new Map([...items].map(([k, it]) => { if (it.kind !== 'rows') return [k, it]; const { chemweave_ids: _, ...o } = JSON.parse(it.value); return [k, { ...it, value: JSON.stringify(o) }]; }));
/** A table changed in Chemweave: read, changed and written as SiProject does it. */
export const inApp = (f: (o: any) => void) => (o: any): void => { withOwnIds(o); tableIds(o); f(o); markIds(o); };
/** The project as the shared file has it. */
export const shared = (p: Person): Files => filesOf(p.h.state.items, p.blobs, p.files).files;
export const read = (files: Files, id: string, rel = 'compound.json'): any => JSON.parse(dec([...files].find(([k]) => k.includes(`/${id}_`) && k.endsWith('/' + rel))![1]));

/** The same pieces, whatever their order (only what differs is shown). */
export function sameItems(a: Items, b: Items): void {
  expect([...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k)?.value !== b.get(k)?.value).map((k) => [k, a.get(k)?.value, b.get(k)?.value].join(' | ').replace(/\s+/g, '').slice(0, 700)).join('\n')).toBe('');
}
/** `first` and `second` made apart, arriving in that order at a third copy that made nothing. */
export function apart(first: (p: Person) => unknown, second: (p: Person) => unknown, base = fixture()): { a: Person; b: Person; s: Person } {
  const a = new Person('a', base), b = new Person('b', base), s = new Person('s', base);
  first(a); a.save(); second(b); b.save();
  s.get(a).get(b);
  // what is shared is in order: its files give the same pieces again, and the project opens
  const again = itemsOf(shared(s)).items;
  sameItems(again, s.h.state.items);
  return { a, b, s };
}
/** A new compound, copied from C. */
export const clone = (id: string) => (p: Person) => {
  const from = p.path(C, 'compound.json'), to = from.replace(/c-e2e36085_[^/]+/, `${id}_new`);
  p.files.set(to, enc(dec(p.files.get(from)).replace(C, id)));
  p.json(p.path(S, 'section.json'), (o) => { o.compound_order.push(id); });
};
/** Deleted: its folder goes to the Trash. */
export const trash = (id: string, entry = `20260101-${id}`) => (p: Person) => {
  const dir = p.path(id, id.startsWith('s-') ? 'section.json' : 'compound.json').replace(/\/[^/]+$/, '');
  for (const [k, b] of [...p.files]) if (k.startsWith(dir + '/')) { p.files.delete(k); p.files.set(`trash/${entry}/${k.slice(dir.lastIndexOf('/') + 1)}`, b); }
  p.files.set(`trash/${entry}/entry.json`, enc(`{\n  "kind": "compound",\n  "name": "x"\n}\n`));
  if (id.startsWith('s-')) p.json('project.json', (o) => { o.section_tree = o.section_tree.filter((x: any) => x.id !== id); });
  else p.json(p.path(S, 'section.json'), (o) => { o.compound_order = o.compound_order.filter((x: string) => x !== id); });
};
/** The shared project's files as they are written, history included. */
export const reopen = (p: Person): Files => new Map([...withoutHistory(shared(p)), ...historyFiles(p.h, p.blobs)]);
/** A person's own working copy, history included. */
export const ownCopy = (p: Person): Files => new Map([...withoutHistory(p.files), ...historyFiles(p.h, p.blobs, p.who)]);
/** Empty Trash. */
export const emptyTrash = (p: Person): void => { for (const k of [...p.files.keys()]) if (k.startsWith('trash/')) p.files.delete(k); };
/** A generator of numbers that is the same every run (mulberry32). */
export const dice = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
