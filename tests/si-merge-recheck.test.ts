// What a second look at putting several people's changes together found: each as the people
// would do it, checked on the project's files (src/si/merge).

import { describe, expect, it } from 'vitest';
import { viewOf, type Conflict } from '../src/si/merge/engine';
import { undoing } from '../src/si/merge/record';
import { addEntry, historyFiles, openHistory } from '../src/si/merge/history';
import { filesOf, type Files } from '../src/si/merge/items';
import { fixture } from './si-merge-fixture';
import { tableIds } from '../src/si/tables';
import { apart, C, C2, dec, emptyTrash, enc, ownCopy, Person, read, reopen, S, shared, trash } from './si-merge-helpers';

const TEXT = 's-c1aa3466', TABLE = 'tables/t-1ece4eb2.json', SPECTRA = 's-d79a6040';
const y = (v: string, id = C) => (p: Person) => p.compound(id, (o) => { o.values.yield.percent = v; });
const yieldOf = (f: Files, id = C) => read(f, id).values.yield.percent;
const live = (f: Files, id = C) => [...f.keys()].some((k) => k.startsWith('sections/') && k.includes(`/${id}_`));
const textIn = (f: Files) => dec([...f].find(([k]) => k.includes(`/${TEXT}_`) && k.endsWith('/content.txt'))![1]);
const written = (t: string): Files => { const f = fixture(); f.set([...f.keys()].find((k) => k.endsWith('content.txt'))!, enc(t)); return f; };
const type = (...pairs: [from: string, to: string][]) => (p: Person) => p.text(p.path(TEXT, 'content.txt'), (t) => pairs.reduce((x, [from, to]) => x.replace(from, to), t));
// (as Chemweave changes one: what its rows and columns are called is kept)
const table = (f: (o: any) => void) => (p: Person) => p.json(p.path(TEXT, TABLE), (o) => { tableIds(o); f(o); });
const cell = (f: Files, r: number, c: number) => read(f, TEXT, TABLE).rows[r][c]?.text;
const order = (f: Files) => read(f, S, 'section.json').compound_order as string[];
const move = (id: string, to: number) => (p: Person) => p.json(p.path(S, 'section.json'), (o) => { o.compound_order.splice(o.compound_order.indexOf(id), 1); o.compound_order.splice(to, 0, id); });
const mol = (n: string, id = C) => (p: Person) => p.files.set(p.path(id, 'structure.mol'), enc(n));
const molOf = (f: Files, id = C) => dec([...f].find(([k]) => k.includes(`/${id}_`) && k.endsWith('/structure.mol'))?.[1]);
const refs = (f: Files) => JSON.parse(dec(f.get('references.json')) || '[]') as any[];
const kinds = (p: Person) => p.open.map((c) => c.kind);
/** Everything that waits for a decision, as text. */
const p2 = (p: Person, f: (l: string[]) => void) => { p.text(p.path(TEXT, 'content.txt'), (t) => { const l = t.split('\n'); f(l); return l.join('\n'); }).save(); };
const waiting = (p: Person) => JSON.stringify(p.open);
const team = (...names: string[]) => (base: Files) => names.map((n) => new Person(n, base));
/** Going back on one's last save. */
const undo = (p: Person, n = -1) => { const e = p.h.state.entries.filter((x) => x.who === p.who).at(n)!; addEntry(p.h.state, p.me, undoing(p.h.state, p.who, e)); p.show(); };
const has = (p: Person, c: Conflict) => p.h.state.conflicts.find((x) => x.id === c.id)!;

