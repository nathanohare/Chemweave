// Two and three people changing one SI project apart, put together (src/si/merge): every row of
// the plan's conflict table, in both orders of arrival.

import { describe, expect, it } from 'vitest';
import { hasSeen, undoing, viewOf, type Conflict, type Entry } from '../src/si/merge/engine';
import { addEntries, addEntry, combine, historyFiles, keptFiles, newHistory, openHistory, restoring, stateAt, withoutHistory } from '../src/si/merge/history';
import { filesOf, itemsOf, type Files } from '../src/si/merge/items';
import { idChanges } from '../src/si/merge/id-changes';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { fixture } from './si-merge-fixture';
import { apart, C, C2, clone, dec, dice, emptyTrash, enc, GP, ownCopy, Person, read, reopen, S, sameItems, shared, trash } from './si-merge-helpers';

/** The same, in both orders: no conflict either way, and the same project. */
function merges(first: (p: Person) => unknown, second: (p: Person) => unknown, check: (files: Files) => void, base = fixture()): void {
  for (const [x, y] of [[first, second], [second, first]]) { const { s } = apart(x, y, base); expect(s.open.map((c) => [c.kind, c.key])).toEqual([]); check(shared(s)); }
}
/** Both changed one thing: the first stays, the second waits; accepting takes it, rejecting doesn't. */
function conflicts(first: (p: Person) => unknown, second: (p: Person) => unknown, kind: Conflict['kind'], value: (files: Files) => unknown, one: unknown, two: unknown, base = fixture()): void {
  for (const [x, y, v, w] of [[first, second, one, two], [second, first, two, one]] as const) {
    const { b, s } = apart(x, y, base);
    expect(s.open.map((c) => c.kind)).toEqual([kind]);
    expect(value(shared(s))).toEqual(v);
    // the one whose version waits still has it before them, and nothing new to save
    b.get(s);
    expect(value(b.files)).toEqual(w);
    const n = b.h.state.entries.length;
    b.save();
    expect(b.h.state.entries.length).toBe(n);
    const c = s.open[0];
    s.decide(c, 'accept');
    expect(s.open).toEqual([]);
    expect(value(shared(s))).toEqual(w);
    // and going back on it
    s.decide(c, 'reject');
    expect(value(shared(s))).toEqual(v);
    b.get(s);
    expect(value(b.files)).toEqual(v);
  }
}

