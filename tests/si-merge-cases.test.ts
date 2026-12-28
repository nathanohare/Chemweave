// Particular sequences of saves, decisions, deletions and restores in which someone's work could
// be lost, or two computers could end up with different projects (src/si/merge).

import { describe, expect, it } from 'vitest';
import { lostIn } from '../src/si/merge/check';
import { viewOf } from '../src/si/merge/engine';
import { restoring, undoing } from '../src/si/merge/record';
import { addEntries, addEntry, combine, historyFiles, missingFor, openHistory, rankAll, readEntry, SameEntryError, stateAt } from '../src/si/merge/history';
import { printedIds } from '../src/si/merge/id-changes';
import { atKey, filesOf, itemsOf, type Files } from '../src/si/merge/items';
import { fixture } from './si-merge-fixture';
import { apart, C, C2, clone, dec, emptyTrash, enc, GP, inApp, ownCopy, Person, read, reopen, S, sameItems, shared, trash } from './si-merge-helpers';

const TEXT = 's-c1aa3466', TABLE = 'tables/t-1ece4eb2.json';
const y = (v: string, id = C) => (p: Person) => p.compound(id, (o) => { o.values.yield.percent = v; });
const yieldOf = (f: Files, id = C) => read(f, id).values.yield.percent;
const content = (p: Person) => p.path(TEXT, 'content.txt');
const textIn = (f: Files) => dec([...f].find(([k]) => k.includes(`/${TEXT}_`) && k.endsWith('/content.txt'))![1]);
const written = (t: string): Files => { const f = fixture(); f.set([...f.keys()].find((k) => k.endsWith('content.txt'))!, enc(t)); return f; };
const T = (from: string, to: string) => (p: Person) => p.text(content(p), (t) => t.replace(from, to));
const all = (to: string) => (p: Person) => p.text(content(p), () => to);
const table = (f: (o: any) => void) => (p: Person) => p.json(p.path(TEXT, TABLE), inApp(f));
const cell = (f: Files, r: number, c: number) => read(f, TEXT, TABLE).rows[r][c]?.text;
const live = (f: Files, id = C) => [...f.keys()].some((k) => k.startsWith('sections/') && k.includes(`/${id}_`));
const order = (f: Files) => read(f, S, 'section.json').compound_order as string[];
const move = (id: string, to: number) => (p: Person) => p.json(p.path(S, 'section.json'), (o) => { o.compound_order.splice(o.compound_order.indexOf(id), 1); o.compound_order.splice(to, 0, id); });
const kinds = (p: Person) => p.open.map((c) => c.kind);

describe('a decision holds only for the versions the one who made it saw', () => {
  it('stays open when the version that is there was changed since', () => {
    const { s } = apart(y('90'), y('80'));
    const c = new Person('c', fixture()).get(s), d = new Person('d', fixture()).get(s);
    y('95')(c); c.save(); d.decide(d.open[0], 'accept', 'I saw 90');
    s.get(c, d);
    expect(yieldOf(shared(s))).toBe('95');
    expect(s.open.map((x) => x.decisions.map((n) => n.note))).toEqual([['I saw 90']]);
    d.get(s).decide(d.open[0], 'accept'); s.get(d);
    expect([yieldOf(shared(s)), s.open.length]).toEqual(['80', 0]);
  });
  it('stays open when the version that waits was changed since', () => {
    for (const choice of ['accept', 'reject'] as const) {
      const { b, s } = apart(y('90'), y('80'));
      const d = new Person('d', fixture()).get(s);
      b.get(s); y('81')(b); b.save(); d.decide(d.open[0], choice);
      s.get(b, d); b.get(s);
      // (what was picked is what is there; the version typed since waits against it)
      expect([yieldOf(shared(s)), yieldOf(b.files), s.open.length]).toEqual([choice === 'accept' ? '80' : '90', '81', 1]);
    }
  });
  it('does not delete what someone wrote in the meantime, whichever comes first', () => {
    for (const first of ['edit', 'decision']) {
      const { a, s } = apart(trash(C), y('1'));
      a.get(s); emptyTrash(a); a.save(); s.get(a);
      const c = new Person('c', fixture()).get(s), d = new Person('d', fixture()).get(s);
      c.compound(C, (o) => { o.values.physical_state.text = 'typed since'; }); c.save();
      d.decide(d.open[0], 'accept');
      if (first === 'edit') s.get(c, d); else s.get(d, c);
      expect(read(shared(s), C).values.physical_state.text).toBe('typed since');
      expect(kinds(s)).toEqual(['deleted']);
    }
  });
  it('is a conflict again when any two who had not seen each other decided differently', () => {
    const { s } = apart(y('90'), y('80'));
    const p = new Person('p', fixture()).get(s), q = new Person('q', fixture()).get(s), r = new Person('r', fixture());
    p.decide(p.open[0], 'accept'); q.decide(q.open[0], 'reject');
    r.get(q); r.decide(r.h.state.conflicts[0], 'reject');
    s.get(p, q, r);
    expect(s.open).toHaveLength(1);
    s.decide(s.open[0], 'reject');
    expect(s.open).toEqual([]);
  });
  it('follows its conflict when the two versions are the other way round', () => {
    // b's save reached the shared project first; the one who joined a and b directly has a's first
    const joined = (x: (p: Person) => unknown, z: (p: Person) => unknown) => {
      const { a, b, s } = apart(x, z);
      const c = new Person('c', fixture()).get(b, a);
      return { a, b, s, c };
    };
    const one = joined(y('90'), y('80'));
    one.c.decide(one.c.open[0], 'accept'); one.c.decide(one.c.h.state.conflicts[0], 'reject');
    one.s.get(one.c);
    expect([yieldOf(shared(one.s)), one.s.open.length]).toEqual([yieldOf(shared(one.c)), 0]);
    const base = fixture(), a = new Person('a', base), b = new Person('b', base), c = new Person('c', base), s = new Person('s', base);
    move(C, 7)(a); a.save(); move(C, 0)(b); b.save();
    c.get(a, b); // (a's first, as nothing says otherwise)
    expect(order(shared(c)).indexOf(C)).toBe(7);
    c.decide(c.open[0], 'accept');
    expect(order(shared(c)).indexOf(C)).toBe(0);
    s.get(b, a, c);
    expect([order(shared(s)).indexOf(C), s.open.length]).toEqual([0, 0]);
  });
});

