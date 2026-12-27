// Parts of things that are made, taken back and deleted by several people: comment threads, the
// ID table, a table's rows, schemes with their compounds (src/si/merge). Each is what a review
// found going wrong, done as the people would and checked on the project's files.

import { describe, expect, it } from 'vitest';
import type { Conflict } from '../src/si/merge/engine';
import { restoring, undoing } from '../src/si/merge/record';
import { addEntry, HistoryError, openHistory, readEntry, stateAt } from '../src/si/merge/history';
import { lostIn } from '../src/si/merge/check';
import type { Files } from '../src/si/merge/items';
import { isValue, regOf } from '../src/si/merge/registers';
import { fixture } from './si-merge-fixture';
import { apart, C, C2, dec, enc, inApp, ownCopy, Person, read, reopen, S, shared, trash } from './si-merge-helpers';

const TEXT = 's-c1aa3466', TABLE = 'tables/t-1ece4eb2.json', OTHER = 's-d79a6040', FLAGS = 'chemweave-flags.json', ON = `c:${C}/yield`;
const base = (): Files => { const f = fixture(); f.set(FLAGS, enc('{\n  "version": 1,\n  "threads": {},\n  "notes": {}\n}\n')); return f; };
const team = (...names: string[]) => names.map((n) => new Person(n, base()));
/** Everyone's saves by way of the shared project. */
const sync = (s: Person, ...all: Person[]) => { for (const p of all) s.get(p); for (const p of all) p.get(s); };
const reply = (t: string) => (p: Person) => p.json(FLAGS, (o) => { (o.threads[ON] ??= { replies: [] }).replies.push({ text: t, by: p.who, at: t }); });
const replies = (f: Files) => ((JSON.parse(dec(f.get(FLAGS))).threads[ON]?.replies ?? []) as { text: string }[]).map((x) => x.text);
const ids = (v: string[], id = TEXT) => (p: Person) => p.json(p.path(id, 'section.json'), (o) => { o.id_table = v; });
const idsIn = (f: Files, id = TEXT) => read(f, id, 'section.json').id_table;

it('a row’s name that moved goes back without the others being lost, whatever someone made of its place', () => {
  const from = new Person('x', fixture()); ids(['ONE', 'TWO'])(from);
  for (const knew of [true, false]) {
    const [a, b, s] = ['a', 'b', 's'].map((n) => new Person(n, from.files));
    ids(['NEW', 'ONE', 'TWO'])(b); b.save(); const e = b.h.state.entries.at(-1)!;
    s.get(b); a.get(s); ids(['OTHER', 'ONE', 'TWO'])(a); a.save();
    if (knew) { s.get(a); b.get(s); }
    const { stuck, ...u } = undoing(b.h.state, 'b', e);
    if (u.changes.length) { addEntry(b.h.state, b.me, u); b.show(); }
    s.get(a, b);
    const said = JSON.stringify([idsIn(shared(s)), s.open]);
    for (const w of ['OTHER', 'ONE', 'TWO']) expect(said).toContain(w);
    expect([stuck.length > 0, s.open.length > 0]).toEqual([knew, !knew]);
  }
});
const table = (f: (o: any) => void) => (p: Person) => p.json(p.path(TEXT, TABLE), inApp(f));
const rows = (f: Files) => read(f, TEXT, TABLE).rows as ({ text: string } | null)[][];
const has = (f: Files, t: string) => JSON.stringify(rows(f)).includes(t);
const undo = (p: Person, n = -1) => { const e = p.h.state.entries.filter((x) => x.who === p.who).at(n)!, u = undoing(p.h.state, p.who, e); addEntry(p.h.state, p.me, u); p.show(); return u; };
const restore = (p: Person, to: number) => { const back = restoring(p.h.state, p.who, stateAt(p.h.state, to), p.blobs); addEntry(p.h.state, p.me, { ...back, restored: p.h.state.entries[to - 1]?.id ?? '' }); p.show(); };
const kinds = (p: Person) => p.open.map((c) => c.kind);
const order = (f: Files) => read(f, S, 'section.json').compound_order as string[];
/** A decision taken on a copy, so that both can be tried. */
const after = (p: Person, c: Conflict, choice: 'accept' | 'reject') => { const q = new Person('q', reopen(p)); q.decide(q.open.find((x) => x.id === c.id)!, choice); return q; };