describe('nothing is taken away that someone else did', () => {
  it('a reference added while the last one there was removed', () => {
    const base = fixture(); base.set('references.json', enc('[\n  {\n    "id": "r-1",\n    "title": "One"\n  }\n]\n'));
    const remove = (p: Person) => p.files.set('references.json', enc('[]\n')), add = (p: Person) => p.json('references.json', (o) => { o.push({ id: 'r-2', title: 'Two' }); });
    for (const [first, second] of [[remove, add], [add, remove]]) {
      const { a, b, s } = apart(first, second, base);
      a.get(s); b.get(s);
      for (const p of [a, b, s]) expect(refs(p.files).map((r) => r.id)).toContain('r-2');
      for (const c of s.open) s.decide(c, 'accept');
      expect(refs(shared(s)).map((r) => r.id)).toEqual(['r-2']);
    }
  });
  it('another cell of a row whose waiting version is typed on, when that is accepted', () => {
    const { a, b, s } = apart(table((o) => { o.rows[1][2].text = 'X'; }), table((o) => { o.rows[1][2].text = 'Y'; }));
    b.get(s); table((o) => { o.rows[1][2].text = 'Y2'; o.rows[1][4].text = 'mine'; })(b); b.save(); s.get(b); a.get(s);
    table((o) => { o.rows[1][4].text = 'since'; })(a); a.save(); s.get(a);
    expect(s.open).toHaveLength(1);
    s.decide(s.open[0], 'accept');
    expect([cell(shared(s), 1, 2), cell(shared(s), 1, 4)]).toEqual(['Y2', 'since']);
  });
  it('two paragraphs beside each other, deleted by one and edited by the other', () => {
    const base = written('Alpha\nBravo\nCharlie\nDelta');
    const del = type(['Bravo\nCharlie\n', '']), edit = type(['Bravo', 'Bravo two'], ['Charlie', 'Charlie two']);
    for (const [first, second] of [[del, edit], [edit, del]]) {
      const { s } = apart(first, second, base);
      for (const t of ['Bravo two', 'Charlie two']) expect(textIn(shared(s)) + waiting(s)).toContain(t);
      expect(s.open.length).toBeGreaterThan(0);
    }
  });
  it('a compound someone went on typing in, when the rejected deletion of it is accepted after all', () => {
    const { b, s } = apart(trash(C), y('80'));
    const [c, d] = team('c', 'd')(fixture());
    c.get(s); const open = c.open[0]; c.decide(open, 'reject'); s.get(c); d.get(s); b.get(s);
    y('81')(b); b.save();
    d.decide(has(d, open), 'accept');
    for (const order of [[b, d], [d, b]]) {
      const [t] = team('t')(fixture()); t.get(s).get(order[0]).get(order[1]);
      expect(live(shared(t))).toBe(true);
      expect(yieldOf(shared(t))).toBe('81');
      expect(kinds(t)).toEqual(['deleted']);
    }
  });
  it('a compound whose deletion was undone, when an older edit of someone else arrives', () => {
    const base = fixture(), [a, b, s] = team('a', 'b', 's')(base);
    trash(C)(a); a.save(); undo(a); y('80')(b); b.save();
    s.get(a, b); a.get(s);
    expect(kinds(s)).toEqual([]);
    for (const f of [a.files, shared(s)]) { expect(live(f)).toBe(true); expect(yieldOf(f)).toBe('80'); }
  });
  it('a reference two people added, when one of them takes theirs back', () => {
    const add = (id: string) => (p: Person) => p.json('references.json', (o) => { o.push({ id, type: 'article', title: 'T', doi: '10.1000/x' }); });
    for (const [x, z] of [['r-aaaaaaaa', 'r-bbbbbbbb'], ['r-bbbbbbbb', 'r-aaaaaaaa']]) {
      const { a, b, s } = apart(add(x), add(z));
      b.get(s); undo(b); s.get(b); a.get(s);
      for (const f of [shared(s), a.files]) expect(refs(f).filter((r) => r.doi === '10.1000/x')).toHaveLength(1);
      expect(s.open).toEqual([]);
      // and when they had not seen the other one
      const [c, d, t] = team('c', 'd', 't')(fixture());
      add(x)(c); c.save(); add(z)(d); d.save(); undo(d); t.get(c).get(d);
      expect(refs(shared(t)).filter((r) => r.doi === '10.1000/x')).toHaveLength(1);
    }
  });
  it('the shared structure, in a working copy saved while its own version of it waits', () => {
    const { b, s } = apart(mol('first'), mol('second'));
    b.get(s);
    expect(molOf(b.files)).toBe('second');
    const again = openHistory(ownCopy(b), 'b');
    expect(again.outside).toBeNull();
    const got = filesOf(again.history.state.items, again.blobs, new Map());
    expect(got.missing).toEqual([]);
    expect(molOf(got.files)).toBe('first');
  });
  it('a table’s place in the text, when its deletion is rejected', () => {
    const del = (p: Person) => {
      const path = p.path(TEXT, TABLE);
      p.files.set('trash/one/t-1ece4eb2.json', p.files.get(path)!); p.files.set('trash/one/entry.json', enc('{}')); p.files.delete(path);
      p.text(p.path(TEXT, 'content.txt'), (t) => t.split('\n').filter((l) => !l.startsWith('!table{')).join('\n'));
    };
    const there = (f: Files) => [[...f.keys()].some((k) => k.startsWith('sections/') && k.endsWith(TABLE)), textIn(f).includes('!table{t-1ece4eb2}')];
    for (const [first, second] of [[del, table((o) => { o.rows[1][2].text = 'X'; })], [table((o) => { o.rows[1][2].text = 'X'; }), del]] as const) {
      for (const choice of ['reject', 'accept'] as const) {
        const { s } = apart(first, second);
        expect(kinds(s)).toEqual(['deleted']);
        expect(there(shared(s))).toEqual([true, true]);
        s.decide(s.open[0], choice);
        expect(there(shared(s))).toEqual(choice === 'reject' ? [true, true] : [false, false]);
        expect(s.open).toEqual([]);
      }
    }
  });
  it('a compound edited in a section that someone deleted for good', () => {
    const gone = (p: Person) => { trash(S)(p); p.save(); emptyTrash(p); };
    for (const [first, second] of [[gone, y('80')], [y('80'), gone]]) {
      const { s } = apart(first, second);
      expect([...shared(s).keys()].filter((k) => k.startsWith('recovered/'))).toEqual([]);
      expect(yieldOf(shared(s))).toBe('80');
      expect(live(shared(s))).toBe(true);
      expect(kinds(s)).toEqual(['deleted']);
    }
  });
});