describe('typing around a version of one’s own that waits', () => {
  const three = written('One\nTwo\nThree');
  it('changes only its own paragraph of it', () => {
    const { b, s } = apart(T('Two', 'A2'), T('Two', 'B2'), three);
    b.get(s); all('One new\nB2 more\nAdded\nThree')(b); b.save(); s.get(b);
    expect(textIn(shared(s))).toBe('One new\nA2\nAdded\nThree');
    s.decide(s.open[0], 'accept');
    expect(textIn(shared(s))).toBe('One new\nB2 more\nAdded\nThree');
  });
  it('all of it rewritten: only the paragraph that waited still does', () => {
    const { b, s } = apart(T('Two', 'A2'), T('Two', 'B2'), three);
    b.get(s); all('Completely different')(b); b.save(); s.get(b);
    expect(textIn(shared(s)).split('\n').sort()).toEqual(['A2', 'Completely different']);
    expect(s.open.map((c) => [c.kind, c.other])).toEqual([['part', null]]);
    s.decide(s.open[0], 'accept');
    expect(textIn(shared(s))).toBe('Completely different');
    s.decide(s.h.state.conflicts[0], 'reject');
    expect(textIn(shared(s)).split('\n').sort()).toEqual(['A2', 'Completely different']);
  });
  it('accepting one paragraph leaves its neighbor as someone else made it', () => {
    const { s } = apart(T('Two', 'A2'), T('Two', 'B2'), three);
    const c = new Person('c', three).get(s);
    all('One rewritten\nThree')(c); c.save(); s.get(c);
    s.decide(s.open[0], 'accept');
    expect(textIn(shared(s)).split('\n').sort()).toEqual(['B2', 'One rewritten', 'Three']);
  });
  it('taking one’s own paragraph out again ends the conflict', () => {
    const { b, s } = apart(T('Two\n', ''), T('Two', 'B2'), three);
    b.get(s); expect(textIn(b.files)).toBe('One\nB2\nThree');
    all('One\nThree')(b); b.save(); s.get(b);
    expect([textIn(shared(s)), s.open.length]).toEqual(['One\nThree', 0]);
  });
  it('another cell of the same row is changed for everyone', () => {
    const { b, s } = apart(table((o) => { o.rows[1][2].text = 'X'; }), table((o) => { o.rows[1][2].text = 'Y'; }));
    b.get(s); table((o) => { o.rows[1][4].text = 'later'; })(b); b.save(); s.get(b);
    expect([cell(shared(s), 1, 2), cell(shared(s), 1, 4)]).toEqual(['X', 'later']);
    s.decide(s.open[0], 'reject'); b.get(s);
    expect([cell(b.files, 1, 2), cell(b.files, 1, 4)]).toEqual(['X', 'later']);
  });
});

describe('neighbors', () => {
  const both = (base: string, one: string, two: string, want: string) => {
    for (const [x, z] of [[one, two], [two, one]]) { const { s } = apart(all(x), all(z), written(base)); expect([textIn(shared(s)), s.open.length]).toEqual([want, 0]); }
  };
  it('paragraphs beside each other changed or taken out by two people merge', () => {
    both('a\nb\nc\nd', 'a\nc\nd', 'a\nb\nd', 'a\nd');
    both('One\nTwo\nThree', 'One\nThree', 'One, edited\nTwo\nThree', 'One, edited\nThree');
  });
  it('and so do table rows', () => {
    for (const flip of [false, true]) {
      const e = [table((o) => { o.rows.splice(3, 1); }), table((o) => { o.rows[4][2].text = 'Z'; })];
      const { s } = apart(e[flip ? 1 : 0], e[flip ? 0 : 1]);
      expect([cell(shared(s), 3, 0), cell(shared(s), 3, 2), s.open.length]).toEqual([cell(fixture(), 4, 0), 'Z', 0]);
    }
  });
});

describe('a table’s columns', () => {
  const even = (f: Files) => { const t = read(f, TEXT, TABLE); return t.rows.every((r: unknown[]) => r.length === t.columns.length); };
  const width = (f: Files) => read(f, TEXT, TABLE).columns.length;
  const add = (v: string) => table((o) => { o.columns.push('center'); for (const r of o.rows) r.push({ text: v }); });
  const remove = table((o) => { o.columns.pop(); for (const r of o.rows) r.pop(); });
  const row = table((o) => { o.rows.push(structuredClone(o.rows[2])); });
  it('changed by one while the other changes the table: both changes are there', () => {
    const [w, h] = [width(fixture()), read(fixture(), TEXT, TABLE).rows.length];
    // (a row that is new has something typed in the column that is taken out: that waits)
    for (const [x, z, cols, rows, waits] of [[add('A'), add('B'), 2, 0, []], [remove, row, -1, 1, ['part']], [row, remove, 0, 1, ['part']], [remove, add('B'), 0, 0, []]] as const) {
      const { b, s } = apart(x, z);
      expect([kinds(s), even(shared(s)), width(shared(s)), read(shared(s), TEXT, TABLE).rows.length]).toEqual([waits, true, w + cols, h + rows]);
      b.get(s); expect(even(b.files)).toBe(true);
      table((o) => { o.rows[1][1].text = 'more'; })(b); b.save(); s.get(b);
      expect([kinds(s), even(shared(s)), cell(shared(s), 1, 1)]).toEqual([waits, true, 'more']);
    }
  });
  it('taken out by one while the other typed in it: the first stays, the other waits', () => {
    const typed = table((o) => { o.rows[1].at(-1).text = 'typed'; }), n = width(fixture());
    for (const [x, z, first, then] of [[remove, typed, n - 1, n], [typed, remove, n, n - 1]] as const) {
      const { s } = apart(x, z);
      expect([kinds(s), even(shared(s)), width(shared(s))]).toEqual([['part'], true, first]);
      const c = s.open[0];
      s.decide(c, 'accept');
      expect([kinds(s), even(shared(s)), width(shared(s))]).toEqual([[], true, then]);
      s.decide(c, 'reject');
      expect([kinds(s), even(shared(s)), width(shared(s))]).toEqual([[], true, first]);
    }
  });
  it('changed by one person alone, or the same way by both', () => {
    for (const [x, z] of [[add('A'), y('1')], [remove, remove]] as const) { const { s } = apart(x, z); expect([even(shared(s)), s.open.length]).toEqual([true, 0]); }
  });
});