describe('a thread or an ID table is one thing with parts', () => {
  for (const [name, make, add, got] of [
    ['a thread', reply('first'), reply('second'), (f: Files) => replies(f)],
    ['an ID table', ids(['first'], OTHER), ids(['first', 'second'], OTHER), (f: Files) => idsIn(f, OTHER)],
  ] as const) {
    it(`${name}: going back on starting it keeps what was added since`, () => {
      const [a, b] = team('a', 'b');
      make(a); a.save(); add(a); a.save();
      expect(undo(a, 0).stuck).not.toEqual([]);
      expect(got(a.files)).toEqual(['first', 'second']);
      b.get(a);
      expect(got(b.files)).toEqual(['first', 'second']);
    });
    it(`${name}: going back on it, and restoring, wait when someone added to it unseen`, () => {
      for (const back of [undo, (p: Person) => restore(p, 0)]) for (const first of [0, 1]) {
        const [a, b, s] = team('a', 'b', 's');
        make(a); a.save(); sync(s, a, b);
        add(b); b.save(); back(a);
        const two = [a, b]; s.get(two[first]).get(two[1 - first]);
        expect([got(shared(s)), kinds(s)]).toEqual([['first', 'second'], ['deleted']]);
        const gone = after(s, s.open[0], 'accept');
        expect([(got(shared(gone)) ?? []).length, gone.open.length]).toEqual([0, 0]);
        s.decide(s.open[0], 'reject');
        expect([got(shared(s)), kinds(s)]).toEqual([['first', 'second'], []]);
        sync(s, a, b);
        expect(got(a.files)).toEqual(['first', 'second']);
      }
    });
    it(`${name}: going back on it takes it out when nothing was added`, () => {
      const [a, b, s] = team('a', 'b', 's');
      make(a); a.save(); sync(s, a, b); undo(a); sync(s, a, b);
      expect([(got(b.files) ?? []).length, s.open.length]).toEqual([0, 0]);
    });
  }
  it('an answer to a comment that was resolved meanwhile is to be looked at, once', () => {
    const [a, b, s] = team('a', 'b', 's'), flag = { comment: 'Check', by: 'X', at: '1' };
    a.compound(C, (o) => { o.flags = { yield: flag }; }); reply('first')(a); a.save(); sync(s, a, b);
    a.json(FLAGS, (o) => { o.threads[ON].resolved = { by: 'A', at: '2', flag }; }).compound(C, (o) => { delete o.flags.yield; }).save();
    reply('second')(b); b.save(); sync(s, a, b);
    const t = () => JSON.parse(dec(shared(s).get(FLAGS))).threads[ON];
    expect([kinds(s), t().replies.length, t().resolved.flag, read(shared(s), C).flags?.yield]).toEqual([['check'], 2, flag, undefined]);
    s.decide(s.open[0], 'accept'); sync(s, a, b);
    expect([kinds(s), t().resolved.flag]).toEqual([[], flag]);
    // (one who knew that it was resolved just answered it)
    reply('third')(b); b.save(); sync(s, a, b);
    expect(kinds(s)).toEqual([]);
  });
  it('a reply that was taken back is nothing to look at', () => {
    const [a, b, s] = team('a', 'b', 's');
    reply('first')(a); a.save(); sync(s, a, b);
    a.json(FLAGS, (o) => { o.threads[ON].resolved = { by: 'A', at: '2' }; }).save();
    reply('second')(b); b.save(); undo(b); sync(s, a, b);
    expect(JSON.parse(dec(shared(s).get(FLAGS))).threads[ON]).toEqual({ replies: [{ text: 'first', by: 'a', at: 'first' }], resolved: { by: 'A', at: '2' } });
    expect(s.open).toEqual([]);
  });
  it('two people resolving one thread agree', () => {
    const [a, b, s] = team('a', 'b', 's');
    reply('first')(a); a.save(); sync(s, a, b);
    for (const p of [a, b]) p.json(FLAGS, (o) => { o.threads[ON].resolved = { by: p.who, at: p.who }; }).save();
    sync(s, a, b);
    const resolved = (f: Files) => JSON.parse(dec(f.get(FLAGS))).threads[ON].resolved?.by;
    expect([s.open.length, resolved(shared(s)), resolved(a.files), resolved(b.files)]).toEqual([0, 'a', 'a', 'a']);
    b.json(FLAGS, (o) => { delete o.threads[ON].resolved; }).save(); sync(s, a, b);
    expect([resolved(shared(s)), resolved(a.files)]).toEqual([undefined, undefined]);
  });
  it('the comment of a resolved flag stays when the field was flagged again', () => {
    const [a, b, s] = team('a', 'b', 's'), flag = { comment: 'OLD FLAG', by: 'X', at: '1' };
    a.compound(C, (o) => { o.flags = { yield: flag }; }); reply('first')(a); a.save(); sync(s, a, b);
    a.json(FLAGS, (o) => { o.threads[ON].resolved = { by: 'A', at: '2', flag }; }).compound(C, (o) => { delete o.flags.yield; }).save();
    a.compound(C, (o) => { o.flags.yield = { comment: 'NEW FLAG', by: 'A', at: '3' }; }).save();
    reply('second')(b); b.save(); sync(s, a, b);
    const all = [...shared(s)].filter(([k]) => k.endsWith('.json')).map(([, x]) => dec(x)).join('');
    expect(['OLD FLAG', 'NEW FLAG', 'second'].map((t) => all.includes(t))).toEqual([true, true, true]);
  });
  it('a comment two people resolved, changed by someone who has both, is merged', () => {
    const flag = (comment: string) => ({ comment, by: 'X', at: '1' }), [a, b, c, s] = team('a', 'b', 'c', 's');
    a.compound(C, (o) => { o.flags = { yield: flag('here') }; }); reply('first')(a); a.save(); sync(s, a, b, c);
    for (const p of [a, b]) p.json(FLAGS, (o) => { o.threads[ON].resolved = { by: p.who, at: p.who, flag: flag('here') }; }).compound(C, (o) => { delete o.flags.yield; }).save();
    sync(s, a, b, c);
    c.json(FLAGS, (o) => { o.threads[ON].resolved.flag.comment = 'there'; }).save();
    sync(s, a, b, c);
    for (const p of [s, a, b, c]) expect([kinds(p), JSON.parse(dec(p.files.get(FLAGS))).threads[ON].resolved.flag.comment]).toEqual([[], 'there']);
  });
  it('two different comments of one flag, both resolved, are not one', () => {
    const [a, b, s] = team('a', 'b', 's');
    a.compound(C, (o) => { o.flags = { yield: { comment: 'x', by: 'X', at: '1' } }; }); reply('first')(a); a.save(); sync(s, a, b);
    for (const p of [a, b]) p.json(FLAGS, (o) => { o.threads[ON].resolved = { by: p.who, at: p.who, flag: { comment: `by ${p.who}`, by: 'X', at: '1' } }; }).compound(C, (o) => { delete o.flags.yield; }).save();
    sync(s, a, b);
    expect([kinds(s), s.open[0].other?.includes('by b')]).toEqual([['value'], true]);
  });
});