describe('a decision is about what the one who made it saw', () => {
  it('not about another paragraph with the same two versions', () => {
    const base = written('Same\nmiddle\nother\nSame');
    const both = (v: string) => (p: Person) => p.text(p.path(TEXT, 'content.txt'), (t) => t.replaceAll('Same', v));
    const { a, s } = apart(both('Same A'), both('Same B'), base);
    const [c] = team('c')(base);
    c.get(s); a.get(s);
    expect(c.open).toHaveLength(2);
    type(['Same A', 'Same A, typed on'])(a); a.save(); s.get(a);
    // the first paragraph: the one that comes first where the reviewer decides
    const t = c.h.state.conflicts.filter((x) => x.state === 'open');
    for (const one of t) {
      const r = new Person(`r${t.indexOf(one)}`, base); r.get(c); r.decide(r.open.find((x) => x.id === one.id)!, 'accept');
      const at = textIn(r.files).split('\n').indexOf('Same B'), all = new Person('t', base); all.get(s).get(r);
      const got = textIn(shared(all)).split('\n');
      expect(got[at === 0 ? 3 : 0], 'the other one').toBe(at === 0 ? 'Same A' : 'Same A, typed on');
      expect(all.open).toHaveLength(at === 0 ? 2 : 1);
      expect(textIn(shared(all)) + waiting(all)).toContain('typed on');
    }
  });
  it('nor another person’s order', () => {
    const base = fixture(), [a, b, c, r, s] = team('a', 'b', 'c', 'r', 's')(base);
    move(C, 7)(a); a.save(); move(C, 0)(b); b.save(); move(C, 4)(c); c.save();
    r.get(a, c);
    expect(kinds(r)).toEqual(['order']);
    const at = order(shared(r)).indexOf(C);
    r.decide(r.open[0], 'reject');
    s.get(c).get(b).get(a).get(r);
    expect(order(shared(s)).indexOf(C)).toBe(at);
    expect(kinds(s)).toEqual(['order']);
  });
  it('nor a place it was moved to since', () => {
    const { b, s } = apart(move(C, 7), move(C, 0));
    const [r] = team('r')(fixture()); r.get(s); b.get(s);
    move(C, 4)(b); b.save(); r.decide(r.open[0], 'accept');
    s.get(b).get(r);
    expect(kinds(s)).toEqual(['order']);
  });
  it('and an accepted structure is checked against data entered for the other one', () => {
    const { a, s } = apart(mol('A'), mol('B'));
    a.get(s); a.compound(C, (o) => { o.values.hrms.found = '1.0'; }); a.save(); s.get(a);
    expect(kinds(s)).toEqual(['value']);
    s.decide(s.open.find((c) => c.kind === 'value')!, 'accept');
    expect(molOf(shared(s))).toBe('B');
    expect(kinds(s)).toEqual(['check']);
    s.decide(s.open[0], 'accept');
    expect(s.open).toEqual([]);
  });
});