describe('the conflict table', () => {
  const yieldOf = (f: Files) => read(f, C).values.yield.percent;
  it('single fields', () => {
    merges((p) => p.compound(C, (o) => { o.values.yield.percent = '90'; }), (p) => p.compound(C, (o) => { o.values.physical_state.text = 'white solid'; }), (f) => { expect(yieldOf(f)).toBe('90'); expect(read(f, C).values.physical_state.text).toBe('white solid'); });
    conflicts((p) => p.compound(C, (o) => { o.values.yield.percent = '90'; }), (p) => p.compound(C, (o) => { o.values.yield.percent = '80'; }), 'value', yieldOf, '90', '80');
  });
  it('values that belong together', () => {
    conflicts((p) => p.compound(C, (o) => { o.values.yield.percent = '90'; }), (p) => p.compound(C, (o) => { o.values.yield.mass = '60.0'; }), 'value', (f) => [yieldOf(f), read(f, C).values.yield.mass], ['90', '67.3'], ['96', '60.0']);
  });
  it('the same change made twice', () => {
    const same = (p: Person) => p.compound(C, (o) => { o.values.yield.percent = '90'; });
    merges(same, same, (f) => expect(yieldOf(f)).toBe('90'));
  });
  const content = (p: Person) => p.path('s-c1aa3466', 'content.txt');
  const three = (() => { const f = fixture(); const p = new Person('x', f); f.set(content(p), enc('One.\nTwo.\nThree.\nFour.')); return f; })();
  const paragraphs = (f: Files) => dec([...f].find(([k]) => k.endsWith('content.txt'))![1]);
  it('paragraphs of a text', () => {
    merges((p) => p.text(content(p), (t) => t.replace('One.', 'Uno.')), (p) => p.text(content(p), (t) => t.replace('Three.', 'Tres.')), (f) => expect(paragraphs(f)).toBe('Uno.\nTwo.\nTres.\nFour.'), three);
    conflicts((p) => p.text(content(p), (t) => t.replace('Two.', 'Dos.')), (p) => p.text(content(p), (t) => t.replace('Two.', 'Deux.')), 'part', paragraphs, 'One.\nDos.\nThree.\nFour.', 'One.\nDeux.\nThree.\nFour.', three);
    conflicts((p) => p.text(content(p), (t) => t.replace('Two.\n', '')), (p) => p.text(content(p), (t) => t.replace('Two.', 'Deux.')), 'part', paragraphs, 'One.\nThree.\nFour.', 'One.\nDeux.\nThree.\nFour.', three);
  });
  it('NMR reports', () => {
    const nmr = (i: number, t: string) => (p: Person) => p.compound(C, (o) => { o.values.nmr[i].text = t; });
    merges(nmr(0, 'H'), nmr(1, 'C'), (f) => expect(read(f, C).values.nmr.map((x: any) => x.text).slice(0, 2)).toEqual(['H', 'C']));
    conflicts(nmr(0, 'H'), nmr(0, 'h'), 'value', (f) => read(f, C).values.nmr[0].text, 'H', 'h');
    const remove = (p: Person) => p.compound(C, (o) => { o.values.nmr.splice(2, 1); });
    conflicts(remove, nmr(2, 'F'), 'value', (f) => read(f, C).values.nmr.map((x: any) => x.text)[2], undefined, 'F');
    const add = (id: string) => (p: Person) => p.compound(C, (o) => { o.values.nmr.push({ id, nucleus: '31P', label: '', text: id }); });
    merges(add('r-00000001'), add('r-00000002'), (f) => expect(read(f, C).values.nmr.map((x: any) => x.id).slice(3).sort()).toEqual(['r-00000001', 'r-00000002']));
  });
  it('the first report of a list, and the last taken away', () => {
    const base = fixture(), p0 = new Person('x', base);
    p0.compound(C, (o) => { o.values.nmr = []; });
    const add = (id: string) => (p: Person) => p.compound(C, (o) => { o.values.nmr.push({ id, text: id }); });
    merges(add('r-1'), add('r-2'), (f) => expect(read(f, C).values.nmr).toHaveLength(2), p0.files);
    merges((p) => p.compound(C2, (o) => { o.values.nmr = []; }), (p) => p.compound(C2, (o) => { o.id_override = '9'; }), (f) => { expect(read(f, C2).values.nmr).toEqual([]); expect(read(f, C2).id_override).toBe('9'); });
  });
  it('structures', () => {
    const mol = (n: string) => (p: Person) => p.text(p.path(C, 'structure.mol'), (t) => t + n);
    conflicts(mol('1'), mol('2'), 'value', (f) => dec([...f].find(([k]) => k.includes(C) && k.endsWith('structure.mol'))![1]).slice(-1), '1', '2');
    // a structure and the compound's name: both kept, to be checked
    for (const [x, y] of [[mol('1'), (p: Person) => p.compound(C, (o) => { o.values.name.text = 'new'; })], [(p: Person) => p.compound(C, (o) => { o.values.hrms.found = '1'; }), mol('1')]]) {
      const { s } = apart(x, y);
      expect(s.open.map((c) => [c.kind, c.ids])).toEqual([['check', [C]]]);
      s.decide(s.open[0], 'accept', 'checked');
      expect(s.open).toEqual([]);
    }
    const { s } = apart(mol('1'), (p) => p.compound(C, (o) => { o.values.physical_state.text = 'x'; }));
    expect(s.open).toEqual([]);
  });
  it('pictures and spectra', () => {
    const add = (n: string, v: number) => (p: Person) => { p.files.set(p.path(C, 'compound.json').replace('compound.json', `spectra/${n}`), new Uint8Array([v])); };
    merges(add('a.pdf', 1), add('b.pdf', 2), (f) => expect([...f.keys()].filter((k) => k.includes('/spectra/'))).toHaveLength(2));
    conflicts(add('a.pdf', 1), add('a.pdf', 2), 'value', (f) => [...[...f].find(([k]) => k.endsWith('a.pdf'))![1]], [1], [2]);
  });
  it('tables', () => {
    const t = (f: (o: any) => void) => (p: Person) => p.json(p.path('s-c1aa3466', 'tables/t-1ece4eb2.json'), f);
    const cell = (f: Files, r: number, c: number) => read(f, 's-c1aa3466', 'tables/t-1ece4eb2.json').rows[r][c]?.text;
    merges(t((o) => { o.rows[1][2].text = 'X'; }), t((o) => { o.rows[1][3].text = 'Y'; o.rows.push(o.rows[2]); }), (f) => { expect([cell(f, 1, 2), cell(f, 1, 3), cell(f, 8, 0)]).toEqual(['X', 'Y', '2']); });
    conflicts(t((o) => { o.rows[1][2].text = 'X'; }), t((o) => { o.rows[1][2].text = 'Y'; }), 'part', (f) => cell(f, 1, 2), 'X', 'Y');
    conflicts(t((o) => { o.rows.splice(3, 1); }), t((o) => { o.rows[3][2].text = 'Y'; }), 'part', (f) => [cell(f, 3, 0), cell(f, 3, 2)], ['4', 'THF'], ['3', 'Y']);
    // another cell of the row changed since: accepting takes only the cell in question
    const { s } = apart(t((o) => { o.rows[1][2].text = 'X'; }), t((o) => { o.rows[1][2].text = 'Y'; }));
    t((o) => { o.rows[1][4].text = 'since'; })(s); s.save();
    t((o) => { o.rows.splice(1, 0, o.rows[5]); })(s); s.save();
    s.decide(s.open[0], 'accept');
    expect([cell(s.files, 2, 2), cell(s.files, 2, 4)]).toEqual(['Y', 'since']);
  });
  const order = (f: Files) => read(f, S, 'section.json').compound_order as string[];
  const move = (id: string, to: number) => (p: Person) => p.json(p.path(S, 'section.json'), (o) => { o.compound_order.splice(o.compound_order.indexOf(id), 1); o.compound_order.splice(to, 0, id); });
  it('order and the ID table', () => {
    merges(move(C, 7), move('c-26c39a99', 0), (f) => { expect(order(f)[0]).toBe('c-26c39a99'); expect(order(f).at(-1)).toBe(C); expect(order(f)).toHaveLength(8); });
    conflicts(move(C, 7), move(C, 0), 'order', (f) => order(f).indexOf(C), 7, 0);
    const row = (i: number, v: string) => (p: Person) => p.json(p.path(S, 'section.json'), (o) => { o.id_table[i] = v; });
    merges(row(0, 'x'), row(1, 'y'), (f) => expect(read(f, S, 'section.json').id_table.slice(0, 3)).toEqual(['x', 'y', '2c']));
    conflicts(row(0, 'x'), row(0, 'y'), 'part', (f) => read(f, S, 'section.json').id_table[0], 'x', 'y');
  });
  it('references: the same DOI added twice is one, cited by both', () => {
    const add = (id: string, doi: string, c: string) => (p: Person) => { p.json('references.json', (o) => { o.push({ id, type: 'article', title: 'T', doi }); }).compound(c, (o) => { o.values.references = { text: `See @{${id}}.`, refs: [id] }; }); };
    for (const [x, y] of [['r-aaaaaaaa', 'r-bbbbbbbb'], ['r-bbbbbbbb', 'r-aaaaaaaa']]) {
      const { b, s } = apart(add(x, '10.1000/Example', C), add(y, 'https://doi.org/10.1000/example', C2));
      const refs = JSON.parse(dec(shared(s).get('references.json')));
      expect(refs.filter((r: any) => /example/i.test(r.doi ?? '')).map((r: any) => r.id)).toEqual([x]);
      expect(read(shared(s), C2).values.references).toEqual({ text: `See @{${x}}.`, refs: [x] });
      expect(s.open).toEqual([]);
      // the one whose reference went goes on with the other
      b.compound(C2, (o) => { o.values.references.text += ' More.'; }).save();
      b.get(s);
      expect(read(b.files, C2).values.references.refs).toEqual([s.h.state.entries[0].who === 'a' ? x : y]);
    }
    const edit = (t: string) => (p: Person) => p.json('references.json', (o) => { o[0].title = t; });
    conflicts(edit('1'), edit('2'), 'value', (f) => JSON.parse(dec(f.get('references.json')))[0].title, '1', '2');
  });
  it('project settings', () => {
    merges((p) => p.json('project.json', (o) => { o.paste_dpi = 600; }), (p) => p.json('project.json', (o) => { o.title = 'T'; o.saved_by_version = '9'; }), (f) => expect(JSON.parse(dec(f.get('project.json')))).toMatchObject({ title: 'T', paste_dpi: 600, saved_by_version: '9', hrms_tolerance_ppm: 5 }));
    conflicts((p) => p.json('project.json', (o) => { o.title = '1'; }), (p) => p.json('project.json', (o) => { o.title = '2'; }), 'value', (f) => JSON.parse(dec(f.get('project.json'))).title, '1', '2');
  });
  it('comments: every reply, and one made while the thread was resolved opens it again', () => {
    const file = 'chemweave-flags.json', anchor = `c:${C}/yield`, flag = { comment: 'Check', by: 'X', at: '1' };
    const p0 = new Person('x', fixture());
    p0.compound(C, (o) => { o.flags = { yield: flag }; }); p0.files.set(file, enc(JSON.stringify({ version: 1, threads: { [anchor]: { replies: [{ text: '0', by: 'X', at: '0' }] } }, notes: {} }, null, 2) + '\n'));
    const reply = (t: string) => (p: Person) => p.json(file, (o) => { o.threads[anchor].replies.push({ text: t, by: t, at: t }); });
    const resolve = (p: Person) => p.json(file, (o) => { o.threads[anchor].resolved = { by: 'Y', at: '2', flag }; }).compound(C, (o) => { delete o.flags.yield; });
    const thread = (f: Files) => JSON.parse(dec(f.get(file))).threads[anchor];
    merges(reply('1'), reply('2'), (f) => expect(thread(f).replies).toHaveLength(3), p0.files);
    merges(reply('1'), resolve, (f) => { expect(thread(f).resolved).toBeUndefined(); expect(read(f, C).flags.yield).toEqual(flag); }, p0.files);
  });
});