describe('going back', () => {
  it('to a version in the Trash after it was emptied', () => {
    for (const how of ['restore', 'undo']) {
      const a = new Person('a', fixture());
      trash(C)(a); a.save(); emptyTrash(a); a.save();
      if (how === 'restore') addEntry(a.h.state, a.me, { ...restoring(a.h.state, 'a', stateAt(a.h.state, 1), a.blobs), restored: 'a.1' });
      else addEntry(a.h.state, a.me, undoing(a.h.state, 'a', a.h.state.entries[1]));
      a.show();
      sameItems(a.h.state.items, stateAt(a.h.state, 1).items);
      expect([...a.files.keys()].filter((k) => k.startsWith('recovered'))).toEqual([]);
    }
  });
  it('restores the project for everyone, whatever of one’s own waited', () => {
    const { a, s } = apart(trash(C), y('1'));
    a.get(s);
    addEntry(a.h.state, a.me, { ...restoring(a.h.state, 'a', stateAt(a.h.state, 0), a.blobs), restored: '' }); a.show(); s.get(a);
    sameItems(s.h.state.items, itemsOf(fixture()).items);
    sameItems(viewOf(a.h.state, 'a'), itemsOf(fixture()).items);
    const two = apart(y('90'), y('80')), b = two.b.get(two.s);
    addEntry(b.h.state, b.me, { ...restoring(b.h.state, 'b', stateAt(b.h.state, 0), b.blobs), restored: '' }); b.show();
    expect(yieldOf(b.files)).toBe('96');
    // the version that waited can be taken up again
    b.decide(b.h.state.conflicts[0], 'accept');
    expect(yieldOf(shared(b))).toBe('80');
  });
  it('keeps the zipped snapshots', () => {
    const p = new Person('a', fixture()); y('1')(p); p.save(); p.files.set('snapshots/one.zip', new Uint8Array([1])); p.save();
    expect(restoring(p.h.state, 'a', stateAt(p.h.state, 0), p.blobs).changes.map((c) => c.key)).toEqual([expect.stringContaining('/values/yield')]);
  });
  it('says when a large file it needs was not kept', () => {
    const add = (n: number) => (p: Person) => { const b = new Uint8Array(1024 * 1024 + 9); b[0] = n; p.files.set('front/logo.png', b); };
    const { s } = apart(add(1), add(2));
    s.decide(s.open[0], 'accept');
    const q = new Person('q', reopen(s)), c = q.h.state.conflicts[0];
    expect(missingFor(q.h.state, c, 'reject', q.blobs)).toEqual(['logo.png']);
    expect(missingFor(s.h.state, s.h.state.conflicts[0], 'reject', s.blobs)).toEqual([]);
  });
  it('a deletion undone by the one who made it is no deletion any more', () => {
    const { a, b, s } = apart(y('1'), trash(C));
    b.get(s); const back = undoing(b.h.state, 'b', b.h.state.entries.find((e) => e.who === 'b')!);
    addEntry(b.h.state, b.me, back); b.show(); s.get(b); a.get(s);
    expect(live(b.files)).toBe(true);
    expect(kinds(s)).not.toContain('deleted');
    expect(yieldOf(a.files)).toBe('1');
  });
});

describe('deleted by two people', () => {
  it('for good by one, changed first and then deleted by the other: the change comes back with it', () => {
    const gone = (p: Person) => { trash(C)(p); emptyTrash(p); }, base = fixture();
    const a = new Person('a', base), b = new Person('b', base), s = new Person('s', base);
    gone(a); a.save(); y('typed')(b); trash(C)(b); b.save();
    addEntry(b.h.state, b.me, undoing(b.h.state, 'b', b.h.state.entries[0], b.h.state.entries[0].changes.filter((c) => !c.key.includes('yield')))); b.show();
    s.get(a, b);
    expect([live(shared(s)), yieldOf(shared(s))]).toEqual([true, 'typed']);
  });
});

describe('versions that wait one after the other', () => {
  it('each stay where they are when their maker types on', () => {
    const lines = (p: Person, ...l: string[]) => { p.text(p.path('s-c1aa3466', 'content.txt'), () => l.join('\n')); p.save(); };
    const base = fixture(), first = new Person('f', base);
    lines(first, 'one', 'two', 'three');
    const a = new Person('a', first.files), b = new Person('b', first.files), s = new Person('s', first.files);
    lines(a, 'one of A', 'three'); lines(b, 'nothing like it', 'one of B', 'three');
    s.get(b, a); a.get(s);
    lines(a, 'one of A', 'new', 'three, more');
    expect(viewOf(a.h.state, 'a').get('s-c1aa3466:content.txt')!.value).toBe('one of A\nnew\nthree, more');
  });
});