describe('typing on, moving and restoring with a version that waits', () => {
  it('a compound restored after someone else moved it is where they moved it, and nothing waits', () => {
    const go = (p: Person) => {
      const dir = p.path(C, 'compound.json').replace(/\/[^/]+$/, '');
      const to = p.path(SPECTRA, 'section.json').replace(/section\.json$/, '');
      for (const [k, b] of [...p.files]) if (k.startsWith(dir + '/')) { p.files.delete(k); p.files.set(`${to}compounds/${k.slice(dir.lastIndexOf('/') + 1)}`, b); }
      p.json(p.path(S, 'section.json'), (o) => { o.compound_order = o.compound_order.filter((x: string) => x !== C); }).json(p.path(SPECTRA, 'section.json'), (o) => { o.compound_order = [...(o.compound_order ?? []), C]; });
    };
    const { a, s } = apart(trash(C), go);
    expect(kinds(s)).toEqual(['deleted']);
    a.get(s); undo(a); s.get(a);
    expect(live(shared(s))).toBe(true);
    expect(kinds(s)).not.toContain('deleted');
  });
  it('one text typed over two paragraphs that wait beside each other', () => {
    const base = written('Alpha\nBravo\nCharlie\nDelta');
    const { b, s } = apart(type(['Bravo', 'Bravo A'], ['Charlie', 'Charlie A']), type(['Bravo', 'Bravo B'], ['Charlie', 'Charlie B']), base);
    b.get(s); type(['Bravo B\nCharlie B', 'Zulu'])(b); b.save();
    expect(textIn(b.files)).toBe('Alpha\nZulu\nDelta');
    s.get(b);
    for (let i = 0; i < 5 && s.open.length; i++) s.decide(s.open[0], 'accept');
    expect(s.open).toEqual([]);
    expect(textIn(shared(s))).toBe('Alpha\nZulu\nDelta');
  });
  it('a waiting cell put back to what is there, with another row changed meanwhile', () => {
    const { a, b, s } = apart(table((o) => { o.rows[1][2].text = 'X'; }), table((o) => { o.rows[1][2].text = 'Y'; }));
    b.get(s); a.get(s);
    table((o) => { o.rows[4][3].text = 'other row'; o.rows[1][4].text = 'same row'; })(a); a.save();
    table((o) => { o.rows[1][2].text = 'X'; })(b); b.save();
    s.get(a).get(b); b.get(s);
    expect(s.open).toEqual([]);
    expect([cell(b.files, 1, 2), cell(b.files, 4, 3), cell(b.files, 1, 4)]).toEqual(['X', 'other row', 'same row']);
  });
  it('a section put under the same one by two people, at different places', () => {
    const base = fixture(), one = new Person('x', base);
    const ids = ['s-00000001', 's-00000002', 's-00000003'];
    for (const id of ids) one.files.set(`sections/${id}_x/section.json`, enc(JSON.stringify({ id, type: 'text', name: id }, null, 2) + '\n'));
    one.json('project.json', (o) => { o.section_tree[0].children = ids.slice(0, 2).map((id) => ({ id })); o.section_tree.push({ id: ids[2] }); });
    const put = (at: number) => (p: Person) => p.json('project.json', (o) => { o.section_tree.pop(); o.section_tree[0].children.splice(at, 0, { id: ids[2] }); });
    for (const [x, z] of [[0, 2], [2, 0]]) {
      const { s } = apart(put(x), put(z), one.files);
      expect(kinds(s)).toEqual(['order']);
      expect(JSON.parse(dec(shared(s).get('project.json'))).section_tree[0].children.map((c: any) => c.id).indexOf(ids[2])).toBe(x);
    }
  });
  it('two cells merged while someone types in the one that goes', () => {
    const base = fixture(); table((o) => { o.rows[1][3].text = ''; })(new Person('x', base));
    const merged = table((o) => { o.rows[1][2].colspan = 2; o.rows[1][3] = null; }), typed = table((o) => { o.rows[1][3].text = 'typed'; });
    for (const [first, second] of [[merged, typed], [typed, merged]]) {
      const { s } = apart(first, second);
      const fits = (f: Files) => { const row = read(f, TEXT, TABLE).rows[1]; return !(row[2].colspan === 2 && row[3]); };
      expect(fits(shared(s))).toBe(true);
      expect(JSON.stringify(read(shared(s), TEXT, TABLE)) + waiting(s)).toContain('typed');
      expect(s.open).toHaveLength(1);
      s.decide(s.open[0], 'accept');
      expect(fits(shared(s))).toBe(true);
    }
  });
});