describe('compounds and sections added, moved and deleted', () => {
  const live = (f: Files, id: string) => [...f.keys()].some((k) => k.startsWith('sections/') && k.includes(`${id}_`));
  it('keeps both additions, the first first', () => {
    const { s } = apart(clone('c-00000001'), clone('c-00000002'));
    expect(read(shared(s), S, 'section.json').compound_order.slice(-2)).toEqual(['c-00000001', 'c-00000002']);
    expect(s.open).toEqual([]);
  });
  it('a compound deleted by one while the other changes something else, or deletes it too', () => {
    merges(trash(C), (p) => p.compound(C2, (o) => { o.id_override = 'z'; }), (f) => { expect(live(f, C)).toBe(false); expect(f.has(`trash/20260101-${C}/entry.json`)).toBe(true); });
    const { s } = apart(trash(C, 'one'), trash(C, 'two'));
    expect(s.open).toEqual([]);
    expect([...shared(s).keys()].filter((k) => k.startsWith('trash/')).every((k) => k.startsWith('trash/one/'))).toBe(true);
  });
  it('a compound deleted by one and changed by the other is kept until someone decides', () => {
    const edit = (p: Person) => p.compound(C, (o) => { o.values.yield.percent = '1'; });
    for (const [x, y] of [[trash(C), edit], [edit, trash(C)]]) {
      const { a, b, s } = apart(x, y);
      const f = shared(s);
      expect(s.open.map((c) => c.kind)).toEqual(['deleted']);
      expect(read(f, C).values.yield.percent).toBe('1');
      expect(live(f, C)).toBe(true);
      expect(read(f, S, 'section.json').compound_order.indexOf(C)).toBe(3);
      expect([...f.keys()].some((k) => k.startsWith('trash/'))).toBe(false);
      // the one who deleted it doesn't have it before them again
      const deleter = x === edit ? b : a;
      deleter.get(s);
      expect(live(deleter.files, C)).toBe(false);
      const c = s.open[0];
      s.decide(c, 'accept');
      expect(live(shared(s), C)).toBe(false);
      expect(read(shared(s), S, 'section.json').compound_order).not.toContain(C);
      expect([...shared(s)].find(([k]) => k.startsWith('trash/') && k.endsWith('compound.json'))).toBeTruthy();
      s.decide(c, 'reject');
      expect(live(shared(s), C)).toBe(true);
      expect(read(shared(s), S, 'section.json').compound_order.indexOf(C)).toBe(3);
    }
  });
  it('a section deleted by one in which the other changes or adds a compound', () => {
    for (const edit of [(p: Person) => { p.compound(C, (o) => { o.values.yield.percent = '1'; }); }, clone('c-00000001')]) {
      for (const [x, y] of [[trash(S), edit], [edit, trash(S)]]) {
        const { s } = apart(x, y);
        expect(s.open.map((c) => c.kind)).toEqual(['deleted']);
        expect(live(shared(s), S)).toBe(true);
        expect(JSON.parse(dec(shared(s).get('project.json'))).section_tree.map((t: any) => t.id)).toEqual(['s-c1aa3466', S, 's-d79a6040']);
        s.decide(s.open[0], 'accept');
        expect(live(shared(s), S)).toBe(false);
        expect([...shared(s).keys()].some((k) => k.startsWith('sections/' + S))).toBe(false);
      }
    }
  });
  it('a general procedure deleted by one and changed by the other comes back whole', () => {
    const remove = (p: Person) => {
      const path = p.path(S, `procedures/${GP}.txt`), b = p.files.get(path)!;
      p.files.delete(path); p.files.set(`trash/one/${GP}.txt`, b); p.files.set('trash/one/entry.json', enc('{}'));
      p.json(p.path(S, 'section.json'), (o) => { o.general_procedures = o.general_procedures.filter((g: any) => g.id !== GP); });
    };
    const edit = (p: Person) => p.text(p.path(S, `procedures/${GP}.txt`), (t) => t + '\nMore.');
    for (const [x, y] of [[remove, edit], [edit, remove]]) {
      const { s } = apart(x, y);
      expect(s.open.map((c) => c.kind)).toEqual(['deleted']);
      expect(read(shared(s), S, 'section.json').general_procedures.map((g: any) => g.id)).toContain(GP);
      expect([...shared(s).keys()].some((k) => k.startsWith('trash/'))).toBe(false);
      s.decide(s.open[0], 'accept');
      expect((read(shared(s), S, 'section.json').general_procedures ?? []).map((g: any) => g.id)).not.toContain(GP);
      expect([...shared(s).keys()].some((k) => k.endsWith(`procedures/${GP}.txt`))).toBe(false);
    }
  });
  it('a compound moved to another section by one and renamed or changed by the other', () => {
    const T = 's-0000000a';
    const p0 = new Person('x', fixture());
    for (const id of [T, 's-0000000b']) { p0.files.set(`sections/${id}_more/section.json`, enc(JSON.stringify({ id, type: 'data', name: id, compound_order: [] }, null, 2) + '\n')); p0.json('project.json', (o) => { o.section_tree.push({ id }); }); }
    const go = (to: string) => (p: Person) => {
      const dir = p.path(C, 'compound.json').replace(/\/[^/]+$/, '');
      for (const [k, b] of [...p.files]) if (k.startsWith(dir + '/')) { p.files.delete(k); p.files.set(`sections/${to}_more/compounds/${k.slice(dir.lastIndexOf('/') + 1)}`, b); }
      p.json(p.path(S, 'section.json'), (o) => { o.compound_order = o.compound_order.filter((x: string) => x !== C); }).json(`sections/${to}_more/section.json`, (o) => { o.compound_order.push(C); });
    };
    merges(go(T), (p) => p.compound(C, (o) => { o.values.yield.percent = '1'; }), (f) => { expect(f.has([...f.keys()].find((k) => k.startsWith(`sections/${T}_more/compounds/${C}`))!)).toBe(true); expect(read(f, C).values.yield.percent).toBe('1'); }, p0.files);
    const where = (f: Files) => ['s-0000000a', 's-0000000b'].filter((id) => read(f, id, 'section.json').compound_order.includes(C)).concat([...f.keys()].find((k) => k.includes(`/${C}_`))!.slice(9, 19));
    conflicts(go(T), go('s-0000000b'), 'value', where, [T, T], ['s-0000000b', 's-0000000b'], p0.files);
  });
  it('gives a project that opens without warnings after everything at once', async () => {
    const base = fixture();
    const a = new Person('a', base), b = new Person('b', base), c = new Person('c', base);
    clone('c-00000001')(a); trash(C)(a); a.compound(C2, (o) => { o.values.yield.percent = '5'; }); a.save();
    b.compound(C, (o) => { o.values.name.text = 'n'; }); clone('c-00000002')(b); b.save();
    c.compound(C2, (o) => { o.values.yield.percent = '6'; }); trash('c-26c39a99')(c); c.save();
    a.get(b, c); b.get(c, a); c.get(a, b);
    const all = [combine(combine(a.h, b.h), c.h), combine(c.h, combine(b.h, a.h)), combine(b.h, combine(a.h, c.h))];
    for (const h of all) { expect(h.state.entries.map((e) => e.id)).toEqual(all[0].state.entries.map((e) => e.id)); expect(h.state.items).toEqual(all[0].state.items); }
    const folder = new MemoryFolder();
    folder.files = filesOf(all[0].state.items, a.blobs, a.files).files;
    const p = await SiProject.open(folder);
    const plain = new MemoryFolder(); plain.files = fixture();
    expect(p.warnings).toEqual((await SiProject.open(plain)).warnings);
    expect(p.compounds.map((x) => x.id).sort().join()).toBe(['c-00000001', 'c-00000002', 'c-6c300e43', C, C2, 'c-ad564675', 'c-bfbaadc9', 'c-cf3f4417'].sort().join());
  });
});