describe('a deletion that was accepted, of something changed meanwhile', () => {
  it('comes back whole, with the order of its lists', () => {
    const base = fixture(), a = new Person('a', base), b = new Person('b', base), c = new Person('c', base), s = new Person('s', base);
    y('typed')(a); a.save(); trash(C)(b); b.save();
    s.get(a, b); s.decide(s.open.find((x) => x.kind === 'deleted')!, 'accept'); rankAll(s.h);
    c.get(a); y('again')(c); c.save(); s.get(c);
    expect([live(shared(s)), yieldOf(shared(s))]).toEqual([true, 'again']);
    sameItems(itemsOf(shared(s)).items, s.h.state.items);
  });
  it('its section for good, with a compound added to it meanwhile: the same', () => {
    const N = 'c-00000001', base = fixture(), a = new Person('a', base), b = new Person('b', base), c = new Person('c', base), s = new Person('s', base);
    clone(N)(a); a.save();
    const dir = b.path(S, 'section.json').replace(/\/[^/]+$/, '');
    for (const k of [...b.files.keys()]) if (k.startsWith(`${dir}/`)) b.files.delete(k);
    b.json('project.json', (o) => { o.section_tree = o.section_tree.filter((x: { id: string }) => x.id !== S); });
    b.save();
    s.get(a, b); s.decide(s.open.find((x) => x.kind === 'deleted')!, 'accept'); rankAll(s.h);
    expect(live(shared(s), N)).toBe(false);
    c.get(a); y('again', N)(c); c.save(); s.get(c);
    expect([live(shared(s), N), yieldOf(shared(s), N)]).toEqual([true, 'again']);
    sameItems(itemsOf(shared(s)).items, s.h.state.items);
  });
});

describe('a folder deleted for good', () => {
  it('takes along a compound they had deleted while that deletion waited', () => {
    const base = fixture(), a = new Person('a', base), b = new Person('b', base);
    y('typed')(a); a.save(); trash(C)(b); b.save(); b.get(a);
    const dir = b.path(S, 'section.json').replace(/\/[^/]+$/, '');
    for (const k of [...b.files.keys()]) if (k.startsWith(`${dir}/`) || k.startsWith('trash/')) b.files.delete(k);
    b.json('project.json', (o) => { o.section_tree = o.section_tree.filter((x: { id: string }) => x.id !== S); });
    b.save();
    expect([...shared(b).keys()].filter((k) => k.includes(C) || k.startsWith('recovered/'))).toEqual([]);
    expect(b.open).toEqual([]);
  });
});

describe('rows that wait, one before the other', () => {
  it('are both kept when the columns change', () => {
    const table = (p: Person, f: (o: any) => void) => p.json(p.path('s-c1aa3466', 'tables/t-1ece4eb2.json'), f);
    const base = fixture(), a = new Person('a', base), b = new Person('b', base), s = new Person('s', base);
    table(a, (o) => { o.rows.splice(1, 1); o.rows[1][3].text = 'mine'; }); a.save();
    table(b, (o) => { o.rows.splice(1, 1); o.rows[1][0].text = 'theirs'; }); b.save();
    s.get(a, b); a.get(s);
    table(a, (o) => { o.columns.pop(); for (const row of o.rows) row.pop(); }); a.save(); s.get(a);
    const waits = JSON.stringify([...s.h.state.items.values()].map((x) => x.value).concat(s.open.map((c) => c.other ?? '')));
    expect([waits.includes('mine'), waits.includes('theirs')]).toEqual([true, true]);
  });
});

describe('the same entries give the same project', () => {
  const people = () => { const base = fixture(), [a, b, c] = ['a', 'b', 'c'].map((w) => new Person(w, base)); y('A')(a); a.save(); y('B')(b); b.save(); y('C', C2)(c); c.save(); return { base, a, b, c }; };
  it('in whatever order copies are put together, with the first to reach the shared project first', () => {
    const { base, a, b, c } = people(), s = new Person('s', base).get(b).get(a);
    const ways = [combine(s.h, combine(b.h, c.h)), combine(combine(s.h, b.h), c.h), combine(c.h, combine(a.h, s.h)), combine(combine(a.h, b.h), combine(c.h, s.h))];
    for (const h of ways) { expect(h.state.entries.map((e) => e.id)).toEqual(['b.1', 'a.1', 'c.1']); expect(h.state.items).toEqual(ways[0].state.items); expect(h.state.conflicts).toEqual(ways[0].state.conflicts); }
    expect(yieldOf(filesOf(ways[0].state.items, a.blobs, a.files).files)).toBe('B');
  });
  it('also when two people wrote the shared file at the same moment', () => {
    const { base, a, b, c } = people();
    const one = new Person('s', base).get(b).get(a), two = new Person('s', base).get(c).get(a).get(b);
    const x = combine(one.h, two.h), z = combine(two.h, one.h);
    expect(x.state.entries.map((e) => e.id)).toEqual(z.state.entries.map((e) => e.id));
    expect([...rankAll(x).ranks].sort()).toEqual([...rankAll(z).ranks].sort());
    expect(x.state.conflicts).toEqual(z.state.conflicts);
    // and the places are kept in the file
    const files = new Map([...filesOf(x.state.items, a.blobs, a.files).files, ...historyFiles(x, a.blobs)]);
    expect(openHistory(files).history).toEqual(x);
  });
  it('never drops one of two entries with the same name', () => {
    const base = fixture(), one = new Person('a', base), two = new Person('a', base), s = new Person('s', base);
    y('1')(one); one.save(); y('2', C2)(two); two.save(); s.get(one);
    expect(() => s.get(two)).toThrow(SameEntryError);
    expect(() => addEntries(s.h, two.h.state.entries)).toThrow(SameEntryError);
    expect(() => s.get(one)).not.toThrow();
  });
});