describe('the ID table goes by row', () => {
  it('two people naming one row wait, and no other row changes', () => {
    const { s } = apart(ids(['2a', '2b']), ids(['2a', '2x']), (() => { const p = new Person('x', base()); ids(['2a'])(p); return p.files; })());
    expect([idsIn(shared(s)), kinds(s), JSON.stringify(s.open).includes('2x')]).toEqual([['2a', '2b'], ['part'], true]);
    s.decide(s.open[0], 'accept');
    expect([idsIn(shared(s)), kinds(s)]).toEqual([['2a', '2x'], []]);
  });
  it('rows further down keep theirs, also past the end and in a long table', () => {
    const long = Array.from({ length: 12 }, (_, i) => `n${i}`), start = (() => { const p = new Person('x', base()); ids(long)(p); return p.files; })();
    const { s } = apart(ids(long.slice(0, 11)), ids([...long, '', 'last']), start);
    expect([idsIn(shared(s)), s.open.length]).toEqual([[...long.slice(0, 11), '', '', 'last'], 0]);
  });
  it('rows emptied apart are both empty', () => {
    const start = (() => { const p = new Person('x', base()); ids(['2a', '2b'])(p); return p.files; })();
    const { s } = apart(ids(['', '2b']), ids(['2a']), start);
    expect([(idsIn(shared(s)) as string[]).join(''), s.open.length]).toEqual(['', 0]);
  });
  it('an entry that says nothing is not missed', () => {
    const { a, b, s } = apart(ids([''], OTHER), reply(''), base());
    sync(s, a, b);
    expect(lostIn(s.h.state)).toEqual([]);
  });
});

describe('rows and columns', () => {
  const blank = (o: any) => o.rows.push(o.rows[0].map(() => ({ text: '' })));
  it('a new row each stays a row each', () => {
    const [a, b, s] = team('a', 'b', 's'), n = rows(a.files).length;
    for (const p of [a, b]) { table(blank)(p); p.save(); }
    table((o) => { o.rows.at(-1)[1].text = 'by a'; })(a); a.save();
    table((o) => { o.rows.at(-1)[2].text = 'by b'; })(b); b.save();
    sync(s, a, b);
    const got = rows(shared(s));
    expect([got.length, got.slice(-2).map((r) => r.map((x) => x!.text).join('')), s.open.length]).toEqual([n + 2, ['by a', 'by b'], 0]);
  });
  it('a new column each stays a column each, and an empty line each a line each', () => {
    const add = (o: any) => { o.columns.push('left'); for (const r of o.rows) r.push({ text: '' }); }, n = rows(base())[0].length;
    const { s } = apart(table(add), table(add), base());
    expect([rows(shared(s))[0].length, s.open.length]).toEqual([n + 2, 0]);
    const line = (p: Person) => p.text(p.path(TEXT, 'content.txt'), (t) => `${t}\n`), l = (f: Files) => dec([...f].find(([k]) => k.includes(`/${TEXT}_`) && k.endsWith('/content.txt'))![1]).split('\n').length;
    expect(l(shared(apart(line, line, base()).s))).toBe(l(base()) + 2);
  });
  it('how an empty cell is set waits when its row or column is deleted', () => {
    const start = (() => { const p = new Person('x', base()); table((o) => { o.rows[1][2] = { text: '' }; })(p); return p.files; })();
    for (const cut of [(o: any) => { o.rows.splice(1, 1); }, (o: any) => { o.columns.splice(2, 1); for (const r of o.rows) r.splice(2, 1); }]) {
      const { s } = apart(table(cut), table((o) => { o.rows[1][2].align = 'right'; }), start);
      expect(s.open.length).toBe(1);
      expect(after(s, s.open[0], 'accept').open).toEqual([]);
    }
  });
  const cutRow = table((o) => { o.rows.splice(3, 1); }), cutCol = table((o) => { o.columns.splice(2, 1); for (const r of o.rows) r.splice(2, 1); }), type = table((o) => { o.rows[3][2].text = 'TYPED'; });
  for (const [name, cut] of [['row', cutRow], ['column', cutCol]] as const) {
    it(`a ${name}: a decision taken back waits again`, () => {
      for (const flip of [false, true]) for (const choice of ['accept', 'reject'] as const) {
        const { s } = flip ? apart(type, cut, base()) : apart(cut, type, base()), id = s.open[0].id;
        s.decide(s.open[0], choice); undo(s);
        expect([s.open.map((c) => c.id), lostIn(s.h.state)]).toEqual([[id], []]);
        const q = after(s, s.open[0], 'accept'), z = after(s, s.open[0], 'reject');
        expect([has(shared(q), 'TYPED'), has(shared(z), 'TYPED')].sort()).toEqual([false, true]);
      }
    });
    it(`a ${name}: a restore taken back leaves what waited`, () => {
      const { s } = apart(cut, type, base());
      restore(s, 0); undo(s);
      expect([s.open.length, JSON.stringify(s.open).includes('TYPED'), lostIn(s.h.state)]).toEqual([1, true, []]);
    });
    it(`a ${name}: two opposite decisions wait as one, and either can be had`, () => {
      for (const flip of [false, true]) for (const from of [false, true]) {
        const { a, b, s } = from ? apart(type, cut, base()) : apart(cut, type, base());
        sync(s, a, b);
        a.decide(a.open[0], 'accept'); b.decide(b.open[0], 'reject');
        if (flip) s.get(b).get(a); else s.get(a).get(b);
        expect([s.open.length, lostIn(s.h.state)]).toEqual([1, []]);
        const l = (['accept', 'reject'] as const).map((x) => after(s, s.open[0], x));
        expect(l.map((q) => q.open.length)).toEqual([0, 0]);
        expect(l.map((q) => has(shared(q), 'TYPED')).sort()).toEqual([false, true]);
      }
    });
  }
});