describe('working on with a version that waits', () => {
  it('typing on changes the waiting version, and typing what is there ends the conflict', () => {
    const y = (v: string) => (p: Person) => p.compound(C, (o) => { o.values.yield.percent = v; });
    const { b, s } = apart(y('90'), y('80'));
    b.get(s); y('81')(b); b.save(); s.get(b);
    expect(s.open.map((c) => JSON.parse(c.other!).yield.percent)).toEqual(['81']);
    expect(read(shared(s), C).values.yield.percent).toBe('90');
    y('90')(b); b.save(); s.get(b);
    expect(s.open).toEqual([]);
  });
  it('in a text, with other paragraphs changed by both meanwhile', () => {
    const base = fixture(), path = [...base.keys()].find((k) => k.endsWith('content.txt'))!;
    base.set(path, enc('1\n2\n3\n4\n5\n6'));
    const set = (from: string, to: string) => (p: Person) => p.text(path, (t) => t.replace(from, to));
    const { a, b, s } = apart((p) => { set('2', 'a2')(p); set('5', 'a5')(p); }, (p) => { set('2', 'b2')(p); set('5', 'b5')(p); }, base);
    expect(s.open).toHaveLength(2);
    a.get(s); set('1', '0\n1')(a); a.save();
    b.get(s); set('b5', 'b5 more')(b); set('6', '6!')(b); b.save();
    s.get(a, b);
    expect(dec(shared(s).get(path))).toBe('0\n1\na2\n3\n4\na5\n6!');
    b.get(s);
    expect(dec(b.files.get(path))).toBe('0\n1\nb2\n3\n4\nb5 more\n6!');
    s.decide(s.open.find((c) => c.other!.includes('b5'))!, 'accept');
    expect(dec(shared(s).get(path))).toBe('0\n1\na2\n3\n4\nb5 more\n6!');
    b.get(s);
    expect(dec(b.files.get(path))).toBe('0\n1\nb2\n3\n4\nb5 more\n6!');
  });
  it('two people deciding differently, apart, makes it a conflict again; the notes stay', () => {
    const y = (v: string) => (p: Person) => p.compound(C, (o) => { o.values.yield.percent = v; });
    const { a, b, s } = apart(y('90'), y('80'));
    a.get(s); b.get(s);
    a.decide(a.open[0], 'accept', 'theirs is right'); b.decide(b.open[0], 'reject', 'mine was wrong');
    s.get(a, b);
    expect(s.open).toHaveLength(1);
    expect(s.open[0].decisions.map((d) => d.note)).toEqual(['theirs is right', 'mine was wrong']);
    expect(read(shared(s), C).values.yield.percent).toBe('90');
  });
});