describe('files and histories of any content', () => {
  it('a text replaced by bytes that are no text', () => {
    const p = new Person('a', fixture()), bytes = new Uint8Array([0xff, 0xfe, 0x00, 0x41]);
    p.files.set('front/cover_text.txt', bytes); p.save();
    const got = openHistory(reopen(p));
    expect(got.outside).toBeNull();
    expect([...filesOf(got.history.state.items, got.blobs, new Map()).files.get('front/cover_text.txt')!]).toEqual([...bytes]);
    expect(historyFiles(p.h, p.blobs).size).toBeGreaterThan(0);
  });
  it('IDs that are no names of files are refused', () => {
    const p = new Person('a', fixture()); p.json('references.json', (o) => { o.push({ id: 'r-aaaaaaaa', title: 'T', doi: '10.1000/x' }); }); p.save();
    const files = reopen(p), path = 'chemweave-history.json', text = dec(files.get(path));
    // (the hang this once was is a history with an empty one)
    for (const bad of ['../../evil', '~1..~1..~1evil', '']) {
      const crafted = new Map(files); crafted.set(path, enc(text.replaceAll('r-aaaaaaaa', bad)));
      expect(() => openHistory(crafted), bad).toThrow(/history/);
    }
  });
  it('files whose names begin or end alike', () => {
    const p = new Person('p', fixture()), dir = p.path(TEXT, 'section.json').replace('section.json', 'images/');
    for (const n of ['1.png', '11.png']) p.files.set(dir + n, enc(n));
    p.json(p.path(TEXT, 'section.json'), (o) => { o.figures = { 'f-1': { file: '1.png' }, 'f-11': { file: '11.png' } }; });
    const del = (q: Person) => { for (const n of ['1.png', '11.png']) { q.files.set(`trash/${n}/${n}`, q.files.get(dir + n)!); q.files.set(`trash/${n}/entry.json`, enc('{}')); q.files.delete(dir + n); } q.json(q.path(TEXT, 'section.json'), (o) => { delete o.figures['f-1']; delete o.figures['f-11']; }); };
    const { s } = apart(del, (q) => q.files.set(dir + '1.png', enc('changed')), p.files);
    expect(kinds(s)).toEqual(['deleted']);
    expect(Object.keys(read(shared(s), TEXT, 'section.json').figures ?? {})).toEqual(['f-1']);
    expect([shared(s).has(dir + '1.png'), shared(s).has(dir + '11.png')]).toEqual([true, false]);
  });
  it('a reference cited at the beginning of a line, when it becomes the other one', () => {
    const add = (id: string, c: string) => (p: Person) => { p.json('references.json', (o) => { o.push({ id, title: 'T', doi: '10.1000/x' }); }).compound(c, (o) => { o.values.notes = { text: `see\n${id} and @{${id}}` }; }); };
    const { s } = apart(add('r-aaaaaaaa', C), add('r-bbbbbbbb', C2));
    expect(read(shared(s), C2).values.notes.text).toBe('see\nr-aaaaaaaa and @{r-aaaaaaaa}');
  });
  it('a new paragraph typed on since, when the save that made it is taken back: it stays in its place, and can be edited', () => {
    const [a, b] = team('a', 'b')(written('One\nTwo\nThree'));
    type(['Two', 'New here\nTwo'])(a); a.save(); type(['New here', 'New here, more'])(a); a.save();
    undo(a, 0);
    expect(textIn(a.files)).toBe('One\nNew here, more\nTwo\nThree');
    type(['New here, more', 'Typed anew'])(a); a.save();
    type(['Three', 'Three!'])(b); b.save(); a.get(b);
    expect(textIn(a.files)).toBe('One\nTyped anew\nTwo\nThree!');
  });
  it('deleting again by going back twice waits for what someone typed in between', () => {
    for (const kind of ['compound', 'row'] as const) {
      const [a, b] = team('a', 'b')(fixture());
      if (kind === 'compound') trash(C)(b); else table((o) => { o.rows.splice(2, 1); })(b);
      b.save(); undo(b); a.get(b);
      if (kind === 'compound') y('61')(a); else table((o) => { o.rows[2][1].text = 'typed'; })(a);
      a.save(); undo(b); a.get(b); b.get(a);
      expect([kinds(a), kinds(b)], kind).toEqual(kind === 'compound' ? [['deleted'], ['deleted']] : [['part'], ['part']]);
      if (kind === 'compound') expect([yieldOf(shared(a)), yieldOf(a.files), live(b.files)]).toEqual(['61', '61', false]); else expect(waiting(b)).toContain('typed');
    }
  });
  it('a column deleted again by someone who saw what waited in it, while a third one typed in it too: that waits', () => {
    const [a, b, c, s] = team('a', 'b', 'c', 's')(fixture()), at = (p: Person, r: number) => read(p.files, TEXT, TABLE).rows[r].length as number;
    table((o) => { o.columns?.splice(2, 1); for (const r of o.rows) r.splice(2, 1); })(b); b.save(); s.get(b);
    table((o) => { o.rows[1][2].text = 'of c'; })(c); c.save(); table((o) => { o.rows[1][2].text = 'of a'; })(a); a.save();
    const wide = at(a, 1); c.get(s); expect(kinds(c)).toEqual(['part']);
    c.decide(c.open[0], 'reject'); s.get(c).get(a);
    expect([read(shared(s), TEXT, TABLE).rows[1].length, kinds(s), waiting(s).includes('of a')]).toEqual([wide - 1, ['part'], true]);
    a.get(s); expect(at(a, 1)).toBe(wide);
  });
  it('one’s own version stays before them when they decide between two others', () => {
    const [a, b, c] = team('a', 'b', 'c')(written('One\nTwo\nThree'));
    p2(a, (l) => l.splice(1, 1)); type(['Two', 'Two of b'])(b); b.save(); type(['Two', 'Two of c'])(c); c.save();
    c.get(a).get(b);
    const d = c.open.find((x) => x.other?.includes('Two of b'))!;
    c.decide(d, 'accept');
    expect([textIn(shared(c)).includes('Two of b'), textIn(c.files).includes('Two of c'), waiting(c).includes('Two of c')]).toEqual([true, true, true]);
  });
  it('hundreds of paragraphs that wait are shown quickly', () => {
    const lines = Array.from({ length: 400 }, (_, i) => `Paragraph ${i} of the text\n`), t = (v: string) => (p: Person) => p.text(p.path(TEXT, 'content.txt'), () => lines.map((l, i) => l.replace('\n', ` ${v}${i}\n`)).join('\n'));
    const { b, s } = apart(t('one'), t('two'), written(lines.join('\n')));
    expect(s.open).toHaveLength(400);
    const from = performance.now(); viewOf(s.h.state, 'b');
    expect(performance.now() - from).toBeLessThan(1500);
    b.get(s);
    expect(textIn(b.files)).toContain('two399');
  }, 120_000);
});