describe('the same deletion twice is one', () => {
  const y = (p: Person) => p.compound(C, (o) => { o.values.yield.percent = '99'; });
  it('two people agreeing apart to delete a compound, or a table', () => {
    const cut = (p: Person) => { const k = p.path(TEXT, TABLE); p.files.set(`trash/20260101-t/t-1ece4eb2.json`, p.files.get(k)!); p.files.set('trash/20260101-t/entry.json', enc('{}')); p.files.delete(k); p.text(p.path(TEXT, 'content.txt'), (t) => t.split('\n').filter((l) => !l.includes('t-1ece4eb2')).join('\n')); };
    for (const [one, two, is] of [[trash(C), y, (f: Files) => [...f.keys()].some((k) => k.startsWith('sections/') && k.includes(`/${C}_`))], [cut, table((o) => { o.rows[1][1].text = 'TYPED'; }), (f: Files) => [...f.keys()].some((k) => k.startsWith('sections/') && k.endsWith(TABLE))]] as const) {
      const { a, b, s } = apart(one, two, base());
      sync(s, a, b);
      a.decide(a.open[0], 'accept'); b.decide(b.open[0], 'accept');
      s.get(a).get(b);
      expect([s.open.length, is(shared(s))]).toEqual([0, false]);
    }
  });
  it('two people deleting it with one name in the Trash', () => {
    const { s } = apart(trash(C), trash(C), base());
    expect([s.open.length, order(shared(s)).includes(C)]).toEqual([0, false]);
  });
});

describe('what was in a list that is gone', () => {
  const K = 'k-95c635ac', KID = 'c-6c300e43';
  /** A scheme page deleted the way the app does it: with the compounds in it, in one entry of the Trash. */
  const cut = (p: Person, scheme = K, kids: string[] = [KID]) => {
    for (const id of [scheme, ...kids]) {
      const k = [...p.files.keys()].find((q) => q.startsWith('sections/') && q.includes(`/${id}_`))!, dir = k.slice(0, k.indexOf('/', k.indexOf(`/${id}_`) + 1));
      for (const [q, b] of [...p.files]) if (q.startsWith(`${dir}/`)) { p.files.delete(q); p.files.set(`trash/20260101-k/${dir.split('/').at(-1)}${q.slice(dir.length)}`, b); }
    }
    p.files.set('trash/20260101-k/entry.json', enc('{\n  "kind": "scheme"\n}\n'));
    for (const k of [...p.files.keys()]) if (/^sections\/[^/]+\/section\.json$/.test(k)) p.json(k, (o) => { if (o.compound_order) o.compound_order = o.compound_order.filter((x: string) => x !== scheme); });
  };
  it('a deleted scheme page keeps its compounds in the Trash, and opening changes nothing', () => {
    const [a] = team('a');
    cut(a); a.save();
    expect(a.h.state.entries.at(-1)!.exact).toBeUndefined();
    expect([openHistory(ownCopy(a), 'a').outside, openHistory(reopen(a)).outside]).toEqual([null, null]);
  });
  it('a compound put in a scheme that someone deleted has a place that lasts', () => {
    const SCHEME = 'k-730d7f01', [a, b, s] = team('a', 'b', 's');
    const add = (id: string) => (p: Person) => { const from = p.path(C, 'compound.json'); p.files.set(from.replace(/c-e2e36085_[^/]+/, `${id}_new`), enc(dec(p.files.get(from)).replace(C, id))); p.json(p.path(S, 'section.json'), (o) => { o.compound_order.push(id); }); };
    const kids = read(a.files, SCHEME, 'scheme.json').children as string[];
    a.json(a.path(S, 'section.json'), (o) => { o.compound_order = o.compound_order.filter((x: string) => x !== C2); }).json(a.path(SCHEME, 'scheme.json'), (o) => { o.children = [...(o.children ?? []), C2]; }).save();
    cut(b, SCHEME, kids); b.save(); sync(s, a, b);
    for (const c of [...s.open]) if (c.kind === 'deleted') s.decide(c, 'accept');
    sync(s, a, b);
    expect(order(a.files)).toContain(C2);
    add('c-00000001')(b); b.save(); sync(s, a, b);
    expect(order(a.files).slice(-2)).toEqual([C2, 'c-00000001']);
    a.json(a.path(S, 'section.json'), (o) => { o.compound_order.splice(0, 2, o.compound_order[1], o.compound_order[0]); }).save();
    add('c-00000002')(b); b.save(); sync(s, a, b);
    expect(order(shared(s)).slice(-3)).toEqual([C2, 'c-00000001', 'c-00000002']);
    for (const p of [a, b]) expect(p.h.state.entries.every((e) => !e.exact)).toBe(true);
  });
  it('a section moved into one that someone deleted can be deleted later', () => {
    const [a, b, s] = team('a', 'b', 's');
    a.json('project.json', (o) => { const l = o.section_tree, i = l.findIndex((x: any) => x.id === OTHER), [x] = l.splice(i, 1); (l.find((z: any) => z.id === TEXT).children ??= []).push(x); }).save();
    trash(TEXT)(b); b.save(); sync(s, a, b);
    for (const c of [...s.open]) if (c.kind === 'deleted') s.decide(c, 'accept');
    sync(s, a, b);
    b.json('project.json', (o) => { o.title = 'x'; o.section_tree.reverse(); }).save();
    if ([...b.files.keys()].some((k) => k.startsWith('sections/') && k.includes(OTHER))) { trash(OTHER)(b); b.save(); }
    sync(s, a, b);
    expect(b.h.state.entries.every((e) => !e.exact)).toBe(true);
  });
  it('a tree written with empty lists is not missed when its sections are deleted', () => {
    const [a, b] = team('a', 'b');
    a.json('project.json', (o) => { for (const x of o.section_tree) x.children = []; }).save();
    trash(OTHER)(a); a.save();
    b.get(a);
    expect(lostIn(b.h.state)).toEqual([]);
  });
});