describe('the history', () => {
  const y = (v: string) => (p: Person) => p.compound(C, (o) => { o.values.yield.percent = v; });
  it('is kept in the project with its conflicts, and does not touch the other files', () => {
    const { s } = apart(y('90'), y('80'));
    const files = reopen(s), got = openHistory(files);
    expect(got.had).toBe(true);
    expect(got.outside).toBeNull();
    expect(got.history.state.conflicts).toEqual(s.h.state.conflicts);
    expect(got.history.state.entries).toEqual(s.h.state.entries);
    expect([...withoutHistory(files).keys()].sort()).toEqual([...fixture().keys()].sort());
    expect(itemsOf(files).items).toEqual(itemsOf(withoutHistory(files)).items);
  });
  it('goes back to any version, which can itself be undone, leaving out files that were not kept', () => {
    const p = new Person('a', fixture()), pic = 'front/logo.png';
    const big = new Uint8Array(1024 * 1024 + 1), small = new Uint8Array([7]);
    p.files.set(pic, big); p.files.set('front/small.png', small); p.save();
    p.files.set(pic, new Uint8Array([1])); p.files.set('front/small.png', new Uint8Array([8])); y('1')(p); p.save();
    expect(keptFiles(p.h.state).size).toBe(1);
    const q = new Person('b', reopen(p));
    const back = restoring(q.h.state, 1, q.blobs);
    expect(back.missing).toEqual(['logo.png']);
    addEntry(q.h.state, q.me, { changes: back.changes, restored: 'a.1' });
    q.show();
    expect(read(q.files, C).values.yield.percent).toBe('96');
    expect([...q.files.get('front/small.png')!]).toEqual([7]);
    expect([...q.files.get(pic)!]).toEqual([1]);
    const again = restoring(q.h.state, 2, q.blobs);
    addEntry(q.h.state, q.me, { changes: again.changes, restored: 'a.2' });
    expect(q.h.state.items).toEqual(stateAt(q.h.state, 2).items);
  });
  it('keeps a large picture that waits in a conflict', () => {
    const add = (n: number) => (p: Person) => { const b = new Uint8Array(1024 * 1024 + 9); b[0] = n; p.files.set('front/logo.png', b); };
    const { s } = apart(add(1), add(2));
    expect(keptFiles(s.h.state).size).toBe(1);
    const q = new Person('q', reopen(s));
    q.decide(q.open[0], 'accept');
    expect(q.files.get('front/logo.png')![0]).toBe(2);
  });
  it('takes one change back without the ones after it', () => {
    const p = new Person('a', fixture());
    y('1')(p); p.save(); p.compound(C, (o) => { o.id_override = 'q'; }); p.save();
    const first = p.h.state.entries[0];
    const un = undoing(p.h.state, 'a', first.changes);
    expect(un.stuck).toEqual([]);
    addEntry(p.h.state, p.me, { changes: un.changes }); p.show();
    expect([read(p.files, C).values.yield.percent, read(p.files, C).id_override]).toEqual(['96', 'q']);
    y('3')(p); p.save();
    expect(undoing(p.h.state, 'a', first.changes).stuck).toHaveLength(1);
  });
  it('sees what was changed without it, as one change with no name', () => {
    const p = new Person('a', fixture()); y('1')(p); p.save();
    const files = reopen(p), by = new Person('x', files); y('2')(by);
    const one = openHistory(by.files), two = openHistory(by.files);
    expect(one.outside?.by).toBe('');
    expect(one.outside?.id).toBe(two.outside?.id);
    expect(combine(one.history, two.history).state.entries).toHaveLength(2);
  });
  it('waits for an entry made after one that has not arrived', () => {
    const base = fixture(), a = new Person('a', base), b = new Person('b', base), s = new Person('s', base);
    y('1')(a); a.save(); b.get(a); y('2')(b); b.save();
    const only = b.h.state.entries.filter((e) => e.who === 'b');
    expect(addEntries(s.h, only).waiting).toHaveLength(1);
    expect(addEntries(s.h, [...only, ...a.h.state.entries]).added.map((e) => e.who)).toEqual(['a', 'b']);
    expect(s.open).toEqual([]);
  });
  it('is not read when it is damaged or newer, and never mixed with another project’s', () => {
    const p = new Person('a', fixture()); y('1')(p); p.save();
    const files = reopen(p), h = JSON.parse(dec(files.get('chemweave-history.json')));
    const bad = (f: (o: any) => void) => { const o = structuredClone(h); f(o); return new Map([...files, ['chemweave-history.json', enc(JSON.stringify(o))]]) as Files; };
    for (const f of [(o: any) => { o.version = 2; }, (o: any) => { o.entries[0].changes[0].after = '{'; }, (o: any) => { o.entries.push(o.entries[0]); }, (o: any) => { o.start = {}; }, (o: any) => { o.entries[0].saw = { x: 'y' }; }]) expect(() => openHistory(bad(f))).toThrow(/history/);
    const other = fixture(); other.delete('README.md');
    expect(() => combine(p.h, newHistory(itemsOf(other).items))).toThrow(/share/);
  });
});