describe('opening', () => {
  it('a working copy with versions that wait: they still wait', () => {
    const p0 = fixture();
    for (const [x, z] of [[y('90'), y('80')], [y('90'), trash(C)], [move(C, 7), move(C, 0)], [T('a', 'A1 '), T('a', 'A2 ')]] as const) {
      const { b, s } = apart(x, z, p0);
      b.get(s);
      const got = openHistory(ownCopy(b), 'b');
      expect(got.outside).toBeNull();
      expect(got.history.state.conflicts).toEqual(s.h.state.conflicts);
      sameItems(got.history.state.items, s.h.state.items);
    }
  });
  it('sees a change made without the history to a piece nobody had changed yet', () => {
    const p = new Person('a', fixture()); y('1')(p); p.save();
    const q = new Person('x', reopen(p));
    q.compound(C2, (o) => { o.values.name.text = 'by hand'; });
    const got = openHistory(q.files);
    expect(got.outside?.changes.map((c) => c.key)).toEqual([expect.stringContaining(`${C2}:compound.json#/values/name`)]);
    sameItems(stateAt(got.history.state, 0).items, itemsOf(fixture()).items);
    expect(combine(p.h, got.history).state.items).toEqual(got.history.state.items);
  });
  it('refuses values and names no project could have', () => {
    const p = new Person('a', fixture()); y('1')(p); p.save();
    const files = reopen(p), h = JSON.parse(dec(files.get('chemweave-history.json')));
    const change = (key: string, kind: string, after: string) => { const o = structuredClone(h); o.entries[0].changes.push({ key, kind, before: null, after }); return o; };
    const blob = (name: string) => JSON.stringify([[name, 'x', 1]]);
    const T1 = `${TEXT}:tables/t-1.json#/rows`;
    for (const [key, kind, after] of [
      [':../../outside.txt', 'text', 'x'], [':/etc/x.txt', 'text', 'x'], [':..~1..~1x.txt', 'text', 'x'], [':a\\..\\..\\x.txt', 'text', 'x'], [':.git/hooks/pre-commit', 'text', 'x'], [':build/x.txt', 'text', 'x'], [':chemweave-history.json', 'text', 'x'],
      [`${C}@at`, 'at', `:../../${C}_x`], [`${C}@at`, 'at', ':elsewhere'], ['../x@at', 'at', ':x'], ['../x:a.txt', 'text', 'x'], [':front/a.png', 'blob', blob('../../x.png')], [':front/a.png', 'blob', '{}'],
      [T1, 'rows', '{"rows": 5}'], [T1, 'rows', '{"rows": [5]}'], [`${S}:section.json#/id_table`, 'lines', '{}'], [':chemweave-flags.json#/threads/x', 'thread', '{"x": {"replies": [null]}}'], [':chemweave-flags.json#/threads/x', 'thread', '{ NaN x'],
    ]) {
      const o = change(key, kind, after);
      expect(readEntry(o.entries[0]), `${key} ${after}`).toBeNull();
      expect(() => openHistory(new Map([...files, ['chemweave-history.json', enc(JSON.stringify(o))]]))).toThrow(/cannot be read/);
    }
    const o = structuredClone(h); o.start[0][2] = 'other';
    expect(() => openHistory(new Map([...files, ['chemweave-history.json', enc(JSON.stringify(o))]]))).toThrow(/cannot be read/);
  });
});

describe('pieces', () => {
  it('pictures of General Information, each its own', () => {
    const base = fixture(); base.set('front/front.json', enc('{\n  "figures": {}\n}\n'));
    const add = (id: string) => (p: Person) => p.json('front/front.json', (o) => { o.figures[id] = { caption: id }; });
    const { s } = apart(add('f-1'), add('f-2'), base);
    expect([Object.keys(JSON.parse(dec(shared(s).get('front/front.json'))).figures).sort(), s.open]).toEqual([['f-1', 'f-2'], []]);
  });
  it('a name, HRMS or report entered for the first time is checked against a structure changed apart', () => {
    const base = fixture(); const p0 = new Person('x', base); p0.compound(C, (o) => { delete o.values.hrms; delete o.values.nmr; delete o.values.name; });
    const mol = (p: Person) => p.text(p.path(C, 'structure.mol'), (t) => t + '1');
    for (const set of [(o: any) => { o.values.hrms = { found: '1' }; }, (o: any) => { o.values.nmr = [{ id: 'r-1', text: 'H' }]; }, (o: any) => { o.values.name = { text: 'n' }; }]) {
      const { s } = apart(mol, (p) => p.compound(C, set), p0.files);
      expect(kinds(s)).toEqual(['check']);
    }
  });
  it('the program’s own files are no part of the project', () => {
    const f = fixture(), n = itemsOf(f).items.size;
    for (const k of ['ai-keys.json', 'project.json.1234-5.saving', 'sections/.DS_Store']) f.set(k, enc('{}'));
    expect(itemsOf(f).items.size).toBe(n);
  });
  it('a printed ID typed as a number', () => {
    const f = new Person('x', fixture()).compound(C, (o) => { o.id_override = 7; }).files;
    expect(printedIds(itemsOf(f).items).get(C)).toBe('7');
  });
  it('a reference added twice: what only one says is kept, and different values are a conflict', () => {
    const add = (id: string, more: object) => (p: Person) => p.json('references.json', (o) => { o.push({ id, type: 'article', title: 'T', doi: '10.1000/example', ...more }); });
    const got = (f: Files) => JSON.parse(dec(f.get('references.json'))).filter((r: any) => r.doi === '10.1000/example');
    const one = apart(add('r-aaaaaaaa', { year: '1999' }), add('r-bbbbbbbb', { pages: '1-2' }));
    expect(got(shared(one.s))).toEqual([{ id: 'r-aaaaaaaa', type: 'article', title: 'T', doi: '10.1000/example', year: '1999', pages: '1-2' }]);
    expect(one.s.open).toEqual([]);
    const two = apart(add('r-aaaaaaaa', { year: '1999' }), add('r-bbbbbbbb', { year: '2000' }));
    expect(kinds(two.s)).toEqual(['value']);
    two.s.decide(two.s.open[0], 'accept');
    expect(got(shared(two.s)).map((r: any) => [r.id, r.year])).toEqual([['r-aaaaaaaa', '2000']]);
  });
  it('two hundred compounds added in one save are taken in quickly', () => {
    const p = new Person('a', fixture()), from = p.path(C, 'compound.json'), ids = Array.from({ length: 200 }, (_, i) => `c-${String(i).padStart(8, '0')}`);
    for (const id of ids) p.files.set(from.replace(/c-e2e36085_[^/]+/, `${id}_new`), enc(dec(p.files.get(from)).replace(C, id)));
    p.json(p.path(S, 'section.json'), (o) => { o.compound_order.push(...ids); });
    p.save();
    // (each touched list once looked through every piece: 2.3 s; the limit is loose for a slow machine)
    const t = performance.now(); stateAt(p.h.state, 1);
    expect(performance.now() - t).toBeLessThan(1000);
  });
});