describe('the rest', () => {
  it('two first procedures of one compound are not put in one', () => {
    const proc = (t: string) => (p: Person) => { p.files.set(p.path(C2, 'compound.json').replace('compound.json', 'procedure.txt'), enc(t)); };
    const f = base(); for (const k of [...f.keys()]) if (k.includes(`/${C2}_`) && k.endsWith('/procedure.txt')) f.delete(k);
    const { s } = apart(proc('NaBH4 was added at 0 °C.'), proc('NaBH4 was added at rt.'), f), text = () => dec([...shared(s)].find(([k]) => k.includes(`/${C2}_`) && k.endsWith('/procedure.txt'))![1]);
    expect([text(), kinds(s)]).toEqual(['NaBH4 was added at 0 °C.', ['part']]);
    s.decide(s.open[0], 'accept');
    expect([text(), kinds(s)]).toEqual(['NaBH4 was added at rt.', []]);
    expect(apart(proc('The same.'), proc('The same.'), f).s.open).toEqual([]);
  });
  it('a structure that was checked can be unchecked', () => {
    const { s } = apart((p) => p.files.set(p.path(C, 'structure.mol'), enc('new')), (p) => p.compound(C, (o) => { o.values.hrms = { found: '181.0495' }; }), base());
    const c = s.open.find((x) => x.kind === 'check')!;
    s.decide(c, 'accept');
    expect(kinds(s)).toEqual([]);
    s.decide(s.h.state.conflicts.find((x) => x.id === c.id)!, 'reject');
    expect(s.open.map((x) => [x.id, x.decisions.length])).toEqual([[c.id, 2]]);
    s.decide(s.open[0], 'accept');
    expect(kinds(s)).toEqual([]);
  });
  it('references that go by a word are not joined, so that the word stays in the texts', () => {
    const add = (id: string) => (p: Person) => p.files.set('references.json', enc(JSON.stringify([{ id, title: 'T', doi: '10.1000/one' }], null, 2) + '\n'));
    const f = base(); f.delete('references.json');
    f.set([...f.keys()].find((k) => k.includes(`/${TEXT}_`) && k.endsWith('/content.txt'))!, enc('The water was removed.'));
    const { s } = apart(add('r-000001'), add('water'), f);
    expect(dec([...shared(s)].find(([k]) => k.includes(`/${TEXT}_`) && k.endsWith('/content.txt'))![1])).toBe('The water was removed.');
  });
  it('going back on a large import is quick', () => {
    const [a] = team('a'), from = a.path(C, 'compound.json'), add: string[] = [];
    for (let i = 0; i < 200; i++) { const id = `c-1000${String(i).padStart(4, '0')}`; add.push(id); a.files.set(from.replace(/c-e2e36085_[^/]+/, `${id}_new`), enc(dec(a.files.get(from)).replace(C, id))); }
    a.json(a.path(S, 'section.json'), (o) => { o.compound_order.push(...add); }).save();
    const e = a.h.state.entries.at(-1)!; let n = 0; const regs = a.h.state.regs.bind(a.h.state);
    a.h.state.regs = () => { n++; return regs(); };
    const u = undoing(a.h.state, 'a', e);
    expect([u.stuck, u.deletions.length, n < 5]).toEqual([[], 200, true]);
  });
});