describe('three people at random', () => {
  const ids = [C, C2, 'c-26c39a99', 'c-cf3f4417'];
  it.each(Array.from({ length: Number(process.env.SI_MERGE_RUNS) || 25 }, (_, i) => i + 1 + (Number(process.env.SI_MERGE_FROM) || 0)))('everyone ends with the same project, and nothing typed is lost (run %i)', (seed) => {
    const r = dice(seed), pick = <T>(l: readonly T[]): T => l[Math.floor(r() * l.length)];
    const base = fixture(), people = ['a', 'b', 'c'].map((w) => new Person(w, base)), file = new Person('s', base);
    // (half of the runs by way of the shared project, half straight from each other)
    const star = seed % 2 === 0;
    let count = 0;
    const schemes = ['k-730d7f01', 'k-95c635ac'];
    // out of the lists it is in: its section's, and its scheme's
    const unlist = (p: Person, sec: string, id: string): void => {
      p.json(sec, (o) => { o.compound_order = o.compound_order.filter((x: string) => x !== id); });
      for (const k of [...p.files.keys()]) if (k.startsWith('sections/') && k.endsWith('/scheme.json')) p.json(k, (o) => { if (o.children?.includes(id)) o.children = o.children.filter((x: string) => x !== id); });
    };
    const act = (p: Person): void => {
      const id = pick(ids), v = `v${++count}`, there = [...p.files.keys()].some((k) => k.startsWith('sections/') && k.includes(`/${id}_`));
      const kind = Math.floor(r() * 20), sec = [...p.files.keys()].find((k) => k.startsWith(`sections/${S}_`) && k.endsWith('/section.json'));
      if (!sec && ![2, 4, 6, 7, 11, 13, 14, 15, 17, 19].includes(kind)) return;
      if (kind === 0 && there) p.compound(id, (o) => { o.values.yield = { percent: v }; });
      else if (kind === 1 && there) p.compound(id, (o) => { o.values.nmr = o.values.nmr ?? []; if (r() < 0.4) o.values.nmr.pop(); else o.values.nmr.push({ id: `r-${v}`, text: v }); });
      else if (kind === 2) { const f = p.path('s-c1aa3466', 'content.txt'); p.text(f, (t) => { const l = t.split('\n'); l.splice(Math.floor(r() * l.length), r() < 0.5 ? 1 : 0, v); return l.join('\n'); }); }
      else if (kind === 3) p.json(sec!, (o) => { const l = o.compound_order; l.splice(Math.floor(r() * l.length), 0, ...l.splice(Math.floor(r() * l.length), 1)); });
      else if (kind === 4) p.json(p.path('s-c1aa3466', 'tables/t-1ece4eb2.json'), (o) => { const row = pick(o.rows as any[][]); (pick(row) as any).text = v; if (r() < 0.2) o.rows.splice(1, 1); });
      else if (kind === 5 && there) {
        const dir = p.path(id, 'compound.json').replace(/\/[^/]+$/, '');
        for (const [k, b] of [...p.files]) if (k.startsWith(dir + '/')) { p.files.delete(k); p.files.set(`trash/t${v}x/${k.slice(dir.lastIndexOf('/') + 1)}`, b); }
        p.files.set(`trash/t${v}x/entry.json`, enc('{}'));
        unlist(p, sec!, id);
      } else if (kind === 6 && p.open.length) p.decide(pick(p.open), r() < 0.5 ? 'accept' : 'reject');
      else if (kind === 7) p.json('project.json', (o) => { o.title = v; o.section_tree.push(...o.section_tree.splice(0, 1)); });
      else if (kind === 8) p.json(sec!, (o) => { o.id_table.splice(Math.floor(r() * o.id_table.length), r() < 0.7 ? 1 : 0, v); });
      else if (kind === 9 && r() < 0.3) {
        const dir = sec!.replace(/\/[^/]+$/, '');
        for (const [k, b] of [...p.files]) if (k.startsWith(dir + '/')) { p.files.delete(k); p.files.set(`trash/t${v}x/${k.slice(9)}`, b); }
        p.files.set(`trash/t${v}x/entry.json`, enc('{}'));
        p.json('project.json', (o) => { o.section_tree = o.section_tree.filter((x: any) => x.id !== S); });
      } else if (kind === 10) {
        const gp = [...p.files.keys()].find((k) => k.startsWith('sections/') && k.endsWith(`/${GP}.txt`));
        if (!gp) return;
        if (r() < 0.6) p.text(gp, (t) => t + v);
        else { p.files.set(`trash/t${v}x/${GP}.txt`, p.files.get(gp)!); p.files.set(`trash/t${v}x/entry.json`, enc('{}')); p.files.delete(gp); p.json(sec!, (o) => { o.general_procedures = []; }); }
      } else if (kind === 11) emptyTrash(p);
      // restored from the Trash
      else if (kind === 12) {
        const dir = [...p.files.keys()].find((k) => /^trash\/[^/]+\/c-[^/]+\/compound\.json$/.test(k))?.replace(/\/compound\.json$/, '');
        if (!dir) return;
        const back = dir.split('/')[2], entry = dir.split('/')[1];
        for (const [k, b] of [...p.files]) if (k.startsWith(`trash/${entry}/`)) { p.files.delete(k); if (k.startsWith(dir + '/')) p.files.set(`${sec!.replace(/section\.json$/, 'compounds/')}${back}${k.slice(dir.length)}`, b); }
        p.json(sec!, (o) => { o.compound_order.push(back.split('_')[0]); });
      }
      // a paragraph rewritten, with one before it or without the next
      else if (kind === 13) p.text(p.path('s-c1aa3466', 'content.txt'), (t) => { const l = t.split('\n'), i = Math.floor(r() * l.length); l.splice(i, r() < 0.5 ? 1 : 2, ...(r() < 0.5 ? [`${v}0 new`] : []), `${l[i]} ${v}`); return l.join('\n'); });
      else if (kind === 14) p.json(p.path('s-c1aa3466', 'tables/t-1ece4eb2.json'), (o) => { if (r() < 0.5) { const at = Math.floor(r() * (o.columns.length + 1)); o.columns.splice(at, 0, 'center'); for (const row of o.rows) row.splice(at, 0, { text: v }); } else if (o.columns.length > 2) { o.columns.pop(); for (const row of o.rows) row.pop(); } });
      // going back: to a version, or on one save of one's own
      else if (kind === 15 && r() < 0.3) { const n = p.h.state.entries.length, to = Math.floor(r() * (n + 1)); p.save(); addEntry(p.h.state, p.me, { changes: restoring(p.h.state, to, p.blobs).changes, restored: p.h.state.entries[to - 1]?.id ?? '' }); p.show(); sameItems(viewOf(p.h.state, p.who), p.h.state.items); }
      else if (kind === 16) { p.save(); const e = p.h.state.entries.filter((x) => x.who === p.who).at(-1); if (e?.changes.length) { addEntry(p.h.state, p.me, { changes: undoing(p.h.state, p.who, e.changes).changes }); p.show(); } }
      // deleted for good at once
      else if (kind === 17 && there && sec && r() < 0.5) { for (const k of [...p.files.keys()]) if (k.includes(`/${id}_`)) p.files.delete(k); unlist(p, sec, id); }
      // put in a scheme, or moved to another
      else if (kind === 18 && there) {
        const page = pick(schemes), to = [...p.files.keys()].find((k) => k.startsWith('sections/') && k.includes(`/${page}_`) && k.endsWith('/scheme.json'));
        if (!to) return;
        unlist(p, sec!, id); p.json(to, (o) => { o.children = [...(o.children ?? []), id]; });
      }
      // going back on any save of one's own: what others changed since stays
      else if (kind === 19 && r() < 0.5) {
        p.save();
        const e = pick(p.h.state.entries.filter((x) => x.who === p.who && x.changes.length));
        if (!e) return;
        const was = viewOf(p.h.state, p.who), u = undoing(p.h.state, p.who, e.changes);
        addEntry(p.h.state, p.me, { changes: u.changes }); p.show();
        const now = viewOf(p.h.state, p.who);
        for (const k of u.stuck) if (/@at$|#\/values\/[^/]*$|\.txt$/.test(k) && was.has(k)) expect(now.has(k), k).toBe(true);
      }
    };
    for (let i = 0; i < 30; i++) {
      const p = pick(people);
      act(p); if (r() < 0.3) act(p);
      p.save();
      if (r() < 0.4) { if (star) { file.get(p); p.get(file); } else p.get(pick(people)); }
      if (r() < 0.1) { const got = openHistory(ownCopy(p), p.who); expect(got.outside).toBeNull(); expect(got.history).toEqual(p.h); }
      sameItems(stateAt(p.h.state, p.h.state.entries.length).items, p.h.state.items);
    }
    if (star) for (const p of people) { file.get(p); p.get(file); }
    const [a, b, c] = people;
    const hs = [combine(combine(a.h, b.h), c.h), combine(combine(b.h, c.h), a.h), combine(b.h, combine(file.h, combine(c.h, a.h)))];
    sameItems(hs[2].state.items, combine(hs[0], file.h).state.items);
    if (star) sameItems(file.h.state.items, hs[0].state.items);
    const last = hs[0].state;
    sameItems(hs[1].state.items, last.items);
    expect(hs[1].state.conflicts).toEqual(last.conflicts);
    const blobs = new Map([...a.blobs, ...b.blobs, ...c.blobs]);
    const files = filesOf(last.items, blobs, a.files).files;
    sameItems(itemsOf(files).items, last.items);
    // saved and opened again: the same
    const got = openHistory(new Map([...files, ...historyFiles(hs[0], blobs)]));
    expect(got.outside).toBeNull();
    expect(got.history.state.conflicts).toEqual(last.conflicts);
    // what someone typed is there, or waits, or was taken out (or decided against) by someone who had it before them
    const text = (x: unknown): string => JSON.stringify(x).replace(/\\+[nrt]/g, ' ');
    const all = text([[...last.items.values()].map((x) => x.value), last.conflicts.filter((c) => c.state === 'open').map((c) => [c.other, c.also, c.changes])]);
    const out = last.entries.map((e) => ({ e, from: text([e.changes.map((c) => c.before), (e.decisions ?? []).map((d) => d.against)]), to: text(e.changes.map((c) => c.after)), decided: (e.decisions ?? []).some((d) => /\|(deleted|order)$|@/.test(d.conflict)) }));
    const first = (v: string): Entry => last.entries.filter((e) => new RegExp(`\\b${v}\\b`).test(text(e.changes.map((c) => c.after)))).sort((x, z) => x.n - z.n)[0];
    // (written twice, and each time taken out by someone else)
    const times = (v: string, x: string): number => x.match(new RegExp(`\\b${v}\\b`, 'g'))?.length ?? 0;
    // (put in the Trash by the one who typed it)
    const dropped = (v: string, e: Entry): boolean => first(v).who === e.who && e.changes.every((c) => c.key.startsWith(':trash/') || !new RegExp(`\\b${v}\\b`).test(text(c.after)));
    const lost = last.entries.flatMap((e) => [...new Set(text(e.changes.map((c) => c.after)).match(/\bv\d+\b/g) ?? [])].filter((v) => !new RegExp(`\\b${v}\\b`).test(all) && !dropped(v, e) && !out.some((x) => (x.e !== e || e.restored !== undefined) && ((hasSeen(x.e, first(v)) && (x.decided || x.e.restored !== undefined || x.e.changes.some((c) => c.after === null && e.changes.some((d) => d.key === c.key && d.after?.includes(v))))) || times(v, x.from) > times(v, x.to)))).map((v) => `${v} of ${e.id}: ${e.changes.filter((c) => c.after?.includes(v)).map((c) => c.key).join(' ')}`.slice(0, 200)));
    expect(lost.join('\n')).toBe('');
    const t = read(files, 's-c1aa3466', 'tables/t-1ece4eb2.json');
    expect(t.rows.map((x: unknown[]) => x.length)).toEqual(t.rows.map(() => t.columns.length));
    expect([...files.keys()].filter((k) => k.startsWith('recovered/'))).toEqual([]);
    // no compound is listed twice or without its folder
    if (![...files.keys()].some((k) => k.startsWith(`sections/${S}_`))) return;
    const order = read(files, S, 'section.json').compound_order.flatMap((k: string) => [k, ...(k.startsWith('k-') ? (read(files, k, 'scheme.json').children ?? []) : [])]) as string[];
    expect(new Set(order).size).toBe(order.length);
    for (const id of order) expect([...files.keys()].some((k) => k.startsWith('sections/') && k.includes(`/${id}_`)), id).toBe(true);
    for (const id of ids) if ([...files.keys()].some((k) => k.startsWith('sections/') && k.includes(`/${id}_`))) expect(order).toContain(id);
  });
});

describe('compound IDs that change when changes are put together', () => {
  it('lists each, with what it was and is', () => {
    const insert = (p: Person) => p.json(p.path(S, 'section.json'), (o) => { o.compound_order.splice(o.compound_order.indexOf(C), 1); o.compound_order.splice(1, 0, C); });
    const { b, s } = apart(insert, (p) => p.compound('c-bfbaadc9', (o) => { o.id_override = 'S1'; }));
    const before = viewOf(b.h.state, 'b');
    b.get(s);
    expect(idChanges(before, viewOf(b.h.state, 'b'))).toEqual([
      { compound: 'c-26c39a99', from: '2a', to: '2b' }, { compound: 'c-cf3f4417', from: '2b', to: '2c' }, { compound: C, from: '2c', to: '2a' },
    ]);
    expect(idChanges(before, before)).toEqual([]);
  });
});