describe('taking back something one added that someone else changed since', () => {
  const back = (p: Person, n = 0) => {
    const u = undoing(p.h.state, p.who, p.h.state.entries.filter((e) => e.who === p.who)[n]);
    addEntry(p.h.state, p.me, u); p.show();
    return u.stuck;
  };
  const N = 'c-00000001';
  it('a compound stays, whole and where it is', () => {
    const base = fixture(), a = new Person('a', base), b = new Person('b', base);
    clone(N)(a); a.save(); b.get(a); y('theirs', N)(b); move(N, 1)(b); b.save(); a.get(b);
    const was = a.files;
    expect(back(a).some((k) => k.startsWith(N))).toBe(true);
    expect([live(a.files, N), yieldOf(a.files, N), order(a.files).indexOf(N)]).toEqual([true, 'theirs', 1]);
    sameItems(itemsOf(a.files).items, itemsOf(was).items);
  });
  it('also when they added something to it', () => {
    const base = fixture(), a = new Person('a', base), b = new Person('b', base);
    clone(N)(a); a.save(); b.get(a); b.files.set(b.path(N, 'compound.json').replace('compound.json', 'spectra/new.pdf'), enc('x')); b.save(); a.get(b);
    expect(back(a)).not.toEqual([]);
    expect([live(a.files, N), [...a.files.keys()].some((k) => k.endsWith('/spectra/new.pdf'))]).toEqual([true, true]);
  });
  it('a general procedure keeps its entry in the section', () => {
    const base = fixture(), a = new Person('a', base), b = new Person('b', base), G = 'gp-00000001';
    const file = a.path(S, 'section.json').replace('section.json', `procedures/${G}.txt`);
    a.files.set(file, enc('Stir.')); a.json(a.path(S, 'section.json'), (o) => { o.general_procedures.push({ id: G, name: 'B' }); }); a.save();
    b.get(a); b.text(file, () => 'Stir well.'); b.save(); a.get(b);
    expect(back(a)).not.toEqual([]);
    expect([dec(a.files.get(file)), read(a.files, S, 'section.json').general_procedures.map((x: { id: string }) => x.id)]).toEqual(['Stir well.', [GP, G]]);
  });
  it('a change in something that is gone since does not bring back a part of it', () => {
    const a = new Person('a', fixture());
    a.compound(C, (o) => { o.values.nmr.pop(); }); a.save(); trash(C)(a); a.save(); emptyTrash(a); a.save();
    expect(back(a)).not.toEqual([]);
    expect([...a.files.keys()].filter((k) => k.includes(C))).toEqual([]);
  });
  it('and goes when nobody did', () => {
    const base = fixture(), a = new Person('a', base), b = new Person('b', base);
    clone(N)(a); a.save(); b.get(a); y('other')(b); b.save(); a.get(b);
    expect([back(a), live(a.files, N), yieldOf(a.files)]).toEqual([[], false, 'other']);
  });
});

describe('a compound put in two schemes by two people', () => {
  const K1 = 'k-730d7f01', K2 = 'k-95c635ac';
  const into = (k: string) => (p: Person) => {
    p.json(p.path(S, 'section.json'), (o) => { o.compound_order = o.compound_order.filter((x: string) => x !== C); });
    p.json(p.path(k, 'scheme.json'), (o) => { o.children = [...(o.children ?? []), C]; });
  };
  const where = (f: Files) => [K1, K2].filter((k) => (read(f, k, 'scheme.json').children ?? []).includes(C));
  it('stays in the first until someone decides, and their maker sees the other', () => {
    for (const [x, z] of [[K1, K2], [K2, K1]]) {
      const { b, s } = apart(into(x), into(z));
      expect([where(shared(s)), kinds(s), order(shared(s)).includes(C)]).toEqual([[x], ['order'], false]);
      b.get(s); expect(where(b.files)).toEqual([z]);
      y('5')(b); b.save(); s.get(b);
      expect([where(shared(s)), kinds(s)]).toEqual([[x], ['order']]);
      s.decide(s.open[0], 'accept'); expect(where(shared(s))).toEqual([z]);
      s.decide(s.h.state.conflicts[0], 'reject'); expect(where(shared(s))).toEqual([x]);
    }
  });
});

describe('a compound put in a scheme by one and deleted by the other, not knowing', () => {
  it('is only in the scheme when it comes back', () => {
    const K = 'k-730d7f01', base = fixture(), a = new Person('a', base), b = new Person('b', base), s = new Person('s', base);
    trash(C)(a); a.save(); s.get(a);
    b.json(b.path(S, 'section.json'), (o) => { o.compound_order = o.compound_order.filter((x: string) => x !== C); });
    b.json(b.path(K, 'scheme.json'), (o) => { o.children = [...(o.children ?? []), C]; }); b.save();
    y('typed')(b); b.save(); s.get(b);
    expect([live(shared(s)), order(shared(s)).includes(C), read(shared(s), K, 'scheme.json').children.includes(C)]).toEqual([true, false, true]);
  });
});