describe('a history made to do harm', () => {
  // Every text in it that names something, replaced by one that names nothing or something outside
  // the project: it is refused, or its files are all inside. And it never takes long.
  const BAD = ['', '.', '..', '../../evil', '/evil', '..\\evil', '~1..~1evil', '~4', '~5', '~6', 'a//b', '__proto__', 's-1:../x', ':../evil', ':../../evil|-', ':trash/../../evil|-', '@at', '#', '|', 'x'.repeat(5000)];
  const sure = (path: string): boolean => !!path && !path.startsWith('/') && !path.split(/[\\/]/).some((x) => !x || x === '.' || x === '..');
  const p = new Person('a', fixture()), q = new Person('b', fixture());
  y('80')(p); type(['e', 'E'])(p); p.json('references.json', (o) => { o.push({ id: 'r-aaaaaaaa', title: 'T' }); }); table((o) => { o.rows.push(['x', 'y', 'z'].map((text) => ({ text }))); })(p); p.save(); trash(C2)(p); p.save();
  y('70')(q); q.save(); p.get(q); p.decide(p.open[0], 'accept');
  const files = reopen(p), path = 'chemweave-history.json', text = dec(files.get(path));
  /** Every place of a text (also a name) in the entries. */
  const places: ((h: any, bad: string) => void)[] = [];
  const walk = (v: any, at: (string | number)[]): void => {
    if (typeof v === 'string') places.push((h, bad) => { let o = h; for (const k of at.slice(0, -1)) o = o[k]; o[at.at(-1)!] = bad; });
    else if (v && typeof v === 'object') for (const k of Object.keys(v)) {
      walk(v[k], [...at, Array.isArray(v) ? Number(k) : k]);
      if (!Array.isArray(v)) places.push((h, bad) => { let o = h; for (const x of at) o = o[x]; const was = o[k]; delete o[k]; Object.defineProperty(o, bad, { value: was, enumerable: true, configurable: true, writable: true }); });
    }
  };
  walk(JSON.parse(text).entries, ['entries']);
  it.each(BAD.map((b) => [b.slice(0, 20), b]))('with "%s" anywhere in its entries', (_, bad) => {
    // (each kind of place; the same ones of other changes are alike)
    const step = Math.max(1, Math.floor(places.length / 60));
    for (let i = BAD.indexOf(bad) % step; i < places.length; i += step) {
      const h = JSON.parse(text); places[i](h, bad);
      const crafted = new Map(files); crafted.set(path, enc(JSON.stringify(h)));
      const from = performance.now();
      let out: string[] = [];
      try { const got = openHistory(crafted); out = [...filesOf(got.history.state.items, got.blobs, new Map()).files.keys()]; } catch (e) { expect((e as Error).message).toMatch(/history/); }
      expect(out.filter((x) => !sure(x)), `place ${i}`).toEqual([]);
      expect(performance.now() - from, `place ${i}`).toBeLessThan(5000);
    }
  }, 60_000);
});