describe('a history made to harm', () => {
  const opened = (change: (e: any) => void): (() => unknown) => { const [a] = team('a'); a.compound(C, (o) => { o.values.yield.percent = '1'; }).save(); const e = structuredClone(a.h.state.entries[0]); change(e); const f = ownCopy(a), k = 'chemweave-history.json', o = JSON.parse(dec(f.get(k))); o.entries = [e]; f.set(k, enc(JSON.stringify(o))); return () => openHistory(f, 'a'); };
  it('a count nobody can have', () => {
    for (const n of [Number.MAX_SAFE_INTEGER, 2, 0]) expect(opened((e) => { e.n = n; }), String(n)).toThrow(HistoryError);
    expect(opened(() => undefined)).not.toThrow();
  });
  it('two folders in each other do not hang a restore', () => {
    const [a] = team('a'), at = (id: string, up: string) => [{ key: `${id}@in`, after: `${up}:sub|-`, over: [] }, { key: `${id}@name`, after: id, over: [] }, { key: `${id}:x.txt@file`, after: 'text', over: [] }];
    addEntry(a.h.state, { who: 'h', by: '', at: '' }, { changes: [...at('c-000000aa', 'c-000000bb'), ...at('c-000000bb', 'c-000000aa')] });
    expect(restoring(a.h.state, 'a', stateAt(a.h.state, 0), a.blobs).missing).toEqual([]);
  });
  it('files and kinds that a register cannot be', () => {
    const is = (key: string, v: string) => { const r = regOf(key); return !!r && isValue(r, v); }, blob = (n: string) => JSON.stringify([[n, 'a'.repeat(64), 3]]);
    expect(is(`${C}:structure.*@file`, blob('structure.mol'))).toBe(true);
    expect(is(`${C}:structure.*@file`, blob('compound.json'))).toBe(false);
    expect(is(`${C}:spectra/a.pdf@file`, blob('a.pdf'))).toBe(true);
    expect(is(`${C}:spectra/a.pdf@file`, blob('b.pdf'))).toBe(false);
    expect([is(`${S}:section.json#/compound_order`, '@order'), is(`${C}:compound.json#/values/yield`, '@order')]).toEqual([true, false]);
    for (const k of [':Chemweave-History.json@file', ':chemweave-HISTORY/files/x@file', ':Build/x@file', ':C:/x@file']) expect(regOf(k), k).toBeNull();
  });
  it('a decision about a deletion that names nothing', () => {
    const { s } = apart(trash(C), (p) => p.compound(C, (o) => { o.values.yield.percent = '9'; }), base());
    s.decide(s.open[0], 'accept');
    const e = JSON.parse(JSON.stringify(s.h.state.entries.at(-1)));
    expect(readEntry(e)).not.toBeNull();
    e.decisions[0].was.accept = [];
    expect(readEntry(e)).toBeNull();
  });
});