describe('found by outside reviewers', () => {
  it('a column added while someone fills an empty cell', () => {
    const base = fixture(), p = new Person('p', base);
    table((o) => { o.rows[2][3].text = ''; })(p); p.save();
    const { s } = apart(table((o) => { o.columns.splice(3, 0, 'center'); for (const r of o.rows) r.splice(3, 0, { text: '' }); }), table((o) => { o.rows[2][3].text = 'typed'; }), p.files);
    expect([kinds(s), cell(shared(s), 2, 3), cell(shared(s), 2, 4)]).toEqual([[], '', 'typed']);
  });
  it('an elemental analysis or yield is checked against a structure changed apart', () => {
    for (const data of [y('12'), (p: Person) => p.compound(C, (o) => { o.values.ea = { calcd: 'C, 1' }; })]) {
      const { s } = apart((p) => { p.files.set(p.path(C, 'structure.mol'), enc('other')); }, data);
      expect(kinds(s)).toEqual(['check']);
    }
  });
  it('a file deleted by one and changed by the other stays, as it was changed', () => {
    const base = fixture(); base.set('front/cover_text.txt', enc('Cover')); base.set('front/a.png', new Uint8Array([1, 2, 3]));
    for (const [path, now] of [['front/cover_text.txt', enc('Cover, changed')], ['front/a.png', new Uint8Array([4, 5])]] as const) {
      const { s } = apart((p) => p.files.delete(path), (p) => p.files.set(path, now), base);
      expect(kinds(s)).toEqual(['deleted']);
      expect(shared(s).get(path)).toEqual(now);
      const c = s.open[0];
      s.decide(c, 'accept');
      expect(shared(s).has(path)).toBe(false);
      s.decide(c, 'reject');
      expect(shared(s).get(path)).toEqual(now);
    }
  });
  it('a waiting cell typed as it is there: nothing waits', () => {
    const { a, b, s } = apart(table((o) => { o.rows[1][2].text = 'X'; }), table((o) => { o.rows[1][2].text = 'Y'; }));
    a.get(s); table((o) => { o.rows[1][4].text = 'later'; })(a); a.save(); s.get(a); b.get(s);
    table((o) => { o.rows[1][2].text = 'X'; })(b); b.save(); s.get(b);
    expect([kinds(s), cell(shared(s), 1, 2), cell(shared(s), 1, 4), cell(b.files, 1, 2)]).toEqual([[], 'X', 'later', 'X']);
  });
  it('an ID that begins with another is not the other', () => {
    const add = (id: string, text: string) => (p: Person) => {
      const l = p.files.get('references.json'), o = l ? JSON.parse(dec(l)) : [];
      p.files.set('references.json', enc(JSON.stringify([...o, { id, doi: '10.1000/xyz123' }]))); all(text)(p);
    };
    const { s } = apart(add('r-1', 'One'), add('r-2', 'cites r-2, r-22 and xr-2'));
    const t = JSON.stringify([textIn(shared(s)), s.open.map((c) => c.other)]);
    expect([t.includes('cites r-1, r-22 and xr-2'), t.includes('r-12')]).toEqual([true, false]);
  });
  it('files of the same name deleted from two compounds each go with their own', () => {
    const base = fixture(), at = (p: Person, id: string) => p.path(id, 'compound.json').replace('compound.json', 'spectra/x.pdf');
    const p = new Person('p', base);
    for (const [id, v] of [[C, 'one'], [C2, 'two']]) { p.files.set(at(p, id), enc(v)); p.compound(id, (o) => { o.values.spectra = [{ id: 'x.pdf', file: 'x.pdf' }]; }); }
    p.save();
    const del = (q: Person) => { for (const [id, e] of [[C, '1'], [C2, '2']]) { q.files.set(`trash/${e}/x.pdf`, q.files.get(at(q, id))!); q.files.set(`trash/${e}/entry.json`, enc('{}')); q.files.delete(at(q, id)); q.compound(id, (o) => { o.values.spectra = []; }); } };
    const { s } = apart((q) => { q.files.set(at(q, C2), enc('changed')); }, del, p.files);
    expect(kinds(s)).toEqual(['deleted']);
    expect([shared(s).has(at(s, C)), dec(shared(s).get(at(s, C2)))]).toEqual([false, 'changed']);
  });
  it('accepting that the references were deleted leaves no file', () => {
    const base = fixture(); base.set('references.json', enc('[{"id": "r1", "title": "A"}]'));
    const { s } = apart((p) => p.files.set('references.json', enc('[{"id": "r1", "title": "B"}]')), (p) => p.files.delete('references.json'), base);
    for (const c of s.open) s.decide(c, 'accept');
    expect(shared(s).has('references.json')).toBe(false);
  });
  it('a folder of one’s own named like a section is not one', () => {
    const f = fixture(); f.set(`private/${S}_raw/x.txt`, enc('x'));
    expect(itemsOf(f).items.get(`${S}@at`)!.value).toContain('sections/');
    expect(itemsOf(f).items.get(`:private/${S}_raw/x.txt`)?.value).toBe('x');
  });
  it('an entry’s number is a number', () => {
    const a = new Person('a', fixture()); y('1')(a); a.save();
    expect(readEntry({ ...a.h.state.entries[0], id: 'a.Infinity' })).toBeNull();
  });
});

