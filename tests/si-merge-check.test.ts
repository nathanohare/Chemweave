// The look a merge takes at itself (src/si/merge/check.ts): whatever is taken out of a finished
// project behind its back is noticed, and a merge like that stops.

import { describe, expect, it } from 'vitest';
import { lostIn, unreadable } from '../src/si/merge/check';
import type { State } from '../src/si/merge/engine';
import { LostError, mergeChecked } from '../src/si/merge/history';
import type { Items } from '../src/si/merge/items';
import { fixture } from './si-merge-fixture';
import { apart, C, C2, enc, Person, trash } from './si-merge-helpers';

const TEXT = 's-c1aa3466', TABLE = 'tables/t-1ece4eb2.json';
/** The same history, with other pieces than its entries make. */
const with_ = (s: State, items: Items): State => new Proxy(s, { get: (o, k) => (k === 'items' ? items : typeof (Reflect.get(o, k, o) as unknown) === 'function' ? (Reflect.get(o, k, o) as (...a: unknown[]) => unknown).bind(o) : Reflect.get(o, k, o)) });
const merged = () => apart(
  (p) => p.text(p.path(TEXT, 'content.txt'), (t) => `${t}\nA line of one`).compound(C, (o) => { o.values.yield.percent = '80'; }).files.set(p.path(C, 'structure.mol'), enc('one')),
  (p) => p.json(p.path(TEXT, TABLE), (o) => { o.rows[1][2].text = 'A cell of the other'; }).compound(C2, (o) => { o.values.yield = { percent: '70' }; }).compound(C, (o) => { o.values.yield.percent = '90'; }),
);

describe('the look a merge takes at itself', () => {
  it('finds nothing wrong with a good one', () => {
    const { s } = merged();
    expect([lostIn(s.h.state), lostIn(s.h.state, 'a'), lostIn(s.h.state, 'b'), unreadable(s.h.state.items, s.blobs)]).toEqual([[], [], [], []]);
  });
  it('notices each piece that is gone, one by one', () => {
    const { s } = merged(), { state } = s.h, missed: string[] = [];
    for (const [key, it] of state.items) {
      if (!['text', 'json', 'lines', 'rows', 'thread', 'blob'].includes(it.kind) || !/[A-Za-z0-9]/.test(it.value.replace(/^\{\s*"[^"]*":/, ''))) continue;
      const items = new Map(state.items); items.delete(key);
      if (!lostIn(with_(state, items)).length) missed.push(`${key} ${it.value.replace(/\s+/g, '').slice(0, 80)}`);
    }
    expect(missed).toEqual([]);
  });
  it('notices each paragraph that is gone or changed', () => {
    const { s } = merged(), { state } = s.h, key = `${TEXT}:content.txt`, lines = state.items.get(key)!.value.split('\n');
    lines.forEach((l, i) => {
      if (!l) return;
      for (const now of [lines.filter((_, j) => j !== i), lines.map((x, j) => (j === i ? `${x}!` : x))]) if (!now.includes(l)) expect(lostIn(with_(state, new Map(state.items).set(key, { kind: 'text', value: now.join('\n') }))), l).not.toEqual([]);
    });
  });
  it('notices a paragraph that is gone when it says what is a mark elsewhere', () => {
    for (const t of ['text', 'json', '-', '=2']) {
      const { s } = apart((p) => p.text(p.path(TEXT, 'content.txt'), (x) => `${x}\n${t}`), (p) => p), { state } = s.h, key = `${TEXT}:content.txt`, now = state.items.get(key)!.value.split('\n').filter((x) => x !== t).join('\n');
      expect(lostIn(state)).toEqual([]);
      expect(lostIn(with_(state, new Map(state.items).set(key, { kind: 'text', value: now }))), t).not.toEqual([]);
    }
  });
  it('notices a waiting version that nobody is asked about', () => {
    const { s } = merged();
    const none = new Proxy(s.h.state, { get: (o, k) => (k === 'conflicts' ? [] : typeof (Reflect.get(o, k, o) as unknown) === 'function' ? (Reflect.get(o, k, o) as (...a: unknown[]) => unknown).bind(o) : Reflect.get(o, k, o)) });
    expect(lostIn(none)).toEqual([`${C}:compound.json#/values/yield b.1`]);
  });
  it('notices a folder that is gone, unless someone who had it all deleted it', () => {
    const { s } = merged(), items = new Map([...s.h.state.items].filter(([k]) => !k.startsWith(C2)));
    expect(lostIn(with_(s.h.state, items)).length).toBeGreaterThan(0);
    trash(C2)(s); s.save();
    expect(lostIn(s.h.state)).toEqual([]);
  });
  it('a merge that loses something stops, and says what', () => {
    const base = fixture(), a = new Person('a', base), b = new Person('b', base);
    a.compound(C, (o) => { o.values.yield.percent = '80'; }).save();
    b.files.set(b.path(C, 'structure.mol'), enc('drawn anew')); b.save();
    // (the bytes of the other one's file did not come along)
    expect(() => mergeChecked(a.h, b.h, a.blobs, 'a')).toThrow(LostError);
    const both = new Map([...a.blobs, ...b.blobs]);
    expect(mergeChecked(a.h, b.h, both, 'a').state.entries).toHaveLength(2);
  });
});