// What the simulation (si-merge-random) found, made small.
describe('rare orders of doing and going back', () => {
  const flag = (t: string) => ({ comment: t, by: 'X', at: '1' });
  const flagged = (p: Person, t: string) => p.compound(C, (o) => { (o.flags ??= {}).yield = flag(t); });
  const resolve = (p: Person) => { const f = read(p.files, C).flags.yield; p.json(FLAGS, (o) => { (o.threads[ON] ??= { replies: [] }).resolved = { by: p.who, at: p.who, flag: f }; }).compound(C, (o) => { delete o.flags.yield; }).save(); };
  const noThread = (p: Person) => p.json(FLAGS, (o) => { delete o.threads[ON]; }).save();
  /** Whether a text is in the project, or waits. */
  const holds = (p: Person, t: string) => [...shared(p)].some(([k, x]) => !k.startsWith('trash/') && dec(x).includes(t)) || JSON.stringify(p.open).includes(t);
  const yieldIs = (v: string, id = C) => (p: Person) => p.compound(id, (o) => { o.values.yield = { percent: v }; });
  const yieldIn = (f: Files, id = C) => read(f, id).values.yield?.percent;
  const inTrash = (p: Person, id: string) => [...p.files.keys()].some((k) => k.startsWith('trash/') && k.includes(`/${id}_`));
  const isLive = (p: Person, id: string) => [...p.files.keys()].some((k) => k.startsWith('sections/') && k.includes(`/${id}_`));
  /** A compound into another section. */
  const move = (id: string, to: string) => (p: Person) => {
    const from = p.path(id, 'compound.json').replace(/\/compound\.json$/, ''), sec = p.path(to, 'section.json');
    for (const [k, b] of [...p.files]) if (k.startsWith(`${from}/`)) { p.files.delete(k); p.files.set(`${sec.replace(/section\.json$/, 'compounds/')}${from.split('/')[3]}${k.slice(from.length)}`, b); }
    p.json(`${from.split('/').slice(0, 2).join('/')}/section.json`, (o) => { o.compound_order = o.compound_order.filter((x: string) => x !== id); });
    p.json(sec, (o) => { o.compound_order = [...(o.compound_order ?? []), id]; });
  };
  const sectionToTrash = (id: string, entry: string) => (p: Person) => {
    const from = p.path(id, 'section.json').replace(/\/section\.json$/, '');
    for (const [k, b] of [...p.files]) if (k.startsWith(`${from}/`)) { p.files.delete(k); p.files.set(`trash/${entry}/${from.split('/')[1]}${k.slice(from.length)}`, b); }
    p.files.set(`trash/${entry}/entry.json`, enc('{}'));
    p.json('project.json', (o) => { o.section_tree = o.section_tree.filter((x: { id: string }) => x.id !== id); });
  };

  it('a thread deleted and begun again keeps the answer its author had not seen', () => {
    const [a, b, s] = team('a', 'b', 's');
    flagged(a, 'OPEN'); reply('first')(a); a.save(); sync(s, a, b);
    reply('unseen')(b); b.save(); s.get(b);
    noThread(a); s.get(a); a.get(s);
    reply('anew')(a); a.save(); sync(s, a, b);
    expect([holds(s, 'unseen'), holds(s, 'anew'), lostIn(s.h.state)]).toEqual([true, true, []]);
  });
  it('a question about a deleted comment says what the comment and its answers say now', () => {
    for (const by of ['a', 'b', 's']) for (const turn of [0, 1]) {
      const [a, b, s] = team('a', 'b', 's');
      flagged(a, 'ONE'); reply('first')(a); a.save(); sync(s, a, b);
      a.json(FLAGS, (o) => { delete o.threads[ON]; }).compound(C, (o) => { delete o.flags.yield; }).save(); reply('offline')(b); b.save();
      sync(s, ...(turn ? [b, a] : [a, b]));
      b.compound(C, (o) => { o.flags.yield.comment = 'EDITED'; }).save(); sync(s, a, b);
      const p = [a, b, s].find((x) => x.who === by)!, c = p.open.find((x) => x.kind === 'deleted')!;
      for (const x of ['EDITED', 'first', 'offline']) expect(c.base, `${by} ${turn}`).toContain(x);
      // taken without having the edit: that waits
      const [d] = [b.open.find((x) => x.kind === 'deleted')!]; p.decide(c, 'accept'); b.compound(C, (o) => { if (o.flags?.yield) o.flags.yield.comment = 'LATER'; }).save(); sync(s, a, b);
      expect(d.id).toBe(c.id);
      if (by !== 'b') for (const x of [s, a, b]) expect([holds(x, 'LATER'), lostIn(x.h.state)]).toEqual([true, []]);
    }
  });
  it('nor the one that a colleague who had the deletion made there', () => {
    for (const choice of ['accept', 'reject'] as const) for (const turn of [0, 1]) {
      const [a, b, c, s] = team('a', 'b', 'c', 's');
      flagged(a, 'ONE'); reply('first')(a); a.save(); sync(s, a, b, c);
      reply('unseen')(a); a.save();
      b.json(FLAGS, (o) => { delete o.threads[ON]; }).compound(C, (o) => { delete o.flags.yield; }).save(); c.get(b); flagged(c, 'ANEW').save();
      sync(s, ...(turn ? [a, b, c] : [c, b, a]));
      a.decide(a.open.find((x) => x.kind === 'deleted')!, choice); sync(s, a, b, c);
      for (const p of [s, a, b, c]) expect([holds(p, 'ANEW'), lostIn(p.h.state)]).toEqual([true, []]);
    }
  });
  it('a deletion of a comment that is accepted does not take the one that the same person made there since', () => {
    for (const choice of ['accept', 'reject'] as const) {
      const [a, b, s] = team('a', 'b', 's');
      flagged(a, 'ONE'); reply('first')(a); a.save(); sync(s, a, b);
      reply('unseen')(a); a.save();
      b.json(FLAGS, (o) => { delete o.threads[ON]; }).compound(C, (o) => { delete o.flags.yield; }).save(); flagged(b, 'ANEW').save(); sync(s, a, b);
      const c = a.open.find((x) => x.kind === 'deleted')!;
      a.decide(c, choice); sync(s, a, b);
      expect([holds(s, 'ANEW'), holds(a, 'ANEW'), lostIn(s.h.state)]).toEqual([true, true, []]);
    }
  });
  it('both comments stay when one goes back on resolving and the other flagged it again', () => {
    for (const first of [0, 1]) {
      const [a, b, s] = team('a', 'b', 's');
      flagged(a, 'ONE'); a.save(); sync(s, a, b);
      resolve(a); sync(s, a, b);
      flagged(b, 'TWO').save(); undo(a);
      const two = [a, b]; s.get(two[first]).get(two[1 - first]); a.get(s); b.get(s);
      expect([holds(s, 'ONE'), holds(s, 'TWO'), lostIn(s.h.state)]).toEqual([true, true, []]);
    }
  });
  it('a comment resolved, then flagged again, does not lose the first one when that is taken back', () => {
    const [a, b, s] = team('a', 'b', 's');
    flagged(a, 'ONE'); a.save(); sync(s, a, b);
    resolve(b); flagged(a, 'TWO').save(); sync(s, a, b);
    undo(a); sync(s, a, b);
    expect([holds(s, 'ONE'), lostIn(s.h.state)]).toEqual([true, []]);
  });
  it('what someone did in a compound while its deletion waited keeps it from being deleted', () => {
    const [a, b, s] = team('a', 'b', 's');
    yieldIs('50')(a); trash(C)(b); a.save(); b.save(); s.get(a).get(b); a.get(s);
    expect([isLive(a, C), kinds(s)]).toEqual([true, ['deleted']]);
    a.compound(C, (o) => { o.values.hrms = { found: 'TYPED LATER' }; }).save();
    undo(a, 0); sync(s, a, b);
    expect([isLive(a, C), holds(s, 'TYPED LATER'), kinds(s), lostIn(s.h.state)]).toEqual([true, true, ['deleted'], []]);
  });
  it('going back on a move does not put the compound in a section that is in the Trash', () => {
    const [a, b, s] = team('a', 'b', 's');
    move(C2, OTHER)(b); b.save(); sync(s, a, b);
    sectionToTrash(S, 't1')(a); a.save(); sync(s, a, b);
    const { stuck } = undo(b); sync(s, a, b);
    expect([stuck.includes(`${C2}@in`), isLive(a, C2), inTrash(a, C2)]).toEqual([true, true, false]);
  });
  it('a compound moved out of a section and back is where they had it, for who deleted the section', () => {
    const [a, b, s] = team('a', 'b', 's');
    move(C, OTHER)(b); b.save(); undo(b);
    move(C, OTHER)(b); b.save(); move(C, S)(b); b.save();
    sectionToTrash(S, 't1')(a); a.save(); sync(s, a, b);
    expect([kinds(s), isLive(a, C), isLive(b, C)]).toEqual([['deleted'], false, true]);
  });
  it('a table and the line that shows it go and stay together, however often that is taken back', () => {
    const [a] = team('a'), line = `!table{${TABLE.slice(7, -5)}}`, content = a.path(TEXT, 'content.txt');
    const both = () => [[...a.files.keys()].some((k) => k.startsWith('sections/') && k.endsWith(TABLE)), dec(a.files.get(content)).includes(line)];
    if (!both()[1]) a.text(content, (t) => `${t}\n${line}`).save();
    const file = a.path(TEXT, TABLE);
    a.files.set(`trash/t1/${TABLE.slice(7)}`, a.files.get(file)!); a.files.set('trash/t1/entry.json', enc('{}')); a.files.delete(file);
    a.text(content, (t) => t.split('\n').filter((l) => !l.startsWith(line)).join('\n')).save();
    expect(both()).toEqual([false, false]);
    undo(a); expect(both()).toEqual([true, true]);
    table((o) => { o.rows.push(o.rows[0].map(() => ({ text: 'NEW ROW' }))); })(a); a.save();
    undo(a, -2); expect([both(), has(a.files, 'NEW ROW')]).toEqual([[true, true], true]);
  });
  it('a comment is not taken from its field again for a thread that was deleted since', () => {
    const [a] = team('a');
    flagged(a, 'ONE'); reply('first')(a); a.save(); resolve(a); undo(a);
    const opened = a.h.state.entries.length; noThread(a);
    expect(read(a.files, C).flags.yield.comment).toBe('ONE');
    expect(undo(a, opened - 1 - a.h.state.entries.length).stuck).not.toEqual([]);
    expect(read(a.files, C).flags.yield.comment).toBe('ONE');
  });
  it('an answer that waits still waits when the thread is deleted again, until someone decides', () => {
    const [a, b, s] = team('a', 'b', 's');
    reply('first')(a); a.save(); sync(s, a, b);
    reply('second')(b); b.save(); noThread(a); s.get(b).get(a); a.get(s);
    expect(kinds(s)).toHaveLength(1);
    reply('anew')(a); a.save(); noThread(a); sync(s, a, b);
    expect([holds(s, 'second'), kinds(s).includes('deleted')]).toEqual([true, true]);
    s.decide(s.open.find((c) => c.kind === 'deleted')!, 'accept');
    expect([s.open, replies(shared(s)), lostIn(s.h.state)]).toEqual([[], [], []]);
  });
  it('restoring a version without the comments, that a colleague answered since', () => {
    const [a, b, s] = team('a', 'b', 's');
    flagged(a, 'OPEN'); reply('first')(a); a.save(); sync(s, a, b);
    noThread(a); s.get(a); const at = s.h.state.entries.length;
    reply('second')(b); b.save(); sync(s, a, b);
    restore(a, at); sync(s, a, b);
    expect([replies(shared(s)), lostIn(s.h.state)]).toEqual([[], []]);
  });
  it('a compound put back by a decision is not in the deletion that still waits', () => {
    const [a, b, s] = team('a', 'b', 's');
    for (const id of [C, C2]) yieldIs('50', id)(b);
    b.save();
    const from = (id: string) => a.path(id, 'compound.json').replace(/\/compound\.json$/, '');
    for (const id of [C, C2]) for (const [k, x] of [...a.files]) { const f = a.files.has(k) && k.includes(`/${id}_`) && k.startsWith('sections/') ? k : null; if (f) { a.files.delete(k); a.files.set(`trash/t1/${k.split('/').slice(3).join('/')}`, x); } }
    a.files.set('trash/t1/entry.json', enc('{}'));
    a.json(a.path(S, 'section.json'), (o) => { o.compound_order = o.compound_order.filter((x: string) => x !== C && x !== C2); }).save();
    sync(s, a, b);
    expect(s.open.flatMap((c) => c.ids ?? []).sort()).toEqual([C2, C].sort());
    // (put back by hand, one of them)
    const home = b.path(C2, 'compound.json').replace(/\/compound\.json$/, '');
    for (const [k, x] of [...a.files]) if (k.startsWith('trash/') && k.includes(`/${C2}_`)) { a.files.delete(k); a.files.set(`${home}/${k.split('/').slice(3).join('/')}`, x); }
    a.json(a.path(S, 'section.json'), (o) => { o.compound_order = [...o.compound_order, C2]; }).save();
    sync(s, a, b);
    expect(s.open.filter((c) => c.kind === 'deleted').map((c) => c.ids)).toEqual([[C]]);
    const gone = after(s, s.open.find((c) => c.kind === 'deleted')!, 'accept');
    expect([yieldIn(shared(gone), C2), [...shared(gone).keys()].some((k) => k.startsWith('sections/') && k.includes(`/${C}_`))]).toEqual(['50', false]);
    expect(from(C2)).toBe(home);
  });
});