describe('a compound brought back or moved by the one whose deletion or order waited', () => {
  const scheme = 'k-730d7f01', children = (f: Files) => (read(f, scheme, 'scheme.json').children ?? []) as string[];
  const into = (id: string) => (p: Person) => { p.json(p.path(S, 'section.json'), (o) => { o.compound_order = o.compound_order.filter((x: string) => x !== id); }).json(p.path(scheme, 'scheme.json'), (o) => { o.children = [...(o.children ?? []), id]; }); };
  const forGood = (id: string) => (p: Person) => { trash(id)(p); emptyTrash(p); };
  const back = (p: Person) => {
    for (const [k, b] of [...p.files]) if (k.startsWith('trash/')) { p.files.delete(k); if (!k.endsWith('/entry.json')) p.files.set(`${p.path(S, 'section.json').replace(/section\.json$/, 'compounds/')}${k.split('/').slice(2).join('/')}`, b); }
    p.json(p.path(S, 'section.json'), (o) => { o.compound_order.push(C); });
  };
  /** b deleted it for good; c, not knowing, had it in the Trash, put it back, and in the Trash again; b sees that it is there, and puts it back. */
  const both = (last: (p: Person) => unknown = () => undefined) => {
    const base = fixture(), b = new Person('b', base), c = new Person('c', base), s = new Person('s', base);
    trash(C, 'one')(c); c.save(); forGood(C)(b); b.save();
    back(c); c.save(); last(c); trash(C, 'two')(c); c.save();
    s.get(c, b); b.get(s);
    expect([kinds(s), live(shared(s)), live(b.files)]).toEqual([[], false, false]);
    back(b); b.save();
    expect(live(b.files)).toBe(true);
    return { b, s };
  };
  it('is in the project for everyone, and goes where they put it next', () => {
    const { b, s } = both();
    s.get(b);
    expect(kinds(s)).toEqual([]);
    expect(live(shared(s))).toBe(true);
    into(C)(b); b.save(); s.get(b);
    expect(live(shared(s))).toBe(true);
    expect(children(shared(s))).toContain(C);
    expect(order(shared(s))).not.toContain(C);
  });
  it('with what the other one changed in it before', () => {
    const { b, s } = both(y('77'));
    s.get(b);
    expect(live(shared(s))).toBe(true);
    expect(yieldOf(shared(s))).toBe('77');
    expect(yieldOf(b.files)).toBe('77');
    expect(s.open).toEqual([]);
  });
  it('is not deleted again by a change to what had already been put back', () => {
    const base = fixture(), a = new Person('a', base), b = new Person('b', base), s = new Person('s', base);
    trash(C)(a); a.save(); back(a); a.save(); into(C)(b); b.save();
    s.get(a).get(b); a.get(s);
    expect(kinds(s).filter((k) => k === 'deleted')).toEqual([]);
    expect([live(shared(s)), live(a.files)]).toEqual([true, true]);
    // and deleted once more, it is one deletion
    a.json(a.path(scheme, 'scheme.json'), (o) => { o.children = o.children.filter((x: string) => x !== C); });
    trash(C)(a); a.save(); s.get(a);
    expect(live(shared(s))).toBe(false);
  });
  it('is put back from the Trash whichever entry of it the others had it in', () => {
    const base = fixture(), a = new Person('a', base), b = new Person('b', base), c = new Person('c', base), s = new Person('s', base);
    trash(C, 'one')(a); a.save(); b.get(a);
    trash(C, 'two')(c); c.save(); emptyTrash(c); c.save();
    back(b); b.save();
    s.get(a).get(c).get(b);
    expect(live(shared(s))).toBe(true);
    expect(s.open.filter((x) => x.key.endsWith('@at') && x.kind === 'value')).toEqual([]);
  });
  it('is where they put it in a scheme that has it already', () => {
    const base = fixture(), a = new Person('a', base), c = new Person('c', base), s = new Person('s', base);
    // c puts it in the scheme while a has it in the Trash; a puts it back in the section
    trash(C)(a); a.save(); s.get(a);
    into(C)(c); into(C2)(c); c.save(); s.get(c);
    back(a); a.save(); s.get(a); a.get(s);
    expect(order(a.files)).toContain(C);
    expect(children(shared(s)).slice(-2)).toEqual([C, C2]);
    into(C)(a);
    const mine = children(a.files);
    a.save(); s.get(a);
    expect(mine.slice(-2)).toEqual([C2, C]);
    expect(children(shared(s))).toEqual(mine);
    expect(kinds(s)).toEqual([]);
  });
});

it('taking back one\u2019s own change in something that is in the Trash already doesn\u2019t keep two copies apart', () => {
  for (const what of ['row', 'yield'] as const) {
    const [a, b, s] = ['a', 'b', 's'].map((w) => new Person(w, fixture()));
    if (what === 'row') b.json(b.path(S, 'section.json'), (o) => { o.id_table[3] = '9z'; }); else b.compound(C, (o) => { o.values.yield = { percent: '9.9' }; });
    b.save(); const own = b.h.state.entries[0];
    trash(S)(b); b.save(); trash(S)(a); a.save();
    b.get(a); s.get(a);
    const u = undoing(b.h.state, 'b', own);
    addEntry(b.h.state, b.me, u); b.show();
    expect(() => s.get(b)).not.toThrow();
    sameItems(s.h.state.items, b.h.state.items);
  }
});
it('a change made after something came back from the Trash counts as lost when it goes there again unasked', () => {
  const [a, b] = ['a', 'b'].map((w) => new Person(w, fixture()));
  trash(C)(a); a.save(); b.get(a); const gone = a.h.state.entries[0];
  addEntry(a.h.state, a.me, undoing(a.h.state, 'a', gone)); a.show(); b.get(a);
  y('9.9')(b); b.save(); trash(C, '20260102-again')(a); a.save(); a.get(b);
  // (it is asked about; if merging took it for settled, the change would be in the Trash with nobody having put it there)
  const { state } = a.h;
  expect([state.conflicts.some((c) => c.state === 'open'), lostIn(state)]).toEqual([true, []]);
  Object.defineProperty(state, 'items', { value: new Map(state.items).set(atKey(C), { ...state.items.get(atKey(C))!, value: ':trash/20260102-again/compound' }) });
  expect(lostIn(state).join()).toContain('yield');
});
